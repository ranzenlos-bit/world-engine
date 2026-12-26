// src/core/facts.mjs
// 事实与认知边的数据结构与校验。纯函数，无 SillyTavern 依赖。

export const SOURCE_TYPES = Object.freeze({
  ACTOR: 'ACTOR',
  WITNESS: 'WITNESS',
  HEARSAY: 'HEARSAY',
  INFERRED: 'INFERRED',
  RUMOR_FALSE: 'RUMOR_FALSE',
});

const VALID_SOURCES = new Set(Object.values(SOURCE_TYPES));

/**
 * 空状态。
 */
export function emptyState() {
  return {
    version: 1,
    clock: { day: 0, phase: '' },
    places: [],
    actors: [],
    facts: [],
    grants: [],
    flags: [],
  };
}

/**
 * 校验状态。返回 { ok, errors[] }。不修改入参。
 */
export function validateState(state) {
  const errors = [];
  if (!state || typeof state !== 'object') {
    return { ok: false, errors: ['state 不是对象'] };
  }
  if (state.version !== 1) errors.push(`version 应为 1，实际 ${state.version}`);

  for (const key of ['places', 'actors', 'facts', 'grants', 'flags']) {
    if (!Array.isArray(state[key])) errors.push(`${key} 不是数组`);
  }
  if (errors.length) return { ok: false, errors };

  const actorIds = new Set();
  for (const a of state.actors) {
    if (!a.id) errors.push('actor 缺少 id');
    if (actorIds.has(a.id)) errors.push(`actor id 重复：${a.id}`);
    actorIds.add(a.id);
    if (!Array.isArray(a.abilities)) errors.push(`actor ${a.id} 的 abilities 不是数组`);
  }

  const placeIds = new Set(state.places.map(p => p.id));
  const factIds = new Set();
  for (const f of state.facts) {
    if (!f.id) errors.push('fact 缺少 id');
    if (factIds.has(f.id)) errors.push(`fact id 重复：${f.id}`);
    factIds.add(f.id);
    if (typeof f.content !== 'string' || !f.content.trim()) errors.push(`fact ${f.id} 内容为空`);
    if (f.placeId && !placeIds.has(f.placeId)) errors.push(`fact ${f.id} 指向不存在的地点 ${f.placeId}`);
    if (!Array.isArray(f.requiresAbilities)) errors.push(`fact ${f.id} 的 requiresAbilities 不是数组`);
  }

  for (const g of state.grants) {
    if (!g.factId) errors.push('grant 缺少 factId');
    else if (!factIds.has(g.factId)) errors.push(`grant 指向不存在的事实 ${g.factId}`);
    if (!g.actorId) errors.push('grant 缺少 actorId');
    else if (!actorIds.has(g.actorId)) errors.push(`grant 指向不存在的角色 ${g.actorId}`);
    if (!VALID_SOURCES.has(g.sourceType)) errors.push(`grant(${g.factId}->${g.actorId}) sourceType 非法：${g.sourceType}`);
    if (g.sourceType === SOURCE_TYPES.INFERRED && !(Array.isArray(g.basisFactIds) && g.basisFactIds.length)) {
      errors.push(`grant(${g.factId}->${g.actorId}) 是 INFERRED 但没有 basisFactIds`);
    }
    for (const b of g.basisFactIds || []) {
      if (!factIds.has(b)) errors.push(`grant(${g.factId}->${g.actorId}) 的依据 ${b} 不存在`);
    }
  }

  return { ok: errors.length === 0, errors };
}

/** 事实 id -> fact */
export function factIndex(state) {
  const m = new Map();
  for (const f of state.facts) m.set(f.id, f);
  return m;
}

/** 角色 id -> actor */
export function actorIndex(state) {
  const m = new Map();
  for (const a of state.actors) m.set(a.id, a);
  return m;
}

/** 角色 id -> 该角色的全部认知边 */
export function grantsByActor(state) {
  const m = new Map();
  for (const g of state.grants) {
    if (!m.has(g.actorId)) m.set(g.actorId, []);
    m.get(g.actorId).push(g);
  }
  return m;
}

/** 实体 id -> 中文名（人 + 地点；物品靠 keywords 命中） */
export function nameIndex(state) {
  const m = new Map();
  for (const a of state.actors) {
    m.set(a.id, a.name);
    for (const al of a.aliases || []) m.set(al, a.id);
  }
  for (const p of state.places) m.set(p.id, p.name);
  return m;
}
