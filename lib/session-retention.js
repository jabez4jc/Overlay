'use strict';

// Deletes what the server keeps for sessions nobody has used: 14 days for an unlocked session,
// 60 days for a PIN-locked one. Last-use times are kept in one JSON file: { "<session id>": ms }.
// A session seen for the first time starts its clock then, so nothing that existed before this
// feature (or whose times were lost) is deleted straight away.

const fs = require('fs');
const path = require('path');

const DAY_MS = 24 * 60 * 60 * 1000;
const UNLOCKED_TTL_MS = 14 * DAY_MS;
const LOCKED_TTL_MS = 60 * DAY_MS;
const SAVE_EVERY_MS = 60 * 60 * 1000; // an hour's error is nothing against 14 days

function createSessionRetention(filePath, { listIds, isLocked, isInUse, remove, now = Date.now }) {
  let seen = new Map();
  try {
    const stored = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
      seen = new Map(Object.entries(stored).filter(([, t]) => Number.isFinite(t)));
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') console.warn(`  ⚠  Could not load session activity: ${err.message}`);
  }
  const savedAt = new Map(seen);

  function save() {
    try {
      const temporary = `${filePath}.${process.pid}.tmp`;
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(temporary, JSON.stringify(Object.fromEntries(seen), null, 2), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(temporary, filePath);
      for (const [id, t] of seen) savedAt.set(id, t);
    } catch (err) {
      console.warn(`  ⚠  Could not save session activity: ${err.message}`);
    }
  }

  return {
    touch(sessionId) {
      const t = now();
      seen.set(sessionId, t);
      if (!savedAt.has(sessionId) || t - savedAt.get(sessionId) >= SAVE_EVERY_MS) save();
    },
    // Removes expired sessions and returns their IDs.
    sweep() {
      const t = now();
      const expired = [];
      const stored = new Set(listIds());
      for (const id of stored) {
        if (isInUse(id) || !seen.has(id)) seen.set(id, t);
        else if (t - seen.get(id) > (isLocked(id) ? LOCKED_TTL_MS : UNLOCKED_TTL_MS)) {
          try {
            remove(id);
            seen.delete(id);
            expired.push(id);
          } catch (err) {
            console.warn(`  ⚠  Could not delete expired session "${id}": ${err.message}`);
          }
        }
      }
      for (const id of seen.keys()) if (!stored.has(id) && !isInUse(id)) seen.delete(id);
      save();
      return expired;
    },
  };
}

module.exports = { createSessionRetention, UNLOCKED_TTL_MS, LOCKED_TTL_MS };
