// Only an explicit single-floor inspection may display prepared story text.
const labels = {
  numbers:'请填写楼号，例如 619、621、623 或 619-623。范围从小到大，最多 50 楼，输入不超过 512 字。',
  'no-chat':'请先打开聊天。',
  'no-state':'本聊天暂无回填断点。',
  'no-provider':'副 API 未配置，请先配置副 API。不会改用主线。',
  preview:'当前是示例预览，无法写入。',
  unsupported:'图谱格式有待核对，已保留原记录。',
  unavailable:'资料不可用，请检查来源。未自动重试。',
  origin:'暂时无法核对写入权限，请检查当前聊天和浏览器存储。当前仅可预览。',
  stale:'聊天、正文、资料或设置有变动，已停止，未接收过期结果。',
  rejected:'写入被拒绝，已停止。未接收的批次不记进度。',
  request:'有请求失败，未自动重试。已发送的请求可能计费。',
  invalid:'有回复不完整或格式无效，相关批次未记进度。',
  limit:'已暂停后续请求，请核对设置和用量。',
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
  const exact = () => el('mode').val() === 'floors';
  const input = () => String(el('floors').val() || '').trim();
  let ticket, conflicts, repair, generation=0;
  function forgetProof(){
    repair=null;
    el('proof').text('');
    el('fix').prop('disabled',true).prop('hidden',true);
    el('inspect').prop('disabled',false);
  }
  function discard(){
    generation++;
    ticket=conflicts=null;
    forgetProof();
    el('conflict').empty();
    el('review').prop('hidden',true);
  }
  const why = new Map(Object.entries({
    range:'本档没有这楼',player:'玩家发言',empty:'没有可确认的剧情正文',size:'整楼超出副 API 输入上限，不会截断发送',
    other:'系统或非剧情消息',system:'酒馆标为系统或隐藏。若是剧情，取消隐藏后再预览',hidden:'本楼已隐藏，取消隐藏后再预览',
    service:'工具或辅助消息',discussion:'本楼是场外讨论',paired:'上一条玩家发言是场外讨论',branch:'属于另一条时间线',
    muted:'本楼建图已撤销',pending:'选稿尚未完成或已经停止',swipe:'当前显示的正文和所选稿不一致，请先确认选稿',
    scene:'导演舱分镜可能被旧版误标为场外，可在下方核对正文',
    held:'建图依据有冲突，可在下方单独核对',changed:'正文或选稿已变化，请先核对当前稿',
    unseeded:'还没有可核对的选稿，重载聊天后再预览',selection:'暂时无法确认选稿',
    confirmed:'本楼已接收建图结果，可能只更新了位置或关系',recorded:'本楼已有图谱记录',
    checked:'已检查过，可能没有提取到新事件',done:'已建图或已检查',
  }));
  const options = () => exact() ? {mode:'floors',floors:input()} : ({
    mode:String(el('mode').val() || 'smart'),
    recentFloors:Number(el('recent').val() || 80),
    maxBatches:Number(el('max-batches').val() || 10),
    preferBaiBaiDigest:el('use-baibai').prop('checked') !== false,
  });
  const invalid = () => el('out').text('请核对扫描范围、资料来源和批数。每次可选 1 到 50 批。');
  function layout() {
    const single=exact(), running=app.view().running;
    el('floor-wrap').toggle(single);
    el('legacy').toggle(!single);
    el('reset').toggle(!single);
    if(single)el('warn').hide();
    el('plan').text(single?'免费预览':'预估批次（0 调用）');
    el('run').toggle(!single||!!ticket||running).text(running?'执行中…':!single?'开始 / 继续回填':
      ticket?'确认补图 · 最多 '+ticket.count+' 次':'确认补图');
  }
  function clear() {
    discard();
    el('floors').val('');
    if(!app.view().running){
      el('out').empty();
      el('receipt').empty();
      el('prog').hide();
    }
    layout();
  }
  function changed() {
    discard();
    if(app.view().running)return;
    layout();
    el('prog').hide();
    el('out').text(exact()?'输入楼号后点「免费预览」，先看看哪些楼能补。':'');
    if(!exact())estimate();
  }
  function review() {
    if(app.view().running)return;
    discard();
    if(!exact())return estimate();
    const command=input() && app.prepare(options());
    const plan=command?app.review(command):{error:'numbers'};
    if(!plan||plan.error){
      el('out').text(labels[plan?.error]||labels.unavailable);
    }else{
      const count=plan.plannedBatches;
      if(count)ticket={command,value:input(),count};
      const held=plan.skipped.filter(x=>(x.detail==='held'||x.detail==='scene')&&Number.isSafeInteger(x.floor)&&x.floor>=0).map(x=>x.floor);
      const scene=plan.skipped.some(x=>x.detail==='scene');
      if(held.length){
        el('review').find('label').text(scene?'单独核对楼层':'核对建图冲突');
        el('conflict').attr('aria-label',scene?'待核对楼层':'冲突楼层');
        conflicts={command,value:input(),held};
        el('conflict').html(held.map(i=>'<option value="'+i+'">第 '+i+' 楼</option>').join('')).val(String(held[0]));
        el('review').prop('hidden',false);
      }
      el('out').text([
        count?'可补 '+count+' 楼 · 最多请求副 API '+count+' 次':scene?'请在下方选择楼层，点「核对这楼」。确认前不会发送。':held.length?'冲突楼层需要单独核对，尚未发送请求。':'没有可补的楼层，不会发出请求。',
        ...plan.selected.map(x=>'#'+x.floor+' · '+x.characters+' 字'),
        ...plan.skipped.map(x=>'跳过 #'+x.floor+' · '+(why.get(x.detail)||why.get(x.reason)||'无法确认')),
        count?'只更新本档图谱。补完请等酒馆正常保存后再切档。':'',
      ].filter(Boolean).join('\n'));
    }
    layout();
  }
  function chosen(){
    if(!conflicts||!exact()||conflicts.value!==input()||app.view().running)return;
    const key=el('conflict').val();
    return conflicts.held.find(i=>String(i)===key);
  }
  function inspect(){
    const floor=chosen();
    if(floor===undefined||repair)return;
    // Switching to manual review revokes the separate, ordinary batch button.
    ticket=null;
    layout();
    const proposal=app.prepareRepair(conflicts.command,floor);
    if(proposal?.error||!proposal?.command||proposal.floor!==floor||
       typeof proposal.body!=='string'||!proposal.body.trim()){
      el('proof').text('第 '+floor+' 楼 · '+(proposal?.error||labels.stale));
      return;
    }
    el('proof').text([
      '第 '+floor+' 楼 · 选稿编号 '+proposal.swipe,
      proposal.reason,
      '核对免费。确认后只发送下方这一楼的正文，最多调用副 API 1 次，可能收费。',
      '只写入本档图谱，不改聊天原文。请核对正文后再确认。',
      '',proposal.body,
    ].join('\n'));
    repair={floor,command:proposal.command};
    el('inspect').prop('disabled',true);
    el('fix').prop('hidden',false).prop('disabled',false);
  }
  const estimate = () => {
    if (app.view().running) return;
    if(exact())return;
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
    if((ticket||conflicts)&&(v.running||v.operation!==operation))discard();
    operation = v.operation;
    const { running, acceptedBatches:n, limit } = v;
    el('run').prop('disabled', running);
    layout();
    el('stop').toggle(running).prop('disabled', v.status === 'stopping').text(v.status === 'stopping' ? '正在停止…' : '停止');
    for (const id of ['mode','recent','max-batches','use-baibai','floors','plan']) el(id).prop('disabled', running);
    if (limit) el('prog').show().html(progress(n, limit, '已接收批次'));
    else el('prog').hide().empty();
    if (!operation) {
      el('out').text(exact()?'输入楼号后点「免费预览」，先看看哪些楼能补。':'先预估批次不会调用副 API。回填只更新当前聊天，酒馆保存前请勿刷新。');
      el('receipt').empty();
      return;
    }
    el('receipt').text([
      v.storage === 'memory' && '已应用，待酒馆保存。保存前刷新或切档可能丢失进度。',
      v.displayError && '上次界面刷新失败，已接收的结果仍然有效。',
    ].filter(Boolean).join('\n'));
    const pending=v.sentBatches-n-v.failures;
    el('out').text([
      v.status==='origin'&&v.originHint ? v.originHint+' 当前仅可预览。' :
        v.status==='limit'&&v.stopReason ? v.stopReason+'，已停止。' : labels[v.status] || labels.unavailable,
      limit && ('本次已接收 ' + n + '/' + limit + ' 批 · 已发请求 ' + v.callsUsed + ' 次'),
      limit && ['已发未接收 '+v.failures+' 批',pending>0&&('处理中 '+pending+' 批'),
        '本次未发 '+(limit-v.sentBatches)+' 批',v.deferredBatches&&('本次范围外 '+v.deferredBatches+' 批')].filter(Boolean).join(' · '),
      limit && ('全部剩余 ' + v.remainingBatches + ' 批'+(v.failures?'（含已发未接收）':'')),
      n && ('新增事实 ' + v.factsAdded + ' · 角色 ' + v.actorsAdded + ' · 地点 ' + v.placesAdded + ' · 关系 ' + v.flagsAdded),
      v.failures && v.diagnosis,
      unresolved(v.unresolved),
    ].filter(Boolean).join('\n'));
    if (!running && painted !== operation) {
      painted = operation;
      try { refresh(); }
      catch { el('receipt').text(el('receipt').text() + ' 界面刷新失败，请重新打开面板核对。'); }
    }
  }
  function dispatch(command){
    discard();
    const token=generation;
    layout();
    if (!command) return invalid();
    app.dispatch(command).then(status => {
      if(token!==generation)return;
      if (status==='stale'||(status==='no-chat'&&!app.view().operation)) el('out').text(labels[status]);
      layout();
    });
  }
  function submit(kind) {
    if(exact()&&(kind!=='run'||app.view().running||!ticket||ticket.value!==input()))return;
    dispatch(exact()?ticket.command:app.prepare(options(),kind));
  }
  for (const id of ['mode','recent','max-batches','use-baibai']) el(id).on('change', changed);
  el('floors').on('input', changed);
  el('floors').on('change', changed);
  el('conflict').on('change',forgetProof);
  el('inspect').on('click',inspect);
  el('fix').on('click',()=>{
    if(repair&&chosen()===repair.floor)dispatch(repair.command);
  });
  el('cancel').on('click',changed);
  el('plan').on('click', review);
  el('run').on('click', () => submit('run'));
  el('stop').on('click', () => app.stop(operation));
  el('reset').on('click', () => submit('reset'));
  return {
    estimate,clear,
    open() {
      discard();
      unsubscribe ||= app.subscribe(paint);
      paint(app.view());
    },
    close() { discard();unsubscribe?.(); unsubscribe = null; },
  };
}
