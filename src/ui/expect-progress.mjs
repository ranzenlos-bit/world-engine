// Pure UI formatter for Stage 04 progress badges (CAT-08302-04).
// Zero imports from core, host, network, or save layers.

const STATUS_LABELS = {
  active: '进行中',
  achieved: '已达成',
  abandoned: '已放弃',
  faded: '已淡化',
  undecided: '证据不足',
};

export function formatExpectProgressBadge(item, progress) {
  if (!item?.id) return '';
  if (item.kind === 'boundary') return '生效边界';
  if (item.kind === 'preference') return '生效偏好';
  const rec = progress?.byId?.[item.id];
  if (!rec) return '';
  const label = STATUS_LABELS[rec.status] || '';
  if (!label) return '';
  if (rec.status === 'achieved' && rec.sourceFloors?.length) {
    return `${label} · #${rec.sourceFloors[0]}`;
  }
  return label;
}
