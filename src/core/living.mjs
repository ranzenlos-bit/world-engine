import { knowledgeView, narrativeText, effectiveActorGoal } from './knowledge.mjs';
// The same grant pair can describe two viewpoints recorded together.
export function separateAt(f,a,b){
  if(f?.observationOnly)return true;
  if(!Number.isSafeInteger(f?.floor)||!a||!b)return false;
  const place=x=>x.moveSources?.find(m=>m.floor===f.floor)?.to;
  const one=place(a),two=place(b);
  return !!one&&!!two&&one!==two;
}

export {knowledgeView};

// Chat-local policy and evidence. No storage outside the current conversation.
export function preferences(store){
 return store.livingPrefs ||= {romance:true,protect:true,mutable:true,parallel:'coop',lock:'auto',warm:false,allow:'',protected:'',world:'',ratio:0,genre:'auto',scope:'auto',historyOnly:false,allowDeath:true,preserve:''};
}
export function life(state){
 return state.living ||= {tasks:[],signals:[],contacts:[],worlds:[],review:[],history:[],seen:[],audit:{}};
}
const names=s=>String(s||'').split(/[、,，\n]/).map(x=>x.trim()).filter(Boolean);
const uniq=a=>[...new Set(a)];
const cut=(s,n=100)=>String(s??'').trim().slice(0,n);
export function parallelFloor(m){return /^\s*<WorldEvent>[\s\S]*<\/WorldEvent>\s*$/i.test(m?.mes||m?.content||'')}
export function cleanBooks(books){
 return (books||[]).map(b=>({...b,entries:Object.values(b?.entries||{}).filter(x=>x&&x.disable!==true&&x.enabled!==false&&!x.disabled&&
   x.constant!==false&&(x.constant===true||!x.key?.length&&!x.keys?.length)&&!/<%|%>|{{|}}|^\s*@@/m.test(x.content))}));
}
function field(o,pattern,level=0){
 if(!o||typeof o!=='object'||level>3)return '';
 for(const [k,v] of Object.entries(o).slice(0,80)){
  if(pattern.test(k)&&['string','number','boolean'].includes(typeof v))return cut(v,64);
 }
 for(const v of Object.values(o).slice(0,80)){const hit=field(v,pattern,level+1);if(hit)return hit}
 return '';
}
// Only read the variable payload belonging to the selected reply. Recursing
// into a swipe array used to let an earlier draft supply the time and place.
function selectedEnvironment(m){
 const slot=m?.swipe_id??0;
 const source=Array.isArray(m?.variables)?m.variables:m?.extra?.variables||m?.variables||m?.extra?.stat_data;
 if(!source||typeof source!=='object')return null;
 const numbered=Array.isArray(source)||Object.keys(source).some(k=>/^(0|[1-9]\d*)$/.test(k));
 if(!numbered)return source;
 if(!Number.isSafeInteger(slot)||slot<0||!Object.hasOwn(source,slot))return null;
 const swipes=m.swipes;
 if(Array.isArray(swipes)&&(slot>=swipes.length||typeof swipes[slot]!=='string'||
     (swipes.length>1&&swipes[slot]!==m.mes)))return null;
 if(m.swipe_id==null&&(swipes?.length>1||Array.isArray(source)&&source.length>1))return null;
 return source[slot];
}

// Separate reader for the timeline. Never feed custom months or labels to
// clockInputs or fingerprints for elapsed time. Verified dates can constrain scheduling.
export function displayCalendarFields(m,combine=false){
 const current=selectedEnvironment(m),source=current?.stat_data??current;
 if(!source||typeof source!=='object')return [];
 const rootKeys=['世界','世界状态','全局','当前场景','场景','环境','global','world'];
 const fields=[];
 for(const root of [source,...rootKeys.map(k=>source[k])]){
  if(!root||typeof root!=='object'||Array.isArray(root))continue;
  const dateFields=[],timeFields=[];
  for(const key of ['当前日期','世界日期','日期','date','currentDate','worldDate',
                   '当前时间','世界时间','时间','time','currentTime','worldTime']){
   const raw=Object.getOwnPropertyDescriptor(root,key)?.value;
   if(typeof raw!=='string'||!raw.trim()||raw.length>128)continue;
   fields.push(raw.trim());
   if(combine)(/日期|date/iu.test(key)?dateFields:timeFields).push(raw.trim());
  }
  if(combine&&dateFields.length===1&&timeFields.length===1&&clockOnly.test(timeFields[0]))
   fields.push(dateFields[0]+' '+timeFields[0]);
 }
 return [...new Set(fields)];
}

