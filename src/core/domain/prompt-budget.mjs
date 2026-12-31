// One ledger per outbound prompt. Bodies stay in RAM only until the generation
// ends. Reports expose counts, never the messages or character identities.
const tiers = Object.freeze({ light:5000, standard:10000, rich:20000, immersive:30000 });
const validSize = n => Number.isSafeInteger(n) && n > 0;

// A local approximation with deliberately generous weights for CJK, symbols
// and mixed text. Do not call the host's network-backed tokenizer endpoints.
export function estimatePrompt(text) {
  let units = 0;
  for (const char of text) {
    const cp = char.codePointAt(0);
    if (cp >= 0x10000) units += 8;
    else if (cp >= 0x800) units += 4;
    else if (cp >= 128) units += 4;
    else if (cp >= 65 && cp <= 90 || cp >= 97 && cp <= 122 || cp === 32) units++;
    else units += 2;
  }
  return Math.ceil(units / 2);
}

export function createPromptBudget({preferences = {}, density, localCount, context, output, inputLimit}) {
  const richness = Object.hasOwn(tiers, preferences.richness) ? preferences.richness :
    density === 'compact' ? 'light' : density === 'detailed' ? 'rich' : 'standard';
  const limit = tiers[richness];
  const legacy = +preferences.budget;
  const mode = richness === 'light' ? 'compact' : richness === 'standard' ? 'standard' : 'detailed';
  const maxChars = validSize(legacy) ? Math.min(legacy,60000) : limit * 2;
  const reasons = new Set(validSize(legacy) ? ['legacy'] : []);
  const entries = new Map();
  let estimated = typeof localCount !== 'function';
  function count(text) {
    if (!text) return 0;
    if (!estimated) {
      try {
        const size = localCount(text);
        if (validSize(size)) return size;
      } catch { /* unsupported text */ }
      estimated = true;
    }
    return estimatePrompt(text);
  }
  const maximum = Math.min(validSize(inputLimit) ? inputLimit : Infinity,
    validSize(context) ? Math.max(0,context - (validSize(output) ? output : Math.ceil(context / 8))) : Infinity);
  let available=maximum;
  if (!Number.isFinite(available)) reasons.add('unknown');
  // Leave room for role wrappers, framing and estimation error in addition to
  // the host's reserved reply. Never write to the host's token settings.
  const ceiling = () => Math.max(0, Math.min(limit,available) - Math.ceil(Math.min(limit,available)*
    (reasons.has('unknown') ? 0.12 : estimated ? 0.08 : 0)));
  const size = (text, key) => count(text) + (key === 'graph' ? 48 : 12);
  function sum(except) {
    let n = 0;
    for (const [key,entry] of entries) if (key !== except) n += estimated ? estimatePrompt(entry.body) + (key === 'graph' ? 48 : 12) : entry.cost;
    return n;
  }
  function fits(key, body) {
    if (!body) return true;
    if(reasons.has('noGraphRoom'))return false;
    const cost = size(body,key);
    return sum(key)+cost <= ceiling();
  }
  function take(key, body, actorLines = []) {
    if (!body) return false;
    if (!fits(key,body)) {
      if(key==='graph')reasons.add('noGraphRoom');
      reasons.add(available < limit ? 'context' : 'budget');
      return false;
    }
    const cost = size(body,key);
    if(sum(key)+cost>ceiling()){reasons.add('budget');if(key==='graph')reasons.add('noGraphRoom');return false;}
    entries.set(key,{body,cost,actorLines});
    return true;
  }
  // Keep the framing intact, never cut a sentence or guess how to reorder a merged block.
  function fitScene(text, actorLines) {
    if (!text || fits('scene',text)) return text;
    reasons.add(available < limit ? 'context' : 'budget');
    const [header,...lines]=text.split('\n');
    if (!fits('scene',header)) return '';
    const selected=[header];
    for(const line of lines){
      if(fits('scene',selected.join('\n')+'\n'+line))selected.push(line);
      else if(actorLines?.includes(line))reasons.add('rotation');
    }
    return selected.length>1 ? selected.join('\n') : '';
  }
  function textOf(m) {
    const t=m?.content ?? m?.mes;
    if(typeof t==='string')return t;
    if(Array.isArray(t))return t.map(p=>typeof p==='string'?p:p?.text||'').join('\n');
    return '';
  }
  // The native history handed to the interceptor is *untrimmed*. Reconcile
  // against the assembled list, not against thousands of unsent old floors.
  function accountForHost(list, ownRows = new Set()) {
    available=maximum;
    if (!Number.isFinite(available)) return;
    let used = 32;
    for (const m of list) {
      if (ownRows.has(m)) continue;
      const t = textOf(m);
      if (m?.tool_calls?.length || m?.images?.length || m?.media?.length ||
          Array.isArray(m?.content) && m.content.some(p=>typeof p !== 'string' && p?.type !== 'text')) {
        reasons.add('unknown');
      }
      used += count(t)+12;
      if (used >= available) break;
    }
    available = Math.max(0,available-used);
  }
  // Drop complete optional rows only if the caller has proven ownership.
  function trim(drop) {
    // ST has already budgeted native rows. Especially in a transforming
    // preset, the pre-transform history is not the outbound token count.
    // Use an estimate to limit new additions, never to evict accepted rows.
    if (estimated && sum() <= limit) {
      if (sum() > ceiling()) reasons.add('context');
      return;
    }
    for (const key of ['world','scene']) {
      if (sum()<=ceiling()) break;
      const item=entries.get(key);
      if (!item) continue;
      const smaller = key==='scene' ? fitScene(item.body,item.actorLines) : '';
      if (drop(key,item.body,smaller)){
        reasons.add('context');
        entries.delete(key);
        if(smaller)take(key,smaller,item.actorLines);
      }
    }
    if(sum() > ceiling()){
      reasons.add('context');
      const rule=entries.get('graph');
      // Native ST already fit the rule into its history. A rough local
      // estimate alone must never undo the host's successful insertion.
      if(!estimated && rule && size(rule.body,'graph')>ceiling() && drop('graph',rule.body,'')){
        entries.delete('graph');
        reasons.add('noGraphRoom');
      }
    }
  }
  function report(list, verified, variant) {
    const initial = estimated;
    const parts = {}, flags = new Set(reasons);
    if (!verified) flags.add('unverified');
    const texts = list.map(textOf);
    for (const [key,entry] of entries) {
      let actual = entry.body;
      if(key==='graph' && variant && texts.some(t=>t.includes(variant)))actual=variant;
      if(!texts.some(t=>t.includes(actual))) { flags.add('partial');continue; }
      const n=count(actual);
      if(key==='scene' && entry.actorLines.length) {
        const shown=entry.actorLines.filter(line=>actual.includes(line));
        if(shown.length) parts.actors=Math.min(n,count(shown.join('\n')));
      }
      parts[key]=n-(key==='scene'?parts.actors||0:0);
    }
    if (!initial && estimated) return report(list,verified,variant);
    const used=Object.values(parts).reduce((a,b)=>a+b,0);
    return {richness,limit,estimated,used,parts,reasons:[...flags]};
  }
  return {mode,richness,limit,maxChars,reasons,fitScene,fits,take,report,accountForHost,trim,
    clearLate(){ for(const key of ['shots','reminder','outline'])entries.delete(key); },
    body:key=>entries.get(key)?.body,
    adjustRule(body){const entry=entries.get('graph');if(entry){entry.body=body;entry.cost=size(body,'graph');}},
    forget:key=>entries.delete(key),
    get usedChars(){let n=0;for(const [key,entry] of entries)if(key!=='graph')n+=entry.body.length;return n;}
  };
}
