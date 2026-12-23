// ─────────────────────────────────────────────────────────────────────────────
// control.js  —  Operator Control Panel Logic
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

// ── Control theme ────────────────────────────────────────────────────────────
// This preference only changes the operator interface. It is deliberately kept
// out of session state so it never affects an output window or on-air graphics.
const CONTROL_THEME_KEY = 'overlayControlTheme';
const CONTROL_THEMES = new Set(['nocturne', 'modernist']);

function normaliseControlTheme(theme) {
  return CONTROL_THEMES.has(theme) ? theme : 'nocturne';
}

function applyControlTheme(theme, { persist = true } = {}) {
  const selectedTheme = normaliseControlTheme(theme);
  document.documentElement.dataset.controlTheme = selectedTheme;

  if (persist) {
    try { localStorage.setItem(CONTROL_THEME_KEY, selectedTheme); } catch (_) {}
  }

  const nextTheme = selectedTheme === 'nocturne' ? 'Modernist' : 'Nocturne';
  const button = document.getElementById('btn-theme-toggle');
  if (button) {
    button.setAttribute('aria-label', `Switch to ${nextTheme} theme`);
    button.title = `Switch to ${nextTheme} theme`;
  }
}

function toggleControlTheme() {
  const currentTheme = normaliseControlTheme(document.documentElement.dataset.controlTheme);
  applyControlTheme(currentTheme === 'nocturne' ? 'modernist' : 'nocturne');
}

function initControlTheme() {
  let savedTheme = document.documentElement.dataset.controlTheme;
  try { savedTheme = localStorage.getItem(CONTROL_THEME_KEY) || savedTheme; } catch (_) {}
  applyControlTheme(savedTheme, { persist: false });
}

const OVERLAY_STYLE_OPTIONS = [
  ['classic', 'Broadcast bar'],
  ['accent', 'Accent line'],
  ['minimal', 'Minimal'],
  ['outline', 'Outline'],
  ['gradient', 'Gradient fade'],
  ['scripture', 'Scripture wrap'],
  ['scripture-panel', 'Scripture panel'],
  ['solid', 'Accent fill'],
  ['split', 'Split lines'],
  ['frosted', 'Frosted glass'],
  ['inline-duo', 'Inline duo'],
  ['inline-chip', 'Inline chip'],
];

function syncOverlayStylePicker() {
  const picker = document.getElementById('overlay-style-picker');
  const select = document.getElementById('style-select');
  if (!picker || !select) return;

  picker.style.setProperty('--style-picker-accent', document.getElementById('accent-color')?.value || '#C8A951');
  picker.querySelectorAll('[data-overlay-style]').forEach((button) => {
    const selected = button.dataset.overlayStyle === select.value;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-checked', String(selected));
    button.tabIndex = selected ? 0 : -1;

    const style = button.dataset.overlayStyle;
    const render = button.querySelector('.overlay-style-render');
    const text = button.querySelector('.lt-text');
    const accent = document.getElementById('accent-color')?.value || '#C8A951';
    const direction = document.getElementById('lt-bg-direction')?.value || 'ltr';
    if (render && text) {
      render.style.setProperty('--accent', accent);
      render.style.setProperty('--accent-color', accent);
      render.classList.toggle('dir-rtl', DIRECTIONAL_LOWER_THIRD_STYLES.has(style) && direction === 'rtl');
      render.classList.toggle('dir-ltr', !DIRECTIONAL_LOWER_THIRD_STYLES.has(style) || direction !== 'rtl');
      render.querySelector('.lt-accent')?.style.setProperty('background', accent);
      applyStyleAwareLowerThirdBackground(text, {
        style,
        ltBgColor: document.getElementById('lt-bg-color')?.value || '#000000',
        ltBgOpacity: document.getElementById('lt-bg-opacity')?.value || '0.88',
        lowerThirdDirection: direction,
      });
    }
  });
}

function selectOverlayStyle(style, { focus = false } = {}) {
  const select = document.getElementById('style-select');
  if (!select || !OVERLAY_STYLE_OPTIONS.some(([value]) => value === style)) return;
  select.value = style;
  syncOverlayStylePicker();
  if (focus) document.querySelector(`[data-overlay-style="${style}"]`)?.focus();
  onSettingsChange();
}

function initOverlayStylePicker() {
  const picker = document.getElementById('overlay-style-picker');
  if (!picker || picker.childElementCount) return;

  OVERLAY_STYLE_OPTIONS.forEach(([value, label], index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'overlay-style-card';
    button.dataset.overlayStyle = value;
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-label', label);
    const isScripture = value === 'scripture' || value === 'scripture-panel';
    button.innerHTML = `<span class="overlay-style-thumb" aria-hidden="true"><span class="overlay-style-render lower-third style-${value}"><span class="lt-accent"></span><span class="lt-text"><span class="lt-line1">${isScripture ? 'John 3:16' : 'Title'}</span><span class="lt-line2">${isScripture ? 'For God so loved…' : 'Subtitle'}</span></span></span></span><span class="overlay-style-name"><b>${String(index + 1).padStart(2, '0')}</b>${label}</span>`;
    button.addEventListener('click', () => selectOverlayStyle(value));
    picker.appendChild(button);
  });

  picker.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const currentIndex = Math.max(0, OVERLAY_STYLE_OPTIONS.findIndex(([value]) => value === document.getElementById('style-select')?.value));
    const columns = Math.max(1, Math.round(picker.clientWidth / picker.querySelector('.overlay-style-card').clientWidth));
    let nextIndex = currentIndex;
    if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = OVERLAY_STYLE_OPTIONS.length - 1;
    else if (event.key === 'ArrowLeft') nextIndex = currentIndex - 1;
    else if (event.key === 'ArrowRight') nextIndex = currentIndex + 1;
    else if (event.key === 'ArrowUp') nextIndex = currentIndex - columns;
    else if (event.key === 'ArrowDown') nextIndex = currentIndex + columns;
    nextIndex = Math.max(0, Math.min(OVERLAY_STYLE_OPTIONS.length - 1, nextIndex));
    selectOverlayStyle(OVERLAY_STYLE_OPTIONS[nextIndex][0], { focus: true });
  });

  syncOverlayStylePicker();
}

window.addEventListener('storage', (event) => {
  if (event.key === CONTROL_THEME_KEY) applyControlTheme(event.newValue, { persist: false });
});

// ── Session ID ────────────────────────────────────────────────────────────────
// Each browser tab gets its own session ID so multiple operators can run
// independent control panels with isolated output windows simultaneously.
// The ID is stored in the URL (?session=...) so it survives page reloads.
function sanitizeSessionId(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 40);
}

const MIN_SESSION_ID_LENGTH = 6;
const SHORT_SESSION_MESSAGE = `Use at least ${MIN_SESSION_ID_LENGTH} characters.`;

// New session IDs need six characters. A shorter one still opens if the server has saved data for it.
async function isUsableSessionId(id) {
  if (id.length >= MIN_SESSION_ID_LENGTH) return true;
  if (!id || location.protocol === 'file:') return false;
  try {
    const response = await fetch('/api/state?session=' + encodeURIComponent(id), { cache: 'no-store' });
    return response.ok && !!(await response.json()).settings;
  } catch (_) {
    return false;
  }
}

function showSessionIdModal(remembered, error = '') {
  return new Promise((resolve) => {
    const modal = document.getElementById('session-modal');
    const input = document.getElementById('session-modal-input');
    const okBtn = document.getElementById('session-modal-ok');
    const errorEl = document.getElementById('session-modal-error');

    input.value = remembered;
    errorEl.textContent = error;
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    setTimeout(() => {
      input.focus();
      input.select();
    }, 0);

    const onOk = async () => {
      const value = sanitizeSessionId(input.value);
      if (!(await isUsableSessionId(value))) {
        errorEl.textContent = SHORT_SESSION_MESSAGE;
        input.focus();
        return;
      }
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
      okBtn.removeEventListener('click', onOk);
      input.removeEventListener('keydown', onKeyDown);
      resolve(value);
    };

    const onKeyDown = (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        onOk();
      }
    };

    okBtn.addEventListener('click', onOk);
    input.addEventListener('keydown', onKeyDown);
  });
}

async function getOrCreateSessionId() {
  const params = new URLSearchParams(location.search);
  const isNew = params.has('new'); // "New Session" starts with an empty box
  params.delete('new');

  let id = sanitizeSessionId(params.get('session'));
  if (!(await isUsableSessionId(id))) {
    let remembered = '';
    if (!isNew) {
      try { remembered = sanitizeSessionId(localStorage.getItem('overlayLastSessionId')); } catch (_) {}
    }
    id = await showSessionIdModal(id || remembered, id ? SHORT_SESSION_MESSAGE : '');
  }

  params.set('session', id);
  history.replaceState({}, '', '?' + params.toString());
  try { localStorage.setItem('overlayLastSessionId', id); } catch (_) {}
  return id;
}
let SESSION_ID = '';

// ── State ─────────────────────────────────────────────────────────────────────
let currentMode    = 'bible';   // 'bible' | 'speaker' | 'custom' | 'ticker' | 'media' | 'lyrics'
let overlayVisible = false;
let tickerActive   = false;
let outputWindows  = [];        // ← array for multiple simultaneous targets

// Program state — frozen snapshot of what is currently live on output
let programOverlayData     = null;
let programOverlaySettings = null;
let programOverlayLive     = false;
let programTickerData      = null;
let programTickerLive      = false;

// In-memory logo store (large files may not fit in localStorage)
let logoDataUrl  = null;

// Verse text lookup state
let verseTextCurrent    = null;   // last successfully fetched verse text
let verseTextCache      = {};     // { cacheKey: { text, refOnly } }
let referenceOnlyLookup = false;  // true when text is ASV reference, not for output

// Presets — separate stores for overlay (bible/speaker/custom) vs ticker
let overlayPresets = [];
let tickerPresets  = [];
let templatePresets = [];
let overlayModeSettings = { bible: null, speaker: null, custom: null };
let defaultOverlayModeSettings = null;
let activeOverlaySettingsMode = 'bible';

// Communication channels (BroadcastChannel primary; localStorage fallback)
// All keys are namespaced with SESSION_ID so multiple users don't collide.
let CHANNEL_NAME = '';
let LS_KEY       = '';
const GLOBAL_TEMPLATE_KEY = 'overlayCustomTemplateGlobal';
const OVERLAY_MODE_SETTINGS_KEY_PREFIX = 'overlayModeSettings-';
let channel        = null;

function configureSessionKeys(sessionId) {
  SESSION_ID = sessionId;
  CHANNEL_NAME = 'reference-overlay-' + SESSION_ID;
  LS_KEY = 'referenceOverlayState-' + SESSION_ID;
  try {
    channel = new BroadcastChannel(CHANNEL_NAME);
  } catch (_) {
    channel = null;
  }
}

// WebSocket client — only active when served via http:// (server.js mode)
let ws      = null;
const pendingSessionSaves = new Map();
let controlStatePollTimer = null;
let lastControlStateUpdatedAt = 0;
let lastRemoteSettingsSignature = '';
const FONT_FALLBACK_STACK = "'Noto Sans Devanagari', 'Noto Sans Tamil', 'Noto Sans Telugu', 'Noto Sans Malayalam', 'Noto Sans Kannada', sans-serif";
const LANGUAGE_DEFAULT_FONT = {
  en: "'Cinzel', serif",
  hi: "'Noto Sans Devanagari', sans-serif",
  ta: "'Noto Sans Tamil', sans-serif",
  te: "'Noto Sans Telugu', sans-serif",
  ml: "'Noto Sans Malayalam', sans-serif",
  kn: "'Noto Sans Kannada', sans-serif",
};
const FONT_WEIGHT_LABELS = {
  100: 'Thin',
  200: 'Extra Light',
  300: 'Light',
  400: 'Regular',
  500: 'Medium',
  600: 'Semi Bold',
  700: 'Bold',
  800: 'Extra Bold',
  900: 'Black',
};
const FALLBACK_FONT_WEIGHTS = [400, 700];
const DEFAULT_TICKER_MESSAGE = 'The Live Stream has been restored. Thank you for your patience, and our sincere apologies for the interruption.';
const DEFAULT_TICKER_STYLE = 'dark';
const DEFAULT_TEXT_EFFECTS = {
  line1: {
    fontWeight: 700,
    italic: false,
    fontScale: 1,
    useCustomColor: false,
    fontColor: '#ffffff',
    shadowEnabled: true,
    shadowColor: '#000000',
    shadowAngle: 120,
    shadowDepth: 6,
    shadowBlur: 8,
    shadowOpacity: 0.85,
    strokeEnabled: false,
    strokeColor: '#000000',
    strokeWidth: 0,
  },
  line2: {
    fontWeight: 400,
    italic: false,
    fontScale: 1,
    useCustomColor: false,
    fontColor: '#ffffff',
    shadowEnabled: true,
    shadowColor: '#000000',
    shadowAngle: 120,
    shadowDepth: 4,
    shadowBlur: 6,
    shadowOpacity: 0.75,
    strokeEnabled: false,
    strokeColor: '#000000',
    strokeWidth: 0,
  },
};
let renderSyncRaf = 0;
let monitorResizeObserver = null;
const INDIC_LANG_CODES = new Set(['hi', 'ta', 'te', 'ml', 'kn']);
let modalReturnFocus = null;

// ── Initialise ────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  initControlTheme();
  initOverlayStylePicker();
  const sessionId = await getOrCreateSessionId();
  configureSessionKeys(sessionId);
  restoreMediaWindow();
  initMediaWindowDrag();
  restoreOpenLpConfig();

  populateBooks();
  populateTranslations();
  populateReferenceLanguages();
  populateFonts();
  defaultOverlayModeSettings = pickModeDependentSettings(getSettings());
  delete defaultOverlayModeSettings.line2AutoLines; // unset = the mode's default (on for Bible)
  overlayModeSettings.bible = JSON.parse(JSON.stringify(defaultOverlayModeSettings));
  overlayModeSettings.speaker = JSON.parse(JSON.stringify(defaultOverlayModeSettings));
  overlayModeSettings.custom = JSON.parse(JSON.stringify(defaultOverlayModeSettings));
  loadSettings();
  syncBookNameDisplayOption();
  loadPresets();
  updatePreview();
  bindKeyboard();
  initSessionPinModal();
  initWebSocket();
  startControlStatePolling();

  // Display short session ID in the header badge
  const sessionBadge = document.getElementById('session-id-text');
  if (sessionBadge) sessionBadge.textContent = '#' + SESSION_ID;
  const settingsSessionId = document.getElementById('settings-session-id');
  if (settingsSessionId) settingsSessionId.textContent = '#' + SESSION_ID;

  // Populate the Browser Source URL in the settings panel
  const bsiUrl = document.getElementById('bsi-url');
  if (bsiUrl) {
    const outputUrl = location.origin
      + location.pathname.replace(/[^/]*$/, '')
      + 'output.html?session=' + SESSION_ID;
    bsiUrl.textContent = outputUrl;
  }

  // Restore transparent note visibility
  const savedChroma = document.querySelector('input[name="chroma"]:checked')?.value;
  const note = document.getElementById('chroma-transparent-note');
  if (note) note.style.display = (savedChroma === 'transparent') ? '' : 'none';

  initSettingsPanelUi();
  initSettingsSubsectionState();
  switchTextEffectsLine('line1');
  initMonitorRenderSync();
  initTabKeyboardNavigation();
  scheduleMonitorRenderSync();
  // Ensure output windows follow the control's current live state after reload.
  setTimeout(() => syncCurrentStateToOutputs(), 120);
  maybeShowWhatsNew();
});

// ── Populate Dropdowns ────────────────────────────────────────────────────────
function populateBooks() {
  const otGroup = document.getElementById('optgroup-ot');
  const ntGroup = document.getElementById('optgroup-nt');
  BIBLE_BOOKS.forEach(b => {
    const opt = document.createElement('option');
    opt.value        = b.name;
    opt.dataset.abbr = b.abbr;
    opt.dataset.enName = b.name;
    opt.textContent  = b.name;
    (b.testament === 'OT' ? otGroup : ntGroup).appendChild(opt);
  });
  const bookEl = document.getElementById('book');
  bookEl.value = 'John';
  populateChapters('John', 3);
  document.getElementById('verse-ref').value = '16-18';
  updateBookOptionLabels();
}

function populateReferenceLanguages() {
  const sel = document.getElementById('reference-language');
  if (!sel) return;
  sel.innerHTML = '';
  REFERENCE_LANGUAGES.forEach(lang => {
    const opt = document.createElement('option');
    opt.value = lang.value;
    opt.textContent = lang.label;
    sel.appendChild(opt);
  });
  sel.value = 'en';
}

function populateChapters(bookName, selectedChapter) {
  const book      = BIBLE_BOOKS.find(b => b.name === bookName);
  const chapterEl = document.getElementById('chapter');
  const prev      = selectedChapter || parseInt(chapterEl.value) || 1;
  chapterEl.innerHTML = '';

  const max = book ? book.maxChapters : 1;
  for (let i = 1; i <= max; i++) {
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = i;
    chapterEl.appendChild(opt);
  }
  chapterEl.value = Math.min(Math.max(prev, 1), max);
}

function populateTranslations() {
  const sel = document.getElementById('translation');
  sel.innerHTML = '';

  // "None" — hides the translation name from output (line2 will be empty)
  const noneOpt = document.createElement('option');
  noneOpt.value       = 'NONE';
  noneOpt.textContent = '— None (hide translation) —';
  sel.appendChild(noneOpt);

  const langLabel = {
    en: 'English',
    hi: 'Hindi (हिन्दी)',
    ta: 'Tamil (தமிழ்)',
    te: 'Telugu (తెలుగు)',
    ml: 'Malayalam (മലയാളം)',
    kn: 'Kannada (ಕನ್ನಡ)',
  };

  function hasFreeSource(t) {
    return !!(
      ((t.bg && canUseBibleGatewayProxy())) ||
      BIBLE_API_MAP[t.abbr] ||
      HELLOAO_MAP[t.abbr] ||
      (canUseBibleGatewayProxy() && YOUVERSION_MAP[t.abbr])
    );
  }
  function makeOption(t) {
    const opt = document.createElement('option');
    opt.value       = t.abbr;
    opt.textContent = `${t.abbr} — ${t.name}`;
    return opt;
  }

  function makeGroup(label, list) {
    if (!list.length) return;
    const grp = document.createElement('optgroup');
    grp.label = label;
    list.forEach(t => grp.appendChild(makeOption(t)));
    sel.appendChild(grp);
  }

  const langOrder = ['en', 'hi', 'ta', 'te', 'ml', 'kn'];
  const byLang = {};
  TRANSLATIONS.forEach(t => {
    const lang = t.lang || 'en';
    if (!byLang[lang]) byLang[lang] = [];
    byLang[lang].push(t);
  });

  langOrder.forEach(lang => {
    const list = byLang[lang] || [];
    if (!list.length) return;
    const free = list.filter(t => hasFreeSource(t));
    const refOnly = list.filter(t => !hasFreeSource(t));
    makeGroup(`${langLabel[lang] || lang} — Lookup Available (Free)`, free);
    makeGroup(`${langLabel[lang] || lang} — Reference Only`, refOnly);
  });

  sel.value = 'NONE';
}

function populateFonts() {
  const line1Sel = document.getElementById('line1-font-select');
  const line2Sel = document.getElementById('line2-font-select');
  populateFontSelect(line1Sel, "'Cinzel', serif");
  populateFontSelect(line2Sel, "'Cinzel', serif");
  populateFontWeightSelect('line1', DEFAULT_TEXT_EFFECTS.line1.fontWeight);
  populateFontWeightSelect('line2', DEFAULT_TEXT_EFFECTS.line2.fontWeight);
}

function populateFontSelect(sel, defaultValue) {
  if (!sel) return;
  sel.innerHTML = '';
  let lastGroup = '';
  FONT_OPTIONS.forEach(f => {
    if (f.group !== lastGroup) {
      const grp = document.createElement('optgroup');
      grp.label = f.group;
      sel.appendChild(grp);
      lastGroup = f.group;
    }
    const opt = document.createElement('option');
    opt.value       = f.value;
    opt.textContent = f.label;
    sel.lastElementChild.appendChild(opt);
  });
  sel.value = defaultValue;
}

function getFontOptionByValue(value) {
  return FONT_OPTIONS.find(f => f.value === value) || null;
}

function getSupportedWeightsForFont(fontValue) {
  const match = getFontOptionByValue(fontValue);
  const list = Array.isArray(match?.weights) && match.weights.length
    ? match.weights
    : FALLBACK_FONT_WEIGHTS;
  return Array.from(new Set(list.map(v => parseInt(v, 10)).filter(v => Number.isFinite(v))))
    .sort((a, b) => a - b);
}

function populateFontWeightSelect(lineKey, preferredWeight) {
  const fontSel = document.getElementById(`${lineKey}-font-select`);
  const weightSel = document.getElementById(`${lineKey}-font-weight`);
  if (!fontSel || !weightSel) return;

  const weights = getSupportedWeightsForFont(fontSel.value);
  const desired = parseInt(preferredWeight ?? weightSel.value, 10);
  let nextWeight = weights[0] || 400;
  if (Number.isFinite(desired) && weights.includes(desired)) {
    nextWeight = desired;
  } else if (Number.isFinite(desired) && weights.length) {
    nextWeight = weights.reduce((best, cur) => {
      return Math.abs(cur - desired) < Math.abs(best - desired) ? cur : best;
    }, weights[0]);
  }

  weightSel.innerHTML = '';
  weights.forEach(w => {
    const opt = document.createElement('option');
    opt.value = String(w);
    opt.textContent = `${FONT_WEIGHT_LABELS[w] || 'Weight'} (${w})`;
    if (w === nextWeight) opt.selected = true;
    weightSel.appendChild(opt);
  });
}

function onLineFontChange(lineKey) {
  populateFontWeightSelect(lineKey);
  onSettingsChange();
}

function getReferenceLanguage() {
  return document.getElementById('reference-language')?.value || 'en';
}

function isIndicLanguage(lang) {
  return INDIC_LANG_CODES.has(String(lang || '').toLowerCase());
}

function isIndicLanguagePairMismatch(referenceLang, translationLang) {
  const ref = String(referenceLang || 'en').toLowerCase();
  const tr = String(translationLang || 'en').toLowerCase();
  const refIndic = isIndicLanguage(ref);
  const trIndic = isIndicLanguage(tr);
  if (!refIndic && !trIndic) return false;
  if (refIndic !== trIndic) return true;
  return refIndic && trIndic && ref !== tr;
}

function getSelectedTranslationMeta() {
  const transAbbr = document.getElementById('translation')?.value || 'NONE';
  return {
    abbr: transAbbr,
    meta: TRANSLATIONS.find(t => t.abbr === transAbbr) || null,
  };
}

function getVerseFormatStyle() {
  return document.getElementById('verse-format-style')?.value || 'compact';
}

function shouldReorderVerses() {
  return !!document.getElementById('reorder-verses')?.checked;
}

function setBibleGuardrailMessage(msg = '') {
  const el = document.getElementById('bible-guardrail');
  if (!el) return;
  const text = String(msg || '').trim();
  el.textContent = text;
  el.style.display = text ? '' : 'none';
}

function enforceIndicReferenceSelectionGuardrail() {
  const refLangEl = document.getElementById('reference-language');
  if (!refLangEl) return;
  const { meta } = getSelectedTranslationMeta();
  const transLang = meta?.lang || 'en';

  if (isIndicLanguage(transLang) && refLangEl.value !== transLang) {
    refLangEl.value = transLang;
    syncBookNameDisplayOption();
    updateBookOptionLabels();
    maybeApplyLanguageFont(transLang, false);
    setLookupStatus('Reference language auto-set to match selected Indic translation language.', '');
  }
}

function getLocalizedBookName(bookName, langCode) {
  if (!bookName || !langCode || langCode === 'en') return bookName;
  return BOOK_NAME_I18N?.[langCode]?.[bookName] || bookName;
}

function shouldHideEnglishBookName() {
  return !!document.getElementById('hide-english-book-name')?.checked;
}

function syncBookNameDisplayOption() {
  const hideEnglishEl = document.getElementById('hide-english-book-name');
  if (!hideEnglishEl) return;
  const isIndicReference = getReferenceLanguage() !== 'en';
  hideEnglishEl.disabled = !isIndicReference;
  if (!isIndicReference) hideEnglishEl.checked = false;
}

function formatReferenceBookName(bookName, langCode, hideEnglishName = false) {
  if (!bookName) return '';
  if (!langCode || langCode === 'en') return bookName;
  const local = getLocalizedBookName(bookName, langCode);
  if (!local || local === bookName) return bookName;
  return hideEnglishName ? local : `${local} (${bookName})`;
}

function updateBookOptionLabels() {
  const lang = getReferenceLanguage();
  const hideEnglish = shouldHideEnglishBookName();
  const sel = document.getElementById('book');
  if (!sel) return;
  Array.from(sel.options).forEach(opt => {
    const enName = opt.dataset.enName || opt.value;
    if (lang === 'en') {
      opt.textContent = enName;
      return;
    }
    const local = getLocalizedBookName(enName, lang);
    if (!local || local === enName) {
      opt.textContent = enName;
      return;
    }
    opt.textContent = hideEnglish ? local : `${local} (${enName})`;
  });
}

function resolvedFontFamily(fontValue) {
  const raw = (fontValue || '').trim() || "'Cinzel', serif";
  return raw.includes('Noto Sans')
    ? `${raw}, sans-serif`
    : `${raw}, ${FONT_FALLBACK_STACK}`;
}

