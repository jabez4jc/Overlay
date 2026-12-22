'use strict';

// Runs the real Overlay server against a fake OpenLP (HTTP live-items + state WebSocket)
// a fake FreeShow REST API and a fake Remote VerseVIEW (its bare-LF HTTP server).
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { after, before, test } = require('node:test');
const WebSocket = require('ws');
const { cleanSlideText, extractLiveText, validateConfig } = require('../lib/openlp');
const verseview = require('../lib/verseview');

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

async function waitFor(check, timeoutMs = 4000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const result = check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Timed out waiting for condition');
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const messages = [];
    socket.on('message', (raw) => { try { messages.push(JSON.parse(raw)); } catch (_) {} });
    socket.once('open', () => resolve({ socket, messages }));
    socket.once('error', reject);
  });
}

let overlay;
let overlayWs;
let openLpHttp;
let openLpWss;
let openLpHttpPort;
let openLpWsPort;
let sessionDataDir;
let liveItem = {};
let freeShowHttp;
let freeShowPort;
let freeShowText = null; // null -> 204 (no live slide)
let freeShowAuthFailures = 0;
let verseViewServer;
let verseViewPort;
let verseViewContent = ''; // what Remote VerseVIEW returns for command=9 ('' = nothing presented)

function pushOpenLpState(results) {
  for (const client of openLpWss.clients) client.send(Buffer.from(JSON.stringify({ results })));
}

before(async () => {
  openLpHttpPort = await reservePort();
  openLpWsPort = await reservePort();
  openLpHttp = http.createServer((req, res) => {
    if (req.url !== '/api/v2/controller/live-items') { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(liveItem));
  });
  await new Promise((resolve) => openLpHttp.listen(openLpHttpPort, '127.0.0.1', resolve));
  openLpWss = new WebSocket.Server({ host: '127.0.0.1', port: openLpWsPort });

  freeShowPort = await reservePort();
  freeShowHttp = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      if (req.headers.authorization !== 'Bearer secret') {
        freeShowAuthFailures++;
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end('{"status":401,"error":"Unauthorized"}');
        return;
      }
      const { action } = JSON.parse(body || '{}');
      if (req.method !== 'POST' || action !== 'get_output_slide_text' || freeShowText === null) { res.writeHead(204); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ action, data: freeShowText }));
    });
  });
  await new Promise((resolve) => freeShowHttp.listen(freeShowPort, '127.0.0.1', resolve));

  // Like VerseVIEW's AIR socket server: reads one request, answers with bare-LF headers and no
  // Content-Length, then closes. Only the query's command matters, not the path.
  // JSON content is answered like the 2026 builds: CRLF headers, chunked, split mid-character.
  verseViewPort = await reservePort();
  verseViewServer = net.createServer((socket) => socket.once('data', (data) => {
    const target = String(data).split(' ')[1] || '';
    if (!/\?command=9&/.test(target)) { socket.end('HTTP/1.1 404 Not Found\nContent-Type: text/html\n\n'); return; }
    if (!verseViewContent.startsWith('{')) { socket.end(`HTTP/1.1 200 OK\nContent-Type: text/html\n\n${verseViewContent}`); return; }
    const body = Buffer.from(verseViewContent);
    const cut = body.indexOf(Buffer.from('\u00e9')) + 1; // inside the two-byte é
    const chunk = (b) => Buffer.concat([Buffer.from(`${b.length.toString(16)}\r\n`), b, Buffer.from('\r\n')]);
    socket.end(Buffer.concat([Buffer.from('HTTP/1.1 200 OK\r\nContent-Type: text/plain\r\nTransfer-Encoding: chunked\r\n\r\n'),
      chunk(body.subarray(0, cut)), chunk(body.subarray(cut)), Buffer.from('0\r\n\r\n')]));
  }));
  await new Promise((resolve) => verseViewServer.listen(verseViewPort, '127.0.0.1', resolve));

  const port = await reservePort();
  overlayWs = `ws://127.0.0.1:${port}`;
  sessionDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-openlp-test-'));
  overlay = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), ATEM_PNG_EXPORT: '0', SESSION_DATA_DIR: sessionDataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  overlay.stdout.on('data', (chunk) => { log += chunk; });
  overlay.stderr.on('data', (chunk) => { log += chunk; });
  await waitFor(() => log.includes('Server Mode'), 5000);
});

