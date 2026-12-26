// src/core/skeleton.mjs
// 城市式 / 区域式世界书 → 地点骨架（父子关系 + 子地点 + 势力归属）。
import { normalizeEntityName, slugEntityName } from './normalize.mjs';
import { entryArray, looksLikeEntityTitle, looksLikeSystemContent, titleOfEntry, personScore, isDisabledEntry } from './bookschema.mjs';

const FIELD_RE = {
  position: /^\s*(位置|所在|方位)[:：]\s*(.+)$/m,
  scale: /^\s*(规模|类型)[:：]\s*(.+)$/m,
  places: /^\s*地点[:：]\s*(.+)$/m,
  special: /^\s*特殊地点[:：]\s*([\s\S]*?)(?=\n\s*[^\s:：]+[:：]|\n\s*$)/m,
  region: /^\s*区域[:：]\s*(.+)$/m,
  layer: /^\s*层级[:：]\s*(.+)$/m,
  traits: /^\s*性质[:：]\s*(.+)$/m,
  terrain: /^\s*地形[:：]\s*([\s\S]*?)(?=\n\s*[^\s:：]+[:：]|\n\s*$)/m,
  difficulty: /^\s*(任务层级|生命层级)[:：]\s*(.+)$/m,
};

function splitNames(text) {
  return String(text || '')
    .split(/[/、,，·|]/)
    .map(s => normalizeEntityName(s))
    .filter(s => s && s.length <= 20);
}

/** 拆「特殊地点」块：名字: 描述 */
function parseSpecialBlock(block) {
  const out = [];
  for (const line of String(block || '').split('\n')) {
    const m = line.match(/^\s*([^\s:：]{2,20})\s*[:：]\s*(.+)$/);
    if (!m) continue;
    out.push({ name: normalizeEntityName(m[1]), terrain: m[2].trim().slice(0, 80) });
  }
  return out;
}

/** 帝国/省份拆解：`奥古斯提姆帝国-红丘省东北部` → { parent:'奥古斯提姆帝国', region:'红丘省' } */
function parseParentChain(position) {
  const parts = String(position || '')
    .split(/[-—－·/]/)
    .map(s => s.trim())
    .filter(Boolean);
  if (!parts.length) return { parent: null, region: null };

  // 去掉方位尾巴：红丘省东北部 → 红丘省
  const stripDir = s => s.replace(/(东北|东南|西北|西南|东|南|西|北)(部|侧|方|面)?$/, '').trim();

  let parent = null;
  let region = null;
  for (const raw of parts) {
    const p = stripDir(raw) || raw;
    if (/(帝国|王国|联盟|联邦|王庭|圣国|议会|法环)$/.test(p)) parent = p;
    else if (/(省|郡|州|行省|领地)$/.test(p) && !region) region = p;
  }
  if (!parent && parts.length > 1) parent = stripDir(parts[0]) || parts[0];
  return { parent, region: region || (parts.length > 1 ? stripDir(parts[1]) || parts[1] : null) };
}

/** 城市式条目 */
export function parseCityEntry(entry) {
  const rawTitle = titleOfEntry(entry);
  const name = normalizeEntityName(rawTitle);
  if (!name) return null;
  const text = String(entry?.content || '');

  const pos = text.match(FIELD_RE.position);
  const scale = text.match(FIELD_RE.scale);
  const placeLine = text.match(FIELD_RE.places);
  const specialBlock = text.match(FIELD_RE.special);
  const diff = text.match(FIELD_RE.difficulty);

  const hasGeo = !!(pos || placeLine || scale);
  if (!hasGeo) return null;
  // 人物卡里也有「位置:」字段，别把人物当地点
  if (personScore(text) >= 2) return null;

  const chain = parseParentChain(pos?.[2] || '');
  const children = [];
  if (placeLine) for (const c of splitNames(placeLine[1])) children.push({ name: c, terrain: null });
  for (const c of parseSpecialBlock(specialBlock?.[1])) children.push(c);

  return {
    name,
    parent: chain.parent,
    region: chain.region,
    scale: scale ? scale[2].trim() : null,
    tags: diff ? [diff[2].trim()] : [],
    children,
  };
}

/** 区域式条目 */
export function parseRegionEntry(entry) {
  const rawTitle = titleOfEntry(entry);
  const name = normalizeEntityName(rawTitle);
  if (!name) return null;
  const text = String(entry?.content || '');

  const region = text.match(FIELD_RE.region);
  const layer = text.match(FIELD_RE.layer);
  const traits = text.match(FIELD_RE.traits);
  const terrain = text.match(FIELD_RE.terrain);
  if (!region && !layer) return null;

  return {
    name,
    parent: null,
    region: region ? region[1].trim() : null,
    layer: layer ? layer[1].trim() : null,
    traits: traits ? traits[1].split(/[·|]/).map(s => s.trim()).filter(Boolean) : [],
    terrain: terrain ? terrain[1].replace(/\s+/g, ' ').trim().slice(0, 120) : null,
    children: [],
  };
}

/**
 * 构建骨架。
 * options: { schema: 'city'|'region', namespaces?: string[], maxEntities?: number }
 */
