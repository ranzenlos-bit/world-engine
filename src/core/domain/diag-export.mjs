// Pure whitelist projection and same-source formatters for D1 diagnostic export.
// Strict layering: imports ONLY ../contracts/diag-export.mjs.
// Never copies/spreads external objects, never invokes getters or toJSON,
// never forwards names, narrative text, secrets, URLs, model identifiers, or raw errors.

import {
  DIAG_EXPORT_SCHEMA,
  INSTALL_FORMS,
  INTERCEPTOR_REASONS,
  BLOCK_REASON_CODES,
  BLOCK_STAGES,
  PERSPECTIVE_KINDS,
  OOC_MODES,
  SIM_DEPTHS,
  PERSPECTIVE_MODES,
  PROVIDER_MODES,
  BRIDGE_MODES,
  GRAPH_REASONS,
  GRAPH_HOLDS,
  ADVANCE_KINDS,
  ADVANCE_REASONS, ADVANCE_DETAILS, CAST_NOTES,
  LOG_LEVELS,
  LOG_SOURCES,
  LOG_TAGS,
  LOG_EVENT_CODES,
  SAFE_UNKNOWN_SCOPE,
  MAX_BLOCKS,
  MAX_LOG_ENTRIES,
  MAX_RAW_ARRAY_SCAN,
  MAX_VERSION_LEN,
} from '../contracts/diag-export.mjs';

const INSTALL_SET = new Set(INSTALL_FORMS);
const OOC_SET = new Set(OOC_MODES);
const DEPTH_SET = new Set(SIM_DEPTHS);
const PERSP_MODE_SET = new Set(PERSPECTIVE_MODES);
const PERSP_KIND_SET = new Set(PERSPECTIVE_KINDS);
const PROVIDER_MODE_SET = new Set(PROVIDER_MODES);
const BRIDGE_MODE_SET = new Set(BRIDGE_MODES);
const LOG_LEVEL_SET = new Set(LOG_LEVELS);
const LOG_SOURCE_SET = new Set(LOG_SOURCES);
const LOG_TAG_SET = new Set(LOG_TAGS);
const LOG_EVENT_SET = new Set(LOG_EVENT_CODES);
const BLOCK_REASON_SET = new Set(BLOCK_REASON_CODES);
const BLOCK_STAGE_SET = new Set(BLOCK_STAGES);
const INTERCEPTOR_REASON_SET = new Set(INTERCEPTOR_REASONS);
const GRAPH_REASON_SET = new Set(GRAPH_REASONS);
const ADVANCE_KIND_SET = new Set(ADVANCE_KINDS);
const ADVANCE_REASON_SET = new Set(ADVANCE_REASONS);

const VERSION_RE = /^v?\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?$/;
const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

const isPlainReadableObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);

function safeOwn(obj, key, health) {
  if (!isPlainReadableObject(obj) && !Array.isArray(obj)) return undefined;
  try {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (!desc) return undefined;
    if (typeof desc.get === 'function' || typeof desc.set === 'function') {
      if (health) health.projectionErrors++;
      return undefined;
    }
    return desc.value;
  } catch {
    if (health) health.projectionErrors++;
    return undefined;
  }
}

function safeArraySnapshot(arr, health, maxScan = MAX_RAW_ARRAY_SCAN) {
  if (!Array.isArray(arr)) return { items: [], overflow: 0, total: null };
  let rawLen;
  try {
    const lenDesc = Object.getOwnPropertyDescriptor(arr, 'length');
    rawLen = lenDesc && typeof lenDesc.value === 'number' ? lenDesc.value : null;
  } catch {
    if (health) health.projectionErrors++;
    return { items: [], overflow: 0, total: null };
  }
  if (!Number.isSafeInteger(rawLen) || rawLen < 0) return { items: [], overflow: 0, total: null };
  const limit = Math.min(rawLen, maxScan);
  const items = [];
  for (let i = 0; i < limit; i++) {
    items.push(safeOwn(arr, String(i), health));
  }
  const overflow = Math.max(0, rawLen - limit);
  if (overflow > 0 && health) {
    health.truncated = true;
    health.droppedCount += overflow;
  }
  return { items, overflow, total: rawLen };
}

function safeCount(x) {
  return Number.isSafeInteger(x) && x >= 0 ? x : null;
}

function safeBool(x) {
  return typeof x === 'boolean' ? x : null;
}

function safeEnum(x, allowed, fallback = 'unknown') {
  return typeof x === 'string' && allowed.has(x) ? x : fallback;
}

