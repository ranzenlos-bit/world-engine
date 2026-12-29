// Pure contracts for D1 diagnostic three-exit safe export & frozen preview.
// Zero imports: leaf constants and fixed whitelists only.

export const DIAG_EXPORT_SCHEMA = 1;

export const INSTALL_FORMS = Object.freeze(['script', 'link_extension', 'extension', 'unknown']);
export const INTERCEPTOR_STATES = Object.freeze(['completed', 'readonly', 'skipped', 'unavailable', 'error']);
export const INTERCEPTOR_REASONS = Object.freeze([
  'none',
  'ooc_discussion',
  'no_graph',
  'no_perspective',
  'memory_aborted',
  'interceptor_error',
  'not_run',
  'unknown',
]);
export const BLOCK_REASON_CODES = Object.freeze([
  'world_feed',
  'baibai_briefing',
  'is_system',
  'floor_not_present',
  'memory_ambiguous',
  'memory_overlap',
  'memory_stale',
  'custom_tag',
  'unknown',
]);
export const BLOCK_STAGES = Object.freeze(['interceptor', 'prompt_ready', 'unknown']);
export const PERSPECTIVE_KINDS = Object.freeze(['single', 'multi', 'none', 'unknown']);

export const OOC_MODES = Object.freeze(['off', 'once', 'always', 'unknown']);
export const SIM_DEPTHS = Object.freeze(['lite', 'standard', 'deep', 'unknown']);
export const PERSPECTIVE_MODES = Object.freeze(['auto', 'manual', 'char', 'user', 'unknown']);
export const PROVIDER_MODES = Object.freeze(['endpoint', 'profile', 'unknown']);
export const BRIDGE_MODES = Object.freeze(['off', 'auto', 'coop', 'unknown']);

export const GRAPH_STATES = Object.freeze(['ok', 'skipped', 'failed', 'unavailable']);
export const GRAPH_HOLDS = Object.freeze({
  held_duplicate: '同一条回复内建图块重复，本楼未采用',
  held_carried: '同楼正文发生变化，建图块与旧稿重合，未沿用旧建图块',
  held_mixed: '本楼建图块重复，且与同楼旧稿重合，未沿用旧建图块',
  held_embedded: '显示标签内含建图标记，未采用',
  held_muted: '本楼建图已撤销，未沿用旧建图块',
});
export const GRAPH_REASONS = Object.freeze([
  'none',
  'held_revision',
  ...Object.keys(GRAPH_HOLDS),
  'json_error',
  'no_delta',
  'ooc_skipped',
  'failed',
  'unknown',
]);

export const ADVANCE_STATES = Object.freeze([
  'accepted',
  'partial',
  'skipped',
  'stopped',
  'failed',
  'unavailable',
]);
export const ADVANCE_KINDS = Object.freeze(['automatic', 'manual', 'macro', 'unknown']);
export const CAST_NOTES = Object.freeze({
  "no_people": "暂无可选人物",
  "no_tasks": "本轮暂无待办",
  "no_contact": "尚无直接交集",
  "wait_clue": "等待新线索",
  "wait_clock": "剧情时间未到",
  "check_clock": "时间依据待核对",
  "wait_due": "约定尚未到期",
  "wait_delivery": "尚未证实送达",
  "resolved": "已有完成依据",
  "already_done": "本楼已经处理",
  "owned_rule": "已有规则负责",
  "unknown_world": "人物身份或所在世界待确认",
  "parallel_event": "同期平行事件"
});
export const ADVANCE_DETAILS = Object.freeze({
  ...CAST_NOTES,
  "reasoning_only": "只有思考内容，未收到正文",
  "output_capped": "达到输出上限，未提交",
  "output_low": "配置的输出上限不足",
  "empty_reply": "没有收到可用正文",
  "response_json": "JSON 无效或包含多个对象",
  "response_fields": "回复字段缺失或类型错误",
  "response_stream": "流式响应中断或事件损坏",
  "http_rate_limit": "接口限流（HTTP 429）",
  "transport_failed": "连接或处理异常",
  "request_timeout": "请求超时",
  "cast_empty": "导演未选出需要行动的角色",
  "cast_unmatched": "选角未匹配到候选角色",
  "cast_protected": "结果未通过保护规则"
});
export const ADVANCE_REASONS = Object.freeze([
  ...Object.keys(ADVANCE_DETAILS),
  'none',
  'not_due',
  'budget_limit',
  'no_candidates',
  'stopped',
  'rejected',
  'failed',
  'unknown',
]);

export const LOG_LEVELS = Object.freeze(['debug', 'info', 'warn', 'error']);
export const LOG_SOURCES = Object.freeze(['logger', 'legacy_fallback', 'none']);
export const LOG_TAGS = Object.freeze([
  'interceptor',
  'simulate',
  'bridge',
  'worldbook',
  'graph',
  'budget',
  'diagnostic',
  'general',
  'unknown',
]);
export const LOG_EVENT_CODES = Object.freeze([
  'aux_passthrough',
  'inject_failed',
  'advance_ok',
  'advance_partial',
  'advance_failed',
  'advance_rejected',
  'advance_aborted',
  'worldbook_activate',
  'haro_sync',
  'unconvertible',
]);

export const EXPORT_ACTIONS = Object.freeze(['copy', 'export_diag', 'export_log']);
export const SAFE_UNKNOWN_SCOPE = Object.freeze([
  'external_retrieval',
  'after_last_hook',
  'model_use',
]);

export const DIAG_CATEGORIES = Object.freeze([
  '插件版本与安装形态',
  '功能开关与楼层计数',
  '图谱数量统计（不含姓名/剧情/暗线/余响）',
  '最近防全知检查结果与块级状态码',
  '最近建图与后台推进状态码',
  '本地额度计数（不含网址/密钥/模型名）',
  '脱敏日志事件码与健康度',
]);

export const LOG_CATEGORIES = Object.freeze([
  '插件版本与安装形态',
  '安全日志级别分布与受控事件码',
  '无法转换的旧日志条数（不含原文）',
  '截断与投影异常统计',
]);

export const MAX_BLOCKS = 64;
export const MAX_LOG_ENTRIES = 120;
export const MAX_RAW_ARRAY_SCAN = 500;
export const MAX_VERSION_LEN = 32;
