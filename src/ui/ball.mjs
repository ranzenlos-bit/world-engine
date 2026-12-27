// src/ui/ball.mjs
// 星轨入口：拖动 / 吸附左右边缘 / 状态点 / 随主题换肤。
// 鼠标与触摸统一用 pointer 事件。
import { normalizeThemeId, getThemeMeta } from './themes.mjs';

const DRAG_THRESHOLD = 5;
const TOUCH_SLOP = 10;
const LONG_PRESS_MS = 600;
const EDGE_MARGIN = 8;

function isMobile() {
  return typeof window !== 'undefined' && (window.visualViewport?.width || window.innerWidth) < 720;
}

/** 圆形入口的实际触控范围 */
function metrics() {
  const side=isMobile()?50:54; return { w: side, h: side };
}

/**
 * options: { settings, onOpen, onHide, onSettingsChange }
 */
export function createBall(options = {}) {
  const { settings = {}, onOpen, onHide, onSettingsChange } = options;

  const el = document.createElement('div');
  el.className = 'we-edge we-edge-right we-root';
  el.id = 'we-world-ball';
  el.classList.add('we-world-ball');
  el.setAttribute('role', 'button');
  el.setAttribute('tabindex', '0');
  el.setAttribute('aria-label', '伪世界 · 打开世界引擎，可拖动或用方向键移位');
  el.setAttribute('title','轻点打开 · 拖动贴边 · 长按显示菜单');
  el.innerHTML = [
    '<span class="we-edge-sigil" aria-hidden="true">',
    '<span class="we-seal-char">伪</span>',
    '<svg class="we-seal-svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18"/></svg>',
    '</span>',
    '<i class="we-edge-icon fa-solid fa-chevron-left"></i>',
    '<span class="we-edge-dot"></span>',
  ].join('');

  const menu = document.createElement('div');
  menu.className = 'we-ballmenu we-root';
  menu.innerHTML = '<button data-act="open">打开面板</button><button data-act="hide">隐藏悬浮球</button><button data-act="left">贴到左边</button><button data-act="right">贴到右边</button>';

  let side = settings?.ballSide === 'left' ? 'left' : 'right';
  let y = Number.isFinite(settings?.ballY) ? settings.ballY : null;
  let dragging = false, moved = false;
  let startX = 0, startY = 0, originY = 0;
  let pressTimer = null, activePointer = null, threshold = DRAG_THRESHOLD;

  function apply(yy, s = side) {
    const m = metrics();
    const vv = window.visualViewport;
    const visibleTop = vv?.offsetTop || 0;
    const visibleLeft = vv?.offsetLeft || 0;
    const maxY = visibleTop + (vv?.height || window.innerHeight) - m.h - 8;
    const clamped = Math.min(Math.max(visibleTop+8, yy), Math.max(visibleTop+8, maxY));
    side = s;
    el.dataset.side = side;
    el.classList.toggle('we-edge-left', side === 'left');
    el.classList.toggle('we-edge-right', side === 'right');
    // A third-party dock owns positioning while it hosts our original button.
    if (el.isConnected && el.parentNode && el.parentNode !== document.body) return clamped;
    el.style.top = `${Math.round(clamped)}px`;
    if (vv?.width && (visibleLeft || vv.width < window.innerWidth - 1)) {
      el.style.right = 'auto';
      el.style.left = Math.round(visibleLeft + (side === 'left' ? EDGE_MARGIN : Math.max(EDGE_MARGIN, vv.width - m.w - EDGE_MARGIN)))+'px';
    } else {
      el.style[side === 'left' ? 'right' : 'left'] = 'auto';
      el.style[side === 'left' ? 'left' : 'right'] = `${EDGE_MARGIN}px`;
    }
    return clamped;
  }

  function defaultY() {
    return Math.round(window.innerHeight * 0.42);
  }

  function save() {
    if (settings) {
      settings.ballSide = side;
      settings.ballY = Math.round(y ?? 0);
    }
    try { onSettingsChange?.(); } catch { /* ignore */ }
  }

  // ── 拖拽（只改纵向，横向自动吸附边缘）──
  el.addEventListener('pointerdown', e => {
    if (dragging || e.isPrimary === false) return;
    if (el.parentNode && el.parentNode !== document.body) { moved = false; return; }
    if (e.button !== undefined && e.button !== 0) return;
    dragging = true; moved = false;
    activePointer = e.pointerId;
    threshold = e.pointerType === 'touch' ? TOUCH_SLOP : DRAG_THRESHOLD;
    startX = e.clientX; startY = e.clientY;
    const r = el.getBoundingClientRect();
    originY = r.top;
    el.classList.add('we-dragging');
    try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    pressTimer = setTimeout(() => { pressTimer = null; moved = true; openMenu(); }, LONG_PRESS_MS);
    e.preventDefault();
  });

  el.addEventListener('pointermove', e => {
    if (!dragging || e.pointerId !== activePointer) return;
    const dy = e.clientY - startY;
    const dx = e.clientX - startX;
    if (!moved && Math.hypot(dx, dy) > threshold) {
      moved = true;
      if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
    }
    if (moved) {
      // 拖到屏幕另一侧就翻边
      const vv = window.visualViewport;
      const nextSide = e.clientX < (vv?.offsetLeft || 0) + (vv?.width || window.innerWidth) / 2 ? 'left' : 'right';
      y = apply(originY + dy, nextSide);
    }
  });

  function endDrag(e) {
    if (!dragging || e.pointerId !== activePointer) return;
    dragging = false;
    activePointer = null;
    el.classList.remove('we-dragging');
    if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
    if (e.type === 'pointercancel' || e.type === 'lostpointercapture') moved = false;
    if (moved && el.parentNode === document.body) save();
    try { el.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
  }
  el.addEventListener('pointerup', endDrag);
  el.addEventListener('pointercancel', endDrag);
  el.addEventListener('lostpointercapture', endDrag);

  el.addEventListener('click', e => {
    if (moved && el.parentNode === document.body) { moved = false; return; }
    moved = false;
    e.stopPropagation();
    onOpen?.();
  });

  el.addEventListener('contextmenu', e => { e.preventDefault(); openMenu(); });

  el.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen?.(); }
    else if(['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();
      const delta=e.key==='ArrowUp'?-16:e.key==='ArrowDown'?16:0;
      y=apply((y??defaultY())+delta,e.key==='ArrowLeft'?'left':e.key==='ArrowRight'?'right':side);
      save();
    }
  });

  // ── 菜单 ──
  function openMenu() {
    const r = el.getBoundingClientRect();
    document.body.appendChild(menu);
    menu.classList.add('we-show');
    const mw = 140;
    const left = side === 'left' ? r.right + 8 : r.left - mw - 8;
    const top = Math.min(Math.max(8, r.top), window.innerHeight - 160);
    menu.style.left = `${Math.round(Math.max(8, left))}px`;
    menu.style.top = `${Math.round(top)}px`;
    // The button needs to stay under the pointer through pointerup and click.
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('keydown', dismissOnEscape, true);
  }
  function dismissOutside(event) {
    if (!menu.contains(event.target)) closeMenu();
  }
  function dismissOnEscape(event) {
    if (event.key === 'Escape') { closeMenu(); el.focus?.(); }
  }
  function closeMenu() {
    menu.classList.remove('we-show');
    document.removeEventListener('pointerdown', dismissOutside, true);
    document.removeEventListener('keydown', dismissOnEscape, true);
  }

  menu.addEventListener('click', e => {
    const act = e.target?.dataset?.act;
    closeMenu();
    if (act === 'open') onOpen?.();
    else if (act === 'hide') { hide(); onHide?.(); }
    else if (act === 'left' || act === 'right') { y = apply(y ?? defaultY(), act); save(); }
  });

  // ── 对外 ──
  function mount() {
    if (!el.isConnected) document.body.appendChild(el);
    y = apply(y ?? defaultY(), side);
    const hidden = settings?.ballHidden === true;
    el.classList.toggle('we-hidden', hidden);
  }

  function show() {
    if (settings) settings.ballHidden = false;
    el.classList.remove('we-hidden');
    if (!el.isConnected) mount();
    else reflow();
    save();
  }

  function hide() {
    if (settings) settings.ballHidden = true;
    el.classList.add('we-hidden');
    save();
  }

  function setTheme(themeId) {
    const id = normalizeThemeId(themeId);
    const meta = getThemeMeta(id);
    el.dataset.weTheme = id;
    el.dataset.weClassical = String(Boolean(meta.isClassical));
    menu.dataset.weTheme = id;
  }

  /** 状态：on|warn|error|off；badge 控制小圆点 */
  function setState(state, badgeCount = 0) {
    el.dataset.state = state || 'off';
    const dot = el.querySelector('.we-edge-dot');
    if (dot) dot.classList.toggle('we-dot-show', badgeCount > 0);
  }

  // A temporary keyboard or zoom must not overwrite the saved docking height.
  function reflow() { if (!dragging) apply(y ?? defaultY(), side); }

  window.addEventListener('resize', () => { try { reflow(); } catch { /* ignore */ } });
  window.visualViewport?.addEventListener?.('resize', reflow);
  window.visualViewport?.addEventListener?.('scroll', reflow);
  setTheme(settings?.theme);

  return {
    el, menu, mount, show, hide, setState, setTheme, reflow,
    resetPosition(){y=apply(defaultY(),"right");save()},
    isHidden: () => settings?.ballHidden === true,
    side: () => side,
  };
}
