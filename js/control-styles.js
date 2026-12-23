/**
 * control-styles.js — the gallery of overlay styles in the Settings panel.
 */

const OVERLAY_STYLE_OPTIONS = [
  ['classic', 'Broadcast bar'],
  ['accent', 'Accent line'],
  ['minimal', 'Minimal'],
  ['outline', 'Outline'],
  ['gradient', 'Gradient fade'],
  ['scripture', 'Scripture wrap'],
  ['scripture-panel', 'Scripture panel'],
  ['solid', 'Accent fill'],
  ['split', 'Split lines'],
  ['frosted', 'Frosted glass'],
  ['inline-duo', 'Inline duo'],
  ['inline-chip', 'Inline chip'],
];

const styleStages = new Map();
let styleThumbsKey = '';

function initOverlayStylePicker() {
  const picker = $('overlay-style-picker');
  OVERLAY_STYLE_OPTIONS.forEach(([style, label]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'overlay-style-card';
    button.dataset.style = style;
    button.setAttribute('role', 'radio');
    const thumb = document.createElement('span');
    thumb.className = 'style-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'overlay-style-name';
    name.append(icon('check'), label);
    button.append(thumb, name);
    button.addEventListener('click', () => selectOverlayStyle(style));
    picker.appendChild(button);
    styleStages.set(style, createStage(thumb));
  });
  picker.addEventListener('keydown', (event) => {
    const cards = [...picker.children];
    const at = cards.indexOf(event.target);
    if (at < 0) return;
    const columns = cards.filter((card) => card.offsetTop === cards[0].offsetTop).length;
    const steps = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns, Home: -at, End: cards.length - 1 - at };
    if (!(event.key in steps)) return;
    event.preventDefault();
    const next = cards[at + steps[event.key]];
    if (next) selectOverlayStyle(next.dataset.style, { focus: true });
  });
  $('settings-style').addEventListener('toggle', drawStyleThumbs);
}

function syncOverlayStylePicker() {
  const selected = $('style-select').value;
  [...$('overlay-style-picker').children].forEach((card) => {
    const active = card.dataset.style === selected;
    card.classList.toggle('selected', active);
    card.setAttribute('aria-checked', String(active));
    card.tabIndex = active ? 0 : -1;
  });
  drawStyleThumbs();
}

function selectOverlayStyle(style, { focus = false } = {}) {
  if ($('style-select').value !== style) {
    $('style-select').value = style;
    onSettingsChange();
  }
  if (focus) $('overlay-style-picker').querySelector(`[data-style="${style}"]`).focus();
}

// The thumbnails are real lower thirds in the colours and fonts of the session.
function drawStyleThumbs() {
  if (!$('overlay-style-picker').offsetWidth) return; // text can only be measured while it is visible
  const settings = getSettings();
  const { accentColor, ltBgColor, ltBgOpacity, lowerThirdDirection, line1Font, line2Font } = settings;
  const key = JSON.stringify([accentColor, ltBgColor, ltBgOpacity, lowerThirdDirection, line1Font, line2Font]);
  if (key === styleThumbsKey) return;
  styleThumbsKey = key;
  const plain = { shadowEnabled: false, strokeEnabled: false };
  styleStages.forEach((stage, style) => {
    const scripture = SCRIPTURE_LOWER_THIRD_STYLES.has(style);
    renderStage(stage, {
      size: { width: 480, height: 132 },
      settings: {
        ...settings, style, chroma: 'transparent', position: 'lower', textAlign: 'left', logoDataUrl: null, outputLogoEnabled: false,
        ltWidth: 100, ltOffsetX: 0, ltOffsetY: 0, ltMinHeight: 0, ltTextLeftPadding: 28,
        line2AutoLines: scripture, line2Multiline: false,
        textEffects: { line1: { ...DEFAULT_TEXT_EFFECTS.line1, ...plain }, line2: { ...DEFAULT_TEXT_EFFECTS.line2, ...plain } },
      },
      overlay: scripture
        ? { type: 'bible', line1: 'John 3:16', line2: 'For God so loved the world, that he gave his only begotten Son' }
        : { type: 'speaker', line1: 'Title', line2: 'Subtitle' },
    });
  });
}
