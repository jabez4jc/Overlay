'use strict';

const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { test } = require('node:test');
const { createFeedbackHandler, validateFeedback } = require('../lib/github-feedback');

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').toString('base64');

test('accepts only real images and sane text', () => {
  const ok = validateFeedback({ kind: 'bug', title: 'Lyrics stop', description: 'They stop after a song change.', images: [PNG] });
  assert.equal(ok.images[0].ext, 'png');
  assert.throws(() => validateFeedback({ kind: 'spam', title: 'Hello there', description: 'x'.repeat(20) }), /bug report/);
  assert.throws(() => validateFeedback({ kind: 'bug', title: 'Hi', description: 'x'.repeat(20) }), /title/);
  const notImage = Buffer.from('<svg onload=alert(1)>').toString('base64');
  assert.throws(() => validateFeedback({ kind: 'bug', title: 'Hello there', description: 'x'.repeat(20), images: [notImage] }), /Only PNG/);
  assert.throws(() => validateFeedback({ kind: 'bug', title: 'Hello there', description: 'x'.repeat(20), images: Array(5).fill(PNG) }), /at most 4/);
});

function post(handler, payload) {
  return new Promise((resolve) => {
    const req = Readable.from([Buffer.from(JSON.stringify(payload))]);
    req.headers = {};
    req.socket = { remoteAddress: '10.0.0.1' };
    const res = {
      writeHead(status) { this.status = status; },
      end(body) { resolve({ status: this.status, json: JSON.parse(body) }); },
    };
    handler(req, res);
  });
}

test('uploads screenshots to the feedback branch, then files a labelled issue', async () => {
  const calls = [];
  const fetchImpl = async (url, { method, body }) => {
    calls.push({ method, url, body: body && JSON.parse(body) });
    const reply = (status, json) => ({ status, ok: status < 300, json: async () => json });
    if (url.endsWith('/git/ref/heads/feedback-uploads')) return reply(404, {});
    if (url.endsWith('/repos/o/r')) return reply(200, { default_branch: 'main' });
    if (url.endsWith('/git/ref/heads/main')) return reply(200, { object: { sha: 'abc' } });
    if (url.endsWith('/git/refs')) return reply(201, {});
    if (url.includes('/contents/')) return reply(201, { content: { download_url: 'https://raw.example/shot.png' } });
    if (url.endsWith('/issues')) return reply(201, { number: 7, html_url: 'https://github.com/o/r/issues/7' });
    return reply(500, {});
  };
  const handler = createFeedbackHandler({ token: 't', repo: 'o/r', fetchImpl });
  const result = await post(handler, { kind: 'feature', title: 'Dark @team mode', description: 'Please add it, @someone.', images: [PNG] });
  assert.equal(result.status, 201);
  assert.equal(result.json.number, 7);
  assert.equal(calls.find((c) => c.url.includes('/contents/')).body.branch, 'feedback-uploads');
  const issue = calls.find((c) => c.url.endsWith('/issues')).body;
  assert.deepEqual(issue.labels, ['enhancement']);
  assert.match(issue.body, /!\[Screenshot 1\]\(https:\/\/raw\.example\/shot\.png\)/);
  assert.doesNotMatch(issue.title + issue.body, /@[a-z]/); // mentions defused

  for (let i = 0; i < 4; i++) await post(handler, { kind: 'bug', title: 'Another bug', description: 'Something else broke.' });
  assert.equal((await post(handler, { kind: 'bug', title: 'Another bug', description: 'Something else broke.' })).status, 429);
});
