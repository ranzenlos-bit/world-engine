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
  { id: 'omen_fracture', title: '合作分歧', hint: '原本合作的双方对资源分配或下一步计划有了不同意见。' },
  { id: 'omen_vacuum', title: '负责人缺席', hint: '一名负责人暂时无法处理事务，有人尝试接手。' },
  { id: 'omen_shortage', title: '供应减少', hint: '一种常用物品或服务突然变得难以获得，价格可能受到影响。' },
  { id: 'omen_weather', title: '环境变化', hint: '当地环境出现变化，影响日常活动或交通。' },
  { id: 'omen_relic', title: '旧资料重现', hint: '有人重新发现了一份旧记录或一件物品。' },
  { id: 'omen_rumor', title: '消息扩散', hint: '一条还没核实的消息在某个群体中传播，引发了不同反应。' },
  { id: 'omen_pact', title: '私下协商', hint: '两方私下交换了条件，其他人只能了解公开的结果。' },
  { id: 'omen_debt', title: '旧事重提', hint: '有人提起一项没有兑现的承诺，希望得到答复。' },
  { id: 'omen_breach', title: '协议变化', hint: '有人开始试探一项长期有效的约定是否仍被遵守。' },
  { id: 'omen_border', title: '人员调动', hint: '某个区域的人员或设备安排发生了变化。' },
  { id: 'omen_succession', title: '人事调整', hint: '负责人可能更换，相关人员重新考虑自己的计划。' },
  { id: 'omen_audit', title: '临时检查', hint: '有人开始核对记录或检查某项工作的进度。' },
  { id: 'omen_ritual', title: '活动筹备', hint: '一项符合当地习惯的公共活动即将举行，影响了参与者的安排。' },
  { id: 'omen_embargo', title: '通行受限', hint: '某条通道暂时关闭或改变通行条件。' },
  { id: 'omen_vanish', title: '联系中断', hint: '一名外出办事的人没有按时回复，原因还不清楚。' },
  { id: 'omen_betrayal', title: '信息外泄', hint: '组织内部有人怀疑信息外泄，开始排查知情范围。' },
  { id: 'omen_awakening', title: '活动增多', hint: '一个沉寂了一段时间的团体重新开始频繁活动。' },
  { id: 'omen_migration', title: '人员流动', hint: '近期有一批外来人员进入同一区域。' },
  { id: 'omen_bounty', title: '征集线索', hint: '有人开始寻找一件物品，或为可靠线索提供报酬。' },
  { id: 'omen_tribunal', title: '内部讨论', hint: '相关人员正在讨论责任归属，结论尚未公开。' },
  { id: 'omen_eclipse', title: '信号异常', hint: '某个地区常用的联系方式暂时失效。' },
  { id: 'omen_tremor', title: '设施故障', hint: '日常使用的设施出现问题，影响了周边人员。' },
]);

