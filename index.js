// 世界引擎 · 阶段 2：自动建图
//
// 契约（SillyTavern 1.19+）：
//   manifest.generate_interceptor = "weGenerateInterceptor"
//   ST 调用 globalThis.weGenerateInterceptor(chat, contextSize, abort, type)
//
// 刻意不用静态 import 引酒馆模块：不同版本加载路径不一致，
// 走全局 SillyTavern.getContext() 更稳。

const MODULE = 'world_engine';
const WE_LINK_INSTALL = true;
const PLUGIN_VERSION = 'v0.11.4';
// 酒馆助手（JS-Slash-Runner）脚本版由加载器预先设置该标记；扩展版为 false
const SCRIPT_MODE = typeof __weAttempt!=='undefined' || (globalThis.__WE_SCRIPT_MODE__===true && !globalThis.__WE_BOOT__);
const bootOwner=SCRIPT_MODE ? globalThis.__WE_BOOT__ : null;
const currentBoot=()=>!bootOwner || (globalThis.__WE_BOOT__===bootOwner && bootOwner.attempt===__weAttempt);
// 扩展版与脚本版二选一：先加载者生效，后加载者不再挂钩，避免双重注入
const WE_ALREADY_LOADED = !currentBoot() || Boolean(globalThis.__WORLD_ENGINE_LOADED__);
if(WE_ALREADY_LOADED&&globalThis.__WORLD_ENGINE_LOADED__?.version!==PLUGIN_VERSION){
 globalThis.__WE_CONFLICT__='存在不同版本，请停用旧版并刷新';
 globalThis.toastr?.warning?.(globalThis.__WE_CONFLICT__);
}
if (!WE_ALREADY_LOADED) {
  globalThis.__WORLD_ENGINE_LOADED__ = { mode: SCRIPT_MODE ? 'script' : 'extension', version: PLUGIN_VERSION };
}
const INTERCEPTOR_KEY = 'weGenerateInterceptor';
const DELTA_REGEX_ID = 'world-engine-delta-hide';
const HARO_REGEX_ID = 'world-engine-haro-hide';

const DEFAULT_MEMO = [
  '阿岚与白芷在书铺盘点货物。',
  '阿岚把黄铜钥匙藏进地窖水缸底下。',
  '白芷把东墙暗格的事告诉陈九。',
  '狄先生检查了水缸旁边的痕迹。',
  '二狗说钥匙被扔进了井里。',
].join('');

/* ───────── 设置 ───────── */

function extensionSettings() {
  try {
    const ctx = globalThis.SillyTavern?.getContext?.();
    if (ctx?.extensionSettings) return ctx.extensionSettings;
  } catch { /* ignore */ }
  if (!globalThis.extension_settings) globalThis.extension_settings = {};
  return globalThis.extension_settings;
}

function persistSettings() {
  try { globalThis.SillyTavern?.getContext?.()?.saveSettingsDebounced?.(); } catch { /* ignore */ }
}

function settings() {
  const root = extensionSettings();
  if (!root[MODULE]) root[MODULE] = {};
  const s = root[MODULE];
  if(s.newsRepo==null)s.newsRepo='ranzenlos-bit/world-engine';
  if (typeof s.memo !== 'string') s.memo = DEFAULT_MEMO;
  if (typeof s.speaker !== 'string') s.speaker = '';
  if (!('state' in s)) s.state = null;
  if (typeof s.interceptorEnabled !== 'boolean') s.interceptorEnabled = true;
  if (typeof s.apply !== 'boolean') s.apply = true;
  if (typeof s.onlySystem !== 'boolean') s.onlySystem = true;
  if (typeof s.maskAbsentFloors !== 'boolean') s.maskAbsentFloors = true;
  if (typeof s.perspectiveMode !== 'string') s.perspectiveMode = 'auto';
  if (typeof s.importBook !== 'string') s.importBook = '';
  if (typeof s.loreAsFacts !== 'boolean') s.loreAsFacts = false;
  if (typeof s.includeOtherKinds !== 'boolean') s.includeOtherKinds = false;
  if (typeof s.parseTables !== 'boolean') s.parseTables = true;
  if (typeof s.simEnabled !== 'boolean') s.simEnabled = true;
  if (typeof s.simDepth !== 'string') s.simDepth = 'standard';
  if (typeof s.simDeepActors !== 'number') s.simDeepActors = 3;
  if (typeof s.simDeepEventsPerActor !== 'number') s.simDeepEventsPerActor = 1;
  if (typeof s.simAllowBookWarmup !== 'boolean') s.simAllowBookWarmup = false;
  if (typeof s.wbDictEnabled !== 'boolean') s.wbDictEnabled = true;
  if (typeof s.wbAutoActivateMentioned !== 'boolean') s.wbAutoActivateMentioned = true;
  if (!s.wbDictCustom || typeof s.wbDictCustom !== 'object') s.wbDictCustom = {};
  if (typeof s.simEveryTurns !== 'number') s.simEveryTurns = 3;
  if (typeof s.simDailyLimit !== 'number') s.simDailyLimit = 40;
  if (typeof s.simDailyCount !== 'number') s.simDailyCount = 0;
  if (typeof s.simDailyDate !== 'string') s.simDailyDate = '';
  if (typeof s.simLastTurn !== 'number') s.simLastTurn = -1;
  if (typeof s.simCustomPrompt !== 'string') s.simCustomPrompt = '';
  if (typeof s.worldFeedInject !== 'boolean') s.worldFeedInject = true;
  if (typeof s.worldFeedOmniscient !== 'boolean') s.worldFeedOmniscient = false;
  if (typeof s.sceneEchoInject !== 'boolean') s.sceneEchoInject = true;
  if (typeof s.includeUserInPresent !== 'boolean') s.includeUserInPresent = false;
  if (typeof s.maskTaggedOnly !== 'boolean') s.maskTaggedOnly = true;
  if (!s.simLastResult || typeof s.simLastResult !== 'object') s.simLastResult = null;
  if (!('simLastSkip' in s)) s.simLastSkip = null;
  if (typeof s.schemaOverride !== 'string') s.schemaOverride = '';
  if (!s.provider || typeof s.provider !== 'object') s.provider = {};
  if (typeof s.provider.stream !== 'boolean') s.provider.stream = true;
  if (typeof s.oocMode !== 'string') s.oocMode = 'off';
  if (typeof s.customStoryTags !== 'string') s.customStoryTags = '';
  if (typeof s.customExcludeTags !== 'string') s.customExcludeTags = '';
  if (typeof s.usePromptOnlyRegex !== 'boolean') s.usePromptOnlyRegex = true;
  if (typeof s.simContextChars !== 'number') s.simContextChars = 15000;
  if (![2, 4, 6, 8].includes(Number(s.simRecentFloors))) s.simRecentFloors = 4;
  if (!['compact', 'standard', 'detailed'].includes(s.echoDensity)) s.echoDensity = 'standard';
  if (typeof s.macroEnabled !== 'boolean') s.macroEnabled = true;
  if (typeof s.macroEverySimRuns !== 'number') s.macroEverySimRuns = 2;
  if (typeof s.macroFateOmenEnabled !== 'boolean') s.macroFateOmenEnabled = true;
  if (!s.fillCache || typeof s.fillCache !== 'object') s.fillCache = {};
  if (typeof s.fillMaxBatches !== 'number') s.fillMaxBatches = 3;
  if (!Array.isArray(s.reviewList)) s.reviewList = [];
  if (!Array.isArray(s.logs)) s.logs = [];
  if (typeof s.logDropped !== 'number') s.logDropped = 0;
  if (typeof s.tagPatterns !== 'string') s.tagPatterns = '<记忆回溯>';
  if (typeof s.manualSpeaker !== 'string') s.manualSpeaker = '';
  if (!('lastReport' in s)) s.lastReport = null;

  // 阶段 2
  if (typeof s.autoGraph !== 'boolean') s.autoGraph = true;
  if (typeof s.stripDeltaToExtra !== 'boolean') s.stripDeltaToExtra = true;
  if (typeof s.theme !== 'string') s.theme = 'classical-ink';
  if (!('lastGraph' in s)) s.lastGraph = null;
  if (!s.customAvatars || typeof s.customAvatars !== 'object') s.customAvatars = {};

  // 哈罗记忆库桥接
  if (typeof s.bridgeMode !== 'string') s.bridgeMode = 'auto';
  if (typeof s.bridgeYieldDelta !== 'boolean') s.bridgeYieldDelta = true;
  if (typeof s.bridgeParseHaroDelta !== 'boolean') s.bridgeParseHaroDelta = true;
  if (typeof s.bridgeYieldFloorMask !== 'boolean') s.bridgeYieldFloorMask = true;
  if (typeof s.bridgeSkipHaroPrompts !== 'boolean') s.bridgeSkipHaroPrompts = true;

  // 「实际改写」按用户要求记住开关；开启时面板会常驻警示条，
  // 并且拦截报告里每一条都标明是改写而非仅报告，避免"忘了它还开着"。
  return s;
}

/* ───────── 核心模块（动态加载） ───────── */

const coreUrl = rel => {
  // 脚本版：模块已由加载器打包成 blob 地址
  const map = globalThis.__WE_MODULE_URLS__;
  if (map && typeof map === 'object') {
    const key = String(rel).replace(/^\.\//, '');
    if (map[key]) return map[key];
  }
  return new URL(rel, import.meta.url).href;
};

let core = null;
async function loadCore() {
  if (core) return core;
  const mods = await Promise.all([
    './src/core/facts.mjs', './src/core/filter.mjs', './src/core/interceptor.mjs',
    './src/core/delta.mjs', './src/core/rules.mjs', './src/core/worldbook.mjs',
    './src/core/normalize.mjs', './src/core/bookschema.mjs', './src/core/roster.mjs',
    './src/core/skeleton.mjs', './src/core/llmFill.mjs', './src/core/provider.mjs',
    './src/core/logger.mjs', './src/core/tables.mjs', './src/core/heat.mjs',
    './src/core/arcs.mjs', './src/core/echo.mjs', './src/core/haroBridge.mjs', './src/core/baibaiBridge.mjs',
    './src/core/simulate.mjs', './src/core/worldfeed.mjs', './src/core/backfill.mjs',
    './src/core/integrations.mjs', './src/core/living.mjs', './src/core/cadence.mjs', './src/core/mode_guard.mjs', './src/core/worldbook_dict.mjs', './src/core/macro_world.mjs',
  ].map(u => import(coreUrl(u))));
  core = Object.assign({}, ...mods);
  return core;
}

let fixtureCache = null;
async function loadFixture() {
  if (fixtureCache) return fixtureCache;
  if (globalThis.__WE_FIXTURE__ && typeof globalThis.__WE_FIXTURE__ === 'object') {
    fixtureCache = structuredClone(globalThis.__WE_FIXTURE__);
    return fixtureCache;
  }
  const res = await fetch(coreUrl('./test/fixture-12floors.json'));
  if (!res.ok) throw new Error(`读取测试剧本失败：HTTP ${res.status}`);
  fixtureCache = await res.json();
  return fixtureCache;
}

/* ───────── 上下文工具 ───────── */

function ctxInfo() {
  try { return globalThis.SillyTavern?.getContext?.() || null; } catch { return null; }
}

/* 图谱状态存「聊天自己」的 chatMetadata：
   1) 跟着 .jsonl 走，换设备/清浏览器不丢
   2) 多个窗口同时开着也互不覆盖（不再和全服务器共享的设置打架） */
const revisions = new WeakMap();
const cloneGraph = data => data == null ? data : JSON.parse(JSON.stringify(data));
const CHAT_KEY = 'world_engine_v1';

function chatStore() {
  const ctx = ctxInfo();
  const md = ctx?.chatMetadata;
  if (!md || typeof md !== 'object') return null;
  if (!md[CHAT_KEY] || typeof md[CHAT_KEY] !== 'object') {
    md[CHAT_KEY] = { state: null, lastGraph: null, summary: '', simLastTurn: -1, simLastScene: '' };
  } else {
    if (typeof md[CHAT_KEY].simLastTurn !== 'number') md[CHAT_KEY].simLastTurn = -1;
    if (typeof md[CHAT_KEY].simLastScene !== 'string') md[CHAT_KEY].simLastScene = '';
  }
  if(!md[CHAT_KEY].livingPrefs&&core?.preferences&&settings().simAllowBookWarmup===true)core.preferences(md[CHAT_KEY]).warm=true;
  return md[CHAT_KEY];
}

function loadChatState() {
  const store = chatStore();
  const st = store?.state;
  return st && typeof st === 'object' ? st : null;
}

function saveChatState(state, lastGraph) {
  const store = chatStore();
  if (!store) return false;
  store.state = state;
  if (lastGraph !== undefined) store.lastGraph = lastGraph;
  // Host metadata saves rewrite the entire chat. Only update the live metadata.
  revisions.set(store, (revisions.get(store) || 0) + 1);
  return true;
}

function chatLastGraph() {
  const store = chatStore();
  return store?.lastGraph || null;
}

function chatSummary() {
  const store = chatStore();
  return store?.summary || '';
}

function setChatSummary(text) {
  const store = chatStore();
  if (!store) return false;
  store.summary = String(text || '');
  // Host metadata saves rewrite the entire chat. Only update the live metadata.
  revisions.set(store, (revisions.get(store) || 0) + 1);
  return true;
}

// Legacy global fixtures must never be used for generation or chat edits.
let previewFixture = null;
function activeState() { return loadChatState(); }

let simRunning = false;
let simulationEpoch = 0;
// Only a prior, data-identical row may be reconstructed during local receipt.
// Never use this exception for the current reply, backfill, API or paid commits.
function sameHistoryRow(a,b,depth=0) {
  if (Object.is(a,b)) return true;
  if (!a || !b || typeof a!=='object' || typeof b!=='object' || depth>24) return false;
  const proto=Object.getPrototypeOf(a);
  if (proto!==Object.getPrototypeOf(b) || ![null,Object.prototype,Array.prototype].includes(proto)) return false;
  const keys=Reflect.ownKeys(a);
  return keys.length===Reflect.ownKeys(b).length && keys.every(k=>{
    const x=Object.getOwnPropertyDescriptor(a,k), y=Object.getOwnPropertyDescriptor(b,k);
    return y && 'value' in x && 'value' in y && sameHistoryRow(x.value,y.value,depth+1);
  });
}
function bindAdvance({ watchState = true, receiptFloor = -1, initialFloor = -1 } = {}) {
  const ctx=ctxInfo(), store=chatStore(), epoch=simulationEpoch;
  const {chatId,characterId,groupId,chatMetadata,chat}=ctx || {};
  const state=store?.state, revision=revisions.get(store);
  // Keep string references, not a serialized copy of large MVU attachments.
  // ST saveReply emits MESSAGE_RECEIVED before it creates swipe 0 for a new
  // non-streaming message. Only an automatic run on that exact row may see
  // this one-time initialization. Real edits and swipes also advance epoch.
  const last=chat?.[initialFloor];
  const pendingFirst=last && initialFloor===chat.length-1 && last.swipe_id===undefined &&
    last.swipes===undefined && last.swipe_info===undefined;
  const rows=chat?.map(m=>[m, msgText(m), m?.swipe_id, m?.is_user, m?.is_system, m?.role, m?.name]);
  return () => {
    const now=ctxInfo();
    return !!store && !!rows && simulationEpoch===epoch && now?.chatId===chatId &&
      now.characterId===characterId && now.groupId===groupId && now.chatMetadata===chatMetadata &&
      now.chatMetadata?.[CHAT_KEY]===store && (!watchState ||
        (store.state===state && revisions.get(store)===revision)) &&
      now.chat?.length===rows.length && rows.every(([m,text,swipe,user,system,role,name],i)=>
        m?.is_user===user && m?.is_system===system && m?.role===role && m?.name===name &&
        msgText(m)===text && (now.chat[i]===m || (i<receiptFloor && sameHistoryRow(m,now.chat[i]))) &&
        (m?.swipe_id===swipe || (pendingFirst && i===initialFloor && m===last && m.swipe_id===0 &&
          Array.isArray(m.swipes) && m.swipes.length===1 && m.swipes[0]===text &&
          Array.isArray(m.swipe_info) && m.swipe_info.length===1 && m.swipe_info[0]!=null))) &&
      globalThis.__WORLD_ENGINE_API__?.ready===true;
  };
}

/** 统一构造副 API 实例（面板与自动任务共用） */
function buildProvider(coreMod, advance=false, automatic=false, slotId=null, taskValid=null) {
  const ctx = ctxInfo(), c = coreMod || core, owner=ctx?.chatMetadata?.[CHAT_KEY];
  const valid=taskValid || (advance ? bindAdvance() : ()=>true);
  const meter=c.createRequestMeter({
    settings, day:todayKey, save:persistSettings, automatic,
    limit:advance ? settings().simRequestLimit : 0,
    current:()=> valid() && (!advance || (chatStore()===owner && (!automatic || settings().simEnabled))),
  });
  const cfg=settings();
  c.initSlots(cfg);
  const slot=cfg.apiSlots[slotId??cfg.activeSlot];
  const config={...(slotId===null?cfg.provider:slot.config)};
  const begin=meter.begin;
  meter.begin=(...args)=>{
    const finish=begin(...args), stats=c.recordSlot(slot).begin();
    return (ok,out,usage)=>{stats(ok,finish(ok,out,usage));persistSettings()};
  };
  const p=c.createProvider({
    config, automatic, meter,
    logger: (coreMod || core).logger || null,
    profileSender: async (id, prompt, maxTokens) => {
      const svc = ctx?.ConnectionManagerRequestService;
      if (!svc) throw new Error('酒馆没有连接配置档服务');
      return await svc.sendRequest(id, prompt, maxTokens);
    },
  });
  if (advance || taskValid) {
    const complete=p.complete.bind(p);
    p.valid=valid;
    p.complete=async opts=>{
      if (!valid()) throw Error("任务已失效");
      const result=await complete(opts);
      if (!valid()) {
        p.meter.run.stopped='原存档或楼层已改变，丢弃迟到结果';
        throw Error(p.meter.run.stopped);
      }
      return result;
    };
  }
  return p;
}

/** 当前场景地点：优先前台剧情最后一条有地点的事实（排除后台 sim），其次有地点的角色 */
function guessScenePlace(state) {
  if (!state) return null;
  const fgWithPlace = (state.facts || []).filter(f => f.placeId && f.origin !== 'sim');
  if (fgWithPlace.length) return fgWithPlace[fgWithPlace.length - 1].placeId;
  const a = (state.actors || []).find(x => x.place && x.alive !== false);
  return a ? a.place : null;
}

function todayKey() {
  const d = new Date();
  const p2 = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

function initCadence(reset=false) {
  const ctx=ctxInfo(), store=chatStore(), s=settings();
  if (!core || !store || !Array.isArray(ctx?.chat)) return;
  if (reset) delete store.cadence;
  const q=core.syncCadence(store,ctx.chat.length,s.simEveryTurns,s.cadenceEpoch);
  return q;
}

function parseCustomStoryTags(s) {
  return String(s?.customStoryTags || '').split(/[,，\n\s]+/).map(x => x.trim().replace(/^<|>$/g, '')).filter(Boolean);
}

function parseCustomExcludeTags(s) {
  return String(s?.customExcludeTags || '').split(/[,，\n\s]+/).map(x => x.trim().replace(/^<|>$/g, '')).filter(Boolean);
}

function collectPromptOnlyRegexes(s) {
  if (s?.usePromptOnlyRegex === false) return [];
  const es = extensionSettings();
  const list = Array.isArray(es?.regex) ? es.regex : (Array.isArray(globalThis?.regex_scripts) ? globalThis.regex_scripts : []);
  return list.filter(r =>
    r &&
    r.disabled !== true &&
    r.promptOnly === true &&
    (!Array.isArray(r.placement) || !r.placement.length || r.placement.includes(2))
  );
}

let wbDictCache = { key: '', dict: null, sources: [] };

function bookFingerprint(book) {
  if (!book || typeof book !== 'object') return '';
  const raw = Array.isArray(book.entries) ? book.entries : (typeof book.entries === 'object' && book.entries ? Object.values(book.entries) : []);
  if (!raw.length) return '0';
  const head = raw.slice(0, 4).map(e => String(e?.comment || e?.name || e?.key?.[0] || '').trim()).join(',');
  const tail = String(raw[raw.length - 1]?.comment || raw[raw.length - 1]?.name || '').trim();
  return `${raw.length}|${head}|${tail}`;
}

/** 0 调用加载当前角色内嵌/绑定世界书及用户所选参考书（同源自动去重，并入随身字典补漏卡） */
async function getWorldbookDictionary(c, { force = false } = {}) {
  const s = settings();
  if (!force && !s.wbDictEnabled) return null;
  const ctx = ctxInfo();
  const char = ctx?.characters?.[ctx?.characterId];
  const embedded = char?.data?.character_book || null;
  const boundName = String(char?.data?.extensions?.world || '').trim();
  const extraName = (s.importBook && s.importBook !== '__embedded__' && s.importBook !== boundName)
    ? String(s.importBook).trim()
    : '';
  const customKeys = [...new Set(['__embedded__', boundName, extraName, String(s.importBook || '').trim()].filter(Boolean))];
  const customCount = customKeys.reduce((sum, k) => sum + (Array.isArray(s.wbDictCustom?.[k]) ? s.wbDictCustom[k].length : 0), 0);
  const currentBook=bindAdvance({watchState:false});
  const cacheKey = `${ctx?.chatId}|${ctx?.characterId ?? ''}|${char?.name || ''}|${boundName}|${extraName}|c${customCount}`;
  if (!force && wbDictCache.key === cacheKey && wbDictCache.dict) {
    return wbDictCache.dict;
  }

  const books = [];
  const sources = [];
  const seenFp = new Set();

  if (embedded?.entries) {
    const fp = bookFingerprint(embedded);
    if (fp) seenFp.add(fp);
    books.push(embedded);
    sources.push('角色内嵌世界书');
  }
  if (boundName && ctx?.loadWorldInfo) {
    try {
      const bw = await ctx.loadWorldInfo(boundName);
      if (bw?.entries) {
        const fp = bookFingerprint(bw);
        if (fp && seenFp.has(fp)) {
          if (sources[0] === '角色内嵌世界书') sources[0] = `角色内嵌与绑定「${boundName}」（同源已去重）`;
        } else {
          if (fp) seenFp.add(fp);
          books.push(bw);
          sources.push(`绑定:${boundName}`);
        }
      }
    } catch { /* ignore */ }
  }
  if (extraName && ctx?.loadWorldInfo) {
    try {
      const ew = await ctx.loadWorldInfo(extraName);
      if (ew?.entries) {
        const fp = bookFingerprint(ew);
        if (!fp || !seenFp.has(fp)) {
          if (fp) seenFp.add(fp);
          books.push(ew);
          sources.push(`字典:${extraName}`);
        }
      }
    } catch { /* ignore */ }
  }

  const extraEntries = [];
  const seenCustom = new Set();
  for (const k of customKeys) {
    for (const item of Array.isArray(s.wbDictCustom?.[k]) ? s.wbDictCustom[k] : []) {
      const nm = String(item?.name || '').trim().toLowerCase();
      if (!nm || seenCustom.has(nm)) continue;
      seenCustom.add(nm);
      extraEntries.push(item);
    }
  }

  const dict = c.buildWorldbookDictionary
    ? c.buildWorldbookDictionary(c.cleanBooks(books), { extraEntries })
    : { entries: [], byKey: new Map(), stats: { rawEntries: 0, acceptedChars: 0, skippedNonChar: 0, fromLlmDict: 0 } };
  if (!currentBook()) return null;
  wbDictCache = { key: cacheKey, dict, sources, books };
  return dict;
}

async function collectCurrentWorldbooks(c) {
  const s = settings();
  if (s.wbDictEnabled) {
    await getWorldbookDictionary(c);
    if (Array.isArray(wbDictCache.books)) return wbDictCache.books;
  }
  const ctx = ctxInfo();
  const char = ctx?.characters?.[ctx?.characterId];
  const books = [];
  const seenFp = new Set();
  const pushBook = (b) => {
    if (!b?.entries) return;
    const fp = bookFingerprint(b);
    if (fp && seenFp.has(fp)) return;
    if (fp) seenFp.add(fp);
    books.push(b);
  };
  pushBook(char?.data?.character_book);
  const boundName = String(char?.data?.extensions?.world || '').trim();
  if (boundName && ctx?.loadWorldInfo) {
    try { pushBook(await ctx.loadWorldInfo(boundName)); } catch { /* ignore */ }
  }
  return books;
}

/** 扫描最近 3 轮提纯正文，0 调用按需激活正文明确提到的世界书人物（绝不批量灌僵尸） */
async function autoActivateMentionedForChat(c, state, floor, chatOverride = null) {
  const s = settings();
  if (!state || !s.wbDictEnabled || !s.wbAutoActivateMentioned || !c.activateMentionedActorsFromText) {
    return { activated: [], enriched: [] };
  }
  const valid=bindAdvance();
  const dict = await getWorldbookDictionary(c);
  if (!valid() || !dict?.entries?.length) return { activated: [], enriched: [] };
  const chatList = Array.isArray(chatOverride) ? chatOverride : (ctxInfo()?.chat || []);
  const customStoryTags = parseCustomStoryTags(s);
  const customExcludeTags = parseCustomExcludeTags(s);
  const promptOnlyRegexes = collectPromptOnlyRegexes(s);
  const turns = c.recentTurns
    ? c.recentTurns(chatList, 3, { customStoryTags, customExcludeTags, promptOnlyRegexes })
    : [];
  const text = turns.map(t => t.text || '').join('\n');
  if (!text.trim()) return { activated: [], enriched: [] };

  const res = c.activateMentionedActorsFromText(state, dict, text, {
    floor,
    maxActivate: 4,
    excludeNames: [currentUserName()],
  });
  if (res.activated.length || res.enriched.length) {
    c.buildCanonical?.(state);
    // The caller owns the final commit.
    c.logger?.info('worldbook', '正文提及按需激活人物', res);
  }
  return res;
}

function buildSimExclusions(c, state, s, worldbookDict = null) {
  const userName = currentUserName();
  const speakerName = currentSpeakerName();
  const userActorId = state && c.resolveActorId ? c.resolveActorId(state, userName) : null;
  const pers = state && c.resolvePerspective
    ? c.resolvePerspective(state, {
        manualSpeaker: s.manualSpeaker,
        charName: speakerName,
        userName,
        mode: s.perspectiveMode,
        includeUserInPresent: false,
      })
    : null;
  const excludeActorIds = [...new Set([userActorId, ...(pers?.actorIds || [])].filter(Boolean))];
  const idSet = new Set(excludeActorIds);
  const baseNames = new Set([userName, speakerName].filter(Boolean));
  for (const a of state?.actors || []) {
    if (!a || !idSet.has(a.id)) continue;
    if (a.name) baseNames.add(a.name);
    for (const al of a.aliases || []) if (al) baseNames.add(al);
  }
  const expandedNames = (worldbookDict && c.expandExcludeAliases)
    ? c.expandExcludeAliases(worldbookDict, [...baseNames])
    : [...baseNames];
  return { excludeActorIds, excludeActorNames: expandedNames };
}

/** 自动与手动共用的三档推演总入口（lite / standard / deep），内置额度降级 */
async function executeWorldAdvance({ c, provider, state, chat, floor, remaining, curPlaceName = '', onProgress = null }) {
  const s = settings();
  if (s.simRequestLimit>0) remaining=Math.min(remaining,s.simRequestLimit);
  const worldbookDict = s.wbDictEnabled ? await getWorldbookDictionary(c) : null;
  if(!provider.valid()) throw Error("原档已变化");
  if (s.wbDictEnabled && s.wbAutoActivateMentioned && worldbookDict) {
    await autoActivateMentionedForChat(c, state, floor, chat);
  }
  if(!provider.valid()) throw Error("原档已变化");
  const scene = guessScenePlace(state);
  const { excludeActorIds, excludeActorNames } = buildSimExclusions(c, state, s, worldbookDict);
  const customStoryTags = parseCustomStoryTags(s);
  const customExcludeTags = parseCustomExcludeTags(s);
  const promptOnlyRegexes = collectPromptOnlyRegexes(s);
  const books = c.cleanBooks(await collectCurrentWorldbooks(c));
  if(!provider.valid())throw Error('聊天已改变');
  const prefs=c.preferences(chatStore()), env=c.environment(books,chat,prefs), l=c.life(state);
  c.remember(state,floor);
  c.advanceClocks(l,env,'',floor);
  const recentFloorCount = [2, 4, 6, 8].includes(Number(s.simRecentFloors)) ? Number(s.simRecentFloors) : 4;
  const maxContextChars = c.DEFAULT_SIM_SAFETY_CHARS || 36000;
  const pool = c.selectCandidates(state, {
    focusPlaceId: scene, floor, limit: Math.max(12,state.actors.length), chat: chat || [],
    worldbookDict, excludeActorIds, excludeActorNames, preferOffscreen: true, coldStartMax:0,
  });

  if(prefs.warm||prefs.allow){
    for(const actor of state.actors)if(actor.alive!==false&&!excludeActorIds.includes(actor.id)&&!excludeActorNames.includes(actor.name)&&!pool.some(x=>x.actor===actor))
      pool.push({actor,score:0,reasons:[]});
  }
  const candidates=c.choose(state,prefs,pool,chat,currentUserName(),env,floor);
  const ctx=c.policyContext(state,prefs,env,candidates,currentUserName());
  const mw=c.ensureMacroWorld(state);
  const eligible=mw.events.some(e=>e.status==='active'&&(!env.locked||e.world===env.world));
  const crisis=!env.locked&&state.facts.slice(-8).some(x=>!x.isSecret&&/战争|政变|封城|危机|灾害/.test(x.content));
  if(prefs.parallel==='native')return {ok:true,skipped:'原卡优先，保留知情边界',callsUsed:0};
  if(s.macroEnabled!==false&&(eligible||crisis||candidates.length))mw.simRunsSinceMacro++;
  const wantsMacro=s.macroEnabled!==false && c.shouldRunMacroWorld(state,{macroEverySimRuns:s.macroEverySimRuns||2}) &&
    (eligible||!env.locked&&candidates.some(x=>x.task.goal&&/势力|局势|战争|公会|商路|危机/.test(x.task.goal))||crisis);
  const merge=s.simDepth==='lite'&&wantsMacro&&!!candidates.length;
  c.wrapPolicy(provider,state,ctx,floor,merge);
  chat=chat.filter(m=>!c.parallelFloor(m));
  if(!candidates.length&&!wantsMacro){
    return {ok:true,skipped:eligible?'世界事件尚未到检查周期':'无符合接触条件且有行动需求的角色',callsUsed:0,candidates:[]};
  }
  const common = {
    provider, state, chat: chat || [], candidates, worldbookDict, floor,
    summarySoFar: chatSummary(),
    customPrompt: s.simCustomPrompt,
    customStoryTags,
    customExcludeTags,
    promptOnlyRegexes,
    books,
    recentFloorCount,
    maxContextChars,
    excludeActorIds,
    excludeActorNames,
  };

  const batch=provider.meter.run;
  const deep=s.simDepth==='deep' && remaining>=3;
  batch.estimate=Math.min(remaining, (deep ? 2 + Math.min(s.simDeepActors,candidates.length || s.simDeepActors) : s.simDepth==='lite'?1:3) + (wantsMacro&&!merge?1:0));
  batch.selected=s.simDepth==='lite'?candidates.length:0;
  let res;
  if(!candidates.length){
    batch.estimate=1;
    res={ok:true,events:[],summary:chatSummary(),callsUsed:0};
  }else if (s.simDepth === 'lite') {
    onProgress?.('精简推演中（1 次副 API）…');
    res = await c.runSimulation(common);
  } else if (s.simDepth === 'deep' && c.runDeepWorldPipeline) {
    res = await c.runDeepWorldPipeline({
      ...common,
      budgetRemaining: remaining,
      targetActors: s.simDeepActors,
      eventsPerActor: s.simDeepEventsPerActor,
      allowWarmup: false,
      focusPlaceName: curPlaceName,
      onProgress,
    });
  } else {
    onProgress?.('标准推演中（导演 → 演绎 → 按需整理）…');
    res = await c.runWorldPipeline({ ...common, budgetRemaining: remaining });
  }
  if (batch.stopped) throw new Error(batch.stopped);
  if (res.ok) {
    for(const x of candidates){
      if(x.actor.lastSimFloor===floor){x.task.miss=0;x.task.last=floor}
      else x.task.miss++;
    }
    if(merge&&ctx.merged){
      res.macroResult={ok:true,applied:c.applyMacroUpdates(state,ctx.merged,{floor})};
      for(const e of mw.events)if(!e.world)e.world=env.world;
      res.macroRan=true;
    }
    const afterBudget=Math.max(0,Number(remaining)-batch.calls);
    if(wantsMacro&&!merge&&afterBudget>0){
      onProgress?.('宏观大世界事件引擎正在推演大局势力与天象…');
      const turnDigest = (c.recentTurns?.(chat || [], 3, { customStoryTags, customExcludeTags, promptOnlyRegexes }) || [])
        .map(t => t.text || '').join('\n');
      const mr = await c.runMacroWorldAdvance({
        state, books, chatText: turnDigest, floor, provider,
        customPrompt: s.simCustomPrompt,
        fateOmenEnabled: s.macroFateOmenEnabled !== false,
      });
      if (batch.stopped) throw new Error(batch.stopped);
      res.macroCallsUsed = 1;
      res.macroResult = mr;
      if(!mr.ok)throw Error(mr.error||'宏观推进失败');
      for(const e of mw.events)if(!e.world)e.world=env.world;
      if(res.skipped)delete res.skipped;
      res.callsUsed = Number(res.callsUsed ?? 0) + 1;
    }
  }
  l.audit.actual=batch.calls;
  l.audit.selected=batch.selected;
  return { ...res, candidateNames: res.cast || candidates.map(x => x.actor.name) };
}

/** 自动触发推演（不阻塞正文） */
async function maybeRunWorldAdvance(floor, store, cycle, reason='interval') {
  const s = settings();
  if (!s.simEnabled || chatStore()!==store) return;
  const state = store.state;
  let committed=false;
  let provider, skip='', failed=false;
  const recordSkip = why => {
    skip=why;
    s.simLastSkip = { at: stamp(), floor, reason:why };
  };
  if (simRunning) {
    recordSkip('已有推进任务，跳过本周期');
    core.logger?.info('simulate',skip,{cycle,floor,reason,selected:0,estimate:0,calls:0});
    return;
  }
  simRunning = true;
  try {
    const c = core;
    if (!state || !store) {
      recordSkip('当前聊天尚未建立图谱（没有可推演角色，可开启自动建图/随身字典激活或使用旧存档回填）');
      return;
    }
    const ctx = ctxInfo();
    const curMsg = Number.isFinite(floor) ? ctx?.chat?.[floor] : null;
    if (curMsg && c.isNonStoryReply?.(msgText(curMsg), curMsg.extra)) {
      c.logger?.info('simulate', '当前楼层属于场外/特殊模式，跳过后台推进', { floor });
      recordSkip('当前楼层属于场外/特殊模式（自动跳过）');
      return;
    }
    provider = buildProvider(c,true,true,null,bindAdvance({initialFloor:floor}));
    if (!provider.isConfigured()) {
      c.logger?.warn('simulate', '副 API 未配置，世界推进已跳过');
      recordSkip('副 API 尚未配置完成（请到「副 API」页填写端点或选配置档并保存）');
      return;
    }
    const today = todayKey();
    if (s.simDailyDate !== today) { s.simDailyDate = today; s.simDailyCount = 0; }
    const remaining = c.budgetLeft(s.simDailyCount, s.simDailyLimit);
    if (remaining <= 0) {
      recordSkip(`今日副 API 额度已达上限（${s.simDailyCount}/${s.simDailyLimit}）`);
      return;
    }

    const scene = guessScenePlace(state);
    const curPlaceName = state.places?.find(p => p.id === scene)?.name || '';
    const draft=cloneGraph(state);
    const r = await executeWorldAdvance({
      c, provider, state:draft, chat: ctx?.chat || [], floor, remaining, curPlaceName,
    });
    if (!provider.valid() || store!==chatStore() || store.state!==state) return;
    if (r.skipped) {
      c.logger?.info('simulate', r.skipped);
      recordSkip(r.skipped);
      return;
    }
    s.simLastSkip = null;

    const callsUsed = provider.meter.run.calls;
    if (!r.ok) {
      failed=true;
      s.simLastResult = { at: stamp(), ok: false, error: r.error, callsUsed };
      persistSettings();
      c.logger?.warn('simulate', '推演解析失败', { error: r.error, callsUsed });
      try { refs?.paintStatus?.(); refs?.paintProvider?.(); refs?.paintSim?.(); } catch { /* ignore */ }
      return;
    }
    Object.assign(state,draft);
    store.simLastTurn = floor;
    store.simLastScene = scene || '';
    setChatSummary(r.summary);
    saveChatState(state, chatLastGraph());
    committed=true;
    const usedDepth = r.downgradedFrom ? 'standard' : (r.depth || s.simDepth);
    s.simLastResult = {
      at: stamp(), ok: true, depth: usedDepth,
      downgradeReason: r.downgradeReason || '',
      warmupAdded: r.warmupAdded || [],
      callsUsed,
      events: (r.events || []).length, dropped: (r.dropped || []).length,
      moves: (r.moves || []).length, spreads: (r.spreads || []).length,
      interactions: (r.interactions || []).length,
      entryCuesAdded: Number(r.entryCuesAdded) || 0,
      macroRan: Boolean(r.macroCallsUsed),
      arcsCreated: r.arcsChanged?.created || 0, arcsUpdated: r.arcsChanged?.updated || 0,
      compacted: !!r.compacted,
      summary: r.summary, elapsedMs: r.elapsedMs, model: r.model,
      applied: r.applied, candidates: r.candidateNames || [],
      reasons: reason, cycle,
    };
    persistSettings();
    c.logger?.info('simulate', '世界推进完成', {
      depth: usedDepth, callsUsed, events: (r.events || []).length,
      moves: (r.moves || []).length, spreads: (r.spreads || []).length,
      downgraded: r.downgradeReason || undefined,
      summary: r.summary?.slice(0, 40), model: r.model,
    });
    try { refs?.paintStatus?.(); refs?.paintProvider?.(); refs?.paintSim?.(); refs?.paintArcs?.(); refs?.paintMacro?.(); refs?.paintBrowser?.(); } catch { /* ignore */ }
  } catch (e) {
    if (provider && !provider.valid()) return;
    failed=true;
    const error = provider?.meter.run.stopped || '自动推进失败，已停止，下一周期再检查';
    s.simLastResult = {at:stamp(),ok:false,error,callsUsed:provider?.meter.run.calls||0};
    core.logger?.error('simulate',error,{cycle,floor});
  } finally {
    simRunning=false;
    const run=provider?.meter.run;
    const detail={reason,cycle,floor,selected:run?.selected||0,estimate:run?.estimate||0,calls:run?.calls||0,skip,failed};
    if (chatStore()===store && (committed || !provider || provider.valid())) {
      store.lastCycle=detail;
      if (!skip) store.lastSimReport=s.simLastResult;
      if(store.state===state) saveChatState(state,store.lastGraph);
    }
    core.logger?.info('simulate','自动周期结束',detail);
    persistSettings();
    try { refs?.paintSim?.(); refs?.paintProvider?.(); } catch {}
  }
}

function currentSpeakerName() {
  const ctx = ctxInfo();
  return String(ctx?.name2 || '').trim();
}

function currentUserName() {
  const ctx = ctxInfo();
  return String(ctx?.name1 || '').trim();
}

function stamp() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function msgText(m) {
  if (!m) return '';
  if (typeof m.mes === 'string') return m.mes;
  if (typeof m.content === 'string') return m.content;
  return '';
}

/** 汇总当前原版「哈罗记忆库」探测状态与协作策略 */
function currentBridgeContext(coreMod) {
  const c = coreMod || core;
  const s = settings();
  if (!c?.detectHaroEnvironment || !c?.resolveBridgePolicy) {
    return {
      env: { installed: false, enabled: false, hasInterceptor: false, hasBackup: false, backupStats: { npcs: 0, events: 0, facts: 0, edges: 0 }, summaryApi: null },
      policy: { mode: s.bridgeMode || 'auto', coopActive: false, yieldDeltaRule: false, parseHaroDelta: false, yieldFloorMask: false, skipHaroPrompts: true },
    };
  }
  const env = c.detectHaroEnvironment({
    globalObj: globalThis,
    extSettings: extensionSettings(),
    chatMetadata: ctxInfo()?.chatMetadata || null,
  });
  const policy = c.resolveBridgePolicy(s, env);
  return { env, policy };
}

/* ───────── 显示层：隐藏 <ep_delta> 与 <ta_graph_delta>/<graph_op> ───────── */

function ensureDeltaRegex(options = {}) {
  const force = options?.force === true;
  const out = { delta: 'unknown', haro: 'unknown', changed: false };
  try {
    const es = extensionSettings();
    if (!Array.isArray(es.regex)) es.regex = [];
    const deltaPattern = core?.DELTA_HIDE_REGEX || '/\\s*<ep_delta\\b[^<>]*>(?:(?!<ep_delta\\b)[\\s\\S])*?<\\/ep_delta\\s*>/gi';
    const haroPattern = core?.HARO_HIDE_REGEX || '/\\s*(?:<ta_graph_delta\\b[^<>]*>(?:(?!<ta_graph_delta\\b)[\\s\\S])*?<\\/ta_graph_delta\\s*>|<graph_op\\b[^<>]*>(?:(?!<graph_op\\b)[\\s\\S])*?<\\/graph_op\\s*>)/gi';

    // 1. 我方 <ep_delta> 隐藏正则（含旧版升级）
    const dEntry = es.regex.find(r => r?.id === DELTA_REGEX_ID);
    if (!dEntry) {
      es.regex.push({
        id: DELTA_REGEX_ID,
        scriptName: '世界引擎 · 隐藏 <ep_delta>',
        findRegex: deltaPattern,
        replaceString: '',
        trimStrings: [],
        placement: [1, 2, 3],
        disabled: false,
        markdownOnly: true,
        promptOnly: false,
        runOnEdit: true,
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
      });
      out.delta = 'added';
      out.changed = true;
    } else if (dEntry.findRegex !== deltaPattern || !dEntry.markdownOnly || dEntry.promptOnly) {
      dEntry.findRegex = deltaPattern;
      dEntry.markdownOnly = true;
      dEntry.promptOnly = false;
      dEntry.runOnEdit = true;
      dEntry.placement = [1, 2, 3];
      out.delta = 'updated';
      out.changed = true;
    } else {
      out.delta = dEntry.disabled ? 'disabled' : 'ok';
    }

    // 2. 原版 <ta_graph_delta>/<graph_op> 隐藏正则：若原版哈罗已有启用正则则主动避让，否则自动兜底
    const otherHaroRegexActive = es.regex.some(r =>
      r && r.id !== HARO_REGEX_ID && !r.disabled
      && typeof r.findRegex === 'string' && r.findRegex.includes('ta_graph_delta'),
    );
    const hEntry = es.regex.find(r => r?.id === HARO_REGEX_ID);
    if (otherHaroRegexActive) {
      if (hEntry && !hEntry.disabled) {
        hEntry.disabled = true;
        hEntry._autoDisabledByBridge = true;
        out.changed = true;
      }
      out.haro = 'managed-by-haro';
    } else if (!hEntry) {
      es.regex.push({
        id: HARO_REGEX_ID,
        scriptName: '世界引擎 · 隐藏 <ta_graph_delta>/<graph_op>（桥接兜底）',
        findRegex: haroPattern,
        replaceString: '',
        trimStrings: [],
        placement: [1, 2, 3],
        disabled: false,
        markdownOnly: true,
        promptOnly: false,
        runOnEdit: true,
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
      });
      out.haro = 'added';
      out.changed = true;
    } else {
      let touched = false;
      if (hEntry.findRegex !== haroPattern) { hEntry.findRegex = haroPattern; touched = true; }
      if (hEntry.disabled && (force || hEntry._autoDisabledByBridge)) {
        hEntry.disabled = false;
        delete hEntry._autoDisabledByBridge;
        touched = true;
      }
      if (touched) out.changed = true;
      out.haro = hEntry.disabled ? 'disabled-by-user' : (touched ? 'updated' : 'ok');
    }

    if (out.changed) persistSettings();
  } catch (e) {
    console.warn('[世界引擎] 注册/维护隐藏正则失败', e);
  }
  return out;
}

/* ───────── 建图：拦截器里塞规则 ───────── */

function injectDeltaRule(chat) {
  const c = core;
  if (!c?.buildDeltaRule) return;
  // 已经注入过就不重复
  if (Array.isArray(chat) && chat.some(m => msgText(m).includes('【本回合建图】'))) return;

  const rule = { is_system: true, mes: c.buildDeltaRule(), name: 'world-engine:graph-rule' };

  // 插到最后一个 user 消息之前；找不到就追加到末尾
  let idx = -1;
  for (let i = chat.length - 1; i >= 0; i--) {
    if (chat[i]?.is_user) { idx = i; break; }
  }
  if (idx >= 0) chat.splice(idx, 0, rule);
  else chat.push(rule);
}

/** 把历史里的建图块从发送副本清掉（支持 <ep_delta> 及桥接状态下的 <ta_graph_delta>/<graph_op>） */
function cleanHistoryDelta(chat, cleanHaro = false) {
  const c = core;
  if (!c?.stripDeltaBlocks) return;
  for (const m of chat) {
    if (!m || m.is_system || m.role === 'system' || m.role === 'developer') continue;
    let t = msgText(m);
    if (!t) continue;
    let changed = false;
    if (t.includes('<ep_delta>')) {
      t = c.stripDeltaBlocks(t);
      changed = true;
    }
    if (cleanHaro && c.stripHaroBlocks && /<(?:ta_graph_delta|graph_op)\b/i.test(t)) {
      t = c.stripHaroBlocks(t);
      changed = true;
    }
    if (!changed) continue;
    if (typeof m.mes === 'string') m.mes = t;
    else if (typeof m.content === 'string') m.content = t;
  }
}

/* ───────── 拦截器（阶段一：楼层改写与规则注入；阶段二：最终提示词逐句遮罩）───────── */

let pendingGenReport = null;
let lastTurnWasNonStory = false;

function lastUserTextFromList(list) {
  if (!Array.isArray(list)) return '';
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (m && (m.is_user || m.role === 'user')) return msgText(m);
  }
  return '';
}

// Host variants can hand us the live array or a shallow copy.
function isolatePrompt(list) {
  const live=ctxInfo()?.chat;
  if (!Array.isArray(list) || list===live) return false;
  const originals=new Set(live || []);
  for (let i=0; i<list.length; i++) if(list[i] && originals.has(list[i])) list[i]={...list[i]};
  return true;
}
async function weGenerateInterceptor(chat, contextSize, abort, type) {
  if (!isolatePrompt(chat)) return;
  const s = settings();
  if (!s.interceptorEnabled && !s.autoGraph && !s.worldFeedInject && !s.sceneEchoInject) return;

  const baseReport = {
    at: stamp(),
    type: String(type || ''),
    skipped: null,
    blocks: [],
    applied: false,
    changed: false,
    candidateCount: 0,
    graphRule: s.autoGraph,
    haroCoop: false,
  };

  try {
    const c = await loadCore();

    // 0. 辅助工具请求（quiet / 数据库纪要总结 / 填表）100% 透明放行
    const auxCheck = c.isAuxiliaryToolRequest?.({ type, messages: chat });
    if (auxCheck?.isAux) {
      c.logger?.debug('interceptor', '辅助/静默请求已透明放行', { reason: auxCheck.reason });
      return;
    }

    s.lastReport = baseReport;
    pendingGenReport = { ...baseReport, blocks: [] };

    // 0.5 场外/特殊模式全休眠（闲聊/轻对话/设定挖掘/剧情回顾/拷打OOC）
    const modeCheck = c.detectNonStoryMode?.({
      ctx: ctxInfo(),
      userInput: lastUserTextFromList(chat),
      manualOoc: s.oocMode,
    });
    if (modeCheck?.isNonStory) {
      lastTurnWasNonStory = true;
      s.lastReport.skipped = `已休眠（${modeCheck.reason}）`;
      s.lastReport.graphRule = false;
      pendingGenReport.skipped = s.lastReport.skipped;
      if (s.oocMode === 'once') {
        s.oocMode = 'off';
        persistSettings();
        try { refs?.paintStatus?.(); } catch { /* ignore */ }
      }
      paintReport();
      return;
    }
    lastTurnWasNonStory = false;

    const { policy } = currentBridgeContext(c);

    // 1. 先清理发送副本历史中的 <ep_delta> 与哈罗建图块（不改变数组长度与楼层索引）
    if (s.autoGraph || policy.coopActive || policy.parseHaroDelta) {
      cleanHistoryDelta(chat, s.bridgeMode !== 'off');
    }

    const curState = activeState();
    const perspective = curState
      ? c.resolvePerspective(curState, {
          manualSpeaker: s.manualSpeaker,
          charName: currentSpeakerName(),
          userName: currentUserName(),
          mode: s.perspectiveMode,
          includeUserInPresent: s.includeUserInPresent === true,
        })
      : null;

    // 2. 在插入任何新系统消息之前，先按原楼层索引完成近楼不在场改写与既有系统块遮罩
    if (s.interceptorEnabled) {
      if (!curState) {
        s.lastReport.skipped = '未载入图谱（本聊天还没有图谱，也没有测试场景）';
      } else if (!perspective?.actorIds?.length) {
        s.lastReport.skipped = perspective?.skipped || '未识别出可用视角';
        s.lastReport.perspective = perspective?.kind || 'none';
        pendingGenReport.skipped = s.lastReport.skipped;
      } else {
        const tagPatterns = s.tagPatterns.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
        const plan = c.planMask(curState, chat, perspective.actorIds, {
          apply: s.apply === true,
          onlySystem: s.onlySystem === true,
          tagPatterns,
          maskTaggedOnly: s.maskTaggedOnly === true,
          maskAbsentFloors: s.maskAbsentFloors === true && !policy.yieldFloorMask,
          skipHaroPrompts: policy.skipHaroPrompts,
          speakerName: perspective.label,
          skipSpeakerNameMatch: perspective.skipSpeakerNameMatch,
          maskWorldFeed: !s.worldFeedOmniscient,
        });

        s.lastReport = {
          at: baseReport.at,
          type: baseReport.type,
          skipped: null,
          speaker: perspective.label,
          actorId: perspective.actorIds.join(','),
          perspective: perspective.kind,
          candidateCount: plan.candidateCount,
          changed: plan.changed,
          applied: plan.applied,
          blocks: plan.blocks,
          graphRule: Boolean(s.autoGraph && !policy.yieldDeltaRule),
          haroCoop: policy.coopActive,
        };
        pendingGenReport = { ...s.lastReport, blocks: [...plan.blocks] };
      }
    }

    // 3. 最后再注入【在场动态回响】【世界动态】与【本回合建图】（协作让渡时不再重复塞 <ep_delta>）
    try{
      const blocks=worldBlocks(c,s,curState,perspective);
      if(blocks.echo)c.injectSceneEcho(chat,blocks.echo);
      if(blocks.feed)c.injectWorldFeed(chat,blocks.feed);
    }catch(e){c.logger?.warn('simulate','注入失败',{name:e.name})}

    if (s.autoGraph && !policy.yieldDeltaRule) {
      injectDeltaRule(chat);
    }

    paintReport();
  } catch (e) {
    s.lastReport.skipped = '拦截器异常：' + (e?.message || String(e));
    paintReport();
  }
}
if (!WE_ALREADY_LOADED) globalThis[INTERCEPTOR_KEY] = weGenerateInterceptor;

/** 脚本版：在最终消息数组里、最后一条用户消息之前插入系统块（按标记去重；不带 name，兼容严格校验的 API） */
function worldBlocks(c,s,state,perspective){
  const chat=ctxInfo()?.chat||[], floor=chat.length-1;
  const p=c.preferences(chatStore()||{}), mode=['compact','standard','detailed'].includes(s.echoDensity)?s.echoDensity:'standard';
  const cap=Number(p.budget)||({compact:2000,standard:6000,detailed:12000})[mode];
  const ids=perspective?.actorIds||[],place=state&&guessScenePlace(state);
  const visible=text=>s.worldFeedOmniscient||!state||!ids.length?text:c.maskText(state,text,ids).text;
  let echo='',feed=s.worldFeedInject?visible(chatSummary()||state?.worldDigest||''):'';
  if(state){
    const l=c.life(state);
    if(l.boundary?.env&&c.restriction(feed,{...l.boundary,p}))feed='';
    if(state.facts.some(f=>f.isSecret&&f.content&&feed.includes(f.content)))feed='';
    if(s.sceneEchoInject){
      c.pruneStaleEntryCues?.(state,{presentActorIds:ids,floor});
      const raw=c.buildSceneEcho(state,{presentActorIds:ids,focusPlaceId:place,userActorId:c.resolveActorId(state,currentUserName()),currentFloor:floor,mode,maxChars:cap,recentText:chat.slice(-2).map(msgText).join('\n').slice(0,4000)});
      const content=c.visiblePack(state,p,chat,state.places?.find(x=>x.id===place)?.name, state.actors.filter(a=>ids.includes(a.id)).map(a=>a.name),visible(raw.replace(c.SCENE_ECHO_MARK,'')),'',cap-c.SCENE_ECHO_MARK.length);
      if(content)echo=c.SCENE_ECHO_MARK+content;
    }
    if(echo.includes(feed)||echo.length+c.buildWorldFeed(feed).length>cap)feed='';
    l.audit.injected=echo.length+c.buildWorldFeed(feed).length;
    l.audit.preview=(echo+'\n'+feed).slice(0,1400);
  }
  return {echo,feed};
}
function insertPromptSystem(messages, text, marker) {
  const body = String(text || '').trim();

  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role === 'system' && typeof m.content === 'string' && marker && m.content.startsWith(marker)) messages.splice(i, 1);
  }
  if (!body) return false;
  let idx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === 'user') { idx = i; break; }
  }
  const msg = { role: 'system', content: body };
  if (idx >= 0) messages.splice(idx, 0, msg);
  else messages.push(msg);
  return true;
}

