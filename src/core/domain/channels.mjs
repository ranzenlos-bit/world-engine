import {proof,activeFact,elapsedSince,requiredMs} from './journey.mjs';

export function samePlace(state,a,b,world){
  if(!a||!b||!a.place||a.place!==b.place)return false;
  if([a,b].some(actor=>actor.world&&actor.world!==world))return false;
  const p=state.places.find(v=>v.id===a.place);
  return !!p&&(!p.world||p.world===world)&&!p.virtual;
}

export function route(row,source,to,ctx){
  const {state,knowledge,env,floor,duration,channelAllowed}=ctx;
  if(!source||!to||source===to||source.world&&source.world!==env.world||
      to.world&&to.world!==env.world||source.alive===false||to.alive===false)return;
  const method=row.channel||'当面';
  if(method==='当面'||method==='in_person')return samePlace(state,source,to,env.world)?{ms:0}:null;
  if(!channelAllowed(method,env))return;
  const record=proof(state,knowledge,source,row.routeFactId,env.world,floor);
  if(!record||record.origin==='sim')return;
  const text=record.content.split(/[。！？\n]/u).find(t=>t.includes(source.name)&&t.includes(to.name)&&
    t.includes(method)&&!/拒绝|不通|无法|听说|未送|尚未|中断|如果|假如|断开|失效|停用|没信号|不能|损坏/.test(t));
  if(!text)return;
  const info={channel:method,world:env.world,route:record.id,source:source.id,target:to.id};
  if(['手机','传讯魔法','星际通讯'].includes(method)){
    if(!/接通|正在通话|连线|实时|即时|双向|可随时|已读/.test(text))return;
    return {...info,ms:0};
  }
  if(!['口信','信件','传闻'].includes(method))return;
  const address=state.places.find(p=>p.id===to.place);
  const origin=state.places.find(p=>p.id===source.place);
  if(!address||address.virtual||!origin||!text.includes(origin.name)||!text.includes(address.name)||
    [address,origin].some(p=>p.world&&p.world!==env.world))return;
  const ms=requiredMs([text,...(env.fullRules??env.rules??'').split(/[。！？\n]/u).filter(t=>t.includes(method)&&t.includes(address.name))],duration);
  if(!ms)return;
  return {...info,ms,address:address.id};
}

// Transient entries exist only until delivery. A receipt keeps its own
// travel evidence, not a second copy of the original or of all mail.
export function queue(state,channel,report,sent){
  if(!state.living||!Number.isSafeInteger(sent)||sent<0||!Number.isSafeInteger(report.sourceGrantFloor))return false;
  const mail=state.living.mail||=[];
  const id=JSON.stringify([channel.source,channel.target,report.factId,report.sourceGrantFloor,channel.route]);
  if(!Array.isArray(mail)||mail.some(m=>m.id===id)||state.grants.some(g=>g.deliveryId===id))return false;
  mail.push({...channel,id,sent,report});
  return true;
}

export function refreshMail(state,floor,receive,append,knowledge){
  const mail=state?.living?.mail;
  if(!Array.isArray(mail)||!mail.length)return false;
  const accounts=new Map(state.actors.map(a=>[a.id,a]));
  const here=state.clock?.timeline?.rows?.[floor];
  const world=typeof here==='number'?'当前世界':here?.world;
  const keep=mail.filter(m=>{
    if(!m||!Number.isSafeInteger(m.sent)||m.sent<0||!Number.isSafeInteger(m.ms)||m.ms<=0||
       !m.report||typeof m.id!=='string'||!['口信','信件','传闻'].includes(m.channel))return false;
    const to=accounts.get(m.target),from=accounts.get(m.source),r=m.report;
    const fact=activeFact(state,r.factId,m.world,m.sent);
    const carrier=activeFact(state,m.route,m.world,m.sent);
    if(!to||!from||!fact||!carrier||m.sent>floor||!Number.isSafeInteger(r.sourceGrantFloor)||
       r.sourceGrantFloor>m.sent||r.actorId!==m.target||r.sourceNpcId!==m.source||
       !['HEARSAY','RUMOR_FALSE'].includes(r.sourceType))return false;
    const source=state.grants.some(g=>g.actorId===m.source&&g.factId===r.factId&&
       g.knownAtFloor===r.sourceGrantFloor&&(!knowledge||knowledge.forGrant(g)));
    if(!source)return false;
    if(!receive||world!==m.world)return true;
    const elapsed=elapsedSince(state.clock.timeline,m.world,m.sent,floor);
    if(elapsed==null||elapsed<m.ms)return true;
    if(to.place!==m.address||to.alive===false||to.world&&to.world!==m.world)return false;
    const {id,report,...transit}=m;
    const grant={...report,knownAtFloor:floor,knownAtDay:state.clock.day??0,deliveryId:id,
      sentAtFloor:m.sent,routeFactId:m.route,transit};
    append(state,grant);
    return false;
  });
  if(keep.length===mail.length)return false;
  state.living.mail=keep;
  return true;
}

// A correction of the underlying turn can undo receipt, a later
// in-world change of mind cannot. No automatic calls when restoring mail.
export function rewindMail(state,hit){
  const pending=[];
  for(const g of state.grants){
    const m=g.transit;
    if(!m||!g.deliveryId||hit(m.sent)||hit(g.sourceGrantFloor))continue;
    if(!hit(g.knownAtFloor)&&elapsedSince(state.clock?.timeline,m.world,m.sent,g.knownAtFloor,hit)>=m.ms)continue;
    const {deliveryId,transit,knownAtFloor,knownAtDay,sentAtFloor,routeFactId,...report}=g;
    pending.push({...transit,id:deliveryId,report});
  }
  if(!pending.length||!state.living)return;
  const ids=new Set(pending.map(m=>m.id));
  state.grants=state.grants.filter(g=>!ids.has(g.deliveryId));
  (state.living.mail||=[]).push(...pending);
}
