'use strict';

// Draws Preview, Program and the cards of the style gallery. Each is a copy of the output page:
// the same markup (#stage-template in index.html), the same stylesheet (css/output.css) and the
// same numbers as js/output.js, laid out at the output's own size and scaled down to fit.
// When js/output.js changes how something is drawn, change it here too: test/control-page.test.js
// opens both pages and compares them.

const FONT_FALLBACK_STACK = "'Noto Sans Devanagari', 'Noto Sans Tamil', 'Noto Sans Telugu', 'Noto Sans Malayalam', 'Noto Sans Kannada', sans-serif";
const DEFAULT_TEXT_EFFECTS = {
  line1: { fontWeight: 700, italic: false, fontScale: 1, useCustomColor: false, fontColor: '#ffffff', shadowColor: '#000000', shadowAngle: 120, shadowDepth: 6, shadowBlur: 8, shadowOpacity: 0.85, strokeColor: '#000000', strokeWidth: 0 },
  line2: { fontWeight: 400, italic: false, fontScale: 1, useCustomColor: false, fontColor: '#ffffff', shadowColor: '#000000', shadowAngle: 120, shadowDepth: 4, shadowBlur: 6, shadowOpacity: 0.75, strokeColor: '#000000', strokeWidth: 0 },
};
const INLINE_LOWER_THIRD_STYLES = new Set(['inline-duo', 'inline-chip']);
const SCRIPTURE_LOWER_THIRD_STYLES = new Set(['scripture', 'scripture-panel']);
const DIRECTIONAL_LOWER_THIRD_STYLES = new Set([
  'classic', 'gradient', 'scripture', 'scripture-panel', 'solid', 'frosted', 'inline-duo', 'inline-chip',
]);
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

// ── Stages ────────────────────────────────────────────────────────────────────
const stages = new Map(); // viewport element -> stage

const stageScaler = new ResizeObserver((entries) => entries.forEach(({ target }) => scaleStage(stages.get(target))));

// animate: scroll the ticker, as the output does. Preview keeps it still so that it can be read.
function createStage(viewport, { animate = false } = {}) {
  const root = document.getElementById('stage-template').content.firstElementChild.cloneNode(true);
  viewport.prepend(root);
  const find = (selector) => root.querySelector(selector);
  const stage = {
    viewport, root, animate, width: 1920, view: null, tickerKey: '',
    media: find('.media-layer'), mediaImg: find('.media-layer img'), outputLogo: find('.output-logo'),
    wrap: find('.lower-third-wrap'), lt: find('.lower-third'), accent: find('.lt-accent'), logo: find('.lt-logo'),
    text: find('.lt-text'), line1: find('.lt-line1'), line2: find('.lt-line2'),
    ticker: find('.ticker-wrap'), tickerBar: find('.ticker-bar'), tickerBadge: find('.ticker-badge'), tickerText: find('.ticker-text'),
  };
  // The room for the logo comes from its real size, which is known only once it has loaded.
  stage.logo.addEventListener('load', () => { if (stage.view) drawLowerThird(stage); });
  stages.set(viewport, stage);
  stageScaler.observe(viewport);
  return stage;
}

function scaleStage(stage) {
  stage.root.style.setProperty('--k', stage.viewport.getBoundingClientRect().width / stage.width);
}

// The size the output page lays graphics out at: outputs wider than 1920 are laid out at 1920
// and scaled up (fitStage in js/output.js), so 1080p, 4K and 8K look the same.
function getOutputSize(settings) {
  const [w, h] = String(settings?.outputRes || '1920x1080').split('x').map((v) => parseInt(v, 10));
  const width = w > 0 ? w : 1920;
  const height = h > 0 ? h : 1080;
  const scale = Math.max(1, width / 1920);
  return { width: width / scale, height: height / scale };
}