/**
 * 脚本版专用：酒馆助手脚本无法注册 generate_interceptor，
 * 改为在 CHAT_COMPLETION_PROMPT_READY 里一次性完成：清理历史建图块 → 逐句遮罩 → 注入回响/世界动态/建图规则。
 * 限制：仅支持聊天补全类 API；近楼不在场改写依赖原始楼层索引，脚本版不启用。
 */
async function runScriptModePromptStage(messages, eventData = null) {
  const s = settings();
  if (!s.interceptorEnabled && !s.autoGraph && !s.worldFeedInject && !s.sceneEchoInject) return;
  const c = await loadCore();

  // 0. 辅助工具请求（quiet / 数据库纪要总结 / 填表）100% 透明放行
  const auxCheck = c.isAuxiliaryToolRequest?.({ type: eventData?.type, eventData, messages });
  if (auxCheck?.isAux) {
    c.logger?.debug('interceptor', '脚本版辅助/静默请求已透明放行', { reason: auxCheck.reason });
    return;
  }

  // 0.5 场外/特殊模式全休眠
  const modeCheck = c.detectNonStoryMode?.({
    ctx: ctxInfo(),
    userInput: lastUserTextFromList(messages),
    manualOoc: s.oocMode,
  });
  if (modeCheck?.isNonStory) {
    lastTurnWasNonStory = true;
    s.lastReport = {
      at: stamp(), type: 'script-mode', skipped: `已休眠（${modeCheck.reason}）`,
      blocks: [], applied: false, changed: false, candidateCount: 0, graphRule: false, haroCoop: false,
    };
    if (s.oocMode === 'once') {
      s.oocMode = 'off';
      persistSettings();
      try { refs?.paintStatus?.(); } catch { /* ignore */ }
    }
    paintReport();
    return;
  }
  lastTurnWasNonStory = false;

  const { policy } = currentBridgeContext(c);

  if (s.autoGraph || policy.coopActive || policy.parseHaroDelta) {
    cleanHistoryDelta(messages, s.bridgeMode !== 'off');
  }

  const curState = activeState();
  const perspective = curState
    ? c.resolvePerspective(curState, {
        manualSpeaker: s.manualSpeaker,
        charName: currentSpeakerName(),
        userName: currentUserName(),
        mode: s.perspectiveMode,
        includeUserInPresent: s.includeUserInPresent === true,
      })
    : null;

  const report = {
    at: stamp(), type: 'script-mode', skipped: null, blocks: [],
    applied: false, changed: false, candidateCount: 0,
    graphRule: Boolean(s.autoGraph && !policy.yieldDeltaRule),
    haroCoop: policy.coopActive,
  };

  if (s.interceptorEnabled) {
    if (!curState) {
      report.skipped = '未载入图谱（本聊天还没有图谱，也没有测试场景）';
    } else if (!perspective?.actorIds?.length) {
      report.skipped = perspective?.skipped || '未识别出可用视角';
      report.perspective = perspective?.kind || 'none';
    } else {
      const tagPatterns = s.tagPatterns.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
      const plan = c.planPromptMask(curState, messages, perspective.actorIds, {
        apply: s.apply === true,
        onlySystem: s.onlySystem === true,
        tagPatterns,
        maskTaggedOnly: s.maskTaggedOnly === true,
        skipHaroPrompts: policy.skipHaroPrompts,
        maskWorldFeed: !s.worldFeedOmniscient,
      });
      Object.assign(report, {
        speaker: perspective.label,
        actorId: perspective.actorIds.join(','),
        perspective: perspective.kind,
        candidateCount: plan.candidateCount,
        changed: plan.changed,
        applied: plan.applied,
        blocks: plan.blocks.map(b => ({ ...b, stage: 'prompt-ready' })),
      });
    }
  }

  try{
    const blocks=worldBlocks(c,s,curState,perspective);
    if(s.apply&&s.interceptorEnabled&&curState&&perspective?.actorIds?.length)
      c.protectKnots(messages,globalThis.qqj_v3_public_bridge_v1,t=>c.maskText(curState,t,perspective.actorIds).text);
    insertPromptSystem(messages,blocks.echo,c.SCENE_ECHO_MARK);
    insertPromptSystem(messages,c.buildWorldFeed(blocks.feed),c.WORLDFEED_MARK);
  }catch(e){c.logger?.warn('simulate','发送前注入失败',{name:e.name})}

  if (s.autoGraph && !policy.yieldDeltaRule) {
    insertPromptSystem(messages, c.buildDeltaRule(), '【本回合建图】');
  }

  s.lastReport = report;
  paintReport();
}

/**
 * 阶段二（CHAT_COMPLETION_PROMPT_READY）：
 * 在所有世界书与扩展（含数据库 shujuku 注入的总结表/大纲/<记忆回溯>）拼装完成后、
 * 请求发出前，对最终发送消息数组执行逐句遮罩。
 */
async function onChatCompletionPromptReady(eventData) {
  if (eventData?.dryRun === true) return;
  const messages = eventData?.chat;
  if (!isolatePrompt(messages)) return;
  const s = settings();
  if (SCRIPT_MODE) {
    try { await runScriptModePromptStage(messages, eventData); } catch (e) {
      if (s.lastReport) s.lastReport.skipped = '脚本版拦截异常：' + (e?.message || String(e));
      paintReport();
    }
    return;
  }
  if (!s.interceptorEnabled) return;

  try {
    const c = await loadCore();
    const auxCheck = c.isAuxiliaryToolRequest?.({ type: eventData?.type, eventData, messages });
    if (auxCheck?.isAux) return;
    if (lastTurnWasNonStory || c.detectNonStoryMode?.({ ctx: ctxInfo(), userInput: lastUserTextFromList(messages), manualOoc: s.oocMode })?.isNonStory) {
      return;
    }
    const { policy } = currentBridgeContext(c);
    const curState = activeState();
    if (!curState) return;

    const perspective = c.resolvePerspective(curState, {
      manualSpeaker: s.manualSpeaker,
      charName: currentSpeakerName(),
      userName: currentUserName(),
      mode: s.perspectiveMode,
      includeUserInPresent: s.includeUserInPresent === true,
    });

    if (!perspective.actorIds.length) {
      s.lastReport = {
        ...(s.lastReport || { at: stamp(), type: 'prompt-ready' }),
        skipped: perspective.skipped,
        perspective: perspective.kind,
      };
      paintReport();
      return;
    }

    const tagPatterns = s.tagPatterns.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
    const plan = c.planPromptMask(curState, messages, perspective.actorIds, {
      apply: s.apply === true,
      onlySystem: s.onlySystem === true,
      tagPatterns,
      maskTaggedOnly: s.maskTaggedOnly === true,
      skipHaroPrompts: policy.skipHaroPrompts,
      maskWorldFeed: !s.worldFeedOmniscient,
    });

    const stage1Blocks = (pendingGenReport?.blocks || []).filter(b => b.reason === 'floor:not-present');
    const mergedBlocks = [
      ...stage1Blocks,
      ...plan.blocks.map(b => ({ ...b, stage: 'prompt-ready' })),
    ];
    const changed = mergedBlocks.some(b => b.changed);

    s.lastReport = {
      at: pendingGenReport?.at || stamp(),
      type: pendingGenReport?.type || 'prompt-ready',
      skipped: null,
      speaker: perspective.label,
      actorId: perspective.actorIds.join(','),
      perspective: perspective.kind,
      candidateCount: (pendingGenReport?.candidateCount || 0) + plan.candidateCount,
      changed,
      applied: (s.apply === true) && changed,
      blocks: mergedBlocks,
      graphRule: Boolean(s.autoGraph && !policy.yieldDeltaRule),
      haroCoop: policy.coopActive,
    };
    paintReport();
  } catch (e) {
    if (s.lastReport) s.lastReport.skipped = '阶段二拦截异常：' + (e?.message || String(e));
    paintReport();
  }
}

/* ───────── 建图：收到消息后解析 & 哈罗协作兼读 & 楼层生命周期同步 ───────── */

function extractDeltaForMessage(msg, c) {
  const text = msgText(msg);
  if (text.includes('<ep_delta>')) {
    return { parsed: c.parseDelta(text), fromExtra: false };
  }
  const swipeKey = String(msg?.swipe_id ?? 0);
  const stored = msg?.extra?.world_engine_copies?.[swipeKey] ? null : msg?.extra?.world_engine_deltas?.[swipeKey];
  if (typeof stored === 'string' && stored.trim()) {
    return { parsed: c.parseDelta(`<ep_delta>${stored}</ep_delta>`), fromExtra: true };
  }
  return { parsed: null, fromExtra: false };
}

// Only the host's final MESSAGE_RECEIVED can advance the cursor. Editing and
// swipe events may rebuild the graph but never spend a new turn.
const receiptReports=new WeakMap();
function noteReceipt(store,idx,reason){
  receiptReports.set(store,'最近回复 #'+idx+' · '+reason);
  try { refs?.paintSim?.(); } catch {}
}
async function onStoryReceived(messageId, type) {
  const ctx=ctxInfo(), chat=ctx?.chat, store=chatStore(), s=settings();
  if (!Array.isArray(chat) || !store) return;
  const idx=Number.isInteger(Number(messageId)) && chat[messageId] ? Number(messageId) : chat.length-1;
  const m=chat[idx];
  if (!m || m.is_user || m.is_system || m.role==='system' || m.role==='tool') return;
  const live=bindAdvance({watchState:false,receiptFloor:idx});
  const c=await loadCore();
  if (!live() || chatStore()!==store || ctxInfo()?.chat?.[idx]!==m) {
    if(chatStore()===store) noteReceipt(store,idx,'未计轮：聊天或回复版本已变化');
    return;
  }
  // Lazy initialization must exclude the just-arrived reply from the old history.
  const q=c.syncCadence(store,!store.cadence && idx===chat.length-1 ? idx : chat.length,s.simEveryTurns,s.cadenceEpoch);
  const text=c.receiptText(msgText(m));
  const prev=chat[idx-1];
  const kind=typeof type==='string'?type:type?.type;
  const aux=c.isAuxiliaryToolRequest({type:kind,eventData:type}).isAux;
  const offstage=lastTurnWasNonStory || m.extra?.world_engine_non_story || c.isNonStoryReply(text,m.extra) ||
    (prev?.is_user && c.isNonStoryUserInput(msgText(prev),prev.extra));
  const skip = !s.simEnabled ? '自动推进已关闭'
    : !text ? '未找到正文（空回复、草稿或仅建图）'
    : aux ? '辅助请求'
    : ['first_message','swipe','regenerate','continue','quiet','impersonate'].includes(kind) ? '开场、续写或重新生成'
    : offstage ? '场外或特殊模式'
    : /^<WorldEvent>[\s\S]*<\/WorldEvent>$/i.test(text) || c.isDataOnlyReply(text) ? '仅数据或世界事件'
    : idx===0 ? '开场楼层' : idx<=q.through ? '重复楼层' : '';
  const valid=!skip;
  const first=idx>q.through;
  const elapsed=msgText(m).match(/<ep_delta[^>]*>[\s\S]*?"(?:t|time)"\s*:\s*"([^"]+)"/)?.[1]||'';
  const due=c.countReply(q,idx,valid);
  const cycle=q.cycle;
  noteReceipt(store,idx,skip ? '未计轮：'+skip : due ? '已计轮，达到周期' : '已计轮');
  saveChatState(store.state,store.lastGraph);
  if (aux || !text || /^<WorldEvent>[\s\S]*<\/WorldEvent>$/i.test(text)) return;
  await onMessageReceived(idx,{receiptFloor:idx,offstage});
  if (!live()) {
    if(due && chatStore()===store) noteReceipt(store,idx,'已计轮，聊天变化，未启动推进');
    return;
  }
  if(first&&valid&&store===chatStore()&&store.state&&ctxInfo()?.chat?.[idx]===m){
    const state=store.state,l=c.life(state),prefs=c.preferences(store);
    c.noteContact(state,chat,idx,currentUserName());
    const env=c.environment(wbDictCache.books||[],chat,prefs);
    c.advanceClocks(l,env,elapsed,idx);
    for(const sig of l.signals)if(!sig.delivered&&l.audit.pending?.includes(sig.text)&&sig.text.split(/[，。；、 ]/).some(k=>k.length>=2&&k!==sig.source&&text.includes(k)))sig.delivered=idx;
    for(const ev of state.macroWorld?.events||[]){
      const proof=state.facts.filter(f=>f.floor===idx&&(f.content?.includes(ev.title)||ev.factions?.some(n=>f.content?.includes(n))));
      if(proof.length)ev.interventions=[...(ev.interventions||[]),...proof.map(f=>({floor:idx,id:f.id,text:f.content.slice(0,100)}))].slice(-6);
    }
    saveChatState(state,store.lastGraph);
  }
  if (due && store===chatStore() && q===store.cadence && q.cycle===cycle && q.through===idx && ctxInfo()?.chat?.[idx]===m) {
    void maybeRunWorldAdvance(idx,store,cycle);
  }
}

