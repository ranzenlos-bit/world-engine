// Pure UI module for D4 player-readable per-operation diagnosis card.
// Strict layering: ZERO imports from core, host, network, or save layers.
// Renders all text exclusively via textContent.

export function createDiagViewUi() {
  let box = null;
  let handlers = null;
  const boundRoots = new WeakSet();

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

  function mount(rootEl, nextHandlers) {
    if (!rootEl) return false;
    box = rootEl.querySelector('#we-diag-ops-box');
    handlers = nextHandlers || handlers;
    if (!box) return false;
    if (!boundRoots.has(rootEl)) {
      boundRoots.add(rootEl);
    }
    return true;
  }

  function render({ options = [], selectedOpNum = null, viewModel = null, selectionEvicted = false, traceHealth = null } = {}) {
    if (!box) return;
    clearNode(box);
    const doc = box.ownerDocument;

    const head = doc.createElement('div');
    head.className = 'we-card-head';
    const title = doc.createElement('h4');
    title.textContent = '按轮诊断';
    head.appendChild(title);

    if (traceHealth?.truncated) {
      const chip = doc.createElement('span');
      chip.className = 'we-chip we-chip-warn';
      chip.textContent = `已省略旧记录 ${traceHealth.evictedCount || 0} 条`;
      head.appendChild(chip);
    }
    box.appendChild(head);

    const bar = doc.createElement('div');
    bar.className = 'we-row';

    const select = doc.createElement('select');
    select.id = 'we-diag-op-select';
    select.className = 'text_pole';
    if (!options.length) {
      const opt = doc.createElement('option');
      opt.value = '';
      opt.textContent = '暂无操作记录';
      select.appendChild(opt);
      select.disabled = true;
    } else {
      for (const item of options) {
        const opt = doc.createElement('option');
        opt.value = String(item.value);
        opt.textContent = String(item.label);
        if (item.value === selectedOpNum) opt.selected = true;
        select.appendChild(opt);
      }
      select.value = selectedOpNum != null ? String(selectedOpNum) : String(options[0].value);
      select.addEventListener('change', () => {
        const n = Number(select.value);
        if (Number.isSafeInteger(n) && n > 0) handlers?.onSelect?.(n);
      });
    }

    const refreshBtn = doc.createElement('button');
    refreshBtn.type = 'button';
    refreshBtn.id = 'we-diag-op-refresh';
    refreshBtn.className = 'menu_button';
    refreshBtn.textContent = '刷新';
    refreshBtn.addEventListener('click', () => {
      handlers?.onRefresh?.();
    });

    bar.appendChild(select);
    bar.appendChild(refreshBtn);
    box.appendChild(bar);

    if (selectionEvicted) {
      const warn = doc.createElement('div');
      warn.id = 'we-diag-op-evicted';
      warn.className = 'we-warn';
      warn.textContent = '此前手动选择的操作已超出队列上限被淘汰，未自动替换为其他操作，请从上方下拉框重新选择。';
      box.appendChild(warn);
      return;
    }

    if (!viewModel) {
      const empty = doc.createElement('div');
      empty.id = 'we-diag-op-empty';
      empty.className = 'we-empty';
      empty.textContent = '（暂无按轮记录，发起一次对话或推进后可在此查看）';
      box.appendChild(empty);
      return;
    }

    const card = doc.createElement('div');
    card.id = 'we-diag-op-summary';

    const headerRow = doc.createElement('div');
    headerRow.id = 'we-diag-op-header';
    headerRow.className = 'we-report-head';
    const headerText = doc.createElement('span');
    headerText.className = 'we-chip we-chip-accent';
    headerText.textContent = String(viewModel.header || '');
    const statusChip = doc.createElement('span');
    statusChip.className = viewModel.hasAnomaly ? 'we-chip we-chip-warn' : 'we-chip we-chip-ok';
    statusChip.textContent = String(viewModel.statusLabel || '');
    headerRow.appendChild(headerText);
    headerRow.appendChild(statusChip);
    card.appendChild(headerRow);

    const conclusions = doc.createElement('div');
    conclusions.id = 'we-diag-op-conclusions';
    for (const line of viewModel.summaryLines || []) {
      const p = doc.createElement('div');
      p.textContent = String(line);
      conclusions.appendChild(p);
    }
    card.appendChild(conclusions);

    if (viewModel.firstAnomaly) {
      const anom = doc.createElement('div');
      anom.id = 'we-diag-op-anomaly';
      anom.className = 'we-warn';
      anom.textContent = `首个异常：${viewModel.firstAnomaly.stageLabel} · ${viewModel.firstAnomaly.reasonLabel}。${viewModel.firstAnomaly.impact}`;
      card.appendChild(anom);
    } else if (viewModel.lastConfirmed) {
      const okNote = doc.createElement('div');
      okNote.id = 'we-diag-op-confirmed';
      okNote.className = 'we-note';
      okNote.textContent = String(viewModel.lastConfirmed);
      card.appendChild(okNote);
    }

    const unk = doc.createElement('div');
    unk.id = 'we-diag-op-unknown';
    unk.className = 'we-hint';
    unk.textContent = String(viewModel.unknownNotice || '');
    card.appendChild(unk);

    const details = doc.createElement('details');
    details.id = 'we-diag-op-details';
    const summary = doc.createElement('summary');
    summary.textContent = `展开详细阶段（${(viewModel.stageRows || []).length} 步）`;
    details.appendChild(summary);

    for (const row of viewModel.stageRows || []) {
      const item = doc.createElement('div');
      item.className = 'we-note';
      item.textContent = `[${row.stageLabel}] ${row.statusLabel} · ${row.detail}`;
      details.appendChild(item);
    }
    for (const req of viewModel.requestRows || []) {
      const item = doc.createElement('div');
      item.className = 'we-note';
      item.textContent = `[副请求 #${req.seq}] ${req.purposeLabel} · ${req.sentLabel || '状态未知'} · ${req.stateLabel} · ${req.settledLabel}`;
      details.appendChild(item);
    }

    card.appendChild(details);
    box.appendChild(card);
  }

  function clear() {
    render({ options: [], selectedOpNum: null, viewModel: null, traceHealth: null });
  }

  return {
    mount,
    render,
    clear,
  };
}
