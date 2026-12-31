import {inspectArchive,reject} from '../domain/continuation.mjs';
import {reviewDifference} from '../domain/legacy-selection.mjs';
import {snapshot, compareBytes, copyBlob, verifyFile} from './archive-file.mjs';

// Only an explicit review can expose a bounded text excerpt. No draft text in errors.
export function createContinuation({capture,validate,identity,download}){
  let selected=null,pending=null,review=null;
  function reset(){
    const old=pending;
    pending=null;selected=null;review=null;
    old?.abort();
  }
  async function use(action){
    if(pending)reject('busy');
    const ticket=new AbortController();
    pending=ticket;
    const check=()=>{if(ticket!==pending||ticket.signal.aborted)reject('stale')};
    try{
      const value=await action(ticket.signal,check);
      check();
      return value;
    }finally{if(pending===ticket)pending=null}
  }
  function bound(source,check){
    return ()=>{check();if(!source.valid())reject('stale')};
  }
  function preview(file){
    return use(async(signal,check)=>{
      selected=null;review=null;
      const source=capture(file),guard=bound(source,check);
      guard();
      const plan=await snapshot(await source.read(signal),{
        validate,compare:source.compare,
        onConflicts:read=>{ guard();review={read,source} }
      },guard);
      guard();
      source.confirm?.(plan);
      selected={source,plan,issued:null};
      return plan.preview;
    });
  }
  // No selected plan exists after a failed preview. Never retry a host export here.
  async function inspect(index,reveal=false){
    const job=review;
    if(!job || pending || selected)reject('select');
    const guard=bound(job.source,()=>{if(job!==review)reject('stale')});
    guard();
    const {floor,code,line,row}=await job.read(index,guard);
    guard();
    job.source.compare?.(row,floor,line);
    return {floor,code,...reviewDifference(row,code,reveal===true)};
  }
  function confirm(repair=false){
    return use(async(signal,check)=>{
      const job=selected;
      if(!job)reject('select');
      if(job.issued)reject('issued');
      const {source,plan}=job;
      if(!!plan.preview.repairs.length!==(repair===true))reject('repair');
      const guard=bound(source,check);
      guard();
      return source.locked(async valid=>{
        const current=()=>{guard();if(!valid())reject('stale')};
        current();
        const latest=await source.read(signal);
        current();
        await compareBytes(plan.raw,latest,current,'stale');
        current();
        // Never yield after checking the current live rows. An earlier row can
        // have changed while asynchronous comparison read the tail.
        if(source.compare){
          const live=inspectArchive(latest,{validate,compare:source.compare});
          source.confirm?.(live);
        }
        const id=identity();
        const result=copyBlob(plan,id,repair);
        current();
        download(result,'世界引擎-续玩副本-'+id+'.jsonl');
        job.issued=id;
        return 'requested';
      });
    });
  }
  function verify(file){
    return use(async(signal,check)=>{
      const job=selected;
      if(!job)reject('select');
      const guard=bound(job.source,check);
      guard();
      await verifyFile(job.plan,job.issued,file,guard);
      guard();
      return 'verified';
    });
  }
  return {preview,confirm,verify,reset,inspect};
}