async function onMessageReceived(messageId,{receiptFloor=-1,offstage=false}={}) {
  const s = settings();

  try {
    const ctx = ctxInfo();
    const chatArr = Array.isArray(ctx?.chat) ? ctx.chat : [];
    // 兼容 TT 酒馆窗口化加载：若 messageId 越界则回退取窗口内最后一条 AI 消息
    let msg = chatArr[messageId];
    let effectiveFloor = Number.isFinite(messageId) ? messageId : Math.max(0, chatArr.length - 1);
    let idxInChat = chatArr[messageId] ? messageId : -1;
    if (!msg && chatArr.length) {
      for (let i = chatArr.length - 1; i >= 0; i--) {
        const m = chatArr[i];
        if (m && !m.is_user && !m.is_system) {
          msg = m;
          idxInChat = i;
          break;
        }
      }
    }
    if (!msg || msg.is_user) return;

    const receiving=bindAdvance({receiptFloor});
    const c = await loadCore();
    if (!receiving()) return;
    // Bind afresh to the live array. All asynchronous graph writes stay strict.
    const current=bindAdvance();
    const { policy } = currentBridgeContext(c);
    const text = msgText(msg);

    // 场外/特殊模式楼层标记与安全跳过（配对标记上一条用户拷打输入 + 当前 AI 回复，防止下轮误读）
    const nonStory = offstage || lastTurnWasNonStory || Boolean(c.isNonStoryReply?.(text, msg.extra));
    lastTurnWasNonStory = false;
    if (nonStory) {
      try {
        if (!msg.extra || typeof msg.extra !== 'object') msg.extra = {};
        msg.extra.world_engine_non_story = true;
        const prevMsg = idxInChat > 0 ? chatArr[idxInChat - 1] : null;
        if (prevMsg && prevMsg.is_user) {
          if (!prevMsg.extra || typeof prevMsg.extra !== 'object') prevMsg.extra = {};
          prevMsg.extra.world_engine_non_story = true;
        }
      } catch { /* ignore */ }
      if (!text.includes('<ep_delta>')) {
        s.lastGraph = { at: stamp(), ok: true, reason: '场外/特殊模式已休眠跳过', floor: effectiveFloor };
        paintGraphReport();
        return;
      }
    }

    const hasHaroMarkup = /<(?:ta_graph_delta|graph_op)\b/i.test(text);
    const wantOwn = s.autoGraph === true;
    const wantHaro = policy.parseHaroDelta && hasHaroMarkup;
    const original = loadChatState();
    const existing = cloneGraph(original);
    // Keep the graph identity for live readers, but never expose a pending draft.
    function commitGraph(next, report) {
      if (original && next === existing) {
        for (const key of Object.keys(original)) {
          if (!Object.prototype.hasOwnProperty.call(next, key)) delete original[key];
        }
        Object.assign(original, next);
        next = original;
      }
      return saveChatState(next, report);
    }

    // 即使停用自动建图（如依赖旧存档回填/世界书激活），只要启用了世界推进也照常激活提及角色并触发后台推进
    if (!wantOwn && !wantHaro) {
      if (s.simEnabled) {
        const simState = existing || (s.wbDictEnabled && s.wbAutoActivateMentioned ? c.emptyState() : null);
        if (simState) {
          await autoActivateMentionedForChat(c, simState, effectiveFloor);
          if (!current()) return;
          if (existing || (simState.actors || []).length) {
            c.buildCanonical?.(simState);
            commitGraph(simState, s.lastGraph);
          }
        }

      }
      return;
    }

    if (existing) {
      c.rollbackFloor(existing, effectiveFloor, { exact: true });
    }

    const { parsed, fromExtra } = extractDeltaForMessage(msg, c);

    // 优先走 <ep_delta>；若没有则尝试桥接兼读原版哈罗 <ta_graph_delta>/<graph_op>
    if (!parsed) {
      if (wantHaro && c.parseHaroMarkup) {
        const haroParsed = c.parseHaroMarkup(text);
        if (haroParsed) {
          const state = existing || c.emptyState();
          const hStat = c.applyHaroMarkupToState(state, haroParsed, { floor: effectiveFloor, day: state?.clock?.day ?? 0 });
          const graph = {
            at: stamp(), ok: true, floor: effectiveFloor,
            facts: hStat.factsAdded, grants: hStat.grantsAdded,
            actors: hStat.actorsAdded, places: hStat.placesAdded, moves: 0,
            errors: [],
            source: 'haro_delta',
            totalFacts: state.facts.length,
            totalGrants: state.grants.length,
          };
          await autoActivateMentionedForChat(c, state, effectiveFloor);
          if (!current()) return;
          commitGraph(state, graph);
          s.lastGraph = graph;
          paintGraphReport();
          refs?.refresh?.();
          updateChrome();

          return;
        }
      }

      const activeSt = existing || (s.simEnabled && s.wbDictEnabled && s.wbAutoActivateMentioned ? c.emptyState() : null);
      if (activeSt) {
        await autoActivateMentionedForChat(c, activeSt, effectiveFloor);
        if (!current()) return;
        if (existing || (activeSt.actors || []).length) {
          c.buildCanonical(activeSt);
          commitGraph(activeSt, s.lastGraph);
        }
      }
      if (wantOwn) {
        const reason = text.includes('<ep_delta>') ? 'JSON 解析失败' : '本轮没有 <ep_delta> 块';
        s.lastGraph = { at: stamp(), ok: false, reason, floor: effectiveFloor };
        commitGraph(loadChatState(), s.lastGraph);
        paintGraphReport();
        refs?.refresh?.();
      }
      // 关键修复：本轮即使未输出 <ep_delta>，只要开启后台推进也照常推进，避免卡死 28 轮不触发

      return;
    }

    const state = existing || c.emptyState();
    const stat = c.applyDelta(state, parsed.delta, { floor: effectiveFloor, day: state?.clock?.day ?? 0 });
    await autoActivateMentionedForChat(c, state, effectiveFloor);
    if (!current()) return;
    c.buildCanonical(state);

    if (s.stripDeltaToExtra === true && !fromExtra) {
      try {
        if (!msg.extra || typeof msg.extra !== 'object') msg.extra = {};
        if (!msg.extra.world_engine_deltas || typeof msg.extra.world_engine_deltas !== 'object') {
          msg.extra.world_engine_deltas = {};
        }
        const swipeKey = String(msg.swipe_id ?? 0);
        // A copy must never resurrect a removed block on later edits.
        msg.extra.world_engine_deltas[swipeKey] = parsed.raw;
        (msg.extra.world_engine_copies ||= {})[swipeKey] = true;
      } catch { /* ignore */ }
    }

    const graph = {
      at: stamp(), ok: true, floor: effectiveFloor,
      facts: stat.factsAdded, grants: stat.grantsAdded,
      actors: stat.actorsAdded, places: stat.placesAdded, moves: stat.moves,
      errors: stat.errors.slice(0, 6),
      totalFacts: state.facts.length,
      totalGrants: state.grants.length,
    };
    const saved = commitGraph(state, graph);
    s.lastGraph = graph;
    if (!saved) graph.errors = [...(graph.errors || []), '会话元数据不可写，图谱只留在内存'];
    paintGraphReport();
    refs?.refresh?.();
    updateChrome();

  } catch (e) {
    s.lastGraph = { at: stamp(), ok: false, reason: '建图异常：' + (e?.message || String(e)) };
    paintGraphReport();
  }
}

async function onMessagesDeleted() {
  simulationEpoch++;
  try {
    const store=chatStore(), turns=store?.cadence?.floors?.length;
    const q=initCadence();
    if(q && turns===q.floors.length+1 && turns%q.every===0 && store?.lastCycle?.calls>0 &&
       store.lastCycle.cycle===q.cycle)q.undoneBoundary=turns;
    if (chatStore()) saveChatState(loadChatState(),chatLastGraph());
    refs?.paintSim?.();
    const ctx = ctxInfo();
    const state = loadChatState();
    if (!state) return;
    const current=bindAdvance();
    const c = await loadCore();
    if (!current()) return;
    const chatLen = Array.isArray(ctx?.chat) ? ctx.chat.length : 0;
    const removed = c.rollbackFloor(state, chatLen, { exact: false });
    if (removed.macroChanged || removed.factsRemoved || removed.grantsRemoved || removed.actorsRemoved || removed.placesRemoved || removed.flagsRemoved) {
      c.buildCanonical(state);
      saveChatState(state, chatLastGraph());
      c.logger?.info('graph', '删楼回滚图谱', { chatLen, ...removed });
      refs?.refresh?.();
      updateChrome();
    }
  } catch { /* ignore */ }
}

async function onMessageSwipedOrEdited(messageId) {
  simulationEpoch++;
  const idx = Number(messageId);
  if (!Number.isFinite(idx) || idx < 0) return;
  try {
    const s = settings();
    const state = loadChatState();
    const current=bindAdvance();
    const c = await loadCore();
    if (!current() || !ctxInfo()?.chat?.[idx]) return;
    if (state) {
      const removed = c.rollbackFloor(state, idx, { exact: true });
      if (removed.macroChanged || removed.factsRemoved || removed.grantsRemoved || removed.actorsRemoved || removed.placesRemoved || removed.flagsRemoved) {
        c.buildCanonical(state);
        saveChatState(state, chatLastGraph());
        c.logger?.info('graph', '重刷/编辑回滚楼层', { floor: idx, ...removed });
      }
    }
    const { policy } = currentBridgeContext(c);
    if (s.autoGraph || policy.parseHaroDelta) {
      await onMessageReceived(idx);
    } else {
      refs?.refresh?.();
      updateChrome();
    }
  } catch { /* ignore */ }
}

/* ───────── 界面 ───────── */

