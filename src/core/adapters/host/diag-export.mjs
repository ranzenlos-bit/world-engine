// Host adapter for D1/R1 diagnostic safe export.
// Strict layering: ZERO imports from domain, application, or ui layers.
// Pure read-only collection: never creates chatMetadata fields, never triggers
// model calls, network, or saveChat, and never invokes external getters.
import { captureVisit } from './visit.mjs';
function safeOwn(obj, key) {
  if (!obj || typeof obj !== 'object') return undefined;
  try {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (!desc || typeof desc.get === 'function' || typeof desc.set === 'function') return undefined;
    return desc.value;
  } catch {
    return undefined;
  }
}

export function createDiagExportHost({
  context,
  readSettings,
  readState,
  readChatStore,
  readLastGraph,
  readLastReport,
  readLoggerPayload,
  readSafeTrace,
  readScopedTrace,
  readVersion,
  readInstallForm,
  getEpoch,
  now,
  getClipboard,
  getDocument,
  getBlobCtor,
  getUrlApi,
}) {
  const safeCall = (fn, fb) => {
    try {
      return typeof fn === 'function' ? fn() : fb;
    } catch {
      return fb;
    }
  };

  function captureScope(gen) {
    return Object.freeze({
      gen,
      matches: captureVisit(safeCall(context, null)),
      epoch: safeCall(getEpoch, 0),
    });
  }

  function isSameScope(token) {
    return token?.matches?.(safeCall(context, null)) === true && safeCall(getEpoch, 0) === token.epoch;
  }

  function nowMs() {
    const n = safeCall(now, Date.now());
    return Number.isSafeInteger(n) && n >= 0 ? n : Date.now();
  }

  function readScoped() {
    const scoped = safeCall(readScopedTrace, null);
    if (scoped && typeof scoped === 'object' && scoped.safeTrace) return scoped;
    const plain = safeCall(readSafeTrace, null);
    return plain ? { safeTrace: plain, selectIds: null } : null;
  }

  function collectRawInput() {
    const ctx = safeCall(context, null);
    const s = safeCall(readSettings, null);
    const st = safeCall(readState, null);
    const store = safeCall(readChatStore, null);
    const loggerEntries = safeCall(readLoggerPayload, null);

    let logSource = 'none';
    let logs = null;
    if (Array.isArray(loggerEntries)) {
      logSource = 'logger';
      logs = loggerEntries;
    } else if (Array.isArray(safeOwn(s, 'logs'))) {
      logSource = 'legacy_fallback';
      logs = safeOwn(s, 'logs');
    }

    const lastReport = typeof readLastReport === 'function'
      ? safeCall(readLastReport, null)
      : (safeOwn(s, 'lastReport') ?? null);
    const lastGraph = typeof readLastGraph === 'function'
      ? safeCall(readLastGraph, null)
      : safeOwn(store, 'lastGraph') ?? safeOwn(s, 'lastGraph') ?? null;
    const simLastResult = safeOwn(s, 'simLastResult') ?? safeOwn(store, 'lastSimReport') ?? null;
    const simLastSkip = safeOwn(s, 'simLastSkip') ?? null;
    const chatArr = safeOwn(ctx, 'chat');
    const chatLength = Array.isArray(chatArr) ? chatArr.length : null;
    const provider = safeOwn(s, 'provider');

    return {
      exportedAt: new Date(nowMs()).toISOString(),
      pluginVersion: safeCall(readVersion, 'unknown'),
      installForm: safeCall(readInstallForm, 'unknown'),
      chatLength,
      config: s ? {
        interceptorEnabled: safeOwn(s, 'interceptorEnabled'),
        apply: safeOwn(s, 'apply'),
        autoGraph: safeOwn(s, 'autoGraph'),
        simEnabled: safeOwn(s, 'simEnabled'),
        oocMode: safeOwn(s, 'oocMode'),
        simDepth: safeOwn(s, 'simDepth'),
        simEveryTurns: safeOwn(s, 'simEveryTurns'),
        perspectiveMode: safeOwn(s, 'perspectiveMode'),
        providerMode: safeOwn(provider, 'mode'),
        bridgeMode: safeOwn(s, 'bridgeMode'),
      } : null,
      state: st,
      lastReport,
      lastGraph,
      simLastResult,
      simLastSkip,
      budget: s ? {
        tokenDay: safeOwn(s, 'tokenDay'),
        budgetStatus: safeOwn(s, 'budgetStatus'),
        simDailyLimit: safeOwn(s, 'simDailyLimit'),
        simDailyCount: safeOwn(s, 'simDailyCount'),
        simCostLimit: safeOwn(s, 'simCostLimit'),
      } : null,
      logSource,
      logs,
      scopedTrace: readScoped(),
    };
  }

  async function copyText(text) {
    const clip = typeof getClipboard === 'function'
      ? safeCall(getClipboard, null)
      : (() => { try { return globalThis.navigator?.clipboard; } catch { return null; } })();
    if (!clip || typeof clip.writeText !== 'function') {
      return { ok: false, code: 'no_clipboard' };
    }
    try {
      await clip.writeText(String(text ?? ''));
      return { ok: true, code: 'copied' };
    } catch (err) {
      const name = typeof err?.name === 'string' ? err.name : '';
      if (name === 'NotAllowedError' || name === 'SecurityError') {
        return { ok: false, code: 'denied' };
      }
      return { ok: false, code: 'failed' };
    }
  }

  function downloadJson(filename, text) {
    const doc = safeCall(getDocument, globalThis.document);
    const BlobCtor = safeCall(getBlobCtor, globalThis.Blob);
    const UrlApi = safeCall(getUrlApi, globalThis.URL);
    if (!doc?.createElement || typeof BlobCtor !== 'function' || typeof UrlApi?.createObjectURL !== 'function') {
      return { ok: false, code: 'unavailable' };
    }
    try {
      const blob = new BlobCtor([String(text ?? '')], { type: 'application/json' });
      const href = UrlApi.createObjectURL(blob);
      const a = doc.createElement('a');
      a.href = href;
      a.download = String(filename || 'world-engine-safe-export.json');
      a.click();
      if (typeof UrlApi.revokeObjectURL === 'function') {
        setTimeout(() => { try { UrlApi.revokeObjectURL(href); } catch { /* ignore */ } }, 5000);
      }
      return { ok: true, code: 'initiated' };
    } catch {
      return { ok: false, code: 'unavailable' };
    }
  }

  return {
    captureScope,
    isSameScope,
    nowMs,
    collectRawInput,
    readSafeTrace: () => readScoped()?.safeTrace || null,
    readScopedTrace: readScoped,
    copyText,
    downloadJson,
  };
}
