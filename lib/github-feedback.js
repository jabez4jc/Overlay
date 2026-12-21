'use strict';

// Bug reports and feature requests from the home page, filed as GitHub issues.
// GitHub's API cannot attach files to an issue, so screenshots are committed to a separate
// branch (never the default branch) and linked from the issue body.
// Needs GITHUB_FEEDBACK_TOKEN: a fine-grained token for the repo with Issues and Contents read/write.

const MAX_BODY_BYTES = 30 * 1024 * 1024; // 4 images x 5 MB, base64-encoded, plus text
const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const KINDS = { bug: { label: 'bug', prefix: 'Bug' }, feature: { label: 'enhancement', prefix: 'Feature' } };

// Images only, recognised by their bytes rather than the name or type the browser sent.
function imageExtension(buf) {
  if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504e47) return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 6 && buf.toString('ascii', 0, 4) === 'GIF8') return 'gif';
  if (buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return '';
}

function cleanText(value, max) {
  return String(value ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, max);
}

// Stops a public form from pinging people or teams through the issue.
const defuseMentions = (text) => text.replace(/@(?=[A-Za-z0-9])/g, '@\u200b');

// Returns { kind, title, description, images: [{ buf, ext }] } or throws with a message for the user.
function validateFeedback(input) {
  if (!input || typeof input !== 'object') throw new Error('Invalid request.');
  const kind = KINDS[input.kind] ? input.kind : '';
  if (!kind) throw new Error('Choose bug report or feature request.');
  const title = cleanText(input.title, 120).replace(/\s+/g, ' ');
  if (title.length < 5) throw new Error('Give it a title of at least 5 characters.');
  const description = cleanText(input.description, 6000);
  if (description.length < 10) throw new Error('Describe it in at least 10 characters.');
  const rawImages = Array.isArray(input.images) ? input.images : [];
  if (rawImages.length > MAX_IMAGES) throw new Error(`Attach at most ${MAX_IMAGES} images.`);
  const images = rawImages.map((data) => {
    const buf = Buffer.from(String(data || ''), 'base64');
    if (!buf.length || buf.length > MAX_IMAGE_BYTES) throw new Error('Each image must be under 5 MB.');
    const ext = imageExtension(buf);
    if (!ext) throw new Error('Only PNG, JPEG, GIF or WebP images can be attached.');
    return { buf, ext };
  });
  return { kind, title, description, images };
}

function createFeedbackHandler({ token, repo, branch = 'feedback-uploads', fetchImpl = fetch, now = Date.now } = {}) {
  const api = `https://api.github.com/repos/${repo}`;
  const fallbackUrl = `https://github.com/${repo}/issues/new/choose`;
  const hits = new Map(); // ip -> timestamps in the last hour
  let globalHits = [];

  async function gh(method, url, body) {
    const response = await fetchImpl(url, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Overlay-feedback',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20000),
    });
    const json = await response.json().catch(() => ({}));
    return { status: response.status, ok: response.ok, json };
  }

  async function ensureBranch() {
    if ((await gh('GET', `${api}/git/ref/heads/${branch}`)).ok) return;
    const repoInfo = await gh('GET', api);
    const base = await gh('GET', `${api}/git/ref/heads/${repoInfo.json.default_branch}`);
    const created = await gh('POST', `${api}/git/refs`, { ref: `refs/heads/${branch}`, sha: base.json.object?.sha });
    if (!created.ok && created.status !== 422) throw new Error(`Could not create branch ${branch}: ${created.status}`);
  }

  // ponytail: in-memory limits, reset on restart and per process; fine for one server.
  function allowed(ip) {
    const hourAgo = now() - 3600_000;
    const mine = (hits.get(ip) || []).filter((t) => t > hourAgo);
    globalHits = globalHits.filter((t) => t > hourAgo);
    if (mine.length >= 5 || globalHits.length >= 30) return false;
    mine.push(now());
    globalHits.push(now());
    hits.set(ip, mine);
    return true;
  }

  async function submit(input) {
    const { kind, title, description, images } = validateFeedback(input);
    const links = [];
    if (images.length) {
      await ensureBranch();
      const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-');
      for (const [i, image] of images.entries()) {
        const path = `feedback/${stamp}-${Math.random().toString(36).slice(2, 8)}-${i + 1}.${image.ext}`;
        const put = await gh('PUT', `${api}/contents/${path}`, {
          message: `Screenshot for feedback: ${title}`,
          content: image.buf.toString('base64'),
          branch,
        });
        if (!put.ok) throw new Error(`Image upload failed: ${put.status}`);
        links.push(`![Screenshot ${i + 1}](${put.json.content.download_url})`);
      }
    }
    const body = [
      defuseMentions(description),
      ...(links.length ? ['', '### Screenshots', '', ...links] : []),
      '',
      '---',
      '_Sent from the Overlay home page._',
    ].join('\n');
    const issue = await gh('POST', `${api}/issues`, {
      title: `${KINDS[kind].prefix}: ${defuseMentions(title)}`,
      body,
      labels: [KINDS[kind].label],
    });
    if (!issue.ok) throw new Error(`Issue creation failed: ${issue.status}`);
    return { number: issue.json.number, url: issue.json.html_url };
  }

  function reply(res, status, payload) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(payload));
  }

  return function handleFeedback(req, res) {
    if (!token) {
      reply(res, 503, { message: 'Feedback is not set up on this server. Open an issue on GitHub instead.', url: fallbackUrl });
      return;
    }
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '';
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) tooLarge = true;
      else chunks.push(chunk);
    });
    req.on('end', async () => {
      if (tooLarge) return reply(res, 413, { message: 'Those images are too large. Keep each under 5 MB.' });
      let input;
      try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (_) {
        return reply(res, 400, { message: 'Invalid request.' });
      }
      if (input?.website) return reply(res, 200, { ok: true }); // honeypot: bots fill every field
      try { validateFeedback(input); } catch (err) { return reply(res, 400, { message: err.message }); }
      if (!allowed(ip)) return reply(res, 429, { message: 'Too many reports from here. Try again in an hour.', url: fallbackUrl });
      try {
        reply(res, 201, { ok: true, ...(await submit(input)) });
      } catch (err) {
        console.warn(`  ⚠  Feedback could not be filed: ${err.message}`);
        reply(res, 502, { message: 'GitHub did not accept the report. Try again, or open an issue on GitHub.', url: fallbackUrl });
      }
    });
  };
}

module.exports = { createFeedbackHandler, validateFeedback, imageExtension };
