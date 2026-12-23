/**
 * control-presets.js — presets, and the setup file that copies a whole session.
 */

const TAB_FIELDS = { // name in a preset: id of the field
  bible: {
    book: 'book', chapter: 'chapter', verse: 'verse-ref', translation: 'translation', refLanguage: 'reference-language',
    hideLine2: 'hide-translation-line2', appendAbbrLine1: 'append-translation-abbr-line1',
    hideEnglishBookName: 'hide-english-book-name', reorderVerses: 'reorder-verses', verseFormatStyle: 'verse-format-style',
  },
  speaker: { name: 'speaker-name', title: 'speaker-title' },
  custom: { text: 'custom-text', lines: 'custom-lines' },
  ticker: {
    message: 'ticker-message', label: 'ticker-label', speed: 'ticker-speed', style: 'ticker-style', position: 'ticker-position',
    bgColor: 'ticker-bg-color', textColor: 'ticker-text-color', barHeight: 'ticker-bar-height', textSize: 'ticker-font-size',
    badgeSize: 'ticker-badge-size', forceTextColor: 'ticker-force-text-color', textColorOverride: 'ticker-text-color-override',
  },
};
// The setup file has its own names for some Bible fields.
const SETUP_BIBLE_NAMES = {
  verse: 'verseRef', refLanguage: 'referenceLanguage', hideLine2: 'hideTranslationLine2', appendAbbrLine1: 'appendTranslationAbbrLine1',
};

let overlayPresets = [];
let tickerPresets = [];
let presetChange = 0; // number of the latest change made here
let undoPreset = null;
const pendingSessionSaves = new Map();

// ── Filling and reading a tab ─────────────────────────────

function readTab(mode) {
  return Object.fromEntries(Object.entries(TAB_FIELDS[mode]).map(([key, id]) => [key, readField(id)]));
}

function defaultFieldValue(field) {
  if (field.tagName !== 'SELECT') return field.defaultValue;
  return ([...field.options].find((option) => option.defaultSelected) || field.options[0]).value;
}

function fillTab(mode, data) {
  if (mode === 'bible') {
    writeField('book', data.book);
    populateChapters($('book').value, 1);
  }
  Object.entries(TAB_FIELDS[mode]).forEach(([key, id]) => {
    const field = $(id);
    if (field.type === 'checkbox') field.checked = !!data[key];
    else if (key !== 'book') writeField(id, data[key] ?? defaultFieldValue(field));
  });
  if (mode === 'ticker') onTickerStyleChange();
  if (mode === 'bible') {
    onReferenceLanguageChange();
    onBibleChange();
  }
}

// ── Presets ───────────────────────────────────────────────

function presetsFor(mode) {
  return mode === 'ticker' ? tickerPresets : overlayPresets;
}

function cleanPresets(list, modes) {
  if (!Array.isArray(list)) return [];
  return list.filter((preset) => modes.includes(preset?.mode) && preset.data && typeof preset.data === 'object')
    .map((preset) => ({ ...preset, id: String(preset.id || newPresetId()), label: String(preset.label || MODES[preset.mode]) }));
}

function setPresets(presets) {
  overlayPresets = cleanPresets(presets?.overlay, OVERLAY_MODES);
  tickerPresets = cleanPresets(presets?.ticker, ['ticker']);
  renderPresets();
}

function newPresetId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function storePresets() {
  writeLocal(`overlayPresets-${SESSION_ID}`, JSON.stringify(overlayPresets));
  writeLocal(`tickerPresets-${SESSION_ID}`, JSON.stringify(tickerPresets));
}

function loadPresets() {
  const stored = (name) => parseJson(readLocal(`${name}-${SESSION_ID}`) || readLocal(name));
  setPresets({ overlay: stored('overlayPresets'), ticker: stored('tickerPresets') });
}

// True while the server does not have the presets of this browser, also after a reload.
function presetsUnsaved() {
  return !!readLocal(`overlayPresetsUnsaved-${SESSION_ID}`);
}

function setPresetSaveStatus(message, state = '') {
  $('preset-save-status').textContent = message;
  $('preset-save-status').dataset.state = state;
}

async function savePresets(doneMessage = 'Saved on the server.') {
  const change = ++presetChange;
  storePresets();
  writeLocal(`overlayPresetsUnsaved-${SESSION_ID}`, '1');
  renderPresets();
  setPresetSaveStatus('Saving…');
  try {
    await savePresetsOnServer();
    if (change !== presetChange) return;
    writeLocal(`overlayPresetsUnsaved-${SESSION_ID}`, '');
    setPresetSaveStatus(doneMessage, 'saved');
  } catch (err) {
    console.error('Could not save the presets on the server:', err);
    if (change === presetChange) setPresetSaveStatus('Saved in this browser only. The server gets it when the connection is back.', 'error');
  }
}

