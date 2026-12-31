// Read-only observation model. Keep it independent of the host, chat metadata,
// current speaker, clock and renderer. IDs, never display names, join records.
const rows=x=>Array.isArray(x)?x:[];
const dated=x=>Number.isSafeInteger(x)&&x>=0;
const key=x=>typeof x==='string'&&!!x.trim();
const text=x=>typeof x==='string'?x.trim():'';
const cmp=(a,b)=>a<b?-1:a>b?1:0;
function unique(list){
 const index=new Map(),bad=new Set();
 for(const item of rows(list)){
   if(!key(item?.id))continue;
   if(index.has(item.id))bad.add(item.id);
   index.set(item.id,item);
 }
 for(const id of bad)index.delete(id);
 return index;
}
const rank=g=>dated(g?.knownAtFloor)?g.knownAtFloor:Infinity;
const captions={ACTOR:'当事人',WITNESS:'亲历',HEARSAY:'听说',INFERRED:'推测',RUMOR_FALSE:'误传',HISTORY:'过往记录'};
export function witnessLabel(view){
 if(!view)return '未见知情记录';
 if(!view.original&&!['RUMOR_FALSE','INFERRED'].includes(view.kind))return '仅知改述';
 return captions[view.kind]||'有记录';
}

// Use only a speaker whose displayed record can actually support this relay.
// Missing or ambiguous earlier versions leave a gap, not a fabricated arrow.
function linkSources(event,counts,knowledge){
 const parent=new Map();
 for(const [to,v] of event.views){
   const g=v.grant,from=g.sourceNpcId;
   if(!event.views.has(from)||from===to||!['HEARSAY','RUMOR_FALSE'].includes(g.sourceType))continue;
   const versions=counts.get(from);
   const s=g.sourceGrantFloor!=null?versions.get(g.sourceGrantFloor):versions.size===1?versions.values().next().value:null;
   if(!s||!dated(g.knownAtFloor)||!dated(s.knownAtFloor)||rank(s)>rank(g)||!knowledge.forGrant(s))continue;
   // If the speaker subsequently learnt something else, this arrow still
   // reaches the speaker, but their current upstream is a different chain.
   if(s!==event.views.get(from).grant)event.stop.add(to);
   parent.set(to,from);
 }
 // Functional directed graph. Reject cycles and paths depending on a cycle.
 const good=new Set(),bad=new Set();
 for(const start of parent.keys()){
   if(good.has(start)||bad.has(start))continue;
   const active=new Set();let id=start;
   while(parent.has(id)&&!good.has(id)&&!bad.has(id)&&!active.has(id)){
     active.add(id);id=parent.get(id);
   }
   const seen=active.has(id)||bad.has(id)?bad:good;
   for(const a of active)seen.add(a);
 }
 for(const a of bad)parent.delete(a);
 return parent;
}

export function sourcePath(event,actor){
 const chain=[];
 if(event?.views.has(actor)){
   for(let id=actor;id;id=event.parent.get(id)){
     chain.push(id);
     if(event.stop.has(id)&&event.parent.has(id)){chain.push(event.parent.get(id));break}
   }
 }
 return chain.reverse();
}

// Pick coexisting threads, including events that have no link to the player.
// Newer evidence first. Prefer new participants and distinct locations over
// repeated records of the same scene. The catalogue always retains every match.
function spread(events,focus){
 if(!events.length)return [];
 const chosen=[focus||events[0]],people=new Set(),places=new Set();
 while(chosen.length<3&&chosen.length<events.length){
   const prev=chosen.at(-1);
   for(const id of prev.views.keys())people.add(id);
   if(prev.place)places.add(prev.place);
   let top,best=-Infinity;
   for(let i=0;i<events.length;i++){
     const e=events[i];if(chosen.includes(e))continue;
     let fresh=0;for(const id of e.views.keys())if(!people.has(id))fresh++;
     const score=Math.min(3,fresh)*3+(e.place&&!places.has(e.place)?3:0)+(e.parent.size?2:0)-Math.log2(i+1)*1.8;
     if(score>best){best=score;top=e}
   }
   chosen.push(top);
 }
 return chosen;
}

