import {stamp} from './edition.mjs';
import {activeFact,elapsedSince} from './journey.mjs';

// Only local, selected evidence is authoritative. A suggested risk, an
// unshown signal, a model flag or a backfill record never counts as notice.
const name=v=>typeof v==='string'?v.trim():'';
const names=s=>name(s).split(/[、,，\n]/u).map(name).filter(Boolean);
const words=t=>name(t).normalize('NFKC').replace(/[\s，,。！？.!?、；;：:]/gu,'');
const has=(s,t)=>!!words(t)&&words(s).includes(words(t));
const doubtful=/假如|如果|可能|传闻|听说|据说|似乎|谣言|推测|或许|梦见|想象|原本以为|好像|并非|绝非|不曾|并没有|不一定|是否|还不能确认|[？?]/u;
const killed=/死亡|死去|身死|丧生|殒命|丧命|遇难|去世|离世|身亡|毙命|病故|病逝|牺牲|战死|阵亡|丧命|殉职|永远离开了人世|断气|咽气|没能活下来|再也没有醒来|失去.{0,2}生命|失去.{0,2}性命|死于|死了|杀死|击毙|处死|处决|淹死|烧死|寿终|老死|生命结束|与世长辞|寿命耗尽|永久移除|不治身亡/u;
const destroyed=/永久.{0,12}(?:停业|封闭|关闭|关停|剥夺|吊销|失去|倒闭|摧毁|消失|丧失|拆除|作废|收回|取消|无法|不能)|夷为平地|烧成灰烬|化为灰烬|彻底.{0,6}(?:毁|消失|关闭|没收)|毁于一旦|摧毁|被毁|烧毁|毁灭|永不.{0,8}(?:开放|复业|恢复)|吊销.{0,8}(?:执照|资格)|(?:执照|资格).{0,5}(?:吊销|注销|永久作废)/u;
const miracle=/获得永生|不再衰老|变得长生不老|长生不死|获得长生|自动延寿|无限续命|寿命延长|成功延寿|永久续命|死而复生|复活成功/u;
export function endClaim(text){
  const value=String(text??'').normalize('NFKC').replace(/[\s\u200B-\u200D]/gu,'')
    .replace(/(?:没有|并未|尚未|避免了|防止|阻止了|险些|差点|免于|未曾)(?:死亡|去世|遇难|死去|死于|丧生|被毁|身亡|永久停业)/gu,'');
  if(miracle.test(value))return 'miracle';
  if(killed.test(value))return 'death';
  if(destroyed.test(value))return 'loss';
  return '';
}
function subjectOf(state,raw){
  const n=name(raw);
  if(!n||n.length>40)return;
  const match=[...state.actors,...state.places].filter(x=>x.name===n||x.aliases?.includes(n));
  if(match.length!==1)return;
  return match[0];
}
const protectedTarget=(p,entity)=>names(p.preserve).some(x=>[entity.name,...(entity.aliases||[])].some(n=>words(x)===words(n)));
const scope=(s,world)=>!s.world||s.world===world;
function source(state,id,world,floor){
  const f=activeFact(state,id,world,floor);
  return f?.origin==='ep_delta'&&f.storyConfirmed===true&&!f.isSecret&&!f.backfill&&
    !f.requiresAbilities?.length&&!doubtful.test(f.content)?f:null;
}
const both=(s,a,b)=>has(s,a)&&has(s,b);

