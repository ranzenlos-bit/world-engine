// Choose one compatible batch per advance. Never turn a split into extra calls.
// All inputs are ephemeral. A task reference is a requirement, not a grant.
const privateWork=/密谋|秘密|保密|机密|私下|底价|暗杀|潜伏|卧底|竞标|竞拍|竞价|投标|伏击|敌对|争夺|对抗|阻止|破坏对方|互斥/u;
const restricted=f=>!!(f.isSecret||f.requiresAbilities?.length||f.isPublic===false);
const textOf=({actor,task})=>[actor.goal,task.goal,task.next].filter(Boolean).join('\n');
const depends=t=>Array.isArray(t.dependsOn)?t.dependsOn:t.dependsOn?[null]:[];
export const references=x=>[x.task.needsFactId,x.task.deadlineFactId,x.task.routineFactId,x.trigger?.source].filter(Boolean);
export function privateTask(row,facts){
  const t=row.task;
  return !!(t.isSecret||row.actor.isSecret||t.private||t.opposes||t.conflictsWith?.length||
    privateWork.test(textOf(row))||references(row).some(id=>facts.has(id)&&restricted(facts.get(id))));
}
export function batchFor(rows,{facts,knowledge,floor,capacity=Infinity}){
  const original=(id,key)=>{
    const grant=knowledge.get(id,key);
    return grant?.original===true && Number.isSafeInteger(grant.grant?.knownAtFloor) &&
      grant.grant.knownAtFloor>=0 && grant.grant.knownAtFloor<=floor;
  };
  function compatible(group){
    const ids=group.map(x=>x.actor.id);
    // An old task can have no reference. It can join a public view without
    // contributing any unverified text. Explicit prerequisites remain mandatory.
    return (ids.length===1||!group.some(x=>privateTask(x,facts))) &&
      group.every(x=>references(x).every(k=>facts.has(k)&&ids.every(id=>original(id,k))&&knowledge.shared(ids,k)?.original));
  }
  const candidates=[],held=new Map();
  // Include prerequisites in the same scope or leave the dependent pending.
  const byName=new Map(rows.map(x=>[x.actor.name,x]));
  for(const row of rows){
    if(candidates.includes(row))continue;
    const unit=new Set(),visiting=new Set();
    // The ranker passes at most twelve rows. Reject cycles before billing.
    function include(x){
      if(!x||visiting.has(x))return false;
      if(unit.has(x))return true;
      visiting.add(x);
      if(!depends(x.task).every(name=>include(byName.get(name))))return false;
      visiting.delete(x);unit.add(x);return true;
    }
    const missing=!include(row)||unit.size>capacity;
    const group=Array.from(new Set([...candidates,...unit]));
    if(!missing&&compatible(group))candidates.splice(0,candidates.length,...group);
    else held.set(row,missing?'依赖的行动暂不可用':'等待分开处理或核实共同依据');
  }
  const isolated=candidates.some(x=>privateTask(x,facts));
  return {candidates,held,isolated};
}

// Build display copies only. The full graph is still used for validation,
// rollback, actual permissions and settlement. No digest or table grants access.
export function materialFor(state,selection,candidates,floor){
  const ids=candidates.map(x=>x.actor.id);
  const {facts,knowledge}=selection;
  const common=ids.length>1;
  const visible=[];
  for(const f of facts.values()){
    if(common&&restricted(f))continue;
    if(!knowledge.shared(ids,f.id)?.original)continue;
    if(ids.every(id=>{
      const at=knowledge.get(id,f.id)?.grant?.knownAtFloor;
      return Number.isSafeInteger(at)&&at>=0&&at<=floor;
    }))visible.push(f);
  }
  const places=new Set(visible.map(f=>f.placeId).filter(Boolean));
  const rows=candidates.map(({actor,score,task})=>{
    if(!common)return {actor,score,reasons:[task.goal,task.next].filter(Boolean)};
    const goal=[task.next,task.goal].find(s=>s&&visible.some(f=>f.content?.includes(s)&&f.content.includes(actor.name)));
    const {id,name,abilities}=actor;
    return {actor:{id,name,goal,abilities,aliases:[]},score,reasons:goal?[goal]:[]};
  });
  if(!common)places.add(candidates[0].actor.place);
  const graph={actors:rows.map(x=>x.actor),facts:visible,grants:state.grants,
    places:state.places.filter(p=>places.has(p.id)),arcs:[]};
  return {state:graph,candidates:rows,worldbookDict:null,books:null,chat:[],summarySoFar:''};
}