// Only selected, explicitly world-scoped timestamps are clock evidence.
// The general scene description may consult other fields, including places.
// A date and a clock can be paired only within one selected world object.
// Normalise typography for comparison, never turn a date alone into 00:00.
const cardDay=/^(\d{4})(年|[-/.])(\d{1,2})(月|[-/.])(\d{1,2})(日?)$/u;
function civilKey(s){
 const m=cardDay.exec(s);
 if(!m||(m[2]==='年'?m[4]!=='月'||!m[6]:m[2]!==m[4]||m[6]))return '';
 return m[1]+'-'+m[3].padStart(2,'0')+'-'+m[5].padStart(2,'0');
}
const clockOnly=/^(?:凌晨|清晨|早上|上午|中午|下午|傍晚|晚上|深夜)?\s*\d{1,2}[:：]\d{2}(?:[:：]\d{2})?$/u;
function timeKey(s){
 const date=civilKey(s);
 if(date)return date;
 const m=/^(\d{4}(?:年|[-/.])\d{1,2}(?:月|[-/.])\d{1,2}日?)(?:[ T]\s*|(?<=日))(.+)$/u.exec(s);
 const day=m&&civilKey(m[1]),time=day?m[2]:s;
 if(!clockOnly.test(time))return s;
 return (day?day+' ':'')+time.replaceAll('：',':').replace(/^(\d):/,'0$1:');
}
// The legacy form is only for matching existing clock fingerprints.
export function clockInputs(m,mode){
 const current=selectedEnvironment(m);
 const source=current?.stat_data??current;
 if(!source||typeof source!=='object')return {};
 const values=new Map(),zones=new Set(),old=mode==='legacy';
 const roots=[source];
 for(const key of ['世界','世界状态','全局','当前场景','场景','环境','global','world']){
  const o=source[key];
  if(o&&typeof o==='object'&&!Array.isArray(o))roots.push(o);
 }
 let conflict=false;
 const ordinals=new Set();
 for(const root of roots){
  // Explicit story ordinals are for the calendar only. Never infer them
  // from a day of the month, a turn count or the age of a character.
  if(mode==='calendar')for(const key of ['剧情第几天','故事第几天','当前剧情日','剧情日序']){
   const v=root[key];
   const label=typeof v==='number'&&Number.isSafeInteger(v)?String(v):typeof v==='string'?v.trim():'';
   if(/^(?:第?[一二两三四五六七八九十零\d]{1,4}[天日]?)$/u.test(label))ordinals.add(label);
  }
  const dates=new Set();
  if(!old)for(const key of ['当前日期','世界日期','日期','date','currentDate','worldDate']){
   const s=root[key];
   if(typeof s!=='string'||s.length>64)continue;
   const d=civilKey(s.trim());
   if(d)dates.add(d);
   else if(/^\s*\d{4}(?:年|[-/.])\d/u.test(s))conflict=true;
  }
  if(dates.size>1)conflict=true;
  const day=dates.values().next().value;
  let found=false;
  for(const key of ['当前时间','世界时间','时间','time','currentTime','worldTime']){
   const v=root[key];
   if(typeof v!=='string'||!v.trim()||v.length>64)continue;
   found=true;
   let text=v.trim();
   if(day&&clockOnly.test(text))text=day+' '+text;
   const parsed=old?text:timeKey(text);
   if(day&&parsed!==day&&!parsed.startsWith(day+' '))conflict=true;
   if(!values.has(parsed))values.set(parsed,text);
  }
  if(day&&!found)values.set(day,day);
  for(const key of ['当前副本','副本名称','所在世界','当前世界','副本名']){
   const v=root[key];
   if(typeof v==='string'&&v.trim()&&v.length<=64)zones.add(v.trim());
  }
 }
 return {zone:zones.size===1?[...zones][0]:'',time:values.size===1&&!conflict?[...values.values()][0]:'',
   ambiguous:conflict||values.size>1||zones.size>1,...(ordinals.size?{ordinals:[...ordinals]}:{})};
}
export function environmentInputs(chat){
 const variables=chat.slice(-12).reverse().map(selectedEnvironment).filter(Boolean);
 const latest=re=>variables.map(x=>field(x,re)).find(Boolean)||'';
 const scoped=chat.slice(-12).reverse().map(clockInputs);
 const state=scoped.find(x=>x.zone||x.ambiguous);
 let zone=state?.zone||'';
 const place=latest(/^(地点|当前地点|所在地点|当前位置|location)$/i);
 let lock='',inside=false;
 for(const x of variables){
  const root=x.stat_data??x;
  const roots=[root,...['世界','世界状态','全局','当前场景','场景','环境','global','world'].map(k=>root[k])];
  const pick=re=>roots.map(o=>field(o,re,3)).find(Boolean)||'';
  lock=pick(/^(副本锁|副本状态)$/);
  const instance=pick(/^(当前副本|副本名称|副本名)$/);
  if(!lock&&!instance&&!pick(/^(当前世界|所在世界)$/))continue;
  inside=lock?/^(true|1|是|开启|已进入|进行中|锁定|已锁定|副本中|active)$/i.test(lock):
    !!instance&&!/^(无|现实|现实世界|大厅|主城|未进入|已离开|已结束|none|false|0)$/i.test(instance);
  if(!inside&&lock)zone=pick(/^(当前世界|所在世界)$/)||'';
  break;
 }
 const current=scoped.find(x=>x.time||x.ambiguous||x.zone&&x.zone!==zone);
 const ambiguous=!!(state?.ambiguous||current?.ambiguous);
 const time=!ambiguous&&(!current?.zone||current.zone===zone)?current?.time||'':'';
 return {zone,lock,place,time,inside:inside&&!ambiguous,ambiguous};
}
export function environment(books,chat,p){
 const {zone,lock,place,time,inside}=environmentInputs(chat);
 const main=cleanBooks(books).filter(b=>!b.referenceOnly);
 const risks=new Set(main.flatMap(b=>b.scopeRisks||[]));
 const rules=main.flatMap(b=>b.entries).filter(x=>/规则|协议|时间流速|结算|副本|原作|通讯|通信|保密|战斗/.test(x.comment||x.name||''));
 // A title can identify a rule entry, never supply its terms. Evaluate whole
 // entries before limiting the display, including restrictions in the tail.
 const snippets=rules.map(x=>String(x.content||'').trim()).filter(Boolean);
 const all=snippets.join('\n');
 const ratios=new Set();
 for(const snippet of snippets)for(const rule of snippet.matchAll(/副本.{0,10}?(\d+(?:\.\d+)?)小时[^\n]{0,22}?(?:现实|外界).{0,8}?(\d+(?:\.\d+)?)小时/g)){
   const ratio=Number(rule[1])/Number(rule[2]);
   if(ratio>0&&Number.isFinite(ratio))ratios.add(ratio);
 }
 const override=Number(p.ratio),manual=Number.isFinite(override)&&override>0;
 const ratio=manual?override:ratios.size===1&&!risks.has('time')?[...ratios][0]:0;
 const world=p.world||zone||'当前世界';
 const locked=p.lock==='on'||p.lock!=='off'&&inside;
 const genre=p.genre&&p.genre!=='auto'?p.genre:/传讯魔法|魔法|公会|骑士/.test(all)?'fantasy':/手机|电话|互联网/.test(all)?'modern':/星舰|星际/.test(all)?'space':'local';
 const hard=/战斗协议|骰池|伤害公式|回合制|战斗结算/.test(all);
 const shown=rules.filter(x=>!x.currentSelection).map(x=>cut(x.content,550)).sort((a,b)=>Number(/结算|协议|流速/.test(b))-Number(/结算|协议|流速/.test(a))).slice(0,6).join('\n').slice(0,2400);
 const env={world,place,time,locked,genre,hard,stage:lock,ratio,rateSource:manual?'setting':ratios.size>1?'conflict':ratio?'rule':'',
  rules:shown};
 if(risks.has('settlement')||/副本|通关奖励|主线结算/.test(all))env.reserveSettlement=true;
 if(risks.has('battle'))env.reserveBattle=true;
 const denies=all.split(/[。！？；\n]/).filter(t=>/禁止|无法|不得|不能|不允许|禁用|关闭|仅限|只有|失效|不准|不可|无效|停用|不通/.test(t));
 if(risks.has('contact')||denies.some(t=>/通信|通讯/.test(t)&&!t.includes('星际')))env.noRemote=true;
 if(risks.has('magic')||denies.some(t=>/传讯/.test(t)))env.noMagic=true;
 if(risks.has('phone')||denies.some(t=>/手机|电话/.test(t)))env.noPhone=true;
 if(risks.has('space')||denies.some(t=>/星际通讯/.test(t)))env.noSpace=true;
 // Current selection is not blanket authority for an irreversible outcome.
 const fixed=rules.filter(x=>!x.currentSelection).map(x=>x.content).join('\n');
 Object.defineProperties(env,{
  coverage:{value:shown.length<all.length?'规则摘要仅展示部分内容，完整规则 '+rules.length+' 条，展示 '+shown.length+' / '+all.length+' 字。':''},
  permissions:{value:fixed},
  reserveLoss:{value:risks.has('loss')},
  reserveGrowth:{value:risks.has('growth')},
  reserveRoute:{value:risks.has('route')},
  fullRules:{value:all},
  paused:{value:main.find(b=>b.limits)?.limits?.paused||[]},
  heldPrices:{value:main.find(b=>b.limits)?.limits?.prices||[]},
  localRules:{value:main.flatMap(b=>b.localRules||[])},
  serviceRules:{value:main.flatMap(b=>b.serviceRules||[])},
  dailyRules:{value:main.flatMap(b=>b.dailyRules||[])},
  transient:{value:rules.some(x=>x.currentSelection)}
 });
 return env;
}
export function remember(state,floor){
 const l=life(state);
 if(l.history.at(-1)?.floor===floor)return;
 const {history,audit,review,mail,droppedThrough,recoveryFloor,...data}=l;
 if(!history.length&&droppedThrough==null)l.droppedThrough=-1;
 history.push({floor,data:JSON.parse(JSON.stringify(data)),actors:state.actors.map(a=>[a.id,a.place,a.goal,a.lastSimFloor]),arcs:JSON.parse(JSON.stringify(state.arcs||[])),digest:state.worldDigest});
 if(history.length>12)l.droppedThrough=Math.max(l.droppedThrough??-1,history.shift().floor);
}
export function rewindLiving(state,hit,{tail,from}={}){
 const log=state.clock?.timeline;
 const tracked=validTimeline(log);
 if(tracked){
  for(const k of Object.keys(log.rows))if(hit(Number(k)))delete log.rows[k];
  if(log.through>=0&&(hit(log.through)||Number.isSafeInteger(from)&&from<=log.through)){
   if(log.base.length)log.limited=true;
   if(tail)log.through=Math.min(log.through,from-1);
  }
 }
 const l=state.living;if(!l)return false;
 if(Array.isArray(l.mail))l.mail=l.mail.filter(m=>!hit(m.sent));
 const oldWorlds=l.worlds;
 const i=l.history.findIndex(x=>hit(x.floor));
 if(i>=0){
  const prev=l.history[i];Object.assign(l,prev.data);l.history.length=i;
  for(const [id,place,goal,last] of prev.actors){const a=state.actors.find(x=>x.id===id);if(!a)continue;const keepLaterGoal=!tail&&Number.isSafeInteger(from)&&((Number.isSafeInteger(a.goalUpdatedFloor)&&a.goalUpdatedFloor>from&&!hit(a.goalUpdatedFloor))||(Array.isArray(a.goalHistory)&&a.goalHistory.some(h=>Number.isSafeInteger(h.floor)&&h.floor>from&&!hit(h.floor))));if(keepLaterGoal)Object.assign(a,{place,lastSimFloor:last});else Object.assign(a,{place,goal,lastSimFloor:last});}
  state.arcs=prev.arcs;state.worldDigest=prev.digest;
 }
 for(const x of l.signals)for(const k of ['delivered','suggestedAt'])if(Number.isSafeInteger(x[k])&&hit(x[k]))delete x[k];
 for(const k of ['contacts','signals','review','seen','tasks'])l[k]=l[k].filter(x=>!hit(x.floor));
 for(const task of l.tasks)if(task.heldCue&&(hit(task.heldCue.at)||hit(task.heldCue.floor)))delete task.heldCue;
 if(tracked)projectClock(state);
 else if(oldWorlds)l.worlds=oldWorlds;
 l.audit={};return i>=0;
}
// Clock inputs are elapsed time, never floor numbers or wall-clock time.
// Work in integral milliseconds; only publish hours to existing consumers.
const unitMs={周:604800000,w:604800000,天:86400000,日:86400000,d:86400000,
 小时:3600000,h:3600000,分钟:60000,分:60000,min:60000,m:60000,秒:1000,s:1000};
const digits='零一二三四五六七八九';
function chineseCount(token){
 const t=token.replace(/两/g,'二');
 if(/^\d+(?:\.\d+)?$/.test(t))return Number(t);
 if(t.length===1&&digits.includes(t))return digits.indexOf(t);
 const m=/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/.exec(t);
 return m?(m[1]?digits.indexOf(m[1]):1)*10+(m[2]?digits.indexOf(m[2]):0):NaN;
}
export function durationMs(value){
 if(typeof value!=='string'||value.length>64)return null;
 const t=value.trim().replace(/^(?:经过了?|流逝了?|过了|\+|＋)\s*/u,'').replace(/(?:之?后)$/u,'').trim();
 if(!t)return null;
 const unit=/(\d+(?:\.\d+)?|[零一二两三四五六七八九十]{1,3})\s*(小时|分钟|min|周|天|日|分|秒|[wdhms])\s*/uy;
 let ms=0,i=0,last=Infinity;
 while(i<t.length){
  const m=unit.exec(t);
  if(!m)return null;
  if((m[1].split('.')[1]?.length||0)>9)return null;
  const n=chineseCount(m[1]), scale=unitMs[m[2]], part=Math.round(n*scale);
  if(!Number.isSafeInteger(part)||Math.abs(n*scale-part)>1e-5||scale>=last||
    (unit.lastIndex<t.length&&!Number.isInteger(n))||!Number.isSafeInteger(ms+part))return null;
  ms+=part;i=unit.lastIndex;last=scale;
 }
 return ms;
}
const HOUR=3600000;
function addDuration(w,ms,ratio){
 const total=Math.round(w.hours*HOUR)+ms;
 const outside=ratio>0?Math.round((w.outsideHours||0)*HOUR)+Math.round(ms/ratio):null;
 if(!Number.isSafeInteger(total)||total<0||outside!==null&&!Number.isSafeInteger(outside))return false;
 w.hours=total/HOUR;
 if(outside!==null)w.outsideHours=outside/HOUR;
 return true;
}
// Standalone compatibility for callers without selected editions.
export function advanceClocks(l,env,elapsed,floor){
 const w=l.worlds.find(x=>x.name===env.world)||{name:env.world,hours:0};
 if(!l.worlds.includes(w))l.worlds.push(w);
 if(w.floor!==undefined&&w.floor>=floor)return w;
 const ms=durationMs(elapsed);
 if(ms!==null)addDuration(w,ms,env.locked&&Number.isFinite(env.ratio)?env.ratio:0);
 w.floor=floor;w.time=env.time||w.time;w.place=env.place||w.place;return w;
}

