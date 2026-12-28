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
// Plate engraved once per module. Static ink marks never represent knowledge.
const times=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
const rose=(n,long,short,radius)=>times(n,i=>{
  const y=i%2?short:long,x=i%2?radius*.6:radius;
  return `<g transform="rotate(${i*360/n})"><path d="M0-${y} ${x}-${x} 0 0 -${x}-${x}Z" fill="none" stroke="currentColor"/><path d="M0-${y} ${x}-${x} 0 0Z" fill="currentColor"/></g>`;
});
const tick=(n,y,major,minor)=>times(n,i=>`<path transform="rotate(${i*360/n})" d="M0 -${y}v${i%5?minor:major}"/>`);
const jewel=`<svg class="folio-bezel" viewBox="-55 -55 110 110" fill="none" stroke="currentColor" aria-hidden="true">
 <path d="M-32-32L0-52 32-32 52 0 32 32 0 52-32 32-52 0Z" stroke-width="1.4"/>
 <circle r="46" stroke-width="1.5"/><circle r="42" stroke-dasharray="1.2 3.2" stroke-width="2.2"/>
 ${times(4,i=>`<path transform="rotate(${i*90})" d="M0-55l4 8-4 6-4-6Z" fill="currentColor"/>`)}
</svg>`;
const dial=`<svg class="we-sk-dial" aria-hidden="true" viewBox="-258 -258 516 516" fill="none" stroke="currentColor" stroke-width=".85">
 <circle r="239"/><circle r="235" stroke-width="2"/><circle r="221"/><circle r="214" stroke-width="1.7"/>
 <circle r="193"/><circle r="190"/><circle r="147" stroke-dasharray="1.2 5.1"/><circle r="105"/><circle r="74"/>
 ${tick(180,234,12,5)}
 ${times(12,i=>`<g transform="rotate(${i*30})"><path d="M0-238v48M-2-238v17M2-238v17"/><text transform="rotate(15)" y="-199" text-anchor="middle" font-family="Georgia,serif" font-size="13" letter-spacing="2" stroke="none" fill="currentColor">${['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'][i]}</text><path d="M0-245l3 7-3 6-3-6Z" fill="currentColor"/></g>`)}
 <g opacity=".54">${rose(16,183,132,18)}</g>
 <path d="M-236 0H236M0-236V236M-167-167L167 167M167-167L-167 167" stroke-dasharray="2 4"/>
 <ellipse rx="230" ry="128" transform="rotate(-32)"/><ellipse rx="230" ry="128" transform="rotate(32)"/>
 <g transform="rotate(15)">${tick(90,103,9,3)}</g>
 <g stroke-width="1.25">${times(4,i=>`<path transform="rotate(${i*90})" fill="currentColor" d="M0-257l7 17-7-5-7 5Z"/>`)}</g>
</svg>`;
function parchment(){
 let seed=127;
 const rnd=()=>((seed=seed*16807%2147483647)/2147483647);
 const grain=times(120,i=>`<path d="M${rnd()*100|0} ${rnd()*100|0}l${i%6===0?6:1} ${i%4===1?1:0}"/>`);
 const shore=times(15,i=>`<path transform="translate(${i*3.9} ${i*3.5})" d="M-70 110q53-17 63-4t11 28q-1 16 19 25t17 30q-7 10 8 22t18 42q-8 40 24 48t31 29q0 23 27 20t47 31q34 30 121 35"/>`);
 const island=`<g stroke-linejoin="round"><path d="M0 185L19 163 43 188 56 170 76 207 100 237 82 225 84 247 50 225 29 199 6 212ZM105 266l12-14 12 29-14-5Z"/>
  ${times(14,i=>`<path d="M${13+2*i} ${182+i}l-10 12m${23+i} ${3+i*.6}l14 21"/>`)}</g>`;
 const moon=`<g transform="translate(113 73)"><circle r="26"/><circle r="23"/><circle r="36" stroke-dasharray="1 5"/>${tick(30,33,6,3)}<path d="M0-21a21 21 0 0 1 0 42Q22 0 0-21Z" fill="currentColor" stroke="none"/></g>`;
 const sun=`<g transform="translate(683 431)"><circle r="27"/><circle r="22"/>${rose(16,42,34,4)}</g>`;
 const signs=times(92,i=>`<path transform="translate(${rnd()*800|0} ${rnd()*500|0}) scale(${i%5?.3:.73})" d="M0-6 1-1 5 0 1 1 0 6-1 1-5 0-1-1Z" fill="currentColor"/>`);
 return `<svg class="we-sk-night" aria-hidden="true" viewBox="0 0 800 500" preserveAspectRatio="none" fill="none">
   <defs><pattern id="folio-fibres" width="100" height="100" patternUnits="userSpaceOnUse"><g stroke="#745127" opacity=".36" stroke-width=".75">${grain}</g></pattern></defs>
   <rect width="800" height="500" fill="url(#folio-fibres)"/>
   <g stroke="currentColor" opacity=".41" stroke-width=".77"><g>${shore}${island}</g><g transform="translate(800 500) rotate(180)">${shore}${island}</g>
    <g opacity=".65">${times(7,i=>`<path d="M0 ${i*82+5}Q400 ${i*40+104} 800 ${i*82+5}"/>`)}</g>
    <path d="M0 26L800 474M0 474L800 26M0 250H800M400 0V500" stroke-dasharray="2 4"/>
    <circle cx="400" cy="245" r="354"/><circle cx="400" cy="245" r="361"/>
    <g opacity=".65">${signs}</g>${moon}${sun}
   </g>
  </svg>`;
}
const scenery=parchment();

