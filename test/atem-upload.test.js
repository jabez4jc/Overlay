'use strict';

// The Lyrics Bridge's ATEM media pool upload: PNG decoding, and the whole path from a Take in
// Overlay to uploadStill() on a fake ATEM (the real server renders the PNG with Playwright).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const { test } = require('node:test');
const { PNG } = require('pngjs');
const WebSocket = require('ws');
const { decodePng } = require('../companion/atem-upload');
const { startBridge, validateBridgeConfig } = require('../companion/overlay-lyrics-bridge');

test('decodePng matches pngjs for RGBA and RGB images with every filter type', () => {
  for (const [colorType, channels] of [[6, 4], [2, 3]]) {
    const width = 37, height = 23;
    const png = new PNG({ width, height, colorType, inputHasAlpha: true });
    for (let i = 0; i < png.data.length; i++) png.data[i] = (i * 7919 + (i >> 5) * 31) & 255;
    for (const filterType of [0, 1, 2, 3, 4, -1]) {
      const file = PNG.sync.write(png, { colorType, filterType });
      const expected = PNG.sync.read(file); // always RGBA
      const got = decodePng(file);
      assert.deepEqual([got.width, got.height], [width, height]);
      assert.ok(got.data.equals(expected.data), `colorType ${colorType} filter ${filterType} (${channels} channels)`);
    }
  }
  assert.throws(() => decodePng(Buffer.from('not a png')), /not a PNG/);
});

test('validateBridgeConfig: ATEM upload is optional and validated', () => {
  const base = { key: `obk_${'A'.repeat(32)}`, app: 'openlp', host: '127.0.0.1' };
  assert.equal(validateBridgeConfig(base).atemHost, undefined);
  assert.deepEqual(
    [validateBridgeConfig({ ...base, atemHost: ' 192.168.10.240 ', atemSlot: '5' }).atemHost, validateBridgeConfig({ ...base, atemHost: '192.168.10.240', atemSlot: 5 }).atemSlot],
    ['192.168.10.240', 5],
  );
  assert.throws(() => validateBridgeConfig({ ...base, atemHost: 'http://x' }), /ATEM address/);
  assert.throws(() => validateBridgeConfig({ ...base, atemHost: '10.0.0.2', atemSlot: 0 }), /still slot/);
  assert.throws(() => validateBridgeConfig({ ...base, atemHost: '10.0.0.2', atemSlot: 2.5 }), /still slot/);
});

class FakeAtem extends EventEmitter {
  constructor() {
    super();
    FakeAtem.last = this;
    this.uploads = [];
    this.videoMode = { width: 1920, height: 1080 };
    this.state = { media: { stillPool: new Array(20) } };
  }
  async connect(host) { this.host = host; setTimeout(() => this.emit('connected'), 20); }
  async uploadStill(index, data, name) { this.uploads.push({ index, bytes: data.length, name, data }); }
  async destroy() {}
}

