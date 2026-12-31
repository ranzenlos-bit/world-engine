import {review,correctionView} from '../domain/corrections.mjs';
import {readChapters} from '../domain/star-reader.mjs';
import {reflections} from '../domain/reflections.mjs';

// No generation, persistence or initialization APIs are used by this view.
export function readReflections({store,chat,user,core,pages,compat,story,reader}){
  const state=store?.state;
  if(!state||!Array.isArray(chat)||!chat.length)return {empty:true};
  if(pages.unsettled(store,chat))return {blocked:true};
  const eligible=m=>!!m&&!m.is_system&&!m.extra?.is_hidden&&!m.extra?.world_engine_non_story&&
    !m.extra?.tool_invocations?.length&&!m.extra?.isSmallSys&&compat.selected(m)&&!compat.temporary(m)&&!compat.revision(m)?.stopped;
  const checked=new Map();
  function validFloor(i){
    if(checked.has(i))return checked.get(i);
    const m=chat[i];
    let ok=eligible(m)&&!m.is_user&&!['system','tool','user'].includes(m.role)&&!core.parallelFloor(m);
    if(ok&&store.storyEditions?.[i]!=null){
      const v=pages.inspect(store,chat,i);
      ok=!v.blocked&&!v.last?.muted&&!v.page.muted&&!v.page.ignore&&(!v.changed||v.displayOnly);
    }
    if(reader&&ok){
      const entry=store.storyEditions?.[i];
      ok=!entry?.ignore&&!entry?.muted&&!!m.mes?.trim()&&
        (!!entry||!(m.swipes?.length>1))&&!core.isDiscussionRecord(m.mes,m.extra);
    }
    checked.set(i,ok);
    return ok;
  }
  const active=core.environment([],chat,store.livingPrefs||{});
  const previous=state.living?.boundary?.env;
  if(previous?.locked&&previous.world!==active.world)return {blocked:true};
  const projection=correctionView(review(chat,store,{eligible,story}),state,[]);
  const privateNames=new Set();
  for(const a of state.actors||[]){
    const hidden=(a.identities||[]).filter(i=>i.isPublic===false);
    for(const i of hidden)if(i.name)privateNames.add(i.name);
    if(hidden.length||a.isSecret||a.world&&a.world!==active.world)
      for(const name of [a.name,...(a.aliases||[])])if(name)privateNames.add(name);
  }
  const restricted=new Set((state.grants||[]).filter(g=>g.requiresReport||!['WITNESS','ACTOR'].includes(g.sourceType)).map(g=>g.factId));
  const risk=(state.facts||[]).filter(f=>f.isSecret||f.requiresAbilities?.length||restricted.has(f.id));
  const view=core.knowledgeView(state);
  const cache=new Map();
  function visible(t,own){
    const key=own?JSON.stringify([own.id,t]):t;
    if(cache.has(key))return cache.get(key);
    const hazards=own?risk.filter(f=>f!==own):risk;
    const ok=(!projection||projection.revise(t)===t)&&![...privateNames].some(n=>t.includes(n))&&
      (!hazards.length||view.redact(t,[],hazards)===t)&&core.maskSecretIdentitiesInText(state,t,[])===t;
    cache.set(key,ok);
    return ok;
  }
  // Older graphs may lack a confirmation flag. Check an existing fact against
  // its own selected story sentence. Never synthesize a fact from chat.
  const players=(state.actors||[]).filter(a=>a.name===user);
  const player=players.length===1?players[0].id:null;
  const blocks=new Map();
  function inherited(f){
    const v=player&&view.get(player,f.id);
    if(!v?.original||!['ACTOR','WITNESS'].includes(v.kind)||v.grant?.knownAtFloor!==f.floor)return false;
    if(!blocks.has(f.floor)){
      const raw=core.graphMarkup(chat[f.floor].mes);
      const tags=raw.match(/<ep_delta>[\s\S]*?<\/ep_delta>/gu);
      const candidates=tags?.length===1&&raw.split('<ep_delta>').length===2?core.parseDelta(tags[0])?.delta?.facts:[];
      blocks.set(f.floor,candidates||[]);
    }
    const matching=blocks.get(f.floor).filter(x=>x.content===f.content);
    return matching.length===1&&!matching[0].isSecret&&!matching[0].isFalse&&!matching[0].requiresAbilities?.length;
  }
  const quoted=new Map(),strip=t=>t.trim().replace(/[。！!]$/u,'');
  function confirmed(f){
    if(f.storyConfirmed===true)return true;
    if(f.backfillSource==='summary')return false;
    if(!quoted.has(f.floor)){
      const text=story(chat[f.floor].mes||'');
      quoted.set(f.floor,new Set(text.split(/[。！!\n]/u).map(strip)));
    }
    return quoted.get(f.floor).has(strip(f.content))||inherited(f);
  }
  const readerView=reader&&core.knowledgeView(state,reader.through);
  const book=reader&&{
    accept:f=>f.floor<=reader.through&&!f.observationOnly&&!f.private&&!protectedIds.has(f.placeId)&&
      !(f.entities||[]).some(id=>protectedIds.has(id)),
    witnessed:(f,scope)=>witnessed.get(f.id)?.some(g=>g.knownAtFloor>=f.floor&&scope({...g,floor:g.knownAtFloor})),
    collect:data=>readChapters({...data,...reader,chat,store,user,knowledge:core.knowledgeView})
  };
  const protectedIds=new Set(),witnessed=new Map();
  if(reader){
    for(const a of [...(state.actors||[]),...(state.places||[])])
      if(a.isSecret||a.isPublic===false||a.world&&a.world!==active.world||privateNames.has(a.name)){
        protectedIds.add(a.id);
        if(a.name)privateNames.add(a.name);
      }
    for(const g of state.grants||[])if(!g.isSecret&&!g.pendingHistory&&!g.retracted&&!g.transit&&!g.deliveryId&&!protectedIds.has(g.actorId)&&['ACTOR','WITNESS'].includes(g.sourceType)&&
      Number.isSafeInteger(g.knownAtFloor)&&g.knownAtFloor<=reader.through&&readerView.forGrant(g)?.original&&validFloor(g.knownAtFloor)){
      if(!witnessed.has(g.factId))witnessed.set(g.factId,[]);
      witnessed.get(g.factId).push(g);
    }
  }
  return reflections({state,user,reader:book,world:active.world,locked:active.locked||previous?.locked,
    invalid:projection?.invalid,staleThrough:projection?.staleThrough,confirmed,validFloor,visible});
}
