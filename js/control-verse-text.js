/**
 * control-verse-text.js — looks up the words of the verse on the Bible tab.
 */

const HELLOAO_BASE = 'https://bible.helloao.org/api';
const MAX_VERSE_CACHE = 200;
const DEFAULT_LOOKUP_TRANSLATION = 'NASB'; // for "None", and when an English translation fails
const LOOKUP_TIMEOUT_MS = 25000;
const SUPERSCRIPT_DIGITS = ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹'];

const verseTextCache = {};
let verseText = null;   // the verse text shown on the Bible tab, null when none
let verseLookup = null; // AbortController of the lookup that is running

function setLookupStatus(message, isError = false) {
  $('lookup-status').textContent = message;
  $('lookup-status').classList.toggle('lookup-error', isError);
}

function clearVerseText() {
  verseLookup?.abort();
  verseText = null;
  $('verse-text-box').hidden = true;
  $('verse-text-empty').hidden = false;
  setLookupStatus('');
}

function displayVerseText(text, message = '') {
  verseText = text;
  $('verse-text-content').textContent = text;
  $('verse-ref-note').textContent = `No translation is chosen, so this is the ${DEFAULT_LOOKUP_TRANSLATION}.`;
  $('verse-ref-note').hidden = $('translation').value !== 'NONE';
  $('include-verse-text').checked = false;
  $('verse-text-box').hidden = false;
  $('verse-text-empty').hidden = true;
  setLookupStatus(message, !!message);
  updatePreview();
}

async function lookupVerse() {
  const button = $('btn-lookup');
  if (button.getAttribute('aria-disabled') === 'true') return;
  const tokens = selectedVerseTokens();
  if (!validateVerseInput() || !tokens.length) {
    setLookupStatus(tokens.length || $('verse-ref').value.trim() ? 'Fix the verse reference first.' : 'Enter a verse first.', true);
    $('verse-ref').focus();
    return;
  }
  const blocker = verseTextBlocker();
  if (blocker) {
    setLookupStatus(blocker, true);
    return;
  }

  const book = $('book').value;
  const chapter = $('chapter').value;
  const { abbr: requested, meta } = getSelectedTranslationMeta();
  const lang = meta?.lang || 'en';
  const cacheKey = (abbr) => `${book}|${chapter}|${formatVerses(tokens, '-')}|${abbr}`;
  const known = verseTextCache[cacheKey(requested)];
  if (known) {
    displayVerseText(known);
    return;
  }

  // The chosen translation first, then others in the same Indian language, or the NASB for English.
  const others = lang === 'en' ? [DEFAULT_LOOKUP_TRANSLATION] : TRANSLATIONS.filter((t) => t.lang === lang).map((t) => t.abbr);
  const providers = [...new Set([requested, ...others])].flatMap(verseProviders);
  const verses = expandVerseTokens(tokens);
  const numbered = (number, text) => (verses.length > 1 ? `${toSuperscript(number)} ${text}` : text);
  const lookup = verseLookup = new AbortController();
  const timer = setTimeout(() => lookup.abort('timeout'), LOOKUP_TIMEOUT_MS);
  button.setAttribute('aria-disabled', 'true');
  setLookupStatus('Looking up…');
  try {
    for (const { abbr, load } of providers) {
      const text = await load({ book, chapter, verses, tokens, abbr, numbered, signal: lookup.signal }).catch(() => '');
      if (lookup.signal.aborted) break;
      const clean = text.replace(/\s+/g, ' ').trim();
      if (!clean || !hasExpectedScript(clean, lang)) continue;
      pruneCacheIfNeeded(verseTextCache, MAX_VERSE_CACHE);
      const swapped = requested !== 'NONE' && abbr !== requested;
      verseTextCache[cacheKey(swapped ? abbr : requested)] = clean;
      // Select the translation that the words are from, so the label on air is right.
      if (swapped) $('translation').value = abbr;
      displayVerseText(clean, swapped ? `${requested} could not be loaded, so ${abbr} is shown instead.` : '');
      return;
    }
    if (!lookup.signal.aborted || lookup.signal.reason === 'timeout') {
      setLookupStatus('The text could not be loaded. Check the internet connection and try again.', true);
    }
  } finally {
    clearTimeout(timer);
    if (verseLookup === lookup) {
      verseLookup = null;
      button.removeAttribute('aria-disabled');
    }
  }
}

