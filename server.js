#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// server.js  —  Reference Overlay  |  WebSocket + HTTP Server
// ─────────────────────────────────────────────────────────────────────────────
//
//  Usage:
//    npm start            (requires:  npm install  first)
//    node server.js
//    PORT=8080 node server.js   (optional custom port)
//
//  Then open in any browser on your network:
//    http://localhost:3333          ← operator control panel
//    http://<your-ip>:3333          ← tablet / phone remote
//
//  Each session ID (?session=...) isolates one operator's output from others.
//  All connected clients in the same session receive each other's messages.
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const http = require('http');
const fs   = require('fs');
const path = require('path');
const os   = require('os');
const crypto = require('crypto');
const axios = require('axios');
const cheerio = require('cheerio');
const { parseBibleGatewayPassage } = require('./lib/biblegateway');
const { PNG } = require('pngjs');
const openlp = require('./lib/openlp');
const freeshow = require('./lib/freeshow');
const verseview = require('./lib/verseview');
const { createBridgeKeyStore } = require('./lib/bridge-keys');
const { createSessionLockStore } = require('./lib/session-locks');
const { createSessionRetention } = require('./lib/session-retention');
const { createFeedbackHandler } = require('./lib/github-feedback');

const PORT = parseInt(process.env.PORT, 10) || 3333;
const ROOT = __dirname;
const MAX_SESSION_ID_LENGTH = 40;
const MIN_SESSION_ID_LENGTH = 6; // for new sessions; shorter ones with saved data keep working
const RETENTION_SWEEP_MS = 6 * 60 * 60 * 1000;
const MAX_WS_PAYLOAD_BYTES = 12 * 1024 * 1024;
const MAX_CLIENTS_PER_SESSION = 32;
// The server, not the browser, connects to OpenLP/FreeShow/VerseVIEW (avoids CORS and HTTPS mixed-content blocks).
// Set LYRICS_INTEGRATION=0 (or the older OPENLP_INTEGRATION=0) on internet-facing deployments
// to stop it making outbound connections.
const LYRICS_INTEGRATION_ENABLED = process.env.LYRICS_INTEGRATION !== '0' && process.env.OPENLP_INTEGRATION !== '0';
const LYRICS_SOURCES = {
  openlp: { name: 'OpenLP', validateConfig: openlp.validateConfig, createFollower: openlp.createOpenLpFollower },
  freeshow: { name: 'FreeShow', validateConfig: freeshow.validateConfig, createFollower: freeshow.createFreeShowFollower },
  verseview: { name: 'VerseVIEW', validateConfig: verseview.validateConfig, createFollower: verseview.createVerseViewFollower },
};
const lyricsSourceId = (value) => (Object.hasOwn(LYRICS_SOURCES, value) ? value : 'openlp');
const SESSION_DATA_DIR = process.env.SESSION_DATA_DIR
  ? path.resolve(process.env.SESSION_DATA_DIR)
  : path.join(ROOT, 'data', 'sessions');
const ALLOWED_WS_ACTIONS = new Set([
  'settings', 'session-settings-save', 'session-presets-save', 'show', 'clear', 'show-ticker', 'clear-ticker',
  'show-media', 'clear-media', 'media-window', 'openlp-config', 'bridge-key',
  'session-auth', 'session-unlock', 'session-pin',
]);

function createAssetVersion(files) {
  const hash = crypto.createHash('sha256');
  for (const file of files) hash.update(fs.readFileSync(path.join(ROOT, file)));
  return hash.digest('hex').slice(0, 12);
}

const CONTROL_ASSET_VERSION = createAssetVersion([
  'css/output.css', 'css/control-theme.css', 'css/control.css', 'css/control-panels.css',
  'js/data.js', 'js/whats-new.js', 'js/session-pin.js', 'js/monitor-stage.js', 'js/control-bible.js', 'js/control-verse-text.js',
  'js/control-settings.js', 'js/control-styles.js', 'js/control-content.js', 'js/control-presets.js', 'js/control-live.js', 'js/control.js',
]);
const OUTPUT_ASSET_VERSION = createAssetVersion(['css/output.css', 'js/output.js']);

const ATEM_PNG_EXPORT_ENABLED = process.env.ATEM_PNG_EXPORT !== '0';
const ATEM_PNG_EXPORT_PATH = process.env.ATEM_PNG_PATH
  ? path.resolve(process.env.ATEM_PNG_PATH)
  : path.join(ROOT, 'exports', 'atem-live.png');
const ATEM_PNG_WIDTH = Math.max(320, parseInt(process.env.ATEM_PNG_WIDTH || '1920', 10));
const ATEM_PNG_HEIGHT = Math.max(180, parseInt(process.env.ATEM_PNG_HEIGHT || '1080', 10));
// 16:9 square-pixel ATEM video modes a bridge can ask for: 720p, 1080, Ultra HD, 8K.
const ATEM_FRAME_SIZES = new Set(['1280x720', '1920x1080', '3840x2160', '7680x4320']);
const ATEM_PNG_MODE_RAW = String(process.env.ATEM_PNG_MODE || 'premultiplied').trim().toLowerCase();
const ATEM_PNG_MODE = (ATEM_PNG_MODE_RAW === 'straight' || ATEM_PNG_MODE_RAW === 'premultiplied')
  ? ATEM_PNG_MODE_RAW
  : 'premultiplied';
const ATEM_PNG_SESSION = String(process.env.ATEM_PNG_SESSION || '').trim();
const ATEM_PNG_SESSIONS = String(process.env.ATEM_PNG_SESSIONS || '').trim();
const ATEM_PNG_WEBHOOK_URL = String(process.env.ATEM_PNG_WEBHOOK_URL || '').trim();
const ATEM_PNG_WEBHOOK_TIMEOUT_MS = Math.max(500, parseInt(process.env.ATEM_PNG_WEBHOOK_TIMEOUT_MS || '4000', 10));
const ATEM_PNG_WEBHOOK_BEARER = String(process.env.ATEM_PNG_WEBHOOK_BEARER || '').trim();
const ATEM_PNG_WEBHOOK_SECRET = String(process.env.ATEM_PNG_WEBHOOK_SECRET || '').trim();
const ATEM_PNG_BASE_DIR = path.dirname(ATEM_PNG_EXPORT_PATH);
const ATEM_PNG_BASE_FILE = path.basename(ATEM_PNG_EXPORT_PATH);
const ATEM_PNG_BASE_STEM = ATEM_PNG_BASE_FILE.replace(/\.png$/i, '') || 'atem-live';

