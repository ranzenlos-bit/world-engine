// World state never grants knowledge. Only recheck new, dated observations
// or confirmed receipts. Everything here is local to one active draft.
import {hasAgreement} from './selection.mjs';
const uncertain=/如果|假如|假设|可能|也许|或许|想象|听说|传闻|据说|猜测|计划|打算|回忆|想起|提到|曾经|当年|路过|并未|未曾|尚未|没有|取消|撤销|解除求助|已解决|已结束|不再|无需|未到|未波及|未受|未收到|即将|明天|[?？]/u;
const contact=/重逢|相遇|见到了|当面交谈|回复|接受委托|联系|追查|期限已到|求助|遇险|危机|受灾|受伤|获准|解除封锁|收到.{0,20}(?:委托|请求|来信|信件|通知|消息|邀请|命令)/u;
const hazard=/战火|战乱|战争|洪水|山火|地震|灾害|瘟疫|风暴|封城|袭击|围困|沦陷|受灾|封锁/u;
const impact=/波及|抵达|蔓延到|蔓延至|席卷|淹没|遭到|遭遇|袭击|爆发|封城|围困|沦陷|受灾|封锁/u;
const need=/需要|急需|招募|寻求|征集|招聘|求助|缺少|招收/u;
const nearby=/附近|邻镇|邻村|邻城|远处|逼近|临近|以外|尚在|威胁|远方|尚无|未能|避免|担心|演习|解除/u;
const time=x=>Number.isSafeInteger(x)&&x>=0;

// Apply the same polarity checks to a fresh offer and to the original
// offer revisited after learning a skill. Don't pair a skill across clauses.
function needsSkill(text,skill){
  if(typeof skill!=='string'||skill.trim().length<2)return false;
  return text.split(/[，,；;。！？!?\n]|但是|而是|但/u).some(part=>{
    const hit=need.exec(part);
    if(!hit||uncertain.test(part)||/(?:不|无须|无需|暂停|停止|谢绝|拒绝|取消|撤销|结束|并非|未|免)(?:再|曾|继续|公开|对外|了|予以|进行|有)?\s*$/u.test(part.slice(0,hit.index)))return false;
    const after=part.slice(hit.index+hit[0].length);
    return after.includes(skill)&&!/不含|除外|已满|暂停|停止|结束|已关闭|已招到|已找到/u.test(after);
  });
}

export function activeFacts(state,world,floor,locked){
  const facts=new Map(),unavailable=new Set();
  for(const f of state.facts){
    if(!f?.id||f.isFalse||f.retracted||f.pendingHistory||f.floor>floor)continue;
    const row=state.clock?.timeline?.rows?.[f.floor];
    const zone=f.world||(typeof row==='number'?'当前世界':row?.world);
    if(zone?zone!==world:locked)continue;
    if(facts.has(f.id))unavailable.add(f.id);
    facts.set(f.id,f);
    if(f.supersedesFactId)unavailable.add(f.supersedesFactId);
  }
  for(const id of unavailable)facts.delete(id);
  return facts;
}

// Resolve only a previously verified personal cue carried through a merge.
// Do not turn arbitrary alias mentions into new triggers or alter old text.
function receiptName(state,actor,line,rebound) {
  if(line.includes(actor.name))return actor.name;
  if(!rebound)return;
  for(const identity of actor.identities||[]){
    const n=identity?.name;
    if(!n||!line.includes(n)||!identity.knownBy?.includes(actor.id))continue;
    if(!state.actors.some(a=>a!==actor&&(a.name===n||a.aliases?.includes(n)||
       a.identities?.some(x=>x?.name===n))))return n;
  }
}

// Build a per-call index of active, personally known learned daily operations
// in a single pass over facts (O(F + G) instead of O(G * F)).
function indexLearnedSkills(facts,knowledge,floor){
  const byActor=new Map();
  for(const f of facts.values()){
    if(f?.origin!=='sim'||f.dailyChange?.kind!=='skill')continue;
    const actorId=f.dailyChange.actorId;
    const op=f.dailyChange.operation;
    if(typeof actorId!=='string'||typeof op!=='string'||op.trim().length<2)continue;
    const v=knowledge.get(actorId,f.id);
    if(!v?.original||!time(v.grant?.knownAtFloor)||v.grant.knownAtFloor>floor)continue;
    let list=byActor.get(actorId);
    if(!list){list=[];byActor.set(actorId,list)}
    list.push(op);
    const trimmed=op.replace(/^(?:给|把|用)/u,'');
    if(trimmed.length>=2&&trimmed!==op)list.push(trimmed);
  }
  return byActor;
}

