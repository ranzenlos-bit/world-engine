// src/core/haroBridge.mjs
// 原版「哈罗记忆库 (st-epistemic-graph-rag)」智能协作桥接与兼容层。
// 纯本地零调用模块：严禁引用 provider.mjs 或发起任何 fetch 请求。

import { knowledgeView, relay, appendGrant, witnessScope } from './knowledge.mjs';
import { emptyState } from './facts.mjs';
import { buildCanonical } from './normalize.mjs';
import { isPseudoActorName, isActorIgnored } from './delta.mjs';

export const HARO_EXTENSION_NAME = 'st-epistemic-graph-rag';
export const HARO_BACKUP_KEY = 'epistemic_graph_backup_v1';
export const HARO_DB_NAME = 'ST_EpistemicGraphRAG_DB';
export const HARO_DB_STORE = 'chat_graphs';

export const HARO_PROMPT_TAGS = Object.freeze([
  '<epistemic_long_term_memory>',
  '<private_memory>',
  '<narrator_memory>',
]);

// 配套显示层隐藏正则（覆盖原版与本插件建图标签，含带属性与未闭合流式截断）
// Hide incomplete structured tails as well. A literal opening tag in prose
// without JSON is not a reason to drop the rest of a player's message.
function hideTag(tag) {
  const start='<'+tag+'\\b[^<>]*>',body='(?:(?!<'+tag+'\\b)[\\s\\S])*?';
  return start+'(?:'+body+'<\\/'+tag+'\\s*>|(?=\\s*[\\[{])'+body+'$)';
}
export const DELTA_HIDE_REGEX='/\\s*'+hideTag('ep_delta')+'/gi';
export const HARO_HIDE_REGEX='/\\s*(?:'+['ta_graph_delta','graph_op'].map(hideTag).join('|')+')/gi';
export const HARO_REGEX_ID = 'world-engine-haro-hide';
// Display hand-off requires coverage of both AI-output tags, including
// edits. Compare known signatures, never execute an unknown user expression.
const displayBody = tag => '<'+tag+'\\b[^>]*>[\\s\\S]*?(?:<\\/'+tag+'\\s*>|$)';
const providerBodies = ['ta_graph_delta','graph_op','ta_graph_retcon'].map(displayBody);
const providerPattern = bodies => '/\\s*(?:'+bodies.join('|')+')/gi';
export function haroDisplayCovered(rules) {
  const tags=new Set();
  for(const r of rules){
    if(!r||r.id===HARO_REGEX_ID||r.disabled||r.markdownOnly!==true||r.runOnEdit!==true||
       !Array.isArray(r.placement)||!r.placement.includes(2)||r.replaceString!==''||
       r.minDepth!=null||r.maxDepth!=null||r.substituteRegex)continue;
    const p=r.findRegex;
    if(p===HARO_HIDE_REGEX||p===providerPattern(providerBodies)||p===providerPattern(providerBodies.slice(0,2)))return true;
    for(const body of providerBodies.slice(0,2)){
      if(p===providerPattern([body])||p==='/\\s*'+body+'/gi')tags.add(body);
    }
  }
  return tags.size===2;
}

const SOURCE_TYPES = new Set(['ACTOR', 'WITNESS', 'HEARSAY', 'INFERRED', 'RUMOR_FALSE']);
const HARO_ABSENT_RE = /^\s*\[第\d+楼历史隔离：/;

function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

function mapSourceType(raw) {
  const up = String(raw || '').trim().toUpperCase();
  if (up === 'WORLD_BOOK') return 'WITNESS';
  if (up === 'RUMOR') return 'RUMOR_FALSE';
  return SOURCE_TYPES.has(up) ? up : null;
}

function extractLastJson(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1].trim() : raw;
  let last = null;
  for (let i = 0; i < body.length; i++) {
    if (body[i] !== '{') continue;
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < body.length; j++) {
      const ch = body[j];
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
        if (depth === 0) {
          const slice = body.slice(i, j + 1);
          try {
            const obj = JSON.parse(slice);
            if (obj && typeof obj === 'object' && !Array.isArray(obj)) last = obj;
          } catch { /* ignore invalid fragment */ }
          i = j;
          break;
        }
      }
    }
  }
  return last;
}

/** 从哈罗设置中提取可复用的总结接口配置（不含私钥） */
export function extractHaroSummaryApi(haroSettings) {
  const cfg = haroSettings?.summaryApi;
  if (!cfg || typeof cfg !== 'object') return null;
  if (cfg.mode === 'profile' && String(cfg.profileId || '').trim()) {
    return {
      mode: 'profile',
      profileId: String(cfg.profileId).trim(),
      label: '复用酒馆配置档',
    };
  }
  if (cfg.mode === 'openai-compatible' && String(cfg.baseUrl || '').trim()) {
    return {
      mode: 'endpoint',
      url: String(cfg.baseUrl).trim(),
      model: String(cfg.model || '').trim(),
      label: '自定义端点',
    };
  }
  return null;
}