export const DEFAULT_MACRO_PROMPT = `你负责记录玩家和熟人视野以外的世界变化。用自然、简洁的现代中文概括事实，保留原作中的称呼。事件规模、表达和传播方式应当符合当前角色卡、时代和实际环境。
规则：
1. 事件应有具体原因，例如组织的决定、资源变化或环境影响。不要假定一切围绕玩家发生。
2. 不替玩家做决定。只在有因果依据时说明某件事怎样影响玩家所在的环境。
3. 同时进行的事件最多 4 条。根据时间和干预证据判断进度。条件满足才在 resolved 写 outcome，事件到达最后阶段也不自动结束。
4. 未公开的事件（isPublic: false）只在 publicOmen 描述旁人能观察到的现象，不透露原因、身份或秘密。
只输出严格 JSON 对象，不要解释文字：
{
  "events": [
    {
      "id": "可选，更新已有事件时填原 id",
      "title": "宏观事件短标题（<=16字）",
      "category": "faction|economy|anomaly|crisis|politics",
      "region": "主要波及区域（<=16字）",
      "summary": "当前变化（<=70字）",
      "publicOmen": "外界可见的现象，不透露秘密（<=45字）",
      "isPublic": true,
      "stage": 1,
      "maxStage": 3,
      "missedOutcome": "没有人干预时可能的结果（<=60字）",
      "factions": ["相关组织A", "相关组织B"]
    }
  ],
  "resolved": [
    { "id": "已完结事件id或标题", "outcome": "既成事实的最终结果（<=60字）", "isPublic": true }
  ],
  "ripples": [
    { "text": "普通人有渠道了解的变化（<=55字）", "source": "公开消息" }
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
      if (book?.referenceOnly||!rawEntry||isDisabledEntry(rawEntry)||rawEntry.constant===false||
          rawEntry.constant!==true&&(rawEntry.key?.length||rawEntry.keys?.length)||
          rawEntry.currentSelection||rawEntry.isSecret||rawEntry.isPublic===false||rawEntry.private||
          /<%|%>|{{|}}|^\s*@@|秘密|机密|私密|隐藏身份|剧透/m.test(rawEntry.content)) continue;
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
  const body=String(text||'').trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1');
  try {return JSON.parse(body)} catch {return null}
}

function pushRipple(state, text, source = '公开消息', floor = 0, region = '') {
  const clean = clip(text, 300);
  if (!clean || clean.length < 6) return false;
  if (!Array.isArray(state.publicRipples)) state.publicRipples = [];
  if (state.publicRipples.some(r => String(r?.text || '') === clean)) return false;
  const entry = { text: clean, source: clip(source || '公开消息', 24), floor: Number(floor) || 0 };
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
export function applyMacroUpdates(state, updates, { floor = 0, omen = null, rulings } = {}) {
  const mw = ensureMacroWorld(state);
  const u = (updates && typeof updates === 'object') ? updates : {};
  const now = Date.now();
  const closed = new Set();
  const privateNames = mw.events.filter(e=>e.isPublic===false).flatMap(e=>[e.title,e.missedOutcome,e.summary]).filter(Boolean);
  const before={floor,events:JSON.parse(JSON.stringify(mw.events)),chronicle:mw.chronicle.slice(),simRunsSinceMacro:mw.simRunsSinceMacro,totalRuns:mw.totalRuns,lastRunFloor:mw.lastRunFloor,lastOmenId:mw.lastOmenId};
  const stats = { added: 0, updated: 0, resolved: 0, autoMissed: 0, ripplesAdded: 0 };
  if(rulings?.held)stats.held=rulings.held;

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
    const ruling=rulings?.judgments.get(hit.id);
    if(hit.risk&&!ruling)continue;
    if(ruling?.actor){
      const who=state.actors.find(a=>a.id===ruling.actor);
      if(!who||who.alive===false||who.offstageEnd)continue;
      who.offstageEnd=ruling;
      who.alive=false;
    }
    const publish=!ruling&&hit.isPublic===true && res.isPublic!==false;
    closed.add(hit.id);closed.add(hit.title.toLowerCase());
    hit.status = 'resolved';
    pushChronicle(mw, {
      id: hit.id, isPublic:publish,...(ruling?{ruling}:{}),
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
    const risk=rulings?.risks.get(title);
    const maxStage = Math.max(2, Math.min(5, Number(raw?.maxStage) || existing?.maxStage || 3));
    const stage = Math.max(1, Math.min(maxStage, existing ? existing.stage+1 : maxStage, Math.trunc(Number(raw?.stage)) || existing?.stage || 1));
    const category = VALID_CATEGORIES.has(String(raw?.category || '').toLowerCase())
      ? String(raw.category).toLowerCase()
      : (existing?.category || 'faction');
    const isPublic = existing?.isPublic!==false && (raw?.isPublic===undefined || raw.isPublic===true);
    const publicOmen = clip(raw?.publicOmen || existing?.publicOmen || (isPublic ? summary : '目前没有可公开的具体信息'), 240);
    const missedOutcome = clip(raw?.missedOutcome || existing?.missedOutcome || `${title}的后续结果有待确认`, 300);
    const factions = (Array.isArray(raw?.factions) ? raw.factions : existing?.factions || [])
      .map(f => clip(f, 24))
      .filter(Boolean)
      .slice(0, 4);

    if (existing) {
      if(risk&&!existing.risk)existing.risk=risk;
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
      while (mw.events.some(e => e.id === id)||mw.chronicle.some(e=>e.id===id)) {
        id = `mw_${baseSlug}_${seq++}`;
      }
      const ev = {
        id,
        title,
        ...(risk?{risk}:{}),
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

  const stack=mw.history||=[];
  if(!stack.length&&mw.droppedThrough==null)mw.droppedThrough=-1;
  stack.push(before);
  if(stack.length>12)mw.droppedThrough=Math.max(mw.droppedThrough??-1,stack.shift().floor);
  // 4) 公开风声
  for (const rip of Array.isArray(u.ripples) ? u.ripples : []) {
    const txt = typeof rip === 'string' ? rip : rip?.text;
    const src = typeof rip === 'object' ? (rip?.source || '公开消息') : '公开消息';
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
export function formatMacroWorldBrief(state, { visible = s=>s, maxItems = 4, maxChars = 2000 } = {}) {
  const mw = state?.macroWorld;
  if (!mw) return '';
  const active = (mw.events || []).filter(e => e.status === 'active').slice(0, maxItems);
  const recentChron = (mw.chronicle || []).filter(c=>c.isPublic===true).slice(-3);
  if (!active.length && !recentChron.length) return '';

  const lines = [];
  for (const ev of active) {
    const vis = ev.isPublic === false ? '未公开' : '公开信息';
    if(ev.isPublic===false){ if(ev.publicOmen)lines.push(visible(ev.publicOmen)); continue; }
    lines.push(`- [${ev.category || 'macro'}|${ev.region || '外界'}|阶段${ev.stage}/${ev.maxStage}|${vis}] ${visible(ev.title)}：${visible(ev.summary)}${ev.publicOmen ? `（外界可见征兆：${visible(ev.publicOmen)}）` : ''}`);
  }
  for (const ch of recentChron) {
    lines.push(`- ${visible(ch.outcome)}`);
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
  world = '', locked = false,
  visible = s=>s,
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

  const inWorld=x=>!world||(x.world?x.world===world:!locked);
  const active=mw.events.filter(inWorld);
  const activeText = active.length
    ? active.map(e =>
      `- id=${e.id} | ${visible(e.title)} [${e.category}|${e.region}|stage ${e.stage}/${e.maxStage}|${e.isPublic === false ? '机密' : '公开'}]: ${visible(e.summary)}${e.missedOutcome ? ` (到期默认:${visible(e.missedOutcome)})` : ''}`
    ).join('\n')
    : '（当前没有进行中的事件。只有在已有事实支持时才新增事件，允许返回空数组。）';

  // Macro planning can receive an unfiltered chat tail from both host entry points.
  // Retain public context, excluding personal reports and exact private records before clipping.
  const publicFact=f=>f&&inWorld(f)&&!f.isSecret&&f.isPublic!==false&&!f.requiresAbilities?.length&&
    !f.isFalse&&!f.retracted&&!f.pendingHistory&&!(f.floor>floor);
  const privateText = [
    ...(state.facts || []).filter(f=>f&&!publicFact(f)).map(f => f.content),
    ...mw.events.filter(e=>!inWorld(e)).flatMap(e=>[e.title,e.summary]),
    ...(state.grants || []).map(g => g.distortedContent),
  ].filter(v => typeof v==='string').map(v => v.trim().replace(/[。！？]+$/,'')).filter(v=>v.length>=2);
  const publicOnly = value => {
    let result = String(value || '');
    for (const words of privateText) if (result.includes(words)) result=result.replaceAll(words,'〔未获知〕');
    return result;
  };
  const recentFacts = (state.facts || [])
    .filter(f => publicFact(f) && typeof f.content === 'string' && f.content.trim())
    .slice(-12)
    .map(f => `- ${clip(visible(f.content), 240)}`)
    .join('\n') || '（暂无公共事实）';

  const userMsg = [
    `【当前楼层】#${floor}`,
    loreSummary ? `【相关背景与组织设定】\n${loreSummary}` : '',
    omen ? `【可选参考情境（不是事实，缺少依据或不符合设定时忽略）】\n${omen.title}：${omen.hint}` : '',
    `【当前进行中的宏观事件（最多 ${MAX_ACTIVE_MACRO_EVENTS} 条）】\n${activeText}`,
    `【主线近期已知公共事实】\n${recentFacts}`,
    chatText ? `【最近剧情（参考时间和环境）】\n${clip(publicOnly(visible(chatText)), 8000)}` : '',
    '只更新有依据的事件。即使 stage >= maxStage，也要确认时间、条件和干预结果后才能结算。只输出 JSON。',
  ].filter(Boolean).join('\n\n');

  const fullPrompt = publicOnly(`${sys}\n\n${userMsg}`);
  let res;
  try {
    res = await provider.complete({ prompt: fullPrompt, maxTokens: 3072, purpose: 'world-macro' });
  } catch (e) {
    return { ok: false, error: String(e?.message || e), omen, loreChars: loreSummary.length };
  }
  if (res?.ok === false || res?.incomplete || res?.truncated || !res?.text ||
      res.finishReason&&!/^(stop|end_turn|stop_sequence|completed|complete|eos|eos_token|end)$/i.test(res.finishReason)) {
    return { ok: false, error: res?.error || 'macro provider failed', omen, loreChars: loreSummary.length };
  }

  const parsed = extractJson(res.text);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) ||
      !['events','resolved','ripples'].some(k=>Array.isArray(parsed[k]))) {
    return {ok:false,error:'宏观回复缺少完整 JSON 或必要字段',omen,loreChars:loreSummary.length};
  }

  const applied = applyMacroUpdates(state, parsed, { floor, omen, rulings:res.rulings });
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
  mw.history=[];delete mw.droppedThrough;
  mw.simRunsSinceMacro = 0;
  mw.updatedAt = Date.now();
  return true;
}
