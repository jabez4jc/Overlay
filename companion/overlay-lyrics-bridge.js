'use strict';

// Overlay Lyrics Bridge: runs next to OpenLP, FreeShow or VerseVIEW and sends the live slide text to an
// Overlay server over the internet. It connects out (no port forwarding) and authenticates with
// a bridge key created in Overlay (Lyrics tab → Lyrics Bridge app). The key only lets it report
// lyrics; the operator still chooses when they go on air (Follow Lyrics Bridge).

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline/promises');
const openlp = require('../lib/openlp');
const freeshow = require('../lib/freeshow');
const verseview = require('../lib/verseview');
const { createAtemUploader } = require('./atem-upload');

const VERSION = '1.5.0';
const DEFAULT_SERVER = 'https://overlay.simplifyed.in';
const CONFIG_PATH = path.join(os.homedir(), '.overlay-lyrics-bridge.json');
const KEY_PATTERN = /^obk_[A-Za-z0-9_-]{32}$/;
const PING_MS = 25000;
const MAX_RETRY_MS = 30000;
const MAX_ATEM_SLOT = 64;
const APPS = {
  openlp: { name: 'OpenLP', lib: openlp },
  freeshow: { name: 'FreeShow', lib: freeshow },
  verseview: { name: 'VerseVIEW', lib: verseview },
};
const appId = (value) => (Object.hasOwn(APPS, value) ? value : 'openlp');

function toBridgeUrl(server) {
  const url = new URL(server);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('The Overlay address must start with https://');
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/';
  url.search = '?role=bridge';
  url.hash = '';
  return url.toString();
}

// Returns a clean config, or throws with a message the user can act on.
function validateBridgeConfig(input) {
  const server = String(input?.server || DEFAULT_SERVER).trim().replace(/\/+$/, '');
  toBridgeUrl(server);
  const key = String(input?.key || '').trim();
  if (!KEY_PATTERN.test(key)) throw new Error('That is not a bridge key. Create one in Overlay: Lyrics tab → Lyrics Bridge app → Create bridge key.');
  const app = appId(input?.app);
  const lyrics = APPS[app].lib.validateConfig(input);
  if (!lyrics) throw new Error(`Invalid ${APPS[app].name} computer address or port.`);
  // ATEM media pool upload: off when there is no ATEM address.
  const atemHost = String(input?.atemHost || '').trim();
  if (!atemHost) return { server, key, app, ...lyrics };
  if (!openlp.HOST_PATTERN.test(atemHost)) throw new Error('Invalid ATEM address: use its IP address, for example 192.168.10.240.');
  const atemSlot = Number(input?.atemSlot ?? 1);
  if (!Number.isInteger(atemSlot) || atemSlot < 1 || atemSlot > MAX_ATEM_SLOT) throw new Error(`The ATEM still slot must be a number from 1 to ${MAX_ATEM_SLOT}.`);
  return { server, key, app, ...lyrics, atemHost, atemSlot };
}