export function registerRisk(raw,ctx,state,floor,parse){
  if(!raw||typeof raw!=='object')return;
  const who=subjectOf(state,raw.subject),{world}=ctx.env;
  if(!who||!scope(who,world)||who.alive===false||who.name===ctx.user||who.aliases?.includes(ctx.user))return;
  const danger=name(raw.danger),action=name(raw.action);
  if(!/^[\p{L}\p{N}·]{2,20}$/u.test(danger)||action.length>32||endClaim(danger+action))return;
  const cause=source(state,raw.causeFactId,world,floor);
  const threat=source(state,raw.riskFactId,world,floor);
  if(!cause||!threat||cause.floor>=threat.floor||!has(cause.content,danger)||
      !both(threat.content,who.name,danger)||!threat.entities?.includes(who.id))return;
  const span=name(raw.window??raw.span),travel=name(raw.travel);
  const wait=parse(span),cost=parse(travel);
  const timed=wait>0&&(has(threat.content,span+'内')||has(threat.content,'还剩'+span)||has(threat.content,'还有'+span));
  const opportunity=action.length>=2&&/救|防护|保护|加固|阻止|转移|逃离|撤离|灭火|关闸|修复|制止|阻断|支援|送医|拦截|解除|排险|避险|抢修|支撑|疏导|治疗|抢险|抗击|扑灭|隔火|避免/u.test(action)&&timed&&cost>0&&cost<wait&&has(threat.content,action)&&
    (has(threat.content,'需要'+travel)||has(threat.content,'耗时'+travel));
  return {subject:who.name,target:who.id,world,danger,causeFactId:cause.id,riskFactId:threat.id,
    start:threat.floor,created:floor,...(timed?{span,wait}:{}),...(opportunity?{action,travel,cost}:{})};
}