async function savePresetsOnServer() {
  const presets = { overlay: cloneJson(overlayPresets), ticker: cloneJson(tickerPresets) };
  await waitForWebSocketConnection();
  try {
    await sendAcknowledgedSessionSave({ action: 'session-presets-save', presets }, 2500);
  } catch (err) {
    // The answer can get lost: read the presets back before calling it a failure.
    if (!await verifyPresetsOnServer(presets)) throw err;
  }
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

function sendAcknowledgedSessionSave(message, timeoutMs) {
  return new Promise((resolve, reject) => {
    const requestId = newPresetId();
    const timer = setTimeout(() => {
      pendingSessionSaves.delete(requestId);
      reject(new Error('the server did not answer'));
    }, timeoutMs);
    pendingSessionSaves.set(requestId, (ack) => {
      clearTimeout(timer);
      pendingSessionSaves.delete(requestId);
      if (ack.ok) resolve(ack);
      else reject(new Error(ack.message || 'the server did not accept it'));
    });
    ws.send(JSON.stringify({ ...message, requestId }));
  });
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

function renderPresets() {
  const ticker = currentMode === 'ticker';
  $('presets-label').textContent = ticker ? 'Ticker Presets' : 'Presets';
  [['overlay', overlayPresets, !ticker], ['ticker', tickerPresets, ticker]].forEach(([name, presets, shown]) => {
    $(`presets-list-${name}`).replaceChildren(...presets.map(createPresetItem));
    $(`presets-list-${name}`).hidden = !shown || !presets.length;
    $(`presets-empty-${name}`).hidden = !shown || presets.length > 0;
  });
}

function createPresetItem(preset) {
  const item = document.createElement('li');
  item.className = 'preset-chip';
  const load = document.createElement('button');
  load.type = 'button';
  load.className = 'preset-load';
  load.title = preset.label;
  load.addEventListener('click', () => loadPreset(preset));
  const detail = preset.mode === 'ticker' ? preset.data.message : MODES[preset.mode];
  [['preset-name', preset.label], ['preset-sub', detail === preset.label ? '' : detail]].forEach(([className, text]) => {
    if (!text) return;
    const span = document.createElement('span');
    span.className = className;
    span.textContent = text;
    load.appendChild(span);
  });
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'preset-delete';
  remove.setAttribute('aria-label', `Delete preset ${preset.label}`);
  remove.appendChild(icon('close'));
  remove.addEventListener('click', (event) => deletePreset(preset, event));
  item.append(load, remove);
  return item;
}

// Loading a preset changes the content of a tab, never the style.
function loadPreset(preset) {
  setMode(preset.mode);
  fillTab(preset.mode, preset.data);
  updatePreview();
}

function deletePreset(preset, clickEvent) {
  const index = presetsFor(preset.mode).findIndex((other) => other.id === preset.id);
  if (index < 0) return;
  presetsFor(preset.mode).splice(index, 1);
  undoPreset = () => presetsFor(preset.mode).splice(index, 0, preset);
  savePresets(`Deleted “${preset.label}”.`);
  $('preset-undo').hidden = false;
  passFocus($('preset-undo'), clickEvent);
}

function forgetDeletedPreset() {
  undoPreset = null;
  $('preset-undo').hidden = true;
}

function suggestPresetName() {
  const short = (text) => (text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text);
  if (currentMode === 'bible') {
    const { book, chapter, verse, translation } = readTab('bible');
    return `${book} ${chapter}${verse.trim() ? `:${verse.trim()}` : ''}${translation === 'NONE' ? '' : ` (${translation})`}`;
  }
  if (currentMode === 'speaker') {
    const { line1, line2 } = buildSpeakerData();
    return line1 && line2 ? `${line1}, ${line2}` : line1 || line2;
  }
  return short($(currentMode === 'ticker' ? 'ticker-message' : 'custom-text').value.trim().replace(/\s+/g, ' '));
}

async function saveCurrentPreset() {
  const mode = currentMode;
  if (!TAB_FIELDS[mode]) return;
  const data = readTab(mode); // what was on the tab when the button was pressed
  const label = await showPresetNameModal(suggestPresetName(), mode === 'bible' ? 'reference' : mode === 'custom' ? 'text' : mode);
  if (!label) return;
  forgetDeletedPreset();
  presetsFor(mode).push({ id: newPresetId(), label, mode, data });
  savePresets();
}

function showPresetNameModal(suggestion, kind) {
  const dialog = $('preset-modal');
  $('preset-modal-help').textContent = `Give this ${kind} a short name that you will recognise.`;
  $('preset-modal-error').textContent = '';
  $('preset-modal-input').value = suggestion;
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true });
    openDialog(dialog);
    $('preset-modal-input').select();
  });
}

function submitPresetName() {
  const name = $('preset-modal-input').value.trim();
  if (name) closeDialog($('preset-modal'), name);
  else {
    $('preset-modal-error').textContent = 'Enter a name first.';
    $('preset-modal-input').focus();
  }
}

