// src/core/heat.mjs
// 推演候选筛选：纯本地、0 调用。支持近期演过冷却轮换与世界书别名同步排除。
import { lookupActorProfile, expandExcludeAliases } from './worldbook_dict.mjs';

export const DEFAULT_WEIGHTS = {
  samePlace: 5,
  linked: 3,
  recent: 3,
  goal: 2,
  inActiveArc: 4,
  faction: 1,
  stale: -3,
  simCooldownRecent: -4,
  simCooldownPrev: -2,
};

/** 地点连通判断：直接相连（任意 evidence） */
function linkedPlaces(state, placeId) {
  const p = (state.places || []).find(x => x.id === placeId);
  if (!p) return new Set();
  return new Set((p.links || []).map(l => l.to));
}

/** 最近 N 楼内出现过（有认知边且楼层在窗口内） */
function seenRecently(state, actorId, floor, windowSize) {
  if (typeof floor !== 'number') return false;
  return (state.grants || []).some(g => g.actorId === actorId
    && typeof g.knownAtFloor === 'number'
    && g.knownAtFloor <= floor && floor - g.knownAtFloor <= windowSize);
}

/** 查询角色最近一次后台推演所在楼层 */
function lastSimFloorOf(state, actor) {
  if (Number.isFinite(actor?.lastSimFloor)) return actor.lastSimFloor;
  let best = null;
  for (const f of state?.facts || []) {
    if (!f || f.origin !== 'sim' || !Number.isFinite(f.floor)) continue;
    if (f.entities?.[0] === actor?.id && (best === null || f.floor > best)) {
      best = f.floor;
    }
  }
  return best;
}

/**
 * 单个角色的热度。
 * options: { focusPlaceId, floor, windowSize, weights, preferOffscreen }
 */
export function heatOf(state, actor, options = {}, index = null) {
  const w = { ...DEFAULT_WEIGHTS, ...(options.weights || {}) };
  const windowSize = Number(options.windowSize) || 10;
  const focusPlaceId = options.focusPlaceId || null;
  const floor = options.floor;

  let score = 0;
  const reasons = [];

  if (focusPlaceId && actor.place === focusPlaceId) {
    const wSame = options.preferOffscreen ? Math.min(w.samePlace, 1) : w.samePlace;
    if (wSame > 0) { score += wSame; reasons.push('同地点'); }
  } else if (focusPlaceId && actor.place && (index ? index.links : linkedPlaces(state, focusPlaceId)).has(actor.place)) {
    score += w.linked; reasons.push('地点相连');
  }

  if (index ? index.recent.has(actor.id) : seenRecently(state, actor.id, floor, windowSize)) { score += w.recent; reasons.push('近期出现'); }
  if (actor.goal) { score += w.goal; reasons.push('未完成目标'); }
  if (index ? index.activeArcActorIds.has(actor.id) : (state.arcs || []).some(arc => arc?.status === 'active' && Array.isArray(arc.actors) && arc.actors.includes(actor.id))) {
    score += options.preferOffscreen ? w.inActiveArc + 1 : w.inActiveArc;
    reasons.push('暗线相关');
  }
  if (actor.faction && options.faction) {
    if (actor.faction === options.faction) { score += w.faction; reasons.push('同势力'); }
  }

  if (typeof floor === 'number' && typeof actor.lastSeenFloor === 'number'
      && floor - actor.lastSeenFloor > 30) {
    score += w.stale; reasons.push('久未出现');
  }

  const lastSim = index && !Number.isFinite(actor.lastSimFloor)
    ? index.latest.get(actor.id) : lastSimFloorOf(state, actor);
  if (typeof floor === 'number' && Number.isFinite(lastSim)) {
    const gap = floor - lastSim;
    if (gap >= 0 && gap <= 3) {
      score += w.simCooldownRecent;
      reasons.push('刚演过冷却');
    } else if (gap > 3 && gap <= 6) {
      score += w.simCooldownPrev;
      reasons.push('近期演过');
    }
  }

  return { score, reasons };
}