function escHtml(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const sw = (id, title, desc) => `
  <label class="we-setting-row" for="${id}">
    <div class="we-setting-info">
      <span class="we-setting-title">${title}</span>
      ${desc ? `<span class="we-setting-desc">${desc}</span>` : ''}
    </div>
    <span class="we-switch"><input type="checkbox" id="${id}"><span class="we-slider"></span></span>
  </label>
`;

let checkingNotice=null;
function showAvailable(s){
 return s.news && core?.isNewer(s.news.latest,PLUGIN_VERSION) && (s.news.important||s.ignoredRelease!==s.news.latest) && !(s.laterUntil>Date.now());
}
async function checkNotice(manual=false){
 const s=settings(),repo=s.newsRepo;
 if(!repo)return '尚未配置公告仓库，可直接前往社区。';
 if(!manual&&(s.newsAuto===false||Date.now()-(s.newsChecked||0)<43200000))return;
 if(checkingNotice)return checkingNotice;
 s.newsChecked=Date.now();persistSettings();
 checkingNotice=core.notice(repo).then(n=>{
   if(s.newsRepo!==repo)return;
   s.news=n;
   const text=core.isNewer(n.latest,PLUGIN_VERSION)?'发现 v'+n.latest+' · '+n.title+'\n'+n.changes.join('\n'):'已是最新版本';
   if(!manual&&showAvailable(s)&&s.notifiedRelease!==n.latest){
     s.notifiedRelease=n.latest;
     globalThis.toastr?.info?.('世界引擎有新版本，请打开概览查看更新方式');
   }
   persistSettings();updateChrome();
   const el=document.getElementById('we-news-text');if(el)el.textContent=text;
   return text;
 }).catch(()=>manual?'更新检查失败，可直接前往社区。':'').finally(()=>{checkingNotice=null});
 return checkingNotice;
}
const TEMPLATE = `
  <div class="we-panes">
    <div class="we-pane" data-tab="overview">
      <details class="we-card" id="we-diagnose"><summary>兼容诊断与社区更新 · v0.11.4</summary>
      <div class="we-note" id="we-compat" style="white-space:pre-wrap"></div>
      <button class="menu_button" id="we-rescan">重新检测</button>
      <button class="menu_button" id="we-detach">清除失效关联缓存</button>
      ${sw('we-news-auto','自动检查更新','每 12 小时读取 GitHub 公告，失败时尝试 jsDelivr，可关闭')}
      <input id="we-news-repo" class="text_pole" placeholder="GitHub 公告仓库 owner/repo">
      <button class="menu_button" id="we-news-check">检查更新</button>
      <button class="menu_button" id="we-news-later">24 小时后提醒</button>
      <button class="menu_button" id="we-news-ignore">忽略此版本</button>
      <div id="we-news-text" style="white-space:pre-wrap"></div>
      <a href="https://discord.com/channels/1134557553011998840/1580926617251745792" target="_blank" rel="noopener noreferrer">前往社区下载</a><button hidden type="button" class="menu_button" id="we-update-manager">链接安装 · 前往扩展管理更新</button></details>
      <div class="we-hero" id="we-hero">
        <div class="we-hero-top">
          <span class="we-pulse-dot" id="we-hero-dot"></span>
          <div class="we-hero-text">
            <div class="we-hero-title" id="we-hero-title">世界引擎运行概览</div>
            <div class="we-hero-sub" id="we-hero-sub">正在同步当前聊天图谱与边界策略…</div>
          </div>
        </div>
        <div class="we-hero-actions">
          <button type="button" class="menu_button menu_button_small we-goto-canvas">✦ 关系星图</button>
          <button type="button" class="menu_button menu_button_small we-goto-sim">后台推进</button>
          <button type="button" id="we-ooc-quick" class="menu_button menu_button_small">场外免打扰：关</button>
          <button type="button" id="we-apply-recommended" class="menu_button menu_button_small we-btn-primary">一键套用安全推荐配置</button><small>开启自动建图、提取图谱块、系统标签遮蔽和缺席楼层保护。关闭用户在场判定与全知动态。保留推演档位、暖场、情感设置、API 和预算，可撤销。</small>
          <button type="button" id="we-undo-safe" class="menu_button menu_button_small" disabled>撤销上次配置</button>
        </div>
      </div>
      <div class="we-metrics">
        <button type="button" class="we-metric" data-jump-sub="actors"><b id="we-m-actors">0</b><span>在图角色</span></button>
        <button type="button" class="we-metric" data-jump-sub="places"><b id="we-m-places">0</b><span>地点锚点</span></button>
        <button type="button" class="we-metric" data-jump-sub="facts"><b id="we-m-facts">0</b><span id="we-m-facts-sub">事实事件</span></button>
        <button type="button" class="we-metric" data-jump-sub="canvas"><b id="we-m-grants">0</b><span>认知连线</span></button>
      </div>
      <div class="we-card" id="we-overview-pulse-card">
        <div class="we-card-head">
          <h4>世界脉搏</h4>
          <button type="button" class="menu_button menu_button_small we-goto-sim">查看详情 →</button>
        </div>
        <div class="we-warn">存档保护已开启。图谱随酒馆下一次正常保存写入，手动操作后立即刷新或切档可能丢失未保存的图谱进度。请勿多端同时编辑同一聊天。</div>\n        <div id="we-overview-pulse" class="we-pulse-grid"><div class="we-empty">（加载中）</div></div>
      </div>
      <div class="we-card">
        <h4>运行状态</h4>
        <div id="we-status" class="we-kv-list"><div class="we-empty">（加载中）</div></div>
      </div>
      <div class="we-card">
        <h4>最近一次建图</h4>
        <div id="we-graph" class="we-box"><div class="we-empty">（还没有建图记录）</div></div>
      </div>
    </div>

    <div class="we-pane" data-tab="api">
      <div class="we-card">
        <h4>副 API 概览（插件专用，不占主线额度）</h4>
        <div id="we-api-summary" class="we-kv-list"><div class="we-empty">（加载中）</div></div>
        <div class="we-grid-2" style="margin-top:8px">
          <div class="we-field">
            <label for="we-api-limit">每日调用上限（次）</label>
            <input id="we-api-limit" class="text_pole" type="number" min="1" max="200" step="1">
          </div>
          <div class="we-field" style="justify-content:flex-end">
            <button type="button" id="we-prov-import-haro" class="menu_button" style="display:none">从哈罗记忆库导入总结接口</button>
          </div>
        </div>
      </div>
      <div class="we-card">
        <h4>副 API 存档</h4>
        <div class="we-row"><select id="we-slot" class="text_pole"><option value="0">①</option><option value="1">②</option><option value="2">③</option></select><input id="we-slot-name" class="text_pole" maxlength="24" placeholder="存档名称"></div>
        <div class="we-row"><button id="we-slot-use" class="menu_button">启用此配置</button><button id="we-slot-clear" class="menu_button">清空此配置</button></div>
        <div class="we-note" id="we-slot-info"></div>
        <div class="we-row">
          <label for="we-prov-mode" class="we-label">来源</label>
          <select id="we-prov-mode" class="text_pole">
            <option value="endpoint">自定义端点</option>
            <option value="profile">复用酒馆配置档</option>
          </select>
        </div>
        <div id="we-prov-endpoint">
          <div class="we-row">
            <label for="we-prov-url" class="we-label">地址</label>
            <input id="we-prov-url" class="text_pole" type="text" placeholder="https://api.example.com/v1">
          </div>
          <div class="we-grid-2">
            <div class="we-field">
              <label for="we-prov-key">密钥</label>
              <input id="we-prov-key" class="text_pole" type="password" placeholder="留空则不带">
            </div>
            <div class="we-field">
              <label for="we-prov-model">模型（可直接输入或从下方选取）</label>
              <input id="we-prov-model" class="text_pole" type="text" placeholder="如 gemini-2.5-flash / deepseek-chat">
            </div>
          </div>
          <div class="we-row">
            <label for="we-prov-model-select" class="we-label">可用模型</label>
            <select id="we-prov-model-select" class="text_pole">
              <option value="">（填完地址与密钥后将自动读取，也可点右侧按钮）</option>
            </select>
            <button type="button" id="we-prov-fetch-models" class="menu_button">读取模型</button>
          </div>
          ${sw('we-prov-stream', '使用流式请求（SSE）', '默认开启，兼容 pg / gg 等反代防止非流返回空正文')}
        </div>
        <div id="we-prov-profile" style="display:none">
          <div class="we-row">
            <label for="we-prov-profile-id" class="we-label">配置档</label>
            <select id="we-prov-profile-id" class="text_pole"></select>
          </div>
        </div>
        <div class="we-row">
          <label for="we-prov-max-tokens" class="we-label">输出上限 (max_tokens)</label>
          <input id="we-prov-max-tokens" class="text_pole" type="number" min="1024" max="32768" step="512" value="4096">
        </div>
        <div class="we-note" style="margin:-2px 0 8px">非思考/Flash 模型默认 4096 即可；用 <code>deepseek-reasoner</code> 等思考模型会自动抬高至 ≥8192 并支持超限自动加倍重试（或改用 <code>deepseek-chat</code> 更快更省）。</div>
        <div class="we-row">
          <button type="button" id="we-prov-test" class="menu_button">测试连接</button><small>测试使用编辑中的配置，后台推进使用已启用的配置。</small>
          <button type="button" id="we-prov-save" class="menu_button we-btn-primary">保存配置</button>
        </div>
        <div id="we-prov-out" class="we-box we-out-pre">（未测试）</div>
      </div>
    </div>

    <div class="we-pane" data-tab="graph">
      <div class="we-card">
        <h4>自动建图</h4>
        ${sw('we-autograph', '每轮追加建图规则', '在正文结尾附带 <ep_delta> 记录新事实，不额外发请求')}
        ${sw('we-strip-extra', '备份建图块至消息元数据', '保留聊天原文，仅在显示和发送副本中隐藏建图块')}
      </div>
      <div class="we-card">
        <div class="we-card-head">
          <h4>图谱浏览</h4>
          <div id="we-browser-tabs" class="we-subtabs">
            <button type="button" class="we-subtab we-active" data-sub="actors">角色</button>
            <button type="button" class="we-subtab" data-sub="places">地点</button>
            <button type="button" class="we-subtab" data-sub="facts">事实</button>
            <button type="button" class="we-subtab" data-sub="canvas">星图</button>
          </div>
        </div>
        <div class="we-browser-bar">
          <input id="we-browser-search" class="text_pole we-input" type="text" placeholder="按名字、地点或关键词筛选…">
        </div>
        <div id="we-avatar-editor" class="we-avatar-editor" style="display:none">
          <div class="we-avatar-ed-head">
            <div class="we-avatar-ed-who">
              <span id="we-av-preview"></span>
              <div>
                <strong id="we-av-name">角色头像</strong>
                <div class="we-note" id="we-av-source" style="margin:0">当前：自动读取</div>
              </div>
            </div>
            <button type="button" id="we-av-close" class="menu_button menu_button_small">收起</button>
          </div>
          <div class="we-row">
            <input id="we-av-url" class="text_pole" type="text" placeholder="粘贴头像链接（https://...）或点击上传本地图片">
            <button type="button" id="we-av-apply" class="menu_button menu_button_small we-btn-primary">应用链接</button>
            <button type="button" id="we-av-upload-btn" class="menu_button menu_button_small">📷 上传本地图片</button>
            <input id="we-av-file" class="we-file-input" type="file" accept="image/*">
            <button type="button" id="we-av-reset" class="menu_button menu_button_small">恢复自动读取</button>
          </div>
        </div>
        <div id="we-del-actor-box" class="we-del-actor-box" style="display:none">
          <div class="we-del-actor-head">
            <span>确认移除角色 <strong id="we-del-actor-name"></strong>？</span>
            <span class="we-note" style="margin:0">只删角色本体与个人认知边，所有公共事实将 100% 完整保留</span>
          </div>
          <label class="we-del-actor-chk">
            <input type="checkbox" id="we-del-actor-block">
            <span>同时屏蔽此名，后续建图与旧存档回填不再自动建档</span>
          </label>
          <div class="we-row" style="margin:6px 0 0">
            <button type="button" id="we-del-actor-confirm" class="menu_button menu_button_small we-btn-danger">确认删除</button>
            <button type="button" id="we-del-actor-cancel" class="menu_button menu_button_small">取消</button>
          </div>
        </div>
        <div id="we-identity-box" class="we-del-actor-box" style="display:none">
          <div class="we-del-actor-head">
            <span>🎭 多面身份 / 马甲管理：<strong id="we-id-actor-name"></strong></span>
            <button type="button" id="we-id-close" class="menu_button menu_button_small">收起</button>
          </div>
          <div id="we-id-chips" class="we-row" style="flex-wrap:wrap;gap:6px;margin:4px 0"></div>
          <div class="we-row" style="margin:4px 0">
            <input id="we-id-known-by" class="text_pole" type="text" placeholder="知情者名字（逗号分隔，仅这些人知道等同关系；留空=只有本体自己知道）">
          </div>
          <label class="we-del-actor-chk">
            <input type="checkbox" id="we-id-secret" checked>
            <span>标记为秘密马甲（仅知情者知道同一人，对外与主线回响只显示马甲）</span>
          </label>
          <div class="we-row" style="margin:6px 0 0">
            <input id="we-id-new-name" class="text_pole" type="text" placeholder="新挂载身份名（如：黑裙女孩）">
            <button type="button" id="we-id-add-btn" class="menu_button menu_button_small">挂载新马甲</button>
          </div>
          <div class="we-row" style="margin:6px 0 0">
            <select id="we-id-merge-src" class="text_pole"></select>
            <button type="button" id="we-id-merge-btn" class="menu_button menu_button_small we-btn-primary">无损并入当前角色</button>
          </div>
          <div style="margin:8px 0 0;border-top:1px dashed var(--we-border,#444);padding-top:6px">
            <div class="we-note" style="margin:0 0 4px">📝 角色性格与状态演进（可手动微调或清空；推演与到场回响将优先遵循此栏）</div>
            <textarea id="we-id-dyn-profile" class="text_pole" rows="3" maxlength="800" placeholder="暂无演进记录，可在后台推演中自动累积，或在此手动填写当前性格转变与关系重心"></textarea>
            <div class="we-row" style="margin:4px 0 0">
              <button type="button" id="we-id-dyn-save" class="menu_button menu_button_small we-btn-primary">保存演进状态</button>
              <span class="we-note" style="margin:0">上限 800 字，清空保存即回退初始设定</span>
            </div>
          </div>
        </div>
        <div id="we-browser-list" class="we-browser-list"><div class="we-empty">当前还没有图谱数据。</div></div>
      </div>
      <div class="we-card">
        <details class="we-details" id="we-backfill-details">
          <summary>旧存档增量回填（副 API · 断点续传）</summary>
          <div class="we-details-body">
            <div class="we-banner-hint we-api-hint" style="display:none">
              <span>⚠️ 尚未配置副 API，无法执行旧存档回填（绝不会改用主线）。</span>
              <button type="button" class="menu_button menu_button_small we-btn-primary we-goto-api">去配置副 API →</button>
            </div>
            <div class="we-row">
              <label for="we-bf-mode" class="we-label">扫描范围</label>
              <select id="we-bf-mode" class="text_pole">
                <option value="smart">智能推荐（记忆总结块 + 最近 60 楼）</option>
                <option value="recent">最近 N 楼（适合 200~300 楼补图）</option>
                <option value="full">全量逐楼（仅建议 300 楼以内存档）</option>
              </select>
            </div>
            <div class="we-grid-2">
              <div class="we-field" id="we-bf-recent-wrap" style="display:none">
                <label for="we-bf-recent">最近扫描楼数（30~300）</label>
                <input id="we-bf-recent" class="text_pole" type="number" min="10" max="500" step="10" value="80">
              </div>
              <div class="we-field">
                <label for="we-bf-max-batches">单次上限（批，每批 10 楼/6000 字）</label>
                <input id="we-bf-max-batches" class="text_pole" type="number" min="1" max="50" step="1" value="10">
              </div>
            </div>
            <label class="we-del-actor-chk" style="margin:6px 0">
              <input id="we-bf-use-baibai" type="checkbox" checked>
              <span>检测到柏宝书（ST-BaiBai-Book）摘录时优先读摘录回填（省 70%+ 额度）</span>
            </label>
            <div id="we-bf-warn" class="we-warn" style="display:none">⚠️ 当前聊天已超过 300 楼，全量逐楼消耗大且易塞入陈旧琐事，建议改用「智能推荐（总结 + 最近 60 楼）」。</div>
            <div class="we-row">
              <button type="button" id="we-bf-plan" class="menu_button">预估批次（0 调用）</button>
              <button type="button" id="we-bf-run" class="menu_button we-btn-primary">开始 / 继续回填</button>
              <button type="button" id="we-bf-stop" class="menu_button" style="display:none">停止</button>
              <button type="button" id="we-bf-reset" class="menu_button">重置进度</button>
            </div>
            <div id="we-bf-prog" style="display:none"></div>
            <div id="we-bf-out" class="we-box"><div class="we-empty">（适合中途开启本插件的老存档；自动跳过已建图楼层，逐批更新图谱，随酒馆下一次正常保存。立即刷新或切档可能丢失本轮进度）</div></div>
          </div>
        </details>
      </div>
      <div class="we-card">
        <h4>图谱维护</h4>
        <div class="we-row">
          <button type="button" id="we-load" class="menu_button">载入测试场景</button>
          <button type="button" id="we-sync-floors" class="menu_button">清理幽灵</button>
          <button type="button" id="we-stats" class="menu_button">统计</button>
          <button type="button" id="we-clear" class="menu_button we-btn-danger">清空图谱</button>
        </div>
        <div id="we-ignored-wrap" style="display:none;margin-top:8px">
          <div class="we-note" style="margin:0 0 5px">本聊天已屏蔽建档的角色名（点 × 可解除屏蔽）：</div>
          <div id="we-ignored-actors" class="we-ignore-list"></div>
        </div>
        <div id="we-graph-out" class="we-box we-out-pre">（点「统计」查看详情）</div>
      </div>
    </div>

    <div class="we-pane" data-tab="know">
      <div class="we-card">
        <h4>知情边界与拦截</h4>
        ${sw('we-enabled', '启用拦截（只读报告）', '同时覆盖发送前与数据库注入块，默认只检查不删内容')}
        ${sw('we-apply', '实际改写提示词（谨慎）', '开启后会在发送副本里遮蔽角色不该知道的句子')}
        <div id="we-apply-warn" class="we-warn" style="display:none">⚠️ 实际改写已开启：发送给 AI 的副本会遮蔽未获知内容（不会修改你的聊天存档）。</div>
        ${sw('we-onlysystem', '仅处理系统注入块', '关闭后也会按额外标签检查非系统消息')}
        ${sw('we-tagged-only', '仅遮罩命中的记忆标签块（防误伤普通预设）', '开启后只检查带上方标签的块，跳过未加标签的普通系统提示词')}
        ${sw('we-floors', '近楼不在场改写', '发言视角当时不在场的剧情楼，发送副本替换为〔不在场〕')}
        ${sw('we-include-user', '在场视角包含玩家', '关闭时，世界卡只要有其他角色在场就会排除玩家独享秘密，防止 NPC 读心')}
        <div class="we-row">
          <label for="we-perspective" class="we-label">视角模式</label>
          <select id="we-perspective" class="text_pole">
            <option value="auto">自动适配（单卡/世界卡在场视角）</option>
            <option value="strict">严格单角色</option>
          </select>
        </div>
        <div class="we-row">
          <label for="we-ooc-mode" class="we-label">场外免打扰</label>
          <select id="we-ooc-mode" class="text_pole">
            <option value="off">关闭（仅自动识别预设特殊模式/OOC）</option>
            <option value="once">仅本轮全休眠（跑完自动恢复）</option>
            <option value="on">持续全休眠（闲聊/拷打/设定讨论期间跳过世界引擎）</option>
          </select>
        </div>
        <div class="we-row">
          <label for="we-tags" class="we-label">额外标签</label>
          <input id="we-tags" class="text_pole" type="text" placeholder="逗号分隔，如 <记忆回溯>">
        </div>
        <div class="we-row">
          <label for="we-custom-story-tags" class="we-label">正文补充标签</label>
          <input id="we-custom-story-tags" class="text_pole" type="text" placeholder="可选：留空即识别主流正文标签，如 maintext, content">
        </div>
        <div class="we-row">
          <label for="we-custom-exclude-tags" class="we-label">正文补充排除标签</label>
          <input id="we-custom-exclude-tags" class="text_pole" type="text" placeholder="可选：追加要剥离的非正文块，如 my_panel, custom_var">
        </div>
        ${sw('we-use-promptonly-regex', '借用酒馆「仅提示词(promptOnly)」正则提纯正文', '读取已启用的 promptOnly 正则协助剥离卡片面板/变量块；绝不引入外观美化 HTML 正则')}
        <div class="we-row">
          <label for="we-manual" class="we-label">强制发言角色</label>
          <input id="we-manual" class="text_pole" type="text" placeholder="留空=自动识别">
        </div>
      </div>
      <div class="we-card">
        <div class="we-card-head">
          <h4>最近一次拦截</h4>
          <button type="button" id="we-refresh" class="menu_button menu_button_small">刷新</button>
        </div>
        <div id="we-report" class="we-box"><div class="we-empty">（还没有拦截记录）</div></div>
      </div>
      <div class="we-card">
        <h4>离线视角预览</h4>
        <div class="we-row">
          <label for="we-speaker" class="we-label">预览角色</label>
          <select id="we-speaker" class="text_pole"></select>
        </div>
        <div class="we-row we-col">
          <label for="we-memo" class="we-label">模拟注入文本</label>
          <textarea id="we-memo" class="text_pole" rows="3"></textarea>
        </div>
        <div class="we-row">
          <button type="button" id="we-preview" class="menu_button we-btn-primary">预览该角色可见内容</button>
          <button type="button" id="we-preview-fill-real" class="menu_button">从当前图谱抽样</button>
        </div>
        <div id="we-preview-out" class="we-box"><div class="we-empty">选好角色后点「预览该角色可见内容」，或在图谱页点「查视角 →」。</div></div>
      </div>
    </div>

    <div class="we-pane" data-tab="book">
      <div class="we-banner-hint we-api-hint" style="display:none">
        <span>提示：世界书随身字典与按需激活均为 <b>0 调用</b>；仅下方进阶「智能补漏」需副 API。</span>
        <button type="button" class="menu_button menu_button_small we-btn-primary we-goto-api">去配置副 API →</button>
      </div>
      <div class="we-card">
        <div class="we-card-head">
          <h4>世界书随身人设字典（0 调用 · 零污染图谱）</h4>
          <button type="button" id="we-wb-dict-refresh" class="menu_button menu_button_small">重新索引</button>
        </div>
        ${sw('we-wb-dict-enabled', '启用世界书随身人设字典（推荐）', '静态索引人物人设与别名（0 调用），后台推进时按需查阅，不再向图谱批量灌入未出场僵尸角色')}
        ${sw('we-wb-auto-activate', '正文提及角色时自动按需激活进图谱', '仅当聊天正文真正提到字典人物或别名时，自动建档并补齐别名归并（如 陈墨瞳 → 诺诺）')}
        <div id="we-wb-dict-status" class="we-box we-out-pre">（正在索引当前角色关联世界书…）</div>
        <div class="we-row" style="margin-top:8px">
          <button type="button" id="we-wb-prune-zombies" class="menu_button we-btn-primary">清理旧存档未出场世界书僵尸角色</button>
        </div>
        <div id="we-wb-dict-out" class="we-note" style="margin-top:6px">只清理批量导入但 0 事实、0 认知边、0 暗线关联的僵尸条目，100% 保留所有活跃角色与全部剧情事实。</div>
      </div>
      <div class="we-card">
        <details class="we-details" id="we-book-legacy-details">
          <summary>高级/兼容：手动批量导入世界书名册（不建议大世界书全量灌入）</summary>
          <div class="we-details-body">
            <div class="we-grid-2">
              <div class="we-field">
                <label for="we-book">世界书</label>
                <select id="we-book" class="text_pole"></select>
              </div>
              <div class="we-field">
                <label for="we-schema">书型</label>
                <select id="we-schema" class="text_pole">
                  <option value="">自动检测</option>
                  <option value="city">城市式（位置/地点/规模）</option>
                  <option value="region">区域式（区域/层级）</option>
                  <option value="role">角色式（性别/身份/年龄）</option>
                  <option value="flat">散装（只做名册）</option>
                </select>
              </div>
            </div>
            ${sw('we-lore', '常驻条目导入为公共事实', '把 constant 条目作为所有已知角色可见的背景事实')}
            ${sw('we-other', '包含「杂项」条目', '同时导入未能明确归类的其它条目')}
            ${sw('we-tables', '解析 Markdown 表格', '支持从数据库/ACU 导出的角色表、地点表提取名册')}
            <div class="we-row">
              <button type="button" id="we-book-preview" class="menu_button">检测/预览</button>
              <button type="button" id="we-book-import" class="menu_button we-btn-primary">导入到当前聊天（0 调用）</button>
            </div>
            <div id="we-book-out" class="we-box we-out-pre">（还没导入过）</div>
          </div>
        </details>
      </div>
      <div class="we-card">
        <details class="we-details" id="we-fill-details">
          <summary>可选进阶：副 API 字典智能补漏（仅补漏网人物进随身字典 · 不污染图谱）</summary>
          <div class="we-details-body">
            <div id="we-fill-estimate" class="we-box we-out-pre">（选定世界书后自动按新规则统计漏网人物，0 调用）</div>
            <div class="we-row" style="margin-top:8px">
              <label for="we-fill-max-batches" class="we-label">单次上限</label>
              <select id="we-fill-max-batches" class="text_pole">
                <option value="1">最多 1 次调用（约 35 条）</option>
                <option value="3" selected>最多 3 次调用（约 105 条，推荐）</option>
                <option value="5">最多 5 次调用（约 175 条）</option>
              </select>
            </div>
            <div class="we-row">
              <button type="button" id="we-fill" class="menu_button we-btn-primary">补漏进随身字典</button>
              <button type="button" id="we-fill-stop" class="menu_button we-btn-danger" style="display:none">停止</button>
              <button type="button" id="we-fill-reset-cache" class="menu_button">清本书补漏缓存</button>
            </div>
            <div id="we-fill-out" class="we-note" style="margin-top:6px">会自动跳过章节幕名、时间线、言灵/设定词以及随身字典已 0 调用收录的人物；仅把格式特殊的漏网散文人物写入随身字典，不向图谱塞僵尸。</div>
          </div>
        </details>
      </div>
    </div>

    <div class="we-pane" data-tab="sim">
      <div class="we-banner-hint we-api-hint" style="display:none">
        <span>⚠️ 尚未配置副 API，后台推进暂不可用（绝不会消耗主线额度）。</span>
        <button type="button" class="menu_button menu_button_small we-btn-primary we-goto-api">去配置副 API →</button>
      </div>

      <div class="we-card">
        <h4>世界推进（独立任务 · 副 API）</h4>
        ${sw('we-sim', '启用后台推进', '按设定节奏推演视野之外其他角色的动态（自动与手动共用所选档位）')}
        ${sw('we-scene-echo', '遇人/入地自动回响（0 调用）', '发言前把外界风声、高潮暗线伏笔与在场动态注入提示词，驱动正文自然呼应')}
        ${sw('we-feed', '把【世界动态】注入提示词', '将最新世界摘要附在当前轮用户输入前')}
        ${sw('we-feed-omni', '【世界动态】以旁白全知视角透出', '开启后跳过防全知遮罩，便于 AI 知道后台伏笔')}
        <div class="we-row">
          <label for="we-sim-depth" class="we-label">推进深度</label>
          <select id="we-sim-depth" class="text_pole">
            <option value="standard">标准（导演 + 角色演绎 + 按需整理，2~3 次副 API）</option>
            <option value="lite">精简（单次快速推演，1 次副 API）</option>
            <option value="deep">深度剧场（总导演 + N 人独立知情视角 + 合流汇总，2+N 次副 API）</option>
          </select>
        </div>
        <div class="we-row">
          <label for="we-sim-recent-floors" class="we-label">读取近期正文楼层</label>
          <select id="we-sim-recent-floors" class="text_pole">
            <option value="2">2 轮最近完整正文（极省额度，含清洗保护）</option>
            <option value="4">4 轮最近完整正文（推荐：不腰斩长正文结尾）</option>
            <option value="6">6 轮最近完整正文（连续性强，适合长剧情）</option>
            <option value="8">8 轮最近完整正文（超深溯源，仅大额度推荐）</option>
          </select>
        </div>
        <div class="we-row">
          <label for="we-echo-density" class="we-label">后台回响注入篇幅</label>
          <select id="we-echo-density" class="text_pole">
            <option value="compact">紧凑（≤ 2,000 字，保底各渠道基本动向）</option>
            <option value="standard">标准（≤ 6,000 字，推荐：各渠道独立配额＋演进人设）</option>
            <option value="detailed">详尽（≤ 12,000 字，充分承接人物成长与宏观大局）</option>
          </select>
        </div>
        <div id="we-sim-deep-opts" class="we-box" style="display:none;margin-bottom:8px">
          <div class="we-grid-2">
            <div class="we-field">
              <label for="we-sim-deep-actors">每次推演人数上限（2~6 人）</label>
              <input id="we-sim-deep-actors" class="text_pole" type="number" min="2" max="6" step="1">
            </div>
            <div class="we-field">
              <label for="we-sim-deep-events">每人事件上限（1~3 条）</label>
              <input id="we-sim-deep-events" class="text_pole" type="number" min="1" max="3" step="1">
            </div>
          </div>

          <div id="we-sim-deep-budget-note" class="we-note" style="margin:4px 0 0"></div>
        </div>
        <div class="we-grid-2">
          <div class="we-field">
            <label for="we-sim-every">每 N 次有效 AI 正文回复检查一次（转场不提前）</label>
            <input id="we-sim-every" class="text_pole" type="number" min="1" max="20" step="1">
          </div>
          <div class="we-field">
            <label for="we-sim-limit">每日上限</label>
            <input id="we-sim-limit" class="text_pole" type="number" min="1" step="1">
          </div>
          <label class="we-field">单次推进请求上限（0 不限）<input class="text_pole" id="we-run-cap" type="number" min="0" step="1"></label>
          <label class="we-field">每日副 API Token 预算（0 不限）<input class="text_pole" id="we-token-cap" type="number" min="0" step="1"></label>
        </div>
        <details class="we-card" id="we-policy"><summary>当前存档 · 世界规则与情感保护</summary>
          ${sw('we-sim-allow-warmup','世界书暖场','仅放行具有因果证据的间接影响')}
          ${sw('we-l-romance','NPC 自主恋爱','保留既有关系')}
          ${sw('we-l-protect','玩家感情保护','确认关系后保护，可额外指定名单')}
          ${sw('we-l-mutable','允许原作感情变化','必须由实际剧情推动')}
          ${sw('we-l-historyOnly','数据库仅导入纪要与纲要','配合世界书表格导入使用')}
          <label>点名放行（顿号分隔）<input class="text_pole" id="we-l-allow"></label>
          <label>额外保护名单<input class="text_pole" id="we-l-protected"></label>
          <label>当前世界或副本标识（留空自动）<input class="text_pole" id="we-l-world"></label>
          <label>副本小时 / 现实小时（0 自动）<input type="number" class="text_pole" id="we-l-ratio" min="0"></label>
          <label>剧情锁<select id="we-l-lock" class="text_pole"><option value="auto">自动</option><option value="on">锁定</option><option value="off">已离开副本</option></select></label>
          <label>信息渠道<select id="we-l-genre" class="text_pole"><option value="auto">按设定</option><option value="local">本地</option><option value="modern">现代</option><option value="fantasy">奇幻</option><option value="space">星际</option></select></label>
          <label>卡内事件<select id="we-l-parallel" class="text_pole"><option value="coop">协同</option><option value="native">原卡优先</option><option value="off">独立</option></select></label>
          <label>正文总预算（字符，0 跟随密度）<input id="we-l-budget" class="text_pole" type="number" min="0"></label>
          <pre class="we-note" id="we-l-audit" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre></details>
        <div id="we-cadence" class="we-hint" style="white-space:pre-line"></div>
        <div class="we-hint">发送前按输入字节和最大输出预留。无用量回执按估算统计，宿主附加内容及内部重试可能未计入。手动推进不改变周期。</div>
        <div class="we-row">
          <button type="button" id="we-sim-run" class="menu_button we-btn-primary">手动推进 / 失败后重试</button>
          <button type="button" id="we-sim-purge-protag" class="menu_button">清理误推主角事件</button>
          <button type="button" id="we-sim-clear" class="menu_button">清除推演事实</button>
        </div>
        <div id="we-sim-out" class="we-box"><div class="we-empty">（还没有推演记录）</div></div>
      </div>

      <div class="we-card" id="we-macro-card">
        <div class="we-card-head">
          <h4>宏观大世界事件（低频联动 · 按证据结算）</h4>
          <span id="we-macro-count" class="we-chip">0/4</span>
        </div>
        ${sw('we-macro-enabled', '启用宏观大世界引擎（默认每 2 次推进耗 1 次副 API）', '独立于具体熟人 NPC，推动势力洗牌、经济物价、天象异变与突发危机；需明确结算，不因模型遗漏自动落幕')}
        ${sw('we-macro-omen', '开启 0 调用命运签（打破推演惯性）', '每次宏观推进随机抽取一枚中性事件原型（如权力真空/通道封锁），避免局势重复打转')}
        <div class="we-row">
          <label for="we-macro-every" class="we-label">触发频率（每 N 次世界推进）</label>
          <input id="we-macro-every" class="text_pole" type="number" min="1" max="6" step="1">
        </div>
        <div class="we-row">
          <button type="button" id="we-macro-run" class="menu_button">手动推一次宏观事件</button>
          <button type="button" id="we-macro-clear" class="menu_button">清空宏观事件</button>
        </div>
        <div id="we-macro-out" class="we-note" style="margin:6px 0"></div>
        <div id="we-macro-list" class="we-arc-list"><div class="we-empty">（当前暂无宏观事件：每 2 次世界推进会自动生成/推进）</div></div>
      </div>

      <div class="we-card" id="we-arcs-card">
        <div class="we-card-head">
          <h4>进行中的暗线</h4>
          <span id="we-arcs-count" class="we-chip">0/5</span>
        </div>
        <div id="we-arcs-list" class="we-arc-list"><div class="we-empty">（当前还没有后台暗线）</div></div>
        <div id="we-digest-box" class="we-digest-box" style="display:none"></div>
        <div class="we-row" style="margin-top:10px">
          <input id="we-arc-title" class="text_pole" type="text" placeholder="新暗线标题（如：码头货船动向）">
          <input id="we-arc-hook" class="text_pole" type="text" placeholder="下一步伏笔（可选）">
          <button type="button" id="we-arc-add-btn" class="menu_button">新增暗线</button>
        </div>
      </div>

      <div class="we-card">
        <details class="we-details" id="we-prompt-details">
          <summary>推演提示词（查看内置提示词 / 自定义补充要求）</summary>
          <div class="we-details-body">
            <div class="we-row">
              <label for="we-prompt-step" class="we-label">查看步骤</label>
              <select id="we-prompt-step" class="text_pole">
                <option value="director">标准 1 · 世界导演（管暗线与角色目标）</option>
                <option value="actorSim">标准 2 · 角色演绎与传谣（事件/移动/传话）</option>
                <option value="compactor">标准 3 · 整理压缩官（仅积压时整理摘要）</option>
                <option value="lite">精简模式 · 单步推演</option>
                <option value="deepDirector">深度剧场 1 · 总导演（选角与新冲突切入点）</option>
                <option value="deepActor">深度剧场 2 · 单人独立知情视角（物理隔离）</option>
                <option value="deepSynth">深度剧场 3 · 合流汇总官（暗线与外界风声）</option>
                <option value="macroWorld">宏观大世界 · 势力/天象/既成事实推演</option>
              </select>
            </div>
            <pre id="we-prompt-view" class="we-box we-out-pre"></pre>
            <div class="we-row we-col" style="margin-top:10px">
              <label for="we-sim-custom-prompt" class="we-label">附加推演要求（可选，自动拼进导演与演绎提示词）</label>
              <textarea id="we-sim-custom-prompt" class="text_pole" rows="3" maxlength="400" placeholder="例如：严格保持现代悬疑写实基调，优先推进案件与人物冲突，少写无关日常吃饭睡觉。"></textarea>
            </div>
            <div class="we-row">
              <button type="button" id="we-prompt-save" class="menu_button we-btn-primary">保存补充要求</button>
              <button type="button" id="we-prompt-reset" class="menu_button">一键还原默认</button>
            </div>
          </div>
        </details>
      </div>
    </div>

    <div class="we-pane" data-tab="bridge">
      <div class="we-card">
        <div class="we-card-head">
          <h4>原版「哈罗记忆库」桥接状态</h4>
          <button type="button" id="we-bridge-refresh" class="menu_button menu_button_small">重新探测</button>
        </div>
        <div id="we-bridge-status" class="we-kv-list"><div class="we-empty">（探测中）</div></div>
      </div>

      <div class="we-card">
        <h4>协作策略（智能分工，避免重复建图与双重改写）</h4>
        <div class="we-row">
          <label for="we-bridge-mode" class="we-label">桥接模式</label>
          <select id="we-bridge-mode" class="text_pole">
            <option value="auto">自动协作（推荐：检测到原版哈罗启用时自动分工）</option>
            <option value="manual">独立运行 + 允许手动互导</option>
            <option value="off">关闭所有桥接与兼容处理</option>
          </select>
        </div>
        ${sw('we-bridge-yield-delta', '协作时让渡主线建图规则', '开启后检测到原版哈罗时不再注入 <ep_delta>，避免与 <ta_graph_delta> 双重出块')}
        ${sw('we-bridge-parse-haro', '自动兼读 <ta_graph_delta> 与 <graph_op>', '收到消息时顺手吸收哈罗建图结果（0 额外请求）')}
        ${sw('we-bridge-yield-floor', '协作时让渡近楼不在场改写', '避免与哈罗重复把缺席楼层替换成占位文本')}
        ${sw('we-bridge-skip-prompts', '放行哈罗注入的记忆提示块', '白名单跳过 <epistemic_long_term_memory> / <private_memory> / <narrator_memory>')}
      </div>

      <div class="we-card">
        <h4>柏宝书（ST-BaiBai-Book）原生兼容</h4>
        <div id="we-baibai-status" class="we-kv-list"><div class="we-empty">（探测中）</div></div>
        <div class="we-row" style="margin-top:8px">
          <details class="we-card"><summary>千千结 · 只读人物和地点导入</summary>
        <textarea class="text_pole" id="we-qqj-text" placeholder="可选，每行一个地点"></textarea>
        <button type="button" class="menu_button" id="we-qqj-preview">预览</button>
        <button type="button" class="menu_button" id="we-qqj-import" disabled>确认导入</button>
        <div class="we-note" id="we-qqj-out"></div></details>
        <button type="button" id="we-baibai-sync" class="menu_button we-btn-primary">0 调用同步柏宝书人物与场景到图谱</button>
        </div>
        <div id="we-baibai-out" class="we-box we-out-pre">（检测到柏宝书数据时可一键 0 调用导入人物与场景；日常对话中的私密简报与后台摘要已全自动兼容）</div>
      </div>

      <div class="we-card">
        <h4>图谱互导与隐藏正则维护</h4>
        <div class="we-row">
          <button type="button" id="we-bridge-sync-now" class="menu_button we-btn-primary">从当前聊天哈罗快照同步</button>
          <button type="button" id="we-bridge-import-btn" class="menu_button">导入哈罗 .json 备份</button>
          <input id="we-bridge-import-file" class="we-file-input" type="file" accept=".json,application/json">
        </div>
        <div class="we-row">
          <button type="button" id="we-bridge-export-all" class="menu_button">导出为哈罗 .json（全量）</button>
          <button type="button" id="we-bridge-export-sim" class="menu_button">导出为哈罗 .json（仅后台推演）</button>
          <button type="button" id="we-bridge-fix-regex" class="menu_button">检查/同步隐藏正则</button>
        </div>
        <div id="we-bridge-out" class="we-box we-out-pre">（尚未执行互导）</div>
        <div class="we-tribute">
          致敬原版项目：<b>哈罗记忆库（Jackieji00 / st-epistemic-graph-rag）</b>。本桥接层采用安全双通道设计：后台推演新事件默认通过「在场动态回响 / 世界动态」即时生效，不冒险篡改原版 IndexedDB 与向量库，同时支持导出标准 <code>.json</code> 无损导入哈罗记忆中心。
        </div>
      </div>
    </div>

    <div class="we-pane" data-tab="log">
      <div class="we-card">
        <div class="we-card-head">
          <h4>运行日志</h4>
          <div id="we-log-filters" class="we-subtabs">
            <button type="button" class="we-subtab we-active" data-lvl="all">全部</button>
            <button type="button" class="we-subtab" data-lvl="error">错误</button>
            <button type="button" class="we-subtab" data-lvl="warn">警告</button>
            <button type="button" class="we-subtab" data-lvl="info">信息</button>
          </div>
        </div>
        <div class="we-row">
          <button type="button" id="we-diag-export" class="menu_button we-btn-primary">导出完整诊断包</button>
          <button type="button" id="we-diag-copy" class="menu_button">复制诊断摘要</button>
          <button type="button" id="we-log-export" class="menu_button">导出日志</button>
          <button type="button" id="we-log-clear" class="menu_button we-btn-danger">清空</button>
        </div>
        <div id="we-log" class="we-box we-log-list"><div class="we-empty">（暂无日志）</div></div>
      </div>
    </div>
  </div>
`;

const STYLE = ``;

function renderReportHtml(rep) {
  if (!rep) return '<div class="we-empty">（还没有拦截记录）</div>';
  const flagCls = rep.applied ? 'we-chip-warn' : (rep.changed ? 'we-chip-accent' : 'we-chip-ok');
  const flagTxt = rep.applied ? '已改写' : (rep.changed ? '可改写（未应用）' : '无可改写');
  const head = [
    `<span class="we-chip ${flagCls}">${flagTxt}</span>`,
    `<span class="we-chip">${escHtml(rep.at || '')}</span>`,
    `<span class="we-chip">类型 ${escHtml(rep.type || '?')}</span>`,
    rep.haroCoop ? '<span class="we-chip we-chip-accent">哈罗协作</span>' : '',
    rep.graphRule ? '<span class="we-chip we-chip-ok">建图规则已注入</span>' : '',
  ].filter(Boolean).join('');

  if (rep.skipped) {
    return `<div class="we-report-head">${head}</div><div class="we-warn">跳过：${escHtml(rep.skipped)}</div>`;
  }

  const meta = `<div class="we-kv-row"><span class="we-kv-k">当前视角</span><span class="we-kv-v">${escHtml(rep.speaker || '?')}（候选块 ${rep.candidateCount ?? 0}）</span></div>`;
  if (!rep.blocks || !rep.blocks.length) {
    return `<div class="we-report-head">${head}</div>${meta}<div class="we-empty">没有识别到需要处理的注入块。</div>`;
  }

  const items = rep.blocks.map(b => {
    const stageTag = b.stage ? ` · ${b.stage}` : '';
    const statusChip = b.changed
      ? `<span class="we-chip we-chip-warn">遮 ${b.maskedCount} 句</span>`
      : '<span class="we-chip we-chip-ok">无变化</span>';
    const quotes = (b.masked || []).slice(0, 4).map(m =>
      `<div class="we-masked-quote">${escHtml(m.sentence)} ${m.blockedBy.map(id => `<span class="we-chip">${escHtml(id)}</span>`).join('')}</div>`,
    ).join('');
    return `<div class="we-report-item"><div class="we-report-line"><span>#${b.index} <span class="we-chip">${escHtml(b.reason + stageTag)}</span> · ${b.originalLength} 字</span>${statusChip}</div>${quotes}</div>`;
  }).join('');

  return `<div class="we-report-head">${head}</div>${meta}${items}`;
}

function renderGraphHtml(g) {
  if (!g) return '<div class="we-empty">（还没有建图记录）</div>';
  if (!g.ok) return `<div class="we-warn">${escHtml(g.at || '')} · ${escHtml(g.reason || '失败')}</div>`;
  const chips = [
    `<span class="we-chip we-chip-ok">楼层 #${escHtml(g.floor)}</span>`,
    `<span class="we-chip">新增事实 ${g.facts}</span>`,
    `<span class="we-chip">认知边 ${g.grants}</span>`,
    `<span class="we-chip">角色 +${g.actors}</span>`,
    `<span class="we-chip">地点 +${g.places}</span>`,
    `<span class="we-chip">移动 ${g.moves}</span>`,
  ].join(' ');
  const errHtml = g.errors?.length ? `<div class="we-warn">异常：${escHtml(g.errors.join('；'))}</div>` : '';
  return [
    `<div class="we-report-head">${chips}</div>`,
    `<div class="we-kv-row"><span class="we-kv-k">${escHtml(g.at || '')}</span><span class="we-kv-v">累计事实 ${g.totalFacts} 条 / 认知边 ${g.totalGrants} 条</span></div>`,
    errHtml,
  ].join('');
}

let refs = null;
function paintReport() { try { refs?.$report.html(renderReportHtml(settings().lastReport)); } catch { /* ignore */ } }
function paintGraphReport() {
  try { refs?.$graph.html(renderGraphHtml(chatLastGraph() || settings().lastGraph)); } catch { /* ignore */ }
}

async function buildPanel() {
  const [c, graphUi, avatarUi] = await Promise.all([
    loadCore(),
    import(coreUrl('./src/ui/graph_canvas.mjs')),
    import(coreUrl('./src/ui/avatars.mjs')),
  ]);
  const $ = jQuery;
  const $root = $(TEMPLATE);
  const s = settings();

  let preview;
  const fields=['romance','protect','mutable','historyOnly','allow','protected','world','ratio','lock','genre','parallel','budget','warm'];
  const flag=k=>['romance','protect','mutable','historyOnly','warm'].includes(k);
  const field=k=>$root.find(k==='warm'?'#we-sim-allow-warmup':'#we-l-'+k);
  const renderPolicy=()=>{
    const store=chatStore();if(!store)return;
    const p=c.preferences(store),l=store.state?.living;
    for(const k of fields)if(flag(k))field(k).prop('checked',!!p[k]);else field(k).val(p[k]??'');
    const env=l?.boundary?.env;
    const a=l?.audit||{};
    const bb=c.detectBaiBaiEnvironment({globalObj:globalThis});
    let qq='未安装';try{qq=globalThis.qqj_v3_public_bridge_v1?.getStatus()?.status||qq}catch{qq='未就绪'}
    const parallel=ctxInfo()?.chat?.some(c.parallelFloor);
    $root.find('#we-compat').text([SCRIPT_MODE?'酒馆助手脚本':'原生扩展','运行 '+PLUGIN_VERSION+' · '+(globalThis.__WE_CONFLICT__||'单实例'),
      '哈罗 '+(currentBridgeContext(c).policy.coopActive?'协作':'未协作')+' ｜ 柏宝书 '+(bb.active?'已连接':'无活动快照')+' ｜ 千千结 '+qq,
      '数据库记录 '+(store.state?.tableRecords?.length||0)+' ｜ 副 API '+(s.activeSlot+1)+' · 今日 '+(s.simDailyDate===todayKey()?s.simDailyCount:0)+' / '+s.simDailyLimit,
      parallel?'检测到平行事件，卡内 API 消耗独立计费':'未见平行事件',
      env?'世界 '+env.world+' ｜ '+(env.locked?'副本锁定':'未锁定')+' ｜ '+(env.hard?'复杂战斗':'通用规则'):'规则待确认'
    ].join('\n'));
    $root.find('#we-l-audit').text(['本轮选角 '+(a.selected||0)+' ｜ 请求 '+(a.actual||0),
      ...(a.decisions||[]),'待传播 '+(l?.signals?.filter(x=>!x.delivered).length||0)+' ｜ 待核实 '+(l?.review?.length||0),
      ...(l?.review||[]).slice(-3).map(x=>'#'+x.floor+' '+x.reason+' '+x.detail),
      ...(l?.worlds||[]).slice(-4).map(x=>x.name+' · 已知流逝 '+x.hours+'h，折算外界 '+(x.outsideHours??'未知')+'h'),
      '最近注入 '+(a.injected||0)+' 字符（约 '+Math.ceil((a.injected||0)*0.8)+' Token）',a.preview||''].join('\n'));
  };
  for(const k of fields)field(k).on('change',e=>{
    const store=chatStore();if(!store)return;
    const p=c.preferences(store);
    p[k]=flag(k)?e.target.checked:['ratio','budget'].includes(k)?Math.min(60000,Math.max(0,Number(e.target.value)||0)):String(e.target.value||'').trim().slice(0,300);
    if(k==='budget'&&p[k])p[k]=Math.max(400,Math.trunc(p[k]));
    simulationEpoch++;saveChatState(store.state,store.lastGraph);renderPolicy();
  });
  $root.find('#we-qqj-preview').on('click',()=>{
    preview=null;
    const text=$root.find('#we-qqj-text').val()||'';
    try{
      const info=c.knotsPreview(globalThis.qqj_v3_public_bridge_v1,text);
      preview={store:chatStore(),epoch:simulationEpoch,info,text};
      $root.find('#we-qqj-out').text('人物 '+info.people.map(x=>x.name).join('、')+' ｜ 地点 '+info.places.map(x=>x.name+'('+x.source+')').join('、'));
      $root.find('#we-qqj-import').prop('disabled',!(info.people.length+info.places.length));
    }catch{$root.find('#we-qqj-out').text('接口未就绪，请稍后再试。')}
  });
  $root.find('#we-qqj-import').on('click',()=>{
    const store=chatStore();
    if(!store||preview?.store!==store||preview.epoch!==simulationEpoch||preview.text!==($root.find('#we-qqj-text').val()||''))return;
    try{
      const data=c.knotsPreview(globalThis.qqj_v3_public_bridge_v1,preview.text);
      if(JSON.stringify(data)!==JSON.stringify(preview.info))throw Error();
      const state=store.state||c.emptyState(),n=c.importKnots(state,data);
      c.buildCanonical(state);saveChatState(state,store.lastGraph);preview=null;
      $root.find('#we-qqj-out').text('只读导入完成，新增 '+n+' 项。');refs?.refresh?.();
    }catch{$root.find('#we-qqj-out').text('快照已变，请重新预览。')}
  });
  $root.find('#we-rescan').on('click',()=>{renderPolicy();paintBridge()});
  $root.find('#we-detach').on('click',()=>{
    preview=null;wbDictCache={key:'',dict:null,sources:[]};$root.find('#we-qqj-out').text('');renderPolicy();paintBridge();
  });
  $root.find('#we-news-repo').val(s.newsRepo||'').on('change',e=>{s.newsRepo=e.target.value.trim();s.newsChecked=0;s.news=null;persistSettings()});
  if(!SCRIPT_MODE && WE_LINK_INSTALL) $root.find('#we-update-manager').prop('hidden',false).on('click',()=>{
    const manager=document.getElementById('extensions_details');
    if(manager && !manager.disabled)manager.click();
    else globalThis.toastr?.info?.('请手动打开酒馆扩展管理，找到世界引擎并检查更新。');
  });
  $root.find('#we-news-auto').prop('checked',s.newsAuto!==false).on('change',e=>{s.newsAuto=e.target.checked;persistSettings()});
  $root.find('#we-news-check').on('click',async()=>{$root.find('#we-news-text').text(await checkNotice(true))});
  $root.find('#we-news-later').on('click',()=>{s.laterUntil=Date.now()+86400000;s.notifiedRelease=null;persistSettings();updateChrome()});
  $root.find('#we-news-ignore').on('click',()=>{s.ignoredRelease=s.news?.latest;persistSettings();updateChrome()});
  if(showAvailable(s))$root.find('#we-news-text').text('发现 v'+s.news.latest+' '+s.news.title+'\n'+s.news.changes.join('\n'));
  const AV_SRC_LABELS = {
    custom: '玩家自定义（优先）',
    card: '大卡内置/缓存头像',
    dom: '页面自动捕获头像',
    st: '酒馆角色/Persona 头像',
  };
  let editingAvatarActorId = null;
  let pendingDeleteActorId = null;
  let editingIdentityActorId = null;
  let backfillStopFlag = false, backfillRunning = false;

  const paintIgnoredActors = () => {
    const st = activeState();
    const list = Array.isArray(st?.ignoredActors) ? st.ignoredActors : [];
    const $wrap = $root.find('#we-ignored-wrap');
    const $box = $root.find('#we-ignored-actors');
    if (!list.length) {
      $wrap.hide();
      $box.empty();
      return;
    }
    $wrap.show();
    $box.html(list.map(nm =>
      `<span class="we-chip we-ignore-chip">${escHtml(nm)} <button type="button" class="we-unignore-btn" data-unignore="${escHtml(nm)}" title="解除屏蔽">×</button></span>`,
    ).join(''));
  };

  const openDeleteActorConfirm = aid => {
    const st = activeState();
    const actor = st?.actors?.find(a => a.id === aid);
    if (!actor) return;
    pendingDeleteActorId = actor.id;
    $root.find('#we-del-actor-name').text(actor.name);
    $root.find('#we-del-actor-block').prop('checked', false);
    $root.find('#we-del-actor-box').show();
  };

  const openIdentityEditor = aid => {
    const st = activeState();
    const actor = st?.actors?.find(a => a.id === aid);
    if (!actor || !st) return;
    editingIdentityActorId = actor.id;
    c.ensureActorIdentities?.(actor);
    $root.find('#we-id-actor-name').text(actor.name);
    const chipsHtml = (actor.identities || []).map(x => {
      const badge = x.isPublic !== false ? '公开' : '秘密马甲';
      const isCur = x.name === actor.name ? '（主显示）' : '';
      return `<button type="button" class="we-chip we-id-switch-btn" data-id-name="${escHtml(x.name)}" title="点此切换为主显示身份">${escHtml(x.name)} [${badge}]${isCur}</button>`;
    }).join('');
    $root.find('#we-id-chips').html(chipsHtml || '<span class="we-empty">暂无多身份</span>');
    const others = (st.actors || []).filter(a => a && a.id !== actor.id);
    $root.find('#we-id-merge-src').html(
      others.length
        ? others.map(a => `<option value="${escHtml(a.id)}">${escHtml(a.name)}</option>`).join('')
        : '<option value="">（没有其他可合并角色）</option>',
    );
    $root.find('#we-id-new-name').val('');
    $root.find('#we-id-dyn-profile').val(actor.dynamicProfile || '');
    $root.find('#we-identity-box').show();
  };

  const getAvatarResolver = st => avatarUi.collectAvatarRegistry({
    ctx: ctxInfo(),
    settings: s,
    state: st,
    doc: typeof document !== 'undefined' ? document : null,
  });

  const renderThumbHtml = (name, url) => (
    url
      ? `<img class="we-av-thumb" src="${escHtml(url)}" alt="${escHtml(name)}">`
      : `<span class="we-av-thumb we-av-fallback">${escHtml(String(name || '?').slice(0, 1))}</span>`
  );

  const openAvatarEditor = aid => {
    const st = activeState();
    const actor = st?.actors?.find(a => a.id === aid);
    if (!actor) return;
    editingAvatarActorId = actor.id;
    const vis = getAvatarResolver(st).resolve(actor);
    $root.find('#we-av-name').text(`${actor.name} · 头像设置`);
    $root.find('#we-av-source').text(`当前来源：${AV_SRC_LABELS[vis.source] || '未设置头像（显示首字印记）'}`);
    $root.find('#we-av-preview').html(renderThumbHtml(actor.name, vis.url));
    $root.find('#we-av-url').val(vis.source === 'custom' && vis.url && !vis.url.startsWith('data:') ? vis.url : '');
    $root.find('#we-avatar-editor').show();
  };

  const saveActorCustomAvatar = (actor, nextUrl) => {
    if (!actor) return;
    const st = activeState();
    const normKey = avatarUi.normalizeAvatarKey(actor.name);
    if (!s.customAvatars || typeof s.customAvatars !== 'object') s.customAvatars = {};
    if (st && (!st.customAvatars || typeof st.customAvatars !== 'object')) st.customAvatars = {};

    if (!nextUrl) {
      if (st?.customAvatars) delete st.customAvatars[actor.id];
      if (normKey) delete s.customAvatars[normKey];
    } else {
      if (st?.customAvatars) st.customAvatars[actor.id] = nextUrl;
      if (normKey) s.customAvatars[normKey] = nextUrl;
    }

    if (loadChatState() && st) saveChatState(st, chatLastGraph());
    else persistSettings();
    persistSettings();

    paintBrowser();
    openAvatarEditor(actor.id);
  };

  const renderQuotaBarHtml = (usedRaw, limitRaw, label = '今日副 API 额度') => {
    const limit = Math.max(1, Number(limitRaw) || 40);
    const used = Math.max(0, Number(usedRaw) || 0);
    const pct = Math.min(100, Math.round((used / limit) * 100));
    const cls = used >= limit ? 'is-full' : (pct >= 75 ? 'is-warn' : '');
    return `
      <div class="we-quota-wrap">
        <div class="we-quota-head">
          <span>${escHtml(label)}</span>
          <b>${used} / ${limit} 次（${pct}%）</b>
        </div>
        <div class="we-quota-bar"><div class="we-quota-fill ${cls}" style="width:${pct}%"></div></div>
      </div>
    `;
  };

  const jumpToActorPerspective = aid => {
    if (!aid) return;
    s.speaker = aid;
    $speaker.val(aid);
    persistSettings();
    uiPanel?.setTab?.('know');
    $root.find('#we-preview').trigger('click');
  };

  const $speaker = $root.find('#we-speaker');
  const $memo = $root.find('#we-memo');
  const $report = $root.find('#we-report');
  const $graph = $root.find('#we-graph');
  const $previewOut = $root.find('#we-preview-out');
  const $browserList = $root.find('#we-browser-list');
  let browserSub = 'actors';
  let logFilter = 'all';

  $root.find('#we-autograph').prop('checked', s.autoGraph);
  $root.find('#we-strip-extra').prop('checked', s.stripDeltaToExtra);
  $root.find('#we-enabled').prop('checked', s.interceptorEnabled);
  $root.find('#we-apply').prop('checked', s.apply);
  const syncWarn = () => { $root.find('#we-apply-warn').toggle(!!s.apply); };
  syncWarn();
  $root.find('#we-onlysystem').prop('checked', s.onlySystem);
  $root.find('#we-tagged-only').prop('checked', s.maskTaggedOnly);
  $root.find('#we-include-user').prop('checked', s.includeUserInPresent);
  $root.find('#we-perspective').val(s.perspectiveMode === 'strict' ? 'strict' : 'auto');
  $root.find('#we-ooc-mode').val(['once', 'on'].includes(s.oocMode) ? s.oocMode : 'off');
  $root.find('#we-tags').val(s.tagPatterns);
  $root.find('#we-custom-story-tags').val(s.customStoryTags || '');
  $root.find('#we-custom-exclude-tags').val(s.customExcludeTags || '');
  $root.find('#we-use-promptonly-regex').prop('checked', s.usePromptOnlyRegex !== false);
  $root.find('#we-manual').val(s.manualSpeaker);
  $memo.val(s.memo);

  const syncOocUi = () => {
    const mode = ['once', 'on'].includes(s.oocMode) ? s.oocMode : 'off';
    $root.find('#we-ooc-mode').val(mode);
    const labelMap = { off: '场外免打扰：关', once: '场外免打扰：仅本轮', on: '场外免打扰：持续开' };
    $root.find('#we-ooc-quick').text(labelMap[mode]).toggleClass('we-active', mode !== 'off');
  };
  syncOocUi();

  const paintBrowser = () => {
    const st = activeState();
    const q = String($root.find('#we-browser-search').val() || '').trim().toLowerCase();
    $browserList.toggleClass('we-browser-list-canvas', browserSub === 'canvas');
    const avResolver = st ? getAvatarResolver(st) : null;

    if (browserSub === 'canvas') {
      avatarUi.preloadIndexedDbAvatars?.(() => {
        try { if (browserSub === 'canvas') paintBrowser(); } catch { /* ignore */ }
      });
      graphUi.renderGraphCanvas($browserList[0], st, {
        query: q,
        avatarResolver: avResolver,
        onInspectActor: jumpToActorPerspective,
        onEditAvatar: openAvatarEditor,
        onDeleteActor: openDeleteActorConfirm,
      });
      paintIgnoredActors();
      return;
    }

    if (!st) {
      $browserList.html('<div class="we-empty">当前还没有图谱数据，可开启自动建图、导入世界书或载入测试场景。</div>');
      paintIgnoredActors();
      return;
    }

    const placeMap = new Map((st.places || []).map(p => [p.id, p]));
    const actorMap = new Map((st.actors || []).map(a => [a.id, a]));

    if (browserSub === 'actors') {
      const list = (st.actors || []).filter(a => {
        if (!q) return true;
        const pName = placeMap.get(a.place)?.name || '';
        return `${a.name} ${(a.aliases || []).join(' ')} ${pName}`.toLowerCase().includes(q);
      });
      if (!list.length) {
        $browserList.html('<div class="we-empty">没有匹配的角色。</div>');
        return;
      }
      const html = list.slice(0, 80).map(a => {
        const pName = placeMap.get(a.place)?.name || '';
        const knownCount = c.visibleFactIds(st, a.id).size;
        const src = a.fromWorldbook ? '世界书' : (a.fromTable ? '表格' : (a.fromLlm ? '补漏' : '剧情建图'));
        const idCount = Array.isArray(a.identities) ? a.identities.length : 0;
        const idChip = idCount > 1 ? `<span class="we-chip we-chip-secret">🎭 ${idCount}面具</span>` : '';
        const aliasHtml = (a.aliases || []).length ? `<span class="we-chip">别名：${escHtml(a.aliases.join('、'))}</span>` : '';
        const goalHtml = a.goal ? `<span class="we-chip we-chip-accent">目标：${escHtml(a.goal)}</span>` : '';
        const dynHtml = a.dynamicProfile ? `<span class="we-chip" title="${escHtml(a.dynamicProfile)}">📝 演进人设 ${a.dynamicProfile.length}字</span>` : '';
        const placeHtml = pName ? `<span class="we-chip we-chip-accent">${escHtml(pName)}</span>` : '<span class="we-chip">位置未知</span>';
        const subMeta = [goalHtml, dynHtml, idChip, aliasHtml].filter(Boolean).join('');
        const vis = avResolver?.resolve?.(a) || { url: null };
        return `<div class="we-item">
          <div class="we-item-top">
            <div class="we-item-who">${renderThumbHtml(a.name, vis.url)}<span class="we-item-title">${escHtml(a.name)}</span></div>
            <div class="we-item-meta">
              ${placeHtml}
              <span class="we-chip we-chip-ok">已知 ${knownCount} 条</span>
              <span class="we-chip">${src}</span>
              <button type="button" class="menu_button menu_button_small we-avatar-btn" data-actor-id="${escHtml(a.id)}">换头像</button>
              <button type="button" class="menu_button menu_button_small we-id-btn" data-actor-id="${escHtml(a.id)}">马甲/合并</button>
              <button type="button" class="we-jump-btn" data-actor-id="${escHtml(a.id)}">查视角 →</button>
              <button type="button" class="menu_button menu_button_small we-btn-danger we-del-actor-btn" data-actor-id="${escHtml(a.id)}">删除</button>
            </div>
          </div>
          ${subMeta ? `<div class="we-item-meta">${subMeta}</div>` : ''}
        </div>`;
      }).join('');
      const extra = list.length > 80 ? `<div class="we-empty">已显示前 80 位（共 ${list.length} 位），请用上方搜索筛选。</div>` : '';
      $browserList.html(html + extra);
      paintIgnoredActors();
      return;
    }

    if (browserSub === 'places') {
      const actorsHere = new Map();
      for (const a of st.actors || []) {
        if (!a.place) continue;
        if (!actorsHere.has(a.place)) actorsHere.set(a.place, []);
        actorsHere.get(a.place).push(a.name);
      }
      const list = (st.places || []).filter(p => {
        if (!q) return true;
        return `${p.name} ${p.region || ''} ${p.faction || ''} ${p.scale || ''}`.toLowerCase().includes(q);
      });
      if (!list.length) {
        $browserList.html('<div class="we-empty">没有匹配的地点。</div>');
        return;
      }
      const html = list.slice(0, 80).map(p => {
        const here = actorsHere.get(p.id) || [];
        const linksLen = Array.isArray(p.links) ? p.links.length : 0;
        const tags = [
          p.region ? `<span class="we-chip">${escHtml(p.region)}</span>` : '',
          p.faction ? `<span class="we-chip we-chip-accent">${escHtml(p.faction)}</span>` : '',
          p.scale ? `<span class="we-chip">${escHtml(p.scale)}</span>` : '',
          `<span class="we-chip">相连 ${linksLen} 处</span>`,
        ].filter(Boolean).join('');
        const hereHtml = here.length
          ? `<div class="we-item-meta"><span class="we-kv-k">当前在此：</span>${here.slice(0, 8).map(n => `<span class="we-chip we-chip-ok">${escHtml(n)}</span>`).join('')}</div>`
          : '';
        return `<div class="we-item">
          <div class="we-item-top">
            <span class="we-item-title">${escHtml(p.name)}</span>
            <div class="we-item-meta">${tags}</div>
          </div>
          ${hereHtml}
        </div>`;
      }).join('');
      const extra = list.length > 80 ? `<div class="we-empty">已显示前 80 个地点（共 ${list.length} 个）。</div>` : '';
      $browserList.html(html + extra);
      return;
    }

    // facts（倒序显示最近事实）
    const grantsByFact = new Map();
    for (const g of st.grants || []) {
      if (!grantsByFact.has(g.factId)) grantsByFact.set(g.factId, []);
      const nm = actorMap.get(g.actorId)?.name || g.actorId;
      if (!grantsByFact.get(g.factId).includes(nm)) grantsByFact.get(g.factId).push(nm);
    }
    const list = [...(st.facts || [])].reverse().filter(f => {
      if (!q) return true;
      const pName = placeMap.get(f.placeId)?.name || '';
      const knowers = (grantsByFact.get(f.id) || []).join(' ');
      return `${f.content} ${(f.keywords || []).join(' ')} ${pName} ${knowers}`.toLowerCase().includes(q);
    });
    if (!list.length) {
      $browserList.html('<div class="we-empty">没有匹配的事实记录。</div>');
      return;
    }
    const html = list.slice(0, 60).map(f => {
      const knowers = grantsByFact.get(f.id) || [];
      const floorChip = Number.isFinite(f.floor) ? `<span class="we-chip">#${f.floor}</span>` : '<span class="we-chip">全局</span>';
      const secretChip = f.isSecret ? '<span class="we-chip we-chip-secret">🔒 秘密</span>' : '';
      const simChip = f.origin === 'sim' ? '<span class="we-chip we-chip-accent">后台推演</span>' : '';
      const falseChip = f.isFalse ? '<span class="we-chip we-chip-warn">谣言</span>' : '';
      const placeChip = f.placeId && placeMap.get(f.placeId) ? `<span class="we-chip">${escHtml(placeMap.get(f.placeId).name)}</span>` : '';
      const kwHtml = (f.keywords || []).slice(0, 4).map(k => `<span class="we-chip">${escHtml(k)}</span>`).join('');
      const knowHtml = knowers.length
        ? knowers.slice(0, 8).map(n => `<span class="we-chip we-chip-ok">${escHtml(n)}</span>`).join('')
        : '<span class="we-chip we-chip-secret">无人获知</span>';
      return `<div class="we-item">
        <div class="we-item-top">
          <div class="we-item-meta">${floorChip}${secretChip}${simChip}${falseChip}${placeChip}</div>
          <div class="we-item-meta">${kwHtml}</div>
        </div>
        <div class="we-item-body">${escHtml(f.content)}</div>
        <div class="we-item-meta"><span class="we-kv-k">谁知道：</span>${knowHtml}</div>
      </div>`;
    }).join('');
    const extra = list.length > 60 ? `<div class="we-empty">已显示最近 60 条（共匹配 ${list.length} 条）。</div>` : '';
    $browserList.html(html + extra);
  };

  refs = {
    $report, $graph,
    // 惰性包装：paintStatus / paintSim / paintArcs / paintProvider / paintBridge 是下面的 const
    paintStatus: () => paintStatus(),
    paintProvider: () => paintProvider(),
    paintBridge: () => paintBridge(),
    paintSim: () => paintSim(),
    paintArcs: () => paintArcs(),
    paintMacro: () => paintMacro(),
    paintBrowser: () => paintBrowser(),
    refreshBooks: () => { fillBooks(); try { refreshFillEstimate(); } catch { /* ignore */ } try { paintWbDict(true); } catch { /* ignore */ } },
    refresh: () => { fillSpeakers(activeState()); paintGraphReport(); paintProvider(); paintBridge(); paintStatus(); paintSim(); paintArcs(); paintMacro(); paintBrowser(); try { syncDeepOptsUi(); } catch { /* ignore */ } },
  };

  function buildSampleMemoFromState(state) {
    const facts = Array.isArray(state?.facts) ? state.facts : [];
    if (!facts.length) return '';
    const picked = [];
    const seen = new Set();
    const pushFact = f => {
      let txt = String(f?.content || '').replace(/\s+/g, ' ').trim();
      if (!txt || seen.has(txt)) return;
      seen.add(txt);
      if (!/[。！？]$/.test(txt)) txt += '。';
      picked.push(txt);
    };
    const privateOrSim = [];
    const publicOrFg = [];
    for (let i = facts.length - 1; i >= 0; i--) {
      const f = facts[i];
      if (!f?.content) continue;
      if (f.isSecret || f.origin === 'sim') {
        if (privateOrSim.length < 3) privateOrSim.push(f);
      } else if (publicOrFg.length < 2) {
        publicOrFg.push(f);
      }
      if (privateOrSim.length >= 3 && publicOrFg.length >= 2) break;
    }
    for (const f of [...publicOrFg, ...privateOrSim]) pushFact(f);
    return picked.join('');
  }

  function fillSpeakers(state) {
    $speaker.empty();
    if (!state || !Array.isArray(state.actors) || !state.actors.length) {
      $speaker.append(new Option('（图谱为空）', ''));
      return;
    }
    for (const a of state.actors) {
      const extra = (a.abilities || []).length ? `（${a.abilities.join('、')}）` : '';
      $speaker.append(new Option(`${a.name}${extra}`, a.id));
    }
    const wanted = s.speaker && state.actors.some(a => a.id === s.speaker) ? s.speaker : state.actors[0].id;
    $speaker.val(wanted);
    s.speaker = wanted;

    // 真实聊天里不再用「阿岚与白芷」误导用户：若框内还是空或默认测试句，自动换成当前图谱抽样事实
    const curMemo = String($memo.val() || '').trim();
    if (Array.isArray(state.facts) && state.facts.length && (!curMemo || curMemo === DEFAULT_MEMO)) {
      const sample = buildSampleMemoFromState(state);
      if (sample) {
        $memo.val(sample);
        s.memo = sample;
      }
    }
  }

  fillSpeakers(activeState());
  paintReport();
  paintGraphReport();
  paintBrowser();

  $root.find('#we-browser-tabs').on('click', '.we-subtab', e => {
    const sub = e.currentTarget?.dataset?.sub;
    if (!sub) return;
    browserSub = sub;
    $root.find('#we-browser-tabs .we-subtab').each((_, el) => {
      jQuery(el).toggleClass('we-active', el.dataset.sub === sub);
    });
    paintBrowser();
  });
  $root.find('#we-browser-search').on('input', () => paintBrowser());
  $browserList.on('click', '.we-jump-btn', e => {
    const aid = e.currentTarget?.dataset?.actorId;
    if (aid) jumpToActorPerspective(aid);
  });
  $browserList.on('click', '.we-avatar-btn', e => {
    const aid = e.currentTarget?.dataset?.actorId;
    if (aid) openAvatarEditor(aid);
  });
  $browserList.on('click', '.we-id-btn', e => {
    const aid = e.currentTarget?.dataset?.actorId;
    if (aid) openIdentityEditor(aid);
  });
  $root.find('#we-id-close').on('click', () => {
    editingIdentityActorId = null;
    $root.find('#we-identity-box').hide();
  });
  $root.find('#we-id-dyn-save').on('click', () => {
    const st = activeState();
    const actor = st?.actors?.find(a => a.id === editingIdentityActorId);
    if (!st || !actor) return;
    const raw = String($root.find('#we-id-dyn-profile').val() || '').trim();
    const cap = c.MAX_DYNAMIC_PROFILE_CHARS || 800;
    if (raw) actor.dynamicProfile = raw.slice(0, cap);
    else delete actor.dynamicProfile;
    if (loadChatState()) saveChatState(st, chatLastGraph());
    else persistSettings();
    paintBrowser();
    openIdentityEditor(editingIdentityActorId);
    if (typeof toastr !== 'undefined') toastr.success(raw ? `已保存「${actor.name}」的性格与状态演进` : `已清空「${actor.name}」的演进记录`);
  });
  $root.find('#we-id-chips').on('click', '.we-id-switch-btn', e => {
    const st = activeState();
    const nm = e.currentTarget?.dataset?.idName;
    if (!st || !editingIdentityActorId || !nm) return;
    const r = c.setPrimaryIdentity?.(st, editingIdentityActorId, nm, { setActive: true });
    if (r?.ok) {
      if (loadChatState()) saveChatState(st, chatLastGraph());
      else persistSettings();
      fillSpeakers(st); paintStatus(); paintBrowser(); openIdentityEditor(editingIdentityActorId);
    }
  });
  $root.find('#we-id-add-btn').on('click', () => {
    const st = activeState();
    const nm = String($root.find('#we-id-new-name').val() || '').trim();
    if (!st || !editingIdentityActorId || !nm) return;
    const isSecret = $root.find('#we-id-secret').prop('checked') === true;
    const knownBy = String($root.find('#we-id-known-by').val() || '').split(/[,，、\s]+/).filter(Boolean);
    const r = c.addActorIdentity?.(st, editingIdentityActorId, { name: nm, isPublic: !isSecret, knownBy, setActive: isSecret });
    if (r?.ok) {
      if (loadChatState()) saveChatState(st, chatLastGraph());
      else persistSettings();
      fillSpeakers(st); paintStatus(); paintBrowser(); openIdentityEditor(editingIdentityActorId);
      if (typeof toastr !== 'undefined') toastr.success(`已为角色挂载${isSecret ? '秘密马甲' : '公开身份'}「${nm}」`);
    }
  });
  $root.find('#we-id-merge-btn').on('click', () => {
    const st = activeState();
    const srcId = String($root.find('#we-id-merge-src').val() || '');
    if (!st || !editingIdentityActorId || !srcId) return;
    const isSecret = $root.find('#we-id-secret').prop('checked') === true;
    const knownBy = String($root.find('#we-id-known-by').val() || '').split(/[,，、\s]+/).filter(Boolean);
    const r = c.mergeActors?.(st, srcId, editingIdentityActorId, { isPublic: !isSecret, knownBy, setActive: isSecret });
    if (r?.ok) {
      if (loadChatState()) saveChatState(st, chatLastGraph());
      else persistSettings();
      fillSpeakers(st); paintStatus(); refs.paintArcs(); paintBrowser(); openIdentityEditor(editingIdentityActorId);
      if (typeof toastr !== 'undefined') toastr.success(`已无损将「${r.mergedName}」并入「${r.targetName}」（迁入 ${r.migratedFacts} 事实 / ${r.migratedGrants} 认知边）`);
    }
  });
  $browserList.on('click', '.we-del-actor-btn', e => {
    const aid = e.currentTarget?.dataset?.actorId;
    if (aid) openDeleteActorConfirm(aid);
  });
  $root.find('#we-del-actor-cancel').on('click', () => {
    pendingDeleteActorId = null;
    $root.find('#we-del-actor-box').hide();
  });
  $root.find('#we-del-actor-confirm').on('click', () => {
    const st = activeState();
    if (!st || !pendingDeleteActorId) return;
    const blockFuture = $root.find('#we-del-actor-block').prop('checked') === true;
    const removedId = pendingDeleteActorId;
    const res = c.removeActor(st, removedId, { blockFuture });
    pendingDeleteActorId = null;
    $root.find('#we-del-actor-box').hide();
    if (!res.ok) return;

    if (s.speaker === removedId) s.speaker = '';
    if (editingAvatarActorId === removedId) {
      editingAvatarActorId = null;
      $root.find('#we-avatar-editor').hide();
    }
    if (loadChatState()) saveChatState(st, chatLastGraph());
    else persistSettings();
    persistSettings();

    fillSpeakers(st);
    paintStatus();
    refs.paintArcs();
    paintBrowser();
    if (typeof toastr !== 'undefined') {
      toastr.info(`已移除角色「${res.actorName}」${res.blocked ? '并已拉黑' : ''}（${res.factsKept} 条公共事实已完整保留）`);
    }
  });
  $root.find('#we-ignored-actors').on('click', '.we-unignore-btn', e => {
    const nm = e.currentTarget?.dataset?.unignore;
    const st = activeState();
    if (!st || !nm) return;
    if (c.unignoreActor(st, nm)) {
      if (loadChatState()) saveChatState(st, chatLastGraph());
      else persistSettings();
      paintIgnoredActors();
      if (typeof toastr !== 'undefined') toastr.info(`已解除对「${nm}」的建档屏蔽`);
    }
  });

  // ── 旧存档增量回填 ──
  const computeBackfillPlan = () => {
    const ctx2 = ctxInfo();
    const chat = Array.isArray(ctx2?.chat) ? ctx2.chat : [];
    const st = activeState();
    const mode = String($root.find('#we-bf-mode').val() || 'smart');
    const recentFloors = parseInt($root.find('#we-bf-recent').val(), 10) || c.BACKFILL_RECENT_DEFAULT;
    const maxBatches = parseInt($root.find('#we-bf-max-batches').val(), 10) || c.BACKFILL_DEFAULT_MAX_BATCHES;
    const preferBaiBaiDigest = $root.find('#we-bf-use-baibai').prop('checked') !== false;
    let baibaiHistory = null;
    if (preferBaiBaiDigest) {
      try {
        baibaiHistory = globalThis.STBaiBaiBook?.getInjectedHistory?.() || globalThis.STBaiBaiBook?.getHistory?.() || null;
      } catch {
        baibaiHistory = null;
      }
    }
    const tags = String(s.tagPatterns || '').split(/[,\n]/).map(x => x.trim()).filter(Boolean);
    return {
      chat,
      st,
      plan: c.planBackfill(chat, st, { mode, recentFloors, maxBatches, tagPatterns: tags, preferBaiBaiDigest, baibaiHistory }),
    };
  };

  const renderBackfillPlanSummary = () => {
    const { plan } = computeBackfillPlan();
    const isRecent = plan.mode === 'recent';
    $root.find('#we-bf-recent-wrap').toggle(isRecent);
    $root.find('#we-bf-warn').toggle(Boolean(plan.warnFullTooLarge));

    const summaryHint = plan.baibaiDigestBatches > 0
      ? `含 ${plan.baibaiDigestBatches} 批柏宝书摘录（${plan.baibaiDigestNodes} 节点）`
      : (plan.mode === 'smart'
        ? (plan.hasSummaryBlocks
          ? (plan.summaryBatchCount ? `含 1 批记忆总结（${plan.summaryBlockCount} 段）` : '记忆总结块已回填')
          : '未检测到记忆总结块，将自动扫最近 60 楼')
        : (plan.mode === 'recent' ? `从 #${plan.rangeStartFloor} 楼起` : `全量 0~#${Math.max(0, plan.totalChatFloors - 1)} 楼`));

    const lines = [
      `聊天共 ${plan.totalChatFloors} 楼 ｜ ${summaryHint} ｜ 已建图跳过 ${plan.skippedBuiltFloors} 楼`,
      plan.totalBatches > 0
        ? `待回填 ${plan.pendingFloors} 楼 → 共 ${plan.totalBatches} 批，本次计划跑 ${plan.plannedBatches} 批（约消耗 ${plan.plannedBatches} 次副 API）`
        : '✅ 当前范围内已无待回填的新楼层。',
    ];
    $root.find('#we-bf-out').html(lines.map(l => `<div class="we-kv-row"><span class="we-kv-v" style="text-align:left">${escHtml(l)}</span></div>`).join(''));
    return plan;
  };

  $root.find('#we-bf-mode, #we-bf-recent, #we-bf-max-batches, #we-bf-use-baibai').on('change', () => {
    try { renderBackfillPlanSummary(); } catch { /* ignore */ }
  });
  $root.find('#we-bf-plan').on('click', () => {
    renderBackfillPlanSummary();
  });
  $root.find('#we-bf-stop').on('click', () => {
    backfillStopFlag = true;
    $root.find('#we-bf-stop').text('正在停止…').prop('disabled', true);
  });
  $root.find('#we-bf-reset').on('click', () => {
    const st = loadChatState();
    if (!st) {
      $root.find('#we-bf-out').text('当前聊天暂无图谱状态。');
      return;
    }
    delete st.backfillMeta;
    saveChatState(st, chatLastGraph());
    $root.find('#we-bf-prog').hide().empty();
    renderBackfillPlanSummary();
    if (typeof toastr !== 'undefined') toastr.info('已重置本聊天回填断点记录');
  });
  $root.find('#we-bf-run').on('click', async () => {
    const ctx2 = ctxInfo();
    if (!ctx2?.chatMetadata || !Array.isArray(ctx2?.chat)) {
      $root.find('#we-bf-out').text('没有打开的聊天，无法执行旧存档回填。');
      return;
    }
    if (backfillRunning || !ctx2.chat.length) return;
    let current=bindAdvance();
    const valid=()=>!backfillStopFlag && current();
    const prov = buildProvider(c,false,false,null,valid);
    if (!prov.isConfigured()) {
      $root.find('#we-bf-out').text('副 API 未配置：请先前往「副 API」页配置接口后再运行（绝不改用主线）。');
      return;
    }
    const { chat, plan } = computeBackfillPlan();
    if (!plan.batches.length) {
      renderBackfillPlanSummary();
      return;
    }

    const st = cloneGraph(loadChatState()) || c.emptyState();
    const maxBatches = parseInt($root.find('#we-bf-max-batches').val(), 10) || c.BACKFILL_DEFAULT_MAX_BATCHES;
    const $runBtn = $root.find('#we-bf-run');
    const $stopBtn = $root.find('#we-bf-stop');
    const $prog = $root.find('#we-bf-prog');
    const $out = $root.find('#we-bf-out');

    backfillStopFlag = false;
    backfillRunning = true;
    $runBtn.prop('disabled', true).text('回填中…');
    $stopBtn.show().prop('disabled', false).text('停止');
    $prog.show().html(renderQuotaBarHtml(0, plan.plannedBatches, '回填进度'));

    try {
      const res = await c.runBackfill({
        provider: prov,
        chat,
        state: st,
        plan,
        maxBatches,
        shouldStop: () => !valid(),
        onBatch: async ({ index, total, state: curSt }) => {
          if (!valid()) return;
          saveChatState(cloneGraph(curSt), chatLastGraph());
          current=bindAdvance();
          $prog.html(renderQuotaBarHtml(index + 1, total, '回填进度'));
          $out.text(`已更新第 ${index + 1}/${total} 批 · 当前图谱：角色 ${curSt.actors.length} / 事实 ${curSt.facts.length}`);
        },
      });

      if (!valid()) { $out.text("回填已停止。未提交过期结果，已完成批次随酒馆下次正常保存。"); return; }
      fillSpeakers(loadChatState());
      paintStatus();
      paintProvider();
      refs.paintArcs();
      paintBrowser();

      const summary = [
        res.stopped ? `⏹️ 已停止（已完成 ${res.executedBatches} 批）` : `✅ 本轮回填结束，随酒馆下次正常保存（共调用副 API ${res.callsUsed} 次）`,
        `新增：事实 +${res.factsAdded} ｜ 角色 +${res.actorsAdded} ｜ 地点 +${res.placesAdded} ｜ 关系 +${res.flagsAdded}`,
        res.remainingBatches > 0 ? `剩余待补 ${res.remainingBatches} 批（可再次点「开始 / 继续回填」断点续跑）` : '本轮计划已执行，请检查失败数',
        res.failures.length ? `失败 ${res.failures.length} 批（${res.failures[0].error}）` : '',
      ].filter(Boolean).join('\n');
      $out.text(summary);
      if (log) log.info('backfill', '旧存档回填完成', { mode: res.mode, callsUsed: res.callsUsed, factsAdded: res.factsAdded, stopped: res.stopped });
    } catch (err) {
      $out.text(`回填失败：${err?.message || err}`);
      if (log) log.error('backfill', '旧存档回填异常', { error: err?.message || String(err) });
    } finally {
      backfillRunning = false;
      $runBtn.prop('disabled', false).text('开始 / 继续回填');
      $stopBtn.hide();
    }
  });
  $root.find('#we-av-close').on('click', () => {
    editingAvatarActorId = null;
    $root.find('#we-avatar-editor').hide();
  });
  $root.find('#we-av-apply').on('click', () => {
    const st = activeState();
    const actor = st?.actors?.find(a => a.id === editingAvatarActorId);
    const url = String($root.find('#we-av-url').val() || '').trim();
    if (!actor) return;
    if (!avatarUi.isSafeAvatarUrl(url)) {
      if (typeof toastr !== 'undefined') toastr.warning('请输入有效的图片地址（https://... / data:image/... / /characters/...）');
      return;
    }
    saveActorCustomAvatar(actor, url);
    if (typeof toastr !== 'undefined') toastr.success(`已更新「${actor.name}」的头像`);
  });
  $root.find('#we-av-upload-btn').on('click', () => {
    $root.find('#we-av-file').trigger('click');
  });
  $root.find('#we-av-file').on('change', async e => {
    const file = e.target?.files?.[0];
    if (e.target) e.target.value = '';
    const st = activeState();
    const actor = st?.actors?.find(a => a.id === editingAvatarActorId);
    if (!file || !actor) return;
    try {
      const current=bindAdvance();
      const dataUrl = await avatarUi.compressAvatarFile(file, 192);
      if (!current()) return;
      saveActorCustomAvatar(actor, dataUrl);
      if (typeof toastr !== 'undefined') toastr.success(`已上传并压缩「${actor.name}」的头像`);
    } catch (err) {
      if (typeof toastr !== 'undefined') toastr.warning(`头像处理失败：${err?.message || err}`);
    }
  });
  $root.find('#we-av-reset').on('click', () => {
    const st = activeState();
    const actor = st?.actors?.find(a => a.id === editingAvatarActorId);
    if (!actor) return;
    saveActorCustomAvatar(actor, null);
    if (typeof toastr !== 'undefined') toastr.info(`已恢复「${actor.name}」为自动读取头像`);
  });
  $root.on('click', '.we-goto-canvas', () => {
    browserSub = 'canvas';
    $root.find('#we-browser-tabs .we-subtab').each((_, el) => {
      jQuery(el).toggleClass('we-active', el.dataset.sub === 'canvas');
    });
    uiPanel?.setTab?.('graph');
    paintBrowser();
  });
  $root.on('click', '.we-goto-sim', () => { uiPanel?.setTab?.('sim'); });
  $root.find('.we-metrics').on('click', '.we-metric', e => {
    const sub = e.currentTarget?.dataset?.jumpSub;
    if (!sub) return;
    browserSub = sub;
    $root.find('#we-browser-tabs .we-subtab').each((_, el) => {
      jQuery(el).toggleClass('we-active', el.dataset.sub === sub);
    });
    uiPanel?.setTab?.('graph');
    paintBrowser();
  });

  $root.find('#we-autograph').on('change', e => { s.autoGraph = e.target.checked; persistSettings(); updateChrome(); });
  $root.find('#we-strip-extra').on('change', e => { s.stripDeltaToExtra = e.target.checked; persistSettings(); });
  $root.find('#we-enabled').on('change', e => { s.interceptorEnabled = e.target.checked; persistSettings(); updateChrome(); });
  $root.find('#we-apply').on('change', e => {
    s.apply = e.target.checked;
    syncWarn();
    persistSettings();
    updateChrome();
    if (s.apply && typeof toastr !== 'undefined') toastr.warning('「实际改写」已开启：下一次生成会真的删除不该看到的内容。');
  });
  $root.find('#we-onlysystem').on('change', e => { s.onlySystem = e.target.checked; persistSettings(); });
  $root.find('#we-tagged-only').on('change', e => { s.maskTaggedOnly = e.target.checked; persistSettings(); });
  $root.find('#we-include-user').on('change', e => { s.includeUserInPresent = e.target.checked; persistSettings(); });
  $root.find('#we-floors').prop('checked', s.maskAbsentFloors);
  $root.find('#we-floors').on('change', e => { s.maskAbsentFloors = e.target.checked; persistSettings(); });
  $root.find('#we-perspective').on('change', e => {
    s.perspectiveMode = e.target.value === 'strict' ? 'strict' : 'auto';
    persistSettings();
  });
  $root.find('#we-ooc-mode').on('change', e => {
    s.oocMode = ['once', 'on'].includes(e.target.value) ? e.target.value : 'off';
    persistSettings();
    syncOocUi();
    paintStatus();
  });
  $root.find('#we-ooc-quick').on('click', () => {
    const order = ['off', 'once', 'on'];
    const cur = order.includes(s.oocMode) ? s.oocMode : 'off';
    s.oocMode = order[(order.indexOf(cur) + 1) % order.length];
    persistSettings();
    syncOocUi();
    paintStatus();
  });
  $root.find('#we-tags').on('input', e => { s.tagPatterns = String(e.target.value || ''); persistSettings(); });
  $root.find('#we-custom-story-tags').on('input', e => { s.customStoryTags = String(e.target.value || ''); persistSettings(); });
  $root.find('#we-custom-exclude-tags').on('input', e => { s.customExcludeTags = String(e.target.value || ''); persistSettings(); });
  $root.find('#we-use-promptonly-regex').on('change', e => { s.usePromptOnlyRegex = e.target.checked; persistSettings(); });
  $root.find('#we-manual').on('input', e => { s.manualSpeaker = String(e.target.value || ''); persistSettings(); });

  $root.find('#we-load').on('click', async () => {
    const $statsOut = $root.find('#we-graph-out');
    try {
      $statsOut.text('载入中…');
      const valid=bindAdvance({watchState:false});
      const sample=await loadFixture();
      if (!valid()) return;
      previewFixture=sample;
      fillSpeakers(sample);
      paintStatus();
      refs.paintArcs();
      paintBrowser();
      $statsOut.text(`已载入测试场景（仅隔离预览，切档退出）：${sample.actors.length} 角色 / ${sample.facts.length} 事实 / ${sample.grants.length} 认知边`);
    } catch (e) { $statsOut.text(`载入失败：${e.message}`); }
  });

  $root.find('#we-clear').on('click', () => {
    previewFixture=null;
    s.state = null; s.speaker = ''; s.lastReport = null; s.lastGraph = null;
    simulationEpoch++;
    const cleared=chatStore();
    if(cleared){cleared.summary='';delete cleared.lastCycle;delete cleared.lastSimReport;delete cleared.simLastTurn;delete cleared.simLastScene;}
    s.simLastResult=null;s.simLastSkip=null;
    saveChatState(null, null);
    persistSettings();
    fillSpeakers(null); paintReport(); paintGraphReport(); paintStatus(); refs.paintArcs(); paintBrowser();
    $root.find('#we-graph-out').text('图谱已清空。');
  });

  $root.find('#we-sync-floors').on('click', () => {
    const $statsOut = $root.find('#we-graph-out');
    const st = loadChatState();
    if (!st) { $statsOut.text('当前聊天还没有图谱。'); return; }
    const ctx2 = ctxInfo();
    const chatLen = Array.isArray(ctx2?.chat) ? ctx2.chat.length : 0;
    const removed = c.rollbackFloor(st, chatLen, { exact: false });
    c.buildCanonical(st);
    saveChatState(st, chatLastGraph());
    fillSpeakers(st); paintGraphReport(); paintStatus(); paintBrowser();
    $statsOut.text(`已按当前楼层（< ${chatLen}）清理：事实 -${removed.factsRemoved}｜认知边 -${removed.grantsRemoved}｜幽灵角色 -${removed.actorsRemoved}｜幽灵地点 -${removed.placesRemoved}｜关系 -${removed.flagsRemoved}`);
  });

  // ── 日志 ──
  const log = c.logger || null;
  const paintLog = () => {
    const raw = (s.logs || []).filter(e => logFilter === 'all' || e.level === logFilter);
    const list = raw.slice(-60).reverse();
    const $logEl = $root.find('#we-log');
    if (!list.length) {
      $logEl.html('<div class="we-empty">（暂无对应级别日志）</div>');
      return;
    }
    $logEl.html(list.map(e => {
      const cls = e.level === 'error' ? 'we-chip-secret' : (e.level === 'warn' ? 'we-chip-warn' : 'we-chip-ok');
      const timeShort = String(e.t || '').slice(11) || String(e.t || '');
      return `<div class="we-log-row"><span class="we-log-time">${escHtml(timeShort)}</span><span class="we-chip ${cls}">${escHtml(String(e.level || '').toUpperCase())}</span><span class="we-log-tag">${escHtml(e.tag)}</span><span class="we-log-msg">${escHtml(e.message)}</span></div>`;
    }).join(''));
  };
  $root.find('#we-log-filters').on('click', '.we-subtab', e => {
    const lvl = e.currentTarget?.dataset?.lvl;
    if (!lvl) return;
    logFilter = lvl;
    $root.find('#we-log-filters .we-subtab').each((_, el) => {
      jQuery(el).toggleClass('we-active', el.dataset.lvl === lvl);
    });
    paintLog();
  });
  if (log) {
    let pending = null;
    log.setSink(entry => {
      s.logs.push(entry);
      if (s.logs.length > 200) s.logs.splice(0, s.logs.length - 200);
      if (pending) return;
      pending = setTimeout(() => { pending = null; paintLog(); }, 300);
    });
  }
  paintLog();

  // ── 状态 ──
  const paintStatus = () => {
    const ctx2 = ctxInfo();
    const cur = activeState();
    try {
      $root.find('#we-m-actors').text(cur?.actors?.length ?? 0);
      $root.find('#we-m-places').text(cur?.places?.length ?? 0);
      $root.find('#we-m-facts').text(cur?.facts?.length ?? 0);
      $root.find('#we-m-grants').text(cur?.grants?.length ?? 0);
      const secCount = (cur?.facts || []).filter(f => f?.isSecret).length;
      $root.find('#we-m-facts-sub').text(secCount > 0 ? `事实（秘密 ${secCount}）` : '事实事件');
    } catch { /* ignore */ }
    try { updateChrome(); } catch { /* ignore */ }
    const mainModel = ctx2?.chatCompletionSettings?.custom_model
      || ctx2?.chatCompletionSettings?.openai_model
      || ctx2?.onlineStatus || '（未知）';
    const prov = s.provider || {};
    const provReady = buildProvider(c).isConfigured();
    const provDesc = prov.mode === 'profile'
      ? (prov.profileName || '未选配置档')
      : (prov.model ? `${prov.model}${prov.url ? ' @ ' + prov.url.replace(/^https?:\/\//, '') : ''}` : '未配置');
    const st = activeState();
    const bridge = currentBridgeContext(c);
    const bridgeDesc = bridge.policy.coopActive
      ? '协作中（主线防全知由哈罗接管 · 本插件兼读并跑后台推进）'
      : (bridge.env.installed ? '已检测到哈罗（当前独立运行）' : '未检测到原版哈罗（独立运行）');

    // 顶部态势横幅
    const dotKind = !s.interceptorEnabled
      ? 'off'
      : (bridge.policy.coopActive
        ? 'ok'
        : (s.apply ? (s.simEnabled && !provReady ? 'warn' : 'ok') : 'warn'));
    const heroTitle = !s.interceptorEnabled
      ? '边界拦截已暂停'
      : (bridge.policy.coopActive
        ? '双开协作运行中 · 零额外主线消耗'
        : (s.apply ? '防全知与世界推演全链路守卫中' : '当前仅只读诊断（未实际改写提示词）'));
    const heroSub = `主线：${mainModel} ｜ 副 API：${provReady ? provDesc : '未配置'} ｜ 视角：${s.perspectiveMode === 'strict' ? '严格在场' : '自动识别'}`;
    $root.find('#we-hero-dot').attr('data-kind', dotKind);
    $root.find('#we-hero-title').text(heroTitle);
    $root.find('#we-hero-sub').text(heroSub);

    // 世界脉搏快览卡
    const today = todayKey();
    const used = (s.simDailyDate === today ? s.simDailyCount : 0);
    const ripples = Array.isArray(cur?.publicRipples) ? cur.publicRipples.slice(-2).reverse() : [];
    const activeArcs = cur ? c.ensureArcs(cur).filter(a => a.status === 'active').slice(0, 3) : [];
    const lastSim = s.simLastResult;

    const formatRippleText = x => {
      if (typeof x === 'string') return x;
      if (x && typeof x === 'object') {
        const prefix = Number.isFinite(x.floor) ? `#${x.floor} ` : '';
        return `${prefix}${x.text || ''}`;
      }
      return '';
    };
    const rippleHtml = ripples.length
      ? `<div class="we-ripple-strip">${ripples.map(r => `<div class="we-ripple-item"><span class="we-chip we-chip-accent">风声</span><span>${escHtml(formatRippleText(r))}</span></div>`).join('')}</div>`
      : '<div class="we-note">暂无公开外界风声（启用副 API 后台推演后将自动浮现）</div>';

    const arcsMiniHtml = activeArcs.length
      ? `<div class="we-pulse-arcs">${activeArcs.map(a => {
          const pct = Math.max(8, Math.min(100, Math.round(((a.stage || 1) / (a.maxStage || 4)) * 100)));
          return `<div class="we-pulse-arc">
            <div class="we-pulse-arc-top"><span>${escHtml(a.title)}</span><b>阶段 ${a.stage || 1}/${a.maxStage || 4}</b></div>
            <div class="we-progress"><div class="we-progress-fill" style="width:${pct}%"></div></div>
          </div>`;
        }).join('')}</div>`
      : '';

    const simOneLine = lastSim
      ? (lastSim.ok
        ? `<div class="we-kv-row"><span class="we-kv-k">最近推演</span><span class="we-kv-v">${escHtml(lastSim.summary || `产出 ${lastSim.events} 条后台事件`)}</span></div>`
        : `<div class="we-warn">最近推演异常：${escHtml(lastSim.error || '未知')}</div>`)
      : '';

    $root.find('#we-overview-pulse').html([
      renderQuotaBarHtml(used, s.simDailyLimit),
      rippleHtml,
      arcsMiniHtml,
      simOneLine,
    ].filter(Boolean).join(''));

    const rows = [
      ['主线模型（正文）', mainModel],
      ['运行方式', SCRIPT_MODE ? '酒馆助手脚本版（聊天补全 API；近楼不在场改写不可用）' : '酒馆扩展版（完整功能）'],
      ['副 API（插件）', `${provDesc}（调用 ${s.providerStats?.calls || 0}｜成功 ${s.providerStats?.ok || 0}｜失败 ${s.providerStats?.fail || 0}）`],
      ['建图与隔离', bridge.policy.yieldDeltaRule ? '哈罗协作：兼读 <ta_graph_delta> · 零额外调用' : (s.autoGraph ? (s.stripDeltaToExtra ? '自动建图开 · 保留原文' : '自动建图开 · 零额外调用') : '自动建图关')],
      ['生态桥接', bridgeDesc],
      ['图谱来源', loadChatState() ? `当前聊天（角色 ${st?.actors?.length || 0} / 地点 ${st?.places?.length || 0} / 事实 ${st?.facts?.length || 0}）` : (st ? '测试场景' : '空')],
      ['世界推进', `${s.simEnabled ? '开启' : '关闭'} · 今日 ${used}/${s.simDailyLimit} · 动态注入 ${s.worldFeedInject ? '开' : '关'}`],
    ];
    $root.find('#we-status').html(rows.map(([k, v]) =>
      `<div class="we-kv-row"><span class="we-kv-k">${escHtml(k)}</span><span class="we-kv-v">${escHtml(v)}</span></div>`,
    ).join(''));
  };

  // ── 副 API ──
  c.initSlots(s);
  let editing=s.activeSlot, requestSerial=0;
  const slot=()=>s.apiSlots[editing];
  const saveSlot=(config)=>{
    const current=slot();
    if(config.url!==current.config.url||config.apiKey!==current.config.apiKey)delete current.models;
    current.config={...config};
    if(s.activeSlot===editing)s.provider={...config};
    persistSettings();
  };
  const paintProvider = () => {
    const prov=slot().config;
    $root.find('#we-slot').val(String(editing));
    $root.find('#we-slot-name').val(slot().name);
    $root.find('#we-slot-info').text('生效中 '+(s.activeSlot+1)+' · '+s.apiSlots[s.activeSlot].name+' ｜ 正在编辑 '+(editing+1)+' · 请求 '+(slot().usage?.calls||0)+' 次，失败 '+(slot().usage?.fail||0)+' 次。输入 '+(slot().usage?.input||0)+' / 输出 '+(slot().usage?.output||0)+' / 合计 '+(slot().usage?.total||0)+' Token '+(slot().usage?.estimated?'（含估算）':'')+'。三档共享预算，不自动切换。');
    $root.find('#we-prov-mode').val(prov.mode === 'profile' ? 'profile' : 'endpoint');
    $root.find('#we-prov-url').val(prov.url || '');
    $root.find('#we-prov-key').val(prov.apiKey || '');
    $root.find('#we-prov-model').val(prov.model || '');
    $root.find('#we-prov-stream').prop('checked', prov.stream !== false);
    $root.find('#we-prov-max-tokens').val(Number(prov.maxTokens) || 4096);
    $root.find('#we-api-limit').val(s.simDailyLimit);
    const isProfile = (prov.mode === 'profile');
    $root.find('#we-prov-endpoint').toggle(!isProfile);
    $root.find('#we-prov-profile').toggle(isProfile);
    const ctx2 = ctxInfo();
    const list = (() => {
      try { return ctx2?.ConnectionManagerRequestService?.getSupportedProfiles?.() || []; } catch { return []; }
    })();
    const $sel = $root.find('#we-prov-profile-id').empty();
    if (!list.length) $sel.append(new Option('（酒馆里没有可用配置档）', ''));
    for (const pr of list) $sel.append(new Option(pr.name || pr.id, pr.id));
    if (prov.profileId) $sel.val(prov.profileId);

    const ready = buildProvider(c,false,false,editing).isConfigured();
    $root.find('.we-api-hint').toggle(!ready);

    // 渲染已缓存的可用模型下拉列表
    const $mSel = $root.find('#we-prov-model-select').empty();
    const normUrl = String(prov.url || '').trim().replace(/\/+$/, '');
    const cachedModels = (slot().models?.url === normUrl && Array.isArray(slot().models.list))
      ? slot().models.list
      : [];
    if (!cachedModels.length) {
      $mSel.append(new Option('（填完地址与密钥后将自动读取，也可点右侧按钮）', ''));
    } else {
      $mSel.append(new Option(`— 共 ${cachedModels.length} 个可用模型，点击选择 —`, ''));
      for (const m of cachedModels) $mSel.append(new Option(m, m));
      if (prov.model && cachedModels.includes(prov.model)) $mSel.val(prov.model);
    }

    const { env } = currentBridgeContext(c);
    const $impHaro = $root.find('#we-prov-import-haro');
    if (env.summaryApi) {
      $impHaro.show().text(`导入哈罗总结接口（${env.summaryApi.label}）`);
    } else {
      $impHaro.hide();
    }

    const today = todayKey();
    const used = (s.simDailyDate === today ? s.simDailyCount : 0);
    const statusDesc = ready
      ? (isProfile ? `已就绪 · 配置档「${prov.profileName || prov.profileId}」` : `已就绪 · ${prov.model} @ ${String(prov.url || '').replace(/^https?:\/\//, '')}`)
      : '未配置完整（端点模式填地址+模型，配置档模式请选档）';
    $root.find('#we-api-summary').html([
      ['连接状态', statusDesc],
      ['今日消耗', `${used} / ${s.simDailyLimit} 次`],
      ['累计调用', `共 ${s.providerStats?.calls || 0} 次（成功 ${s.providerStats?.ok || 0}｜失败 ${s.providerStats?.fail || 0}）`],
    ].map(([k, v]) =>
      `<div class="we-kv-row"><span class="we-kv-k">${escHtml(k)}</span><span class="we-kv-v">${escHtml(v)}</span></div>`,
    ).join('') + renderQuotaBarHtml(used, s.simDailyLimit));

    paintStatus();
  };

  $root.on('click', '.we-goto-api', () => { uiPanel?.setTab?.('api'); });
  $root.find('#we-api-limit').on('change', e => {
    const v = parseInt(e.target.value, 10);
    s.simDailyLimit = Number.isFinite(v) && v > 0 ? v : 40;
    e.target.value = s.simDailyLimit;
    $root.find('#we-sim-limit').val(s.simDailyLimit);
    persistSettings();
    paintProvider();
    paintSim();
  });
  $root.find('#we-prov-import-haro').on('click', () => {
    const { env } = currentBridgeContext(c);
    if (!env.summaryApi) return;
    if (env.summaryApi.mode === 'profile') {
      saveSlot({mode:'profile',profileId:env.summaryApi.profileId});
    } else {
      saveSlot({mode:'endpoint',url:env.summaryApi.url,model:env.summaryApi.model||''});
    }
    persistSettings();
    paintProvider();
    $root.find('#we-prov-out').text(
      env.summaryApi.mode === 'profile'
        ? `✅ 已导入哈罗连接配置档：${env.summaryApi.profileId}`
        : `✅ 已导入哈罗端点地址与模型（出于隐私与安全，若需要密钥请手动填入并点保存）`,
    );
    if (typeof toastr !== 'undefined') toastr.success('已从哈罗记忆库导入接口设置');
  });

  const readProviderForm = () => {
    const rawMax = parseInt($root.find('#we-prov-max-tokens').val(), 10);
    const maxTokens = Number.isFinite(rawMax) ? Math.max(1024, Math.min(32768, rawMax)) : 4096;
    return {
      mode: String($root.find('#we-prov-mode').val() || 'endpoint'),
      url: String($root.find('#we-prov-url').val() || '').trim(),
      apiKey: String($root.find('#we-prov-key').val() || ''),
      model: String($root.find('#we-prov-model').val() || '').trim(),
      stream: $root.find('#we-prov-stream').prop('checked') !== false,
      profileId: String($root.find('#we-prov-profile-id').val() || ''),
      profileName: String($root.find('#we-prov-profile-id option:selected').text() || ''),
      maxTokens,
      timeoutMs: 60000,
      retry: 1,
    };
  };

  const makeProvider = () => buildProvider(core,false,false,editing);
  const storeForm=()=>{
    requestSerial++;
    slot().name=String($root.find('#we-slot-name').val()||'').trim().slice(0,24)||('配置 '+(editing+1));
    saveSlot({...slot().config,...readProviderForm()});
  };
  $root.find('#we-slot').on('change',e=>{
    editing=Number(e.target.value);requestSerial++;paintProvider();
    $root.find('#we-prov-fetch-models').prop('disabled',false).text('读取模型');
    $root.find('#we-prov-out').text('');
  });
  $root.find('#we-slot-name').on('change',storeForm);
  $root.find('#we-slot-use').on('click',()=>{
    storeForm();
    if(!makeProvider().isConfigured()){$root.find('#we-prov-out').text('请先补齐当前配置');return}
    s.activeSlot=editing;s.provider={...slot().config};persistSettings();paintProvider();paintStatus();
  });
  $root.find('#we-slot-clear').on('click',()=>{
    if(!globalThis.confirm?.('清空 '+slot().name+' 的连接参数？已消耗额度不会重置。'))return;
    requestSerial++;saveSlot({});delete slot().models;paintProvider();
  });

  const fetchProviderModels = async ({ silent = false } = {}) => {
    storeForm();
    persistSettings();
    const serial=requestSerial;
    const normUrl = String(slot().config.url || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\/.+/i.test(normUrl)) {
      if (!silent) $root.find('#we-prov-out').text('请先填写以 http:// 或 https:// 开头的有效地址。');
      return;
    }
    const $btn = $root.find('#we-prov-fetch-models');
    $btn.prop('disabled', true).text('读取中…');
    if (!silent) $root.find('#we-prov-out').text('正在读取模型列表…');
    try {
      const prov = makeProvider();
      const res = await prov.listModels();
      if(serial!==requestSerial)return;
      slot().models = { url: normUrl, list: res.models.slice(0, 300), at: stamp() };
      if (!String(slot().config.model || '').trim() && res.models.length) {
        saveSlot({...slot().config,model:res.models[0]});
        $root.find('#we-prov-model').val(res.models[0]);
      }
      persistSettings();
      paintProvider();
      $root.find('#we-prov-out').text(`✅ 已读取 ${res.models.length} 个模型（${res.elapsedMs}ms），可在上方「可用模型」下拉切换或手填。`);
    } catch (e) {
      if(serial!==requestSerial)return;
      $root.find('#we-prov-out').text(`${silent ? '自动读取模型未成功（可点「读取模型」重试或手动输入）：' : '❌ 读取模型失败：'}${e?.message || e}`);
    } finally {
      $btn.prop('disabled', false).text('读取模型');
    }
    paintLog();
  };

  $root.find('#we-prov-fetch-models').on('click', () => fetchProviderModels({ silent: false }));
  $root.find('#we-prov-model-select').on('change', e => {
    const picked = String(e.target.value || '').trim();
    if (!picked) return;
    $root.find('#we-prov-model').val(picked);
    storeForm();
    persistSettings();
    paintProvider();
  });
  $root.find('#we-prov-url, #we-prov-key').on('change', () => {
    storeForm();
    persistSettings();
    if (slot().config.mode !== 'profile' && /^https?:\/\/.+/i.test(slot().config.url || '') && !String(slot().config.model || '').trim()) {
      fetchProviderModels({ silent: true });
    }
  });
  $root.find('#we-prov-model').on('change', () => {
    storeForm();
    persistSettings();
    paintProvider();
  });

  $root.find('#we-prov-mode, #we-prov-stream, #we-prov-max-tokens').on('change', () => {
    storeForm();
    persistSettings();
    paintProvider();
  });
  $root.find('#we-prov-save').on('click', () => {
    storeForm();
    persistSettings();
    paintProvider();
    if (typeof toastr !== 'undefined') toastr.success('副 API 配置已保存');
  });
  $root.find('#we-prov-test').on('click', async () => {
    storeForm();
    persistSettings();
    const serial=requestSerial;
    $root.find('#we-prov-out').text('测试中…');
    try {
      const prov = makeProvider();
      if (!prov.isConfigured()) throw new Error('还没配置完整（端点模式需要地址+模型，配置档模式需要选档）');
      const r = await prov.complete({ prompt: '只回复两个字：可用', maxTokens: 1024, purpose: 'selftest' });
      if(serial!==requestSerial)return;
      $root.find('#we-prov-out').text(`✅ 可用\n模型：${r.model || '(未知)'}\n耗时：${r.elapsedMs}ms\n回复：${String(r.text).slice(0, 80)}`);
    } catch (e) {
      $root.find('#we-prov-out').text('❌ 失败：' + (e?.message || e));
      if (log) log.error('provider', '测试连接失败', { error: String(e?.message || e) });
    }
    persistSettings();
    paintProvider();
    paintLog();
  });
  paintProvider();

  // ── 世界书导入 ──
  const $book = $root.find('#we-book');
  const $bookOut = $root.find('#we-book-out');
  $root.find('#we-lore').prop('checked', s.loreAsFacts);
  $root.find('#we-other').prop('checked', s.includeOtherKinds);
  $root.find('#we-tables').prop('checked', s.parseTables);
  $root.find('#we-schema').val(s.schemaOverride || '');

  function fillBooks() {
    const ctx2 = ctxInfo();
    let names = [];
    try { names = ctx2?.getWorldInfoNames?.() || []; } catch { names = []; }
    const embedded = ctx2?.characters?.[ctx2?.characterId]?.data?.character_book;
    $book.empty();
    if (embedded?.entries) $book.append(new Option('（角色卡内嵌世界书）', '__embedded__'));
    for (const n of names) $book.append(new Option(n, n));
    if (!names.length && !embedded) { $book.append(new Option('（没有可用的世界书）', '')); return; }
    const wanted = s.importBook && [...$book.find('option')].some(o => o.value === s.importBook)
      ? s.importBook : $book.find('option').first().val();
    $book.val(wanted);
    s.importBook = String(wanted || '');
  }

  async function loadBookData(value) {
    const ctx2 = ctxInfo();
    if (!value) throw new Error('没有选择世界书');
    if (value === '__embedded__') {
      const cb = ctx2?.characters?.[ctx2?.characterId]?.data?.character_book;
      if (!cb) throw new Error('角色卡没有内嵌世界书');
      return cb;
    }
    const data = await ctx2.loadWorldInfo(value);
    if (!data) throw new Error(`读不到世界书「${value}」`);
    return data;
  }

  const currentSchema = (det) => (s.schemaOverride || det.schema);

  const $fillEst = $root.find('#we-fill-estimate');
  const $fillMaxBatches = $root.find('#we-fill-max-batches');
  const $fillBtn = $root.find('#we-fill');
  const $fillStopBtn = $root.find('#we-fill-stop');
  $fillMaxBatches.val(String([1, 3, 5].includes(s.fillMaxBatches) ? s.fillMaxBatches : 3));
  let fillRunning = false;
  let fillStopRequested = false;

  const $fillOut = $root.find('#we-fill-out');

  const refreshFillEstimate = async () => {
    try {
      const bookName = String($book.val() || '');
      if (!bookName) {
        $fillEst.text('当前没有可选世界书。');
        $fillBtn.prop('disabled', true);
        return;
      }
      const data = await loadBookData(bookName);
      const st = loadChatState() || core.emptyState();
      const dict = await getWorldbookDictionary(c, { force: true });
      const cache = s.fillCache[bookName] || {};
      const maxBatches = Number($fillMaxBatches.val()) || 3;
      const sel = core.selectFillCandidates(data, st, cache, {
        batchSize: core.FILL_BATCH_SIZE,
        maxBatches,
        worldbookDict: dict,
        dictOnly: true,
      });
      const today = todayKey();
      const used = s.simDailyDate === today ? s.simDailyCount : 0;
      const quotaLeft = core.budgetLeft(used, s.simDailyLimit);
      const willRun = Math.min(sel.cappedBatches, quotaLeft);
      if (!sel.candidates.length) {
        $fillEst.text([
          `✅ 本书人物已全部由随身字典 0 调用覆盖或过滤完毕，无需再花额度补漏！`,
          `  全书 ${sel.totalRaw} 条｜跳过：禁用 ${sel.skippedDisabled} · 空 ${sel.skippedEmpty} · 章节/设定/非人物 ${sel.skippedSystem} · 字典已收 ${sel.skippedDict} · 图谱已有 ${sel.skippedKnown} · 已缓存 ${sel.skippedCached}`,
        ].join('\n'));
        if (!fillRunning) $fillBtn.prop('disabled', true);
        return;
      }
      if (!fillRunning) $fillBtn.prop('disabled', false);
      $fillEst.text([
        `全书 ${sel.totalRaw} 条 → 已按新规则跳过 ${sel.skippedDisabled + sel.skippedEmpty + sel.skippedSystem + sel.skippedDict + sel.skippedKnown + sel.skippedCached} 条`,
        `  （禁用 ${sel.skippedDisabled}｜章节/规则/非人物 ${sel.skippedSystem}｜字典已收 ${sel.skippedDict}｜图谱已有 ${sel.skippedKnown}｜已缓存 ${sel.skippedCached}｜空 ${sel.skippedEmpty}）`,
        `真正待补：${sel.candidates.length} 条（每批 ${core.FILL_BATCH_SIZE} 条，共需 ${sel.totalBatches} 批）`,
        `本次上限：最多 ${maxBatches} 次调用（实际预计 ${willRun} 次；今日剩余额度 ${quotaLeft}/${s.simDailyLimit}）`,
      ].join('\n'));
    } catch (e) {
      $fillEst.text('统计待补条目失败：' + (e?.message || e));
    }
  };

  fillBooks();
  refreshFillEstimate();

  // ── 世界书随身字典与僵尸瘦身 ──
  const $wbDictStatus = $root.find('#we-wb-dict-status');
  const $wbDictOut = $root.find('#we-wb-dict-out');
  $root.find('#we-wb-dict-enabled').prop('checked', s.wbDictEnabled !== false);
  $root.find('#we-wb-auto-activate').prop('checked', s.wbAutoActivateMentioned !== false);

  const paintWbDict = async (force = false) => {
    try {
      const dict = await getWorldbookDictionary(c, { force: true });
      const st = activeState();
      const totalActors = st?.actors?.length ?? 0;
      const zombieEstimate = (st?.actors || []).filter(a => {
        if (!a || !(a.fromWorldbook || a.fromLlm)) return false;
        if (Number.isFinite(a.lastSeenFloor) || a.activatedFromText) return false;
        const usedInFact = (st?.facts || []).some(f => (f?.entities || []).includes(a.id));
        const usedInGrant = (st?.grants || []).some(g => g?.actorId === a.id || g?.sourceNpcId === a.id);
        const usedInArc = (st?.arcs || []).some(arc => (arc?.actors || []).includes(a.id));
        return !usedInFact && !usedInGrant && !usedInArc;
      }).length;
      const srcStr = wbDictCache.sources?.length ? wbDictCache.sources.join('、') : '未挂载世界书';
      const llmNote = (dict?.stats?.fromLlmDict || 0) > 0 ? ` · 含副API补漏 ${dict.stats.fromLlmDict} 位` : '';
      $wbDictStatus.text([
        `书目来源：${srcStr}`,
        `已索引人物：${dict?.stats?.acceptedChars ?? 0} 位专属人设卡（0 调用${llmNote}｜已过滤章节/设定词 ${dict?.stats?.skippedNonChar ?? 0} 条）`,
        `当前聊天图谱：共 ${totalActors} 位角色${zombieEstimate > 0 ? `（其中 ${zombieEstimate} 位为未出场僵尸条目，可点下方一键清理）` : '（图谱很清爽）'}`,
      ].join('\n'));
    } catch (e) {
      $wbDictStatus.text('读取随身字典状态失败：' + (e?.message || e));
    }
  };
  paintWbDict(true);

  $root.find('#we-wb-dict-enabled').on('change', e => {
    s.wbDictEnabled = e.target.checked;
    wbDictCache = { key: '', dict: null, sources: [] };
    persistSettings();
    paintWbDict(true);
  });
  $root.find('#we-wb-auto-activate').on('change', e => {
    s.wbAutoActivateMentioned = e.target.checked;
    persistSettings();
  });
  $root.find('#we-wb-dict-refresh').on('click', async () => {
    await paintWbDict(true);
    if (typeof toastr !== 'undefined') toastr.success('已重新索引世界书随身字典（0 调用）');
  });
  $root.find('#we-wb-prune-zombies').on('click', () => {
    const st = loadChatState();
    if (!st) { $wbDictOut.text('当前聊天还没有图谱。'); return; }
    const res = c.pruneZombieWorldbookActors
      ? c.pruneZombieWorldbookActors(st)
      : { removedActors: 0, remainingActors: st.actors.length, keptFacts: st.facts.length };
    const placeRes = c.pruneInvalidWorldbookPlaces
      ? c.pruneInvalidWorldbookPlaces(st)
      : { removedPlaces: 0 };
    const aliasRes = c.pruneDirtyActorAliases
      ? c.pruneDirtyActorAliases(st)
      : { cleanedActors: 0, removedAliases: 0 };
    const mergePlaceRes = c.consolidateDuplicatePlaces
      ? c.consolidateDuplicatePlaces(st)
      : { mergedPlaces: 0 };
    c.buildCanonical?.(st);
    saveChatState(st, chatLastGraph());
    fillSpeakers(st);
    paintGraphReport();
    paintStatus();
    paintBrowser();
    paintWbDict(false);
    const notes = [
      placeRes.removedPlaces ? `假地点 ${placeRes.removedPlaces} 个` : '',
      mergePlaceRes.mergedPlaces ? `合并重复地点 ${mergePlaceRes.mergedPlaces} 个` : '',
      aliasRes.removedAliases ? `历史脏别名 ${aliasRes.removedAliases} 个` : '',
    ].filter(Boolean);
    const extraNote = notes.length ? `、${notes.join('、')}` : '';
    $wbDictOut.text(`✅ 已清理未出场世界书僵尸角色 ${res.removedActors} 位${extraNote}；保留真角色 ${res.remainingActors} 位、完整事实 ${res.keptFacts} 条。`);
    if (typeof toastr !== 'undefined') toastr.success(`已为图谱瘦身：清理 ${res.removedActors} 个僵尸角色${extraNote}`);
  });

  $book.on('change', () => { s.importBook = String($book.val() || ''); wbDictCache = { key: '', dict: null, sources: [] }; persistSettings(); refreshFillEstimate(); paintWbDict(true); });
  $root.find('#we-schema').on('change', () => { s.schemaOverride = String($root.find('#we-schema').val() || ''); persistSettings(); });
  $root.find('#we-lore').on('change', e => { s.loreAsFacts = e.target.checked; persistSettings(); });
  $root.find('#we-other').on('change', e => { s.includeOtherKinds = e.target.checked; persistSettings(); });
  $root.find('#we-tables').on('change', e => { s.parseTables = e.target.checked; persistSettings(); });
  $fillMaxBatches.on('change', () => {
    const v = parseInt($fillMaxBatches.val(), 10);
    s.fillMaxBatches = [1, 3, 5].includes(v) ? v : 3;
    persistSettings();
    refreshFillEstimate();
  });
  $root.find('#we-fill-details').on('toggle', e => {
    if (e.currentTarget?.open) refreshFillEstimate();
  });

  $root.find('#we-book-preview').on('click', async () => {
    try {
      const current=bindAdvance();
      const data = await loadBookData(String($book.val() || ''));
      if (!current()) return;
      const det = core.detectSchema(data);
      const schema = currentSchema(det);
      const ns = (det.namespaces || []).slice(0, 6).map(x => `${x.tag}×${x.count}`).join('\n    ');
      let planLine = '';
      let extraRosterLine = '';
      if(c.preferences(chatStore()).historyOnly && $root.find('#we-tables').is(':checked')){
        stat={historyOnly:true};
      }else if (schema === 'city' || schema === 'region') {
        const sk = core.buildSkeleton(data, { schema });
        planLine = `骨架：地点 ${sk.places.length}｜有父级 ${sk.stats.withParent}｜有区域 ${sk.stats.withRegion}｜子地点 ${sk.stats.children}｜势力 ${sk.stats.factions}`;
        const extraPlan = core.buildRoster(data, { kinds: ['actor', 'faction'] });
        if (extraPlan.total) {
          extraRosterLine = `补充名册（0 调用）：角色 ${extraPlan.stats.actor || 0}｜势力 ${extraPlan.stats.faction || 0}`;
        }
      } else {
        const plan = core.buildRoster(data, {
          kinds: $root.find('#we-other').is(':checked')
            ? ['actor', 'place', 'faction', 'skill', 'item', 'other']
            : ['actor', 'place', 'faction', 'skill', 'item'],
          assumeKind: schema === 'role' ? 'actor' : undefined,
        });
        planLine = `名册：实体 ${plan.total} ${JSON.stringify(plan.stats)}`;
      }
      const bookName = String($book.val() || '');
      const dictNow = await getWorldbookDictionary(c, { force: true });
      const sel = core.selectFillCandidates(data, loadChatState() || core.emptyState(), s.fillCache[bookName] || {}, {
        batchSize: core.FILL_BATCH_SIZE,
        maxBatches: Number($fillMaxBatches.val()) || 3,
        worldbookDict: dictNow,
        dictOnly: true,
      });
      $bookOut.text([
        `书型：${det.schema}（生效：${schema}）`,
        `证据：位置 ${det.evidence.city}｜区域 ${det.evidence.region}｜角色字段 ${det.evidence.role}｜条目 ${det.total}`,
        `命名空间：\n    ${ns || '（无）'}`,
        planLine,
        extraRosterLine,
        $root.find('#we-tables').is(':checked')
          ? (() => { const tp = core.planFromTables(data); return tp.stats.tables ? `表格：${tp.stats.tables} 张 → 角色 ${tp.stats.actors}｜地点 ${tp.stats.places}｜其它 ${tp.stats.others}` : '表格：无'; })()
          : '表格：不解析',
        sel.candidates.length ? `预估仍未归类：${sel.candidates.length} 条（可展开下方按需补漏）` : '预估仍未归类：0 条（0 调用导入即可收全）',
      ].filter(Boolean).join('\n'));
    } catch (e) { $bookOut.text('检测失败：' + e.message); }
  });

  $root.find('#we-book-import').on('click', async () => {
    try {
      const ctx2 = ctxInfo();
      if (!ctx2?.chatMetadata) { $bookOut.text('没有打开的聊天：世界书要导入到具体聊天里。'); return; }
      const current=bindAdvance();
      const data = await loadBookData(String($book.val() || ''));
      if (!current()) return;
      const det = core.detectSchema(data);
      const schema = currentSchema(det);
      const state = loadChatState() || core.emptyState();
      const bookName = String($book.val() || '');
      const includeOther = $root.find('#we-other').is(':checked');
      let stat;
      let extraRosterStat = null;
      if (schema === 'city' || schema === 'region') {
        const sk = core.buildSkeleton(data, { schema });
        stat = core.applySkeleton(state, sk, { bookName });
        if (schema === 'region') core.linkSameRegion(state, 2);
        const extraPlan = core.buildRoster(data, { kinds: ['actor', 'faction'] });
        if (extraPlan.total) {
          extraRosterStat = core.applyRoster(state, extraPlan, { bookName });
          state.worldbookImports[bookName] = {
            at: new Date().toISOString(),
            mode: 'skeleton+roster',
            schema,
            ...stat,
            actors: extraRosterStat.actors,
            aliases: extraRosterStat.aliases,
          };
        }
      } else {
        const plan = core.buildRoster(data, {
          kinds: includeOther
            ? ['actor', 'place', 'faction', 'skill', 'item', 'other']
            : ['actor', 'place', 'faction', 'skill', 'item'],
          assumeKind: schema === 'role' ? 'actor' : undefined,
        });
        stat = core.applyRoster(state, plan, { bookName });
      }
      let tableStat = null;
      if ($root.find('#we-tables').is(':checked')) {
        const tp = core.planFromTables(data,{historyOnly:c.preferences(chatStore()).historyOnly});
        if (tp.stats.tables) tableStat = core.applyTablePlan(state, tp, { bookName });
      }
      s.parseTables = $root.find('#we-tables').is(':checked');
      let loreCount = 0;
      if ($root.find('#we-lore').is(':checked')) {
        const lorePlan = core.planImport(data, { includeLore: true, kinds: [] });
        const r2 = core.applyWorldbook(state, lorePlan, { bookName });
        loreCount = r2.loreFacts;
      }
      core.buildCanonical(state);
      saveChatState(state, chatLastGraph());
      s.loreAsFacts = $root.find('#we-lore').is(':checked');
      s.includeOtherKinds = includeOther;
      persistSettings();
      fillSpeakers(state); paintGraphReport(); paintStatus(); paintBrowser(); refreshFillEstimate();
      $bookOut.text([
        `已导入（${schema} · 0 调用）：`,
        `  主提取：${JSON.stringify(stat)}`,
        extraRosterStat ? `  补充角色/势力名册：角色 +${extraRosterStat.actors}｜别名 +${extraRosterStat.aliases}｜其它 +${extraRosterStat.others}` : '',
        tableStat ? `  表格：角色 +${tableStat.actors}｜地点 +${tableStat.places}｜其它 +${tableStat.others}｜记录 +${tableStat.records}` : '  表格：未解析或无表格',
        `  公共事实 +${loreCount}`,
        `  图谱总计：角色 ${state.actors.length}｜地点 ${state.places.length}｜事实 ${state.facts.length}｜认知边 ${state.grants.length}`,
      ].filter(Boolean).join('\n'));
      if (log) log.info('worldbook', '导入完成', { book: bookName, schema, stat, extraRosterStat });
    } catch (e) {
      $bookOut.text('导入失败：' + e.message);
      if (log) log.error('worldbook', '导入失败', { error: e.message });
    }
    paintLog();
  });

  $fillStopBtn.on('click', () => {
    if (!fillRunning) return;
    fillStopRequested = true;
    $fillStopBtn.prop('disabled', true).text('正在停止…');
    $bookOut.text('正在等待当前这一批返回后停止（已完成批次已保存）…');
  });

  $root.find('#we-fill-reset-cache').on('click', () => {
    const bookName = String($book.val() || '');
    if (!bookName) return;
    if (s.fillCache && s.fillCache[bookName]) {
      delete s.fillCache[bookName];
    }
    if (s.wbDictCustom && s.wbDictCustom[bookName]) {
      delete s.wbDictCustom[bookName];
    }
    wbDictCache = { key: '', dict: null, sources: [] };
    persistSettings();
    refreshFillEstimate();
    paintWbDict(true);
    $fillOut.text(`已清除「${bookName}」的补漏缓存与字典补充条目，可重新预估或扫描。`);
  });

  $fillBtn.on('click', async () => {
    if (fillRunning) return;
    const owner=bindAdvance();
    const valid=()=>owner() && !fillStopRequested && String($book.val() || "")===bookName;
    const prov = buildProvider(core,false,false,editing,valid);
    if (!prov.isConfigured()) { $fillOut.text('副 API 未配置：智能补漏需要先配置副 API（不会改用主线）。'); return; }

    const today = todayKey();
    if (s.simDailyDate !== today) { s.simDailyDate = today; s.simDailyCount = 0; }
    const remainingQuota = core.budgetLeft(s.simDailyCount, s.simDailyLimit);
    if (remainingQuota <= 0) {
      $fillOut.text(`今日副 API 额度已用完（${s.simDailyCount}/${s.simDailyLimit}），本次不再调用。`);
      return;
    }

    const bookName = String($book.val() || '');
    fillRunning = true;
    fillStopRequested = false;
    $fillBtn.prop('disabled', true).text('补漏中…');
    $fillStopBtn.prop('disabled', false).text('停止').show();

    try {
      const data = await loadBookData(bookName);
      if (!valid()) return;
      const state = loadChatState() || core.emptyState();
      const dict = await getWorldbookDictionary(c, { force: true });
      if (!valid()) return;
      const cache = s.fillCache[bookName] || (s.fillCache[bookName] = {});
      const selectedMaxBatches = Number($fillMaxBatches.val()) || 3;
      const sel = core.selectFillCandidates(data, state, cache, {
        batchSize: core.FILL_BATCH_SIZE,
        maxBatches: selectedMaxBatches,
        worldbookDict: dict,
        dictOnly: true,
      });

      if (!sel.candidates.length) {
        $fillOut.text('这本书的可识别人物已经全部进入随身字典或扫描完毕，无需调用副 API。');
        return;
      }

      const effectiveMaxBatches = Math.min(selectedMaxBatches, remainingQuota);
      let dictAdded = 0;
      let dictSkipped = 0;
      let totalAccepted = 0;

      $fillOut.text(`正在为随身字典补漏…待识别 ${sel.candidates.length} 条，本次最多跑 ${effectiveMaxBatches} 批（每批 ${core.FILL_BATCH_SIZE} 条）`);

      const r = await core.runFill({
        provider: prov,
        entries: sel.candidates,
        cache,
        batchSize: core.FILL_BATCH_SIZE,
        maxBatches: effectiveMaxBatches,
        shouldStop: () => !valid() || core.budgetLeft(s.simDailyCount, s.simDailyLimit) <= 0,
        onBatch: p => {
          if (!valid()) return;
          for (const key of p.batchSucceededKeys || []) cache[key] = true;
          const prevCustom = Array.isArray(s.wbDictCustom[bookName]) ? s.wbDictCustom[bookName] : [];
          const dictStat = core.applyFillToDictionary
            ? core.applyFillToDictionary(prevCustom, p.batchAccepted || [], sel.candidates)
            : { list: prevCustom, added: 0, skipped: 0 };
          s.wbDictCustom[bookName] = dictStat.list;
          dictAdded += dictStat.added;
          dictSkipped += dictStat.skipped;
          totalAccepted += (p.batchAccepted || []).length;
          wbDictCache = { key: '', dict: null, sources: [] };
          persistSettings();
          paintStatus(); paintProvider(); paintSim(); paintWbDict(true);
          $fillOut.text(`补漏中…第 ${p.index + 1}/${p.total} 批已完成（已写入随身字典 +${dictAdded} 位真实人物｜未改动图谱，零僵尸）`);
        },
      });

      if (r.failures.length) {
        persistSettings();
        paintStatus(); paintProvider(); paintSim();
      }

      const msg = [
        r.stopped ? `补漏已停止（已完成批次已保存）：共调用 ${r.totalBatches} 次` : `字典补漏完成：共调用 ${r.callsUsed} 次（上限 ${effectiveMaxBatches} 批）`,
        `  采纳 ${totalAccepted}｜收入随身字典 +${dictAdded} 位（非人物/已有跳过 ${dictSkipped}｜低把握 ${r.review.length}｜丢弃 ${r.dropped.length}｜失败批次 ${r.failures.length}）`,
        r.remainingEntries > 0 ? `  剩余未扫：${r.remainingEntries} 条（如需继续可再点「补漏进随身字典」）` : '  ✅ 当前漏网条目已全部处理完毕',
        r.failures.length ? `  失败原因：${r.failures.map(f => f.error).join('；').slice(0, 200)}` : '',
      ].filter(Boolean).join('\n');
      $fillOut.text(msg);
      if (log) log.info('worldbook', 'LLM 字典补漏完成', { book: bookName, callsUsed: r.callsUsed, stopped: r.stopped, dictAdded, dictSkipped });
    } catch (e) {
      $fillOut.text('补漏失败：' + e.message);
      if (log) log.error('worldbook', 'LLM 补漏失败', { error: e.message });
    } finally {
      fillRunning = false;
      fillStopRequested = false;
      $fillStopBtn.hide().prop('disabled', false).text('停止');
      $fillBtn.text('补漏进随身字典').prop('disabled', false);
      refreshFillEstimate();
      paintWbDict(true);
      paintLog();
    }
  });

  // ── 运行日志与手机诊断包按钮 ──
  const buildDiagnosticBundle = () => {
    const ctx2 = ctxInfo();
    const st = activeState();
    const redactFn = c.deepRedact || (x => x);
    const activeChar = Array.isArray(ctx2?.characters) ? ctx2.characters[ctx2?.characterId] : null;
    const simFacts = (st?.facts || []).filter(f => f?.origin === 'sim').slice(-15).map(f => ({
      id: f.id, floor: f.floor, placeId: f.placeId, isSecret: !!f.isSecret,
      entities: f.entities, content: String(f.content || '').slice(0, 120),
    }));
    const raw = {
      exportedAt: new Date().toISOString(),
      version: PLUGIN_VERSION,
      runtimeMode: SCRIPT_MODE ? 'script' : 'extension',
      isTauriTavern: Boolean(globalThis.__TAURITAVERN__),
      chatLength: Array.isArray(ctx2?.chat) ? ctx2.chat.length : 0,
      characterName: activeChar?.name || currentSpeakerName() || '',
      userName: currentUserName() || '',
      config: {
        interceptorEnabled: s.interceptorEnabled,
        apply: s.apply,
        autoGraph: s.autoGraph,
        simEnabled: s.simEnabled,
        simDepth: s.simDepth,
        simEveryTurns: s.simEveryTurns,
        oocMode: s.oocMode,
        perspectiveMode: s.perspectiveMode,
        providerMode: s.provider?.mode || 'endpoint',
        providerUrl: '(已隐藏)',
        providerModel: s.provider?.model || '',
        providerStream: s.provider?.stream !== false,
      },
      lastReport: s.lastReport || null,
      lastGraph: s.lastGraph || null,
      simLastResult: s.simLastResult || null,
      simLastSkip: s.simLastSkip || null,
      stateSummary: st ? {
        actors: (st.actors || []).length,
        places: (st.places || []).length,
        facts: (st.facts || []).length,
        simFactsCount: (st.facts || []).filter(f => f?.origin === 'sim').length,
        grants: (st.grants || []).length,
        arcs: st.arcs || [],
        publicRipples: st.publicRipples || [],
        backfillMeta: st.backfillMeta || null,
        recentSimFacts: simFacts,
      } : null,
      logs: (core.logger ? log.exportPayload({ model: s.provider?.model || '' }).entries : (s.logs || [])).slice(-120),
    };
    return redactFn(raw);
  };

  $root.find('#we-diag-export').on('click', () => {
    try {
      const bundle = buildDiagnosticBundle();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `world-engine-diag-${Date.now()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      if (typeof toastr !== 'undefined') toastr.success('已导出脱敏完整诊断包（不含任何密钥）');
    } catch (e) { $root.find('#we-log').html(`<div class="we-warn">诊断包导出失败：${escHtml(e.message)}</div>`); }
  });

  $root.find('#we-diag-copy').on('click', async () => {
    try {
      const b = buildDiagnosticBundle();
      const errs = (b.logs || []).filter(x => x.level === 'error' || x.level === 'warn').slice(-6);
      const summary = [
        `【世界引擎诊断摘要 ${b.version} (${b.runtimeMode})】`,
        `卡：${b.characterName || '?'}｜玩家：${b.userName || '?'}｜楼层：${b.chatLength}`,
        `副API：${b.config.providerMode} ${b.config.providerModel || '未设'} stream=${b.config.providerStream} @ ${b.config.providerUrl || '-'}`,
        `开关：拦截=${b.config.interceptorEnabled} 改写=${b.config.apply} 建图=${b.config.autoGraph} 推进=${b.config.simEnabled}(${b.config.simDepth}/${b.config.simEveryTurns}轮) 免打扰=${b.config.oocMode}`,
        b.stateSummary ? `图谱：角色${b.stateSummary.actors} 地点${b.stateSummary.places} 事实${b.stateSummary.facts}(后台${b.stateSummary.simFactsCount}) 暗线${b.stateSummary.arcs.length}` : '图谱：空',
        `最近拦截：${b.lastReport?.skipped || (b.lastReport ? `视角=${b.lastReport.speaker || '?'} 候选=${b.lastReport.candidateCount} 改写=${b.lastReport.applied}` : '无')}`,
        `最近建图：${b.lastGraph ? (b.lastGraph.ok ? `#${b.lastGraph.floor} 事实+${b.lastGraph.facts ?? 0}` : `跳过/失败(${b.lastGraph.reason || ''})`) : '无'}`,
        `最近推进：${b.simLastResult ? (b.simLastResult.ok ? `events=${b.simLastResult.events} ${b.simLastResult.model || ''}` : `失败(${b.simLastResult.error || ''})`) : '无'}`,
        errs.length ? `近期告警：\n${errs.map(x => `  [${x.level}] ${x.tag}: ${x.message}`).join('\n')}` : '近期告警：无',
      ].join('\n');
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(summary);
        if (typeof toastr !== 'undefined') toastr.success('已复制诊断摘要，可直接粘贴发群/发电脑');
      } else {
        $root.find('#we-log').prepend(`<pre class="we-box we-out-pre">${escHtml(summary)}</pre>`);
      }
    } catch (e) { $root.find('#we-log').html(`<div class="we-warn">复制失败：${escHtml(e.message)}</div>`); }
  });

  $root.find('#we-log-export').on('click', () => {
    try {
      const payload = (core.logger ? log.exportPayload({ model: s.provider?.model || '' }) : { entries: s.logs || [] });
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `world-engine-logs-${Date.now()}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) { $root.find('#we-log').html(`<div class="we-warn">导出失败：${escHtml(e.message)}</div>`); }
  });
  $root.find('#we-log-clear').on('click', () => {
    s.logs = [];
    if (core.logger) log.clear();
    persistSettings();
    paintLog();
  });

  // ── 世界推进 ──
  const $simOut = $root.find('#we-sim-out');
  const $arcsList = $root.find('#we-arcs-list');
  const $arcsCount = $root.find('#we-arcs-count');
  const $digestBox = $root.find('#we-digest-box');
  $root.find('#we-sim').prop('checked', s.simEnabled);
  $root.find('#we-scene-echo').prop('checked', s.sceneEchoInject);
  $root.find('#we-sim-depth').val(['lite', 'deep'].includes(s.simDepth) ? s.simDepth : 'standard');
  $root.find('#we-sim-recent-floors').val(['2', '4', '6', '8'].includes(String(s.simRecentFloors)) ? String(s.simRecentFloors) : '4');
  $root.find('#we-echo-density').val(['compact', 'standard', 'detailed'].includes(s.echoDensity) ? s.echoDensity : 'standard');
  $root.find('#we-macro-enabled').prop('checked', s.macroEnabled !== false);
  $root.find('#we-macro-omen').prop('checked', s.macroFateOmenEnabled !== false);
  $root.find('#we-macro-every').val(Math.max(1, Math.min(6, Number(s.macroEverySimRuns) || 2)));
  $root.find('#we-sim-deep-actors').val(Math.max(2, Math.min(6, Number(s.simDeepActors) || 3)));
  $root.find('#we-sim-deep-events').val(Math.max(1, Math.min(3, Number(s.simDeepEventsPerActor) || 1)));
  $root.find('#we-sim-allow-warmup').prop('checked', c.preferences(chatStore()||{}).warm);
  $root.find('#we-feed').prop('checked', s.worldFeedInject);
  $root.find('#we-feed-omni').prop('checked', s.worldFeedOmniscient);
  $root.find('#we-sim-every').val(s.simEveryTurns);
  $root.find('#we-sim-limit').val(s.simDailyLimit);

  const syncDeepOptsUi = () => {
    const isDeep = $root.find('#we-sim-depth').val() === 'deep';
    $root.find('#we-sim-deep-opts').toggle(isDeep);
    if (isDeep) {
      const nActors = Math.max(2, Math.min(6, Number(s.simDeepActors) || 3));
      const today = todayKey();
      const used = (s.simDailyDate === today ? s.simDailyCount : 0);
      const left = c.budgetLeft(used, s.simDailyLimit);
      $root.find('#we-sim-deep-budget-note').text(
        `预计单次消耗约 ${2 + nActors} 次副 API（1 总导演 + ${nActors} 独立视角 + 1 汇总）；今日剩余 ${left} 次（不足 3 次时自动优雅降级为标准档）。`,
      );
    }
  };
  syncDeepOptsUi();

  const paintArcs = () => {
    const st = activeState();
    const list = st ? c.ensureArcs(st) : [];
    const activeCount = list.filter(a => a.status === 'active').length;
    $arcsCount.text(`${activeCount}/${c.MAX_ACTIVE_ARCS}`);

    if (st?.worldDigest) {
      $digestBox.text(`世界纪要：${st.worldDigest}`).show();
    } else {
      $digestBox.hide();
    }

    if (!st) {
      $arcsList.html('<div class="we-empty">（当前还没有图谱）</div>');
      return;
    }
    if (!list.length) {
      $arcsList.html('<div class="we-empty">（还没有暗线：标准推进会自动生成，也可在下方手动添加）</div>');
      return;
    }

    const actorMap = new Map((st.actors || []).map(a => [a.id, a.name]));
    const placeMap = new Map((st.places || []).map(p => [p.id, p.name]));
    const statusLabel = { active: '进行中', paused: '已暂停', resolved: '已完结', abandoned: '已废弃' };
    const statusCls = { active: 'we-chip-ok', paused: 'we-chip-warn', resolved: 'we-chip-accent', abandoned: '' };

    $arcsList.html(list.map(a => {
      const curStage = Math.max(1, Number(a.stage) || 1);
      const maxStage = Math.max(curStage, Number(a.maxStage) || 4);
      const pct = Math.max(8, Math.min(100, Math.round((curStage / maxStage) * 100)));
      const stepDots = Array.from({ length: maxStage }, (_, idx) => {
        const num = idx + 1;
        const cls = num < curStage ? 'is-done' : (num === curStage ? 'is-cur' : '');
        return `<span class="we-stage-dot ${cls}" title="阶段 ${num}"></span>`;
      }).join('');
      const aNames = (a.actors || []).map(id => actorMap.get(id) || id);
      const pNames = (a.places || []).map(id => placeMap.get(id) || id);
      const whoWhere = [...aNames, ...pNames].slice(0, 6).map(n => `<span class="we-chip">${escHtml(n)}</span>`).join('');
      const toggleTxt = a.status === 'active' ? '暂停' : '恢复';
      return `<div class="we-arc-card" data-status="${escHtml(a.status || 'active')}">
        <div class="we-arc-head">
          <span class="we-arc-title">${escHtml(a.title)}</span>
          <div class="we-item-meta">
            <span class="we-chip ${statusCls[a.status] || ''}">${statusLabel[a.status] || a.status}</span>
            <span class="we-chip">阶段 ${curStage}/${maxStage}</span>
          </div>
        </div>
        <div class="we-stage-track">
          <div class="we-progress"><div class="we-progress-fill" style="width:${pct}%"></div></div>
          <div class="we-stage-steps">${stepDots}</div>
        </div>
        ${whoWhere ? `<div class="we-item-meta">${whoWhere}</div>` : ''}
        ${a.summary ? `<div class="we-item-body">${escHtml(a.summary)}</div>` : ''}
        ${a.nextHook ? `<div class="we-arc-hook">下一步伏笔：${escHtml(a.nextHook)}</div>` : ''}
        <div class="we-arc-actions">
          <button type="button" class="menu_button menu_button_small we-arc-act" data-act="toggle" data-arc-id="${escHtml(a.id)}">${toggleTxt}</button>
          ${a.status !== 'resolved' ? `<button type="button" class="menu_button menu_button_small we-arc-act" data-act="resolve" data-arc-id="${escHtml(a.id)}">完结</button>` : ''}
          <button type="button" class="menu_button menu_button_small we-btn-danger we-arc-act" data-act="del" data-arc-id="${escHtml(a.id)}">删除</button>
        </div>
      </div>`;
    }).join(''));
  };

  $arcsList.on('click', '.we-arc-act', e => {
    const st = activeState();
    if (!st) return;
    const btn = e.currentTarget;
    const act = btn?.dataset?.act;
    const arcId = btn?.dataset?.arcId;
    if (!arcId) return;

    if (act === 'del') {
      c.removeArc(st, arcId);
    } else if (act === 'resolve') {
      c.setArcStatus(st, arcId, 'resolved');
    } else if (act === 'toggle') {
      const arc = (st.arcs || []).find(x => x.id === arcId);
      if (arc) {
        const res = c.setArcStatus(st, arcId, arc.status === 'active' ? 'paused' : 'active');
        if (!res.ok && typeof toastr !== 'undefined') toastr.warning(res.error);
      }
    }
    if (loadChatState()) saveChatState(st, chatLastGraph());
    else persistSettings();
    paintArcs();
  });

  $root.find('#we-arc-add-btn').on('click', () => {
    const st = activeState();
    if (!st) {
      if (typeof toastr !== 'undefined') toastr.warning('请先开启自动建图、导入世界书或载入测试场景');
      return;
    }
    const $t = $root.find('#we-arc-title');
    const $h = $root.find('#we-arc-hook');
    const res = c.addManualArc(st, { title: String($t.val() || ''), nextHook: String($h.val() || '') });
    if (!res.ok) {
      if (typeof toastr !== 'undefined') toastr.warning(res.error);
      return;
    }
    $t.val('');
    $h.val('');
    if (loadChatState()) saveChatState(st, chatLastGraph());
    else persistSettings();
    paintArcs();
  });

  const paintSim = () => {
    renderPolicy();
    const q=chatStore()?.cadence;
    const last=chatStore()?.lastCycle;
    const usage=t=> '输入 '+(t?.input||0)+' · 输出 '+(t?.output||0)+' · 总计 '+(t?.total||0)+(t?.unknown?'（含估算）':'');
    $root.find('#we-cadence').text([
      s.simEnabled && q ? c.cadenceLabel(q) : s.simEnabled?'等待聊天加载':'自动推进已关闭',
      receiptReports.get(chatStore()),
      '今日 Token '+usage(s.tokenDay?.date===todayKey()?s.tokenDay:null),
      '累计 Token '+usage(s.providerStats),
      last ? '周期 '+last.cycle+' · 选角 '+last.selected+' · 预计请求 '+last.estimate+' · 实发 '+last.calls+' '+(last.skip||(last.failed?'失败，已停止':'')) : '',
    ].filter(Boolean).join('\n'));
    const r = s.simLastResult;
    const st = activeState();
    const today = todayKey();
    const used = (s.simDailyDate === today ? s.simDailyCount : 0);
    const quotaBarHtml = renderQuotaBarHtml(used, s.simDailyLimit);
    const quotaChip = `<span class="we-chip">今日调用 ${used}/${s.simDailyLimit}</span>`;

    const formatRippleLine = x => {
      if (typeof x === 'string') return x;
      if (x && typeof x === 'object') {
        const prefix = Number.isFinite(x.floor) ? `#${x.floor} ` : '';
        return `${prefix}${x.text || ''}`;
      }
      return '';
    };
    const ripples = Array.isArray(st?.publicRipples) ? st.publicRipples.slice(-3).reverse() : [];
    const rippleHtml = ripples.length
      ? `<div class="we-ripple-strip">${ripples.map(x => `<div class="we-ripple-item"><span class="we-chip we-chip-accent">外界风声</span><span>${escHtml(formatRippleLine(x))}</span></div>`).join('')}</div>`
      : '';

    const placeMap = new Map((st?.places || []).map(p => [p.id, p.name]));
    const simFacts = [...(st?.facts || [])].filter(f => f?.origin === 'sim').slice(-6).reverse();
    const timelineHtml = simFacts.length
      ? `<div class="we-timeline">${simFacts.map(f => {
          const pName = f.placeId ? placeMap.get(f.placeId) : '';
          const tags = [
            Number.isFinite(f.floor) ? `<span class="we-chip">#${f.floor}</span>` : '',
            pName ? `<span class="we-chip we-chip-accent">${escHtml(pName)}</span>` : '',
            f.isSecret ? '<span class="we-chip we-chip-secret">🔒 秘密</span>' : '',
            f.isFalse ? '<span class="we-chip we-chip-warn">谣言</span>' : '',
          ].filter(Boolean).join('');
          return `<div class="we-tl-item">
            <span class="we-tl-dot ${f.isSecret ? 'is-secret' : ''}"></span>
            <div class="we-tl-card">
              ${tags ? `<div class="we-item-meta">${tags}</div>` : ''}
              <div class="we-item-body">${escHtml(f.content)}</div>
            </div>
          </div>`;
        }).join('')}</div>`
      : '';

    const skipHtml = s.simLastSkip?.reason
      ? `<div class="we-note" style="margin:6px 0">⏸ 最近未触发自动推演原因（${escHtml(s.simLastSkip.at || '')}${Number.isFinite(s.simLastSkip.floor) ? ` · #${s.simLastSkip.floor}` : ''}）：${escHtml(s.simLastSkip.reason)}</div>`
      : '';

    if (!r) {
      $simOut.html(`${quotaBarHtml}<div class="we-report-head" style="margin-top:8px">${quotaChip}</div>${skipHtml}${rippleHtml}${timelineHtml || '<div class="we-empty">（还没有推演记录）</div>'}`);
      return;
    }
    if (!r.ok) {
      $simOut.html(`${quotaBarHtml}<div class="we-report-head" style="margin-top:8px">${quotaChip}${r.callsUsed ? `<span class="we-chip">耗次 ${r.callsUsed}</span>` : ''}</div><div class="we-warn">上次推演失败：${escHtml(r.error || '未知')}</div>${skipHtml}${rippleHtml}${timelineHtml}`);
      return;
    }
    const depthBadge = r.depth === 'deep'
      ? `深度剧场 ${r.callsUsed ?? 3} 次`
      : (r.depth === 'lite' ? `精简 ${r.callsUsed ?? 1} 次` : `标准 ${r.callsUsed ?? 2} 次`);
    const chips = [
      quotaChip,
      `<span class="we-chip">${depthBadge}</span>`,
      r.downgradeReason ? `<span class="we-chip we-chip-warn" title="${escHtml(r.downgradeReason)}">额度自动降级</span>` : '',
      `<span class="we-chip we-chip-ok">事件 ${r.events}</span>`,
      r.moves ? `<span class="we-chip">移动 ${r.moves}</span>` : '',
      r.spreads ? `<span class="we-chip">传谣 ${r.spreads}</span>` : '',
      r.interactions ? `<span class="we-chip">角色交锋 ${r.interactions}</span>` : '',
      r.entryCuesAdded ? `<span class="we-chip we-chip-accent">入场线索 +${r.entryCuesAdded}</span>` : '',
      r.macroRan ? `<span class="we-chip we-chip-accent">含宏观推进</span>` : '',
      (r.arcsCreated || r.arcsUpdated) ? `<span class="we-chip we-chip-accent">暗线 +${r.arcsCreated || 0}/改${r.arcsUpdated || 0}</span>` : '',
      r.compacted ? `<span class="we-chip we-chip-ok">已整理归档</span>` : '',
      r.dropped ? `<span class="we-chip we-chip-warn">丢弃 ${r.dropped}</span>` : '',
      `<span class="we-chip">${escHtml(r.model || '(未知)')} · ${r.elapsedMs}ms</span>`,
    ].filter(Boolean).join('');
    const candLine = (r.candidates || []).length
      ? `<div class="we-kv-row"><span class="we-kv-k">推演候选</span><span class="we-kv-v">${escHtml(r.candidates.join('、'))}</span></div>`
      : '';
    const sumLine = `<div class="we-kv-row"><span class="we-kv-k">${escHtml(r.at || '')}</span><span class="we-kv-v">${escHtml(r.summary || '（无摘要）')}</span></div>`;
    $simOut.html(`${quotaBarHtml}<div class="we-report-head" style="margin-top:8px">${chips}</div>${candLine}${sumLine}${skipHtml}${rippleHtml}${timelineHtml}`);
  };

  $root.find('#we-sim').on('change', e => {
    s.simEnabled = e.target.checked;
    s.cadenceEpoch=Date.now(); initCadence(true); paintSim();
    persistSettings();
    if (s.simEnabled && !buildProvider(c).isConfigured()) {
      if (typeof toastr !== 'undefined') toastr.warning('副 API 未配置：世界推进不会运行（不会改用主线）。');
    }
    paintStatus();
  });
  $root.find('#we-scene-echo').on('change', e => { s.sceneEchoInject = e.target.checked; persistSettings(); });
  $root.find('#we-sim-depth').on('change', e => {
    const v = e.target.value;
    s.simDepth = ['lite', 'deep'].includes(v) ? v : 'standard';
    syncDeepOptsUi();
    persistSettings();
  });
  $root.find('#we-sim-recent-floors').on('change', e => {
    const v = parseInt(e.target.value, 10);
    s.simRecentFloors = [2, 4, 6, 8].includes(v) ? v : 4;
    persistSettings();
  });
  $root.find('#we-echo-density').on('change', e => {
    const v = String(e.target.value || '');
    s.echoDensity = ['compact', 'standard', 'detailed'].includes(v) ? v : 'standard';
    persistSettings();
  });
  $root.find('#we-macro-enabled').on('change', e => { s.macroEnabled = e.target.checked; persistSettings(); paintMacro(); });
  $root.find('#we-macro-omen').on('change', e => { s.macroFateOmenEnabled = e.target.checked; persistSettings(); });
  $root.find('#we-macro-every').on('change', e => {
    const v = Math.max(1, Math.min(6, parseInt(e.target.value, 10) || 2));
    s.macroEverySimRuns = v;
    e.target.value = v;
    persistSettings();
    paintMacro();
  });
  $root.find('#we-sim-deep-actors').on('change', e => {
    const v = Math.max(2, Math.min(6, parseInt(e.target.value, 10) || 3));
    s.simDeepActors = v;
    e.target.value = v;
    syncDeepOptsUi();
    persistSettings();
  });
  $root.find('#we-sim-deep-events').on('change', e => {
    const v = Math.max(1, Math.min(3, parseInt(e.target.value, 10) || 1));
    s.simDeepEventsPerActor = v;
    e.target.value = v;
    persistSettings();
  });

  $root.find('#we-feed').on('change', e => { s.worldFeedInject = e.target.checked; persistSettings(); paintStatus(); });
  $root.find('#we-feed-omni').on('change', e => { s.worldFeedOmniscient = e.target.checked; persistSettings(); });
  for (const [id,key] of [['#we-run-cap','simRequestLimit'],['#we-token-cap','simTokenLimit']]) {
    $root.find(id).val(s[key]||0).on('change', e=>{
      s[key]=Math.max(0,parseInt(e.target.value,10)||0);
      e.target.value=s[key]; persistSettings(); paintSim();
    });
  }
  $root.find('#we-sim-every').on('change', e => {
    const v = parseInt(e.target.value, 10);
    s.simEveryTurns = Number.isFinite(v) && v > 0 ? v : 3;
    e.target.value = s.simEveryTurns;
    s.cadenceEpoch=Date.now(); initCadence(true); paintSim();
    persistSettings();
  });
  $root.find('#we-sim-limit').on('change', e => {
    const v = parseInt(e.target.value, 10);
    s.simDailyLimit = Number.isFinite(v) && v > 0 ? v : 40;
    e.target.value = s.simDailyLimit;
    $root.find('#we-api-limit').val(s.simDailyLimit);
    syncDeepOptsUi();
    persistSettings();
    paintProvider();
    paintSim();
  });

  $root.find('#we-sim-run').on('click', async () => {
    if (simRunning) { $simOut.text('已有后台推演正在运行中，请稍候…'); return; }
    const provider = buildProvider(c,true);
    if (!provider.isConfigured()) { $simOut.text('副 API 未配置：世界推进需要副 API（不会改用主线）。'); return; }
    const state = loadChatState();
    const store = chatStore();
    if (!state || !store) { $simOut.text('当前聊天还没有图谱。'); return; }
    const today = todayKey();
    if (s.simDailyDate !== today) { s.simDailyDate = today; s.simDailyCount = 0; }
    const remaining = c.budgetLeft(s.simDailyCount, s.simDailyLimit);
    if (remaining <= 0) { $simOut.text(`今日副 API 额度已用完（${s.simDailyCount}/${s.simDailyLimit}）。`); return; }

    simRunning = true;
    const $runBtn = $root.find('#we-sim-run').prop('disabled', true);
    const ctx2 = ctxInfo();
    const floor = (ctx2?.chat?.length || 1) - 1;
    const scene = guessScenePlace(state);
    const curPlaceName = state.places?.find(p => p.id === scene)?.name || '';
    try {
      const draft=cloneGraph(state);
      const r = await executeWorldAdvance({
        c, provider, state:draft, chat: ctx2?.chat || [], floor, remaining, curPlaceName,
        onProgress: msg => { $simOut.text(String(msg || '推演中…')); },
      });
      if (!provider.valid() || chatStore()!==store) return;
      if (r.skipped) {
        $simOut.html(`<div class="we-warn">${escHtml(r.skipped)}</div>`);
        return;
      }
      const callsUsed = provider.meter.run.calls;
      if (r.ok) {
        Object.assign(state,draft);
        store.simLastTurn = floor;
        store.simLastScene = scene || '';
        setChatSummary(r.summary); saveChatState(state, chatLastGraph());
        const usedDepth = r.downgradedFrom ? 'standard' : (r.depth || s.simDepth);
        s.simLastResult = {
          at: stamp(), ok: true, depth: usedDepth,
          downgradeReason: r.downgradeReason || '',
          warmupAdded: r.warmupAdded || [],
          callsUsed,
          events: (r.events || []).length, dropped: (r.dropped || []).length,
          moves: (r.moves || []).length, spreads: (r.spreads || []).length,
          interactions: (r.interactions || []).length,
          entryCuesAdded: Number(r.entryCuesAdded) || 0,
          macroRan: Boolean(r.macroCallsUsed),
          arcsCreated: r.arcsChanged?.created || 0, arcsUpdated: r.arcsChanged?.updated || 0,
          compacted: !!r.compacted,
          summary: r.summary, elapsedMs: r.elapsedMs, model: r.model,
          applied: r.applied, candidates: r.candidateNames || [], reasons: 'manual',
        };
        store.lastSimReport=s.simLastResult;
      } else {
        s.simLastResult = { at: stamp(), ok: false, error: r.error, callsUsed };
      }
    } catch (e) {
      if (!provider.valid()) return;
      if (chatStore()===store && store.state===state) saveChatState(state,store.lastGraph);
      s.simLastResult = { at: stamp(), ok: false, callsUsed:provider.meter.run.calls, error: String(e?.message || e) };
    } finally {
      simRunning = false;
      if(provider.valid() && store.state===state){store.lastSimReport=s.simLastResult;saveChatState(state,store.lastGraph)}
      c.logger?.info('simulate','手动推进结束',{reason:'manual',cycle:store.cadence?.cycle||0,...provider.meter.run});
      $runBtn.prop('disabled', false);
    }
    syncDeepOptsUi();
    persistSettings();
    paintSim(); paintArcs(); paintMacro(); paintStatus(); paintProvider(); paintLog(); paintBrowser(); paintWbDict(false);
  });

  $root.find('#we-sim-purge-protag').on('click', () => {
    const state = loadChatState();
    if (!state) { $simOut.html('<div class="we-empty">当前聊天还没有图谱。</div>'); return; }
    const stat = c.purgeProtagonistSimFacts?.(state, currentUserName(), { includeSameFloorPresent: true })
      || { removedFacts: 0, removedGrants: 0, remainingSimFacts: 0, keptMainFacts: state.facts.length };
    saveChatState(state, chatLastGraph());
    paintSim(); paintArcs(); paintStatus(); paintBrowser();
    $simOut.html(`<div class="we-chip we-chip-ok">已清理误推主角/在场事件 ${stat.removedFacts} 条（关联边 -${stat.removedGrants}｜保留主线 ${stat.keptMainFacts} 条与合法暗线 ${stat.remainingSimFacts} 条）</div>`);
  });

  $root.find('#we-sim-clear').on('click', () => {
    const state = loadChatState();
    if (!state) { $simOut.html('<div class="we-empty">当前聊天还没有图谱。</div>'); return; }
    const before = state.facts.length;
    const simIds = new Set(state.facts.filter(f => f.origin === 'sim').map(f => f.id));
    state.facts = state.facts.filter(f => f.origin !== 'sim');
    state.grants = state.grants.filter(g => !simIds.has(g.factId));
    state.publicRipples = [];
    state.entryCues = [];
    state.lastCompactedFactCount = 0;
    saveChatState(state, chatLastGraph());
    paintSim(); paintArcs(); paintStatus(); paintBrowser();
    $simOut.html(`<div class="we-chip we-chip-ok">已清除推演事实 ${before - state.facts.length} 条</div>`);
  });

  paintSim();
  paintArcs();

  // ── 宏观大世界事件面板 ──
  const $macroList = $root.find('#we-macro-list');
  const $macroCount = $root.find('#we-macro-count');
  const $macroOut = $root.find('#we-macro-out');
  const paintMacro = () => {
    const st = activeState();
    if (!st) {
      $macroCount.text('0/4');
      $macroOut.text('（当前聊天还没有图谱）');
      $macroList.html('<div class="we-empty">（当前还没有图谱）</div>');
      return;
    }
    const mw = c.ensureMacroWorld?.(st) || { events: [], chronicle: [], simRunsSinceMacro: 0 };
    const every = Math.max(1, Number(s.macroEverySimRuns) || 2);
    $macroCount.text(`${mw.events.length}/4`);
    $macroOut.text(s.macroEnabled === false
      ? '宏观大世界引擎已关闭（不会自动联动）。'
      : `已累计推进 ${mw.simRunsSinceMacro || 0}/${every} 次，共运行 ${mw.totalRuns || 0} 次宏观推演；满 ${mw.events.length}/4 上限；遗漏不自动结算。`);

    const activeHtml = mw.events.map(ev => {
      const visChip = ev.isPublic === false
        ? '<span class="we-chip we-chip-secret">暗流·仅露征兆</span>'
        : '<span class="we-chip we-chip-ok">公开大势</span>';
      const omenHtml = ev.publicOmen ? `<div class="we-item-sub">外界征兆：${escHtml(ev.publicOmen)}</div>` : '';
      const missHtml = ev.missedOutcome ? `<div class="we-item-sub">超期默认：${escHtml(ev.missedOutcome)}</div>` : '';
      return `<div class="we-arc-item">
        <div class="we-arc-head">
          <strong>${escHtml(ev.title)}</strong>
          <span class="we-chip">${escHtml(ev.category || 'macro')} · ${escHtml(ev.region || '外界')}</span>
          <span class="we-chip">阶段 ${Number(ev.stage) || 1}/${Number(ev.maxStage) || 3}</span>
          ${visChip}
        </div>
        <div class="we-item-body">${escHtml(ev.summary)}</div>
        ${omenHtml}${missHtml}
        <div class="we-arc-actions">
          <button type="button" class="menu_button menu_button_small we-macro-act" data-act="resolve" data-macro-id="${escHtml(ev.id)}">结算落幕</button>
          <button type="button" class="menu_button menu_button_small we-btn-danger we-macro-act" data-act="del" data-macro-id="${escHtml(ev.id)}">移除</button>
        </div>
      </div>`;
    }).join('');

    const chronHtml = (mw.chronicle || []).slice(-3).reverse().map(ch =>
      `<div class="we-ripple-item"><span class="we-chip">${ch.status === 'missed' ? '既成事实' : '世界落幕'}</span><span>${escHtml(ch.outcome)}</span></div>`
    ).join('');

    if (!activeHtml && !chronHtml) {
      $macroList.html('<div class="we-empty">（当前暂无宏观事件：开启后每 2 次世界推进自动演化）</div>');
    } else {
      $macroList.html(`${activeHtml}${chronHtml ? `<div class="we-ripple-strip" style="margin-top:6px">${chronHtml}</div>` : ''}`);
    }
  };
  paintMacro();

  $macroList.on('click', '.we-macro-act', e => {
    const st = activeState();
    if (!st) return;
    const btn = e.currentTarget;
    const act = btn?.dataset?.act;
    const id = btn?.dataset?.macroId;
    if (!id) return;
    if (act === 'resolve') c.setMacroEventStatus?.(st, id, 'resolved');
    else if (act === 'del') c.removeMacroEvent?.(st, id);
    if (loadChatState()) saveChatState(st, chatLastGraph());
    else persistSettings();
    paintMacro();
  });

  $root.find('#we-macro-run').on('click', async () => {
    if (simRunning) { $macroOut.text('已有推进任务运行中，请稍候…'); return; }
    const provider = buildProvider(c,true);
    if (!provider.isConfigured()) { $macroOut.text('副 API 未配置：宏观事件引擎需要副 API。'); return; }
    const st = cloneGraph(loadChatState());
    if (!st) { $macroOut.text('当前聊天还没有图谱。'); return; }
    const today = todayKey();
    if (s.simDailyDate !== today) { s.simDailyDate = today; s.simDailyCount = 0; }
    if (c.budgetLeft(s.simDailyCount, s.simDailyLimit) < 1) {
      $macroOut.text('今日副 API 额度已用完。');
      return;
    }
    simRunning = true;
    const $btn = $root.find('#we-macro-run').prop('disabled', true);
    $macroOut.text('正在抽取命运签并推演宏观世界局势…');
    try {
      const ctx2 = ctxInfo();
      const floor = Math.max(0, (ctx2?.chat?.length || 1) - 1);
      const books = await collectCurrentWorldbooks(c);
      const customStoryTags = parseCustomStoryTags(s);
      const customExcludeTags = parseCustomExcludeTags(s);
      const promptOnlyRegexes = collectPromptOnlyRegexes(s);
      const turnDigest = (c.recentTurns?.(ctx2?.chat || [], 2, { customStoryTags, customExcludeTags, promptOnlyRegexes }) || [])
        .map(t => t.text || '').join('\n');
      if(!provider.valid())return;
      const pref=c.preferences(chatStore());
      const env=c.environment(books,ctx2.chat,pref);
      c.remember(st,floor);
      c.wrapPolicy(provider,st,c.policyContext(st,pref,env,[],currentUserName()),floor,false);
      const mr = await c.runMacroWorldAdvance({
        state: st, books, chatText: turnDigest, floor, provider,
        customPrompt: s.simCustomPrompt,
        fateOmenEnabled: s.macroFateOmenEnabled !== false,
      });
      if (!provider.valid()) return;
      if (mr.ok) {
        saveChatState(st, chatLastGraph());
        $macroOut.text(`完成！本轮命运签「${mr.omen?.title || '无'}」｜0调用设定摘要 ${mr.loreChars} 字｜新增${mr.applied.added} 更新${mr.applied.updated} 完结${mr.applied.resolved} 待确认事件保留`);
      } else {
        $macroOut.text(`宏观推演失败：${mr.error || '未知'}`);
      }
    } catch (e) {
      $macroOut.text(`宏观推演异常：${String(e?.message || e)}`);
    } finally {
      simRunning = false;
      $btn.prop('disabled', false);
      persistSettings();
      paintMacro(); paintSim(); paintProvider();
    }
  });

  $root.find('#we-macro-clear').on('click', () => {
    const st = loadChatState();
    if (!st) return;
    c.clearMacroWorld?.(st);
    saveChatState(st, chatLastGraph());
    paintMacro();
    $macroOut.text('已清空当前聊天的宏观大世界事件与纪要。');
  });

  // ── 推演提示词查看与补充要求 ──
  const $promptStep = $root.find('#we-prompt-step');
  const $promptView = $root.find('#we-prompt-view');
  const $promptCustom = $root.find('#we-sim-custom-prompt');
  $promptCustom.val(s.simCustomPrompt || '');
  const paintPromptPreview = () => {
    const step = String($promptStep.val() || 'director');
    let txt = '';
    if (step === 'macroWorld') {
      txt = c.previewMacroPrompt ? c.previewMacroPrompt({ customPrompt: $promptCustom.val() || '' }) : '';
    } else {
      txt = c.previewSimPrompt ? c.previewSimPrompt(step, $promptCustom.val() || '') : '';
    }
    $promptView.text(txt || '（不可用）');
  };
  paintPromptPreview();
  $promptStep.on('change', paintPromptPreview);
  $promptCustom.on('input', paintPromptPreview);
  $root.find('#we-prompt-save').on('click', () => {
    s.simCustomPrompt = String($promptCustom.val() || '').trim().slice(0, c.MAX_CUSTOM_PROMPT_CHARS || 400);
    $promptCustom.val(s.simCustomPrompt);
    persistSettings();
    paintPromptPreview();
    if (typeof toastr !== 'undefined') toastr.success(s.simCustomPrompt ? '已保存自定义附加推演要求' : '已保存（当前使用纯默认提示词）');
  });
  $root.find('#we-prompt-reset').on('click', () => {
    s.simCustomPrompt = '';
    $promptCustom.val('');
    persistSettings();
    paintPromptPreview();
    if (typeof toastr !== 'undefined') toastr.info('已还原为纯默认推演提示词');
  });

  // ── 一键套用安全推荐配置（老用户升级对齐用，不碰副 API 与图谱）──
  const syncControlsFromSettings = () => {
    $root.find('#we-autograph').prop('checked', s.autoGraph);
    $root.find('#we-strip-extra').prop('checked', s.stripDeltaToExtra);
    $root.find('#we-enabled').prop('checked', s.interceptorEnabled);
    $root.find('#we-apply').prop('checked', s.apply);
    syncWarn();
    $root.find('#we-onlysystem').prop('checked', s.onlySystem);
    $root.find('#we-tagged-only').prop('checked', s.maskTaggedOnly);
    $root.find('#we-floors').prop('checked', s.maskAbsentFloors);
    $root.find('#we-include-user').prop('checked', s.includeUserInPresent);
    $root.find('#we-sim').prop('checked', s.simEnabled);
    $root.find('#we-scene-echo').prop('checked', s.sceneEchoInject);
    $root.find('#we-wb-dict-enabled').prop('checked', s.wbDictEnabled !== false);
    $root.find('#we-wb-auto-activate').prop('checked', s.wbAutoActivateMentioned !== false);
    $root.find('#we-sim-depth').val(['lite', 'deep'].includes(s.simDepth) ? s.simDepth : 'standard');
    $root.find('#we-sim-recent-floors').val(['2', '4', '6', '8'].includes(String(s.simRecentFloors)) ? String(s.simRecentFloors) : '4');
    $root.find('#we-echo-density').val(['compact', 'standard', 'detailed'].includes(s.echoDensity) ? s.echoDensity : 'standard');
    $root.find('#we-custom-exclude-tags').val(s.customExcludeTags || '');
    $root.find('#we-use-promptonly-regex').prop('checked', s.usePromptOnlyRegex !== false);
    $root.find('#we-macro-enabled').prop('checked', s.macroEnabled !== false);
    $root.find('#we-macro-omen').prop('checked', s.macroFateOmenEnabled !== false);
    $root.find('#we-macro-every').val(Math.max(1, Math.min(6, Number(s.macroEverySimRuns) || 2)));
    $root.find('#we-sim-deep-actors').val(Math.max(2, Math.min(6, Number(s.simDeepActors) || 3)));
    $root.find('#we-sim-deep-events').val(Math.max(1, Math.min(3, Number(s.simDeepEventsPerActor) || 1)));
    $root.find('#we-sim-allow-warmup').prop('checked', c.preferences(chatStore()||{}).warm);
    syncDeepOptsUi();
    $root.find('#we-feed').prop('checked', s.worldFeedInject);
    $root.find('#we-feed-omni').prop('checked', s.worldFeedOmniscient);
    $root.find('#we-bridge-mode').val(s.bridgeMode);
    $root.find('#we-bridge-yield-delta').prop('checked', s.bridgeYieldDelta);
    $root.find('#we-bridge-parse-haro').prop('checked', s.bridgeParseHaroDelta);
    $root.find('#we-bridge-yield-floor').prop('checked', s.bridgeYieldFloorMask);
    $root.find('#we-bridge-skip-prompts').prop('checked', s.bridgeSkipHaroPrompts);
  };
  const recommended={autoGraph:true,stripDeltaToExtra:true,interceptorEnabled:true,apply:true,
    onlySystem:true,maskTaggedOnly:true,maskAbsentFloors:true,includeUserInPresent:false,
    worldFeedOmniscient:false,usePromptOnlyRegex:true};
  let undoSafety=null;
  $root.find('#we-undo-safe').on('click',()=>{
    if (!undoSafety) return;
    Object.assign(s,undoSafety);undoSafety=null;
    $root.find('#we-undo-safe').prop('disabled',true);
    syncControlsFromSettings(); persistSettings(); paintBridge(); paintStatus(); updateChrome();
  });
  $root.find('#we-apply-recommended').on('click', () => {
    const changed=Object.keys(recommended).filter(k=>s[k]!==recommended[k]);
    if(changed.length){
      undoSafety=Object.fromEntries(changed.map(k=>[k,s[k]]));
      $root.find('#we-undo-safe').prop('disabled',false);
      Object.assign(s,recommended);
    }
    syncControlsFromSettings();
    persistSettings();
    paintBridge();
    paintStatus();
    updateChrome();
    if (typeof toastr !== 'undefined') toastr.success('已套用安全推荐配置（副 API、图谱与暗线均保留不动）');
  });

  // ── 哈罗记忆库桥接 ──
  const $bridgeOut = $root.find('#we-bridge-out');
  $root.find('#we-bridge-mode').val(['auto', 'manual', 'off'].includes(s.bridgeMode) ? s.bridgeMode : 'auto');
  $root.find('#we-bridge-yield-delta').prop('checked', s.bridgeYieldDelta);
  $root.find('#we-bridge-parse-haro').prop('checked', s.bridgeParseHaroDelta);
  $root.find('#we-bridge-yield-floor').prop('checked', s.bridgeYieldFloorMask);
  $root.find('#we-bridge-skip-prompts').prop('checked', s.bridgeSkipHaroPrompts);

  const regexSummaryText = () => {
    const es = extensionSettings();
    const list = Array.isArray(es?.regex) ? es.regex : [];
    const ownDelta = list.find(r => r?.id === DELTA_REGEX_ID);
    const ownHaro = list.find(r => r?.id === HARO_REGEX_ID);
    const otherHaro = list.find(r => r && r.id !== HARO_REGEX_ID && !r.disabled && typeof r.findRegex === 'string' && r.findRegex.includes('ta_graph_delta'));
    const dStr = ownDelta ? (ownDelta.disabled ? '已停用' : '已启用') : '未注册';
    const hStr = otherHaro ? '由原版哈罗接管' : (ownHaro ? (ownHaro.disabled ? '已停用' : '世界引擎兜底中') : '未注册');
    return `<ep_delta> ${dStr} ｜ <ta_graph_delta> ${hStr}`;
  };

  const paintBridge = () => {
    const { env, policy } = currentBridgeContext(c);
    const installTxt = env.installed
      ? (env.enabled ? '已安装且当前启用' : '已安装（当前已关闭）')
      : (env.hasLegacySettings ? '未加载（仅检测到历史残留配置，已自动忽略）' : '未在当前酒馆检测到');
    const modeTxt = policy.coopActive
      ? '协作运行中（让渡 <ep_delta> 与近楼改写，兼读 <ta_graph_delta>，并放行哈罗记忆块）'
      : (policy.mode === 'off' ? '桥接已关闭' : '独立运行（支持手动同步与 .json 互导）');
    const snapTxt = env.hasBackup
      ? `角色 ${env.backupStats.npcs} / 事件 ${env.backupStats.events} / 事实 ${env.backupStats.facts} / 认知边 ${env.backupStats.edges}`
      : '当前聊天暂无哈罗后端快照';
    const rows = [
      ['原版哈罗状态', installTxt],
      ['当前协作策略', modeTxt],
      ['当前聊天快照', snapTxt],
      ['显示隐藏正则', regexSummaryText()],
    ];
    $root.find('#we-bridge-status').html(rows.map(([k, v]) =>
      `<div class="we-kv-row"><span class="we-kv-k">${escHtml(k)}</span><span class="we-kv-v">${escHtml(v)}</span></div>`,
    ).join(''));

    const bbEnv = c.detectBaiBaiEnvironment?.({ globalObj: globalThis }) || { installed: false };
    const bbInstallTxt = bbEnv.installed
      ? `已检测到 ST-BaiBai-Book ${bbEnv.pluginVersion ? 'v' + bbEnv.pluginVersion : ''}（API v${bbEnv.apiVersion || 1}）`
      : '未在当前酒馆检测到（若已安装，请刷新后点重新探测）';
    const bbDataTxt = bbEnv.installed
      ? `NPC ${bbEnv.npcsCount} ｜ 场景 ${bbEnv.scenesCount} ｜ 历史摘录 ${bbEnv.historyNodesCount} 节点`
      : '—';
    const bbRows = [
      ['柏宝书检测', bbInstallTxt],
      ['记忆简报防全知', '已自动接管（自动识别〔记忆系统私密简报｜仅你可见〕，仅遮罩正文不破坏协议外壳，跳过时间标签提示）'],
      ['后台摘要放行', '已开启（自动剥离 <bbs_*> 标签并 100% 透明放行柏宝书后台摘要/压缩请求）'],
      ['当前聊天数据', bbDataTxt],
    ];
    $root.find('#we-baibai-status').html(bbRows.map(([k, v]) =>
      `<div class="we-kv-row"><span class="we-kv-k">${escHtml(k)}</span><span class="we-kv-v">${escHtml(v)}</span></div>`,
    ).join(''));
    $root.find('#we-baibai-sync').prop('disabled', !bbEnv.installed);
  };

  $root.find('#we-baibai-sync').on('click', () => {
    const $bbOut = $root.find('#we-baibai-out');
    const ctx2 = ctxInfo();
    if (!ctx2?.chatMetadata) {
      $bbOut.text('没有打开的聊天：请先进入具体聊天再同步。');
      return;
    }
    let snap = null;
    try { snap = globalThis.STBaiBaiBook?.getSnapshot?.() || null; } catch { snap = null; }
    if (!snap) {
      $bbOut.text('未获取到柏宝书（ST-BaiBai-Book）快照，请确认柏宝书已启用且当前聊天已初始化。');
      return;
    }
    const st = loadChatState() || c.emptyState();
    const floor = Math.max(0, (Array.isArray(ctx2.chat) ? ctx2.chat.length : 1) - 1);
    const res = c.syncBaiBaiSnapshotToState(st, snap, { floor });
    if (!res.ok) {
      $bbOut.text('同步失败：' + (res.error || '未知原因'));
      return;
    }
    saveChatState(st, chatLastGraph());
    fillSpeakers(st);
    paintBrowser();
    paintStatus();
    paintArcs();
    paintBridge();
    try { renderBackfillPlanSummary(); } catch { /* ignore */ }
    $bbOut.text(`✅ 已 0 调用同步柏宝书当前快照：\n  新增角色 +${res.actorsAdded}（补全已有角色 ${res.actorsUpdated}）｜ 新增地点 +${res.placesAdded}｜ 跳过 ${res.skipped}`);
    if (log) log.info('bridge', '从柏宝书快照同步人物与场景', res);
  });

  $root.find('#we-bridge-refresh').on('click', () => { paintBridge(); paintStatus(); updateChrome(); });
  $root.find('#we-bridge-mode').on('change', e => {
    const v = String(e.target.value || 'auto');
    s.bridgeMode = (v === 'manual' || v === 'off') ? v : 'auto';
    persistSettings();
    paintBridge(); paintStatus(); updateChrome();
  });
  $root.find('#we-bridge-yield-delta').on('change', e => { s.bridgeYieldDelta = e.target.checked; persistSettings(); paintBridge(); paintStatus(); });
  $root.find('#we-bridge-parse-haro').on('change', e => { s.bridgeParseHaroDelta = e.target.checked; persistSettings(); paintBridge(); });
  $root.find('#we-bridge-yield-floor').on('change', e => { s.bridgeYieldFloorMask = e.target.checked; persistSettings(); paintBridge(); });
  $root.find('#we-bridge-skip-prompts').on('change', e => { s.bridgeSkipHaroPrompts = e.target.checked; persistSettings(); paintBridge(); });

  $root.find('#we-bridge-fix-regex').on('click', () => {
    const r = ensureDeltaRegex({ force: true });
    paintBridge();
    $bridgeOut.text(`隐藏正则检查完成：\n  <ep_delta>: ${r.delta}\n  <ta_graph_delta>/<graph_op>: ${r.haro}`);
  });

  $root.find('#we-bridge-sync-now').on('click', async () => {
    const ctx2 = ctxInfo();
    if (!ctx2?.chatMetadata) { $bridgeOut.text('没有打开的聊天：请先进入具体聊天再同步。'); return; }
    $bridgeOut.text('正在探测并同步哈罗图谱…');
    try {
      let snap = ctx2.chatMetadata[c.HARO_BACKUP_KEY] || null;
      let srcName = 'chatMetadata 后端快照';
      if (!snap && ctx2.chatId && c.readHaroIndexedDbSnapshot) {
        const current=bindAdvance();
      snap = await c.readHaroIndexedDbSnapshot(ctx2.chatId, { uid: ctx2.chatMetadata.epistemic_graph_uid || null });
      if (!current()) return;
        srcName = '浏览器本地 IndexedDB';
      }
      if (!snap) {
        $bridgeOut.text('当前聊天里没有找到哈罗记忆库快照（可以先在哈罗里建一轮图或保存一次，或直接用下方「导入哈罗 .json 备份」）。');
        return;
      }
      const st = loadChatState() || c.emptyState();
      const res = c.mergeHaroSnapshotIntoState(st, snap);
      if (!res.ok) { $bridgeOut.text('同步失败：' + (res.error || '未知格式')); return; }
      saveChatState(st, chatLastGraph());
      fillSpeakers(st); paintBrowser(); paintStatus(); paintArcs(); paintBridge();
      $bridgeOut.text(`✅ 已从 ${srcName} 同步：\n  新增角色 +${res.actorsAdded}｜地点 +${res.placesAdded}｜事实 +${res.factsAdded}｜认知边 +${res.grantsAdded}（跳过重复 ${res.skipped}）`);
      if (log) log.info('bridge', '从哈罗快照同步图谱', res);
    } catch (e) {
      $bridgeOut.text('❌ 同步异常：' + (e?.message || e));
    }
  });

  $root.find('#we-bridge-import-btn').on('click', () => {
    $root.find('#we-bridge-import-file').trigger('click');
  });
  $root.find('#we-bridge-import-file').on('change', async e => {
    const file = e.target?.files?.[0];
    e.target.value = '';
    if (!file) return;
    const ctx2 = ctxInfo();
    if (!ctx2?.chatMetadata) { $bridgeOut.text('没有打开的聊天：请先进入具体聊天再导入。'); return; }
    try {
      const current=bindAdvance();
      const text = await file.text();
      if (!current()) return;
      const st = loadChatState() || c.emptyState();
      const res = c.mergeHaroSnapshotIntoState(st, text);
      if (!res.ok) { $bridgeOut.text('导入失败：' + (res.error || '文件格式不匹配')); return; }
      saveChatState(st, chatLastGraph());
      fillSpeakers(st); paintBrowser(); paintStatus(); paintArcs(); paintBridge();
      $bridgeOut.text(`✅ 已导入「${file.name}」（${res.format}）：\n  新增角色 +${res.actorsAdded}｜地点 +${res.placesAdded}｜事实 +${res.factsAdded}｜认知边 +${res.grantsAdded}（跳过重复 ${res.skipped}）`);
    } catch (err) {
      $bridgeOut.text('❌ 读取或解析失败：' + (err?.message || err));
    }
  });

  const downloadHaroExport = (onlySim) => {
    const st = activeState();
    if (!st) { $bridgeOut.text('当前图谱为空，无可导出内容。'); return; }
    const exp = c.exportStateToHaroJson(st, { onlySim });
    if (!exp.stats.facts && onlySim) {
      $bridgeOut.text('当前还没有后台推演（origin="sim"）产生的新事实，已取消空导出。');
      return;
    }
    const blob = new Blob([exp.json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `world-engine-to-haro-${onlySim ? 'sim' : 'full'}-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    $bridgeOut.text(`✅ 已导出哈罗兼容 .json（${onlySim ? '仅后台推演' : '全量图谱'}）：\n  角色 ${exp.stats.npcs}｜事件 ${exp.stats.events}｜事实 ${exp.stats.facts}｜认知边 ${exp.stats.grants}\n  可在「哈罗记忆库 → 记忆中心 → 设置与备份 → 导入 JSON」直接无损合并。`);
  };
  $root.find('#we-bridge-export-all').on('click', () => downloadHaroExport(false));
  $root.find('#we-bridge-export-sim').on('click', () => downloadHaroExport(true));

  paintBridge();
  paintStatus();

  $root.find('#we-stats').on('click', () => {
    const st = activeState();
    const $statsOut = $root.find('#we-graph-out');
    if (!st) { $statsOut.text('图谱为空。'); return; }
    const src = loadChatState() ? '当前聊天' : '测试场景';
    $statsOut.text([
      `来源：${src}`,
      `角色 ${st.actors.length}｜地点 ${st.places.length}`,
      `事实 ${st.facts.length}｜认知边 ${st.grants.length}`,
      `事实来源：${JSON.stringify(st.facts.reduce((acc, f) => { acc[f.origin || '?'] = (acc[f.origin || '?'] || 0) + 1; return acc; }, {}))}`,
    ].join('\n'));
  });

  $speaker.on('change', () => { s.speaker = String($speaker.val() || ''); persistSettings(); });
  $memo.on('input', () => { s.memo = String($memo.val() || ''); persistSettings(); });
  $root.find('#we-refresh').on('click', () => { paintReport(); paintGraphReport(); });

  $root.find('#we-preview-fill-real').on('click', () => {
    const st = activeState();
    const sample = buildSampleMemoFromState(st);
    if (!sample) {
      $previewOut.html('<div class="we-warn">当前图谱还没有事实记录，先跑一轮剧情建图或推演后再抽样。</div>');
      return;
    }
    $memo.val(sample);
    s.memo = sample;
    persistSettings();
    $root.find('#we-preview').trigger('click');
  });

  $root.find('#we-preview').on('click', async () => {
    try {
      const st = previewFixture || activeState();
      if (!st) { $previewOut.html('<div class="we-warn">请先载入测试场景或建立图谱。</div>'); return; }
      const c = await loadCore();
      const actorId = String($speaker.val() || s.speaker || '');
      if (!actorId) { $previewOut.html('<div class="we-warn">请选择预览角色。</div>'); return; }
      const res = c.maskText(st, $memo.val() || '', actorId);
      const name = st.actors.find(a => a.id === actorId)?.name || actorId;
      const highlighted = escHtml(res.text).replace(/〔未获知〕/g, '<span class="we-mask-chip">〔未获知〕</span>');
      const maskedHtml = res.masked.length
        ? res.masked.map(m => `<div class="we-masked-quote">${escHtml(String(m.sentence).trim())} ${m.blockedBy.map(id => `<span class="we-chip">${escHtml(id)}</span>`).join('')}</div>`).join('')
        : '<div class="we-chip we-chip-ok">该角色可看到全部句子，没有被遮蔽内容</div>';
      $previewOut.html(`
        <div class="we-report-head">
          <span class="we-chip we-chip-accent">${escHtml(name)} 的视角</span>
          <span class="we-chip ${res.masked.length ? 'we-chip-warn' : 'we-chip-ok'}">被遮 ${res.masked.length} 句</span>
        </div>
        <div class="we-item-body">${highlighted || '<span class="we-empty">（空文本）</span>'}</div>
        ${maskedHtml}
      `);
    } catch (e) { $previewOut.html(`<div class="we-warn">预览失败：${escHtml(e.message)}</div>`); }
  });

  renderPolicy();
  return $root;
}

