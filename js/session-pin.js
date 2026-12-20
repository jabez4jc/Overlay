'use strict';

// Session PIN: keeps other people's control pages out of a session. The server enforces it (only
// control pages; outputs never need the PIN). This page asks for the PIN, offers one when a new
// session is set up, and remembers this device with the token the server returns.

let sessionLock = { locked: false, authed: true };
let pinTokenTried = false; // per connection: a saved token is tried once before asking
let pinModalMode = '';      // '', 'unlock', 'setup', 'change'
let pinOfferPending = false;

const PIN_FORMAT = /^\d{4,8}$/;
const pinTokenKey = () => 'overlaySessionToken-' + SESSION_ID;
const pinOfferedKey = () => 'overlayPinOffered-' + SESSION_ID;

function readLocal(key) {
  try { return localStorage.getItem(key) || ''; } catch (_) { return ''; }
}
function writeLocal(key, value) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch (_) {}
}

function sendSessionLockMessage(msg) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try { ws.send(JSON.stringify(msg)); return true; } catch (_) { return false; }
}

function onSessionSocketOpen() {
  pinTokenTried = false;
}

// Handles the server's { action: 'session-lock', locked, authed, token?, tokenRejected?, error?, pinSet? }.
function applySessionLock(msg) {
  sessionLock = { locked: !!msg.locked, authed: !!msg.authed };
  if (msg.token) writeLocal(pinTokenKey(), msg.token);
  if (msg.tokenRejected || !msg.locked) writeLocal(pinTokenKey(), '');
  updateSessionPinUi();

  if (sessionLock.locked && !sessionLock.authed) {
    const token = readLocal(pinTokenKey());
    if (token && !pinTokenTried) {
      pinTokenTried = true;
      if (sendSessionLockMessage({ action: 'session-auth', token })) return;
    }
    showPinModal('unlock', msg.error || '');
    return;
  }
  if (pinModalMode === 'unlock') {
    closePinModal();
    maybeShowWhatsNew();
    return;
  }
  if ((pinModalMode === 'setup' || pinModalMode === 'change') && (msg.pinSet || msg.error)) {
    if (msg.pinSet) closePinModal();
    else setPinModalBusy(false, msg.error);
  }
}

function updateSessionPinUi() {
  const status = document.getElementById('session-pin-status');
  const setButton = document.getElementById('session-pin-set');
  const removeButton = document.getElementById('session-pin-remove');
  if (status) {
    status.textContent = sessionLock.locked
      ? 'Locked: control pages need the PIN. Outputs do not.'
      : 'Not locked: anyone who opens this session ID can control it.';
  }
  if (setButton) setButton.textContent = sessionLock.locked ? 'Change PIN' : 'Lock with PIN';
  if (removeButton) removeButton.hidden = !sessionLock.locked;
}

const PIN_MODAL_TEXT = {
  unlock: {
    title: 'This session is locked',
    help: (id) => `Enter the PIN for session #${id} to control it. Its outputs keep showing graphics. This browser remembers the PIN until it changes.`,
    primary: 'Unlock',
    secondary: 'Use another session',
  },
  setup: {
    title: 'Lock this new session?',
    help: (id) => `Set a PIN so nobody else who opens session #${id} can control it by accident. Outputs do not need the PIN. A locked session is kept for 2 months without use instead of 2 weeks. You can change or remove the PIN in Settings → Session & Sync.`,
    primary: 'Lock session',
    secondary: 'Not now',
  },
  change: {
    title: 'Lock this session with a PIN',
    help: (id) => `Control pages for session #${id} will need this PIN; other browsers already open must enter it. Outputs do not need it.`,
    primary: 'Save PIN',
    secondary: 'Cancel',
  },
};

