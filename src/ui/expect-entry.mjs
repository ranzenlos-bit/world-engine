// Pure UI module for "世界期望" first-time notice and collapsible panel entry (CAT-08301).
// Strict layering: ZERO imports from core, host, network, or storage layers.

const NOTICE_ID = 'we-expect-notice';
const BASE_HINT = '告诉后台推进你想做什么、偏爱什么、想避开什么。它会在本档已有的线索里挑选更合意的内容。可完全留空，继续按原设置玩。';

const REASON_HINT = {
  'capacity': '提醒记录已满。为避免旧档重复弹出，后续只在面板提示。',
  'read-error': '暂时读不到提醒记录，你仍可从这里打开设置。',
  'no-identity': '当前宿主未提供可唯一识别本档的持久标识，因此不会主动弹出提醒。面板入口始终可用。',
  'no-storage': '当前宿主未提供按账号隔离的提醒存储，因此不会主动弹出提醒。面板入口始终可用。',
  'corrupt': '检测到已有提醒记录损坏，为避免覆盖旧数据已停用主动弹出。面板入口始终可用。',
  'unwritable': '提醒记录当前不可写，已降级为仅保留面板入口，不会循环重试。',
  'write-failed': '提醒记录写入失败，已收起主动提示并降级为仅保留面板入口。',
  'degraded': '主动提示已自动降级为仅保留面板入口，不影响原有功能与存档。',
};

export function createExpectUi() {
  let currentNode = null;
  let currentTheme = 'classical-ink';
  let panelRefs = null;
  const boundButtons = new WeakSet();

  function hideNotice() {
    const prev = currentNode;
    currentNode = null;
    if (prev) {
      try { prev.remove(); } catch { /* ignore */ }
    }
    if (typeof document !== 'undefined') {
      try {
        const stray = document.getElementById(NOTICE_ID);
        if (stray) stray.remove();
      } catch { /* ignore */ }
    }
  }

  function showNotice({ onOpen, onDismiss, theme } = {}) {
    hideNotice();
    if (typeof document === 'undefined' || !document.body) return false;
    // A notification underneath the modal is mounted but not visible.
    if (document.querySelector('.we-overlay')?.classList.contains('we-show')) return false;
    try {
      if (document.visibilityState === 'hidden') return false;
    } catch { return false; }

    const el = document.createElement('div');
    el.id = NOTICE_ID;
    el.className = 'we-expect-notice we-root';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('data-we-theme', theme || currentTheme);
    el.innerHTML = [
      '<div class="we-expect-notice-head">',
      '  <strong class="we-expect-notice-title">世界期望</strong>',
      '  <button type="button" class="we-expect-notice-x" data-expect-action="close" aria-label="关闭提醒">✕</button>',
      '</div>',
      '<p class="we-expect-notice-body">想让世界多留意哪些线索？比如想开店、少打仗。可以稍后再填，不填也能玩。</p>',
      '<div class="we-expect-notice-actions">',
      '  <button type="button" class="menu_button menu_button_small we-btn-primary" data-expect-action="open">查看世界期望</button>',
      '  <button type="button" class="menu_button menu_button_small" data-expect-action="dismiss">先这样玩</button>',
      '</div>',
    ].join('');

    const onClick = e => {
      if (currentNode !== el) return;
      const target = e?.target?.closest?.('[data-expect-action]');
      const action = target?.getAttribute?.('data-expect-action') || target?.dataset?.expectAction;
      if (!action) return;
      if (action === 'open') {
        try { onOpen?.(); } catch { /* ignore */ }
      } else if (action === 'dismiss' || action === 'close') {
        try { onDismiss?.(); } catch { /* ignore */ }
      }
    };
    el.addEventListener('click', onClick);

    try {
      document.body.appendChild(el);
    } catch {
      return false;
    }

    if (!el.isConnected) {
      try { el.remove(); } catch { /* ignore */ }
      return false;
    }
    currentNode = el;
    if (theme) currentTheme = theme;
    // Intentionally NEVER calls .focus(): must not steal focus from user input.
    return true;
  }

  function setTheme(theme) {
    if (!theme) return;
    currentTheme = theme;
    if (currentNode) {
      try { currentNode.setAttribute('data-we-theme', theme); } catch { /* ignore */ }
    }
  }

  function setPanelExpanded(expanded, { focus = false } = {}) {
    if (!panelRefs) return;
    const isOpen = Boolean(expanded);
    if (panelRefs.panel) {
      panelRefs.panel.hidden = !isOpen;
      if (isOpen) panelRefs.panel.removeAttribute('hidden');
      else panelRefs.panel.setAttribute('hidden', '');
    }
    if (panelRefs.openBtn) {
      panelRefs.openBtn.setAttribute('aria-expanded', String(isOpen));
    }
    if (isOpen && focus && panelRefs.panel) {
      try { panelRefs.panel.scrollIntoView?.({ block: 'nearest' }); } catch { /* ignore */ }
    }
  }

  function updatePanelState({ mode, reason, protectionSummary, expanded } = {}) {
    if (!panelRefs) return;
    if (panelRefs.hint) {
      const extra = mode === 'panel-only' && reason && REASON_HINT[reason] ? `\n${REASON_HINT[reason]}` : '';
      panelRefs.hint.textContent = BASE_HINT + extra;
    }
    if (panelRefs.protection && typeof protectionSummary === 'string') {
      panelRefs.protection.textContent = protectionSummary;
    }
    if (typeof expanded === 'boolean') {
      setPanelExpanded(expanded, { focus: false });
    }
  }

  function mountPanel(rootEl, { onToggle, onOpenPolicy } = {}) {
    if (!rootEl || typeof rootEl.querySelector !== 'function') return false;
    const openBtn = rootEl.querySelector('#we-expect-open');
    const panel = rootEl.querySelector('#we-expect-panel');
    const hint = rootEl.querySelector('#we-expect-hint');
    const collapseBtn = rootEl.querySelector('#we-expect-collapse');
    const protection = rootEl.querySelector('#we-expect-protection-summary');
    const policyBtn = rootEl.querySelector('#we-expect-goto-policy');
    if (!openBtn || !panel || !hint) return false;

    panelRefs = { openBtn, panel, hint, collapseBtn, protection, policyBtn };
    if (!boundButtons.has(openBtn)) {
      openBtn.addEventListener('click', () => {
        try { onToggle?.(); } catch { /* ignore */ }
      });
      boundButtons.add(openBtn);
    }
    if (collapseBtn && !boundButtons.has(collapseBtn)) {
      collapseBtn.addEventListener('click', () => {
        try { onToggle?.(false); } catch { /* ignore */ }
      });
      boundButtons.add(collapseBtn);
    }
    if (policyBtn && !boundButtons.has(policyBtn)) {
      policyBtn.addEventListener('click', () => {
        try { onOpenPolicy?.(); } catch { /* ignore */ }
      });
      boundButtons.add(policyBtn);
    }
    updatePanelState({ mode: 'idle', reason: '', expanded: false });
    return true;
  }

  return {
    showNotice,
    hideNotice,
    setTheme,
    mountPanel,
    setPanelExpanded,
    updatePanelState,
  };
}
