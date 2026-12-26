// Read-only external sources. Never carry a snapshot across chats.
export const COMMUNITY='https://discord.com/channels/1134557553011998840/1580926617251745792';
export function isNewer(latest,local){
 const nums=s=>String(s).replace(/^v/,'').split('.').map(Number);
 if(!/^v?\d+\.\d+\.\d+$/.test(latest))return false;
 const a=nums(latest),b=nums(local.split('-')[0]);
 for(let i=0;i<3;i++)if(a[i]!==b[i])return a[i]>b[i];
 return local.includes('-');
}
export async function notice(repo,fetcher=globalThis.fetch){
 if(!/^[a-z0-9][\w.-]*\/[a-z0-9][\w.-]*$/i.test(repo))throw Error('请先填写公告仓库 owner/repo');
 for(const base of ['https://raw.githubusercontent.com/'+repo+'/main/','https://cdn.jsdelivr.net/gh/'+repo+'@main/']){
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),6000);
  try{
   const r=await fetcher(base+'version.json',{credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',signal:abort.signal});
   if(!r.ok)continue;
   const v=await r.json();
   if(!/^\d+\.\d+\.\d+$/.test(v?.latest)||!Array.isArray(v.changes))continue;
   return {latest:v.latest,important:v.important===true,title:String(v.title||'').slice(0,80),changes:v.changes.slice(0,8).map(x=>String(x).slice(0,120))};
  }catch{}finally{clearTimeout(timer)}
 }
 throw Error('公告源均不可用，可前往社区查看。');
}
export function knotsPreview(bridge,pasted=''){
 const names=new Map(),locations=new Map();
 const clean=x=>typeof x==='string'?x.trim().replace(/[<>\r\n]/g,'').slice(0,60):'';
 const status=bridge?.getStatus?.();
 if(status?.status==='ready'){
  const p=bridge.getPeopleSnapshot?.();
  if(p?.status==='ready'&&p.people?.status==='ready'){
   for(const x of p.people.items||[]){
    const name=clean(x.displayName||x.entityDisplayName);
    if(name&&x.entityId)names.set(name,{name,source:String(x.entityId),aliases:(Array.isArray(x.aliases)?x.aliases:[]).map(clean).filter(Boolean)});
   }
  }
  const q=bridge.getPromptSnapshot?.();
  if(q?.status==='ready')for(const part of ['recall','prequel']){
   for(const m of String(q[part]?.text||'').matchAll(/^(?:当前地点|所在地点|地点名称|地点)[：:]\s*([^\n，。；|<>]{1,36})$/gm)){
    if(clean(m[1]))locations.set(clean(m[1]),part);
   }
  }
 }
 for(const line of pasted.split(/[\n,，、]/)){const name=clean(line);if(name&&!locations.has(name))locations.set(name,'手动')}
 return {identity:JSON.stringify(status?.identity||null),people:[...names.values()],places:[...locations].map(([name,source])=>({name,source}))};
}
export function importKnots(state,preview){
 let count=0;
 for(const [list,rows,prefix] of [[state.actors,preview.people,'e'],[state.places,preview.places,'p']]){
  for(const r of rows){
   if(list.some(x=>x.name===r.name||x.aliases?.includes(r.name)||(prefix==='e'&&x.knotsId===r.source)))continue;
   let id=prefix+'_qqj_'+r.name;
   while(list.some(x=>x.id===id))id+='_';
   list.push({id,name:r.name,source:'千千结/'+r.source,...(prefix==='e'?{knotsId:r.source,aliases:r.aliases,place:null,goal:null,lastSeenFloor:null,alive:true,fromTable:'千千结',schedule:[],abilities:[]}:{links:[]})});
   (state.entityKinds||={})[id]=prefix==='e'?'actor':'place';count++;
  }
 }
 return count;
}
export function knotSources(bridge,hostChatId) {
 try {
  const status=bridge?.getStatus?.();
  if(status?.status!=='ready')return [];
  const q=bridge.getPromptSnapshot?.();
  if(q?.status!=='ready')return [];
  if(q.scope==='latest-prepared' && hostChatId!=null && status.identity?.hostChatId!=null &&
     String(status.identity.hostChatId)!==String(hostChatId))return [];
  if(q.scope==='latest-prepared' && ['qqjChatId','hostChatId'].some(k=>status.identity?.[k]!=null&&q.identity?.[k]!==status.identity[k]))return [];
  return [q.recall?.text,q.prequel?.text].filter(v=>typeof v==='string'&&v.trim());
 } catch {return [];}
}
export function protectKnots(messages,bridge,mask){
 for(const block of new Set(knotSources(bridge))){
  const hits=messages.filter(m=>(m.role==='system'||m.is_system)&&typeof m.content==='string'&&m.content.includes(block));
  if(hits.length!==1)continue;
  const m=hits[0], i=m.content.indexOf(block);
  if(i!==m.content.lastIndexOf(block))continue;
  const body=block.split(/(<[^>]*>|\n)/g).map(x=>!x.trim()||x.startsWith('<')?x:mask(x)).join('');
  m.content=m.content.slice(0,i)+body+m.content.slice(i+block.length);
 }
}
export function initSlots(s){
 if(!Array.isArray(s.apiSlots)||s.apiSlots.length!==3){
   s.apiSlots=[{name:'主力',config:{...s.provider}},{name:'备用',config:{}},{name:'测试',config:{}}];
   s.activeSlot=0;
 }
 if(![0,1,2].includes(s.activeSlot))s.activeSlot=0;
}
export function recordSlot(slot){
 return {begin(){
   const stat=slot.usage||={calls:0,fail:0};
   stat.calls++;
   return (ok,bill)=>{
     if(!ok)stat.fail++;
     for(const k of ['input','output','total']) stat[k]=(stat[k]||0)+(bill?.[k]||0);
     if(bill?.estimated)stat.estimated=true;
   };
 }};
}
