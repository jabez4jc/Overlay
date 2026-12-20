'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { WHATS_NEW, WHATS_NEW_KINDS, whatsNewToShow, whatsNewId } = require('../js/whats-new');

test('What\'s New entries are dated, newest first, and use known kinds', () => {
  assert.ok(WHATS_NEW.length > 0);
  let previous = Infinity;
  for (const entry of WHATS_NEW) {
    assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
    const time = new Date(`${entry.date}T00:00:00`).getTime();
    assert.ok(Number.isFinite(time), entry.date);
    assert.ok(time <= previous, `${entry.date} is out of order`);
    previous = time;
    assert.ok(entry.title && entry.items.length, entry.date);
    for (const [kind, text] of entry.items) {
      assert.ok(kind in WHATS_NEW_KINDS, kind);
      assert.ok(typeof text === 'string' && text.trim() && !/[<>]/.test(text), text);
    }
  }
  assert.equal(new Set(WHATS_NEW.map(whatsNewId)).size, WHATS_NEW.length);
});

test('What\'s New opens for 14 days after an update, until this browser has seen it', () => {
  const entries = [
    { date: '2026-12-20', title: 'C', items: [] },
    { date: '2026-12-10', title: 'B', items: [] },
    { date: '2026-11-01', title: 'A', items: [] },
  ];
  const at = (date, hour = 9) => new Date(`${date}T${String(hour).padStart(2, '0')}:00:00`).getTime();
  const titles = (list) => list.map((e) => e.title).join('');

  assert.equal(titles(whatsNewToShow(entries, at('2026-12-20'), '')), 'CB'); // A is older than 14 days
  assert.equal(titles(whatsNewToShow(entries, at('2026-12-20'), whatsNewId(entries[1]))), 'C'); // seen B
  assert.equal(titles(whatsNewToShow(entries, at('2026-12-20'), whatsNewId(entries[0]))), ''); // seen all
  assert.equal(titles(whatsNewToShow(entries, at('2027-01-02'), '')), 'C'); // day 13 of C, B expired
  assert.equal(titles(whatsNewToShow(entries, at('2027-01-03', 0), '')), ''); // 14 days on: nothing
});
