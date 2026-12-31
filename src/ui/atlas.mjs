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
 ['overview','世界期望','we-expect-open','告诉后台你偏爱什么，想避免什么','mark'],
 ['overview','按大纲走','we-outline','直接粘贴或跟随世界书条目，先在本地预览','guide'],
 ['sim','场景回响','we-scene-echo','遇到相关人物或地点时，给正文合适的线索','wind'],
 ['graph','剧情时间轴','timeline','查日期、改时间，看看谁在什么时候听说了这件事','orbit'],
 ['overview','世界余响','we-reflections-open','场外回顾人物和世界变化，可能有剧透','wind'],
 ['log','社区与兼容诊断','we-diagnose','重新检测、更新公告','trace'],
 ['graph','关系星图与知情星轨','canvas','查看角色、传话与知情依据','constellation'],
 ['graph','换头像与角色管理','actors','姓名星徽、图片和身份','guide'],
 ['care','自动建图','we-autograph','每轮建图和备份','guide'],
 ['care','图谱维护','we-clear','统计、清理与屏蔽名单','reset'],
 ['bridge','一键安全推荐','we-quick-safe','套用安全配置或撤销上次更改','shield'],
 ['log','运行状态','we-status','日志、连接和最近建图','trace'],
 ['care','旧档安全副本','we-copy-details','核对存档进度或创建副本','guide'],
 ['care','按楼号补图','we-backfill-details','漏记剧情 · 旧档增量回填','guide'],
 ['care','单楼建图','we-graph-floor','撤销、恢复与稿件确认','reset'],
 ['care','剧情纠正','we-fix-count','核对本档待确认的修正','mark'],
 ['sim','推进节奏和深度','we-sim','更换档位、设置间隔','advance'],
 ['sim','本档进度','we-sim-run','手动推进、停止推进与结果','advance'],
 ['sim','推进故事','we-advance-open','读后台行动、往期和后续 · 免费','advance'],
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
// Static, self-contained chapter illustrations. No IDs or external assets.
function chapterArt(tab){
 const book=tab==='book';
 if(!book&&tab!=='sim')return '';
 const face=book?
 '<path d="M44 62h42l27 8 25-8h46l-8 30-62 6-61-7Z" fill="#0a1621" stroke="#bc8747" stroke-width="3"/>'+
 '<path d="M50 55q32-6 63 12 27-19 63-13l-9 32q-29-4-54 7-24-11-53-7Z" fill="#c99d69" stroke="#f6d9a3"/>'+
 '<path d="M59 48q26 1 54 19 26-16 56-18l-10 32q-23-2-46 12-19-14-47-13Z" fill="#f6d8a3" stroke="#ffedc8"/>'+
 '<path d="M113 67v26m-44-34q22 2 36 13m-34-7 30 11m-28-5 14 5m35-5 32-13m-30 18 26-10m-28 15 16-8" stroke="#956b44"/>'+
 '<path d="M133 82l-5 20-5-5-7 3 6-13" fill="#a0412e" stroke="#c66f44"/>'+
 '<path d="M101 70Q80 32 136 9q4 30-21 41l3-8-10 12m-7 16q6-31 30-56" stroke="#ffe4a9" fill="#56a99c"/>':
 '<circle cx="116" cy="62" r="41" stroke="#99603d" stroke-width="6" fill="#12384a"/>'+
 '<g stroke="#e9c087"><circle cx="116" cy="62" r="44"/><circle cx="116" cy="62" r="37" stroke-dasharray="1 4" stroke-width="4"/><circle cx="116" cy="62" r="30"/>'+
 '<path d="m116 22 6 34 30 6-30 6-6 34-6-34-30-6 30-6Z" fill="#57a99e"/><path d="m87 35 29 24 29-24-25 27 24 26-28-22-26 21 22-25Z" fill="#e5b77c"/>'+
 '<path d="m98 89 12-30 25-27-13 33Z" fill="#ffdfa0"/><circle cx="116" cy="62" r="5" fill="#cc6140"/><path d="M116 16V9m-6 1 6-7 6 7-6 6Z"/></g>'+
 '<ellipse cx="116" cy="62" rx="73" ry="17" transform="rotate(-22 116 62)" stroke="#ffda85"/><circle cx="179" cy="33" r="4" fill="#ffe7aa"/>';
 return '<svg class="road-art" viewBox="0 0 204 112" fill="none" aria-hidden="true"><circle cx="116" cy="60" r="52" fill="#edc583" opacity=".08"/>'+
 '<circle cx="116" cy="60" r="51" stroke="#f8dd9b" stroke-dasharray="1 5" opacity=".7"/>'+
 '<path d="M0 110q46-53 120-58t83-46M18 106l36-28 13 6 15-21 28 11 31-16 27 10 36-38" stroke="#7bb1b6" opacity=".36"/>'+
 '<path d="M18 108 56 83l29 14 50-22 30 14 39-24v47H18Z" fill="#102633"/>'+face+
 '<path d="M49 14l2 8 7 2-7 2-2 8-2-8-7-2 7-2zm120 2 1 5 5 1-5 1-1 6-1-6-6-1 6-1zM34 62l1 4 4 1-4 1-1 4-1-4-4-1 4-1Z" fill="#ffeaa5"/></svg>';
}
const captions={api:['副 API','连接模型，控制每次和每天的花费。'],graph:['人物与剧情','点名字看人物近况和知情记录。'],know:['知情边界','检查当前视角，以及哪些记忆会被遮住。'],book:['世界书','查人设，也让世界规则参与推进。'],sim:['世界推进','让三档推进共用世界书里的规则。'],bridge:['设置与桥接','查看记忆插件的接入状态和分工。'],log:['运行与诊断','按一次操作追查流程，分享前先预览脱敏内容。']};
captions.care=['图谱管理','核对副本与变更范围后再操作。'];
captions.bridge=['引擎设置','调整保护规则，管理记忆插件协作与导入。'];
const safeKeywords='安全配置与撤销 一键设置安全推荐 一键套用安全推荐配置 推荐设置与恢复 推荐配置 默认设置 回退 防全知';
// The guide is a map of existing routes, never a setup wizard. In particular
// following a route must not apply a preset, read a book or start a request.
const journeys={
 start:['新开故事','从第一幕开始','只想正常聊天？可以先玩。下面的功能随时能回来选。',[
   ['we-quick-safe','让角色只知道该知道的事','去看看会改变哪些设置。只有你决定套用才会生效。','安全推荐'],
   ['we-wa-panel','让后台读懂这张卡','先在本地读世界书。需要推进框架时，再预览材料和费用。','世界书'],
   ['we-expect-open','写下你想过的生活','喜欢开店、偶尔冒险？留一句偏好，或直接留空。','世界期望'],
   ['we-outline','已经想好几场戏？','粘贴大纲或选世界书条目。先在本地核对从哪一幕接着玩。','按大纲走']
 ]],
 resume:['接入旧档','从上次停下的地方继续','先看这份存档里有什么。没有公开见闻，不代表整份图谱丢了。',[
   ['we-copy-details','先留一份副本','核对当前聊天，再决定是否创建副本。','旧档副本'],
   ['timeline','回看故事走到哪一天','点「查以前的时间」按楼查找。发现日期不对，可以点「修改时间」。','剧情时间轴'],
   ['we-backfill-details','补上漏记的几楼','先选「按楼号补图」，指定漏记楼层。核对预览后再决定是否发送。','按楼号补图'],
   ['we-graph-floor','换稿后记录不对？','先查那一楼的选稿和建图依据，避免把旧稿当成当前剧情。','单楼核对']
 ]],
 budget:['控制费用','把调用留给需要的地方','看手记、查星图和试读视角都不额外调用模型。正常聊天仍按原有渠道计费。',[
   ['we-sim','只想建图和防全知','检查后台推进开关。不需要自动推演时，可以把它关掉。','推进设置'],
   ['we-api-summary','限制每天能用多少','查看预算和调用上限。不同推演档位会用到不同次数的请求。','副 API 预算'],
   ['we-expect-open','不用模型也能写偏好','打开世界期望，选「手动分类」。智能整理要另行确认发送。','手动填写'],
   ['we-preview-out','试读一个人的视角','用已有记录核对角色能看到什么，先不用发一轮正文。','离线试读']
 ]],
 help:['遇到问题','沿着这一轮往回查','先定位问题，再决定要不要更改设置。不确定时先保留原档。',[
   ['we-diag-ops-box','这一轮没建图，或一直在等','找到出问题的那次操作，看停在哪一步。分享前先检查脱敏预览。','按轮诊断'],
   ['we-ooc-mode','角色读心，或讨论看不到记忆','先看当前视角与场外识别，再检查记忆协作。','知情边界'],
   ['we-scene-echo','后台有变化，正文却没提','场景回响按在场人物和当前情境取材。打开余响阅读不会让正文知道。','场景回响'],
   ['we-prov-url','推演连不上模型','检查正在使用的槽位和连接。只打开这里不会测试或发送。','连接配置']
 ]]
};
const lookupWords={
 'we-quick-safe':safeKeywords,'we-wa-panel':'初次扫描 首次扫描 读取世界书 世界书分析 扫描世界书 世界书初次扫描 建立框架',
 'we-fill-details':'字典补漏 智能补漏 世界书补漏 漏网人物 补全人物','we-outline':'剧情大纲 粘贴大纲 按剧本走 续写 世界书条目',
 'we-reflections-open':'角色后来怎样了 剧透 幕后发生了什么 人物近况 场外回顾','we-expect-open':'想玩什么 许愿 偏好 不想 底线 目标',
 'we-copy-details':'存档进度不同 跨设备 无法推进 进度冲突 手机 电脑 旧档安全副本',
 timeline:'时间线 个人记忆 什么时候 第几天 等多久 谁知道了什么 时间锁 传闻',
 'we-ooc-mode':'全知 读心 串戏 讨论模式 看不到记忆 上帝视角','we-preview-out':'角色知道什么 遮罩',
 'we-scene-echo':'世界丰富度 token 旧限制 正文没反应 带入正文 不影响正文 世界回响 自动回响','we-backfill-details':'失忆 漏记 漏了几楼 旧档补图',
 'we-api-summary':'花钱 少花钱 省钱 省额度 免费 限额 多少钱','we-sim':'关闭后台 自动推进 档位 推演 频率',
 'we-graph-floor':'旧建图块 重写 换稿 切稿','we-diag-ops-box':'没建图 不建图 卡住 报错 发送失败 排查 反馈 复制日志 ep_delta'
};
// One set of player tasks for both the desk and the compact directory.
// These are navigation targets, never commands that run a model or edit a save.
const chapters=[
 ['reading','回看故事','回顾','guide',[
   ['overview','世界手记','最近发生了什么'],['graph','人物簿','查人、地点和事件'],
   ['timeline','剧情时间轴','查日期、改时间'],['we-reflections-open','世界余响','看幕后近况 · 剧透']]],
 ['world','安排剧情','安排','mark',[
   ['we-expect-open','世界期望','写下偏好和底线'],['we-outline','按大纲走','安排具体情节'],
   ['sim','世界推进','管理后台行动'],['we-scene-echo','场景回响','让线索进入正文']]],
 ['lore','资料与知情','资料','globe',[
   ['book','世界书','读设定、建框架'],['know','知情边界','检查谁知道什么'],
   ['care','图谱管理','检查建图与副本'],['we-backfill-details','按楼号补图','免费查看跳过原因']]],
 ['tools','设置与排查','设置','trace',[
   ['api','副 API 与预算','连接和用量上限'],['bridge','引擎设置','安全推荐与协作'],
   ['log','日志与诊断','运行状态和更新'],['we-diag-ops-box','按轮诊断','找出哪一步出错']]]
];
const chapterItems=chapters.flatMap(([,name,,,items])=>items.map(item=>[...item,name]));
const questions=[
 [/没(?:有)?建图|不建图|没记住|图谱.*(?:空|为零)|星图.*(?:空|没人)|人物簿.*空|没出标签/,['we-diag-ops-box','we-status','we-autograph','we-backfill-details']],
 [/补图|补记|补几楼|回填|漏楼|没有可补|被跳过/,['we-backfill-details','we-copy-details','we-graph-floor']],
 [/不想花|少花钱|控制费用|省钱|省额度|免费玩/,['we-api-summary','we-sim','we-preview-out']],
 [/场外讨论|讨论模式|角色读心|不该知道|串戏|防全知/,['we-ooc-mode','we-preview-out','we-quick-safe']],
 [/正文.*(?:没|提|线索|影响)|带入正文|写进正文|怎么.*回响/,['we-scene-echo']],
 [/离场|幕后.*(?:变|发生)|人物近况|后来怎么样/,['we-reflections-open']],
 [/写偏好|想玩什么|故事方向|偏好|我想开店/,['we-expect-open']],
 [/谁.*(?:知道|听说|得知)|第几天|什么时候|时间线/,['timeline','we-preview-out']],
 [/建.*框架|使用.*框架|推进框架|世界框架/,['we-wa-panel']],
 [/读世界书|扫描世界书|初次扫描/,['we-wa-panel','we-fill-details']]
];
const compactQuery=t=>t.toLowerCase().replace(/[，。！？、？?!\s]/gu,'');
function matchesFor(value,tabName){
 const term=value.trim().toLowerCase().replace('费用','预算');
 if(!term)return destinations;
 const tokens=term.replace(/角色读心|人物读心/g,'读心').split(/[，。！？、?!\s]+/u).filter(Boolean);
 const preferred=questions.find(([re])=>re.test(compactQuery(value)))?.[1]||[];
 const matches=destinations.filter(([tab,name,id,sub])=>{
    const entry=(name+sub+tabName(tab)+(lookupWords[id]||'')).toLowerCase();
    return tokens.length&&tokens.every(w=>entry.includes(w));
 });
 return [...new Set([...preferred.map(id=>destinations.find(d=>d[2]===id)),...matches])].filter(Boolean);
}
// Small gilt illustrations. Plain SVG, no remote assets, filters or animation loop.
const badges={
 time:'<path fill="#73432c" d="M15 10h26v5q0 7-11 14 11 5 11 14v4H15v-4q0-8 11-14-11-7-11-14Z"/><path fill="#dff4e9" fill-opacity=".78" d="M18 13h20q0 9-10 14-10-5-10-14Zm0 30q0-8 10-13 10 5 10 13Z"/><path fill="#dd9049" d="M20 19h16l-8 8Zm-1 24 9-7 9 7Z"/><path d="M14 10h28m-28 37h28M28 27v9M13 15v27m30-27v27"/>',
 wind:'<circle cx="28" cy="28" r="19" fill="#204864"/><path d="M33 12a12 12 0 1 0 9 18 15 15 0 0 1-9-18Z" fill="#f7ce89"/><path fill="#367978" stroke="#bce4cf" d="m8 35 11-13 10 13 6-7 11 10-17 5Z"/><path d="M15 37c8-3 14 5 24 1M21 42h12M14 18h5m-2-3v6"/>',
 pen:'<path d="M15 36h14l3 9H12Zm-2 9h19M16 32h12v4H16Z" fill="#365076"/><path d="M22 33Q22 14 46 8l-3 9-8 4 6-1-6 7-6 1 3 1-10 4Z" fill="#62b7a7"/><path d="M21 37q8-14 25-29M26 26l1-8m2 6 9-3" stroke="#fff1cb"/><path d="M16 39h4v3h-4Z" fill="#dbc28e"/>',
 echo:'<path d="M23 14a5 5 0 0 1 10 0" fill="none"/><path d="M13 36q5-5 5-13a10 10 0 0 1 20 0q0 8 5 13Z" fill="#b87951"/><path d="M23 17q-1 15-5 17h17q-5-10-4-18Z" fill="#e8ad68" stroke="none"/><path d="M12 36h32v4H12Zm12 4a4 4 0 1 0 8 0M13 17q-5 4-4 12m34-12q5 4 4 12M22 28l-1 3" fill="#6c4435"/>'};
