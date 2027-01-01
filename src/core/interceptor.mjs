// src/core/interceptor.mjs
// 提示词拦截的纯逻辑部分：识别注入块、规划遮罩、按需改写。
// 不做任何 IO，方便离线测试。

import { knowledgeView } from './knowledge.mjs';
import { maskText, fieldVisibility } from './filter.mjs';
import { normalizeEntityName, lookupCanonical, markdownTables, splitHeaders, tableCells } from './normalize.mjs';
import { isHaroGeneratedMessage } from './haroBridge.mjs';
import { isBaiBaiBriefing, isBaiBaiTimeTagPrompt, splitBaiBaiBriefing } from './baibaiBridge.mjs';

/** 消息正文（不同版本字段不同） */
export function messageText(msg) {
  if (!msg) return '';
  if (typeof msg.mes === 'string') return msg.mes;
  if (typeof msg.content === 'string') return msg.content;
  return '';
}

function setMessageText(msg, text) {
  if (typeof msg.mes === 'string') msg.mes = text;
  else if (typeof msg.content === 'string') msg.content = text;
}

function isSystemMsg(msg) {
  return msg?.is_system === true || msg?.role === 'system';
}

function isUserMsg(msg) {
  return msg?.is_user === true || msg?.role === 'user';
}

function isOwnRuleMsg(msg) {
  return msg?.name === 'world-engine:graph-rule' || messageText(msg).startsWith('【本回合建图】');
}

function isWorldFeedMsg(msg) {
  return msg?.name === 'world-engine:world-feed' || messageText(msg).startsWith('【世界动态】');
}

function isSceneEchoMsg(msg) {
  return msg?.name === 'world-engine:scene-echo' || messageText(msg).startsWith('【在场动态回响】');
}

function normalizeActorList(actorIdOrIds) {
  if (typeof actorIdOrIds === 'string') return actorIdOrIds ? [actorIdOrIds] : [];
  if (Array.isArray(actorIdOrIds) || actorIdOrIds instanceof Set) {
    return [...new Set([...actorIdOrIds].filter(id => typeof id === 'string' && id))];
  }
  return [];
}

/**
 * 挑出「注入块」（兼容 ST 原始 chat 数组与 OpenAI ChatCompletion 消息数组）。
 * mode: 'system'（只看 system）/ 'tag'（只看标签命中）/ 'both'
 * 返回 [{ index, text, reason, tag }]
 */
export function collectInjectedMessages(chat, options = {}) {
  const mode = options.mode || (options.onlySystem === false ? 'tag' : 'system');
  const tagPatterns = Array.isArray(options.tagPatterns) ? options.tagPatterns.filter(Boolean) : [];
  const maskWorldFeed = options.maskWorldFeed !== false;
  const maskTaggedOnly = options.maskTaggedOnly === true;
  const skipHaroPrompts = options.skipHaroPrompts !== false;
  const maskBaiBaiBriefings = options.maskBaiBaiBriefings !== false;

  const out = [];
  if (!Array.isArray(chat)) return out;

  chat.forEach((msg, index) => {
    const text = messageText(msg);
    if (!text || staticRule(msg)) return;
    if (isOwnRuleMsg(msg)) return;
    if (isSceneEchoMsg(msg)) return;
    if (isBaiBaiTimeTagPrompt(text)) return;
    if (skipHaroPrompts && isHaroGeneratedMessage(text)) return;
    if (!maskWorldFeed && isWorldFeedMsg(msg)) return;

    const isBaiBai = maskBaiBaiBriefings && isBaiBaiBriefing(text);
    if (!skipHaroPrompts && isSystemMsg(msg) && /<(?:epistemic_long_term_memory|private_memory|narrator_memory)\b[^<>]*>/i.test(text)) {
      out.push({ index, text, reason: 'haro_memory', tag: null });
      return;
    }
    const matchedTag = tagPatterns.find(t => text.includes(t)) || null;
    if (maskTaggedOnly) {
      if (maskWorldFeed && isWorldFeedMsg(msg)) {
        out.push({ index, text, reason: 'world_feed', tag: null });
        return;
      }
      if (isBaiBai) {
        out.push({ index, text, reason: 'baibai_briefing', tag: null });
        return;
      }
      const sysOk = mode === 'system' ? isSystemMsg(msg) : true;
      if (sysOk && matchedTag) {
        out.push({ index, text, reason: `tag:${matchedTag}`, tag: matchedTag });
      }
      return;
    }

    if (isBaiBai) {
      out.push({ index, text, reason: 'baibai_briefing', tag: null });
      return;
    }

    const wantSystem = mode === 'system' || mode === 'both';
    const wantTag = mode === 'tag' || mode === 'both';

    if (wantSystem && isSystemMsg(msg)) {
      out.push({ index, text, reason: 'is_system', tag: matchedTag });
      return;
    }
    if (wantTag && matchedTag) {
      out.push({ index, text, reason: `tag:${matchedTag}`, tag: matchedTag });
    }
  });

  return out;
}

/**
 * 把文本按 <tag>…</tag> 切开，只遮中间正文，保留标签外壳。
 * 找不到配对闭合标签时，遮到文末。
 */
export function splitByTag(text, tag) {
  if (!tag) return null;
  const open = String(tag);
  const close = open.replace('<', '</');
  const i = text.indexOf(open);
  if (i < 0) return null;
  const bodyStart = i + open.length;
  const j = text.indexOf(close, bodyStart);
  const bodyEnd = j < 0 ? text.length : j;
  return {
    head: text.slice(0, bodyStart),
    body: text.slice(bodyStart, bodyEnd),
    tail: text.slice(bodyEnd),
  };
}

