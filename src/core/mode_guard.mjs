// src/core/mode_guard.mjs
// 场外/特殊模式侦测、数据库等辅助工具请求识别、正文提纯与套皮讲述者隔离。
// 纯函数模块，零外部依赖，供 interceptor / delta / simulate / backfill 复用。

export const STORY_WHITELIST_TAGS = Object.freeze([
  'content', 'maintext', 'main_content', 'gametxt', 'now_plot',
  'recorder_body', 'NARRATIVE', 'story', 'novel', '正文',
]);

export const PARALLEL_TAGS = Object.freeze([
  'meanwhile', 'NARRATIVE_parallel', 'parallel', 'offscreen',
]);

export const SNAPSHOT_TAGS = Object.freeze([
  'scene_card', 'erii_memo', 'summary',
]);

export const NOISE_BLACKLIST_TAGS = Object.freeze([
  'erii_draft', 'think', 'thinking', 'thought', 'acg_think',
  'recorder_thinking', 'gm_chain', 'analysis', 'Analysis', 'Chain_of_Thought',
  'erii_whisper', 'erii_theater', 'meow_FM', 'bts', 'ooc', 'OOC',
  'UpdateVariable', 'JSONPatch', 'tableEdit', 'options', 'branches',
  'disclaimer', 'Disclaimer', 'ta_plan', 'ep_delta', 'ta_graph_delta', 'graph_op',
  'recall', 'StatusBlock', 'Status_block',
  // v0.10.0 新增：创世回廊 / 命定黄昏等主流大卡噪音与数据块
  'draft', 'update', 'update_analysis', 'json_patch',
  'DiceCombat', 'DiceCheck', 'Initiative', 'CombatSnapshot', 'LootLog', 'ExperienceLog',
  'scene_time', 'recorder_after_format', 'item_info', 'tp', 'pic', 'bbi_image',
  'StatusPlaceHolderImpl', 'style', 'script',
  // v0.10.4 新增：柏宝书（ST-BaiBai-Book）时间与物品变量协议标签
  'bbs_start', 'bbs_end', 'bbs_items', 'bbs_vars',
]);

const GENERIC_NOISE_ROOT_RE = /(?:draft|think|thought|thinking|analysis|patch|update|variable|status|dice|loot|log|option|branch|format|meta|system|规则|指南|面板|变量|状态栏|属性|日志)/i;

function parseRegexLiteral(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (s.startsWith('/') && s.length > 2) {
    const lastSlash = s.lastIndexOf('/');
    if (lastSlash > 0) {
      const body = s.slice(1, lastSlash);
      const flags = s.slice(lastSlash + 1).replace(/[^gimsuvy]/g, '');
      try {
        return new RegExp(body, flags || 'g');
      } catch {
        return null;
      }
    }
  }
  try {
    return new RegExp(s, 'g');
  } catch {
    return null;
  }
}

/**
 * 借用 SillyTavern 中已启用且带 promptOnly 标记（且作用于 AI 输出 placement 包含 2）的清洗正则提纯文本。
 * 绝不引入非 promptOnly 的外观美化 HTML 正则，并内置崩溃/全删保护。
 */
export function applyPromptOnlyCleanupRegexes(text, regexScripts = []) {
  const src = String(text || '');
  if (!src || !Array.isArray(regexScripts) || !regexScripts.length) return src;
  let out = src;
  for (const item of regexScripts) {
    if (!item || item.disabled === true || item.promptOnly !== true) continue;
    if (Array.isArray(item.placement) && item.placement.length && !item.placement.includes(2)) continue;
    const re = parseRegexLiteral(item.findRegex);
    if (!re) continue;
    try {
      const rep = typeof item.replaceString === 'string' ? item.replaceString : '';
      const next = out.replace(re, rep);
      if (typeof next === 'string') out = next;
    } catch {
      // 单条坏正则不影响整体清洗
    }
  }
  // 防止极端配置把整楼洗空
  if (!out.trim() && src.trim()) return src;
  return out;
}