function normalizeSessionId(value) {
  const s = String(value || '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, MAX_SESSION_ID_LENGTH);
  return s || 'default';
}

function isValidSessionId(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= MAX_SESSION_ID_LENGTH
    && /^[a-zA-Z0-9_-]+$/.test(value);
}

function writeResponse(res, status, contentType, body, extraHeaders = {}) {
  const headers = {
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extraHeaders,
  };
  res.writeHead(status, headers);
  if (body != null) res.end(body);
  else res.end();
}

function sanitizeSessionForFile(value) {
  return normalizeSessionId(value).replace(/[^a-zA-Z0-9_-]/g, '_');
}

function getAtemExportPathForSession(sessionId) {
  const safe = sanitizeSessionForFile(sessionId);
  return path.join(ATEM_PNG_BASE_DIR, `${ATEM_PNG_BASE_STEM}-${safe}.png`);
}

function getAtemExportPathForSessionVariant(sessionId, variant) {
  const safe = sanitizeSessionForFile(sessionId);
  const v = String(variant || '').trim().toLowerCase();
  if (v !== 'straight' && v !== 'premultiplied') return getAtemExportPathForSession(sessionId);
  return path.join(ATEM_PNG_BASE_DIR, `${ATEM_PNG_BASE_STEM}-${safe}-${v}.png`);
}

function getAtemExportUrlForSession(sessionId) {
  return `/atem-live/${encodeURIComponent(normalizeSessionId(sessionId))}.png`;
}

function parsePinnedSessionList(value) {
  return String(value || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean) // drop blanks first: normalizeSessionId('') is 'default', which would pin it
    .map(s => normalizeSessionId(s));
}

// Sessions the server operator wants exported without a bridge (ATEM_PNG_SESSIONS). Empty: only bridged sessions.
const atemPngAllowedSessions = new Set([
  ...parsePinnedSessionList(ATEM_PNG_SESSIONS),
  ...(ATEM_PNG_SESSION ? [normalizeSessionId(ATEM_PNG_SESSION)] : []),
]);

let chromium = null;
let exportBrowser = null;
let warnedPlaywrightMissing = false;
const exportSessions = new Map(); // sessionId -> { context, page, timer, running, queued }
const sessionState = new Map(); // sessionId -> shared live state (for ws + polling fallback)

function getSessionSettingsPath(sessionId) {
  return path.join(SESSION_DATA_DIR, `${sanitizeSessionForFile(sessionId)}.json`);
}

function makeEmptySessionState() {
  return {
    settings: null,
    show: null,
    showTicker: null,
    showMedia: null,
    mediaWindow: null,
    overlayVisible: false,
    tickerVisible: false,
    mediaVisible: false,
    settingsUpdatedAt: 0,
    updatedAt: 0,
  };
}

function loadPersistedSessionState(sessionId) {
  const state = makeEmptySessionState();
  try {
    const stored = JSON.parse(fs.readFileSync(getSessionSettingsPath(sessionId), 'utf8'));
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return state;
    if (!stored.settings || typeof stored.settings !== 'object' || Array.isArray(stored.settings)) return state;
    const settingsUpdatedAt = Number(stored.updatedAt || 0);
    state.settingsUpdatedAt = Number.isFinite(settingsUpdatedAt) ? settingsUpdatedAt : 0;
    state.updatedAt = state.settingsUpdatedAt;
    state.settings = JSON.stringify({
      action: 'settings',
      settings: stored.settings,
      sessionSettings: stored.sessionSettings && typeof stored.sessionSettings === 'object'
        ? stored.sessionSettings
        : null,
      updatedAt: state.settingsUpdatedAt,
    });
  } catch (err) {
    if (err?.code !== 'ENOENT') console.warn(`  ⚠  Could not load settings for session "${sessionId}": ${err.message}`);
  }
  return state;
}

function persistSessionSettings(sessionId, settings, sessionSettings, updatedAt) {
  const target = getSessionSettingsPath(sessionId);
  const temporary = `${target}.${process.pid}.tmp`;
  const payload = JSON.stringify({
    version: 1,
    sessionId,
    updatedAt,
    settings,
    sessionSettings: sessionSettings && typeof sessionSettings === 'object' ? sessionSettings : null,
  }, null, 2);
  fs.mkdirSync(SESSION_DATA_DIR, { recursive: true });
  fs.writeFileSync(temporary, payload, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temporary, target);
}

function storeSessionSettings(state, sessionId, settings, sessionSettings) {
  if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return false;
  const updatedAt = Date.now();
  const snapshot = sessionSettings && typeof sessionSettings === 'object' && !Array.isArray(sessionSettings)
    ? sessionSettings
    : { settings };
  try {
    persistSessionSettings(sessionId, settings, snapshot, updatedAt);
  } catch (err) {
    console.warn(`  ⚠  Could not save settings for session "${sessionId}": ${err.message}`);
    return false;
  }
  state.settingsUpdatedAt = updatedAt;
  state.updatedAt = updatedAt;
  state.settings = JSON.stringify({ action: 'settings', settings, sessionSettings: snapshot, updatedAt });
  return true;
}

try {
  ({ chromium } = require('playwright'));
} catch (_) {
  chromium = null;
}

// YouVersion IDs from Glowstudent777/YouVersion-Core versions.json
const YOUVERSION_VERSION_IDS = {
  'AMP': 1588,
  'AMPC': 8,
  'ASV': 12,
  'B21': 1,
  'BIBEL.HEUTE': 877,
  'BKR': 15,
  'CPDV': 42,
  'CSP': 449,
  'DELUT': 51,
  'HFA': 73,
  'ICL00D': 1196,
  'KJV': 1,
  'LUTHEUTE': 999,
  'MB20': 328,
  'NIV': 111,
  'NLT': 116,
  'GNV': 2163,
  'HINOVBSI': 1683,
  'TAOVBSI': 339,
  'IRVTEL': 1895,
  'MALOVBSI': 1693,
  'MALCLBSI': 1685,
  'NPK': 413,
  'NR06': 122,
  'SEB': 1944,
  'SEBDT': 1944,
  'SLB': 102,
  'SNC': 392,
  'SSV': 331,
  'VULG': 823,
};

// ── MIME types ────────────────────────────────────────────────────────────────
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'application/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
  '.woff2':'font/woff2',
  '.woff': 'font/woff',
  '.txt':  'text/plain; charset=utf-8',
  '.xml':  'application/xml; charset=utf-8',
};

// ── HTTP Server ───────────────────────────────────────────────────────────────
const handleFeedback = createFeedbackHandler({
  token: String(process.env.GITHUB_FEEDBACK_TOKEN || '').trim(),
  repo: String(process.env.GITHUB_FEEDBACK_REPO || 'jabez4jc/Overlay').trim(),
  branch: String(process.env.GITHUB_FEEDBACK_BRANCH || 'feedback-uploads').trim(),
});

