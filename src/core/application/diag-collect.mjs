// Fault-isolated D3 seven-stage collector wired on top of D2 traceStore.
// Reads only the contracts and the diagnostic projections.
// Every method catches all errors (T14): diagnostic failure must NEVER block or alter business flow.

import { PERSPECTIVE_KINDS, PERSISTENCE_STATES, ENTRY_MODES } from '../contracts/diag-trace.mjs';
import { safeNonNegInt, safeEnum } from '../domain/diag-trace.mjs';
import { classifyAdvanceReason, classifyGraphReason } from '../domain/diag-export.mjs';

const PERSP_SET = new Set(PERSPECTIVE_KINDS);
const PERSIST_SET = new Set(PERSISTENCE_STATES);
const ENTRY_MODE_SET = new Set(ENTRY_MODES);

const normPersp = raw => {
  if (typeof raw !== 'string') return 'unknown';
  if (PERSP_SET.has(raw)) return raw;
  if (/^(group|multi|ensemble)$/i.test(raw)) return 'multi';
  if (/^(char|speaker|user|single|solo)$/i.test(raw)) return 'single';
  if (/^none$/i.test(raw)) return 'none';
  return 'unknown';
};

const mapGraphReason = raw => {
  if (typeof raw !== 'string' || !raw.trim()) return 'unknown';
  const code=classifyGraphReason(raw);
  if(code.startsWith('held_'))return code;
  if (/场外|讨论|休眠|ooc/i.test(raw)) return 'ooc_discussion';
  if (/停用|关闭|disabled/i.test(raw)) return 'disabled';
  if (/没有 <ep_delta>|未含建图|no.?delta/i.test(raw)) return 'no_delta';
  if (/选稿|依据不一致|显示标签内含|撤销|保留旧/.test(raw)) return 'held_revision';
  if (/JSON/i.test(raw)) return 'json_error';
  return 'unknown';
};

const mapAdvanceReason = raw => {
  const reason = classifyAdvanceReason(raw);
  if (reason === 'stopped') return 'stop_requested';
  if (reason === 'failed' || reason === 'rejected') return 'unknown';
  return reason;
};