function maybeApplyLanguageFont(lang, force = false) {
  const line1Sel = document.getElementById('line1-font-select');
  const line2Sel = document.getElementById('line2-font-select');
  if (!line1Sel || !line2Sel) return;
  const currentLine1 = line1Sel.value;
  const currentLine2 = line2Sel.value;
  const next = LANGUAGE_DEFAULT_FONT[lang] || LANGUAGE_DEFAULT_FONT.en;
  if (force || currentLine1 === LANGUAGE_DEFAULT_FONT.en) line1Sel.value = next;
  if (force || currentLine2 === LANGUAGE_DEFAULT_FONT.en) line2Sel.value = next;
  populateFontWeightSelect('line1');
  populateFontWeightSelect('line2');
}

function getLineTextEffect(settings, lineKey) {
  const merged = { ...DEFAULT_TEXT_EFFECTS[lineKey], ...(settings?.textEffects?.[lineKey] || {}) };
  // Backward compatibility with presets saved before explicit enable toggles existed.
  if (typeof merged.strokeEnabled === 'undefined') {
    merged.strokeEnabled = (parseFloat(merged.strokeWidth) || 0) > 0;
  }
  if (typeof merged.shadowEnabled === 'undefined') {
    merged.shadowEnabled = true;
  }
  return merged;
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

// Text Effects shadow and stroke apply only when switched on; when off, the
// selected Overlay Style keeps its own text treatment (outline, halo, none).
function applyLineEffectToEl(el, effect) {
  if (!el || !effect) return;
  el.style.fontWeight = String(effect.fontWeight || '');
  el.style.fontStyle = effect.italic ? 'italic' : '';
  el.style.color = effect.useCustomColor ? (effect.fontColor || '#ffffff') : '';
  const shadowEnabled = effect.shadowEnabled !== false;
  const depth = Math.max(0, parseFloat(effect.shadowDepth) || 0);
  const angle = ((parseFloat(effect.shadowAngle) || 0) % 360) * (Math.PI / 180);
  const blur = Math.max(0, parseFloat(effect.shadowBlur) || 0);
  const opacity = Math.max(0, Math.min(1, parseFloat(effect.shadowOpacity) || 0));
  const x = Math.cos(angle) * depth;
  const y = Math.sin(angle) * depth;
  const shadowColor = hexToRgba(effect.shadowColor, opacity);
  el.style.textShadow = !shadowEnabled ? ''
    : (depth > 0 || blur > 0)
      ? `${x.toFixed(1)}px ${y.toFixed(1)}px ${blur.toFixed(1)}px ${shadowColor}`
      : 'none';

  const strokeEnabled = !!effect.strokeEnabled;
  const strokeWidth = Math.max(0, parseFloat(effect.strokeWidth) || 0);
  el.style.webkitTextStroke = (strokeEnabled && strokeWidth > 0)
    ? `${strokeWidth.toFixed(1)}px ${effect.strokeColor || '#000000'}`
    : '';
}

function applyLineTextEffects(line1El, line2El, settings) {
  const l1 = getLineTextEffect(settings, 'line1');
  const l2 = getLineTextEffect(settings, 'line2');
  applyLineEffectToEl(line1El, l1);
  applyLineEffectToEl(line2El, l2);

  if (line1El) {
    line1El.style.fontSize = '';
    const base = parseFloat(getComputedStyle(line1El).fontSize) || 20;
    const scale = Math.max(0.3, parseFloat(l1.fontScale) || 1);
    line1El.style.fontSize = `${(base * scale).toFixed(1)}px`;
  }
  if (line2El) {
    line2El.style.fontSize = '';
    const base = parseFloat(getComputedStyle(line2El).fontSize) || 16;
    const scale = Math.max(0.3, parseFloat(l2.fontScale) || 1);
    line2El.style.fontSize = `${(base * scale).toFixed(1)}px`;
    line2El.dataset.styleSize = (base * scale).toFixed(1); // the operator's size; Auto lines starts here
  }
}

// ── Mode Toggle ───────────────────────────────────────────────────────────────
function setMode(mode) {
  if (!['bible', 'speaker', 'custom', 'ticker', 'media', 'lyrics'].includes(mode)) return;
  const modeChanged = mode !== currentMode;

  // Persist outgoing mode-specific style only when actually switching modes.
  // If we store while mode is unchanged, transient UI reloads can overwrite
  // speaker settings with bible settings (or vice versa).
  if (modeChanged && isOverlayMode(currentMode)) {
    storeCurrentModeDependentSettings();
    activeOverlaySettingsMode = currentMode;
  }

  currentMode = mode;

  if (isOverlayMode(mode)) {
    activeOverlaySettingsMode = mode;
    applyModeDependentSettingsToUi(mode);
  }

  ['bible', 'speaker', 'custom', 'ticker', 'media', 'lyrics'].forEach((name) => {
    const tab = document.getElementById(`tab-${name}`);
    const panel = document.getElementById(`panel-${name}`);
    const selected = name === mode;
    tab?.classList.toggle('active', selected);
    tab?.setAttribute('aria-selected', selected ? 'true' : 'false');
    tab?.setAttribute('tabindex', selected ? '0' : '-1');
    panel?.classList.toggle('hidden', !selected);
    if (panel) panel.hidden = !selected;
  });

  if (mode === 'bible') {
    document.getElementById('speaker-name').value  = '';
    document.getElementById('speaker-title').value = '';
  }

  const presetsSection = document.querySelector('.presets-section');
  if (presetsSection) presetsSection.style.display = mode === 'media' || mode === 'lyrics' ? 'none' : '';
  const keyWindowPanel = document.getElementById('panel-key-window');
  if (keyWindowPanel) {
    keyWindowPanel.hidden = mode !== 'media' && mode !== 'lyrics';
    keyWindowPanel.classList.toggle('hidden', keyWindowPanel.hidden);
  }

  renderPresets();
  updatePreview();
  updateCutToAirButtonState();
}

// ── Change Handlers ───────────────────────────────────────────────────────────
function onBookChange() {
  const bookName = document.getElementById('book').value;
  populateChapters(bookName, 1);
  document.getElementById('verse-ref').value = '';
  document.getElementById('verse-validation').textContent = '';
  document.getElementById('verse-validation').className = 'verse-validation';
  clearVerseText();
  updatePreview();
}

function onBibleChange() {
  autoSyncReferenceLanguageFromTranslation();
  enforceIndicReferenceSelectionGuardrail();
  validateVerseInput();
  clearVerseText();
  syncBibleLineOptions();
  updatePreview();
}
function onBibleLineOptionsChange() {
  syncBibleLineOptions();
  updateBookOptionLabels();
  updatePreview();
}
function onReferenceLanguageChange() {
  const lang = getReferenceLanguage();
  enforceIndicReferenceSelectionGuardrail();
  syncBookNameDisplayOption();
  updateBookOptionLabels();
  if (lang !== 'en') maybeApplyLanguageFont(lang, false);
  syncBibleLineOptions();
  updatePreview();
}
function onSpeakerChange() {
  const speakerNameEl = document.getElementById('speaker-name');
  if (speakerNameEl) speakerNameEl.setCustomValidity('');
  updateCutToAirButtonState();
  updatePreview();
}

function onCustomChange() {
  const customTextEl = document.getElementById('custom-text');
  if (customTextEl) customTextEl.setCustomValidity('');
  updateCutToAirButtonState();
  updatePreview();
}

function onTickerChange() { updatePreview(); }

function onTransitionChange() {
  updateTransitionButtonLabel();
  onSettingsChange();
}

function onTickerSizeInput() {
  const h = parseInt(document.getElementById('ticker-bar-height')?.value || '68', 10);
  const t = parseInt(document.getElementById('ticker-font-size')?.value || '28', 10);
  const b = parseInt(document.getElementById('ticker-badge-size')?.value || '22', 10);
  const hVal = document.getElementById('ticker-bar-height-val');
  const tVal = document.getElementById('ticker-font-size-val');
  const bVal = document.getElementById('ticker-badge-size-val');
  if (hVal) hVal.textContent = `${h}px`;
  if (tVal) tVal.textContent = `${t}px`;
  if (bVal) bVal.textContent = `${b}px`;
}

function onLtBgOpacityInput() {
  const v = parseFloat(document.getElementById('lt-bg-opacity')?.value || '0.88').toFixed(2);
  const a = document.getElementById('lt-bg-opacity-val');
  const b = document.getElementById('lt-bg-opacity-display');
  if (a) a.textContent = v;
  if (b) b.textContent = v;
}

function onLtWidthInput() {
  const v = parseInt(document.getElementById('lt-width')?.value || '100', 10);
  const a = document.getElementById('lt-width-val');
  const b = document.getElementById('lt-width-display');
  if (a) a.textContent = `${v}%`;
  if (b) b.textContent = `${v}%`;
}

function formatSignedPercent(v) {
  const n = Math.round((parseFloat(v) || 0) * 10) / 10;
  return `${n > 0 ? '+' : ''}${n}%`;
}

function onLtOffsetInput() {
  const x = document.getElementById('lt-offset-x')?.value || '0';
  const y = document.getElementById('lt-offset-y')?.value || '0';
  const xText = formatSignedPercent(x);
  const yText = formatSignedPercent(y);
  const xLabel = document.getElementById('lt-offset-x-val');
  const yLabel = document.getElementById('lt-offset-y-val');
  const xDisplay = document.getElementById('lt-offset-x-display');
  const yDisplay = document.getElementById('lt-offset-y-display');
  if (xLabel) xLabel.textContent = xText;
  if (xDisplay) xDisplay.textContent = xText;
  if (yLabel) yLabel.textContent = yText;
  if (yDisplay) yDisplay.textContent = yText;
}

function onLtTextLeftPaddingInput() {
  const v = parseInt(document.getElementById('lt-text-left-padding')?.value || '28', 10);
  const a = document.getElementById('lt-text-left-padding-val');
  const b = document.getElementById('lt-text-left-padding-display');
  if (a) a.textContent = `${v}px`;
  if (b) b.textContent = `${v}px`;
}

function onLine2MaxLinesInput() {
  const v = parseInt(document.getElementById('line2-max-lines')?.value || '2', 10);
  const a = document.getElementById('line2-max-lines-val');
  const b = document.getElementById('line2-max-lines-display');
  if (a) a.textContent = String(v);
  if (b) b.textContent = String(v);
}

function onTickerStyleChange() {
  const style  = document.getElementById('ticker-style')?.value;
  const custom = document.getElementById('ticker-custom-colors');
  if (custom) custom.classList.toggle('visible', style === 'custom');
  updatePreview();
}

// Multiline and Max Lines do not apply while Auto lines is on.
function updateLine2AutoLinesState() {
  const auto = !!document.getElementById('line2-auto-lines')?.checked;
  ['line2-multiline', 'line2-max-lines'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.disabled = auto;
  });
}

function updateLowerThirdDirectionState() {
  const style = document.getElementById('style-select')?.value || 'gradient';
  const select = document.getElementById('lt-bg-direction');
  if (!select) return;
  const supported = DIRECTIONAL_LOWER_THIRD_STYLES.has(style);
  select.disabled = !supported;
  select.title = supported
    ? 'Mirror side-biased backgrounds and accent strips.'
    : 'This lower-third style has no side-biased background to mirror.';
}

const MODE_DEPENDENT_SETTING_KEYS = [
  'style', 'accentColor', 'ltBgColor', 'ltBgOpacity', 'ltWidth', 'ltOffsetX', 'ltOffsetY',
  'ltMinHeight',
  'lowerThirdDirection',
  'ltTextLeftPadding', 'line2AutoLines', 'line2Multiline', 'line2MaxLines', 'position', 'font', 'line1Font',
  'line2Font', 'textAlign', 'textEffects'
];

function getOverlayStyleModeForEditing() {
  if (isOverlayMode(currentMode)) return currentMode;
  return activeOverlaySettingsMode || 'bible';
}

function isOverlayMode(mode) {
  return mode === 'bible' || mode === 'speaker' || mode === 'custom';
}

function pickModeDependentSettings(settings) {
  const out = {};
  MODE_DEPENDENT_SETTING_KEYS.forEach((k) => {
    if (settings[k] !== undefined) out[k] = (k === 'textEffects')
      ? JSON.parse(JSON.stringify(settings[k]))
      : settings[k];
  });
  return out;
}

function storeCurrentModeDependentSettings() {
  const mode = getOverlayStyleModeForEditing();
  if (!isOverlayMode(mode)) return;
  overlayModeSettings[mode] = pickModeDependentSettings(getSettings());
}

function applyModeDependentSettingsToUi(mode) {
  const saved = overlayModeSettings[mode] || defaultOverlayModeSettings;
  if (!saved) return;

  if (saved.style) {
    const el = document.getElementById('style-select');
    if (el) el.value = saved.style === 'inline-glass' ? 'inline-duo' : saved.style; // Inline glass was merged into Inline duo
  }
  if (saved.accentColor) {
    const el = document.getElementById('accent-color');
    if (el) el.value = saved.accentColor;
  }
  if (saved.ltBgColor) {
    const el = document.getElementById('lt-bg-color');
    if (el) el.value = saved.ltBgColor;
  }
  if (saved.ltBgOpacity !== undefined) {
    const el = document.getElementById('lt-bg-opacity');
    if (el) el.value = String(saved.ltBgOpacity);
  }
  if (saved.ltWidth !== undefined) {
    const el = document.getElementById('lt-width');
    if (el) el.value = String(saved.ltWidth);
  }
  if (saved.ltOffsetX !== undefined) {
    const el = document.getElementById('lt-offset-x');
    if (el) el.value = String(saved.ltOffsetX);
  }
  if (saved.ltOffsetY !== undefined) {
    const el = document.getElementById('lt-offset-y');
    if (el) el.value = String(saved.ltOffsetY);
  }
  if (saved.ltMinHeight !== undefined) {
    const el = document.getElementById('lt-min-height');
    if (el) el.value = String(saved.ltMinHeight);
  }
  if (saved.lowerThirdDirection) {
    const el = document.getElementById('lt-bg-direction');
    if (el) el.value = saved.lowerThirdDirection;
  }
  if (saved.ltTextLeftPadding !== undefined) {
    const el = document.getElementById('lt-text-left-padding');
    if (el) el.value = String(saved.ltTextLeftPadding);
  }
  {
    // Auto lines is on by default for Bible verses.
    const el = document.getElementById('line2-auto-lines');
    if (el) el.checked = saved.line2AutoLines ?? (mode === 'bible');
  }
  if (saved.line2Multiline !== undefined) {
    const el = document.getElementById('line2-multiline');
    if (el) el.checked = !!saved.line2Multiline;
  }
  if (saved.line2MaxLines !== undefined) {
    const el = document.getElementById('line2-max-lines');
    if (el) el.value = String(saved.line2MaxLines);
  }
  if (saved.position) {
    const el = document.getElementById('position-select');
    if (el) el.value = saved.position;
  }

  const legacyFont = saved.font || "'Cinzel', serif";
  const line1Sel = document.getElementById('line1-font-select');
  const line2Sel = document.getElementById('line2-font-select');
  if (line1Sel) line1Sel.value = saved.line1Font || legacyFont;
  if (line2Sel) line2Sel.value = saved.line2Font || saved.line1Font || legacyFont;

  if (saved.textAlign) {
    const r = document.querySelector(`input[name="textAlign"][value="${saved.textAlign}"]`);
    if (r) r.checked = true;
  }

  if (saved.textEffects) {
    setTextEffectsUI(saved.textEffects);
  } else {
    populateFontWeightSelect('line1');
    populateFontWeightSelect('line2');
  }

  onLtBgOpacityInput();
  onLtWidthInput();
  onLtOffsetInput();
  onLtTextLeftPaddingInput();
  onLine2MaxLinesInput();
  updateLowerThirdDirectionState();
  updateLine2AutoLinesState();
  updateTextEffectLabels();
  syncOverlayStylePicker();
}

function updateCutToAirButtonState() {
  const btn = document.getElementById('btn-show');
  if (!btn) return;
  if (!btn.dataset.defaultTitle) {
    btn.dataset.defaultTitle = btn.title || 'Take to Air';
  }
  const speakerName = document.getElementById('speaker-name')?.value.trim() || '';
  const customText = document.getElementById('custom-text')?.value.trim() || '';
  const mustDisable = (currentMode === 'speaker' && !speakerName)
    || (currentMode === 'custom' && !customText)
    || (currentMode === 'media' && !mediaSlides.length);
  btn.disabled = mustDisable;
  btn.setAttribute('aria-disabled', mustDisable ? 'true' : 'false');
  btn.title = currentMode === 'speaker' && !speakerName
    ? 'Enter Speaker Name before taking to air.'
    : currentMode === 'custom' && !customText
    ? 'Enter Custom Text before taking to air.'
    : currentMode === 'media' && !mediaSlides.length
    ? 'Load images or slides before taking to air.'
    : btn.dataset.defaultTitle;
  updateTransitionButtonLabel();
}

function updateTransitionButtonLabel() {
  const label = document.getElementById('btn-show-label');
  const select = document.getElementById('transition-select');
  if (!label || !select) return;
  const text = {
    none: 'CUT TO AIR',
    fade: 'FADE TO AIR',
    swipe: 'SWIPE TO AIR',
    slide: 'SLIDE TO AIR',
  }[select.value] || 'TAKE TO AIR';
  label.textContent = currentMode === 'lyrics' ? `FOLLOW ${lyricsSourceName().toUpperCase()}` : text;
}

function autoSyncReferenceLanguageFromTranslation() {
  const transAbbr = document.getElementById('translation')?.value;
  if (!transAbbr || transAbbr === 'NONE') return;
  const translation = TRANSLATIONS.find(t => t.abbr === transAbbr);
  const lang = translation?.lang;
  if (!lang) return;
  const langSel = document.getElementById('reference-language');
  if (!langSel) return;
  if (isIndicLanguage(lang) && langSel.value !== lang) {
    langSel.value = lang;
    syncBookNameDisplayOption();
    updateBookOptionLabels();
    maybeApplyLanguageFont(lang, false);
  } else if (langSel.value === 'en') {
    langSel.value = lang;
    syncBookNameDisplayOption();
    updateBookOptionLabels();
    maybeApplyLanguageFont(lang, false);
  }
}

function syncBibleLineOptions() {
  const translation = document.getElementById('translation')?.value || 'NONE';
  const hideLine2El = document.getElementById('hide-translation-line2');
  const includeVerseEl = document.getElementById('include-verse-text');
  const appendAbbrEl = document.getElementById('append-translation-abbr-line1');
  if (!appendAbbrEl) return;

  const refLang = getReferenceLanguage();
  const translationMeta = TRANSLATIONS.find(t => t.abbr === translation);
  const translationLang = translationMeta?.lang || 'en';
  const isIndicRef = isIndicLanguage(refLang);
  const translationSet = translation !== 'NONE';
  const pairMismatch = isIndicLanguagePairMismatch(refLang, translationSet ? translationLang : 'en');

  const hideLine2 = !!hideLine2El?.checked;
  const includeVerse = !!includeVerseEl?.checked;
  const showingVerseText = includeVerse && !!verseTextCurrent && !referenceOnlyLookup;
  const line2ShowsFullTranslation = translation !== 'NONE' && !hideLine2 && !showingVerseText;
  const canAppend = translation !== 'NONE' && (hideLine2 || showingVerseText);

  if (line2ShowsFullTranslation || !canAppend) {
    appendAbbrEl.checked = false;
  }
  appendAbbrEl.disabled = !canAppend;

  // Guardrail: Indic reference+translation language must match exactly for line-2 verse text.
  const blockVerseText = isIndicRef && (!translationSet || pairMismatch);
  if (includeVerseEl) {
    if (blockVerseText) {
      includeVerseEl.checked = false;
      includeVerseEl.disabled = true;
      if (!translationSet) {
        setBibleGuardrailMessage('Select a matching Indic translation to use verse text on line 2.');
      } else {
        setBibleGuardrailMessage('For Indic mode, translation language must match reference language (for example, Tamil + Tamil).');
      }
    } else if (!referenceOnlyLookup) {
      includeVerseEl.disabled = false;
      setBibleGuardrailMessage('');
    }
  }
}

// ── Verse Reference Validation ────────────────────────────────────────────────
function parseVerseRef(raw) {
  // Strip trailing separator characters before parsing
  const str = raw.trim().replace(/[–—]/g, '-').replace(/[-,.\s]+$/, '');
  if (!str) return { tokens: [], error: null };

  const segments = str.split(',').map(s => s.trim()).filter(Boolean);
  const tokens   = [];

  for (const seg of segments) {
    if (seg.includes('-')) {
      const parts = seg.split('-').map(s => s.trim());
      if (parts.length !== 2) return { tokens: [], error: `Invalid range: "${seg}"` };
      const a = parseInt(parts[0], 10);
      const b = parseInt(parts[1], 10);
      if (isNaN(a) || isNaN(b)) return { tokens: [], error: `Non-numeric value in "${seg}"` };
      if (a <= 0 || b <= 0)     return { tokens: [], error: `Verse numbers must be ≥ 1` };
      if (a > b)                return { tokens: [], error: `Range start (${a}) must not exceed end (${b})` };
      tokens.push({ type: 'range', from: a, to: b });
    } else {
      const n = parseInt(seg, 10);
      if (isNaN(n)) return { tokens: [], error: `"${seg}" is not a valid verse number` };
      if (n <= 0)   return { tokens: [], error: `Verse numbers must be ≥ 1` };
      tokens.push({ type: 'single', v: n });
    }
  }
  return { tokens, error: null };
}

// Walk tokens in order; stop (and clamp ranges) at the first value exceeding maxVerse.
// Returns { valid: Token[], clipped: bool, firstExcess: number|null }
function sanitiseTokens(tokens, maxVerse) {
  if (!maxVerse || maxVerse >= 999) return { valid: tokens, clipped: false, firstExcess: null };
  const valid = [];
  let clipped = false;
  let firstExcess = null;
  for (const tok of tokens) {
    if (tok.type === 'single') {
      if (tok.v > maxVerse) { clipped = true; firstExcess = tok.v; break; }
      valid.push(tok);
    } else {
      if (tok.from > maxVerse) { clipped = true; firstExcess = tok.from; break; }
      if (tok.to > maxVerse) {
        valid.push({ type: 'range', from: tok.from, to: maxVerse });
        clipped = true; firstExcess = tok.to; break;
      }
      valid.push(tok);
    }
  }
  return { valid, clipped, firstExcess };
}

function validateVerseInput() {
  const validationEl = document.getElementById('verse-validation');
  const raw          = document.getElementById('verse-ref').value.trim();

  if (!raw) {
    validationEl.textContent = '';
    validationEl.className   = 'verse-validation';
    return true;
  }

  const bookName = document.getElementById('book').value;
  const chapIdx  = parseInt(document.getElementById('chapter').value, 10) - 1;
  const book     = BIBLE_BOOKS.find(b => b.name === bookName);
  const maxVerse = book && book.verses ? book.verses[chapIdx] : 999;

  const { tokens, error } = parseVerseRef(raw);

  if (error) {
    validationEl.textContent = '✗ ' + error;
    validationEl.className   = 'verse-validation invalid';
    return false;
  }

  if (tokens.length === 0) {
    validationEl.textContent = '';
    validationEl.className   = 'verse-validation';
    return true;
  }

  const { valid, clipped, firstExcess } = sanitiseTokens(tokens, maxVerse);

  if (valid.length === 0) {
    // Every entry is out of range — nothing can be displayed
    validationEl.textContent = `✗ Verse ${firstExcess} exceeds chapter max (${maxVerse})`;
    validationEl.className   = 'verse-validation invalid';
    return false;
  }

  if (clipped) {
    // Partial — some valid verses exist, excess is stripped from output
    validationEl.textContent = `⚠ Verse ${firstExcess} exceeds max (${maxVerse}) — output will use valid verses only`;
    validationEl.className   = 'verse-validation warning';
    return true;
  }

  validationEl.textContent = `✓ Valid — chapter has ${maxVerse} verses`;
  validationEl.className   = 'verse-validation valid';
  return true;
}

function compressVerseNumbersToTokens(numbers) {
  if (!numbers.length) return [];
  const sorted = Array.from(new Set(numbers)).sort((a, b) => a - b);
  const out = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    if (cur === prev + 1) {
      prev = cur;
      continue;
    }
    out.push(start === prev ? { type: 'single', v: start } : { type: 'range', from: start, to: prev });
    start = prev = cur;
  }
  out.push(start === prev ? { type: 'single', v: start } : { type: 'range', from: start, to: prev });
  return out;
}

function normalizeVerseTokens(tokens, options = {}) {
  if (!options.reorder) return tokens;
  return compressVerseNumbersToTokens(expandVerseTokens(tokens));
}

// Format verse ref for display, optionally sanitising against maxVerse first.
function formatVerseRef(raw, maxVerse, options = {}) {
  const { tokens, error } = parseVerseRef(raw);
  if (error || tokens.length === 0) return raw.trim().replace(/[-,.\s]+$/, '');
  const toUse = maxVerse ? sanitiseTokens(tokens, maxVerse).valid : tokens;
  if (toUse.length === 0) return '';
  const normalized = normalizeVerseTokens(toUse, options);
  const spaced = options.style === 'spaced';
  return normalized.map(tok => {
    if (tok.type === 'single') return String(tok.v);
    return spaced ? `${tok.from} - ${tok.to}` : `${tok.from}–${tok.to}`;
  }).join(', ');
}

// ── Bible API — Verse Text Lookup ─────────────────────────────────────────────
// Lookup order:
//   Tier 0: local /api/verse proxy (BibleGateway scraper via server.js, free)
//   Tier 1: bible-api.com (free, no key)       — KJV, ASV, WEB, YLT, DARBY, BBE
//   Tier 2: bible.helloao.org (free, no key)   — BSB
//   Tier 3: local /api/youversion proxy (free) — mapped translations in YOUVERSION_MAP
//   Fallback: ASV via Tier 1 (reference-only) — unsupported translations & NONE
// See data.js for BIBLE_API_MAP, HELLOAO_MAP, YOUVERSION_MAP, and USFM_CODES.

const HELLOAO_BASE  = 'https://bible.helloao.org/api';