const staticRule = msg => /^(?:charDescription|charPersonality|scenario|personaDescription|dialogueExamples|main|jailbreak|nsfw|preset|example(?:_assistant|_user)?|character_card)$/i.test(msg?.identifier || msg?.name || '');
const exampleLine = (text, pos) => /示例|样例|范例|占位符|格式要求|写作示范/.test(text.slice(text.lastIndexOf('\n',pos-1)+1,pos));

// Process each recognized body, not the surrounding preset. Cell positions
// were handled before this pass, so never replace a whole Markdown row.
export function maskByTags(state, text, actorIdOrIds, tagPatterns = [], options = {}) {
  const list = tagPatterns.filter(t=>typeof t==='string' && t.startsWith('<'));
  const masked=[];
  const stats={sentences:0,common:0,unmatched:0,restricted:0};
  let current=String(text||''), matched=false;
  function mask(body, identifiedMemory) {
    const cfg={...options,identifiedMemory};
    const lines=body.split(/(\r?\n)/);
    return lines.map(line=>{
      if(!line.trim() || line.trimStart().startsWith('|'))return line;
      return line.split(/(<\/?[\p{L}\p{N}_-]+>)/gu).map(part=>{
        if(!part.trim()||/^<\/?[\p{L}\p{N}_-]+>$/u.test(part))return part;
        const res=maskText(state,part,actorIdOrIds,cfg);
        masked.push(...res.masked);
        if(res.stats){stats.sentences+=res.stats.sentences;stats.common+=res.stats.common;stats.unmatched+=res.stats.unmatched;stats.restricted+=res.stats.restricted;}
        return identifiedMemory&&options.correct?options.correct(res.text):res.text;
      }).join('');
    }).join('');
  }
  // A Haro block may share a system message with another memory source.
  // Only its body is memory. Preserve attributes, adjacent text and delimiters.
  if (options.skipHaroPrompts === false) {
    current=current.replace(/(<(epistemic_long_term_memory|private_memory|narrator_memory)\b[^<>]*>)([\s\S]*?)(<\/\2\s*>|$)/gi,
      (all,head,_kind,body,tail,at)=>{
        matched=true;
        return exampleLine(current,at) ? all : head+mask(body,true)+tail;
      });
  }
  // A host may join the historical and current briefings into one message.
  if (isBaiBaiBriefing(current)) {
    let tail=current, out='';
    while(isBaiBaiBriefing(tail)){
      const sp=splitBaiBaiBriefing(tail);
      if(!sp || sp.tail.length>=tail.length)break;
      out+=sp.head+mask(sp.body,true);
      tail=sp.tail;
      matched=true;
    }
    current=out+tail;
  }
  for (const open of list) {
    const close = open.replace('<', '</');
    if (!current.includes(open)) continue;
    let out='',pos=0;
    while(pos<current.length){
      const i=current.indexOf(open,pos);
      if(i<0)break;
      matched=true;
      const start=i+open.length, end=current.indexOf(close,start);
      const stop=end<0?current.length:end;
      const body=current.slice(start,stop);
      out+=current.slice(pos,start)+(exampleLine(current,i)?body:mask(body,true));
      pos=stop;
    }
    current=out+current.slice(pos);
  }
  return {text:matched?current:mask(current,false),masked,stats};
}

/** 把消息正文换成「不在场」占位 */
const ABSENT_TOKEN = '〔不在场〕';

/**
 * 近楼改写：判断发言角色（或视角集合）在某楼是否在场，不在场就把该楼发送副本替换成占位。
 * 只在「该楼已经建过图」时才判断；没建图的楼层一律保守放行。
 */
export function planFloorMask(state, chat, actorIdOrIds, options = {}) {
  const apply = options.apply === true;
  const speakerName = options.speakerName || '';
  const skipSpeakerNameMatch = options.skipSpeakerNameMatch === true;
  const actorIds = normalizeActorList(actorIdOrIds);
  const facts = state?.facts || [];
  const grants = state?.grants || [];
  const blocks = [];

  if (!actorIds.length || !Array.isArray(chat) || !facts.length || !grants.length) return blocks;
  const knowledge = options.view || knowledgeView(state, options.throughFloor);

  for (let i = 0; i < chat.length; i++) {
    const m = chat[i];
    if (!m || isSystemMsg(m) || isUserMsg(m)) continue;    // 只处理 AI 剧情楼
    const ownMessage = !skipSpeakerNameMatch && speakerName && m.name === speakerName;

    const floorFacts = facts.filter(f => f.floor === i && f.origin !== 'sim');
    if (!floorFacts.length) continue;                       // 该楼没建图 → 放行

    const factIds = new Set(floorFacts.map(f => f.id));
    const recorded = grants.filter(g => factIds.has(g.factId));
    if (!recorded.length) continue;
    // A report about an earlier scene does not make its recipient an eyewitness.
    const present = recorded.some(g => {
      if(!actorIds.includes(g.actorId) || (g.sourceType!=='ACTOR' && g.sourceType!=='WITNESS'))return false;
      const view=knowledge.forGrant(g);
      return view && (view.original || g.requiresReport);
    });
    const text = messageText(m);
    const safe = present || ownMessage ? knowledge.redact(text, actorIds, floorFacts) : ABSENT_TOKEN;
    if (safe === text) continue;
    blocks.push({
      index: i,
      reason: 'floor:not-present',
      originalLength: text.length,
      maskedCount: 1,
      masked: [],
      changed: true,
    });
    if (apply) setMessageText(m, safe);
  }
  return blocks;
}

