import { chatKey, withOrigin, progressScope, readTrail, advanceTrail } from './backfill-origin.mjs';

const clone = data => JSON.parse(JSON.stringify(data));
export const graphText = state => {
  if (state == null) return null;
  // Avatar bytes can be large. Keep current display data at publish time.
  const { customAvatars, ...business } = state;
  return JSON.stringify(business);
};
export const supported = state => !state || (state.version === 1 &&
  ['actors', 'places', 'facts', 'flags', 'grants'].every(k => Array.isArray(state[k])) &&
  (!state.backfillMeta || (typeof state.backfillMeta === 'object' && !Array.isArray(state.backfillMeta) &&
    (state.backfillMeta.sourceVersion == null || state.backfillMeta.sourceVersion === 1) &&
    ['doneFloors', 'doneBaiBaiNodeIds', 'sources'].every(k =>
      state.backfillMeta[k] == null || Array.isArray(state.backfillMeta[k])))));

// A profile id can stay the same while its model or referenced preset changes.
// Compare only in this closure. Never put routing material into a view, a
// checkpoint or the origin database.
export function profileInputs(ctx, route) {
  if (route?.mode !== 'profile' || !route.profileId) return null;
  const cm = ctx.ConnectionManagerRequestService;
  if (!cm?.sendRequest || ctx.extensionSettings?.disabledExtensions?.includes('connection-manager')) throw Error('profile');
  const p = cm.getProfile?.(route.profileId) ||
    ctx.extensionSettings?.connectionManager?.profiles?.find(x => x.id === route.profileId);
  if (!p) return null; // Older hosts expose only the selected id.
  const type = ctx.CONNECT_API_MAP?.[p.api]?.selected || (p.mode === 'tc' ? 'textgenerationwebui' : 'openai');
  const preset = p.preset && ctx.getPresetManager?.(type)?.getCompletionPresetByName?.(p.preset);
  return [p.id, type, p.api, p.model, p.preset, p.instruct, p.proxy, p['api-url'], p['secret-id'],
    p['prompt-post-processing'], preset];
}

function externalHistory(prefer) {
  if (!prefer) return null;
  const book = globalThis.STBaiBaiBook;
  if (!book || book.enabled === false) return null;
  const data = book.getInjectedHistory?.() || book.getHistory?.();
  if (data?.then) {
    Promise.resolve(data).catch(() => {});
    throw Error('unavailable');
  }
  const nodes = Array.isArray(data) ? data : data?.nodes;
  return Array.isArray(nodes) ? { version:[book.apiVersion, book.pluginVersion], nodes:nodes.map(n => {
    if (!n) return null;
    const { id, text, level, kind, floorStart, floorEnd, createdAt, timeLabel, timeEnd, timeStart } = n;
    return { id, text, level, kind, floorStart, floorEnd, createdAt, timeLabel, timeEnd, timeStart };
  }) } : null;
}

