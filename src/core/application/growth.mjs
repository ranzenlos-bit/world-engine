// Application orchestration for tracked long-term character growth,
// rollback/withdrawal, slot contention, and private prompt notes (CAT-08205).
import {
  validateGrowthProposal,
  validateGoalProposal,
  validateEventGrowthClaim,
  screenGrowthExtras,
  resolveSlotContention,
  existingSlotKeys,
  extractSlotKey,
  hasSupernaturalPermission,
} from '../domain/growth.mjs';
import {
  isExpiredOrStaleFact,
  selectRelevantMilestones,
  tokensOverlap,
} from '../domain/growth-evidence.mjs';
import { supports } from '../domain/causes.mjs';


export const MAX_GROWTH_ENTRIES = 8;
export const MAX_RENDERED_ITEMS = 6;
export const MAX_RENDERED_CHARS = 360;
const MAX_GOAL_HISTORY = 8;

const TIER_LABEL = {
  belief: '长期信念',
  habit: '习惯',
  interest: '兴趣',
  wish: '愿望',
  reaction: '当下反应',
};
const WISH_STATUS_LABEL = {
  active: '未实现',
  fading: '已淡化',
  released: '已放下',
  integrated: '已融入新事',
};

function findUniqueActor(state, name) {
  const hits = (state?.actors || []).filter(a => a && a.name === name);
  return hits.length === 1 ? hits[0] : null;
}

function isEntryExpired(entry, state, world) {
  if (!entry || entry.tier !== 'reaction') return false;
  if (entry.expiresOnDay != null && Number.isSafeInteger(state?.clock?.day)) {
    return state.clock.day >= entry.expiresOnDay;
  }
  return false;
}

/**
 * Re-renders `actor.dynamicProfile` deterministically from active, non-expired
 * tracked growth entries (plus untouched `legacyBase` if still valid and enabled).
 */
export function renderGrowthProfile(actor, state, _floor = null, world = '当前世界') {
  if (!actor || typeof actor !== 'object') return '';
  const g = actor.growth;
  if (!g || typeof g !== 'object') return String(actor.dynamicProfile || '');

  const rows = [];
  let maxFloor = -1;
  if (!g.disabled && typeof g.legacyBase === 'string' && g.legacyBase.trim()) {
    rows.push(g.legacyBase.trim());
    if (Number.isSafeInteger(g.legacyFloor) && g.legacyFloor > maxFloor) maxFloor = g.legacyFloor;
  }

  const active = (Array.isArray(g.entries) ? g.entries : [])
    .filter(e => e && e.active !== false && e.text && !isEntryExpired(e, state, world))
    .slice(-MAX_RENDERED_ITEMS);

  for (const e of active) {
    const label = TIER_LABEL[e.tier] || '状态';
    const wishTag = e.tier === 'wish' && e.status && WISH_STATUS_LABEL[e.status]
      ? `·${WISH_STATUS_LABEL[e.status]}`
      : '';
    rows.push(`【${label}${wishTag}】${e.text}`);
    if (Number.isSafeInteger(e.floor) && e.floor > maxFloor) maxFloor = e.floor;
  }

  if (!rows.length) {
    delete actor.dynamicProfile;
    delete actor.dynamicProfileFloor;
    return '';
  }

  let out = rows.join('；');
  if (out.length > MAX_RENDERED_CHARS) {
    out = out.slice(0, MAX_RENDERED_CHARS - 1) + '…';
  }
  actor.dynamicProfile = out;
  if (maxFloor >= 0) actor.dynamicProfileFloor = maxFloor;
  else delete actor.dynamicProfileFloor;
  return out;
}

function ensureGrowthStore(actor) {
  if (!actor.growth || typeof actor.growth !== 'object') {
    const hasLegacy = typeof actor.dynamicProfile === 'string' && actor.dynamicProfile.trim().length > 0;
    actor.growth = {
      entries: [],
      legacyBase: hasLegacy ? actor.dynamicProfile.trim() : null,
      legacyFloor: hasLegacy && Number.isSafeInteger(actor.dynamicProfileFloor) ? actor.dynamicProfileFloor : null,
      droppedThrough: null,
      disabled: false,
    };
  }
  if (!Array.isArray(actor.growth.entries)) actor.growth.entries = [];
  return actor.growth;
}

