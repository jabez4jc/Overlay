# Overlay

Overlay puts live graphics on screen for churches and events: Bible verses, lyrics, speaker names, slides, tickers and custom text. It runs in a browser, with synchronized **Control / PVW / PGM / Output**, several sessions on one server, and output up to 8K for OBS, vMix, Wirecast, NDI® and Blackmagic Design ATEM switchers.

Live demo: `https://overlay.simplifyed.in`

> “Freely you have received; freely give.”  
> - Matthew 10:8

## What It Looks Like

**The control page.** Build the next graphic in Preview (PVW) on the left while the current one stays on air in Program (PGM) on the right. Here a speaker's name is ready to follow John 3:16.

![The Overlay control page: a speaker's name waits in Preview, John 3:16 is on air in Program, and the Fade to Air and Clear buttons sit below them](assets/screens/control-bible.jpg)

**The output.** This is what your video software receives. Key out the green, or use a transparent background, and the graphic sits over your camera.

| Bible verse | Speaker name |
|---|---|
| ![Output with John 3:16 and its text in a lower third on key green](docs/images/on-air-verse.png) | ![Output with the name Ruth Abraham, Worship leader, in a yellow lower third on key green](docs/images/on-air-speaker.png) |
| **Lyrics** | **Ticker** |
| ![Output with two lines of Amazing Grace in a lower third on key green](docs/images/on-air-lyrics.png) | ![Output with a news ticker along the bottom edge on key green](docs/images/on-air-ticker.png) |

More screenshots: [slides with a camera window](#media-images-and-slides), the [Lyrics Bridge app](#lyrics-bridge-app-over-the-internet) and [output settings](#output-setup).

## Quick Start

Requires Node.js 20 or newer. Use the lockfile for a reproducible install:

```bash
npm ci
npm start
```

Run the built-in checks with `npm run check && npm test`.

Open:
- Home page: `http://localhost:3333/` (open or start a session, send feedback)
- Control UI: `http://localhost:3333/?session=<session-id>`
- Output window: `http://localhost:3333/output.html?session=<session-id>`

Use the **same session ID** in both windows.

## Core Live Workflow

1. Select mode: `Bible Reference`, `Speaker`, `Custom`, `Ticker`, `Media`, or `Lyrics`.
2. Build and validate content in `PVW`.
3. Choose `Cut`, `Swipe`, `Fade` or `Slide Up`, then take PVW to `PGM` and Output.
4. Click `CLEAR` to remove active lower-third/ticker output.

Keyboard shortcuts:
- `Enter`: Take to Air
- `Esc`: Clear
- `B`: Bible mode
- `S`: Speaker mode
- `C`: Custom mode
- `T`: Ticker mode
- `M`: Media mode
- `L`: Lyrics (OpenLP / FreeShow / VerseVIEW) mode
- `PageDown` / `PageUp`: Next / previous slide (Media mode; works with presentation clickers)
- `O`: Open Output Window
- `H`: Open User Guide

## Session Model

- Every session is isolated via URL: `?session=<id>`.
- Control and Output must share session ID.
- You can run multiple sessions from one server at the same time.
- You can set a custom session at load time (URL/session switcher).
- Appearance and output settings are stored atomically on the server per session and restored when that session is opened again.
- Persistent snapshots are written to `data/sessions/<session-id>.json` by default. Override the directory with `SESSION_DATA_DIR`.
- Connected control panels receive saved-setting changes immediately over the existing WebSocket room. The latest committed change wins.
- Existing browser-only settings initialize a session automatically the first time it is opened on a server with no saved snapshot.
- Live `PGM` visibility is intentionally transient. Saved settings and presets survive a restart; an on-air graphic is not automatically replayed after one.

### Session IDs and retention

- A new session ID needs at least 6 characters (letters, numbers, `-`, `_`). The control page never invents one. A shorter ID keeps working while the server still has saved data for it.
- The server deletes a session's settings and presets after **14 days** without use, or **60 days** if it is locked with a PIN. Its PIN, bridge key and ATEM PNG go with it. An open control, output or bridge connection counts as use.
- Last-use times are kept in `session-activity.store` in `SESSION_DATA_DIR`. Sessions that have no entry yet (including all of them on the first run) start their clock then. The sweep runs at start-up and every 6 hours.
- A browser that used a session keeps its own local copy of the presets, and can restore them if it opens the same ID again.

### Session PIN

A session can be locked with a PIN (4 to 8 digits) so nobody else who opens the same session ID can control it by accident. Outputs never need the PIN.

- A new session offers to set a PIN once; **Settings → Session & Sync → Session PIN** sets, changes or removes it.
- A control page that opens a locked session must enter the PIN before it receives the session's settings or can change anything. Setting a PIN also locks out every other control page already open in that session, which ends a takeover in progress.
- After an unlock, the browser keeps a device token so it does not ask again. Changing or removing the PIN signs every browser out.
- After 5 wrong PINs the server waits 30 seconds before the next try, doubling with each further miss up to 15 minutes (counted in memory, reset by a restart).
- The server stores only a salted scrypt hash of each PIN, in `<SESSION_DATA_DIR>/session-locks.store` (owner-only file permissions).
- **Forgotten PIN:** use another session ID, or have the server admin stop Overlay, delete that session's entry from `session-locks.store`, and start it again.
- An unlocked session is still open to anyone who knows its ID, so set the PIN when you create the session.

## Mode Workflows

### Bible Reference

- Set `Book`, `Chapter`, `Verse(s)`, `Translation`, and `Reference Language`.
- Optional toggles:
  - `Hide translation line (Line 2)`
  - `Append translation abbreviation on line 1`
- `Look Up Text` fetches verse text (using configured source/fallback chain).
- Translations with verse text:
  - **English:** about 50, including NIV, ESV, KJV, NKJV, NLT, NASB, CSB, NRSVUE, AMP, MSG, NET, CEB, LSB, BSB, ERV, NABRE, NCB, TLV, CJB, LEB and LSV.
  - **Indian languages:** Hindi, Tamil, Telugu, Malayalam and Kannada, in the Easy-to-Read, Indian Revised (IRV) and contemporary versions, plus Malayalam Sathyavedapusthakam 1910.
  - **Sources:** text comes from BibleGateway (through the Overlay server) and the free bible.helloao.org.
- **Reference Only:** the BSI O.V. Bibles (Hindi, Tamil, Malayalam) and CPDV are listed under Reference Only. bible.com, their only source, refuses the app's requests.
- **Unavailable translations:** if a translation cannot be loaded, another translation in the same language (or NASB) is used. The Translation selector then switches to the one shown, so the label on air names the Bible the words are from.
- `Use verse text as line 2 in output` is intentionally independent from translation visibility.

Recommended runbook:
1. Build reference.
2. Optionally fetch verse text.
3. Confirm line 1/line 2 behavior.
4. Check PVW.
5. Cut to air.

### Speaker

- Enter speaker name (required for meaningful on-air output).
- Role/title is optional.
- Preview first, then cut.

### Custom

- Enter any text to show as a lower-third.
- Choose how many lines the custom text can use.
- Preview first, then take to air.

### Ticker

- Set message, badge, speed, style, position, colors, and size.
- Ticker can be operated independently from lower-third overlays.

### Media (Images and Slides)

![Media mode: a slide fills the right half of Program, and the left half is cut out for the camera](docs/images/media-video-window.png)

*A slide on air with the **Split ◧ video left** layout. The camera shows in the empty half.*

- Load one or more images (PNG, JPEG, WebP, GIF, SVG). Multiple files become a slide deck ordered by file name (`slide-2` before `slide-10`).
- PowerPoint, Keynote, and Google Slides decks: export the deck as PNG images (PowerPoint: **File → Export → PNG → All Slides**) and select every exported file.
- Optional **video window**: cut a rectangle out of the image. The window shows the output's key colour, or true transparency in `Transparent` mode, so the switcher's chroma key reveals the camera inside it. Set it any of these ways (the **Video window** panel appears in Media and Lyrics modes):
  - **Layouts**: one click for split screen (video left, right, or top half), a corner inset, or a large centred window.
  - **Mouse or touch on PVW**: drag inside the window to move it, drag its corner handle to resize it, or drag elsewhere on the image to draw a new window.
  - **Keyboard**: arrow keys move it by 0.5% (`Shift`: 5%); `Alt`/`Option` + arrows resize it.
  - **Numbers**: X, Y, width, and height as % of the frame.
- Media sits beneath lower thirds and the ticker, so both can run over slides.
- While media is live, changing slides (buttons, `PageDown`/`PageUp`) goes straight to air. Window edits also go straight to air while **While media is on air, window changes go straight to air** is ticked (the default); untick it to stage them in PVW until the next Take or slide change.
- In Lyrics mode, PVW shows the media on air behind the lyrics, so you can adjust its window while following the lyrics app.
- On a split layout (the window spans the full height or full width of the frame), lyrics move into the image side and resize to fit. Insets and other windows leave lyrics in their normal place. Other lower thirds (Bible, speaker, custom) are not moved.
- Images stay in the control's memory and the server's live state only; they are not saved with the session. Each image must be under ~8 MB.
- Media is delivered to outputs over WebSocket and is not sent to the ATEM.

### Lyrics (OpenLP, FreeShow or VerseVIEW)

Shows whatever OpenLP 3.x, FreeShow or VerseVIEW is projecting as the lower third, slide by slide. Pick the app in **Lyrics app**. If Overlay runs outside the church network (for example on a cloud server), use the [Lyrics Bridge app](#lyrics-bridge-app-over-the-internet) instead.

#### OpenLP

1. In OpenLP, enable the **Remote** plugin (default ports: remote `4316`, WebSocket `4317`).
2. In the Lyrics tab, enter the OpenLP computer's host name or IP (use `127.0.0.1` when both run on the same machine).
3. Press **Follow OpenLP** (Take to Air). Each live song, custom, or Bible slide appears using the current lower-third style, auto-sized as multi-line text, and is sent to the ATEM by a bridge with ATEM upload on.
4. Blanking OpenLP (blank / theme / desktop) or making an image, presentation, or media item live clears the lower third. **CLEAR** stops following.

- Formatting tags (`{b}`, `{br}`, …) and inline chords (`[G]`) are stripped.

#### FreeShow

1. In FreeShow, turn on **Settings → Connection → API** (off by default; REST port `5506`). Optionally set an API password.
2. In the Lyrics tab, choose **FreeShow**, enter its computer's host name or IP, the REST API port, and the password if one is set. The password is never saved in the browser; re-enter it after reloading.
3. Press **Follow FreeShow** (Take to Air). The text of the slide on FreeShow's first active output appears as the lower third. Overlay polls FreeShow twice a second (FreeShow does not push slide changes).
4. Clearing the slide in FreeShow clears the lower third. **CLEAR** stops following.

#### VerseVIEW

Overlay reads the same feed as VerseVIEW's **Stage View** web page (`/stageview/…?command=9`).

1. In VerseVIEW, open **Remote VerseVIEW**, choose the computer's **IP address**, keep port `50000` (any port from 49152 to 65535 works) and press **Enable**.
2. In the Lyrics tab, choose **VerseVIEW** and enter the same IP address and port. VerseVIEW listens only on the address chosen there, so `127.0.0.1` works only if you chose `127.0.0.1` in VerseVIEW.
3. Press **Follow VerseVIEW** (Take to Air). Each song or Bible slide VerseVIEW presents appears as the lower third. `<BR>` breaks become lines. Overlay polls VerseVIEW twice a second.
4. To show two languages, set a second language in VerseVIEW. Overlay shows VerseVIEW's first language with the second language on the lines below it (identical text in both languages appears once). Two languages make the lower third taller; to keep its size, set **BG Height** in Settings and the text shrinks to fit.
5. Closing or blanking the presentation clears the lower third. **CLEAR** stops following.

#### All lyrics apps

- The **Overlay server** connects to the lyrics app (not the browser), so it must be able to reach that computer. A cloud-hosted Overlay cannot reach a church LAN; run Overlay on the LAN for this feature.
- Following stops when every control and output for the session disconnects, or the server restarts; press Follow again afterwards.

#### Lyrics Bridge app (over the internet)

The **Overlay Lyrics Bridge** is a small app for the computer running OpenLP, FreeShow or VerseVIEW. It reads the live slide there and sends it to an Overlay server anywhere on the internet. It connects out over HTTPS, so no port forwarding or firewall change is needed, and server-side following (`LYRICS_INTEGRATION`) can stay off.

<img src="docs/images/lyrics-bridge.png" width="600" alt="The Lyrics Bridge window: connected to Overlay and to OpenLP, showing the live slide, with ATEM media pool, NDI output and Activity sections closed below">

*The bridge window, connected to Overlay and OpenLP and showing the live slide.*

1. In Overlay, open the Lyrics tab, set **Lyrics app** to **Lyrics Bridge app**, and press **Create bridge key**. Copy the key: it is shown only once.
2. Download the bridge for that computer from the [latest release](https://github.com/jabez4jc/Overlay/releases/latest). On Windows, run `overlay-lyrics-bridge-setup-windows-x64.exe`: it installs for your user (no administrator rights), adds a Start menu shortcut, an optional desktop shortcut, an optional start-at-sign-in shortcut, and an uninstaller in **Settings → Apps**. On a Mac (Apple Silicon or Intel), open `overlay-lyrics-bridge-macos.pkg`: it installs **Overlay Lyrics Bridge** in Applications and the `overlay-lyrics-bridge` Terminal command. On Linux, run the downloaded file. Set up the lyrics app as above (OpenLP's Remote plugin, FreeShow's API, or Remote VerseVIEW on).
3. Open the bridge. It runs in the background (no console or Terminal window) and opens its window in your web browser. Enter the Overlay address (default `https://overlay.simplifyed.in`) and the bridge key under **Overlay connection** and press **Save and connect**, then choose the app and its address and ports under **Lyrics app** and press **Save lyrics app**. Each section shows its own status and saves on its own. The window shows whether Overlay and the lyrics app are connected, the live slide, and recent activity. Settings are saved in `.overlay-lyrics-bridge.json` in your home folder, and the bridge connects on its own the next time it starts.
4. The Lyrics tab shows **Bridge app: online · FreeShow connected** (or OpenLP). Press **Follow Lyrics Bridge** (Take to Air) to put the live slide on air; **CLEAR** stops.

- **The bridge window:** closing the browser tab leaves the bridge running; open the app again to bring the window back. **Quit the bridge** in the window stops it. The window is served only to this computer (`http://127.0.0.1:4319`) and never shows the saved key or FreeShow password. Without a desktop (for example a Linux server), run it with `--cli` for the terminal version (`--cli --setup` to change its settings).
- **Lyrics app on another computer:** the bridge can run on a different computer from the lyrics app, on the same subnet or a different one. Enter the lyrics computer's IPv4 address (not a `.local` name, which usually does not work across subnets; give it a fixed IP or DHCP reservation). The bridge computer must reach TCP ports `4316` and `4317` (OpenLP), `5506` (FreeShow API) or `50000` (VerseVIEW, or the port chosen in Remote VerseVIEW) there: allow the lyrics app through that computer's firewall (Windows: **Private** networks), and between subnets or VLANs make sure the router routes them and no rule blocks those ports (guest Wi-Fi and client-isolated networks usually do). To check, open `http://<ip>:4316` in a browser on the bridge computer (OpenLP) or run `nc -vz <ip> 5506` (FreeShow) or `nc -vz <ip> 50000` (VerseVIEW). This local link is plain HTTP, so the FreeShow password and slide text cross the local network unencrypted; keep both computers on a trusted network. Running the bridge on the lyrics computer itself (`127.0.0.1`) avoids all of this.
- **ATEM media pool upload (optional):** the bridge can put the lower third straight into an ATEM switcher's media pool. In the bridge window, enter the ATEM's IP address and a still slot (1 = the first still) under **ATEM media pool**, then press **Save ATEM settings**. Each time the ATEM PNG changes, the server sends the premultiplied image to the bridge, and the bridge uploads it to that still over the local network (UDP port `9910`, as ATEM Software Control uses). In the ATEM, set a media player to that still and key it with **Pre Multiplied Key** on. The window shows whether the ATEM is connected and when the still was last updated. The bridge tells the server the ATEM's video mode, and the server renders the still at that size: 720p, 1080 (i or p) and Ultra HD are supported, as is 8K, and a change of video mode is picked up on its own. SD and other modes are not supported. A still takes a moment to transfer (longer in Ultra HD), so it reaches the ATEM shortly after the Take.
- **What the key allows:** only reporting the lyrics app's live slide, and (with ATEM upload on) receiving the rendered ATEM PNG. The bridge cannot show, clear, or change graphics, media, or settings, never receives other session content, and does not know the Session ID. Lyrics reach the output only while a control follows the bridge.
- **New key / Revoke:** creating a new key, or revoking it, disconnects the bridge at once; its window then asks for a new key. Only a SHA-256 hash of each key is stored on the server (`bridge-keys.store` in `SESSION_DATA_DIR`).
- **Keep keys across deploys:** keys live in `SESSION_DATA_DIR`, so mount it on persistent storage (as for saved sessions) or keys must be recreated after each redeploy.
- **Unsigned builds:** the downloads are not code-signed. On Windows, choose **More info → Run anyway** in SmartScreen. On macOS, the first time you open the installer it is blocked: open **System Settings → Privacy & Security**, choose **Open Anyway** next to the installer's name, and confirm. The installed app then opens normally.
- **NDI® output (optional, Windows and Mac installers):** the bridge can send the whole Output page to your video network as an [NDI®](https://ndi.video) source with a transparent background, so no chroma key is needed. See [NDI® Output](#ndi-output).
- **Uninstall on macOS:** quit the bridge, delete **Overlay Lyrics Bridge** from Applications, and in Terminal run `sudo rm /usr/local/bin/overlay-lyrics-bridge`.
- **Run from source** instead (Node.js 22+): `node companion/overlay-lyrics-bridge.js`; the window is `companion/gui.js`.
- **Build:** run `npm ci` (the ATEM library `atem-connection` and `esbuild` are dev dependencies bundled into the bridge), then `node companion/build.js` builds the executable for the current OS with an official Node.js 25.5+ binary (Homebrew's Node cannot build single executables). Pushing a `bridge-v*` tag builds Windows, macOS, and Linux versions in GitHub Actions, packages the Windows installer (`companion/windows-installer.iss`, Inno Setup) and the macOS installer (`companion/build-macos-pkg.sh`, one package for Apple Silicon and Intel), tests installing and removing each, then publishes them as a release.

## Styling System

### Control UI Design System

The operator interface includes both the **Nocturne** and **Modernist** directions from `Design/Overlay Design System Template`. Nocturne provides the dark compact palette, Inter typography, soft radii, and layered surfaces suited to dim production environments. Modernist provides Archivo typography, high-contrast editorial rules, square geometry, pale surfaces, and a vivid red accent. The header theme switch saves the operator's preference locally and synchronizes it across open control tabs.

Lower-third styles use the template's visual gallery pattern: numbered preview cards, a clear selected state, responsive columns, and arrow-key navigation. Each card is a miniature render using the same lower-third markup and style rules as PVW, PGM, and Output, including the current accent, background, opacity, and direction. The gallery retains the original style identifiers internally, keeping saved presets and output rendering backward compatible.

The control design system is intentionally separate from the rendered output. Lower thirds, ticker themes, saved settings, and logos retain their own broadcast colors and typography, so control-panel design changes do not alter an on-air composition.

### Lower Third Styles

- Includes classic, gradient, scripture/high-capacity, and modern inline variants.
- Supports line-1-only and line-1+line-2 workflows.
- **Line 2 Auto lines** (on by default for Bible verses): line 2 wraps to as many lines as the text needs, up to 6, and a longer passage shrinks (to 70% at most) so it fits; beyond that it ends with “…”. Turn it off to use **Line 2 Multiline** with a fixed **Max Lines** instead. The Scripture styles always wrap.

### Text Effects (Per Line)

Each line (Line 1 / Line 2) supports:
- Font family
- Supported font weight (filtered by selected font)
- Italic
- Font size scale
- Custom color
- Stroke (toggle + color + width)
- Drop shadow (toggle + direction/depth/blur/opacity/color)

### Assets

- `Logo` supports PNG logos with transparency for lower thirds and the standalone output logo.

## Presets and Session Transfer

### Presets

- Reference presets
- Speaker presets
- Ticker presets

Presets are stored in the server-side session snapshot and synchronize to every connected control using that session ID. **Save Preset** reports success only after the server acknowledges its disk write or the client reads the exact preset collection back from `/api/state`. Existing browser-only presets are used to initialize a session when the server has no saved snapshot yet.

Browser storage is a session-scoped cache and migration fallback, not the authoritative store. Back up `data/sessions` (or the configured `SESSION_DATA_DIR`) if session setups must survive machine or container replacement.

### Session Transfer

The current session ID is its saved server-side profile; no separate Save or Load action is required. To reuse a complete setup under another session ID:

1. Open the source session and choose **Download Session Setup**.
2. Open a different target session ID.
3. Choose **Import Setup Here** and select the exported JSON file.

An export cannot be imported back into the same session ID because that session already owns the configuration.

## Output Setup

`Settings -> Output Setup`

<img src="docs/images/settings-output.png" width="420" alt="Settings: the chroma key choices Blue, Green, Magenta, Custom and Transparent, then Output Setup with the Output URL and the first of 12 overlay styles">

*Choose the key colour, copy the Output URL and pick a style. **Resolution** is further down the same panel.*

### Resolution

| Output | Sizes |
|---|---|
| Browser source or output window | 1280×720, 1920×1080, 3840×2160 (4K), 7680×4320 (8K) |
| ATEM still | Matches the switcher's video mode: 720p, 1080, Ultra HD or 8K |
| NDI® | 1280×720 or 1920×1080 |

Choose the browser size under **Output → Resolution** in Settings, and give the browser source in your video software the same width and height.

- Graphics keep the same proportions in 1080p, 4K and 8K: outputs wider than 1920 pixels are laid out at 1920 and scaled up at full sharpness. `vw` and `vh` in custom templates follow the same scaling.
- Use 4K or 8K only if your production runs at that size. 8K has 16 times the pixels of 1080p and needs a powerful computer.

### NDI® Output

The [Lyrics Bridge app](#lyrics-bridge-app-over-the-internet) 1.5.0 or later sends lower thirds, lyrics, Bible verses, the ticker, slides and their animations as one [NDI®](https://ndi.video) source with real transparency.

1. Install the bridge with the Windows or Mac installer, on a computer on the same network as your video software. It needs Google Chrome or Microsoft Edge, which it runs hidden. The Linux file has no NDI® output.
2. In the bridge window, under **NDI® output**, paste the Output URL from **Settings → Output Setup**, name the source, and choose 1920×1080 or 1280×720 at 25 or 30 fps.
3. Tick **Send NDI® output** and press **Save NDI® settings**. No bridge key or lyrics app is needed.
4. Add the source in software that accepts NDI®.

The bridge installers already include the NDI® library, so sending needs no other NDI® download.

**OBS Studio:** try a [Browser Source](#browser-source) with **Chroma Key Background** set to **Transparent** first: it needs no plugin and no bridge. OBS cannot receive NDI® on its own. To use NDI® there, install the free [DistroAV plugin](https://distroav.org/download) and the NDI® Runtime it needs ([instructions](https://github.com/DistroAV/DistroAV/wiki/1.-Installation)) on the computer that runs OBS.

On a Mac, macOS asks once whether the Lyrics Bridge may find devices on your local network: press **Allow**. Until you do, macOS hides the source from other apps even though the bridge shows it as sending. To change it later, open **System Settings → Privacy & Security → Local Network**.

Picture only: no sound is sent. The Output URL contains your session ID, and the bridge keeps it on that computer. Do not add a chroma key to the source.

NDI® is a registered trademark of Vizrt NDI AB. <https://ndi.video>

### Browser Source

Use this when integrating with OBS/vMix/Wirecast:
1. Copy Output URL.
2. Add as Browser Source.
3. Match the source size to the selected [resolution](#resolution).
4. Choose keying method:
   - `Transparent` mode for alpha-capable browser pipelines.
   - Blue/Green/Magenta/Custom for chroma-key pipelines.

### ATEM

To put the lower third into an ATEM switcher, use the [Lyrics Bridge app](#lyrics-bridge-app-over-the-internet) with ATEM upload on. The server renders the lower third as a premultiplied PNG at the ATEM's video mode (720p, 1080, Ultra HD or 8K, the same layout scaled to fit) and sends it to the bridge, which uploads it to a media pool still. Colours are converted with Rec. 709. Ticker and media are not included. Key the media player with a downstream or upstream keyer, with Pre Multiplied Key on.

The server renders PNGs only for sessions whose bridge has ATEM upload on, so the control page has no ATEM settings. A server operator who needs PNGs without the bridge can list sessions in `ATEM_PNG_SESSIONS`; those are kept at `/atem-live/<session>.png` (add `?alpha=straight` or `?alpha=premultiplied`).

## Defaults

- Default reference: `John 3:16-18`
- Default translation selector: `None (hide translation)`
- `Hide translation line (Line 2)`: enabled by default
- `Use verse text as line 2`: disabled by default
- Default ticker style: `Dark`
- Default ticker text:  
  `The Live Stream has been restored. Thank you for your patience, and our sincere apologies for the interruption.`
- Settings panel default: collapsed/hidden for faster operation

## Deploy

### Ubuntu (Automated)

```bash
curl -fsSL https://raw.githubusercontent.com/jabez4jc/Overlay/main/scripts/bootstrap_ubuntu_server.sh | sudo bash
```

This bootstrap updates the server, installs required tools, clones/updates repo, and runs the full installer (Node, service, Nginx, HTTPS).

Manual path:

```bash
sudo apt-get update -y && sudo apt-get upgrade -y
sudo apt-get install -y git curl ca-certificates
sudo git clone https://github.com/jabez4jc/Overlay /opt/overlay
cd /opt/overlay
sudo bash scripts/install_ubuntu_server.sh
```

### Coolify

Recommended for reliable ATEM PNG export: **Dockerfile deployment** (not Nixpacks).

- Repo: `https://github.com/jabez4jc/Overlay`
- Branch: `main`
- Build Pack: **Dockerfile**
- Dockerfile Path: `./Dockerfile`
- Port: `3333`

Why Dockerfile mode:
- Uses Playwright official runtime image with Chromium + required OS libraries preinstalled.
- Avoids runtime dependency gaps that cause ATEM PNG to stay in placeholder mode.

Coolify settings:
1. Expose port `3333`.
2. Add domain (for example `overlay.simplifyed.in`).
3. Mount persistent storage at `/app/data/sessions` if session settings and presets must survive container replacement or redeployment.
4. Optional env vars:
   - `ATEM_PNG_MODE=premultiplied`
   - `ATEM_PNG_SESSIONS=<comma-separated-session-ids>` to also render those sessions' ATEM PNGs without a bridge.
   - `SESSION_DATA_DIR=/app/data/sessions` to set the server snapshot directory explicitly.
   - `GITHUB_FEEDBACK_TOKEN=<token>` to turn on the home page's feedback form (see [Feedback](#feedback)).

If you still prefer Nixpacks:
- Keep install command as `npm ci` (do not use `--ignore-scripts`).
- Ensure postinstall logs show Chromium installed.
- If browser download is blocked, ATEM export will remain placeholder-only.

### What's New

The control page opens a What's New window after an update, listing what changed. Each entry shows by itself for 14 days after its date, once per browser, and the **What's New** button at the top opens the full list any time. With each deploy that changes something operators notice, add an entry at the top of `js/whats-new.js`, dated the day it goes live (newest first; kinds `new`, `improved`, `fixed`, `removed`; plain text). `test/whats-new.test.js` checks the entries.

### Feedback

The home page has a bug report and feature request form that files GitHub issues. Set these env vars to turn it on; without a token the form points people to GitHub's own new-issue page instead.

- `GITHUB_FEEDBACK_TOKEN` - a fine-grained personal access token for the repository with **Issues: read and write** and **Contents: read and write**. Keep it in the deployment's secrets, never in the repo.
- `GITHUB_FEEDBACK_REPO` - `owner/name`, default `jabez4jc/Overlay`.
- `GITHUB_FEEDBACK_BRANCH` - default `feedback-uploads`. GitHub's API cannot attach files to issues, so screenshots (PNG, JPEG, GIF or WebP only, up to 4 of 5 MB each, checked by their bytes) are committed to this branch and linked from the issue. It is created from the default branch on first use; the default branch is never written to. Images in a private repository are only visible to people with access to it.

Reports get a `bug` or `enhancement` label, @mentions are defused, and each address can send 5 an hour (30 an hour for the whole server).

## Troubleshooting

- Preset shows `WebSocket is not connected`:
  - Open the control through the Node server rather than as a local `file://` page.
  - Confirm the header connection indicator is online.
- Preset save is not acknowledged or persisted:
  - Restart the Node process after updating `server.js`; refreshing the browser does not reload backend code.
  - Hard-refresh the control page after updating `js/control.js`.
  - Confirm the service user can write to `SESSION_DATA_DIR`.
  - Check the saved snapshot with `GET /api/state?session=<session-id>` and inspect the server log for disk-write errors.
- Deployed UI does not reflect new CSS or JavaScript:
  - Confirm the deployment is built from the latest `main` commit; a successful backend health check does not prove a later CSS-only commit was included.
  - Restart/redeploy the Node container so it generates new content-hashed asset URLs.
  - The served HTML should reference assets such as `css/control.css?v=<12-character-hash>` with no `__CONTROL_ASSET_VERSION__` placeholder remaining.
- Output not syncing:
  - Confirm same session ID in Control and Output URLs.
  - Confirm active WebSocket connection.
- PVW/PGM vs Output mismatch:
  - Verify mode and active cut state.
  - Confirm the same overlay style and appearance settings are selected.
- ATEM still does not update:
  - Check that the bridge window shows the ATEM connected, with its video mode. The ATEM must be in 720p, 1080, Ultra HD or 8K.
  - Turn on Pre Multiplied Key in the keyer if edges look wrong.
- Mobile UX issues:
  - Keep settings collapsed unless editing.
  - Use User Guide (`H`) for fast-operate workflow.

## Network Security

- Session IDs isolate production lanes; they are not passwords or authentication tokens. Lock a session with a [Session PIN](#session-pin) to keep other people's control pages out of it.
- Run Overlay on a trusted production network or place it behind an authenticated reverse proxy before exposing it to the public internet.
- The lyrics integration makes the server open outbound connections to the host/port an operator enters (fixed OpenLP/FreeShow/VerseVIEW API paths only). Set `LYRICS_INTEGRATION=0` (or the older `OPENLP_INTEGRATION=0`) on internet-facing deployments that do not need it.
- The server validates session IDs, limits WebSocket payloads and per-session clients, separates control/output roles, and serves only application assets.

## Project Structure

- `home.html`, `css/home.css`, `js/home.js` - Home page: open or start a session, feedback form
- `index.html` - Control UI
- `output.html` - Output renderer
- `js/control.js` - control logic, synchronization, presets, and session transfer
- `js/output.js` - output rendering logic
- `js/data.js` - Bible data, translation/font metadata
- `js/whats-new.js` - What's New entries and window
- `js/session-pin.js` - Session PIN prompts on the control page
- `css/control.css` - control styles
- `css/output.css` - output styles
- `server.js` - HTTP/WebSocket + ATEM PNG rendering for the Lyrics Bridge
- `lib/openlp.js` - OpenLP live-slide follower (server-side; not served to browsers)
- `lib/freeshow.js` - FreeShow live-slide follower (server-side; not served to browsers)
- `lib/verseview.js` - VerseVIEW live-slide follower, reading its Stage View feed (server-side; not served to browsers)
- `lib/bridge-keys.js` - Lyrics Bridge key store (hashes only)
- `lib/session-locks.js` - Session PIN store (salted hashes only)
- `lib/github-feedback.js` - files home page feedback as GitHub issues, with screenshots
- `companion/` - Overlay Lyrics Bridge app (`overlay-lyrics-bridge.js`, its browser window `gui.js`, ATEM media pool upload `atem-upload.js`, NDI® output `ndi-output.js`) and its single-executable build (`build.js`)
- `test/` - protocol, persistence/restart, security, and UI-contract regression tests
- `Design/Overlay Design System Template/` - retained Modernist and Nocturne design-system source
- `scripts/bootstrap_ubuntu_server.sh` - Ubuntu bootstrap
- `scripts/install_ubuntu_server.sh` - Ubuntu installer

Generated runtime content is intentionally not tracked:

- `node_modules/` - installed dependencies
- `exports/` - generated ATEM PNGs
- `data/sessions/` - server-owned session snapshots and Lyrics Bridge key hashes; back this directory up separately when needed
- `dist/` - Lyrics Bridge build output

## License and Copyright

- Copyright © 2026 **Jabez Vettriselvan**
- License: **AGPL-3.0-only**
- This project remains free software under AGPL-3.0-only.
- Additional permission: Overlay may be combined and distributed with the closed-source NDI® runtime library (see [LICENSE](LICENSE)). That library has its own terms: [NDI-NOTICE.txt](companion/ndi/NDI-NOTICE.txt).