// Locations exist only for this request. Ordinary memory snapshots need a
// unique fragment. An active SYSTEM lock can be repeated by the preset.
function locateSources(chat, options, blocks, pending, split) {
  const sources=new Set((options.memorySources||[]).filter(v=>typeof v==='string'&&v.trim().length>=2));
  const systemSources=options.omegaLocks?.size?new Set([...sources,...options.omegaLocks]):sources;
  const locations=new Map(), suppliedAt=new Map(), systemLines=new Set();
  for (let i=0;i<chat.length;i++) {
    const msg=chat[i], body=messageText(msg);
    if (!body || staticRule(msg) || isOwnRuleMsg(msg) || isSceneEchoMsg(msg) || isWorldFeedMsg(msg) ||
        isBaiBaiTimeTagPrompt(body) || (options.skipHaroPrompts!==false && isHaroGeneratedMessage(body)))continue;
    if (isSystemMsg(msg))systemLines.add(i);
    else {
      if(!isUserMsg(msg) || !options.liveInput || body===options.liveInput)continue;
      if(split.get(body.trim()))suppliedAt.set(i,[{i,at:0,value:body}]);
    }
    for(const value of (systemLines.has(i)&&!isUserMsg(msg)?systemSources:sources)){
      const lock=systemLines.has(i)&&!isUserMsg(msg)&&options.omegaLocks?.has(value);
      if(lock&&!sources.has(value)){
        if(typeof value!=='string'||value.trim().length<4)continue;
        // Repeated, independently matched copies are all covered. Do not
        // promote a user quote or touch adjacent text in a merged message.
        for(let at=body.indexOf(value);at>=0;at=body.indexOf(value,at+value.length)){
          if(exampleLine(body,at)||/^\w/.test(value)&&/\w/.test(body[at-1]||'')||
             /\w$/.test(value)&&/\w/.test(body[at+value.length]||''))continue;
          if(!suppliedAt.has(i))suppliedAt.set(i,[]);
          suppliedAt.get(i).push({i,at,value,lock:true});
        }
        continue;
      }
      const at=body.indexOf(value);
      if(at<0 || exampleLine(body,at) || /[\uD800-\uDBFF]$/.test(value) || /^[\uDC00-\uDFFF]/.test(value))continue;
      if(/^\w/.test(value) && /\w/.test(body[at-1]||'') ||
         /\w$/.test(value) && /\w/.test(body[at+value.length]||''))continue;
      if(!locations.has(value))locations.set(value,[]);
      const hits=locations.get(value);
      hits.push({i,at,value});
      if(at!==body.lastIndexOf(value))hits.push({i,at:body.lastIndexOf(value),value});
    }
  }
  for(const hits of locations.values()){
    if(hits.length!==1){
      pending.push(...hits);
      blocks.push({index:-1,reason:'memory:ambiguous',originalLength:0,maskedCount:0,changed:false,uncertain:true});
      continue;
    }
    const hit=hits[0];
    if(!suppliedAt.has(hit.i))suppliedAt.set(hit.i,[]);
    if(!suppliedAt.get(hit.i).some(p=>p.value===hit.value))suppliedAt.get(hit.i).push(hit);
  }
  return {systemLines,suppliedAt};
}

// A detached, headerless chronicle can still have an unambiguous schema.
// Recognize the export shape only inside an intact recall section. Neither
// the index nor the date conveys entitlement to a fact.
function chronicleRows(body) {
  const starts=new Set();
  for(const group of body.matchAll(/<记忆回溯>([\s\S]*?)<\/记忆回溯>/gu)){
    const rows=[];
    let valid=true;
    for(const line of group[1].matchAll(/[^\r\n]+/g)){
      const text=line[0].trim();
      if(!text || /^#{1,6}\s*纪要表$/u.test(text))continue;
      const cells=tableCells(line[0]);
      if(!text.endsWith('|') || cells.length!==3 || !/^AM[0-9]{4,}$/u.test(cells[0].value) ||
         !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2} ~ \d{4}-\d{2}-\d{2} \d{2}:\d{2}$/u.test(cells[1].value) ||
         !cells[2].value || /[<>]/u.test(cells[2].value)){valid=false;break}
      rows.push(group.index+'<记忆回溯>'.length+line.index);
    }
    if(valid)for(const start of rows)starts.add(start);
  }
  return starts;
}

