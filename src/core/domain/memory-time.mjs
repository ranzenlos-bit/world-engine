// Local read model. No date or source text is added to a fact, grant or prompt.
// A recorded version, its subject and the current wording have different dates.
import {privateTask} from './mixed.mjs';
import {activeFact,elapsedSince} from './journey.mjs';

const dated=n=>Number.isSafeInteger(n)&&n>=0;
const list=x=>Array.isArray(x)?x:[];
const trim=s=>String(s??'').trim().replace(/[。！!]$/u,'');
// A dated recollection, report or promise dates the narration, not its subject.
const temporal=/昨晚|昨夜|今后|后天|前晚|前夜|隔天|次日|翌日|上个?月|下个?月|[上下](?:一|个|一个)?(?:周|季度|星期|礼拜)|去年|前年|明年|来年|多年前|过去|从前|此前|先前|早些时候|早已|那天|那年|当时|将于|将来|届时|预定|准备|答应|拟于|预告|定于|约好|打听到|听人说|人们说|传说|相传|据称|听到|听闻|说起|提起|回想|回顾|往日|未发生|未能|未曾|尚无|[周月年日天](?:之|以)?[前后]|昨日|昨天|前天|明日|明天|曾经|当年|回忆|记得|当初|往事|小时候|据说|传闻|听说|听闻|转述|听到|猜测|梦|可能|也许|如果|假设|想象|预计|预言|打算|计划|约定|承诺|准备|将要|即将|将会|尚未|没有|并未|未曾|还没|原本|之前|以后|[?？“”「」『』]|[年天日月周时分秒](?:以)?[前后]/u;
const header=/^(?:故事时间[：:]\s*)?[【\[]?(?:第[零一二三四五六七八九十两\d]+[天日]|(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{4}年\d{1,2}月\d{1,2}日)(?:[ T]?\d{1,2}[:：]\d\d(?:[:：]\d\d)?)?)[】\]，,、：:\s]+/u;
const body=s=>trim(s).replace(header,'').replace(header,'').trim();

function episode(f,row){
  if(!row||!row.date||f.origin!=='ep_delta'||f.isFalse||f.observationOnly||f.pendingHistory||
     !trim(f.content)||temporal.test(f.content))return false;
  // A date on a page with multiple scenes need not date every clause on it.
  const parts=row.text.trim().split(/[。！？!?\n]/u);
  const match=parts.findIndex(x=>trim(x)===trim(f.content)||body(x)===trim(f.content));
  if(match<0||temporal.test(parts.slice(0,match+1).join('。')))return false;
  if(parts.slice(1).some(x=>header.test(x.trim())||/次日|翌日|隔天|时间跳转|时间流逝/u.test(x)))return false;
  if(/(?:第[零一二三四五六七八九十两\d]+[天日]|\d{4}(?:年|[-/.])\d{1,2}(?:月|[-/.])\d{1,2})/u.test(body(parts[match])))return false;
  return true;
}

function lag(a,b){
  if(!a||!b)return null;
  const days=a.date!=null&&b.date!=null?b.date-a.date:null;
  const labels=a.day!=null&&b.day!=null?b.day-a.day:null;
  if(days!=null&&labels!=null&&days!==labels)return -1;
  return days??labels;
}

// Old saves have checkpoints but no attribution per fact. Keep that
// uncertainty even after reset. Merely scanning a floor must not hide an
// independently recorded event, especially for overlapping digest ranges.
const importedFact=f=>['ep_delta','ep_delta:item','ep_delta:identity'].includes(f?.origin);
const singleAt=(r,i)=>r?.kind==='floors'&&r.anchor===i&&!r.reduced&&
  Array.isArray(r.floors)&&r.floors.length===1&&r.floors[0]===i;
