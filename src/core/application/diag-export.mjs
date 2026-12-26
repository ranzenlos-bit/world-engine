// Application coordinator for D1/D4/R1 diagnostic safe preview, stable selection,
// and atomic one-shot confirm lifecycle.
// Strict layering: imports ONLY contracts/diag-export, domain/diag-export, domain/diag-view.

import {
  EXPORT_ACTIONS,
  DIAG_CATEGORIES,
  LOG_CATEGORIES,
} from '../contracts/diag-export.mjs';
import {
  projectDiagnosticSnapshot,
  formatDiagnosticSummary,
  formatDiagnosticJson,
  formatSafeLogsJson,
} from '../domain/diag-export.mjs';
import {
  listOperationOptions,
  selectOperationById,
  buildOperationViewModel,
  formatOperationSummaryLines,
} from '../domain/diag-view.mjs';

const ACTION_SET = new Set(EXPORT_ACTIONS);

const ACTION_META = Object.freeze({
  copy: {
    title: '安全预览 · 复制诊断摘要',
    confirmLabel: '确认复制安全摘要',
    categories: DIAG_CATEGORIES,
  },
  export_diag: {
    title: '安全预览 · 导出完整诊断包',
    confirmLabel: '确认下载诊断包',
    categories: DIAG_CATEGORIES,
  },
  export_log: {
    title: '安全预览 · 导出安全日志',
    confirmLabel: '确认下载安全日志',
    categories: LOG_CATEGORIES,
  },
});

const COPY_FAIL_MESSAGES = Object.freeze({
  no_clipboard: '当前环境不支持自动复制，以下为同一份安全内容，可长按或全选手动复制。',
  denied: '剪贴板权限被拒绝，以下为同一份安全内容，可长按或全选手动复制。',
  failed: '未能写入剪贴板，以下为同一份安全内容，可长按或全选手动复制。',
});