/** 统计哈罗快照摘要（同时支持 backup envelope、serialize 与 JSON 导出格式） */
export function summarizeHaroSnapshot(rawInput) {
  if (!rawInput || typeof rawInput !== 'object') {
    return { npcs: 0, events: 0, facts: 0, edges: 0, revision: 0, updatedAt: 0 };
  }
  const graph = rawInput.graph && typeof rawInput.graph === 'object' ? rawInput.graph : rawInput;
  const revision = Number(rawInput.revision || 0);
  const updatedAt = Number(rawInput.updatedAt || 0);

  if (Array.isArray(graph.events) && graph.events[0] && !Array.isArray(graph.events[0])) {
    // Format A: exportGraphJson
    let facts = 0;
    let edges = 0;
    for (const ev of graph.events) {
      facts += Array.isArray(ev?.facts) ? ev.facts.length : 0;
      edges += Array.isArray(ev?.grants) ? ev.grants.length : 0;
    }
    return {
      npcs: Array.isArray(graph.npcs) ? graph.npcs.length : 0,
      events: graph.events.length,
      facts,
      edges,
      revision,
      updatedAt,
    };
  }

  // Format B: serialize / backup envelope
  let edges = 0;
  for (const entry of Array.isArray(graph.knowledgeEdges) ? graph.knowledgeEdges : []) {
    if (Array.isArray(entry) && Array.isArray(entry[1])) edges += entry[1].length;
  }
  return {
    npcs: Array.isArray(graph.npcs) ? graph.npcs.length : 0,
    events: Array.isArray(graph.events) ? graph.events.length : 0,
    facts: Array.isArray(graph.facts) ? graph.facts.length : 0,
    edges,
    revision,
    updatedAt,
  };
}

// Only host-bound reads use this check. Explicit file imports have no chat owner.
// A known UID follows a rename. A branch must first be cloned and trimmed by Haro.
function belongsToChat(row, chatId, uid, mainChatId, rowUid = null) {
  if (!row || typeof row !== 'object') return false;
  const ids = [rowUid, row.uid, row._syncMeta?.uid, row.graph?._syncMeta?.uid].filter(Boolean);
  if (ids.some(id => id !== ids[0] || (uid && uid !== id))) return false;
  if (row.ownerChatId && row.ownerChatId !== chatId)
    return !mainChatId && !!uid && ids[0] === uid;
  return true;
}

export function currentHaroBackup(chatId, md) {
  const row = md?.[HARO_BACKUP_KEY];
  // A copied envelope without an owner is also pending branch initialization.
  if (md?.main_chat && row?.schema === 1 && !row.ownerChatId) return null;
  return belongsToChat(row, chatId, md?.epistemic_graph_uid, md?.main_chat) ? row : null;
}

/** 探测原版哈罗记忆库安装/启用状态与当前聊天快照 */
export function detectHaroEnvironment(env = {}) {
  const globalObj = env.globalObj || globalThis;
  const extSettings = env.extSettings || null;
  const chatMetadata = env.chatMetadata || null;

  const hasInterceptor = typeof globalObj?.epistemicGraphInterceptor === 'function';
  let hasDom = Boolean(env.hasDom);
  if (!hasDom && typeof globalObj?.document?.getElementById === 'function') {
    try {
      hasDom = Boolean(
        globalObj.document.getElementById('epistemic_graph_rag_settings')
        || globalObj.document.getElementById('egr-settings-root'),
      );
    } catch { /* ignore */ }
  }
  const haroSettings = extSettings?.[HARO_EXTENSION_NAME] || null;
  // 仅靠 settings.json 历史残留配置不代表哈罗仍在运行（卸载插件后配置仍会留在 settings.json）
  const installed = hasInterceptor || (hasDom && haroSettings?.enabled===true);
  const enabled = installed ? (haroSettings?.enabled !== false) : false;
  const hasLegacySettings = Boolean(!installed && haroSettings && typeof haroSettings === 'object');

  const backup = currentHaroBackup(env.chatId, chatMetadata);
  const hasBackup = Boolean(backup && typeof backup === 'object' && (backup.graph || backup.npcs || backup.events));
  const backupStats = summarizeHaroSnapshot(backup);
  const summaryApi = extractHaroSummaryApi(haroSettings);

  return {
    installed,
    enabled,
    hasInterceptor,
    hasDom,
    hasLegacySettings,
    hasBackup,
    backupStats,
    summaryApi,
  };
}

/**
 * 解析当前桥接分工策略：
 * - auto：检测到原版哈罗启用时自动分工协作（停用我方重复 <ep_delta> 与近楼改写，兼读 <ta_graph_delta>，放行哈罗记忆块）
 * - manual：保持我方独立规则与防全知，检查哈罗记忆块，可按需兼读/互导
 * - off：完全关闭桥接联动
 */
