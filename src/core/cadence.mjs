// Per-chat cursor. Floor indices identify duplicates, never elapsed turns.
export function syncCadence(store, length, every, epoch = 0) {
  const n = Math.max(1, Math.trunc(every) || 3);
  let q = store.cadence;
  // A different installation can have a different settings epoch. Keep the
  // imported cycle until an explicit reset from the panel removes it.
  const inherited=store.continuation?.version===1 && store.continuation.mode==='upgrade' && Number.isSafeInteger(q?.every) &&
    q.every>0 && Array.isArray(q.floors) && Number.isSafeInteger(q.through);
  if (!q || (!inherited && (q.every !== n || q.epoch !== epoch))) {
    q = store.cadence = { every:n, epoch, through:length-1, floors:[], cycle:0 };
  }
  if (q.through >= length) {
    const oldTurns=q.floors.length;
    q.through = length-1;
    q.floors = q.floors.filter(f => f < length);
    // Only a direct undo of the last boundary. Branch truncation alone is not a payment.
    if (q.floors.length!==oldTurns) delete q.undoneBoundary;
  }
  return q;
}

export function countReply(q, index, valid) {
  if (!Number.isInteger(index) || index < 0 || index <= q.through) return false;
  q.through = index;
  if (!valid || index === 0) return false;
  q.floors.push(index);
  if (q.floors.length % q.every) return false;
  if (q.floors.length===q.undoneBoundary) {delete q.undoneBoundary;return false;}
  q.cycle++;
  return true;
}

export function cadenceLabel(q) {
  const count = q.floors.length % q.every;
  return (count===0&&q.cycle>0?'下一周期进度 ':'当前进度 ') + count + '/' + q.every + '，' +
    (count === q.every-1 ? '下一次有效正文回复后检查推进' : '还需 ' + (q.every-count) + ' 次有效正文回复');
}

// Shared by the persistent dispatcher and the synchronous compatibility meter.
// Unknown usage is NOT a refund. A visible answer excludes hidden reasoning.
export function reconcileUsage({input,output}, usage) {
  const i=usage?.prompt_tokens ?? usage?.input_tokens ?? usage?.promptTokenCount;
  const o=usage?.completion_tokens ?? usage?.output_tokens ?? usage?.candidatesTokenCount;
  const t=usage?.total_tokens ?? usage?.totalTokenCount;
  const valid=x=>Number.isSafeInteger(x)&&x>=0;
  const bad=[i,o,t,usage?.thoughtsTokenCount].some(x=>x!=null && !valid(x));
  const exact=valid(i)&&valid(o)&&i+o>0&&!bad&&(!valid(t)||t>=i+o);
  const extra=valid(usage?.thoughtsTokenCount)?usage.thoughtsTokenCount:0;
  const actualIn=exact?i:Math.max(input,valid(i)?i:0);
  const actualOut=exact?Math.max(o+extra,(t||0)-i):Math.max(output,valid(o)?o+extra:0,(valid(t)?t:0)-actualIn);
  return {input:actualIn,output:actualOut,total:actualIn+actualOut,estimated:!exact,
    conflict:bad||valid(i)&&valid(o)&&valid(t)&&t<i+o+extra||actualIn>input||actualOut>output};
}

// Embedded callers can still pass a synchronous meter. In the plugin every
// channel uses the persistent service assembled by composeOperations.
export function createRequestMeter({ settings, day, save, limit = 0, automatic = false, current = () => true }) {
  const run = { calls:0, failed:0, selected:0, estimate:0, stopped:'' };
  const denied = msg => { run.stopped = msg; throw new Error(msg); };
  function begin(prompt, maxTokens) {
    if (run.stopped) denied(run.stopped);
    if (!current()) denied('聊天已切换或自动推进已关闭');
    const s = settings(), date = day();
    if (s.simDailyDate !== date) { s.simDailyDate=date; s.simDailyCount=0; }
    if (s.tokenDay?.date !== date) s.tokenDay={ date,input:0,output:0,total:0,unknown:0 };
    const daily=s.tokenDay;
    if (limit>0 && run.calls>=limit) denied('已达单次推进请求上限');
    if (s.simDailyCount >= s.simDailyLimit) denied('已达每日请求上限');
    if (automatic&&daily.conflict) denied('用量异常，自动请求已暂停');
    const input=(typeof TextEncoder!=='undefined'?new TextEncoder().encode(prompt).length:prompt.length*3)+64;
    const reserve=input+maxTokens;
    if (!Number.isSafeInteger(maxTokens)||maxTokens<=0||s.simInputLimit>0&&input>s.simInputLimit) denied('输入或输出上限不足');
    if (s.simCostLimit>0) denied('缺少可靠的计费账本');
    if (s.simTokenLimit>0 && daily.total+reserve > s.simTokenLimit) denied('今日 Token 预算不足以预留本次输入和最大输出');
    const stats=s.providerStats ||= {};
    run.calls++;
    s.simDailyCount++;
    stats.calls=(stats.calls||0)+1;
    daily.total+=reserve;
    save();
    let bill;
    return (ok, _result, usage) => {
      if (bill) return bill;
      bill=reconcileUsage({input,output:maxTokens},usage);
      if (!ok) {run.failed++; if (automatic) run.stopped='自动推进请求失败，本周期停止';}
      if (bill.conflict) daily.conflict=true;
      const key=ok?'ok':'fail';
      stats[key]=(stats[key]||0)+1;
      daily.total-=reserve;
      for (const obj of [daily,stats]) {
        for (const k of ['input','output','total']) obj[k]=(obj[k]||0)+bill[k];
        if (bill.estimated) obj.unknown=(obj.unknown||0)+1;
      }
      save();
      return bill;
    };
  }
  return { run, begin };
}
