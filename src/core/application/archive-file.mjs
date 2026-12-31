// Binary snapshots keep the source outside the JS string heap. Never keep a
// mutable file handle as part of the output. All checks cover the complete file.
import { beginArchive, copyHeader, copyIdentity, copyParts, reject } from '../domain/continuation.mjs';

const BLOCK = 1024 * 1024;
const mime = {type:'application/octet-stream'};
const size = file => {
  if(!Number.isSafeInteger(file?.size) || file.size<1 || typeof file.slice!=='function')reject('read');
  return file.size;
};
const decoder = () => new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const bytes = text => new TextEncoder().encode(text).length;

async function block(file,offset,end,check) {
  check();
  const part=file.slice(offset,end);
  if(part.size!==end-offset || typeof part.arrayBuffer!=='function')reject('read');
  const data=new Uint8Array(await part.arrayBuffer());
  check();
  if(data.length!==end-offset)reject('read');
  return data;
}

function decode(data) {
  try{return decoder().decode(data)}catch{reject('format')}
}

// The host export API gives us an existing JS string. Never make a second
// full UTF-8 copy all at once. Keep surrogate pairs on the same side of a cut.
async function* blocks(input,check) {
  if(typeof input!=='string'){
    const n=size(input);
    for(let i=0;i<n;i+=BLOCK)yield await block(input,i,Math.min(n,i+BLOCK),check);
    if(input.size!==n)reject('stale');
    return;
  }
  if(!input)reject('format');
  const encoder=new TextEncoder();
  let lastYield=Date.now();
  for(let i=0;i<input.length;){
    if(Date.now()-lastYield>=45){
      await new Promise(resolve=>setTimeout(resolve,0));
      lastYield=Date.now();
    }
    check();
    let end=Math.min(input.length,i+BLOCK/4);
    if(end<input.length && /[\uD800-\uDBFF]/.test(input[end-1]))end--;
    const part=input.slice(i,end);
    if(part.isWellFormed ? !part.isWellFormed() : /[\uD800-\uDFFF]/u.test(part))reject('format');
    yield encoder.encode(part);
    i=end;
  }
}

// Newlines are single ASCII bytes in UTF-8. Decode a complete row only once,
// including a multibyte code point or CRLF split across two blocks.
async function* lines(file,freeze,check) {
  let start=0,offset=0,pending=[];
  function assembleRow(piece,stop) {
    if(!pending.length)return piece;
    const data=new Uint8Array(stop-start);
    let at=0;
    for(const chunk of pending){ data.set(chunk,at);at+=chunk.length }
    data.set(piece,at);
    pending=[];
    return data;
  }
  for await(const data of blocks(file,check)){
    freeze.push(new Blob([data],mime));
    let i=0;
    for(let end=data.indexOf(10);end>=0;end=data.indexOf(10,i)){
      const stop=offset+end;
      yield {text:decode(assembleRow(data.subarray(i,end),stop)),start,stop,lf:true};
      start=stop+1;
      i=end+1;
    }
    if(i<data.length)pending.push(data.subarray(i));
    offset+=data.length;
  }
  if(!start)reject('header');
  if(pending.length)yield {text:decode(assembleRow(new Uint8Array(),offset)),start,stop:offset,lf:false};
}

export async function snapshot(file,options,check) {
  const freeze=[],patches=[],conflicts=[];
  let reader,start;
  for await(const row of lines(file,freeze,check)){
    if(!reader){
      if(!row.stop || !row.lf)reject('header');
      reader=beginArchive(row.text,options);
      start=row.stop-(row.text.endsWith('\r')?1:0);
    }else{
      const edit=reader.add(row.text,options?.onConflicts ?
        (floor,code)=>conflicts.push({floor,code,start:row.start,stop:row.stop}) : undefined);
      if(edit>=0)patches.push(row.start+bytes(row.text.slice(0,edit)));
    }
  }
  if(!reader)reject('empty');
  check();
  let plan;
  try { plan=reader.finish() }
  catch(e){
    if(e.message==='swipe' && options?.onConflicts && conflicts.length===e.diagnostics?.blocked){
      // The failed preview can only read one frozen row. Never give it a copy plan.
      options.onConflicts(conflictReader(new Blob(freeze,mime),conflicts));
    }
    throw e;
  }
  return {...plan,raw:new Blob(freeze,mime),start,patches};
}

function conflictReader(raw,conflicts) {
  return async (index,check)=>{
    if(!Number.isSafeInteger(index)||index<0||index>=conflicts.length)reject('select');
    const {floor,code,start,stop}=conflicts[index];
    const line=decode(await block(raw,start,stop,check));
    return {floor,code,line,row:JSON.parse(line)};
  };
}

export async function compareBytes(expected,actual,check,code) {
  const n=size(expected);
  if(typeof actual!=='string' && size(actual)!==n)reject(code);
  let offset=0;
  for await(const b of blocks(actual,check)){
    if(offset+b.length>n)reject(code);
    const a=await block(expected,offset,offset+b.length,check);
    for(let i=0;i<a.length;i++)if(a[i]!==b[i])reject(code);
    offset+=b.length;
  }
  if(offset!==n)reject(code);
  check();
}

export function copyBlob(plan,id,repair) {
  const result=new Blob(copyParts(plan,id,repair),mime);
  if(result.size<=plan.raw.size-plan.start)reject('read');
  return result;
}
export async function verifyFile(plan,id,file,check) {
  // On a later re-open we no longer know the issued identity. Only accept a
  // fresh UUID plus exact expected header and message bytes for this source.
  if(!id){
    const old=plan.header.chat_metadata.integrity;
    const sample=old==='00000000-0000-4000-8000-000000000000'
      ? '00000000-0000-4000-8000-000000000001' : '00000000-0000-4000-8000-000000000000';
    const length=bytes(copyHeader(plan,sample,true));
    if(size(file)!==length+plan.raw.size-plan.start)reject('mismatch');
    // An unrelated file without a newline must not become one giant string.
    const first=await block(file,0,length,check);
    id=copyIdentity(decode(first));
  }
  if(!id)reject('mismatch');
  await compareBytes(copyBlob(plan,id,true),file,check,'mismatch');
}
