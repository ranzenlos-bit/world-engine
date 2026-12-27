// Read-only projections for the close view. Nothing here writes to the graph.

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
const clean = s => String(s ?? '').trim();
const shorten = (s,n) => Array.from(clean(s)).length>n ? Array.from(clean(s)).slice(0,n-1).join('')+'…' : clean(s);
// Keep one visible character, including a combining mark or joined emoji.
const graphemes = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, {granularity:'grapheme'}) : null;
export function nameMark(s) {
  const text = clean(s);
  if (!text) return '?';
  if (graphemes) return graphemes.segment(text)[Symbol.iterator]().next().value.segment;
  return text[Symbol.iterator]().next().value;
}
function tone(node) {
  let h=0;
  for(const c of String(node.rawId || node.name || node.label))h=(Math.imul(h,31)+c.codePointAt(0))>>>0;
  return [211,274,161,351,229,27,186,300][h%8];
}
function portrait(node){
  const name=node.name||node.label, stamp=nameMark(name);
  return `<span class="we-sk-disc" style="--sk-h:${tone(node)}"><span class="we-sk-letters" data-len="1">${esc(stamp)}</span>${node.avatarUrl?`<img referrerpolicy="no-referrer" decoding="async" draggable="false" alt="" src="${esc(node.avatarUrl)}">`:''}</span>`;
}
const evidenceNames = new Map([['ACTOR','当事人'],['WITNESS','亲历'],['INFERRED','推测'],['RUMOR_FALSE','误传'],['HEARSAY','听说'],['HISTORY','过往记录']]);
function describe(view){
  if(!view)return '未见记录';
  if(view.kind==='RUMOR_FALSE'||view.kind==='INFERRED')return evidenceNames.get(view.kind);
  if(!view.original)return '仅知改述';
  return evidenceNames.get(view.kind)||'有记录';
}
// A shared fact or an unbound grant alone must never imply A told B.
export function factsForChart(state,nodes,factId,knowledge){
  const records=nodes.filter(n=>n.kind==='actor').map(n=>({...n,view:knowledge.get(n.rawId,factId)}));
  const byId=new Map(records.map(n=>[n.rawId,n]));
  const floor=g=>Number.isFinite(g?.knownAtFloor)?g.knownAtFloor:null;
  for(const actor of records){
    const v=actor.view,g=v?.grant,src=byId.get(g?.sourceNpcId);
    actor.subtitle=describe(v);
    if(!src?.view || actor===src || !['HEARSAY','RUMOR_FALSE'].includes(g?.sourceType))continue;
    const source=src.view.grant;
    if(Number.isFinite(g.sourceGrantFloor) && floor(source)!==g.sourceGrantFloor)continue;
    if(floor(g)!=null&&floor(source)!=null&&floor(source)>floor(g))continue;
    if(g.knownAtDay!=null&&source.knownAtDay!=null&&floor(g)==null&&source.knownAtDay>g.knownAtDay)continue;
    actor.via=src.id;
  }
  for (const actor of records) {
    const chain=new Set();let at=actor;
    while(at?.via&&!chain.has(at)){chain.add(at);at=byId.get(at.view.grant.sourceNpcId)}
    if(chain.has(at))for(const node of chain)node.cyclic=true;
  }
  for(const actor of records)if(actor.cyclic)delete actor.via;
  return records.sort((a,b)=>Number(!!b.view)-Number(!!a.view)||Number(!!a.via)-Number(!!b.via)
    ||(floor(a.view?.grant)??Infinity)-(floor(b.view?.grant)??Infinity));
}
const marks=Array.from({length:120},(_,i)=>`<path transform="rotate(${i*3})" d="M0 -218V-${i%10===0?238:i%5===0?230:222}"/>`).join('');
const points=Array.from({length:8},(_,i)=>`<g transform="rotate(${i*45})"><path d="M0 -190 -6 -216 0 -245 6 -216Z"/><path fill="currentColor" d="M0 -190 0 -245 4 -216Z"/><path d="M0 -84V-187" stroke-dasharray="1 7"/></g>`).join('');
const dial=`<svg class="we-sk-dial" aria-hidden="true" viewBox="-250 -250 500 500" fill="none" stroke="currentColor" stroke-width=".8">
 <circle r="215"/><circle r="226"/><circle r="200" stroke-dasharray="1 5"/><circle r="126" opacity=".6"/><circle r="112" stroke-dasharray="2 5"/><circle r="80"/><circle r="76"/>
 <ellipse rx="214" ry="125" transform="rotate(-36)"/><ellipse rx="214" ry="125" transform="rotate(54)"/>${marks}${points}</svg>`;
