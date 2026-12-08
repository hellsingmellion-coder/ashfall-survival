// Generates the PWA icons (192px, 512px) with zero dependencies.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const crcTable = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function writePng(file, size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size * 0.54;
  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const o = rowStart + 1 + x * 4;
      const dx = (x - cx) / size;
      const dy = (y - cy) / size;
      const dist = Math.sqrt(dx * dx + dy * dy);
      const glow = Math.max(0, 1 - dist * 2.4);
      // sky gradient: dark green-black to warm ash
      const t = y / size;
      let r = 11 + t * 26;
      let g = 15 + t * 22;
      let b = 14 + t * 16;
      // ember core
      if (dist < 0.30) {
        const k = 1 - dist / 0.30;
        r += 200 * Math.pow(k, 1.6);
        g += 130 * Math.pow(k, 2.0);
        b += 60 * Math.pow(k, 2.4);
      }
      r += 90 * glow * 0.25;
      g += 60 * glow * 0.2;
      // horizon band
      if (Math.abs(y / size - 0.72) < 0.012) { r += 40; g += 26; b += 10; }
      raw[o] = Math.min(255, Math.round(r));
      raw[o + 1] = Math.min(255, Math.round(g));
      raw[o + 2] = Math.min(255, Math.round(b));
      raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(file, png);
  console.log('wrote', file, png.length, 'bytes');
}

const outDir = path.resolve(__dirname, '..', 'web', 'public');
fs.mkdirSync(outDir, { recursive: true });
writePng(path.join(outDir, 'icon-192.png'), 192);
writePng(path.join(outDir, 'icon-512.png'), 512);