function startBridge(config, { log = console.log, onRejected = () => {}, onOverlay = () => {}, WebSocketImpl = globalThis.WebSocket, fetchImpl = fetch, AtemImpl } = {}) {
  const appName = APPS[config.app].name;
  const state = { source: config.app, connected: false, error: '', text: '' };
  let ws = null;
  let welcomed = false;
  let stopped = false;
  let retryTimer = null;
  let pingTimer = null;
  let retryMs = 1000;

  const send = (msg) => {
    if (ws && welcomed && ws.readyState === 1) {
      try { ws.send(JSON.stringify(msg)); } catch (_) {}
    }
  };
  const atem = config.atemHost ? createAtemUploader({ host: config.atemHost, slot: config.atemSlot, log, AtemImpl, onMode: () => sendState() }) : null;
  const sendState = () => send({ action: 'bridge-state', ...state, atem: Boolean(atem), atemSize: atem ? atem.status.size : '' });

  const onStatus = ({ connected, error }) => {
    if (state.connected !== connected) log(connected ? `${appName}: connected` : `${appName}: not reachable`);
    if (error && error !== state.error) log(`${appName}: ${error}`);
    state.connected = connected;
    state.error = error || '';
    sendState();
  };
  const onText = (text) => {
    state.text = text;
    log(text ? `Live slide: ${text.split('\n')[0]}${text.includes('\n') ? ' …' : ''}` : 'Live slide: (none)');
    sendState();
  };
  const follower = config.app === 'freeshow'
    ? freeshow.createFreeShowFollower({ host: config.host, port: config.port, password: config.password, onText, onStatus, fetchImpl })
    : config.app === 'verseview'
      ? verseview.createVerseViewFollower({ host: config.host, port: config.port, onText, onStatus })
      : openlp.createOpenLpFollower({ host: config.host, httpPort: config.httpPort, wsPort: config.wsPort, onText, onStatus, fetchImpl });

  function connect() {
    if (stopped) return;
    welcomed = false;
    const socket = new WebSocketImpl(toBridgeUrl(config.server));
    socket.binaryType = 'arraybuffer'; // binary messages are ATEM PNGs
    ws = socket;
    socket.onopen = () => socket.send(JSON.stringify({ action: 'bridge-hello', key: config.key, version: VERSION }));
    socket.onmessage = (event) => {
      if (socket !== ws) return;
      if (typeof event.data !== 'string') {
        if (welcomed && atem) atem.update(Buffer.from(event.data));
        return;
      }
      let msg;
      try { msg = JSON.parse(event.data); } catch (_) { return; }
      if (msg?.action !== 'bridge-welcome') return;
      welcomed = true;
      retryMs = 1000;
      log(`Overlay: connected to ${config.server}`);
      onOverlay('online');
      sendState();
      clearInterval(pingTimer);
      pingTimer = setInterval(() => send({ action: 'bridge-ping' }), PING_MS); // keeps proxies from idling us out
    };
    socket.onerror = () => {};
    socket.onclose = (event) => {
      clearInterval(pingTimer);
      if (stopped || socket !== ws) return;
      if (event.code === 4001) {
        log(`Overlay: ${event.reason || 'bridge key rejected'}. Create a new bridge key in Overlay and set the bridge up again.`);
        stop();
        onOverlay('rejected');
        onRejected();
        return;
      }
      if (event.code === 4002) {
        log('Overlay: another Lyrics Bridge connected with this key, so this one stopped.');
        stop();
        onOverlay('replaced');
        return;
      }
      log(`Overlay: ${welcomed ? 'disconnected' : 'could not connect'}; retrying in ${Math.round(retryMs / 1000)} s`);
      onOverlay('retrying');
      retryTimer = setTimeout(connect, retryMs);
      retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
    };
  }

  function stop() {
    stopped = true;
    clearTimeout(retryTimer);
    clearInterval(pingTimer);
    follower.stop();
    if (atem) atem.stop();
    if (ws) try { ws.close(); } catch (_) {}
  }

  connect();
  return { stop, state, atem: atem && atem.status };
}

// ── Command line ─────────────────────────────────────────────────────────────