/**
 * Applies a validated tracked growth record to `actor`, deduplicating paraphrases
 * on the same `topicKey` + `tier`, capping total entries, and re-rendering `dynamicProfile`.
 */
export function applyTrackedGrowth(actor, record, { state, floor = null, world = '当前世界' } = {}) {
  if (!actor || !record?.cleanedText) return false;
  const g = ensureGrowthStore(actor);
  const effectiveFloor = Number.isSafeInteger(floor) ? floor : (Number.isSafeInteger(state?.clock?.day) ? state.clock.day : 0);
  const items = Array.isArray(record.entries) && record.entries.length
    ? record.entries
    : [{
        text: record.cleanedText,
        tier: record.tier || 'reaction',
        status: record.status || 'active',
        topicKey: record.topicKey || record.cleanedText.slice(0, 24),
        expiresOnDay: record.expiresOnDay ?? null,
      }];

  for (const item of items) {
    const id = `gr_${effectiveFloor}_${item.tier}_${item.topicKey || 'item'}`.slice(0, 64);
    const itemGroups = Array.isArray(item.causeGroups) && item.causeGroups.length
      ? item.causeGroups
      : (record.causeGroups || [[]]);
    const existing = g.entries.find(e => {
      if (!e || e.active === false || !e.topicKey || !item.topicKey || e.tier !== item.tier) return false;
      if (e.topicKey === item.topicKey) return true;
      const minLen = Math.min(e.topicKey.length, item.topicKey.length);
      return minLen >= 4 && (e.topicKey.startsWith(item.topicKey) || item.topicKey.startsWith(e.topicKey));
    });
    if (existing) {
      if (Number.isSafeInteger(existing.floor) && existing.floor !== effectiveFloor) {
        const snap = {
          text: existing.text,
          tier: existing.tier,
          status: existing.status,
          topicKey: existing.topicKey,
          floor: existing.floor,
          world: existing.world,
          causeGroups: existing.causeGroups,
          ...(existing.expiresOnDay != null ? { expiresOnDay: existing.expiresOnDay } : {}),
          ...(existing.fromIds?.length ? { fromIds: existing.fromIds } : {}),
        };
        const prevHist = Array.isArray(existing.history) ? existing.history : [];
        existing.history = [...prevHist, snap].slice(-4);
      }
      existing.text = item.text;
      existing.status = item.status || existing.status;
      existing.floor = effectiveFloor;
      existing.causeGroups = itemGroups;
      if (item.expiresOnDay != null) existing.expiresOnDay = item.expiresOnDay;
      else delete existing.expiresOnDay;
      if (world) existing.world = world;
      continue;
    }

    // Track lineage ONLY for semantically related prior active wishes/interests.
    const fromIds = [];
    if (item.tier === 'wish' && item.status === 'integrated') {
      for (const prev of g.entries) {
        if (prev?.active !== false && (prev.tier === 'wish' || prev.tier === 'interest') && prev.id &&
            tokensOverlap(item.text, prev.text, actor)) {
          fromIds.push(prev.id);
        }
      }
    }

    g.entries.push({
      id,
      text: item.text,
      tier: item.tier,
      status: item.status || 'active',
      topicKey: item.topicKey || '',
      floor: effectiveFloor,
      world: world || '当前世界',
      causeGroups: itemGroups,
      ...(item.expiresOnDay != null ? { expiresOnDay: item.expiresOnDay } : {}),
      ...(fromIds.length ? { fromIds } : {}),
      active: true,
    });
  }

  // Enforce bounded entry count: drop expired reactions first, then oldest reaction, then oldest entry.
  while (g.entries.length > MAX_GROWTH_ENTRIES) {
    let dropIdx = g.entries.findIndex(e => isEntryExpired(e, state, world));
    if (dropIdx < 0) dropIdx = g.entries.findIndex(e => e.tier === 'reaction');
    if (dropIdx < 0) dropIdx = 0;
    const [evicted] = g.entries.splice(dropIdx, 1);
    if (evicted && !isEntryExpired(evicted, state, world) && Number.isSafeInteger(evicted.floor)) {
      g.droppedThrough = Math.max(g.droppedThrough ?? -1, evicted.floor);
    }
  }

  g.disabled = false;
  renderGrowthProfile(actor, state, effectiveFloor, world);
  return true;
}