function safeString(x, maxLen = 256) {
  if (typeof x !== 'string') return '';
  return x.length > maxLen ? x.slice(0, maxLen) : x;
}

function safeVersion(x) {
  if (typeof x !== 'string' || x.length === 0 || x.length > MAX_VERSION_LEN) return 'unknown';
  return VERSION_RE.test(x) ? x : 'unknown';
}

function safeIsoTime(x) {
  if (typeof x !== 'string') return null;
  return ISO_UTC_RE.test(x) ? x : null;
}

function deepFreeze(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return value;
  seen.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) deepFreeze(value[i], seen);
  } else {
    for (const key of Object.keys(value)) deepFreeze(value[key], seen);
  }
  return Object.freeze(value);
}

function classifyInterceptorReason(rawSkipped, rawMemoryStop) {
  if (rawMemoryStop === 'aborted') return 'memory_aborted';
  if (typeof rawSkipped !== 'string' || !rawSkipped.trim()) return 'none';
  const s = safeString(rawSkipped, 200);
  if (INTERCEPTOR_REASON_SET.has(s)) return s;
  if (/场外|讨论|休眠|ooc|闲聊|回顾|设定挖掘/i.test(s)) return 'ooc_discussion';
  if (/未载入图谱|没有图谱|无图谱/.test(s)) return 'no_graph';
  if (/未识别出可用视角|没有可用视角|视角/.test(s)) return 'no_perspective';
  if (/异常|失败|错误|error/i.test(s)) return 'interceptor_error';
  return 'unknown';
}

function classifyBlockReason(raw) {
  if (typeof raw !== 'string') return 'unknown';
  const s = safeString(raw, 80);
  if (s === 'floor:not-present') return 'floor_not_present';
  if (s === 'memory:ambiguous') return 'memory_ambiguous';
  if (s === 'memory:overlap') return 'memory_overlap';
  if (s === 'memory:stale') return 'memory_stale';
  if (s.startsWith('tag:')) return 'custom_tag';
  if (BLOCK_REASON_SET.has(s)) return s;
  return 'unknown';
}

function classifyBlockStage(raw) {
  if (typeof raw !== 'string') return 'unknown';
  const s = raw === 'prompt-ready' ? 'prompt_ready' : raw;
  return BLOCK_STAGE_SET.has(s) ? s : 'unknown';
}

function classifyPerspectiveKind(raw) {
  if (typeof raw !== 'string') return 'unknown';
  if (PERSP_KIND_SET.has(raw)) return raw;
  if (/^(group|multi|ensemble)$/i.test(raw)) return 'multi';
  if (/^(char|speaker|user|single|solo)$/i.test(raw)) return 'single';
  if (/^none$/i.test(raw)) return 'none';
  return 'unknown';
}

export function classifyGraphReason(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return 'unknown';
  const s = safeString(raw, 120);
  if (GRAPH_REASON_SET.has(s)) return s;
  for(const [code,label] of Object.entries(GRAPH_HOLDS))if(s===label)return code;
  if (/选稿|依据不一致|撤销|保留旧/.test(s)) return 'held_revision';
  if (/JSON/i.test(s)) return 'json_error';
  if (/无建图|没有建图|未含建图|没有 <ep_delta>|no.?delta|未带建图块|未核实本轮的请求参数|本轮请求参数未找到完整建图规则/i.test(s)) return 'no_delta';
  if (/场外|讨论|休眠|ooc/i.test(s)) return 'ooc_skipped';
  if (/失败|异常|错误|fail|error/i.test(s)) return 'failed';
  return 'unknown';
}

function classifyAdvanceKind(raw) {
  if (typeof raw !== 'string') return 'unknown';
  if (ADVANCE_KIND_SET.has(raw)) return raw;
  if (raw === 'interval') return 'automatic';
  return 'unknown';
}

