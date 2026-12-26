// Convert snapshots into a private graph. No host writes, callbacks or model calls.
function fromBook(c,state,data,{bookName,includeOther,parseTables,lore,override,historyOnly}){
  const schema=override || c.detectSchema(data).schema;
  let stat;
  let extraRosterStat = null;
  if (schema === 'city' || schema === 'region') {
    const sk = c.buildSkeleton(data, { schema });
    stat = c.applySkeleton(state, sk, { bookName });
    if (schema === 'region') c.linkSameRegion(state, 2);
    const extraPlan = c.buildRoster(data, { kinds: ['actor', 'faction'] });
    if (extraPlan.total) {
      extraRosterStat = c.applyRoster(state, extraPlan, { bookName });
      state.worldbookImports[bookName] = {
        at: new Date().toISOString(),
        mode: 'skeleton+roster',
        schema,
        ...stat,
        actors: extraRosterStat.actors,
        aliases: extraRosterStat.aliases,
      };
    }
  } else {
    const plan = c.buildRoster(data, {
      kinds: includeOther
        ? ['actor', 'place', 'faction', 'skill', 'item', 'other']
        : ['actor', 'place', 'faction', 'skill', 'item'],
      assumeKind: schema === 'role' ? 'actor' : undefined,
    });
    stat = c.applyRoster(state, plan, { bookName });
  }
  let tableStat = null;
  if (parseTables) {
    const tp = c.planFromTables(data,{historyOnly:historyOnly});
    if (tp.stats.tables) tableStat = c.applyTablePlan(state, tp, { bookName });
  }
  let loreCount = 0;
  if (lore) {
    const lorePlan = c.planImport(data, { includeLore: true, kinds: [] });
    const r2 = c.applyWorldbook(state, lorePlan, { bookName });
    loreCount = r2.loreFacts;
  }
  c.buildCanonical(state);
  return {schema,stat,extraRosterStat,tableStat,loreCount,actors:state.actors.length,
    places:state.places.length,facts:state.facts.length,grants:state.grants.length};
}
export function createImports(c,operations){
  return function importData({kind,read,watch,options={},automatic=false}){
    return operations.execute({allowEmpty:true, watch, fields:automatic?['lastGraph']:[]},async (draft,valid)=>{
      const source=await read();
      if(!valid())return {ok:false};
      if(!source)return {ok:false,error:'没有读取到可导入的记录'};
      let info;
      if(kind==='worldbook')info=fromBook(c,draft,source,options);
      else if(kind==='knots'){
        if(JSON.stringify(source)!==options.expected)return {ok:false,error:'快照已变，请重新预览'};
        info={added:c.importKnots(draft,source)};
        c.buildCanonical(draft);
      }else{
        if(kind==='baibai')info=c.syncBaiBaiSnapshotToState(draft,source,{floor:options.floor});
        else if(kind==='haro')info=c.mergeHaroSnapshotIntoState(draft,source);
        else return {ok:false,error:'未支持的来源'};
        if(!info.ok)return {ok:false,error:'没有可用的快照，原档未改动'};
        if(automatic&&!info.factsAdded)return {skipped:'没有新增事实'};
      }
      return {ok:true,info,fields:automatic?{lastGraph:null}:{}};
    });
  };
}
