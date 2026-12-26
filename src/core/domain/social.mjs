// Non-romantic face-to-face claims. A plan, an unsuccessful approach and a
// received invitation have different consequences. Never derive evidence here.
const markers={
 accept:/接受了?.{0,24}(?:邀请|邀约)|答应了?.{0,16}(?:邀请|邀约)|应邀/u,
 decline:/(?:谢绝|婉拒|回绝|拒绝)了?.{0,24}(?:邀请|邀约)/u,
 partner:/合伙经营|合伙开|共同经营|合作经营|合开|联手经营|正式合作|达成合作|结成合伙/u,
 bond:/(?:关系|彼此|两人|双方|渐渐|渐趋|变得|逐渐|更加).{0,6}(?:亲近|亲密|亲厚|熟络|走近|疏远|生疏|疏离|冷淡)|成为朋友|结为好友/u,
 invite:/邀请|邀约|约请|邀.{1,9}(?:同行|同游|喝茶|共进|做客)/u,
 meet:/初识|初次见面|初次相识|认识了|结识|碰面|碰见|互相介绍|打招呼|打了招呼|寒暄|攀谈|闲聊|聊天|聊起|聊了|交谈|叙旧|互道|相谈|聊得|聊到|聊着|相遇|见了面/u
};
const unreal=/打算|本想|原想|想要|计划|准备|设想|若能|假如|听说|据说|传闻|谈起|梦见|没碰见|没见到|未见面|未能|没能|没有|并未|不曾|尚未|还没|没等到|无法|未曾|练习|试着|独自演练|是否|[?？]/u;
const answerFor=/代替|代为|替.{1,8}(?:接受|答应|谢绝|婉拒|回绝|拒绝)|(?:对方|双方|他|她).{0,5}(?:答应|应允|同意|接受|拒绝|婉拒)|(?:当即|欣然|也|便|就)(?:答应|应允|同意|接受)/u;
const reply=/答应|应允|同意|接受|拒绝|婉拒|谢绝|回绝/u;
export function socialKind(text){
 if(typeof text!=='string')return '';
 const hits=[];
 for(const part of text.split(/[，,。；;！!\n]|但是|然而|随后|接着/u)){
  const kinds=Object.keys(markers).filter(k=>markers[k].test(part));
  if(!kinds.length){
   if(hits.length&&reply.test(part)&&!unreal.test(part))return 'hold';
   continue;
  }
  if(unreal.test(part)&&!/^.*邀请.+却没等到答复/u.test(part)){
   if(/(?:却|但|最终|终于|已经).{0,12}(?:邀请|接受|答应|亲近|合作|结识|交谈)/u.test(part))return 'hold';
   continue;
  }
  if(answerFor.test(part)||/接受.+(?:拒绝|婉拒)|(?:拒绝|婉拒).+接受/u.test(part))return 'hold';
  const [first]=kinds;
  if(first==='invite'&&reply.test(part))return 'hold';
  if(kinds.some(k=>k!==first&&!(k==='invite'&&['accept','decline'].includes(first))))return 'hold';
  hits.push(first);
 }
 return hits.length>1?'hold':hits[0]||'';
}

export function allowSocial(kind,e){
 const yes=k=>e&&Object.getOwnPropertyDescriptor(e,k)?.value===true;
 if(!yes('pair')||!yes('permitted'))return false;
 switch(kind){
  case 'meet':case 'invite':return yes('present');
  case 'accept':case 'decline':return yes('present')&&yes('received');
  case 'bond':return yes('history')&&yes('change');
  case 'partner':return yes('mutual')&&yes('resources')&&yes('terms');
  default:return false;
 }
}

export function screenSocialExtras(obj,action){
 let limited=false;
 const contains=x=>typeof x==='string'?!!socialKind(x):
  x&&typeof x==='object'&&Object.values(x).some(contains);
 for(const key of ['messageTo','summary','publicRipple','publicRipples','worldDigest','goals','goal','profileShift',
   'profileShifts','signals','actorGoals','decisions','arcUpdates','newArcs','rippleHint','approachCue']){
  const x=obj[key];
  if(Array.isArray(x)){
   const kept=x.filter(item=>!contains(item));
   if(kept.length<x.length){obj[key]=kept;limited=true}
  }else if(contains(x)){
   if(key==='summary'||key==='worldDigest')obj[key]='';else delete obj[key];
   limited=true;
  }
 }
 if(action)for(const e of obj.events||[])for(const k of ['keywords','visibleClue']){
  if(contains(e[k])){delete e[k];limited=true}
 }
 return limited;
}

import {socialEvidence} from './social-evidence.mjs';

const inactive=/没碰见|没见到|未见面|未能|没能|打算|计划|准备|错过|没有|没等到|扑空|想要|听说|谈起|尚未|独自/u;
function peerFor(text,actor,ctx){
 const others=ctx.state.actors.filter(a=>a!==actor&&a.name&&text.includes(a.name));
 if(others.length!==1)return;
 const b=others[0];
 if(!(ctx.socialCast||ctx.names||[]).includes(b.name))return;
 const left=text.slice(0,text.indexOf(b.name));
 if(!/(?:与|和|同|跟|向|邀|同伴|邀请|邀约|遇见|结识|碰见|接受|婉拒|谢绝|回绝|答应|拒绝|认识|约请|找)(?:了)?$/u.test(left))return;
 const right=text.slice(left.length+b.name.length);
 if(right&&!/^(?:[，,。！!的与和在去同一共初相见碰当向打交闲聊叙互结寒攀已关逐变更渐彼双方两合做喝赴发提]|同行|参加|前往|游览|到访|经营|成了|成为)/u.test(right))return;
 return b;
}

// Called on the raw proposal. Its boolean flags, claimed recipients and IDs
// never stand in for pre-existing evidence or for the other party's reply.
export function socialGate(ctx){
 let evidence;
 const booked=new Set();
 return (e,a,groups)=>{
  const raw=e.what.trim(),text=raw.startsWith(a.name)?raw.slice(a.name.length):raw;
  const kind=socialKind(text);
  if(!kind){
   if(inactive.test(text)&&/邀请|交谈|碰面|碰见|闲聊|聊天|打招呼|见面|相遇|擦肩/u.test(text))e.witnesses=[a.name];
   return true;
  }
  if(kind==='hold'||e.isSecret||!groups.length||ctx.publicOnly||ctx.isolated)return false;
  const b=peerFor(text,a,ctx);
  if(!b||ctx.knowledge.redact(text,[a.id,b.id])!==text)return false;
  if(kind==='invite'&&!text.includes('邀请'+b.name))return false;
  if((kind==='accept'||kind==='decline')&&!/^(?:当面)?(?:接受|答应|拒绝|婉拒|谢绝|回绝)/u.test(text))return false;
  if(kind==='bond'&&ctx.p?.mutable===false)return false;
  evidence??=socialEvidence(ctx);
  const proposals=groups.map(ids=>evidence.evaluate(kind,a.name,b.name,text,ids));
  if(proposals.some(r=>!r||!allowSocial(kind,r.ev)||e.where&&e.where!==r.place.name))return false;
  const first=proposals[0];
  if(proposals.some(x=>x.token!==first.token))return false;
  const key=first.key;
  if(booked.has(key)||[...evidence.live.values()].some(f=>f.effectKey===key))return false;
  booked.add(key);
  e.witnesses=[a.name,b.name];
  delete e.visibleClue;
  delete e.keywords;
  if(!e.where)e.where=first.place.name;
  return {key,kind:'social',peer:b.name,world:ctx.env.world};
 };
}