/* ───────── 事件订阅 ───────── */

let hooksInstalled = false;
function installHooks() {
  if (hooksInstalled) return;
  const ctx = ctxInfo();
  const es = ctx?.eventSource;
  const et = ctx?.eventTypes;
  if (!es?.on || !et?.MESSAGE_RECEIVED) return;

  initCadence();
  es.on(et.MESSAGE_RECEIVED, onStoryReceived);
  if (et.CHAT_COMPLETION_PROMPT_READY) es.on(et.CHAT_COMPLETION_PROMPT_READY, onChatCompletionPromptReady);
  if (et.MESSAGE_DELETED) es.on(et.MESSAGE_DELETED, onMessagesDeleted);
  if (et.MESSAGE_SWIPED) es.on(et.MESSAGE_SWIPED, onMessageSwipedOrEdited);
  if (et.MESSAGE_EDITED) es.on(et.MESSAGE_EDITED, onMessageSwipedOrEdited);
  if (et.CHAT_CHANGED) {
    es.on(et.CHAT_CHANGED, async () => {
      simulationEpoch++;
      lastTurnWasNonStory=false;
      const current=settings();
      previewFixture=null;
      current.simLastResult=chatStore()?.lastSimReport||null;current.simLastSkip=null;
      current.lastGraph=chatStore()?.lastGraph||null;
      initCadence();
      wbDictCache = { key: '', dict: null, sources: [] };
      try {
        const currentChat=bindAdvance();
        const c = await loadCore();
        if (!currentChat()) return;
        const ctx2 = ctxInfo();
        const { env, policy } = currentBridgeContext(c);
        if (policy.coopActive && ctx2?.chatMetadata && !loadChatState() && env.hasBackup) {
          const snap = ctx2.chatMetadata[c.HARO_BACKUP_KEY];
          const st = c.emptyState();
          const res = c.mergeHaroSnapshotIntoState(st, snap);
          if (res.ok && res.factsAdded > 0) {
            saveChatState(st, null);
            c.logger?.info('bridge', '切换聊天时自动同步哈罗快照', res);
          }
        }
      } catch { /* ignore */ }
      try { refs?.refresh?.(); refs?.refreshBooks?.(); updateChrome(); } catch { /* ignore */ }
    });
  }
  hooksInstalled = true;
  console.log('[世界引擎] 全链路钩子已安装');
}

