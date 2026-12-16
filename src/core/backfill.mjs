// src/core/backfill.mjs
// 旧存档增量回填引擎：针对中途开启插件的老聊天（200~2000+ 楼），
// 使用副 API 按「智能推荐（记忆总结 + 最近 60 楼） / 最近 N 楼 / 全量逐楼」分批建图。
// 约束：必须走副 API（绝不回落主线），自动跳过已建图楼层并支持逐批落盘断点续传。

import { emptyState } from './facts.mjs';
import { buildCanonical } from './normalize.mjs';
import { parseDelta, applyDelta, stripDeltaBlocks } from './delta.mjs';
import { extractBaiBaiHistoryChunks } from './baibaiBridge.mjs';

export const BACKFILL_BATCH_FLOORS = 10;
export const BACKFILL_MAX_BATCH_CHARS = 6000;
export const BACKFILL_DEFAULT_MAX_BATCHES = 10;
export const BACKFILL_SMART_RECENT = 60;
export const BACKFILL_RECENT_DEFAULT = 80;
export const BACKFILL_FULL_WARN_THRESHOLD = 300;
export const BACKFILL_MAX_TOKENS = 2000;

const HARO_TAG_RE = /\s*(?:<ta_graph_delta\b[^>]*>[\s\S]*?(?:<\/ta_graph_delta\s*>|$)|<graph_op\b[^>]*>[\s\S]*?(?:<\/graph_op\s*>|$))/gi;
const SINGLE_MSG_CAP = 1200;

function clip(s, n) {
  const t = String(s || '').replace(/\s+/g, ' ').trim();
  return t.length > n ? t.slice(0, n) + '…' : t;
}

function cleanFloorBody(text) {
  let s = stripDeltaBlocks(text);
  s = s.replace(HARO_TAG_RE, '').trim();
  // 压紧多余空行但保留基本段落分隔
  s = s.replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  if (s.length > SINGLE_MSG_CAP) {
    s = s.slice(0, SINGLE_MSG_CAP) + '…';
  }
  return s;
}

function simpleHash(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function tagNameFromPattern(pat) {
  const m = String(pat || '').trim().match(/^<([^/>\s]+)/);
  return m ? m[1] : '';
}

/**
 * 从聊天中提取记忆总结标签块（如 <记忆回溯> / <summary> / <memory> / 用户自定义 tagPatterns）。
 * 自动去重，跳过全遮罩占位块，总长裁剪在 BACKFILL_MAX_BATCH_CHARS 内。
 */
export function extractMemorySummaryBlocks(chat = [], tagPatterns = ['<记忆回溯>'], maxChars = BACKFILL_MAX_BATCH_CHARS) {
  const tagNames = new Set(['summary', 'memory', '记忆回溯', '历史摘要', 'epistemic_long_term_memory', 'private_memory']);
  const arr = Array.isArray(tagPatterns)
    ? tagPatterns
    : String(tagPatterns || '').split(/[,\n]/).map(x => x.trim()).filter(Boolean);
  for (const pat of arr) {
    const nm = tagNameFromPattern(pat);
    if (nm) tagNames.add(nm);
  }

  const seen = new Set();
  const blocks = [];
  let total = 0;

  for (const msg of chat || []) {
    if (!msg || typeof msg.mes !== 'string') continue;
    if (msg.name && String(msg.name).startsWith('world-engine:')) continue;
    const raw = msg.mes;
    for (const tag of tagNames) {
      const esc = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`<${esc}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${esc}\\s*>`, 'gi');
      let m;
      while ((m = re.exec(raw)) !== null) {
        const body = String(m[1] || '').replace(/〔未获知〕/g, '').replace(/\s+/g, ' ').trim();
        if (body.length < 16) continue;
        if (seen.has(body)) continue;
        seen.add(body);
        if (total + body.length + 2 > maxChars) {
          const remain = maxChars - total - 2;
          if (remain >= 40) {
            blocks.push(body.slice(0, remain) + '…');
            total = maxChars;
          }
          break;
        }
        blocks.push(body);
        total += body.length + 2;
      }
      if (total >= maxChars) break;
    }
    if (total >= maxChars) break;
  }

  const text = blocks.join('\n');
  return {
    hasAny: blocks.length > 0,
    count: blocks.length,
    text,
    hash: text ? simpleHash(text) : null,
  };
}