// view: { settings, overlay, ticker, media, size }. overlay, ticker and media are the data of a
// 'show', 'show-ticker' and 'show-media' message, or null when there is nothing to draw.
function renderStage(stage, view) {
  const { settings, media, ticker } = view;
  const { width, height } = view.size || getOutputSize(settings);
  stage.view = view;
  stage.width = width;
  stage.root.style.setProperty('--vw', `${width / 100}px`);
  stage.root.style.setProperty('--vh', `${height / 100}px`);
  if (settings.accentColor) stage.root.style.setProperty('--accent-color', settings.accentColor);
  scaleStage(stage);
  drawMedia(stage, media);
  drawOutputLogo(stage, settings);
  drawLowerThird(stage);
  drawTicker(stage, ticker, settings);
}

// Web fonts load on first use and swap in, so text fitted with the fallback font is fitted again.
document.fonts?.addEventListener?.('loadingdone', () => {
  for (const stage of stages.values()) if (stage.view) drawLowerThird(stage);
});

function setImage(img, src) {
  img.hidden = !src;
  if (!src) img.removeAttribute('src');
  else if (img.getAttribute('src') !== src) img.src = src;
}

function drawMedia(stage, media) {
  stage.media.hidden = !media;
  setImage(stage.mediaImg, media?.src);
  if (!media) return;
  stage.media.style.clipPath = mediaClipPath(media.window);
  placeMediaImage(stage.mediaImg, media.window);
}

function drawOutputLogo(stage, s) {
  setImage(stage.outputLogo, s.outputLogoEnabled ? s.logoDataUrl : null);
  stage.outputLogo.className = `output-logo pos-${s.outputLogoPosition || 'top-right'}`;
  stage.root.style.setProperty('--output-logo-size', `${Math.max(20, parseInt(s.outputLogoSize || 140, 10))}px`);
}

function drawTicker(stage, data, s) {
  stage.ticker.hidden = !data;
  if (!data) {
    stage.tickerKey = '';
    return;
  }
  const { tickerBar: bar, tickerBadge: badge, tickerText: text } = stage;
  const font = resolvedFontFamily(s.line1Font || s.font);
  stage.ticker.classList.toggle('pos-top', data.position === 'top');
  bar.style.background = data.bgColor || '#cc0000';
  bar.style.color = badge.style.color = data.textColor || '#ffffff';
  bar.style.height = `${Math.max(24, Math.min(140, parseInt(data.barHeight || 68, 10)))}px`;
  badge.style.fontSize = `${Math.max(10, Math.min(64, parseInt(data.badgeSize || 22, 10)))}px`;
  text.style.fontSize = `${Math.max(12, Math.min(72, parseInt(data.textSize || 28, 10)))}px`;
  badge.style.fontFamily = text.style.fontFamily = font;
  badge.textContent = data.label || 'INFO';
  if (text.textContent !== data.message) text.textContent = data.message || '';

  const key = JSON.stringify(data);
  if (!stage.animate || key === stage.tickerKey) return; // unchanged: let it keep scrolling
  stage.tickerKey = key;
  text.classList.remove('running');
  const travel = stage.width + text.scrollWidth; // reading the width also restarts the scroll
  text.style.animationDuration = `${Math.max(4, travel / (data.speed || 140))}s`;
  text.classList.add('running');
}

