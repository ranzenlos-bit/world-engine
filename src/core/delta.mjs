import { appendGrant, witnessScope, grantKey, knowledgeView } from './knowledge.mjs';
import { rewindLiving } from './living.mjs';
// src/core/delta.mjs
// 解析模型输出的 <ep_delta>，并合并进图谱状态；支持按楼层回滚。
// 纯函数，无 IO；解析失败一律返回 null 或空结果，绝不抛错。
import { normalizeEntityName, slugEntityName, lookupCanonical, buildCanonical } from './normalize.mjs';

const TAG_OPEN = '<ep_delta>';
const TAG_CLOSE = '</ep_delta>';

const PSEUDO_ACTOR_EXACT_RE = /^(?:旁白|叙述者|叙述|系统|规则|提示|模板|示例|设定|世界观|主持人|裁判|未知|无名|众人|路人|玩家视角|GM|DM|OOC|AI|Assistant|System|Narrator|Observer)$/i;
const PSEUDO_ACTOR_SUFFIX_RE = /(?:视角|审查|规则|机制|系统|提示词|面板|插件|模块|模板|日志|状态栏|旁白|法则|说明|指南)$/;
const PSEUDO_ACTOR_PHRASE_RE = /(?:合理性审查|审查性|防全知|世界引擎|上帝视角|全知视角|第三人称|第一人称|刷新规则)/;

/**
 * 判断名字是否为非人物的元词/系统视角词（如「审查性视角」「旁白」「系统」）。
 */
export function isPseudoActorName(rawName) {
  const raw = String(rawName || '').trim();
  const t = normalizeEntityName(raw) || raw;
  if (!t) return true;
  if (t.length > 24) return true;
  if (PSEUDO_ACTOR_EXACT_RE.test(t)) return true;
  if (PSEUDO_ACTOR_SUFFIX_RE.test(t)) return true;
  if (PSEUDO_ACTOR_PHRASE_RE.test(raw) || PSEUDO_ACTOR_PHRASE_RE.test(t)) return true;
  return false;
}

function normIgnoreKey(rawName) {
  const raw = String(rawName || '').trim();
  return (normalizeEntityName(raw) || raw).toLowerCase();
}

/** 判断某角色名是否已被当前聊天拉黑屏蔽（防复活） */
export function isActorIgnored(state, rawName) {
  const list = Array.isArray(state?.ignoredActors) ? state.ignoredActors : [];
  if (!list.length) return false;
  const rawLow = String(rawName || '').trim().toLowerCase();
  const normLow = normIgnoreKey(rawName);
  return list.some(item => {
    const k = normIgnoreKey(item);
    return (k && k === normLow) || (k && k === rawLow);
  });
}

/** 将角色名加入本聊天屏蔽列表 */
export function addIgnoredActor(state, name) {
  if (!state || typeof state !== 'object') return false;
  const label = normalizeEntityName(name) || String(name || '').trim();
  if (!label) return false;
  if (!Array.isArray(state.ignoredActors)) state.ignoredActors = [];
  if (isActorIgnored(state, label)) return false;
  state.ignoredActors.push(label);
  return true;
}

/** 从本聊天屏蔽列表移除指定名字 */
export function unignoreActor(state, name) {
  if (!state || !Array.isArray(state.ignoredActors)) return false;
  const target = normIgnoreKey(name);
  const before = state.ignoredActors.length;
  state.ignoredActors = state.ignoredActors.filter(item => normIgnoreKey(item) !== target);
  return state.ignoredActors.length < before;
}

/** 去掉 markdown 围栏，方便后面 JSON.parse */
function stripFences(text) {
  return String(text || '')
    .replace(/^\s*```[a-zA-Z]*\s*/, '')
    .replace(/\s*```\s*$/, '');
}

/** 从文本里取出第一个平衡的大括号块 */
function firstBalancedObject(text) {
  const s = String(text || '');
  const start = s.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  return null;
}

/** 宽容修补：尾逗号、单引号键值、全角引号、注释 */
function repairJson(text) {
  let s = String(text || '');
  s = s.replace(/\/\/[^\n]*/g, '');
  s = s.replace(/\/\*[\s\S]*?\*\//g, '');
  s = s.replace(/[“”]/g, '"').replace(/[‘’]/g, "'");
  // 单引号 → 双引号（只处理没有双引号包裹的简单情况）
  if (!s.includes('"') && s.includes("'")) s = s.replace(/'/g, '"');
  s = s.replace(/,\s*([}\]])/g, '$1');
  return s;
}

/**
 * 解析 <ep_delta>。
 * 返回 { delta, raw } 或 null。
 */
export function parseDelta(messageText) {
  const text = String(messageText || '');
  const candidates = [];

  // 优先取最后一个 <ep_delta>（避免正文里顺口提到该标签时误命中）
  const lastOpen = text.lastIndexOf(TAG_OPEN);
  const firstOpen = text.indexOf(TAG_OPEN);
  for (const open of (lastOpen >= 0 && lastOpen !== firstOpen ? [lastOpen, firstOpen] : [lastOpen])) {
    if (open < 0) continue;
    const from = open + TAG_OPEN.length;
    const close = text.indexOf(TAG_CLOSE, from);
    const body = close >= 0 ? text.slice(from, close) : text.slice(from);
    if (body) candidates.push(body);
  }

  // 没有块或标签段解析失败时，退一步：整条消息里找带目标字段的 JSON 对象
  candidates.push(text);

  for (const cand of candidates) {
    const cleaned = stripFences(cand).trim();
    for (const attempt of [cleaned, firstBalancedObject(cleaned), repairJson(firstBalancedObject(cleaned) || cleaned)]) {
      if (!attempt) continue;
      try {
        const obj = JSON.parse(attempt);
        if (obj && typeof obj === 'object' &&
            (Array.isArray(obj.f) || Array.isArray(obj.m) || Array.isArray(obj.i) ||
             Array.isArray(obj.r) || Array.isArray(obj.alias) || obj.t || typeof obj.time==='string')) {
          return { delta: normalizeDelta(obj), raw: attempt };
        }
      } catch { /* 继续尝试 */ }
    }
  }
  return null;
}

const VALID_SOURCE_TYPES = new Set(['ACTOR', 'WITNESS', 'HEARSAY', 'INFERRED', 'RUMOR_FALSE']);

function normalizeSourceType(raw) {
  const up = String(raw || '').trim().toUpperCase();
  if (VALID_SOURCE_TYPES.has(up)) return up;
  if (/^(SEEN|SAW|OBSERVE|OBSERVED)$/.test(up)) return 'WITNESS';
  if (/^(HEARD|TOLD)$/.test(up)) return 'HEARSAY';
  if (up === 'RUMOR') return 'RUMOR_FALSE';
  return null;
}

/** 把简写字段展开成稳定结构 */
export function normalizeDelta(obj) {
  const facts = Array.isArray(obj.f) ? obj.f : [];
  const moves = Array.isArray(obj.m) ? obj.m : [];
  return {
    time: typeof obj.t === 'string' ? obj.t : typeof obj.time === 'string' ? obj.time : null,
    facts: facts.map(f => {
      // A receipt is its own event at viewing time. Do not copy observers
      // of the original action or leak its contents via an implicit witness.
      if(!f||typeof f!=='object'||Array.isArray(f))return null;
      if(Object.hasOwn(f,'observer')){
        const who=typeof f.observer==='string'?f.observer.trim():'';
        if(!who||who.length>48||/[<>\r\n|、，,]/u.test(who)||isPseudoActorName(who))return null;
        f={...f,w:[who],g:[],s:1};
      }
      return {
        ...(f.observer?{observationOnly:true}:{}),
        content: String(f.c || '').trim(),
        entities: (Array.isArray(f.e) ? f.e : []).map(e => {
          if (e && typeof e === 'object') {
            return { name: String(e.n || e.name || ''), type: e.t ? String(e.t).toLowerCase() : null };
          }
          return { name: String(e), type: null };
        }).filter(e => e.name),
        keywords: (Array.isArray(f.k) ? f.k : []).map(String),
        isSecret: f.s === 1 || f.s === true,
        isFalse: f.x === 1 || f.x === true,
        requiresAbilities: (Array.isArray(f.a) ? f.a : []).map(String),
        present: (Array.isArray(f.w) ? f.w : []).map(String).filter(Boolean),
        grants: (Array.isArray(f.g) ? f.g : []).map(g => ({
          actorName: String(g.a || '').trim(),
          sourceType: g.t==='HISTORY' ? 'HISTORY' : normalizeSourceType(g.t),
          ...(g.t === 'HISTORY' && typeof g.evidence === 'string' ? {evidence:g.evidence.trim()} : {}),
          missingText: g.d !== undefined && g.d !== null && (typeof g.d !== 'string' || !g.d.trim()),
          distorted: typeof g.d === 'string' ? g.d.trim() || null : null,
          basis: (Array.isArray(g.b) ? g.b : []).map(String),
          noticedCue: g.n ? String(g.n) : null,
        })).filter(g => g.actorName),
      };
    }).filter(f => f?.content),
    moves: moves.map(m => ({
      actorName: String(m.n || '').trim(),
      placeName: m.p ? String(m.p) : null,
    })).filter(m => m.actorName),
    items: (Array.isArray(obj.i) ? obj.i : []).map(x => ({
      name: String(x.n || '').trim(),
      act: String(x.act || x.a || '').trim(),
      by: String(x.by || x.b || '').trim(),
      to: x.to ? String(x.to).trim() : null,
    })).filter(x => x.name && x.act),
    relations: (Array.isArray(obj.r) ? obj.r : []).map(x => ({
      a: String(x.a || '').trim(),
      b: String(x.b || '').trim(),
      chg: String(x.chg || x.c || '').trim(),
    })).filter(x => x.a && x.b),
    aliases: (Array.isArray(obj.alias) ? obj.alias : []).map(x => ({
      from: String(x?.from || x?.a || '').trim(),
      to: String(x?.to || x?.b || '').trim(),
      isSecret: x?.s === undefined ? (x?.secret === undefined ? true : Boolean(x.secret)) : (x.s === 1 || x.s === true),
      knownBy: Array.isArray(x?.k)
        ? x.k.map(String).filter(Boolean)
        : (Array.isArray(x?.knownBy) ? x.knownBy.map(String).filter(Boolean) : []),
      active: x?.active === true || x?.active === 1,
    })).filter(x => x.from && x.to && x.from !== x.to),
  };
}

