import {observeSky,constellation,sourcePath,witnessLabel} from './chronicle.mjs';
import {nameMark} from './star_chart.mjs';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const short=(s,n)=>{const chars=Array.from(s);return chars.length>n?chars.slice(0,n).join('')+'…':s};
const repeat=(count,fn)=>Array.from({length:count},(_,i)=>fn(i)).join('');
const shade=['#ffdf92','#88e5df','#ffb996'];
const icon='<svg viewBox="-25 -25 50 50" aria-hidden="true" fill="none" stroke="currentColor"><circle r="18" stroke-dasharray="1 3"/><circle r="15.5" fill="#12263a"/><path d="M0-23 6-10 21-6 11 4 14 18 0 12-14 18-11 4-21-6-6-10Z"/><path fill="currentColor" d="M0-14 Q1-2 12 0Q1 2 0 14Q-1 2-12 0Q-1-2 0-14Z"/></svg>';
const floorName=n=>Number.isSafeInteger(n)?'第 '+n+' 楼':'未标楼层';
const btn=(action,label,extra='')=>`<button type="button" data-ob="${action}" ${extra}>${label}</button>`;
const arc=(name,id)=>`<button type="button" data-ob-person="${escape(id)}">${escape(name)}</button>`;

// A bounded menu over the complete result set. Text search runs before slicing.
function catalogue(m,o){
 const pages=Math.ceil(m.ordered.length/32),part=Math.min(o.part||0,Math.max(0,pages-1));
 const list=m.ordered.slice(part*32,(part+1)*32);
 const label=e=>m.actor||o.missing?'事件记录':e.veiled?'未展开记录':e.secret?'秘密记录':short(e.content,35);
 return `<select data-ob-list="story" aria-label="查阅事件"><option value="">全部记录 · ${m.ordered.length} 件</option>${list.map(e=>`<option value="${escape(e.id)}">${floorName(e.floor)}　${escape(label(e))}</option>`).join('')}</select>${pages>1?`<span>${btn('earlier','‹',part?'':'disabled')} ${part+1}/${pages} ${btn('later','›',part+1<pages?'':'disabled')}</span>`:''}`;
}
// Curve around other people and the line of type below their portraits.
// Both the arrow and moving glint are sampled from this same path.
function thread(a,b,nodes){
 const dx=b.x-a.x,dy=b.y-a.y,span=Math.hypot(dx,dy);
 let best=Infinity,result;
 for(const lift of [0,6,-6,13,-13,22,-22]){
   const cx=(a.x+b.x)/2-dy*lift/span,cy=(a.y+b.y)/2+dx*lift/span;
   let score=Math.abs(lift)*.9;
   for(let k=1;k<12;k++){
     const t=k/12,s=1-t,x=s*s*a.x+2*s*t*cx+t*t*b.x,y=s*s*a.y+2*s*t*cy+t*t*b.y;
     if(x<2||x>98||y<2||y>99)score+=200;
     for(const node of nodes){
       if(node!==a&&node!==b&&(x-node.x)**2+(y-node.y)**2<60)score+=35;
       if(Math.abs(x-node.x)<8&&Math.abs(y-node.y-8)<3.6)score+=14;
     }
   }
   if(score<best){
     best=score;
     result={path:`M${a.x} ${a.y} Q${cx} ${cy} ${b.x} ${b.y}`,
       arrow:`translate(${(a.x+2*cx+b.x)/4} ${(a.y+2*cy+b.y)/4}) rotate(${Math.atan2(dy,dx)*180/Math.PI})`};
   }
   if(!score)break;
 }
 return result;
}
function draw(m,plot,avatar,previous,play){
 const trace=m.set.map((event,group)=>{
   const sources=new Map(plot.edges.filter(e=>e.group===group&&e.bright).map(e=>[e.to,e.from]));
   const depth=new Map();
   for(const to of sources.keys()){
     let from=sources.get(to),step=0;
     while(sources.has(from)&&step<sources.size){step++;from=sources.get(from)}
     depth.set(to,step);
   }
   return depth;
 });
 const last=Math.max(0,...trace.flatMap(d=>[...d.values()]));
 const gap=Math.min(360,2300/(last+1));
 const lines=plot.edges.map(({from:a,to:b,group,kind,bright})=>{
   const {path,arrow}=thread(a,b,plot.nodes);
   const order=trace[group].get(b)??0;
   const flow=bright&&play?`<path class="ob-flow" d="${path}" stroke="#fffada" pathLength="100" stroke-linecap="round" stroke-width=".92" style="--delay:${Math.round(gap*order)+(previous?390:0)}ms;--trip:${Math.round(gap+155)}ms"/>`:'';
   return `<g stroke="${shade[group]}" opacity="${bright?1:.16}" data-ob-kind="${kind}"><path d="${path}" vector-effect="non-scaling-stroke" stroke-width="1.65" stroke-linecap="round" stroke-dasharray="${kind==='relay'?'6 5':kind==='version'?'1 5':'none'}"/><path transform="${arrow}" d="M-1.1-0.8 1 0-1.1.8-.5 0Z" stroke="none" fill="${shade[group]}"/>${flow}</g>`;
 }).join('');
 const nodes=plot.nodes.map(n=>{
   const fact=n.type==='event',event=m.set[n.group],actor=m.roster.get(n.id);
   const selected=fact?m.focus===n.id&&!m.actor:m.actor===n.id;
   const full=fact?event.content:actor.name;
   const name=fact?(event.veiled?'记录':event.secret?'秘密':event.falsehood?'传闻':short(full.split(/[，。！？、：；]/,1)[0].trim()||full,4)):short(full,4);
   const active=m.set.find(e=>e.id===m.focus);
   const dim=active&&(fact?active.id!==n.id:!active.views.has(n.id));
   const url=fact?'':avatar(n.id);
   const portrait=`<span class="ob-initial">${escape(nameMark(full))}${url?`<img decoding="async" referrerpolicy="no-referrer" alt="" src="${escape(url)}">`:''}</span>`;
   const was=previous?.get(n.uid);
   const origin=was?`;--old-x:${was.x}%;--old-y:${was.y}%`:'';
   return `<button type="button" class="ob-star ${fact?'ob-event':''} ${dim?'ob-soft':''} ${was?'ob-shift':''}" style="left:${n.x}%;top:${n.y}%;--tint:${shade[n.group]}${origin}" aria-pressed="${selected}" aria-label="${fact?'事件　'+floorName(event.floor):'人物'}　${escape(fact?name:full)}" data-ob-${fact?'fact':'person'}="${escape(n.id)}">${fact?icon:portrait}<span class="ob-label">${escape(name)}</span></button>`;
 }).join('');
 return `<div class="ob-field ${previous?'ob-moving':''}"><svg class="ob-links" viewBox="0 0 100 100" fill="none" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>${nodes}</div>`;
}
function timeline(m){
 const current=m.floor===null,s=m.dates;
 const i=current?s.length:s.findIndex(x=>x>=m.floor);
 if(!s.length&&current)return '<div class="ob-clock">未标楼层的记录仅在当前显示</div>';
 return `<div class="ob-clock">${btn('before','‹',`aria-label="上一个记录楼" ${i===0?'disabled':''}`)}<label>${current?'当前':'截至 '+m.floor+' 楼'}<input type="range" data-ob-time min="0" max="${s.length}" step="1" value="${i<0?s.length:i}" aria-label="按记录楼层回看" aria-valuetext="${current?'当前':floorName(m.floor)}"></label>${btn('after','›',`aria-label="下一个记录楼" ${current?'disabled':''}`)}${btn('now','回到当前',current?'disabled':'')}</div>`;
}
// Only the player-facing event sheet compares different people. On a
// person's page show the dated version they received, never the hidden event.
function timing(m,e,person,read){
 if(!e||!read)return '';
 const current=person?e.views.get(person.id):null;
 if(person&&!current)return '';
 const displayed=person?[[person.id,current]]:[...e.views].sort((a,b)=>
   (a[1].grant.knownAtFloor??Infinity)-(b[1].grant.knownAtFloor??Infinity)).slice(0,4);
 const data=read(e.id,m.floor,new Map(displayed));
 const line=(title,t)=>'<div class="ob-date"><strong>'+escape(title)+'</strong><time>'+escape(t)+'</time></div>';
 const title=v=>v.delivery?'收到消息':v.kind==='INFERRED'?'推断记录':v.kind==='RUMOR_FALSE'?'听到传闻':
   v.kind==='HEARSAY'?'听到这一版':'获知记录';
 let result='';
 if(person){
   const receipt=data?.reads.get(person.id);
   if(!receipt)return '';
   if(receipt.prior)result+=line('较早记录 · '+title(receipt.prior),receipt.prior.date.label);
   result+=line('当前版本 · '+title(receipt.current),receipt.current.date.label);
 }else{
   if(data?.happened)result+=line('事件发生日',data.happened.label);
   else if(data?.settled)result+=line('后台记录日',data.settled.label);
   else result+='<small>发生日期待核对，楼号仅表示记录位置。</small>';
   for(const [id,version] of displayed){
     const receipt=data?.reads.get(id)?.current;
     if(!receipt)continue;
     const gap=receipt.days==null?'':receipt.days===0?'同日':'相隔 '+receipt.days+' 天';
     result+='<button type="button" class="ob-receipt" data-ob-person="'+escape(id)+'"><span>'+
       escape(m.roster.get(id)?.name)+' · '+escape(witnessLabel(version))+'</span><small>'+
       escape(receipt.date.label)+(gap?'<span class="ob-gap">'+escape(gap)+'</span>':'')+'</small></button>';
   }
   if(e.views.size>displayed.length)result+='<small>其余人物可在下方逐个查看。</small>';
 }
 return '<div class="ob-dates">'+result+'</div>';
}

