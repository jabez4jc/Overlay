/**
 * control-bible.js — the Bible tab of the control page: books, languages and
 * verse numbers. The control-*.js files share one scope with control.js, which
 * starts the page.
 */

const INDIC_LANG_CODES = new Set(['hi', 'ta', 'te', 'ml', 'kn']);

const LANGUAGE_DEFAULT_FONT = {
  en: "'Cinzel', serif",
  hi: "'Noto Sans Devanagari', sans-serif",
  ta: "'Noto Sans Tamil', sans-serif",
  te: "'Noto Sans Telugu', sans-serif",
  ml: "'Noto Sans Malayalam', sans-serif",
  kn: "'Noto Sans Kannada', sans-serif",
};

let referenceLanguage = 'en'; // the language that fonts and book names were last set for

// ── Lists ─────────────────────────────────────────────────

function populateBooks() {
  const otGroup = document.getElementById('optgroup-ot');
  const ntGroup = document.getElementById('optgroup-nt');
  BIBLE_BOOKS.forEach(b => {
    const opt = document.createElement('option');
    opt.value        = b.name;
    opt.dataset.abbr = b.abbr;
    opt.dataset.enName = b.name;
    opt.textContent  = b.name;
    (b.testament === 'OT' ? otGroup : ntGroup).appendChild(opt);
  });
  const bookEl = document.getElementById('book');
  bookEl.value = 'John';
  populateChapters('John', 3);
  document.getElementById('verse-ref').value = '16-18';
  updateBookOptionLabels();
}

function populateReferenceLanguages() {
  const sel = document.getElementById('reference-language');
  if (!sel) return;
  sel.innerHTML = '';
  REFERENCE_LANGUAGES.forEach(lang => {
    const opt = document.createElement('option');
    opt.value = lang.value;
    opt.textContent = lang.label;
    sel.appendChild(opt);
  });
  sel.value = 'en';
}

function populateChapters(bookName, selectedChapter) {
  const book      = BIBLE_BOOKS.find(b => b.name === bookName);
  const chapterEl = document.getElementById('chapter');
  const prev      = selectedChapter || parseInt(chapterEl.value) || 1;
  chapterEl.innerHTML = '';

  const max = book ? book.maxChapters : 1;
  for (let i = 1; i <= max; i++) {
    const opt = document.createElement('option');
    opt.value = i;
    opt.textContent = i;
    chapterEl.appendChild(opt);
  }
  chapterEl.value = Math.min(Math.max(prev, 1), max);
}

function populateTranslations() {
  const select = $('translation');
  select.replaceChildren(new Option('None (hide translation)', 'NONE'));
  REFERENCE_LANGUAGES.forEach(({ value: lang, label }) => {
    const list = TRANSLATIONS.filter((t) => (t.lang || 'en') === lang);
    for (const [title, hasText] of [['verse text available', true], ['name only', false]]) {
      const group = document.createElement('optgroup');
      group.label = `${label}: ${title}`;
      list.filter((t) => (verseProviders(t.abbr).length > 0) === hasText)
        .forEach((t) => group.appendChild(new Option(`${t.abbr} — ${t.name}`, t.abbr)));
      if (group.children.length) select.appendChild(group);
    }
  });
}

// ── Reference language ────────────────────────────────────

function getReferenceLanguage() {
  return document.getElementById('reference-language')?.value || 'en';
}

function isIndicLanguage(lang) {
  return INDIC_LANG_CODES.has(String(lang || '').toLowerCase());
}

function isIndicLanguagePairMismatch(referenceLang, translationLang) {
  const ref = String(referenceLang || 'en').toLowerCase();
  const tr = String(translationLang || 'en').toLowerCase();
  const refIndic = isIndicLanguage(ref);
  const trIndic = isIndicLanguage(tr);
  if (!refIndic && !trIndic) return false;
  if (refIndic !== trIndic) return true;
  return refIndic && trIndic && ref !== tr;
}

function getSelectedTranslationMeta() {
  const transAbbr = document.getElementById('translation')?.value || 'NONE';
  return {
    abbr: transAbbr,
    meta: TRANSLATIONS.find(t => t.abbr === transAbbr) || null,
  };
}

function getLocalizedBookName(bookName, langCode) {
  if (!bookName || !langCode || langCode === 'en') return bookName;
  return BOOK_NAME_I18N?.[langCode]?.[bookName] || bookName;
}