after(async () => {
  if (overlay && overlay.exitCode == null) {
    overlay.kill('SIGINT');
    await new Promise((resolve) => overlay.once('exit', resolve));
  }
  openLpWss.close();
  openLpHttp.close();
  freeShowHttp.close();
  verseViewServer.close();
  fs.rmSync(sessionDataDir, { recursive: true, force: true });
});

test('cleans OpenLP slide text and ignores non-text items', () => {
  assert.equal(cleanSlideText('{b}Amazing{/b} [G]grace{br}how [D7]sweet\r\n\n\n\nthe sound'), 'Amazing grace\nhow sweet\n\nthe sound');
  const song = { name: 'songs', slides: [{ text: 'v1', selected: false }, { text: 'v2', selected: true }] };
  assert.equal(extractLiveText(song), 'v2');
  assert.equal(extractLiveText({ name: 'presentations', slides: [{ text: 'deck.pptx', selected: true }] }), '');
  assert.equal(validateConfig({ host: 'http://evil/', httpPort: 1 }), null);
  assert.equal(validateConfig({ host: '127.0.0.1', httpPort: 70000 }), null);
  assert.deepEqual(validateConfig({ host: 'openlp.local' }), { host: 'openlp.local', httpPort: 4316, wsPort: 4317 });
});

test('follows the OpenLP live slide, clears on blank and non-text items, and stops on request', async () => {
  const control = await connect(`${overlayWs}/?session=lyrics&role=control`);
  const output = await connect(`${overlayWs}/?session=lyrics&role=output`);
  await waitFor(() => control.messages.some((m) => m.action === 'openlp-status'));

  control.socket.send(JSON.stringify({
    action: 'openlp-config', follow: true, host: '127.0.0.1', httpPort: openLpHttpPort, wsPort: openLpWsPort,
  }));
  await waitFor(() => openLpWss.clients.size === 1);
  await waitFor(() => control.messages.some((m) => m.action === 'openlp-status' && m.following && m.connected));
  assert.equal(output.messages.some((m) => m.action === 'openlp-config'), false);

  liveItem = { name: 'songs', slides: [{ text: '{b}Amazing grace{/b}\nhow sweet the sound', selected: true, chords: '' }] };
  pushOpenLpState({ item: 'abc', slide: 0, blank: false, theme: false, display: false });
  const shown = await waitFor(() => output.messages.find((m) => m.action === 'show'));
  assert.equal(shown.data.type, 'custom');
  assert.equal(shown.data.line1, 'Amazing grace\nhow sweet the sound');
  assert.equal(shown.data.customInputLineCount, 2);

  pushOpenLpState({ item: 'abc', slide: 0, blank: true, theme: false, display: false });
  await waitFor(() => output.messages.some((m) => m.action === 'clear'));

  const clearsBefore = output.messages.filter((m) => m.action === 'clear').length;
  pushOpenLpState({ item: 'abc', slide: 0, blank: false, theme: false, display: false });
  await waitFor(() => output.messages.filter((m) => m.action === 'show').length === 2);
  liveItem = { name: 'presentations', slides: [{ text: 'deck.pptx', selected: true }] };
  pushOpenLpState({ item: 'def', slide: 0, blank: false, theme: false, display: false });
  await waitFor(() => output.messages.filter((m) => m.action === 'clear').length === clearsBefore + 1);

  liveItem = { name: 'songs', slides: [{ text: 'Verse two', selected: true }] };
  pushOpenLpState({ item: 'ghi', slide: 0, blank: false, theme: false, display: false });
  await waitFor(() => output.messages.some((m) => m.action === 'show' && m.data.line1 === 'Verse two'));

  control.socket.send(JSON.stringify({ action: 'openlp-config', follow: false }));
  await waitFor(() => control.messages.some((m) => m.action === 'openlp-status' && !m.following));
  await waitFor(() => output.messages.filter((m) => m.action === 'clear').length === clearsBefore + 2);
  await waitFor(() => openLpWss.clients.size === 0);

  control.socket.close();
  output.socket.close();
});

