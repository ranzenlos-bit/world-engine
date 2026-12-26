// src/core/arcs.mjs
// 暗线账本（多阶段后台故事线）与世界纪要压缩状态管理。
// 纯本地数据模块：不引用 provider，不发起任何网络请求，不修改酒馆世界书。

export const MAX_ACTIVE_ARCS = 5;
export const MAX_DIGEST_CHARS = 260;
const VALID_STATUSES = new Set(['active', 'paused', 'resolved', 'abandoned']);

function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

/** 惰性初始化图谱内的暗线账本与压缩纪要字段 */
export function ensureArcs(state) {
  if (!state || typeof state !== 'object') return [];
  if (!Array.isArray(state.arcs)) state.arcs = [];
  if (typeof state.worldDigest !== 'string') state.worldDigest = '';
  if (typeof state.lastCompactedFactCount !== 'number') state.lastCompactedFactCount = 0;
  return state.arcs;
}

/** 返回当前处于进行中（active）的暗线列表 */
export function activeArcs(state) {
  return ensureArcs(state).filter(a => a && a.status === 'active');
}

function buildLookupMaps(state) {
  const actorByKey = new Map();
  for (const a of state?.actors || []) {
    if (!a?.id) continue;
    actorByKey.set(a.id, a.id);
    if (a.name) actorByKey.set(a.name, a.id);
    for (const al of a.aliases || []) {
      if (al) actorByKey.set(al, a.id);
    }
  }
  const placeByKey = new Map();
  for (const p of state?.places || []) {
    if (!p?.id) continue;
    placeByKey.set(p.id, p.id);
    if (p.name) placeByKey.set(p.name, p.id);
  }
  return { actorByKey, placeByKey };
}

