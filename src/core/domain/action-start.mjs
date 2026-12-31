// A start is the earliest permitted instant for one action, not a deadline.
// Only a selected story fact known by the actor can release that action.
import {calendarTarget,compareMoment,ordinal,localPrefix} from './story-calendar.mjs';
import {activeFacts} from './intersections.mjs';

const clean=s=>typeof s==='string'?s.trim().replace(/[。！.!]+$/u,'').trim():'';
const simple=s=>clean(s).replace(/[\s，,。！!、了]/gu,'');
const literal=/^(?:第[一二三四五六七八九十零两\d]+[天日]|\d{4}(?:年|[-/.])\d)/u;
const qualifier=/^(?:约定|约好|定于|必须|需要|要|将|规定|最早|等到|等|直至|到|从|自|在|于|：|:|，|,|\s)+/u;
const negative=/回忆|当年|曾经|打算|如果|假设|可能|传闻|听说|据说|或许|以为|取消|不再|不用|推迟|改为|之前|以前|截止|最迟|不晚于|为止|[?？「」“”\n]/u;
const early='行动开始时间未到', unknown='行动开始时间待核对';

// Bind the time to the explicit actor and the actual next action. A timestamp
// elsewhere on the page, or a date on a different errand, has no authority.
export function startClause(text,name,next){
  const line=clean(text),action=clean(next);
  if(!name||action.length<2||!line.startsWith(name)||!line.endsWith(action)||line.length>400||negative.test(line))return null;
  const head=line.slice(name.length,-action.length).trim();
  const marker=head.replace(qualifier,'').replace(/(?:开始|起|之后|以后|后|才可以|才能|才可|才|方可|可以|，|,|\s)+$/u,'');
  if(!literal.test(marker)&&!localPrefix.test(marker)||/[。！？；;]|[前止]$/u.test(marker))return null;
  // Unrecognized precision must not silently turn a timed appointment into midnight.
  if(/^第/u.test(marker)){
    const day=ordinal(marker);
    return day&&/^第[一二三四五六七八九十零两\d]+[天日]$/u.test(marker)?{day}:{invalid:true};
  }
  const target=calendarTarget(marker);
  return target&&!target.invalid&&!target.rest?target:{invalid:true};
}

function verdict(moment,target){
  if(!moment||target.invalid)return unknown;
  const cmp=target.day?(moment.day==null?null:moment.day-target.day):compareMoment(moment,target);
  return cmp==null?unknown:cmp<0?early:'';
}

export function actionStarts(state,env,floor,knowledge,readView){
  const tasks=state.living?.tasks?.filter(t=>t?.world===env.world&&clean(t.next))||[];
  if(!tasks.length)return null;
  const facts=activeFacts(state,env.world,floor,env.locked);
  const people=new Map(),names=new Set(),duplicates=new Set();
  for(const a of state.actors){
    if(names.has(a.name))duplicates.add(a.name);
    names.add(a.name);people.set(a.id,a);
  }
  const entries=new Map(),held=new Map();
  let view;
  for(const task of tasks){
    const a=people.get(task.id);
    if(!a?.name||duplicates.has(a.name)||a.world&&a.world!==env.world)continue;
    const ids=[...new Set([task.needsFactId,task.routineFactId,task.deadlineFactId].filter(Boolean))];
    const tests=[];
    for(const id of ids){
      const f=facts.get(id);
      if(!f)continue;
      const target=startClause(f.content,a.name,task.next);
      if(!target)continue;
      const v=knowledge.get(a.id,id),at=v?.grant?.knownAtFloor;
      const source=(f.world===env.world||!f.world&&(env.world==='当前世界'||state.clock?.timeline?.rows?.[f.floor]?.world===env.world))&&
        Number.isSafeInteger(f.floor)&&f.floor>=0&&f.floor<=floor&&
        f.origin==='ep_delta'&&!f.observationOnly&&v?.original===true&&
        Number.isSafeInteger(at)&&at>=f.floor&&at<=floor&&!v.grant.historical;
      let reason=unknown;
      if(source){
        if(view===undefined)view=readView()||null;
        const selected=view?.selected(f.floor);
        const present=selected?.text.split(/[。！!？?\n]/u).some(s=>clean(s)===clean(f.content));
        if(present&&view.world===env.world)reason=verdict(view.calendar,target);
      }
      tests.push({id,reason,target});
    }
    if(!tests.length)continue;
    const ambiguous=tests.some(x=>JSON.stringify(x.target)!==JSON.stringify(tests[0].target));
    const reason=ambiguous?unknown:tests.find(x=>x.reason)?.reason||'';
    const key=tests.map(x=>x.id).join('\n');
    entries.set(task,{reason,key,ids});
    const clock=state.living.worlds?.find(w=>w.name===env.world);
    if(reason||task.after&&(!Number.isFinite(clock?.hours)||clock.clockIssue||task.after>clock.hours)){
      held.set(a.name,simple(task.next));
    }
  }
  if(!entries.size)return null;
  function blocks(who,value){
    if(!held.size)return false;
    const text=simple(typeof value==='string'?value:JSON.stringify(value));
    for(const [name,action] of held){
      if((name===who||text.includes(name))&&text.includes(action))return true;
    }
    return false;
  }
  function checked(name,at){
    for(const t of entries.keys())if(people.get(t.id)?.name===name)t.checkedAt=at;
  }
  return {entry:t=>entries.get(t),held:name=>held.has(name),blocks,checked};
}
