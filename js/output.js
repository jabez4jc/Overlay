// ─────────────────────────────────────────────────────────────────────────────
// output.js  —  Chroma Key Overlay Output Window Logic
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

// Read the session ID from the URL (?session=...) so this output window
// only communicates with its paired control panel, not with other sessions.
function sanitizeSessionId(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 40) || 'default';
}

const SESSION_ID   = sanitizeSessionId(new URLSearchParams(location.search).get('session'));
const CHANNEL_NAME = 'reference-overlay-' + SESSION_ID;
const LS_KEY       = 'referenceOverlayState-' + SESSION_ID;

// ── Stage scaling ────────────────────────────────────────────────────────────
// Graphics are sized in px for a 1920-wide frame. Wider outputs (1440p, 4K, 8K) lay out at
// 1920 and scale up, so they match 1080p at full sharpness.
const STAGE_WIDTH = 1920;
const stage = document.getElementById('stage');

function fitStage() {
  const scale = Math.max(1, window.innerWidth / STAGE_WIDTH);
  const root = document.documentElement.style;
  if (scale === 1) {
    root.removeProperty('--vw');
    root.removeProperty('--vh');
    root.removeProperty('--stage-scale');
    stage.style.transform = '';
    return;
  }
  root.setProperty('--vw', `${STAGE_WIDTH / 100}px`);
  root.setProperty('--vh', `${window.innerHeight / scale / 100}px`);
  root.setProperty('--stage-scale', scale);
  stage.style.transform = `scale(${scale})`;
}
fitStage();
window.addEventListener('resize', fitStage);

// Custom templates may use vw and vh: point them at the stage, which is what gets scaled.
function stageUnits(css) {
  return css.replace(/(?<![\w.-])([+-]?\d*\.?\d+)v([wh])\b/g, 'calc($1 * var(--v$2))');
}

// DOM refs — standard lower-third structure
const body     = document.getElementById('output-body');
const ltWrap   = document.getElementById('lt-wrap');
const ltRoot   = document.getElementById('lt-root');
const ltAccent = document.getElementById('lt-accent');
const ltLogo   = document.getElementById('lt-logo');
let ltLogoSize = 110;    // lower-third logo Size setting (fitLtLogoSpace)
let ltFixedHeight = 0;  // Bar height setting, 0 = automatic
const ltText   = document.getElementById('lt-text');
const ltLine1  = document.getElementById('lt-line1');
const ltLine2  = document.getElementById('lt-line2');
const outputLogo = document.getElementById('output-logo');

// DOM refs — custom template container
const ltCustomWrap = document.getElementById('lt-custom-wrap');
const ltCustom     = document.getElementById('lt-custom');

// DOM refs — ticker tape
const tickerWrap  = document.getElementById('ticker-wrap');
const tickerBar   = document.getElementById('ticker-bar');
const tickerBadge = document.getElementById('ticker-badge');
const tickerText  = document.getElementById('ticker-text');

// Media (image / slide) layer
const mediaLayer = document.getElementById('media-layer');
const mediaImg   = document.getElementById('media-img');
// ATEM PNG export is lower-third graphics only (same rule as the ticker).
const IS_PNG_EXPORT = new URLSearchParams(location.search).get('exportPng') === '1';
// transparent=1: the Lyrics Bridge captures this page for NDI®, which carries alpha, so never paint a chroma colour
const FORCE_TRANSPARENT = IS_PNG_EXPORT || new URLSearchParams(location.search).get('transparent') === '1';
if (FORCE_TRANSPARENT) body.classList.add('chroma-transparent'); // the PNG carries alpha, never a chroma colour

// Tracks whether the custom template is active, so showOverlay knows which path to use
let usingCustomTemplate = false;
// Tracks the most recently applied settings so showOverlay can access them
let currentSettings = {};
let currentOverlayData = null;
let statePollTimer = null;
let lastStateUpdatedAt = 0;

const FONT_FALLBACK_STACK = "'Noto Sans Devanagari', 'Noto Sans Tamil', 'Noto Sans Telugu', 'Noto Sans Malayalam', 'Noto Sans Kannada', sans-serif";
const DEFAULT_TEXT_EFFECTS = {
  line1: { fontWeight: 700, italic: false, fontScale: 1, useCustomColor: false, fontColor: '#ffffff', shadowColor: '#000000', shadowAngle: 120, shadowDepth: 6, shadowBlur: 8, shadowOpacity: 0.85, strokeColor: '#000000', strokeWidth: 0 },
  line2: { fontWeight: 400, italic: false, fontScale: 1, useCustomColor: false, fontColor: '#ffffff', shadowColor: '#000000', shadowAngle: 120, shadowDepth: 4, shadowBlur: 6, shadowOpacity: 0.75, strokeColor: '#000000', strokeWidth: 0 },
};

function resolvedFontFamily(fontValue) {
  const raw = (fontValue || '').trim() || "'Cinzel', serif";
  return raw.includes('Noto Sans')
    ? `${raw}, sans-serif`
    : `${raw}, ${FONT_FALLBACK_STACK}`;
}

