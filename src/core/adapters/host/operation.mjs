import { chatKey, withOrigin, progressScope, readTrail, advanceTrail } from './backfill-origin.mjs';
import { graphText, supported, profileInputs } from './backfill.mjs';
export { graphText, profileInputs, chatKey };
export { captureVisit, capturePromptOpening } from './visit.mjs';
export function dictionaryWriter(book,head,run) {
  const scope=chatKey({characterId:'dictionary',chatId:book});
  return withOrigin('fill.'+scope,head,run);
}

// The scope, revision, graph and non-graph inputs belong to the same moment.
// Raw routing settings are compared in memory only. Never serialize to reports.
export function captureOperation({ context, read, bind, revision, previewing, policy,
  writable, save, emptyState }, { initialFloor=-1, allowEmpty=false, watch, mode, sent, fields=[] } = {}) {
  const owner=read(), scope=chatKey(context());
  if (!owner || !scope || !Array.isArray(context()?.chat)) throw Error('请先打开聊天');
  if (!allowEmpty && !owner.state) throw Error('当前聊天还没有图谱');
  if (!supported(owner.state) || (owner.backfillHead!=null && !/^[a-f0-9]{32}$/.test(owner.backfillHead))) {
    throw Error('存档版本不受支持，未写入');
  }
  const branch=progressScope(context());
  if(!branch)throw Error('存档版本不受支持，未写入');
  const keys=['state','backfillHead','backfillTrail',...fields];
  if (!keys.every(key=>writable(owner,key))) throw Error('存档只读，未执行');
  // A host may copy the preceding user row while it finishes MESSAGE_RECEIVED.
  // This exception ends before any provider or paid work can run.
  let bound=bind(owner,initialFloor,initialFloor>=0);
  const same=()=>!previewing() && owner===read() && bound() && scope===chatKey(context());
  // An isolated macro has exactly one request. A later route switch cannot
  // redirect it. Preserve its original accounting and validate the other inputs.
  let route,slot;
  const inputs=()=>{
    const cfg=policy(mode);
    if(mode==='macro'){
      if(sent?.()){cfg.route=route;cfg.slot=slot;}
      else if(!route){route=JSON.parse(JSON.stringify(cfg.route));slot=cfg.slot;}
    }
    return JSON.stringify([owner.summary,owner.livingPrefs,owner.simLastScene,owner.simLastTurn,
      context().chat.map(m=>m?.extra?.world_engine_non_story===true),cfg,profileInputs(context(),cfg.route),watch?.()]);
  };
  const rev=revision(owner), base=owner.state, text=graphText(base), head=owner.backfillHead, deps=inputs();
  const trail=readTrail(owner,branch,head);
  const valid=()=>{
    try {
      return same() && revision(owner)===rev && owner.backfillHead===head && owner.state===base &&
        progressScope(context())===branch && JSON.stringify(readTrail(owner,branch,head))===JSON.stringify(trail) &&
        graphText(base)===text && inputs()===deps && same();
    } catch { return false; }
  };
  function admit(){
    if(!valid())return false;
    if(initialFloor>=0){
      const receipt=bound, strict=bind(owner,initialFloor);
      bound=()=>receipt()&&strict();
    }
    return valid();
  }
  const draft=text ? JSON.parse(text) : emptyState();
  const publish=(patch,nextHead)=>{
    if(!patch || Object.keys(patch).some(k=>!fields.includes(k)))return {accepted:false};
    const next=JSON.parse(JSON.stringify(draft));
    if(!supported(next)||!valid())return {accepted:false};
    if(base && Object.hasOwn(base,'customAvatars'))next.customAvatars=base.customAvatars;
    if(!save(owner,next,nextHead,{...patch,backfillTrail:advanceTrail(branch,head,trail,nextHead)}))return {accepted:false};
    return {accepted:true, revision:rev+1, storage:'memory'};
  };
  return {owner, draft, admit, same, valid, publish, run:fn=>withOrigin(scope,head,fn,{scope:branch,trail})};
}