// Cache size guards — prevent unbounded growth during long sessions
const MAX_VERSE_CACHE   = 200;
function pruneCacheIfNeeded(cache, max) {
  const keys = Object.keys(cache);
  if (keys.length >= max) delete cache[keys[0]];  // evict oldest (insertion order)
}

// ── Verse number helpers ──────────────────────────────────────────────────────
const _SUPER_DIGITS = ['⁰','¹','²','³','⁴','⁵','⁶','⁷','⁸','⁹'];
function toSuperNum(n) {
  return String(n).split('').map(d => _SUPER_DIGITS[+d]).join('');
}
function countTokenVerses(tokens) {
  return tokens.reduce((n, t) => n + (t.type === 'single' ? 1 : t.to - t.from + 1), 0);
}

function canUseBibleGatewayProxy() {
  return location.protocol !== 'file:';
}

function expandVerseTokens(tokens) {
  const verses = [];
  for (const tok of tokens) {
    if (tok.type === 'single') verses.push(tok.v);
    else for (let i = tok.from; i <= tok.to; i++) verses.push(i);
  }
  return verses;
}

async function fetchBibleGatewayText(book, chapter, validTokens, transAbbr, prefixed) {
  const bgVersion = BIBLEGATEWAY_MAP[transAbbr] || transAbbr;
  const verseList = expandVerseTokens(validTokens);
  const parts = [];

  // Fetch each verse individually so we can preserve superscript numbering format.
  for (const verseNum of verseList) {
    const url = `/api/verse?book=${encodeURIComponent(book)}&chapter=${encodeURIComponent(chapter)}&verses=${verseNum}&version=${encodeURIComponent(bgVersion)}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`BibleGateway HTTP ${r.status}`);
    const data = await r.json();
    const text = (data?.passage || '').replace(/\s+/g, ' ').trim();
    if (text) parts.push(prefixed(verseNum, text));
  }

  if (!parts.length) throw new Error('No text from BibleGateway');
  return parts.join(' ');
}

async function fetchBibleApiText(book, chapter, validTokens, transAbbr, prefixed, isRefOnly) {
  const freeApiTrans = isRefOnly ? 'asv' : BIBLE_API_MAP[transAbbr];
  if (!freeApiTrans) throw new Error('bible-api not configured for translation');
  const verseParam = validTokens.map(t =>
    t.type === 'single' ? String(t.v) : `${t.from}-${t.to}`
  ).join(',');
  const ref = `${book} ${chapter}:${verseParam}`;
  const url = `https://bible-api.com/${encodeURIComponent(ref)}?translation=${freeApiTrans}`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`bible-api HTTP ${r.status}`);
  const data = await r.json();
  if (Array.isArray(data.verses) && data.verses.length > 0) {
    return data.verses.map(v => prefixed(v.verse, v.text.trim())).join(' ');
  }
  if (data.text) return data.text.trim();
  throw new Error('No text in bible-api response');
}

async function fetchHelloAoText(book, chapter, validTokens, transAbbr, prefixed) {
  const helloaoId = HELLOAO_MAP[transAbbr];
  if (!helloaoId) throw new Error('helloao not configured for translation');
  const usfmBook = USFM_CODES[book];
  if (!usfmBook) throw new Error('Book not recognised for API lookup.');
  const url = `${HELLOAO_BASE}/${helloaoId}/${usfmBook}/${chapter}.json`;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`helloao HTTP ${r.status}`);
  const data = await r.json();
  const verses = (data?.chapter?.content || []).filter(c => c.type === 'verse');
  const verseMap = {};
  for (const v of verses) {
    // Pieces are strings or objects such as { text, wordsOfJesus } / { text, poem };
    // footnote markers ({ noteId }) and line breaks carry no text.
    const text = v.content
      .map(c => (typeof c === 'string' ? c : (typeof c?.text === 'string' ? c.text : '')))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (text) verseMap[v.number] = text;
  }
  const parts = [];
  for (const tok of validTokens) {
    if (tok.type === 'single') {
      if (verseMap[tok.v]) parts.push(prefixed(tok.v, verseMap[tok.v]));
    } else {
      for (let i = tok.from; i <= tok.to; i++) {
        if (verseMap[i]) parts.push(prefixed(i, verseMap[i]));
      }
    }
  }
  const text = parts.join(' ');
  if (!text) throw new Error('No text in helloao response');
  return text;
}

