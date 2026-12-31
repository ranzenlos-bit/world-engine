import {supports,causeScope} from './causes.mjs';

// Local display values only. A missing observation is not proof of absence.
const possible=/据说|听说|传闻|谣言|据传|或许|也许|推测|可能|猜测|疑似|尚未证实|如果|假如|梦见|打算|计划|准备|将要|即将|[？?]/u;
const withheld=/未公开|不公开|未透露姓名|匿名|不知.{0,6}身份|隐瞒身份|真实身份|化名|秘密|机密|暗中|未送达|未寄出|尚未收到|私下|密信|未公开|悄悄|撤回|已撤销/u;
const publicAct=/公开|公示|公告|公布|开业|开张|停业|受聘|入职|毕业|就任|开诊|开学|落成|通航|停航|封路|恢复通行|通车|涨价|降价|重建|重开/u;
const words=t=>typeof t==='string'&&!!t.trim()&&!/[<>{}\u0000-\u001f]/u.test(t);
const unique=rows=>{
  const out=new Map();
  for(const x of rows)if(x&&words(x.id))out.set(x.id,out.has(x.id)?null:x);
  return out;
};
const recent=(a,b)=>b.floor-a.floor;
const row=(title,floor,text,kind)=>({title,floor,text,kind});
export function reflections({state,user,reader,world,locked,validFloor,visible,confirmed,invalid=new Set(),staleThrough=-1}){
  const actors=unique(state.actors||[]),places=unique(state.places||[]);
  const result={people:[],causes:[],world:[],others:[],uncertain:[]};
  const scope=x=>{
    if(!Number.isSafeInteger(x.floor)||x.floor<0||!validFloor(x.floor))return false;
    const tick=state.clock?.timeline?.rows?.[x.floor];
    const area=typeof tick==='number'?'当前世界':tick?.world;
    if(area&&area!==world||x.world&&x.world!==world)return false;
    return !!(area||x.world)||!locked&&world==='当前世界';
  };
  const safe=(t,limit=500,own)=>words(t)&&t.length<=limit&&!withheld.test(t)&&visible(t,own);
  const trusted=x=>scope(x)&&!x.isSecret&&x.isPublic!==false&&!x.requiresAbilities?.length&&
    !x.isFalse&&!x.retracted&&!x.pendingHistory;
  const seen=new Map();
  for(const x of state.living?.contacts||[]){
    if(!scope(x)||!actors.get(x.id)||!['共同亲历','见面或通信'].includes(x.source))continue;
    seen.set(x.id,Math.min(seen.get(x.id)??Infinity,x.floor));
  }
  const rows=unique(state.facts||[]),retired=new Set(invalid);
  for(const f of rows.values())if(f&&!f.retracted&&!f.pendingHistory&&!f.isFalse&&f.supersedesFactId&&scope(f))
    retired.add(f.supersedesFactId);
  const allowed=[];
  for(const f of rows.values()){
    if(!f||retired.has(f.id)||!trusted(f)||reader&&!reader.accept(f)||!words(f.content)||possible.test(f.content))continue;
    if(f.origin==='ep_delta'){
      if(!confirmed(f))continue;
    }else if(f.origin==='sim'){
      if(f.isSecret!==false||!(f.isPublic===true||publicAct.test(f.content)||reader?.witnessed(f,scope)))continue;
    }else continue;
    if(safe(f.content,500,reader?f:null))allowed.push(f);
  }
  // Require one whole visible support group. Unknown dependencies and cycles
  // never become chains just because their prose happens to look related.
  const keep=new Set(causeScope(allowed.filter(f=>supports(f).some(g=>g.every(id=>rows.get(id)?.floor<=f.floor)))).keep);
  const records=allowed.filter(f=>keep.has(f.id)).sort(recent);
  if(reader){
    const notices=[];
    for(const e of state.macroWorld?.chronicle||[])if(trusted(e)&&e.floor>staleThrough&&e.status==='resolved'&&
      e.isPublic===true&&!e.ruling&&safe(e.outcome)&&!possible.test(e.outcome))
      notices.push({...row('世界事件',e.floor,e.outcome,'公开变化'),id:e.id});
    for(const r of state.publicRipples||[])if(trusted(r)&&r.floor>staleThrough&&safe(r.text)&&
      /据说|听说|传闻|据传|尚未证实/u.test(r.text))
      notices.push({...row('传闻',r.floor,r.text,'听说'),id:r.id});
    return reader.collect({records,actors,scope,safe,world,notices});
  }
  const people=new Map();
  for(const f of records){
    const ids=new Set(f.entities||[]);
    const faces=[...ids].map(id=>actors.get(id)).filter(a=>a&&a.name!==user&&
      (!a.world||a.world===world)&&safe(a.name,64)&&f.content.includes(a.name));
    for(const a of faces){
      if(!seen.has(a.id)&&!publicAct.test(f.content)&&f.isPublic!==true)continue;
      if(seen.has(a.id)&&f.floor<seen.get(a.id))continue;
      if(!people.has(a.id))people.set(a.id,[]);
      people.get(a.id).push(f);
    }
    const groups=supports(f).filter(g=>g.length&&g.every(id=>keep.has(id)&&rows.get(id).floor<=f.floor));
    if(groups.length){
      result.causes.push({...row('相关记录',f.floor,f.content,'有来源'),groups:groups.map(g=>g.map(id=>{
        const cause=rows.get(id);return {floor:cause.floor,text:cause.content};
      }))});
    }
    if(publicAct.test(f.content)||f.isPublic===true)
      result.world.push(row('公开变化',f.floor,f.content,f.origin==='sim'?'已发生的行动':'历史记录'));
  }
  for(const [id,events] of people){
    const a=actors.get(id),known=seen.has(id),f=events[0];
    const place=places.get(f.placeId);
    const title=place&&(!place.world||place.world===world)&&!place.isSecret&&safe(place.name,48)&&f.content.includes(place.name)
      ?a.name+' · '+place.name:a.name;
    result[known?'people':'others'].push({...row(title,f.floor,f.content,known?'曾有交集':'公开记录'),
      earlier:events.slice(1,3).map(x=>({floor:x.floor,text:x.content})),
      unknown:known&&f.floor===seen.get(id)});
  }
  // No active arcs, future plans, private rulings, signal queues or raw digests.
  for(const e of state.macroWorld?.chronicle||[]){
    if(!trusted(e)||e.floor<=staleThrough||e.status!=='resolved'||e.isPublic!==true||e.ruling||
       !safe(e.outcome)||possible.test(e.outcome))continue;
    result.world.push(row('世界事件',e.floor,e.outcome,'已有结果'));
  }
  for(const r of state.publicRipples||[]){
    if(!r||!trusted(r)||r.floor<=staleThrough||!safe(r.text)||!possible.test(r.text)||
       !/据说|听说|传闻|据传|尚未证实/u.test(r.text))continue;
    result.uncertain.push(row('公开传闻',r.floor,r.text,'未经证实'));
  }
  result.world.sort(recent);result.uncertain.sort(recent);
  return result;
}