function buildExposureContext(state, chat = [],options) {
  const recentChatText = (Array.isArray(chat) ? chat : [])
    .filter(m => m && !m.is_system)
    .slice(-12)
    .map(m => options.selectionText?options.selectionText(m):String(m.mes||m.content||'').replace(/<ep_delta\b[^>]*>[\s\S]*?(?:<\/ep_delta\s*>|$)/gi,''))
    .join('\n');

  // Share the existing exposure scans only for this selection, never across edits.
  const latest = new Map(), recent = new Set();
  const windowSize = Number(options.windowSize) || 10;
  const links = options.focusPlaceId ? linkedPlaces(state, options.focusPlaceId) : null;
  const fgFactIds = new Set();
  const fgActorIds = new Set();
  const fgContents = [];
  for (const f of state?.facts || []) {
    if (!f) continue;
    if (f.origin === 'sim') {
      const id = f.entities?.[0];
      if (Number.isFinite(f.floor) && f.floor > (latest.get(id) ?? -Infinity)) latest.set(id,f.floor);
      continue;
    }
    if (f.id) fgFactIds.add(f.id);
    if (f.content) fgContents.push(f.content);
    for (const eid of f.entities || []) {
      if (typeof eid === 'string' && eid) fgActorIds.add(eid);
    }
  }
  for (const g of state?.grants || []) {
    if(Number.isFinite(options.floor)&&g?.knownAtFloor>options.floor)continue;
    if (typeof options.floor === 'number' && typeof g?.knownAtFloor === 'number' &&
        options.floor - g.knownAtFloor <= windowSize) recent.add(g.actorId);
    if (g?.actorId && fgFactIds.has(g.factId)) fgActorIds.add(g.actorId);
  }

  const activeArcActorIds = new Set();
  for (const arc of state?.arcs || []) {
    if (arc?.status !== 'active') continue;
    for (const aid of arc.actors || []) {
      if (aid) activeArcActorIds.add(aid);
    }
  }

  return {
    recentChatText, latest, recent, links,
    fgActorIds,
    fgFactText: fgContents.join('\n'),
    activeArcActorIds,
  };
}

/** 判定角色活跃度：已出场/已提及/在暗线/非纯世界书 → active；纯导入且未接触过 → cold_worldbook */
function classifyActorExposure(state, actor, expCtx) {
  const isImportedOnly = Boolean(actor.fromWorldbook || actor.fromTable || actor.fromLlm);
  if (!isImportedOnly) return { tier: 'active', mentioned: false };

  const hasAppeared = Number.isFinite(actor.lastSeenFloor) || expCtx.fgActorIds.has(actor.id);
  const inArc = expCtx.activeArcActorIds.has(actor.id);
  const nm = String(actor.name || '').trim();
  const mentioned = Boolean(
    nm.length >= 2 && (
      expCtx.recentChatText.includes(nm)
      || expCtx.fgFactText.includes(nm)
      || (actor.aliases || []).some(al => al && al.length >= 2 && (expCtx.recentChatText.includes(al) || expCtx.fgFactText.includes(al)))
    ),
  );

  if (hasAppeared || inArc || mentioned) {
    return { tier: 'active', mentioned: mentioned && !hasAppeared };
  }
  return { tier: 'cold_worldbook', mentioned: false };
}

/**
 * 选候选（优先已出场/正文提及/活跃暗线角色；支持排除主角与当前在场同伴；活跃人手不足时最多补 coldStartMax 位周边世界书角色）。
 * options: { focusPlaceId, floor, limit=12, windowSize=10, faction, chat=[], coldStartMax=2, minActiveCount=3, excludeActorIds, excludeActorNames, preferOffscreen=false }
 * 返回按分数降序的 [{ actor, score, reasons }]
 */