async function fetchYouVersionText(book, chapter, validTokens, transAbbr, prefixed) {
  const yvVersion = YOUVERSION_MAP[transAbbr];
  if (!yvVersion) throw new Error('youversion not configured for translation');
  const bookAlias = USFM_CODES[book];
  if (!bookAlias) throw new Error('Book not recognised for YouVersion lookup.');

  const verseList = expandVerseTokens(validTokens);
  const parts = [];
  for (const verseNum of verseList) {
    const url = `/api/youversion?book=${encodeURIComponent(book)}&book_alias=${encodeURIComponent(bookAlias)}&chapter=${encodeURIComponent(chapter)}&verses=${encodeURIComponent(verseNum)}&version=${encodeURIComponent(yvVersion)}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error(`YouVersion HTTP ${r.status}`);
    const data = await r.json();
    const text = (data?.passage || '').replace(/\s+/g, ' ').trim();
    if (text) parts.push(prefixed(verseNum, text));
  }
  const text = parts.join(' ');
  if (!text) throw new Error('No text in YouVersion response');
  return text;
}

function hasExpectedScript(text, lang) {
  if (!text || !lang || lang === 'en') return true;
  const ranges = {
    hi: /[\u0900-\u097F]/,
    ta: /[\u0B80-\u0BFF]/,
    te: /[\u0C00-\u0C7F]/,
    ml: /[\u0D00-\u0D7F]/,
    kn: /[\u0C80-\u0CFF]/,
  };
  const rx = ranges[lang];
  return rx ? rx.test(text) : true;
}

function getLanguageFallbackAbbrs(requestedAbbr) {
  if (!requestedAbbr || requestedAbbr === 'NONE') return [];
  const tr = TRANSLATIONS.find(t => t.abbr === requestedAbbr);
  const lang = tr?.lang;
  if (!lang || lang === 'en') return [];
  return TRANSLATIONS
    .filter(t => t.lang === lang && t.abbr !== requestedAbbr)
    .filter(t => (
      ((t.bg && canUseBibleGatewayProxy()) || BIBLEGATEWAY_MAP[t.abbr]) ||
      BIBLE_API_MAP[t.abbr] ||
      HELLOAO_MAP[t.abbr] ||
      (canUseBibleGatewayProxy() && YOUVERSION_MAP[t.abbr])
    ))
    .map(t => t.abbr);
}

async function lookupVerse() {
  const book      = document.getElementById('book').value;
  const chapter   = document.getElementById('chapter').value;
  const verseRaw  = document.getElementById('verse-ref').value.trim();
  const transAbbr = document.getElementById('translation').value;
  const refLang   = getReferenceLanguage();

  if (!chapter || !verseRaw) {
    setLookupStatus('Enter a chapter and verse first.', 'error');
    return;
  }

  const { tokens, error } = parseVerseRef(verseRaw);
  if (error || tokens.length === 0) {
    setLookupStatus('Fix verse reference before looking up.', 'error');
    return;
  }

  // Sanitise tokens against this chapter's verse count
  const bookObj  = BIBLE_BOOKS.find(b => b.name === book);
  const chapIdx  = parseInt(chapter, 10) - 1;
  const maxVerse = bookObj && bookObj.verses ? bookObj.verses[chapIdx] : 999;
  const { valid: validTokensBase } = sanitiseTokens(tokens, maxVerse);
  const validTokens = normalizeVerseTokens(validTokensBase, { reorder: shouldReorderVerses() });

  if (validTokens.length === 0) {
    setLookupStatus('No valid verse numbers to look up.', 'error');
    return;
  }

  const DEFAULT_FALLBACK_ABBR = 'NASB';
  const requestedAbbr = (transAbbr && transAbbr !== 'NONE') ? transAbbr : '';
  const requestedMeta = requestedAbbr ? TRANSLATIONS.find(t => t.abbr === requestedAbbr) : null;
  const requestedLang = requestedMeta?.lang || 'en';

  if (isIndicLanguagePairMismatch(refLang, requestedLang)) {
    setLookupStatus('Reference language and translation language must match for Indic verse lookup.', 'error');
    setBibleGuardrailMessage('Choose a translation in the same Indic language as the selected reference language.');
    return;
  }
  const cacheTransKey = requestedAbbr || DEFAULT_FALLBACK_ABBR;

  // Canonical cache key. Reference-only lookups share a single ASV-sourced cache entry.
  const verseKey = validTokens.map(t =>
    t.type === 'single' ? String(t.v) : `${t.from}-${t.to}`
  ).join(',');
  const cacheKey = `${book}|${chapter}|${verseKey}|${cacheTransKey}`;

  const cached = verseTextCache[cacheKey];
  if (cached) {
    displayVerseText(cached.text, cached.refOnly);
    return;
  }

  // Verse-number prefix: prepend superscript number when multiple verses are shown
  const showVerseNums = countTokenVerses(validTokens) > 1;
  const prefixed = (num, text) => showVerseNums ? `${toSuperNum(num)} ${text}` : text;

  setLookupStatus('Looking up…', 'loading');

  // Provider order = primary + fallbacks.
  // If no translation is selected or selected translation fails, default fallback is NASB via BibleGateway.
  const providers = [];
  const seenProviderKeys = new Set();
  function addProvidersForTranslation(abbr, isFallback = false) {
    if (!abbr) return;
    const canBg = canUseBibleGatewayProxy() && !!(BIBLEGATEWAY_MAP[abbr] || TRANSLATIONS.find(t => t.abbr === abbr)?.bg);
    const list = [];
    if (canBg) list.push('biblegateway');
    if (BIBLE_API_MAP[abbr]) list.push('bible-api');
    if (HELLOAO_MAP[abbr]) list.push('helloao');
    if (canUseBibleGatewayProxy() && YOUVERSION_MAP[abbr]) list.push('youversion');
    list.forEach(id => {
      const key = `${id}|${abbr}`;
      if (seenProviderKeys.has(key)) return;
      seenProviderKeys.add(key);
      providers.push({ id, abbr, refOnly: false, fallback: isFallback });
    });
  }

  // Primary providers from selected translation
  addProvidersForTranslation(requestedAbbr, false);

  // Language-level fallbacks: if selected translation fails, try same-language
  // alternatives before defaulting to NASB.
  getLanguageFallbackAbbrs(requestedAbbr).forEach(abbr => addProvidersForTranslation(abbr, true));

  // Default fallback when no translation is set or selected translation has no/failed text
  if (!isIndicLanguage(requestedLang) && (!requestedAbbr || requestedAbbr !== DEFAULT_FALLBACK_ABBR)) {
    addProvidersForTranslation(DEFAULT_FALLBACK_ABBR, true);
  }

  // Final reference-only fallback if no source is available at all
  if (providers.length === 0) providers.push({ id: 'reference-asv', abbr: 'ASV', refOnly: true });

  let lastError = null;
  for (const p of providers) {
    try {
      let text = '';
      if (p.id === 'biblegateway') text = await fetchBibleGatewayText(book, chapter, validTokens, p.abbr, prefixed);
      if (p.id === 'bible-api') text = await fetchBibleApiText(book, chapter, validTokens, p.abbr, prefixed, false);
      if (p.id === 'helloao') text = await fetchHelloAoText(book, chapter, validTokens, p.abbr, prefixed);
      if (p.id === 'youversion') text = await fetchYouVersionText(book, chapter, validTokens, p.abbr, prefixed);
      if (p.id === 'reference-asv') text = await fetchBibleApiText(book, chapter, validTokens, p.abbr, prefixed, true);
      if (text) {
        const lang = TRANSLATIONS.find(t => t.abbr === p.abbr)?.lang || 'en';
        if (!hasExpectedScript(text, lang)) {
          throw new Error(`${p.abbr} returned unexpected script for ${lang}`);
        }
        if (requestedAbbr && p.abbr !== requestedAbbr && !p.refOnly) {
          // The text came from another translation: select it, so the label on air names
          // the Bible the words are from, and say so.
          const sel = document.getElementById('translation');
          if (sel) sel.value = p.abbr;
          finaliseLookup(`${book}|${chapter}|${verseKey}|${p.abbr}`, text, false);
          setLookupStatus(`${requestedAbbr} could not be loaded, so ${p.abbr} is shown instead.`, 'error');
          return;
        }
        finaliseLookup(cacheKey, text, p.refOnly);
        return;
      }
    } catch (err) {
      lastError = err;
    }
  }

  setLookupStatus(`Lookup failed: ${lastError?.message || 'No provider succeeded'}`, 'error');
}

function finaliseLookup(cacheKey, rawText, refOnly = false) {
  const clean = rawText.replace(/\n/g, ' ').replace(/\s+/g, ' ').trim();
  pruneCacheIfNeeded(verseTextCache, MAX_VERSE_CACHE);
  verseTextCache[cacheKey] = { text: clean, refOnly };
  displayVerseText(clean, refOnly);
  setLookupStatus('', '');
}

function setLookupStatus(msg, type) {
  const el = document.getElementById('lookup-status');
  if (!el) return;
  el.textContent = msg;
  el.className   = 'lookup-status' + (type ? ' lookup-' + type : '');
}

function displayVerseText(text, refOnly = false) {
  const refLang = getReferenceLanguage();
  const transAbbr = document.getElementById('translation')?.value || 'NONE';
  const transMeta = TRANSLATIONS.find(t => t.abbr === transAbbr);
  const translationLang = transAbbr !== 'NONE' ? (transMeta?.lang || 'en') : 'en';
  const languageMismatch = isIndicLanguagePairMismatch(refLang, translationLang);
  const expectedLang = transAbbr !== 'NONE' ? translationLang : refLang;
  const scriptMismatch = isIndicLanguage(expectedLang) && !hasExpectedScript(text, expectedLang);
  const effectiveRefOnly = refOnly || scriptMismatch || languageMismatch;

  if (languageMismatch) {
    setLookupStatus('Translation language does not match selected Indic reference language. Line 2 usage is disabled.', 'error');
    setBibleGuardrailMessage('Use the same Indic language for reference and translation to enable verse text on line 2.');
  } else if (scriptMismatch) {
    setLookupStatus('Verse text script does not match selected Indic language. Line 2 usage is disabled.', 'error');
    setBibleGuardrailMessage('Verse text script mismatch detected. Select a matching Indic translation and look up again.');
  }

  referenceOnlyLookup = effectiveRefOnly;
  verseTextCurrent    = text;
  const box     = document.getElementById('verse-text-box');
  const content = document.getElementById('verse-text-content');
  const note    = document.getElementById('verse-ref-note');
  const chk     = document.getElementById('include-verse-text');
  if (!box || !content) return;
  box.style.display   = '';
  content.textContent = text;
  // Reference-only: disable "use as line 2" — text is for verification, not output.
  // When real verse text exists, auto-enable line2 usage for immediate output.
  if (chk) {
    const translAbbr = document.getElementById('translation')?.value || '';
    if (effectiveRefOnly || translAbbr === 'NONE') {
      chk.checked = false;
      chk.disabled = true;
    } else {
      chk.disabled = false;
      chk.checked = false;
    }
  }
  if (note) note.style.display = effectiveRefOnly ? '' : 'none';
  syncBibleLineOptions();
  updatePreview();
}

function clearVerseText() {
  referenceOnlyLookup = false;
  verseTextCurrent    = null;
  const box  = document.getElementById('verse-text-box');
  const chk  = document.getElementById('include-verse-text');
  const note = document.getElementById('verse-ref-note');
  if (box)  box.style.display  = 'none';
  if (chk)  { chk.checked = false; chk.disabled = false; }
  if (note) note.style.display = 'none';
  setLookupStatus('', '');
  syncBibleLineOptions();
}

// ── Build Ticker Data Object ──────────────────────────────────────────────────
function buildTickerData() {
  const message  = document.getElementById('ticker-message')?.value.trim() || DEFAULT_TICKER_MESSAGE;
  const label    = document.getElementById('ticker-label')?.value.trim()   || 'INFO';
  const speed    = parseInt(document.getElementById('ticker-speed')?.value) || 140;
  const style    = document.getElementById('ticker-style')?.value           || DEFAULT_TICKER_STYLE;
  const position = document.getElementById('ticker-position')?.value        || 'bottom';
  const barHeight = parseInt(document.getElementById('ticker-bar-height')?.value || '68', 10);
  const textSize = parseInt(document.getElementById('ticker-font-size')?.value || '28', 10);
  const badgeSize = parseInt(document.getElementById('ticker-badge-size')?.value || '22', 10);
  const forceTextColor = !!document.getElementById('ticker-force-text-color')?.checked;
  const textColorOverride = document.getElementById('ticker-text-color-override')?.value || '#ffffff';

  // Resolve colors from style preset or custom pickers
  const styleColors = {
    alert:   { bg: '#cc0000', text: '#ffffff' },
    info:    { bg: '#1565c0', text: '#ffffff' },
    warning: { bg: '#e65100', text: '#ffffff' },
    dark:    { bg: '#111111', text: '#eeeeee' },
  };
  const colors = styleColors[style] || {
    bg:   document.getElementById('ticker-bg-color')?.value   || '#cc0000',
    text: document.getElementById('ticker-text-color')?.value || '#ffffff',
  };

  const textColor = forceTextColor ? textColorOverride : colors.text;
  return {
    message,
    label,
    speed,
    position,
    bgColor: colors.bg,
    textColor,
    barHeight: Math.max(24, Math.min(140, barHeight || 68)),
    textSize: Math.max(12, Math.min(72, textSize || 28)),
    badgeSize: Math.max(10, Math.min(64, badgeSize || 22)),
  };
}

// ── Build Overlay Data Object ─────────────────────────────────────────────────
function buildOverlayData() {
  if (currentMode === 'lyrics') {
    const text = openLpStatus.text || `Lyrics from ${lyricsSourceName()}\nappear here`;
    const lines = Math.min(6, text.split('\n').length);
    return { type: 'custom', source: 'preview', line1: text, line2: '', customLines: lines, customInputLineCount: lines };
  }
  if (currentMode === 'ticker') {
    // Ticker mode — return a placeholder for preview only
    return { type: 'ticker', line1: 'Ticker active', line2: '' };
  }
  if (currentMode === 'bible') {
    const book       = document.getElementById('book').value;
    const chapter    = document.getElementById('chapter').value || '';
    const verseRaw   = document.getElementById('verse-ref').value.trim();
    const translAbbr = document.getElementById('translation').value;
    const refLang    = getReferenceLanguage();
    const translation = TRANSLATIONS.find(t => t.abbr === translAbbr);

    // Compute maxVerse so the ref is sanitised before going to output
    const bookObj  = BIBLE_BOOKS.find(b => b.name === book);
    const chapIdx  = parseInt(chapter, 10) - 1;
    const maxVerse = bookObj && bookObj.verses ? bookObj.verses[chapIdx] : 999;
    const hideEnglishBookName = !!document.getElementById('hide-english-book-name')?.checked;
    const reorderVerses = shouldReorderVerses();
    const verseFormatStyle = getVerseFormatStyle();
    let ref = formatReferenceBookName(book, refLang, hideEnglishBookName);
    if (chapter) {
      ref += ' ' + chapter;
      if (verseRaw) {
        const sanitised = formatVerseRef(verseRaw, maxVerse, { reorder: reorderVerses, style: verseFormatStyle });
        if (sanitised) {
          ref += verseFormatStyle === 'spaced'
            ? ` : ${sanitised}`
            : `:${sanitised}`;
        }
      }
    }

    const includeText = document.getElementById('include-verse-text')?.checked;
    const hideTranslationLine2 = !!document.getElementById('hide-translation-line2')?.checked;
    const appendTranslationAbbrLine1 = !!document.getElementById('append-translation-abbr-line1')?.checked;
    const showingText = !!(includeText && verseTextCurrent && !referenceOnlyLookup);

    // Optionally append (ABBR) to the reference line.
    const showTranslationAbbrOnLine1 = translAbbr !== 'NONE'
      && (showingText || (appendTranslationAbbrLine1 && hideTranslationLine2));
    const line1 = showTranslationAbbrOnLine1
      ? `${ref} (${translAbbr})`
      : ref;

    // line2: verse text → translation full name → empty (when NONE selected)
    let line2;
    if (showingText) {
      line2 = verseTextCurrent;
    } else if (hideTranslationLine2) {
      line2 = '';
    } else if (translAbbr === 'NONE') {
      line2 = '';
    } else {
      line2 = translation ? translation.name : translAbbr;
    }

    return { type: 'bible', line1, line2 };
  } else if (currentMode === 'speaker') {
    const name  = document.getElementById('speaker-name').value.trim();
    const title = document.getElementById('speaker-title').value.trim();
    return { type: 'speaker', line1: name || '', line2: title || '' };
  }

  const text = document.getElementById('custom-text')?.value.trim() || '';
  const lines = Math.max(1, Math.min(6, parseInt(document.getElementById('custom-lines')?.value || '2', 10)));
  const customInputLines = text ? text.replace(/\r\n?/g, '\n').split('\n') : [''];
  const displayedLines = customInputLines.slice(0, lines);
  return {
    type: 'custom',
    line1: displayedLines.join('\n'),
    line2: '',
    customLines: lines,
    customInputLineCount: displayedLines.length,
  };
}

// ── Preview helpers ───────────────────────────────────────────────────────────
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function substitutePreviewVars(str, s, data) {
  const line1Font = resolvedFontFamily(s.line1Font || s.font);
  const line2Font = resolvedFontFamily(s.line2Font || s.line1Font || s.font);
  return str
    .replace(/\{\{line1\}\}/g,       data?.line1 ? escapeHtml(data.line1) : '')
    .replace(/\{\{line2\}\}/g,       data?.line2 ? escapeHtml(data.line2) : '')
    .replace(/\{\{accentColor\}\}/g, s.accentColor || '#C8A951')
    .replace(/\{\{font\}\}/g,        line1Font)
    .replace(/\{\{line1Font\}\}/g,   line1Font)
    .replace(/\{\{line2Font\}\}/g,   line2Font)
    .replace(/\{\{logoUrl\}\}/g,     s.logoDataUrl  || '');
}

// The size the output page lays graphics out at: outputs wider than 1920 are laid out at 1920
// and scaled up (fitStage in js/output.js), so PVW/PGM look the same at 1080p, 4K and 8K.
function getOutputSize(settings) {
  const [w, h] = String(settings?.outputRes || '1920x1080').split('x').map(v => parseInt(v, 10));
  const width = Number.isFinite(w) && w > 0 ? w : 1920;
  const height = Number.isFinite(h) && h > 0 ? h : 1080;
  const scale = Math.max(1, width / 1920);
  return { width: width / scale, height: height / scale };
}

function getMonitorScale(viewportEl, settings) {
  const vpWidth = viewportEl?.offsetWidth || 320;
  const { width } = getOutputSize(settings);
  return Math.max(0.1, Math.min(1, vpWidth / width));
}

function applyMonitorTextFit(ltEl, viewportEl, settings) {
  if (!ltEl || !viewportEl) return;
  const style = settings?.style || 'gradient';
  const scale = getMonitorScale(viewportEl, settings);

  // The output's sizes at 1920px wide (css/output.css), scaled into the monitor, so PVW/PGM
  // wrap and fit text the way the output does. Long passages are fitted by Auto lines.
  let baseLine1 = 52;
  let baseLine2 = 34;
  let baseLine2Lh = 1.2;
  if (style === 'scripture') {
    baseLine1 = 32;
    baseLine2 = 28;
    baseLine2Lh = 1.3;
  } else if (style === 'scripture-panel') {
    baseLine1 = 30;
    baseLine2 = 26;
    baseLine2Lh = 1.34;
  }

  const line2Px = Math.max(4, Math.round(baseLine2 * scale * 10) / 10);
  const line1Px = Math.max(5, Math.round(baseLine1 * scale * 10) / 10);
  ltEl.style.setProperty('--monitor-line1-size', `${line1Px}px`);
  ltEl.style.setProperty('--monitor-line2-size', `${line2Px}px`);
  ltEl.style.setProperty('--monitor-line2-lh', String(baseLine2Lh));
  ltEl.style.setProperty('--monitor-scale', String(scale)); // spacing below scales like the text
}

function applyMonitorTickerStyle(barEl, badgeEl, textEl, viewportEl, td, settings = getSettings()) {
  if (!barEl || !badgeEl || !textEl || !td) return;
  const scale = getMonitorScale(viewportEl, settings);
  const barH = Math.max(8, Math.round((td.barHeight || 68) * scale));
  const textSize = Math.max(6, Math.round((td.textSize || 28) * scale * 10) / 10);
  const badgeSize = Math.max(5, Math.round((td.badgeSize || 22) * scale * 10) / 10);
  barEl.style.height = `${barH}px`;
  textEl.style.fontSize = `${textSize}px`;
  badgeEl.style.fontSize = `${badgeSize}px`;
}

function clampNumber(value, min, max, fallback = 0) {
  const n = parseFloat(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function applyMonitorWrapPosition(wrapEl, settings) {
  if (!wrapEl || !settings) return;
  const viewport = wrapEl.closest('.monitor-viewport, .preview-viewport');
  const viewportW = viewport?.offsetWidth || 320;
  const viewportH = viewport?.offsetHeight || Math.round(viewportW * 9 / 16);
  const x = clampNumber(settings.ltOffsetX, -40, 40, 0);
  const y = clampNumber(settings.ltOffsetY, -30, 30, 0);
  wrapEl.style.setProperty('--lt-offset-x-preview', `${Math.round((x / 100) * viewportW)}px`);
  wrapEl.style.setProperty('--lt-offset-y-preview', `${Math.round((y / 100) * viewportH)}px`);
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

// Web fonts load on first use and swap in, so PVW/PGM fits made with the fallback font are redone.
document.fonts?.addEventListener?.('loadingdone', () => {
  updatePreview();
  updateProgramMonitor();
});

function applyLowerThirdVisualSettings(ltEl, ltTextEl, line2El, settings, data) {
  if (!ltEl || !ltTextEl || !settings) return;
  applyStyleAwareLowerThirdBackground(ltTextEl, settings);
  const textAlign = settings.textAlign || 'left';
  ltTextEl.classList.remove('align-left', 'align-center', 'align-right');
  ltTextEl.classList.add('align-' + textAlign);
  ltTextEl.style.textAlign = textAlign;
  ltTextEl.querySelectorAll('.lt-line1, .lt-line2').forEach(el => {
    el.style.textAlign = textAlign;
  });

  const widthPct = Math.max(40, Math.min(100, parseInt(settings.ltWidth || 100, 10)));
  ltEl.style.width = `${widthPct}%`;
  ltEl.style.maxWidth = '100%';
  const supportsDirection = DIRECTIONAL_LOWER_THIRD_STYLES.has(settings.style || 'gradient');
  ltEl.classList.toggle('dir-rtl', supportsDirection && settings.lowerThirdDirection === 'rtl');
  ltEl.classList.toggle('dir-ltr', supportsDirection && settings.lowerThirdDirection !== 'rtl');

  const textPad = Math.max(0, Math.min(240, parseInt(settings.ltTextLeftPadding ?? 28, 10)));
  const viewportEl = ltEl.closest('.monitor-viewport, .preview-viewport');
  const scale = getMonitorScale(viewportEl, settings);
  ltEl.style.setProperty('--lt-text-pad-left-preview', `${Math.round(textPad * scale)}px`);
  const configuredMinHeight = parseInt(settings.ltMinHeight || 0, 10);
  ltEl.style.height = '';
  ltEl.style.minHeight = configuredMinHeight
    ? Math.round(configuredMinHeight * scale) + 'px'
    : '';

  applyLine2Layout(line2El, settings, data);
}

function applyCustomTextLayout(line1El, data) {
  if (!line1El) return;
  const isCustom = data?.type === 'custom';
  line1El.style.whiteSpace = isCustom ? 'pre-wrap' : '';
  line1El.style.overflow = isCustom ? 'visible' : '';
  line1El.style.textOverflow = isCustom ? 'clip' : '';
  line1El.style.display = isCustom ? 'block' : '';
  line1El.style.webkitBoxOrient = '';
  line1El.style.webkitLineClamp = '';
  line1El.style.lineClamp = '';
  line1El.style.overflowWrap = isCustom ? 'anywhere' : '';
  line1El.style.wordBreak = isCustom ? 'break-word' : '';
}

function fitCustomTextToBox(line1El, textContainerEl, data, settings) {
  if (!line1El || !textContainerEl || data?.type !== 'custom') return;
  const lineCount = Math.max(1, Math.min(6, parseInt(data?.customInputLineCount || data?.customLines || 1, 10)));
  const currentSize = parseFloat(getComputedStyle(line1El).fontSize) || 20;
  // Lyrics keep one size from slide to slide (as on the output); shrink only if a fixed bar height overflows.
  if (data.source) {
    line1El.style.lineHeight = '1.15';
    if (textContainerEl.scrollHeight <= textContainerEl.clientHeight + 1) return;
    let low = 8, high = currentSize;
    for (let i = 0; i < 12; i += 1) {
      const mid = (low + high) / 2;
      line1El.style.fontSize = `${mid}px`;
      if (textContainerEl.scrollHeight <= textContainerEl.clientHeight + 1) low = mid; else high = mid;
    }
    line1El.style.fontSize = `${low}px`;
    return;
  }
  const availableWidth = Math.max(1, textContainerEl.clientWidth);
  const availableHeight = Math.max(1, textContainerEl.clientHeight);
  const maxSizeByHeight = availableHeight / Math.max(1, lineCount * 1.15);
  let low = 8;
  let high = Math.max(low, Math.min(availableHeight, currentSize * 2.4, maxSizeByHeight * 1.45));
  let best = low;

  for (let i = 0; i < 18; i += 1) {
    const mid = (low + high) / 2;
    line1El.style.fontSize = `${mid}px`;
    line1El.style.lineHeight = '1.15';
    if (line1El.scrollWidth <= availableWidth + 1 && line1El.scrollHeight <= availableHeight + 1) {
      best = mid;
      low = mid;
    } else {
      high = mid;
    }
  }

  line1El.style.fontSize = `${best}px`;
}

// The monitors' copy of fitLtLogoSpace in output.js: the logo's height in monitor pixels
// (kept inside a fixed BG Height), then the text room and bar height from its real size.
function monitorLogoHeight(settings, scale) {
  const size = Math.max(40, parseInt(settings.logoSize || 110, 10) || 110);
  const fixed = parseInt(settings.ltMinHeight || 0, 10);
  return Math.round((fixed ? Math.max(20, Math.min(size, fixed - 12)) : size) * scale);
}

function fitMonitorLogoSpace(lt, img, logoH, scale, settings) {
  const fixed = parseInt(settings.ltMinHeight || 0, 10);
  const fit = () => {
    lt.style.setProperty('--lt-logo-space-preview', `${Math.max(logoH + 14, img.offsetWidth + 10)}px`);
    lt.style.setProperty('--lt-logo-min-h-preview', !fixed && img.offsetHeight ? `${img.offsetHeight + Math.round(24 * scale)}px` : '0px');
  };
  img.onload = fit;
  fit();
}

function applyMonitorOutputLogo(imgEl, viewportEl, settings) {
  if (!imgEl || !settings) return;
  const enabled = !!(settings.outputLogoEnabled && settings.logoDataUrl);
  imgEl.classList.toggle('hidden', !enabled);
  imgEl.classList.remove('pos-top-left', 'pos-top-right', 'pos-bottom-left', 'pos-bottom-right', 'pos-center');
  if (!enabled) {
    imgEl.removeAttribute('src');
    return;
  }
  imgEl.src = settings.logoDataUrl;
  imgEl.classList.add('pos-' + (settings.outputLogoPosition || 'top-right'));
  const scale = getMonitorScale(viewportEl, settings);
  imgEl.style.setProperty('--monitor-output-logo-size', `${Math.max(8, Math.round((settings.outputLogoSize || 140) * scale))}px`);
}

function updateSettingsCompactState() {
  const panel = document.getElementById('settings-panel');
  if (!panel) return;
  const sections = panel.querySelectorAll('.settings-subsection');
  if (!sections.length) {
    panel.classList.remove('compact-collapsed');
    return;
  }
  const anyOpen = Array.from(sections).some((sec) => sec.open);
  panel.classList.toggle('compact-collapsed', !anyOpen);
}

function initSettingsSubsectionState() {
  const panel = document.getElementById('settings-panel');
  if (!panel) return;
  panel.querySelectorAll('.settings-subsection').forEach((sec) => {
    sec.addEventListener('toggle', updateSettingsCompactState);
  });
  updateSettingsCompactState();
}

function switchTextEffectsLine(lineKey) {
  const l1Btn  = document.getElementById('textfx-tab-line1');
  const l2Btn  = document.getElementById('textfx-tab-line2');
  const l1Card = document.getElementById('textfx-card-line1');
  const l2Card = document.getElementById('textfx-card-line2');
  const showLine1 = lineKey !== 'line2';

  if (l1Btn)  l1Btn.classList.toggle('active', showLine1);
  if (l2Btn)  l2Btn.classList.toggle('active', !showLine1);
  if (l1Btn) {
    l1Btn.setAttribute('aria-selected', showLine1 ? 'true' : 'false');
    l1Btn.tabIndex = showLine1 ? 0 : -1;
  }
  if (l2Btn) {
    l2Btn.setAttribute('aria-selected', showLine1 ? 'false' : 'true');
    l2Btn.tabIndex = showLine1 ? -1 : 0;
  }
  if (l1Card) {
    l1Card.style.display = showLine1 ? '' : 'none';
    l1Card.hidden = !showLine1;
  }
  if (l2Card) {
    l2Card.style.display = showLine1 ? 'none' : '';
    l2Card.hidden = showLine1;
  }
}

function updateTextFxSectionState(lineKey, sectionKey) {
  const enabledInput = document.getElementById(`${lineKey}-${sectionKey}-enabled`);
  const sectionEl = document.getElementById(`${lineKey}-${sectionKey}-section`);
  if (!enabledInput || !sectionEl) return;
  const isEnabled = !!enabledInput.checked;
  sectionEl.classList.toggle('disabled', !isEnabled);
}

function onTextFxSectionToggle(lineKey, sectionKey) {
  updateTextFxSectionState(lineKey, sectionKey);
  onSettingsChange();
}

function toggleTextFxSection(lineKey, sectionKey) {
  const sectionBodyEl = document.getElementById(`${lineKey}-${sectionKey}-section`);
  if (!sectionBodyEl) return;
  const sectionCardEl = sectionBodyEl.closest('.textfx-section');
  if (!sectionCardEl) return;
  sectionCardEl.classList.toggle('collapsed');
  const button = document.getElementById(`${lineKey}-${sectionKey}-collapse`);
  button?.setAttribute('aria-expanded', sectionCardEl.classList.contains('collapsed') ? 'false' : 'true');
}

function applyMonitorCustomStageScale(stageEl, viewportEl, settings = getSettings()) {
  if (!stageEl || !viewportEl) return;
  const wrapEl = stageEl.parentElement;
  const vw = viewportEl.clientWidth || 320;
  const { width: outputW } = getOutputSize(settings);
  let padX = 0;
  if (wrapEl) {
    const cs = getComputedStyle(wrapEl);
    const pl = parseFloat(cs.paddingLeft) || 0;
    const pr = parseFloat(cs.paddingRight) || 0;
    padX = pl + pr;
  }
  const availableW = Math.max(1, vw - padX);
  const scale = Math.max(0.1, Math.min(1, availableW / outputW));
  stageEl.style.width = `${outputW}px`;
  stageEl.style.transform = `scale(${scale})`;
  if (wrapEl) {
    const layoutHeight = Math.max(1, stageEl.offsetHeight || stageEl.scrollHeight || 1);
    wrapEl.style.height = `${Math.round(layoutHeight * scale)}px`;
  }
}

function scheduleMonitorRenderSync() {
  if (renderSyncRaf) return;
  renderSyncRaf = requestAnimationFrame(() => {
    renderSyncRaf = 0;
    updatePreview();
    updateProgramMonitor();
  });
}

function initMonitorRenderSync() {
  const previewViewport = document.querySelector('.preview-viewport');
  const programViewport = document.querySelector('#monitor-program-block .monitor-viewport');
  const main = document.querySelector('.app-main');
  const panel = document.getElementById('settings-panel');

  window.addEventListener('resize', scheduleMonitorRenderSync);
  window.addEventListener('orientationchange', scheduleMonitorRenderSync);

  if (typeof ResizeObserver === 'function') {
    monitorResizeObserver = new ResizeObserver(() => scheduleMonitorRenderSync());
    if (previewViewport) monitorResizeObserver.observe(previewViewport);
    if (programViewport) monitorResizeObserver.observe(programViewport);
    if (main) monitorResizeObserver.observe(main);
    if (panel) monitorResizeObserver.observe(panel);
  }
}

// ── Preview ───────────────────────────────────────────────────────────────────
function updatePreview() {
  updateCutToAirButtonState();
  if (currentMode === 'bible') syncBibleLineOptions();
  const data     = buildOverlayData();
  const settings = getSettings();
  const useCustom = !!(settings.customTemplate?.enabled && settings.customTemplate?.html);

  const previewWrap   = document.getElementById('preview-wrap');
  const customWrap    = document.getElementById('preview-custom-wrap');
  const customStage   = document.getElementById('preview-custom-stage');
  const customEl      = document.getElementById('preview-custom');
  const tickerPreview = document.getElementById('preview-ticker-wrap');
  const previewViewport = document.querySelector('.preview-viewport');
  applyMonitorOutputLogo(document.getElementById('preview-output-logo'), previewViewport, settings);

  // ── Media mode preview ──────────────────────────────────────────────────────
  const mediaPreview = document.getElementById('preview-media');
  if (currentMode === 'media') {
    if (previewWrap)   previewWrap.style.display   = 'none';
    if (customWrap)    customWrap.style.display    = 'none';
    if (tickerPreview) tickerPreview.style.display = 'none';
    renderMonitorMedia(mediaPreview, buildMediaData());
    return;
  }
  // Lyrics mode: show the media on air behind the lyrics, with the window being edited.
  renderMonitorMedia(mediaPreview, currentMode === 'lyrics' && programMediaLive && programMediaData
    ? { ...programMediaData, window: getMediaWindow() } : null);

  // ── Ticker mode preview ─────────────────────────────────────────────────────
  if (currentMode === 'ticker') {
    if (previewWrap)   previewWrap.style.display   = 'none';
    if (customWrap)    customWrap.style.display     = 'none';
    if (tickerPreview) tickerPreview.style.display  = '';
    const td = buildTickerData();
    const bar  = document.getElementById('preview-ticker-bar');
    const badge = document.getElementById('preview-ticker-badge');
    const text  = document.getElementById('preview-ticker-text');
    if (bar)   { bar.style.background = td.bgColor; bar.style.color = td.textColor; }
    if (badge) badge.textContent = td.label;
    if (text)  text.textContent  = td.message || '(ticker message preview)';
    applyMonitorTickerStyle(bar, badge, text, previewViewport, td, settings);
    if (tickerPreview) {
      tickerPreview.classList.toggle('pos-top', td.position === 'top');
    }
    return;
  }

  // Hide ticker preview in non-ticker modes
  if (tickerPreview) tickerPreview.style.display = 'none';

  if (useCustom) {
    // ── Custom template preview ───────────────────────────────────────────
    if (previewWrap) previewWrap.style.display = 'none';
    if (customWrap)  customWrap.style.display  = '';
    if (customWrap) {
      customWrap.classList.remove('pos-lower', 'pos-upper', 'pos-center');
      customWrap.classList.add('pos-' + (settings.position || 'lower'));
      applyMonitorWrapPosition(customWrap, settings);
      placeInImageArea(customWrap, previewLyricsArea());
    }
    if (customEl) {
      customEl.innerHTML = substitutePreviewVars(settings.customTemplate.html, settings, data);
    }
    // Inject scoped CSS (risk of collisions is low; custom class names differ from ours)
    let styleEl = document.getElementById('preview-custom-style');
    if (!styleEl) {
      styleEl    = document.createElement('style');
      styleEl.id = 'preview-custom-style';
      document.head.appendChild(styleEl);
    }
    styleEl.textContent = substitutePreviewVars(settings.customTemplate.css || '', settings, data);
    applyMonitorCustomStageScale(customStage, previewViewport, settings);
    return;
  }

  // ── Standard lower-third preview ─────────────────────────────────────────
  if (previewWrap) previewWrap.style.display = '';
  if (customWrap)  customWrap.style.display  = 'none';
  if (previewWrap) {
    previewWrap.classList.remove('pos-lower', 'pos-upper', 'pos-center');
    previewWrap.classList.add('pos-' + (settings.position || 'lower'));
    applyMonitorWrapPosition(previewWrap, settings);
    placeInImageArea(previewWrap, previewLyricsArea());
  }
  // Clear injected custom CSS when template is disabled
  const staleStyle = document.getElementById('preview-custom-style');
  if (staleStyle) staleStyle.textContent = '';

  document.getElementById('preview-line1').textContent   = data.line1;
  document.getElementById('preview-line2').textContent   = data.line2;
  document.getElementById('preview-line2').style.display = data.line2 ? '' : 'none';

  const lt = document.getElementById('preview-lower-third');
  lt.className = 'lower-third';
  lt.classList.add('style-' + settings.style);
  lt.classList.toggle('type-custom', data.type === 'custom');
  // Lyrics keep one size from slide to slide (no shrinking for longer slides), as on the output.
  applyMonitorTextFit(lt, previewViewport, settings);

  const accent = lt.querySelector('.lt-accent');
  if (accent) accent.style.background = settings.accentColor;

  const logoImg = document.getElementById('preview-logo');
  const showLowerThirdLogo = !!settings.logoDataUrl && settings.lowerThirdLogoEnabled !== false;
  lt.classList.toggle('has-logo', showLowerThirdLogo);
  lt.classList.toggle('logo-pos-right', settings.logoPosition === 'right');
  lt.classList.toggle('logo-pos-left', settings.logoPosition !== 'right');
  if (showLowerThirdLogo) {
    logoImg.src = settings.logoDataUrl;
    logoImg.classList.remove('hidden');
    logoImg.classList.toggle('logo-right', settings.logoPosition === 'right');
    logoImg.classList.toggle('logo-left',  settings.logoPosition !== 'right');
    // Scale logo max-height to the preview viewport
    const previewScale = getMonitorScale(previewViewport, settings);
    const logoH = monitorLogoHeight(settings, previewScale);
    logoImg.style.maxHeight = logoH + 'px';
    logoImg.style.height    = 'auto';
    fitMonitorLogoSpace(lt, logoImg, logoH, previewScale, settings);
  } else {
    logoImg.classList.add('hidden');
    logoImg.removeAttribute('src');
    lt.style.removeProperty('--lt-logo-space-preview');
    lt.style.removeProperty('--lt-logo-min-h-preview');
  }

  const ltText = lt.querySelector('.lt-text');
  if (ltText) {
    ltText.style.fontFamily = resolvedFontFamily(settings.line1Font || settings.font);
  }
  const previewLine1 = document.getElementById('preview-line1');
  const previewLine2 = document.getElementById('preview-line2');
  if (previewLine1) previewLine1.style.fontFamily = resolvedFontFamily(settings.line1Font || settings.font);
  if (previewLine2) previewLine2.style.fontFamily = resolvedFontFamily(settings.line2Font || settings.line1Font || settings.font);
  applyCustomTextLayout(previewLine1, data);
  applyLineTextEffects(
    previewLine1,
    previewLine2,
    settings
  );
  applyLowerThirdVisualSettings(lt, ltText, previewLine2, settings, data);
  fitCustomTextToBox(previewLine1, ltText, data, settings);
}

// ── Presets ───────────────────────────────────────────────────────────────────
// Browser storage is a local fallback/cache; the authoritative preset arrays
// live in the server's per-session settings snapshot.
const PRESET_KEY_OVERLAY = 'overlayPresets';
const PRESET_KEY_TICKER  = 'tickerPresets';
const PRESET_KEY_TEMPLATE = 'templatePresets';

function getSessionPresetKey(baseKey) {
  return `${baseKey}-${SESSION_ID}`;
}

function loadPresets() {
  try {
    const stored = localStorage.getItem(getSessionPresetKey(PRESET_KEY_OVERLAY));
    overlayPresets = JSON.parse(stored ?? localStorage.getItem(PRESET_KEY_OVERLAY) ?? '[]');
  } catch (_) { overlayPresets = []; }
  try {
    const stored = localStorage.getItem(getSessionPresetKey(PRESET_KEY_TICKER));
    tickerPresets = JSON.parse(stored ?? localStorage.getItem(PRESET_KEY_TICKER) ?? '[]');
  } catch (_) { tickerPresets  = []; }
  try {
    templatePresets = JSON.parse(localStorage.getItem(PRESET_KEY_TEMPLATE) || '[]');
  } catch (_) { templatePresets = []; }
  renderPresets();
  renderTemplatePresets();
}

function showPresetNameModal(suggested, mode) {
  return new Promise((resolve) => {
    const modal = document.getElementById('preset-modal');
    const input = document.getElementById('preset-modal-input');
    const saveButton = document.getElementById('preset-modal-save');
    const cancelButton = document.getElementById('preset-modal-cancel');
    const backdrop = document.getElementById('preset-modal-backdrop');
    const help = document.getElementById('preset-modal-help');
    const error = document.getElementById('preset-modal-error');
    if (!modal || !input || !saveButton || !cancelButton || !backdrop || !error) {
      resolve(null);
      return;
    }

    const returnFocus = document.activeElement;
    input.value = suggested || '';
    error.textContent = '';
    if (help) help.textContent = `Save the current ${mode} content for quick recall.`;
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');

    const close = (value) => {
      modal.classList.remove('open');
      modal.setAttribute('aria-hidden', 'true');
      saveButton.removeEventListener('click', onSave);
      cancelButton.removeEventListener('click', onCancel);
      backdrop.removeEventListener('click', onCancel);
      input.removeEventListener('keydown', onKeyDown);
      if (returnFocus instanceof HTMLElement) returnFocus.focus();
      resolve(value);
    };
    const onSave = () => {
      const value = input.value.trim();
      if (!value) {
        error.textContent = 'Enter a name for this preset.';
        input.focus();
        return;
      }
      close(value);
    };
    const onCancel = () => close(null);
    const onKeyDown = (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        onSave();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        onCancel();
      }
    };

    saveButton.addEventListener('click', onSave);
    cancelButton.addEventListener('click', onCancel);
    backdrop.addEventListener('click', onCancel);
    input.addEventListener('keydown', onKeyDown);
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
  });
}

async function saveCurrentPreset() {
  let defaultLabel = '';
  if (currentMode === 'bible') {
    const book  = document.getElementById('book').value;
    const ch    = document.getElementById('chapter').value;
    const verse = document.getElementById('verse-ref').value.trim();
    const trans = document.getElementById('translation').value;
    defaultLabel = verse ? `${book} ${ch}:${verse} (${trans})` : `${book} ${ch}`;
  } else if (currentMode === 'speaker') {
    const name  = document.getElementById('speaker-name').value.trim();
    const title = document.getElementById('speaker-title').value.trim();
    defaultLabel = title ? `${name} — ${title}` : name;
  } else if (currentMode === 'custom') {
    const text = document.getElementById('custom-text')?.value.trim() || '';
    defaultLabel = text.slice(0, 40) + (text.length > 40 ? '...' : '');
  } else {
    // ticker
    const msg = document.getElementById('ticker-message')?.value.trim() || '';
    defaultLabel = msg.slice(0, 40) + (msg.length > 40 ? '...' : '');
  }

  const modeLabel = currentMode === 'bible' ? 'reference' : currentMode;
  const label = await showPresetNameModal(defaultLabel, modeLabel);
  if (!label) return;

  const preset = {
    id:    Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    label,
    mode:  currentMode,
    data:  currentMode === 'bible'
      ? { book:        document.getElementById('book').value,
          chapter:     document.getElementById('chapter').value,
          verse:       document.getElementById('verse-ref').value,
          translation: document.getElementById('translation').value,
          refLanguage: document.getElementById('reference-language')?.value || 'en',
          hideLine2:   !!document.getElementById('hide-translation-line2')?.checked,
          appendAbbrLine1: !!document.getElementById('append-translation-abbr-line1')?.checked,
          hideEnglishBookName: !!document.getElementById('hide-english-book-name')?.checked,
          reorderVerses: !!document.getElementById('reorder-verses')?.checked,
          verseFormatStyle: document.getElementById('verse-format-style')?.value || 'compact' }
      : currentMode === 'speaker'
      ? { name:  document.getElementById('speaker-name').value,
          title: document.getElementById('speaker-title').value }
      : currentMode === 'custom'
      ? { text:  document.getElementById('custom-text')?.value || '',
          lines: document.getElementById('custom-lines')?.value || '2' }
      : { message:  document.getElementById('ticker-message')?.value || '',
          label:    document.getElementById('ticker-label')?.value   || 'INFO',
          speed:    document.getElementById('ticker-speed')?.value   || '140',
          style:    document.getElementById('ticker-style')?.value   || DEFAULT_TICKER_STYLE,
          position: document.getElementById('ticker-position')?.value || 'bottom',
          barHeight: document.getElementById('ticker-bar-height')?.value || '68',
          textSize: document.getElementById('ticker-font-size')?.value || '28',
          badgeSize: document.getElementById('ticker-badge-size')?.value || '22',
          forceTextColor: !!document.getElementById('ticker-force-text-color')?.checked,
          textColorOverride: document.getElementById('ticker-text-color-override')?.value || '#ffffff' },
  };

  if (currentMode === 'ticker') {
    tickerPresets.push(preset);
  } else {
    overlayPresets.push(preset);
  }
  savePresetsToStorage();
  renderPresets();
  setPresetSaveStatus('Saving to server…', 'saving');
  try {
    await savePresetsOnServer();
    setPresetSaveStatus('Saved on server.', 'saved');
  } catch (err) {
    console.error('Could not save preset on the server:', err);
    setPresetSaveStatus(`Server save failed: ${err.message}`, 'error');
  }
}

function loadPreset(id) {
  // Search in the active preset store
  const store = currentMode === 'ticker' ? tickerPresets : overlayPresets;
  const p = store.find(x => x.id === id);
  if (!p) return;

  if (p.mode !== 'ticker') {
    setMode(p.mode);
    clearVerseText();
    if (p.mode === 'bible') {
      document.getElementById('book').value = p.data.book;
      populateChapters(p.data.book, parseInt(p.data.chapter));
      document.getElementById('chapter').value     = p.data.chapter;
      document.getElementById('verse-ref').value   = p.data.verse;
      document.getElementById('translation').value = p.data.translation;
      const refLangEl = document.getElementById('reference-language');
      if (refLangEl) refLangEl.value = p.data.refLanguage || 'en';
      const hideLine2El = document.getElementById('hide-translation-line2');
      if (hideLine2El) hideLine2El.checked = !!p.data.hideLine2;
      const appendAbbrEl = document.getElementById('append-translation-abbr-line1');
      if (appendAbbrEl) appendAbbrEl.checked = !!p.data.appendAbbrLine1;
      const hideEnglishEl = document.getElementById('hide-english-book-name');
      if (hideEnglishEl) hideEnglishEl.checked = !!p.data.hideEnglishBookName;
      const reorderEl = document.getElementById('reorder-verses');
      if (reorderEl) reorderEl.checked = !!p.data.reorderVerses;
      const formatEl = document.getElementById('verse-format-style');
      if (formatEl) formatEl.value = p.data.verseFormatStyle || 'compact';
      syncBookNameDisplayOption();
      updateBookOptionLabels();
      if (refLangEl && refLangEl.value !== 'en') maybeApplyLanguageFont(refLangEl.value, false);
      enforceIndicReferenceSelectionGuardrail();
      validateVerseInput();
      syncBibleLineOptions();
    } else {
      if (p.mode === 'speaker') {
        document.getElementById('speaker-name').value  = p.data.name;
        document.getElementById('speaker-title').value = p.data.title;
      } else if (p.mode === 'custom') {
        if (document.getElementById('custom-text')) document.getElementById('custom-text').value = p.data.text || '';
        if (document.getElementById('custom-lines')) document.getElementById('custom-lines').value = p.data.lines || '2';
      }
    }
  } else {
    if (document.getElementById('ticker-message'))
      document.getElementById('ticker-message').value  = p.data.message  || '';
    if (document.getElementById('ticker-label'))
      document.getElementById('ticker-label').value    = p.data.label    || 'INFO';
    if (document.getElementById('ticker-speed'))
      document.getElementById('ticker-speed').value    = p.data.speed    || '140';
    if (document.getElementById('ticker-style')) {
      document.getElementById('ticker-style').value    = p.data.style    || DEFAULT_TICKER_STYLE;
      onTickerStyleChange();
    }
    if (document.getElementById('ticker-position'))
      document.getElementById('ticker-position').value = p.data.position || 'bottom';
    if (document.getElementById('ticker-bar-height'))
      document.getElementById('ticker-bar-height').value = p.data.barHeight || '68';
    if (document.getElementById('ticker-font-size'))
      document.getElementById('ticker-font-size').value = p.data.textSize || '28';
    if (document.getElementById('ticker-badge-size'))
      document.getElementById('ticker-badge-size').value = p.data.badgeSize || '22';
    if (document.getElementById('ticker-force-text-color'))
      document.getElementById('ticker-force-text-color').checked = !!p.data.forceTextColor;
    if (document.getElementById('ticker-text-color-override'))
      document.getElementById('ticker-text-color-override').value = p.data.textColorOverride || '#ffffff';
    onTickerSizeInput();
  }
  updatePreview();
}

async function deletePreset(id) {
  if (currentMode === 'ticker') {
    tickerPresets  = tickerPresets.filter(p => p.id !== id);
  } else {
    overlayPresets = overlayPresets.filter(p => p.id !== id);
  }
  savePresetsToStorage();
  renderPresets();
  setPresetSaveStatus('Saving to server…', 'saving');
  try {
    await savePresetsOnServer();
    setPresetSaveStatus('Saved on server.', 'saved');
  } catch (err) {
    console.error('Could not delete preset on the server:', err);
    setPresetSaveStatus(`Server save failed: ${err.message}`, 'error');
  }
}

function savePresetsToStorage() {
  try { localStorage.setItem(getSessionPresetKey(PRESET_KEY_OVERLAY), JSON.stringify(overlayPresets)); } catch (_) {}
  try { localStorage.setItem(getSessionPresetKey(PRESET_KEY_TICKER), JSON.stringify(tickerPresets)); } catch (_) {}
  try { localStorage.setItem(PRESET_KEY_TEMPLATE, JSON.stringify(templatePresets)); } catch (_) {}
}

function setPresetSaveStatus(message, state = '') {
  const status = document.getElementById('preset-save-status');
  if (!status) return;
  status.textContent = message;
  status.dataset.state = state;
}

async function savePresetsOnServer() {
  if (location.protocol === 'file:') {
    throw new Error('open this control through the Overlay server');
  }
  await waitForWebSocketConnection();
  const settings = getSettings();
  const sessionSettings = buildSessionSettingsSnapshot(settings);
  try {
    return await sendAcknowledgedSessionSave({
      action: 'session-settings-save',
      settings,
      sessionSettings,
    }, 2500);
  } catch (err) {
    // Servers released before save acknowledgements still persist this action.
    // Read the authoritative state back before deciding that the save failed.
    const verified = await verifyPresetsOnServer(sessionSettings.presets, 8000);
    if (verified) return { ok: true, message: 'Presets verified on server' };
    throw new Error(err.message === 'the server did not acknowledge the save'
      ? 'the server did not persist the presets'
      : err.message);
  }
}

async function verifyPresetsOnServer(expectedPresets, timeoutMs = 8000) {
  const expected = JSON.stringify(expectedPresets);
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch('/api/state?session=' + encodeURIComponent(SESSION_ID), {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      if (response.ok) {
        const state = await response.json();
        if (JSON.stringify(state.sessionSettings?.presets || null) === expected) return true;
      }
    } catch (_) {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

function waitForWebSocketConnection(timeoutMs = 8000) {
  if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const startedAt = Date.now();
    const timer = setInterval(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        clearInterval(timer);
        resolve();
      } else if (Date.now() - startedAt >= timeoutMs) {
        clearInterval(timer);
        reject(new Error('WebSocket is not connected'));
      }
    }, 100);
  });
}

function sendAcknowledgedSessionSave(message, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      reject(new Error('WebSocket is not connected'));
      return;
    }
    const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
    const timer = setTimeout(() => {
      pendingSessionSaves.delete(requestId);
      reject(new Error('the server did not acknowledge the save'));
    }, timeoutMs);
    pendingSessionSaves.set(requestId, {
      resolve: (ack) => {
        clearTimeout(timer);
        resolve(ack);
      },
      reject: (error) => {
        clearTimeout(timer);
        reject(error);
      },
    });
    try {
      ws.send(JSON.stringify({ ...message, requestId }));
    } catch (err) {
      clearTimeout(timer);
      pendingSessionSaves.delete(requestId);
      reject(err);
    }
  });
}

// ── Preset Export / Import ─────────────────────────────────────────────────────
function exportPresets() {
  const payload = JSON.stringify({ overlayPresets, tickerPresets, templatePresets }, null, 2);
  const blob    = new Blob([payload], { type: 'application/json' });
  const url     = URL.createObjectURL(blob);
  const a       = document.createElement('a');
  a.href        = url;
  a.download    = 'overlay-presets.json';
  a.click();
  URL.revokeObjectURL(url);
}

function importPresets() {
  const input = document.createElement('input');
  input.type  = 'file';
  input.accept = '.json,application/json';
  input.onchange = e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async ev => {
      try {
        const data = JSON.parse(ev.target.result);
        // Merge: add imported presets that don't already exist by id
        const mergeIn = (target, incoming) => {
          const existingIds = new Set(target.map(p => p.id));
          incoming.forEach(p => { if (!existingIds.has(p.id)) target.push(p); });
        };
        if (Array.isArray(data.overlayPresets)) mergeIn(overlayPresets, data.overlayPresets);
        if (Array.isArray(data.tickerPresets))  mergeIn(tickerPresets,  data.tickerPresets);
        if (Array.isArray(data.templatePresets)) mergeIn(templatePresets, data.templatePresets);
        savePresetsToStorage();
        renderPresets();
        renderTemplatePresets();
        setPresetSaveStatus('Saving to server…', 'saving');
        await savePresetsOnServer();
        setPresetSaveStatus('Imported presets saved on server.', 'saved');
        const countO = Array.isArray(data.overlayPresets) ? data.overlayPresets.length : 0;
        const countT = Array.isArray(data.tickerPresets)  ? data.tickerPresets.length  : 0;
        const countTpl = Array.isArray(data.templatePresets) ? data.templatePresets.length : 0;
        alert(`Imported ${countO} overlay preset(s), ${countT} ticker preset(s), and ${countTpl} template preset(s).`);
      } catch (_) {
        alert('Import failed — file does not appear to be a valid presets export.');
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

// ── Session configuration transfer ───────────────────────────────────────────
function cloneJson(value) {
  return JSON.parse(JSON.stringify(value));
}

function buildSessionControlState() {
  return {
    mode: currentMode,
    bible: {
      book: document.getElementById('book')?.value || 'John',
      chapter: document.getElementById('chapter')?.value || '3',
      verseRef: document.getElementById('verse-ref')?.value || '16-18',
      translation: document.getElementById('translation')?.value || 'NONE',
      referenceLanguage: document.getElementById('reference-language')?.value || 'en',
      hideTranslationLine2: !!document.getElementById('hide-translation-line2')?.checked,
      includeVerseText: !!document.getElementById('include-verse-text')?.checked,
      appendTranslationAbbrLine1: !!document.getElementById('append-translation-abbr-line1')?.checked,
      hideEnglishBookName: !!document.getElementById('hide-english-book-name')?.checked,
      reorderVerses: !!document.getElementById('reorder-verses')?.checked,
      verseFormatStyle: document.getElementById('verse-format-style')?.value || 'compact',
    },
    speaker: {
      name: document.getElementById('speaker-name')?.value || '',
      title: document.getElementById('speaker-title')?.value || '',
    },
    custom: {
      text: document.getElementById('custom-text')?.value || '',
      lines: document.getElementById('custom-lines')?.value || '2',
    },
    ticker: {
      message: document.getElementById('ticker-message')?.value || DEFAULT_TICKER_MESSAGE,
      label: document.getElementById('ticker-label')?.value || 'INFO',
      speed: document.getElementById('ticker-speed')?.value || '140',
      style: document.getElementById('ticker-style')?.value || DEFAULT_TICKER_STYLE,
      position: document.getElementById('ticker-position')?.value || 'bottom',
      bgColor: document.getElementById('ticker-bg-color')?.value || '#cc0000',
      textColor: document.getElementById('ticker-text-color')?.value || '#ffffff',
      barHeight: document.getElementById('ticker-bar-height')?.value || '68',
      textSize: document.getElementById('ticker-font-size')?.value || '28',
      badgeSize: document.getElementById('ticker-badge-size')?.value || '22',
      forceTextColor: !!document.getElementById('ticker-force-text-color')?.checked,
      textColorOverride: document.getElementById('ticker-text-color-override')?.value || '#ffffff',
    },
  };
}

function applyProfileSettingsToSession(profileSettings) {
  if (!profileSettings || typeof profileSettings !== 'object') return;
  try {
    const small = { ...profileSettings, logoDataUrl: null };
    localStorage.setItem('overlaySettings-' + SESSION_ID, JSON.stringify(small));

    if (profileSettings.logoDataUrl) localStorage.setItem('overlayLogo-' + SESSION_ID, profileSettings.logoDataUrl);
    else localStorage.removeItem('overlayLogo-' + SESSION_ID);

    if (profileSettings.customTemplate) {
      localStorage.setItem(GLOBAL_TEMPLATE_KEY, JSON.stringify(profileSettings.customTemplate));
    }
  } catch (_) {}
}

function hydrateMediaSettings(settings) {
  if (!settings || typeof settings !== 'object') return settings;
  const hydrated = { ...settings };
  if (!hydrated.logoDataUrl) {
    if (logoDataUrl) {
      hydrated.logoDataUrl = logoDataUrl;
    } else {
      try {
        const stored = localStorage.getItem('overlayLogo-' + SESSION_ID);
        if (stored) hydrated.logoDataUrl = stored;
      } catch (_) {}
    }
  }
  return hydrated;
}

function getStoredMediaData(key) {
  try { return localStorage.getItem(key) || null; } catch (_) { return null; }
}

function getCurrentLogoDataUrl() {
  return logoDataUrl || getStoredMediaData('overlayLogo-' + SESSION_ID);
}

function applyProfileControlState(controlState) {
  if (!controlState || typeof controlState !== 'object') return;

  const bible = controlState.bible || {};
  const speaker = controlState.speaker || {};
  const custom = controlState.custom || {};
  const ticker = controlState.ticker || {};

  const bookEl = document.getElementById('book');
  const chapterEl = document.getElementById('chapter');
  const verseEl = document.getElementById('verse-ref');
  const transEl = document.getElementById('translation');
  const refLangEl = document.getElementById('reference-language');
  const hideLine2El = document.getElementById('hide-translation-line2');
  const includeVerseTextEl = document.getElementById('include-verse-text');
  const appendAbbrLine1El = document.getElementById('append-translation-abbr-line1');
  const hideEnglishBookNameEl = document.getElementById('hide-english-book-name');

  if (bookEl && bible.book) {
    bookEl.value = bible.book;
    populateChapters(bible.book, parseInt(bible.chapter || '1', 10));
  }
  if (chapterEl && bible.chapter) chapterEl.value = String(bible.chapter);
  if (verseEl && bible.verseRef !== undefined) verseEl.value = String(bible.verseRef || '');
  if (transEl && bible.translation) transEl.value = bible.translation;
  if (refLangEl) refLangEl.value = bible.referenceLanguage || 'en';
  if (hideLine2El) hideLine2El.checked = !!bible.hideTranslationLine2;
  if (includeVerseTextEl) includeVerseTextEl.checked = !!bible.includeVerseText;
  if (appendAbbrLine1El) appendAbbrLine1El.checked = !!bible.appendTranslationAbbrLine1;
  if (hideEnglishBookNameEl) hideEnglishBookNameEl.checked = !!bible.hideEnglishBookName;
  const reorderVersesEl = document.getElementById('reorder-verses');
  if (reorderVersesEl) reorderVersesEl.checked = !!bible.reorderVerses;
  const verseFormatStyleEl = document.getElementById('verse-format-style');
  if (verseFormatStyleEl) verseFormatStyleEl.value = bible.verseFormatStyle || 'compact';
  syncBookNameDisplayOption();
  updateBookOptionLabels();
  enforceIndicReferenceSelectionGuardrail();
  validateVerseInput();
  syncBibleLineOptions();

  const speakerNameEl = document.getElementById('speaker-name');
  const speakerTitleEl = document.getElementById('speaker-title');
  if (speakerNameEl) speakerNameEl.value = speaker.name || '';
  if (speakerTitleEl) speakerTitleEl.value = speaker.title || '';

  const customTextEl = document.getElementById('custom-text');
  const customLinesEl = document.getElementById('custom-lines');
  if (customTextEl) customTextEl.value = custom.text || '';
  if (customLinesEl) customLinesEl.value = custom.lines || '2';

  const tickerMessageEl = document.getElementById('ticker-message');
  const tickerLabelEl = document.getElementById('ticker-label');
  const tickerSpeedEl = document.getElementById('ticker-speed');
  const tickerStyleEl = document.getElementById('ticker-style');
  const tickerPositionEl = document.getElementById('ticker-position');
  const tickerBgEl = document.getElementById('ticker-bg-color');
  const tickerTextEl = document.getElementById('ticker-text-color');
  const tickerBarHeightEl = document.getElementById('ticker-bar-height');
  const tickerFontSizeEl = document.getElementById('ticker-font-size');
  const tickerBadgeSizeEl = document.getElementById('ticker-badge-size');
  const tickerForceTextEl = document.getElementById('ticker-force-text-color');
  const tickerTextOverrideEl = document.getElementById('ticker-text-color-override');
  if (tickerMessageEl) tickerMessageEl.value = ticker.message || DEFAULT_TICKER_MESSAGE;
  if (tickerLabelEl) tickerLabelEl.value = ticker.label || 'INFO';
  if (tickerSpeedEl) tickerSpeedEl.value = ticker.speed || '140';
  if (tickerStyleEl) tickerStyleEl.value = ticker.style || DEFAULT_TICKER_STYLE;
  if (tickerPositionEl) tickerPositionEl.value = ticker.position || 'bottom';
  if (tickerBgEl) tickerBgEl.value = ticker.bgColor || '#cc0000';
  if (tickerTextEl) tickerTextEl.value = ticker.textColor || '#ffffff';
  if (tickerBarHeightEl) tickerBarHeightEl.value = ticker.barHeight || '68';
  if (tickerFontSizeEl) tickerFontSizeEl.value = ticker.textSize || '28';
  if (tickerBadgeSizeEl) tickerBadgeSizeEl.value = ticker.badgeSize || '22';
  if (tickerForceTextEl) tickerForceTextEl.checked = !!ticker.forceTextColor;
  if (tickerTextOverrideEl) tickerTextOverrideEl.value = ticker.textColorOverride || '#ffffff';
  onTickerSizeInput();
  onTickerStyleChange();

  setMode(controlState.mode || 'bible');
}

function exportSessionProfile() {
  const settings = getSettings();
  const sessionSnapshot = buildSessionSettingsSnapshot(settings);
  const profile = {
    format: 'overlay-session-profile',
    version: 1,
    sourceSessionId: SESSION_ID,
    exportedAt: new Date().toISOString(),
    settings,
    overlayModeSettings: sessionSnapshot.overlayModeSettings,
    presets: sessionSnapshot.presets,
    controlState: buildSessionControlState(),
  };
  persistSettings(settings);
  commitSessionSettings(settings);

  const payload = JSON.stringify(profile, null, 2);
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `overlay-session-${SESSION_ID}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function importSessionProfile() {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.json,application/json';
  input.onchange = e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      try {
        const profile = JSON.parse(ev.target.result);
        if (profile?.format !== 'overlay-session-profile' || profile?.version !== 1
          || !profile.settings || typeof profile.settings !== 'object' || Array.isArray(profile.settings)
          || !profile.sourceSessionId || sanitizeSessionId(profile.sourceSessionId) !== profile.sourceSessionId) {
          throw new Error('Invalid session profile');
        }
        if (profile.sourceSessionId === SESSION_ID) {
          alert(`This configuration already belongs to session #${SESSION_ID}. Open a different session ID before importing it.`);
          return;
        }
        if (!confirm(`Copy the configuration from session #${profile.sourceSessionId} into session #${SESSION_ID}?\n\nThis replaces the saved settings for #${SESSION_ID}.`)) return;

        if (profile.overlayModeSettings && typeof profile.overlayModeSettings === 'object') {
          const incomingModes = profile.overlayModeSettings;
          overlayModeSettings = {
            bible: incomingModes.bible ? cloneJson(incomingModes.bible) : cloneJson(defaultOverlayModeSettings),
            speaker: incomingModes.speaker ? cloneJson(incomingModes.speaker) : cloneJson(defaultOverlayModeSettings),
            custom: incomingModes.custom ? cloneJson(incomingModes.custom) : cloneJson(defaultOverlayModeSettings),
          };
          try {
            localStorage.setItem(OVERLAY_MODE_SETTINGS_KEY_PREFIX + SESSION_ID, JSON.stringify(overlayModeSettings));
          } catch (_) {}
        }
        if (profile.presets && typeof profile.presets === 'object') {
          overlayPresets = Array.isArray(profile.presets.overlay) ? cloneJson(profile.presets.overlay) : [];
          tickerPresets = Array.isArray(profile.presets.ticker) ? cloneJson(profile.presets.ticker) : [];
          savePresetsToStorage();
          renderPresets();
        }

        applyProfileSettingsToSession(profile.settings);
        loadSettings();
        applyProfileControlState(profile.controlState || {});
        updatePreview();
        onSettingsChange();
        alert(`Session #${SESSION_ID} now uses the configuration exported from #${profile.sourceSessionId}.`);
      } catch (_) {
        alert('Import failed — choose a valid Overlay session profile export.');
      }
    };
    reader.readAsText(file);
  };
  input.click();
}

