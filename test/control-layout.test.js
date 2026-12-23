'use strict';

// How the control page looks: monitors that match the output, room for everything, readable colours.
const assert = require('node:assert/strict');
const { describePages, pageTest, settle, svg } = require('./helpers/control-page');

const TABS = ['bible', 'speaker', 'custom', 'ticker', 'media', 'lyrics'];

// ── Runs in the page ──────────────────────────────────────

// Position, size and look of every part of the graphics, in output pixels.
function measureGraphics(where) {
  const root = where === 'output' ? document.getElementById('stage') : programStage.root;
  const origin = root.getBoundingClientRect();
  const scale = where === 'output' ? Math.max(1, innerWidth / 1920) : origin.width / programStage.width;
  const text = ['fontSize', 'fontFamily', 'fontWeight', 'fontStyle', 'color', 'textShadow', 'webkitTextStrokeWidth', 'textAlign', 'whiteSpace', 'textTransform', 'letterSpacing', 'lineHeight', 'display', 'opacity'];
  const box = ['backgroundColor', 'backgroundImage', 'borderTopWidth', 'borderLeftWidth', 'borderBottomWidth', 'borderRadius', 'boxShadow', 'padding', 'opacity'];
  const parts = {
    '.lower-third': box, '.lt-accent': box, '.lt-text': box, '.lt-logo': [], '.lt-line1': text, '.lt-line2': text, '.output-logo': ['opacity'],
    '.ticker-bar': box, '.ticker-badge': [...text, ...box], '.media-layer': ['clipPath', 'backgroundColor'], '.media-layer img': ['objectFit', 'objectPosition'],
  };
  const result = {};
  for (const [selector, properties] of Object.entries(parts)) {
    const el = root.querySelector(selector);
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const isShown = el.getClientRects().length && style.visibility !== 'hidden' && !(/ticker|media/.test(selector) && !el.closest('.visible'));
    result[selector] = isShown && {
      rect: [rect.left - origin.left, rect.top - origin.top, rect.width, rect.height].map((n) => n / scale),
      look: Object.fromEntries(properties.map((name) => [name, style[name]])),
    };
  }
  return result;
}

function layoutProblems(touch) {
  const problems = [];
  const isShown = (el) => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && !el.closest('.visually-hidden, .monitor-stage, .icon-sprite');
  const name = (el) => `${el.tagName.toLowerCase()}#${el.id}.${el.classList[0]} "${(el.innerText || el.getAttribute('aria-label') || '').trim().slice(0, 24)}"`;
  if (document.documentElement.scrollWidth > innerWidth) problems.push(`the page is ${document.documentElement.scrollWidth}px wide`);
  for (const el of document.querySelectorAll('.topbar *, .deck *, .bench *, .settings *, .credit *')) {
    if (!isShown(el)) continue;
    const { left, right, width, height } = el.getBoundingClientRect();
    if (right > innerWidth + 1 || left < -1) problems.push(`${name(el)} leaves the window`);
    if (!el.matches('button, .btn, .choice, summary')) continue;
    if (touch && !el.matches('.link-btn, .overlay-style-card') && (height < 43.5 || width < 40)) problems.push(`${name(el)} is ${Math.round(width)}x${Math.round(height)}: too small for a finger`);
    if (el.matches('.btn') && height > 50) problems.push(`${name(el)} takes two lines`);
    if (el.matches('.btn') && el.scrollWidth > el.clientWidth + 1) problems.push(`${name(el)} is cut off`);
  }
  for (const monitor of document.querySelectorAll('.monitor-viewport')) {
    const { width, height } = monitor.getBoundingClientRect();
    if (Math.abs(width / height - 16 / 9) > 0.02) problems.push(`a monitor is ${width}x${height}`);
  }
  const take = $('btn-show').getBoundingClientRect();
  if (take.top < 0 || take.bottom > innerHeight) problems.push('the Take button is not in view');
  return problems;
}