export function recordGoalHistory(actor, floor, priorGoal) {
  if (!actor || !Number.isSafeInteger(floor)) return;
  const hist = Array.isArray(actor.goalHistory) ? actor.goalHistory : [];
  if (hist.at(-1)?.floor === floor) return;
  hist.push({ floor, prior: priorGoal ?? null, priorFloor: actor.goalUpdatedFloor ?? null });
  actor.goalHistory = hist.slice(-MAX_GOAL_HISTORY);
}

function hasStrictlyEarlierSupport(entry, state, floor, withdrawn) {
  const facts = new Map((state.facts || []).map(f => [f.id, f]));
  return supports({ origin: 'sim', causeGroups: entry.causeGroups }).some(g =>
    g.length > 0 && g.every(id => {
      if (withdrawn.has(id)) return false;
      const f = facts.get(id);
      return f && Number.isSafeInteger(f.floor) && f.floor < floor &&
        !f.retracted && !f.isFalse && !f.pendingHistory;
    })
  );
}

/**
 * Rolls back tracked growth entries, restores/clears goals, and safely disables
 * suspect un-sourced or overflowed legacy `dynamicProfile` descriptions without
 * guessing provenance from prose or deleting provable facts.
 */
export function withdrawGrowth(state, {
  hit,
  withdrawn = new Set(),
  keepHere = new Set(),
  floor,
  tail = false,
  timeOnly = false,
  refresh = false,
  legacyOverflow = new Map(),
  legacyMatchedHistory = new Set(),
  legacyLaterChange = new Set(),
} = {}) {
  let touched = false;
  let limited = false;
  if (timeOnly || !state?.actors?.length) return { touched, limited };

  const factById = new Map((state.facts || []).filter(Boolean).map(f => [f.id, f]));
  const liveFactIds = new Set(
    (state.facts || [])
      .filter(f => f && !f.retracted && !f.isFalse && !f.pendingHistory)
      .map(f => f.id)
  );
  const filterSurvivingGroups = rawGroups =>
    (Array.isArray(rawGroups) ? rawGroups : []).filter(grp =>
      Array.isArray(grp) && grp.length > 0 && grp.every(id => {
        if (withdrawn.has(id) || !liveFactIds.has(id)) return false;
        const f = factById.get(id);
        return !hit(f?.floor) || keepHere.has(id);
      })
    );

  for (const actor of state.actors) {
    if (!actor) continue;

    // 1. Restore/clear goal history when its floor is withdrawn.
    // Single-floor withdrawal of an earlier floor must NOT wipe later independent goals!
    if (Array.isArray(actor.goalHistory) && actor.goalHistory.length) {
      const idx = actor.goalHistory.findIndex(x => hit(x.floor));
      if (idx >= 0) {
        if (tail) {
          const prev = actor.goalHistory[idx];
          if (prev.prior == null) delete actor.goal;
          else actor.goal = prev.prior;
          if (prev.priorFloor == null) delete actor.goalUpdatedFloor;
          else actor.goalUpdatedFloor = prev.priorFloor;
          actor.goalHistory = actor.goalHistory.slice(0, idx);
          touched = true;
        } else {
          const remaining = [];
          let carryPrior = null;
          let carryFloor = null;
          let hasCarry = false;
          for (const h of actor.goalHistory) {
            if (hit(h.floor)) {
              if (!hasCarry) { carryPrior = h.prior ?? null; carryFloor = h.priorFloor ?? null; hasCarry = true; }
              continue;
            }
            if (hasCarry) {
              remaining.push({ ...h, prior: carryPrior, priorFloor: carryFloor });
              hasCarry = false;
            } else {
              remaining.push(h);
            }
          }
          actor.goalHistory = remaining;
          if (hasCarry) {
            // The withdrawn floor was the latest goal entry -> restore prior!
            if (carryPrior == null) delete actor.goal;
            else actor.goal = carryPrior;
            if (carryFloor == null) delete actor.goalUpdatedFloor;
            else actor.goalUpdatedFloor = carryFloor;
          } else if (remaining.length) {
            const last = remaining.at(-1);
            if (Object.hasOwn(last, 'goal')) {
              if (last.goal == null) delete actor.goal;
              else actor.goal = last.goal;
              if (Number.isSafeInteger(last.floor)) actor.goalUpdatedFloor = last.floor;
            }
          }
          touched = true;
        }
      }
    } else if (hit(actor.goalUpdatedFloor)) {
      delete actor.goal;
      delete actor.goalUpdatedFloor;
      touched = true;
    }

    // 2. Tracked growth rollback (preserves later independent entries & restores entry.history snapshots!).
    if (actor.growth && typeof actor.growth === 'object') {
      const g = actor.growth;
      if (Number.isSafeInteger(g.droppedThrough) && floor <= g.droppedThrough) {
        limited = true;
      }

      const beforeLen = (g.entries || []).length;
      const droppedIds = new Set();
      const kept = [];
      for (const e of g.entries || []) {
        if (!e) continue;
        const rawGroups = Array.isArray(e.causeGroups) ? e.causeGroups : [];
        const survivingGroups = filterSurvivingGroups(rawGroups);
        const dropByFloor = hit(e.floor) && (tail || refresh || !hasStrictlyEarlierSupport(e, state, floor, withdrawn));
        if (dropByFloor || !survivingGroups.length) {
          // Try restoring the newest surviving snapshot from entry.history before dropping.
          const hist = Array.isArray(e.history) ? e.history : [];
          let restored = null;
          let restoredIdx = -1;
          for (let i = hist.length - 1; i >= 0; i--) {
            const snap = hist[i];
            if (!snap || hit(snap.floor)) continue;
            const snapGroups = filterSurvivingGroups(snap.causeGroups);
            if (!snapGroups.length) continue;
            restored = { ...e, ...snap, causeGroups: snapGroups, history: hist.slice(0, i) };
            restoredIdx = i;
            break;
          }
          if (restored && restoredIdx >= 0) {
            if (!restored.history.length) delete restored.history;
            kept.push(restored);
            touched = true;
          } else {
            if (e.id) droppedIds.add(e.id);
          }
          continue;
        }
        if (survivingGroups.length !== rawGroups.length) {
          e.causeGroups = survivingGroups;
          touched = true;
        }
        kept.push(e);
      }

      // Drop integrated entries whose parent wish/interest was removed without independent basis.
      g.entries = kept.filter(e => {
        if (!Array.isArray(e.fromIds) || !e.fromIds.length) return true;
        const allParentsGone = e.fromIds.every(pid => droppedIds.has(pid));
        if (allParentsGone && !hasStrictlyEarlierSupport(e, state, floor, withdrawn)) {
          return false;
        }
        return true;
      });
      if (g.entries.length !== beforeLen) touched = true;

      if (typeof g.legacyBase === 'string' && g.legacyBase.trim()) {
        const legacyUncertain = g.legacyFloor == null;
        const legacyHit = g.legacyFloor != null && (tail ? g.legacyFloor >= floor : g.legacyFloor === floor);
        if (legacyUncertain || legacyHit) {
          g.legacyBase = null;
          g.legacyFloor = null;
          g.disabled = true;
          touched = true;
          if (legacyUncertain) limited = true;
        }
      }

      renderGrowthProfile(actor, state, floor);
      continue;
    }

    // 3. Legacy actor without `actor.growth`.
    if (typeof actor.dynamicProfile === 'string' && actor.dynamicProfile.trim()) {
      const overflowed = legacyOverflow.get(actor.id) === true ||
        (Array.isArray(actor.profileHistory) && actor.profileHistory.length >= 16 &&
         actor.profileHistory[0]?.floor > floor);
      const laterChange = !tail && legacyLaterChange.has(actor.id);
      const matchedHist = legacyMatchedHistory.has(actor.id);
      const unsourced = actor.dynamicProfileFloor == null && !matchedHist;
      const floorHitWithoutHist = Number.isSafeInteger(actor.dynamicProfileFloor) &&
        (tail ? actor.dynamicProfileFloor >= floor : actor.dynamicProfileFloor === floor) &&
        !matchedHist;
      if (overflowed || laterChange || unsourced || floorHitWithoutHist) {
        delete actor.dynamicProfile;
        delete actor.dynamicProfileFloor;
        actor.growth = {
          entries: [],
          legacyBase: null,
          legacyFloor: null,
          droppedThrough: floor,
          disabled: true,
        };
        touched = true;
        limited = true;
      }
    }
  }

  return { touched, limited };
}

