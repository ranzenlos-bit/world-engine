import { selectionIssue } from './legacy-selection.mjs';

// Ordinary copies change only the header. A separately confirmed single-choice
// repair can replace one numeric byte per affected row and nothing else.
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KEY='world_engine_v1';
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v);
const number=v=>Number.isSafeInteger(v)&&v>=0;
const own=(o,k)=>Object.hasOwn(o,k);
export function reject(code){throw new Error(code)}
function parse(line){
  let value;
  try{value=JSON.parse(line)}catch{reject('format')}
  if(!object(value))reject('format');
  return value;
}
function readHeader(line){
  const h=parse(line);
  if(!object(h.chat_metadata)||own(h,'mes')||h.is_group||h.group_id!=null)reject('header');
  // A duplicate key, oversized integer or rounded decimal must never silently
  // disappear in another plugin's metadata. Keep uncertain headers read-only.
  const normalized=JSON.stringify(h);
  if(line.trim()!==normalized){
    const compact=line.replace(/"(?:[^"\\]|\\.)*"|\s+/g,s=>s[0]==='"'?JSON.stringify(JSON.parse(s)):'');
    if(compact!==normalized)reject('lossy');
  }
  const md=h.chat_metadata;
  if(Object.keys(md).some(k=>/^world_engine_v/i.test(k)&&k!==KEY))reject('version');
  if(own(md,'integrity')&&typeof md.integrity!=='string')reject('header');
  return h;
}
function validGraph(state,validate){
  if(state==null)return;
  if(!object(state)||state.version!==1||!['actors','places','facts','flags','grants'].every(k=>Array.isArray(state[k])))reject('version');
  if(state.backfillMeta!=null){
    const b=state.backfillMeta;
    if(!object(b)||b.sourceVersion!=null&&b.sourceVersion!==1||
      ['doneFloors','doneBaiBaiNodeIds','sources'].some(k=>b[k]!=null&&!Array.isArray(b[k])))reject('version');
  }
  let ok=false;
  try{ok=validate?.(state)?.ok===true}catch{ /* malformed references */ }
  if(!ok)reject('graph');
}
function checkProgress(q,count){
  if(!object(q)||!number(q.every)||!q.every||!number(q.cycle)||!Array.isArray(q.floors)||
     !Number.isSafeInteger(q.through)||q.through< -1||q.through>=count||
     q.floors.some((f,i)=>!number(f)||f<=0||f>q.through||i>0&&f<=q.floors[i-1])||
     q.epoch!=null&&!number(q.epoch))reject('progress');
}
function checkEncoding(text) {
  if (text.includes('\uFFFD') || text.includes('\0')) reject('format');
}

