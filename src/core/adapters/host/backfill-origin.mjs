// A short IndexedDB transaction serializes cooperating tabs, even on a LAN
// where Web Locks may be unavailable. Do not keep an IDB transaction open
// while awaiting a model. No names, story, prompt, graph or credentials here.
const TABLE = 'heads';
const LEASE_MS = 15 * 60 * 1000;
// Keep the legacy "origin" marker for existing callers. Codes carry no host data.
class OriginConflict extends Error { constructor(kind){ super('origin'); this.code='WE_ORIGIN_'+kind; } }
const conflict = kind => new OriginConflict(kind);
function storageError(error) {
  try { if(error?.name==='QuotaExceededError')return conflict('QUOTA'); } catch {}
  return conflict('STORAGE');
}
function nonce() {
  try {
    return [...globalThis.crypto.getRandomValues(new Uint32Array(4))]
      .map(n => n.toString(16).padStart(8, '0')).join('');
  } catch { throw conflict('NONCE'); }
}

// Only a routing key. A collision can deny a write, never authorize one.
// Identity and the source version are checked separately at publication.
export function chatKey(ctx) {
  const group = ctx?.groupId;
  const identity = group != null ? ['g', group] :
    ['c', ctx?.characters?.[ctx.characterId]?.avatar || ctx?.name2 || ctx?.characterId];
  if (!ctx?.chatId || identity[1] == null) return null;
  return routingStamp(JSON.stringify([...identity, ctx.chatId]));
}

// Short consistency check only. Admission still requires exact random heads.
function routingStamp(scope) {
  let a = 2166136261, b = 5381;
  for (let i = 0; i < scope.length; i++) {
    a = Math.imul(a ^ scope.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ scope.charCodeAt(i);
  }
  return (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36);
}

// Version history describes only successful plugin writes. Neither wall time,
// message count nor the order that files arrived establishes succession.
const keep=32;
const token=value=>typeof value==='string'&&/^[0-9a-f]{32}$/.test(value);
const own=(o,k)=>o&&Object.getOwnPropertyDescriptor(o,k)?.value;
const seal=(scope,ids)=>routingStamp(JSON.stringify([scope,ids]));
function proof(scope,head,raw){
  if(!token(head)||!raw||own(raw,'v')!==1||own(raw,'scope')!==scope)return null;
  const list=own(raw,'ids');
  if(!Array.isArray(list)||!list.length||list.length>keep||own(list,0)!==head)return null;
  const ids=[];
  for(let i=0;i<list.length;i++){
    const id=own(list,i);
    if(!token(id)||ids.includes(id))return null;
    ids.push(id);
  }
  // An edit/copy detector, not an authentication mechanism.
  const tag=seal(scope,ids);
  return own(raw,'tag')===tag?{v:1,scope,ids,tag}:null;
}
export function progressScope(ctx){
  const scope=chatKey(ctx);
  const identity=own(ctx?.chatMetadata,'integrity');
  return scope&&(!identity?scope:typeof identity==='string'?scope+'.'+routingStamp(identity):null);
}
export function readTrail(store,scope,head){
  return scope?proof(scope,head,own(store,'backfillTrail')):null;
}
export function advanceTrail(scope,head,trail,next){
  const ids=[next,...(trail?.ids||(head?[head]:[])).slice(0,keep-1)];
  return {v:1,scope,ids,tag:seal(scope,ids)};
}
function descends(current,oldHead,prior){
  if(!current||!token(oldHead))return false;
  const at=current.ids.indexOf(oldHead);
  if(at<1)return false;
  if(!prior)return true;
  const suffix=current.ids.slice(at);
  return suffix.every((id,i)=>prior.ids[i]===id)&&
    (current.ids.length===keep||suffix.length===prior.ids.length);
}
function relation(old,head,history){
  if(old?.owner&&old.until>Date.now())return 'busy';
  if(old===undefined)return 'empty';
  if(!old||typeof old.head!=='string')return 'unknown';
  if(old.head===head)return 'same';
  if(!history||old.owner)return 'unknown';
  const prior=proof(history.scope,old.head,old.trail);
  if(old.trail!=null&&!prior)return 'unknown';
  if(descends(prior,head,history.trail))return 'older';
  if(descends(proof(history.scope,head,history.trail),old.head,prior))return 'forward';
  return 'unknown';
}

// Compare without acquiring a lease, advancing a head or touching the chat.
export async function inspectProgress(ctx,store){
  const scope=progressScope(ctx),key=chatKey(ctx),head=own(store,'backfillHead')??'';
  if(!key||!scope||head!==''&&!token(head))throw conflict('SCOPE');
  const trail=readTrail(store,scope,head),db=await openIndex();
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction(TABLE,'readonly'),req=tx.objectStore(TABLE).get(key);
      req.onerror=tx.onerror=tx.onabort=e=>reject(storageError(e?.target?.error));
      req.onsuccess=()=>resolve(relation(req.result,head,{scope,trail}));
    });
  }finally{db.close()}
}