function initPresets() {
  $('preset-modal-save').addEventListener('click', submitPresetName);
  $('preset-modal-cancel').addEventListener('click', () => closeDialog($('preset-modal')));
  $('preset-modal-input').addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault(); // or the same key press clicks the button that gets the focus back
    submitPresetName();
  });
  $('preset-undo').addEventListener('click', (event) => {
    if (!undoPreset) return;
    undoPreset();
    forgetDeletedPreset();
    savePresets('Restored.');
    passFocus(document.querySelector('.btn-save-preset'), event);
  });
}

// ── Files ─────────────────────────────────────────────────

function downloadJson(name, data) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Resolves with the content of a chosen JSON file, or null when it is not JSON.
function pickJsonFile() {
  const input = $('json-file');
  input.value = ''; // so that choosing the same file again works
  return new Promise((resolve) => {
    input.onchange = async () => resolve(parseJson(await input.files[0]?.text().catch(() => '')));
    input.click();
  });
}

function exportPresets() {
  downloadJson('overlay-presets.json', { overlayPresets, tickerPresets });
}

async function importPresets() {
  const data = await pickJsonFile();
  const list = [data?.overlayPresets, data?.tickerPresets, data].flatMap((part) => (Array.isArray(part) ? part : []));
  const known = new Set([...overlayPresets, ...tickerPresets].map((preset) => preset.id));
  const found = [...cleanPresets(list, OVERLAY_MODES), ...cleanPresets(list, ['ticker'])];
  const added = found.filter((preset) => !known.has(preset.id));
  if (!added.length) {
    if (found.length) setPresetSaveStatus('All presets in that file are here already.', 'saved');
    else setPresetSaveStatus('That file has no presets. Choose a file made with Export Presets.', 'error');
    return;
  }
  forgetDeletedPreset();
  added.forEach((preset) => presetsFor(preset.mode).push(preset));
  savePresets(`Added ${added.length} ${added.length === 1 ? 'preset' : 'presets'}.`);
}

function buildSessionControlState() {
  const bible = Object.fromEntries(Object.entries(readTab('bible')).map(([key, value]) => [SETUP_BIBLE_NAMES[key] || key, value]));
  return {
    mode: currentMode,
    bible: { ...bible, includeVerseText: $('include-verse-text').checked },
    speaker: readTab('speaker'),
    custom: readTab('custom'),
    ticker: readTab('ticker'),
  };
}

function applyProfileControlState(controlState) {
  ['bible', 'speaker', 'custom', 'ticker'].forEach((mode) => {
    const saved = controlState?.[mode];
    if (!saved || typeof saved !== 'object') return;
    const names = mode === 'bible' ? SETUP_BIBLE_NAMES : {};
    fillTab(mode, Object.fromEntries(Object.keys(TAB_FIELDS[mode]).map((key) => [key, saved[names[key] || key]])));
  });
  if (MODES[controlState?.mode]) setMode(controlState.mode);
}

function exportSessionProfile() {
  const settings = getSettings();
  const { overlayModeSettings: modes, presets } = buildSessionSettingsSnapshot(settings);
  downloadJson(`overlay-session-${SESSION_ID}.json`, {
    format: 'overlay-session-profile',
    version: 1,
    sourceSessionId: SESSION_ID,
    exportedAt: new Date().toISOString(),
    settings,
    overlayModeSettings: modes,
    presets,
    controlState: buildSessionControlState(),
  });
  setSessionProfileStatus('Setup downloaded.');
}

function setSessionProfileStatus(message, state = 'saved') {
  $('session-profile-status').textContent = message;
  $('session-profile-status').dataset.state = state;
}

async function importSessionProfile() {
  const profile = await pickJsonFile();
  const isObject = (value) => !!value && typeof value === 'object' && !Array.isArray(value);
  if (profile?.format !== 'overlay-session-profile' || profile.version !== 1 || !isObject(profile.settings)
    || !profile.sourceSessionId || sanitizeSessionId(profile.sourceSessionId) !== profile.sourceSessionId) {
    setSessionProfileStatus('That file is not a session setup. Choose a file made with Download Session Setup.', 'error');
    return;
  }
  if (profile.sourceSessionId === SESSION_ID) {
    setSessionProfileStatus(`This setup is from session #${SESSION_ID} itself. Open another session to import it there.`, 'error');
    return;
  }
  if (!confirm(`Copy the setup of session #${profile.sourceSessionId} into session #${SESSION_ID}?\n\nThis replaces the settings and presets of #${SESSION_ID}.`)) return;
  if (isObject(profile.presets)) {
    forgetDeletedPreset();
    setPresets(profile.presets);
  }
  applySettings(profile.settings, isObject(profile.overlayModeSettings) ? profile.overlayModeSettings : null);
  applyProfileControlState(profile.controlState);
  onSettingsChange();
  savePresets();
  setSessionProfileStatus(`Session #${SESSION_ID} now has the setup of session #${profile.sourceSessionId}.`);
}