function hexToRgba(hex, alpha) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex || '').trim());
  if (!m) return `rgba(0,0,0,${Math.max(0, Math.min(1, alpha))})`;
  const r = parseInt(m[1], 16);
  const g = parseInt(m[2], 16);
  const b = parseInt(m[3], 16);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r},${g},${b},${a})`;
}


const INLINE_LOWER_THIRD_STYLES = new Set(['inline-duo', 'inline-chip']);
const SCRIPTURE_LOWER_THIRD_STYLES = new Set(['scripture', 'scripture-panel']);
const DIRECTIONAL_LOWER_THIRD_STYLES = new Set([
  'classic',
  'gradient',
  'scripture',
  'scripture-panel',
  'solid',
  'frosted',
  'inline-duo',
  'inline-chip',
]);
const LOWER_THIRD_STYLE_CLASSNAMES = [
  'style-classic', 'style-accent', 'style-minimal', 'style-outline',
  'style-gradient', 'style-scripture', 'style-scripture-panel',
  'style-solid', 'style-split', 'style-frosted',
  'style-inline-duo', 'style-inline-chip',
];
const LOWER_THIRD_BACKGROUND_MODE = Object.freeze({
  classic: 'custom-solid',
  accent: 'transparent',
  minimal: 'transparent',
  outline: 'transparent',
  gradient: 'custom-gradient',
  scripture: 'custom-gradient',
  'scripture-panel': 'custom-solid',
  solid: 'style-defined',
  split: 'custom-solid',
  frosted: 'style-defined',
  'inline-duo': 'custom-solid',
  'inline-chip': 'custom-solid',
});

function getLowerThirdBackgroundMode(style) {
  return LOWER_THIRD_BACKGROUND_MODE[style] || 'custom-solid';
}


function applyStyleAwareLowerThirdBackground(ltTextEl, settings) {
  if (!ltTextEl || !settings) return;
  const style = settings.style || 'gradient';
  const bgColor = settings.ltBgColor || '#000000';
  const bgOpacity = Math.max(0, Math.min(1, parseFloat(settings.ltBgOpacity ?? 0.88)));
  const mode = getLowerThirdBackgroundMode(style);

  ltTextEl.style.background = '';

  if (mode === 'transparent') {
    ltTextEl.style.background = 'transparent';
    return;
  }

  if (mode === 'custom-gradient') {
    const start = hexToRgba(bgColor, Math.max(0, Math.min(1, bgOpacity * 1.05)));
    const mid = hexToRgba(bgColor, Math.max(0, Math.min(1, bgOpacity * 0.72)));
    const end = hexToRgba(bgColor, 0);
    const direction = settings.lowerThirdDirection === 'rtl' ? '270deg' : '90deg';
    ltTextEl.style.background = `linear-gradient(${direction}, ${start} 0%, ${mid} 62%, ${end} 100%)`;
    return;
  }

  if (mode === 'custom-solid') {
    ltTextEl.style.background = hexToRgba(bgColor, bgOpacity);
    return;
  }

  // style-defined: preserve CSS-defined background for the selected style.
}

// Line 2 layout. Inline styles: one line. Auto lines (the default for Bible verses, and always
// for the Scripture styles unless Multiline is on): as many lines as the text needs, up to 6,
// shrinking the text (to 70% at most) when a passage needs more. Multiline: up to Max Lines.
const LINE2_AUTO_MAX_LINES = 6;
const LINE2_AUTO_MIN_SCALE = 0.7;
function getLine2Layout(settings, data) {
  const style = settings?.style || 'gradient';
  if (INLINE_LOWER_THIRD_STYLES.has(style)) return { wrap: false, maxLines: 1, fit: false };
  const auto = settings?.line2AutoLines ?? (data?.type === 'bible');
  if (auto || (SCRIPTURE_LOWER_THIRD_STYLES.has(style) && !settings?.line2Multiline)) {
    return { wrap: true, maxLines: LINE2_AUTO_MAX_LINES, fit: true };
  }
  if (settings?.line2Multiline) {
    return { wrap: true, maxLines: Math.max(1, Math.min(6, parseInt(settings.line2MaxLines || 2, 10))), fit: false };
  }
  return { wrap: false, maxLines: 1, fit: false };
}

function applyLine2Layout(line2El, settings, data) {
  if (!line2El) return;
  const { wrap, maxLines, fit } = getLine2Layout(settings, data);
  const hasLine2 = !!(line2El.textContent || '').trim();
  line2El.style.whiteSpace = wrap ? 'normal' : 'nowrap';
  line2El.style.overflow = 'hidden';
  line2El.style.textOverflow = wrap ? 'clip' : 'ellipsis';
  line2El.style.display = !hasLine2 ? 'none' : (wrap ? '-webkit-box' : 'block');
  line2El.style.webkitBoxOrient = wrap ? 'vertical' : '';
  line2El.style.webkitLineClamp = wrap ? String(maxLines) : '';
  line2El.style.lineClamp = wrap ? String(maxLines) : '';
  const base = parseFloat(line2El.dataset.styleSize);
  if (!base) return;
  line2El.style.fontSize = `${base}px`; // start from the operator's size so refits don't drift
  if (!fit || !hasLine2) return;
  // Clipped when the hidden text is more than half a line (glyphs overshoot the box by a pixel or two).
  const clipped = () => line2El.scrollHeight - line2El.clientHeight > parseFloat(getComputedStyle(line2El).lineHeight) / 2;
  if (!clipped()) return;
  let low = base * LINE2_AUTO_MIN_SCALE, high = base;
  for (let i = 0; i < 8; i += 1) {
    const mid = (low + high) / 2;
    line2El.style.fontSize = `${mid}px`;
    if (clipped()) high = mid; else low = mid;
  }
  line2El.style.fontSize = `${Math.floor(low * 10) / 10}px`; // round down: rounding up can overflow again
}

// The text is fitted by measuring it, so this comes after the bar height and the room for the logo.
function fitOverlayText() {
  if (!currentOverlayData || usingCustomTemplate) return;
  applyLine2Layout(ltLine2, currentSettings, currentOverlayData);
  fitCustomTextToBox(currentOverlayData);
}

// Web fonts load on first use and swap in, so a fit made with the fallback font is refit.
document.fonts?.addEventListener?.('loadingdone', fitOverlayText);

function getLineTextEffect(s, key) {
  return { ...DEFAULT_TEXT_EFFECTS[key], ...(s?.textEffects?.[key] || {}) };
}

// Text Effects shadow and stroke apply only when switched on; when off, the
// selected Overlay Style keeps its own text treatment (outline, halo, none).
function applyLineEffectToEl(el, effect) {
  if (!el || !effect) return;
  el.style.fontWeight = String(effect.fontWeight || '');
  el.style.fontStyle = effect.italic ? 'italic' : '';
  el.style.color = effect.useCustomColor ? (effect.fontColor || '#ffffff') : '';
  const depth = Math.max(0, parseFloat(effect.shadowDepth) || 0);
  const angle = ((parseFloat(effect.shadowAngle) || 0) % 360) * (Math.PI / 180);
  const blur = Math.max(0, parseFloat(effect.shadowBlur) || 0);
  const opacity = Math.max(0, Math.min(1, parseFloat(effect.shadowOpacity) || 0));
  const x = Math.cos(angle) * depth;
  const y = Math.sin(angle) * depth;
  const shadowColor = hexToRgba(effect.shadowColor, opacity);
  el.style.textShadow = effect.shadowEnabled === false ? ''
    : (depth > 0 || blur > 0)
      ? `${x.toFixed(1)}px ${y.toFixed(1)}px ${blur.toFixed(1)}px ${shadowColor}`
      : 'none';
  const strokeWidth = Math.max(0, parseFloat(effect.strokeWidth) || 0);
  el.style.webkitTextStroke = (effect.strokeEnabled !== false && strokeWidth > 0)
    ? `${strokeWidth.toFixed(1)}px ${effect.strokeColor || '#000000'}`
    : '';
}

function applyLineTextEffects(s) {
  const l1 = getLineTextEffect(s, 'line1');
  const l2 = getLineTextEffect(s, 'line2');
  applyLineEffectToEl(ltLine1, l1);
  applyLineEffectToEl(ltLine2, l2);

  if (ltLine1) {
    ltLine1.style.fontSize = '';
    const base = parseFloat(getComputedStyle(ltLine1).fontSize) || 28;
    const scale = Math.max(0.3, parseFloat(l1.fontScale) || 1);
    ltLine1.style.fontSize = `${(base * scale).toFixed(1)}px`;
    ltLine1.dataset.styleSize = (base * scale).toFixed(1); // the operator's size; text fitting starts here
  }
  if (ltLine2) {
    ltLine2.style.fontSize = '';
    const base = parseFloat(getComputedStyle(ltLine2).fontSize) || 18;
    const scale = Math.max(0.3, parseFloat(l2.fontScale) || 1);
    ltLine2.style.fontSize = `${(base * scale).toFixed(1)}px`;
    ltLine2.dataset.styleSize = (base * scale).toFixed(1); // the operator's size; Auto lines starts here
  }
}

// ── window.postMessage listener ───────────────────────────────────────────────
window.addEventListener('message', e => {
  if (location.protocol !== 'file:' && e.origin !== location.origin) return;
  if (e.data && typeof e.data === 'object' && e.data.action) {
    handleMessage(e.data);
  }
});

// ── BroadcastChannel listener ─────────────────────────────────────────────────
let channel = null;
try {
  channel = new BroadcastChannel(CHANNEL_NAME);
  channel.onmessage = e => handleMessage(e.data);
} catch (_) {}

// ── LocalStorage fallback listener ────────────────────────────────────────────
let lastTs = 0;
window.addEventListener('storage', e => {
  if (e.key === LS_KEY && e.newValue) {
    try {
      const msg = JSON.parse(e.newValue);
      if (msg._ts && msg._ts > lastTs) { lastTs = msg._ts; handleMessage(msg); }
    } catch (_) {}
  }
});

// ── DOMContentLoaded ──────────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
  // Label output window with session ID; hidden by default until Settings enables it
  const watermark = document.getElementById('session-watermark');
  if (watermark) {
    watermark.textContent    = '#' + SESSION_ID;
    watermark.style.display  = 'none';   // hidden until operator enables it in Settings
  }
  const titleEl = document.getElementById('output-title');
  if (titleEl) titleEl.textContent = 'Output — #' + SESSION_ID;

  applyInitialSettings();
  if (location.protocol === 'file:') restoreLastState(); // otherwise the server says what is on air
  initWebSocket();
  startStatePolling();
});

// ── Message Handler ───────────────────────────────────────────────────────────
// An output in the same browser as the control page gets every message several ways
// (window, BroadcastChannel, localStorage and server): acting on each would restart the transition.
const handledIds = new Set();

function handleMessage(msg) {
  if (!msg || !msg.action) return;
  if (msg._id) {
    if (handledIds.has(msg._id)) return;
    handledIds.add(msg._id);
    if (handledIds.size > 50) handledIds.delete(handledIds.values().next().value);
  }
  switch (msg.action) {
    case 'show':
      if (msg.settings) applySettings(msg.settings);
      showOverlay(msg.data);
      break;
    case 'clear':
      hideOverlay();
      break;
    case 'settings':
      applySettings(msg.settings);
      break;
    case 'show-ticker':
      showTicker(msg.data);
      break;
    case 'clear-ticker':
      hideTicker();
      break;
    case 'show-media':
      showMedia(msg.data);
      break;
    case 'clear-media':
      hideMedia();
      break;
    case 'media-window':
      if (msg.data && typeof msg.data === 'object') {
        mediaLayer.style.clipPath = mediaClipPath(msg.data);
        placeMediaImage(mediaImg, msg.data);
        currentMediaWindow = msg.data;
        updateLyricsPlacement();
      }
      break;
  }
}

// ── Show / Hide ───────────────────────────────────────────────────────────────
function showOverlay(data) {
  if (!data) return;
  currentOverlayData = data;
  updateLyricsPlacement(false);

  if (usingCustomTemplate) {
    // Substitute template variables and inject into custom container
    renderCustomTemplate(currentSettings, data);
    ltCustomWrap.classList.remove('visible');
    void ltCustomWrap.offsetWidth;   // force reflow so transition fires
    ltCustomWrap.classList.add('visible');
  } else {
    ltLine1.textContent   = data.line1 || '';
    ltLine2.textContent   = data.line2 || '';
    applyCustomTextLayout(data);
    const wasCustom = ltRoot.classList.contains('type-custom');
    ltRoot.classList.toggle('type-custom', data.type === 'custom');
    // Custom text has its own CSS size, and the operator's sizes are measured from CSS: remeasure on a type change,
    // so a custom Take after a Bible or Speaker Take starts from the same size as one after a custom Take.
    if (wasCustom !== (data.type === 'custom') && currentSettings) applyLineTextEffects(currentSettings);
    applyLine2Layout(ltLine2, currentSettings, data);
    ltRoot.classList.remove('visible');
    void ltRoot.offsetWidth;
    ltRoot.classList.add('visible');
    fitCustomTextToBox(data);
  }

  try {
    sessionStorage.setItem('overlayLive', JSON.stringify({ data, ts: Date.now() }));
  } catch (_) {}
}

function applyCustomTextLayout(data) {
  if (!ltLine1) return;
  const isCustom = data?.type === 'custom';
  ltLine1.style.whiteSpace = isCustom ? 'pre-wrap' : '';
  ltLine1.style.overflow = isCustom ? 'visible' : '';
  ltLine1.style.textOverflow = isCustom ? 'clip' : '';
  ltLine1.style.display = isCustom ? 'block' : '';
  ltLine1.style.webkitBoxOrient = '';
  ltLine1.style.webkitLineClamp = '';
  ltLine1.style.lineClamp = '';
  ltLine1.style.overflowWrap = isCustom ? 'anywhere' : '';
  ltLine1.style.wordBreak = isCustom ? 'break-word' : '';
}

function fitCustomTextToBox(data) {
  if (!ltLine1 || !ltText || data?.type !== 'custom') return;
  const lineCount = Math.max(1, Math.min(6, parseInt(data?.customInputLineCount || data?.customLines || 1, 10)));
  // Start from the operator's size (Line 1 text size), not the last fit, so refits don't drift.
  let currentSize = parseFloat(ltLine1.dataset.styleSize);
  if (!currentSize) {
    ltLine1.style.fontSize = '';
    currentSize = parseFloat(getComputedStyle(ltLine1).fontSize) || 28;
  }
  ltLine1.style.fontSize = `${currentSize}px`;
  ltLine1.style.lineHeight = '1.15';

  // Lyrics keep one size from slide to slide: long lines wrap and the bar grows. They shrink
  // only if a fixed bar height (Settings) cannot hold the slide.
  if (data.source) {
    if (ltText.scrollHeight <= ltText.clientHeight + 1) return;
    let low = 10, high = currentSize;
    for (let i = 0; i < 12; i += 1) {
      const mid = (low + high) / 2;
      ltLine1.style.fontSize = `${mid}px`;
      if (ltText.scrollHeight <= ltText.clientHeight + 1) low = mid; else high = mid;
    }
    ltLine1.style.fontSize = `${low}px`;
    return;
  }

  const availableWidth = Math.max(1, ltText.clientWidth);
  const availableHeight = Math.max(1, ltText.clientHeight);
  const maxSizeByHeight = availableHeight / Math.max(1, lineCount * 1.15);
  let low = 10;
  let high = Math.max(low, Math.min(availableHeight, currentSize * 2.8, maxSizeByHeight * 1.45));
  let best = low;

  for (let i = 0; i < 18; i += 1) {
    const mid = (low + high) / 2;
    ltLine1.style.fontSize = `${mid}px`;
    ltLine1.style.lineHeight = '1.15';
    if (ltLine1.scrollWidth <= availableWidth + 1 && ltLine1.scrollHeight <= availableHeight + 1) {
      best = mid;
      low = mid;
    } else {
      high = mid;
    }
  }

  ltLine1.style.fontSize = `${best}px`;
}

function hideOverlay() {
  currentOverlayData = null;
  ltRoot.classList.remove('visible');
  if (ltCustomWrap) ltCustomWrap.classList.remove('visible');
  try { sessionStorage.removeItem('overlayLive'); } catch (_) {}
}

// ── Ticker Show / Hide ────────────────────────────────────────────────────────
function showTicker(data) {
  if (!data || !tickerWrap) return;

  // Apply colors
  tickerBar.style.background = data.bgColor  || '#cc0000';
  tickerBar.style.color      = data.textColor || '#ffffff';

  // Badge label
  tickerBadge.textContent = data.label || 'INFO';
  tickerBadge.style.color = data.textColor || '#ffffff';

  const barHeight = Math.max(24, Math.min(140, parseInt(data.barHeight || 68, 10)));
  const textSize = Math.max(12, Math.min(72, parseInt(data.textSize || 28, 10)));
  const badgeSize = Math.max(10, Math.min(64, parseInt(data.badgeSize || 22, 10)));
  tickerBar.style.height = `${barHeight}px`;
  tickerText.style.fontSize = `${textSize}px`;
  tickerBadge.style.fontSize = `${badgeSize}px`;

  // Position (top / bottom)
  tickerWrap.classList.remove('pos-top');
  if (data.position === 'top') tickerWrap.classList.add('pos-top');

  // Set text content and restart scroll animation
  tickerText.classList.remove('running');
  tickerText.textContent = data.message || '';

  // Compute scroll duration: pixels of travel / speed (px/s)
  // Travel = stage width + text natural width
  void tickerText.offsetWidth; // force layout to get scrollWidth
  const textPx   = tickerText.scrollWidth;
  const totalPx  = stage.clientWidth + textPx;
  const speed    = data.speed || 140; // px/s
  const duration = Math.max(4, totalPx / speed);
  tickerText.style.animationDuration = duration + 's';

  tickerText.classList.add('running');

  // Show the wrap
  tickerWrap.classList.add('visible');

  try {
    sessionStorage.setItem('tickerLive', JSON.stringify({ data, ts: Date.now() }));
  } catch (_) {}
}

function hideTicker() {
  if (!tickerWrap) return;
  tickerWrap.classList.remove('visible');
  // Stop animation after fade-out to save GPU
  setTimeout(() => {
    tickerText.classList.remove('running');
  }, 400);
  try { sessionStorage.removeItem('tickerLive'); } catch (_) {}
}

// ── Media Show / Hide ─────────────────────────────────────────────────────────
// Returns a clip-path that punches the video window (percent of frame) out of the slide.
function mediaClipPath(win) {
  if (!win || !win.enabled) return 'none';
  const x = clampNumber(win.x, 0, 100), y = clampNumber(win.y, 0, 100);
  const r = x + clampNumber(win.w, 0, 100 - x), b = y + clampNumber(win.h, 0, 100 - y);
  return `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x}% ${y}%, ${r}% ${y}%, ${r}% ${b}%, ${x}% ${b}%, ${x}% ${y}%)`;
}

// Split layouts (window spans the full height or full width of the frame): returns the
// image side as a band in percent, { x1, x2, y1, y2 }, so lyrics can sit there; else null.
function splitImageArea(win) {
  if (!win || !win.enabled) return null;
  const x = Number(win.x) || 0, y = Number(win.y) || 0, w = Number(win.w) || 0, h = Number(win.h) || 0;
  if (y <= 0.5 && y + h >= 99.5) {          // side by side
    const left = x, right = 100 - (x + w);
    if (Math.max(left, right) < 10) return null;
    return left >= right ? { x1: 0, x2: x, y1: 0, y2: 100 } : { x1: x + w, x2: 100, y1: 0, y2: 100 };
  }
  if (x <= 0.5 && x + w >= 99.5) {          // stacked
    const top = y, bottom = 100 - (y + h);
    if (Math.max(top, bottom) < 10) return null;
    return top > bottom ? { x1: 0, x2: 100, y1: 0, y2: y } : { x1: 0, x2: 100, y1: y + h, y2: 100 };
  }
  return null;
}

// Confines a lower-third wrap to the image band (null restores the normal placement).
function placeInImageArea(wrapEl, area) {
  if (!wrapEl) return;
  const s = wrapEl.style;
  s.left = area ? `${area.x1}%` : '';
  s.right = area ? `${100 - area.x2}%` : '';
  const stacked = area && (area.y1 > 0 || area.y2 < 100);
  s.top = stacked ? 'auto' : '';
  s.bottom = stacked ? `${100 - area.y2 + Math.min(10, (area.y2 - area.y1) * 0.2)}%` : '';
}

// On a split, 'fit' scales the image into the image side and 'fill' fills it, cropping the
// overflow (crop keeps the image's centre or one edge); otherwise the image keeps the full frame and the window cuts into it.
function placeMediaImage(img, win) {
  const area = win && (win.fit === 'fit' || win.fit === 'fill') ? splitImageArea(win) : null;
  const s = img.style;
  s.position = area ? 'absolute' : '';
  s.left = area ? `${area.x1}%` : '';
  s.top = area ? `${area.y1}%` : '';
  s.width = area ? `${area.x2 - area.x1}%` : '';
  s.height = area ? `${area.y2 - area.y1}%` : '';
  s.objectFit = area && win.fit === 'fill' ? 'cover' : '';
  // Fit leaves bars in the image side: black, not the key colour (the window is still cut out).
  img.parentElement.style.background = area && win.fit === 'fit' ? '#000' : '';
  s.objectPosition = area && win.fit === 'fill' && ['left', 'right', 'top', 'bottom'].includes(win.crop) ? win.crop : '';
  const zoom = Number(win?.zoom) || 100, panX = Number(win?.panX) || 0, panY = Number(win?.panY) || 0;
  s.transform = zoom !== 100 || panX || panY ? `translate(${panX}%, ${panY}%) scale(${zoom / 100})` : '';
}

let currentMediaWindow = null;

// Lyrics (shows pushed by the server carry a source) move into the image side of a split layout.
function updateLyricsPlacement(fit = true) {
  const area = currentOverlayData?.source && mediaLayer.classList.contains('visible')
    ? splitImageArea(currentMediaWindow) : null;
  placeInImageArea(ltWrap, area);
  placeInImageArea(ltCustomWrap, area);
  if (fit && currentOverlayData?.type === 'custom' && !usingCustomTemplate) fitCustomTextToBox(currentOverlayData);
}

function showMedia(data) {
  if (IS_PNG_EXPORT || !data || typeof data.src !== 'string' || !data.src.startsWith('data:image/')) return;
  mediaImg.src = data.src;
  mediaLayer.style.clipPath = mediaClipPath(data.window);
  placeMediaImage(mediaImg, data.window);
  mediaLayer.classList.add('visible');
  currentMediaWindow = data.window || null;
  updateLyricsPlacement();
}

function hideMedia() {
  mediaLayer.classList.remove('visible');
  currentMediaWindow = null;
  updateLyricsPlacement();
}

function clampNumber(value, min, max, fallback = 0) {
  const n = parseFloat(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function applyWrapPosition(wrapEl, s) {
  if (!wrapEl || !s) return;
  const x = clampNumber(s.ltOffsetX, -40, 40, 0);
  const y = clampNumber(s.ltOffsetY, -30, 30, 0);
  wrapEl.style.setProperty('--lt-offset-x', `calc(${x} * var(--vw))`);
  wrapEl.style.setProperty('--lt-offset-y', `calc(${y} * var(--vh))`);
}

// ── Apply Settings ────────────────────────────────────────────────────────────
function applySettings(s) {
  if (!s) return;
  s = hydrateMediaSettings(s);
  if (s.style === 'inline-glass') s = { ...s, style: 'inline-duo' }; // Inline glass was merged into Inline duo
  currentSettings = s;

  // ── Chroma key / transparent background ───────────────────────────────────
  body.classList.remove('chroma-blue', 'chroma-green', 'chroma-magenta', 'chroma-custom', 'chroma-transparent');
  body.style.background = '';
  if (FORCE_TRANSPARENT || s.chroma === 'transparent') {
    body.classList.add('chroma-transparent');
  } else {
    const chromaMap = { '#0000ff': 'chroma-blue', '#00b140': 'chroma-green', '#ff00ff': 'chroma-magenta' };
    const cls = chromaMap[s.chroma?.toLowerCase()];
    if (cls) {
      body.classList.add(cls);
    } else if (s.chroma) {
      body.classList.add('chroma-custom');
      body.style.background = s.chroma;
    }
  }

  // ── Animation ─────────────────────────────────────────────────────────────
  ltWrap.classList.remove('anim-fade', 'anim-slide', 'anim-swipe', 'anim-none');
  ltWrap.classList.add('anim-' + (s.animation || 'fade'));

  // ── Lower third style ──────────────────────────────────────────────────────
  ltRoot.classList.remove(...LOWER_THIRD_STYLE_CLASSNAMES);
  ltRoot.classList.add('style-' + (s.style || 'gradient'));
  const supportsDirection = DIRECTIONAL_LOWER_THIRD_STYLES.has(s.style || 'gradient');
  ltRoot.classList.toggle('dir-rtl', supportsDirection && s.lowerThirdDirection === 'rtl');
  ltRoot.classList.toggle('dir-ltr', supportsDirection && s.lowerThirdDirection !== 'rtl');

  // ── Accent colour ─────────────────────────────────────────────────────────
  if (s.accentColor && ltAccent) {
    ltAccent.style.background = s.accentColor;
    document.documentElement.style.setProperty('--accent-color', s.accentColor);
  }

  // ── Position ──────────────────────────────────────────────────────────────
  ltWrap.classList.remove('pos-lower', 'pos-upper', 'pos-center');
  ltWrap.classList.add('pos-' + (s.position || 'lower'));
  applyWrapPosition(ltWrap, s);
  if (ltCustomWrap) {
    ltCustomWrap.classList.remove('pos-lower', 'pos-upper', 'pos-center');
    ltCustomWrap.classList.add('pos-' + (s.position || 'lower'));
    applyWrapPosition(ltCustomWrap, s);
  }

  // ── Fonts ─────────────────────────────────────────────────────────────────
  const line1Font = resolvedFontFamily(s.line1Font || s.font);
  const line2Font = resolvedFontFamily(s.line2Font || s.line1Font || s.font);
  ltLine1.style.fontFamily = line1Font;
  ltLine2.style.fontFamily = line2Font;
  if (ltText)      ltText.style.fontFamily      = line1Font;
  if (tickerText)  tickerText.style.fontFamily  = line1Font;
  if (tickerBadge) tickerBadge.style.fontFamily = line1Font;

  // ── Text alignment ────────────────────────────────────────────────────────
  if (ltText) {
    ltText.classList.remove('align-left', 'align-center', 'align-right');
    ltText.classList.add('align-' + (s.textAlign || 'left'));
    ltText.style.textAlign = s.textAlign || 'left';
    ltText.querySelectorAll('.lt-line1, .lt-line2').forEach(el => {
      el.style.textAlign = s.textAlign || 'left';
    });
  }
  applyLineTextEffects(s);

  if (ltText) {
    applyStyleAwareLowerThirdBackground(ltText, s);
  }
  const ltWidth = Math.max(40, Math.min(100, parseInt(s.ltWidth || 100, 10)));
  if (ltRoot) {
    ltRoot.style.width = `${ltWidth}%`;
    ltRoot.style.maxWidth = '100%';
    const textPad = Math.max(0, Math.min(240, parseInt(s.ltTextLeftPadding ?? 28, 10)));
    ltRoot.style.setProperty('--lt-text-pad-left', `${textPad}px`);
  }

  // ── Session watermark (operator reference — toggled via Settings) ─────────
  const watermark = document.getElementById('session-watermark');
  if (watermark) watermark.style.display = s.showSessionWatermark ? '' : 'none';

  // ── Bar height ────────────────────────────────────────────────────────────
  const configuredMinHeight = parseInt(s.ltMinHeight || 0, 10);
  document.documentElement.style.setProperty('--lt-h', configuredMinHeight ? configuredMinHeight + 'px' : 'auto');

  // ── Logo ──────────────────────────────────────────────────────────────────
  // Logo max-height is controlled by the operator slider; --logo-max-h CSS var
  ltLogoSize = Math.max(40, parseInt(s.logoSize || 110, 10) || 110);
  ltFixedHeight = configuredMinHeight;

  if (s.logoDataUrl && s.lowerThirdLogoEnabled !== false) {
    ltLogo.src           = s.logoDataUrl;
    ltLogo.style.display = '';
    ltLogo.classList.remove('hidden');
    ltLogo.classList.remove('logo-left', 'logo-right');
    ltLogo.classList.add(s.logoPosition === 'right' ? 'logo-right' : 'logo-left');
    ltRoot.classList.add('has-logo');
    ltRoot.classList.toggle('logo-pos-right', s.logoPosition === 'right');
    ltRoot.classList.toggle('logo-pos-left', s.logoPosition !== 'right');
  } else {
    ltLogo.style.display = 'none';
    ltLogo.src           = '';
    ltRoot.classList.remove('has-logo', 'logo-pos-left', 'logo-pos-right');
  }
  fitLtLogoSpace();

  applyOutputLogo(s);

  // ── Custom template ────────────────────────────────────────────────────────
  const tmpl = s.customTemplate;
  usingCustomTemplate = !!(tmpl && tmpl.enabled && tmpl.html);

  if (usingCustomTemplate) {
    ltWrap.style.display       = 'none';
    ltCustomWrap.style.display = '';
    // Inject CSS
    let styleEl = document.getElementById('custom-template-style');
    if (!styleEl) {
      styleEl    = document.createElement('style');
      styleEl.id = 'custom-template-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = substituteVars(stageUnits(tmpl.css || ''), s, null);
  } else {
    ltWrap.style.display       = '';
    ltCustomWrap.style.display = 'none';
    // Remove injected CSS if template was just turned off
    const styleEl = document.getElementById('custom-template-style');
    if (styleEl) styleEl.textContent = '';
  }
  fitOverlayText();
}

function hydrateMediaSettings(settings) {
  const hydrated = { ...settings };
  try {
    if (hydrated.logoDataUrl === undefined) { // left out of the localStorage copy; null means no logo
      const logo = localStorage.getItem('overlayLogo-' + SESSION_ID);
      if (logo) hydrated.logoDataUrl = logo;
    }
  } catch (_) {}
  return hydrated;
}

// Size the lower-third logo and the room around it from the logo's real size: the text
// leaves room for its actual width (a wide logo would otherwise cover the text), and the
// bar grows to fit a tall logo. With a fixed bar height the logo shrinks to fit the bar instead.
function fitLtLogoSpace() {
  const root = document.documentElement.style;
  const maxH = ltFixedHeight ? Math.max(20, Math.min(ltLogoSize, ltFixedHeight - 12)) : ltLogoSize;
  root.setProperty('--logo-max-h', maxH + 'px');
  const shown = ltLogo.style.display !== 'none' && ltLogo.offsetHeight > 0;
  root.setProperty('--lt-logo-space', Math.max(maxH + 48, ltLogo.offsetWidth + 44) + 'px');
  root.setProperty('--lt-logo-min-h', shown && !ltFixedHeight ? (ltLogo.offsetHeight + 24) + 'px' : '0px');
}
function refitLowerThird() {
  fitLtLogoSpace();
  fitOverlayText();
}
ltLogo.addEventListener('load', refitLowerThird);
window.addEventListener('resize', refitLowerThird);

function applyOutputLogo(s) {
  if (!outputLogo) return;
  const enabled = !!(s.outputLogoEnabled && s.logoDataUrl);
  outputLogo.classList.remove('pos-top-left', 'pos-top-right', 'pos-bottom-left', 'pos-bottom-right', 'pos-center');
  if (!enabled) {
    outputLogo.style.display = 'none';
    outputLogo.removeAttribute('src');
    return;
  }
  outputLogo.src = s.logoDataUrl;
  outputLogo.style.display = '';
  outputLogo.classList.add('pos-' + (s.outputLogoPosition || 'top-right'));
  document.documentElement.style.setProperty('--output-logo-size', `${Math.max(20, parseInt(s.outputLogoSize || 140, 10))}px`);
}

// ── Custom Template Rendering ─────────────────────────────────────────────────
function substituteVars(str, s, data) {
  const line1Font = resolvedFontFamily(s.line1Font || s.font);
  const line2Font = resolvedFontFamily(s.line2Font || s.line1Font || s.font);
  return str
    .replace(/\{\{line1\}\}/g,       (data && data.line1)  ? escapeHtml(data.line1)  : '')
    .replace(/\{\{line2\}\}/g,       (data && data.line2)  ? escapeHtml(data.line2)  : '')
    .replace(/\{\{accentColor\}\}/g, s.accentColor  || '#C8A951')
    .replace(/\{\{font\}\}/g,        line1Font)
    .replace(/\{\{line1Font\}\}/g,   line1Font)
    .replace(/\{\{line2Font\}\}/g,   line2Font)
    .replace(/\{\{logoUrl\}\}/g,     s.logoDataUrl   || '');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCustomTemplate(s, data) {
  if (!ltCustom || !s.customTemplate) return;
  const template = (s.customTemplate.html || '').replace(/style\s*=\s*("[^"]*"|'[^']*')/gi, stageUnits);
  const html = substituteVars(template, s, data);
  ltCustom.innerHTML = html;
}

// ── Apply settings from localStorage on load ──────────────────────────────────
function applyInitialSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('overlaySettings-' + SESSION_ID) || '{}');
    const logo  = localStorage.getItem('overlayLogo-' + SESSION_ID);
    if (logo)  saved.logoDataUrl = logo;
    if (Object.keys(saved).length) applySettings(saved);
  } catch (_) {}
}

// ── Restore live state after a page reload ────────────────────────────────────
function restoreLastState() {
  try {
    const live = JSON.parse(sessionStorage.getItem('overlayLive') || 'null');
    if (live && live.data) setTimeout(() => showOverlay(live.data), 100);
  } catch (_) {}

  try {
    const last = JSON.parse(localStorage.getItem(LS_KEY) || 'null');
    if (last && last.action === 'show' && last.data) {
      lastTs = last._ts || 0;
      applySettings(last.settings);
      setTimeout(() => showOverlay(last.data), 150);
    }
  } catch (_) {}

  // Restore ticker if it was live before reload
  try {
    const ticker = JSON.parse(sessionStorage.getItem('tickerLive') || 'null');
    if (ticker && ticker.data) setTimeout(() => showTicker(ticker.data), 200);
  } catch (_) {}
}

// ── WebSocket Client (server.js mode) ─────────────────────────────────────────
let ws = null;
const WS_RETRY_MS = [1000, 15000]; // first and longest wait before connecting again
let wsRetryDelay = WS_RETRY_MS[0];

function initWebSocket() {
  if (location.protocol === 'file:') return;
  const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = new URL(`${wsProto}//${location.host}`);
  wsUrl.searchParams.set('session', SESSION_ID);
  wsUrl.searchParams.set('role', 'output');
  const url = wsUrl.toString();
  try {
    ws = new WebSocket(url);
    ws.onopen    = () => { wsRetryDelay = WS_RETRY_MS[0]; stopStatePolling(); }; // the server sends the current state on connect
    ws.onmessage = e => { try { handleMessage(JSON.parse(e.data)); } catch (_) {} };
    ws.onclose   = () => {
      ws = null;
      startStatePolling();
      setTimeout(initWebSocket, wsRetryDelay);
      wsRetryDelay = Math.min(wsRetryDelay * 2, WS_RETRY_MS[1]);
    };
  } catch (_) {}
}


