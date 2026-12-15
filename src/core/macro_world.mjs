// src/core/macro_world.mjs
// 低频「宏观大世界事件引擎」（每 2 次推进才耗 1 次副 API）：
//   1) 0 调用从世界书提取非剧透世界观/势力/规则摘要（extractWorldLoreSummary，<=1000 字）；
//   2) 0 调用命运签（22 个中性事件原型）打破 AI 推演同质化套路；
//   3) 维护宏观事件（天象/势力动向/经济政策/突发危机，最多 4 条活跃），独立于具体熟人 NPC；
//   4) 只有明确的结算结果可写入历史。
// 严格单向依赖：本模块禁止 import simulate.mjs，避免循环引用。

import {
  entryArray,
  isDisabledEntry,
  isSystemNamespaceTitle,
  looksLikeSystemContent,
  titleOfEntry,
} from './bookschema.mjs';
import { normalizeEntityName, slugEntityName } from './normalize.mjs';
import { CHAPTER_TITLE_RE, isLikelyCharacterEntry } from './worldbook_dict.mjs';

export const MAX_ACTIVE_MACRO_EVENTS = 4;
export const MAX_MACRO_CHRONICLE = 24;
export const DEFAULT_MACRO_EVERY_SIM_RUNS = 2;
export const MAX_MACRO_CUSTOM_PROMPT_CHARS = 400;

export const FATE_OMENS = Object.freeze([
  { id: 'omen_fracture', title: '派系裂痕', hint: '原本合作的两股势力在资源或理念上出现公开或暗中分歧' },
  { id: 'omen_vacuum', title: '权力真空', hint: '某位关键人物暂时离席或失势，留下位置引来多方试探争夺' },
  { id: 'omen_shortage', title: '物资紧缺', hint: '特定必需品、资金、药剂或情报渠道突然收紧涨价' },
  { id: 'omen_weather', title: '异常天象', hint: '反常气候、极夜/暴雨/磁暴或地形变动打乱正常交通与行动节奏' },
  { id: 'omen_relic', title: '尘封遗物', hint: '旧档案、遗迹、封存样品或被刻意掩盖的证物出现松动迹象' },
  { id: 'omen_rumor', title: '流言发酵', hint: '半真半假的传闻在市井或内部圈层快速扩散，引发猜忌或挤兑' },
  { id: 'omen_pact', title: '秘而不宣的交易', hint: '看似毫无交集的两方私下达成利益交换，外人只看到反常结果' },
  { id: 'omen_debt', title: '旧账翻起', hint: '过去的违约、欠款、旧案或恩怨被重新提起并要求清算' },
  { id: 'omen_breach', title: '协议松动', hint: '某项长期维持平衡的停火线、条约或校规出现试探性越界' },
  { id: 'omen_border', title: '边界异动', hint: '封锁区、管辖交界或外围据点出现非寻常调动或异常信号' },
  { id: 'omen_succession', title: '继任之争', hint: '高层/家主/会长接班或人事任免风声提前泄漏，站队加速' },
  { id: 'omen_audit', title: '突击审查', hint: '督察、巡视组、风纪委员会或上级专员悄然介入核查账目与履职' },
  { id: 'omen_ritual', title: '集会与典礼', hint: '大型庆典、拍卖、祭典或公开仪式临近，各方趁机暗中布局' },
  { id: 'omen_embargo', title: '通道封锁', hint: '某条航线、车站、联络网或货道因事故或政令临时管制' },
  { id: 'omen_vanish', title: '莫名失联', hint: '一支外派小队、关键信使或运输队未能按时回报行踪' },
  { id: 'omen_betrayal', title: '倒戈风声', hint: '某方内部传出泄密或线人叛变疑云，内部开始自查清洗' },
  { id: 'omen_awakening', title: '异常活跃', hint: '此前沉寂的污染源、地下黑市或特殊力量群体忽然集体频繁活动' },
  { id: 'omen_migration', title: '人员迁徙', hint: '大批流民、学者、雇佣兵或外地访客集中涌入特定城区' },
  { id: 'omen_bounty', title: '悬赏令出', hint: '灰市或官方悄然挂出针对某物或某线索的高额悬赏' },
  { id: 'omen_tribunal', title: '闭门听证', hint: '一场不对外公开的问责或仲裁即将举行，结果将改写格局' },
  { id: 'omen_eclipse', title: '信号静默', hint: '某片区域的通讯、监控或感知网络出现短暂失真或被刻意干扰' },
  { id: 'omen_tremor', title: '底层震荡', hint: '地下设施、旧城区基建或底层民生怨气积累到临界点' },
]);

