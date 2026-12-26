// Application coordinator for Stage 02 "世界期望" editing & optional AI sorting (CAT-08302-04-R1).
// Strict layering: depends ONLY on ../contracts/expect-edit.mjs and ../domain/expect-edit.mjs.
// Zero browser, DOM, host, network, or save-layer globals.
import {
  EXPECT_SORT_PURPOSE,
  EXPECT_CHANNELS,
  MAX_RAW_INPUT,
} from '../contracts/expect-edit.mjs';
import {
  normalizeExpectStore,
  buildSortPrompt,
  parseSortReply,
  initialDraftItems,
  applyManualEdit,
  adoptDraftItems,
} from '../domain/expect-edit.mjs';

export function createExpectEdit({ host, ui }) {
  let gen = 0;
  let inputVersion = 0;
  let channelVersion = 0;
  let mode = 'smart'; // default: smart sorting UI, zero requests until explicit confirm
  let channel = '';   // NEVER defaults to a paid channel
  let rawInput = '';
  let manualKind = 'goal';
  let manualText = '';
  let armed = null;   // { gen, ...scope, inputVersion, channel, channelVersion, routeCode, baseRev, prompt }
  let draft = null;   // { gen, ...scope, inputVersion, channel, channelVersion, routeCode, baseRev, items, ambiguities, dropped, diff }
  let inFlight = null; // { gen, controller }
  let renderToken = null;

  const isScopeLive = token => Boolean(token && token.gen === gen && host.isSameScope(token));

  function clearTransient(status = '') {
    if (inFlight) {
      try { inFlight.controller.abort(); } catch { /* ignore */ }
      inFlight = null;
    }
    armed = null;
    draft = null;
    ui?.clearTransient?.(status);
  }

  // A host can replace the active account or branch before emitting CHAT_CHANGED.
  // Discard old form values before a refresh can bind them to the new visit.
  function dropStaleForm() {
    if (!renderToken || !host.isCurrentVisit || host.isCurrentVisit(renderToken)) return false;
    invalidate('chat-changed');
    return true;
  }

  function refresh() {
    if (dropStaleForm()) return;
    const store = normalizeExpectStore(host.readExpectations());
    renderToken = host.captureScope(gen);
    ui?.render({
      mode,
      channel,
      rawInput,
      manualKind,
      manualText,
      items: store.items,
      rev: store.rev,
      armed: Boolean(armed),
      sending: Boolean(inFlight),
      draft,
      renderToken,
    });
  }

  function invalidate(reason = 'switch') {
    gen++;
    inputVersion++;
    channelVersion++;
    rawInput = '';
    manualKind = 'goal';
    manualText = '';
    renderToken = null;
    clearTransient(reason === 'chat-changed' ? '' : '当前会话已变化，已丢弃草稿');
    refresh();
  }

  function setMode(nextMode) {
    if (nextMode !== 'smart' && nextMode !== 'manual') return mode;
    mode = nextMode;
    gen++;
    channelVersion++;
    clearTransient('');
    refresh();
    return mode;
  }

  function setChannel(nextChannel) {
    const val = EXPECT_CHANNELS.includes(nextChannel) ? nextChannel : '';
    if (val === channel) return channel;
    channel = val;
    gen++;
    channelVersion++;
    // Invalidate any armed preview, in-flight request, or visible draft tied to the old channel.
    // Covers side -> main before reply, after reply, and side -> main -> side.
    clearTransient(channel ? '通道已切换，旧预览与草稿已失效，请重新预览费用与外发内容。' : '尚未选择整理通道，旧预览与草稿已失效，不会发送请求。');
    refresh();
    return channel;
  }

  function setRawInput(nextText) {
    if (dropStaleForm()) return rawInput;
    const val = typeof nextText === 'string' ? nextText : '';
    if (val === rawInput) return rawInput;
    rawInput = val;
    inputVersion++;
    armed = null;
    draft = null;
    ui?.clearPreview?.();
    refresh();
    return rawInput;
  }

  function setManualDraft(kind, text) {
    if (dropStaleForm()) return;
    if (kind !== undefined) manualKind = kind === 'preference' || kind === 'boundary' ? kind : 'goal';
    if (text !== undefined) manualText = typeof text === 'string' ? text : '';
  }

  function cancel() {
    const hadFlight = Boolean(inFlight);
    const hadArmed = Boolean(armed);
    const hadDraft = Boolean(draft);
    gen++;
    channelVersion++;
    clearTransient(
      hadFlight
        ? '已取消。未发出的预留将释放；已发出的请求仍按原账结算，不会自动重发。'
        : (hadArmed || hadDraft ? '已取消当前整理草稿，原设置未改动。' : '')
    );
    refresh();
    return { cancelled: hadFlight || hadArmed || hadDraft };
  }

  function previewSort() {
    if (dropStaleForm()) return { ok: false, reason: 'stale' };
    if (inFlight) {
      ui?.setStatus?.('当前有整理请求正在进行，请先等待或取消。');
      return { ok: false, reason: 'in-flight' };
    }
    armed = null;
    draft = null;
    ui?.clearPreview?.();
    ui?.clearDraft?.();

    const text = rawInput.trim();
    if (!text) {
      ui?.setStatus?.('请先输入想整理的期望内容，也可以直接切换到手动分类。');
      refresh();
      return { ok: false, reason: 'empty-input' };
    }
    if (text.length > MAX_RAW_INPUT) {
      ui?.setStatus?.(`输入过长（上限 ${MAX_RAW_INPUT} 字），未预览。`);
      refresh();
      return { ok: false, reason: 'too-long' };
    }
    if (channel !== 'side' && channel !== 'main') {
      ui?.setStatus?.('请先明确选择整理通道（副 API 或主 API）。未选择前不会发送，仍可手动填写。');
      refresh();
      return { ok: false, reason: 'no-channel' };
    }

    const prompt = buildSortPrompt(text);
    if (!prompt) {
      ui?.setStatus?.('输入包含不允许的标签或控制字符，未预览。');
      refresh();
      return { ok: false, reason: 'invalid-input' };
    }

    const route = host.inspectRoute(channel, prompt);
    if (!route || !route.code) {
      ui?.setStatus?.('所选通道当前不可用或无法核对，不会发送，保留手动填写。');
      refresh();
      return { ok: false, reason: 'route-unavailable' };
    }

    const scope = host.captureScope(gen);
    if (!scope) {
      ui?.setStatus?.('当前没有可用聊天，未预览。');
      refresh();
      return { ok: false, reason: 'no-scope' };
    }

    ui?.showPreview?.({
      prompt,
      channelLabel: route.label,
      costLabel: route.costLabel,
      blocked: Boolean(route.blocked),
    });

    if (route.blocked) {
      ui?.setStatus?.(route.blockedReason || '当前价格未知且已开启金额限额，无法发送；保留手动填写。');
      refresh();
      return { ok: false, reason: 'budget-blocked', route };
    }

    armed = {
      ...scope,
      baseItems: normalizeExpectStore(host.readExpectations()).items,
      purpose: EXPECT_SORT_PURPOSE,
      inputVersion,
      channel,
      channelVersion,
      routeCode: route.code,
      prompt,
    };
    ui?.setStatus?.('尚未发送。核对上方外发内容、通道与费用估算后，再点击“确认发送整理”。');
    refresh();
    return { ok: true, prompt, route };
  }

  // Some hosts restore older metadata in place without increasing its revision.
  const sameBase = (ticket, store) => store.rev === ticket.baseRev &&
    JSON.stringify(store.items) === JSON.stringify(ticket.baseItems);

  async function sendSort() {
    if (dropStaleForm()) return { ok: false, reason: 'stale' };
    if (inFlight) {
      return { ok: false, reason: 'in-flight' };
    }
    const ticket = armed;
    if (!ticket) {
      ui?.setStatus?.('请先完成预览并确认外发内容。');
      return { ok: false, reason: 'not-armed' };
    }
    armed = null;

    const currentRoute = host.inspectRoute(ticket.channel, ticket.prompt);
    const liveStore = normalizeExpectStore(host.readExpectations());
    if (
      !isScopeLive(ticket) ||
      ticket.inputVersion !== inputVersion ||
      ticket.channel !== channel ||
      ticket.channelVersion !== channelVersion ||
      !currentRoute ||
      currentRoute.blocked ||
      currentRoute.code !== ticket.routeCode ||
      !sameBase(ticket, liveStore)
    ) {
      ui?.clearPreview?.();
      ui?.clearDraft?.();
      ui?.setStatus?.('输入、通道、预算或存档已变化，未发送。请重新预览。');
      refresh();
      return { ok: false, reason: 'stale' };
    }

    const controller = new AbortController();
    const flight = { gen: ticket.gen, controller };
    inFlight = flight;
    ui?.setStatus?.('正在整理，取消后不会自动重发…');
    refresh();

    const valid = () =>
      inFlight === flight &&
      isScopeLive(ticket) &&
      ticket.inputVersion === inputVersion &&
      ticket.channel === channel &&
      ticket.channelVersion === channelVersion &&
      (() => {
        const r = host.inspectRoute(ticket.channel, ticket.prompt);
        return Boolean(r && !r.blocked && r.code === ticket.routeCode);
      })() &&
      sameBase(ticket, normalizeExpectStore(host.readExpectations()));

    try {
      const outcome = await host.runSort({
        channel: ticket.channel,
        prompt: ticket.prompt,
        purpose: EXPECT_SORT_PURPOSE,
        valid,
        signal: controller.signal,
      });

      const postRoute = host.inspectRoute(ticket.channel, ticket.prompt);
      const postStore = normalizeExpectStore(host.readExpectations());
      const stillCurrent =
        inFlight === flight &&
        isScopeLive(ticket) &&
        ticket.inputVersion === inputVersion &&
        ticket.channel === channel &&
        ticket.channelVersion === channelVersion &&
        postRoute &&
        !postRoute.blocked &&
        postRoute.code === ticket.routeCode &&
        sameBase(ticket, postStore);

      // Never let a stale/late reply overwrite a newer draft or clear newer UI.
      if (!stillCurrent) {
        return { ok: false, reason: 'stale-reply' };
      }

      if (!outcome || !outcome.ok) {
        const msg = outcome?.error || '整理请求未完成，未改动原设置，不会自动重试。';
        ui?.setStatus?.(msg);
        return { ok: false, reason: outcome?.code || 'request-failed', error: msg };
      }

      const parsed = parseSortReply(outcome.text, postStore);
      if (!parsed.ok) {
        ui?.setStatus?.(`回包校验未通过（${parsed.reason}），未改动原设置。`);
        return { ok: false, reason: 'invalid-reply', error: parsed.reason };
      }

      const items = initialDraftItems(postStore, parsed);
      draft = {
        ...ticket, items,
        base: postStore,
        preferences: postStore.items.filter(x => x.kind === 'preference'),
        ambiguities: parsed.ambiguities,
        dropped: parsed.dropped,
      };
      reviewDraft(items, draft);
      ui?.showDraft?.(draft);
      ui?.setStatus?.(
        parsed.ambiguities.length
          ? '已生成草稿，存在需手动确认的冲突或歧义；确认采用前不会写入存档。'
          : '已生成可编辑草稿，确认采用前不会写入存档。'
      );
      return { ok: true, draft };
    } catch (err) {
      if (inFlight === flight) {
        const msg = err?.message || '整理请求异常，未改动原设置。';
        ui?.setStatus?.(msg);
      }
      return { ok: false, reason: 'exception' };
    } finally {
      if (inFlight === flight) {
        inFlight = null;
        refresh();
      }
    }
  }

  function reviewDraft(items, expected) {
    if (dropStaleForm()) return null;
    if (!draft || draft !== expected || !Array.isArray(items)) return null;
    draft.items = items.map(row => ({ ...row }));
    const plan = adoptDraftItems(draft.base, draft.items);
    draft.diff = plan.diff;
    draft.error = plan.reason || '';
    return {diff: draft.diff, error: draft.error};
  }

  function adoptDraft(editedItems = null, { expected } = {}) {
    if (dropStaleForm()) return { ok: false, reason: 'stale-draft' };
    if (inFlight) return { ok: false, reason: 'in-flight' };
    if (!draft) {
      ui?.setStatus?.('当前没有可采用的整理草稿。');
      return { ok: false, reason: 'no-draft' };
    }
    if (expected && expected !== draft) return {ok:false, reason:'stale-draft'};
    const token = draft;
    const liveStore = normalizeExpectStore(host.readExpectations());
    const liveRoute = host.inspectRoute(token.channel, token.prompt);
    if (
      !isScopeLive(token) ||
      token.inputVersion !== inputVersion ||
      token.channel !== channel ||
      token.channelVersion !== channelVersion ||
      !liveRoute ||
      liveRoute.blocked ||
      liveRoute.code !== token.routeCode ||
      !sameBase(token, liveStore)
    ) {
      draft = null;
      ui?.clearTransient?.('通道、路由、输入或存档已变化，原草稿已作废，未覆盖新设置。');
      refresh();
      return { ok: false, reason: 'stale-draft' };
    }

    const chosen = Array.isArray(editedItems) ? editedItems : token.items;
    const adopted = adoptDraftItems(liveStore, chosen);
    if (!adopted.ok) {
      ui?.setStatus?.(`无法采用草稿：${adopted.reason}`);
      return adopted;
    }

    const published = host.publishExpectations(token, adopted.store);
    if (!published) {
      ui?.setStatus?.('保存失败，已保留原有期望设置。');
      return { ok: false, reason: 'save-failed' };
    }

    draft = null;
    renderToken = null;
    ui?.clearTransient?.('已采用并更新本档期望设置。');
    refresh();
    return { ok: true, store: adopted.store };
  }

  function manualCommit(action, expectedToken = null) {
    if (dropStaleForm()) return { ok: false, reason: 'stale-token' };
    if (expectedToken !== null && expectedToken !== undefined) {
      if (!isScopeLive(expectedToken)) {
        ui?.setStatus?.('当前档或页面已变化，旧操作已忽略。');
        return { ok: false, reason: 'stale-token' };
      }
      const liveStore = normalizeExpectStore(host.readExpectations());
      if (expectedToken.baseItems ? !sameBase(expectedToken, liveStore) : liveStore.rev !== expectedToken.baseRev) {
        ui?.setStatus?.('期望设置已更新，旧按钮操作已忽略。');
        refresh();
        return { ok: false, reason: 'stale-rev' };
      }
    } else if (renderToken && !isScopeLive(renderToken)) {
      invalidate('stale-render');
      return { ok: false, reason: 'stale-render' };
    }

    const scope = expectedToken ? expectedToken : host.captureScope(gen);
    if (!scope) {
      ui?.setStatus?.('当前没有可用聊天，未保存。');
      return { ok: false, reason: 'no-scope' };
    }
    const liveStore = normalizeExpectStore(host.readExpectations());
    if (liveStore.rev !== scope.baseRev) {
      ui?.setStatus?.('期望设置已变化，请重试。');
      refresh();
      return { ok: false, reason: 'stale-rev' };
    }
    const next = applyManualEdit(liveStore, action);
    if (!next.ok) {
      ui?.setStatus?.(next.reason);
      return next;
    }
    const published = host.publishExpectations(scope, next.store);
    if (!published) {
      ui?.setStatus?.('保存失败，已保留原有期望设置。');
      return { ok: false, reason: 'save-failed' };
    }
    renderToken = null;
    if (action.type === 'add') manualText = '';
    armed = null;
    draft = null;
    ui?.clearPreview?.();
    ui?.setStatus?.(action.type === 'remove' ? '已移除该条期望。' : '已保存本条期望。');
    refresh();
    return { ok: true, store: next.store };
  }

  return {
    setMode,
    setChannel,
    setRawInput,
    setManualDraft,
    previewSort,
    sendSort,
    adoptDraft,
    reviewDraft,
    manualAdd: (kind, text, expectedToken = null) => manualCommit({ type: 'add', kind, text }, expectedToken),
    manualUpdate: (id, kind, text, expectedToken = null) => manualCommit({ type: 'update', id, kind, text }, expectedToken),
    manualRemove: (id, expectedToken = null) => manualCommit({ type: 'remove', id }, expectedToken),
    cancel,
    invalidate,
    refresh,
    getState: () => ({
      gen,
      mode,
      channel,
      channelVersion,
      rawInput,
      manualKind,
      manualText,
      inputVersion,
      armed: Boolean(armed),
      sending: Boolean(inFlight),
      hasDraft: Boolean(draft),
      draft,
    }),
  };
}

export { normalizeExpectStore };
