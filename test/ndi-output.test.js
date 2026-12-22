'use strict';

// NDI® output of the Lyrics Bridge, with a fake browser (DevTools protocol) and a fake NDI library.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { test } = require('node:test');
const { PNG } = require('pngjs');
const { startNdiOutput, validateNdiConfig, captureUrl, findBrowser, ndiLibraryPath } = require('../companion/ndi-output');

const OUTPUT_URL = 'https://overlay.example/output.html?session=abc123';

test('NDI settings: checks the Output URL and limits size, frame rate and name', () => {
  assert.throws(() => validateNdiConfig({ url: 'file:///etc/passwd' }), /must start with https/);
  assert.throws(() => validateNdiConfig({ url: 'https://overlay.example/' }), /not an Output URL/);
  assert.throws(() => validateNdiConfig({ enabled: true, url: '' }), /Paste the Output URL/);
  const ndi = validateNdiConfig({ enabled: true, url: OUTPUT_URL, name: 'x'.repeat(100), size: '3840x2160', fps: 1000 });
  assert.equal(ndi.enabled, true);
  assert.equal(ndi.name.length, 64);
  assert.equal(ndi.size, '1920x1080');
  assert.equal(ndi.fps, 30);
  assert.equal(validateNdiConfig({ enabled: 'yes', url: '' }).enabled, false);
  const url = new URL(captureUrl({ url: `${OUTPUT_URL}&exportPng=1` }));
  assert.equal(url.searchParams.get('transparent'), '1');
  assert.equal(url.searchParams.has('exportPng'), false);
  assert.equal(url.searchParams.get('session'), 'abc123');
});

