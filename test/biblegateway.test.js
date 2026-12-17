'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { parseBibleGatewayPassage } = require('../lib/biblegateway');

// Markup as BibleGateway serves it (trimmed): heading, chapter number, verse numbers,
// cross-reference and footnote markers, small caps, and poetry lines.
const page = (body, summary = 'Heading - summary text') => `<html><head>
<meta property="og:description" content="${summary}"></head><body>
<div class="passage-content">${body}
<div class="footnotes"><ol><li>Psalm 23:1 Or a song.</li></ol></div>
<div class="crossrefs"><ol><li>John 3:1 : Jn 7:50</li></ol></div></div></body></html>`;

test('BibleGateway: verse text only, without headings, numbers or note markers', () => {
  const r = parseBibleGatewayPassage(page(`
<h3><span id="en-NIV-26122" class="text John-3-1">Jesus Teaches Nicodemus</span></h3>
<p class="chapter-1"><span class="text John-3-1"><span class="chapternum">3&nbsp;</span>Now there was a Pharisee, a man named Nicodemus<sup class="crossreference" data-cr="#cen">(<a href="#cen">A</a>)</sup> who was a member of the Jewish ruling council.</span></p>`));
  assert.equal(r.passage, 'Now there was a Pharisee, a man named Nicodemus who was a member of the Jewish ruling council.');
});

test('BibleGateway: poetry lines joined with spaces, LORD in capitals, footnotes kept apart', () => {
  const r = parseBibleGatewayPassage(page(`
<h3><span class="text Ps-23-1">Psalm 23<sup class="footnote" data-fn="#fen">[<a href="#fen">a</a>]</sup></span></h3>
<h4><span class="text Ps-23-1">Prayer to the Good Shepherd</span></h4>
<div class="poetry"><p class="line"><span class="text Ps-23-1"><sup class="versenum">1&nbsp;</sup>A psalm of David.</span><br />
<span class="text Ps-23-1">The <span style="font-variant: small-caps" class="small-caps">Lord</span> is my shepherd;</span><br />
<span class="text Ps-23-1">there is nothing I shall lack.</span></p></div>`));
  assert.equal(r.passage, 'A psalm of David. The LORD is my shepherd; there is nothing I shall lack.');
  assert.equal(r.footnotes, 'Psalm 23:1 Or a song.');
});

test('BibleGateway: falls back to the page summary when no verse markup is found', () => {
  assert.equal(parseBibleGatewayPassage(page('<p>No verse spans</p>', 'Summary only')).passage, 'Summary only');
  assert.equal(parseBibleGatewayPassage('<html><body>Not found</body></html>').passage, '');
});
