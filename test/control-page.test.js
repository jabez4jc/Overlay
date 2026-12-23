'use strict';

// What operators do on the control page while they are on air, with a real output page.
const assert = require('node:assert/strict');
const { describePages, pageTest, settle, svg } = require('./helpers/control-page');

const slide = (n) => ({ name: `slide${n}.svg`, mimeType: 'image/svg+xml', buffer: Buffer.from(svg(1600, 900, `hsl(${n * 90} 60% 40%)`)) });

const isOnAir = (output) => output.waitForFunction(() => document.getElementById('lt-root').classList.contains('visible'));
const isOffAir = (output) => output.waitForFunction(() => !document.getElementById('lt-root').classList.contains('visible'));
const outputStyle = (output) => output.evaluate(() => document.getElementById('lt-root').className.match(/style-\S+/)[0]);

describePages('control page', () => {
  pageTest('shortcuts are shown on their buttons and work', async ({ openControl }) => {
    const page = await openControl();
    const keys = { Escape: 'Esc', PageUp: 'PgUp', PageDown: 'PgDn' };
    const shown = await page.evaluate(() => {
      setMode('media');
      return [...document.querySelectorAll('[aria-keyshortcuts]')].map((el) => [el.id, el.getAttribute('aria-keyshortcuts'), el.querySelector('kbd')?.innerText]);
    });
    assert.ok(shown.length >= 13);
    for (const [id, key, label] of shown) assert.equal(label, keys[key] || key, id);

    const mode = () => page.evaluate(() => currentMode);
    await page.evaluate(() => document.activeElement.blur());
    for (const tab of ['bible', 'speaker', 'custom', 'ticker', 'media', 'lyrics']) {
      await page.keyboard.press(tab[0]);
      assert.equal(await mode(), tab);
    }
    for (const key of ['Meta+c', 'Control+c', 'Alt+c']) {
      await page.keyboard.press(key);
      assert.equal(await mode(), 'lyrics', key);
    }
    await page.keyboard.press(',');
    assert.equal(await page.evaluate(() => $('settings-panel').hidden), false);
    await page.keyboard.press(',');
    assert.equal(await page.evaluate(() => $('settings-panel').hidden), true);
    await page.click('#tab-speaker');
    await page.click('#speaker-name');
    await page.keyboard.type('hot, bcs');
    assert.deepEqual([await mode(), await page.inputValue('#speaker-name')], ['speaker', 'hot, bcs']);

    const phone = await openControl({ width: 390, height: 844, touch: true });
    assert.equal(await phone.evaluate(() => [...document.querySelectorAll('kbd.key')].some((el) => el.getClientRects().length)), false, 'no key hints without a keyboard');
  });

  pageTest('Enter takes to air and Escape clears, wherever the focus is', async ({ openControl, openOutput }) => {
    const [page, output] = await Promise.all([openControl(), openOutput()]);
    const isLive = () => page.evaluate(() => !!air.overlay);
    await page.click('#verse-ref');
    await page.keyboard.press('Enter');
    await isOnAir(output);
    await page.keyboard.press('Escape');
    await isOffAir(output);

    await page.focus('#btn-settings-toggle');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => $('settings-panel').hidden), false, 'Enter presses the button that has the focus');
    assert.equal(await isLive(), false, 'and nothing else');
    await page.evaluate(() => toggleSettingsPanel(false));

    await page.click('#btn-show');
    await page.click('text=Reference options');
    await page.click('#reorder-verses');
    await page.keyboard.press('Escape');
    assert.equal(await isLive(), false, 'Escape works on a checkbox');

    await page.fill('#verse-ref', '3:16');
    await page.keyboard.press('Enter');
    assert.equal(await isLive(), false, 'a wrong verse does not go on air');
    await page.click('#tab-custom');
    await page.fill('#custom-text', 'One');
    await page.keyboard.press('Enter');
    assert.equal(await isLive(), false, 'Enter in a text box is a new line');
    await page.click('#tab-speaker');
    await page.click('#speaker-name');
    await page.keyboard.press('Enter');
    assert.equal(await isLive(), false, 'an empty speaker does not go on air');
    assert.match(await page.textContent('#take-note'), /speaker’s name/);

    // What closes gives the focus back to the keyboard only. After a mouse click, Enter takes to air.
    await page.fill('#speaker-name', 'Suresh Abraham');
    for (const [open, close] of [['#btn-settings-toggle', '[aria-label="Close settings"]'], ['#btn-user-guide', '#user-guide-modal .guide-close']]) {
      await page.evaluate(() => sendClear());
      await page.click(open);
      await page.click(close);
      await page.evaluate(settle);
      await page.keyboard.press('Enter');
      assert.equal(await isLive(), true, `Enter after ${open} was opened and closed`);
      await page.focus(open);
      await page.keyboard.press('Enter');
      await page.focus(close);
      await page.keyboard.press('Enter');
      assert.equal(await page.evaluate(() => `#${document.activeElement.id}`), open);
    }
  });

  pageTest('the guide takes the place of What’s New and starts at the top', async ({ openControl }) => {
    const page = await openControl();
    const state = () => page.evaluate(() => ({
      open: [...document.querySelectorAll('dialog[open]')].map((dialog) => dialog.id),
      topic: document.querySelector('.guide-nav-item[aria-current]').innerText,
      isAtTop: document.querySelector('.guide-body').scrollTop === 0,
    }));
    const atTheStart = { open: ['user-guide-modal'], topic: 'Start here', isAtTop: true };
    await page.click('#btn-whats-new');
    await page.click('text=Open the User Guide');
    assert.deepEqual(await state(), atTheStart);
    await page.click('.guide-nav-item >> text=Output setup');
    await page.waitForFunction(() => document.querySelector('.guide-body').scrollTop > 0);
    assert.equal((await state()).topic, 'Output setup');
    await page.keyboard.press('Escape');
    assert.deepEqual((await state()).open, []);
    await page.keyboard.press('h');
    assert.deepEqual(await state(), atTheStart);
  });

  pageTest('what is on air survives a reload and shows on every control page', async ({ openControl, openOutput }) => {
    const [page, output] = await Promise.all([openControl(), openOutput()]);
    await page.click('#tab-media');
    await page.setInputFiles('#media-files', [slide(1), slide(2)]);
    await page.waitForFunction(() => mediaSlides.length === 2);
    await page.click('#btn-show');
    await page.click('#tab-ticker');
    await page.click('#btn-show');
    await page.click('#tab-bible');
    await page.click('#btn-show');
    await isOnAir(output);
    await output.evaluate(() => {
      window.dropped = false;
      new MutationObserver(() => { window.dropped ||= !document.getElementById('lt-root').classList.contains('visible'); }).observe(document.getElementById('lt-root'), { attributes: true });
    });
    const all = 'John 3:16–18 + Ticker + Slide 1 of 2';
    const second = await openControl();
    await page.reload();
    for (const control of [page, second]) await control.waitForFunction((text) => $('program-what').textContent === text, all);
    assert.equal(await output.evaluate(() => window.dropped), false, 'the output keeps the graphic');
    await second.click('#tab-media');
    await second.click('#btn-clear');
    await page.waitForFunction(() => $('program-what').textContent === 'John 3:16–18 + Ticker');
    await output.waitForFunction(() => !document.getElementById('media-layer').classList.contains('visible'));
  });

  pageTest('styling one tab leaves a graphic from another tab alone', async ({ openControl, openOutput }) => {
    const [page, output] = await Promise.all([openControl(), openOutput()]);
    await page.evaluate(() => selectOverlayStyle('classic'));
    await page.click('#btn-show');
    await isOnAir(output);
    await page.click('#tab-speaker');
    await page.evaluate(() => selectOverlayStyle('outline'));
    await page.waitForFunction(() => overlayModeSettings.speaker.style === 'outline');
    const late = await openOutput(); // gets its settings from the server
    await isOnAir(late);
    for (const each of [output, late]) assert.equal(await outputStyle(each), 'style-classic');
    assert.equal(await page.evaluate(() => programStage.lt.classList.contains('style-classic')), true);
    await page.click('#tab-bible');
    await page.evaluate(() => selectOverlayStyle('solid'));
    await output.waitForFunction(() => document.getElementById('lt-root').classList.contains('style-solid'));
    await page.click('#tab-speaker');
    assert.equal(await page.evaluate(() => $('style-select').value), 'outline');
  });

  pageTest('presets are saved with Enter, loaded, deleted and restored', async ({ openControl }) => {
    const page = await openControl();
    const names = () => page.evaluate(() => [...document.querySelectorAll('.preset-name')].map((el) => el.textContent));
    const saved = (message) => page.waitForFunction((text) => $('preset-save-status').textContent === text, message);
    await page.click('#tab-speaker');
    await page.fill('#speaker-name', 'Suresh Abraham');
    await page.click('.btn-save-preset');
    await page.keyboard.press('Enter');
    await saved('Saved on the server.');
    assert.deepEqual(await names(), ['Suresh Abraham']);
    assert.equal(await page.evaluate(() => !!document.querySelector('dialog[open]')), false);
    await page.click('#tab-bible');
    await page.click('.preset-load');
    assert.deepEqual(await page.evaluate(() => [currentMode, $('speaker-name').value, !!air.overlay]), ['speaker', 'Suresh Abraham', false]);
    await page.focus('.preset-delete');
    await page.keyboard.press('Enter');
    await saved('Deleted “Suresh Abraham”.');
    assert.deepEqual(await names(), []);
    await page.keyboard.press('Enter'); // the keyboard is now on Undo
    await saved('Restored.');
    assert.deepEqual(await names(), ['Suresh Abraham']);
    await page.click('.preset-delete');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => !!air.overlay), true, 'after a mouse click, Enter takes to air');
  });

  pageTest('the output link can be copied on a plain http address too', async ({ openControl }) => {
    const page = await openControl();
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined });
      document.addEventListener('copy', () => { window.copied = document.activeElement.value; });
    });
    await page.click('#btn-session-id');
    await page.waitForFunction(() => $('btn-session-id').classList.contains('copied'));
    assert.equal(await page.evaluate(() => window.copied === outputUrl()), true);
    await page.waitForFunction(() => !$('btn-session-id').classList.contains('copied'));
  });
});
