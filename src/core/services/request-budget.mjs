// Persistent, local side-request budget. Transaction inputs are numbers,
// opaque IDs and a fixed step code only. Never persist routing or chat data.
import {requestTrace} from './request-diagnostic.mjs';
const LEASE=15*60*1000;
const keys=['calls','ok','fail','input','output','total','unknown','cost','unpriced','pending'];
const units=x=>Number.isSafeInteger(x)&&x>=0;
const numeric=x=>units(x)?x:0;
const deny=reason=>{throw Error(reason)};
const stats=source=>Object.fromEntries(keys.map(k=>[k,numeric(source?.[k])]));
const bySlot=source=>[0,1,2].map(i=>stats(source?.[i]?.usage));
const stepCode=purpose=>/^world-deep-actor:/.test(purpose)?'world-deep-actor':
  ['world-analysis','world-expect-sort','history-backfill','worldbook-fill','world-director','world-actor-sim','world-advance',
   'world-deep-director','world-deep-synth','world-compactor','world-macro','selftest'].includes(purpose)?purpose:'other';
const size=text=>new TextEncoder().encode(text).length+64;
const all=items=>items.reduce((v,b)=>v+b,0);
const spent=row=>row.actual||row.max;
const add=(to,from)=>{
  for(const k of keys) {
    to[k]+=numeric(from[k]);
    if(!units(to[k]))deny('账本超出可核对的范围，已暂停发送');
  }
};
const rates=cfg=>{
  if(cfg?.mode!=='endpoint'||cfg.prices?.confirmed!==true)return null;
  const prices=[cfg.prices.input,cfg.prices.output];
  if(!prices.every(n=>units(n)&&n<=100000000))return null;
  return prices; // milli-yuan per million tokens
};
function priced(input,output,price) {
  const total=input+output;
  if(!units(total))deny('Token 数值无效，已暂停发送');
  if(!price)return {input,output,total,cost:0,unpriced:1};
  const micro=Math.ceil((input*price[0]+output*price[1])/1000);
  if(!units(micro))deny('费用超出可核对的范围');
  return {input,output,total,cost:micro,unpriced:0};
}
export const previewCost=(cfg,text,output)=>priced(size(text),output,rates(cfg));
function initial(s) {
  // Existing settings can seed a new local ledger once. After that a stale
  // settings snapshot must never reset today's ledger or double-import it.
  const base=stats(s.providerStats);
  const days={};
  const date=s.simDailyDate;
  if(/^\d{4}-\d\d-\d\d$/.test(date)||units(date)){
    const old=stats(s.tokenDay?.date===date?s.tokenDay:null);
    old.calls=numeric(s.simDailyCount);
    old.unpriced=Math.max(old.unpriced,old.calls);
    days[date]={carry:old,rows:{},blocked:{}};
  }
  return {v:1,base,slots:bySlot(s.apiSlots),days};
}
function measure(row){
  const bill=spent(row);
  return {...bill,calls:1,ok:+(row.ok===true),fail:+(row.ok===false),
    unknown:+(!row.actual||row.actual.estimated),pending:+(!row.actual)};
}
function totals(root,date){
  const item=root.days[date];
  const daily=stats(item?.carry), reserved=stats(), lifetime=stats(root.base), slots=root.slots.map(stats);
  for(const row of Object.values(item?.rows||{})){
    if(!row.sent)add(reserved,measure(row));
    else {
      const usage=measure(row);
      for(const stat of [daily,lifetime,slots[row.slot]])add(stat,usage);
    }
  }
  for(const [day,old] of Object.entries(root.days)){
    if(day===String(date))continue;
    for(const row of Object.values(old.rows))if(row.sent){
      const usage=measure(row);
      add(lifetime,usage);add(slots[row.slot],usage);
    }
  }
  return {date,daily,reserved,lifetime,slots,blocked:{...item?.blocked}};
}
function clean(root,date,now) {
  const days=Object.keys(root.days).sort();
  for(const day of days){
    const d=root.days[day];
    for(const [id,row] of Object.entries(d.rows)) {
      if(!row.sent&&row.until<=now)delete d.rows[id];
    }
  }
  // Keep recent receipts, carry lifetime totals forward on compaction.
  for(const day of days.slice(0,-31)){
    if(day>=String(date))continue;
    for(const row of Object.values(root.days[day].rows))if(row.sent) {
      add(root.base,measure(row));add(root.slots[row.slot],measure(row));
    }
    delete root.days[day];
  }
}
function budget(s){
  const limits=[s.simDailyLimit,s.simTokenLimit??0,s.simInputLimit??0,s.simCostLimit??0];
  if(!limits.every(units))deny('副 API 限额设置无效，已暂停发送');
  return limits;
}
const tooLarge=reason=>{throw Object.assign(Error(reason),{code:'BUDGET_CAPACITY'})};
function check(s,view,boxes,automatic,slot,limit,calls) {
  const [dayLimit,tokenLimit,inputLimit,costLimit]=budget(s);
  const {daily,reserved}=view;
  if(automatic&&view.blocked[slot])deny('这个配置的用量回执异常，今日自动请求已暂停');
  if(limit>0&&calls+boxes.length>limit)tooLarge('单次推进的请求上限不足以完成整项任务');
  if(daily.calls+reserved.calls+boxes.length>dayLimit)tooLarge('今日剩余请求次数不足以完成整项任务');
  if(inputLimit&&boxes.some(b=>b.input>inputLimit))tooLarge('单次输入空间不足，未发送');
  if(tokenLimit&&daily.total+reserved.total+all(boxes.map(b=>b.total))>tokenLimit)
    tooLarge('今日 Token 预算不足以预留整项输入和最大输出');
  if(costLimit){
    if(daily.unpriced||reserved.unpriced||boxes.some(b=>b.unpriced))deny('存在未核实价格或通道，无法保证金额上限，未发送');
    if(daily.cost+reserved.cost+all(boxes.map(b=>b.cost))>costLimit)tooLarge('今日费用预算不足，未发送');
  }
}
function apply(s,view) {
  s.simDailyDate=view.date;s.simDailyCount=view.daily.calls;
  s.tokenDay={date:view.date,...view.daily};
  s.providerStats=view.lifetime;
  s.budgetStatus={date:view.date,reserved:view.reserved,blocked:view.blocked};
  view.slots.forEach((usage,i)=>{
    if(!s.apiSlots?.[i])return;
    if(usage.calls===0&&usage.total===0)delete s.apiSlots[i].usage;
    else s.apiSlots[i].usage={...usage,estimated:usage.unknown>0};
  });
}

