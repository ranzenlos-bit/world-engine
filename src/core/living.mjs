// Chat-local policy and evidence. No storage outside the current conversation.
export function preferences(store){
 return store.livingPrefs ||= {romance:true,protect:true,mutable:true,parallel:'coop',lock:'auto',warm:false,allow:'',protected:'',world:'',ratio:0,genre:'auto',scope:'auto',historyOnly:false};
}
export function life(state){
 return state.living ||= {tasks:[],signals:[],contacts:[],worlds:[],review:[],history:[],seen:[],audit:{}};
}
const names=s=>String(s||'').split(/[、,，\n]/).map(x=>x.trim()).filter(Boolean);
const uniq=a=>[...new Set(a)];
const cut=(s,n=100)=>String(s??'').trim().slice(0,n);
export function parallelFloor(m){return /^\s*<WorldEvent>[\s\S]*<\/WorldEvent>\s*$/i.test(m?.mes||m?.content||'')}
export function cleanBooks(books){
 return (books||[]).map(b=>({...b,entries:Object.values(b?.entries||{}).filter(x=>x&&x.disable!==true&&x.enabled!==false&&!x.disabled)}));
}
function field(o,pattern,level=0){
 if(!o||typeof o!=='object'||level>3)return '';
 for(const [k,v] of Object.entries(o).slice(0,80)){
  if(pattern.test(k)&&['string','number','boolean'].includes(typeof v))return cut(v,64);
 }
 for(const v of Object.values(o).slice(0,80)){const hit=field(v,pattern,level+1);if(hit)return hit}
 return '';
}
export function environment(books,chat,p){
 const variables=chat.slice(-12).reverse().map(m=>m.extra?.variables||m.variables||m.extra?.stat_data).filter(Boolean);
 const latest=re=>variables.map(x=>field(x,re)).find(Boolean)||'';
 const zone=latest(/^(当前副本|副本名称|所在世界|当前世界|副本名)$/);
 const lock=latest(/^(副本锁|locked|副本状态|当前阶段|任务阶段)$/i);
 const place=latest(/^(地点|当前地点|所在地点|当前位置|location)$/i);
 const time=latest(/^(当前时间|世界时间|时间|日期|time)$/i);
 const rules=cleanBooks(books).flatMap(b=>b.entries).filter(x=>/规则|协议|时间流速|结算|副本|原作|通讯|通信|保密|战斗/.test(x.comment||x.name||''));
 const snippets=rules.map(x=>cut(x.comment||x.name,36)+' '+cut(x.content,550));
 const all=snippets.join('\n');
 const ratio=all.match(/副本.{0,10}?(\d+)小时[^\n]{0,22}?(?:现实|外界).{0,8}?(\d+)小时/);
 const world=p.world||zone||'当前世界';
 const active=!!zone&&!/^(无|现实|现实世界|大厅|主城|未进入|none)$/.test(zone);
 const locked=p.lock==='on'||p.lock!=='off'&&(!/^(false|已结束|已离开|否)$/.test(lock)&&(active||!!lock||!!p.world&&/副本/.test(p.world)||/副本/.test(all)&&!zone));
 const genre=p.genre!=='auto'?p.genre:/传讯魔法|魔法|公会|骑士/.test(all)?'fantasy':/手机|电话|互联网/.test(all)?'modern':/星舰|星际/.test(all)?'space':'local';
 const hard=/战斗协议|骰池|伤害公式|回合制|战斗结算/.test(all);
 return {world,place,time,locked,genre,hard,stage:lock,ratio:Math.max(0,Number(p.ratio)||(ratio?Number(ratio[1])/Number(ratio[2]):0))||0,
  rules:snippets.sort((a,b)=>Number(/结算|协议|流速/.test(b))-Number(/结算|协议|流速/.test(a))).slice(0,6).join('\n').slice(0,2400)};
}
export function remember(state,floor){
 const l=life(state);
 if(l.history.at(-1)?.floor===floor)return;
 const {history,audit,review,...data}=l;
 history.push({floor,data:JSON.parse(JSON.stringify(data)),actors:state.actors.map(a=>[a.id,a.place,a.goal,a.lastSimFloor]),arcs:JSON.parse(JSON.stringify(state.arcs||[])),digest:state.worldDigest});
 if(history.length>12)history.shift();
}
export function rewindLiving(state,hit){
 const l=state.living;if(!l)return false;
 const i=l.history.findIndex(x=>hit(x.floor));
 if(i>=0){
  const prev=l.history[i];Object.assign(l,prev.data);l.history.length=i;
  for(const [id,place,goal,last] of prev.actors){const a=state.actors.find(x=>x.id===id);if(a)Object.assign(a,{place,goal,lastSimFloor:last})}
  state.arcs=prev.arcs;state.worldDigest=prev.digest;
 }
 for(const k of ['contacts','signals','review','seen','tasks'])l[k]=l[k].filter(x=>!hit(x.floor));
 l.audit={};return i>=0;
}
export function advanceClocks(l,env,elapsed,floor){
 const w=l.worlds.find(x=>x.name===env.world)||{name:env.world,hours:0};
 if(!l.worlds.includes(w))l.worlds.push(w);
 if(w.floor!==undefined&&w.floor>=floor)return w;
 const m=String(elapsed||'').match(/^(?:经过|流逝|\+)?\s*(\d+(?:\.\d+)?)\s*(分钟|小时|天|日|周)$/);
 if(m){
  const hours=Number(m[1])*({分钟:1/60,小时:1,天:24,日:24,周:168})[m[2]];
  w.hours+=hours;
  if(env.locked&&env.ratio>0)w.outsideHours=(w.outsideHours||0)+hours/env.ratio;
 }
 w.floor=floor;w.time=env.time||w.time;w.place=env.place||w.place;return w;
}
export function noteContact(state,chat,floor,user){
 const l=life(state),m=chat[floor];if(!m||parallelFloor(m)||m.is_user||m.is_system)return;
 const msg=String(m.mes||'').replace(/<ep_delta>[\s\S]*?<\/ep_delta>/gi,'');
 const player=state.actors.find(x=>x.name===user)?.id;
 for(const a of state.actors){
  if(a.name===user||!a.name||!msg.includes(a.name))continue;
  const paired=state.facts.some(f=>f.floor===floor&&f.origin!=='sim'&&player&&
    [a.id,player].every(id=>state.grants.some(g=>g.factId===f.id&&g.actorId===id&&['ACTOR','WITNESS'].includes(g.sourceType))));
  const evidence=msg.split(/[。！？\n]/).find(x=>x.includes(a.name)&&/(当面|握手|见面|对视|向你|对你|你与|你和|你面前|回复你|给你回|通话|互发|与你交谈|与你对话|相遇|正式交往|成为恋人)/.test(x)&&!/(听说|提到|想象|并未|没有|假如|如果)/.test(x));
  if((paired||evidence)&&!l.contacts.some(x=>x.id===a.id))l.contacts.push({id:a.id,floor,source:paired?'共同亲历':'见面或通信'});
 }
}
function hasContact(state,a,chat,user){
 const l=life(state);
 if(l.contacts.some(x=>x.id===a.id))return true;
 // Older saves do not carry contacts. Only use foreground evidence.
 if(a.lastSeenFloor===0&&!a.fromWorldbook&&!a.fromTable&&!a.fromLlm&&a.goal)return true;
 const recent=chat.slice(-30);
 if(recent.some(m=>!m.is_user&&!m.is_system&&!parallelFloor(m)&&String(m.mes||'').split(/[。！？\n]/).some(x=>x.includes(a.name)&&/(互相|与.{0,12}通话|回复你|当面|你和|你与|与你|你面前|见到|碰面|握手)/.test(x)&&!/(听说|提到|想象|没有|如果)/.test(x))))return true;
 const player=state.actors.find(x=>x.name===user)?.id;
 return !!player&&state.facts.some(f=>f.origin!=='sim'&&[a.id,player].every(id=>state.grants.some(g=>g.factId===f.id&&g.actorId===id&&['ACTOR','WITNESS'].includes(g.sourceType))));
}
export function choose(state,p,pool,chat,user,env,floor){
 const l=life(state),allow=names(p.allow);
 const parallel=chat.slice(-8).filter(parallelFloor).map(m=>m.mes).join('\n');
 const decisions=[],selected=[];
 for(const x of pool){
  const a=x.actor;
  const agreement=chat.slice(-16).some(m=>!m.is_user&&!m.is_system&&!parallelFloor(m)&&String(m.mes||'').split(/[。！？\n]/).some(v=>v.includes(a.name)&&/约好|约定|承诺|答应/.test(v)&&!/听说|提到|如果/.test(v)));
  const goal=a.goal||(agreement?'履行近期约定':'')||state.arcs?.find(y=>y.status==='active'&&y.actors?.includes(a.id))?.nextHook;
  const known=hasContact(state,a,chat,user);
  const permit=allow.includes(a.name);
  const clue=state.facts.slice(-20).find(f=>!f.isFalse&&f.origin!=='sim'&&f.content?.includes(a.name)&&/命令|委托|安排|指使|追查|派遣|资助|下令/.test(f.content));
  const indirect=!known&&!permit&&p.warm&&!!clue;
  let task=l.tasks.find(t=>t.id===a.id&&t.world===env.world);
  const other=env.locked&&l.tasks.some(t=>t.id===a.id&&t.world!==env.world)&&!task;
  let reason='';
  if(p.parallel==='native')reason='原卡优先';
  else if(p.parallel!=='off'&&parallel.includes(a.name))reason='同期平行事件';
  else if(other&&!permit)reason='其他世界角色';
  else if(!(known||permit||indirect))reason='只有设定或提及';
  else if(!goal&&!permit&&!clue&&!task?.next&&!state.facts.slice(-8).some(f=>f.origin!=='sim'&&f.entities?.includes(a.id)&&/答应|约定|承诺|期限|追查|危机|联系/.test(f.content)))reason='无待办或行动条件';
  else if(task?.after&&task.after>(l.worlds.find(w=>w.name===env.world)?.hours||0))reason='剧情时间未到';
  if(!reason){
   if(!task){task={id:a.id,world:env.world,floor,miss:0};l.tasks.push(task)}
   task.goal=cut(goal||clue?.content||task.next||'核对当前待办');
   selected.push({...x,task,indirect,score:x.score+Math.min(task.miss,5)*3,reasons:[...x.reasons,indirect?'限间接影响':permit?'指定':'熟人',task.goal]});
  }
  decisions.push(a.name+' · '+(reason||task.goal)+(task?.miss>=3?'（积压）':''));
 }
 l.audit={floor,world:env.world,locked:env.locked,decisions:decisions.slice(0,30),blocked:[]};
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
 if(env.locked&&/通关|主线.{0,6}(完成|失败)|完成主线|任务结算|副本结算|解锁下一|发放.{0,8}奖励|获得.{0,8}(经验值|积分奖励)|返回主城|强制回归|下一副本|跨界传|跨世界联/.test(text))return '副本结算权';
 if(/永久死亡|角色死亡|主角死亡|玩家死亡|彻底覆灭|抹杀玩家|幕后身份曝光|揭露.{0,6}幕后/.test(text)||env.hard&&/击杀|阵亡|战死|团灭|斩杀|战斗胜利|击败|战斗结算|扣除.{0,8}(点|HP)/i.test(text))return '重大裁定须正文确认';
 if(indirect.some(n=>text.includes(n))&&/现身|登场|见面|面见|直接联系|找到玩家|揭露身份/.test(text))return '暖场禁止直接登场';
 if(!p.romance&&/坠入爱河|开始交往|成为恋人|求婚|订婚|恋爱|结婚|表白|相爱/.test(text))return '关闭自主恋爱';
 if(!p.mutable&&/分手|离婚|分道扬镳|解除婚约|背叛感情|移情别恋/.test(text))return '原作关系锁定';
 if(p.protect&&protectedList.some(n=>text.includes(n))&&/出轨|背叛|移情|分手|离婚|劈腿|私奔|另结新欢|爱上|订婚|结婚|成为恋人|开始交往|解除婚约/.test(text))return '玩家感情保护';
 return '';
}

