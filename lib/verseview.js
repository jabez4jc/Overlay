'use strict';

// VerseVIEW live-slide follower: reads what VerseVIEW's own Stage View web page reads.
// Remote VerseVIEW (its Remote setup; default port 50000) answers
//   GET /stageview/index.html?command=9&value=0
// with "title<newelement>font1<newelement>font2<newelement>text1<newelement>text2", or "" when
// nothing is live. Lines in a slide are separated by <BR>; text2 is the second language.
// Its server writes bare-LF headers, which fetch() rejects, so this speaks HTTP over a raw socket.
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

// The live slide's first-language text (the second language when the first is empty).
function parseStageContent(body) {
  const parts = String(body || '').split('<newelement>');
  if (parts.length < 4) return '';
  return cleanText(htmlToText(parts[3]) || htmlToText(parts[4]));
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
      const reply = Buffer.concat(chunks).toString('utf8');
      const headerEnd = reply.search(/\r?\n\r?\n/);
      const statusLine = reply.slice(0, reply.search(/\r?\n/));
      if (headerEnd < 0 || !/^HTTP\/1\.[01] /.test(statusLine)) return reject(new Error('VerseVIEW sent an unexpected reply'));
      const status = Number(statusLine.split(' ')[1]);
      if (status !== 200) return reject(new Error(`VerseVIEW answered HTTP ${status}`));
      resolve(reply.slice(headerEnd).replace(/^\r?\n\r?\n/, ''));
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