function drawLowerThird(stage) {
  const { settings, overlay: data, media } = stage.view;
  const { wrap, lt, accent, logo, text, line1, line2 } = stage;
  wrap.hidden = !data?.line1 && !data?.line2;
  if (wrap.hidden) return;

  const style = settings.style === 'inline-glass' ? 'inline-duo' : settings.style || 'gradient'; // Inline glass was merged into Inline duo
  const s = { ...settings, style };
  const hasLogo = !!s.logoDataUrl && s.lowerThirdLogoEnabled !== false;
  const logoSide = s.logoPosition === 'right' ? 'right' : 'left';
  lt.className = `lower-third visible style-${style}`;
  lt.classList.toggle('type-custom', data.type === 'custom');
  if (DIRECTIONAL_LOWER_THIRD_STYLES.has(style)) lt.classList.add(s.lowerThirdDirection === 'rtl' ? 'dir-rtl' : 'dir-ltr');
  if (hasLogo) lt.classList.add('has-logo', `logo-pos-${logoSide}`);
  accent.style.background = s.accentColor || '';

  // Position. Lyrics move into the image side of a split layout.
  wrap.className = `lower-third-wrap pos-${s.position || 'lower'}`;
  wrap.style.setProperty('--lt-offset-x', `calc(${clampNumber(s.ltOffsetX, -40, 40)} * var(--vw))`);
  wrap.style.setProperty('--lt-offset-y', `calc(${clampNumber(s.ltOffsetY, -30, 30)} * var(--vh))`);
  placeInImageArea(wrap, data.source && media ? splitImageArea(media.window) : null);

  // The bar
  const fixedHeight = parseInt(s.ltMinHeight || 0, 10);
  lt.style.width = `${Math.max(40, Math.min(100, parseInt(s.ltWidth || 100, 10)))}%`;
  lt.style.setProperty('--lt-h', fixedHeight ? `${fixedHeight}px` : 'auto');
  lt.style.setProperty('--lt-text-pad-left', `${Math.max(0, Math.min(240, parseInt(s.ltTextLeftPadding ?? 28, 10)))}px`);
  applyStyleAwareLowerThirdBackground(text, s);

  // The logo, and the room the text and the bar leave for it (fitLtLogoSpace in js/output.js)
  const logoSize = Math.max(40, parseInt(s.logoSize || 110, 10) || 110);
  const logoMax = fixedHeight ? Math.max(20, Math.min(logoSize, fixedHeight - 12)) : logoSize;
  logo.className = `lt-logo logo-${logoSide}`;
  setImage(logo, hasLogo ? s.logoDataUrl : null);
  lt.style.setProperty('--logo-max-h', `${logoMax}px`);
  lt.style.setProperty('--lt-logo-space', `${Math.max(logoMax + 48, logo.offsetWidth + 44)}px`);
  lt.style.setProperty('--lt-logo-min-h', !fixedHeight && logo.offsetHeight ? `${logo.offsetHeight + 24}px` : '0px');

  // The text. Its size comes last, because it is fitted to the bar.
  const align = s.textAlign || 'left';
  const font = resolvedFontFamily(s.line1Font || s.font);
  text.className = `lt-text align-${align}`;
  for (const el of [text, line1, line2]) el.style.textAlign = align;
  text.style.fontFamily = line1.style.fontFamily = font;
  line2.style.fontFamily = resolvedFontFamily(s.line2Font || s.line1Font || s.font);
  line1.textContent = data.line1 || '';
  line2.textContent = data.line2 || '';
  applyCustomTextLayout(line1, data);
  applyLineEffect(line1, getLineTextEffect(s, 'line1'));
  applyLineEffect(line2, getLineTextEffect(s, 'line2'));
  applyLine2Layout(line2, s, data);
  fitCustomTextToBox(line1, text, data);
}

// ── Lower third: the same rules as js/output.js ───────────────────────────────
function clampNumber(value, min, max, fallback = 0) {
  const n = parseFloat(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function resolvedFontFamily(fontValue) {
  const raw = (fontValue || '').trim() || "'Cinzel', serif";
  return raw.includes('Noto Sans') ? `${raw}, sans-serif` : `${raw}, ${FONT_FALLBACK_STACK}`;
}

function hexToRgba(hex, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex || '').trim());
  const [r, g, b] = m ? m.slice(1).map((v) => parseInt(v, 16)) : [0, 0, 0];
  return `rgba(${r},${g},${b},${a})`;
}

function applyStyleAwareLowerThirdBackground(el, s) {
  const color = s.ltBgColor || '#000000';
  const opacity = clampNumber(s.ltBgOpacity ?? 0.88, 0, 1, 0.88);
  const mode = LOWER_THIRD_BACKGROUND_MODE[s.style] || 'custom-solid';
  if (mode === 'transparent') {
    el.style.background = 'transparent';
  } else if (mode === 'custom-solid') {
    el.style.background = hexToRgba(color, opacity);
  } else if (mode === 'custom-gradient') {
    const direction = s.lowerThirdDirection === 'rtl' ? '270deg' : '90deg';
    el.style.background = `linear-gradient(${direction}, ${hexToRgba(color, opacity * 1.05)} 0%, ${hexToRgba(color, opacity * 0.72)} 62%, ${hexToRgba(color, 0)} 100%)`;
  } else {
    el.style.background = ''; // the style has its own background
  }
}

