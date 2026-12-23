'use strict';

// Session PIN: control pages of a locked session need the PIN (or this device's token); outputs never do.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { after, before, test } = require('node:test');
const WebSocket = require('ws');
const { createSessionLockStore } = require('../lib/session-locks');

let child;
let port;
let dataDir;

function reservePort() {
  return new Promise((resolve) => {
    const probe = net.createServer().listen(0, '127.0.0.1', () => {
      const { port: p } = probe.address();
      probe.close(() => resolve(p));
    });
  });
}

async function waitFor(check, timeoutMs = 3000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const result = check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Timed out waiting for server state');
}

function connect(session, role = 'control') {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/?session=${session}&role=${role}`);
    const messages = [];
    socket.on('message', (raw) => { try { messages.push(JSON.parse(raw)); } catch (_) {} });
    socket.once('open', () => resolve({
      socket,
      messages,
      send: (msg) => socket.send(JSON.stringify(msg)),
      // The newest session-lock message after `from` messages.
      lock: (from = 0) => waitFor(() => messages.slice(from).reverse().find((m) => m.action === 'session-lock')),
    }));
    socket.once('error', reject);
  });
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
const take = (line1) => ({ action: 'show', data: { type: 'custom', line1, line2: '' }, settings: { style: 'classic' } });

before(async () => {
  port = await reservePort();
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-pin-test-'));
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: String(port), ATEM_PNG_EXPORT: '0', SESSION_DATA_DIR: dataDir, OPENLP_INTEGRATION: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (c) => { log += c; });
  child.stderr.on('data', (c) => { log += c; });
  await waitFor(() => log.includes('Server Mode'), 5000);
});

after(async () => {
  if (child && child.exitCode == null) {
    child.kill('SIGINT');
    await new Promise((resolve) => child.once('exit', resolve));
  }
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('a PIN locks out other control pages, including one already connected; outputs are unaffected', async (t) => {
  const owner = await connect('pin-church');
  const intruder = await connect('pin-church');
  const output = await connect('pin-church', 'output');
  t.after(() => [owner, intruder, output].forEach((c) => c.socket.close()));
  assert.deepEqual(await owner.lock(), { action: 'session-lock', locked: false, authed: true });

  // Not a PIN: refused, nothing changes.
  owner.send({ action: 'session-pin', op: 'set', pin: '12ab' });
  assert.match((await waitFor(() => owner.messages.find((m) => m.error))).error, /4 to 8 digits/);

  let mark = owner.messages.length;
  owner.send({ action: 'session-pin', op: 'set', pin: '2468' });
  const set = await waitFor(() => owner.messages.slice(mark).find((m) => m.pinSet));
  assert.equal(set.locked, true);
  assert.equal(set.authed, true);
  assert.match(set.token, /^[A-Za-z0-9_-]{43}$/);

  // The page that was already in the session must now enter the PIN, and can change nothing.
  assert.deepEqual(await intruder.lock(1), { action: 'session-lock', locked: true, authed: false });
  intruder.send(take('Hijacked'));
  intruder.send({ action: 'session-settings-save', requestId: 'r1', settings: { style: 'gradient' } });
  intruder.send({ action: 'session-pin', op: 'remove' });
  const ack = await waitFor(() => intruder.messages.find((m) => m.requestId === 'r1'));
  assert.equal(ack.ok, false);
  await settle();
  assert.equal(output.messages.some((m) => m.action === 'show'), false);

  // The owner still controls the session, and outputs need no PIN.
  owner.send(take('Welcome'));
  const shown = await waitFor(() => output.messages.find((m) => m.action === 'show'));
  assert.equal(shown.data.line1, 'Welcome');
  assert.equal(intruder.messages.slice(1).some((m) => m.action === 'session-lock' && !m.locked), false);

  // A newly opened control page gets only the lock state: no settings, presets or lyrics status.
  const late = await connect('pin-church');
  t.after(() => late.socket.close());
  assert.deepEqual(await late.lock(), { action: 'session-lock', locked: true, authed: false });
  // Nor what goes on air while the page waits for the PIN.
  owner.send(take('Second verse'));
  await waitFor(() => output.messages.find((m) => m.data?.line1 === 'Second verse'));
  await settle();
  assert.deepEqual(late.messages.map((m) => m.action), ['session-lock']);
  assert.equal(intruder.messages.some((m) => m.action === 'show'), false);

  late.send({ action: 'session-unlock', pin: '1111' });
  assert.equal((await waitFor(() => late.messages.find((m) => m.error))).error, 'Wrong PIN.');
  mark = late.messages.length;
  late.send({ action: 'session-unlock', pin: '2468' });
  const unlocked = await waitFor(() => late.messages.slice(mark).find((m) => m.action === 'session-lock' && m.authed));
  assert.equal(unlocked.token, set.token);
  await waitFor(() => late.messages.some((m) => m.action === 'openlp-status'));

  // This device's saved token unlocks without the PIN; a wrong one is refused.
  const remembered = await connect('pin-church');
  t.after(() => remembered.socket.close());
  await remembered.lock();
  remembered.send({ action: 'session-auth', token: set.token });
  await waitFor(() => remembered.messages.some((m) => m.action === 'session-lock' && m.authed));
  const forged = await connect('pin-church');
  t.after(() => forged.socket.close());
  await forged.lock();
  forged.send({ action: 'session-auth', token: 'A'.repeat(43) });
  assert.equal((await waitFor(() => forged.messages.find((m) => m.tokenRejected))).authed, false);

  // Changing the PIN signs every other page out, and old tokens stop working.
  mark = owner.messages.length;
  owner.send({ action: 'session-pin', op: 'set', pin: '13579' });
  const changed = await waitFor(() => owner.messages.slice(mark).find((m) => m.pinSet));
  assert.notEqual(changed.token, set.token);
  await waitFor(() => late.messages.at(-1)?.action === 'session-lock' && late.messages.at(-1).authed === false);
  const stale = await connect('pin-church');
  t.after(() => stale.socket.close());
  await stale.lock();
  stale.send({ action: 'session-auth', token: set.token });
  await waitFor(() => stale.messages.some((m) => m.tokenRejected));

  // Removing the PIN opens the session to every control page again.
  owner.send({ action: 'session-pin', op: 'remove' });
  await waitFor(() => intruder.messages.some((m) => m.action === 'session-lock' && !m.locked && m.authed));
  intruder.send(take('Open again'));
  await waitFor(() => output.messages.some((m) => m.action === 'show' && m.data.line1 === 'Open again'));
});

test('wrong PINs are slowed down after five tries, even for the right PIN', async (t) => {
  const owner = await connect('pin-guess');
  owner.send({ action: 'session-pin', op: 'set', pin: '4321' });
  await waitFor(() => owner.messages.some((m) => m.pinSet));
  const guesser = await connect('pin-guess');
  t.after(() => { owner.socket.close(); guesser.socket.close(); });
  await guesser.lock();
  for (let i = 0; i < 5; i++) {
    const mark = guesser.messages.length;
    guesser.send({ action: 'session-unlock', pin: `000${i}` });
    assert.equal((await waitFor(() => guesser.messages.slice(mark).find((m) => m.error))).error, 'Wrong PIN.');
  }
  const mark = guesser.messages.length;
  guesser.send({ action: 'session-unlock', pin: '4321' });
  const blocked = await waitFor(() => guesser.messages.slice(mark).find((m) => m.error));
  assert.match(blocked.error, /Too many wrong PINs\. Try again in (29|30) seconds\./);
  assert.equal(blocked.authed, false);
});

test('the PIN store keeps only a salted hash and survives a restart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-pin-store-'));
  try {
    const file = path.join(dir, 'session-locks.store');
    const store = createSessionLockStore(file);
    const token = store.setPin('church', '987654');
    const saved = fs.readFileSync(file, 'utf8');
    assert.equal(saved.includes('987654'), false);
    assert.equal(saved.includes(token), false);
    assert.equal(fs.statSync(file).mode & 0o077, 0); // owner-only file

    const reloaded = createSessionLockStore(file);
    assert.equal(reloaded.isLocked('church'), true);
    assert.equal(reloaded.isLocked('other'), false);
    assert.equal(reloaded.checkPin('church', '987654'), token);
    assert.equal(reloaded.checkPin('church', '987655'), null);
    assert.equal(reloaded.checkToken('church', token), true);
    assert.equal(reloaded.checkToken('other', token), false); // a token belongs to one session
    reloaded.removePin('church');
    assert.equal(createSessionLockStore(file).isLocked('church'), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
