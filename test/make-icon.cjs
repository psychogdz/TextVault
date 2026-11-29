// Generates src/assets/icons/textvault.ico without external tools.
// Design: a dark rounded tile, a violet→blue vault dial ring and a white
// keyhole — "TextVault" as a safe for your text. Drawn as raw RGBA with
// distance-function anti-aliasing, encoded as PNG, wrapped 16/32/48/256 ICO.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

function crc32(buf) {
  let c, table = crc32.table;
  if (!table) {
    table = crc32.table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
  }
  c = 0 ^ -1;
  for (let i = 0; i < buf.length; i++) c = (c >>> 8) ^ table[(c ^ buf[i]) & 0xff];
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
/** Anti-aliased coverage for a signed distance (in pixels). */
const aa = (d) => clamp01(0.5 - d);

function encodePng(size) {
  const cx = size / 2, cy = size / 2;
  const half = size / 2 - Math.max(1, size * 0.03); // small outer margin
  const rad = size * 0.22;                          // tile corner radius
  const rMid = size * 0.26;                         // dial ring center radius
  const ringW = size * 0.075;                       // ring thickness (half-band)
  const khR = size * 0.085;                         // keyhole dot radius
  const stemW = size * 0.10;                        // keyhole stem width
  const stemH = size * 0.11;
  const stemCy = cy + size * 0.085;

  const boxSDF = (x, y, bx, by, r, cx0, cy0) => {
    const qx = Math.abs(x - cx0) - (bx - r);
    const qy = Math.abs(y - cy0) - (by - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };
  const tileSDF = (x, y) => boxSDF(x, y, half, half, rad, cx, cy);
  const ringSDF = (x, y) => Math.abs(Math.hypot(x - cx, y - cy) - rMid) - ringW;
  const dotSDF = (x, y) => Math.hypot(x - cx, y - cy + size * 0.03) - khR;
  const stemSDF = (x, y) => boxSDF(x, y, stemW / 2, stemH / 2, stemW / 2, cx, stemCy);

  // violet→blue diagonal gradient (same palette the UI accents use)
  const accent = (x, y) => {
    const t = clamp01((x + y) / (2 * size - 2));
    return [
      Math.round(0x8b + (0x5d - 0x8b) * t),
      Math.round(0x7c + (0x9c - 0x7c) * t),
      Math.round(0xf8 + (0xe8 - 0xf8) * t),
    ];
  };
  // dark tile with a subtle vertical lift
  const tileCol = (y) => {
    const t = clamp01(y / size);
    return [
      Math.round(0x14 + 0x08 * t),
      Math.round(0x18 + 0x0a * t),
      Math.round(0x26 + 0x1c * t),
    ];
  };
  const white = [0xf2, 0xf4, 0xff];

  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4); // filter byte 0
    for (let x = 0; x < size; x++) {
      // start fully transparent, composite each shape "over"
      let r = 0, g = 0, b = 0, a = 0;
      const put = (col, cov) => {
        const outA = cov + (a / 255) * (1 - cov);
        if (outA <= 0) { a = 0; return; }
        r = (col[0] * cov + r * (a / 255) * (1 - cov)) / outA;
        g = (col[1] * cov + g * (a / 255) * (1 - cov)) / outA;
        b = (col[2] * cov + b * (a / 255) * (1 - cov)) / outA;
        a = Math.round(outA * 255);
      };
      put(tileCol(y), aa(tileSDF(x, y)));
      put(accent(x, y), aa(ringSDF(x, y)));
      put(white, Math.max(aa(dotSDF(x, y)), aa(stemSDF(x, y))));
      row.writeUInt8(Math.round(r), 1 + x * 4);
      row.writeUInt8(Math.round(g), 1 + x * 4 + 1);
      row.writeUInt8(Math.round(b), 1 + x * 4 + 2);
      row.writeUInt8(a, 1 + x * 4 + 3);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const sizes = [16, 32, 48, 256];
const images = sizes.map((s) => ({ size: s, png: encodePng(s) }));

// ICO container with PNG-embedded entries
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2); // type: icon
header.writeUInt16LE(images.length, 4);

const entries = [];
const blobs = [];
let offset = 6 + 16 * images.length;
for (const img of images) {
  const e = Buffer.alloc(16);
  e[0] = img.size >= 256 ? 0 : img.size;
  e[1] = img.size >= 256 ? 0 : img.size;
  e[2] = 0; e[3] = 0;
  e.writeUInt16LE(1, 4);  // planes
  e.writeUInt16LE(32, 6); // bpp
  e.writeUInt32LE(img.png.length, 8);
  e.writeUInt32LE(offset, 12);
  offset += img.png.length;
  entries.push(e);
  blobs.push(img.png);
}

const out = path.join(__dirname, '..', 'src', 'assets', 'icons', 'textvault.ico');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.concat([header, ...entries, ...blobs]));
console.log('wrote', out, fs.statSync(out).size, 'bytes');
