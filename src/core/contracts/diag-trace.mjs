// Pure contracts for D2 per-operation trace correlation & in-memory ring.
// Zero imports: leaf constants and fixed whitelists only.

export const DIAG_TRACE_SCHEMA = 1;

export const OP_KINDS = Object.freeze([
  'story',
  'swipe',
  'regenerate',
  'manual_advance',
  'manual_sort',
  'manual_action',
  'preview',
  'tool',
  'unknown',
]);

export const OUTCOME_STATES = Object.freeze([
  'active',
  'completed',
  'skipped',
  'readonly',
  'pending',
  'partial',
  'failed',
  'stale',
  'unknown',
]);

export const TRACE_REASONS = Object.freeze([
  'none',
  'ooc_discussion',
  'disabled',
  'not_due',
  'missing_source',
  'perspective_unresolved',
  'budget_denied',
  'invalid_reply',
  'chat_switched',
  'revision_withdrawn',
  'stop_requested',
  'superseded',
  'unlinked',
  'aux_request',
  'evicted',
  'all_visible',
  'unmatched_only',
  'readonly_mode',
  'no_graph',
  'no_delta',
  'held_revision',
  'held_duplicate',
  'held_carried',
  'held_mixed',
  'held_embedded',
  'held_muted',
  'json_error',
  'memory_aborted',
  'memory_stop_requested',
  'memory_stop_unconfirmed',
  'memory_only',
  'save_requested',
  'save_confirmed',
  'save_failed',
  'no_candidates', 'not_selected',
  'budget_limit',
  'reasoning_only',
  'output_capped',
  'output_low',
  'empty_reply',
  'response_json',
  'response_fields',
  'response_stream',
  'http_rate_limit',
  'transport_failed',
  'request_timeout',
  'cast_empty',
  'cast_unmatched',
  'cast_protected',
  'no_people', 'no_tasks', 'no_contact', 'wait_clue', 'wait_clock', 'check_clock', 'wait_due', 'wait_delivery', 'resolved', 'already_done', 'owned_rule', 'unknown_world', 'parallel_event',
  'stale_source',
  'duplicate_source',
  'script_single_stage',
  'unknown',
]);

export const UNIT_KINDS = Object.freeze([
  'block',
  'sentence',
  'fact',
  'actor',
  'request',
  'none',
  'unknown',
]);

export const PERSPECTIVE_KINDS = Object.freeze(['single', 'multi', 'none', 'unknown']);

export const ENTRY_MODES = Object.freeze([
  'story',
  'ooc_discussion',
  'manual_ooc',
  'tool',
  'preview',
  'rewrite',
  'unknown',
]);

export const PERSISTENCE_STATES = Object.freeze([
  'memory_only',
  'save_requested',
  'confirmed',
  'failed',
  'unknown',
]);

export const MEMORY_STOP_STATES = Object.freeze(['aborted', 'requested', 'unconfirmed']);

export const STAGE_KINDS = Object.freeze([
  'entry',
  'source',
  'mask',
  'final_check',
  'reply',
  'graph',
  'advance',
  'budget',
  'persistence',
  'revision',
  'unknown',
]);

export const REQUEST_STATES = Object.freeze([
  'reserved',
  'sent',
  'denied',
  'completed',
  'failed',
  'cancelled',
  'stale',
  'pending',
  'unknown',
]);

export const REQUEST_PURPOSES = Object.freeze([
  'world-analysis',
  'world-expect-sort',
  'world-director',
  'world-actor-sim',
  'world-advance',
  'world-deep-director',
  'world-deep-actor',
  'world-deep-synth',
  'world-compactor',
  'world-macro',
  'history-backfill',
  'worldbook-fill',
  'selftest',
  'other',
]);

export const OOC_MODES = Object.freeze(['off', 'once', 'always', 'unknown']);

export const DEFAULT_MAX_OPERATIONS = 40;
export const DEFAULT_MAX_ATTEMPTS_PER_OP = 8;
export const DEFAULT_MAX_STAGES_PER_ATTEMPT = 16;
export const DEFAULT_MAX_REQUESTS_PER_ATTEMPT = 12;
export const DEFAULT_MAX_UNLINKED = 20;