function builtFloorSet(state) {
  const built = new Set();
  for (const f of state?.facts || []) {
    if (Number.isFinite(f?.floor)) built.add(f.floor);
  }
  for (const fl of state?.backfillMeta?.doneFloors || []) {
    if (Number.isFinite(fl)) built.add(fl);
  }
  return built;
}

/**
 * 本地 0 调用规划回填批次（增量跳过已建图与已回填楼层）。
 * mode: 'smart'（记忆总结 + 最近60楼）| 'recent'（最近N楼）| 'full'（全量逐楼）
 */
export function planBackfill(chat = [], state = null, options = {}) {
  const mode = ['smart', 'recent', 'full'].includes(options.mode) ? options.mode : 'smart';
  const batchFloors = Math.max(1, Math.min(30, Number(options.batchFloors) || BACKFILL_BATCH_FLOORS));
  const maxBatchChars = Math.max(800, Number(options.maxBatchChars) || BACKFILL_MAX_BATCH_CHARS);
  const maxBatches = Math.max(1, Number(options.maxBatches) || BACKFILL_DEFAULT_MAX_BATCHES);
  const recentN = mode === 'smart'
    ? BACKFILL_SMART_RECENT
    : Math.max(10, Math.min(500, Number(options.recentFloors) || BACKFILL_RECENT_DEFAULT));

  const list = Array.isArray(chat) ? chat : [];
  const totalChatFloors = list.length;
  const startIdx = mode === 'full' ? 0 : Math.max(0, totalChatFloors - recentN);
  const built = builtFloorSet(state);

  let skippedBuiltFloors = 0;
  let skippedSystemOrEmpty = 0;
  const pending = [];

  for (let i = startIdx; i < totalChatFloors; i++) {
    const m = list[i];
    if (!m || m.is_system) { skippedSystemOrEmpty++; continue; }
    if (built.has(i)) { skippedBuiltFloors++; continue; }
    const cleaned = cleanFloorBody(m.mes);
    if (cleaned.length < 4) { skippedSystemOrEmpty++; continue; }
    const speaker = m.is_user ? (String(m.name || '玩家')) : (String(m.name || 'AI剧情'));
    pending.push({
      floor: i,
      speaker,
      isUser: Boolean(m.is_user),
      text: cleaned,
      line: `#${i} [${speaker}] ${cleaned}`,
    });
  }

  const batches = [];
  const preferBaiBaiDigest = options.preferBaiBaiDigest !== false;
  const baibaiHistory = options.baibaiHistory || null;
  let baibaiDigestBatches = 0;
  let baibaiDigestNodes = 0;
  let effectivePending = pending;

  if (preferBaiBaiDigest && baibaiHistory) {
    const doneNodeIds = new Set(state?.backfillMeta?.doneBaiBaiNodeIds || []);
    const digestStart = mode === 'smart' ? 0 : startIdx;
    const digestEnd = mode === 'smart'
      ? (startIdx > 0 ? startIdx - 1 : -1)
      : Math.max(0, totalChatFloors - 1);

    if (digestEnd >= digestStart) {
      const bbRes = extractBaiBaiHistoryChunks(baibaiHistory, {
        startFloor: digestStart,
        endFloor: digestEnd,
        maxBatchChars: maxBatchChars,
        doneNodeIds,
      });
      if (bbRes.hasAny) {
        batches.push(...bbRes.batches);
        baibaiDigestBatches = bbRes.batches.length;
        baibaiDigestNodes = bbRes.totalNodes;
        if (mode !== 'smart' && bbRes.coveredFloorSet.size > 0) {
          effectivePending = pending.filter(item => !bbRes.coveredFloorSet.has(item.floor));
        }
      }
    }
  }

  // 智能推荐模式：优先提取记忆总结块作为第 0 批（若已使用柏宝书摘录，则不再重复扫描传统总结块）
  const sumRes = (mode === 'smart' && baibaiDigestBatches === 0)
    ? extractMemorySummaryBlocks(list, options.tagPatterns, maxBatchChars)
    : { hasAny: false, count: 0, text: '', hash: null };

  let summaryBatchCount = 0;
  if (mode === 'smart' && sumRes.hasAny && state?.backfillMeta?.doneSummaryHash !== sumRes.hash) {
    batches.push({
      kind: 'summary',
      floors: [],
      anchorFloor: Math.max(0, startIdx - 1),
      hash: sumRes.hash,
      text: sumRes.text,
      charCount: sumRes.text.length,
    });
    summaryBatchCount = 1;
  }

  // 按每批 ≤ batchFloors 且字符 ≤ maxBatchChars 打包
  let curItems = [];
  let curChars = 0;
  const flushBatch = () => {
    if (!curItems.length) return;
    const floors = curItems.map(x => x.floor);
    const joined = curItems.map(x => x.line).join('\n');
    batches.push({
      kind: 'floors',
      floors,
      anchorFloor: floors[floors.length - 1],
      text: joined,
      charCount: joined.length,
    });
    curItems = [];
    curChars = 0;
  };

  for (const item of effectivePending) {
    const addLen = item.line.length + 1;
    if (curItems.length > 0 && (curItems.length >= batchFloors || curChars + addLen > maxBatchChars)) {
      flushBatch();
    }
    curItems.push(item);
    curChars += addLen;
  }
  flushBatch();

  const warnFullTooLarge = mode === 'full' && totalChatFloors > BACKFILL_FULL_WARN_THRESHOLD && baibaiDigestBatches === 0;
  const totalBatches = batches.length;
  const plannedBatches = Math.min(totalBatches, maxBatches);

  return {
    mode,
    totalChatFloors,
    rangeStartFloor: startIdx,
    pendingFloors: effectivePending.length,
    skippedBuiltFloors,
    skippedSystemOrEmpty,
    hasSummaryBlocks: sumRes.hasAny,
    summaryBlockCount: sumRes.count,
    summaryBatchCount,
    baibaiDigestBatches,
    baibaiDigestNodes,
    totalBatches,
    plannedBatches,
    warnFullTooLarge,
    batches,
  };
}