const server = http.createServer(async (req, res) => {
  const reqUrl = new URL(req.url || '/', 'http://localhost');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  if (req.method === 'POST' && reqUrl.pathname === '/api/feedback') {
    handleFeedback(req, res);
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    writeResponse(res, 405, 'text/plain; charset=utf-8', 'Method Not Allowed', { Allow: 'GET, HEAD' });
    return;
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && reqUrl.pathname === '/api/state') {
    const rawSessionId = reqUrl.searchParams.get('session') || 'default';
    if (!isValidSessionId(rawSessionId)) {
      writeResponse(res, 400, 'application/json; charset=utf-8', JSON.stringify({ code: 400, message: 'Invalid session ID' }));
      return;
    }
    const sessionId = normalizeSessionId(rawSessionId);
    if (sessionExists(sessionId)) retention.touch(sessionId); // outputs that only poll are still use
    const state = getState(sessionId);
    const parsePayload = (raw) => {
      if (!raw) return null;
      try { return JSON.parse(raw); } catch (_) { return null; }
    };

    const settingsMsg = parsePayload(state.settings);
    const showMsg = parsePayload(state.show);
    const showTickerMsg = parsePayload(state.showTicker);

    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
    const responseBody = JSON.stringify({
      sessionId,
      updatedAt: state.updatedAt || 0,
      settingsUpdatedAt: state.settingsUpdatedAt || 0,
      overlayVisible: !!state.overlayVisible,
      tickerVisible: !!state.tickerVisible,
      // ponytail: media image is not included here (it can be MBs and outputs poll every 750ms);
      // outputs receive it over WebSocket only.
      mediaVisible: !!state.mediaVisible,
      settings: (settingsMsg && typeof settingsMsg === 'object') ? (settingsMsg.settings || settingsMsg) : null,
      sessionSettings: settingsMsg?.sessionSettings || null,
      show: showMsg?.data || null,
      showTicker: showTickerMsg?.data || null,
    });
    if (req.method === 'HEAD') res.end();
    else res.end(responseBody);
    return;
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && reqUrl.pathname === '/atem-live.png') {
    const rawSession = reqUrl.searchParams.get('session');
    if (!rawSession) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('Session is required. Use /atem-live/<session>.png or /atem-live.png?session=<session>.');
      return;
    }
    if (!isValidSessionId(rawSession)) {
      writeResponse(res, 400, 'text/plain; charset=utf-8', 'Invalid session ID');
      return;
    }
    const requestedSession = normalizeSessionId(rawSession);
    const alphaMode = String(reqUrl.searchParams.get('alpha') || '').trim().toLowerCase();
    const target = (alphaMode === 'straight' || alphaMode === 'premultiplied')
      ? getAtemExportPathForSessionVariant(requestedSession, alphaMode)
      : getAtemExportPathForSession(requestedSession);
    fs.readFile(target, (err, data) => {
      if (err) {
        if (ATEM_PNG_EXPORT_ENABLED) {
          try {
            writeTransparentPng(target, ATEM_PNG_WIDTH, ATEM_PNG_HEIGHT);
            data = fs.readFileSync(target);
          } catch (_) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end('ATEM export not found');
            return;
          }
        } else {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end('ATEM export not found');
          return;
        }
      }
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
        'Pragma': 'no-cache',
        'Expires': '0',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    });
    return;
  }

  const atemSessionMatch = /^\/atem-live\/([^\/]+)\.png$/i.exec(reqUrl.pathname || '');
  if ((req.method === 'GET' || req.method === 'HEAD') && atemSessionMatch) {
    let decodedSession = '';
    try { decodedSession = decodeURIComponent(atemSessionMatch[1] || ''); } catch (_) {}
    if (!isValidSessionId(decodedSession)) {
      writeResponse(res, 400, 'text/plain; charset=utf-8', 'Invalid session ID');
      return;
    }
    const requestedSession = normalizeSessionId(decodedSession);
    const alphaMode = String(reqUrl.searchParams.get('alpha') || '').trim().toLowerCase();
    const target = (alphaMode === 'straight' || alphaMode === 'premultiplied')
      ? getAtemExportPathForSessionVariant(requestedSession, alphaMode)
      : getAtemExportPathForSession(requestedSession);
    fs.readFile(target, (err, data) => {
      if (err) {
        if (ATEM_PNG_EXPORT_ENABLED) {
          try {
            writeTransparentPng(target, ATEM_PNG_WIDTH, ATEM_PNG_HEIGHT);
            data = fs.readFileSync(target);
          } catch (_) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end('ATEM export not found');
            return;
          }
        } else {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end('ATEM export not found');
          return;
        }
      }
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
        'Pragma': 'no-cache',
        'Expires': '0',
      });
      res.end(req.method === 'HEAD' ? undefined : data);
    });
    return;
  }

  // BibleGateway verse proxy endpoint (used by control.js lookup)
  if (req.method === 'GET' && reqUrl.pathname === '/api/verse') {
    const book    = (reqUrl.searchParams.get('book') || '').trim();
    const chapter = (reqUrl.searchParams.get('chapter') || '').trim();
    const verses  = (reqUrl.searchParams.get('verses') || '').trim();
    const version = (reqUrl.searchParams.get('version') || 'KJV').trim().toUpperCase();

    if (!book || !chapter || !verses) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ code: 400, message: 'Missing required params: book, chapter, verses' }));
      return;
    }

    // Guard against garbage input before forwarding to BibleGateway
    if (book.length > 40 || version.length > 20 || !/^[0-9]{1,3}$/.test(chapter)
      || !/^[0-9]+(?:[-,][0-9]+)*$/.test(verses) || verses.length > 80) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ code: 400, message: 'Invalid verse reference format' }));
      return;
    }

    try {
      const result = await getBibleGatewayVerse(book, `${chapter}:${verses}`, version);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      res.end(JSON.stringify(result));
      return;
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        code: 502,
        message: 'Verse lookup failed',
        detail: err && err.message ? err.message : 'Unknown error',
      }));
      return;
    }
  }

  // YouVersion verse proxy endpoint (used as an extra free fallback source)
  if (req.method === 'GET' && reqUrl.pathname === '/api/youversion') {
    const book      = (reqUrl.searchParams.get('book') || '').trim();
    const bookAlias = (reqUrl.searchParams.get('book_alias') || '').trim().toUpperCase();
    const chapter   = (reqUrl.searchParams.get('chapter') || '').trim();
    const verses    = (reqUrl.searchParams.get('verses') || '').trim();
    const version   = (reqUrl.searchParams.get('version') || 'NIV').trim().toUpperCase();

    if (!book || !chapter || !verses) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ code: 400, message: 'Missing required params: book, chapter, verses' }));
      return;
    }

    if (!/^[0-9]+$/.test(chapter) || !/^[0-9]+$/.test(verses)) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ code: 400, message: 'chapter and verses must be numeric' }));
      return;
    }

    try {
      const result = await getYouVersionVerse({
        book,
        bookAlias: bookAlias || null,
        chapter: parseInt(chapter, 10),
        verse: parseInt(verses, 10),
        version,
      });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-cache',
      });
      res.end(JSON.stringify(result));
      return;
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({
        code: 502,
        message: 'YouVersion lookup failed',
        detail: err && err.message ? err.message : 'Unknown error',
      }));
      return;
    }
  }

  // Strip query string, resolve relative paths, prevent directory traversal
  let rawPath = '';
  try { rawPath = decodeURIComponent(reqUrl.pathname); } catch (_) {
    writeResponse(res, 400, 'text/plain; charset=utf-8', 'Bad Request');
    return;
  }
  const safePath = path.posix.normalize(rawPath);
  // The home page greets visitors; a link with a session (or "?new" from New Session) opens the control page.
  const opensControl = reqUrl.searchParams.has('session') || reqUrl.searchParams.has('new');
  const publicPath = safePath === '/' ? (opensControl ? '/index.html' : '/home.html') : safePath;
  const isPublicFile = publicPath === '/index.html'
    || publicPath === '/home.html'
    || publicPath === '/output.html'
    || publicPath === '/favicon.svg'
    || publicPath === '/robots.txt'
    || publicPath === '/sitemap.xml'
    || publicPath.startsWith('/css/')
    || publicPath.startsWith('/js/')
    || publicPath.startsWith('/assets/');
  if (!isPublicFile || publicPath.includes('/.') || publicPath.includes('\\')) {
    writeResponse(res, 404, 'text/plain; charset=utf-8', '404 Not Found');
    return;
  }
  const filePath = path.join(ROOT, publicPath.slice(1));

  fs.readFile(filePath, (err, data) => {
    if (err) {
      writeResponse(res, 404, 'text/plain; charset=utf-8', '404 Not Found');
      return;
    }
    let responseData = data;
    if (publicPath === '/index.html') {
      responseData = Buffer.from(data.toString('utf8').replaceAll('__CONTROL_ASSET_VERSION__', CONTROL_ASSET_VERSION));
    } else if (publicPath === '/output.html') {
      responseData = Buffer.from(data.toString('utf8').replaceAll('__OUTPUT_ASSET_VERSION__', OUTPUT_ASSET_VERSION));
    }
    const ext  = path.extname(filePath).toLowerCase();
    const mime = MIME[ext] || 'application/octet-stream';
    const isVersionedAsset = reqUrl.searchParams.has('v') && (publicPath.startsWith('/css/') || publicPath.startsWith('/js/'));
    res.writeHead(200, {
      'Content-Type':  mime,
      'Cache-Control': isVersionedAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : responseData);
  });
});

async function getBibleGatewayVerse(book, passage, version = 'KJV') {
  // Mirrors Glowstudent777/BibleGateway-API-NPM getVerse() logic.
  const url = `https://www.biblegateway.com/passage/?search=${encodeURIComponent(book + ' ' + passage)}&version=${encodeURIComponent(version)}`;
  const response = await axios.get(url, {
    timeout: 15000,
    headers: {
      // Browser-like UA reduces anti-bot false positives.
      'User-Agent': 'Mozilla/5.0 (compatible; Overlay/2.0; +https://github.com/jabez4jc/Overlay)',
    },
  });
  const { passage: passageText, footnotes } = parseBibleGatewayPassage(response.data);
  if (!passageText) {
    throw new Error(`Could not find passage ${book} ${passage} ${version}`);
  }

  const payload = {
    citation: `${book} ${passage} ${version}`,
    passage: passageText,
  };
  if (footnotes) payload.footnotes = footnotes;
  return payload;
}

function cleanYouVersionText(html) {
  return String(html || '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s+([)"”'’\]\}])/g, '$1')
    .replace(/([.,;:!?'"”’\)\]\}])(?=[A-Za-z0-9(\[\{])/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

function resolveYouVersion(version) {
  const parsed = parseInt(String(version), 10);
  if (!Number.isNaN(parsed)) return { id: parsed, key: String(version) };
  const key = String(version || 'NIV').toUpperCase();
  return { id: YOUVERSION_VERSION_IDS[key] || 111, key };
}

async function getYouVersionVerse({ book, bookAlias, chapter, verse, version }) {
  const { id: versionId, key: versionKey } = resolveYouVersion(version);
  const alias = (bookAlias || '').trim().toUpperCase();
  if (!alias) throw new Error('Missing/invalid book alias');

  const url = `https://www.bible.com/bible/${versionId}/${alias}.${chapter}.${verse}`;
  const response = await axios.get(url, {
    timeout: 15000,
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; Overlay/2.0; +https://github.com/jabez4jc/Overlay)',
      'Accept-Language': 'en-US,en;q=0.9',
    },
  });
  const $ = cheerio.load(response.data);

  // Primary parse path: __NEXT_DATA__ (same strategy as YouVersion-Core)
  const nextScript = $('script#__NEXT_DATA__').first();
  if (nextScript.length) {
    const json = JSON.parse(nextScript.html() || '{}');
    const verseData = json?.props?.pageProps?.verses?.[0];
    if (verseData?.content) {
      const text = cleanYouVersionText(cheerio.load(verseData.content).text());
      if (text) {
        const citation = verseData?.reference?.human || `${book} ${chapter}:${verse} ${versionKey}`;
        return { citation, passage: text };
      }
    }
  }

  // Fallback parse path
  const text = cleanYouVersionText($('.text-17').first().text());
  if (!text) throw new Error(`Could not find passage ${book} ${chapter}:${verse} ${versionKey}`);
  return { citation: `${book} ${chapter}:${verse} ${versionKey}`, passage: text };
}

// ── WebSocket Server ──────────────────────────────────────────────────────────
let WebSocketServer;
try {
  ({ WebSocketServer } = require('ws'));
} catch (_) {
  // 'ws' not installed — start HTTP-only mode
  server.listen(PORT, '0.0.0.0', printBanner);
  console.warn('\n  ⚠  WebSocket disabled: run "npm install" to enable remote control.\n');
  return;
}

const wss = new WebSocketServer({
  server,
  maxPayload: MAX_WS_PAYLOAD_BYTES,
  perMessageDeflate: false,
});

// Drops connections that stopped answering (a sleeping laptop, lost Wi-Fi, a crashed OBS or bridge)
// so their session is freed. Browsers and the bridge answer pings on their own.
const WS_HEARTBEAT_MS = parseInt(process.env.WS_HEARTBEAT_MS, 10) || 30000;
wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
});
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; } // 'close' fires, which leaves the room or drops the bridge
    ws.isAlive = false;
    try { ws.ping(); } catch (_) {}
  }
}, WS_HEARTBEAT_MS).unref();

