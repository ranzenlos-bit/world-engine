export {createContactIndex} from '../domain/contact-index.mjs';
export {hasAgreement,directErrand} from '../domain/selection.mjs';
import {checkEffects,screenExtras as screenEffectExtras} from '../domain/effects.mjs';
import {checkServiceClaims,serviceNote} from '../domain/limited-service.mjs';
import {checkDailyChanges,dailyNote,screenDailyExtras} from '../domain/daily-changes.mjs';
export {serviceNote,dailyNote};
import {socialNote,socialEvidence} from '../domain/social-evidence.mjs';
export {socialNote};
import {socialGate,screenSocialExtras} from '../domain/social.mjs';
import {checkGrowth,growthNote,validateGrowth} from './growth.mjs';
import {screenGrowthExtras,hasSupernaturalPermission} from '../domain/growth.mjs';
export {growthNote,validateGrowth};
export const screenExtras=(obj,action,opts={})=>{
  const a=screenEffectExtras(obj,action);
  const b=screenDailyExtras(obj,action);
  const social=screenSocialExtras(obj,action);
  const growth=screenGrowthExtras(obj,action,opts);
  return a||b||social||growth;
};
import {localConflict} from '../domain/local-reference.mjs';
export {localNote} from '../domain/local-reference.mjs';
import {validateGroups} from '../domain/causes.mjs';
import {consequenceRisk,unsupportedSummary} from '../domain/relationships.mjs';
export {unsupportedSummary};
export {feedback} from '../domain/feedback.mjs';
export {intersections} from '../domain/intersections.mjs';
export {planRetention} from '../domain/actor-retention.mjs';
export {relationships,relationshipRisk,checkPair,returnContext} from '../domain/relationships.mjs';
import {outcomeText,activeFact,elapsedSince,checkTrip,ownership,proof,requiredMs,withoutNegation} from '../domain/journey.mjs';
import {samePlace,route,refreshMail,queue} from '../domain/channels.mjs';
import {endClaim,observe,interrupt,screen,reference} from './consequences.mjs';
export {refreshMail,ownership,endClaim,observe,interrupt,screen,reference};
export {lostChoices,retract} from './consequences.mjs';

const list=value=>Array.isArray(value)?value:[];
const explicit=x=>Array.isArray(x.dependsOn)&&x.dependsOn.length===0;
const link=(from,to,id)=>JSON.stringify([from,to,id]);
const named=(state,name)=>{
  const hits=state.actors.filter(a=>a.name===name);
  return hits.length===1?hits[0]:null;
};
const attributed=(row,solo)=>solo||row.who||row.from;
export const hint='日常尝试和已得到的结果分开写，每个事件只写一件事。场外人物可因同场日常初识、闲聊，也可错过，无须任务或通知玩家。当面互动在 what 写对方全名，引用双方已知的同时在场依据 basisFactId，错时不算见面。邀请和回应分轮记录，不替对方答应。回应使用 basisGroups 同组列同场和收到的邀请编号，写明原事项。关系变化须有交往经历和对应依据，合伙另需同一事项的双方同意、资源与许可。转述消息只走 spreads 保留渠道和原知情限制。打听、报名不代表录用，录用不代表到账。领取工资或资助、接受录用要引用本人已知且明确可兑现的原始依据 basisFactId，保留原金额、币种和单号。只有可当场领取才写领取了工资或资助及数额，按原文附凭单。接受即生效的录用须保留岗位和名额编号。条件不全只记录尝试或等待，摘要和待办同样遵守。涉及诊治、修理、通行等服务时，分开核对设施、能力、收费、是否负担得起与结果；缺证据保留未知，不要凭需要编造设施、回复、付款或疗效，一次报价不能当作全城标准。调整营业时间须由本人管理的店在明确限期内且有已发生独立依据 basisFactId/basisGroups，勿改成永久或全城规则；学会单项日常操作须有工具机会与本人有效实践或指导，不顺带获职业资质、超凡能力、加薪、秘密或关系。长期成长与心愿须有本人有效依据，区分当下反应、习惯、信念、兴趣与未实现愿望；无新依据可保持不变，愿望不能自行制造机会、许可、路费、名额或奖励，一次轻微拒绝不能改成从此冷漠，爱好不自动转为当前目标。跨地点移动、远行或耗时结果须给出本人已知的出发依据 basisFactId 和真实目的地，时间不明时只准备或等待。传话在 spreads 中填写 channel 和已有通信依据 routeFactId。当面要在同一地点，口信和信件需有明确地址和耗时。发送不等于收到。不要替已有规则裁决竞争、名额或胜负。';
export const displayOnlyText=withoutNegation;

