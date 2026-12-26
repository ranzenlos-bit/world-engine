// Shared contracts for Stage 04 "世界期望" story-evidence progress tracking (CAT-08302-04).
// Pure leaf module: zero DOM, browser, host, network, clock, or I/O dependencies.

export const PROGRESS_STATUS = Object.freeze({
  ACTIVE: 'active',
  ACHIEVED: 'achieved',
  ABANDONED: 'abandoned',
  FADED: 'faded',
  UNDECIDED: 'undecided',
});

export const PROGRESS_LABELS = Object.freeze({
  active: '进行中',
  achieved: '已达成',
  abandoned: '已放弃',
  faded: '已淡化',
  undecided: '证据不足',
});
