import {retract} from './consequences.mjs';
import {rewindMail} from '../domain/channels.mjs';
import {elapsedSince} from '../domain/journey.mjs';
import {supports,causeScope,prunePaths} from '../domain/causes.mjs';
import {withdrawGrowth,pruneGrowth} from './growth.mjs';

// Read only the active answer. No backup, reconstruction from prose, requests
// or host writes. Build a complete local candidate before changing any ledger.
export function reconstruct(core,clock,state,chat,i,view,time,markup,allowHaro) {
  const hold=view.page.holds.find(x=>x.slot===view.page.slot);
  if(!hold || view.page.embeddedGraph || !view.page.blocks.length ||
     (chat[i-1]?.is_user && core.isNonStoryUserInput(chat[i-1].mes,chat[i-1].extra)) ||
     core.isNonStoryReply(markup,chat[i].extra) || !core.receiptText(markup).trim())return;
  const meta={floor:i,day:state.clock?.day??0};
  const block=markup.match(/<ep_delta>([\s\S]*?)<\/ep_delta\s*>/i);
  let stats,source;
  if(block){
    if(view.page.blocks.length!==1)return;
    // A malformed block must not be repaired into new evidence on a restore.
    let raw;
    try{raw=JSON.parse(block[1])}catch{return}
    if(!raw || typeof raw!=='object' || Array.isArray(raw))return;
    stats=core.applyDelta(state,core.normalizeDelta(raw),meta);
    source='ep_delta';
  }else if(allowHaro&&/<(ta_graph_delta|graph_op)\b[^>]*>[\s\S]+?<\/\1\s*>/i.test(markup)){
    const parsed=core.parseHaroMarkup(markup);
    if(!parsed||Number(!!parsed.delta)+parsed.ops.length!==view.page.blocks.length)return;
    stats=core.applyHaroMarkupToState(state,parsed,meta);
    source='haro_delta';
  }
  if(!stats||!(stats.factsAdded||stats.grantsAdded||stats.moves||stats.flagsAdded))return;
  if(new Set(state.facts.map(f=>f.id)).size!==state.facts.length)return;
  const page={...view.page,ignore:false};
  delete page.muted;
  page.holds=page.holds.filter(x=>x.slot!==page.slot);
  if(!page.holds.length)delete page.holds;
  if(hold.clock&&!clock.record(state,chat,i,{...view,page},time,hold.clock))return;
  core.buildCanonical(state);
  const report={ok:true,floor:i,source,facts:stats.factsAdded,grants:stats.grantsAdded,
    actors:stats.actorsAdded||0,places:stats.placesAdded||0,moves:stats.moves||0,
    flags:stats.flagsAdded||0,errors:stats.errors?.slice(0,6)||[],
    totalFacts:state.facts.length,totalGrants:state.grants.length};
  return {state,page,report};
}

