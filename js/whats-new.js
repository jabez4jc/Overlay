'use strict';

// What's New: one entry per deploy that changes something operators notice, newest first.
// The dialog opens on its own for 14 days after an entry's date, until this browser has seen it.
// Add an entry with each such deploy, dated the day it goes live. Plain text only.
// Kinds: new, improved, fixed, removed.
const WHATS_NEW = [
  {
    date: '2026-12-24',
    title: 'A new control page',
    items: [
      ['improved', 'The control page has a new design, in both the dark and the light theme. Preview, Program and the Take to Air and Clear buttons stay in view while you fill in the fields below them. On a phone, the two buttons stay at the bottom of the screen.'],
      ['improved', 'On a wide screen, Settings opens beside Preview and Program, so you see every change while you make it.'],
      ['fixed', 'Reloading or reopening the control page no longer takes your graphic off air. Every control page of the session shows the lower third, ticker or slide that is on air.'],
      ['fixed', 'Preview and Program now match the output: the same fonts, colours, sizes and line breaks. The style pictures in Settings use your own colours and fonts.'],
      ['new', 'Buttons and tabs show their keyboard shortcut, such as B for Bible Reference and Enter for Take to Air. Phones and tablets do not show them.'],
      ['fixed', 'Esc clears the graphic from anywhere on the page, also while you type in a field. Copying text with Ctrl+C or Cmd+C no longer switches to the Custom tab.'],
      ['fixed', 'What you typed stays in place when you switch tabs. Changing the style on one tab no longer changes a graphic from another tab that is on air.'],
      ['improved', 'If something is missing, such as the speaker’s name, or a verse does not exist, Take to Air tells you what to fix.'],
      ['new', 'Undo brings back a preset that you deleted by mistake.'],
    ],
  },
  {
    date: '2026-12-23',
    title: 'NDI® output, 8K, and a new home page',
    items: [
      ['new', 'Choose 8K (7680 × 4320) under Settings, Output, Resolution, and use the same size for the browser source in your video software.'],
      ['fixed', 'Graphics now keep their size in 4K. They used to come out at half the size they are in 1080p. If you enlarged the text to make up for that, set it back to normal.'],
      ['improved', 'The home page has a new design. Start a session or open yours from one box at the top, and find the setup steps for OBS, vMix, Wirecast, ATEM and NDI® in one place. The feedback form is under Help.'],
      ['new', 'The ticker on the home page now scrolls for real. Choose Ticker under the green screen, type your own message and press Take to try it.'],
      ['new', 'Send your graphics to the video network as an NDI® source with a transparent background, so no chroma key is needed. Lower thirds, lyrics, Bible verses, ticker, slides and animations are all included. Install Lyrics Bridge 1.5.0 on Windows or Mac, then turn on NDI® output in its window. NDI® is a registered trademark of Vizrt NDI AB (ndi.video).'],
      ['improved', 'The Lyrics Bridge window now has a separate section for Overlay, the lyrics app, the ATEM and NDI® output, each with its own status and Save button.'],
    ],
  },
  {
    date: '2026-12-22',
    title: 'Get in touch',
    items: [
      ['new', 'The home page lists contact details for Jabez Vettriselvan: WhatsApp, email and website.'],
      ['improved', 'The name at the bottom of the control page now opens WhatsApp, with your session ID already in the message.'],
      ['improved', 'Outputs and other control pages now update the moment you take something to air, instead of up to a second later.'],
      ['improved', 'The home page shows Overlay on air, with screenshots, Blackmagic Design ATEM support, how to chroma key the output in vMix, Wirecast and OBS, and answers to common questions.'],
    ],
  },
  {
    date: '2026-12-21',
    title: 'A new screen layout, and how long sessions are kept',
    items: [
      ['new', 'Overlay now opens on a home page. Open your session or start a new one there; links that include a session ID still go straight to the control page.'],
      ['new', 'The home page has a download button for the Lyrics Bridge that picks the right file for your computer: Windows, Mac or Linux.'],
      ['new', 'Report a bug or ask for a feature from the home page, with screenshots if you like. It is filed as an issue on GitHub.'],
      ['improved', 'Preview, Program and Take to Air now sit at the top of every tab, sized to your screen, with the everyday controls right below. Rarely used settings are folded into Reference options, Size and text colour, Connection setup and Fine-tune position and size.'],
      ['new', 'Unused sessions are now cleared from the server: settings and presets are deleted after 2 weeks without use, or after 2 months if the session is locked with a PIN. Lock the sessions you want to keep longer.'],
      ['improved', 'Overlay no longer makes up a session ID. Type your own, at least 6 characters. A shorter ID you already use keeps working while its saved settings last.'],
    ],
  },
  {
    date: '2026-12-20',
    title: 'Session PINs, and ATEM stills that match your switcher',
    items: [
      ['new', 'Media on a split layout can now fit into the image half (with black bars), or fill it with the edges cropped, instead of being cut in half by the video window. When filling, choose whether to keep the image’s centre, left, right, top or bottom. Choose it under Video window → Image on a split layout.'],
      ['new', 'Resize and move media yourself: set Video window → Drag on PVW moves to the image, then drag it on PVW and zoom with the mouse wheel or a trackpad pinch. Reset image size puts it back.'],
      ['new', 'Lock a session with a PIN so nobody else who opens your session ID can take it over. A new session offers one; for an existing session, use Settings → Session & Sync → Session PIN. Outputs never need the PIN.'],
      ['new', 'The Lyrics Bridge sizes the ATEM still to the switcher’s video mode: 720p, 1080, Ultra HD or 8K. Changing the ATEM’s video mode is picked up on its own. Install Lyrics Bridge 1.4.0 to use it.'],
      ['removed', 'The ATEM PNG Export tab is gone from Settings → Output Setup. The Lyrics Bridge puts the lower third into the ATEM media pool, so there is nothing to set here.'],
      ['fixed', 'Transparent logos are sized by the logo itself, not the empty space around it, and large or wide logos no longer overlap the text.'],
      ['fixed', 'Custom text and lyrics keep the same size whether the previous Take was Custom, Bible or Speaker.'],
      ['new', 'This What’s New window. Open it again any time from the What’s New button at the top.'],
    ],
  },
  {
    date: '2026-12-19',
    title: 'VerseVIEW lyrics',
    items: [
      ['new', 'Lyrics can follow VerseVIEW: songs and Bible slides it presents appear as the lower third. Turn on Remote VerseVIEW in VerseVIEW, then choose VerseVIEW as the Lyrics app.'],
      ['new', 'VerseVIEW’s second language appears on the lines below the first.'],
      ['fixed', 'The Lyrics Bridge runs natively on Apple Silicon Macs, so macOS no longer warns about an Intel app.'],
    ],
  },
  {
    date: '2026-12-18',
    title: 'Lower thirds straight into the ATEM',
    items: [
      ['new', 'The Lyrics Bridge can upload the lower third to a still in your ATEM’s media pool every time it changes. Enter the ATEM’s IP address and a still slot in the bridge window.'],
    ],
  },
  {
    date: '2026-12-17',
    title: 'Media, lyrics and the Lyrics Bridge',
    items: [
      ['new', 'Media mode: show images or PowerPoint slides exported as PNG, and cut a video window out of them for your camera, with split-screen and inset layouts.'],
      ['new', 'Lyrics mode follows the live slide in OpenLP or FreeShow. On a split layout the lyrics move into the image half.'],
      ['new', 'The Lyrics Bridge app connects your lyrics computer to an Overlay server on the internet. Windows and Mac installers are on the download page.'],
      ['new', 'More Bible translations, and Bible verses wrap onto as many lines as they need (up to 6), shrinking a long passage to fit.'],
      ['improved', 'Every Overlay Style was reviewed to look as designed. Inline glass is now part of Inline duo.'],
      ['fixed', 'Lyrics stay at one text size from slide to slide.'],
      ['removed', 'API.Bible translations. The widely used translations are still available.'],
    ],
  },
];

