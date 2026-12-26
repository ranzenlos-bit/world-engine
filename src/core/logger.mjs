// src/core/logger.mjs
// 环形日志：内存 500 条，落盘交给 index.js。密钥自动打码。

export const LEVELS = ['debug', 'info', 'warn', 'error'];

const SECRET_PATTERNS = [
  /(sk-[A-Za-z0-9_\-]{4})[A-Za-z0-9_\-]+/g,
  /(gg-gcli-[A-Za-z0-9_\-]{2})[A-Za-z0-9_\-]+/g,
  /(ark-[A-Za-z0-9_\-]{4})[A-Za-z0-9_\-]+/g,
  /(Bearer\s+[A-Za-z0-9_\-]{4})[A-Za-z0-9_\-]+/gi,
];

export function redact(text) {
  let s = String(text ?? '');
  try{
    const cfg=globalThis.SillyTavern?.getContext?.()?.extensionSettings?.world_engine;
    for(const entry of [cfg?.provider,...(cfg?.apiSlots||[]).map(x=>x.config)]){
      if(entry?.apiKey)s=s.split(entry.apiKey).join('[隐藏]');
    }
  }catch{}
  for (const re of SECRET_PATTERNS) s = s.replace(re, '$1…');
  return s;
}

/** 深度脱敏：对象/数组里的字符串也要打码，防止 detail 漏掉密钥 */
export function deepRedact(value, depth = 0) {
  if (depth > 4) return '[过深]';
  if (typeof value === 'string') return redact(value);
  if (Array.isArray(value)) return value.map(v => deepRedact(v, depth + 1));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = /^(api[_-]?key|authorization|password|secret)$/i.test(k)? "[隐藏]" : deepRedact(v, depth + 1);
    return out;
  }
  return value;
}

function stamp(d = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function createLogger(options = {}) {
  const capacity = Number(options.capacity) || 500;
  const buffer = [];
  let sink = null;
  // Object identity survives both front-trimming buffers. Old chats' rows
  // never become fresh merely because a buffer filled up or was reloaded.
  let currentRows = null;
  function beginScope() { currentRows = new WeakSet(); }
  function inScope(entry) { return !currentRows || currentRows.has(entry); }

  // Capture the scope before async work starts. A cancelled provider may report a
  // failure after a switch/clear. It must not append to the new log or its sink.
  function forScope() {
    const origin = currentRows;
    return Object.fromEntries(LEVELS.map(level => [level, (tag, message, detail) =>
      origin === currentRows ? push(level, tag, message, detail) : undefined]));
  }

  function push(level, tag, message, detail) {
    const entry = {
      t: stamp(options.now ? options.now() : new Date()),
      level,
      tag: String(tag || 'general'),
      message: redact(message),
    };
    if (detail !== undefined && detail !== null) {
      entry.detail = deepRedact(detail);
    }
    currentRows?.add(entry);
    buffer.push(entry);
    if (buffer.length > capacity) buffer.splice(0, buffer.length - capacity);
    if (sink) { try { sink(entry); } catch { /* ignore */ } }
    return entry;
  }

  return {
    setSink(fn) { sink = fn; },
    debug: (tag, msg, d) => push('debug', tag, msg, d),
    info: (tag, msg, d) => push('info', tag, msg, d),
    warn: (tag, msg, d) => push('warn', tag, msg, d),
    error: (tag, msg, d) => push('error', tag, msg, d),
    beginScope, inScope, forScope,
    entries: () => buffer.slice(),
    scopedEntries: () => buffer.filter(inScope),
    recent: (n = 50) => buffer.slice(-n),
    countByLevel: () => buffer.reduce((acc, e) => { acc[e.level] = (acc[e.level] || 0) + 1; return acc; }, {}),
    clear: () => { buffer.length = 0; beginScope(); },
    exportPayload: (extra = {}) => ({
      exportedAt: new Date().toISOString(),
      app: 'world-engine',
      ...extra,
      entries: buffer.map(e => ({ ...e })),
    }),
  };
}

/** 供 index.js 使用：全局单例 + 内存环形 + 落盘节流 */
export const logger = createLogger({ capacity: 500 });
