// The view receives counts, a storage indication and an opaque command only.
const labels = {
  'no-chat':'请先打开聊天。',
  'no-state':'本聊天暂无回填断点。',
  'no-provider':'副 API 未配置，请先配置副 API。不会改用主线。',
  preview:'当前是示例预览，无法写入。',
  unsupported:'图谱格式有待核对，已保留原记录。',
  unavailable:'资料不可用，请检查来源。未自动重试。',
  origin:'另一页可能正在回填，或本地版本无法核对。请先核对最新存档，当前仅可预览。',
  stale:'聊天、正文、资料或设置有变动，已停止，未接收过期结果。',
  rejected:'写入被拒绝，已停止。未接收的批次不记进度。',
  request:'有请求失败，未自动重试。已发送的请求可能计费。',
  invalid:'有回复不完整或格式无效，相关批次未记进度。',
  limit:'请求额度不足，已停止。',
  stopping:'正在停止，已发出的请求可能计费。',
  cancelled:'已停止，迟到的结果不会写入。已发出的请求可能计费。',
  running:'回填中…', complete:'本轮回填结束。',
  empty:'当前范围内已无待回填的新楼层。',
  unresolved:'有楼层无法确认正文，未记为已检查。',
  reset:'已重置本聊天的断点，已建图内容保留。',
};
const unresolved = n => n ? '另有 ' + n + ' 楼正文无法确认，未写入断点。' : '';
export function attachBackfill({ root, app, progress, refresh }) {
  const el = id => root.find('#we-bf-' + id);
  const options = () => ({
    mode:String(el('mode').val() || 'smart'),
    recentFloors:Number(el('recent').val() || 80),
    maxBatches:Number(el('max-batches').val() || 10),
    preferBaiBaiDigest:el('use-baibai').prop('checked') !== false,
  });
  const invalid = () => el('out').text('请核对扫描范围、资料来源和批数。每次可选 1 到 50 批。');
  const estimate = () => {
    if (app.view().running) return;
    const plan = app.preview(options());
    if (!plan) return invalid();
    el('recent-wrap').toggle(plan.mode === 'recent');
    el('warn').toggle(!!plan.warnFullTooLarge);
    const source = plan.hasBaiBaiSource
      ? (plan.baibaiDigestNodes ? '含柏宝书摘录 ' + plan.baibaiDigestNodes + ' 个节点' : '柏宝书摘录已回填')
      : plan.mode === 'smart'
        ? (plan.hasSummaryBlocks ? (plan.summaryBatchCount ? '含记忆总结 ' + plan.summaryBlockCount + ' 段' : '总结已回填') : '最近 60 楼')
        : '从第 ' + plan.rangeStartFloor + ' 楼起';
    el('out').text([
      '聊天共 ' + plan.totalChatFloors + ' 楼 · ' + source + ' · 已建图跳过 ' + plan.skippedBuiltFloors + ' 楼',
      plan.totalBatches ? '待回填 ' + plan.pendingFloors + ' 楼，共 ' + plan.totalBatches +
        ' 批。本次最多发 ' + plan.plannedBatches + ' 次副 API 请求。' : plan.unresolvedFloors ? '' : labels.empty,
      unresolved(plan.unresolvedFloors),
    ].filter(Boolean).join('\n'));
  };
  let painted = 0, unsubscribe, operation = 0;
  function paint(v) {
    operation = v.operation;
    const { running, acceptedBatches:n, limit } = v;
    el('run').prop('disabled', running).text(running ? '执行中…' : '开始 / 继续回填');
    el('stop').toggle(running).prop('disabled', v.status === 'stopping').text(v.status === 'stopping' ? '正在停止…' : '停止');
    for (const id of ['mode','recent','max-batches','use-baibai','plan']) el(id).prop('disabled', running);
    if (limit) el('prog').show().html(progress(n, limit, '已接收批次'));
    else el('prog').hide().empty();
    if (!operation) {
      el('out').text('先预估批次不会调用副 API。回填只更新当前聊天，酒馆保存前请勿刷新。');
      el('receipt').empty();
      return;
    }
    el('receipt').text([
      v.storage === 'memory' && '已应用，待酒馆保存。保存前刷新或切档可能丢失进度。',
      v.displayError && '上次界面刷新失败，已接收的结果仍然有效。',
    ].filter(Boolean).join('\n'));
    el('out').text([
      labels[v.status] || labels.unavailable,
      limit && ('已接收 ' + n + '/' + limit + ' 批 · 已发请求 ' + v.callsUsed + ' 次 · 剩余 ' + v.remainingBatches + ' 批'),
      n && ('新增事实 ' + v.factsAdded + ' · 角色 ' + v.actorsAdded + ' · 地点 ' + v.placesAdded + ' · 关系 ' + v.flagsAdded),
      v.failures && ('未接收 ' + v.failures + ' 批'),
      v.failures && v.diagnosis,
      unresolved(v.unresolved),
    ].filter(Boolean).join('\n'));
    if (!running && painted !== operation) {
      painted = operation;
      try { refresh(); }
      catch { el('receipt').text(el('receipt').text() + ' 界面刷新失败，请重新打开面板核对。'); }
    }
  }
  function submit(kind) {
    const command = app.prepare(options(), kind);
    if (!command) return invalid();
    app.dispatch(command).then(status => {
      if (status === 'no-chat' && !app.view().operation) el('out').text(labels[status]);
    });
  }
  for (const id of ['mode','recent','max-batches','use-baibai']) el(id).on('change', estimate);
  el('plan').on('click', estimate);
  el('run').on('click', () => submit('run'));
  el('stop').on('click', () => app.stop(operation));
  el('reset').on('click', () => submit('reset'));
  return {
    estimate,
    open() {
      unsubscribe ||= app.subscribe(paint);
      paint(app.view());
    },
    close() { unsubscribe?.(); unsubscribe = null; },
  };
}
