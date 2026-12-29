// Pure domain logic for D2 per-operation trace whitelisting, status derivation,
// and package-local anonymous numbering.
// Strict layering: imports ONLY ../contracts/diag-trace.mjs.

import {
  DIAG_TRACE_SCHEMA,
  OP_KINDS,
  OUTCOME_STATES,
  TRACE_REASONS,
  STAGE_KINDS,
  REQUEST_STATES,
  REQUEST_PURPOSES,
  OOC_MODES,
  UNIT_KINDS,
  PERSPECTIVE_KINDS,
  ENTRY_MODES,
  PERSISTENCE_STATES,
  MEMORY_STOP_STATES,
} from '../contracts/diag-trace.mjs';

const OP_KIND_SET = new Set(OP_KINDS);
const OUTCOME_SET = new Set(OUTCOME_STATES);
const REASON_SET = new Set(TRACE_REASONS);
const STAGE_KIND_SET = new Set(STAGE_KINDS);
const REQ_STATE_SET = new Set(REQUEST_STATES);
const REQ_PURPOSE_SET = new Set(REQUEST_PURPOSES);
const OOC_SET = new Set(OOC_MODES);
const UNIT_SET = new Set(UNIT_KINDS);
const PERSP_SET = new Set(PERSPECTIVE_KINDS);
const ENTRY_MODE_SET = new Set(ENTRY_MODES);
const PERSIST_SET = new Set(PERSISTENCE_STATES);
const MEM_STOP_SET = new Set(MEMORY_STOP_STATES);

const UNRESOLVED_REQ_STATES = new Set(['reserved', 'sent', 'pending']);

export const safeNonNegInt = x => (Number.isSafeInteger(x) && x >= 0 ? x : null);
export const safeBool = x => (typeof x === 'boolean' ? x : null);
export const safeEnum = (x, allowedSet, fallback = 'unknown') =>
  (typeof x === 'string' && allowedSet.has(x) ? x : fallback);

export function normalizeOpKind(raw) {
  return safeEnum(raw, OP_KIND_SET, 'unknown');
}

export function normalizeOutcome(raw, fallback = 'unknown') {
  return safeEnum(raw, OUTCOME_SET, fallback);
}

export function normalizeReason(raw, fallback = 'unknown') {
  return safeEnum(raw, REASON_SET, fallback);
}

export function normalizeRequestState(raw, fallback = 'unknown') {
  return safeEnum(raw, REQ_STATE_SET, fallback);
}

export function normalizeRequestPurpose(raw) {
  if (typeof raw !== 'string') return 'other';
  const head = raw.split(':')[0];
  return REQ_PURPOSE_SET.has(head) ? head : 'other';
}

export function normalizeConfigSnapshot(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    interceptorEnabled: safeBool(src.interceptorEnabled),
    apply: safeBool(src.apply),
    autoGraph: safeBool(src.autoGraph),
    simEnabled: safeBool(src.simEnabled),
    oocMode: safeEnum(src.oocMode, OOC_SET, 'unknown'),
  };
}

export function normalizeStageRecord(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const rec = {
    kind: safeEnum(src.kind, STAGE_KIND_SET, 'unknown'),
    status: safeEnum(src.status, OUTCOME_SET, 'unknown'),
    reason: safeEnum(src.reason, REASON_SET, 'none'),
    count: safeNonNegInt(src.count),
    proposed: safeNonNegInt(src.proposed),
    applied: safeNonNegInt(src.applied),
    finalized: src.finalized === true,
  };
  if (src.unit != null) rec.unit = safeEnum(src.unit, UNIT_SET, 'unknown');
  if (src.mode != null) rec.mode = safeEnum(src.mode, ENTRY_MODE_SET, 'unknown');
  if (src.perspectiveKind != null) rec.perspectiveKind = safeEnum(src.perspectiveKind, PERSP_SET, 'unknown');
  if (src.audience != null) rec.audience = safeNonNegInt(src.audience);
  if (src.blocks != null) rec.blocks = safeNonNegInt(src.blocks);
  if (src.common != null) rec.common = safeNonNegInt(src.common);
  if (src.unmatched != null) rec.unmatched = safeNonNegInt(src.unmatched);
  if (src.restricted != null) rec.restricted = safeNonNegInt(src.restricted);
  if (typeof src.duplicate === 'boolean') rec.duplicate = src.duplicate;
  if (src.memoryStop != null) rec.memoryStop = safeEnum(src.memoryStop, MEM_STOP_SET, 'unconfirmed');
  if (src.persistence != null) rec.persistence = safeEnum(src.persistence, PERSIST_SET, 'unknown');
  return rec;
}

