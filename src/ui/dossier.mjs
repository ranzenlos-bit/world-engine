// The ordinary roster is a projection of the same screened chapters as the
// star reader. Never search raw actor fields, raw facts, or unrevealed rows.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const matches=(s,q)=>!q||s.toLowerCase().includes(q);
const byTime=(a,b)=>b.floor-a.floor;
const closed=ch=>ch.items.some(x=>!x.visible||x.detail&&!x.details);
const tokens=ch=>ch.items.flatMap(x=>[[x.token,!!x.temporary],...(x.detail?[[x.detail,false]]:[])]);
const labels={actors:'人物',places:'地点',facts:'事件'};
function unique(rows,key){
  const map=new Map();
  for(const x of rows||[])if(x?.[key])map.set(x[key],map.has(x[key])?null:x);
  return map;
}
function chapterProof(ch){return JSON.stringify(tokens(ch))}

// Each command carries only a local proof. Revalidate on click, including when
// the author inserted a new paragraph under the very same chapter heading.
export function revealDossier(book,action){
  if(!book?.shelf||!action||action.partition!==book.partition)return false;
  const person=book.people?.find(p=>p.id===action.id);
  const ch=person?.chapters[action.page];
  if(!ch||!closed(ch)||chapterProof(ch)!==action.proof)return false;
  book.shelf.reveal(tokens(ch));
  return true;
}
export function dossierView(state,book,{user='',journalId='',live}={}){
  const people=new Map(),places=new Map(),facts=new Map();
  const out={people,places,facts,blocked:!!book?.blocked};
  if(!state||book?.blocked||book?.empty||!book?.partition)return out;
  const named=unique(state.actors,'name'),actors=unique(state.actors,'id');
  const sites=unique(state.places,'id'),events=unique(state.facts,'id');
  const biographies=unique(book.people,'id');
  function person(id){
    if(people.has(id))return people.get(id);
    const a=actors.get(id);
    if(!a||named.get(a.name)!==a||a.isSecret||a.isPublic===false||a.identities?.some(x=>x?.isPublic===false))return;
    const p={id,name:a.name,rows:new Map(),links:new Set(),chapters:biographies.get(id)?.chapters||[]};
    people.set(id,p);
    return p;
  }
  // A journal jump is allowed only after the host revalidates its exact
  // public entry. It never grants the private details of that actor.
  if(journalId)person(journalId);
  if(user&&named.get(user))person(named.get(user).id);
  for(const chapter of book.chapters||[])for(const x of chapter.items){
    if(!x.visible)continue;
    const f=events.get(x.id);
    facts.set(x.token,x);
    if(!f)continue;
    const place=sites.get(f.placeId);
    const site=place?.name&&!place.isSecret&&place.isPublic!==false&&x.text.includes(place.name)?place.name:'';
    if(site&&!places.has(site))places.set(site,{name:site,rows:[]});
    if(site)places.get(site).rows.push(x);
    const group=[];
    for(const id of f.entities||[]){
      const a=actors.get(id);
      if(!a?.name||!x.text.includes(a.name))continue;
      const p=person(id);
      if(!p)continue;
      group.push(p);
      p.rows.set(x.token,x);
      if(site)p.site=site;
    }
    for(const p of group)for(const other of group)if(other!==p)p.links.add(other.name);
  }
  for(const bio of book.people||[])for(const row of bio.rows){
    if(!row.visible||!row.details&&!row.text.includes(bio.name))continue;
    const p=person(bio.id);
    if(!p)continue;
    // Knowing the episode doesn't reveal who learned it, how, or when.
    const safe=row.details?row:facts.get(row.token);
    if(!safe)continue;
    p.rows.set(row.token,safe);
    if(!facts.has(row.token))facts.set(row.token,safe);
  }
  // Profile metadata only helps index statements that already appear in
  // a verified visible passage. Never output a private goal or a raw flag.
  const ties=new Map();
  for(const f of [...(state.flags||[]),...(state.living?.seen||[])]){
    const a=f.a||f.who,b=f.b||f.target,change=f.chg||f.status;
    if(!a||!b||!change||f.isSecret||f.retracted||f.pendingHistory)continue;
    for(const name of [a,b]){
      if(!ties.has(name))ties.set(name,[]);
      ties.get(name).push({a,b,change,floor:f.floor});
    }
  }
  for(const p of people.values()){
    p.rows=[...p.rows.values()].sort(byTime);
    p.claims=[];
    const a=actors.get(p.id);
    const originals=p.rows.filter(r=>r.kind!=='听说'&&r.text.includes(p.name)&&
      events.get(r.id)?.entities?.includes(p.id)&&events.get(r.id).content===r.text);
    if(!originals.length)continue;
    const cite=(label,r)=>{
      if(r&&!p.claims.some(c=>c.text===r.text))p.claims.push({label,text:r.text,floor:r.floor});
    };
    if(live&&(a.goal||a.goalHistory?.length||a.growth||a.dynamicProfile)){
      const {goal,profile}=live(a);
      const stated=t=>t?.length>=3&&originals.find(r=>r.text.includes(t)&&
        !/并未|并不|否认|拒绝|放弃|不再|没有|告吹/u.test(r.text));
      cite('打算',stated(goal));
      const entries=(a.growth?.entries||[]).filter(e=>e?.text&&profile?.includes(e.text));
      cite('性格与变化',stated(profile)||entries.map(e=>stated(e.text)).find(Boolean));
    }
    cite('关系线索',originals.find(r=>(ties.get(p.name)||[]).some(t=>r.floor===t.floor&&
      r.text.includes(t.a)&&r.text.includes(t.b)&&r.text.includes(t.change))));
  }
  return out;
}

