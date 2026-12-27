// Application state machine for one-time "世界期望" entry notice (CAT-08301).
// Strict layering: depends ONLY on ../domain/expect-entry.mjs.
// Zero browser, DOM, host, network, or save-layer access.
import {
  assessEligibility, MAX_RECEIPTS, summarizeProtectionReadOnly,
  parseReceiptStore,
  serializeReceiptStore,
} from '../domain/expect-entry.mjs';

export function createExpectEntry({ host, ui }) {
  let gen = 0;
  const unavailable = new WeakSet();
  const writing = new WeakMap();
  // A settings refresh may roll the in-memory receipt store back while the
  // page remains open. Keep only verified opaque ids, scoped to this account.
  const observed = new WeakMap();
  function sessionReceipts(token) {
    const {accountStorage,accountId,userId}=token;
    let state=observed.get(accountStorage);
    if (!state || state.accountId!==accountId || state.userId!==userId) {
      state={accountId,userId,ids:new Set()};
      observed.set(accountStorage,state);
    }
    return state.ids;
  }
  let activeToken = null;
  let inFlight = null;
  let panelExpanded = false;
  let lastMode = 'idle';
  let lastReason = '';

  const isTokenCurrent = token => Boolean(token && token.gen === gen && host.isSameSession(token));

  function updatePanel(mode = lastMode, reason = lastReason) {
    try {
      ui.updatePanelState({
        mode,
        reason,
        protectionSummary: summarizeProtectionReadOnly(host.readProtection?.()),
        expanded: panelExpanded,
      });
    } catch { /* panel may not be mounted yet */ }
  }

  function invalidate(reason = 'switch') {
    gen++;
    activeToken = null;
    inFlight = null;
    lastMode = 'idle';
    lastReason = reason;
    ui.hideNotice();
    if (reason === 'chat-changed' || reason === 'preview') {
      panelExpanded = false;
      ui.updatePanelState({expanded:false, protectionSummary:''});
    }
  }

  async function evaluate() {
    const start = gen;
    try { return await evaluateCurrent(); }
    catch {
      if(start===gen){
        activeToken=null;lastMode='panel-only';lastReason='read-error';
        try { ui.hideNotice(); updatePanel(); } catch { /* detached view */ }
      }
      return {status:'unavailable'};
    }
  }

  async function evaluateCurrent() {
    const token = host.captureToken(gen);
    const snapshot = host.readSnapshot(token);
    const verdict = assessEligibility(snapshot);

    lastMode = verdict.mode;
    lastReason = verdict.reason || '';
    updatePanel(verdict.mode, verdict.reason || '');

    if (verdict.mode !== 'eligible') {
      activeToken = null;
      ui.hideNotice();
      return { status: verdict.mode, reason: verdict.reason };
    }

    if (unavailable.has(token.accountStorage)) {
      activeToken = null;
      ui.hideNotice();
      lastMode = 'panel-only';
      lastReason = 'degraded';
      updatePanel('panel-only', 'degraded');
      return { status: 'panel-only', reason: 'degraded' };
    }

    if (activeToken && activeToken.identity === token.identity && isTokenCurrent(activeToken)) {
      return { status: 'already-visible' };
    }

    if (inFlight && inFlight.gen === token.gen && inFlight.identity === token.identity && inFlight.accountStorage === token.accountStorage) {
      return { status: 'in-flight' };
    }

    if (!host.canWriteReceipt(token)) {
      unavailable.add(token.accountStorage);
      activeToken = null;
      ui.hideNotice();
      lastMode = 'panel-only';
      lastReason = 'unwritable';
      updatePanel('panel-only', 'unwritable');
      return { status: 'panel-only', reason: 'unwritable' };
    }

    const flight = { gen: token.gen, identity: token.identity, accountStorage: token.accountStorage };
    inFlight = flight;
    try {
      // Wait only inside this detached notification task, never in the chat hook.
      // A branch may arrive while the parent account receipt is still being written.
      const pending = writing.get(token.accountStorage);
      if (pending) {
        await pending;
        if (!isTokenCurrent(token)) return {status:'stale'};
      }
      let raw;
      try {
        raw = await host.readReceipts(token);
      } catch {
        if (token.gen === gen) {
          lastMode='panel-only';lastReason='read-error';ui.hideNotice();updatePanel();
        }
        return { status: 'read-error' };
      }

      if (!isTokenCurrent(token)) {
        return { status: 'stale' };
      }

      const parsed = parseReceiptStore(raw);
      if (!parsed.ok) {
        activeToken = null;
        ui.hideNotice();
        lastMode = 'panel-only';
        lastReason = 'corrupt';
        updatePanel('panel-only', 'corrupt');
        return { status: 'corrupt' };
      }

      const seen=sessionReceipts(token);
      if (parsed.ids.includes(token.identity) || seen.has(token.identity)) {
        if (seen.size < MAX_RECEIPTS) seen.add(token.identity);
        activeToken = null;
        ui.hideNotice();
        return { status: 'already-shown' };
      }
      // Never evict an old receipt and silently re-prompt that branch.
      if (parsed.ids.length >= MAX_RECEIPTS || seen.size >= MAX_RECEIPTS) {
        lastMode='panel-only';lastReason='capacity';ui.hideNotice();updatePanel();
        return {status:'panel-only', reason:'capacity'};
      }

      if (!isTokenCurrent(token) || !host.isVisible()) {
        return { status: 'stale' };
      }

      const mounted = ui.showNotice({
        theme: host.getTheme(),
        onOpen: () => {
          if (!isTokenCurrent(token)) {
            if (token.gen === gen) ui.hideNotice();
            return;
          }
          ui.hideNotice();
          activeToken = null;
          return host.openExpectPanel(() => isTokenCurrent(token));
        },
        onDismiss: () => {
          if (!isTokenCurrent(token)) {
            if (token.gen === gen) ui.hideNotice();
            return;
          }
          ui.hideNotice();
          activeToken = null;
        },
      });

      if (!mounted) {
        ui.hideNotice();
        return { status: 'mount-failed' };
      }
      // Remember only a notice that was actually mounted. Even if the
      // write races a chat change, this branch has had its one invitation.
      seen.add(token.identity);

      if (!isTokenCurrent(token)) {
        if (token.gen === gen) ui.hideNotice();
        return { status: 'stale-after-mount' };
      }

      const payload = serializeReceiptStore(parsed.ids, token.identity);
      let written = false;
      let release;
      writing.set(token.accountStorage,new Promise(resolve=>{ release=resolve; }));
      try {
        written = await host.writeReceipts(token, payload);
      } catch {
        written = false;
      } finally {
        writing.delete(token.accountStorage);
        release();
      }
      if (!written) {
        if (token.gen === gen) {
          unavailable.add(token.accountStorage);
          activeToken = null;
          ui.hideNotice();
          lastMode = 'panel-only';
          lastReason = 'write-failed';
          updatePanel('panel-only', 'write-failed');
        }
        return { status: 'write-failed' };
      }

      if (!isTokenCurrent(token)) {
        return { status: 'stale-after-write' };
      }

      activeToken = token;
      return { status: 'shown', identity: token.identity };
    } finally {
      if (inFlight === flight) inFlight = null;
    }
  }

  function togglePanel(forceExpand) {
    panelExpanded = typeof forceExpand === 'boolean' ? forceExpand : !panelExpanded;
    updatePanel();
    ui.setPanelExpanded(panelExpanded, { focus: panelExpanded });
    return panelExpanded;
  }

  function openPolicy() {
    const selected = gen;
    return host.focusPolicy(() => selected === gen);
  }

  function refreshPanel() {
    updatePanel();
  }

  function setTheme(theme) {
    ui.setTheme(theme);
  }

  function getState() {
    return {
      gen,
      degraded: lastMode === 'panel-only' && ['write-failed','unwritable','degraded'].includes(lastReason),
      lastMode,
      lastReason,
      panelExpanded,
      hasActiveNotice: Boolean(activeToken),
      activeIdentity: activeToken?.identity ?? null,
    };
  }

  return {
    evaluate,
    invalidate,
    togglePanel,
    openPolicy,
    refreshPanel,
    setTheme,
    getState,
  };
}