// A floor is a bound on the surviving dated evidence, not a saved game.
// Never mix an undated legacy row, live skills, character goals or whereabouts
// into a historical observation. Unknown dates are still accessible in "当前".
export function observeSky(state,options={},knowledgeView){
 const {floor=null,focus=null,query='',actor=null,detail=false}=options;
 const past=floor!==null;
 if(past&&!dated(floor))throw new RangeError('floor');
 const timeline=new Set(),people=unique(state?.actors),places=unique(state?.places);
 const events=new Map(),present=new Set(),counts=new Map(),grants=[],facts=[],dateByFact=new Map();
 let undated=0,skillGaps=0;
 for(const f of unique(state?.facts).values()){
   if(!text(f.content))continue;
   if(dated(f.floor)){
     timeline.add(f.floor);dateByFact.set(f.id,f.floor);
   }else undated++;
   if(past&&(!dated(f.floor)||f.floor>floor))continue;
   if(f.requiresAbilities!=null&&!Array.isArray(f.requiresAbilities))continue;
   const skill=!!f.requiresAbilities?.length;
   if(skill&&past)skillGaps++;
   const e={id:f.id,content:text(f.content),floor:dated(f.floor)?f.floor:null,
     last:dated(f.floor)?f.floor:-1,place:places.has(f.placeId)?f.placeId:null,
     secret:!!f.isSecret,falsehood:!!f.isFalse,views:new Map(),members:new Set(),parent:new Map(),stop:new Set(),skill};
   events.set(e.id,e);counts.set(e.id,new Map());
   facts.push(f);
   for(const id of rows(f.entities))if(people.has(id)){present.add(id);e.members.add(id)}
 }
 for(const g of rows(state?.grants)){
   if(!g||!people.has(g.actorId))continue;
   const n=g.knownAtFloor;
   if(dated(n)){
     if(dateByFact.has(g.factId)&&n>=dateByFact.get(g.factId))timeline.add(n);
   }else undated++;
   const e=events.get(g.factId);if(!e)continue;
   if(past&&(!dated(n)||n>floor||e.skill))continue;
   if(g.sourceGrantFloor!=null&&(!dated(g.sourceGrantFloor)||(dated(n)&&g.sourceGrantFloor>n)))continue;
   const m=counts.get(e.id);
   if(!m.has(g.actorId))m.set(g.actorId,new Map());
   const counter=m.get(g.actorId);counter.set(rank(g),counter.has(rank(g))?null:g);
   grants.push(g);
 }
 const actors=Array.from(people.values(),a=>({id:a.id,abilities:past?[]:rows(a.abilities)}));
 const knowledge=knowledgeView({actors,facts,grants},past?floor:undefined);
 for(const [id,e] of events){
   for(const who of counts.get(id).keys()){
     const v=knowledge.get(who,id);
     if(!v)continue;
     present.add(who);e.views.set(who,v);
     if(dated(v.grant.knownAtFloor))e.last=Math.max(e.last,v.grant.knownAtFloor);
   }
   e.parent=linkSources(e,counts.get(id),knowledge);
 }
 const roster=new Map();
 for(const [id,a] of people)if(!past||present.has(id))roster.set(id,{id,name:text(a.name)||'未命名'});
 // The overview precedes the reader. Do not preview an unknown original
 // in a star label, recent list or text match before opening the audit tools.
 if(options.viewer!==undefined&&!options.ledger){
   const players=Array.from(people.values()).filter(a=>a.name===options.viewer);
   for(const e of events.values()){
     const seen=players.length===1?e.views.get(players[0].id):null;
     e.veiled=e.secret||e.skill||!seen?.original||!dated(seen.grant.knownAtFloor)||e.floor===null||seen.grant.knownAtFloor<e.floor;
   }
 }
 const term=text(query).toLowerCase();
 const match=id=>roster.get(id)?.name.toLowerCase().includes(term);
 const ordered=Array.from(events.values()).filter(e=>!term||!e.veiled&&e.content.toLowerCase().includes(term)
   ||[...e.members].some(match)||[...e.views.keys()].some(match))
   .sort((a,b)=>b.last-a.last||(b.floor??-1)-(a.floor??-1)||cmp(a.id,b.id));
 const selected=ordered.find(e=>e.id===focus);
 const recent=spread(ordered);
 const set=detail&&selected?[selected]:selected&&!recent.includes(selected)?spread(ordered,selected):recent;
 const subject=roster.has(actor)?actor:null;
 return {...(options.ledger?{known:knowledge}:{}),floor,dates:[...timeline].sort((a,b)=>a-b),undated,skillGaps,roster,ordered,set,
   focus:selected?.id||null,actor:subject,detail:!!selected&&detail};
}

