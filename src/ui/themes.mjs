// src/ui/themes.mjs
// 世界引擎界面皮肤注册表（六套可一键切换主题）

export const DEFAULT_THEME = 'classical-ink';

export const THEMES = Object.freeze([
  {
    id: 'classical-ink',
    label: '古典·墨纸',
    short: '墨纸',
    swatchBg: '#23201c',
    swatchAccent: '#c47460',
    isClassical: true,
  },
  {
    id: 'classical-silk',
    label: '古典·素纱',
    short: '素纱',
    swatchBg: '#f4efe4',
    swatchAccent: '#94604d',
    isClassical: true,
  },
  {
    id: 'obsidian-gold',
    label: '曜金星图',
    short: '曜金',
    swatchBg: '#12131a',
    swatchAccent: '#d9b36c',
    isClassical: false,
  },
  {
    id: 'frost-glass',
    label: '霜蓝琉璃',
    short: '琉璃',
    swatchBg: '#182334',
    swatchAccent: '#79b8ff',
    isClassical: false,
  },
  {
    id: 'modern-dark',
    label: '极简深色',
    short: '深色',
    swatchBg: '#1a1f26',
    swatchAccent: '#6fd3c4',
    isClassical: false,
  },
  {
    id: 'follow-st',
    label: '跟随酒馆',
    short: '酒馆',
    swatchBg: '#2e2c3d',
    swatchAccent: '#a593ff',
    isClassical: false,
  },
]);

const VALID_IDS = new Set(THEMES.map(t => t.id));

export function normalizeThemeId(id) {
  return VALID_IDS.has(id) ? id : DEFAULT_THEME;
}

export function getThemeMeta(id) {
  const norm = normalizeThemeId(id);
  return THEMES.find(t => t.id === norm) || THEMES[0];
}

export function nextThemeId(id) {
  const norm = normalizeThemeId(id);
  const idx = THEMES.findIndex(t => t.id === norm);
  return THEMES[(idx + 1) % THEMES.length].id;
}