function sheet(m,o,read){
 const e=m.set.find(r=>r.id===m.focus),person=m.roster.get(m.actor);
 const home=btn('home','看全图');
 const options=`<details class="ob-limits"><summary>回看范围</summary>仅重读当前图谱留下的记录。楼号是记录或回填的位置，未必是事情发生的时间。姓名沿用当前档，过去的能力不作猜测。缺少楼号的内容只在当前显示。未连线不代表不知情。</details>`;
 if(o.missing)return `<div class="ob-row"><h3>暂无对应记录</h3>${home}</div><p>在这个位置还无法核对所选人物或事件。</p>${options}`;
 if(!m.ordered.length)return `<h3>${m.floor!==null?'这时还没有匹配记录':'暂无匹配事件'}</h3><p>${m.floor!==null?'可向后查看或回到当前。':'可以调整搜索词，或到人物关系查看角色。'}</p>${options}`;
 if(!e&&!person){
   return `<div class="ob-row"><h3>${m.floor===null?'近期见闻':'截至 '+m.floor+' 楼'}</h3><small>${m.ordered.length} 件记录</small></div>${m.set.map((r,i)=>`<button type="button" class="ob-story" data-ob-fact="${escape(r.id)}"><span class="ob-code">${floorName(r.floor)}　${r.secret?'秘密':r.falsehood?'传闻':r.views.size+' 人有记录'}</span><span>${escape(r.veiled?'查看原始记录（可能剧透）':r.secret?'查看这条秘密的传播':short(r.content,46))}</span></button>`).join('')}${options}`;
 }
 if(person){
   const view=e?.views.get(person.id),path=sourcePath(e,person.id);
   const from=path.length>1?`<div class="ob-from">可追溯来源　${path.map(id=>arc(m.roster.get(id).name,id)).join(' → ')}</div>`:'';
   const list=m.ordered.filter(r=>r.id!==e?.id&&r.views.has(person.id));
   const other=list.length?`<details><summary>此人还知道 · ${list.length} 件</summary>${list.slice(0,12).map(f=>`<button type="button" class="ob-story" data-ob-related="${escape(f.id)}">${escape(short(f.views.get(person.id).content,50))}</button>`).join('')}${list.length>12?'列出最近 12 件，可按人物搜索更多记录。':''}</details>`:'';
   return `<div class="ob-row"><h3>${escape(person.name)} · ${witnessLabel(view)}</h3>${home}</div>
   <p>${escape(view?.content||'这件事还没有可核实的知情记录。')}</p>
   ${view?`<small>获知记录　${floorName(view.grant.knownAtFloor)}</small>`:''}${timing(m,e,person,read)}${from}${other}
   <div class="ob-ops">${e?btn('event','回到事件'):''}${m.floor===null?`<button type="button" data-focus-actor="${escape(person.id)}">人物关系</button>`:''}</div>${options}`;
 }
 const ids=[...m.roster.keys()],seen=new Map();
 for(const id of ids){const name=m.roster.get(id).name;seen.set(name,(seen.get(name)||0)+1)}
 const people=ids.map(id=>{
   const name=m.roster.get(id).name;
   return `<option value="${escape(id)}">${escape(name)}${seen.get(name)>1?' · '+escape(id):''}　${witnessLabel(e.views.get(id))}</option>`;
 }).join('');
 return `<div class="ob-row"><h3>${e.secret?'秘密记录':e.falsehood?'传闻记录':'事件记录'}</h3>${home}</div><small>${floorName(e.floor)}　·　${e.views.size} 人有记录</small>
 <p>${escape(e.content)}</p>${timing(m,e,null,read)}<select data-ob-list="people" aria-label="查看人物获知的版本"><option value="">选人核对他听到的版本</option>${people}</select>
 <div class="ob-ops">${btn('detail',m.detail?'还原星座':'展开这件事')}${m.floor===null?btn('trace','知情星轨'):''}</div>${options}`;
}