function reservePort() {
  return new Promise((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

async function waitFor(check, timeoutMs = 20000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const result = check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for condition');
}

let hasChromium = false;
try { hasChromium = fs.existsSync(require('playwright').chromium.executablePath()); } catch (_) {}

test('Only a session whose Bridge uploads to an ATEM is rendered, and the Bridge gets its PNG', { skip: !hasChromium && 'Playwright Chromium is not installed' }, async (t) => {
  const port = await reservePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-atem-test-'));
  const server = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), SESSION_DATA_DIR: dataDir, ATEM_PNG_PATH: path.join(dataDir, 'exp', 'atem-live.png') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (c) => { log += c; });
  server.stderr.on('data', (c) => { log += c; });
  t.after(() => { server.kill('SIGINT'); fs.rmSync(dataDir, { recursive: true, force: true }); });
  await waitFor(() => log.includes('Server Mode'), 5000);

  const connect = (session) => new Promise((resolve) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/?session=${session}&role=control`);
    const messages = [];
    socket.on('message', (raw) => messages.push(JSON.parse(raw)));
    socket.on('open', () => resolve({ socket, messages }));
  });
  // A session without an ATEM bridge never starts a headless render.
  const plain = await connect('plain-church');
  const control = await connect('atem-bridged');
  t.after(() => { plain.socket.close(); control.socket.close(); });
  const take = { action: 'show', data: { type: 'custom', line1: 'Amazing grace', line2: '', customLines: 1 }, settings: { style: 'classic' } }; // a control sends its settings with each Take
  const pngFile = (s) => path.join(dataDir, 'exp', `atem-live-${s}-straight.png`);
  const hasInk = (s) => fs.existsSync(pngFile(s)) && PNG.sync.read(fs.readFileSync(pngFile(s))).data.some((v, i) => i % 4 === 3 && v);
  plain.socket.send(JSON.stringify(take));
  await new Promise((resolve) => setTimeout(resolve, 1500)); // it would have exported by now
  assert.equal(fs.existsSync(pngFile('plain-church')), false);
  control.socket.send(JSON.stringify({ action: 'bridge-key', op: 'generate' }));
  const { key } = await waitFor(() => control.messages.find((m) => m.action === 'bridge-key'));

  const config = validateBridgeConfig({ server: `http://127.0.0.1:${port}`, key, app: 'openlp', host: '127.0.0.1', httpPort: 1, wsPort: 1, atemHost: '192.168.10.240', atemSlot: 3 });
  const logs = [];
  const received = []; // everything the server sends the bridge
  class RecordingWebSocket extends globalThis.WebSocket {
    constructor(url) {
      super(url);
      this.addEventListener('message', (e) => received.push(typeof e.data === 'string' ? e.data : Buffer.from(e.data).toString('latin1')));
    }
  }
  const bridge = startBridge(config, { log: (line) => logs.push(line), AtemImpl: FakeAtem, WebSocketImpl: RecordingWebSocket });
  t.after(() => bridge.stop());
  const atem = await waitFor(() => FakeAtem.last);
  assert.equal(atem.host, '192.168.10.240');

  // Connecting with ATEM on uploads the current (empty) frame.
  await waitFor(() => atem.uploads.length >= 1);
  assert.deepEqual([atem.uploads[0].index, atem.uploads[0].bytes, atem.uploads[0].name], [2, 1920 * 1080 * 4, 'Overlay lower third']);
  const isBlank = (u) => !u.data.some((v, i) => i % 4 === 3 && v);
  assert.ok(isBlank(atem.uploads[0]));

  control.socket.send(JSON.stringify(take));
  const shown = await waitFor(() => atem.uploads.find((u) => !isBlank(u)));
  assert.equal(shown.index, 2);
  assert.ok(hasInk('atem-bridged'));
  assert.ok(bridge.atem.uploadedAt > 0 && !bridge.atem.error, logs.join('\n'));

  // The ATEM changes video mode: the still follows it, with the same layout scaled (2× for Ultra HD).
  const inkBox = (u, width) => {
    const box = [width, Infinity, -1, -1];
    for (let i = 3; i < u.data.length; i += 4) {
      if (u.data[i] < 128) continue; // solid pixels only: a soft shadow's faint edge differs by resolution
      const x = ((i - 3) / 4) % width, y = Math.floor((i - 3) / 4 / width);
      box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
    }
    return box;
  };
  const hd = inkBox(shown, 1920);
  for (const [width, height] of [[3840, 2160], [1280, 720]]) {
    atem.videoMode = { width, height };
    atem.emit('stateChanged');
    const still = await waitFor(() => atem.uploads.find((u) => u.bytes === width * height * 4 && !isBlank(u)));
    const scale = width / 1920;
    inkBox(still, width).forEach((v, i) => assert.ok(Math.abs(v - hd[i] * scale) <= 2 * scale + 1, `${width}×${height} box ${inkBox(still, width)} vs 1080 ${hd}`));
  }
  assert.equal(bridge.atem.size, '1280x720');
  assert.ok(!bridge.atem.error, bridge.atem.error);

  const count = atem.uploads.length;
  control.socket.send(JSON.stringify({ action: 'clear' }));
  await waitFor(() => atem.uploads.length > count && isBlank(atem.uploads.at(-1)));
  // The bridge key still never reveals the Session ID.
  assert.ok(received.length >= 3);
  assert.equal(received.some((m) => m.includes('atem-bridged')), false);
});

test('Bridge: an ATEM in another video mode gets a clear error, not an upload', async () => {
  const { createAtemUploader } = require('../companion/atem-upload');
  const png = PNG.sync.write(new PNG({ width: 1920, height: 1080 }));
  class Atem720 extends FakeAtem { constructor() { super(); this.videoMode = { width: 1280, height: 720 }; } }
  const uploader = createAtemUploader({ host: '10.0.0.2', slot: 1, AtemImpl: Atem720 });
  uploader.update(png); // waits for the connection
  await waitFor(() => uploader.status.error);
  assert.match(uploader.status.error, /1280×720 but the PNG is 1920×1080/);
  assert.equal(FakeAtem.last.uploads.length, 0);
  uploader.stop();
});
