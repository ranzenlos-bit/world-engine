// Migration only. Never use relaxed comparisons to authorize a live edit,
// an in-flight response, a different swipe, a variable, or character knowledge.
const object = v => !!v && typeof v === 'object' && !Array.isArray(v);
const suffix = '\n\n<StatusPlaceHolderImpl/>';
const cosmetics = new Set(['reasoning_signature','reasoning_display_text','display_text','vertex_paygo_cost']);
const payload = /<(?:ep_delta|graph_op|ta_graph_delta)\b/i;
const special = k => /^(?:auto_rewrite|world_engine)(?:_|$)|swipe|revision|branch|variable/i.test(k);

function independentSlots(m, info) {
  if (!object(info) || !String(m.send_date ?? '').trim() ||
      !['number','string'].includes(typeof m.send_date) || info.send_date !== m.send_date) return false;
  for (const key of ['gen_started','gen_finished']) {
    if (m[key] != null && info[key] != null && m[key] !== info[key]) return false;
  }
  // No re-indexing of alternate payloads. An initialization flag alone
  // holds no data. A trailing duplicate boolean is retained, never promoted.
  if (m.variables !== undefined &&
      (!Array.isArray(m.variables) || m.variables.length !== 1 || !object(m.variables[0]))) return false;
  if (m.variables_initialized !== undefined) {
    const flags = m.variables_initialized;
    if (!m.variables || !Array.isArray(flags) || !flags[0] || flags.length > 2 ||
        !flags.every(value => value === true)) return false;
  }
  if (m.is_ejs_processed !== undefined && (!Array.isArray(m.is_ejs_processed) ||
      m.is_ejs_processed.length !== 1 || typeof m.is_ejs_processed[0] !== 'boolean')) return false;
  const known = new Set(['swipes','swipe_id','swipe_info','variables','variables_initialized']);
  if (Object.keys(m).some(k => !known.has(k) && special(k)) ||
      Object.keys(info).some(special) || Object.keys(m.variables?.[0] ?? {}).some(k => /swipe|auto_rewrite|world_engine/i.test(k))) return false;
  const a = m.extra ?? {}, b = info.extra ?? {};
  if (!object(a) || !object(b)) return false;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (special(key)) return false;
    if (!cosmetics.has(key) && JSON.stringify(a[key]) !== JSON.stringify(b[key])) return false;
  }
  return true;
}

export function selectionIssue(row, store, floor) {
  const s = row.swipes, info = row.swipe_info, id = row.swipe_id;
  if (s == null) {
    return id != null && id !== 0 || info != null && (!Array.isArray(info) || info.length) ? 'index' : '';
  }
  if (!Array.isArray(s) || !s.length || !s.every(t => typeof t === 'string') ||
      info != null && (!Array.isArray(info) || info.length !== s.length)) return 'shape';
  if (!Number.isSafeInteger(id) || id < 0) return 'index';
  if (id < s.length && s[id] === row.mes) {
    // Some hosts intentionally omit variables. A populated slot on another
    // candidate does not make a missing selected slot safe to borrow.
    const v = row.variables;
    if (Array.isArray(v) && v.some(x => x != null) && v[id] == null) return 'slot';
    return '';
  }
  const failure = id >= s.length ? 'index' : 'text';
  if (s.length !== 1 || row.is_user || row.is_system || row.role && row.role !== 'assistant' ||
      !row.mes.trim() || row.extra?.tool_invocations?.length || row.extra?.isSmallSys ||
      store.storyEditions?.[floor] != null || !independentSlots(row, info?.[0])) return failure;
  // A known display-only suffix. Do not remove even a byte from either text.
  if (id === 0 && !/StatusPlaceHolderImpl/i.test(row.mes) && s[0] === row.mes + suffix) return 'display';
  // The sole surviving candidate can be selected in a separately confirmed
  // copy. Never infer the contents or state of a lost alternative.
  if (id === 1 && s[0] === row.mes && !payload.test(row.mes) &&
      (!/<(?:UpdateVariable|JSONPatch|tableEdit)\b/i.test(row.mes) || row.variables_initialized?.[0] === true) &&
      !store.state && !store.lastCycle && !store.cadence?.floors?.length && !store.cadence?.cycle &&
      !store.lastGraph && !store.lastSimReport && !store.summary && !store.backfillHead &&
      !(store.simLastTurn >= 0) && !store.storyEditions) return 'repair';
  return failure;
}