function clockWorld(state,i){
  const row=state.clock?.timeline?.rows?.[i];
  return typeof row==='number'?'当前世界':row?.world;
}
function elapsed(state,w,a,b,need,strict=false){
  const t=elapsedSince(state.clock?.timeline,w,a,b);
  return t!==null&&need>0&&(strict?t>need:t>=need);
}
const chronology=(i,ms,strict=false)=>({from:i,ms,strict});
const gotHelp=/获救|脱险|安全撤离|救援抵达|已经赶到|正在施救|有能力自救|可以自救|有望获救|已经救出|有援军|救援在途|援军在途|仍可施救|能及时赶到|仍能介入|还有救|已被救|取消危险|危险解除|水位回落|平安归来/u;
const wakes=/醒来|苏醒|醒了|结束沉睡|恢复行动|恢复意识/u;
const attempt=/已经动身|出发救援|正在救援|开始加固|尝试施救|救援队出发|援助已经出发/u;
const noChoice=/没有|假如|如果|也许|并非|不能|无法|并不|来不及|错过|听说|尚未|计划|不确定|未能|还没|可能|疑似|传闻|据说|预言|不必|不需要|不会/u;
const scorable=t=>typeof t==='string'&&!/[?？“”「」『』"<>]/u.test(t)&&!noChoice.test(t);

export function lostChoices(state,chat){
  const bad=new Set();
  const check=r=>{
    if(!Number.isSafeInteger(r?.refused))return;
    const m=chat[r.refused];
    if(!m?.is_user||m.is_system||m.extra?.is_hidden||typeof m.mes!=='string'||r.decisionKey!==stamp(m.mes))bad.add(r.refused);
  };
  for(const a of state?.actors||[])check(a.offstageEnd);
  for(const slice of [state?.macroWorld,...(state?.macroWorld?.history||[])]){
    for(const ev of slice?.events||[])check(ev.risk);
    for(const note of slice?.chronicle||[])check(note.ruling);
  }
  return bad;
}

export function observe(state,i,digest,previous,user){
  const w=clockWorld(state,i);
  if(!w||!digest)return;
  const lines=digest.split(/[。！？\n]/u).filter(s=>s&&!doubtful.test(s)&&!/[「」“”<>]/u.test(s));
  for(const fact of state.facts){
    if(fact.floor===i&&fact.origin==='ep_delta'&&!fact.isFalse&&!fact.isSecret&&!fact.pendingHistory&&
        words(fact.content).length>=4&&lines.some(part=>words(part)===words(fact.content)))fact.storyConfirmed=true;
  }
  for(const ev of state.macroWorld?.events||[]){
    const r=ev.risk;
    if(!r||r.world!==w||r.created>=i)continue;
    if(both(digest,r.subject,r.danger)&&(gotHelp.test(digest)||attempt.test(digest)))r.acted=i;
    if(!r.action)continue;
    if(r.seen<i-1&&typeof previous==='string'){
      const msg=words(previous);
      const direct=scorable(previous)&&['我拒绝','我放弃','我决定不去','我明确放弃','我不去'].some(x=>msg===x+words(r.action));
      const peers=state.macroWorld.events.filter(x=>x.risk?.action===r.action&&x.risk?.seen<i-1);
      if(direct&&peers.length===1){r.refused=i-1;r.decisionKey=stamp(previous)}
      else if(has(previous,r.action)||both(previous,r.subject,r.danger)||
        (has(previous,r.subject)||has(previous,r.danger))&&/救|帮|找|赶|联络|通知|阻止|援|医治|带走|尝试|回来|撤离/u.test(msg))r.acted=i-1;
    }
    if(Number.isSafeInteger(r.seen)&&r.fault==null)continue;
    // A real opportunity must be in one visible passage. Mere co-occurrence
    // with an alert, a quotation or a prompt option is insufficient.
    const read=digest.split(/[\n。！？]/u).some(part=>scorable(part)&&
      [r.subject,r.danger,r.action,r.span,r.travel].every(x=>has(part,x))&&
      (has(part,'你可以'+r.action)||has(part,'你能'+r.action)||user&&has(part,user+'可以'+r.action))&&
      (has(part,'还剩'+r.span)||has(part,'还有'+r.span)||has(part,r.span+'内'))&&
      (has(part,'需要'+r.travel)||has(part,'耗时'+r.travel)));
    const since=elapsedSince(state.clock?.timeline,r.world,r.start,i);
    if(read&&since!=null&&since+r.cost<r.wait){
      r.seen=i;
      delete r.fault;delete r.refused;delete r.decisionKey;
    }
  }
}

function lifetime(r,env,cause,threat){
  const lines=(env.permissions||'').split(/[。！？\n；]/u);
  if(lines.some(s=>s.includes(r.subject)&&/免死|不得|禁止|不允许|不会衰老|不死|长生|寿命不明/.test(s)))return;
  const caps=new Set(lines.filter(s=>s.includes(r.subject)&&/允许自然终老/.test(s)).map(
     s=>Number(/寿命上限(?:为|是)?(\d{1,4})岁/.exec(s)?.[1])));
  const years=new Set(lines.filter(s=>/每年\d+天/.test(s)).map(s=>Number(/每年(\d+)天/.exec(s)?.[1])));
  const cap=[...caps][0],days=[...years][0];
  if(caps.size!==1||years.size!==1||!(days>0)||!(cap>0))return;
  if(/禁止|不能|不得|没有|不允许/u.test(cause.content))return;
  const age=Number(/(?:已满|年满|实岁)(\d{1,4})岁/.exec(cause.content)?.[1]);
  if(!(age>0&&age<cap)||!cause.content.includes(r.subject)||!threat.content.includes('年老'))return;
  const ms=(cap-age)*days*86400000;
  if(Number.isSafeInteger(ms))return chronology(cause.floor,ms);
}

export function decide(ev,row,ctx,state,floor){
  const r=ev.risk,{p,env,user}=ctx;
  if(!r||r.world!==env.world||!scope(ev,r.world)||ev.status!=='active'||!Number.isSafeInteger(r.created)||
      r.created>=floor||r.fault!=null||r.acted!=null||env.hard||env.reserveLoss||env.reserveBattle&&/战斗|战死|击杀|战败|伤害/.test(r.danger)||p.parallel==='native')return;
  const person=subjectOf(state,r.subject);
  if(!person||ctx.acted?.includes(person.name)||person.lastSimFloor===floor||person.id!==r.target||!scope(person,r.world)||person.alive===false||
      person.name===user||person.aliases?.includes(user)||protectedTarget(p,person))return;
  const kind=endClaim(row.outcome);
  const said=words(row.outcome);
  if(!said.startsWith(words(r.subject))||gotHelp.test(said)||noChoice.test(said)||
     /[，；;？！!?,\n]|[。].+|而|但|同时|并且|却|他人|其余/u.test(row.outcome)||
     [...state.actors,...state.places].some(x=>x!==person&&x.name&&has(said,x.name)&&!has(r.danger,x.name)))return;
  const actor=state.actors.includes(person);
  if(!(actor&&kind==='death'&&p.allowDeath!==false||!actor&&kind==='loss')||
     !both(row.outcome,r.subject,r.danger)||doubtful.test(row.outcome))return;
  const prior=id=>source(state,id,r.world,floor-1);
  const first=prior(r.causeFactId),danger=prior(r.riskFactId);
  if(!first||!danger||first.floor>=danger.floor||danger.floor!==r.start||
       !both(danger.content,r.subject,r.danger)||!danger.entities?.includes(r.target))return;
  if(r.action){
    const at=elapsedSince(state.clock?.timeline,r.world,r.start,r.seen);
    if(r.seen!=null&&(at==null||at+r.cost>=r.wait))return;
  }
  const linked=state.facts.filter(f=>!f.retracted&&!f.isFalse&&scope(f,r.world)&&f.floor>=r.start&&f.floor<=floor&&
      (f.entities?.includes(r.target)||has(f.content,r.subject)||has(f.content,r.danger)));
  if(linked.some(f=>gotHelp.test(f.content)||attempt.test(f.content)||endClaim(f.content)))return;
  const basis=[first,danger];
  const claim=row.consequence,lines=(env.permissions||'').split(/[。！？\n；]/u).filter(s=>s.includes(r.danger));
  if(lines.some(s=>/禁止|不允许|不得|免死|不能|仅由|由原卡|由正文|战斗协议/.test(s)))return;
  let route,timer;
  if(claim==='age'&&actor){
    timer=lifetime(r,env,first,danger);
    if(!timer||linked.some(f=>/延寿|长生|寿命改变|寿命上限提高|衰老暂停/u.test(f.content)))return;
    route='age';
  }else{
    const permission = actor ? /允许.{0,20}造成死亡/u : /允许.{0,20}摧毁/u;
    if(!lines.some(s=>permission.test(s)&&s.includes(r.danger)&&!doubtful.test(s)&&
      s.indexOf(r.danger)>=s.indexOf('允许')&&s.indexOf(r.danger)<s.indexOf(actor?'造成死亡':'摧毁')))return;
    if(claim==='absent'&&actor){
      if(r.seen!=null)return;
      const asleep=prior(row.unableFactId),self=prior(row.selfFactId),aid=prior(row.aidFactId);
      if(!asleep||!self||!aid||asleep.floor>r.start||self.floor<=r.start||aid.floor<=r.start||
         new Set([...basis,asleep,self,aid]).size!==5)return;
      if(!(has(asleep.content,'玩家')||has(asleep.content,user))||
         !/沉睡|昏迷|休眠/u.test(asleep.content)||!/无法介入|无法行动/u.test(asleep.content))return;
      if(!both(self.content,r.subject,r.danger)||!/无法自救|自救失败/.test(self.content)||
         !both(aid.content,r.subject,r.danger)||!/(?:外援|援助|救援)(?:无法抵达|无法赶到|未能到达|全部失败)/.test(aid.content))return;
      if(state.facts.some(f=>!f.retracted&&!f.isFalse&&f.floor>=asleep.floor&&f.floor<=floor&&wakes.test(f.content)&&
          (has(f.content,'玩家')||has(f.content,user))))return;
      basis.push(asleep,self,aid);
      if(!r.wait)return;
      timer=chronology(r.start,r.wait,true);route='absent';
    }else if(claim==='choice'){
      if(!(r.seen>r.created&&r.seen<floor&&r.cost>0&&r.cost<r.wait))return;
      if(r.refused>r.seen&&r.refused<floor){
        timer=chronology(r.seen,r.cost);route='refused';
      }else{timer=chronology(r.seen,r.wait,true);route='expired'}
    }else return;
  }
  if(state.living?.worlds?.some(w=>w.name===r.world&&w.clockIssue)||!elapsed(state,r.world,timer.from,floor,timer.ms,timer.strict))return;
  return {id:ev.id,floor,world:r.world,actor:actor?person.id:null,prior:person.alive??null,
    route,timer,created:r.created,seen:r.seen,refused:r.refused,decisionKey:r.decisionKey,
    ...(r.seen!=null?{opportunity:{from:r.start,latest:r.wait-r.cost}}:{}),
    bases:basis.map(f=>({id:f.id,floor:f.floor}))};
}
