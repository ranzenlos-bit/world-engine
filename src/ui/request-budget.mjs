// Amounts are local estimates from a declared ceiling, never provider invoices.
export function summary(s,date,index){
  const d=s.tokenDay?.date===date?s.tokenDay:null;
  const status=s.budgetStatus?.date===date?s.budgetStatus:null;
  const pending=status?.reserved;
  const money=d?.unpriced?'有未定价请求，无法确定总金额':
    d?.calls?'按填写的单价估算 '+(d.cost/1e6).toFixed(6)+' 元':'尚未发送';
  return [
    ['已发与预留',(d?.calls||0)+' / '+s.simDailyLimit+' 次，另预留 '+(pending?.calls||0)+' 次'],
    ['今日用量',(d?.total||0)+' Token，另预留 '+(pending?.total||0)+(d?.unknown?'，含 '+d.unknown+' 笔估算':'')],
    ['今日费用',money+(s.simCostLimit?'，预算 '+s.simCostLimit/1e6+' 元':'')],
    ...(status?.blocked?.[index]?[['用量异常','此配置今日暂停自动请求，请核对服务商账单']]:[]),
  ];
}
// The automatic cycle and the last attempt have different lifetimes.
// A manual check can cost a request even when there was nobody to act.
export function cycleLine(last) {
  if(!last)return '';
  const n=x=>Number.isSafeInteger(x)&&x>=0?x:'?';
  const status=last.failed?'失败，已停止':last.skip?(last.calls?'未演绎':'未发送'):'';
  return ['上次自动检查 #'+n(last.floor),'周期 '+n(last.cycle),'选角 '+n(last.selected),
    '预计请求 '+n(last.estimate),'实发 '+n(last.calls)+' 次',status].filter(Boolean).join(' · ');
}
export function latest(result,skip) {
  const row=result||skip;
  if(!row)return '';
  const kind=row.kind||row.reasons;
  const label=kind==='manual'?'手动推进':kind==='automatic'||kind==='interval'?'自动推进':'推进';
  const floor=Number.isSafeInteger(row.floor)?' #'+row.floor:'';
  const calls=Number.isSafeInteger(row.callsUsed)?'实发 '+row.callsUsed+' 次':'';
  const detail=row.diagnosis||calls;
  if(!result)return [label+floor,row.reason,detail].filter(Boolean).join(' · ');
  if(!row.ok){
    const reason=String(row.error||'未完成');
    return [label+floor,reason.includes('已停止，未写入')?'已停止':'失败',reason,detail&&!reason.includes(detail)?detail:''].filter(Boolean).join(' · ');
  }
  return [label+floor,row.partial?'部分完成':'已应用','事件 '+row.events,detail].filter(Boolean).join(' · ');
}
export function outcome(report) {
  const list=items=>Array.isArray(items)?items.slice(0,24):[];
  const lines=[
    ['已完成',list(report.completed)],
    ['主动等待',list(report.idle)],
    ['本轮无变化',list(report.unchanged)],
    ['暂缓',list(report.deferred).map(row=>row.who+'（'+row.reason+'）')],
    ['可选步骤',list(report.optional)],
  ];
  return lines.filter(x=>x[1].length).map(([label,names])=>label+'　'+names.join('、')).join('\n');
}
export function prices(input,output,confirmed){
  if(!confirmed)return undefined;
  const values=[input,output].map(x=>String(x??'').trim());
  if(!values.every(v=>/^\d{1,6}(?:\.\d{1,3})?$/.test(v)&&Number(v)<=100000))return undefined;
  return {input:Math.round(+values[0]*1000),output:Math.round(+values[1]*1000),confirmed:true};
}
