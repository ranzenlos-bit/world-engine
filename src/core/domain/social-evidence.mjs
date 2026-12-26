// Derive decisions only from independently visible, pre-action material.
// Nothing in the reply, including witnesses, can certify its own encounter.
import {samePlace} from './channels.mjs';
import {activeFacts} from './intersections.mjs';
import {proof} from './journey.mjs';
import {supports} from './causes.mjs';

const uncertain=/假如|如果|打算|计划|听说|据说|传闻|误以为|可能|也许|尚未|明日|明天|曾经|尚待|未确认|未同意|不同意|不允许|未获|未能|并非|从未|不再|传言|昨日|昨天|上次|下次|错过|错开|错时|先后|相继|轮流|分别|不在|未到|没在|没能|并未|没有|未曾|拒绝|谢绝|婉拒|取消|撤销|未送达|[?？]/u;
const common=/同时|同一时间|一起|一同|共同|同桌|同在|都在|此刻|正好遇见|正好碰见|碰面|面对面|当面/u;
const direct=new Set(['ACTOR','WITNESS']);
const compact=s=>s.replace(/[\s。！？!?.]+$/u,'').trim();
const textRows=f=>String(f.content||'').split(/[。；;！!\n]+/u).map(compact).filter(t=>t&&!uncertain.test(t));
const byName=(state,name)=>{
 const actors=state.actors.filter(a=>a.name===name||a.aliases?.includes(name));
 if(actors.length!==1||actors[0].name!==name)return;
 const a=actors[0];
 if(a.id&&a.alive!==false&&state.actors.filter(b=>b.id===a.id).length===1)return a;
};
const has=(t,a)=>{
 const i=t.indexOf(a.name);
 if(i<0)return false;
 const left=t.slice(0,i),right=t.slice(i+a.name.length);
 return (!left||/[、，,的和与向同跟由让及在是]$|邀请$|遇见$|见到$/u.test(left))&&
  (!right||/^(?:之前|傍晚|晚上|上午|中午|下午|清晨|深夜)/u.test(right)||/^[、，,的和与同在于向跟及为正先已也一共今邀接当关相曾两双前做决有见碰到打彼上经朝来往互]/u.test(right));
};
const words=s=>s.replace(/^(?:了|一起|共同|去|一同)+/u,'').replace(/(?:的)?(?:邀请|邀约)$/u,'').trim();
const near=/亲近|亲密|走近|亲厚|熟络|熟悉/u;
const far=/疏远|冷淡|生疏|疏离/u;
const denied=/禁止|不得|严禁|不允许|不能|不许|仅由正文|只能由正文/u;
const pairRules=(env,a,b)=>String(env.fullRules||env.rules||'').split(/[。；\n]/u).filter(t=>
 (t.includes(a.name)&&t.includes(b.name)||/所有人|任何人|全城|所有商户|全镇/u.test(t)));
