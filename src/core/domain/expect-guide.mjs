// Pure domain logic for Stage 03 local selection over already-qualified lines (CAT-08302-04-R1).
// STRICT INVARIANTS:
// - Output is ALWAYS an exact subset / reordering of input `candidates`.
// - NEVER modifies line text, fabricates notices/qualifications, or leaks raw expectations.
// - Generic container nouns (e.g. "任务") NEVER suppress unrelated completed facts.
// - Unboosted unrelated lines preserve their exact relative order (no global reshuffle).
// - Stronger evidence ALWAYS beats narrative preference.
// - Active protection overrides tragedy/harm preferences.
import { tokensOverlap } from './expect-progress.mjs';

const OPPORTUNITY_CHANNEL_RE = /招生公告|开放报名|公开报名|报名|招收|招徒|招生|告示|公告|通知|贴出|招募|招租|转让|铺面|邀请|来信|信函|渠道|开放参观|拜访|上门|聘/u;
const BOUNDARY_NEG_RE = /^(?:不接|不要|拒绝|避免|禁止|不参与|不碰|不想|不去)/u;
const GENERIC_CONTAINER_RE = /(?:任务|事件|活动|委托|请求|故事|剧情|工作|事情|消息|内容)/gu;
const COMPLETED_FACT_RE = /(?:已经|已)(?:完成|结束|办结|结案|告终)|昨天.{0,12}(?:完成|结束)|昨日.{0,12}(?:完成|结束)/u;
const ACTIVE_OFFER_RE = /招募|发布|委托|邀请|公告|告示|征召|求助|悬赏|接取|参与|前往|报名|请求|征集/u;
const HARM_TRAGEDY_RE = /死亡|身亡|离世|陨落|重伤|背叛|分手|毁灭|失踪|不幸|决裂|灾祸|惨剧|悲剧|遇害|覆灭/u;

function stripBoundaryNeg(text) {
  return String(text || '').replace(BOUNDARY_NEG_RE, '').trim();
}

function matchesBoundary(line, boundaryText) {
  const topic = stripBoundaryNeg(boundaryText);
  if (topic.length < 2) return false;
  // Never suppress an established completed fact that is not an active offer/request.
  if (COMPLETED_FACT_RE.test(line) && !ACTIVE_OFFER_RE.test(line)) return false;
  if (line.includes(topic)) return true;
  // Require the specific qualifier (after stripping generic container words like "任务") to match.
  const specific = topic.replace(GENERIC_CONTAINER_RE, '').trim();
  if (specific.length < 2) return false;
  return line.includes(specific);
}

function estimateStrength(line) {
  const s = String(line || '');
  if (/公告|告示|合同|聘书|判决|正式|确认|已发生|已经|当面|来信/u.test(s)) return 3;
  if (/打算|计划|准备|提到|听说|可能|传闻|或许/u.test(s)) return 1;
  return 2;
}

function touchesProtectedHarm(line, protectedNames, protectionActive) {
  if (!protectionActive || !Array.isArray(protectedNames) || !protectedNames.length) return false;
  if (!HARM_TRAGEDY_RE.test(line)) return false;
  return protectedNames.some(n => typeof n === 'string' && n.trim() && line.includes(n.trim()));
}

/**
 * Selects and locally prioritizes already-qualified candidate lines based on
 * active expectations & derived progress.
 * Returns `{ lines, changed, suppressed, boosted }`.
 */
