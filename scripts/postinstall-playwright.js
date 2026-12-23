#!/usr/bin/env node
'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

const skip = String(process.env.SKIP_PLAYWRIGHT_INSTALL || '').trim() === '1';
if (skip) {
  console.log('[postinstall] SKIP_PLAYWRIGHT_INSTALL=1 -> skipping Playwright browser install.');
  process.exit(0);
}

let cliPath;
try {
  // Not require.resolve('playwright/cli'): the package doesn't export it.
  cliPath = path.join(path.dirname(require.resolve('playwright/package.json')), 'cli.js');
} catch (_) {
  console.warn('[postinstall] Playwright package not found; skipping Chromium browser install.');
  process.exit(0);
}

console.log('[postinstall] Installing Playwright Chromium browser for ATEM PNG export...');
const result = spawnSync(process.execPath, [cliPath, 'install', 'chromium', ...process.argv.slice(2)], {
  // No PLAYWRIGHT_BROWSERS_PATH override here: server.js would look for Chromium somewhere else.
  stdio: 'inherit',
});

if (result.status !== 0) {
  console.warn('\n[postinstall] Chromium install failed.');
  console.warn('[postinstall] ATEM PNG export will stay in placeholder mode until Chromium is available.');
  console.warn('[postinstall] You can retry, as the user that runs Overlay, with: npx playwright install chromium\n');
  process.exit(0);
}

console.log('[postinstall] Playwright Chromium installed successfully.');
