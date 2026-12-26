// src/core/filter.mjs
// 召回与遮罩。纯函数，无 SillyTavern 依赖。

import { knowledgeView, independentDetail } from './knowledge.mjs';
import {
  SOURCE_TYPES,
  actorIndex,
  factIndex,
  grantsByActor,
  nameIndex,
} from './facts.mjs';

const MASK_TOKEN = '〔未获知〕';

function normalizeActorIds(actorIdOrIds) {
  if (typeof actorIdOrIds === 'string') return actorIdOrIds ? [actorIdOrIds] : [];
  if (Array.isArray(actorIdOrIds) || actorIdOrIds instanceof Set) {
    const seen = new Set();
    const out = [];
    for (const id of actorIdOrIds) {
      if (typeof id === 'string' && id && !seen.has(id)) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }
  return [];
}

/** 从原始事实读取文字的权限。只知道个人版本的记录另由 recall 返回。 */
export function visibleFactIds(state, actorIdOrIds) {
  const view = knowledgeView(state);
  const visible = new Set();
  const ids = normalizeActorIds(actorIdOrIds);
  for (const f of state.facts || []) if (view.shared(ids,f.id)?.original) visible.add(f.id);
  return visible;
}

export function recall(state, actorId) {
  const facts = factIndex(state);
  const out = [];
  for (const [factId, value] of knowledgeView(state).forActor(actorId)) {
    const fact = facts.get(factId);
    const present = value.original && (value.kind === 'ACTOR' || value.kind === 'WITNESS');
    out.push({
      factId,
      floor: present ? fact.floor : value.grant.knownAtFloor,
      day: present ? fact.day : value.grant.knownAtDay,
      placeId: present ? fact.placeId : null,
      isSecret: !!fact.isSecret,
      isFalse: value.original && !!fact.isFalse,
      sourceType: value.kind,
      distorted: !value.original,
      content: value.content,
    });
  }
  out.sort((x, y) => (x.floor ?? 0) - (y.floor ?? 0));
  return out;
}

/**
 * 引号平衡感知切句：引号内的 。！？； 不作为分句点。
 */
export function splitSentences(text) {
  const PAIRS = { '「': '」', '“': '”', '『': '』', '"': '"', '《': '》' };
  const PUNCT = new Set(['。', '！', '？', '；', '\n']);

  const out = [];
  let buf = '';
  let openCh = null;

  for (const ch of String(text)) {
    if (ch === '\n') {
      // 跨行强制收束引号状态，避免未闭合引号把后面整块记忆吞成同一句
      openCh = null;
      buf += ch;
      out.push(buf);
      buf = '';
      continue;
    }
    if (openCh === null && PAIRS[ch]) {
      openCh = ch;
      buf += ch;
      continue;
    }
    if (openCh !== null && ch === PAIRS[openCh]) {
      openCh = null;
      buf += ch;
      continue;
    }
    if (openCh === null && PUNCT.has(ch)) {
      buf += ch;
      out.push(buf);
      buf = '';
      continue;
    }
    buf += ch;
  }
  if (buf) out.push(buf);
  return out;
}

/**
 * 句子里提到某事实的强弱打分。
 * - keywords[0] 是「锚词」：句中没有锚词 → 不认为提到了这条事实（避免共用词串味）
 * - 命中其余 keyword 或该事实涉及的角色名 → 加分
 */
function mentionScore(sentence, fact, names, actors) {
  const kws = fact.keywords || [];
  if (!kws.length) return 0;
  // 锚词至少两个字：单字锚（如「回」「问」）会命中火星文和标签，误伤面太大
  const anchor = String(kws[0] || '');
  if (anchor.length < 2) return 0;
  if (!sentence.includes(anchor)) return 0;

  let score = 1;
  for (let i = 1; i < kws.length; i++) {
    const kw = kws[i];
    if (kw && sentence.includes(kw)) score += 1;
  }
  for (const ent of fact.entities || []) {
    const nm = names.get(ent);
    if (nm && actors.has(ent) && sentence.includes(nm)) score += 1;
  }
  return score;
}

// A candidate for withholding only inside an identified memory block.
// No paraphrase match can add knowledge. Do not classify a name, a generic
// subject, an unrelated action or a preset example on its own.
function similarPrivateReport(line, fact, names, actors) {
  if (!fact.isSecret || !line || line.length > 640) return false;
  const parties = [...new Set((fact.entities || []).filter(id=>actors.has(id)).map(id=>names.get(id))
    .filter(n=>n?.length>=2 && line.includes(n) && fact.content.includes(n)))];
  if (parties.length<2) return false;
  let rest=line, event=fact.content;
  for(const n of parties){rest=rest.replaceAll(n,'');event=event.replaceAll(n,'');}
  const evidence=[...(fact.keywords||[])].filter(w=>w?.length>=3 && event.includes(w));
  // Both ends of a distinctive keyword, plus an independent phrase outside it.
  // Keep a negation/plan as uncertain, never silently certify the original.
  return evidence.some(w=>{
    const a=rest.indexOf(w[0]), b=rest.indexOf(w.at(-1),a+1);
    if (a===-1||b===-1||b-a>w.length+2) return false;
    const other=event.replaceAll(w,'').replace(/[\s，。！？、,.!?]+/gu,' ');
    for(let i=0;i+2<other.length;i++){
      const phrase=other.slice(i,i+3);
      if(!phrase.includes(' ') && rest.includes(phrase))return true;
    }
    return false;
  });
}

/**
 * Mixed clauses are resolved before sentence scoring. A visible keyword
 * cannot override a confirmed private part of the same sentence.
 */
export function maskText(state, text, actorId, options = {}) {
  const token = options.token || MASK_TOKEN;
  const names = nameIndex(state);
  const actors = new Set(state.actors.map(a => a.id));
  const view = options.view || knowledgeView(state);
  const ids = normalizeActorIds(actorId);
  const facts = state.facts;
  const visible = new Set(), personal = new Set();
  for (const f of facts) {
    const item = view.shared(ids, f.id);
    const localObservation = options.observedPlace && f.origin === 'sim' && !f.isSecret &&
      !f.requiresAbilities?.length && !f.isFalse && !f.retracted && f.placeId === options.observedPlace;
    if (item?.original || localObservation) visible.add(f.id);
    else if (item) personal.add(item.content);
  }

  const hiddenText = facts.filter(f => !visible.has(f.id))
    .map(f => ({ id:f.id, raw:String(f.content || '').trim().replace(/[。！？]+$/, '') }))
    .filter(item => item.raw.length >= 2);
  const sentences = String(text).includes('；') && view.project(text,ids)?.retained ? [text] : splitSentences(text);
  const masked = [];
  const kept = [];
  let common = 0, unmatched = 0, restricted = 0;

  const result = sentences.map(sentence => {
    const projection=view.project(sentence,ids);
    if(projection?.retained){
      restricted++;
      masked.push({sentence,blockedBy:projection.blockedBy});
      return projection.text;
    }
    // 原句命中优先于同名锚词。保留本人确实听到的整句，不用部分命中放过同句秘密。
    const exact = hiddenText.filter(item => sentence.includes(item.raw));
    if (exact.length || view.redact(sentence,ids) !== sentence) {
      restricted++;
      masked.push({ sentence, blockedBy: exact.map(f => f.id) });
      return token;
    }
    if(view.recorded(sentence,ids)){
      common++;
      kept.push(sentence);
      return sentence;
    }
    // 回响带有姓名、来源和保密注记。只从匹配副本扣除本人所闻的原句，
    // 其余部分继续检查。不能只因出现一段安全文字就放过整行。
    let probe = sentence;
    for (const part of personal) {
      if (part.length >= 2 && probe.includes(part)) probe = probe.replaceAll(part, '');
    }
    const scored = facts
      .map(f => ({ fact: f, score: mentionScore(probe, f, names, actors) }))
      .filter(x => x.score > 0);

    if(options.identifiedMemory && !scored.some(x=>x.score>=2 && (!x.fact.isSecret || visible.has(x.fact.id)))){
      // A shared topic such as a form to collect is not a disclosure. Require
      // an independent detail before rejecting a sentence on a single noun.
      const relevant = facts.find(f=>{
        if (!f.isSecret || visible.has(f.id)) return false;
        const actors=(f.entities||[]).map(id=>names.get(id)).filter(Boolean);
        const terms=new Set((f.keywords||[]).filter(v=>v?.length>=2 &&
          !actors.includes(v) && probe.includes(v) && f.content.includes(v)));
        if(terms.size>=2)return true;
        if(!terms.size || !actors.some(n=>n.length>=2 && probe.includes(n) && f.content.includes(n)))return false;
        // A person returning to the same location may be doing something else.
        let rest=probe, original=f.content;
        for(const word of [...terms,...actors]){
          rest=rest.replaceAll(word,' ');
          original=original.replaceAll(word,' ');
        }
        return (original.match(/[\p{L}\p{N}]{2,}/gu)||[]).some(part=>{
          for(let i=0;i+2<=part.length;i++)if(rest.includes(part.slice(i,i+2))&&independentDetail(probe,f.content,part.slice(i,i+2),terms))return true;
          return false;
        });
      });
      if(relevant){restricted++;masked.push({sentence,blockedBy:[relevant.id],uncertain:true});return token}
      // A two-character object name and a speaker name also occur in
      // unrelated actions. Retain the existing checks for distinctive terms.
      if(scored.length && scored.every(x=>x.fact.isSecret &&
         (x.score===1 || (x.score===2 && x.fact.keywords[0]?.length===2 &&
         !/身份|实为|就是|真名|暗号|秘密|隐形|拿着|带着|握着|携带/.test(probe)))))scored.length=0;
    }
    if (!scored.length && options.identifiedMemory) {
      const possible=facts.find(f=>!visible.has(f.id) && similarPrivateReport(probe,f,names,actors));
      if(possible){restricted++;masked.push({sentence,blockedBy:[possible.id],uncertain:true});return token;}
    }
    if (!scored.length) {
      unmatched++;
      kept.push(sentence);
      return sentence;
    }

    const best = Math.max(...scored.map(x => x.score));
    const top = scored.filter(x => x.score === best);
    const visibleTop = top.filter(x => visible.has(x.fact.id));

    // 同分情况下只要有一条可见，就按放行处理
    if (visibleTop.length) {
      common++;
      kept.push(sentence);
      return sentence;
    }

    restricted++;
    masked.push({ sentence, blockedBy: top.map(x => x.fact.id) });
    return token;
  }).join('');

  return { text: result, masked, kept, stats: { sentences: common + unmatched + restricted, common, unmatched, restricted } };
}

/** 诊断：某角色为什么看不到某事实 */
export function whyHidden(state, actorId, factId) {
  const actor = actorIndex(state).get(actorId);
  const fact = factIndex(state).get(factId);
  if (!actor) return '角色不存在';
  if (!fact) return '事实不存在';

  const grants = (grantsByActor(state).get(actorId) || []).filter(g => g.factId === factId);
  if (!grants.length) return '没有任何认知边';

  const abilities = new Set(actor.abilities || []);
  const lacking = (fact.requiresAbilities || []).filter(a => !abilities.has(a));
  if (lacking.length) return `缺少专长：${lacking.join('、')}`;

  const knowledge = knowledgeView(state);
  const view = knowledge.get(actorId, factId);
  if (view) return view.original ? '可见' : '仅知个人版本';
  if (grants.every(g => g.sourceType === SOURCE_TYPES.INFERRED)) {
    const bad = (grants[0].basisFactIds || []).filter(b => !knowledge.get(actorId, b));
    if (bad.length) return `推断依据不可见：${bad.join('、')}`;
  }
  return '缺少有效依据或实际所闻内容';
}


// Reuse permissions per request. A row may narrow a match, never grant knowledge.
export function fieldVisibility(state, ids, view, { detached=false }={}) {
  const names = new Map(), restricted = [];
  for (const a of state.actors) {
    for (const name of [a.name, ...(a.aliases || []), ...(a.identities || []).map(x=>x?.name)]) {
      if (!name)continue;
      if (!names.has(name))names.set(name,new Set());
      names.get(name).add(a.id);
    }
  }
  const persons=nameIndex(state);
  const reported = new Set(state.grants.filter(g=>g.distortedContent).map(g=>g.factId));
  for(const f of state.facts) {
    if(!f.content)continue;
    const literalOnly=!(f.isSecret || f.requiresAbilities?.length || f.isFalse || reported.has(f.id));
    if(literalOnly&&!detached)continue;
    const raw=f.content.replace(/[。！？.!?]+$/u,'');
    const keys=[...new Set((f.keywords||[]).filter(k=>typeof k==='string' && k.length>=2 && raw.includes(k) && !names.has(k)))];
    const parties=(f.entities||[]).map(id=>persons.get(id)).filter(n=>n?.length>=2);
    restricted.push({f,raw,keys,parties,literalOnly,known:view.shared(ids,f.id)});
  }
  const privateHeader = /内心|心声|好感度|真实身份|真实来历|秘密|隐藏能力|私密|隐私/;
  const personColumn = /^(?:姓名|角色名|角色姓名|人物名称|人物姓名|人物|角色|当事人|主角|旅客|成员|名字)$/;
  const personal=/身份|职业|介绍|背景|来历|关系|经历|近况|备注|描述|能力|所在地|专长|技能/;
  const narrative=/纪要|概览|摘要|对话|事件|经历|情报|传闻|消息|介绍|关系|备注|描述|说明/;
  const alias=/^(?:自称|自报身份|对外称呼|对外身份|伪装身份|化名)$/;
  // Narrative cells can hold several independent events. Never combine a
  // participant in one sentence with a prop in another. Keep structured
  // owner/private fields on the original, stricter path.
  function protect(value, header, subjects,segment=false) {
    if(!value || value===MASK_TOKEN)return value;
    const privateField=privateHeader.test(header);
    const prose=narrative.test(header);
    const detail=privateField||personal.test(header);
    const story=prose&&!privateField&&!(subjects&&detail);
    // Retain an exact authorized record before splitting it into fragments.
    if(prose && !privateField && view.recorded(value,ids) && view.redact(value,ids)===value)return value;
    if(story&&!segment){
      // Check for a literal secret spanning sentence boundaries before splitting.
      const parts=splitSentences(value);
      if(parts.length>1){
        const crossing=restricted.some(r=>!r.known?.original&&r.raw.length>=3&&value.includes(r.raw)&&
          !parts.some(s=>s.includes(r.raw)));
        if(crossing)return MASK_TOKEN;
        return parts.map(s=>protect(s,header,subjects,true)).join('');
      }
    }
    if(prose && !privateField && /[，,；;]/.test(value)){
      const kept=view.project(value,ids);
      if(kept?.retained)return kept.text;
    }
    let confirmed=false, claimed=false, heard=false;
    for(const {f,known,raw,keys,parties,literalOnly} of restricted){
      // A missing header is no reason to disclose the exact text of an
      // unshared event. Matching names or topics alone do not establish it.
      if(literalOnly){
        if(!known?.original && raw.length>=2 && value.includes(raw))return MASK_TOKEN;
        continue;
      }
      const owned=subjects && f.entities?.some(id=>subjects.has(id));
      // A cover identity belongs to the introduction. Removing that sole
      // report must not leave the same claim readable through another column.
      if(owned && alias.test(header) && f.isSecret && /身份|实为|真名|化名/.test(raw)){
        claimed=true;
        if(known?.original || known?.content.includes(value))heard=true;
      }
      const short=owned && value.length>=2 && (detail && raw.includes(value) || keys.includes(value));
      const literal=raw.length>=3 && value.includes(raw);
      if(!literal && !short){
        if(!(owned && detail) && !prose)continue;
        const hits=keys.filter(k=>value.includes(k));
        if(!hits.length || !(owned && detail || hits.length>=2 || parties.some(n=>value.includes(n))))continue;
        if(story){
          // Match details independently of names and overlapping aliases.
          const distinct=hits.filter(k=>!hits.some(other=>other!==k&&other.includes(k)));
          const sensitive=/秘密|隐瞒|保密|暗号|真名|实为|身份|卧底|化名|藏|隐形|瞒着|隐身|偷走|私下|暗中|口令|代号|密令|本名|原名|伪装|伪称|其实是|真实|正是|就是|是个|是位|属于|身为|手握|持有|带着|拿着|拥有|收买|背叛|谋杀|出卖/u;
          const claim=/(?:身份|本名|化名|代号|卧底|真名|实为|暗号|密码|口令)/u.test(raw)&&/(?:是|叫|姓|为|名)/u.test(value);
          if(distinct.length<2&&!sensitive.test(value)&&!claim&&!view.project(value,ids))continue;
        }
      }
      if(!known?.original && known?.content!==value)return MASK_TOKEN;
      confirmed=true;
    }
    if(claimed && !heard)return MASK_TOKEN;
    if(privateField && !confirmed && !(subjects?.size===1 && ids.every(id=>subjects.has(id))))return MASK_TOKEN;
    return story||reported.size ? view.redact(value,ids) : value;
  }
  return (headers,cells,detail)=>{
    const original=detail?.replace(/[。！？.!?]+$/u,'');
    const linked=original && restricted.filter(r=>r.raw===original);
    // A single confirmed diary row may summarize both public and private
    // actions. The link can withhold a rewrite, never grant access.
    const part=original && view.project(detail,ids);
    let owner=headers.findIndex(h=>personColumn.test(h));
    if(owner<0 && headers.some(h=>/身份|性别|年龄|内心|来历/.test(h)))owner=headers.indexOf('名称');
    const subject=names.get(cells[owner]?.value);
    return cells.map(({value},i)=>{
      const header=headers[i]||'';
      if(i===owner || /^(?:编号|编码索引|row_id|时间跨度|姓名|名称)$/.test(header))return value;
      if(header==='概览' && (part || linked?.some(r=>!r.known?.original && r.known?.content!==value))){
        const self=view.project(value,ids);
        if(self?.retained)return self.text;
        if(!part?.retained || part.text.replace(/[。！？.!?]+$/u,'')!==value.replace(/[。！？.!?]+$/u,''))return MASK_TOKEN;
      }
      return protect(value,header,subject);
    });
  };
}

export { MASK_TOKEN };