/* ───────── UI：悬浮球 + 面板（惰性构建）───────── */

let uiBall = null;
let uiPanel = null;
let contentBuilt = false;
let building = false;

/** 依据当前设置刷新悬浮球状态环与面板徽章 */
function updateChrome() {
  const s = settings();
  const c = core;
  const log = s.logs || [];
  const errCount = log.filter(x => x.level === 'error').length;
  const providerReady = (() => {
    try { return c ? c.createProvider({ config: s.provider || {} }).isConfigured() : false; } catch { return false; }
  })();

  const anyOn = s.autoGraph || s.interceptorEnabled || s.simEnabled;
  let state = 'off';
  if (errCount > 0) state = 'error';
  else if (!anyOn) state = 'off';
  else if (s.simEnabled && !providerReady) state = 'warn';
  else if (s.apply) state = 'warn';
  else state = 'on';

  try { uiBall?.setState(state, errCount); } catch { /* ignore */ }

  try {
    const { policy } = currentBridgeContext(c);
    document.querySelector('.we-edge')?.classList?.toggle('we-has-update',!!showAvailable(s));
    uiPanel?.setBadges([
      ...(showAvailable(s)?[{kind:'warn',text:'新版 '+s.news.latest}]:[]),
      policy.coopActive
        ? { kind: 'on', text: '哈罗协作' }
        : { kind: s.autoGraph ? 'on' : 'off', text: s.autoGraph ? '建图' : '建图关' },
      { kind: s.apply ? 'warn' : (s.interceptorEnabled ? 'on' : 'off'), text: s.apply ? '改写中' : (s.interceptorEnabled ? '只读' : '拦截关') },
      { kind: s.simEnabled ? (providerReady ? 'on' : 'warn') : 'off', text: s.simEnabled ? (providerReady ? '推进' : '推进·无副API') : '推进关' },
    ]);
    const ctx = ctxInfo();
    const mainModel = ctx?.chatCompletionSettings?.custom_model
      || ctx?.chatCompletionSettings?.openai_model
      || ctx?.onlineStatus || '（未知）';
    const provDesc = providerReady
      ? (s.provider?.mode === 'profile'
          ? (s.provider?.profileName || '配置档')
          : (s.provider?.model || '已配置'))
      : '未配置';
    const today = todayKey();
    const used = s.simDailyDate === today ? s.simDailyCount : 0;
    uiPanel?.setFoot({
      main: mainModel,
      provider: provDesc,
      sim: `今日副API ${used}/${s.simDailyLimit}`,
      version: PLUGIN_VERSION,
    });
  } catch { /* ignore */ }
}

