// Pure domain view-model builder for D4 player-readable per-operation diagnosis.
// Only fixed contract labels may reach the view.
// Consumes strictly whitelisted D2/D3 operation trace objects; zero PII, deeply frozen.

import { DIAG_TRACE_SCHEMA } from '../contracts/diag-trace.mjs';
import { ADVANCE_DETAILS, GRAPH_HOLDS } from '../contracts/diag-export.mjs';

const KIND_LABELS = Object.freeze({
  story: '正文生成',
  swipe: '同楼重刷',
  regenerate: '重新生成',
  manual_advance: '手动推进',
  manual_sort: '期望整理',
  manual_action: '手动操作',
  preview: '只读预览',
  tool: '辅助工具请求',
  unknown: '操作',
});

const STATUS_LABELS = Object.freeze({
  active: '进行中',
  completed: '已完成',
  skipped: '已跳过',
  readonly: '只读检查',
  pending: '待后台回执',
  partial: '部分完成',
  failed: '未完成',
  stale: '已失效',
  unknown: '状态未知',
});

const STAGE_LABELS = Object.freeze({
  entry: '入口判别',
  source: '记忆来源与视角',
  mask: '防全知初检',
  final_check: '发送前末检',
  reply: '回复接收',
  graph: '建图解析与接收',
  advance: '后台推进',
  budget: '额度账目',
  persistence: '存档状态',
  revision: '撤销/恢复',
  unknown: '阶段',
});

const REASON_LABELS = Object.freeze({
  ...ADVANCE_DETAILS,
  none: '正常',
  ooc_discussion: '场外讨论模式',
  disabled: '功能已关闭',
  not_due: '未到周期',
  missing_source: '未见可识别简报',
  perspective_unresolved: '视角未定',
  budget_denied: '预算限制拒绝',
  budget_limit: '额度或计费依据不足',
  invalid_reply: '回复格式无效',
  chat_switched: '存档已切换',
  revision_withdrawn: '已撤销建图',
  stop_requested: '已请求停止',
  superseded: '本档状态已变化',
  unlinked: '未能关联具体操作',
  aux_request: '辅助工具请求透明放行',
  evicted: '旧记录已按上限淘汰',
  all_visible: '在场角色共同可见',
  unmatched_only: '未匹配到可靠事实',
  readonly_mode: '只读模式（未开实际改写）',
  no_graph: '当前未载入图谱',
  no_delta: '本轮未含建图块',
  held_revision: '选稿与建图依据不一致，未沿用旧块',
  ...GRAPH_HOLDS,
  json_error: '建图块 JSON 解析失败',
  memory_aborted: '私密记忆位置冲突，已取消生成',
  memory_stop_requested: '私密记忆冲突，已请求酒馆停止',
  memory_stop_unconfirmed: '私密记忆冲突，未能确认请求停止',
  memory_only: '仅内存更新',
  save_requested: '已请求宿主保存',
  save_confirmed: '已确认保存',
  save_failed: '写入失败',
  no_candidates: '无可用离场候选', not_selected: '该角色未入选，预留已释放',
  stale_source: '来源快照已过期',
  duplicate_source: '发现重复来源段',
  script_single_stage: '脚本单阶段检查',
  unknown: '原因未登记',
});

const REQ_PURPOSE_LABELS = Object.freeze({
  'world-analysis': '世界资料分析',
  'world-expect-sort': '世界期望整理',
  'world-director': '导演选角',
  'world-actor-sim': '角色演绎',
  'world-advance': '批量演绎',
  'world-deep-director': '深度导演选角',
  'world-deep-actor': '个人演绎',
  'world-deep-synth': '行动汇总',
  'world-compactor': '可选整理',
  'world-macro': '宏观更新',
  'history-backfill': '历史回填',
  'worldbook-fill': '世界书补漏',
  selftest: '连接测试',
  other: '副请求',
});

const REQ_STATE_LABELS = Object.freeze({
  reserved: '已预留（未发出）',
  sent: '已实发',
  denied: '已拒绝（未发出）',
  completed: '已回执',
  failed: '失败',
  cancelled: '已取消',
  stale: '已失效（保留账目）',
  pending: '待回执',
  unknown: '未知',
});

