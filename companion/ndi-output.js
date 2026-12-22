'use strict';

// NDI® output: opens Overlay's Output page in a hidden window of the Chrome or Edge already
// installed on this computer, captures every frame (ticker, slides and animations included, with a
// real transparent background) and sends it to the local network as an NDI® source.
// NDI® is a registered trademark of Vizrt NDI AB. https://ndi.video
//
// The NDI library (the @stagetimerio/grandiose addon and the NDI runtime) ships in an `ndi` folder
// next to the executable on Windows, and in the app's Contents/Resources on macOS. It is not part of this file.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createRequire } = require('node:module');
const { decodePng } = require('./atem-upload');

const FOURCC_RGBA = 0x41424752; // 'R','G','B','A' (NDI wants straight, not premultiplied, alpha)
const SIZES = { '1920x1080': [1920, 1080], '1280x720': [1280, 720] };
const FRAME_RATES = [25, 30]; // 1080p capture tops out at about 30 new frames a second
const RESTART_MS = 5000;
const DEFAULT_NDI = { enabled: false, url: '', name: 'Overlay', size: '1920x1080', fps: 30 };

// Settings from the bridge window: check them where they come in.
function validateNdiConfig(input = {}) {
  const ndi = { ...DEFAULT_NDI };
  ndi.enabled = input.enabled === true;
  ndi.name = String(input.name ?? '').trim().slice(0, 64) || DEFAULT_NDI.name;
  ndi.size = Object.hasOwn(SIZES, input.size) ? input.size : DEFAULT_NDI.size;
  ndi.fps = FRAME_RATES.includes(Number(input.fps)) ? Number(input.fps) : DEFAULT_NDI.fps;
  ndi.url = String(input.url ?? '').trim();
  if (ndi.url) {
    let url;
    try { url = new URL(ndi.url); } catch (_) { throw new Error('Paste the Output URL from Overlay (it starts with https://)'); }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('The Output URL must start with https://');
    if (!url.searchParams.get('session')) throw new Error('That is not an Output URL: copy it from Overlay → Settings → Output Setup');
    ndi.url = url.toString();
  } else if (ndi.enabled) {
    throw new Error('Paste the Output URL from Overlay to turn on NDI® output');
  }
  return ndi;
}

// The Output page with a transparent background and the capture size.
function captureUrl(ndi) {
  const url = new URL(ndi.url);
  url.searchParams.set('transparent', '1');
  url.searchParams.delete('exportPng');
  return url.toString();
}

function findBrowser(env = process.env, platform = process.platform, exists = fs.existsSync) {
  const home = os.homedir();
  const candidates = platform === 'win32'
    ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean).flatMap((dir) => [
      path.join(dir, 'Google', 'Chrome', 'Application', 'chrome.exe'),
      path.join(dir, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    ])
    : platform === 'darwin'
      ? ['/Applications', path.join(home, 'Applications')].flatMap((dir) => [
        path.join(dir, 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'),
        path.join(dir, 'Microsoft Edge.app', 'Contents', 'MacOS', 'Microsoft Edge'),
        path.join(dir, 'Chromium.app', 'Contents', 'MacOS', 'Chromium'),
      ])
      : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/microsoft-edge', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return candidates.find((file) => exists(file)) || null;
}

// The installers put the NDI library in `ndi` (next to the executable, or in the Mac app's Resources); in development it is the
// npm package (npm install --no-save @stagetimerio/grandiose@0.2.1).
function ndiLibraryPath(execPath = process.execPath) {
  const dir = path.dirname(fs.realpathSync(execPath));
  const file = [path.join(dir, 'ndi', 'index.js'), path.join(dir, '..', 'Resources', 'ndi', 'index.js')].find((f) => fs.existsSync(f));
  if (file) return file;
  try { return require.resolve('@stagetimerio/grandiose'); } catch (_) { return null; }
}

function loadNdiLibrary() {
  const file = ndiLibraryPath();
  if (!file) throw new Error('NDI® output is included only in the Windows and Mac installers of the Lyrics Bridge.');
  return createRequire(file)(file);
}

// A minimal Chrome DevTools Protocol client over the browser's debugging pipe (--remote-debugging-pipe:
// messages are JSON, each ended by a NUL byte). No network port is opened, and the browser quits
// by itself when the pipe closes, so it never outlives the bridge, however the bridge ends.
function connectCdp(toBrowser, fromBrowser) {
  const pending = new Map();
  const listeners = [];
  let nextId = 1;
  let buffered = '';
  fromBrowser.setEncoding('utf8');
  fromBrowser.on('data', (chunk) => {
    const parts = (buffered + chunk).split('\0');
    buffered = parts.pop();
    for (const part of parts) {
      const msg = JSON.parse(part);
      if (msg.id && pending.has(msg.id)) {
        const { done, fail, method } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) fail(new Error(`${msg.error.message} (${method})`)); else done(msg.result);
      } else if (msg.method) {
        for (const listener of listeners) listener(msg);
      }
    }
  });
  fromBrowser.on('close', () => { for (const { fail } of pending.values()) fail(new Error('the browser closed')); pending.clear(); });
  toBrowser.on('error', () => {}); // a closed browser: the pending requests fail above
  return {
    send: (method, params = {}, sessionId) => new Promise((done, fail) => {
      const id = nextId++;
      pending.set(id, { done, fail, method });
      toBrowser.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
    }),
    on: (listener) => listeners.push(listener),
  };
}

