'use strict';

// Uploads Overlay's ATEM PNG to a still slot in an ATEM switcher's media pool, over the local
// network (the ATEM protocol, UDP 9910). The Overlay server sends each new premultiplied PNG over
// the bridge's connection. Only the newest PNG is uploaded: one that arrives during an upload
// replaces any still waiting.

const zlib = require('node:zlib');

const STILL_NAME = 'Overlay lower third';
const MAX_PIXELS = 7680 * 4320; // 8K

// Decodes an 8-bit, non-interlaced RGBA or RGB PNG (what Overlay exports) to RGBA pixels.
function decodePng(buf) {
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let width = 0, height = 0, channels = 0;
  const idat = [];
  for (let pos = 8; pos + 8 <= buf.length;) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const [depth, colorType, , , interlace] = data.subarray(8);
      channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
      if (depth !== 8 || !channels || interlace) throw new Error('unsupported PNG format');
      if (width * height > MAX_PIXELS) throw new Error('PNG too large');
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (!width || !height || !idat.length) throw new Error('incomplete PNG');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  if (raw.length < (stride + 1) * height) throw new Error('truncated PNG');
  // One tight loop per filter type: this runs for every frame of the NDI® output, so it must be fast.
  const px = Buffer.alloc(stride * height);
  const n = channels;
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const out = y * stride;
    const up = out - stride; // previous row (absent on the first row: read as 0)
    if (filter === 0) {
      raw.copy(px, out, src, src + stride);
    } else if (filter === 1) {
      for (let x = 0; x < n; x++) px[out + x] = raw[src + x];
      for (let x = n; x < stride; x++) px[out + x] = raw[src + x] + px[out + x - n];
    } else if (filter === 2) {
      if (y) for (let x = 0; x < stride; x++) px[out + x] = raw[src + x] + px[up + x];
      else raw.copy(px, out, src, src + stride);
    } else if (filter === 3) {
      for (let x = 0; x < stride; x++) {
        const a = x >= n ? px[out + x - n] : 0;
        const b = y ? px[up + x] : 0;
        px[out + x] = raw[src + x] + ((a + b) >> 1);
      }
    } else if (filter === 4) {
      for (let x = 0; x < stride; x++) {
        const a = x >= n ? px[out + x - n] : 0;
        const b = y ? px[up + x] : 0;
        const c = x >= n && y ? px[up + x - n] : 0;
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        px[out + x] = raw[src + x] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
      }
    } else throw new Error('corrupt PNG');
  }
  if (channels === 4) return { width, height, data: px };
  const rgba = Buffer.alloc(width * height * 4, 255);
  for (let i = 0, j = 0; i < px.length; i += 3, j += 4) px.copy(rgba, j, i, i + 3);
  return { width, height, data: rgba };
}

function createAtemUploader({ host, slot, log = () => {}, AtemImpl, onMode = () => {} }) {
  const Atem = AtemImpl || require('atem-connection').Atem;
  const atem = new Atem({ disableMultithreaded: true }); // the single-file app can't start worker threads
  const status = { connected: false, error: '', uploadedAt: 0, size: '' }; // size: the ATEM's video mode, e.g. 1920x1080
  let stopped = false;

  // The Overlay server renders the PNG at the ATEM's video mode, so report it, and report each change.
  const readMode = () => {
    const mode = atem.videoMode;
    const size = mode ? `${mode.width}x${mode.height}` : '';
    if (size === status.size) return;
    status.size = size;
    if (size) log(`ATEM: video mode ${size.replace('x', '×')}`);
    onMode(size);
  };
  let pending = null;
  let busy = false;

  atem.on('connected', () => {
    status.connected = true;
    status.error = '';
    const model = atem.state?.info?.productIdentifier;
    log(`ATEM: connected${model ? ` to ${model}` : ''} at ${host}`);
    readMode();
    pump();
  });
  atem.on('disconnected', () => {
    if (status.connected) log('ATEM: disconnected; reconnecting');
    status.connected = false;
  });
  atem.on('stateChanged', readMode);
  atem.on('error', (err) => log(`ATEM: ${err}`));
  atem.connect(host).catch((err) => {
    status.error = err.message;
    log(`ATEM: could not connect to ${host}: ${err.message}`);
  });

  async function upload(file) {
    const png = decodePng(file);
    const mode = atem.videoMode;
    if (mode && (mode.width !== png.width || mode.height !== png.height)) {
      throw new Error(`the ATEM is in ${mode.width}×${mode.height} but the PNG is ${png.width}×${png.height}. Overlay supports 720p, 1080, Ultra HD and 8K video modes`);
    }
    const slots = atem.state?.media?.stillPool?.length;
    if (slots && slot > slots) throw new Error(`this ATEM has ${slots} still slots; choose 1 to ${slots}`);
    await atem.uploadStill(slot - 1, png.data, STILL_NAME, 'Uploaded by the Overlay Lyrics Bridge');
  }

  // Uploads the newest PNG; one waiting while the ATEM is offline goes up when it reconnects.
  async function pump() {
    if (busy) return;
    busy = true;
    while (pending && status.connected && !stopped) {
      const file = pending;
      pending = null;
      try {
        await upload(file);
        status.uploadedAt = Date.now();
        status.error = '';
        log(`ATEM: still ${slot} updated`);
      } catch (err) {
        status.error = err.message;
        log(`ATEM: upload failed: ${err.message}`);
      }
    }
    busy = false;
  }

  return {
    status,
    update(pngFile) {
      pending = pngFile;
      pump();
    },
    stop() {
      stopped = true;
      atem.destroy().catch(() => {});
    },
  };
}

module.exports = { decodePng, createAtemUploader };
