// src/core/roster.mjs
// 散装/角色式世界书 → 实体名册（不造地理结构）。
import { normalizeEntityName, slugEntityName } from './normalize.mjs';
import { entryArray, looksLikeEntityTitle, looksLikeSystemContent, titleOfEntry, personScore, isDisabledEntry } from './bookschema.mjs';
import { classifyEntity } from './delta.mjs';

function aliasesOf(entry, name) {
  const keys = Array.isArray(entry?.key) ? entry.key : [];
  const out = [];
  for (const k of keys) {
    const s = normalizeEntityName(k);
    if (!s || s === name) continue;
    if (s.length < 2 || s.length > 12) continue;
    if (!out.includes(s)) out.push(s);
  }
  return out.slice(0, 6);
}

/** 推断类型：人物特征 ≥2 且标题短 → actor；否则按后缀 */
function inferKind(entry, name, assumeKind) {
  const text = String(entry?.content || '');
  const base = classifyEntity(name, null);
  if (base !== 'other') return base;
  if (/^\s*分类\s*[:：]/m.test(text.slice(0, 200)) && !/性别/.test(text)) return 'other';
  // 角色式书：条目本身就是人物卡，特征一项即可
  if (assumeKind === 'actor') {
    if (name.length <= 16 && personScore(text) >= 1) return 'actor';
  }
  if (name.length <= 10 && personScore(text) >= 2) return 'actor';
  return 'other';
}

/**
 * 构建名册。
 * options: { namespaces?: string[], kinds?: string[], maxEntities?: number }
 */
export function buildRoster(book, options = {}) {
  const kinds = new Set(options.kinds || ['actor', 'place', 'faction', 'skill', 'item', 'other']);
  const maxEntities = Number(options.maxEntities) || 400;
  const nsAllow = Array.isArray(options.namespaces) && options.namespaces.length
    ? new Set(options.namespaces) : null;

  const entities = [];
  const skipped = [];
  const seen = new Set();

  const includeDisabled = options.includeDisabled === true;
  for (const e of entryArray(book)) {
    if (!includeDisabled && isDisabledEntry(e)) continue;
    const rawTitle = titleOfEntry(e);
    const name = normalizeEntityName(rawTitle);
    if (!looksLikeEntityTitle(rawTitle) || !name || looksLikeSystemContent(e?.content)) {
      skipped.push(name || rawTitle.slice(0, 12));
      continue;
    }

    if (nsAllow) {
      const m = rawTitle.match(/^(\s*\[[^\]]{1,20}\])+/);
      const tag = m ? m[0].replace(/\s+/g, '') : '(无前缀)';
      if (!nsAllow.has(tag)) continue;
    }

    const kind = inferKind(e, name, options.assumeKind);
    if (!kinds.has(kind)) continue;
    if (seen.has(name)) continue;
    if (entities.length >= maxEntities) { skipped.push('（达到上限）'); break; }
    seen.add(name);

    entities.push({
      name, kind,
      aliases: aliasesOf(e, name),
      isConstant: e?.constant === true,
      uid: e?.uid ?? null,
    });
  }

  const stats = entities.reduce((acc, x) => { acc[x.kind] = (acc[x.kind] || 0) + 1; return acc; }, {});
  return { entities, skipped, stats, total: entities.length };
}

/** 合并名册进 state（原地） */
export function applyRoster(state, plan, meta = {}) {
  const bookName = meta.bookName || '(未命名)';
  const result = { actors: 0, places: 0, others: 0, aliases: 0, skipped: 0 };
  if (!state || !plan) return result;
  if (!state.entityKinds) state.entityKinds = {};
  if (!state.roster) state.roster = {};
  if (!state.worldbookImports) state.worldbookImports = {};

  for (const ent of plan.entities) {
    const id = `${ent.kind === 'actor' ? 'e' : ent.kind === 'place' ? 'p' : ent.kind === 'faction' ? 'g' : ent.kind === 'skill' ? 's' : ent.kind === 'item' ? 'i' : 'x'}_${slugEntityName(ent.name)}`;

    if (ent.kind === 'actor') {
      const hit = state.actors.find(a => a.name === ent.name || (a.aliases || []).includes(ent.name));
      if (hit) {
        for (const al of ent.aliases) {
          if (al !== hit.name && !(hit.aliases || []).includes(al)) { hit.aliases.push(al); result.aliases++; }
        }
        continue;
      }
      state.actors.push({
        id, name: ent.name, aliases: [...ent.aliases], place: null, goal: null,
        schedule: [], abilities: [], alive: true, lastSeenFloor: null, fromWorldbook: bookName,
      });
      state.entityKinds[id] = 'actor';
      result.actors++;
      continue;
    }

    if (ent.kind === 'place') {
      if (state.places.some(p => p.name === ent.name || p.id === id)) { result.skipped++; continue; }
      state.places.push({ id, name: ent.name, links: [], fromWorldbook: bookName });
      state.entityKinds[id] = 'place';
      result.places++;
      continue;
    }

    if (state.roster[id]) { result.skipped++; continue; }
    state.roster[id] = { name: ent.name, kind: ent.kind, aliases: ent.aliases, fromWorldbook: bookName };
    state.entityKinds[id] = ent.kind;
    result.others++;
  }

  state.worldbookImports[bookName] = {
    at: new Date().toISOString(), mode: 'roster',
    entities: plan.total, ...result,
  };
  return result;
}
