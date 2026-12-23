'use strict';

// Home page: open or start a session, and send feedback to GitHub issues.

const MIN_SESSION_ID_LENGTH = 6; // same rule as the control page (js/control.js)
const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];

const sanitizeSessionId = (value) => String(value || '').trim().replace(/\s+/g, '-').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
const $ = (id) => document.getElementById(id);

function say(el, text, kind = '') {
  el.textContent = text;
  el.className = 'field-msg' + (kind ? ' ' + kind : '');
}

async function hasSavedSettings(id) {
  const response = await fetch('api/state?session=' + encodeURIComponent(id), { cache: 'no-store' });
  if (!response.ok) throw new Error('Could not reach the server.');
  return !!(await response.json()).settings;
}

function goToSession(id) {
  try { localStorage.setItem('overlayLastSessionId', id); } catch (_) {}
  location.href = './?session=' + encodeURIComponent(id);
}

// ── Lyrics Bridge download for this computer's OS ─────────────────────────────
(function pickBridgeDownload() {
  const ua = navigator.userAgent;
  const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || ua;
  const mobile = /Android|iPhone|iPad|iPod/i.test(ua) || (/Mac/i.test(platform) && navigator.maxTouchPoints > 1);
  const os = mobile ? '' : /Win/i.test(platform) ? 'windows' : /Mac/i.test(platform) ? 'macos' : /Linux|X11|CrOS/i.test(platform) ? 'linux' : '';
  const picks = {
    windows: ['Windows', 'overlay-lyrics-bridge-setup-windows-x64.exe', 'Installer for 64-bit Windows. No administrator rights needed.'],
    macos: ['macOS', 'overlay-lyrics-bridge-macos.pkg', 'One installer for Apple silicon and Intel Macs.'],
    linux: ['Linux', 'overlay-lyrics-bridge-linux-x64', 'Single file for 64-bit Linux. Make it executable, then run it.'],
  };
  if (mobile) $('dl-note').textContent = 'The bridge runs on the Windows, Mac or Linux computer with your lyrics app. Open this page there to download it.';
  if (!picks[os]) return;
  const [name, file, note] = picks[os];
  const main = $('dl-main');
  main.href = 'https://github.com/jabez4jc/Overlay/releases/latest/download/' + file;
  main.textContent = 'Download for ' + name;
  $('dl-note').textContent = note;
  document.querySelectorAll('.dl-list a').forEach((a) => {
    if (a.href.endsWith('/' + file)) a.parentElement.classList.add('current');
  });
})();

// ── Sessions ──────────────────────────────────────────────────────────────────
// One form, two intents: a new session must not land on an ID somebody already uses.
const sessionForm = $('open-form');
const sessionInput = $('open-id');
const sessionMsg = $('open-msg');
let confirmOpenId = ''; // a second Open on an ID with nothing saved opens it anyway
let lastSessionId = '';
try { lastSessionId = sanitizeSessionId(localStorage.getItem('overlayLastSessionId')); } catch (_) {}

const NEW_HINT = `At least ${MIN_SESSION_ID_LENGTH} characters. Anyone with the ID can open the session, so make it hard to guess.`;

function resetSessionForm() {
  const opening = sessionForm.mode.value === 'open';
  confirmOpenId = '';
  sessionInput.placeholder = opening ? 'Your session ID' : 'Choose a session ID';
  $('open-btn').textContent = opening ? 'Open' : 'Start';
  say(sessionMsg, opening ? '' : NEW_HINT);
}

sessionForm.querySelectorAll('[name="mode"]').forEach((radio) => radio.addEventListener('change', () => {
  if (radio.value === 'open' && !sessionInput.value) sessionInput.value = lastSessionId;
  if (radio.value === 'new' && sessionInput.value === lastSessionId) sessionInput.value = '';
  resetSessionForm();
}));
sessionInput.addEventListener('input', resetSessionForm);
if (lastSessionId) {
  sessionForm.mode.value = 'open';
  sessionInput.value = lastSessionId;
}
resetSessionForm();

async function openSession(id) {
  if (!id) return say(sessionMsg, 'Type your session ID.', 'error');
  if (id === confirmOpenId || await hasSavedSettings(id)) return goToSession(id);
  if (id.length < MIN_SESSION_ID_LENGTH) return say(sessionMsg, `No session #${id} here. New session IDs need at least ${MIN_SESSION_ID_LENGTH} characters.`, 'error');
  confirmOpenId = id;
  $('open-btn').textContent = 'Open anyway';
  say(sessionMsg, `Nothing is saved for #${id}. Check the spelling (unused sessions are cleared after 2 weeks), or open it anyway.`, 'error');
}

async function startSession(id) {
  if (id.length < MIN_SESSION_ID_LENGTH) return say(sessionMsg, `Use at least ${MIN_SESSION_ID_LENGTH} letters, numbers, - or _.`, 'error');
  if (await hasSavedSettings(id)) return say(sessionMsg, `#${id} is already in use. If it is yours, choose Open mine; otherwise pick another ID.`, 'error');
  goToSession(id);
}

sessionForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const id = sanitizeSessionId(sessionInput.value);
  try {
    await (sessionForm.mode.value === 'open' ? openSession(id) : startSession(id));
  } catch (err) {
    say(sessionMsg, err.message, 'error');
  }
});

// ── Hero: take a graphic, key out the green ───────────────────────────────────
const takes = [...document.querySelectorAll('[data-take]')];
takes.forEach((button) => button.addEventListener('click', () => {
  takes.forEach((b) => b.setAttribute('aria-pressed', String(b === button)));
  document.querySelectorAll('.gfx').forEach((g) => g.classList.toggle('on', g.dataset.gfx === button.dataset.take));
  $('ticker-form').hidden = button.dataset.take !== 'ticker';
  if (button.dataset.take === 'ticker') runTicker();
}));

