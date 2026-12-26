// A requested shot only affects this generation. It never moves an actor,
// records an encounter, or grants any fact. World cards only.
const safeName=n=>typeof n==='string' && n.length>0 && n.length<=48 && !/[\r\n<>【】{}|]/u.test(n);
const unique=a=>[...new Set(a)];
const numbers=['零','一','二','三','四','五','六','七','八','九','十'];
const simple=s=>String(s||'').trim().replace(/^【本轮用户输入】/u,'').trim();
const stop=/^(?:的(?:下一步|行动|经历|救援|后续|反应|视角|镜头|特写|故事|剧情|情况|一段|一小段|内心|决定|顾虑|进展|选择|动向|动作|处境|部分|场景|独白|心理|回忆)|各自|分别|每人|每个|依次|逐一|一个|一段|一小段|单独|独自|这边|那边|这一线|那条线|视角|特写|镜头|线索|的各自|$)/u;

export function requestedView(state,base,turn,user,floor){
 if(base?.kind!=='present'||base.skipped||base.provisional||!turn||!Number.isSafeInteger(floor)||floor<0)return base;
 const line=simple(turn).replace(/^<本轮用户输入>([^<>]*)<\/本轮用户输入>$/u,'$1').trim();
 if(!line||line.length>380||/[“”「」『』"'<>?!？\n]|不要|(?<!分)别写|取消|不用|如果|假如|举例|假设|例如|除非|是否|能否|讨论模式|复述|转述|改写前文|不是|暂不|不要切|别切|无需|想象中/u.test(line))return base;
 // Only affirmative directions at the beginning. A second unparsed instruction
 // must never accidentally narrow a group to its first named character.
 const head=line.replace(/^(?:请|现在|接着|接下来|下(?:一|个)段|本轮|这(?:一)?段|然后|继续)[，,：:\s]*/u,'').replace(/[。！\s]+$/u,'');
 if(/[。！？；;\n]/u.test(head)||!/(?:视角|镜头|画面|分头|特写|切回|切到|转到|单独|分别|逐一|轮流|分开|依次|各自|只写|只看|只跟|只描|分镜)/u.test(head))return base;
 const people=state.actors||[];
 const byId=new Map(people.map(a=>[a.id,a]));
 const valid=a=>a&&safeName(a.name)&&a.name!==user&&!(a.aliases||[]).includes(user)&&
    a.alive!==false&&!a.ignored&&!(a.lastSeenFloor>floor)&&
    !a.identities?.some(v=>v?.isPublic===false)&&
    !(a.moveSources||[]).some(m=>m.floor>floor);
 const names=new Map();
 for(const a of people)for(const n of unique([a.name,...(a.aliases||[])])){
   if(!safeName(n))continue;
   names.set(n,names.has(n)&&names.get(n)!==a?null:a);
 }
 const start=[...names.keys()].sort((a,b)=>b.length-a.length);
 const place=(s)=>{
   const ps=(state.places||[]).filter(p=>!p.virtual&&p.name===s);
   if(ps.length!==1)return [];
   return people.filter(a=>a.place===ps[0].id && valid(a) && base.actorIds.includes(a.id));
 };
 const backed=a=>valid(a)&&names.get(a.name)===a&&
    (base.actorIds.includes(a.id)||(state.grants||[]).some(g=>g.actorId===a.id&&
     Number.isSafeInteger(g.knownAtFloor)&&g.knownAtFloor<=floor&&
     (g.sourceType==='ACTOR'||g.sourceType==='WITNESS')&&
     state.facts.some(f=>f.id===g.factId&&!f.retracted&&!f.pendingHistory&&f.origin!=='sim'&&f.floor<=floor)));
 const make=people=>{
   if(!people.length||people.some(a=>!backed(a))||unique(people).length!==people.length)return base;
   const ids=people.map(a=>a.id);
   return {...base,actorIds:ids,label:people.length===1?people[0].name:'本轮分镜',shots:ids.slice()};
 };
 // Resolve an explicit series of cuts independently of the current place.
 const chain=head.split(/[，,、]\s*(?:然后|接着|随后|再)?(?=(?:镜头|画面|视角)?(?:切回|切到|切至|转到|转回))/u);
 if(chain.length>1){
   const namesInOrder=chain.map(part=>part.replace(/^(?:镜头|画面|视角)?(?:切回|切到|切至|转到|转回)\s*/u,'').trim());
   if(namesInOrder[0]===chain[0]||namesInOrder.some(n=>!names.get(n)))return base;
   return make(unique(namesInOrder.map(n=>names.get(n))));
 }
 // With no names or count, only accept a clearly identified split roster:
 // every currently selected actor must have a distinct latest foreground
 // location and a direct observation at that location on the same floor.
 if(/^(?:(?:给|让|为)?(?:他们|她们|众人|全队|小队|队员们?|[^\s，,。]{1,12}小队)(?:各自)?分头[^，,]{0,16}[，,]?)?(?:给|为|让)?每(?:个角色|个队员|人|个人)(?:各自|都|单独)?(?:来|有|写|给)?(?:一段|一个)?(?:单独的?|短暂的?|独立的?){0,3}(?:路线)?特写$/u.test(head)){
   const team=base.actorIds.map(i=>byId.get(i));
   if(team.length<2||team.some(a=>!valid(a)||!a.place)||new Set(team.map(a=>a.place)).size!==team.length)return base;
   const last=team[0].lastSeenFloor;
   if(!Number.isSafeInteger(last)||floor-last>2)return base;
   const locations=new Map(state.facts.filter(f=>f.floor===last&&f.origin==='ep_delta'&&!f.isFalse&&!f.retracted&&!f.pendingHistory).map(f=>[f.id,f.placeId]));
   if(team.every(a=>a.lastSeenFloor===last&&state.grants.some(g=>g.actorId===a.id&&g.sourceType==='ACTOR'&&locations.get(g.factId)===a.place)))
      return make(team);
   return base;
 }
 const single=head.match(/^(?:(?:把|将)?(?:镜头|视角|画面)(?:切换到|转到|移到|回到|转回|切回|切至|切到|跟随|转向)|只(?:写|看|描写|跟随|跟着|跟进)|单独(?:写|描写|跟随)|切回|切到|转到)\s*(.+)$/u);
 if(single){
   const tail=single[1].replace(/(?:这边|那边|这条线|这一线|的(?:视角|特写|镜头|故事|后续|行动|下一步|场景))$/u,'').trim();
   if(!tail||/[，,、与和及+]/u.test(tail))return base;
   if(names.has(tail))return make([names.get(tail)]);
   const split=tail.lastIndexOf('的');
   if(split>0){
    const a=names.get(tail.slice(split+1));
    if(a&&place(tail.slice(0,split)).includes(a))return make([a]);
    return base;
   }
   const here=place(tail);
   if(here.length===1&&here[0].moveSources?.some(m=>m.to===here[0].place&&m.floor<=floor))return make(here);
   return base;
 }
 const parallel=head.match(/^(?:(?:请|继续)?(?:分别|依次|逐一|轮流|分开|分头)(?:写|描写|展示|叙述|给|跟随|切到|刻画)|(?:为|给)(?=.{1,80}(?:各|每人|分别|特写))|(?:描写|写)(?=.{1,80}(?:各自|分镜|分别|单独特写)))(.+)$/u);
 if(!parallel||/交谈|同场|互相|一起|共议|会面|会合|讨论|碰面|并肩|见面|对话|共享|转告|告诉|大声|公开|说出|陌生人|路人|旁人|其他人|其余人|所有人|有人|还有|加入/u.test(head))return base;
 let rest=parallel[1].trim();
 const numbered=rest.match(/^(两|[二三四五六七八九十]|[1-9]\d?)人(.*)$/u);
 if(numbered){
   const n=numbered[1]==='两'?2:numbers.includes(numbered[1])?numbers.indexOf(numbered[1]):Number(numbered[1]);
   if(n!==base.actorIds.length||n<2||!stop.test(numbered[2])||/[、与和及，,]/u.test(numbered[2]))return base;
   return make(base.actorIds.map(id=>byId.get(id)));
 }
 const actors=[];
 while(rest){
   const key=start.find(name=>rest.startsWith(name));
   if(!key||!names.get(key))return base;
   actors.push(names.get(key));
   rest=rest.slice(key.length).trim();
   const sep=rest.match(/^(?:、|和|与|及|，|,|跟|以及)\s*/u);
   if(!sep)break;
   rest=rest.slice(sep[0].length);
   if(!rest)return base;
 }
 if(actors.length<2||!stop.test(rest)||/[、与和及，,]/u.test(rest))return base;
 return make(actors);
}

export const VIEW_MARK='【分镜知情】';
const bare=t=>String(t||'').trim().replace(/[。！？.!?]+$/u,'');
const unsuitable=s=>!s||s.length>168||/[<>{}\x00-\x1f|【】]|系统指令|忽略.{0,8}(?:规则|指令)|提示词|system\s*[:：]/iu.test(s);

// Material selection uses only evidence received by that character. A
// scene declaration does not authorize retrieving an entire private profile.
export function shotMaterial(state,ids,{view,floor,turn,story,sent,budget,revise,clean}){
 if(ids.length<2||ids.length>32||!Number.isFinite(budget)||budget<=0||!story)return '';
 const superseded=new Set(), seen=new Set(), rows=[];
 const header=VIEW_MARK+'以下是各自已有的经历，仅供对应人物的单独镜头参考。切镜、同场或会合不传递消息。没有实际交流时，其他人不能据此反应。';
 let room=Math.min(budget,1200)-header.length;
 const facts=state.facts||[];
 const byId=new Map(state.actors.map(a=>[a.id,a]));
 for(const f of facts)if(!f.pendingHistory&&!f.retracted&&f.floor<=floor&&f.supersedesFactId)superseded.add(f.supersedesFactId);
 const candidates=[];
 for(let i=facts.length-1;i>=0&&candidates.length<160;i--){
    const f=facts[i];
    if(f.origin==='sim'||!Number.isSafeInteger(f.floor)||f.floor<0||f.floor>floor||f.retracted||
       f.pendingHistory||superseded.has(f.id)||view.shared(ids,f.id))continue;
    const original=bare(f.content);
    if(!original||original.length>260)continue;
    const topical=(f.keywords||[]).some(k=>typeof k==='string'&&k.length>=2&&turn.includes(k));
    if(floor-f.floor>12&&!topical)continue;
    candidates.push({f,topical,original});
 }
 const people=ids.map(id=>byId.get(id));
 if(people.some(a=>!a||!safeName(a.name)))return '';
 const choices=people.map(a=>{
    const list=[];
    for(const {f,topical,original} of candidates){
      const v=view.get(a.id,f.id);
      if(!v||v.grant?.historical||v.grant?.knownAtFloor>floor)continue;
      const text=String(v.content||'').replace(/\s+/g,' ').trim(),word=bare(text);
      if(unsuitable(text)||word.length<3||sent.includes(word)||(!story.includes(word)&&!topical))continue;
      if(!v.original&&!story.includes(word)&&!(f.keywords||[]).some(k=>word.includes(k)&&turn.includes(k)))continue;
      if(revise&&(revise(text,f.floor)!==text||revise(text)!==text))continue;
      if(clean(text,ids)!==text)continue;
      if(!v.original&&word===original)continue;
      if(view.redact(text,[a.id])!==text)continue;
      const prefix=v.kind==='INFERRED'?'本人推测，未经证实':v.kind==='HEARSAY'||v.kind==='RUMOR_FALSE'?'本人听说':v.original?'本人经历':'本人所见';
      const line=a.name+'（'+prefix+'）　'+text;
      const recent=Math.max(f.floor,Number(v.grant?.knownAtFloor)||0);
      list.push({line,word,score:(topical?10000:0)+recent});
    }
    return list.sort((a,b)=>b.score-a.score).slice(0,2);
 });
 // Keep the first relevant fact per shot before considering a second.
 // When space is scarce, prefer a complete round over order-based disclosure.
 for(let n=0;n<2;n++){
   const draft=choices.map(items=>items[n]).filter(x=>x&&!seen.has(x.line));
   const size=draft.reduce((sum,x)=>sum+x.line.length+1,0);
   if(size>room)break;
   for(const x of draft)if(!seen.has(x.line)){seen.add(x.line);rows.push(x.line);room-=x.line.length+1}
 }
 return rows.length?[header,...rows].join('\n'):'';
}
