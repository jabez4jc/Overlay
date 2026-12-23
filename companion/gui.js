'use strict';

// The Lyrics Bridge window: a small settings and status page, served only to this computer
// (127.0.0.1) and opened in the default web browser. The bridge keeps running in the background
// when the page is closed; opening the app again just reopens the page. "Quit" in the page stops it.

const http = require('node:http');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const bridge = require('./overlay-lyrics-bridge');
const ndiOutput = require('./ndi-output');

const PORT = 4319; // next to OpenLP's 4316/4317
const MAX_BODY = 16 * 1024;
const MAX_LOG = 200;

function openUrl(url) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
      : ['xdg-open', [url]];
  try { spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref(); } catch (_) {}
}

async function findRunning(port = PORT) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/state`, { signal: AbortSignal.timeout(1500) });
    return (await res.json())?.app === 'overlay-lyrics-bridge';
  } catch (_) { return false; }
}

// Started by a shortcut or the Mac app: reopen a running bridge's page, or start one in the
// background (no console or Terminal window) and return.
async function launch(argv) {
  if (process.env.OVERLAY_BRIDGE_BACKGROUND === '1' || argv.includes('--foreground')) return serve(argv);
  if (await findRunning()) {
    if (!argv.includes('--background')) openUrl(`http://127.0.0.1:${PORT}/`);
    return;
  }
  let isSea = false;
  try { isSea = require('node:sea').isSea(); } catch (_) {}
  const args = isSea ? argv : [process.argv[1], ...argv];
  spawn(process.execPath, args, {
    detached: true, stdio: 'ignore', windowsHide: true,
    env: { ...process.env, OVERLAY_BRIDGE_BACKGROUND: '1' },
  }).unref();
}

