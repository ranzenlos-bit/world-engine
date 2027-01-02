import { otherDisplayForm } from '../domain/legacy-selection.mjs';
import { displayText, embeddedGraph, hasStatusTail, statusTailText } from '../domain/display.mjs';
import { edition, decideEdition, stamp } from '../domain/edition.mjs';

// Preserve a body-only comparison for compact rows with selected variables.
// Recheck the variables and clock normally. Never infer an unchanged body
// from a matching data block alone.
const selectedBody=page=>stamp(JSON.stringify([page.slot,page.page]));
// A revision is a property of a selected row in one chat, never a global
// setting. Transient snapshots keep string references, not full chat clones.
export function createEditions(compat,readText,parse) {
  const runtime=new WeakMap();
  const local=store=>{
    if(!runtime.has(store))runtime.set(store,{seen:new Map(),busy:new Map()});
    return runtime.get(store);
  };
  // Body text can change after a successful intake. The selected answer,
  // its author, generation, variables and structured evidence still have to agree.
  function owner(m,page){
    const i=m.swipe_id??0, rev=compat.revision(m);
    if(m.is_user||m.is_system||['user','system','tool'].includes(m.role)||m.extra?.is_hidden||
       m.extra?.isSmallSys||m.extra?.world_engine_non_story||m.extra?.tool_invocations?.length||
       !compat.selected(m)||compat.temporary(m)||page.embeddedGraph||rev?.stopped)return '';
    return stamp(JSON.stringify([page.slot,m.name,m.role,m.send_date,m.gen_started,m.gen_finished,
      m.extra?.gen_id??m.swipe_info?.[i]?.extra?.gen_id,page.variable,rev?.rewrittenSwipe]));
  }
  function confirm(store,i,m,page){
    if(!i||!page||page.ignore||page.blocked||!page.blocks.length||page.muted||
       store.storyEditions?.[i]!==page||!Object.isExtensible(page))return;
    const value=owner(m,page);
    if(value){
      page.confirmed=value;
      const key=tailKey(m,page,readText(m));
      if(key)page.displayKey=key;
    }
  }
  function displayStamp(m,page,projected,backup,variable=page.variable){
    return stamp(JSON.stringify([page.slot,variable,m.role,m.name,stamp(projected),backup||null,!!m.extra?.world_engine_non_story]));
  }
  // A metadata copy is never the authority. Require the actual, complete
  // selected block. Bind its original bytes and position via displayStamp.
  function tailKey(m,page,text){
    if(!hasStatusTail(text)||page.blocks?.length!==1||page.embeddedGraph)return null;
    const projected=statusTailText(text);
    if(!projected)return null;
    const block=/<ep_delta>([\s\S]*?)<\/ep_delta>/u.exec(projected);
    if(!block||!block[1].trim())return null;
    const i=m.swipe_id??0,copy=m.extra?.world_engine_copies?.[i],raw=m.extra?.world_engine_deltas?.[i];
    if(copy!=null||raw!=null){
      if(copy!==true||typeof raw!=='string')return null;
      const original=block[1].trim();
      if(raw!==original&&(!parse||parse(block[0])?.raw!==raw))return null;
    }
    return displayStamp(m,page,projected,null);
  }
  // Some hosts finish writing variables at the same time as the status
  // panel or inline artwork. Verify the accepted owner and display against
  // the prior variables. This authorizes a fresh parse, never keeping old effects.
  function recheckDisplay(m,now,last){
    if(!last?.confirmed || !last.displayKey || !now.displayKey ||
       last.ignore || last.blocked || last.muted || last.holds?.length ||
       typeof last.variable!=='string' || last.variable===now.variable ||
       last.slot!==now.slot || last.blocks?.length!==1 || now.blocks.length!==1 ||
       last.blocks[0]!==now.blocks[0] || compat.revision(m) ||
       last.confirmed!==owner(m,{...now,variable:last.variable}))return false;
    const text=readText(m);
    if(!/<ep_delta>/i.test(text))return false;
    if(hasStatusTail(text))return false;
    const projected=displayText(text),slot=m.swipe_id??0;
    const backup=m.extra?.world_engine_copies?.[slot]?null:m.extra?.world_engine_deltas?.[slot];
    return !!projected && last.displayKey===displayStamp(m,now,projected,backup,last.variable);
  }
  function read(m){
    const rev=compat.revision(m),swipe=m.swipe_id??0;
    const extra=m.extra;
    const text=readText(m);
    const backup=extra?.world_engine_copies?.[swipe]?null:extra?.world_engine_deltas?.[swipe];
    const now=edition({text,swipe,id:rev?.id,variables:compat.variableSlot(m),
      stopped:!!rev?.stopped,pending:!!rev?.mvuPending,backup});
    if(embeddedGraph(text))now.embeddedGraph=true;
    // Keep the strict key unchanged. The display comparison also binds the
    // position and exact spelling of every data block, slot and variable.
    if(!m.is_user&&!m.is_system&&m.role!=='user'&&m.role!=='system'&&m.role!=='tool'&&
        !rev?.stopped&&!rev?.mvuPending&&!compat.temporary(m)&&compat.selected(m)&&
        !extra?.is_hidden&&!extra?.isSmallSys&&!extra?.tool_invocations?.length){
      const projected=hasStatusTail(text)?null:displayText(text);
      if(projected)now.displayKey=displayStamp(m,now,projected,backup);
      // The host can append its renderer tail after an explicitly empty
      // graph block. This binds the original speaker/slot, never an effect.
      if(!rev&&now.blocks.length===1&&!now.embeddedGraph&&
         /<ep_delta>\s*\{\s*"f"\s*:\s*\[\s*\]\s*\}\s*<\/ep_delta>/u.test(text))
        now.emptyOwner=owner(m,now);
    }
    return now;
  }
  // A truncated selection record is not evidence that a withheld block is
  // new. Keep the hold, and do not let malformed history stop other rows.
  function checked(entry){
    if(!entry||Array.isArray(entry.blocks)&&entry.blocks.every(b=>typeof b==='string'&&b))return entry;
    return {...entry,blocks:[],displayKey:undefined};
  }
  function previous(store,i){
    const v=store.storyEditions?.[i];
    const initial=runtime.get(store)?.seen.get(i);
    if(typeof v==='string'){
      const [key,...blocks]=v.split('|');
      const displayKey=blocks.at(-1)?.startsWith('@')?blocks.pop().slice(1):undefined;
      const confirmed=blocks.at(-1)?.startsWith('!')?blocks.pop().slice(1):undefined;
      const body=blocks.at(-1)?.startsWith('~')?blocks.pop().slice(1):undefined;
      return {key,blocks,displayKey,body,confirmed:confirmed||(initial?.key===key?initial.confirmed:undefined)};
    }
    return checked(v&&initial&&initial.key===v.key?{...v,confirmed:v.confirmed||initial.confirmed,displayKey:v.displayKey||initial.displayKey}:v||initial);
  }
  function inspect(store,chat,i,kind='',last=previous(store,i)) {
    const m=chat[i];
    const rev=compat.revision(m);
    let now=read(m);
    if(last && !rev && last.key!==now.key){
      const other=otherDisplayForm(m,store,i);
      if(other){
        const projected=read(other);
        if(last.key===projected.key)now=projected;
      }
    }
    const source=rev?.sourceSwipe;
    const old=Number.isInteger(source)&&typeof m.swipes?.[source]==='string'?
      edition({text:m.swipes[source],swipe:source}):null;
    const history=Array.isArray(last?.history)?last.history.map(checked):[];
    const anchor=last?.body&&last.body===selectedBody(now)?{...last,slot:now.slot,page:now.page}:last;
    const page=decideEdition(now,anchor,history,old);
    if(now.embeddedGraph||last?.ignore&&!last.blocks.length&&!last.sceneRepair)page.ignore=true;
    const transaction=compat.staging(chat,i);
    const inconsistent=!!rev&&(rev.rewrittenSwipe!==undefined&&rev.rewrittenSwipe!==m.swipe_id||
      !compat.selected(m));
    const sameOwner=!!last?.confirmed&&last.confirmed===owner(m,now);
    const matching=sameOwner&&last.blocks?.length>0&&last.blocks.length===now.blocks.length&&
      last.blocks.every((b,j)=>b===now.blocks[j]);
    // An editor event has different provenance from a swipe or a late renderer.
    // A different object reusing a row number must take the strict revision path.
    const sameRow=local(store).positions?.get(m)===i;
    const emptyMatch=!!last?.emptyOwner&&last.emptyOwner===now.emptyOwner&&
      !last.confirmed&&!last.holds?.length&&last.blocks?.length===1&&last.blocks[0]===now.blocks[0];
    const tail=(matching||emptyMatch)&&sameRow&&!now.embeddedGraph&&!transaction&&!inconsistent&&!rev?.stopped&&!rev?.mvuPending&&
      !last.blocked&&!last.ignore&&!last.muted&&last.displayKey&&tailKey(m,now,readText(m));
    const manual=kind==='edit'&&matching&&sameRow&&!hasStatusTail(readText(m))&&
      !last.blocked&&!last.ignore&&!now.embeddedGraph&&
      (now.displayKey||last.mvuReady&&rev?.mvuPending&&compat.mvuReady(m));
    const samePage=manual||last?.slot===now.slot&&last?.page===now.page;
    const pendingMvu=!!rev?.mvuPending&&!(samePage&&compat.mvuReady(m)&&
      (last?.mvuReady||last?.pendingMvu&&last.variable!==now.variable));
    const stopped=!!rev?.stopped;
    const blocked=transaction||inconsistent||stopped||pendingMvu;
    const sameRepair=!!last?.repairKey&&last.repairKey===repairIdentity(m,page,last.sceneRepair?chat[i-1]:null);
    const changed=last?.key!==page.key||!!last?.blocked!==blocked||!!last?.sceneRepair&&!sameRepair;
    if(tail&&tail===last.displayKey)page.displayKey=tail;
    const displayOnly=!!(changed&&last?.key&&(!last.confirmed||matching)&&!now.embeddedGraph&&!blocked&&!last?.blocked&&!last?.ignore&&
      page.displayKey&&page.displayKey===last?.displayKey&&
      last.blocks?.length===now.blocks.length&&now.blocks.every((b,j)=>b===last.blocks[j]));
    if(changed && page.ignore && !blocked && !now.embeddedGraph && recheckDisplay(m,now,last))page.ignore=false;
    const keepEdit=changed&&manual&&!blocked;
    if(displayOnly||keepEdit){
      page.ignore=false;
      if(last.untimed!=null)page.untimed=last.untimed;
    }
    // A compact row keeps its exact key and accepted owner, without the
    // detailed body history. The same verified answer is still usable.
    if(matching&&!changed&&!last.ignore&&!blocked)page.ignore=false;
    if(matching&&(!changed||displayOnly||keepEdit)&&!blocked&&!page.ignore)page.confirmed=last.confirmed;
    if(sameRepair){
      page.repairKey=last.repairKey;
      if(last.sceneRepair)page.sceneRepair=true;
      page.ignore=true;
      delete page.confirmed;
    }
    if(typeof last?.archiveKey==='string'&&last.archiveKey&&!blocked&&!page.ignore&&(!changed||displayOnly)){
      const key=archiveKey(m,now);
      if(key&&(last.archiveKey===key||displayOnly&&last.archiveKey.split('/')[0]===key.split('/')[0]))
        page.archiveKey=key;
    }
    const holds=Array.isArray(last?.holds)?last.holds:[];
    if(holds.length){
      page.holds=holds;
      if(holds.some(x=>x?.slot===now.slot)){
        page.muted=true;
        page.ignore=true;
        delete page.confirmed;
      }
    }
    return {last,changed,displayOnly,keepEdit,transaction,blocked,stopped,pendingMvu,rev,page:{...page,
      blocked,pendingMvu,mvuReady:!!rev?.mvuPending&&!pendingMvu,
      history:changed&&last&&!last.blocked&&!displayOnly&&!keepEdit?[...history.slice(-7),{
        slot:last.slot,page:last.page,blocks:last.blocks,ignore:last.ignore}]:history}};
  }
  // The archive reads selected words, not late card variables. A content
  // receipt is scoped to a single unchanged speaker, generation and swipe.
  // It can only keep already accepted results, never grant new knowledge.
  function archiveKey(m,page){
    const who=owner(m,{...page,variable:''});
    return who&&who+'/'+stamp(JSON.stringify([page.page,page.blocks,stamp(readText(m))]));
  }
  // Proof for a separately archived body only. It is never a live owner,
  // and can never be passed to confirm or restore the inline delta.
  function repairIdentity(m,page,player=null){
    const slot=m.swipe_id??0;
    const key=stamp(JSON.stringify(['repair-v1',page.slot,m.name,m.role,m.send_date,m.gen_started,
      m.gen_finished,m.extra?.gen_id??m.swipe_info?.[slot]?.extra?.gen_id,slot,page.page,page.blocks,stamp(readText(m))]));
    return player?stamp(JSON.stringify(['scene-repair-v1',key,player.is_user,player.name,player.role,player.send_date,
      player.swipe_id??0,stamp(readText(player))])):key;
  }
  function sameArchiveBody(m,v){
    const {last,page}=v;
    if(!last||!v.changed||v.rev||last.blocked||last.ignore||last.muted||last.holds?.length||
       last.confirmed||page.confirmed||!Array.isArray(last.blocks))return false;
    if(last.archiveKey)return (!page.blocks.length||!!(page.emptyOwner&&last.emptyOwner))&&last.archiveKey===archiveKey(m,page);
    if(page.blocks.length||last.blocks.length)return false;
    if(!last.displayKey||last.variable===page.variable)return false;
    // Legacy detailed pages can replay the comparison with their original
    // variable stamp. A compact page needs its own body+slot proof.
    if(last.body)return last.body===selectedBody(page);
    if(last.slot!=null&&(last.slot!==page.slot||last.page!==page.page))return false;
    const shown=displayText(readText(m));
    return !!shown&&last.displayKey===displayStamp(m,page,shown,null,last.variable??'');
  }
  function seed(store,chat) {
    const cache=local(store);
    cache.positions=new WeakMap();
    cache.hiddenAtLoad=new WeakMap();
    cache.seen.clear();cache.busy.clear();delete cache.waiting;delete cache.live;
    const legacy=new Map();
    // A proven old record can participate without any startup write. Never
    // revive a held page, or infer a graph from a matching piece of prose.
    if(parse&&store.storyEditions)for(const fact of store.state?.facts||[]){
      if(fact?.origin!=='ep_delta'||!Number.isSafeInteger(fact.floor))continue;
      if(!legacy.has(fact.floor))legacy.set(fact.floor,new Set());
      legacy.get(fact.floor).add(fact.content);
    }
    // Capture unmarked history using compact evidence only. Do not initialize
    // progress, write new records or enqueue work from an existing transcript.
    for(let i=0;i<chat.length;i++){
      const m=chat[i];
      if(!m||m.is_user)continue;
      if(m.is_system){
        // A host hide can be undone in place. This is not an edition,
        // a graph receipt or permission to read a still hidden message.
        if(m.is_system===true&&!store.storyEditions?.[i]&&
           !['user','system','tool','function','developer'].includes(m.role)&&
           !compat.revision(m)&&!compat.temporary(m)&&compat.selected(m)){
          const page=read(m);
          if(!page.blocks.length&&!page.embeddedGraph)cache.hiddenAtLoad.set(m,{floor:i,key:page.key});
        }
        continue;
      }
      cache.positions.set(m,i);
      const saved=store.storyEditions?.[i];
      if(saved){
        // Older detailed records can be compared on future edits only if
        // we saw the exact original at load. A held block stays held.
        const prior=previous(store,i);
        if(prior&&!prior.confirmed&&!prior.blocked&&!prior.muted&&!prior.ignore&&
            (prior.ignore===false||prior.displayKey)&&(!prior.displayKey||legacy.has(i))){
          const current=read(m);
          if(prior.key===current.key){
            if(legacy.has(i)&&!current.embeddedGraph&&current.blocks.length===1&&
               prior.blocks?.length===1&&prior.blocks[0]===current.blocks[0]){
              const text=readText(m);
              const facts=text.includes('<ep_delta>')&&parse(text)?.delta?.facts;
              if(facts?.length&&facts.every(f=>legacy.get(i).has(f.content)))current.confirmed=owner(m,current);
            }
            cache.seen.set(i,current);
          }
        }
      }else cache.seen.set(i,read(m));
    }
  }
  function save(store,i,page,message){
    if(!store.storyEditions)store.storyEditions={};
    const entries=store.storyEditions;
    entries[i]=page;
    const cache=local(store);
    cache.seen.delete(i);
    if(message)(cache.positions??=new WeakMap()).set(message,i);
    // Keep a bounded detailed window. Older rows retain just the original
    // checksum and block identities for same-floor edits after a reload.
    const keys=Object.keys(entries);
    if(keys.length>24)for(const k of keys.slice(0,-24)){
      const entry=entries[k];
      if(!entry||typeof entry==='string'||entry.repairKey||entry.blocked||entry.mvuReady||entry.holds?.length)continue;
      if(!Array.isArray(entry.blocks)||entry.ignore&&!entry.blocks.length)continue;
      const displayKey=!entry.ignore&&entry.displayKey;
      if((entry.archiveKey||entry.emptyOwner&&displayKey)&&!entry.ignore&&!entry.confirmed){
        // The slot/body comparison is still required by decideEdition.
        // Re-compressing a compact record must not replace that proof.
        if(entry.body&&!entry.page)continue;
        entries[k]={key:entry.key,blocks:entry.blocks,body:selectedBody(entry),displayKey,
          ...(entry.archiveKey?{archiveKey:entry.archiveKey}:{}),
          ...(entry.emptyOwner?{emptyOwner:entry.emptyOwner}:{}),
          ...(entry.untimed!=null?{untimed:entry.untimed}:{})};
      }else if(entry.untimed!=null){
        if(entry.history)entries[k]={key:entry.key,blocks:entry.blocks,untimed:entry.untimed,displayKey};
      }else {
        const body=!entry.ignore&&entry.variable&&entry.slot&&entry.page?selectedBody(entry):null;
        entries[k]=[entry.key,...entry.blocks,...(body?['~'+body]:[]),
          ...(entry.confirmed?['!'+entry.confirmed]:[]),...(displayKey?['@'+displayKey]:[])].join('|');
      }
    }
  }
  function trim(store,n) {
    for(const k of Object.keys(store.memoryDecisions||{}))if(+k>=n)delete store.memoryDecisions[k];
    for(const k of Object.keys(store.storyEditions||{}))if(+k>=n)delete store.storyEditions[k];
    const data=local(store);
    for(const k of data.seen.keys())if(k>=n)data.seen.delete(k);
    if(data.waiting?.floor>=n)delete data.waiting;
  }
  function waiting(store,chat){
    if(!store||!chat)return false;
    if(compat.staging(chat)||local(store).waiting||local(store).busy.size)return true;
    return Object.entries(store.storyEditions||{}).some(([i,e])=>chat[i]&&e?.blocked);
  }
  // Reading a recap must not seed a new branch or initialize its runtime.
  function unsettled(store,chat){
    const data=runtime.get(store);
    return !!(data?.fault||data?.waiting||data?.busy.size||compat.staging(chat));
  }
  return {seed,inspect,save,trim,previous,local,waiting,unsettled,read,confirm,owner,sameArchiveBody,archiveKey,repairIdentity};
}