export function macro(obj,env,refusal){
  let limited=false;
  for(const key of ['events','resolved','ripples']){
    if(!Array.isArray(obj[key]))continue;
    obj[key]=obj[key].filter(row=>{
      const body=JSON.stringify(row);
      const resolved=key==='resolved';
      const change=typeof row==='string'?row:resolved?row?.outcome:row?.summary||row?.text;
      const ok=!!row&&!ownership(body,env)&&!refusal(withoutNegation(body))&&!outcomeText(String(change||''));
      if(!ok)limited=true;
      return ok;
    });
  }
  if(limited)delete obj.ripples;
  return limited;
}

// A privately planned visit can stand even if the friend does nothing.
// This narrow form claims no trip, contact, reply or other person's action.
// Explicit dependencies still go through the batch dependency checks.
function visitIntent(item,a,groups,ctx){
  if(!ctx.daily)return;
  const text=item.what.trim();
  const m=/^(?:打算|准备|想要)(?:下次|改天|晚些时候|明天)?(?:去)?(?:找|拜访|探望|看望)([^，。！？、；：\s]{1,40}?)(?:叙旧|聊天|聊聊|喝茶|坐坐)?[。]?$/.exec(text);
  if(!m)return;
  const {state,env,floor,knowledge}=ctx;
  const b=named(state,m[1]);
  if(!b)return; // 普通的“准备找工具”等仍交给原有行动核验。
  if(a===b||b.name===ctx.user||b.alive===false||env.paused?.includes(b.name)||
     b.world&&b.world!==env.world||!groups.length||
     item.where&&!state.places.some(p=>p.id===a.place&&p.name===item.where))return false;
  const link=id=>{
    const f=proof(state,knowledge,a,id,env.world,floor);
    if(!f||f.isSecret||f.observationOnly||f.isPublic===false||!f.content.includes(a.name)||!f.content.includes(b.name)||
       /听说|传闻|据说|如果|可能|没有|并未|未曾|不曾|尚未|不认识|不相识|未能|错过|打算|计划|准备/u.test(f.content)||
       !f.entities?.includes(a.id)||!f.entities.includes(b.id)||
       !/相识|结识|交谈|叙旧|共事|来往|往来|打招呼|老友|朋友|同伴/u.test(f.content))return false;
    return [a,b].every(person=>{
      const v=knowledge.get(person.id,id);
      return v?.original&&['ACTOR','WITNESS'].includes(v.kind)&&!v.grant.historical&&
        Number.isSafeInteger(v.grant.knownAtFloor)&&v.grant.knownAtFloor>=f.floor&&v.grant.knownAtFloor<=floor;
    });
  };
  if(!groups.every(ids=>ids.some(link)))return false;
  item.isSecret=true;
  item.witnesses=[a.name];
  return {kind:'social',peer:b.name,world:env.world,key:JSON.stringify(['visit-intent',env.world,floor,a.id,b.id])};
}