const PERSIST_LABELS = Object.freeze({
  memory_only: '图谱仅更新在内存中，将随酒馆下次正常保存落盘。',
  save_requested: '已请求宿主保存，尚未收到落盘回执。',
  confirmed: '已确认保存。',
  failed: '未能写入当前会话元数据，结果未落盘。',
  unknown: '保存状态未知。',
});

const UNKNOWN_NOTICE = '无法核实外部检索的内部过程、末检之后的修改或正文模型最终采用了哪些信息。';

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

const intOrNull = x => (Number.isSafeInteger(x) && x >= 0 ? x : null);

export function listOperationOptions(safeTrace, selectIds = null) {
  const ops = Array.isArray(safeTrace?.operations) ? safeTrace.operations : [];
  const options = [];
  for (let i = ops.length - 1; i >= 0; i--) {
    const op = ops[i];
    if (!op || !Number.isSafeInteger(op.operation)) continue;
    const kindLabel = KIND_LABELS[op.kind] || '操作';
    const statusLabel = STATUS_LABELS[op.status] || '未知';
    const stableId = Array.isArray(selectIds) && Number.isSafeInteger(selectIds[i]) ? selectIds[i] : op.operation;
    options.push({
      value: stableId,
      label: `第 ${op.operation} 次操作 · ${kindLabel} · ${statusLabel}${op.historical ? '（历史）' : ''}`,
    });
  }
  return options;
}

export function selectOperation(safeTrace, selectedOpNum = null) {
  const ops = Array.isArray(safeTrace?.operations) ? safeTrace.operations : [];
  if (!ops.length) return null;
  const target = Number.isSafeInteger(selectedOpNum) ? selectedOpNum : null;
  if (target !== null) {
    const found = ops.find(o => o && o.operation === target);
    if (found) return found;
  }
  return ops[ops.length - 1];
}

export function selectOperationById(safeTrace, selectIds = null, selectedId = null) {
  const ops = Array.isArray(safeTrace?.operations) ? safeTrace.operations : [];
  if (!ops.length) {
    if (Number.isSafeInteger(selectedId) && selectedId > 0) {
      return { status: 'evicted', op: null, selectId: null, isHistorical: false };
    }
    return { status: 'empty', op: null, selectId: null, isHistorical: false };
  }
  if (!Number.isSafeInteger(selectedId) || selectedId <= 0) {
    const lastIdx = ops.length - 1;
    const lastId = Array.isArray(selectIds) && Number.isSafeInteger(selectIds[lastIdx]) ? selectIds[lastIdx] : ops[lastIdx].operation;
    return { status: 'default', op: ops[lastIdx], selectId: lastId, isHistorical: ops[lastIdx].historical === true };
  }
  const idx = Array.isArray(selectIds)
    ? selectIds.indexOf(selectedId)
    : ops.findIndex(o => o && o.operation === selectedId);
  if (idx < 0) {
    return { status: 'evicted', op: null, selectId: null, isHistorical: false };
  }
  return {
    status: 'selected',
    op: ops[idx],
    selectId: selectedId,
    isHistorical: ops[idx].historical === true || idx < ops.length - 1,
  };
}