function renderPresets() {
  const isTicker  = currentMode === 'ticker';
  const isSpeaker = currentMode === 'speaker';
  const isBible   = currentMode === 'bible';
  const isCustom  = currentMode === 'custom';

  // Update section label
  const labelEl = document.getElementById('presets-label');
  if (labelEl) {
    labelEl.textContent = isTicker
      ? 'Ticker Presets'
      : isSpeaker
      ? 'Speaker Presets'
      : isCustom
      ? 'Custom Presets'
      : 'Reference Presets';
  }

  // Show / hide the correct list
  const overlayList = document.getElementById('presets-list-overlay');
  const tickerList  = document.getElementById('presets-list-ticker');
  if (overlayList) overlayList.style.display = isTicker ? 'none' : '';
  if (tickerList)  tickerList.style.display  = isTicker ? ''     : 'none';

  const list  = isTicker ? tickerList  : overlayList;
  const empty = document.getElementById(isTicker ? 'presets-empty-ticker' : 'presets-empty-overlay');
  const store = isTicker
    ? tickerPresets
    : overlayPresets.filter(p => isBible ? p.mode === 'bible' : isSpeaker ? p.mode === 'speaker' : p.mode === 'custom');
  if (!list) return;

  list.querySelectorAll('.preset-chip').forEach(el => el.remove());

  if (store.length === 0) {
    if (empty && !isTicker) {
      empty.textContent = isBible
        ? 'No reference presets yet. Save the current reference for quick recall.'
        : isCustom
        ? 'No custom presets yet. Save the current message for quick recall.'
        : 'No speaker presets yet. Save the current speaker for quick recall.';
    }
    if (empty) empty.style.display = '';
    return;
  }
  if (empty) empty.style.display = 'none';

  store.forEach(p => {
    const chip = document.createElement('div');
    chip.className  = 'preset-chip';
    chip.dataset.id = p.id;

    const loadBtn = document.createElement('button');
    loadBtn.className   = 'preset-load';
    loadBtn.textContent = p.label;
    if (p.mode === 'bible') {
      const langTag = p.data.refLanguage ? `, ${p.data.refLanguage}` : '';
      loadBtn.title = `${p.data.book} ${p.data.chapter}:${p.data.verse} (${p.data.translation}${langTag})`;
    } else if (p.mode === 'speaker') {
      loadBtn.title = `${p.data.name}${p.data.title ? ' — ' + p.data.title : ''}`;
    } else if (p.mode === 'custom') {
      loadBtn.title = p.data.text?.slice(0, 80) || '';
    } else {
      loadBtn.title = p.data.message?.slice(0, 60) || '';
    }
    loadBtn.addEventListener('click', () => loadPreset(p.id));

    const delBtn = document.createElement('button');
    delBtn.className   = 'preset-delete';
    delBtn.textContent = '×';
    delBtn.title       = 'Remove preset';
    delBtn.addEventListener('click', e => { e.stopPropagation(); deletePreset(p.id); });

    chip.append(loadBtn, delBtn);
    list.appendChild(chip);
  });
}

// ── Send to Output ────────────────────────────────────────────────────────────
function sendShow() {
  if (currentMode === 'lyrics') {
    sendOpenLpConfig({ action: 'openlp-config', follow: true, ...getOpenLpConfig() });
    return;
  }
  if (currentMode === 'media') {
    takeMedia();
    return;
  }
  if (currentMode === 'ticker') {
    // Commit any in-progress control edit (range/select/color pickers) before reading values.
    const active = document.activeElement;
    if (active && typeof active.blur === 'function') active.blur();

    requestAnimationFrame(() => {
      const td = buildTickerData();
      if (!td.message) return;
      broadcast({ action: 'show-ticker', data: td });
      programTickerData = td;
      programTickerLive = true;
      setTickerStatus(true);
      updateProgramMonitor();
    });
    return;
  }

  if (currentMode === 'speaker') {
    const speakerNameEl = document.getElementById('speaker-name');
    const speakerName = speakerNameEl?.value.trim() || '';
    if (!speakerName) {
      if (speakerNameEl) {
        speakerNameEl.setCustomValidity('Speaker name is required before taking to air.');
        speakerNameEl.reportValidity();
        speakerNameEl.focus();
      }
      return;
    }
  }

  if (currentMode === 'custom') {
    const customTextEl = document.getElementById('custom-text');
    const customText = customTextEl?.value.trim() || '';
    if (!customText) {
      if (customTextEl) {
        customTextEl.setCustomValidity('Custom text is required before taking to air.');
        customTextEl.reportValidity();
        customTextEl.focus();
      }
      return;
    }
  }

  const data     = buildOverlayData();
  const settings = getSettings();
  persistSettings(settings);
  commitSessionSettings(settings);
  broadcast(buildShowMessage(data, settings));
  programOverlayData     = data;
  programOverlaySettings = settings;
  programOverlayLive     = true;
  setOverlayStatus(true);
  updateProgramMonitor();
  updatePreview();
}

function sendClear() {
  if (currentMode === 'lyrics') {
    sendOpenLpConfig({ action: 'openlp-config', follow: false });
    return;
  }
  if (currentMode === 'media') {
    broadcast({ action: 'clear-media' });
    programMediaData = null;
    programMediaLive = false;
    setTickerStatus(tickerActive);
    updateProgramMonitor();
    return;
  }
  if (currentMode === 'ticker') {
    broadcast({ action: 'clear-ticker' });
    programTickerData = null;
    programTickerLive = false;
    setTickerStatus(false);
    updateProgramMonitor();
    return;
  }
  broadcast({ action: 'clear' });
  programOverlayData     = null;
  programOverlaySettings = null;
  programOverlayLive     = false;
  setOverlayStatus(false);
  updateProgramMonitor();
}

function setOverlayStatus(visible) {
  overlayVisible = visible;
  const anyLive = visible || tickerActive || programMediaLive;
  const pill = document.getElementById('status-pill');
  pill.className   = 'status-pill ' + (anyLive ? 'status-live' : 'status-off');
  pill.textContent = visible && tickerActive ? 'LIVE + TICKER'
                   : visible                 ? 'LIVE'
                   : tickerActive            ? 'TICKER LIVE'
                   : programMediaLive        ? 'MEDIA LIVE'
                   :                          'OFF AIR';
  document.getElementById('monitor-program-block')?.classList.toggle('live', anyLive);
  const pgmState = document.getElementById('monitor-pgm-state');
  if (pgmState) pgmState.textContent = anyLive ? 'PGM · ON AIR' : 'PGM · OFF AIR';
}

function setTickerStatus(live) {
  tickerActive = live;
  const anyLive = overlayVisible || live || programMediaLive;
  const pill = document.getElementById('status-pill');
  pill.className   = 'status-pill ' + (anyLive ? 'status-live' : 'status-off');
  pill.textContent = overlayVisible && live ? 'LIVE + TICKER'
                   : live                   ? 'TICKER LIVE'
                   : overlayVisible         ? 'LIVE'
                   : programMediaLive       ? 'MEDIA LIVE'
                   :                          'OFF AIR';
  document.getElementById('monitor-program-block')?.classList.toggle('live', anyLive);
  const pgmState = document.getElementById('monitor-pgm-state');
  if (pgmState) pgmState.textContent = anyLive ? 'PGM · ON AIR' : 'PGM · OFF AIR';
}

