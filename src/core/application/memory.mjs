import {lifeAnchors} from '../domain/relationships.mjs';
import {sceneYears} from '../domain/time-evidence.mjs';
import {requestedView,shotMaterial,VIEW_MARK} from '../domain/scene-views.mjs';
export {requestedView};
export {review,decide,correctionView,withCurrentFacts} from '../domain/corrections.mjs';
// One generation per host. Keep only references to activated table strings,
// and keep them out of the chat, settings, logs and model prompts.
export function captureTables(entries, bind) {
  if(!Array.isArray(entries))return;
  const tables=[];
  for(const e of entries){
    if(e?.disable || e?.disabled || e?.enabled===false || typeof e?.content!=='string' ||
       !e.content.includes('|') || !/TavernDB-ACU-(?:CustomExport-|ReadableDataTable)/.test(e.comment||''))continue;
    const {world,uid,comment,content}=e;
    tables.push({world,uid,comment,content,valid:()=>!e.disable && !e.disabled && e.enabled!==false &&
      e.world===world && e.uid===uid && e.comment===comment && e.content===content});
  }
  if(!tables.length)return;
  const same=bind();
  return ()=>same() && tables.every(t=>t.valid()) ? tables : null;
}


// Pair only the index and detail of the same activated export. The external
// record key is meaningful in this book and time span only, never a fact id.
function pairedSummaries(core, sources) {
  const byRecord=new Map(), targets=new Map();
  const split=core.splitHeaders(sources);
  for(const {world,comment,content} of sources){
    if(!world || !comment.includes('TavernDB-ACU-CustomExport-'))continue;
    const family=comment.replace(/(?:-\d+|-?索引)$/u,'');
    for(const {headers,rows} of core.markdownTables(content,split.get(content.trim()))){
      const col=h=>headers.indexOf(h);
      for(const {cells} of rows){
        const code=cells[col('编码索引')]?.value, time=cells[col('时间跨度')]?.value;
        if(!code || !time)continue;
        const id=JSON.stringify([world,family,code,time]);
        const item=byRecord.get(id)||{};
        const detail=cells[col('纪要')]?.value;
        if(detail)item.detail=item.detail===undefined?detail:null;
        const summary=cells[col('概览')]?.value;
        if(summary){
          const key=JSON.stringify([code,time,summary]);
          targets.set(key,targets.has(key)?null:id);
          item.index=item.index===undefined?key:null;
        }
        byRecord.set(id,item);
      }
    }
  }
  return (headers,cells)=>{
    const key=JSON.stringify(['编码索引','时间跨度','概览'].map(h=>cells[headers.indexOf(h)]?.value));
    const item=byRecord.get(targets.get(key));
    return item?.index===key ? item.detail : null;
  };
}

export function screen(core, state, ids, messages, settings, policy, context) {
  const {tableSources, memorySources, liveInput}=context;
  const result=core.planPromptMask(state,messages,ids,{
    apply:settings.apply===true, onlySystem:settings.onlySystem===true, throughFloor:context.throughFloor,
    tagPatterns:settings.tagPatterns.split(/[,\n]/).map(t=>t.trim()).filter(Boolean),
    maskTaggedOnly:settings.maskTaggedOnly===true,
    skipHaroPrompts:policy.skipHaroPrompts, maskWorldFeed:!settings.worldFeedOmniscient,
    maskHistory:settings.maskAbsentFloors!==false && !policy.yieldFloorMask,
    correct:context.correct,history:context.history,tableSources:tableSources||[],memorySources,liveInput,
    detailFor:tableSources?.length?pairedSummaries(core,tableSources):null,
  });
  if(tableSources===null)result.blocks.push({index:-1,reason:'memory:stale',originalLength:0,changed:false,uncertain:true});
  return result;
}

// A prompt-ready event can be followed by additions from another extension.
// Bind to message identity, not the text alone. A deep-copied service request
// or another generation has no right to reuse this check.
export function watchPrompt(messages) {
  const before=new WeakMap(),anchors=new Set();
  function signature(m) {
    if(!Array.isArray(m.content))return m.content;
    return JSON.stringify(m.content.map(p=>[p?.type,p?.text]));
  }
  const remember=m=>{
    if(!m||typeof m!=='object')return;
    const body=signature(m);
    before.set(m,{role:m.role,body});
    if(m.role==='user'&&m.injected!==true&&body)anchors.add(body);
  };
  messages.forEach(remember);
  return (list,bound=false)=>{
    if(!Array.isArray(list))return null;
    const changed=[];
    let anchored=false;
    for(const [i,m] of list.entries()){
      if(!m||typeof m!=='object')continue;
      const old=before.get(m);
      if(old && old.role===m.role && old.body===signature(m)){
        if(m.role==='user'||m.role==='assistant')anchored=true;
        continue;
      }
      if(m.role==='system'||m.role==='developer'||m.role==='assistant'||(m.role==='user'&&m.injected===true))
        changed.push(i);
    }
    // A later writer can clone every message. Text is a secondary check
    // only inside the exact settings object already bound by identity.
    if(!anchored&&bound){
      const user=list.findLast(m=>m?.role==='user'&&m.injected!==true);
      anchored=!!user&&anchors.has(signature(user));
    }
    return anchored?changed:null;
  };
}