const dial='<svg class="ob-dial" viewBox="-106 -106 212 212" fill="none" stroke="currentColor" aria-hidden="true">'+
 '<circle r="98"/><circle r="94" opacity=".4"/><circle r="72"/><circle r="51" stroke-dasharray="1 4"/>'+
 repeat(72,i=>'<path transform="rotate('+i*5+')" d="M0 -94V-'+(i%6?88:77)+'" opacity="'+(i%6?.55:1)+'"/>')+
 repeat(8,i=>'<path transform="rotate('+i*45+')" d="M0 -85 9 -19 0 -6 -9 -19Z" fill="'+(i%2?'#526972':'#ba9358')+'" opacity=".62"/>')+
 '<ellipse rx="102" ry="33" transform="rotate(-31)" stroke="#84c7c6"/><circle cx="79" cy="-20" r="5" fill="#e9c57a"/><circle r="32" fill="#12283a"/><path fill="#ffdc98" d="M0-26 5-5 26 0 5 5 0 26-5 5-26 0-5-5Z"/></svg>';
const openLine=label=>btn('timeline','<span>✧　'+label+'</span><small>事件与获知　›</small>','class="ob-open-line"');
function lineEntry(r,i){
 const archive=r.archive==='baibai_digest'?'柏宝书摘录':r.archive==='summary'?'摘要回填':
   r.archive==='batch'?'批量回填':r.archive?'剧情补记':'';
 const title=r.unverified?'记录待核对':r.actor?(r.delivery?'收到消息':witnessLabel(r)):
   archive?r.kind==='RUMOR_FALSE'?archive+' · 传闻':archive:
   r.origin==='sim'?'后台记录':r.kind==='RUMOR_FALSE'?'传闻记录':r.date?'事件发生':'事件记录';
 const date=r.date||(r.calendarLabel?(r.actor?'获知日未核实':'事发日未核实'):archive?(r.actor?'获知日期未定':'事发日期未定'):(r.actor?'获知日期待核对':'日期待核对'));
 const position=r.start!=null?'第 '+r.start+' 至 '+r.floor+' 楼':
   archive&&r.archive!=='floor'?'记于 '+floorName(r.floor):floorName(r.floor);
 const sub=r.unverified?'这条记录的来源或日期无法核实。':r.text?short(r.text,64):'秘密记录 · 点开核对';
 const who=r.name?escape(short(r.name,18))+' · ':'';
 return '<li class="'+(r.actor?'ob-heard':'ob-occurred')+'">'+btn('read-step',
   '<span class="ob-step-meta">'+escape(date)+'<span>'+escape(position)+'</span></span>'+
   (r.calendarLabel?'<small class="ob-custom-date">楼内日期 · '+escape(r.calendarLabel)+'</small>':'')+
   '<strong>'+who+title+'</strong><span class="ob-step-text">'+escape(sub)+'</span>'+
   (r.actor&&archive?'<small>'+archive+'</small>':'')+
   (r.world&&r.world!=='当前世界'?'<small>'+escape(short(r.world,24))+'</small>':''),
   'data-pos="'+i+'"'+(r.unverified?' disabled':''))+'</li>';
}
function lineClock(h){
 if(!h)return '';
 const count=h.pending.length;
 const issue=h.issue||h.conflict?'<div class="ob-issue">'+
   (h.issue&&h.issueFloor!=null?floorName(h.issueFloor)+' · ':'')+'时间有出入，只列能确认的部分。</div>':'';
 const pending=count?'<details class="ob-waits"><summary>等待时间条件 · '+count+' 项</summary>'+
   h.pending.map(p=>'<div><b>'+escape(short(p.name||'未署名',18))+'</b> · '+floorName(p.floor)+'<br>'+escape(p.reasons.join('，'))+'</div>').join('')+
   '<small>这里只列能公开的时间条件。到时还要看本人知情、行动条件与剧情进展。</small></details>':'';
 return '<div class="ob-total">'+(h.world&&h.world!=='当前世界'?escape(short(h.world,16))+' · ':'')+'已确认经过　<b>'+escape(h.elapsed??'暂无计时依据')+'</b></div>'+issue+pending;
}
function ledger(m,o,query,read){
 const l=o.ledger,person=l.person||null;
 const selected=m.roster.get(person);
 const data=read?.(null,m.floor,null,{ids:new Set(m.ordered.map(e=>e.id)),people:m.roster,
    person,event:l.event,query,page:l.page,past:m.floor!==null,known:m.known});
 const h=data?.summary,total=data?.total||0,pages=data?.pages||0;
 l.page=data?.page||0;
 o.steps=(data?.items||[]).map(({id,floor,actor,unverified})=>unverified?null:{id,floor,actor});
 const heading=person?(selected?.name||'未见记录')+' · 个人记忆':
    m.floor!==null?'回看到第 '+m.floor+' 楼':data?.calendar?.heading||(!data?.calendar?.pending&&h?.label)||'剧情日期待核对';
 const note=person?'只列此人当时获得的版本。':m.floor!==null?'只看这一楼及之前的记录。':
    data?.empty?'修改时间只影响这里的显示，不会改聊天原文或角色卡。':data?.calendar?.heading?'事情发生时，人物可能还没听说。两处日期可以不同。':!h?.label?'暂时没找到故事里的日期。可以查看以前的记录。':'按记录楼排列，最新在前。';
 const travel=data?.travel?.length?'<details class="ob-waits"'+(person?'':' open')+'><summary>'+
    (person?'跨时间保留的个人经历':'时间线变化')+'</summary>'+data.travel.slice(-12).map(t=>'<div>'+escape(t)+'</div>').join('')+
    '<small>按剧情先后记录。个人经历不代表本线已经发生。</small></details>':'';
 const lead='<div class="ob-line-lead">'+dial+'<div class="ob-line-top"><b>剧情时间轴</b>'+btn('atlas','返回星图　›')+'</div>'+
    '<div class="ob-line-date">'+escape(heading)+'</div>'+lineClock(h)+travel+
    (data?.calendar?'<div class="ob-calendar" data-cal-host></div>':'')+
    '<div class="ob-line-help">'+note+(total?'点记录回看当时的星图。':'')+'</div></div>';
 if(data?.empty&&data.calendar){
   const rows=data.calendar.latest||[];
   const previous=rows.map(v=>'<li><span class="ob-step-meta">'+floorName(v.floor)+'</span>'+
     '<strong>'+escape(v.label)+'</strong><span class="ob-step-text">'+escape(v.hint)+'</span></li>').join('');
   const sheet='<div class="ob-paper"><div class="ob-line-count">最近的时间记录</div>'+
     (previous?'<ol class="ob-steps ob-scene-days">'+previous+'</ol>':'')+
     '<div class="ob-no-step">暂时没有人物和事件记录。'+(rows.length?'':'可点「查以前的时间」查找更早的时间记录。')+'</div></div>';
   return {html:'<section class="we-observe ob-reader" aria-label="剧情时间轴"><div class="ob-line-side">'+lead+'</div>'+sheet+'</section>',
     calendar:data.calendar,filters:'<span>可在时间轴按楼查以前的时间。</span>',count:0};
 }
 const missing=person&&!selected?'<option selected disabled>此时还没有这个人</option>':'';
 const choose='<select aria-label="时间轴视角" data-ob-list="line-person"><option value="">全部事件与获知</option>'+missing+
    [...m.roster].map(([id,a])=>'<option value="'+escape(id)+'"'+(id===person?' selected':'')+'>'+escape(a.name)+'</option>').join('')+'</select>';
 const filters='<div class="ob-line-views">'+choose+(l.event?btn('all-steps','取消单件筛选'):'')+'</div>';
 const pager=pages>1?'<div class="ob-pager">'+btn('newer','‹ 较新',l.page?'':'disabled')+'<span>'+(l.page+1)+' / '+pages+'</span>'+btn('older','较早 ›',l.page+1<pages?'':'disabled')+'</div>':'';
 const body=total?'<ol class="ob-steps">'+data.items.map(lineEntry).join('')+'</ol>':
   '<div class="ob-no-step">'+(!data?'当前无法读取时间记录。':data.empty?'暂时没有人物和事件记录。上方可单独回看剧情日期。':person?'这个人还没有能核对的获知记录。':query?'没有找到相关记录。':'还没有可回看的记录。')+'</div>';
 const html='<section class="we-observe ob-reader" aria-label="剧情时间轴"><div class="ob-line-side">'+lead+timeline(m)+'</div>'+
    '<div class="ob-paper">'+filters+'<div class="ob-line-count" aria-live="polite">'+(l.event?'这件事 · ':'')+total+' 条记录　·　楼号是记录位置，补记日期以剧情为准</div>'+body+pager+'</div></section>';
 return {html,calendar:data?.calendar,filters:'<span>使用上方搜索框查找时间轴记录。</span>',count:total};
}