export const DEFAULT_MACRO_PROMPT = `你是「宏观世界事件引擎」的值班编剧，负责推动【主角与当前熟人视野之外】的大世界局势：如势力洗牌、经济政策变动、天象异变、灰市风波、组织审查与突发危机。
推进铁律：
1. 宏观事件必须由【势力、机制、环境或大局矛盾】驱动，不依赖某个特定熟人主角光环。
2. 禁止替玩家角色做任何决定，禁止直接把主角强行拖进事件中心，除非世界风声自然渗入当前环境。
3. 控制体量：场上活跃宏观事件严格 <= 4 条；结合时间和干预证据推进，确认条件满足才在 resolved 中提供明确 outcome，遗漏或停留末阶段不会自动结算。
4. 防剧透原则：机密事件（isPublic: false）必须给出不剧透的 publicOmen（普通路人只感到的异常风向/天象/价格波动），绝不直接泄露幕后主使或隐藏真相。
只输出严格 JSON 对象，不要解释文字：
{
  "events": [
    {
      "id": "可选，更新已有事件时填原 id",
      "title": "宏观事件短标题（<=16字）",
      "category": "faction|economy|anomaly|crisis|politics",
      "region": "主要波及区域（<=16字）",
      "summary": "当前阶段局势实质变化（<=70字）",
      "publicOmen": "外界可见的不剧透征兆/风声（<=45字）",
      "isPublic": true,
      "stage": 1,
      "maxStage": 3,
      "missedOutcome": "若无人干预到期后的自然收尾结果（<=60字）",
      "factions": ["涉及势力A", "涉及势力B"]
    }
  ],
  "resolved": [
    { "id": "已完结事件id或标题", "outcome": "既成事实的最终结果（<=60字）", "isPublic": true }
  ],
  "ripples": [
    { "text": "可渗透到街面或报端的大世界风声（<=55字）", "source": "大世界风向" }
  ]
}`;

export function previewMacroPrompt({ customPrompt = '' } = {}) {
  const custom = String(customPrompt || '').trim().slice(0, MAX_MACRO_CUSTOM_PROMPT_CHARS);
  if (!custom) return DEFAULT_MACRO_PROMPT;
  return `${DEFAULT_MACRO_PROMPT}\n\n【用户自定义宏观世界推演要求】\n${custom}`;
}

export function drawFateOmen(seed = null) {
  let idx;
  if (typeof seed === 'number' && Number.isFinite(seed)) {
    idx = Math.abs(Math.floor(seed)) % FATE_OMENS.length;
  } else {
    idx = Math.floor(Math.random() * FATE_OMENS.length);
  }
  return { ...FATE_OMENS[idx] };
}

export function ensureMacroWorld(state) {
  if (!state || typeof state !== 'object') {
    return { events: [], chronicle: [], lastRunFloor: 0, simRunsSinceMacro: 0, totalRuns: 0, lastOmenId: '', updatedAt: 0 };
  }
  if (!state.macroWorld || typeof state.macroWorld !== 'object') {
    state.macroWorld = {
      events: [],
      chronicle: [],
      lastRunFloor: 0,
      simRunsSinceMacro: 0,
      totalRuns: 0,
      lastOmenId: '',
      updatedAt: 0,
    };
  }
  const mw = state.macroWorld;
  if (!Array.isArray(mw.events)) mw.events = [];
  if (!Array.isArray(mw.chronicle)) mw.chronicle = [];
  mw.lastRunFloor = Number(mw.lastRunFloor) || 0;
  mw.simRunsSinceMacro = Number(mw.simRunsSinceMacro) || 0;
  mw.totalRuns = Number(mw.totalRuns) || 0;
  mw.lastOmenId = String(mw.lastOmenId || '');
  mw.updatedAt = Number(mw.updatedAt) || 0;
  return mw;
}

function clip(s, n) {
  const str = String(s || '').replace(/\s+/g, ' ').trim();
  return str.length <= n ? str : str.slice(0, Math.max(0, n - 1)) + '…';
}

