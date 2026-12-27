import {attachAtlas} from './atlas.mjs';
// src/ui/panel.mjs
// 面板外壳：桌面左侧竖栏导航 + 主题切换器 / 手机顶部横条 / 内容区 / 底部状态条。
import { THEMES, normalizeThemeId, getThemeMeta, nextThemeId } from './themes.mjs';

const ICON_COMMON = 'width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';

export const TABS = [
  {
    id: 'overview',
    label: '手记',
    icon: `<svg ${ICON_COMMON}><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/></svg>`,
  },
  {
    id: 'api',
    label: '副 API',
    icon: `<svg ${ICON_COMMON}><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>`,
  },
  {
    id: 'graph',
    label: '人物簿',
    icon: `<svg ${ICON_COMMON}><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.3 10.9l7.4-3.8M8.3 13.1l7.4 3.8"/></svg>`,
  },
  {
    id: 'know',
    label: '知情',
    icon: `<svg ${ICON_COMMON}><path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/></svg>`,
  },
  {
    id: 'book',
    label: '世界书',
    icon: `<svg ${ICON_COMMON}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>`,
  },
  {
    id: 'sim',
    label: '推进',
    icon: `<svg ${ICON_COMMON}><circle cx="12" cy="12" r="9"/><polygon points="10 8 16 12 10 16 10 8"/></svg>`,
  },
  {
    id: 'bridge',
    label: '桥接',
    icon: `<svg ${ICON_COMMON}><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>`,
  },
  {
    id: 'care',
    label: '图谱管理',
    icon: `<svg ${ICON_COMMON}><path d="M3 7l9-4 9 4-9 4-9-4ZM3 12l9 4 9-4M3 17l9 4 9-4"/></svg>`,
  },
  {
    id: 'log',
    label: '诊断',
    icon: `<svg ${ICON_COMMON}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg>`,
  },
];

const SEAL_SVG = `<svg class="we-seal-svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18"/></svg>`;

function renderTabButtons() {
  return TABS.map(t =>
    `<button type="button" class="we-tab" data-tab="${t.id}"><span class="we-tab-ico">${t.icon}</span><span class="we-tab-txt">${t.label}</span></button>`,
  ).join('');
}

function renderThemeButtons() {
  return THEMES.map(th =>
    `<button type="button" class="we-theme-btn" data-theme="${th.id}" title="${th.label}">`
    + `<span class="we-swatch" style="background:${th.swatchBg};box-shadow:inset 0 0 0 2px ${th.swatchAccent}"></span>`
    + `<span class="we-theme-name">${th.short}</span>`
    + `</button>`,
  ).join('');
}

/**
 * options: { settings, onClose, onTab, onOpen, onSettingsChange, onThemeChange }
 */
// A webview may lay out the page at 980px while showing only a phone-sized
// rectangle. Keep the original nodes and focus when that rectangle moves.
function trackViewport(shell, overlay) {
  let active = false, frame = null, viewport = null;
  function fit() {
    frame = null;
    if (!active) return;
    const visible = window.visualViewport;
    // A previously wider panel must not inflate the viewport on rotation.
    const pageWidth = document.documentElement?.clientWidth || window.innerWidth;
    const pageHeight = document.documentElement?.clientHeight || window.innerHeight;
    const width = Math.floor(Math.min(visible?.width || pageWidth, pageWidth));
    const height = Math.floor(Math.min(visible?.height || pageHeight, pageHeight));
    if (!(width > 0 && height > 0)) return;
    const compact = width < 720 || window.innerWidth < 720;
    // A transformed root can make the lower edge of a fixed element follow
    // the document rather than the viewport. Anchor to its measured origin.
    const bounds = overlay.getBoundingClientRect?.();
    const x = (visible?.offsetLeft || 0) - (bounds?.left || 0);
    const y = (visible?.offsetTop || 0) - (bounds?.top || 0);
    const shifted = compact || x || y || width + 1 < window.innerWidth || height + 1 < window.innerHeight;
    shell.classList.toggle('ww-compact', compact);
    shell.classList.toggle('ww-tiny', width < 332);
    shell.classList.toggle('ww-short', height <= 520);
    shell.classList.toggle('ww-fit', Boolean(shifted));
    if (!shifted) return;
    for (const [key, value] of Object.entries({x, y, width, height})) {
      shell.style.setProperty?.('--ww-view-' + key, value + 'px');
    }
  }
  function schedule() {
    if (frame != null || !active) return;
    if (typeof window.requestAnimationFrame === 'function') frame = window.requestAnimationFrame(fit);
    else fit();
  }
  function start() {
    if (!active) {
      active = true;
      viewport = window.visualViewport;
      window.addEventListener('resize', schedule);
      window.addEventListener('orientationchange', schedule);
      viewport?.addEventListener?.('resize', schedule);
      viewport?.addEventListener?.('scroll', schedule);
    }
    if (frame != null) window.cancelAnimationFrame?.(frame);
    fit();
  }
  function stop() {
    if (!active) return;
    active = false;
    window.removeEventListener?.('resize', schedule);
    window.removeEventListener?.('orientationchange', schedule);
    viewport?.removeEventListener?.('resize', schedule);
    viewport?.removeEventListener?.('scroll', schedule);
    if (frame != null) window.cancelAnimationFrame?.(frame);
    frame = viewport = null;
  }
  return {start, stop};
}

