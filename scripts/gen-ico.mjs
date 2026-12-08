// Builds web/public/ashfall.ico (multi-size Windows icon) from the drawn artwork,
// so the desktop shortcut has a real icon instead of a generic batch-file one.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makePngBuffer } from './png-icon.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '..', 'web', 'public');
fs.mkdirSync(outDir, { recursive: true });

const sizes = [16, 32, 48, 64, 128, 256];
const images = sizes.map((size) => ({ size, data: makePngBuffer(size) }));

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);

const entries = [];
let offset = 6 + images.length * 16;
for (const image of images) {
  const entry = Buffer.alloc(16);
  entry[0] = image.size >= 256 ? 0 : image.size;
  entry[1] = image.size >= 256 ? 0 : image.size;
  entry[2] = 0;
  entry[3] = 0;
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(image.data.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += image.data.length;
  entries.push(entry);
}

const file = Buffer.concat([header, ...entries, ...images.map((i) => i.data)]);
const target = path.join(outDir, 'ashfall.ico');
fs.writeFileSync(target, file);
console.log(`wrote ${target} (${file.length} bytes, sizes ${sizes.join('/')})`);
