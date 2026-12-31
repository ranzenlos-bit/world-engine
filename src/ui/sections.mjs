// One location per original control. Reparent the existing nodes, don't clone
// buttons, split form ownership, or trigger a change event to navigate.
// Plain-language orientation follows the currently selected shelf.
// Each stop names an existing control. Following a guide may expose a section
// or open a disclosure. It never activates its target or changes an input.
const paths={
 book:[
  ['新开一张卡，从哪里开始？','先看字典收录了谁。不用一次导入所有人。想让后台参考设定，可以选「推进框架」。',
   ['book/wa-panel','建世界框架'],['book/fill-details','检查遗漏人物']],
  ['让后台推进参考原卡设定','只查资料，做到第一步就够了。已有索引可直接去第 4 步。点步骤只会定位。',
   ['book/wa-read','读取资料','本地免费'],['book/wa-mode','AI 整理','可跳过 · 可能收费'],['book/wa-edit','保存索引','也能手写'],['book/wa-frame-preview','给推进用','另行确认']],
  ['确定要把人物写进图谱？','只想按需查人设，用字典就够了。批量导入不调用模型，但会改变本档图谱。先选书、看预览，再决定导入。',['book/wb-dict-refresh','回到人物字典']],
  ['人名没被字典认出来？','选书看免费估算。补漏会尝试调用副 API，只补字典，不直接写入图谱。',['api/api-summary','查看副 API 预算']]
 ],
 sim:[
  ['让场外角色继续行动','第一次用，先核对副 API 和额度。选好节奏后再开自动推进。只想试一轮，可以手动推进。',['api/prov-url','检查连接','副 API'],['api/api-summary','核对预算','次数和费用'],['sim/sim-depth','选推演档位','查看开销'],['sim/sim','设置自动推进','可选']],
  ['世界在变，哪些事还没结束？','宏观事件看世界局势，暗线记还没收尾的事。这里可能提前揭露情节。',['sim/macro-card','看宏观事件'],['sim/arcs-card','找未完暗线']],
  ['哪些事交给后台决定？','先看当前存档的原卡规则与保护范围。找不到某人为何入选时，再查本档依据。',['sim/l-protect','人物保护'],['sim/l-audit','查推进依据']],
  ['多久检查一次？','达到间隔时会检查依据与额度，不保证每次都发请求。改间隔或切换自动推进会重新计轮。',['sim/sim-every','间隔与上限'],['sim/scene-echo','正文怎样接上'],['api/api-summary','预算']],
  ['你不在场时，他们做了什么？','先读一轮，再追一件事。这里只读已留下的推进行动，免费，不会让角色知情。']
 ],
 care:[
  ['正文没有记下来？','先看最近建图，再查这次发送的记录。缺失的楼层可以单独预览。',['log/status','最近建图'],['log/diag-ops-box','按轮排查'],['care/backfill-details','补旧楼']],
  ['先留副本，再补漏掉的楼层','先核对角色、聊天和分支。补图预览免费，确认执行才会尝试调用副 API。',['care/copy-details','留副本'],['care/backfill-details','补记剧情']],
  ['是哪一稿出了问题？','先看对应楼层的建图依据，遇到改稿冲突再逐条确认。',['care/graph-floor','查选稿'],['care/fix-count','查看纠正']],
  ['动手前先确认当前存档','先保留副本。只想查人物或事件，无需清理图谱。',['care/copy-details','核对副本'],['graph/browser-search','去人物簿']]
 ],
 api:[
  ['今天还能用多少？','已发和预留分开看。次数和金额分别限制。使用配置档、单价不明时，金额上限可能阻止发送。',['api/prov-url','查看连接'],['api/cost-cap','金额上限']],
  ['分清正在编辑和正在使用的配置','切换编辑槽不代表已生效。测试连接可能收费，保存后请确认实际使用的槽位。',['api/slot','检查槽位'],['api/api-summary','查看生效状态']]
 ],
 know:[
  ['角色说出了不该知道的事？','先核对在场视角和场外模式。只检查时不会改写发送给模型的内容。',['know/ooc-mode','场外模式'],['know/report','最近拦截'],['know/preview-out','离线试读']],
  ['这一轮实际处理了什么？','先核对记录对应的轮次。要看正文是否收到建图规则，可以再查按轮诊断。',['log/diag-ops-box','按轮诊断'],['know/preview-out','试读角色视角']],
  ['换成这个人，他能读到什么？','选择角色，填入要核对的文字再试读。试读不发送正文。',['know/ooc-mode','查看当前设置']]
 ],
 bridge:[
  ['第一次用，哪些设置需要改？','先看会开启、关闭和保留的项目。要撤销本次更改，请在关闭或刷新前操作。',['bridge/bridge-mode','查看记忆协作']],
  ['谁负责建图，谁负责遮蔽？','先看插件的实际状态，再选协作方式。不需要先卸载记忆插件。',['bridge/bridge-mode','查看分工'],['know/report','检查拦截结果']],
  ['先确认资料要写到哪里','导入和同步可能改动已有数据，先核对本档和来源。',['care/copy-details','核对副本']]
 ],
 log:[
  ['从出现问题的那一轮查起','选择操作，看对应步骤。分享前先检查脱敏预览，确认没有想保密的内容。',['log/status','查看运行状态']],
  ['最近一次建图成功了吗？','先核对时间和楼层。上一轮的记录可能与本轮不同。',['log/diag-ops-box','逐轮查看'],['care/autograph','查建图开关']],
  ['当前装的是哪个版本？','检查加载的版本和入口。需要排查具体请求时，回到按轮记录。',['log/diag-ops-box','按轮排查']]
 ]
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
 caption.append(make('strong','','世界书'),make('small','','本地查阅免费，AI 分析和补漏可能收费。'));
 const browse=make('button','folio-read','读设定 · 建框架');
 const fill=make('button','folio-fill','人物补漏');
 browse.type=fill.type='button';browse.dataset.ww='book:read';fill.dataset.ww='book:fill';
 browse.setAttribute('aria-label','世界书初次扫描与推进框架');
 fill.setAttribute('aria-label','世界书人物补漏估算');
 library.append(mark,caption,browse,fill);
 const desk=make('div','leaf-desk');
 desk.append(library,pages);
 journal.append(cover,get('expect-panel'),get('reflections-box'),get('graph-hint'),desk);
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
 const storyBook=get('advance-book');
 if(storyBook)sim.append(storyBook);
 // Guide markers sit beside existing controls; no command is called to navigate.
 const markBefore=(node,key,label,copy,warn=false)=>{
   if(!node?.before)return;
   const line=make('div','road-mark'+(warn?' road-cost':''));
   if(key)line.dataset.point=key;
   if(label)line.append(make('strong','',label));
   line.append(make('span','',copy));node.before(line);
 };
 const row=id=>get(id)?.closest('.we-row,.we-setting-row,.we-field')||get(id);
 const title=(id,label)=>{const el=get(id)?.querySelector('summary');if(el)el.textContent=label};
 title('wa-panel','整理世界书与管理推进框架');
 title('fill-details','查看漏网人物估算和调用上限');
 title('book-legacy-details','检测名册与导入范围');
 markBefore(row('wa-read'),'wa-read','01　读本档资料','只列可核对的常驻条目。重新读取会清空没保存的草稿和选择。');
 markBefore(get('wa-mode')?.closest('label'),'wa-mode','02　让 AI 帮忙整理　·　可选','先选中条目，再核对外发内容和费用。只想手写，直接去下一步。');
 markBefore(get('wa-guide'),'wa-edit','03　核对并保存索引','保存后只供本档查找。替换索引会停用旧框架。');
 markBefore(get('wa-frame-state'),'wa-frame-preview','04　选哪些规则供后台参考','先看能用的公开摘要。确认后，下次推进才可能采用。角色不会因此知道这些内容。');
 markBefore(row('fill'),null,'点补漏会直接尝试调用副 API','先看估算，确认正在编辑的槽位和上限。停止后已发请求仍可能收费。',true);
 markBefore(row('book-preview'),null,'预览不写入','导入会改动本档图谱。先核对检测结果，不需要的角色不要批量导入。');
 markBefore(row('wb-prune-zombies'),null,'旧档清理','会改动本档记录。只查资料不需要清理。');
 // Give progression its own reading order before the independent story feed.
 const depth=row('sim-depth'),grid=get('sim-every')?.closest('.we-grid-2'),toggle=row('sim');
 if(toggle?.after&&depth&&grid){
   toggle.after(depth,get('sim-deep-opts'),grid);
   markBefore(depth,'sim-depth','推演档位','精简适合日常，标准兼顾人物和局势。深度按出场人数增加请求。显示的是主要步骤估算。');
   markBefore(grid,'sim-every','检查间隔与预算','只算有效正文。每日次数与副 API 页共用，填 0 会回到默认值。');
 }
 const jumpEcho=make('button','road-stop road-echo','正文如何得知');
 jumpEcho.type='button';jumpEcho.dataset.ww='next:we-scene-echo';jumpEcho.dataset.road='sim/scene-echo';
 jumpEcho.insertAdjacentHTML?.('beforeend',icon('chevron'));
 now.append(jumpEcho);
 markBefore(run,null,'手动推进会直接尝试调用副 API','自动关闭时仍可手动推进。停止不会退回已发请求的费用。',true);
 markBefore(row('macro-run'),null,'手动推演可能收费','自动检查按推进次数计算，可能合并、暂缓或单独发送。',true);
 const macro=get('macro-enabled')?.closest('label')?.querySelector('.we-setting-title');
 if(macro)macro.textContent='按推进次数检查宏观事件';
 markBefore(get('in-price')?.closest('.we-grid-2')||row('in-price'),'in-price','单价与限额','启用金额限额时，未核实价格可能阻止请求。');
 markBefore(row('api-limit'),'api-limit','每日次数','这里与推进设置共用同一上限，填 0 会回到默认值。');
 markBefore(row('cost-cap'),'cost-cap','每日金额','填 0 表示不设金额上限。需要控制金额时，先在直连配置中核实价格。');
 markBefore(row('apply'),'apply','从检查到实际遮蔽','实际改写只处理发给模型的副本，不改存档原文。');
 markBefore(row('tags'),'tags','标签与识别','只有需要配合正文格式时再改，先用试读核对效果。');
 markBefore(row('graph-floor'),'graph-floor','复核现有楼层','先看当前选稿和来源，再决定撤销、恢复或确认。');
 markBefore(row('bridge-mode'),'bridge-mode','记忆分工','先核对另一个插件确实在运行，再调整谁负责处理。');
 const tabHints={actors:'点名字看人物近况和知情记录。',places:'查找地点，回看相关人物和事件。',facts:'搜索一段剧情，再核对来源楼层和知情人。'};
 const browseTabs=get('browser-tabs');
 if(browseTabs){
   const update=k=>{const hint=graph.querySelector('.ww-heading p');if(hint&&tabHints[k])hint.textContent=tabHints[k]};
   browseTabs.addEventListener('click',e=>update(e.target?.closest?.('[data-sub]')?.dataset.sub));
 }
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
  book:[['人物字典','wb-dict-refresh'],['推进框架','wa-panel'],['名册导入','book-legacy-details'],['人物补漏','fill-details']],
  know:[['视角设置','ooc-mode'],['拦截记录','report'],['试读','preview-out']],
  sim:[['本档进度','sim-run','overview-pulse-card'],['事件暗线','macro-card','arcs-card'],['保护','policy'],['推进设置','sim','prompt-details'],['推进故事','advance-open']],
  bridge:[['安全推荐','quick-safe'],['记忆协作','bridge-mode','bridge-refresh'],['导入与维护']],
  log:[['按轮与日志','diag-copy'],['运行状态','status','graph'],['兼容与更新','diagnose']]
 };
 const controllers=new Map(),shelves=new Map();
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
   const help=make('section','road-guide'),intro=make('div','road-intro');
   const ask=make('strong','road-ask'),tip=make('p','road-tip');
   const choices=make('div','road-stops');
   intro.append(ask,tip);help.append(intro,choices);
   const renderGuide=i=>{
     const [name,info,...steps]=paths[tab][i];
     ask.textContent=name;tip.textContent=info;choices.textContent='';
     help.classList.toggle('road-major',steps.length===4);
     for(const [idx,[path,label,caption]] of steps.entries()){
       const stop=make('button','road-stop');
       stop.type='button';stop.dataset.road=path;
       stop.dataset.ww='next:we-'+path.split('/')[1];
       if(caption){
         const n=make('span','road-n',String(idx+1));
         n.setAttribute('aria-hidden','true');stop.append(n);
       }
       const text=make('span','road-label',label);
       if(caption)text.append(make('small','',caption));
       stop.append(text);
       if(!caption)stop.insertAdjacentHTML?.('beforeend',icon('chevron'));
       choices.append(stop);
     }
   };
   const open=(idx,expand=false)=>{
     renderGuide(idx);
     for(const [i,card] of all.entries()){
       card.classList.toggle('jr-off',effective[i]!==idx);
       if(expand&&idx===effective[i]){
         if(card.tagName==='DETAILS')card.open=true;
         else if(tab==='book'&&idx>=2){const detail=card.querySelector('details');if(detail)detail.open=true}
       }
     }
     for(const b of nav.children)b.setAttribute('aria-pressed',String(Number(b.dataset.shelf)===idx));
     page.dataset.segment=String(idx);
     if(source)source.hidden=idx!==2&&idx!==3;
     for(const n of page.querySelectorAll(':scope > .we-banner-hint')){
       n.classList.toggle('jr-off',tab==='book'&&idx!==3||tab==='sim'&&(idx===1||idx===2||idx===4));
     }
   };
   // Preserve saved shelf IDs (暗线 1, 保护 2, 设置 3) independently of presentation order.
   const order=tab==='sim'?[0,4,1,2,3]:groups.map((_,i)=>i);
   order.forEach(i=>{
     const [title]=groups[i];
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
   shelves.set(tab,open);
   controllers.set(tab,el=>{const i=all.findIndex(card=>contains(card,el));if(i>=0)open(effective[i])});
 }
 const settingsShortcut=make('button','jr-open-care','图谱管理');
 settingsShortcut.type='button';settingsShortcut.dataset.ww='tab:care';
 graph.querySelector('.we-browser-bar')?.append(settingsShortcut);
 const tabs=get('browser-tabs');
 if(tabs)for(const [key,label] of Object.entries({actors:'人物',places:'地点',facts:'事件'})){
   const el=tabs.querySelector('[data-sub="'+key+'"]');if(el)el.textContent=label;
 }
 return {journal,extra,restore:(tab,index)=>shelves.get(tab)?.(Number(index)),reveal(el){
   const tab=el?.closest('.we-pane')?.dataset.tab;
   if(tab)controllers.get(tab)?.(el);
 }};
}
