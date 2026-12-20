'use strict';

// Session PINs keep other people's control pages out of a session (outputs need no PIN).
// Only a salted scrypt hash of each PIN is stored, in one JSON file:
//   { "<session id>": { "salt": hex, "hash": hex, "secret": hex } }
// A control page that unlocks gets a device token, HMAC(secret, session id), to skip the PIN next
// time. Setting a new PIN replaces the secret, which signs every device out.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const PIN_PATTERN = /^\d{4,8}$/;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
const HEX = /^[a-f0-9]+$/;

function hashPin(pin, salt) {
  return crypto.scryptSync(String(pin), Buffer.from(salt, 'hex'), 32).toString('hex');
}

function sameHex(a, b) {
  const x = Buffer.from(String(a), 'hex');
  const y = Buffer.from(String(b), 'hex');
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
}

function createSessionLockStore(filePath) {
  let locks = new Map();
  try {
    const stored = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      locks = new Map(Object.entries(stored).filter(([, v]) => v && [v.salt, v.hash, v.secret].every((h) => typeof h === 'string' && HEX.test(h))));
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') console.warn(`  ⚠  Could not load session PINs: ${err.message}`);
  }

  function save() {
    const temporary = `${filePath}.${process.pid}.tmp`;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(temporary, JSON.stringify(Object.fromEntries(locks), null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temporary, filePath);
  }

  const tokenFor = (sessionId, lock) => crypto.createHmac('sha256', Buffer.from(lock.secret, 'hex')).update(`overlay-session:${sessionId}`).digest('base64url');

  return {
    isLocked: (sessionId) => locks.has(sessionId),
    ids: () => [...locks.keys()],
    // Sets or replaces the PIN and returns the new device token. Throws on an invalid PIN.
    setPin(sessionId, pin) {
      if (!PIN_PATTERN.test(String(pin))) throw new Error('The PIN must be 4 to 8 digits.');
      const salt = crypto.randomBytes(16).toString('hex');
      const lock = { salt, hash: hashPin(pin, salt), secret: crypto.randomBytes(32).toString('hex') };
      locks.set(sessionId, lock);
      save();
      return tokenFor(sessionId, lock);
    },
    removePin(sessionId) {
      if (locks.delete(sessionId)) save();
    },
    // The device token for a correct PIN, or null.
    checkPin(sessionId, pin) {
      const lock = locks.get(sessionId);
      if (!lock || !PIN_PATTERN.test(String(pin))) return null;
      return sameHex(hashPin(pin, lock.salt), lock.hash) ? tokenFor(sessionId, lock) : null;
    },
    checkToken(sessionId, token) {
      const lock = locks.get(sessionId);
      if (!lock || typeof token !== 'string' || !TOKEN_PATTERN.test(token)) return false;
      const expected = Buffer.from(tokenFor(sessionId, lock));
      const given = Buffer.from(token);
      return expected.length === given.length && crypto.timingSafeEqual(expected, given);
    },
  };
}

module.exports = { createSessionLockStore, PIN_PATTERN };