// rooms:        Map<sessionId, Set<WebSocket>>
// sessionState: Map<sessionId, { settings: string|null, show: string|null }>
//   'show' stores only the last 'show' payload — 'clear' does NOT overwrite it,
//   so late-joining output clients (OBS Browser Source) always receive the last
//   live overlay state, not an empty clear.
const rooms        = new Map();
const EMPTY_ROOM_GRACE_MS = 60 * 1000;
const emptyRoomTimers = new Map(); // sessionId -> timer

function getState(sessionId) {
  if (!sessionState.has(sessionId)) {
    sessionState.set(sessionId, loadPersistedSessionState(sessionId));
  }
  return sessionState.get(sessionId);
}

function joinRoom(sessionId, ws) {
  retention.touch(sessionId);
  clearTimeout(emptyRoomTimers.get(sessionId));
  emptyRoomTimers.delete(sessionId);
  if (!rooms.has(sessionId)) rooms.set(sessionId, new Set());
  rooms.get(sessionId).add(ws);
}

function leaveRoom(ws) {
  for (const [id, clients] of rooms) {
    if (clients.delete(ws)) retention.touch(id); // inactivity counts from the last disconnect
    if (clients.size === 0) {
      rooms.delete(id);
      // Reloading the only page empties the room for a moment: what is on air must survive that.
      emptyRoomTimers.set(id, setTimeout(() => {
        emptyRoomTimers.delete(id);
        sessionState.delete(id);
        stopOpenLp(id, false);
        clearExportSession(id);
      }, EMPTY_ROOM_GRACE_MS).unref());
    }
  }
}

function broadcastToRoom(sessionId, payload, sender) {
  const clients = rooms.get(sessionId);
  if (!clients) return;
  for (const client of clients) {
    // A control page that has not entered the PIN gets nothing from its session.
    if (client.overlayRole === 'control' && !client.overlayAuthed) continue;
    if (client !== sender && client.readyState === 1 /* OPEN */) {
      try { client.send(payload); } catch (_) {}
    }
  }
}

// Tells a page that just connected what is on air, so it also clears what is not.
function sendLiveState(ws, state) {
  const messages = [
    state.overlayVisible && state.show ? state.show : JSON.stringify({ action: 'clear' }),
    state.tickerVisible && state.showTicker ? state.showTicker : JSON.stringify({ action: 'clear-ticker' }),
    state.mediaVisible && state.showMedia ? state.showMedia : JSON.stringify({ action: 'clear-media' }),
    state.mediaVisible && state.showMedia ? state.mediaWindow : null,
  ];
  for (const message of messages) {
    if (message) try { ws.send(message); } catch (_) {}
  }
}

// ── Lyrics follower: OpenLP, FreeShow or VerseVIEW (one per session) ─────────────────────────────────
const openLpFollowers = new Map(); // sessionId -> { follower, config, status }

function getOpenLpStatusMessage(sessionId, error = '') {
  const entry = openLpFollowers.get(sessionId);
  return JSON.stringify({
    action: 'openlp-status',
    following: !!entry,
    connected: !!entry?.status.connected,
    error: error || entry?.status.error || '',
    text: entry?.status.text || '',
    config: entry ? { ...entry.config, password: undefined } : null, // never echo the API password
    bridge: getBridgeStatus(sessionId),
  });
}

// ── Overlay Lyrics Bridge (companion app pushing OpenLP/FreeShow/VerseVIEW lyrics over the internet) ──
// The app connects with role=bridge and authenticates with a bridge key (not the Session ID).
// It may only report the lyrics app's state; lyrics reach outputs only while a control follows 'bridge'.
const bridgeKeys = createBridgeKeyStore(path.join(SESSION_DATA_DIR, 'bridge-keys.store'));
const bridges = new Map(); // sessionId -> { ws, source, connected, error, text }
const BRIDGE_AUTH_TIMEOUT_MS = 5000;
const BRIDGE_MAX_MESSAGE_BYTES = 16 * 1024;
const BRIDGE_OFFLINE_ERROR = 'Lyrics Bridge app is offline — waiting for it to connect.';

function getBridgeStatus(sessionId) {
  const bridge = bridges.get(sessionId);
  return {
    keySet: bridgeKeys.hasKey(sessionId),
    online: !!bridge,
    source: bridge?.source || '',
    appConnected: !!bridge?.connected,
    error: bridge?.error || '',
  };
}

function bridgeFollowStatus(sessionId) {
  const bridge = bridges.get(sessionId);
  if (!bridge) return { connected: false, error: BRIDGE_OFFLINE_ERROR };
  return { connected: bridge.connected, error: bridge.error };
}

function startBridgeFollow(sessionId) {
  stopOpenLp(sessionId, false);
  const text = bridges.get(sessionId)?.text || '';
  const entry = { config: { source: 'bridge' }, status: { ...bridgeFollowStatus(sessionId), text }, follower: { stop() {} } };
  openLpFollowers.set(sessionId, entry);
  if (text) pushLyrics(sessionId, text, 'bridge');
  broadcastToControls(sessionId, getOpenLpStatusMessage(sessionId), null);
}

// Called whenever the bridge's state changes (or it connects/disconnects).
function onBridgeUpdate(sessionId) {
  const entry = openLpFollowers.get(sessionId);
  if (entry && entry.config.source === 'bridge') {
    Object.assign(entry.status, bridgeFollowStatus(sessionId));
    const bridge = bridges.get(sessionId);
    if (bridge && bridge.text !== entry.status.text) {
      entry.status.text = bridge.text;
      pushLyrics(sessionId, bridge.text, 'bridge');
    }
  }
  broadcastToControls(sessionId, getOpenLpStatusMessage(sessionId), null);
}

function closeBridge(sessionId, code, reason) {
  const bridge = bridges.get(sessionId);
  if (!bridge) return;
  bridges.delete(sessionId);
  try { bridge.ws.close(code, reason); } catch (_) {}
  onBridgeUpdate(sessionId);
}

function handleBridgeConnection(ws) {
  let sessionId = null;
  const authTimer = setTimeout(() => ws.close(4001, 'Bridge key required'), BRIDGE_AUTH_TIMEOUT_MS);

  ws.on('message', (raw) => {
    if (raw.length > BRIDGE_MAX_MESSAGE_BYTES) return;
    let msg;
    try { msg = JSON.parse(raw); } catch (_) { return; }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;

    if (!sessionId) {
      if (msg.action !== 'bridge-hello') return;
      const found = bridgeKeys.lookup(msg.key);
      clearTimeout(authTimer);
      if (!found) {
        ws.close(4001, 'Invalid bridge key');
        return;
      }
      sessionId = found;
      if (bridges.has(sessionId)) closeBridge(sessionId, 4002, 'Another Lyrics Bridge connected for this session');
      bridges.set(sessionId, { ws, source: '', connected: false, error: '', text: '' });
      console.log(`  [WS+] bridge   session=${sessionId}`);
      try { ws.send(JSON.stringify({ action: 'bridge-welcome' })); } catch (_) {}
      onBridgeUpdate(sessionId);
      return;
    }

    const bridge = bridges.get(sessionId);
    if (!bridge || bridge.ws !== ws || msg.action !== 'bridge-state') return;
    bridge.source = lyricsSourceId(msg.source);
    bridge.connected = !!msg.connected;
    bridge.error = String(msg.error || '').slice(0, 300);
    bridge.text = freeshow.cleanText(String(msg.text || '').slice(0, 4000));
    const wantsAtem = msg.atem === true; // the bridge uploads each new PNG to an ATEM media pool
    const atemSize = wantsAtem && ATEM_FRAME_SIZES.has(msg.atemSize) ? msg.atemSize : ''; // the ATEM's video mode
    const rerender = wantsAtem && (!bridge.atem || atemSize !== bridge.atemSize);
    bridge.atem = wantsAtem;
    bridge.atemSize = atemSize;
    if (rerender) schedulePngExport(sessionId);
    onBridgeUpdate(sessionId);
  });

  const onGone = () => {
    clearTimeout(authTimer);
    if (sessionId && bridges.get(sessionId)?.ws === ws) {
      bridges.delete(sessionId);
      console.log(`  [WS-] bridge   session=${sessionId}`);
      onBridgeUpdate(sessionId);
    }
  };
  ws.on('close', onGone);
  ws.on('error', onGone);
}