// ── Program Monitor Renderer ──────────────────────────────────────────────────
// Renders a frozen snapshot of what is currently live into the PGM viewport.
function updateProgramMonitor() {
  const pgmWrap        = document.getElementById('program-wrap');
  const pgmCustomWrap  = document.getElementById('program-custom-wrap');
  const pgmCustomStage = document.getElementById('program-custom-stage');
  const pgmCustom      = document.getElementById('program-custom');
  const pgmLt          = document.getElementById('program-lower-third');
  const pgmLine1       = document.getElementById('program-line1');
  const pgmLine2       = document.getElementById('program-line2');
  const pgmAccent      = document.getElementById('program-accent');
  const pgmLogo        = document.getElementById('program-logo');
  const pgmLtText      = document.getElementById('program-lt-text');
  const pgmTickerWrap  = document.getElementById('program-ticker-wrap');
  const pgmTickerBar   = document.getElementById('program-ticker-bar');
  const pgmTickerBadge = document.getElementById('program-ticker-badge');
  const pgmTickerText  = document.getElementById('program-ticker-text');
  const pgmOutputLogo  = document.getElementById('program-output-logo');
  const offAir         = document.getElementById('program-off-air');
  const pgmViewport    = document.querySelector('#monitor-program-block .monitor-viewport');

  const monitorSettings = programOverlaySettings || getSettings();
  const outputLogoLive = !!(monitorSettings.outputLogoEnabled && monitorSettings.logoDataUrl);
  const anythingLive = programOverlayLive || programTickerLive || outputLogoLive || programMediaLive;
  if (offAir) offAir.style.display = anythingLive ? 'none' : '';
  renderMonitorMedia(document.getElementById('program-media'), programMediaLive ? programMediaData : null);
  applyMonitorOutputLogo(pgmOutputLogo, pgmViewport, monitorSettings);

  // ── Overlay (lower-third or speaker) ───────────────────────────────────────
  if (programOverlayLive && programOverlayData) {
    const s = programOverlaySettings;
    const useCustom = !!(s && s.customTemplate && s.customTemplate.enabled && s.customTemplate.html);
    if (useCustom) {
      if (pgmWrap) pgmWrap.style.display = 'none';
      if (pgmCustomWrap) {
        pgmCustomWrap.style.display = '';
        pgmCustomWrap.classList.remove('pos-lower', 'pos-upper', 'pos-center');
        pgmCustomWrap.classList.add('pos-' + (s.position || 'lower'));
        applyMonitorWrapPosition(pgmCustomWrap, s || {});
        placeInImageArea(pgmCustomWrap, programLyricsArea());
      }
      if (pgmCustom) {
        pgmCustom.innerHTML = substitutePreviewVars(s.customTemplate.html, s, programOverlayData);
      }
      let styleEl = document.getElementById('program-custom-style');
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'program-custom-style';
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = substitutePreviewVars(s.customTemplate.css || '', s, programOverlayData);
      applyMonitorCustomStageScale(pgmCustomStage, pgmViewport, s || {});
    } else {
      if (pgmCustomWrap) pgmCustomWrap.style.display = 'none';
      const staleProgramStyle = document.getElementById('program-custom-style');
      if (staleProgramStyle) staleProgramStyle.textContent = '';

      if (pgmWrap) {
        pgmWrap.style.display = '';
        pgmWrap.classList.remove('pos-lower', 'pos-upper', 'pos-center');
        pgmWrap.classList.add('pos-' + (s?.position || 'lower'));
        applyMonitorWrapPosition(pgmWrap, s || {});
        placeInImageArea(pgmWrap, programLyricsArea());
      }

      if (pgmLine1) pgmLine1.textContent = programOverlayData.line1 || '';
      if (pgmLine2) {
        pgmLine2.textContent   = programOverlayData.line2 || '';
        pgmLine2.style.display = programOverlayData.line2 ? '' : 'none';
      }

      if (pgmLt) {
        pgmLt.className = 'lower-third style-' + (s?.style || 'gradient') + (programOverlayData.type === 'custom' ? ' type-custom' : '');
        pgmLt.classList.toggle('has-logo', !!s?.logoDataUrl && s.lowerThirdLogoEnabled !== false);
        pgmLt.classList.toggle('logo-pos-right', s?.logoPosition === 'right');
        pgmLt.classList.toggle('logo-pos-left', s?.logoPosition !== 'right');
      }
      applyMonitorTextFit(pgmLt, pgmViewport, s || {});
      if (pgmAccent) pgmAccent.style.background  = s?.accentColor || '#C8A951';
      if (pgmLtText) {
        pgmLtText.style.fontFamily = resolvedFontFamily(s?.line1Font || s?.font);
      }
      if (pgmLine1) pgmLine1.style.fontFamily = resolvedFontFamily(s?.line1Font || s?.font);
      if (pgmLine2) pgmLine2.style.fontFamily = resolvedFontFamily(s?.line2Font || s?.line1Font || s?.font);
      applyCustomTextLayout(pgmLine1, programOverlayData);
      applyLineTextEffects(pgmLine1, pgmLine2, s || {});
      applyLowerThirdVisualSettings(pgmLt, pgmLtText, pgmLine2, s || {}, programOverlayData);
      fitCustomTextToBox(pgmLine1, pgmLtText, programOverlayData, s || {});
      if (pgmLogo) {
        if (s?.logoDataUrl && s.lowerThirdLogoEnabled !== false) {
          const scale = getMonitorScale(pgmViewport, s || {});
          const logoH = monitorLogoHeight(s, scale);
          pgmLogo.src = s.logoDataUrl;
          pgmLogo.classList.remove('hidden');
          pgmLogo.classList.toggle('logo-right', s.logoPosition === 'right');
          pgmLogo.classList.toggle('logo-left', s.logoPosition !== 'right');
          pgmLogo.style.maxHeight = logoH + 'px';
          if (pgmLt) fitMonitorLogoSpace(pgmLt, pgmLogo, logoH, scale, s);
        }
        else {
          pgmLogo.classList.add('hidden');
          pgmLogo.removeAttribute('src');
          if (pgmLt) { pgmLt.style.removeProperty('--lt-logo-space-preview'); pgmLt.style.removeProperty('--lt-logo-min-h-preview'); }
        }
      }
    }
  } else {
    if (pgmWrap) pgmWrap.style.display = 'none';
    if (pgmCustomWrap) pgmCustomWrap.style.display = 'none';
  }

  // ── Ticker ─────────────────────────────────────────────────────────────────
  if (programTickerLive && programTickerData) {
    if (pgmTickerWrap) pgmTickerWrap.style.display = '';
    const td = programTickerData;
    if (pgmTickerBar) {
      pgmTickerBar.style.background = td.bgColor   || '#cc0000';
      pgmTickerBar.style.color      = td.textColor || '#ffffff';
    }
    if (pgmTickerBadge) pgmTickerBadge.textContent = td.label   || 'INFO';
    if (pgmTickerText)  pgmTickerText.textContent  = td.message || '';
    applyMonitorTickerStyle(pgmTickerBar, pgmTickerBadge, pgmTickerText, pgmViewport, td, monitorSettings);
    if (pgmTickerWrap)  pgmTickerWrap.classList.toggle('pos-top', td.position === 'top');
  } else {
    if (pgmTickerWrap) pgmTickerWrap.style.display = 'none';
  }
}

// ── Media (images / slides) ───────────────────────────────────────────────────
let mediaSlides = [];          // [{ name, src }] — held in memory only, never persisted
let mediaIndex = 0;
let programMediaData = null;
let programMediaLive = false;
const MEDIA_WINDOW_KEY_PREFIX = 'overlayMediaWindow-';
// Stays under the server's 12 MB WebSocket limit; a larger frame would drop the control's connection.
const MAX_MEDIA_DATA_URL_CHARS = 11 * 1024 * 1024;

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function onMediaFilesChange(fileList) {
  const files = Array.from(fileList || [])
    .filter((file) => file.type.startsWith('image/'))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  const slides = [];
  const skipped = [];
  for (const file of files) {
    const src = await readFileAsDataUrl(file);
    if (src.length > MAX_MEDIA_DATA_URL_CHARS) skipped.push(file.name);
    else slides.push({ name: file.name, src });
  }
  mediaSlides = slides;
  mediaIndex = 0;
  updateMediaCounter(skipped.length ? `Skipped (over 8 MB): ${skipped.join(', ')}` : '');
  updatePreview();
}

function updateMediaCounter(note = '') {
  const el = document.getElementById('media-counter');
  if (!el) return;
  const slide = mediaSlides[mediaIndex];
  el.textContent = (slide ? `${mediaIndex + 1} / ${mediaSlides.length} · ${slide.name}` : 'No images loaded')
    + (note ? ` — ${note}` : '');
}

function getMediaWindow() {
  const num = (id) => parseFloat(document.getElementById(id)?.value) || 0;
  return {
    enabled: !!document.getElementById('media-window-enabled')?.checked,
    x: num('media-window-x'),
    y: num('media-window-y'),
    w: num('media-window-w'),
    h: num('media-window-h'),
    fit: document.getElementById('media-window-fit')?.value || 'frame',
    crop: document.getElementById('media-window-crop')?.value || 'center',
    zoom: num('media-image-zoom') || 100,
    panX: num('media-image-x'),
    panY: num('media-image-y'),
  };
}

function restoreMediaWindow() {
  try {
    const saved = JSON.parse(localStorage.getItem(MEDIA_WINDOW_KEY_PREFIX + SESSION_ID) || 'null');
    if (!saved) return;
    document.getElementById('media-window-enabled').checked = !!saved.enabled;
    ['x', 'y', 'w', 'h'].forEach((k) => {
      if (Number.isFinite(saved[k])) document.getElementById(`media-window-${k}`).value = saved[k];
    });
    if (['fit', 'fill'].includes(saved.fit)) document.getElementById('media-window-fit').value = saved.fit;
    if (['left', 'right', 'top', 'bottom'].includes(saved.crop)) document.getElementById('media-window-crop').value = saved.crop;
    [['zoom', 'media-image-zoom'], ['panX', 'media-image-x'], ['panY', 'media-image-y']].forEach(([k, id]) => {
      if (Number.isFinite(saved[k])) document.getElementById(id).value = saved[k];
    });
  } catch (_) {}
}

// Window edits change PVW; while media is on air they also go straight to air (if allowed),
// otherwise the next Take (or slide change while live) sends them.
function onMediaWindowChange() {
  try { localStorage.setItem(MEDIA_WINDOW_KEY_PREFIX + SESSION_ID, JSON.stringify(getMediaWindow())); } catch (_) {}
  updatePreview();
  pushMediaWindowLive();
}

// Sends only the window (not the image) so dragging stays light; throttled to ~25 updates a second.
let mediaWindowLiveTimer = null;
function pushMediaWindowLive() {
  if (!programMediaLive || !document.getElementById('media-window-live')?.checked || mediaWindowLiveTimer) return;
  mediaWindowLiveTimer = setTimeout(() => {
    mediaWindowLiveTimer = null;
    if (!programMediaLive) return;
    const win = getMediaWindow();
    broadcast({ action: 'media-window', data: win });
    if (programMediaData) programMediaData = { ...programMediaData, window: win };
    updateProgramMonitor();
  }, 40);
}

// Where lyrics sit on the monitors: the image side of a split while media is on air.
function previewLyricsArea() {
  return currentMode === 'lyrics' && programMediaLive ? splitImageArea(getMediaWindow()) : null;
}
function programLyricsArea() {
  return programOverlayData?.source && programMediaLive ? splitImageArea(programMediaData?.window) : null;
}

// Clamps the window inside the frame (percent, 0.1 steps) and writes it to the fields.
function setMediaWindow(patch) {
  const win = { ...getMediaWindow(), ...patch };
  const round = (v) => Math.round(v * 10) / 10;
  const w = round(Math.max(1, Math.min(100, win.w)));
  const h = round(Math.max(1, Math.min(100, win.h)));
  const values = { x: round(Math.max(0, Math.min(100 - w, win.x))), y: round(Math.max(0, Math.min(100 - h, win.y))), w, h };
  Object.entries(values).forEach(([k, v]) => { document.getElementById(`media-window-${k}`).value = v; });
  onMediaWindowChange();
}

// Image zoom (percent, 100 = as fitted) and offset (percent of the image's box), clamped like the server.
function setMediaImage(patch) {
  const win = { ...getMediaWindow(), ...patch };
  const round = (v) => Math.round(v * 10) / 10;
  document.getElementById('media-image-zoom').value = round(Math.max(10, Math.min(500, win.zoom)));
  document.getElementById('media-image-x').value = round(Math.max(-100, Math.min(100, win.panX)));
  document.getElementById('media-image-y').value = round(Math.max(-100, Math.min(100, win.panY)));
  onMediaWindowChange();
}

function resetMediaImage() {
  setMediaImage({ zoom: 100, panX: 0, panY: 0 });
}

// The image's box in percent of the frame: the image side of a split when fitting/filling, else the frame.
function mediaImageBox(win) {
  const area = win.fit === 'fit' || win.fit === 'fill' ? splitImageArea(win) : null;
  return area ? { w: area.x2 - area.x1, h: area.y2 - area.y1 } : { w: 100, h: 100 };
}

function pvwDragsImage() {
  return document.getElementById('media-drag-target')?.value === 'image';
}

// One-click layouts, in percent of the frame (the window is where the camera shows).
const MEDIA_WINDOW_LAYOUTS = {
  'split-left':  { x: 0,  y: 0,  w: 50, h: 100 },
  'split-right': { x: 50, y: 0,  w: 50, h: 100 },
  'split-top':   { x: 0,  y: 0,  w: 100, h: 50 },
  'pip-tr':      { x: 66, y: 5,  w: 30, h: 30 },
  'pip-br':      { x: 66, y: 63, w: 30, h: 30 },
  large:         { x: 10, y: 10, w: 80, h: 80 },
};

function applyMediaWindowLayout(name) {
  const layout = MEDIA_WINDOW_LAYOUTS[name];
  if (!layout) return;
  document.getElementById('media-window-enabled').checked = true;
  setMediaWindow(layout);
}

function mediaWindowEditable() {
  const preview = document.getElementById('preview-media');
  return (currentMode === 'media' || currentMode === 'lyrics')
    && (pvwDragsImage() || !!document.getElementById('media-window-enabled')?.checked)
    && !!preview && preview.style.display !== 'none';
}

// Arrow keys move the window; Alt/Option + arrows resize it; Shift makes the step bigger.
function nudgeMediaWindow(e) {
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!dir || !mediaWindowEditable()) return false;
  const step = e.shiftKey ? 5 : 0.5;
  const win = getMediaWindow();
  if (pvwDragsImage()) {
    if (e.altKey) setMediaImage({ zoom: win.zoom - dir[1] * step * 2 });
    else setMediaImage({ panX: win.panX + dir[0] * step, panY: win.panY + dir[1] * step });
    return true;
  }
  setMediaWindow(e.altKey
    ? { w: win.w + dir[0] * step, h: win.h + dir[1] * step }
    : { x: win.x + dir[0] * step, y: win.y + dir[1] * step });
  return true;
}

// Mouse/touch on the PVW monitor: drag inside the window to move it, drag the bottom-right
// corner to resize it, drag elsewhere on the image to draw a new window.
function initMediaWindowDrag() {
  const viewport = document.querySelector('.preview-viewport');
  const media = document.getElementById('preview-media');
  if (!viewport || !media) return;
  const HANDLE_PX = 14;
  let drag = null;

  const hit = (e) => {
    const rect = media.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * 100;
    const py = ((e.clientY - rect.top) / rect.height) * 100;
    const win = getMediaWindow();
    const right = rect.left + ((win.x + win.w) / 100) * rect.width;
    const bottom = rect.top + ((win.y + win.h) / 100) * rect.height;
    const inside = px >= win.x && px <= win.x + win.w && py >= win.y && py <= win.y + win.h;
    const corner = Math.abs(e.clientX - right) <= HANDLE_PX && Math.abs(e.clientY - bottom) <= HANDLE_PX;
    if (pvwDragsImage()) return { rect, px, py, win, zone: 'image' };
    return { rect, px, py, win, zone: corner ? 'resize' : inside ? 'move' : 'draw' };
  };

  viewport.addEventListener('pointermove', (e) => {
    if (drag) {
      const dx = ((e.clientX - drag.startX) / drag.rect.width) * 100;
      const dy = ((e.clientY - drag.startY) / drag.rect.height) * 100;
      const { win } = drag;
      if (drag.zone === 'image') {
        const box = mediaImageBox(win);
        setMediaImage({ panX: win.panX + (dx * 100) / box.w, panY: win.panY + (dy * 100) / box.h });
      } else if (drag.zone === 'move') setMediaWindow({ x: win.x + dx, y: win.y + dy });
      else if (drag.zone === 'resize') setMediaWindow({ w: win.w + dx, h: win.h + dy });
      else {
        const x2 = Math.max(0, Math.min(100, drag.px + dx));
        const y2 = Math.max(0, Math.min(100, drag.py + dy));
        setMediaWindow({ x: Math.min(drag.px, x2), y: Math.min(drag.py, y2), w: Math.abs(x2 - drag.px), h: Math.abs(y2 - drag.py) });
      }
      return;
    }
    viewport.style.cursor = mediaWindowEditable()
      ? { resize: 'nwse-resize', move: 'move', draw: 'crosshair', image: 'grab' }[hit(e).zone] : '';
  });

  // Mouse wheel / trackpad pinch over PVW zooms the image while "Drag on PVW" is set to the image.
  viewport.addEventListener('wheel', (e) => {
    if (!pvwDragsImage() || !mediaWindowEditable()) return;
    e.preventDefault();
    const win = getMediaWindow();
    setMediaImage({ zoom: win.zoom * Math.exp(-e.deltaY * 0.002) });
  }, { passive: false });

  viewport.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !mediaWindowEditable()) return;
    const h = hit(e);
    if (h.px < 0 || h.px > 100 || h.py < 0 || h.py > 100) return;
    e.preventDefault();
    document.activeElement?.blur?.(); // so arrow keys nudge the window next, not a focused field
    drag = { ...h, startX: e.clientX, startY: e.clientY };
    viewport.setPointerCapture(e.pointerId);
  });

  const end = () => { drag = null; };
  viewport.addEventListener('pointerup', end);
  viewport.addEventListener('pointercancel', end);
}

function buildMediaData() {
  const slide = mediaSlides[mediaIndex];
  if (!slide) return null;
  return { src: slide.src, name: slide.name, index: mediaIndex, count: mediaSlides.length, window: getMediaWindow() };
}

function stepMedia(delta) {
  if (!mediaSlides.length) return;
  mediaIndex = Math.max(0, Math.min(mediaSlides.length - 1, mediaIndex + delta));
  updateMediaCounter();
  updatePreview();
  if (programMediaLive) takeMedia();
}

function takeMedia() {
  const data = buildMediaData();
  if (!data) return;
  broadcast({ action: 'show-media', data });
  programMediaData = data;
  programMediaLive = true;
  setTickerStatus(tickerActive);
  updateProgramMonitor();
}

// Same clip-path as output.js: punches the window (percent of frame) out of the image.
function mediaClipPath(win) {
  if (!win || !win.enabled) return 'none';
  const clamp = (v, max) => Math.max(0, Math.min(max, Number(v) || 0));
  const x = clamp(win.x, 100), y = clamp(win.y, 100);
  const r = x + clamp(win.w, 100 - x), b = y + clamp(win.h, 100 - y);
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

// Same as output.js: on a split, fit or fill (crop) the image into the image side.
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

function renderMonitorMedia(el, data) {
  if (!el) return;
  if (!data) {
    el.style.display = 'none';
    return;
  }
  el.style.display = '';
  const img = el.querySelector('img');
  if (img && img.getAttribute('src') !== data.src) img.src = data.src;
  el.style.clipPath = mediaClipPath(data.window);
  if (img) placeMediaImage(img, data.window);
  const outline = el.querySelector('.monitor-media-window');
  if (outline) {
    outline.style.display = data.window.enabled ? '' : 'none';
    outline.style.left = `${data.window.x}%`;
    outline.style.top = `${data.window.y}%`;
    outline.style.width = `${data.window.w}%`;
    outline.style.height = `${data.window.h}%`;
  }
}

// ── Live lyrics (OpenLP, FreeShow or VerseVIEW) ──────────────────────────────────────────
// The server follows the lyrics app and pushes each live slide as a 'show'; the control only configures it.
let openLpStatus = { following: false, connected: false, error: '', text: '' };
const OPENLP_CONFIG_KEY = 'overlayOpenLpConfig';
const LYRICS_APP_NAMES = { openlp: 'OpenLP', freeshow: 'FreeShow', verseview: 'VerseVIEW', bridge: 'Lyrics Bridge' };

// Server-only message: not relayed to output windows or localStorage like broadcast().
function sendOpenLpConfig(msg) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  } else {
    applyOpenLpStatus({ following: false, error: 'Not connected to the Overlay server.' });
  }
}

function lyricsSourceName() {
  return LYRICS_APP_NAMES[document.getElementById('lyrics-source')?.value] || 'OpenLP';
}

function showLyricsSourceFields() {
  const source = document.getElementById('lyrics-source')?.value || 'openlp';
  document.querySelectorAll('[data-lyrics-source]').forEach((el) => { el.hidden = !el.dataset.lyricsSource.split(' ').includes(source); });
}

// includePassword: false when saving to localStorage (the FreeShow API password is never persisted).
function getOpenLpConfig(includePassword = true) {
  const source = document.getElementById('lyrics-source')?.value || 'openlp';
  const verseviewPort = Number(document.getElementById('verseview-port')?.value) || 50000;
  return {
    source,
    host: document.getElementById('openlp-host')?.value.trim() || '',
    httpPort: Number(document.getElementById('openlp-http-port')?.value) || 4316,
    wsPort: Number(document.getElementById('openlp-ws-port')?.value) || 4317,
    port: source === 'verseview' ? verseviewPort : Number(document.getElementById('freeshow-port')?.value) || 5506,
    ...(includePassword ? { password: document.getElementById('freeshow-password')?.value || '' } : {}),
  };
}

function restoreOpenLpConfig() {
  // First-time setup is shown open; once a connection has been saved it stays folded away.
  const setup = document.getElementById('lyrics-setup');
  try { if (setup) setup.open = !localStorage.getItem(OPENLP_CONFIG_KEY); } catch (_) {}
  try {
    const saved = JSON.parse(localStorage.getItem(OPENLP_CONFIG_KEY) || 'null');
    if (saved) {
      if (['freeshow', 'verseview', 'bridge'].includes(saved.source)) document.getElementById('lyrics-source').value = saved.source;
      const freeshowPort = saved.freeshowPort || (saved.source !== 'verseview' && saved.port);
      if (freeshowPort) document.getElementById('freeshow-port').value = freeshowPort;
      if (saved.verseviewPort) document.getElementById('verseview-port').value = saved.verseviewPort;
      if (saved.host) document.getElementById('openlp-host').value = saved.host;
      if (saved.httpPort) document.getElementById('openlp-http-port').value = saved.httpPort;
      if (saved.wsPort) document.getElementById('openlp-ws-port').value = saved.wsPort;
    }
  } catch (_) {}
  showLyricsSourceFields();
}

function onOpenLpConfigChange() {
  showLyricsSourceFields();
  const saved = {
    ...getOpenLpConfig(false),
    freeshowPort: Number(document.getElementById('freeshow-port')?.value) || 5506,
    verseviewPort: Number(document.getElementById('verseview-port')?.value) || 50000,
  };
  try { localStorage.setItem(OPENLP_CONFIG_KEY, JSON.stringify(saved)); } catch (_) {}
  if (currentMode === 'lyrics') { updateTransitionButtonLabel(); updatePreview(); }
  // Already following: switch to the new address straight away.
  if (openLpStatus.following) sendOpenLpConfig({ action: 'openlp-config', follow: true, ...getOpenLpConfig() });
}

// ── Lyrics Bridge key (the server returns a new key once, only to this control) ──
let bridgeStatus = { keySet: false, online: false, source: '', appConnected: false, error: '' };

function requestBridgeKey(op) {
  if (op === 'generate' && bridgeStatus.keySet
    && !confirm('Replace the bridge key? The Lyrics Bridge using the current key disconnects until you paste the new key into it.')) return;
  if (op === 'revoke' && !confirm('Revoke the bridge key? The Lyrics Bridge disconnects and cannot reconnect with it.')) return;
  document.getElementById('bridge-key-value').value = '';
  sendOpenLpConfig({ action: 'bridge-key', op });
}

function showBridgeKey(key) {
  const input = document.getElementById('bridge-key-value');
  if (!input || typeof key !== 'string') return;
  input.value = key;
  input.focus();
  input.select();
}

async function copyBridgeKey() {
  const input = document.getElementById('bridge-key-value');
  if (!input?.value) return;
  try { await navigator.clipboard.writeText(input.value); } catch (_) { input.select(); document.execCommand('copy'); }
}

function renderBridgeStatus(bridge) {
  if (bridge && typeof bridge === 'object') bridgeStatus = bridge;
  const generate = document.getElementById('btn-bridge-generate');
  const revoke = document.getElementById('btn-bridge-revoke');
  const el = document.getElementById('bridge-app-status');
  if (generate) generate.textContent = bridgeStatus.keySet ? 'New key' : 'Create bridge key';
  if (revoke) revoke.disabled = !bridgeStatus.keySet;
  if (!el) return;
  const app = LYRICS_APP_NAMES[bridgeStatus.source] || 'OpenLP';
  el.textContent = !bridgeStatus.keySet ? 'No bridge key yet.'
    : !bridgeStatus.online ? 'Bridge app: offline.'
    : !bridgeStatus.appConnected ? `Bridge app: online · ${app} not reachable${bridgeStatus.error ? ` (${bridgeStatus.error})` : ''}`
    : `Bridge app: online · ${app} connected`;
}