// Runtime references never cross the command/query interface. The existing
// row + swipe + epoch check stays bound for the WHOLE run, including renewals.
export function backfillHost({ context, read, config, bind, revision, writable, save, previewing,
  plan, story, emptyState, provider, selectedPage }) {
  function inputs(options) {
    const cfg = config();
    return {
      ...options, tagPatterns:cfg.tagPatterns,
      ...(options.mode==='floors'?{
        customStoryTags:cfg.customStoryTags,customExcludeTags:cfg.customExcludeTags,inputLimit:cfg.input,
        checkFloor:(row,i,note)=>!!selectedPage?.(read(),context()?.chat,i,row,note),
      }:{}),
      baibaiHistory:externalHistory(options.preferBaiBaiDigest),
      selectStory:raw => story(raw, cfg),
    };
  }
  function forecast(options) {
    return plan(context()?.chat || [], read()?.state, inputs(options));
  }
  function capture(options, reset, repairFloor=null) {
    const repair=repairFloor!==null;
    if(repair&&(reset||options.mode!=='floors'||!Number.isSafeInteger(repairFloor)||repairFloor<1||
       String(repairFloor)!==options.floors))return {error:'unavailable'};
    const ctx = context(), store = read(), scope = chatKey(ctx);
    if (!store || !scope || !ctx.chat?.length) return { error:'no-chat' };
    if (previewing()) return { error:'preview' };
    if (!writable(store)) return { error:'rejected' };
    if (!supported(store.state) || (store.backfillHead != null &&
        !/^[a-f0-9]{32}$/.test(store.backfillHead))) return { error:'unsupported' };
    const fixed = bind(store);
    // These flags can change without a text edit or swipe. A queued
    // preview no longer describes the same story when either one changes.
    const mode=m=>(m?.extra?.world_engine_non_story===true?1:0)|
      (m?.extra?.destined_discussion?.mode==='discussion'?2:0);
    const marks=ctx.chat.map(mode);
    const history = reset ? null : inputs(options);
    const policy = () => {
      const cfg = reset ? null : config();
      return JSON.stringify([store.summary, store.livingPrefs, cfg, profileInputs(context(), cfg?.route)]);
    };
    const dependencies = policy();
    const source = JSON.stringify(history?.baibaiHistory);
    const exact=!reset&&options.mode==='floors';
    // Revalidate selected swipes as well as the host row snapshot. No fact or
    // draft of a different swipe can authorize this request.
    const selections=new Map();
    let review;
    if(repair)history.repairFloor=repairFloor;
    const inspect=(row,i,note)=>selectedPage?.(store,ctx.chat,i,row,note,repair&&i===repairFloor);
    if(exact)history.checkFloor=(row,i,note)=>{
      const page=inspect(row,i,note);
      if(!page)return false;
      if(repair){
        if(!page.repairKey||!page.conflictReason||i!==repairFloor)return false;
        review={reason:page.conflictReason,swipe:row.swipe_id??0};
      }
      selections.set(i,{key:page.key,archiveKey:page.archiveKey,repairKey:page.repairKey});
      return true;
    };
    const stillSelected=()=>{
      for(const [i,expected] of selections){
        const page=inspect(ctx.chat[i],i);
        if(!page||page.key!==expected.key||page.archiveKey!==expected.archiveKey||page.repairKey!==expected.repairKey)return false;
      }
      return true;
    };
    const initialHead = store.backfillHead,branch=progressScope(ctx);
    if(!branch)return {error:'unsupported'};
    const initialTrail=readTrail(store,branch,initialHead);
    let trail=initialTrail;
    let expected = store.state, head = initialHead, rev = revision(store), content = graphText(expected);
    const valid = () => {
      try {
        return fixed() && !previewing() && marks.every((flag,i)=>flag===mode(ctx.chat[i])) && (reset ||
          source === JSON.stringify(externalHistory(options.preferBaiBaiDigest))) &&
          dependencies === policy() && read() === store && chatKey(context()) === scope &&
          progressScope(context())===branch && JSON.stringify(readTrail(store,branch,head))===JSON.stringify(trail) &&
          store.backfillHead === head && revision(store) === rev && store.state === expected &&
          content === graphText(expected) && stillSelected() && fixed();
      } catch { return false; }
    };
    const state = content ? JSON.parse(content) : emptyState();
    const planned = reset ? null : plan(ctx.chat, state, history);
    const publish = (draft, nextHead) => {
      const next = clone(draft);
      const text = graphText(next);
      if (!supported(next) || !valid()) return false;
      if (expected && Object.hasOwn(expected, 'customAvatars')) next.customAvatars = expected.customAvatars;
      let fields;
      if(exact){
        const i=next.backfillMeta?.sources?.at(-1)?.anchor;
        if(!selections.has(i))return false;
        const page=inspect(ctx.chat[i],i),proof=selections.get(i);
        if(!page||page.key!==proof.key||page.archiveKey!==proof.archiveKey||page.repairKey!==proof.repairKey)return false;
        // Preserve holds, time markers and revision history. A backfill
        // receipt is expressly not a live ep_delta confirmation.
        const old=store.storyEditions?.[i];
        let accepted=old&&typeof old==='object'?{...old,archiveKey:proof.archiveKey}:page;
        if(repair){
          // Receipt for the archive only. The conflicting inline block stays held.
          const {conflictReason, ...held}=page;
          accepted={...(typeof old==='object'?old:{}),...held,ignore:true};
          delete accepted.confirmed;
          delete accepted.archiveKey;
        }
        fields={storyEditions:{...store.storyEditions,[i]:accepted}};
      }
      const nextTrail=advanceTrail(branch,head,trail,nextHead);
      if (!save(store, next, nextHead, {...fields,backfillTrail:nextTrail})) return false;
      trail=nextTrail;
      // No post-write re-binding to whatever the host happens to expose next.
      expected = next;
      head = nextHead;
      rev++;
      content = text;
      return rev;
    };
    return { store, state, hasState:!!expected, valid, publish, plan:planned, review,
      withWriter:fn => withOrigin(scope, initialHead, fn,{scope:branch,trail:initialTrail}) };
  }
  return { read, capture, forecast, provider };
}