function pushLyrics(sessionId, text, source) {
  const state = getState(sessionId);
  let payload;
  if (text) {
    const lines = Math.min(6, text.split('\n').length);
    payload = JSON.stringify({
      action: 'show',
      data: { type: 'custom', source, line1: text, line2: '', customLines: lines, customInputLineCount: lines },
    });
    state.show = payload;
    state.overlayVisible = true;
  } else {
    payload = JSON.stringify({ action: 'clear' });
    state.overlayVisible = false;
  }
  state.updatedAt = Date.now();
  schedulePngExport(sessionId);
  broadcastToRoom(sessionId, payload, null);
}

function stopOpenLp(sessionId, clearLyrics) {
  const entry = openLpFollowers.get(sessionId);
  if (!entry) return;
  entry.follower.stop();
  openLpFollowers.delete(sessionId);
  if (clearLyrics && entry.status.text) pushLyrics(sessionId, '');
}

function startOpenLp(sessionId, config) {
  stopOpenLp(sessionId, false);
  const entry = { config, status: { connected: false, error: '', text: '' } };
  const sendStatus = () => broadcastToControls(sessionId, getOpenLpStatusMessage(sessionId), null);
  openLpFollowers.set(sessionId, entry);
  entry.follower = LYRICS_SOURCES[config.source].createFollower({
    ...config,
    onStatus: ({ connected, error }) => {
      entry.status.connected = connected;
      entry.status.error = error;
      sendStatus();
    },
    onText: (text) => {
      entry.status.text = text;
      pushLyrics(sessionId, text, config.source);
      sendStatus();
    },
  });
  sendStatus();
}

// ── Session PIN ─────────────────────────────────────────────────────────────
// Locks a session's control pages (not its outputs) to people who know the PIN.
const sessionLocks = createSessionLockStore(path.join(SESSION_DATA_DIR, 'session-locks.store'));

// ── Retention of unused sessions ────────────────────────────────────────────
function sessionExists(sessionId) {
  return sessionLocks.isLocked(sessionId) || fs.existsSync(getSessionSettingsPath(sessionId));
}

function listStoredSessionIds() {
  let files = [];
  try { files = fs.readdirSync(SESSION_DATA_DIR); } catch (_) {}
  return [
    ...files.filter((f) => /^[a-zA-Z0-9_-]+\.json$/.test(f)).map((f) => f.slice(0, -5)),
    ...sessionLocks.ids(),
    ...bridgeKeys.ids(),
  ];
}

function deleteStoredSession(sessionId) {
  fs.rmSync(getSessionSettingsPath(sessionId), { force: true });
  for (const variant of ['', 'straight', 'premultiplied']) {
    fs.rmSync(getAtemExportPathForSessionVariant(sessionId, variant), { force: true });
  }
  bridgeKeys.revoke(sessionId);
  sessionLocks.removePin(sessionId);
  sessionState.delete(sessionId);
}

const retention = createSessionRetention(path.join(SESSION_DATA_DIR, 'session-activity.store'), {
  listIds: listStoredSessionIds,
  isLocked: sessionLocks.isLocked,
  isInUse: (sessionId) => rooms.has(sessionId) || bridges.has(sessionId),
  remove: deleteStoredSession,
});

function sweepSessions() {
  const expired = retention.sweep();
  if (expired.length) console.log(`  Deleted ${expired.length} unused session(s): ${expired.join(', ')}`);
}
sweepSessions();
setInterval(sweepSessions, RETENTION_SWEEP_MS).unref();
const SESSION_LOCK_ACTIONS = new Set(['session-auth', 'session-unlock', 'session-pin']);
// ponytail: wrong-PIN counts live in memory, so a restart resets them; persist them if that matters.
const pinFailures = new Map(); // session id -> { count, until }
const PIN_FREE_TRIES = 5;

function pinWaitSeconds(sessionId) {
  const failures = pinFailures.get(sessionId);
  return failures && failures.until > Date.now() ? Math.ceil((failures.until - Date.now()) / 1000) : 0;
}

function notePinFailure(sessionId) {
  const failures = pinFailures.get(sessionId) || { count: 0, until: 0 };
  failures.count += 1;
  // After 5 wrong PINs: wait 30 s, doubling with each further miss, up to 15 minutes.
  if (failures.count >= PIN_FREE_TRIES) failures.until = Date.now() + Math.min(15 * 60e3, 30e3 * 2 ** (failures.count - PIN_FREE_TRIES));
  pinFailures.set(sessionId, failures);
}

function sendLockState(ws, sessionId, extra = {}) {
  try {
    ws.send(JSON.stringify({ action: 'session-lock', locked: sessionLocks.isLocked(sessionId), authed: !!ws.overlayAuthed, ...extra }));
  } catch (_) {}
}

// What a control page gets once it may control the session.
function sendControlWelcome(ws, sessionId) {
  const state = getState(sessionId);
  try {
    if (state.settings) {
      const settings = getControlSettingsMessage(state);
      if (settings) ws.send(settings);
    } else {
      ws.send(JSON.stringify({ action: 'settings-required' }));
    }
    sendLiveState(ws, state);
    ws.send(getOpenLpStatusMessage(sessionId));
  } catch (_) {}
}

function unlockControl(ws, sessionId, extra = {}) {
  ws.overlayAuthed = true;
  sendLockState(ws, sessionId, extra);
  sendControlWelcome(ws, sessionId);
}

function sessionControls(sessionId) {
  return [...(rooms.get(sessionId) || [])].filter((client) => client.overlayRole === 'control');
}

function handleSessionLockMessage(ws, sessionId, msg) {
  if (msg.action === 'session-auth') { // a device token saved from an earlier unlock
    if (ws.overlayAuthed) sendLockState(ws, sessionId);
    else if (sessionLocks.checkToken(sessionId, msg.token)) unlockControl(ws, sessionId);
    else sendLockState(ws, sessionId, { tokenRejected: true });
    return;
  }
  if (msg.action === 'session-unlock') {
    if (ws.overlayAuthed) { sendLockState(ws, sessionId); return; }
    const wait = pinWaitSeconds(sessionId);
    if (wait) { sendLockState(ws, sessionId, { error: `Too many wrong PINs. Try again in ${wait} seconds.` }); return; }
    const token = sessionLocks.checkPin(sessionId, msg.pin);
    if (!token) {
      notePinFailure(sessionId);
      sendLockState(ws, sessionId, { error: 'Wrong PIN.' });
      return;
    }
    pinFailures.delete(sessionId);
    console.log(`  [PIN] unlocked session=${sessionId}`);
    unlockControl(ws, sessionId, { token });
    return;
  }
  // session-pin: set, change or remove the PIN. Only a control page that may control the session.
  if (!ws.overlayAuthed) return;
  if (msg.op === 'remove') {
    sessionLocks.removePin(sessionId);
    pinFailures.delete(sessionId);
    console.log(`  [PIN] removed session=${sessionId}`);
    for (const client of sessionControls(sessionId)) {
      if (client.overlayAuthed) sendLockState(client, sessionId);
      else unlockControl(client, sessionId);
    }
    return;
  }
  if (msg.op !== 'set') return;
  let token;
  try {
    token = sessionLocks.setPin(sessionId, msg.pin);
  } catch (err) {
    sendLockState(ws, sessionId, { error: err.message });
    return;
  }
  pinFailures.delete(sessionId);
  console.log(`  [PIN] set session=${sessionId}`);
  // Every other control page, including one that took the session over, must now enter the PIN.
  for (const client of sessionControls(sessionId)) {
    if (client === ws) continue;
    client.overlayAuthed = false;
    sendLockState(client, sessionId);
  }
  sendLockState(ws, sessionId, { token, pinSet: true });
}

