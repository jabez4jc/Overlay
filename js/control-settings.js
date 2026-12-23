/**
 * control-settings.js — the Settings panel of the control page: overlay styles,
 * layout, text effects, logo and output options, and how they are saved.
 */

const MODE_DEPENDENT_SETTING_KEYS = [
  'style', 'accentColor', 'ltBgColor', 'ltBgOpacity', 'ltWidth', 'ltOffsetX', 'ltOffsetY',
  'ltMinHeight',
  'lowerThirdDirection',
  'ltTextLeftPadding', 'line2AutoLines', 'line2Multiline', 'line2MaxLines', 'position', 'font', 'line1Font',
  'line2Font', 'textAlign', 'textEffects'
];

const FONT_WEIGHT_LABELS = {
  100: 'Thin',
  200: 'Extra Light',
  300: 'Light',
  400: 'Regular',
  500: 'Medium',
  600: 'Semi Bold',
  700: 'Bold',
  800: 'Extra Bold',
  900: 'Black',
};

const FALLBACK_FONT_WEIGHTS = [400, 700];

const LOGO_MAX_PX = 1200;

const MAX_LOGO_CHARS = 5.5 * 1024 * 1024; // about 4 MB as a file
const OVERLAY_MODES = ['bible', 'speaker', 'custom']; // the tabs with a lower-third style of their own

// [name in the saved settings, id of the field]
const SESSION_FIELDS = [
  ['animation', 'transition-select'], ['outputRes', 'output-res'], ['showSessionWatermark', 'show-session-watermark'],
  ['lowerThirdLogoEnabled', 'lower-third-logo-enabled'], ['logoPosition', 'logo-position'], ['logoSize', 'logo-size'],
  ['outputLogoEnabled', 'output-logo-enabled'], ['outputLogoPosition', 'output-logo-position'], ['outputLogoSize', 'output-logo-size'],
];
const STYLE_FIELDS = [
  ['style', 'style-select'], ['accentColor', 'accent-color'], ['ltBgColor', 'lt-bg-color'], ['ltBgOpacity', 'lt-bg-opacity'],
  ['ltWidth', 'lt-width'], ['ltOffsetX', 'lt-offset-x'], ['ltOffsetY', 'lt-offset-y'], ['ltMinHeight', 'lt-min-height'],
  ['lowerThirdDirection', 'lt-bg-direction'], ['ltTextLeftPadding', 'lt-text-left-padding'], ['line2AutoLines', 'line2-auto-lines'],
  ['line2Multiline', 'line2-multiline'], ['line2MaxLines', 'line2-max-lines'], ['position', 'position-select'],
  ['line1Font', 'line1-font-select'], ['line2Font', 'line2-font-select'],
];
const TEXT_EFFECT_FIELDS = [ // the ids start with "line1-" or "line2-"
  ['fontWeight', 'font-weight'], ['italic', 'italic'], ['fontScale', 'font-scale'], ['useCustomColor', 'custom-color'], ['fontColor', 'font-color'],
  ['shadowEnabled', 'shadow-enabled'], ['shadowColor', 'shadow-color'], ['shadowAngle', 'shadow-angle'], ['shadowDepth', 'shadow-depth'],
  ['shadowBlur', 'shadow-blur'], ['shadowOpacity', 'shadow-opacity'],
  ['strokeEnabled', 'stroke-enabled'], ['strokeColor', 'stroke-color'], ['strokeWidth', 'stroke-width'],
];
// Picking one of these colours also switches on the option it belongs to.
const COLOR_SWITCHES = {
  'line1-font-color': 'line1-custom-color',
  'line2-font-color': 'line2-custom-color',
  'ticker-text-color-override': 'ticker-force-text-color',
};

let logoDataUrl = null;
let overlayModeSettings = {};        // saved style per overlay tab
let defaultOverlayModeSettings = {}; // the style the page starts with
let styleMode = 'bible';             // the overlay tab whose style the panel shows

// ── Fields ────────────────────────────────────────────────

function readField(id) {
  const field = $(id);
  if (field.type === 'checkbox') return field.checked;
  return field.type === 'range' || field.type === 'number' ? Number(field.value) : field.value;
}