// A working ticker: same motion and default speed as the output (showTicker in js/output.js).
const TICKER_SPEED = 140; // px per second
function runTicker() {
  const text = $('ticker-text');
  text.style.animation = 'none';
  const travel = text.offsetWidth; // includes a lead-in as wide as the bar; reading it also restarts the scroll
  text.style.animation = '';
  text.style.animationDuration = Math.max(4, travel / TICKER_SPEED) + 's';
}
$('ticker-form').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const message = $('ticker-input').value.trim();
  if (!message) return;
  $('ticker-text').textContent = message;
  runTicker();
});
$('key-btn').addEventListener('click', (ev) => {
  const keyed = $('hero').classList.toggle('keyed');
  ev.currentTarget.textContent = keyed ? 'Bring the green back' : 'Key out the green';
});

// ── Connect: one tab per video app (without this script every panel shows) ────
const tabs = [...document.querySelectorAll('[role="tab"]')];
function selectTab(tab, focus) {
  tabs.forEach((t) => {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute('aria-controls')).hidden = !on;
  });
  if (focus) tab.focus();
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => selectTab(tab));
  tab.addEventListener('keydown', (ev) => {
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[ev.key];
    if (to === undefined) return;
    ev.preventDefault();
    selectTab(tabs[(to + tabs.length) % tabs.length], true);
  });
});
selectTab(tabs[0]);

// Links straight to #atem, #ndi or #feedback open that part of the page.
function openHashTarget() {
  const target = location.hash && $(location.hash.slice(1));
  if (!target) return;
  if (target.matches('[role="tab"]')) selectTab(target);
  if (target.matches('details')) target.open = true;
}
window.addEventListener('hashchange', openHashTarget);
openHashTarget();

// ── Feedback ──────────────────────────────────────────────────────────────────
const images = []; // { file, url }
const fbMsg = $('fb-msg');

function renderThumbs() {
  $('fb-thumbs').replaceChildren(...images.map((image, i) => {
    const li = document.createElement('li');
    const img = document.createElement('img');
    img.src = image.url;
    img.alt = image.file.name || `Screenshot ${i + 1}`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', `Remove ${img.alt}`);
    remove.addEventListener('click', () => {
      URL.revokeObjectURL(image.url);
      images.splice(i, 1);
      renderThumbs();
    });
    li.append(img, remove);
    return li;
  }));
}

function addFiles(files) {
  for (const file of files) {
    if (!IMAGE_TYPES.includes(file.type)) { say(fbMsg, `${file.name || 'That file'} is not a PNG, JPEG, GIF or WebP image.`, 'error'); continue; }
    if (file.size > MAX_IMAGE_BYTES) { say(fbMsg, `${file.name || 'That image'} is over 5 MB.`, 'error'); continue; }
    if (images.length >= MAX_IMAGES) { say(fbMsg, `Attach at most ${MAX_IMAGES} images.`, 'error'); break; }
    images.push({ file, url: URL.createObjectURL(file) });
  }
  renderThumbs();
}

$('fb-images').addEventListener('change', (ev) => { addFiles(ev.target.files); ev.target.value = ''; });
const drop = $('fb-drop');
drop.addEventListener('dragover', () => drop.classList.add('over'));
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', () => drop.classList.remove('over')); // the file input itself receives the drop
$('feedback-form').addEventListener('paste', (ev) => {
  const files = [...(ev.clipboardData?.files || [])];
  if (files.length) { ev.preventDefault(); addFiles(files); }
});

const toBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(file);
});

function sayWithLink(text, href, linkText, kind) {
  say(fbMsg, text + ' ', kind);
  const a = document.createElement('a');
  a.href = href;
  a.rel = 'noopener';
  a.target = '_blank';
  a.textContent = linkText;
  fbMsg.append(a);
}

$('feedback-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const form = ev.target;
  const title = form.title.value.trim();
  const description = form.description.value.trim();
  if (title.length < 5) { form.title.focus(); return say(fbMsg, 'Give it a title of at least 5 characters.', 'error'); }
  if (description.length < 10) { form.description.focus(); return say(fbMsg, 'Add a few more details.', 'error'); }

  const button = $('fb-submit');
  button.disabled = true;
  say(fbMsg, images.length ? 'Uploading screenshots and filing the issue…' : 'Filing the issue…');
  try {
    const response = await fetch('api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: form.kind.value,
        title,
        description,
        images: await Promise.all(images.map((image) => toBase64(image.file))),
        website: form.website.value,
      }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (result.url) sayWithLink(result.message || 'Something went wrong.', result.url, 'Open GitHub issues', 'error');
      else say(fbMsg, result.message || 'Something went wrong. Try again.', 'error');
      return;
    }
    form.reset();
    images.splice(0).forEach((image) => URL.revokeObjectURL(image.url));
    renderThumbs();
    if (result.url) sayWithLink('Thanks! Filed as', result.url, `issue #${result.number}`, 'ok');
    else say(fbMsg, 'Thanks! Your report was sent.', 'ok');
  } catch (_) {
    say(fbMsg, 'Could not reach the server. Check your connection and try again.', 'error');
  } finally {
    button.disabled = false;
  }
});

// ── Contact ───────────────────────────────────────────────────────────────────
// WhatsApp can't say who is writing, so the message names this page and asks for the rest.
$('contact-whatsapp').href = 'https://wa.me/919731742722?text=' + encodeURIComponent(
  `Hi Jabez, I'm writing from the Overlay home page (${location.origin}/).\nMy name: \nChurch or organisation: \n`);