function escRegex(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTagBlockRegex(tagName) {
  const esc = escRegex(tagName);
  return new RegExp(`<${esc}(?:\\s[^>]*)?>([\\s\\S]*?)(?:<\\/${esc}\\s*>|$)`, 'gi');
}

function stripTagBlocks(text, tagNames) {
  let out = String(text || '');
  for (const tag of tagNames) {
    if (!tag) continue;
    const esc = escRegex(tag);
    // 禁止对中文标签用 \b（仅认 ASCII 词边界），统一 (?:\s[^>]*)?>
    const re = new RegExp(`\\s*<${esc}(?:\\s[^>]*)?>[\\s\\S]*?(?:<\\/${esc}\\s*>|$)`, 'gi');
    out = out.replace(re, '\n');
  }
  return out;
}

function extractTagContents(text, tagNames) {
  const hits = [];
  const src = String(text || '');
  for (const tag of tagNames) {
    const cleanTag = String(tag || '').trim();
    if (!cleanTag) continue;
    const re = buildTagBlockRegex(cleanTag);
    let m;
    while ((m = re.exec(src)) !== null) {
      const inner = String(m[1] || '').trim();
      if (inner) hits.push({ tag: cleanTag, text: inner });
    }
  }
  return hits;
}

function stripFencedCodeAndComments(s) {
  return String(s || '')
    .replace(/<style(?:\s[^>]*)?>[\s\S]*?(?:<\/style\s*>|$)/gi, '\n')
    .replace(/<script(?:\s[^>]*)?>[\s\S]*?(?:<\/script\s*>|$)/gi, '\n')
    .replace(/<!--[\s\S]*?-->/g, '\n')
    .replace(/```[a-zA-Z0-9_-]*\s*[\s\S]*?```/g, '\n');
}

function isDataOrHtmlShell(inner) {
  const raw = String(inner || '');
  if (raw.length < 20) return false;
  const noHtml = raw.replace(/<[^>]{1,220}>/g, '');
  const htmlChars = raw.length - noHtml.length;
  const trimmed = noHtml.trim();
  if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
    try {
      JSON.parse(trimmed);
      return true;
    } catch {
      // 继续走比例检查
    }
  }
  const DATA_LINE_RE = /^\s*(?:[{}\[\],]+|"[a-zA-Z0-9_.\-$]+"\s*:|[a-zA-Z0-9_.\-$\u4e00-\u9fa5]{1,32}\s*[:=]\s*[^，。！？\n]{0,80}[;{},]?$|\.[a-zA-Z0-9_-]+\s*\{|@[a-z-]+\s|\/*.*\*\/)/;
  let dataLineChars = 0;
  for (const line of noHtml.split(/\r?\n/)) {
    if (line.trim() && DATA_LINE_RE.test(line)) dataLineChars += line.length;
  }
  return (htmlChars + dataLineChars) / Math.max(1, raw.length) > 0.7;
}

function stripGenericAndDataBlocks(text, protectedTags) {
  let out = String(text || '');
  const tagBlockRe = /<([a-zA-Z0-9_\-\u4e00-\u9fa5]{2,48})(?:\s[^>]*)?>([\s\S]*?)<\/\1\s*>/g;
  for (let pass = 0; pass < 2; pass++) {
    let changed = false;
    out = out.replace(tagBlockRe, (full, tagName, inner) => {
      const kl = String(tagName || '').toLowerCase();
      if (protectedTags.has(kl)) return full;
      if (GENERIC_NOISE_ROOT_RE.test(tagName) || (inner.length >= 60 && isDataOrHtmlShell(inner))) {
        changed = true;
        return '\n';
      }
      return full;
    });
    if (!changed) break;
  }
  return out;
}

function cleanText(s) {
  return String(s || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]{1,220}>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function messageText(m) {
  if (!m) return '';
  if (typeof m.content === 'string') return m.content;
  if (typeof m.mes === 'string') return m.mes;
  if (Array.isArray(m.content)) {
    return m.content.map(p => (typeof p === 'string' ? p : (p?.text || ''))).join('');
  }
  return '';
}

const AUX_TYPES = new Set(['quiet', 'background', 'impersonate', 'summarize', 'summary', 'memory']);

const AUX_TASK_RE = /(?:STRUCTURED CONTINUITY ARCHIVE TASK|\[TRANS-AM BIG SUMMARY REQUEST\]|请(?:根据|依据)[^。\n]{0,30}(?:总结|提炼|生成纪要|更新表格|填表)|总结(?:当前|本|上述|最近)(?:楼层|剧情|对话)|(?:输出|返回|生成)\s*(?:<tableEdit>|表格编辑|表格更新|JSONPatch\s*表格)|TavernDB_ACU|ACU(?:填表|总结)|(?:剧情|记忆)纪要(?:总结|整理)|SQL\s*(?:更新|变更)脚本|只输出(?:表格|<tableEdit>|纪要))/i;

const BAIBAI_AUX_RE = /(?:【检查记录与最终结果输出协议】|【摘要撰写规则】|【压缩任务的事实整理与核查】|【摘要取舍：先信息，再叙述】|<\/nvwa_standalone_core>)/;

/**
 * 识别是否属于静默/后台总结/数据库（如 shujuku / ACU / 柏宝书）填表或摘要辅助工具请求。
 * 命中后世界引擎应 100% 透明放行（不遮罩、不改楼、不注入 <ep_delta>）。
 */
export function isAuxiliaryToolRequest({ type = '', eventData = null, messages = null } = {}) {
  const t = String(type || '').trim().toLowerCase();
  if (t && AUX_TYPES.has(t)) {
    return { isAux: true, reason: `aux:type=${t}` };
  }
  if (eventData?.quiet === true || eventData?.isQuiet === true) {
    return { isAux: true, reason: 'aux:quiet' };
  }
  if (Array.isArray(messages) && messages.length) {
    // 仅检查最后 2 条指令性消息（或仅 1~2 条时的系统提示），避免普通 RP 聊天里早期挂载了表格历史造成误判
    const tail = messages.slice(-2);
    const tailText = tail.map(messageText).join('\n');
    const hasRpUserWrapper = /<本轮用户输入>/.test(tailText);
    if (!hasRpUserWrapper && AUX_TASK_RE.test(tailText)) {
      return { isAux: true, reason: 'aux:database-or-summary' };
    }
    const headAndTail = messages.length <= 4 ? messages : [messages[0], ...tail];
    if(headAndTail.some(m=>/你是[“「]?千千结[”」]?的(?:剧情语义记录员|年度日期设定整理器|千事历史提取器|人物基础资料整理员|已存千事重判器|当前跟进复核器|双丝网人物状态记录员|召回|选材|时间推演)|你是一个世界动态生成器|qqj_v3_(?:recall|summary|cse)/i.test(messageText(m))))return {isAux:true,reason:'aux:memory'};
    const htText = headAndTail.map(messageText).join('\n');
    if (!(/<本轮用户输入>/.test(htText)) && BAIBAI_AUX_RE.test(htText)) {
      return { isAux: true, reason: 'aux:baibai-summary' };
    }
  }
  return { isAux: false, reason: '' };
}

const NON_STORY_PRESET_ID_RE = /^(?:destined-discussion-toggle|opt_mode_(?:chat|quick|forge|recap)|mode_(?:ooc|chat|recap|forge|quick))$/i;
// Match the switch itself, never mentions such as "开拷打时关闭" in ordinary prompts.
const NON_STORY_SWITCH = /^(?:(?:模式[·・:：\s]+)?(?:轻对话|闲聊|设定挖掘|剧情回顾|拷打(?:模式)?|场外(?:模式|讨论)?|讨论模式|OOC(?:模式)?)(?:[（(][^()（）]*[）)])?|AI对话[（(]拷打[^()（）]*[）)])$/iu;
function explicitOffstagePrompt(name,content) {
  const label=name.replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s·丨|]+/u,'').trim();
  if(NON_STORY_SWITCH.test(label))return true;
  // Some presets put the chat or summary command on an assistant entry.
  // A short RP reply or an empty summary slot must keep normal protection.
  const directive=content.slice(0,600);
  if(/^聊天模式[0-9]*$/u.test(label) && /别写什么故事|不写故事|不进行创作|本人上线直接聊/u.test(directive))return true;
  if(/^(?:分析[\/／])?助手模式$/u.test(label) && /以助手身份|停止输出正文|停止创作/u.test(directive))return true;
  if(/^(?:新摘要)?大总结(?:模式|助手|[-－].*)?$/u.test(label) &&
    /不再输出正文|不会进行创作|暂停小说创作|核心任务已更改.{0,12}总结/u.test(directive))return true;
  // Read directives, not a quoted example or a conditional in a long prompt.
  const start=content.trimStart().replace(/^(?:META\s*[:：]\s*)?(?:\{\{setvar::mode_contract::\s*)?/iu,'');
  return /^(?:【本轮输出模式[:：]\s*(?:闲聊|轻对话|设定挖掘|剧情回顾|场外|OOC|讨论模式)】|本轮不(?:推进剧情|写故事|创作)(?:[。，,、！\s]|$))/iu.test(start)
    || /^【暂停创作】\s*\**\s*(?:IMPORTANT!+\s*)?(?:暂停小说创作任务[，,]\s*)?进入分析模式/u.test(start);
}

// Only the selected turn may suspend masking. Logged discussion in an older
// floor, a quoted XML fragment or a memory block is not a mode switch.
export function isDiscussionRecord(text,extra) {
  if(extra?.destined_discussion?.mode==='discussion')return true;
  if(typeof text!=='string'||!text.includes('<')||!/<discussion_record>/iu.test(text))return false;
  const s=text.trim();
  return /^<discussion_record>/iu.test(s) && /<\/discussion_record>$/iu.test(s)
    && !/<\/?discussion_record>/iu.test(s.slice('<discussion_record>'.length,-'</discussion_record>'.length));
}
const USER_OOC_RE = /^\s*(?:[\[(（【]\s*OOC[\s\])）】:：]?|\/ooc\b|ooc\s*[:：]|场外\s*[:：]|拷打(?:一下|AI|模式)?\s*[:：]|(?:先|本轮)?(?:别写|不写|暂停)正文|(?:停止|暂停)推进剧情)/i;

// Remove complete auxiliary blocks before testing for a real story. An
// unclosed or nested block must not promote embedded examples to dialogue.
// Drafts sometimes mention an opening data tag without its closing tag.
// Studio and some presets put examples of the graph protocol in nested
// review blocks. Preserve actual final markup, drop incomplete draft tails.
export function finalMarkup(raw) {
  const s=String(raw||'');
  const stack=[];
  let out='',cursor=0;
  const tags=/<(\/?)(draft|review|critique|erii_draft|think|thinking|thought|acg_think|recorder_thinking|gm_chain|analysis)(?:\s[^>]*)?>/gi;
  for(const m of s.matchAll(tags)){
    const name=m[2].toLowerCase();
    if(!stack.length)out+=s.slice(cursor,m.index);
    if(m[1]){
      if(stack.length&&stack.at(-1)!==name)return out;
      stack.pop();
    }else if(!m[0].endsWith('/>'))stack.push(name);
    cursor=m.index+m[0].length;
  }
  return out+(stack.length?'':s.slice(cursor));
}
// Scope graph intake independently from the permissive JSON reader used by
// manual imports. Example blocks may be valid JSON and appear after the story.
export function graphMarkup(raw) {
  let text=finalMarkup(raw);
  if(!/<(?:ep_delta|ta_graph_delta|graph_op)\b/i.test(text))return text;
  // A fence INSIDE an actual graph may delimit its JSON. Remove only samples
  // surrounding graph tags, never the fence around the payload itself.
  const sample=/\x60{3}[\s\S]*?(?:\x60{3}|$)|~~~[\s\S]*?(?:~~~|$)|<!--[\s\S]*?(?:-->|$)|\x60[^\x60\r\n]*\x60|<(code|pre|example|examples|script|style|tableEdit|UpdateVariable|JSONPatch|ta_plan)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;
  text=text.replace(sample,part=>/<(?:ep_delta|ta_graph_delta|graph_op)\b/i.test(part)?'\n':part);
  const complete=/<(ep_delta|ta_graph_delta|graph_op)\b[^>]*>(?:(?!<(?:ep_delta|ta_graph_delta|graph_op)\b)[\s\S])*?<\/\1\s*>/gi;
  // Only take a complete tagged block. No recovery of a truncated tail or
  // selection of arbitrary JSON elsewhere in the narrative.
  const parts=[];
  let cursor=0;
  for(const m of text.matchAll(complete)){
    const gap=text.slice(cursor,m.index);
    if(/<(?:ep_delta|ta_graph_delta|graph_op)\b/i.test(gap))break;
    const example=/(?:格式示例|建图示例|示例|样例|example)\s*[：:]?\s*$/iu.test(gap.slice(-60));
    parts.push(gap,example?'\n':m[0]);
    cursor=m.index+m[0].length;
  }
  const tail=text.slice(cursor);
  const cut=tail.search(/<(?:ep_delta|ta_graph_delta|graph_op)\b/i);
  parts.push(cut<0?tail:tail.slice(0,cut));
  return parts.join('');
}

// Keep only a foreground time source. A fenced JSON payload is valid inside
// an ep_delta tag, while a code sample containing that tag is never evidence.
export function clockMarkup(finalText,customExcludeTags=[]){
  const text=String(finalText||'').replace(/<ep_delta>\s*```(?:json)?\s*({[\s\S]*?})\s*```\s*<\/ep_delta>/gi,
    (_,json)=>'<ep_delta>'+json+'</ep_delta>');
  const clean=stripFencedCodeAndComments(text).replace(/(?:```|<!--)[\s\S]*$/,'');
  const excluded=new Set([...NOISE_BLACKLIST_TAGS.filter(k=>k!=='ep_delta'),...SNAPSHOT_TAGS,...PARALLEL_TAGS,
    'WorldEvent','private_memory',...customExcludeTags].map(k=>k.toLowerCase()));
  const stack=[],parts=[];
  let cursor=0;
  for(const m of clean.matchAll(/<(\/?)([^\s<>/]+)(?:\s[^>]*)?>/gu)){
    const tag=m[2].toLowerCase();
    if(!excluded.has(tag))continue;
    if(!stack.length)parts.push(clean.slice(cursor,m.index));
    if(m[1]){if(stack.pop()!==tag)return ''}
    else if(!m[0].endsWith('/>'))stack.push(tag);
    cursor=m.index+m[0].length;
  }
  if(!stack.length)parts.push(clean.slice(cursor));
  return parts.join('\n');
}
// Foreground cues use the same protected markup boundaries as the clock.
// Keep rows in place: removing a row would extend recent-history windows.
export function selectionText(m,options={}){
  if(!m||m.is_system||m.extra?.is_hidden||m.extra?.world_engine_non_story||m.extra?.isSmallSys||
     m.extra?.tool_invocations?.length||['system','tool'].includes(m.role))return '';
  const source=String(m.mes??m.content??'');
  if(isDiscussionRecord(source,m.extra))return '';
  const raw=clockMarkup(finalMarkup(source).replace(/~~~[\s\S]*?(?:~~~|$)/gu,'\n'),['ep_delta','ta_graph_delta','graph_op','bbi_image',...(options.customExcludeTags||[])]);
  return extractStoryDigest(raw,{...options,includeParallel:false,includeSnapshot:false});
}
export function receiptText(raw) {
  const visible=graphMarkup(stripFencedCodeAndComments(raw));
  return stripTagBlocks(visible,['ep_delta']).trim();
}

// Both cadence modes reject structured payloads. Relaxation may unwrap
// unfamiliar presentation tags, never bypass protected or custom exclusions.
export function onlyPayload(text) {
  const s=cleanText(stripTagBlocks(stripFencedCodeAndComments(text),
    [...NOISE_BLACKLIST_TAGS,...SNAPSHOT_TAGS,'WorldEvent','draft','review','critique']));
  if(!s||s==='...'||s==='…')return true;
  if(/^[{\[]/.test(s)){
    try{JSON.parse(s);return true}catch{return /^(?:\{\s*"[^"]+"\s*:|\[\s*\{)/.test(s)}
  }
  return false;
}
export function relaxedStory(text,options={}) {
  if(onlyPayload(text)||isDataOnlyReply(text)||isNonStoryReply(text))return '';
  const body=options.promptOnlyRegexes?.length?applyPromptOnlyCleanupRegexes(text,options.promptOnlyRegexes):text;
  let s=stripTagBlocks(stripFencedCodeAndComments(body),[
    ...NOISE_BLACKLIST_TAGS,...SNAPSHOT_TAGS,...PARALLEL_TAGS,...(options.customExcludeTags||[]),
    'WorldEvent','draft','review','critique',
  ]);
  if(/<\/?[\w.-]*(?:analysis|think|draft|update|variable|command|log|status|system|meta|data|patch|规则|状态栏|审稿|变量|日志)\b/i.test(s))return '';
  s=cleanText(s);
  return s&&!onlyPayload(s)&&!isDataOrHtmlShell(s)&&/[\p{L}]/u.test(s)?s:'';
}

export function isDataOnlyReply(text) {
  const token=/<(\/?)(tableEdit|UpdateVariable|ep_delta|ta_graph_delta|graph_op|JSONPatch)(?:\s[^>]*)?>/gi;
  const stack=[];
  let outside='',end=0;
  for(const m of text.matchAll(token)){
    const key=m[2].toLowerCase();
    if(!stack.length) outside+=text.slice(end,m.index);
    if(!m[1]) stack.push(key);
    else if(stack.at(-1)===key) stack.pop();
    end=m.index+m[0].length;
  }
  if(!end) return !cleanText(text);
  if(!stack.length) outside+=text.slice(end);
  const visible=stripTagBlocks(stripFencedCodeAndComments(outside),[
    ...NOISE_BLACKLIST_TAGS, ...SNAPSHOT_TAGS, 'WorldEvent',
  ]);
  return !cleanText(visible);
}

function unwrapUserInput(raw) {
  const s = String(raw || '');
  // An inner example must not outrank ACU's own leading $8 field.
  if(s.trimStart().startsWith(acuHeader)){
    const input=s.trimStart().replace(/\r\n/g,'\n');
    if(input.startsWith(acuInputHead)){
      const end=input.indexOf('</本轮用户输入>',acuInputHead.length);
      return input.slice(acuInputHead.length,end<0?undefined:end).trim();
    }
  }
  const wrapped=s.match(/<Current round input>([\s\S]*?)<\/Current round input>/i);
  if(wrapped) {
    // Only drop the template's leading warning lines, never the user's later text.
    const lines=wrapped[1].trim().split(/\r?\n/);
    const first=lines.findIndex(line=>line.trim() && !/^\s*[（(]⚠[^\n]*[）)]\s*$/u.test(line));
    return first<0 ? '' : lines.slice(first).join('\n').trim();
  }
  const m = s.match(/<本轮用户输入>([\s\S]*?)<\/本轮用户输入>/);
  if (m) return m[1].trim();
  return s.replace(/<recall>[\s\S]*?<\/recall>/gi, '').trim();
}

// ACU 3.1.2 finalSystemDirective wraps $8, then appends a recall block.
// The exact ending matters: an arbitrary comment after a quoted example
// must not turn a discussion into a story or make an old floor recoverable.
const acuHeader='以下是用户的本轮输入：';
const acuInputHead=acuHeader+'\n<本轮用户输入>\n';
const acuInputTail=[
  '', '</本轮用户输入>', '',
  '以下输入的代码为既定事实记忆的对应索引编码，并已按时间距离分组。注意，请参考这些过去记忆保持剧情连续性，不在正文里直接引用编码，并自然融入对应的时间约束词：',
  '', '[时间约束词]',
  'now=刚刚|刚才|眼下|此刻|这会儿',
  'today=今天早些时候|今天稍早|白天的时候|今天',
  'days=这两天|这几天|近几天|前些天',
  'weeks=前阵子|这阵子|早些时候',
  'months=半个月前|上个月|之前|不久前|前些日子',
  'seasons=几个月前|小半年前|当时|那阵子|上次',
  'years=一年前|去年|前几年|这几年|几年前|那几年|好多个月前',
  'old=很久以前|过去|那阵子|早些时候|当时|上次',
  'unknown=有一次|曾经|某次|上次',
].join('\n');

// OMEGA 19.5 uses a literal OOC prefix for a request to narrate a scene.
// Parse only one complete director block, preserving surrounding player prose.
const omegaStart='[OOC电影级动作导演脚本：';
const omegaLead=/^(?:本轮核心互动对象为「[^「」\r\n]+」，|本轮为多角色同场互动（共 \d+ 位独立分工，请严格区分主导与承受立场），)?(?:叙事视角：[^。\r\n]+。)?请以极高密度的具体动作描写与细节反馈，精准落地以下全部内容：\r?\n/u;
function omegaScene(raw){
  const text=String(raw??'');
  if(!text.includes(omegaStart))return null;
  const outer=text.replace(/\r\n/g,'\n').trim().replace(/^<recall>[^<>]*<\/recall>|<recall>[^<>]*<\/recall>$/iu,'').trim();
  const acu=outer.startsWith(acuInputHead)&&outer.endsWith(acuInputTail);
  const value=acu ? outer.slice(acuInputHead.length,-acuInputTail.length).trim() : unwrapUserInput(outer);
  if(!acu&&outer!==value&&!/^<(本轮用户输入|Current round input)>(?:(?!<\/?(?:本轮用户输入|Current round input)>)[\s\S])*<\/\1>$/iu.test(outer))return null;
  if(/<\/?(?:本轮用户输入|Current round input|recall|discussion_record)>/iu.test(value))return null;
  const at=value.indexOf(omegaStart);
  if(at<0||at>0&&value[at-1]!=='\n')return null;
  const before=value.slice(0,at).trimEnd();
  const rest=value.slice(at+omegaStart.length);
  const head=omegaLead.exec(rest);
  if(!head||USER_OOC_RE.test(before)||/(?:[\[（(【]\s*OOC|\/ooc\b|场外[：:]|<\|命定_场外讨论\|>|暂停正文|不写正文|不推进剧情|仅讨论|只讨论|讨论模式)/iu.test(rest))return null;
  // Role lines can contain nested [stance] labels.
  let depth=1,end=0;
  for(;end<rest.length;end++){
    if(rest[end]==='[')depth++;
    if(rest[end]===']'&&--depth===0)break;
  }
  if(depth)return null;
  const body=rest.slice(head[0].length,end).trimStart();
  const valid=/^- (?:[^：\r\n]{1,72}：[^\s]|【角色[A-Z][^】\r\n]*】)/u.test(body)||
    /^【动作连招与多幕分镜链（严格依序拆解演出，严禁跳步合并）】：\r?\n第1幕：\S/u.test(body)||
    /^【逐幕单发锁定（第[1-9]\d*\/[1-9]\d*幕）】：本轮仅专注演透「[^\r\n]+」，/u.test(body)||
    /^【18\+ 实时肉体数值面板（[^）\r\n]+）】：[^\r\n]+｜/u.test(body);
  const after=rest.slice(end+1).trim();
  if(!valid||/[\[\]<>]/.test(after)||after.split('\n').some(line=>USER_OOC_RE.test(line)))return null;
  return {wrapped:acu&&at===0,story:[before,after].filter(Boolean).join('\n')};
}

// A previous classifier only rejected a valid ACU scene when it led the
// input. This identifies that shape, not permission to change saved flags.
export function isWrappedOmegaScene(raw){
  return omegaScene(raw)?.wrapped===true;
}

function offstageInput(raw){
  const value=unwrapUserInput(raw);
  if(USER_OOC_RE.test(value))return !omegaScene(raw);
  // Do not infer a new scene from an already wrapped input within $8.
  if(String(raw??'').trimStart().startsWith(acuHeader)){
    if(/^(?:<(?:本轮用户输入|Current round input)>|以下是用户的本轮输入：)/iu.test(value)){
      const inner=unwrapUserInput(value);
      return value.includes(omegaStart)||USER_OOC_RE.test(inner)||isDiscussionRecord(inner);
    }
    return isDiscussionRecord(value);
  }
  return false;
}

// Director instructions belong to the live prompt only. The corresponding
// assistant reply is still ordinary story evidence.
export function storyUserText(raw){
  return omegaScene(raw)?.story??String(raw??'');
}

/**
 * 读取当前激活预设中的已开启条目（兼容 SillyTavern promptManager / oai_settings 结构）。
 */
function enabledPresetPrompts(ctx) {
  const oai = ctx?.chatCompletionSettings || globalThis?.oai_settings || null;
  if (!oai || !Array.isArray(oai.prompts)) return [];
  const orderMap = new Map();
  if (Array.isArray(oai.prompt_order)) {
    // SillyTavern 中最后一个或默认激活字符的 prompt_order 映射
    const activeCharId = oai.prompt_order.find(x => String(x?.character_id) === '100001') || oai.prompt_order[oai.prompt_order.length - 1];
    const items = Array.isArray(activeCharId?.order) ? activeCharId.order : [];
    for (const item of items) {
      if (item?.identifier) orderMap.set(item.identifier, item.enabled === true);
    }
  }
  return oai.prompts.filter(p => {
    if (!p) return false;
    if (orderMap.has(p.identifier)) return orderMap.get(p.identifier) === true;
    return !orderMap.size && p.enabled === true;
  });
}

/**
 * 三层场外 / 非正文模式侦测：
 *   1. 手动开关（manualOoc: 'once' | 'on' | true）
 *   2. 当前激活预设输出模式（如《绘绘绘绘绘》4 种特殊模式：闲聊/轻对话/设定挖掘/剧情回顾）
 *   3. 本轮用户输入显式场外/拷打/OOC 指令
 */
export function detectNonStoryMode({ ctx = null, userInput = '', manualOoc = 'off' } = {}) {
  if (manualOoc === 'once' || manualOoc === 'on' || manualOoc === true) {
    return { isNonStory: true, reason: manualOoc === 'once' ? '手动场外免打扰（仅本轮）' : '手动场外免打扰（持续）' };
  }

  // 层 2：预设输出模式探测
  const enabledPrompts = enabledPresetPrompts(ctx);
  for (const p of enabledPrompts) {
    const id = String(p.identifier || '');
    const name = String(p.name || '');
    const content = String(p.content || '');
    if (NON_STORY_PRESET_ID_RE.test(id) || explicitOffstagePrompt(name,content)) {
      const label = name.replace(/^[\p{Emoji_Presentation}\s·]+/u, '').trim() || id;
      return { isNonStory: true, reason: `预设特殊模式（${label}）` };
    }
  }

  // 层 3：用户输入 OOC 探测
  const current=ctx?.chat?.at(-1);
  const live=current && !current.is_system && !current.extra?.is_hidden && !current.extra?.isSmallSys &&
    (current.is_user || current.role==='user') && !current.extra?.tool_invocations?.length;
  const raw=live ? messageText(current) : current ? '' : userInput;
  if (isDiscussionRecord(raw,live ? current.extra : null) ||
      (live && current.extra?.world_engine_non_story===true && USER_OOC_RE.test(unwrapUserInput(raw)))) {
    return {isNonStory:true,reason:'本轮讨论模式'};
  }
  if (offstageInput(raw)) {
    return { isNonStory: true, reason: '用户输入场外/拷打指令' };
  }

  return { isNonStory: false, reason: '' };
}

const NON_STORY_REPLY_RE = /(?:今天不走草稿本|本轮不推进剧情|转为场外回应|不过今天先不讲故事|这个档位看完要关掉|本轮不创作|不推进正文|先(?:和|跟)[^。\n]{1,16}商量一下——)/;

/**
 * 事后判断一条历史 AI 回复是否属于场外/拷打/假设讨论/剧情回顾楼层。
 */
export function isNonStoryReply(rawText, msgExtra = null, options = null) {
  if (msgExtra?.world_engine_non_story === true || isDiscussionRecord(rawText,msgExtra)) return true;
  const txt = String(rawText || '');
  if (!txt.trim()) return false;
  // During explicit recovery even a well-formed story may be an example
  // quoted in an offstage answer. Do not drop that admission with the wrapper.
  if(options?.reviewScene&&NON_STORY_REPLY_RE.test(txt))return true;
  const hasWhitelistStory = STORY_WHITELIST_TAGS.some(tag => {
    const re = new RegExp(`<${escRegex(tag)}(?:\\s[^>]*)?>`, 'i');
    return re.test(txt);
  });
  if (hasWhitelistStory) return false;
  // Old stories may quote a mode instruction. Only an opening cue
  // without a story wrapper can exclude such a floor during recovery.
  return options?.openingOnly ? txt.trimStart().search(NON_STORY_REPLY_RE)===0 : NON_STORY_REPLY_RE.test(txt);
}

/**
 * 判断一条历史用户消息是否属于明确的场外/拷打 AI/暂停正文输入。
 */
export function isNonStoryUserInput(rawText, msgExtra = null) {
  if (msgExtra?.world_engine_non_story === true || isDiscussionRecord(rawText,msgExtra)) return true;
  return offstageInput(rawText);
}

/**
 * 穿透思维链、样式壳与数据块，4 层漏斗提纯一条 AI 楼层的真实剧情摘要：
 *  1) 可选借用酒馆 promptOnly 正则预清洗；
 *  2) 优先抽出场景页眉、平行视角、状态快照与白名单正文标签；
 *  3) 清理 <style>/<script>/代码块、含噪音词根通用标签与 >70% 数据/HTML 壳未知容器；
 *  4) 清理明确黑名单标签及用户自定义排除标签。
 */
export function extractStoryDigest(rawText, options = {}) {
  const original = finalMarkup(rawText);
  if (!original.trim()) return '';

  const src = Array.isArray(options.promptOnlyRegexes) && options.promptOnlyRegexes.length
    ? applyPromptOnlyCleanupRegexes(original, options.promptOnlyRegexes)
    : original;

  const includeParallel = options.includeParallel !== false;
  const includeSnapshot = options.includeSnapshot !== false;
  const extraStoryTags = Array.isArray(options.customStoryTags)
    ? options.customStoryTags.map(t => String(t || '').trim()).filter(Boolean)
    : [];
  const customExcludeTags = Array.isArray(options.customExcludeTags)
    ? options.customExcludeTags.map(t => String(t || '').trim()).filter(Boolean)
    : [];
  const whitelist = [...STORY_WHITELIST_TAGS, ...extraStoryTags];
  const protectedTags = new Set([
    'recorder_output',
    ...whitelist,
    ...PARALLEL_TAGS,
    ...SNAPSHOT_TAGS,
  ].map(t => t.toLowerCase()));

  // Visual markup can outweigh the text in a tagged narrative.
  // Apply data and custom exclusions before removing any layout tags.
  const sceneHits = extractTagContents(src, ['scene_card']);
  const parallelHits = includeParallel ? extractTagContents(src, PARALLEL_TAGS) : [];
  const memoHits = includeSnapshot ? extractTagContents(src, ['erii_memo']) : [];

  // 层 3+4：剥离样式/脚本/代码块 -> 黑名单 & 自定义排除标签 -> 通用噪音词根 & 数据壳 -> 平行与快照块
  let cleaned = stripFencedCodeAndComments(src);
  cleaned = stripTagBlocks(cleaned, [
    ...NOISE_BLACKLIST_TAGS,
    ...customExcludeTags,
    ...PARALLEL_TAGS,
    ...SNAPSHOT_TAGS,
  ]);
  const hasStoryTag = whitelist.some(t=>new RegExp('<'+escRegex(t)+'(?:\\s[^>]*)?>','i').test(cleaned));
  if (hasStoryTag) cleaned = cleaned.replace(/<\/?(?:span|div|font|p|article|section|strong|em|b|i|br)(?:\s[^>]*)?\/?>/gi,' ');
  cleaned = stripGenericAndDataBlocks(cleaned, protectedTags);

  // 层 2：白名单正文优先（优先最内层正文标签，避免 <recorder_body>/<content> 包裹 <gametxt>/<now_plot> 时重复抽取）
  const innerWhitelist = whitelist.filter(t => t !== 'recorder_body');
  let storyHits = extractTagContents(cleaned, innerWhitelist);
  if (!storyHits.length && whitelist.includes('recorder_body')) {
    storyHits = extractTagContents(cleaned, ['recorder_body']);
  }
  if (storyHits.length > 1) {
    const matchedTags = [...new Set(storyHits.map(h => h.tag.toLowerCase()))];
    // 只有当外层标签里的其它白名单标签占比 >= 50% 时才视作包装外壳丢弃；否则保留外层（如 <content><story>第一章</story>三千字正文</content>），只去掉被包裹的短小标签
    const droppedIdx = new Set();
    for (let i = 0; i < storyHits.length; i++) {
      if (droppedIdx.has(i)) continue;
      const outer = storyHits[i];
      const outerTag = outer.tag.toLowerCase();
      const outerLen = Math.max(1, cleanText(outer.text).length);
      const containedIndices = [];
      let innerSum = 0;
      for (let j = 0; j < storyHits.length; j++) {
        if (i === j || droppedIdx.has(j)) continue;
        const innerTag = storyHits[j].tag.toLowerCase();
        if (innerTag === outerTag) continue;
        if (new RegExp(`<${escRegex(innerTag)}(?:\\s[^>]*)?>`, 'i').test(outer.text)) {
          containedIndices.push(j);
          innerSum += cleanText(storyHits[j].text).length;
        }
      }
      if (containedIndices.length) {
        if (innerSum >= outerLen * 0.5) {
          droppedIdx.add(i);
        } else {
          for (const j of containedIndices) droppedIdx.add(j);
        }
      }
    }
    const deduped = storyHits.filter((_, idx) => !droppedIdx.has(idx));
    if (deduped.length) storyHits = deduped;

    if (storyHits.length > 1) {
      const hasLongBody = storyHits.some(h => cleanText(h.text).length >= 120);
      if (hasLongBody) {
        const filtered = storyHits.filter(h => {
          if (h.tag.toLowerCase() !== 'story') return true;
          const t = cleanText(h.text);
          return !(t.length < 60 && /(?:剧情|第[一二三四五六七八九十0-9]+[幕章回])/.test(t));
        });
        if (filtered.length) storyHits = filtered;
      }
    }
  }
  let body = '';
  if (storyHits.length) {
    body = storyHits
      .map(h => {
        let inner = stripFencedCodeAndComments(h.text);
        inner = stripTagBlocks(inner, [...NOISE_BLACKLIST_TAGS, ...customExcludeTags]);
        inner = stripGenericAndDataBlocks(inner, protectedTags);
        return cleanText(inner);
      })
      .filter(Boolean)
      .join(' ');
  } else {
    body = cleanText(cleaned);
  }

  if (!body && !parallelHits.length && !memoHits.length) return '';

  const parts = [];
  if (sceneHits.length) {
    const sc = cleanText(sceneHits[0].text).slice(0, 90);
    if (sc) parts.push(`[场景] ${sc}`);
  }
  if (body) parts.push(body);
  if (parallelHits.length) {
    const mw = parallelHits.map(h => cleanText(h.text)).filter(Boolean).join(' ');
    if (mw) parts.push(`[平行视角/与此同时] ${mw.slice(0, 260)}`);
  }
  if (memoHits.length) {
    const mm = cleanText(memoHits[0].text);
    if (mm) parts.push(`[状态快照] ${mm.slice(0, 260)}`);
  }
  return parts.join('\n');
}
