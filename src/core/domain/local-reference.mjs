// Read-only lookups for one operation. No cache or permission crosses a
// branch. All facts come from the already corrected pre-action graph.
import {selectReferences} from './reference.mjs';
import {activeFacts} from './intersections.mjs';

const day=n=>Number.isSafeInteger(n)&&n>=0;
const ask=/^(?:想要?|准备|计划|打算|再次|继续|去)?(?:询问|打听|咨询|核对|了解|确认|查询|询价)[：:]?(.{1,48}?)(报价|价格|费用|收费标准|工期|耗时|时长|实付|付款金额)[。？?]?$/u;
const statement=/^(.{1,48}?)(标准报价|标准价格|收费标准|统一报价|报价|价格|费用|工期|耗时|时长|实付|付款金额)(?:是|为|[:：])?(\d{1,8}(?:\.\d{1,2})?)(枚银币|枚金币|枚铜币|银币|金币|铜币|元|块钱|分钟|小时|天|日)[。.]?$/u;
const unsound=/如果|听说|传闻|据说|可能|也许|似乎|估计|预计|大概|或许|取消|秘密|私下|优惠|折扣|减免|特价|曾经|尚未|没有|并非|禁止|拒绝|不再|其他人|参考价|起价|最低|最高|[，,:：。？！?!；;\n<>{}]/u;
const aspect=s=>/工期|耗时|时长/.test(s)?'duration':/付款金额|实付/.test(s)?'paid':'quote';
const trim=s=>s.replace(/的$/u,'');
function item(prefix,place){
  const whole=trim(prefix);
  const topic=whole.startsWith(place)?whole.slice(place.length).replace(/^的/u,''):whole;
  if(!/^[\p{L}\p{N}·-]{2,28}$/u.test(topic)||unsound.test(topic))return;
  return topic;
}
export function parse(text,place,rule=false){
  const m=typeof text==='string'&&text.length<=100&&!/[\r\n]/.test(text)&&statement.exec(text.trim().replace(/[ \t]+/gu,''));
  if(!m||!m[1].startsWith(place))return;
  const topic=item(m[1],place),field=aspect(m[2]);
  if(!topic||(field==='duration')!==/分钟|小时|天|日/.test(m[4]))return;
  const standard=/^(?:标准报价|标准价格|收费标准|统一报价)$/.test(m[2]);
  if(rule&&!standard)return;
  return {topic,aspect:field,value:m[3]+m[4],standard};
}
function here(state,actor,env){
  if(!actor?.place||actor.world&&actor.world!==env.world)return;
  const found=state.places.filter(p=>p.id===actor.place);
  const place=found[0];
  if(found.length!==1||!place.name||place.virtual||place.world&&place.world!==env.world||
     state.places.some(p=>p!==place&&p.name===place.name))return;
  return place;
}
function request(state,actor,env){
  const place=here(state,actor,env);
  if(!place)return;
  const task=state.living?.tasks?.find(t=>t.id===actor.id&&t.world===env.world);
  for(const text of [task?.next,task?.goal,actor.goal]){
    if(typeof text!=='string')continue;
    const m=ask.exec(text.trim().replace(/\s+/gu,''));
    if(!m)continue;
    const topic=item(m[1],place.name);
    if(topic)return {place,topic,aspect:aspect(m[2])};
  }
}