function night(){
  let seed=3713;
  const random=()=>((seed=seed*16807%2147483647)/2147483647);
  const count=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
  const sky=count(190,i=>{
    const x=Math.round(random()*800),y=Math.round(random()*390),r=random();
    return i%13?`<circle cx="${x}" cy="${y}" r="${(.3+r).toFixed(1)}" opacity="${(.3+r*.6).toFixed(2)}"/>`:`<path transform="translate(${x} ${y})" d="M-4 0 -1 -1 0 -6 1 -1 4 0 1 1 0 6 -1 1Z"/>`
  });
  const hills=count(3,i=>`<path fill="${['#495887','#273e63','#152847'][i]}" d="M0 438${count(101,n=>' L'+(n*8)+' '+Math.round(373+i*18+Math.sin(n*.4+i)*5+Math.cos(n*.125+i)*13+random()*9))}V445H0Z"/>`);
  const houses=count(92,i=>{
    const x=Math.round(random()*800),h=Math.round(random()*14+5);
    return `<g transform="translate(${x} 430)"><path fill="#0d203b" d="M0 0V-${h}l4 -5 4 5V0Z"/><path fill="#f7bd77" d="M2 -5h1v2H2Zm4 -2h1v2H6Z"/></g>`;
  });
  const lights=count(164,i=>`<rect x="${Math.round(random()*800)}" y="${Math.round(random()*50)+431}" width="${Math.round(random()*14+2)}" height="1" fill="${i%4?'#a3d7ff':'#edb674'}" opacity=".4"/>`);
  return `<svg aria-hidden="true" class="we-sk-night" viewBox="0 0 800 480" preserveAspectRatio="none"><g fill="#fff0c3">${sky}</g>${hills}${houses}<path fill="#1c3450" d="M0 430H800V480H0Z"/>${lights}</svg>`
}
const scenery=night();
const positions=[[50,51],[14,43],[32,15],[68,15],[86,43],[72,76],[28,76]];
const slotOrder=[[0],[0,1],[0,1,4],[0,1,3,5],[0,2,3,5,6],[0,1,2,3,4,6],[0,1,2,3,4,5,6]];
function visual(cast,selected,info,places){
  const coords=new Map(cast.map((item,i)=>[item.id,positions[slotOrder[cast.length-1][i]]]));
  const links=[], list=[];
  const depth=n=>{let d=0;while(n?.via&&d<cast.length){n=cast.find(a=>a.id===n.via);d++}return d};
  for(const [i,n] of cast.entries()){
    const [x,y]=coords.get(n.id);
    const label=n.name||n.label;
    const description=n.subtitle||(!i?'中心人物':'暂无交集');
    const isFact=n.kind==='fact';
    const title=isFact?'事件':label;
    const active=selected?.id===n.id;
    const detail=places&&n.placeName?n.placeName:description;
    const detailText=shorten(detail,5);
    const showName=isFact||n.avatarUrl||clean(label)!==nameMark(label);
    list.push(`<button type="button" data-sky-node="${esc(n.id)}" aria-pressed="${active}" aria-label="${esc(title)} · ${esc(description)}" class="we-sk-node ${!i?'is-hub':''} ${info&&i&&!n.view?'is-faint':''}" style="left:${x}%;top:${y}%">
      ${isFact?'<span class="we-sk-gem" aria-hidden="true">✦</span>':portrait(n)}
      <span class="we-sk-label">${showName?`<b>${esc(isFact?shorten(n.short,5):shorten(label,5))}</b>`:''}<small>${esc(detailText)}</small></span>
    </button>`);
    if(!i)continue;
    const direct=info&&n.view?.original&&['WITNESS','ACTOR'].includes(n.view.kind);
    const via=info?n.via||(direct?cast[0].id:null):n.rel?.linked?cast[0].id:null;
    if(!via||!coords.has(via))continue;
    const [u,v]=coords.get(via);
    const kind=info?(direct?'direct':!n.view.original?'partial':'report'):active?'direct':'pair';
    const col={direct:'#ffe3a0',partial:'#d6bafa',report:'#98e7ff',pair:'#acdafc'}[kind];
    const offset=(i%2?-1:1)*.075;
    const cx=(u+x)/2+(v-y)*offset,cy=(v+y)/2+(x-u)*offset;
    const d=`M${u} ${v}Q${cx} ${cy} ${x} ${y}`;
    links.push(`<g stroke="${col}" opacity="${selected&&selected!==cast[0]&&!active&&selected.id!==via?'.44':1}">
      <path d="${d}" opacity=".14" stroke-width="5"/><path class="we-sk-ray" data-to="${esc(n.id)}" data-ends="${u},${v},${cx},${cy},${x},${y}" data-depth="${depth(n)}" data-kind="${kind}" d="${d}" stroke-width="1.55" stroke-linecap="round" stroke-dasharray="${kind==='report'?'7 4':kind==='partial'?'1 6':'none'}"/>
      <path transform="translate(${(x+u+2*cx)/4} ${(y+v+2*cy)/4}) rotate(${Math.atan2(y-v,x-u)*180/Math.PI})" d="${info?'M-1.1 -1 1.1 0 -1.1 1 -.5 0Z':'M-1 0 0 .7 1 0 0 -.7Z'}" fill="${col}" stroke-width=".6"/></g>`)
  }
  return `<div class="we-sk-world">${scenery}<div class="we-sk-plot">${dial}<svg aria-hidden="true" class="we-sk-lines" fill="none" viewBox="0 0 100 100" preserveAspectRatio="none">${links.join('')}</svg><div aria-hidden="true" class="we-sky-lights"></div>${list.join('')}</div></div>`
}
const button=(act,label,attr='')=>`<button type="button" data-sky="${act}" ${attr}>${label}</button>`;
function helper(actor,center){
  if(!actor||actor.kind!=='actor')return '';
  const id=esc(actor.rawId);
  return `<div class="we-sk-actions">
    <button type="button" class="we-sk-check" data-inspect-actor="${id}">查视角 <span aria-hidden="true">↗</span></button>
    ${center?.id===actor.id?'':`<button type="button" data-focus-actor="${id}">设为中心</button>`}
    <details class="we-sk-manage"><summary aria-label="更多人物操作">⋯</summary><div>
      <button type="button" data-edit-avatar="${id}">换头像</button>
      <button type="button" class="we-btn-danger" data-delete-actor="${id}">删除角色</button>
    </div></details></div>`;
}
function recordLabel(n,all){
  const source=all.find(a=>a.id===n.via);
  return `<div class="we-sk-record"><strong>${esc(n.label)}</strong><span>${esc(n.subtitle)}</span>${source?' · 来自 '+esc(source.label):''}${Number.isFinite(n.view?.grant?.knownAtFloor)?' · #'+n.view.grant.knownAtFloor:''}</div>`
}
export function closeView(layout,state,vs,knowledge){
  const info=vs.mode==='epistemic', actors=layout.nodes.filter(n=>n.kind==='actor');
  const facts=layout.nodes.filter(n=>n.kind==='fact').sort((a,b)=>Number(b.matched)-Number(a.matched)||(b.floor??-1)-(a.floor??-1));
  const center=info?facts.find(f=>f.id===vs.event)||facts[0]:layout.focusActor;
  if(!center)return '';
  if(info)vs.event=center.id;
  const all=info?factsForChart(state,actors,center.rawId,knowledge):actors.filter(n=>!n.isCenter).map(n=>({...n,subtitle:n.rel?.relLabel}));
  const pageCount=Math.max(1,Math.ceil(all.length/6));
  const index=all.findIndex(n=>n.id===vs.selectedId);
  vs.leaf=index>=0?Math.floor(index/6):Math.min(vs.leaf||0,pageCount-1);
  const batch=all.slice(vs.leaf*6,vs.leaf*6+6);
  const cast=[{...center,subtitle:info?(center.isFalse?'误传':center.isSecret?'秘密':'事实'):'中心人物'},...batch];
  const node=cast.find(n=>n.id===vs.selectedId)||cast[0];
  const actor=node.kind==='actor'?node:null;
  const tag=info?`<label class="we-sk-picker"><span>事件</span><select aria-label="选取要追溯的事件" data-sky-event>${facts.map(f=>`<option value="${esc(f.id)}" ${f.id===center.id?'selected':''}>${Number.isFinite(f.floor)?'#'+f.floor+' ':''}${esc(shorten(f.label,65))}</option>`).join('')}</select></label>`:'';
  const caption=info?center.isFalse?'误传记录':center.isSecret?'秘密记录':'事实记录':'人物侧记';
  const title=info?center.label:node.name;
  const desc=info?(actor?(node.view?`${esc(node.view.content)}`:'没有可核实的知情记录。'):'选择一位人物，核对他所掌握的内容。'):
    esc(node.rel?.details?.explicitRels?.[0]||node.rel?.details?.sharedFacts?.[0]||node.goal||node.placeName||'点选人物，查看关联与知情范围。');
  const count=all.filter(n=>n.view).length;
  const pager=pageCount>1?`<span class="we-sk-pages" data-pages="${pageCount}">${button('prev','‹','aria-label="上一组人物"')}${vs.leaf+1} / ${pageCount}${button('next','›','aria-label="下一组人物"')}</span>`:'';
  const source=info&&actor?all.find(a=>a.id===actor.via):null;
  const line=info?actor?actor.subtitle+(source?' · 来自'+source.label:''):'图内 '+count+' 人有记录':node.subtitle||'未见直接交集';
  const notes=info?`<details class="we-sk-notes"><summary>传播记录 · ${count} 人</summary>
    <div>金线表示亲历，蓝色虚线为有来源的转述，紫色点线为不同版本。仅展示当前页可核实的连线。未连线不代表不知情。</div>
    ${all.filter(n=>n.view).map(n=>recordLabel(n,all)).join('')}</details>`:'';
  return `<section class="we-sk" aria-label="星空观测台">
    <div class="we-sk-scene">${visual(cast,node,info,info&&vs.showPlaces)}
      <div class="we-sk-top"><span>✦　${info?'知情星轨':'人物关系'}</span>${pager}</div>
      <div class="we-sk-bottom">${button('play',info?'▷ 回放本页':'✧ 点亮关系')}${button('full','展开全图 ↗')}</div>
    </div>
    <aside class="we-sk-sheet">
      <div class="we-sk-head">${caption}<span>${info&&Number.isFinite(center.floor)?'#'+center.floor:'✦'}</span></div>
      ${tag}<h3>${esc(title)}</h3>
      <div class="we-sk-identity">${actor?portrait(actor):''}<div>${info&&actor?'<strong>'+esc(actor.label)+'</strong>':''}<span>${esc(line)}</span></div></div>
      <div class="we-sk-desc">${desc}</div>
      ${helper(actor,info?null:center)}${notes}
      <span class="we-sk-announcement" role="status" aria-live="polite"></span>
    </aside></section>`;
}
export function playChart(parent,only){
  const tray=parent.querySelector?.('.we-sky-lights');
  if(!tray?.replaceChildren||!tray.ownerDocument)return;
  tray.replaceChildren();
  const say=msg=>{const output=parent.querySelector('.we-sk-announcement');if(output)output.textContent=msg};
  const doc=tray.ownerDocument,win=doc.defaultView;
  const rays=Array.from(parent.querySelectorAll('.we-sk-ray')).filter(n=>!only||n.dataset.to===only).sort((a,b)=>Number(a.dataset.depth)-Number(b.dataset.depth));
  if(!rays.length){if(!only)say('本页没有可核实的连线');return}
  if(doc.hidden||win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches||!tray.animate){
    if(!only){const notes=parent.querySelector('.we-sk-notes');if(notes)notes.open=true;else say('已按系统设置减少动效，关系见星徽下方。')}
    return
  }
  if(!only)say('');
  const width=tray.clientWidth,height=tray.clientHeight;
  rays.forEach((ray,n)=>{
    const [x,y,h,k,u,v]=ray.dataset.ends.split(',').map(Number);
    const dot=doc.createElement('i');
    dot.textContent='✦';dot.style.color=ray.parentNode.getAttribute('stroke');tray.appendChild(dot);
    const frames=Array.from({length:20},(_,i)=>{
      const t=i/19,s=1-t,px=x*s*s+2*h*s*t+u*t*t,py=y*s*s+2*k*s*t+v*t*t;
      return {transform:`translate(${px*width/100-10}px,${py*height/100-10}px)`,opacity:Math.min(t*6,s*6,1)};
    });
    const a=dot.animate(frames,{duration:620,delay:Number(ray.dataset.depth)*470+n*70,easing:'ease-in-out'});
    a.onfinish=a.oncancel=()=>dot.remove()
  });
}
