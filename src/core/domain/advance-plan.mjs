export {actionStarts} from './action-start.mjs';
// No scheduler consults a model. Hints can narrow eligibility, never grant
// knowledge, advance time, or change the player's chosen depth.
import {heardVersion} from './heard.mjs';
import {intersections} from './intersections.mjs';
import {batchFor,privateTask,materialFor,references} from './mixed.mjs';
import {traceSeeds} from './causes.mjs';
import {isPassiveHobbyGoal} from './growth-evidence.mjs';
import {elapsedSince} from './journey.mjs';
import {lifeAnchors} from './relationships.mjs';
// No personal checkpoint yet: use credited story turns, never infer a
// period from every N raw chat lines. A legacy chat has no implicit backlog.
export function previousCheck(store,floor){
  const q=store?.cadence,last=store?.simLastTurn;
  const completed=Number.isSafeInteger(last)&&last>=0&&last<=floor?last:-1;
  if(Number.isSafeInteger(q?.every)&&q.every>0&&Array.isArray(q.floors)&&q.floors.length){
    const n=q.floors.length%q.every||q.every;
    const recent=q.floors.slice(-n);
    if(recent.every((v,i)=>Number.isSafeInteger(v)&&v>0&&v<=floor&&(!i||v>recent[i-1])))
      return Math.max(completed,recent[0]-1);
  }
  return completed;
}
const isId=x=>typeof x==='string'&&!!x.trim();
// Rest is a local scheduling decision, never a new grant. Conditions are
// recomputed from surviving records, including the actual receipt floor.
export function restAfter(row,report,floor){
  const t=row.task, who=row.actor.name;
  // An empty reply alone cannot discharge an outstanding promise.
  const idle=report.idle?.includes(who);
  if(!idle && !report.completed?.includes(who))return;
  if(!idle || t.after>0){delete t.rest;return}
  t.rest={floor,deadline:row.atDeadline?row.task.deadlineFactId:null,goal:row.actor.goal||'',next:t.next||'',...(row.startKey?{started:row.startKey}:{})};
}
function wake(row,now,floor,deadline) {
  const {task,actor}=row,rest=task.rest;
  if(!Number.isSafeInteger(rest?.floor))return true;
  if(rest.floor>floor)return false;
  if(Number.isSafeInteger(row.errandFloor)&&row.errandFloor>rest.floor&&row.errandFloor<=floor)return true;
  if(row.startKey&&rest.started!==row.startKey)return true;
  if(((actor.goal||'')!==rest.goal&&!isPassiveHobbyGoal(actor.goal))||(task.next||'')!==rest.next)return true;
  if(deadline!==null&&deadline===now&&rest.deadline!==task.deadlineFactId)return true;
  return !!row.trigger;
}
// Work from first-hand scenes, not a Cartesian product of the character book.
// A common source is a reason to consider people together, never proof of contact.
function ordinaryDay({state,free,facts,world,floor,knowledge,capacity,lastAdvance}){
  const timeline=state.clock?.timeline;
  if(!timeline||!Number.isSafeInteger(timeline.through)||!Number.isSafeInteger(lastAdvance)||
     !(elapsedSince(timeline,world,Math.max(0,timeline.through,lastAdvance),floor)>0))return [];
  // Find the last credit once. A separate elapsedSince scan for every
  // historical scene would make a long save quadratic. Only personal
  // checkpoints need the longer (one day) repeat guard.
  let tick=-1,cut=-1;
  for(const [key,value] of Object.entries(timeline.rows)){
    const at=Number(key);
    if(at>floor)continue;
    const row=typeof value==='number'?{world:'当前世界',ms:value}:value;
    if(row?.cut)cut=Math.max(cut,at);
    if(row?.world!==world)continue;
    if(row.issue||!Number.isSafeInteger(row.ms)||row.ms<0)cut=Math.max(cut,at);
    else if(row.ms>0&&row.source!=='held')tick=Math.max(tick,at);
  }
  if(tick<=Math.max(cut,lastAdvance))return [];
  const people=new Map(),elapsed=new Map();
  for(const row of free){
    const {actor,task}=row;
    if(actor.alive===false||privateTask(row,facts))continue;
    const last=Math.max(task.last??-1,task.checkedAt??-1,actor.lastSimFloor??-1);
    if(!Number.isSafeInteger(last)||last>=tick)continue;
    const since=Math.max(last,timeline.through);
    if(last>=0&&!elapsed.has(since))elapsed.set(since,elapsedSince(timeline,world,since,floor));
    people.set(actor.id,{row,last,canRevisit:last>=0&&elapsed.get(since)>=86400000});
  }
  const places=new Set((state.places||[]).filter(p=>!p.world||p.world===world).map(p=>p.id));
  const latest=new Map(),scenes=[];
  for(const f of facts.values()){
    if(f.origin!=='ep_delta'||f.isSecret||f.isPublic===false||f.observationOnly||f.requiresAbilities?.length||
       !Number.isSafeInteger(f.floor)||f.floor<=cut||f.floor>=tick||!Array.isArray(f.entities)||
       typeof f.content!=='string'||/[<>]|听说|提到|据说|传闻|如果|假如|猜测|可能|梦见|回忆|将要|打算|尚未|未到|取消|没有|错过|错开|先后|失联|未能|[?？]/u.test(f.content))continue;
    const moment=timeline?.rows?.[f.floor];
    if(moment?.issue||moment?.cut||moment?.source==='held'||moment?.world&&moment.world!==world)continue;
    const rows=[];
    for(const id of new Set(f.entities)){
      const person=people.get(id);
      if(!person)continue;
      const {row,last,canRevisit}=person,{actor}=row;
      if(last>=f.floor&&!canRevisit||!f.content.includes(actor.name))continue;
      const v=knowledge.get(id,f.id);
      if(!v?.original||v.grant.historical||v.grant.knownAtFloor!==f.floor||
         !['ACTOR','WITNESS'].includes(v.kind))continue;
      const local=f.placeId&&places.has(f.placeId)&&actor.place===f.placeId;
      if(!local&&(v.kind!=='ACTOR'||f.placeId))continue;
      if(!latest.has(id)||latest.get(id).floor<f.floor)latest.set(id,f);
      rows.push(person);
    }
    if(rows.length)scenes.push({f,rows});
  }
  // A little reproducible variation for close scores. Retries on the
  // same floor must not reshuffle the cast between preview and dispatch.
  const variety=id=>{
    let seed=floor|0;
    for(const ch of String(id))seed=Math.imul(seed^ch.codePointAt(0),16777619);
    return (Math.imul(seed^(seed>>>16),0x9e3779b1)>>>0)/4294967296;
  };
  let best=[],top=-Infinity;
  for(const {f,rows} of scenes){
    // A later personal scene cannot erase an earlier shared experience.
    // For a solo choice use only the newest eligible record.
    const options=rows.filter(({row})=>rows.length>1||latest.get(row.actor.id)===f).map(({row,last})=>{
      const idle=Math.max(0,floor-(last>=0?last:latest.get(row.actor.id).floor));
      const priority=(row.score||0)+Math.log2(1+idle)+variety(row.actor.id);
      return {...row,priority,source:f.id};
    }).sort((a,b)=>b.priority-a.priority).slice(0,Math.min(6,capacity??6));
    if(!options.length)continue;
    const weight=options[0].priority+(options.length>1?3:0);
    if(weight>top||weight===top&&f.floor>facts.get(best[0].source).floor){best=options;top=weight}
  }
  if(!best.length||!knowledge.shared(best.map(x=>x.actor.id),best[0].source)?.original)return [];
  return best.map(x=>({...x,company:best.length>1}));
}

