// Application coordinator for D2/R1 per-operation trace lifecycle & bounded memory ring.
// Strict layering: imports ONLY ../contracts/diag-trace.mjs and ../domain/diag-trace.mjs.
// Pure in-memory ONLY: zero persistence, zero model calls, zero narrative/chat object retention.
// Scope isolation: public exports ONLY contain operations belonging to the active live scope;
// stale operations with unsettled requests move to internal staleArchive for accounting settlement.

import {
  DEFAULT_MAX_OPERATIONS,
  DEFAULT_MAX_ATTEMPTS_PER_OP,
  DEFAULT_MAX_STAGES_PER_ATTEMPT,
  DEFAULT_MAX_REQUESTS_PER_ATTEMPT,
  DEFAULT_MAX_UNLINKED,
} from '../contracts/diag-trace.mjs';
import {
  normalizeOpKind,
  normalizeOutcome,
  normalizeReason,
  normalizeRequestState,
  normalizeConfigSnapshot,
  normalizeStageRecord,
  normalizeRequestRecord,
  countPendingRequests,
  deriveOperationStatus,
  projectPublicTrace,
} from '../domain/diag-trace.mjs';

const positiveCap = (v, fb) => (Number.isSafeInteger(v) && v > 0 ? v : fb);
const TERMINAL_REQ_STATES = new Set(['completed', 'failed', 'cancelled', 'stale', 'denied']);
const MAX_STALE_ARCHIVE = 40;

// Local-only records are stored on the original attempt. The public projector
// never receives arbitrary keys through a spread or a serialized ticket.
const localKeys = ['person','excerpt','reason','stage','finish'];
const numericKeys = ['floor','swipe','batch','attempt','configured','limit','facts','grants','moves','flags','calls','tokens'];
const booleanKeys = ['hasText','hasThinking','retry','sent','stored'];
function localRow(row,redact) {
  const value=k=>Object.getOwnPropertyDescriptor(row,k)?.value;
  const kind=value('kind');
  if(!['cast','backfill','prompt','graph','session','advance'].includes(kind))return null;
  const entry={kind};
  for(const key of localKeys) {
    const v=value(key);
    if(typeof v!=='string'||!v.trim())continue;
    const clean=redact(v).replace(/[\u0000-\u001f\u007f]/g,' ').trim();
    const max=key==='excerpt'?220:key==='reason'?160:56;
    entry[key]=clean.length>max?clean.slice(0,max)+'…':clean;
  }
  for(const key of numericKeys) {
    const v=value(key);
    if(Number.isSafeInteger(v)&&v>=0)entry[key]=v;
  }
  for(const key of booleanKeys)if(typeof value(key)==='boolean')entry[key]=value(key);
  return Object.freeze(entry);
}

