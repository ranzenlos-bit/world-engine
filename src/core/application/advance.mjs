// Manual and automatic requests use exactly the same acceptance path.
function report(r, depth, callsUsed, reason, cycle, at) {
  return {
    at,ok:true,depth:r.depth||depth,warmupAdded:r.warmupAdded||[],callsUsed,
    events:r.events?.length||0, dropped:r.dropped?.length||0, moves:r.moves?.length||0,
    spreads:r.spreads?.length||0, interactions:r.interactions?.length||0,
    entryCuesAdded:Number(r.entryCuesAdded)||0, macroRan:!!(r.macroRan||r.macroCallsUsed),
    arcsCreated:r.arcsChanged?.created||0, arcsUpdated:r.arcsChanged?.updated||0,
    compacted:!!r.compacted, summary:r.summary, elapsedMs:r.elapsedMs, model:r.model,
    applied:r.applied, candidates:r.candidateNames||[], reasons:reason, cycle,
    partial:!!r.partial,publicBatch:!!r.publicBatch,completed:r.completed||[],deferred:r.deferred||[],idle:r.idle||[],
    optional:r.optional||[],unchanged:r.unchanged||[],
  };
}
export function createAdvances({ operations, providerFor, simulate, macro, sceneFor, clock }) {
  const active=new WeakMap();
  async function advance({kind, floor, chat, depth, cycle, remaining, reason=kind, owner=chat, traceTicket=null}) {
    if(active.has(owner))return {status:'busy',reason:'本档已有请求在处理'};
    const controller=new AbortController();
    const {signal}=controller;
    active.set(owner,controller);
    try {
      const automatic=kind==='automatic', macroOnly=kind==='macro';
      const fields=macroOnly?[]:['summary','simLastTurn','simLastScene','lastSimReport'];
      if(automatic)fields.push('lastCycle');
      let meter,channel,screening;
      const detail=()=>({reason, cycle, floor, selected:meter?.selected||0, estimate:meter?.estimate||0,
        calls:meter?.calls||0, skip:'', failed:false,diagnosis:channel?.trace?.describe()||''});
      const sources=[];
      const track=check=>{sources.push(check)};
      const result=await operations.execute({fields,signal,watch:()=>sources.every(check=>check()),sent:()=>!!meter?.calls,initialFloor:automatic?floor:-1,mode:kind},async (state,valid)=>{
        const provider=providerFor(valid,automatic,signal,traceTicket);
        channel=provider.meter;
        meter=channel.run;
        if(!provider.isConfigured())return {skipped:'副 API 尚未配置，未调用主线'};
        const view=await channel.sync?.();
        if(!valid())return {ok:false};
        if(view)remaining=view.available;
        if(remaining<=0)return {skipped:'今日副 API 已用完或剩余额度已被预留'};
        if(macroOnly){
          const r=await macro({state,chat,floor,provider,track});
          return r.ok?{ok:true,info:{applied:r.applied,loreChars:r.loreChars,omen:r.omen?.title}}:r;
        }
        const scene=sceneFor(state);
        const curPlaceName=state.places?.find(p=>p.id===scene)?.name||'';
        // Record only the grouping of accepted actions. The operation owns this
        // draft, so a skip, failure or rejected publication cannot add a round.
        const before=new Set((state.facts||[]).map(f=>f.id));
        let ordinal=0;
        for(const f of state.facts||[])if(f.floor===floor&&f.origin==='sim'&&
          Number.isSafeInteger(f.advanceRound)&&f.advanceRound>ordinal)ordinal=f.advanceRound;
        let r;
        try {r=await simulate({state,chat,floor,provider,track,remaining,curPlaceName})}
        finally {await channel.close?.()}
        if(r.skipped)screening=r.screening;
        if(r.skipped||!r.ok)return r;
        if(Number.isSafeInteger(ordinal+1))for(const f of state.facts||[]){
          if(f.origin==='sim'&&f.floor===floor&&f.id&&!before.has(f.id))f.advanceRound=ordinal+1;
        }
        const lastSimReport=report(r,depth,meter.calls,reason,cycle,clock());
        lastSimReport.floor=floor;
        lastSimReport.diagnosis=channel.trace?.describe()||'';
        const next={simLastTurn:floor,simLastScene:scene||'',lastSimReport};
        if(typeof r.summary==='string'&&r.summary.trim())next.summary=r.summary;
        if(automatic)next.lastCycle=detail();
        return {ok:true, fields:next,info:lastSimReport};
      });
      const audit=detail();
      if(signal.aborted && result.status!=='accepted')return {status:'cancelled',reason:'已停止，未写入本次结果。已发 '+audit.calls+' 次',audit};
      if(result.status==='skipped')audit.skip=result.reason;
      else if(result.status!=='accepted')audit.failed=true;
      if(result.status==='failed'&&audit.diagnosis) {
        result.reason=audit.diagnosis+(audit.diagnosis.includes('已收到回复')?' · 结果核验未通过':'');
      }
      return {...result,audit,...(result.status==='skipped'&&screening?{screening}:{})};
    } finally {active.delete(owner)}
  }
  advance.cancel=owner=>active.get(owner)?.abort();
  advance.running=owner=>active.has(owner);
  return advance;
}