export function beginArchive(first, {validate,compare} = {}) {
  checkEncoding(first);
  const header=readHeader(first.replace(/^\uFEFF/,''));
  const md=header.chat_metadata;
  const store=own(md,KEY)?md[KEY]:{};
  if(object(store)&&Object.keys(store).length&&!['state','summary','lastGraph','cadence','simLastTurn','livingPrefs','continuation'].some(k=>own(store,k)))reject('version');
  if(!object(store)||store.version!=null&&store.version!==1||
    store.backfillHead!=null&&(typeof store.backfillHead!=='string'||!/^[a-f0-9]{32}$/.test(store.backfillHead)))reject('version');
  if(own(store,'continuation'))reject(store.continuation?.version===1?'already':'version');
  validGraph(store.state,validate);
  let count=0,choices=0,blocked=0,displayCount=0;
  const issues=[],display=[],repairs=[];
  function block(code){
    if(issues.length<8)issues.push({floor:count,code});
    blocked++;
  }
  function add(line, onBlocked) {
    const before=blocked;
    checkEncoding(line);
    const row=parse(line);
    if(typeof row.mes!=='string'||typeof row.name!=='string'||typeof row.is_user!=='boolean'||
       row.is_system!=null&&typeof row.is_system!=='boolean'||own(row,'chat_metadata'))reject('message');
    if(compare)compare(row,count,line);
    const issue=selectionIssue(row,store,count);
    let edit=-1;
    if(issue==='repair'||issue==='display'){
      // Require exact native serialization for exceptions. Duplicate keys,
      // imprecise numbers and ambiguous spellings cannot be repaired.
      const exact=JSON.stringify(row);
      if(exact!==line.trimEnd())block('ambiguous');
      else if(issue==='display'){
        if(display.length<8)display.push(count);
        displayCount++;
      }else{
        const fixed=JSON.stringify({...row,swipe_id:0});
        let i=0;
        while(i<exact.length&&exact[i]===fixed[i])i++;
        if(exact[i]!=='1'||fixed[i]!=='0'||fixed.slice(i+1)!==exact.slice(i+1))block('ambiguous');
        else { repairs.push(count);edit=i; }
      }
    }else if(issue)block(issue);
    // Let the file reader index blocked rows without sending any text to diagnostics.
    if(blocked!==before)onBlocked?.(count,issue==='display'||issue==='repair'?'ambiguous':issue);
    count++;choices+=Math.max(0,(row.swipes?.length||1)-1);
    return edit;
  }
  function finish(){
    if(blocked){
      const err=new Error('swipe');
      err.diagnostics={count,blocked,issues,displayCount,repairCount:repairs.length};
      throw err;
    }
    if(!count)reject('empty');
    if(store.cadence!=null)checkProgress(store.cadence,count);
    if(store.simLastTurn!=null&&(!Number.isSafeInteger(store.simLastTurn)||store.simLastTurn< -1||store.simLastTurn>=count))reject('progress');
    const mode=store.state||store.cadence?.floors.length||store.cadence?.cycle||store.summary||
      store.simLastTurn>=0||store.lastCycle||store.lastSimReport||store.lastGraph?'upgrade':'start';
    const graph=store.state,q=store.cadence;
    const preview=Object.freeze({mode,count,choices,actors:graph?.actors.length||0,facts:graph?.facts.length||0,
      grants:graph?.grants.length||0,every:q?.every||0,progress:q?q.floors.length%q.every:0,
      displayCount,display:Object.freeze(display),repairs:Object.freeze(repairs)});
    return {header,preview};
  }
  return {add,finish};
}

// Synchronous path for host strings. File offsets are handled by the chunk reader.
export function inspectArchive(raw,options={}){
  if(typeof raw!=='string'||!raw)reject('format');
  const start=raw.indexOf('\n');
  if(start<=0)reject('header');
  const reader=beginArchive(raw.slice(0,start),options),patches=[];
  for(let i=start+1;i<raw.length;){
    const lineEnd=raw.indexOf('\n',i),end=lineEnd===-1?raw.length:lineEnd;
    const edit=reader.add(raw.slice(i,end));
    if(edit>=0)patches.push(i+edit);
    i=end+1;
  }
  return {...reader.finish(),raw,start:raw[start-1]==='\r'?start-1:start,patches};
}

export function copyHeader(plan,integrity,repair=false){
  const {header,preview:{mode,count,repairs}}=plan;
  const md=header.chat_metadata;
  if(typeof integrity!=='string'||!uuid.test(integrity)||md.integrity===integrity)reject('identity');
  if(repairs.length && repair!==true)reject('repair');
  const next={...md[KEY]};
  delete next.backfillHead;
  delete next.backfillTrail;
  if(next.cadence)next.cadence={...next.cadence,through:count-1};
  next.continuation={version:1,mode,through:count-1};
  if(repairs.length)next.continuation.swipeRepairs=repairs.map(floor=>({floor,from:1,to:0}));
  return JSON.stringify({...header,chat_metadata:{...md,integrity,[KEY]:next}});
}

export function copyParts(plan,id,repair=false){
  const parts=[copyHeader(plan,id,repair)];
  let from=plan.start;
  for(const at of plan.patches){
    parts.push(plan.raw.slice(from,at),'0');
    from=at+1;
  }
  parts.push(plan.raw.slice(from));
  return parts;
}
export function makeCopy(plan,integrity,repair=false){
  return copyParts(plan,integrity,repair).join('');
}
export function copyIdentity(line) {
  const id=readHeader(line).chat_metadata.integrity;
  if(!uuid.test(id))reject('mismatch');
  return id;
}
export function checkCopy(plan,raw){
  const cut=raw.indexOf('\n');
  if(cut<0)reject('mismatch');
  const id=copyIdentity(raw.slice(0,cut));
  if(makeCopy(plan,id,true)!==raw)reject('mismatch');
  return true;
}
