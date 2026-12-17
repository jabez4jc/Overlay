'use strict';

// Reads the verse text from a BibleGateway passage page.
// Each verse segment is a span.text. Section headings (also span.text, inside h1-h6), verse and
// chapter numbers and footnote/cross-reference markers are left out, poetry lines are joined with
// spaces, and small-caps words are uppercased as printed (LORD). The page summary
// (og:description) is only a fallback: it puts the section heading in front of the text.

const cheerio = require('cheerio');

function parseBibleGatewayPassage(html) {
  const $ = cheerio.load(html);

  let footnotes = '';
  $('.footnotes li').each((_, elem) => {
    footnotes += $(elem).text().trim() + ' ';
  });

  const content = $('.passage-content').first();
  content.find('sup.footnote, sup.crossreference, sup.versenum, span.chapternum, .footnotes, .crossrefs').remove();
  content.find('.small-caps').each((_, el) => { $(el).text($(el).text().toUpperCase()); });
  const passage = content.find('span.text')
    .filter((_, el) => !$(el).closest('h1, h2, h3, h4, h5, h6').length)
    .map((_, el) => $(el).text()).get()
    .join(' ')
    .replace(/ /g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
    || ($('meta[property="og:description"]').attr('content') || '').trim();

  return { passage, footnotes: footnotes.trim() };
}

module.exports = { parseBibleGatewayPassage };