const SKILL_HINT = /(术|咒|火球|斩|拳|踢|步|诀|奥义|禁忌|龙息|护盾|治愈|毒|波|弹|刃|击|法|技|式|阵|印|符|嗥|吼|啸)$|(禁忌|奥义|秘法|连击|蓄力)/;
const FACTION_HINT = /(会|派|门|帮|团|军|盟|教|阁|宗|府|司|局|队|社|堂)$/;
// 地名后缀必须锚定在结尾：否则「蚀鳞暗渠水蜥」会被「渠」误判成地点
const PLACE_HINT = /(市|街|巷|楼|阁|厅|殿|塔|桥|渡|港|湾|谷|山|河|渠|洞|井|村|镇|城|关|门|铺|院|园|场|道|堤|栅|窖|口|岸|站|馆|店|寺|观|庙|营|寨|堡|庭|廊)$/;
const ITEM_HINT = /(刀|剑|枪|弓|弩|甲|盾|盔|靴|袍|戒|链|符|卷|册|瓶|袋|箱|匣|钥|锁|珠|石|玉|晶|片|牌|印|针|线|绳|带|环|镜|灯|扇|伞)$/;

const KINDS = ['actor', 'place', 'item', 'skill', 'faction', 'other'];

/** 模型显式标注优先；否则按后缀猜；猜不出归 other，不硬塞成 item */
export function classifyEntity(name, given) {
  const g = String(given || '').toLowerCase();
  if (g && KINDS.includes(g)) return g;
  const n = String(name || '');
  if (!n) return 'other';
  if (PLACE_HINT.test(n)) return 'place';
  if (FACTION_HINT.test(n)) return 'faction';
  if (SKILL_HINT.test(n)) return 'skill';
  if (ITEM_HINT.test(n)) return 'item';
  return 'other';
}

const GENERIC_PLACE_NAMES = new Set([
  '卡塞尔学院', '芝加哥', '东京', '北京', '上海', '南京', '横滨',
  '学院', '图书馆', '办公室', '客厅', '餐厅', '卧室', '宿舍',
  '走廊', '大厅', '门口', '街道', '港口', '海边', '森林', '广场',
]);

function slug(s) {
  return String(s || '').trim().replace(/\s+/g, '_');
}

function ensurePlace(state, rawName, floor = null) {
  const raw = String(rawName || '').trim();
  if (!raw) return null;
  const name = normalizeEntityName(raw) || raw;
  const canonId = lookupCanonical(state, raw) || lookupCanonical(state, name);
  if (canonId && state.places.some(p => p.id === canonId)) return canonId;

  const hit = state.places.find(p =>
    p.name === raw || p.name === name || normalizeEntityName(p.name) === name,
  );
  if (hit) return hit.id;

  // 简称/全称后缀归一化（如 已有「卡塞尔学院·A区深海高压模拟测试馆」，新来「A区深海高压模拟测试馆」直接归并）
  const suffixHit = state.places.find(p => {
    const pn = String(p?.name || '').trim();
    if (!pn) return false;
    if (name.length >= 5 && !GENERIC_PLACE_NAMES.has(name) && (pn.endsWith(`·${name}`) || pn.endsWith(`-${name}`))) {
      return true;
    }
    if (pn.length >= 5 && !GENERIC_PLACE_NAMES.has(pn) && (name.endsWith(`·${pn}`) || name.endsWith(`-${pn}`))) {
      return true;
    }
    return false;
  });
  if (suffixHit) {
    // 若先建了短名、后出现两段完整全称（非三段国家前缀），顺手将名称升格并保留原 ID
    if (name.length > suffixHit.name.length && name.split('·').length <= 2) {
      suffixHit.name = name;
    }
    return suffixHit.id;
  }

  const id = `p_${slugEntityName(name) || slug(name)}`;
  const entry = { id, name, links: [] };
  if (Number.isFinite(floor)) entry.createdFloor = floor;
  state.places.push(entry);
  if (!state.entityKinds) state.entityKinds = {};
  state.entityKinds[id] = 'place';
  return id;
}

function ensureActor(state, rawName, floor = null) {
  const raw = String(rawName || '').trim();
  if (!raw) return null;
  const name = normalizeEntityName(raw) || raw;
  const canonId = lookupCanonical(state, raw) || lookupCanonical(state, name);
  if (canonId && state.actors.some(a => a.id === canonId)) return canonId;

  const hit = state.actors.find(a =>
    a.name === raw || a.name === name || normalizeEntityName(a.name) === name
    || (a.aliases || []).some(al => al === raw || al === name)
    || (a.identities || []).some(idObj => idObj?.name === raw || idObj?.name === name),
  );
  if (hit) return hit.id;

  // 新建前拦截「审查性视角 / 旁白 / 系统」等伪角色词及用户屏蔽名
  if (isPseudoActorName(raw) || isPseudoActorName(name)) return null;
  if (isActorIgnored(state, raw) || isActorIgnored(state, name)) return null;

  const prefix = 'e_' + (slugEntityName(name) || slug(name));
  let id = prefix;
  for (let suffix=2; state.actors.some(a=>a.id===id); suffix++) id=prefix+'_'+suffix;
  const entry = {
    id, name, aliases: [], place: null, goal: null, schedule: [],
    abilities: [], alive: true, lastSeenFloor: Number.isFinite(floor) ? floor : null,
  };
  if (Number.isFinite(floor)) entry.createdFloor = floor;
  state.actors.push(entry);
  if (!state.entityKinds) state.entityKinds = {};
  state.entityKinds[id] = 'actor';
  return id;
}

// Collect remaining dependencies once per batch. Indexes (canonical, entityKinds)
// are derived from actors, so their own entries cannot keep an actor alive.
export function actorLinks(state, candidates, prefs = {}) {
  const ids = new Set(), names = new Map(), keep = new Map();
  // A single verified dependency suffices to block release.
  const pin = (id,kind='identity') => { if (ids.has(id) && !keep.has(id)) keep.set(id,kind); };
  const byName = name => {
    if (typeof name !== 'string') return;
    pin(name);
    for (const id of names.get(name.trim()) || []) pin(id);
  };
  for (const a of candidates) {
    if (!a?.id || ids.has(a.id)) return null;
    ids.add(a.id);
    for (const name of [a.name, ...(a.aliases || []), ...(a.identities || []).map(x=>x?.name)]) {
      if (!name) continue;
      if (!names.has(name)) names.set(name, []);
      names.get(name).push(a.id);
    }
  }
  if (!ids.size) return keep;
  const unique = new Set();
  for (const a of state.actors) {
    if (!a?.id || unique.has(a.id)) return null;
    unique.add(a.id);
  }
  for (const f of state.facts || []) for (const id of f.entities || []) pin(id,'fact');
  for (const g of state.grants || []) {
    pin(g.actorId,'knowledge'); pin(g.sourceNpcId,'knowledge'); pin(g.transit?.source,'message'); pin(g.transit?.target,'message');
  }
  for (const a of state.actors) {
    for (const mask of a.identities || []) for (const id of mask.knownBy || []) pin(id);
    if (a.identities?.length || a.moveSources?.length || a.relation || a.place || a.goal ||
        Number.isFinite(a.lastSimFloor) || state.customAvatars?.[a.id]) pin(a.id);
  }
  for (const value of [prefs.protected,prefs.allow,prefs.preserve,...(state.ignoredActors || [])])
    for (const n of String(value || '').split(/[、,，\n]/)) byName(n);
  // Check structural references in saved data too. Include both ends of a
  // message and names in older relation records. Do not search story text.
  const seen = new Set();
  function visit(row,kind) {
    if (!row || typeof row !== 'object' || seen.has(row)) return;
    seen.add(row);
    for (const [k,v] of Object.entries(row)) {
      if (!Array.isArray(row)) pin(k,kind);
      if (typeof v === 'string') {
        pin(v,kind);
        if (['a','b','who','source','target','seeking','actor','name'].includes(k)) byName(v);
      } else if (v && typeof v === 'object') visit(v,kind);
    }
  }
  const kinds = new Map([['tasks','task'],['history','history'],['mail','message'],['review','review'],
    ['arcs','cause'],['entryCues','cause'],['flags','protection']]);
  for (const [k,v] of Object.entries(state)) {
    if (['actors','canonical','entityKinds','facts','grants','places','customAvatars'].includes(k)) continue;
    if (k==='living') {
      for(const [key,rows] of Object.entries(v||{})) visit(rows,kinds.get(key));
    } else visit(v,kinds.get(k));
  }
  return keep;
}

