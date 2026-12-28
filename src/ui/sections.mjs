// One location per original control. Reparent the existing nodes, don't clone
// buttons, split form ownership, or trigger a change event to navigate.
// Plain-language orientation follows the currently selected shelf.
const guidance={
  care:['正文后没有多出人物或事件？检查自动建图，再去按轮诊断看这一轮的记录。','先核对聊天和副本，再补缺失的楼层。补图需要单独预览和确认。','正文重写后，请先核对当前选稿。恢复旧记录可能影响后续剧情。','清理前先保留副本。日常查看人物和事件，直接去人物簿。'],
  api:['先设每天能用多少次，再选推演档位。次数不能直接换算成金额。','核对生效槽位。测试连接和实际推演可能使用不同的配置。'],
  book:['查资料用随身字典。想让后台参考世界规则，去「分析与框架」。','先在本地读取和挑选条目。AI 分析可能收费，确认采用后再决定是否供推进参考。','把已有的角色资料带进本档。先预览名单，避免导入同一人物。','缺少原卡里的人物时再用。先选书和估算，确认后才调用副 API。'],
  know:['角色知道了不该知道的事？先检查在场视角和场外模式。','看上一轮哪些内容被遮住。想核对具体人物，请选「试读」。','选一个角色，检查他能读到哪些记忆。试读不发送正文。'],
  sim:['先看最近一次推进及等待原因。手动推进可能消耗副 API。','查看世界局势和未完线索，可能提前看到幕后发展。','为本档保留重要的人物、关系和原卡规则。','选自动推进的节奏与花费。想让正文自然提及近况，检查场景回响。'],
  bridge:['先核对将改变的范围，再决定是否应用。撤销入口也在这里。','确认谁负责记忆和遮蔽。无需为了查状态先卸载其他插件。','导入或维护前，请确认目标存档并保留副本。'],
  log:['选一次操作查看各环节结果。复制或导出前先看脱敏预览。','检查连接状态和最近建图信息，先确认有问题的是哪一轮。','核对插件版本、兼容状态和更新说明。']
};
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
 // Navigation only. Reading again discards an unsaved draft. Leave that choice to the player.
 const library=make('div','folio-book');
 const mark=make('span','folio-bookmark');mark.innerHTML=icon('guide');
 const caption=make('div','folio-book-copy');
 caption.append(make('strong','','世界书'),make('small','','本地读取免费。建立推进框架或补齐人物时，AI 分析可能收费。'));
 const browse=make('button','folio-read','读取与分析');
 const fill=make('button','folio-fill','人物补漏');
 browse.type=fill.type='button';browse.dataset.ww='book:read';fill.dataset.ww='book:fill';
 browse.setAttribute('aria-label','世界书初次扫描与推进框架');
 fill.setAttribute('aria-label','世界书人物补漏估算');
 library.append(mark,caption,browse,fill);
 journal.append(cover,get('expect-panel'),get('reflections-box'),get('graph-hint'),library,pages);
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
  bridge:[['安全推荐','quick-safe'],['记忆协作','bridge-mode','bridge-refresh'],['导入与维护']],
  log:[['按轮与日志','diag-copy'],['运行状态','status','graph'],['兼容与更新','diagnose']]
 };
 const controllers=new Map();
 for(const [tab,groups] of Object.entries(defs)){
   const page=pane(tab);if(!page)continue;
   const all=[...page.children].filter(x=>x.classList.contains('we-card'));
   const index=all.map(card=>groups.findIndex(([, ...ids])=>ids.some(k=>contains(card,get(k)))));
   const fallback=tab==='bridge'?2:0;
   const effective=index.map(i=>i<0?fallback:i);
   const nav=make('div','jr-segments');
   // Keep the original selector and its change handler. Only an explicit book
   // selection changes the source of an import or cancels an active fill.
   const source=tab==='book'?get('book')?.closest('.we-field'):null;
   if(source){
     source.classList.add('folio-source');
     source.append(make('small','','导入与补漏共用所选世界书。换书会停止正在进行的补漏。'));
   }
   nav.setAttribute('role','group');nav.setAttribute('aria-label','页面分区');
   const help=make('p','way-context');
   const open=(idx,expand=false)=>{
     help.textContent=guidance[tab]?.[idx]||'';
     help.hidden=!help.textContent;
     for(const [i,card] of all.entries()){
       card.classList.toggle('jr-off',effective[i]!==idx);
       if(expand&&idx===effective[i]&&card.tagName==='DETAILS')card.open=true;
     }
     for(const b of nav.children)b.setAttribute('aria-pressed',String(Number(b.dataset.shelf)===idx));
     page.dataset.segment=String(idx);
     if(source)source.hidden=idx!==2&&idx!==3;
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
   if(source){
     source.remove();
     page.prepend(nav,help,source);
   }else page.prepend(nav,help);
   open(0,tab==='bridge');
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