export function createDiagExportApp({ host, ui, viewUi = null }) {
  let gen = 0;
  let pending = null;
  let selectedInternalId = null;
  const consumedTokens = new WeakSet();

  function readScoped() {
    try {
      const s = host.readScopedTrace?.();
      if (s && typeof s === 'object' && s.safeTrace) return s;
    } catch { /* ignore */ }
    try {
      const plain = host.readSafeTrace?.();
      if (plain) return { safeTrace: plain, selectIds: null };
    } catch { /* ignore */ }
    return { safeTrace: null, selectIds: null };
  }

  function buildPayload(action, snapshot, stampNum, pick, traceHealth) {
    const selectionEvicted = pick.status === 'evicted';
    const selectedOp = selectionEvicted ? null : pick.op;
    const isHistorical = Boolean(pick.isHistorical);
    const vm = selectedOp ? buildOperationViewModel(selectedOp) : null;
    if (action === 'copy') {
      const opLines = selectionEvicted || vm
        ? formatOperationSummaryLines(vm, { isHistorical, selectionEvicted })
        : null;
      const summary = formatDiagnosticSummary(snapshot, opLines, { isHistorical, selectionEvicted });
      return { previewText: summary, payloadText: summary, filename: '', operationView: vm };
    }
    if (action === 'export_log') {
      const timeline = vm ? { operation: vm.operation, attempt: vm.attempt, steps: vm.timeline } : null;
      const json = formatSafeLogsJson(snapshot, timeline);
      return { previewText: json, payloadText: json, filename: `world-engine-logs-${stampNum}.json`, operationView: vm };
    }
    const selectionMeta = selectionEvicted
      ? { evicted: true }
      : (selectedOp ? { isHistorical } : null);
    const json = formatDiagnosticJson(snapshot, selectedOp, traceHealth, selectionMeta);
    return { previewText: json, payloadText: json, filename: `world-engine-diag-${stampNum}.json`, operationView: vm };
  }

  function refreshOperations() {
    if (!viewUi) return null;
    const { safeTrace, selectIds } = readScoped();
    const options = listOperationOptions(safeTrace, selectIds);
    const pick = selectOperationById(safeTrace, selectIds, selectedInternalId);
    const selectionEvicted = pick.status === 'evicted';
    const vm = !selectionEvicted && pick.op ? buildOperationViewModel(pick.op) : null;
    const traceHealth = safeTrace ? {
      truncated: Boolean(safeTrace.truncated),
      evictedCount: safeTrace.evictedCount ?? 0,
      unlinkedCount: safeTrace.unlinkedCount ?? 0,
    } : null;
    viewUi.render?.({
      options,
      selectedOpNum: selectionEvicted ? null : (pick.selectId ?? null),
      viewModel: vm,
      selectionEvicted,
      traceHealth,
    });
    return vm;
  }

  function selectOp(selectId) {
    selectedInternalId = Number.isSafeInteger(selectId) && selectId > 0 ? selectId : null;
    return refreshOperations();
  }

  function openPreview(action) {
    if (!ACTION_SET.has(action)) return null;
    gen++;
    const token = host.captureScope(gen);
    let raw = null;
    let collectFailed = false;
    try {
      raw = host.collectRawInput();
    } catch {
      collectFailed = true;
      raw = {};
    }
    const scoped = raw?.scopedTrace?.safeTrace
      ? raw.scopedTrace
      : (raw?.safeTrace ? { safeTrace: raw.safeTrace, selectIds: null } : readScoped());
    const safeTrace = scoped?.safeTrace || null;
    const selectIds = scoped?.selectIds || null;
    const pick = selectOperationById(safeTrace, selectIds, selectedInternalId);
    const traceHealth = safeTrace ? {
      truncated: Boolean(safeTrace.truncated),
      evictedCount: safeTrace.evictedCount ?? 0,
      droppedActiveCount: safeTrace.droppedActiveCount ?? 0,
      unlinkedCount: safeTrace.unlinkedCount ?? 0,
    } : null;
    const snapshot = projectDiagnosticSnapshot(raw);
    const stampNum = Number.isSafeInteger(host.nowMs?.()) ? host.nowMs() : Date.now();
    const { previewText, payloadText, filename, operationView } = buildPayload(action, snapshot, stampNum, pick, traceHealth);
    const meta = ACTION_META[action];
    const view = Object.freeze({
      token,
      action,
      title: meta.title,
      confirmLabel: meta.confirmLabel,
      categories: meta.categories,
      truncated: Boolean(snapshot.health.truncated || safeTrace?.truncated || collectFailed),
      projectionErrors: snapshot.health.projectionErrors + (collectFailed ? 1 : 0),
      previewText,
      payloadText,
      filename,
      snapshot,
      operationView,
    });
    pending = view;
    ui?.showPreview?.(view);
    return view;
  }

  async function confirm(token) {
    if (!token || typeof token !== 'object') {
      return { ok: false, code: 'stale' };
    }
    // Atomic one-shot guard: a second click or stale button replay MUST exit
    // synchronously before any await or side effect.
    if (consumedTokens.has(token)) {
      return { ok: false, code: 'already_consumed' };
    }
    if (!pending || token !== pending.token || !host.isSameScope(token)) {
      pending = null;
      gen++;
      ui?.clearPreview?.('当前存档或状态已变化，旧预览已失效，请重新点击导出或复制。');
      return { ok: false, code: 'stale' };
    }
    consumedTokens.add(token);
    const snap = pending;
    pending = null;
    const actionGen = ++gen;
    ui?.setConfirmDisabled?.(true);

    if (snap.action === 'copy') {
      let res;
      try {
        res = await host.copyText(snap.payloadText);
      } catch {
        res = { ok: false, code: 'failed' };
      }
      if (gen !== actionGen || !host.isSameScope(snap.token)) {
        return { ok: false, code: 'stale' };
      }
      if (res?.ok) {
        ui?.clearPreview?.('已复制安全诊断摘要（不含角色名、剧情、模型名或密钥）。');
        return { ok: true, code: 'copied' };
      }
      const code = res?.code === 'no_clipboard' || res?.code === 'denied' ? res.code : 'failed';
      ui?.showFallback?.(snap.payloadText, COPY_FAIL_MESSAGES[code]);
      return { ok: false, code };
    }

    let dlRes;
    try {
      dlRes = host.downloadJson(snap.filename, snap.payloadText);
    } catch {
      dlRes = { ok: false, code: 'unavailable' };
    }
    if (gen !== actionGen || !host.isSameScope(snap.token)) {
      return { ok: false, code: 'stale' };
    }
    if (dlRes?.ok) {
      ui?.clearPreview?.('已发起安全文件下载（请查看浏览器下载列表；不含任何私密内容）。');
      return { ok: true, code: 'initiated' };
    }
    ui?.showFallback?.(snap.payloadText, '当前环境不支持直接下载，以下为同一份安全内容，可手动复制保存。');
    return { ok: false, code: 'unavailable' };
  }

  function cancel() {
    if (!pending) {
      ui?.clearPreview?.('');
      return;
    }
    gen++;
    pending = null;
    ui?.clearPreview?.('已取消分享，未执行导出或复制。');
  }

  function invalidate(reason = 'switch') {
    gen++;
    selectedInternalId = null;
    const hadPending = Boolean(pending);
    pending = null;
    viewUi?.clear?.();
    if (reason === 'clear') {
      ui?.clearPreview?.(hadPending ? '已清空日志与旧预览。' : '已清空日志。');
    } else if (hadPending) {
      ui?.clearPreview?.('存档已切换，旧分享预览已失效。');
    } else {
      ui?.clearPreview?.('');
    }
  }

  return {
    openPreview,
    confirm,
    cancel,
    invalidate,
    refreshOperations,
    selectOperation: selectOp,
    getPending: () => pending,
  };
}
