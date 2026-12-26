// src/core/llmFill.mjs
// 世界书 LLM 补漏：把规则判不出类型的条目分批交给副 API 归类。
//
// 硬约束：
//  - 必须传入 provider；provider 未配置时 complete() 会抛错，本模块不回落主线
//  - 输出必须带 evidence（原文片段），无法在原文中找到的一律丢弃
//  - 结果按「书 + uid」缓存，命中即跳过
import { normalizeEntityName } from './normalize.mjs';
import {
  entryArray, titleOfEntry, looksLikeEntityTitle, looksLikeSystemContent, isDisabledEntry, isSystemNamespaceTitle,
} from './bookschema.mjs';
import { isPseudoActorName } from './delta.mjs';
import {
  isNonEntityWorldbookEntry,
  isOrgOrPlaceTitle,
  lookupActorProfile,
  buildProfileSnippetFromContent,
} from './worldbook_dict.mjs';

export const FILL_BATCH_SIZE = 35;
export const DEFAULT_MAX_BATCHES = 3;
export const FILL_MAX_TOKENS = 3600;
export const MIN_CONFIDENCE = 0.6;
const MAX_CONTENT_CHARS = 220;

const KINDS = ['actor', 'place', 'item', 'skill', 'faction', 'other'];

/** 从 state 提取已导入/已知实体名集合（归一化） */
function buildKnownNameSet(state) {
  const known = new Set();
  if (!state || typeof state !== 'object') return known;
  const add = raw => {
    const s = String(raw || '').trim();
    if (!s) return;
    known.add(s);
    const norm = normalizeEntityName(s);
    if (norm) known.add(norm);
  };
  for (const a of state.actors || []) {
    add(a?.name);
    for (const al of a?.aliases || []) add(al);
  }
  for (const p of state.places || []) add(p?.name);
  for (const fname of Object.keys(state.factions || {})) add(fname);
  for (const r of Object.values(state.roster || {})) add(r?.name);
  for (const k of Object.keys(state.canonical || {})) add(k);
  return known;
}

/** 统一生成补漏缓存键 */
export function fillCacheKey(entry) {
  if (entry?.uid !== undefined && entry?.uid !== null && entry?.uid !== '') return entry.uid;
  const t = titleOfEntry(entry);
  return t || `${entry?.comment || entry?.name || ''}`;
}

/**
 * 本地 0 调用预筛选：
 *  - 排除禁用/空条目、系统/变量/章节/时间线/设定词条目、已在图谱中的实体与已缓存条目；
 *  - 可选传入 worldbookDict（随身字典已 0 调用收录的人物自动跳过，记入 skippedDict）；
 *  - dictOnly=true 时跳过纯组织/纯地点后缀，只留真正漏网的人物候补。
 */
