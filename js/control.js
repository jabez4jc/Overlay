/**
 * control.js — starts the control page: tabs, theme, dialogs, guide and keyboard.
 * The rest of the page is in the other control-*.js files and monitor-stage.js,
 * which load first and share this scope.
 */

const MODES = { bible: 'Bible Reference', speaker: 'Speaker', custom: 'Custom', ticker: 'Ticker', media: 'Media', lyrics: 'Lyrics' };
const MODE_KEYS = { b: 'bible', s: 'speaker', c: 'custom', t: 'ticker', m: 'media', l: 'lyrics' };
const ENTER_TAKES_TO_AIR = new Set(['verse-ref', 'speaker-name', 'speaker-title', 'ticker-label']);

let currentMode = 'bible';

const $ = (id) => document.getElementById(id);
const cloneJson = (value) => JSON.parse(JSON.stringify(value));

function parseJson(text) {
  try { return JSON.parse(text); } catch (_) { return null; }
}

// ── Tabs ──────────────────────────────────────────────────

function setMode(mode) {
  if (mode !== currentMode) {
    overlayModeSettings[styleMode] = pickModeDependentSettings(getSettings());
    currentMode = mode;
    if (isOverlayMode(mode)) showModeStyle(mode);
  }
  Object.keys(MODES).forEach((name) => {
    const active = name === mode;
    const tab = $(`tab-${name}`);
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    $(`panel-${name}`).hidden = !active;
  });
  $('bench').dataset.mode = mode;
  $('panel-key-window').hidden = mode !== 'media' && mode !== 'lyrics';
  document.querySelector('.presets-section').hidden = !TAB_FIELDS[mode];
  $('settings-scope-mode').textContent = MODES[getOverlayStyleModeForEditing()];
  renderPresets();
  updatePreview();
  renderAir();
}

function initTabs() {
  document.querySelectorAll('[role="tablist"]').forEach((list) => {
    list.addEventListener('keydown', (event) => {
      const tabs = [...list.querySelectorAll('[role="tab"]')];
      const at = tabs.indexOf(event.target);
      if (at < 0 || event.altKey || event.ctrlKey || event.metaKey) return;
      const next = {
        ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: -1,
      }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      const tab = tabs.at(next % tabs.length);
      tab.click();
      tab.focus();
    });
  });
}

function onTransitionChange() {
  onSettingsChange();
}

// ── Theme ─────────────────────────────────────────────────

function showControlTheme(theme) {
  document.documentElement.dataset.controlTheme = theme;
  const other = theme === 'light' ? 'Dark' : 'Light';
  $('btn-theme-toggle').querySelector('.btn-theme-label').textContent = `${other} Theme`;
  $('btn-theme-toggle').setAttribute('aria-label', `Switch to the ${other} Theme`);
  $('theme-color').content = getComputedStyle(document.documentElement).getPropertyValue('--surface').trim();
}

function toggleControlTheme() {
  const theme = document.documentElement.dataset.controlTheme === 'light' ? 'dark' : 'light';
  writeLocal('overlayControlTheme', theme);
  showControlTheme(theme);
}

function initControlTheme() {
  showControlTheme(document.documentElement.dataset.controlTheme);
  // Another tab changed it.
  addEventListener('storage', ({ key, newValue }) => {
    if (key === 'overlayControlTheme') showControlTheme(newValue === 'light' ? 'light' : 'dark');
  });
}

// What gets the focus must not end up behind the bars or the monitors.
function initScrollPadding() {
  const deck = document.querySelector('.deck-wrap');
  const take = document.querySelector('.take');
  const update = () => {
    const top = getComputedStyle(deck).position === 'sticky' ? deck.offsetHeight : 0;
    const bottom = getComputedStyle(take).position === 'fixed' ? take.offsetHeight : 0;
    document.documentElement.style.scrollPadding = `${document.querySelector('.topbar').offsetHeight + top + 12}px 0 ${bottom + 12}px`;
  };
  const sizes = new ResizeObserver(update);
  [deck, take].forEach((el) => sizes.observe(el));
  addEventListener('resize', update);
}

// ── Dialogs ───────────────────────────────────────────────

const requiredDialogs = new WeakSet(); // stay open until they are answered

