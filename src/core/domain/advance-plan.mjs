export {actionStarts} from './action-start.mjs';
// No scheduler consults a model. Hints can narrow eligibility, never grant
// knowledge, advance time, or change the player's chosen depth.
import {heardVersion} from './heard.mjs';
import {intersections} from './intersections.mjs';
import {batchFor,privateTask,materialFor,references} from './mixed.mjs';
import {traceSeeds} from './causes.mjs';
import {isPassiveHobbyGoal} from './growth-evidence.mjs';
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
export function rankTasks({state,pool,world,floor,knowledge,limit=12,lookup,capacity,starts}){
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
  const chosen=ready.slice(0,limit);
  const batch=batchFor(chosen,{facts,knowledge,floor,capacity});
  const evidence=batch.candidates.flatMap(x=>references(x).map(id=>[x.actor.id,id]));
  // Reservation and dispatch reuse the same view. Never cache across operations.
  const views=new Map();
  function material(rows){
    const key=JSON.stringify(rows.map(x=>x.actor.id));
    if(!views.has(key))views.set(key,materialFor(state,{facts,knowledge},rows,floor));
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
  return {ready:chosen,routine,deferred,seeds:traceSeeds(facts.values()),batch,evidence,material,reports,settleCues};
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