export function selectFillCandidates(book, state = null, cache = {}, options = {}) {
  const rawList = entryArray(book);
  const batchSize = Math.max(1, Number(options.batchSize) || FILL_BATCH_SIZE);
  const maxBatches = options.maxBatches === null || options.maxBatches === undefined
    ? DEFAULT_MAX_BATCHES
    : Math.max(0, Number(options.maxBatches) || 0);
  const includeDisabled = options.includeDisabled === true;
  const worldbookDict = options.worldbookDict || null;
  const dictOnly = options.dictOnly === true;
  const known = buildKnownNameSet(state);
  const cacheObj = cache && typeof cache === 'object' ? cache : {};

  let skippedDisabled = 0;
  let skippedEmpty = 0;
  let skippedSystem = 0;
  let skippedDict = 0;
  let skippedKnown = 0;
  let skippedCached = 0;
  const candidates = [];
  const seenNames = new Set();

  for (const e of rawList) {
    if (!includeDisabled && isDisabledEntry(e)) { skippedDisabled++; continue; }
    const rawTitle = titleOfEntry(e);
    const content = String(e?.content || '');
    if (!rawTitle || content.trim().length < 8) { skippedEmpty++; continue; }

    const norm = normalizeEntityName(rawTitle);
    if (
      !norm
      || !looksLikeEntityTitle(rawTitle)
      || isSystemNamespaceTitle(rawTitle)
      || looksLikeSystemContent(content)
      || isNonEntityWorldbookEntry(e, rawTitle)
      || (dictOnly && isOrgOrPlaceTitle(rawTitle))
    ) {
      skippedSystem++;
      continue;
    }

    if (worldbookDict) {
      const stripped = norm.replace(/^(?:共同|前传|正传|正文|日常|人物|角色|主角|配角|旧龙[^_]{0,12}|新龙[^_]{0,12}|龙[一二三四五六0-9]*[^_]{0,12})[_·\-:]\s*/i, '');
      const rawKeys = [...(Array.isArray(e?.key) ? e.key : []), ...(Array.isArray(e?.keys) ? e.keys : [])];
      const hitDict = Boolean(
        lookupActorProfile(worldbookDict, norm)
        || lookupActorProfile(worldbookDict, stripped)
        || rawKeys.some(k => lookupActorProfile(worldbookDict, k)),
      );
      if (hitDict) {
        skippedDict++;
        continue;
      }
    }

    if (known.has(rawTitle) || known.has(norm)) {
      skippedKnown++;
      continue;
    }

    const key = fillCacheKey(e);
    if (cacheObj[key] || (e?.comment && cacheObj[e.comment])) {
      skippedCached++;
      continue;
    }

    if (seenNames.has(norm)) continue;
    seenNames.add(norm);
    candidates.push({ uid: e?.uid, comment: rawTitle, content, key: rawKeysFromEntry(e) });
  }

  const totalBatches = Math.ceil(candidates.length / batchSize);
  const cappedBatches = maxBatches > 0 ? Math.min(totalBatches, maxBatches) : totalBatches;

  return {
    candidates,
    totalRaw: rawList.length,
    skippedDisabled,
    skippedEmpty,
    skippedSystem,
    skippedDict,
    skippedKnown,
    skippedCached,
    totalBatches,
    cappedBatches,
  };
}

function rawKeysFromEntry(entry) {
  const arr = [];
  if (Array.isArray(entry?.key)) arr.push(...entry.key);
  if (Array.isArray(entry?.keys)) arr.push(...entry.keys);
  return arr;
}

/** 从原文里截取给模型看的片段 */
function excerpt(entry) {
  const text = String(entry?.content || '').replace(/\s+/g, ' ').trim();
  return text.slice(0, MAX_CONTENT_CHARS);
}

/** 规划批次：unresolved 为待补漏条目数组 */
export function planBatches(unresolved, batchSize = FILL_BATCH_SIZE) {
  const list = Array.isArray(unresolved) ? unresolved : [];
  const size = Math.max(1, Number(batchSize) || FILL_BATCH_SIZE);
  const batches = [];
  for (let i = 0; i < list.length; i += size) batches.push(list.slice(i, i + size));
  return batches;
}

/** 组装单批提示词 */
export function buildBatchPrompt(entries) {
  const items = (entries || []).map((e, i) => ({
    i,
    title: normalizeEntityName(titleOfEntry(e)),
    excerpt: excerpt(e),
  }));
  return [
    '你是世界书随身字典整理助手。逐条识别世界书中的人物和其他条目。用简洁的现代中文概括，保留原名和直接引用的原文。',
    '对每一条输出：',
    '  name：归一化后的实体名（去掉作者名、分歧/章节前缀、方括号标签、emoji）',
    '  kind：actor（真实人物）/ place（地点）/ item（物品装备）/ skill（技能天赋）/ faction（组织势力）/ other（说不清）',
    '  aliases：如果 kind 为 "actor"，列出其别名/外号数组（最多 4 个），否则空数组',
    '  profile：如果 kind 为 "actor"，用 <=120 字精炼总结其身份、性格、外貌或核心目标，否则留空字符串',
    '  parent：如果是某个区域或组织的下属地点，写上级名称，否则留空字符串',
    '  children：如果是包含多个子地点的城市/区域，列出子地点名，否则空数组',
    '  faction：所属势力名，否则留空字符串',
    '  confidence：0~1 的把握',
    '  evidence：从 excerpt 里原文摘出的、支持你判断的片段（必须逐字存在）',
    '  重要排除：如果条目属于剧情章节梗概、时间线总表、世界观词条、能力规则、文风说明、排版格式模板，即使文本里出现很多人名，也一律填 kind:"other" 且 confidence:0！',
    '只输出 JSON，不要解释：',
    '{"items":[{"i":0,"name":"","kind":"other","aliases":[],"profile":"","parent":"","children":[],"faction":"","confidence":0.5,"evidence":""}]}',
    '',
    '条目列表：',
    JSON.stringify(items, null, 0),
  ].join('\n');
}

