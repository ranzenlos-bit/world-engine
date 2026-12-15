// src/core/provider.mjs
// 副 API 通道。
//
// 设计要点：
//  1. 默认未配置 → 任何调用都抛 ProviderNotConfigured（绝不静默回落主线）
//  2. 两种来源：自定义端点 / 复用酒馆连接配置档
//  3. 依赖注入（fetchImpl / profileSender / now），便于离线测试
//  4. 调用计数用于面板显示

export class ProviderNotConfigured extends Error {
  constructor(message = '副 API 未配置') {
    super(message);
    this.name = 'ProviderNotConfigured';
    this.code = 'PROVIDER_NOT_CONFIGURED';
  }
}

export class ProviderError extends Error {
  constructor(message, detail) {
    super(message);
    this.name = 'ProviderError';
    this.code = 'PROVIDER_ERROR';
    this.detail = detail;
  }
}

export const DEFAULT_CONFIG = {
  mode: 'endpoint',        // 'endpoint' | 'profile'
  url: '',
  apiKey: '',
  model: '',
  maxTokens: 4096,
  temperature: 0.6,
  timeoutMs: 60000,
  retry: 1,
  stream: true,
  profileId: '',
  profileName: '',
};

/** 识别明确属于思考/推理类型的模型名（如 deepseek-reasoner / deepseek-r1 / *-thinking） */
export function isReasoningModel(modelName) {
  const m = String(modelName || '').trim().toLowerCase();
  if (!m) return false;
  return /(?:reasoner|deepseek[-_/.]?r1|thinking|think|qwq|(?:^|[-_/:])o[134](?:$|[-_]))/i.test(m);
}

/** 计算本次调用实际发送的 max_tokens（兼顾用户调大上限、思考模型自动抬高与重试加倍） */
export function resolveEffectiveMaxTokens({ cfg, maxTokens, overrideMaxTokens } = {}) {
  const reqTokens = Number(maxTokens) || 0;
  const cfgTokens = Number(cfg?.maxTokens) || DEFAULT_CONFIG.maxTokens;
  let effective = (cfgTokens > DEFAULT_CONFIG.maxTokens && reqTokens > 0)
    ? Math.max(reqTokens, cfgTokens)
    : (reqTokens || cfgTokens || DEFAULT_CONFIG.maxTokens);
  const modelHint = cfg?.mode === 'profile' ? (cfg?.profileName || cfg?.model) : cfg?.model;
  if (isReasoningModel(modelHint) && effective >= 512) {
    effective = Math.max(effective, 8192);
  }
  if (Number(overrideMaxTokens) > effective) {
    effective = Number(overrideMaxTokens);
  }
  return effective;
}

export function normalizeConfig(raw) {
  const cfg = { ...DEFAULT_CONFIG, ...(raw || {}) };
  cfg.url = String(cfg.url || '').trim().replace(/\/+$/, '');
  cfg.model = String(cfg.model || '').trim();
  cfg.apiKey = String(cfg.apiKey || '');
  cfg.mode = cfg.mode === 'profile' ? 'profile' : 'endpoint';
  cfg.stream = raw?.stream === undefined ? true : Boolean(raw.stream);
  return cfg;
}

export function isConfigured(cfg) {
  const c = normalizeConfig(cfg);
  if (c.mode === 'profile') return !!c.profileId;
  return !!c.url && !!c.model;
}