// Starts Chrome or Edge without a window, talking over the debugging pipe (file descriptors 3 and 4).
function launchBrowser(executable, spawnImpl) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-ndi-'));
  const child = spawnImpl(executable, [
    '--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--mute-audio',
    '--use-mock-keychain', '--password-store=basic', // never touch the macOS keychain or a Linux keyring (no prompts)
    '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
  child.on('exit', () => { try { fs.rmSync(profile, { recursive: true, force: true }); } catch (_) {} });
  return { child, cdp: connectCdp(child.stdio[3], child.stdio[4]) };
}

function startNdiOutput(ndi, {
  log = () => {},
  onStatus = () => {},
  loadNdi = loadNdiLibrary,
  browserPath = findBrowser(),
  spawnImpl = spawn,
} = {}) {
  const [width, height] = SIZES[ndi.size] || SIZES[DEFAULT_NDI.size];
  const fps = FRAME_RATES.includes(ndi.fps) ? ndi.fps : DEFAULT_NDI.fps;
  let stopped = false;
  let browser = null;
  let cdp = null;
  let sender = null;
  let tick = null;
  let restartTimer = null;
  let latestPng = null; // newest frame from the browser, decoded only when it is sent
  let frame = null;
  let sending = false;
  let inFlight = Promise.resolve(); // the frame being sent: the sender must outlive it

  const status = (state, message) => { if (!stopped) onStatus({ state, message }); };

  async function sendFrame() {
    if (sending || !sender) return;
    sending = true;
    try {
      if (latestPng) {
        const png = latestPng;
        latestPng = null;
        const decoded = decodePng(png);
        if (decoded.width === width && decoded.height === height) frame = decoded.data;
      }
      if (frame) {
        await sender.video({
          xres: width, yres: height, frameRateN: fps * 1000, frameRateD: 1000,
          fourCC: FOURCC_RGBA, pictureAspectRatio: width / height, frameFormatType: 1,
          lineStrideBytes: width * 4, data: frame,
        });
      }
    } catch (err) {
      log(`NDI® frame failed: ${err.message}`);
    } finally {
      sending = false;
    }
  }

  async function openPage() {
    browser = launchBrowser(browserPath, spawnImpl);
    let ended = false;
    const restart = () => { // it closed, or never started
      if (stopped || ended) return;
      ended = true;
      status('error', 'The browser closed; starting it again…');
      restartTimer = setTimeout(() => openPage().catch(fail), RESTART_MS);
    };
    browser.child.on('exit', restart);
    browser.child.on('error', restart);
    cdp = browser.cdp;
    const { targetId } = await cdp.send('Target.createTarget', { url: captureUrl(ndi) });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    const page = (method, params) => cdp.send(method, params, sessionId);
    await page('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await page('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
    cdp.on((msg) => {
      if (msg.sessionId !== sessionId) return;
      if (msg.method === 'Page.screencastFrame') {
        page('Page.screencastFrameAck', { sessionId: msg.params.sessionId }).catch(() => {});
        latestPng = Buffer.from(msg.params.data, 'base64');
      } else if (msg.method === 'Inspector.targetCrashed') {
        page('Page.reload', {}).catch(() => {});
      }
    });
    await page('Page.enable');
    await page('Page.startScreencast', { format: 'png', maxWidth: width, maxHeight: height, everyNthFrame: 1 });
    status('live', `Sending “${ndi.name}” as an NDI® source (${width}×${height}, ${fps} fps)`);
    log(`NDI® output on: ${ndi.name}`);
  }

  function fail(err) {
    if (stopped) return;
    status('error', `NDI® output stopped: ${err.message}. Trying again…`);
    log(`NDI® output: ${err.message}`);
    if (browser) browser.child.kill(); // its exit handler starts it again
    else restartTimer = setTimeout(() => openPage().catch(fail), RESTART_MS);
  }

  (async () => {
    if (!browserPath) throw Object.assign(new Error('NDI® output needs Google Chrome or Microsoft Edge on this computer.'), { fatal: true });
    let grandiose;
    try { grandiose = loadNdi(); } catch (err) { throw Object.assign(err, { fatal: true }); }
    status('starting', 'Starting NDI® output…');
    try {
      sender = await grandiose.send({ name: ndi.name, clockVideo: false, clockAudio: false });
    } catch (err) { throw Object.assign(new Error(`NDI® output could not start: ${err.message}`), { fatal: true }); }
    if (stopped) { await sender.destroy(); return; } // stopped while starting: leave no source behind
    tick = setInterval(() => { if (!sending) inFlight = sendFrame(); }, 1000 / fps);
    await openPage();
  })().catch((err) => {
    if (err.fatal) { status('error', err.message); log(err.message); return; }
    fail(err);
  });

  return {
    receivers: () => { try { return sender ? sender.connections() : 0; } catch (_) { return 0; } },
    async stop() {
      stopped = true;
      clearInterval(tick);
      clearTimeout(restartTimer);
      browser?.child.kill();
      const s = sender;
      sender = null;
      await inFlight;
      if (s) await s.destroy().catch(() => {});
    },
  };
}

module.exports = { startNdiOutput, ndiLibraryPath, loadNdiLibrary, validateNdiConfig, captureUrl, findBrowser, DEFAULT_NDI, SIZES, FRAME_RATES };