function formatReferenceBookName(bookName, langCode, hideEnglishName = false) {
  if (!bookName) return '';
  if (!langCode || langCode === 'en') return bookName;
  const local = getLocalizedBookName(bookName, langCode);
  if (!local || local === bookName) return bookName;
  return hideEnglishName ? local : `${local} (${bookName})`;
}

function updateBookOptionLabels() {
  const lang = getReferenceLanguage();
  const hideEnglish = shouldHideEnglishBookName();
  const sel = document.getElementById('book');
  if (!sel) return;
  Array.from(sel.options).forEach(opt => {
    const enName = opt.dataset.enName || opt.value;
    if (lang === 'en') {
      opt.textContent = enName;
      return;
    }
    const local = getLocalizedBookName(enName, lang);
    if (!local || local === enName) {
      opt.textContent = enName;
      return;
    }
    opt.textContent = hideEnglish ? local : `${local} (${enName})`;
  });
}

function shouldHideEnglishBookName() {
  return getReferenceLanguage() !== 'en' && $('hide-english-book-name').checked;
}

function languageName(code) {
  return (REFERENCE_LANGUAGES.find((lang) => lang.value === code)?.label || 'English').split(' (')[0];
}

function setReferenceLanguage(lang) {
  $('reference-language').value = lang;
  if (lang !== referenceLanguage && getOverlayStyleModeForEditing() === 'bible') {
    // A line follows the language only while it still has the font of the previous one:
    // a font that somebody chose stays.
    ['line1', 'line2'].forEach((line) => {
      const font = $(`${line}-font-select`);
      if (font.value !== LANGUAGE_DEFAULT_FONT[referenceLanguage]) return;
      font.value = LANGUAGE_DEFAULT_FONT[lang];
      populateFontWeightSelect(line);
    });
  }
  referenceLanguage = lang;
  updateBookOptionLabels();
}

function setBibleGuardrailMessage(text) {
  $('bible-guardrail').textContent = text;
  $('bible-guardrail').hidden = !text;
}

// Why the verse text cannot go with this reference ('' = it can).
function verseTextBlocker() {
  const { abbr, meta } = getSelectedTranslationMeta();
  const lang = getReferenceLanguage();
  if (!isIndicLanguagePairMismatch(lang, meta?.lang)) return '';
  const name = languageName(lang);
  return meta
    ? `${abbr} is not a ${name} translation. Choose a ${name} one to show verse text on line 2.`
    : `Choose a ${name} translation to show verse text on line 2.`;
}

// ── Verse numbers ─────────────────────────────────────────

function chapterVerseCount() {
  const book = BIBLE_BOOKS.find((b) => b.name === $('book').value);
  return book?.verses?.[Number($('chapter').value) - 1] || 999;
}

function parseVerseRef(raw) {
  // Separators at the end belong to a reference that is still being typed.
  const text = raw.trim().replace(/[–—]/g, '-').replace(/[-,.\s]+$/, '');
  if (!text) return { tokens: [], error: null };
  const fail = (error) => ({ tokens: [], error });
  const tokens = [];
  for (const part of text.split(',').map((s) => s.trim()).filter(Boolean)) {
    if (/[:.]/.test(part)) return fail('Enter only the verse, such as 16. The chapter has its own field.');
    const ends = part.split('-').map((s) => s.trim());
    if (ends.length > 2 || !ends.every((s) => /^\d+[a-z]?$/i.test(s))) {
      return fail(`“${part}” is not a verse. Use numbers such as 16 or 16-18.`);
    }
    const [from, to = from] = ends.map((s) => parseInt(s, 10));
    if (!from || !to) return fail('Verses start at 1.');
    if (from > to) return fail(`Write the range from low to high: ${to}-${from}.`);
    tokens.push(ends.length === 2 ? { type: 'range', from, to } : { type: 'single', v: from });
  }
  return { tokens, error: null };
}

// Drops verses that the chapter does not have.
function sanitiseTokens(tokens, maxVerse) {
  const valid = [];
  let clipped = false;
  for (const token of tokens) {
    const first = token.type === 'single' ? token.v : token.from;
    if (first > maxVerse) clipped = true;
    else if (token.to > maxVerse) {
      valid.push({ ...token, to: maxVerse });
      clipped = true;
    } else valid.push(token);
  }
  return { valid, clipped };
}