function stripLoreDecor(text) {
  return String(text || '')
    .replace(/<[^>]{1,120}>/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_`#>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const LORE_PRIORITY_RE = /(?:世界观|背景|势力|阵营|学院|秘党|混血种|言灵|血统|体系|历史|设定|组织|帝国|教会|协会|货币|经济|社会|地理|城市|地区|种族)/i;
const SPOILER_BLOCK_RE = /<剧情大全>|<原著时间线参考>|<customize_format>/i;
const MECHANICAL_ENTRY_RE = /(?:变量更新|写作规范|叙事基调|文风基调|战斗规则|输出格式|状态栏|初始化|面板样式|合理性审查|提示词|脚本|MVU|YAML|JSONPatch)/i;

/**
 * 0 调用从当前世界书提取核心世界观、势力与规则摘要（<= maxChars，默认 1000 字）。
 * 严格跳过：禁用条目、系统条目、卡片脚本/变量规则、原著剧透章节条目、以及具体人物角色卡。
 */
export function extractWorldLoreSummary(books, { maxChars = 1400 } = {}) {
  const cap = Math.max(200, Math.min(3200, Number(maxChars) || 1400));
  const list = Array.isArray(books) ? books : (books ? [books] : []);
  const priority = [];
  const normal = [];
  const seen = new Set();

  for (const book of list) {
    for (const rawEntry of entryArray(book)) {
      if (!rawEntry || isDisabledEntry(rawEntry)) continue;
      const title = String(titleOfEntry(rawEntry) || '').trim();
      const content = String(rawEntry.content || '').trim();
      if (!title || !content) continue;
      if (isSystemNamespaceTitle(title) || looksLikeSystemContent(content)) continue;
      if (CHAPTER_TITLE_RE.test(title) || MECHANICAL_ENTRY_RE.test(title)) continue;
      if (SPOILER_BLOCK_RE.test(title) || SPOILER_BLOCK_RE.test(content.slice(0, 300))) continue;
      if (/globalThis\.|&S\s+[a-zA-Z]|function\s*\(/.test(content.slice(0, 260))) continue;
      if (isLikelyCharacterEntry(rawEntry, title)) continue;
      if (/(?:人物总览|角色总览)/.test(title) || /(?:^|\n)\s*(?:【?基础信息】?\s*)?姓名\s*[:：]/.test(content.slice(0, 260))) continue;

      const cleanTitle = normalizeEntityName(title) || title;
      const tk = cleanTitle.toLowerCase();
      if (seen.has(tk)) continue;

      const plain = stripLoreDecor(content);
      if (plain.length < 18) continue;
      seen.add(tk);

      const line = `[${clip(cleanTitle, 28)}] ${clip(plain, 240)}`;
      if (LORE_PRIORITY_RE.test(title) || LORE_PRIORITY_RE.test(plain.slice(0, 120))) {
        priority.push(line);
      } else {
        normal.push(line);
      }
    }
  }

  let out = '';
  for (const item of [...priority, ...normal]) {
    const next = out ? `${out}\n${item}` : item;
    if (next.length > cap) break;
    out = next;
  }
  return out;
}

function extractJson(text) {
  const s = String(text || '').trim();
  if (!s) return null;
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const cand = fenced ? fenced[1].trim() : s;
  try {
    return JSON.parse(cand);
  } catch {
    const start = cand.indexOf('{');
    const end = cand.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cand.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function pushRipple(state, text, source = '大世界风向', floor = 0, region = '') {
  const clean = clip(text, 300);
  if (!clean || clean.length < 6) return false;
  if (!Array.isArray(state.publicRipples)) state.publicRipples = [];
  if (state.publicRipples.some(r => String(r?.text || '') === clean)) return false;
  const entry = { text: clean, source: clip(source || '大世界风向', 24), floor: Number(floor) || 0 };
  if (region) entry.region = clip(region, 24);
  state.publicRipples.push(entry);
  if (state.publicRipples.length > 16) {
    state.publicRipples = state.publicRipples.slice(-16);
  }
  return true;
}

function pushChronicle(mw, entry) {
  mw.chronicle.push(entry);
  if (mw.chronicle.length > MAX_MACRO_CHRONICLE) {
    mw.chronicle = mw.chronicle.slice(-MAX_MACRO_CHRONICLE);
  }
}

export function shouldRunMacroWorld(state, { macroEnabled = true, macroEverySimRuns = DEFAULT_MACRO_EVERY_SIM_RUNS, force = false } = {}) {
  if (!macroEnabled) return false;
  if (force) return true;
  const mw = ensureMacroWorld(state);
  const every = Math.max(1, Number(macroEverySimRuns) || DEFAULT_MACRO_EVERY_SIM_RUNS);
  return mw.simRunsSinceMacro >= every;
}

const VALID_CATEGORIES = new Set(['faction', 'economy', 'anomaly', 'crisis', 'politics']);

/**
 * 将大模型返回的宏观事件变更应用到 state.macroWorld：
 *  - 限制活跃事件上限为 MAX_ACTIVE_MACRO_EVENTS (4)
 *  - 显式 resolved 事件归档至 chronicle
 *  - 仅明确结算，保密状态随纪要保存
 */
export function applyMacroUpdates(state, updates, { floor = 0, omen = null } = {}) {
  const mw = ensureMacroWorld(state);
  const u = (updates && typeof updates === 'object') ? updates : {};
  const now = Date.now();
  const closed = new Set();
  const privateNames = mw.events.filter(e=>e.isPublic===false).flatMap(e=>[e.title,e.missedOutcome,e.summary]).filter(Boolean);
  const before={floor,events:JSON.parse(JSON.stringify(mw.events)),chronicle:mw.chronicle.slice(),simRunsSinceMacro:mw.simRunsSinceMacro,totalRuns:mw.totalRuns,lastRunFloor:mw.lastRunFloor,lastOmenId:mw.lastOmenId};
  const stats = { added: 0, updated: 0, resolved: 0, autoMissed: 0, ripplesAdded: 0 };

  const findActive = (idOrTitle) => {
    const k = String(idOrTitle || '').trim().toLowerCase();
    if (!k) return null;
    return mw.events.find(ev =>
      String(ev.id || '').toLowerCase() === k ||
      String(ev.title || '').trim().toLowerCase() === k
    ) || null;
  };

  // 1) 显式结算
  for (const res of Array.isArray(u.resolved) ? u.resolved : []) {
    const hit = findActive(res?.id || res?.title);
    if (!hit) continue;
    if (typeof res?.outcome!=='string'||!res.outcome.trim()) continue;
    const outcome = clip(res.outcome,320);
    const publish=hit.isPublic===true && res.isPublic!==false;
    closed.add(hit.id);closed.add(hit.title.toLowerCase());
    hit.status = 'resolved';
    pushChronicle(mw, {
      id: hit.id, isPublic:publish,
      title: hit.title,
      outcome: `【世界事件落幕】${hit.title}：${outcome}`,
      status: 'resolved',
      floor: Number(floor) || 0,
      at: now,
    });
    if (publish) {
      if (pushRipple(state, `${hit.title}已有结果：${outcome}`, '大世界纪要', floor, hit.region || '')) stats.ripplesAdded++;
    }
    mw.events = mw.events.filter(e => e.id !== hit.id);
    stats.resolved++;
  }

  // 2) 更新或新增事件
  for (const raw of Array.isArray(u.events) ? u.events : []) {
    const title = clip(raw?.title, 32);
    const summary = clip(raw?.summary, 360);
    if (!title || !summary || closed.has(raw.id) || closed.has(title.toLowerCase())) continue;

    const existing = findActive(raw?.id) || findActive(title);
    const maxStage = Math.max(2, Math.min(5, Number(raw?.maxStage) || existing?.maxStage || 3));
    const stage = Math.max(1, Math.min(maxStage, existing ? existing.stage+1 : maxStage, Math.trunc(Number(raw?.stage)) || existing?.stage || 1));
    const category = VALID_CATEGORIES.has(String(raw?.category || '').toLowerCase())
      ? String(raw.category).toLowerCase()
      : (existing?.category || 'faction');
    const isPublic = existing?.isPublic!==false && (raw?.isPublic===undefined || raw.isPublic===true);
    const publicOmen = clip(raw?.publicOmen || existing?.publicOmen || (isPublic ? summary : '局势暗流涌动，外界已有零星异常风声'), 240);
    const missedOutcome = clip(raw?.missedOutcome || existing?.missedOutcome || `${title}在无人干预下按惯性走向终局`, 300);
    const factions = (Array.isArray(raw?.factions) ? raw.factions : existing?.factions || [])
      .map(f => clip(f, 24))
      .filter(Boolean)
      .slice(0, 4);

    if (existing) {
      existing.title = title;
      existing.category = category;
      existing.region = clip(raw?.region || existing.region || '外界诸域', 24);
      existing.summary = summary;
      existing.publicOmen = publicOmen;
      existing.isPublic = isPublic;
      existing.stage = stage;
      existing.maxStage = maxStage;
      existing.missedOutcome = missedOutcome;
      existing.factions = factions;
      existing.updatedFloor = Number(floor) || existing.updatedFloor || 0;
      stats.updated++;
    } else if (mw.events.length < MAX_ACTIVE_MACRO_EVENTS) {
      const baseSlug = slugEntityName(title) || `macro_${mw.totalRuns + mw.events.length + 1}`;
      let id = `mw_${baseSlug}`;
      let seq = 2;
      while (mw.events.some(e => e.id === id)) {
        id = `mw_${baseSlug}_${seq++}`;
      }
      const ev = {
        id,
        title,
        category,
        region: clip(raw?.region || '外界诸域', 18),
        summary,
        publicOmen,
        isPublic,
        stage,
        maxStage,
        missedOutcome,
        factions,
        omenId: omen?.id || '',
        status: 'active',
        createdFloor: Number(floor) || 0,
        updatedFloor: Number(floor) || 0,
      };
      mw.events.push(ev);
      stats.added++;
    }
  }

  mw.history=[...(mw.history||[]),before].slice(-12);
  // 4) 公开风声
  for (const rip of Array.isArray(u.ripples) ? u.ripples : []) {
    const txt = typeof rip === 'string' ? rip : rip?.text;
    const src = typeof rip === 'object' ? (rip?.source || '大世界风向') : '大世界风向';
    if (privateNames.some(k=>String(txt).includes(k))) continue;
    if (pushRipple(state, txt, src, floor)) stats.ripplesAdded++;
  }

  mw.simRunsSinceMacro = 0;
  mw.totalRuns += 1;
  mw.lastRunFloor = Number(floor) || mw.lastRunFloor || 0;
  if (omen?.id) mw.lastOmenId = omen.id;
  mw.updatedAt = now;
  return stats;
}

/**
 * 为推进管线（Director / Actor / Echo 前景）格式化宏观大世界局势简报。
 */
export function formatMacroWorldBrief(state, { maxItems = 4, maxChars = 2000 } = {}) {
  const mw = state?.macroWorld;
  if (!mw) return '';
  const active = (mw.events || []).filter(e => e.status === 'active').slice(0, maxItems);
  const recentChron = (mw.chronicle || []).filter(c=>c.isPublic===true).slice(-3);
  if (!active.length && !recentChron.length) return '';

  const lines = [];
  for (const ev of active) {
    const vis = ev.isPublic === false ? '暗流/未公开' : '公开征兆';
    if(ev.isPublic===false){ if(ev.publicOmen)lines.push(ev.publicOmen); continue; }
    lines.push(`- [${ev.category || 'macro'}|${ev.region || '外界'}|阶段${ev.stage}/${ev.maxStage}|${vis}] ${ev.title}：${ev.summary}${ev.publicOmen ? `（外界可见征兆：${ev.publicOmen}）` : ''}`);
  }
  for (const ch of recentChron) {
    lines.push(`- ${ch.outcome}`);
  }
  let out = lines.join('\n');
  if (out.length > maxChars) out = out.slice(0, maxChars - 1) + '…';
  return out;
}

/** 执行一次宏观大世界事件推进（默认每 2 次世界推进触发 1 次，耗 1 次副 API） */
export async function runMacroWorldAdvance({
  state,
  books = [],
  chatText = '',
  floor = 0,
  provider,
  customPrompt = '',
  fateOmenEnabled = true,
  loreMaxChars = 1400,
} = {}) {
  if (!state) return { ok: false, error: 'missing state' };
  if (!provider || typeof provider.complete !== 'function') {
    return { ok: false, error: 'missing provider' };
  }

  const mw = ensureMacroWorld(state);
  const loreSummary = extractWorldLoreSummary(books, { maxChars: loreMaxChars });
  const omen = fateOmenEnabled ? drawFateOmen() : null;
  const sys = previewMacroPrompt({ customPrompt });

  const activeText = mw.events.length
    ? mw.events.map(e =>
      `- id=${e.id} | ${e.title} [${e.category}|${e.region}|stage ${e.stage}/${e.maxStage}|${e.isPublic === false ? '机密' : '公开'}]: ${e.summary}${e.missedOutcome ? ` (到期默认:${e.missedOutcome})` : ''}`
    ).join('\n')
    : '（当前暂无活跃宏观事件，可结合当前时代局势新开 1~2 条；若局势平静也可只开 1 条微兆）';

  const recentFacts = (state.facts || [])
    .filter(f => f && !f.isSecret && !f.isFalse && typeof f.content === 'string' && f.content.trim())
    .slice(-12)
    .map(f => `- ${clip(f.content, 240)}`)
    .join('\n') || '（暂无公共事实）';

  const timeSpan = state?.clock?.lastAdvance ? `（距上次推进时间跨度：${state.clock.lastAdvance}）` : '';

  const userMsg = [
    `【当前楼层】#${floor}${timeSpan}`,
    loreSummary ? `【世界书核心设定与势力（0调用提纯）】\n${loreSummary}` : '',
    omen ? `【本轮随机命运签（用于打破推演惯性，可自然化用为一条风向）】\n${omen.title}：${omen.hint}` : '',
    `【当前进行中的宏观事件（最多 ${MAX_ACTIVE_MACRO_EVENTS} 条）】\n${activeText}`,
    `【主线近期已知公共事实】\n${recentFacts}`,
    chatText ? `【最近完整正文余波（供把握局势基调与节奏）】\n${clip(chatText, 8000)}` : '',
    '请推进上述已有宏观事件（stage >= maxStage 的应结算或给出清晰结果），并酌情补充新风向。输出严格 JSON。',
  ].filter(Boolean).join('\n\n');

  const fullPrompt = `${sys}\n\n${userMsg}`;
  let res;
  try {
    res = await provider.complete({ prompt: fullPrompt, maxTokens: 3072, purpose: 'world-macro' });
  } catch (e) {
    return { ok: false, error: String(e?.message || e), omen, loreChars: loreSummary.length };
  }
  if (res?.ok === false || !res?.text) {
    return { ok: false, error: res?.error || 'macro provider failed', omen, loreChars: loreSummary.length };
  }

  const parsed = extractJson(res.text);
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: '宏观事件输出 JSON 解析失败', raw: String(res.text || '').slice(0, 300), omen, loreChars: loreSummary.length };
  }

  const applied = applyMacroUpdates(state, parsed, { floor, omen });
  return {
    ok: true,
    applied,
    omen,
    loreChars: loreSummary.length,
    activeCount: mw.events.length,
    chronicleCount: mw.chronicle.length,
  };
}

