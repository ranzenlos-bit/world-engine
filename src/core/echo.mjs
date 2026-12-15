// src/core/echo.mjs
// 遇人/入地「零调用」局部场景回响：发言前在本地拼装在场角色动向与当前地点可见线索。
// 纯本地规则模块：0 次 API 调用，严禁引用 provider，严禁泄露未获知的秘密事实正文。

import { displayNameForViewers, maskSecretIdentitiesInText } from './delta.mjs';

export const SCENE_ECHO_ID = 'world-engine:scene-echo';
export const SCENE_ECHO_MARK = '【在场动态回响】';

export const ECHO_MODES = Object.freeze({
  compact: { maxChars: 2000, actors: 3, cues: 1, local: 1, arcs: 2, ripples: 2, macro: 2 },
  standard: { maxChars: 6000, actors: 6, cues: 2, local: 2, arcs: 3, ripples: 3, macro: 3 },
  detailed: { maxChars: 12000, actors: 8, cues: 2, local: 3, arcs: 4, ripples: 4, macro: 4 },
});

function cleanLine(s, limit = 70) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  return t.length > limit ? t.slice(0, limit) + '…' : t;
}

function matchRegion(regionStr, curRegion, placeName) {
  const r = String(regionStr || '').trim();
  if (!r) return false;
  if (curRegion && (r === curRegion || curRegion.includes(r) || r.includes(curRegion))) return true;
  if (placeName && (placeName.includes(r) || r.includes(placeName))) return true;
  return false;
}

/** 判定人物短期目标是否仍在有效期内：在场同伴超过 6 楼未刷新则衰减隐藏，离线角色放宽至 16 楼 */
export function isGoalFresh(actor, { currentFloor = null, isPresent = false } = {}) {
  if (!actor || !String(actor.goal || '').trim()) return false;
  if (!Number.isFinite(currentFloor)) return true;
  const gFloor = Number.isFinite(actor.goalUpdatedFloor)
    ? actor.goalUpdatedFloor
    : (Number.isFinite(actor.lastSimFloor) ? actor.lastSimFloor : null);
  if (gFloor === null) {
    // 若角色已在真实多楼层存档中出场过（有 lastSeenFloor）但 goal 从未带更新时间，在场时不再倒灌过期目标
    if (isPresent && Number.isFinite(actor.lastSeenFloor)) return false;
    return true;
  }
  return isPresent ? (currentFloor - gFloor) <= 6 : (currentFloor - gFloor) <= 16;
}

/** 判定两个地点是否属于同一物理场所或母场所/子房间关系（如 模拟测试馆 vs 二楼控制室） */
export function isSameScenePlace(focusPlace, candPlace) {
  if (!focusPlace || !candPlace) return false;
  if (focusPlace.id && candPlace.id && focusPlace.id === candPlace.id) return true;
  const stripVenue = name => {
    const parts = String(name || '').trim().split('·').map(x => x.trim()).filter(Boolean);
    if (!parts.length) return '';
    // 若首段是国家/大区（多于2段或纯大区如 卡塞尔学院·X），去掉首段保留核心场馆名
    return parts.length >= 2 ? parts.slice(parts.length >= 3 ? -2 : 1).join('·') : parts[0];
  };
  const va = stripVenue(focusPlace.name);
  const vb = stripVenue(candPlace.name);
  if (!va || !vb) return false;
  if (va === vb) return true;
  const shorter = va.length <= vb.length ? va : vb;
  const longer = va.length <= vb.length ? vb : va;
  return shorter.length >= 5 && (longer.startsWith(shorter) || longer.endsWith(shorter));
}

function isActorMentioned(actor, recentText, viewerIds) {
  if (!recentText || typeof recentText !== 'string') return false;
  const shown = displayNameForViewers(actor, viewerIds) || actor.name || '';
  const candidates = [];
  if (shown && shown.length >= 2) candidates.push(shown);
  if (shown === actor.name) {
    if (Array.isArray(actor.identities)) {
      for (const idObj of actor.identities) {
        if (!idObj?.name || idObj.name.length < 2) continue;
        const knownSet = new Set([actor.id, ...(Array.isArray(idObj.knownBy) ? idObj.knownBy : [])].filter(Boolean));
        const canSee = idObj.isPublic !== false || (viewerIds.length > 0 && viewerIds.every(v => knownSet.has(v)));
        if (canSee) candidates.push(idObj.name);
      }
    }
    if (Array.isArray(actor.aliases)) {
      for (const al of actor.aliases) {
        if (typeof al === 'string' && al.trim().length >= 2) candidates.push(al.trim());
      }
    }
  }
  return candidates.some(name => recentText.includes(name));
}