// Final validation uses only the pre-action state. A proposed step cannot
// create its own prerequisites in the same reply, including aggregate text.
export function inspect(obj,ctx,purpose,refusal){
  const {state,env,knowledge,floor,solo}=ctx;
  const denied=new Map(),routes=new Map(),trips=new Map();
  const check=value=>(endClaim(value)?'重大后果需要先验依据':'')||ownership(value,env)||refusal(withoutNegation(value));
  const actor=name=>named(state,name);
  const drop=(who,reason)=>{denied.set(who,reason);return false};
  const sender=x=>attributed(x,solo);
  const fallback=who=>solo?obj.basisFactId:list(obj.decisions).find(x=>x.who===who)?.basisFactId;
  // The untrusted reply may propose references, never supply accepted
  // metadata. Bind validated references to this exact event, not its siblings.
  const verified=new Map();
  const tag=(name,x)=>JSON.stringify([name,String(x.where||'').trim(),String(x.what||'').trim()]);
  const basisFor=e=>verified.get(tag(e.who,e));
  const effects=checkEffects(obj,ctx,fallback);
  const daily=checkDailyChanges(obj,ctx,fallback,effects.keys);
  // Never skip service checks for daily events: a valid hours/skill change must
  // not smuggle an ungrounded payment, medical care, or permit claim.
  const services=checkServiceClaims(obj,ctx,fallback,effects.keys);
  const acceptedKeys=new Set([...effects.keys.keys(),...daily.keys.keys()]);
  const growth=checkGrowth(obj,ctx,fallback,acceptedKeys);
  const surviving=new Set(obj.events||[]);
  for(const ev of [...daily.keys.keys()])if(!surviving.has(ev))daily.keys.delete(ev);
  const social=socialGate(ctx);
  const records=new Map();
  const effectFor=e=>records.get(tag(e.who,e));
  const clean=(x,who)=>!check(who+JSON.stringify(x));
  let limited=screenExtras(obj,true,{allowSupernatural:hasSupernaturalPermission(env)})||growth.partial;
  const heard=new Set();
  const badRows=new Set([...effects.affected,...daily.affected,...services.affected,...(growth.eventAffected||[]),...(solo?[]:growth.affected)]);
  for(const who of badRows)drop(who,'外部结果缺少可核实的依据或已经生效');
  if(badRows.size){
    delete obj.messageTo;delete obj.moveTo;delete obj.profileShift;
    for(const field of ['arcUpdates','newArcs','goals','worldDigest'])delete obj[field];
  }
  const held=()=>[...routes.values()].some(r=>r.ms>0);
  const allow=(item,isMove)=>{
    const who=sender(item),a=actor(who);
    const verdict=(ctx.starts?.blocks(who,item)?'行动开始条件尚未满足':'')||check(who+JSON.stringify(item))||(!isMove&&consequenceRisk(item,{...ctx,elapsed:f=>{
      const ms=requiredMs([f.content],ctx.duration);
      return ms>0&&elapsedSince(state.clock?.timeline,env.world,f.floor,floor)>=ms;
    }}))||
      (item.world&&item.world!==env.world?'跨世界行动':'')||
      (!isMove&&localConflict(state,env,floor,knowledge,a,item,fallback(who)))||
      (!a?'角色未唯一确认':checkTrip(item,a,ctx,fallback(who)));
    const problem=typeof verdict==='string'?verdict:'';
    if(problem){
      badRows.add(who);
      return drop(who,problem);
    }
    if(verdict?.basis){
      if(trips.has(who)&&trips.get(who).basis!==verdict.basis)return drop(who,'同次行程出现不同依据');
      trips.set(who,verdict);
    }
    if(!isMove){
      const key=tag(who,item);
      const required=[item.basisFactId,fallback(who),verdict?.basis].filter(x=>x!=null&&x!=='');
      const groups=validateGroups(item,required,id=>
        (!ctx.daily||ctx.dailyEvidence?.has(id))&&!!proof(state,knowledge,a,id,env.world,floor));
      if(!groups||verified.has(key)&&JSON.stringify(verified.get(key))!==JSON.stringify(groups)){
        return drop(who,'行动依据不完整或存在冲突');
      }
      const result=visitIntent(item,a,groups,ctx)??social(item,a,groups);
      if(!result||result!==true&&(effects.keys.has(item)||daily.keys.has(item))){
        badRows.add(who);
        return drop(who,'交往对象、时机或双方依据不足');
      }
      const normalized=tag(who,item);
      if(result!==true)records.set(normalized,result);
      verified.set(normalized,groups);
      if(effects.keys.has(item))records.set(key,effects.keys.get(item));
      else if(daily.keys.has(item))records.set(key,daily.keys.get(item));
      const prior=list(item.witnesses);
      const witnesses=[...new Set(prior.filter(n=>{
        if(n===who)return true;
        if(item.isSecret)return false;
        const person=actor(n);
        return samePlace(state,a,person,env.world)&&
          (!item.where||state.places.some(p=>p.id===a.place&&p.name===item.where));
      }))];
      if(witnesses.length!==prior.length)limited=true;
      item.witnesses=[who,...witnesses.filter(n=>n!==who)];
    }
    return true;
  };
  // Without a known starting place, a routine alone cannot establish a new location.
  for(const e of obj.events){
    const who=sender(e),a=actor(who);
    if(!a||a.place||!e.where||!state.places.some(p=>p.name===e.where))continue;
    if(obj.moves)obj.moves=obj.moves.filter(m=>m.who!==who||m.to!==e.where);
    if(solo&&obj.moveTo===e.where)obj.moveTo='';
    delete e.where;
  }
  obj.events=obj.events.filter(x=>allow(x,false));
  if(obj.moves)obj.moves=obj.moves.filter(x=>allow(x,true));
  if(solo&&obj.moveTo&&!allow({who:solo,to:obj.moveTo},true))obj.moveTo='';
  for(const [who,trip] of trips){
    if(!obj.events.some(e=>sender(e)===who&&state.places.some(p=>p.id===trip.to&&p.name===e.where)))
      drop(who,'缺少与移动一致的行动记录');
  }
  let timing;
  if(obj.spreads)obj.spreads=obj.spreads.filter(sp=>{
    const from=solo||sp.from, a=actor(from),b=actor(sp.to);
    const key=link(from,sp.to,sp.factId);
    if(!ctx.names.includes(from)||!clean(sp,from)||heard.has(key))return drop(from,'传递记录有冲突');
    heard.add(key);
    const channel=route(sp,a,b,ctx),v=a&&knowledge.get(a.id,sp.factId);
    if(!v||!channel||(!channel.channel&&(timing??=socialEvidence(ctx)).conflict(a,b))||!state.facts.some(f=>f.id===sp.factId&&!f.retracted&&
       (!f.world||f.world===env.world)&&(!Number.isFinite(f.floor)||f.floor<=floor))||
       v.grant?.knownAtFloor>floor||channel.ms>0&&!Number.isSafeInteger(v.grant?.knownAtFloor))
      return drop(from,'传递渠道或发信依据不足');
    routes.set(key,channel);
    return true;
  });
  for(const d of list(obj.decisions)){
    if(!clean(d,d.who)||unsupportedSummary(d))drop(d.who,'待办涉及原规则或保护范围');
  }
  // A single proposal may contain both an unrelated routine and a reserved
  // event for the same person. Keep only explicitly independent actions.
  for(const name of badRows){
    if(obj.events.some(x=>sender(x)===name&&explicit(x)&&x.witnesses.every(n=>n===name))){
      denied.delete(name);limited=true;
    }
  }
  if(solo&&denied.size)throw Error('当前个人行动的条件不足');
  const affected=new Set([...badRows,...denied.keys()]);
  for(const k of ['events','moves','spreads','decisions','relations','signals','profileShifts','actorGoals']){
    if(!Array.isArray(obj[k]))continue;
    obj[k]=obj[k].filter(x=>{
      const who=k==='signals'?x.source:sender(x);
      if(denied.has(who))return false;
      if(badRows.has(who)&&!(k==='events'&&explicit(x)&&x.witnesses.every(n=>n===who)))return false;
      if([...affected].some(n=>n&&n!==who&&JSON.stringify(x).includes(n)))return drop(who,'所依赖的行动未成立');
      return true;
    });
  }
  if(solo&&obj.messageTo)obj.messageTo=obj.messageTo.filter(x=>{
    const path=route(x,actor(solo),actor(x.to),ctx);
    const ok=path?.ms===0&&clean(x,solo)&&typeof x.content==='string'&&
      knowledge.redact(x.content,[actor(solo).id,actor(x.to).id])===x.content;
    if(!ok)limited=true;
    return ok;
  });
  if(obj.signals)obj.signals=obj.signals.filter(x=>{
    delete x.delayMs;
    if(x.request!==undefined&&(typeof x.request!=='string'||!x.request.trim()||x.request.length>64||
       !proof(state,knowledge,actor(x.source),x.basisFactId,env.world,floor)))return false;
    if(unsupportedSummary(x)||!clean(x,x.source)||typeof x.text!=='string'||knowledge.redact(x.text,[])!==x.text)return false;
    if(['当面','公告','环境'].includes(x.channel)&&
      !state.places.some(p=>p.id===actor(x.source)?.place&&p.name===x.where))return false;
    if(['手机','传讯魔法','星际通讯'].includes(x.channel)){
      const f=proof(state,knowledge,actor(x.source),x.routeFactId,env.world,floor);
      if(!f||!f.content.includes(x.channel)||!f.content.includes(x.source)||!f.content.includes(ctx.user)||
        !/接通|已读|实时/.test(f.content))return false;
    }
    if(['口信','传闻','信件'].includes(x.channel)||x.delay||x.delayMinutes){
      const fact=proof(state,knowledge,actor(x.source),x.routeFactId,env.world,floor);
      const line=fact?.content.split(/[。！？\n]/u).find(t=>t.includes(x.source)&&t.includes(x.where)&&
        t.includes(x.channel)&&!/拒绝|不通|未寄|无法|如果|停运|中断/u.test(t));
      if(!line||!x.where||fact.origin==='sim')return false;
      const ms=requiredMs([line],ctx.duration);
      if(!ms)return false;
      x.delayMs=ms;
    }
    return true;
  });
  const partial=limited||!!denied.size;
  const delayed=held()||list(obj.signals).some(x=>x.delayMs>0);
  if(delayed)for(const k of ['summary','publicRipple','publicRipples','rippleHint','approachCue'])delete obj[k];
  if(partial||unsupportedSummary([obj.summary,obj.publicRipple,obj.publicRipples,obj.rippleHint,obj.approachCue])||check(String(obj.summary||'')+String(obj.publicRipple||''))){
    for(const key of ['summary','publicRipple','publicRipples','approachCue','rippleHint','actorGoals','goal','profileShift','signals','relations'])delete obj[key];
  }
  return {partial,denied,trips,delayed,basisFor,effectFor,growthFor:who=>growth.growthMap.get(who)||null,goalGroupsFor:who=>growth.goalGroupsMap?.get(who)||null,slotClaims:growth.slotClaims,delivery:sp=>routes.get(link(sp.from,sp.to,sp.factId)),queue};
}