// NDI® settings live in their own file: NDI output works without a bridge key or lyrics app.
function loadNdiConfig(file) {
  try { return ndiOutput.validateNdiConfig(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (_) { return { ...ndiOutput.DEFAULT_NDI }; }
}

function serve(argv, {
  configFile = bridge.CONFIG_PATH, ndiFile = configFile.replace(/(\.json)?$/, '-ndi.json'),
  port = PORT, open = !argv.includes('--background'), startNdi = ndiOutput.startNdiOutput,
} = {}) {
  let config = bridge.loadConfig(configFile);
  let ndiConfig = loadNdiConfig(ndiFile);
  let ndi = null;
  const ndiStatus = { state: 'off', message: '' };
  let running = null;
  const status = { overlay: 'stopped', appConnected: false, appError: '', text: '' };
  const logs = [];
  const log = (line) => {
    logs.push(`${new Date().toLocaleTimeString()}  ${line}`);
    if (logs.length > MAX_LOG) logs.shift();
  };

  function stopBridge() {
    if (running) running.stop();
    running = null;
    Object.assign(status, { overlay: 'stopped', appConnected: false, appError: '', text: '' });
  }
  function startBridge() {
    stopBridge();
    if (!config) return;
    status.overlay = 'connecting';
    const handle = bridge.startBridge(config, {
      log,
      onOverlay: (state) => {
        if (running !== handle) return;
        status.overlay = state;
        if (state === 'rejected' || state === 'replaced') running = null;
      },
    });
    running = handle;
  }

  function stopNdi() {
    if (ndi) ndi.stop();
    ndi = null;
    Object.assign(ndiStatus, { state: 'off', message: '' });
  }
  function startNdiOutput() {
    stopNdi();
    if (!ndiConfig.enabled) return;
    let handle = null; // the first status can arrive before startNdi returns
    handle = startNdi(ndiConfig, {
      log,
      onStatus: (next) => { if (!handle || ndi === handle) Object.assign(ndiStatus, next); },
    });
    ndi = handle;
  }
  function saveNdiSettings(input) {
    ndiConfig = ndiOutput.validateNdiConfig(input);
    fs.writeFileSync(ndiFile, JSON.stringify(ndiConfig, null, 2), { encoding: 'utf8', mode: 0o600 });
    log(`NDI® output ${ndiConfig.enabled ? 'on' : 'off'}.`);
    startNdiOutput();
  }

  function publicState() {
    const s = running?.state || {};
    return {
      app: 'overlay-lyrics-bridge',
      platform: process.platform,
      version: bridge.VERSION,
      config: config ? {
        server: config.server, app: config.app, host: config.host,
        port: config.port, httpPort: config.httpPort, wsPort: config.wsPort,
        atemHost: config.atemHost || '', atemSlot: config.atemSlot || 1,
        hasKey: true, hasPassword: Boolean(config.password),
      } : null,
      defaultServer: bridge.DEFAULT_SERVER,
      running: Boolean(running),
      overlay: status.overlay,
      appConnected: Boolean(s.connected),
      appError: s.error || '',
      text: s.text || '',
      atem: running?.atem ? { ...running.atem } : null,
      ndi: {
        ...ndiConfig,
        sizes: Object.keys(ndiOutput.SIZES), frameRates: ndiOutput.FRAME_RATES,
        included: Boolean(ndiOutput.ndiLibraryPath()), browser: Boolean(ndiOutput.findBrowser()),
        state: ndiStatus.state, message: ndiStatus.message, receivers: ndi ? ndi.receivers() : 0,
      },
      logs,
    };
  }

  // Each section of the page saves only its own fields: the rest keep their saved values.
  function saveSettings(input) {
    if (!config && !String(input.key || '').trim()) throw new Error('Enter the bridge key under Overlay connection and save it first.');
    const merged = { host: '127.0.0.1', ...config, ...input };
    // The page never receives the saved key or password: empty means "keep the saved one".
    if (!String(input.key || '').trim()) merged.key = config.key;
    if (!String(input.password || '')) merged.password = config && merged.app === config.app ? config.password : '';
    config = bridge.validateBridgeConfig(merged);
    bridge.saveConfig(config, configFile);
    log('Settings saved.');
    startBridge();
  }

  const isLocal = (host) => {
    const p = server.address()?.port;
    return host === `127.0.0.1:${p}` || host === `localhost:${p}`;
  };
  const server = http.createServer((req, res) => {
    const reply = (code, body, type = 'application/json; charset=utf-8') => {
      res.writeHead(code, {
        'Content-Type': type,
        'Cache-Control': 'no-store',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'",
      });
      res.end(typeof body === 'string' ? body : JSON.stringify(body));
    };
    // Only this computer's browser, on this page: blocks other websites (DNS rebinding, forms).
    if (!isLocal(req.headers.host)) return reply(403, { error: 'Forbidden' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'GET' && url.pathname === '/') return reply(200, PAGE, 'text/html; charset=utf-8');
    if (req.method === 'GET' && url.pathname === '/api/state') return reply(200, publicState());
    if (req.method !== 'POST') return reply(404, { error: 'Not found' });
    const origin = req.headers.origin;
    if ((origin && !isLocal(origin.replace(/^http:\/\//, ''))) || !/^application\/json\b/.test(req.headers['content-type'] || '')) {
      return reply(403, { error: 'Forbidden' });
    }
    let body = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) req.destroy();
    });
    req.on('end', () => {
      let input = {};
      try { input = JSON.parse(body || '{}'); } catch (_) { return reply(400, { error: 'Bad request' }); }
      try {
        if (url.pathname === '/api/settings') saveSettings(input);
        else if (url.pathname === '/api/ndi') saveNdiSettings(input);
        else if (url.pathname === '/api/start') startBridge();
        else if (url.pathname === '/api/stop') { stopBridge(); log('Stopped.'); }
        else if (url.pathname === '/api/quit') {
          stopBridge();
          stopNdi();
          reply(200, { ok: true });
          setTimeout(() => process.exit(0), 200);
          return undefined;
        } else return reply(404, { error: 'Not found' });
        return reply(200, publicState());
      } catch (err) {
        return reply(400, { error: err.message });
      }
    });
    return undefined;
  });

  server.on('error', (err) => { // port taken by another program: use any free one
    if (err.code === 'EADDRINUSE' && port !== 0) server.listen(0, '127.0.0.1');
    else throw err;
  });
  server.listen(port, '127.0.0.1');
  server.on('listening', () => {
    log(`Overlay Lyrics Bridge ${bridge.VERSION} started.`);
    if (open) openUrl(`http://127.0.0.1:${server.address().port}/`);
  });
  if (config) startBridge();
  else log('Not set up yet: enter the bridge key below.');
  startNdiOutput();
  return { server, stop: () => { stopBridge(); stopNdi(); server.close(); } };
}

const PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Overlay Lyrics Bridge</title>
<style>
  :root { color-scheme: light dark; --bg:#f6f7f9; --card:#fff; --text:#1c1f24; --muted:#5d6570; --line:#dde1e6; --accent:#2563eb; --ok:#15803d; --warn:#b45309; --bad:#b91c1c; }
  @media (prefers-color-scheme: dark) { :root { --bg:#14161a; --card:#1d2026; --text:#e8eaed; --muted:#9aa3ad; --line:#2e333b; --accent:#60a5fa; --ok:#4ade80; --warn:#fbbf24; --bad:#f87171; } }
  * { box-sizing: border-box; }
  body { margin:0; font: 15px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; background:var(--bg); color:var(--text); }
  main { max-width: 720px; margin: 0 auto; padding: 24px 16px 40px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 15px; margin: 0 0 12px; }
  .sub { color: var(--muted); margin: 0 0 20px; }
  .card { background:var(--card); border:1px solid var(--line); border-radius:10px; padding:16px; margin-bottom:16px; }
  header { display:flex; flex-wrap:wrap; gap:12px; align-items:flex-start; justify-content:space-between; margin-bottom:20px; }
  header .sub { margin:0; }
  details.card { padding:0; }
  summary { display:flex; flex-wrap:wrap; align-items:center; gap:4px 12px; padding:14px 16px; cursor:pointer; list-style:none; border-radius:10px; }
  summary::-webkit-details-marker { display:none; }
  summary::before { content:""; width:7px; height:7px; border:solid var(--muted); border-width:0 2px 2px 0; transform:rotate(-45deg); flex:none; }
  details[open] > summary::before { transform:rotate(45deg); }
  summary:focus-visible, button:focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
  summary h2 { margin:0; }
  .badge { margin-left:auto; font-size:13px; font-weight:600; color:var(--muted); }
  .badge::before { content:""; display:inline-block; width:8px; height:8px; margin-right:6px; border-radius:50%; background:currentColor; }
  .badge.ok { color:var(--ok); } .badge.warn { color:var(--warn); } .badge.bad { color:var(--bad); }
  .body { padding:14px 16px 16px; border-top:1px solid var(--line); }
  .body > :first-child { margin-top:0; }
  .detail { margin:0 0 12px; font-weight:600; }
  .ok { color:var(--ok); } .warn { color:var(--warn); } .bad { color:var(--bad); }
  pre { margin:0; white-space:pre-wrap; font: inherit; }
  #live { min-height: 3em; padding:10px; border-radius:8px; background:var(--bg); border:1px solid var(--line); }
  label { display:block; font-weight:600; margin: 12px 0 4px; }
  .hint { color:var(--muted); font-size:13px; font-weight:400; }
  label.check { display:flex; gap:8px; align-items:center; }
  a { color:var(--accent); }
  select { width:100%; padding:8px 10px; border:1px solid var(--line); border-radius:6px; background:var(--bg); color:var(--text); font:inherit; }
  input[type=text], input[type=password], input[type=number] { width:100%; padding:8px 10px; border:1px solid var(--line); border-radius:6px; background:var(--bg); color:var(--text); font:inherit; }
  .row { display:grid; grid-template-columns: 1fr 1fr; gap: 0 12px; align-items:end; }
  .choices { display:flex; gap:18px; } .choices label { font-weight:400; margin:0; display:flex; gap:6px; align-items:center; }
  .buttons { display:flex; flex-wrap:wrap; gap:10px; margin-top:16px; }
  button { font:inherit; padding:8px 16px; border-radius:6px; border:1px solid var(--line); background:var(--card); color:var(--text); cursor:pointer; }
  button.primary { background:var(--accent); border-color:var(--accent); color:#fff; }
  button:disabled { opacity:.5; cursor:default; }
  .message { margin:10px 0 0; font-weight:600; }
  .message:empty { display:none; }
  #logs { max-height: 220px; overflow:auto; font: 12px/1.5 ui-monospace, Menlo, Consolas, monospace; color:var(--muted); }
  [hidden] { display:none !important; }
</style>
</head>
<body>
<main>
  <header>
    <div>
      <h1>Overlay Lyrics Bridge</h1>
      <p class="sub">Connects Overlay to the lyrics app, ATEM switcher and video network at church. <span id="version"></span></p>
    </div>
    <button id="btn-quit" type="button">Quit the bridge</button>
  </header>

  <details class="card" id="sec-overlay">
    <summary><h2>Overlay connection</h2><span class="badge" id="st-overlay" role="status">…</span></summary>
    <form class="body" id="overlay-settings" autocomplete="off">
      <p class="detail bad" id="overlay-detail" hidden></p>
      <p class="hint" style="margin:0">Links this computer to your Overlay session. The lyrics app and ATEM sections need it; NDI® output does not.</p>
      <label for="server">Overlay address</label>
      <input type="text" id="server" required>
      <label for="key">Bridge key <span class="hint">— in Overlay: Lyrics tab → Lyrics Bridge app → Create bridge key</span></label>
      <input type="password" id="key" spellcheck="false">
      <div class="buttons">
        <button class="primary" type="submit">Save and connect</button>
        <button id="btn-start" type="button">Start</button>
        <button id="btn-stop" type="button">Stop</button>
      </div>
      <p class="message" id="overlay-message" role="status"></p>
    </form>
  </details>

  <details class="card" id="sec-lyrics">
    <summary><h2>Lyrics app</h2><span class="badge" id="st-app" role="status">…</span></summary>
    <form class="body" id="lyrics-settings" autocomplete="off">
      <p class="detail warn" id="app-detail" hidden></p>
      <label for="live">Live slide</label>
      <pre id="live"></pre>
      <label>App</label>
      <div class="choices">
        <label><input type="radio" name="app" value="openlp" checked> OpenLP</label>
        <label><input type="radio" name="app" value="freeshow"> FreeShow</label>
        <label><input type="radio" name="app" value="verseview"> VerseVIEW</label>
      </div>
      <label for="host">Computer running the lyrics app <span class="hint">— 127.0.0.1 means this computer</span></label>
      <input type="text" id="host">
      <div class="row" data-app="openlp">
        <div><label for="httpPort">OpenLP remote port</label><input type="number" id="httpPort" min="1" max="65535"></div>
        <div><label for="wsPort">OpenLP WebSocket port</label><input type="number" id="wsPort" min="1" max="65535"></div>
      </div>
      <div class="row" data-app="freeshow" hidden>
        <div><label for="port">FreeShow API port <span class="hint">— Settings → Connection → API</span></label><input type="number" id="port" min="1" max="65535"></div>
        <div><label for="password">FreeShow API password</label><input type="password" id="password"></div>
      </div>
      <div class="row" data-app="verseview" hidden>
        <div><label for="vvPort">VerseVIEW Remote port <span class="hint">— shown in VerseVIEW when Remote VerseVIEW is on</span></label><input type="number" id="vvPort" min="1" max="65535"></div>
      </div>
      <p class="hint" data-app="verseview" hidden>VerseVIEW listens only on the IP address chosen in Remote VerseVIEW: enter that address above (127.0.0.1 only if you chose it there).</p>
      <div class="buttons"><button class="primary" type="submit">Save lyrics app</button></div>
      <p class="message" id="lyrics-message" role="status"></p>
    </form>
  </details>

  <details class="card" id="sec-atem">
    <summary><h2>ATEM media pool</h2><span class="badge" id="st-atem" role="status">…</span></summary>
    <form class="body" id="atem-settings" autocomplete="off">
      <p class="detail" id="atem-detail" hidden></p>
      <p class="hint" style="margin:0">Optional. Uploads the lower third to a still in your ATEM switcher every time it changes. Set a media player to that still and turn on Pre Multiplied Key in the keyer.</p>
      <div class="row">
        <div><label for="atemHost">ATEM IP address <span class="hint">— empty = off</span></label><input type="text" id="atemHost" placeholder="192.168.10.240" spellcheck="false"></div>
        <div><label for="atemSlot">Still slot</label><input type="number" id="atemSlot" min="1" max="64"></div>
      </div>
      <div class="buttons"><button class="primary" type="submit">Save ATEM settings</button></div>
      <p class="message" id="atem-message" role="status"></p>
    </form>
  </details>

  <details class="card" id="sec-ndi">
    <summary><h2>NDI® output</h2><span class="badge" id="st-ndi" role="status">…</span></summary>
    <form class="body" id="ndi-settings" autocomplete="off">
      <p class="detail" id="ndi-detail" hidden></p>
    <p class="hint" style="margin:0">Optional. Sends the whole Output page (lower thirds, lyrics, Bible verses, ticker, slides and their animations) to your video network as an <a href="https://ndi.video" target="_blank" rel="noopener">NDI®</a> source with a transparent background, so video software that accepts NDI® needs no chroma key. Picture only, no sound. Uses Google Chrome or Microsoft Edge on this computer, hidden.</p>
    <p class="hint bad" id="ndi-missing" hidden></p>
    <label class="check"><input type="checkbox" id="ndiEnabled"> Send NDI® output</label>
    <label for="ndiUrl">Output URL <span class="hint">— in Overlay: Settings → Output Setup</span></label>
    <input type="text" id="ndiUrl" placeholder="https://overlay.simplifyed.in/output.html?session=…" spellcheck="false">
    <label for="ndiName">NDI® source name <span class="hint">— the name your video software lists</span></label>
    <input type="text" id="ndiName" maxlength="64">
    <div class="row">
      <div><label for="ndiSize">Frame size</label><select id="ndiSize"></select></div>
      <div><label for="ndiFps">Frame rate</label><select id="ndiFps"></select></div>
    </div>
    <div class="buttons"><button class="primary" type="submit">Save NDI® settings</button></div>
    <p class="message" id="ndi-message" role="status"></p>
    <p class="hint" id="ndi-mac" hidden>If your video software does not list the source, allow Overlay Lyrics Bridge in System Settings → Privacy &amp; Security → Local Network. macOS hides the source until you do.</p>
    <p class="hint">By using NDI® output you accept the NDI® runtime terms in NDI-NOTICE.txt, in the app’s ndi folder. NDI® is a registered trademark of Vizrt NDI AB. <a href="https://ndi.video" target="_blank" rel="noopener">ndi.video</a></p>
    </form>
  </details>

  <details class="card" id="sec-activity">
    <summary><h2>Activity</h2></summary>
    <div class="body"><pre id="logs"></pre></div>
  </details>
</main>
<script>
  const $ = (id) => document.getElementById(id);
  let filled = false, lastLogs = '';

  function api(path, body) {
    return fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then((r) => r.json().then((data) => { if (!r.ok) throw new Error(data.error || 'Request failed'); return data; }));
  }
  function setStatus(el, text, cls) { el.textContent = text; el.className = (el.classList.contains('badge') ? 'badge ' : el.classList.contains('message') ? 'message ' : '') + (cls || ''); }
  function setDetail(id, text, cls) { $(id).textContent = text || ''; $(id).hidden = !text; $(id).className = 'detail ' + (cls || ''); }
  function chosenApp() { return document.querySelector('input[name=app]:checked').value; }
  function showAppFields() {
    for (const el of document.querySelectorAll('[data-app]')) el.hidden = el.dataset.app !== chosenApp();
  }

  // One fill per section, so saving a section never discards what is typed in another.
  const fillers = {
    overlay(state) {
      const c = state.config || {};
      $('server').value = c.server || state.defaultServer;
      $('key').value = '';
      $('key').placeholder = c.hasKey ? 'Saved. Paste a new key only to change it.' : 'obk_…';
      $('key').required = !c.hasKey;
    },
    lyrics(state) {
      const c = state.config || {};
      document.querySelector('input[name=app][value=' + (c.app === 'freeshow' || c.app === 'verseview' ? c.app : 'openlp') + ']').checked = true;
      $('host').value = c.host || '127.0.0.1';
      $('httpPort').value = c.httpPort || 4316;
      $('wsPort').value = c.wsPort || 4317;
      $('port').value = (c.app === 'freeshow' && c.port) || 5506;
      $('vvPort').value = (c.app === 'verseview' && c.port) || 50000;
      $('password').value = '';
      $('password').placeholder = c.hasPassword ? 'Saved. Leave empty to keep it.' : 'Leave empty if none';
      showAppFields();
    },
    atem(state) {
      const c = state.config || {};
      $('atemHost').value = c.atemHost || '';
      $('atemSlot').value = c.atemSlot || 1;
    },
    ndi(state) { fillNdi(state.ndi); },
  };

  function fillNdi(n) {
    $('ndiEnabled').checked = n.enabled;
    $('ndiUrl').value = n.url;
    $('ndiName').value = n.name;
    $('ndiSize').replaceChildren(...n.sizes.map((v) => new Option(v.replace('x', ' × '), v, false, v === n.size)));
    $('ndiFps').replaceChildren(...n.frameRates.map((v) => new Option(v + ' fps', v, false, v === n.fps)));
    const missing = !n.included ? 'NDI® output is included only in the Windows and Mac installers.'
      : !n.browser ? 'NDI® output needs Google Chrome or Microsoft Edge on this computer: install one, then open the bridge again.' : '';
    $('ndi-missing').textContent = missing;
    $('ndi-missing').hidden = !missing;
    for (const el of $('ndi-settings').elements) el.disabled = !n.included;
  }

  function render(state) {
    const c = state.config;
    if (!filled) {
      filled = true;
      for (const fill of Object.values(fillers)) fill(state);
      $('sec-overlay').open = !c;
      $('sec-lyrics').open = Boolean(c);
      $('sec-atem').open = Boolean(c && c.atemHost);
      $('sec-ndi').open = state.ndi.enabled;
    }
    $('version').textContent = 'Version ' + state.version + '.';
    const overlay = {
      online: ['Connected', 'ok'], connecting: ['Connecting…', 'warn'], retrying: ['Not reachable, retrying…', 'warn'],
      rejected: ['Key rejected', 'bad', 'Overlay rejected the bridge key: create a new key in Overlay and paste it below.'],
      replaced: ['Stopped', 'bad', 'Another Lyrics Bridge is using this key.'],
      stopped: c ? ['Stopped', 'warn'] : ['Not set up', 'bad'],
    }[state.overlay] || [state.overlay, ''];
    setStatus($('st-overlay'), overlay[0], overlay[1]);
    setDetail('overlay-detail', overlay[2], 'bad');

    const appName = { freeshow: 'FreeShow', verseview: 'VerseVIEW' }[c && c.app] || 'OpenLP';
    const appOk = state.running && state.appConnected;
    setStatus($('st-app'), !c ? 'Not set up' : appName + (!state.running ? ' · stopped' : appOk ? ' · connected' : ' · not reachable'), appOk ? 'ok' : state.running ? 'warn' : '');
    setDetail('app-detail', state.running && !appOk ? state.appError : '', 'warn');
    $('live').textContent = state.text || (state.running ? '(no slide on screen)' : '');

    const a = state.atem;
    if (!c || !c.atemHost) setStatus($('st-atem'), 'Off', '');
    else if (!a) setStatus($('st-atem'), 'Stopped', '');
    else if (a.error) setStatus($('st-atem'), a.connected ? 'Problem' : 'Not connected', a.connected ? 'bad' : 'warn');
    else setStatus($('st-atem'), a.connected ? 'Connected' : 'Connecting…', a.connected ? 'ok' : 'warn');
    setDetail('atem-detail', !a ? '' : a.error || (a.connected ? (a.size ? 'Video mode ' + a.size.replace('x', '×') + '. ' : '') + (a.uploadedAt ? 'Still ' + c.atemSlot + ' updated ' + new Date(a.uploadedAt).toLocaleTimeString() + '.' : 'No still uploaded yet.') : ''), a && a.error ? (a.connected ? 'bad' : 'warn') : 'ok');

    const n = state.ndi;
    $('ndi-mac').hidden = state.platform !== 'darwin';
    setStatus($('st-ndi'), { live: 'Sending · ' + n.receivers + (n.receivers === 1 ? ' receiver' : ' receivers'), error: 'Problem', starting: 'Starting…' }[n.state] || 'Off', { live: 'ok', error: 'bad', starting: 'warn' }[n.state]);
    setDetail('ndi-detail', n.message, n.state === 'live' ? 'ok' : n.state === 'error' ? 'bad' : 'warn');
    $('btn-start').disabled = state.running || !state.config;
    $('btn-stop').disabled = !state.running;
    const logs = state.logs.join('\\n');
    if (logs !== lastLogs) {
      const box = $('logs'), atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 4;
      box.textContent = logs; lastLogs = logs;
      if (atEnd) box.scrollTop = box.scrollHeight;
    }
  }

  function refresh() { return api('/api/state').then(render).catch(() => setStatus($('st-overlay'), 'The bridge is not running. Open the Overlay Lyrics Bridge app again.', 'bad')); }

  for (const r of document.querySelectorAll('input[name=app]')) r.addEventListener('change', showAppFields);
  function onSave(section, path, read, done) {
    $(section + '-settings').addEventListener('submit', (e) => {
      e.preventDefault();
      const message = $(section + '-message'), body = read();
      setStatus(message, 'Saving…', '');
      api(path, body).then((state) => {
        fillers[section](state); render(state);
        setStatus(message, done(body), 'ok');
        setTimeout(() => setStatus(message, '', ''), 4000);
      }).catch((err) => setStatus(message, err.message, 'bad'));
    });
  }
  onSave('overlay', '/api/settings', () => ({ server: $('server').value, key: $('key').value }), () => 'Saved. Connecting…');
  onSave('lyrics', '/api/settings', () => {
    const app = chosenApp(), body = { app, host: $('host').value };
    if (app === 'freeshow') return { ...body, port: $('port').value, password: $('password').value };
    if (app === 'verseview') return { ...body, port: $('vvPort').value };
    return { ...body, httpPort: $('httpPort').value, wsPort: $('wsPort').value };
  }, () => 'Saved.');
  onSave('atem', '/api/settings', () => ({ atemHost: $('atemHost').value, atemSlot: Number($('atemSlot').value) }), (b) => (b.atemHost.trim() ? 'Saved. Connecting…' : 'Saved. ATEM upload is off.'));
  onSave('ndi', '/api/ndi', () => ({ enabled: $('ndiEnabled').checked, url: $('ndiUrl').value, name: $('ndiName').value, size: $('ndiSize').value, fps: Number($('ndiFps').value) }), (b) => (b.enabled ? 'Saved. Starting NDI® output…' : 'Saved. NDI® output is off.'));
  $('btn-start').addEventListener('click', () => api('/api/start', {}).then(render));
  $('btn-stop').addEventListener('click', () => api('/api/stop', {}).then(render));
  $('btn-quit').addEventListener('click', () => {
    if (!confirm('Quit the Lyrics Bridge? Lyrics, ATEM uploads and NDI® output stop until you open it again.')) return;
    api('/api/quit', {}).finally(() => {
      clearInterval(timer);
      document.querySelector('main').innerHTML = '<h1>Overlay Lyrics Bridge</h1><p class="sub">The bridge has quit. Open the Overlay Lyrics Bridge app to start it again. You can close this tab.</p>';
    });
  });
  refresh();
  const timer = setInterval(refresh, 1000);
</script>
</body>
</html>
`;

module.exports = { launch, serve, PORT };
