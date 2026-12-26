// Shared contracts for Stage 02 "世界期望" editing & optional sorting (CAT-08302-04).
// Pure leaf module: zero DOM, browser, host, network, clock, or I/O dependencies.

export const EXPECT_SORT_PURPOSE = 'world-expect-sort';
export const EXPECT_VERSION = 1;
export const EXPECT_KINDS = Object.freeze(['goal', 'preference', 'boundary']);
export const EXPECT_KIND_LABELS = Object.freeze({
  goal: '目标',
  preference: '偏好',
  boundary: '边界',
});
export const EXPECT_CHANNELS = Object.freeze(['', 'side', 'main']);
export const MAX_EXPECT_ITEMS = 24;
export const MAX_ITEM_TEXT = 160;
export const MAX_RAW_INPUT = 2000;
export const MAX_SORT_REPLY = 8000;
export const EXPECT_STORE_KEY = 'expectations';