function broadcastToControls(sessionId, payload, sender) {
  const clients = rooms.get(sessionId);
  if (!clients) return;
  for (const client of clients) {
    if (client !== sender && client.overlayRole === 'control' && client.overlayAuthed && client.readyState === 1) {
      try { client.send(payload); } catch (_) {}
    }
  }
}

function getControlSettingsMessage(state) {
  if (!state.settings) return null;
  try {
    const message = JSON.parse(state.settings);
    return JSON.stringify({
      action: 'session-settings',
      settings: message.settings || null,
      sessionSettings: message.sessionSettings || null,
      updatedAt: message.updatedAt || state.settingsUpdatedAt || 0,
    });
  } catch (_) {
    return null;
  }
}

function sendSessionSaveAck(ws, requestId, ok, message, updatedAt = 0) {
  if (!requestId || typeof requestId !== 'string' || requestId.length > 100) return;
  try {
    ws.send(JSON.stringify({
      action: 'session-save-ack',
      requestId,
      ok: !!ok,
      message: message || (ok ? 'Saved' : 'Save failed'),
      updatedAt: Number(updatedAt || 0),
    }));
  } catch (_) {}
}

function shouldExportSession(sessionId) {
  const id = normalizeSessionId(sessionId);
  // Rendering costs a headless browser per session, so only for a bridge uploading to an ATEM or an operator-listed session.
  return !!bridges.get(id)?.atem || atemPngAllowedSessions.has(id);
}

function writeTransparentPng(filePath, width, height) {
  const png = new PNG({ width, height });
  png.data.fill(0);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, PNG.sync.write(png));
}

wss.on('connection', (ws, req) => {
  const params    = new URLSearchParams((req.url || '').split('?')[1] || '');
  const rawSessionId = params.get('session') || 'default';
  const sessionId = normalizeSessionId(rawSessionId);
  const role      = params.get('role') || 'unknown';

  if (role === 'bridge') {
    handleBridgeConnection(ws);
    return;
  }

  if (!isValidSessionId(rawSessionId) || (role !== 'control' && role !== 'output')) {
    ws.close(1008, 'Invalid connection parameters');
    return;
  }

  if (role === 'control' && sessionId.length < MIN_SESSION_ID_LENGTH && !sessionExists(sessionId)) {
    ws.close(1008, `Session ID needs at least ${MIN_SESSION_ID_LENGTH} characters`);
    return;
  }

  if ((rooms.get(sessionId)?.size || 0) >= MAX_CLIENTS_PER_SESSION) {
    ws.close(1013, 'Session is full');
    return;
  }

  joinRoom(sessionId, ws);
  ws.overlayRole = role;
  const room = rooms.get(sessionId);
  console.log(`  [WS+] ${role.padEnd(8)} session=${sessionId}  (room: ${room ? room.size : 0} clients)`);

  if (role === 'control') {
    // A control page in a PIN-locked session gets nothing else until it unlocks.
    ws.overlayAuthed = !sessionLocks.isLocked(sessionId);
    sendLockState(ws, sessionId);
    if (ws.overlayAuthed) sendControlWelcome(ws, sessionId);
  } else {
    const state = getState(sessionId);
    if (state.settings) try { ws.send(state.settings); } catch (_) {}
    sendLiveState(ws, state);
  }

  ws.on('message', raw => {
    if (role !== 'control') return;
    try {
      const msg = JSON.parse(raw);
      if (!msg || typeof msg !== 'object' || Array.isArray(msg) || !ALLOWED_WS_ACTIONS.has(msg.action)) return;
      if (SESSION_LOCK_ACTIONS.has(msg.action)) {
        handleSessionLockMessage(ws, sessionId, msg);
        return;
      }
      if (!ws.overlayAuthed) {
        if (msg.requestId) sendSessionSaveAck(ws, msg.requestId, false, 'This session is locked with a PIN');
        return;
      }
      const state = getState(sessionId);
      if (msg.action === 'session-settings-save') {
        if (!msg.settings || typeof msg.settings !== 'object' || Array.isArray(msg.settings)) return;
        if (msg.initializeOnly && state.settings) {
          const currentSettings = getControlSettingsMessage(state);
          if (currentSettings) {
            try { ws.send(currentSettings); } catch (_) {}
          }
          sendSessionSaveAck(ws, msg.requestId, true, 'Session settings already initialized', state.settingsUpdatedAt);
          return;
        }
        if (!storeSessionSettings(state, sessionId, msg.settings, msg.sessionSettings)) {
          sendSessionSaveAck(ws, msg.requestId, false, 'The server could not write the session settings to disk');
          return;
        }
        const savedSettings = getControlSettingsMessage(state);
        if (savedSettings) broadcastToControls(sessionId, savedSettings, ws);
        for (const client of rooms.get(sessionId) || []) { // outputs stop polling while connected
          if (client.overlayRole === 'output' && client.readyState === 1) try { client.send(state.settings); } catch (_) {}
        }
        sendSessionSaveAck(ws, msg.requestId, true, 'Session settings saved on server', state.settingsUpdatedAt);
        return;
      } else if (msg.action === 'session-presets-save') {
        const presets = msg.presets;
        if (!presets || typeof presets !== 'object' || Array.isArray(presets)
          || !Array.isArray(presets.overlay) || !Array.isArray(presets.ticker)) {
          sendSessionSaveAck(ws, msg.requestId, false, 'The preset payload is invalid');
          return;
        }
        const currentRaw = getControlSettingsMessage(state);
        const current = currentRaw ? JSON.parse(currentRaw) : null;
        if (!current?.settings) {
          sendSessionSaveAck(ws, msg.requestId, false, 'Session settings have not been initialized');
          return;
        }
        const sessionSettings = current.sessionSettings && typeof current.sessionSettings === 'object'
          ? { ...current.sessionSettings, presets, savedAt: Date.now() }
          : { version: 1, presets, savedAt: Date.now() };
        if (!storeSessionSettings(state, sessionId, current.settings, sessionSettings)) {
          sendSessionSaveAck(ws, msg.requestId, false, 'The server could not write presets to disk');
          return;
        }
        const savedSettings = getControlSettingsMessage(state);
        if (savedSettings) broadcastToControls(sessionId, savedSettings, ws);
        sendSessionSaveAck(ws, msg.requestId, true, 'Presets saved on server', state.settingsUpdatedAt);
        return;
      } else if (msg.action === 'settings') {
        if (!msg.settings || typeof msg.settings !== 'object' || Array.isArray(msg.settings)) return;
        if (msg.initializeOnly && state.settings) {
          try { ws.send(state.settings); } catch (_) {}
          return;
        }
        if (!storeSessionSettings(state, sessionId, msg.settings, msg.sessionSettings)) return;
      } else if (msg.action === 'show') {
        if (!msg.data || typeof msg.data !== 'object' || Array.isArray(msg.data)) return;
        const { settings, sessionSettings, ...live } = msg;
        const stored = settings && typeof settings === 'object' && !Array.isArray(settings)
          && storeSessionSettings(state, sessionId, settings, sessionSettings);
        // Once stored, the session settings are the newest: a copy kept with the graphic would go stale.
        state.show = stored ? JSON.stringify(live) : raw.toString();
        state.overlayVisible = true;
        state.updatedAt = Date.now();
      } else if (msg.action === 'clear') {
        state.overlayVisible = false;
        state.updatedAt = Date.now();
      } else if (msg.action === 'show-ticker') {
        if (!msg.data || typeof msg.data !== 'object' || Array.isArray(msg.data)) return;
        state.showTicker = raw.toString();
        state.tickerVisible = true;
        state.updatedAt = Date.now();
      } else if (msg.action === 'clear-ticker') {
        state.tickerVisible = false;
        state.updatedAt = Date.now();
      } else if (msg.action === 'show-media') {
        if (!msg.data || typeof msg.data !== 'object' || typeof msg.data.src !== 'string'
          || !msg.data.src.startsWith('data:image/')) return;
        state.showMedia = raw.toString();
        state.mediaWindow = null; // show-media carries its own window
        state.mediaVisible = true;
      } else if (msg.action === 'clear-media') {
        state.mediaVisible = false;
        state.showMedia = null;
        state.mediaWindow = null;
      } else if (msg.action === 'media-window') {
        const w = msg.data;
        if (!state.mediaVisible || !w || typeof w !== 'object' || Array.isArray(w)) return;
        const num = (v, min = 0, max = 100, fallback = 0) => Math.max(min, Math.min(max, Number(v) || fallback));
        // Rebuilt from validated numbers so only these fields reach outputs and late joiners.
        raw = JSON.stringify({ action: 'media-window', data: { enabled: !!w.enabled, x: num(w.x), y: num(w.y), w: num(w.w), h: num(w.h), fit: ['fit', 'fill'].includes(w.fit) ? w.fit : 'frame', crop: ['left', 'right', 'top', 'bottom'].includes(w.crop) ? w.crop : 'center', zoom: num(w.zoom, 10, 500, 100), panX: num(w.panX, -100, 100), panY: num(w.panY, -100, 100) } });
        state.mediaWindow = raw;
      } else if (msg.action === 'bridge-key') {
        if (msg.op === 'generate') {
          const key = bridgeKeys.generate(sessionId);
          closeBridge(sessionId, 4001, 'Bridge key replaced');
          // The key goes only to the control that asked, once; it is never relayed or stored in plain text.
          try { ws.send(JSON.stringify({ action: 'bridge-key', key })); } catch (_) {}
        } else if (msg.op === 'revoke') {
          bridgeKeys.revoke(sessionId);
          closeBridge(sessionId, 4001, 'Bridge key revoked');
        }
        broadcastToControls(sessionId, getOpenLpStatusMessage(sessionId), null);
        return;
      } else if (msg.action === 'openlp-config') {
        if (!msg.follow) {
          stopOpenLp(sessionId, true);
          broadcastToControls(sessionId, getOpenLpStatusMessage(sessionId), null);
          return;
        }
        if (msg.source === 'bridge') {
          // The church's bridge app connects out to us, so this works even with server-side following off.
          startBridgeFollow(sessionId);
          return;
        }
        const sourceId = lyricsSourceId(msg.source);
        const source = LYRICS_SOURCES[sourceId];
        const validated = LYRICS_INTEGRATION_ENABLED ? source.validateConfig(msg) : null;
        const config = validated && { source: sourceId, ...validated };
        if (!config) {
          const reason = LYRICS_INTEGRATION_ENABLED
            ? `Invalid ${source.name} host or port.`
            : 'Lyrics integration (OpenLP/FreeShow/VerseVIEW) is disabled on this server.';
          try { ws.send(getOpenLpStatusMessage(sessionId, reason)); } catch (_) {}
          return;
        }
        const current = openLpFollowers.get(sessionId);
        if (current && JSON.stringify(current.config) === JSON.stringify(config)) {
          // Pressed again after something else took the lyrics off air: bring the current slide back.
          if (current.status.text) pushLyrics(sessionId, current.status.text, sourceId);
          try { ws.send(getOpenLpStatusMessage(sessionId)); } catch (_) {}
        } else {
          startOpenLp(sessionId, config);
        }
        return; // config is server-side only; never relay it to outputs
      }

      if (msg.action === 'settings' || msg.action === 'show' || msg.action === 'clear' || msg.action === 'show-ticker' || msg.action === 'clear-ticker') {
        schedulePngExport(sessionId);
      }
      // As text: relaying the raw Buffer sends a binary frame, which browsers get as a Blob and drop.
      const outbound = msg.action === 'settings' ? state.settings : raw.toString();
      broadcastToRoom(sessionId, outbound, ws);
    } catch (_) {}
  });

  ws.on('close', () => {
    leaveRoom(ws);
    console.log(`  [WS-] ${role.padEnd(8)} session=${sessionId}`);
  });

  ws.on('error', () => leaveRoom(ws));
});
function getExportSession(sessionId) {
  if (!exportSessions.has(sessionId)) {
    exportSessions.set(sessionId, {
      context: null,
      page: null,
      timer: null,
      running: false,
      queued: false,
    });
  }
  return exportSessions.get(sessionId);
}

