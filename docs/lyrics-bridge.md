# Lyrics Bridge

The Overlay Lyrics Bridge connects Overlay on the internet to the lyrics app, ATEM switcher and video network in your building. To download and connect it, see the [README](../README.md#lyrics-bridge-app-over-the-internet).

If Overlay runs on the same network as the lyrics app, you don't need the bridge for lyrics: choose OpenLP, FreeShow or VerseVIEW directly in the Lyrics tab.

## Using the bridge

- It runs in the background and opens its window in your web browser. Closing the tab leaves it running; open the app again to bring the window back. **Quit the bridge** stops it.
- The window is available only on that computer, at `http://127.0.0.1:4319`. It never shows the saved key or FreeShow password.
- Settings are saved in `.overlay-lyrics-bridge.json` in your home folder, and the bridge connects by itself the next time it starts.
- On a computer without a desktop, run it with `--cli`. Add `--setup` to change its settings.

## Set up the lyrics app

| App | Turn on | Ports |
|---|---|---|
| OpenLP 3 | The **Remote** plugin | TCP 4316 and 4317 |
| FreeShow | **Settings → Connection → API** | TCP 5506 |
| VerseVIEW | **Remote VerseVIEW**: choose the computer's IP address and press **Enable** | TCP 50000 |

VerseVIEW listens only on the address you choose there, so enter that same address in the bridge.

### Lyrics app on another computer

Running the bridge on the lyrics computer is simplest: use the address `127.0.0.1`. Otherwise:

- Enter the lyrics computer's IP address, and give that computer a fixed one. `.local` names often fail between subnets.
- Allow the ports above through its firewall and, between subnets, through your router. Guest Wi-Fi usually blocks them.
- To test, run `nc -vz <ip> 5506` on the bridge computer, using your app's port.
- This link is not encrypted, so keep both computers on a trusted network.

## NDI output

The Windows and Mac installers can send the whole output, including animations, tickers and slides, as an NDI® source with a transparent background. They already include the NDI® library.

1. Install the bridge on a computer on the same network as your video software. It needs Google Chrome or Microsoft Edge.
2. In the bridge window, under **NDI® output**, paste the Output URL from Overlay's **Settings → Output Setup** and name the source.
3. Choose 1080p or 720p at 25 or 30 fps, tick **Send NDI® output** and press **Save NDI® settings**. No bridge key is needed.
4. Add the source in your video software, without a chroma key.

- **Mac:** press **Allow** when macOS asks about your local network. Until you do, other apps can't see the source. You can change it in **System Settings → Privacy & Security → Local Network**.
- **OBS Studio:** a browser source with a transparent background needs no extra software, so try that first. To receive NDI® in OBS, install the free [DistroAV plugin](https://distroav.org/download) and the [NDI® Runtime it needs](https://github.com/DistroAV/DistroAV/wiki/1.-Installation).
- The Output URL contains your session ID. The bridge keeps it on that computer.

NDI® is a registered trademark of Vizrt NDI AB. <https://ndi.video>

## ATEM media pool

The bridge can upload the lower third to a still in your ATEM each time it changes.

1. Under **ATEM media pool** in the bridge window, enter the ATEM's IP address and a still slot, then press **Save ATEM settings**.
2. Set a media player to that still, and key it with **Pre Multiplied Key** on.

- The still matches the ATEM's video mode: 720p, 1080, Ultra HD or 8K. SD and other modes are not supported.
- Tickers and media are not included.
- The upload takes a moment, longer in Ultra HD, so the still arrives shortly after you take a graphic to air.
- The bridge must reach the ATEM on UDP port 9910.

## Bridge keys

- A key only lets the bridge report the live slide and receive the ATEM still. It can't control graphics or change settings.
- Overlay shows a key once and stores only a hash of it. If you lose it, create a new one.
- Creating a new key, or revoking the current one, disconnects the bridge at once.

## Uninstall

- **Windows:** use **Settings → Apps**.
- **Mac:** quit the bridge, delete **Overlay Lyrics Bridge** from Applications, and run `sudo rm /usr/local/bin/overlay-lyrics-bridge` in Terminal.

## Build it yourself

To run it from source, use Node.js 22 or newer:

```bash
npm ci
node companion/overlay-lyrics-bridge.js
```

`node companion/build.js` builds the app for your own system. It needs an official Node.js 25.5 or newer; Homebrew's Node.js can't build it. The release workflow in [`lyrics-bridge.yml`](../.github/workflows/lyrics-bridge.yml) builds, tests and publishes the installers when a `bridge-v*` tag is pushed.
