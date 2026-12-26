// Read only the selected version. Never copy critique, draft, or variable
// contents into the graph, a diagnostic or a model request.
const active=m=>m?.swipe_id??0;
const info=m=>m?.swipe_info?.[active(m)]?.extra;
const field=(m,k)=>m?.extra?.[k]??info(m)?.[k];
export const revision=m=>field(m,'auto_rewrite_revision');
export function temporary(m){
  return !!(field(m,'auto_rewrite_temporary')||field(m,'auto_rewrite_inplace')||
    field(m,'auto_rewrite_mvu')||m?.swipe_info?.some?.(s=>s?.extra?.auto_rewrite_inplace));
}
export function staging(chat,index=chat.length-1){
  // A transaction may insert tool rows between its feedback and reply.
  for(let i=index;i>=0;i--){
    const m=chat[i];
    if(temporary(m))return true;
    if(m?.is_user)break;
  }
  return false;
}
export function studioAuto(ctx,runtime){
  return !!runtime&&!ctx?.groupId&&ctx?.characterId!=null&&ctx?.extensionSettings?.rewrite_writer?.auto===true;
}
export function variableSlot(m){
  const v=m?.variables?.[active(m)];
  if(!v||typeof v!=='object')return '';
  return JSON.stringify([v.stat_data,v.delta_data,v.initialized_lorebooks,v.schema,v.display_data]);
}
export function mvuReady(m){
  const v=m?.variables?.[active(m)];
  return v?.stat_data!=null&&v?.schema!=null;
}
export function sideData(m,current){
  const r=revision(m),txn=temporary(m);
  const slot=active(m),variables=current||r?variableSlot(m):'';
  const legacy=m?.extra?.world_engine_copies?.[slot]?null:m?.extra?.world_engine_deltas?.[slot]??null;
  // A newly initialized extra/swipe_info container is not a new selection.
  if(!txn&&!r&&!variables&&legacy===null)return null;
  return [txn,r?.id,r?.rewrittenSwipe,r?.stopped,r?.mvuPending,variables,legacy];
}
export function selected(m){
  const i=active(m);
  if(!Number.isSafeInteger(i)||i<0)return false;
  if(!Array.isArray(m?.swipes))return i===0;
  return i<m.swipes.length&&typeof m.swipes[i]==='string'&&m.swipes[i]===m.mes;
}