export function normalizeRequestRecord(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const state = safeEnum(src.state, REQ_STATE_SET, 'reserved');
  const defaultSent = state === 'sent' || state === 'completed' || state === 'failed' || state === 'stale' || state === 'pending';
  return {
    purpose: normalizeRequestPurpose(src.purpose),
    state,
    reason: safeEnum(src.reason, REASON_SET, 'none'),
    sent: typeof src.sent === 'boolean' ? src.sent : defaultSent,
    settled: src.settled === true,
  };
}

export function countPendingRequests(attempt) {
  const reqs = Array.isArray(attempt?.requests) ? attempt.requests : [];
  let count = 0;
  for (let i = 0; i < reqs.length; i++) {
    if (reqs[i] && UNRESOLVED_REQ_STATES.has(reqs[i].state)) count++;
  }
  return count;
}

export function deriveAttemptStatus(attempt) {
  if (!attempt || typeof attempt !== 'object') {
    return { status: 'unknown', reason: 'unknown' };
  }
  if (attempt.stale === true) {
    return {
      status: 'stale',
      reason: normalizeReason(attempt.staleReason, 'chat_switched'),
    };
  }
  const pendingReqs = countPendingRequests(attempt);
  if (attempt.storyFinished === true && pendingReqs > 0) {
    return {
      status: 'pending',
      reason: attempt.stopRequested ? 'stop_requested' : 'none',
    };
  }
  if (attempt.storyFinished !== true && attempt.terminal !== true) {
    return { status: 'active', reason: 'none' };
  }
  if (attempt.stopRequested === true) {
    return {
      status: attempt.storyOutcome === 'failed' ? 'failed' : 'skipped',
      reason: 'stop_requested',
    };
  }

  const stages = Array.isArray(attempt.stages) ? attempt.stages : [];
  let sawSuccess = false;
  let sawFailure = false;
  let failReason = null;
  let sawReadonly = false;
  for (let i = 0; i < stages.length; i++) {
    const st = stages[i];
    if (!st) continue;
    if (st.status === 'completed' || st.status === 'partial') sawSuccess = true;
    else if (st.status === 'readonly') sawReadonly = true;
    else if (st.status === 'failed') {
      sawFailure = true;
      if (!failReason && st.reason && st.reason !== 'none') failReason = st.reason;
    }
  }

  if (attempt.storyOutcome === 'failed' || (sawFailure && !sawSuccess)) {
    return {
      status: 'failed',
      reason: normalizeReason(attempt.storyReason !== 'none' ? attempt.storyReason : (failReason || 'unknown')),
    };
  }
  if (sawSuccess && sawFailure) {
    return {
      status: 'partial',
      reason: normalizeReason(failReason || 'unknown'),
    };
  }
  if (attempt.storyOutcome === 'partial') {
    return { status: 'partial', reason: normalizeReason(attempt.storyReason, 'none') };
  }
  if (attempt.storyOutcome === 'skipped') {
    return { status: 'skipped', reason: normalizeReason(attempt.storyReason, 'none') };
  }
  if (attempt.storyOutcome === 'readonly' || (sawReadonly && !sawSuccess && attempt.storyOutcome === 'completed')) {
    return { status: 'readonly', reason: normalizeReason(attempt.storyReason, 'none') };
  }
  if (attempt.storyOutcome === 'completed') {
    return { status: 'completed', reason: normalizeReason(attempt.storyReason, 'none') };
  }
  return {
    status: normalizeOutcome(attempt.storyOutcome, 'unknown'),
    reason: normalizeReason(attempt.storyReason, 'none'),
  };
}

export function deriveOperationStatus(op) {
  const attempts = Array.isArray(op?.attempts) ? op.attempts : [];
  if (!attempts.length) return { status: 'unknown', reason: 'unknown' };
  let sawPending = null;
  for (let i = 0; i < attempts.length; i++) {
    const derived = deriveAttemptStatus(attempts[i]);
    if (derived.status === 'active') return derived;
    if (derived.status === 'pending' && !sawPending) sawPending = derived;
  }
  if (sawPending) return sawPending;
  return deriveAttemptStatus(attempts[attempts.length - 1]);
}

