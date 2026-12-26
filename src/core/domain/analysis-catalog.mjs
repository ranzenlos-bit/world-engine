// Input is the current inventory, after scope and continuity projection.
// Keep private source names, raw ids and titles local. A candidate still
// requires an explicit player selection and a current preview.
export function catalog(view){
  const rows=[],sources=[];
  for(const source of view.sources){
    const {role,total,status,disabled,invalid}=source;
    const count={role,status,total,disabled,invalid,available:0};
    sources.push(count);
    if(view.blocked||status!=='ready'||source.shared||source.review||
       !['bound','embedded'].includes(role)||!source.projected||
       source.projected.referenceOnly||!source.usable)continue;
    for(const e of source.usable.entries){
      const uid=e.uid??e.id;
      if(!(Number.isSafeInteger(uid)&&uid>=0||typeof uid==='string'&&uid.trim()===uid&&uid)||
         e.currentSelection||e.constant!==true||e.disable||e.disabled||e.enabled===false||
         e.isSecret||e.private||e.isPublic===false||typeof e.content!=='string'||!e.content.trim())continue;
      const title=String(e.comment||e.name||e.title||'');
      if(/<%|%>|{{|}}|^\s*@@|TavernDB-ACU-|<script\b|<table\b|<ep_delta\b|^\s*\|.*\||秘密|私密|隐藏身份|仅供|不公开|机密|API[_ -]?KEY|Bearer\s+/im.test(title+'\n'+e.content))continue;
      const rank=/规则|限制|条件|协议|期限|禁令|结算/.test(title)?2:1;
      rows.push({id:'r'+rows.length,role,source:source.name,uid,title,text:e.content,rank});
      count.available++;
    }
  }
  return {sources,rows};
}

// Accept only row objects from this exact catalog. A stale selection cannot
// follow a reused ordinal into a newer book. Do not pass unchecked text on.
export function selectedRows(local,chosen){
  return local.rows.filter(row=>chosen.has(row)).map(({id,text,rank})=>({id,text,rank,allowed:true}));
}
