import {activeFact,elapsedSince} from './journey.mjs';
import {instant} from './time-evidence.mjs';
import {supports} from './causes.mjs';
import {stamp} from './edition.mjs';

// Topic hints group existing paragraphs. They never establish causality or a grant.
const motifs=[
  /筹钱|集资|筹款|凑钱|盘下|置办|买店|买下|买酒馆|接手|装修|筹备开|开店|开张|开业|开门迎客|试营业/u,
  /寻人|失踪|找寻|寻找|打听|下落|寻亲|音讯|找回/u,
  /集结|招募|招人|召集|重组|征兵|招兵/u,
  /起航|启航|航行|出航|靠岸|抵港|返航/u,
  /修复|修缮|修桥|重修|重建|完工|竣工|通车|通行/u,
  /拜师|求学|入学|毕业|出师/u
];
const end=/开业|开张|开门迎客|毕业|出师|落成|竣工|完工|解散|辞职|离职|退休|找回|重逢|婚礼|成婚|去世|落幕|离世|身亡|远走|迁居/u;
const vague=/^.{0,12}(?:收到了?|等到了?|寄出了?)(?:一封)?(?:回信|来信|消息|答复)[。！!]?$|^.{0,10}(?:点了点头|回来了|离开了)[。！!]?$/u;
const keyOf=x=>stamp(JSON.stringify(x));
const same=(a,b)=>a.some(x=>b.includes(x));
function describe(f,actors){
  const who=(f.entities||[]).filter(id=>actors.get(id));
  const topic=motifs.findIndex(r=>r.test(f.content));
  let text=f.content;
  for(const id of who)text=text.replaceAll(actors.get(id).name,' ');
  const words=new Set();
  for(const part of text.match(/[\p{Script=Han}]{2,}|[a-z]{4,}/giu)||[]){
    if(/[a-z]/i.test(part))words.add(part.toLowerCase());
    else for(let j=1;j<part.length;j++)words.add(part.slice(j-1,j+1));
  }
  return {who,topic,words,place:f.placeId,goal:f.goalId,done:end.test(text),vague:vague.test(f.content)};
}
function fits(a,b){
  if(a.vague||b.vague||a.goal&&b.goal&&a.goal!==b.goal)return false;
  const person=same(a.who,b.who),place=a.place&&a.place===b.place;
  if(a.goal&&a.goal===b.goal&&person)return true;
  if(a.topic>=0&&b.topic>=0&&a.topic!==b.topic)return false;
  let hits=0;
  for(const w of a.words)if(b.words.has(w)&&!/^(?:今天|今日|昨天|已经|开始|继续|他们|她们|一起|一个|了.|在.|的.|来到|回到|前往|收到|到了|消息|得知)$/u.test(w))hits++;
  if(a.topic>=0&&a.topic===b.topic)return !!(person&&(place||hits)||place&&hits>=2);
  return !!(person&&hits>=2||place&&hits>=3);
}
function organize(records,actors){
  const groups=[],byFact=new Map(),pool=new Map();
  for(const f of records){
    const hint=describe(f,actors),tags=hint.who.map(id=>'a'+id);
    if(hint.place)tags.push('p'+hint.place);
    const parents=supports(f).filter(g=>g.length&&g.every(id=>byFact.has(id)));
    const leads=new Set(parents.flat().map(id=>byFact.get(id)));
    let group=leads.size===1?[...leads][0]:null;
    if(group?.last.done)group=null;
    if(!supports(f).some(g=>g.length)){
      const options=new Set(tags.flatMap(t=>pool.get(t)||[]).filter(x=>!x.last.done&&fits(x.last,hint)));
      if(options.size===1)group=[...options][0];
    }
    if(!group){group={key:keyOf(['story',f.id]),items:[]};groups.push(group)}
    byFact.set(f.id,group);
    group.last=hint;
    for(const t of tags)pool.set(t,[group,...(pool.get(t)||[]).filter(x=>x!==group).slice(0,15)]);
  }
  return {groups,byFact};
}