/**
 * Drops tracked growth entries whose basis facts were pruned, re-rendering `dynamicProfile`.
 */
export function pruneGrowth(state, gone = new Set(), all = false) {
  if (!state?.actors?.length) return;
  for (const actor of state.actors) {
    const g = actor?.growth;
    if (!g || !Array.isArray(g.entries)) continue;
    const before = g.entries.length;
    g.entries = all
      ? []
      : g.entries.filter(e => {
          const groups = Array.isArray(e?.causeGroups) ? e.causeGroups : [];
          const left = groups.filter(grp => Array.isArray(grp) && grp.length && !grp.some(id => gone.has(id)));
          if (!left.length) return false;
          e.causeGroups = left;
          return true;
        });
    if (g.entries.length !== before) {
      renderGrowthProfile(actor, state, null);
    }
  }
}

/**
 * Validates director `profileShifts` and `actorGoals` in `world-director` / `world-deep-director`.
 * Returns a trusted `growthGate` for `simulate.mjs` to use when committing.
 */
export function validateGrowth(obj, ctx, _purpose = '') {
  const { state, env, floor } = ctx;
  const allowSupernatural = hasSupernaturalPermission(env);
  let partial = screenGrowthExtras(obj, false, { allowSupernatural });

  const approvedShifts = new Map();
  const slotClaims = [];
  const usedSlots = existingSlotKeys(state, floor);

  if (Array.isArray(obj.profileShifts)) {
    const keptShifts = [];
    for (const item of obj.profileShifts) {
      const actor = findUniqueActor(state, String(item?.who || '').trim());
      if (!actor) { partial = true; continue; }
      const verdict = validateGrowthProposal(item, actor, ctx, item?.basisFactId || '');
      if (!verdict.ok) { partial = true; continue; }
      if (verdict.partial) partial = true;
      if (verdict.slotKey) slotClaims.push({ who: actor.name, slotKey: verdict.slotKey, item });
      approvedShifts.set(actor.name, verdict);
      keptShifts.push({ ...item, profile: verdict.cleanedText });
    }
    obj.profileShifts = keptShifts;
  }

  if (Array.isArray(obj.actorGoals)) {
    const keptGoals = [];
    for (const item of obj.actorGoals) {
      const actor = findUniqueActor(state, String(item?.who || '').trim());
      if (!actor) { partial = true; continue; }
      const basisIds = item?.basisFactId ? [item.basisFactId] : [];
      const verdict = validateGoalProposal(item?.goal, actor, ctx, basisIds);
      if (!verdict.ok) { partial = true; continue; }
      if (verdict.slotKey) slotClaims.push({ who: actor.name, slotKey: verdict.slotKey, item });
      keptGoals.push({
        ...item,
        goal: verdict.clear ? '' : verdict.goal,
        ...(verdict.causeGroups?.length ? { causeGroups: verdict.causeGroups } : {}),
      });
    }
    obj.actorGoals = keptGoals;
  }

  const { contestedSlots, contestedActors } = resolveSlotContention(slotClaims, usedSlots);
  if (contestedSlots.size) {
    partial = true;
    for (const who of contestedActors) approvedShifts.delete(who);
    if (Array.isArray(obj.profileShifts)) {
      obj.profileShifts = obj.profileShifts.filter(x => !contestedActors.has(x?.who));
    }
    if (Array.isArray(obj.actorGoals)) {
      obj.actorGoals = obj.actorGoals.filter(x => !contestedActors.has(x?.who));
    }
  }

  const forActor = who => {
    const rec = approvedShifts.get(who);
    if (!rec) return null;
    return {
      record: rec,
      apply: (actor, opts = {}) => applyTrackedGrowth(actor, rec, opts),
    };
  };

  return { approvedShifts, contestedSlots, partial, forActor };
}