function hasExpectedScript(text, lang) {
  if (!text || !lang || lang === 'en') return true;
  const ranges = {
    hi: /[\u0900-\u097F]/,
    ta: /[\u0B80-\u0BFF]/,
    te: /[\u0C00-\u0C7F]/,
    ml: /[\u0D00-\u0D7F]/,
    kn: /[\u0C80-\u0CFF]/,
  };
  const rx = ranges[lang];
  return rx ? rx.test(text) : true;
}

function pruneCacheIfNeeded(cache, max) {
  const keys = Object.keys(cache);
  if (keys.length >= max) delete cache[keys[0]];  // evict oldest (insertion order)
}

function toSuperscript(number) {
  return String(number).replace(/\d/g, (digit) => SUPERSCRIPT_DIGITS[digit]);
}

// Where the text of a translation can come from, best source first.
function verseProviders(abbr) {
  return [
    (BIBLEGATEWAY_MAP[abbr] || TRANSLATIONS.find((t) => t.abbr === abbr)?.bg) && fetchBibleGatewayText,
    BIBLE_API_MAP[abbr] && fetchBibleApiText,
    HELLOAO_MAP[abbr] && fetchHelloAoText,
    YOUVERSION_MAP[abbr] && fetchYouVersionText,
  ].filter(Boolean).map((load) => ({ abbr, load }));
}

async function fetchVerseJson(url, signal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

// One request per verse, so that every verse can get its number.
async function fetchVersesOneByOne(verses, numbered, signal, url) {
  const parts = [];
  for (const number of verses) {
    const data = await fetchVerseJson(url(number), signal);
    const text = (data?.passage || '').replace(/\s+/g, ' ').trim();
    if (text) parts.push(numbered(number, text));
  }
  return parts.join(' ');
}

function fetchBibleGatewayText({ book, chapter, verses, abbr, numbered, signal }) {
  const query = new URLSearchParams({ book, chapter, version: BIBLEGATEWAY_MAP[abbr] || abbr });
  return fetchVersesOneByOne(verses, numbered, signal, (number) => `/api/verse?${query}&verses=${number}`);
}

function fetchYouVersionText({ book, chapter, verses, abbr, numbered, signal }) {
  const query = new URLSearchParams({ book, book_alias: USFM_CODES[book], chapter, version: YOUVERSION_MAP[abbr] });
  return fetchVersesOneByOne(verses, numbered, signal, (number) => `/api/youversion?${query}&verses=${number}`);
}

async function fetchBibleApiText({ book, chapter, tokens, abbr, numbered, signal }) {
  const reference = encodeURIComponent(`${book} ${chapter}:${formatVerses(tokens, '-').replace(/ /g, '')}`);
  const data = await fetchVerseJson(`https://bible-api.com/${reference}?translation=${BIBLE_API_MAP[abbr]}`, signal);
  return data.verses?.length ? data.verses.map((v) => numbered(v.verse, v.text.trim())).join(' ') : data.text || '';
}

async function fetchHelloAoText({ book, chapter, verses, abbr, numbered, signal }) {
  const data = await fetchVerseJson(`${HELLOAO_BASE}/${HELLOAO_MAP[abbr]}/${USFM_CODES[book]}/${chapter}.json`, signal);
  const texts = {};
  (data?.chapter?.content || []).filter((item) => item.type === 'verse').forEach((verse) => {
    // Pieces are strings or objects such as { text, wordsOfJesus } / { text, poem };
    // footnote markers ({ noteId }) and line breaks carry no text.
    texts[verse.number] = verse.content.map((piece) => (typeof piece === 'string' ? piece : piece?.text || ''))
      .join(' ').replace(/\s+/g, ' ').trim();
  });
  return verses.filter((number) => texts[number]).map((number) => numbered(number, texts[number])).join(' ');
}