// On a historical re-selection the host may restore the candidate's display
// suffix to mes. Supply only the other spelling for a full version comparison.
// Never use this projection for live request ownership, a graph or a new row.
export function otherDisplayForm(m,store,floor) {
  const mark=store.continuation;
  if(mark?.version!==1 || !Number.isSafeInteger(mark.through) || floor>mark.through ||
     typeof m?.mes!=='string' || !Array.isArray(m.swipes) || m.swipes.length!==1 ||
     !m.swipes[0]?.endsWith?.(suffix))return;
  const bare={...m,mes:m.swipes[0].slice(0,-suffix.length)};
  if(m.mes!==bare.mes && m.mes!==m.swipes[0])return;
  if(selectionIssue(bare,store,floor)!=='display')return;
  return m.mes===bare.mes?{...m,mes:m.swipes[0]}:bare;
}

// Read-only hints. They must never influence selectionIssue or the backup bytes.
const statusTail=/(?:<(?:Global)?StatusPlaceHolderImpl(?:_\d+)?\s*\/>\s*)$/i;
const hiddenMarkup=/[<>{}\u0000-\u0008\u000b\u000c\u000e-\u001f\u202a-\u202e\u2066-\u2069]|&(?:lt|#0*60|#x0*3c);|(?:\x60{3}|~~~)|(?:api[-_ ]?key|authorization|bearer|password|secret|token|cookie|密钥|密码|令牌|sk-)[\s:=\w-]/i;

function changeExcerpt(a,b) {
  // Keep both common ends out of the highlight. Retain whole Unicode code points.
  const x=Array.from(a),y=Array.from(b);
  let left=0,right=0;
  while(left<x.length && x[left]===y[left])left++;
  const limit=Math.min(x.length,y.length)-left;
  while(right<limit && x[x.length-1-right]===y[y.length-1-right])right++;
  const part=chars=>{
    const stop=chars.length-right;
    const clip=(start,end)=>chars.slice(start,end).join('');
    return {
      before:(left>18?'…':'')+clip(Math.max(0,left-18),left),
      change:clip(left,Math.min(stop,left+80))+(stop-left>80?'…':''),
      after:clip(stop,stop+18)+(right>18?'…':'')
    };
  };
  return [part(x),part(y)];
}

export function reviewDifference(row,code,reveal=false) {
  const s=row.swipes,id=row.swipe_id;
  const count=Array.isArray(s)?s.length:0;
  const selected=Number.isSafeInteger(id)&&id>=0&&id<count?id+1:null;
  const info={count,selected};
  if(code!=='text'||!selected)return info;
  const a=row.mes,b=s[id];
  const matches=s.findIndex(t=>t===a);
  if(matches!==-1)info.match=matches+1;
  if(Array.isArray(row.variables)&&row.variables.some(x=>x!=null))
    info.variable=row.variables[id]==null?'missing':'present';
  // Do not normalize for acceptance. Even a whitespace edit may affect a macro.
  if(a.length+b.length>131072)return {...info,kind:'large'};
  const normalize=t=>t.replace(/\r\n?/g,'\n');
  const plain=t=>t.replace(/[ \t\r\n\u3000]/g,'');
  const tail=t=>t.replace(statusTail,'').trimEnd();
  info.kind=normalize(a)===normalize(b)?'endings':
    plain(a)===plain(b)?'spacing':
    (statusTail.test(a)||statusTail.test(b))&&tail(a)===tail(b)?'status':'content';
  info.available=info.kind!=='status'&&!hiddenMarkup.test(a)&&!hiddenMarkup.test(b);
  if(reveal && info.available)info.excerpts=changeExcerpt(a,b);
  return info;
}