test('follows the FreeShow live slide text and never echoes the API password', async () => {
  const control = await connect(`${overlayWs}/?session=freeshow&role=control`);
  const output = await connect(`${overlayWs}/?session=freeshow&role=output`);
  await waitFor(() => control.messages.some((m) => m.action === 'openlp-status'));

  control.socket.send(JSON.stringify({
    action: 'openlp-config', follow: true, source: 'freeshow', host: '127.0.0.1', port: freeShowPort, password: 'wrong',
  }));
  await waitFor(() => control.messages.some((m) => m.action === 'openlp-status' && /password/.test(m.error)));
  assert.ok(freeShowAuthFailures > 0);

  control.socket.send(JSON.stringify({
    action: 'openlp-config', follow: true, source: 'freeshow', host: '127.0.0.1', port: freeShowPort, password: 'secret',
  }));
  freeShowText = '  How great  \n is our God \n\n\n\nSing with me';
  const shown = await waitFor(() => output.messages.find((m) => m.action === 'show'), 5000);
  assert.equal(shown.data.line1, 'How great\nis our God\n\nSing with me');
  assert.equal(shown.data.source, 'freeshow');

  freeShowText = null;
  await waitFor(() => output.messages.some((m) => m.action === 'clear'), 5000);

  const statuses = control.messages.filter((m) => m.action === 'openlp-status');
  assert.equal(statuses.some((m) => JSON.stringify(m).includes('secret') || JSON.stringify(m).includes('wrong')), false);
  assert.equal(output.messages.some((m) => m.action === 'openlp-config'), false);

  control.socket.send(JSON.stringify({ action: 'openlp-config', follow: false }));
  await waitFor(() => control.messages.some((m) => m.action === 'openlp-status' && !m.following && m === control.messages.at(-1)));
  control.socket.close();
  output.socket.close();
});

const vvSlide = (title, text1, text2 = '') => [title, 'JC_Malayalam', 'Arial', text1, text2].join('<newelement>');
const vvJson = (content1, content2 = '') => JSON.stringify({ content1, content2, content1next: '', content2next: '', font1: 'Arial', font2: 'Arial', title: '', slideimg: '', slideimgnext: '' });

test('reads VerseVIEW stage view content', () => {
  assert.equal(verseview.parseStageContent(''), '');
  assert.equal(verseview.parseStageContent(vvSlide('', 'Amazing grace<BR> how sweet<br/>the &amp; sound &#8212; &lt;b&gt;', 'second')), 'Amazing grace\nhow sweet\nthe & sound \u2014 <b>\nsecond');
  assert.equal(verseview.parseStageContent(vvSlide('John 3', '', 'Only the <i>second</i> language')), 'Only the second language');
  assert.equal(verseview.parseStageContent(vvSlide('', '&constructor; &#0;x')), '&constructor; x');
  assert.equal(verseview.parseStageContent(vvJson('But a broken spirit<BR>dries up the bones', '\u0b89\u0b9f\u0bc8\u0ba8\u0bcd\u0ba4<BR>\u0b86\u0bb5\u0bbf')), 'But a broken spirit\ndries up the bones\n\u0b89\u0b9f\u0bc8\u0ba8\u0bcd\u0ba4\n\u0b86\u0bb5\u0bbf');
  assert.equal(verseview.parseStageContent(vvJson('Same<BR>text', 'Same<br>text')), 'Same\ntext');
  assert.equal(verseview.parseStageContent(vvJson('', 'Only the second')), 'Only the second');
  assert.equal(verseview.parseStageContent(vvJson('')), '');
  assert.deepEqual(verseview.validateConfig({ host: '192.168.1.20' }), { host: '192.168.1.20', port: 50000 });
  assert.equal(verseview.validateConfig({ host: 'a b', port: 50000 }), null);
  assert.equal(verseview.validateConfig({ host: '127.0.0.1', port: 70000 }), null);
});