function discardUnaccepted(state, candidates, present, meta) {
  if (!candidates.size) return;
  const active = state.actors.filter(a => candidates.has(a) && !present.has(a.id));
  if (!active.length) return;
  const pins = actorLinks(state, active, meta.preferences);
  if (!pins) return;
  // This pass owns only rows staged solely to resolve grant names. Never
  // call removeActor here: it could edit accepted history or ignored names.
  let drop;
  if (meta.planRetention) {
    const plan = meta.planRetention({complete:true,
      candidates:active.map(a=>({key:a.id,origin:'temporary'})),
      refs:Array.from(pins,([key,kind])=>({key,kind}))});
    if (!plan.ok) return;
    drop = new Set(plan.rows.filter(r=>r.decision==='release').map(r=>r.key));
  } else {
    drop = new Set(active.filter(a=>!pins.has(a.id)).map(a=>a.id));
  }
  if (!drop.size) return;
  state.actors = state.actors.filter(a=>!candidates.has(a) || !drop.has(a.id));
  for (const id of drop) delete state.entityKinds[id];
}

// A second public observation can supply a missing witness. Matching text
// alone cannot authorize a private, revised or historical fact.
function supplementWitnesses(state, fact, f, meta, result, day) {
  if (!f.present?.length || meta.archive || meta.history || !Number.isSafeInteger(fact.floor) ||
      fact.origin !== 'ep_delta' || fact.day !== day || fact.isSecret !== false || f.isSecret ||
      fact.isFalse || f.isFalse || fact.pendingHistory || f.pendingHistory || fact.retracted ||
      fact.requiresAbilities?.length || f.requiresAbilities?.length || fact.backfillSource ||
      fact.supersedesFactId || fact.world || fact.placeId || fact.entities?.length || f.entities?.length ||
      state.facts.some(other=>other!==fact && other.floor===fact.floor && other.content===fact.content)) return;
  const constrained = new Set((f.grants||[]).map(g=>findActorInState(state,g.actorName)?.id));
  for(const name of f.present){
    if (ambiguousName(state,name)) continue;
    const who = findActorInState(state,name);
    if(!who || who.world || constrained.has(who.id) ||
       state.grants.some(g=>g.factId===fact.id && g.actorId===who.id))continue;
    if(appendGrant(state,{factId:fact.id,actorId:who.id,sourceType:'WITNESS',sourceNpcId:null,
      distortedContent:null,basisFactIds:[],noticedCue:null,knownAtDay:day,knownAtFloor:fact.floor}))
      result.grantsAdded++;
  }
}

/**
 * 合并增量到状态（原地修改 state）。
 * 返回统计与错误列表。
 */
