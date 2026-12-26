// Shared storage contract for one-time "世界期望" entry notice & receipt validation (CAT-08301).
// Leaf module: zero DOM, browser, host, network, clock, or I/O dependencies.

export const RECEIPT_STORAGE_KEY = 'world_engine:expect_notice:v1';
export const RECEIPT_VERSION = 1;
export const MAX_RECEIPTS = 256;

const IDENTITY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Validates that an opaque save identity (from `chatMetadata.integrity`) is safe
 * to use as a per-branch deduplication key. Never accepts display names, empty
 * values, whitespace, control characters, or short/ambiguous strings.
 */
export function isValidChatIdentity(id, forbidden = []) {
  if (typeof id !== 'string') return false;
  if (id !== id.trim()) return false;
  if (!IDENTITY_RE.test(id)) return false;
  for (const bad of forbidden) {
    if (typeof bad === 'string' && bad.trim() && bad.trim() === id) return false;
  }
  return true;
}