function validateVerseInput() {
  const { tokens, error } = parseVerseRef($('verse-ref').value);
  const count = chapterVerseCount();
  const { valid, clipped } = sanitiseTokens(tokens, count);
  const place = `${$('book').value} ${$('chapter').value}`;
  const has = `${place} has ${count} ${count === 1 ? 'verse' : 'verses'}`;
  let state = '';
  let message = '';
  if (error) [state, message] = ['invalid', error];
  else if (clipped && !valid.length) [state, message] = ['invalid', `${has}.`];
  else if (clipped) [state, message] = ['warning', `${has}, so only those are shown.`];
  else if (tokens.length) [state, message] = ['valid', `${has}.`];
  const el = $('verse-validation');
  if (el.textContent !== message) el.textContent = message;
  el.className = `verse-validation ${state}`.trim();
  $('verse-ref').setAttribute('aria-invalid', String(state === 'invalid'));
  return state !== 'invalid';
}

function sortVerses(tokens) {
  const ranges = [];
  [...new Set(expandVerseTokens(tokens))].sort((a, b) => a - b).forEach((verse) => {
    const last = ranges.at(-1);
    if (last?.to === verse - 1) last.to = verse;
    else ranges.push({ type: 'range', from: verse, to: verse });
  });
  return ranges.map((range) => (range.from === range.to ? { type: 'single', v: range.from } : range));
}

function expandVerseTokens(tokens) {
  const verses = [];
  for (const tok of tokens) {
    if (tok.type === 'single') verses.push(tok.v);
    else for (let i = tok.from; i <= tok.to; i++) verses.push(i);
  }
  return verses;
}

function selectedVerseTokens() {
  const { valid } = sanitiseTokens(parseVerseRef($('verse-ref').value).tokens, chapterVerseCount());
  return $('reorder-verses').checked ? sortVerses(valid) : valid;
}

function formatVerses(tokens, dash) {
  return tokens.map((t) => (t.type === 'single' ? String(t.v) : `${t.from}${dash}${t.to}`)).join(', ');
}

// ── What the tab puts on air ──────────────────────────────

function isShowingVerseText() {
  return !!verseText && $('include-verse-text').checked;
}

function buildBibleData() {
  const { abbr, meta } = getSelectedTranslationMeta();
  const hideName = $('hide-translation-line2').checked;
  const spaced = $('verse-format-style').value === 'spaced';
  const verses = formatVerses(selectedVerseTokens(), spaced ? ' - ' : '–');
  let line1 = `${formatReferenceBookName($('book').value, getReferenceLanguage(), shouldHideEnglishBookName())} ${$('chapter').value}`;
  if (verses) line1 += `${spaced ? ' : ' : ':'}${verses}`;
  if (abbr === 'NONE') return { type: 'bible', line1, line2: isShowingVerseText() ? verseText : '' };
  // Verse text always names the Bible it is from.
  if (isShowingVerseText()) return { type: 'bible', line1: `${line1} (${abbr})`, line2: verseText };
  if (!hideName) return { type: 'bible', line1, line2: meta?.name || abbr };
  return { type: 'bible', line1: $('append-translation-abbr-line1').checked ? `${line1} (${abbr})` : line1, line2: '' };
}

// Options that change nothing at the moment are disabled; they keep their setting.
function syncBibleLineOptions() {
  const blocker = verseTextBlocker();
  const include = $('include-verse-text');
  include.disabled = !verseText || !!blocker;
  if (include.disabled) include.checked = false;
  setBibleGuardrailMessage(blocker);
  $('append-translation-abbr-line1').disabled = $('translation').value === 'NONE'
    || !$('hide-translation-line2').checked || isShowingVerseText();
  $('hide-translation-line2').disabled = $('translation').value === 'NONE' || isShowingVerseText();
  $('hide-english-book-name').disabled = getReferenceLanguage() === 'en';
}

// ── Changes on the tab ────────────────────────────────────

function onBookChange() {
  populateChapters($('book').value, 1);
  $('verse-ref').value = '';
  onBibleChange();
}

function onBibleChange() {
  const { meta } = getSelectedTranslationMeta();
  if (isIndicLanguage(meta?.lang)) setReferenceLanguage(meta.lang);
  validateVerseInput();
  clearVerseText();
  updatePreview();
}

function onReferenceLanguageChange() {
  const { abbr, meta } = getSelectedTranslationMeta();
  const chosen = getReferenceLanguage();
  const forced = isIndicLanguage(meta?.lang) && meta.lang !== chosen;
  setReferenceLanguage(forced ? meta.lang : chosen);
  updatePreview();
  if (forced) {
    const name = languageName(meta.lang);
    setBibleGuardrailMessage(`${abbr} is a ${name} translation, so the reference stays in ${name}. Choose another translation first.`);
  }
}

function onBibleLineOptionsChange() {
  updateBookOptionLabels();
  updatePreview();
}