export function applyDelta(state, delta, meta = {}) {
  const floor = Number.isFinite(meta.floor) ? meta.floor : null;
  const day = Number.isFinite(meta.day) ? meta.day : (state.clock?.day ?? 0);
  const result = { factsAdded: 0, grantsAdded: 0, actorsAdded: 0, placesAdded: 0, moves: 0, errors: [] };

  if (!delta) { result.errors.push('空增量'); return result; }
  if (!state.entityKinds) state.entityKinds = {};

  if (floor !== null && !meta.history && !meta.archive) {
    if (!Number.isSafeInteger(state.historyBefore)) state.historyBefore = state.facts.length || state.grants.length ? 0 : Math.max(0,floor);
    else state.historyBefore = Math.min(state.historyBefore, Math.max(0,floor));
  }
  // Only the selected foreground edition may publish time. An archive batch,
  // untrusted tag or graph repair must never advance a clock or set a prompt hint.

  const actorsBefore = state.actors.length;
  const placesBefore = state.places.length;

  const reordered=new Set();
  // 先处理移动，保证实体先建好
  for (const mv of delta.moves || []) {
    const aid = ensureActor(state, mv.actorName, floor);
    const pid = mv.placeName ? ensurePlace(state, mv.placeName, floor) : null;
    if (!aid) continue;
    const actor = state.actors.find(a => a.id === aid);
    if(pid){
      if(Number.isSafeInteger(floor)&&floor>=0){
        const trail=actor.moveSources||=[];
        const same=trail.find(x=>x.floor===floor);
        const later=trail.find(x=>x.floor>floor);
        const trip=state.facts.find(f=>f.journey&&f.floor>floor&&f.entities?.[0]===aid);
        const next=later&&(!trip||later.floor<=trip.floor)?later:trip?.journey;
        if(next)reordered.add(aid);
        if(same)same.to=pid;
        else trail.push({floor,from:next?next.from:actor.place??null,to:pid});
      }
      actor.place=pid;
    }
    if (floor !== null) actor.lastSeenFloor=Math.max(actor.lastSeenFloor??-1,floor);
    result.moves++;
  }

  if(reordered.size)rewindPositions(state,state.facts,new Set(),()=>false,reordered);
  let seq = 0;
  const provisional = new Set(), present = new Set();

  // 先把「在场者 w 与认知授权 g 里提到的角色」建档，再解析事实实体。
  // 否则只出现在事实文本或 w 列表里的人会被错归成 other/item。
  for (const f of delta.facts || []) {
    for (const wName of f.present || []) {
      const aid = ensureActor(state, wName, floor);
      if (aid) present.add(aid);
      if (aid && floor !== null) {
        const actor = state.actors.find(a => a.id === aid);
        if (actor) actor.lastSeenFloor=Math.max(actor.lastSeenFloor??-1,floor);
      }
    }
    for (const g of f.grants || []) {
      const count = state.actors.length;
      ensureActor(state, g.actorName, floor);
      if (state.actors.length > count) provisional.add(state.actors[count]);
    }
  }

  for (const f of delta.facts || []) {
    if(f.observationOnly&&(!f.present?.length||ambiguousName(state,f.present[0])))continue;
    const dup = state.facts.find(x => x.content === f.content && x.floor === floor);
    if (dup) {
      supplementWitnesses(state,dup,f,meta,result,day);
      continue;
    }

    seq++;
    const factId = `f_${floor ?? 'x'}_${seq}_${state.facts.length}`;
    const entities = f.entities.map(ent => {
      const raw = ent.name;
      const n = normalizeEntityName(raw) || raw;
      const canonId = lookupCanonical(state, raw) || lookupCanonical(state, n);
      if (canonId) {
        if (state.actors.some(a => a.id === canonId)) { state.entityKinds[canonId] = 'actor'; return canonId; }
        if (state.places.some(p => p.id === canonId)) { state.entityKinds[canonId] = 'place'; return canonId; }
      }
      const actor = state.actors.find(a =>
        a.name === raw || a.name === n || normalizeEntityName(a.name) === n
        || (a.aliases || []).some(al => al === raw || al === n),
      );
      if (actor) { state.entityKinds[actor.id] = 'actor'; return actor.id; }
      const place = state.places.find(p =>
        p.name === raw || p.name === n || normalizeEntityName(p.name) === n,
      );
      if (place) { state.entityKinds[place.id] = 'place'; return place.id; }
      const kind = classifyEntity(n, ent.type);
      if (kind === 'actor') return ensureActor(state, raw, floor);
      if (kind === 'place') return ensurePlace(state, raw, floor);
      const prefix = kind === 'skill' ? 's' : kind === 'faction' ? 'g'
        : kind === 'item' ? 'i' : 'x';
      const id = `${prefix}_${slugEntityName(n) || slug(n)}`;
      state.entityKinds[id] = kind;
      return id;
    }).filter(Boolean);

    // 推断 fact.placeId：优先事实实体里的地点，其次主要行动者当前地点
    const placeIds = new Set(state.places.map(p => p.id));
    let factPlaceId = entities.find(eid => placeIds.has(eid)) || null;
    if (!factPlaceId) {
      const primaryName = f.present?.[0] || f.grants?.[0]?.actorName || '';
      if (primaryName) {
        const primaryId = ensureActor(state, primaryName, floor);
        const primaryActor = state.actors.find(a => a.id === primaryId);
        if (primaryActor?.place && placeIds.has(primaryActor.place)) {
          factPlaceId = primaryActor.place;
        }
      }
    }

    const keywords = f.keywords.length
      ? f.keywords
      : f.entities.map(e => normalizeEntityName(e.name) || e.name).filter(Boolean).slice(0, 2);
    if (keywords.length && String(keywords[0]).length < 2) {
      result.errors.push(`事实「${f.content.slice(0, 12)}…」的锚词过短：${keywords[0]}`);
    }

    const fact = {
      id: factId,
      floor,
      day,
      placeId: factPlaceId,
      content: f.content,
      entities,
      keywords,
      isSecret: !!f.isSecret,
      isFalse: !!f.isFalse,
      requiresAbilities: f.requiresAbilities,
      supersedesFactId: null,
      origin: 'ep_delta',
      ...(f.pendingHistory ? {pendingHistory:true} : {}),
      ...(f.observationOnly ? {observationOnly:true} : {}),
    };
    const observation=witnessScope(fact,meta);
    state.facts.push(fact);
    result.factsAdded++;

    // ① 由「在场者 w」自动授权：第一位亲历，其余目击
    const autoGrants = [];
    if (Array.isArray(f.present) && f.present.length) {
      f.present.forEach((name, idx) => {
        autoGrants.push({
          actorName: name,
          sourceType: idx === 0 ? 'ACTOR' : 'WITNESS',
          distorted: null, basis: [], noticedCue: null,
        });
      });
    }

    // ② 显式授权（用于不在场但听传/推断）
    // Explicit versions constrain generic presence on this floor, including aliases.
    const explicitIds = new Set(f.grants.map(g => ensureActor(state, g.actorName, floor)).filter(Boolean));
    const implicit = autoGrants.filter(g => !explicitIds.has(ensureActor(state, g.actorName, floor)));
    for (const g of [...f.grants, ...implicit]) {
      const aid = ensureActor(state, g.actorName, floor);
      if (!aid || (!VALID_SOURCE_TYPES.has(g.sourceType) && g.sourceType !== 'HISTORY')) continue;
      // Only the archive reader can supply source-unknown, explicitly established knowledge.
      // An explicit but invalid grant still suppresses the generic presence grant.
      const historical = g.sourceType === 'HISTORY';
      if (historical && (meta.history !== true || g.distorted || g.missingText)) {
        result.errors.push('历史认知不符合接入范围，已忽略');
        continue;
      }
      const basis = g.basis || [];
      if (g.sourceType === 'INFERRED' && (!basis.length || !basis.every(b => b !== factId && state.facts.some(x => x.id === b)))) {
        result.errors.push(`推断缺依据，已跳过：${g.actorName} → ${f.content.slice(0, 10)}…`);
        continue;
      }
      const words = g.distorted?.replace(/[。！？]+$/, '');
      const original = f.content.replace(/[。！？]+$/, '');
      const needsReport = g.sourceType === 'HEARSAY' && (
        g.missingText || ((meta.archive || meta.history) && !words) || (words && words !== original)
      );
      const added = appendGrant(state, {
        factId,
        actorId: aid,
        sourceType: historical ? 'HEARSAY' : g.sourceType,
        ...(historical ? {historical:true} : {}),
        ...(needsReport ? {requiresReport:true} : {}),
        sourceNpcId: null,
        distortedContent: g.distorted || null,
        basisFactIds: basis,
        noticedCue: g.noticedCue || null,
        knownAtDay: day,
        knownAtFloor: historical && Number.isSafeInteger(g.evidenceFloor) ? g.evidenceFloor : floor,
      }, observation);
      if (added) { result.grantsAdded++; present.add(aid); }
    }
  }

  // ③ 物品变化 → 生成独立事实（关联实体、地点与 supersede 链）
  for (const it of delta.items || []) {
    const content = `${it.by || '某人'}${it.act}了${it.name}${it.to ? '（去向：' + it.to + '）' : ''}。`;
    const dup = state.facts.find(x => x.content === content && x.floor === floor);
    if (dup) continue;

    const byId = it.by ? ensureActor(state, it.by, floor) : null;
    const byActor = byId ? state.actors.find(a => a.id === byId) : null;
    const itemName = normalizeEntityName(it.name) || it.name;
    const itemId = `i_${slugEntityName(itemName) || slug(itemName)}`;
    state.entityKinds[itemId] = 'item';

    let toActorId = null;
    let toPlaceId = null;
    if (it.to) {
      const toNorm = normalizeEntityName(it.to) || it.to;
      const hitActor = state.actors.find(a =>
        a.name === it.to || a.name === toNorm || normalizeEntityName(a.name) === toNorm
        || (a.aliases || []).some(al => al === it.to || al === toNorm),
      );
      if (hitActor) {
        toActorId = hitActor.id;
      } else {
        const hitPlace = state.places.find(p =>
          p.name === it.to || p.name === toNorm || normalizeEntityName(p.name) === toNorm,
        );
        if (hitPlace) toPlaceId = hitPlace.id;
        else if (classifyEntity(toNorm, null) === 'place') toPlaceId = ensurePlace(state, it.to, floor);
      }
    }

    let supersedesFactId = null;
    for (let k = state.facts.length - 1; k >= 0; k--) {
      const prev = state.facts[k];
      if (prev.origin !== 'ep_delta:item') continue;
      if ((prev.entities || []).includes(itemId)
          || (prev.keywords || []).includes(it.name)
          || (prev.keywords || []).includes(itemName)) {
        supersedesFactId = prev.id;
        break;
      }
    }

    const fid = `f_${floor ?? 'x'}_i_${state.facts.length}`;
    state.facts.push({
      id: fid, floor, day,
      placeId: byActor?.place || toPlaceId || null,
      content,
      entities: [byId, itemId, toActorId || toPlaceId].filter(Boolean),
      keywords: [it.name],
      isSecret: false, isFalse: false, requiresAbilities: [],
      supersedesFactId, origin: 'ep_delta:item',
    });

    if (byId && !state.grants.some(g => g.factId === fid && g.actorId === byId)) {
      state.grants.push({
        factId: fid, actorId: byId, sourceType: 'ACTOR', sourceNpcId: null,
        distortedContent: null, basisFactIds: [], noticedCue: null,
        knownAtDay: day, knownAtFloor: floor,
      });
      result.grantsAdded++;
    }
    if (toActorId && toActorId !== byId && !state.grants.some(g => g.factId === fid && g.actorId === toActorId)) {
      state.grants.push({
        factId: fid, actorId: toActorId, sourceType: 'WITNESS', sourceNpcId: null,
        distortedContent: null, basisFactIds: [], noticedCue: null,
        knownAtDay: day, knownAtFloor: floor,
      });
      result.grantsAdded++;
    }
    result.factsAdded++;
  }

  // ④ 关系变化 → 写入 flags（推演用，记录楼层以便回滚）
  for (const rel of delta.relations || []) {
    const key = `关系:${rel.a}-${rel.b}=${rel.chg}`;
    if (state.flags.some(x => x.k === key)) continue;
    const entry = { k: key, since: `D${day}`, a: rel.a, b: rel.b, chg: rel.chg };
    if (floor !== null) entry.floor = floor;
    state.flags.push(entry);
    result.flagsAdded = (result.flagsAdded || 0) + 1;
  }

  // ⑤ 多面身份 / 马甲归并（<ep_delta> alias）
  for (const al of delta.aliases || []) {
    if (ambiguousName(state,al.from) || ambiguousName(state,al.to)) {
      result.errors.push('身份指向不唯一，已保留原记录');
      continue;
    }
    const aFrom = findActorInState(state, al.from);
    const aTo = findActorInState(state, al.to);
    const isPublic = !al.isSecret;
    if (aFrom && aTo && aFrom.id !== aTo.id) {
      const m = mergeActors(state, aFrom.id, aTo.id, {
        isPublic,
        knownBy: al.knownBy,
        setActive: al.active,
        floor,
      });
      if (m.ok) result.aliasesMerged = (result.aliasesMerged || 0) + 1;
      else result.errors.push(m.error);
    } else if (aTo) {
      addActorIdentity(state, aTo.id, { name: al.from, isPublic, knownBy: al.knownBy, setActive: al.active, floor });
      result.aliasesMerged = (result.aliasesMerged || 0) + 1;
    } else if (aFrom) {
      addActorIdentity(state, aFrom.id, { name: al.to, isPublic, knownBy: al.knownBy, setActive: al.active, floor });
      result.aliasesMerged = (result.aliasesMerged || 0) + 1;
    }
  }

  discardUnaccepted(state, provisional, present, meta);
  result.actorsAdded = state.actors.length - actorsBefore;
  result.placesAdded = state.places.length - placesBefore;
  return result;
}