/** 仅接受一个完整对象或包住该对象的一对 Markdown 围栏。由调用者解析并核实字段。 */
export function extractJson(text) {
  const body=String(text||'').trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1').trim();
  return body.startsWith('{')&&body.endsWith('}')?body:null;
}

/** 解析单批结果 */
export function parseBatchResult(text) {
  const json = extractJson(text);
  if (!json) return { items: [], error: '没有找到 JSON' };
  let obj;
  try { obj = JSON.parse(json); } catch {return {items:[],error:'补漏回复没有形成单个完整 JSON'}}
  const items = Array.isArray(obj?.items) ? obj.items : [];
  return {
    items: items.map(x => ({
      i: Number(x.i),
      name: normalizeEntityName(x.name || ''),
      kind: KINDS.includes(String(x.kind)) ? String(x.kind) : 'other',
      aliases: Array.isArray(x.aliases) ? x.aliases.map(a => normalizeEntityName(a)).filter(Boolean).slice(0, 6) : [],
      profile: typeof x.profile === 'string' ? x.profile.replace(/\s+/g, ' ').trim().slice(0, 180) : '',
      parent: String(x.parent || '').trim(),
      children: Array.isArray(x.children) ? x.children.map(c => normalizeEntityName(c)).filter(Boolean) : [],
      faction: String(x.faction || '').trim(),
      confidence: typeof x.confidence === 'number' ? x.confidence : 0.5,
      evidence: String(x.evidence || '').trim(),
      raw: x,
    })),
  };
}

/**
 * 校验并分流：通过 / 待确认 / 丢弃。
 * entries 为同一批次的原条目（用于 evidence 与 uid 对照）。
 */
export function vetBatch(items, entries) {
  const accepted = [];
  const review = [];
  const dropped = [];

  for (const it of items) {
    const src = entries?.[it.i];
    if (!src) { dropped.push({ ...it, reason: '索引越界' }); continue; }
    const uid = src.uid ?? null;
    const haystack = String(src.content || '');
    const okEvidence = !it.evidence || haystack.includes(it.evidence);

    const record = {
      uid,
      oldTitle: normalizeEntityName(titleOfEntry(src)),
      name: it.name || normalizeEntityName(titleOfEntry(src)),
      kind: it.kind,
      aliases: it.aliases || [],
      profile: it.profile || '',
      parent: it.parent || null,
      children: it.children || [],
      faction: it.faction || null,
      confidence: it.confidence,
      evidence: it.evidence,
    };

    if (!it.name) { dropped.push({ ...record, reason: '没有名字' }); continue; }
    if (!okEvidence) { dropped.push({ ...record, reason: '证据不在原文中' }); continue; }
    if (it.confidence < MIN_CONFIDENCE) { review.push(record); continue; }
    accepted.push(record);
  }
  return { accepted, review, dropped };
}

/**
 * 执行补漏（批次串行，单批失败不影响其余，支持单次批次上限与优雅停止）。
 * options: { provider, entries, batchSize, maxBatches, maxTokens, cache, shouldStop, onBatch }
 */
