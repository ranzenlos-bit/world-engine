// Pure UI module for Stage 02 "世界期望" editing & sorting controls (CAT-08302-04-R1).
// Strict layering: ZERO imports from core, host, network, or save layers.
// Renders all untrusted/user/model strings via `.textContent` (never innerHTML).

const KIND_LABELS = { goal: '目标', preference: '偏好', boundary: '边界' };

export function createExpectEditUi() {
  let root = null;
  let els = null;
  let handlers = null;
  let currentDraftItems = null;
  let currentDraft = null;
  let progressBadgeFn = null;
  let progressSnapFn = null;
  let activeRenderToken = null;
  const bound = new WeakSet();

  const q = sel => root?.querySelector?.(sel) || null;

  function setStatus(text) {
    if (els?.status) els.status.textContent = String(text ?? '');
  }

  function clearPreview() {
    if (els?.outPreview) {
      els.outPreview.textContent = '';
      els.outPreview.hidden = true;
    }
    if (els?.cost) {
      els.cost.textContent = '';
      els.cost.hidden = true;
    }
    if (els?.sendBtn) els.sendBtn.disabled = true;
  }

  function clearDraft() {
    currentDraft = null;
    currentDraftItems = null;
    if (els?.draftBox) {
      els.draftBox.innerHTML = '';
      els.draftBox.hidden = true;
    }
    if (els?.adoptBtn) els.adoptBtn.disabled = true;
  }

  function clearTransient(status = '') {
    clearPreview();
    clearDraft();
    if (els?.raw) els.raw.value = '';
    if (els?.manualText) els.manualText.value = '';
    if (els?.status) els.status.textContent = String(status ?? '');
  }

  function showPreview({ prompt, channelLabel, costLabel, blocked } = {}) {
    if (els?.outPreview) {
      els.outPreview.textContent = String(prompt || '');
      els.outPreview.hidden = !prompt;
    }
    if (els?.cost) {
      els.cost.textContent = [channelLabel, costLabel].filter(Boolean).join(' · ');
      els.cost.hidden = !channelLabel && !costLabel;
    }
    if (els?.sendBtn) els.sendBtn.disabled = Boolean(blocked);
  }

  function showDraft(draft) {
    if (!els?.draftBox) return;
    els.draftBox.innerHTML = '';
    currentDraft = draft || null;
    if (!draft) {
      currentDraftItems = null;
      els.draftBox.hidden = true;
      if (els.adoptBtn) els.adoptBtn.disabled = true;
      return;
    }
    currentDraftItems = (draft.items || []).map(x => ({ ...x }));
    const doc = els.draftBox.ownerDocument;

    if (draft.ambiguities?.length) {
      const warn = doc.createElement('div');
      warn.className = 'we-note we-expect-ambiguity';
      warn.textContent = '待手动确认：' + draft.ambiguities.join('；');
      els.draftBox.appendChild(warn);
    }
    const rows = currentDraftItems;
    const sum = doc.createElement('div');
    sum.className = 'we-note we-expect-diff';
    sum.setAttribute('aria-live','polite');
    els.draftBox.appendChild(sum);
    function updateDiff() {
      if (currentDraft !== draft || currentDraftItems !== rows) return;
      const plan = handlers?.onReviewDraft?.(rows, draft) || draft;
      const diff = plan.diff;
      const changed = diff && (diff.added.length || diff.updated.length);
      const parts = diff ? [
        `预览变更　新增 ${diff.added.length} 项、替换 ${diff.updated.length} 项、保留 ${diff.unchanged.length} 项`,
        ...(diff.replacements || []).map(p => `「${p.from}」 → 「${p.to}」`),
        ...diff.added.map(x => `新增${KIND_LABELS[x.kind]}「${x.text}」`),
      ] : [];
      sum.textContent = plan.error || (changed ? parts.join('　') : '没有变化，原有条目全部保留。');
      if (els.adoptBtn) els.adoptBtn.disabled = !rows.length || !changed || Boolean(plan.error);
    }

    for (let i = 0; i < currentDraftItems.length; i++) {
      const row = doc.createElement('div');
      row.className = 'we-expect-draft-row';
      const badge = doc.createElement('span');
      badge.className = 'we-chip';
      badge.textContent = KIND_LABELS[currentDraftItems[i].kind] || currentDraftItems[i].kind;
      const inp = doc.createElement('input');
      inp.type = 'text';
      inp.className = 'text_pole';
      inp.value = currentDraftItems[i].text;
      inp.setAttribute('data-draft-idx', String(i));
      inp.addEventListener('input', () => {
        if (currentDraftItems !== rows) return;
        rows[i].text = inp.value;
        updateDiff();
      });
      const del = doc.createElement('button');
      del.type = 'button';
      del.className = 'menu_button menu_button_small';
      del.textContent = '移出草稿';
      del.addEventListener('click', () => {
        if (currentDraftItems !== rows) return;
        rows.splice(i, 1);
        updateDiff();
        showDraft(draft);
      });
      row.appendChild(badge);
      row.appendChild(inp);
      if (rows[i].kind === 'preference' && draft.preferences?.length) {
        const select = doc.createElement('select');
        select.className = 'text_pole we-expect-replace';
        select.setAttribute('aria-label', '新偏好采用方式');
        for (const item of [{id:'', text:'保留原偏好，另加一条'}, ...draft.preferences]) {
          const option = doc.createElement('option');
          option.setAttribute('value', item.id);
          option.textContent = item.id ? '替换「' + item.text + '」' : item.text;
          select.appendChild(option);
        }
        select.value = rows[i].replaceId || '';
        select.addEventListener('change', () => {
          if (currentDraftItems !== rows) return;
          rows[i].replaceId = select.value;
          updateDiff();
        });
        row.appendChild(select);
      }
      row.appendChild(del);
      els.draftBox.appendChild(row);
    }

    els.draftBox.hidden = false;
    updateDiff();
  }

  function renderItems(items = [], boundToken = activeRenderToken) {
    if (!els?.itemsList) return;
    els.itemsList.innerHTML = '';
    const doc = els.itemsList.ownerDocument;
    if (!items.length) {
      const empty = doc.createElement('div');
      empty.className = 'we-empty';
      empty.textContent = '（当前尚未设置期望，可完全留空）';
      els.itemsList.appendChild(empty);
      return;
    }

    // Read the progress snapshot ONCE per render and share across all badges.
    const snap = typeof progressSnapFn === 'function' ? progressSnapFn() : undefined;

    for (const item of items) {
      const row = doc.createElement('div');
      row.className = 'we-expect-item';
      row.setAttribute('data-expect-id', item.id);

      const meta = doc.createElement('div');
      meta.className = 'we-expect-item-meta';
      const kindChip = doc.createElement('span');
      kindChip.className = 'we-chip';
      kindChip.textContent = KIND_LABELS[item.kind] || item.kind;
      meta.appendChild(kindChip);

      if (typeof progressBadgeFn === 'function') {
        const pText = progressBadgeFn(item, snap);
        if (pText) {
          const pChip = doc.createElement('span');
          pChip.className = 'we-chip';
          pChip.textContent = pText;
          meta.appendChild(pChip);
        }
      }

      const txt = doc.createElement('span');
      txt.className = 'we-expect-item-text';
      txt.textContent = item.text;

      const actions = doc.createElement('div');
      actions.className = 'we-expect-item-actions';
      const editBtn = doc.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'menu_button menu_button_small';
      editBtn.setAttribute('data-expect-item-action', 'edit');
      editBtn.textContent = '修改';
      const delBtn = doc.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'menu_button menu_button_small';
      delBtn.setAttribute('data-expect-item-action', 'remove');
      delBtn.textContent = '删除';

      editBtn.addEventListener('click', () => {
        if (boundToken !== activeRenderToken) return;
        const inp = doc.createElement('input');
        inp.type = 'text';
        inp.className = 'text_pole';
        inp.value = item.text;
        const saveBtn = doc.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'menu_button menu_button_small we-btn-primary';
        saveBtn.textContent = '保存';
        const cancelBtn = doc.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'menu_button menu_button_small';
        cancelBtn.textContent = '取消';
        saveBtn.addEventListener('click', () => {
          if (boundToken !== activeRenderToken) return;
          handlers?.onUpdate?.(item.id, item.kind, inp.value, boundToken);
        });
        cancelBtn.addEventListener('click', () => {
          if (boundToken !== activeRenderToken) return;
          renderItems(items, boundToken);
        });
        txt.replaceWith?.(inp);
        if (!txt.replaceWith) {
          row.appendChild(inp);
        }
        actions.innerHTML = '';
        actions.appendChild(saveBtn);
        actions.appendChild(cancelBtn);
      });

      delBtn.addEventListener('click', () => {
        if (boundToken !== activeRenderToken) return;
        handlers?.onRemove?.(item.id, boundToken);
      });
      actions.appendChild(editBtn);
      actions.appendChild(delBtn);

      row.appendChild(meta);
      row.appendChild(txt);
      row.appendChild(actions);
      els.itemsList.appendChild(row);
    }
  }

  function render({ mode, channel, rawInput, manualKind, manualText, items, armed, sending, draft, renderToken } = {}) {
    if (!els) return;
    if (renderToken !== undefined) activeRenderToken = renderToken;
    if (els.smartBtn) els.smartBtn.setAttribute('aria-pressed', String(mode === 'smart'));
    if (els.manualBtn) els.manualBtn.setAttribute('aria-pressed', String(mode === 'manual'));
    if (els.smartWrap) els.smartWrap.hidden = mode !== 'smart';
    if (els.manualWrap) els.manualWrap.hidden = mode !== 'manual';
    if (els.channel && els.channel.value !== (channel || '')) els.channel.value = channel || '';
    if (els.raw && els.raw.value !== (rawInput || '')) els.raw.value = rawInput || '';
    if (els.manualKind && manualKind && els.manualKind.value !== manualKind) els.manualKind.value = manualKind;
    if (els.manualText && manualText !== undefined && els.manualText.value !== manualText) els.manualText.value = manualText;
    if (els.sendBtn) els.sendBtn.disabled = !armed || Boolean(sending);
    if (els.previewBtn) els.previewBtn.disabled = Boolean(sending);
    if (draft) showDraft(draft);
    else clearDraft();
    renderItems(items || [], activeRenderToken);
  }

  function mount(rootEl, nextHandlers = {}) {
    root = rootEl;
    handlers = nextHandlers;
    activeRenderToken = null;
    els = {
      smartBtn: q('#we-expect-mode-smart'),
      manualBtn: q('#we-expect-mode-manual'),
      smartWrap: q('#we-expect-smart-wrap'),
      manualWrap: q('#we-expect-manual-wrap'),
      raw: q('#we-expect-raw'),
      channel: q('#we-expect-channel'),
      previewBtn: q('#we-expect-preview'),
      sendBtn: q('#we-expect-send'),
      cancelBtn: q('#we-expect-cancel'),
      outPreview: q('#we-expect-out-preview'),
      cost: q('#we-expect-cost'),
      draftBox: q('#we-expect-draft'),
      adoptBtn: q('#we-expect-adopt'),
      manualKind: q('#we-expect-manual-kind'),
      manualText: q('#we-expect-manual-text'),
      manualAdd: q('#we-expect-manual-add'),
      itemsList: q('#we-expect-items'),
      status: q('#we-expect-status'),
    };
    if (!els.itemsList) return false;

    const on = (el, ev, fn) => {
      if (!el || bound.has(el)) return;
      el.addEventListener(ev, fn);
      bound.add(el);
    };
    on(els.smartBtn, 'click', () => handlers?.onMode?.('smart'));
    on(els.manualBtn, 'click', () => handlers?.onMode?.('manual'));
    on(els.raw, 'input', () => handlers?.onRawInput?.(els.raw.value));
    on(els.channel, 'change', () => handlers?.onChannel?.(els.channel.value));
    on(els.previewBtn, 'click', () => handlers?.onPreview?.());
    on(els.sendBtn, 'click', () => handlers?.onSend?.());
    on(els.cancelBtn, 'click', () => handlers?.onCancel?.());
    on(els.adoptBtn, 'click', () => handlers?.onAdopt?.(currentDraftItems, currentDraft));
    on(els.manualKind, 'change', () => handlers?.onManualDraft?.(els.manualKind.value, undefined));
    on(els.manualText, 'input', () => handlers?.onManualDraft?.(undefined, els.manualText.value));
    on(els.manualAdd, 'click', () => {
      const tok = activeRenderToken;
      const k = els.manualKind?.value || 'goal';
      const t = els.manualText?.value || '';
      const res = handlers?.onAdd?.(k, t, tok);
      if (res?.ok && els.manualText && activeRenderToken === tok) els.manualText.value = '';
    });

    clearTransient('');
    return true;
  }

  return {
    mount,
    render,
    setStatus,
    clearPreview,
    clearDraft,
    clearTransient,
    showPreview,
    showDraft,
    setProgressSnapshotReader: fn => { progressSnapFn = fn; },
    setProgressBadgeFormatter: fn => { progressBadgeFn = fn; },
    getDraftItems: () => (currentDraftItems ? currentDraftItems.map(x => ({ ...x })) : null),
  };
}
