'use strict';

// FreeShow live-slide follower.
// FreeShow's API (Settings > Connection > API, off by default) answers REST on port 5506:
//   POST / {"action":"get_output_slide_text"} -> {"action":..., "data":"line 1\nline 2"}
// It has no slide-change push, so we poll. An optional API password is sent as a Bearer token.

const { HOST_PATTERN, toPort } = require('./openlp');

const POLL_MS = 500;
const FETCH_TIMEOUT_MS = 3000;

function validateConfig(input) {
  const host = String(input?.host || '').trim();
  const port = toPort(input?.port, 5506);
  const password = String(input?.password || '').slice(0, 200);
  if (!HOST_PATTERN.test(host) || !port) return null;
  return { host, port, password };
}

function cleanText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .split('\n').map((line) => line.trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function createFreeShowFollower({ host, port, password, onText, onStatus, fetchImpl = fetch }) {
  let stopped = false;
  let timer = null;
  let lastText = null;
  let lastStatus = '';

  const status = (connected, error) => {
    const key = `${connected}|${error}`;
    if (stopped || key === lastStatus) return; // polling: only report changes
    lastStatus = key;
    onStatus({ connected, error });
  };

  async function poll() {
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (password) headers.Authorization = `Bearer ${password}`;
      const res = await fetchImpl(`http://${host}:${port}/`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ action: 'get_output_slide_text' }),
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (res.status === 401) {
        status(true, 'FreeShow rejected the API password.');
      } else if (!res.ok) {
        status(true, `FreeShow answered HTTP ${res.status}.`);
      } else {
        const body = res.status === 204 ? null : await res.json();
        const text = cleanText(typeof body?.data === 'string' ? body.data : '');
        status(true, '');
        if (!stopped && text !== lastText) {
          lastText = text;
          onText(text);
        }
      }
    } catch (err) {
      status(false, `${err.message} — retrying ${host}:${port}`);
    }
    if (!stopped) timer = setTimeout(poll, POLL_MS);
  }

  poll();
  return {
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}

module.exports = { validateConfig, cleanText, createFreeShowFollower };