test('follows the VerseVIEW stage view, directly and through the Lyrics Bridge', async () => {
  const { startBridge, validateBridgeConfig } = require('../companion/overlay-lyrics-bridge');
  const control = await connect(`${overlayWs}/?session=verseview&role=control`);
  const output = await connect(`${overlayWs}/?session=verseview&role=output`);
  const status = () => [...control.messages].reverse().find((m) => m.action === 'openlp-status');
  await waitFor(() => status());

  // Nothing listening: retrying, not connected.
  const closedPort = await reservePort();
  control.socket.send(JSON.stringify({ action: 'openlp-config', follow: true, source: 'verseview', host: '127.0.0.1', port: closedPort }));
  await waitFor(() => status().following && !status().connected && /retrying/.test(status().error));

  verseViewContent = vvSlide('', 'Amazing grace<BR>How sweet the sound', 'Second language');
  control.socket.send(JSON.stringify({ action: 'openlp-config', follow: true, source: 'verseview', host: '127.0.0.1', port: verseViewPort }));
  const shown = await waitFor(() => output.messages.find((m) => m.action === 'show'), 5000);
  assert.equal(shown.data.line1, 'Amazing grace\nHow sweet the sound\nSecond language');
  assert.equal(shown.data.customLines, 3);
  assert.equal(shown.data.source, 'verseview');
  assert.equal(status().config.source, 'verseview');
  verseViewContent = '';
  await waitFor(() => output.messages.some((m) => m.action === 'clear'), 5000);
  control.socket.send(JSON.stringify({ action: 'openlp-config', follow: false }));
  await waitFor(() => !status().following);

  control.socket.send(JSON.stringify({ action: 'bridge-key', op: 'generate' }));
  const { key } = await waitFor(() => control.messages.find((m) => m.action === 'bridge-key'));
  verseViewContent = vvJson('16 For God so loved the world, caf\u00e9');
  const config = validateBridgeConfig({ server: overlayWs.replace('ws:', 'http:'), key, app: 'verseview', host: '127.0.0.1', port: String(verseViewPort) });
  assert.equal(config.port, verseViewPort);
  const bridge = startBridge(config, { log: () => {} });
  await waitFor(() => status().bridge.online && status().bridge.appConnected);
  assert.equal(status().bridge.source, 'verseview');
  control.socket.send(JSON.stringify({ action: 'openlp-config', follow: true, source: 'bridge' }));
  await waitFor(() => output.messages.some((m) => m.action === 'show' && m.data.line1 === '16 For God so loved the world, caf\u00e9'));

  bridge.stop();
  verseViewContent = '';
  control.socket.send(JSON.stringify({ action: 'bridge-key', op: 'revoke' }));
  control.socket.send(JSON.stringify({ action: 'openlp-config', follow: false }));
  await waitFor(() => !status().bridge.keySet && !status().following);
  control.socket.close();
  output.socket.close();
});

