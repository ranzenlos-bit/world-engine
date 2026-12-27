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
export function bindJournal({root,read,art,icon,openRoster,shown,follow}){
  const q=s=>root.querySelector(s);
  let filter='all',limit=9,selected=-1,peopleLimit=5,cache=null,timer,stamp=0;
  const face=p=>`<span aria-hidden="true" class="jr-face hue-${p.index%5}"><span>${esc(nameMark(p.title))}</span></span>`;
  const action=(a,text,cls='')=>`<button type="button" class="${cls}" data-jr="${a}">${text}</button>`;
  const feed=q('.jr-stream'),rail=q('.jr-side'),top=q('.jr-banner');
  top.innerHTML=art+'<div class="jr-heading"><div class="jr-date"></div><h2>世界手记</h2><div class="jr-latest"></div></div>';
  const date=q('.jr-date'),latest=q('.jr-latest');
  function draw(){
    if(!cache)return;
    const {rows,people,day,phase,blocked}=cache;
    const person=people[selected];
    date.textContent=day?'第 '+day+' 日'+(phase?'　·　'+phase:''):'旅途记录';
    const newest=rows.find(x=>x.type!=='rumor');
    latest.textContent=blocked?'等待核对当前剧情':newest?'最近更新于第 '+newest.floor+' 楼':(rows.length?'传闻尚待证实':'从这里开始记录旅途');
    const choices=[
      ['all',rows],['person',rows.filter(r=>r.links.length)],['world',rows.filter(r=>r.type==='world')],
      ['cause',rows.filter(r=>r.proof.length)],['rumor',rows.filter(r=>r.type==='rumor')]
    ].filter(([k,a])=>k==='all'||a.length);
    if(!choices.some(([k])=>filter===k))filter='all';
    const current=person?person.history:choices.find(([k])=>k===filter)[1];
    const arrow=icon('chevron');
    const heading=person
      ? action('back',icon('back')+'返回手记','jr-back')+`<div class="jr-bio">${face(person)}<div><h3>${esc(person.title)}</h3><small>这段旅途中的公开记录</small></div></div>`
      : `<div class="jr-section"><h3>近日见闻</h3>${rows.length?'<span>'+rows.length+' 条</span>':''}</div>`+
      (choices.length<2?'':'<div class="jr-filters" aria-label="筛选见闻">'+choices.map(([k])=>`<button type="button" data-jr="filter:${k}" aria-pressed="${filter===k}">${labels[k]}</button>`).join('')+'</div>');
    const body=current.slice(0,limit).map(r=>{
      const tag=r.type==='rumor'?'传闻 · 未证实':r.links.length?'人物近况':r.type==='cause'?'相关记录':'世界变化';
      const linked=r.links.filter(i=>i!==selected).map(i=>action('person:'+i,face(people[i])+'<span>'+esc(people[i].title)+'</span>'+arrow,'jr-link')).join('');
      const proof=r.proof.length?'<details class="jr-proof"><summary>查看依据</summary>'+r.proof.map(g=>'<ul>'+g.map(a=>'<li>第 '+a.floor+' 楼　'+esc(a.text)+'</li>').join('')+'</ul>').join('')+'</details>':'';
      return `<article class="jr-entry jr-${r.type}"><i aria-hidden="true"></i><div class="jr-meta"><span>第 ${r.floor} 楼</span> · ${tag}</div><p>${esc(r.text)}</p>${linked?'<div class="jr-links">'+linked+'</div>':''}${proof}</article>`;
    }).join('');
    const trail=person?'<div class="jr-related">'+action('sky',icon('constellation')+'在星图定位')+action('record',icon('guide')+'人物档案')+'</div><div class="jr-choice" role="status"></div>':'';
    feed.innerHTML=heading+trail+(body?'<div class="jr-ledger">'+body+'</div>':
      '<div class="jr-empty">'+icon('guide')+'<h4>'+(blocked?'暂时无法核对这段剧情':'手记还没有公开见闻')+'</h4><p>'+(blocked?'当本档的选稿和世界范围可以确认时，手记会继续显示。':'本档有可回顾的公开变化后，它们会按楼层出现在这里。')+'</p>'+action('roster','打开人物簿'+arrow,'jr-link')+'</div>')+
      (current.length>limit?action('more','继续往前读'+arrow,'jr-back'):'');
    rail.innerHTML=people.length?'<div class="jr-section"><h3>相关人物</h3><span>'+people.length+'</span></div>'+
      people.slice(0,peopleLimit).map(p=>action('person:'+p.index,face(p)+'<span><b>'+esc(p.title)+'</b><small>第 '+p.history[0].floor+' 楼</small></span>'+arrow,'jr-name'+(p===person?' current':''))).join('')+
      (people.length>peopleLimit?action('people','更多人物','jr-back'):''):'';
    root.classList.toggle('jr-solo',!people.length);
    root.classList.toggle('jr-reading',!!person);
  }
  function clear(){
    stamp++;clearTimeout(timer);selected=-1;filter='all';limit=9;cache=null;peopleLimit=5;
    feed.textContent=rail.textContent=latest.textContent=date.textContent='';
    root.classList.remove('jr-reading');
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
      if(JSON.stringify(next)===JSON.stringify(cache))return;
      selected=-1;cache=next;draw();
    },18);
  }
  let from=0,previous=null;
  root.addEventListener('click',e=>{
    const a=e.target?.closest?.('[data-jr]');if(!a||!cache)return;
    const [cmd,key]=a.dataset.jr.split(':');
    const body=root.closest('.we-body');
    if(cmd==='sky'||cmd==='record'){
      if(!follow(cache.people[selected],cmd))q('.jr-choice').textContent='无法唯一确认这位人物，请到人物簿手动选择。';
      return;
    }
    if(cmd==='roster'){openRoster();return}
    if(cmd==='people')peopleLimit+=12;
    if(cmd==='more')limit+=12;
    if(cmd==='filter'){filter=key;limit=9}
    if(cmd==='person'){
      if(selected===-1){from=body.scrollTop;previous=a.dataset.jr}
      selected=Number(key);
    }
    if(cmd==='back')selected=-1;
    draw();
    if(cmd==='person'){body.scrollTop=0;q('.jr-back')?.focus({preventScroll:true})}
    else if(cmd==='back'){body.scrollTop=from;q('[data-jr="'+previous+'"]')?.focus({preventScroll:true})}
    else q('[data-jr="'+a.dataset.jr+'"]')?.focus({preventScroll:true});
  });
  return {clear,refresh};
}
