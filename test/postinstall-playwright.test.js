'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { chromium } = require('playwright');

test('npm install puts Chromium where the server looks for it', () => {
  const script = path.join(__dirname, '..', 'scripts', 'postinstall-playwright.js');
  const env = { ...process.env, SKIP_PLAYWRIGHT_INSTALL: '' };
  const { stdout, stderr } = spawnSync(process.execPath, [script, '--dry-run'], { encoding: 'utf8', env });
  const folder = chromium.executablePath().match(/^.*[\\/]chromium-\d+/)[0];
  assert.ok(stdout.includes(folder), `${folder} is not in:\n${stdout}${stderr}`);
});
