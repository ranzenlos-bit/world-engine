// Pure UI summary helper for Stage 03 guidance mode (CAT-08302-04).
// Zero imports from core, host, network, or save layers.

export function formatExpectGuideStatus({ mode = 'local-only', activeCount = 0 } = {}) {
  if (!activeCount) return '当前未设置期望，保持默认呈现。';
  return mode === 'local-only'
    ? `当前仅对已有合格线索做本地筛选与轻量排序（生效 ${activeCount} 项），不额外调用模型。`
    : '';
}
