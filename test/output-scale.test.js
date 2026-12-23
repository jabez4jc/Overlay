'use strict';
// 4K and 8K outputs lay graphics out at 1920 wide and scale them up (fitStage in js/output.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('output.css sizes graphics from the scaled stage, not the window', () => {
  const css = read('css/output.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const windowUnits = css.match(/^.*[1-9.]\d*v[wh]\b.*$/gm) || [];
  assert.deepEqual(windowUnits.map((line) => line.trim().replace(/\s+/g, ' ')), ['--vw: 1vw;', '--vh: 1vh;']);
});

test('custom template vw and vh follow the stage; class names and text stay as they are', () => {
  const source = read('js/output.js').match(/function stageUnits[\s\S]*?\n}/)[0];
  const stageUnits = new Function(`${source}; return stageUnits;`)();
  assert.equal(stageUnits('font-size:3vw;top:-2.5vh'), 'font-size:calc(3 * var(--vw));top:calc(-2.5 * var(--vh))');
  assert.equal(stageUnits('.w-50vw{width:10px}'), '.w-50vw{width:10px}');
});

test('the resolution menu goes up to 8K', () => {
  assert.match(read('index.html'), /<option value="7680x4320">/);
});
