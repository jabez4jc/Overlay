/**
 * control-content.js — the Speaker, Custom, Ticker, Media and Lyrics tabs of
 * the control page, and the video window that Media and Lyrics share.
 */

// ── Speaker and Custom ────────────────────────────────────

function onSpeakerChange() {
  updatePreview();
}

function onCustomChange() {
  updatePreview();
}

function buildSpeakerData() {
  return { type: 'speaker', line1: $('speaker-name').value.trim(), line2: $('speaker-title').value.trim() };
}

function customTextLines() {
  return $('custom-text').value.trim().replace(/\r\n?/g, '\n').split('\n');
}

function buildCustomData() {
  const lines = clampNumber($('custom-lines').value, 1, 6, 2);
  const shown = customTextLines().slice(0, lines);
  return { type: 'custom', line1: shown.join('\n'), line2: '', customLines: lines, customInputLineCount: shown.length };
}

// The lower third that the current tab makes (Ticker and Media have none).
function buildOverlayData() {
  if (currentMode === 'bible') return buildBibleData();
  if (currentMode === 'speaker') return buildSpeakerData();
  if (currentMode === 'custom') return buildCustomData();
  if (currentMode === 'lyrics') return buildLyricsData();
  return null;
}

// ── Ticker ────────────────────────────────────────────────

const TICKER_COLORS = {
  alert: { bg: '#cc0000', text: '#ffffff' },
  info: { bg: '#1565c0', text: '#ffffff' },
  warning: { bg: '#e65100', text: '#ffffff' },
  dark: { bg: '#111111', text: '#eeeeee' },
};

function onTickerChange() {
  document.querySelectorAll('#panel-ticker input[type="range"]').forEach(formatRange);
  updatePreview();
}

function onTickerStyleChange() {
  $('ticker-custom-colors').hidden = $('ticker-style').value in TICKER_COLORS;
  onTickerChange();
}

function buildTickerData() {
  const colors = TICKER_COLORS[$('ticker-style').value]
    || { bg: $('ticker-bg-color').value, text: $('ticker-text-color').value };
  return {
    message: $('ticker-message').value.trim(),
    label: $('ticker-label').value.trim() || 'INFO',
    speed: Number($('ticker-speed').value) || 140,
    position: $('ticker-position').value,
    bgColor: colors.bg,
    textColor: $('ticker-force-text-color').checked ? $('ticker-text-color-override').value : colors.text,
    barHeight: Number($('ticker-bar-height').value),
    textSize: Number($('ticker-font-size').value),
    badgeSize: Number($('ticker-badge-size').value),
  };
}

// ── Media ─────────────────────────────────────────────────

const MAX_MEDIA_DATA_URL_CHARS = 11 * 1024 * 1024; // about 8 MB as a file

let mediaSlides = []; // [{ name, src }], in memory only
let mediaIndex = 0;
let mediaSelection = 0;

async function onMediaFilesChange(fileList) {
  const files = [...fileList].filter((file) => file.type.startsWith('image/'))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  $('media-files').value = ''; // so that choosing the same files again works
  if (!files.length) return;
  const selection = ++mediaSelection; // a later choice wins over one that is still loading
  $('media-counter').textContent = 'Loading…';
  const slides = [];
  const skipped = [];
  for (const file of files) {
    try {
      const src = await readFileAsDataUrl(file);
      if (src.length > MAX_MEDIA_DATA_URL_CHARS) {
        skipped.push(`${file.name} (over 8 MB)`);
        continue;
      }
      const image = new Image();
      image.src = src;
      await image.decode();
      slides.push({ name: file.name, src });
    } catch (_) {
      skipped.push(`${file.name} (cannot be read)`);
    }
    if (selection !== mediaSelection) return;
  }
  if (slides.length) {
    mediaSlides = slides;
    mediaIndex = 0;
  }
  renderMediaCounter(skipped.length ? `Skipped ${skipped.join(', ')}.` : '');
  updatePreview();
}

function renderMediaCounter(note = '') {
  const slide = mediaSlides[mediaIndex];
  const text = slide ? `${mediaIndex + 1} of ${mediaSlides.length} · ${slide.name}` : 'No images loaded';
  $('media-counter').textContent = note ? `${text}. ${note}` : text;
}

function stepMedia(delta) {
  const next = mediaIndex + delta;
  if (!mediaSlides[next]) return;
  mediaIndex = next;
  renderMediaCounter();
  if (air.media) takeMedia(); // on air: the new slide goes straight out
  updatePreview();
}

function buildMediaData() {
  const slide = mediaSlides[mediaIndex];
  return slide ? { src: slide.src, name: slide.name, index: mediaIndex, count: mediaSlides.length, window: getMediaWindow() } : null;
}

function takeMedia() {
  air.media = buildMediaData();
  broadcast({ action: 'show-media', data: air.media });
  renderAir();
}