// Only host-confirmed edits, swipes and deletions invalidate checkpoints.
// A new receipt or a duplicate message event is not evidence of an edit.
function rewindCheckpoints(meta, hit, facts) {
  if (!meta || typeof meta !== 'object') return false;
  const remove = new Set(), nodes = new Set();
  let changed = false;
  if (Array.isArray(meta.sources) && meta.sourceVersion === 1) {
    meta.sources = meta.sources.filter(row => {
      if (!Array.isArray(row?.floors)) return true;
      const anchor = hit(row.anchor);
      if (!anchor && !row.floors.some(hit)) return true;
      changed = true;
      if (row.kind === 'summary') {
        if (meta.doneSummaryHash === row.hash) meta.doneSummaryHash = null;
        return false;
      }
      if ((anchor && row.effects) || row.kind === 'baibai_digest') {
        // Results from a batch are currently anchored to one floor. If that
        // anchor was rolled back, the original range needs checking again.
        // Older digest imports can leave a surviving fact at their
        // anchor even when a different covered floor is withdrawn.
        if(row.kind==='baibai_digest'&&!row.attributed&&row.effects!==false&&!anchor){
          for(const f of facts||[])if(f.floor===row.anchor&&f.origin==='ep_delta'&&!f.backfillSource)
            f.backfillSource='legacy';
        }
        for (const n of row.floors) remove.add(n);
        if (Array.isArray(row.nodes)) for (const id of row.nodes) nodes.add(id);
        return false;
      }
      const length=row.floors.length;
      row.floors = row.floors.filter(n => !hit(n));
      if(row.floors.length<length)row.reduced=true;
      return !!row.floors.length;
    });
  }
  if (Array.isArray(meta.doneFloors)) {
    const kept = meta.doneFloors.filter(n => !hit(n) && !remove.has(n));
    if (kept.length !== meta.doneFloors.length) { changed = true; meta.doneFloors = kept; }
  }
  if (nodes.size && Array.isArray(meta.doneBaiBaiNodeIds)) {
    meta.doneBaiBaiNodeIds = meta.doneBaiBaiNodeIds.filter(id => !nodes.has(id));
  }
  return changed;
}

/**
 * 按楼层回滚图谱状态（原地修改 state），用于删楼 / Swipe / 编辑重算。
 * options.exact === true 时只清 targetFloor 当楼（Swipe/编辑）；
 * 默认清 >= targetFloor 的所有楼层（删楼/截断）。
 */

// The last activity may be an unrelated job. Reconstruct location only
// from explicit foreground moves and verified journeys on this branch.
export function rewindPositions(state,prior,removed,hit,refresh){
  const trips=new Map();
  for(const f of prior){
    if(!f.journey||f.origin!=='sim'||!Number.isSafeInteger(f.floor))continue;
    const id=f.entities?.[0];
    if(!trips.has(id))trips.set(id,[]);
    trips.get(id).push({floor:f.floor,from:f.journey.from,to:f.journey.to,record:f});
  }
  for(const actor of state.actors||[]){
    const direct=Array.isArray(actor.moveSources)?actor.moveSources:[];
    const steps=[...direct,...(trips.get(actor.id)||[])].sort((a,b)=>a.floor-b.floor);
    if(!steps.length)continue;
    const invalid=s=>s.record?removed.has(s.record.id):hit(s.floor);
    if(!refresh?.has(actor.id)&&!steps.some(invalid))continue;
    const path=[];
    let place=steps[0].from;
    for(const step of steps){
      if(invalid(step))continue;
      if(!step.record)path.push({floor:step.floor,from:place,to:step.to});
      place=step.to;
    }
    if(path.length)actor.moveSources=path;else delete actor.moveSources;
    actor.place=state.places.some(p=>p.id===place)?place:null;
    // A subsequent rollback may use one of the remaining snapshots.
    for(const frame of state.living?.history||[]){
      const saved=frame.actors?.find(x=>x[0]===actor.id);
      if(!saved||frame.floor<=steps[0].floor)continue;
      const at=steps.findLast(s=>s.floor<frame.floor&&!invalid(s))?.to??steps[0].from;
      saved[1]=state.places.some(p=>p.id===at)?at:null;
      if(hit(saved[3])||steps.some(s=>s.record&&invalid(s)&&s.floor===saved[3]))
        saved[3]=state.facts.findLast(f=>f.origin==='sim'&&f.floor<frame.floor&&f.entities?.[0]===actor.id)?.floor??null;
    }
  }
}

export function rollbackFloor(state, targetFloor, options = {}) {
  const empty = { factsRemoved: 0, grantsRemoved: 0, flagsRemoved: 0, actorsRemoved: 0, placesRemoved: 0 };
  if (!state || !Number.isFinite(targetFloor)) return empty;

  const exact = options.exact === true;
  const hit = f => !options.timeOnly && Number.isFinite(f) && (exact ? f === targetFloor : f >= targetFloor);

  if (!options.timeOnly && Number.isSafeInteger(state.historyBefore) && targetFloor < state.historyBefore)
    state.historyBefore = Math.max(0,targetFloor);
  const checkpointsChanged = options.keepCheckpoints !== true && rewindCheckpoints(state.backfillMeta, hit, state.facts);
  const mw=state.macroWorld;
  let macroChanged=!options.timeOnly&&rewindLiving(state,hit,{from:targetFloor,tail:!exact});
  if (mw) {
    const pos=mw.history?.findIndex(x=>hit(x.floor))??-1;
    if(pos>=0){
      const {floor,...snapshot}=mw.history[pos];
      Object.assign(mw,snapshot);
      mw.history=mw.history.slice(0,pos);
      macroChanged=true;
    }
    for(const key of ['events','chronicle']) if(Array.isArray(mw[key])){
      const clean=mw[key].filter(x=>!hit(x.floor??x.createdFloor));
      macroChanged ||= clean.length!==mw[key].length;
      mw[key]=clean;
    }
  }
  if(Array.isArray(state.publicRipples)){
    const clean=state.publicRipples.filter(x=>!hit(x.floor));
    macroChanged ||= clean.length!==state.publicRipples.length;
    state.publicRipples=clean;
  }
  for(const actor of state.actors||[]){
    if(options.keepGrowthTracked&&(actor.growth||!Array.isArray(actor.profileHistory)||(actor.profileHistory.length>=16&&actor.profileHistory[0]?.floor>targetFloor)||(exact&&((Number.isSafeInteger(actor.dynamicProfileFloor)&&actor.dynamicProfileFloor>targetFloor)||actor.profileHistory.some(x=>Number.isSafeInteger(x.floor)&&x.floor>targetFloor)))))continue;
    const history=actor.profileHistory;
    if(!Array.isArray(history)) continue;
    const idx=history.findIndex(x=>hit(x.floor));
    if(idx<0)continue;
    const previous=history[idx];
    actor.dynamicProfile=previous.prior;
    actor.dynamicProfileFloor=previous.priorFloor;
    actor.profileHistory=history.slice(0,idx);
    macroChanged=true;
  }
  const prior=state.facts||[];
  const factsBefore=prior.length;
  const removedFactIds = new Set();
  state.facts = (state.facts || []).filter(f => {
    if ((hit(f.floor)&&!options.keepHere?.has(f.id))||options.withdrawn?.has(f.id)) {
      removedFactIds.add(f.id); return false;
    }
    return true;
  });

  rewindPositions(state,prior,removedFactIds,hit);
  const grantsBefore = (state.grants || []).length;
  state.grants = (state.grants || []).filter(g =>
    !removedFactIds.has(g.factId) && (!hit(g.knownAtFloor)||options.keepHere?.has(g.factId)) && !hit(g.sourceGrantFloor)
    && !hit(g.sentAtFloor) && !removedFactIds.has(g.routeFactId)
    && !(g.basisFactIds || []).some(id => removedFactIds.has(id)));

  const flagsBefore = (state.flags || []).length;
  state.flags = (state.flags || []).filter(fl => !hit(fl.floor));

  // 重算受影响角色的 lastSeenFloor
  const remainingGrantsByActor = new Map();
  for (const g of state.grants) {
    if (!Number.isFinite(g.knownAtFloor)) continue;
    const prev = remainingGrantsByActor.get(g.actorId);
    if (prev === undefined || g.knownAtFloor > prev) remainingGrantsByActor.set(g.actorId, g.knownAtFloor);
  }
  for (const a of state.actors || []) {
    if (hit(a.lastSeenFloor)) {
      const seen=Math.max(remainingGrantsByActor.get(a.id)??-1,a.moveSources?.at(-1)?.floor??-1);
      a.lastSeenFloor=seen<0?null:seen;
    }
  }

  // 清理幽灵角色（仅清由建图在命中楼层自动创建的，不动世界书/表格/补漏/哈罗来源）
  const referencedInFacts = new Set();
  const referencedPlaces = new Set();
  for (const f of state.facts) {
    for (const eid of f.entities || []) referencedInFacts.add(eid);
    if (f.placeId) referencedPlaces.add(f.placeId);
  }
  const referencedActors = actorLinks(state, state.actors.filter(a => hit(a.createdFloor)), options.preferences);

  const removedIds = new Set();
  const actorsBefore = (state.actors || []).length;
  state.actors = (state.actors || []).filter(a => {
    const isDynamic = !a.fromWorldbook && !a.fromTable && !a.fromLlm && !a.fromHaro && !a.fromBaiBai && !a.knotsId;
    if (isDynamic && hit(a.createdFloor) && referencedActors && !referencedActors.has(a.id) && !referencedInFacts.has(a.id)) {
      removedIds.add(a.id);
      return false;
    }
    return true;
  });

  const actorPlaces = new Set((state.actors || []).map(a => a.place).filter(Boolean));
  const placesBefore = (state.places || []).length;
  state.places = (state.places || []).filter(p => {
    const isDynamic = !p.fromWorldbook && !p.fromTable && !p.fromLlm && !p.fromHaro;
    if (isDynamic && hit(p.createdFloor) && !referencedPlaces.has(p.id) && !referencedInFacts.has(p.id) && !actorPlaces.has(p.id)) {
      removedIds.add(p.id);
      return false;
    }
    return true;
  });

  if (removedIds.size) {
    for (const a of state.actors) {
      if (a.place && removedIds.has(a.place)) a.place = null;
    }
    if (state.canonical && typeof state.canonical === 'object') {
      for (const [k, v] of Object.entries(state.canonical)) {
        if (removedIds.has(v)) delete state.canonical[k];
      }
    }
    if (state.entityKinds && typeof state.entityKinds === 'object') {
      for (const id of removedIds) delete state.entityKinds[id];
    }
  }

  return {
    macroChanged, checkpointsChanged, factsRemoved: factsBefore - state.facts.length,
    grantsRemoved: grantsBefore - state.grants.length,
    flagsRemoved: flagsBefore - state.flags.length,
    actorsRemoved: actorsBefore - state.actors.length,
    placesRemoved: placesBefore - state.places.length,
  };
}

