export { dossierBar, dossierView, renderDossiers, revealDossier } from './dossier.mjs';
const esc=t=>String(t??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const clip=(s,n)=>Array.from(s).length>n?Array.from(s).slice(0,n-1).join('')+'…':s;
const visible=c=>c?.items.filter(x=>x.visible)||[];
const tokens=c=>c.items.flatMap(x=>[[x.token,!!x.temporary],...(x.detail?[[x.detail,false]]:[])]);
const sealed=c=>c.items.some(x=>!x.visible||x.detail&&!x.details);
const heading=c=>{
  const part=visible(c)[0];
  if(!part)return '未揭晓的篇章';
  const lines=part.text.split(/[，。！？；\n]/u).filter(Boolean);
  if(part.kind==='听说'&&part.text.length<16)return '传来的消息';
  const fragment=lines.find(x=>x.length>=4&&x.length<=10);
  const object=part.text.match(/(?:买下|接手|盘下|收起|挂起|送来|找到|打听|修好|收到了?)(?:了)?([^，。！？；\n]{3,10})(?=[，。！？；\n]|$)/u)?.[1];
  return (part.kind==='听说'?'听说 · ':'')+clip(object||fragment||lines[0]||part.text,10);
};
const named=p=>p?.rows.some(x=>x.visible&&(x.details||x.text.includes(p.name)));
const title=p=>named(p)?p.name:'尚未相识';
const linked=(p,c)=>p.chapters.some(x=>x.key===c.key&&visible(x).some(t=>
  (t.details||t.text.includes(p.name))&&visible(c).some(w=>t.id===w.id)));
const entry=c=>c.items[0].detail||c.items[0].token;
const match=(c,q)=>!q||visible(c).some(x=>x.text.toLowerCase().includes(q));
const getBook=(read,limit)=>{try{return read?.(limit)||{}}catch{return {blocked:true}}};

// Commands keep only page keys. A stale reveal may never expand a replacement page.
export function bookCommand(vs,button,read){
  const cmd=button.dataset.rd;
  if(cmd==='enter'){
    vs.reader={focus:vs.obs?.focus,fromActor:vs.obs?.actor};
    return;
  }
  const o=vs.reader;
  if(!o)return;
  if(cmd==='leave'){delete vs.reader;return}
  const action=o.actions?.[Number(cmd)];
  if(!action)return;
  if(action.reveal){
    const book=getBook(read,vs.obs?.floor);
    const pages=o.actor?book.people?.find(p=>p.id===o.actor)?.chapters:book.chapters;
    const c=pages?.find(ch=>entry(ch)===o.anchor);
    o.changed=!c||book.partition!==action.partition||JSON.stringify(tokens(c))!==action.reveal;
    if(!o.changed)book.shelf.reveal(tokens(c));
  }else Object.assign(o,{changed:false},action);
}
export function renderBook(vs,read,avatar,query){
  const o=vs.reader,limit=vs.obs?.floor;
  const book=getBook(read,limit),world=book.chapters||[],people=book.people||[];
  const links=[];
  o.actions=[];
  function btn(change,label,cls='',attr=''){
    const id=typeof change==='string'?change:String(o.actions.push(change)-1);
    return '<button type="button" data-rd="'+id+'" class="'+cls+'" '+attr+'>'+label+'</button>';
  }
  const leave=btn('leave',icon('back')+'返回星图','exit');
  const wrap=body=>({html:'<section class="we-reader" aria-label="群星纪事连读"><div class="folio'+(o.night?' night':'')+'">'+body+'</div></section>',links,count:world.length,filters:''});
  if(!world.length)return wrap(leave+'<div class="paper"><h2>群星纪事</h2><p>'+(book.blocked?'当前存档或选稿还不能核对，请稍后再试。':'这里还没有可连读的故事。选中其他时间，或等故事有了新进展再来看看。')+'</p></div>');
  if(o.fromActor){
    const p=people.find(p=>p.id===o.fromActor);
    if(p)o.actor=p.id;
    else o.index='people';
    delete o.fromActor;
  }
  const actor=people.find(p=>p.id===o.actor);
  if(o.actor&&!actor){o.actor=null;o.index='people'}
  const list=actor?actor.chapters:world;
  const q=String(query||'').trim().toLowerCase();
  const pages=list.filter(ch=>match(ch,q)||actor&&named(actor)&&actor.name.toLowerCase().includes(q));
  let ch=pages.find(x=>entry(x)===o.anchor);
  // The bookmark follows a story, never its reveal permissions. Recheck the
  // partition before reusing a position after a correction or a late insert.
  if(!ch&&o.partition===book.partition&&o.lastActor===o.actor&&o.anchor===o.lastAnchor)
    ch=pages.find(x=>x.key===o.lastStory);
  if(!ch&&o.focus){
    ch=pages.find(x=>x.items.some(y=>y.id===o.focus));
    if(!ch)o.index=actor?'bio':'world';
  }
  delete o.focus;
  if(!ch)ch=pages.find(x=>visible(x).some(row=>row.kind==='后台行动'))||pages.find(x=>visible(x).length)||pages[0];
  o.anchor=ch&&entry(ch);
  o.partition=book.partition;o.lastStory=ch?.key;o.lastAnchor=o.anchor;o.lastActor=o.actor;
  const wi=world.findIndex(c=>c.key===ch?.key);
  const index=pages.indexOf(ch),rows=visible(ch);
  const jump=(c,p)=>({anchor:c&&entry(c),actor:p?.id||null,index:null,source:false,offset:0});
  const asPerson=p=>{
    const next=p.chapters.find(x=>x.key===ch?.key&&x.items.some(r=>rows.some(w=>w.id===r.id)));
    return jump(next||p.chapters.find(x=>x.key===ch?.key)||p.chapters[0],p);
  };
  const relatives=ch&&!actor?people.filter(p=>linked(p,ch)):[];
  const faces=actor?[actor]:relatives.slice(0,2);
  const skyPages=pages;
  const sky=ch?[ch,...skyPages.filter(x=>x!==ch).slice(Math.max(0,index-1),Math.max(0,index-1)+2)]:[];
  if(ch&&sky.length<3)for(const c of skyPages)if(!sky.includes(c)&&sky.length<3)sky.push(c);
  function node(i,label,change,graphic,on,locked,lit){
    const [x,y]=spots[i];
    return btn(change,graphic+'<span class="name">'+esc(clip(label,6))+'</span>',
      'cel'+(on?' current':'')+(locked?' covered':'')+(lit?' lit':''),
      'style="--x:'+x+'%;--y:'+y+'%" aria-current="'+on+'" aria-label="'+esc(label)+'"');
  }
  function chart(){
    if(o.fold)return '';
    const stars=sky.map((c,i)=>{
      const locked=!visible(c).length;
      return node(i,locked?'尚未揭晓':heading(c),jump(c,actor),compass(locked),!i,locked,!sealed(c));
    }).join('');
    const portraits=faces.map((p,i)=>{
      if(!named(p))return '';
      const url=avatar(p.id);
      sky.forEach((c,j)=>{if(linked(p,c))links.push([j,3+i,!j,!sealed(c)])});
      const face='<span class="face ob-initial">'+esc(Array.from(p.name)[0])+(url?'<img alt="" referrerpolicy="no-referrer" src="'+esc(url)+'">':'')+'</span>';
      return node(3+i,p.name,asPerson(p),face,p===actor,false,false);
    }).join('');
    return '<div class="chart"><canvas aria-hidden="true" class="heavens"></canvas><div class="say">群星会记住你的故事</div>'+stars+portraits+'<div class="chart-tip">点星读故事　点人看列传</div></div>';
  }
  const dir={index:actor?'bio':'world',offset:0};
  const isBio=o.index==='people'||o.index==='bio'||!!actor&&o.index!=='world';
  const bar='<div class="bar">'+btn({fold:!o.fold},o.fold?'﹀ 展开':'︿ 收起','sky-fold','aria-expanded="'+!o.fold+'"')+
    '<div class="brand">群星纪事</div>'+btn(o.index?{index:null}:dir,icon(o.index?'book':'menu')+(o.index?'书页':'目录'))+'</div>';
  const tabs='<div class="switch">'+btn(actor?jump(world[wi]):o.index?{index:'world',offset:0}:dir,icon('globe')+'世界纪事','','aria-pressed="'+!isBio+'"')+
    btn({index:'people',offset:0},icon('person')+'人物列传','','aria-pressed="'+isBio+'"')+'</div>';
  function directory(){
    const persons=o.index==='people';
    const items=persons?people.filter(p=>!q||named(p)&&p.name.toLowerCase().includes(q)||p.chapters.some(c=>match(c,q))):o.index==='world'?world.filter(x=>match(x,q)):pages;
    const start=Math.min(o.offset||0,Math.max(0,Math.floor((items.length-1)/8)*8));
    return '<h2>'+(persons?'选择一位传主':o.index==='world'?'世界纪事':esc(title(actor))+' · 列传')+'</h2><div class="index">'+
      items.slice(start,start+8).map((x,j)=>btn(persons?asPerson(x):jump(x,o.index==='bio'?actor:null),
      '<span class="num">'+(start+j+1)+'</span><b>'+esc(persons?title(x):heading(x))+'</b>'+icon(persons?'next':sealed(x)?'lock':'star'),'row')).join('')+
      (items.length?'':'<p>没有可供查阅的记录。</p>')+'</div><div class="meta">'+
      (start?btn({offset:start-8},'上一页'):'')+(start+8<items.length?btn({offset:start+8},'下一页'):'')+'</div>';
  }
  function paragraph(x){
    const hear=x.kind==='听说';
    const line=x.details&&x.speaker?'从'+esc(x.speaker)+'那里听说':hear?'听说':'';
    let body=esc(x.text);
    if(!actor){
      const hits=relatives.map(p=>({p,at:x.text.indexOf(p.name)})).filter(({p,at})=>at>=0&&p.rows.some(t=>t.id===x.id&&t.visible))
        .sort((a,b)=>a.at-b.at||b.p.name.length-a.p.name.length);
      let next=0;body='';
      for(const {p,at} of hits){
        if(at<next)continue;
        body+=esc(x.text.slice(next,at))+btn(asPerson(p),esc(p.name),'linkperson');
        next=at+p.name.length;
      }
      body+=esc(x.text.slice(next));
    }
    return '<p>'+(line?'<em>'+line+' · </em>':x.gap?'<em>相隔 '+x.gap+' 天 · </em>':'')+body+'</p>';
  }
  function page(){
    if(!ch)return '<p>已揭晓的篇章中没有匹配内容，请清空筛选再看。</p>';
    const lead='<div class="chapter">第 '+(index+1)+' 章　·　'+(actor?esc(title(actor)):'世界纪事')+'</div><h2>'+esc(heading(ch))+'</h2>';
    let body='',gap=false;
    for(const x of ch.items){
      if(!x.visible){gap=!!body;continue}
      if(gap)body+='<div class="book-gap" aria-label="有一段尚未揭晓">·　✦　·</div>';
      body+=paragraph(x);gap=false;
    }
    const prose='<div class="story">'+body+'</div>';
    const peopleLinks=actor?btn(jump(world[wi]),'回到这件事 · 世界纪事','person-link'):relatives.map(p=>btn(asPerson(p),esc(p.name)+' ›','person-link')).join('');
    const hidden=sealed(ch)?'<div class="veil">'+seal()+'<div><strong>'+(rows.length===ch.items.length?'还有获知经过':'这里还有一段故事')+'</strong><small>仅供你阅读，主角不会知情</small></div>'+
      btn({reveal:JSON.stringify(tokens(ch)),partition:book.partition},rows.length?'揭晓余下内容':'揭晓本章','reveal')+'</div>':'';
    const sources=o.source?'<div class="source">'+rows.map(x=>'<p><strong>'+(x.detail&&!x.details?'获知经过未揭晓':esc(x.kind))+(x.detail&&!x.details?'':' · 第 '+x.floor+' 楼'+(x.speaker?' · 来自'+esc(x.speaker):''))+'</strong><br>'+esc(x.text)+'</p>').join('')+'</div>':'';
    return lead+prose+hidden+'<div class="people-links">'+peopleLinks+'</div><div class="meta">'+
      (rows.length?btn({source:!o.source},icon('scroll')+(o.source?'收起出处':'核对出处 · '+rows.length),'','aria-expanded="'+!!o.source+'"'):'<span></span>')+
      btn({night:!o.night},icon(o.night?'sun':'moon')+(o.night?'日读':'夜读'))+'</div>'+sources;
  }
  const pager='<div class="pager">'+(index>0?btn(jump(pages[index-1],actor),icon('back')+'上一章'):btn(dir,icon('book')+'目录'))+
    '<span>✦　'+(index+1)+' / '+pages.length+'</span>'+(index+1<pages.length?btn(jump(pages[index+1],actor),'下一章'+icon('next'),'forward'):btn(dir,'目录'+icon('menu')) )+'</div>';
  const note=o.changed?'篇章刚刚有变化，请核对后再揭晓。':!book.shelf.local?'本次已读仅在当前页面保留。':'';
  return wrap(bar+chart()+tabs+'<section class="paper" aria-live="polite">'+(limit!=null?'<small>回看到第 '+limit+' 楼</small>':'')+
    (note?'<p role="status">'+note+'</p>':'')+(o.index?directory():page())+'</section>'+(o.index||!ch?'':pager)+leave);
}
const paths={
back:'M15 5 8 12l7 7',next:'m9 5 7 7-7 7',
menu:'M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1',
book:'M12 6Q6 3 2 5v15q4-2 10 1 6-3 10-1V5q-5-2-10 1v15',
globe:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM3 12h18M12 2.5c6 5 6 14 0 19-6-5-6-14 0-19Z',
person:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2q0-6 8-6t8 6v2',
seal:'M12 2 22 8l-3 11-7 3-7-3L2 8Z M7 13l3 3 7-8',
pin:'M19 10c0 5-7 12-7 12S5 15 5 10a7 7 0 1 1 14 0ZM14 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
lock:'M6 10h12q1 0 1 1v9H5v-9q0-1 1-1ZM8 10V7a4 4 0 0 1 8 0v3M12 14v2',
star:'M12 2 14.6 9.4 22 12l-7.4 2.6L12 22l-2.6-7.4L2 12l7.4-2.6Z',
scroll:'M5 3h13a3 3 0 0 1 3 3v2h-4M17 18V6a3 3 0 0 0-6 0M3 6a3 3 0 1 1 6 0H3V18a3 3 0 1 0 6 0h12a3 3 0 0 1-3 3H6M7 10h6M7 14h5',
quill:'m2 22 13-13M5 19l1-8 7-7q4-4 8-1 2 4-2 8l-3 3h-5l2 2-2 2-6 1Z',
moon:'M20 15A9 9 0 0 1 9 4 9 9 0 1 0 20 15Z',
sun:'M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2',
add:'M12 3v18M3 12h18',reset:'M3 11a9 9 0 1 1 3 8M3 4v7h7',
flag:'M5 22V4q4-2 8 0t8 0v11q-4 2-8 0t-8 0',
mail:'M2 5h20v14H2ZM2 5l10 8L22 5',
compass:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM17 7l-3 7-7 3 3-7Z'
};
function icon(k){return '<svg viewBox="0 0 24 24" aria-hidden="true" class="ico"><path d="'+paths[k]+'"/></svg>'}
function seal(){return '<svg viewBox="0 0 40 48" aria-hidden="true" class="seal"><g fill="none" stroke="currentColor" stroke-width="1.35"><path d="M20 1 38 13 35 35 20 47 5 35 2 13Z M20 6 34 15 31 33 20 42 9 33 6 15Z"/><path d="M13 21h14v11H13ZM16 21v-4a4 4 0 1 1 8 0v4M20 25v3"/></g></svg>'}
function compass(locked,on){
 const arms=Array.from({length:8},(_,j)=>'<path transform="rotate('+j*45+' 30 30)" d="M30 2L33 21L30 18L27 21Z" opacity="'+(j%2?0.5:1)+'" fill="currentColor"/>').join('');
 return '<svg aria-hidden="true" class="spark" viewBox="0 0 60 60"><circle cx="30" cy="30" r="20" fill="#101f34" stroke="currentColor"/>'+arms+'<path stroke="currentColor" fill="#112842" d="M30 8L52 30L30 52L8 30Z"/>'+
 (locked?'<g stroke="#e3dfd8" stroke-width="1.8" fill="none"><rect x="22" y="28" width="16" height="12" rx="2"/><path d="M25 28v-4a5 5 0 1 1 10 0v4M30 32v5"/></g>':'<path fill="currentColor" class="coreglow" d="M30 10L34 24L41 19L36 26L50 30L36 34L41 41L34 36L30 50L26 36L19 41L24 34L10 30L24 26L19 19L26 24Z"/><path fill="#fff9d7" d="M30 18L32 28L42 30L32 32L30 42L28 32L18 30L28 28Z"/>')+'</svg>';
}
const spots=[[50,46],[73,26],[29,69],[21,28],[81,65]];
export function paintBook(root,links){
 const canvas=root.querySelector?.('.we-reader .heavens');if(!canvas)return;
 const w=canvas.clientWidth,h=canvas.clientHeight;if(!w||!h)return;
 const d=Math.min(globalThis.devicePixelRatio||1,2);
 canvas.width=Math.floor(w*d);canvas.height=Math.floor(h*d);
 const g=canvas.getContext('2d');if(!g)return;
 g.scale(d,d);let r=15403;
 const rand=()=>{r=(r*16807)%2147483647;return r/2147483647};
 const brush=(x,y,r,color)=>{const b=g.createRadialGradient(x,y,0,x,y,r);b.addColorStop(0,color);b.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=b;g.fillRect(x-r,y-r,r*2,r*2)};
 const dot=(x,y,r,col)=>{g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fillStyle=col;g.fill()};
 const line=(x,y,X,Y,col,size=1)=>{g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.lineWidth=size;g.strokeStyle=col;g.stroke()};
 const poly=(pts,color)=>{g.fillStyle=color;g.beginPath();pts.forEach(([x,y],i)=>i?g.lineTo(x,y):g.moveTo(x,y));g.closePath();g.fill()};
 const gold='#f6d28d',sky=g.createLinearGradient(0,0,0,h);
 ['#0c1931','#132b48','#1e3a59','#364566','#785078','#e2937a','#173047'].forEach((v,i)=>sky.addColorStop([0,.26,.51,.68,.75,.88,1][i],v));
 g.fillStyle=sky;g.fillRect(0,0,w,h);
 g.globalCompositeOperation='screen';
 for(let i=0;i<260;i++){
  const x=rand()*w,rel=x/w;
  const y=h*(.71-rel*.56+.08*Math.cos(rel*9)+(rand()+rand()-1)*.24);
  brush(x,y,rand()*34+5,rel<.44?'#43bbcd1b':rel<.68?'#99adff18':'#cd91ea19');
 }
 for(let i=0;i<w*3.7;i++){
  let x=rand()*w,y=h*(.71-x/w*.56+.08*Math.cos(x/w*9)+(rand()+rand()+rand()-1.5)*.15);
  dot(x,y,rand()*.65+.07,'#d8e5ff72');
 }
 for(let i=0;i<w*1.12;i++){
  const x=rand()*w,y=rand()*h*.85,s=rand();
  dot(x,y,s*s*.94+.17,i%2?'#ffefc897':'#e0f4ff99');
  if(s>.966){brush(x,y,7,'#8ebdff88');line(x-2.5,y,x+2.5,y,'#fee5bdc7',.6);line(x,y-4,x,y+4,'#fee5bdcc',.7)}
 }
 g.globalCompositeOperation='source-over';
 const cx=w/2,cy=h*.46,rad=Math.min(h*.47,w*.37);
 g.save();g.translate(cx,cy);
 for(const scale of [1.04,1,.91,.56,1.32]){
  g.beginPath();g.arc(0,0,rad*scale,0,Math.PI*2);g.strokeStyle=scale===1?'#fddd9f80':'#f6d08b40';g.lineWidth=.8;g.stroke()
 }
 for(let n=0;n<120;n++){
  g.rotate(Math.PI/60);line(0,rad*.985,0,rad*.985-(n%10===0?10:n%5===0?6:3),'#ffda9080',.7)
 }
 for(let a of [-.38,.45]){g.beginPath();g.ellipse(0,0,w*.56,h*.22,a,0,Math.PI*2);g.strokeStyle='#ebc38155';g.lineWidth=.7;g.stroke()}
 g.restore();
 const water=h*.89;
 for(let k=0;k<3;k++){
  let pts=[[0,water]];
  for(let x=0;x<=w+12;x+=10)pts.push([x,water-h*(.064-k*.019+Math.sin(x/w*21+k)*.024+rand()*.043)]);
  pts.push([w,water]);poly(pts,['#614b65','#443d59','#21354b'][k]);
 }
 const dusk=g.createLinearGradient(0,water,0,h);dusk.addColorStop(0,'#486383');dusk.addColorStop(1,'#0b1729');g.fillStyle=dusk;g.fillRect(0,water,w,h-water);
 for(let i=0;i<170;i++){let x=w*rand(),y=water+rand()*.11*h;line(x,y,x+rand()*13,y,i%4?'#ffd69a55':'#accae057',.7)}
 const town='#101c30';
 for(let i=0;i<23;i++){
  const x=w-(i*6),y=water-6-rand()*16*(1-i/24);
  g.fillStyle=town;g.fillRect(x,y,9,water-y+2);
  poly([[x-1,y],[x+4,y-5-rand()*9],[x+10,y]],town);
  for(let a=y+2;a<water-1;a+=4)if(rand()>.44){g.fillStyle=gold;g.fillRect(x+2,a,1.4,2)}
 }
 const lamp=w*.075,ly=water-h*.17;
 poly([[0,h],[0,water-9],[lamp,water-12],[w*.22,water+2],[w*.26,h]],town);
 poly([[lamp-7,water-6],[lamp-3,ly],[lamp+3,ly],[lamp+7,water-6]],town);
 poly([[lamp-5,ly-4],[lamp,ly-13],[lamp+5,ly-4]],town);
 poly([[lamp,ly],[w*.35,ly+6],[w*.35,ly+15]],'#ffe9ad47');
 g.fillStyle='#ffe3a3';g.fillRect(lamp-3.5,ly-4,7,6);
 g.globalCompositeOperation='screen';brush(lamp,ly,24,'#ffc66aba');g.globalCompositeOperation='source-over';
 const moonX=w*.92,moonY=h*.185;
 g.globalCompositeOperation='screen';brush(moonX,moonY,29,'#fee39563');g.globalCompositeOperation='source-over';
 g.beginPath();g.arc(moonX,moonY,11,.6,4.9);g.bezierCurveTo(moonX-4,moonY-6,moonX-2,moonY+4,moonX+9,moonY+6);g.fillStyle='#ffedbc';g.fill();
 const points=spots.map(([x,y])=>[x*w/100,y*h/100]);
 for(const [a,b,lit,read] of links){
  const [x,y]=points[a],[X,Y]=points[b];const bend=a===2&&b===4?h*.12:a===1&&b===3?-h*.13:0;
  const mx=(x+X)/2,my=(y+Y)/2+bend;
  g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(mx,my,X,Y);
  g.strokeStyle=lit?'#ffe8a4':read?'#ebc481ba':'#c4def885';g.lineWidth=lit?1.55:.88;
  if(lit){g.shadowColor='#ffcb6f';g.shadowBlur=6}
  g.stroke();g.shadowBlur=0;
  let p=mx,q=(my+(y+Y)/2)/2;
  if(lit){g.save();g.translate(p,q);g.rotate(Math.PI/4);g.fillStyle='#fff6c9';g.fillRect(-2,-2,4,4);g.restore()}
 }
 for(const j of [0,links.find(x=>x[2])?.[1]])if(j>=0){
  const [x,y]=points[j];g.globalCompositeOperation='screen';brush(x,y,56,'#ffd577aa');g.globalCompositeOperation='source-over';
 }
}


// Two readings of the same admitted actions. Never draw text from a raw model
// response, worldDigest, plans, task history, or the last report.
export function advancePages(book){
  const rounds=new Map(),threads=new Map();
  for(const ch of book?.chapters||[])for(const item of ch.items){
    if(!Number.isSafeInteger(item.round)||item.round<0)continue;
    const {floor,round,thread}=item;
    const key=floor+'.'+round;
    if(!rounds.has(key))rounds.set(key,{key,floor,round,items:[]});
    if(!threads.has(thread))threads.set(thread,[]);
    rounds.get(key).items.push(item);threads.get(thread).push(item);
  }
  const order=(a,b)=>a.floor-b.floor||a.round-b.round;
  for(const rows of threads.values())rows.sort(order);
  return {rounds:[...rounds.values()].sort(order),threads};
}

export function bindAdvanceBook(root,read){
  const cover=root.find('#we-advance-open'),leaf=root.find('#we-advance-leaves');
  let opened=false,place=null,thread=null,section=0,actions=[],partition=null;
  const label=r=>'第 '+r.floor+' 楼'+(r.round>1?' · 本楼第 '+r.round+' 次推进':r.round?' · 后台推进':' · 旧档合读');
  const reset=()=>{place=thread=partition=null;section=0;actions=[]};
  function clear(){
    opened=false;reset();leaf.html('').prop('hidden',true);
    cover.attr('aria-expanded','false').text('翻开推进故事');
  }
  const signature=p=>JSON.stringify(p.items.map(x=>x.token));
  function draw(action){
    if(!opened)return;
    try{
      const book=read(),{rounds,threads}=advancePages(book);
      if(partition&&book.partition!==partition){clear();return}
      partition=book.partition;actions=[];
      const button=(act,text,cls='')=>'<button type="button" class="'+cls+'" data-advance-page="'+(actions.push(act)-1)+'">'+text+'</button>';
      if(!rounds.length){
        reset();
        leaf.html('<div class="ap-blank">'+(book.blocked?'当前存档或选稿暂时无法核对。':'还没有可读的后台行动。正文建图、未完成的计划和跳过的检查都不会写进这里。')+'</div>');
        return;
      }
      let changed=false;
      if(action?.round){place=action.round;thread=null}
      if(action?.thread){thread=action.thread;section=action.section}
      if(action?.back)thread=null;
      let i=place?rounds.findIndex(x=>x.key===place):rounds.length-1;
      if(i<0){i=rounds.length-1;thread=null;changed=true}
      const current=rounds[i];place=current.key;
      if(action?.reveal){
        if(!changed&&action.reveal===signature(current)&&action.key===place){
          book.shelf.reveal(tokens(current));return draw();
        }
        changed=true;
      }
      const known=visible(current);
      if(thread&&!known.some(x=>x.thread===thread)){thread=null;changed=true}
      const line=(r,link=true)=>{
        const related=threads.get(r.thread)||[];
        const follow=link&&related.some(x=>x.floor!==r.floor||x.round!==r.round);
        const before=link&&related[related.indexOf(r)-1];
        const recall=before?.visible&&before.subject&&before.subject===r.subject&&before.floor!==r.floor
          ?'<small class="ap-previous">上回　'+esc(clip(before.text,55))+'</small>':'';
        return '<div class="ap-entry">'+recall+'<p>'+esc(r.text)+'</p>'+
          (follow?button({thread:r.thread,section:r.token},'沿这件事读下去　›','ap-follow'):'')+'</div>';
      };
      let body='';
      const message=changed?'刚才的记录有变化，请重新核对。':!book.shelf.local?'本页暂时只能在当前页面保留已读。':'';
      if(thread){
        const chain=threads.get(thread),anchor=chain.find(r=>r.token===section);
        body='<h4>这件事的前后</h4><div class="ap-chain">';
        // Unknown parts can be opened only in their own round.
        const taken=new Set();
        for(const r of chain){
          const id=r.floor+'.'+r.round;
          if(!r.visible){
            if(!taken.has(id))body+=button({round:id},'另有一段尚未揭晓　›','ap-covered');
            taken.add(id);continue;
          }
          body+='<section'+(r===anchor?' class="ap-here"':'')+'>'+button({round:id},label(r)+'　›','ap-from')+line(r,false)+'</section>';
        }
        body+='</div>'+button({back:true},'‹　回到这一轮','ap-back');
      }else{
        const names=[...new Set(known.map(x=>x.subject).filter(Boolean))];
        const title=names.length>1?names.slice(0,3).map(n=>clip(n,6)).join(' · '):known.length?heading(current):'有一页故事等你翻开';
        body='<div class="ap-from">'+label(current)+'</div><h4>'+esc(title)+'</h4>';
        if(!current.round)body+='<small>早期记录只留了楼号。同楼的几次行动可能合在这一页。</small>';
        body+=known.map(r=>line(r)).join('');
        if(sealed(current))body+='<div class="ap-sealed">'+seal()+'<div><b>'+(known.length?'还有片段未揭晓':'主角尚未得知')+'</b><small>场外阅读，不会改变故事</small></div>'+
          button({key:place,reveal:signature(current)},known.length?'揭晓余下片段':'揭晓这一页','ap-reveal')+'</div>';
        body+='<nav>'+(i?button({round:rounds[i-1].key},'‹ 上一页'):'<span></span>')+
          (i===rounds.length-1?'<small>'+(i+1)+' / '+rounds.length+' · 最新</small>':button({round:rounds.at(-1).key},'回到最新'))+
          (i<rounds.length-1?button({round:rounds[i+1].key},'下一页 ›'):'<span></span>')+'</nav>';
      }
      leaf.html('<article class="ap-paper" aria-live="polite">'+(message?'<small role="status">'+message+'</small>':'')+body+'</article>');
    }catch{reset();leaf.text('这份记录暂时无法核对。请收起后再打开。')}
  }
  cover.on('click',()=>{
    if(opened){clear();return}
    opened=true;cover.attr('aria-expanded','true').html('推进故事<small>收起　⌃</small>');
    leaf.prop('hidden',false);draw();
  });
  leaf.on('click',event=>{
    const button=event.target?.closest?.('[data-advance-page]');
    if(!opened||!button||button.closest('#we-advance-leaves')!==leaf[0])return;
    const act=actions[Number(button.getAttribute('data-advance-page'))];
    if(act)draw(act);
  });
  return {clear,refresh:()=>draw()};
}