export function selectCandidates(state, options = {}) {
  const limit = Number(options.limit) || 12;
  if (!state || !Array.isArray(state.actors)) return [];

  const excludeIdSet = new Set(
    options.excludeActorIds ? [...options.excludeActorIds].filter(Boolean) : [],
  );
  const expandedNames = options.worldbookDict
    ? expandExcludeAliases(options.worldbookDict, options.excludeActorNames || [])
    : (options.excludeActorNames ? [...options.excludeActorNames] : []);
  const excludeNameSet = new Set(
    expandedNames.map(n => String(n || '').trim().toLowerCase()).filter(Boolean),
  );
  const isExcluded = a => {
    if (excludeIdSet.has(a.id)) return true;
    if (!excludeNameSet.size) return false;
    const nm = String(a.name || '').trim().toLowerCase();
    if (nm && excludeNameSet.has(nm)) return true;
    if (Array.isArray(a.aliases) && a.aliases.some(al => excludeNameSet.has(String(al || '').trim().toLowerCase()))) return true;
    if (options.worldbookDict) {
      const prof = lookupActorProfile(options.worldbookDict, a);
      if (prof?.entry) {
        if (excludeNameSet.has(String(prof.entry.name || '').trim().toLowerCase())) return true;
        if ((prof.entry.aliases || []).some(al => excludeNameSet.has(String(al || '').trim().toLowerCase()))) return true;
      }
    }
    return false;
  };

  const coldStartMax = options.coldStartMax === undefined ? 2 : Math.max(0, Number(options.coldStartMax) || 0);
  const minActiveCount = options.minActiveCount === undefined ? 3 : Math.max(0, Number(options.minActiveCount) || 0);
  const expCtx = buildExposureContext(state, options.chat,options);

  // A prior foreground encounter can outlive both the mention window and
  // an imported actor's lastSeenFloor. It admits a check, never an action.
  const met = new Set();
  if (options.world) for (const row of state.living?.contacts || []) {
    if (!['见面或通信','共同亲历','正文同行'].includes(row?.source)) continue;
    if (!row?.id || !Number.isSafeInteger(row.floor) || row.floor < 0 || row.floor > options.floor) continue;
    const time = state.clock?.timeline?.rows?.[row.floor];
    const world = row.world || (typeof time === 'number' ? '当前世界' : time?.world);
    if (world ? world !== options.world : options.locked) continue;
    met.add(row.id);
  }
  const omitted = typeof options.onExclude === 'function' ? new Map() : null;
  const activeList = [];
  const coldList = [];
  for (const a of state.actors) {
    if (!a) continue;
    if (a.alive === false) { omitted?.set(a,'人物已退场');continue; }
    if (isExcluded(a)) { omitted?.set(a,'主角、当前视角或同名保护');continue; }
    const exp = classifyActorExposure(state, a, expCtx);
    if (exp.tier === 'active' || options.recheckIds?.has(a.id) || met.has(a.id)) {
      const { score, reasons } = heatOf(state, a, options, expCtx);
      if (exp.mentioned && !reasons.includes('剧情提及')) reasons.push('剧情提及');
      activeList.push({ actor: a, score, reasons });
      omitted?.set(a,'本次候选已满');
    } else {
      omitted?.set(a,'仅有设定或近期无有效线索');
      if (coldStartMax > 0) coldList.push({actor:a, ...heatOf(state,a,options,expCtx)});
      else if (options.includeStandby) coldList.push({actor:a,score:0,reasons:[]});
    }
  }

  const byScoreName = (x, y) => y.score - x.score || String(x.actor.name).localeCompare(String(y.actor.name));

  const out = [...activeList];
  if (activeList.length < minActiveCount && coldList.length > 0 && coldStartMax > 0) {
    coldList.sort(byScoreName);
    for (const item of coldList.slice(0, coldStartMax)) {
      if (!item.reasons.includes('周边待登场')) item.reasons.push('周边待登场');
      out.push(item);
    }
  }

  out.sort(byScoreName);
  const selected = (options.includeStandby && coldStartMax === 0 ? out.concat(coldList) : out).slice(0,limit);
  if (omitted) {
    for (const row of selected) omitted.delete(row.actor);
    for (const [actor,reason] of omitted) {
      try { Promise.resolve(options.onExclude(actor, reason)).catch(()=>{}); } catch { /* diagnostic only */ }
    }
  }
  return selected;
}

/** 给模型看的一句话候选描述（可选附带世界书人设卡摘要） */
export function describeCandidate(state, entry, options = {}) {
  const a = entry.actor;
  const visible=options.visible || (v=>v);
  const place = (state.places || []).find(p => p.id === a.place);
  const bits = [a.name];
  bits.push(`地点=${place ? place.name : '未知'}`);
  if (a.goal) bits.push(`目标=${visible(a.goal)}`);
  const arcTitles = (state.arcs || [])
    .filter(arc => arc?.status === 'active' && Array.isArray(arc.actors) && arc.actors.includes(a.id))
    .map(arc => visible(arc.title))
    .filter(Boolean);
  if (arcTitles.length) bits.push(`暗线=${arcTitles.slice(0, 2).join('/')}`);
  if (entry.reasons.length) bits.push(`相关=${entry.reasons.join('/')}`);
  if (options.worldbookDict) {
    const prof = lookupActorProfile(options.worldbookDict, a);
    if (prof?.snippet) {
      const limit = Math.max(30, Number(options.snippetLen) || 70);
      const sn = prof.snippet.length > limit ? prof.snippet.slice(0, limit) + '…' : prof.snippet;
      bits.push(`人设=${sn}`);
    }
  }
  return bits.join('｜');
}
