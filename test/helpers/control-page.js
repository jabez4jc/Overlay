'use strict';

// For the tests that open the real control page and output page: a server, Chromium and pages.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { after, before, describe, it } = require('node:test');
const { chromium } = require('playwright');
const { WHATS_NEW, whatsNewId } = require('../../js/whats-new');

let server;
let base;
let browser;
let sessionDataDir;
let sessions = 0;

const svg = (width, height, color) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="${color}"/></svg>`;

function reservePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

// The tests that `define` adds share one server and one browser.
function describePages(name, define) {
  describe(name, { concurrency: 3 }, () => {
    before(async () => {
      sessionDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'overlay-control-page-'));
      const port = await reservePort();
      base = `http://127.0.0.1:${port}`;
      server = spawn(process.execPath, ['server.js'], {
        cwd: path.resolve(__dirname, '..', '..'),
        env: { ...process.env, PORT: String(port), ATEM_PNG_EXPORT: '0', SESSION_DATA_DIR: sessionDataDir },
        stdio: ['ignore', 'pipe', 'inherit'],
      });
      await new Promise((resolve, reject) => {
        server.stdout.on('data', (chunk) => { if (String(chunk).includes('Server Mode')) resolve(); });
        server.once('exit', () => reject(new Error('The server did not start')));
      });
      browser = await chromium.launch();
    });

    after(async () => {
      await browser?.close();
      if (server?.exitCode === null) {
        server.kill('SIGINT');
        await new Promise((resolve) => server.once('exit', resolve));
      }
      fs.rmSync(sessionDataDir, { recursive: true, force: true });
    });

    define();
  });
}

// A test that gets pages of its own, and fails when a script on one of them throws.
function pageTest(name, run) {
  it(name, async () => {
    const contexts = [];
    const errors = [];
    const session = `page-test-${++sessions}`;
    const newPage = async ({ theme = 'dark', ...options }) => {
      const context = await browser.newContext(options);
      contexts.push(context);
      context.setDefaultTimeout(10000);
      await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort()); // same fonts everywhere
      await context.addInitScript(([seen, id, controlTheme]) => {
        if (location.protocol !== 'http:') return; // the blank page that a new tab starts with
        localStorage.setItem('overlayControlTheme', controlTheme);
        localStorage.setItem('overlayWhatsNewSeen', seen);
        localStorage.setItem(`overlayPinOffered-${id}`, '1');
      }, [whatsNewId(WHATS_NEW[0]), session, theme]);
      context.on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
      return context.newPage();
    };
    const openControl = async ({ width = 1440, height = 900, touch = false, theme = 'dark' } = {}) => {
      const page = await newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch, theme });
      await page.goto(`${base}/?session=${session}`);
      await page.waitForFunction(() => $('ws-indicator').dataset.state === 'online' && !!outputSettings);
      return page;
    };
    const openOutput = async () => {
      const page = await newPage({ viewport: { width: 1920, height: 1080 } });
      await page.goto(`${base}/output.html?session=${session}`);
      await page.waitForFunction(() => ws?.readyState === WebSocket.OPEN);
      return page;
    };
    try {
      await run({ openControl, openOutput, session });
      assert.deepEqual(errors, []);
    } finally {
      await Promise.all(contexts.map((context) => context.close()));
    }
  });
}

// Runs in the page: resolves when pictures are loaded and everything is drawn.
async function settle() {
  await Promise.all([...document.images].filter((img) => img.getAttribute('src')).map((img) => img.decode().catch(() => {})));
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

module.exports = { describePages, pageTest, settle, svg };