// Both the per-operation trace and the safe export classify only the result.
// The trailer describes meter settings, including "输出上限 4096" and "结束 stop".
export function classifyAdvanceReason(raw) {
  if (typeof raw !== 'string') return 'unknown';
  const s = safeString(raw, 256).split(/\s*·\s*实发\s*\d+\s*次/, 1)[0].trim();
  if (ADVANCE_REASON_SET.has(s)) return s;
  for(const [code,label] of Object.entries(CAST_NOTES))if(s.includes(label))return code;
  if (/未到周期|周期未到|not.?due/i.test(s)) return 'not_due';
  if (/已停止|用户取消|请求取消|已取消|中止|\b(?:abort(?:ed)?|cancel(?:led|ed)?)\b|^stop$/i.test(s)) return 'stopped';
  if (/只有思考内容|只返回了思考/.test(s)) return 'reasoning_only';
  if (/没有收到可用正文|没有可用正文/.test(s)) return 'empty_reply';
  if (/达到输出上限|输出长度耗尽/.test(s)) return 'output_capped';
  if (/输入或输出上限不足/.test(s)) return 'budget_limit';
  if (/输出上限(?:无效|不足)/.test(s)) return 'output_low';
  if (/HTTP 429\b/i.test(s)) return 'http_rate_limit';
  if (/请求超时|timeout/i.test(s)) return 'request_timeout';
  if (/连接或处理异常|网络连接失败/.test(s)) return 'transport_failed';
  if (/流式响应中断|事件损坏/.test(s)) return 'response_stream';
  if (/JSON 无效|多个对象/.test(s)) return 'response_json';
  if (/回复字段缺失|类型错误/.test(s)) return 'response_fields';
  if (/导演未选出/.test(s)) return 'cast_empty';
  if (/选角未匹配/.test(s)) return 'cast_unmatched';
  if (/保护规则|未通过角色或存档规则/.test(s)) return 'cast_protected';
  if (/额度|预算|用完|计费|价格|未配置|(?:请求|每日|金额|用量)上限|budget|spending limit/i.test(s)) return 'budget_limit';
  if (/没有可用|无候选|不在场候选|no.?candidate/i.test(s)) return 'no_candidates';
  if (/无法确认写入|未写入|拒绝|reject/i.test(s)) return 'rejected';
  if (/失败|异常|错误|超时|fail|error/i.test(s)) return 'failed';
  return 'unknown';
}

function classifyLogTag(raw) {
  if (typeof raw !== 'string') return 'unknown';
  return LOG_TAG_SET.has(raw) ? raw : 'unknown';
}

function classifyLogEvent(tag, rawMessage) {
  if (typeof rawMessage !== 'string') return 'unconvertible';
  const msg = safeString(rawMessage, 200);
  if (LOG_EVENT_SET.has(msg)) return msg;
  if (tag === 'interceptor' && msg.includes('透明放行')) return 'aux_passthrough';
  if (tag === 'simulate' && (msg.includes('注入失败') || msg.includes('发送前注入失败'))) return 'inject_failed';
  if (tag === 'simulate' && msg.includes('自动推进中断')) return 'advance_aborted';
  if (tag === 'simulate' && msg.includes('未能保存')) return 'advance_rejected';
  if (tag === 'simulate' && msg.includes('部分完成')) return 'advance_partial';
  if (tag === 'simulate' && msg.includes('推进失败')) return 'advance_failed';
  if (tag === 'simulate' && /accepted|skipped|completed/.test(msg)) return 'advance_ok';
  if (tag === 'worldbook' && msg.includes('按需激活')) return 'worldbook_activate';
  if (tag === 'bridge' && msg.includes('自动同步哈罗快照')) return 'haro_sync';
  return 'unconvertible';
}

function projectConfig(rawConfig, chatLength, health) {
  return {
    interceptorEnabled: safeBool(safeOwn(rawConfig, 'interceptorEnabled', health)),
    apply: safeBool(safeOwn(rawConfig, 'apply', health)),
    autoGraph: safeBool(safeOwn(rawConfig, 'autoGraph', health)),
    simEnabled: safeBool(safeOwn(rawConfig, 'simEnabled', health)),
    oocMode: safeEnum(safeOwn(rawConfig, 'oocMode', health), OOC_SET),
    simDepth: safeEnum(safeOwn(rawConfig, 'simDepth', health), DEPTH_SET),
    simEveryTurns: safeCount(safeOwn(rawConfig, 'simEveryTurns', health)),
    perspectiveMode: safeEnum(safeOwn(rawConfig, 'perspectiveMode', health), PERSP_MODE_SET),
    providerMode: safeEnum(safeOwn(rawConfig, 'providerMode', health), PROVIDER_MODE_SET),
    bridgeMode: safeEnum(safeOwn(rawConfig, 'bridgeMode', health), BRIDGE_MODE_SET),
    chatLength: safeCount(chatLength),
  };
}

