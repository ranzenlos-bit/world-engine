import {nameMark} from './star_chart.mjs';
// Only accepts the active branch's screened reflections. No direct access to
// chat, graph facts, settings, model calls or character identities.
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const byTime=(a,b)=>b.floor-a.floor;
export function journalModel(view){
  if(!view||view.blocked||view.empty)return {rows:[],people:[],blocked:!!view?.blocked};
  const rows=new Map(),people=[];
  function add(item,type){
    if(!item?.text||!Number.isSafeInteger(item.floor)||item.floor<0)return;
    const key=JSON.stringify([item.floor,item.text]);
    if(!rows.has(key))rows.set(key,{floor:item.floor,text:item.text,links:[],type,proof:[]});
    return rows.get(key);
  }
  for(const r of view.world||[])add(r,'world');
  for(const p of [...(view.people||[]),...(view.others||[])].sort(byTime)){
    const person={title:p.title,history:[],index:people.length};
    for(const part of [p,...(p.earlier||[])]){
      const row=add(part,'person');
      if(!row||row.links.includes(person.index))continue;
      person.history.push(row);row.links.push(person.index);
    }
    if(person.history.length)people.push(person);
  }
  for(const e of view.causes||[]){
    const r=add(e,'cause');if(r)r.proof=e.groups||[];
  }
  const list=Array.from(rows.values());
  for(const r of view.uncertain||[]){
    if(r.text&&Number.isSafeInteger(r.floor))list.push({type:'rumor',floor:r.floor,text:r.text,links:[],proof:[]});
  }
  return {people,rows:list.sort(byTime),blocked:false};
}
const labels={all:'全部',person:'人物',world:'世界',cause:'因果',rumor:'传闻'};
export function bindJournal({root,read,art,icon,openRoster,shown,follow,onExit}){
  const q=s=>root.querySelector(s), feed=q('.jr-stream'),rail=q('.jr-side'),top=q('.jr-banner');
  const body=root.closest('.we-body');
  let filter='all',limit=9,selected=-1,peopleLimit=5,cache=null,timer,stamp=0,at=0,query='',searching=false;
  // Keep image sources out of the searchable model and its equality check.
  // Late database results and custom changes update only the visible frames.
  let portraits;
  const face=p=>`<span aria-hidden="true" class="jr-face hue-${p.index%5}" data-jr-face="${p.index}"><span>${esc(nameMark(p.title))}</span></span>`;
  function paintFaces(){
    for(const box of root.querySelectorAll('[data-jr-face]')){
      const person=cache.people[Number(box.dataset.jrFace)];
      const url=person && portraits?.get(person.title);
      const prior=box.querySelector('img');
      if(prior && prior.getAttribute('src')===url)continue;
      prior?.remove();
      box.classList.remove('jr-illustrated');
      if(!url)continue;
      const img=box.ownerDocument.createElement('img');
      img.alt='';
      img.referrerPolicy='no-referrer';
      img.decoding='async';
      img.addEventListener('load',()=>{
        if(img.parentNode===box)box.classList.add('jr-illustrated');
      },{once:true});
      img.addEventListener('error',()=>img.remove(),{once:true});
      box.append(img);
      img.src=url;
    }
  }
  const action=(a,text,cls='',attrs='')=>`<button type="button" class="${cls}" data-jr="${a}" ${attrs}>${text}</button>`;
  const chip=p=>action('person:'+p.index,face(p)+'<span>'+esc(p.title)+'</span>'+icon('chevron'),'jr-link');
  const tag=r=>r.type==='rumor'?'传闻 · 未证实':r.links.length?'人物近况':r.type==='cause'?'相关记录':'世界变化';
  const proof=r=>r.proof.length?'<details class="jr-proof"><summary>查看依据</summary>'+r.proof.map(g=>'<ul>'+g.map(a=>'<li>第 '+a.floor+' 楼　'+esc(a.text)+'</li>').join('')+'</ul>').join('')+'</details>':'';
  const line=r=>'第 '+r.floor+' 楼';
  let from=0,previous=null,bookmark=null;
  top.innerHTML=art+'<div class="voy-lead"></div>';
  const lead=q('.voy-lead');
  function draw(){
    if(!cache)return;
    const {rows,people,day,phase,blocked}=cache;
    const person=people[selected], arrow=icon('chevron');
    // The graph's day label can predate the last verified calendar source.
    const date=day?'图谱标记 · 第 '+day+' 日'+(phase?'　·　'+phase:''):'旅途记录';
    const choices=[
      ['all',rows],['person',rows.filter(r=>r.links.length)],['world',rows.filter(r=>r.type==='world')],
      ['cause',rows.filter(r=>r.proof.length)],['rumor',rows.filter(r=>r.type==='rumor')]
    ].filter(([k,a])=>k==='all'||a.length);
    if(!choices.some(([k])=>filter===k))filter='all';
    const selectedRows=person?person.history:choices.find(([k])=>k===filter)[1];
    const term=query.trim().toLowerCase();
    const current=person||!term?selectedRows:selectedRows.filter(r=>
      (line(r)+' '+r.text+' '+r.links.map(i=>people[i].title).join(' ')).toLowerCase().includes(term));
    if(at>=current.length||at<0)at=0;
    const focus=current[at];
    const linked=r=>r.links.filter(i=>i!==selected).map(i=>chip(people[i])).join('');
    const links=r=>{const text=linked(r);return text?'<div class="jr-links">'+text+'</div>':''};
    const stepper=current.length>1?'<div class="voy-step">'+
      action('newer',icon('back'),'','aria-label="较新一条" '+(at?'':'disabled'))+
      '<span>'+(at+1)+' / '+current.length+'</span>'+
      action('older',arrow,'','aria-label="较早一条" '+(at+1===current.length?'disabled':''))+'</div>':'';
    root.classList.toggle('jr-solo',!people.length);
    root.classList.toggle('jr-reading',!!person);
    root.classList.toggle('way-begin',!rows.length&&!blocked);
    const dateLine='<div class="jr-date">'+esc(date)+'</div>';
    if(person){
      lead.innerHTML=action('back',icon('back')+'返回手记','jr-back')+
        '<div class="jr-bio">'+face(person)+'<div><h3 tabindex="-1">'+esc(person.title)+'</h3><small>公开近况　·　'+person.history.length+' 条记录</small></div></div>'+
        '<div class="jr-related">'+action('sky',icon('constellation')+'在星图定位')+action('record',icon('guide')+'人物档案')+'</div><div class="jr-choice" role="status"></div>';
    }else if(focus){
      lead.innerHTML=`<article class="jr-entry voy-page jr-${focus.type}"><div class="voy-kicker">${dateLine}<span>${line(focus)}　·　${tag(focus)}</span></div>
        <p tabindex="-1">${esc(focus.text)}</p>${links(focus)}${proof(focus)}</article>${stepper}`;
    }else{
      lead.innerHTML=dateLine+'<h2>世界手记</h2><div class="jr-latest">'+(blocked?'正在核对当前剧情':term?'没有匹配的见闻':'先照常聊天，或把之前的故事接进来。')+'</div>'+
         (!rows.length?'<div class="way-first"><button type="button" data-ww="guide:'+(blocked?'help':'start')+'">'+icon('guide')+(blocked?'查看排查方法':'第一次玩')+'</button>'+
           (blocked?'':'<button type="button" data-ww="guide:resume">接入旧档'+arrow+'</button>')+'</div>':'');
    }
    const search=searching?'<div class="voy-search">'+icon('find')+'<input type="search" maxlength="120" autocomplete="off" placeholder="人物、见闻或楼层" value="'+esc(query)+'" aria-label="搜索公开见闻">'+action('search',icon('x'),'','aria-label="结束搜索"')+'</div>':'';
    const filters=!person&&choices.length>1?'<div class="jr-filters" aria-label="筛选见闻">'+choices.map(([k])=>action('filter:'+k,labels[k],'','aria-pressed="'+(filter===k)+'"')).join('')+'</div>':'';
    const heading='<div class="jr-section"><h3>'+(person?'人物足迹':'近日见闻')+'</h3><span>'+current.length+' 条</span>'+
      (!person&&rows.length&&!searching?action('search',icon('find'),'voy-search-open','aria-label="搜索手记"'):'')+'</div>';
    const entries=current.slice(0,Math.max(limit,at+1)).map((r,i)=>{
      if(!person&&i===at)return '';
      const article=person?'<p>'+esc(r.text)+'</p>':action('open:'+i,'<span>'+esc(r.text)+'</span>'+arrow,'voy-read');
      return `<article class="jr-entry jr-${r.type}"><i aria-hidden="true"></i><div class="jr-meta"><span>${line(r)}</span> · ${tag(r)}</div>${article}${links(r)}${proof(r)}</article>`;
    }).join('');
    const empty=term?'<div class="jr-empty"><p>当前分类中没有匹配的公开见闻。</p>'+action('reset','清除筛选','jr-link')+'</div>':
      '<div class="jr-empty">'+icon('guide')+'<h4>'+(blocked?'暂时无法核对这段剧情':'手记还没有公开见闻')+'</h4><p>'+(blocked?'当本档的选稿和世界范围可以确认时，手记会继续显示。':'这里记下可以公开的场外变化。想找正文里的人，可以先翻人物簿。')+'</p>'+'<div class="leaf-first-tools">'+action('roster','打开人物簿'+arrow,'jr-link')+'<button type="button" data-ww="next:we-status">没建图？查看最近结果'+arrow+'</button></div></div>';
    const result=filters+(entries?'<div class="jr-ledger">'+entries+'</div>':focus?'<p class="voy-end">当前见闻已在卷首展开</p>':empty)+
      (current.length>Math.max(limit,at+1)?action('more','继续往前读'+arrow,'jr-back'):'');
    // Preserve the real input while typing so the mobile keyboard and IME stay open.
    const input=feed.querySelector('.voy-search input');
    if(!person&&searching&&input&&input.value===query){
      feed.querySelector('.jr-section>span').textContent=current.length+' 条';
      feed.querySelector('.voy-results').innerHTML=result;
    }else feed.innerHTML=heading+(person?'':search)+'<div class="voy-results">'+result+'</div>';
    const related=person?new Set(person.history.flatMap(r=>r.links)):null;
    const side=person?people.filter(p=>related.has(p.index)&&p!==person):people;
    rail.innerHTML=(side.length?'<div class="jr-section"><h3>'+(person?'同一段见闻':'相关人物')+'</h3><span>'+side.length+'</span></div><div class="voy-cast">'+
      side.slice(0,peopleLimit).map(p=>action('person:'+p.index,face(p)+'<span><b>'+esc(p.title)+'</b><small>'+line(p.history[0])+'</small></span>'+arrow,'jr-name')).join('')+'</div>'+
      (side.length>peopleLimit?action('people','更多人物','jr-back'):''):'')+
      (people.length?action('roster',icon('guide')+'查看人物簿'+arrow,'voy-roster'):'');
    paintFaces();
  }
  function clear(){
    stamp++;clearTimeout(timer);selected=-1;filter='all';limit=9;cache=null;peopleLimit=5;portraits=null;
    lead.textContent=feed.textContent=rail.textContent='';at=0;query='';searching=false;
    previous=bookmark=null;from=0;onExit?.();
    root.classList.remove('jr-reading','way-begin');
  }
  function refresh(){
    clearTimeout(timer);
    if(!shown())return;
    const token=++stamp;
    timer=setTimeout(()=>{
      if(!shown()||token!==stamp)return;
      let raw;
      try{raw=read?.()}catch{raw={blocked:true}}
      const s=raw?.clock,data=journalModel(raw);
      const day=!data.blocked&&Number.isSafeInteger(s?.day)&&s.day>0?s.day:null;
      const phase=/^[\u4e00-\u9fff]{1,6}$/u.test(s?.phase||'')?s.phase:'';
      const next={...data,day,phase};
      portraits=data.people.length?raw?.portraits:null;
      if(JSON.stringify(next)===JSON.stringify(cache)){paintFaces();return}
      selected=-1;at=0;bookmark=null;onExit?.();cache=next;draw();
    },18);
  }
  const focusSearch=()=>{const el=q('.voy-search input');el?.focus({preventScroll:true});return el};
  const find=e=>{
    if(!cache||selected!==-1||!e.target.matches?.('.voy-search input')||e.isComposing)return;
    query=e.target.value.slice(0,120);
    at=0;limit=9;draw();
  };
  root.addEventListener('input',find);
  root.addEventListener('compositionend',find);
  root.addEventListener('click',e=>{
    const a=e.target?.closest?.('[data-jr]');if(!a||!cache||a.disabled)return;
    const [cmd,key]=a.dataset.jr.split(':');
    if(cmd==='sky'||cmd==='record'){
      if(!follow(cache.people[selected],cmd))q('.jr-choice').textContent='无法唯一确认这位人物，请到人物簿手动选择。';
      return;
    }
    if(cmd==='roster'){openRoster();return}
    if(cmd==='people')peopleLimit+=12;
    if(cmd==='more')limit+=12;
    if(cmd==='filter'){filter=key;limit=9;at=0}
    if(cmd==='reset'){at=0;query='';filter='all'}
    if(cmd==='search'){searching=!searching;query='';at=0}
    if(cmd==='open')at=Number(key);
    if(cmd==='older')at++;
    if(cmd==='newer')at--;
    if(cmd==='person'){
      if(selected===-1){from=body.scrollTop;previous=a.dataset.jr;bookmark={at,limit,peopleLimit}}
      selected=Number(key);at=0;limit=9;
    }
    if(cmd==='back'){
      selected=-1;if(bookmark)({at,limit,peopleLimit}=bookmark);
      onExit?.();
    }
    draw();
    if(cmd==='person'){body.scrollTop=0;q('.jr-back')?.focus({preventScroll:true})}
    else if(cmd==='back'){body.scrollTop=from;q('[data-jr="'+previous+'"]')?.focus({preventScroll:true})}
    else if(cmd==='search'&&searching)focusSearch();
    else if(['open','filter','older','newer'].includes(cmd)){
      body.scrollTop=0;
      const target=q('[data-jr="'+a.dataset.jr+'"]:not(:disabled)')||q('.voy-lead p');
      target?.focus({preventScroll:true});
    }else q('[data-jr="'+a.dataset.jr+'"]')?.focus({preventScroll:true});
  });
  return {clear,refresh};
}
