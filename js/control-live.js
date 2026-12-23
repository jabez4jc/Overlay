/**
 * control-live.js — everything between this page and the outputs: the session,
 * the server connection, taking to air, clearing, and the Preview and Program monitors.
 */

const MIN_SESSION_ID_LENGTH = 6;
const SHORT_SESSION_MESSAGE = `Use at least ${MIN_SESSION_ID_LENGTH} characters.`;
const POLL_MS = 900;           // reading the state over HTTP while the socket is down
const RETRY_MS = [1000, 15000]; // first and longest wait before connecting again
const TAKE_LABELS = { none: 'Cut to Air', fade: 'Fade to Air', swipe: 'Swipe to Air', slide: 'Slide to Air' };

let SESSION_ID = '';
let ws = null;
let channel = null;
let outputWindows = [];
let outputCountTimer = null;

// What is on air. A layer holds the data of its last show message, or null when it is off.
const air = { overlay: null, ticker: null, media: null };
let outputSettings = null; // the settings that the outputs have; Program is drawn with them
let previewStage = null;
let programStage = null;

let stateChange = 0;       // counts every message sent or received
let lastStateAt = 0;       // the server's time of the latest state this page has seen
let lastRemoteSettingsSignature = '';
let followRequested = false; // lyrics were taken to air, but no text has come yet
let retryDelay = RETRY_MS[0];
let retryTimer = null;
let pollTimer = null;

// ── Session ───────────────────────────────────────────────