/** 端点模式：拼 chat/completions 地址（已是 /chat/completions 结尾则不再拼） */
export function endpointUrl(baseUrl) {
  if (/\/models\/*$/i.test(baseUrl)) return baseUrl.replace(/\/models\/*$/i, '/chat/completions');
  const u = String(baseUrl || '').replace(/\/+$/, '');
  if (/\/chat\/completions$/.test(u)) return u;
  if (/\/v\d+(?:beta|alpha)?$/i.test(u)) return u + '/chat/completions';
  return u + '/v1/chat/completions';
}

/** 端点模式：拼 /models 地址 */
export function modelsUrl(baseUrl) {
  const u = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (/\/models$/i.test(u)) return u;
  if (/\/chat\/completions$/i.test(u)) return u.replace(/\/chat\/completions$/i, '/models');
  if (/\/v\d+(?:beta|alpha)?$/i.test(u)) return u + '/models';
  return u + '/v1/models';
}

/** 解析 /models 响应（兼容 OpenAI / Gemini / 常见中转站返回格式） */
export function parseModelsResponse(data) {
  const rawList = Array.isArray(data?.data)
    ? data.data
    : (Array.isArray(data?.models) ? data.models : (Array.isArray(data) ? data : []));
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    const rawId = typeof item === 'string'
      ? item
      : (item?.id || item?.name || item?.model || '');
    const clean = String(rawId || '').trim().replace(/^models\//i, '');
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

export function createProvider(deps = {}) {
  const cfgRef = { value: normalizeConfig(deps.config) };
  const counters = { total: 0, ok: 0, fail: 0, lastAt: null, lastModel: '' };
  const log = deps.logger || null;
  const fetchImpl = deps.fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
  const profileSender = deps.profileSender || null;   // async (profileId, prompt, maxTokens) => string
  const now = deps.now || (() => new Date());

  function logSafe(level, msg, detail) {
    if (!log) return;
    try { log[level]?.('provider', msg, detail); } catch { /* ignore */ }
  }

  return {
    meter: deps.meter, automatic: !!deps.automatic,
    getConfig: () => ({ ...cfgRef.value }),
    setConfig(next) { cfgRef.value = normalizeConfig({ ...cfgRef.value, ...next }); return { ...cfgRef.value }; },
    isConfigured: () => isConfigured(cfgRef.value),
    counters: () => ({ ...counters }),

    /**
     * 统一调用入口。
     * purpose 只用于日志与将来按用途分模型，当前不影响路由。
     */
    async complete({ prompt, maxTokens, purpose = 'general' } = {}) {
      const cfg = deps.automatic ? { ...cfgRef.value, retry:0 } : cfgRef.value;
      if (!isConfigured(cfg)) {
        logSafe('warn', '副 API 未配置，调用被拒绝', { purpose });
        throw new ProviderNotConfigured();
      }
      const text = String(prompt || '');
      if (!text.trim()) throw new ProviderError('prompt 为空');

      counters.total++;
      counters.lastAt = now().toISOString();
      if (cfg.model) counters.lastModel = cfg.model;

      const started = Date.now();
      let lastErr = null;
      let forceStream = undefined;
      let overrideMaxTokens = undefined;

      for (let attempt = 0; attempt <= Math.max(0, cfg.retry); attempt++) {
        let settle, usage;
        const sent = cap => { settle = deps.meter?.begin(text, cap); };
        const observe = obj => { usage = obj?.usage || obj?.usageMetadata || usage; };
        try {
          const out = cfg.mode === 'profile'
            ? await callProfile({ cfg, prompt: text, maxTokens, overrideMaxTokens, profileSender, sent, observe })
            : await callEndpoint({ cfg, prompt: text, maxTokens, overrideMaxTokens, fetchImpl, forceStream, sent, observe });
          settle?.(true,out,usage);
          counters.ok++;
          logSafe('info', '副 API 调用成功', {
            purpose, mode: cfg.mode, model: cfg.model || cfg.profileName,
            stream: cfg.mode === 'endpoint' ? (forceStream !== undefined ? forceStream : cfg.stream) : false,
            elapsedMs: Date.now() - started, attempt: attempt + 1,
          });
          return { ok: true, text: out, model: cfg.model || cfg.profileName, elapsedMs: Date.now() - started };
        } catch (e) {
          settle?.(false,'',usage);
          lastErr = e;
          if (deps.meter?.run.stopped) break;
          logSafe('warn', `副 API 调用失败（第 ${attempt + 1} 次）`, {
            purpose, mode: cfg.mode, error: e?.message || String(e),
          });
          if (e instanceof ProviderNotConfigured) break;
          if (e?.detail?.reasoningExhausted && attempt < Math.max(0, cfg.retry)) {
            overrideMaxTokens = Math.min(
              16384,
              Math.max((Number(e.detail.sentMaxTokens) || Number(maxTokens) || Number(cfg.maxTokens) || 4096) * 2, 8192),
            );
          } else if (cfg.mode === 'endpoint' && e?.detail?.streamRetryable && attempt < Math.max(0, cfg.retry)) {
            const curStream = forceStream !== undefined ? forceStream : Boolean(cfg.stream);
            forceStream = !curStream;
          }
        }
      }

      counters.fail++;
      throw new ProviderError(`副 API 调用失败：${lastErr?.message || '未知错误'}`, lastErr);
    },

    /** 从兼容端点读取可用模型列表 */
    async listModels() {
      const cfg = cfgRef.value;
      if (cfg.mode === 'profile') throw new ProviderError('配置档模式由酒馆管理模型，无需手动拉取');
      if (!cfg.url) throw new ProviderError('请先填写端点地址');
      if (!fetchImpl) throw new ProviderError('当前环境没有 fetch');

      const url = modelsUrl(cfg.url);
      const timeoutMs = Math.min(Number(cfg.timeoutMs) || 20000, 20000);
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
      const started = Date.now();

      let res;
      try {
        res = await fetchImpl(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
          },
          ...(controller ? { signal: controller.signal } : {}),
        });
      } catch (e) {
        if (e?.name === 'AbortError') throw new ProviderError(`读取模型列表超时（${timeoutMs}ms）`);
        const msg = String(e?.message || e);
        if (/Failed to fetch|NetworkError|CORS/i.test(msg)) {
          throw new ProviderError('直连读取模型列表被浏览器拦截（可能是 CORS），可改用「复用酒馆配置档」或手动输入模型名。');
        }
        throw new ProviderError(msg);
      } finally {
        if (timer) clearTimeout(timer);
      }

      if (!res.ok) {
        let bodyText = '';
        try { bodyText = (await res.text()).slice(0, 200); } catch { /* ignore */ }
        throw new ProviderError(`HTTP ${res.status}：${bodyText || '无法读取模型列表'}`);
      }

      const data = await res.json().catch(() => null);
      const models = parseModelsResponse(data);
      if (!models.length) {
        throw new ProviderError('接口返回成功，但模型列表为空（可直接手动输入模型名）');
      }
      logSafe('info', '已读取副 API 模型列表', { count: models.length, elapsedMs: Date.now() - started });
      return { ok: true, models, url, elapsedMs: Date.now() - started };
    },
  };
}

async function callProfile({ cfg, prompt, maxTokens, overrideMaxTokens, profileSender, sent, observe }) {
  if (!profileSender) throw new ProviderError('未提供配置档发送器（profileSender）');
  const effectiveMaxTokens = resolveEffectiveMaxTokens({ cfg, maxTokens, overrideMaxTokens });
  sent(effectiveMaxTokens);
  const r = await profileSender(cfg.profileId, prompt, effectiveMaxTokens);
  observe(r);
  const text = typeof r === 'string'
    ? r
    : (typeof r?.content === 'string' ? r.content : (typeof r?.text === 'string' ? r.text : ''));
  if (!text.trim()) throw new ProviderError('配置档响应里没有可用正文（可能返回为空或格式不符）');
  return text;
}

function extractPartsText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter(p => p && typeof p === 'object' ? (p.type !== 'thinking' && p.thought !== true) : true)
    .map(p => (typeof p === 'string' ? p : (typeof p?.text === 'string' ? p.text : (typeof p?.content === 'string' ? p.content : ''))))
    .join('');
}

/** 兼容 OpenAI / 分段数组 / 思考字段 / Gemini parts 提取响应正文 */
export function extractEndpointContent(data) {
  const choice = data?.choices?.[0];
  const msg = choice?.message;
  const candidate = Array.isArray(data?.candidates) ? data.candidates[0] : null;
  const gemParts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];

  const text = (
    extractPartsText(msg?.content)
    || (typeof choice?.text === 'string' ? choice.text : '')
    || gemParts.filter(p => p && p.thought !== true && typeof p.text === 'string').map(p => p.text).join('')
    || (typeof data?.content === 'string' ? data.content : '')
  ).trim();

  const hasReasoning = Boolean(
    (typeof msg?.reasoning_content === 'string' && msg.reasoning_content.trim())
    || (typeof msg?.reasoning === 'string' && msg.reasoning.trim())
    || (typeof choice?.reasoning_content === 'string' && choice.reasoning_content.trim())
    || gemParts.some(p => p?.thought === true && String(p.text || '').trim()),
  );
  const finishReason = String(choice?.finish_reason || candidate?.finishReason || '').trim();
  return { text, hasReasoning, finishReason };
}