function loadConfig(file = CONFIG_PATH) {
  try { return validateBridgeConfig(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (_) { return null; }
}

function saveConfig(config, file = CONFIG_PATH) {
  fs.writeFileSync(file, JSON.stringify(config, null, 2), { encoding: 'utf8', mode: 0o600 });
  fs.chmodSync(file, 0o600);
}

async function setup(rl, file, previous) {
  const ask = async (question, fallback = '') => {
    const answer = (await rl.question(fallback ? `${question} [${fallback}]: ` : `${question}: `)).trim();
    return answer || fallback;
  };
  console.log('\nSet up the Overlay Lyrics Bridge (press Enter to keep the value in brackets).\n');
  for (;;) {
    try {
      const input = { server: await ask('Overlay address', previous?.server || DEFAULT_SERVER) };
      input.key = await ask('Bridge key (Overlay → Lyrics tab → Lyrics Bridge app → Create bridge key)');
      const appAnswer = await ask('Lyrics app: 1 = OpenLP, 2 = FreeShow, 3 = VerseVIEW', String(Object.keys(APPS).indexOf(appId(previous?.app)) + 1));
      input.app = appAnswer === '2' || /^free/i.test(appAnswer) ? 'freeshow' : appAnswer === '3' || /^verse/i.test(appAnswer) ? 'verseview' : 'openlp';
      input.host = await ask(`Computer running ${APPS[input.app].name} (127.0.0.1 = this computer)`, previous?.host || '127.0.0.1');
      if (input.app === 'verseview') {
        input.port = await ask('VerseVIEW Remote port (shown in VerseVIEW when Remote VerseVIEW is on)', String(previous?.app === 'verseview' ? previous.port : 50000));
      } else if (input.app === 'freeshow') {
        input.port = await ask('FreeShow API port (Settings → Connection → API; REST is that port + 1)', String(previous?.app === 'freeshow' ? previous.port : 5506));
        input.password = await ask('FreeShow API password (leave empty if none)');
      } else {
        input.httpPort = await ask('OpenLP remote port', String(previous?.httpPort || 4316));
        input.wsPort = await ask('OpenLP WebSocket port', String(previous?.wsPort || 4317));
      }
      input.atemHost = await ask(`ATEM switcher IP address, to upload the lower third to its media pool (${previous?.atemHost ? 'type none to turn it off' : 'leave empty to skip'})`, previous?.atemHost || '');
      if (/^none$/i.test(input.atemHost)) input.atemHost = '';
      if (input.atemHost) input.atemSlot = await ask('ATEM media pool still slot', String(previous?.atemSlot || 1));
      const config = validateBridgeConfig(input);
      saveConfig(config, file);
      console.log(`\nSaved to ${file}. Run with --cli --setup to change it.\n`);
      return config;
    } catch (err) {
      console.log(`\n${err.message}\nLet's try again.\n`);
    }
  }
}

async function main(argv) {
  if (argv.includes('--version')) { console.log(VERSION); return; }
  if (argv.includes('--check-ndi')) { // used by the release workflow: the installed app can load NDI®
    const ndi = require('./ndi-output');
    const lib = ndi.loadNdiLibrary();
    if (typeof lib.send !== 'function') throw new Error('NDI® library has no send()');
    console.log(`NDI® library OK (${ndi.ndiLibraryPath()})`);
    return;
  }
  // Default: the window (a page in the web browser). --cli keeps the terminal version.
  if (!argv.includes('--cli')) { await require('./gui').launch(argv); return; }
  const configIndex = argv.indexOf('--config');
  const file = configIndex >= 0 && argv[configIndex + 1] ? path.resolve(argv[configIndex + 1]) : CONFIG_PATH;
  console.log(`Overlay Lyrics Bridge ${VERSION}`);

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let config = argv.includes('--setup') ? null : loadConfig(file);
  if (!config) config = await setup(rl, file, loadConfig(file));
  rl.pause();

  const time = () => new Date().toLocaleTimeString();
  const run = (cfg) => {
    console.log(`Sending ${APPS[cfg.app].name} lyrics from ${cfg.host} to ${cfg.server}. Press Ctrl+C to quit.\n`);
    return startBridge(cfg, {
      log: (line) => console.log(`[${time()}] ${line}`),
      onRejected: async () => {
        rl.resume();
        const next = await setup(rl, file, cfg);
        rl.pause();
        run(next);
      },
    });
  };
  run(config);
}

module.exports = { startBridge, validateBridgeConfig, toBridgeUrl, loadConfig, saveConfig, CONFIG_PATH, DEFAULT_SERVER, VERSION };

if (require.main === module) {
  main(process.argv.slice(2)).catch(async (err) => {
    console.error(`\nThe Lyrics Bridge stopped: ${err.message}`);
    if (!process.argv.includes('--cli')) process.exit(1);
    // Keep a double-clicked terminal window open long enough to read the error.
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    await rl.question('Press Enter to close.');
    process.exit(1);
  });
}