function getLineTextEffect(s, line) {
  return { ...DEFAULT_TEXT_EFFECTS[line], ...(s?.textEffects?.[line] || {}) };
}

// Shadow and outline apply only when switched on; when off, the style keeps its own
// (outline, halo or none).
function applyLineEffect(el, effect) {
  el.style.fontWeight = String(effect.fontWeight || '');
  el.style.fontStyle = effect.italic ? 'italic' : '';
  el.style.color = effect.useCustomColor ? (effect.fontColor || '#ffffff') : '';

  const depth = Math.max(0, parseFloat(effect.shadowDepth) || 0);
  const angle = ((parseFloat(effect.shadowAngle) || 0) % 360) * (Math.PI / 180);
  const blur = Math.max(0, parseFloat(effect.shadowBlur) || 0);
  const shadow = `${(Math.cos(angle) * depth).toFixed(1)}px ${(Math.sin(angle) * depth).toFixed(1)}px ${blur.toFixed(1)}px ${hexToRgba(effect.shadowColor, parseFloat(effect.shadowOpacity) || 0)}`;
  el.style.textShadow = effect.shadowEnabled === false ? '' : depth || blur ? shadow : 'none';

  const stroke = Math.max(0, parseFloat(effect.strokeWidth) || 0);
  el.style.webkitTextStroke = effect.strokeEnabled !== false && stroke ? `${stroke.toFixed(1)}px ${effect.strokeColor || '#000000'}` : '';

  // The style's own size times the operator's. Fitting starts from it.
  el.style.fontSize = '';
  el.dataset.styleSize = (parseFloat(getComputedStyle(el).fontSize) * Math.max(0.3, parseFloat(effect.fontScale) || 1)).toFixed(1);
  el.style.fontSize = `${el.dataset.styleSize}px`;
}

// Line 2 layout. Inline styles: one line. Auto lines (the default for Bible verses, and always
// for the Scripture styles unless Multiline is on): as many lines as the text needs, up to 6,
// shrinking the text (to 70% at most) when a passage needs more. Multiline: up to Max Lines.
const LINE2_AUTO_MAX_LINES = 6;
const LINE2_AUTO_MIN_SCALE = 0.7;
function getLine2Layout(s, data) {
  if (INLINE_LOWER_THIRD_STYLES.has(s.style)) return { wrap: false, maxLines: 1, fit: false };
  const auto = s.line2AutoLines ?? (data?.type === 'bible');
  if (auto || (SCRIPTURE_LOWER_THIRD_STYLES.has(s.style) && !s.line2Multiline)) {
    return { wrap: true, maxLines: LINE2_AUTO_MAX_LINES, fit: true };
  }
  if (s.line2Multiline) {
    return { wrap: true, maxLines: Math.max(1, Math.min(6, parseInt(s.line2MaxLines || 2, 10))), fit: false };
  }
  return { wrap: false, maxLines: 1, fit: false };
}

function applyLine2Layout(el, s, data) {
  const { wrap, maxLines, fit } = getLine2Layout(s, data);
  const hasText = !!el.textContent.trim();
  el.style.whiteSpace = wrap ? 'normal' : 'nowrap';
  el.style.overflow = 'hidden';
  el.style.textOverflow = wrap ? 'clip' : 'ellipsis';
  el.style.display = !hasText ? 'none' : wrap ? '-webkit-box' : 'block';
  el.style.webkitBoxOrient = wrap ? 'vertical' : '';
  el.style.webkitLineClamp = wrap ? String(maxLines) : '';
  if (!fit || !hasText) return;
  // Clipped when the hidden text is more than half a line (glyphs overshoot the box by a pixel or two).
  const clipped = () => el.scrollHeight - el.clientHeight > parseFloat(getComputedStyle(el).lineHeight) / 2;
  if (!clipped()) return;
  let high = parseFloat(el.dataset.styleSize), low = high * LINE2_AUTO_MIN_SCALE;
  for (let i = 0; i < 8; i += 1) {
    const mid = (low + high) / 2;
    el.style.fontSize = `${mid}px`;
    if (clipped()) high = mid; else low = mid;
  }
  el.style.fontSize = `${Math.floor(low * 10) / 10}px`; // round down: rounding up can overflow again
}