function projectTables(state,chat,ids,options,view,{systemLines,suppliedAt},split,add){
  let fields, detachedFields, adjacent;
  for (let i=0;i<chat.length;i++) {
    const body=messageText(chat[i]), hits=suppliedAt.get(i)||[];
    const previous=adjacent;
    adjacent=null;
    const system=systemLines.has(i);
    if((!system&&!hits.length)|| !body.includes('|'))continue;
    const inRange=(start,end)=>system||hits.some(p=>start>=p.at&&end<=p.at+p.value.length);
    const handled=new Set();
    function project(headers,cells,inferred=false) {
      const visible=inferred
        ? (detachedFields ||= fieldVisibility(state,ids,view,{detached:true}))
        : (fields ||= fieldVisibility(state,ids,view));
      const safe=visible(headers,cells,options.detailFor?.(headers,cells));
      if(options.correct)headers.forEach((header,j)=>{
        if(/纪要|概览|摘要|经历|叙述|事件|剧情|记录/u.test(header)&&safe[j])safe[j]=options.correct(safe[j]);
      });
      cells.forEach(({value,start,end},j)=>{
        if(safe[j]!==value)add(i,start,body.slice(start,end),safe[j],'memory:cell');
      });
    }
    const tables=markdownTables(body,split.has(body.trim())?split.get(body.trim()):previous);
    for(const table of tables){
      const {headers,title,rows}=table;
      if(!rows.length && system && tables.length===1 && /(?:角色|人物|主角|纪要|概要|索引)/.test(title)
          && /[-:| \t]+\s*$/.test(body))adjacent=table;
      for(const row of rows){
        handled.add(row.start);
        if(!inRange(row.start,row.end)||/示例|范例|格式要求|样例|写作/.test(title))continue;
        project(headers,row.cells);
      }
    }
    const tagged=/<(?:记忆回溯|已发生的事件概览)>/.test(body);
    const detached=tagged&&system?chronicleRows(body):null;
    for(const match of body.matchAll(/^[ \t]*\|[^\r\n]+/gm)){
      if(handled.has(match.index))continue;
      const cells=tableCells(match[0],match.index);
      const supplied=split.get(match[0].trim())?.headers;
      const headers=supplied ?? (detached?.has(match.index)?['编码索引','时间跨度','纪要']:null);
      if(headers?.length===cells.length && inRange(match.index,match.index+match[0].length)){
        project(headers,cells,!supplied);
        continue;
      }
      for(const cell of cells){
        if(!cell.value || !inRange(cell.start,cell.end))continue;
        const safe=tagged?maskText(state,cell.value,ids,{...options,view,identifiedMemory:true}).text:view.redact(cell.value,ids);
        if(safe!==cell.value||tagged&&options.correct)add(i,cell.start,body.slice(cell.start,cell.end),tagged&&options.correct?options.correct(safe):safe,'memory:cell');
      }
    }
  }
}