function describeCheckStage(st) {
  if (!st) return { line: '', step: '' };
  const label = st.kind === 'final_check' ? '发送前末检' : '发送前初检';
  if (st.reason === 'memory_aborted') {
    return {
      line: `${label}发现私密记忆位置冲突，已请求取消本次生成。`,
      step: `${label}：私密冲突已取消`,
    };
  }
  if (st.reason === 'memory_stop_requested') {
    return {
      line: `${label}发现私密记忆冲突，已请求酒馆停止（无法确认服务端是否已收到）。`,
      step: `${label}：私密冲突已请求停止`,
    };
  }
  if (st.reason === 'memory_stop_unconfirmed') {
    return {
      line: `${label}发现私密记忆冲突，未能确认请求是否停止，请核对重复注入。`,
      step: `${label}：停止未确认`,
    };
  }
  if (st.status === 'skipped') {
    const r = REASON_LABELS[st.reason] || '条件不适用';
    return { line: `${label}已跳过（${r}）。`, step: `${label}跳过（${r}）` };
  }
  if (st.reason === 'missing_source') {
    return {
      line: `${label}没有看到可识别的简报，可核对这轮的注入位置。`,
      step: `${label}未见简报`,
    };
  }
  if (st.status === 'readonly' || st.reason === 'readonly_mode') {
    const proposed = intOrNull(st.proposed) ?? 0;
    return {
      line: `当前只检查（未开实际改写），本轮拟修改 ${proposed} 处，实际修改 0 处。`,
      step: `只读检查（拟改 ${proposed} / 实改 0）`,
    };
  }
  const applied = intOrNull(st.applied) ?? 0;
  if (applied > 0) {
    return {
      line: `${label}已遮蔽 ${applied} 处受限内容，原聊天内容未改动。`,
      step: `${label}已遮蔽 ${applied} 处`,
    };
  }
  if (st.reason === 'unmatched_only') {
    const u = intOrNull(st.unmatched) ?? 0;
    return {
      line: `${label}看到了简报，其中 ${u} 句没有匹配到图谱里的可靠事实，未改写。`,
      step: `发现简报，${u} 句未匹配`,
    };
  }
  if (st.reason === 'all_visible') {
    const c = intOrNull(st.common) ?? 0;
    return {
      line: `${label}看到了简报，${c} 句在场角色共同可见，无需改写。`,
      step: `发现简报，${c} 句共同可见`,
    };
  }
  return {
    line: `${label}已完成，未做改写。`,
    step: `${label}未改`,
  };
}

function buildStageDetail(st) {
  const parts = [];
  if (st.reason && st.reason !== 'none') parts.push(REASON_LABELS[st.reason] || st.reason);
  if (st.unit === 'sentence') {
    const c = intOrNull(st.common);
    const u = intOrNull(st.unmatched);
    const r = intOrNull(st.restricted);
    if (c !== null) parts.push(`共同可见 ${c}`);
    if (u !== null) parts.push(`未匹配 ${u}`);
    if (r !== null) parts.push(`受限 ${r}`);
  }
  const proposed = intOrNull(st.proposed);
  const applied = intOrNull(st.applied);
  if (proposed !== null || applied !== null) {
    parts.push(`拟改 ${proposed ?? 0} / 实改 ${applied ?? 0}`);
  } else if (intOrNull(st.count) !== null) {
    parts.push(`数量 ${st.count}`);
  }
  if (intOrNull(st.audience) !== null && st.audience > 0) parts.push(`视角人数 ${st.audience}`);
  return parts.join(' · ') || '无附加明细';
}

function impactForAnomaly(stageKind, reason) {
  if (reason === 'chat_switched') return '旧尝试已失效，结果未套入新档；原已发请求账目照常保留。';
  if (reason === 'stop_requested') return '本次生成已按请求停止，未写入后续阶段。';
  if (reason === 'memory_aborted' || reason === 'memory_stop_requested' || reason === 'memory_stop_unconfirmed') {
    return '已拦截或尝试阻止带冲突私密记忆的请求，请核对重复注入来源。';
  }
  if (stageKind === 'graph') return '本次回复保留在聊天中，但本轮未新增图谱事实。';
  if (stageKind === 'advance') return '后台推进未应用，已发生的请求次数仍按原账保留。';
  if (stageKind === 'persistence') return '本轮写入未确认落盘，请核对酒馆保存状态。';
  return '后续依赖步骤可能未执行，已确认的前置步骤不受影响。';
}