function permitted(kind,env,a,b){
 const rule=kind==='partner'?/合伙|合作|联营/u:kind==='bond'?/关系|友谊|结交/u : /交谈|接触|见面|交往|碰面|会面|结交|邀约|邀请/u;
 return !pairRules(env,a,b).some(t=>denied.test(t)&&rule.test(t));
}
function bothSaw(f,a,b,ctx){
 if(!f||f.isSecret||f.pendingHistory||f.requiresAbilities?.length||!Number.isSafeInteger(f.floor)||f.floor<0)return false;
 return [a,b].every(person=>{
  const v=ctx.knowledge.get(person.id,f.id),when=v?.grant?.knownAtFloor;
  return v?.original&&direct.has(v.kind)&&Number.isSafeInteger(when)&&when>=f.floor&&when<=ctx.floor;
 });
}
function answeredOffers(live){
 const consumed=new Set();
 for(const f of live.values()){
  if(!/接受|婉拒|谢绝|回绝|拒绝|取消|撤回/u.test(f.content))continue;
  for(const id of supports(f).flat())if(live.get(id)?.content?.includes('邀请'))consumed.add(id);
 }
 return consumed;
}
function current(f,place,ctx){
 const day=ctx.state.clock?.day;
 return f.placeId===place.id&&((f.floor===ctx.floor&&f.day==null)||
  (Number.isSafeInteger(day)&&f.day===day));
}
const splitTimes=line=>new Set(line.match(/清晨|上午|中午|下午|傍晚|晚上|深夜|\d{1,2}[:：]\d\d/gu)||[]).size>1;
function presentAt(f,place,a,b,ctx){
 if(!current(f,place,ctx)||f.origin==='sim')return false;
 return textRows(f).some(line=>has(line,a)&&has(line,b)&&common.test(line)&&line.includes(place.name)&&
   !/离开|不同时|一早|才到|先到|独自|迟到|曾在|已经走|未见|没见|未碰面/u.test(line)&&
   !splitTimes(line));
}
// A known conflict also invalidates an otherwise ordinary in-person spread.
// No timing evidence leaves the legacy channel rules in place.
function separates(f,place,a,b,ctx){
 if(!current(f,place,ctx)||f.origin==='sim'||!bothSaw(f,a,b,ctx))return false;
 return String(f.content||'').split(/[。；;！!\n]+/u).some(line=>
   has(line,a)&&has(line,b)&&!/打算|据说|传闻|计划|假如|明天|昨天|听说|[?？]/u.test(line)&&
   (/错过|错开|错时|告别|分开离开|未碰面|没见到|各自回/u.test(line)||
     line.includes(place.name)&&(splitTimes(line)||/先后|不同时|才到/u.test(line))));
}
function laterSeparation(live,f,a,b,ctx){
 const place=ctx.state.places.find(p=>p.id===f.placeId);
 for(const other of live.values()){
  if(other.floor<f.floor||other.placeId!==f.placeId)continue;
  if(separates(other,place,a,b,ctx))return true;
  if(other.floor===f.floor||!bothSaw(other,a,b,ctx))continue;
  if(has(other.content,a)&&has(other.content,b)&&/告别|分开|离开|未碰面|没见到|错过|各自回/u.test(other.content))return true;
 }
 return false;
}
function offerTopic(t,from,to,place){
 const lead=t.indexOf(from.name),pos=t.indexOf('邀请'+to.name);
 const prefix=t.slice(lead+from.name.length,pos);
 if(lead<0||pos<=lead||!/^[:： ]*(?:当面|正式|主动|亲自)?$/u.test(prefix.replace('在'+place.name,''))||/转述|代为|代表|未|不曾|没|想要|准备|本想|取消|尚未/u.test(t))return '';
 return words(t.slice(pos+2+to.name.length));
}
function subject(what,b){
 const i=what.indexOf(b.name);
 if(i<0)return '';
 return words(what.slice(i+b.name.length).replace(/^(?:发来的|提出的|的)/u,''));
}
function pairFor(ctx,who,peer){
 const {state,env,user}=ctx;
 if(!who||!peer||who===peer||[who,peer].some(n=>n===user||ctx.indirect?.includes(n)))return;
 const a=byName(state,who),b=byName(state,peer);
 if(!a||!b||!samePlace(state,a,b,env.world))return;
 const place=state.places.find(p=>p.id===a.place);
 if(!place?.name||state.places.filter(p=>p.name===place.name||p.id===place.id).length!==1)return;
 return {a,b,place};
}
function knownPair(f,a,b,place,ctx){
 return bothSaw(f,a,b,ctx)&&f.placeId===place.id&&[a,b].every(person=>proof(ctx.state,ctx.knowledge,person,f.id,ctx.env.world,ctx.floor));
}