// A value that the field does not know leaves it as it is.
function writeField(id, value) {
  const field = $(id);
  if (value === undefined || value === null) return;
  if (field.type === 'checkbox') field.checked = !!value;
  else if (field.tagName === 'SELECT') {
    if ([...field.options].some((option) => option.value === String(value))) field.value = String(value);
  } else if (field.type !== 'color' || /^#[0-9a-f]{6}$/i.test(value)) field.value = String(value);
}

function checkedValue(name) {
  return document.querySelector(`input[name="${name}"]:checked`)?.value;
}

function icon(name) {
  const template = document.createElement('template');
  template.innerHTML = `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  return template.content.firstChild;
}

function formatRange(input) {
  const { id } = input;
  const value = Number(input.value);
  let text = `${value}px`;
  if (id === 'lt-min-height' && !value) text = 'Automatic';
  else if (id === 'line2-max-lines') text = String(value);
  else if (id === 'lt-width') text = `${value}%`;
  else if (/offset/.test(id)) text = `${value > 0 ? '+' : ''}${value}%`;
  else if (/opacity/.test(id)) text = value.toFixed(2);
  else if (/scale/.test(id)) text = `${value}×`;
  else if (/angle/.test(id)) text = `${value}°`;
  $(`${id}-val`).textContent = text;
  input.setAttribute('aria-valuetext', text);
}

// ── Fonts ─────────────────────────────────────────────────

function populateFonts() {
  const line1Sel = document.getElementById('line1-font-select');
  const line2Sel = document.getElementById('line2-font-select');
  populateFontSelect(line1Sel, "'Cinzel', serif");
  populateFontSelect(line2Sel, "'Cinzel', serif");
  populateFontWeightSelect('line1', DEFAULT_TEXT_EFFECTS.line1.fontWeight);
  populateFontWeightSelect('line2', DEFAULT_TEXT_EFFECTS.line2.fontWeight);
}

function populateFontSelect(sel, defaultValue) {
  if (!sel) return;
  sel.innerHTML = '';
  let lastGroup = '';
  FONT_OPTIONS.forEach(f => {
    if (f.group !== lastGroup) {
      const grp = document.createElement('optgroup');
      grp.label = f.group;
      sel.appendChild(grp);
      lastGroup = f.group;
    }
    const opt = document.createElement('option');
    opt.value       = f.value;
    opt.textContent = f.label;
    sel.lastElementChild.appendChild(opt);
  });
  sel.value = defaultValue;
}

function getFontOptionByValue(value) {
  return FONT_OPTIONS.find(f => f.value === value) || null;
}

function getSupportedWeightsForFont(fontValue) {
  const match = getFontOptionByValue(fontValue);
  const list = Array.isArray(match?.weights) && match.weights.length
    ? match.weights
    : FALLBACK_FONT_WEIGHTS;
  return Array.from(new Set(list.map(v => parseInt(v, 10)).filter(v => Number.isFinite(v))))
    .sort((a, b) => a - b);
}

function populateFontWeightSelect(lineKey, preferredWeight) {
  const fontSel = document.getElementById(`${lineKey}-font-select`);
  const weightSel = document.getElementById(`${lineKey}-font-weight`);
  if (!fontSel || !weightSel) return;

  const weights = getSupportedWeightsForFont(fontSel.value);
  const desired = parseInt(preferredWeight ?? weightSel.value, 10);
  let nextWeight = weights[0] || 400;
  if (Number.isFinite(desired) && weights.includes(desired)) {
    nextWeight = desired;
  } else if (Number.isFinite(desired) && weights.length) {
    nextWeight = weights.reduce((best, cur) => {
      return Math.abs(cur - desired) < Math.abs(best - desired) ? cur : best;
    }, weights[0]);
  }

  weightSel.innerHTML = '';
  weights.forEach(w => {
    const opt = document.createElement('option');
    opt.value = String(w);
    opt.textContent = `${FONT_WEIGHT_LABELS[w] || 'Weight'} (${w})`;
    if (w === nextWeight) opt.selected = true;
    weightSel.appendChild(opt);
  });
}

// ── Reading the panel ─────────────────────────────────────

function isOverlayMode(mode) {
  return OVERLAY_MODES.includes(mode);
}

// Ticker, Media and Lyrics have no style of their own: the panel keeps showing the last one.
function getOverlayStyleModeForEditing() {
  return isOverlayMode(currentMode) ? currentMode : styleMode;
}

function pickModeDependentSettings(settings) {
  return cloneJson(Object.fromEntries(MODE_DEPENDENT_SETTING_KEYS.map((key) => [key, settings[key]])));
}

function readTextEffects(line) {
  const effects = Object.fromEntries(TEXT_EFFECT_FIELDS.map(([key, id]) => [key, readField(`${line}-${id}`)]));
  effects.fontWeight = Number(effects.fontWeight);
  return effects;
}

function getSettings() {
  const settings = {};
  [...SESSION_FIELDS, ...STYLE_FIELDS].forEach(([key, id]) => { settings[key] = readField(id); });
  const chroma = checkedValue('chroma') || '#0000FF';
  return {
    ...settings,
    chroma: chroma === 'custom' ? $('custom-chroma-color').value : chroma,
    font: settings.line1Font, // older presets and outputs read this name
    textAlign: checkedValue('textAlign') || 'left',
    textEffects: { line1: readTextEffects('line1'), line2: readTextEffects('line2') },
    logoDataUrl,
    customTemplate: { enabled: false, html: '', css: '' },
    includeTickerInAtemPng: false,
  };
}

function buildSessionSettingsSnapshot(settings = getSettings()) {
  return {
    version: 1,
    overlayModeSettings: cloneJson({ ...overlayModeSettings, [getOverlayStyleModeForEditing()]: pickModeDependentSettings(settings) }),
    presets: { overlay: cloneJson(overlayPresets), ticker: cloneJson(tickerPresets) },
    savedAt: Date.now(),
  };
}

// ── Filling the panel ─────────────────────────────────────

function showModeStyle(mode) {
  const saved = { ...defaultOverlayModeSettings, ...overlayModeSettings[mode] };
  if (saved.style === 'inline-glass') saved.style = 'inline-duo'; // the two were merged
  saved.line2AutoLines ??= mode === 'bible';
  STYLE_FIELDS.forEach(([key, id]) => writeField(id, saved[key]));
  document.querySelectorAll('input[name="textAlign"]').forEach((radio) => {
    if (radio.value === saved.textAlign) radio.checked = true;
  });
  ['line1', 'line2'].forEach((line) => {
    const effects = saved.textEffects?.[line] || {};
    populateFontWeightSelect(line, effects.fontWeight ?? DEFAULT_TEXT_EFFECTS[line].fontWeight);
    const all = {
      ...DEFAULT_TEXT_EFFECTS[line],
      useCustomColor: false,
      ...effects,
      // Styles saved before these switches existed had their effects always on.
      shadowEnabled: effects.shadowEnabled ?? true,
      strokeEnabled: effects.strokeEnabled ?? effects.strokeWidth > 0,
    };
    TEXT_EFFECT_FIELDS.filter(([key]) => key !== 'fontWeight').forEach(([key, id]) => writeField(`${line}-${id}`, all[key]));
  });
  styleMode = mode;
  refreshSettingsPanel();
}

// Puts saved settings into the page. A logo of `undefined` keeps the current one, `null` removes it.
function applySettings(settings, modes) {
  if (settings.chroma) {
    const radios = [...document.querySelectorAll('input[name="chroma"]')];
    const known = radios.find((radio) => radio.value.toLowerCase() === settings.chroma.toLowerCase());
    (known || radios.find((radio) => radio.value === 'custom')).checked = true;
    if (!known) writeField('custom-chroma-color', settings.chroma);
  }
  SESSION_FIELDS.forEach(([key, id]) => writeField(id, settings[key]));
  if (settings.logoDataUrl !== undefined && settings.logoDataUrl !== logoDataUrl) {
    showLogo(settings.logoDataUrl);
    trimSavedLogo();
  }
  const ownStyle = settings.style ? pickModeDependentSettings(settings) : null;
  OVERLAY_MODES.forEach((mode) => {
    overlayModeSettings[mode] = cloneJson(modes?.[mode] || overlayModeSettings[mode] || ownStyle || defaultOverlayModeSettings);
  });
  showModeStyle(getOverlayStyleModeForEditing());
}

// Everything in the panel that follows from the values of its fields.
function refreshSettingsPanel() {
  document.querySelectorAll('.app-main input[type="range"]').forEach(formatRange);
  $('chroma-transparent-note').hidden = checkedValue('chroma') !== 'transparent';
  const automatic = $('line2-auto-lines').checked;
  $('line2-multiline').disabled = automatic;
  $('line2-max-lines').disabled = automatic || !$('line2-multiline').checked;
  const directional = DIRECTIONAL_LOWER_THIRD_STYLES.has($('style-select').value);
  $('lt-bg-direction').disabled = !directional;
  $('lt-bg-direction-help').textContent = directional ? '' : 'This style looks the same in both directions.';
  ['line1', 'line2'].forEach((line) => ['stroke', 'shadow'].forEach((effect) => {
    $(`${line}-${effect}-section`).querySelector('.effect-body').hidden = !$(`${line}-${effect}-enabled`).checked;
  }));
  syncOverlayStylePicker();
}

// ── Saving ────────────────────────────────────────────────

function persistSettings(settings = getSettings()) {
  overlayModeSettings[getOverlayStyleModeForEditing()] = pickModeDependentSettings(settings);
  const own = Object.fromEntries(Object.entries(settings).filter(([key]) => key !== 'logoDataUrl' && !MODE_DEPENDENT_SETTING_KEYS.includes(key)));
  writeLocal(`overlayModeSettings-${SESSION_ID}`, JSON.stringify(overlayModeSettings));
  writeLocal(`overlaySettings-${SESSION_ID}`, JSON.stringify(own));
  if (readLocal(`overlayLogo-${SESSION_ID}`) !== (settings.logoDataUrl || '')) writeLocal(`overlayLogo-${SESSION_ID}`, settings.logoDataUrl || '');
}

function loadSettings() {
  defaultOverlayModeSettings = pickModeDependentSettings(getSettings());
  delete defaultOverlayModeSettings.line2AutoLines; // on for Bible verses only, see showModeStyle
  const saved = parseJson(readLocal(`overlaySettings-${SESSION_ID}`)) || {};
  const modes = parseJson(readLocal(`overlayModeSettings-${SESSION_ID}`));
  applySettings({ ...saved, logoDataUrl: readLocal(`overlayLogo-${SESSION_ID}`) || null }, modes);
}

function onSettingsChange() {
  refreshSettingsPanel();
  updatePreview();
  const settings = getSettings();
  persistSettings(settings);
  sendSettings(settings);
  renderAir();
}

function initSettingsPanel() {
  document.addEventListener('input', (event) => {
    const box = COLOR_SWITCHES[event.target.id];
    if (box) $(box).checked = true;
    if (event.target.id === 'custom-chroma-color') document.querySelector('input[name="chroma"][value="custom"]').checked = true;
  }, true);
  const panel = $('settings-panel');
  // Preview follows a slider or colour while it moves; the outputs get the final value.
  panel.addEventListener('input', (event) => {
    if (!event.target.matches('input[type="range"], input[type="color"]')) return;
    refreshSettingsPanel();
    updatePreview();
  });
  panel.addEventListener('change', ({ target }) => {
    if (target.id === 'logo-file') return;
    const [, line, part] = target.id.match(/^(line[12])-(font-select|stroke-enabled)$/) || [];
    if (part === 'font-select') populateFontWeightSelect(line);
    if (part === 'stroke-enabled' && target.checked && !Number($(`${line}-stroke-width`).value)) $(`${line}-stroke-width`).value = '1';
    onSettingsChange();
  });
  initOverlayStylePicker();
}

function toggleSettingsPanel(open = $('settings-panel').hidden) {
  const panel = $('settings-panel');
  if (open === !panel.hidden) return;
  if (open) panel.focusBefore = keyboardFocus();
  else if (panel.contains(document.activeElement)) {
    document.activeElement.blur();
    panel.focusBefore?.focus();
  }
  panel.hidden = !open;
  $('main-content').classList.toggle('settings-open', open);
  $('btn-settings-toggle').setAttribute('aria-expanded', String(open));
  if (open) {
    $('settings-title').focus({ preventScroll: true });
    if (innerWidth < 1280) scrollTo({ top: 0 });
    drawStyleThumbs();
  }
}

function switchTextEffectsLine(line) {
  ['line1', 'line2'].forEach((key) => {
    const active = key === line;
    const tab = $(`textfx-tab-${key}`);
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    $(`textfx-card-${key}`).hidden = !active;
  });
}

// ── Logo ──────────────────────────────────────────────────

function showLogo(dataUrl, name = '') {
  logoDataUrl = dataUrl || null;
  $('logo-name').textContent = logoDataUrl ? name || 'Logo loaded' : 'No logo selected';
  $('logo-clear').hidden = !logoDataUrl;
  $('logo-controls').hidden = !logoDataUrl;
  if (logoDataUrl) $('logo-preview').src = logoDataUrl;
  else $('logo-preview').removeAttribute('src');
}

async function onLogoChange() {
  const input = $('logo-file');
  const file = input.files[0];
  input.value = ''; // so that choosing the same file again works
  if (!file) return;
  try {
    const dataUrl = await prepareLogo(await readFileAsDataUrl(file));
    if (dataUrl.length > MAX_LOGO_CHARS) throw new Error('too large');
    showLogo(dataUrl, file.name);
    onSettingsChange();
  } catch (err) {
    $('logo-name').textContent = err.message === 'too large'
      ? 'That logo is too large. Use a file under 4 MB.'
      : 'That file is not an image this browser can show.';
  }
}

function clearLogo(clickEvent) {
  showLogo(null);
  onSettingsChange();
  passFocus($('logo-file'), clickEvent);
}

// Logos saved before their margins were cropped.
async function trimSavedLogo() {
  const before = logoDataUrl;
  const trimmed = before && await prepareLogo(before).catch(() => before);
  if (!trimmed || trimmed === before || logoDataUrl !== before) return;
  showLogo(trimmed);
  onSettingsChange();
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// Crops see-through margins, so the logo size is the size of the artwork, and limits the resolution.
async function prepareLogo(dataUrl) {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  if (/^data:image\/svg/i.test(dataUrl)) return dataUrl;
  const { naturalWidth: width, naturalHeight: height } = img;
  const source = document.createElement('canvas');
  source.width = width;
  source.height = height;
  const context = source.getContext('2d', { willReadFrequently: true });
  context.drawImage(img, 0, 0);
  const isJpeg = /^data:image\/jpe?g/i.test(dataUrl);
  let [left, top, right, bottom] = isJpeg ? [0, 0, width - 1, height - 1] : [width, height, -1, -1];
  if (!isJpeg) {
    const { data } = context.getImageData(0, 0, width, height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] <= 8) continue; // ignore near-invisible specks
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
        bottom = y;
      }
    }
    if (right < 0) return dataUrl; // fully transparent: leave it
  }
  const cropWidth = right - left + 1;
  const cropHeight = bottom - top + 1;
  const scale = Math.min(1, LOGO_MAX_PX / Math.max(cropWidth, cropHeight));
  if (cropWidth === width && cropHeight === height && scale === 1) return dataUrl;
  const result = document.createElement('canvas');
  result.width = Math.max(1, Math.round(cropWidth * scale));
  result.height = Math.max(1, Math.round(cropHeight * scale));
  const resultContext = result.getContext('2d');
  resultContext.imageSmoothingQuality = 'high';
  resultContext.drawImage(source, left, top, cropWidth, cropHeight, 0, 0, result.width, result.height);
  return isJpeg ? result.toDataURL('image/jpeg', 0.92) : result.toDataURL('image/png');
}