function showPinModal(mode, error = '') {
  const modal = document.getElementById('pin-modal');
  if (!modal) return;
  const text = PIN_MODAL_TEXT[mode];
  const reopening = pinModalMode === mode && modal.classList.contains('open');
  pinModalMode = mode;
  // A locked session must be unlocked first; anything else open waits.
  if (mode === 'unlock' && getOpenGuideModal()) closeGuideModal({ markSeen: false });
  document.getElementById('pin-modal-title').textContent = mode === 'change' && sessionLock.locked ? 'Change the session PIN' : text.title;
  document.getElementById('pin-modal-help').textContent = text.help(SESSION_ID);
  document.getElementById('pin-modal-primary').textContent = text.primary;
  document.getElementById('pin-modal-secondary').textContent = text.secondary;
  document.getElementById('pin-modal-confirm-wrap').hidden = mode === 'unlock';
  const input = document.getElementById('pin-modal-input');
  input.autocomplete = mode === 'unlock' ? 'current-password' : 'new-password';
  if (!reopening) {
    input.value = '';
    document.getElementById('pin-modal-confirm').value = '';
  }
  setPinModalBusy(false, error);
  modal.classList.add('open');
  modal.setAttribute('aria-hidden', 'false');
  requestAnimationFrame(() => { input.focus(); input.select(); });
}

function closePinModal() {
  const modal = document.getElementById('pin-modal');
  if (!modal) return;
  modal.classList.remove('open');
  modal.setAttribute('aria-hidden', 'true');
  pinModalMode = '';
}

function setPinModalBusy(busy, error = '') {
  const primary = document.getElementById('pin-modal-primary');
  primary.disabled = busy;
  if (!busy) primary.textContent = PIN_MODAL_TEXT[pinModalMode]?.primary || primary.textContent;
  document.getElementById('pin-modal-error').textContent = error;
}

function submitPinModal() {
  const input = document.getElementById('pin-modal-input');
  const pin = input.value.trim();
  if (!PIN_FORMAT.test(pin)) {
    setPinModalBusy(false, 'Use 4 to 8 digits.');
    input.focus();
    return;
  }
  if (pinModalMode !== 'unlock' && pin !== document.getElementById('pin-modal-confirm').value.trim()) {
    setPinModalBusy(false, 'The two PINs do not match.');
    document.getElementById('pin-modal-confirm').focus();
    return;
  }
  const sent = pinModalMode === 'unlock'
    ? sendSessionLockMessage({ action: 'session-unlock', pin })
    : sendSessionLockMessage({ action: 'session-pin', op: 'set', pin });
  if (!sent) {
    setPinModalBusy(false, 'Not connected to the Overlay server. Check the connection and try again.');
    return;
  }
  setPinModalBusy(true);
  document.getElementById('pin-modal-primary').textContent = pinModalMode === 'unlock' ? 'Checking…' : 'Saving…';
}

function cancelPinModal() {
  if (pinModalMode === 'unlock') {
    // Start a different session: the chooser opens with an empty box.
    location.href = location.pathname + '?new';
    return;
  }
  closePinModal();
}

function openSessionPinSetup() {
  if (!sessionLock.authed) return;
  showPinModal('change');
}

function removeSessionPin() {
  if (!sessionLock.locked || !sessionLock.authed) return;
  if (!confirm('Remove the PIN? Anyone who opens this session ID will be able to control it.')) return;
  sendSessionLockMessage({ action: 'session-pin', op: 'remove' });
}

// A brand-new session (nothing saved on the server yet): offer a PIN once per browser.
function offerSessionPin() {
  if (sessionLock.locked || !sessionLock.authed || readLocal(pinOfferedKey())) return;
  writeLocal(pinOfferedKey(), '1');
  if (getOpenGuideModal()) pinOfferPending = true; // after What's New closes
  else showPinModal('setup');
}

function showPendingPinOffer() {
  if (!pinOfferPending || getOpenGuideModal()) return;
  pinOfferPending = false;
  if (!sessionLock.locked) showPinModal('setup');
}

function initSessionPinModal() {
  document.getElementById('pin-modal-primary')?.addEventListener('click', submitPinModal);
  document.getElementById('pin-modal-secondary')?.addEventListener('click', cancelPinModal);
  for (const id of ['pin-modal-input', 'pin-modal-confirm']) {
    document.getElementById(id)?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        submitPinModal();
      } else if (event.key === 'Escape' && pinModalMode !== 'unlock') {
        event.preventDefault();
        closePinModal();
      }
    });
  }
}