/** 从消息里剥离 <ep_delta> 块（用于发给模型前清理历史） */
export function stripDeltaBlocks(text) {
  return String(text || '').replace(/\s*<ep_delta\b[^>]*>[\s\S]*?(?:<\/ep_delta\s*>|$)/gi, '').trim();
}

/**
 * 单独移除图谱中的某位角色（原地修改 state），但 100% 保留所有公共事实正文与其余角色状态。
 * options.blockFuture === true 时将该角色名写入本聊天 ignoredActors，防止后续建图/回填再次复活。
 */
export function removeActor(state, actorId, options = {}) {
  if (!state || typeof state !== 'object' || !actorId) {
    return { ok: false, actorName: '', blocked: false, grantsRemoved: 0, arcsUpdated: 0, flagsRemoved: 0, factsKept: 0 };
  }
  const idx = (state.actors || []).findIndex(a => a.id === actorId);
  if (idx < 0) {
    return { ok: false, actorName: '', blocked: false, grantsRemoved: 0, arcsUpdated: 0, flagsRemoved: 0, factsKept: (state.facts || []).length };
  }

  const actor = state.actors[idx];
  const actorName = actor.name || actorId;
  const matchNames = new Set([actor.id, actor.name, ...(Array.isArray(actor.aliases) ? actor.aliases : [])].filter(Boolean));
  const beforeRemoval = knowledgeView(state);
  state.actors.splice(idx, 1);

  // 绝不删 state.facts，只清除 entities 数组里对该角色的引用
  for (const f of state.facts || []) {
    if (Array.isArray(f.entities) && f.entities.includes(actorId)) {
      f.entities = f.entities.filter(eid => eid !== actorId);
    }
  }

  // 移除该角色认知边，并解除他人边里的 sourceNpcId 悬空引用
  const grantsBefore = (state.grants || []).length;
  state.grants = (state.grants || []).filter(g => {
    if (!g) return false;
    if (g.actorId === actorId) return false;
    if (g.sourceNpcId === actorId) {
      const v = beforeRemoval.forGrant(g);
      // Detaching a speaker must not promote their partial account to a full report.
      if (!v && g.sourceType === 'HEARSAY') return false;
      if (v && !v.original) { g.distortedContent = v.content; g.requiresReport = true; }
      delete g.sourceGrantFloor;
      g.sourceNpcId = null;
    }
    return true;
  });

  // 移除暗线中的参与人引用
  let arcsUpdated = 0;
  for (const arc of state.arcs || []) {
    if (Array.isArray(arc.actors) && arc.actors.includes(actorId)) {
      arc.actors = arc.actors.filter(id => id !== actorId);
      arcsUpdated++;
    }
  }

  // 移除涉及该角色的双人关系条目
  const flagsBefore = (state.flags || []).length;
  state.flags = (state.flags || []).filter(fl => {
    if (!fl) return false;
    return !matchNames.has(fl.a) && !matchNames.has(fl.b);
  });

  if (state.canonical && typeof state.canonical === 'object') {
    for (const [k, v] of Object.entries(state.canonical)) {
      if (v === actorId) delete state.canonical[k];
    }
  }
  if (state.entityKinds && typeof state.entityKinds === 'object') {
    delete state.entityKinds[actorId];
  }
  if (state.customAvatars && typeof state.customAvatars === 'object') {
    delete state.customAvatars[actorId];
  }
  const blocked = options.blockFuture === true ? addIgnoredActor(state, actorName) : false;
  buildCanonical(state);

  return {
    ok: true,
    actorName,
    blocked,
    grantsRemoved: grantsBefore - state.grants.length,
    arcsUpdated,
    flagsRemoved: flagsBefore - state.flags.length,
    factsKept: (state.facts || []).length,
  };
}

function ambiguousName(state, raw) {
  const label=normalizeEntityName(raw) || raw;
  let found=false;
  for (const a of state.actors) {
    if (a.id!==raw && ![a.name,...(a.aliases||[]),...(a.identities||[]).map(i=>i.name)]
      .some(n=>n===raw || normalizeEntityName(n)===label)) continue;
    if (found) return true;
    found=true;
  }
  return false;
}

function findActorInState(state, ref) {
  if (!state || !Array.isArray(state.actors) || !ref) return null;
  const raw = String(ref || '').trim();
  if (!raw) return null;
  const byId = state.actors.find(a => a && a.id === raw);
  if (byId) return byId;
  const norm = normalizeEntityName(raw) || raw;
  const canonId = lookupCanonical(state, raw) || lookupCanonical(state, norm);
  if (canonId) {
    const cHit = state.actors.find(a => a && a.id === canonId);
    if (cHit) return cHit;
  }
  return state.actors.find(a =>
    a && (
      a.name === raw || a.name === norm || normalizeEntityName(a.name) === norm
      || (a.aliases || []).some(al => al === raw || al === norm)
      || (a.identities || []).some(idObj => idObj?.name === raw || idObj?.name === norm)
    )
  ) || null;
}

/** 规范化并初始化单本体的平等「多面身份面具」列表 */
export function ensureActorIdentities(actor) {
  if (!actor || typeof actor !== 'object') return [];
  if (!Array.isArray(actor.identities) || !actor.identities.length) {
    actor.identities = [{
      name: actor.name,
      isPublic: true,
      knownBy: actor.id ? [actor.id] : [],
      note: '',
    }];
  } else {
    const clean = [];
    const seen = new Set();
    for (const item of actor.identities) {
      const nm = normalizeEntityName(item?.name || '') || String(item?.name || '').trim();
      if (!nm || seen.has(nm)) continue;
      seen.add(nm);
      clean.push({
        name: nm,
        isPublic: item?.isPublic !== false,
        knownBy: [...new Set((Array.isArray(item?.knownBy) ? item.knownBy : []).filter(Boolean))],
        note: String(item?.note || ''),
      });
    }
    if (!seen.has(actor.name) && actor.name) {
      clean.unshift({ name: actor.name, isPublic: true, knownBy: actor.id ? [actor.id] : [], note: '' });
    }
    actor.identities = clean;
  }
  if (!actor.activeIdentity) actor.activeIdentity = actor.name;
  return actor.identities;
}