export function rankTasks({state,pool,world,floor,knowledge,limit=12,lookup,capacity,starts,free=[],allowDaily=false,lastAdvance=-1}){
  const life=state.living;
  const now=life.worlds.find(w=>w.name===world)?.hours;
  const {facts,triggers}=lookup||intersections({state,pool,world,floor,knowledge});
  function original(actor,id) {
    if(!isId(id)||!facts.has(id))return false;
    const view=knowledge.get(actor.id,id);
    return view?.original===true && !(view.grant?.knownAtFloor>floor);
  }
  function reunited(actor,task){
    if(!isId(task.seeking))return false;
    const target=state.actors.find(a=>a.name===task.seeking&&a!==actor);
    if(!target)return false;
    const direct=(a,id)=>original(a,id)&&['ACTOR','WITNESS'].includes(knowledge.get(a.id,id).kind);
    for(const f of facts.values()){
      if(!Number.isFinite(f.floor)||f.floor<=Math.max(task.floor??-1,task.last??-1))continue;
      if(!direct(actor,f.id)||!direct(target,f.id))continue;
      if(String(f.content||'').split(/[。！？\n]/).some(line=>line.includes(actor.name)&&line.includes(target.name)&&
         /已经见面|见到了|碰面了|已经重逢|当面交谈/.test(line)&&!/如果|假如|可能|没有|未|想象|听说|计划|将要/.test(line)))return true;
    }
    return false;
  }
  const contacts=new Set(life.contacts.filter(c=>c.floor<=floor).map(c=>c.id));
  const deferred=[],ready=[];
  for(const row of pool){
    const {actor,task}=row;
    const knows=id=>original(actor,id);
    const defer=reason=>deferred.push({who:actor.name,reason});
    if(task.last===floor||actor.lastSimFloor===floor) {
      defer('本楼已经处理');continue;
    }
    if(task.needsFactId&&!knows(task.needsFactId)){
      defer('所需消息尚未证实送达');continue;
    }
    if((task.resolvedByFactId&&knows(task.resolvedByFactId))||reunited(actor,task)) {
      defer('已有完成依据');continue;
    }
    const deadline=knows(task.deadlineFactId)&&Number.isFinite(task.deadlineHour)&&
      task.deadlineHour>=0&&Number.isFinite(now)?task.deadlineHour:null;
    if(task.deadlineFactId&&deadline===null){defer('约定或时间依据待核对');continue}
    if(row.deadlineOnly&&deadline!==null&&deadline>now){defer('约定尚未到期');continue}
    if(deadline!==null&&deadline<now){defer('期限已过，需核对新条件');continue}
    const trigger=triggers.get(actor.id);
    if(!trigger&&row.deadlineOnly&&task.checkedDeadline===task.deadlineFactId){
      defer('本次到期已核对');continue;
    }
    const gate=starts?.entry(task);
    if(gate?.reason){
      // Admit only a separately evidenced trigger. The queued errand is
      // neither sent as the proposed task nor replaced by this detour.
      if(trigger&&knows(trigger.source)&&!gate.ids.includes(trigger.source)&&
          !starts.blocks(actor.name,facts.get(trigger.source)?.content)){
        const separate={id:task.id,world,goal:trigger.reason,next:'',floor,miss:0};
        ready.push({...row,task:separate,independent:true,trigger,
          reasons:[trigger.reason],rank:[Infinity,-1,0,0]});
      }else defer(gate.reason);
      continue;
    }
    const startKey=gate?.key;
    if(!wake({actor,task,trigger,startKey,errandFloor:row.errandFloor},now,floor,deadline)){
      defer('休眠，等待新的交集或已送达消息');continue;
    }
    const mature=!!trigger||knows(task.needsFactId)||Number.isFinite(task.after)&&task.after>0&&task.after<=now;
    const contact=contacts.has(actor.id);
    const rank=[deadline===null?Infinity:deadline-now,mature?-1:0,-Math.max(0,task.miss||0),contact?-1:0];
    ready.push({...row,rank,trigger,startKey,atDeadline:deadline!==null&&deadline===now});
  }
  ready.sort((a,b)=>{
    for(let i=0;i<a.rank.length;i++)if(a.rank[i]!==b.rank[i])return a.rank[i]<b.rank[i]?-1:1;
    return 0;
  });
  // A last-call batch gets a strictly smaller context than a regular run.
  // Require an actual shared public source for every task. Neither a model
  // priority nor an actor's job title is evidence of public visibility.
  const groups=new Map();
  for(const x of ready){
    if(x.independent)continue;
    const t=x.task,f=facts.get(t.routineFactId);
    const at=f&&knowledge.get(x.actor.id,f.id)?.grant?.knownAtFloor;
    if(!f||privateTask(x,facts)||references(x).some(k=>k!==f.id)||f.origin==='sim'||x.indirect||
       !isId(t.next)||!String(f.content||'').includes(t.next)||!String(f.content||'').includes(x.actor.name)||
       t.dependsOn?.length||!original(x.actor,f.id)||!Number.isSafeInteger(at)||at<0)continue;
    const list=groups.get(f.id)||[];
    if(list.length<6)list.push(x);
    groups.set(f.id,list);
  }
  let routine=[];
  for(const [id,candidates] of groups){
    if(knowledge.shared(candidates.map(x=>x.actor.id),id)?.original){
      routine=candidates;break;
    }
  }
  const chosen=!ready.length&&allowDaily&&free.length?
    ordinaryDay({state,free,facts,world,floor,knowledge,lastAdvance,capacity:Math.min(limit,capacity??limit)}):ready.slice(0,limit);
  const daily=!ready.length&&chosen.length>0;
  const batch=batchFor(chosen,{facts,knowledge,floor,capacity});
  const evidence=batch.candidates.flatMap(x=>(daily?[x.source]:references(x)).map(id=>[x.actor.id,id]));
  // Reservation and dispatch reuse the same view. Never cache across operations.
  const views=new Map();
  function material(rows){
    const key=JSON.stringify(rows.map(x=>x.actor.id));
    if(!views.has(key)){
      const view=materialFor(state,{facts,knowledge},rows,floor);
      if(daily){
        // Keep a few shared turning points even if a long absence pushed
        // them out of the usual recent-facts window. No invented gap years.
        const known=view.state.facts.filter(f=>!f.isSecret&&!f.observationOnly&&!f.requiresAbilities?.length&&
          f.isPublic!==false&&(f.origin==='ep_delta'||f.origin==='sim')&&typeof f.content==='string'&&
          rows.every(x=>['ACTOR','WITNESS'].includes(knowledge.get(x.actor.id,f.id)?.kind)));
        const history=known.filter(f=>rows.some(x=>f.entities?.includes(x.actor.id)&&f.content.includes(x.actor.name)))
          .sort((a,b)=>b.floor-a.floor);
        const ids=new Set(evidence.map(([,id])=>id));
        for(const f of [...history.slice(0,3),...rows.flatMap(x=>lifeAnchors(history,x.actor.name,-1,floor+1))]){
          if(ids.size<10)ids.add(f.id);
        }
        view.state.facts=known.filter(f=>ids.has(f.id)).sort((a,b)=>a.floor-b.floor);
        const places=new Set(view.state.facts.map(f=>f.placeId));
        view.state.places=view.state.places.filter(p=>places.has(p.id));
      }
      views.set(key,view);
    }
    return views.get(key);
  }
  function reports(ids){
    if(ids.length!==1)return [];
    const rows=[];
    for(const f of facts.values()){
      const v=heardVersion(knowledge,ids,f,floor);
      if(v)rows.push({id:f.id,text:v.content});
    }
    return rows.slice(-4);
  }
  // Only an actor without a personal checkpoint can lose a first trigger
  // when another actor advances the chat checkpoint. Remember one reference,
  // never a prompt or a response. Selection itself remains read-only here.
  function settleCues(sent,partial) {
    const dispatched=new Set(sent.map(row=>row.actor.id));
    for(const {actor,task,trigger} of ready){
      if(dispatched.has(actor.id)){
        delete task.heldCue;
      }else if(!partial && trigger && ![task.last,task.rest?.floor,task.checkedAt,actor.lastSimFloor]
          .some(at=>Number.isSafeInteger(at)&&at>=0)){
        // Preserve a confirmed rebind only while waiting for the same receipt.
        if(task.heldCue?.source!==trigger.source || task.heldCue.at!==trigger.at){
          task.heldCue={source:trigger.source,at:trigger.at,floor};
        }
      }
    }
  }
  return {ready:chosen,daily,routine,deferred,seeds:traceSeeds(facts.values()),batch,evidence,material,reports,settleCues};
}