export function buildSkeleton(book, options = {}) {
  const schema = options.schema === 'region' ? 'region' : 'city';
  const maxEntities = Number(options.maxEntities) || 400;
  const parse = schema === 'city' ? parseCityEntry : parseRegionEntry;

  const places = [];
  const skipped = [];
  const seen = new Set();

  const includeDisabled = options.includeDisabled === true;
  for (const e of entryArray(book)) {
    if (!includeDisabled && isDisabledEntry(e)) continue;
    const rawTitle = titleOfEntry(e);
    if (!looksLikeEntityTitle(rawTitle) || looksLikeSystemContent(e?.content)) {
      skipped.push(String(rawTitle || '').slice(0, 12));
      continue;
    }
    const parsed = parse(e);
    if (!parsed) { skipped.push(rawTitle.slice(0, 12)); continue; }
    if (seen.has(parsed.name)) continue;
    seen.add(parsed.name);
    if (places.length >= maxEntities) { skipped.push('（达到上限）'); break; }
    places.push(parsed);
  }

  // 子地点去重（同城重名只留一个）
  for (const p of places) {
    const dedup = [];
    const names = new Set();
    for (const c of p.children) {
      if (names.has(c.name)) continue;
      names.add(c.name);
      dedup.push(c);
    }
    p.children = dedup;
  }

  const stats = {
    places: places.length,
    withParent: places.filter(p => p.parent).length,
    withRegion: places.filter(p => p.region).length,
    withLayer: places.filter(p => p.layer).length,
    children: places.reduce((n, p) => n + p.children.length, 0),
    factions: new Set(places.map(p => p.parent).filter(Boolean)).size,
  };

  return { schema, places, skipped, stats };
}

/** 合并骨架进 state（原地），产出 links 与 factions */
export function applySkeleton(state, sk, meta = {}) {
  const bookName = meta.bookName || '(未命名)';
  const result = { places: 0, children: 0, parentLinks: 0, siblingLinks: 0, factions: 0, skipped: 0 };
  if (!state || !sk) return result;

  if (!state.entityKinds) state.entityKinds = {};
  if (!state.factions) state.factions = {};
  if (!state.worldbookImports) state.worldbookImports = {};

  const placeId = name => `p_${slugEntityName(name)}`;
  const ensurePlace = (name, extra = {}) => {
    const id = placeId(name);
    let p = state.places.find(x => x.id === id || x.name === name);
    if (!p) {
      p = { id, name, links: [], fromWorldbook: bookName, ...extra };
      state.places.push(p);
      state.entityKinds[id] = 'place';
      result.places++;
    } else {
      Object.assign(p, Object.fromEntries(Object.entries(extra).filter(([, v]) => v != null)));
    }
    return p;
  };

  const linkBoth = (a, b, evidence, cost) => {
    if (!a || !b || a.id === b.id) return;
    const has = (x, y) => (x.links || []).some(l => l.to === y.id);
    if (!has(a, b)) { a.links.push({ to: b.id, evidence, cost }); result.parentLinks++; }
    if (!has(b, a)) { b.links.push({ to: a.id, evidence, cost }); result.parentLinks++; }
  };

  for (const sp of sk.places) {
    const parent = sp.parent ? ensurePlace(sp.parent) : null;
    const city = ensurePlace(sp.name, {
      scale: sp.scale || null,
      region: sp.region || null,
      layers: sp.layer ? [sp.layer] : undefined,
      traits: sp.traits || [],
      terrain: sp.terrain || null,
      tags: sp.tags || [],
      faction: sp.parent || null,
    });

    if (parent) {
      linkBoth(city, parent, 'parent', 1);
      state.factions[sp.parent] = state.factions[sp.parent] || { name: sp.parent, places: [] };
      if (!state.factions[sp.parent].places.includes(city.id)) state.factions[sp.parent].places.push(city.id);
      result.factions = Object.keys(state.factions).length;
    }

    // 子地点：挂在城下，兄弟之间互连
    const childObjs = [];
    for (const c of sp.children || []) {
      const child = ensurePlace(c.name, { parentCity: city.id, terrain: c.terrain || null });
      childObjs.push(child);
      linkBoth(city, child, 'parent', 1);
    }
    for (let i = 0; i < childObjs.length; i++) {
      for (let j = i + 1; j < childObjs.length; j++) {
        const a = childObjs[i], b = childObjs[j];
        if ((a.links || []).some(l => l.to === b.id)) continue;
        a.links.push({ to: b.id, evidence: 'sibling', cost: 1 });
        b.links.push({ to: a.id, evidence: 'sibling', cost: 1 });
        result.siblingLinks++;
      }
    }
    result.children += childObjs.length;
  }

  state.worldbookImports[bookName] = {
    at: new Date().toISOString(), mode: 'skeleton', schema: sk.schema, ...result,
  };
  return result;
}

/** 区域式：把同 region 的地点互相连上（近似边，代价 2） */
export function linkSameRegion(state, cost = 2) {
  const byRegion = new Map();
  for (const p of state.places || []) {
    if (!p.region) continue;
    if (!byRegion.has(p.region)) byRegion.set(p.region, []);
    byRegion.get(p.region).push(p);
  }
  let added = 0;
  for (const [, list] of byRegion) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i], b = list[j];
        if ((a.links || []).some(l => l.to === b.id)) continue;
        a.links.push({ to: b.id, evidence: 'same-region', cost });
        b.links.push({ to: a.id, evidence: 'same-region', cost });
        added++;
      }
    }
  }
  return added;
}
