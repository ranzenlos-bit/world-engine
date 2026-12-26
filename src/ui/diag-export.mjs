// Pure UI component for D1 safe diagnostic preview & fallback display.
// Strict layering: ZERO imports from core, host, network, or save layers.
// Renders every string via .textContent ONLY (never innerHTML with dynamic data).

export function createDiagExportUi() {
  let previewBox = null;
  let statusBox = null;
  let handlers = null;
  let activeToken = null;
  const boundRoots = new WeakSet();

  function mount(rootEl, nextHandlers) {
    if (!rootEl) return false;
    previewBox = rootEl.querySelector('#we-diag-preview-box');
    statusBox = rootEl.querySelector('#we-diag-status');
    handlers = nextHandlers || handlers;
    if (!previewBox || !statusBox) return false;
    if (!boundRoots.has(rootEl)) {
      boundRoots.add(rootEl);
    }
    return true;
  }

  function clearNode(node) {
    if (!node) return;
    if (typeof node.removeChild === 'function' && 'firstChild' in node) {
      while (node.firstChild) node.removeChild(node.firstChild);
    } else if (Array.isArray(node.childNodes)) {
      for (const child of node.childNodes) {
        if (child) child.parentNode = null;
      }
      node.childNodes.length = 0;
    } else {
      node.textContent = '';
    }
  }

  function setStatus(text, isWarn = false) {
    if (!statusBox) return;
    clearNode(statusBox);
    if (!text) return;
    const doc = statusBox.ownerDocument;
    const div = doc.createElement('div');
    div.className = isWarn ? 'we-warn' : 'we-note';
    div.textContent = String(text);
    statusBox.appendChild(div);
  }

  function showPreview(view) {
    if (!previewBox || !view) return;
    activeToken = view.token;
    clearNode(previewBox);
    setStatus('');

    const doc = previewBox.ownerDocument;
    const head = doc.createElement('div');
    head.className = 'we-report-head';

    const title = doc.createElement('span');
    title.className = 'we-chip we-chip-accent';
    title.textContent = String(view.title || '安全预览');
    head.appendChild(title);

    if (view.truncated) {
      const trunc = doc.createElement('span');
      trunc.className = 'we-chip we-chip-warn';
      trunc.textContent = '内容已按安全上限截断';
      head.appendChild(trunc);
    }
    if (view.projectionErrors > 0) {
      const pe = doc.createElement('span');
      pe.className = 'we-chip we-chip-warn';
      pe.textContent = `已跳过异常字段 ${view.projectionErrors} 项`;
      head.appendChild(pe);
    }
    previewBox.appendChild(head);

    const cat = doc.createElement('div');
    cat.className = 'we-note';
    const cats = Array.isArray(view.categories) ? view.categories.join('、') : '';
    cat.textContent = cats ? `本次分享包含：${cats}` : '本次分享仅含受控安全字段。';
    previewBox.appendChild(cat);

    const pre = doc.createElement('pre');
    pre.id = 'we-diag-preview-text';
    pre.className = 'we-box we-out-pre';
    pre.textContent = String(view.previewText || '');
    previewBox.appendChild(pre);

    const row = doc.createElement('div');
    row.className = 'we-row';

    const confirmBtn = doc.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.id = 'we-diag-confirm';
    confirmBtn.className = 'menu_button we-btn-primary';
    confirmBtn.textContent = String(view.confirmLabel || '确认');
    const boundToken = view.token;
    confirmBtn.addEventListener('click', () => {
      if (confirmBtn.disabled) return;
      confirmBtn.disabled = true;
      handlers?.onConfirm?.(boundToken);
    });

    const cancelBtn = doc.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.id = 'we-diag-cancel';
    cancelBtn.className = 'menu_button';
    cancelBtn.textContent = '取消';
    cancelBtn.addEventListener('click', () => {
      handlers?.onCancel?.();
    });

    row.appendChild(confirmBtn);
    row.appendChild(cancelBtn);
    previewBox.appendChild(row);
    previewBox.hidden = false;
  }

  function clearPreview(statusText = '') {
    activeToken = null;
    if (previewBox) {
      clearNode(previewBox);
      previewBox.hidden = true;
    }
    setStatus(statusText, false);
  }

  function showFallback(safeText, statusText) {
    activeToken = null;
    if (previewBox) {
      clearNode(previewBox);
      previewBox.hidden = true;
    }
    if (!statusBox) return;
    clearNode(statusBox);
    const doc = statusBox.ownerDocument;
    if (statusText) {
      const note = doc.createElement('div');
      note.className = 'we-warn';
      note.textContent = String(statusText);
      statusBox.appendChild(note);
    }
    const pre = doc.createElement('pre');
    pre.id = 'we-diag-fallback-text';
    pre.className = 'we-box we-out-pre';
    pre.textContent = String(safeText || '');
    statusBox.appendChild(pre);
  }

  function setConfirmDisabled(flag) {
    const btn = previewBox?.querySelector?.('#we-diag-confirm');
    if (btn) btn.disabled = Boolean(flag);
  }

  return {
    mount,
    showPreview,
    clearPreview,
    showFallback,
    setConfirmDisabled,
    getActiveToken: () => activeToken,
  };
}