// Describe this selection without committing its working copy. Details with
// names or snippets stay with the current diagnostic operation.
const waitingLabels=new Map([
 ['只有设定或提及','尚无直接交集记录'],
 ['无待办或行动条件','本轮暂无待办'],
 ['休眠，等待新的交集或已送达消息','等待新线索'],
 ['时间依据待核对','时间依据待核对'],
 ['剧情时间未到','剧情时间未到'],
 ['已有规则负责当前行动','已有规则负责当前行动'],
 ['旧档与当前资料有冲突，等待核对','旧档与当前资料有冲突，等待核对'],
 ['人物身份或所在世界待确认','人物身份或所在世界待确认'],
 ['同期平行事件','同期平行事件'],
 ['其他世界角色','不在当前世界'],
 ['原卡优先','原卡优先'],
]);
export function screenResult(selection,candidates,deferred,diagnose,floor,excluded=[]) {
  const pool=selection.screening||[];
  const pickedNames=new Set(candidates.map(row=>row.actor.name));
  const later=new Map(deferred.map(d=>[d.who,d.reason]));
  const totals=new Map(),lines=[];
  // Exclusions are diagnostic evidence only, never candidates, actor grants
  // or part of the saved decision list. Leave room for the actual decisions.
  if(excluded.length){
    lines.push('另有 '+excluded.length+' 人未进入本轮候选，具体原因见按轮诊断。');
    if(diagnose)try{
      const limit=Math.min(24,Math.max(0,64-pool.length));
      for(const row of excluded.slice(0,limit)){
        diagnose({kind:'cast',floor,stage:'未进入候选',person:row.who,reason:row.reason});
      }
      if(excluded.length>limit)diagnose({kind:'cast',floor,stage:'初选',
        reason:'另有 '+(excluded.length-limit)+' 人未进入候选，超过详情显示上限。'});
    }catch{ /* Optional reporting cannot affect the simulation. */ }
  }
  let position=0;
  for(const row of pool){
    const picked=!row.reason&&pickedNames.has(row.who);
    const why=row.reason||later.get(row.who);
    const reason=picked?'入选':waitingLabels.get(why)||why||'本轮暂缓';
    if(!picked){
      totals.set(reason,(totals.get(reason)||0)+1);
      if(lines.length<30)lines.push('候选 '+(++position)+' · '+reason);
    }
    if(diagnose)try{
      diagnose({kind:'cast',floor,person:row.who,reason,stage:row.reason?'接触与行动':'调度',
        excerpt:row.excerpt&&Number.isSafeInteger(row.evidenceFloor)?'#'+row.evidenceFloor+' '+row.excerpt:row.source||''});
    }catch{ /* Optional reporting cannot veto an action. */ }
  }
  const total=pool.length;
  if(!total){
    const reason=excluded.length?'暂无可选人物，'+excluded.length+' 人未进入候选。请看按轮诊断。':'暂无可选人物，可查看人物簿，主角和当前视角不会入选';
    if(diagnose)try{diagnose({kind:'cast',floor,reason,stage:'初选'})}catch{}
    return {reason,lines};
  }
  const counts=[...totals].sort(([a],[b])=>Number(a==='尚无直接交集记录')-Number(b==='尚无直接交集记录'));
  const reason=counts.length===1&&counts[0][1]===total
    ? counts[0][0]+'（已检查 '+total+' 人）'
    : '已检查 '+total+' 人'+(counts.length?'，'+counts.slice(0,3).map(([why,n])=>n+' 人'+why).join('，'):'')+
      (counts.length>3?'等':'');
  return {reason,lines};
}
export function publicBrief(rows) {
  return [
    '用自然、简洁的现代中文记录以下已确认的独立日常。只按给出的任务行动，缺条件可等待。',
    '每人最多一条。只写自己的行动，禁止新增人物、地点、传闻、关系、他人的反应或宏观变化。',
    '只返回 JSON。格式为 {"events":[{"who":"角色名","what":"完成的动作"}],"decisions":[{"who":"角色名","action":"wait","reason":"等待原因"}]}。',
    JSON.stringify(rows.map(({actor,task})=>({who:actor.name,next:task.next}))),
  ].join('\n');
}