function projectStateSummary(rawState, health) {
  if (!isPlainReadableObject(rawState)) return null;
  const actors = safeOwn(rawState, 'actors', health);
  const places = safeOwn(rawState, 'places', health);
  const facts = safeOwn(rawState, 'facts', health);
  const grants = safeOwn(rawState, 'grants', health);
  const arcs = safeOwn(rawState, 'arcs', health);
  const publicRipples = safeOwn(rawState, 'publicRipples', health);

  const factsSnap = Array.isArray(facts) ? safeArraySnapshot(facts, health) : null;
  let simFacts = factsSnap ? 0 : null;
  let secretFacts = factsSnap ? 0 : null;
  if (factsSnap) {
    for (const f of factsSnap.items) {
      if (!isPlainReadableObject(f)) continue;
      if (safeOwn(f, 'origin', health) === 'sim') simFacts++;
      if (safeOwn(f, 'isSecret', health) === true) secretFacts++;
    }
  }

  return {
    actors: safeCount(Array.isArray(actors) ? safeOwn(actors, 'length', health) : null),
    places: safeCount(Array.isArray(places) ? safeOwn(places, 'length', health) : null),
    facts: safeCount(Array.isArray(facts) ? safeOwn(facts, 'length', health) : null),
    simFacts,
    secretFacts,
    grants: safeCount(Array.isArray(grants) ? safeOwn(grants, 'length', health) : null),
    arcs: safeCount(Array.isArray(arcs) ? safeOwn(arcs, 'length', health) : null),
    publicRipples: safeCount(Array.isArray(publicRipples) ? safeOwn(publicRipples, 'length', health) : null),
  };
}

function projectInterceptor(rawReport, health) {
  if (!isPlainReadableObject(rawReport)) {
    return {
      status: 'unavailable',
      reason: 'not_run',
      perspectiveKind: 'unknown',
      audienceCount: null,
      candidateCount: null,
      proposedCount: null,
      appliedCount: null,
      changed: null,
      applied: null,
      graphRule: null,
      haroCoop: null,
      memoryStop: null,
      blocks: [],
    };
  }

  const rawSkipped = safeOwn(rawReport, 'skipped', health);
  const rawMemoryStop = safeOwn(rawReport, 'memoryStop', health);
  const memoryStop = rawMemoryStop === 'aborted' ? 'aborted' : (rawMemoryStop == null ? null : 'unknown');
  const reason = classifyInterceptorReason(rawSkipped, memoryStop);

  const rawPersp = safeOwn(rawReport, 'perspective', health);
  const perspectiveKind = classifyPerspectiveKind(rawPersp);

  const rawActorId = safeOwn(rawReport, 'actorId', health);
  let audienceCount = safeCount(safeOwn(rawReport, 'audienceCount', health));
  if (audienceCount === null && typeof rawActorId === 'string' && rawActorId.trim()) {
    const ids = rawActorId.split(',').map(s => s.trim()).filter(Boolean);
    audienceCount = ids.length > 0 ? ids.length : null;
  }

  const candidateCount = safeCount(safeOwn(rawReport, 'candidateCount', health));
  const changed = safeBool(safeOwn(rawReport, 'changed', health));
  const applied = safeBool(safeOwn(rawReport, 'applied', health));
  const graphRule = safeBool(safeOwn(rawReport, 'graphRule', health));
  const haroCoop = safeBool(safeOwn(rawReport, 'haroCoop', health));

  const rawBlocks = safeOwn(rawReport, 'blocks', health);
  const blockSnap = Array.isArray(rawBlocks) ? safeArraySnapshot(rawBlocks, health, MAX_BLOCKS) : { items: [] };
  const blocks = [];
  let sumMasked = 0;
  let sawMaskedCount = false;
  let changedBlockCount = 0;

  for (const b of blockSnap.items) {
    if (!isPlainReadableObject(b)) continue;
    const bChanged = safeBool(safeOwn(b, 'changed', health));
    const bMasked = safeCount(safeOwn(b, 'maskedCount', health));
    if (bChanged === true) changedBlockCount++;
    if (bMasked !== null && bMasked > 0) {
      sawMaskedCount = true;
      sumMasked += bMasked;
    }
    const idxVal = safeOwn(b, 'index', health);
    blocks.push({
      index: Number.isSafeInteger(idxVal) && idxVal >= -1 ? idxVal : null,
      reasonCode: classifyBlockReason(safeOwn(b, 'reason', health)),
      stage: classifyBlockStage(safeOwn(b, 'stage', health)),
      maskedCount: bMasked,
      changed: bChanged,
      partialCoverage: safeBool(safeOwn(b, 'partialCoverage', health)),
      uncertain: safeBool(safeOwn(b, 'uncertain', health)),
    });
  }

  let proposedCount = safeCount(safeOwn(rawReport, 'proposedCount', health));
  if (proposedCount === null) {
    if (sawMaskedCount) proposedCount = sumMasked;
    else if (changedBlockCount > 0) proposedCount = changedBlockCount;
    else if (changed === false) proposedCount = 0;
    else proposedCount = null;
  }

  const hasSkipped = typeof rawSkipped === 'string' && rawSkipped.trim().length > 0;
  let status;
  let appliedCount = null;
  if (memoryStop === 'aborted') {
    status = 'error';
    appliedCount = 0;
  } else if (hasSkipped) {
    status = reason === 'interceptor_error' ? 'error' : 'skipped';
    appliedCount = 0;
  } else if (applied === false && (changed === true || (proposedCount !== null && proposedCount > 0))) {
    status = 'readonly';
    appliedCount = 0;
  } else {
    status = 'completed';
    appliedCount = applied === true ? (proposedCount ?? 0) : 0;
  }

  return {
    status,
    reason,
    perspectiveKind,
    audienceCount,
    candidateCount,
    proposedCount,
    appliedCount,
    changed,
    applied,
    graphRule,
    haroCoop,
    memoryStop,
    blocks,
  };
}