export async function runFill(options = {}) {
  const {
    provider,
    entries = [],
    batchSize = FILL_BATCH_SIZE,
    maxBatches = null,
    maxTokens = FILL_MAX_TOKENS,
    cache = {},
    shouldStop = null,
    signal = undefined,
    onBatch = null,
    canSend = null,
    onProgress = null,
  } = options;
  if (!provider) throw new Error('缺少 provider：世界书补漏必须走副 API');
  if (!provider.isConfigured?.()) throw new Error('副 API 未配置：请在面板配置后再补漏');

  const cacheObj = cache && typeof cache === 'object' ? cache : {};
  const pending = entries.filter(e => {
    const k = fillCacheKey(e);
    return !cacheObj[k] && !(e?.comment && cacheObj[e.comment]);
  });
  const allBatches = planBatches(pending, batchSize);
  const cap = Number(maxBatches);
  const limit = (Number.isFinite(cap) && cap > 0)
    ? Math.min(allBatches.length, Math.floor(cap))
    : allBatches.length;

  const accepted = [];
  const review = [];
  const dropped = [];
  const failures = [];
  const succeededKeys = [];
  let executedBatches = 0;
  const meter = provider.meter?.run, initialCalls = meter?.calls ?? 0;
  const sent = () => meter ? meter.calls - initialCalls : executedBatches;
  let stopped = false;

  for (let bi = 0; bi < limit; bi++) {
    if (shouldStop?.() || (canSend && !canSend())) {
      stopped = true;
      break;
    }
    const batch = allBatches[bi];
    executedBatches++;
    let vetted;
    try {
      const prompt = buildBatchPrompt(batch);
      const res = await provider.complete({ prompt, maxTokens, purpose:'worldbook-fill', signal });
      if (shouldStop?.()) { stopped = true; break; }
      const parsed = parseBatchResult(res.text);
      const indexes = new Set(parsed.items.map(x => x.i));
      // The dictionary protocol requires one decision per entry. Empty or
      // partial lists must not mark a whole book as already scanned.
      if (res.ok === false || res.incomplete || res.truncated ||
          (res.finishReason && !/^(stop|end_turn|stop_sequence|completed|complete|eos|eos_token|end)$/i.test(res.finishReason)) ||
          parsed.error || parsed.items.length !== batch.length ||
          parsed.items.some(x => !/^\d+$/.test(String(x.raw.i)) || !KINDS.includes(x.raw.kind)) ||
          !batch.every((_, i) => indexes.has(i))) {
        failures.push({ batch:bi, error:'补漏回复缺项或格式无效' });
        continue;
      }
      vetted = vetBatch(parsed.items, batch);
    } catch {
      if (shouldStop?.()) { stopped = true; break; }
      failures.push({ batch:bi, error:'补漏请求或解析失败' });
      if (meter?.stopped) { stopped = true; break; }
      continue;
    }

    const batchKeys = batch.map(fillCacheKey);
    const info = { index:bi, total:limit, accepted:vetted.accepted.length, callsUsed:sent() };
    try {
      const written = await onBatch?.({ ...info, batchAccepted:vetted.accepted, batchSucceededKeys:batchKeys });
      if (written === false) throw Error('rejected');
    } catch {
      failures.push({ batch:bi, error:'字典或缓存拒绝写入' });
      stopped = true;
      break;
    }
    accepted.push(...vetted.accepted);
    review.push(...vetted.review);
    dropped.push(...vetted.dropped);
    succeededKeys.push(...batchKeys);
    try { await onProgress?.(Object.freeze(info)); } catch { /* display only */ }
  }

  const remainingEntries = pending.length - succeededKeys.length;
  const callsUsed = sent();

  return {
    totalBatches: executedBatches,
    totalPlannedBatches: allBatches.length,
    remainingEntries,
    callsUsed,
    stopped,
    skippedCached: entries.length - pending.length,
    accepted,
    review,
    dropped,
    failures,
    succeededKeys,
  };
}

/**
 * 新规则专用（v0.9.9）：把 LLM 识别出的漏网人物写入随身字典补充表（s.wbDictCustom[bookName]），
 * 绝不向 state.actors 灌入未出场僵尸角色；后续正文提到或后台推进时 0 调用自动查卡/激活。
 */