// Is the control that has the focus hidden behind a bar or the monitors? Null at the end of the page.
function hiddenFocus() {
  const el = document.activeElement;
  if (el === document.body) return null;
  const { left, top, width, height } = (el.type === 'file' ? el.closest('label') : el).getBoundingClientRect();
  const hit = document.elementFromPoint(left + width / 2, top + height / 2);
  const isSeen = hit && (el.contains(hit) || (el.closest('label') || el).contains(hit) || !!hit.closest('label')?.contains(el));
  return isSeen ? '' : `${el.id || el.className || el.tagName} is behind ${hit ? hit.id || hit.className || hit.tagName : 'the edge of the window'}`;
}

// Text needs 4.5:1, borders of fields and icons 3:1 (WCAG 2.2 AA). Disabled controls are exempt.
function contrastProblems() {
  const parse = (color) => {
    const [r, g, b, a = 1] = (color.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number);
    return { r, g, b, a };
  };
  const over = (top, under) => Object.fromEntries([...'rgb'].map((c) => [c, top[c] * top.a + under[c] * (1 - top.a)]).concat([['a', 1]]));
  const luminance = ({ r, g, b }) => {
    const [x, y, z] = [r, g, b].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  };
  const background = (el) => {
    const layers = [];
    for (let node = el; node; node = node.parentElement) {
      layers.unshift(parse(getComputedStyle(node).backgroundColor));
      if (layers[0].a === 1) break;
    }
    return layers.reduce((under, top) => over(top, under), { r: 255, g: 255, b: 255, a: 1 });
  };
  const ratio = (color, behind) => {
    const [light, dark] = [luminance(over(parse(color), behind)), luminance(behind)].sort((a, b) => b - a);
    return (light + 0.05) / (dark + 0.05);
  };
  const problems = [];
  for (const el of (document.querySelector('dialog[open]') || document.body).querySelectorAll('*')) {
    if (!el.getClientRects().length || el.closest('.monitor-stage, .visually-hidden, .icon-sprite, :disabled, [aria-disabled="true"], .check:has(:disabled)')) continue;
    const style = getComputedStyle(el);
    const isField = el.matches('select, textarea, input:is([type="text"], [type="number"], [type="password"])');
    const hasText = isField || [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.data.trim());
    const checks = [];
    if (hasText && style.fontSize !== '0px') checks.push(['text', style.color, background(el), 4.5]);
    if (isField) checks.push(['border', style.borderTopColor, background(el.parentElement), 3]);
    if (el.matches('svg.icon')) checks.push(['icon', style.stroke, background(el), 3]);
    for (const [what, color, behind, needed] of checks) {
      const value = ratio(color, behind);
      if (value < needed) problems.push(`${what} ${value.toFixed(2)}:1 in ${el.tagName.toLowerCase()}#${el.id}.${el.getAttribute('class')} "${(el.textContent || '').trim().slice(0, 24)}"`);
    }
  }
  return [...new Set(problems)];
}

// ── Tests ─────────────────────────────────────────────────