function projectGraph(rawGraph, health) {
  if (!isPlainReadableObject(rawGraph)) {
    return {
      status: 'unavailable',
      floor: null,
      factsAdded: null,
      grantsAdded: null,
      actorsAdded: null,
      placesAdded: null,
      movesCount: null,
      reasonCode: 'none',
    };
  }
  const ok = safeBool(safeOwn(rawGraph, 'ok', health));
  const rawReason = safeOwn(rawGraph, 'reason', health);
  const reasonCode = ok === true ? 'none' : classifyGraphReason(rawReason);
  const status = ok === true
    ? 'ok'
    : (reasonCode.startsWith('held_') || reasonCode === 'ooc_skipped' || reasonCode === 'no_delta' ? 'skipped' : 'failed');
  const floor=safeCount(safeOwn(rawGraph,'floor',health));
  const from=safeCount(safeOwn(rawGraph,'recoveredFromFloor',health));
  return {
    status,
    floor,
    ...(ok===true&&from!==null&&floor!==null&&from<=floor?{recoveredFromFloor:from}:{}),
    factsAdded: safeCount(safeOwn(rawGraph, 'facts', health)),
    grantsAdded: safeCount(safeOwn(rawGraph, 'grants', health)),
    actorsAdded: safeCount(safeOwn(rawGraph, 'actors', health)),
    placesAdded: safeCount(safeOwn(rawGraph, 'places', health)),
    movesCount: safeCount(safeOwn(rawGraph, 'moves', health)),
    reasonCode,
  };
}

function projectAdvance(rawResult, rawSkip, health) {
  if (isPlainReadableObject(rawResult)) {
    const ok = safeBool(safeOwn(rawResult, 'ok', health));
    const partial = safeBool(safeOwn(rawResult, 'partial', health));
    const rawKind = safeOwn(rawResult, 'kind', health) ?? safeOwn(rawResult, 'reasons', health);
    const kind = classifyAdvanceKind(rawKind);
    const rawErr = safeOwn(rawResult, 'error', health);
    const code = ok === true ? 'none' : classifyAdvanceReason(rawErr);
    const isStopped = code === 'stopped';
    const status = ok === true
      ? (partial === true ? 'partial' : 'accepted')
      : (isStopped ? 'stopped' : 'failed');
    return {
      status,
      kind,
      floor: safeCount(safeOwn(rawResult, 'floor', health)),
      callsUsed: safeCount(safeOwn(rawResult, 'callsUsed', health)),
      eventsCount: safeCount(safeOwn(rawResult, 'events', health)),
      partial,
      reasonCode: code,
    };
  }
  if (isPlainReadableObject(rawSkip)) {
    const rawKind = safeOwn(rawSkip, 'kind', health);
    const rawReason = safeOwn(rawSkip, 'reason', health);
    return {
      status: 'skipped',
      kind: classifyAdvanceKind(rawKind),
      floor: safeCount(safeOwn(rawSkip, 'floor', health)),
      callsUsed: safeCount(safeOwn(rawSkip, 'callsUsed', health)),
      eventsCount: null,
      partial: null,
      reasonCode: classifyAdvanceReason(rawReason),
    };
  }
  return {
    status: 'unavailable',
    kind: 'unknown',
    floor: null,
    callsUsed: null,
    eventsCount: null,
    partial: null,
    reasonCode: 'none',
  };
}

