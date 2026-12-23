# Overlay

Free, open-source live graphics for churches and events. Put Bible verses, lyrics, speaker names, slides, tickers and custom text on screen from any web browser, and send them to OBS, vMix, Wirecast, NDI® or an ATEM switcher.

**Use it now:** <https://overlay.simplifyed.in> (nothing to install, no account)

<p align="center">
  <a href="https://github.com/jabez4jc/Overlay/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/jabez4jc/Overlay?label=release&color=2ea44f"></a>
  <a href="https://github.com/jabez4jc/Overlay/actions/workflows/deploy.yml"><img alt="Test status" src="https://img.shields.io/github/actions/workflow/status/jabez4jc/Overlay/deploy.yml?branch=main&label=tests"></a>
  <a href="LICENSE"><img alt="License: AGPL-3.0-only" src="https://img.shields.io/badge/license-AGPL--3.0--only-blue"></a>
</p>

<p align="center">
  <a href="https://github.com/jabez4jc/Overlay/releases/latest/download/overlay-lyrics-bridge-setup-windows-x64.exe"><img alt="Download Lyrics Bridge for Windows" src="https://img.shields.io/badge/Download-Windows-0078D4?style=for-the-badge"></a>
  <a href="https://github.com/jabez4jc/Overlay/releases/latest/download/overlay-lyrics-bridge-macos.pkg"><img alt="Download Lyrics Bridge for macOS" src="https://img.shields.io/badge/Download-macOS-000000?style=for-the-badge&logo=apple&logoColor=white"></a>
  <a href="https://github.com/jabez4jc/Overlay/releases/latest/download/overlay-lyrics-bridge-linux-x64"><img alt="Download Lyrics Bridge for Linux" src="https://img.shields.io/badge/Download-Linux-E95420?style=for-the-badge&logo=linux&logoColor=white"></a>
  <br>
  <sub>Downloads are for the optional <a href="#lyrics-bridge-app-over-the-internet">Lyrics Bridge app</a>. Overlay itself runs in your browser.</sub>
</p>