export function resolveBridgePolicy(bridgeSettings = {}, haroEnv = {}) {
  const rawMode = String(bridgeSettings?.bridgeMode || 'auto');
  const mode = (rawMode === 'manual' || rawMode === 'off') ? rawMode : 'auto';
  const coopActive = mode === 'auto' && Boolean(haroEnv?.installed && haroEnv?.enabled);

  return {
    mode,
    coopActive,
    yieldDeltaRule: coopActive && bridgeSettings?.bridgeYieldDelta !== false,
    parseHaroDelta: mode !== 'off' && bridgeSettings?.bridgeParseHaroDelta !== false,
    yieldFloorMask: coopActive && bridgeSettings?.bridgeYieldFloorMask !== false,
    skipHaroPrompts: coopActive && bridgeSettings?.bridgeSkipHaroPrompts !== false,
  };
}

/** 清除发送副本中的 <ta_graph_delta> 与 <graph_op>（兼容未闭合截断） */
export function stripHaroBlocks(text) {
  return String(text || '')
    .replace(/\s*<ta_graph_delta\b[^>]*>[\s\S]*?(?:<\/ta_graph_delta\s*>|$)/gi, '')
    .replace(/\s*<graph_op\b[^>]*>[\s\S]*?(?:<\/graph_op\s*>|$)/gi, '')
    .trimEnd();
}

/** 判断消息是否属于哈罗注入的记忆提示块或楼层隔离占位 */
export function isHaroGeneratedMessage(text) {
  const s = String(text || '');
  if (!s) return false;
  if (/^\s*\[EPISTEMIC GRAPH DELTA\]/i.test(s)) return true;
  if (HARO_PROMPT_TAGS.some(tag => s.includes(tag))) return true;
  if (HARO_ABSENT_RE.test(s)) return true;
  return false;
}