/**
 * 拼装当前在场 NPC 动向、外界风声与汇流暗线。
 * 当传入 mode（compact/standard/detailed）或 maxChars >= 1000 时，启用分渠道独立配额与演进人设按需注入；
 * 缺省调用保持 <=495 字/5 条总预算向后兼容。
 */
export function buildSceneEcho(state, options = {}) {
  if (!state || typeof state !== 'object') return '';
  const hasMode = Boolean(options.mode && ECHO_MODES[options.mode]);
  const explicitMax = Number(options.maxChars);
  const isExtended = hasMode || (Number.isFinite(explicitMax) && explicitMax >= 1000);

  const modeCfg = hasMode
    ? ECHO_MODES[options.mode]
    : (explicitMax >= 9000 ? ECHO_MODES.detailed : (explicitMax > 0 && explicitMax <= 2500 ? ECHO_MODES.compact : ECHO_MODES.standard));

  const maxChars = isExtended
    ? Math.max(400, Number.isFinite(explicitMax) && explicitMax > 0 ? explicitMax : modeCfg.maxChars)
    : Math.max(120, Number(options.maxChars) || 495);
  const maxItems = Math.max(1, Number(options.maxItems) || 5);
  const focusPlaceId = options.focusPlaceId || null;
  const userActorId = options.userActorId || null;
  const currentFloor = Number.isFinite(options.currentFloor) ? options.currentFloor : null;

  const npcIds = [...new Set(Array.isArray(options.presentActorIds) ? options.presentActorIds : [])]
    .filter(id => typeof id === 'string' && id && id !== userActorId);
  const npcSet = new Set(npcIds);
  const viewerIds = [...new Set([userActorId, ...npcIds].filter(Boolean))];

  const actorMap = new Map((state.actors || []).map(a => [a.id, a]));
  const placeMap = new Map((state.places || []).map(p => [p.id, p]));
  const factMap = new Map((state.facts || []).map(f => [f.id, f]));
  const grants = state.grants || [];
  const usedFactIds = new Set();

  const focusPlace = focusPlaceId ? (placeMap.get(focusPlaceId) || null) : null;
  const focusPlaceName = String(focusPlace?.name || '').trim();
  const curRegion = String(options.focusRegion || focusPlace?.region || '').trim()
    || (focusPlaceName ? focusPlaceName.split(/[·/\\\-—]/)[0].trim() : '');

  // 在扩展模式下，把近期文本提到但尚未到场的已知人物也纳入按需注入
  const recentText = typeof options.recentText === 'string' ? options.recentText : '';
  const mentionedIds = [];
  if (isExtended && recentText.trim()) {
    for (const actor of (state.actors || [])) {
      if (!actor || actor.alive === false || actor.id === userActorId || npcSet.has(actor.id)) continue;
      if (isActorMentioned(actor, recentText, viewerIds)) {
        mentionedIds.push(actor.id);
      }
    }
  }

  const actorLines = [];
  const localLines = [];
  const cueLines = [];
  const arcLines = [];
  const rippleLines = [];
  const macroLines = [];

  const totalCount = () => actorLines.length + localLines.length + cueLines.length + arcLines.length + rippleLines.length + macroLines.length;
  const canAddLegacy = () => !isExtended && totalCount() < maxItems;

  const goalCap = isExtended ? 120 : 36;
  const dynCap = 500;
  const grantCap = isExtended ? 180 : 64;
  const cueCap = isExtended ? 160 : 58;
  const localCap = isExtended ? 180 : 68;
  const arcCap = isExtended ? 180 : 60;
  const rippleCap = isExtended ? 180 : 74;
  const macroSummaryCap = isExtended ? 220 : 60;
  const macroOmenCap = isExtended ? 200 : 64;

  // 一、在场与提及人物状态及知情经历
  const appendActorLine = (aid, isMentionedOnly = false) => {
    const actor = actorMap.get(aid);
    if (!actor || actor.alive === false) return false;

    const actorGrants = [];
    for (let i = grants.length - 1; i >= 0; i--) {
      const g = grants[i];
      if (!g || g.actorId !== aid) continue;
      if (!['ACTOR', 'WITNESS', 'HEARSAY', 'RUMOR_FALSE'].includes(g.sourceType)) continue;
      const f = factMap.get(g.factId);
      if (!f || f.origin !== 'sim') continue;
      if (userActorId && f.entities?.[0] === userActorId) continue;
      actorGrants.push({ g, f });
      if (actorGrants.length >= (isExtended ? 2 : 1)) break;
    }

    const parts = [];
    if (isGoalFresh(actor, { currentFloor, isPresent: !isMentionedOnly })) {
      parts.push(`当前目标：${cleanLine(actor.goal, goalCap)}`);
    }
    if (isExtended && actor.dynamicProfile) {
      parts.push(`性格与状态演进：${cleanLine(actor.dynamicProfile, dynCap)}`);
    }
    for (const { g, f } of actorGrants) {
      usedFactIds.add(f.id);
      const rawText = ((g.sourceType === 'RUMOR_FALSE' || g.sourceType === 'HEARSAY') && g.distortedContent)
        ? g.distortedContent
        : f.content;
      const secretNote = f.isSecret ? '（仅本人知晓，可用神态/行为暗示勿说破）' : '';
      parts.push(`${cleanLine(rawText, grantCap)}${secretNote}`);
    }

    if (!parts.length) return false;
    const shownName = displayNameForViewers(actor, viewerIds) || actor.name;
    const tag = isMentionedOnly ? '（提及待衔接）' : '';
    actorLines.push(`- ${shownName}${tag}：${parts.join('；')}`);
    return true;
  };

  for (const aid of npcIds) {
    if (isExtended ? actorLines.length >= modeCfg.actors : !canAddLegacy()) break;
    appendActorLine(aid, false);
  }
  if (isExtended && mentionedIds.length) {
    let mAdded = 0;
    const mCap = options.mode === 'compact' ? 1 : 2;
    for (const aid of mentionedIds) {
      if (mAdded >= mCap) break;
      if (appendActorLine(aid, true)) mAdded++;
    }
  }

  // 二、当前地点可见公开动态与秘密留下的客观表面痕迹（支持母场所/子房间同场景识别）
  if (focusPlaceId && (isExtended ? localLines.length < modeCfg.local : canAddLegacy())) {
    const facts = state.facts || [];
    for (let i = facts.length - 1; i >= 0; i--) {
      if (isExtended ? localLines.length >= modeCfg.local : !canAddLegacy()) break;
      const f = facts[i];
      if (!f || f.origin !== 'sim') continue;
      const candPlace = f.placeId ? placeMap.get(f.placeId) : null;
      const samePlace = f.placeId === focusPlaceId || isSameScenePlace(focusPlace, candPlace);
      if (!samePlace) continue;
      if (userActorId && f.entities?.[0] === userActorId) continue;
      if (usedFactIds.has(f.id)) continue;

      if (!f.isSecret) {
        localLines.push(`- 现场动态：${cleanLine(f.content, localCap)}`);
        usedFactIds.add(f.id);
      } else if (typeof f.visibleClue === 'string' && f.visibleClue.trim()) {
        localLines.push(`- 可见痕迹：${cleanLine(f.visibleClue, localCap)}`);
        usedFactIds.add(f.id);
      }
    }
  }

  // 三、即将入场提示（Channel: encounter）
  const entryCues = Array.isArray(state.entryCues) ? state.entryCues : [];
  for (const cue of entryCues) {
    if (isExtended ? cueLines.length >= modeCfg.cues : !canAddLegacy()) break;
    if (!cue?.actorName || !cue?.intent) continue;
    if (cue.actorId && npcSet.has(cue.actorId)) continue;
    if (currentFloor !== null && Number.isFinite(cue.floor) && (currentFloor - cue.floor) > 6) continue;
    const cueActor = cue.actorId ? actorMap.get(cue.actorId) : null;
    const cueName = cueActor ? (displayNameForViewers(cueActor, viewerIds) || cue.actorName) : cue.actorName;
    cueLines.push(`- 即将入场提示（${cleanLine(cueName, 16)}）：${cleanLine(cue.intent, cueCap)}`);
  }

  // 四、在场/本地暗线 + 即将汇入主线的跨场景高潮伏笔
  const usedArcIds = new Set();
  const activeList = (state.arcs || []).filter(a => a && a.status === 'active' && a.nextHook);
  for (const arc of activeList) {
    if (isExtended ? arcLines.length >= modeCfg.arcs : !canAddLegacy()) break;
    const hitActor = Array.isArray(arc.actors) && arc.actors.some(id => npcSet.has(id));
    const hitPlace = focusPlaceId && Array.isArray(arc.places) && arc.places.some(pid => pid === focusPlaceId || isSameScenePlace(focusPlace, placeMap.get(pid)));
    if (!hitActor && !hitPlace) continue;
    const isClimax = Number(arc.stage) >= Math.max(2, (Number(arc.maxStage) || 4) - 1);
    const badge = isClimax ? '[即将汇入主线]' : '';
    arcLines.push(`- 暗线动向（${cleanLine(arc.title, 20)}${badge}）：${cleanLine(arc.nextHook, arcCap)}`);
    usedArcIds.add(arc.id);
  }

  // 五、近期可感知的外界风声（区域优先排序）
  const ripplesRaw = (Array.isArray(state.publicRipples) ? state.publicRipples : [])
    .filter(r => r && (currentFloor === null || !Number.isFinite(r.floor) || (currentFloor - r.floor) <= 15));
  const ripplesOrdered = isExtended
    ? [...ripplesRaw].reverse().sort((a, b) => {
        const ma = matchRegion(a?.region, curRegion, focusPlaceName) ? 1 : 0;
        const mb = matchRegion(b?.region, curRegion, focusPlaceName) ? 1 : 0;
        return mb - ma;
      })
    : [...ripplesRaw].reverse();

  const rippleCapCount = isExtended ? modeCfg.ripples : 2;
  for (const r of ripplesOrdered) {
    if (isExtended ? rippleLines.length >= rippleCapCount : (!canAddLegacy() || rippleLines.length >= 2)) break;
    const txt = cleanLine(r?.text ?? (typeof r === 'string' ? r : ''), rippleCap);
    if (!txt) continue;
    const regPrefix = (isExtended && r?.region) ? `[${cleanLine(r.region, 14)}] ` : '';
    rippleLines.push(`- 近期外界风声：${regPrefix}${txt}`);
  }

  // 六、宏观大世界局势（区域优先 + 对已解决暗线重合的满阶段宏观事件自动降权）
  const recentResolvedArcs = (state.arcs || []).filter(a =>
    a && a.status === 'resolved'
    && (currentFloor === null || !Number.isFinite(a.updatedFloor) || (currentFloor - a.updatedFloor) <= 8),
  );
  const isMacroShadowedByResolvedArc = ev => {
    if (!recentResolvedArcs.length) return false;
    if ((Number(ev?.stage) || 1) < (Number(ev?.maxStage) || 3)) return false;
    const evCjk = `${ev.title || ''} ${ev.summary || ''}`.replace(/[^\u4e00-\u9fa5]/g, '');
    if (evCjk.length < 3) return false;
    const bigrams = new Set();
    for (let i = 0; i < evCjk.length - 1; i++) bigrams.add(evCjk.slice(i, i + 2));
    return recentResolvedArcs.some(arc => {
      const arcText = `${arc.title || ''} ${arc.summary || ''}`;
      let hits = 0;
      for (const bg of bigrams) {
        if (arcText.includes(bg)) hits++;
        if (hits >= 3) return true;
      }
      return false;
    });
  };
  const macroEventsRaw = (Array.isArray(state.macroWorld?.events) ? state.macroWorld.events : [])
    .filter(ev => ev && (!ev.status || ev.status === 'active'));
  const macroOrdered = isExtended
    ? [...macroEventsRaw].sort((a, b) => {
        const sa = isMacroShadowedByResolvedArc(a) ? 0 : 1;
        const sb = isMacroShadowedByResolvedArc(b) ? 0 : 1;
        if (sa !== sb) return sb - sa;
        const ma = matchRegion(a?.region, curRegion, focusPlaceName) ? 1 : 0;
        const mb = matchRegion(b?.region, curRegion, focusPlaceName) ? 1 : 0;
        return mb - ma;
      })
    : macroEventsRaw;

  const macroCapCount = isExtended ? modeCfg.macro : 2;
  for (const ev of macroOrdered) {
    if (isExtended ? macroLines.length >= macroCapCount : (!canAddLegacy() || macroLines.length >= 2)) break;
    const stageNum = Number(ev.stage) || 1;
    const maxStageNum = Number(ev.maxStage) || 3;
    const nearDeadline = isExtended && stageNum >= Math.max(2, maxStageNum - 1);
    const deadlineBadge = nearDeadline ? '[临近节点]' : '';
    if (ev.isPublic !== false) {
      const deadlineSrc = ev.deadlineHint || '';
      const deadlineText = (nearDeadline && deadlineSrc) ? `（趋势：${cleanLine(deadlineSrc, 60)}）` : '';
      macroLines.push(`- 宏观风向（${cleanLine(ev.title, 20)}${deadlineBadge}）：${cleanLine(ev.summary, macroSummaryCap)}${deadlineText}`);
    } else if (ev.publicOmen) {
      macroLines.push(`- 宏观异常征兆${deadlineBadge}：${cleanLine(ev.publicOmen, macroOmenCap)}`);
    }
  }
  if (!macroLines.length && (isExtended || canAddLegacy()) && Array.isArray(state.macroWorld?.chronicle) && state.macroWorld.chronicle.length) {
    const lastChron = state.macroWorld.chronicle[state.macroWorld.chronicle.length - 1];
    if (lastChron?.isPublic===true && lastChron.outcome && (currentFloor === null || !Number.isFinite(lastChron.floor) || (currentFloor - lastChron.floor) <= 12)) {
      macroLines.push(`- ${cleanLine(lastChron.outcome, isExtended ? 180 : 68)}`);
    }
  }

  // 补一条最逼近高潮的跨场景暗线
  const canFillClimax = isExtended ? arcLines.length < modeCfg.arcs : canAddLegacy();
  if (canFillClimax) {
    const climaxCandidates = activeList
      .filter(a => !usedArcIds.has(a.id))
      .sort((a, b) => ((Number(b.stage) || 1) / (Number(b.maxStage) || 4)) - ((Number(a.stage) || 1) / (Number(a.maxStage) || 4)));
    for (const arc of climaxCandidates) {
      if (isExtended ? arcLines.length >= modeCfg.arcs : !canAddLegacy()) break;
      const isClimax = Number(arc.stage) >= Math.max(2, (Number(arc.maxStage) || 4) - 1);
      const badge = isClimax ? '[即将汇入主线]' : '';
      arcLines.push(`- 暗线动向（${cleanLine(arc.title, 20)}${badge}）：${cleanLine(arc.nextHook, arcCap)}`);
      if (!isExtended) break;
    }
  }

  const lines = [...actorLines, ...localLines, ...cueLines, ...arcLines, ...rippleLines, ...macroLines]
    .map(line => maskSecretIdentitiesInText(state, line, viewerIds));
  if (!lines.length) return '';
  const guide = isExtended
    ? '（幕后同步参考｜优先级：在场人物演进与现场动态 > 暗线与风声 > 宏观趋势；请在环境细节、闲谈、通讯或平行视角中自然承接1-2条外界动向，勿另编矛盾版本，未获知秘密勿直接说破）'
    : '（已发生的幕后实况：请优先借环境细节、旁人闲谈、通讯传闻或平行视角自然带出至少1条外界风声/伏笔，勿另编矛盾版本，未获知秘密勿直接说破）';
  let out = `${SCENE_ECHO_MARK}${guide}\n${lines.join('\n')}`;
  if (out.length > maxChars) {
    out = out.slice(0, Math.max(0, maxChars - 1)) + '…';
  }
  return out;
}

/**
 * 把「在场动态回响」插到最后一条用户输入之前（幂等）。
 * 返回 true 表示有插入或更新。
 */
export function injectSceneEcho(chat, echoText) {
  if (!Array.isArray(chat)) return false;

  for (let i = chat.length - 1; i >= 0; i--) {
    const m = chat[i];
    if (m && m.is_system && (m.name === SCENE_ECHO_ID || String(m.mes || '').startsWith(SCENE_ECHO_MARK))) {
      chat.splice(i, 1);
    }
  }
  const text = String(echoText || '').trim();
  if (!text) return false;

  let insertAt = -1;
  for (let i = chat.length - 1; i >= 0; i--) {
    if (chat[i]?.is_user) { insertAt = i; break; }
  }
  if (insertAt < 0) insertAt = chat.length;
  chat.splice(insertAt, 0, { is_system: true, mes: text, name: SCENE_ECHO_ID });
  return true;
}