function projectBudget(rawBudget, health) {
  const tokenDay = safeOwn(rawBudget, 'tokenDay', health);
  const status = safeOwn(rawBudget, 'budgetStatus', health);
  const dayDate = safeOwn(tokenDay, 'date', health);
  const validDay = isPlainReadableObject(tokenDay) && typeof dayDate === 'string' && DATE_KEY_RE.test(dayDate);
  const reserved = isPlainReadableObject(status) ? safeOwn(status, 'reserved', health) : null;
  const blocked = isPlainReadableObject(status) ? safeOwn(status, 'blocked', health) : null;
  let blockedSlotsCount = null;
  if (isPlainReadableObject(blocked)) {
    blockedSlotsCount = 0;
    for (const k of ['0', '1', '2']) {
      if (safeOwn(blocked, k, health) === true) blockedSlotsCount++;
    }
  }
  const rawCostLimit = safeOwn(rawBudget, 'simCostLimit', health);
  const costLimitSet = safeCount(rawCostLimit) !== null ? rawCostLimit > 0 : null;
  return {
    dailyCalls: validDay
      ? safeCount(safeOwn(tokenDay, 'calls', health))
      : safeCount(safeOwn(rawBudget, 'simDailyCount', health)),
    dailyLimit: safeCount(safeOwn(rawBudget, 'simDailyLimit', health)),
    reservedCalls: isPlainReadableObject(reserved) ? safeCount(safeOwn(reserved, 'calls', health)) : null,
    tokenTotal: validDay ? safeCount(safeOwn(tokenDay, 'total', health)) : null,
    unknownUsageCount: validDay ? safeCount(safeOwn(tokenDay, 'unknown', health)) : null,
    unpricedCount: validDay ? safeCount(safeOwn(tokenDay, 'unpriced', health)) : null,
    costLimitSet,
    blockedSlotsCount,
  };
}

function projectLogs(rawLogs, rawSource, health) {
  const source = safeEnum(rawSource, LOG_SOURCE_SET, 'none');
  const byLevel = { debug: 0, info: 0, warn: 0, error: 0 };
  if (!Array.isArray(rawLogs)) {
    return {
      source,
      totalObserved: 0,
      includedCount: 0,
      droppedCount: 0,
      unconvertibleCount: 0,
      byLevel,
      entries: [],
    };
  }
  const snap = safeArraySnapshot(rawLogs, health, MAX_RAW_ARRAY_SCAN);
  const safeEntries = [];
  let unconvertibleCount = 0;
  let extraDropped = 0;

  for (const raw of snap.items) {
    if (!isPlainReadableObject(raw)) {
      unconvertibleCount++;
      continue;
    }
    const rawLevel = safeOwn(raw, 'level', health);
    if (typeof rawLevel !== 'string' || !LOG_LEVEL_SET.has(rawLevel)) {
      unconvertibleCount++;
      continue;
    }
    byLevel[rawLevel]++;
    const tag = classifyLogTag(safeOwn(raw, 'tag', health));
    const eventCode = classifyLogEvent(tag, safeOwn(raw, 'message', health));
    if (eventCode === 'unconvertible') {
      unconvertibleCount++;
      continue;
    }
    safeEntries.push({ level: rawLevel, tag, eventCode });
  }

  let included = safeEntries;
  if (safeEntries.length > MAX_LOG_ENTRIES) {
    extraDropped = safeEntries.length - MAX_LOG_ENTRIES;
    included = safeEntries.slice(-MAX_LOG_ENTRIES);
    health.truncated = true;
    health.droppedCount += extraDropped;
  }

  return {
    source,
    totalObserved: snap.total ?? snap.items.length,
    includedCount: included.length,
    droppedCount: snap.overflow + extraDropped,
    unconvertibleCount,
    byLevel,
    entries: included,
  };
}

export function projectDiagnosticSnapshot(rawInput) {
  const health = {
    truncated: false,
    droppedCount: 0,
    projectionErrors: 0,
    unknownScope: [...SAFE_UNKNOWN_SCOPE],
  };
  const src = isPlainReadableObject(rawInput) ? rawInput : {};
  const snapshot = {
    schema: DIAG_EXPORT_SCHEMA,
    exportedAt: safeIsoTime(safeOwn(src, 'exportedAt', health)),
    pluginVersion: safeVersion(safeOwn(src, 'pluginVersion', health)),
    installForm: safeEnum(safeOwn(src, 'installForm', health), INSTALL_SET),
    config: projectConfig(safeOwn(src, 'config', health), safeOwn(src, 'chatLength', health), health),
    stateSummary: projectStateSummary(safeOwn(src, 'state', health), health),
    interceptor: projectInterceptor(safeOwn(src, 'lastReport', health), health),
    graph: projectGraph(safeOwn(src, 'lastGraph', health), health),
    advance: projectAdvance(safeOwn(src, 'simLastResult', health), safeOwn(src, 'simLastSkip', health), health),
    budget: projectBudget(safeOwn(src, 'budget', health), health),
    logs: projectLogs(safeOwn(src, 'logs', health), safeOwn(src, 'logSource', health), health),
    health,
  };
  return deepFreeze(snapshot);
}

