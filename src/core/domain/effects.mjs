// An action report can propose an outcome, never its own receipt.
// Only recognize a narrow, unconditional, local offer in pre-action history.
import {judgeEffects} from './basis.mjs';
import {proof} from './journey.mjs';
import {validateGroups} from './causes.mjs';
import {serviceClaims} from './limited-service.mjs';

import {claims,compact,plain} from './effect-claims.mjs';
export {claims};
// Recover only a complete self-contained action before a blocked result.
// Do not try to infer speakers, quoted text, missing subjects or conditions.
const independent=/^(?:清点|核对|整理|盘点|检查|打扫|打听|询问|提交)(?:了)?(?:家里|店里|自己|手头|当天|招工)?的?(?:零钱|积蓄|工具|账本|货物|存货|柜台|店面|招聘要求|报名材料|消息|要求)$/u;
function routine(what,name){
  const start=what.split(/[，,。；;！!\n]/u,1)[0].trim();
  const body=start.startsWith(name)?start.slice(name.length).trim():start;
  return start.length<what.length&&independent.test(body)?body:'';
}

const cash=/^(?:领取|领到|收到|拿到|领)(?:了)?(工资|工钱|薪水|资助|补助)([1-9]\d{0,8}(?:\.\d{1,2})?(?:枚)?(?:金币|银币|铜币|元|硬币))(?:\(凭单([A-Za-z0-9_-]{1,24})\))?$/u;
const hire=/^接受(?:了)?([\p{L}\d·-]{1,24})岗位的录用(?:通知)?\(名额([A-Za-z0-9_-]{1,24})\)$/u;
function request(what,name){
  const text=plain(what),subject=compact(name);
  const body=text.startsWith(subject)?text.slice(subject.length):text;
  const ordered=body.replace(/^((?:领取|领到|收到|拿到|领)了?)(\d+(?:\.\d{1,2})?枚?(?:金币|银币|铜币|元|硬币))(工资|工钱|薪水|资助|补助)/u,'$1$3$2');
  const m=cash.exec(ordered);
  if(m)return {kind:/资助|补助/u.test(m[1])?'aid':'pay',value:m[1]+m[2],ref:m[3]||''};
  const h=hire.exec(body);
  if(h)return {kind:'hire',value:h[1],ref:h[2]};
}

// Bind a specific place and recipient. An ad, a general rate, a promise,
// an earlier payment or a matching amount for another person is insufficient.
function receipt(actor,e,claim,ctx){
  const {state,env}=ctx;
  const matches=state.places.filter(p=>p.id===actor.place&&p.name&&!p.virtual);
  if(matches.length!==1)return;
  const place=matches[0];
  if(place.world&&place.world!==env.world||e.where&&e.where!==place.name||
     state.places.some(p=>p!==place&&p.name===place.name))return;
  const shop=compact(place.name),name=compact(actor.name);
  if(!shop||!name||state.actors.some(a=>a!==actor&&compact(a.name)===name))return;
  const {kind,value,ref}=claim;
  const topic=JSON.stringify([env.world,place.id,kind,ref||value]);
  const key=JSON.stringify([topic,kind==='hire'?'':actor.id]);
  const offer=value+(ref?'(凭单'+ref+')':'');
  const expected=kind==='hire'?
    [shop+'已向'+name+'发出'+value+'岗位的录用通知(名额'+ref+'),接受即生效']:
    [shop+'已为'+name+'备好'+offer+',可当场领取',
     shop+'已通知'+name+'可当场领取'+offer,
     name+'可在'+shop+'当场领取'+offer];
  return {key,topic,expected,kind};
}

export function checkEffects(obj,ctx,fallback){
  const {state,knowledge,env,floor,solo}=ctx;
  const parts=[],rows=[],evidence=new Map(),affected=new Set(),keys=new Map();
  const events=[],actorOf=e=>solo||e.who;
  const used=new Set(state.facts.filter(f=>f.origin==='sim'&&f.effectKey&&!f.retracted&&!f.isFalse&&f.floor<=floor).map(f=>f.effectKey));
  for(const e of obj.events){
    const who=actorOf(e);
    if(e.where&&claims(e.where)){affected.add(who);continue}
    if(!claims(e.what.startsWith(who)?e.what.slice(who.length):e.what)){
      events.push(e);continue;
    }
    const actor=state.actors.find(a=>a.name===who);
    const claim=actor&&request(e.what,who);
    const rec=claim&&!ctx.publicOnly&&receipt(actor,e,claim,ctx);
    const need=[e.basisFactId,fallback(who)].filter(x=>x!=null&&x!=='');
    const groups=rec&&!used.has(rec.key)&&validateGroups(e,need,()=>true);
    if(!groups?.length){
      affected.add(who);
      const prefix=routine(e.what,who);
      if(prefix&&!e.dependsOn?.length&&!e.where&&!e.basisFactId&&!e.basisGroups&&!e.basisFactIds&&!fallback(who)){
        events.push({who,what:prefix,isSecret:e.isSecret===true,witnesses:[who],dependsOn:[]});
      }
      continue;
    }
    // Each id has one meaning independent of the proposed event. A separate
    // proposal must not borrow an amount match from a different claim.
    const groupIds=groups.map(group=>group.map(id=>{
      const index=JSON.stringify([actor.id,id,rec.expected]);
      if(!evidence.has(index)){
        const f=proof(state,knowledge,actor,id,env.world,floor);
        const match=f&&f.origin!=='sim'&&rec.expected.includes(plain(f.content));
        evidence.set(index,{actor:actor.id,id:'r'+evidence.size,topic:rec.topic,
          live:!!f,kind:match?rec.kind:'note'});
      }
      return evidence.get(index).id;
    }));
    parts.push({actor:actor.id,topic:rec.topic,kind:rec.kind,groups:groupIds});
    rows.push({e,rec});events.push(e);
  }
  const verdicts=judgeEffects(parts,[...evidence.values()]);
  const reject=new Set();
  rows.forEach(({e,rec},i)=>{
    if(verdicts[i]!=='keep'){reject.add(e);affected.add(actorOf(e));return}
    keys.set(e,rec);
    // A personal result may not add witnesses, independent rumors or a move.
    e.witnesses=[actorOf(e)];e.isSecret=true;delete e.visibleClue;delete e.keywords;
  });
  obj.events=events.filter(e=>!reject.has(e));
  for(const e of obj.events){
    const who=actorOf(e);
    if(affected.has(who)&&!('dependsOn' in e)&&!e.witnesses?.some?.(n=>n!==who)&&
       (keys.has(e)||!e.where&&independent.test(plain(e.what))))e.dependsOn=[];
  }
  return {keys,affected};
}

// A synopsis, pending task, goal or signal cannot certify an external result.
function contains(value){
  if(typeof value==='string')return claims(value)||serviceClaims(value);
  return !!value&&typeof value==='object'&&Object.values(value).some(contains);
}
export function screenExtras(obj,action){
  let limited=false;
  for(const key of Object.keys(obj)){
    if(action&&key==='events')continue;
    const value=obj[key];
    if(Array.isArray(value)){
      obj[key]=value.filter(row=>!contains(row));
      if(obj[key].length!==value.length)limited=true;
    }else if(contains(value)){
      if(key==='summary'||key==='worldDigest')obj[key]='';
      else delete obj[key];
      limited=true;
    }
  }
  if(action)for(const e of obj.events){
    for(const key of ['visibleClue','keywords'])if(contains(e[key])){delete e[key];limited=true}
  }
  return limited;
}
