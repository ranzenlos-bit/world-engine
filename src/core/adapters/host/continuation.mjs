import {chatKey,withOrigin,progressScope,readTrail,inspectProgress} from './backfill-origin.mjs';

export {inspectProgress};
const KEY='world_engine_v1';
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
function compareMetadata(saved,live){
  if(!object(live))throw Error('unsaved');
  // Host and extension can populate a previously empty shell on open.
  // Do not export these defaults as a historical graph.
  const a=saved[KEY],b=live[KEY];
  if(a&&!object(b))throw Error('unsaved');
  if(b){
    const simple={state:null,lastGraph:null,summary:'',simLastTurn:-1,simLastScene:''};
    for(const k of Object.keys(b)){
      if(a&&Object.hasOwn(a,k))continue;
      if(Object.hasOwn(simple,k)&&b[k]===simple[k])continue;
      if(k==='cadence'&&b[k]?.cycle===0&&b[k].floors?.length===0)continue;
      if(k==='livingPrefs'&&!a?.livingPrefs)continue;
      throw Error('unsaved');
    }
    if(a)for(const k of Object.keys(a))if(!equal(a[k],b[k]))throw Error('unsaved');
  }
  for(const k of Object.keys(saved))if(k!==KEY&&!equal(saved[k],live[k]))throw Error('unsaved');
}
function idle(ctx){
  if(ctx?.isChatSaving===true||ctx?.streamingProcessor?.isFinished===false||
     ctx?.isGenerating===true||typeof ctx?.isGenerating==='function'&&ctx.isGenerating())throw Error('busy');
}
export async function readLocal(file){
  if(!file||!file.size||typeof file.arrayBuffer!=='function')throw Error('read');
  const data=await file.arrayBuffer();
  if(data.byteLength!==file.size)throw Error('read');
  return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(data);
}
export function newIdentity(){
  const bytes=crypto.getRandomValues(new Uint8Array(16));
  bytes[6]=bytes[6]&15|64;
  bytes[8]=bytes[8]&63|128;
  return [...bytes].map((n,i)=>([4,6,8,10].includes(i)?'-':'')+n.toString(16).padStart(2,'0')).join('');
}
export function captureSource({context,current,readSaved},file){
  const valid=current();
  if(file)return {valid,read:()=>file,locked:fn=>fn(valid)};
  const ctx=context(),scope=chatKey(ctx),chat=ctx?.chat,md=ctx?.chatMetadata;
  if(!scope||ctx.groupId!=null||!Array.isArray(chat)||!chat.length||!md)throw Error('unsupported');
  idle(ctx);
  const source={avatar:ctx.characters?.[ctx.characterId]?.avatar,chatId:ctx.chatId,headers:ctx.getRequestHeaders};
  const initialMeta=JSON.stringify(md);
  const head=md[KEY]?.backfillHead,branch=progressScope(ctx);
  const trail=readTrail(md[KEY],branch,head);
  const stillHere=()=>{
    const now=context();
    return valid()&&now?.chat===chat&&now?.chatMetadata===md&&now?.chatId===source.chatId&&
      now?.characterId===ctx.characterId&&now.groupId==null&&now.characters?.[now.characterId]?.avatar===source.avatar&&
      now.chatMetadata[KEY]?.backfillHead===head&&progressScope(now)===branch&&
      JSON.stringify(readTrail(md[KEY],branch,head))===JSON.stringify(trail);
  };
  const check=()=>{if(!stillHere())throw Error('stale');idle(context())};
  return {
    valid:stillHere,
    read:signal=>{check();return readSaved(source,signal)},
    compare:(row,i,line)=>{
      const live=JSON.stringify(chat[i]);
      if(live!==line && live!==JSON.stringify(row))throw Error('unsaved');
    },
    confirm:plan=>{
      check();
      if(plan.preview.count!==chat.length)throw Error('partial');
      if(JSON.stringify(md)!==initialMeta)throw Error('stale');
      compareMetadata(plan.header.chat_metadata,md);
    },
    locked:fn=>withOrigin(scope,head,(_publish,alive)=>fn(()=>alive()&&stillHere()),{scope:branch,trail})
  };
}
