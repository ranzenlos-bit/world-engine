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
  let a = 2166136261, b = 5381;
  const scope = JSON.stringify([...identity, ctx.chatId]);
  for (let i = 0; i < scope.length; i++) {
    a = Math.imul(a ^ scope.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ scope.charCodeAt(i);
  }
  return (a >>> 0).toString(36) + '.' + (b >>> 0).toString(36);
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
// mismatched head, including after a reload without the matching host save.
export async function withOrigin(key, initialHead, run) {
  if (!key) throw conflict('SCOPE');
  const owner = nonce();
  const db = await openIndex();
  let head = initialHead || '', held = false, deadline = 0;
  let reservedHead=head;
  const alive = () => held && Date.now() < deadline;
  db.onversionchange = () => { deadline = 0; db.close(); };
  const record = version => ({ head:version, owner, until:Date.now() + LEASE_MS });
  try {
    await update(db, key, old => {
      if (old?.owner && old.until > Date.now()) throw conflict('BUSY');
      if (old && old.head !== head) throw conflict('HEAD');
      const row = record(head);
      deadline = row.until;
      return row;
    });
    held = true;
    return await run(async apply => {
      const next = nonce();
      if (!alive()) throw conflict('EXPIRED');
      // Fence a suspended or superseded page before reaching live data.
      await update(db, key, old => {
        if (old?.owner !== owner || old.until <= Date.now()) throw conflict('EXPIRED');
        if (old.head !== head) throw conflict('HEAD');
        const row = record(next);
        deadline = row.until;
        return row;
      });
      reservedHead=next;
      if (!alive()) throw conflict('EXPIRED');
      const receipt = apply(next); // synchronous revalidation + host mutation
      if (receipt.accepted === true) head = next;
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
          return head ? { head } : null;
        });
      } catch { /* expiry fences a lost connection, never replay a request */ }
    }
    try { db.close(); } catch { /* cleanup must not reclassify a committed operation */ }
  }
}