// Stable local packing. Assign unique positions on the full chart, then
// project only the relevant stars. Each shared actor has exactly one node.
function hash(id){
 let h=2166136261;for(const c of id)h=Math.imul(h^c.codePointAt(0),16777619);return h>>>0;
}
export function constellation(model,previous=new Map()){
 const {set,actor,focus}=model;
 const cells=[];
 // Staggered rows give large touch targets at 320 px and room for labels.
 for(let y=0;y<5;y++)for(let x=0;x<4;x++)cells.push({x:12+x*24+(y%2?3:0),y:10+y*19+(x%2?3:0)});
 // A single event gets a wider stage. Each row has room for 3 or 4
 // non-overlapping targets even in a 320px portrait view.
 if(model.detail){
   cells.length=0;
   for(let j=0;j<5;j++){
     const columns=j%2?[13,38,62,87]:[18,50,82];
     for(const x of columns)cells.push({x,y:9+19*j});
   }
 }
 const nodes=new Map(),edges=[],used=new Set(),seats=new Map();
 const add=(type,id,group)=>{
   const uid=type+':'+id;
   if(!nodes.has(uid))nodes.set(uid,{uid,type,id,group});
   return nodes.get(uid);
 };
 const anchors=[[34,15],[18,65],[83,51]];
 for(const [i,e] of set.entries()){
   const p=add('event',e.id,i);
   [p.x,p.y]=model.detail?[50,47]:anchors[i];
 }
 const cast=set.map(e=>{
   const ids=[...e.views].sort(([i,a],[j,b])=>rank(a.grant)-rank(b.grant)||cmp(i,j)).map(([id])=>id);
   const track=sourcePath(e,actor);
   return [...new Set([...track.reverse(),...ids])];
 });
 // Round-robin allocation prevents one large event crowding out other plots.
 for(let i=0;i<16&&nodes.size<13;i++)for(let j=0;j<set.length&&nodes.size<13;j++){
   const id=cast[j][i];if(id)add('actor',id,j);
 }
 const take=(node,index)=>{
   const loc=cells[index];node.x=loc.x;node.y=loc.y;used.add(index);seats.set(node.uid,index);
 };
 for(const n of nodes.values()){
   const old=previous.get(n.uid);if(cells[old]&&!used.has(old))take(n,old);
 }
 const getActor=id=>nodes.get('actor:'+id);
 const getEvent=e=>nodes.get('event:'+e.id);
 for(const n of nodes.values()){
   if(seats.has(n.uid))continue;
   const neighbors=n.type==='event'?[n]:[];
   if(n.type==='actor')for(const e of set){
     if(!e.views.has(n.id))continue;
     const src=getActor(e.parent.get(n.id));neighbors.push(src?.x?src:getEvent(e));
   }
   let top=0,best=Infinity;
   cells.forEach((p,i)=>{
     if(used.has(i))return;
     const dist=neighbors.reduce((total,a)=>{
       const dx=Math.abs(p.x-a.x),dy=Math.abs(p.y-a.y),length=Math.hypot(dx,dy);
       if(n.type==='event')return total+length**2;
       // Leave the name underneath each medallion unobstructed. In close-up
       // spread the branches towards the rim rather than crowding the centre.
       return total+(length-(model.detail?34:24))**2+(dx<9?490:0)+(dy<5?38:0);
     },0);
     let crowd=0;
     if(n.type==='actor')for(const index of used){
       const near=cells[index],dx=Math.abs(near.x-p.x),dy=Math.abs(near.y-p.y);
       if(dx<9&&dy<24)crowd+=180;
       else if(Math.hypot(dx,dy)<29)crowd+=model.detail?120:35;
     }
     const score=dist+crowd+(hash(n.uid+':'+i)%37);
     if(score<best){top=i;best=score}
   });
   take(n,top);
 }
 for(const [group,e] of set.entries()){
   const route=new Set(sourcePath(e,actor));
   for(const [id,v] of e.views){
     const to=getActor(id);if(!to)continue;
     const via=e.parent.get(id);
     const direct=v.original&&['ACTOR','WITNESS'].includes(v.kind);
     const from=via?getActor(via):direct?getEvent(e):null;
     if(!from)continue;
     edges.push({from,to,group,kind:via?(v.original?'relay':'version'):'direct',
       bright:(!focus||e.id===focus)&&(!actor||(route.has(id)&&(!via||route.has(via))))});
   }
 }
 return {nodes:[...nodes.values()],seats,edges};
}