function legacySources(state){
  const meta=state?.backfillMeta,old=new Map(),done=new Set(list(meta?.doneFloors));
  const unmapped=new Set(done);
  for(const row of list(meta?.sources)){
    for(const n of list(row?.floors))unmapped.delete(n);
    if(!dated(row?.anchor)||row.attributed===true||row.effects===false)continue;
    const n=row.anchor,start=row.floors?.[0];
    const kind=row.kind==='summary'?'summary':row.kind==='baibai_digest'?'baibai_digest':
      singleAt(row,n)&&done.has(n)&&row.effects===true?'legacy-floor':'legacy';
    // Multiple old sources at one position cannot prove a one-floor repair.
    old.set(n,old.has(n)?{kind:'legacy'}:{kind,start:dated(start)&&start<n?start:null});
  }
  for(const n of unmapped)if(dated(n)&&!old.has(n))old.set(n,{kind:'legacy'});
  return old;
}
// Progress alone does not prove that this fact came from the selected text.
export function repairedBody(state,i,last){
  const meta=state?.backfillMeta;
  const single=list(meta?.doneFloors).includes(i)&&list(meta?.sources).find(r=>singleAt(r,i));
  if(last?.archiveKey&&single?.attributed===true)return true;
  // Upgrading the body check on the first correction does not upgrade
  // an old checkpoint to per-fact attribution. Validate its original
  // evidence again on every subsequent correction.
  return list(state?.facts).some(f=>f?.floor===i&&!f.retracted&&!f.pendingHistory&&(
    (last?.archiveKey&&importedFact(f)&&f.backfillSource==='floor')||
    (f.origin==='ep_delta'&&(f.backfillSource==='legacy-floor'||
      !f.backfillSource&&single&&!single.attributed&&single.effects===true))));
}
export function preserveArchiveOrigins(state){
  const old=legacySources(state);
  if(!old.size)return;
  for(const f of list(state.facts)){
    if(!importedFact(f)||f.backfillSource||!old.has(f.floor))continue;
    const {kind,start}=old.get(f.floor);
    f.backfillSource=kind;
    if(start!=null)f.backfillStart=start;
  }
}

// at(floor) returns only the selected, effective row in this branch.
// A date label is deliberately day precision. An end clock is not an event timestamp.
export function memoryTimes(state,id,through,views,knowledge,at,legacy=legacySources(state)){
  const hits=list(state?.facts).filter(f=>f?.id===id);
  if(hits.length!==1||!dated(through))return null;
  const f=hits[0],inRange=n=>dated(n)&&n<=through;
  if(!inRange(f.floor)||f.pendingHistory||f.retracted||
     state.facts.some(x=>x?.supersedesFactId===id&&!x.retracted&&!x.isFalse&&!x.pendingHistory&&inRange(x.floor)))return null;
  const priorSource=legacy.get(f.floor);
  const archive=importedFact(f)&&(f.backfillSource||priorSource?.kind);
  if(!archive&&!['ep_delta','sim','haro_delta'].includes(f.origin))return null;
  const basis=archive&&at.archive?at.archive(f.floor,archive):at(f.floor);
  if(!basis||f.world&&basis.world!==f.world)return null;
  // Only an explicitly single-floor import, in an unchanged selected
  // edition and matching an actual event, can use the foreground date.
  const happened=(!archive||archive==='floor'&&basis.selected)&&episode(f,basis)?basis.date:null;
  const target=new Map(),early=new Map();
  const eligible=g=>g?.factId===id&&views.has(g.actorId)&&inRange(g.knownAtFloor)&&g.knownAtFloor>=f.floor&&
    !g.historical&&(g.sourceGrantFloor==null||inRange(g.sourceGrantFloor)&&g.sourceGrantFloor<=g.knownAtFloor);
  for(const g of list(state.grants)){
    if(!eligible(g))continue;
    if(views.get(g.actorId)?.grant===g)target.set(g.actorId,g);
    const prior=early.get(g.actorId);
    if((!prior||prior.knownAtFloor>g.knownAtFloor)&&knowledge.forGrant(g))early.set(g.actorId,g);
  }
  const reads=new Map();
  function receipt(g){
    if(!g||!knowledge.forGrant(g))return null;
    const floor=g.knownAtFloor;
    if(archive&&floor===f.floor){
      if(!happened||!['ACTOR','WITNESS'].includes(g.sourceType)||g.transit||g.deliveryId)return null;
    }else if(floor!==f.floor&&legacy.has(floor))return null;
    const row=at(floor);
    if(!row?.date||row.world!==basis.world)return null;
    if(g.deliveryId||g.transit){
      const t=g.transit;
      if(!g.deliveryId||!t||t.world!==row.world||t.sent!==g.sentAtFloor||!inRange(t.sent)||
         t.sent>floor||!dated(g.sourceGrantFloor)||g.sourceGrantFloor>t.sent||t.target!==g.actorId||
         t.source!==g.sourceNpcId||t.route!==g.routeFactId||!activeFact(state,t.route,t.world,t.sent)||
         !dated(t.ms)||t.ms===0||at(t.sent)?.world!==row.world||at(g.sourceGrantFloor)?.world!==row.world||
         (elapsedSince(state.clock?.timeline,t.world,t.sent,floor)??-1)<t.ms)return null;
    }
    const days=lag(happened,row.date);
    if(days!=null&&days<0)return null;
    return {floor,date:row.date,days,kind:g.sourceType,delivery:!!g.deliveryId};
  }
  for(const [actor,g] of target){
    const current=receipt(g);
    if(!current)continue;
    const first=early.get(actor);
    const prior=first&&first.knownAtFloor<g.knownAtFloor?receipt(first):null;
    reads.set(actor,{current,prior});
  }
  const start=f.backfillStart??priorSource?.start;
  return {floor:f.floor,happened,settled:f.origin==='sim'?basis.date:null,reads,
    ...(archive?{archive,world:basis.world,start:dated(start)&&start<f.floor?start:null}:{})};
}