test('Lyrics Bridge: key-authenticated, lyrics-only, and on air only while a control follows it', async () => {
  const { startBridge, validateBridgeConfig } = require('../companion/overlay-lyrics-bridge');
  const control = await connect(`${overlayWs}/?session=bridged&role=control`);
  const output = await connect(`${overlayWs}/?session=bridged&role=output`);
  const status = () => [...control.messages].reverse().find((m) => m.action === 'openlp-status');
  await waitFor(() => status());
  assert.equal(status().bridge.keySet, false);

  // A made-up key is refused.
  const closeCode = (url, key) => new Promise((resolve) => {
    const socket = new WebSocket(url);
    socket.on('open', () => socket.send(JSON.stringify({ action: 'bridge-hello', key })));
    socket.on('close', (code) => resolve(code));
  });
  assert.equal(await closeCode(`${overlayWs}/?role=bridge`, `obk_${'A'.repeat(32)}`), 4001);

  // The key goes only to the control that asked for it.
  control.socket.send(JSON.stringify({ action: 'bridge-key', op: 'generate' }));
  const { key } = await waitFor(() => control.messages.find((m) => m.action === 'bridge-key'));
  assert.match(key, /^obk_[A-Za-z0-9_-]{32}$/);
  await waitFor(() => status().bridge.keySet);
  assert.equal(output.messages.some((m) => m.action === 'bridge-key' || JSON.stringify(m).includes(key)), false);
  assert.equal(fs.readFileSync(path.join(sessionDataDir, 'bridge-keys.store'), 'utf8').includes(key), false);

  freeShowText = 'Bridge verse one';
  const logs = [];
  const config = validateBridgeConfig({
    server: overlayWs.replace('ws:', 'http:'), key, app: 'freeshow', host: '127.0.0.1', port: freeShowPort, password: 'secret',
  });
  const bridge = startBridge(config, { log: (line) => logs.push(line) });
  await waitFor(() => status().bridge.online && status().bridge.appConnected);
  assert.equal(status().bridge.source, 'freeshow');

  // Not following yet: nothing reaches the output.
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(output.messages.some((m) => m.action === 'show'), false);

  control.socket.send(JSON.stringify({ action: 'openlp-config', follow: true, source: 'bridge' }));
  const shown = await waitFor(() => output.messages.find((m) => m.action === 'show'));
  assert.equal(shown.data.line1, 'Bridge verse one');
  assert.equal(shown.data.source, 'bridge');
  freeShowText = 'Bridge verse two';
  await waitFor(() => output.messages.some((m) => m.action === 'show' && m.data.line1 === 'Bridge verse two'));
  freeShowText = null;
  await waitFor(() => output.messages.some((m) => m.action === 'clear'));

  // A new key disconnects the bridge; the old key no longer works.
  control.socket.send(JSON.stringify({ action: 'bridge-key', op: 'generate' }));
  await waitFor(() => logs.some((line) => line.includes('Bridge key replaced')));
  await waitFor(() => !status().bridge.online && status().following && status().error.includes('offline'));
  assert.equal(await closeCode(`${overlayWs}/?role=bridge`, key), 4001);
  bridge.stop();

  control.socket.send(JSON.stringify({ action: 'bridge-key', op: 'revoke' }));
  await waitFor(() => !status().bridge.keySet);
  control.socket.send(JSON.stringify({ action: 'openlp-config', follow: false }));
  await waitFor(() => !status().following);
  control.socket.close();
  output.socket.close();
});

test('Lyrics Bridge: a bridge cannot send graphics or settings', async () => {
  const control = await connect(`${overlayWs}/?session=bridge-limits&role=control`);
  const output = await connect(`${overlayWs}/?session=bridge-limits&role=output`);
  control.socket.send(JSON.stringify({ action: 'bridge-key', op: 'generate' }));
  const { key } = await waitFor(() => control.messages.find((m) => m.action === 'bridge-key'));
  const bridge = await connect(`${overlayWs}/?role=bridge`);
  bridge.socket.send(JSON.stringify({ action: 'bridge-hello', key }));
  await waitFor(() => bridge.messages.some((m) => m.action === 'bridge-welcome'));
  bridge.socket.send(JSON.stringify({ action: 'show', data: { type: 'custom', line1: 'not allowed' } }));
  bridge.socket.send(JSON.stringify({ action: 'show-media', data: { src: 'data:image/png;base64,AAAA' } }));
  bridge.socket.send(JSON.stringify({ action: 'settings', settings: { style: 'x' } }));
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(output.messages.some((m) => ['show', 'show-media', 'settings'].includes(m.action) && JSON.stringify(m).includes('not allowed')), false);
  assert.equal(output.messages.some((m) => m.action === 'show-media'), false);
  assert.equal(bridge.messages.length, 1); // only the welcome: no session content is sent to a bridge
  [control, output, bridge].forEach(({ socket }) => socket.close());
});