export function createPanel(options = {}) {
  const { settings = {}, onClose, onSettingsChange, onThemeChange } = options;

  const overlay = document.createElement('div');
  overlay.className = 'we-overlay we-root';

  const shell = document.createElement('div');
  shell.className = 'we-shell we-root ww-atlas jr-shell';
  shell.setAttribute('role', 'dialog');
  shell.setAttribute('aria-label', '世界引擎面板');

  shell.innerHTML = `
    <div class="we-layout">
      <aside class="we-sidebar">
        <div class="we-brand">
          <span class="we-seal" aria-hidden="true">
            <span class="we-seal-char">伪</span>
            ${SEAL_SVG}
          </span>
          <div class="we-brand-text">
            <span class="we-brand-name">伪世界</span>
            <span class="we-brand-sub">世界引擎</span>
          </div>
        </div>
        <nav class="we-nav" aria-label="功能导航">
          ${renderTabButtons()}
        </nav>
        <div class="we-theme-box">
          <div class="we-theme-title">界面皮肤</div>
          <div class="we-theme-grid">
            ${renderThemeButtons()}
          </div>
        </div>
      </aside>
      <div class="we-main">
        <div class="we-head">
          <div class="we-head-brand">
            <span class="we-seal" aria-hidden="true">
              <span class="we-seal-char">伪</span>
              ${SEAL_SVG}
            </span>
            <span class="we-brand-name">伪世界</span>
          </div>
          <span class="we-page-title">概览</span>
          <span class="we-head-badges"></span>
          <span class="we-spacer"></span>
          <button type="button" class="we-theme-cycle" title="切换界面皮肤">墨纸</button>
          <button type="button" class="we-close" aria-label="关闭">✕</button>
        </div>
        <div class="we-mobile-tabs" aria-label="功能导航">
          ${renderTabButtons()}
        </div>
        <div class="we-body"></div>
        <div class="we-foot">
          <span class="we-foot-main">主线 —</span>
          <span class="we-foot-prov">副 API —</span>
          <span class="we-foot-sim">今日 —</span>
          <span class="we-foot-ver">v0.9.8</span>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);
  document.body.appendChild(shell);

  const body = shell.querySelector('.we-body');
  const badges = shell.querySelector('.we-head-badges');
  const pageTitle = shell.querySelector('.we-page-title');
  const cycleBtn = shell.querySelector('.we-theme-cycle');

  let activeTab = settings?.lastTab && TABS.some(t => t.id === settings.lastTab) ? settings.lastTab : 'overview';
  let activeTheme = normalizeThemeId(settings?.theme);
  let opened = false;
  const atlas = attachAtlas({shell,body,tabs:TABS,themes:THEMES,setTab,setTheme,close,readJournal:options.readJournal,followJournal:options.followJournal,
    current:()=>({tab:activeTab,theme:activeTheme}),ball:options.ball});

  function setTheme(themeId, persist = true) {
    const norm = normalizeThemeId(themeId);
    const meta = getThemeMeta(norm);
    activeTheme = norm;
    shell.dataset.weTheme = norm;
    shell.dataset.weClassical = String(Boolean(meta.isClassical));
    overlay.dataset.weTheme = norm;

    for (const btn of shell.querySelectorAll('.we-theme-btn')) {
      btn.classList.toggle('we-active', btn.dataset.theme === norm);
    }
    if (cycleBtn) {
      cycleBtn.textContent = meta.short;
      cycleBtn.setAttribute('aria-label', `当前皮肤：${meta.label}，点击切换`);
    }

    const changed = settings && settings.theme !== norm;
    if (settings) settings.theme = norm;
    try { onThemeChange?.(norm); } catch { /* ignore */ }
    if (persist && changed) {
      try { onSettingsChange?.(); } catch { /* ignore */ }
    }
  }

  function setTab(id) {
    const meta = TABS.find(t => t.id === id);
    if (!meta) return;
    activeTab = id;
    const changed = settings && settings.lastTab !== id;
    if (settings) settings.lastTab = id;
    if (changed) { try { onSettingsChange?.(); } catch { /* ignore */ } }

    if (pageTitle) pageTitle.textContent = meta.label;
    for (const btn of shell.querySelectorAll('.we-tab')) {
      btn.classList.toggle('we-active', btn.dataset.tab === id);
    }
    for (const pane of body.querySelectorAll('.we-pane')) {
      pane.classList.toggle('we-active', pane.dataset.tab === id);
    }
    atlas.activate(id);
    try { options.onTab?.(id); } catch { /* ignore */ }
  }

  function setBadges(list = []) {
    badges.innerHTML = list
      .map(b => `<span class="we-badge we-${b.kind || 'off'}">${b.text}</span>`)
      .join(' ');
  }

  function setFoot({ main, provider, sim, version }) {
    if (main !== undefined) shell.querySelector('.we-foot-main').textContent = `主线 ${main}`;
    if (provider !== undefined) shell.querySelector('.we-foot-prov').textContent = `副 API ${provider}`;
    if (sim !== undefined) shell.querySelector('.we-foot-sim').textContent = sim;
    if (version !== undefined) shell.querySelector('.we-foot-ver').textContent = version;
  }

  const viewport = trackViewport(shell, overlay);
  function restore() {
    for (const el of [overlay, shell]) {
      if (!el.isConnected) document.body.appendChild(el);
    }
    if (shell.classList.contains('we-show')) viewport.start();
  }
  function open() {
    restore();
    overlay.classList.add('we-show');
    shell.classList.add('we-show');
    viewport.start();
    atlas.refreshJournal?.();
    if (!opened) {
      opened = true;
      setTimeout(() => setTab(activeTab), 0);
    } else {
      setTab(activeTab);
    }
    try { options.onOpen?.(); } catch { /* ignore */ }
  }

  function close() {
    viewport.stop();
    atlas.clearJournal?.();
    atlas.dismiss();
    shell.querySelector('.we-sky-lights')?.replaceChildren?.();
    overlay.classList.remove('we-show');
    shell.classList.remove('we-show');
    try { onClose?.(); } catch { /* ignore */ }
  }

  function toggle() {
    if (shell.classList.contains('we-show')) close();
    else open();
  }

  /** 注入内容区（只应调用一次） */
  function setContent(node) {
    body.innerHTML = '';
    body.appendChild(node);
    atlas.decorate();
    setTab(activeTab);
  }

  // 事件绑定
  shell.querySelector('.we-close').addEventListener('click', close);
  overlay.addEventListener('click', close);

  const onTabClick = e => {
    const btn = e.target?.closest?.('.we-tab');
    const id = btn?.dataset?.tab;
    if (id) { const again=id===activeTab;setTab(id); if(id==='graph') body.querySelector('[data-sub="actors"]')?.click?.(); if(id==='overview'&&again)atlas.home?.(); }
  };
  shell.querySelector('.we-nav').addEventListener('click', onTabClick);
  shell.querySelector('.we-mobile-tabs').addEventListener('click', onTabClick);

  shell.querySelector('.we-theme-grid').addEventListener('click', e => {
    const btn = e.target?.closest?.('.we-theme-btn');
    const id = btn?.dataset?.theme;
    if (id) setTheme(id, true);
  });
  cycleBtn.addEventListener('click', () => {
    setTheme(nextThemeId(activeTheme), true);
  });

  // ESC 关闭 + 焦点陷阱
  function onKey(e) {
    if (!shell.classList.contains('we-show')) return;
    if (e.defaultPrevented) return;
    if (e.key === 'Escape') { e.preventDefault(); if (atlas.showing()) atlas.dismiss(); else close(); return; }
    if (e.key === 'Tab') {
      const focusables=Array.from(shell.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
        .filter(el=>!el.disabled && !el.closest('[inert],[hidden]') && el.getClientRects?.().length);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }
  document.addEventListener('keydown', onKey);

  // 初始化主题
  setTheme(activeTheme, false);

  return {
    shell, overlay, body,
    open, close, restore, toggle, setTab, setContent, setBadges, setFoot, setTheme,
    refreshJournal:atlas.refreshJournal,clearJournal:atlas.clearJournal,reveal:atlas.reveal,
    get activeTab() { return activeTab; },
    get activeTheme() { return activeTheme; },
    isOpen: () => shell.classList.contains('we-show'),
    destroy() {
      viewport.stop();
      atlas.dispose();
      document.removeEventListener('keydown', onKey);
      overlay.remove();
      shell.remove();
    },
  };
}