// ── Video window ──────────────────────────────────────────

const MEDIA_WINDOW_LAYOUTS = {
  'split-left':  { x: 0,  y: 0,  w: 50, h: 100 },
  'split-right': { x: 50, y: 0,  w: 50, h: 100 },
  'split-top':   { x: 0,  y: 0,  w: 100, h: 50 },
  'pip-tr':      { x: 66, y: 5,  w: 30, h: 30 },
  'pip-br':      { x: 66, y: 63, w: 30, h: 30 },
  large:         { x: 10, y: 10, w: 80, h: 80 },
};
const MEDIA_WINDOW_NUMBERS = { // name: [field, minimum, maximum, when empty]
  x: ['media-window-x', 0, 100, 0], y: ['media-window-y', 0, 100, 0],
  w: ['media-window-w', 1, 100, 50], h: ['media-window-h', 1, 100, 50],
  panX: ['media-image-x', -100, 100, 0], panY: ['media-image-y', -100, 100, 0],
  zoom: ['media-image-zoom', 10, 500, 100],
};
const MEDIA_WINDOW_SEND_MS = 40; // while dragging, about 25 updates per second

let mediaWindowTimer = null;

function getMediaWindow() {
  const win = {
    enabled: $('media-window-enabled').checked,
    fit: $('media-window-fit').value,
    crop: $('media-window-crop').value,
  };
  Object.entries(MEDIA_WINDOW_NUMBERS).forEach(([key, [id, min, max, empty]]) => {
    win[key] = clampNumber($(id).valueAsNumber, min, max, empty);
  });
  return win;
}

function restoreMediaWindow() {
  const saved = parseJson(readLocal(`overlayMediaWindow-${SESSION_ID}`)) || {};
  writeField('media-window-enabled', saved.enabled);
  writeField('media-window-fit', saved.fit);
  writeField('media-window-crop', saved.crop);
  Object.entries(MEDIA_WINDOW_NUMBERS).forEach(([key, [id]]) => {
    if (Number.isFinite(saved[key])) writeField(id, saved[key]);
  });
}

// Keeps the window inside the picture, rounds the numbers and shows them.
function setMediaWindow(patch = {}) {
  const win = { ...getMediaWindow(), ...patch };
  const rounded = (key, value, max = MEDIA_WINDOW_NUMBERS[key][2]) => (
    Math.round(clampNumber(value, MEDIA_WINDOW_NUMBERS[key][1], max) * 10) / 10);
  const w = rounded('w', win.w);
  const h = rounded('h', win.h);
  const values = {
    w, h, x: rounded('x', win.x, 100 - w), y: rounded('y', win.y, 100 - h),
    panX: rounded('panX', win.panX), panY: rounded('panY', win.panY), zoom: rounded('zoom', win.zoom),
  };
  Object.entries(values).forEach(([key, value]) => { $(MEDIA_WINDOW_NUMBERS[key][0]).value = value; });
  onMediaWindowChange();
}

function onMediaWindowChange() {
  writeLocal(`overlayMediaWindow-${SESSION_ID}`, JSON.stringify(getMediaWindow()));
  updatePreview();
  if (!air.media || !$('media-window-live').checked || mediaWindowTimer) return;
  mediaWindowTimer = setTimeout(() => {
    mediaWindowTimer = null;
    if (!air.media) return;
    air.media = { ...air.media, window: getMediaWindow() };
    broadcast({ action: 'media-window', data: air.media.window });
    renderAir();
  }, MEDIA_WINDOW_SEND_MS);
}

function applyMediaWindowLayout(name) {
  $('media-window-enabled').checked = true;
  setMediaWindow(MEDIA_WINDOW_LAYOUTS[name]);
}

function resetMediaImage() {
  setMediaWindow({ zoom: 100, panX: 0, panY: 0 });
}

// The image in Preview: the chosen slide, or on the Lyrics tab the one on air.
function previewMedia() {
  if (currentMode === 'media') return buildMediaData();
  return currentMode === 'lyrics' && air.media ? { ...air.media, window: getMediaWindow() } : null;
}

function dragsMediaImage() {
  return $('media-drag-target').value === 'image';
}

function mediaWindowEditable() {
  return (dragsMediaImage() || $('media-window-enabled').checked) && !!previewMedia();
}

function nudgeMediaWindow(event) {
  const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
  if (!direction || !mediaWindowEditable()) return false;
  const [dx, dy] = direction.map((part) => part * (event.shiftKey ? 5 : 0.5));
  const { x, y, w, h, panX, panY, zoom } = getMediaWindow();
  if (dragsMediaImage()) setMediaWindow(event.altKey ? { zoom: zoom - dy * 2 } : { panX: panX + dx, panY: panY + dy });
  else setMediaWindow(event.altKey ? { w: w + dx, h: h + dy } : { x: x + dx, y: y + dy });
  return true;
}