function resolveKnownIds(list, map) {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const key = String(raw || '').trim();
    const id = key ? map.get(key) : null;
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** 手动新增一条暗线 */
export function addManualArc(state, opts = {}) {
  if (!state) return { ok: false, error: '未载入图谱' };
  const list = ensureArcs(state);
  const title = clip(opts.title, 32);
  if (!title) return { ok: false, error: '暗线标题不能为空' };
  if (activeArcs(state).length >= MAX_ACTIVE_ARCS) {
    return { ok: false, error: `进行中的暗线已达上限（${MAX_ACTIVE_ARCS} 条）` };
  }
  if (list.some(a => a.status === 'active' && a.title === title)) {
    return { ok: false, error: `已存在同名活跃暗线：${title}` };
  }

  const { actorByKey, placeByKey } = buildLookupMaps(state);
  const arc = {
    id: `arc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    status: 'active',
    stage: 1,
    maxStage: Math.max(2, Math.min(8, Number(opts.maxStage) || 4)),
    actors: resolveKnownIds(opts.actors, actorByKey),
    places: resolveKnownIds(opts.places, placeByKey),
    summary: clip(opts.summary, 120),
    nextHook: clip(opts.nextHook, 80),
    updatedFloor: opts.floor ?? null,
  };
  list.push(arc);
  return { ok: true, arc };
}

/** 切换暗线状态：'active' | 'paused' | 'resolved' | 'abandoned' */
export function setArcStatus(state, arcId, status) {
  if (!state) return { ok: false, error: '未载入图谱' };
  if (!VALID_STATUSES.has(status)) return { ok: false, error: `非法暗线状态：${status}` };
  const list = ensureArcs(state);
  const arc = list.find(a => a.id === arcId);
  if (!arc) return { ok: false, error: `找不到暗线：${arcId}` };

  if (status === 'active' && arc.status !== 'active' && activeArcs(state).length >= MAX_ACTIVE_ARCS) {
    return { ok: false, error: `进行中的暗线已达上限（${MAX_ACTIVE_ARCS} 条）` };
  }
  arc.status = status;
  return { ok: true, arc };
}

/** 删除一条暗线 */
export function removeArc(state, arcId) {
  if (!state) return false;
  const list = ensureArcs(state);
  const idx = list.findIndex(a => a.id === arcId);
  if (idx < 0) return false;
  list.splice(idx, 1);
  return true;
}

/**
 * 将「世界导演（Step 1）」输出写入图谱：
 * 1. 更新已有暗线进度与阶段；
 * 2. 在不超过 MAX_ACTIVE_ARCS 的前提下创建新暗线（严格只收已知实体，不造新人物/地点）；
 * 3. 更新已知角色的短期目标 actor.goal。
 */
export function applyDirectorUpdates(state, directorOut = {}, meta = {}) {
  const result = { updated: 0, created: 0, goalsUpdated: 0, dropped: [] };
  if (!state || typeof directorOut !== 'object') return result;

  const list = ensureArcs(state);
  const floor = meta.floor ?? null;
  const { actorByKey, placeByKey } = buildLookupMaps(state);

  // 1. 更新已有暗线
  for (const upd of Array.isArray(directorOut.arcUpdates) ? directorOut.arcUpdates : []) {
    if (!upd || typeof upd !== 'object') continue;
    const keyId = String(upd.id || '').trim();
    const keyTitle = String(upd.title || '').trim();
    const arc = list.find(a => (keyId && a.id === keyId) || (keyTitle && a.title === keyTitle));
    if (!arc) {
      result.dropped.push({ type: 'arcUpdate', reason: `未匹配到暗线：${keyId || keyTitle || '?'}` });
      continue;
    }

    let touched = false;
    if (upd.status && VALID_STATUSES.has(upd.status)) {
      if (upd.status === 'active' && arc.status !== 'active' && activeArcs(state).length >= MAX_ACTIVE_ARCS) {
        result.dropped.push({ type: 'arcUpdate', reason: `暗线已达上限，无法恢复：${arc.title}` });
      } else if (arc.status !== upd.status) {
        arc.status = upd.status;
        touched = true;
      }
    }
    if (Number.isFinite(Number(upd.stage))) {
      const nextStage = Math.max(1, Math.min(arc.maxStage || 6, Math.round(Number(upd.stage))));
      if (nextStage !== arc.stage) { arc.stage = nextStage; touched = true; }
    }
    if (typeof upd.summary === 'string' && upd.summary.trim()) {
      arc.summary = clip(upd.summary, 120);
      touched = true;
    }
    if (typeof upd.nextHook === 'string' && upd.nextHook.trim()) {
      arc.nextHook = clip(upd.nextHook, 80);
      touched = true;
    }
    if (touched) {
      arc.updatedFloor = floor;
      result.updated++;
    }
  }

  // 2. 创建新暗线（严格上限 + 仅收已知实体）
  for (const raw of Array.isArray(directorOut.newArcs) ? directorOut.newArcs : []) {
    if (!raw || typeof raw !== 'object') continue;
    const title = clip(raw.title, 32);
    if (!title) continue;
    if (activeArcs(state).length >= MAX_ACTIVE_ARCS) {
      result.dropped.push({ type: 'newArc', title, reason: `进行中暗线已达上限（${MAX_ACTIVE_ARCS}）` });
      continue;
    }
    if (list.some(a => a.status === 'active' && a.title === title)) {
      result.dropped.push({ type: 'newArc', title, reason: '与已有活跃暗线重名' });
      continue;
    }
    const actorIds = resolveKnownIds(raw.actors, actorByKey);
    const placeIds = resolveKnownIds(raw.places, placeByKey);
    if (!actorIds.length && !placeIds.length) {
      result.dropped.push({ type: 'newArc', title, reason: '未关联任何已知角色或地点' });
      continue;
    }
    list.push({
      id: `arc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}_${list.length}`,
      title,
      status: 'active',
      stage: 1,
      maxStage: Math.max(2, Math.min(6, Number(raw.maxStage) || 4)),
      actors: actorIds,
      places: placeIds,
      summary: clip(raw.summary, 120),
      nextHook: clip(raw.nextHook, 80),
      updatedFloor: floor,
    });
    result.created++;
  }

  // 3. 更新角色目标（同时记录更新楼层；支持传空/已完成清除旧目标）
  for (const g of Array.isArray(directorOut.actorGoals) ? directorOut.actorGoals : []) {
    if (!g || typeof g !== 'object') continue;
    const aid = actorByKey.get(String(g.who || '').trim());
    if (!aid) {
      if (g.who) result.dropped.push({ type: 'actorGoal', who: g.who, reason: `未知角色：${g.who}` });
      continue;
    }
    const actor = (state.actors || []).find(a => a.id === aid);
    if (!actor) continue;
    const rawGoal = typeof g.goal === 'string' ? clip(g.goal, 40) : '';
    const isClear = !rawGoal || /^(?:无|暂无|已完成|已达成|清空|none)$/i.test(rawGoal);
    const nextGoal = isClear ? null : rawGoal;
    if (Number.isFinite(floor) && actor.goalUpdatedFloor !== floor) {
      actor.goalHistory = [...(actor.goalHistory || []), { floor, goal: nextGoal, prior: actor.goal ?? null, priorFloor: actor.goalUpdatedFloor ?? null, ...(Array.isArray(g.causeGroups) && g.causeGroups.length ? { causeGroups: g.causeGroups } : {}) }].slice(-8);
    }
    actor.goal = nextGoal;
    if (Number.isFinite(floor)) actor.goalUpdatedFloor = floor;
    result.goalsUpdated++;
  }

  return result;
}

/** 判断是否需要触发第 3 步（整理压缩官） */
export function needsCompaction(state) {
  if (!state) return false;
  const list = ensureArcs(state);
  const doneCount = list.filter(a => a.status === 'resolved' || a.status === 'abandoned').length;
  if (doneCount >= 3) return true;

  let totalChars = 0;
  for (const a of list) {
    totalChars += String(a.title || '').length + String(a.summary || '').length + String(a.nextHook || '').length;
  }
  if (totalChars > 900) return true;

  const simFactCount = (state.facts || []).filter(f => f.origin === 'sim').length;
  const lastCount = Number(state.lastCompactedFactCount || 0);
  if (simFactCount - lastCount >= 24) return true;

  return false;
}

/** 应用第 3 步整理结果：更新 worldDigest、压缩活跃暗线摘要、归档已完结暗线 */
export function applyCompaction(state, compactOut = {}) {
  if (!state || typeof compactOut !== 'object') return { archivedArcs: 0, digestChars: 0 };
  const list = ensureArcs(state);

  if (typeof compactOut.worldDigest === 'string' && compactOut.worldDigest.trim()) {
    state.worldDigest = String(compactOut.worldDigest).replace(/\s+/g, ' ').trim().slice(0, MAX_DIGEST_CHARS);
  }

  if (Array.isArray(compactOut.arcSummaries)) {
    for (const item of compactOut.arcSummaries) {
      if (!item || typeof item !== 'object') continue;
      const arc = list.find(a => a.id === item.id || (item.title && a.title === item.title));
      if (!arc || arc.status !== 'active') continue;
      if (typeof item.summary === 'string' && item.summary.trim()) arc.summary = clip(item.summary, 100);
      if (typeof item.nextHook === 'string' && item.nextHook.trim()) arc.nextHook = clip(item.nextHook, 70);
    }
  }

  const before = list.length;
  state.arcs = list.filter(a => a.status === 'active' || a.status === 'paused');
  const archivedArcs = before - state.arcs.length;

  state.lastCompactedFactCount = (state.facts || []).filter(f => f.origin === 'sim').length;
  return { archivedArcs, digestChars: state.worldDigest.length };
}