function clearExportSession(sessionId) {
  const exp = exportSessions.get(sessionId);
  if (!exp) return;
  if (exp.timer) clearTimeout(exp.timer);
  exp.timer = null;
  exp.running = false;
  exp.queued = false;
  if (exp.context) {
    exp.context.close().catch(() => {});
  }
  exportSessions.delete(sessionId);
}

// The output page is laid out for 1920×1080, so for a bridged ATEM keep that layout and scale its pixels
// to the ATEM's video mode (2× for Ultra HD), instead of a bigger page with a smaller-looking lower third.
function exportFrame(sessionId) {
  const size = bridges.get(sessionId)?.atemSize;
  if (!size) return { key: '', viewport: { width: ATEM_PNG_WIDTH, height: ATEM_PNG_HEIGHT }, deviceScaleFactor: 1 };
  return { key: size, viewport: { width: 1920, height: 1080 }, deviceScaleFactor: Number(size.split('x')[0]) / 1920 };
}

async function ensureExporterPage(sessionId) {
  if (!ATEM_PNG_EXPORT_ENABLED) return null;
  if (!chromium) {
    if (!warnedPlaywrightMissing) {
      warnedPlaywrightMissing = true;
      console.warn('  ⚠  ATEM PNG export disabled: install Playwright (npm i playwright and npx playwright install chromium).');
    }
    return null;
  }

  if (exportBrowser && !exportBrowser.isConnected()) {
    // Chromium crashed or was closed: start a new one instead of failing every export until restart.
    exportBrowser = null;
    for (const e of exportSessions.values()) { e.page = null; e.context = null; }
  }
  if (!exportBrowser) {
    exportBrowser = await chromium.launch({ headless: true });
  }

  const exp = getExportSession(sessionId);
  const frame = exportFrame(sessionId);
  if (exp.page && !exp.page.isClosed() && exp.frameKey === frame.key) return exp;
  if (exp.context) exp.context.close().catch(() => {}); // the ATEM's video mode changed
  exp.page = null;

  exp.frameKey = frame.key;
  exp.context = await exportBrowser.newContext({ viewport: frame.viewport, deviceScaleFactor: frame.deviceScaleFactor });
  exp.page = await exp.context.newPage();
  const outputUrl = `http://127.0.0.1:${PORT}/output.html?session=${encodeURIComponent(sessionId)}&exportPng=1`;
  await exp.page.goto(outputUrl, { waitUntil: 'networkidle' });
  return exp;
}

async function applyStateToExportPage(page, state) {
  let settingsPayload = null;
  if (state.settings) {
    try {
      const parsed = JSON.parse(state.settings);
      settingsPayload = (parsed && typeof parsed === 'object' && parsed.settings)
        ? parsed.settings
        : parsed;
    } catch (_) {
      settingsPayload = null;
    }
  }
  if ((!settingsPayload || typeof settingsPayload !== 'object') && state.show) {
    try {
      const parsedShow = JSON.parse(state.show);
      if (parsedShow && typeof parsedShow === 'object' && parsedShow.settings) {
        settingsPayload = parsedShow.settings;
      }
    } catch (_) {}
  }

  let showPayload = null;
  if (state.overlayVisible && state.show) {
    try {
      showPayload = JSON.parse(state.show);
    } catch (_) {
      showPayload = null;
    }
  }

  // Settings that came with the graphic and could not be stored for the session still apply to it.
  const effectiveSettings =
    showPayload && showPayload.settings && typeof showPayload.settings === 'object'
      ? showPayload.settings
      : settingsPayload;

  // Prevent stale nested settings from overriding effectiveSettings during replay.
  if (showPayload && Object.prototype.hasOwnProperty.call(showPayload, 'settings')) {
    delete showPayload.settings;
  }
  const replay = {
    settings: effectiveSettings,
    show: showPayload,
    showTicker: null,
  };

  await page.evaluate(async payload => {
    if (typeof window.handleMessage !== 'function') return;

    // Freeze all motion/transition so we always capture deterministic final frames.
    let freeze = document.getElementById('atem-export-freeze-style');
    if (!freeze) {
      freeze = document.createElement('style');
      freeze.id = 'atem-export-freeze-style';
      freeze.textContent = '*{animation:none !important;transition:none !important;}';
      document.head.appendChild(freeze);
    }

    document.body.classList.remove('chroma-blue', 'chroma-green', 'chroma-magenta', 'chroma-custom');
    document.body.classList.add('chroma-transparent');
    document.body.style.background = '';

    const watermark = document.getElementById('session-watermark');
    if (watermark) watermark.style.display = 'none';

    // Force animation mode to none for export-only rendering.
    const settings = payload.settings ? { ...payload.settings, animation: 'none' } : null;
    if (settings) window.handleMessage({ action: 'settings', settings });

    if (payload.show) window.handleMessage(payload.show);
    else window.handleMessage({ action: 'clear' });
    window.handleMessage({ action: 'clear-ticker' });

    // Ensure images (the logo), fonts and final paint settle before screenshot.
    await Promise.all([...document.images]
      .filter(img => img.getAttribute('src') && !img.complete)
      .map(img => img.decode().catch(() => {})));
    if (document.fonts && document.fonts.ready) {
      try { await document.fonts.ready; } catch (_) {}
    }
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    void document.body.offsetWidth;
  }, replay);
}