// A page of stable references into this branch, not an extra store of text.
// Sort by evidence floor: a later retelling is not a second occurrence.
// Only the visible page needs the comparatively expensive calendar checks.
export function memoryPage(state,through,known,at,{ids,people,person,event,query='',page=0,past=false}){
  const valid=n=>dated(n)&&n<=through;
  const facts=new Map(),retired=new Set(),rows=[];
  const term=query.trim().toLowerCase();
  for(const f of list(state.facts)){
    if(!valid(f?.floor)||f.pendingHistory||f.retracted)continue;
    if(f.supersedesFactId&&!f.isFalse)retired.add(f.supersedesFactId);
    if(ids.has(f.id)&&(!event||event===f.id))facts.set(f.id,f);
  }
  function add(f,view){
    const g=view?.grant,actor=g?.actorId;
    if(retired.has(f.id)||person&&person!==actor)return;
    const secret=f.isSecret||f.isPublic===false||f.requiresAbilities?.length;
    const text=secret&&!person?'':view?view.content:f.content;
    const name=actor?people.get(actor)?.name:'';
    if(term&&![name,text].some(x=>typeof x==='string'&&x.toLowerCase().includes(term)))return;
    rows.push({id:f.id,actor,view,floor:g?g.knownAtFloor:f.floor,
      origin:f.origin,secret:!!secret,name,text,kind:view?.kind||(f.isFalse?'RUMOR_FALSE':'event')});
  }
  if(!person)for(const f of facts.values())add(f,null);
  const seen=new Set();
  for(const g of list(state.grants)){
    const f=facts.get(g?.factId);
    if(!f||!people.has(g.actorId)||person&&g.actorId!==person||
       !valid(g.knownAtFloor)||g.knownAtFloor<f.floor||g.historical||
       g.sourceGrantFloor!=null&&(!valid(g.sourceGrantFloor)||g.sourceGrantFloor>g.knownAtFloor)||
       past&&f.requiresAbilities?.length)continue;
    const view=known.forGrant(g);
    if(!view)continue;
    // One visible version per actor, fact and floor. Replayed receipts
    // must not multiply when a host re-emits an unchanged record.
    const key=JSON.stringify([g.factId,g.actorId,g.knownAtFloor,g.sourceType,view.content]);
    if(!seen.has(key)){add(f,view);seen.add(key)}
  }
  rows.sort((a,b)=>b.floor-a.floor||Number(!!a.actor)-Number(!!b.actor));
  const size=8,pages=Math.ceil(rows.length/size);
  page=Math.max(0,Math.min(page,pages-1));
  const legacy=legacySources(state);
  const items=rows.slice(page*size,page*size+size).map(r=>{
    const views=new Map();
    if(r.actor)views.set(r.actor,r.view);
    const dates=memoryTimes(state,r.id,through,views,known,at,legacy);
    const received=dates?.reads.get(r.actor)?.current;
    const stamp=r.actor?received?.date:dates?.happened||dates?.settled;
    const base={id:r.id,actor:r.actor,floor:r.floor,origin:r.origin};
    // The record can be valid while its event/receipt date is unknown.
    // Use only the view already allowed above. Never brighten an invalid
    // delivery or replace someone's version with the underlying secret.
    if(dates?.archive&&r.floor===dates.floor&&(!r.actor||!r.view.grant.deliveryId&&!r.view.grant.transit)){
      return {...base,archive:dates.archive,start:dates.start,world:dates.world,kind:r.kind,
        date:stamp?.label,secret:r.secret,name:r.name,text:r.text,original:r.view?.original};
    }
    const basis=at(r.floor);
    // Avoid resurrecting a rejected receipt or text from a changed edition.
    if(!basis||!dates||r.actor&&(!received&&(basis.date||r.view.grant.transit||r.view.grant.deliveryId)||
        at(dates.floor)?.world!==basis.world))return {...base,unverified:true};
    return {...base,kind:r.kind,world:basis.world,date:stamp?.label,delivery:!!received?.delivery,
      secret:r.secret,name:r.name,text:r.text,original:r.view?.original};
  });
  return {page,pages,total:rows.length,items};
}