export function createDiagCollector({ traceStore } = {}) {
  const safeRun = fn => {
    try {
      if (!traceStore) return { ok: false, code: 'no_store' };
      return fn();
    } catch {
      return { ok: false, code: 'collector_error' };
    }
  };

  function recordEntry(ticket, { mode = 'unknown', reason = 'none', skipped = false } = {}) {
    return safeRun(() => traceStore.recordStage(ticket, {
      kind: 'entry',
      status: skipped ? 'skipped' : 'completed',
      reason,
      mode: safeEnum(mode, ENTRY_MODE_SET, 'unknown'),
      finalized: true,
      once: true,
    }));
  }

  function recordSourceAndPerspective(ticket, {
    blocks = 0,
    hasBridge = null,
    hasSnapshot = null,
    stale = false,
    duplicate = false,
    perspectiveKind = 'unknown',
    audience = null,
  } = {}) {
    return safeRun(() => {
      const bCount = safeNonNegInt(blocks) ?? 0;
      const reason = stale
        ? 'stale_source'
        : (duplicate ? 'duplicate_source' : (bCount === 0 ? 'missing_source' : 'none'));
      const status = stale ? 'stale' : 'completed';
      return traceStore.recordStage(ticket, {
        kind: 'source',
        status,
        reason,
        unit: 'block',
        blocks: bCount,
        perspectiveKind: normPersp(perspectiveKind),
        audience: safeNonNegInt(audience),
        duplicate: Boolean(duplicate),
        count: hasSnapshot === true ? bCount : (hasBridge === false ? 0 : bCount),
        finalized: false,
      });
    });
  }

  function recordSkipCheck(ticket, {
    stageKind = 'mask',
    reason = 'no_graph',
    perspectiveKind = 'none',
    audience = 0,
    scriptSingleStage = false,
  } = {}) {
    return safeRun(() => traceStore.recordStage(ticket, {
      kind: stageKind === 'final_check' ? 'final_check' : 'mask',
      status: 'skipped',
      reason: reason === 'perspective_unresolved' ? 'perspective_unresolved' : 'no_graph',
      unit: 'block',
      count: 0,
      blocks: 0,
      proposed: 0,
      applied: 0,
      perspectiveKind: normPersp(perspectiveKind),
      audience: safeNonNegInt(audience) ?? 0,
      finalized: !scriptSingleStage || stageKind === 'final_check',
    }));
  }

  function recordMaskCheck(ticket, {
    stageKind = 'mask',
    plan = null,
    apply = false,
    memoryStop = null,
    perspectiveKind = 'unknown',
    audience = null,
    scriptSingleStage = false,
  } = {}) {
    return safeRun(() => {
      const kind = stageKind === 'final_check' ? 'final_check' : 'mask';
      const blocksArr = Array.isArray(plan?.blocks) ? plan.blocks : [];
      const candidateCount = safeNonNegInt(plan?.candidateCount) ?? 0;
      const changed = Boolean(plan?.changed);
      const applied = Boolean(plan?.applied);
      const st = plan?.stats && typeof plan.stats === 'object' ? plan.stats : null;
      const hasSentenceStats = Boolean(st && Number.isSafeInteger(st.sentences) && st.sentences > 0);
      const common = hasSentenceStats ? (safeNonNegInt(st.common) ?? 0) : null;
      const unmatched = hasSentenceStats ? (safeNonNegInt(st.unmatched) ?? 0) : null;
      const restricted = hasSentenceStats ? (safeNonNegInt(st.restricted) ?? 0) : null;

      let maskedSum = 0;
      let sawMasked = false;
      for (let i = 0; i < blocksArr.length; i++) {
        const mc = safeNonNegInt(blocksArr[i]?.maskedCount);
        if (mc !== null && mc > 0) {
          sawMasked = true;
          maskedSum += mc;
        }
      }
      const proposed = sawMasked
        ? maskedSum
        : (restricted !== null && restricted > 0 ? restricted : (changed ? blocksArr.filter(b => b?.changed).length : 0));
      const appliedCount = applied ? proposed : 0;

      const base = {
        kind,
        count: candidateCount,
        blocks: blocksArr.length,
        perspectiveKind: normPersp(perspectiveKind),
        audience: safeNonNegInt(audience),
        ...(hasSentenceStats ? { common, unmatched, restricted } : {}),
        finalized: true,
      };

      if (memoryStop === 'aborted' || memoryStop === 'requested' || memoryStop === 'unconfirmed') {
        return traceStore.recordStage(ticket, {
          ...base,
          status: 'failed',
          reason: memoryStop === 'aborted'
            ? 'memory_aborted'
            : (memoryStop === 'requested' ? 'memory_stop_requested' : 'memory_stop_unconfirmed'),
          memoryStop,
          unit: hasSentenceStats ? 'sentence' : 'block',
          proposed,
          applied: appliedCount,
        });
      }

      // M01: No briefing/candidate blocks observed at all
      if (candidateCount === 0 && blocksArr.length === 0) {
        return traceStore.recordStage(ticket, {
          ...base,
          status: 'completed',
          reason: 'missing_source',
          unit: 'block',
          proposed: 0,
          applied: 0,
        });
      }

      // M04: Restricted content detected while apply === false (readonly)
      if (!apply && (changed || proposed > 0)) {
        return traceStore.recordStage(ticket, {
          ...base,
          status: 'readonly',
          reason: 'readonly_mode',
          unit: hasSentenceStats ? 'sentence' : 'block',
          proposed,
          applied: 0,
        });
      }

      // M06: Restricted content actually masked (apply === true)
      if (apply && (changed || appliedCount > 0)) {
        return traceStore.recordStage(ticket, {
          ...base,
          status: 'completed',
          reason: 'none',
          unit: hasSentenceStats ? 'sentence' : 'block',
          proposed,
          applied: appliedCount,
        });
      }

      // M02: Briefing observed, zero common & zero restricted, unmatched >= 1
      if (hasSentenceStats && common === 0 && restricted === 0 && unmatched > 0) {
        return traceStore.recordStage(ticket, {
          ...base,
          status: 'completed',
          reason: 'unmatched_only',
          unit: 'sentence',
          proposed: 0,
          applied: 0,
        });
      }

      // M03: Briefing observed, all matched sentences commonly visible, zero restricted
      if (hasSentenceStats && common > 0 && restricted === 0) {
        return traceStore.recordStage(ticket, {
          ...base,
          status: 'completed',
          reason: 'all_visible',
          unit: 'sentence',
          proposed: 0,
          applied: 0,
        });
      }

      return traceStore.recordStage(ticket, {
        ...base,
        status: 'completed',
        reason: scriptSingleStage ? 'script_single_stage' : 'none',
        unit: hasSentenceStats ? 'sentence' : 'block',
        proposed: 0,
        applied: 0,
      });
    });
  }

  function recordReplyAndGraph(ticket, {
    hasReply = true,
    ok = false,
    acceptedCount = 0,
    skippedReason = '',
    persistence = null,
  } = {}) {
    return safeRun(() => {
      traceStore.recordStage(ticket, {
        kind: 'reply',
        status: hasReply ? 'completed' : 'skipped',
        reason: hasReply ? 'none' : 'missing_source',
        finalized: true,
        once: true,
      });
      const graphReason = ok === true ? 'none' : mapGraphReason(skippedReason);
      const graphStatus = ok === true
        ? 'completed'
        : (graphReason === 'json_error' ? 'failed' : 'skipped');
      const res = traceStore.recordStage(ticket, {
        kind: 'graph',
        status: graphStatus,
        reason: graphReason,
        unit: 'fact',
        count: ok === true ? (safeNonNegInt(acceptedCount) ?? 0) : 0,
        finalized: true,
      });
      if (persistence != null) {
        const pState = safeEnum(persistence, PERSIST_SET, 'unknown');
        traceStore.recordStage(ticket, {
          kind: 'persistence',
          status: pState === 'failed' ? 'failed' : 'completed',
          reason: pState === 'memory_only' ? 'memory_only' : (pState === 'failed' ? 'save_failed' : 'none'),
          persistence: pState,
          finalized: true,
        });
      }
      return res;
    });
  }

  function recordAdvanceAndBudget(ticket, {
    status = 'skipped',
    reason = '',
    callsUsed = 0,
    eventsCount = 0,
    partial = false,
  } = {}) {
    return safeRun(() => {
      let mappedStatus = 'skipped';
      let mappedReason = mapAdvanceReason(reason);
      if (status === 'accepted') {
        mappedStatus = partial ? 'partial' : 'completed';
        mappedReason = 'none';
      } else if (status === 'partial') {
        mappedStatus = 'partial';
        mappedReason = 'none';
      } else if (status === 'cancelled') {
        mappedStatus = 'skipped';
        mappedReason = 'stop_requested';
      } else if (status === 'rejected' || status === 'failed') {
        mappedStatus = 'failed';
      } else {
        mappedStatus = 'skipped';
      }
      traceStore.recordStage(ticket, {
        kind: 'advance',
        status: mappedStatus,
        reason: mappedReason,
        unit: 'fact',
        count: safeNonNegInt(eventsCount) ?? 0,
        finalized: true,
      });
      return traceStore.recordStage(ticket, {
        kind: 'budget',
        status: 'completed',
        reason: 'none',
        unit: 'request',
        count: safeNonNegInt(callsUsed) ?? 0,
        finalized: true,
      });
    });
  }

  function recordRevision(ticket, { withdrawn = false } = {}) {
    return safeRun(() => traceStore.recordStage(ticket, {
      kind: 'revision',
      status: 'completed',
      reason: withdrawn ? 'revision_withdrawn' : 'none',
      finalized: true,
    }));
  }

  function recordPersistence(ticket, { persistence = 'memory_only', reason = '' } = {}) {
    return safeRun(() => {
      const pState = safeEnum(persistence, PERSIST_SET, 'unknown');
      return traceStore.recordStage(ticket, {
        kind: 'persistence',
        status: pState === 'failed' ? 'failed' : 'completed',
        reason: reason || (pState === 'memory_only' ? 'memory_only' : (pState === 'failed' ? 'save_failed' : 'none')),
        persistence: pState,
        finalized: true,
      });
    });
  }

  return {
    recordEntry,
    recordSourceAndPerspective,
    recordSkipCheck,
    recordMaskCheck,
    recordReplyAndGraph,
    recordAdvanceAndBudget,
    recordRevision,
    recordPersistence,
  };
}
