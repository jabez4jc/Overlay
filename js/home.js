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
try { $('open-id').value = sanitizeSessionId(localStorage.getItem('overlayLastSessionId')); } catch (_) {}

let confirmOpenId = ''; // a second Open on an ID with nothing saved opens it anyway
$('open-id').addEventListener('input', () => { confirmOpenId = ''; $('open-btn').textContent = 'Open'; say($('open-msg'), ''); });

$('open-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const msg = $('open-msg');
  const id = sanitizeSessionId($('open-id').value);
  if (!id) return say(msg, 'Type your session ID.', 'error');
  if (id === confirmOpenId) return goToSession(id);
  try {
    if (await hasSavedSettings(id)) return goToSession(id);
  } catch (err) {
    return say(msg, err.message, 'error');
  }
  if (id.length < MIN_SESSION_ID_LENGTH) return say(msg, `No session #${id} here. New session IDs need at least ${MIN_SESSION_ID_LENGTH} characters.`, 'error');
  confirmOpenId = id;
  $('open-btn').textContent = 'Open anyway';
  say(msg, `Nothing is saved for #${id}. Check the spelling (unused sessions are cleared after 2 weeks), or open it anyway.`, 'error');
});

$('new-form').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const msg = $('new-msg');
  const id = sanitizeSessionId($('new-id').value);
  if (id.length < MIN_SESSION_ID_LENGTH) return say(msg, `Use at least ${MIN_SESSION_ID_LENGTH} letters, numbers, - or _.`, 'error');
  try {
    if (await hasSavedSettings(id)) {
      return say(msg, `#${id} is already in use. If it is yours, open it above; otherwise choose another ID.`, 'error');
    }
  } catch (err) {
    return say(msg, err.message, 'error');
  }
  goToSession(id);
});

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

// ── Contact ─
// WhatsApp can't say who is writing, so the message names this page and asks for the rest.
$('contact-whatsapp').href = 'https://wa.me/919731742722?text=' + encodeURIComponent(
  `Hi Jabez, I'm writing from the Overlay home page (${location.origin}/).\nMy name: \nChurch or organisation: \n`);