async function pollStateSnapshot() {
  if (location.protocol === 'file:') return;

  try {
    const response = await fetch('/api/state?session=' + encodeURIComponent(SESSION_ID), {
      cache: 'no-store',
      headers: { 'Accept': 'application/json' },
    });
    if (!response.ok) return;
    const state = await response.json();
    const updatedAt = Number(state.updatedAt || 0);
    if (!Number.isFinite(updatedAt) || updatedAt <= lastStateUpdatedAt) return;

    if (state.settings) {
      handleMessage({ action: 'settings', settings: state.settings });
    }
    if (state.overlayVisible && state.show) {
      handleMessage({ action: 'show', data: state.show, settings: state.settings || currentSettings || {} });
    } else {
      handleMessage({ action: 'clear' });
    }

    if (state.tickerVisible && state.showTicker) {
      handleMessage({ action: 'show-ticker', data: state.showTicker });
    } else {
      handleMessage({ action: 'clear-ticker' });
    }

    lastStateUpdatedAt = updatedAt;
  } catch (_) {}
}

function startStatePolling() {
  if (statePollTimer) return;
  pollStateSnapshot();
  statePollTimer = setInterval(pollStateSnapshot, 750);
}

function stopStatePolling() {
  clearInterval(statePollTimer);
  statePollTimer = null;
}
