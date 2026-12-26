// Short transactions only. The counter is independent of any chat, export or
// undo stack. This origin is shared by all three distribution forms.
const TABLE='budget';
const unavailable=()=>Error('无法可靠登记副 API 用量，已暂停发送。请检查浏览器本地存储');
function transaction(db,change) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(TABLE,'readwrite');
    const store=tx.objectStore(TABLE);
    const req=store.get('v1');
    let answer,finished=false,written=false;
    const fail=()=>reject(unavailable());
    tx.onerror=tx.onabort=req.onerror=fail;
    tx.oncomplete=()=>{finished=true;if(written)resolve(answer)};
    req.onsuccess=()=>{
      try {
        const {next,result}=change(req.result);
        answer=result;
        if (next===undefined) { written=true; if(finished)resolve(answer); return; }
        const put=store.put(next,'v1');
        put.onsuccess=()=>{written=true;if(finished)resolve(answer)};
        put.onerror=fail;
      } catch(e) {
        reject(e);
        try { tx.abort(); } catch { /* already stopped */ }
      }
    };
  });
}

export function createRequestStore(factory=()=>globalThis.indexedDB) {
  let tail=Promise.resolve();
  const change=async reduce=>{
    const db=await new Promise((resolve,reject)=>{
      let request,abandoned=false;
      try {request=factory().open('world-engine-requests-v1',1)} catch {reject(unavailable());return;}
      request.onblocked=request.onerror=()=>{abandoned=true;reject(unavailable())};
      request.onupgradeneeded=()=>request.result.createObjectStore(TABLE);
      request.onsuccess=()=>{
        if(abandoned)request.result.close();
        else resolve(request.result);
      };
    });
    try {return await transaction(db,reduce)}
    finally { db.close(); }
  };
  return {
    id:()=>Array.from(globalThis.crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16).padStart(8,'0')).join(''),
    now:()=>Date.now(),
    change(reduce) {
      // Keep settings projections in order in this tab. IndexedDB itself
      // serializes the read/modify/write between separate tabs.
      const result=tail.then(()=>change(reduce));
      tail=result.catch(()=>{});
      return result;
    },
  };
}