function parseBackfillReply(rawText) {
  // 先尝试标准 <ep_delta> 解析；若模型忘了写标签外框，再包一层 <ep_delta> 重试
  let delta = parseDelta(rawText);
  if (delta) return delta;
  const s = String(rawText || '').trim();
  if (s.includes('{')) {
    delta = parseDelta(`<ep_delta>${s}</ep_delta>`);
  }
  return delta;
}

export function buildBackfillPrompt(batch, state) {
  const actors = (state?.actors || []).slice(0, 40).map(a => a.name).join('、') || '（暂无）';
  const places = (state?.places || []).slice(0, 30).map(p => p.name).join('、') || '（暂无）';
  const kindDesc = batch.kind === 'baibai_digest'
    ? `以下是柏宝书（ST-BaiBai-Book）压缩生成的历史剧情摘录（覆盖 ${batch.label || '前情'}），请从中提取核心事件、仅部分角色知晓的秘密（s=1 且只写亲历知情者）、角色位置变动与人物关系变化。`
    : (batch.kind === 'summary'
      ? '以下是前情长期记忆总结块，请重点提取核心人物关系、关键长期秘密、角色当前地点/归属以及重要历史事件。'
      : `以下是历史剧情片段（第 #${batch.floors[0]} ~ #${batch.floors[batch.floors.length - 1]} 楼），请按客观事实抽取出这几楼里发生的关键事件、秘密获取、地点移动与人物关系变化。`);

  return [
    '你是剧情记忆与知情边界归档助手。请阅读以下历史剧情，并严格输出一个 <ep_delta> JSON 块，不要写多余解释。',
    '',
    `已知角色：${actors}`,
    `已知地点：${places}`,
    '',
    kindDesc,
    '',
    '输出硬性要求：',
    '1. 用 <ep_delta>...</ep_delta> 包裹合法 JSON：{"f":[{"c":"一句客观事实(含关键人名与细节)","e":["实体1","实体2"],"k":["核心锚词2字以上","副词"],"s":0或1,"w":["真正在场或亲历角色"]}],"m":[{"a":"角色","p":"到达地点"}],"r":[{"a":"角色甲","b":"角色乙","c":"当前关系变化(如:结盟/猜忌/敌对)"}]}。',
    '2. 每批只提炼 2~8 条真正有记忆价值的事件，忽略无关紧要的寒暄水词。',
    '3. 若某件事实仅部分角色知晓或暗中发生，必须设 "s":1，且 w 只能列真正在场知情的角色名，绝不写不知情者。',
    '4. 严禁把“审查性视角 / 旁白 / 系统 / 规则 / DM / GM / 读者”当作角色名写入 w/m/r。',
    '5. 若本段无任何有效事件，输出 <ep_delta>{"f":[]}</ep_delta>。',
    '',
    '=== 待归档剧情正文 ===',
    clip(batch.text, BACKFILL_MAX_BATCH_CHARS),
  ].join('\n');
}