describePages('control page layout', () => {
  pageTest('Preview and Program draw what the output draws', async ({ openControl, openOutput }) => {
    const [control, output] = await Promise.all([openControl(), openOutput()]);
    const still = { content: '*, *::before, *::after { transition: none !important; animation: none !important; }' };
    await Promise.all([control.addStyleTag(still), output.addStyleTag(still)]);
    const styles = await control.evaluate(() => OVERLAY_STYLE_OPTIONS.map(([style]) => style));
    const defaults = await control.evaluate(() => getSettings());
    const passage = 'For God so loved the world, that he gave his only begotten Son, that whosoever believeth in him should not perish, but have everlasting life. ';
    const contents = [
      { type: 'bible', line1: 'John 3:16–18 (KJV)', line2: passage.repeat(3) },
      { type: 'bible', line1: 'Psalms 23:1', line2: '' },
      { type: 'speaker', line1: 'Suresh Abraham', line2: 'Senior Pastor' },
      { type: 'custom', line1: 'Youth camp registration\ncloses this Sunday', line2: '', customLines: 3, customInputLineCount: 2 },
      { type: 'custom', source: 'openlp', line1: 'Amazing grace, how sweet the sound that saved a wretch like me\nI once was lost but now am found', line2: '', customLines: 2, customInputLineCount: 2 },
    ];
    const cases = styles.flatMap((style) => contents.map((overlay) => ({ style, overlay }))).map(({ style, overlay }, i) => {
      const effects = (line, own) => ({ ...defaults.textEffects[line], ...own });
      return {
        overlay,
        settings: {
          ...defaults, style, outputRes: ['1920x1080', '3840x2160', '1280x720'][i % 3],
          position: ['lower', 'upper', 'center'][i % 4] || 'lower', textAlign: ['left', 'center', 'right'][i % 5] || 'left', lowerThirdDirection: i % 4 === 1 ? 'rtl' : 'ltr',
          ltWidth: i % 7 ? 100 : 70, ltOffsetX: i % 6 ? 0 : 6, ltOffsetY: i % 8 ? 0 : -5, ltMinHeight: i % 5 === 1 ? 160 : 0, ltTextLeftPadding: i % 9 ? 28 : 120,
          line2AutoLines: overlay.type === 'bible' && i % 4 !== 0, line2Multiline: i % 2 === 0, line2MaxLines: 3,
          logoDataUrl: i % 3 ? `data:image/svg+xml,${encodeURIComponent(svg(300, 100, '#0af'))}` : null, logoPosition: i % 2 ? 'left' : 'right', logoSize: i % 5 ? 110 : 170,
          outputLogoEnabled: i % 4 === 2, outputLogoPosition: ['top-left', 'bottom-right', 'center'][i % 3],
          textEffects: {
            line1: effects('line1', { shadowEnabled: i % 2 === 0, fontScale: i % 4 ? 1 : 1.35, italic: i % 9 === 0 }),
            line2: effects('line2', { strokeEnabled: i % 3 === 0, strokeWidth: 1.5, fontScale: i % 5 ? 1 : 0.8, useCustomColor: i % 7 === 0, fontColor: '#ffcc00' }),
          },
        },
        media: i % 4 ? null : {
          src: `data:image/svg+xml,${encodeURIComponent(svg(1600, 900, '#fa0'))}`,
          window: { enabled: true, ...[{ x: 0, y: 0, w: 50, h: 100 }, { x: 0, y: 0, w: 100, h: 50 }, { x: 66, y: 5, w: 30, h: 30 }][i % 3], fit: ['frame', 'fit', 'fill'][(i / 4) % 3], crop: 'left', zoom: i % 8 ? 100 : 130, panX: 0, panY: i % 8 ? 0 : 4 },
        },
        ticker: i % 6 ? null : { message: 'Hello from the ticker', label: 'INFO', speed: 140, position: i % 12 ? 'bottom' : 'top', bgColor: '#111111', textColor: '#eeeeee', barHeight: 68, textSize: 28, badgeSize: 22 },
      };
    }).sort((a, b) => a.settings.outputRes.localeCompare(b.settings.outputRes));

    for (const view of cases) {
      const [width, height] = view.settings.outputRes.split('x').map(Number);
      if (output.viewportSize().width !== width) await output.setViewportSize({ width, height });
      const [drawn, expected] = await Promise.all([
        control.evaluate((v) => renderStage(programStage, v), view).then(() => control.evaluate(settle)).then(() => control.evaluate(measureGraphics, 'control')),
        output.evaluate(({ settings, overlay, media, ticker }) => {
          handleMessage({ action: 'settings', settings });
          handleMessage({ action: 'show', data: overlay });
          handleMessage(media ? { action: 'show-media', data: media } : { action: 'clear-media' });
          handleMessage(ticker ? { action: 'show-ticker', data: ticker } : { action: 'clear-ticker' });
        }, view).then(() => output.evaluate(settle)).then(() => output.evaluate(measureGraphics, 'output')),
      ]);
      const where = `${view.settings.style}, ${view.overlay.type} "${view.overlay.line1.slice(0, 20)}", ${width}x${height}`;
      for (const part of Object.keys(expected)) {
        assert.equal(!!drawn[part], !!expected[part], `${part} is shown in one of the two: ${where}`);
        if (!expected[part]) continue;
        assert.deepEqual(drawn[part].look, expected[part].look, `${part}: ${where}`);
        const isClose = drawn[part].rect.every((n, i) => Math.abs(n - expected[part].rect[i]) <= 0.7);
        assert.ok(isClose, `${part} is at ${drawn[part].rect} in the monitor and at ${expected[part].rect} in the output: ${where}`);
      }
    }
  });

  for (const [width, height, touch] of [[320, 568, true], [390, 844, true], [844, 390, true], [768, 1024, true], [1024, 768, false], [1280, 720, false], [1920, 1080, false]]) {
    pageTest(`everything fits a window of ${width}x${height}`, async ({ openControl }) => {
      const page = await openControl({ width, height, touch, theme: width % 3 ? 'dark' : 'light' });
      await page.evaluate(() => {
        setPresets({ overlay: [{ label: 'A very long preset name that does not fit in the room it has', mode: 'speaker', data: { name: 'x' } }] });
        document.querySelectorAll('.bench details').forEach((el) => { el.open = true; });
      });
      for (const tab of TABS) {
        await page.evaluate((mode) => setMode(mode), tab);
        assert.deepEqual(await page.evaluate(layoutProblems, touch), [], tab);
        await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        assert.deepEqual(await page.evaluate(layoutProblems, touch), [], `${tab}, scrolled down`);
      }
      await page.evaluate(() => setMode('bible'));
      for (const key of ['Tab', 'Shift+Tab']) {
        let hidden;
        do {
          await page.keyboard.press(key);
          hidden = await page.evaluate(hiddenFocus);
          assert.ok(!hidden, hidden);
        } while (hidden !== null);
      }
      await page.evaluate(() => {
        toggleSettingsPanel(true);
        document.querySelectorAll('.settings details').forEach((el) => { el.open = true; });
      });
      assert.deepEqual(await page.evaluate(layoutProblems, touch), [], 'Settings');
    });
  }

  for (const theme of ['dark', 'light']) {
    pageTest(`text and controls stand out in the ${theme} theme`, async ({ openControl }) => {
      const page = await openControl({ theme });
      assert.equal(await page.evaluate(() => document.documentElement.dataset.controlTheme), theme);
      await page.addStyleTag({ content: '* { transition: none !important; }' });
      await page.evaluate(() => {
        toggleSettingsPanel(true);
        document.querySelectorAll('details').forEach((el) => { el.open = true; });
        setPresets({ overlay: [{ label: 'Pastor', mode: 'speaker', data: { name: 'x' } }] });
      });
      for (const tab of TABS) {
        await page.evaluate((mode) => setMode(mode), tab);
        assert.deepEqual(await page.evaluate(contrastProblems), [], tab);
      }
      await page.evaluate(() => { // on air, then with every message that reports a problem
        setMode('bible');
        sendShow();
        $('verse-ref').value = '99';
        onBibleChange();
        setPresetSaveStatus('Saved in this browser only.', 'error');
        setLookupStatus('Fix the verse reference first.', true);
        setConnectionState('offline');
      });
      assert.deepEqual(await page.evaluate(contrastProblems), [], 'problems');
      for (const dialog of ['session-modal', 'pin-modal', 'preset-modal', 'user-guide-modal', 'whats-new-modal']) {
        await page.evaluate((id) => (id === 'whats-new-modal' ? openWhatsNew() : openDialog($(id))), dialog);
        assert.deepEqual(await page.evaluate(contrastProblems), [], dialog);
        await page.evaluate((id) => closeDialog($(id)), dialog);
      }
    });
  }
});
