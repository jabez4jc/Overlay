'use strict';

// VerseVIEW live-slide follower: reads what VerseVIEW's own Stage View web page reads.
// Remote VerseVIEW (its Remote setup; default port 50000) answers
//   GET /stageview/index.html?command=9&value=0
// with JSON {"content1", "content2", "title", ...} (2026 builds, chunked) or, in older builds,
// "title<newelement>font1<newelement>font2<newelement>text1<newelement>text2"; "" when nothing
// is live. Lines in a slide are separated by <BR>; content2/text2 is the second language.
// Older builds write bare-LF headers, which fetch() rejects, so this speaks HTTP over a raw socket.
// It has no slide-change push, so we poll.

const net = require('node:net');
const { HOST_PATTERN, toPort } = require('./openlp');
const { cleanText } = require('./freeshow');

const POLL_MS = 500;
const FETCH_TIMEOUT_MS = 3000;
const MAX_REPLY_BYTES = 64 * 1024;
const STAGE_PATH = '/stageview/index.html?command=9&value=0';
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function validateConfig(input) {
  const host = String(input?.host || '').trim();
  const port = toPort(input?.port, 50000);
  if (!HOST_PATTERN.test(host) || !port) return null;
  return { host, port };
}

function htmlToText(html) {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, name) => {
      if (name[0] !== '#') return Object.hasOwn(ENTITIES, name.toLowerCase()) ? ENTITIES[name.toLowerCase()] : match;
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

// The live slide's text: the first language, then the second language (when VerseVIEW shows one)
// on the lines below it.
function parseStageContent(body) {
  const json = parseJson(body);
  if (json) return joinLanguages(json.content1, json.content2);
  const parts = String(body || '').split('<newelement>');
  if (parts.length < 4) return '';
  return joinLanguages(parts[3], parts[4]);
}

function joinLanguages(first, second) {
  const a = cleanText(htmlToText(first));
  const b = cleanText(htmlToText(second));
  return a === b ? a : [a, b].filter(Boolean).join('\n');
}

function parseJson(body) {
  try {
    const value = JSON.parse(body);
    return value && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

// Transfer-Encoding: chunked body (bytes) -> plain body (stops at the 0-size chunk or a malformed size).
// Chunk sizes count bytes, so this works on the Buffer before UTF-8 decoding.
function dechunk(body) {
  const parts = [];
  let at = 0;
  for (;;) {
    const lineEnd = body.indexOf('\r\n', at);
    const size = lineEnd < 0 ? NaN : parseInt(body.toString('latin1', at, lineEnd), 16);
    if (!(size > 0)) return Buffer.concat(parts);
    parts.push(body.subarray(lineEnd + 2, lineEnd + 2 + size));
    at = lineEnd + 4 + size;
  }
}

function requestStageContent({ host, port, connect = net.connect }) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let failed = null;
    const socket = connect({ host, port });
    socket.setTimeout(FETCH_TIMEOUT_MS, () => socket.destroy(new Error('VerseVIEW did not answer')));
    socket.on('connect', () => socket.write(`GET ${STAGE_PATH} HTTP/1.1\r\nHost: ${host}:${port}\r\nConnection: close\r\n\r\n`));
    socket.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_REPLY_BYTES) socket.destroy(new Error('VerseVIEW reply is too large'));
      else chunks.push(chunk);
    });
    socket.on('error', (err) => { failed = err; });
    socket.on('close', () => {
      if (failed) return reject(failed);
      const reply = Buffer.concat(chunks);
      const head = reply.toString('latin1');
      const headerEnd = head.search(/\r?\n\r?\n/);
      const statusLine = head.slice(0, head.search(/\r?\n/));
      if (headerEnd < 0 || !/^HTTP\/1\.[01] /.test(statusLine)) return reject(new Error('VerseVIEW sent an unexpected reply'));
      const status = Number(statusLine.split(' ')[1]);
      if (status !== 200) return reject(new Error(`VerseVIEW answered HTTP ${status}`));
      const body = reply.subarray(headerEnd + head.slice(headerEnd).match(/^\r?\n\r?\n/)[0].length);
      const chunked = /^transfer-encoding:\s*chunked\s*$/im.test(head.slice(0, headerEnd));
      resolve((chunked ? dechunk(body) : body).toString('utf8'));
    });
  });
}

function createVerseViewFollower({ host, port, onText, onStatus, connect }) {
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
      const text = parseStageContent(await requestStageContent({ host, port, connect }));
      status(true, '');
      if (!stopped && text !== lastText) {
        lastText = text;
        onText(text);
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

module.exports = { validateConfig, parseStageContent, requestStageContent, createVerseViewFollower };