// Read current time gates only. Do not schedule anyone, call checked(), or
// expose the current task description, audit text or unreceived information.
export function waitingTimes(state,env,through,starts,duration){
  const {world}=env,l=state.living;
  const clocks=list(l?.worlds).filter(w=>w?.name===world);
  const clock=clocks.length===1?clocks[0]:null;
  const ms=hours=>Number.isFinite(hours)&&hours>=0&&dated(Math.round(hours*3600000))?Math.round(hours*3600000):null;
  const now=ms(clock?.hours);
  const pending=[];
  const people=new Map(),bad=new Set();
  for(const a of list(state.actors)){
    if(!a?.id||people.has(a.id))bad.add(a?.id);
    else people.set(a.id,a);
  }
  const facts=new Map(list(state.facts).filter(Boolean).map(f=>[f.id,f]));
  for(const task of list(l?.tasks)){
    if(!task?.id||task.world!==world||bad.has(task.id)||!dated(task.floor)||task.floor>through||
       !task.next||task.resolvedByFactId)continue;
    const actor=people.get(task.id);
    if(!actor||actor.alive===false||actor.world&&actor.world!==world||
        privateTask({actor,task},facts))continue;
    const gate=starts?.entry(task);
    const after=ms(task.after);
    const reasons=[];
    if(gate?.reason)reasons.push(gate.reason==='行动开始时间未到'?'约定的时间还没到':'开始日期待核对');
    if(task.after!=null&&task.after!==0){
      if(now===null||after===null||clock?.clockIssue)reasons.push('经过时长待核对');
      else if(after>now)reasons.push('还差 '+duration(after-now));
    }
    if(reasons.length)pending.push({name:actor.name,floor:task.floor,reasons});
  }
  return {world,elapsed:now==null?null:duration(now),issue:!!clock?.clockIssue,
    issueFloor:dated(clock?.issueAt)?clock.issueAt:null,pending};
}