export function observatory(state,vs,query,knowledgeView,avatar,keepHorizon=false,read,viewer){
 const o=vs.obs??={};
 if(o.ledger){
   const visible=observeSky(state,{floor:o.floor,ledger:true},knowledgeView);
   o.dates=visible.dates;
   return ledger(visible,o,query,read);
 }
 const m=observeSky(state,{...o,viewer,query:o.resume?'':query},knowledgeView);
 o.missing=!!((o.focus&&!m.focus)||(o.actor&&!m.actor));
 const plot=constellation(m,o.seats);
 o.seats=plot.seats;o.dates=m.dates;
 // Hold only command IDs and layout, never historical text or grant objects.
 o.shown=m.set.map(e=>({id:e.id,people:new Set(e.views.keys())}));
 const previous=o.move?o.positions:null;
 const map=m.set.length?draw(m,plot,avatar,previous,o.play):'<div class="ob-void">暂无可绘制的星座</div>';
 o.positions=new Map(plot.nodes.map(({uid,x,y})=>[uid,{x,y}]));
 o.move=o.play=false;
 const replay=plot.edges.some(e=>e.bright)?btn('play','▷ 回放','class="ob-replay" aria-label="按传递顺序回放已核实的连线"'):'';
 const html=`<section class="we-observe ${m.detail?'ob-close':''}" aria-label="群星纪事">${read?openLine(o.resume?"返回时间轴":m.actor?"人物时间轴":m.focus?"这件事的时间轴":"剧情时间轴"):""}<div class="ob-map"><div class="ob-night">
   ${keepHorizon?'':horizon}<div class="ob-crown">✦　${m.detail?'事件近景':'群星纪事'}　✦</div>${replay}${map}
   <div class="ob-key">◇ 事件　 ━ 亲历　 ┄ 转述　 ┈ 不同版本</div>
 </div>${timeline(m)}</div><aside class="ob-sheet" aria-live="polite">${sheet(m,o,read)}</aside></section>`;
 return {html,filters:catalogue(m,o),count:m.ordered.length};
}
export function observeCommand(vs,el){
 const o=vs.obs;if(!o)return;
 const d=el.dataset,key=d.ob;
 o.move=key==='detail'||(o.detail&&key==='home');
 o.play=!!(key==='play'||key==='detail'||d.obPerson||d.obFact||d.obRelated||d.obList);
 if(key==='timeline'){
   if(o.resume){Object.assign(o,o.resume);o.resume=null}
   else o.ledger={person:o.actor||null,event:o.actor?null:o.focus,page:0};
   return;
 }
 if(key==='atlas'){o.ledger=o.steps=null;return}
 if(o.ledger){
   const l=o.ledger;
   if(key==='read-step'){
     const step=o.steps?.[Number(d.pos)];if(!step)return;
     o.resume={floor:o.floor??null,ledger:l,focus:o.focus,actor:o.actor,detail:o.detail,part:o.part};o.ledger=o.steps=null;
     o.focus=step.id;o.actor=step.actor||null;o.floor=step.floor;o.detail=true;o.part=0;
     return;
   }
   if(d.obList==='line-person'){l.person=el.value||null;l.event=null;l.page=0;return}
   if(key==='all-steps'){l.event=null;l.page=0;return}
   if(key==='older'||key==='newer'){l.page=Math.max(0,l.page+(key==='older'?1:-1));return}
   l.page=0;
 }
 o.resume=null;
 const position=o.dates.indexOf(o.floor);
 if(d.obTime!==undefined||key==='before'||key==='after'||key==='now'){
   const step=d.obTime!==undefined?Number(el.value):key==='now'?o.dates.length:
     key==='before'?(position<0?o.dates.length:position)-1:position+1;
   o.floor=o.dates[step]??null;o.part=0;
 }else if(key==='home'){o.focus=o.actor=null;if(o.detail)o.seats=o.overview;o.detail=false}
 else if(key==='event')o.actor=null;
 else if(key==='trace'){vs.mode='epistemic';vs.event=o.focus;vs.selectedId=null;vs.leaf=0;vs.wide=false;vs.onlySecret=false}
 else if(key==='detail'){
   if(!o.detail)o.overview=o.seats;
   o.detail=!o.detail;o.seats=o.detail?undefined:o.overview;
 }
 else if(key==='earlier'||key==='later')o.part=Math.max(0,(o.part||0)+(key==='later'?1:-1));
 else if(d.obRelated){o.focus=d.obRelated}
 else if(d.obFact||d.obList==='story'){
   o.focus=d.obFact||el.value||null;o.actor=null;o.detail=false;
   if(!d.obFact)vs.filtersOpen=false;
 }else if(d.obPerson||d.obList==='people'){
   o.actor=d.obPerson||el.value||null;
   const has=o.shown.filter(e=>e.people.has(o.actor));
   if(d.obPerson&&has.length&&!has.some(e=>e.id===o.focus))o.focus=has[0].id;
   else if(d.obPerson&&!has.length&&o.missing)o.focus=null;
 }
}