function applyOpenLpStatus(msg) {
  renderBridgeStatus(msg.bridge);
  openLpStatus = {
    following: !!msg.following,
    connected: !!msg.connected,
    error: String(msg.error || ''),
    text: String(msg.text || ''),
  };
  const el = document.getElementById('openlp-status');
  if (el) {
    const name = lyricsSourceName();
    el.textContent = !openLpStatus.following
      ? (openLpStatus.error || `Not following ${name}.`)
      : !openLpStatus.connected
      ? `Connecting… ${openLpStatus.error}`.trim()
      : openLpStatus.error
      ? `Connected · ${openLpStatus.error}`
      : `Following ${name} · ${openLpStatus.text ? 'lyrics on air' : 'waiting for a song slide'}`;
  }
  if (currentMode === 'lyrics') updatePreview();
}

// ── Broadcast ─────────────────────────────────────────────────────────────────
function broadcast(msg) {
  // 1. All open output windows via postMessage
  outputWindows = outputWindows.filter(w => !w.closed);
  const targetOrigin = location.protocol === 'file:' ? '*' : location.origin;
  outputWindows.forEach(w => {
    try { w.postMessage(msg, targetOrigin); } catch (_) {}
  });

  // 2. BroadcastChannel (same-origin tabs)
  if (channel) {
    try { channel.postMessage(msg); } catch (_) {}
  }

  // 3. localStorage fallback (skipped for media: images can exceed the storage quota)
  if (!msg.action.endsWith('-media') && msg.action !== 'media-window') try {
    const lsMsg = { ...msg };
    if (lsMsg.settings) lsMsg.settings = { ...lsMsg.settings, logoDataUrl: null };
    localStorage.setItem(LS_KEY, JSON.stringify({ ...lsMsg, _ts: Date.now() }));
  } catch (_) {}

  // 4. WebSocket (server mode)
  if (ws && ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(msg));
    } catch (_) {}
  }
}

function buildSessionSettingsSnapshot(settings = getSettings()) {
  const modes = cloneJson(overlayModeSettings);
  const activeMode = getOverlayStyleModeForEditing();
  if (isOverlayMode(activeMode)) modes[activeMode] = pickModeDependentSettings(settings);
  return {
    version: 1,
    overlayModeSettings: modes,
    presets: {
      overlay: cloneJson(overlayPresets),
      ticker: cloneJson(tickerPresets),
    },
    savedAt: Date.now(),
  };
}

function commitSessionSettings(settings = getSettings(), { initializeOnly = false } = {}) {
  broadcast({
    action: 'session-settings-save',
    settings,
    sessionSettings: buildSessionSettingsSnapshot(settings),
    initializeOnly,
  });
}

function buildShowMessage(data, settings = getSettings()) {
  return {
    action: 'show',
    data,
    settings,
    sessionSettings: buildSessionSettingsSnapshot(settings),
  };
}

// ── New Session ───────────────────────────────────────────────────────────────
function openNewSession() {
  window.open(location.pathname + '?new', '_blank');
}

function initSettingsPanelUi() {
  const panel = document.getElementById('settings-panel');
  if (!panel) return;

  // Default load state: collapsed/hidden (desktop + mobile).
  panel.open = false;

  const sync = () => {
    setSettingsPanelState(panel.open);
    scheduleMonitorRenderSync();
  };
  panel.addEventListener('toggle', sync);
  window.addEventListener('resize', sync);
  sync();
}

function setSettingsPanelState(isOpen) {
  const desktop = window.matchMedia('(min-width: 1101px)').matches;
  const main = document.querySelector('.app-main');
  const btn = document.getElementById('btn-settings-toggle');
  if (main) main.classList.toggle('settings-open', !!isOpen && desktop);
  if (btn) {
    btn.classList.toggle('active', !!isOpen);
    btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    const label = btn.querySelector('.btn-settings-label');
    if (label) label.textContent = isOpen ? 'Hide Settings' : 'Settings';
  }
  scheduleMonitorRenderSync();
}

function toggleSettingsPanel() {
  const panel = document.getElementById('settings-panel');
  if (!panel) return;
  panel.open = !panel.open;
  setSettingsPanelState(panel.open);
}

// The User Guide and What's New dialogs share these: one open at a time, focus returns on close.
function openGuideModal(id) {
  const modal = document.getElementById(id);
  if (!modal) return null;
  const open = getOpenGuideModal();
  if (open && open !== modal) closeGuideModal();
  if (!modalReturnFocus) modalReturnFocus = document.activeElement;
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
  return modal;
}

function closeGuideModal({ markSeen = true } = {}) {
  const modal = getOpenGuideModal();
  if (!modal) return;
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
  if (modal.id === 'whats-new-modal' && markSeen) markWhatsNewSeen();
  if (modalReturnFocus && typeof modalReturnFocus.focus === 'function') modalReturnFocus.focus();
  modalReturnFocus = null;
  setTimeout(showPendingPinOffer, 0); // unless another guide dialog opened in its place
}

function getOpenGuideModal() {
  return document.querySelector('.guide-modal.open');
}

function openUserGuide() {
  const modal = openGuideModal('user-guide-modal');
  if (!modal) return;
  const guideBody = modal.querySelector('.guide-body');
  if (guideBody) guideBody.scrollTop = 0;
  const navItems = modal.querySelectorAll('.guide-nav-item');
  navItems.forEach((item, index) => {
    item.classList.toggle('active', index === 0);
    if (index === 0) item.setAttribute('aria-current', 'true');
    else item.removeAttribute('aria-current');
  });
  modal.querySelector('.guide-close')?.focus();
}

function navigateUserGuide(sectionId, trigger) {
  const modal = document.getElementById('user-guide-modal');
  const section = document.getElementById(sectionId);
  if (!modal || !section) return;

  modal.querySelectorAll('.guide-nav-item').forEach((item) => {
    const selected = item === trigger;
    item.classList.toggle('active', selected);
    if (selected) item.setAttribute('aria-current', 'true');
    else item.removeAttribute('aria-current');
  });
  section.scrollIntoView({
    block: 'start',
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
  });
}

function closeUserGuide() {
  closeGuideModal();
}

function initTabKeyboardNavigation() {
  document.querySelectorAll('[role="tablist"]').forEach((tablist) => {
    tablist.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
      if (!tabs.length) return;
      const current = Math.max(0, tabs.indexOf(document.activeElement));
      let next = current;
      if (event.key === 'ArrowLeft') next = (current - 1 + tabs.length) % tabs.length;
      if (event.key === 'ArrowRight') next = (current + 1) % tabs.length;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = tabs.length - 1;
      event.preventDefault();
      tabs[next].focus();
      tabs[next].click();
    });
  });
}

// ── Copy Output Link ──────────────────────────────────────────────────────────
// Copies the output.html URL (with session ID and current origin/path) so the
// operator can paste it into a TV browser or another device on the same network.


function copyOutputLink() {
  const outputUrl = location.origin + location.pathname.replace(/index\.html$/, '').replace(/[^/]*$/, '')
    + 'output.html?session=' + SESSION_ID;
  navigator.clipboard.writeText(outputUrl).then(() => {
    const btn = document.getElementById('btn-session-id');
    if (!btn) return;
    btn.classList.add('copied');
    const span = document.getElementById('session-id-text');
    const prev = span ? span.textContent : '';
    if (span) span.textContent = 'Copied!';
    setTimeout(() => {
      btn.classList.remove('copied');
      if (span) span.textContent = prev;
    }, 1800);
  }).catch(() => {
    // Fallback for browsers that deny clipboard without HTTPS
    prompt('Copy this output URL:', location.origin + location.pathname.replace(/index\.html$/, '').replace(/[^/]*$/, '') + 'output.html?session=' + SESSION_ID);
  });
}

// ── Multiple Output Targets ───────────────────────────────────────────────────
function openOutputWindow() {
  const settings = getSettings();
  const res = settings.outputRes.split('x');
  const w   = parseInt(res[0]) || 1920;
  const h   = parseInt(res[1]) || 1080;

  // Stagger each new window 30px down-right so they don't stack exactly
  outputWindows = outputWindows.filter(win => !win.closed);
  const idx  = outputWindows.length;
  const left = Math.max(0, Math.round((screen.width  - w) / 2) + idx * 30);
  const top  = Math.max(0, Math.round((screen.height - h) / 2) + idx * 30);

  const win = window.open(
    'output.html?session=' + SESSION_ID,
    'OverlayOutput-' + SESSION_ID + '-' + idx,
    `width=${w},height=${h},left=${left},top=${top},` +
    `resizable=yes,scrollbars=no,toolbar=no,menubar=no,location=no,status=no`
  );

  if (win) {
    outputWindows.push(win);
    updateOutputCount();
    win.addEventListener('load', () => {
      const s = getSettings();
      broadcast({ action: 'settings', settings: s, sessionSettings: buildSessionSettingsSnapshot(s) });
      if (overlayVisible) {
        // Rehydrate with the actual on-air overlay snapshot, not current edit-mode placeholder data.
        const liveOverlayData = programOverlayData || buildOverlayData();
        setTimeout(() => broadcast(buildShowMessage(liveOverlayData, s)), 200);
      }
    });
  }
}

function updateOutputCount() {
  outputWindows = outputWindows.filter(w => !w.closed);
  const btn = document.getElementById('btn-open-output');
  if (!btn) return;
  const count = outputWindows.length;
  btn.dataset.count = count > 0 ? count : '';
}

// ── WebSocket Client (server.js mode) ─────────────────────────────────────────
// Automatically connects when the app is served via http:// rather than file://.
// Lets tablets/phones on the same network control this session as a remote.
let wsRetryDelay = 5000;   // starts at 5 s; doubles on each failure, caps at 60 s

function initWebSocket() {
  if (location.protocol === 'file:') return;   // WS only available on http://

  const wsProto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = new URL(`${wsProto}//${location.host}`);
  wsUrl.searchParams.set('session', SESSION_ID);
  wsUrl.searchParams.set('role', 'control');
  const url = wsUrl.toString();
  try {
    ws = new WebSocket(url);
    ws.onopen    = () => {
      wsRetryDelay = 5000;
      onSessionSocketOpen();
      setWsIndicator('online');
      // Pull authoritative session state instead of pushing local draft state on connect,
      // then stop polling: the socket carries every change until it drops.
      stopControlStatePolling();
      pollControlSessionState();
    };
    ws.onclose   = () => {
      pendingSessionSaves.forEach(({ reject }) => reject(new Error('WebSocket disconnected before the save completed')));
      pendingSessionSaves.clear();
      ws = null;
      setWsIndicator('offline');
      startControlStatePolling();
      setTimeout(initWebSocket, wsRetryDelay);
      wsRetryDelay = Math.min(wsRetryDelay * 2, 60000);
    };
    ws.onerror   = () => setWsIndicator('error');
    ws.onmessage = e => {
      // Receive remote show/clear commands from tablet/phone
      try { handleRemoteCommand(JSON.parse(e.data)); } catch (_) {}
    };
  } catch (_) {}
}

function setWsIndicator(state) {
  const el = document.getElementById('ws-indicator');
  if (!el) return;
  el.dataset.state = state;
  const labels = {
    online:  'WebSocket connected — remote control active',
    offline: 'WebSocket server not running',
    error:   'WebSocket error',
  };
  el.title = labels[state] || '';
  el.setAttribute('aria-label', labels[state] || 'WebSocket status unavailable');
}

function applyRemoteSettingsToUi(settings, sessionSettings = null) {
  if (!settings || typeof settings !== 'object') return;
  settings = hydrateMediaSettings(settings);
  let signature = '';
  try { signature = JSON.stringify({ settings, sessionSettings }); } catch (_) { signature = ''; }
  if (signature && signature === lastRemoteSettingsSignature) return;
  if (signature) lastRemoteSettingsSignature = signature;

  if (sessionSettings?.overlayModeSettings && typeof sessionSettings.overlayModeSettings === 'object') {
    const incomingModes = sessionSettings.overlayModeSettings;
    overlayModeSettings = {
      bible: incomingModes.bible ? cloneJson(incomingModes.bible) : cloneJson(defaultOverlayModeSettings),
      speaker: incomingModes.speaker ? cloneJson(incomingModes.speaker) : cloneJson(defaultOverlayModeSettings),
      custom: incomingModes.custom ? cloneJson(incomingModes.custom) : cloneJson(defaultOverlayModeSettings),
    };
    try {
      localStorage.setItem(OVERLAY_MODE_SETTINGS_KEY_PREFIX + SESSION_ID, JSON.stringify(overlayModeSettings));
    } catch (_) {}
  }

  if (sessionSettings?.presets && typeof sessionSettings.presets === 'object') {
    overlayPresets = Array.isArray(sessionSettings.presets.overlay)
      ? cloneJson(sessionSettings.presets.overlay)
      : [];
    tickerPresets = Array.isArray(sessionSettings.presets.ticker)
      ? cloneJson(sessionSettings.presets.ticker)
      : [];
    savePresetsToStorage();
    renderPresets();
  }

  const preserveMode = currentMode;
  applyProfileSettingsToSession(settings);
  loadSettings();
  setMode(preserveMode);
  updatePreview();
  scheduleMonitorRenderSync();
}

function applyRemoteLiveStateAction(msg) {
  if (!msg || !msg.action) return;

  if (msg.action === 'settings') {
    applyRemoteSettingsToUi(msg.settings, msg.sessionSettings);
    if (Number(msg.updatedAt) > lastControlStateUpdatedAt) lastControlStateUpdatedAt = Number(msg.updatedAt);
    return;
  }

  if (msg.action === 'session-settings') {
    applyRemoteSettingsToUi(msg.settings, msg.sessionSettings);
    if (Number(msg.updatedAt) > lastControlStateUpdatedAt) lastControlStateUpdatedAt = Number(msg.updatedAt);
    return;
  }

  if (msg.action === 'show') {
    if (msg.settings) {
      msg.settings = hydrateMediaSettings(msg.settings);
      applyRemoteSettingsToUi(msg.settings, msg.sessionSettings);
    }
    programOverlayData = msg.data || programOverlayData || buildOverlayData();
    programOverlaySettings = msg.settings || getSettings();
    programOverlayLive = true;
    setOverlayStatus(true);
    updateProgramMonitor();
    return;
  }

  if (msg.action === 'clear') {
    programOverlayData = null;
    programOverlaySettings = null;
    programOverlayLive = false;
    setOverlayStatus(false);
    updateProgramMonitor();
    return;
  }

  if (msg.action === 'show-ticker') {
    programTickerData = msg.data || programTickerData || buildTickerData();
    programTickerLive = true;
    setTickerStatus(true);
    updateProgramMonitor();
    return;
  }

  if (msg.action === 'clear-ticker') {
    programTickerData = null;
    programTickerLive = false;
    setTickerStatus(false);
    updateProgramMonitor();
    return;
  }

  if (msg.action === 'media-window') {
    if (programMediaData && msg.data) programMediaData = { ...programMediaData, window: msg.data };
    updateProgramMonitor();
    return;
  }

  if (msg.action === 'show-media' || msg.action === 'clear-media') {
    programMediaLive = msg.action === 'show-media' && !!msg.data;
    programMediaData = programMediaLive ? msg.data : null;
    setTickerStatus(tickerActive);
    updateProgramMonitor();
  }
}

function handleRemoteCommand(msg) {
  if (!msg || !msg.action) return;

  if (msg.action === 'session-save-ack') {
    const pending = pendingSessionSaves.get(msg.requestId);
    if (!pending) return;
    pendingSessionSaves.delete(msg.requestId);
    if (msg.ok) {
      if (Number(msg.updatedAt) > lastControlStateUpdatedAt) {
        lastControlStateUpdatedAt = Number(msg.updatedAt);
      }
      pending.resolve(msg);
    } else {
      pending.reject(new Error(msg.message || 'the server rejected the save'));
    }
    return;
  }

  if (msg.action === 'bridge-key') {
    showBridgeKey(msg.key);
    return;
  }

  if (msg.action === 'openlp-status') {
    applyOpenLpStatus(msg);
    return;
  }

  if (msg.action === 'session-lock') {
    applySessionLock(msg);
    return;
  }

  if (msg.action === 'settings-required') {
    commitSessionSettings(getSettings(), { initializeOnly: true });
    offerSessionPin(); // nothing is saved for this session yet, so it is new
    return;
  }

  applyRemoteLiveStateAction(msg);
}

async function pollControlSessionState() {
  if (location.protocol === 'file:') return;
  try {
    const response = await fetch('/api/state?session=' + encodeURIComponent(SESSION_ID), {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) return;
    const state = await response.json();
    const updatedAt = Number(state.updatedAt || 0);
    if (!Number.isFinite(updatedAt) || updatedAt <= lastControlStateUpdatedAt) return;

    if (state.settings) {
      applyRemoteLiveStateAction({
        action: 'session-settings',
        settings: state.settings,
        sessionSettings: state.sessionSettings,
        updatedAt: state.settingsUpdatedAt || updatedAt,
      });
    }
    if (state.overlayVisible && state.show) {
      applyRemoteLiveStateAction({ action: 'show', data: state.show, settings: state.settings || getSettings() });
    } else {
      applyRemoteLiveStateAction({ action: 'clear' });
    }

    if (state.tickerVisible && state.showTicker) {
      applyRemoteLiveStateAction({ action: 'show-ticker', data: state.showTicker });
    } else {
      applyRemoteLiveStateAction({ action: 'clear-ticker' });
    }

    lastControlStateUpdatedAt = updatedAt;
  } catch (_) {}
}

function startControlStatePolling() {
  if (controlStatePollTimer) return;
  pollControlSessionState();
  controlStatePollTimer = setInterval(pollControlSessionState, 900);
}

function stopControlStatePolling() {
  clearInterval(controlStatePollTimer);
  controlStatePollTimer = null;
}

// ── Settings ──────────────────────────────────────────────────────────────────
function getSettings() {
  const chromaRadio = document.querySelector('input[name="chroma"]:checked');
  let chromaValue   = chromaRadio ? chromaRadio.value : '#0000FF';
  if (chromaValue === 'custom') {
    chromaValue = document.getElementById('custom-chroma-color').value;
  }

  const alignRadio = document.querySelector('input[name="textAlign"]:checked');
  const line1Font = document.getElementById('line1-font-select')?.value || "'Cinzel', serif";
  const line2Font = document.getElementById('line2-font-select')?.value || line1Font;
  const line1Fx = {
    fontWeight:   parseInt(document.getElementById('line1-font-weight')?.value || String(DEFAULT_TEXT_EFFECTS.line1.fontWeight), 10),
    italic:       !!document.getElementById('line1-italic')?.checked,
    fontScale:    parseFloat(document.getElementById('line1-font-scale')?.value || String(DEFAULT_TEXT_EFFECTS.line1.fontScale)),
    useCustomColor: !!document.getElementById('line1-custom-color')?.checked,
    fontColor:    document.getElementById('line1-font-color')?.value || DEFAULT_TEXT_EFFECTS.line1.fontColor,
    shadowEnabled: !!document.getElementById('line1-shadow-enabled')?.checked,
    shadowColor:  document.getElementById('line1-shadow-color')?.value || DEFAULT_TEXT_EFFECTS.line1.shadowColor,
    shadowAngle:  parseFloat(document.getElementById('line1-shadow-angle')?.value || String(DEFAULT_TEXT_EFFECTS.line1.shadowAngle)),
    shadowDepth:  parseFloat(document.getElementById('line1-shadow-depth')?.value || String(DEFAULT_TEXT_EFFECTS.line1.shadowDepth)),
    shadowBlur:   parseFloat(document.getElementById('line1-shadow-blur')?.value || String(DEFAULT_TEXT_EFFECTS.line1.shadowBlur)),
    shadowOpacity:parseFloat(document.getElementById('line1-shadow-opacity')?.value || String(DEFAULT_TEXT_EFFECTS.line1.shadowOpacity)),
    strokeEnabled: !!document.getElementById('line1-stroke-enabled')?.checked,
    strokeColor:  document.getElementById('line1-stroke-color')?.value || DEFAULT_TEXT_EFFECTS.line1.strokeColor,
    strokeWidth:  parseFloat(document.getElementById('line1-stroke-width')?.value || String(DEFAULT_TEXT_EFFECTS.line1.strokeWidth)),
  };
  const line2Fx = {
    fontWeight:   parseInt(document.getElementById('line2-font-weight')?.value || String(DEFAULT_TEXT_EFFECTS.line2.fontWeight), 10),
    italic:       !!document.getElementById('line2-italic')?.checked,
    fontScale:    parseFloat(document.getElementById('line2-font-scale')?.value || String(DEFAULT_TEXT_EFFECTS.line2.fontScale)),
    useCustomColor: !!document.getElementById('line2-custom-color')?.checked,
    fontColor:    document.getElementById('line2-font-color')?.value || DEFAULT_TEXT_EFFECTS.line2.fontColor,
    shadowEnabled: !!document.getElementById('line2-shadow-enabled')?.checked,
    shadowColor:  document.getElementById('line2-shadow-color')?.value || DEFAULT_TEXT_EFFECTS.line2.shadowColor,
    shadowAngle:  parseFloat(document.getElementById('line2-shadow-angle')?.value || String(DEFAULT_TEXT_EFFECTS.line2.shadowAngle)),
    shadowDepth:  parseFloat(document.getElementById('line2-shadow-depth')?.value || String(DEFAULT_TEXT_EFFECTS.line2.shadowDepth)),
    shadowBlur:   parseFloat(document.getElementById('line2-shadow-blur')?.value || String(DEFAULT_TEXT_EFFECTS.line2.shadowBlur)),
    shadowOpacity:parseFloat(document.getElementById('line2-shadow-opacity')?.value || String(DEFAULT_TEXT_EFFECTS.line2.shadowOpacity)),
    strokeEnabled: !!document.getElementById('line2-stroke-enabled')?.checked,
    strokeColor:  document.getElementById('line2-stroke-color')?.value || DEFAULT_TEXT_EFFECTS.line2.strokeColor,
    strokeWidth:  parseFloat(document.getElementById('line2-stroke-width')?.value || String(DEFAULT_TEXT_EFFECTS.line2.strokeWidth)),
  };

  return {
    chroma:        chromaValue,
    animation:     document.getElementById('transition-select')?.value || 'fade',
    style:         document.getElementById('style-select')?.value     || 'gradient',
    accentColor:   document.getElementById('accent-color')?.value     || '#C8A951',
    ltBgColor:     document.getElementById('lt-bg-color')?.value      || '#000000',
    ltBgOpacity:   parseFloat(document.getElementById('lt-bg-opacity')?.value || '0.88'),
    ltWidth:       parseInt(document.getElementById('lt-width')?.value || '100', 10),
    ltOffsetX:     parseFloat(document.getElementById('lt-offset-x')?.value || '0'),
    ltOffsetY:     parseFloat(document.getElementById('lt-offset-y')?.value || '0'),
    lowerThirdDirection: document.getElementById('lt-bg-direction')?.value || 'ltr',
    ltTextLeftPadding: parseInt(document.getElementById('lt-text-left-padding')?.value || '28', 10),
    line2AutoLines: !!document.getElementById('line2-auto-lines')?.checked,
    line2Multiline: !!document.getElementById('line2-multiline')?.checked,
    line2MaxLines: parseInt(document.getElementById('line2-max-lines')?.value || '2', 10),
    position:      document.getElementById('position-select')?.value  || 'lower',
    font:          line1Font, // legacy compatibility for templates/saved presets
    line1Font,
    line2Font,
    outputRes:     document.getElementById('output-res')?.value       || '1920x1080',
    textAlign:     alignRadio ? alignRadio.value                      : 'left',
    ltMinHeight:   parseInt(document.getElementById('lt-min-height')?.value || '0'),
    logoDataUrl:   getCurrentLogoDataUrl(),
    lowerThirdLogoEnabled: document.getElementById('lower-third-logo-enabled')?.checked !== false,
    logoPosition:  document.getElementById('logo-position')?.value    || 'left',
    logoSize:      parseInt(document.getElementById('logo-size')?.value || '110'),
    outputLogoEnabled: !!document.getElementById('output-logo-enabled')?.checked,
    outputLogoPosition: document.getElementById('output-logo-position')?.value || 'top-right',
    outputLogoSize: parseInt(document.getElementById('output-logo-size')?.value || '140', 10),
    textEffects:   { line1: line1Fx, line2: line2Fx },
    customTemplate: {
      enabled: document.getElementById('use-custom-template')?.checked || false,
      html:    document.getElementById('template-html')?.value         || '',
      css:     document.getElementById('template-css')?.value          || '',
    },
    showSessionWatermark: document.getElementById('show-session-watermark')?.checked || false,
    includeTickerInAtemPng: false,
  };
}

function onSettingsChange() {
  syncOverlayStylePicker();
  updateLowerThirdDirectionState();
  updateLine2AutoLinesState();
  updatePreview();
  const settings = getSettings();
  persistSettings(settings);
  commitSessionSettings(settings);
  if (!overlayVisible && !tickerActive) {
    broadcast({ action: 'settings', settings, sessionSettings: buildSessionSettingsSnapshot(settings) });
  } else if (overlayVisible && programOverlayData && programOverlayData.type === currentMode) {
    programOverlaySettings = settings;
    updateProgramMonitor();
    broadcast({ action: 'settings', settings, sessionSettings: buildSessionSettingsSnapshot(settings) });
  }
  // Toggle transparent-mode helper note
  const note = document.getElementById('chroma-transparent-note');
  if (note) note.style.display = (settings.chroma === 'transparent') ? '' : 'none';
}

function syncCurrentStateToOutputs() {
  const settings = getSettings();
  if (!overlayVisible && !tickerActive) {
    broadcast({ action: 'settings', settings, sessionSettings: buildSessionSettingsSnapshot(settings) });
  }
  if (tickerActive) {
    broadcast({ action: 'show-ticker', data: buildTickerData() });
  } else {
    broadcast({ action: 'clear-ticker' });
  }
  if (overlayVisible) {
    // Keep output aligned to what is actually live in PGM.
    const liveOverlayData = programOverlayData || buildOverlayData();
    broadcast(buildShowMessage(liveOverlayData, settings));
  } else {
    broadcast({ action: 'clear' });
  }
}

function onCustomChromaChange() {
  const customRadio = document.querySelector('input[name="chroma"][value="custom"]');
  if (customRadio) customRadio.checked = true;
  onSettingsChange();
}

function persistSettings(settings) {
  try {
    const mode = getOverlayStyleModeForEditing();
    if (isOverlayMode(mode)) {
      overlayModeSettings[mode] = pickModeDependentSettings(settings);
      activeOverlaySettingsMode = mode;
      localStorage.setItem(
        OVERLAY_MODE_SETTINGS_KEY_PREFIX + SESSION_ID,
        JSON.stringify(overlayModeSettings)
      );
    }

    const small = { ...settings, logoDataUrl: null };
    MODE_DEPENDENT_SETTING_KEYS.forEach((k) => { delete small[k]; });
    localStorage.setItem('overlaySettings-' + SESSION_ID, JSON.stringify(small));

    // Keep custom template global so it survives new sessions/tabs.
    if (settings.customTemplate && (settings.customTemplate.html || settings.customTemplate.css)) {
      localStorage.setItem(GLOBAL_TEMPLATE_KEY, JSON.stringify(settings.customTemplate));
    }
    if (settings.logoDataUrl) localStorage.setItem('overlayLogo-'  + SESSION_ID, settings.logoDataUrl);
  } catch (_) {}
}

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem('overlaySettings-' + SESSION_ID) || '{}');
    const globalTemplate = JSON.parse(localStorage.getItem(GLOBAL_TEMPLATE_KEY) || 'null');

    if (saved.chroma) {
      const standardRadio = document.querySelector(`input[name="chroma"][value="${saved.chroma}"]`);
      if (standardRadio) {
        standardRadio.checked = true;
      } else {
        document.querySelector('input[name="chroma"][value="custom"]').checked = true;
        document.getElementById('custom-chroma-color').value = saved.chroma;
      }
    }

    if (saved.animation) {
      const el = document.getElementById('transition-select');
      if (el) el.value = saved.animation;
    }
    if (saved.outputRes)    document.getElementById('output-res').value      = saved.outputRes;
    if (saved.logoPosition) document.getElementById('logo-position').value   = saved.logoPosition;
    if (saved.lowerThirdLogoEnabled !== undefined) {
      const el = document.getElementById('lower-third-logo-enabled');
      if (el) el.checked = saved.lowerThirdLogoEnabled !== false;
    }
    if (saved.outputLogoPosition) {
      const el = document.getElementById('output-logo-position');
      if (el) el.value = saved.outputLogoPosition;
    }
    if (saved.outputLogoEnabled !== undefined) {
      const el = document.getElementById('output-logo-enabled');
      if (el) el.checked = !!saved.outputLogoEnabled;
    }

    if (saved.logoSize !== undefined) {
      const el = document.getElementById('logo-size');
      if (el) { el.value = saved.logoSize; document.getElementById('logo-size-val').textContent = saved.logoSize + 'px'; }
    }
    if (saved.ltOffsetX !== undefined) {
      const el = document.getElementById('lt-offset-x');
      if (el) el.value = saved.ltOffsetX;
    }
    if (saved.ltOffsetY !== undefined) {
      const el = document.getElementById('lt-offset-y');
      if (el) el.value = saved.ltOffsetY;
    }
    if (saved.lowerThirdDirection) {
      const el = document.getElementById('lt-bg-direction');
      if (el) el.value = saved.lowerThirdDirection;
    }
    if (saved.ltTextLeftPadding !== undefined) {
      const el = document.getElementById('lt-text-left-padding');
      if (el) el.value = saved.ltTextLeftPadding;
    }
    if (saved.outputLogoSize !== undefined) {
      const el = document.getElementById('output-logo-size');
      if (el) { el.value = saved.outputLogoSize; onOutputLogoSizeInput(); }
    }
    if (saved.ltMinHeight !== undefined) {
      const el = document.getElementById('lt-min-height');
      if (el) el.value = saved.ltMinHeight;
    }

    // Restore custom template
    const templateToRestore = saved.customTemplate || globalTemplate;
    if (templateToRestore) {
      const enableEl = document.getElementById('use-custom-template');
      const htmlEl   = document.getElementById('template-html');
      const cssEl    = document.getElementById('template-css');
      if (enableEl && templateToRestore.enabled !== undefined) enableEl.checked = templateToRestore.enabled;
      if (htmlEl   && templateToRestore.html    !== undefined) htmlEl.value    = templateToRestore.html;
      if (cssEl    && templateToRestore.css     !== undefined) cssEl.value     = templateToRestore.css;
    }

    // Restore watermark toggle
    if (saved.showSessionWatermark !== undefined) {
      const el = document.getElementById('show-session-watermark');
      if (el) el.checked = saved.showSessionWatermark;
    }
    // Restore transparent note visibility after chroma is restored
    const restoredChroma = document.querySelector('input[name="chroma"]:checked')?.value;
    const chromaNote = document.getElementById('chroma-transparent-note');
    if (chromaNote) chromaNote.style.display = (restoredChroma === 'transparent') ? '' : 'none';

    const savedLogo = localStorage.getItem('overlayLogo-' + SESSION_ID);
    if (savedLogo) {
      logoDataUrl = savedLogo;
      restoreLogoUI(savedLogo);
      // Logos saved before padding was trimmed: trim them now.
      trimLogoPadding(savedLogo).then(trimmed => {
        if (trimmed === savedLogo || logoDataUrl !== savedLogo) return;
        logoDataUrl = trimmed;
        try { localStorage.setItem('overlayLogo-' + SESSION_ID, trimmed); } catch (_) {}
        restoreLogoUI(trimmed);
        onSettingsChange();
      });
    }

    const storedModeSettings = JSON.parse(localStorage.getItem(OVERLAY_MODE_SETTINGS_KEY_PREFIX + SESSION_ID) || 'null');
    const fallbackModeSettings = pickModeDependentSettings(saved);

    overlayModeSettings = {
      bible: storedModeSettings?.bible
        ? { ...defaultOverlayModeSettings, ...storedModeSettings.bible }
        : { ...defaultOverlayModeSettings, ...fallbackModeSettings },
      speaker: storedModeSettings?.speaker
        ? { ...defaultOverlayModeSettings, ...storedModeSettings.speaker }
        : { ...defaultOverlayModeSettings, ...fallbackModeSettings },
      custom: storedModeSettings?.custom
        ? { ...defaultOverlayModeSettings, ...storedModeSettings.custom }
        : { ...defaultOverlayModeSettings, ...fallbackModeSettings },
    };

    activeOverlaySettingsMode = 'bible';
    applyModeDependentSettingsToUi('bible');

  } catch (_) {}
  updateTextEffectLabels();
  onLtBgOpacityInput();
  onLtWidthInput();
  onLtOffsetInput();
  onLtMinHeightInput();
  onLtTextLeftPaddingInput();
  onLine2MaxLinesInput();
  onTickerSizeInput();
  onOutputLogoSizeInput();
  updateLowerThirdDirectionState();
  updateLine2AutoLinesState();
  updateTransitionButtonLabel();
}