export function createDiagTraceStore({ host, limits = {}, redact, onChange, reloaded=false } = {}) {
  let gap=reloaded?'reload':'fresh';
  const changed=()=>{try{onChange?.()}catch{}};
  function note(ticket,row){
    try{
      const rec=attemptByTicketId.get(ticket?.ticketId);
      if(!rec||rec.op.scopeGen!==scopeGen||rec.attempt.stale||!isSameScope(rec.attempt.scopeToken))return false;
      const item=localRow(row,redact);
      if(!item)return false;
      const att=rec.attempt;
      if(item.kind==='graph'&&item.floor!=null){
        rec.op.floorHint=item.floor;
        if(rec.op.kind==='story'&&!rec.op.isolated&&!rec.op.groupKey)rec.op.groupKey='floor:'+item.floor;
      }
      const list=att.notes ||= [];
      // Keep the first opening and the most recent outcome even for long jobs.
      if(list.length>=96){list.splice(1,1);att.notesDropped=(att.notesDropped||0)+1}
      list.push(item);
      changed();
      return true;
    }catch{return false}
  }
  function readDetails(selectId){
    const op=operations.find(v=>v.selectId===selectId);
    if(!op||op.scopeGen!==scopeGen||(!isSameScope(op.scopeToken)&&!isSameVisit(op.scopeToken)))return null;
    return op.attempts.map((a,i)=>({
      attempt:i+1, dropped:a.notesDropped||0,
      rows:a.stale||(!isSameScope(a.scopeToken)&&!(a.terminal&&isSameVisit(a.scopeToken)))?[]:(a.notes||[]).slice(),
    }));
  }
  function missed(){
    gap='unlinked';
    changed();
  }
  const maxOperations = positiveCap(limits.maxOperations, DEFAULT_MAX_OPERATIONS);
  const maxAttemptsPerOp = positiveCap(limits.maxAttemptsPerOp, DEFAULT_MAX_ATTEMPTS_PER_OP);
  const maxStagesPerAttempt = positiveCap(limits.maxStagesPerAttempt, DEFAULT_MAX_STAGES_PER_ATTEMPT);
  const maxRequestsPerAttempt = positiveCap(limits.maxRequestsPerAttempt, DEFAULT_MAX_REQUESTS_PER_ATTEMPT);
  const maxUnlinked = positiveCap(limits.maxUnlinked, DEFAULT_MAX_UNLINKED);

  const operations = [];
  const staleArchive = [];
  const unlinked = [];
  const attemptByTicketId = new Map();
  const requestByTicketId = new Map();

  let scopeGen = 1;
  let nextSelectId = 1;
  let evictedCount = 0;
  let droppedActiveCount = 0;
  let unlinkedCount = 0;
  let truncated = false;
  let nextOpInternalId = 1;
  let nextTicketId = 1;
  let nextReqTicketId = 1;

  const isSameScope = scopeToken => {
    if (!scopeToken) return false;
    try { return Boolean(host?.isSameScope?.(scopeToken)); } catch { return false; }
  };

  const isSameVisit = scopeToken => {
    if (!scopeToken) return false;
    try { return host?.isSameVisit?.(scopeToken) === true; } catch { return false; }
  };

  const captureScope = () => {
    try { return host?.captureScope?.() || null; } catch { return null; }
  };

  function pushUnlinked(kind, reason = 'unlinked') {
    unlinkedCount++;
    if (unlinked.length >= maxUnlinked) {
      unlinked.shift();
      truncated = true;
    }
    unlinked.push({ kind: kind || 'unknown', reason: normalizeReason(reason, 'unlinked') });
  }

  function evictOldestTerminalOperation() {
    for (let i = 0; i < operations.length; i++) {
      const op = operations[i];
      const st = deriveOperationStatus(op).status;
      // An obsolete generation may never emit its end event. Protect every
      // unsettled request, including those on stale or earlier attempts.
      if (st === 'pending' || op.attempts.some(att => countPendingRequests(att) > 0)) continue;
      if (st === 'active' && (isSameScope(op.scopeToken) || !isSameVisit(op.scopeToken))) continue;
      operations.splice(i, 1);
      for (const att of op.attempts) {
        attemptByTicketId.delete(att.ticketId);
        att.scopeToken = null;
        for (const req of att.requests) {
          requestByTicketId.delete(req.reqTicketId);
        }
      }
      op.scopeToken = null;
      evictedCount++;
      truncated = true;
      return true;
    }
    return false;
  }

  function pruneStaleArchive() {
    for (let i = staleArchive.length - 1; i >= 0; i--) {
      const op = staleArchive[i];
      const hasPending = op.attempts.some(att => countPendingRequests(att) > 0);
      if (!hasPending) {
        for (const att of op.attempts) {
          attemptByTicketId.delete(att.ticketId);
          att.scopeToken = null;
          for (const req of att.requests) requestByTicketId.delete(req.reqTicketId);
        }
        op.scopeToken = null;
        staleArchive.splice(i, 1);
      }
    }
    while (staleArchive.length > MAX_STALE_ARCHIVE) {
      const dropped = staleArchive.shift();
      for (const att of dropped.attempts) {
        attemptByTicketId.delete(att.ticketId);
        att.scopeToken = null;
        for (const req of att.requests) requestByTicketId.delete(req.reqTicketId);
      }
      dropped.scopeToken = null;
    }
  }

  function makeDroppedTicket() {
    return Object.freeze({ ticketId: 0, dropped: true });
  }

  function beginOperation({
    kind = 'unknown',
    groupKey = '',
    floorHint = null,
    config = null,
    reattempt = false,
    isolated = false,
  } = {}) {
    const normKind = normalizeOpKind(kind);
    const scopeToken = captureScope();
    const key = typeof groupKey === 'string' && groupKey ? groupKey : '';

    if (reattempt && !isolated && key) {
      for (let i = operations.length - 1; i >= 0; i--) {
        const op = operations[i];
        if (op.isolated || op.groupKey !== key || op.scopeGen !== scopeGen) continue;
        if (!isSameScope(op.scopeToken)) continue;
        const latest = op.attempts[op.attempts.length - 1];
        if (latest?.stale) continue;
        if (op.attempts.length >= maxAttemptsPerOp) {
          truncated = true;
          droppedActiveCount++;
          return makeDroppedTicket();
        }
        const ticketId = nextTicketId++;
        const attempt = {
          ticketId,
          kind: normKind,
          scopeToken,
          stages: [],
          requests: [],
          storyFinished: false,
          stopRequested: false,
          storyOutcome: 'active',
          storyReason: 'none',
          stale: false,
          staleReason: 'none',
          terminal: false,
        };
        op.attempts.push(attempt);
        attemptByTicketId.set(ticketId, { op, attempt });
        return Object.freeze({ ticketId, opInternalId: op.internalId, attemptIndex: op.attempts.length - 1 });
      }
    }

    if (operations.length >= maxOperations && !evictOldestTerminalOperation()) {
      truncated = true;
      droppedActiveCount++;
      return makeDroppedTicket();
    }

    const op = {
      internalId: nextOpInternalId++,
      selectId: nextSelectId++,
      scopeGen,
      kind: normKind,
      groupKey: isolated ? '' : key,
      floorHint: Number.isSafeInteger(floorHint) && floorHint >= 0 ? floorHint : null,
      isolated: Boolean(isolated),
      config: normalizeConfigSnapshot(config),
      scopeToken,
      attempts: [],
    };
    const ticketId = nextTicketId++;
    const attempt = {
      ticketId,
      kind: normKind,
      scopeToken,
      stages: [],
      requests: [],
      storyFinished: false,
      stopRequested: false,
      storyOutcome: 'active',
      storyReason: 'none',
      stale: false,
      staleReason: 'none',
      terminal: false,
    };
    op.attempts.push(attempt);
    operations.push(op);
    attemptByTicketId.set(ticketId, { op, attempt });
    return Object.freeze({ ticketId, opInternalId: op.internalId, attemptIndex: 0 });
  }

  function recordStage(ticket, stageInput = {}) {
    if (!ticket || typeof ticket !== 'object') {
      pushUnlinked(stageInput?.kind || 'unknown', 'unlinked');
      return { ok: false, code: 'unlinked' };
    }
    if (ticket.dropped) return { ok: false, code: 'dropped' };
    const rec = attemptByTicketId.get(ticket.ticketId);
    if (!rec) return { ok: false, code: 'evicted' };
    const { attempt, op } = rec;
    if (attempt.stale || op.scopeGen !== scopeGen) {
      return { ok: false, code: 'stale' };
    }
    if (!isSameScope(attempt.scopeToken)) {
      if (!attempt.terminal) {
        attempt.stale = true;
        if (attempt.staleReason === 'none') attempt.staleReason = 'chat_switched';
        attempt.scopeToken = null;
      }
      return { ok: false, code: 'stale' };
    }
    const norm = normalizeStageRecord(stageInput);
    if (stageInput?.once === true && attempt.stages.some(st => st.kind === norm.kind && st.finalized)) {
      return { ok: true, code: 'duplicate_ignored' };
    }
    if (attempt.stages.length >= maxStagesPerAttempt) {
      truncated = true;
      return { ok: false, code: 'truncated' };
    }
    attempt.stages.push(norm);
    if(norm.kind==='entry')note(ticket,{kind:'session',stage:'入口分类',reason:({
      story:'普通正文',tool:'辅助请求',manual_ooc:'手动场外',ooc_discussion:'讨论模式'
    })[norm.mode]||'入口类别未确认'});
    else changed();
    return { ok: true, code: 'recorded' };
  }

  function beginRequest(ticket, { purpose = 'other', initialState = 'sent' } = {}) {
    if (!ticket || typeof ticket !== 'object') {
      pushUnlinked('budget', 'unlinked');
      return Object.freeze({ reqTicketId: 0, unlinked: true });
    }
    if (ticket.dropped) return Object.freeze({ reqTicketId: 0, dropped: true });
    const rec = attemptByTicketId.get(ticket.ticketId);
    if (!rec) return Object.freeze({ reqTicketId: 0, dropped: true });
    const { attempt, op } = rec;
    if (attempt.stale || op.scopeGen !== scopeGen || !isSameScope(attempt.scopeToken)) {
      attempt.stale = true;
      if (attempt.staleReason === 'none') attempt.staleReason = 'chat_switched';
      attempt.scopeToken = null;
      return Object.freeze({ reqTicketId: 0, stale: true });
    }
    if (attempt.requests.length >= maxRequestsPerAttempt) {
      truncated = true;
      return Object.freeze({ reqTicketId: 0, dropped: true });
    }
    const isReserved = initialState === 'reserved';
    const reqTicketId = nextReqTicketId++;
    const req = {
      reqTicketId,
      ...normalizeRequestRecord({
        purpose,
        state: isReserved ? 'reserved' : 'sent',
        reason: 'none',
        sent: !isReserved,
        settled: false,
      }),
    };
    attempt.requests.push(req);
    requestByTicketId.set(reqTicketId, { attempt, req, op });
    return Object.freeze({ reqTicketId, ticketId: ticket.ticketId });
  }

  function markRequestSent(reqTicket) {
    if (!reqTicket || !reqTicket.reqTicketId) return { ok: false, code: 'dropped' };
    const rec = requestByTicketId.get(reqTicket.reqTicketId);
    if (!rec) return { ok: false, code: 'evicted' };
    const { req } = rec;
    if (req.settled && TERMINAL_REQ_STATES.has(req.state)) return { ok: false, code: 'already_settled' };
    req.state = 'sent';
    req.sent = true;
    return { ok: true, code: 'sent' };
  }

  function recordDeniedRequest(ticket, { purpose = 'other', reason = 'budget_denied' } = {}) {
    if (!ticket || typeof ticket !== 'object') {
      pushUnlinked('budget', 'unlinked');
      return { ok: false, code: 'unlinked' };
    }
    if (ticket.dropped) return { ok: false, code: 'dropped' };
    const rec = attemptByTicketId.get(ticket.ticketId);
    if (!rec) return { ok: false, code: 'evicted' };
    const { attempt, op } = rec;
    if (attempt.stale || op.scopeGen !== scopeGen || !isSameScope(attempt.scopeToken)) {
      return { ok: false, code: 'stale' };
    }
    if (attempt.requests.length >= maxRequestsPerAttempt) {
      truncated = true;
      return { ok: false, code: 'truncated' };
    }
    const reqTicketId = nextReqTicketId++;
    attempt.requests.push({
      reqTicketId,
      ...normalizeRequestRecord({
        purpose,
        state: 'denied',
        reason,
        sent: false,
        settled: false,
      }),
    });
    return { ok: true, code: 'denied_recorded' };
  }

  function settleRequest(reqTicket, { state = 'completed', reason = 'none', settled = true, sent } = {}) {
    if (!reqTicket || typeof reqTicket !== 'object') {
      pushUnlinked('budget', 'unlinked');
      return { ok: false, code: 'unlinked' };
    }
    if (!reqTicket.reqTicketId) return { ok: false, code: 'dropped' };
    const rec = requestByTicketId.get(reqTicket.reqTicketId);
    if (!rec) return { ok: false, code: 'evicted' };
    const { attempt, req } = rec;
    if (req.settled && TERMINAL_REQ_STATES.has(req.state)) {
      return { ok: true, code: 'already_settled' };
    }
    // Accounting invariant: even when the parent attempt is stale after a chat
    // switch, still record settlement on the original request inside staleArchive
    // without touching or leaking into any newer operation or chat.
    if (sent === false) {
      req.sent = false;
      req.settled = false;
      req.state = 'cancelled';
      req.reason = normalizeReason(reason, 'stop_requested');
    } else {
      req.state = normalizeRequestState(state, attempt.stale ? 'stale' : 'completed');
      req.reason = normalizeReason(reason, attempt.stale ? 'chat_switched' : 'none');
      req.sent = true;
      req.settled = settled !== false;
    }
    if (attempt.storyFinished && countPendingRequests(attempt) === 0) {
      attempt.terminal = true;
    }
    if (attempt.stale) pruneStaleArchive();
    return { ok: true, code: attempt.stale ? 'settled_stale' : 'settled' };
  }

  function finishStoryPhase(ticket, {
    outcome = 'completed',
    reason = 'none',
    stopRequested = false,
    recordUnlinked = false,
  } = {}) {
    if (!ticket || typeof ticket !== 'object') {
      if (recordUnlinked) pushUnlinked('reply', 'unlinked');
      return { ok: false, code: 'unlinked' };
    }
    if (ticket.dropped) return { ok: false, code: 'dropped' };
    const rec = attemptByTicketId.get(ticket.ticketId);
    if (!rec) return { ok: false, code: 'evicted' };
    const { attempt, op } = rec;
    if (attempt.storyFinished) return { ok: true, code: 'already_finished' };
    if (attempt.stale || op.scopeGen !== scopeGen || !isSameScope(attempt.scopeToken)) {
      attempt.stale = true;
      if (attempt.staleReason === 'none') attempt.staleReason = 'chat_switched';
      attempt.storyFinished = true;
      if (countPendingRequests(attempt) === 0) {
        attempt.terminal = true;
        attempt.scopeToken = null;
      }
      return { ok: false, code: 'stale' };
    }
    attempt.storyFinished = true;
    attempt.stopRequested = Boolean(stopRequested);
    attempt.storyOutcome = normalizeOutcome(outcome, 'completed');
    attempt.storyReason = normalizeReason(reason, 'none');
    if (countPendingRequests(attempt) === 0) {
      attempt.terminal = true;
    }
    return { ok: true, code: 'finished' };
  }

  function invalidateScope(reason = 'chat_switched') {
    gap='switch';
    const normReason = normalizeReason(reason, 'chat_switched');
    while (operations.length) {
      const op = operations.shift();
      for(const a of op.attempts)delete a.notes;
      let keepForSettlement = false;
      for (const att of op.attempts) {
        if (!att.terminal) {
          att.stale = true;
          att.staleReason = normReason;
          att.storyFinished = true;
          for (const req of att.requests) {
            if (!req.settled && req.sent && req.state === 'sent') {
              req.state = 'pending';
              req.reason = normReason;
            }
          }
        }
        if (countPendingRequests(att) > 0) {
          att.stale = true;
          att.staleReason = normReason;
          keepForSettlement = true;
        } else {
          attemptByTicketId.delete(att.ticketId);
          att.scopeToken = null;
          for (const req of att.requests) requestByTicketId.delete(req.reqTicketId);
        }
      }
      if (keepForSettlement) {
        op.scopeToken = null;
        staleArchive.push(op);
      } else {
        op.scopeToken = null;
      }
    }
    pruneStaleArchive();
    scopeGen++;
    nextSelectId = 1;
    evictedCount = 0;
    droppedActiveCount = 0;
    unlinkedCount = 0;
    unlinked.length = 0;
    truncated = false;
  }

  function clear() {
    for(const op of operations)for(const a of op.attempts)delete a.notes;
    gap='cleared';
    operations.length = 0;
    unlinked.length = 0;
    // Keep any truly unsettled stale-archive requests intact for accounting settlement,
    // while removing all current-scope records immediately.
    attemptByTicketId.clear();
    for (const op of staleArchive) {
      for (const att of op.attempts) {
        if (countPendingRequests(att) > 0) {
          attemptByTicketId.set(att.ticketId, { op, attempt: att });
        }
      }
    }
    for (const [reqId, rec] of requestByTicketId.entries()) {
      if (!staleArchive.includes(rec.op)) requestByTicketId.delete(reqId);
    }
    nextSelectId = 1;
    evictedCount = 0;
    droppedActiveCount = 0;
    unlinkedCount = 0;
    truncated = false;
  }

  function currentScopeOperations() {
    const visible = [];
    for (const op of operations) {
      if (op.scopeGen !== scopeGen) continue;
      if (isSameScope(op.scopeToken)) visible.push(op);
      else if (isSameVisit(op.scopeToken)) {
        // Keep completed evidence read-only. Never revive a ticket or mutate
        // requests that still need to settle on their original attempt.
        const attempts = op.attempts.map(att => att.terminal && !att.stale
          ? att : { ...att, stale: true, staleReason: 'superseded' });
        visible.push({ ...op, historical: true, attempts });
      }
    }
    return visible;
  }

  function exportScopedView() {
    const liveOps = currentScopeOperations();
    const safeTrace = projectPublicTrace({
      operations: liveOps,
      unlinked,
      evictedCount,
      droppedActiveCount,
      unlinkedCount,
      truncated,
    });
    const selectIds = Object.freeze(liveOps.map(op => op.selectId));
    const state=liveOps.length?'live':operations.length?'expired':droppedActiveCount?'capacity':unlinkedCount?'unlinked':gap;
    return { safeTrace, selectIds, state };
  }

  function exportSafeTrace() {
    return exportScopedView().safeTrace;
  }

  function inspectRequestForTest(reqTicket) {
    if (!reqTicket?.reqTicketId) return null;
    const rec = requestByTicketId.get(reqTicket.reqTicketId);
    if (!rec) return null;
    return {
      purpose: rec.req.purpose,
      state: rec.req.state,
      reason: rec.req.reason,
      sent: rec.req.sent,
      settled: rec.req.settled,
      parentStale: rec.attempt.stale,
    };
  }

  // Providers used without a story ticket (sort, analysis, tests and unreserved
  // requests) capture their originating scope before the first async boundary.
  // A configuration probe or preview creates no row. Never inspect prompts or replies.
  function observeManualRequests({ signal } = {}) {
    const origin = captureScope(), generation = scopeGen;
    const pending = new Map();
    let historyTicket=null;
    function history(floorHint){
      if(scopeGen!==generation||!isSameScope(origin))return null;
      return historyTicket ||= beginOperation({kind:'manual_action',floorHint,isolated:true,config:host?.readSafeConfig?.()});
    }
    const observe=ev=>{
      if (!ev?.id || ev.late) return;
      const {event, id, purpose} = ev;
      if (event === 'sent' || event === 'denied') {
        if (pending.has(id) || scopeGen !== generation || !isSameScope(origin)) return;
        const ticket = purpose==='history-backfill' ? history(null) : beginOperation({
          kind: purpose === 'world-expect-sort' ? 'manual_sort' : 'manual_action',
          isolated: true, config: host?.readSafeConfig?.(),
        });
        if (!ticket || ticket.dropped) return;
        if (event === 'denied') {
          const reason = ev.reason || 'budget_denied';
          recordDeniedRequest(ticket, {purpose, reason});
          finishStoryPhase(ticket, {outcome:'skipped', reason});
          return;
        }
        const request = beginRequest(ticket, {purpose});
        pending.set(id, {ticket, request});
        return;
      }
      const pair = pending.get(id);
      if (!pair || !['unsent','cancelled','settled'].includes(event)) return;
      pending.delete(id);
      const {ticket,request} = pair;
      const sent = event === 'settled', stopped = !sent || !!signal?.aborted;
      const ok = sent && ev.ok === true && !ev.conflict;
      const reason = stopped ? 'stop_requested' : ev.conflict ? 'budget_denied' : ok ? 'none' : 'invalid_reply';
      settleRequest(request, {sent, settled:sent, state:!sent?'cancelled':ok?'completed':'failed', reason});
      finishStoryPhase(ticket, {outcome:stopped?'skipped':ok?'completed':'failed', reason, stopRequested:stopped});
    };
    observe.diagnose = row=>{
      try {
        if(row?.kind!=='backfill')return;
        const ticket=history(row.floor);
        if(ticket){
          note(ticket,row);
          if(row.sent===false&&!pending.size)finishStoryPhase(ticket,{outcome:'skipped',reason:'not_selected'});
        }
      }catch{}
    };
    return observe;
  }

  return {
    note, readDetails, missed,
    observeManualRequests,
    beginOperation,
    recordStage,
    beginRequest,
    markRequestSent,
    recordDeniedRequest,
    settleRequest,
    finishStoryPhase,
    invalidateScope,
    clear,
    exportScopedView,
    exportSafeTrace,
    inspectRequestForTest,
  };
}