/**
 * Validates growth fields (`profileShift`, `profileShifts`, `goal`, `actorGoals`),
 * `events[].what` growth/opportunity claims, and scarce-slot claims in action replies.
 */
export function checkGrowth(obj, ctx, fallback = () => '', acceptedKeys = null) {
  const { state, env, floor, solo } = ctx;
  const allowSupernatural = hasSupernaturalPermission(env);
  const affected = new Set();
  const eventAffected = new Set();
  const growthMap = new Map();
  const goalGroupsMap = new Map();
  const slotClaims = [];
  let partial = screenGrowthExtras(obj, true, { allowSupernatural });

  const actorOf = row => solo || row?.who;
  const usedSlots = existingSlotKeys(state, floor);

  // Filter `events[].what` for ungrounded admission, exclusive-slot, supernatural,
  // extreme personality rewrite, or travel-funds/permit claims.
  if (Array.isArray(obj.events)) {
    const keptEvents = [];
    for (const e of obj.events) {
      const who = actorOf(e);
      const actor = findUniqueActor(state, who);
      const evVerdict = validateEventGrowthClaim(e, actor, ctx, fallback(who), acceptedKeys);
      if (!evVerdict.ok) {
        if (who) { eventAffected.add(who); affected.add(who); }
        partial = true;
        continue;
      }
      keptEvents.push(e);
      const slotKey = extractSlotKey(e?.what, env, actor?.place || '');
      if (slotKey && who) slotClaims.push({ who, slotKey, event: e });
    }
    obj.events = keptEvents;
  }

  // Single-actor deep mode: `profileShift`
  if (solo && typeof obj.profileShift === 'string' && obj.profileShift.trim()) {
    const actor = findUniqueActor(state, solo);
    const fb = fallback(solo);
    const verdict = actor
      ? validateGrowthProposal({ profile: obj.profileShift, basisFactId: obj.basisFactId, basisGroups: obj.basisGroups, basisFactIds: obj.basisFactIds }, actor, ctx, fb)
      : { ok: false, reason: '角色未唯一确认' };
    if (!verdict.ok) {
      delete obj.profileShift;
      affected.add(solo);
      partial = true;
    } else {
      if (verdict.partial) partial = true;
      obj.profileShift = verdict.cleanedText;
      if (verdict.slotKey) slotClaims.push({ who: solo, slotKey: verdict.slotKey });
      growthMap.set(solo, {
        record: verdict,
        apply: (a, opts = {}) => applyTrackedGrowth(a, verdict, opts),
      });
    }
  }

  // Multi-actor `profileShifts`
  if (Array.isArray(obj.profileShifts)) {
    const kept = [];
    for (const item of obj.profileShifts) {
      const who = actorOf(item);
      const actor = findUniqueActor(state, who);
      const fb = fallback(who);
      const verdict = actor
        ? validateGrowthProposal(item, actor, ctx, fb)
        : { ok: false, reason: '角色未唯一确认' };
      if (!verdict.ok) {
        if (who) affected.add(who);
        partial = true;
        continue;
      }
      if (verdict.partial) partial = true;
      if (verdict.slotKey) slotClaims.push({ who, slotKey: verdict.slotKey });
      growthMap.set(who, {
        record: verdict,
        apply: (a, opts = {}) => applyTrackedGrowth(a, verdict, opts),
      });
      kept.push({ ...item, profile: verdict.cleanedText });
    }
    obj.profileShifts = kept;
  }

  // Single-actor deep mode: `goal`
  if (solo && typeof obj.goal === 'string' && obj.goal.trim()) {
    const actor = findUniqueActor(state, solo);
    const basisIds = [obj.basisFactId, fallback(solo)].filter(Boolean);
    const verdict = validateGoalProposal(obj.goal, actor, ctx, basisIds);
    if (!verdict.ok) {
      delete obj.goal;
      partial = true;
    } else {
      obj.goal = verdict.clear ? '' : verdict.goal;
      if (verdict.slotKey) slotClaims.push({ who: solo, slotKey: verdict.slotKey });
      if (verdict.causeGroups) goalGroupsMap.set(solo, verdict.causeGroups);
    }
  }

  // Multi-actor `actorGoals`
  if (Array.isArray(obj.actorGoals)) {
    const kept = [];
    for (const item of obj.actorGoals) {
      const who = actorOf(item);
      const actor = findUniqueActor(state, who);
      const basisIds = [item?.basisFactId, fallback(who)].filter(Boolean);
      const verdict = validateGoalProposal(item?.goal, actor, ctx, basisIds);
      if (!verdict.ok) {
        partial = true;
        continue;
      }
      if (verdict.slotKey) slotClaims.push({ who, slotKey: verdict.slotKey });
      if (verdict.causeGroups) goalGroupsMap.set(who, verdict.causeGroups);
      kept.push(verdict.clear ? { ...item, goal: '' } : { ...item, goal: verdict.goal });
    }
    obj.actorGoals = kept;
  }

  // Apply order-independent slot contention across the whole reply.
  const { contestedSlots, contestedActors } = resolveSlotContention(slotClaims, usedSlots);
  if (contestedSlots.size) {
    partial = true;
    if (Array.isArray(obj.events)) {
      const contestedEv = new Set(slotClaims.filter(c => c.event && contestedSlots.has(c.slotKey)).map(c => c.event));
      obj.events = obj.events.filter(e => !contestedEv.has(e));
    }
    for (const who of contestedActors) {
      growthMap.delete(who);
      affected.add(who);
      if (solo === who) delete obj.profileShift;
    }
    if (Array.isArray(obj.profileShifts)) {
      obj.profileShifts = obj.profileShifts.filter(x => !contestedActors.has(actorOf(x)));
    }
  }

  return { growthMap, goalGroupsMap, slotClaims, affected, eventAffected, partial };
}

/**
 * Strictly personal prompt note for ONE single actor (`audience.length === 1`).
 * Never leaks personal thoughts, wishes, or milestones to bystanders or shared batches.
 */
export function growthNote(state, env, floor, knowledge, audience, ctx) {
  if (!Array.isArray(audience) || audience.length !== 1 || ctx?.publicOnly) return '';
  const actor = (state?.actors || []).find(a => a?.id === audience[0]);
  if (!actor) return '';
  const world = env?.world || '当前世界';

  const parts = [];
  const liveProfile = knowledge?.profileFor?.(actor, world) || '';
  if (liveProfile) {
    parts.push(`本人已核实的成长与心愿（仅本人知情，无新依据可保持不变）：${liveProfile.slice(0, 220)}`);
  }

  const milestones = selectRelevantMilestones(state, actor, env, floor, knowledge, 3, 240);
  if (milestones.length) {
    parts.push(`本人过往重要经历（按相关性保留，过期不代表当前资格）：${milestones.join('；')}`);
  }
  return parts.join('\n');
}

export { isExpiredOrStaleFact };
