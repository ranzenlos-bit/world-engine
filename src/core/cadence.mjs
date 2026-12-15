// Per-chat cursor. Floor indices identify duplicates, never elapsed turns.
export function syncCadence(store, length, every, epoch = 0) {
  const n = Math.max(1, Math.trunc(every) || 3);
  let q = store.cadence;
  if (!q || q.every !== n || q.epoch !== epoch) {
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
  return '当前进度 ' + count + '/' + q.every + '，' +
    (count === q.every-1 ? '下一次有效正文回复后检查推进' : '还需 ' + (q.every-count) + ' 次有效正文回复');
}

// Reserve input bytes plus the output cap before sending. Never store the prompt.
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
    const bytes = str => typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(str).length : str.length*3;
    const inputCap = bytes(prompt)+64;
    const reserve = inputCap + maxTokens;
    if (s.simTokenLimit>0 && daily.total+reserve > s.simTokenLimit) denied('今日 Token 预算不足以预留本次输入和最大输出');
    const stats=s.providerStats ||= {};
    run.calls++;
    s.simDailyCount++;
    stats.calls=(stats.calls||0)+1;
    daily.total+=reserve;
    save();
    return (ok, result, usage) => {
      if (!ok) {run.failed++; if (automatic) run.stopped='自动推进请求失败，本周期停止';}
      const key=ok?'ok':'fail';
      stats[key]=(stats[key]||0)+1;
      const i=usage?.prompt_tokens ?? usage?.input_tokens ?? usage?.promptTokenCount;
      const o=usage?.completion_tokens ?? usage?.output_tokens ?? usage?.candidatesTokenCount;
      const total=usage?.total_tokens ?? usage?.totalTokenCount;
      const valid=x=>Number.isFinite(x)&&x>=0;
      const exact=valid(i)&&valid(o);
      const input=valid(i)?i:inputCap;
      const output=valid(o)?o:valid(total)&&valid(i)?Math.max(0,total-i):ok?bytes(result||''):maxTokens;
      const charge=valid(total)?total:input+output;
      daily.total+=charge-reserve;
      daily.input+=input;
      daily.output+=output;
      if (!exact) daily.unknown++;
      stats.input=(stats.input||0)+input;
      stats.output=(stats.output||0)+output;
      stats.total=(stats.total||0)+charge;
      if (!exact) stats.unknown=(stats.unknown||0)+1;
      save();
      return {input,output,total:charge,estimated:!exact};
    };
  }
  return { run, begin };
}
