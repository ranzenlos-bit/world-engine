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
  return {start,fail,describe};
}