// Common case: no auxiliary clock, default world, no conversion. A bare
// integer stores tag milliseconds, with 0 reserved for a page without time.
// Sources that would lose information always keep their explicit record.
export function clockEntry(value){
 return typeof value==='number'?{world:'当前世界',ms:value,source:value?'tag':'none',signal:''}:value;
}
export function validTimeline(log){
 const safe=h=>Number.isFinite(h)&&h>=0&&Number.isSafeInteger(Math.round(h*HOUR));
 if(log?.version!==1||!Number.isSafeInteger(log.through)||log.through< -1||
    !Array.isArray(log.base)||!log.rows||Array.isArray(log.rows)||typeof log.rows!=='object')return false;
 if(new Set(log.base.map(w=>w?.name)).size!==log.base.length ||
    !log.base.every(w=>typeof w?.name==='string'&&w.name.trim()&&safe(w.hours)&&(w.outsideHours==null||safe(w.outsideHours))))return false;
 return Object.entries(log.rows).every(([k,value])=>{
   const r=clockEntry(value);
   return Number.isSafeInteger(+k)&&+k>log.through&&String(+k)===k&&
     typeof r?.world==='string'&&!!r.world.trim()&&Number.isSafeInteger(r.ms)&&r.ms>=0&&
     (r.rate==null||Number.isFinite(r.rate)&&r.rate>0);
 });
}
// Recreate the compatibility view from a disjoint baseline and page records.
// The timeline itself is outside living.history, so rewinding a simulation
// snapshot cannot resurrect discarded time or remove independent later pages.
export function projectClock(state){
 const clock=state.clock, log=clock?.timeline;
 if(!validTimeline(log))return false;
 const l=life(state), worlds=new Map(log.base.map(w=>[w.name,{...w}]));
 const waits=new Map();
 for(const t of l.tasks||[])if(Number.isSafeInteger(t.waitFrom)&&Number.isSafeInteger(t.waitMs)){
  if(!waits.has(t.waitFrom))waits.set(t.waitFrom,[]);
  waits.get(t.waitFrom).push(t);
 }
 let latest=null;
 delete clock.lastAdvance;
 for(const [k,value] of Object.entries(log.rows)){
   const i=Number(k),r=clockEntry(value);
  const w=worlds.get(r.world)||{name:r.world,hours:0};
  worlds.set(r.world,w);
  w.floor=i;

  latest=null;
  if(r.issue || !Number.isSafeInteger(r.ms) || r.ms<0 || !addDuration(w,r.ms,r.rate)){
    w.clockIssue=r.issue||'range';
    w.issueAt=i;
  }else if(r.ms>0){
    latest=r;
    w.timeSource=r.source;
    if(r.rateSource)w.rateSource=r.rateSource;
   }
   for(const t of waits.get(i)||[])if(t.world===r.world)t.after=(Math.round(w.hours*HOUR)+t.waitMs)/HOUR;
 }
 l.worlds=[...worlds.values()];
 if(latest && !worlds.get(latest.world).clockIssue)
   clock.lastAdvance=durationLabel(latest.ms);
 return true;
}
export function durationLabel(ms){
 if(!Number.isSafeInteger(ms)||ms<0)return '待核对';
 if(ms===0)return '0 分钟';
 const days=Math.floor(ms/86400000),hours=Math.floor(ms%86400000/HOUR);
 const minutes=Math.floor(ms%HOUR/60000),seconds=(ms%60000)/1000;
 return [days&&days+' 天',hours&&hours+' 小时',minutes&&minutes+' 分钟',seconds&&seconds+' 秒'].filter(Boolean).join(' ');
}
// The host supplies its configured projection. Standalone callers may
// pass plain story text, but must not infer an action from embedded data.
function plainCue(m){
 if(!m||m.is_system||m.extra?.is_hidden||m.extra?.world_engine_non_story||m.extra?.isSmallSys||m.extra?.tool_invocations?.length||['system','tool'].includes(m.role))return '';
 return String(m.mes||'').replace(/<(ep_delta|ta_graph_delta|graph_op|think|review|draft|ta_plan|UpdateVariable|tableEdit)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi,'\n');
}
// Only the named participants in an explicit, foreground pairing count.
// A third name elsewhere in the sentence, a proposed trip or an old plan
// cannot establish a contact. Never grant knowledge or create a task here.
const party=/同行|结伴|同伴|队友|结队|一同|一块|一起|并肩|搭档|同路|随行/u;
const proposed=/[?？“”「」<>]|听说|传闻|听闻|提到|谈到|假如|如果|要是|似乎|想象|梦见|回忆|也许|尚未|没有|并未|从未|并非|并不|打算|计划|明天|将要|准备|约好|邀约|拒绝|取消|曾经|并没|据说|原本|希望|能否|是否|谣言|谎称|其实不|传言|听人说|据传|假设|猜测|猜想|可能|谎话|不实|误传|是假的|是假话|并无此事|未必|不曾|吗|么[。！!，,；;\s]*$|[「」『』“”"]/u;
// Only strip the disputed pairing clause from the old direct-contact
// path. A separate greeting before a suggestion still counts as before.
function contactLines(text,observe){
 const lines=[];
 for(const sentence of text.split(/(?<=[。！？!?])|\n/u)){
   if(!party.test(sentence)){lines.push(sentence);continue}
   observe(sentence);
   const [first,...other]=sentence.split(/[，,；;]/u);
   if(!party.test(first))lines.push(first);
   // Never attribute the trip to a third name in another clause. Keep
   // independently stated face-to-face evidence in that clause.
   if(!proposed.test(sentence))for(const part of other){
     if(!party.test(part)&&/当面|见面|对视|握手|交谈|通话|打招呼/u.test(part))lines.push(part);
   }
 }
 return lines;
}
function partyContact(state,user){
 const roster=new Map();
 for(const a of state.actors||[]){
  for(const name of [a.name,...(a.aliases||[])]){
   if(!name||typeof name!=='string'||name.length>80)continue;
   if(!roster.has(name))roster.set(name,a);
   else if(roster.get(name)!==a)roster.set(name,null);
  }
 }
 const player=roster.get(user);
 if(roster.has(user)&&!player)return ()=>undefined;
 const you=['你',user].filter(name=>name&&(!roster.has(name)||roster.get(name)===player));
 const action=/^(?!.*(?:的朋友|的同伴|的队友|同行者|的搭档|同行的|随行的|一起并不))(?:一路|一直|已经|正在|继续|仍然|始终|此时|并肩|一同|一起|一块|再次|结伴|共同|结队|两人|二人)*(?:同行|同路|随行|结伴$|结队$|出发|上路|赶路|前行|前往|赶往|走进|走出|到达|抵达|行动|作战|战斗|冒险|旅行|出城|进城|探险|组队|巡逻|交谈|聊天|喝茶|吃饭|会面|见面|核对|走$|离开|工作|走向|走到)/u;
 return (sentence,floor)=>{
  if(!party.test(sentence))return;
  const line=sentence.trim().replace(/^(?:这时|此时|随后|当时|如今|现在|一路上|此刻)[，, ]?/u,'');
  const part=line.split(/[，,；;。！!]/u)[0].replace(/\s+/gu,'');
  if(proposed.test(sentence)&&!(part.endsWith('见面')||part.endsWith('打招呼')))return;
  if(proposed.test(part))return;
  const zone=state.clock?.timeline?.rows?.[floor];
  const world=typeof zone==='number'?'当前世界':zone?.world;
  function candidate(name){
   const actor=roster.get(name);
   if(!actor||actor===player||actor.alive===false||roster.get(actor.name)!==actor||
      world&&actor.world&&world!==actor.world||separateAt({floor},actor,player))return;
   return {id:actor.id,floor,world,source:party.test(part)?'正文同行':'见面或通信'};
  }
  for(const subject of you){
   if(part.endsWith('向'+subject+'打招呼'))return candidate(part.slice(0,-4-subject.length));
   for(const m of part.matchAll(/[与和跟陪]/gu)){
    const left=part.slice(0,m.index).replace(/(?:一路|一直|正在|继续|仍然|始终|此时|再次|已经)$/u,'');
    const right=part.slice(m.index+1);
    if(right.startsWith(subject)&&action.test(right.slice(subject.length)))return candidate(left);
    if(left===subject){
     const at=right.search(/同行|一同|一起|一块|一路|结队|结伴|并肩|同路|随行/u);
     if(at>0&&action.test(right.slice(at)))return candidate(right.slice(0,at));
    }
   }
   const rel=part.indexOf('是'+subject+'的');
   if(rel>0&&/^(?:同伴|队友|搭档|同行者)$/u.test(part.slice(rel+subject.length+2)))return candidate(part.slice(0,rel));
   const reverse=subject+'的';
   if(part.startsWith(reverse)){
    const who=/^(?:同伴|队友|搭档|同行者)是(.+)$/u.exec(part.slice(reverse.length));
    if(who)return candidate(who[1]);
   }
  }
 };
}
export function noteContact(state,chat,floor,user,selectionText=plainCue){
 const l=life(state),m=chat[floor];if(!m||parallelFloor(m)||m.is_user||m.role==='user'||m.is_system||m.extra?.is_hidden||m.extra?.world_engine_non_story)return;
 const msg=selectionText(m);
 const companion=party.test(msg)?partyContact(state,user):null;
 const namesSeen=new Map();
 const lines=contactLines(msg,line=>{
   const hit=companion(line,floor);
   if(hit)namesSeen.set(hit.id,hit);
 });
 const player=state.actors.find(x=>x.name===user)?.id;
 for(const a of state.actors){
  const companionHit=namesSeen.get(a.id);
  if(a.name===user||!a.name||(!companionHit&&!msg.includes(a.name)))continue;
  const paired=state.facts.some(f=>f.floor===floor&&f.origin!=='sim'&&!f.retracted&&!f.pendingHistory&&!f.isFalse&&player&&
    !separateAt(f,a,state.actors.find(x=>x.id===player))&&
    [a.id,player].every(id=>state.grants.some(g=>g.factId===f.id&&g.actorId===id&&['ACTOR','WITNESS'].includes(g.sourceType))));
  const evidence=lines.find(x=>x.includes(a.name)&&/(当面|握手|见面|对视|向你|对你|你与|你和|你面前|回复你|给你回|通话|互发|与你交谈|与你对话|相遇|正式交往|成为恋人)/.test(x)&&!/(听说|提到|想象|并未|没有|假如|如果)/.test(x));
  // Keep the source floor for rollback. A pairing never masks a later
  // independent encounter with stronger evidence for other consumers.
  if((paired||evidence||companionHit)&&!l.contacts.some(x=>x.id===a.id&&
      (!(paired||evidence)||x.source!=='正文同行')&&(!x.world||!companionHit?.world||x.world===companionHit.world))){
   const contact={id:a.id,floor,source:paired?'共同亲历':evidence?'见面或通信':companionHit.source};
   if(companionHit?.world)contact.world=companionHit.world;
   l.contacts.push(contact);
  }
 }
}
function hasContact(state,a,chat,user,acceptRecorded){
 const l=life(state);
 if(l.contacts.some(x=>x.id===a.id&&acceptRecorded(x)))return true;
 // Older saves do not carry contacts. Only use foreground evidence.
 if(a.lastSeenFloor===0&&!a.fromWorldbook&&!a.fromTable&&!a.fromLlm&&a.goal)return true;
 const recent=chat.slice(-30).filter(m=>m&&!m.extra?.is_hidden&&!m.extra?.world_engine_non_story);
 if(recent.some(m=>!m.is_user&&!m.is_system&&!parallelFloor(m)&&String(m.mes||'').split(/[。！？\n]/).some(x=>x.includes(a.name)&&/(互相|与.{0,12}通话|回复你|当面|你和|你与|与你|你面前|见到|碰面|握手)/.test(x)&&!/(听说|提到|想象|没有|如果)/.test(x))))return true;
 const player=state.actors.find(x=>x.name===user)?.id;
 return !!player&&state.facts.some(f=>f.origin!=='sim'&&!f.isFalse&&!f.retracted&&!f.pendingHistory&&
    !separateAt(f,a,state.actors.find(x=>x.id===player))&&[a.id,player].every(id=>state.grants.some(g=>g.factId===f.id&&g.actorId===id&&['ACTOR','WITNESS'].includes(g.sourceType))));
}
export function choose(state,p,pool,chat,user,env,floor,rank,actions,sinceFloor,selectionText=plainCue){
 const visible=chat.slice(-30).map(m=>m&&!m.is_user&&m.role!=='user'&&!parallelFloor(m)?{mes:selectionText(m)}:null);
 const worldMatch=world=>world?world===env.world:!env.locked;
 const acceptRecorded=x=>{
  if(x.floor>floor)return false;
  const time=state.clock?.timeline?.rows?.[x.floor];
  const zone=typeof time==='number'?'当前世界':time?.world;
  return (!zone||zone===env.world)&&(!x.world||x.world===env.world)&&
   (x.source!=='正文同行'||worldMatch(x.world||zone));
 };
 const companions=new Map();
 let companion;
 const contactRows=visible.map((m,i)=>{
  const at=chat.length-visible.length+i;
  if(at>floor)return null;
  if(!m||!party.test(m.mes))return m;
  companion??=partyContact(state,user);
  const other=contactLines(m.mes,line=>{
    const hit=companion(line,at);
    if(hit&&worldMatch(hit.world))companions.set(hit.id,hit);
  });
  return {mes:other.join('\n')};
 });
 const contacts=actions?.createContactIndex?.(state,contactRows,user,{separateAt,acceptRecorded});
 const cues=visible.slice(-16).flatMap(m=>m?m.mes.split(/(?<=[。！？!?])|\n/u):[]);
 const l=life(state),allow=new Set(names(p.allow));
 const tasks=new Map(), otherWorld=new Set(), seenNames=new Set(), duplicate=new Set(), hooks=new Map();
 for(const actor of state.actors){
  if(seenNames.has(actor.name))duplicate.add(actor.name);
  seenNames.add(actor.name);
 }
 for(const t of l.tasks){
  if(t.world!==env.world)otherWorld.add(t.id);
  else if(!tasks.has(t.id))tasks.set(t.id,t);
 }
 for(const arc of state.arcs||[])if(arc.status==='active'){
  for(const id of arc.actors||[])if(!hooks.has(id))hooks.set(id,arc.nextHook);
 }
 const clock=l.worlds.find(w=>w.name===env.world);
 const knowledge=knowledgeView(state,floor);
 const lookup=actions?.intersections?.({state,pool,world:env.world,floor,knowledge,locked:env.locked,sinceFloor});
 const recent=state.facts.slice(-20).filter(f=>!f.isFalse&&!f.pendingHistory&&!f.retracted&&f.origin!=='sim'&&
   (!f.world||f.world===env.world)&&!(f.floor>floor));
 const parallel=chat.slice(-8).filter(parallelFloor).map(m=>selectionText({...m,mes:String(m.mes||m.content).replace(/<\/?WorldEvent>/gi,'')})).join('\n');
 const orderFor=actor=>{
  for(const fact of recent){
   const view=knowledge.get(actor.id,fact.id);
   if(!view)continue;
   const text=narrativeText(view);
   if(text.includes(actor.name)&&/命令|委托|安排|指使|追查|派遣|资助|下令/.test(text))return text;
  }
 };

 const recentCues=[];
 const offset=chat.length-visible.length;
 for(let i=Math.max(0,visible.length-16);i<visible.length;i++){
   const at=offset+i;
   if(at>floor||!visible[i]?.mes)continue;
   const row=state.clock?.timeline?.rows?.[at];
   const zone=typeof row==='number'?'当前世界':row?.world;
   if(zone?zone!==env.world:env.locked)continue;
   for(const text of visible[i].mes.split(/(?<=[。！？!?])|\n/u)){
     const clean=text.trim();
     if(clean)recentCues.push({floor:at,text:clean});
   }
 }
 const ambiguous=new Set();
 for(const a of state.actors)for(const alias of a.aliases||[])if(alias!==a.name&&seenNames.has(alias))ambiguous.add(alias);
 const screening=[];
 const decisions=[],selected=[],free=[];
 for(const x of pool){
  const a=x.actor;
  const liveGoal=effectiveActorGoal(a,state,{floor,world:env.world,knowledge});
  let task=tasks.get(a.id);
  const checked=Math.max(sinceFloor??-1,task?.last??-1,task?.checkedAt??-1,task?.rest?.floor??-1,a.lastSimFloor??-1);
  const errand=!task?.next&&!task?.deadlineFactId&&!task?.needsFactId&&!task?.resolvedByFactId
    &&!duplicate.has(a.name)&&!ambiguous.has(a.name)&&actions?.directErrand?.(a.name,user,recentCues,checked);
  const agreement=!liveGoal&&actions?.hasAgreement?.(a.name,cues);
  const goal=liveGoal||(agreement||errand?'履行近期约定':'')||hooks.get(a.id);
  const companionHit=companions.get(a.id);
  const known=!!errand||!!companionHit||(contacts?contacts.has(a):hasContact(state,a,contactRows,user,acceptRecorded));
  const trigger=lookup?.triggers.get(a.id);
  const permit=allow.has(a.name);
  // Only the addressee of the matching, actually delivered prerequisite can
  // resume an existing task. Neither a public mention nor an unsent message counts.
  const receipt=trigger&&task?.next&&task.needsFactId===trigger.source&&knowledge.get(a.id,trigger.source);
  const delivered=!!(receipt?.original&&receipt.grant?.deliveryId&&receipt.grant.knownAtFloor===trigger.at);
  const other=env.locked&&otherWorld.has(a.id)&&!task;
  const needsIndirect=!known&&!permit&&!delivered&&p.warm;
  const clue=needsIndirect?orderFor(a):'';
  const indirect=!!clue;
  let reason='';
  if(p.parallel==='native')reason='原卡优先';
  else if(env.paused?.includes(a.name))reason='旧档与当前资料有冲突，等待核对';
  else if(a.world&&a.world!==env.world||duplicate.has(a.name))reason='人物身份或所在世界待确认';
  else if(actions?.ownership(task?.next||goal,env)||errand&&actions?.ownership(errand.text,env))reason='已有规则负责当前行动';
  else if(p.parallel!=='off'&&parallel.includes(a.name)&&!actions?.separate(a,task,recent,knowledge,env,parallel))reason='同期平行事件';
  else if(other&&!permit)reason='其他世界角色';
  else if(!(known||permit||indirect||delivered||task?.next&&task.last>=0))reason='只有设定或提及';
  else if(!trigger&&!goal&&!permit&&!indirect&&!task?.next&&!task?.deadlineFactId)reason='无待办或行动条件';
  else if((task?.after||task?.deadlineFactId)&&(!Number.isFinite(clock?.hours)||clock?.clockIssue))reason='时间依据待核对';
  else if(task?.after&&task.after>(clock?.hours||0))reason='剧情时间未到';
  // Leave sleepers, reserved work and pending receipts alone. No durable
  // task is created for a person merely considered for an ordinary day.
  if(reason==='无待办或行动条件'&&known&&!ambiguous.has(a.name)&&a.name!==user&&
     !clock?.clockIssue&&!task?.rest&&(!task?.after||Number.isFinite(clock?.hours)&&task.after<=clock.hours)&&
     !task?.needsFactId&&!task?.routineFactId&&
     !task?.resolvedByFactId&&!task?.heldCue&&!task?.seeking&&!task?.dependsOn?.length){
    free.push({...x,task:task||{id:a.id,world:env.world,floor,miss:0}});
  }
  if(!reason){
   if(!task){task={id:a.id,world:env.world,floor,miss:0};l.tasks.push(task);tasks.set(a.id,task)}
   task.goal=cut(goal||(needsIndirect?clue:orderFor(a))||task.next||(trigger?'评估当前情况':'核对当前待办'));
   const deadlineOnly=!!task.deadlineFactId&&!goal&&!task.next&&!permit&&!indirect;
   selected.push({...x,task,indirect,deadlineOnly,errandFloor:errand?.floor,score:x.score+Math.min(task.miss,5)*3,reasons:[...x.reasons,indirect?'限间接影响':permit?'指定':delivered?'消息已送达':errand?'直接约定':'熟人',task.goal]});
  }
   if(rank)screening.push({who:a.name,reason,source:errand?'正文约定':delivered?'消息已送达':trigger?.reason||
     (companionHit?companionHit.source:liveGoal?'当前目标':agreement?'近期约定':task?.next?'待办行动':permit?'指定人物':''),
     evidenceFloor:errand?.floor??trigger?.at,excerpt:errand?.text});
  decisions.push(a.name+' · '+(reason||trigger?.reason||task.goal)+(task?.miss>=3?'（积压）':''));
 }
 l.audit={floor,world:env.world,locked:env.locked,decisions:decisions.slice(0,30),blocked:[]};
  if(rank){
   const plan=rank({state,pool:selected,world:env.world,floor,knowledge,lookup,free});
   if(plan?.daily){
     const chosen=[];
     for(const row of plan.batch.candidates){
       const who=row.actor.name;
       const source=row.company?'共同经历，可各自行动':'个人经历，可自由行动';
       const entry=screening.find(s=>s.who===who);
       if(entry)Object.assign(entry,{reason:'',source});
       chosen.push(who+' · '+source);
     }
     const picked=new Set(plan.batch.candidates.map(x=>x.actor.name));
     l.audit.decisions=chosen.concat(decisions.filter((_,i)=>!picked.has(screening[i].who))).slice(0,30);
     screening.sort((a,b)=>Number(picked.has(b.who))-Number(picked.has(a.who)));
   }
   return plan && !Array.isArray(plan) ? {...plan,screening} : plan;
 }
 return selected.sort((a,b)=>b.score-a.score).slice(0,12);
}
export function protectedNames(state,p,user){
 const out=new Set(names(p.protected));
 for(const a of state.actors){
  const status=state.facts.slice().reverse().find(f=>!f.isFalse&&f.origin!=='sim'&&f.content?.includes(a.name)&&[user,'玩家','与你','和你'].some(x=>x&&f.content.includes(x))&&/正式交往|恋人|结婚|夫妻|伴侣|分手|离婚/.test(f.content));
  if(status?/分手|离婚/.test(status.content)===false:/玩家的(?:配偶|恋人|伴侣)|玩家专属/.test(a.relation||''))out.add(a.name);
 }
 return [...out];
}
export function restriction(text,ctx){
 const {p,env,protectedList=[],indirect=[]}=ctx;
 if(!text)return '';
 if(env.paused?.some(name=>text.includes(name)))return '涉及资料冲突的人物';
 if(env.heldPrices?.some(k=>text.includes(k))&&/标准报价|统一报价|标准价格|收费标准/.test(text))return '涉及冲突的收费标准';
 if((env.locked||env.reserveSettlement)&&/通关|主线.{0,6}(完成|失败)|完成主线|任务结算|副本结算|解锁下一|发放.{0,8}奖励|获得.{0,8}(经验值|积分奖励)|返回主城|强制回归|下一副本|跨界传|跨世界联/.test(text))return '副本结算权';
 if(/永久死亡|角色死亡|主角死亡|玩家死亡|彻底覆灭|抹杀玩家|幕后身份曝光|揭露.{0,6}幕后/.test(text)||(env.hard||env.reserveBattle)&&/击杀|阵亡|战死|团灭|斩杀|战斗胜利|击败|战斗结算|扣除.{0,8}(点|HP)/i.test(text))return '重大裁定须正文确认';
 if(indirect.some(n=>text.includes(n))&&/现身|登场|见面|面见|直接联系|找到玩家|揭露身份/.test(text))return '暖场禁止直接登场';
 if(ctx.actions?.relationshipRisk)return ctx.actions.relationshipRisk(text,p,protectedList,!ctx.reading);
 if(!p.romance&&/坠入爱河|开始交往|成为恋人|求婚|订婚|恋爱|结婚|表白|相爱/.test(text))return '关闭自主恋爱';
 if(!p.mutable&&/分手|离婚|分道扬镳|解除婚约|背叛感情|移情别恋/.test(text))return '原作关系锁定';
 if(p.protect&&protectedList.some(n=>text.includes(n))&&/出轨|背叛|移情|分手|离婚|劈腿|私奔|另结新欢|爱上|订婚|结婚|成为恋人|开始交往|解除婚约/.test(text))return '玩家感情保护';
 return '';
}

export function channelAllowed(channel,env){
 if((env.noRemote||/<%|%>|^\s*@@/m.test(env.rules))&&['手机','星际通讯','传讯魔法'].includes(channel))return false;
 if(channel==='手机')return !env.noPhone&&env.genre==='modern';
 if(channel==='星际通讯')return !env.noSpace&&env.genre==='space';
 if(channel==='传讯魔法')return !env.noMagic&&env.genre==='fantasy'&&/(?:允许|可用|可以|开放|支持|使用|启用|能够)[^。！？\n]{0,20}传讯魔法|传讯魔法(?:可用|开放|已启用)/.test(env.fullRules??env.rules??'');
 return ['环境','当面','口信','公告','信件','传闻'].includes(channel);
}
export function policyContext(state,p,env,candidates,user,actions,chat=[]){
 const l=life(state);
 const ctx={actions,p,env,user,protectedList:actions?.relationships?.(state,p,user,chat.length?chat.length-1:Infinity,chat).protectedList??protectedNames(state,p,user),indirect:candidates.filter(x=>x.indirect).map(x=>x.actor.name),names:candidates.map(x=>x.actor.name)};
 ctx.triggers=candidates.filter(x=>x.trigger).map(x=>[x.actor.id,x.trigger.source]);
 l.boundary={env:{...env,rules:env.transient?'':cut(env.rules,400),noRemote:!!(env.noRemote||env.transient)},indirect:ctx.indirect};
 return ctx;
}
export function guardOutput(obj,ctx,state,floor,purpose){
 const l=life(state),solo=purpose.startsWith('world-deep-actor:')?purpose.slice(17):'';
 if(ctx.starts&&purpose==='world-macro'){
   const removed=new Set();
   for(const field of ['events','resolved','ripples']){
     if(!Array.isArray(obj[field]))continue;
     obj[field]=obj[field].filter(row=>{
       const id=row?.id;
       const prior=(id||row?.title)&&(state.macroWorld?.events||[]).find(e=>id&&e.id===id||row?.title&&row.title===e.title);
       const skip=removed.has(id)||ctx.starts.blocks(row?.who,row)||prior&&ctx.starts.blocks('',prior.title);
       if(skip&&id)removed.add(id);
       return !skip;
     });
   }
 }
 if(purpose==='world-macro'&&ctx.actions){
   ctx.rulings=ctx.actions.screen(obj,ctx,state,floor,durationMs);
   ctx.actions.macro(obj,ctx.env,t=>restriction(t,ctx));
 }
 if(ctx.starts){
   if(Array.isArray(obj.decisions))obj.decisions=obj.decisions.filter(d=>!ctx.starts.held(d?.who||solo));
   for(const key of ['signals','relations','interactions','messageTo','goals','moves','profileShifts','newArcs','arcUpdates']){
     if(Array.isArray(obj[key]))obj[key]=obj[key].filter(x=>!ctx.starts.blocks(x?.who||x?.source||x?.from||solo,x));
   }
   for(const key of ['summary','worldDigest','publicRipple','publicRipples','approachCue','rippleHint','goal','profileShift','moveTo']){
     if(ctx.starts.blocks(solo||(ctx.names.length===1?ctx.names[0]:''),obj[key]))delete obj[key];
   }
 }
 const affected=JSON.stringify(obj);
 const claim=ctx.actions?.displayOnlyText(affected)??affected;
 let reason=restriction(solo+claim,ctx)||ctx.actions?.ownership(claim,ctx.env);
 if(!reason&&ctx.outlineGuard?.(claim))reason='大纲场景留待正文';
 const {events,relations,...side}=obj;
 const actionPurpose=!!solo||purpose==='world-advance'||purpose==='world-actor-sim';
 if(!reason&&ctx.actions?.unsupportedSummary?.(actionPurpose?side:obj))reason='人物变化需要独立的行动依据';
 if(purpose!=='world-macro'&&ctx.actions?.endClaim(claim))reason='重大后果须先核对前置依据';
 if(!reason&&purpose!=='world-macro'&&Array.isArray(obj.events)&&obj.events.some(e=>e?.who&&!ctx.names.includes(e.who)))reason='未授权选角';
 if(!reason&&ctx.env.locked&&obj.events?.some?.(e=>e?.world&&e.world!==ctx.env.world))reason='跨世界行动';
 if(!reason&&Array.isArray(obj.relations)){
  for(const change of obj.relations){
   if(!change?.who||!change?.target||!change?.evidence||!ctx.names.includes(change.who)||
     !ctx.p.romance||!ctx.p.mutable&&change.breaksCanon||
     ctx.actions?.checkPair&&!ctx.actions.checkPair(change,state,ctx,floor,knowledgeView(state,floor))||
     ctx.p.protect&&[change.who,change.target].some(n=>ctx.protectedList.includes(n))||[change.who,change.target].includes(ctx.user)){
     reason='关系变化缺乏证据或受保护';break;
   }
  }
 }
 if(reason){
  l.review.push({floor,reason,purpose,detail:cut(affected,240)});l.review=l.review.slice(-12);
  (l.audit.blocked||=[]).push(reason);
  return {events:[],focusActors:[],cast:[],summary:''};
 }
 if(purpose==='world-macro'){
  const entries=state.macroWorld?.events||[];
  obj.resolved=(Array.isArray(obj.resolved)?obj.resolved:[]).filter(r=>{
    const e=entries.find(a=>a.id===r?.id||a.title===r?.title);
    if(!e||!r?.outcome||!r?.evidence||r.conditionsMet!==true||!r.timeBasis||!r.intervention)return false;
    if(e.world?e.world!==ctx.env.world:ctx.env.locked)return false;
    return !e.interventions?.length||r.considered===true;
  });
  obj.events=(Array.isArray(obj.events)?obj.events:[]).filter(e=>{
    const prior=entries.find(a=>a.id===e?.id||a.title===e?.title);
    return e&&(!e.world||e.world===ctx.env.world)&&(!prior||(prior.world?prior.world===ctx.env.world:!ctx.env.locked))&&
      (!prior||Number(e.stage)<=prior.stage||e.timeBasis&&e.evidence);
  });
  const secrets=[...entries,...obj.events].filter(e=>e.isPublic===false);
  if(secrets.length)obj.ripples=[];
  return obj;
 }
 if(obj.events?.some?.(e=>e?.isSecret))l.audit.privateFloor=floor;
 if(l.audit.privateFloor===floor||l.audit.blocked?.length){
  for(const k of ['summary','publicRipple','publicRipples','worldDigest','rippleHint','signals','approachCue','messageTo'])delete obj[k];
  obj.ripples=[];
 }
 for(const key of ['moves','goals','profileShifts'])if(Array.isArray(obj[key]))obj[key]=obj[key].filter(x=>ctx.names.includes(x?.who));
 if(Array.isArray(obj.events))obj.events=obj.events.filter(e=>e&&(!solo||!e.who||e.who===solo)&&
   !state.facts.some(f=>f.origin==='sim'&&e.what&&f.content.includes(e.what)&&f.content.includes(e.who||solo)));
 if(Array.isArray(obj.decisions))for(const d of obj.decisions){
   const task=l.tasks.find(x=>x.world===ctx.env.world&&ctx.names.includes(d?.who)&&state.actors.some(a=>a.id===x.id&&a.name===d.who));
   if(task){
     task.reason=cut(d.reason);
     if(typeof d.next==='string')task.next=cut(d.next);
     const waitHours=Math.max(0,Math.min(720,Number(d.waitHours)||0));
     if(waitHours>0){
       task.waitFrom=floor;
       task.waitMs=Math.round(waitHours*HOUR);
       task.after=(Math.round((l.worlds.find(x=>x.name===task.world)?.hours||0)*HOUR)+task.waitMs)/HOUR;
     }else {delete task.after;delete task.waitMs;delete task.waitFrom}
     // These are hints, not facts or commands. The planner always looks up
     // the actor's version of the referenced evidence again at use time.
     if(typeof d.next==='string'&&d.next.trim()){
       if(task.deadlineFactId!==d.deadlineFactId||task.deadlineHour!==d.deadlineHour)delete task.checkedDeadline;
       for(const k of ['needsFactId','resolvedByFactId','routineFactId','deadlineFactId']){
         delete task[k];
         if(typeof d[k]==='string'&&d[k].trim())task[k]=cut(d[k],128);
       }
       delete task.deadlineHour;
       if(task.deadlineFactId&&Number.isFinite(d.deadlineHour)&&d.deadlineHour>=0)
         task.deadlineHour=d.deadlineHour;
       task.dependsOn=Array.isArray(d.dependsOn)?d.dependsOn.filter(v=>typeof v==='string').slice(0,12):[];
       if(typeof d.seeking==='string'&&state.actors.some(a=>a.name===d.seeking))task.seeking=d.seeking;
       else delete task.seeking;
     }
   }
 }
 if(Array.isArray(obj.relations))for(const d of obj.relations){
   if(d.who&&d.target&&d.status&&d.evidence){
    l.seen.push({floor,who:cut(d.who),target:cut(d.target),status:cut(d.status),evidence:cut(d.basisFactId||d.evidence,128)});
    l.seen=l.seen.slice(-40);
   }
 }
 if(Array.isArray(obj.signals))for(const v of obj.signals){
   if(!v?.text||!ctx.names.includes(v.source)||!v.source||!v.evidence||!v.where||!channelAllowed(v.channel,ctx.env)||v.isSecret||obj.events?.some?.(e=>e.isSecret)||ctx.indirect.includes(v.source)&&v.channel==='当面')continue;
   if(l.signals.some(x=>x.text===cut(v.text,180)))continue;
   l.signals.push({floor,source:cut(v.source,40),channel:v.channel,text:cut(v.text,180),where:cut(v.where,48),world:ctx.env.world,evidence:cut(v.evidence),delay:0,delayMs:v.delayMs||0,routeFactId:v.routeFactId,
     ...(v.request&&v.basisFactId?{request:v.request,basisFactId:v.basisFactId}:{})});
   l.signals=l.signals.slice(-48);
 }
 return obj;
}
// Format the selected interval at the last common boundary, including
// macro-only requests. Never trust a free-form hint left by a legacy import.
function storyTimeNote(state,world,floor){
 const row=clockEntry(state.clock?.timeline?.rows?.[floor]);
 const w=state.living?.worlds?.find(x=>x.name===world);
 if(state.clock?.timeline?.version!==1||w?.clockIssue)return '当前世界的时间依据不足。与时间有关的结果等待核实。';
 if(!row || row.world!==world || row.issue || !Number.isSafeInteger(row.ms) || row.ms<=0)
   return '本楼没有可核实的新增时长。不要按楼数推算时间。';
 return '本楼已计入的时长为 '+durationLabel(row.ms)+'。不能再次累加。';
}
export function wrapPolicy(provider,state,ctx,floor,merge){
 const complete=provider.complete.bind(provider),l=life(state);
 const reserve=provider.reserve?.bind(provider);
 const corrected=t=>ctx.correct?ctx.correct(t):t;
 const format=opts=>{
   const moment=ctx.storyMoment;
   const current=moment?.issue==='conflict'?'日期有冲突，暂不按日期结算。':
     [moment?.day?'剧情第'+moment.day+'天':'',moment?.local?.label,
        moment?.years?'这段剧情跨过'+(moment.years===0.5?'半年':moment.years+'年')+'，仅按已知经历续写有关人物，不逐年补算，不凭时长判定生死':''].filter(Boolean).join(' · ');
   const timing=storyTimeNote(state,ctx.env?.world,floor)+(current?
     '\n排期参考 '+JSON.stringify(current)+'。只用于核对行动条件，不计入等待时长，不证明人物已经知情或行动。':'');
   if(ctx.publicOnly)return corrected(knowledgeView(state,floor).redact(timing+'\n'+opts.prompt,[]));
   const actor=opts.purpose?.startsWith('world-deep-actor:');
   const solo=actor?opts.purpose.slice(17):'';
   const macro=opts.purpose==='world-macro';
   const {p,env}=ctx;
   const audience=macro||['world-deep-synth','world-compactor'].includes(opts.purpose) ? [] :
     state.actors.filter(a=>actor?a.name===solo:ctx.names.includes(a.name)).map(a=>a.id);
   if(actor&&audience.length!==1)audience.length=0;
   const knowledge=knowledgeView(state,floor);
   // Check dynamic values before JSON encoding and clipping. Leave keys alone.
   const history=(rows,max)=>JSON.stringify(rows,(_key,v)=>
     typeof v==='string' ? knowledge.redact(v,audience) : v).slice(0,max);
  // A scheduling reason is never a grant. In a shared request require
  // the same original observation for every recipient, even for old mail.
  const prompts=[];
  if(audience.length)for(const [id,key] of ctx.triggers||[]){
    if(!audience.includes(id))continue;
    const seen=knowledge.shared(audience,key);
    if(!seen?.original||!audience.every(who=>{
      const at=knowledge.get(who,key)?.grant?.knownAtFloor;
      return Number.isSafeInteger(at)&&at>=0&&at<=floor;
    }))continue;
    if(!prompts.some(x=>x.id===key))prompts.push({id:key,text:narrativeText(seen)});
  }
  const reports=ctx.scoped&&(actor||['world-advance','world-actor-sim'].includes(opts.purpose))?ctx.reports?.(audience):null;
  const header=[
   (actor||['world-advance','world-actor-sim'].includes(opts.purpose))&&
     ctx.actions?.localNote?.(state,env,floor,knowledge,audience),
   (actor||['world-advance','world-actor-sim'].includes(opts.purpose))&&
     ctx.actions?.serviceNote?.(state,env,floor,knowledge,audience),
   (actor||['world-advance','world-actor-sim'].includes(opts.purpose))&&
     ctx.actions?.dailyNote?.(state,env,floor,knowledge,audience),
   (actor||['world-advance','world-actor-sim'].includes(opts.purpose))&&
     ctx.actions?.socialNote?.(state,env,floor,knowledge,audience,ctx),
   (actor||['world-advance','world-actor-sim'].includes(opts.purpose))&&
     ctx.actions?.growthNote?.(state,env,floor,knowledge,audience,ctx),
   reports?.length?'本人听到的说法，未经证实，不得据此认定事实。'+history(reports,800):'',
   prompts.length?'本轮可核对的已知记录，允许等待或自行解决。'+history(prompts,1600):'',
   ctx.daily?'【未被观测的人生】顺着各自的习惯、处境和旧经历，自己决定今天想做什么。可以做件小事、找熟人、独处或休息。无需围绕玩家，也不用给每个人安排任务。旧事只代表当时，共同入选不代表相识或此刻同场。拜访可以只做准备，别替另一人答应。相隔多年也只接眼前一件事，不补写整段人生。每人至多一件事，引用给出的依据编号。平静无事可返回空 events，同伴没有行动时用 decisions 说明等待。此次不另派任务、不传话，summary 和 publicRipple 留空。':'',
   '【当前存档硬边界】以玩家已经做过的事为准，原作后续只是可能性。不要泄露秘密、替玩家做决定、提前结算、改写变量或替原卡决定重大胜负。复杂战斗规则不完整时只描述准备和当前状态。',
   '当前环境 '+JSON.stringify({...env,...(current?{time:''}:{}),rules:actor||ctx.scoped?'':env.rules}),timing,
   '恋爱自主='+p.romance+'，允许改变原作关系='+p.mutable+'。既有恋情默认维持，单方面好感不算情侣。玩家关系只能由正文确认。尊重已有承诺，不得替玩家确认关系或改变保护规则。',
   '只使用当前视角有证据的信息，区分转述、亲历、推断与误传。禁止迎合背包和位置编造新闻。只有已送达的消息才算收到，不从待办推断谁已经知道。'+(actor?(ctx.indirect.includes(solo)?'本次只允许间接影响。':''):'间接影响限定 '+ctx.indirect.join('、')),
   '可在 JSON 根增加 decisions:[{who,action,reason,next,waitHours}]，主动等待填 action=wait 并说明原因，时间未知填0。可选 relations:[{who,target,status,evidence,breaksCanon}]，evidence 必须填双方已知且明确支持变化的事实编号。尊重承诺。失联、礼物、契约或好感不能推出恋爱或变心。只记录有依据的经历，允许平静生活，不补造旧怨、感情试探或相遇。',
   ctx.background?.(opts.purpose,env),
   ctx.actions?.hint,
   '允许平静生活和自然收尾。没有独立依据时不增加危机或意外转折。需要求助时先考虑本人和他人能否解决。仅在原有事实明确说明为何找玩家时，才可在 signals 的单项里附 request（事实中原有的事项短语）和 basisFactId，text 包含同一短语。只表达意愿，不代替玩家答复。',
   (actor||['world-advance','world-actor-sim'].includes(opts.purpose))&&audience.length===1?ctx.actions?.returnContext?.(state,state.actors.find(a=>a.id===audience[0]),env.world,floor,knowledge):'',
   actor?'需要立即私下联系时，messageTo 也须附同一渠道和依据，不得传递未核实的秘密。':'',
   '仅有可见后果时补 signals:[{source,where,channel,text,evidence,routeFactId}]，where 填实际到达地点，延迟以通信依据中的剧情时长为准。渠道限定为环境、当面、口信、公告、信件、传闻，其他渠道只有在原作设定支持时才能使用。summary 仅写可见后果，机密不写入摘要。',
   'decisions 仅用已知事实编号，前提或最早行动约定填 needsFactId，next 只写行动原词。已解决填 resolvedByFactId，共同公开日常填 routineFactId。仅截止填 deadlineFactId 和剧情小时 deadlineHour。seeking 填所寻原名。无据省略。',
   '有依赖时写 dependsOn 数组，填写本轮必须先成功的角色名。完全独立写空数组。每个事件只引用本人已知的事实编号，单项用 basisFactId。多项用 basisGroups 二维数组，组内全部必需，各组可独立成立。没有可靠依据时不要编造编号。不要假设其他人已经行动。',
   !actor&&!macro&&!ctx.scoped?'有证据的待办及人物变化 '+history([l.tasks.filter(t=>t.world===env.world&&audience.includes(t.id)&&!ctx.starts?.held(state.actors.find(a=>a.id===t.id)?.name)).slice(-10).map(({heldCue,...task})=>task),l.seen.filter(r=>audience.length&&state.facts.some(f=>f.id===r.evidence&&!f.isFalse&&!f.retracted&&!f.pendingHistory&&knowledge.shared(audience,f.id)?.original)).slice(-6)],1100):actor?'仅扮演 '+solo:'',
   ctx.scoped&&!ctx.daily&&!macro&&audience.length===1?'本人下一步 '+history(l.tasks.filter(t=>t.world===env.world&&audience.includes(t.id)&&!ctx.starts?.held(state.actors.find(a=>a.id===t.id)?.name)).map(({next,goal})=>({next,goal})),400):'',
   ctx.isolated?'仅处理个人私下行动。不得向他人、宏观事件、公开摘要或后续线索透露内容。':'',
   !actor&&!macro&&!ctx.scoped?'只读历史，不能当作角色知识 '+history((state.tableRecords||[]).slice(-5),850):'',
   macro?ctx.actions?.reference(state,(s,n)=>knowledge.redact(s,[]).slice(0,n)):'',
   macro||merge?'宏观结算必须返回 resolved:[{id,outcome,conditionsMet:true,timeBasis,evidence,intervention,considered:true,isPublic}]。核对玩家、NPC干预与时间，不足时保留。事件推进附 evidence 和 timeBasis。已登记干预 '+history((state.macroWorld?.events||[]).filter(e=>e.world?e.world===env.world:!env.locked).map(e=>[e.id,e.interventions]),600):'',
   merge?'本次同时处理既有宏观局势，放在独立 macro:{events:[],resolved:[],ripples:[]}，不得另行请求。'+history((state.macroWorld?.events||[]).map(({id,title,region,stage,maxStage,summary})=>({id,title,region,stage,maxStage,summary})),1400):''
  ].filter(Boolean).join('\n');
   const daily=ctx.daily?'\n本轮只提交个人事件、已有依据的关系变化或等待。不要填写 spreads、next、消息和公开摘要。可引用的经历编号 '+JSON.stringify([...ctx.dailyEvidence]):'';
   return corrected(knowledge.redact(header+'\n'+opts.prompt+daily,audience));
 };
 if(reserve)provider.reserve=steps=>reserve(steps.map(opts=>({...opts,prompt:format(opts)})));
 const checkedReply=async opts=>{
   const actor=opts.purpose?.startsWith('world-deep-actor:');
   const macro=opts.purpose==='world-macro';
   const result=await complete({...opts,prompt:format(opts)});
  if(result.ok===false||result.incomplete||result.truncated||
     (result.finishReason&&!/^(stop|end_turn|stop_sequence|completed|complete|eos|eos_token|end)$/i.test(result.finishReason)))throw Error('推演回执不完整');
  if(!result.text)throw Error('推演返回为空，本次停止');
  const text=String(result.text).trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i,'$1');
  let obj;
  try{obj=JSON.parse(text)}catch{throw Error('推演返回未形成单个完整 JSON，停止本周期')}
  if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error('推演返回格式错误');
  // Validate before applying policy. Filtering may itself create empty arrays.
  const purpose=opts.purpose||'';
  const arrayKeys=purpose==='world-director'?['focusActors']:purpose==='world-deep-director'?['cast']:
    macro?['events','resolved','ripples']:actor||purpose==='world-advance'||purpose==='world-actor-sim'?['events']:[];
  if(arrayKeys.length&&(!arrayKeys.some(k=>Array.isArray(obj[k]))||
    arrayKeys.some(k=>k in obj&&!Array.isArray(obj[k]))))throw Error('推演回执缺少必要字段');
  const named=v=>typeof v==='string'&&!!v.trim();
  if(purpose==='world-director'&&!obj.focusActors.every(named)||
     purpose==='world-deep-director'&&!obj.cast.every(x=>named(x?.who)))throw Error('选角字段格式错误');
  for(const field of ['decisions','relations','signals','actorGoals','profileShifts','arcUpdates','newArcs','moves','spreads','messageTo']){
    if(field in obj&&(!Array.isArray(obj[field])||obj[field].some(x=>!x||typeof x!=='object'||Array.isArray(x))))
      throw Error('回复字段类型不完整');
  }
  if(actor||purpose==='world-advance'||purpose==='world-actor-sim'){
    if(obj.events.some(e=>!e||typeof e.what!=='string'||!e.what.trim()||
      (!actor&&(typeof e.who!=='string'||!e.who.trim()))))throw Error('行动记录缺少必要字段');
  }
   const action=actor||purpose==='world-advance'||purpose==='world-actor-sim';
   if(ctx.correct&&ctx.correct(text)!==text)throw Error('回复包含已更正的旧说法，未采纳');
   const sub=obj.macro;delete obj.macro;
   if(ctx.daily){
     // Only the social gate can add a peer as witness after verifying a
     // meeting. No free-form public summary of a private daily action.
     if(purpose!=='world-advance'||new Set(obj.events.map(e=>e.who)).size!==obj.events.length)
       throw Error('自主日常每人最多一件事');
     for(const e of obj.events){
       e.witnesses=[e.who];
       delete e.visibleClue;
     }
     // This single call has no messenger or task-planning stage. Accept a
     // deliberate pause, never an unsolicited relay or a billable next job.
     const decisions=(obj.decisions||[]).filter(d=>d.action==='wait'&&ctx.names.includes(d.who))
       .map(({who,reason,waitHours})=>({who,reason,waitHours,action:'wait'}));
     const relations=(obj.relations||[]).filter(d=>ctx.names.includes(d.target)&&
       ctx.dailyEvidence?.has(d.evidence)&&(!d.basisFactId||ctx.dailyEvidence.has(d.basisFactId)));
     obj={events:obj.events,decisions,relations};
   }
   if(ctx.isolated){
     const summaryPresent=typeof obj.summary==='string';
     for(const key of ['summary','worldDigest','publicRipple','publicRipples','newArcs','arcUpdates','signals','messageTo','approachCue','rippleHint','interactions','relations'])delete obj[key];
     if(purpose==='world-deep-synth'&&summaryPresent)obj.summary='';
     if(action){
       if(obj.spreads?.length)throw Error('私下行动不能直接传播');
       for(const e of obj.events){e.isSecret=true;e.witnesses=[e.who||ctx.names[0]];delete e.visibleClue}
     }
   }
   const review=()=>({...ctx,state,knowledge:knowledgeView(state,floor),floor,duration:durationMs,channelAllowed});
   if(!action){
     ctx.actions?.screenExtras?.(obj,false);
     if(ctx.actions&&purpose==='world-deep-director')obj.interactions=ctx.actions.contacts(obj.interactions,review());
     // No planning, compression, macro or summary reply may write actor state.
     delete obj.relations;delete obj.signals;delete obj.decisions;
     if(purpose==='world-compactor'&&typeof obj.worldDigest!=='string'&&!Array.isArray(obj.arcSummaries))
       throw Error('整理回复结构不完整');
     if(purpose==='world-deep-synth'&&typeof obj.summary!=='string'&&!Array.isArray(obj.publicRipples))
       throw Error('汇总回复结构不完整');
     const growthGate=(purpose==='world-director'||purpose==='world-deep-director')?
       ctx.actions?.validateGrowth?.(obj,review(),purpose):null;
     const checked=guardOutput(obj,ctx,state,floor,purpose);
     // A blocked proposal is replaced with empty arrays. Keep that case
     // distinct from a director who actually returned an empty list.
     return {...result,text:JSON.stringify(checked),policyBlocked:checked!==obj||!!growthGate?.partial,rulings:macro?ctx.rulings:undefined,...(growthGate?{growthGate}:{})};
   }
   const allowed=actor?[purpose.slice(17)]:opts.cast||ctx.names;
   const scope={...ctx,names:allowed};
   if(obj.events.some(e=>e.who&&!allowed.includes(e.who)))throw Error('演绎包含未选中的角色');
   if(ctx.publicOnly) {
     if(obj.events.some(e=>e.isSecret||e.dependsOn?.length||e.where||e.witnesses?.some?.(n=>n!==e.who)||
         state.actors.some(other=>other.name&&other.name!==e.who&&e.what.includes(other.name))))
       throw Error('日常任务出现共享范围以外的结果');
     obj={events:obj.events.map(e=>({who:e.who,what:e.what,witnesses:[e.who],basisFactId:ctx.routine?.get(e.who)})),
       decisions:(Array.isArray(obj.decisions)?obj.decisions:[]).filter(x=>x?.action==='wait')
         .map(({who,action,reason})=>({who,action,reason}))};
   }
   // Run validation without changing the draft. Signals, relationships, task
   // hints and the merged macro are admitted only for a completed action.
   const gate=ctx.actions?.inspect(obj,{...review(),socialCast:opts.cast||ctx.names,names:allowed,solo:actor?purpose.slice(17):''},purpose,t=>restriction(t,scope));
   const temp={...l,tasks:[],seen:[],signals:[],review:[],audit:{...l.audit,blocked:[]}};
   const checked=guardOutput(obj,scope,{...state,living:temp},floor,purpose);
   if(temp.audit.blocked.length)throw Error('行动违反当前存档保护规则');
   const acceptPolicy=(names,partial=false)=>{
     const keep=(field,predicate)=>Array.isArray(checked[field])?checked[field].filter(predicate):[];
     const safe={...checked,decisions:keep('decisions',d=>names.includes(d?.who)),
       relations:keep('relations',d=>!partial&&names.includes(d?.who)),
       signals:keep('signals',d=>!partial&&names.includes(d?.source))};
     // The graph may now include the events. Only apply policy-owned fields.
     guardOutput({...safe,events:[]},{...ctx,names},state,floor,purpose);
     if(temp.audit.privateFloor===floor)l.audit.privateFloor=floor;
     if(merge&&!partial){
       ctx.acted=names;
       if(sub&&typeof sub==='object')ctx.actions?.screenExtras?.(sub,false);
       if(sub&&typeof sub==='object'&&!Array.isArray(sub)&&
          ['events','resolved','ripples'].some(k=>Array.isArray(sub[k]))&&
          ['events','resolved','ripples'].every(k=>!(k in sub)||Array.isArray(sub[k])))
         ctx.merged=guardOutput(sub,ctx,state,floor,'world-macro');
       else ctx.macroFailed=true;
     }
   };
   return {...result,text:JSON.stringify(checked),acceptPolicy,gate};
 };
 provider.complete=async opts=>{
   try {return await checkedReply(opts)}
   catch(e){
     provider.meter?.trace?.fail(e);
     throw e;
   }
 };
}
export function readingPolicy(state,p,user,actions,chat=[]){
 const boundary=state.living?.boundary;
 return {...boundary,p,actions,reading:true,protectedList:actions?.relationships?.(state,p,user,chat.length?chat.length-1:Infinity,chat).protectedList??boundary?.protectedList??[]};
}
export function readySignals(state,p,chat,place,present=[],actions,user,invites=false){
 const l=life(state),ctx=readingPolicy(state,p,user,actions,chat);
 if(!ctx.env||p.parallel==='native')return [];
 const current=environment([],chat,p),zone=current.world==='当前世界'?ctx.env.world:current.world;
 const location=current.place||place;
 return l.signals.filter(x=>!!x.request===invites&&!x.delivered&&x.world===zone&&
  (actions?actions.signalReady(state,x,chat.length-1):!x.delay&&!x.delayMs&&x.floor<chat.length)&&
  !restriction(x.source+x.text,ctx)&&channelAllowed(x.channel,ctx.env)&&
  (location&&x.where===location||!ctx.env.locked&&['手机','星际通讯','传讯魔法'].includes(x.channel))&&
  (x.channel!=='当面'||present.includes(x.source))).slice(0,3);
}
export function visiblePack(state,p,chat,place,present,echo,feed,max,actions,user,scene,guide=null){
 const l=life(state),ctx=readingPolicy(state,p,user,actions,chat);
 const knowledge=knowledgeView(state);
 const audience=state.actors.filter(a=>present.includes(a.name)).map(a=>a.id);
 const signals=readySignals(state,p,chat,place,present,actions,user).filter(x=>
   (!scene||scene.clean(x.text))&&knowledge.redact(x.text,audience)===x.text && knowledge.redact(x.source,audience)===x.source);
 const seen=new Set(),candidates=[],out=[];
 for(const line of [...signals.map(x=>'来自'+x.source+'的'+x.channel+'（可自然体现）：'+x.text),...echo.split('\n'),...feed.split('\n')]){
   const k=line.replace(/[\s，。；、,.【】\-]/g,'');
   if(!k||seen.has(k)||ctx.env&&restriction(line,ctx))continue;
   if(state.facts.some(f=>f.isSecret&&f.content&&line.includes(f.content)))continue;
   seen.add(k);candidates.push(line);
 }
 let ordered=candidates;
 if(typeof guide==='function'&&candidates.length){
   try{
     const guided=guide(candidates,{protectedList:ctx.protectedList,protectionActive:p.protect!==false});
     if(Array.isArray(guided)){
       const allowed=new Set(candidates);
       ordered=guided.filter(line=>allowed.has(line));
     }
   }catch{ ordered=candidates; }
 }
 let total=0;
 for(const line of ordered){
   if(total+line.length+1>max)continue;
   out.push(line);total+=line.length+1;
 }
 l.audit.injected=total;delete l.audit.preview;
 if(scene)scene.rows=signals.filter(x=>out.includes('来自'+x.source+'的'+x.channel+'（可自然体现）：'+x.text));
 return out.join('\n');
}
