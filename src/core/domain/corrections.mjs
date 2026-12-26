// Derive a branch-local reading. No chat, database, graph or permission writes.
import {causeScope} from './causes.mjs';
import {stamp} from './edition.mjs';
const pending=/纠正|更正|修正|写错|记错|改成|改为|(?:不就?是|难道|不是已经).{1,40}(?:吗|么|嘛|[?？])|(?:采用|选|按)?方案\s*[a-d甲乙丙一二三]/iu;
const plain=s=>typeof s==='string'&&s.length>=2&&s.length<=90&&!/[<>{}[\]|\r\n]/u.test(s);
const clean=s=>String(s??'').trim().replace(/[。！!]+$/u,'').trim();
const unsafe=/^(?:假如|如果|假设|听说|据说)|[？?]|可能|也许|并非|不要改|不想改|不需要|不更正|临时|改主意/u;
const key=(m,i)=>stamp(JSON.stringify([i,m?.name,m?.send_date,m?.swipe_id??0,m?.mes]));
const record=m=>m&&!m.is_system&&!m.extra?.is_hidden&&!m.extra?.tool_invocations&&!m.extra?.isSmallSys;
export function instruction(m){
  if(!record(m)||!m.is_user||typeof m.mes!=='string')return '';
  const tags=[...m.mes.matchAll(/<本轮用户输入>([\s\S]*?)<\/本轮用户输入>/gu)];
  if(tags.length>1)return '';
  let s=(tags[0]?.[1]??m.mes).trim();
  const d=/^<discussion_record>\s*([\s\S]*?)\s*<\/discussion_record>$/iu.exec(s);
  if(d)s=d[1].trim();
  return s.split(/\r?\n/u,1)[0].trim().slice(0,280);
}
function explicit(s){
  if(unsafe.test(s))return;
  // Only ignore a repeated command word inside a single, balanced literal.
  // An unquoted second instruction or additional target stays pending.
  const operator=/(?:改成|改为|应为|写成)/gu;
  if ((s.match(operator)||[]).length>1) {
    const operands=s.match(/(?:改成|改为|应为|写成)(?:“(改成[^“”「」"。，；：:]+)”|「(改成[^“”「」"。，；：:]+)」|"(改成[^“”「」"。，；：:]+)")[。！!]?$/u);
    if(!operands || s.slice(0,operands.index).match(operator) ||
        (operands[1]||operands[2]||operands[3]).slice(2).match(operator))return;
  }
  const age=/^(?:更正|纠正|修正)[：:，,\s]*([\p{L}]{2,10})不是(\d{1,3})岁[，,](?:而)?是(\d{1,3})岁[。！]?$/u.exec(s);
  if(age&&age[2]!==age[3])return {old:age[1]+age[2]+'岁',value:age[1]+age[3]+'岁'};
  // No free-form model decisions or quoted suggestions. Require both operands.
  const m=/^(?:更正|纠正|修正|勘误|前文写错了|上轮写错了)[：:，,\s]*(?:把|将)?[“「"]?([^“”「」"。，；：:]{2,80}?)[”」"]?(?:改为|改成|应为|写成)[“「"]?([^“”「」"。，；：:]{2,80})[”」"]?[。！!]?$/u.exec(s);
  if(!m)return;
  const old=clean(m[1]),value=clean(m[2]);
  if(plain(old)&&plain(value)&&old!==value&&old.length>=4&&!value.includes(old))return {old,value};
}
function latestProposal(s,chat,i,source){
  // A question alone, "plan B", or a character changing their mind never suffices.
  const m=/^(?:没问题[，, ]*)?(?:你就|请)?按照已经([^，。！？<>]{2,18})改(?:成|为)([^，。！？<>]{2,20})[。！]?$/u.exec(s);
  if(!m||i<3||!record(chat[i-1])||chat[i-1].is_user)return;
  const question=instruction(chat[i-2]);
  if(!/不是|已经/u.test(question)||!question.includes(m[1].slice(-2)))return;
  const text=source(i-3);
  const offers=[...text.matchAll(/要不要(?:再)?(煮|端|做|买|吃|喝|拿|带)([\p{L}]{2,10})(?=[，。！？“”」\s])/gu)];
  if(offers.length!==1)return;
  const [,verb,thing]=offers[0];
  if(!chat[i-1].mes?.includes(thing)||!chat[i-1].mes.includes(m[2]))return;
  return {old:verb+thing,value:clean(m[2]),source:i-3,thing};
}
export function review(chat,store,{eligible=()=>true,story=s=>s}={}){
  if(!Array.isArray(chat)||!store)return [];
  const rows=[],cache=new Map();
  function source(i){
    if(cache.has(i))return cache.get(i);
    const m=chat[i],page=store.storyEditions?.[i];
    const valid=record(m)&&!m.is_user&&!m.extra?.world_engine_non_story&&
      !page?.muted&&!page?.blocked&&!page?.pendingMvu&&eligible(m)&&
      typeof m.mes==='string'&&!/<discussion_record>|<WorldEvent>/i.test(m.mes);
    const s=valid?story(m.mes):'';
    cache.set(i,s);return s;
  }
  for(let at=1;at<chat.length;at++){
    const input=instruction(chat[at]);
    if(!input||(!pending.test(input)&&!/^勘误/u.test(input)))continue;
    const token=key(chat[at],at);
    const saved=store.memoryDecisions?.[at];
    const choice=saved?.token===token?saved:null;
    const anchor=i=>key(chat[i],i);
    const item={at,token,input,mode:'pending'};
    rows.push(item);
    if(choice?.action==='ignore'){ item.mode='ignored';continue; }
    if(choice?.action==='manual'){
      const {old,value,from,version}=choice;
      if(Number.isSafeInteger(from)&&from>=0&&from<at&&version===anchor(from)&&
         plain(old)&&plain(value)&&old!==value&&source(from).includes(old))
        Object.assign(item,{old,value,from,version,mode:'confirmed'});
      continue;
    }
    const rule=explicit(input)||(!store.storyEditions?.[at-1]?.muted&&eligible(chat[at-1])&&latestProposal(input,chat,at,source));
    if(!rule)continue;
    const {old,value,thing}=rule;
    Object.assign(item,{old,value});
    let from=rule.source;
    if(from===undefined){
      const actors=store.state?.actors||[];
      const hits=actors.filter(a=>[a.name,...(a.aliases||[])].some(n=>n&&old.includes(n)));
      if(hits.length>1)continue;
      for(let i=at-1;i>=0;i--){
        if(!chat[i]?.mes?.includes(old))continue;
        const words=source(i);
        if(!words.includes(old))continue;
        if(from!==undefined||words.indexOf(old)!==words.lastIndexOf(old)){from=undefined;break}
        from=i;
      }
    }
    if(from===undefined||!source(from).includes(old))continue;
    // A negative or hypothetical mention is not a positive event.
    const mentions=source(from).split(/[。！？\n]/u).filter(s=>s.includes(old));
    if(mentions.some(s=>/假如|如果|听说|传言|并非|否认|想象|未曾|不曾|不一定|没有|不是|并不|不是真的/u.test(s)||(!thing&&/[“「"”」]/u.test(s))))continue;
    Object.assign(item,{from,version:anchor(from),thing,mode:'auto'});
  }
  // A later independent event can reuse the same wording. Without a
  // source floor we then cannot tell which event a summary refers to.
  for(const row of effective(rows)){
    for(let i=row.at+1;i<chat.length;i++){
      if(chat[i]?.mes?.includes(row.thing||row.old)&&matches(row,source(i))){
        row.repeated=true;break;
      }
    }
  }
  return rows;
}
export const effective=rows=>rows.filter(x=>x.mode==='auto'||x.mode==='confirmed');
export function decide(item,chat,action,from,old,value){
  if(!item||item.token!==key(chat[item.at],item.at))return;
  if(action==='ignore')return {token:item.token,action};
  if(action!=='manual'||!Number.isSafeInteger(from)||from<0||from>=item.at||
     !record(chat[from])||chat[from].is_user||!plain(old)||!plain(value)||value===old||
     !chat[from].mes?.includes(old))return;
  return {token:item.token,action,from,version:key(chat[from],from),old,value};
}

// Retire obsolete assertions in scoped copies only. A correction is not a grant.
// A replacement can be quoted only if independently asserted in the adopted
// foreground and directly witnessed by the entire audience.
const retired='〔原说法已更正〕';
function matches(item,line){
  if(line.includes(item.old))return true;
  if(!item.thing||!line.includes(item.thing))return false;
  const i=line.indexOf(item.thing);
  return /(?:下楼端|要不要煮|准备煮|稍后端|打算煮|下锅煮)[\p{L}]{0,4}$/u.test(line.slice(Math.max(0,i-10),i))||
    /下锅煮/u.test(line.slice(i,i+item.thing.length+6));
}
export function correctionView(rows,state,ids=[],view=null){
  const active=effective(rows);
  const facts=state?.facts||[];
  const derived=facts.some(f=>f.origin==='sim'&&(f.advanceBasis||f.causeGroups||f.basisFactIds?.length));
  if(!active.length&&!derived)return;
  const superseded=new Set(facts.filter(f=>!f.retracted&&!f.pendingHistory).map(f=>f.supersedesFactId).filter(Boolean));
  const replaceable=new Set();
  for(const item of active){
    if(!ids.length||!view||item.thing||item.value.length<4||/[<>{}[\]|\r\n]/.test(item.value))continue;
    if(facts.some(f=>f.origin==='ep_delta'&&f.floor>item.at&&!f.isSecret&&!f.isFalse&&!f.retracted&&
       !f.pendingHistory&&!superseded.has(f.id)&&!f.requiresAbilities?.length&&clean(f.content)===item.value&&
       ids.every(id=>{const v=view.get(id,f.id);return v?.original&&['ACTOR','WITNESS'].includes(v.kind)})&&
       view.redact(item.value,ids)===item.value))replaceable.add(item);
  }
  const retiredResults=[];
  function revise(value,source){
    if(typeof value!=='string'||!value)return value;
    let text=value;
    for(const item of active){
      if(source==null?item.repeated:source!==item.from)continue;
      if(!matches(item,text))continue;
      if(item.thing){
        text=text.replace(/[^，；。！？\n<>|{}"]+/gu,part=>matches(item,part)?retired:part);
      }else{
        const next=replaceable.has(item)?item.value:retired;
        text=text.replaceAll(item.old,()=>next);
      }
    }
    if(source==null)for(const phrase of retiredResults)text=text.replaceAll(phrase,retired);
    return text;
  }
  // Derive invalidations from the actual source floor. Never discard other
  // events on that floor, nor persist the derived list in the chat.
  const direct=facts.filter(f=>f.origin==='ep_delta'&&revise(f.content,f.floor)!==f.content).map(f=>f.id);
  const invalid=new Set(direct);
  if(derived){
    const rows=facts.filter(f=>typeof f.id==='string'&&f.id.trim());
    const absent=rows.filter(f=>f.retracted||f.pendingHistory||f.isFalse||superseded.has(f.id));
    const {drop,pending}=causeScope(rows,[...direct,...absent.map(f=>f.id)]);
    const blocked=new Set([...drop,...pending]);
    for(const f of rows)if(f.origin==='sim'&&blocked.has(f.id))invalid.add(f.id);
    if(!active.length&&!invalid.size)return;
    // Expire an exact stale assertion in summaries only if no independent
    // live record says the same thing. Never turn the source into a grant.
    const live=new Set(facts.filter(f=>!invalid.has(f.id)&&!f.retracted&&!f.pendingHistory).map(f=>clean(f.content)));
    for(const f of facts)if(invalid.has(f.id)&&f.origin==='sim'){
      const phrase=clean(f.content);
      if(phrase.length>=4&&!live.has(phrase))retiredResults.push(phrase);
    }
  }
  const history=(chat)=>chat.map((m,i)=>{
    if(!m||m.is_user||m.is_system||typeof m.mes!=='string')return m;
    const mes=revise(m.mes,i);return mes===m.mes?m:{...m,mes};
  });
  // A summary predating the correction cannot disambiguate paraphrases.
  const staleThrough=retiredResults.length?active.reduce((m,x)=>Math.max(m,x.at??x.from),-1):-1;
  return {revise,invalid,history,staleThrough};
}

// The caller owns a detached, transactional simulation draft. Omit invalid
// evidence while it runs, then restore the historical rows before commit.
export async function withCurrentFacts(state,projection,run){
  if(!projection?.invalid.size)return run();
  const originals=new Map();
  for(const f of state.facts)if(projection.invalid.has(f.id)){
    originals.set(f.id,f);
  }
  // Keep identifiers reserved and prevent the grant reader using old text.
  const digest=state.worldDigest;
  if(projection.omitDigest&&digest)state.worldDigest='';
  const grants=state.grants;
  state.facts=state.facts.map(f=>originals.has(f.id)?{...f,retracted:true,content:retired,keywords:[]}:f);
  state.grants=grants.filter(g=>!originals.has(g.factId)&&!originals.has(g.routeFactId)&&!g.basisFactIds?.some(id=>originals.has(id)));
  const kept=new Set(state.grants);
  try{return await run()}
  finally{
    if(projection.omitDigest&&digest&&!state.worldDigest)state.worldDigest=digest;
    state.facts=state.facts.map(f=>originals.get(f.id)||f);
    const current=new Set(state.grants);
    state.grants=[...grants.filter(g=>!kept.has(g)||current.has(g)),...state.grants.filter(g=>!kept.has(g))];
  }
}