const INTERCEPTOR_REASON_LABELS = {
  ooc_discussion: '场外讨论，本步未执行',
  no_graph: '未载入图谱',
  no_perspective: '未识别出可用视角',
  memory_aborted: '私密记忆位置冲突，已请求取消生成',
  interceptor_error: '检查过程异常',
  not_run: '这次操作没有可用记录',
  unknown: '原因未登记',
};

const GRAPH_REASON_LABELS = {
  ...GRAPH_HOLDS,
  held_revision: '选稿与建图依据不一致，未沿用旧建图块',
  json_error: '建图解析失败',
  no_delta: '未含建图块',
  ooc_skipped: '场外讨论已跳过',
  failed: '建图失败',
  unknown: '原因未登记',
};

const ADVANCE_REASON_LABELS = {
  ...ADVANCE_DETAILS,
  not_due: '未到周期',
  budget_limit: '额度或计费依据不足',
  no_candidates: '无可用离场候选',
  stopped: '已停止',
  rejected: '未确认写入',
  failed: '未完成',
  unknown: '原因未登记',
};

const INSTALL_LABELS = {
  script: '脚本版',
  link_extension: '链接扩展',
  extension: '扩展版',
  unknown: '形态未知',
};

const numOrUnknown = x => (Number.isSafeInteger(x) && x >= 0 ? String(x) : '未知');
const boolLabel = x => (x === true ? '开' : x === false ? '关' : '未知');

