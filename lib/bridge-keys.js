'use strict';

// Bridge keys let the Overlay Lyrics Bridge app push lyrics into one session without knowing
// its Session ID. Only a SHA-256 hash of each key is stored, in one JSON file:
//   { "<sha256 hex>": "<session id>" }   (one key per session)

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const KEY_PATTERN = /^obk_[A-Za-z0-9_-]{32}$/;

function hashKey(key) {
  return crypto.createHash('sha256').update(String(key)).digest('hex');
}

function createBridgeKeyStore(filePath) {
  let byHash = new Map();
  try {
    const stored = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      byHash = new Map(Object.entries(stored).filter(([h, s]) => /^[a-f0-9]{64}$/.test(h) && typeof s === 'string'));
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') console.warn(`  ⚠  Could not load bridge keys: ${err.message}`);
  }

  function save() {
    const temporary = `${filePath}.${process.pid}.tmp`;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(temporary, JSON.stringify(Object.fromEntries(byHash), null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temporary, filePath);
  }

  function revoke(sessionId) {
    let changed = false;
    for (const [h, s] of byHash) {
      if (s === sessionId) { byHash.delete(h); changed = true; }
    }
    if (changed) save();
    return changed;
  }

  return {
    // Replaces the session's key; the new key is returned once and never stored in plain text.
    generate(sessionId) {
      for (const [h, s] of byHash) if (s === sessionId) byHash.delete(h);
      const key = `obk_${crypto.randomBytes(24).toString('base64url')}`;
      byHash.set(hashKey(key), sessionId);
      save();
      return key;
    },
    revoke,
    ids: () => [...byHash.values()],
    hasKey(sessionId) {
      for (const s of byHash.values()) if (s === sessionId) return true;
      return false;
    },
    // Returns the session the key belongs to, or null.
    lookup(key) {
      if (typeof key !== 'string' || !KEY_PATTERN.test(key)) return null;
      return byHash.get(hashKey(key)) || null;
    },
  };
}

module.exports = { createBridgeKeyStore, KEY_PATTERN };