/** 解析单条消息里的 <ta_graph_delta> 与 <graph_op> */
export function parseHaroMarkup(messageText) {
  if (typeof messageText !== 'string' || !messageText) return null;
  if (!/<(?:ta_graph_delta|graph_op)\b/i.test(messageText)) return null;

  const cleaned = messageText.replace(/<(thinking|think|thought|ta_plan)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');

  const deltaRe = /<ta_graph_delta\b[^>]*>([\s\S]*?)<\/ta_graph_delta\s*>/gi;
  let lastMatch = null;
  let m;
  while ((m = deltaRe.exec(cleaned)) !== null) lastMatch = m;
  const delta = lastMatch ? extractLastJson(lastMatch[1]) : null;

  const ops = [];
  const opRe = /<graph_op\b[^>]*>([\s\S]*?)<\/graph_op\s*>/gi;
  while ((m = opRe.exec(cleaned)) !== null) {
    const obj = extractLastJson(m[1]);
    if (obj && typeof obj.type === 'string') ops.push(obj);
  }

  if (!delta && !ops.length) return null;
  return { delta: delta || null, ops };
}

function findOrCreateActor(state, nameOrId, stat) {
  const name = String(nameOrId || '').trim();
  if (!name) return null;
  const lower = name.toLowerCase();
  const existing = (state.actors || []).find(a =>
    a.id === name
    || String(a.name || '').toLowerCase() === lower
    || (Array.isArray(a.aliases) && a.aliases.some(al => String(al || '').toLowerCase() === lower)),
  );
  if (existing) return existing;
  if (isPseudoActorName(name) || isActorIgnored(state, name)) return null;

  let id = `e_${name}`;
  if ((state.actors || []).some(a => a.id === id)) {
    let idx = 2;
    while ((state.actors || []).some(a => a.id === `${id}_${idx}`)) idx++;
    id = `${id}_${idx}`;
  }
  const actor = {
    id,
    name,
    aliases: [],
    place: null,
    goal: null,
    schedule: [],
    abilities: [],
    alive: true,
    lastSeenFloor: null,
    fromHaro: true,
  };
  state.actors.push(actor);
  if (state.entityKinds) state.entityKinds[id] = 'actor';
  if (stat) stat.actorsAdded++;
  return actor;
}

function findOrCreatePlace(state, placeName, stat) {
  const name = String(placeName || '').trim();
  if (!name) return null;
  const lower = name.toLowerCase();
  const existing = (state.places || []).find(p => p.id === name || String(p.name || '').toLowerCase() === lower);
  if (existing) return existing;

  let id = `p_${name}`;
  if ((state.places || []).some(p => p.id === id)) {
    let idx = 2;
    while ((state.places || []).some(p => p.id === `${id}_${idx}`)) idx++;
    id = `${id}_${idx}`;
  }
  const place = { id, name, links: [], fromHaro: true };
  state.places.push(place);
  if (state.entityKinds) state.entityKinds[id] = 'place';
  if (stat) stat.placesAdded++;
  return place;
}

function makeUniqueFactId(state, preferredId, floor, seq) {
  const used = new Set((state.facts || []).map(f => f.id));
  const raw = String(preferredId || '').trim();
  if (raw && !used.has(raw) && !/^f\d+$/i.test(raw)) return raw;
  const base = (raw || `f${seq}`).replace(/[^A-Za-z0-9_-]/g, '_');
  let candidate = `haro_${floor ?? 'x'}_${seq}_${base}`;
  while (used.has(candidate)) candidate += '_x';
  return candidate;
}

/** 将解析出的 <ta_graph_delta> + <graph_op> 写入世界引擎 state */
export function applyHaroMarkupToState(state, parsed, meta = {}) {
  const stat = { actorsAdded: 0, placesAdded: 0, factsAdded: 0, grantsAdded: 0, opsApplied: 0 };
  if (!state || !parsed) return stat;
  if (!state.entityKinds || typeof state.entityKinds !== 'object') state.entityKinds = {};

  const floor = meta.floor ?? null;
  const day = meta.day ?? state.clock?.day ?? 0;
  const idMap = new Map();
  const observations = new Map();
  const delta = parsed.delta;

  if (delta) {
    const placeObj = delta.location ? findOrCreatePlace(state, delta.location, stat) : null;
    const placeId = placeObj?.id || null;

    const participants = Array.isArray(delta.present || delta.participants)
      ? (delta.present || delta.participants)
      : [];
    for (const p of participants) {
      const actor = findOrCreateActor(state, p, stat);
      if (!actor) continue;
      if (placeId) actor.place = placeId;
      if (Number.isFinite(floor)) actor.lastSeenFloor = floor;
    }

    const rawFacts = Array.isArray(delta.facts) ? delta.facts : [];
    let seq = 0;
    for (const rf of rawFacts) {
      if (!rf || typeof rf.content !== 'string' || !rf.content.trim()) continue;
      seq++;
      const rawId = rf.id != null ? String(rf.id).trim() : '';
      const content = rf.content.trim();
      const dup = (state.facts || []).find(f => f.content === content && f.floor === floor);
      if (dup) {
        if (rawId) idMap.set(rawId, dup.id);
        continue;
      }

      const fid = makeUniqueFactId(state, rawId, floor, seq);
      if (rawId) idMap.set(rawId, fid);

      const entities = [];
      for (const eName of Array.isArray(rf.entities) ? rf.entities : []) {
        const s = String(eName || '').trim();
        if (!s) continue;
        const foundA = (state.actors || []).find(a => a.name === s || a.id === s);
        if (foundA) { entities.push(foundA.id); continue; }
        const foundP = (state.places || []).find(p => p.name === s || p.id === s);
        entities.push(foundP ? foundP.id : s);
      }

      const keywords = Array.isArray(rf.keywords)
        ? rf.keywords.map(k => String(k || '').trim()).filter(Boolean)
        : [];
      const supersedesFactId = rf.supersedesFactId
        ? (idMap.get(String(rf.supersedesFactId)) || String(rf.supersedesFactId))
        : null;

      state.facts.push({
        id: fid,
        floor,
        day,
        placeId,
        content,
        entities,
        keywords: keywords.length ? keywords : [clip(content, 12)],
        isSecret: Boolean(rf.isSecret),
        isFalse: Boolean(rf.isFalse),
        requiresAbilities: Array.isArray(rf.requiresAbilities) ? rf.requiresAbilities.filter(Boolean) : [],
        supersedesFactId,
        origin: 'haro_delta',
      });
      observations.set(fid,witnessScope(state.facts.at(-1),meta));
      stat.factsAdded++;
    }

    for (const rg of Array.isArray(delta.grants) ? delta.grants : []) {
      if (!rg || !rg.npcId || !rg.factId) continue;
      const actor = findOrCreateActor(state, rg.npcId, stat);
      if (!actor) continue;
      const factId = idMap.get(String(rg.factId).trim()) || String(rg.factId).trim();
      if (!(state.facts || []).some(f => f.id === factId)) continue;

      const sourceNpc = rg.sourceNpc ? findOrCreateActor(state, rg.sourceNpc, stat) : null;
      const sourceType = mapSourceType(rg.sourceType);
      if (!sourceType) continue;
      const basisFactIds = Array.isArray(rg.basisFactIds)
        ? rg.basisFactIds.map(bid => idMap.get(String(bid).trim()) || String(bid).trim()).filter(Boolean)
        : [];
      if (sourceType === 'INFERRED' && !basisFactIds.length) continue;

      const added = appendGrant(state, {
        factId,
        actorId: actor.id,
        sourceType,
        sourceNpcId: sourceNpc?.id || null,
        ...(rg.requiresReport === true ? {requiresReport:true} : {}),
        ...(rg.faithful === true ? {faithful:true} : {}),
        ...(Number.isFinite(rg.sourceGrantFloor)?{sourceGrantFloor:rg.sourceGrantFloor}:{}),
        distortedContent: typeof rg.distortedContent === 'string' && rg.distortedContent.trim() ? rg.distortedContent.trim() : null,
        basisFactIds,
        noticedCue: typeof rg.noticedCue === 'string' && rg.noticedCue.trim() ? rg.noticedCue.trim() : null,
        knownAtDay: day,
        knownAtFloor: floor,
      }, observations.get(factId));
      if (added) stat.grantsAdded++;
    }
  }

  for (const op of parsed.ops || []) {
    if (op.type !== 'TELL' || !op.from || !op.to || !op.factId) continue;
    const fromActor = findOrCreateActor(state, op.from, stat);
    const toActor = findOrCreateActor(state, op.to, stat);
    if (!fromActor || !toActor || fromActor.id === toActor.id) continue;
    const factId = idMap.get(String(op.factId).trim()) || String(op.factId).trim();
    if (!(state.facts || []).some(f => f.id === factId)) continue;

    const source = knowledgeView(state).get(fromActor.id, factId);
    if (typeof op.text === 'string' && knowledgeView(state).redact(op.text,[fromActor.id])!==op.text) continue;
    const report = relay(source, op.isFalseRumor ? 'RUMOR_FALSE' : 'HEARSAY', op.text);
    if (!report) continue;
    const added = appendGrant(state, {
      factId,
      actorId: toActor.id,
      ...report,
      sourceNpcId: fromActor.id,
      basisFactIds: [],
      noticedCue: null,
      knownAtDay: day,
      knownAtFloor: floor,
    });
    if (added) { stat.grantsAdded++; stat.opsApplied++; }
  }

  buildCanonical(state);
  return stat;
}

/**
 * 将哈罗导出的 JSON 或 chatMetadata 后端快照合并到当前世界引擎图谱（保留我方暗线/目标/sim 事实）。
 */
export function mergeHaroSnapshotIntoState(state, rawInput, options = {}) {
  const target = state || emptyState();
  if (!target.entityKinds || typeof target.entityKinds !== 'object') target.entityKinds = {};
  const stat = { ok: false, format: 'unknown', actorsAdded: 0, placesAdded: 0, factsAdded: 0, grantsAdded: 0, skipped: 0 };

  let payload = rawInput;
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch { return { ...stat, error: 'JSON 解析失败' }; }
  }
  if (!payload || typeof payload !== 'object') return { ...stat, error: '无效的哈罗快照对象' };

  const graph = (payload.graph && typeof payload.graph === 'object') ? payload.graph : payload;

  // 判定格式：Format A = exportGraphJson ({ npcs, events: [{ facts, grants }] }); Format B = serialize()
  const isFormatA = Array.isArray(graph.events)
    && (!graph.events.length || !Array.isArray(graph.events[0]));

  if (!isFormatA && !Array.isArray(graph.npcs) && !Array.isArray(graph.facts)) {
    return { ...stat, error: '未识别的哈罗图谱结构' };
  }

  const archivedSet = new Set(Array.isArray(graph.archivedNpcs) ? graph.archivedNpcs.map(String) : []);
  const npcRefMap = new Map();

  const registerNpcEntry = (npcId, meta) => {
    const rawName = String(meta?.name || npcId || '').trim();
    if (!rawName) return;
    const actor = findOrCreateActor(target, rawName, stat);
    if (!actor) return;
    npcRefMap.set(String(npcId), actor.id);
    npcRefMap.set(rawName, actor.id);

    for (const al of Array.isArray(meta?.aliases) ? meta.aliases : []) {
      const s = String(al || '').trim();
      if (s && !actor.aliases.includes(s)) actor.aliases.push(s);
    }
    for (const ab of Array.isArray(meta?.abilities) ? meta.abilities : []) {
      const s = String(ab || '').trim();
      if (s && !actor.abilities.includes(s)) actor.abilities.push(s);
    }
    if (meta?.archived || archivedSet.has(String(npcId))) {
      actor.archived = true;
    }
  };

  if (isFormatA) {
    stat.format = 'export-json';
    for (const n of Array.isArray(graph.npcs) ? graph.npcs : []) {
      if (typeof n === 'string') registerNpcEntry(n, { name: n });
      else if (n && typeof n === 'object') registerNpcEntry(n.id || n.name, n);
    }

    const factIdSet = new Set((target.facts || []).map(f => f.id));
    for (const ev of Array.isArray(graph.events) ? graph.events : []) {
      if (!ev || typeof ev !== 'object') continue;
      const floor = Number.isFinite(Number(ev.messageId)) ? Number(ev.messageId) : null;
      const placeObj = ev.location ? findOrCreatePlace(target, ev.location, stat) : null;
      const placeId = placeObj?.id || null;

      for (const p of Array.isArray(ev.participants) ? ev.participants : []) {
        const aid = npcRefMap.get(String(p)) || findOrCreateActor(target, p, stat)?.id;
        const actor = aid ? target.actors.find(a => a.id === aid) : null;
        if (actor && placeId && !actor.place) actor.place = placeId;
      }

      for (const f of Array.isArray(ev.facts) ? ev.facts : []) {
        if (!f?.id || !f?.content) continue;
        if (factIdSet.has(f.id)) { stat.skipped++; continue; }
        factIdSet.add(f.id);
        target.facts.push({
          id: String(f.id),
          floor,
          day: target.clock?.day ?? 0,
          placeId,
          content: String(f.content).trim(),
          entities: Array.isArray(f.entities) ? f.entities.map(x => npcRefMap.get(String(x)) || String(x)) : [],
          keywords: Array.isArray(f.keywords) && f.keywords.length ? f.keywords.map(String) : [clip(f.content, 12)],
          isSecret: Boolean(f.isSecret),
          isFalse: false,
          requiresAbilities: Array.isArray(f.requiresAbilities) ? f.requiresAbilities.map(String) : [],
          supersedesFactId: f.supersedesFactId ? String(f.supersedesFactId) : null,
          origin: 'haro_import',
        });
        stat.factsAdded++;
      }

      for (const g of Array.isArray(ev.grants) ? ev.grants : []) {
        if (!g?.npcId || !g?.factId) continue;
        const aid = npcRefMap.get(String(g.npcId)) || findOrCreateActor(target, g.npcId, stat)?.id;
        if (!aid || !factIdSet.has(String(g.factId))) continue;
        const sourceType = mapSourceType(g.sourceType);
        if (!sourceType) continue;
        const basisFactIds = Array.isArray(g.basisFactIds) ? g.basisFactIds.map(String) : [];
        if (sourceType === 'INFERRED' && !basisFactIds.length) continue;

        const srcNpcId = g.sourceNpc
          ? (npcRefMap.get(String(g.sourceNpc)) || findOrCreateActor(target, g.sourceNpc, stat)?.id || null)
          : null;

        const added = appendGrant(target, {
          factId: String(g.factId),
          actorId: aid,
          sourceType,
          sourceNpcId: srcNpcId,
          ...(Number.isFinite(g.sourceGrantFloor) ? {sourceGrantFloor:g.sourceGrantFloor} : {}),
          ...(g.requiresReport === true ? {requiresReport:true} : {}),
          ...(g.faithful === true ? {faithful:true} : {}),
          ...(g.historical === true ? {historical:true} : {}),
          distortedContent: typeof g.distortedContent === 'string' && g.distortedContent.trim() ? g.distortedContent.trim() : null,
          basisFactIds,
          noticedCue: typeof g.noticedCue === 'string' && g.noticedCue.trim() ? g.noticedCue.trim() : null,
          knownAtDay: target.clock?.day ?? 0,
          knownAtFloor: Number.isFinite(Number(g.learnedAtMsg)) ? Number(g.learnedAtMsg) : floor,
        });
        if (added) stat.grantsAdded++;
        else stat.skipped++;
      }
    }
  } else {
    stat.format = 'serialize-snapshot';
    for (const pair of Array.isArray(graph.npcs) ? graph.npcs : []) {
      if (!Array.isArray(pair)) continue;
      registerNpcEntry(pair[0], pair[1]);
    }

    const eventMap = new Map();
    for (const pair of Array.isArray(graph.events) ? graph.events : []) {
      if (Array.isArray(pair) && pair[0] && pair[1]) {
        eventMap.set(String(pair[0]), pair[1]);
      }
    }

    const factIdSet = new Set((target.facts || []).map(f => f.id));
    for (const pair of Array.isArray(graph.facts) ? graph.facts : []) {
      if (!Array.isArray(pair) || !pair[1]) continue;
      const fid = String(pair[0] || pair[1].id || '');
      const f = pair[1];
      if (!fid || !f.content) continue;
      if (factIdSet.has(fid)) { stat.skipped++; continue; }

      const ev = f.eventId ? eventMap.get(String(f.eventId)) : null;
      const floor = Number.isFinite(Number(ev?.messageId)) ? Number(ev.messageId) : null;
      const placeObj = ev?.location ? findOrCreatePlace(target, ev.location, stat) : null;
      const placeId = placeObj?.id || null;

      factIdSet.add(fid);
      target.facts.push({
        id: fid,
        floor,
        day: target.clock?.day ?? 0,
        placeId,
        content: String(f.content).trim(),
        entities: Array.isArray(f.entities) ? f.entities.map(x => npcRefMap.get(String(x)) || String(x)) : [],
        keywords: Array.isArray(f.keywords) && f.keywords.length ? f.keywords.map(String) : [clip(f.content, 12)],
        isSecret: Boolean(f.isSecret),
        isFalse: false,
        requiresAbilities: Array.isArray(f.requiresAbilities) ? f.requiresAbilities.map(String) : [],
        supersedesFactId: f.supersedesFactId ? String(f.supersedesFactId) : null,
        origin: 'haro_import',
      });
      stat.factsAdded++;
    }

    for (const npcPair of Array.isArray(graph.knowledgeEdges) ? graph.knowledgeEdges : []) {
      if (!Array.isArray(npcPair) || !Array.isArray(npcPair[1])) continue;
      const aid = npcRefMap.get(String(npcPair[0])) || findOrCreateActor(target, npcPair[0], stat)?.id;
      if (!aid) continue;

      for (const edgePair of npcPair[1]) {
        if (!Array.isArray(edgePair) || !edgePair[1]) continue;
        const g = edgePair[1];
        const fid = String(g.factId || edgePair[0] || '');
        if (!fid || !factIdSet.has(fid)) continue;
        const sourceType = mapSourceType(g.sourceType);
        if (!sourceType) continue;
        const basisFactIds = Array.isArray(g.basisFactIds) ? g.basisFactIds.map(String) : [];
        if (sourceType === 'INFERRED' && !basisFactIds.length) continue;

        const srcNpcId = g.sourceNpc
          ? (npcRefMap.get(String(g.sourceNpc)) || findOrCreateActor(target, g.sourceNpc, stat)?.id || null)
          : null;

        const added = appendGrant(target, {
          factId: fid,
          actorId: aid,
          sourceType,
          sourceNpcId: srcNpcId,
          ...(Number.isFinite(g.sourceGrantFloor) ? {sourceGrantFloor:g.sourceGrantFloor} : {}),
          ...(g.requiresReport === true ? {requiresReport:true} : {}),
          ...(g.faithful === true ? {faithful:true} : {}),
          ...(g.historical === true ? {historical:true} : {}),
          distortedContent: typeof g.distortedContent === 'string' && g.distortedContent.trim() ? g.distortedContent.trim() : null,
          basisFactIds,
          noticedCue: typeof g.noticedCue === 'string' && g.noticedCue.trim() ? g.noticedCue.trim() : null,
          knownAtDay: target.clock?.day ?? 0,
          knownAtFloor: Number.isFinite(Number(g.learnedAtMsg)) ? Number(g.learnedAtMsg) : null,
        });
        if (added) stat.grantsAdded++;
        else stat.skipped++;
      }
    }
  }

  buildCanonical(target);
  return { ...stat, ok: true };
}