const star=(x,y,r,c)=>'<path transform="translate('+x+' '+y+') scale('+r+')" d="M0-1Q.05-.09.78 0Q.05.1 0 1Q-.05.1-.78 0Q-.05-.09 0-1" fill="'+c+'"/>';
function plate(w,h){
 
 let seed=38472;const random=()=>((seed=seed*16807%2147483647)/2147483647);
 const scale=Math.min(1,w/550),cx=w*.5,cy=h*.55,r=Math.min(h*.418,w*.54);
 const engrave=true?'<g fill="none" stroke="#e0bc73" stroke-width=".8" transform="translate('+cx+' '+cy+')"><g opacity=".35">'+[1,.978,.91,.75].map(s=>'<circle r="'+r*s+'" stroke-dasharray="'+(s===.75?'1 6':'none')+'"/>').join('')+repeat(180,i=>'<path transform="rotate('+2*i+')" d="M0 '+(-r*.973)+'v'+(i%15===0?15:i%5===0?10:4)+'"/>')+repeat(12,i=>'<g transform="rotate('+i*30+')"><path d="M0 '+(-r-7)+'l3 8 -3 9 -3-9Z" fill="#edc779"/><path d="M-14 '+(-r*.91)+'q14 3 14 14q0-11 14-14"/></g>')+'</g><g opacity=".24"><ellipse rx="'+(r*1.56)+'" ry="'+r*.55+'" transform="rotate(-22)"/><ellipse rx="'+(r*1.55)+'" ry="'+r*.52+'" transform="rotate(-22)" stroke-dasharray="1 4"/><ellipse rx="'+(r*1.2)+'" ry="'+r*.45+'" transform="rotate(33)"/><path d="M0 '+(-r)+'v'+2*r+'M-'+r+' 0H'+r+'" stroke-dasharray="3 6"/></g></g>':'';
 const coastline=(y,a,ink)=>'<path d="M0 '+h+' '+repeat(33,i=>'L'+(w*i/32).toFixed(2)+' '+(h-y-a*(random()*.68+.32*Math.sin(i*.57))).toFixed(2))+'V'+h+'Z" fill="'+ink+'"/>';
 const town=repeat(29,i=>{const x=i*6,y=-(random()*16+i*.06),height=24-y;return '<g transform="translate('+x+' '+y+')"><path d="M0 0 5-7 10 0V'+height+'H0Z" fill="#0d1c2b"/>'+repeat(4,j=>'<rect width="1.2" height="2.1" x="'+(2+4*(j%2))+'" y="'+(3+5*Math.floor(j/2))+'" fill="#f8c674" opacity="'+random()+'"/>')+'</g>'});
 const emb='<g stroke="#c4a568" fill="none" stroke-width="1"><path d="M8 74V8H95m-82 52V13h64M8 49q21-4 21-23Q47 22 48 8M8 34Q22 30 25 9M12 25Q22 22 19 13"/><path d="M14 14 30 18 23 23 18 30Z" fill="#b99057"/><path d="M34 17Q51 19 62 15Q46 23 40 30Q43 16 34 17Z" fill="#e7c481"/>'+star(35,34,7,'#ffda92')+'</g>';
 
 return '<defs><radialGradient id="we-ob-lamp"><stop stop-color="#ffebb4" stop-opacity=".68"/><stop offset="1" stop-color="#fbc576" stop-opacity="0"/></radialGradient><linearGradient id="we-ob-sea" x2="0" y2="1"><stop stop-color="#496477"/><stop offset=".38" stop-color="#19384e"/><stop offset="1" stop-color="#101e30"/></linearGradient></defs>'+
 repeat(Math.round(w*.85*1),i=>'<circle cx="'+random()*w+'" cy="'+random()*h*.87+'" r="'+(.2+random()*.88)+'" fill="#f6e7cb" opacity="'+(.16+random()*.69)+'"/>')+
 repeat(Math.round(w*.95*1),i=>{let x=random()*w,y=h*.65-x*.3+(random()+random()-1)*h*.32;return '<circle fill="#d7e6f5" cx="'+x+'" cy="'+y+'" r="'+random()*.96+'" opacity="'+random()*.52+'"/>'})+engrave+
 repeat(25,i=>{const x=random()*w,y=random()*h*.79,s=1.6+random()*3.7;return y<77&&Math.abs(x-cx)<92?'':star(x,y,s,i%3?'#fce0a0':'#a3dfec')})+
 '<g transform="translate('+w*.155+' '+h*.203+') scale('+(.7+.32*scale)+')"><circle r="47" fill="url(#we-ob-lamp)" opacity=".33"/><circle r="29" fill="none" stroke="#ebd498" stroke-dasharray="1 4" opacity=".55"/><path d="M6-18A19 19 0 1 0 18 9A17 17 0 0 1 6-18Z" fill="#ffe8ad"/>'+star(11,-6,5,'#ffe9bf')+'</g>'+
 coastline(36*scale,35*scale,'#414257')+coastline(31*scale,23*scale,'#202e43')+
 '<g transform="translate('+(w-171*scale)+' '+(h-33*scale)+') scale('+scale+')"><g fill="#18293b" stroke="#152435"><path d="M58 6V-27L63-36 68-27V-4H90V-47L95-52 98-84 101-52 107-47V-13L113-43 117-37V-22L126-35 137-29V-57L143-75 149-57V12Z"/><path d="M73-9V-40L80-58 87-40V8H73Z"/></g><path d="M97-43v12M142-49v6M79-35v8" stroke="#e8c282" stroke-width="1.6"/>'+town+'</g><rect y="'+(h-35*scale)+'" width="'+w+'" height="'+(36*scale)+'" fill="url(#we-ob-sea)"/>'+
 repeat(105,i=>'<path d="M'+(random()*w)+' '+(h-random()*34*scale)+'h'+(random()*18)+'" stroke="'+(i%4?'#abc2c9':'#f8bd65')+'" opacity="'+(.1+random()*.42)+'" stroke-width=".8"/>')+
 '<g transform="translate('+w*.105+' '+(h-39*scale)+') scale('+scale+')"><path d="M0-65 220-113 220-79Z" fill="#ffd893" opacity=".085"/><path d="M-130 50V-11L-68-4-42-19-29-10 1-9 20-3 35 13 62 19 71 34 120 48Z" fill="#09192a"/><path d="M-10-5-6-56H6L10 0Z" fill="#1a2837"/><path d="M2-56 6-56 10 0 5-3Z" fill="#d2a571"/><path d="M-11-57H11M-9-59V-71H9V-59" stroke="#112337" stroke-width="3"/><path d="M-12-71Q-4-73 0-84L11-71Z" fill="#1a2230"/><path d="M0-81V-92" stroke="#1a2230"/><rect x="-6" y="-69" width="12" height="9" fill="#ffe1a1"/><circle cy="-64" r="24" fill="url(#we-ob-lamp)"/><path d="M-1-41v6M-2-22v6" stroke="#ffcf7c" stroke-width="2"/></g>'+
 '<g transform="translate('+w*.58+' '+(h-18*scale)+') scale('+scale+')" fill="#102538"><path d="M-25-6Q-6-2 23-7L17-1Q-3 3-20-1Z"/><path d="M0-40V-3" stroke="#0f2639"/><path d="M-2-36Q-1-21-21-11L-2-9Z" fill="#ffdb9b"/><path d="M2-34 17-11 2-9Z" fill="#c49363"/></g>'+
 '<g transform="scale('+scale+')">'+emb+'</g><g transform="translate('+w+' 0) scale(-'+scale+' '+scale+')">'+emb+'</g>';
}

const horizon='<svg class="ob-horizon ob-large" viewBox="0 0 660 510" preserveAspectRatio="none" aria-hidden="true">'+plate(660,510)+'</svg>'
  +'<svg class="ob-horizon ob-small" viewBox="0 0 380 440" preserveAspectRatio="none" aria-hidden="true">'+plate(380,440).replaceAll('we-ob-lamp','we-ob-sm-lamp').replaceAll('we-ob-sea','we-ob-sm-sea')+'</svg>';
