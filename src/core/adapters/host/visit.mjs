import { isValidChatIdentity } from '../../contracts/expect-entry.mjs';

// A host may reuse its metadata object or chat name during a branch/account switch.
// Read only documented host identity accessors. Never evaluate getters in saved data.
function own(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  try {
    return Object.getOwnPropertyDescriptor(obj, key)?.value;
  } catch {
    return undefined;
  }
}

// Luker implements these four context fields as live getters. Treat a
// failed read as a lost visit, never as two matching undefined values.
function hostIdentity(ctx, key) {
  if (!ctx || typeof ctx !== 'object') return undefined;
  try {
    const desc = Object.getOwnPropertyDescriptor(ctx, key);
    if (!desc) return undefined;
    if ('value' in desc) return desc.value;
    if (desc.get) return desc.get.call(ctx);
  } catch { /* unique sentinel invalidates this snapshot */ }
  return Symbol();
}

export function captureVisit(ctx) {
  const meta = hostIdentity(ctx, 'chatMetadata');
  const integrity = own(meta, 'integrity');
  const identity = captureIdentity(ctx);
  return now => hostIdentity(now, 'chatMetadata') === meta && own(meta, 'integrity') === integrity && identity(now);
}

function captureIdentity(ctx) {
  const storage = own(ctx, 'accountStorage');
  const account = own(ctx, 'accountId');
  const user = own(ctx, 'userId');
  const chatId = hostIdentity(ctx, 'chatId');
  const group = hostIdentity(ctx, 'groupId');
  const character = hostIdentity(ctx, 'characterId');
  return now => own(now, 'accountStorage') === storage && own(now, 'accountId') === account &&
    own(now, 'userId') === user && hostIdentity(now, 'chatId') === chatId &&
    hostIdentity(now, 'groupId') === group && hostIdentity(now, 'characterId') === character;
}

// Extra proof only for a fresh normal generation, before any prompt work.
// A host reload can splice new rows into the same chat array. Neither its
// name, its integrity marker nor the array alone proves continuity.
function field(obj,key) {
  const desc=Object.getOwnPropertyDescriptor(obj,key);
  if(desc && 'value' in desc)return desc.value;
  if(!desc && !(key in obj))return undefined;
  throw new TypeError('Not an own data property');
}

const rowKeys=['mes','content','swipe_id','is_user','is_system','name','role'];
function record(row) {
  const values=rowKeys.map(k=>field(row,k));
  if(typeof (values[0]??values[1])!=='string')throw new TypeError('No message');
  return candidate=>candidate===row && rowKeys.every((k,i)=>field(row,k)===values[i]);
}

export function capturePromptOpening(ctx,owner,storeKey,revisions,allowAppend=true) {
  try {
    if(!owner||typeof owner!=='object'||Array.isArray(owner))return null;
    const chat=ctx.chat, id=hostIdentity(ctx,'chatId'), branch=field(owner,'integrity');
    const character=hostIdentity(ctx,'characterId');
    if(!Array.isArray(chat)||!chat.length||typeof id!=='string'||!id.trim()||
       !isValidChatIdentity(branch,[id,field(ctx,'name1'),field(ctx,'name2')])||hostIdentity(ctx,'chatMetadata')!==owner||
       hostIdentity(ctx,'groupId')!=null||
       !(typeof character==='string'&&character.trim()||Number.isInteger(character)&&character>=0))return null;
    const identity=captureIdentity(ctx);
    const accountKeys=['accountStorage','accountId','userId','name1','name2'];
    const accounts=accountKeys.map(key=>field(ctx,key));
    const store=field(owner,storeKey);
    if(store!==undefined && (!store||typeof store!=='object'||Array.isArray(store)))return null;
    const state=store && field(store,'state'), rev=revisions.get(store);
    if(state!=null && (typeof state!=='object'||Array.isArray(state)))return null;
    const prefix=Array.from(chat,record);
    const intact=meta=>meta && typeof meta==='object' && !Array.isArray(meta) &&
      field(meta,'integrity')===branch && field(meta,storeKey)===store;
    return now=>{
      try {
        const tail=chat.at(-1);
        return now.chat===chat && identity(now) && accountKeys.every((k,i)=>field(now,k)===accounts[i]) &&
          intact(owner) && intact(hostIdentity(now,'chatMetadata')) &&
          (!store || field(store,'state')===state && revisions.get(store)===rev) &&
          (chat.length===prefix.length || allowAppend && chat.length===prefix.length+1) &&
          field(tail,'is_user')===true && !field(tail,'is_system') &&
          typeof field(tail,'mes')==='string' && field(tail,'mes').trim().length>0 &&
          prefix.every((same,i)=>same(chat[i]));
      } catch { return false; }
    };
  } catch { return null; }
}
