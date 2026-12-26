// The application owns the task and its draft. The host owns admission and publication.
export function createOperations({ capture, step }) {
  const active = new WeakSet();
  async function execute(options, work) {
    let frame;
    try { frame=capture(options); }
    catch (e) { return {status:'rejected', reason:e.message}; }
    const {owner, draft, same}=frame;
    if (active.has(owner)) return {status:'busy',reason:'这个存档已有任务在执行'};
    active.add(owner);
    try {
      return await frame.run(async (fence, alive) => {
        if(!alive()||!frame.admit())return {status:'stale'};
        const valid=()=>!options.signal?.aborted && alive() && frame.valid();
        let info, error;
        const result=await step({
          valid,
          work:async()=>{
            try {
              const r=await work(draft,valid);
              if(r?.skipped)return {skipped:r.skipped};
              if(r?.ok!==true){error=r?.error;return {ok:false};}
              info=r.info;
              return {ok:true,value:r.fields||{}};
            } catch(e){ error=e?.message; return {ok:false}; }
          },
          commit:fields=>fence(head=>valid()?frame.publish(fields,head):{accepted:false}),
        });
        if(result.status==='accepted')return {...result, info, same};
        if(result.status==='failed')return {...result, reason:error||'结果无效，未写入', same};
        return {...result, same};
      });
    } catch { return {status:'rejected',reason:'存档占用或版本不符，请核对当前聊天和其他页面',same}; }
    finally { active.delete(owner); }
  }
  return {execute};
}