export function applyFillToDictionary(existingList = [], accepted = [], rawEntries = []) {
  const list = Array.isArray(existingList) ? existingList.map(x => ({ ...x, ...(Array.isArray(x?.aliases) ? { aliases:[...x.aliases] } : {}) })) : [];
  const byName = new Map(list.map(x => [String(x?.name || '').trim().toLowerCase(), x]).filter(([k]) => k));
  const rawByUid = new Map();
  const rawByTitle = new Map();
  for (const e of rawEntries || []) {
    if (e?.uid !== undefined && e?.uid !== null) rawByUid.set(e.uid, e);
    const t = normalizeEntityName(titleOfEntry(e));
    if (t) rawByTitle.set(t, e);
  }

  let added = 0;
  let skipped = 0;
  for (const rec of accepted || []) {
    if (!rec || rec.kind !== 'actor') { skipped++; continue; }
    const name = normalizeEntityName(rec.name || '');
    if (!name || isPseudoActorName(name) || isOrgOrPlaceTitle(name)) { skipped++; continue; }

    const src = (rec.uid !== null && rec.uid !== undefined ? rawByUid.get(rec.uid) : null)
      || rawByTitle.get(rec.oldTitle || '')
      || null;
    if (src && isNonEntityWorldbookEntry(src, titleOfEntry(src))) { skipped++; continue; }
    if (!src && rec.oldTitle && isNonEntityWorldbookEntry({ comment: rec.oldTitle, content: rec.profile || rec.evidence || name }, rec.oldTitle)) {
      skipped++;
      continue;
    }

    const key = name.toLowerCase();
    const rawKeys = src ? rawKeysFromEntry(src).map(k => normalizeEntityName(k)).filter(k => k && k !== name) : [];
    const aliases = [...new Set([...(rec.aliases || []), ...rawKeys])].filter(a => a && a !== name).slice(0, 6);
    const profileSnippet = (rec.profile && rec.profile.trim())
      || (src ? buildProfileSnippetFromContent(src.content, 180) : '')
      || '';

    const prev = byName.get(key);
    if (prev) {
      for (const al of aliases) {
        if (!Array.isArray(prev.aliases)) prev.aliases = [];
        if (!prev.aliases.includes(al) && prev.aliases.length < 6) prev.aliases.push(al);
      }
      if (!prev.profileSnippet && profileSnippet) prev.profileSnippet = profileSnippet;
      if (!prev.faction && rec.faction) prev.faction = rec.faction;
      skipped++;
      continue;
    }

    const entry = {
      name,
      aliases,
      profileSnippet,
      faction: rec.faction || '',
      region: rec.parent || '',
    };
    list.push(entry);
    byName.set(key, entry);
    added++;
  }

  return { list, added, skipped };
}

/** 合并补漏结果进 state（原地；旧版兼容） */
export function applyFill(state, accepted = []) {
  const result = { actors: 0, places: 0, others: 0, skipped: 0 };
  if (!state) return result;
  if (!state.entityKinds) state.entityKinds = {};
  if (!state.roster) state.roster = {};

  for (const rec of accepted) {
    const name = rec.name;
    if (!name) { result.skipped++; continue; }
    if (rec.kind === 'actor') {
      if (state.actors.some(a => a.name === name)) { result.skipped++; continue; }
      state.actors.push({
        id: `e_${name.replace(/\s+/g, '_')}`, name, aliases: [], place: null, goal: null,
        schedule: [], abilities: [], alive: true, lastSeenFloor: null, fromLlm: true,
      });
      result.actors++;
      continue;
    }
    if (rec.kind === 'place') {
      if (state.places.some(p => p.name === name)) { result.skipped++; continue; }
      state.places.push({ id: `p_${name.replace(/\s+/g, '_')}`, name, links: [], region: rec.parent || null, fromLlm: true });
      result.places++;
      continue;
    }
    const id = `x_${name.replace(/\s+/g, '_')}`;
    if (state.roster[id]) { result.skipped++; continue; }
    state.roster[id] = { name, kind: rec.kind, aliases: [], fromLlm: true };
    state.entityKinds[id] = rec.kind;
    result.others++;
  }
  return result;
}