// Only explicit, ordered dates in these very paragraphs can justify a day gap.
function writtenDay(text){
  const m=text.match(/^(?:【|\[)?第(\d{1,6})天[】\]、，：: ]/u);
  if(m)return {unit:'day',n:Number(m[1])};
  const d=text.match(/^(?:【|\[)?(\d{4})[-年](\d{1,2})[-月](\d{1,2})日?[】\]、，：: ]/u);
  if(!d)return null;
  const when=instant(d[1]+'-'+d[2]+'-'+d[3]+' 00:00');
  return when?.date?{unit:'date',n:when.ms/86400000}:null;
}
export function readChapters({records,actors,scope,safe,world,store,chat,through,user,knowledge,progress,identity,notices}){
  const pages=new Map();
  function edition(i){
    if(!pages.has(i)){
      const m=chat[i];
      pages.set(i,keyOf([i,m.swipe_id??0,m.send_date,store.storyEditions?.[i]?.key,m.mes]));
    }
    return pages.get(i);
  }
  const partition=keyOf([identity,world,user,(store.storyTrips||[]).map(t=>[t.kind,t.floor,t.from,t.to,chat[t.floor]?edition(t.floor):null])]);
  const shelf=progress(partition);
  const names=new Set(),dupes=new Set();
  for(const a of actors.values())if(a){if(names.has(a.name))dupes.add(a.name);names.add(a.name)}
  const usable=id=>{
    const a=actors.get(id);
    return a&&!a.isSecret&&a.isPublic!==false&&(!a.world||a.world===world)&&!dupes.has(a.name)&&safe(a.name,64);
  };
  const player=[...actors.values()].find(a=>a?.name===user&&usable(a.id))?.id;
  const facts=[...records].sort((a,b)=>a.floor-b.floor);
  const {groups,byFact}=organize(facts,actors);
  const grants=new Map(),people=new Map();
  function arrived(g){
    if(!g.transit&&!g.deliveryId)return true;
    const t=g.transit;
    if(!t||!g.deliveryId||t.world!==world||t.source!==g.sourceNpcId||t.target!==g.actorId||
      t.route!==g.routeFactId||t.sent!==g.sentAtFloor||!scope({floor:t.sent,world:t.world})||
      !Number.isSafeInteger(g.sourceGrantFloor)||g.sourceGrantFloor>t.sent||t.sent>g.knownAtFloor||
      !Number.isSafeInteger(t.ms)||t.ms<=0)return false;
    const route=activeFact(store.state,t.route,t.world,t.sent);
    return !!route&&scope(route)&&(elapsedSince(store.state.clock?.timeline,t.world,t.sent,g.knownAtFloor)??-1)>=t.ms;
  }
  const factById=new Map(facts.map(f=>[f.id,f]));
  for(const g of store.state.grants||[]){
    if(!byFact.has(g.factId)||!usable(g.actorId)||g.knownAtFloor>through||g.knownAtFloor<factById.get(g.factId).floor||
      g.sourceNpcId&&!usable(g.sourceNpcId)||g.sourceGrantFloor!=null&&(!Number.isSafeInteger(g.sourceGrantFloor)||
        g.sourceGrantFloor<factById.get(g.factId).floor||g.sourceGrantFloor>g.knownAtFloor)||
      !scope({...g,floor:g.knownAtFloor})||g.pendingHistory||g.retracted||g.isSecret||!arrived(g)||
      !['WITNESS','ACTOR','HEARSAY','RUMOR_FALSE'].includes(g.sourceType))continue;
    if(!grants.has(g.factId))grants.set(g.factId,[]);
    grants.get(g.factId).push(g);
  }
  // Rebuild relays only from grants that survived the same selection,
  // time, delivery and identity checks. Omitted intermediaries cannot relay.
  const view=knowledge({actors:store.state.actors,facts,grants:[...grants.values()].flat()},through);
  for(const f of facts){
    const group=byFact.get(f.id);
    const origin=keyOf([edition(f.floor),f.id,f.origin,f.content,f.entities,f.placeId,supports(f)]);
    const versions=[],known=new Set();
    const valid=(grants.get(f.id)||[]).filter(g=>view.forGrant(g));
    for(const g of valid){
      const v=view.forGrant(g),t=v.content;
      if(!safe(t,500,f)||v.kind==='INFERRED'||g.requiresReport&&!g.distortedContent)continue;
      if(g.sourceNpcId&&(!usable(g.sourceNpcId)||!valid.some(x=>x.actorId===g.sourceNpcId&&x!==g&&
          x.knownAtFloor<=g.knownAtFloor&&(g.sourceGrantFloor==null||x.knownAtFloor===g.sourceGrantFloor))))continue;
      const relay=!v.original||!['ACTOR','WITNESS'].includes(g.sourceType);
      const speaker=relay&&g.sourceNpcId?actors.get(g.sourceNpcId).name:'';
      const token=v.original?origin:keyOf([origin,'version',t,g.sourceType,g.sourceNpcId,g.sourceGrantFloor]);
      const detail=keyOf([token,g.actorId,edition(g.knownAtFloor),g.sourceType,g.sourceNpcId,speaker,g.sourceGrantFloor,
        g.sourceGrantFloor==null?null:edition(g.sourceGrantFloor),g.deliveryId,g.routeFactId]);
      if(g.actorId===player)known.add(token);
      versions.push({g,t,token,detail,relay,speaker});
    }
    const item={id:f.id,floor:f.floor,token:origin,text:f.content,kind:f.origin==='sim'?'后台行动':'剧情记录',
      visible:known.has(origin)||shelf.has(origin),date:writtenDay(f.content)};
    if(f.origin==='sim'){
      item.round=Number.isSafeInteger(f.advanceRound)&&f.advanceRound>0?f.advanceRound:0;
      item.thread=group.key;
      const actor=actors.get(f.entities?.[0]);
      if(actor&&usable(actor.id)&&f.content.startsWith(actor.name))item.subject=actor.name;
    }
    group.items.push(item);
    for(const {g,t,token,detail,relay,speaker} of versions){
      if(!people.has(g.actorId))people.set(g.actorId,{name:actors.get(g.actorId).name,id:g.actorId,chapters:[],rows:[],details:new Set()});
      const person=people.get(g.actorId);
      if(person.details.has(detail))continue;
      person.details.add(detail);
      person.rows.push({id:f.id,key:group.key,text:t,token,detail,speaker,floor:g.knownAtFloor,kind:relay?'听说':'亲历',
        visible:known.has(token)||shelf.has(token),details:g.actorId===player||shelf.has(detail)});
    }
  }
  const seen=new Set();
  for(const r of notices){
    if(r.floor>through||seen.has(keyOf([r.floor,r.text])))continue;
    seen.add(keyOf([r.floor,r.text]));
    const token=keyOf(['notice',edition(r.floor),r.kind,r.id,r.text]);
    groups.push({key:token,items:[{token,kind:r.kind,floor:r.floor,text:r.text,visible:shelf.has(token),temporary:!r.id}]});
  }
  groups.sort((a,b)=>a.items[0].floor-b.items[0].floor);
  for(const person of people.values()){
    // Keep the same thread through a side errand. Order each story by
    // receipt, never by the date of what somebody heard about.
    const threads=new Map();
    for(const row of person.rows.sort((a,b)=>a.floor-b.floor)){
      if(!threads.has(row.key)){
        const chapter={key:row.key,items:[]};
        threads.set(row.key,chapter);person.chapters.push(chapter);
      }
      threads.get(row.key).items.push(row);
      if(end.test(row.text)&&row.kind==='亲历')threads.clear();
    }
    delete person.details;
  }
  for(const ch of groups){
    delete ch.last;
    let prev=null;
    for(const row of ch.items){
      if(row.visible&&row.date&&prev?.date?.unit===row.date.unit&&row.floor>prev.floor&&row.date.n>prev.date.n)
        row.gap=row.date.n-prev.date.n;
      prev=row.visible?row:null;
    }
  }
  return {chapters:groups,people:[...people.values()].sort((a,b)=>Number(a.id===player)-Number(b.id===player)),shelf,partition};
}
