'use strict';

// OpenLP 3.x live-slide follower.
// OpenLP pushes its state over a WebSocket (default port 4317; no subscribe message needed):
//   { results: { item, slide, blank, theme, display, ... } }
// On each push we read the selected slide from GET /api/v2/controller/live-items (default port 4316).
// Both are unauthenticated in OpenLP by default.


const HOST_PATTERN = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/i; // hostname or IPv4 only
const TEXT_PLUGINS = new Set(['songs', 'custom', 'bibles']);
const RECONNECT_MS = 3000;
const FETCH_TIMEOUT_MS = 3000;
const HANDSHAKE_TIMEOUT_MS = 5000;

function toPort(value, fallback) {
  const n = value === undefined || value === '' ? fallback : Number(value);
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : null;
}

function validateConfig(input) {
  const host = String(input?.host || '').trim();
  const httpPort = toPort(input?.httpPort, 4316);
  const wsPort = toPort(input?.wsPort, 4317);
  if (!HOST_PATTERN.test(host) || !httpPort || !wsPort) return null;
  return { host, httpPort, wsPort };
}

// Strips OpenLP formatting tags ({b}...{/b}, {br}) and inline ChordPro chords ([G], [Am7]).
function cleanSlideText(text) {
  return String(text || '')
    .replace(/\{br\}/gi, '\n')
    .replace(/\{\/?[a-z0-9_-]+\}/gi, '')
    .replace(/\[[^\]\n]{1,8}\]/g, '')
    .replace(/\r\n?/g, '\n')
    .split('\n').map((line) => line.trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Returns the live slide's text, or '' for non-text items (images, presentations, media).
function extractLiveText(item) {
  const slides = Array.isArray(item?.slides) ? item.slides : [];
  const slide = slides.find((s) => s && s.selected);
  if (!slide) return '';
  const isText = TEXT_PLUGINS.has(item.name) || Object.prototype.hasOwnProperty.call(slide, 'chords');
  return isText ? cleanSlideText(slide.text) : '';
}

// Uses the standard WebSocket API (onopen/onmessage/...), so it runs on Node's built-in WebSocket
// (Node 22+, and inside the packaged Lyrics Bridge) or on the 'ws' package.
function createOpenLpFollower({ host, httpPort, wsPort, onText, onStatus, fetchImpl = fetch,
  WebSocketImpl = globalThis.WebSocket || require('ws') }) {
  let socket = null;
  let stopped = false;
  let retryTimer = null;
  let lastText = null;
  let seq = 0;

  const emit = (text) => {
    if (stopped || text === lastText) return;
    lastText = text;
    onText(text);
  };

  async function refresh() {
    const mySeq = ++seq;
    try {
      const res = await fetchImpl(`http://${host}:${httpPort}/api/v2/controller/live-items`, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      const text = res.ok ? extractLiveText(await res.json()) : '';
      if (mySeq === seq) emit(text); // drop out-of-order responses
    } catch (err) {
      if (mySeq === seq && !stopped) onStatus({ connected: true, error: `Live slide read failed: ${err.message}` });
    }
  }

  function connect() {
    if (stopped) return;
    const ws = new WebSocketImpl(`ws://${host}:${wsPort}/`);
    socket = ws;
    ws.binaryType = 'arraybuffer'; // OpenLP may send JSON as binary frames
    let lastError = '';
    const handshakeTimer = setTimeout(() => { lastError = 'Connection timed out'; ws.close(); }, HANDSHAKE_TIMEOUT_MS);
    ws.onopen = () => {
      clearTimeout(handshakeTimer);
      onStatus({ connected: true, error: '' });
    };
    ws.onmessage = (event) => {
      let results;
      const data = typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8');
      try { results = JSON.parse(data).results; } catch (_) { return; }
      if (!results) return;
      if (results.blank || results.theme || results.display || !results.item) {
        seq++; // cancel any in-flight read
        emit('');
      } else {
        refresh();
      }
    };
    ws.onerror = (event) => { lastError = event?.message || event?.error?.message || lastError || 'Connection failed'; };
    ws.onclose = () => {
      clearTimeout(handshakeTimer);
      if (stopped || ws !== socket) return;
      onStatus({ connected: false, error: `${lastError || 'Disconnected'} — retrying ${host}:${wsPort}` });
      retryTimer = setTimeout(connect, RECONNECT_MS);
    };
  }

  connect();
  return {
    stop() {
      stopped = true;
      clearTimeout(retryTimer);
      if (socket) socket.close();
    },
  };
}

module.exports = { HOST_PATTERN, toPort, validateConfig, cleanSlideText, extractLiveText, createOpenLpFollower };
