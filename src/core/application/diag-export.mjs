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

const DETAILS = ['copy_detail','export_detail'];
const ACTION_SET = new Set([...EXPORT_ACTIONS,...DETAILS]);
const included = ['仅所选操作及其各次尝试','可能含人名、剧情、原文及剧透，请逐行核对','不会自动发送'];

const ACTION_META = Object.freeze({
  copy_detail: {title:'审核本次详情 · 含剧情',confirmLabel:'确认复制这份详情',categories:included},
  export_detail: {title:'审核本次详情 · 含剧情',confirmLabel:'确认下载这份详情',categories:included},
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

// A detailed share is a new, explicit action. Never look up another operation
// if this one expired. Neither safe exports nor getSafeTrace read this stream.
export function createDiagExportApp({ host, ui, viewUi = null, readDetails = () => null }) {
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
    const { safeTrace, selectIds, state } = readScoped();
    const options = listOperationOptions(safeTrace, selectIds).map(option=>{
      const last=readDetails(option.value)?.at(-1);
      const receipt=last?.rows.find(r=>r.kind==='graph' && r.floor!=null);
      if(!receipt)return option;
      const selected=receipt.swipe!=null?' · 稿 '+(receipt.swipe+1):'';
      return {...option,label:option.label+' · #'+receipt.floor+selected};
    });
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
      gap: state || (safeTrace ? 'fresh' : 'unavailable'),
      detailAvailable: !!vm && !!pick.selectId && !!readDetails(pick.selectId)?.some(a=>a.rows.length),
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

  function openPreview(action, explicitId) {
    if (!ACTION_SET.has(action)) return null;
    const detailed=DETAILS.includes(action);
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
    const pick = selectOperationById(safeTrace, selectIds, detailed ? explicitId : selectedInternalId);
    let selected=null;
    if(detailed){
      const attempts=explicitId && explicitId===pick.selectId && pick.op && readDetails(explicitId);
      if(!attempts?.some?.(a=>a.rows.length)||!host.isSameScope(token)){
        pending=null;
        ui?.clearPreview?.('原记录已失效或未捕获详情，请刷新后重新选择。');
        return null;
      }
      selected={operation:pick.op.operation,kind:pick.op.kind,historical:pick.isHistorical,
        attempts:attempts.map(a=>({attempt:a.attempt,omitted:a.dropped,
          status:pick.op.attempts[a.attempt-1]?.status,
          steps:a.rows,requests:pick.op.attempts[a.attempt-1]?.requests}))};
    }
    const traceHealth = safeTrace ? {
      truncated: Boolean(safeTrace.truncated),
      evictedCount: safeTrace.evictedCount ?? 0,
      droppedActiveCount: safeTrace.droppedActiveCount ?? 0,
      unlinkedCount: safeTrace.unlinkedCount ?? 0,
    } : null;
    const snapshot = projectDiagnosticSnapshot(raw);
    const stampNum = Number.isSafeInteger(host.nowMs?.()) ? host.nowMs() : Date.now();
    const body=selected && JSON.stringify({pluginVersion:snapshot.pluginVersion,installForm:snapshot.installForm,
      notice:'仅含已观察到的步骤。未记录不代表没有发生，请求参数不证明模型已收到。',selectedOperation:selected},null,2);
    const { previewText, payloadText, filename, operationView } = detailed ?
      {previewText:body,payloadText:body,filename:'world-engine-detail-'+stampNum+'.json',operationView:null} :
      buildPayload(action, snapshot, stampNum, pick, traceHealth);
    const meta = ACTION_META[action];
    const view = Object.freeze({
      token,
      action,
      title: meta.title,
      confirmLabel: meta.confirmLabel,
      categories: meta.categories,
      truncated: Boolean(snapshot.health.truncated || safeTrace?.truncated || collectFailed || selected?.attempts.some(a=>a.omitted)),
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

    if (snap.action === 'copy' || snap.action === 'copy_detail') {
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
        ui?.clearPreview?.(snap.action==='copy_detail'?'已复制审核过的详情。请只分享给信任的人。':'已复制安全诊断摘要（不含角色名、剧情、模型名或密钥）。');
        return { ok: true, code: 'copied' };
      }
      const code = res?.code === 'no_clipboard' || res?.code === 'denied' ? res.code : 'failed';
      ui?.showFallback?.(snap.payloadText, snap.action==='copy_detail'?'无法自动复制。以下为刚才审核的详情，含剧情。':COPY_FAIL_MESSAGES[code]);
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
      ui?.clearPreview?.(snap.action==='export_detail'?'已发起详情下载，文件可能包含剧情。':'已发起安全文件下载（请查看浏览器下载列表；不含任何私密内容）。');
      return { ok: true, code: 'initiated' };
    }
    ui?.showFallback?.(snap.payloadText, snap.action==='export_detail'?'无法直接下载。以下为审核过的详情，含剧情。':'当前环境不支持直接下载，以下为同一份安全内容，可手动复制保存。');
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
    viewUi?.clear?.(reason==='clear'?'cleared':reason==='chat-changed'?'switch':'fresh');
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