function premultiplyAlphaPng(pngBuffer) {
  const png = PNG.sync.read(pngBuffer);
  const data = png.data;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 255) continue;
    if (a === 0) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      continue;
    }
    data[i] = Math.round((data[i] * a) / 255);
    data[i + 1] = Math.round((data[i + 1] * a) / 255);
    data[i + 2] = Math.round((data[i + 2] * a) / 255);
  }
  return PNG.sync.write(png);
}

async function triggerAtemPngWebhook(sessionId) {
  if (!ATEM_PNG_WEBHOOK_URL) return;

  const normalizedSessionId = normalizeSessionId(sessionId);
  const payload = {
    event: 'atem-png-updated',
    sessionId: normalizedSessionId,
    exportUrl: getAtemExportUrlForSession(normalizedSessionId),
    exportPath: getAtemExportPathForSession(normalizedSessionId),
    mode: ATEM_PNG_MODE,
    timestamp: new Date().toISOString(),
  };

  const headers = {
    'Content-Type': 'application/json',
  };
  if (ATEM_PNG_WEBHOOK_BEARER) headers.Authorization = `Bearer ${ATEM_PNG_WEBHOOK_BEARER}`;
  if (ATEM_PNG_WEBHOOK_SECRET) headers['X-Overlay-Webhook-Secret'] = ATEM_PNG_WEBHOOK_SECRET;

  try {
    const response = await axios.post(ATEM_PNG_WEBHOOK_URL, payload, {
      headers,
      timeout: ATEM_PNG_WEBHOOK_TIMEOUT_MS,
      validateStatus: () => true,
    });
    if (response.status < 200 || response.status >= 300) {
      console.warn(`  ⚠  ATEM webhook returned HTTP ${response.status}`);
    }
  } catch (err) {
    console.warn(`  ⚠  ATEM webhook failed: ${err && err.message ? err.message : err}`);
  }
}

async function renderPngExport(sessionId) {
  const state = getState(sessionId);
  const exp = await ensureExporterPage(sessionId);
  if (!exp || !exp.page) return;

  await applyStateToExportPage(exp.page, state);
  await exp.page.waitForTimeout(120);
  const exportPath = getAtemExportPathForSession(sessionId);
  const straightPath = getAtemExportPathForSessionVariant(sessionId, 'straight');
  const premultPath = getAtemExportPathForSessionVariant(sessionId, 'premultiplied');
  fs.mkdirSync(path.dirname(exportPath), { recursive: true });
  const tmpPath = `${exportPath}.tmp`;
  const tmpStraightPath = `${straightPath}.tmp`;
  const tmpPremultPath = `${premultPath}.tmp`;
  const straightBuffer = await exp.page.screenshot({
    type: 'png',
    omitBackground: true,
  });
  const premultBuffer = premultiplyAlphaPng(straightBuffer);

  // Always publish both variants for validation and flexible downstream ingest.
  fs.writeFileSync(tmpStraightPath, straightBuffer);
  fs.writeFileSync(tmpPremultPath, premultBuffer);
  fs.renameSync(tmpStraightPath, straightPath);
  fs.renameSync(tmpPremultPath, premultPath);

  const finalBuffer = ATEM_PNG_MODE === 'premultiplied' ? premultBuffer : straightBuffer;
  fs.writeFileSync(tmpPath, finalBuffer);
  fs.renameSync(tmpPath, exportPath);
  void triggerAtemPngWebhook(sessionId);
  // The bridge gets the image itself (a binary message), not its URL, which holds the Session ID.
  const bridge = bridges.get(sessionId);
  if (bridge?.atem && bridge.ws.readyState === 1) {
    try { bridge.ws.send(premultBuffer); } catch (_) {}
  }
}
function schedulePngExport(sessionId) {
  if (!ATEM_PNG_EXPORT_ENABLED) return;
  if (!shouldExportSession(sessionId)) return;
  const exp = getExportSession(sessionId);
  if (exp.timer) clearTimeout(exp.timer);
  exp.timer = setTimeout(async () => {
    exp.timer = null;
    if (exp.running) {
      exp.queued = true;
      return;
    }
    exp.running = true;
    try {
      await renderPngExport(sessionId);
    } catch (err) {
      console.warn(`  ⚠  PNG export failed for session "${sessionId}": ${err && err.message ? err.message : err}`);
      // Start this session's export page afresh next time.
      if (exp.context) exp.context.close().catch(() => {});
      exp.page = null;
      exp.context = null;
    } finally {
      exp.running = false;
      if (exp.queued) {
        exp.queued = false;
        schedulePngExport(sessionId);
      }
    }
  }, 35);
}
// ── Graceful Shutdown ─────────────────────────────────────────────────────────
process.on('SIGINT', () => {
  console.log('\n  Shutting down…');
  wss.clients.forEach(c => { try { c.close(); } catch (_) {} });
  for (const sessionId of exportSessions.keys()) {
    clearExportSession(sessionId);
  }
  const closeBrowser = exportBrowser ? exportBrowser.close().catch(() => {}) : Promise.resolve();
  closeBrowser.finally(() => {
    server.close(() => process.exit(0));
    server.closeAllConnections(); // browsers keep spare connections open, which would hold up the exit
  });
});

// ── Start ─────────────────────────────────────────────────────────────────────
if (ATEM_PNG_EXPORT_ENABLED) {
  try {
    fs.mkdirSync(ATEM_PNG_BASE_DIR, { recursive: true });
    const seedSessions = Array.from(atemPngAllowedSessions);
    seedSessions.forEach(sessionId => {
      const seedPath = getAtemExportPathForSession(sessionId);
      if (!fs.existsSync(seedPath)) {
        writeTransparentPng(seedPath, ATEM_PNG_WIDTH, ATEM_PNG_HEIGHT);
      }
    });
  } catch (err) {
    console.warn(`  ⚠  Could not initialize ATEM PNG: ${err && err.message ? err.message : err}`);
  }
}
server.listen(PORT, '0.0.0.0', printBanner);

function printBanner() {
  const ifaces  = os.networkInterfaces();
  const lanIPs  = Object.values(ifaces)
    .flat()
    .filter(i => i && i.family === 'IPv4' && !i.internal)
    .map(i => i.address);

  console.log('\n ┌─────────────────────────────────────────────────────┐');
  console.log(' │         Reference Overlay  —  Server Mode           │');
  console.log(' └─────────────────────────────────────────────────────┘\n');
  console.log(`  Local (this machine):   http://localhost:${PORT}`);
  lanIPs.forEach(ip => {
    console.log(`  Network (tablet/phone): http://${ip}:${PORT}`);
  });
  if (ATEM_PNG_EXPORT_ENABLED) {
    console.log(`  ATEM PNG export dir:    ${ATEM_PNG_BASE_DIR}`);
    console.log(`  ATEM PNG URL format:    /atem-live/<session>.png`);
    console.log(`  ATEM preview variants:  ?alpha=straight | ?alpha=premultiplied`);
    console.log(`  ATEM PNG mode:          ${ATEM_PNG_MODE}`);
    console.log(`  ATEM PNG sessions:      ${atemPngAllowedSessions.size ? Array.from(atemPngAllowedSessions).join(', ') : '(all sessions)'}`);
    console.log(`  ATEM PNG webhook:       ${ATEM_PNG_WEBHOOK_URL || '(disabled)'}`);
    if (!chromium) {
      console.log('  (disabled at runtime — install Playwright + Chromium browser)');
    }
  } else {
    console.log('  ATEM PNG export:        disabled (ATEM_PNG_EXPORT=0)');
  }
  console.log('\n  Open the Network URL on any device on the same Wi-Fi.');
  console.log('  Each browser tab gets its own session (?session=...).');
  console.log('  Copyright © 2026 Jabez Vettriselvan.');
  console.log('  “Freely you have received; freely give.” — Matthew 10:8');
  console.log('  Press Ctrl+C to stop.\n');
}
