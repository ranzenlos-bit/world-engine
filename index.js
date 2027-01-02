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
const PLUGIN_VERSION = 'v0.12.14';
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

let expectEntry = null;
let expectGenerating = false;
let expectVisit = 0;
function checkExpectEntry(visit = expectVisit) {
  if (visit !== expectVisit || !currentBoot()) return;
  void ensureExpectEntry().then(ctrl => {
    if (visit === expectVisit && currentBoot()) return ctrl?.evaluate();
  }).catch(()=>{});
}
let expectUi = null;
let expectLoadPromise = null;
async function ensureExpectEntry() {
  if (expectEntry) return expectEntry;
  if (!expectLoadPromise) {
    expectLoadPromise = (async () => {
      const [appMod, hostMod, uiMod] = await Promise.all([
        import(coreUrl('./src/core/application/expect-entry.mjs')),
        import(coreUrl('./src/core/adapters/host/expect-entry.mjs')),
        import(coreUrl('./src/ui/expect-entry.mjs')),
      ]);
      if (!currentBoot()) return null;
      expectUi = uiMod.createExpectUi();
      const hostAdapter = hostMod.createExpectHost({
        context: ctxInfo,
        bootValid: () => currentBoot() && globalThis.__WORLD_ENGINE_API__?.ready === true,
        previewing: () => !!previewFixture,
        isGenerating: () => expectGenerating,
        getTheme: () => 'obsidian-gold',
        readEngineEnabled: ctx => {
          if (nativeDisabled(ctx)) return false;
          const es = ctx?.extensionSettings?.[MODULE];
          if (!es || typeof es !== 'object') return true;
          return es.autoGraph !== false || es.interceptorEnabled !== false || es.simEnabled !== false;
        },
        openPanel: async valid => {
          if (!currentBoot() || !valid()) return;
          const ok = await openPanel(valid);
          if (ok === false || !currentBoot() || !valid()) return;
          uiPanel?.setTab?.('overview');
          expectEntry?.togglePanel(true);
        },
        focusPolicy: async valid => {
          if (!currentBoot() || !valid()) return;
          const ok = await openPanel(valid);
          if (ok === false || !currentBoot() || !valid()) return;
          uiPanel?.setTab?.('sim');
          const pol = document.getElementById('we-policy');
          if (pol) {
            uiPanel?.reveal?.(pol);
            pol.open = true;
            try { pol.scrollIntoView?.({ block: 'nearest' }); } catch { /* ignore */ }
          }
        },
      });
      expectEntry = appMod.createExpectEntry({ host: hostAdapter, ui: expectUi });
      return expectEntry;
    })().catch(() => {
      expectLoadPromise = null;
      return null;
    });
  }
  return expectLoadPromise;
}
let expectSuite = null;
let expectSuitePromise = null;
function readExpectRawReadOnly(ctx = ctxInfo()) {
  const md = ctx?.chatMetadata;
  if (!md || typeof md !== 'object' || Array.isArray(md)) return null;
  const stDesc = Object.getOwnPropertyDescriptor(md, CHAT_KEY);
  const st = stDesc && Object.hasOwn(stDesc, 'value') ? stDesc.value : null;
  if (!st || typeof st !== 'object' || Array.isArray(st)) return null;
  const exDesc = Object.getOwnPropertyDescriptor(st, 'expectations');
  const ex = exDesc && Object.hasOwn(exDesc, 'value') ? exDesc.value : null;
  return ex && typeof ex === 'object' && !Array.isArray(ex) ? ex : null;
}
async function ensureExpectSuite() {
  if (expectSuite) return expectSuite;
  if (!expectSuitePromise) {
    expectSuitePromise = (async () => {
      const [c, editApp, editHost, editUiMod, progApp, progHost, progUiMod, guideApp, guideHost, guideUiMod] = await Promise.all([
        loadCore(),
        import(coreUrl('./src/core/application/expect-edit.mjs')),
        import(coreUrl('./src/core/adapters/host/expect-edit.mjs')),
        import(coreUrl('./src/ui/expect-edit.mjs')),
        import(coreUrl('./src/core/application/expect-progress.mjs')),
        import(coreUrl('./src/core/adapters/host/expect-progress.mjs')),
        import(coreUrl('./src/ui/expect-progress.mjs')),
        import(coreUrl('./src/core/application/expect-guide.mjs')),
        import(coreUrl('./src/core/adapters/host/expect-guide.mjs')),
        import(coreUrl('./src/ui/expect-guide.mjs')),
      ]);
      if (!currentBoot()) return null;
      const progHostInst = progHost.createExpectProgressHost({
        context: ctxInfo,
        readWorld: (ctx, state) => {
          const chat = Array.isArray(ctx?.chat) ? ctx.chat : [];
          const md = ctx?.chatMetadata;
          const st = md && typeof md === 'object' ? Object.getOwnPropertyDescriptor(md, CHAT_KEY)?.value : null;
          const lp = st && typeof st === 'object' ? Object.getOwnPropertyDescriptor(st, 'livingPrefs')?.value : null;
          const cur = c.environment([], chat, lp || {});
          const boundary = state?.living?.boundary?.env;
          return cur.world === '当前世界' && boundary?.world ? boundary.world : cur.world;
        },
        readKnowledge: (state, floor) => c.knowledgeView(state, floor),
        readPlayerInfo: (ctx, state) => {
          const userName = typeof ctx?.name1 === 'string' && ctx.name1.trim() ? ctx.name1.trim() : currentUserName();
          const playerActorId = state && c.resolveActorId ? c.resolveActorId(state, userName) : null;
          const actors = Array.isArray(state?.actors) ? state.actors : [];
          const otherActorNames = actors.filter(a => a && a.id !== playerActorId && a.name && a.name !== userName).map(a => a.name);
          return { userName, playerActorId, otherActorNames };
        },
      });
      const progress = progApp.createExpectProgress({ host: progHostInst });
      const guideHostInst = guideHost.createExpectGuideHost({
        context: ctxInfo,
        readProgress: () => progress.read(),
      });
      const guide = guideApp.createExpectGuide({ host: guideHostInst });
      const editUi = editUiMod.createExpectEditUi();
      editUi.setProgressSnapshotReader(() => progress.read());
      editUi.setProgressBadgeFormatter((item, snap) => progUiMod.formatExpectProgressBadge(item, snap));
      const editHostInst = editHost.createExpectEditHost({
        normalizeExpectStore: editApp.normalizeExpectStore,
        context: ctxInfo,
        bootValid: () => currentBoot() && globalThis.__WORLD_ENGINE_API__?.ready === true,
        previewing: () => !!previewFixture,
        inspectRoute: (channel, prompt) => {
          const s = settings(), ctx = ctxInfo(), isMain = channel === 'main';
          const route = isMain ? analysisMain(ctx) : null;
          if (isMain && !route) return null;
          const cfg = c.normalizeConfig(isMain ? { mode: 'profile', profileId: 'main-chat', profileName: route.model, maxTokens: 4096 } : s.provider);
          if (!c.isConfigured(cfg)) return null;
          const output = c.resolveEffectiveMaxTokens({ cfg, maxTokens: 1024, purpose: 'world-expect-sort' });
          const bill = commands.previewCost(cfg, prompt, output);
          const profile = isMain ? null : commands.profileInputs(ctx, cfg);
          const code = JSON.stringify([isMain, cfg, isMain ? route : profile, s.activeSlot, s.simDailyLimit, s.simInputLimit, s.simTokenLimit, s.simCostLimit]);
          const label = isMain
            ? '主 API · ' + route.chat_completion_source + ' · ' + route.model
            : '副 API · ' + (cfg.mode === 'profile' ? [cfg.profileName || '已选配置档', profile?.[3]].filter(Boolean).join(' · ') : cfg.model);
          const costLabel = bill.unpriced
            ? '价格未知，可能收费' + (s.simCostLimit ? '（金额限额已开启，无法发送）' : '')
            : '估算最多 ' + (bill.cost / 1e6).toFixed(6) + ' 元 · 预留输入 ' + bill.input + ' / 输出 ' + output + ' Token';
          return { code, label, costLabel, blocked: !!(bill.unpriced && s.simCostLimit), blockedReason: '价格未知且已开启金额限额，无法发送；保留手动填写。' };
        },
        runSort: async ({ channel, prompt, purpose, valid, signal }) => {
          const provider = buildProvider(c, false, false, null, valid, signal, channel === 'main');
          try {
            const result = await requestOnce(provider, { prompt, purpose: purpose || 'world-expect-sort', maxTokens: 1024 });
            if (result?.ok && !result.incomplete) return { ok: true, text: result.text };
            return { ok: false, code: 'incomplete', error: '整理回复不完整，未改动原设置，不会自动重试。' };
          } catch (error) {
            if (!provider.meter.run.calls && error?.code === 'BUDGET_CAPACITY') {
              return { ok: false, code: 'budget', error: error.message };
            }
            return { ok: false, code: 'failed', error: error?.message || '整理请求失败，不会自动重试。' };
          } finally {
            await provider.meter.close();
          }
        },
        publish: (changes, owner) => {
          const ok = publishChanges(changes);
          if (ok && owner) revisions.set(owner, (revisions.get(owner) || 0) + 1);
          return ok;
        },
        onChanged: () => {
          progress.invalidate();
          try { expectEntry?.refreshPanel?.(); } catch { /* ignore */ }
        },
      });
      const edit = editApp.createExpectEdit({ host: editHostInst, ui: editUi });

      // Author choices are stored separately. Never normalize an outline as a goal.
      const [outlineApp,outlineUi]=await Promise.all([
        import(coreUrl('./src/core/application/outline.mjs')),
        import(coreUrl('./src/ui/outline.mjs')),
      ]);
      const outlineDigest=new WeakMap();
      const outline=outlineApp.createOutline({
        host:editHostInst,ui:outlineUi.createOutlineUi(),
        eligible:()=>!nativeDisabled()&&!previewFixture&&settings().interceptorEnabled&&settings().sceneEchoInject,
        bookList:()=>{
          if(previewFixture||nativeDisabled())return [];
          const ctx=ctxInfo(),char=ctx?.characters?.[ctx?.characterId];
          const embedded=char?.data?.character_book;
          const bound=char?.data?.extensions?.world;
          const names=ctx?.getWorldInfoNames?.();
          const named=[...new Set([bound,...(Array.isArray(names)?names:[])])].filter(n=>typeof n==='string'&&n.trim());
          return [
            ...(embedded?[{kind:'embedded',name:'',label:'当前角色卡 · 内嵌世界书'}]:[]),
            ...named.map(name=>({kind:'named',name,label:(bound===name?'当前角色卡 · ':'')+name})),
          ];
        },
        bookData:async source=>{
          if(previewFixture||nativeDisabled())return null;
          const ctx=ctxInfo();
          if(source.kind==='embedded')return ctx?.characters?.[ctx?.characterId]?.data?.character_book??null;
          if(source.kind!=='named'||typeof ctx?.loadWorldInfo!=='function')return null;
          const names=ctx.getWorldInfoNames?.();
          if(Array.isArray(names)&&!names.includes(source.name)&&ctx?.characters?.[ctx?.characterId]?.data?.extensions?.world!==source.name)return null;
          let timer;
          // A stalled host must not stall normal chat.
          try{
            const pack=await Promise.race([readNamedBook(ctx,source.name),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),1800)})]);
            return pack?.data??null;
          }finally{clearTimeout(timer)}
        },
        read:()=>peekOwn(peekChatStore(),'storyOutline'),
        put:(token,next)=>{
          if(!editHostInst.isSameScope(token)||nativeDisabled())return false;
          const owner=token.owner;
          if(owner!==undefined&&(!owner||!graphSource(owner)))return false;
          if(owner===undefined&&CHAT_KEY in token.chatMetadata)return false;
          if(!owner&&!next)return false;
          const target=owner||{state:null,lastGraph:null,summary:'',simLastTurn:-1,simLastScene:''};
          if(!owner)target.storyOutline=next;
          const changes=owner?[[target,'storyOutline',next,!next]]:[[token.chatMetadata,CHAT_KEY,target]];
          if(!publishChanges(changes))return false;
          revisions.set(target,(revisions.get(target)||0)+1);
          return true;
        },
        stage:(forPrompt=false)=>{
          const ctx=ctxInfo(),snap=progHostInst.readProgressInput(),store=peekChatStore();
          if(!snap||!ctx?.chat||!commands||previewFixture||nativeDisabled())return null;
          const raw=ctx.chat,chat=selectedHistory(raw),s=settings(),p=c.preferences({...store});
          const epoch=simulationEpoch,visit=commands.captureVisit(ctx),rev=store&&revisions.get(store);
          const {view,clockWitness}=selectedCalendar(c,outlineApp,snap,store,raw,chat,s,outlineDigest);
          if(!forPrompt){
            for(let i=chat.length-1;i>=0;i--){const row=view.selected(i);if(row){view.anchor=row;break}}
          }
          const before=forPrompt?null:raw.map(r=>[r,msgText(r),r?.swipe_id,r?.is_user,r?.is_system,r?.extra?.is_hidden]);
          const sources=()=>JSON.stringify([store?.storyEditions,store?.state?.facts,store?.state?.grants,store?.state?.actors,store?.livingPrefs,ctxInfo()?.chatMetadata?.integrity,
            clockWitness()]);
          const proof=forPrompt?null:sources();
          const state=snap.state||{actors:[],facts:[],grants:[]};
          view.blocked=text=>{
            if(p.parallel==='native')return true;
            const env=c.environment([],chat,p);
            if(c.restriction(text,{env,p,user:currentUserName(),protectedList:c.protectedNames(state,p,currentUserName()),actions:commands.actions}))return true;
            return state.facts?.some(f=>f?.isSecret&&f.content&&text.includes(f.content));
          };
          view.valid=()=>currentBoot()&&!previewFixture&&visit(ctxInfo())&&simulationEpoch===epoch&&
            store===peekChatStore()&&(!store||rev===revisions.get(store))&&
            (forPrompt||raw.length===before.length&&before.every(([r,t,k,u,sys,h],i)=>raw[i]===r&&msgText(r)===t&&r?.swipe_id===k&&
              r?.is_user===u&&r?.is_system===sys&&r?.extra?.is_hidden===h)&&proof===sources());
          return view;
        },
      });
      expectSuite = { edit, editUi, progress, guide, outline, guideUi: guideUiMod };
      return expectSuite;
    })().catch(() => {
      expectSuitePromise = null;
      return null;
    });
  }
  return expectSuitePromise;
}
let diagExportSuite = null;
let diagExportPromise = null;
async function ensureDiagExport(rootEl) {
  if (diagExportSuite) {
    if (rootEl) {
      diagExportSuite.ui.mount(rootEl, diagExportSuite.handlers);
      diagExportSuite.viewUi.mount(rootEl, diagExportSuite.viewHandlers);
    }
    return diagExportSuite;
  }
  if (!diagExportPromise) {
    diagExportPromise = (async () => {
      const [appMod, hostMod, uiMod, viewUiMod] = await Promise.all([
        import(coreUrl('./src/core/application/diag-export.mjs')),
        import(coreUrl('./src/core/adapters/host/diag-export.mjs')),
        import(coreUrl('./src/ui/diag-export.mjs')),
        import(coreUrl('./src/ui/diag-view.mjs')),
      ]);
      if (!currentBoot()) return null;
      const ui = uiMod.createDiagExportUi();
      const viewUi = viewUiMod.createDiagViewUi();
      const host = hostMod.createDiagExportHost({
        context: ctxInfo,
        readSettings: () => {
          const cur = peekSettings();
          if (!cur || !diagLogScoped) return cur;
          const allLogs = peekOwn(cur, 'logs');
          const sliced = scopedLegacyLogs(allLogs);
          return {
            interceptorEnabled: peekOwn(cur, 'interceptorEnabled'),
            apply: peekOwn(cur, 'apply'),
            autoGraph: peekOwn(cur, 'autoGraph'),
            simEnabled: peekOwn(cur, 'simEnabled'),
            oocMode: peekOwn(cur, 'oocMode'),
            simDepth: peekOwn(cur, 'simDepth'),
            simEveryTurns: peekOwn(cur, 'simEveryTurns'),
            perspectiveMode: peekOwn(cur, 'perspectiveMode'),
            provider: peekOwn(cur, 'provider'),
            bridgeMode: peekOwn(cur, 'bridgeMode'),
            lastGraph: peekOwn(cur, 'lastGraph'),
            simLastResult: peekOwn(cur, 'simLastResult'),
            simLastSkip: peekOwn(cur, 'simLastSkip'),
            tokenDay: peekOwn(cur, 'tokenDay'),
            budgetStatus: peekOwn(cur, 'budgetStatus'),
            simDailyLimit: peekOwn(cur, 'simDailyLimit'),
            simDailyCount: peekOwn(cur, 'simDailyCount'),
            simCostLimit: peekOwn(cur, 'simCostLimit'),
            logs: sliced,
          };
        },
        readState: peekChatState,
        readChatStore: peekChatStore,
        readLastGraph: graphReportForDisplay,
        readLastReport: () => {
          const rep = peekOwn(peekSettings(), 'lastReport');
          return rep && typeof rep === 'object' && !staleLastReportRefs.has(rep) ? rep : null;
        },
        readLoggerPayload: () => {
          const freshLogger = core?.logger?.scopedEntries?.() || [];
          if (freshLogger.length > 0) return freshLogger;
          const legacy = peekOwn(peekSettings(), 'logs');
          const freshLegacy = scopedLegacyLogs(legacy);
          if (freshLegacy.length > 0) return null;
          return [];
        },
        readSafeTrace: () => diagTraceSuite?.store?.exportSafeTrace?.() || null,
        readScopedTrace: () => diagTraceSuite?.store?.exportScopedView?.() || null,
        readVersion: () => PLUGIN_VERSION,
        readInstallForm: () => (SCRIPT_MODE ? 'script' : (WE_LINK_INSTALL ? 'link_extension' : 'extension')),
        getEpoch: () => simulationEpoch,
        now: () => Date.now(),
      });
      const readDetails=id=>diagTraceSuite?.store?.readDetails?.(id);
      const app = appMod.createDiagExportApp({ host, ui, viewUi, readDetails });
      const handlers = {
        onConfirm: token => { void app.confirm(token); },
        onCancel: () => { app.cancel(); },
      };
      const viewHandlers = {
        readDetails,
        onShare:(action,id)=>{
          if(!currentBoot()||!['copy_detail','export_detail'].includes(action))return;
          try {
            const view=app.openPreview(action,id);
            if(view)rootEl?.querySelector('#we-diag-preview-box')?.scrollIntoView?.({block:'nearest'});
          } catch {app.cancel()}
        },
        onSelect: opNum => { app.selectOperation(opNum); },
        onRefresh: () => { app.refreshOperations(); },
      };
      if (rootEl) {
        ui.mount(rootEl, handlers);
        viewUi.mount(rootEl, viewHandlers);
      }
      diagExportSuite = { app, ui, viewUi, host, handlers, viewHandlers };
      app.refreshOperations();
      return diagExportSuite;
    })().catch(() => {
      diagExportPromise = null;
      return null;
    });
  }
  const suite = await diagExportPromise;
  if (suite && rootEl) {
    suite.ui.mount(rootEl, suite.handlers);
    suite.viewUi.mount(rootEl, suite.viewHandlers);
  }
  return suite;
}
let diagTraceSuite = null;
let diagTracePromise = null;
let recentReceiptTrace=null;
let diagnosticTimer;
function noteDiagnostic(ticket,row){
  try {return !!ticket&&diagTraceSuite?.store?.note(ticket,row)}catch{return false}
}
function noteRule(run,stage,reason){
  noteDiagnostic(run?.traceTicket,{kind:'prompt',stage,reason});
}
function measuredRule(which){
  return ({system:'完整规则在系统或开发者消息中',assistant:'完整规则仅在助手消息中',missing:'已检查，未见完整规则'})[which]||'未核实';
}
// A visible panel can lag behind a generation. Never replace open details or
// move the reader's selection while they are examining a particular attempt.
function queueDiagnosticRefresh(){
  if(diagnosticTimer||!diagExportSuite||uiPanel?.shell?.dataset?.page!=='log')return;
  diagnosticTimer=setTimeout(()=>{
    diagnosticTimer=null;
    try{
      if(currentBoot() && uiPanel?.isOpen() && uiPanel.shell.dataset.page==='log' &&
         !uiPanel.shell.querySelector('#we-diag-context[open],#we-diag-op-details[open]'))diagExportSuite?.app?.refreshOperations();
    }catch{}
  },200);
}
// The host may emit ENDED before RECEIVED. This handle links diagnostics
// only. It never authorizes a write, a request, or adoption of an old graph.
function rememberTraceReceipt(run){
  recentReceiptTrace=null;
  if(!run?.traceTicket||run.received||run.stopping||run.type==='quiet')return;
  const ctx=ctxInfo(),row=ctx?.chat?.at(-1);
  if(!row||!storySpeaker(row)||!run.matches(ctx)||run.epoch!==simulationEpoch)return;
  recentReceiptTrace={matches:run.matches,epoch:run.epoch,floor:ctx.chat.length-1,
    row,key:commands.pages.read(row).key,ticket:run.traceTicket};
}
function traceReceipt(run,ctx,idx,m,studioFinal){
  try{
    const ended=recentReceiptTrace;
    if(ended?.floor===idx)recentReceiptTrace=null;
    if(studioFinal || idx!==ctx.chat.length-1)return null;
    if(run)return run.type!=='quiet'&&run.matches(ctx)&&run.epoch===simulationEpoch ? run.traceTicket : null;
    if(ended?.floor===idx&&ended.row===m&&ended.epoch===simulationEpoch&&ended.matches(ctx)&&
       ended.key===commands.pages.read(m).key)return ended.ticket;
  }catch{}
  return null;
}
async function ensureDiagTrace() {
  if (diagTraceSuite) return diagTraceSuite;
  if (!diagTracePromise) {
    diagTracePromise = (async () => {
      const [appMod, hostMod, collectMod] = await Promise.all([
        import(coreUrl('./src/core/application/diag-trace.mjs')),
        import(coreUrl('./src/core/adapters/host/diag-trace.mjs')),
        import(coreUrl('./src/core/application/diag-collect.mjs')),
      ]);
      if (!currentBoot()) return null;
      const host = hostMod.createDiagTraceHost({
        context: ctxInfo,
        getEpoch: () => simulationEpoch,
        readSettings: () => settings(),
      });
      const store = appMod.createDiagTraceStore({ host,
        redact:text=>core?.redact?.(text)??'[未取得安全文本]',
        onChange:queueDiagnosticRefresh,
        reloaded:globalThis.performance?.getEntriesByType?.('navigation')?.[0]?.type==='reload',
      });
      const collector = collectMod.createDiagCollector({ traceStore: store });
      diagTraceSuite = { store, host, collector };
      return diagTraceSuite;
    })().catch(() => {
      diagTracePromise = null;
      return null;
    });
  }
  return diagTracePromise;
}
let core = null;
async function mountCopyTools(root,c){
  const [app,host,transport,ui]=await Promise.all([
    import(coreUrl('./src/core/application/continuation.mjs')),
    import(coreUrl('./src/core/adapters/host/continuation.mjs')),
    import(coreUrl('./src/core/adapters/transport/continuation.mjs')),
    import(coreUrl('./src/ui/continuation.mjs')),
  ]);
  const current=()=>{
    const epoch=simulationEpoch,boot=globalThis.__WORLD_ENGINE_API__;
    return ()=>epoch===simulationEpoch&&!previewFixture&&currentBoot()&&boot===globalThis.__WORLD_ENGINE_API__;
  };
  const service=app.createContinuation({
    capture:file=>host.captureSource({context:ctxInfo,current,readSaved:transport.readSavedChat},file),
    validate:c.validateState,identity:host.newIdentity,download:ui.download
  });
  async function compare(){
    const ctx=ctxInfo(),store=peekChatStore(),visit=commands.captureVisit(ctx),live=current();
    if(!ctx?.chatId||!ctx.chat?.length||!live()||!hostMetadata())return 'unavailable';
    const before=store?.backfillHead,trail=store?.backfillTrail;
    const result=await host.inspectProgress(ctx,store);
    if(!live()||!visit(ctxInfo())||store!==peekChatStore()||before!==store?.backfillHead||trail!==store?.backfillTrail)return 'stale';
    return result;
  }
  return ui.mountContinuation(root,service,compare);
}
const loadCatgod = () => import(coreUrl('./src/core/adapters/compat/catgod.mjs'));
async function loadCore() {
  if (core) return core;
  const modules = [
    './src/core/facts.mjs', './src/core/filter.mjs', './src/core/interceptor.mjs',
    './src/core/delta.mjs', './src/core/rules.mjs', './src/core/worldbook.mjs',
    './src/core/normalize.mjs', './src/core/bookschema.mjs', './src/core/roster.mjs',
    './src/core/skeleton.mjs', './src/core/llmFill.mjs', './src/core/provider.mjs',
    './src/core/logger.mjs', './src/core/tables.mjs', './src/core/heat.mjs',
    './src/core/arcs.mjs', './src/core/echo.mjs', './src/core/haroBridge.mjs', './src/core/baibaiBridge.mjs',
    './src/core/simulate.mjs', './src/core/worldfeed.mjs', './src/core/backfill.mjs',
    './src/core/integrations.mjs', './src/core/living.mjs', './src/core/cadence.mjs', './src/core/mode_guard.mjs', './src/core/worldbook_dict.mjs', './src/core/macro_world.mjs',
  ].map(u => import(coreUrl(u)));
  const [catgod, components, ...mods] = await Promise.all([loadCatgod(), loadOperations(), ...modules]);
  if (!core) {
    const api=Object.assign({}, ...mods, { catgod });
    commands=composeOperations(api,components);
    const apply = api.applyDelta;
    api.applyDelta = (state,delta,meta) => apply(state,delta,{
      ...meta, planRetention:commands.actions.planRetention,
    });
    core=api;
  }
  return core;
}

// Compose the archive path independently of the legacy flat core exports.
let backfillApp = null;
// Old releases wrote one boolean for both deliberate silence and a mistaken
// match. Only an exact historical pair can be offered for player review.
function legacyScenePair(c,store,chat,i){
  const player=chat[i-1],reply=chat[i];
  if(!player?.is_user||!storySpeaker(reply)||!c.isWrappedOmegaScene(msgText(player)))return false;
  const away=store.storyTrips?.length&&commands.travel.hidden(store);
  for(const [row,index] of [[player,i-1],[reply,i]]){
    if(row.extra?.world_engine_non_story!==true||row.extra.world_engine_explicit_pause||
       row.is_system||row.extra.is_hidden||row.extra.isSmallSys||row.extra.tool_invocations?.length||
       ['tool','system','function','developer'].includes(row.role)||serviceRow(row)||
       (away&&away(index))||store.storyEditions?.[index]?.muted||
       !commands.compat.selected(row)||commands.compat.temporary(row)||commands.compat.staging(chat,index)||
       c.parallelFloor(row)||c.isDiscussionRecord(msgText(row),row.extra))return false;
  }
  const text=c.graphMarkup(msgText(reply));
  return !!text.trim()&&!/<\/?(?:discussion_record|ep_delta|ta_graph_delta|graph_op|ta_plan)\b/i.test(text)&&
    !c.isNonStoryReply(text,null,{reviewScene:true})&&!c.isNonStoryUserInput(text)&&!c.isNonStoryUserInput(msgText(player));
}

function reviewableScene(c,store,chat,i){
  return legacyScenePair(c,store,chat,i)&&!c.detectNonStoryMode({
    ctx:{chatCompletionSettings:ctxInfo()?.chatCompletionSettings},manualOoc:settings().oocMode,
  }).isNonStory;
}

function planHistoryBackfill(c,chat,state,opts){
  const list=selectedHistory(chat,true);
  if(opts.mode!=='floors')return c.planBackfill(list,state,opts);
  const store=peekChatStore(),options={...opts,selectionText:c.selectionText,onlyPayload:c.onlyPayload};
  for(const i of c.parseFloorNumbers(opts.floors)||[]){
    if(!store||list[i]?.backfillSkip!=='discussion'||!reviewableScene(c,store,chat,i))continue;
    const saved=store.storyEditions?.[i];
    if(saved?.repairKey||saved?.archiveKey||saved?.confirmed||state?.backfillMeta?.doneFloors?.includes(i)||
       state?.facts?.some(f=>f.floor===i&&f.origin!=='sim'&&f.backfillSource!=='summary')){
      list[i].backfillSkip='done';continue;
    }
    if(opts.repairFloor!==i){list[i].backfillSkip='scene';continue}
    // Shadow only the requested answer for the story selector. The edition,
    // provider and commit fences keep checking the original marked rows.
    const row=chat[i],extra={...row.extra};
    delete extra.world_engine_non_story;
    const copy=list[i]={...row,extra};
    options.checkFloor=(candidate,j,note)=>candidate===copy&&i===j&&opts.checkFloor(row,i,note);
    options.selectionText=(item,cfg)=>{
      const body=c.selectionText(item,cfg);
      return c.isNonStoryReply(body)||c.isNonStoryUserInput(body)?'':body;
    };
  }
  return c.planBackfill(list,state,options);
}

async function loadBackfillPanel() {
  const [c, app, host, service, ui] = await Promise.all([
    loadCore(),
    import(coreUrl('./src/core/application/backfill.mjs')),
    import(coreUrl('./src/core/adapters/host/backfill.mjs')),
    import(coreUrl('./src/core/services/batch-commit.mjs')),
    import(coreUrl('./src/ui/backfill-panel.mjs')),
  ]);
  if (!backfillApp) {
    const instance = globalThis.__WORLD_ENGINE_API__;
    const adapter = host.backfillHost({
      context:ctxInfo, read:() => ctxInfo()?.chatMetadata?.[CHAT_KEY],
      previewing:() => !!previewFixture || instance !== globalThis.__WORLD_ENGINE_API__ || !currentBoot(),
      bind:store => { const bound=bindAdvance({watchState:false,store});return ()=>bound()&&!commands.pages.waiting(store,ctxInfo()?.chat); },
      revision:store => (revisions.get(store) || 0) - (appearance.get(store) || 0),
      writable:canWriteBackfill,
      save:(store, next, head, fields) => saveChatState(next, undefined, { store, head, fields }),
      selectedPage:(store,chat,i,row,reason,repair=false)=>{
        const skip=key=>{reason?.(key);return null};
        const scene=!!(repair&&store&&row?.extra?.world_engine_non_story&&reviewableScene(c,store,chat,i));
        if(!store||!commands||!row||chat?.[i]!==row||!storySpeaker(row)||row.extra?.is_hidden||
           row.extra?.isSmallSys||row.extra?.world_engine_non_story&&!scene||row.extra?.tool_invocations?.length||row.role==='tool'||
           commands.pages.local(store).fault)return skip('selection');
        if(!commands.compat.selected(row))return skip('swipe');
        if(commands.compat.temporary(row))return skip('pending');
        const v=commands.pages.inspect(store,chat,i);
        if(v.blocked||v.stopped||v.transaction||v.pendingMvu)return skip('pending');
        if(v.page.muted)return skip('muted');
        if(v.page.repairKey)return skip('confirmed');
        const planned=openPlanGraph(msgText(row));
        if(planned&&(v.page.confirmed||v.last?.confirmed))return skip('confirmed');
        if(repair){
          if(!scene&&!planned&&!v.page.embeddedGraph&&!v.page.ignore)return skip('changed');
          if(v.last?.confirmed||v.page.confirmed||v.last?.archiveKey||v.last?.repairKey)return skip('confirmed');
          if(!v.last)return skip('unseeded');
          if(!Number.isSafeInteger(row.swipe_id??0)||(row.swipe_id??0)<0)return skip('swipe');
          if(v.last.muted||v.page.holds?.length||v.last.holds?.length)return skip('withdrawn');
          if(v.changed)return skip('changed');
          if(v.last.blocked||commands.pages.unsettled(store,chat))return skip('pending');
          if(c.parallelFloor(row))return skip('parallel');
          if(scene){
            if(v.page.ignore||v.page.embeddedGraph||v.page.blocks.length||v.last.blocks?.length||
               v.last.ignore||v.rev||commands.pages.local(store).positions?.get(row)!==i)return skip('changed');
            return {...v.page,sceneRepair:true,repairKey:commands.pages.repairIdentity(row,v.page,chat[i-1]),
              conflictReason:'旧版可能把数据库包裹的导演舱分镜当成了场外讨论。请确认当时确实在跑剧情。如果你主动暂停过或这是讨论，请点取消。补图不改原标记，也不补计轮或推进。'};
          }
          return {...v.page,repairKey:commands.pages.repairIdentity(row,v.page),conflictReason:planned?'外层计划标签未闭合。请确认下面的译文是当前正文，原建图块不会采用。':heldDetail(v.page)};
        }
        if(planned||v.page.embeddedGraph||v.page.ignore)return skip('held');
        if(v.page.confirmed||v.last?.confirmed)return skip('confirmed');
        if(v.last?.emptyOwner&&v.last.emptyOwner!==v.page.emptyOwner)return skip('changed');
        if(v.changed){
          // Only an explicit unhide of the identical, never recorded row
          // may proceed without a reload. Never accept an unseen edit here.
          const hidden=commands.pages.local(store).hiddenAtLoad?.get(row);
          if(v.last||store.storyEditions?.[i]||v.rev||v.page.blocks.length||
             hidden?.floor!==i||hidden.key!==v.page.key)return skip(v.last?'changed':'unseeded');
        }
        return {...v.page,archiveKey:commands.pages.archiveKey(row,v.page)};
      },
      provider:valid => buildProvider(c, false, false, null, valid),
      plan:(chat,state,opts)=>planHistoryBackfill(c,chat,state,opts), emptyState:c.emptyState,
      story:(text, cfg) => c.extractStoryDigest(text, { customStoryTags:cfg.customStoryTags,
        customExcludeTags:cfg.customExcludeTags, includeParallel:false, includeSnapshot:false }),
      config:() => {
        const s = ctxInfo()?.extensionSettings?.[MODULE] || extensionSettings()[MODULE];
        return { tagPatterns:s.tagPatterns, customStoryTags:parseCustomStoryTags(s),
          customExcludeTags:parseCustomExcludeTags(s), slot:s.activeSlot, route:s.provider,
          daily:s.simDailyLimit, tokenLimit:s.simTokenLimit, input:s.simInputLimit, cost:s.simCostLimit };
      },
    });
    backfillApp = app.createBackfill({ host:adapter, receive:service.batchReceiver, run:opts=>c.runBackfill({...opts,planRetention:commands.actions.planRetention}) });
  }
  return ui;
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

// Extension managers may mark a copy disabled before actually unloading it.
// Honor only this installed native directory, never a separately installed helper.
function nativeDisabled(ctx=ctxInfo()) {
  if (SCRIPT_MODE) return false;
  try {
    const list=ctx?.extensionSettings?.disabledExtensions;
    if (!Array.isArray(list)||!list.length) return false;
    const dir=decodeURIComponent(new URL(import.meta.url).pathname.split('/').at(-2) || '');
    return !!dir && (list.includes(dir)||list.includes('third-party/'+dir));
  } catch { return false; }
}
// A turn which has already collected private material must still finish its
// checks. Never reuse its pending stop on the next, disabled turn.
function skipPromptHook() {
  return !currentBoot() || (!promptRun && nativeDisabled());
}

function ctxInfo() {
  try { return globalThis.SillyTavern?.getContext?.() || null; } catch { return null; }
}

/* 图谱状态存「聊天自己」的 chatMetadata：
   1) 跟着 .jsonl 走，换设备/清浏览器不丢
   2) 多个窗口同时开着也互不覆盖（不再和全服务器共享的设置打架） */
const revisions = new WeakMap();
const appearance = new WeakMap();
const cloneGraph = data => data == null ? data : JSON.parse(JSON.stringify(data));
const CHAT_KEY = 'world_engine_v1';

function peekOwn(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  try {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (!desc || typeof desc.get === 'function' || typeof desc.set === 'function') return undefined;
    return desc.value;
  } catch {
    return undefined;
  }
}
function peekSettings() {
  const root = (() => {
    try {
      const ctx = globalThis.SillyTavern?.getContext?.();
      if (ctx && typeof ctx === 'object') return peekOwn(ctx, 'extensionSettings');
    } catch { /* ignore */ }
    return peekOwn(globalThis, 'extension_settings');
  })();
  const s = peekOwn(root, MODULE);
  return s && typeof s === 'object' ? s : null;
}
// Luker exposes a live host property rather than a plain context field.
// Only this host boundary can invoke the getter. Never probe save data this way.
function hostMetadata() {
  try {
    const ctx = ctxInfo();
    const desc = ctx && Object.getOwnPropertyDescriptor(ctx, 'chatMetadata');
    const md = desc?.get ? desc.get.call(ctx) : desc?.value;
    return md && typeof md === 'object' && !Array.isArray(md) ? md : null;
  } catch { return null; }
}
function peekChatStore() {
  const md = hostMetadata();
  const st = peekOwn(md, CHAT_KEY);
  return st && typeof st === 'object' && !Array.isArray(st) ? st : null;
}
function peekChatState() {
  const st = peekOwn(peekChatStore(), 'state');
  return st && typeof st === 'object' ? st : null;
}
const staleLastReportRefs = new WeakSet();
let diagLogScoped = false;
function scopedLegacyLogs(logs) {
  if (!Array.isArray(logs)) return [];
  if (!diagLogScoped) return logs;
  return logs.filter(entry => core?.logger?.inScope?.(entry) === true);
}

// A fresh chat may already have an own state:undefined from a receipt.
// Distinguish that ordinary empty slot from a getter or an inherited value.
function graphSource(store) {
  if (!store || typeof store !== 'object' || Array.isArray(store)) return null;
  try {
    const desc = Object.getOwnPropertyDescriptor(store, 'state');
    if (desc ? !('value' in desc) : 'state' in store) return null;
    const state = desc?.value;
    if (state != null && (typeof state !== 'object' || Array.isArray(state))) return null;
    return {store, state};
  } catch { return null; }
}
function chatStore() {
  const md = hostMetadata();
  if (!md) return null;
  let store = peekOwn(md, CHAT_KEY);
  if (store == null) {
    // An inaccessible, inherited or accessor-backed store is not a new chat.
    if (store === undefined && CHAT_KEY in md) return null;
    store = { state: null, lastGraph: null, summary: '', simLastTurn: -1, simLastScene: '' };
    md[CHAT_KEY] = store;
  } else {
    if (!graphSource(store)) return null;
    if (typeof store.simLastTurn !== 'number') store.simLastTurn = -1;
    if (typeof store.simLastScene !== 'string') store.simLastScene = '';
  }
  if(!store.livingPrefs&&core?.preferences&&settings().simAllowBookWarmup===true)core.preferences(store).warm=true;
  return store;
}

// Read paths must not initialize an empty chat just to display it.
function loadChatState() { return peekChatState(); }

// The host exposes plain JSON records. Do not invoke accessors during a
// commit, or leave a completion marker if its companion cannot be written.
function writableField(target, key) {
  const desc = Object.getOwnPropertyDescriptor(target, key);
  return desc ? desc.writable === true && desc.enumerable : Object.isExtensible(target);
}
const canWriteBackfill = store => writableField(store, 'state') && writableField(store, 'backfillHead') && writableField(store,'backfillTrail');

function publishChanges(changes) {
  if (changes.some(([obj,key,,remove]) => remove
    ? Object.getOwnPropertyDescriptor(obj,key)?.configurable === false
    : !writableField(obj,key))) return false;
  const undo = [];
  try {
    for (const [obj,key,value,remove] of changes) {
      const prior = Object.getOwnPropertyDescriptor(obj, key);
      undo.push([obj,key,prior]);
      if (remove) {
        if (prior && !Reflect.deleteProperty(obj,key)) throw Error('rejected');
        continue;
      }
      if (prior) obj[key] = value;
      else Object.defineProperty(obj, key, { value, writable:true, configurable:true, enumerable:true });
      if (obj[key] !== value) throw Error('rejected');
    }
    return true;
  } catch {
    for (const [obj,key,prior] of undo.reverse()) {
      if (prior) Object.defineProperty(obj, key, prior);
      else delete obj[key];
    }
    return false;
  }
}

function saveChatState(state, lastGraph, verified = null, source = null) {
  // A graph commit already checked the owner synchronously. Avoid a second
  // host lookup between merging into the original graph and publishing it.
  const store = source ? source.store : verified ? peekChatStore() : chatStore();
  if (!store) return false;
  if (verified) {
    const rest=Object.entries(verified.fields||{}).map(([key,value])=>[store,key,value]);
    if (store !== verified.store ||
        !publishChanges([[store,'backfillHead',verified.head],[store,'state',state],...rest])) return false;
  } else {
    store.state = state;
    if (lastGraph !== undefined) store.lastGraph = lastGraph;
  }
  display(()=>{refs?.reflections?.clear();refs?.advanceBook?.clear()});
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

// A view failure must not undo a finished operation or cause a paid retry.
function display(fn) {
  try { Promise.resolve(fn()).catch(()=>{}); } catch { /* presentation only */ }
}

// Legacy global fixtures must never be used for generation or chat edits.
let previewFixture = null;
function activeState() { return loadChatState(); }

let commands = null;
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
function bindAdvance(options) {
  const matches=captureContext(options);
  // Commits and in-flight requests always require the exact captured text.
  return ()=>matches();
}
function captureContext({ watchState = true, receiptFloor = -1, initialFloor = -1, store = chatStore() } = {}) {
  const ctx=ctxInfo(), epoch=simulationEpoch;
  const {chatId,characterId,groupId,chatMetadata,chat}=ctx || {};
  const sameVisit=commands?.captureVisit(ctx) ?? (()=>false);
  const state=store?.state, revision=revisions.get(store);
  // Keep string references, not a serialized copy of large MVU attachments.
  // ST saveReply emits MESSAGE_RECEIVED before it creates swipe 0 for a new
  // non-streaming message. Only an automatic run on that exact row may see
  // this one-time initialization. Real edits and swipes also advance epoch.
  const last=chat?.[initialFloor];
  const pendingFirst=last && initialFloor===chat.length-1 && last.swipe_id===undefined &&
    last.swipes===undefined && last.swipe_info===undefined;
  const rows=chat?.map(m=>[m, msgText(m), m?.swipe_id, m?.is_user, m?.is_system, m?.role, m?.name]);
  const selectedData=()=>{
    // Only the selected MVU state and tracked rewritten rows enter the
    // request. Avoid materializing every historic variable tree per guard.
    const live=ctxInfo()?.chat;
    if(!live||!commands)return '';
    let active=-1;
    for(let j=live.length-1;j>=0;j--)if(live[j]?.variables){active=j;break}
    // Bind the same selected values that environment() consumes, even when
    // the latest place or time comes from an earlier row or extra.variables.
    return JSON.stringify([core.environmentInputs(live),core.clockInputs(live.at(-1)),core.clockInputs(live.at(-2)),
      live.map((m,j)=>commands.compat.sideData(m,j===active))]);
  };
  const initialData=selectedData(), sourceEpoch=bookEpoch;
  return (receivedText) => {
    const now=ctxInfo();
    return sameVisit(now) && sourceEpoch===bookEpoch && !!store && !!rows && simulationEpoch===epoch && now?.chatId===chatId &&
      now.characterId===characterId && now.groupId===groupId && now.chatMetadata===chatMetadata &&
      now.chatMetadata?.[CHAT_KEY]===store && (!watchState ||
        (store.state===state && revisions.get(store)===revision)) &&
      now.chat?.length===rows.length && rows.every(([m,text,swipe,user,system,role,name],i)=>
        m?.is_user===user && m?.is_system===system && m?.role===role && m?.name===name &&
        msgText(m)===(i===receiptFloor?receivedText??text:text) && (now.chat[i]===m || (i<receiptFloor && sameHistoryRow(m,now.chat[i]))) &&
        (m?.swipe_id===swipe || (pendingFirst && i===initialFloor && m===last && m.swipe_id===0 &&
          Array.isArray(m.swipes) && m.swipes.length===1 && m.swipes[0]===text &&
          Array.isArray(m.swipe_info) && m.swipe_info.length===1 && m.swipe_info[0]!=null))) &&
      selectedData()===initialData && globalThis.__WORLD_ENGINE_API__?.ready===true;
  };
}

// Direct host requests deliberately exclude chat, generation presets and history.
function analysisMain(ctx){
  const o=ctx?.chatCompletionSettings,source=o?.chat_completion_source;
  const model=o&&ctx.getChatCompletionModel?.(o);
  if(ctx?.mainApi!=='openai'||!ctx.ChatCompletionService?.processRequest||!model||!source||
     o.reverse_proxy||!['openai','makersuite','vertexai','claude','deepseek','openrouter','custom'].includes(source))return null;
  const route={model,chat_completion_source:source};
  if(source==='vertexai')for(const k of ['vertexai_auth_mode','vertexai_region','vertexai_express_project_id'])route[k]=o[k];
  if(source==='custom'){
    if(!o.custom_url||o.custom_include_body||o.custom_exclude_body||o.custom_include_headers)return null;
    route.custom_url=o.custom_url;
  }
  return route;
}
const requestOnce=(provider,options)=>provider.complete(options);
function analysisRoute(c,main,prompt){
  const s=settings(),ctx=ctxInfo(),route=main?analysisMain(ctx):null;
  if(main&&!route)return null;
  const config=c.normalizeConfig(main?{mode:'profile',profileId:'main-chat',profileName:route.model,maxTokens:4096}:s.provider);
  if(!c.isConfigured(config))return null;
  const output=c.resolveEffectiveMaxTokens({cfg:config,maxTokens:1024,purpose:'world-analysis'});
  const bill=commands.previewCost(config,prompt,output);
  const profile=main?null:commands.profileInputs(ctx,config);
  const code=JSON.stringify([main,config,main?route:profile,s.activeSlot,
    s.simDailyLimit,s.simInputLimit,s.simTokenLimit,s.simCostLimit]);
  const name=main?'主 API · '+route.chat_completion_source+' · '+route.model:'副 API · '+(config.mode==='profile'?[config.profileName||'已选配置档',profile?.[3]].filter(Boolean).join(' · '):config.model);
  const fee=bill.unpriced?'价格未知，可能收费'+(s.simCostLimit?'。金额限额已开启，无法发送':''):'按配置估算最多 '+(bill.cost/1e6).toFixed(6)+' 元';
  return {code,label:name+' · 槽位 '+(s.activeSlot+1)+' · 预留输入 '+bill.input+'，输出上限 '+output+' Token · '+fee,
    blocked:!!(bill.unpriced&&s.simCostLimit)};
}

// Reading marks belong to this browser, never to chat metadata or prompts.
const readerSessions=new WeakMap();
function readerProgress(owner,scope,durable){
  const key='we.star.pages.1.'+scope;
  let state=readerSessions.get(owner);
  if(state?.key!==key){
    state={key,session:new Set(),temporary:new Set()};
    readerSessions.set(owner,state);
  }
  let saved=new Set();
  try{
    if(durable){
      const raw=globalThis.localStorage.getItem(key);
      if(raw){
        const entries=JSON.parse(raw);
        if(Array.isArray(entries))saved=new Set(entries.filter(x=>typeof x==='string').slice(-6000));
      }
    }
  }catch{durable=false}
  return {
    has:id=>saved.has(id)||state.session.has(id)||state.temporary.has(id),
    local:durable&&!state.failed,
    reveal(entries){
      for(const [token,temporary] of entries){
        if(temporary)state.temporary.add(token);
        else state.session.add(token);
      }
      if(!durable||!state.session.size)return;
      try{
        const all=[...new Set([...saved,...state.session])].slice(-6000);
        globalThis.localStorage.setItem(key,JSON.stringify(all));
        state.session.clear();state.failed=false;
      }catch{state.failed=true}
    }
  };
}

function guideScope(ctx) {
  return JSON.stringify([ctx.chatId,ctx.groupId,ctx.characterId]);
}
function frameOwner(ctx) {
  const id=ctx.chatMetadata?.integrity;
  return typeof id==='string'?id:'';
}
function currentGuideFrame(guide) {
  return guide?.advance?.schema===1&&typeof guide.advance.stamp==='string'&&!!guide.advance.stamp;
}
async function prepareGuideFrame(c,pack,guide,ctx,state,floor){
  if(!guide?.text||!ctx?.chatId||pack?.blocked||pack?.owner!==ctx.chatMetadata||
    guide.scope!==guideScope(ctx)||!state)return null;
  const env=c.environment(pack.books,selectedHistory(ctx.chat||[]),c.preferences({...peekChatStore()}));
  if(env.locked)return null;
  const local=commands.sources.catalog(pack),fingerprint=commands.bookUI.fingerprint;
  const hash=await fingerprint(JSON.stringify(local));
  if(hash!==guide.hash)return null;
  const knowledge=c.knowledgeView(state,floor);
  const forbidden=knowledge.delegatedRedactor([]);
  const result=commands.sources.frameRows(local,guide.text,
    value=>!value||forbidden(value)===value&&knowledge.redact(value,[])===value);
  if(!result)return null;
  const stamp=await fingerprint(commands.sources.frameIdentity(guide,frameOwner(ctx),env.world,result.accepted));
  return {...result,world:env.world,stamp};
}

function analysisHooks(c){
  return {
    domain:commands.sources,
    capture(){
      const ctx=ctxInfo(),owner=chatStore(),key=bookContext().key;
      if(!ctx?.chatId||!owner)return null;
      const valid=bindAdvance(),saved=owner.bookGuide;
      const scope=guideScope(ctx);
      const current=()=>valid()&&owner===chatStore()&&key===bookContext().key&&saved===owner.bookGuide;
      return {scope,saved,current,read:()=>readBooks(c,{panel:true}),
        frame:pack=>prepareGuideFrame(c,pack,saved,ctx,owner.state||c.emptyState(),ctx.chat?.length-1),
        publish(value){
          if(!current()||!publishChanges([[owner,'bookGuide',value]]))return false;
          revisions.set(owner,(revisions.get(owner)||0)+1);
          return true;
        }};
    },
    route:(main,prompt)=>analysisRoute(c,main,prompt),
    async run(main,prompt,valid,signal){
      const provider=buildProvider(c,false,false,null,valid,signal,main);
      try{
        const result=await requestOnce(provider,{prompt,purpose:'world-analysis',maxTokens:1024});
        return result.ok&&!result.incomplete?result.text:null;
      }catch(error){
        if(!provider.meter.run.calls&&error?.code==='BUDGET_CAPACITY')return {error:error.message};
        return null;
      }finally{await provider.meter.close()}
    }
  };
}

/** 统一构造副 API 实例（面板与自动任务共用） */
function buildProvider(coreMod, advance=false, automatic=false, slotId=null, taskValid=null, signal=null, main=null, traceTicket=null) {
  const ctx=ctxInfo(), c=coreMod||core, owner=ctx?.chatMetadata?.[CHAT_KEY];
  const valid=taskValid || (advance?bindAdvance():()=>true);
  const cfg=settings();
  c.initSlots(cfg);
  const index=slotId??cfg.activeSlot;
  const selected=()=>main?{mode:'profile',profileId:'main-chat',profileName:analysisMain(ctxInfo())?.model,maxTokens:4096}:slotId===null?cfg.provider:cfg.apiSlots[index]?.config;
  const config=c.normalizeConfig(selected());
  const proof=()=>JSON.stringify([selected(),main?analysisMain(ctxInfo()):commands.profileInputs(ctxInfo(),selected()),cfg.simInputLimit,
    cfg.simTokenLimit,cfg.simDailyLimit,cfg.simCostLimit,slotId===null?cfg.activeSlot:slotId]);
  let initial;
  try {initial=proof()} catch {initial=null}
  const reqMap = new Map();
  const onRequest = traceTicket && diagTraceSuite?.store ? ev => {
    const store = diagTraceSuite?.store;
    if (!store || !ev) return;
    if (ev.event === 'reserved') {
      const rt = store.beginRequest(traceTicket, { purpose: ev.purpose, initialState: 'reserved' });
      if (rt?.reqTicketId) reqMap.set(ev.id, rt);
    } else if (ev.event === 'sent') {
      const existing = reqMap.get(ev.id);
      if (existing) store.markRequestSent(existing);
      else {
        const rt = store.beginRequest(traceTicket, { purpose: ev.purpose, initialState: 'sent' });
        if (rt?.reqTicketId) reqMap.set(ev.id, rt);
      }
    } else if (ev.event === 'denied') {
      store.recordDeniedRequest(traceTicket, { purpose: ev.purpose, reason: ev.reason || 'budget_denied' });
    } else if (ev.event === 'unsent' || ev.event === 'cancelled') {
      const existing = reqMap.get(ev.id);
      if (existing) store.settleRequest(existing, { state: 'cancelled', reason: ev.reason === 'not_selected' ? 'not_selected' : 'stop_requested', settled: false, sent: false });
    } else if (ev.event === 'settled') {
      const existing = reqMap.get(ev.id);
      if (existing) {
        store.settleRequest(existing, {
          state: ev.ok ? 'completed' : 'failed',
          reason: ev.conflict ? 'budget_denied' : (ev.ok ? 'none' : 'invalid_reply'),
          settled: true,
          sent: true,
        });
      }
    }
  } : null;
  let manualObserver = null;
  if (!advance && !traceTicket) {
    try { manualObserver = diagTraceSuite?.store?.observeManualRequests?.({signal}); }
    catch { /* diagnostics cannot block a request */ }
  }
  const meter=commands.budget.open({
    slot:index,config,automatic,limit:advance?cfg.simRequestLimit:0,
    trigger:automatic?commands.trigger(ctx,owner):'',
    onRequest: onRequest || manualObserver,
    current:()=>initial!==null && !signal?.aborted && valid() && settings()===cfg && proof()===initial &&
      (!advance || (chatStore()===owner && (!automatic || cfg.simEnabled))),
  });
  const p=c.createProvider({
    config, automatic, meter, signal,
    logger: c.logger?.forScope?.() || c.logger || null,
    profileSender: async (id, prompt, maxTokens, signal, purpose) => {
      if(main){
        const route=analysisMain(ctxInfo());
        if(!route||!valid()||signal?.aborted)throw Error('主 API 已变动');
        const data=await ctx.ChatCompletionService.processRequest({...route,stream:false,max_tokens:maxTokens,
          messages:[{role:'user',content:prompt}]},{},false,signal);
        return {...data,content:c.extractEndpointContent(data).text};
      }
      const svc = ctx?.ConnectionManagerRequestService;
      if (!svc) throw new Error('酒馆没有连接配置档服务');
      // Preserve the configured preset for ordinary calls. For book analysis
      // send just the preview and read the original completion receipt.
      const isolated=main===false;
      // ST 1.19's extracted chat response omits finish_reason and usage.
      // Keep the profile preset, and let ST extract the same text locally.
      // Text completion has its own stopping-string cleanup. Leave it intact.
      const receipt=purpose==='history-backfill' && !isolated && typeof ctx.extractMessageFromData==='function' &&
        commands.profileInputs(ctx,config)?.[1]==='openai';
      const options=isolated?{signal,stream:false,extractData:false,includePreset:false,includeInstruct:false}:
        receipt?{signal,stream:false,extractData:false}:signal?{signal}:undefined;
      const data=await svc.sendRequest(id,prompt,maxTokens,options,...(isolated?[{custom_prompt_post_processing:''}]:[]));
      if(receipt&&data&&typeof data==='object'&&typeof data.content!=='string'){
        const content=ctx.extractMessageFromData(data,'openai');
        return {...data,content};
      }
      if(!isolated||typeof data==='string')return data;
      const text=c.extractEndpointContent(data).text;
      return {...data,content:text||data?.results?.[0]?.text||data?.text};
    },
  });
  p.reserve=async steps=>{
    const items=steps.map(({purpose,prompt,extraBytes=0,maxTokens=3072})=>({
      input:new TextEncoder().encode(prompt).length+64+extraBytes,
      output:c.resolveEffectiveMaxTokens({cfg:config,maxTokens,purpose}),purpose,
    }));
    await meter.reserve(items,signal);
  };
  if (advance || taskValid) {
    const complete=p.complete.bind(p);
    p.valid=valid;
    p.complete=async opts=>{
      if (!valid()) throw Error("任务已失效");
      const note=automatic?commands.pages.local(owner).live:null;
      const sent=note?()=>{opts.onSent?.();liveStep(owner,note.cycle,'请求中',meter.run.calls)}:opts.onSent;
      const result=await complete({...opts,onSent:sent});
      if (!valid()) {
        p.meter.run.stopped='原存档或楼层已改变，丢弃迟到结果';
        throw Error(p.meter.run.stopped);
      }
      return result;
    };
  }
  // Keep this provider's ticket; a deferred callback must never use the
  // ticket of whatever happens to be on screen when the reply arrives.
  try {
    Object.defineProperty(p,'diagnose',{enumerable:false,value:row=>{
      try {
        if(traceTicket)noteDiagnostic(traceTicket,row);
        else manualObserver?.diagnose?.(row);
      }catch{}
    }});
  }catch{}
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

let bookEpoch=0;
let bookRead=0, wbDictCache=null, pendingBooks=null;

function invalidateBooks(keepIndex=false){
  refs?.analysis?.clear();
  bookRead++;
  pendingBooks=null;
  // Keep only comparison data for a same-chat notification, never old lore.
  if(keepIndex&&wbDictCache){
    const {owner,chat,character,sources}=wbDictCache;
    wbDictCache={owner,chat,character,sources:sources.map(({snapshot})=>({snapshot}))};
  }else wbDictCache=null;
}

// Receipts are local to a single completed normal generation, never saved.
let bookTurn=null,bookTurnId=0;
function scopeInput(c,ctx){
  const chat=ctx?.chat||[], prefs=ctx?.chatMetadata?.[CHAT_KEY]?.livingPrefs||{};
  const input=c.environmentInputs(selectedHistory(chat));
  return {...input,inside:c.environment([],selectedHistory(chat),prefs).locked,foreign:!!prefs.world&&prefs.world!==input.zone};
}
// An explicit local exception is only valid for the same live chat and evidence.
let retainedHistory=new WeakMap();
function reviewContext(c,ctx){
  const store=ctx?.chatMetadata?.[CHAT_KEY],state=store?.state,chat=ctx?.chat||[];
  const prefs=store?.livingPrefs||{},input=scopeInput(c,ctx);
  if(!state||!ctx.chatId)return input;
  const scope={save:JSON.stringify([ctx.groupId,ctx.characterId,ctx.chatId]),branch:String(ctx.chatId),
    world:prefs.world||input.zone||'当前世界',day:state.clock?.day??0};
  return {...input,scope,state,floor:chat.length-1,invalid:correctionsFor(state)?.invalid,
    choice:retainedHistory.get(store)};
}
function variableKey(ctx){
  const row=ctx.chat.findLast(m=>m?.variables||m?.extra?.variables||m?.extra?.stat_data);
  return JSON.stringify([row?.swipe_id??0,row?.variables,row?.extra?.variables,row?.extra?.stat_data]);
}
function liveBookTurn(){
  if(bookTurn&&!bookTurn.valid())bookTurn=null;
  return bookTurn;
}
function selectionKey(){
  const ctx=ctxInfo(),m=ctx?.chat?.at(-1);
  return [liveBookTurn()?.id||0,ctx?.chat?.length,m?.swipe_id??0,core?.environmentInputs(selectedHistory(ctx?.chat||[]))];
}
function bookContext(){
  const ctx=ctxInfo(), char=ctx?.characters?.[ctx?.characterId], s=settings();
  const embedded=char?.data?.character_book??null;
  const bound=String(char?.data?.extensions?.world||'').trim();
  const selected=String(s.importBook||'').trim();
  const extra=selected&&selected!=='__embedded__'&&selected!==bound?selected:'';
  const keys=[...new Set(['__embedded__',bound,extra,selected].filter(Boolean))];
  const keyAtPrefix=JSON.stringify([ctx?.chatId,ctx?.characterId,ctx?.groupId,char?.name,bookEpoch,
    ctx?.chatMetadata?.[CHAT_KEY]?.livingPrefs?.world,ctx?.chatMetadata?.[CHAT_KEY]?.livingPrefs?.lock,
    s.wbDictEnabled,selected,bound,embedded,keys.map(k=>s.wbDictCustom?.[k])]);
  return {ctx,owner:ctx?.chatMetadata,embedded,bound,extra,keys,keyAtPrefix,key:keyAtPrefix+JSON.stringify(selectionKey())};
}

// The host may return {entries:{}} when the file does not exist.
// A successful empty response needs corroboration in the current catalogue.
async function readNamedBook(ctx,name){
  if(!name)return {name};
  try{
    const value=await ctx.loadWorldInfo(name);
    if(value?.entries && typeof value.entries==='object' && !Object.keys(value.entries).length){
      const names=ctx.getWorldInfoNames?.();
      if(!Array.isArray(names)||!names.includes(name))return {name,unconfirmed:true};
    }
    return {name,data:value==null?null:JSON.parse(JSON.stringify(value))};
  }catch{return {name,data:null}}
}

// One snapshot per operation. Only a simultaneous panel consumer may join it.
// A later fresh read owns the cache, regardless of completion order.
async function readBooks(c,{panel=false,join=false}={}){
  const initial=bookContext();
  const {ctx,owner,bound,keys,key}=initial, s=settings();
  const enabled=s.wbDictEnabled||panel;
  const extra=enabled?initial.extra:'';
  const same=x=>x?.owner===owner && x?.key===key && x?.enabled===enabled;
  if(join&&same(pendingBooks))return pendingBooks.work;
  const ticket=++bookRead;
  const previous=wbDictCache?.owner===owner && wbDictCache?.chat===ctx.chatId &&
    wbDictCache?.character===ctx.characterId?wbDictCache.sources:[];
  function live(){
    if(ticket!==bookRead)return false;
    const next=bookContext();
    return next.owner===owner&&next.key===key;
  }
  async function read(){
    const embedded=initial.embedded==null?null:JSON.parse(JSON.stringify(initial.embedded));
    const main=await readNamedBook(ctx,bound);
    if(!live())return null;
    const ref=await readNamedBook(ctx,extra);
    if(!live())return null;
    const view=commands.sources.inventory({embedded,bound:main,extra:ref,previous,
      context:reviewContext(c,ctx),receipt:liveBookTurn()?.receipt});
    const liveStore=owner?.[CHAT_KEY];
    if(liveStore&&retainedHistory.has(liveStore)&&retainedHistory.get(liveStore)!==view.review?.stamp)
      retainedHistory.delete(liveStore);
    const extraEntries=[],seen=new Set();
    for(const k of keys){
      const items=s.wbDictCustom?.[k];
      if(!Array.isArray(items))continue;
      for(const item of items){
        const name=String(item?.name||'').trim().toLowerCase();
        if(!name||seen.has(name))continue;
        seen.add(name);extraEntries.push(item);
      }
    }
    const dict=enabled?c.buildWorldbookDictionary(c.cleanBooks(view.dictionary),{extraEntries}):null;
    // A refresh may reveal a silent change while a request is in flight.
    const previousPack=wbDictCache;
    const sameSource=previousPack?.owner===owner&&previousPack.key===key&&
      JSON.stringify(previousPack.sources.map(v=>v.data))===JSON.stringify(view.sources.map(v=>v.data));
    const version=sameSource?previousPack.version:{};
    const pack={owner,key,keyAtPrefix:initial.keyAtPrefix,enabled,version,review:view.review,chat:ctx.chatId,character:ctx.characterId,dict,
      books:c.cleanBooks(view.books),sources:view.sources,blocked:view.blocked};
    wbDictCache=pack;
    return pack;
  }
  const work=read();
  pendingBooks={owner,key,enabled,work};
  try{return await work}
  finally{if(pendingBooks?.work===work)pendingBooks=null}
}

async function advanceBooks(c,track,state,floor){
  if(expectSuite?.outline?.follows()){
    const outline=expectSuite.outline,owner=peekChatStore();
    const matched=await outline.sync().catch(()=>false);
    if(!matched||owner!==peekChatStore())return {skipped:'大纲来源已变化或不可用，本次未发送。请先核对来源或暂停大纲。'};
    track?.(outline.witness());
  }
  const pack=await readBooks(c);
  if(!pack)return {skipped:'资料或聊天已变化，本次未发送'};
  if(pack.blocked)return {skipped:'内嵌或绑定世界书未读全，请在随身字典查看来源。本次未发送'};
  const ctx=ctxInfo(),store=peekChatStore(),guide=store?.bookGuide;
  const sourceLive=()=>wbDictCache?.version===pack.version;
  if(!currentGuideFrame(guide)){
    track?.(sourceLive);return pack;
  }
  const seal=JSON.stringify([guide.scope,guide.hash,guide.text,guide.advance.stamp,frameOwner(ctx)]);
  const valid=()=>sourceLive()&&store===peekChatStore()&&store?.bookGuide===guide&&currentGuideFrame(guide)&&
    guideScope(ctxInfo())===guide.scope&&seal===JSON.stringify([guide.scope,guide.hash,guide.text,guide.advance.stamp,frameOwner(ctxInfo())]);
  if(guide.scope!==guideScope(ctx)){track?.(sourceLive);return pack}
  track?.(valid);
  let frame=null;
  try{frame=await prepareGuideFrame(c,pack,guide,ctx,state,floor)}catch{ /* ignore unverified guidance */ }
  if(!valid())return {skipped:'资料或推进框架已变化，本次未发送'};
  if(!frame?.accepted.length||guide.advance.stamp!==frame.stamp)return pack;
  const depth=settings().simDepth;
  return {...pack,background:(purpose,env)=>env.world===frame.world?
    commands.sources.framePrompt(frame.accepted,purpose,env,depth):''};
}

async function readSelectedWorldbook(c,value,manualNames=false){
  if(!value)throw Error('没有选择世界书');
  const pack=await readBooks(c,{panel:true,join:true});
  if(!pack)throw Error('世界书选择已变化');
  const selected=pack.sources.find(s=>s.name===value);
  if(!selected?.data||selected.status==='partial')throw Error('所选世界书未读全，请检查来源');
  const data=manualNames?commands.sources.project({...selected},{...scopeInput(c,ctxInfo()),manualNames:true}):selected.usable;
  if(manualNames&&pack.review)data.entries=data.entries.filter(e=>!pack.review.held.has(e));
  return {data,dict:pack.dict};
}

function clockBooks(){
  if(!wbDictCache?.books||wbDictCache.blocked||wbDictCache.owner!==ctxInfo()?.chatMetadata||
      wbDictCache.keyAtPrefix!==bookContext().keyAtPrefix)return [];
  // A new floor can inherit static rates, never previous turn activations.
  if(wbDictCache.key===bookContext().key)return wbDictCache.books;
  return wbDictCache.sources.slice(0,2).filter(s=>s.data&&!s.shared&&!s.data.referenceOnly)
    .map(s=>commands.sources.project({...s},scopeInput(core,ctxInfo())));
}

/** 扫描最近 3 轮提纯正文，0 调用按需激活正文明确提到的世界书人物（绝不批量灌僵尸） */
async function autoActivateMentionedForChat(c, state, floor, chatOverride = null, snapshot = null) {
  const s = settings();
  if (!state || !s.wbDictEnabled || !s.wbAutoActivateMentioned || !c.activateMentionedActorsFromText) {
    return { activated: [], enriched: [] };
  }
  const valid=bindAdvance();
  const pack=snapshot||await readBooks(c);
  const dict=pack?.blocked?null:pack?.dict;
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

// Omit withdrawn rows only in engine-owned inputs. Preserve numbering and
// never change the original conversation used by the host or the editor.
function correctionRows(store=peekChatStore(),chat=ctxInfo()?.chat){
  if(!store||!Array.isArray(chat)||!commands||!core||previewFixture||ctxInfo()?.groupId!=null)return [];
  const {compat,memory}=commands;
  let cfg;
  return memory.review(store.storyTrips?.length?selectedHistory(chat):chat,store,{
    eligible:m=>!!m&&compat.selected(m)&&!compat.temporary(m)&&!compat.revision(m)?.stopped,
    story:t=>core.extractStoryDigest(t,cfg??=timeContext(store).cfg)
  });
}
function correctionsFor(state,ids=[],chat=ctxInfo()?.chat){
  const store=ctxInfo()?.chatMetadata?.[CHAT_KEY];
  if(!state||!store||!Array.isArray(chat)||commands.pages.local(store).fault)return;
  const rows=correctionRows(store,chat);
  const reading=commands.memory.correctionView(rows,state,ids,ids.length&&rows.length?core.correctionAudience(state,chat.length-1):null);
  if(reading)reading.omitDigest=reading.staleThrough>=0&&!(store.lastSimReport?.ok&&store.lastSimReport.floor>reading.staleThrough);
  return reading;
}
function correctedAdvance(args,execute){
  const changes=correctionsFor(args.state,[],args.chat);
  if(!changes)return execute(args);
  const input={...args,chat:changes.history(args.chat),correct:changes.revise,omitDigest:changes.omitDigest};
  return commands.memory.withCurrentFacts(args.state,changes,()=>execute(input));
}
// Auxiliary receipts sometimes carry no explicit tool role. Keep their
// provenance local to this row, owner and selected swipe. No chat writes.
const serviceReceipts=new WeakMap();
function serviceRow(m){
  const receipt=m&&serviceReceipts.get(m);
  return core?.isServiceRow(m)||!!(receipt&&receipt.owner===ctxInfo()?.chatMetadata&&receipt.slot===(m.swipe_id??0));
}
function storySpeaker(m){
  return !!m&&!m.is_user&&!m.is_system&&m.role!=='user'&&m.role!=='system'&&!serviceRow(m);
}

// This read model is independent of graph construction. Dates never change
// an action clock, a fact, a prompt, or a character's knowledge.
let calendarDigests=new WeakMap();
function primeCalendar(){
  calendarDigests=new WeakMap();
  const ctx=ctxInfo(),chat=ctx?.chat,visit=commands?.captureVisit(ctx);
  if(!visit||!chat?.length||!ctx.chatId)return;
  const epoch=simulationEpoch;
  setTimeout(()=>{
    try{
      if(epoch!==simulationEpoch||!visit(ctxInfo())||ctxInfo()?.chat!==chat||expectGenerating)return;
      decorateCalendar({items:[]},{raw:chat,through:chat.length-1,state:peekChatState(),store:peekChatStore(),edit:true,c:core});
    }catch{ /* Optional reader. Recheck fresh evidence when opened. */ }
  },0);
}

function decorateCalendar(page,{store,raw,through,state,edit,c,play=false}){
  try{
    const ctx=ctxInfo(),md=hostMetadata(),branch=peekOwn(md,'integrity'),key=guideScope(ctx);
    if(!currentBoot()||nativeDisabled()||previewFixture||!ctx?.chatId||ctx.chat!==raw||!md||
       store!==peekChatStore()||state!==peekChatState()||!commands||!c||through<0||
       (store?!graphSource(store):CHAT_KEY in md&&peekOwn(md,CHAT_KEY)!==null))return;
    const owner=store||{},count=raw.length,epoch=simulationEpoch,rev=revisions.get(owner);
    const visit=commands.captureVisit(ctx),marks=peekOwn(owner,'calendarMarks');
    if('calendarMarks' in owner&&!Object.hasOwn(Object.getOwnPropertyDescriptor(owner,'calendarMarks')||{},'value'))return;
    const currentCut=()=>{
      const trip=owner.storyTrips?.at(-1);
      if(!trip)return null;
      const m=raw[trip.floor];
      return [trip.floor,trip.kind,trip.world,trip.from,trip.to,m?.swipe_id,msgText(m)];
    };
    const cut=currentCut();
    if(cut&&(!Number.isSafeInteger(cut[0])||!raw[cut[0]]||cut[0]>through))return;
    const detached=cut?commands.travel.hidden(owner):null;
    const skip=(m,i)=>!m||detached?.(i)||m.extra?.world_engine_non_story||m.extra?.is_hidden||
      serviceRow(m)||c.isDiscussionRecord(msgText(m),m.extra)||owner.storyEditions?.[i]?.muted;
    const currentWorld=()=>{
      const start=Math.max(0,count-12);
      const recent=raw.slice(start).map((m,j)=>skip(m,start+j)?null:m);
      return c.environment([],recent,c.preferences({...owner})).world;
    };
    const world=currentWorld(),s=peekSettings()||{};
    const cfg={customStoryTags:parseCustomStoryTags(s),customExcludeTags:[...parseCustomExcludeTags(s),'private_memory'],
      promptOnlyRegexes:collectPromptOnlyRegexes(s),includeSnapshot:false,includeParallel:false};
    const rules=JSON.stringify(cfg);
    const live=()=>currentBoot()&&!previewFixture&&!nativeDisabled()&&visit(ctxInfo())&&ctxInfo()?.chat===raw&&raw.length===count&&
      simulationEpoch===epoch&&store===peekChatStore()&&state===peekChatState()&&
      revisions.get(owner)===rev&&marks===peekOwn(owner,'calendarMarks')&&
      key===guideScope(ctxInfo())&&world===currentWorld()&&JSON.stringify(cut)===JSON.stringify(currentCut());
    const stop={stop:true};
    function get(i,fresh){
      const m=raw[i],prev=raw[i-1],text=msgText(m);
      if(!storySpeaker(m)||m.role==='tool'||m.extra?.isSmallSys||m.extra?.tool_invocations?.length||
        skip(m,i)||c.isNonStoryReply(text,m.extra)||c.parallelFloor(m)||
        (prev?.is_user||prev?.role==='user')&&(c.isNonStoryUserInput(msgText(prev),prev.extra)||prev.extra?.world_engine_non_story))return null;
      if(!commands.compat.selected(m)||commands.compat.temporary(m))return stop;
      const edition=owner.storyEditions?.[i];
      const v=commands.pages.inspect(owner,raw,i);
      if(edition&&v.changed||v.blocked||v.stopped||v.transaction||v.pendingMvu||
         v.page?.ignore||v.page?.muted||v.page?.embeddedGraph)return stop;
      const card=c.clockInputs(m,'calendar'),saved=edition&&state?commands.clock.previous(owner,i):null;
      if(card.ambiguous||card.zone&&card.zone!==world||saved?.world&&saved.world!==world)return stop;
      const cache=calendarDigests.get(m);
      let digest=cache?.text===text&&cache.rules===rules&&!fresh?cache.digest:null;
      if(!digest){
        const selectedBody=text.replace(/^\s*<bbs_start>[^<>]{1,128}<bbs_end>/iu,'');
        digest=c.extractStoryDigest(selectedBody,cfg).trim();
        if(!digest)return stop;
        calendarDigests.set(m,{text,rules,digest});
      }
      const selected=saved&&!commands.clock.needsRefresh(owner,raw,i)?saved:null;
      const scene=cfg.customExcludeTags.some(t=>/^(tp|recorder_output|recorder_body)$/iu.test(t))?'':text;
      return {world,text:digest,slot:m.swipe_id??0,message:text,scene,proof:v.page.key,
        fields:c.displayCalendarFields(m,true),time:card.time,ordinals:card.ordinals,
        markup:c.clockMarkup(c.graphMarkup(text),cfg.customExcludeTags),saved:selected,
        held:!!saved&&(!selected||!!saved.issue||saved.source==='held'),
        reset:!!saved?.cut||cut?.[0]===i,arrival:cut?.[0]===i?commands.travel.iso(cut[4]):''};
    }
    function guard(){
      if(store)return bindAdvance({store});
      const first=raw.at(-1),last=msgText(first);
      return ()=>live()&&raw.at(-1)===first&&msgText(first)===last&&
        (!(CHAT_KEY in md)||peekOwn(md,CHAT_KEY)===null)&&globalThis.__WORLD_ENGINE_API__?.ready===true;
    }
    function put(next){
      if(expectGenerating||!live())return false;
      if(store)return !!graphSource(store)&&publishChanges([[store,'calendarMarks',next,next===undefined]]);
      return !!next&&(!(CHAT_KEY in md)||peekOwn(md,CHAT_KEY)===null)&&
        publishChanges([[md,CHAT_KEY,{state:null,lastGraph:null,summary:'',simLastTurn:-1,simLastScene:'',calendarMarks:next}]]);
    }
    const map=commands.displayCalendar.calendarReader({
      scopeKey:[key,typeof branch==='string'?branch:''],world,cut,through,raw:marks,get,live,guard,put,
      book:peekOwn(globalThis,'STBaiBaiBook'),chatId:ctx.chatId,records:state?.tableRecords,durationMs:c.durationMs,play
    });
    if(play)return map;
    if(edit)page.calendar=map;
    if(!map.label)return;
    for(const item of page.items){
      if(!item.unverified&&!item.archive&&!item.secret&&item.world===world){
        const label=edit?map.floorDate(item.floor):map.label(item.floor);
        if(label)item.calendarLabel=label;
      }
    }
  }catch{ /* An unreadable optional annotation must not hide the timeline. */ }
}

// Read dates only for the focused star and visible personal versions. No
// cache survives a render. The cutoff is the observed floor, not today's last row.
function readMemoryTimes(state,id,floor,views,line=null){
  try{
    const raw=ctxInfo()?.chat,store=peekChatStore(),c=core;
    if(state!==peekChatState()||!currentBoot()||!commands||previewFixture||
       !Array.isArray(raw)||!raw.length||nativeDisabled())return null;
    const through=Math.min(floor??raw.length-1,raw.length-1);
    if(!state){
      if(!line||line.person||floor!=null)return null;
      const page={items:[],total:0,pages:0,page:0,empty:true};
      decorateCalendar(page,{store,raw,through,state,edit:true,c});
      return page;
    }
    const chat=selectedHistory(raw),memo=new Map(),digest=new WeakMap();
    const mutedFloors=new Set(Object.entries(store.storyEditions||{}).filter(([,p])=>p?.muted||p?.ignore).map(([i])=>Number(i)));
    const at=(i,fresh=false)=>{
      if(!Number.isSafeInteger(i)||i<0||i>through||!chat[i]||mutedFloors.has(i))return null;
      if(!fresh&&memo.has(i))return memo.get(i);
      memo.set(i,null);
      const msg=chat[i],time=c.clockInputs(msg),saved=c.clockEntry(state.clock?.timeline?.rows?.[i]);
      if(time.ambiguous||saved?.issue||saved?.source==='held'||time.zone&&saved?.world&&time.zone!==saved.world||
         !store.storyEditions?.[i]&&msg.swipes?.length>1)return null;
      const world=saved?.world||time.zone||'当前世界';
      const snap={world,floor:i,mutedFloors};
      const {view}=selectedCalendar(c,commands.outlineTime,snap,store,raw,chat,settings(),digest);
      const row=view.selected(i),cal=view.calendar;
      if(!row||cal?.issue==='conflict'||cal?.issue==='world')return null;
      let date=null;
      if(cal?.dayFloor===i&&!cal.spans&&(cal.day!=null||cal.date!=null)){
        const label=commands.outlineTime.calendarLabel({calendar:{day:cal.day,date:cal.date}}).replace(/。$/u,'');
        date={day:cal.day,date:cal.date,label};
      }
      const value={world,date,text:row.text,edition:row.edition,spans:cal?.dayFloor===i&&!!cal.spans};
      memo.set(i,value);
      return value;
    };
    // Backfill records have a recording position even if their date is
    // unknown. Recheck the same current branch, selected body and visibility
    // before allowing a read. This path cannot publish a clock observation.
    const archived=new Map();
    at.archive=(i,source)=>{
      if(!Number.isSafeInteger(i)||i<0||i>through||!chat[i])return null;
      if(store.storyEditions?.[i]?.sceneRepair){
        if(source!=='floor'||!legacyScenePair(c,store,raw,i))return null;
        const view=commands.pages.inspect(store,raw,i);
        return view.page.sceneRepair&&view.page.repairKey&&!view.changed&&!view.blocked&&!view.page.muted?
          {date:null,world:'',text:''}:null;
      }
      if(chat[i]!==raw[i])return null;
      if(archived.has(i))return archived.get(i);
      const m=chat[i],prev=raw[i-1];
      if(m.is_system||m.role==='system'||serviceRow(m)||!commands.compat.selected(m)||
         commands.compat.temporary(m)||c.parallelFloor(m)||m.extra?.world_engine_non_story)return null;
      const undated={date:null,world:'',text:''};
      if(m.is_user||m.role==='user'){
        // A legacy batch can end at a player turn. It is never a date.
        return source!=='floor'&&!c.isNonStoryUserInput(msgText(m),m.extra)?undated:null;
      }
      if(!storySpeaker(m)||c.isNonStoryReply(c.graphMarkup(msgText(m)),m.extra,{openingOnly:true})||
         prev?.is_user&&c.isNonStoryUserInput(msgText(prev),prev.extra))return null;
      const v=commands.pages.inspect(store,raw,i);
      const saved=store.storyEditions?.[i];
      // Repaired text is attributable to this floor. A disputed delta is
      // still not a clock anchor, including on a later reload.
      if(source==='floor'&&v.page.repairKey&&!v.changed&&!v.blocked&&!v.stopped&&!v.transaction&&!v.pendingMvu&&!v.page.muted)
        return undated;
      if(mutedFloors.has(i)||v.blocked||v.stopped||v.transaction||v.pendingMvu||v.page.ignore||v.page.muted||v.page.embeddedGraph||
         v.last?.archiveKey&&v.last.archiveKey!==commands.pages.archiveKey(m,v.page)||
         !saved&&m.swipes?.length>1||v.changed&&!commands.pages.sameArchiveBody(m,v))return null;
      const row=v.changed?null:at(i);
      const evidence=row?{...row,selected:!!saved&&!!v.last?.archiveKey&&v.last.archiveKey===commands.pages.archiveKey(m,v.page)}:undated;
      archived.set(i,evidence);
      return evidence;
    };
    const known=line?.known??c.knowledgeView(state,through);
    if(!line)return commands.chronology.memoryTimes(state,id,through,views,known,at);
    const page=commands.chronology.memoryPage(state,through,known,at,line);
    decorateCalendar(page,{store,raw,through,state,edit:floor==null&&!line.person,c});
    if(floor!=null)return page;
    const travel=commands.travel.display(store,line.person);
    if(line.person)return {...page,travel};
    const env=c.environment([],chat,c.preferences({...store}));
    const {view}=selectedCalendar(c,commands.outlineTime,{world:env.world,floor:through,mutedFloors},
      store,raw,chat,settings(),digest);
    const bindings=commands.planning.actionStarts(state,env,through,known,()=>view);
    const summary=commands.chronology.waitingTimes(state,env,through,bindings,c.durationLabel);
    summary.label=commands.outlineTime.calendarLabel({calendar:{day:view.calendar.day,date:view.calendar.date,ms:view.calendar.ms,local:view.calendar.local}}).replace(/。$/u,'');
    summary.conflict=view.calendar.issue==='conflict'||view.calendar.issue==='hour';
    return {...page,summary,travel};
  }catch{ return null; }
}

function selectedCalendar(c,outlineApp,snap,store,raw,chat,s,outlineDigest){
  const cfg={customStoryTags:parseCustomStoryTags(s),customExcludeTags:[...parseCustomExcludeTags(s),'private_memory'],
    promptOnlyRegexes:collectPromptOnlyRegexes(s),includeSnapshot:false,includeParallel:false};
  const rules=JSON.stringify(cfg);
  const story=(m,i)=>{
    if(!storySpeaker(m)||m.role==='tool'||m.extra?.isSmallSys||m.extra?.tool_invocations?.length||
      !commands.compat.selected(m)||commands.compat.temporary(m)||serviceRow(m)||
      c.isNonStoryReply(msgText(m),m.extra)||c.parallelFloor(m))return '';
    if(store?.storyEditions?.[i]){
      const r=commands.pages.inspect(store,raw,i);
      if(r.changed||r.blocked||r.stopped||r.transaction||r.pendingMvu||r.page?.ignore||r.page?.muted)return '';
    }
    const text=msgText(m),cached=outlineDigest.get(m);
    if(cached?.raw===text&&cached.rules===rules)return cached.value;
    const value=c.extractStoryDigest(text,cfg).trim();
    outlineDigest.set(m,{raw:text,rules,value});
    return value;
  };
  // Only read clock inputs for story rows admitted by the same selection
  // as the outline. A pending user command cannot advance the calendar.
  const clockAt=(m,i)=>{
    const prev=chat[i-1],current=c.clockInputs(m,'calendar');
    const previous=prev?.is_user&&!prev.is_system&&!prev.extra?.is_hidden&&
      !snap.mutedFloors.has(i-1)&&commands.compat.selected(prev)&&!commands.compat.temporary(prev)&&
      !c.isNonStoryUserInput(msgText(prev),prev.extra)?c.clockInputs(prev):{};
    const saved=c.clockEntry(store?.state?.clock?.timeline?.rows?.[i]);
    const issue=!!(m?.extra?.world_engine_non_story||!commands.compat.selected(m)||commands.compat.temporary(m)||
      saved?.issue||saved?.source==='held'||saved?.world&&saved.world!==snap.world);
    if(saved?.cut){
      const to=commands.travel.iso(store.storyTrips?.find(t=>t.floor===i)?.to);
      return {current:!current.time&&to?{...current,time:to}:current,previous:{},issue,world:snap.world,cut:true};
    }
    return {current,previous,issue,world:snap.world};
  };
  const map=decorateCalendar(null,{store,raw,through:Math.min(raw.length-1,snap.floor),state:peekChatState(),c,play:true});
  if(map?.world===snap.world)snap.calendarMoment=map.moment;
  const witnesses=new Set();
  snap.calendarInput=(i,body)=>{
    const m=chat[i];
    witnesses.add(i);
    const observed=clockAt(m,i);
    const markup=c.clockMarkup(c.graphMarkup(msgText(m)),cfg.customExcludeTags);
    const saved=c.clockEntry(store?.state?.clock?.timeline?.rows?.[i]);
    return observed.cut?observed:outlineApp.observeCalendar({...observed,yearDays:saved?.yearDays},markup,body,c.durationMs);
  };
  const view=outlineApp.buildTimeline(snap,chat,story);
  const clockWitness=()=>[store?.calendarMarks,map?.witness?.(),[...witnesses].map(i=>clockAt(chat[i],i))];
  return {view,clockWitness};
}

// This path never reads the player's outline. Only the selected time sources
// and the actor's own original appointment can constrain a pending action.
function scheduledActions(c,state,env,floor,chat,track){
  const raw=ctxInfo()?.chat,store=peekChatStore();
  const read=()=>{
    if(!raw||!store||chat.length!==raw.length)return null;
    const mutedFloors=new Set(Object.entries(store.storyEditions||{}).filter(([,p])=>p?.muted||p?.ignore).map(([i])=>Number(i)));
    const snap={world:env.world,floor,mutedFloors};
    const scope=selectedCalendar(c,commands.outlineTime,snap,store,raw,chat,settings(),new WeakMap());
    const input=()=>JSON.stringify([scope.clockWitness(),store.storyEditions]);
    const proof=input();
    track(()=>peekChatStore()===store&&input()===proof);
    return scope.view;
  };
  const view=read();
  const starts=commands.planning.actionStarts(state,env,floor,c.knowledgeView(state,floor),()=>view);
  return {starts,storyMoment:view?.calendar};
}

function selectedHistory(chat,forBackfill=false){
  const owner=ctxInfo()?.chatMetadata?.[CHAT_KEY],pages=owner?.storyEditions;
  const detached=owner?.storyTrips?.length?commands?.travel?.hidden(owner):null;
  // Preserve floor numbers while excluding historical discussions from story-only consumers.
  const skip=m=>m?.extra?.world_engine_non_story===true || core?.isDiscussionRecord(msgText(m),m?.extra);
  if(forBackfill){
    // Preserve indices, but never forward excluded text to either the
    // single-floor selector or the legacy summary and batch readers.
    const player=m=>m?.is_user||m?.role==='user';
    const discussion=m=>!!m&&(skip(m)||(player(m)?core.isNonStoryUserInput(msgText(m),m.extra)
      :core.isNonStoryReply(core.graphMarkup(msgText(m)),m.extra,{openingOnly:true})));
    return chat.map((m,i)=>{
      if(!m)return m;
      const reason=detached?.(i)?'branch':pages?.[i]?.muted?'muted':
        m.extra?.is_hidden?'hidden':m.is_system||m.role==='system'?'system':
        serviceRow(m)?'service':discussion(m)?'discussion':
        !player(m)&&player(chat[i-1])&&discussion(chat[i-1])?'paired':'';
      return reason?{is_system:true,role:'system',mes:'',is_user:!!player(m),backfillSkip:reason}:m;
    });
  }
  const omitted=(m,i)=>detached?.(i)||pages?.[i]?.muted || serviceRow(m) || skip(m) ||
    (i>0 && m && !m.is_user && chat[i-1]?.is_user && skip(chat[i-1]));
  if(!chat.some(omitted))return chat;
  return chat.map((m,i)=>omitted(m,i)?{is_system:true,role:'system',mes:''}:m);
}

/** 自动与手动共用的推进入口。只选择能完整执行的任务。 */
// Read only an eligible selected draft for foreground contact and task hints.
// An earlier held or replaced reply must not resurrect an old promise.
function selectionHistory(chat,store,floor){
  const raw=ctxInfo()?.chat;
  let clean=chat;
  for(let i=Math.max(0,chat.length-30);i<chat.length;i++){
    const m=chat[i];
    if(!m||m.is_user||m.is_system)continue;
    const view=store?.storyEditions?.[i]&&raw?.[i]&&commands.pages.inspect(store,raw,i);
    if(i<=floor&&!openPlanGraph(msgText(m))&&commands.compat.selected(m)&&!commands.compat.temporary(m)&&
       !(view&&(view.changed||view.blocked||view.stopped||view.transaction||view.pendingMvu||view.page?.ignore||view.page?.muted)))continue;
    if(clean===chat)clean=chat.slice();
    clean[i]={is_system:true,role:'system',mes:''};
  }
  return clean;
}

async function executeWorldAdvance({ c, provider, track, state, chat, correct, omitDigest, floor, remaining, curPlaceName = '', onProgress = null }) {
  const s = settings();
  chat=selectedHistory(chat);
  if (s.simRequestLimit>0) remaining=Math.min(remaining,s.simRequestLimit);
  const snapshot=await advanceBooks(c,track,state,floor);
  if(snapshot.skipped)return snapshot;
  const {dict:worldbookDict,books}=snapshot;
  if(!provider.valid()) throw Error("原档已变化");
  if (s.wbDictEnabled && s.wbAutoActivateMentioned && worldbookDict) {
    await autoActivateMentionedForChat(c, state, floor, chat, snapshot);
  }
  if(!provider.valid()) throw Error("原档已变化");
  const scene = guessScenePlace(state);
  const { excludeActorIds, excludeActorNames } = buildSimExclusions(c, state, s, worldbookDict);
  const customStoryTags = parseCustomStoryTags(s);
  const customExcludeTags = parseCustomExcludeTags(s);
  const promptOnlyRegexes = collectPromptOnlyRegexes(s);
  if(!provider.valid())throw Error('聊天已改变');
  const prefs=c.preferences({...chatStore()}), env=c.environment(books,chat,prefs), l=c.life(state);
  c.remember(state,floor);
  const recentFloorCount = [2, 4, 6, 8].includes(Number(s.simRecentFloors)) ? Number(s.simRecentFloors) : 4;
  const maxContextChars = c.DEFAULT_SIM_SAFETY_CHARS || 36000;
  const recheckIds=new Set(l.tasks.filter(t=>t.world===env.world).map(t=>t.id));
  const selectionText=m=>c.selectionText(m,{customStoryTags,customExcludeTags,promptOnlyRegexes});
  // Rank and verify contact against the same selected foreground. Do not
  // promote a cold character through withdrawn, unconfirmed or future text.
  const eligibleChat=selectionHistory(chat,chatStore(),floor);
  const excluded=[];
  const excludedIds=new Set(excludeActorIds);
  const playerName=currentUserName(),speakerName=currentSpeakerName();
  const pool = c.selectCandidates(state, {
    world:env.world, locked:env.locked,
    onExclude:(actor,reason)=>{
      if(!actor?.name)return;
      if(reason==='主角、当前视角或同名保护'){
        reason=actor.name===playerName?'玩家角色不参与后台行动':
          excludedIds.has(actor.id)||actor.name===speakerName?'当前视角或发言角色不参与后台行动':
          '姓名或别名与受保护角色重合';
      }
      excluded.push({who:actor.name,reason});
    },
    recheckIds, includeStandby:!!(prefs.warm||prefs.allow),
    focusPlaceId: scene, floor, limit: Math.max(12,state.actors.length), chat: eligibleChat.slice(-30),
    worldbookDict, excludeActorIds, excludeActorNames, preferOffscreen: true, coldStartMax:0,selectionText,
  });

  const since=commands.planning.previousCheck(chatStore(),floor);
  const individual=s.simDepth==='deep';
  const capacity=individual?Math.max(2,Math.min(6,Math.trunc(s.simDeepActors)||3)):Infinity;
  const {starts,storyMoment}=scheduledActions(c,state,env,floor,chat,track);
  const mw=c.ensureMacroWorld(state);
  const eligible=mw.events.some(e=>e.status==='active'&&(e.world?e.world===env.world:!env.locked));
  const crisis=!env.locked&&state.facts.slice(-8).some(x=>!x.isSecret&&!x.isFalse&&!x.retracted&&!x.pendingHistory&&!(x.floor>floor)&&
    (!x.world||x.world===env.world)&&!x.requiresAbilities?.length&&/战争|政变|封城|危机|灾害/.test(x.content));
  // A due world update already has a job for this cycle. Never add a
  // second call for leisure, or replace a regular operation short of funds.
  const ticking=s.macroEnabled!==false&&(eligible||crisis);
  if(ticking)mw.simRunsSinceMacro++;
  const macroDue=()=>c.shouldRunMacroWorld(state,{macroEverySimRuns:s.macroEverySimRuns||2});
  const lastAdvance=chatStore().simLastTurn;
  const allowDaily=remaining>=1&&!(ticking&&macroDue())&&!(lastAdvance>=floor)&&
    !storyMoment?.issue&&prefs.parallel!=='native';
  const rank=options=>commands.planning.rankTasks({...options,capacity,starts,allowDaily,lastAdvance});
  const selection=c.choose(state,prefs,pool,eligibleChat,currentUserName(),env,floor,rank,commands.actions,since,selectionText);
  // Keep the branch-local index out of prompts and saves. Only count entries.
  l.audit.seedCount=selection.seeds?.length||0;
  const {candidates:group,held,isolated}=selection.batch;
  const daily=selection.daily&&group.length>0;
  if(daily)for(const row of group)if(!l.tasks.includes(row.task))l.tasks.push(row.task);
  const needed=daily?1:individual?2+Math.min(capacity,group.length)
    :s.simDepth==='lite'?1:2;
  const constrained=group.length>0&&remaining<needed;
  let publicOnly=constrained&&selection.routine.length>0;
  let candidates=constrained?selection.routine:group;
  const ctx=c.policyContext(state,prefs,env,candidates,currentUserName(),commands.actions,chat);
  ctx.starts=starts;
  ctx.storyMoment=storyMoment;
  ctx.outlineGuard=expectSuite?.outline?.guard();
  ctx.publicOnly=publicOnly;ctx.daily=daily;ctx.correct=correct;ctx.background=snapshot.background;
  ctx.triggers=selection.evidence;
  if(daily)ctx.dailyEvidence=new Set(selection.material(candidates).state.facts.map(f=>f.id));
  ctx.reports=selection.reports;
  ctx.isolated=isolated&&!publicOnly;
  const mwPrivate=state.macroWorld?.events?.some(e=>e.isPublic===false||e.world&&e.world!==env.world);
  ctx.scoped=!!candidates.length&&(isolated||l.tasks.length>1||ctx.triggers.length>0||env.locked||mwPrivate);
  ctx.routine=new Map(selection.routine.map(x=>[x.actor.name,x.task.routineFactId]));
  const deferred=[...selection.deferred];
  if(!constrained)for(const [row,reason] of held)deferred.push({who:row.actor.name,reason});
  for(const {who,reason} of deferred){
    const i=l.audit.decisions.findIndex(t=>t.startsWith(who+' · '));
    if(i>=0)l.audit.decisions[i]=who+' · '+reason;
  }
  if(constrained)for(const row of selection.ready)if(!candidates.includes(row))
    deferred.push({who:row.actor.name,reason:'当前额度不足以完成原任务'});
  const screening=commands.planning.screenResult(selection,candidates,deferred,provider.diagnose,floor,excluded);
  if(prefs.parallel==='native')return {ok:true,skipped:'原卡优先，保留知情边界',callsUsed:0};
  if(s.macroEnabled!==false&&!ticking&&candidates.length)mw.simRunsSinceMacro++;
  const wantsMacro=!daily&&s.macroEnabled!==false && macroDue() &&
    (eligible||!env.locked&&candidates.some(x=>x.task.goal&&/势力|局势|战争|公会|商路|危机/.test(x.task.goal))||crisis);
  const merge=!publicOnly&&!isolated&&s.simDepth==='lite'&&wantsMacro&&!!candidates.length&&
    mw.events.every(e=>e.isPublic===true&&(!e.world||e.world===env.world)&&!e.interventions?.length);
  const macroProvider=wantsMacro&&!merge?{...provider,complete:provider.complete.bind(provider)}:null;
  c.wrapPolicy(provider,state,ctx,floor,merge);
  chat=chat.filter(m=>!c.parallelFloor(m));
  if(chatStore()?.cadenceMode==='relaxed'){
    const cfg={customStoryTags,customExcludeTags,promptOnlyRegexes,includeParallel:false,includeSnapshot:false};
    chat=chat.map((m,i)=>{
      if(!m||m.is_user||m.is_system||i<chat.length-recentFloorCount*2)return m;
      const raw=msgText(m);
      if(c.extractStoryDigest(raw,cfg))return m;
      const text=c.relaxedStory(raw,cfg);
      return text?{...m,mes:text}:m;
    });
  }
  if(!candidates.length&&!wantsMacro){
    const skipped=constrained?'剩余额度不足以完成整项任务，未发送':
      screening.reason+(eligible?' · 世界事件尚未到检查周期':'');
    return {ok:true,skipped,callsUsed:0,candidates:[],screening};
  }
  const common = {
    isolated:ctx.isolated,
    material:ctx.scoped&&!publicOnly?selection.material:null,
    publicBrief:publicOnly?commands.planning.publicBrief(candidates):'',
    provider, state, chat: chat || [], candidates, worldbookDict, floor,
    summarySoFar: omitDigest?'':[chatSummary(),!ctx.isolated&&!ctx.scoped&&commands.travel.brief(peekChatStore())].filter(Boolean).join('\n'),
    customPrompt: outlineBackground(s.simCustomPrompt),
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
  batch.estimate=Math.min(remaining,(publicOnly?1:needed)+(wantsMacro&&!merge?1:0));
  batch.selected=daily||publicOnly||s.simDepth==='lite'?candidates.length:0;
  let res;
  try {
    if(!candidates.length){
      batch.estimate=1;
      res={ok:true,events:[],summary:chatSummary(),callsUsed:0};
    } else if(daily){
      onProgress?.('正在推演人物日常（共用 1 次副 API）…');
      res=await c.runSimulation(common);
      res.depth='daily';
    } else if (publicOnly||s.simDepth === 'lite') {
      onProgress?.(publicOnly?'正在处理有公开依据的独立日常…':'精简推演中（1 次副 API）…');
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
  }catch(error){
    // Only a local preflight denial with zero sends can select another
    // already eligible job. A transport failure never enters this branch.
    if(error?.code!=='BUDGET_CAPACITY'||batch.calls||batch.reserved||batch.stopped||
       daily||publicOnly||s.simDepth==='lite'||!selection.routine.length||!provider.valid())throw error;
    publicOnly=ctx.publicOnly=true;
    ctx.isolated=false;
    deferred.splice(selection.deferred.length);
    candidates=selection.routine;
    ctx.names=candidates.map(x=>x.actor.name);
    batch.estimate=1;batch.selected=candidates.length;
    for(const row of selection.ready)if(!candidates.includes(row))
      deferred.push({who:row.actor.name,reason:'剩余预算不足以完成原任务'});
    res=await c.runSimulation({...common,candidates,publicBrief:commands.planning.publicBrief(candidates)});
  }
  if (!res.ok) return res;
  await provider.meter.close();
  if(publicOnly)res.publicBatch=true;
  res.deferred=[...deferred,...(res.deferred||[])];
  res.optional=res.optional||[];
  if(batch.stopped){res.partial=true;res.optional.push('后续请求已停止，请核对用量或剩余预算')}
  if(ctx.macroFailed){res.partial=true;res.optional.push('宏观回复不完整')}
  const afterBudget=Math.max(0,Number(remaining)-batch.calls);
  const separateMacro=!res.partial && !publicOnly && wantsMacro && !merge && afterBudget>0;
  if(wantsMacro&&!merge&&!separateMacro)res.optional.push('本轮宏观更新暂缓');
  if (res.skipped && !separateMacro) return res;
  if (!res.skipped) {
    selection.settleCues(candidates,!!res.partial);
    const done=new Set([...(res.completed||[]),...(res.idle||[]),...(res.unchanged||[])]);
    for(const x of selection.ready){
      if(x.independent){
        if(done.has(x.actor.name)||x.actor.lastSimFloor===floor||res.checked?.includes(x.actor.name))starts.checked(x.actor.name,floor);
        continue;
      }
      if(x.atDeadline&&x.deadlineOnly&&!res.partial&&(done.has(x.actor.name)||res.checked?.includes(x.actor.name))){
        x.task.checkedDeadline=x.task.deadlineFactId;
        x.task.checkedAt=floor;
      }
      if(done.has(x.actor.name)||x.actor.lastSimFloor===floor){
        x.task.miss=0;x.task.last=floor;
        commands.planning.restAfter(x,res,floor);
      }
      else if((daily||x.trigger)&&res.checked?.includes(x.actor.name)&&!res.partial){
        // Record only that this cue was checked. Empty output is not a decision to wait.
        x.task.checkedAt=floor;
      }else x.task.miss=Math.min(999,(Number(x.task.miss)||0)+1);
    }
    if(merge&&ctx.merged){
      res.macroResult={ok:true,applied:c.applyMacroUpdates(state,ctx.merged,{floor,rulings:ctx.rulings})};
      for(const e of mw.events)if(!e.world)e.world=env.world;
      res.macroRan=true;
    }
  }
  if(separateMacro){
    onProgress?.('正在更新世界事件…');
    const turnDigest = c.recentTurns(chat,3,{customStoryTags,customExcludeTags,promptOnlyRegexes})
      .map(t=>t.text||'').join('\n');
    // Macro policy and updates must never mutate a completed actor draft if
    // the optional second operation fails.
    const separate=cloneGraph(state);
    c.wrapPolicy(macroProvider,separate,{...ctx,isolated:false,scoped:false,names:[],indirect:[],triggers:[]},floor,false);
    const start=batch.calls;
    const mr=await c.runMacroWorldAdvance({
      state:separate,world:env.world,locked:env.locked,visible:c.publicExcerpt(separate,floor),books,chatText:turnDigest,floor,provider:macroProvider,
      customPrompt: outlineBackground(s.simCustomPrompt),fateOmenEnabled:s.macroFateOmenEnabled!==false,
    });
    if(!provider.valid())throw Error('原档已变化');
    if(!mr.ok){
      if(!candidates.length||res.skipped)return {ok:false,error:'世界事件未完成'};
      res.partial=true;
      res.optional.push('宏观更新未完成');
    }else{
      if(batch.stopped){res.partial=true;res.optional.push('宏观更新用量待核对')}
      for(const e of separate.macroWorld.events)if(!e.world)e.world=env.world;
      Object.assign(state,separate);
      if(res.skipped){delete res.skipped;res.summary=chatSummary();}
      res.macroRan=true;
      res.macroCallsUsed=batch.calls-start;
      res.macroResult=mr;
    }
    res.callsUsed=batch.calls;
  }
  const audit=c.life(state).audit;
  audit.actual=batch.calls;
  audit.selected=batch.selected;
  return { ...res, candidateNames: res.cast || candidates.map(x => x.actor.name) };
}

async function loadOperations() {
  return Promise.all([
    import(coreUrl('./src/core/services/guarded-step.mjs')),
    import(coreUrl('./src/core/adapters/host/operation.mjs')),
    import(coreUrl('./src/core/application/operations.mjs')),
    import(coreUrl('./src/core/application/advance.mjs')),
    import(coreUrl('./src/core/application/imports.mjs')),
    import(coreUrl('./src/core/application/fill.mjs')),
    import(coreUrl('./src/core/adapters/host/request-store.mjs')),
    import(coreUrl('./src/core/services/request-budget.mjs')),
    import(coreUrl('./src/core/domain/advance-plan.mjs')),
    import(coreUrl('./src/ui/request-budget.mjs')),
    import(coreUrl('./src/core/adapters/compat/rewrite.mjs')),
    import(coreUrl('./src/core/application/editions.mjs')),
    import(coreUrl('./src/core/application/withdraw.mjs')),
    import(coreUrl('./src/core/application/memory.mjs')),
    import(coreUrl('./src/core/application/story-clock.mjs')),
    import(coreUrl('./src/core/application/actions.mjs')),
    import(coreUrl('./src/core/application/book-sources.mjs')),
    import(coreUrl('./src/ui/book-analysis.mjs')),
    import(coreUrl('./src/core/domain/memory-time.mjs')),
    import(coreUrl('./src/core/application/outline.mjs')),
    import(coreUrl('./src/core/application/rewind.mjs')),
    import(coreUrl('./src/core/application/calendar-display.mjs')),
    import(coreUrl('./src/core/domain/prompt-budget.mjs')),
  ]);
}

async function loadBookData(value) {
  if(!value)throw Error('没有选择世界书');
  const ctx=ctxInfo(), embedded=value==='__embedded__';
  const data=embedded?ctx?.characters?.[ctx.characterId]?.data?.character_book:
    (await readNamedBook(ctx,value)).data;
  const source=commands.sources.inspect(embedded?'embedded':'bound',value,data);
  const {status}=source;
  if(status==='failed'||status==='partial')throw Error('所选世界书未读全，本次未导入');
  const view=commands.sources.inventory({embedded:embedded?data:ctx?.characters?.[ctx.characterId]?.data?.character_book,
    bound:embedded?await readNamedBook(ctx,bookContext().bound):{name:value,data},extra:{name:''},context:reviewContext(core,ctx)});
  return view.sources[embedded?0:1].usable;
}

function composeOperations(c,[service,host,app,advance,imports,fillApp,account,requests,planning,budgetUI,compat,editions,withdrawal,memory,time,actions,sources,bookUI,chronology,outlineTime,rewind,displayCalendar,promptBudget]) {
  const budget=requests.createBudgetService({
    store:account.createRequestStore(),settings,day:todayKey,save:persistSettings,reconcile:c.reconcileUsage,
  });
  const trigger=(ctx,owner)=>host.chatKey(ctx)+'.'+(ctx.chat.length-1)+'.'+(owner?.cadence?.cycle||0);
  const operations=app.createOperations({
    step:service.runGuardedStep,
    capture:options=>host.captureOperation({
      context:ctxInfo, read:()=>ctxInfo()?.chatMetadata?.[CHAT_KEY],
      previewing:()=>!!previewFixture || !currentBoot(),
      bind:(store,initialFloor,receiving=false)=>bindAdvance({store,initialFloor,
        receiptFloor:receiving?initialFloor:-1,watchState:false}),
      revision:store=>(revisions.get(store)||0)-(appearance.get(store)||0),
      writable:writableField,
      save:(store,next,head,fields)=>saveChatState(next,undefined,{store,head,fields}),
      emptyState:c.emptyState,
      policy:mode=>{
        if(!mode)return {};
        const s=settings(),ctx=ctxInfo(),char=ctx?.characters?.[ctx.characterId];
        return {route:s.provider,slot:s.activeSlot, daily:s.simDailyLimit,tokens:s.simTokenLimit,
          input:s.simInputLimit,cost:s.simCostLimit,
          request:s.simRequestLimit,mode:s.simDepth, actors:s.simDeepActors,events:s.simDeepEventsPerActor,
          auto:mode==='automatic'?[s.simEnabled,s.cadenceEpoch,s.simEveryTurns]:null,
          macro:[s.macroEnabled,s.macroEverySimRuns,s.macroFateOmenEnabled],
          tags:[s.customStoryTags,s.customExcludeTags,s.simRecentFloors,s.simCustomPrompt,collectPromptOnlyRegexes(s)],
          books:[s.wbDictEnabled,s.wbAutoActivateMentioned,s.importBook,s.wbDictCustom,char?.data?.character_book,
            char?.data?.extensions?.world,liveBookTurn()?.id||0],player:currentUserName()};
      },
    },options),
  });
  const start=advance.createAdvances({
    operations,clock:stamp,sceneFor:guessScenePlace,
    providerFor:(valid,automatic,signal,traceTicket)=>buildProvider(c,true,automatic,null,valid,signal,null,traceTicket),
    simulate:input=>correctedAdvance(input,args=>executeWorldAdvance({c,...args,
      onProgress:message=>{if(!args.provider.automatic && args.provider.valid())display(()=>refs?.advanceProgress?.(message));}})),
    macro:input=>correctedAdvance(input,async({state,chat,floor,provider,correct,track})=>{
      chat=selectedHistory(chat);
      const s=settings(),pack=await advanceBooks(c,track,state,floor);
      if(pack.skipped)return pack;
      const {books}=pack;
      if(!provider.valid())throw Error('原档已变化');
      const turns=c.recentTurns(chat,2,{ customStoryTags:parseCustomStoryTags(s),
        customExcludeTags:parseCustomExcludeTags(s),promptOnlyRegexes:collectPromptOnlyRegexes(s) });
      const prefs=c.preferences({...chatStore()}),env=c.environment(books,chat,prefs);
      c.remember(state,floor);
      c.wrapPolicy(provider,state,{...c.policyContext(state,prefs,env,[],currentUserName(),actions,chat),outlineGuard:expectSuite?.outline?.guard(),...scheduledActions(c,state,env,floor,chat,track),correct,background:pack.background},floor,false);
      return c.runMacroWorldAdvance({state,books,world:env.world,locked:env.locked,visible:c.publicExcerpt(state,floor),chatText:turns.map(t=>t.text||'').join('\n'),
        floor, provider,customPrompt: outlineBackground(s.simCustomPrompt),fateOmenEnabled:s.macroFateOmenEnabled!==false});
    }),
  });
  const bookValue=(obj,book)=>obj&&Object.hasOwn(obj,book)?obj[book]:undefined;
  const fill=fillApp.createFill({
    step:service.runGuardedStep,writer:host.dictionaryWriter,
    read:book=>{
      const s=settings();
      return {cache:bookValue(s.fillCache,book),list:bookValue(s.wbDictCustom,book),head:bookValue(s.fillHeads,book)};
    },
    available:(book,reset)=>{
      const s=settings();
      return writableField(s,'fillHeads')&&[s.fillCache,s.wbDictCustom].every(obj=>reset?
        Object.getOwnPropertyDescriptor(obj,book)?.configurable!==false:writableField(obj,book));
    },
    snapshot:(watch,slot,reset)=>{
      const s=settings(); c.initSlots(s);
      const state=chatStore()?.state;
      const same=bindAdvance(), source=host.graphText(state);
      const stamp=()=>{
        const cfg=settings(),route=reset?null:cfg.apiSlots[slot]?.config;
        const ctx=ctxInfo(),char=ctx?.characters?.[ctx.characterId];
        return JSON.stringify([watch(),route,host.profileInputs(ctx,route),cfg.simDailyLimit,cfg.simTokenLimit,
          cfg.simInputLimit,cfg.simCostLimit,
          char?.data?.character_book,char?.data?.extensions?.world]);
      };
      const initial=stamp();
      return {draft:source?JSON.parse(source):c.emptyState(),valid:()=>!previewFixture && currentBoot() && same() &&
        host.graphText(state)===source && initial===stamp() && same()};
    },
    providerFor:(slot,valid)=>buildProvider(c,false,false,slot,valid),
    budget:()=>{const cfg=settings();return c.budgetLeft(cfg.simDailyDate===todayKey()?cfg.simDailyCount:0,cfg.simDailyLimit)},
    config:book=>readSelectedWorldbook(c,book,true),batchSize:c.FILL_BATCH_SIZE,
    select:c.selectFillCandidates,apply:c.applyFillToDictionary,run:c.runFill,
    publish:(book,next,head,reset)=>{
      const s=settings();
      return publishChanges([[s.wbDictCustom,book,next.list,reset],[s.fillCache,book,next.cache,reset],
        [s,'fillHeads',{...s.fillHeads,[book]:head}]]);
    },
    notify:()=>{invalidateBooks();persistSettings();},
  });
  const pages=editions.createEditions(compat,m=>c.finalMarkup(msgText(m)),raw=>{
    const block=c.graphMarkup(raw).match(/<ep_delta>[\s\S]*?<\/ep_delta\s*>/i);
    return block&&c.parseDelta(block[0]);
  });
  return { promptBudget, displayCalendar, travel:rewind.createTravel(c,withdrawal.withdraw,publishChanges), captureVisit:host.captureVisit, capturePromptOpening:host.capturePromptOpening, chronology,outlineTime,bookUI,previewCost:requests.previewCost,sources,actions,memory, pages, prune:withdrawal.prune,clock:time.createStoryClock(c,compat,pages,publishChanges),compat,withdraw:withdrawal.withdraw,reconstruct:withdrawal.reconstruct,start, fill, planning, budget, budgetUI, trigger, profileInputs:host.profileInputs, importData:imports.createImports(c,operations) };
}

const skippedSelection=new WeakMap();
// Only non-business diagnostics can be published outside a successful commit.
async function advanceNow(kind,floor,store,cycle,reason=kind,originTicket=null){
  const s=settings(), c=core, automatic=kind==='automatic';
  const chat=ctxInfo()?.chat;
  if(!store||!chat||chatStore()!==store||previewFixture||!currentBoot())return {status:'stale'};
  if(kind==='macro'&&store.livingPrefs?.parallel==='native')return {status:'skipped',reason:'原卡优先，未发送请求'};
  if(automatic&&(!s.simEnabled||c.isNonStoryReply?.(msgText(chat[floor]),chat[floor]?.extra)))return {status:'skipped'};
  if(commands.pages.waiting(store,chat)||commands.pages.local(store).fault)
    return {status:'busy',reason:'请先确认最终稿与本稿变量，暂不推进'};
  if(automatic)liveStep(store,cycle,'正在检查额度和行动条件',0);
  c.initSlots(s);
  const remaining=c.budgetLeft(s.simDailyDate===todayKey()?s.simDailyCount:0,s.simDailyLimit);
  const lost=commands.actions.lostChoices(store.state,chat);
  if(lost.size){
    for(const i of lost)withdrawRevision(store,i);
    return {status:'stale',reason:'本档的救援选择已变化，已停用旧结果。'};
  }
  // Capture diagnostic ownership synchronously BEFORE awaiting commands.start
  const advanceLog = c.logger?.forScope?.() || c.logger;
  let traceTk = null;
  let ownsTempOp = false;
  try {
    if (diagTraceSuite?.store) {
      traceTk = kind === 'automatic' ? originTicket : null;
      if (!traceTk) {
        traceTk = diagTraceSuite.store.beginOperation({
          kind: kind === 'manual' ? 'manual_advance' : (kind === 'macro' ? 'manual_action' : 'story'),
          floorHint: Number.isSafeInteger(floor) ? floor : null,
          isolated: kind !== 'automatic',
          config: diagTraceSuite.host?.readSafeConfig?.(),
        });
        ownsTempOp = true;
      }
    }
  } catch { /* diagnostic only */ }
  const result=await commands.start({kind,floor,chat,depth:s.simDepth,cycle,remaining,reason,owner:store,traceTicket:traceTk});
  if(result.status==='stale'||(result.same&&!result.same())||chatStore()!==store){
    try {
      if (traceTk && ownsTempOp) diagTraceSuite?.store?.finishStoryPhase(traceTk, { outcome: 'stale', reason: 'chat_switched' });
    } catch { /* diagnostic only */ }
    return {status:'stale'};
  }
  const {status,audit,info}=result;
  if(status==='busy'){
    try {
      if (traceTk && ownsTempOp) diagTraceSuite?.store?.finishStoryPhase(traceTk, { outcome: 'skipped', reason: 'none' });
    } catch { /* diagnostic only */ }
    return result;
  }
  if(status==='failed'||status==='cancelled'||status==='skipped'&&/额度|预算|用完|未配置/.test(result.reason||''))
    commands.actions.interrupt(store.state,floor,publishChanges);
  if(status==='rejected')result.reason ||= '无法确认写入，已保留原档';
  if(kind!=='macro'){
    if(status==='accepted'){
      s.simLastResult=info;
      if(!info?.partial)publishChanges([[store,'revisionImpact',null,true]]);
      s.simLastSkip=null;
    }else if(status==='skipped'){
      s.simLastSkip={at:stamp(),floor,kind,reason:result.reason,callsUsed:audit.calls,diagnosis:audit.diagnosis};
      skippedSelection.set(store,{entry:s.simLastSkip,lines:result.screening?.lines||[]});
      s.simLastResult=null;
      publishChanges([...(automatic?[[store,'lastCycle',audit]]:[]),[store,'lastSimReport',null]]);
    }else{
      const report={at:stamp(),floor,ok:false,diagnosis:audit.diagnosis,error:result.reason||'未写入推演结果',callsUsed:audit.calls,cycle,reasons:reason};
      s.simLastResult=report;
      s.simLastSkip=null;
      // Never mask a failed commit by doing a second write in finally.
      if(status==='failed')publishChanges([[store,'lastSimReport',report],...(automatic?[[store,'lastCycle',audit]]:[])]);
    }
  }
  display(()=>{
    if(status==='failed'||status==='rejected'||info?.partial)
      advanceLog?.warn('simulate',(status==='rejected'?'未能保存':info?.partial?'部分完成':'推进失败')+
        ' · '+((status==='rejected'&&result.reason)||audit.diagnosis||result.reason||'未能完成本步'),audit);
    else advanceLog?.info('simulate',kind+' · '+status,audit);
  });
  try {
    const col = diagTraceSuite?.collector;
    if (col && traceTk) {
      noteDiagnostic(traceTk,{kind:'advance',floor,stage:automatic?'自动推进':'手动处理',
        reason:result.reason||(status==='accepted'?(info?.partial?'部分完成':'已处理'):'未记录原因'),calls:audit?.calls});
      col.recordAdvanceAndBudget(traceTk, {
        status: info?.partial ? 'partial' : status,
        reason: result.reason,
        callsUsed: Number.isSafeInteger(audit?.calls) ? audit.calls : null,
        eventsCount: Number.isSafeInteger(info?.events) ? info.events : null,
        partial: Boolean(info?.partial),
      });
      if (ownsTempOp) {
        diagTraceSuite.store.finishStoryPhase(traceTk, {
          outcome: status === 'accepted' ? (info?.partial ? 'partial' : 'completed') : (status === 'skipped' ? 'skipped' : 'failed'),
        });
      }
    }
  } catch { /* diagnostic only */ }
  persistSettings();
  return result;
}
function liveCycle(store){
  if(!store)return '';
  const run=commands.pages.local(store).live;
  return run?'当前自动检查 #'+run.floor+' · 周期 '+run.cycle+' · '+run.step+' · 实发 '+run.calls+' 次':'';
}
function liveStep(store,cycle,step,calls){
  const data=commands.pages.local(store);
  if(!data.live||data.live.cycle!==cycle||chatStore()!==store)return;
  if(!step)delete data.live;
  else Object.assign(data.live,{step,...(calls==null?{}:{calls})});
  display(()=>refs?.paintSim?.());
}
async function maybeRunWorldAdvance(floor, store, cycle, reason='interval', originTicket=null) {
  const autoLog = core?.logger?.forScope?.() || core?.logger;
  try {
    const r=await advanceNow('automatic',floor,store,cycle,reason,originTicket);
    if(chatStore()!==store)return;
    if (r.status==='stale') {liveStep(store,cycle,'本次已失效，未写入');return;}
    liveStep(store,cycle,r.status==='busy'?r.reason:r.status==='cancelled'?'已取消':r.audit?'':'已跳过');
    for(const key of ['paintStatus','paintProvider','paintSim','paintArcs','paintMacro','paintLog','paintBrowser']){
      display(()=>refs?.[key]?.());
    }
  } catch { liveStep(store,cycle,'已中断，不重发');display(()=>autoLog?.warn('simulate','自动推进中断，不重发')); }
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
      policy: { mode: s.bridgeMode || 'auto', coopActive: false, yieldDeltaRule: false, parseHaroDelta: false, yieldFloorMask: false, skipHaroPrompts: false },
    };
  }
  const ctx=ctxInfo();
  const env = c.detectHaroEnvironment({
    globalObj: globalThis,
    extSettings: extensionSettings(),
    chatId: ctx?.chatId,
    chatMetadata: ctx?.chatMetadata || null,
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
    if(!core?.DELTA_HIDE_REGEX||!core?.HARO_HIDE_REGEX)return out;
    const deltaPattern=core.DELTA_HIDE_REGEX,haroPattern=core.HARO_HIDE_REGEX;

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

    const otherHaroRegexActive=core.haroDisplayCovered(es.regex);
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

// Record only a classification, not text. The host can still transform the
// request after this hook, so this is not a receipt from the model.
function graphRuleCheck(messages, rule) {
  if (!rule) return {};
  let assistant = false;
  for (const m of messages) {
    if (!['system','developer','assistant'].includes(m?.role)) continue;
    const content = Array.isArray(m.content)
      ? m.content.map(p => typeof p === 'string' ? p : typeof p?.text === 'string' ? p.text : '').join('')
      : m.content;
    if (typeof content !== 'string' || !content.includes(rule)) continue;
    if (m.role !== 'assistant') return {graphRule:true, ruleCheck:'system'};
    assistant = true;
  }
  return {graphRule:false, ruleCheck:assistant ? 'assistant' : 'missing'};
}

// Observe only the current foreground request. The host can also build
// previews, tool calls or summaries while a story turn is still in flight.
// Some hosts make a shallow filtered list in createGenerationParameters.
// Bind ordered message objects AND their text, never just a prompt checksum.
function samePreparedList(watch,list,data,ctx){
  const cc=ctx.chatCompletionSettings;
  if(!cc?.chat_completion_source||cc.chat_completion_source!==data.chat_completion_source||
    typeof data.stream!=='boolean'||typeof data.model!=='string'||!data.model.trim()||
    !Number.isSafeInteger(data.max_tokens)||data.max_tokens!==cc.openai_max_tokens)return false;
  const snap=watch.assembled;
  return !!snap&&snap.length===list.length&&snap.every(([m,role,body,name],i)=>
    list[i]===m&&role===m.role&&body===m.content&&name===m.name);
}

// Only use template signals from system messages. An old player turn may
// quote any of these tags, including a complete previous discussion.
function recorderFrame(list) {
  const sequence=['正文开始','历史开始','深度900分界','深度2分界','历史结束','正文结束'];
  const at=[];
  let slot=0, discussion=0, contract=0, protocols=0, closed=0, template=0;
  let story=false, doneOnly=false, recorder=false;
  for (const [i,m] of list.entries()) {
    if((m?.role!=='system' && m?.role!=='developer') || typeof m.content!=='string') continue;
    const text=m.content;
    if(text.includes('<|命定_场外原生|>'))return null;
    if(text.includes('<|命定_场外讨论|>')){
      if(at.length)return null;
      discussion++;
    }
    for(const x of text.matchAll(/<\|命定_(正文开始|历史开始|深度900分界|深度2分界|历史结束|正文结束)\|>/g)){
      if(x[1]!==sequence[at.length])return null;
      at.push(i);
    }
    if(at.length===1 && text.includes('<VOID_output_contract id="RECORDER_OUTPUT">'))contract++;
    if(at.length<5)continue;
    slot+=text.split('<|命定_运行规则区|>').length-1;
    if(text.includes('</recorder_output>'))recorder=true;
    if(text.includes('<VOID_after_format_protocols target="recorder_after_format">'))protocols++;
    if(protocols && text.includes('</VOID_after_format_protocols>'))closed++;
    if(closed && /<VOID_output_assembler>\s*<recorder_output>/.test(text) &&
       /<\/recorder_body>\s*<recorder_after_format>/.test(text) &&
       /<\/recorder_after_format>\s*<\/recorder_output>\s*<\/VOID_output_assembler>/.test(text)){
      template++;
      story=/<gametxt>[\s\S]*?<\/gametxt>\s*<\/recorder_body>/.test(text);
      doneOnly=/<recorder_after_format>\s*<recorder_done\s*\/>\s*<\/recorder_after_format>/.test(text);
    }
  }
  if(!recorder || slot!==1 || at.length!==sequence.length || discussion>1)return null;
  const complete=contract===1 && protocols===1 && closed===1 && template===1;
  return {at,discussion:!!discussion,sleep:complete && !!discussion && !story && doneOnly,
    afterFormat:complete && story && !discussion};
}

// This merge folds the whole history, including its system injections, into
// the player row. Keep only our own verified rule in leading system space.
// Never rewrite a preset, a template, a quoted rule or a player message.
function preserveRulePosition(list,watch){
  if(!watch.issued||!Object.isExtensible(list)||Object.isSealed(list)||
     !list.every(m=>m&&typeof m.content==='string'&&!m.tool_calls?.length&&!m.tool_call_id&&m.role!=='tool'))return;
  const candidate=list.findIndex(m=>m.role==='system' && m.content===watch.body && (!m.name||m.name===core.DELTA_RULE_ID));
  if(candidate<0 || list.some((m,i)=>i!==candidate && m.content.includes(watch.body)))return;
  const old=watch.item=list[candidate];
  const frame=recorderFrame(list);
  if(!frame || frame.discussion)return;
  const {at}=frame;
  if(candidate<=at[1]||candidate>=at[4]||!list.slice(at[1]+1,at[4]).includes(watch.user))return;
  const body=frame.afterFormat ? core.buildDeltaRule('recorder_after_format') : old.content;
  const item=body===old.content?old:{...old,content:body};
  const first=list.findIndex(m=>m.role!=='system');
  const pos=Math.min(at[0],first<0?at[0]:first);
  list.splice(candidate,1);
  list.splice(pos,0,item);
  watch.body=body;
  promptRun?.promptMeter?.adjustRule(body);
  watch.positioned=true;
  watch.item=item;
  if(SCRIPT_MODE)issuedReminders.set(item,body);
  watch.report.rulePosition='outside';
  if(frame.afterFormat)watch.report.ruleFormat='recorder_after_format';
}

function bindRuleCheck(run, list, body, report, origin, proof) {
  if (!run || run !== promptRun || run.type !== 'normal' || !body || !report || !Array.isArray(list)) return;
  const ctx = ctxInfo(), input = ctx?.chat?.at(-1);
  if (!input?.is_user || input.is_system || run.owner !== ctx.chatMetadata ||
      !run.matches(ctx) || run.epoch !== simulationEpoch || run.stopping) return;
  const user = list.findLast(m => m?.role === 'user' && !m.injected);
  if (!user) return;
  run.ruleWatch = {list, user, input, text:msgText(input), slot:input.swipe_id,
    length:ctx.chat.length, body, report, origin, state:activeState(),
    issued:!!proof, prepared:proof?.prepared, outgoing:user.content};
  if(proof&&!report.memoryStop&&settings().autoGraph&&!currentBridgeContext(core).policy.yieldDeltaRule)
    preserveRulePosition(list,run.ruleWatch);
  noteRule(run,'规则来源',origin==='native'?'扩展插入':origin==='script'?'助手脚本处理':'未观察到原生插入');
  if(report.rulePosition==='outside')noteRule(run,'规则位置',report.ruleFormat==='recorder_after_format'?'已移到合并区外，使用附加区末尾格式':'已移到合并区外');
  report.ruleOrigin = origin;
  report.rulePrompt = report.ruleCheck;
  display(()=>paintReport());
}

// Restore only a complete, static directive that this run actually put in its
// own request. No tokenizer API, network call, truncation or stored chat edit.
function ruleRoom(ctx, data, rule) {
  const cc=ctx.chatCompletionSettings;
  const limit=Number(cc?.openai_max_context), configured=Number(cc?.openai_max_tokens);
  const output=Math.max(Number(data.max_tokens ?? configured),Number(data.max_completion_tokens ?? configured));
  if(![limit,configured,output].every(n=>Number.isSafeInteger(n)&&n>0))return false;
  // Conservative upper estimate for plain text, including role wrapping,
  // the reply allowance, and extra room for the provider's framing.
  let left=limit-Math.max(configured,output)-512-32-3*rule.length;
  for(const m of data.messages){
    if(!m || !['user','assistant','system','developer'].includes(m.role) ||
       typeof m.content!=='string' || m.tool_calls?.length || m.tool_call_id ||
       m.media?.length || m.images?.length || m.invocations?.length ||
       m.reasoning_details?.length || m.reasoning_blocks?.length || m.native_parts?.length ||
       (m.reasoning!=null && typeof m.reasoning!=='string') || (m.signature!=null && typeof m.signature!=='string') ||
       (m.name!=null && typeof m.name!=='string'))return false;
    left-=32+3*(m.content.length+(m.name?.length||0)+(m.reasoning?.length||0)+(m.signature?.length||0));
    if(left<0)return false;
  }
  return left>=0;
}

function restoreRule(ctx, data, run, watch) {
  const list=data.messages, input=watch.input;
  if(!watch.issued || run.ruleRestored || run.pendingStop || run.stopping ||
     watch.report.memoryStop || previewFixture || data.type!=='normal' || data.dryRun ||
     (ctx.mainApi && ctx.mainApi!=='openai') || (list!==watch.list && !samePreparedList(watch,list,data,ctx)) ||
     data.isQuiet || data.quiet || data.json_schema || data.jsonSchema || data.response_format?.type==='json_schema' || data.response_format?.type==='json_object' ||
     data.tools?.length || data.functions?.length || data.tool_choice ||
     watch.state!==activeState() || currentBridgeContext(core).policy.coopActive ||
     core.catgod.layout(list) || input.extra?.world_engine_non_story || input.extra?.is_hidden || input.extra?.isSmallSys ||
     input.extra?.tool_invocations?.length || watch.body!==core.buildDeltaRule())return 'unverified';
  const i=list.findLastIndex(m=>m?.role==='user'&&!m.injected);
  if(i<0 || list.indexOf(watch.user)!==i || list[i]!==watch.user || typeof watch.user.content!=='string' ||
     watch.user.content!==watch.outgoing || !watch.outgoing.trim() || !watch.text.trim() ||
     (watch.outgoing!==watch.text && watch.outgoing!==watch.prepared) ||
     !Object.isExtensible(list) || Object.isSealed(list))return 'unverified';
  // A renamed, split or partially edited directive is not proof of loss.
  if(list.some(m=>m?.name===core.DELTA_RULE_ID || (typeof m?.content==='string' &&
       /本回合建图|ep_delta|写完正文后，另起一行输出|把整段放在\s*<ep_|<<<\|catgodml\|/i.test(m.content))))return 'partial';
  if(!ruleRoom(ctx,data,watch.body))return 'budget';
  // No async gap. Insert immediately before the same live input. Mark the
  // run, not the array, so a repeated event cannot restore it a second time.
  list.splice(i,0,{role:'system',content:watch.body});
  run.ruleRestored=true;
  return 'restored';
}

function observeRuleDelivery(list, stage, type, data) {
  try {
    const run=promptRun, watch=run?.ruleWatch;
    if(!watch || run.stopping || run.type!=='normal' || (stage==='settings' && type!=='normal') ||
       !Array.isArray(list) || !currentBoot() || simulationEpoch!==run.epoch) return;
    const ctx=ctxInfo();
    if(!ctx || !run.matches(ctx) || ctx.chatMetadata!==run.owner || nativeDisabled(ctx) ||
       ctx.chat===list || ctx.chat?.length!==watch.length || ctx.chat.at(-1)!==watch.input ||
       msgText(watch.input)!==watch.text || watch.input.swipe_id!==watch.slot) return;
    const positioned=watch.positioned&&list.some(m=>m?.role==='system'&&m.content===watch.body);
    const envelope=positioned&&list.some(m=>m?.role==='user'&&typeof m.content==='string'&&
      m.content.includes('<Participant_input>')&&m.content.includes('</Participant_input>')&&
      watch.outgoing?.trim?.()&&m.content.includes(watch.outgoing.trim()));
    if(list!==watch.list && !list.includes(watch.user)&&!envelope){
      noteRule(run,stage==='settings'?'请求参数':'酒馆组装','当前列表无法与原用户消息对应，未核实');return;
    }
    if(stage==='assembled' && watch.report.ruleAssembled)return;
    const s=settings(), report=watch.report;
    if(s.lastReport!==report || !s.autoGraph || matchesOffstage(watch.input) ||
       currentBridgeContext(core).policy.yieldDeltaRule ||
       core.isAuxiliaryToolRequest?.({type:run.type,messages:list})?.isAux ||
       core.catgod.isAuxiliary(list,core.catgod.layout(list)) ||
       core.detectNonStoryMode?.({ctx,userInput:lastUserTextFromList(list),manualOoc:s.oocMode})?.isNonStory)return;
    let check=graphRuleCheck(list,watch.body);
    if(stage==='assembled'){
      watch.assembled=list.filter(m=>m&&typeof m==='object').map(m=>[m,m.role,m.content,m.name]);
      noteRule(run,'酒馆组装',measuredRule(check.ruleCheck));
      report.ruleAssembled=check.ruleCheck;
    }
    if(stage==='settings'){
      noteRule(run,'请求参数 · 补回前',measuredRule(check.ruleCheck));
      report.ruleSettings=check.ruleCheck;
      delete run.ruleWatch;
      if(check.ruleCheck==='missing' && watch.issued && !run.ruleRestored) {
        report.ruleRecovery=restoreRule(ctx,data,run,watch);
        if(report.ruleRecovery==='restored')check=graphRuleCheck(list,watch.body);
        noteRule(run,'补回结果',({restored:'已在同一请求补回一次',partial:'可能仍有规则片段，未补回',
          budget:'余量不足或无法核实，未补回',unverified:'补回条件未确认'})[report.ruleRecovery]||'未补回');
      } else if(check.ruleCheck==='missing')noteRule(run,'补回结果','缺少可核实的同轮插入依据或已尝试补回');
      noteRule(run,'最终参数检查',measuredRule(check.ruleCheck));
    }
    Object.assign(report,check);
    if(stage==='settings')run.graphCheck={user:watch.input,slot:watch.slot,text:watch.text,length:watch.length,
      status:report.ruleRecovery==='restored'?'restored':check.ruleCheck};
    display(()=>paintReport());
  }catch{ /* diagnostics must never interfere with generation */ }
}

function ruleDetail(rep) {
  if(!rep.ruleOrigin)return '';
  const status=x=>x==='system'?'系统消息':x==='assistant'?'助手消息':x==='missing'?'未找到完整规则':'未核实';
  const start=rep.ruleOrigin==='native'?'已加入':rep.ruleOrigin==='script'?'脚本处理':'未观察到原生插入';
  return '<div class="we-kv-row"><span class="we-kv-k">建图规则</span><span class="we-kv-v">'+
    '初始 '+start+(rep.rulePosition==='outside'?' · 已将建图规则单独放在合并区外':'')+
    (rep.ruleFormat==='recorder_after_format'?' · 建图块放在预设附加区末尾':'')+' · 提示词 '+status(rep.rulePrompt)+' · 酒馆组装 '+status(rep.ruleAssembled)+
    ' · 请求参数 '+status(rep.ruleSettings)+
    (rep.ruleRecovery==='restored'?' · 已在同一请求补回 1 次':
     rep.ruleRecovery==='budget'?' · 未补回（余量不足或无法核实）':
     rep.ruleRecovery==='partial'?' · 未补回（可能仍有规则片段）':
     rep.ruleRecovery==='unverified'?' · 未补回（条件未确认）':'')+'</span></div>';
}

function injectDeltaRule(chat) {
  const c = core;
  if (!c?.buildDeltaRule) return;
  // A title in a user quote or old reply cannot stand in for this turn's rule.
  const body=c.buildDeltaRule();
  if (chat.some(m => m?.is_system && m.name===c.DELTA_RULE_ID && msgText(m)===body)) return body;

  // ST and Luker map the host's narrator type to system in setOpenAIMessages.
  // Only mark our own fixed instructions, never player or generated text.
  const rule = { is_system: true, extra: { type: 'narrator' }, mes: body, name: c.DELTA_RULE_ID };

  // 插到最后一个 user 消息之前；找不到就追加到末尾
  let idx = -1;
  for (let i = chat.length - 1; i >= 0; i--) {
    if (chat[i]?.is_user) { idx = i; break; }
  }
  if (idx >= 0) chat.splice(idx, 0, rule);
  else chat.push(rule);
  return rule.mes;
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
// Native chat history loses the system flag during host conversion. Match only
// the exact blocks issued for this chat, never a user-supplied label or old state.
const nativeInsertions = new WeakMap();
let promptRun = null;
function beginPromptRun(type,ctx,opening=true) {
  const opKind = type === 'swipe' ? 'swipe' : (type === 'regenerate' ? 'regenerate' : (type === 'quiet' ? 'tool' : 'story'));
  const reattempt = type === 'swipe' || type === 'regenerate';
  const isolated = type === 'quiet';
  const floorHint = Array.isArray(ctx?.chat) ? ctx.chat.length : null;
  const groupKey = reattempt && floorHint !== null ? `floor:${Math.max(0, floorHint - 1)}` : '';
  const traceTicket = diagTraceSuite?.store?.beginOperation({
    kind: opKind,
    groupKey,
    floorHint,
    reattempt,
    isolated,
    config: diagTraceSuite?.host?.readSafeConfig?.(),
  }) || null;
  promptRun={type,matches:commands?.captureVisit(ctx) ?? (()=>false),owner:ctx?.chatMetadata,chatId:ctx?.chatId,epoch:simulationEpoch,traceTicket};
  recentReceiptTrace=null;
  noteDiagnostic(traceTicket,{kind:'session',stage:opening?'生成开始':'同档重新核对',
    reason:opening?'已记录当前访问，后续单独核验身份':'外层已变更，消息和存档依据一致。仅继续本次正文，旧凭据不沿用。'});
  if(opening && type==='normal' && commands && !previewFixture)
    promptRun.opening=commands.capturePromptOpening(ctx,promptRun.owner,CHAT_KEY,revisions);
}

// The one exception to exact metadata ownership is before the first prompt
// hook. Never rebind an in-flight operation, world-book observation or receipt.
// A parallel generateRaw can emit PROMPT_READY without a type before the
// main turn. It must not receive this chat's material or consume the opening.
function skipUnboundPrompt(data,messages) {
  const run=promptRun;
  if(!run?.opening)return false;
  const ctx=ctxInfo();
  if(ctx?.chatMetadata===run.owner)return false;
  if(!SCRIPT_MODE || !core || (data.type && data.type!=='normal') || data.quiet || data.isQuiet)return true;
  if(core.isAuxiliaryToolRequest?.({type:run.type,eventData:data,messages})?.isAux ||
     core.catgod.isAuxiliary(messages,core.catgod.layout(messages)))return true;
  const user=messages.findLast(m=>m?.role==='user');
  if(!user||user.injected||typeof user.content!=='string')return true;
  const input=ctx?.chat?.at(-1);
  const text=msgText(input).replace(/\r/g,'').trim();
  const sent=user.content.replace(/\r/g,'').trim();
  return !text || !(sent===text || input?.name && sent===input.name+': '+text);
}

function claimOpening(normal) {
  const run=promptRun, same=run?.opening;
  if(!same)return;
  run.opening=null;
  const ctx=ctxInfo();
  if(!normal||!ctx||run.owner===ctx.chatMetadata||run.type!=='normal'||
     run.epoch!==simulationEpoch||run.stopping||run.pendingStop||run.observed||
     run.tables||run.receiptBook||run.used||pendingGenReport||offstageTurn||
     previewFixture||!currentBoot()||nativeDisabled(ctx)||!same(ctx))return;
  if(run.traceTicket)diagTraceSuite?.store?.finishStoryPhase(run.traceTicket);
  // Take a new, strict visit. Carry no work or diagnostic ticket from the old one.
  beginPromptRun('normal',ctx,false);
}

function catgodChat(c, frame) {
  try {
    const ctx = ctxInfo();
    return c.catgod.isChat(ctx?.chatCompletionSettings, globalThis.CatGodOracle,
      ctx?.chatMetadata?.catgod_oracle?.oracleState, frame,
      () => JSON.parse(globalThis.localStorage?.getItem('CatGod_Oracle_State') || 'null'));
  } catch { return false; }
}
// A decision belongs to one generation and one live input. Do not carry it
// across a cancel, a chat switch, an edited input or a later ordinary turn.
let offstageTurn = null;
function rememberOffstage() {
  const ctx=ctxInfo(), input=ctx?.chat?.at(-1);
  offstageTurn={run:promptRun,matches:commands.captureVisit(ctx),owner:ctx?.chatMetadata,chatId:ctx?.chatId,epoch:simulationEpoch,
    input,text:msgText(input),slot:input?.swipe_id,length:ctx?.chat?.length};
}
function matchesOffstage(input) {
  const t=offstageTurn,ctx=ctxInfo();
  return !!t && t.matches(ctx) && t.run===promptRun && t.epoch===simulationEpoch && t.owner===ctx?.chatMetadata &&
    t.chatId===ctx?.chatId && input===t.input && input?.swipe_id===t.slot && msgText(input)===t.text;
}

// A host can prepare the same generation twice. Consuming 'once' changes
// the setting for the next turn, never the decision on this live input.
function offstageDecision(c,s,run,list,chatMode,assembled=false){
  const ctx=ctxInfo();
  if((run || (assembled && !SCRIPT_MODE)) && matchesOffstage(ctx?.chat?.at(-1)))return offstageTurn;
  const mode=c.detectNonStoryMode?.({ctx,userInput:lastUserTextFromList(list),manualOoc:s.oocMode});
  const discussion=assembled && !mode?.isNonStory && !chatMode &&
    list.some(m=>m?.role==='system' && typeof m.content==='string' && m.content.includes('<|命定_场外讨论|>')) &&
    recorderFrame(list)?.sleep;
  if(!mode?.isNonStory && !chatMode && !discussion)return null;
  rememberOffstage();
  const turn=offstageTurn;
  turn.manual=s.oocMode!=='off';
  turn.reason=mode?.reason || (discussion?'预设讨论模式':'小猫场外聊天');
  if(s.oocMode==='once'){
    s.oocMode='off';
    persistSettings();
    display(()=>{refs?.syncOocUi?.();refs?.paintStatus?.()});
  }
  return turn;
}

// Only withdraw an unambiguous copy of the directive this turn inserted.
// A late mode signal must not erase a quotation, a preset or a foreign rule.
function withdrawTurnRule(messages,run,pending){
  const watch=run?.ruleWatch;
  const input=ctxInfo()?.chat?.at(-1);
  const row=watch?.item;
  if(row && messages.includes(row) && row.role==='system' && row.content===watch.body){
    messages.splice(messages.indexOf(row),1);
  }else if(run && pending?.run===run && pending.epoch===simulationEpoch && pending.input===input &&
      pending.text===msgText(input) && pending.slot===input?.swipe_id && pending.state===activeState()){
    const rule=pending.issued.find(b=>b.rule && b.proof);
    const matches=rule && messages.filter(m=>m?.role==='system' && m.content===rule.body &&
      (!m.name||m.name===core.DELTA_RULE_ID) && !m.tool_call_id && !m.tool_calls?.length);
    if(matches?.length===1)messages.splice(messages.indexOf(matches[0]),1);
  }
  if(run){delete run.ruleWatch;delete run.graphCheck;}
}

function lastUserTextFromList(list) {
  if (!Array.isArray(list)) return '';
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i];
    if (m && (m.is_user || m.role === 'user')) return msgText(m);
  }
  return '';
}

// Read only the current live turn. Never borrow an earlier address from history.
function frontPerspective(c,s,state){
  const ctx=ctxInfo(), m=ctx?.chat?.at(-1);
  const live=ctx?.groupId==null && (m?.is_user || m?.role==='user') && !m.is_system &&
    !m.extra?.is_hidden && commands.compat.selected(m);
  const base=c.resolvePerspective(state,{
    manualSpeaker:s.manualSpeaker, charName:currentSpeakerName(), userName:currentUserName(), throughFloor:ctx?.chat?.length-1,
    mode:s.perspectiveMode, includeUserInPresent:s.includeUserInPresent===true,
    turn:live ? c.storyUserText(msgText(m)) : '',
  });
  if(!live||!s.interceptorEnabled||s.perspectiveMode==='strict'||ctx?.groupId!=null||
     commands.pages.unsettled?.(ctx?.chatMetadata?.[CHAT_KEY],ctx?.chat)||
     commands.compat.temporary(m)||matchesOffstage(m)||s.oocMode!=='off')return base;
  return commands.memory.requestedView(state,base,c.storyUserText(msgText(m)),currentUserName(),ctx.chat.length-1);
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
  if (skipPromptHook()) return;
  if (!isolatePrompt(chat)) return;
  claimOpening(!SCRIPT_MODE && type==='normal');
  const s = settings();
  // Even with every prompt feature off, simulation still consumes replies.
  const monitorOnly = !s.interceptorEnabled && !s.autoGraph && !s.worldFeedInject && !s.sceneEchoInject;
  if (monitorOnly && !s.simEnabled) return;

  const owner = ctxInfo()?.chatMetadata, epoch = simulationEpoch, run=promptRun;
  const baseReport = {
    at: stamp(),
    type: String(type || ''),
    skipped: null,
    blocks: [],
    applied: false,
    changed: false,
    candidateCount: 0,
    graphRule: false,
    haroCoop: false,
  };

  try {
    const c = await loadCore();
    if (run!==promptRun || (run && !run.matches(ctxInfo())) || epoch !== simulationEpoch || owner !== ctxInfo()?.chatMetadata) return;

    // 0. 辅助工具请求（quiet / 数据库纪要总结 / 填表）100% 透明放行
    const auxCheck = c.isAuxiliaryToolRequest?.({ type, messages: chat });
    if (auxCheck?.isAux || c.catgod.isAuxiliary(chat)) {
      c.logger?.debug('interceptor', '辅助/静默请求已透明放行', { reason: auxCheck.reason });
      diagTraceSuite?.collector?.recordEntry(run?.traceTicket, { mode: 'tool', reason: 'aux_request', skipped: true });
      return;
    }

    noteDiagnostic(run?.traceTicket,{kind:'session',stage:'原生拦截',reason:'已通过本次访问检查'});
    s.lastReport = baseReport;
    pendingGenReport = { ...baseReport, blocks: [] };

    // 0.5 场外/特殊模式全休眠（闲聊/轻对话/设定挖掘/剧情回顾/拷打OOC）
    const sleep=offstageDecision(c,s,run,chat,catgodChat(c));
    if (sleep) {
      s.lastReport.skipped = `已休眠（${sleep.reason}）`;
      s.lastReport.graphRule = false;
      pendingGenReport.skipped = s.lastReport.skipped;
      diagTraceSuite?.collector?.recordEntry(run?.traceTicket, { mode: sleep.manual ? 'manual_ooc' : 'ooc_discussion', reason: 'ooc_discussion', skipped: true });
      paintReport();
      return;
    }
    diagTraceSuite?.collector?.recordEntry(run?.traceTicket, { mode: 'story', reason: 'none', skipped: false });
    offstageTurn = null;
    if (monitorOnly) return;

    const { policy } = currentBridgeContext(c);

    // 1. 先清理发送副本历史中的 <ep_delta> 与哈罗建图块（不改变数组长度与楼层索引）
    if (s.autoGraph || policy.coopActive || policy.parseHaroDelta) {
      cleanHistoryDelta(chat, s.bridgeMode !== 'off');
    }

    const curState = activeState();
    const perspective = curState && frontPerspective(c,s,curState);

    screenOtherTimes(s,chat);
    // 2. 在插入任何新系统消息之前，先按原楼层索引完成近楼不在场改写与既有系统块遮罩
    if (s.interceptorEnabled) {
      if (!curState) {
        s.lastReport.skipped = '未载入图谱（本聊天还没有图谱，也没有测试场景）';
        diagTraceSuite?.collector?.recordSkipCheck(run?.traceTicket, { stageKind: 'mask', reason: 'no_graph', perspectiveKind: 'none', audience: 0 });
      } else if (!perspective?.actorIds?.length) {
        s.lastReport.skipped = perspective?.skipped || '未识别出可用视角';
        s.lastReport.perspective = perspective?.kind || 'none';
        pendingGenReport.skipped = s.lastReport.skipped;
        diagTraceSuite?.collector?.recordSkipCheck(run?.traceTicket, { stageKind: 'mask', reason: 'perspective_unresolved', perspectiveKind: perspective?.kind || 'none', audience: 0 });
      } else {
        const tagPatterns = s.tagPatterns.split(/[,\n]/).map(x => x.trim()).filter(Boolean);
        const plan = c.planMask(curState, chat, perspective.actorIds, {
          throughFloor:ctxInfo()?.chat?.length-1,
          apply: s.apply === true,
          onlySystem: s.onlySystem === true,
          tagPatterns,
          maskTaggedOnly: s.maskTaggedOnly === true,
          correct: correctionsFor(curState,perspective.actorIds)?.revise, ...currentMemorySources(c), liveInput: lastUserTextFromList(ctxInfo()?.chat),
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
          graphRule: false,
          haroCoop: policy.coopActive,
        };
        pendingGenReport = { ...s.lastReport, blocks: [...plan.blocks] };
        const memStop = (plan.unresolvedPrivate && s.apply === true && !previewFixture && typeof abort === 'function') ? 'aborted' : null;
        diagTraceSuite?.collector?.recordSourceAndPerspective(run?.traceTicket, {
          blocks: plan.blocks.length,
          perspectiveKind: perspective.kind,
          audience: perspective.actorIds.length,
          stale: plan.blocks.some(b => b.reason === 'memory:stale'),
          duplicate: plan.blocks.some(b => b.reason === 'memory:overlap'),
        });
        diagTraceSuite?.collector?.recordMaskCheck(run?.traceTicket, {
          stageKind: 'mask',
          plan,
          apply: s.apply === true,
          memoryStop: memStop,
          perspectiveKind: perspective.kind,
          audience: perspective.actorIds.length,
        });
        if(memStop){
          abort(true);
          s.lastReport.memoryStop='aborted';
          s.lastReport.graphRule=false;
          globalThis.toastr?.warning?.(memoryStopNotice.aborted);
          paintReport();
          return;
        }
      }
    }

    // 3. 最后再注入【在场动态回响】【世界动态】与【本回合建图】（协作让渡时不再重复塞 <ep_delta>）
    const issued = [];
    const meter=promptMeter(s,run,s.autoGraph&&!policy.yieldDeltaRule?c.buildDeltaRule():'',null,contextSize);
    try{
      const blocks=worldBlocks(c,s,curState,perspective,meter);
      if(blocks.echo && c.injectSceneEcho(chat,blocks.echo))
        issued.push({name:c.SCENE_ECHO_ID, body:blocks.echo.trim()});
      if(blocks.feed && c.injectWorldFeed(chat,blocks.feed))
        issued.push({name:c.WORLDFEED_ID, body:c.buildWorldFeed(blocks.feed)});
    }catch(e){c.logger?.warn('simulate','注入失败',{name:e.name})}

    if (s.autoGraph && !policy.yieldDeltaRule && meter.body('graph')) {
      const size=chat.length;
      const prior=owner&&nativeInsertions.get(owner);
      const prepared=lastUserTextFromList(chat);
      const body = injectDeltaRule(chat);
      noteRule(run,'初始规则',body?(chat.length===size?'已存在完整规则':'已加入一份规则'):'未能生成规则');
      if (body) {
        issued.push({name:c.DELTA_RULE_ID, body, rule:true,
          proof:chat.length===size+1 && type==='normal' && run?.type==='normal' ? {prepared}:
            type==='normal'&&run&&prior?.run===run&&prior.epoch===epoch&&prior.list===chat&&
            prior.input===ctxInfo()?.chat?.at(-1)&&prior.text===msgText(prior.input)&&
            prior.slot===prior.input?.swipe_id&&prior.state===curState&&prior.ruleRow&&chat.includes(prior.ruleRow)
              ? prior.issued.find(b=>b.rule&&b.body===body)?.proof : null});
        s.lastReport.graphRule=true;
        s.lastReport.ruleCheck='inserted';
      }
    }
    if(!s.autoGraph||policy.yieldDeltaRule)noteRule(run,'初始规则',s.autoGraph?'协作让渡，未插入':'自动建图关闭，未插入');
    if (owner){
      const input=ctxInfo().chat?.at(-1);
      nativeInsertions.set(owner,{epoch,issued,run,meter,state:curState,input,text:msgText(input),slot:input?.swipe_id,
        list:chat,ruleRow:chat.find(m=>m?.is_system&&m.name===c.DELTA_RULE_ID)});
    }

    paintReport();
  } catch (e) {
    if(s.lastReport)s.lastReport.skipped = '拦截器异常：' + (core?.redact?.(e?.message)||'未完成');
    paintReport();
  }
}
if (!WE_ALREADY_LOADED) globalThis[INTERCEPTOR_KEY] = weGenerateInterceptor;

const memoryStopNotice={
  aborted:'同一段私密记忆的位置有冲突，已取消本次生成。请检查重复注入后再手动生成。',
  requested:'私密记忆的位置有冲突，已请求酒馆停止。无法确认流式请求是否已发出，请检查重复注入。',
  unconfirmed:'私密记忆的位置有冲突，未能确认请求停止。请检查重复注入。',
};

function currentMemorySources(c) {
  const ctx=ctxInfo();
  const values=c.knotSources(globalThis.qqj_v3_public_bridge_v1,ctx?.chatId);
  const omegaLocks=new Set();
  // Acquire again at the last hook. Unknown providers and writing rules
  // are not assumed to be memory. No source text is stored in settings.
  try{
    const prompts=ctx?.extensionPrompts;
    for (const [key,entry] of prompts instanceof Map ? prompts : Object.entries(prompts||{})) {
      if(entry?.enabled===false || entry?.disabled)continue;
      const value=entry?.value;
      // The host may merge chat injections and discard their IDs. Bind the
      // text to both the current chat and its live SYSTEM slot, never a title.
      if(key==='script_inject_omega_v12_director_lock'||key==='script_inject_omega_v12_persist_state'){
        const saved=ctx.chatMetadata?.script_injects?.[key.slice('script_inject_'.length)];
        if(typeof value!=='string'||value.trim().length<4||value!==saved?.value||
          saved.position!==1||entry.position!==1||saved.role!==0||entry.role!==0||
          saved.depth!==entry.depth||![0,1,2].includes(entry.depth)||saved.filter||entry.filter)continue;
        omegaLocks.add(value);
        // Only resolve the host's ordinary name placeholders. Never run a
        // macro, a script, or a slash command from the supplied text.
        if(/\{\{(?:char|user)\}\}/i.test(value)){
          const rendered=value.replace(/\{\{(char|user)\}\}/gi,(match,k)=>
            (k.toLowerCase()==='user'?ctx.name1:ctx.name2)||match);
          if(rendered.trim().length>=4)omegaLocks.add(rendered);
        }
        continue;
      }
      if (!/^(?:memory|summary|recall|chat_memory|history_summary|private_memory)$/i.test(key)) continue;
      if(typeof value==='string' && value.trim()) values.push(value);
    }
  } catch { /* optional host interface */ }
  return {memorySources:values,omegaLocks};
}

function requestMemoryStop(ctx){
  let requested=false;
  try{requested=ctx.stopGeneration?.()===true}catch{ /* unavailable */ }
  const status=requested?'requested':'unconfirmed';
  globalThis.toastr?.warning?.(memoryStopNotice[status]);
  return status;
}

// Keep one installed callback at the end of the settings event. The host
// snapshots listeners on emit, so order must be set before that event starts.
function armDelivery(c,run,state,perspective,messages,tables,policy) {
  const ctx=ctxInfo(), es=ctx?.eventSource;
  if(!es || !run || !Array.isArray(ctx?.chat) || !currentBoot())return;
  const event=ctx.eventTypes?.CHAT_COMPLETION_SETTINGS_READY||'chat_completion_settings_ready';
  const input=ctx.chat.at(-1);
  run.delivery={
    state, tables, input, length:ctx.chat.length, text:msgText(input), swipe:input?.swipe_id,
    delegated:!!policy.skipHaroPrompts, yielded:!!policy.yieldFloorMask,
    ids:perspective.actorIds.slice(), watch:commands.memory.watchPrompt(messages),
  };
  // ST makeLast moves a listener, while some compatible emitters append.
  // Detach only our own listener so both keep a single callback.
  if(es.makeLast && es.removeListener){
    es.removeListener(event,stopBeforeSend);
    es.makeLast(event,stopBeforeSend);
  }
}

function checkAdditional(data,run,ctx,encoding=false) {
  const pending=run?.delivery;
  if(!pending || run!==promptRun || !currentBoot() || previewFixture || run.stopping || data?.dryRun ||
     !run.matches(ctx) || run.epoch!==simulationEpoch || run.chatId!==ctx?.chatId ||
     !Array.isArray(ctx.chat) || !Array.isArray(data?.messages) || ctx.chat===data.messages ||
     ctx.chat.length!==pending.length || ctx.chat.at(-1)!==pending.input ||
     msgText(pending.input)!==pending.text || pending.input?.swipe_id!==pending.swipe ||
     pending.state!==ctx.chatMetadata?.[CHAT_KEY]?.state)return;
  const messages=data.messages, changed=pending.watch(messages,encoding);
  if(!changed)return;
  const s=settings(), c=core;
  if(!s.interceptorEnabled || !c || matchesOffstage(pending.input) ||
     c.isAuxiliaryToolRequest?.({type:data.type||run.type,eventData:data,messages})?.isAux ||
     (data.type&&c.isAuxiliaryToolRequest?.({type:run.type})?.isAux) ||
     c.detectNonStoryMode?.({ctx,userInput:lastUserTextFromList(messages),manualOoc:s.oocMode})?.isNonStory)return;
  const current=frontPerspective(c,s,pending.state);
  const sameAudience=current.actorIds.length>0&&current.actorIds.length===pending.ids.length&&
    current.actorIds.every(id=>pending.ids.includes(id));
  if(!sameAudience&&!ctx.chatMetadata?.[CHAT_KEY]?.storyTrips?.length)return;
  const policy=currentBridgeContext(c).policy;
  if(!encoding&&s.apply===true)commands.memory.onEncode(data,list=>{
    if(promptRun!==run||run.delivery!==pending||run.stopping||list===ctx?.chat)return list;
    const outgoing=list.slice();
    checkAdditional({...data,messages:outgoing},run,ctxInfo(),true);
    return outgoing;
  });
  if(changed.length)screenOtherTimes(s,messages,changed);
  if(!sameAudience)return;
  const delegated=policy.coopActive&&s.apply===true;
  if((pending.delegated&&!policy.skipHaroPrompts)||(pending.yielded&&!policy.yieldFloorMask)){
    for(const [i,m] of messages.entries()){
      if((m?.role==='system'||m?.role==='developer'||m?.role==='assistant')&&!changed.includes(i))changed.push(i);
    }
  }
  if(!changed.length&&(!delegated||pending.checked))return;
  const context={throughFloor:pending.length-1,shots:current.shots,liveInput:lastUserTextFromList(ctx.chat),
    ...currentMemorySources(c),tableSources:pending.tables?.(),
    history:s.maskAbsentFloors===false?null:(ctx.chatMetadata?.[CHAT_KEY]?.storyTrips?.length?selectedHistory(ctx.chat):ctx.chat).map(m=>m&&!m.extra?.is_hidden&&commands.compat.selected(m)?m:null),
    correct:correctionsFor(pending.state,pending.ids)?.revise,
  };
  const plan=changed.length?commands.memory.screenAdditional(c,pending.state,pending.ids,messages,changed,s,policy,context)
    :{blocks:[],changed:false,applied:false,candidateCount:0,residual:[]};
  if(delegated)c.checkDelegated(pending.state,pending.ids,messages,policy,context,pending.checked?changed:messages.keys(),plan);
  if(!encoding){
    pending.watch=commands.memory.watchPrompt(messages);
    pending.checked=true;
    pending.delegated=!!policy.skipHaroPrompts;
    pending.yielded=!!policy.yieldFloorMask;
  }
  if(!plan.blocks.length&&!plan.unresolvedPrivate)return;
  if(plan.unresolvedPrivate && s.apply===true){
    if(encoding){
      plan.memoryStop=requestMemoryStop(ctx);
      throw new Error('世界引擎：新增记忆仍含无法分开的受限原文，已停止本次正文发送。');
    }
    run.stopping=true;
    run.pendingStop=new WeakMap(plan.residual.map(i=>[messages[i],messages[i].content]));
    plan.memoryStop='unconfirmed';
  }
  // JSON serializers can inspect the same request repeatedly. Protect each
  // serialization, but account for a given set of changes only once.
  if(encoding){
    const key=plan.blocks.map(b=>[b.index,b.reason,!!b.changed].join('/')).join('|');
    if(pending.lastCheck===key)return;
    pending.lastCheck=key;
  }
  if(s.lastReport){
    s.lastReport={...s.lastReport,changed:!!s.lastReport.changed||plan.changed,
      applied:!!s.lastReport.applied||plan.applied,
      candidateCount:(s.lastReport.candidateCount||0)+plan.candidateCount,
      blocks:[...(s.lastReport.blocks||[]),...plan.blocks.map(b=>({...b,stage:'settings-ready'}))],
      memoryStop:plan.memoryStop||s.lastReport.memoryStop};
    display(()=>paintReport());
  }
  diagTraceSuite?.collector?.recordMaskCheck(run.traceTicket,{
    stageKind:'final_check',plan,apply:s.apply===true,memoryStop:plan.memoryStop||null,
    perspectiveKind:current.kind,audience:pending.ids.length,scriptSingleStage:SCRIPT_MODE,
  });
}


// ST 1.19 filters the assembled array before SETTINGS_READY. A shallow copy
// retains the actual user messages; a text-only match is not sufficient.
function acuUserRows(list) {
  return list.filter(m=>m?.role==='user'&&m.injected!==true);
}

// The settings event can gain ACU recall rows after PROMPT_READY. Only
// project a detached message list for the matching request at serialization.
function armAcuStory(run,data,ctx){
  const story=run?.acu;
  if(!story||!currentBoot()||previewFixture||nativeDisabled(ctx)||run.type!=='quiet'||
     run.epoch!==simulationEpoch||!run.matches(ctx)||!story.valid(ctx)||!story.matches(data,true)||
     !Array.isArray(data.messages)||!story.messages||ctx.chat===data.messages||
     story.request||!core||!settings().interceptorEnabled||settings().apply!==true)return;
  const store=ctx.chatMetadata?.[CHAT_KEY],state=store?.state;
  if(!state||commands.pages.local(store).fault||commands.pages.unsettled?.(store,ctx.chat))return;
  const listAtBind=data.messages, users=acuUserRows(listAtBind);
  const sameUsers=rows=>rows.length===users.length&&rows.every((m,i)=>m===users[i]);
  if(story.users ? !sameUsers(story.users) : listAtBind!==story.messages)return;
  const user=users.at(-1);
  if(!user||typeof user.content!=='string'||user.content.includes('ACU_ZERO_LAYER_'))return;
  const ids=frontPerspective(core,settings(),state).actorIds?.slice();
  if(!ids?.length)return;
  // ACU can bind its attempt later in this same event. Check it again
  // on the exact object the host encodes. Never wrap a shared array.
  const projectedInput=user.content;
  story.request=data;
  commands.memory.onEncode(data,list=>{
    const now=ctxInfo(),s=settings();
    if(promptRun!==run||run.acu!==story||!currentBoot()||previewFixture||nativeDisabled(now)||run.epoch!==simulationEpoch||
       list!==listAtBind||now?.chat===list||!run.matches(now)||!story.valid(now)||!story.matches(data)||
       now.chatMetadata?.[CHAT_KEY]!==store||store.state!==state||!s.interceptorEnabled||s.apply!==true||
       commands.pages.local(store).fault||commands.pages.unsettled?.(store,now.chat))return list;
    const audience=frontPerspective(core,s,state).actorIds;
    if(!audience||audience.length!==ids.length||!audience.every(id=>ids.includes(id)))return list;
    if(!sameUsers(acuUserRows(list))||user.content!==projectedInput||!user.content.trim()||
       story.offstage(core,now,s.oocMode,user.content))return list;
    const indices=[];
    for(const [i,m] of list.entries()){
      if(!m||m.tool_calls||m.tool_call_id||m.is_user)continue;
      if(m.role==='system'||m.role==='developer'||m.role==='assistant'||
         (m.role==='user'&&m.injected===true))indices.push(i);
    }
    const outgoing=list.slice();
    const policy=currentBridgeContext(core).policy;
    // A logical turn number is not a physical floor or a grant of knowledge.
    const plan=commands.memory.screenAdditional(core,state,ids,outgoing,indices,s,policy,{
      throughFloor:now.chat.length-1,liveInput:user.content,history:null,
      ...currentMemorySources(core),tableSources:run.tables?.(),
      correct:correctionsFor(state,ids)?.revise,
    });
    if(plan.unresolvedPrivate)throw new Error('世界引擎：零层正文仍含无法安全分开的受限记忆，已阻止本次组包。');
    return outgoing;
  },true);
}

// In ST 1.19 the stream has its own controller, created after PROMPT_READY.
// A service request or another chat must never consume this cancellation.
function stopBeforeSend(data){
  const run=promptRun,ctx=ctxInfo();
  if (!data?.dryRun) observeRuleDelivery(data?.messages,'settings',data?.type,data);
  try{
    if(run?.acu)armAcuStory(run,data,ctx);
    else checkAdditional(data,run,ctx);
  }catch{
    if(run?.delivery)display(()=>core?.logger?.warn('interceptor','未完成追加记忆检查，请核对本轮发送情况'));
  }
  if(data?.type==='normal'&&!data.dryRun&&!data.quiet&&!data.isQuiet)notePromptUsage(run,data.messages,true);
  if(!run?.pendingStop || !Array.isArray(data?.messages) || !run.matches(ctx) ||
     run.epoch!==simulationEpoch || run.chatId!==ctx?.chatId || !settings().apply)return;
  if(!data.messages.some(m=>run.pendingStop.has(m) && run.pendingStop.get(m)===m.content))return;
  delete run.pendingStop;
  const report=settings().lastReport;
  const status=requestMemoryStop(ctx);
  if(report?.memoryStop){report.memoryStop=status;paintReport()}
  diagTraceSuite?.collector?.recordMaskCheck(run?.traceTicket, {
    stageKind: 'final_check',
    plan: { candidateCount: report?.candidateCount ?? 0, blocks: report?.blocks || [], changed: !!report?.changed, applied: !!report?.applied },
    apply: settings().apply === true,
    memoryStop: status,
    perspectiveKind: report?.perspective || 'unknown',
    audience: report?.actorId ? String(report.actorId).split(',').filter(Boolean).length : null,
  });
}

const requestedShotEvidence=new WeakMap();
function screenOtherTimes(s,messages,changed=null){
  const store=peekChatStore(),ctx=ctxInfo();
  if(!store?.storyTrips?.length||!s.apply||!s.interceptorEnabled||previewFixture||ctx?.groupId!=null)return;
  commands.travel.mask(store,ctx.chat,messages,timeContext(store,s).cfg,changed);
}

function watchTravelOnly(c,s,state,messages,run,policy){
  const ctx=ctxInfo(),store=ctx?.chatMetadata?.[CHAT_KEY];
  if(!s.apply||!s.interceptorEnabled||!state||!store?.storyTrips?.length||state!==store.state||
     !run||run!==promptRun||run.epoch!==simulationEpoch||!run.matches(ctx)||run.type!=='normal'||
     run.chatId!==ctx.chatId||ctx.groupId!=null||previewFixture||run.stopping)return;
  armDelivery(c,run,state,{actorIds:[]},messages,null,policy);
}

function finalMemory(c,s,state,perspective,messages,policy,run) {
  const ctx=ctxInfo(), liveInput=lastUserTextFromList(ctx?.chat);
  const current=run && run===promptRun && run.matches(ctx) &&
    run.epoch===simulationEpoch && run.chatId===ctx.chatId;
  const shotStory=current && s.apply && perspective.shots?.length>1 && !policy.coopActive && run.type==='normal'
    ? commands.memory.shotEvidence(c,messages,selectedHistory(ctx.chat),commands.compat)
    : '';
  const tableSources=current?run.tables?.():undefined;
  const history=current && s.maskAbsentFloors!==false && !policy.yieldFloorMask && Array.isArray(ctx?.chat)
    ? (ctx.chatMetadata?.[CHAT_KEY]?.storyTrips?.length?selectedHistory(ctx.chat):ctx.chat).map(m=>m && !m.extra?.is_hidden && commands.compat.selected(m)?m:null) : undefined;
  const plan=commands.memory.screen(c,state,perspective.actorIds,messages,s,policy,{
    liveInput,history,tableSources,throughFloor:ctx?.chat?.length-1,...currentMemorySources(c),correct:current?correctionsFor(state,perspective.actorIds)?.revise:null
  });
  const store=ctx?.chatMetadata?.[CHAT_KEY];
  if(current) {
    const tables=run.tables;
    delete run.tables;
    if(!plan.unresolvedPrivate && !previewFixture && store?.state===state && !run.stopping)
      armDelivery(c,run,state,perspective,messages,tables,policy);
  }
  if(plan.unresolvedPrivate){
    if(current && !run.stopping && s.apply===true && !previewFixture && store?.state===state){
      run.stopping=true;
      if(ctx.eventTypes?.CHAT_COMPLETION_SETTINGS_READY){
        run.pendingStop=new WeakMap(plan.residual.map(i=>[messages[i],messages[i].content]));
        plan.memoryStop='unconfirmed';
      }else plan.memoryStop=requestMemoryStop(ctx);
    }
    return plan;
  }
  if(current && !perspective.provisional && !run.stopping && (!run.used || run.used.has(messages)) && tableSources!==null && run.type==='normal' &&
     !previewFixture && store?.state===state && !commands.pages.waiting(store,ctx.chat) &&
     !commands.pages.local(store).fault && !policy.coopActive && ctx.groupId==null){
    run.used ||= new WeakSet([messages]);
    plan.mayRemind=true;
    if(shotStory)requestedShotEvidence.set(plan,shotStory);
  }
  return plan;
}

const issuedReminders=new WeakMap();
// Native placement moves (and consumes) the raw history rows. On a
// repeated ready event only the exact rows still present may be reconsidered.
// No prompt, player text or provenance flags are added to host messages.
const movedCatgod=new WeakMap();
// A retained history row may outlive this generation. Keep chat and turn
// references in the short-lived map, never in the lifetime identity mark.
let catgodScopes=new WeakMap();
// Retain only object identities when a pass withdraws every row. A third
// pass on the old request must not rebuild it from the newly opened chat.
// Keys never keep the prompt, user, or chat alive after the turn ends.
const catgodRequests=new WeakMap();
function registerCatgod(rows,messages,frame){
  if(!rows.length)return;
  const ctx=ctxInfo(),user=messages.findLast(m=>m?.role==='user'&&!m.injected);
  const input=ctx.chat?.at(-1);
  const scope={epoch:simulationEpoch,run:promptRun,state:activeState(),input,text:msgText(input),
    slot:input?.swipe_id,visit:commands.captureVisit(ctx),user,outgoing:user?.content};
  const key=new WeakSet([messages[frame.anchor]]);
  if(user){key.add(user);catgodRequests.set(user,key);}
  catgodRequests.set(messages,key);
  catgodScopes.set(key,scope);
  for(const {row,item} of rows)movedCatgod.set(row,{item,content:row.content,key});
}

function takePromptRows(messages){
  const previous=[];
  for(let i=messages.length-1;i>=0;i--){
    const m=messages[i];
    if(m?.role!=='system'||!m.content)continue;
    const moved=movedCatgod.get(m);
    if(moved?.content!==m.content&&issuedReminders.get(m)!==m.content)continue;
    // All our new rows are plain role/content pairs. A repurposed row might
    // carry a tool call, an attachment or another extension's own metadata.
    if(Reflect.ownKeys(m).length!==2)continue;
    messages.splice(i,1);
    if(moved&&!previous.includes(moved))previous.unshift(moved);
  }
  // The host may filter the list into a new array, or reuse a completely
  // rebuilt array. For a shallow copy require both original header and user.
  const direct=catgodRequests.get(messages);
  let key=direct&&messages.some(m=>direct.has(m))?direct:previous[0]?.key;
  const user=messages.findLast(m=>m?.role==='user'&&!m.injected);
  if(!key){
    const copy=catgodRequests.get(user);
    if(copy&&messages.some(m=>m!==user&&copy.has(m)))key=copy;
  }
  if(key&&key!==direct)catgodRequests.set(messages,key);
  if(key&&user&&!catgodRequests.has(user))catgodRequests.set(user,key);
  return {key,rows:previous};
}

function repeatCatgod({key,rows},messages,ctx,run,epoch){
  if(!key||run?.stopping)return null;
  const scope=catgodScopes.get(key);
  if(!scope||rows.some(x=>x.key!==key)||scope.run!==run||scope.epoch!==epoch||
     !scope.visit(ctx)||scope.state!==activeState()||
     scope.input!==ctx.chat?.at(-1)||scope.slot!==scope.input?.swipe_id||scope.text!==msgText(scope.input)||
     !scope.user||scope.user!==messages.findLast(m=>m?.role==='user'&&!m.injected)||
     scope.outgoing!==scope.user.content)return null;
  return {...scope,repeated:true,issued:rows.map(x=>x.item)};
}
// Per-generation accounting is independent of graph creation and paid operations.
// Only aggregate counts survive generation; a visit change invalidates the view.
const promptUsage = new WeakMap();
function getPromptUsage(){
  const ctx=ctxInfo(), snapshot=promptUsage.get(ctx?.chatMetadata);
  return snapshot && snapshot.chatId===ctx?.chatId && snapshot.visit(ctx) ? snapshot.report : null;
}
function localPromptCounter(ctx) {
  // getTokenCount(Async) in ST may call the server. Only use an explicitly
  // local, synchronous tokenizer for the actual model, never a generic API.
  try {
    const tok=ctx?.localTokenizer, cc=ctx?.chatCompletionSettings;
    if(!tok || tok.local!==true)return;
    const model=ctx?.getTokenizerModel?.();
    if(!model || tok.model!==model || typeof tok.encode!=='function' ||
       (cc?.chat_completion_source==='custom' && cc.custom_model!==model))return;
    return text=>tok.encode(text)?.length;
  }catch { return; }
}
function promptMeter(s,run,rule,frame,inputLimit,messages) {
  const ctx=ctxInfo(),cc=ctx?.chatCompletionSettings;
  const meter=commands.promptBudget.createPromptBudget({
    preferences:peekChatStore()?.livingPrefs||{},density:s.echoDensity,
    localCount:localPromptCounter(ctx),context:Number(cc?.openai_max_context),
    output:Number(cc?.openai_max_tokens),inputLimit:Number(inputLimit),
  });
  if(messages)meter.accountForHost(messages);
  if(rule)meter.take('graph',frame?core.catgod.ruleText(rule):rule);
  if(run)run.promptMeter=meter;
  return meter;
}
function notePromptUsage(run,list,verified=false){
  try{
    const ctx=ctxInfo(),meter=run?.promptMeter;
    if(!meter||run!==promptRun||!Array.isArray(list)||run.type!=='normal'||previewFixture||
       run.stopping||run.pendingStop||!ctx?.chatMetadata||ctx.chat===list||ctx.chatId!==run.chatId||
       run.owner!==ctx.chatMetadata||!run.matches(ctx)||simulationEpoch!==run.epoch)return;
    const user=list.findLast(m=>m?.role==='user'&&!m.injected);
    if(!user)return;
    if(verified){
      const anchor=run.usageAnchor;
      if(!anchor||anchor.input!==ctx.chat.at(-1)||anchor.slot!==anchor.input?.swipe_id||
         anchor.text!==msgText(anchor.input)||anchor.user!==user||anchor.content!==user.content||anchor.list!==list&&anchor.length!==list.length)return;
    }else{
      const input=ctx.chat.at(-1);
      run.usageAnchor={input,slot:input?.swipe_id,text:msgText(input),list,user,content:user.content,length:list.length};
    }
    const report=meter.report(list,verified,run.ruleWatch?.body);
    report.floor=ctx.chat.length;
    promptUsage.set(ctx.chatMetadata,{report,chatId:run.chatId,visit:run.matches});
  }catch { /* reporting cannot block a reply */ }
}
// ST can keep is_system dynamic entries as assistant rows, optionally
// prepending the extension's exact name. A label alone is never proof.
function matchingPromptRows(messages,key,body) {
  if(!body)return [];
  const name=key==='scene'?core.SCENE_ECHO_ID:key==='world'?core.WORLDFEED_ID:null;
  return messages.filter(m=>m && (m.role==='system'||name&&m.role==='assistant') &&
    !m.tool_calls&&!m.tool_call_id&&!m.images?.length&&!m.media?.length&&
    (m.content===body || name&&m.content===name+': '+body));
}
function reconcileNativeBudget(meter,messages,frame,run){
  // Only remove our complete, unique system blocks. Never touch player text,
  // a merged message or a tool argument. The graph rule has first claim.
  meter.clearLate();
  const owned=new Map();
  for(const key of ['graph','world','scene']){
    const body=meter.body(key);
    if(!body)continue;
    if(key==='graph'&&frame)meter.adjustRule(core.catgod.ruleText(core.buildDeltaRule()));
    const rows=matchingPromptRows(messages,key,meter.body(key));
    if(rows.length===1)owned.set(key,rows[0]);
  }
  meter.accountForHost(messages,new Set(owned.values()));
  meter.trim((key,body,smaller)=>{
    const row=owned.get(key),i=messages.indexOf(row);
    if(!row||i<0||Object.isFrozen(messages)||Object.isSealed(messages))return false;
    if(smaller){
      if(!Object.getOwnPropertyDescriptor(row,'content')?.writable)return false;
      row.content=row.content.slice(0,-body.length)+smaller;
      const moved=movedCatgod.get(row);
      if(moved){moved.content=smaller;moved.item={...moved.item,body:smaller};}
    }else messages.splice(i,1);
    const stage=run?.feedback;
    if(stage&&key!=='graph'){
      if(key==='scene'){
        stage.echo=smaller;
        stage.rows=stage.rows.filter(r=>smaller.split('\n').includes('来自'+r.source+'的'+r.channel+'（可自然体现）：'+r.text));
      }else stage.feed='';
      stage.used=stage.echo.length+stage.feed.length;
    }
    return true;
  });
}
function takeSupplement(meter,key,body){
  if(!meter||!body)return false;
  if(meter.usedChars+body.length>meter.maxChars){meter.reasons.add('budget');return false;}
  return meter.take(key,body);
}
function countedCastTurns(chat) {
  // Rebuild from selected story slots. Preview, reroll and repeated callbacks
  // have no cursor to advance, and an abandoned branch cannot spend a slot.
  let n=0;
  for(let i=1;i<chat.length;i++){
    const m=chat[i];
    if(!m||m.is_user||m.role==='user'||m.is_system||m.role==='system'||m.role==='tool'||
       m.extra?.is_hidden||m.extra?.isSmallSys||m.extra?.tool_invocations?.length||
       !msgText(m).trim()||m.extra?.world_engine_non_story)continue;
    if(chat[i-1]?.is_user||chat[i-1]?.role==='user')n++;
  }
  return n;
}

const feedbackUsage=new WeakMap();
// Use only the remaining scene budget. Never replace existing echoes or add a
// second copy when the host already supplied the material.
// Issuing a prompt is not delivery. Keep only the records actually shown in
// this generation, outside the graph. Host previews and auxiliary calls cannot
// create receipts. The accepted story must establish the outcome separately.
function finalFeedback(messages,run){
  const stage=run?.feedback,ctx=ctxInfo();
  if(!stage||run!==promptRun||run.type!=='normal'||run.stopping||previewFixture||
     !run.matches(ctx)||run.epoch!==simulationEpoch||run.chatId!==ctx.chatId||
     stage.input!==ctx.chat.at(-1)||stage.text!==msgText(stage.input)||!settings().sceneEchoInject)return;
  const sent=messages.filter(m=>m?.role==='system'&&typeof m.content==='string').map(m=>m.content);
  for(const [key,body] of [['scene',stage.echo],['world',stage.feed]]){
    if(body&&!sent.includes(body)&&matchingPromptRows(messages,key,body).length===1)sent.push(body);
  }
  const rows=stage.echo&&sent.includes(stage.echo.trim())?stage.rows:[];
  feedbackUsage.set(run.owner,sent.filter(t=>t===stage.echo||t===stage.feed||t===stage.offer?.body).reduce((n,t)=>n+t.length,0));
  const asked=stage.offer&&sent.includes(stage.offer.body)?stage.offer.row:null;
  if(rows.length||asked)run.receipt={rows,asked,next:ctx.chat.length,input:stage.input,text:stage.text};
}
function confirmFeedback(receipt,state,chat,idx,text,actions){
  if(!receipt||!text||idx!==receipt.next||receipt.input!==chat[idx-1]||receipt.text!==msgText(chat[idx-1]))return;
  for(const sig of state.living.signals){
    const match=x=>x&&x.floor===sig.floor&&x.world===sig.world&&x.source===sig.source&&
      x.channel===sig.channel&&x.where===sig.where&&x.text===sig.text&&x.basisFactId===sig.basisFactId&&
      x.request===sig.request&&x.routeFactId===sig.routeFactId;
    if(sig.request){
      if(match(receipt.asked))sig.suggestedAt=idx;
    }else if(!sig.delivered&&receipt.rows.some(match)&&actions.shown(text,sig.text))sig.delivered=idx;
  }
}
function addPersonalShots(c,s,state,perspective,messages,frame,plan) {
  const ctx=ctxInfo(),run=promptRun,chat=ctx?.chat,input=chat?.at(-1);
  const evidence=plan&&requestedShotEvidence.get(plan);
  if(!plan?.mayRemind||!evidence||!s.apply||!s.interceptorEnabled||plan.memoryStop||
    !input?.is_user||ctx?.groupId!=null||!run||!commands.compat.selected(input))return;
  const store=ctx.chatMetadata?.[CHAT_KEY];
  const p=c.preferences({...store});
  const used=run.feedback?.used||0;
  const total=run.promptMeter?.maxChars||Number(p.budget)||c.ECHO_MODES[s.echoDensity]?.maxChars||c.ECHO_MODES.standard.maxChars;
  const projection=correctionsFor(state,perspective.actorIds);
  if(projection?.omitDigest)return;
  const line=commands.memory.personalShots(c,state,perspective,messages,{
    budget:total-used,floor:chat.length-1,turn:msgText(input),story:evidence,revise:projection?.revise,
  });
  if(!line)return;
  const boundary=state.living?.boundary;
  if(boundary?.env && c.restriction(line,{...boundary,p}))return;
  if(!takeSupplement(run.promptMeter,'shots',line))return;
  const added=placeReminder(c,messages,frame,line);
  if(!added)run.promptMeter.forget('shots');
  if(added){
    issuedReminders.set(added,line);plan.shotSize=line.length;
    run.delivery.watch=commands.memory.watchPrompt(messages);
  }
}

function remind(c,s,plan,ids,messages,frame){
  if(!plan?.mayRemind || !ids?.length)return;
  const store=ctxInfo()?.chatMetadata?.[CHAT_KEY];
  const stage=promptRun?.feedback;
  const used=(stage?.used||0)+(plan.shotSize||0);
  const option=stage&&stage.option&&stage.scene.offer(stage.option.row)===stage.option.body&&stage.state===store?.state&&stage.input===ctxInfo().chat.at(-1)&&stage.text===msgText(stage.input)&&
    stage.ids.length===ids.length&&ids.every(id=>stage.ids.includes(id))?stage.option:null;
  const selected=m=>commands.compat.selected(m) && !commands.compat.temporary(m);
  const story=text=>c.extractStoryDigest(text,{
    customStoryTags:parseCustomStoryTags(s),customExcludeTags:[...parseCustomExcludeTags(s),'private_memory'],
    includeSnapshot:false,includeParallel:false,promptOnlyRegexes:collectPromptOnlyRegexes(s),
  });
  const chat=ctxInfo().chat,input=lastUserTextFromList(chat);
  const past=store?.storyTrips?.length?commands.travel.personal(store,ids,input):'';
  const meter=promptRun?.promptMeter;
  const scoped=meter?{state:store?.state,livingPrefs:{...store?.livingPrefs,budget:meter.maxChars}}:store;
  const raw=commands.memory.reminder(c,scoped,s,ids,messages,store?.storyTrips?.length?selectedHistory(chat):chat,input,used,selected,story,
    option?.body||(past&&(!stage?.scene||stage.scene.clean(past))?past:''),stage?.scene);
  const body=raw&&s.apply?correctionsFor(store?.state,ids)?.revise(raw)??raw:raw;
  if(!takeSupplement(meter,'reminder',body))return;
  const added=placeReminder(c,messages,frame,body);
  if(!added)meter.forget('reminder');
  if(added){
    issuedReminders.set(added,body);
    if(option&&body===c.SCENE_ECHO_MARK+option.body)stage.offer={body,row:{...option.row}};
  }
}

function worldBlocks(c,s,state,perspective,meter){
  const chat=selectedHistory(ctxInfo()?.chat||[]), floor=chat.length-1;
  const p=c.preferences({...chatStore()}),mode=meter.mode,cap=meter.maxChars;
  const castReport={};
  const ids=perspective?.actorIds||[],user=currentUserName(),input=chat.at(-1);
  const original=state;
  // The host can build a preview before announcing a generation. Project all
  // display state, including legacy cleanup, without mutating the save.
  if(state)state={...state,living:state.living?{...state.living,audit:{}}:undefined};
  const boundary=state?.living?.boundary?.env;
  const current=c.environment([],chat,p);
  const world=current.world==='当前世界'&&boundary?.world?boundary.world:current.world;
  const foreground=state?.facts?.findLast(f=>f.placeId && f.origin!=='sim' && !f.retracted&&!f.pendingHistory&&
    !f.isFalse&&!(f.floor>floor)&&(!f.world||f.world===world));
  const places=new Set(ids.map(id=>state?.actors?.find(a=>a.id===id)?.place).filter(Boolean));
  const place=foreground?.placeId || (places.size===1 ? [...places][0] : null);
  const placeName=state?.places?.find(x=>x.id===place)?.name;
  const present=state?.actors?.filter(a=>ids.includes(a.id)).map(a=>a.name)||[];
  const knowledge=state&&c.knowledgeView(state,floor);
  const scene=state&&commands.actions.feedback(state,{world,floor,ids,user,knowledge,place,
    input:input?.is_user&&!input.is_system&&!input.extra?.is_hidden?msgText(input):'',
    blocked:!!perspective?.provisional||!!current.place&&current.place!==placeName});
  // Even without a speaker an entirely public digest is safe to retain.
  // Without a resolved audience never expose restricted or personal material.
  const publicOnly = state && !ids.length && !state.facts.some(f=>f.isSecret||f.isFalse||f.requiresAbilities?.length)
    && !state.grants.some(g=>!['ACTOR','WITNESS'].includes(g.sourceType));
  const visible=(text,observedPlace=null)=>s.worldFeedOmniscient||!state||publicOnly ? text :
    (ids.length ? c.maskText(state,text,ids,{observedPlace,view:knowledge}).text : '');
  if(commands.pages.waiting(chatStore(),chat)||commands.pages.local(chatStore()).fault)return {echo:'',feed:''};
  let echo='',feed=s.worldFeedInject?visible(chatSummary()||state?.worldDigest||''):'';
  if(!state&&feed&&!takeSupplement(meter,'world',c.buildWorldFeed(feed)))feed='';
  if(state){
    const l=c.life(state);
    const projection=s.apply?correctionsFor(original,ids):null;
    const corrected=projection?.revise;
    if(projection?.omitDigest)feed='';
    else if(corrected)feed=corrected(feed);
    feed=scene.ambient(feed);
    if(l.boundary?.env&&c.restriction(feed,c.readingPolicy(state,p,currentUserName(),commands.actions,chat)))feed='';
    if(state.facts.some(f=>f.isSecret&&f.content&&feed.includes(f.content)))feed='';
    // An address is not proof of physical presence or delivery.
    if(!perspective?.provisional&&s.sceneEchoInject && (ids.length || s.worldFeedOmniscient || publicOnly)){
      const raw=c.buildSceneEcho(state,{scene,presentActorIds:ids,focusPlaceId:place,userActorId:c.resolveActorId(state,currentUserName()),currentFloor:floor,mode,maxChars:cap,
        castReport,castFits:text=>meter.fits('scene',text),castTurn:countedCastTurns(chat),
        castInput:input?.is_user&&!input.is_system&&!input.extra?.is_hidden?msgText(input):'',
        recentText:chat.slice(-2).map(msgText).join('\n').slice(0,4000)});
      const exRaw=readExpectRawReadOnly();
      const guideFn=exRaw?.items?.length&&expectSuite?.guide?(lines,info)=>expectSuite.guide.apply(lines,info):null;
      const content=c.visiblePack(state,p,chat,placeName,present,visible(raw.replace(c.SCENE_ECHO_MARK,''),place),'',cap-c.SCENE_ECHO_MARK.length,commands.actions,user,scene,guideFn);
      if(content)echo=c.SCENE_ECHO_MARK+(corrected?corrected(content):content);
    }
    if(castReport.omitted>0)meter.reasons.add('rotation');
    echo=meter.fitScene(echo,castReport.actorLines);
    if(echo&&(echo.length>cap||!meter.take('scene',echo,castReport.actorLines)))echo='';
    if(echo.includes(feed)||!takeSupplement(meter,'world',c.buildWorldFeed(feed)))feed='';
    if(promptRun&&promptRun.matches(ctxInfo())&&promptRun.epoch===simulationEpoch&&input){
      let option;
      if(s.sceneEchoInject&&ids.length&&!projection?.omitDigest&&p.parallel!=='native'){
        for(const row of c.readySignals(state,p,chat,placeName,present,commands.actions,user,true)){
          const body=scene.offer(row);
          if(body&&knowledge.redact(body,ids)===body&&visible(body,place)===body&&(!corrected||corrected(body)===body)){
            option={row,body};break;
          }
        }
      }
      promptRun.feedback={state:original,ids,input,text:msgText(input),echo,feed:c.buildWorldFeed(feed),scene,option,
        rows:(scene.rows||[]).map(x=>({...x})),used:echo.length+c.buildWorldFeed(feed).length};
    }
  }
  return {echo,feed};
}
function insertPromptSystem(messages, text, marker) {
  const body = String(text || '').trim();

  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== 'system' || typeof m.content !== 'string' || !marker) continue;
    if (marker === '【本回合建图】' ? m.content === body : m.content.startsWith(marker)) messages.splice(i, 1);
  }
  if (!body) return false;
  let idx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === 'user') { idx = i; break; }
  }
  const msg = { role: 'system', content: body };
  if (idx >= 0) messages.splice(idx, 0, msg);
  else messages.push(msg);
  if(SCRIPT_MODE)issuedReminders.set(msg,body);
  return msg;
}

function placeReminder(c,messages,frame,body){
  if(!frame)return insertPromptSystem(messages,body,null);
  const active=c.catgod.layout(messages);
  return active&&c.catgod.place(messages,active,[{body}])[0]?.row;
}

/**
 * 脚本版专用：酒馆助手脚本无法注册 generate_interceptor，
 * 改为在 CHAT_COMPLETION_PROMPT_READY 里一次性完成：清理历史建图块 → 逐句遮罩 → 注入回响/世界动态/建图规则。
 * 限制：仅支持聊天补全类 API；近楼不在场改写依赖原始楼层索引，脚本版不启用。
 */

// Final ordinary reply only. Do not store scene directions as world facts or stage-one history.
function offerOutline(c,s,messages,frame,run,eventData){
  try{
    if(!run||run.outlineReady===false||run!==promptRun||run.type!=='normal'||run.stopping||run.epoch!==simulationEpoch||
       !run.matches(ctxInfo())||previewFixture||!currentBoot()||nativeDisabled()||
       !s.interceptorEnabled||!s.sceneEchoInject||eventData?.quiet||eventData?.isQuiet||
       eventData?.dryRun||eventData?.type&&eventData.type!=='normal'||!expectSuite?.outline?.enabled())return;
    const ctx=ctxInfo(),user=ctx.chat.at(-1),input=msgText(user);
    if(!user?.is_user||user.is_system||user.extra?.is_hidden||serviceRow(user)||
       !commands.compat.selected(user)||commands.compat.temporary(user)||
       matchesOffstage(user)||c.isNonStoryUserInput(input,user.extra)||!input.trim()||
       !messages.some(m=>m?.role==='user'&&!m.injected&&typeof m.content==='string'&&m.content.includes(input.trim())))return;
    const line=expectSuite.outline.prompt(input);
    if(!line||messages.some(m=>m?.role==='system'&&m.content===line))return;
    if(!takeSupplement(run.promptMeter,'outline',line))return;
    const added=placeReminder(c,messages,frame,line);
    if(added)issuedReminders.set(added,line);
    else run.promptMeter.forget('outline');
  }catch{/* A missing or incompatible outline must not interrupt the user's message. */}
}

// No plot text or future facts go to offstage actors.
function outlineBackground(custom){
  if(!expectSuite?.outline?.enabled())return custom;
  return ['本档有玩家大纲。不要在后台代替玩家完成会面、回应或关键剧情。只写独立行动和可逆准备，关键决定留给前台。',custom].filter(Boolean).join('\n');
}
async function runScriptModePromptStage(messages,eventData,previous) {
  const s = settings();
  // Even with every prompt feature off, simulation still consumes replies.
  const monitorOnly = !s.interceptorEnabled && !s.autoGraph && !s.worldFeedInject && !s.sceneEchoInject;
  if (monitorOnly && !s.simEnabled) return;
  const owner = ctxInfo()?.chatMetadata, epoch = simulationEpoch, run=promptRun;
  const c = await loadCore();
  if (run!==promptRun || (run && !run.matches(ctxInfo())) || epoch !== simulationEpoch || owner !== ctxInfo()?.chatMetadata) return;

  // 0. 辅助工具请求（quiet / 数据库纪要总结 / 填表）100% 透明放行
  const frame = c.catgod.layout(messages);
  const generation = run?.owner === owner && run?.epoch === epoch ? run : null;
  noteDiagnostic(generation?.traceTicket,{kind:'session',stage:'助手脚本',reason:'已通过本次访问检查'});
  const auxCheck = c.isAuxiliaryToolRequest?.({ type: eventData?.type || generation?.type, eventData, messages });
  if (auxCheck?.isAux || c.catgod.isAuxiliary(messages,frame)) {
    c.logger?.debug('interceptor', '脚本版辅助/静默请求已透明放行', { reason: auxCheck.reason });
    diagTraceSuite?.collector?.recordEntry(generation?.traceTicket, { mode: 'tool', reason: 'aux_request', skipped: true });
    return;
  }

  // 0.5 场外/特殊模式全休眠
  const sleep=offstageDecision(c,s,run,messages,catgodChat(c, frame),true);
  if (sleep) {
    withdrawTurnRule(messages,run);
    s.lastReport = {
      at: stamp(), type: 'script-mode', skipped: `已休眠（${sleep.reason}）`,
      blocks: [], applied: false, changed: false, candidateCount: 0, graphRule: false, haroCoop: false,
    };
    diagTraceSuite?.collector?.recordEntry(generation?.traceTicket, { mode: sleep.manual ? 'manual_ooc' : 'ooc_discussion', reason: 'ooc_discussion', skipped: true });
    paintReport();
    return;
  }
  diagTraceSuite?.collector?.recordEntry(generation?.traceTicket, { mode: 'story', reason: 'none', skipped: false });
  offstageTurn = null;
  if (monitorOnly) return;

  const { policy } = currentBridgeContext(c);

  if (s.autoGraph || policy.coopActive || policy.parseHaroDelta) {
    cleanHistoryDelta(messages, s.bridgeMode !== 'off');
  }

  const curState = activeState();
  const perspective = curState && frontPerspective(c,s,curState);

  screenOtherTimes(s,messages);
  if(!perspective?.actorIds?.length)watchTravelOnly(c,s,curState,messages,generation,policy);
  let plan;
  const report = {
    at: stamp(), type: 'script-mode', skipped: null, blocks: [],
    applied: false, changed: false, candidateCount: 0,
    graphRule: false,
    haroCoop: policy.coopActive,
  };

  if (s.interceptorEnabled) {
    if (!curState) {
      report.skipped = '未载入图谱（本聊天还没有图谱，也没有测试场景）';
      diagTraceSuite?.collector?.recordSkipCheck(generation?.traceTicket, { stageKind: 'final_check', reason: 'no_graph', perspectiveKind: 'none', audience: 0, scriptSingleStage: true });
    } else if (!perspective?.actorIds?.length) {
      report.skipped = perspective?.skipped || '未识别出可用视角';
      report.perspective = perspective?.kind || 'none';
      diagTraceSuite?.collector?.recordSkipCheck(generation?.traceTicket, { stageKind: 'final_check', reason: 'perspective_unresolved', perspectiveKind: perspective?.kind || 'none', audience: 0, scriptSingleStage: true });
    } else {
      plan=finalMemory(c,s,curState,perspective,messages,policy,run);
      Object.assign(report, {
        memoryStop:plan.memoryStop,
        speaker: perspective.label,
        actorId: perspective.actorIds.join(','),
        perspective: perspective.kind,
        candidateCount: plan.candidateCount,
        changed: plan.changed,
        applied: plan.applied,
        blocks: plan.blocks.map(b => ({ ...b, stage: 'prompt-ready' })),
      });
      diagTraceSuite?.collector?.recordSourceAndPerspective(generation?.traceTicket, {
        blocks: plan.blocks.length,
        perspectiveKind: perspective.kind,
        audience: perspective.actorIds.length,
        stale: plan.blocks.some(b => b.reason === 'memory:stale'),
        duplicate: plan.blocks.some(b => b.reason === 'memory:overlap'),
      });
      diagTraceSuite?.collector?.recordMaskCheck(generation?.traceTicket, {
        stageKind: 'final_check',
        plan,
        apply: s.apply === true,
        memoryStop: plan.memoryStop || null,
        perspectiveKind: perspective.kind,
        audience: perspective.actorIds.length,
        scriptSingleStage: true,
      });
    }
  }

  if(report.memoryStop || (previous.key && (!frame||!repeatCatgod(previous,messages,ctxInfo(),run,epoch)))){
    report.graphRule=false;
    s.lastReport=report;
    paintReport();
    return;
  }
  const issued = [];
  const requestedRule=s.autoGraph&&!policy.yieldDeltaRule?c.buildDeltaRule():'';
  const meter=promptMeter(s,run,requestedRule,frame,null,messages);
  try{
    const blocks=worldBlocks(c,s,curState,perspective,meter);
    if (frame) {
      issued.push({body:blocks.echo}, {body:c.buildWorldFeed(blocks.feed)});
    } else {
      insertPromptSystem(messages,blocks.echo,c.SCENE_ECHO_MARK);
      insertPromptSystem(messages,c.buildWorldFeed(blocks.feed),c.WORLDFEED_MARK);
    }
  }catch(e){c.logger?.warn('simulate','发送前注入失败',{name:e.name})}

  const rule = meter.body('graph') ? requestedRule : '';
  if (rule) {
    if (frame) issued.push({body:rule, rule:true});
    else insertPromptSystem(messages, rule, '【本回合建图】');
  }
  if(frame)registerCatgod(c.catgod.place(messages,frame,issued),messages,frame);
  addPersonalShots(c,s,curState,perspective,messages,frame,plan);
  remind(c,s,plan,perspective?.actorIds,messages,frame);
  offerOutline(c,s,messages,frame,run,eventData);

  Object.assign(report, graphRuleCheck(messages, rule));
  noteRule(generation,'脚本提示词',meter.reasons.has('noGraphRoom')?'空间不足，未加入建图规则与可选资料':rule?measuredRule(report.ruleCheck):s.autoGraph?'协作让渡，未插入':'自动建图关闭，未插入');
  s.lastReport = report;
  try { bindRuleCheck(generation, messages, rule, report, 'script',
    !frame && report.ruleCheck==='system' ? {} : null); } catch { /* diagnostics only */ }
  if(generation)notePromptUsage(generation,messages);
  paintReport();
}

/**
 * 阶段二（CHAT_COMPLETION_PROMPT_READY）：
 * 在所有世界书与扩展（含数据库 shujuku 注入的总结表/大纲/<记忆回溯>）拼装完成后、
 * 请求发出前，对最终发送消息数组执行逐句遮罩。
 */
async function onChatCompletionPromptReady(eventData) {
  if (skipPromptHook()) return;
  if (eventData?.dryRun === true) return;
  const messages = eventData?.chat;
  if (!isolatePrompt(messages)) return;
  if(promptRun?.acu){
    const story=promptRun.acu;
    if(story.messages&&story.messages!==messages)delete promptRun.acu;
    else story.messages=messages;
  }
  // A re-used outbound list must start without our previous additions, even
  // when the new pass exits early (chat, tools, disabled, or stale owner).
  const previous=takePromptRows(messages);
  if(previous.key && promptRun?.ruleWatch?.list===messages)delete promptRun.ruleWatch;
  // An expired callback must not consume another turn's one-shot switch,
  // delivery receipt, native insertion, or response diagnostics.
  if(previous.key&&!repeatCatgod(previous,messages,ctxInfo(),promptRun,simulationEpoch))return;
  if(skipUnboundPrompt(eventData,messages)){
    noteRule(promptRun,'入口未接入','未确认本轮普通正文，保留原操作');return;
  }
  claimOpening(SCRIPT_MODE && (!eventData?.type || eventData.type==='normal') && !eventData?.quiet && !eventData?.isQuiet);
  if(previous.rows.some(r=>r.item.rule) && promptRun)delete promptRun.graphCheck;
  const s = settings();
  if(promptRun){delete promptRun.receipt;delete promptRun.delivery;}
  if(promptRun?.type==='normal'&&expectSuite?.outline?.follows()&&s.interceptorEnabled&&s.sceneEchoInject){
    const run=promptRun,ctx=ctxInfo(),last=ctx.chat?.at(-1),body=msgText(last);
    run.outlineReady=await expectSuite.outline.sync().catch(()=>false);
    if(run!==promptRun||!run.matches(ctxInfo())||run.stopping||run.epoch!==simulationEpoch||
       last!==ctxInfo().chat?.at(-1)||body!==msgText(last))return;
  }
  if (SCRIPT_MODE) {
    const scriptRun=promptRun;
    if(scriptRun)delete scriptRun.feedback;
    try { await runScriptModePromptStage(messages,eventData,previous);finalFeedback(messages,scriptRun); } catch (e) {
      if (s.lastReport) s.lastReport.skipped = '脚本版拦截异常：' + (core?.redact?.(e?.message)||'未完成');
      paintReport();
    }
    return;
  }
  const owner = ctxInfo()?.chatMetadata, epoch = simulationEpoch, run=promptRun;
  const pending=nativeInsertions.get(owner)||repeatCatgod(previous,messages,ctxInfo(),run,epoch);
  if (!s.interceptorEnabled && !pending?.issued.length) return;
  let observe,reportUsage=false;
  try {
    const c = await loadCore();
    if (run!==promptRun || (run && !run.matches(ctxInfo())) || epoch !== simulationEpoch || owner !== ctxInfo()?.chatMetadata) return;
    const frame = c.catgod.layout(messages);
    noteDiagnostic(run?.traceTicket,{kind:'session',stage:'提示词就绪',reason:'已通过本次访问检查'});
    const aux = c.isAuxiliaryToolRequest?.({ type: eventData?.type || run?.type, eventData, messages })?.isAux ||
      c.catgod.isAuxiliary(messages,frame);
    const chatMode = !aux && frame && catgodChat(c, frame);
    const offstage = !aux && offstageDecision(c,s,run,messages,chatMode,true);
    const { policy } = currentBridgeContext(c);
    const eligible=pending?.epoch===simulationEpoch && pending.run===run && pending.state===activeState() &&
      pending.input===ctxInfo().chat?.at(-1) && pending.slot===pending.input?.swipe_id && pending.text===msgText(pending.input);
    if(pending?.epoch===simulationEpoch){
      const disabled=item=>!item.rule&&(item.name===c.SCENE_ECHO_ID?!s.sceneEchoInject:!s.worldFeedInject);
      const invalid=aux||offstage||!eligible;
      if(!pending.repeated)for(const b of pending.issued){
        if(b.rule||!invalid&&!disabled(b))continue;
        const found=matchingPromptRows(messages,b.name===c.SCENE_ECHO_ID?'scene':'world',b.body);
        if(found.length===1)messages.splice(messages.indexOf(found[0]),1);
      }
      pending.issued=pending.issued.filter(item=>item.rule||!invalid&&!disabled(item));
      if(invalid&&run)delete run.feedback;
      if(frame){
        // Keep only already-issued world material still visible under the
        // current perspective. Never reuse a stale summary after a change.
        if(pending.repeated && !invalid && pending.issued.some(item=>!item.rule)){
          let echo='',feed='';
          try{
            const state=activeState();
            const visible=worldBlocks(c,s,state,state&&frontPerspective(c,s,state),promptMeter(s,null,s.autoGraph&&!policy.yieldDeltaRule?c.buildDeltaRule():'',frame));
            echo=visible.echo.trim();
            feed=c.buildWorldFeed(visible.feed);
          }catch{ /* omit on failure */ }
          pending.issued=pending.issued.filter(x=>x.rule||x.body===(x.name===c.SCENE_ECHO_ID?echo:feed));
        }
        const rows=c.catgod.place(messages,frame,pending.issued,{
          native:!pending.repeated, skip:!!invalid, allowRule:s.autoGraph&&!policy.yieldDeltaRule,
        });
        registerCatgod(rows,messages,frame);
      }
    }
    if (pending && nativeInsertions.get(owner) === pending && !aux) nativeInsertions.delete(owner);
    if (aux) {
      diagTraceSuite?.collector?.recordEntry(run?.traceTicket, { mode: 'tool', reason: 'aux_request', skipped: true });
      return;
    }
    if (offstage) {
      withdrawTurnRule(messages,run,frame?null:pending);
      s.lastReport={at:stamp(),type:run?.type||'normal',skipped:`已休眠（${offstage.reason}）`,
        blocks:[],applied:false,changed:false,candidateCount:0,graphRule:false,haroCoop:false};
      diagTraceSuite?.collector?.recordEntry(run?.traceTicket, { mode: offstage.manual ? 'manual_ooc' : 'ooc_discussion', reason: 'ooc_discussion', skipped: true });
      paintReport();
      return;
    }
    const rule = s.autoGraph && !policy.yieldDeltaRule && pending?.epoch === epoch && pending.run === run &&
      (!pending.repeated || frame)
      ? pending.issued.find(b => b.rule)?.body : null;
    const active = run && run.type==='normal' && run.owner===owner && run.epoch===epoch && !run.stopping;
    if(active&&!eventData?.quiet&&!eventData?.isQuiet){
      const meter=(eligible&&pending?.meter)||run.promptMeter||
        promptMeter(s,run,rule||'',frame);
      reconcileNativeBudget(meter,messages,frame,run);
      reportUsage=true;
      if(meter.reasons.has('noGraphRoom')){
        delete run.ruleWatch;
        noteRule(run,'本轮预算','空间不足，未加入建图规则与可选资料');
      }
    }
    const watchOnly = active && !pending && !run.ruleWatch && s.autoGraph && !policy.yieldDeltaRule &&
      !pendingGenReport && !eventData?.quiet && !eventData?.isQuiet;
    // A second prompt-ready pass also rebuilds the mask report. Retain the
    // original proof only on the very same live list, input and rule object.
    const prior=active && !pending && !frame && s.autoGraph && !policy.yieldDeltaRule && run.ruleWatch;
    const repeat=prior && prior.issued && prior.list===messages && prior.report===s.lastReport &&
      prior.item?.role==='system' && prior.item.content===prior.body && messages.includes(prior.item) &&
      prior.input===ctxInfo()?.chat?.at(-1) && prior.slot===prior.input.swipe_id &&
      prior.text===msgText(prior.input) && prior.state===activeState() &&
      messages.includes(prior.user) && prior.outgoing===prior.user.content;
    const expected = run?.promptMeter?.reasons.has('noGraphRoom') ? null : rule || (repeat ? prior.body : watchOnly ? c.buildDeltaRule() : null);
    if(repeat)observe={repeat:prior};
    const check = graphRuleCheck(messages, expected);
    noteRule(run,'提示词就绪',measuredRule(check.ruleCheck));
    if (watchOnly && ctxInfo()?.chat?.at(-1)?.is_user && messages.some(m=>m?.role==='user' && !m.injected)) {
      s.lastReport = {at:stamp(),type:'prompt-ready',blocks:[],changed:false,applied:false,candidateCount:0,...check};
    }
    if (rule && s.lastReport && s.lastReport.at === pendingGenReport?.at) Object.assign(s.lastReport, check);
    if (!rule && pending?.run === run && pendingGenReport && s.lastReport?.at === pendingGenReport.at &&
        (!s.autoGraph || policy.yieldDeltaRule)) {
      s.lastReport.graphRule=false;
      delete s.lastReport.ruleCheck;
    }
    if (active && expected && (rule || watchOnly)) {
      const live=ctxInfo()?.chat?.at(-1);
      const proof=rule && !frame && pending.input===live && pending.slot===live?.swipe_id &&
        pending.text===msgText(live) && pending.state===activeState()
        ? pending.issued.find(b=>b.rule)?.proof : null;
      observe={body:expected,origin:rule?'native':'unobserved',proof};
    }
    screenOtherTimes(s,messages);
    if (!s.interceptorEnabled) { if (rule) paintReport(); return; }
    const curState = activeState();
    if (!curState) {
      offerOutline(c,s,messages,frame,run,eventData);
      if (rule) paintReport();
      diagTraceSuite?.collector?.recordSkipCheck(run?.traceTicket, { stageKind: 'final_check', reason: 'no_graph', perspectiveKind: 'none', audience: 0 });
      return;
    }

    const perspective = frontPerspective(c,s,curState);

    if (!perspective.actorIds.length) {
      watchTravelOnly(c,s,curState,messages,run,policy);
      if(!perspective.provisional)offerOutline(c,s,messages,frame,run,eventData);
      s.lastReport = {
        ...(s.lastReport || { at: stamp(), type: 'prompt-ready' }),
        skipped: perspective.skipped,
        perspective: perspective.kind,
      };
      diagTraceSuite?.collector?.recordSkipCheck(run?.traceTicket, { stageKind: 'final_check', reason: 'perspective_unresolved', perspectiveKind: perspective.kind, audience: 0 });
      paintReport();
      return;
    }

    const plan=finalMemory(c,s,curState,perspective,messages,policy,run);
    addPersonalShots(c,s,curState,perspective,messages,frame,plan);
    remind(c,s,plan,perspective.actorIds,messages,frame);
    if(!plan.memoryStop){offerOutline(c,s,messages,frame,run,eventData);finalFeedback(messages,run)}
    diagTraceSuite?.collector?.recordSourceAndPerspective(run?.traceTicket, {
      blocks: plan.blocks.length,
      perspectiveKind: perspective.kind,
      audience: perspective.actorIds.length,
      stale: plan.blocks.some(b => b.reason === 'memory:stale'),
      duplicate: plan.blocks.some(b => b.reason === 'memory:overlap'),
    });
    diagTraceSuite?.collector?.recordMaskCheck(run?.traceTicket, {
      stageKind: 'final_check',
      plan,
      apply: s.apply === true,
      memoryStop: plan.memoryStop || null,
      perspectiveKind: perspective.kind,
      audience: perspective.actorIds.length,
    });

    const stage1Blocks = (pendingGenReport?.blocks || []).filter(b => b.reason === 'floor:not-present');
    const mergedBlocks = [
      ...stage1Blocks,
      ...plan.blocks.map(b => ({ ...b, stage: 'prompt-ready' })),
    ];
    const changed = mergedBlocks.some(b => b.changed);

    s.lastReport = {
      at: pendingGenReport?.at || stamp(),
      memoryStop:plan.memoryStop,
      type: pendingGenReport?.type || 'prompt-ready',
      skipped: null,
      speaker: perspective.label,
      actorId: perspective.actorIds.join(','),
      perspective: perspective.kind,
      candidateCount: (pendingGenReport?.candidateCount || 0) + plan.candidateCount,
      changed,
      applied: (s.apply === true) && changed,
      blocks: mergedBlocks,
      graphRule: false, ...check,
      haroCoop: policy.coopActive,
    };
    paintReport();
  } catch (e) {
    if (s.lastReport) s.lastReport.skipped = '阶段二拦截异常：' + (core?.redact?.(e?.message)||'未完成');
    paintReport();
  } finally {
    if (observe && run===promptRun) {
      try {
        if(observe.repeat){
          const watch=observe.repeat;
          for(const key of ['ruleOrigin','rulePrompt','rulePosition','ruleFormat','ruleAssembled']){
            if(watch.report[key])s.lastReport[key]=watch.report[key];
          }
          watch.report=s.lastReport;
          paintReport();
        }else bindRuleCheck(run,messages,observe.body,s.lastReport,observe.origin,observe.proof);
      } catch { /* diagnostics only */ }
    }
    if(reportUsage)notePromptUsage(run,messages);
  }
}

/* ───────── 建图：收到消息后解析 & 哈罗协作兼读 & 楼层生命周期同步 ───────── */

function extractDeltaForMessage(msg, c, text) {
  const last=text.lastIndexOf('<ep_delta>');
  if(last>=0){
    const end=text.indexOf('</ep_delta>',last);
    return {parsed:end<0?null:c.parseDelta(text.slice(last,end+11)),fromExtra:false};
  }
  if(/<(?:ep_delta|ta_graph_delta|graph_op)\b/i.test(msgText(msg)))return {parsed:null,fromExtra:false};
  const swipeKey = String(msg?.swipe_id ?? 0);
  const stored = msg?.extra?.world_engine_copies?.[swipeKey] ? null : msg?.extra?.world_engine_deltas?.[swipeKey];
  if (typeof stored === 'string' && stored.trim()) {
    return { parsed: c.parseDelta(`<ep_delta>${stored}</ep_delta>`), fromExtra: true };
  }
  return { parsed: null, fromExtra: false };
}

// Only the host's final MESSAGE_RECEIVED can advance the cursor. Editing and
// swipe events may rebuild the graph but never spend a new turn.
// ST 1.19 unlocks the streaming UI (GENERATION_ENDED) before emitting
// MESSAGE_RECEIVED. Hold only the receipt for an ALREADY appended answer.
// Never keep a writable prompt, an abort controller, or a blanket "next turn".
let endedReply=null;
function keepEndedReply(run) {
  if(!run || run.type!=='normal' || run.stopping || run.pendingStop || !currentBoot())return;
  const ctx=ctxInfo(),chat=ctx?.chat;
  if(!Array.isArray(chat) || chat.length<2 || !run.matches(ctx) || run.owner!==ctx.chatMetadata ||
      run.chatId!==ctx.chatId || run.epoch!==simulationEpoch || nativeDisabled(ctx))return;
  const idx=chat.length-1,row=chat[idx],input=chat[idx-1];
  if(row===run.received || !storySpeaker(row) || !input?.is_user || input.is_system || !msgText(row))return;
  const offstage=matchesOffstage(input) && offstageTurn.length===idx;
  const graph=run.graphCheck,feedback=run.receipt;
  const graphCheck=!offstage && graph?.length===idx && graph.user===input && graph.slot===input.swipe_id &&
    graph.text===msgText(input) ? graph : null;
  const receipt=!offstage && feedback?.next===idx && feedback.input===input &&
    feedback.text===msgText(input) ? feedback : null;
  const book=!offstage && run.receiptBook && run.prefix?.length===idx && run.prefix[idx-1]?.[0]===input;
  if(!offstage && !graphCheck && !receipt && !book)return;
  // Preserve only the evidence used by the usual receipt checks. Book entries
  // still require the entire prefix, variables, scope and book key to match.
  const {matches,owner,chatId,epoch}=run;
  endedReply={idx,row,answer:msgText(row),slot:row.swipe_id,input,text:msgText(input),inputSlot:input.swipe_id,
    matches,owner,chatId,epoch,offstage,graphCheck,receipt,traceTicket:run.traceTicket,
    ...(book?{receiptBook:run.receiptBook,prefix:run.prefix,variables:run.variables,before:run.before,bookKey:run.bookKey}:{})};
}
function takeEndedReply(ctx,idx,m,kind) {
  const proof=endedReply;
  if(!proof || proof.idx!==idx)return null;
  endedReply=null;
  const user=ctx.chat[idx-1];
  return (!kind || kind==='normal') && proof.epoch===simulationEpoch && proof.matches(ctx) &&
    proof.owner===ctx.chatMetadata && proof.chatId===ctx.chatId && ctx.chat.length===idx+1 &&
    proof.row===m && proof.answer===msgText(m) && proof.slot===m.swipe_id &&
    proof.input===user && user?.is_user && !user.is_system && proof.text===msgText(user) &&
    proof.inputSlot===user.swipe_id ? proof : null;
}

const receiptReports=new WeakMap();
function noteReceipt(store,idx,reason){
  receiptReports.set(store,'最近回复 #'+idx+' · '+reason);
  try { refs?.paintSim?.(); } catch {}
}
async function onStoryReceived(messageId, type, {studioFinal=false,noDispatch=false}={}) {
  if (!currentBoot() || nativeDisabled()) return;
  display(()=>{refs?.reflections?.clear();refs?.advanceBook?.clear()});
  const ctx=ctxInfo();
  // A reply can arrive after an in-place host switch and before CHAT_CHANGED.
  // Do not initialize the new store, consume a turn or apply the old graph.
  const origin=promptRun || endedReply;
  if (!studioFinal && origin && !origin.matches(ctx)) return;
  const chat=ctx?.chat, store=chatStore(), s=settings();
  if (!Array.isArray(chat) || !store) return;
  const idx=Number(messageId);
  if(messageId==null||messageId===''||!Number.isSafeInteger(idx)||idx<0||!chat[idx])return;
  const m=chat[idx];
  if (!storySpeaker(m)) return;
  const kind=typeof type==='string'?type:type?.type;
  if(['review','rewrite','critique','audit'].includes(kind)||core?.isAuxiliaryToolRequest({type:kind,eventData:type}).isAux){
    if(idx>(store.cadence?.through??-1)&&!store.storyEditions?.[idx])
      serviceReceipts.set(m,{owner:ctx.chatMetadata,slot:m.swipe_id??0});
    return;
  }
  const run=promptRun || (!studioFinal && takeEndedReply(ctx,idx,m,kind));
  let currentTrace=traceReceipt(run,ctx,idx,m,studioFinal);
  if(promptRun && !studioFinal && idx===chat.length-1)promptRun.received=m;
  const wasOffstage=idx===chat.length-1 && (run?.offstage || matchesOffstage(chat[idx-1]));
  if(!studioFinal&&!wasOffstage&&run?.receiptBook&&run.owner===ctx.chatMetadata&&run.chatId===ctx.chatId&&
      run.epoch===simulationEpoch&&idx===chat.length-1&&idx===run.prefix.length&&
      run.prefix.every(([row,text,slot],i)=>chat[i]===row&&msgText(row)===text&&row.swipe_id===slot)&&
      run.variables===variableKey(ctx)&&run.before===JSON.stringify(scopeInput(core,ctx))&&
      run.bookKey===bookContext().keyAtPrefix){
    const valid=bindAdvance({watchState:false,initialFloor:idx});
    const variables=run.variables;
    bookTurn={id:++bookTurnId,receipt:run.receiptBook,valid:()=>valid()&&variables===variableKey(ctxInfo())};
    run.receiptBook=null;
  }
  // Before the host has confirmed a new row it can notify an edit in the
  // same turn. Accept only an observed display edit on that exact object.
  const local=commands?.pages.local(store);
  const arriving=local&&idx===chat.length-1&&idx>(store.cadence?.through??-1)&&!store.storyEditions?.[idx]
    ? {row:m,floor:idx,text:msgText(m),initial:commands.pages.read(m)}:null;
  if(arriving)local.arriving=arriving;
  const context=captureContext({watchState:false,receiptFloor:idx});
  let live=()=>context();
  const c=await loadCore();
  if(arriving&&local.arriving===arriving){
    delete local.arriving;
    if(arriving.edited!==undefined&&context(arriving.edited)){
      // New local intake only. No authorization to send a request.
      simulationEpoch++;
      noDispatch=true;
      live=bindAdvance({watchState:false,receiptFloor:idx});
    }
  }
  if (!live() || chatStore()!==store || ctxInfo()?.chat?.[idx]!==m) {
    if(chatStore()===store) noteReceipt(store,idx,'未计轮：聊天或回复版本已变化');
    return;
  }
  // Lazy initialization must exclude the just-arrived reply from the old history.
  const q=c.syncCadence(store,!store.cadence && idx===chat.length-1 ? idx : chat.length,s.simEveryTurns,s.cadenceEpoch);
  const text=c.receiptText(msgText(m));
  const planned=!text&&openPlanGraph(msgText(m));
  const prev=chat[idx-1];
  // Historical receipts can be replayed while an imported chat opens.
  // Edits and explicit replacement events have their own rollback handling.
  if(store.continuation?.version===1&&idx<=store.continuation.through&&idx<=q.through&&
      !['swipe','regenerate','continue'].includes(kind))return;
  const offstage=wasOffstage ||
    c.isNonStoryReply(text,m.extra) ||
    (prev?.is_user && c.isNonStoryUserInput(msgText(prev),prev.extra));
  const pages=commands.pages,rec=pages.local(store),view=pages.inspect(store,chat,idx);
  if(view.transaction||!storySpeaker(m)||
     view.stopped||view.pendingMvu||view.blocked){
    noteDiagnostic(currentTrace,{kind:'graph',stage:'选稿待定',floor:idx,swipe:m.swipe_id,
      reason:view.stopped?'改写已停止':view.pendingMvu?'等待变量完成':'选稿或写入尚未完成，未采用'});
    if(!view.transaction&&view.rev)await onRevision(idx,'notice');
    return;
  }
  if(!studioFinal&&view.last&&idx<=q.through){
    if(view.changed||commands.clock.needsRefresh(store,chat,idx))return onRevision(idx,'receipt');
    return;
  }
  const {cfg}=timeContext(store,s);
  const digest=text?c.extractStoryDigest(text,cfg):'';
  const loose=store.cadenceMode==='relaxed';
  const readable=!!digest||loose&&!!c.relaxedStory(text,cfg);
  const formatted=c.onlyPayload(text);
  const ignored = !text ? '未找到正文（空回复、草稿或仅建图）'
    : ['first_message','swipe','regenerate','continue','append','appendFinal'].includes(kind) ? '开场、续写或重新生成'
    : offstage ? '场外或特殊模式'
    : /^<WorldEvent>[\s\S]*<\/WorldEvent>$/i.test(text) || c.isDataOnlyReply(text) || formatted ? '仅数据或世界事件'
    : idx===0 ? '开场楼层' : idx<=q.through ? '重复楼层' : '';
  const skip=s.simEnabled ? ignored : '自动推进已关闭';
  const valid=!skip;
  const first=idx>q.through;
  if(!currentTrace && first && (!kind||kind==='normal') && idx===chat.length-1 && !studioFinal){
    try{
      const ds=diagTraceSuite;
      currentTrace=ds?.store.beginOperation({kind:'story',floorHint:idx,isolated:true,config:ds.host.readSafeConfig()});
      noteDiagnostic(currentTrace,{kind:'session',stage:'只观察到收楼',reason:'未能关联同轮入口，先前的规则状态未知'});
      ds?.store.finishStoryPhase(currentTrace,{outcome:'partial'});
    }catch{}
  }
  noteDiagnostic(currentTrace,{kind:'graph',floor:idx,swipe:m.swipe_id,stage:'收到回复',
    reason:offstage?'场外或特殊模式':planned?planGraphReason:view.page.ignore?'选稿依据不一致':formatted?'仅数据':!text?'未收到正文':readable?'已识别正文':'正文依据未确认'});
  const candidate=first&&idx>0&&!offstage&&!!text&&!formatted&&(!kind||kind==='normal');
  if(candidate&&!studioFinal&&!view.rev&&commands.compat.studioAuto(ctx,globalThis[Symbol.for('st.auto-rewrite-studio.runtime')])){
    noteDiagnostic(currentTrace,{kind:'graph',floor:idx,stage:'选稿',reason:'等待最终选稿'});
    rec.waiting={floor:idx};
    rec.seen.set(idx,view.page);
    noteReceipt(store,idx,'等待最终选稿');
    return;
  }
  if(first)pages.save(store,idx,view.page,m);
  // The clock follows the effective text even when automatic spending is off.
  const timed=!ignored && readable && (s.simEnabled || s.autoGraph);
  const due=c.countReply(q,idx,valid);
  const cycle=q.cycle;
  const unusable=valid&&(!readable||view.page.ignore);
  // A rejected first receipt never reaches clock.record. Remember only that
  // live tail, not its duration or a permission to replay a paid cycle.
  if(first)rec.untimedTail=unusable&&timed&&readable&&view.page.ignore&&!view.page.muted&&
    idx===chat.length-1&&prev?.is_user&&!commands.clock.previous(store,idx)
      ? {floor:idx,visit:expectVisit,row:m,player:prev,key:view.page.key,matches:commands.captureVisit(ctx)}
      : null;
  if(due)rec.live={cycle,floor:idx,step:unusable?'本稿依据不足，未发送':'正在检查',calls:0};
  noteReceipt(store,idx,skip ? '未计轮：'+skip : unusable?'已计轮，正文或建图依据未确认，未发送':due?'已计轮，达到周期':'已计轮');
  saveChatState(store.state,store.lastGraph);
  // Some rejected replies return before onMessageReceived. Report the rejection
  // without publishing an edition, modifying the graph or dispatching a request.
  if(s.autoGraph&&!offstage&&((first&&planned&&!view.page.repairKey)||(unusable&&readable&&view.page.ignore&&!formatted&&text))){
    display(()=>{
      const reason=planned?planGraphReason:heldDetail(view.page);
      observeGraph(store,{at:stamp(),floor:idx,ok:false,reason},true);
      paintGraphReport();
      diagTraceSuite?.collector?.recordReplyAndGraph(currentTrace,{hasReply:true,ok:false,skippedReason:reason});
    });
  }
  if(!text||formatted||/^<WorldEvent>[\s\S]*<\/WorldEvent>$/i.test(text)||unusable)return;
  // Keep local receipt work separate from paid dispatch. An edit can arrive
  // between the host's receipt, graph publication and clock publication.
  const sameTurn=run && (!promptRun || promptRun===run) && run.matches(ctxInfo()) && run.epoch===simulationEpoch;
  const feedbackReceipt=sameTurn?run.receipt:null;
  const delivery=sameTurn?run.graphCheck:null;
  const receipt={committed:false,traceTicket:currentTrace,check:delivery&&delivery.length===idx&&delivery.user===chat[idx-1]&&
    delivery.slot===chat[idx-1]?.swipe_id&&delivery.text===msgText(chat[idx-1]) ? delivery.status:null};
  if(currentTrace&&!receipt.check&&s.autoGraph&&!offstage)noteDiagnostic(currentTrace,{
    kind:'prompt',stage:'本稿与请求的对应关系',reason:'未核实本稿的请求参数，不能断定曾经插入或从未插入规则'});
  async function finishLocal(selected,version,current){
    let jump=receipt.jump;
    if(!jump&&first&&timed&&digest&&!receipt.committed&&!version.page.ignore&&!version.page.muted&&ctx.groupId==null&&current()){
      jump=commands.travel.step(store,chat,idx,digest,currentUserName(),timeContext(store,s));
      if(jump){
        receipt.jump=jump;
        if(jump.blocked){
          noDispatch=true;
          noteReceipt(store,idx,'时间切换未完成，旧记录保留。请核对历史或存档大小。');
          rec.fault=true;
          return;
        }
        retainedHistory.delete(store);
        revisions.set(store,(revisions.get(store)||0)+1);
        expectSuite?.progress?.invalidate?.();
        noDispatch=true;
      }
    }
    const pending={floor:idx,epoch:simulationEpoch,finishLocal};
    if(first&&timed&&!version.page.ignore)rec.receiving=pending;
    try{
      if(!receipt.committed)await onMessageReceived(idx,{receiptFloor:idx,offstage,edition:version.page,receipt});
      if(!current())return;
      if(first && (valid||timed) && (store.state||timed) && store===chatStore() && ctxInfo()?.chat?.[idx]===selected){
        const measured=timed&&commands.clock.record(store.state,chat,idx,version,{...timeContext(store,s),jump});
        const state=measured||store.state;
        if(state?.clock?.timeline?.rows?.[idx]?.departure)noDispatch=true;
        if(measured&&!version.page.muted&&!jump){
          c.receiveMail(state,idx,commands.actions);
          const earlier=chat[idx-1],input=earlier?.is_user&&!earlier.is_system&&!earlier.extra?.is_hidden&&
            !c.isNonStoryUserInput(msgText(earlier),earlier.extra)?c.storyUserText(msgText(earlier)):'';
          commands.actions.observe(state,idx,digest,input,currentUserName());
        }
        if(!jump&&timed&&state?.living&&!version.page.muted)confirmFeedback(feedbackReceipt,state,chat,idx,digest||loose&&c.relaxedStory(text,cfg)||'',commands.actions);
        if(valid&&state){
          c.noteContact(state,store.storyTrips?.length?selectedHistory(chat):chat,idx,currentUserName(),m=>c.selectionText(m,cfg));
          for(const ev of state.macroWorld?.events||[]){
            const proof=state.facts.filter(f=>f.floor===idx&&(f.content?.includes(ev.title)||ev.factions?.some(n=>f.content?.includes(n))));
            if(proof.length)ev.interventions=[...(ev.interventions||[]),...proof.map(f=>({floor:idx,id:f.id,text:f.content.slice(0,100)}))].slice(-6);
          }
        }
        if(state)saveChatState(state,store.lastGraph);
        display(()=>refs?.paintSim?.());
      }
    }finally{
      if(rec.receiving===pending)delete rec.receiving;
    }
  }
  await finishLocal(m,view,live);
  if (!live()) {
    if(due && chatStore()===store) {liveStep(store,cycle,'聊天变化，未启动推进');noteReceipt(store,idx,'已计轮，聊天变化，未启动推进');}
    return;
  }
  if(due&&noDispatch){liveStep(store,cycle,'已确认选稿，本次不补发');return;}
  if (due && store===chatStore() && q===store.cadence && q.cycle===cycle && q.through===idx && ctxInfo()?.chat?.[idx]===m) {
    const originTicket = currentTrace;
    void maybeRunWorldAdvance(idx,store,cycle,'interval',originTicket);
  }
}

async function onMessageReceived(messageId,{receiptFloor=-1,offstage=false,edition=null,rolled=false,receipt=null}={}) {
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
    if (!storySpeaker(msg)) return;

    const receiving=bindAdvance({receiptFloor});
    const c = await loadCore();
    if (!receiving()||!storySpeaker(msg)) return;
    // Bind afresh to the live array. All asynchronous graph writes stay strict.
    const current=bindAdvance();
    const { policy } = currentBridgeContext(c);
    const text = c.graphMarkup(msgText(msg));

    // 场外/特殊模式楼层标记与安全跳过（配对标记上一条用户拷打输入 + 当前 AI 回复，防止下轮误读）
    const preceding=chatArr[idxInChat-1];
    const nonStory = offstage || c.isNonStoryReply(text,msg.extra) ||
      (preceding?.is_user && c.isNonStoryUserInput(msgText(preceding),preceding.extra));
    if (nonStory) {
      try {
        if (!msg.extra || typeof msg.extra !== 'object') msg.extra = {};
        msg.extra.world_engine_non_story = true;
        // A newly protected scene must never be offered as an old false match.
        if(!rolled&&offstage&&preceding?.is_user&&c.isWrappedOmegaScene(msgText(preceding)))
          msg.extra.world_engine_explicit_pause=true;
        const prevMsg = idxInChat > 0 ? chatArr[idxInChat - 1] : null;
        if (prevMsg && prevMsg.is_user) {
          if (!prevMsg.extra || typeof prevMsg.extra !== 'object') prevMsg.extra = {};
          prevMsg.extra.world_engine_non_story = true;
        }
      } catch { /* ignore */ }
      // Discussion may quote a valid graph block. It is never a graph submission.
      s.lastGraph = { at: stamp(), ok: true, reason: '场外/特殊模式已休眠跳过', floor: effectiveFloor };
      diagTraceSuite?.collector?.recordReplyAndGraph(receipt?.traceTicket, { hasReply: true, ok: false, acceptedCount: 0, skippedReason: '场外/特殊模式已休眠跳过' });
      paintGraphReport();
      return;
    }

    const hasHaroMarkup = /<(?:ta_graph_delta|graph_op)\b/i.test(text);
    const wantOwn = s.autoGraph === true;
    const wantHaro = !edition?.ignore && policy.parseHaroDelta && hasHaroMarkup;
    const source = graphSource(peekChatStore());
    if (!source) return;
    const original = source.state;
    const existing = cloneGraph(original);
    // Keep the graph identity for live readers, but never expose a pending draft.
    function commitGraph(next, report,accepted=false) {
      // Recheck the live owner before mutating an object held by existing readers.
      const live = graphSource(peekChatStore());
      if (!live || live.store !== source.store || live.state !== source.state) return false;
      if (original && next === existing) {
        for (const key of Object.keys(original)) {
          if (!Object.prototype.hasOwnProperty.call(next, key)) delete original[key];
        }
        Object.assign(original, next);
        next = original;
      }
      const saved=saveChatState(next, report, null, source);
      if (saved) source.state=next;
      if(saved&&receipt)receipt.committed=true;
      if(accepted&&report)noteDiagnostic(receipt?.traceTicket,{kind:'graph',floor:effectiveFloor,stage:'接收及保存',
        reason:saved?'已更新会话元数据，未确认宿主落盘':'未能写入会话元数据',stored:saved,
        facts:report.facts,grants:report.grants,moves:report.moves,flags:report.flags});
      if(saved&&accepted&&report?.ok&&!nonStory&&(report.facts||report.grants||report.moves||report.flags))
        commands.pages.confirm(chatStore(),effectiveFloor,msg,edition);
      return saved;
    }

    // 即使停用自动建图（如依赖旧存档回填/世界书激活），只要启用了世界推进也照常激活提及角色并触发后台推进
    if (!wantOwn && !wantHaro) {
      noteDiagnostic(receipt?.traceTicket,{kind:'graph',stage:'建图跳过',floor:effectiveFloor,reason:'未开启自动建图或没有可兼读的块'});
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

    if(edition?.muted){
      noteDiagnostic(receipt?.traceTicket,{kind:'graph',stage:'建图跳过',floor:effectiveFloor,reason:'本楼已撤销'});return;
    }
    if (existing&&!rolled) {
      // Replacing an already graphed source must also retire paths that
      // referenced its old ids, even when the new local ids happen to match.
      if(existing.facts?.some(f=>f.floor===effectiveFloor)&&existing.facts.some(f=>f.advanceBasis||f.causeGroups||f.basisFactIds?.length)){
        const reset=commands.withdraw(c,existing,effectiveFloor,false,false,true);
        if(reset.touched)existing.worldDigest='';
      }else c.rollbackFloor(existing, effectiveFloor, { exact:true, keepCheckpoints:true });
    }

    const { parsed, fromExtra } = edition?.ignore ? {} :
      rolled&&!text.includes('<ep_delta>') ? {} : extractDeltaForMessage(msg, c, text);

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
          noteDiagnostic(receipt?.traceTicket,{kind:'graph',floor:effectiveFloor,stage:'解析',reason:'已解析兼读建图块'});
          const saved=commitGraph(state, graph,true);
          diagTraceSuite?.collector?.recordReplyAndGraph(receipt?.traceTicket,{hasReply:true,ok:true,acceptedCount:graph.facts,persistence:saved?'memory_only':'failed'});
          s.lastGraph = graph;
          if(saved)display(()=>observeGraph(peekChatStore(),graph));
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
        const coop=policy.coopActive && policy.yieldDeltaRule;
        // Raw markup is a diagnostic signal only. Never recover stripped,
        // hidden or superseded data from other tools' storage.
        const haroTag=/<(?:ta_graph_delta|graph_op)\b/i.test(msgText(msg));
        const reason = edition?.embeddedGraph ? '显示标签内含建图标记，未采用' :
          edition?.ignore ? heldGraphReason :
          text.includes('<ep_delta>') ? 'JSON 解析失败' :
          coop && !policy.parseHaroDelta ? '已让渡建图规则，兼读哈罗建图块已关闭' :
          policy.parseHaroDelta && haroTag ? (hasHaroMarkup
            ? '哈罗建图块 JSON 或操作格式无效，未采用'
            : '检测到哈罗标记，当前有效正文未含建图所需的完整数据') :
          coop ? '哈罗协作中，本轮有效正文未含建图块' : '本轮没有 <ep_delta> 块';
        s.lastGraph = { at: stamp(), ok: false, reason, floor: effectiveFloor };
        commitGraph(source.state, s.lastGraph);
        display(()=>{
          const detail=reason===heldGraphReason?heldDetail(edition):reason;
          noteDiagnostic(receipt?.traceTicket,{kind:'graph',stage:'解析与接收',floor:effectiveFloor,reason:detail});
          const explanation=reason==='本轮没有 <ep_delta> 块'?
            ({system:'本轮请求参数里有完整建图规则，已收到的回复里没有建图块。',
              restored:'本轮请求中补回了规则，已收到的回复里没有建图块。',
              assistant:'建图规则落在助手消息里，回复未带建图块。',
              missing:'本轮请求参数未找到完整建图规则。'})[receipt?.check]||'未核实本轮的请求参数，不能确定规则是否送达。':'';
          observeGraph(peekChatStore(),{...s.lastGraph,reason:explanation||detail},!!edition?.ignore);
          diagTraceSuite?.collector?.recordReplyAndGraph(receipt?.traceTicket, { hasReply: true, ok: false, acceptedCount: 0, skippedReason: detail });
        });
        paintGraphReport();
        refs?.refresh?.();
      }
      // 关键修复：本轮即使未输出 <ep_delta>，只要开启后台推进也照常推进，避免卡死 28 轮不触发

      return;
    }

    const state = existing || c.emptyState();
    noteDiagnostic(receipt?.traceTicket,{kind:'graph',stage:'解析',floor:effectiveFloor,
      reason:fromExtra?'已解析当前选稿的旧式备份':'有效正文有完整建图块，解析成功'});
    const stat = c.applyDelta(state, parsed.delta, { floor: effectiveFloor, day: state?.clock?.day ?? 0 });
    if(stat.errors?.length)noteDiagnostic(receipt?.traceTicket,{kind:'graph',stage:'应用建图块',floor:effectiveFloor,
      reason:'有 '+stat.errors.length+' 条异常，已跳过不合规内容'});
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
      actors: stat.actorsAdded, places: stat.placesAdded, moves: stat.moves, flags: stat.flagsAdded||0,
      errors: stat.errors.slice(0, 6),
      totalFacts: state.facts.length,
      totalGrants: state.grants.length,
    };
    const saved = commitGraph(state, graph,true);
    s.lastGraph = graph;
    if(saved)display(()=>observeGraph(peekChatStore(),graph));
    diagTraceSuite?.collector?.recordReplyAndGraph(receipt?.traceTicket, { hasReply: true, ok: true, acceptedCount: stat.factsAdded, persistence: saved ? 'memory_only' : 'failed' });
    if (!saved) graph.errors = [...(graph.errors || []), '会话元数据不可写，图谱只留在内存'];
    paintGraphReport();
    refs?.refresh?.();
    updateChrome();

  } catch (e) {
    noteDiagnostic(receipt?.traceTicket,{kind:'graph',stage:'建图失败',reason:'处理时发生异常，未确认写入'});
    s.lastGraph = { at: stamp(), ok: false, reason: '建图异常：' + (core?.redact?.(e?.message)||'未完成') };
    paintGraphReport();
  }
}

// Only host-confirmed receipts change the counter. All edit paths converge
// here even when the host reuses an object or merges a temporary tail.
function timeContext(store,s=settings()){
  return {prefs:core.preferences({...store}),books:clockBooks(),loose:store.cadenceMode==='relaxed',
    cfg:{customStoryTags:parseCustomStoryTags(s),customExcludeTags:parseCustomExcludeTags(s),
      includeSnapshot:false,includeParallel:false,promptOnlyRegexes:collectPromptOnlyRegexes(s)}};
}
function prepareGraphChange(i,action){
  const ctx=ctxInfo(),store=ctx?.chatMetadata?.[CHAT_KEY],chat=ctx?.chat,m=chat?.[i];
  const restore=action==='restore', {pages,clock}=commands;
  if(commands.travel.hidden(store)(i))return {text:'第 '+i+' 楼属于另一段时间线，不能将其建图块写入当前图谱。'};
  const stale='聊天或选稿有变化，请重新核对。';
  function selection(){
    if(!m||!store?.state||!store.storyEditions?.[i]||previewFixture||!currentBoot()||
       pages.waiting(store,chat)||pages.local(store).fault||pages.local(store).receiving||
       pages.local(store).positions?.get(m)!==i||clock.needsRefresh(store,chat,i))return;
    const view=pages.inspect(store,chat,i);
    if(view.changed||view.blocked||view.transaction||!pages.owner(m,view.page))return;
    return view;
  }
  const view=selection();
  if(!view)return {text:'第 '+i+' 楼没有能核实的定稿记录，或选稿仍在变化。'};
  if(restore&&!view.page.muted)return {text:'第 '+i+' 楼没有已撤销的建图。'};
  if(!restore&&view.page.muted)return {text:'第 '+i+' 楼已撤销，不会自动重建。'};
  if(!restore&&(!view.page.confirmed||view.page.ignore))return {text:'缺少这份稿件成功建图的依据，未撤销。'};
  const revision=store.storyEditions[i],valid=bindAdvance();
  const text='第 '+i+' 楼 · '+(restore?
    '将读取当前稿已有的建图块，不根据正文推测。请确认建图块与正文一致。':
    '撤销这一稿的事实、知情、可回退的关联结果和对应耗时。保留聊天、独立记录和已发生的费用。');
  return {floor:i,text:text+' 不调用模型。',confirm(){
    if(!valid()||store.storyEditions[i]!==revision)return stale;
    const now=selection();
    if(!now||now.page.key!==view.page.key||now.page.muted!==view.page.muted||
       now.page.confirmed!==view.page.confirmed)return stale;
    const page=now.page,state=store.state;
    if(restore){
      const rebuilt=commands.reconstruct(core,clock,cloneGraph(state),chat,i,now,timeContext(store),
        core.graphMarkup(msgText(m)),currentBridgeContext(core).policy.parseHaroDelta);
      if(!rebuilt)return '本稿缺少可用的建图块或时间依据，保持撤销。请核对这份稿件。';
      rebuilt.page.confirmed=pages.owner(m,page);
      rebuilt.report.at=stamp();
      if(!valid()||!publishChanges([[store,'state',rebuilt.state],[store,'lastGraph',rebuilt.report],
        [store.storyEditions,i,rebuilt.page]]))return '记录未能写入，保持撤销。';
      settings().lastGraph=rebuilt.report;
      display(()=>observeGraph(store,rebuilt.report));
      revisions.set(store,(revisions.get(store)||0)+1);
    }else{
      const held={slot:page.slot,clock:clock.previous(store,i)};
      const entry={...page,muted:true,ignore:true,holds:[...(page.holds||[]),held]};
      delete entry.confirmed;
      delete entry.untimed;
      withdrawRevision(store,i,false,null,null,false,[[store.storyEditions,i,entry]]);
    }
    simulationEpoch++;
    try {
      const tk = diagTraceSuite?.store?.beginOperation({ kind: 'manual_action', floorHint: i, isolated: true, config: diagTraceSuite.host?.readSafeConfig?.() });
      if (tk) {
        noteDiagnostic(tk,{kind:'graph',stage:restore?'手动恢复':'手动撤销',floor:i,swipe:m.swipe_id,stored:true,
          reason:'仅本次操作的结果，不能据此还原原始生成'});
        diagTraceSuite.collector?.recordRevision(tk, { withdrawn: !restore });
        diagTraceSuite.collector?.recordPersistence(tk, { persistence: 'memory_only' });
        diagTraceSuite.store.finishStoryPhase(tk, { outcome: 'completed' });
      }
    } catch { /* diagnostic only */ }
    display(()=>{refs?.refresh?.();updateChrome()});
    return '第 '+i+' 楼'+(restore?'已按本稿记录重新建图。':'已撤销，保留原文。')+'随酒馆下次正常保存。';
  }};
}

function latestGraphFloor(){
  const store=ctxInfo()?.chatMetadata?.[CHAT_KEY];
  if(!store?.storyEditions||previewFixture)return 0;
  const keys=Object.keys(store.storyEditions);
  for(let j=keys.length-1;j>=0;j--){
    const page=commands.pages.previous(store,Number(keys[j]));
    if(page?.confirmed||page?.muted)return Number(keys[j]);
  }
  return 0;
}

function withdrawRevision(store,index,tail=false,view=null,prior=null,firstTimed=false,extra=[]){
  const state=store.state, s=settings();
  const undo=commands.travel.unwind(store,index,tail,index===ctxInfo().chat.length-1);
  if(undo?.archived){
    if(!publishChanges([[store,'storyTrips',undo.list],...extra]))throw Error('无法安全更新历史时间线');
    revisions.set(store,(revisions.get(store)||0)+1);
    retainedHistory.delete(store);
    return {archived:true};
  }
  let next=undo?.state||(state?cloneGraph(state):null);
  if(undo&&!undo.priorLine){prior=null;firstTimed=!!view}
  const outcome=next?commands.withdraw(core,next,index,tail):{};
  retainedHistory.delete(store);
  const host=ctxInfo(),chat=host.chat;
  let tripList=undo?.list,recut=false;
  if(view && !view.page.muted && (prior||firstTimed) && !chat[index]?.is_user){
    const timing=timeContext(store,s);
    // An MVU correction and a swipe both enter here. Re-evaluate the
    // selected action against the pre-cut graph before measuring this row.
    if(!tail&&index===chat.length-1&&!view.blocked&&!view.page.ignore&&
       host.groupId==null&&storySpeaker(chat[index])&&commands.compat.selected(chat[index])&&
       !commands.compat.temporary(chat[index])&&(s.autoGraph||s.simEnabled)){
      const digest=core.extractStoryDigest(core.receiptText(msgText(chat[index])),timing.cfg);
      const draft={state:next,storyTrips:tripList??store.storyTrips,
        storyEditions:{...store.storyEditions,[index]:view.page}};
      const jump=commands.travel.step(draft,chat,index,digest,currentUserName(),timing);
      if(jump?.blocked)throw Error('当前时间边界无法重算');
      if(jump){
        next=draft.state;tripList=draft.storyTrips;timing.jump=jump;
        recut=true;prior=null;
      }
    }
    const measured=commands.clock.record(next,chat,index,view,timing,prior);
    if(recut&&!measured)throw Error('无法同时保存时间与本次选稿');
    next=measured||next;
  }
  if(tripList)extra=[...extra,[store,'storyTrips',tripList]];
  if(next)commands.actions.refreshMail(next,ctxInfo().chat.length-1,false);
  const report=store.lastSimReport;
  const invalid=recut||!!undo||outcome.touched||outcome.limited||store.simLastTurn>=index||
    (report?.ok&&report?.floor>=index)||
    Boolean(store.summary&&!Number.isInteger(report?.floor)&&!(store.simLastTurn>=0));
  const failedOld=!invalid&&report?.ok===false&&report.floor>=index;
  const changes=[];
  if(next&&!state)changes.push([store,'state',next]);
  if(next&&state){
    if(invalid)next.worldDigest='';
    // Keep existing graph references live. Publish the validated copy and
    // all related metadata in the same reversible change set.
    for(const key of Object.keys(next))changes.push([state,key,next[key]]);
    for(const key of Object.keys(state))if(!Object.hasOwn(next,key))changes.push([state,key,null,true]);
  }
  if(store.lastGraph?.floor>=index)changes.push([store,'lastGraph',null]);
  if(invalid){
    changes.push([store,'summary',''],[store,'lastSimReport',null],
      [store,'simLastTurn',-1],[store,'simLastScene',''],
      [store,'revisionImpact',{floor:index,limited:!!outcome.limited,retained:outcome.retained||0,summary:!!store.summary,
        actions:!!outcome.touched,grants:!!outcome.stats?.grantsRemoved}]);
  }
  if(failedOld)changes.push([store,'lastSimReport',null]);
  if(!publishChanges([...changes,...extra]))throw Error('当前存档无法安全更新');
  if(invalid||failedOld){s.simLastResult=null;s.simLastSkip=null;}
  s.lastGraph=store.lastGraph||null;
  revisions.set(store,(revisions.get(store)||0)+1);
  try { expectSuite?.progress?.invalidate?.(); expectSuite?.edit?.refresh?.(); } catch { /* ignore */ }
  return outcome;
}

function recoveryNote(state){
  const i=state?.living?.recoveryFloor;
  return Number.isSafeInteger(i)?'第 '+i+' 楼超出完整快照范围。已核对可追溯的记录，旧目标和事件进度可能无法完整还原。已用额度保留。':'';
}
function revisionMessage(store){
  const rec=commands.pages.local(store);
  if(rec.fault)return '无法核实改稿结果。已暂停相关推进，请保留原档并检查选稿。';
  if(rec.waiting)return '正在等待重写工作台确认最终稿，本次尚未计轮。';
  if(rec.busy.size)return '正在核对改稿和相关记录。';
  if(commands.pages.waiting(store,ctxInfo()?.chat))return '等待选稿完成或本稿变量确认，暂不推进。';
  const note=store.revisionImpact;
  if(!note)return '';
  const parts=[note.summary?'上次摘要':'',note.actions?'相关行动':'',note.grants?'相关知情记录':''].filter(Boolean);
  const scope=parts.length?parts.join('、'):'相关推进结果';
  const kept=note.retained?'有独立依据的行动已保留。':'';
  const pause=settings().simEnabled?'默认等下一次正常推进。':'自动推进已关闭。';
  if(note.limited)return recoveryNote(store.state)+pause;
  return '第 '+note.floor+' 楼已变更，'+scope+'已停用。'+kept+pause+'手动推进可能产生新的费用。';
}
function noteRevision(store,index,page){
  const reason=page.stopped?'已停止的稿件未生效':page.pendingMvu?'变量尚未确认':
    page.page.ignore?'旧建图块未沿用，等待新依据':page.blocked?'等待最终选稿':'已更新选稿，不重复计轮';
  noteReceipt(store,index,reason);
}

function refreshTime(store,chat,i,view){
  const {clock,withdraw,actions}=commands,original=store.state;
  if(!clock.needsRefresh(store,chat,i))return false;
  const affected=original?.facts?.some(f=>f.journey&&f.floor>=i)||original?.grants?.some(g=>g.transit&&g.knownAtFloor>=i)||
    original?.actors?.some(a=>a.offstageEnd?.floor>=i)||original?.macroWorld?.chronicle?.some(c=>c.ruling?.floor>=i);
  if(!affected)return clock.refresh(store,chat,i,view,timeContext(store));
  const copy={...store,state:cloneGraph(original)};
  if(!clock.refresh(copy,chat,i,view,timeContext(store)))return false;
  const checked=withdraw(core,copy.state,i,false,true);
  actions.refreshMail(copy.state,chat.length-1,false);
  if(checked.touched||checked.stats.grantsRemoved)copy.state.worldDigest='';
  const changes=Object.keys(copy.state).map(k=>[original,k,copy.state[k]]);
  if(checked.touched||checked.stats.grantsRemoved){
    changes.push([store,'summary',''],[store,'lastSimReport',null],
      [store,'revisionImpact',{floor:i,limited:!!checked.limited,summary:!!store.summary,actions:checked.touched,grants:!!checked.stats.grantsRemoved}]);
  }
  if(!publishChanges(changes))throw Error('时间与后续结果无法一起更新');
  if(checked.touched||checked.stats.grantsRemoved)settings().simLastResult=null;
  return true;
}

async function onRevision(messageId,kind='edit',moved=null) {
  if(endedReply && kind!=='notice' && Number(messageId)<=endedReply.idx)endedReply=null;
  if (!currentBoot() || nativeDisabled()) return;
  display(()=>{refs?.reflections?.clear();refs?.advanceBook?.clear()});
  const ctx=ctxInfo(),store=chatStore(),index=Number(messageId),chat=ctx?.chat;
  if(!store||!Array.isArray(chat)||!Number.isInteger(index)||index<0||!chat[index]||!currentBoot())return;
  const m=chat[index],pages=commands.pages,rec=pages.local(store);
  const last=moved?.entry||pages.previous(store,index);
  const prior=moved?moved.clock:commands.clock.previous(store,index)||(last?.muted&&last.holds?.find(h=>h.slot===last.slot)?.clock);
  const user=m.is_user||m.role==='user';
  if(!prior&&!user&&(m.is_system||m.role==='system'||serviceRow(m)))return;
  const view=pages.inspect(store,chat,index,kind,last);
  if(view.transaction)return;
  // An old-scene receipt binds both rows. Reconcile an edited player row
  // through the same withdrawal path as a changed answer, without a new turn.
  if(user&&!moved&&chat[index+1]&&store.storyEditions?.[index+1]?.sceneRepair){
    const next=pages.inspect(store,chat,index+1);
    if(!next.page.sceneRepair&&!next.transaction){
      await onRevision(index+1,'notice');
      if(!prior||store!==chatStore()||ctxInfo()?.chat!==chat)return;
    }
  }
  const arriving=rec.arriving;
  if(!moved&&!prior&&!view.last&&arriving?.floor===index){
    // An edit notification is not a second receipt. A simultaneous rewrite
    // or slot change must not apply the old block before admission.
    const same=arriving.row===m&&!view.blocked&&!view.page.ignore;
    if(same&&arriving.edited===undefined&&arriving.text===msgText(m)&&arriving.initial.key===view.page.key)return;
    if(same&&arriving.initial.displayKey&&arriving.initial.displayKey===view.page.displayKey)
      arriving.edited=msgText(m);
    else{
      simulationEpoch++;
      rec.seen.set(index,{...arriving.initial,ignore:true});
    }
    return;
  }
  // A change to the opening timestamp also changes the following interval.
  if(user && !prior && kind!=='delete' && commands.clock.previous(store,index+1) && chat[index+1]){
    const next=pages.inspect(store,chat,index+1);
    if(!next.changed && refreshTime(store,chat,index+1,next)){
      simulationEpoch++;
      revisions.set(store,(revisions.get(store)||0)+1);
      display(()=>refs?.paintSim?.());
    }
  }
  // Even a service-marked player row can remove the next floor's time
  // anchor. Recheck that span first, but never adopt a payload from this row.
  if(user&&!prior&&(serviceRow(m)||!m.is_user))return;
  const request=rec.waiting?.floor===index?rec.waiting:null;
  if(!view.changed&&!request&&!rec.fault&&!moved){
    if(refreshTime(store,chat,index,view)){
      simulationEpoch++;
      revisions.set(store,(revisions.get(store)||0)+1);
      display(()=>refs?.paintSim?.());
    }
    return;
  }
  if(view.page.repairKey&&last?.repairKey===view.page.repairKey&&!request&&!moved&&!rec.fault&&
      !view.blocked&&!view.stopped&&!view.pendingMvu&&!view.transaction&&!view.page.muted&&
      storySpeaker(m)&&commands.compat.selected(m)&&!commands.compat.temporary(m)&&!serviceRow(m)&&
      (view.page.sceneRepair?legacyScenePair(core,store,chat,index):
        !core.isNonStoryReply(msgText(m),m.extra)&&!(chat[index-1]?.is_user&&core.isNonStoryUserInput(msgText(chat[index-1]),chat[index-1].extra)))){
    // Same body, same selected generation. Variable refreshes cannot turn
    // a paid archive into a new graph operation.
    simulationEpoch++;
    if(last.untimed!=null)view.page.untimed=last.untimed;
    pages.save(store,index,view.page,m);
    return;
  }
  const pending=rec.receiving;
  const firstTimed=!moved&&!request&&!prior&&pending?.floor===index&&pending.epoch===simulationEpoch;
  // A paid single-floor repair has no live delta to reapply. With the
  // same selected words, a variable-only correction may revise an existing
  // time span, but must never withdraw that repair or replay the receipt.
  if(!moved&&!request&&!firstTimed&&!rec.fault&&!rec.busy.has(index)&&
     store.storyEditions?.[index]&&!view.blocked&&!view.page.ignore&&!view.page.muted&&
     !view.page.embeddedGraph&&!prior?.cut&&storySpeaker(m)&&commands.compat.selected(m)&&
     !commands.compat.temporary(m)&&pages.sameArchiveBody(m,view)&&
     commands.chronology.repairedBody(store.state,index,last)&&
     !(store.storyTrips?.length&&commands.travel.hidden(store)(index))&&
     !core.isNonStoryReply(msgText(m),m.extra)&&
     !(chat[index-1]?.is_user&&core.isNonStoryUserInput(msgText(chat[index-1]),chat[index-1].extra))){
    const zone=core.clockInputs(m).zone;
    if(!zone||!prior?.world||prior.pinned||zone===prior.world){
      simulationEpoch++;
      revisions.set(store,(revisions.get(store)||0)+1);
      try{
        if(!writableField(store.storyEditions,index))throw Error('read-only edition');
        if(commands.clock.needsRefresh(store,chat,index)&&!refreshTime(store,chat,index,view))throw Error('clock');
        if(last.untimed!=null&&store.state?.clock?.timeline?.rows?.[index]==null)view.page.untimed=last.untimed;
        view.page.archiveKey=pages.archiveKey(m,view.page);
        pages.save(store,index,view.page,m);
        display(()=>{refs?.paintSim?.();refs?.refresh?.()});
      }catch{rec.fault=true;}
      return;
    }
  }
  if((view.displayOnly||view.keepEdit||view.page.muted&&last?.muted&&view.page.slot===last.slot)&&!moved&&!rec.fault&&!rec.busy.has(index)&&
     !commands.clock.needsRefresh(store,chat,index)){
    // Fence all old writes, including an add/remove cycle. If the initial
    // graph was still being built, finalize only the latest local selection.
    simulationEpoch++;
    revisions.set(store,(revisions.get(store)||0)+1);
    if(request)rec.seen.set(index,view.page);
    else if(store.storyEditions?writableField(store.storyEditions,index):writableField(store,'storyEditions'))
      pages.save(store,index,view.page,m);
    else if(view.keepEdit){rec.fault=true;noteReceipt(store,index,'无法保存本次选稿标识，原记录已保留。');return;}
    if(firstTimed)
      await pending.finishLocal(m,view,bindAdvance({watchState:false,receiptFloor:index}));
    return;
  }
  if(!view.last&&!view.rev&&!request&&kind==='notice')return;
  if(request&&view.rev&&!view.blocked){
    delete rec.waiting;
    return onStoryReceived(index,'normal',{studioFinal:true,noDispatch:kind==='variable'||kind==='reload'});
  }
  if(request&&!view.rev&&kind==='notice')return;
  if(request&&!view.blocked)delete rec.waiting;
  const ticket=Symbol();
  rec.busy.set(index,ticket);
  simulationEpoch++;
  let revisionTrace=null;
  if(!user && kind!=='reload' && kind!=='delete' && !previewFixture && storySpeaker(m)){
    try {
      revisionTrace=diagTraceSuite?.store?.beginOperation({kind:kind==='swipe'?'swipe':'manual_action',
        floorHint:index,isolated:true,config:diagTraceSuite.host.readSafeConfig()});
      noteDiagnostic(revisionTrace,{kind:'graph',stage:kind==='swipe'?'切换选稿':'选稿变化',floor:index,
        swipe:m.swipe_id,reason:view.blocked?'等待最终选稿':view.page.muted?'本稿已撤销':'只核对当前选稿，不能据此推断原请求'});
    }catch{}
  }
  try{
    // An old operation may finish billing, but cannot publish into this page.
    const held=rec.untimedTail;
    const firstSelection=!prior&&!firstTimed&&!request&&!moved&&last?.ignore&&held?.floor===index&&
      held.visit===expectVisit&&held.key===last.key&&index===chat.length-1&&held.row===m&&held.player===chat[index-1]&&
      held.matches(ctx)&&store.cadence?.through===index&&view.changed&&!view.blocked&&
      !view.page.ignore&&!view.page.muted&&!view.page.embeddedGraph&&!view.pendingMvu&&!view.stopped&&
      !user&&storySpeaker(m)&&commands.compat.selected(m)&&!commands.compat.temporary(m)&&
      (kind==='swipe'||kind==='receipt'||kind==='notice')&&(settings().autoGraph||settings().simEnabled)&&
      !core.isNonStoryReply(msgText(m),m.extra)&&!core.isNonStoryUserInput(msgText(held.player),held.player.extra);
    const outcome=withdrawRevision(store,index,false,view,prior,firstTimed||firstSelection);
    if(held?.floor===index&&!view.page.ignore)delete rec.untimedTail;
    if(outcome.archived){
      delete view.page.confirmed;
      pages.save(store,index,view.page,m);
      rec.fault=false;
      noteReceipt(store,index,'仅更新旧时间线的选稿记录，当前图谱未切换');
      return;
    }
    pages.save(store,index,view.page,m);
    if(!view.page.muted&&storySpeaker(m)&&!view.blocked&&!core.onlyPayload(core.receiptText(msgText(m)))&&
       (settings().autoGraph||currentBridgeContext(core).policy.parseHaroDelta)){
      await onMessageReceived(index,{edition:view.page,rolled:true,receipt:{traceTicket:revisionTrace}});
    }
    if(chatStore()!==store||rec.busy.get(index)!==ticket)return;
    rec.fault=false;
    noteRevision(store,index,view);
  }catch{
    rec.fault=true;
  }finally{
    if(revisionTrace)display(()=>diagTraceSuite?.store?.finishStoryPhase(revisionTrace,{outcome:rec.fault?'failed':'completed'}));
    if(rec.busy.get(index)===ticket)rec.busy.delete(index);
    if(chatStore()===store)display(()=>{refs?.refresh?.();refs?.paintSim?.();updateChrome()});
  }
}

async function onMessagesDeleted() {
  endedReply=null;
  if (!currentBoot() || nativeDisabled()) return;
  graphNotices.delete(peekChatStore());
  display(()=>{refs?.reflections?.clear();refs?.advanceBook?.clear()});
  const ctx=ctxInfo(),store=chatStore(),chat=ctx?.chat;
  if(!store||!Array.isArray(chat))return;
  simulationEpoch++;
  const pages=commands.pages,rec=pages.local(store);
  try {
    const moved=commands.clock.shifted(store,chat);
    const turns=store.cadence?.floors?.length;
    const q=initCadence();
    if(q&&turns===q.floors.length+1&&turns%q.every===0&&store.lastCycle?.calls>0&&
       store.lastCycle.cycle===q.cycle)q.undoneBoundary=turns;
    pages.trim(store,chat.length);
    withdrawRevision(store,chat.length,true);
    // Studio replaces the source row before emitting the tail deletion.
    // A native middle deletion may have moved more than the last row.
    for(let i=0;i<chat.length;i++){
      if(chatStore()!==store||ctxInfo()?.chat!==chat)return;
      const prev=pages.previous(store,i);
      if(moved.has(i)||prev&&chat[i]&&pages.read(chat[i]).key!==prev.key)await onRevision(i,'delete',moved.get(i));
    }
    display(()=>{refs?.refresh?.();refs?.paintSim?.();updateChrome()});
  } catch {rec.fault=true;}
}
// An automatic review may stop without emitting a final replacement.
// Only a later real user turn confirms the original in this case. Do not
// turn a delayed confirmation into a retroactive model request.
async function onNextUser(id){
  endedReply=null;
  if (!currentBoot() || nativeDisabled()) return;
  display(()=>{refs?.reflections?.clear();refs?.advanceBook?.clear()});
  // Pin the newly sent row before other listeners can edit it. Only our own
  // synchronous initialization of a previously empty store may add an anchor.
  const run=promptRun, ctx=ctxInfo();
  const pin=run?.opening && Number(id)===ctx?.chat?.length-1 && run.opening(ctx);
  const store=chatStore(),chat=ctx?.chat;
  if(run?.opening)run.opening=pin && store===peekChatStore()
    ? commands.capturePromptOpening(ctx,ctx.chatMetadata,CHAT_KEY,revisions,false) : null;
  if(!store||!chat?.[id]?.is_user||serviceRow(chat[id])||commands.compat.temporary(chat[id]))return;
  const rec=commands.pages.local(store),i=rec.waiting?.floor;
  if(!Number.isInteger(i)||i>=Number(id)||!chat[i])return;
  const view=commands.pages.inspect(store,chat,i);
  if(view.transaction||view.blocked)return;
  delete rec.waiting;
  await onStoryReceived(i,'normal',{studioFinal:true,noDispatch:true});
}
async function checkDelayedVariables(store) {
  if(!store)return;
  const chat=ctxInfo()?.chat;
  if(!chat)return;
  for(const [key,page] of Object.entries(store.storyEditions||{})){
    if(!page?.pendingMvu)continue;
    const i=Number(key);
    if(store!==chatStore()||ctxInfo()?.chat!==chat)return;
    if(chat[i]&&commands.pages.inspect(store,chat,i).changed)await onRevision(i,'variable');
  }
}
async function onMessageEdited(id){return onRevision(id,'edit')}
async function onChangedRow(id){return onRevision(id,'notice')}

function watchSelectedRows(){
  const ctx=ctxInfo();
  if(!Array.isArray(ctx?.chat) || (!ctx.chat.length && !peekChatStore()))return;
  const store=chatStore();
  if(!store)return;
  const pages=commands.pages;
  pages.seed(store,ctx.chat);
  try{
    for(const floor of commands.actions.lostChoices(store.state,ctx.chat))
      withdrawRevision(store,floor);
    if(commands.clock.recover(store,ctx.chat,timeContext(store)))
      revisions.set(store,(revisions.get(store)||0)+1);
  }catch{pages.local(store).fault=true}
  initCadence();
  // Reload checks previously tracked rows only. Never count or spend on load.
  const keys=Object.keys(store.storyEditions||{});
  if(!keys.length)return;
  return (async()=>{
    if(keys.some(k=>Number(k)>=ctx.chat.length))await onMessagesDeleted();
    for(const key of keys){
      if(chatStore()!==store||ctxInfo()?.chat!==ctx.chat)return;
      const i=Number(key);
      if(ctx.chat[i]&&(pages.inspect(store,ctx.chat,i).changed||commands.clock.needsRefresh(store,ctx.chat,i,true)))await onRevision(i,'reload');
    }
  })();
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
// The global echo density is a read-only fallback until this chat chooses a tier.
const WORLD_TIERS = Object.freeze({
  light: ['轻量',5000], standard: ['标准',10000], rich: ['丰富',20000], immersive: ['沉浸',30000],
});
function worldTierName(p, density) {
  return Object.hasOwn(WORLD_TIERS,p?.richness) ? p.richness :
    density==='compact' ? 'light' : density==='detailed' ? 'rich' : 'standard';
}
function worldAmount(n) {
  return Number.isFinite(n)&&n>=0 ? Math.ceil(n).toLocaleString('en-US') : '—';
}
function renderWorldUsage(root,report) {
  const target=root.find('#we-world-use');
  if(!report || !Object.hasOwn(WORLD_TIERS,report.richness) || !Number.isFinite(report.used)) {
    target.text('这个聊天还没有本轮用量记录。发送一次正文后，可以在这里查看。');
    return;
  }
  const [tier,cap]=WORLD_TIERS[report.richness];
  const amount=worldAmount(report.used);
  const reasons={
    context:'留出正文的回复空间后，能带入的内容较少。',
    noGraphRoom:'剩余空间放不下完整建图规则，这次未加入规则和人物近况。',
    budget:'受本档上限影响，已精简部分内容。',
    legacy:'本聊天仍沿用旧版的字符限制。',
    rotation:'这次放不下所有人的近况，部分人物会轮换带入。',
    unknown:'无法确定剩余空间，已减少补充内容。',
    unverified:'未能核实最终请求，按发送前整理的内容统计。',
    partial:'有些提示未送达，实际用量可能不同。',
  };
  const why=[...new Set(Array.isArray(report.reasons)?report.reasons:[])].filter(k=>Object.hasOwn(reasons,k));
  const labels={graph:'建图规则',scene:'场景回响',actors:'在场人物',world:'世界动态',shots:'分镜',reminder:'提醒',outline:'剧情大纲',other:'其他提示'};
  const detail=Object.entries(labels).filter(([k])=>Number.isFinite(report.parts?.[k])&&report.parts[k]>0)
    .map(([k,title])=>'<li><span>'+title+'</span><b>'+worldAmount(report.parts[k])+' token</b></li>').join('');
  const floor=Number.isSafeInteger(report.floor)&&report.floor>=0?'第 '+report.floor+' 楼 · ':'';
  const expanded=target[0]?.querySelector?.('details')?.open;
  target.html('<div class="we-use-summary"><span>'+floor+tier+'档</span><strong>'+
    (report.estimated?'预计补充 ':'补充 ')+amount+' token</strong></div>'+
    '<div class="we-use-cap">插件本轮上限 '+worldAmount(report.limit??cap)+' token'+(report.estimated?' · 本地估算':'')+'</div>'+
    why.map(k=>'<div class="we-use-why">'+reasons[k]+'</div>').join('')+
    '<details'+(expanded?' open':'')+'><summary>用量明细与说明</summary>'+
    (detail?'<ul>'+detail+'</ul>':'')+'<p>这里只统计伪世界为这次正文补充的提示。聊天记录、角色卡和其他插件另计。'+
    (report.estimated?'已留出余量，估算结果可能与模型实际用量不同。':'')+'费用以服务商账单为准。</p></details>');
}

const TEMPLATE = `
  <div class="we-panes">
    <div class="we-pane" data-tab="overview">

      <div class="we-hero" id="we-hero">
        <div class="jr-banner"></div>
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
          <button type="button" class="menu_button menu_button_small" id="we-reflections-open" aria-expanded="false" aria-controls="we-reflections-box">世界余响</button>
          <button type="button" class="menu_button menu_button_small" id="we-expect-open" aria-expanded="false" aria-controls="we-expect-panel">世界期望</button>
          <button type="button" id="we-ooc-quick" class="menu_button menu_button_small">场外免打扰：关</button>

        </div>
      </div>
      <section id="we-expect-panel" class="we-card we-expect-panel" hidden aria-label="世界期望">
        <div class="we-expect-panel-head">
          <strong>世界期望</strong>
          <button type="button" class="menu_button menu_button_small" id="we-expect-collapse">收起</button>
        </div>
        <div id="we-expect-hint" class="we-expect-hint"></div>
        <div class="we-box" style="line-height:1.65">
          <strong>比如，你想过怎样的生活？</strong>
          <div>“想开一家面包店，偶尔去附近冒险，不想卷入王位争夺。”</div>
          <div class="we-note">如果城里已有招租的铺子，推进时可以优先提到它。不会凭空送你一家店，也不会抹掉已经发生的事。</div>
        </div>
        <div id="we-expect-protection-summary" class="we-note"></div>
        <div class="we-expect-panel-actions">
          <button type="button" class="menu_button menu_button_small" id="we-expect-goto-policy">定位本档保护设置 →</button>
        </div>
        <details id="we-outline" class="we-box we-outline">
          <summary>按大纲走 <span class="we-note" id="we-ol-badge">可选 · 仅本档</span></summary>
          <div class="we-ol-body">
            <div>粘贴大纲，每幕一行。也可以选世界书条目，跟随原文。普通期望只帮你挑线索，大纲会要求正文按你指定的顺序演出。</div>
            <div class="we-ol-source">
              <div class="we-ol-ops">
                <button id="we-ol-books" type="button" class="menu_button" aria-controls="we-ol-picker" aria-expanded="false">从世界书选择</button>
                <button id="we-ol-manual" type="button" class="menu_button" hidden>改用粘贴</button>
              </div>
              <div id="we-ol-picker" hidden>
                <label for="we-ol-book">选择世界书</label>
                <select id="we-ol-book" class="text_pole"></select>
                <label for="we-ol-entry">选择一条大纲</label>
                <select id="we-ol-entry" class="text_pole"></select>
                <div class="we-note">建议把专用大纲条目在酒馆中停用，避免整篇剧情提前进入正文。此处只读，不改变原书开关。</div>
              </div>
              <div id="we-ol-source" class="we-note" role="status" aria-live="polite"></div>
            </div>
            <textarea id="we-ol-text" class="text_pole" aria-label="本档剧情大纲" rows="5" maxlength="12000" placeholder="第二天，我收到哥哥的信。&#10;第三天，哥哥来面包店和我重逢。"></textarea>
            <div class="we-note">先免费预览，再选起点。启用后普通正文会附带当前幕的编排要求，可能增加输入用量。原卡与保护仍生效，玩家可以主动改道。模型仍可能写偏。</div>
            <div class="we-ol-ops">
              <button id="we-ol-preview" class="menu_button we-btn-primary" type="button">本地预览 · 免费</button>
              <button id="we-ol-pause" class="menu_button" type="button" hidden>暂停大纲</button>
              <button id="we-ol-delete" class="menu_button" type="button" hidden>移除大纲</button>
            </div>
            <details><summary>旧档从哪一幕继续？可选 AI 分析</summary>
              <p class="we-note">只发送下方预览中的大纲和相关公开事实。结果只供核对，可能收费。</p>
              <div class="we-ol-ops"><select id="we-ol-channel" class="text_pole" aria-label="大纲分析通道">
                <option value="">请选择通道</option><option value="main">主 API</option><option value="side">副 API</option></select>
                <button id="we-ol-quote" type="button" class="menu_button">预览外发与费用</button>
              </div>
              <div id="we-ol-confirm" hidden>
                <pre id="we-ol-out"></pre><div id="we-ol-cost"></div>
                <button type="button" id="we-ol-send" class="menu_button" disabled>确认分析一次</button>
              </div>
            </details>
            <div id="we-ol-status" class="we-note" role="status" aria-live="polite"></div>
            <div id="we-ol-report"></div>
            <div id="we-ol-review" hidden>
              <label for="we-ol-start">从哪一幕继续</label>
              <select id="we-ol-start" class="text_pole"></select>
              <div class="we-note">指定起点只调整续接位置，不会让前文自动成真。确认后会替换本档原大纲。</div>
              <button id="we-ol-apply" type="button" class="menu_button we-btn-primary">确认并启用</button>
              <button id="we-ol-cancel" type="button" class="menu_button">取消</button>
            </div>
          </div>
        </details>
        <div id="we-expect-edit-root">
          <div class="we-expect-modes" role="group" aria-label="填写方式">
            <button type="button" class="menu_button menu_button_small" id="we-expect-mode-smart" aria-pressed="true">智能整理</button>
            <button type="button" class="menu_button menu_button_small" id="we-expect-mode-manual" aria-pressed="false">手动分类</button>
          </div>
          <div id="we-expect-smart-wrap">
            <textarea id="we-expect-raw" class="text_pole" rows="2" maxlength="2000" placeholder="可留空。例如：开家面包店，偶尔冒险，不接救世任务"></textarea>
            <div class="we-expect-row">
              <select id="we-expect-channel" class="text_pole" aria-label="整理通道">
                <option value="">请选择整理通道（未选不发送）</option>
                <option value="side">副 API</option>
                <option value="main">主 API（聊天补全）</option>
              </select>
              <button type="button" class="menu_button menu_button_small" id="we-expect-preview">预览外发与费用</button>
              <button type="button" class="menu_button menu_button_small we-btn-primary" id="we-expect-send" disabled>确认发送整理</button>
              <button type="button" class="menu_button menu_button_small" id="we-expect-cancel">取消</button>
            </div>
            <div id="we-expect-cost" class="we-note" hidden></div>
            <pre id="we-expect-out-preview" class="we-expect-out" hidden></pre>
            <div id="we-expect-draft" hidden></div>
            <div class="we-expect-row">
              <button type="button" class="menu_button menu_button_small we-btn-primary" id="we-expect-adopt" disabled>确认采用草稿</button>
            </div>
          </div>
          <div id="we-expect-manual-wrap" hidden>
            <div class="we-expect-row">
              <select id="we-expect-manual-kind" class="text_pole" aria-label="条目分类">
                <option value="goal">目标</option>
                <option value="preference">偏好</option>
                <option value="boundary">边界</option>
              </select>
              <input id="we-expect-manual-text" class="text_pole" type="text" maxlength="160" placeholder="填写一条期望（免费保存，不调用模型）">
              <button type="button" class="menu_button menu_button_small we-btn-primary" id="we-expect-manual-add">添加</button>
            </div>
          </div>
          <div id="we-expect-status" class="we-note" role="status" aria-live="polite"></div>
          <div id="we-expect-items"></div>
        </div>
      </section>
      <section id="we-reflections-box" hidden aria-label="世界余响">
        <div class="we-ref-row"><strong>世界余响</strong><button type="button" class="menu_button" id="we-reflections-close">收起</button></div>
        <p>场外回顾 · 只读当前分支。楼号表示记录位置。查看不会推进剧情或调用模型。</p>
        <div class="we-ref-tabs" role="group" aria-label="回顾范围">
          <button type="button" class="menu_button" id="we-reflections-people">故人后来</button>
          <button type="button" class="menu_button" id="we-reflections-causes">因果脉络</button>
          <button type="button" class="menu_button" id="we-reflections-world">世界变迁</button>
          <button type="button" class="menu_button" id="we-reflections-others">未曾相遇</button>
          <button type="button" class="menu_button" id="we-reflections-uncertain">传闻与推测</button>
        </div>
        <div class="we-ref-row">
          <input id="we-reflections-query" class="text_pole" type="search" maxlength="80" autocomplete="off" aria-label="查找当前分类" placeholder="人物或事件关键词">
          <button type="button" id="we-reflections-search" class="menu_button">查找</button>
          <button type="button" id="we-reflections-refresh" class="menu_button">刷新</button>
        </div>
        <div class="we-ref-row"><span id="we-reflections-status" role="status"></span>
          <button type="button" id="we-reflections-prev" class="menu_button">上一页</button>
          <button type="button" id="we-reflections-next" class="menu_button">下一页</button>
        </div>
        <div id="we-reflections-body"></div>
      </section>
      <div class="jr-pages"><div class="jr-stream"></div><aside class="jr-side"></aside></div>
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
        <div id="we-graph-hint" class="we-note" hidden></div>
        <div class="we-note">图谱随酒馆正常保存。手动操作后请等保存完成再刷新或切档，避免多端同时编辑。</div>
        <div id="we-overview-pulse" class="we-pulse-grid"><div class="we-empty">（加载中）</div></div>
      </div>

    </div>

    <div class="we-pane" data-tab="api">
      <div class="we-card">
        <h4>副 API 用量</h4>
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
        <div class="we-grid-2">
          <label class="we-field">单次输入预算（0 不限）<input id="we-input-cap" class="text_pole" type="number" min="0" step="1"></label>
          <label class="we-field">每日费用预算（元，0 不限）<input id="we-cost-cap" class="text_pole" type="number" min="0" step="0.000001"></label>
        </div>
        <div class="we-note">按本机日期计算，三种安装方式在同一浏览器和酒馆地址下共用。输入按 UTF-8 字节数加 64 预留，缺用量回执保留整笔估算。限额只管插件副请求，正文主请求及渠道额外开销请另行核对。</div>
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
          ${sw('we-prov-stream', '使用流式请求（SSE）', '中断或截断的回复不会写入')}
          <details><summary>直连价格与金额预算</summary>
            <div class="we-grid-2">
              <label class="we-field">输入最高价（元 / 百万 Token）<input id="we-in-price" type="number" min="0" step="0.001" class="text_pole"></label>
              <label class="we-field">输出最高价（元 / 百万 Token）<input id="we-out-price" type="number" min="0" step="0.001" class="text_pole"></label>
            </div>
            <label><input id="we-price-confirm" type="checkbox"> 已核实本端点和模型只按上述单价或更低价格收费，遵守输入估算及输出上限</label>
            <div class="we-note">填好后保存配置。更换渠道、模型或密钥后需重新确认。开启金额预算时，配置档、缺少价格依据或当日存在未定价请求都会暂停发送。这里只能估算本地用量。</div>
          </details>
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
        <div class="we-note">推进按设置发送，至少 3072。回填至少 2000，补漏至少 3600，连接测试 1024。不会自动加大、换模型或重发。</div>
        <div class="we-row">
          <button type="button" id="we-prov-test" class="menu_button">测试连接</button><small>测试使用编辑中的配置，后台推进使用已启用的配置。</small>
          <button type="button" id="we-prov-save" class="menu_button we-btn-primary">保存配置</button>
        </div>
        <div id="we-prov-out" class="we-box we-out-pre">（未测试）</div>
      </div>
    </div>

    <div class="we-pane" data-tab="graph">

      <div class="we-card we-atlas-browser">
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
        <div id="we-life-bar"></div>
        <div id="we-browser-list" class="we-browser-list"><div class="we-empty">当前还没有图谱数据。</div></div>
      </div>
      <div class="we-card">
        <h4>自动建图</h4>
        ${sw('we-autograph', '每轮追加建图规则', '在正文结尾附带 <ep_delta> 记录新事实，不额外发请求')}
        ${sw('we-strip-extra', '备份建图块至消息元数据', '保留聊天原文，仅在显示和发送副本中隐藏建图块')}
      </div>
      <div class="we-card">
        <details class="we-details" id="we-copy-details">
          <summary>旧档安全副本 · 核对存档进度</summary>
          <div class="we-details-body">
            <div class="we-note">换了手机或电脑后无法推进？先检查当前聊天和这个浏览器记下的进度。检查不会修改聊天，也不会调用模型。</div>
            <button type="button" id="we-copy-check" class="menu_button">核对存档进度</button>
            <div class="we-note" id="we-copy-progress" role="status" aria-live="polite" hidden></div>
            <div class="we-note">想从备份继续玩？点「选择原档」，选一份导出的聊天。下载后先核验，再用新文件名导入。副本含完整聊天，请妥善保管。</div>
            <div class="we-row" style="flex-wrap:wrap">
              <button type="button" id="we-copy-live" class="menu_button">读取已保存的聊天</button>
              <button type="button" id="we-copy-pick" class="menu_button">选择原档</button>
              <input type="file" id="we-copy-source" hidden aria-label="选择原始聊天文件">
              <input type="file" id="we-copy-result" hidden aria-label="选择需要核验的副本">
            </div>
            <div class="we-box" id="we-copy-status" role="status" aria-live="polite" style="white-space:pre-line"></div>
            <section id="we-copy-review" aria-label="逐楼核对选稿" hidden>
              <div class="we-cr-nav">
                <button type="button" id="we-copy-prev" class="menu_button">上一处</button>
                <strong id="we-copy-current" aria-live="polite"></strong>
                <button type="button" id="we-copy-next" class="menu_button">下一处</button>
              </div>
              <div id="we-copy-kind"></div>
              <div id="we-copy-evidence"></div>
              <p id="we-copy-advice"></p>
              <button type="button" id="we-copy-reveal" aria-expanded="false" aria-controls="we-copy-compare" class="menu_button" hidden>查看差异片段（可能剧透）</button>
              <div id="we-copy-compare" hidden>
                <div class="we-cr-pair">
                  <div><b>存档正文</b><div id="we-copy-a" class="we-cr-line" dir="auto"></div></div>
                  <div><b>选中的候选稿</b><div id="we-copy-b" class="we-cr-line" dir="auto"></div></div>
                </div>
                <div class="we-note">高亮从首处到末处差异，长段只显示开头。· 表示空格，↵ 表示换行，∅ 表示此处缺字。</div>
              </div>
            </section>
            <div class="we-row" style="flex-wrap:wrap">
              <button type="button" id="we-copy-save" class="menu_button we-btn-primary" disabled>下载续玩副本</button>
              <button type="button" id="we-copy-repair" class="menu_button we-btn-primary" hidden disabled>确认修复选稿编号并下载副本</button>
              <button type="button" id="we-copy-verify" class="menu_button" disabled>核验副本</button>
              <button type="button" id="we-copy-reset" class="menu_button" disabled>取消并清空</button>
            </div>
            <div class="we-note">保存时请用新文件名。重新打开后，先选择同一份原档，再核验已下载的副本。不会自动导入或切换聊天。</div>
          </div>
        </details>
      </div>
      <div class="we-card">
        <details class="we-details" id="we-backfill-details">
          <summary>补记剧情 · 按楼号补图与旧档回填</summary>
          <div class="we-details-body">
            <div class="we-banner-hint we-api-hint" style="display:none">
              <span>⚠️ 尚未配置副 API，无法执行旧存档回填（绝不会改用主线）。</span>
              <button type="button" class="menu_button menu_button_small we-btn-primary we-goto-api">去配置副 API →</button>
            </div>
            <div class="we-row">
              <label for="we-bf-mode" class="we-label">补图方式</label>
              <select id="we-bf-mode" class="text_pole" style="min-width:0;max-width:100%">
                <option value="floors" selected>按楼号补图</option>
                <option value="smart">智能推荐（记忆总结块 + 最近 60 楼）</option>
                <option value="recent">最近 N 楼（适合 200~300 楼补图）</option>
                <option value="full">全量逐楼（仅建议 300 楼以内存档）</option>
              </select>
            </div>
            <div id="we-bf-floor-wrap" class="we-field" style="display:grid;gap:8px;margin:10px 0">
              <div class="we-note">有几楼剧情没记进图谱？填入聊天里的楼号，补记发生的事和谁知道这些事。不会改写原文或推进剧情。</div>
              <label for="we-bf-floors"><strong>要补的楼号</strong> · 一次最多 50 楼</label>
              <input id="we-bf-floors" type="text" class="text_pole" autocomplete="off" spellcheck="false" aria-describedby="we-bf-floor-help" placeholder="例如 619、621、623 或 619-623" style="width:100%;min-width:0;box-sizing:border-box">
              <div id="we-bf-floor-help" class="we-note">每楼只发送当前选中的 AI 正文，不带前后楼。旧版误标为场外的导演舱分镜，请输入回复楼号，免费预览后单独核对。确认后每楼最多调用一次副 API，可能收费。</div>
            </div>
            <div id="we-bf-legacy" style="display:none">
            <div class="we-grid-2">
              <div class="we-field" id="we-bf-recent-wrap" style="display:none">
                <label for="we-bf-recent">最近扫描楼数（10~500）</label>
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
            </div>
            <div id="we-bf-warn" class="we-warn" style="display:none">⚠️ 当前聊天已超过 300 楼，全量逐楼消耗大且易塞入陈旧琐事，建议改用「智能推荐（总结 + 最近 60 楼）」。</div>
            <div class="we-row">
              <button type="button" id="we-bf-plan" class="menu_button">预估批次（0 调用）</button>
              <button type="button" id="we-bf-run" class="menu_button we-btn-primary">开始 / 继续回填</button>
              <button type="button" id="we-bf-stop" class="menu_button" style="display:none">停止</button>
              <button type="button" id="we-bf-reset" class="menu_button">重置进度</button>
            </div>
            <div id="we-bf-prog" style="display:none"></div>
            <div id="we-bf-receipt" role="status" aria-live="polite" style="white-space:pre-line"></div>
            <div id="we-bf-out" role="status" aria-live="polite" class="we-box" style="white-space:pre-line"><div class="we-empty">先预览楼号和预计请求次数。</div></div>
            <div id="we-bf-review" class="we-box" hidden>
              <label for="we-bf-conflict">核对建图冲突</label>
              <div class="we-row">
                <select class="text_pole" id="we-bf-conflict" aria-label="冲突楼层"></select>
                <button type="button" id="we-bf-inspect" class="menu_button">核对这楼 · 免费</button>
              </div>
              <pre id="we-bf-proof" aria-live="polite" class="we-note"></pre>
              <button type="button" id="we-bf-fix" disabled hidden class="menu_button we-btn-primary">确认重新提取并写入 · 最多 1 次副 API</button>
              <button type="button" id="we-bf-cancel" class="menu_button">取消</button>
            </div>
          </div>
        </details>
      </div>
      <div class="we-card">
        <h4>单楼建图</h4>
        <p class="we-note">这一栏用来撤销或恢复原来的建图记录。正文没有建图或建图依据冲突，请在上方「按楼号补图」免费预览，再选对应楼层核对。定稿后手改正文会保留原记录。要纠正这一楼，请先撤销建图。楼层编号与事实列表中的 # 一致。</p>
        <div class="we-row">
          <label for="we-graph-floor">楼层</label>
          <input class="text_pole" id="we-graph-floor" type="number" inputmode="numeric" min="1" step="1" placeholder="输入楼层编号">
          <button type="button" class="menu_button" id="we-graph-withdraw">撤销本楼建图</button>
          <button type="button" class="menu_button" id="we-graph-restore">重新建图</button>
        </div>
        <div id="we-graph-notice" role="status" aria-live="polite" class="we-note"></div>
        <div class="we-row">
          <button type="button" class="menu_button we-btn-primary" id="we-graph-accept" style="display:none">确认</button>
          <button type="button" class="menu_button" id="we-graph-cancel" style="display:none">取消</button>
        </div>
      </div>
      <div class="we-card">
        <h4>剧情纠正</h4>
        <div class="we-note">明确且唯一的纠正会自动应用。疑问只列在这里，确认前保留原记录。示例：更正：把“小周开红车”改成“小周开蓝车”。</div>
        <div id="we-fix-count" role="status"></div>
        <div id="we-fix-fields">
          <div class="we-row"><button type="button" class="menu_button" id="we-fix-prev">上一条</button><button type="button" class="menu_button" id="we-fix-more">下一条</button></div>
          <div class="we-note" id="we-fix-label"></div>
          <label>原楼编号<input class="text_pole" type="number" min="0" step="1" id="we-fix-floor"></label>
          <label>原说法<input class="text_pole" maxlength="90" id="we-fix-old"></label>
          <label>更正内容<input class="text_pole" maxlength="90" id="we-fix-next"></label>
          <div class="we-note">只停用能对应的旧说法。新内容还要有有效正文和人物知情依据。不改聊天与数据库。</div>
          <div class="we-row"><button type="button" class="menu_button" id="we-fix-save">预览纠正</button><button type="button" class="menu_button" id="we-fix-ignore">忽略或撤销</button></div>
          <div id="we-fix-preview" class="we-note" role="status"></div>
          <button type="button" class="menu_button" id="we-fix-apply" style="display:none">确认本次操作</button>
        </div>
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
        ${sw('we-tagged-only', '限制关键词检查范围', '普通预设不按关键词改写。已定位的记忆片段与独立成行的秘密原句仍会按视角检查')}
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
        <div id="we-book-review" class="we-note"></div>
        <button type="button" id="we-book-history" class="menu_button" disabled>本次沿用旧档人物经历</button>
        <div id="we-wb-dict-status" class="we-box we-out-pre">（正在索引当前角色关联世界书…）</div>
        <div class="we-row" style="margin-top:8px">
          <button type="button" id="we-wb-prune-zombies" class="menu_button we-btn-primary">清理旧存档未出场世界书僵尸角色</button>
        </div>
        <div id="we-wb-dict-out" class="we-note" style="margin-top:6px">只清理批量导入但 0 事实、0 认知边、0 暗线关联的僵尸条目，100% 保留所有活跃角色与全部剧情事实。</div>
      </div>
      <div class="we-card">
        <details class="we-details" id="we-wa-panel">
          <summary>世界资料 · 本地查阅、分析与推进框架</summary>
          <div class="we-details-body">
            <div class="we-row"><button type="button" id="we-wa-read" class="menu_button">读取本档资料（免费）</button><button type="button" id="we-wa-undo" class="menu_button">撤销本档索引</button></div>
            <div class="we-note" id="we-wa-count"></div>
            <input class="text_pole" id="we-wa-query" aria-label="搜索世界资料" placeholder="搜出处、条目、正文或已启用的分类与摘要">
            <select class="text_pole" id="we-wa-item" aria-label="匹配的资料"></select>
            <div class="we-box we-out-pre" id="we-wa-detail" style="max-height:16rem;overflow:auto;overflow-wrap:anywhere"></div>
            <div class="we-row">
              <button type="button" class="menu_button" id="we-wa-add">选中或移除这一条</button>
              <button type="button" class="menu_button" id="we-wa-clear">清空选择</button>
            </div>
            <div id="we-wa-list" class="we-note"></div>
            <label>一次深度分析
              <select class="text_pole" id="we-wa-mode">
                <option value="side">当前副 API</option><option value="main">酒馆主 API（聊天补全）</option>
              </select>
            </label>
            <div class="we-note">所选正文可能包含隐私。请核对下方将发往模型的完整文本。两种通道都计入当前槽位及每日预算。取消后已发出的请求仍可能收费。</div>
            <button type="button" class="menu_button" id="we-wa-preview">预览材料和费用（免费）</button>
            <div class="we-box we-out-pre" id="we-wa-prompt" style="max-height:16rem;overflow:auto;overflow-wrap:anywhere"></div>
            <div class="we-note" id="we-wa-cost"></div>
            <div class="we-row"><button type="button" id="we-wa-send" class="menu_button" disabled>确认发送一次</button><button type="button" id="we-wa-cancel" class="menu_button">取消分析</button></div>
            <div class="we-note" role="status" id="we-wa-status"></div>
            <div class="we-note" id="we-wa-guide"></div>
            <textarea class="text_pole" id="we-wa-edit" rows="5" aria-label="资料索引草稿" placeholder="每行一项，例如 r0|规则|只在港口开放期间通行"></textarea>
            <button type="button" class="menu_button" id="we-wa-use">保存为本档索引</button>
            <div class="we-wa-frame">
              <h4>世界推进框架</h4>
              <div class="we-note" id="we-wa-frame-state" role="status">默认只供本档搜索。读取本档资料后，可预览给推进模型的公开摘要。</div>
              <div class="we-note">换档无需重建。手动、自动和宏观推进按需参考，轻量最多 2 条、常规 4 条、深度 8 条。无额外调用，输入费用可能增加。保存新索引会停用旧框架。</div>
              <div class="we-row">
                <button type="button" class="menu_button" id="we-wa-frame-preview">预览推进框架</button>
                <button type="button" class="menu_button" id="we-wa-frame-stop" disabled>停用框架，保留索引</button>
              </div>
              <div id="we-wa-frame-review" hidden>
                <div class="we-note">请核对出处、条件和隐私。以下摘要会按需提供给当前配置的推进模型。编号和出处只在本地显示。</div>
                <div id="we-wa-frame-content" class="we-box we-out-pre" style="max-height:18rem;overflow:auto;overflow-wrap:anywhere" tabindex="0"></div>
                <div class="we-row">
                  <button type="button" id="we-wa-frame-use" class="menu_button we-btn-primary" disabled>用于后台推进</button>
                  <button type="button" id="we-wa-frame-cancel" class="menu_button">取消</button>
                </div>
              </div>
            </div>
          </div>
        </details>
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
        <section id="we-richness" aria-labelledby="we-richness-title">
          <div class="we-rich-title"><strong id="we-richness-title">世界丰富度</strong><span>仅本聊天</span></div>
          <p>选一档，控制伪世界每次给正文补充多少内容。数字是上限，按需使用。</p>
          <div id="we-echo-density" class="we-rich-options" role="group" aria-label="每轮补充上限，单位 token">
            ${Object.entries(WORLD_TIERS).map(([key,[label,cap]])=>'<button type="button" id="we-rich-'+key+'" aria-pressed="false"><strong>'+label+'</strong><span>'+worldAmount(cap)+' token</span></button>').join('')}
          </div>
          <div id="we-richness-state" role="status"><output id="we-l-budget" aria-label="本聊天预算提示"></output></div>
          <div id="we-richness-confirm" hidden>
            <p id="we-richness-question" role="status"></p>
            <div><button type="button" id="we-richness-apply" aria-describedby="we-richness-question">确认切换</button>
            <button type="button" id="we-richness-cancel">保持原设置</button></div>
          </div>
          <details><summary>人物近况怎样带入正文？</summary>
            <p>开启场景回响后，在场人物的近况会随对话一起发给 AI。谁会开口、做什么，要看当时的剧情。</p>
            <p>有合适的近况时，尽量每人带一句，再给重点人物补细节。空间不足会优先保留重点人物，其他人轮换。</p>
            <p>这不会多发一次请求。附带的文字多了，输入费用可能增加。在「运行状态」里可以查看最近一次用量。</p>
          </details>
        </section>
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
        <div class="we-note">三档都优先处理待办。没有待办时，如果剧情时间已推进，熟人也可能各自生活或主动来往。整组日常只用 1 次副 API，计入原有额度。缺少依据就跳过。</div>
        <div class="we-row">
          <label for="we-sim-recent-floors" class="we-label">读取近期正文楼层</label>
          <select id="we-sim-recent-floors" class="text_pole">
            <option value="2">2 轮最近完整正文（极省额度，含清洗保护）</option>
            <option value="4">4 轮最近完整正文（推荐：不腰斩长正文结尾）</option>
            <option value="6">6 轮最近完整正文（连续性强，适合长剧情）</option>
            <option value="8">8 轮最近完整正文（超深溯源，仅大额度推荐）</option>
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
          ${sw('we-l-protect','玩家感情保护','默认保护已有承诺，私下点名只保留机会')}
          ${sw('we-l-mutable','允许原作感情变化','必须由实际剧情推动')}
          ${sw('we-l-historyOnly','数据库仅导入纪要与纲要','配合世界书表格导入使用')}
          <label>点名放行（顿号分隔）<input class="text_pole" id="we-l-allow"></label>
          <label>私下想追求的人（顿号分隔）<input class="text_pole" id="we-l-protected"></label>
          <div class="we-note">只限制后台新增的关系，不改原卡判定、好感和知情。明确婉拒或放弃后解除对应机会。没有发展意愿时可以留空。</div>
          ${sw('we-l-allowDeath','允许后台推演重要人物死亡','仅限原卡允许且证据充分的情况。关闭不影响已发生的剧情。')}
          <label>后台保护的人或事（用顿号分隔）<input class="text_pole" id="we-l-preserve" placeholder="人物名、店名、地点名"></label>
          <div class="we-note">点名的人物也受寿终保护。店铺可以受损和停业，后台不能永久摧毁。名单不改变正文或原卡判定。</div>
          <label>当前世界或副本标识（留空自动）<input class="text_pole" id="we-l-world"></label>
          <label>副本小时 / 现实小时（0 自动）<input type="number" class="text_pole" id="we-l-ratio" min="0"></label>
          <label>剧情锁<select id="we-l-lock" class="text_pole"><option value="auto">自动</option><option value="on">锁定</option><option value="off">已离开副本</option></select></label>
          <label>信息渠道<select id="we-l-genre" class="text_pole"><option value="auto">按设定</option><option value="local">本地</option><option value="modern">现代</option><option value="fantasy">奇幻</option><option value="space">星际</option></select></label>
          <label>卡内事件<select id="we-l-parallel" class="text_pole"><option value="coop">协同</option><option value="native">原卡优先</option><option value="off">独立</option></select></label>
          <pre class="we-note" id="we-l-audit" style="white-space:pre-wrap;overflow-wrap:anywhere"></pre></details>
        <label class="we-field">本档计轮方式<select id="we-cadence-mode"><option value="standard">标准</option><option value="relaxed">宽松（兼容正文美化）</option></select></label>
        <div id="we-revision" class="we-note" hidden></div>
        <div id="we-cadence" class="we-hint" style="white-space:pre-line"></div>
        <div class="we-hint">先为完整任务预留，缺回执保留估算。手动推进不改变周期。失败后请先查看原因，再决定是否重新发起。</div>
        <div class="we-row">
          <button type="button" id="we-sim-run" class="menu_button we-btn-primary">手动推进</button>
          <button type="button" id="we-sim-stop" class="menu_button">停止本档推进</button>
          <button type="button" class="menu_button menu_button_small" data-ww="dest:we-copy-details" id="we-sim-check">核对存档进度与备份</button>
          <button type="button" id="we-sim-purge-protag" class="menu_button">清理误推主角事件</button>
          <button type="button" id="we-sim-clear" class="menu_button">清除推演事实</button>
        </div>
        <section id="we-advance-book" class="we-card we-advance-book">
          <button id="we-advance-open" type="button" aria-expanded="false" aria-controls="we-advance-leaves">翻开推进故事</button>
          <div id="we-advance-leaves" hidden></div>
        </section>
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
          <button type="button" id="we-macro-stop" class="menu_button">停止本档推进</button>
          <button type="button" id="we-macro-clear" class="menu_button">清空宏观事件及相关后台判定</button>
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
      <details class="we-card ww-home-advanced" id="we-quick-safe"><summary>安全配置与撤销</summary>
          <button type="button" id="we-apply-recommended" class="menu_button menu_button_small we-btn-primary">一键套用安全推荐配置</button><small>开启自动建图、提取图谱块、系统标签遮蔽和缺席楼层保护。关闭用户在场判定与全知动态。保留推演档位、暖场、情感设置、API 和预算，可撤销。</small>
          <button type="button" id="we-undo-safe" class="menu_button menu_button_small" disabled>撤销上次配置</button>
      </details>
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
        ${sw('we-bridge-skip-prompts', '自动协作时放行哈罗记忆块', '哈罗启用且自动协作时优先由它处理。发送前仍核对禁见原文和同一句内多条线索唯一命中的改述。其他情况照常检查。')}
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
      <details class="we-card" id="we-diagnose"><summary>兼容诊断与社区更新 · v0.12.14</summary>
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
      <div class="we-card">
        <h4>运行状态</h4><div class="we-note" id="we-runtime-summary"></div>
        <div id="we-status" class="we-kv-list"><div class="we-empty">（加载中）</div></div>
        <section id="we-world-usage" aria-label="最近一次正文补充用量"><strong>最近一次正文 · 伪世界用量</strong>
          <div id="we-world-use"></div>
        </section>
      </div>
      <div class="we-card">
        <h4>最近一次建图</h4>
        <div id="we-graph" class="we-box"><div class="we-empty">（还没有建图记录）</div></div>
      </div>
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
        <div id="we-diag-ops-box" class="we-box"></div>
        <div class="we-row">
          <button type="button" id="we-diag-export" class="menu_button we-btn-primary">导出完整诊断包</button>
          <button type="button" id="we-diag-copy" class="menu_button">复制诊断摘要</button>
          <button type="button" id="we-log-export" class="menu_button">导出日志</button>
          <button type="button" id="we-log-clear" class="menu_button we-btn-danger">清空</button>
        </div>
        <div id="we-diag-preview-box" class="we-box" hidden></div>
        <div id="we-diag-status"></div>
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
    rep.memoryStop ? '<span class="we-chip we-chip-warn">'+escHtml(memoryStopNotice[rep.memoryStop]||'请检查重复注入')+'</span>' : '',
    `<span class="we-chip">${escHtml(rep.at || '')}</span>`,
    `<span class="we-chip">类型 ${escHtml(rep.type || '?')}</span>`,
    rep.haroCoop ? '<span class="we-chip we-chip-accent">哈罗协作</span>' : '',
    rep.ruleRecovery==='restored' ? '<span class="we-chip we-chip-ok">建图规则已补回一次</span>' :
    rep.ruleCheck==='system' ? '<span class="we-chip we-chip-ok">已见建图规则（系统）</span>' :
    rep.ruleCheck==='assistant' ? '<span class="we-chip we-chip-warn">建图规则在助手消息中</span>' :
    rep.ruleCheck==='missing' ? '<span class="we-chip we-chip-warn">未找到完整建图规则</span>' :
    rep.ruleCheck==='inserted' ? '<span class="we-chip">已加入建图规则，未核对最终提示</span>' :
    rep.graphRule ? '<span class="we-chip">建图已开启，未核对最终提示</span>' : '',
  ].filter(Boolean).join('');

  if (rep.skipped) {
    return `<div class="we-report-head">${head}</div>${ruleDetail(rep)}<div class="we-warn">跳过：${escHtml(rep.skipped)}</div>`;
  }

  const meta = `<div class="we-kv-row"><span class="we-kv-k">当前视角</span><span class="we-kv-v">${escHtml(rep.speaker || '?')}（候选块 ${rep.candidateCount ?? 0}）</span></div>`;
  if (!rep.blocks || !rep.blocks.length) {
    return `<div class="we-report-head">${head}</div>${ruleDetail(rep)}${meta}<div class="we-empty">没有识别到需要处理的注入块。</div>`;
  }

  const items = rep.blocks.map(b => {
    const stageTag = b.stage ? ` · ${b.stage}` : '';
    const statusChip = b.reason==='memory:stale' ? '<span class="we-chip we-chip-warn">来源已变化，已放弃关联</span>'
      : b.uncertain ? '<span class="we-chip we-chip-warn">来源位置不唯一，未自动改写</span>' : b.changed
      ? `<span class="we-chip we-chip-warn">遮 ${b.maskedCount} 处${b.partialCoverage?'，换词复述仍可能漏检':''}</span>`
      : b.partialCoverage ? '<span class="we-chip">未改写，换词复述可能漏检</span>'
      : '<span class="we-chip we-chip-ok">无变化</span>';
    const quotes = (b.masked || []).slice(0, 4).map(m =>
      `<div class="we-masked-quote">${escHtml(m.sentence)} ${m.blockedBy.map(id => `<span class="we-chip">${escHtml(id)}</span>`).join('')}</div>`,
    ).join('');
    return `<div class="we-report-item"><div class="we-report-line"><span>#${b.index} <span class="we-chip">${escHtml(b.reason + stageTag)}</span> · ${b.originalLength} 字</span>${statusChip}</div>${quotes}</div>`;
  }).join('');

  return `<div class="we-report-head">${head}</div>${ruleDetail(rep)}${meta}${items}`;
}

// Detect a structural obstacle independently of edition ownership. A held
// plan never grants permission to read its delta or reuse an earlier edition.
function openPlanGraph(text){
  if(!/<ta_plan\b/i.test(text))return false;
  let depth=0,found=false;
  for(const m of text.matchAll(/<(\/?)(ta_plan|ep_delta)\b[^>]*>/gi)){
    if(m[2].toLowerCase()==='ta_plan'){
      if(m[1])depth=Math.max(0,depth-1);
      else if(!m[0].endsWith('/>'))depth++;
      if(!depth)found=false;
    }else if(depth&&!m[1])found=true;
  }
  return found;
}
const planGraphReason='外层计划标签未闭合，内含的建图块未采用。可按楼号免费预览并核对译文。';
const heldGraphReason='选稿与建图依据不一致，未沿用旧建图块';
// Session-only diagnostic annotations. Never add a guessed reason or a recovery
// marker to chat metadata. A duplicate is local to ONE response, not two floors.
let graphNotices=new WeakMap();
function heldDetail(page){
  if(peekOwn(page,'embeddedGraph'))return '显示标签内含建图标记，未采用';
  if(peekOwn(page,'muted'))return '本楼建图已撤销，未沿用旧建图块';
  const blocks=peekOwn(page,'blocks'),history=peekOwn(page,'history');
  if(!Array.isArray(blocks)||!blocks.length||blocks.length>128)return heldGraphReason;
  const keys=new Set();
  for(let i=0;i<blocks.length;i++){
    const key=peekOwn(blocks,i);
    if(!key||typeof key!=='string')return heldGraphReason;
    keys.add(key);
  }
  const now=peekOwn(page,'page');
  let carried=false;
  if(now&&Array.isArray(history))for(let i=0;i<Math.min(history.length,8)&&!carried;i++){
    const old=peekOwn(history,i),body=peekOwn(old,'page'),list=peekOwn(old,'blocks');
    if(!body||body===now||!Array.isArray(list))continue;
    for(let j=0;j<Math.min(list.length,128);j++)if(keys.has(peekOwn(list,j))){carried=true;break}
  }
  if(blocks.length>keys.size)return carried?'本楼建图块重复，且与同楼旧稿重合，未沿用旧建图块':'同一条回复内建图块重复，本楼未采用';
  return carried?'同楼正文发生变化，建图块与旧稿重合，未沿用旧建图块':heldGraphReason;
}
function observeGraph(store,g,held=false){
  if(!store||!Number.isSafeInteger(g?.floor)||g.floor<0)return;
  const previous=graphNotices.get(store);
  const pending=held?g.floor:previous?.pending;
  const accepted=g.ok===true&&!g.errors?.length&&
    [g.facts,g.grants,g.moves,g.actors,g.places,g.flags].some(n=>Number.isSafeInteger(n)&&n>0);
  const recovered=accepted&&Number.isSafeInteger(pending)&&g.floor>=pending;
  const report=recovered?{...g,recoveredFromFloor:pending}:g;
  graphNotices.set(store,{anchor:peekOwn(store,'lastGraph'),report,pending:recovered?undefined:pending});
}
function graphReportForDisplay() {
  const store=peekChatStore(),graph=peekOwn(store,'lastGraph');
  const live=graphNotices.get(store);
  if(live&&live.anchor===graph)return live.report;
  // Older builds used a JSON error for ignored revisions. Correct only
  // the readout when the same chat still records the reason for withholding.
  const floor=peekOwn(graph,'floor'),reason=peekOwn(graph,'reason');
  if((reason==='JSON 解析失败'||reason===heldGraphReason)&&Number.isSafeInteger(floor)&&floor>=0){
    const page=peekOwn(peekOwn(store,'storyEditions'),floor);
    if(peekOwn(page,'ignore')===true)
      return {floor,ok:false,at:peekOwn(graph,'at'),reason:heldDetail(page)};
  }
  return graph||null;
}

function renderGraphHtml(g) {
  if (!g) return '<div class="we-empty">（还没有建图记录）</div>';
  const floor=Number.isSafeInteger(g.floor)&&g.floor>=0?'楼层 #'+g.floor:'楼层未记录';
  if (!g.ok) return `<div class="we-warn">${floor} · ${escHtml(g.at || '')}<br>${escHtml(g.reason || '失败')}</div>`;
  const from=g.recoveredFromFloor;
  const recovery=Number.isSafeInteger(from)&&from>=0&&from<=g.floor
    ? `<div class="we-note">${from===g.floor?'本楼已重新建图。':'第 '+g.floor+' 楼已恢复建图。第 '+from+' 楼此前未采用的内容未自动补回。'}</div>`:'';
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
    `<div class="we-report-head">${chips}</div>`,recovery,
    `<div class="we-kv-row"><span class="we-kv-k">${escHtml(g.at || '')}</span><span class="we-kv-v">累计事实 ${g.totalFacts} 条 / 认知边 ${g.totalGrants} 条</span></div>`,
    errHtml,
  ].join('');
}

let refs = null;
function paintReport() { try { refs?.$report.html(renderReportHtml(settings().lastReport)); } catch { /* ignore */ } }
function paintGraphReport() {
  try { refs?.$graph.html(renderGraphHtml(graphReportForDisplay()));refs?.graphTools?.refresh();refs?.corrections?.refresh(); } catch { /* ignore */ }
}

// This panel is local. Revalidate both source rows and the chat on every action.
function bindCorrections(root){
  const el=id=>root.find('#we-fix-'+id);
  let items=[],index=0,owner,valid,floor,prepared;
  function clear(){
    items=[];index=0;prepared=null;valid=null;owner=null;
    for(const k of ['old','next','floor'])el(k).val('');
    el('preview').text('');el('label').text('');el('apply').hide();
  }
  function refresh(){
    const store=ctxInfo()?.chatMetadata?.[CHAT_KEY];
    if(owner!==store)clear();
    owner=store;items=correctionRows(store).reverse();
    const pending=items.filter(x=>x.mode==='pending');
    el('count').text('待确认 '+pending.length+' · 已应用 '+items.filter(x=>x.mode==='confirmed'||x.mode==='auto').length);
    el('fields').toggle(!!items.length);
    if(!items.length){clear();return}
    if(index>=items.length)index=0;
    const item=items[index];
    valid=bindAdvance();floor=item.at;prepared=null;
    el('label').text((index+1)+' / '+items.length+' · 第 '+floor+' 楼 · '+
      ({pending:'待确认',auto:'已自动应用',confirmed:'已确认',ignored:'已停用'})[item.mode]+' · '+item.input);
    el('floor').val(item.from??'');el('old').val(item.old||'');el('next').val(item.value||'');
    el('preview').text('');el('apply').hide();
  }
  function move(step){if(items.length){index=(index+step+items.length)%items.length;refresh()}}
  el('prev').on('click',()=>move(-1));el('more').on('click',()=>move(1));
  const notice=t=>el('preview').text(t);
  const selection=()=>{
    const ctx=ctxInfo(),item=items[index];
    return item&&ctx?.chatMetadata?.[CHAT_KEY]===owner&&currentBoot()&&!previewFixture&&valid?.()&&
      !commands.pages.waiting(owner,ctx.chat)&&!commands.pages.local(owner).fault&&
      correctionRows(owner).some(x=>x.at===floor&&x.token===item.token);
  };
  const fields=()=>[String(el('floor').val()??'').trim(),String(el('old').val()??'').trim(),String(el('next').val()??'').trim()];
  function prepare(action){
    prepared=null;el('apply').hide();
    if(!selection())return notice('聊天或选稿已变化，请重新查看。');
    const input=fields(),[n,old,value]=input;
    const next=commands.memory.decide(items[index],ctxInfo().chat,action,n?Number(n):NaN,old,value);
    if(!next)return notice('请填写原楼编号、能在该楼找到的原说法和更正内容。');
    if(action==='manual'){
      const copy={...owner,memoryDecisions:{...owner.memoryDecisions,[floor]:next}};
      if(!correctionRows(copy).some(x=>x.at===floor&&x.mode==='confirmed'))
        return notice('原楼不是当前有效正文，或找不到原说法。');
    }
    prepared={next,input};el('apply').show();
    notice(action==='manual'?'第 '+n+' 楼「'+old+'」改为「'+value+'」。只影响本分支后续读取。':'停用这条纠正，恢复使用有效原记录。');
  }
  el('save').on('click',()=>prepare('manual'));
  el('ignore').on('click',()=>prepare('ignore'));
  el('apply').on('click',()=>{
    if(!prepared||!selection()||fields().some((v,i)=>v!==prepared.input[i]))return notice('内容已变化，请重新预览。');
    if(!publishChanges([[owner,'memoryDecisions',{...owner.memoryDecisions,[floor]:prepared.next}]]))return notice('本档不可写，未修改。');
    simulationEpoch++;revisions.set(owner,(revisions.get(owner)||0)+1);
    display(()=>{refs?.reflections?.clear();refs?.advanceBook?.clear()});
    refresh();notice('已应用，随酒馆下次正常保存。未调用模型。');
  });
  return {refresh,clear};
}
async function buildPanel() {
  const [c, graphUi, avatarUi, backfillUi, graphTools, recap, recapUi, storyPages, lifeEvidence] = await Promise.all([
    loadCore(),
    import(coreUrl('./src/ui/graph_canvas.mjs')),
    import(coreUrl('./src/ui/avatars.mjs')),
    loadBackfillPanel(),
    import(coreUrl('./src/ui/graph-tools.mjs')),
    import(coreUrl('./src/core/application/reflections.mjs')),
    import(coreUrl('./src/ui/reflections.mjs')),
    import(coreUrl('./src/ui/star-reader.mjs')),
    import(coreUrl('./src/core/knowledge.mjs')),
  ]);
  const $ = jQuery;
  const $root = $(TEMPLATE);
  const s = settings();

  let preview;
  const fields=['romance','protect','mutable','historyOnly','allow','protected','allowDeath','preserve','world','ratio','lock','genre','parallel','warm'];
  const flag=k=>['romance','protect','mutable','historyOnly','allowDeath','warm'].includes(k);
  const field=k=>$root.find(k==='warm'?'#we-sim-allow-warmup':'#we-l-'+k);
  // Keep confirmation bound to the same chat visit and original legacy setting.
  let changingTier=null;
  const renderTier=(note='')=>{
    const p=peekChatStore()?.livingPrefs;
    const tier=worldTierName(p,s.echoDensity);
    const legacy=Number(p?.budget)>0;
    const available=!!ctxInfo()?.chatId&&!!hostMetadata()&&!previewFixture;
    if(changingTier&&!changingTier.live())changingTier=null;
    for(const key of Object.keys(WORLD_TIERS)){
      $root.find('#we-rich-'+key).attr('aria-pressed',String(tier===key))
        .toggleClass('we-rich-next',changingTier?.key===key).prop('disabled',!available||tier===key);
    }
    const old=legacy?'旧设置仍生效，部分提示还受 '+worldAmount(Number(p.budget))+' 字符限制。':'';
    $root.find('#we-l-budget').text(!available?'打开聊天后即可设置。':note+old);
    $root.find('#we-richness-confirm').prop('hidden',!changingTier);
    const target=changingTier&&WORLD_TIERS[changingTier.key];
    $root.find('#we-richness-question').text(target?
      '换到'+target[0]+'档后，'+(legacy?'本聊天原有的 '+worldAmount(Number(p.budget))+' 字符限制会解除。':'')+
      '伪世界每轮最多补充 '+worldAmount(target[1])+' token，输入费用可能增加。':'');
  };
  for(const key of Object.keys(WORLD_TIERS))$root.find('#we-rich-'+key).on('click',()=>{
    const ctx=ctxInfo(),store=peekChatStore(),p=store?.livingPrefs,epoch=simulationEpoch;
    const tier=worldTierName(p,s.echoDensity),legacy=p?.budget;
    if(!ctx?.chatId||!hostMetadata()||previewFixture||tier===key)return;
    const visit=commands.captureVisit(ctx);
    changingTier={key,live:()=>currentBoot()&&!previewFixture&&simulationEpoch===epoch&&visit(ctxInfo())&&
      peekChatStore()===store&&store?.livingPrefs===p&&p?.budget===legacy&&worldTierName(p,s.echoDensity)===tier};
    renderTier();
  });
  $root.find('#we-richness-cancel').on('click',()=>{ changingTier=null;renderTier(); });
  $root.find('#we-richness-apply').on('click',()=>{
    const proposal=changingTier;
    changingTier=null;
    if(!proposal?.live())return renderTier('聊天或设置有变化，请重新选择。');
    const store=chatStore();
    if(!store)return renderTier('当前聊天暂时无法保存，请稍后再试。');
    const prefs={...c.preferences({...store}),richness:proposal.key,budget:0};
    if(!publishChanges([[store,'livingPrefs',prefs]]))return renderTier('未能切换，已保留原设置。');
    simulationEpoch++;
    saveChatState(store.state,store.lastGraph,null,{store});
    renderTier('已切换到'+WORLD_TIERS[proposal.key][0]+'档。');
  });
  const renderPolicy=()=>{
    renderTier();
    const store=peekChatStore()||{};
    const p=c.preferences({ ...store }),l=store.state?.living;
    for(const k of fields)if(flag(k))field(k).prop('checked',k==='allowDeath'?p[k]!==false:!!p[k]);else field(k).val(p[k]??'');
    const env=l?.boundary?.env;
    const current=skippedSelection.get(store);
    const skip=current?.entry&&current.entry===s.simLastSkip?current.entry:
      (!store.lastSimReport&&store.lastCycle?.skip?{floor:store.lastCycle.floor,reason:store.lastCycle.skip}:null);
    const a=skip?{}:l?.audit||{};
    const readout=skip?[
      '上次检查 #'+skip.floor+' · '+skip.reason,
      ...(skip===current?.entry?current.lines:[]),
      ...(skip===current?.entry&&current.lines.length?['在「按轮诊断」展开「本次操作的判定依据」查看人物与原因。']:[]),
    ]:[];
    const injected=feedbackUsage.get(ctxInfo()?.chatMetadata)??a.injected??0;
    const bb=c.detectBaiBaiEnvironment({globalObj:globalThis});
    let qq='未安装';try{qq=globalThis.qqj_v3_public_bridge_v1?.getStatus()?.status||qq}catch{qq='未就绪'}
    const parallel=ctxInfo()?.chat?.some(c.parallelFloor);
    $root.find('#we-compat').text([SCRIPT_MODE?'酒馆助手脚本':'原生扩展','运行 '+PLUGIN_VERSION+' · '+(globalThis.__WE_CONFLICT__||'单实例'),
      '哈罗 '+(currentBridgeContext(c).policy.coopActive?'协作':'未协作')+' ｜ 柏宝书 '+(bb.active?'已连接':'无活动快照')+' ｜ 千千结 '+qq,
      '数据库记录 '+(store.state?.tableRecords?.length||0)+' ｜ 副 API '+(s.activeSlot+1)+' · 今日 '+(s.simDailyDate===todayKey()?s.simDailyCount:0)+' / '+s.simDailyLimit,
      parallel?'检测到平行事件，卡内 API 消耗独立计费':'未见平行事件',
      env?'世界 '+env.world+' ｜ '+(env.locked?'副本锁定':'未锁定')+' ｜ '+(env.hard?'复杂战斗':'通用规则'):'规则待确认'
    ].join('\n'));
    $root.find('#we-l-audit').text([...(skip?readout:[
      a.floor!=null?'已保存的选角 #'+a.floor+' · '+(a.selected||0)+' 人 ｜ 请求 '+(a.actual||0):'暂无选角记录',
    ]),
      ...(Number.isInteger(a.seedCount)?['本轮可追踪线索 '+a.seedCount+' 条（不代表已发生后续）']:[]),
      ...(a.decisions||[]),'待传播 '+((l?.signals?.filter(x=>!x.delivered&&!Number.isSafeInteger(x.suggestedAt)).length||0)+(l?.mail?.length||0))+' ｜ 待核实 '+(l?.review?.length||0),
      ...(l?.review||[]).slice(-3).map(x=>'#'+x.floor+' '+x.reason+' '+x.detail),
      ...commands.clock.describe(store.state),...commands.travel.display(store),...(recoveryNote(store.state)?[recoveryNote(store.state)]:[]),
      '场景回响与世界动态 '+injected+' 字符（全部提示用量见运行状态）',a.preview||''].join('\n'));
    try { expectEntry?.refreshPanel?.(); } catch { /* ignore */ }
  };
  for(const k of fields)field(k).on('change',e=>{
    const store=chatStore();if(!store)return;
    const p=c.preferences(store);
    p[k]=flag(k)?e.target.checked:k==='ratio'?Math.min(60000,Math.max(0,Number(e.target.value)||0)):String(e.target.value||'').trim().slice(0,300);
    if(k==='protected'){
      const at=Math.max(0,(ctxInfo()?.chat?.length||0)-1);
      p.namedSince=Object.fromEntries(String(p[k]).split(/[、,，\n]/).map(n=>n.trim()).filter(Boolean)
        .map(n=>[n,Number.isSafeInteger(p.namedSince?.[n])?p.namedSince[n]:at]));
    }
    simulationEpoch++;saveChatState(store.state,store.lastGraph);renderPolicy();
  });
  function resetKnots() {
    preview=null;
    $root.find('#we-qqj-out').text('');
    $root.find('#we-qqj-import').prop('disabled',true);
  }
  // During CHAT_CHANGED the bridge can still be ready for the previous chat.
  // Bind both reads (preview and commit) to the live host and to one identity.
  function readKnots(text) {
    let status,people,prompt;
    const host=ctxInfo()?.chatId;
    const local=peekOwn(peekOwn(hostMetadata(),'qianqianjie'),'chatId');
    const matches=id=>(id?.hostChatId==null||(host!=null&&String(id.hostChatId)===String(host)))&&
      (id?.qqjChatId==null||local==null||id.qqjChatId===local);
    try {
      const bridge=globalThis.qqj_v3_public_bridge_v1;
      status=bridge?.getStatus?.();
      if(status?.status!=='ready'||!matches(status.identity))return c.knotsPreview(null,text);
      people=bridge.getPeopleSnapshot?.();
      prompt=bridge.getPromptSnapshot?.();
    } catch { return c.knotsPreview(null,text); }
    for(const part of [people,prompt]){
      if(part?.status!=='ready')continue;
      if(!matches(part.identity)||['hostChatId','qqjChatId'].some(key=>
        status.identity?.[key]!=null&&part.identity?.[key]!==status.identity[key]))return c.knotsPreview(null,text);
    }
    return c.knotsPreview({getStatus:()=>status,getPeopleSnapshot:()=>people,getPromptSnapshot:()=>prompt},text);
  }
  $root.find('#we-qqj-preview').on('click',()=>{
    resetKnots();
    const text=$root.find('#we-qqj-text').val()||'';
    try{
      const info=readKnots(text);
      if(!info.people.length&&!info.places.length){
        $root.find('#we-qqj-out').text('当前聊天暂无可导入的资料。可稍后重新预览，或手动填写地点。');return;
      }
      preview={store:chatStore(),valid:bindAdvance(),info:cloneGraph(info),text};
      $root.find('#we-qqj-out').text('人物 '+info.people.map(x=>x.name).join('、')+' ｜ 地点 '+info.places.map(x=>x.name+'('+x.source+')').join('、'));
      $root.find('#we-qqj-import').prop('disabled',!(info.people.length+info.places.length));
    }catch{$root.find('#we-qqj-out').text('接口未就绪，请稍后再试。')}
  });
  async function importSource(output,command,describe) {
    const store=chatStore();
    if(!store){output.text('请先打开聊天。');return;}
    const result=await commands.importData(command);
    if(ctxInfo()?.chatMetadata?.[CHAT_KEY]!==store)return;
    if(result.status!=='accepted'){
      display(()=>output.text(result.reason||'记录已变化或不能写入，原档未改动。'));
      return;
    }
    display(()=>output.text(describe(result.info)+' 已应用，等待酒馆保存。'));
    for(const paint of [()=>fillSpeakers(loadChatState()),paintBrowser,paintGraphReport,paintStatus,
       paintArcs,paintBridge,()=>refs?.backfill?.estimate(),refreshFillEstimate])display(paint);
  }
  $root.find('#we-qqj-import').on('click',async()=>{
    const snapshot=preview,output=$root.find('#we-qqj-out');
    const text=()=>$root.find('#we-qqj-text').val()||'';
    if(!snapshot?.valid()||snapshot.text!==text()){output.text('记录已变，请重新预览。');return;}
    preview=null;
    $root.find('#we-qqj-import').prop('disabled',true);
    const read=()=>readKnots(snapshot.text);
    await importSource(output,{kind:'knots',read,options:{expected:JSON.stringify(snapshot.info)},
      watch:()=>[snapshot.valid(),text(),read()]},r=>'导入完成，新增 '+r.added+' 项。');
  });
  $root.find('#we-rescan').on('click',()=>{renderPolicy();paintBridge()});
  $root.find('#we-detach').on('click',()=>{
    resetKnots();invalidateBooks();renderPolicy();paintBridge();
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

  // Journal titles may include a public place. Only use an unambiguous
  // actor from the current view, under the same rules as the star-map jump.
  function journalActor(state,title) {
    const matches=(state?.actors||[]).filter(a=>a.name &&
      (a.name===title || title.startsWith(a.name+' · ')));
    return matches.length===1 && matches[0].id ? matches[0] : null;
  }
  let warming=false;
  function warmPortraits(){
    if(warming)return;
    warming=true;
    // The shared read may already be pending for the other surface. Re-read
    // the live view on completion, never paint a saved actor or old chat.
    avatarUi.preloadIndexedDbAvatars().then(count=>{
      if(!count || !currentBoot() || !uiPanel)return;
      uiPanel.refreshJournal?.();
      if(browserSub==='canvas')paintBrowser();
    }).catch(()=>{ /* portraits are optional */ });
  }
  function journalPortraits(data,state){
    const urls=new Map();
    try{
      const people=[...data.people,...data.others];
      if(!people.length)return urls;
      const resolver=getAvatarResolver(state);
      warmPortraits();
      for(const {title} of people){
        if(urls.has(title)){urls.set(title,null);continue}
        const actor=journalActor(state,title);
        const url=actor && resolver.getAvatar(actor);
        urls.set(title,typeof url==='string' && avatarUi.isSafeAvatarUrl(url)?url.trim():null);
      }
    }catch{ /* keep the public text and name marks if a source fails */ }
    return urls;
  }

  // Failed images in the list and avatar editor use the same label as the chart.
  $root[0]?.addEventListener?.('error', e => {
    const img = e.target;
    if (!img?.matches?.('img.we-av-thumb')) return;
    const mark = img.ownerDocument.createElement('span');
    mark.className = 'we-av-thumb we-av-fallback';
    mark.textContent = graphUi.nameMark(img.alt);
    img.replaceWith(mark);
  }, true);
  const renderThumbHtml = (name, url) => (
    url
      ? `<img class="we-av-thumb" src="${escHtml(url)}" alt="${escHtml(name)}">`
      : `<span class="we-av-thumb we-av-fallback">${escHtml(graphUi.nameMark(name))}</span>`
  );

  const openAvatarEditor = aid => {
    const st = activeState();
    const actor = st?.actors?.find(a => a.id === aid);
    if (!actor) return;
    editingAvatarActorId = actor.id;
    const vis = getAvatarResolver(st).resolve(actor);
    $root.find('#we-av-name').text(`${actor.name} · 头像设置`);
    $root.find('#we-av-source').text(`当前来源：${AV_SRC_LABELS[vis.source] || '未设置头像（显示姓名星徽）'}`);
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

    const store = chatStore();
    if (st && store?.state === st && saveChatState(st, chatLastGraph())) {
      appearance.set(store, (appearance.get(store) || 0) + 1);
    }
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
    uiPanel?.reveal?.($root.find('#we-preview-out')[0]);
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

  const $lifeBar=$root.find('#we-life-bar');
  let dossierMode=null,dossierVisit=null,dossierActions=[];
  function resetDossiers(){
    if(dossierMode)$root.find('#we-browser-search').val('');
    dossierMode=null;dossierVisit=null;dossierActions=[];
    $lifeBar.empty();
    editingAvatarActorId=editingIdentityActorId=pendingDeleteActorId=null;
    for(const id of ['we-avatar-editor','we-identity-box','we-del-actor-box'])$root.find('#'+id).hide();
    $root.find('#we-id-dyn-profile').val('');
    for(const id of ['we-id-chips','we-id-merge-src'])$root.find('#'+id).empty();
    if(browserSub!=='canvas')$browserList.empty();
  }
  const sameRoster=(v,st)=>v&&v.state===st&&v.visit===expectVisit&&v.chat===ctxInfo()?.chatId&&v.sub===browserSub;
  const rosterBook=st=>{try{return readPublicRecord({state:st})}catch{return {blocked:true}}};
  $lifeBar.on('click','[data-life]',e=>{
    const st=activeState();
    const full=e.currentTarget.dataset.life==='all'&&sameRoster(dossierVisit,st);
    resetDossiers();
    $root.find('#we-browser-search').val('');
    if(full)dossierMode={state:st,visit:expectVisit,chat:ctxInfo()?.chatId,sub:browserSub};
    paintBrowser();
  });
  $browserList.on('click','[data-life]',e=>{
    const action=dossierActions[Number(e.currentTarget.dataset.life)];
    const state=activeState();
    if(!action||!sameRoster(dossierVisit,state)||!currentBoot())return;
    const book=rosterBook(state);
    if(book.partition!==action.partition||action.proof&&!storyPages.revealDossier(book,action)){
      paintBrowser();
      $lifeBar[0]?.insertAdjacentHTML?.('beforeend','<small role="status">记录已更新，请重新选择篇章。</small>');
      return;
    }
    paintBrowser(undefined,action);
    $browserList[0]?.querySelector?.('.jr-actor[open] .life-nav')?.scrollIntoView?.({block:'nearest'});
  });
  const paintBrowser = (focusActorId,selection=null) => {
    const st = activeState();
    if(dossierVisit&&!sameRoster(dossierVisit,st))resetDossiers();
    const q = String($root.find('#we-browser-search').val() || '').trim().toLowerCase();
    $browserList.toggleClass('we-browser-list-canvas', browserSub === 'canvas');
    $browserList[0]?.closest?.('.we-atlas-browser')?.classList?.toggle('we-sky-open',browserSub === 'canvas');
    const avResolver = st ? getAvatarResolver(st) : null;
    $lifeBar.empty();
    if(browserSub!=='canvas'&&st)paintIgnoredActors();
    dossierActions=[];
    if(browserSub!=='canvas'&&st){
      if(uiPanel?.activeTab!=='graph'||!uiPanel?.isOpen?.()){
        $browserList.empty();
        return;
      }
      dossierVisit={state:st,visit:expectVisit,chat:ctxInfo()?.chatId,sub:browserSub};
      const full=!!sameRoster(dossierMode,st);
      $lifeBar.html(storyPages.dossierBar(full));
      if(!full){
        const book=rosterBook(st);
        const byId=new Map((st.actors||[]).map(a=>[a.id,a]));
        const ctx=ctxInfo(),floor=(ctx?.chat?.length||0)-1;
        let evidence;
        const view=storyPages.dossierView(st,book,{user:currentUserName(),journalId:selection?.journalId,
          live:a=>{
            evidence??={floor,world:c.environment([],ctx.chat,peekChatStore()?.livingPrefs||{}).world,knowledge:c.knowledgeView(st,floor)};
            if(a.world&&a.world!==evidence.world)return {};
            return {goal:lifeEvidence.effectiveActorGoal(a,st,evidence),
              profile:lifeEvidence.effectiveDynamicProfile(a,st,evidence)};
          }
        });
        const result=storyPages.renderDossiers(view,book,{
          sub:browserSub,q,selection,
          thumb:id=>{
            const a=byId.get(id);
            return renderThumbHtml(a.name,avResolver?.resolve?.(a)?.url);
          }
        });
        dossierActions=result.actions;
        $browserList.html(result.html);
        return;
      }
    }

    if (browserSub === 'canvas') {
      warmPortraits();
      graphUi.renderGraphCanvas($browserList[0], st, {
        ...(typeof focusActorId==='string'?{focusActorId,mode:'relations',selectedId:null,fromJournal:true}:{}),
        owner: peekChatStore() || st || hostMetadata(),
        query: q,
        personaName: previewFixture ? '' : currentUserName(),
        avatarResolver: avResolver,
        readBook:limit=>readPublicRecord({state:st,limit}),
        readMemoryTimes:(id,limit,views,line)=>readMemoryTimes(st,id,limit,views,line),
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
        const dynHtml = a.dynamicProfile ? '<span class="life-profile">性格与近况 · '+escHtml(a.dynamicProfile)+'</span>' : '';
        const subMeta = [goalHtml, dynHtml, idChip, aliasHtml].filter(Boolean).join('');
        const vis = avResolver?.resolve?.(a) || { url: null };
        return `<details class="we-item jr-actor">
          <summary class="jr-actor-line">
            <span class="we-item-who">${renderThumbHtml(a.name, vis.url)}<span class="we-item-title">${escHtml(a.name)}</span></span>
            <span class="jr-loc">${escHtml(pName || '位置未知')}</span>
            <small>已知 ${knownCount} 条</small>
          </summary><div class="we-item-top">
            <div class="we-item-meta">
              <span class="we-chip">${src}</span>
              <button type="button" class="menu_button menu_button_small we-avatar-btn" data-actor-id="${escHtml(a.id)}">换头像</button>
              <button type="button" class="menu_button menu_button_small we-id-btn" data-actor-id="${escHtml(a.id)}">马甲/合并</button>
              <button type="button" class="we-jump-btn" data-actor-id="${escHtml(a.id)}">查视角 →</button>
              <button type="button" class="menu_button menu_button_small we-btn-danger we-del-actor-btn" data-actor-id="${escHtml(a.id)}">删除</button>
            </div>
          </div>
          ${subMeta ? `<div class="we-item-meta">${subMeta}</div>` : ''}
        </details>`;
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

  function readPublicRecord(request){
      const ctx=ctxInfo(),store=ctx?.chatMetadata?.[CHAT_KEY];
      if(!currentBoot()||previewFixture||ctx?.groupId!=null)return {blocked:true};
      if(!store?.state)return {empty:true};
      const cfg=timeContext(store,s).cfg;
      let reader;
      if(request?.state){
        if(request.state!==peekChatState()||store!==peekChatStore()||!graphSource(store)||nativeDisabled()||
           !Array.isArray(ctx.chat)||!ctx.chatId)return {blocked:true};
        const through=request.limit??ctx.chat.length-1;
        if(!Number.isSafeInteger(through)||through<0||through>=ctx.chat.length)return {blocked:true};
        const branch=frameOwner(ctx);
        reader={through,identity:[guideScope(ctx),branch,ctx.characters?.[ctx.characterId]?.avatar,
          ctx.chat[0]?.send_date],progress:key=>readerProgress(store,key,!!branch||!!ctx.chat[0]?.send_date)};
      }
      return recap.readReflections({store,reader,chat:store.storyTrips?.length?selectedHistory(ctx.chat):ctx.chat,user:currentUserName(),core:c,
        pages:commands.pages,compat:commands.compat,story:t=>c.extractStoryDigest(t,cfg)});
  }
  refs = {
    $report, $graph,
    journal:()=>{
      const data=readPublicRecord();
      if(data.blocked||data.empty)return data;
      const state=peekChatStore()?.state;
      const {day,phase}=state?.clock||{};
      return {...data,clock:{day,phase},portraits:journalPortraits(data,state)};
    },
    followJournal:(person,destination)=>{
      // Revalidate against this visit before leaving the public view. No
      // fuzzy matches, alias guessing, or writes to the speaking character.
      const view=readPublicRecord();
      if(!person||view.blocked||view.empty)return false;
      const head=person.history[0];
      const matches=[...view.people,...view.others].filter(r=>r.title===person.title&&
        r.text===head.text&&r.floor===head.floor);
      if(matches.length!==1)return false;
      const a=journalActor(activeState(),person.title);
      if(!a)return false;
      resetDossiers();
      $root.find('#we-browser-search').val(destination==='sky'?'':a.name);
      browserSub=destination==='sky'?'canvas':'actors';
      $root.find('#we-browser-tabs .we-subtab').each((_,el)=>jQuery(el).toggleClass('we-active',el.dataset.sub===browserSub));
      uiPanel?.setTab?.('graph');
      paintBrowser(destination==='sky'?a.id:undefined,destination==='sky'?null:{id:a.id,journalId:a.id});
      return true;
    },
    reflections:recapUi.bindReflections($root,readPublicRecord,escHtml),
    advanceBook:storyPages.bindAdvanceBook($root,()=>{
      const state=peekChatState();
      return state?readPublicRecord({state}):{empty:true};
    }),
    corrections:bindCorrections($root),
    graphTools:graphTools.bindGraphTools($root,{latest:latestGraphFloor,prepare:prepareGraphChange}),
    // 惰性包装：paintStatus / paintSim / paintArcs / paintProvider / paintBridge 是下面的 const
    syncOocUi,
    paintStatus: () => paintStatus(),
    paintProvider: () => paintProvider(),
    paintBridge: () => paintBridge(),
    paintSim: () => paintSim(),
    paintArcs: () => paintArcs(),
    paintMacro: () => paintMacro(),
    resetDossiers,
    resetKnotsForChat(){resetKnots();$root.find('#we-qqj-text').val('')},
    paintBrowser: () => paintBrowser(),
    refreshBooks: () => { fillBooks(); try { refreshFillEstimate(); } catch { /* ignore */ } try { paintWbDict(false); } catch { /* ignore */ } },
    refresh: () => { fillSpeakers(activeState()); paintGraphReport(); paintProvider(); paintBridge(); paintStatus(); paintSim(); paintArcs(); paintMacro(); paintBrowser(); try { syncDeepOptsUi(); } catch { /* ignore */ } },
  };

  try{refs.copyTools=await mountCopyTools($root,c)}
  catch{$root.find('#we-copy-status').text('副本工具未能加载。请检查安装是否完整。')}
  try{
    const ctrl=await ensureExpectEntry();
    if(ctrl&&expectUi){
      expectUi.mountPanel($root[0],{onToggle:v=>ctrl.togglePanel(v),onOpenPolicy:()=>ctrl.openPolicy()});
      ctrl.refreshPanel();
    }
    const suite=await ensureExpectSuite();
    if(suite){
      suite.editUi.mount($root[0],{
        onMode:m=>suite.edit.setMode(m),
        onChannel:ch=>suite.edit.setChannel(ch),
        onRawInput:t=>suite.edit.setRawInput(t),
        onPreview:()=>suite.edit.previewSort(),
        onSend:()=>suite.edit.sendSort(),
        onCancel:()=>suite.edit.cancel(),
        onReviewDraft:(items,expected)=>suite.edit.reviewDraft(items,expected),
        onAdopt:(items,expected)=>suite.edit.adoptDraft(items,{expected}),
        onManualDraft:(k,t)=>suite.edit.setManualDraft(k,t),
        onAdd:(k,t,tok)=>suite.edit.manualAdd(k,t,tok),
        onUpdate:(id,k,t,tok)=>suite.edit.manualUpdate(id,k,t,tok),
        onRemove:(id,tok)=>suite.edit.manualRemove(id,tok),
      });
      suite.edit.refresh();
      suite.outline.mount($root[0]);
    }
    void ensureDiagExport($root[0]);
  }catch{/* ignore */}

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
    resetDossiers();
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
    const r = c.mergeActors?.(st, srcId, editingIdentityActorId, { isPublic: !isSecret, knownBy, setActive: isSecret, confirmed:true });
    if (r && !r.ok) { globalThis.toastr?.warning?.(r.error); return; }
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
    const store=peekChatStore();
    const snapshots=store?.state===st&&store.storyTrips;
    if(snapshots?.length&&!writableField(store,'storyTrips'))return;
    const scrub=snapshots?.length?cloneGraph(snapshots):null;
    if(scrub)for(const trip of scrub){
      if(trip.before.actors.some(a=>a.id===removedId))c.removeActor(trip.before,removedId,{blockFuture});
      trip.memory=[];trip.leads=[];
    }
    const res = c.removeActor(st, removedId, { blockFuture });
    if(res.ok&&scrub)store.storyTrips=scrub;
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
  refs.backfill = backfillUi.attachBackfill({
    root:$root, app:backfillApp, progress:renderQuotaBarHtml,
    refresh:() => {
      fillSpeakers(loadChatState());
      paintStatus(); paintProvider(); refs.paintArcs(); paintBrowser();
    },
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
    resetDossiers();
    browserSub = sub;
    $root.find('#we-browser-tabs .we-subtab').each((_, el) => {
      jQuery(el).toggleClass('we-active', el.dataset.sub === sub);
    });
    uiPanel?.setTab?.('graph');
    paintBrowser();
  });

  $root.find('#we-autograph').on('change', e => { s.autoGraph = e.target.checked; persistSettings(); updateChrome(); checkExpectEntry(); });
  $root.find('#we-strip-extra').on('change', e => { s.stripDeltaToExtra = e.target.checked; persistSettings(); });
  $root.find('#we-enabled').on('change', e => { s.interceptorEnabled = e.target.checked; persistSettings(); updateChrome(); checkExpectEntry(); });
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
      refs?.reflections?.clear();refs?.advanceBook?.clear();
      previewFixture=sample;
      expectEntry?.invalidate('preview');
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
    graphNotices.delete(peekChatStore());
    simulationEpoch++;
    const cleared=chatStore();
    refs?.graphTools?.clear();refs?.corrections?.clear();
    if(cleared){delete cleared.calendarMarks;delete cleared.storyTrips;cleared.summary='';delete cleared.memoryDecisions;delete cleared.storyEditions;delete cleared.revisionImpact;delete cleared.lastCycle;delete cleared.lastSimReport;delete cleared.simLastTurn;delete cleared.simLastScene;}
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
    const owner=chatStore();
    if(previewFixture||!currentBoot()||!Array.isArray(ctx2?.chat)||!chatLen||!owner||commands.pages.waiting(owner,ctx2.chat)){
      $statsOut.text('当前没有已确认的聊天，未执行清理。');return;
    }
    let removed;
    try{
      simulationEpoch++;
      removed=withdrawRevision(owner,chatLen,true).stats;
      commands.pages.trim(owner,chatLen);initCadence();
    }catch{$statsOut.text('无法安全清理，请核对当前记录。');return}
    fillSpeakers(st); paintGraphReport(); paintStatus(); paintBrowser();paintSim();paintMacro();
    $statsOut.text(`已按当前楼层（< ${chatLen}）清理：事实 -${removed.factsRemoved}｜认知边 -${removed.grantsRemoved}｜幽灵角色 -${removed.actorsRemoved}｜幽灵地点 -${removed.placesRemoved}｜关系 -${removed.flagsRemoved}`);
  });

  // ── 日志 ──
  const log = c.logger || null;
  const paintLog = () => {
    const raw = scopedLegacyLogs(s.logs).filter(e => logFilter === 'all' || e.level === logFilter);
    const list = raw.slice(-60).reverse();
    const $logEl = $root.find('#we-log');
    if (!list.length) {
      $logEl.html('<div class="we-empty">（暂无对应级别日志）</div>');
      return;
    }
    $logEl.html(list.map(e => {
      const cls = e.level === 'error' ? 'we-chip-secret' : (e.level === 'warn' ? 'we-chip-warn' : 'we-chip-ok');
      const timeShort = String(e.t || '').slice(11) || String(e.t || '');
      return `<div class="we-log-row"><span class="we-log-time">${escHtml(timeShort)}</span><span class="we-chip ${cls}">${escHtml(String(e.level || '').toUpperCase())}</span><span class="we-log-tag">${escHtml(c.redact(e.tag))}</span><span class="we-log-msg">${escHtml(c.redact(e.message))}</span></div>`;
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
    uiPanel?.refreshJournal?.();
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
    const latest=peekChatStore()?.lastGraph;
    const emptyMap=!st?.actors?.length&&!st?.places?.length&&!st?.facts?.length&&!st?.grants?.length;
    let hint='';
    if (emptyMap && !previewFixture && ctx2?.chatId) {
      if (bridge.policy.yieldDeltaRule && !bridge.policy.parseHaroDelta)
        hint='当前已让渡建图规则，但兼读已关闭。请核对「设置与桥接」中的两项开关。';
      else if (latest?.reason?.includes?.('哈罗') && bridge.policy.coopActive)
        hint='本档尚未取得可用的哈罗建图数据。请查看「运行与诊断」里的「最近一次建图」。';
      else if (!s.autoGraph && !bridge.policy.parseHaroDelta)
        hint='当前没有开启自动建图或兼读。可在「图谱管理」查看建图设置。';
      else if (latest)
        hint='本档暂无图谱内容。可在「运行与诊断」查看最近一次建图的结果。';
      else hint='本档暂无图谱内容。收到有效建图数据后会显示在这里。';
    }
    $root.find('#we-graph-hint').text(hint).prop('hidden',!hint);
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
        ? '与哈罗协作中'
        : (s.apply ? '知情边界已开启' : '当前仅只读诊断（未实际改写提示词）'));
    const heroSub = `主线：${mainModel} ｜ 副 API：${provReady ? provDesc : '未配置'} ｜ 视角：${s.perspectiveMode === 'strict' ? '严格在场' : '自动识别'}`;
    $root.find('#we-hero-dot').attr('data-kind', dotKind);
    $root.find('#we-hero-title').text(heroTitle);
    $root.find('#we-hero-sub').text(s.perspectiveMode==='strict'?'严格在场':'自动识别视角');
    $root.find('#we-runtime-summary').text(heroSub);

    // 世界脉搏快览卡
    const today = todayKey();
    const used = (s.simDailyDate === today ? s.simDailyCount : 0);
    const ripples = Array.isArray(cur?.publicRipples) ? cur.publicRipples.slice(-2).reverse() : [];
    const activeArcs = Array.isArray(cur?.arcs) ? cur.arcs.filter(a => a.status === 'active').slice(0, 3) : [];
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
      lastSim?.ok?'<div class="we-note">上次推进记录了 '+Number(lastSim.events||0)+' 件行动。到「推进故事」读这一轮。</div>':simOneLine,
      rippleHtml||arcsMiniHtml||lastSim?.ok?'<details><summary>查看原始简报 · 可能剧透</summary>'+rippleHtml+arcsMiniHtml+(lastSim?.ok?simOneLine:'')+'</details>':'',
    ].filter(Boolean).join(''));

    const rows = [
      ['主线模型（正文）', mainModel],
      ['运行方式', SCRIPT_MODE ? '酒馆助手脚本版（聊天补全 API；近楼不在场改写不可用）' : '酒馆扩展版（完整功能）'],
      ['副 API（插件）', `${provDesc}（调用 ${s.providerStats?.calls || 0}｜收到完整响应 ${s.providerStats?.ok || 0}｜失败 ${s.providerStats?.fail || 0}）`],
      ['建图与隔离', bridge.policy.yieldDeltaRule ? '哈罗协作：兼读 <ta_graph_delta> · 零额外调用' : (s.autoGraph ? (s.stripDeltaToExtra ? '自动建图开 · 保留原文' : '自动建图开 · 零额外调用') : '自动建图关')],
      ['生态桥接', bridgeDesc],
      ['图谱来源', loadChatState() ? `当前聊天（角色 ${st?.actors?.length || 0} / 地点 ${st?.places?.length || 0} / 事实 ${st?.facts?.length || 0}）` : (st ? '测试场景' : '空')],
      ['世界推进', `${s.simEnabled ? '开启' : '关闭'} · 今日 ${used}/${s.simDailyLimit} · 动态注入 ${s.worldFeedInject ? '开' : '关'}`],
    ];
    renderWorldUsage($root,typeof getPromptUsage==='function'?getPromptUsage():null);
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
    if(['model','url','mode','apiKey','profileId'].some(k=>(config[k]||'')!==(current.config[k]||''))){
      delete config.prices;
      $root.find('#we-price-confirm').prop('checked',false);
      $root.find('#we-in-price, #we-out-price').val('');
    }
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
    $root.find('#we-price-confirm').prop('checked',prov.prices?.confirmed===true);
    $root.find('#we-in-price').val(prov.prices?prov.prices.input/1000:'');
    $root.find('#we-out-price').val(prov.prices?prov.prices.output/1000:'');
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
      ...commands.budgetUI.summary(s,today,editing),
      ['累计调用', `共 ${s.providerStats?.calls || 0} 次（收到完整响应 ${s.providerStats?.ok || 0}｜失败 ${s.providerStats?.fail || 0}）`],
    ].map(([k, v]) =>
      `<div class="we-kv-row"><span class="we-kv-k">${escHtml(k)}</span><span class="we-kv-v">${escHtml(v)}</span></div>`,
    ).join('') + renderQuotaBarHtml(used, s.simDailyLimit));

    paintStatus();
  };

  $root.on('click', '.we-goto-api', () => { uiPanel?.setTab?.('api'); });
  const recordLimits=()=>commands.budget.setLimits().catch(()=>$root.find('#we-prov-out').text('未能登记预算，请检查浏览器存储。'));
  $root.find('#we-api-limit').on('change', e => {
    const v = parseInt(e.target.value, 10);
    s.simDailyLimit = Number.isFinite(v) && v > 0 ? v : 40;
    e.target.value = s.simDailyLimit;
    $root.find('#we-sim-limit').val(s.simDailyLimit);
    recordLimits();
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
      retry:0,prices:commands.budgetUI.prices($root.find('#we-in-price').val(),
        $root.find('#we-out-price').val(),$root.find('#we-price-confirm').prop('checked')),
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
      // Listing models never authorizes selecting the first paid route.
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
    const button=$root.find('#we-prov-test');
    if(button.prop('disabled'))return;
    button.prop('disabled',true);
    let prov;
    storeForm();
    persistSettings();
    const serial=requestSerial;
    $root.find('#we-prov-out').text('测试中…');
    try {
      prov=makeProvider();
      if (!prov.isConfigured()) throw new Error('还没配置完整（端点模式需要地址+模型，配置档模式需要选档）');
      const r = await requestOnce(prov,{ prompt: '只回复两个字：可用', maxTokens: 1024, purpose: 'selftest' });
      if(serial!==requestSerial)return;
      if(!r.ok||r.incomplete)throw Error('回复不完整，请核对输出上限');
      const tested=prov.getConfig();
      const route=tested.mode==='profile'?'酒馆配置档 '+(tested.profileName||tested.profileId):'端点模型 '+tested.model;
      $root.find('#we-prov-out').text(`✅ 可用\n测试配置（槽位 ${editing+1}）：${route}\n此处显示请求配置，服务端实际选模需核对回执。\n耗时：${r.elapsedMs}ms\n回复：${String(r.text).slice(0, 80)}`);
    } catch (e) {
      if(serial!==requestSerial)return;
      $root.find('#we-prov-out').text('测试失败，实发 '+(prov?.meter?.run.calls||0)+' 次。'+(e?.message||'未连接')+'。不会自动重发。');
    }finally{button.prop('disabled',false)}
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


  const currentSchema = (det) => (s.schemaOverride || det.schema);

  const $fillEst = $root.find('#we-fill-estimate');
  const $fillMaxBatches = $root.find('#we-fill-max-batches');
  const $fillBtn = $root.find('#we-fill');
  const $fillStopBtn = $root.find('#we-fill-stop');
  $fillMaxBatches.val(String([1, 3, 5].includes(s.fillMaxBatches) ? s.fillMaxBatches : 3));
  let fillRunning = false;
  let fillEpoch = 0;

  const $fillOut = $root.find('#we-fill-out');

  let estimateRequest=0;
  const refreshFillEstimate = async () => {
    const request=++estimateRequest;
    try {
      const bookName = String($book.val() || '');
      if (!bookName) {
        $fillEst.text('当前没有可选世界书。');
        $fillBtn.prop('disabled', true);
        return;
      }
      const {data,dict}=await readSelectedWorldbook(c,bookName,true);
      if(request!==estimateRequest||bookName!==String($book.val()||""))return;
      const st = loadChatState() || core.emptyState();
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
      if(request!==estimateRequest)return;
      $fillBtn.prop('disabled',true);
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

  const $review=$root.find('#we-book-review'),$history=$root.find('#we-book-history');
  let shownReview;
  const paintWbDict = async (force = false) => {
    shownReview=null;$history.prop('disabled',true).hide();$review.text('');
    try {
      const pack=await readBooks(c,{panel:true,join:!force});
      if(!pack||pack!==wbDictCache)return false;
      const {dict,review}=pack;
      if(review){
        const {people,prices,retained,origins}=review;
        const ids=origins.slice(0,6).map(([role,uid])=>(role==='bound'?'绑定':'内嵌')+' #'+(uid??'待核对'));
        $review.text(['资料冲突 · '+ids.join('、'),people?(retained?'已沿用本档人物经历，矛盾条目仍隔离。':'涉及 '+people+' 位人物，暂缓相关行动。旧档经历不变。'):'',
          prices.length?prices.length+' 项收费标准待核对，过去的交易不变。':'',
          people?'选择只在当前聊天本次打开期间有效，依据改变后重新核对。':''].filter(Boolean).join(' '));
        if(people&&!pack.blocked&&!previewFixture){
          shownReview={owner:chatStore(),pack,valid:bindAdvance()};
          $history.text(retained?'恢复暂缓相关行动':'本次沿用旧档人物经历').prop('disabled',false).show();
        }
      }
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
      const env=c.environment(pack.books,selectedHistory(ctxInfo()?.chat||[]),c.preferences({...peekChatStore()}));
      const local=commands.sources.catalog(pack);
      const scopeNote=local.sources.filter(s=>s.role!=='reference'&&s.total).map(s=>
        (s.role==='embedded'?'内嵌':'绑定')+' '+s.available+' / '+s.total+' 条').join(' · ');
      const srcStr=commands.sources.describe(pack.sources)+(env.coverage?'\n'+env.coverage:'');
      const llmNote = (dict?.stats?.fromLlmDict || 0) > 0 ? ` · 含副API补漏 ${dict.stats.fromLlmDict} 位` : '';
      $wbDictStatus.text([
        `书目来源（${s.wbDictEnabled?"字典开启":"字典关闭，仅预览"}）\n${srcStr}${pack.blocked?"\n资料未读全，世界推进已暂停。":""}`,
        scopeNote?'可供分析预览的静态条目（未发送） · '+scopeNote:'',
        `已索引人物：${dict?.stats?.acceptedChars ?? 0} 位专属人设卡（0 调用${llmNote}｜已过滤章节/设定词 ${dict?.stats?.skippedNonChar ?? 0} 条）`,
        `当前聊天图谱：共 ${totalActors} 位角色${zombieEstimate > 0 ? `（其中 ${zombieEstimate} 位为未出场僵尸条目，可点下方一键清理）` : '（图谱很清爽）'}`,
      ].join('\n'));
      return !pack.blocked&&!pack.sources.some(v=>['failed','partial','unconfirmed'].includes(v.status));
    } catch (e) {
      $wbDictStatus.text('读取随身字典状态失败，请重新检查资料。');
    }
  };
  $history.on('click',async()=>{
    const shown=shownReview;
    if(previewFixture||!shown||!shown.valid()||shown.owner!==chatStore())return paintWbDict(true);
    shownReview=null;$history.prop('disabled',true);
    const next=await readBooks(c,{panel:true});
    const prior=shown.pack.review;
    if(previewFixture||!next||next.blocked||!shown.valid()||next.review?.stamp!==prior.stamp||next.review.retained!==prior.retained)
      return paintWbDict(true);
    if(prior.retained)retainedHistory.delete(shown.owner);
    else retainedHistory.set(shown.owner,prior.stamp);
    bookEpoch++;invalidateBooks(true);
    await paintWbDict(true);
  });
  paintWbDict(false);
  if(!previewFixture)refs.analysis=commands.bookUI.bindAnalysis($root,analysisHooks(c));

  $root.find('#we-wb-dict-enabled').on('change', e => {
    bookEpoch++;
    s.wbDictEnabled = e.target.checked;
    invalidateBooks();
    persistSettings();
    paintWbDict(false);
  });
  $root.find('#we-wb-auto-activate').on('change', e => {
    s.wbAutoActivateMentioned = e.target.checked;
    persistSettings();
  });
  $root.find('#we-wb-dict-refresh').on('click', async () => {
    if(await paintWbDict(true) && typeof toastr !== 'undefined') toastr.success('已重新索引世界书随身字典（0 调用）');
  });
  $root.find('#we-wb-prune-zombies').on('click', () => {
    const st = loadChatState();
    if (!st) { $wbDictOut.text('当前聊天还没有图谱。'); return; }
    const prefs = ctxInfo()?.chatMetadata?.[CHAT_KEY]?.livingPrefs || {};
    const protectedNames = c.protectedNames(st, prefs, currentUserName());
    const res = c.pruneZombieWorldbookActors
      ? c.pruneZombieWorldbookActors(st, {...prefs, protected:protectedNames.join('、')})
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

  $book.on('change', () => { bookEpoch++; fillEpoch++; if (fillRunning) commands.fill.cancel(fillRunning); s.importBook = String($book.val() || ''); invalidateBooks(); persistSettings(); refreshFillEstimate(); paintWbDict(false); });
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
      const {data,dict:dictNow}=await readSelectedWorldbook(c,String($book.val()||""));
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

  $root.find('#we-book-import').on('click',async()=>{
    const selection=()=>({bookName:String($book.val()||''),override:s.schemaOverride,
      includeOther:$root.find('#we-other').is(':checked'),parseTables:$root.find('#we-tables').is(':checked'),
      lore:$root.find('#we-lore').is(':checked'),historyOnly:c.preferences({...chatStore()}).historyOnly});
    const options=selection();
    if(!options.bookName){$bookOut.text('请先选择世界书。');return;}
    const watch=()=>[selection(),fillEpoch,options.bookName==='__embedded__'?
      ctxInfo()?.characters?.[ctxInfo()?.characterId]?.data?.character_book:null];
    await importSource($bookOut,{kind:'worldbook',read:()=>loadBookData(options.bookName),watch,options},r=>{
      const {schema,stat,extraRosterStat,tableStat,loreCount}=r;
      s.loreAsFacts=options.lore;s.parseTables=options.parseTables;s.includeOtherKinds=options.includeOther;
      persistSettings();
      return [
        `已导入（${schema} · 0 调用）：`,
        `  主提取：${JSON.stringify(stat)}`,
        extraRosterStat ? `  补充角色/势力名册：角色 +${extraRosterStat.actors}｜别名 +${extraRosterStat.aliases}｜其它 +${extraRosterStat.others}` : '',
        tableStat ? `  表格：角色 +${tableStat.actors}｜地点 +${tableStat.places}｜其它 +${tableStat.others}｜记录 +${tableStat.records}` : '  表格：未解析或无表格',
        `  公共事实 +${loreCount}`,
        `  图谱总计：角色 ${r.actors}｜地点 ${r.places}｜事实 ${r.facts}｜认知边 ${r.grants}`,
      ].filter(Boolean).join('\n');
    });
  });

  const selectedBook=()=>String($book.val()||'');
  $fillStopBtn.on('click',()=>{
    if(!fillRunning)return;
    commands.fill.cancel(fillRunning);
    $fillStopBtn.prop('disabled',true).text('正在停止…');
    $fillOut.text('正在停止补漏，保留已接收的条目。');
  });
  $root.find('#we-fill-reset-cache').on('click',async()=>{
    const book=selectedBook(), owner=chatStore();
    if(!book)return;
    const generation=++fillEpoch;
    let r;
    try{ r=await commands.fill.start({book,reset:true,watch:()=>[selectedBook(),fillEpoch]}); }
    catch{ r={status:'rejected'}; }
    if(generation!==fillEpoch||owner!==chatStore())return;
    display(()=>$fillOut.text(r.status==='reset'?'已清除字典和补漏记录，可重新预估。':'未能清除，已保留原有记录。'));
    display(refreshFillEstimate);display(()=>paintWbDict(false));
  });
  $fillBtn.on('click',async()=>{
    const book=selectedBook(),owner=chatStore(),generation=fillEpoch;
    if(fillRunning)return;
    if(!book){$fillOut.text('请先选择世界书。');return;}
    if(!owner||previewFixture){$fillOut.text('请先打开聊天并退出预览。');return;}
    const selected=Number($fillMaxBatches.val()), limit=[1,3,5].includes(selected)?selected:3;
    fillRunning=book;
    display(()=>$fillBtn.prop('disabled',true).text('补漏中…'));
    display(()=>$fillStopBtn.prop('disabled',false).text('停止').show());
    const here=()=>generation===fillEpoch&&selectedBook()===book&&chatStore()===owner;
    try{
      const r=await commands.fill.start({book,limit,slot:editing,watch:()=>[selectedBook(),editing,fillEpoch],
        progress:({accepted,added})=>{if(here())$fillOut.text(`已接收 ${accepted} 批，字典新增 ${added} 位。图谱不变。`)}});
      if(!here())return;
      const label={done:'字典补漏完成',stopped:'补漏已停止',partial:'部分批次未接收',empty:'无需补漏，未发送请求'};
      display(()=>$fillOut.text(r.reason||(r.calls==null?(label[r.status]||'来源已变化，已停止补漏'):
        `${label[r.status]}。实际请求 ${r.calls} 次，接收 ${r.accepted} 批。新增 ${r.added}，跳过 ${r.skipped}，待核 ${r.review}，丢弃 ${r.dropped}，失败 ${r.failures} 批，剩余 ${r.remaining} 条。${r.failures&&r.diagnosis?r.diagnosis:''}`)));
    }catch{if(here())display(()=>$fillOut.text('补漏中断，请核对记录。'));}
    finally{
      fillRunning=false;
      display(()=>$fillStopBtn.hide().prop('disabled',true).text('停止'));
      display(()=>$fillBtn.text('补漏进随身字典').prop('disabled',false));
      for(const paint of [paintStatus,paintProvider,paintSim,refreshFillEstimate,()=>paintWbDict(false),paintLog])display(paint);
    }
  });

  // ── 运行日志与安全诊断分享按钮（D1 白名单投影 + 冻结预览）──
  const openDiagPreview = async action => {
    try {
      const suite = await ensureDiagExport($root[0]);
      if (!suite) return;
      suite.app.openPreview(action);
    } catch {
      const box = $root[0]?.querySelector?.('#we-diag-status');
      if (box) box.textContent = '未能打开安全预览，未执行导出或复制。';
    }
  };

  $root.find('#we-diag-export').on('click', () => { void openDiagPreview('export_diag'); });
  $root.find('#we-diag-copy').on('click', () => { void openDiagPreview('copy'); });
  $root.find('#we-log-export').on('click', () => { void openDiagPreview('export_log'); });
  $root.find('#we-log-clear').on('click', () => {
    s.logs = [];
    if (core.logger) log.clear();
    diagLogScoped = true;
    diagExportSuite?.app?.invalidate('clear');
    recentReceiptTrace = null;
    diagTraceSuite?.store?.clear();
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
  $root.find('#we-macro-enabled').prop('checked', s.macroEnabled !== false);
  $root.find('#we-macro-omen').prop('checked', s.macroFateOmenEnabled !== false);
  $root.find('#we-macro-every').val(Math.max(1, Math.min(6, Number(s.macroEverySimRuns) || 2)));
  $root.find('#we-sim-deep-actors').val(Math.max(2, Math.min(6, Number(s.simDeepActors) || 3)));
  $root.find('#we-sim-deep-events').val(Math.max(1, Math.min(3, Number(s.simDeepEventsPerActor) || 1)));
  $root.find('#we-sim-allow-warmup').prop('checked', c.preferences({ ...peekChatStore() }).warm);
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
        `按上限预留 ${2+nActors} 次（选角、${nActors} 个独立视角和汇总）。今日剩余 ${left} 次，实际人数较少会释放未发预留。额度不足时只检查能独立完成的公开日常，不自动换档。`,
      );
    }
  };
  syncDeepOptsUi();

  const paintArcs = () => {
    const st = activeState();
    const list = Array.isArray(st?.arcs) ? st.arcs : [];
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

  refs.advanceProgress=text=>$simOut.text(text);
  const paintSim = () => {
    refs?.advanceBook?.refresh();
    renderPolicy();
    $root.find('.jr-tier-text').text($root.find('#we-sim-depth')[0]?.selectedOptions?.[0]?.textContent||'');
    const current=peekChatStore();
    const change=current?revisionMessage(current):'';
    $root.find('#we-revision').prop('hidden',!change).text(change);
    $root.find('#we-cadence-mode').val(current?.cadenceMode==='relaxed'?'relaxed':'standard');
    const q=current?.cadence;
    const last=current?.lastCycle;
    const usage=t=> '输入 '+(t?.input||0)+' · 输出 '+(t?.output||0)+' · 总计 '+(t?.total||0)+(t?.unknown?'（含估算）':'');
    $root.find('#we-cadence').text([
      s.simEnabled && q ? c.cadenceLabel(q) : s.simEnabled?'等待聊天加载':'自动推进已关闭',
      receiptReports.get(current),
      '今日 Token '+usage(s.tokenDay?.date===todayKey()?s.tokenDay:null),
      s.budgetStatus?.date===todayKey()&&s.budgetStatus.reserved?.calls?'另预留 '+s.budgetStatus.reserved.calls+' 次':'',
      '累计 Token '+usage(s.providerStats),
      liveCycle(current),
      commands.budgetUI.cycleLine(last),
      commands.budgetUI.latest(s.simLastResult,s.simLastSkip),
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

    const rawStory=extra=>extra||rippleHtml||timelineHtml
      ?'<details class="jr-minor"><summary>查看原始推进记录 · 可能剧透</summary>'+extra+rippleHtml+timelineHtml+'</details>':'';
    const skipHtml = s.simLastSkip?.reason
      ? '<div class="we-note" style="margin:6px 0">'+escHtml(commands.budgetUI.latest(null,s.simLastSkip))+'</div>'
      : '';

    if (!r) {
      $simOut.html(`${quotaBarHtml}<div class="we-report-head" style="margin-top:8px">${quotaChip}</div>${skipHtml}${rawStory("") || (skipHtml?'':'<div class="we-empty">（还没有推演记录）</div>')}`);
      return;
    }
    if (!r.ok) {
      $simOut.html(`${quotaBarHtml}<div class="we-report-head" style="margin-top:8px">${quotaChip}${r.callsUsed ? `<span class="we-chip">耗次 ${r.callsUsed}</span>` : ''}</div><div class="we-warn">上次推演失败：${escHtml(r.error || '未知')}</div>${skipHtml}${rawStory("")}`);
      return;
    }
    const depthBadge = r.depth==='daily'?'人物日常 '+r.callsUsed+' 次':r.publicBatch?'独立日常 '+r.callsUsed+' 次':r.depth === 'deep'
      ? `深度剧场 ${r.callsUsed ?? 3} 次`
      : (r.depth === 'lite' ? `精简 ${r.callsUsed ?? 1} 次` : `标准 ${r.callsUsed ?? 2} 次`);
    const chips = [
      quotaChip,
      '<span class="we-chip">已应用，等待酒馆保存</span>',
      r.partial?'<span class="we-chip we-chip-warn">部分步骤未完成</span>':'',
      `<span class="we-chip">${depthBadge}</span>`,
      `<span class="we-chip we-chip-ok">事件 ${r.events}</span>`,
      r.moves ? `<span class="we-chip">移动 ${r.moves}</span>` : '',
      r.spreads ? `<span class="we-chip">传话 ${r.spreads}</span>` : '',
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
    const detail=commands.budgetUI.outcome(r);
    const rows=detail?'<div class="we-note" style="white-space:pre-wrap">'+escHtml(detail)+'</div>':'';
    $simOut.html(`${quotaBarHtml}<div class="we-report-head" style="margin-top:8px">${chips}</div>${skipHtml}${rawStory(candLine+rows+sumLine)}`);
  };

  $root.find('#we-sim').on('change', e => {
    s.simEnabled = e.target.checked;
    s.cadenceEpoch=Date.now(); initCadence(true); paintSim();
    persistSettings();
    if (s.simEnabled && !buildProvider(c).isConfigured()) {
      if (typeof toastr !== 'undefined') toastr.warning('副 API 未配置：世界推进不会运行（不会改用主线）。');
    }
    paintStatus();
    checkExpectEntry();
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
  for(const [id,key,scale] of [['#we-run-cap','simRequestLimit',1],['#we-token-cap','simTokenLimit',1],
     ['#we-input-cap','simInputLimit',1],['#we-cost-cap','simCostLimit',1e6]]){
    $root.find(id).val((s[key]||0)/scale).on('change',e=>{
      const x=Number(e.target.value),value=Math.round(x*scale);
      if(e.target.value!==''&&Number.isSafeInteger(value)&&value>=0&&
         (x===0||x>0&&value>0&&value/scale===x))s[key]=value;
      e.target.value=(s[key]||0)/scale;
      recordLimits();persistSettings();paintSim();
    });
  }
  $root.find('#we-cadence-mode').on('change',e=>{
    const store=chatStore();
    if(!store||previewFixture)return;
    if(publishChanges([[store,'cadenceMode',e.target.value==='relaxed'?'relaxed':'standard']]))paintSim();
  });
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
    recordLimits();
    syncDeepOptsUi();
    persistSettings();
    paintProvider();
    paintSim();
  });

  for(const id of ['#we-sim-stop','#we-macro-stop'])$root.find(id).on('click',()=>{
    const owner=chatStore();
    if(!owner||!commands.start.running(owner))return;
    commands.start.cancel(owner);
    $simOut.text('正在停止，已发请求仍计入用量。');
  });
  $root.find('#we-sim-run').on('click', async () => {
    const store=chatStore(), btn=$root.find('#we-sim-run');
    if(!store?.state){$simOut.text('当前聊天还没有图谱。');return;}
    if(btn.prop('disabled'))return;
    btn.prop('disabled',true);
    display(()=>$simOut.text('正在推进…'));
    try {
      const r=await advanceNow('manual',Math.max(0,(ctxInfo()?.chat?.length||1)-1),store);
      if(chatStore()!==store)return;
      for(const paint of [syncDeepOptsUi,paintSim,paintArcs,paintMacro,paintStatus,paintProvider,paintLog,paintBrowser])display(paint);
      if(r.status==='skipped')display(()=>$simOut.text(commands.budgetUI.latest(null,s.simLastSkip)));
      else if(r.status!=='accepted')display(()=>$simOut.text((r.reason||'原档或设置已变化，本次结果未写入。')+(r.audit&&!r.audit.diagnosis&&r.status!=='cancelled'?' · 已发 '+r.audit.calls+' 次，不自动重发':'')));
    } catch { if(chatStore()===store)display(()=>$simOut.text('未能确认本次状态，请检查记录。')); }
    finally { display(()=>btn.prop('disabled',false)); }
  });

  function cleanSimulation(all){
    const owner=chatStore(),base=owner?.state;
    if(!base||previewFixture||!currentBoot()||commands.pages.waiting(owner,ctxInfo().chat))return;
    const next=cloneGraph(base),stats=commands.prune(c,next,currentUserName(),all);
    if(!stats.removedFacts&&!all)return stats;
    const changes=Object.keys(next).map(k=>[base,k,next[k]]);
    if(owner.storyTrips?.length){
      const archives=cloneGraph(owner.storyTrips);
      for(const trip of archives){commands.prune(c,trip.before,currentUserName(),all);trip.memory=[];trip.leads=[]}
      changes.push([owner,'storyTrips',archives]);
    }
    if(!publishChanges([...changes,[owner,'lastSimReport',null],[owner,'summary','']]))return;
    s.simLastResult=null;simulationEpoch++;revisions.set(owner,(revisions.get(owner)||0)+1);
    return stats;
  }
  $root.find('#we-sim-purge-protag').on('click', () => {
    const state = loadChatState();
    if (!state) { $simOut.html('<div class="we-empty">当前聊天还没有图谱。</div>'); return; }
    const stat=cleanSimulation(false);
    if(!stat){$simOut.text('当前状态不能安全清理。');return}
    paintSim(); paintArcs(); paintStatus(); paintBrowser();
    $simOut.html(`<div class="we-chip we-chip-ok">已清理误推主角/在场事件 ${stat.removedFacts} 条（关联边 -${stat.removedGrants}｜保留主线 ${stat.keptMainFacts} 条与合法暗线 ${stat.remainingSimFacts} 条）</div>`);
  });

  $root.find('#we-sim-clear').on('click', () => {
    const state = loadChatState();
    if (!state) { $simOut.html('<div class="we-empty">当前聊天还没有图谱。</div>'); return; }
    const before = state.facts.length;
    if(!cleanSimulation(true)){$simOut.text('当前状态不能安全清理。');return}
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
    const mw = c.ensureMacroWorld?.({ macroWorld:{ ...st.macroWorld } }) || { events: [], chronicle: [], simRunsSinceMacro: 0 };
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
      const missHtml = ev.missedOutcome ? `<div class="we-item-sub">可能影响（尚未发生）：${escHtml(ev.missedOutcome)}</div>` : '';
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
    const store=chatStore(),btn=$root.find('#we-macro-run');
    if(!store?.state){$macroOut.text('当前聊天还没有图谱。');return;}
    if(btn.prop('disabled'))return;
    btn.prop('disabled',true);
    display(()=>$macroOut.text('正在更新世界事件…'));
    try {
      const r=await advanceNow('macro',Math.max(0,(ctxInfo()?.chat?.length||1)-1),store);
      if(chatStore()!==store)return;
      if(r.status==='accepted'){
        const mr=r.info;
        for(const paint of [paintMacro,paintSim,paintProvider])display(paint);
        display(()=>$macroOut.text(`已更新，等待酒馆保存。新增 ${mr.applied.added}，更新 ${mr.applied.updated}，结束 ${mr.applied.resolved}。${mr.applied.held?'另有 '+mr.applied.held+' 项依据不足，暂不结算。':''}`));
      }else display(()=>$macroOut.text(r.reason||'原档或设置已变化，本次结果未写入。'));
    } catch { if(chatStore()===store)display(()=>$macroOut.text('未能确认世界事件状态，请检查记录。')); }
    finally { display(()=>btn.prop('disabled',false)); }
  });

  $root.find('#we-macro-clear').on('click', () => {
    const st = loadChatState();
    if (!st) return;
    const store=chatStore();
    if(previewFixture||!currentBoot()||!store||commands.pages.waiting(store,ctxInfo().chat)){
      $macroOut.text('请先确认当前档和最终选稿。');return;
    }
    const next=cloneGraph(st);
    commands.actions.retract(next,()=>true,new Set());
    c.clearMacroWorld(next);
    if(!publishChanges([[st,'actors',next.actors],[st,'macroWorld',next.macroWorld]])){
      $macroOut.text('存档无法安全更新，本次未清空。');return;
    }
    revisions.set(store,(revisions.get(store)||0)+1);simulationEpoch++;
    paintMacro();paintBrowser();paintSim();
    $macroOut.text('已清除本档的宏观记录和相关后台判定，正文与已用额度保留。');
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
    $root.find('#we-custom-exclude-tags').val(s.customExcludeTags || '');
    $root.find('#we-use-promptonly-regex').prop('checked', s.usePromptOnlyRegex !== false);
    $root.find('#we-macro-enabled').prop('checked', s.macroEnabled !== false);
    $root.find('#we-macro-omen').prop('checked', s.macroFateOmenEnabled !== false);
    $root.find('#we-macro-every').val(Math.max(1, Math.min(6, Number(s.macroEverySimRuns) || 2)));
    $root.find('#we-sim-deep-actors').val(Math.max(2, Math.min(6, Number(s.simDeepActors) || 3)));
    $root.find('#we-sim-deep-events').val(Math.max(1, Math.min(3, Number(s.simDeepEventsPerActor) || 1)));
    $root.find('#we-sim-allow-warmup').prop('checked', c.preferences({ ...peekChatStore() }).warm);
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
    const otherHaro = c.haroDisplayCovered(list);
    const dStr = ownDelta ? (ownDelta.disabled ? '已停用' : '已启用') : '未注册';
    const hStr = otherHaro ? '外部显示规则接管' : (ownHaro ? (ownHaro.disabled ? '已停用' : '世界引擎兜底中') : '未注册');
    return `<ep_delta> ${dStr} ｜ <ta_graph_delta> / <graph_op> ${hStr}`;
  };

  const paintBridge = () => {
    const { env, policy } = currentBridgeContext(c);
    const installTxt = env.installed
      ? (env.enabled ? '已安装且当前启用' : '已安装（当前已关闭）')
      : (env.hasLegacySettings ? '未加载（仅检测到历史残留配置，已自动忽略）' : '未在当前酒馆检测到');
    const modeTxt = policy.coopActive
      ? '自动协作中（'+[policy.yieldDeltaRule?'让渡建图规则':'保留建图规则',policy.yieldFloorMask?'让渡近楼改写':'自行处理近楼',policy.parseHaroDelta?'兼读哈罗增量':'不兼读哈罗增量',policy.skipHaroPrompts?'放行哈罗记忆块':'检查哈罗记忆块'].join('，')+'）'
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

  $root.find('#we-baibai-sync').on('click',async()=>{
    const read=()=>globalThis.STBaiBaiBook?.getSnapshot?.()||null;
    const floor=Math.max(0,(ctxInfo()?.chat?.length||1)-1);
    await importSource($root.find('#we-baibai-out'),{kind:'baibai',read,watch:read,options:{floor}},
      r=>`已同步柏宝书。新增角色 ${r.actorsAdded}，更新 ${r.actorsUpdated}，新增地点 ${r.placesAdded}。`);
  });

  $root.find('#we-bridge-refresh').on('click', () => { ensureDeltaRegex(); paintBridge(); paintStatus(); updateChrome(); });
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

  const haroResult=r=>`哈罗快照已导入。新增角色 ${r.actorsAdded}，地点 ${r.placesAdded}，事实 ${r.factsAdded}，认知记录 ${r.grantsAdded}，跳过 ${r.skipped}。`;
  $root.find('#we-bridge-sync-now').on('click',async()=>{
    const ctx=ctxInfo(),md=ctx?.chatMetadata;
    if(!md){$bridgeOut.text('请先打开聊天。');return;}
    const chatId=ctx.chatId;
    if(md[c.HARO_BACKUP_KEY]&&!c.currentHaroBackup(chatId,md)){
      $bridgeOut.text('哈罗备份与当前聊天或分支不符。请等哈罗完成同步后再试。');return;
    }
    const watch=()=>[md[c.HARO_BACKUP_KEY],md.epistemic_graph_uid,md.main_chat];
    const read=()=>md[c.HARO_BACKUP_KEY]?c.currentHaroBackup(chatId,md):
      c.readHaroIndexedDbSnapshot?.(chatId,{uid:md.epistemic_graph_uid,mainChatId:md.main_chat});
    await importSource($bridgeOut,{kind:'haro',watch,read},haroResult);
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
    await importSource($bridgeOut,{kind:'haro',read:()=>file.text()},haroResult);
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

  // Never reuse another chat's settings-level report, even at startup.
  const syncAdvanceReport=()=>{
    const current=settings();
    current.simLastResult=peekChatStore()?.lastSimReport||null;
    current.simLastSkip=null;
  };
  syncAdvanceReport();
  void ensureDiagTrace();
  void watchSelectedRows();
  primeCalendar();
  es.on(et.MESSAGE_RECEIVED, onStoryReceived);
  // PROMPT_READY normally only carries chat and dryRun. Never keep the quiet
  // prompt itself, and never reuse the type after a stop, new run or chat switch.
  if (et.GENERATION_STARTED) {
    es.on(et.GENERATION_STARTED, (type, _options, dryRun) => {
      if(!dryRun){endedReply=null;catgodScopes=new WeakMap();}
      const ctx=ctxInfo();
      if (!currentBoot() || nativeDisabled(ctx)) {
        if (!dryRun) {
          promptRun=null;pendingGenReport=null;bookTurn=null;offstageTurn=null;
          expectGenerating=false;
          expectEntry?.invalidate('disabled');
        }
        return;
      }
      if(!dryRun){pendingGenReport=null;bookTurn=null;offstageTurn=null;expectGenerating=true;expectEntry?.invalidate('generating');}
      if (!dryRun) {
        beginPromptRun(type,ctx);
        if(type==='quiet'&&commands&&settings().interceptorEnabled&&!previewFixture){
          try{promptRun.acu=commands.memory.captureAcuStory(ctx,_options,commands.compat)}catch{ /* unrecognized host */ }
        }
      }
    });
    es.makeFirst?.(et.WORLDINFO_ENTRIES_LOADED||'worldinfo_entries_loaded',data=>{
      const run=promptRun,ctx=ctxInfo();
      if(!commands||run?.type!=='normal'||!run.matches(ctx)||run.epoch!==simulationEpoch)return;
      run.opening=null;
      if(run.observed){run.observe=null;run.receiptBook=null;return}
      run.observed=true;
      const {bound,keyAtPrefix}=bookContext();
      run.observe=commands.sources.observe(data,bound);
      if(!run.observe)return;
      run.bookKey=keyAtPrefix;
      run.variables=variableKey(ctx);
      run.before=JSON.stringify(scopeInput(core,ctx));
      run.prefix=ctx.chat.map(m=>[m,msgText(m),m?.swipe_id]);
    });
    es.on(et.WORLD_INFO_ACTIVATED||'world_info_activated', entries=>{
      const run=promptRun;
      if(!run || run.used || !commands || !run.matches(ctxInfo()) || run.epoch!==simulationEpoch)return;
      run.opening=null;
      run.tables=commands.memory.captureTables(entries,bindAdvance);
      run.receiptBook=run.observe?.(entries);
      run.observe=null;
    });
    es.on(et.GENERATE_AFTER_DATA||'generate_after_data',(data,dryRun)=>{
      if (!dryRun && !data?.dryRun) {
        const story=promptRun?.acu;
        if(story){
          if(!Array.isArray(data?.prompt)||data.prompt!==story.messages)delete promptRun.acu;
          else story.users=acuUserRows(data.prompt);
        }
        observeRuleDelivery(data?.prompt,'assembled');
      }
    });
    es.on(et.CHAT_COMPLETION_SETTINGS_READY||'chat_completion_settings_ready',stopBeforeSend);
    const clear=()=>{promptRun=null;pendingGenReport=null;offstageTurn=null;catgodScopes=new WeakMap();};
    const clearAndExpect=()=>{clear();expectGenerating=false;checkExpectEntry();};
    const onGenStopped=()=>{
      endedReply=null;recentReceiptTrace=null;
      if(promptRun?.traceTicket)diagTraceSuite?.store?.finishStoryPhase(promptRun.traceTicket,{outcome:'skipped',reason:'stop_requested',stopRequested:true});
      clearAndExpect();
    };
    const onGenEnded=()=>{
      try { rememberTraceReceipt(promptRun) } catch { recentReceiptTrace=null }
      try { keepEndedReply(promptRun); } catch { endedReply=null; }
      if(promptRun?.traceTicket)diagTraceSuite?.store?.finishStoryPhase(promptRun.traceTicket,{outcome:'completed',reason:'none',stopRequested:false});
      clearAndExpect();
    };
    if(et.GENERATION_STOPPED)es.on(et.GENERATION_STOPPED,onGenStopped);
    if(et.GENERATION_ENDED)es.on(et.GENERATION_ENDED,onGenEnded);
  }
  if (et.CHAT_COMPLETION_PROMPT_READY) es.on(et.CHAT_COMPLETION_PROMPT_READY, onChatCompletionPromptReady);
  es.on(et.SETTINGS_UPDATED||'settings_updated',()=>{
    if(!currentBoot()||previewFixture)return;
    if (nativeDisabled()) { expectEntry?.invalidate('disabled'); return; }
    const list=extensionSettings()?.regex;
    if(!Array.isArray(list))return;
    const entry=list.find(r=>r?.id===HARO_REGEX_ID);
    const external=core?.haroDisplayCovered(list);
    if(external ? entry&&!entry.disabled : entry?._autoDisabledByBridge||!entry){
      ensureDeltaRegex();
      display(()=>refs?.refresh?.());
    }
  });
  if (et.MESSAGE_DELETED) es.on(et.MESSAGE_DELETED, onMessagesDeleted);
  es.on(et.MESSAGE_SENT||'message_sent',onNextUser);
  if (et.MESSAGE_SWIPED) es.on(et.MESSAGE_SWIPED, id=>onRevision(id,'swipe'));
  if (et.MESSAGE_EDITED) es.on(et.MESSAGE_EDITED, onMessageEdited);
  es.on(et.MESSAGE_UPDATED||'message_updated',onChangedRow);
  es.on(et.CHARACTER_MESSAGE_RENDERED||'character_message_rendered',onChangedRow);
  for(const name of ['WORLDINFO_UPDATED','WORLDINFO_SETTINGS_UPDATED','CHARACTER_EDITED']){
    es.on(et[name]||name.toLowerCase(),book=>{
      try{expectSuite?.outline?.bookChanged(name==='WORLDINFO_UPDATED'&&typeof book==='string'?book:'',name==='CHARACTER_EDITED')}catch{/* recheck before use */}
      if(name==='WORLDINFO_UPDATED'&&typeof book==='string'){
        const current=ctxInfo();
        const bound=current?.characters?.[current.characterId]?.data?.extensions?.world;
        if(![bound,settings().importBook].includes(book))return;
      }
      retainedHistory.delete(ctxInfo()?.chatMetadata?.[CHAT_KEY]);
      bookEpoch++;bookTurn=null;invalidateBooks(true);
    });
  }
  if (et.CHAT_CHANGED) {
    es.on(et.CHAT_CHANGED, async () => {
      refs?.resetKnotsForChat?.();
      refs?.resetDossiers?.();
      uiPanel?.clearJournal?.();
      simulationEpoch++;
      const visit=++expectVisit;
      expectGenerating=false;
      expectEntry?.invalidate('chat-changed');
      expectSuite?.outline?.reset();
      expectSuite?.edit?.invalidate('chat-changed');
      expectSuite?.progress?.invalidate();
      const prevS = peekSettings();
      const prevRep = peekOwn(prevS, 'lastReport');
      if (prevRep && typeof prevRep === 'object') staleLastReportRefs.add(prevRep);
      diagLogScoped = true;
      core?.logger?.beginScope?.();
      diagExportSuite?.app?.invalidate('chat-changed');
      graphNotices=new WeakMap();
      recentReceiptTrace = null;
      diagTraceSuite?.store?.invalidateScope('chat_switched');
      display(()=>{refs?.reflections?.clear();refs?.advanceBook?.clear();refs?.analysis?.clear();refs?.copyTools?.clear();refs?.graphTools?.clear()});
      refs?.backfill?.clear?.();
      backfillApp?.invalidate();
      promptRun = null;pendingGenReport=null;bookTurn=null;retainedHistory=new WeakMap();
      offstageTurn=null;endedReply=null;catgodScopes=new WeakMap();
      // Release the previous chat even when the new chat must remain untouched.
      invalidateBooks();
      if (!currentBoot() || nativeDisabled()) return;
      const current=settings();
      previewFixture=null;
      syncAdvanceReport();
      current.lastGraph=peekChatStore()?.lastGraph||null;
      display(()=>{
        const g=graphReportForDisplay();
        if(g?.ok===false&&/未沿用旧建图块|显示标签内含建图标记/.test(g.reason||''))observeGraph(peekChatStore(),g,true);
      });
      await watchSelectedRows();
      primeCalendar();
      try {
        // Empty, uninitialized hosts can still have an explicitly enabled bridge backup.
        const bridge=peekChatStore()?null:currentBridgeContext(core);
        if (!bridge || (bridge.policy.coopActive && bridge.env.hasBackup)) {
          const currentChat=bindAdvance();
          const c = await loadCore();
          if (!currentChat()) return;
          const ctx2 = ctxInfo();
          const { env, policy } = currentBridgeContext(c);
          if (policy.coopActive && ctx2?.chatMetadata && !loadChatState() && env.hasBackup &&
              ctx2.chatMetadata[CHAT_KEY]?.continuation?.version!==1) {
            const read=()=>c.currentHaroBackup(ctx2.chatId,ctx2.chatMetadata);
            const result=await commands.importData({kind:'haro',automatic:true,read,
              watch:()=>[read(),ctx2.chatMetadata.epistemic_graph_uid,ctx2.chatMetadata.main_chat,settings().bridgeMode,currentBridgeContext(c).policy.coopActive]});
            if(result.status==='accepted' && currentChat())display(()=>c.logger?.info('bridge','切换聊天时自动同步哈罗快照',result.info));
          }
        }
      } catch { /* ignore */ }
      try { refs?.refresh?.(); refs?.refreshBooks?.(); updateChrome(); } catch { /* ignore */ }
      try{expectSuite?.outline?.refresh()}catch{/* not ready */}
      checkExpectEntry(visit);
    });
  }
  if (et.APP_READY) {
    es.on(et.APP_READY, () => { checkExpectEntry(); });
  }
  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('visibilitychange', () => {
      if (!currentBoot() || document.visibilityState === 'hidden') return;
      checkExpectEntry();
    });
  }
  hooksInstalled = true;
  console.log('[世界引擎] 全链路钩子已安装');
}

/* ───────── UI：悬浮球 + 面板（惰性构建）───────── */

let uiBall = null;
let uiPanel = null;
let contentBuilt = false;
let building = null;

/** 依据当前设置刷新悬浮球状态环与面板徽章 */
function updateChrome() {
  const s = settings();
  const c = core;
  const log = scopedLegacyLogs(s.logs);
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
function panelProblem(stage) {
  if (!currentBoot()) return;
  // The helper already owns its recovery UI. The native extension needs one too.
  if (bootOwner?.fail) { bootOwner.fail(stage); return; }
  if (!document.body || document.getElementById('we-panel-error')) return;
  const box=document.createElement('div');
  box.id='we-panel-error';
  box.setAttribute('role','alert');
  box.style.cssText='position:fixed;top:12vh;left:5vw;width:min(90vw,390px);box-sizing:border-box;z-index:2147483647;background:#192631;color:#fff;border:1px solid #b0c6da;border-radius:14px;padding:16px;font-size:15px;line-height:1.6';
  box.textContent='伪世界 '+PLUGIN_VERSION+' · '+stage+'。请重试。若持续失败，等酒馆保存完成后刷新，再检查扩展文件是否完整。';
  const actions=document.createElement('div');
  actions.style.cssText='display:flex;gap:12px;margin-top:10px';
  function action(text,fn) {
    const btn=document.createElement('button');
    btn.type='button';btn.textContent=text;
    btn.style.cssText='background:#f4f6fa;color:#192631;border:0;border-radius:9px;min-height:44px;padding:6px 12px';
    btn.addEventListener('click',fn);
    actions.appendChild(btn);
  }
  action('重试打开',()=>{box.remove();if(currentBoot())void openPanel();});
  action('关闭',()=>box.remove());
  box.appendChild(actions);
  document.body.appendChild(box);
}
async function openPanel(stillCurrent = currentBoot) {
  try {
    if (!uiPanel) await (mountPromise || mountUi());
    if (!stillCurrent() || !currentBoot()) return false;
    if (!uiPanel) throw Error('panel missing');
    if (!contentBuilt) {
      if (!building) {
        building=buildPanel().then(content=>{
          if (!currentBoot()) return;
          uiPanel.setContent(content?.jquery ? content[0] : content);
          contentBuilt=true;
        }).finally(()=>{building=null;});
      }
      await building;
    }
    if (!contentBuilt || !stillCurrent() || !currentBoot()) return false;
    uiPanel.open();
    if (!uiPanel.shell.isConnected || !uiPanel.isOpen()) throw Error('panel detached');
    document.getElementById('we-panel-error')?.remove();
    if (bootOwner) document.getElementById('we-boot-error')?.remove();
  } catch (e) {
    if (currentBoot() && stillCurrent()) {
      console.error('[世界引擎] 面板内容构建失败', e);
      try { uiPanel?.close(); } catch { /* partially mounted */ }
      panelProblem('面板构建失败');
    }
    return false;
  }
  // Reading another tab's totals must never keep the panel hidden. The
  // actual send still waits for a successful read/write transaction.
  try { updateChrome(); } catch { /* ignore */ }
  try {
    await checkDelayedVariables(peekChatStore());
    if (!stillCurrent()) return false;
    await commands.budget.sync();
    if(currentBoot()){
      display(()=>refs?.paintProvider?.());display(()=>refs?.paintSim?.());
    }
  }catch { /* The next admission will fail closed. */ }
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
    if (!$entry?.length) return;
    const hidden = uiBall?.isHidden?.() ?? false;
    const missing = !document.getElementById('we_wand_open') && (hidden || !uiBall?.el?.isConnected);
    $entry[0].hidden = !missing;
    $entry[0].style.display = missing ? '' : 'none';
    $entry.find('.we-entry-show').toggle(hidden);
    $entry.find('.we-entry-open').toggle(!hidden);
  };

  // 无条件挂载边缘悬浮拉手（不依赖 #extensions_settings 是否存在，兼容手机与酒馆助手脚本版）
  uiBall = createBall({
    settings: s,
    onOpen: () => openPanel(),
    onHide: () => { syncEntry(); },
    onSettingsChange: () => { syncEntry(); try { ctxInfo()?.saveSettingsDebounced?.(); } catch { /* ignore */ } },
  });
  uiBall.mount();

  // 扩展设置里的紧凑入口
  const ensureEntry = () => {
    const $mount = jQuery('#extensions_settings');
    if (!$mount.length) return;
    if ($entry?.length) {
      if (!$entry[0].isConnected) $mount.append($entry);
      return;
    }
    if ($mount.find('.we-entry').length) return;
    $entry = jQuery(`
      <div class="we-entry we-root">
        <span class="we-seal" aria-hidden="true">${uiBall?.sealArt?.() || "伪"}</span>
        <span class="we-entry-title">世界引擎</span>
        <span class="we-entry-badges"></span>
        <span class="we-spacer"></span>
        <button class="menu_button menu_button_small we-entry-open">打开面板</button>
        <button class="menu_button menu_button_small we-entry-show" style="display:none">显示悬浮球</button>
      </div>
    `);
    $entry.attr('data-we-theme', 'obsidian-gold');
    $mount.append($entry);
    $entry.find('.we-entry-open').on('click', () => openPanel());
    $entry.find('.we-entry-show').on('click', () => { uiBall?.show(); syncEntry(); updateChrome(); });
    syncEntry();
    $entry.data('sync', syncEntry);
  };
  ensureEntry();

  // 注册左下角魔棒扩展菜单入口（脚本版与原生扩展版均可见）
  if (!registerWandMenuItem()) {
    let wandTries = 0;
    const wandTimer = setInterval(() => {
      wandTries++;
      if (!currentBoot() || registerWandMenuItem() || wandTries >= 24) {
        clearInterval(wandTimer);
        if (currentBoot()) syncEntry();
      }
    }, 500);
    wandTimer.unref?.();
  }

  uiPanel = createPanel({
    settings: s, ball: uiBall,
    readJournal: () => refs?.journal?.(),
    followJournal: (p,where) => refs?.followJournal?.(p,where),
    onOpen: () => refs?.backfill?.open(),
    onClose: () => { display(()=>{refs?.resetDossiers?.();if(uiPanel?.shell?.querySelector('#we-diag-context[open]'))diagExportSuite?.app?.refreshOperations();refs?.reflections?.clear();refs?.advanceBook?.clear();refs?.copyTools?.clear()});refs?.backfill?.close();checkExpectEntry(); },
    onTab: id => { try { if(id==='graph'){if(uiPanel?.isOpen?.()&&!uiPanel.shell?.querySelector('.we-sky-open'))refs?.paintBrowser?.()}else refs?.resetDossiers?.();if(id==='log')diagExportSuite?.app?.refreshOperations();if(id!=='overview')refs?.reflections?.clear();if(id!=='sim')refs?.advanceBook?.clear();updateChrome(); } catch { /* ignore */ } },
    onSettingsChange: persistSettings,
    onThemeChange: id => {
      try { uiBall?.setTheme?.(id); } catch { /* ignore */ }
      try { $entry?.attr('data-we-theme', id); } catch { /* ignore */ }
      try { expectEntry?.setTheme?.(id); } catch { /* ignore */ }
    },
  });

  syncEntry();
  // Watch only host mount points. A button moved into a dock is still connected.
  if (typeof MutationObserver === 'function' && document.body) {
    const relevant = '#extensionsMenu,#we_wand_open,#we-world-ball,#extensions_settings,.we-entry';
    const observer = new MutationObserver(records => {
      if (!currentBoot()) { observer.disconnect(); return; }
      if (!records.some(record => [...record.addedNodes,...record.removedNodes]
        .some(n => n.nodeType === 1 && (n.matches?.(relevant) || n.querySelector?.(relevant))))) return;
      ensureEntry();
      if (!document.getElementById('we_wand_open')) registerWandMenuItem();
      if (uiBall?.el?.parentNode === document.body && records.some(r => [...r.addedNodes].includes(uiBall.el))) uiBall.reflow();
      syncEntry();
    });
    observer.observe(document.body,{subtree:true,childList:true});
  }
  try { css(); } catch { /* ignore */ }
}

function css() { /* 样式由 manifest.css 加载 */ }

jQuery(async () => {
  if (WE_ALREADY_LOADED || !currentBoot()) {
    console.warn('[世界引擎] 已有另一份（扩展版或脚本版）在运行，本份自动跳过。');
    return;
  }
  globalThis.__WORLD_ENGINE_API__ = { version: PLUGIN_VERSION, mode: SCRIPT_MODE ? 'script' : 'extension', ready: false, mounting:true, restorePanel() {
    uiPanel?.restore?.();
  }, openPanel: () => openPanel(), getSafeTrace: () => diagTraceSuite?.store?.exportSafeTrace?.() || null };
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
    checkExpectEntry();
    void ensureExpectSuite().then(suite=>suite?.outline?.refresh()).catch(()=>{});
    void ensureDiagTrace();
  } catch (e) {
    if(!currentBoot()) return;
    globalThis.__WORLD_ENGINE_API__.mounting=false;
    bootOwner?.fail(/import|module|blob/i.test(String(e))?'依赖模块加载失败':'面板挂载失败');
    console.error('[世界引擎] 面板挂载失败', e);
  }
});
