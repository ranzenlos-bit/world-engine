// Dictionary and scan marks belong to the selected book, not to the chat graph.
export function createFill({ writer, read, snapshot, available, providerFor, budget,
  select, apply, run, publish, notify, step, config, batchSize }) {
  const active=new Map();
  const cancel=book=>{
    const task=active.get(book);
    if(task)task.controller.abort();
    return task?.promise;
  };
  async function start({book,limit,slot,reset=false,watch,progress}) {
    if(!book)return {status:'failed',reason:'请先选择世界书'};
    if(active.has(book)&&!reset)return {status:'busy',reason:'这本书正在补漏'};
    const current=snapshot(watch,slot,reset),controller=new AbortController();
    const previous=reset?cancel(book):null;
    const before=read(book);
    let expected=JSON.stringify(before),added=0,skipped=0,accepted=0;
    const own=()=>!controller.signal.aborted && current.valid() &&
      JSON.stringify(read(book))===expected;
    async function execute(){
      if(previous)await previous.catch(()=>{});
      if(!own())return {status:'stale'};
      if(!available(book,reset))return {status:'rejected',reason:'字典或扫描记录无法更新'};
      return writer(book,before.head,async(fence,alive)=>{
        const valid=()=>alive()&&own();
        if(!valid())return {status:'stale'};
        const accept=async value=>{
          const r=await step({valid,work:()=>({ok:true,value}),commit:next=>fence(head=>{
            if(!valid())return {accepted:false};
            const content=JSON.stringify({cache:next.cache,list:next.list,head});
            if(!publish(book,next,head,reset))return {accepted:false};
            expected=content;
            return {accepted:true,revision:++accepted};
          }),notify});
          return r.status==='accepted';
        };
        if(reset)return {status:await accept({})?'reset':'rejected'};
        const provider=providerFor(slot,valid);
        if(!provider.isConfigured())return {status:'skipped',reason:'副 API 未配置，未使用主线'};
        const max=Math.min(limit,budget());
        if(max<1)return {status:'skipped',reason:'今日副 API 额度已用完'};
        const {data,dict}=await config(book);
        if(!valid())return {status:'stale'};
        const input=JSON.stringify(data);
        const cache=before.cache||{};
        const {candidates}=select(data,current.draft,cache,{batchSize,maxBatches:limit,worldbookDict:dict,dictOnly:true});
        if(!candidates.length)return {status:'empty'};
        const result=await run({
          provider,entries:candidates,cache,batchSize,maxBatches:max,signal:controller.signal,
          shouldStop:()=>!valid()||input!==JSON.stringify(data),canSend:()=>budget()>0,
          onBatch:async p=>{
            if(!valid()||input!==JSON.stringify(data))return false;
            const now=read(book),next={...now.cache};
            for(const key of p.batchSucceededKeys)next[key]=true;
            const stat=apply(Array.isArray(now.list)?now.list:[],p.batchAccepted,candidates);
            if(!await accept({cache:next,list:stat.list}))return false;
            added+=stat.added;skipped+=stat.skipped;
            try{Promise.resolve(progress?.(Object.freeze({added,accepted}))).catch(()=>{});}catch{ /* display only */ }
            return true;
          }
        });
        return Object.freeze({status:result.stopped?'stopped':result.failures.length?'partial':'done',
          added,skipped,accepted,calls:result.callsUsed,review:result.review.length,
          dropped:result.dropped.length,failures:result.failures.length,remaining:result.remainingEntries,diagnosis:provider.meter?.trace?.describe()});
      });
    }
    const task={controller};
    active.set(book,task);
    try { task.promise=execute();return await task.promise; }
    catch { return {status:'rejected',reason:'补漏中断，请检查世界书、存档或其他页面'}; }
    finally { if(active.get(book)===task)active.delete(book); }
  }
  return {start,cancel};
}