function openIndex() {
  return new Promise((resolve, reject) => {
    let req;
    try { req=globalThis.indexedDB.open('world-engine-backfill-v1',1); }
    catch(e){reject(storageError(e));return}
    let abandoned = false;
    const fail=error=>{abandoned=true;reject(error)};
    const abort=()=>{try{req.transaction?.abort()}catch{ /* upgrade already closed */ }};
    req.onupgradeneeded = () => {
      if(abandoned){abort();return}
      try { req.result.createObjectStore(TABLE); }
      catch(e){fail(storageError(e));abort()}
    };
    req.onerror = () => fail(storageError(req.error));
    req.onblocked = () => fail(conflict('BLOCKED'));
    req.onsuccess = () => {
      if (abandoned) req.result.close();
      else resolve(req.result);
    };
  });
}

function update(db, key, step) {
  return new Promise((resolve, reject) => {
    let tx,table,request;
    try {
      tx = db.transaction(TABLE, 'readwrite');
      table = tx.objectStore(TABLE);
      request = table.get(key);
    } catch(e){reject(storageError(e));return}
    let finished = false, written = false;
    tx.onabort = tx.onerror = request.onerror = event => reject(storageError(event?.target?.error));
    tx.oncomplete = () => { finished = true; if (written) resolve(); };
    request.onsuccess = () => {
      try {
        const next = step(request.result);
        const write = next ? table.put(next, key) : table.delete(key);
        write.onsuccess = () => { written = true; if (finished) resolve(); };
        write.onerror = () => reject(storageError(write.error));
      } catch (e) {
        reject(e instanceof OriginConflict ? e : storageError(e));
        try { tx.abort(); } catch { /* already aborted */ }
      }
    };
  });
}

// The reservation is an admission ticket, not proof the host saved anything.
// Only an explicit new command can claim an expired ticket. Never take a
// divergent or unproven head. Only chat writers pass a captured history.
export async function withOrigin(key, initialHead, run, history=null) {
  if (!key) throw conflict('SCOPE');
  const owner = nonce();
  const db = await openIndex();
  let head = initialHead || '', held = false, deadline = 0;
  let reservedHead=head;
  const alive = () => held && Date.now() < deadline;
  db.onversionchange = () => { deadline = 0; db.close(); };
  let chain=history?.trail||null,trail=chain,rollback=null;
  const record = (version,line) => ({ head:version, owner, until:Date.now() + LEASE_MS,...(line?{trail:line}:{}) });
  try {
    await update(db, key, old => {
      const match=relation(old,head,history);
      if(match==='busy')throw conflict('BUSY');
      if(match==='older')throw conflict('OLDER');
      if(match==='unknown')throw conflict('HEAD');
      if(match==='forward')rollback=old;
      if(match==='same'&&old.trail&&!trail)trail=old.trail;
      const row=record(head,trail);
      deadline = row.until;
      return row;
    });
    held = true;
    return await run(async apply => {
      const next = nonce();
      const link=history?advanceTrail(history.scope,head,chain,next):null;
      if (!alive()) throw conflict('EXPIRED');
      // Fence a suspended or superseded page before reaching live data.
      await update(db, key, old => {
        if (old?.owner !== owner || old.until <= Date.now()) throw conflict('EXPIRED');
        if (old.head !== head) throw conflict('HEAD');
        const row = record(next,link);
        deadline = row.until;
        return row;
      });
      reservedHead=next;
      if (!alive()) throw conflict('EXPIRED');
      const receipt = apply(next); // synchronous revalidation + host mutation
      if (receipt.accepted === true){head=next;chain=trail=link;rollback=null;}
      return receipt;
    }, alive);
  } finally {
    if (held) {
      held = false;
      // Failed publication rolls the fence back, never a newer owner's head.
      try {
        await update(db, key, current => {
          if (current?.owner !== owner) throw conflict('EXPIRED');
          if (current.head !== reservedHead) throw conflict('HEAD');
          return rollback||(head ? {head,...(trail?{trail}:{})} : null);
        });
      } catch { /* expiry fences a lost connection, never replay a request */ }
    }
    try { db.close(); } catch { /* cleanup must not reclassify a committed operation */ }
  }
}