function initMediaWindow() {
  const viewport = $('preview-viewport');
  const inPercent = (value) => clampNumber(value, 0, 100);
  let drag = null;

  const zoneAt = (event) => {
    const rect = viewport.getBoundingClientRect();
    const px = inPercent(((event.clientX - rect.left) / rect.width) * 100);
    const py = inPercent(((event.clientY - rect.top) / rect.height) * 100);
    const win = getMediaWindow();
    const handle = event.pointerType === 'mouse' ? 14 : 26;
    const nearCorner = Math.abs(px - win.x - win.w) * rect.width <= handle * 100
      && Math.abs(py - win.y - win.h) * rect.height <= handle * 100;
    const inside = px >= win.x && px <= win.x + win.w && py >= win.y && py <= win.y + win.h;
    const zone = dragsMediaImage() ? 'image' : nearCorner ? 'resize' : inside ? 'move' : 'draw';
    return { rect, px, py, win, zone };
  };

  viewport.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !mediaWindowEditable()) return;
    const target = zoneAt(event);
    if (target.zone === 'draw' && event.pointerType === 'touch') return; // too easy to do by accident
    event.preventDefault();
    document.activeElement?.blur?.(); // the arrow keys now move the window, not a field
    drag = { ...target, startX: event.clientX, startY: event.clientY, moved: false };
    viewport.setPointerCapture(event.pointerId);
  });

  viewport.addEventListener('pointermove', (event) => {
    if (!drag) {
      const cursors = { resize: 'nwse-resize', move: 'move', draw: 'crosshair', image: 'grab' };
      viewport.style.cursor = mediaWindowEditable() ? cursors[zoneAt(event).zone] : '';
      return;
    }
    const pixelsX = event.clientX - drag.startX;
    const pixelsY = event.clientY - drag.startY;
    if (!drag.moved && Math.hypot(pixelsX, pixelsY) < 4) return; // a click is not a drag
    drag.moved = true;
    const { win, zone, px, py, rect } = drag;
    const dx = (pixelsX / rect.width) * 100;
    const dy = (pixelsY / rect.height) * 100;
    if (zone === 'image') {
      const area = win.fit === 'frame' ? null : splitImageArea(win);
      setMediaWindow({
        panX: win.panX + (dx * 100) / (area ? area.x2 - area.x1 : 100),
        panY: win.panY + (dy * 100) / (area ? area.y2 - area.y1 : 100),
      });
    } else if (zone === 'move') setMediaWindow({ x: win.x + dx, y: win.y + dy });
    else if (zone === 'resize') {
      setMediaWindow({ w: Math.min(win.w + dx, 100 - win.x), h: Math.min(win.h + dy, 100 - win.y) });
    } else {
      const toX = inPercent(px + dx);
      const toY = inPercent(py + dy);
      setMediaWindow({ x: Math.min(px, toX), y: Math.min(py, toY), w: Math.abs(toX - px), h: Math.abs(toY - py) });
    }
  });

  const endDrag = () => { drag = null; };
  viewport.addEventListener('pointerup', endDrag);
  viewport.addEventListener('pointercancel', endDrag);

  // Mouse wheel or trackpad pinch zooms the image while dragging moves the image.
  viewport.addEventListener('wheel', (event) => {
    if (!dragsMediaImage() || !mediaWindowEditable()) return;
    event.preventDefault();
    setMediaWindow({ zoom: getMediaWindow().zoom * Math.exp(-event.deltaY * 0.002) });
  }, { passive: false });

  $('panel-key-window').addEventListener('change', ({ target }) => {
    if (target.type === 'number') setMediaWindow();
  });
}

// ── Lyrics ────────────────────────────────────────────────

const LYRICS_APP_NAMES = { openlp: 'OpenLP', freeshow: 'FreeShow', verseview: 'VerseVIEW', bridge: 'Lyrics Bridge' };
const LYRICS_CONFIG_KEY = 'overlayOpenLpConfig';
const LYRICS_CONFIG_FIELDS = {
  source: 'lyrics-source', host: 'openlp-host', httpPort: 'openlp-http-port', wsPort: 'openlp-ws-port',
  freeshowPort: 'freeshow-port', verseviewPort: 'verseview-port',
};

let openLpStatus = { following: false, connected: false, error: '', text: '', source: '' };
let bridgeStatus = { keySet: false, online: false, source: '', appConnected: false, error: '' };

function lyricsSourceName() {
  return LYRICS_APP_NAMES[$('lyrics-source').value];
}

function buildLyricsData() {
  const text = openLpStatus.text || `Lyrics from ${lyricsSourceName()}\nappear here`;
  const lines = Math.min(6, text.split('\n').length);
  return { type: 'custom', source: 'preview', line1: text, line2: '', customLines: lines, customInputLineCount: lines };
}