export function contacts(rows,ctx){
  let evidence;
  return list(rows).filter(x=>{
    const from=named(ctx.state,x?.from),to=named(ctx.state,x?.to);
    const path=route({...x,channel:x?.channel==='message'?x.via:x?.channel},from,to,ctx);
    return path?.ms===0 && (x.channel==='in_person'?(evidence??=socialEvidence(ctx)).canTalk(x.from,x.to):x.channel==='message'&&!!x.via&&path.channel===x.via)&&
      (!x.topic||typeof x.topic==='string'&&ctx.knowledge.redact(x.topic,[from.id,to.id])===x.topic);
  });
}

export function signalReady(state,row,floor){
  if(row.floor>floor||!Number.isSafeInteger(row.floor))return false;
  if(row.routeFactId&&!activeFact(state,row.routeFactId,row.world,floor))return false;
  if(!row.delayMs)return !row.delay;
  if(!row.routeFactId||!Number.isSafeInteger(row.delayMs)||row.delayMs<1)return false;
  return elapsedSince(state.clock?.timeline,row.world,row.floor,floor)>=row.delayMs;
}
export function shown(text,value){
  const normalize=t=>String(t).replace(/[\s，、,。！？.!?]/gu,'');
  const sentence=normalize(value);
  return sentence.length>=3&&String(text).split(/(?<=[。！？!?\n])/u).some(t=>!/[？?]/u.test(t)&&normalize(t).includes(sentence)&&
    !/如果|假如|似乎|梦见|没有|并未|未曾|否认|传言|听说|[「」“”]/u.test(t));
}

export function separate(actor,task,recent,knowledge,env,parallel){
  const next=task?.next||actor.goal;
  if(!next||parallel.includes(next)||ownership(next,env))return false;
  return recent.some(f=>!f.isSecret&&!f.retracted&&f.content?.includes(actor.name)&&
    f.content.includes(next)&&(!f.world||f.world===env.world)&&knowledge.get(actor.id,f.id)?.original);
}