![The Overlay control page: a speaker's name waits in Preview, John 3:16 is on air in Program, and the Fade to Air and Clear buttons sit between them](assets/screens/control-bible.jpg)

*Build the next graphic in Preview while the current one stays on air in Program.*

> "Freely you have received; freely give." (Matthew 10:8)

## What It Looks Like on Air

Your video software removes the green, or uses a transparent background, so the graphic sits over your camera.

| Bible verse | Speaker name |
|---|---|
| ![Output with John 3:16 and its text in a lower third on key green](docs/images/on-air-verse.png) | ![Output with the name Ruth Abraham, Worship leader, in a yellow lower third on key green](docs/images/on-air-speaker.png) |
| **Lyrics** | **Ticker** |
| ![Output with two lines of Amazing Grace in a lower third on key green](docs/images/on-air-lyrics.png) | ![Output with a news ticker along the bottom edge on key green](docs/images/on-air-ticker.png) |

## Get Started

1. Open [Overlay](https://overlay.simplifyed.in) and start a session with an ID of at least 6 characters. Set a PIN when it offers one, so nobody else can control your session.
2. Press `,` to open Settings, and copy the **Output URL** from **Output Setup**.
3. Add that URL as a browser source in your video software.
4. Pick a mode, fill it in, check Preview, and press `Enter` to take it to air. `Esc` clears it.

Everyone who opens the same session ID shares the same controls, settings and presets. **Press `H` on the control page for the full user guide**, including every shortcut.

## What You Can Show

| Mode | What it does |
|---|---|
| **Bible Reference** | Looks up verses in about 50 English translations, and in Hindi, Tamil, Telugu, Malayalam and Kannada |
| **Speaker** | Name and title |
| **Custom** | Any text, up to 6 lines |
| **Ticker** | A scrolling message, on its own or together with other graphics |
| **Media** | Images, or slides exported as images from PowerPoint, Keynote or Google Slides, with an optional window for your camera |
| **Lyrics** | Follows the live slide in OpenLP, FreeShow or VerseVIEW |

Choose from 12 lower-third styles, set the fonts and colours, add your logo, and cut, fade, swipe or slide graphics on and off air.

![Media mode: a slide fills the right half of Program, and the left half is cut out for the camera](docs/images/media-video-window.png)

*Media mode with the **Left half** layout. The camera shows in the empty half.*

## Connect Your Video Software

| Send to | How | Sizes |
|---|---|---|
| **OBS, vMix, Wirecast** | Add the Output URL as a browser source, at the size set under **Resolution**. Set **Background** to **Transparent**, or pick a key colour and key it out. | 720p, 1080p, 4K, 8K |
| **NDI®** | Use the [Lyrics Bridge app](docs/lyrics-bridge.md#ndi-output) for Windows or Mac. The background is transparent and no sound is sent. | 720p, 1080p |
| **ATEM switcher** | The [Lyrics Bridge app](docs/lyrics-bridge.md#atem-media-pool) puts the lower third in the media pool as a still. Tickers and media are not included. | 720p, 1080, Ultra HD, 8K |

Use 4K or 8K only if your production runs at that size: 8K has 16 times the pixels of 1080p and needs a powerful computer.

<img src="docs/images/settings-output.png" width="420" alt="Settings: Output Setup with the Output URL, the background choices Blue, Green, Magenta, Transparent and Custom, and the resolution, then the first of 12 overlay styles">

### Lyrics Bridge app (over the internet)

A small app that connects Overlay on the internet to the equipment in your building. It sends the live slide from OpenLP, FreeShow or VerseVIEW to Overlay, and Overlay's graphics to NDI® or an ATEM. It needs no port forwarding.

1. Download it from the [latest release](https://github.com/jabez4jc/Overlay/releases/latest):
   - **Windows:** `overlay-lyrics-bridge-setup-windows-x64.exe`
   - **Mac** (Apple Silicon or Intel): `overlay-lyrics-bridge-macos.pkg`
   - **Linux** (no NDI®): `overlay-lyrics-bridge-linux-x64`
2. The app is not code-signed, so your computer warns you the first time. On Windows, choose **More info → Run anyway**. On a Mac, open **System Settings → Privacy & Security** and choose **Open Anyway**.
3. In Overlay, open the **Lyrics** tab, set **Lyrics app** to **Lyrics Bridge app**, and press **Create bridge key**.
4. Paste the key into the bridge window, press **Save and connect**, then choose your lyrics app and press **Save lyrics app**.
5. Back in Overlay, press **Follow Lyrics Bridge**.

<img src="docs/images/lyrics-bridge.png" width="600" alt="The Lyrics Bridge window: connected to Overlay and to OpenLP, showing the live slide, with ATEM media pool, NDI output and Activity sections closed below">

See the [Lyrics Bridge guide](docs/lyrics-bridge.md) for NDI®, ATEM, firewalls, bridge keys and uninstalling.

## Host It Yourself

**Docker** (also works in Coolify, with the **Dockerfile** build pack and port `3333`):

```bash
git clone https://github.com/jabez4jc/Overlay && cd Overlay
docker build -t overlay .
docker run -d --name overlay --restart unless-stopped -p 3333:3333 -v overlay-data:/app/data/sessions overlay
```

**Node.js 20.18 or newer**, for a computer on your own network:

```bash
npm ci
npm start
```

Then open `http://localhost:3333`. On Linux, [ATEM stills need one more command](docs/self-hosting.md#atem-stills).

**A new Ubuntu server**, with Nginx and HTTPS. The installer asks for your email and your domain, which must already point to the server:

```bash
sudo bash -c "$(curl -fsSL https://raw.githubusercontent.com/jabez4jc/Overlay/main/scripts/bootstrap_ubuntu_server.sh)"
```

Before you put a server on the internet, read the [self-hosting guide](docs/self-hosting.md). It covers security, where sessions are stored and when they are deleted, settings, updates and the feedback form.

## Development

```bash
npm ci
npm run check && npm test
```

`server.js` serves the pages and keeps sessions in sync over WebSocket. `index.html`, `js/monitor-stage.js` and the `js/control*.js` files are the control page, `output.html` and `js/output.js` are the output, and `companion/` is the Lyrics Bridge app. There is no build step for the website.

- Pull requests run the checks and tests. Pushes to `main` also deploy the live site.
- Add an entry at the top of `js/whats-new.js` for changes that operators will notice.
- A `bridge-v*` tag builds and publishes the Lyrics Bridge ([how to build it](docs/lyrics-bridge.md#build-it-yourself)).

Found a bug or have an idea? Use the form on the [home page](https://overlay.simplifyed.in/#feedback) or [open an issue](https://github.com/jabez4jc/Overlay/issues).

## License

Copyright © 2026 **Jabez Vettriselvan**. [AGPL-3.0-only](LICENSE), with additional permission to combine Overlay with the closed-source NDI® runtime library, which has [its own terms](companion/ndi/NDI-NOTICE.txt).

NDI® is a registered trademark of Vizrt NDI AB. <https://ndi.video>