export function formatDiagnosticSummary(snapshot, operationSummaryLines = null, { isHistorical = false, selectionEvicted = false } = {}) {
  const s = snapshot;
  const it = s.interceptor;
  let interceptorLine;
  if (it.status === 'unavailable') {
    interceptorLine = '最近拦截：这次操作没有可用记录';
  } else if (it.status === 'skipped') {
    interceptorLine = it.reason === 'ooc_discussion'
      ? '最近拦截：场外讨论，本步未执行'
      : `最近拦截：已跳过（${INTERCEPTOR_REASON_LABELS[it.reason] || '原因未登记'}）`;
  } else if (it.status === 'error') {
    interceptorLine = `最近拦截：检查中断（${INTERCEPTOR_REASON_LABELS[it.reason] || '原因未登记'}）`;
  } else if (it.status === 'readonly') {
    const proposed = it.proposedCount === null ? '未知' : String(it.proposedCount);
    interceptorLine = `最近拦截：只读检查，拟改 ${proposed}，实际改写 0`;
  } else if (it.candidateCount === 0) {
    interceptorLine = '最近拦截：检查完成，候选 0';
  } else if (it.candidateCount === null) {
    interceptorLine = '最近拦截：检查完成，候选数未知';
  } else {
    const proposed = it.proposedCount === null ? '未知' : String(it.proposedCount);
    const applied = it.appliedCount === null ? '未知' : String(it.appliedCount);
    interceptorLine = `最近拦截：检查完成，候选 ${it.candidateCount}，拟改 ${proposed}，实际改写 ${applied}`;
  }

  const g = s.graph;
  let graphLine;
  if (g.status === 'unavailable') graphLine = '最近建图：暂无记录';
  else if (g.status === 'ok') graphLine = `最近建图：#${numOrUnknown(g.floor)} 事实+${numOrUnknown(g.factsAdded)} 认知边+${numOrUnknown(g.grantsAdded)}`;
  else graphLine = `最近建图：#${numOrUnknown(g.floor)} 未建图（${GRAPH_REASON_LABELS[g.reasonCode] || '原因未登记'}）`;
  if(g.status==='ok'&&Number.isSafeInteger(g.recoveredFromFloor)){
    graphLine+=g.recoveredFromFloor===g.floor?' · 本楼已重新建图':
      ` · 已恢复建图，#${g.recoveredFromFloor} 未自动补回`;
  }

  const a = s.advance;
  let advLine;
  if (a.status === 'unavailable') advLine = '最近推进：暂无记录';
  else if (a.status === 'accepted' || a.status === 'partial') {
    advLine = `最近推进：${a.status === 'partial' ? '部分完成' : '已应用'}，事件 ${numOrUnknown(a.eventsCount)}，实发 ${numOrUnknown(a.callsUsed)} 次`;
  } else if (a.status === 'skipped') {
    advLine = `最近推进：已跳过（${ADVANCE_REASON_LABELS[a.reasonCode] || '原因未登记'}），实发 ${numOrUnknown(a.callsUsed)} 次`;
  } else {
    advLine = `最近推进：${a.status === 'stopped' ? '已停止' : '未完成'}（${ADVANCE_REASON_LABELS[a.reasonCode] || '原因未登记'}），实发 ${numOrUnknown(a.callsUsed)} 次`;
  }

  const b = s.budget;
  const budgetLine = `额度账目：今日已发 ${numOrUnknown(b.dailyCalls)} / ${numOrUnknown(b.dailyLimit)} 次，预留 ${numOrUnknown(b.reservedCalls)} 次，Token ${numOrUnknown(b.tokenTotal)}${b.unpricedCount > 0 ? `（未定价 ${b.unpricedCount} 笔）` : ''}`;

  const cfg = s.config;
  const st = s.stateSummary;
  const stateLine = st
    ? `图谱统计：角色 ${numOrUnknown(st.actors)} 地点 ${numOrUnknown(st.places)} 事实 ${numOrUnknown(st.facts)}（后台 ${numOrUnknown(st.simFacts)} / 秘密 ${numOrUnknown(st.secretFacts)}）暗线 ${numOrUnknown(st.arcs)}`
    : '图谱统计：空';

  const lg = s.logs;
  const logLine = `安全日志：来源 ${lg.source}，受控事件 ${lg.includedCount} 条，错误 ${lg.byLevel.error} / 警告 ${lg.byLevel.warn}${lg.unconvertibleCount > 0 ? `，未转换旧条 ${lg.unconvertibleCount} 条` : ''}`;

  const lines = [
    `【世界引擎安全诊断摘要 ${s.pluginVersion}（${INSTALL_LABELS[s.installForm] || '形态未知'}）】`,
    ...(isHistorical ? ['【当前环境状态（以下为导出瞬间环境，与下方所选历史操作分开）】'] : []),
    `楼层：${numOrUnknown(cfg.chatLength)}｜场外模式：${cfg.oocMode}｜推进档位：${cfg.simDepth}`,
    `开关：拦截=${boolLabel(cfg.interceptorEnabled)} 实际改写=${boolLabel(cfg.apply)} 建图=${boolLabel(cfg.autoGraph)} 推进=${boolLabel(cfg.simEnabled)}`,
    stateLine,
    '下面是各功能最近的独立记录，可能来自不同轮次。请以所选操作的步骤为准。',
    interceptorLine,
    graphLine,
    advLine,
    budgetLine,
    logLine,
  ];
  if (selectionEvicted) {
    lines.push('【选中操作已淘汰】此前手动选择的操作已超出队列上限被淘汰，未自动替换为其他操作，请重新选择。');
  } else if (Array.isArray(operationSummaryLines) && operationSummaryLines.length) {
    lines.push(...operationSummaryLines);
  }
  if (s.health.truncated || s.health.droppedCount > 0 || s.health.projectionErrors > 0) {
    lines.push(`诊断健康度：已截断=${s.health.truncated ? '是' : '否'}，省略 ${s.health.droppedCount} 条，投影异常 ${s.health.projectionErrors} 项`);
  }
  lines.push('无法核实：外部检索内部过程、末检之后的改动、正文模型最终采用范围。');
  lines.push('已省略：角色名、玩家名、剧情、人设、秘密事实、暗线、余响、模型名、网址与密钥。');
  return lines.join('\n');
}

export function formatDiagnosticJson(snapshot, selectedOperation = null, traceHealth = null, selectionMeta = null) {
  if (selectionMeta?.evicted) {
    return JSON.stringify({
      ...snapshot,
      selectionStatus: 'evicted',
      selectedOperation: null,
      ...(traceHealth ? { traceHealth } : {}),
    }, null, 2);
  }
  if (!selectedOperation) return JSON.stringify(snapshot, null, 2);
  return JSON.stringify({
    ...snapshot,
    selectionStatus: selectionMeta?.isHistorical ? 'historical' : 'current',
    selectedOperation,
    ...(traceHealth ? { traceHealth } : {}),
  }, null, 2);
}

export function formatSafeLogsJson(snapshot, operationTimeline = null) {
  return JSON.stringify({
    schema: snapshot.schema,
    exportedAt: snapshot.exportedAt,
    pluginVersion: snapshot.pluginVersion,
    installForm: snapshot.installForm,
    ...(operationTimeline ? { operationTimeline } : {}),
    logs: snapshot.logs,
    health: snapshot.health,
  }, null, 2);
}