// ── Slider label helpers ──────────────────────────────────────────────────────
function onLogoSizeInput() {
  const v = document.getElementById('logo-size')?.value;
  const label = document.getElementById('logo-size-val');
  if (label && v !== undefined) label.textContent = v + 'px';
}

function onOutputLogoSizeInput() {
  const v = document.getElementById('output-logo-size')?.value;
  const a = document.getElementById('output-logo-size-val');
  const b = document.getElementById('output-logo-size-display');
  if (a && v !== undefined) a.textContent = v + 'px';
  if (b && v !== undefined) b.textContent = v + 'px';
}

function onLtMinHeightInput() {
  const v = parseInt(document.getElementById('lt-min-height')?.value || '0');
  const label = document.getElementById('lt-min-height-val');
  const display = document.getElementById('lt-min-height-display');
  const text = v > 0 ? v + 'px' : 'auto';
  if (label) label.textContent = text;
  if (display) display.textContent = text;
}

function setTextEffectsUI(textEffects) {
  const l1 = { ...DEFAULT_TEXT_EFFECTS.line1, ...(textEffects?.line1 || {}) };
  const l2 = { ...DEFAULT_TEXT_EFFECTS.line2, ...(textEffects?.line2 || {}) };
  if (typeof l1.strokeEnabled === 'undefined') l1.strokeEnabled = (parseFloat(l1.strokeWidth) || 0) > 0;
  if (typeof l2.strokeEnabled === 'undefined') l2.strokeEnabled = (parseFloat(l2.strokeWidth) || 0) > 0;
  if (typeof l1.shadowEnabled === 'undefined') l1.shadowEnabled = true;
  if (typeof l2.shadowEnabled === 'undefined') l2.shadowEnabled = true;
  populateFontWeightSelect('line1', l1.fontWeight);
  populateFontWeightSelect('line2', l2.fontWeight);

  const map = [
    ['line1-font-weight', l1.fontWeight],
    ['line1-italic', !!l1.italic],
    ['line1-font-scale', l1.fontScale],
    ['line1-custom-color', !!l1.useCustomColor],
    ['line1-font-color', l1.fontColor],
    ['line1-shadow-enabled', !!l1.shadowEnabled],
    ['line1-shadow-color', l1.shadowColor],
    ['line1-shadow-angle', l1.shadowAngle],
    ['line1-shadow-depth', l1.shadowDepth],
    ['line1-shadow-blur', l1.shadowBlur],
    ['line1-shadow-opacity', l1.shadowOpacity],
    ['line1-stroke-enabled', !!l1.strokeEnabled],
    ['line1-stroke-color', l1.strokeColor],
    ['line1-stroke-width', l1.strokeWidth],
    ['line2-font-weight', l2.fontWeight],
    ['line2-italic', !!l2.italic],
    ['line2-font-scale', l2.fontScale],
    ['line2-custom-color', !!l2.useCustomColor],
    ['line2-font-color', l2.fontColor],
    ['line2-shadow-enabled', !!l2.shadowEnabled],
    ['line2-shadow-color', l2.shadowColor],
    ['line2-shadow-angle', l2.shadowAngle],
    ['line2-shadow-depth', l2.shadowDepth],
    ['line2-shadow-blur', l2.shadowBlur],
    ['line2-shadow-opacity', l2.shadowOpacity],
    ['line2-stroke-enabled', !!l2.strokeEnabled],
    ['line2-stroke-color', l2.strokeColor],
    ['line2-stroke-width', l2.strokeWidth],
  ];
  map.forEach(([id, value]) => {
    const el = document.getElementById(id);
    if (!el || value === undefined || value === null) return;
    if (el.type === 'checkbox') {
      el.checked = !!value;
    } else {
      el.value = String(value);
    }
  });
  updateTextFxSectionState('line1', 'stroke');
  updateTextFxSectionState('line1', 'shadow');
  updateTextFxSectionState('line2', 'stroke');
  updateTextFxSectionState('line2', 'shadow');
}

function updateTextEffectLabels() {
  const defs = [
    ['line1-font-scale', 'line1-font-scale-val', '×'],
    ['line1-shadow-angle', 'line1-shadow-angle-val', '°'],
    ['line1-shadow-depth', 'line1-shadow-depth-val', 'px'],
    ['line1-shadow-blur', 'line1-shadow-blur-val', 'px'],
    ['line1-shadow-opacity', 'line1-shadow-opacity-val', ''],
    ['line1-stroke-width', 'line1-stroke-width-val', 'px'],
    ['line2-font-scale', 'line2-font-scale-val', '×'],
    ['line2-shadow-angle', 'line2-shadow-angle-val', '°'],
    ['line2-shadow-depth', 'line2-shadow-depth-val', 'px'],
    ['line2-shadow-blur', 'line2-shadow-blur-val', 'px'],
    ['line2-shadow-opacity', 'line2-shadow-opacity-val', ''],
    ['line2-stroke-width', 'line2-stroke-width-val', 'px'],
  ];
  defs.forEach(([inputId, labelId, suffix]) => {
    const input = document.getElementById(inputId);
    const label = document.getElementById(labelId);
    if (input && label) label.textContent = `${input.value}${suffix}`;
  });
}

function onTextFxRangeInput(inputId, labelId, suffix = '') {
  const input = document.getElementById(inputId);
  const label = document.getElementById(labelId);
  if (input && label) label.textContent = `${input.value}${suffix}`;
  onSettingsChange();
}

// ── Custom Template Examples ──────────────────────────────────────────────────
// Template variables: {{line1}} {{line2}} {{accentColor}} {{font}} {{line1Font}} {{line2Font}}
//                     {{logoUrl}} (logo data-URL)

const TEMPLATE_EXAMPLES = {

  // ── 1. Classic Dark ─────────────────────────────────────────────────────────
  'classic': {
    html: `<div class="t-classic">
  <div class="t-classic-accent"></div>
  <div class="t-classic-text">
    <div class="t-classic-line1">{{line1}}</div>
    <div class="t-classic-line2">{{line2}}</div>
  </div>
</div>`,
    css: `.t-classic {
  display: flex;
  align-items: stretch;
  background: rgba(0,0,0,.88);
  border-radius: 3px;
  overflow: hidden;
  box-shadow: 0 4px 32px rgba(0,0,0,.6);
  font-family: {{font}};
}
.t-classic-accent { width: 8px; background: {{accentColor}}; flex-shrink: 0; }
.t-classic-text { display: flex; flex-direction: column; justify-content: center; padding: 18px 28px; gap: 4px; }
.t-classic-line1 { font-size: 52px; font-weight: 700; color: #fff; line-height: 1.15; }
.t-classic-line2 { font-size: 34px; font-weight: 400; color: rgba(255,255,255,.75); }`,
  },

  // ── 2. Logo + Dark Bar ───────────────────────────────────────────────────────
  // Requires a logo to be loaded (uses {{logoUrl}}).
  'logo-bar': {
    html: `<div class="t-lb">
  <div class="t-lb-logo-col">
    <img src="{{logoUrl}}" class="t-lb-logo" alt="" />
  </div>
  <div class="t-lb-rule" style="background:{{accentColor}}"></div>
  <div class="t-lb-text" style="font-family:{{font}}">
    <div class="t-lb-line1">{{line1}}</div>
    <div class="t-lb-line2">{{line2}}</div>
  </div>
</div>`,
    css: `.t-lb {
  display: flex;
  align-items: stretch;
  background: rgba(0,0,0,.88);
  border-radius: 3px;
  overflow: hidden;
  box-shadow: 0 4px 32px rgba(0,0,0,.6);
  min-height: 110px;
}
.t-lb-logo-col {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px 18px;
  background: rgba(0,0,0,.3);
  flex-shrink: 0;
}
.t-lb-logo { max-height: 80px; max-width: 160px; object-fit: contain; display: block; }
.t-lb-rule { width: 4px; background: {{accentColor}}; flex-shrink: 0; }
.t-lb-text { display: flex; flex-direction: column; justify-content: center; padding: 16px 24px; gap: 4px; flex: 1; }
.t-lb-line1 { font-size: 52px; font-weight: 700; color: #fff; line-height: 1.15; }
.t-lb-line2 { font-size: 34px; font-weight: 400; color: rgba(255,255,255,.75); }`,
  },

  // ── 3. Minimal Light ─────────────────────────────────────────────────────────
  'light': {
    html: `<div class="t-light">
  <div class="t-light-rule" style="background:{{accentColor}}"></div>
  <div class="t-light-body" style="font-family:{{font}}">
    <div class="t-light-line1">{{line1}}</div>
    <div class="t-light-line2">{{line2}}</div>
  </div>
</div>`,
    css: `.t-light {
  display: flex;
  align-items: stretch;
  background: rgba(255,255,255,.93);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border-radius: 3px;
  overflow: hidden;
  box-shadow: 0 4px 24px rgba(0,0,0,.4);
}
.t-light-rule { width: 8px; background: {{accentColor}}; flex-shrink: 0; }
.t-light-body { display: flex; flex-direction: column; justify-content: center; padding: 16px 28px; gap: 4px; }
.t-light-line1 { font-size: 52px; font-weight: 700; color: #111; line-height: 1.15; }
.t-light-line2 { font-size: 34px; font-weight: 400; color: rgba(0,0,0,.6); }`,
  },

  // ── 4. Scripture Scroll ──────────────────────────────────────────────────────
  'scroll': {
    html: `<div class="t-scroll">
  <div class="t-scroll-rule" style="background:{{accentColor}}"></div>
  <div class="t-scroll-body" style="font-family:{{font}}">
    <div class="t-scroll-line1">{{line1}}</div>
    <div class="t-scroll-sep" style="background:{{accentColor}}"></div>
    <div class="t-scroll-line2">{{line2}}</div>
  </div>
  <div class="t-scroll-rule" style="background:{{accentColor}}"></div>
</div>`,
    css: `.t-scroll {
  display: flex;
  flex-direction: column;
  background: rgba(10,8,6,.9);
  border-radius: 2px;
  overflow: hidden;
  box-shadow: 0 4px 32px rgba(0,0,0,.7);
}
.t-scroll-rule { height: 3px; flex-shrink: 0; }
.t-scroll-body { padding: 18px 48px; display: flex; flex-direction: column; align-items: center; gap: 8px; }
.t-scroll-line1 { font-size: 52px; font-weight: 600; color: #fff; text-align: center; line-height: 1.15; letter-spacing: .02em; }
.t-scroll-sep   { width: 60px; height: 1px; }
.t-scroll-line2 { font-size: 28px; font-weight: 300; color: rgba(255,255,255,.75); text-align: center; letter-spacing: .08em; text-transform: uppercase; }`,
  },

};

function loadTemplate(name) {
  const tmpl = TEMPLATE_EXAMPLES[name] || TEMPLATE_EXAMPLES['classic'];
  const htmlEl = document.getElementById('template-html');
  const cssEl  = document.getElementById('template-css');
  if (htmlEl) htmlEl.value = tmpl.html;
  if (cssEl)  cssEl.value  = tmpl.css;
  onSettingsChange();
}

// Keep old name as alias so any saved references still work
function resetTemplate() { loadTemplate('classic'); }

function renderTemplatePresets() {
  const sel = document.getElementById('template-preset-select');
  if (!sel) return;
  sel.innerHTML = '';

  if (!templatePresets.length) {
    const empty = document.createElement('option');
    empty.value = '';
    empty.textContent = 'No template presets yet';
    sel.appendChild(empty);
    return;
  }

  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Select template preset...';
  sel.appendChild(placeholder);

  templatePresets.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.label;
    sel.appendChild(opt);
  });
}

function saveTemplatePreset() {
  const html = document.getElementById('template-html')?.value || '';
  const css  = document.getElementById('template-css')?.value || '';
  const enabled = !!document.getElementById('use-custom-template')?.checked;
  if (!html.trim() && !css.trim()) {
    alert('Template is empty. Add HTML or CSS before saving.');
    return;
  }

  const label = prompt('Template preset name:', 'Custom Template');
  if (label === null || !label.trim()) return;

  templatePresets.push({
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
    label: label.trim(),
    template: { html, css, enabled },
  });

  savePresetsToStorage();
  renderTemplatePresets();
  onSettingsChange();
}

function loadSelectedTemplatePreset() {
  const id = document.getElementById('template-preset-select')?.value;
  if (!id) return;
  const preset = templatePresets.find(p => p.id === id);
  if (!preset || !preset.template) return;

  const enableEl = document.getElementById('use-custom-template');
  const htmlEl   = document.getElementById('template-html');
  const cssEl    = document.getElementById('template-css');
  if (enableEl) enableEl.checked = !!preset.template.enabled;
  if (htmlEl)   htmlEl.value = preset.template.html || '';
  if (cssEl)    cssEl.value  = preset.template.css || '';
  onSettingsChange();
}

function deleteSelectedTemplatePreset() {
  const sel = document.getElementById('template-preset-select');
  const id = sel?.value;
  if (!id) return;
  templatePresets = templatePresets.filter(p => p.id !== id);
  savePresetsToStorage();
  renderTemplatePresets();
}

// ── Logo ──────────────────────────────────────────────────────────────────────
function onLogoChange() {
  const file = document.getElementById('logo-file').files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async e => {
    logoDataUrl = await trimLogoPadding(e.target.result);
    try { localStorage.setItem('overlayLogo-' + SESSION_ID, logoDataUrl); } catch (_) {}
    restoreLogoUI(logoDataUrl, file.name);
    onSettingsChange();
  };
  reader.readAsDataURL(file);
}

// Crop a logo's transparent border, so the Size sliders size the artwork itself
// (a 2000px canvas with the mark in the middle 40% otherwise shows at 40% of the size).
// Very large logos are scaled down too. SVGs and logos with nothing to crop are kept as they are.
const LOGO_MAX_PX = 1200;
function trimLogoPadding(dataUrl) {
  if (!/^data:image\/(png|webp|gif|avif)/i.test(dataUrl || '')) return Promise.resolve(dataUrl);
  return new Promise(resolve => {
    const img = new Image();
    img.onerror = () => resolve(dataUrl);
    img.onload = () => {
      try {
        const w = img.naturalWidth, h = img.naturalHeight;
        const c = document.createElement('canvas');
        c.width = w; c.height = h;
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(img, 0, 0);
        const a = ctx.getImageData(0, 0, w, h).data;
        let top = h, left = w, right = -1, bottom = -1;
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            if (a[(y * w + x) * 4 + 3] > 8) { // ignore near-invisible specks
              if (x < left) left = x;
              if (x > right) right = x;
              if (y < top) top = y;
              bottom = y;
            }
          }
        }
        if (right < 0) return resolve(dataUrl); // fully transparent: leave it
        const cw = right - left + 1, ch = bottom - top + 1;
        const scale = Math.min(1, LOGO_MAX_PX / Math.max(cw, ch));
        if (cw === w && ch === h && scale === 1) return resolve(dataUrl);
        const out = document.createElement('canvas');
        out.width = Math.max(1, Math.round(cw * scale));
        out.height = Math.max(1, Math.round(ch * scale));
        const octx = out.getContext('2d');
        octx.imageSmoothingQuality = 'high';
        octx.drawImage(c, left, top, cw, ch, 0, 0, out.width, out.height);
        resolve(out.toDataURL('image/png'));
      } catch (_) {
        resolve(dataUrl);
      }
    };
    img.src = dataUrl;
  });
}

function restoreLogoUI(dataUrl, fileName) {
  document.getElementById('logo-name').textContent     = fileName || 'Custom logo loaded';
  document.getElementById('logo-clear').style.display  = '';
  document.getElementById('logo-controls').style.display = '';
  document.getElementById('logo-preview').src          = dataUrl;
}

function clearLogo() {
  logoDataUrl = null;
  document.getElementById('logo-file').value           = '';
  document.getElementById('logo-name').textContent     = 'No logo selected';
  document.getElementById('logo-clear').style.display  = 'none';
  document.getElementById('logo-controls').style.display = 'none';
  document.getElementById('logo-preview').src          = '';
  try { localStorage.removeItem('overlayLogo-' + SESSION_ID); } catch (_) {}
  onSettingsChange();
}

// ── Keyboard Shortcuts ────────────────────────────────────────────────────────
function bindKeyboard() {
  document.addEventListener('keydown', e => {
    // The session, preset and PIN dialogs handle their own keys; no shortcut may act behind them.
    if (document.querySelector('.session-modal.open')) return;
    const openModal = getOpenGuideModal();
    if (openModal) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeGuideModal();
      } else if (e.key === 'Tab') {
        const focusable = Array.from(openModal.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
          .filter((el) => !el.disabled && el.getClientRects().length);
        if (focusable.length) {
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      }
      return;
    }

    const tag = document.activeElement.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
      if (document.activeElement.type === 'checkbox' && nudgeMediaWindow(e)) {
        e.preventDefault();
        return;
      }
      if (e.key === 'Enter' && document.activeElement.type === 'text') {
        const id = document.activeElement.id;
        if (id === 'verse-ref' || id === 'speaker-name' || id === 'speaker-title' || id === 'custom-text') {
          e.preventDefault();
          sendShow();
        }
      }
      return;
    }

    if (!e.defaultPrevented && nudgeMediaWindow(e)) {
      e.preventDefault();
      return;
    }

    switch (e.key) {
      case 'Enter':   e.preventDefault(); sendShow();                break;
      case 'Escape':  e.preventDefault(); sendClear();               break;
      case 'b': case 'B': setMode('bible');                          break;
      case 's': case 'S': setMode('speaker');                        break;
      case 'c': case 'C': setMode('custom');                         break;
      case 't': case 'T': setMode('ticker');                         break;
      case 'm': case 'M': setMode('media');                          break;
      case 'l': case 'L': setMode('lyrics');                         break;
      case 'PageDown':    if (currentMode === 'media') { e.preventDefault(); stepMedia(1); }  break;
      case 'PageUp':      if (currentMode === 'media') { e.preventDefault(); stepMedia(-1); } break;
      case 'o': case 'O': openOutputWindow();                        break;
      case ',':           toggleSettingsPanel();                     break;
      case 'h': case 'H': openUserGuide();                           break;
    }
  });
}

// ── Contact ─
// The credit link opens WhatsApp with a message that says where it came from.
document.getElementById('contact-whatsapp')?.addEventListener('click', (e) => {
  e.currentTarget.href = 'https://wa.me/919731742722?text=' + encodeURIComponent(
    `Hi Jabez, I'm writing from the Overlay control page (${location.origin}/).\nSession: ${SESSION_ID || 'not opened yet'}\nMy name: \nChurch or organisation: \n`);
});