function applyCustomTextLayout(el, data) {
  const custom = data?.type === 'custom';
  el.style.whiteSpace = custom ? 'pre-wrap' : '';
  el.style.overflow = custom ? 'visible' : '';
  el.style.textOverflow = custom ? 'clip' : '';
  el.style.overflowWrap = custom ? 'anywhere' : '';
  el.style.wordBreak = custom ? 'break-word' : '';
}

function fitCustomTextToBox(el, box, data) {
  if (data?.type !== 'custom') return;
  const size = parseFloat(el.dataset.styleSize);
  const search = (low, high, steps, fits) => {
    let best = low;
    for (let i = 0; i < steps; i += 1) {
      const mid = (low + high) / 2;
      el.style.fontSize = `${mid}px`;
      if (fits()) best = low = mid; else high = mid;
    }
    el.style.fontSize = `${best}px`;
  };

  // Lyrics keep one size from slide to slide: long lines wrap and the bar grows. They shrink
  // only if a fixed bar height (Settings) cannot hold the slide.
  if (data.source) {
    const fits = () => box.scrollHeight <= box.clientHeight + 1;
    if (!fits()) search(10, size, 12, fits);
    return;
  }

  const lines = Math.max(1, Math.min(6, parseInt(data.customInputLineCount || data.customLines || 1, 10)));
  const width = Math.max(1, box.clientWidth);
  const height = Math.max(1, box.clientHeight);
  const high = Math.max(10, Math.min(height, size * 2.8, (height / (lines * 1.15)) * 1.45));
  search(10, high, 18, () => el.scrollWidth <= width + 1 && el.scrollHeight <= height + 1);
}

// ── Media: the same rules as js/output.js ─────────────────────────────────────
// A clip-path that punches the video window (percent of the frame) out of the image.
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
function placeInImageArea(wrap, area) {
  const stacked = area && (area.y1 > 0 || area.y2 < 100);
  wrap.style.left = area ? `${area.x1}%` : '';
  wrap.style.right = area ? `${100 - area.x2}%` : '';
  wrap.style.top = stacked ? 'auto' : '';
  wrap.style.bottom = stacked ? `${100 - area.y2 + Math.min(10, (area.y2 - area.y1) * 0.2)}%` : '';
}

// On a split, 'fit' scales the image into the image side and 'fill' fills it, cropping the overflow;
// otherwise the image keeps the full frame and the window cuts into it.
function placeMediaImage(img, win) {
  const area = win && (win.fit === 'fit' || win.fit === 'fill') ? splitImageArea(win) : null;
  const fill = area && win.fit === 'fill';
  img.style.position = area ? 'absolute' : '';
  img.style.left = area ? `${area.x1}%` : '';
  img.style.top = area ? `${area.y1}%` : '';
  img.style.width = area ? `${area.x2 - area.x1}%` : '';
  img.style.height = area ? `${area.y2 - area.y1}%` : '';
  img.style.objectFit = fill ? 'cover' : '';
  img.style.objectPosition = fill && ['left', 'right', 'top', 'bottom'].includes(win.crop) ? win.crop : '';
  // Fit leaves bars in the image side: black, not the key colour (the window is still cut out).
  img.parentElement.style.background = area && !fill ? '#000' : '';
  const zoom = Number(win?.zoom) || 100, panX = Number(win?.panX) || 0, panY = Number(win?.panY) || 0;
  img.style.transform = zoom !== 100 || panX || panY ? `translate(${panX}%, ${panY}%) scale(${zoom / 100})` : '';
}
