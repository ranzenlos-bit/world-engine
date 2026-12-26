// Evaluate explicit dependencies only. Unknown evidence is not a retraction;
// a group with no prerequisites is an explicit independent witness.
export function revisionScope(rows,removed) {
  const valid=id=>typeof id==='string'&&!!id.trim();
  const fail=()=>{throw TypeError('依据结构无法核对')};
  if(!Array.isArray(rows)||!Array.isArray(removed))fail();
  const ids=new Set(),users=new Map(),status=new Map(),queue=[];
  function mark(id,state){
    if(!status.has(id)){status.set(id,state);queue.push(id)}
  }
  for(const id of removed){if(!valid(id))fail();mark(id,'drop')}
  for(const row of rows){
    if(!row||typeof row!=='object'||Array.isArray(row)||!Object.hasOwn(row,'id')||!valid(row.id)||ids.has(row.id))fail();
    ids.add(row.id);
    const supports=Object.hasOwn(row,'supports')?row.supports:[];
    if(!Array.isArray(supports))fail();
    const owner={id:row.id,possible:supports.length};
    for(const members of supports){
      if(!Array.isArray(members))fail();
      const group={owner,left:members.length,rejected:false};
      if(!group.left)mark(row.id,'keep');
      for(const need of members){
        if(!valid(need))fail();
        if(!users.has(need))users.set(need,[]);
        users.get(need).push(group);
      }
    }
  }
  for(let i=0;i<queue.length;i++){
    const id=queue[i];
    for(const g of users.get(id)||[]){
      if(g.rejected||status.has(g.owner.id))continue;
      if(status.get(id)==='drop'){
        g.rejected=true;
        if(!--g.owner.possible)mark(g.owner.id,'drop');
      }else if(!--g.left)mark(g.owner.id,'keep');
    }
  }
  const result={keep:[],drop:[],pending:[]};
  for(const id of ids)result[status.get(id)||'pending'].push(id);
  return result;
}
