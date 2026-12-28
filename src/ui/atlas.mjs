import {nightfall} from './nightfall.mjs';
import {twilight} from './twilight.mjs';
import {sealArt} from './themes.mjs';
import {bindJournal} from './journal.mjs';
import {dividePages} from './sections.mjs';
const drawings={
  shield:'M12 2 3.5 5.8V11c0 5.3 3.7 9 8.5 11 4.8-2 8.5-5.7 8.5-11V5.8L12 2ZM8 12l2.5 2.5 5.5-6',
  chevron:'M9 5l7 7-7 7',
  back:'M20 12H4M11 5l-7 7 7 7',
  star:'M12 2l2.9 7.1L22 12l-7.1 2.9L12 22l-2.9-7.1L2 12l7.1-2.9Z',
  orbit:'M12 3a9 9 0 1 0 .01 0M2 13q10 8 20-2M9 4q8 8 4 17M4 8q12 2 14 9',
  palette:'M12 2a10 10 0 1 0 0 20c4 0 0-6 4-7q7 1 6-6T12 2ZM7 10h.5M10 6.5h.5M15 7h.5M18 11h.5',
  more:'M4 5h16M4 12h16M4 19h16',
  find:'M10 3a7 7 0 1 0 .01 0M15 15l6 6',
  constellation:'M4 9l6-5 9 4 1 10-9 1-7-10m6-5 1 15 8-11M3 9a1 1 0 1 0 2 0 1 1 0 1 0-2 0M18 8a1 1 0 1 0 2 0 1 1 0 1 0-2 0M10 19a1 1 0 1 0 2 0 1 1 0 1 0-2 0',
  wind:'M2 8h10a3 3 0 1 0-3-3M3 12h16a2.5 2.5 0 1 0-2.5-2.5M5 16h8a2.5 2.5 0 1 1-2.5 2.5',
  advance:'M3 5l10 7-10 7ZM14 5l7 7-7 7',
  mark:'M5 20V4q3-2 7 0t7 0v11q-3 2-7 0t-7 0',
  guide:'M2 5q5-2 10 1 5-3 10-1v14q-5-2-10 1-5-3-10-1V5m10 1v14',
  trace:'M2 12h5l3-8 4 16 3-8h5',
  globe:'M12 2a10 10 0 1 0 .01 0M2 12h20M12 2q-10 10 0 20 10-10 0-20',
  reset:'M4 4v6h6M4 10a8 8 0 1 1 1 7', x:'M6 6l12 12m0-12L6 18'
};
export function glyph(id) {
 return '<svg class="ww-icon" aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.65" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="'+drawings[id]+'"/></svg>';
}
const destinations=[
 ['overview','世界期望','we-expect-open','整理目标，偏好和底线','mark'],
 ['overview','世界余响','we-reflections-open','重访人物、因果与世界的变化','wind'],
 ['log','社区与兼容诊断','we-diagnose','重新检测、更新公告','trace'],
 ['graph','关系星图与知情星轨','canvas','查看角色、传话与知情依据','constellation'],
 ['graph','换头像与角色管理','actors','姓名星徽、图片和身份','guide'],
 ['care','自动建图','we-autograph','每轮建图和备份','guide'],
 ['care','图谱维护','we-clear','统计、清理与屏蔽名单','reset'],
 ['bridge','一键安全推荐','we-quick-safe','套用安全配置或撤销上次更改','shield'],
 ['log','运行状态','we-status','日志、连接和最近建图','trace'],
 ['care','旧档安全副本','we-copy-details','新建或核对副本','guide'],
 ['care','按楼号补图','we-backfill-details','漏记剧情 · 旧档增量回填','guide'],
 ['care','单楼建图','we-graph-floor','撤销、恢复与稿件确认','reset'],
 ['care','剧情纠正','we-fix-count','核对本档待确认的修正','mark'],
 ['sim','推进节奏和深度','we-sim','更换档位、设置间隔','advance'],
 ['sim','本档进度','we-sim-run','手动推进、停止推进与结果','advance'],
 ['api','连接配置','we-prov-url','选择副 API 存档和提供方','trace'],
 ['know','知情与场外模式','we-ooc-mode','视角、标签与拦截','globe'],
 ['know','离线视角预览','we-preview-out','试读指定视角','find'],
 ['book','世界资料分析 · 推进框架','we-wa-panel','检索世界书、预览来源或管理三档共用的世界推进框架','guide'],
 ['book','随身字典','we-wb-dict-refresh','查找原卡资料与人物','guide'],
 ['book','名册导入','we-book-legacy-details','预览批量导入','guide'],
 ['book','世界书人物补漏','we-fill-details','先估算，再决定是否调用副 API','guide'],
 ['sim','本档保护','we-policy','角色、感情、世界规则','star'],
 ['sim','宏观事件','we-macro-card','推进条件和事件记录','orbit'],
 ['sim','暗线','we-arcs-card','查看伏笔和线索','wind'],
 ['sim','推演提示词','we-prompt-details','内置规则与自定义补充','guide'],
 ['api','副 API 与预算','we-api-summary','调用上限、测试槽和生效槽','trace'],
 ['bridge','记忆插件桥接','we-bridge-mode','哈罗、柏宝书与千千结','constellation'],
 ['log','按轮诊断','we-diag-ops-box','操作详情、复制摘要和导出日志','trace']
];
const captions={api:['副 API','先确认正在使用的槽位，再测试连接和设置预算。'],graph:['人物与剧情','从人物和地点找到事件，核对每条记录的来源。'],know:['知情边界','检查当前视角，以及哪些记忆会被遮住。'],book:['世界书','免费查阅资料。选择分析时先预览材料和费用。'],sim:['世界推进','管理后台行动、人物保护和事件节奏。'],bridge:['设置与桥接','查看记忆插件的接入状态和分工。'],log:['运行与诊断','按一次操作追查流程，分享前先预览脱敏内容。']};
captions.care=['图谱管理','核对副本与变更范围后再操作。'];
captions.bridge=['引擎设置','调整保护规则，管理记忆插件协作与导入。'];
const safeKeywords='安全配置与撤销 一键设置安全推荐 一键套用安全推荐配置 推荐设置与恢复 推荐配置 默认设置 回退 防全知';
export function attachAtlas({shell,body,tabs,setTab,current,ball,close,readJournal,followJournal}){
 let journal,sections;
 const q=s=>shell.querySelector(s);
 const add=(root,cls,html,tag='div')=>{const d=document.createElement(tag);d.className=cls;d.innerHTML=html;root.appendChild(d);return d};
 const b=(key,html,cls='',label='')=>'<button type="button" data-ww="'+key+'" class="'+cls+'"'+(label?' aria-label="'+label+'" title="'+label+'"':'')+'>'+html+'</button>';
 if(!q('.we-head')?.appendChild || !q('.we-mobile-tabs')?.appendChild) return {activate(){},decorate(){},dismiss(){},showing:()=>false,dispose(){}};
 const plate=add(shell,'ww-sheet','<div class="ww-dialog" role="dialog" aria-label="面板目录"><div class="ww-dialog-header"><h3>面板目录</h3>'+b('dismiss',glyph('x'),'ww-simple','关闭目录')+'</div><div class="ww-dialog-content"></div></div>');
 plate.hidden=true;
 const head=q('.we-head'), inner=q('.ww-dialog-content'), title=q('.ww-dialog-header h3');add(head,'ww-tools',b('find',glyph('find'),'ww-simple','查找功能')+b('style',glyph('orbit'),'ww-simple','悬浮入口'));
 const nav=q('.we-mobile-tabs');
 add(nav,'ww-extra',b('all',glyph('more')+'<span>全部</span>','ww-more'));
 for(const bar of [q('.we-nav'),nav]){
   if(!bar)continue;
   const item=add(bar,'ww-star-slot',b('sky',glyph('constellation')+'<span>星图</span>','ww-map'));
   bar.querySelector('[data-tab=graph]')?.after?.(item);
   const name=bar.querySelector('[data-tab=graph] .we-tab-txt');
   if(name && bar===nav)name.textContent='人物';
 }
 const scrolls=new Map();
 let restore=null, last=null;
 const tabName=id=>tabs.find(t=>t.id===id)?.label||'';
 const destButton=([tab,name,id,sub,icon])=>b('dest:'+id,glyph(icon)+'<span><b>'+name+'</b><small>'+tabName(tab)+' · '+sub+'</small></span>','ww-result');
 function grouped(active){
   const rows=[
     ['查看世界',[['overview','世界手记'],['graph','人物簿'],['book','世界书'],['know','知情边界']]],
     ['管理本档',[['sim','世界推进'],['care','图谱管理'],['we-backfill-details','按楼号补图'],['we-expect-open','世界期望']]],
     ['插件设置',[['api','副 API 与预算'],['bridge','引擎设置'],['log','日志与诊断']]]
   ];
   return '<div class="jr-settings-start">'+destButton(destinations.find(d=>d[2]==='we-quick-safe'))+'</div><div class="ww-tabs jr-catalog">'+rows.map(([heading,items])=>
     '<h4>'+heading+'</h4><div>'+items.map(([id,name])=>id.startsWith('we-')?
       b('dest:'+id,glyph(id==='we-backfill-details'?'guide':'mark')+'<span>'+name+'</span>'+glyph('chevron'),'ww-dest'):
       b('tab:'+id,tabs.find(t=>t.id===id).icon+'<span>'+name+'</span>'+glyph('chevron'),'ww-dest '+(active.tab===id?'is-this':''))).join('')+'</div>'
   ).join('')+'</div>'+b('style',glyph('orbit')+'悬浮入口','ww-result jr-style');
 }
 function dismiss(){
   if(plate.hidden)return;
   plate.hidden=true;
   const layout=q('.we-layout');layout.inert=false;
   if(restore?.isConnected)restore.focus?.({preventScroll:true});
 }
 function draw(kind){
   if(plate.hidden) restore=document.activeElement;
   plate.hidden=false;q('.we-layout').inert=true;
   title.textContent=kind==='style'?'悬浮入口':kind==='find'?'查找功能':'全部功能';
   const active=current();
   if(kind==='style'){
     const hidden=!!ball?.isHidden?.();
     inner.innerHTML='<div class="ww-ball-preview"><span class="ww-medal">'+sealArt()+'</span><span>'+(hidden?'已隐藏':'显示中 · '+(ball?.side?.()==='left'?'左侧':'右侧'))+'<small>拖动可贴边，长按可移动或隐藏。也能从魔法棒打开面板。</small></span></div>'+
     '<div class="ww-pair">'+b('toggle',hidden?'重新显示':'隐藏悬浮泡','ww-act')+b('reset','恢复默认位置','ww-act')+'</div>';
   }else{
     inner.innerHTML='<label class="ww-finder">'+glyph('find')+'<input class="ww-query" placeholder="查找功能，如头像、暗线、费用" aria-label="搜索面板功能" autocomplete="off"></label>'+
      (kind==='all'?grouped(active):'')+
      '<div class="ww-results">'+(kind==='find'?destinations.map(destButton).join(''):'')+'</div>';
     q('.ww-query').addEventListener('input',e=>{
       const term=e.target.value.trim().toLowerCase().replace('费用','预算');
       if(kind==='all'){
         q('.jr-catalog').hidden=!!term;q('.jr-style').hidden=!!term;q('.jr-settings-start').hidden=!!term;
         if(!term){q('.ww-results').textContent='';return}
       }
       const aliases={'we-quick-safe':safeKeywords,'we-wa-panel':'初次扫描 首次扫描 读取世界书 世界书分析 扫描世界书 世界书初次扫描 建立框架','we-fill-details':'字典补漏 智能补漏 世界书补漏 漏网人物 补全人物'};
       const matches=destinations.filter(([tab,name,id,sub])=>(name+sub+tabName(tab)+(aliases[id]||'')).toLowerCase().includes(term));
       q('.ww-results').innerHTML=matches.map(destButton).join('')||'<p>未找到对应功能，试试「资料」或「导入」。</p>';
     });
   }
   inner.scrollTop=0;
   (kind==='find'?q('.ww-query'):q('.ww-dialog-header button'))?.focus?.({preventScroll:true});
 }
 function reveal(el){
   if(!el)return;
   sections?.reveal(el);
   const details=el.closest('details');
   if(details)details.open=true;
   const target=details||el.closest('.we-card')||el;
   revealInBody(target);
 }
 // The host page may have a transformed root. Native scrollIntoView can
 // then move both the panel and the page when changing sections.
 function revealInBody(target, nearest=false){
   if(!target || !body.contains?.(target) || !target.getClientRects?.().length)return;
   const outer=body.getBoundingClientRect(), rect=target.getBoundingClientRect();
   const top=rect.top-outer.top-body.clientTop;
   const bottom=rect.bottom-outer.top-body.clientTop-body.clientHeight;
   if(nearest && ((top<=0 && bottom>=0) || (top>=0 && bottom<=0)))return;
   body.scrollTop+=nearest && Math.abs(bottom)<Math.abs(top) ? bottom : top;
 }
 function jump(id){
   const item=destinations.find(d=>d[2]===id);if(!item)return;
   if(id==='canvas'||id==='actors'){
     if(id==='canvas'){q('.we-goto-canvas')?.click();return}
     setTab('graph');q('[data-sub=actors]')?.click();
     reveal(q('#we-browser-tabs'));return
   }
   setTab(item[0]);
   const el=q('#'+id);
   if(id==='we-backfill-details'){
     const mode=q('#we-bf-mode');
     if(mode && !mode.disabled && mode.value!=='floors'){
       mode.value='floors';mode.dispatchEvent(new Event('change',{bubbles:true}));
     }
   }
   if(id==='we-expect-open'||id==='we-reflections-open'){
     if(el?.getAttribute('aria-expanded')!=='true')el?.click();
     return;
   }
   reveal(el);
 }
 const click=e=>{
   if(e.target===plate){dismiss();return}
   const key=e.target?.closest?.('[data-ww]')?.dataset?.ww;
   if(!key){
     const edit=e.target?.closest?.('.we-avatar-btn,.we-id-btn,.we-del-actor-btn');
     if(edit)reveal(q(edit.matches('.we-id-btn')?'#we-identity-box':edit.matches('.we-avatar-btn')?'#we-avatar-editor':'#we-del-actor-box'));
     if(e.target?.closest?.('[data-edit-avatar],[data-delete-actor]')){
        const box=q(e.target.closest('[data-edit-avatar]')?'#we-avatar-editor':'#we-del-actor-box');
        revealInBody(box,true);
     }
     if(e.target?.closest?.('[data-sub],.we-tab,.we-goto-canvas,.we-metric')){
       syncMap();
       if(e.target.closest('.we-tab[data-tab=graph],.we-goto-canvas'))body.scrollTop=0;
     }
     if(e.target?.closest?.('.we-goto-canvas,.we-metric'))reveal(q('#we-browser-tabs'));
     const target=e.target?.closest?.('#we-expect-open,#we-reflections-open');
     if(target){
      const section=target.id==='we-expect-open'?'#we-expect-panel':'#we-reflections-box';
      setTimeout(()=>{const item=q(section);if(item&&!item.hidden&&shell.classList.contains('we-show'))reveal(item)},20)
     }
     return;
   }
   const [cmd,value]=key.split(':');
   if(cmd==='toggle'||cmd==='reset'){
     if(cmd==='toggle'){if(ball?.isHidden?.())ball.show();else ball?.hide?.()}
     if(cmd==='reset')ball?.resetPosition?.();
     draw('style');return;
   }
   if(['all','style','find'].includes(cmd)){draw(cmd);return}
   dismiss();
   if(cmd==='sky')jump('canvas');
   if(cmd==='book'){
     const fill=value==='fill';
     jump(fill?'we-fill-details':'we-wa-panel');
     if(fill)revealInBody(q('.folio-source'));
     q(fill?'#we-book':'#we-wa-read')?.focus?.({preventScroll:true});
   }
   if(cmd==='return-journal'){
     setTab('overview');body.scrollTop=0;
     q('.jr-bio h3')?.focus?.({preventScroll:true});
   }
   if(cmd==='tab'){
     setTab(value);
     if(value==='graph')q('[data-sub=actors]')?.click();
     syncMap();
   }
   if(cmd==='dest')jump(value);
   if(cmd==='close')close();
 };
 shell.addEventListener('click',click);
 function syncMap(){
    const chart=current().tab==='graph' && !!q('.we-atlas-browser.we-sky-open');
    shell.classList.toggle('ww-on-map',chart);
    const page=q('.we-page-title');if(page&&current().tab==='graph')page.textContent=chart?'关系星图':'人物簿';
    for(const button of shell.querySelectorAll('.ww-map'))button.setAttribute('aria-current',chart?'page':'false');
    for(const button of shell.querySelectorAll('.we-tab[data-tab=graph]'))button.setAttribute('aria-current',!chart&&current().tab==='graph'?'page':'false');
 }
 const activated=id=>{
    const other=q('.ww-more');
    if(other)other.classList.toggle('is-this',!['overview','graph','sim'].includes(id));
    for(const el of shell.querySelectorAll('.we-tab'))el.setAttribute('aria-current',el.dataset.tab===id?'page':'false');
    syncMap();
    shell.dataset.page=id;
    if(id==='overview'&&q('.we-page-title'))q('.we-page-title').textContent='世界手记';
    if(id==='overview')journal?.refresh();
    if(id==='bridge'&&last!=='bridge')sections?.reveal(q('#we-quick-safe'));
    if(last!==id){if(last)scrolls.set(last,body.scrollTop);body.scrollTop=scrolls.get(id)||0;last=id}
 };
 function decorate(){
   const hero=q('#we-hero');if(!hero||hero.dataset.wwReady==='yes')return;
   hero.dataset.wwReady='yes';
   sections=dividePages(body,glyph);
   if(sections.journal){
     const desktop=q('.we-nav');
     const banner=q('.we-head-brand .we-brand-name');
     if(banner)banner.textContent='伪世界';
     if(desktop){
       for(const [order,name] of [['reading','旅途'],['world','世界'],['tools','设置与维护']])
         add(desktop,'voy-index voy-'+order,name);
       const safety=add(desktop,'voy-safety',b('dest:we-quick-safe',glyph('shield')+'<span>安全推荐</span>','voy-guard'));
       safety.querySelector('button').title='一键套用安全推荐配置或撤销';
     }
     for(const bar of [desktop,nav]){
       const home=bar?.querySelector('[data-tab=overview] .we-tab-ico');
       if(home)home.innerHTML=glyph('guide');
       const people=bar?.querySelector('[data-tab=graph] .we-tab-ico');
       if(people)people.innerHTML='<svg class="ww-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="10" cy="8" r="4"/><path d="M2.5 21a7.5 7.5 0 0 1 15 0M16 4a4 4 0 0 1 0 8m2 3a6 6 0 0 1 3.5 6"/></svg>';
     }
     const quick=q('#we-quick-safe');
     if(quick){
       const heading=quick.querySelector('summary');
       heading.innerHTML=glyph('shield')+'保护范围与撤销';
       const help=quick.querySelector('small');
       const apply=q('#we-apply-recommended');
       const undo=q('#we-undo-safe');
       const info=add(quick,'voy-setup','<h3>一键安全推荐</h3><p>让角色只依据自己获知的内容行动。</p>'+
         '<dl><dt>开启</dt><dd>自动建图、提取建图块、知情拦截与实际遮蔽、系统消息和记忆标签限制、缺席楼层保护、发送前正则</dd>'+
         '<dt>关闭</dt><dd>将玩家计入在场判定、全知世界动态</dd><dt>保留</dt><dd>副 API、预算、推演档位、暖场、情感设置和现有图谱</dd></dl>');
       if(help)help.remove();
       info.append(apply,undo);
       add(info,'voy-undo-note','没有可撤销的改动时，撤销按钮会变灰。刷新或重建面板后，撤销记录会清空。');
     }
     const state=q('#we-status')?.closest('.we-card');
     const foot=q('.we-foot'),badges=q('.we-head-badges');
     if(state&&foot&&badges)state.append(badges,foot);
     const trail=add(q('.we-pane[data-tab=graph]'),'voy-trail',b('return-journal',glyph('back')+'返回人物近况','voy-return'));
     trail.hidden=true;trail.parentNode.prepend(trail);
     journal=bindJournal({root:sections.journal,read:readJournal,icon:glyph,art:nightfall()+twilight(),openRoster:()=>jump('actors'),
       onExit:()=>{trail.hidden=true},
       follow:(p,where)=>{
         if(!followJournal?.(p,where))return false;
         trail.hidden=false;syncMap();body.scrollTop=0;return true;
       },
       shown:()=>current().tab==='overview'&&shell.classList.contains('we-show')});
     sections.journal.querySelector('.jr-front').append(sections.extra);
   }
   const labels=[['.we-goto-canvas','constellation','关系星图'],['.we-goto-sim','advance','后台推进'],['#we-reflections-open','wind','世界余响'],['#we-expect-open','mark','世界期望']];
   for(const [sel,k,n] of labels){
     const el=hero.querySelector(sel);
     if(el)el.innerHTML=glyph(k)+'<span>'+n+'</span>';
   }
   for(const pane of body.querySelectorAll('.we-pane')){
    const tab=pane.dataset.tab,meta=captions[tab];if(!meta)continue;
    const section=add(pane,'ww-heading','<div class="ww-heading-icon">'+(tabs.find(t=>t.id===tab)?.icon||'')+'</div><div><h3>'+meta[0]+'</h3><p>'+meta[1]+'</p></div>');
    const trail=pane.querySelector('.voy-trail');
     if(trail?.after)trail.after(section);else pane.prepend(section);
    const cards=Array.from(pane.children).filter(n=>n.classList.contains('we-card')&&!n.hidden&&!n.style?.display);
    const named=cards.map(n=>[n,n.querySelector('summary,h4')?.textContent?.trim()]).filter(p=>p[1]);
    if(named.length>2&&tab!=='graph'&&!pane.querySelector('.jr-segments')){
     const shelf=add(pane,'ww-shelf','');
     for(const [target,n] of named){
       const item=document.createElement('button');item.type='button';item.textContent=n.replace(/（.*| · .*|[:：].*/,'').replace('可选进阶','字典补漏').replace('高级/兼容','导入名册');
       item.addEventListener('click',()=>reveal(target));shelf.appendChild(item);
     }
     section.appendChild(shelf);
    }
   }
   const wa=q('#we-wa-panel');
   if(wa)wa.classList.add('ww-book-section');
 }
 return {activate:activated,decorate,dismiss,showing:()=>!plate.hidden,
    reveal,refreshJournal:()=>journal?.refresh(),clearJournal:()=>{journal?.clear();scrolls.clear()},
    home:()=>{journal?.clear();journal?.refresh();body.scrollTop=0},
    dispose:()=>{journal?.clear();shell.removeEventListener('click',click)}};
}