export function socialEvidence(ctx){
 const {state,env,floor}=ctx;
 const live=activeFacts(state,env.world,floor,env.locked);
 const consumed=answeredOffers(live);

 function evaluate(kind,who,peer,what,ids){
  const pair=pairFor(ctx,who,peer);
  if(!pair||!ids?.length||ctx.publicOnly||ctx.isolated)return;
  const {a,b,place}=pair;
  const facts=ids.map(id=>live.get(id));
  if(!facts.every(f=>knownPair(f,a,b,place,ctx)))return;
  const lines=facts.flatMap(textRows).filter(t=>has(t,a)&&has(t,b));
  const present=facts.some(f=>presentAt(f,place,a,b,ctx)&&!laterSeparation(live,f,a,b,ctx));
  const eventId=[env.world,place.id,a.id,b.id];
  const ev={pair:true,permitted:permitted(kind,env,a,b),present};
  let token;
  if(kind==='accept'||kind==='decline'){
   const topic=subject(what,b);
   const offers=facts.filter(f=>textRows(f).some(t=>topic.length>1&&has(t,b)&&offerTopic(t,b,a,place)===topic));
   ev.received=offers.length===1&&!consumed.has(offers[0].id);
   if(ev.received)token='reply:'+offers[0].id;
  }else if(kind==='bond'){
   ev.history=lines.some(t=>/交谈|聊天|闲聊|相识|结识|共事|往来|互助|相互帮助/u.test(t));
   const dir=near.test(what)?near:far.test(what)?far:null;
   ev.change=!!dir&&!(near.test(what)&&far.test(what))&&lines.some(t=>dir.test(t)&&/相互|互相|双方|彼此|两人|关系/u.test(t));
  }else if(kind==='partner'){
   const project=what.split(/合伙经营|合作经营|共同经营|合开|合伙开|联手经营/u).at(-1).replace(/[。！]+$/u,'');
   const projectRows=lines.filter(t=>project.length>1&&t.includes(project)&&!/未到位|未获批|缺少|无着|不足|未齐|尚欠|无权/u.test(t));
   ev.mutual=projectRows.some(t=>/双方同意|双方商定|一致同意|共同决定|两人同意/u.test(t));
   ev.resources=projectRows.some(t=>/资金到位|资金已到位|资金充足|资源齐备|备齐资金|本钱充足/u.test(t)&&!/不足|无着|缺少|没钱|未到位/u.test(t));
   ev.terms=projectRows.some(t=>/条件齐备|手续齐全|许可已获批|获准经营|获准开业/u.test(t)&&!/未获|不准|禁止/u.test(t));
  }
  const key=JSON.stringify(['social',...eventId,token||kind,token?'':compact(what),token?[]:[...ids].sort()]);
  return {ev,token,key,place};
 }
 function canTalk(who,peer){
  const pair=pairFor(ctx,who,peer);
  if(!pair||ctx.isolated||ctx.publicOnly)return false;
  const {a,b,place}=pair;
  if(!permitted('meet',env,a,b))return false;
  for(const f of live.values()){
   if(presentAt(f,place,a,b,ctx)&&knownPair(f,a,b,place,ctx)&&!laterSeparation(live,f,a,b,ctx))return true;
  }
  return false;
 }
 function conflict(a,b){
  const place=state.places.find(p=>p.id===a.place);
  if(!place||!permitted('meet',env,a,b))return true;
  let lastSeen=-1,lastApart=-1;
  for(const f of live.values()){
   if(separates(f,place,a,b,ctx))lastApart=Math.max(lastApart,f.floor);
   if(presentAt(f,place,a,b,ctx)&&knownPair(f,a,b,place,ctx))lastSeen=Math.max(lastSeen,f.floor);
  }
  return lastApart>=0&&lastApart>=lastSeen;
 }
 return {evaluate,live,canTalk,conflict};
}

// A joint opportunity does not give either actor knowledge of the other's
// private notes. Only already-shared IDs enter the existing request.
export function socialNote(state,env,floor,knowledge,audience,ctx){
 if(!audience?.length||ctx.publicOnly||ctx.isolated||!ctx.names?.length)return '';
 const candidates=state.actors.filter(a=>ctx.names.includes(a.name)&&a.name!==ctx.user);
 if(candidates.length<2)return '';
 const active=activeFacts(state,env.world,floor,env.locked);
 const rows=[];
 const shared={state,env,floor,knowledge};
 const answered=answeredOffers(active);
 for(let i=state.facts.length-1;i>=0;i--){
  const f=state.facts[i];
  if(!f||active.get(f.id)!==f)continue;
  if(!f.placeId||f.isSecret||!common.test(f.content)&&!f.content?.includes('邀请'))continue;
  if(!knowledge.shared(audience,f.id)?.original)continue;
  const at=candidates.filter(a=>a.place===f.placeId&&String(f.content||'').includes(a.name));
  if(at.length!==2||!at.some(a=>audience.includes(a.id)))continue;
  const [a,b]=at;
  const pair=pairFor({state,env,user:ctx.user,indirect:ctx.indirect},a.name,b.name);
  if(!pair||!permitted('meet',env,a,b)||!knownPair(f,a,b,pair.place,shared))continue;
  const together=presentAt(f,pair.place,a,b,shared)&&!laterSeparation(active,f,a,b,shared);
  const offered=!answered.has(f.id)&&textRows(f).map(t=>offerTopic(t,a,b,pair.place)||offerTopic(t,b,a,pair.place)).find(Boolean);
  if(!together&&!offered)continue;
  const row=[f.id,a.name,b.name,together?'同场机会':'邀请记录'];
  if(offered)row.push(knowledge.redact(offered,audience).slice(0,48));
  rows.push(row);
  if(rows.length===3)break;
 }
 return rows.length?'已知交集（仅作参考，不保证相识或同意）'+JSON.stringify(rows):'';
}