let mountPromise = null;
async function openPanel() {
  if (!uiPanel) {
    try { await (mountPromise || mountUi()); } catch { /* ignore */ }
  }
  if (!uiPanel) return false;
  if (!contentBuilt && !building) {
    building = true;
    try {
      const $content = await buildPanel();
      // 兼容 jQuery 对象
      const node = $content && $content.jquery ? $content[0] : $content;
      uiPanel.setContent(node);
      contentBuilt = true;
    } catch (e) {
      console.error('[世界引擎] 面板内容构建失败', e);
      bootOwner?.fail('面板构建失败'); return false;
    } finally {
      building = false;
    }
  }
  if (!contentBuilt) return false;
  uiPanel.open();
  try { updateChrome(); } catch { /* ignore */ }
}

function registerWandMenuItem() {
  try {
    const $menu = jQuery('#extensionsMenu');
    if (!$menu.length) return false;
    if (!jQuery('#we_wand_open').length) {
      const $item = jQuery(`
        <div id="we_wand_open" class="list-group-item flex-container flexGap5 interactable" title="打开世界引擎 · 知情边界面板">
          <div class="fa-solid fa-compass"></div>
          <span>世界引擎 · 知情边界</span>
        </div>
      `);
      $item.on('click', () => {
        try { openPanel(); } catch { /* ignore */ }
      });
      $menu.append($item);
    }
    return true;
  } catch {
    return false;
  }
}