export function channelAllowed(channel,env){
 if(channel==='手机')return env.genre==='modern';
 if(channel==='星际通讯')return env.genre==='space';
 if(channel==='传讯魔法')return env.genre==='fantasy'&&env.rules.includes('传讯');
 return ['环境','当面','口信','公告','信件','传闻'].includes(channel);
}
export function policyContext(state,p,env,candidates,user){
 const l=life(state);
 const ctx={p,env,user,protectedList:protectedNames(state,p,user),indirect:candidates.filter(x=>x.indirect).map(x=>x.actor.name),names:candidates.map(x=>x.actor.name)};
 l.boundary={env:{...env,rules:cut(env.rules,400)},protectedList:ctx.protectedList,indirect:ctx.indirect};
 return ctx;
}
export function guardOutput(obj,ctx,state,floor,purpose){
 const l=life(state),solo=purpose.startsWith('world-deep-actor:')?purpose.slice(17):'';
 const affected=JSON.stringify(obj);
 let reason=restriction(solo+affected,ctx);
 if(!reason&&purpose!=='world-macro'&&Array.isArray(obj.events)&&obj.events.some(e=>e?.who&&!ctx.names.includes(e.who)))reason='未授权选角';
 if(!reason&&ctx.env.locked&&obj.events?.some?.(e=>e?.world&&e.world!==ctx.env.world))reason='跨世界行动';
 if(!reason&&Array.isArray(obj.relations)){
  for(const change of obj.relations){
   if(!change?.who||!change?.target||!change?.evidence||!ctx.names.includes(change.who)||
     !ctx.p.romance||!ctx.p.mutable&&change.breaksCanon||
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
    if(ctx.env.locked&&(!e.world||e.world!==ctx.env.world))return false;
    return !e.interventions?.length||r.considered===true;
  });
  obj.events=(Array.isArray(obj.events)?obj.events:[]).filter(e=>{
    const prior=entries.find(a=>a.id===e?.id||a.title===e?.title);
    return e&&(!prior?.world||prior.world===ctx.env.world)&&(!prior||Number(e.stage)<=prior.stage||e.timeBasis&&e.evidence);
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
    task.reason=cut(d.reason);task.next=cut(d.next);task.after=(l.worlds.find(x=>x.name===task.world)?.hours||0)+Math.max(0,Math.min(720,Number(d.waitHours)||0));
   }
 }
 if(Array.isArray(obj.relations))for(const d of obj.relations){
   if(d.who&&d.target&&d.status&&d.evidence){
    l.seen.push({floor,who:cut(d.who),target:cut(d.target),status:cut(d.status),evidence:cut(d.evidence)});
    l.seen=l.seen.slice(-40);
   }
 }
 if(Array.isArray(obj.signals))for(const v of obj.signals){
   if(!v?.text||!ctx.names.includes(v.source)||!v.source||!v.evidence||!v.where||!channelAllowed(v.channel,ctx.env)||v.isSecret||obj.events?.some?.(e=>e.isSecret)||ctx.indirect.includes(v.source)&&v.channel==='当面')continue;
   if(l.signals.some(x=>x.text===cut(v.text,180)))continue;
   l.signals.push({floor,source:cut(v.source,40),channel:v.channel,text:cut(v.text,180),where:cut(v.where,48),world:ctx.env.world,evidence:cut(v.evidence),delay:Math.min(30,Math.max(0,+v.delay||0))});
   l.signals=l.signals.slice(-48);
 }
 return obj;
}
export function wrapPolicy(provider,state,ctx,floor,merge){
 const complete=provider.complete.bind(provider),l=life(state);
 provider.complete=async opts=>{
  const actor=opts.purpose?.startsWith('world-deep-actor:');
  const solo=actor?opts.purpose.split(':')[1]:'';
  const macro=opts.purpose==='world-macro';
  const {p,env}=ctx;
  const header=[
   '【当前存档硬边界】原作未来仅为可能；玩家已发生行动优先。不得越权揭密、操控玩家、提前结算任务、改写变量或替原卡裁定重大胜负。复杂战斗规则不充分时只推进准备和对峙。',
   '当前环境 '+JSON.stringify({...env,rules:actor?'':env.rules}),
   '恋爱自主='+p.romance+'，允许改变原作关系='+p.mutable+'。既有恋情默认维持，单方面好感不算情侣。玩家关系只能由正文确认。受保护角色不得背叛或被强制分手 '+(p.protect?ctx.protectedList.join('、'):'无')+'。不得通过传闻规避。',
   '只使用当前视角有证据的信息，区分耳闻、亲历、推断与误传。禁止迎合背包和位置编造新闻。只有明确因果才推进。间接影响限定 '+ctx.indirect.join('、'),
   '可在原 JSON 根增加 decisions:[{who,reason,next,waitHours}]，候选逐人说明行动或等待理由，时间未知填0。可选 relations:[{who,target,status,evidence,breaksCanon}]，禁止无依据感情变化。',
   '仅有可见后果时补 signals:[{source,where,channel,text,evidence,delay}]，where 填实际到达地点，delay 为延迟楼数。渠道限定为环境、当面、口信、公告、信件、传闻，手机和魔法须有设定支持。summary 仅写可见后果，机密不写入摘要。',
   !actor?'有证据的待办及人物变化 '+JSON.stringify([l.tasks.filter(t=>t.world===env.world).slice(-10),l.seen.slice(-6)]).slice(0,1100):'仅扮演 '+solo,
   !actor?'只读历史，不能当作角色知识 '+JSON.stringify((state.tableRecords||[]).slice(-5)).slice(0,850):'',
   macro||merge?'宏观结算必须返回 resolved:[{id,outcome,conditionsMet:true,timeBasis,evidence,intervention,considered:true,isPublic}]。核对玩家、NPC干预与时间，不足时保留。事件推进附 evidence 和 timeBasis。已登记干预 '+JSON.stringify((state.macroWorld?.events||[]).map(e=>[e.id,e.interventions])).slice(0,600):'',
   merge?'本次同时处理既有宏观局势，放在独立 macro:{events:[],resolved:[],ripples:[]}，不得另行请求。'+JSON.stringify(state.macroWorld?.events||[]).slice(0,1400):''
  ].filter(Boolean).join('\n');
  const result=await complete({...opts,prompt:header+'\n'+opts.prompt});
  if(!result.text)throw Error('推演返回为空，本次停止');
  const text=String(result.text),start=text.indexOf('{'),end=text.lastIndexOf('}');
  let obj;
  try{obj=JSON.parse(text.slice(start,end+1))}catch{throw Error('推演返回未形成完整 JSON，停止本周期')}
  if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error('推演返回格式错误');
  const sub=obj.macro;delete obj.macro;
  if(merge&&sub&&typeof sub==='object'&&!Array.isArray(sub))ctx.merged=guardOutput(sub,ctx,state,floor,'world-macro');
  return {...result,text:JSON.stringify(guardOutput(obj,ctx,state,floor,opts.purpose||''))};
 };
}
export function readySignals(state,p,chat,place,present=[]){
 const l=life(state),ctx={...l.boundary,p};
 if(!ctx.env||p.parallel==='native')return [];
 const current=environment([],chat,p),zone=current.world==='当前世界'?ctx.env.world:current.world;
 const location=current.place||place;
 return l.signals.filter(x=>!x.delivered&&x.world===zone&&x.floor+x.delay<chat.length&&
  !restriction(x.source+x.text,ctx)&&channelAllowed(x.channel,ctx.env)&&
  (location&&x.where===location||!ctx.env.locked&&['手机','星际通讯','传讯魔法'].includes(x.channel))&&
  (x.channel!=='当面'||present.includes(x.source))).slice(0,3);
}
export function visiblePack(state,p,chat,place,present,echo,feed,max){
 const l=life(state),ctx={...l.boundary,p};
 const signals=readySignals(state,p,chat,place,present);
 const seen=new Set(),out=[];
 let total=0;
 for(const line of [...signals.map(x=>'来自'+x.source+'的'+x.channel+'（可自然体现）：'+x.text),...echo.split('\n'),...feed.split('\n')]){
   const k=line.replace(/[\s，。；、,.【】\-]/g,'');
   if(!k||seen.has(k)||ctx.env&&restriction(line,ctx)||total+line.length+1>max)continue;
   if(state.facts.some(f=>f.isSecret&&f.content&&line.includes(f.content)))continue;
   seen.add(k);out.push(line);total+=line.length+1;
 }
 l.audit.injected=total;l.audit.preview=out.join('\n').slice(0,1000);
 l.audit.pending=signals.filter(x=>out.some(t=>t.includes(x.text))).map(x=>x.text);
 return out.join('\n');
}