// Only previously verified, explicit bases may outlive a replaced row.
// Unknown records never create new evidence or knowledge.
export function withdraw(c,state,floor,tail=false,timeOnly=false,refresh=false){
  const hit=i=>!timeOnly&&Number.isSafeInteger(i)&&(tail?i>=floor:i===floor);
  // A snapshot taken after the requested turn cannot reconstruct its prior state.
  const limited=[state.living,state.macroWorld].some(log=>log&&(Number.isInteger(log.droppedThrough)?
    floor<=log.droppedThrough:log.history?.length>=12&&log.history[0]?.floor>floor));
  const facts=state.facts||[],direct=[];
  const previous=new Map(facts.map(f=>[f.id,f]));
  const actors=new Map((state.actors||[]).map(a=>[a.id,a]));
  const drivers=new Set();
  for(const f of facts){
    if(typeof f.id!=='string'||!f.id.trim())continue;
    const independent=!refresh&&f.origin==='sim'&&!f.coaction&&supports(f).some(g=>g.length&&g.every(id=>{
      const basis=previous.get(id);
      return basis&&Number.isSafeInteger(basis.floor)&&basis.floor<floor&&
        !basis.retracted&&!basis.pendingHistory&&!basis.isFalse;
    }));
    const j=f.journey;
    const timedOut=j&&f.origin==='sim'&&floor<=f.floor&&floor>j.start&&
      !(elapsedSince(state.clock?.timeline,j.world,j.start,f.floor,hit)>=j.ms);
    if(timedOut||hit(f.floor)&&(tail||!independent))direct.push(f.id);
  }
  const valid=facts.filter(f=>typeof f.id==='string'&&f.id.trim());
  let scope=causeScope(valid,direct);
  // A record on the replaced floor without verified independent support
  // will physically disappear too. Never leave its children attached.
  const unresolved=new Set(scope.pending);
  const extra=valid.filter(f=>unresolved.has(f.id)&&hit(f.floor));
  if(extra.length)scope=causeScope(valid,[...direct,...extra.map(f=>f.id)]);
  const {keep,drop,pending}=scope;
  const retained=new Set(keep),withdrawn=new Set(drop);
  const keepHere=new Set();
  const further=new Set();
  for(const f of facts){
    if(!hit(f.floor)&&!withdrawn.has(f.id))continue;
    if(hit(f.floor)&&retained.has(f.id)&&f.origin==='sim'){
      keepHere.add(f.id);
      if(f.entities?.[0])drivers.add(f.entities[0]);
    }
    if(withdrawn.has(f.id)&&f.origin==='sim'&&(f.floor>floor||timeOnly))further.add(f.floor);
  }
  const legacyOverflow=new Map();
  const legacyMatchedHistory=new Set();
  const legacyLaterChange=new Set();
  for(const a of state.actors||[]){
    if(!a||a.growth||!Array.isArray(a.profileHistory))continue;
    if(a.profileHistory.length>=16&&a.profileHistory[0]?.floor>floor)legacyOverflow.set(a.id,true);
    if(a.profileHistory.some(x=>hit(x.floor)))legacyMatchedHistory.add(a.id);
    if(!tail&&((Number.isSafeInteger(a.dynamicProfileFloor)&&a.dynamicProfileFloor>floor)||a.profileHistory.some(x=>Number.isSafeInteger(x.floor)&&x.floor>floor))&&
       (a.profileHistory.some(x=>hit(x.floor))||a.profileHistory.some(x=>Number.isSafeInteger(x.floor)&&x.floor<=floor)))legacyLaterChange.add(a.id);
  }
  const snapshots=new Map([...drivers].map(id=>[id,{...actors.get(id)}]));
  const touched=retract(state,hit,withdrawn)||facts.some(f=>f.origin==='sim'&&withdrawn.has(f.id));
  const initial=state.grants.length;
  rewindMail(state,hit);
  const stats=c.rollbackFloor(state,floor,{exact:!tail,keepHere,withdrawn,timeOnly,keepCheckpoints:timeOnly||refresh,keepGrowthTracked:true});
  prunePaths(state.facts,withdrawn);
  const growthOut=withdrawGrowth(state,{hit,withdrawn,keepHere,floor,tail,timeOnly,refresh,legacyOverflow,legacyMatchedHistory,legacyLaterChange});
  stats.grantsRemoved=initial-state.grants.length;
  // Preserve the completion of independent actions, without regenerating
  // any grants or trusting current player preferences as story evidence.
  for(const a of state.actors||[]){
    if(drivers.has(a.id)){
      const old=snapshots.get(a.id);
      a.lastSimFloor=old.lastSimFloor;
      if(old.lastSimFloor===floor&&old.place&&state.places.some(p=>p.id===old.place)&&
        !facts.some(f=>f.journey&&f.entities?.[0]===a.id&&withdrawn.has(f.id)))a.place=old.place;
    }else if(hit(a.lastSimFloor)||further.has(a.lastSimFloor)){
      const last=state.facts.filter(f=>f.origin==='sim'&&f.entities?.[0]===a.id).at(-1);
      a.lastSimFloor=last?.floor??null;
    }
  }
  const invalid=i=>hit(i)||further.has(i);
  if(state.entryCues)state.entryCues=state.entryCues.filter(x=>!invalid(x.floor));
  if(state.publicRipples)state.publicRipples=state.publicRipples.filter(x=>!invalid(x.floor));
  if(state.living){
    for(const x of state.living.tasks||[]){
      if(x.heldCue&&(withdrawn.has(x.heldCue.source)||invalid(x.heldCue.at)||invalid(x.heldCue.floor)))delete x.heldCue;
      if(invalid(x.last)&&!drivers.has(x.id))delete x.last;
      if(x.rest&&invalid(x.rest.floor))delete x.rest;
      if(invalid(x.checkedAt)){delete x.checkedAt;delete x.checkedDeadline}
    }
    state.living.seen=(state.living.seen||[]).filter(x=>!withdrawn.has(x.evidence));
    for(const field of ['signals','seen','review'])if(Array.isArray(state.living[field]))
      state.living[field]=state.living[field].filter(x=>!invalid(x.floor));
  }
  for(const e of state.macroWorld?.events||[])if(e.interventions)
    e.interventions=e.interventions.filter(x=>!invalid(x.floor)&&!withdrawn.has(x.id));
  c.buildCanonical(state);
  const isLimited=limited||growthOut.limited;
  if(isLimited&&state.living)state.living.recoveryFloor=floor;
  return {stats,touched:touched||growthOut.touched,limited:isLimited,retained:keepHere.size,unresolved:pending.length};
}

// The panel can discard simulation facts without retracting a story turn.
// Keep the story clock, source grants, branches and paid requests intact.
export function prune(core,state,user,all){
  const prior=state.facts.slice();
  const result=all?{}:core.purgeProtagonistSimFacts(state,user,{includeSameFloorPresent:true});
  if(all)state.facts=prior.filter(f=>f.origin!=='sim');
  const left=new Set(state.facts.map(f=>f.id));
  const gone=new Set(prior.filter(f=>!left.has(f.id)).map(f=>f.id));
  if(!all&&!gone.size)return result;
  if(!all){
    const {drop}=causeScope(prior,[...gone]);
    for(const id of drop)gone.add(id);
    state.facts=state.facts.filter(f=>!gone.has(f.id));
    prunePaths(state.facts,gone);
  }
  pruneGrowth(state,gone,all);
  core.rewindPositions(state,prior,gone,()=>false);
  for(const a of state.actors){
    if(prior.some(f=>f.entities?.[0]===a.id&&gone.has(f.id)&&f.floor===a.lastSimFloor))
      a.lastSimFloor=state.facts.findLast(f=>f.origin==='sim'&&f.entities?.[0]===a.id)?.floor??null;
  }
  state.grants=state.grants.filter(g=>!gone.has(g.factId)&&!gone.has(g.routeFactId)&&
    !g.basisFactIds?.some(k=>gone.has(k))&&(!all||!g.simulated&&!g.deliveryId));
  const l=state.living;
  if(l?.mail)l.mail=l.mail.filter(m=>!all&&!gone.has(m.report?.factId)&&!gone.has(m.route));
  if(all){
    if(l){l.signals=[];for(const item of l.history)item.data.signals=[]}
    state.entryCues=[];state.publicRipples=[];state.lastCompactedFactCount=0;
  }
  state.worldDigest='';
  return {...result,removedFacts:gone.size};
}