function sanitizeSessionId(value) {
  return String(value || '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 40);
}

// Short IDs from before the minimum length still open their session.
async function isUsableSessionId(id) {
  if (id.length >= MIN_SESSION_ID_LENGTH) return true;
  if (!id) return false;
  try {
    const response = await fetch(`/api/state?session=${encodeURIComponent(id)}`, { cache: 'no-store' });
    return response.ok && !!(await response.json()).settings;
  } catch (_) {
    return false;
  }
}

function showSessionIdModal(suggestion, error) {
  const input = $('session-modal-input');
  input.value = suggestion;
  $('session-modal-error').textContent = error;
  openDialog($('session-modal'), { required: true });
  input.select();
  return new Promise((resolve) => {
    const submit = async () => {
      const id = sanitizeSessionId(input.value);
      if (await isUsableSessionId(id)) {
        closeDialog($('session-modal'));
        resolve(id);
        return;
      }
      $('session-modal-error').textContent = SHORT_SESSION_MESSAGE;
      input.focus();
    };
    $('session-modal-ok').onclick = submit;
    input.onkeydown = (event) => { if (event.key === 'Enter' && !event.isComposing) submit(); };
  });
}

async function getOrCreateSessionId() {
  const params = new URLSearchParams(location.search);
  const isNew = params.has('new'); // "New Session" starts with an empty box
  params.delete('new');
  let id = sanitizeSessionId(params.get('session'));
  if (!await isUsableSessionId(id)) {
    const remembered = isNew ? '' : sanitizeSessionId(readLocal('overlayLastSessionId'));
    id = await showSessionIdModal(id || remembered, id ? SHORT_SESSION_MESSAGE : '');
  }
  params.set('session', id);
  history.replaceState({}, '', `?${params}`);
  writeLocal('overlayLastSessionId', id);
  return id;
}

function useSession(id) {
  SESSION_ID = id;
  try { channel = new BroadcastChannel(`reference-overlay-${id}`); } catch (_) {}
  $('session-id-text').textContent = `#${id}`;
  $('settings-session-id').textContent = `#${id}`;
  $('bsi-url').textContent = outputUrl();
}

function outputUrl() {
  return new URL(`output.html?session=${encodeURIComponent(SESSION_ID)}`, location.href).href;
}

// ── Sending ───────────────────────────────────────────────

// Outputs in this browser get a message several ways, and the `_id` lets them act on it once.
function broadcast(message) {
  stateChange++;
  const msg = { ...message, _id: newPresetId() };
  outputWindows = outputWindows.filter((win) => !win.closed);
  const origin = location.protocol === 'file:' ? '*' : location.origin;
  outputWindows.forEach((win) => { try { win.postMessage(msg, origin); } catch (_) {} });
  try { channel?.postMessage(msg); } catch (_) {}
  if (!/media/.test(msg.action)) { // images can be larger than the storage
    const stored = { ...msg, _ts: Date.now() };
    if (msg.settings) stored.settings = { ...msg.settings, logoDataUrl: undefined };
    writeLocal(`referenceOverlayState-${SESSION_ID}`, JSON.stringify(stored));
  }
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

// Editing one tab must not restyle a graphic that another tab put on air.
function settingsForOutput(settings = getSettings()) {
  if (!air.overlay || !outputSettings) return settings;
  const isEditingIt = air.overlay.source ? currentMode === 'lyrics' : air.overlay.type === getOverlayStyleModeForEditing();
  return isEditingIt ? settings : { ...settings, ...pickModeDependentSettings(outputSettings) };
}

function sendSettings(settings = getSettings()) {
  outputSettings = settingsForOutput(settings);
  lastRemoteSettingsSignature = '';
  broadcast({ action: 'settings', settings: outputSettings, sessionSettings: buildSessionSettingsSnapshot(settings) });
}

// A ticker, an image or lyrics go on air with the settings that Preview shows them with.
function syncOutputSettings() {
  const settings = getSettings();
  if (JSON.stringify(settingsForOutput(settings)) !== JSON.stringify(outputSettings)) sendSettings(settings);
}

// ── Taking to air and clearing ────────────────────────────

// What is missing before the current tab can go on air, or null.
function takeBlocker() {
  if (currentMode === 'bible' && !validateVerseInput()) return { text: 'Fix the verse reference first.', field: 'verse-ref' };
  if (currentMode === 'speaker' && !$('speaker-name').value.trim()) return { text: 'Enter the speaker’s name first.', field: 'speaker-name' };
  if (currentMode === 'custom' && !$('custom-text').value.trim()) return { text: 'Enter some text first.', field: 'custom-text' };
  if (currentMode === 'ticker' && !$('ticker-message').value.trim()) return { text: 'Enter the ticker message first.', field: 'ticker-message' };
  if (currentMode === 'media' && !mediaSlides.length) return { text: 'Choose images or slides first.', field: 'media-files' };
  return null;
}

function sendShow() {
  const blocker = takeBlocker();
  if (blocker) {
    $(blocker.field).focus();
    return;
  }
  if (currentMode === 'ticker') {
    syncOutputSettings();
    air.ticker = buildTickerData();
    programStage.tickerKey = ''; // the output starts the ticker from the edge again
    broadcast({ action: 'show-ticker', data: air.ticker });
  } else if (currentMode === 'media') {
    syncOutputSettings();
    takeMedia();
  } else if (currentMode === 'lyrics') {
    syncOutputSettings();
    followRequested = true;
    sendLyricsConfig(true);
  } else {
    const settings = getSettings();
    air.overlay = buildOverlayData();
    outputSettings = settings;
    lastRemoteSettingsSignature = '';
    persistSettings(settings);
    broadcast({ action: 'show', data: air.overlay, settings, sessionSettings: buildSessionSettingsSnapshot(settings) });
  }
  renderAir();
}

function sendClear() {
  if (currentMode === 'ticker') {
    air.ticker = null;
    broadcast({ action: 'clear-ticker' });
  } else if (currentMode === 'media') {
    air.media = null;
    broadcast({ action: 'clear-media' });
  } else {
    if (currentMode === 'lyrics' && openLpStatus.following) sendLyricsConfig(false);
    followRequested = false;
    air.overlay = null;
    broadcast({ action: 'clear' });
  }
  renderAir();
  updatePreview();
}

// ── Monitors ──────────────────────────────────────────────

// Live regions are only touched when their text changes.
function setText(id, text) {
  if ($(id).textContent !== text) $(id).textContent = text;
}

function updatePreview() {
  if (currentMode === 'bible') syncBibleLineOptions();
  const overlay = buildOverlayData();
  const ticker = currentMode === 'ticker' ? buildTickerData() : null;
  const media = previewMedia();
  renderStage(previewStage, {
    settings: overlay ? getSettings() : settingsForOutput(),
    overlay: overlay?.line1 ? overlay : null,
    ticker: ticker?.message ? ticker : null,
    media,
  });
  setText('preview-what', MODES[currentMode]);
  $('preview-empty').hidden = !!(overlay?.line1 || ticker?.message || media);

  const win = getMediaWindow();
  const hasWindow = !!media && win.enabled;
  Object.assign($('preview-window').style, { left: `${win.x}%`, top: `${win.y}%`, width: `${win.w}%`, height: `${win.h}%` });
  $('preview-window').hidden = !hasWindow;
  $('monitor-preview-block').classList.toggle('has-window', hasWindow);
  $('preview-viewport').classList.toggle('is-editable', mediaWindowEditable());
  renderTakeButton();
}

function renderTakeButton() {
  const blocker = takeBlocker();
  const alwaysFades = currentMode === 'ticker' || currentMode === 'media';
  let label = TAKE_LABELS[$('transition-select').value];
  if (alwaysFades) label = 'Take to Air';
  if (currentMode === 'lyrics') label = `Follow ${lyricsSourceName()}`;
  setText('btn-show-label', label);
  $('btn-show').setAttribute('aria-disabled', String(!!blocker));
  $('transition-select').disabled = alwaysFades;

  let note = blocker?.text || '';
  const lines = clampNumber($('custom-lines').value, 1, 6, 2);
  if (!note && currentMode === 'custom' && customTextLines().length > lines) {
    note = `Only the first ${lines === 1 ? 'line is' : `${lines} lines are`} shown.`;
  } else if (!note && $('ws-indicator').dataset.state === 'offline') {
    note = 'No connection to the server. Outputs on other computers do not change.';
  }
  setText('take-note', note);
}

function describeAir() {
  const parts = [];
  if (air.overlay) parts.push(air.overlay.source ? 'Lyrics' : String(air.overlay.line1 || '').split('\n')[0]);
  if (air.ticker) parts.push('Ticker');
  if (air.media) parts.push(air.media.count > 1 ? `Slide ${air.media.index + 1} of ${air.media.count}` : air.media.name || 'Image');
  return parts.join(' + ');
}

// Shows what is on air everywhere on the page: Program, the status, the tabs and Clear.
function renderAir() {
  const settings = outputSettings || getSettings();
  renderStage(programStage, { settings, ...air });
  const isLive = !!(air.overlay || air.ticker || air.media);
  setText('program-what', describeAir() || 'Off air');
  setText('status-pill', isLive ? 'On air' : 'Off air');
  $('status-pill').classList.toggle('status-on', isLive);
  $('monitor-program-block').classList.toggle('is-live', isLive);
  $('program-off-air').hidden = isLive || !!(settings.outputLogoEnabled && settings.logoDataUrl);

  const overlayTab = air.overlay && (air.overlay.source ? 'lyrics' : air.overlay.type);
  Object.keys(MODES).forEach((mode) => {
    const live = mode === 'ticker' || mode === 'media' ? !!air[mode] : mode === overlayTab;
    $(`tab-${mode}`).querySelector('.tab-live').hidden = !live;
  });

  const isFollowing = currentMode === 'lyrics' && openLpStatus.following;
  const labels = { ticker: 'Clear Ticker', media: 'Clear Media' };
  setText('btn-clear-label', isFollowing ? 'Stop' : labels[currentMode] || 'Clear');
  const clears = currentMode === 'ticker' || currentMode === 'media' ? air[currentMode] : air.overlay;
  $('btn-clear').classList.toggle('is-live', !!clears || isFollowing);
}

// ── Receiving ─────────────────────────────────────────────

function applyRemoteSettings(received, sessionSettings) {
  if (!received) return;
  // A message without a logo leaves the logo alone; `null` removes it.
  const settings = received.logoDataUrl === undefined ? { ...received, logoDataUrl } : received;
  outputSettings = settings;
  const { overlayModeSettings: modes, presets } = sessionSettings || {};
  const signature = JSON.stringify([settings, modes, presets]);
  if (signature === lastRemoteSettingsSignature) return;
  lastRemoteSettingsSignature = signature;
  applySettings(settings, modes);
  persistSettings();
  if (!presets) return;
  if (presetsUnsaved()) savePresets(); // changed here while the server could not be reached
  else {
    setPresets(presets);
    storePresets();
  }
}

function applyRemoteMessage(msg) {
  stateChange++;
  switch (msg.action) {
    case 'session-save-ack': pendingSessionSaves.get(msg.requestId)?.(msg); return;
    case 'bridge-key': showBridgeKey(msg.key); return;
    case 'openlp-status': applyOpenLpStatus(msg); return;
    case 'session-lock': applySessionLock(msg); return;
    case 'settings-required': { // nothing is saved for this session yet, so it is new
      const settings = getSettings();
      outputSettings = settings;
      sendToServer({ action: 'session-settings-save', initializeOnly: true, settings, sessionSettings: buildSessionSettingsSnapshot(settings) });
      offerSessionPin();
      break;
    }
    case 'settings':
    case 'session-settings': applyRemoteSettings(msg.settings, msg.sessionSettings); break;
    case 'show':
      applyRemoteSettings(msg.settings, msg.sessionSettings);
      air.overlay = msg.data || null;
      if (followRequested && air.overlay?.source) {
        followRequested = false;
        syncOutputSettings();
      }
      break;
    case 'clear': air.overlay = null; break;
    case 'show-ticker': air.ticker = msg.data || null; break;
    case 'clear-ticker': air.ticker = null; break;
    case 'show-media': air.media = msg.data || null; break;
    case 'clear-media': air.media = null; break;
    case 'media-window': if (air.media) air.media = { ...air.media, window: msg.data }; break;
    default: return;
  }
  if (Number(msg.updatedAt) > lastStateAt) lastStateAt = Number(msg.updatedAt);
  renderAir();
  updatePreview();
}

async function pollState() {
  const before = stateChange;
  try {
    const response = await fetch(`/api/state?session=${encodeURIComponent(SESSION_ID)}`, { cache: 'no-store' });
    if (!response.ok) return;
    const state = await response.json();
    // Something happened while the answer was on its way, or it has nothing new.
    if (before !== stateChange || !(state.updatedAt > lastStateAt)) return;
    lastStateAt = state.updatedAt;
    applyRemoteSettings(state.settings, state.sessionSettings);
    air.overlay = state.overlayVisible ? state.show : null;
    air.ticker = state.tickerVisible ? state.showTicker : null;
    if (!state.mediaVisible) air.media = null;
    renderAir();
    updatePreview();
  } catch (_) {} // the server cannot be reached; the indicator says so
}

// ── Connection ────────────────────────────────────────────

function setConnectionState(state, detail = '') {
  const texts = {
    online: ['Connected', 'Connected to the Overlay server.'],
    offline: ['Offline', 'No connection to the Overlay server. Trying again.'],
  };
  $('ws-indicator').dataset.state = state;
  setText('ws-indicator', texts[state][0]);
  $('ws-indicator').title = `${texts[state][1]} ${detail}`.trim();
}

function connectToServer() {
  if (!location.host) return setConnectionState('offline'); // opened as a file
  clearTimeout(retryTimer);
  const url = new URL(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}`);
  url.searchParams.set('session', SESSION_ID);
  url.searchParams.set('role', 'control');
  const socket = ws = new WebSocket(url);
  socket.onopen = () => {
    retryDelay = RETRY_MS[0];
    clearInterval(pollTimer);
    pollTimer = null;
    onSessionSocketOpen();
    setConnectionState('online');
    renderTakeButton();
  };
  socket.onmessage = ({ data }) => {
    const msg = parseJson(data);
    if (msg?.action) applyRemoteMessage(msg);
  };
  socket.onclose = ({ reason }) => {
    ws = null;
    pendingSessionSaves.forEach((answer) => answer({ ok: false, message: 'the connection was lost' }));
    onSessionSocketClosed();
    setConnectionState('offline', reason);
    renderTakeButton();
    if (!pollTimer) {
      pollState();
      pollTimer = setInterval(pollState, POLL_MS);
    }
    retryTimer = setTimeout(connectToServer, retryDelay);
    retryDelay = Math.min(retryDelay * 2, RETRY_MS[1]);
  };
}

function initConnection() {
  connectToServer();
  addEventListener('online', () => { if (!ws) connectToServer(); });
}

// ── Output windows ────────────────────────────────────────

function openOutputWindow() {
  // A name of its own for every window: opening a used name again would reload a window that is on air.
  const offset = 30 * (outputWindows.length % 6);
  const win = open(outputUrl(), `overlay-output-${newPresetId()}`, `width=1280,height=720,left=${100 + offset},top=${80 + offset}`);
  if (!win) {
    setText('take-note', 'The browser blocked the output window. Allow pop-ups for this page and try again.');
    return;
  }
  outputWindows.push(win);
  countOutputWindows();
}

function countOutputWindows() {
  outputWindows = outputWindows.filter((win) => !win.closed);
  $('btn-open-output').dataset.count = String(outputWindows.length);
  clearTimeout(outputCountTimer);
  if (outputWindows.length) outputCountTimer = setTimeout(countOutputWindows, 1000);
}