// Same service and same terms only. Keep modifiers in the exact topic;
// never derive terms or a base price from the buyer's assets.
export function localEvidence(state,env,floor,knowledge,actor,query=request(state,actor,env)){
  if(!query||!day(floor)||!day(state.clock?.day))return;
  const {place,topic,aspect:field}=query;
  const scope={branch:'current',world:env.world,place:place.id,topic,aspect:field,terms:'same'};
  const rows=[],values=new Map(),rules=env.localRules||[];
  const matches=x=>x&&x.topic===topic&&x.aspect===field;
  for(const r of rules){
    const parsed=parse(r.text,place.name,true);
    if(!matches(parsed))continue;
    const id='rule:'+r.key;
    rows.push({...scope,id,origin:id,kind:'rule',status:'verified',knownBy:[],active:true,day:state.clock.day,privateFor:null});
    values.set(id,parsed.value);
  }
  const active=activeFacts(state,env.world,floor,env.locked);
  const unique=new Set(),dups=new Set();
  for(const f of state.facts)if(unique.has(f.id))dups.add(f.id);else unique.add(f.id);
  for(const f of active.values()){
    if(f?.placeId!==place.id||f.origin!=='ep_delta'||f.isFalse||f.isSecret!==false||f.isPublic===false||
       f.requiresAbilities?.length||f.pendingHistory||!day(f.day)||f.day>state.clock.day||!day(f.floor)||f.floor>floor||
       f.advanceBasis||f.causeGroups||f.basisFactIds!=null||dups.has(f.id)||typeof f.id!=='string'||!f.id.trim())continue;
    const interval=state.clock.timeline?.rows?.[f.floor];
    const zone=typeof interval==='number'?'当前世界':interval?.world;
    if((f.world||zone)!==env.world||zone&&zone!==env.world||interval?.issue)continue;
    const parsed=parse(f.content,place.name);
    if(!matches(parsed))continue;
    const view=knowledge.get(actor.id,f.id);
    const known=day(view?.grant?.knownAtFloor)&&view.grant.knownAtFloor>=f.floor&&
      view.grant.knownAtFloor<=floor&&view.original&&['ACTOR','WITNESS','HISTORY'].includes(view.kind);
    const id='fact:'+f.id;
    rows.push({...scope,id,origin:id,kind:'history',day:f.day,status:'verified',privateFor:null,knownBy:known?[actor.id]:[]});
    values.set(id,parsed.value);
  }
  // Never manufacture a guess from missing local coverage.
  const result=selectReferences({...scope,actor:actor.id,day:state.clock.day,coverage:'partial'},rows);
  return {...result,values,query};
}

// Only the intersection of personally verified observations may enter a
// prompt. Background rule ids, amounts unknown to the actor and raw clauses
// are never interpolated here.
export function localNote(state,env,floor,knowledge,audience){
  if(!audience?.length)return '';
  let common;
  for(const id of audience){
    const actors=state.actors.filter(a=>a.id===id);
    if(actors.length!==1)return '';
    const hit=localEvidence(state,env,floor,knowledge,actors[0]);
    if(!hit?.personal.length)return '';
    const seen=new Set(hit.personal);
    common=common?common.filter(k=>seen.has(k)):hit.personal;
  }
  if(!common?.length)return '';
  const items=[];
  for(const key of common.slice(-3)){
    const id=key.slice(5),v=knowledge.shared(audience,id);
    if(v?.original)items.push(v.content);
  }
  return items.length?'本人曾经核实的当地记录，仅供回顾。报价不代表付款或疗效，历史价格不能当作现行标准。'+JSON.stringify(items):'';
}

// Test only a definite claim about a general tariff. Personal offers,
// questions, payment and clinical outcomes are not tariff declarations.
export function localConflict(state,env,floor,knowledge,actor,event,fallback){
  if(!actor||typeof event.what!=='string'||!/(?:标准报价|收费标准|标准价格|统一报价)/.test(event.what))return '';
  const place=here(state,actor,env);
  if(!place||event.where&&event.where!==place.name)return '';
  const claim=parse(event.what,place.name);
  if(!claim?.standard)return '';
  if(env.heldPrices?.includes(place.name+claim.topic))return '当前地点的收费标准需要核对';
  const hit=localEvidence(state,env,floor,knowledge,actor,{place,...claim});
  if(hit?.mode==='rule'&&hit.refs.some(k=>hit.values.get(k)!==claim.value))return '当前地点的收费标准需要核对';
  const basis=event.basisFactId||fallback;
  if(basis){
    const bf=state.facts.find(f=>f.id===basis&&f.origin==='ep_delta'&&!f.retracted&&!f.isFalse);
    const bp=bf&&parse(bf.content,place.name);
    if(bp&&!bp.standard&&bp.topic===claim.topic&&(bp.aspect===claim.aspect||(bp.aspect==='paid'&&claim.aspect==='quote')))
      return '单次成交或报价不能证明统一收费';
  }
  if(hit?.mode==='reference'&&hit.refs.includes('fact:'+basis))return '单次报价不能证明统一收费';
  return '';
}
