'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { createSessionRetention } = require('../lib/session-retention');

const DAY = 24 * 60 * 60 * 1000;

test('unused sessions are deleted after 14 days, PIN-locked ones after 60', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-retention-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'session-activity.store');
  const data = new Set(['unlocked1', 'locked01', 'inuse001']);
  let clock = 1000 * DAY;
  const options = {
    listIds: () => data,
    isLocked: (id) => id === 'locked01',
    isInUse: (id) => id === 'inuse001',
    remove: (id) => data.delete(id),
    now: () => clock,
  };
  const retention = createSessionRetention(file, options);

  // Sessions from before this feature start their clock at the first sweep.
  assert.deepEqual(retention.sweep(), []);
  clock += 13 * DAY;
  assert.deepEqual(retention.sweep(), []);
  clock += 2 * DAY;
  assert.deepEqual(retention.sweep(), ['unlocked1']);

  // Last-use times survive a restart.
  const restarted = createSessionRetention(file, options);
  clock += 44 * DAY;
  assert.deepEqual(restarted.sweep(), []);
  restarted.touch('locked01');
  clock += 59 * DAY;
  assert.deepEqual(restarted.sweep(), []);
  clock += 2 * DAY;
  assert.deepEqual(restarted.sweep(), ['locked01']);
  assert.deepEqual([...data], ['inuse001']);
});