test('Lyrics Bridge window: saves settings, never returns the key, refuses other websites', async () => {
  const { serve } = require('../companion/gui');
  const control = await connect(`${overlayWs}/?session=bridge-gui&role=control`);
  control.socket.send(JSON.stringify({ action: 'bridge-key', op: 'generate' }));
  const { key } = await waitFor(() => control.messages.find((m) => m.action === 'bridge-key'));
  const configFile = path.join(sessionDataDir, 'gui-bridge.json');
  const gui = serve([], { configFile, port: 0, open: false });
  await new Promise((resolve) => gui.server.once('listening', resolve));
  const base = `http://127.0.0.1:${gui.server.address().port}`;
  const post = (p, body, headers = {}) => fetch(base + p, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  try {
    const page = await fetch(base + '/');
    assert.match(await page.text(), /Overlay Lyrics Bridge/);
    assert.equal((await (await fetch(base + '/api/state')).json()).config, null);

    // Other websites: wrong Host (DNS rebinding), wrong Origin, or a plain form post.
    const raw = (headers) => new Promise((resolve) => {
      const req = http.request(`${base}/api/quit`, { method: 'POST', headers }, (res) => resolve(res.statusCode));
      req.end('{}');
    });
    assert.equal(await raw({ Host: 'evil.example', 'Content-Type': 'application/json' }), 403);
    assert.equal((await post('/api/quit', {}, { Origin: 'https://evil.example' })).status, 403);
    assert.equal(await raw({ 'Content-Type': 'application/x-www-form-urlencoded' }), 403);

    const early = await post('/api/settings', { atemHost: '192.168.10.240' });
    assert.equal(early.status, 400);
    assert.match((await early.json()).error, /bridge key under Overlay connection/);
    const bad = await post('/api/settings', { key: 'nope', app: 'freeshow', host: '127.0.0.1', port: freeShowPort });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /not a bridge key/);

    // First setup: the Overlay connection section sends only the address and key.
    const first = await (await post('/api/settings', { server: overlayWs.replace('ws:', 'http:'), key })).json();
    assert.equal(first.config.app, 'openlp');

    freeShowText = 'Window verse';
    const settings = { server: overlayWs.replace('ws:', 'http:'), key, app: 'freeshow', host: '127.0.0.1', port: String(freeShowPort), password: 'secret' };
    const saved = await (await post('/api/settings', settings)).json();
    assert.equal(saved.config.hasKey, true);
    assert.equal(JSON.stringify(saved).includes(key), false);
    assert.equal(JSON.stringify(saved).includes('secret'), false);
    assert.equal(JSON.parse(fs.readFileSync(configFile, 'utf8')).key, key);
    if (process.platform !== 'win32') assert.equal(fs.statSync(configFile).mode & 0o777, 0o600);
    const state = async () => (await fetch(base + '/api/state')).json();
    let s;
    for (let i = 0; i < 100 && !((s = await state()).overlay === 'online' && s.appConnected && s.text); i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(s.overlay, 'online');
    assert.equal(s.text, 'Window verse');

    // Saving again with the key and password left empty keeps the saved ones.
    await post('/api/settings', { ...settings, key: '', password: '' });
    const kept = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    assert.equal(kept.key, key);
    assert.equal(kept.password, 'secret');

    // Each section saves on its own and leaves the others as they were.
    const atem = await (await post('/api/settings', { atemHost: '127.0.0.1', atemSlot: 3 })).json();
    assert.equal(atem.config.app, 'freeshow');
    assert.equal(atem.config.port, freeShowPort);
    const lyrics = await (await post('/api/settings', { app: 'openlp', host: '127.0.0.1', httpPort: 4316, wsPort: 4317 })).json();
    assert.equal(lyrics.config.app, 'openlp');
    assert.equal(lyrics.config.atemSlot, 3);
    assert.equal(lyrics.config.hasPassword, false);
    assert.equal(JSON.parse(fs.readFileSync(configFile, 'utf8')).key, key);
    assert.equal((await (await post('/api/settings', { atemHost: '' })).json()).config.atemHost, '');

    assert.equal((await (await post('/api/stop', {})).json()).running, false);
  } finally {
    gui.stop();
    freeShowText = null;
    control.socket.send(JSON.stringify({ action: 'bridge-key', op: 'revoke' }));
    control.socket.close();
  }
});