export function selectGuidedLines(candidates, expectations, progress, { protectedNames = [], protectionActive = true } = {}) {
  const list = Array.isArray(candidates) ? candidates : [];
  const items = Array.isArray(expectations?.items) ? expectations.items : [];
  if (!list.length || !items.length) {
    return { lines: list.slice(), changed: false, suppressed: 0, boosted: 0 };
  }

  const boundaries = items.filter(x => x && x.kind === 'boundary' && x.text);
  const activeGoals = items.filter(x => {
    if (!x || x.kind !== 'goal' || !x.text) return false;
    const st = progress?.byId?.[x.id]?.status;
    return !st || st === 'active';
  });
  const preferences = items.filter(x => x && x.kind === 'preference' && x.text);

  const kept = [];
  let suppressed = 0;
  let boosted = 0;

  for (let idx = 0; idx < list.length; idx++) {
    const raw = list[idx];
    const line = typeof raw === 'string' ? raw : String(raw?.text || '');
    const explicitStrength = typeof raw === 'object' && Number.isFinite(raw?.evidenceStrength)
      ? raw.evidenceStrength
      : estimateStrength(line);

    // 1. Boundary check: suppress ONLY optional offers/items matching the specific boundary topic.
    if (boundaries.some(b => matchesBoundary(line, b.text))) {
      suppressed++;
      continue;
    }

    // 2. Goal emphasis: ONLY boosts candidates carrying an actual opportunity/channel.
    let goalBoost = 0;
    if (OPPORTUNITY_CHANNEL_RE.test(line)) {
      for (const g of activeGoals) {
        if (tokensOverlap(g.text, line)) {
          goalBoost = 1;
          break;
        }
      }
    }

    // 3. Narrative preference (A + B only): tie-breaker / already-occurred thematic emphasis.
    //    NEVER boosts harm/tragedy against protected characters, and NEVER outranks stronger evidence.
    let prefBoost = 0;
    if (preferences.length && !touchesProtectedHarm(line, protectedNames, protectionActive)) {
      for (const p of preferences) {
        if (tokensOverlap(p.text, line)) {
          prefBoost = 1;
          break;
        }
      }
    }

    const boost = goalBoost ? 2 : (prefBoost ? 1 : 0);
    if (boost) boosted++;
    kept.push({ raw, strength: explicitStrength, boost });
  }

  // Only perform local promotion for boosted items; NEVER globally reshuffle unrelated lines!
  // Also ensure a boosted weak item never blocks a stronger item right behind it.
  if (boosted) {
    for (let i = 1; i < kept.length; i++) {
      if (!kept[i].boost) continue;
      let j = i;
      while (j > 0 && kept[j].boost > kept[j - 1].boost && kept[j].strength >= kept[j - 1].strength) {
        const tmp = kept[j - 1];
        kept[j - 1] = kept[j];
        kept[j] = tmp;
        j--;
      }
    }
    for (let i = kept.length - 2; i >= 0; i--) {
      if (!kept[i].boost) continue;
      let j = i;
      while (j + 1 < kept.length && kept[j + 1].strength > kept[j].strength && kept[j + 1].boost < kept[j].boost) {
        const tmp = kept[j + 1];
        kept[j + 1] = kept[j];
        kept[j] = tmp;
        j++;
      }
    }
  }

  const out = kept.map(x => x.raw);
  const changed = out.length !== list.length || out.some((v, i) => v !== list[i]);
  return { lines: out, changed, suppressed, boosted };
}

/**
 * Offline-only comparison helper for evaluating optional writing-style hints.
 * MUST NOT be called in live runtime prompt assembly (pending product ruling).
 */
export function buildOfflineStyleCompareHint(expectations, progress) {
  const items = Array.isArray(expectations?.items) ? expectations.items : [];
  const activePrefs = items.filter(x => x?.kind === 'preference');
  const activeGoals = items.filter(x => x?.kind === 'goal' && (!progress?.byId?.[x.id] || progress.byId[x.id].status === 'active'));
  if (!activePrefs.length && !activeGoals.length) return '';
  return [
    '[OFFLINE-COMPARE-ONLY]',
    ...activeGoals.map(g => `关注已有机会：${g.text}`),
    ...activePrefs.map(p => `叙事侧重（仅同等合理时轻微取舍）：${p.text}`),
  ].join('；');
}