function openDialog(dialog, { required = false } = {}) {
  if (required) {
    requiredDialogs.add(dialog);
    dialog.setAttribute('closedby', 'none');
  }
  dialog.returnValue = '';
  if (dialog.open) return;
  if (!keyboardFocus()) document.activeElement?.blur(); // the browser gives the focus back on closing
  dialog.showModal();
}

function closeDialog(dialog, value = '') {
  requiredDialogs.delete(dialog);
  dialog.removeAttribute('closedby');
  if (dialog.open) dialog.close(value);
}

// Enter takes to air unless the keyboard is on a button (see onShortcut). So what closes or goes
// away hands the focus on only to the keyboard. After a mouse click nothing has the focus.
function keyboardFocus() {
  return document.activeElement?.matches(':focus-visible') ? document.activeElement : null;
}

function passFocus(target, clickEvent) {
  if (!clickEvent.detail) target.focus();
}

function initDialogs() {
  document.querySelectorAll('dialog').forEach((dialog) => {
    const isRequired = () => requiredDialogs.has(dialog);
    dialog.addEventListener('keydown', (event) => { if (event.key === 'Escape' && isRequired()) event.preventDefault(); });
    dialog.addEventListener('cancel', (event) => { if (isRequired()) event.preventDefault(); });
    dialog.addEventListener('close', () => { if (isRequired()) dialog.showModal(); }); // a browser that closed it anyway

    if (!dialog.matches('.guide-modal, #preset-modal')) return;
    const isOutside = ({ target, clientX, clientY }) => {
      const { left, right, top, bottom } = dialog.getBoundingClientRect();
      return target === dialog && (clientX < left || clientX > right || clientY < top || clientY > bottom);
    };
    let startedOutside = false; // selecting text can end outside; that must not close the dialog
    dialog.addEventListener('pointerdown', (event) => { startedOutside = isOutside(event); });
    dialog.addEventListener('click', (event) => { if (startedOutside && isOutside(event)) closeDialog(dialog); });
  });
  document.querySelectorAll('.guide-modal').forEach((dialog) => {
    dialog.addEventListener('close', () => {
      if (dialog.id === 'whats-new-modal' && dialog.returnValue !== 'later') markWhatsNewSeen();
      setTimeout(showPendingPinOffer);
    });
  });
  $('topbar-menu').addEventListener('click', ({ target }) => {
    if (target.closest('button') && isMenuOpen()) $('topbar-menu').hidePopover();
  });
}

function isMenuOpen() {
  try { return $('topbar-menu').matches(':popover-open'); } catch (_) { return false; }
}

function getOpenGuideModal() {
  return document.querySelector('.guide-modal[open]');
}

function openGuideModal(id) {
  if (getOpenGuideModal()?.id !== id) closeGuideModal(); // What's New has a button for the guide
  openDialog($(id));
  return $(id);
}

// `markSeen: false`: What's New had to make room and shows again next time.
function closeGuideModal({ markSeen = true } = {}) {
  const dialog = getOpenGuideModal();
  if (dialog) closeDialog(dialog, markSeen ? '' : 'later');
}

function openUserGuide() {
  const guide = openGuideModal('user-guide-modal');
  guide.querySelector('.guide-body').scrollTop = 0;
  markGuideTopic(guide.querySelector('.guide-nav-item'));
}

function markGuideTopic(button) {
  document.querySelectorAll('.guide-nav-item').forEach((item) => {
    item.classList.toggle('active', item === button);
    if (item === button) item.setAttribute('aria-current', 'true');
    else item.removeAttribute('aria-current');
  });
}

function navigateUserGuide(sectionId, button) {
  markGuideTopic(button);
  const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  $(sectionId).scrollIntoView({ behavior, block: 'start' });
}

// ── Links ─────────────────────────────────────────────────