async function mountUi() {
  if (uiPanel) return;
  const s = settings();
  const c = await loadCore();
  const { createBall } = await import(coreUrl('./src/ui/ball.mjs'));
  const { createPanel } = await import(coreUrl('./src/ui/panel.mjs'));

  if (!currentBoot()) throw new Error('stale boot');
  let $entry = null;
  const syncEntry = () => {
    if (!$entry) return;
    const hidden = uiBall?.isHidden?.() ?? false;
    $entry.find('.we-entry-show').toggle(hidden);
    $entry.find('.we-entry-open').toggle(!hidden);
  };

  // 无条件挂载边缘悬浮拉手（不依赖 #extensions_settings 是否存在，兼容手机与酒馆助手脚本版）
  uiBall = createBall({
    settings: s,
    onOpen: () => openPanel(),
    onHide: () => { syncEntry(); },
    onSettingsChange: () => { try { ctxInfo()?.saveSettingsDebounced?.(); } catch { /* ignore */ } },
  });
  uiBall.mount();

  // 扩展设置里的紧凑入口
  const $mount = jQuery('#extensions_settings');
  if ($mount.length && !$mount.find('.we-entry').length) {
    $entry = jQuery(`
      <div class="we-entry we-root">
        <span class="we-seal" aria-hidden="true"><span class="we-seal-char">境</span><svg class="we-seal-svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18"/></svg></span>
        <span class="we-entry-title">世界引擎</span>
        <span class="we-entry-badges"></span>
        <span class="we-spacer"></span>
        <button class="menu_button menu_button_small we-entry-open">打开面板</button>
        <button class="menu_button menu_button_small we-entry-show" style="display:none">显示悬浮球</button>
      </div>
    `);
    $entry.attr('data-we-theme', s.theme || 'classical-ink');
    $mount.append($entry);
    $entry.find('.we-entry-open').on('click', () => openPanel());
    $entry.find('.we-entry-show').on('click', () => { uiBall?.show(); syncEntry(); updateChrome(); });
    syncEntry();
    $entry.data('sync', syncEntry);
  }

  // 注册左下角魔棒扩展菜单入口（脚本版与原生扩展版均可见）
  if (!registerWandMenuItem()) {
    let wandTries = 0;
    const wandTimer = setInterval(() => {
      wandTries++;
      if (!currentBoot() || registerWandMenuItem() || wandTries >= 24) clearInterval(wandTimer);
    }, 500);
    wandTimer.unref?.();
  }

  uiPanel = createPanel({
    settings: s,
    onTab: () => { try { updateChrome(); } catch { /* ignore */ } },
    onSettingsChange: persistSettings,
    onThemeChange: id => {
      try { uiBall?.setTheme?.(id); } catch { /* ignore */ }
      try { $entry?.attr('data-we-theme', id); } catch { /* ignore */ }
    },
  });

  try { css(); } catch { /* ignore */ }
}

function css() { /* 样式由 manifest.css 加载 */ }

jQuery(async () => {
  if (WE_ALREADY_LOADED || !currentBoot()) {
    console.warn('[世界引擎] 已有另一份（扩展版或脚本版）在运行，本份自动跳过。');
    return;
  }
  globalThis.__WORLD_ENGINE_API__ = { version: PLUGIN_VERSION, mode: SCRIPT_MODE ? 'script' : 'extension', ready: false, mounting:true, restorePanel() {
    if (!uiPanel) return;
    for (const el of [uiPanel.overlay, uiPanel.shell]) if (el && !el.isConnected) document.body.appendChild(el);
  }, openPanel: () => openPanel() };
  try {
    mountPromise = mountUi();
    await mountPromise;
    if (!currentBoot()) return;
    if (!uiPanel?.shell || !document.querySelector('.we-shell')) throw new Error('missing panel');
    globalThis.__WORLD_ENGINE_API__.mounting=false;
    globalThis.__WORLD_ENGINE_API__.ready = true;
    ensureDeltaRegex();
    if(settings().newsRepo){
      setTimeout(()=>checkNotice(),3500);
      const timer=setInterval(()=>checkNotice(),43200000);timer.unref?.();
    }

    for (let i = 0; i < 60 && !hooksInstalled; i++) {
      installHooks();
      if (!hooksInstalled) await new Promise(r => setTimeout(r, 500));
    }
    try { updateChrome(); } catch { /* ignore */ }
  } catch (e) {
    if(!currentBoot()) return;
    globalThis.__WORLD_ENGINE_API__.mounting=false;
    bootOwner?.fail(/import|module|blob/i.test(String(e))?'依赖模块加载失败':'面板挂载失败');
    console.error('[世界引擎] 面板挂载失败', e);
  }
});