function deepFreeze(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return value;
  seen.add(value);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) deepFreeze(value[i], seen);
  } else {
    for (const k of Object.keys(value)) deepFreeze(value[k], seen);
  }
  return Object.freeze(value);
}

export function projectPublicTrace(internalSnapshot) {
  const src = internalSnapshot && typeof internalSnapshot === 'object' ? internalSnapshot : {};
  const rawOps = Array.isArray(src.operations) ? src.operations : [];
  const rawUnlinked = Array.isArray(src.unlinked) ? src.unlinked : [];

  const operations = rawOps.map((op, opIdx) => {
    const opStatus = deriveOperationStatus(op);
    const attempts = (Array.isArray(op.attempts) ? op.attempts : []).map((att, attIdx) => {
      const attStatus = deriveAttemptStatus(att);
      const pendingRequestCount = countPendingRequests(att);
      const stages = (Array.isArray(att.stages) ? att.stages : []).map(st => {
        const out = {
          kind: safeEnum(st.kind, STAGE_KIND_SET, 'unknown'),
          status: safeEnum(st.status, OUTCOME_SET, 'unknown'),
          reason: safeEnum(st.reason, REASON_SET, 'none'),
          count: safeNonNegInt(st.count),
          proposed: safeNonNegInt(st.proposed),
          applied: safeNonNegInt(st.applied),
          finalized: st.finalized === true,
        };
        if (st.unit != null) out.unit = safeEnum(st.unit, UNIT_SET, 'unknown');
        if (st.mode != null) out.mode = safeEnum(st.mode, ENTRY_MODE_SET, 'unknown');
        if (st.perspectiveKind != null) out.perspectiveKind = safeEnum(st.perspectiveKind, PERSP_SET, 'unknown');
        if (st.audience !== undefined) out.audience = safeNonNegInt(st.audience);
        if (st.blocks !== undefined) out.blocks = safeNonNegInt(st.blocks);
        if (st.common !== undefined) out.common = safeNonNegInt(st.common);
        if (st.unmatched !== undefined) out.unmatched = safeNonNegInt(st.unmatched);
        if (st.restricted !== undefined) out.restricted = safeNonNegInt(st.restricted);
        if (typeof st.duplicate === 'boolean') out.duplicate = st.duplicate;
        if (st.memoryStop != null) out.memoryStop = safeEnum(st.memoryStop, MEM_STOP_SET, 'unconfirmed');
        if (st.persistence != null) out.persistence = safeEnum(st.persistence, PERSIST_SET, 'unknown');
        return out;
      });
      const requests = (Array.isArray(att.requests) ? att.requests : []).map((req, reqIdx) => ({
        request: reqIdx + 1,
        purpose: normalizeRequestPurpose(req.purpose),
        state: safeEnum(req.state, REQ_STATE_SET, 'unknown'),
        reason: safeEnum(req.reason, REASON_SET, 'none'),
        sent: req.sent === true,
        settled: req.settled === true,
      }));
      return {
        attempt: attIdx + 1,
        kind: normalizeOpKind(att.kind),
        status: attStatus.status,
        reason: attStatus.reason,
        storyFinished: att.storyFinished === true,
        stopRequested: att.stopRequested === true,
        pendingRequestCount,
        stages,
        requests,
      };
    });

    return {
      operation: opIdx + 1,
      ...(op.historical === true ? { historical: true } : {}),
      kind: normalizeOpKind(op.kind),
      status: opStatus.status,
      reason: opStatus.reason,
      floorHint: safeNonNegInt(op.floorHint),
      isolated: op.isolated === true,
      config: normalizeConfigSnapshot(op.config),
      attempts,
    };
  });

  const unlinked = rawUnlinked.map(item => ({
    kind: safeEnum(item?.kind, STAGE_KIND_SET, 'unknown'),
    reason: normalizeReason(item?.reason, 'unlinked'),
  }));

  return deepFreeze({
    schema: DIAG_TRACE_SCHEMA,
    truncated: src.truncated === true,
    evictedCount: safeNonNegInt(src.evictedCount) ?? 0,
    droppedActiveCount: safeNonNegInt(src.droppedActiveCount) ?? 0,
    unlinkedCount: safeNonNegInt(src.unlinkedCount) ?? unlinked.length,
    unlinked,
    operations,
  });
}