function badge(id){
 return '<svg class="leaf-symbol" viewBox="0 0 56 56" fill="none" stroke="#f4d299" stroke-width="1.45" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><circle cx="28" cy="28" r="24" stroke-opacity=".27"/><circle cx="28" cy="28" r="21" stroke-opacity=".32" stroke-dasharray="1 5"/>'+badges[id]+'<path d="m45 8 1 3 3 1-3 1-1 3-1-3-3-1 3-1Z" fill="#ffeecc" stroke="none"/></svg>';
}
const guideIllustration='<svg class="way-plate" viewBox="0 0 244 160" aria-hidden="true" fill="none">'+
  '<g stroke="currentColor" stroke-width=".8"><path opacity=".55" d="M3 111Q60 125 107 51T240 17M4 139Q70 158 127 97T238 52M69 153Q34 75 165 11M38 49L232 122M135 10L90 146"/>'+
  '<path d="M2 126 Q45 104 67 126 Q96 150 116 115 T185 84" stroke-dasharray="2 5" stroke-width="1.7"/>'+
  '<circle cx="37" cy="117" r="4"/><circle cx="106" cy="127" r="4"/><g transform="translate(171 76) rotate(14)">'+
  '<circle r="65"/><circle r="61" stroke-dasharray="1 5.38" stroke-width="4"/><circle r="56"/><circle r="42"/><circle r="24" stroke-dasharray="1 3"/>'+
  Array.from({length:8},(_,i)=>'<g transform="rotate('+(i*45)+') scale('+(i%2?.58:1)+')"><path fill="#0e3042" d="M0-68 9-8 0 0-9-8Z"/><path fill="currentColor" d="M0-68 0 0-9-8Z"/></g>').join('')+
  '<circle r="11" fill="#19384c"/><circle r="5" fill="currentColor"/></g></g></svg>';