function showLyricsSourceFields() {
  const source = $('lyrics-source').value;
  document.querySelectorAll('[data-lyrics-source]').forEach((el) => { el.hidden = !el.dataset.lyricsSource.split(' ').includes(source); });
  renderLyricsStatus();
}

function getOpenLpConfig() {
  const source = $('lyrics-source').value;
  const port = (id) => Number($(id).value) || Number($(id).defaultValue);
  return {
    source,
    host: $('openlp-host').value.trim(),
    httpPort: port('openlp-http-port'),
    wsPort: port('openlp-ws-port'),
    port: port(source === 'verseview' ? 'verseview-port' : 'freeshow-port'),
    password: $('freeshow-password').value,
  };
}

function restoreOpenLpConfig() {
  const saved = parseJson(readLocal(LYRICS_CONFIG_KEY));
  $('lyrics-setup').open = !saved; // open the first time, folded away once a connection is saved
  if (saved) {
    if (!saved.freeshowPort && saved.source === 'freeshow') saved.freeshowPort = saved.port; // saved by an older version
    Object.entries(LYRICS_CONFIG_FIELDS).forEach(([key, id]) => { if (saved[key]) writeField(id, saved[key]); });
  }
  showLyricsSourceFields();
}

function onOpenLpConfigChange() {
  showLyricsSourceFields();
  // The FreeShow password is never saved.
  writeLocal(LYRICS_CONFIG_KEY, JSON.stringify(Object.fromEntries(
    Object.entries(LYRICS_CONFIG_FIELDS).map(([key, id]) => [key, readField(id)]),
  )));
  updatePreview();
  if (openLpStatus.following) sendLyricsConfig(true); // already following: switch to the new address now
}

function sendLyricsConfig(follow) {
  sendToServer(follow ? { action: 'openlp-config', follow: true, ...getOpenLpConfig() } : { action: 'openlp-config', follow: false });
}

// For the server only, unlike broadcast().
function sendToServer(message) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  else applyOpenLpStatus({ error: 'Not connected to the Overlay server.' });
}

function applyOpenLpStatus(message) {
  if (message.bridge) renderBridgeStatus(message.bridge);
  openLpStatus = {
    following: !!message.following,
    connected: !!message.connected,
    error: String(message.error || ''),
    text: String(message.text || ''),
    source: message.config?.source || '',
  };
  renderLyricsStatus();
  updatePreview();
  renderAir();
}

function renderLyricsStatus() {
  const { following, connected, error, text, source } = openLpStatus;
  const app = LYRICS_APP_NAMES[source] || lyricsSourceName(); // another control page can follow another app
  const el = $('openlp-status');
  if (!following) el.textContent = error || `Not following ${app}.`;
  else if (!connected) el.textContent = `Connecting to ${app}… ${error}`.trim();
  else if (error) el.textContent = `Connected to ${app}. ${error}`;
  else el.textContent = text ? `Following ${app}. Lyrics are on air.` : `Following ${app}. Waiting for a song slide.`;
  el.dataset.state = error ? 'error' : following && connected ? 'ok' : '';
}

function requestBridgeKey(op) {
  const question = op === 'revoke'
    ? 'Revoke the bridge key? The Lyrics Bridge disconnects and cannot reconnect with it.'
    : 'Replace the bridge key? The Lyrics Bridge that uses the current key disconnects until you paste the new key into it.';
  if (bridgeStatus.keySet && !confirm(question)) return;
  $('bridge-key-value').value = '';
  $('btn-bridge-copy').disabled = true;
  sendToServer({ action: 'bridge-key', op });
}

// The server sends a new key once, only to this control page.
function showBridgeKey(key) {
  if (typeof key !== 'string') return;
  $('bridge-key-value').value = key;
  $('btn-bridge-copy').disabled = false;
  $('bridge-key-value').focus();
  $('bridge-key-value').select();
}

function copyBridgeKey(button) {
  copyText($('bridge-key-value').value, button);
}

function renderBridgeStatus(bridge) {
  bridgeStatus = bridge;
  const { keySet, online, source, appConnected, error } = bridge;
  $('btn-bridge-generate').textContent = keySet ? 'New Key' : 'Create Bridge Key';
  $('btn-bridge-revoke').disabled = !keySet;
  const app = LYRICS_APP_NAMES[source] || 'OpenLP';
  let text = 'No bridge key yet.';
  if (keySet && !online) text = 'The bridge app is offline.';
  else if (keySet && appConnected) text = `The bridge app is online and connected to ${app}.`;
  else if (keySet) text = `The bridge app is online, but cannot reach ${app}${error ? ` (${error})` : ''}.`;
  $('bridge-app-status').textContent = text;
}