// Store.change synchronizes all clients and persists a send intent before
// yielding to transport. Local callbacks never receive a writable copy.
export function createBudgetService({store,settings,day,save,reconcile}) {
  let fault=false;
  // The ledger remains shared by origin. A pending operation may outlive the
  // account settings object currently displayed by the host. Update its original
  // projection only, and never request a settings save for a different account.
  async function transact(owner,fn,write=true) {
    const {view,data}=await store.change(previous=>{
      const date=day(), now=store.now(), s=owner;
      const root=previous===undefined?initial(s):previous;
      if(root?.v!==1||!root.days||root.slots?.length!==3||!root.base)deny('账本版本不明，未发送');
      clean(root,date,now);
      const data=fn?.(root,date,now,s);
      return {next:write?root:undefined,result:{data,view:totals(root,date)}};
    });
    if(view.date===day()){
      try {apply(owner,view);if(write&&settings()===owner)save()} catch { /* ledger is authoritative */ }
    }
    return write ? data : view;
  }
  async function sync(owner=settings()){
    const view=await transact(owner,null,false);
    return {...view,available:Math.max(0,owner.simDailyLimit-view.daily.calls-view.reserved.calls)};
  }
  async function setLimits(){
    const owner=settings(), selected=budget(owner);
    await transact(owner,root=>{root.limits=selected});
  }
  function open({slot,limit=0,automatic=false,current,config,trigger='',onRequest=null}) {
    const owner=settings();
    const observe=ev=>{if(typeof onRequest==='function'){try{onRequest(ev)}catch{/* observer never alters billing */}}};
    const run={calls:0,failed:0,selected:0,estimate:0,stopped:'',reserved:0};
    const price=rates(config);
    const operation=store.id();
    let sequence=0,plan=null;
    const valid=signal=>!signal?.aborted && current();
    function guard(root,s,signal) {
      if(!valid(signal))deny('原任务或配置已改变，未发送');
      if(!units(limit)||![0,1,2].includes(slot))deny('额度或接口配置无效，未发送');
      if(fault)deny('用量账本尚未核实，未发送');
      if(root.limits&&JSON.stringify(root.limits)!==JSON.stringify(budget(s)))
        deny('其他页面修改了预算，请刷新并核对设置');
      if(run.stopped)deny(run.stopped);
    }
    const checkTrigger=root=>{
      if(!automatic||!trigger)return;
      if(Object.values(root.days).some(d=>Object.values(d.rows).some(r=>r.trigger===trigger&&r.op!==operation)))
        deny('本次自动请求已有记录，不再重复发送');
    };
    const reserve=async (steps,signal)=>{
      if(plan||!steps.length)deny('不能重复预留任务');
      const boxes=steps.map(({input,output})=>priced(input,output,price));
      const ids=steps.map(()=>operation+'.'+(++sequence));
      const date=await transact(owner,(root,date,now,s)=>{
        guard(root,s,signal);checkTrigger(root);
        check(s,totals(root,date),boxes,automatic,slot,limit,run.calls);
        const item=root.days[date]??={carry:stats(),rows:{},blocked:{}};
        for(const [i,id] of ids.entries()){
          if(item.rows[id])deny('已有同编号请求');
          item.rows[id]={op:operation,slot,code:stepCode(steps[i].purpose),max:boxes[i],until:now+LEASE,
            ...(automatic&&trigger?{trigger}:{})};
        }
        return date;
      });
      plan={date,ids,codes:steps.map(s=>stepCode(s.purpose))};run.reserved=ids.length;
      for(const [i,id] of ids.entries())observe({event:'reserved',id,purpose:plan.codes[i]});
    };
    async function close(){
      if(!plan)return;
      const {ids,date}=plan;plan=null;
      if(ids.length){
        try {
          await transact(owner,root=>{
            const d=root.days[date];
            for(const id of ids)if(d?.rows[id]?.op===operation&&!d.rows[id].sent)delete d.rows[id];
          });
          for(const id of ids)observe({event:'cancelled',id,reason:'stop_requested'});
        } catch {run.stopped='预留尚未释放，将在有效期后失效';}
      }
      run.reserved=0;
    }
    async function begin(text,output,{purpose,signal,cfg}={}) {
      const max=priced(size(text),output,price),code=stepCode(purpose);
      if(cfg && (cfg.mode!==config.mode || cfg.model!==config.model || cfg.profileId!==config.profileId ||
        cfg.url!==config.url || cfg.apiKey!==config.apiKey))deny('请求配置发生变化，未发送');
      const skip=plan&&code==='world-deep-synth'?Math.max(0,plan.codes.indexOf(code)):0;
      const id=plan?.ids[skip]??operation+'.'+(++sequence);
      let issued;
      try {
        issued=await transact(owner,(root,date,now,s)=>{
          guard(root,s,signal);checkTrigger(root);
          const d=root.days[date]??={carry:stats(),rows:{},blocked:{}};
          const row=d.rows[id];
          if(plan?.ids.length){
            for(let i=0;i<skip;i++){
              const unused=d.rows[plan.ids[i]];
              if(unused?.op!==operation||unused.sent||unused.code!=='world-deep-actor')deny('任务步骤不匹配');
              delete d.rows[plan.ids[i]];
            }
            if(plan.date!==date||row?.op!==operation||row.sent||row.until<=now||row.code!==code)
              deny('整项预留已失效，未继续发送');
            if(max.input>row.max.input||max.output>row.max.output)
              deny('本步骤超过原预留，未继续发送');
            delete d.rows[id];
          }else if(row)deny('这个请求已登记');
          check(s,totals(root,date),[max],automatic,slot,limit,run.calls);
          d.rows[id]={op:operation,slot,code,max,sent:now||1,...(automatic&&trigger?{trigger}:{})};
          return date;
        });
      }catch(e){
        run.stopped=e.message;
        observe({event:'denied',id,purpose:code,reason:e?.code==='BUDGET_CAPACITY'?'budget_limit':'budget_denied'});
        throw e;
      }
      if(plan?.ids.length){
        const removed=plan.ids.splice(0,skip+1);
        plan.codes.splice(0,skip+1);
        run.reserved=plan.ids.length;
        // Only report skipped actors once the ledger transaction has committed.
        for(let i=0;i<skip;i++)observe({event:'cancelled',id:removed[i],reason:'not_selected'});
      }
      run.calls++;
      observe({event:'sent',id,purpose:code});
      let completed=false;
      const ready=()=>valid(signal)&&day()===issued;
      const unsent=async()=>{
        if(completed)return;
        completed=true;
        await transact(owner,root=>{
          const rows=root.days[issued]?.rows;
          if(rows?.[id]?.op===operation&&!rows[id].actual)delete rows[id];
        });
        run.calls--;
        observe({event:'unsent',id});
      };
      async function post(ok,usage,{conflict=false}={},late=false) {
        const actual=reconcile(max,usage);
        const bill={...actual,...priced(actual.input,actual.output,price)};
        if(conflict&&price){bill.unpriced=1;bill.conflict=true}
        try {
          await transact(owner,root=>{
            const d=root.days[issued],row=d?.rows[id];
            if(!row?.sent||row.op!==operation)deny('未找到原周期的发送记录');
            if(bill.conflict)d.blocked[slot]=true;
            if(row.actual) {
              if(late&&row.actual.estimated&&!bill.estimated)row.actual=bill;
              else if(row.actual.input!==bill.input||row.actual.output!==bill.output||
                      row.actual.estimated!==bill.estimated||row.ok!==ok)d.blocked[slot]=true;
              return;
            }
            row.ok=ok;row.actual=bill;
          });
          if(bill.conflict)run.stopped='用量或计价依据异常，已暂停后续请求';
          observe({event:'settled',id,ok:Boolean(ok),conflict:Boolean(conflict),late:Boolean(late)});
        } catch(e){fault=true;run.stopped='回执未能登记，已保留原预留';throw e}
        return bill;
      }
      const settle=async(ok,_out,usage,meta)=>{
        if(!completed){completed=true;if(!ok)run.failed++}
        return post(ok,usage,meta);
      };
      return Object.assign(settle,{ready,unsent,refine:(usage,meta)=>post(false,usage,meta,true)});
    }
    return {begin,run,reserve,close,sync:()=>sync(owner),trace:requestTrace(run)};
  }
  return {open,sync,setLimits};
}