/** 按当前在场听众知情范围返回角色此刻对外安全显示的身份名（不泄露未公开面具关联） */
export function displayNameForViewers(actor, viewerIds = []) {
  if (!actor) return '';
  const ids = Array.isArray(actor.identities) ? actor.identities : [];
  if (ids.length <= 1) return actor.name;
  const activeName = actor.activeIdentity || actor.name;
  const active = ids.find(x => x && x.name === activeName) || ids[0];
  if (!active || active.isPublic !== false) return actor.name;
  const list = [...new Set((Array.isArray(viewerIds) ? viewerIds : []).filter(Boolean))];
  if (!list.length) return active.name;
  const knownSet = new Set([actor.id, ...(active.knownBy || [])].filter(Boolean));
  const allKnow = list.every(vid => knownSet.has(vid));
  return allKnow ? actor.name : active.name;
}

/** 给已有本体挂载/更新一张身份面具，并同步写入防全知等同事实与已知授权 */
export function addActorIdentity(state, actorIdOrName, {
  name, isPublic = false, knownBy = [], note = '', setActive = false, floor = null,
} = {}) {
  if (!state || typeof state !== 'object') return { ok: false, error: 'invalid state' };
  let actor = findActorInState(state, actorIdOrName);
  if (!actor && typeof actorIdOrName === 'string') {
    const aid = ensureActor(state, actorIdOrName, floor);
    actor = aid ? state.actors.find(a => a.id === aid) : null;
  }
  if (!actor) return { ok: false, error: '找不到目标角色' };

  const maskName = normalizeEntityName(name || '') || String(name || '').trim();
  if (!maskName) return { ok: false, error: '面具名不能为空' };
  ensureActorIdentities(actor);

  const resolvedKnown = [actor.id];
  for (const k of Array.isArray(knownBy) ? knownBy : []) {
    const ka = findActorInState(state, k);
    if (ka?.id && !resolvedKnown.includes(ka.id)) resolvedKnown.push(ka.id);
    else if (typeof k === 'string' && state.actors.some(a => a.id === k) && !resolvedKnown.includes(k)) resolvedKnown.push(k);
  }

  const existing = actor.identities.find(x => x.name === maskName);
  if (existing) {
    existing.isPublic = Boolean(isPublic);
    for (const id of resolvedKnown) {
      if (!existing.knownBy.includes(id)) existing.knownBy.push(id);
    }
    if (note) existing.note = String(note);
  } else {
    actor.identities.push({
      name: maskName,
      isPublic: Boolean(isPublic),
      knownBy: resolvedKnown,
      note: String(note || ''),
    });
  }

  if (maskName !== actor.name) {
    if (!Array.isArray(actor.aliases)) actor.aliases = [];
    if (!actor.aliases.includes(maskName)) actor.aliases.push(maskName);
  }
  if (setActive) actor.activeIdentity = maskName;

  if (maskName !== actor.name) {
    const day = state.clock?.day ?? 0;
    const content = `「${maskName}」与「${actor.name}」实为同一人。`;
    let fact = (state.facts || []).find(f =>
      f?.origin === 'ep_delta:identity'
      && Array.isArray(f.entities) && f.entities.includes(actor.id)
      && Array.isArray(f.keywords) && f.keywords.includes(maskName),
    );
    if (!fact) {
      fact = {
        id: `f_${floor ?? 'x'}_id_${(state.facts || []).length}`,
        floor: Number.isFinite(floor) ? floor : null,
        day,
        placeId: actor.place || null,
        content,
        entities: [actor.id],
        keywords: [maskName, actor.name],
        isSecret: !isPublic,
        isFalse: false,
        requiresAbilities: [],
        supersedesFactId: null,
        origin: 'ep_delta:identity',
      };
      state.facts.push(fact);
    } else {
      fact.isSecret = !isPublic;
    }

    for (const kaId of resolvedKnown) {
      const sType = kaId === actor.id ? 'ACTOR' : 'WITNESS';
      if (!state.grants.some(g => g.factId === fact.id && g.actorId === kaId)) {
        state.grants.push({
          factId: fact.id, actorId: kaId, sourceType: sType,
          sourceNpcId: null, distortedContent: null, basisFactIds: [],
          noticedCue: null, knownAtDay: day, knownAtFloor: Number.isFinite(floor) ? floor : null,
        });
      }
    }
  }

  buildCanonical(state);
  return { ok: true, actorId: actor.id, maskName, isPublic: Boolean(isPublic), knownBy: resolvedKnown };
}

// Same components as the queue. Decide before rebinding either endpoint.
function deliveryKey(route, report, map) {
  return JSON.stringify([map(route.source),map(route.target),report.factId,report.sourceGrantFloor,route.route]);
}

// Validate the whole merge before touching either actor. Only an explicit
// confirmation can reconcile different knowledge of a third party's alias.
function mergeConflict(state, from, to, confirmed) {
  if (from.world && to.world && from.world !== to.world) return '两人属于不同世界，已保留原记录';
  const a=from.id, b=to.id;
  for (const actor of state.actors) {
    if (actor===from || actor===to) continue;
    for (const identity of actor.identities || []) {
      if (identity.isPublic===true) continue;
      const members=identity.knownBy ?? [];
      if (!Array.isArray(members) || (!confirmed && members.includes(a)!==members.includes(b)))
        return '身份知情范围需要本人确认，已保留原记录';
    }
  }
  for (const snap of state.living?.history || []) {
    const first=snap.actors?.find(r=>r[0]===a), second=snap.actors?.find(r=>r[0]===b);
    if (first && second && JSON.stringify(first.slice(1))!==JSON.stringify(second.slice(1)))
      return '两人在同一份回退记录里的状态不同，已保留原记录';
  }
  for (const l of [state.living,...(state.living?.history||[]).map(h=>h.data)]) {
    const tasks=l?.tasks || [];
    if(tasks.some(t=>t.id===a && tasks.some(u=>u.id===b && t.world===u.world)))
      return '两人有各自的待办，已保留原记录';
  }
  const collapse=m=>m && ((m.source===a&&m.target===b)||(m.source===b&&m.target===a));
  if (state.living?.mail?.some(collapse) || state.grants?.some(g=>collapse(g.transit)))
    return '两人之间还有消息需要核对，已保留原记录';
  const deliveries=new Set();
  const map=id=>id===a?b:id;
  function conflict(route,report) {
    if(!route || ![a,b].includes(route.source) && ![a,b].includes(route.target))return false;
    if(!report)return true;
    const key=deliveryKey(route,report,map);
    if(deliveries.has(key))return true;
    deliveries.add(key);
    return false;
  }
  if (state.living?.mail?.some(m=>conflict(m,m.report)) ||
      state.grants?.some(g=>conflict(g.transit,g)))
    return '合并会使不同送达记录共用编号，已保留原记录';
  return '';
}

function rebindLife(state, source, target) {
  const old=source.id, next=target.id;
  const map=id=>id===old?next:id;
  const ids=list=>[...new Set(list.map(map))];
  for (const actor of state.actors) for (const x of actor.identities || []) {
    if (Array.isArray(x.knownBy) && x.knownBy.includes(old)) x.knownBy=ids(x.knownBy);
  }
  for (const flag of state.flags || []) if (Array.isArray(flag.entities)) flag.entities=ids(flag.entities);
  function rewrite(l) {
    if (!l) return;
    for (const task of l.tasks||[]) {
      // The other identity's simulation history never handled this receipt.
      if ((task.id===old || task.id===next) && task.heldCue && typeof task.heldCue==='object')
        task.heldCue.rebound=true;
      if (task.id===old)task.id=next;
    }
    for (const row of l.contacts||[]) if(row.id===old)row.id=next;
    for (const task of l.tasks || []) if(task.seeking===source.name)task.seeking=target.name;
    for (const row of [...l.seen||[],...l.review||[],...l.signals||[]]) {
      if (row.actorId===old)row.actorId=next;
      for(const k of ['who','target','source'])if(row[k]===source.name)row[k]=target.name;
    }
  }
  rewrite(state.living);
  for (const h of state.living?.history || []) {
    rewrite(h.data);
    if (h.actors?.some(r=>r[0]===old)) {
      if (h.actors.some(r=>r[0]===next)) h.actors=h.actors.filter(r=>r[0]!==old);
      else for(const row of h.actors)if(row[0]===old)row[0]=next;
    }
    for(const arc of h.arcs||[])if(Array.isArray(arc.actors))arc.actors=ids(arc.actors);
  }
  // Preserve the send/receive state. Rebuild only the composite deduplication
  // key for messages whose endpoint changed. Never turn a queued report into a grant.
  function rekey(route, report) {
    const key=deliveryKey(route,report,map);
    route.source=map(route.source);
    route.target=map(route.target);
    return key;
  }
  for (const m of state.living?.mail || []) {
    if (m.source!==old && m.target!==old)continue;
    if (m.report) {
      if (m.report.actorId===old)m.report.actorId=next;
      if (m.report.sourceNpcId===old)m.report.sourceNpcId=next;
      m.id=rekey(m,m.report);
    } else {
      if(m.source===old)m.source=next;
      if(m.target===old)m.target=next;
    }
  }
  for (const g of state.grants || []) {
    if (g.transit && (g.transit.source===old || g.transit.target===old))
      g.deliveryId=rekey(g.transit,g);
  }
}