// ST 1.19 serializes the settings object after all event listeners. Guard only
// this one bound request, including hosts that serialize just its message list.
// No fetch, emitter, prototype, provider or persisted message is patched.
const guarded=new WeakSet();
export function onEncode(data,check){
  if(!Array.isArray(data?.messages)||!Object.isExtensible(data)||'toJSON' in data||guarded.has(data))return;
  const original=data.messages;
  let busy=false;
  const project=list=>{
    if(busy||!Array.isArray(list))return list;
    busy=true;
    try{return check(list)||list}
    finally{busy=false}
  };
  Object.defineProperty(data,'toJSON',{configurable:true,enumerable:false,value:function(){
    if(this!==data||busy||!Array.isArray(this.messages))return this;
    const copy=project(this.messages);
    return {...this,messages:copy===this.messages?copy.slice():copy};
  }});
  guarded.add(data);
  if(Object.isExtensible(original)&&!('toJSON' in original)){
    Object.defineProperty(original,'toJSON',{configurable:true,enumerable:false,value:function(){
      return this===original&&data.messages===this?project(this):this;
    }});
  }
}

// Keep context for split tables and duplicate-source detection, but commit
// only the newly supplied rows to the outgoing copy. Repeated checks must
// not rewrite an old masked row, the live user message or the provider source.
export function screenAdditional(core,state,ids,messages,changed,settings,policy,context) {
  const copy=messages.map(m=>m?.role==='developer'||(m?.injected===true&&
    (m.role==='assistant'||m.role==='user')&&m.content!==context.liveInput)
    ?{...m,role:'system'}:m&&typeof m==='object'?{...m}:m);
  const plan=screen(core,state,ids,copy,settings,policy,context);
  const indices=new Set(changed);
  const blocks=plan.blocks.filter(b=>indices.has(b.index)||b.index===-1);
  const residual=(plan.residual||[]).filter(i=>indices.has(i));
  const proposed=blocks.some(b=>b.changed);
  let applied=false;
  if(settings.apply===true){
    for(const i of changed){
      if(copy[i]?.content===messages[i]?.content)continue;
      messages[i]={...messages[i],content:copy[i].content};
      applied=true;
    }
  }
  return {blocks,changed:proposed,applied,residual,unresolvedPrivate:!!residual.length,
    candidateCount:new Set(blocks.filter(b=>b.index>=0).map(b=>b.index)).size};
}

export function shotEvidence(c,messages,chat,compat){
  // Material must be present on this branch, not only in a graph block.
  // Do not regard a static template or example as a request for a secret.
  const latest=chat.slice(-14).filter(m=>m&&!m.is_user&&!m.is_system&&!m.extra?.is_hidden&&
    compat.selected(m)&&!compat.temporary(m)&&!c.isNonStoryReply(c.messageText(m),m.extra));
  const texts=latest.map(m=>c.extractStoryDigest(c.messageText(m),{includeParallel:true,includeSnapshot:false}));
  for(const m of messages){
    if(m?.role!=='system'||m.tool_call_id||m.identifier||/^(?:example|preset|main|scenario)/i.test(m.name||''))continue;
    const t=c.messageText(m);
    if(c.isBaiBaiBriefing(t)||/<记忆回溯>|<已发生的事件概览>/.test(t))texts.push(t);
  }
  return texts.join('\n');
}

// The allocated lines are ephemeral. Never save them to chat state or diagnostics.
export function personalShots(c,state,perspective,messages,ctx){
  const ids=perspective?.shots;
  if(!ids || ids.length<2 || !ctx.turn || !Array.isArray(messages))return '';
  const body=m=>Array.isArray(m?.content)?m.content.map(p=>p?.text||'').join(''):c.messageText(m);
  const last=messages.findLast(m=>m?.role==='user'&&!m.injected);
  if(!last||body(last)!==ctx.turn)return '';
  const sent=messages.filter(m=>m!==last).map(body).join('\n');
  if(sent.includes(VIEW_MARK))return '';
  const view=c.knowledgeView(state,ctx.floor);
  return shotMaterial(state,ids,{...ctx,view,sent,clean:(t,who)=>c.maskSecretIdentitiesInText(state,t,who)});
}

// Only send an optional reminder if the real user turn is visible in the final
// payload. The same guard covers merged prompts, regeneration and script mode.
export function reminder(core,store,settings,ids,messages,chat,input,alreadyUsed,selected,story,offer,scene) {
  const state=store?.state;
  if(!state || !settings.sceneEchoInject || !settings.apply || !settings.interceptorEnabled ||
     !ids.length || !input || ids.includes(core.resolveActorId(state,chat.at(-1)?.name)))return '';
  const recent=chat.at(-1);
  if(!(recent?.is_user||recent?.role==='user') || recent.is_system || recent.extra?.is_hidden || !selected(recent))return '';
  const texts=messages.map(m=>Array.isArray(m?.content)?
    m.content.map(p=>typeof p?.text==='string'?p.text:'').join('\n'):core.messageText(m));
  const live=messages.findLastIndex(m=>m?.role==='user'||m?.is_user);
  if(live<0 || texts[live]!==input)return '';
  const sent=texts.filter((_,i)=>i!==live).join('\n');
  const prefs=core.preferences({livingPrefs:store.livingPrefs});
  const limit=Number(prefs.budget)||core.ECHO_MODES[settings.echoDensity]?.maxChars||core.ECHO_MODES.standard.maxChars;
  const room=limit-alreadyUsed-core.SCENE_ECHO_MARK.length-1;
  let line=core.personalReminder(state,{ids,input,sent,chat,room,selected,story,lifeAnchors,sceneYears});
  if(line&&scene&&!scene.clean(line))line='';
  if(!line&&offer&&offer.length<=room&&!sent.includes(offer))line=offer;
  const boundary=state.living?.boundary;
  if(!line || (boundary?.env && core.restriction(line,{...boundary,p:prefs})))return '';
  return core.SCENE_ECHO_MARK+line;
}
