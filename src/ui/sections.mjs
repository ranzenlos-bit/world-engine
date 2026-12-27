// One location per original control. Reparent the existing nodes, don't clone
// buttons, split form ownership, or trigger a change event to navigate.
export function dividePages(body,icon){
 const pane=id=>body.querySelector('.we-pane[data-tab="'+id+'"]');
 const get=id=>body.querySelector('#we-'+id);
 const make=(tag,c,text)=>{
   const el=document.createElement(tag);el.className=c;
   if(text)el.textContent=text;return el;
 };
 const graph=pane('graph'),home=pane('overview'),sim=pane('sim');
 if(!graph||!home||!sim||!home.append||!graph.children)return {reveal(){}};
 const care=make('section','we-pane');care.dataset.tab='care';
 graph.parentNode.appendChild(care);
 const contains=(root,node)=>{
   for(let n=node;n;n=n.parentNode)if(n===root)return true;
   return false;
 };
 const hero=get('hero'),actions=hero.querySelector('.we-hero-actions');
 const cover=make('div','jr-front');
 cover.append(hero);
 const journal=make('section','jr-journal');
 home.appendChild(journal);
 const pages=home.querySelector('.jr-pages');
 journal.append(cover,get('expect-panel'),get('reflections-box'),get('graph-hint'),pages);
 const extra=hero.querySelector('.we-hero-top');
 const pulse=get('overview-pulse-card');
 care.append(home.querySelector('.we-metrics'));
 const tools=make('div','jr-links jr-care-links');
 tools.append(actions.querySelector('.we-goto-canvas'),actions.querySelector('.we-goto-sim'));
 care.append(tools);
 const saving=Array.from(pulse.querySelectorAll('.we-note')).find(el=>el.textContent.includes('图谱随酒馆'));
 if(saving)care.append(saving);
 for(const card of [...graph.children])if(!card.classList.contains('we-atlas-browser'))care.append(card);
 // Preserve the same tab / original handlers for policy and the cadence editor.
 const simMain=get('sim').closest('.we-card');
 const now=make('section','we-card jr-progress');
 const plan=get('policy');
 const run=get('sim-run').parentNode;
 const safety=make('details','jr-minor');
 safety.append(make('summary','','清理推演记录'),get('sim-purge-protag'),get('sim-clear'));
 const mode=get('cadence-mode').parentNode;
 const children=Array.from(simMain.children);
 const note=children[children.indexOf(run)-1];
 const tier=make('button','jr-tier');
 tier.type='button';tier.dataset.ww='dest:we-sim';
 const status=make('span','jr-tier-text');tier.append(status);
 const jump=make('span','','调整档位');tier.append(jump);
 now.append(make('h4','','本档进度'),get('cadence'),get('revision'),mode,tier,note,run,get('sim-out'),safety);
 status.textContent=get('sim-depth').selectedOptions?.[0]?.textContent||'';
 get('sim-depth').addEventListener('change',()=>{status.textContent=get('sim-depth').selectedOptions?.[0]?.textContent||''});
 sim.append(plan);
 pulse.querySelector('.we-goto-sim')?.remove();
 sim.prepend(now,pulse);
 const captions={
  'sim':'推进设置','api-summary':'副 API 预算','wb-dict-refresh':'随身字典',
  'macro-card':'宏观事件','arcs-card':'进行中的暗线','bridge-refresh':'哈罗协作状态',
  'browser-tabs':'人物与剧情'
 };
 for(const [id,caption] of Object.entries(captions)){
  const h=get(id)?.closest('.we-card')?.querySelector('h4');
  if(h)h.textContent=caption;
 }
 const defs={
  care:[['自动建图','autograph'],['旧档','copy-details','backfill-details'],['单楼与纠正','graph-floor','fix-count'],['维护','clear']],
  api:[['预算','api-summary'],['连接','prov-url']],
  book:[['查阅','wb-dict-refresh'],['分析与框架','wa-panel'],['批量导入','book-legacy-details'],['补漏','fill-details']],
  know:[['视角设置','ooc-mode'],['拦截记录','report'],['试读','preview-out']],
  sim:[['本档进度','sim-run','overview-pulse-card'],['事件与暗线','macro-card','arcs-card'],['保护','policy'],['设置','sim','prompt-details']],
  bridge:[['协作','bridge-mode','bridge-refresh'],['导入与维护'],['配置撤销','quick-safe']],
  log:[['按轮与日志','diag-copy'],['运行状态','status','graph'],['兼容与更新','diagnose']]
 };
 const controllers=new Map();
 for(const [tab,groups] of Object.entries(defs)){
   const page=pane(tab);if(!page)continue;
   const all=[...page.children].filter(x=>x.classList.contains('we-card'));
   const index=all.map(card=>groups.findIndex(([, ...ids])=>ids.some(k=>contains(card,get(k)))));
   const fallback=tab==='bridge'?1:0;
   const effective=index.map(i=>i<0?fallback:i);
   const nav=make('div','jr-segments');
   nav.setAttribute('role','group');nav.setAttribute('aria-label','页面分区');
   const open=(idx,expand=false)=>{
     for(const [i,card] of all.entries()){
       card.classList.toggle('jr-off',effective[i]!==idx);
       if(expand&&idx===effective[i]&&card.tagName==='DETAILS')card.open=true;
     }
     for(const b of nav.children)b.setAttribute('aria-pressed',String(Number(b.dataset.shelf)===idx));
     page.dataset.segment=String(idx);
     for(const n of page.querySelectorAll(':scope > .we-banner-hint')){
       n.classList.toggle('jr-off',tab==='book'&&idx!==3||tab==='sim'&&(idx===1||idx===2));
     }
   };
   groups.forEach(([title],i)=>{
     if(!effective.includes(i))return;
     const control=make('button','',title);control.type='button';control.dataset.shelf=String(i);
     control.addEventListener('click',()=>{open(i,true);body.scrollTop=0});nav.append(control);
   });
   if(nav.children.length<2)continue;
   page.prepend(nav);open(0);
   controllers.set(tab,el=>{const i=all.findIndex(card=>contains(card,el));if(i>=0)open(effective[i])});
 }
 const settingsShortcut=make('button','jr-open-care','图谱管理');
 settingsShortcut.type='button';settingsShortcut.dataset.ww='tab:care';
 graph.querySelector('.we-browser-bar')?.append(settingsShortcut);
 const tabs=get('browser-tabs');
 if(tabs)for(const [key,label] of Object.entries({actors:'人物',places:'地点',facts:'事件'})){
   const el=tabs.querySelector('[data-sub="'+key+'"]');if(el)el.textContent=label;
 }
 return {journal,extra,reveal(el){
   const tab=el?.closest('.we-pane')?.dataset.tab;
   if(tab)controllers.get(tab)?.(el);
 }};
}