/**
 * 导出当前世界引擎图谱为 100% 兼容原版哈罗 `importGraphJson()` 的 `.json` 结构。
 * options: { onlySim = false }
 */
export function exportStateToHaroJson(state, options = {}) {
  const onlySim = options.onlySim === true;
  const srcFacts = (state?.facts || []).filter(f => f && f.content && (!onlySim || f.origin === 'sim'));

  const actorMap = new Map((state?.actors || []).map(a => [a.id, a]));
  const placeMap = new Map((state?.places || []).map(p => [p.id, p]));

  const usedNpcIds = new Set();
  if (!onlySim) {
    for (const a of state?.actors || []) usedNpcIds.add(a.id);
  }
  const srcFactIds = new Set(srcFacts.map(f => f.id));
  const grantsByFact = new Map();
  for (const g of state?.grants || []) {
    if (!g || !srcFactIds.has(g.factId)) continue;
    if (!grantsByFact.has(g.factId)) grantsByFact.set(g.factId, []);
    grantsByFact.get(g.factId).push(g);
    usedNpcIds.add(g.actorId);
    if (g.sourceNpcId) usedNpcIds.add(g.sourceNpcId);
  }

  const npcs = [];
  const archivedNpcs = [];
  for (const aid of usedNpcIds) {
    const a = actorMap.get(aid);
    if (!a || !a.name) continue;
    const hasAliases = Array.isArray(a.aliases) && a.aliases.length > 0;
    const hasAbilities = Array.isArray(a.abilities) && a.abilities.length > 0;
    if (!hasAliases && !hasAbilities) {
      npcs.push(a.name);
    } else {
      npcs.push({
        name: a.name,
        ...(hasAliases ? { aliases: [...a.aliases] } : {}),
        ...(hasAbilities ? { abilities: [...a.abilities] } : {}),
      });
    }
    if (a.archived) archivedNpcs.push(a.name);
  }

  // 按 (floor, placeId) 分组生成 events，确保每个 event 的 grants 只引用本 event 内的 factId（满足哈罗 importGraphJson 校验）
  const groups = new Map();
  for (const f of srcFacts) {
    const floor = Number.isFinite(f.floor) ? f.floor : 0;
    const key = `${floor}::${f.placeId || ''}`;
    if (!groups.has(key)) groups.set(key, { floor, placeId: f.placeId || null, facts: [] });
    groups.get(key).facts.push(f);
  }

  const events = [];
  let evIdx = 0;
  let totalGrants = 0;

  for (const grp of groups.values()) {
    evIdx++;
    const location = grp.placeId ? (placeMap.get(grp.placeId)?.name || '') : '';
    const partNames = new Set();
    const outFacts = [];
    const outGrants = [];

    for (const f of grp.facts) {
      outFacts.push({
        id: f.id,
        content: f.content,
        entities: (f.entities || []).map(id => actorMap.get(id)?.name || placeMap.get(id)?.name || id),
        keywords: Array.isArray(f.keywords) ? [...f.keywords] : [],
        isSecret: Boolean(f.isSecret),
        ...(f.supersedesFactId ? { supersedesFactId: f.supersedesFactId } : {}),
        ...(Array.isArray(f.requiresAbilities) && f.requiresAbilities.length ? { requiresAbilities: [...f.requiresAbilities] } : {}),
      });

      for (const g of grantsByFact.get(f.id) || []) {
        const actorName = actorMap.get(g.actorId)?.name;
        if (!actorName) continue;
        if (g.sourceType === 'INFERRED' && !(Array.isArray(g.basisFactIds) && g.basisFactIds.length)) continue;
        if (g.sourceType === 'ACTOR' || g.sourceType === 'WITNESS') partNames.add(actorName);

        const srcNpcName = g.sourceNpcId ? (actorMap.get(g.sourceNpcId)?.name || null) : null;
        outGrants.push({
          npcId: actorName,
          factId: f.id,
          sourceType: g.sourceType,
          sourceNpc: srcNpcName,
          ...(Number.isFinite(g.sourceGrantFloor) ? {sourceGrantFloor:g.sourceGrantFloor} : {}),
          ...(g.requiresReport === true ? {requiresReport:true} : {}),
          ...(g.faithful === true ? {faithful:true} : {}),
          ...(g.historical === true ? {historical:true} : {}),
          learnedAtMsg: Number.isFinite(g.knownAtFloor) ? g.knownAtFloor : grp.floor,
          confidence: g.sourceType === 'ACTOR' ? 1.0 : (g.sourceType === 'WITNESS' ? 0.95 : 0.8),
          distortedContent: g.distortedContent || null,
          ...(g.noticedCue ? { noticedCue: g.noticedCue } : {}),
          ...(Array.isArray(g.basisFactIds) && g.basisFactIds.length ? { basisFactIds: [...g.basisFactIds] } : {}),
        });
        totalGrants++;
      }
    }

    events.push({
      id: `evt_we_${evIdx}`,
      messageId: grp.floor,
      timestamp: `第${grp.floor}楼`,
      location,
      participants: [...partNames],
      summary: clip(outFacts.map(x => x.content).join(' '), 120),
      facts: outFacts,
      grants: outGrants,
    });
  }

  const payload = {
    ...(archivedNpcs.length ? { archivedNpcs } : {}),
    npcs,
    events,
  };
  return {
    payload,
    json: JSON.stringify(payload, null, 2),
    stats: {
      npcs: npcs.length,
      events: events.length,
      facts: srcFacts.length,
      grants: totalGrants,
    },
  };
}

