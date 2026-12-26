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