export function setMacroEventStatus(state, id, status = 'resolved') {
  const mw = ensureMacroWorld(state);
  const idx = mw.events.findIndex(e => e.id === id);
  if (idx < 0) return false;
  const ev = mw.events[idx];
  if (status === 'resolved' || status === 'missed') {
    pushChronicle(mw, {
      id: ev.id, isPublic:ev.isPublic===true,
      title: ev.title,
      outcome: `${status === 'missed' ? '【既成事实】' : '【手动完结】'}${ev.title}：${status==='missed' ? ev.missedOutcome || ev.summary : ev.summary}`,
      status,
      floor: Number(ev.updatedFloor) || 0,
      at: Date.now(),
    });
    mw.events.splice(idx, 1);
    mw.updatedAt = Date.now();
    return true;
  }
  ev.status = status;
  mw.updatedAt = Date.now();
  return true;
}

export function removeMacroEvent(state, id) {
  const mw = ensureMacroWorld(state);
  const before = mw.events.length;
  mw.events = mw.events.filter(e => e.id !== id);
  if (mw.events.length !== before) {
    mw.updatedAt = Date.now();
    return true;
  }
  return false;
}

export function clearMacroWorld(state) {
  const mw = ensureMacroWorld(state);
  mw.events = [];
  mw.chronicle = [];
  mw.history=[];
  mw.simRunsSinceMacro = 0;
  mw.updatedAt = Date.now();
  return true;
}