function projectFragments(state, chat, ids, options, blocks, pending) {
  const view=options.view, replacements=new Map();
  function add(i,at,value,visible,reason) {
    if (value===visible) return;
    const list=replacements.get(i)||[];
    list.push({at,end:at+value.length,visible,reason});
    replacements.set(i,list);
  }
  const split=splitHeaders(options.tableSources||[]);
  const scope=locateSources(chat,options,blocks,pending,split);
  const {systemLines,suppliedAt}=scope;
  projectTables(state,chat,ids,options,view,scope,split,add);
  for(const [i,parts] of suppliedAt){
    for(const {at,value,lock} of parts) {
      if (parts.some(p=>(p.at!==at || p.value!==value) && p.at<at+value.length && at<p.at+p.value.length)) {
        pending.push({i,value});
        blocks.push({index:i,reason:'memory:overlap',originalLength:0,maskedCount:0,uncertain:true,changed:false});
        continue;
      }
      // Offset each non-table line independently so a snapshot can never
      // overwrite a more specific cell edit in the same source text.
      for (const m of value.matchAll(/[^\r\n]+/g)){
        if(m[0].trimStart().startsWith('|'))continue;
        const visible=m[0].split(/(<[^>\n]*>)/g).map(part=>{
          if(!part.trim()||part.startsWith('<'))return part;
          const mask=text=>maskText(state,view.redact(text,ids),ids,{...options,view,identifiedMemory:true}).text;
          if(!lock)return mask(part);
          // A single lock can contain several unrelated fields. Keep their
          // separators and avoid removing neighbours of a protected detail.
          return view.redact(part,ids).split(/([｜‖；])/u).map((v,i)=>i%2||!v.trim()?v:mask(v)).join('');
        }).join('');
        add(i,at+m.index,m[0],options.correct?options.correct(visible):visible,lock?'memory:omega':'memory:snapshot');
      }
    }
  }
  // Unlabelled, merged system text: accept only a complete, distinct, recorded
  // private sentence on its own line. No keyword substitution in general prose.
  const candidates=new Set();
  for(const f of state.facts||[]){
    if(!f.isSecret&&!f.requiresAbilities?.length)continue;
    const raw=String(f.content||'').trim().replace(/[。！？.!?]+$/u,'');
    if(raw.length<4 || view.shared(ids,f.id)?.original)continue;
    candidates.add(raw);
  }
  // Index the starts of whole private assertions. An inline quote must be
  // individually locatable; names and approximate matches are not used here.
  const byPrefix=new Map();
  for (const raw of candidates) {
    if (raw.length < 6) continue;
    const key=raw.slice(0,4);
    if (!byPrefix.has(key)) byPrefix.set(key,[]);
    byPrefix.get(key).push(raw);
  }
  const factsByWords=new Set();
  for (const g of state.grants || []) {
    if (typeof g.distortedContent !== 'string') continue;
    const words=g.distortedContent.trim().replace(/[。！？.!?]+$/u,'');
    if(words.length>=4)factsByWords.add(words);
  }
  // Without a reliable floor number, bind only a full, current assistant
  // message. Other rows require two independently verified clauses.
  const template=/示例|样例|举例|例如|占位符|标题|写作|格式要求|角色设定|提示词|文字风格|\{\{/u;
  if(options.promptReady && options.maskHistory!==false){
    const history=new Map();
    (options.history||[]).forEach((m,floor)=>{
      if(!m||isUserMsg(m)||isSystemMsg(m)||(m.role&&m.role!=='assistant')||staticRule(m))return;
      const raw=messageText(m);
      history.set(raw,history.has(raw)?-1:floor);
    });
    for(const [i,m] of chat.entries()){
      if(m?.role!=='assistant' || staticRule(m) || m.tool_calls || m.tool_call_id || m.is_user)continue;
      const t=messageText(m);
      if(!t || isOwnRuleMsg(m) || isSceneEchoMsg(m) || isWorldFeedMsg(m) ||
        (options.skipHaroPrompts!==false && isHaroGeneratedMessage(t)))continue;
      if(history.has(t)){
        const safe=view.redact(t,ids);
        add(i,0,t,options.correct?options.correct(safe,history.get(t)):safe,'memory:history');
      }
      else if(!template.test(t)){
        const mixed=view.project(t,ids,null,{mixedOnly:true});
        if(mixed)add(i,0,t,mixed.text,'memory:clauses');
      }
    }
  }
  for (const i of systemLines){
    const body=messageText(chat[i]);
    for(const line of body.matchAll(/[^\r\n]+/g)){
      if(line[0].trimStart().startsWith('|'))continue;
      const raw=line[0].trim().replace(/[。！？.!?]+$/u,'');
      const prose=!/[<>]/.test(line[0]) && !template.test(line[0]);
      if(prose){
        const projection=view.project(line[0],ids,null,{mixedOnly:true});
        if(projection){add(i,line.index,line[0],projection.text,'memory:clauses');continue}
      }
      if(!candidates.has(raw)&&(!factsByWords.has(raw)||view.redact(raw,ids)===raw)){
        // External personal ledgers may survive without a plugin-specific API.
        // Only inspect recognisable rows. Preserve the surrounding worldbook.
        if(/^\s*[·•-]?\s*#\d+层\s*\[/.test(line[0]) && /①亲历|②告知|③推断/.test(line[0])) {
          const ambiguous=/[；;]\s*(?:合理推断|个人猜测|卡面定义|告知获得|不知信息)\s*[：:]/.test(line[0]);
          const value = ambiguous ? '〔个人记录字段混排，待核〕' : view.redact(line[0],ids);
          add(i,line.index,line[0],value,ambiguous?'memory:fields':'memory:ledger');
        }
        // Retain example, template and formatting lines, including when a
        // character name shares the same keywords. Only redact the matching
        // private clause. Never replace all occurrences in the original text.
        else if (byPrefix.size && prose) {
          const body=line[0];
          for (let k=0;k<=body.length-6;k++) {
            const choices=byPrefix.get(body.slice(k,k+4));
            if (!choices)continue;
            const hit=choices.filter(words=>body.startsWith(words,k)).sort((a,b)=>b.length-a.length)[0];
            if(!hit)continue;
            const right=body[k+hit.length]||'';
            if (right && !/[\s，。；、！？,.!?;“”‘’「」『』（）()]/u.test(right))continue;
            add(i,line.index+k,hit,'〔未获知〕','memory:clause');
            k+=hit.length-1;
          }
        }
        continue;
      }
      const at=line.index+line[0].indexOf(raw);
      add(i,at,raw,'〔未获知〕','memory:exact');
    }
  }
  for(const [index,list] of replacements){
    let visible=messageText(chat[index]),end=visible.length;
    for(const hit of list.sort((a,b)=>b.end-a.end || a.at-b.at)){
      if(hit.end>end)continue;
      visible=visible.slice(0,hit.at)+hit.visible+visible.slice(hit.end);
      end=hit.at;
      blocks.push({index,reason:hit.reason,originalLength:hit.end-hit.at,maskedCount:1,changed:true});
    }
    setMessageText(chat[index],visible);
  }
  return replacements.size>0;
}

export function planMask(state, chat, actorIdOrIds, options = {}) {
  const apply = options.apply === true;
  if (!Array.isArray(chat) || !normalizeActorList(actorIdOrIds).length)
    return {blocks:[],changed:false,applied:false,candidateCount:0,stats:{sentences:0,common:0,unmatched:0,restricted:0}};
  const tagPatterns = Array.isArray(options.tagPatterns) ? options.tagPatterns.filter(Boolean) : [];
  if(tagPatterns.includes('<记忆回溯>') && !tagPatterns.includes('<已发生的事件概览>'))tagPatterns.push('<已发生的事件概览>');
  options={...options,tagPatterns,view:knowledgeView(state,options.throughFloor)};
  const blocks=[],pending=[];
  const stats={sentences:0,common:0,unmatched:0,restricted:0};
  let changed = false;

  // ① 近楼不在场改写（必须在注入新规则前按原楼层索引执行）
  if (options.maskAbsentFloors) {
    for (const b of planFloorMask(state, chat, actorIdOrIds, {
      apply,
      speakerName: options.speakerName, view: options.view,
      skipSpeakerNameMatch: options.skipSpeakerNameMatch,
    })) {
      blocks.push(b);
      changed = true;
    }
  }

  // Isolate a dry run from callers and always operate on the text selected
  // by the preceding stage, never on a stale snapshot of the same message.
  const working=chat.map(m=>m&&typeof m==='object'?{...m}:m);
  const ids=normalizeActorList(actorIdOrIds);
  if(projectFragments(state,working,ids,options,blocks,pending))changed=true;
  const candidates=collectInjectedMessages(working,options).filter(c=>
    !isUserMsg(working[c.index]) || !options.liveInput || c.text !== options.liveInput);
  const hasRestricted=state.facts.some(f=>f.isSecret||f.requiresAbilities?.length);
  // ② 注入块逐句遮罩
  for (const c of candidates) {
    const patterns = c.tag ? [c.tag, ...tagPatterns.filter(t => t !== c.tag)] : tagPatterns;
    const res = maskByTags(state, c.text, actorIdOrIds, patterns, options);
    const nextText = res.text;
    const didChange = nextText !== c.text;
    if (res.stats) {
      stats.sentences += res.stats.sentences;
      stats.common += res.stats.common;
      stats.unmatched += res.stats.unmatched;
      stats.restricted += res.stats.restricted;
    }

    blocks.push({
      index: c.index,
      reason: c.reason,
      tag: c.tag || null,
      // A clean exact-match scan is not evidence that a paraphrase is safe.
      ...(hasRestricted && c.tag ? {partialCoverage:true} : {}),
      originalLength: c.text.length,
      maskedCount: res.masked.length,
      ...(res.stats ? { stats: res.stats } : {}),
      masked: [],
      changed: didChange,
    });

    if (didChange) {
      changed = true;
      setMessageText(working[c.index], nextText);
    }
  }

  // Other passes may have safely covered an ambiguous snapshot. Only flag
  // actual residual private text, never a coincidental keyword or public copy.
  const residual=pending.filter(({i,value})=>messageText(working[i]).includes(value) &&
    options.view.redact(value,ids)!==value).map(p=>p.i);
  if(apply)for(let i=0;i<working.length;i++){
    if(messageText(working[i])!==messageText(chat[i]))setMessageText(chat[i],messageText(working[i]));
  }
  return {
    blocks,
    unresolvedPrivate:residual.length>0, residual,
    changed,
    applied: apply && changed,
    candidateCount: new Set(blocks.filter(b=>b.index>=0).map(b=>b.index)).size,
    stats,
  };
}

/**
 * 阶段二（CHAT_COMPLETION_PROMPT_READY）：对最终发送给模型的消息数组做逐句遮罩。
 * 自动识别 system 消息（含世界书/数据库注入块）与匹配标签块，跳过插件自身建图规则。
 */
// A hand-off to another memory provider is not proof that every surviving
// literal is authorized. Work on the actual outgoing rows, not source data.
export function checkDelegated(state,ids,messages,policy,{history,throughFloor,shots},changed,plan){
  let view;
  const filters=new Map();
  const knownFloors=policy.yieldFloorMask&&history?
    new Set(history.filter(m=>m&&!isUserMsg(m)&&!isSystemMsg(m)).map(messageText)):null;
  function sanitize(text,owner=null){
    view ||= knowledgeView(state,throughFloor);
    if(!filters.has(owner))filters.set(owner,view.delegatedRedactor(owner?[owner]:ids));
    const redact=filters.get(owner);
    return text.replace(/<[^<>]*>|[^<>]+/g,t=>t.startsWith('<')?t:redact(t));
  }
  // Only a verified personal cut may use Haro's exact, unambiguous owner.
  // A tag by itself never selects a character or creates a grant.
  function scope(chunk){
    if(!shots||shots.length<2)return sanitize(chunk);
    const personal=/<private_memory\s+of="([^"<>\n]+)"\s*>([^<>]*)<\/private_memory\s*>/gi;
    let at=0,out='';
    for(const match of chunk.matchAll(personal)){
      const owners=state.actors.filter(a=>a.name===match[1]||a.aliases?.includes(match[1]));
      const owner=owners.length===1&&shots.includes(owners[0].id)&&ids.includes(owners[0].id)?owners[0].id:null;
      out+=sanitize(chunk.slice(at,match.index))+sanitize(match[0],owner);
      at=match.index+match[0].length;
    }
    return out+sanitize(chunk.slice(at));
  }
  const tag=/<(epistemic_long_term_memory|narrator_memory|private_memory)\b[^<>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;
  const filter=(t,role)=>{
    if(typeof t!=='string'||!t)return t;
    if(role==='assistant')return knownFloors?.has(t)?sanitize(t):t;
    if(!policy.skipHaroPrompts)return t;
    if(t.startsWith('[TRANS-AM CHAT EVENT ARCHIVE]\n'))return sanitize(t);
    return t.replace(tag,(chunk,kind,at)=>exampleLine(t,at)?chunk:scope(chunk));
  };
  for(const i of changed){
    const m=messages[i];
    if(!m||!['system','developer','assistant'].includes(m.role)||m.tool_calls||m.tool_call_id||
        staticRule(m)||isOwnRuleMsg(m)||isSceneEchoMsg(m)||isWorldFeedMsg(m))continue;
    let content=m.content;
    if(Array.isArray(content)){
      const parts=content.map(p=>{
        if(!['text','input_text','output_text'].includes(p?.type))return p;
        const text=filter(p.text,m.role);
        return text===p.text?p:{...p,text};
      });
      if(parts.some((p,j)=>p!==content[j]))content=parts;
    }else content=filter(content,m.role);
    if(content===m.content)continue;
    messages[i]={...m,content};
    plan.blocks.push({index:i,reason:'memory:delegated',originalLength:messageText(m).length,changed:true,masked:[],maskedCount:1});
    plan.changed=plan.applied=true;
    plan.candidateCount=new Set(plan.blocks.filter(b=>b.index>=0).map(b=>b.index)).size;
  }
}

export function correctionAudience(state,throughFloor){ return knowledgeView(state,throughFloor); }
export function planPromptMask(state, messages, actorIdOrIds, options = {}) {
  const mode = options.onlySystem === false ? 'both' : 'system';
  const cfg={...options,mode,promptReady:true,maskAbsentFloors:false};
  if(!Array.isArray(messages))return planMask(state,messages,actorIdOrIds,cfg);
  const flat=[],refs=[],pieces=[];
  // The host can join adjacent system messages. Honour Haro's own range
  // while still checking neighbouring sources. Never split the live user turn.
  function append(m,index,part,text){
    const start=flat.length;
    const push=(value,protect=false)=>{
      flat.push({...m,mes:undefined,content:value,...(protect?{identifier:'preset'}:{})});
      refs.push(part===undefined?{index}:{index,part});
    };
    let pos=0;
    if(isSystemMsg(m)){
      // Explicit preset examples and complete foreign memory blocks retain
      // their delimiters. Do not exempt neighbouring rows of a merged message.
      const parts=/<bbs_start>[\s\S]*?<bbs_end>|(?:(?:格式示例|写作示例|格式样例|示例表格)[^\r\n]*\r?\n[ \t]*(?:~{3}|`{3})[^\r\n]*\r?\n[\s\S]*?\r?\n[ \t]*(?:~{3}|`{3}))|<(epistemic_long_term_memory|narrator_memory|private_memory)\b[^<>]*>[\s\S]*?<\/\1\s*>/gi;
      for(const hit of text.matchAll(parts)){
        if(hit[1] && cfg.skipHaroPrompts===false)continue;
        if(pos<hit.index)push(text.slice(pos,hit.index));
        push(hit[0],true);
        pos=hit.index+hit[0].length;
      }
    }
    if(pos<text.length || !pos)push(text.slice(pos));
    pieces.push({index,part,start,stop:flat.length,text});
  }
  messages.forEach((m,index)=>{
    if(!Array.isArray(m?.content))return append(m,index,undefined,messageText(m));
    const live=isUserMsg(m) && options.liveInput &&
      m.content.map(p=>p?.text||'').join('')===options.liveInput;
    for(const [part,piece] of m.content.entries()){
      if(['text','input_text','output_text'].includes(piece?.type) && typeof piece.text==='string')
        append(live?{...m,identifier:'preset'}:m,index,part,piece.text);
    }
  });
  const plan=planMask(state,flat,actorIdOrIds,cfg);
  if(cfg.apply===true && plan.changed)for(const {index,part,start,stop,text} of pieces){
    const value=flat.slice(start,stop).map(messageText).join('');
    if(text===value)continue;
    const m=messages[index];
    if(part===undefined)setMessageText(m,value);
    else {
      const content=m.content.slice();
      content[part]={...content[part],text:value};
      messages[index]={...m,content};
    }
  }
  for(const block of plan.blocks)if(block.index>=0)Object.assign(block,refs[block.index]);
  if(plan.unresolvedPrivate)plan.residual=[...new Set(plan.residual.map(i=>refs[i].index))];
  plan.candidateCount=new Set(plan.blocks.filter(b=>b.index>=0).map(b=>b.index)).size;
  return plan;
}

/** 按名字、别名或归一化名解析角色 id */
export function resolveActorId(state, name) {
  if (!state || !name) return null;
  const target = String(name).trim();
  if (!target) return null;
  const norm = normalizeEntityName(target) || target;

  const canonId = lookupCanonical(state, target) || lookupCanonical(state, norm);
  if (canonId && (state.actors || []).some(a => a.id === canonId)) return canonId;

  for (const a of state.actors || []) {
    if (a.name === target || a.name === norm || normalizeEntityName(a.name) === norm) return a.id;
    if (Array.isArray(a.aliases) && a.aliases.some(al => al === target || al === norm || normalizeEntityName(al) === norm)) {
      return a.id;
    }
  }
  return null;
}

// Only the opening, affirmative address of this turn can narrow the audience.
// Never scan dialogue, reported events, plans or an arbitrary name in the body.
function addressedTo(actors, input) {
  const head=input.split(/[“「『"：:\n]/u,1)[0];
  const turns=head.split(/[，,。；;]\s*(?:然后|接着|随后|又|再)\s*(?=我|转|问|对|向)/u);
  const ids=[];
  for (const [i,part] of turns.entries()) {
    const addressed=oneAddress(actors,i && !part.startsWith('我') ? '我'+part : part);
    if (addressed===null) return null;
    ids.push(...addressed);
  }
  return ids;
}

function oneAddress(actors, input) {
  const turn=/^\s*我(?:转过身|转过头|转身|转头|回头)?(?:转向|面向|看向|朝向|朝|向|对着|对)\s*([^，,。；;]{1,60})[，,]\s*(?:开口|轻声|低声)?(?:问|说|询问|喊|打招呼)/u.exec(input);
  const m=/^\s*我\s*(?:(?:转过身来?|转身|转过头来?|转头|回头|转向|走过去)[，,]?\s*)?(问道|问了问|询问|问|对着|对|向|跟|朝|转向|面向)\s*(.+)/u.exec(turn ? '我问'+turn[1] : input);
  if (!m) return [];
  const asking=m[1].includes('问');
  const direct=m[2].match(/^(.{1,60}?)(?:开口|低声|轻声)?(?:说|问|打招呼|喊|道[：:])/u);
  if (!asking && !direct) return [];
  let tail=asking ? m[2] : direct[1];
  if (/^(?:过|自己|自个儿|的是|的事|心里)/u.test(tail) ||
      !asking && /[，,。？！“”：:]|没|不|未曾|并未|从未|想起|曾经|打算|准备/u.test(tail)) return [];
  const result=[];
  for (;;) {
    tail=tail.replace(/^\s*(?:刚(?:刚)?(?:进来|到场|到|来)的|新来的)?\s*/u,'');
    const names=actors.flatMap(a=>[a.name,...(a.aliases||[])]
      .filter(n=>typeof n==='string' && n.trim() && tail.startsWith(n.trim()))
      .map(n=>({id:a.id,n:n.trim()}))).sort((a,b)=>b.n.length-a.n.length);
    const top=names[0];
    if (!top || names.some(x=>x.n===top.n && x.id!==top.id)) return null;
    result.push(top.id);
    tail=tail.slice(top.n.length).trimStart();
    const joint=/^(?:和|与|及|还有|、|跟)/u.exec(tail);
    if (!joint) {
      if (!tail) return result;
      // In an unsegmented question the name can be a prefix of a stranger's.
      const question=/^(?:[，,。？！?!：:“「"『]|今天|明天|昨天|现在|刚才|几点|怎么|谁|什么|为什么|有没有|是不是|能不能|哪里|要不要|一个|这|那|关于|是否|可否|能否|何时|哪)/u;
      return asking && question.test(tail) ? result : null;
    }
    tail=tail.slice(joint[0].length);
  }
}

/**
 * 统一解析当前防全知视角（适配单角色卡、群聊与世界模拟器卡）。
 * 绝不回落到离线预览下拉框 s.speaker。
 *
 * mode: 'auto'（默认，世界卡自动切最近一楼在场视角）/ 'strict'（严格单角色）
 */
export function resolvePerspective(state, options = {}) {
  const manual = String(options.manualSpeaker || '').trim();
  const charName = String(options.charName || '').trim();
  const userName = String(options.userName || '').trim();
  const mode = options.mode === 'strict' ? 'strict' : 'auto';
  const includeUserInPresent = options.includeUserInPresent === true;

  if (!state) {
    return { kind: 'none', actorIds: [], label: '', skipSpeakerNameMatch: false, skipped: '未载入图谱' };
  }

  // 1. 强制发言角色
  if (manual) {
    const id = resolveActorId(state, manual);
    if (!id) {
      return { kind: 'manual', actorIds: [], label: manual, skipSpeakerNameMatch: false, skipped: `强制发言角色「${manual}」不在图谱中` };
    }
    const actor = (state.actors || []).find(a => a.id === id);
    return { kind: 'manual', actorIds: [id], label: actor?.name || manual, skipSpeakerNameMatch: false, skipped: null };
  }

  // 2. 宿主当前角色（单卡或群聊当前发言角色）
  if (charName) {
    const id = resolveActorId(state, charName);
    if (id) {
      const actor = (state.actors || []).find(a => a.id === id);
      return { kind: 'character', actorIds: [id], label: actor?.name || charName, skipSpeakerNameMatch: false, skipped: null };
    }
  }

  // 3. 世界卡 / 旁白卡（charName 不在图谱中）
  if (mode === 'strict') {
    return {
      kind: 'strict',
      actorIds: [],
      label: charName,
      skipSpeakerNameMatch: false,
      skipped: charName ? `发言角色「${charName}」不在图谱中（严格单角色模式）` : '未识别出发言角色',
    };
  }

  const actorSet = new Set((state.actors || []).map(a => a.id));
  const presentIds = new Set();

  // 取最近有前台建图授权的楼层中的在场者（ACTOR / WITNESS），排除后台推演（origin==='sim'）
  const simFactIds = new Set();
  const beyond = n => Number.isSafeInteger(options.throughFloor) && Number.isFinite(n) && n > options.throughFloor;
  const factFloorMap = new Map();
  let maxFloor = -1;
  for (const f of state.facts || []) {
    if (f?.origin === 'sim' || beyond(f?.floor)) {
      if (f.id) simFactIds.add(f.id);
      continue;
    }
    if (Number.isFinite(f.floor)) factFloorMap.set(f.id, f.floor);
  }
  const presentGrants = [];
  for (const g of state.grants || []) {
    if (simFactIds.has(g.factId) || beyond(g.knownAtFloor)) continue;
    if (g.sourceType !== 'ACTOR' && g.sourceType !== 'WITNESS') continue;
    const fl = Number.isFinite(g.knownAtFloor) ? g.knownAtFloor : factFloorMap.get(g.factId);
    if (Number.isFinite(fl) && actorSet.has(g.actorId)) {
      if (fl > maxFloor) maxFloor = fl;
      presentGrants.push({ fl, actorId: g.actorId });
    }
  }
  if (maxFloor >= 0) {
    for (const pg of presentGrants) {
      if (pg.fl === maxFloor) presentIds.add(pg.actorId);
    }
  }

  // 有其他 NPC 在场时默认排除玩家独享秘密（防读心）；仅玩家独自在场或用户显式开启时才纳入玩家视角
  const userId = userName ? resolveActorId(state, userName) : null;
  if (userId) {
    if (includeUserInPresent) {
      presentIds.add(userId);
    } else {
      const nonUserIds = [...presentIds].filter(id => id !== userId);
      if (nonUserIds.length > 0) {
        presentIds.clear();
        for (const id of nonUserIds) presentIds.add(id);
      } else {
        presentIds.add(userId);
      }
    }
  }

  const addressed = addressedTo(state.actors || [], options.turn || '');
  if (addressed===null || (addressed.length && !presentIds.size)) {
    // Empty ids would bypass masking. A request-local viewer with no grants
    // denies personal evidence even when every previously present actor knew it.
    let guest='@unresolved';
    while (actorSet.has(guest)) guest+='?';
    return {kind:'present', actorIds:[...presentIds,guest], label:'临时听者未确认',
      provisional:true, skipSpeakerNameMatch:true, skipped:null};
  }
  const provisional=addressed.some(id=>!presentIds.has(id));
  for (const id of addressed) presentIds.add(id);
  const actorIds = [...presentIds];
  if (!actorIds.length) {
    return {
      kind: 'present',
      actorIds: [],
      label: '',
      skipSpeakerNameMatch: true,
      skipped: '世界卡尚无在场记录（等待建图或导入角色）',
    };
  }

  const names = actorIds.map(id => state.actors.find(a => a.id === id)?.name || id);
  return {
    kind: 'present',
    actorIds,
    ...(provisional ? {provisional:true} : {}),
    label: provisional ? '本轮共同视角' : `在场视角（${names.join('、')}）`,
    skipSpeakerNameMatch: true,
    skipped: null,
  };
}