const WHATS_NEW_SHOW_DAYS = 14;
const WHATS_NEW_SEEN_KEY = 'overlayWhatsNewSeen';
const WHATS_NEW_KINDS = { new: 'New', improved: 'Improved', fixed: 'Fixed', removed: 'Removed' };

function whatsNewId(entry) {
  return `${entry.date} ${entry.title}`;
}

// The entries to open with on load: those from the last 14 days that this browser has not seen.
function whatsNewToShow(entries, now, seenId) {
  const recent = entries.filter((e) => now - new Date(`${e.date}T00:00:00`).getTime() < WHATS_NEW_SHOW_DAYS * 864e5);
  const seenAt = recent.findIndex((e) => whatsNewId(e) === seenId);
  return seenAt === -1 ? recent : recent.slice(0, seenAt);
}

function renderWhatsNew(entries) {
  const list = document.getElementById('whats-new-list');
  if (!list) return;
  list.replaceChildren(...entries.map((entry) => {
    const section = document.createElement('section');
    section.className = 'whats-new-release';
    const date = document.createElement('span');
    date.className = 'whats-new-date';
    date.textContent = new Date(`${entry.date}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
    const title = document.createElement('h3');
    title.textContent = entry.title;
    const items = document.createElement('ul');
    for (const [kind, text] of entry.items) {
      const li = document.createElement('li');
      const tag = document.createElement('span');
      tag.className = `whats-new-kind kind-${kind}`;
      tag.textContent = WHATS_NEW_KINDS[kind] || kind;
      const body = document.createElement('p');
      body.textContent = text;
      li.append(tag, body);
      items.append(li);
    }
    section.append(date, title, items);
    return section;
  }));
}

function openWhatsNew(entries = WHATS_NEW) {
  renderWhatsNew(entries);
  const modal = openGuideModal('whats-new-modal');
  if (!modal) return;
  modal.querySelector('.whats-new-body').scrollTop = 0;
}

function markWhatsNewSeen() {
  try { localStorage.setItem(WHATS_NEW_SEEN_KEY, whatsNewId(WHATS_NEW[0])); } catch (_) {}
}

function maybeShowWhatsNew() {
  let seenId = '';
  try { seenId = localStorage.getItem(WHATS_NEW_SEEN_KEY) || ''; } catch (_) {}
  const entries = whatsNewToShow(WHATS_NEW, Date.now(), seenId);
  if (entries.length && !document.querySelector('dialog[open]')) openWhatsNew(entries);
}

if (typeof module !== 'undefined') module.exports = { WHATS_NEW, WHATS_NEW_KINDS, whatsNewToShow, whatsNewId };