/** 无损将 source 身份并入 target 本体（记忆/认知边/暗线/入场线索全部合流，保留身份面具与知情边界） */
export function mergeActors(state, sourceIdOrName, targetIdOrName, {
  confirmed = false,
  isPublic = false, knownBy = [], note = '', setActive = false, floor = null,
} = {}) {
  if (!state || typeof state !== 'object') return { ok: false, error: 'invalid state' };
  const source = findActorInState(state, sourceIdOrName);
  const target = findActorInState(state, targetIdOrName);
  if (!source || !target) return { ok: false, error: '找不到要合并的角色' };
  if (source.id === target.id) return { ok: false, error: '不能将同一角色合并到自己' };

  const conflict = mergeConflict(state,source,target,confirmed===true);
  if (conflict) return {ok:false,error:conflict};
  rebindLife(state,source,target);
  const sourceId = source.id;
  const targetId = target.id;
  const sourceName = source.name;
  const srcMatchNames = new Set([sourceId, sourceName, ...(source.aliases || [])].filter(Boolean));

  ensureActorIdentities(target);
  const srcIdentities = ensureActorIdentities(source);

  // 合并 aliases
  if (!Array.isArray(target.aliases)) target.aliases = [];
  for (const cand of [sourceName, ...(source.aliases || [])]) {
    const clean = normalizeEntityName(cand) || String(cand || '').trim();
    if (clean && clean !== target.name && !target.aliases.includes(clean)) {
      target.aliases.push(clean);
    }
  }

  // 合并其它已有身份面具
  for (const idObj of srcIdentities) {
    if (!idObj?.name || idObj.name === sourceName || idObj.name === target.name) continue;
    if (!target.identities.some(x => x.name === idObj.name)) {
      target.identities.push({
        name: idObj.name,
        isPublic: idObj.isPublic !== false,
        knownBy: [...new Set([targetId, ...(idObj.knownBy || []).map(k => (k === sourceId ? targetId : k))])],
        note: idObj.note || '',
      });
    }
  }

  // 迁移 floor / goal / place / faction / avatar
  if (Number.isFinite(source.lastSeenFloor) && (!Number.isFinite(target.lastSeenFloor) || source.lastSeenFloor > target.lastSeenFloor)) {
    target.lastSeenFloor = source.lastSeenFloor;
  }
  if (Number.isFinite(source.lastSimFloor) && (!Number.isFinite(target.lastSimFloor) || source.lastSimFloor > target.lastSimFloor)) {
    target.lastSimFloor = source.lastSimFloor;
  }
  if (!target.place && source.place) target.place = source.place;
  if (!target.goal && source.goal) target.goal = source.goal;
  if (!target.faction && source.faction) target.faction = source.faction;
  if (state.customAvatars?.[sourceId] && !state.customAvatars?.[targetId]) {
    if (!state.customAvatars) state.customAvatars = {};
    state.customAvatars[targetId] = state.customAvatars[sourceId];
  }

  // 迁移事实实体引用
  let migratedFacts = 0;
  for (const f of state.facts || []) {
    if (!f || !Array.isArray(f.entities)) continue;
    let changed = false;
    const nextEnts = [];
    for (const eid of f.entities) {
      const mapped = (eid === sourceId) ? targetId : eid;
      if (eid === sourceId) changed = true;
      if (!nextEnts.includes(mapped)) nextEnts.push(mapped);
    }
    if (changed) {
      f.entities = nextEnts;
      migratedFacts++;
    }
  }

  // 合并身份只去掉重复记录，不能把“先听错、后目击”压成一条。
  const seenGrants = new Set();
  const keptGrants = [];
  let migratedGrants = 0;
  for (const g of state.grants || []) {
    if (!g) continue;
    if (g.sourceNpcId === sourceId) g.sourceNpcId = targetId;
    if (g.actorId === sourceId) {
      g.actorId = targetId;
      migratedGrants++;
    }
    const key = grantKey(g);
    if (!seenGrants.has(key)) keptGrants.push(g);
    seenGrants.add(key);
  }
  state.grants = keptGrants;

  // 迁移暗线与入场队列
  for (const arc of state.arcs || []) {
    if (Array.isArray(arc?.actors) && arc.actors.includes(sourceId)) {
      arc.actors = [...new Set(arc.actors.map(id => (id === sourceId ? targetId : id)))];
    }
  }
  for (const cue of state.entryCues || []) {
    if (cue && cue.actorId === sourceId) {
      cue.actorId = targetId;
    }
  }
  for (const fl of state.flags || []) {
    if (!fl) continue;
    if (fl.actorId === sourceId) fl.actorId = targetId;
    if (srcMatchNames.has(fl.a)) fl.a = target.name;
    if (srcMatchNames.has(fl.b)) fl.b = target.name;
  }

  // 移除源旧角色与旧 canonical
  state.actors = state.actors.filter(a => a && a.id !== sourceId);
  if (state.canonical && typeof state.canonical === 'object') {
    for (const [k, v] of Object.entries(state.canonical)) {
      if (v === sourceId) delete state.canonical[k];
    }
  }
  if (state.entityKinds) delete state.entityKinds[sourceId];
  if (state.customAvatars) delete state.customAvatars[sourceId];

  // 记录新挂入的平等面具及防全知事实
  addActorIdentity(state, targetId, {
    name: sourceName,
    isPublic: Boolean(isPublic),
    knownBy: (knownBy || []).map(id=>id===sourceId?targetId:id),
    note,
    setActive,
    floor,
  });

  return {
    ok: true,
    targetId,
    targetName: target.name,
    mergedName: sourceName,
    isPublic: Boolean(isPublic),
    migratedFacts,
    migratedGrants,
  };
}

/** 切换某本体的主显示名 / 当前激活面具 */
export function setPrimaryIdentity(state, actorId, identityName, { setActive = true } = {}) {
  const actor = findActorInState(state, actorId);
  if (!actor) return { ok: false, error: '找不到角色' };
  const nextName = normalizeEntityName(identityName || '') || String(identityName || '').trim();
  if (!nextName) return { ok: false, error: '身份名不能为空' };
  ensureActorIdentities(actor);
  if (!actor.identities.some(x => x.name === nextName)) {
    actor.identities.push({ name: nextName, isPublic: false, knownBy: [actor.id], note: '' });
  }
  const prevName = actor.name;
  actor.name = nextName;
  if (!Array.isArray(actor.aliases)) actor.aliases = [];
  if (prevName && prevName !== nextName && !actor.aliases.includes(prevName)) {
    actor.aliases.push(prevName);
  }
  actor.aliases = actor.aliases.filter(al => al !== nextName);
  if (setActive) actor.activeIdentity = nextName;
  buildCanonical(state);
  return { ok: true, actorId: actor.id, name: actor.name, activeIdentity: actor.activeIdentity };
}

/**
 * 全文本物理防泄密遮罩：若某角色对 viewerIds 当前处于秘密马甲状态（如 路茗子 -> 黑裙女孩），
 * 将任意输出文本中出现的其真名/未公开身份名统一替换为对外显示的马甲名。
 */
export function maskSecretIdentitiesInText(state, text, viewerIds = []) {
  if (!state || typeof text !== 'string' || !text) return text;
  const list = [...new Set((Array.isArray(viewerIds) ? viewerIds : []).filter(Boolean))];
  const replaceMap = new Map();
  for (const actor of state.actors || []) {
    if (!actor || actor.alive === false) continue;
    const shown = displayNameForViewers(actor, list);
    if (!shown || shown === actor.name) continue;
    if (actor.name && actor.name.length >= 2 && actor.name !== shown) {
      replaceMap.set(actor.name, shown);
    }
    for (const idObj of actor.identities || []) {
      const nm = String(idObj?.name || '').trim();
      if (!nm || nm.length < 2 || nm === shown) continue;
      if (idObj.isPublic === false) {
        const knownSet = new Set([actor.id, ...(Array.isArray(idObj.knownBy) ? idObj.knownBy : [])].filter(Boolean));
        if (list.length > 0 && list.every(v => knownSet.has(v))) continue;
      }
      if (!replaceMap.has(nm)) replaceMap.set(nm, shown);
    }
  }
  if (!replaceMap.size) return text;
  const keys = [...replaceMap.keys()].sort((a, b) => b.length - a.length);
  const re = new RegExp(keys.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g');
  return text.replace(re, match => replaceMap.get(match) ?? match);
}