/**
 * 浏览器只读兜底读取哈罗 IndexedDB（不新建库，不修改数据）。
 */
export async function readHaroIndexedDbSnapshot(chatId, { uid = null, mainChatId = null } = {}) {
  if (!chatId || typeof indexedDB === 'undefined') return null;
  try {
    if (typeof indexedDB.databases === 'function') {
      const dbs = await indexedDB.databases();
      if (!dbs.some(d => d?.name === HARO_DB_NAME)) return null;
    } else {
      return null; // 不支持 databases() 时保守跳过，避免误建空库
    }

    return await new Promise(resolve => {
      const req = indexedDB.open(HARO_DB_NAME);
      req.onerror = () => resolve(null);
      req.onupgradeneeded = () => {
        try { req.transaction?.abort(); } catch { /* ignore */ }
      };
      req.onsuccess = () => {
        const db = req.result;
        try {
          if (!db.objectStoreNames.contains(HARO_DB_STORE)) {
            db.close();
            resolve(null);
            return;
          }
          // Resolve the alias and its owner from one consistent read-only transaction.
          const store = db.transaction(HARO_DB_STORE, 'readonly').objectStore(HARO_DB_STORE);
          const getKey = k => new Promise((res, reject) => {
            const r = store.get(k);
            r.onsuccess = () => res(r.result || null);
            r.onerror = () => reject(r.error);
          });
          (async () => {
            try {
              if (uid) {
                const u = await getKey('uid:' + uid);
                if (u?.graph) {
                  resolve(belongsToChat(u, chatId, uid, mainChatId, uid) ? u.graph : null);
                  return;
                }
              } else {
                const alias = await getKey('alias:' + chatId);
                if (alias?.targetUid) {
                  const u = await getKey('uid:' + alias.targetUid);
                  if (u?.graph && belongsToChat(u, chatId, null, mainChatId, alias.targetUid)) {
                    resolve(u.graph);
                    return;
                  }
                }
              }
              // Legacy records can be bare graphs with no UID at all.
              const direct = await getKey(chatId);
              resolve(belongsToChat(direct, chatId, uid, mainChatId) ? (direct.graph ?? direct) : null);
            } catch {
              resolve(null);
            } finally {
              db.close();
            }
          })();
        } catch {
          try { db.close(); } catch { /* ignore */ }
          resolve(null);
        }
      };
    });
  } catch {
    return null;
  }
}