// Reuse 07-1's surviving facts. The grant index also handles an old fact
// learned today. Conditions do not change merely because more turns elapsed.
export function intersections({state,pool,world,floor,knowledge,locked=false,sinceFloor}){
  const facts=activeFacts(state,world,floor,locked);
  const tasks=new Map((state.living?.tasks||[]).filter(t=>t.world===world).map(t=>[t.id,t]));
  const places=new Map((state.places||[]).map(p=>[p.id,p.name]));
  const people=new Map(pool.map(x=>[x.actor.id,x]));
  const triggers=new Map();
  let learnedByActor=null;
  const capCache=new Map();
  const capsFor=actor=>{
    if(capCache.has(actor.id))return capCache.get(actor.id);
    if(!learnedByActor)learnedByActor=indexLearnedSkills(facts,knowledge,floor);
    const base=Array.isArray(actor.abilities)?actor.abilities:[];
    const learned=learnedByActor.get(actor.id);
    const merged=learned?.length?[...new Set([...base,...learned])]:base;
    capCache.set(actor.id,merged);
    return merged;
  };
  for(const g of state.grants){
    const row=people.get(g.actorId),at=g.knownAtFloor;
    if(!row||!time(at)||at>floor)continue;
    const a=row.actor,t=row.task||tasks.get(a.id);
    const checked=Math.max(t?.last??-1,t?.rest?.floor??-1,t?.checkedAt??-1);
    const last=Math.max(checked,a.lastSimFloor??-1);
    const since=last>=0?last:time(sinceFloor)?sinceFloor:floor-1;
    // A deferred first receipt may precede the global checkpoint. It must
    // still pass every ordinary fact, scope, ownership and knowledge check.
    const held=t?.heldCue;
    const pending=held && checked<0 && (last<0 || held.rebound===true && last<=floor) &&
      typeof held.source==='string' && held.source===g.factId && held.at===at &&
      time(held.floor) && at<=held.floor && held.floor<=floor;
    if((at<=since&&!pending)||at<(triggers.get(a.id)?.at??-1))continue;
    const f=facts.get(g.factId);
    if(!f||!time(f.floor)||f.floor>at||g.historical||a.world&&a.world!==world)continue;
    const v=knowledge.get(a.id,f.id);
    if(!v?.original||v.grant!==g)continue;
    const notify=reason=>triggers.set(a.id,{at,reason,source:f.id});
    if(g.deliveryId&&/已取消|已撤销|已解决|已结束/.test(v.content))continue;
    if(t?.needsFactId===f.id||g.deliveryId){notify('消息已送达');continue}
    const learnedSkill=f.origin==='sim'&&f.dailyChange?.kind==='skill'&&f.dailyChange.actorId===a.id;
    if(f.origin==='sim'&&!learnedSkill||!learnedSkill&&!['ACTOR','WITNESS'].includes(v.kind))continue;
    const local=a.place&&a.place===f.placeId&&places.get(a.place);
    const direct=f.entities?.includes(a.id);
    const caps=capsFor(a);
    for(const line of String(v.content||'').match(/[^。！？!?\n]+[。！？!?]?/gu)||[]){
      if(uncertain.test(line))continue;
      const owner=direct&&receiptName(state,a,line,pending&&held.rebound===true);
      if(!learnedSkill&&owner&&(hasAgreement(owner,[line])||contact.test(line)&&!/不(?:需要|再|曾|愿|想|肯|会|必)|拒绝|否认/u.test(line))){
        notify('本人有新交集');break;
      }
      // A newly learned skill can unlock a previously received, still-open
      // request. Use its explicit id, never search coincidental old stories.
      if(owner&&t?.needsFactId&&/学会|掌握|取得|获得资格/.test(line)){
        const earlier=facts.get(t.needsFactId),seen=earlier&&knowledge.get(a.id,earlier.id);
        if(earlier?.placeId===a.place&&a.place&&seen?.original&&time(seen.grant?.knownAtFloor)&&
           seen.grant.knownAtFloor<at&&earlier.floor<=seen.grant.knownAtFloor&&
           !uncertain.test(seen.content)&&!nearby.test(seen.content)&&
           seen.content.includes(places.get(a.place))&&caps.length&&
           caps.some(s=>typeof s==='string'&&s.length>=2&&(line.includes(s)||f.dailyChange?.operation===s)&&
             needsSkill(seen.content,s))){
          notify('已有需求与新能力相符');break;
        }
      }
      if(learnedSkill||!local||nearby.test(line)||!line.includes(local))continue;
      if(hazard.test(line)&&impact.test(line)){
        notify('所在地受到影响');break;
      }
      if(caps.some(skill=>needsSkill(line,skill))){
        notify('当地需求与能力相符');break;
      }
    }
  }
  return {triggers,facts};
}
