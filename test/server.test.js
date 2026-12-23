'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { after, before, test } = require('node:test');
const WebSocket = require('ws');

let child;
let baseUrl;
let wsUrl;
let sessionDataDir;

function reservePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function connectWebSocket(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const messages = [];
    socket.on('message', (raw) => {
      try { messages.push(JSON.parse(raw)); } catch (_) {}
    });
    socket.once('open', () => resolve({ socket, messages }));
    socket.once('error', reject);
  });
}

async function waitFor(check, timeoutMs = 2000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const result = check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Timed out waiting for server state');
}

before(async () => {
  const port = await reservePort();
  sessionDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-session-test-'));
  baseUrl = `http://127.0.0.1:${port}`;
  wsUrl = `ws://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(port),
      ATEM_PNG_EXPORT: '0',
      WS_HEARTBEAT_MS: '200',
      SESSION_DATA_DIR: sessionDataDir,
      GITHUB_FEEDBACK_TOKEN: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  await waitFor(() => output.includes('Server Mode'), 5000);
});

after(async () => {
  if (child && child.exitCode == null) {
    child.kill('SIGINT');
    await new Promise((resolve) => child.once('exit', resolve));
  }
  if (sessionDataDir && sessionDataDir.startsWith(os.tmpdir())) {
    fs.rmSync(sessionDataDir, { recursive: true, force: true });
  }
});

test('serves only public application assets', async () => {
  const homeResponse = await fetch(`${baseUrl}/`);
  assert.equal(homeResponse.status, 200);
  const homeHtml = await homeResponse.text();
  assert.match(homeHtml, /id="open-form"/);
  assert.match(homeHtml, /releases\/latest\/download\/overlay-lyrics-bridge-macos\.pkg/);
  assert.match(homeHtml, /wa\.me\/919731742722/);
  assert.match(homeHtml, /application\/ld\+json/);
  assert.equal((await fetch(`${baseUrl}/assets/screens/control-bible.jpg`)).status, 200);
  assert.match(await (await fetch(`${baseUrl}/robots.txt`)).text(), /Sitemap:/);
  assert.match(await (await fetch(`${baseUrl}/sitemap.xml`)).text(), /<urlset/);
  assert.equal((await fetch(`${baseUrl}/css/home.css`)).status, 200);
  assert.equal((await fetch(`${baseUrl}/js/home.js`)).status, 200);
  const feedback = await fetch(`${baseUrl}/api/feedback`, { method: 'POST', body: '{}' });
  assert.equal(feedback.status, 503); // no GITHUB_FEEDBACK_TOKEN in tests
  assert.match((await feedback.json()).url, /github\.com\/.+\/issues/);

  const controlResponse = await fetch(`${baseUrl}/?session=test-control`);
  assert.equal(controlResponse.status, 200);
  const controlHtml = await controlResponse.text();
  const controlVersion = controlHtml.match(/css\/control\.css\?v=([a-f0-9]{12})/)?.[1];
  assert.ok(controlVersion);
  assert.match(controlHtml, new RegExp(`js/control\\.js\\?v=${controlVersion}`));
  assert.doesNotMatch(controlHtml, /__CONTROL_ASSET_VERSION__/);
  const versionedCss = await fetch(`${baseUrl}/css/control.css?v=${controlVersion}`);
  assert.equal(versionedCss.status, 200);
  assert.match(versionedCss.headers.get('cache-control') || '', /immutable/);

  const outputResponse = await fetch(`${baseUrl}/output.html?session=test`);
  assert.equal(outputResponse.status, 200);
  const outputHtml = await outputResponse.text();
  assert.match(outputHtml, /css\/output\.css\?v=[a-f0-9]{12}/);
  assert.doesNotMatch(outputHtml, /__OUTPUT_ASSET_VERSION__/);
  assert.equal((await fetch(`${baseUrl}/.git/config`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/Design/Overlay%20Design%20System%20Template/Overlay%20Control.dc.html`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/`, { method: 'POST' })).status, 405);
  assert.equal((await fetch(`${baseUrl}/api/state?session=bad%20id`)).status, 400);
});

test('drops a connection that stops answering pings and keeps one that answers', async () => {
  const silent = new WebSocket(`${wsUrl}/?session=heartbeat-test&role=output`, { autoPong: false });
  await new Promise((resolve, reject) => { silent.once('open', resolve); silent.once('error', reject); });
  const { socket: healthy } = await connectWebSocket(`${wsUrl}/?session=heartbeat-test&role=output`);
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('the silent connection was not dropped')), 2000);
      silent.once('close', () => { clearTimeout(timer); resolve(); });
    });
    assert.equal(healthy.readyState, WebSocket.OPEN);
  } finally {
    silent.terminate();
    healthy.close();
  }
});

test('isolates WebSocket roles and does not replay cleared graphics', async () => {
  const control = await connectWebSocket(`${wsUrl}/?session=protocol-test&role=control`);
  const output = await connectWebSocket(`${wsUrl}/?session=protocol-test&role=output`);
  await waitFor(() => output.messages.length >= 3);
  assert.deepEqual(output.messages.map((message) => message.action), ['clear', 'clear-ticker', 'clear-media']);

  control.socket.send(JSON.stringify({
    action: 'show',
    data: { line1: 'Live' },
    settings: { style: 'classic' },
  }));
  await waitFor(() => output.messages.some((message) => message.action === 'show'));
  control.socket.send(JSON.stringify({ action: 'clear' }));
  await waitFor(() => output.messages.filter((message) => message.action === 'clear').length >= 2);

  output.socket.close();
  await new Promise((resolve) => setTimeout(resolve, 30));
  const lateOutput = await connectWebSocket(`${wsUrl}/?session=protocol-test&role=output`);
  await waitFor(() => lateOutput.messages.length >= 3);
  assert.equal(lateOutput.messages.some((message) => message.action === 'show'), false);
  assert.equal(lateOutput.messages.some((message) => message.action === 'clear'), true);

  lateOutput.socket.send(JSON.stringify({ action: 'show', data: { line1: 'unauthorized' } }));
  await new Promise((resolve) => setTimeout(resolve, 50));
  const state = await fetch(`${baseUrl}/api/state?session=protocol-test`).then((response) => response.json());
  assert.equal(state.overlayVisible, false);

  lateOutput.socket.close();
  control.socket.close();
});

test('what is on air survives a reload of the only open page, with the newest settings', async () => {
  const before = await connectWebSocket(`${wsUrl}/?session=reload-test&role=control`);
  before.socket.send(JSON.stringify({ action: 'show', data: { line1: 'Live' }, settings: { style: 'classic' } }));
  before.socket.send(JSON.stringify({ action: 'show-ticker', data: { message: 'News' } }));
  before.socket.send(JSON.stringify({ action: 'settings', settings: { style: 'outline' } }));
  await new Promise((resolve) => setTimeout(resolve, 50));
  before.socket.close();
  await new Promise((resolve) => setTimeout(resolve, 50));

  const after = await connectWebSocket(`${wsUrl}/?session=reload-test&role=control`);
  await waitFor(() => after.messages.some((message) => message.action === 'clear-media'));
  const show = after.messages.find((message) => message.action === 'show');
  assert.equal(show.data.line1, 'Live');
  assert.equal(show.settings, undefined, 'the settings from the time of the Take must not come back');
  assert.equal(after.messages.find((message) => message.action === 'show-ticker').data.message, 'News');
  assert.equal(after.messages.find((message) => message.settings).settings.style, 'outline');
  after.socket.close();
});

test('relays media to outputs, replays it to late outputs, and rejects non-image sources', async () => {
  const control = await connectWebSocket(`${wsUrl}/?session=media-test&role=control`);
  const output = await connectWebSocket(`${wsUrl}/?session=media-test&role=output`);
  await waitFor(() => output.messages.length >= 2);

  control.socket.send(JSON.stringify({ action: 'show-media', data: { src: 'javascript:alert(1)' } }));
  const src = 'data:image/png;base64,iVBORw0KGgo=';
  control.socket.send(JSON.stringify({
    action: 'show-media',
    data: { src, window: { enabled: true, x: 5, y: 20, w: 50, h: 50 } },
  }));
  await waitFor(() => output.messages.some((message) => message.action === 'show-media'));
  assert.deepEqual(output.messages.filter((m) => m.action === 'show-media').map((m) => m.data.src), [src]);

  const lateOutput = await connectWebSocket(`${wsUrl}/?session=media-test&role=output`);
  await waitFor(() => lateOutput.messages.some((message) => message.action === 'show-media'));
  const state = await fetch(`${baseUrl}/api/state?session=media-test`).then((response) => response.json());
  assert.equal(state.mediaVisible, true);

  // A live window move relays only validated numbers and is replayed after the image to late outputs.
  control.socket.send(JSON.stringify({
    action: 'media-window',
    data: { enabled: true, x: 150, y: 10, w: 40, h: '30', fit: 'fill', crop: 'bottom', zoom: 900, panX: -20, note: '<script>' },
  }));
  await waitFor(() => output.messages.some((message) => message.action === 'media-window'));
  const moved = { enabled: true, x: 100, y: 10, w: 40, h: 30, fit: 'fill', crop: 'bottom', zoom: 500, panX: -20, panY: 0 };
  assert.deepEqual(output.messages.find((m) => m.action === 'media-window').data, moved);
  const movedOutput = await connectWebSocket(`${wsUrl}/?session=media-test&role=output`);
  await waitFor(() => movedOutput.messages.some((message) => message.action === 'media-window'));
  const actions = movedOutput.messages.map((m) => m.action);
  assert.ok(actions.indexOf('show-media') < actions.indexOf('media-window'));
  movedOutput.socket.close();

  control.socket.send(JSON.stringify({ action: 'clear-media' }));
  await waitFor(() => output.messages.some((message) => message.action === 'clear-media'));
  const clearedOutput = await connectWebSocket(`${wsUrl}/?session=media-test&role=output`);
  await waitFor(() => clearedOutput.messages.length >= 2);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(clearedOutput.messages.some((message) => message.action === 'show-media'), false);

  [control, output, lateOutput, clearedOutput].forEach(({ socket }) => socket.close());
});

test('relays control messages to outputs as text frames, which browsers can parse', async () => {
  const control = await connectWebSocket(`${wsUrl}/?session=text-frames&role=control`);
  const output = await connectWebSocket(`${wsUrl}/?session=text-frames&role=output`);
  try {
    const frame = new Promise((resolve) => output.socket.on('message', (data, isBinary) => {
      if (JSON.parse(data).action === 'show') resolve(isBinary);
    }));
    control.socket.send(JSON.stringify({ action: 'show', settings: {}, data: { type: 'custom', line1: 'Text frame' } }));
    assert.equal(await frame, false);
  } finally {
    control.socket.close();
    output.socket.close();
  }
});

test('sends saved session settings to outputs over the socket', async () => {
  const control = await connectWebSocket(`${wsUrl}/?session=output-settings&role=control`);
  const output = await connectWebSocket(`${wsUrl}/?session=output-settings&role=output`);
  try {
    control.socket.send(JSON.stringify({
      action: 'session-settings-save',
      settings: { style: 'gradient', accentColor: '#445566' },
    }));
    const received = await waitFor(() => output.messages.find((message) => message.action === 'settings'));
    assert.equal(received.settings.accentColor, '#445566');
  } finally {
    control.socket.close();
    output.socket.close();
  }
});

test('persists session settings and synchronizes all controls in the room', async () => {
  const first = await connectWebSocket(`${wsUrl}/?session=saved-session&role=control`);
  await waitFor(() => first.messages.some((message) => message.action === 'settings-required'));

  first.socket.send(JSON.stringify({
    action: 'session-settings-save',
    initializeOnly: true,
    settings: { style: 'gradient', accentColor: '#112233' },
    sessionSettings: {
      version: 1,
      overlayModeSettings: { bible: { style: 'gradient' }, speaker: { style: 'solid' }, custom: { style: 'minimal' } },
      presets: { overlay: [{ id: 'reference-1', mode: 'bible', label: 'John 3:16' }], ticker: [] },
    },
  }));

  const second = await connectWebSocket(`${wsUrl}/?session=saved-session&role=control`);
  const initial = await waitFor(() => second.messages.find((message) => message.action === 'session-settings'));
  assert.equal(initial.settings.accentColor, '#112233');
  assert.equal(initial.sessionSettings.overlayModeSettings.speaker.style, 'solid');
  assert.equal(initial.sessionSettings.presets.overlay[0].label, 'John 3:16');

  first.socket.send(JSON.stringify({
    action: 'session-presets-save',
    requestId: 'preset-save-1',
    presets: { overlay: [{ id: 'speaker-1', mode: 'speaker', label: 'Guest speaker' }], ticker: [] },
  }));
  const presetAcknowledgement = await waitFor(() => first.messages.find(
    (message) => message.action === 'session-save-ack' && message.requestId === 'preset-save-1'
  ));
  assert.equal(presetAcknowledgement.ok, true);
  assert.ok(presetAcknowledgement.updatedAt > 0);
  await waitFor(() => second.messages.find(
    (message) => message.action === 'session-settings'
      && message.sessionSettings?.presets?.overlay?.[0]?.label === 'Guest speaker'
  ));

  first.socket.send(JSON.stringify({
    action: 'session-presets-save',
    requestId: 'invalid-preset-save',
    presets: { overlay: 'invalid', ticker: [] },
  }));
  const rejected = await waitFor(() => first.messages.find(
    (message) => message.action === 'session-save-ack' && message.requestId === 'invalid-preset-save'
  ));
  assert.equal(rejected.ok, false);

  second.socket.send(JSON.stringify({
    action: 'session-settings-save',
    requestId: 'settings-save-2',
    settings: { style: 'frosted', accentColor: '#abcdef' },
    sessionSettings: {
      version: 1,
      overlayModeSettings: { bible: { style: 'frosted' }, speaker: { style: 'solid' }, custom: { style: 'minimal' } },
      presets: { overlay: [{ id: 'speaker-1', mode: 'speaker', label: 'Guest speaker' }], ticker: [] },
    },
  }));
  const acknowledged = await waitFor(() => second.messages.find(
    (message) => message.action === 'session-save-ack' && message.requestId === 'settings-save-2'
  ));
  assert.equal(acknowledged.ok, true);
  const reflected = await waitFor(() => first.messages.find(
    (message) => message.action === 'session-settings' && message.settings?.accentColor === '#abcdef'
  ));
  assert.equal(reflected.settings.style, 'frosted');

  first.socket.close();
  second.socket.close();
  await new Promise((resolve) => setTimeout(resolve, 50));

  const restored = await fetch(`${baseUrl}/api/state?session=saved-session`).then((response) => response.json());
  assert.equal(restored.settings.style, 'frosted');
  assert.equal(restored.settings.accentColor, '#abcdef');
  assert.equal(restored.sessionSettings.overlayModeSettings.bible.style, 'frosted');
  assert.equal(restored.sessionSettings.presets.overlay[0].label, 'Guest speaker');
  assert.ok(restored.settingsUpdatedAt > 0);
  assert.equal(fs.existsSync(path.join(sessionDataDir, 'saved-session.json')), true);
});

test('a new session ID needs six characters for control, not for outputs', async () => {
  const short = new WebSocket(`${wsUrl}/?session=abc&role=control`);
  const code = await new Promise((resolve) => short.once('close', resolve));
  assert.equal(code, 1008);
  const output = await connectWebSocket(`${wsUrl}/?session=abc&role=output`);
  output.socket.close();
});

test('rejects invalid WebSocket connection parameters', async () => {
  const socket = new WebSocket(`${wsUrl}/?session=bad%20id&role=control`);
  socket.on('error', () => {});
  const code = await new Promise((resolve, reject) => {
    socket.once('close', resolve);
    setTimeout(() => reject(new Error('Invalid connection remained open')), 2000);
  });
  assert.equal(code, 1008);
});

// Stays last, because it stops the server that this file uses.
test('quits on Ctrl+C although a browser keeps a spare connection open', async () => {
  const spare = net.connect(new URL(baseUrl).port, '127.0.0.1');
  spare.on('error', () => {});
  await new Promise((resolve) => spare.once('connect', resolve));
  await fetch(`${baseUrl}/robots.txt`); // answered after the server has accepted the spare connection
  child.kill('SIGINT');
  try {
    await waitFor(() => child.exitCode !== null, 5000);
  } finally {
    spare.destroy(); // so that a server that waits for it can still quit
  }
  assert.equal(child.exitCode, 0);
});
