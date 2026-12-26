// Compact change indicators for persisted chat metadata, never credentials
// or authority. In-flight operations additionally compare the live objects.
export function stamp(s) {
  let a=2166136261,b=5381;
  for(let i=0;i<s.length;i++){
    const c=s.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b,33)^c;
  }
  return s.length+'.'+(a>>>0).toString(36)+'.'+(b>>>0).toString(36);
}
function canonical(block){
  const v=block.trim();
  try{
    return JSON.stringify(JSON.parse(v),(_,o)=>{
      if(o&&typeof o==='object'&&!Array.isArray(o))return Object.fromEntries(Object.keys(o).sort().map(k=>[k,o[k]]));
      return o;
    });
  }catch{return v}
}
export function edition({text,swipe=0,id='',variables='',pending=false,stopped=false,backup=''}){
  const blocks=[];
  const body=text.replace(/<(ep_delta|ta_graph_delta|graph_op)\b[^>]*>([\s\S]*?)(?:<\/\1\s*>|$)/gi,(_,tag,raw)=>{
    blocks.push(stamp(tag.toLowerCase()+canonical(raw)));return '';
  });
  if(!blocks.length&&backup)blocks.push(stamp('ep_delta'+canonical(backup)));
  const page=stamp(body.trim());
  const slot=swipe+'.'+stamp(String(id));
  const variable=variables?stamp(variables):'';
  return {key:stamp(JSON.stringify([slot,page,blocks,variable,pending,stopped])),slot,page,blocks,variable};
}
export function decideEdition(now,last,history=[],oldSwipe=null) {
  const known=[last,...history,oldSwipe].filter(Boolean);
  const prior=known.find(x=>x.slot===now.slot&&x.page===now.page&&
     x.blocks?.length===now.blocks.length&&x.blocks.every((d,i)=>d===now.blocks[i]));
  const carried=now.blocks.some(d=>known.some(x=>x.page!==now.page&&x.blocks?.includes(d)));
  const ambiguous=now.blocks.length>1&&new Set(now.blocks).size!==now.blocks.length;
  const ignore=ambiguous||(prior?!!prior.ignore:carried);
  return {...now,ignore};
}