export function buildOperationViewModel(op, attemptNum = null) {
  if (!op || typeof op !== 'object') return null;
  const attempts = Array.isArray(op.attempts) ? op.attempts : [];
  if (!attempts.length) return null;
  const att = (Number.isSafeInteger(attemptNum) ? attempts.find(a => a.attempt === attemptNum) : null)
    || attempts[attempts.length - 1];
  const stages = Array.isArray(att.stages) ? att.stages : [];
  const requests = Array.isArray(att.requests) ? att.requests : [];

  const kindLabel = KIND_LABELS[op.kind] || '操作';
  const statusLabel = STATUS_LABELS[op.status] || '状态未知';
  const header = `第 ${op.operation} 次操作 · ${kindLabel} · 尝试 ${att.attempt}`;

  const summaryLines = [];
  const timeline = [];
  let firstAnomaly = null;
  let lastConfirmed = '';

  const entryStage = stages.find(s => s.kind === 'entry');
  if (entryStage?.status === 'skipped') {
    summaryLines.push(`本轮已跳过（${REASON_LABELS[entryStage.reason] || '条件不适用'}），防全知检查与建图未执行。`);
    timeline.push(entryStage.reason === 'ooc_discussion' ? '场外讨论跳过' : '入口跳过');
    lastConfirmed = `已确认到：入口判别（${REASON_LABELS[entryStage.reason] || '已跳过'}）`;
  }

  // Prefer final_check when present, otherwise mask; show mask too when both ran with action.
  const maskStage = stages.find(s => s.kind === 'mask');
  const finalCheckStage = [...stages].reverse().find(s => s.kind === 'final_check');
  const primaryCheck = finalCheckStage || maskStage;
  if (maskStage && finalCheckStage && (maskStage.applied > 0 || maskStage.status === 'readonly' || maskStage.status === 'failed')) {
    const d1 = describeCheckStage(maskStage);
    if (d1.line) summaryLines.push(d1.line);
    if (d1.step) timeline.push(d1.step);
  }
  if (primaryCheck) {
    const d2 = describeCheckStage(primaryCheck);
    if (d2.line) summaryLines.push(d2.line);
    if (d2.step) timeline.push(d2.step);
  }

  const replyStage = stages.find(s => s.kind === 'reply');
  const graphStage = [...stages].reverse().find(s => s.kind === 'graph');
  if (graphStage) {
    if (graphStage.status === 'completed') {
      const cnt = intOrNull(graphStage.count) ?? 0;
      summaryLines.push(`${replyStage ? '回复已收到，' : ''}建图接收 ${cnt} 条。`);
      timeline.push(`建图接收 ${cnt} 条`);
    } else {
      const gr = REASON_LABELS[graphStage.reason] || '原因未登记';
      summaryLines.push(`${replyStage ? '回复已收到，' : ''}本轮未建图（${gr}）。`);
      timeline.push(`未建图（${gr}）`);
    }
  } else if (replyStage?.status === 'completed') {
    summaryLines.push('回复已收到。');
    timeline.push('收到回复');
  }

  const persistStage = [...stages].reverse().find(s => s.kind === 'persistence');
  if (persistStage?.persistence) {
    summaryLines.push(PERSIST_LABELS[persistStage.persistence] || PERSIST_LABELS.unknown);
    timeline.push(persistStage.persistence === 'memory_only' ? '仅内存更新' : `存档：${persistStage.persistence}`);
  }

  const advStage = [...stages].reverse().find(s => s.kind === 'advance');
  const budStage = [...stages].reverse().find(s => s.kind === 'budget');
  if (advStage) {
    const advCalls = intOrNull(budStage?.count);
    const callSuffix = advCalls !== null ? `；世界引擎额外请求 ${advCalls} 次。` : '。';
    if (advStage.status === 'completed' || advStage.status === 'partial') {
      const ev = intOrNull(advStage.count) ?? 0;
      summaryLines.push(`后台推进${advStage.status === 'partial' ? '部分完成' : '已应用'}，新增事件 ${ev} 条${callSuffix}`);
      timeline.push(`推进${advStage.status === 'partial' ? '部分完成' : '已应用'} ${ev} 条`);
    } else if (advStage.status === 'skipped') {
      const ar = REASON_LABELS[advStage.reason] || '条件未满足';
      summaryLines.push(`后台推进未执行（${ar}）${callSuffix}`);
      timeline.push(`推进未执行（${ar}）`);
    } else {
      const ar = REASON_LABELS[advStage.reason] || '未完成';
      summaryLines.push(`后台推进未完成（${ar}）${callSuffix}`);
      timeline.push(`推进未完成（${ar}）`);
    }
  }

  if ((op.kind === 'manual_sort' || op.kind === 'manual_action') && requests.length && !advStage) {
    const sent = requests.filter(r => r.sent === true).length;
    const label = REQ_PURPOSE_LABELS[requests[0].purpose] || '手动请求';
    summaryLines.push(`${label}，已发 ${sent} 次，已结算 ${requests.filter(r => r.settled).length} 次。`);
    timeline.push(`${label} · ${statusLabel}`);
    if (op.kind === 'manual_sort') summaryLines.push('这里只记录请求，期望是否生效取决于你是否确认采用。');
  }

  const revStage = [...stages].reverse().find(s => s.kind === 'revision');
  if (revStage) {
    const txt = revStage.reason === 'revision_withdrawn'
      ? '这一稿已撤销。原文仍保留，刷新不会重新建图。'
      : '已按本稿记录重新建图。';
    summaryLines.push(txt);
    timeline.push(revStage.reason === 'revision_withdrawn' ? '已撤销建图' : '已重新建图');
  }

  if (intOrNull(att.pendingRequestCount) > 0) {
    summaryLines.push(`正文已结束，后台仍有 ${att.pendingRequestCount} 项请求待回执。`);
    timeline.push(`后台待回执 ${att.pendingRequestCount} 项`);
  }

  if (att.status === 'stale') {
    firstAnomaly = {
      stageLabel: '会话作用域',
      reasonLabel: REASON_LABELS[att.reason] || '存档已切换',
      impact: impactForAnomaly('revision', att.reason || 'chat_switched'),
    };
  } else {
    for (const st of stages) {
      if (st.status === 'failed' ||
          st.reason === 'memory_aborted' || st.reason === 'memory_stop_requested' || st.reason === 'memory_stop_unconfirmed' ||
          st.reason === 'json_error' || st.reason === 'stop_requested') {
        firstAnomaly = {
          stageLabel: STAGE_LABELS[st.kind] || '阶段',
          reasonLabel: REASON_LABELS[st.reason] || '未完成',
          impact: impactForAnomaly(st.kind, st.reason),
        };
        break;
      }
    }
    if (!firstAnomaly && att.stopRequested) {
      firstAnomaly = {
        stageLabel: '生成流程',
        reasonLabel: REASON_LABELS.stop_requested,
        impact: impactForAnomaly('reply', 'stop_requested'),
      };
    }
  }

  if (!lastConfirmed && stages.length > 0) {
    const last = stages[stages.length - 1];
    lastConfirmed = `已确认到：${STAGE_LABELS[last.kind] || '阶段'}（${STATUS_LABELS[last.status] || '已记录'}）`;
  } else if (!lastConfirmed) {
    lastConfirmed = `已确认到：${statusLabel}`;
  }

  if (!summaryLines.length) {
    summaryLines.push(`当前状态：${statusLabel}（${REASON_LABELS[att.reason] || '正常'}）。`);
  }

  const stageRows = stages.map(st => ({
    stageLabel: STAGE_LABELS[st.kind] || '阶段',
    statusLabel: STATUS_LABELS[st.status] || '未知',
    detail: buildStageDetail(st),
  }));

  const requestRows = requests.map(r => ({
    seq: r.request,
    purposeLabel: REQ_PURPOSE_LABELS[r.purpose] || '副请求',
    stateLabel: REQ_STATE_LABELS[r.state] || '未知',
    sentLabel: r.sent === true ? '已实发' : '未实发',
    settledLabel: r.settled ? '已结算' : '未结算',
  }));

  return deepFreeze({
    schema: DIAG_TRACE_SCHEMA,
    operation: op.operation,
    attempt: att.attempt,
    kindLabel,
    status: att.status,
    statusLabel,
    hasAnomaly: Boolean(firstAnomaly),
    header,
    summaryLines,
    firstAnomaly,
    lastConfirmed,
    unknownNotice: UNKNOWN_NOTICE,
    timeline,
    stageRows,
    requestRows,
  });
}

export function formatOperationSummaryLines(vm, { isHistorical = false, selectionEvicted = false } = {}) {
  if (selectionEvicted) {
    return ['【选中操作已淘汰】此前手动选择的操作已超出队列上限被淘汰，未自动替换为其他操作，请重新选择。'];
  }
  if (!vm) return [];
  const scopeTag = isHistorical ? '（历史操作当时记录，与当前环境分开）' : '';
  const lines = [`【选中操作】${vm.header}（${vm.statusLabel}）${scopeTag}`];
  for (const l of vm.summaryLines || []) lines.push(l);
  if (vm.firstAnomaly) {
    lines.push(`首个异常：${vm.firstAnomaly.stageLabel} · ${vm.firstAnomaly.reasonLabel}（${vm.firstAnomaly.impact}）`);
  } else if (vm.lastConfirmed) {
    lines.push(vm.lastConfirmed);
  }
  return lines;
}
