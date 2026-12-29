// Only fixed labels and measured numbers may enter a diagnostic. No raw
// exceptions, prompt text, reply, thinking, model URL or actor identifiers.
const steps=new Map([
  ['world-analysis','世界资料分析'],['world-expect-sort','世界期望整理'],['world-director','导演选角'],['world-actor-sim','角色演绎'],['world-advance','批量演绎'],
  ['world-deep-director','深度导演选角'],['world-deep-actor','个人演绎'],['world-deep-synth','行动汇总'],
  ['world-compactor','可选整理'],['world-macro','宏观更新'],['history-backfill','历史回填'],
  ['worldbook-fill','世界书补漏'],['selftest','连接测试'],
]);
function failure(error) {
  const s=String(error?.message||'');
  if(/^HTTP [45]\d\d\b/.test(s))return s.slice(0,8);
  if(s.includes('只返回了思考'))return '只有思考内容，未收到正文';
  if(s.includes('超时'))return '请求超时';
  if(/任务已停止|请求已停止|用户取消/.test(s))return '请求已停止';
  if(/没有可用正文/.test(s))return '没有收到可用正文';
  if(/JSON/.test(s))return 'JSON 无效或包含多个对象';
  if(/字段|结构|缺少|格式错误/.test(s))return '回复字段缺失或类型错误';
  if(/选角|规则|保护/.test(s))return '结果未通过角色或存档规则';
  if(/输出上限/.test(s))return '输出上限不足';
  if(/额度|预算|预留|计费|账本|用量|价格/.test(s))return '额度或计费依据不足';
  return '连接或处理异常';
}
// The ledger may also return a host exception. Expose only known causes,
// independently of any earlier failed generation in the same operation.
const halt = new Map([
  ['今日剩余请求次数不足以完成整项任务','今日请求次数额度不足'],
  ['单次输入空间不足，未发送','本批超过单次输入上限'],
  ['今日 Token 预算不足以预留整项输入和最大输出','今日 Token 预算不足以预留本批输入和最大输出'],
  ['今日费用预算不足，未发送','今日费用预算不足'],
  ['存在未核实价格或通道，无法保证金额上限，未发送','价格或通道未核实，无法保证费用上限'],
  ['副 API 限额设置无效，已暂停发送','副 API 限额设置无效'],
  ['额度或接口配置无效，未发送','额度或接口配置无效'],
  ['其他页面修改了预算，请刷新并核对设置','其他页面修改了预算，请刷新并核对设置'],
  ['账本版本不明，未发送','用量账本版本不明'],
  ['用量账本尚未核实，未发送','用量账本尚未核实'],
  ['无法可靠登记副 API 用量，已暂停发送。请检查浏览器本地存储','无法登记副 API 用量，请检查浏览器本地存储'],
  ['回执未能登记，已保留原预留','用量回执未能登记，保留原预留'],
  ['用量或计价依据异常，已暂停后续请求','用量或计价依据异常'],
  ['输出上限无效','输出上限无效'],
  ['输出上限不足，本步骤至少需要 2000 Token，未发送','输出上限不足，旧楼补记至少需要 2000 Token'],
]);
export function requestTrace(run){
  const rows=[];
  const start=(purpose,configured)=>{
    const row={label:steps.get(String(purpose).split(':')[0])||'副请求',configured};
    rows.push(row);
    return row;
  };
  function fail(error){
    const row=rows.at(-1);
    if(row&&!row.problem)row.problem=failure(error);
  }
  function describe() {
    if(!rows.length)return '';
    const row=rows.find(x=>x.problem)||rows.at(-1);
    const label=row.label+(row.problem?' · '+row.problem:' · 已收到回复');
    return [label,'实发 '+run.calls+' 次',
      row.cap?'输出上限 '+row.cap:'未发送',
      row.cap&&row.configured!==row.cap?'配置 '+row.configured:'',
      row.end?'结束 '+row.end:'',
      row.usage?((row.usage.estimated?'估算':'接口回执')+' 输入 '+row.usage.input+' 输出 '+row.usage.output):
        row.cap?'用量待核对，保留预留':'',
    ].filter(Boolean).join(' · ');
  }
  function backfill(){
    const row=rows.at(-1);
    const why=run.stopped ? halt.get(run.stopped)||'无法核对发送或用量记录，请检查账本及设置' : '';
    if(row?.label!=='历史回填')return {why};
    const truncated=['length','max_tokens','max_output_tokens'].includes(row.end);
    const problem=row.hasThinking&&row.hasText===false?'只有思考内容，未收到正文':row.problem;
    const detail=[truncated?'达到输出上限，回复截断':'',
      truncated&&problem==='达到输出上限，未提交'?'':problem,
      row.cap?'输出上限 '+row.cap:'',
      row.end?'结束 '+row.end:'',
      row.usage?(row.usage.estimated?'估算':'接口回执')+' 输入 '+row.usage.input+' 输出 '+row.usage.output:
        row.cap?'用量待核对，保留预留':'',
    ].filter(Boolean).join(' · ');
    return {why,detail,truncated,problem,finish:row.end,configured:row.configured,limit:row.cap,
      hasText:row.hasText,hasThinking:row.hasThinking};
  }
  return {start,fail,describe,backfill};
}