const button=(cmd,label,cls='')=>'<button type="button" class="life-action '+cls+'" data-life="'+cmd+'">'+label+'</button>';
export function dossierBar(full){
  return '<div class="life-bar'+(full?' life-all':'')+'"><span>'+
    (full?'完整资料 · 可能含未揭晓的剧情':'主角所知与已读篇章')+'</span>'+
    button(full?'close':'all',full?'返回防剧透模式':'查看完整资料（含剧透）')+'</div>';
}

function line(r){
  const via=r.details&&r.speaker?' · 来自'+r.speaker:'';
  return '<li><small>第 '+r.floor+' 楼 · '+esc(r.kind+via)+'</small><p>'+esc(r.text)+'</p></li>';
}
function paper(rows){
  return '<ol class="life-lines">'+rows.map(line).join('')+'</ol>';
}
function lifePage(p,book,selection,actions){
  const chips=[...p.links].slice(0,6).map(n=>'<span>'+esc(n)+'</span>').join('');
  let body='<div class="life-sheet"><h4>人生档案</h4>';
  if(chips)body+='<div class="life-links">一同出现'+chips+'</div>';
  for(const c of p.claims)body+='<div class="life-claim"><small>'+esc(c.label)+' · 第 '+c.floor+' 楼</small><p>'+esc(c.text)+'</p></div>';
  if(p.rows.length)body+='<strong class="life-heading">近况</strong>'+paper(p.rows.slice(0,2));
  else body+='<p class="life-muted">还没有可以核实的经历。</p>';
  if(p.rows.length>2)body+='<details class="life-earlier"><summary>更早的经历 · '+(p.rows.length-2)+'</summary>'+paper(p.rows.slice(2))+'</details>';
  if(p.chapters.length){
    const page=selection?.id===p.id&&Number.isInteger(selection.page)?Math.min(selection.page,p.chapters.length-1):p.chapters.length-1;
    const ch=p.chapters[page];
    const go=(label,n,proof)=>button(actions.push({page:n,id:p.id,partition:book.partition,proof})-1,label,proof?'life-seal':'');
    const shown=ch.items.filter(r=>r.visible&&r.details);
    body+='<section class="life-pages"><div class="life-nav"><strong>人物列传 · '+(page+1)+' / '+p.chapters.length+'</strong>'+
      (page>0?go('上一章',page-1):'')+(page+1<p.chapters.length?go('下一章',page+1):'')+'</div>';
    if(shown.length)body+='<details class="life-earlier"><summary>这一章，何时得知 · '+shown.length+'</summary>'+paper(shown)+'</details>';
    if(closed(ch))body+='<div class="life-reveal"><small>只揭开这一章。你读到的事，主角不会因此知道。</small>'+
      go(shown.length?'揭晓余下内容':'揭晓本章',page,chapterProof(ch))+'</div>';
    if(!book.shelf?.local)body+='<small>本次阅读进度仅在当前页面保留。</small>';
    body+='</section>';
  }
  return body+'</div>';
}
export function renderDossiers(view,book,{q='',sub='actors',selection,thumb}={}){
  const actions=[];
  const empty=()=>'<div class="we-empty">'+(view.blocked?'暂时无法核对当前故事，请稍后再试。':
    q?'已知和已读内容中，没有匹配的'+labels[sub]+'。':'这里还没有可展示的'+labels[sub]+'。需要核对图谱时，可打开完整资料。')+'</div>';
  const list=[...(sub==='actors'?view.people:view[sub]).values()].filter(x=>matches(x.name||x.text,q)||matches(x.site||'',q)||x.rows?.some(r=>matches(r.text,q)));
  if(!list.length)return {html:empty(),actions};
  if(sub==='facts')list.sort(byTime);
  else if(q){
    const rank=x=>x.name.toLowerCase()===q?0:matches(x.name,q)?1:2;
    list.sort((a,b)=>rank(a)-rank(b));
  }
  const at=selection?.id?list.findIndex(x=>x.id===selection.id):-1;
  if(at>=80)list.unshift(...list.splice(at,1));
  const html=list.slice(0,80).map(x=>{
    if(sub==='facts')return '<div class="life-sheet">'+paper([x])+'</div>';
    if(sub==='places')return '<details class="life-sheet"><summary>'+esc(x.name)+' · '+x.rows.length+' 条见闻</summary>'+paper(x.rows.slice().sort(byTime))+'</details>';
    const id=esc(x.id);
    return '<details class="we-item jr-actor"'+(selection?.id===x.id?' open':'')+'>'+
      '<summary class="jr-actor-line"><span class="we-item-who">'+thumb(x.id)+'<span class="we-item-title">'+esc(x.name)+'</span></span>'+
      '<span class="jr-loc">'+(x.site?'地点 · '+esc(x.site):'人生档案')+'</span><small>'+x.rows.length+' 条经历</small></summary>'+
      lifePage(x,book,selection,actions)+
      '<div class="we-item-meta"><button type="button" class="we-avatar-btn" data-actor-id="'+id+'">换头像</button>'+
      '<button type="button" class="we-id-btn" data-actor-id="'+id+'">管理身份（含剧透）</button></div></details>';
  }).join('');
  return {html:html+(list.length>80?'<div class="we-empty">已显示前 80 条，可用搜索筛选。</div>':''),actions};
}