/** 解析完整 SSE 文本流（支持 OpenAI delta / Gemini parts / 思考字段过滤 / 缺省 [DONE] 容错） */
export function parseSseText(rawText, observe) {
  const src = String(rawText || '');
  const trimmed = src.trim();
  // 若代理实际返回了整块 JSON 而非 SSE，无缝回落 JSON 提取
  if (trimmed.startsWith('{') && !/^data\s*:/m.test(trimmed)) {
    try {
      const obj=JSON.parse(trimmed); observe?.(obj); return extractEndpointContent(obj);
    } catch { /* fall through to line parser */ }
  }

  let text = '';
  let hasReasoning = false;
  let finishReason = '';
  let dataLines = [];

  const flushEvent = () => {
    if (!dataLines.length) return;
    const payload = dataLines.join('\n').trim();
    dataLines = [];
    if (!payload || payload === '[DONE]') return;
    let obj;
    try { obj = JSON.parse(payload); } catch { return; }

    observe?.(obj);
    const choice = obj?.choices?.[0];
    const delta = choice?.delta || choice?.message;
    const candidate = Array.isArray(obj?.candidates) ? obj.candidates[0] : null;
    const gemParts = Array.isArray(candidate?.content?.parts) ? candidate.content.parts : [];

    if (delta) {
      if (typeof delta.content === 'string') text += delta.content;
      else if (Array.isArray(delta.content)) text += extractPartsText(delta.content);
      if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) hasReasoning = true;
      if (typeof delta.reasoning === 'string' && delta.reasoning) hasReasoning = true;
    }
    if (!delta && typeof choice?.text === 'string') {
      text += choice.text;
    }
    if (gemParts.length) {
      for (const p of gemParts) {
        if (!p || typeof p !== 'object') continue;
        if (p.thought === true || p.type === 'thinking') {
          if (String(p.text || '').trim()) hasReasoning = true;
        } else if (typeof p.text === 'string') {
          text += p.text;
        }
      }
    }
    if (choice?.finish_reason) finishReason = String(choice.finish_reason).trim();
    else if (candidate?.finishReason) finishReason = String(candidate.finishReason).trim();
  };

  for (const line of src.split(/\r?\n/)) {
    if (!line.trim()) {
      flushEvent();
      continue;
    }
    if (/^data\s*:/i.test(line)) {
      dataLines.push(line.replace(/^data\s*:\s?/i, ''));
    }
  }
  flushEvent();

  return { text: text.trim(), hasReasoning, finishReason };
}