export function attachAtlas({shell,body,tabs,setTab,current,ball,close,readJournal,followJournal}){
 let journal,sections;
 const q=s=>shell.querySelector(s);
 const add=(root,cls,html,tag='div')=>{const d=document.createElement(tag);d.className=cls;d.innerHTML=html;root.appendChild(d);return d};
 const b=(key,html,cls='',label='')=>'<button type="button" data-ww="'+key+'" class="'+cls+'"'+(label?' aria-label="'+label+'" title="'+label+'"':'')+'>'+html+'</button>';
 if(!q('.we-head')?.appendChild || !q('.we-mobile-tabs')?.appendChild) return {activate(){},decorate(){},dismiss(){},showing:()=>false,dispose(){}};
 const plate=add(shell,'ww-sheet','<div class="ww-dialog" role="dialog" aria-modal="true" aria-label="面板目录"><div class="ww-dialog-header"><h3>面板目录</h3>'+b('dismiss',glyph('x'),'ww-simple','关闭目录')+'</div><div class="ww-dialog-content"></div></div>');
 plate.hidden=true;
 const head=q('.we-head'), inner=q('.ww-dialog-content'), title=q('.ww-dialog-header h3');add(head,'ww-tools',b('catalog',glyph('more')+'全部功能','leaf-catalog')+b('guide',glyph('guide')+'<span>指南</span>','way-guide','打开旅途指南')+b('find',glyph('find'),'ww-simple','查找功能')+b('style',glyph('orbit'),'ww-simple','悬浮入口'));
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
 let route='start';
 function fieldGuide(){
   const [label,heading,summary,steps]=journeys[route];
   const choices=Object.entries(journeys).map(([key,[name]])=>
    '<button type="button" data-ww="route:'+key+'" aria-pressed="'+(route===key)+'">'+name+'</button>').join('');
   return '<div class="way-options" role="group" aria-label="按需要选择路线">'+choices+'</div>'+
    '<div class="way-banner">'+guideIllustration+'<div><small>伪世界　/　'+label+'</small><h4>'+heading+'</h4><p>'+summary+'</p></div></div>'+
    '<ol class="way-steps">'+steps.map(([id,lead,note,where],i)=>
     '<li>'+b('dest:'+id,'<i aria-hidden="true">'+(i+1)+'</i><span><strong>'+lead+'</strong><small>'+note+'</small><em>'+where+glyph('chevron')+'</em></span>','way-next')+'</li>').join('')+
    '</ol><p class="way-end">任选一项就能前往。点顶栏「指南」可以回来。</p>';
 }
 function showGuide(next,keepFocus=false){
   if(Object.hasOwn(journeys,next))route=next;
   if(plate.hidden)restore=document.activeElement;
   plate.hidden=false;q('.we-layout').inert=true;
   plate.dataset.view='guide';title.textContent='旅途指南';
   plate.querySelector('.ww-dialog').setAttribute('aria-label',title.textContent);inner.innerHTML=fieldGuide();
   inner.scrollTop=0;
   (keepFocus?q('[data-ww="route:'+route+'"]'):q('.ww-dialog-header button'))?.focus?.({preventScroll:true});
 }
 function concepts(){
   if(plate.hidden)restore=document.activeElement;
   plate.hidden=false;plate.dataset.view='concepts';q('.we-layout').inert=true;
   title.textContent='一封信，四个用法';
   plate.querySelector('.ww-dialog').setAttribute('aria-label',title.textContent);
   const examples=[
     ['timeline','time','剧情时间轴','店主是什么时候知道的？','信使清晨出发，店主傍晚才听说停航。能确认的事发和获知时间会分开显示。'],
     ['we-reflections-open','wind','世界余响','我离开后，信送到了吗？','从场外回看信使的近况。可能剧透，你看过的事，角色未必知道。'],
     ['we-expect-open','pen','世界期望','我希望多写一点海上冒险','写下偏好，优先关注已有的航海线索。要指定哪天送到，另选「按大纲走」。'],
     ['we-scene-echo','echo','场景回响','我想让正文接上这段变化','再去面包店时，正文可能收到一条线索，让知情的店主自然提起停航。']
   ];
   inner.innerHTML='<div class="leaf-story"><p><b>旅途示例</b>你离开海港后，信使给面包店送去了一封停航通知。</p>'+
     examples.map(([id,art,title,task,detail])=>b('dest:'+id,badge(art)+'<span><em>'+title+'</em><b>'+task+'</b><small>'+detail+'</small></span>'+glyph('chevron'),'leaf-example')).join('')+
     '<p>以上是虚构示例。点一项查看功能，不会写入示例或发起模型请求。</p></div>';
   inner.scrollTop=0;q('.ww-dialog-header button')?.focus?.({preventScroll:true});
 }
 function grouped(active){
   const filters=[['any','','全部'],...chapters].map(([key,,short])=>
     '<button type="button" data-ww="chapter:'+key+'" aria-pressed="'+(key==='any')+'">'+short+'</button>').join('');
   const items=chapters.map(([key,heading,,symbol,links])=>
     '<section class="leaf-group" data-chapter="'+key+'"><h4>'+glyph(symbol)+heading+'</h4><div>'+links.map(([id,name,note])=>{
       const route=destinations.find(d=>d[2]===id);
       const activeHere=active.tab===id&&!(id==='graph'&&shell.classList.contains('ww-on-map'));
       return b((route?'dest:':'tab:')+id,'<span><b>'+name+'</b><small>'+note+'</small></span>'+glyph('chevron'),'ww-dest'+(activeHere?' is-this':''));
     }).join('')+'</div></section>').join('');
   return '<div class="leaf-filter" role="group" aria-label="按用途筛选">'+filters+'</div>'+
     '<div class="jr-settings-start">'+destButton(destinations.find(d=>d[2]==='we-quick-safe'))+'</div>'+
     '<div class="ww-tabs jr-catalog">'+items+'</div>'+b('style',glyph('orbit')+'悬浮入口','ww-result jr-style');
 }
 function filterChapter(value){
    for(const el of inner.querySelectorAll('[data-chapter]'))el.hidden=value!=='any'&&el.dataset.chapter!==value;
    for(const el of inner.querySelectorAll('.leaf-filter button'))el.setAttribute('aria-pressed',String(el.dataset.ww==='chapter:'+value));
    const withTools=value==='any'||value==='tools';
    q('.jr-settings-start').hidden=q('.jr-style').hidden=!withTools;
    inner.scrollTop=0;
 }
 // Store only the ephemeral search and navigation state, not any story data.
 let source=null;
 const back=add(head,'leaf-back',b('back-list','','leaf-turn'));
 back.hidden=true;
 head.prepend?.(back);
 const forget=()=>{source=null;back.hidden=true;head.classList.remove('leaf-away')};
 function remember(link){
   const kind=plate.dataset.view;
   if(!['all','guide','find','concepts'].includes(kind))return;
   const label=kind==='concepts'?'示例':kind==='guide'?'指南':kind==='find'?'查找':'目录';
   source={kind,route,entry:link.dataset.ww,top:inner.scrollTop,term:q('.ww-query')?.value||'',
     filter:q('.leaf-filter [aria-pressed="true"]')?.dataset.ww?.slice(8)||'any'};
   showReturn(label);
 }
 function showReturn(label){
   if(source)source.label=label;
   back.querySelector('button').innerHTML=glyph('back')+'返回'+label;
   back.hidden=false;head.classList.add('leaf-away');
 }
 function backToList(){
   if(!source)return;
   const {kind,route:which,filter,term,top,entry}=source;
   if(kind==='road'){
     const {tab,segment,parent}=source;forget();setTab(tab);
     sections?.restore(tab,segment);
     if(parent){source=parent;showReturn(parent.label)}
     body.scrollTop=top;
     const el=q('.we-pane[data-tab="'+tab+'"] [data-road="'+entry+'"]');
     if(el){el.focus?.({preventScroll:true});revealInBody(el,true)}
     return;
   }
   if(kind==='journal'){
     const {parent,scope}=source;forget();setTab('overview');
     if(parent){source=parent;showReturn(parent.label)}
     if(scope){
       // The host clears the recap on tab change. Re-read only on explicit
       // return. Keep a tab identifier, never a row, page or search query.
       q('#we-reflections-open')?.click();
       q('.we-ref-tabs #'+scope)?.click();
       clearTimeout(anchorTimer);
     }
     body.scrollTop=top;
     entry?.focus?.({preventScroll:true});return;
   }
   if(kind==='concepts')concepts();
   else if(kind==='guide')showGuide(which);
   else{
     draw(kind,false);
     if(kind==='all')filterChapter(filter);
     const input=q('.ww-query');
     if(term){input.value=term;input.dispatchEvent(new Event('input',{bubbles:true}))}
   }
   inner.scrollTop=top;
   const el=Array.from(inner.querySelectorAll('[data-ww]')).find(n=>n.dataset.ww===entry&&n.getClientRects?.().length);
   if(el){el.focus?.({preventScroll:true});
     const r=el.getBoundingClientRect(),v=inner.getBoundingClientRect(),s=q('.ww-finder')?.getBoundingClientRect()?.bottom||v.top;
     if(r.bottom>v.bottom||r.top<s)inner.scrollTop+=r.top-s;
   }
 }
 function dismiss(){
   if(plate.hidden)return;
   plate.hidden=true;
   const layout=q('.we-layout');layout.inert=false;
   if(restore?.isConnected)restore.focus?.({preventScroll:true});
 }
 function draw(kind,focusSearch=true){
   if(plate.hidden) restore=document.activeElement;
   plate.hidden=false;q('.we-layout').inert=true;
   title.textContent=kind==='style'?'悬浮入口':kind==='find'?'查找功能':'全部功能';
   plate.dataset.view=kind;plate.querySelector('.ww-dialog').setAttribute('aria-label',title.textContent);
   const active=current();
   if(kind==='style'){
     const hidden=!!ball?.isHidden?.();
     inner.innerHTML='<div class="ww-ball-preview"><span class="ww-medal">'+sealArt()+'</span><span>'+(hidden?'已隐藏':'显示中 · '+(ball?.side?.()==='left'?'左侧':'右侧'))+'<small>拖动可贴边，长按可移动或隐藏。也能从魔法棒打开面板。</small></span></div>'+
     '<div class="ww-pair">'+b('toggle',hidden?'重新显示':'隐藏悬浮泡','ww-act')+b('reset','恢复默认位置','ww-act')+'</div>';
   }else{
     inner.innerHTML='<label class="ww-finder">'+glyph('find')+'<input class="ww-query" placeholder="搜功能或问「没建图」「角色读心」" aria-label="搜索面板功能" autocomplete="off"></label>'+
      (kind==='all'?grouped(active):'')+
      '<div class="ww-results">'+(kind==='find'?destinations.map(destButton).join(''):'')+'</div>';
     q('.ww-query').addEventListener('input',e=>{
       const term=e.target.value.trim();
       if(kind==='all'){
         q('.jr-catalog').hidden=q('.leaf-filter').hidden=!!term;
         if(term)q('.jr-style').hidden=q('.jr-settings-start').hidden=true;
         else{
           filterChapter(q('.leaf-filter [aria-pressed="true"]')?.dataset.ww.slice(8)||'any');
           q('.ww-results').textContent='';return;
         }
       }
       const matches=matchesFor(term,tabName);
       const folded=compactQuery(term);
       const direct=folded?chapterItems.filter(([id,name,note])=>tabs.some(t=>t.id===id)&&
         (compactQuery(name).includes(folded)||note.includes(folded))):[];
       const hits=direct.map(([id,name,note,section])=>b('tab:'+id,glyph('guide')+'<span><b>'+name+'</b><small>'+section+' · '+note+'</small></span>','ww-result')).join('')+matches.map(destButton).join('');
       inner.scrollTop=0;
       q('.ww-results').innerHTML=hits||'<p>暂时没找到。试试「没建图」「角色读心」「少花钱」。</p>'+b('guide','打开旅途指南','ww-result');
     });
   }
   inner.scrollTop=0;
   (kind==='find'&&focusSearch?q('.ww-query'):q('.ww-dialog-header button'))?.focus?.({preventScroll:true});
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
 let anchorTimer;
 function settle(el,focus){
   clearTimeout(anchorTimer);
   if(!el)return;
   anchorTimer=setTimeout(()=>{
     if(!plate.hidden||!shell.classList.contains('we-show')||el.closest('[hidden]')||!el.getClientRects?.().length)return;
     revealInBody(el);
     if(focus)el.querySelector(focus)?.focus?.({preventScroll:true});
   },24);
 }
 function jump(id,fromGuide=false){
   const item=destinations.find(d=>d[2]===id);if(!item)return;
   if(id==='canvas'||id==='actors'){
     if(id==='canvas'){q('.we-goto-canvas')?.click();return}
     setTab('graph');q('[data-sub=actors]')?.click();
     reveal(q('#we-browser-tabs'));return
   }
   setTab(item[0]);
   const el=q('#'+id);
   if(id==='we-backfill-details'&&!fromGuide){
     const mode=q('#we-bf-mode');
     if(mode && !mode.disabled && mode.value!=='floors'){
       mode.value='floors';mode.dispatchEvent(new Event('change',{bubbles:true}));
     }
   }
   if(id==='timeline'){
     q('.we-goto-canvas')?.click();
     q('[data-act="mode-chronicle"]')?.click();
     q('[data-ob="timeline"]')?.click();
     const line=q('.ob-reader');
     if(line){revealInBody(line);line.querySelector('[data-ob="atlas"]')?.focus?.({preventScroll:true})}
     return;
   }
   if(id==='we-outline'||id==='we-expect-open'||id==='we-reflections-open'){
     const expect=id!=='we-reflections-open';
     const toggle=q(expect?'#we-expect-open':'#we-reflections-open');
     if(toggle?.getAttribute('aria-expanded')!=='true')toggle?.click();
     if(id==='we-outline'&&el)el.open=true;
     const panel=id==='we-outline'?el:q(expect?'#we-expect-panel':'#we-reflections-box');
     settle(panel,id==='we-outline'?'summary':expect?'#we-expect-collapse':'#we-reflections-close');
     return;
   }
   if(id==='we-scene-echo'){
     reveal(el);
     settle(el?.closest('.ink-echo')||el?.closest('label')||el,'input');
     return;
   }
   reveal(el);
   if(id==='we-ooc-mode')settle(el?.closest('.we-field,.we-row')||el,'select');
   if(id==='we-prov-url')settle(q('#we-prov-mode')?.closest('.we-field,.we-row')||el,'select');
 }
 function followRoad(entry){
   const origin=entry.closest('.we-pane'),[tab,id]=entry.dataset.road.split('/');
   const target=q('#we-'+({'prov-url':'prov-mode','preview-out':'memo'}[id]||id));
   const page=q('.we-pane[data-tab="'+tab+'"]');
   if(!origin||!page||!target||!page.contains(target))return;
   // A single back link for a trip through setup. Retain the outer handnote
   // or search return without building an unbounded navigation history.
   if(source?.kind!=='road'||entry.classList.contains('road-frame')){
     source={kind:'road',tab:origin.dataset.tab,segment:origin.dataset.segment,
       entry:entry.dataset.road,top:body.scrollTop,parent:source};
     showReturn(({sim:'推进',book:'世界书',care:'图谱',api:'预算',know:'知情',bridge:'设置',log:'排查'})[source.tab]||'上页');
   }
   if(origin!==page)setTab(tab);
   sections?.reveal(target);
   for(let p=target;p&&p!==page;p=p.parentNode)if(p.tagName==='DETAILS')p.open=true;
   if(id==='wa-panel'){
     revealInBody(page.querySelector('.road-guide'));
     revealInBody(q('#we-wa-read'),true);
     target.querySelector('summary')?.focus?.({preventScroll:true});return;
   }
   const point=page.querySelector('[data-point="'+id+'"]')||target.closest('.ink-echo,.we-setting-row,.we-field,.we-row')||target;
   const focus=point.getClientRects?.().length?point:target.closest('details,.we-card');
   if(focus){
     focus.classList.remove('road-arrive');revealInBody(focus);
     if(!focus.matches('input,button,textarea,select,[tabindex]'))focus.setAttribute('tabindex','-1');
     focus.focus?.({preventScroll:true});focus.classList.add('road-arrive');
   }
 }
 const click=e=>{
   const step=e.target?.closest?.('[data-road]');
   if(step){followRoad(step);return}
   if(e.target===plate){dismiss();return}
   const key=e.target?.closest?.('[data-ww]')?.dataset?.ww;
   if(!key){
     if(e.target?.closest?.('.we-tab'))forget();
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
      settle(q(section))
     }
     return;
   }
   const [cmd,value]=key.split(':');
   if((cmd==='inspect'||cmd==='dest'&&value==='we-scene-echo')&&e.target.closest('#we-outline,#we-reflections-box')){
     const from=e.target.closest('[data-ww]');
     source={kind:'journal',entry:from,top:body.scrollTop,parent:source};
     if(from.closest('#we-reflections-box'))source.scope=q('.we-ref-tabs [aria-pressed="true"]')?.id;
     showReturn(from.closest('#we-outline')?'大纲':'余响');
     if(cmd==='inspect'){
       const guard=q('#we-enabled');setTab('know');reveal(guard);settle(guard?.closest('label'),'input');
     }else jump(value);
     return;
   }
   if(cmd==='concepts'){concepts();return}
   if(cmd==='chapter'){filterChapter(value);return}
   if(cmd==='catalog'){draw('all');return}
   if(cmd==='back-list'){backToList();return}
   if(cmd==='write'){
     const outline=q('#we-outline');if(outline)outline.open=false;
     settle(q('#we-expect-edit-root'),'[aria-pressed="true"]');return;
   }
   if(cmd==='route'){showGuide(value,true);return}
   if(cmd==='guide'){showGuide(value);return}
   if(cmd==='toggle'||cmd==='reset'){
     if(cmd==='toggle'){if(ball?.isHidden?.())ball.show();else ball?.hide?.()}
     if(cmd==='reset')ball?.resetPosition?.();
     draw('style');return;
   }
   if(['all','style','find'].includes(cmd)){draw(cmd);return}
   if((cmd==='tab'||cmd==='dest')&&inner.contains(e.target)){
     remember(e.target.closest('[data-ww]'));
   }else if((cmd==='echo'||cmd==='book'||cmd==='next')&&e.target.closest('.jr-journal')&&!source){
     source={kind:'journal',entry:e.target.closest('[data-ww]'),top:body.scrollTop};
     showReturn('手记');
   }else if(e.target.closest('.we-nav,.we-mobile-tabs')||cmd==='tab')forget();
   dismiss();
   if(cmd==='next')jump(value,true);
   if(cmd==='echo')jump('we-scene-echo');
   if(cmd==='direction')jump('we-expect-open');
   if(cmd==='sky')jump('canvas');
   if(cmd==='book'){
     const fill=value==='fill';
     jump(fill?'we-fill-details':'we-wa-panel');
     revealInBody(q('.we-pane[data-tab=book] .road-guide'));
     revealInBody(q(fill?'#we-book':'#we-wa-read'),true);
     q(fill?'#we-book':'#we-wa-read')?.focus?.({preventScroll:true});
   }
   if(cmd==='return-journal'){
     setTab('overview');body.scrollTop=0;
     q('.jr-bio h3')?.focus?.({preventScroll:true});
   }
   if(cmd==='tab'){
     setTab(value);body.scrollTop=0;
     if(value==='graph')q('[data-sub=actors]')?.click();
     syncMap();
   }
   if(cmd==='dest')jump(value,!!e.target.closest('.way-next'));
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
       for(const [order,name] of chapters)
         add(desktop,'voy-index voy-'+order,name);
       const safety=add(desktop,'voy-safety',b('dest:we-quick-safe',glyph('shield')+'<span>安全推荐</span>','voy-guard'));
       add(desktop,'leaf-direction',b('direction',glyph('mark')+'<span>世界期望</span>','voy-guard'));
       // Match DOM and keyboard order to the four groups in the compact directory.
       for(const [part,,,,items] of chapters){
         desktop.appendChild(desktop.querySelector('.voy-'+part));
         if(part==='tools')desktop.appendChild(safety);
         if(part==='world')desktop.appendChild(desktop.querySelector('.leaf-direction'));
         for(const [id] of items){
           const button=desktop.querySelector('.we-tab[data-tab="'+id+'"]');
           if(button)desktop.appendChild(button);
           if(id==='graph')desktop.appendChild(desktop.querySelector('.ww-star-slot'));
         }
       }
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
   const captionsById={
     'we-reflections-open':['wind','世界余响','看幕后 · 含剧透'],
     'we-expect-open':['pen','世界期望','写偏好或大纲']
   };
   const actions=hero.querySelector('.we-hero-actions');
   for(const [id,[k,n,hint]] of Object.entries(captionsById)){
     const el=q('#'+id);
     if(el)el.innerHTML=badge(k)+'<span><b>'+n+'</b><small>'+hint+'</small></span>';
   }
   const mode=q('#we-ooc-quick');
   if(sections.journal&&actions&&mode){
     const clock=add(actions,'way-clock',b('dest:timeline',badge('time')+'<span><b>剧情时间轴</b><small>查日期、改时间</small></span>','way-clock-btn'));
     actions.prepend(clock);
     const echo=add(actions,'leaf-echo',b('echo',badge('echo')+'<span><b>场景回响</b><small>给正文提供线索</small></span>','leaf-bell'));
     echo.querySelector('button').title='查看场景回响设置，只有合适的线索才会进入正文提示词';
     const bar=add(hero.closest('.jr-front'),'way-status','');
     bar.append(mode);
     bar.append(q('.we-hero-top'));
     const cover=hero.closest('.jr-front');
     cover.classList.add('leaf-cover');
     add(bar,'leaf-key',b('concepts','这四项怎么用？'+glyph('chevron'),'leaf-help'));
   }
   const header=(id,cls,content)=>{
     const el=q('#'+id);if(!el)return;
     const card=add(el,cls,content);
     el.firstElementChild?.after?.(card);
   };
   // Keep both draft owners and native buttons in the document. Navigation only
   // selects a view. The existing coordinators still own every submit and preview.
   const ribbon=(mark,title,sub)=>badge(mark)+'<span><strong>'+title+'</strong><small>'+sub+'</small></span>';
   const expectation=q('#we-expect-panel'),outline=q('#we-outline'),writer=q('#we-expect-edit-root');
   if(expectation&&outline&&writer){
     header('we-expect-panel','way-brief ink-start',
       '<div class="way-choice" role="group" aria-label="想怎样安排故事">'+
       b('write','<strong>写偏好</strong><small>想开店，偶尔冒险</small>','way-pick')+
       b('dest:we-outline','<strong>按大纲走</strong><small>第三天，在店里重逢</small>','way-pick')+'</div>');
     const icon=q('.we-expect-panel-head strong');
     if(icon)icon.innerHTML=badge('pen')+'世界期望';
     const picks=expectation.querySelectorAll('.way-pick');
     const switchPage=()=>{
       picks[0].setAttribute('aria-pressed',String(!outline.open));
       picks[1].setAttribute('aria-pressed',String(outline.open));
       writer.hidden=outline.open;
     };
     outline.addEventListener('toggle',switchPage);switchPage();
     const info=q('#we-expect-hint'),sample=info?.nextElementSibling;
     const desk=add(expectation,'ink-desk','');
     const sheet=add(desk,'ink-sheet','');
     const aside=add(desk,'ink-notes','<strong>这一档的约定</strong>','aside');
     sheet.append(writer,outline);
     aside.append(info);
     if(sample?.classList.contains('we-box')){
       const more=add(aside,'way-example','<summary>例子 · 想开面包店，世界会怎样回应？</summary>','details');
       more.append(sample);
     }
     aside.append(q('#we-expect-protection-summary'),q('.we-expect-panel-actions'));
     const smart=q('#we-expect-smart-wrap'),manual=q('#we-expect-manual-wrap');
     q('#we-expect-mode-smart').innerHTML='智能整理<small>确认发送后可能收费</small>';
     q('#we-expect-mode-manual').innerHTML='手动分类<small>本地添加 · 免费</small>';
     const line=(container,tip)=>{
       const t=add(container,'ink-tip',tip,'p');container.prepend(t);
     };
     line(smart,'把想做的、喜欢的、想避开的写在一起。选通道后先看发给模型的内容，整理完再决定是否采用。');
     line(manual,'想开店选「目标」，偶尔冒险选「偏好」，不接王命选「边界」。每次添加一条。');
     q('#we-expect-goto-policy').textContent='查看本档保护设置';
     const saved=q('#we-expect-items');
     const savedHeading=add(writer,'ink-saved','本档期望','strong');
     if(saved.before)saved.before(savedHeading);else writer.append(saved);
     q('#we-expect-raw').setAttribute('aria-label','想做的事、偏好与边界');
     q('#we-expect-manual-text').setAttribute('aria-label','手动填写一条期望');
     const gate=add(outline,'ink-gate',
       '<p>要把当前幕带入普通正文，需启用拦截和场景回响。打开设置不会改变开关。</p>'+
       '<div>'+b('inspect:guard','启用拦截<span class="ink-off">未开</span><span class="ink-on">已开</span>'+glyph('chevron'),'ink-guard')+
       b('dest:we-scene-echo','场景回响<span class="ink-off">未开</span><span class="ink-on">已开</span>'+glyph('chevron'),'ink-check-echo')+'</div>');
     q('#we-ol-preview').closest('.we-ol-body')?.firstElementChild?.after?.(gate);
   }
   const refs=q('#we-reflections-box');
   if(refs){
     const label=refs.querySelector('.we-ref-row strong');
     label.innerHTML=badge('wind')+'世界余响';
     const note=refs.querySelector('p');
     header('we-reflections-box','way-brief ink-look',
       '<div><strong>场外回顾 · 可能剧透</strong><p>你读到的事，角色未必知道。查看不会推进剧情。</p></div>'+
       b('dest:we-scene-echo','查看场景回响'+glyph('chevron'),'way-text'));
     note.textContent='只看当前分支，楼号是记录出处。查阅不调用模型。';
     const topics=[
       '重逢之前，他们经历了什么？','哪些变化能追溯到同一件事？',
       '有哪些已经确认的公开消息？','哪些人还没有相遇记录？','哪些说法还不能当真？'
     ];
     const scope=refs.querySelector('.we-ref-tabs'),search=q('#we-reflections-query');
     const intro=add(refs,'ink-question','','p');scope.after?.(intro);
     const clear=add(search.parentNode,'ink-reset','清空','button');clear.type='button';
     const sync=()=>{
       const i=Array.from(scope.children).findIndex(t=>t.getAttribute('aria-pressed')==='true');
       intro.textContent=topics[i]||topics[0];clear.hidden=!search.value;
     };
     search.parentNode.classList.add('ink-search');
     search.placeholder='在这一栏查人名或关键词';
     search.addEventListener('input',sync);
     search.addEventListener('search',()=>{if(!search.value)q('#we-reflections-search').click()});
     clear.addEventListener('click',()=>{
       search.value='';q('#we-reflections-search').click();sync();search.focus({preventScroll:true});
     });
     // Run after the native tab handler; it decides what the player may see.
     scope.addEventListener('click',sync);
     for(const k of ['open','close'])q('#we-reflections-'+k).addEventListener('click',()=>queueMicrotask(sync));
     sync();
   }
   const echo=q('#we-scene-echo')?.closest('label');
   if(echo){
     const zone=add(echo.parentNode,'ink-echo','<div class="ink-cap">'+
       ribbon('echo','场景回响','只给正文提供线索，不替角色决定反应。')+'</div>');
     echo.before?.(zone);zone.append(echo);
     echo.querySelector('.we-setting-title').textContent='遇到相关人物或地点时提示正文';
     echo.querySelector('.we-setting-desc').textContent='例如回到面包店时，知情的店主可能提起停航。无需额外调用模型，可能增加输入用量。';
     add(zone,'ink-echo-note',
       '<span>关闭后，已启用的大纲也无法向普通正文提供当前幕。</span>'+
       '<strong>拦截尚未开启，当前幕无法带入正文。</strong>');
     const feed=q('#we-feed')?.closest('label');
     if(feed){
       const line=add(feed.parentNode,'ink-digest','<strong>世界动态</strong>另行附上世界摘要。只想让人物自然提到线索，可以保留原设置。');
       feed.before?.(line);
     }
   }
   for(const pane of body.querySelectorAll('.we-pane')){
    const tab=pane.dataset.tab,meta=captions[tab];if(!meta)continue;
    const section=add(pane,'ww-heading','<div class="ww-heading-icon">'+(tabs.find(t=>t.id===tab)?.icon||'')+'</div><div><h3>'+meta[0]+'</h3><p>'+meta[1]+'</p></div>');
     const art=chapterArt(tab);
     if(art){section.classList.add('road-heading');add(section,'road-print',art)}
     if(tab==='sim'){
       const build=add(section.querySelector('h3').parentNode,'road-frame',glyph('guide')+'建立世界框架'+glyph('chevron'),'button');
       build.type='button';build.dataset.road='book/wa-panel';
       build.setAttribute('aria-label','从世界书建立或管理世界框架，返回时保留推进页');
     }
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
    reveal,refreshJournal:()=>journal?.refresh(),clearJournal:()=>{clearTimeout(anchorTimer);forget();route='start';dismiss();inner.textContent='';restore=null;journal?.clear();scrolls.clear()},
    home:()=>{journal?.clear();journal?.refresh();body.scrollTop=0},
    dispose:()=>{clearTimeout(anchorTimer);journal?.clear();shell.removeEventListener('click',click)}};
}
