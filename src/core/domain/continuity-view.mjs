// Per-read projection. Never write into a source entry or the historical graph.
import {plan} from './continuity.mjs';
import {activeFacts} from './intersections.mjs';
import {parse} from './local-reference.mjs';

const token=x=>typeof x==='string'&&x.trim()===x&&!!x;
const valid=n=>Number.isSafeInteger(n)&&n>=0;
const key=(...parts)=>JSON.stringify(parts);
const denial=/^([^。；，！？\n]{1,36}?)(?:从未存在过?|并不存在|不存在|从来没有存在过|是虚构人物)[。.]?$/u;
const family=/^([^。；，！？\n]{1,28}?)(?:从未有过|没有|并无|从来没有)(?:任何)?(女儿|儿子|子女)[。.]?$/u;
const doubtful=/未曾|传闻|听说|据说|也许|如果|可能|假如|并未|没有|并非|不是|不曾|梦见|未来|打算|计划|取消|假装|想象|谣言|误以为|从未|[?？]/u;

function history(state,scope,floor,invalid,locked){
  const byName=new Map(),relatives=new Map();
  const active=activeFacts(state,scope.world,floor,locked);
  const actors=new Map(state.actors.map(a=>[a.id,a]));
  const seen=new Set(),duplicates=new Set();
  for(const f of state.facts)if(seen.has(f.id))duplicates.add(f.id);else seen.add(f.id);
  for(const f of active.values()){
    if(f.origin!=='ep_delta'||invalid?.has(f.id)||!token(f.id)||duplicates.has(f.id)||
       !valid(f.floor)||f.floor>floor||f.day!=null&&(!valid(f.day)||f.day>scope.day)||
       typeof f.content!=='string'||!Array.isArray(f.entities)||doubtful.test(f.content))continue;
    const interval=state.clock?.timeline?.rows?.[f.floor];
    const zone=typeof interval==='number'?'当前世界':interval?.world;
    if(interval?.issue||zone&&zone!==scope.world||!zone&&!f.world&&(locked||scope.world!=='当前世界'))continue;
    for(const actorId of f.entities){
      const actor=actors.get(actorId),name=actor?.name;
      if(!token(name)||!token(actorId)||actor.world&&actor.world!==scope.world||!f.content.includes(name))continue;
      const add=(index,k)=>{
        if(!index.has(k))index.set(k,[]);
        index.get(k).push({f,actorId,name});
      };
      add(byName,name);
      for(const m of f.content.matchAll(/([\p{L}\p{N}·]{1,28})的(女儿|儿子)(?:是|叫|名叫|为)?([\p{L}\p{N}·]{1,40})/gu)){
        if(!m[3].startsWith(name))continue;
        for(const role of [m[2],'子女'])add(relatives,key(m[1],role));
      }
    }
  }
  return {byName,relatives};
}

export function reconcile(sources,context){
  const {state,scope,floor,invalid,inside,choice}=context;
  if(!scope||!token(scope.save)||!token(scope.branch)||!token(scope.world)||!valid(scope.day)||!state||!Array.isArray(state.facts)||!Array.isArray(state.actors)||!valid(floor))return;
  const rows=[],links=new Map(),subjects=new Map(),emitted=new Set(),labels=new Map();
  const places=Array.isArray(state.places)?state.places.filter(p=>token(p?.name)&&!p.virtual&&(!p.world||p.world===scope.world)):[];
  let old;
  const prior=()=>old??=history(state,scope,floor,invalid,inside);
  const add=(id,topic,kind,value,day=scope.day,status='valid')=>rows.push({...scope,id,topic,kind,value,day,state:status});
  for(const src of sources){
    if(src.role==='reference'||!src.projected||src.projected.referenceOnly)continue;
    for(const e of src.projected.entries){
      const text=e.content.trim();
      if(!text||text.length>160)continue;
      const no=denial.exec(text),kin=family.exec(text);
      const relation=no&&/^(.+?)的(女儿|儿子)$/.exec(no[1]);
      let topic,value,anchors,price;
      if(no||kin){
        const name=(no||kin)[1].trim();
        if(!name||doubtful.test(name))continue;
        topic=no?key('person',name):key('kin',name,kin[2]);
        anchors=relation?prior().relatives.get(key(relation[1],relation[2])):
          no?prior().byName.get(name):prior().relatives.get(key(name,kin[2]));
        if(!anchors?.length)continue;
        value='absent';
        subjects.set(topic,anchors);
        for(const {f} of anchors){
          const aid=key('history',topic,f.id);
          if(emitted.has(aid))continue;
          emitted.add(aid);
          add(aid,topic,'anchor','present',f.day??0);
        }
      }else{
        if(!/标准报价|标准价格|统一报价|收费标准/.test(text))continue;
        const matches=places.filter(p=>text.startsWith(p.name)&&parse(text,p.name,true));
        if(!matches.length)continue;
        const p=matches.sort((a,b)=>b.name.length-a.name.length)[0];
        price=parse(text,p.name,true);
        topic=key('price',p.name,price.topic);
        value=price.value;
        labels.set(topic,p.name+price.topic);
      }
      const uid=e.uid??e.id;
      const id=key('source',src.role,src.name,uid==null||src.review?['unknown',rows.length]:String(uid));
      add(id,topic,'rule',value,scope.day,src.review||uid==null?'pending':'valid');
      links.set(id,{src,e,topic,price,uid});
    }
  }
  if(!rows.length)return;
  const verdict=plan(scope,rows);
  if(!verdict.review.length)return;
  const held=new Set(),texts=new Set(),prices=new Set(),names=new Set(),people=new Set(),proof=[],origins=[];
  for(const id of verdict.hold){
    const link=links.get(id);
    if(!link)continue;
    const {src,e,topic,price,uid}=link;
    held.add(e);texts.add(e.content);
    origins.push([src.role,uid]);
    if(price)prices.add(labels.get(topic));
    else proof.push([id,e.content]);
  }
  for(const topic of verdict.review){
    for(const {f,name,actorId} of subjects.get(topic)||[]){
      names.add(name);people.add(actorId);proof.push([topic,f.id,f.floor,actorId,f.content]);
    }
  }
  const stamp=people.size?key(scope.save,scope.branch,scope.world,proof):'';
  const retained=!!stamp&&choice===stamp;
  const paused=retained?[]:[...names];
  const limits={paused,prices:[...prices]};
  for(const src of sources){
    const view=src.projected;
    if(!view||src.role==='reference')continue;
    view.entries=view.entries.filter(e=>!held.has(e));
    view.localRules=view.localRules.filter(r=>!texts.has(r.text));
    if(Array.isArray(view.serviceRules))view.serviceRules=view.serviceRules.filter(r=>!texts.has(r.text));
    view.limits=limits;
  }
  return {held,stamp,retained,paused,prices:limits.prices,origins,people:people.size,verdict};
}
