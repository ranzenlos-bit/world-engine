// src/core/baibaiBridge.mjs
// 柏宝书（ST-BaiBai-Book）原生兼容与桥接层。
// 纯本地零调用模块：严禁引用 provider.mjs 或发起任何 fetch 请求，且不使用通配符 DOM 选择器。

import { normalizeEntityName, slugEntityName, buildCanonical } from './normalize.mjs';
import { isPseudoActorName, isActorIgnored } from './delta.mjs';

export const BAIBAI_BRIEFING_START = '〔记忆系统私密简报｜仅你可见〕';
export const BAIBAI_BRIEFING_END = '〔私密简报结束〕';
export const BAIBAI_SECTION_RE = /\[(历史剧情摘要|当前状态|相关回忆)\]/;

function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

function simpleHash(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/**
 * 判断消息是否属于 ST-BaiBai-Book（柏宝书）注入的历史摘要或当前状态私密简报。
 */
export function isBaiBaiBriefing(text) {
  return typeof text === 'string'
    && text.includes(BAIBAI_BRIEFING_START)
    && BAIBAI_SECTION_RE.test(text);
}

/**
 * 判断消息是否属于 ST-BaiBai-Book 注入的 `baibai_book_time_tag` 时间格式指令提示。
 * 这类协议指令不含剧情记忆，防全知拦截器应跳过。
 */
export function isBaiBaiTimeTagPrompt(text) {
  return typeof text === 'string'
    && !text.includes(BAIBAI_BRIEFING_START)
    && text.includes('<bbs_start>')
    && text.includes('<bbs_end>');
}

/**
 * 将柏宝书私密简报拆分为 { head, body, tail, section }，使遮罩仅作用于 body，
 * 100% 保留头部协议标记（〔记忆系统私密简报｜仅你可见〕+[历史剧情摘要]/[当前状态]）与尾部（〔私密简报结束〕）。
 */
export function splitBaiBaiBriefing(text) {
  if (!isBaiBaiBriefing(text)) return null;
  const startIdx = text.indexOf(BAIBAI_BRIEFING_START);
  const m = BAIBAI_SECTION_RE.exec(text.slice(startIdx));
  if (!m) return null;

  let bodyStart = startIdx + m.index + m[0].length;
  if (text[bodyStart] === '\r' && text[bodyStart + 1] === '\n') bodyStart += 2;
  else if (text[bodyStart] === '\n') bodyStart += 1;

  const endIdx = text.indexOf(BAIBAI_BRIEFING_END, bodyStart);
  let bodyEnd = endIdx >= 0 ? endIdx : text.length;
  if (endIdx >= 0) {
    if (bodyEnd >= 2 && text[bodyEnd - 2] === '\r' && text[bodyEnd - 1] === '\n') bodyEnd -= 2;
    else if (bodyEnd >= 1 && text[bodyEnd - 1] === '\n') bodyEnd -= 1;
  }

  return {
    head: text.slice(0, bodyStart),
    body: text.slice(bodyStart, bodyEnd),
    tail: text.slice(bodyEnd),
    section: m[1],
  };
}

/**
 * 探测当前运行环境是否加载了 ST-BaiBai-Book 只读公共接口（globalThis.STBaiBaiBook）。
 */
export function detectBaiBaiEnvironment({ globalObj = globalThis } = {}) {
  const api = globalObj?.STBaiBaiBook || null;
  const installed = Boolean(api && api.enabled!==false && typeof api === 'object' && typeof api.getSnapshot === 'function');
  if (!installed) {
    return {
      installed: false,
      active: false,
      apiVersion: null,
      pluginVersion: '',
      npcsCount: 0,
      scenesCount: 0,
      historyNodesCount: 0,
      hasSnapshot: false,
      hasHistory: false,
      currentLocation: '',
    };
  }

  let snap = null;
  let hist = null;
  try { snap = api.getSnapshot?.() || null; } catch { snap = null; }
  try { hist = api.getInjectedHistory?.() || api.getHistory?.() || null; } catch { hist = null; }

  const npcsCount = Array.isArray(snap?.npcs) ? snap.npcs.length : 0;
  const scenesCount = Array.isArray(snap?.scenes) ? snap.scenes.length : 0;
  const nodes = Array.isArray(hist?.nodes) ? hist.nodes : (Array.isArray(hist) ? hist : []);
  const historyNodesCount = nodes.length;

  return {
    installed: true,
    active: Boolean(snap && snap.enabled!==false || hist?.length || hist?.nodes?.length),
    apiVersion: api.apiVersion ?? 1,
    pluginVersion: String(api.pluginVersion || snap?.pluginVersion || ''),
    npcsCount,
    scenesCount,
    historyNodesCount,
    hasSnapshot: Boolean(snap),
    hasHistory: historyNodesCount > 0,
    currentLocation: String(snap?.state?.location || ''),
  };
}

/**
 * 零调用将柏宝书快照（scenes + npcs）增量导入到世界引擎图谱 state。
 * 已存在角色仅补全缺失地点或简介，绝不覆盖用户手改设定，并遵守 ignoredActors 黑名单。
 */
export function syncBaiBaiSnapshotToState(state, snapshot, { floor = null } = {}) {
  if (!state || typeof state !== 'object') {
    return { ok: false, error: '无效图谱状态', actorsAdded: 0, actorsUpdated: 0, placesAdded: 0, skipped: 0 };
  }
  if (!snapshot || typeof snapshot !== 'object') {
    return { ok: false, error: '未获取到柏宝书快照', actorsAdded: 0, actorsUpdated: 0, placesAdded: 0, skipped: 0 };
  }

  if (!Array.isArray(state.places)) state.places = [];
  if (!Array.isArray(state.actors)) state.actors = [];
  if (!state.entityKinds || typeof state.entityKinds !== 'object') state.entityKinds = {};

  let actorsAdded = 0;
  let actorsUpdated = 0;
  let placesAdded = 0;
  let skipped = 0;

  const findOrCreatePlace = (rawName, desc = '') => {
    const clean = normalizeEntityName(rawName) || String(rawName || '').trim();
    if (!clean) return null;
    const low = clean.toLowerCase();
    const existing = state.places.find(p =>
      p.id === clean
      || String(p.name || '').toLowerCase() === low
      || (normalizeEntityName(p.name) || '').toLowerCase() === low,
    );
    if (existing) {
      if (!existing.desc && desc) existing.desc = clip(desc, 120);
      return existing;
    }

    const baseSlug = slugEntityName(clean) || clean.replace(/[^\w\u4e00-\u9fff-]/g, '_');
    let id = `p_${baseSlug || 'place'}`;
    if (state.places.some(p => p.id === id)) {
      let idx = 2;
      while (state.places.some(p => p.id === `${id}_${idx}`)) idx++;
      id = `${id}_${idx}`;
    }
    const place = {
      id,
      name: clean,
      links: [],
      fromBaiBai: true,
      ...(desc ? { desc: clip(desc, 120) } : {}),
    };
    state.places.push(place);
    state.entityKinds[id] = 'place';
    placesAdded++;
    return place;
  };

  // 1. 先同步场景（MemScene）
  const sceneIdToPlace = new Map();
  for (const sc of Array.isArray(snapshot.scenes) ? snapshot.scenes : []) {
    if (!sc || typeof sc !== 'object') continue;
    const tailPathName = Array.isArray(sc.path) && sc.path.length ? sc.path[sc.path.length - 1] : '';
    const sceneName = String(sc.name || tailPathName || '').trim();
    const pl = findOrCreatePlace(sceneName, sc.desc || '');
    if (pl && sc.id) sceneIdToPlace.set(sc.id, pl);
  }

  // 同时确保当前状态地点入库
  const currentLoc = String(snapshot?.state?.location || '').trim();
  const currentPlace = currentLoc ? findOrCreatePlace(currentLoc) : null;

  // 2. 同步 NPC（MemNpc）
  for (const npc of Array.isArray(snapshot.npcs) ? snapshot.npcs : []) {
    if (!npc || typeof npc !== 'object') continue;
    const rawName = String(npc.name || '').trim();
    const cleanName = normalizeEntityName(rawName) || rawName;
    if (!cleanName || isPseudoActorName(cleanName) || isActorIgnored(state, cleanName)) {
      skipped++;
      continue;
    }

    let placeObj = null;
    if (npc.location) {
      placeObj = sceneIdToPlace.get(npc.location) || findOrCreatePlace(npc.location);
    } else if (npc.follow === true && currentPlace) {
      placeObj = currentPlace;
    }

    const bioParts = [npc.title, npc.relation, npc.personality, npc.desc]
      .map(v => String(v || '').trim())
      .filter(Boolean);
    const bio = bioParts.length ? clip(bioParts.join('；'), 160) : '';

    const low = cleanName.toLowerCase();
    const existing = state.actors.find(a =>
      a.id === cleanName
      || String(a.name || '').toLowerCase() === low
      || (normalizeEntityName(a.name) || '').toLowerCase() === low
      || (Array.isArray(a.aliases) && a.aliases.some(al =>
        String(al || '').toLowerCase() === low || (normalizeEntityName(al) || '').toLowerCase() === low)),
    );

    if (existing) {
      let touched = false;
      if (!existing.place && placeObj) {
        existing.place = placeObj.id;
        touched = true;
      }
      if (!existing.personaSummary && bio) {
        existing.personaSummary = bio;
        touched = true;
      }
      if (touched) actorsUpdated++;
      else skipped++;
      continue;
    }

    const baseSlug = slugEntityName(cleanName) || cleanName.replace(/[^\w\u4e00-\u9fff-]/g, '_');
    let id = `e_${baseSlug || 'actor'}`;
    if (state.actors.some(a => a.id === id)) {
      let idx = 2;
      while (state.actors.some(a => a.id === `${id}_${idx}`)) idx++;
      id = `${id}_${idx}`;
    }

    const actor = {
      id,
      name: cleanName,
      aliases: [],
      place: placeObj?.id || null,
      goal: null,
      schedule: [],
      abilities: [],
      alive: true,
      lastSeenFloor: Number.isFinite(floor) ? floor : null,
      fromBaiBai: true,
      ...(bio ? { personaSummary: bio } : {}),
    };
    state.actors.push(actor);
    state.entityKinds[id] = 'actor';
    actorsAdded++;
  }

  buildCanonical(state);
  return { ok: true, actorsAdded, actorsUpdated, placesAdded, skipped };
}

/**
 * 从 ST-BaiBai-Book 的历史森林或当前注入历史提取去重、省 Token 的摘录批次，
 * 供 backfill.mjs 优先按摘录建图。
 */
export function extractBaiBaiHistoryChunks(history, options = {}) {
  const startFloor = Number.isFinite(options.startFloor) ? Math.max(0, options.startFloor) : 0;
  const endFloor = Number.isFinite(options.endFloor) ? options.endFloor : Infinity;
  const maxBatchChars = Math.max(800, Number(options.maxBatchChars) || 6000);
  const doneSet = options.doneNodeIds instanceof Set
    ? options.doneNodeIds
    : new Set(Array.isArray(options.doneNodeIds) ? options.doneNodeIds : []);

  const rawNodes = Array.isArray(history?.nodes) ? history.nodes : (Array.isArray(history) ? history : []);
  if (!rawNodes.length) {
    return { hasAny: false, totalNodes: 0, coveredFloorSet: new Set(), batches: [] };
  }

  const candidates = [];
  for (let i = 0; i < rawNodes.length; i++) {
    const n = rawNodes[i];
    if (!n || typeof n !== 'object') continue;
    const text = String(n.text || '').trim();
    if (!text) continue;
    const id = String(n.id || `bb_${i}_${simpleHash(text)}`);

    const fsOk = Number.isFinite(n.floorStart);
    const feOk = Number.isFinite(n.floorEnd);
    const fStart = fsOk ? Math.max(0, n.floorStart) : (feOk ? Math.max(0, n.floorEnd) : null);
    const fEnd = feOk ? Math.max(fStart ?? 0, n.floorEnd) : fStart;

    if (fStart !== null && fEnd !== null) {
      if (fEnd < startFloor || fStart > endFloor) continue;
    }

    const level = Number.isFinite(n.level) ? n.level : (n.kind === 'comp' ? 1 : 0);
    candidates.push({
      id,
      level,
      kind: n.kind || (level > 0 ? 'comp' : 'leaf'),
      floorStart: fStart,
      floorEnd: fEnd,
      timeLabel: String(n.timeLabel || n.timeEnd || n.timeStart || '').trim(),
      createdAt: Number.isFinite(n.createdAt) ? n.createdAt : i,
      text: text.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim(),
    });
  }

  // 若同时传入 comp 与被其覆盖的 leaf，先在全量节点做层级去重，再剔除已完成节点（避免续跑时已完成的 comp 消失导致底层 leaf 复活）
  const byLevelDesc = [...candidates].sort((a, b) => (b.level - a.level) || ((a.floorStart ?? 0) - (b.floorStart ?? 0)));
  const coveredSpans = [];
  const selected = [];
  for (const node of byLevelDesc) {
    if (node.floorStart !== null && node.floorEnd !== null) {
      const covered = coveredSpans.some(sp =>
        sp.level > node.level && sp.start <= node.floorStart && sp.end >= node.floorEnd,
      );
      if (covered) continue;
      coveredSpans.push({ level: node.level, start: node.floorStart, end: node.floorEnd });
    }
    if (doneSet.has(node.id)) continue;
    // Sanitize the local candidate before formatting or truncation, but after
    // identity and span checks. A rejected parent must not revive its leaves.
    if (options.cleanText) {
      const body=options.cleanText(node.text)?.trim();
      if (!body) continue;
      node.text=body;
      node.timeLabel=options.cleanText(node.timeLabel)?.trim()||'';
    }
    selected.push(node);
  }

  selected.sort((a, b) => ((a.floorStart ?? a.createdAt) - (b.floorStart ?? b.createdAt)));

  const coveredFloorSet = new Set();
  const formatted = selected.map(n => {
    const spanTag = (n.floorStart !== null && n.floorEnd !== null)
      ? (n.floorStart === n.floorEnd ? `#${n.floorStart}` : `#${n.floorStart}~#${n.floorEnd}`)
      : '前情';
    if (n.floorStart !== null && n.floorEnd !== null) {
      const clampStart = Math.max(startFloor, n.floorStart);
      const clampEnd = Number.isFinite(endFloor) ? Math.min(endFloor, n.floorEnd) : n.floorEnd;
      for (let fl = clampStart; fl <= clampEnd; fl++) coveredFloorSet.add(fl);
    }
    const timePart = n.timeLabel ? ` · ${n.timeLabel}` : '';
    const line = `[柏宝书摘录 ${spanTag}${timePart}] ${n.text}`;
    return { node: n, line };
  });

  const batches = [];
  let cur = [];
  let curChars = 0;

  const flush = () => {
    if (!cur.length) return;
    const text = cur.map(x => x.line).join('\n');
    const floors = [];
    const floorSeen = new Set();
    const nodeIds = [];
    let minF = Infinity;
    let maxF = -1;
    for (const item of cur) {
      nodeIds.push(item.node.id);
      if (item.node.floorStart !== null && item.node.floorEnd !== null) {
        const cs = Math.max(startFloor, item.node.floorStart);
        const ce = Number.isFinite(endFloor) ? Math.min(endFloor, item.node.floorEnd) : item.node.floorEnd;
        if (cs < minF) minF = cs;
        if (ce > maxF) maxF = ce;
        for (let fl = cs; fl <= ce; fl++) {
          if (!floorSeen.has(fl)) {
            floorSeen.add(fl);
            floors.push(fl);
          }
        }
      }
    }
    floors.sort((a, b) => a - b);
    const label = (maxF >= 0 && Number.isFinite(minF))
      ? (minF === maxF ? `#${minF}` : `#${minF}~#${maxF}`)
      : '前情摘录';
    batches.push({
      kind: 'baibai_digest',
      floors,
      nodeIds,
      anchorFloor: maxF >= 0 ? maxF : 0,
      hash: simpleHash(text),
      text,
      charCount: text.length,
      label,
    });
    cur = [];
    curChars = 0;
  };

  for (const item of formatted) {
    const addLen = item.line.length + 1;
    if (cur.length > 0 && curChars + addLen > maxBatchChars) flush();
    cur.push(item);
    curChars += addLen;
  }
  flush();

  return {
    hasAny: batches.length > 0,
    totalNodes: selected.length,
    coveredFloorSet,
    batches,
  };
}
