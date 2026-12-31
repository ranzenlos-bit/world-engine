// Meowssiah rebuilds messages between historyStart and historyEnd from live floors
// and activated lore. Only the leading context survives both that filter and rule caching.
const launch = '<run_tool_replacement>';
const menu = '<<<|catgodml|enableMenu>>>';
const begin = '<<<|catgodml|historyStart>>>';
const end = '<<<|catgodml|historyEnd>>>';
const text = m => typeof m?.mes === 'string' ? m.mes : typeof m?.content === 'string' ? m.content :
  Array.isArray(m?.content) ? m.content.map(p => typeof p === 'string' ? p : p?.text ?? '').join('\n') : '';
const system = m => m?.role === 'system' || m?.role === 'developer';
const header = t => t.includes(launch) && t.includes(menu);

export function layout(messages) {
  let anchor = -1, start = -1, stop = -1;
  for (let i = 0; i < messages.length; ++i) {
    if (!system(messages[i])) continue;
    const t = text(messages[i]);
    if (header(t)) {
      // A merged frame can already be inside a worldbook or the history.
      if (anchor >= 0 || /<<<\|catgodml\|(?:wiStart|historyStart)|\|delete\|/i.test(t)) return null;
      anchor = i;
    }
    if (t.includes(begin)) {
      if (start >= 0) return null;
      start = i;
    }
    if (t.includes(end)) {
      if (stop >= 0) return null;
      stop = i;
    }
  }
  return anchor >= 0 && anchor < start && start < stop ? {anchor,start,stop} : null;
}

export function isChat(preset, oracle, saved, frame, readLocal) {
  if (frame === null) return false;
  if (!frame) {
    const order = preset?.prompt_order?.find(o => o.character_id === 100001)?.order;
    if (!Array.isArray(order) || !Array.isArray(preset?.prompts) || !preset.prompts.some(p =>
        p?.role === 'system' && header(String(p.content || '')) &&
        order.some(o => o.identifier === p.identifier && o.enabled))) return false;
  }
  const state = oracle?.state;
  if (state) return state.mode === 'chat';
  // Match this preset's fallback when the menu has not mounted. Read only,
  // only for an identified preset. No access to other settings.
  let local;
  try { local = readLocal?.(); } catch { /* unavailable */ }
  const newer = local && (!saved || Number(local.updatedAt || 0) >= Number(saved.updatedAt || 0));
  return (newer ? local : saved)?.mode === 'chat';
}

export function isAuxiliary(messages, frame = null) {
  // A standalone internal summary request has no history frame.
  if (messages.length === 1 && /^<run_tool_replacement>\s*<<<\|catgodml\|internalSummaryRpc>>>/.test(text(messages[0]).trim())) return true;
  if (!frame) return false;
  let observe = false, close = false, directive = false;
  for (const m of messages) {
    const t = text(m);
    observe ||= /^\s*<past_observe>\s*$/m.test(t);
    close ||= /^\s*<\/past_observe>\s*$/m.test(t);
    directive ||= /紧急变量更新任务|<incremental_repair_(?:directive|final_check)>|遵循<must>指令|formatted-output mode\. Do not output <UpdateVariable|MVU JsonPatch dialect|\bmvu_VariableUpdate/i.test(t);
  }
  return observe && close && directive;
}

const guide = '\n使用含 game_content 字段的回复工具时，把完整建图块写在该字符串末尾，位于正文和附属标签之后。不要新增工具或单独的参数。';

export const ruleText = body => body + guide;

// Supply only blocks just issued by the engine. Never infer ownership from a label,
// reconstruct a missing native prompt, or move any user, tool or multimedia message.
export function place(messages, frame, issued, {native = false, skip = false, allowRule = true} = {}) {
  const remove = [], insert = [];
  for (const {name,body,rule} of issued) {
    if (!body) continue;
    const content = rule ? ruleText(body) : body;
    if (native) {
      const found = [];
      for (let i = frame.start + 1; i < frame.stop; ++i) {
        const m = messages[i];
        if (!m || !(system(m) || m.role === 'assistant') || m.tool_calls || m.tool_call_id) continue;
        if (Array.isArray(m.content) && !m.content.every(p => typeof p === 'string' || p?.type === 'text')) continue;
        const t = text(m);
        if (t === body || t === name + ': ' + body) found.push(i);
      }
      if (found.length !== 1) continue;
      remove.push(found[0]);
    }
    // Dynamic text must not become role delimiters or preset control macros.
    if (!rule && /<<<\|\s*catgodml\s*\||\|(?:小猫之神|用户|友人|模型|model|\/?delete)\|/i.test(body)) continue;
    const exists = messages.slice(frame.anchor + 1, frame.start).some(m => system(m) && text(m) === content);
    if (!skip && (!rule || allowRule) && !exists) {
      insert.push({row:{role:'system',content},item:{name,body,rule}});
    }
  }
  for (const i of remove.sort((a,b) => b-a)) messages.splice(i,1);
  // Hand exact identities to the owner. An equal pre-existing instruction
  // is not ours and must not be registered for withdrawal on the next pass.
  if (insert.length) messages.splice(frame.anchor + 1,0,...insert.map(x=>x.row));
  return insert;
}