function recordBatchDone(state, batch) {
  if (!state.backfillMeta || typeof state.backfillMeta !== 'object') {
    state.backfillMeta = { doneFloors: [], doneSummaryHash: null, doneBaiBaiNodeIds: [], lastRunAt: null };
  }
  if (!Array.isArray(state.backfillMeta.doneFloors)) state.backfillMeta.doneFloors = [];
  if (!Array.isArray(state.backfillMeta.doneBaiBaiNodeIds)) state.backfillMeta.doneBaiBaiNodeIds = [];
  if (batch.kind === 'summary' && batch.hash) {
    state.backfillMeta.doneSummaryHash = batch.hash;
  }
  if (Array.isArray(batch.nodeIds) && batch.nodeIds.length) {
    const idSet = new Set(state.backfillMeta.doneBaiBaiNodeIds);
    for (const nid of batch.nodeIds) idSet.add(nid);
    state.backfillMeta.doneBaiBaiNodeIds = [...idSet];
  }
  if (Array.isArray(batch.floors) && batch.floors.length) {
    const s = new Set(state.backfillMeta.doneFloors);
    for (const fl of batch.floors) s.add(fl);
    state.backfillMeta.doneFloors = [...s].sort((a, b) => a - b);
  }
  state.backfillMeta.lastRunAt = Date.now();
}

/**
 * 串行执行旧存档回填（单批失败不阻断，支持单次批次上限、随时停止、每批提交到当前会话）。
 */
export async function runBackfill(options = {}) {
  const {
    provider,
    chat = [],
    state = emptyState(),
    plan = null,
    maxBatches = BACKFILL_DEFAULT_MAX_BATCHES,
    shouldStop = null,
    onBatch = null,
  } = options;

  if (!provider) throw new Error('缺少 provider：旧存档回填必须走副 API');
  if (!provider.isConfigured?.()) throw new Error('副 API 未配置：请先配置副 API 后再回填');

  const usedPlan = plan || planBackfill(chat, state, options);
  const cap = Number(maxBatches);
  const limit = Number.isFinite(cap) && cap > 0
    ? Math.min(usedPlan.batches.length, Math.floor(cap))
    : usedPlan.batches.length;

  let executedBatches = 0;
  let callsUsed = 0;
  let stopped = false;
  let factsAdded = 0;
  let actorsAdded = 0;
  let placesAdded = 0;
  let moves = 0;
  let flagsAdded = 0;
  const failures = [];

  for (let bi = 0; bi < limit; bi++) {
    if (typeof shouldStop === 'function' && shouldStop()) {
      stopped = true;
      break;
    }
    const batch = usedPlan.batches[bi];
    executedBatches++;
    callsUsed++;

    try {
      const prompt = buildBackfillPrompt(batch, state);
      const res = await provider.complete({
        prompt,
        maxTokens: BACKFILL_MAX_TOKENS,
        purpose: 'history-backfill',
      });
      if (shouldStop?.()) { stopped=true; break; }
      const parsed = parseBackfillReply(res?.text);
      if (!parsed?.delta) {
        failures.push({ batch: bi, error: '未解析到有效 <ep_delta> JSON' });
        continue;
      }

      const applied = applyDelta(state, parsed.delta, {
        floor: Number.isFinite(batch.anchorFloor) ? batch.anchorFloor : null,
        day: state.clock?.day ?? 0,
      });
      recordBatchDone(state, batch);
      buildCanonical(state);

      factsAdded += applied.factsAdded || 0;
      actorsAdded += applied.actorsAdded || 0;
      placesAdded += applied.placesAdded || 0;
      moves += applied.moves || 0;
      flagsAdded += applied.flagsAdded || 0;

      if (typeof onBatch === 'function') {
        await onBatch({
          index: bi,
          total: limit,
          batch,
          applied,
          state,
        });
      }
    } catch (err) {
      failures.push({ batch: bi, error: err?.message || String(err) });
    }
  }

  const remainBatches = Math.max(0, usedPlan.batches.length - executedBatches);
  return {
    ok: failures.length === 0 || factsAdded > 0 || executedBatches > failures.length,
    stopped,
    mode: usedPlan.mode,
    executedBatches,
    totalPlannedBatches: limit,
    remainingBatches: remainBatches,
    callsUsed,
    factsAdded,
    actorsAdded,
    placesAdded,
    moves,
    flagsAdded,
    failures,
    state,
  };
}
