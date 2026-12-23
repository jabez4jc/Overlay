'use strict';

// The control page's files: what they must contain and what must stay out of them.
// How the page looks and behaves is tested in a browser, in control-layout.test.js and control-page.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('index.html');
const scripts = [...html.matchAll(/<script src="([^"?]+)\?v=__CONTROL_ASSET_VERSION__"/g)].map(([, src]) => src);
const js = scripts.map(read).join('\n');
const sheets = [...html.matchAll(/href="(css\/[^"?]+)\?v=__CONTROL_ASSET_VERSION__"/g)].map(([, href]) => href);
const css = sheets.filter((file) => file !== 'css/output.css').map(read).join('\n');

test('every file of the control page renews the asset version, and scripts are syntax-checked', () => {
  assert.equal(scripts.length, html.match(/<script src=/g).length, 'every script has a version');
  assert.equal(sheets.length, html.match(/href="css\//g).length, 'every stylesheet has a version');
  const { check } = JSON.parse(read('package.json')).scripts;
  const versioned = read('server.js').match(/CONTROL_ASSET_VERSION = createAssetVersion\(\[([^\]]+)\]/)[1];
  for (const file of [...scripts, ...sheets]) {
    assert.ok(versioned.includes(`'${file}'`), `server.js: CONTROL_ASSET_VERSION leaves out ${file}`);
    assert.ok(file.endsWith('.css') || check.includes(`node --check ${file} `), `package.json: "check" leaves out ${file}`);
  }
});

test('ships a persistent, accessible control theme switch', () => {
  assert.match(html, /id="btn-theme-toggle"/);
  assert.match(html, /aria-label="Switch to the Light Theme"/);
  assert.ok(
    html.indexOf("localStorage.getItem('overlayControlTheme')") < html.indexOf('css/control-theme.css'),
    'theme bootstrap should run before the control stylesheets load'
  );
  assert.match(js, /function toggleControlTheme\(\)/);
  assert.match(js, /addEventListener\('storage'/);
});

test('the dark and the light theme define the same colours', () => {
  const names = (theme) => css.match(new RegExp(`:root\\[data-control-theme="${theme}"\\] \\{([\\s\\S]*?)\\n\\}`))[1].match(/--[\w-]+(?=:)/g).sort();
  const base = css.match(/:root \{([\s\S]*?)\n\}/)[1];
  const themeOnly = (theme) => names(theme).filter((name) => !base.includes(`${name}:`));
  assert.ok(names('dark').length > 15);
  assert.deepEqual(themeOnly('light'), themeOnly('dark'));
  const used = new Set(css.match(/var\(--[\w-]+/g).map((use) => use.slice(4)));
  const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(([, name]) => name));
  const setByScript = new Set([...js.matchAll(/setProperty\('(--[\w-]+)'/g)].map(([, name]) => name));
  assert.deepEqual([...used].filter((name) => !defined.has(name) && !setByScript.has(name)), [], 'colours without a value');
});

test('keeps the control theme out of broadcast output assets', () => {
  for (const file of ['output.html', 'js/output.js', 'css/output.css']) {
    assert.doesNotMatch(read(file), /overlayControlTheme|data-control-theme|controlTheme/, file);
  }
});

test('the style gallery offers exactly the output styles', () => {
  assert.match(html, /id="overlay-style-picker" role="radiogroup"/);
  const [, options] = html.match(/id="style-select" hidden aria-hidden="true"[^>]*>([\s\S]*?)<\/select>/);
  const [, gallery] = js.match(/const OVERLAY_STYLE_OPTIONS = \[([\s\S]*?)\n\];/);
  const values = [...options.matchAll(/value="([^"]+)"/g)].map(([, value]) => value);
  assert.ok(values.length > 5);
  assert.deepEqual([...gallery.matchAll(/^\s*\['([^']+)'/gm)].map(([, value]) => value), values);
  assert.match(js, /function selectOverlayStyle\(style/);
  assert.match(js, /button\.setAttribute\('role', 'radio'\)/);
  for (const sheet of [css, read('css/output.css')]) {
    assert.doesNotMatch(sheet, /\.style-(?:minimal|outline|gradient|scripture|scripture-panel|split|inline-duo|inline-chip|inline-glass) \.lower-third/);
  }
});

test('does not expose the retired custom HTML editor', () => {
  assert.doesNotMatch(html, /id="(?:use-custom-template|template-html|template-css)"|>\s*Custom HTML Template\s*</);
});

test('synchronizes complete session settings through the server protocol', () => {
  assert.match(js, /action: 'session-settings-save'/);
  assert.match(js, /function buildSessionSettingsSnapshot\(/);
  assert.match(js, /case 'settings-required'/);
  assert.match(js, /case 'session-settings'/);
  assert.match(js, /presets: \{\s*overlay: cloneJson\(overlayPresets\)/);
  assert.match(js, /function sendAcknowledgedSessionSave\(/);
  assert.match(js, /verifyPresetsOnServer\(/);
});

test('uses session IDs as profiles and only offers cross-session transfer', () => {
  assert.match(html, />Session &amp; Sync</);
  assert.match(html, /You do not need to click Save/);
  assert.match(html, /Download Session Setup/);
  assert.match(html, /Import Setup Here/);
  assert.match(html, /Save Preset/);
  assert.match(html, /Export Presets/);
  assert.match(html, /Presets are saved on the server with this session/);
  assert.match(html, /id="preset-save-status" role="status" aria-live="polite"/);
  assert.doesNotMatch(html, /Save as Profile|Apply Selected|Reusable Profiles/);
  assert.match(js, /profile\.sourceSessionId === SESSION_ID/);
});

test('the operator guide covers every topic', () => {
  assert.match(html, /class="guide-nav" aria-label="User guide topics"/);
  const topics = [...html.matchAll(/navigateUserGuide\('([^']+)'/g)].map(([, id]) => id);
  assert.deepEqual(topics, ['guide-start', 'guide-content', 'guide-lyrics', 'guide-air', 'guide-style', 'guide-sync', 'guide-output', 'guide-help']);
  for (const id of topics) assert.match(html, new RegExp(`<section[^>]* id="${id}"`));
  assert.match(html, /saved automatically on the server and synchronized across controls/);
  assert.match(html, /Ticker and media are not sent to the ATEM/);
  assert.match(html, /<kbd>,<\/kbd> Settings/);
  assert.doesNotMatch(html, /<h3>\d+\./);
  assert.match(js, /prefers-reduced-motion: reduce/);
});