test('NDI: finds Chrome or Edge where they are installed', () => {
  const env = { PROGRAMFILES: 'C:\\Program Files', 'PROGRAMFILES(X86)': 'C:\\Program Files (x86)' };
  assert.equal(findBrowser(env, 'win32', (f) => f === path.join('C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
    path.join('C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
  assert.equal(findBrowser({}, 'darwin', (f) => f.startsWith('/Applications/Google Chrome.app')), '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  assert.equal(findBrowser({}, 'darwin', () => false), null);
});

test('NDI: finds its library next to the executable, or in the Mac app\'s Resources', () => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-ndi-lib-')));
  const put = (...parts) => { const f = path.join(dir, ...parts); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); return f; };
  try {
    const mac = put('Contents', 'MacOS', 'bridge');
    const resources = put('Contents', 'Resources', 'ndi', 'index.js');
    assert.equal(ndiLibraryPath(mac), resources);
    const win = put('app', 'bridge.exe');
    const beside = put('app', 'ndi', 'index.js');
    assert.equal(ndiLibraryPath(win), beside);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function fakes({ width = 1280, height = 720 } = {}) {
  const calls = { cdp: [], frames: [], killed: 0, destroyed: 0, senderName: null, spawnArgs: null };
  const png = new PNG({ width, height });
  png.data.fill(0);
  for (let i = 0; i < 40; i++) png.data.set([255, 0, 0, 255], (10 * width + i) * 4); // a red line, the rest transparent
  const frame = PNG.sync.write(png).toString('base64');

  // A fake browser on the debugging pipe: fd 3 carries requests in, fd 4 carries replies and events out.
  const spawnImpl = (file, args) => {
    calls.spawnArgs = args;
    const child = new EventEmitter();
    const toBrowser = new PassThrough();
    const fromBrowser = new PassThrough();
    child.stdio = [null, null, null, toBrowser, fromBrowser];
    child.kill = () => { calls.killed++; fromBrowser.end(); setImmediate(() => child.emit('exit', 0)); };
    const reply = (msg) => fromBrowser.write(`${JSON.stringify(msg)}\0`);
    let buffered = '';
    toBrowser.setEncoding('utf8');
    toBrowser.on('data', (chunk) => {
      const parts = (buffered + chunk).split('\0');
      buffered = parts.pop();
      for (const msg of parts.map((part) => JSON.parse(part))) {
        calls.cdp.push(msg);
        const result = msg.method === 'Target.createTarget' ? { targetId: 'T1' }
          : msg.method === 'Target.attachToTarget' ? { sessionId: 'S1' } : {};
        reply({ id: msg.id, result, sessionId: msg.sessionId });
        if (msg.method === 'Page.startScreencast') {
          reply({ method: 'Page.screencastFrame', sessionId: 'S1', params: { data: frame, sessionId: 7 } });
        }
      }
    });
    return child;
  };
  const grandiose = {
    send: async ({ name }) => {
      calls.senderName = name;
      return {
        video: async (f) => { calls.frames.push(f); },
        connections: () => 2,
        destroy: async () => { calls.destroyed++; },
      };
    },
  };
  return { calls, spawnImpl, loadNdi: () => grandiose };
}

test('NDI: captures the Output page with a transparent background and sends RGBA frames', async () => {
  const { calls, ...impl } = fakes();
  const statuses = [];
  const ndi = validateNdiConfig({ enabled: true, url: OUTPUT_URL, name: 'Main Hall', size: '1280x720', fps: 25 });
  const out = startNdiOutput(ndi, { ...impl, browserPath: '/fake/chrome', onStatus: (s) => statuses.push(s.state) });
  try {
    for (let i = 0; i < 100 && calls.frames.length < 3; i++) await new Promise((r) => setTimeout(r, 20));
    assert.ok(calls.frames.length >= 3, 'keeps sending the last frame');
    const f = calls.frames[0];
    assert.equal(f.xres, 1280);
    assert.equal(f.yres, 720);
    assert.equal(f.fourCC, 0x41424752); // RGBA
    assert.equal(f.lineStrideBytes, 1280 * 4);
    assert.equal(f.frameRateN / f.frameRateD, 25);
    assert.deepEqual([...f.data.subarray((10 * 1280) * 4, (10 * 1280) * 4 + 4)], [255, 0, 0, 255]);
    assert.equal(f.data[3], 0, 'background is transparent');
    assert.equal(calls.senderName, 'Main Hall');
    assert.ok(calls.spawnArgs.includes('--headless=new'));
    assert.ok(calls.spawnArgs.includes('--remote-debugging-pipe'), 'no debugging port on the network');
    assert.ok(calls.spawnArgs.includes('--use-mock-keychain'), 'no keychain prompt on macOS');
    const sent = (method) => calls.cdp.find((m) => m.method === method);
    assert.match(sent('Target.createTarget').params.url, /transparent=1/);
    assert.equal(sent('Emulation.setDefaultBackgroundColorOverride').params.color.a, 0);
    assert.equal(sent('Emulation.setDeviceMetricsOverride').params.width, 1280);
    assert.equal(sent('Page.screencastFrameAck').params.sessionId, 7);
    assert.equal(out.receivers(), 2);
    assert.ok(statuses.includes('live'));
  } finally {
    await out.stop();
  }
  assert.equal(calls.killed, 1);
  assert.equal(calls.destroyed, 1);
});

test('NDI: stopping while it starts leaves no source on the network', async () => {
  const { calls, spawnImpl, loadNdi } = fakes();
  const out = startNdiOutput(validateNdiConfig({ enabled: true, url: OUTPUT_URL }), { spawnImpl, loadNdi, browserPath: '/fake/chrome' });
  await out.stop();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(calls.destroyed, 1);
  assert.equal(calls.spawnArgs, null, 'no browser started');
});

test('NDI: reports a missing browser or NDI library instead of failing', async () => {
  const statuses = [];
  const noBrowser = startNdiOutput(validateNdiConfig({ enabled: true, url: OUTPUT_URL }), { browserPath: null, onStatus: (s) => statuses.push(s) });
  const { calls, ...impl } = fakes();
  const noLibrary = startNdiOutput(validateNdiConfig({ enabled: true, url: OUTPUT_URL }), {
    ...impl, browserPath: '/fake/chrome', loadNdi: () => { throw new Error('NDI® output is included only in the Windows and Mac installers'); }, onStatus: (s) => statuses.push(s),
  });
  await new Promise((r) => setTimeout(r, 50));
  assert.match(statuses[0].message, /needs Google Chrome or Microsoft Edge/);
  assert.match(statuses[1].message, /only in the Windows and Mac installers/);
  assert.equal(calls.spawnArgs, null, 'no browser started without the NDI library');
  const failed = [];
  const noSender = startNdiOutput(validateNdiConfig({ enabled: true, url: OUTPUT_URL }), {
    ...impl, browserPath: '/fake/chrome', loadNdi: () => ({ send: async () => { throw new Error('no network'); } }), onStatus: (s) => failed.push(s),
  });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(failed.at(-1).state, 'error');
  assert.match(failed.at(-1).message, /could not start: no network/);
  await noSender.stop();
  await noBrowser.stop();
  await noLibrary.stop();
});

test('Lyrics Bridge window: saves NDI settings on their own, without a bridge key', async () => {
  const { serve } = require('../companion/gui');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-ndi-gui-'));
  const configFile = path.join(dir, 'bridge.json');
  const started = [];
  let stopped = 0;
  const startNdi = (config) => { started.push(config); return { receivers: () => 1, stop: () => { stopped++; } }; };
  const gui = serve([], { configFile, port: 0, open: false, startNdi });
  await new Promise((resolve) => gui.server.once('listening', resolve));
  const base = `http://127.0.0.1:${gui.server.address().port}`;
  const post = (body) => fetch(`${base}/api/ndi`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    assert.equal(started.length, 0, 'off until turned on');
    const bad = await post({ enabled: true, url: 'javascript:alert(1)' });
    assert.equal(bad.status, 400);
    const state = await (await post({ enabled: true, url: OUTPUT_URL, name: 'Main Hall', size: '1280x720', fps: 25 })).json();
    assert.equal(state.config, null, 'no bridge key needed');
    assert.equal(state.ndi.enabled, true);
    assert.equal(state.ndi.name, 'Main Hall');
    assert.equal(state.ndi.receivers, 1);
    assert.equal(started.length, 1);
    assert.equal(started[0].fps, 25);
    const ndiFile = path.join(dir, 'bridge-ndi.json');
    assert.equal(JSON.parse(fs.readFileSync(ndiFile, 'utf8')).url, OUTPUT_URL);
    if (process.platform !== 'win32') assert.equal(fs.statSync(ndiFile).mode & 0o777, 0o600);
    await post({ enabled: false, url: OUTPUT_URL });
    assert.equal(stopped, 1);
    assert.equal(started.length, 1);
  } finally {
    gui.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