async function readSseStream(res, observe) {
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const decoder = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;
    let raw = '';
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value !== undefined) {
          raw += typeof value === 'string'
            ? value
            : (decoder ? decoder.decode(value, { stream: true }) : Buffer.from(value).toString('utf8'));
        }
      }
      if (decoder) raw += decoder.decode();
    } finally {
      try { reader.releaseLock?.(); } catch { /* ignore */ }
    }
    return parseSseText(raw, observe);
  }
  if (typeof res.text === 'function') {
    return parseSseText(await res.text(), observe);
  }
  return { text: '', hasReasoning: false, finishReason: '' };
}

async function callEndpoint({ cfg, prompt, maxTokens, overrideMaxTokens, fetchImpl, forceStream, sent, observe }) {
  if (!fetchImpl) throw new ProviderError('当前环境没有 fetch');
  const url = endpointUrl(cfg.url);
  const useStream = forceStream !== undefined ? Boolean(forceStream) : Boolean(cfg.stream);
  const sentMaxTokens = resolveEffectiveMaxTokens({ cfg, maxTokens, overrideMaxTokens });
  const body = {
    model: cfg.model,
    messages: [{ role: 'user', content: prompt }],
    max_tokens: sentMaxTokens,
    temperature: Number(cfg.temperature) || 0.6,
    stream: useStream,
  };

  sent(sentMaxTokens);
  const baseTimeout = Number(cfg.timeoutMs) || DEFAULT_CONFIG.timeoutMs;
  const effectiveTimeoutMs = (isReasoningModel(cfg.model) || sentMaxTokens >= 8192)
    ? Math.max(baseTimeout, 120000)
    : baseTimeout;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), effectiveTimeoutMs) : null;

  let res;
  try {
    res = await fetchImpl(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(useStream ? { Accept: 'text/event-stream, application/json' } : {}),
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}),
      },
      body: JSON.stringify(body),
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (e) {
    if (e?.name === 'AbortError') throw new ProviderError(`请求超时（${cfg.timeoutMs}ms）`);
    const msg = String(e?.message || e);
    if (/Failed to fetch|NetworkError|CORS/i.test(msg)) {
      throw new ProviderError('直连被浏览器拦截（可能是 CORS）。可改用「复用酒馆配置档」或给服务端开跨域。');
    }
    throw new ProviderError(msg);
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (!res.ok) {
    let bodyText = '';
    try { bodyText = (await res.text()).slice(0, 300); } catch { /* ignore */ }
    throw new ProviderError(`HTTP ${res.status}：${bodyText || '无响应体'}`);
  }

  const ct = String(res.headers?.get?.('content-type') || '').toLowerCase();
  const hasReader = Boolean(res.body && typeof res.body.getReader === 'function');
  let extracted;

  if (ct.includes('text/event-stream') || (useStream && hasReader && !ct.includes('application/json'))) {
    extracted = await readSseStream(res, observe);
  } else {
    let data = null;
    if (typeof res.json === 'function') {
      data = await res.json().catch(() => null);
    }
    if (data && typeof data === 'object') {
      observe(data);
      extracted = extractEndpointContent(data);
    } else if (typeof res.text === 'function') {
      const raw = await res.text().catch(() => '');
      extracted = /data\s*:/i.test(raw) ? parseSseText(raw, observe) : { text: '', hasReasoning: false, finishReason: '' };
    } else {
      extracted = { text: '', hasReasoning: false, finishReason: '' };
    }
  }

  const { text: content, hasReasoning, finishReason } = extracted;
  if (!content) {
    if (hasReasoning) {
      throw new ProviderError(
        `模型仅返回了思考过程而未输出正文（当前 max_tokens=${sentMaxTokens} 已被思考耗尽；DeepSeek 建议模型填 deepseek-chat，或在「副 API → 输出上限」调大至 8192~16384）`,
        { reasoningExhausted: true, sentMaxTokens },
      );
    }
    const suffix = finishReason ? `（finish_reason=${finishReason}）` : '（可能被拒或格式不符）';
    throw new ProviderError(`响应里没有可用正文${suffix}`, { streamRetryable: true });
  }
  return content;
}