const positions=[[50,51],[14,43],[32,15],[68,15],[86,43],[72,76],[28,76]];
const slotOrder=[[0],[0,1],[0,1,4],[0,1,3,5],[0,2,3,5,6],[0,1,2,3,4,6],[0,1,2,3,4,5,6]];
function visual(cast,selected,info,places,route,keepPlate){
  const focused=selected&&selected.id!==cast[0].id;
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
    list.push(`<button type="button" data-sky-node="${esc(n.id)}" aria-pressed="${active}" aria-label="${esc(title)} · ${esc(description)}" class="we-sk-node ${active||route.has(n.id)?'is-route':''} ${!i?'is-hub':''} ${info&&i&&!n.view?'is-faint':''}" style="left:${x}%;top:${y}%">
      ${jewel}${isFact?'<span class="we-sk-gem" aria-hidden="true">✦</span>':portrait(n)}
      <span class="we-sk-label">${showName?`<b>${esc(isFact?shorten(n.short,5):shorten(label,5))}</b>`:''}<small>${esc(detailText)}</small></span>
    </button>`);
    if(!i)continue;
    const direct=info&&n.view?.original&&['WITNESS','ACTOR'].includes(n.view.kind);
    const via=info?n.via||(direct?cast[0].id:null):n.rel?.linked?cast[0].id:null;
    if(!via||!coords.has(via))continue;
    const [u,v]=coords.get(via);
    const kind=info?(direct?'direct':!n.view.original?'partial':'report'):active?'direct':'pair';
    const col={direct:'#793c23',partial:'#933e4d',report:'#106567',pair:'#264854'}[kind];
    const highlight=active||route.has(n.id);
    const offset=(i%2?-1:1)*.075;
    const cx=(u+x)/2+(v-y)*offset,cy=(v+y)/2+(x-u)*offset;
    const d=`M${u} ${v}Q${cx} ${cy} ${x} ${y}`;
    links.push(`<g class="folio-ray ${highlight?'traced':''}" stroke="${col}" opacity="${focused&&!highlight?'.34':1}">
      <path d="${d}" opacity=".8" stroke="#f1e3bc" stroke-width="5"/><path class="we-sk-ray" data-to="${esc(n.id)}" data-bend="${offset}" data-ends="${u},${v},${cx},${cy},${x},${y}" data-depth="${depth(n)}" data-kind="${kind}" d="${d}" stroke-width="${highlight?2.7:1.8}" stroke-linecap="round" stroke-dasharray="${kind==='report'?'7 4':kind==='partial'?'1 6':'none'}"/>
      <path transform="translate(${(x+u+2*cx)/4} ${(y+v+2*cy)/4}) rotate(${Math.atan2(y-v,x-u)*180/Math.PI})" d="${info?'M-1.1 -1 1.1 0 -1.1 1 -.5 0Z':'M-1 0 0 .7 1 0 0 -.7Z'}" fill="${col}" stroke-width=".6"/></g>`)
  }
  return `<div class="we-sk-world">${keepPlate?'':scenery}<div class="we-sk-plot">${keepPlate?'':dial}<svg aria-hidden="true" class="we-sk-lines" fill="none" viewBox="0 0 100 100" preserveAspectRatio="none">${links.join('')}</svg><div aria-hidden="true" class="we-sky-lights"></div>${list.join('')}</div></div>`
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
export function closeView(layout,state,vs,knowledge,keepPlate=false){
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
  // Only traverse the already reviewed edges, including sources on another page.
  const hop=n=>`<button type="button" data-orbit-go="${esc(n.id)}" class="voy-hop" aria-pressed="${n.id===node.id}"><span>${esc(n.label||n.name)}</span><small>${esc(n.subtitle||'未见直接交集')}</small></button>`;
  const path=[],seen=new Set(),byId=new Map(all.map(n=>[n.id,n]));
  if(info&&actor?.view){
    for(let step=actor;step&&!seen.has(step.id)&&!step.cyclic;step=byId.get(step.via)){
      path.unshift(step);seen.add(step.id);
    }
  }
  const trace=path.length>1?'<section class="voy-trace"><h4>这条消息从哪来</h4><div>'+path.map(hop).join('<span aria-hidden="true"> → </span>')+'</div></section>':'';
  const pathList=info?all.filter(n=>n.view):all;
  const directory=pathList.length?'<details class="voy-directory"><summary>'+(info?'按知情记录定位':'按人物定位')+' · '+pathList.length+'</summary><div>'+pathList.map(hop).join('')+'</div></details>':'';
  const pager=pageCount>1?`<span class="we-sk-pages" data-pages="${pageCount}">${button('prev','‹','aria-label="上一组人物"')}${vs.leaf+1} / ${pageCount}${button('next','›','aria-label="下一组人物"')}</span>`:'';
  const source=info&&actor?all.find(a=>a.id===actor.via):null;
  const line=info?actor?actor.subtitle+(source?' · 来自'+source.label:''):'图内 '+count+' 人有记录':node.subtitle||'未见直接交集';
  const notes=info?`<details class="we-sk-notes"><summary>传播记录 · ${count} 人</summary>
    <div>实线表示亲历，虚线表示有来源的转述，点线表示不同版本。仅展示当前页可核实的连线。未连线不代表不知情。</div>
    ${all.filter(n=>n.view).map(n=>recordLabel(n,all)).join('')}</details>`:'';
  return `<section class="we-sk folio-plate" data-view="${info?'news':'ties'}" aria-label="星空观测台">
    <div class="we-sk-scene">${visual(cast,node,info,info&&vs.showPlaces,seen,keepPlate)}
      <div class="we-sk-top"><span>${info?'知情流转图':'人物关系图'}</span>${pager}</div>
      <div class="voy-mapkey" aria-label="连线图例">${info?'<i></i>亲历<i></i>转述<i></i>不同版本':'点人物看交集　·　'+all.length+' 人'}</div>
      <div class="we-sk-bottom">${button('play',info?'▷ 回放本页':'▷ 点亮关系')}${button('full','展开全图 ↗')}</div>
    </div>
    <aside class="we-sk-sheet">
      <div class="we-sk-head">${caption}<span>${info&&Number.isFinite(center.floor)?'#'+center.floor:'✦'}</span></div>
      ${tag}<h3>${esc(title)}</h3>
      <div class="we-sk-identity">${actor?portrait(actor):''}<div>${info&&actor?'<strong>'+esc(actor.label)+'</strong>':''}<span>${esc(line)}</span></div></div>
      ${info&&actor?'<small class="voy-known">此人获知的内容</small>':''}<div class="we-sk-desc">${desc}</div>
      ${trace}${helper(actor,info?null:center)}${directory}${notes}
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
