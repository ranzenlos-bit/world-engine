import {inspectArchive,reject} from '../domain/continuation.mjs';
import {snapshot, compareBytes, copyBlob, verifyFile} from './archive-file.mjs';

// Private inputs stay here. Callers only receive progress, counts and results.
export function createContinuation({capture,validate,identity,download}){
  let selected=null,pending=null;
  function reset(){
    const old=pending;
    pending=null;selected=null;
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
      selected=null;
      const source=capture(file),guard=bound(source,check);
      guard();
      const plan=await snapshot(await source.read(signal),{validate,compare:source.compare},guard);
      guard();
      source.confirm?.(plan);
      selected={source,plan,issued:null};
      return plan.preview;
    });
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
  return {preview,confirm,verify,reset};
}