const copyTimers = new WeakMap();

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text); // only on https and localhost
  } catch (_) {
    const focusBefore = keyboardFocus();
    const field = document.createElement('textarea');
    field.value = text;
    field.className = 'visually-hidden';
    document.body.append(field);
    field.select();
    const copied = document.execCommand('copy');
    field.remove();
    focusBefore?.focus();
    if (!copied) {
      prompt('Copy this text:', text);
      return;
    }
  }
  const showCopied = (copied) => {
    button.classList.toggle('copied', copied);
    button.querySelector('use')?.setAttribute('href', copied ? '#i-check' : '#i-copy');
    $('announcer').textContent = copied ? 'Copied' : '';
  };
  clearTimeout(copyTimers.get(button));
  showCopied(true);
  copyTimers.set(button, setTimeout(showCopied, 1600, false));
}

function copyOutputLink(button) {
  copyText(outputUrl(), button);
}

function openNewSession() {
  open(`${location.pathname}?new`, '_blank');
}

// The credit link opens WhatsApp with a message that says where it came from.
function initContactLink() {
  $('contact-whatsapp').addEventListener('click', ({ currentTarget }) => {
    currentTarget.href = `https://wa.me/919731742722?text=${encodeURIComponent(
      `Hi Jabez, I'm writing from the Overlay control page (${location.origin}/).\nSession: ${SESSION_ID || 'not opened yet'}\nMy name: \nChurch or organisation: \n`,
    )}`;
  });
}

// ── Keyboard ──────────────────────────────────────────────

function onShortcut(event) {
  const { key, target } = event;
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey) return;
  if (document.querySelector('dialog[open]') || isMenuOpen()) return; // they handle their own keys

  const type = target.tagName === 'INPUT' ? target.type : '';
  const isSelect = target.tagName === 'SELECT';
  const isTyping = target.tagName === 'TEXTAREA' || (!!type && !['checkbox', 'radio', 'range', 'color', 'file'].includes(type));

  if (key.startsWith('Arrow')) {
    if (!isTyping && !isSelect && type !== 'range' && type !== 'radio' && nudgeMediaWindow(event)) event.preventDefault();
    return;
  }
  if (event.altKey || event.repeat) return;

  if (key === 'Escape') {
    event.preventDefault();
    sendClear();
  } else if (key === 'Enter') {
    if (isSelect || type === 'color' || type === 'file' || (isTyping && !ENTER_TAKES_TO_AIR.has(target.id))) return;
    // Enter presses the button or link that the keyboard is on. After a mouse click it takes to air.
    if (target.matches('button:not([role="tab"]), a, summary') && target.matches(':focus-visible')) return;
    event.preventDefault();
    sendShow();
  } else if ((key === 'PageDown' || key === 'PageUp') && currentMode === 'media') {
    event.preventDefault();
    stepMedia(key === 'PageDown' ? 1 : -1);
  } else if (!isTyping && !isSelect) {
    // Keyboards for other alphabets: use the letter that is printed on the key.
    const letter = key.length === 1 && key > '\x7f' && /^Key[A-Z]$/.test(event.code) ? event.code.slice(3) : key;
    switch (letter.toLowerCase()) {
      case 'o': openOutputWindow(); break;
      case 'h': openUserGuide(); break;
      case ',': toggleSettingsPanel(); break;
      default: if (Object.hasOwn(MODE_KEYS, letter.toLowerCase())) setMode(MODE_KEYS[letter.toLowerCase()]);
    }
  }
}

// ── Start ─────────────────────────────────────────────────

async function start() {
  previewStage = createStage($('preview-viewport'));
  programStage = createStage($('program-viewport'), { animate: true });
  initControlTheme();
  initScrollPadding();
  initDialogs();
  initTabs();
  initSettingsPanel();
  initMediaWindow();
  initPresets();
  initSessionPinModal();
  initContactLink();
  populateReferenceLanguages();
  populateTranslations();
  populateBooks();
  populateFonts();
  onTickerStyleChange();
  switchTextEffectsLine('line1');
  refreshSettingsPanel();
  setMode('bible');
  document.addEventListener('keydown', onShortcut);
  // Text is fitted by measuring it, so fit it again when a font arrives.
  document.fonts?.addEventListener('loadingdone', () => {
    styleThumbsKey = '';
    drawStyleThumbs();
    updatePreview();
    renderAir();
  });

  useSession(await getOrCreateSessionId());
  restoreMediaWindow();
  restoreOpenLpConfig();
  loadSettings();
  loadPresets();
  updatePreview();
  renderAir();
  initConnection();
  maybeShowWhatsNew();
}

start();
