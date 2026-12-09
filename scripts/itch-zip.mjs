// scripts/itch-zip.mjs: packs the built game for itch.io (1.13.1.0, Kelbo, 2026-12-09).
// Adapted from 350Chev tools/itch-zip.js (2026-12-09).
// Itch takes an HTML game as one .zip with index.html at the top (at most 1,000 files, 500 MB
// unpacked, 200 MB a file, no paths that start with "/"). This zips dist/ into
// itch/season-ticket-<version>.zip, leaving out sw.js (never registered on itch, see
// src/ui/onItch.ts) and the Passport bridge page (the itch copy's storage is its own).
//   npm run build && node scripts/itch-zip.mjs
// Then upload it on the game's itch.io edit page (docs/ITCH.md). Plain Node, no packages.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DIST = path.join(ROOT, 'dist');
const SKIP = new Set(['sw.js', 'passport-stamp.html']);
const LIMIT = { files: 1000, total: 500 * 1024 * 1024, one: 200 * 1024 * 1024 };
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/meta/version.json'), 'utf8')).version;
if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('no dist/index.html: run npm run build first');

const walk = (rel) => {
  const abs = path.join(DIST, rel);
  if (fs.statSync(abs).isFile()) return SKIP.has(rel) ? [] : [rel];
  return fs.readdirSync(abs).sort().flatMap((n) => (n.startsWith('.') ? [] : walk(rel ? `${rel}/${n}` : n)));
};
const list = walk('');

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

const parts = [];
const central = [];
let offset = 0;
let total = 0;
const STORE = /\.(mp3|ogg|jpg|jpeg|png|webp|glb|ktx2|woff2?)$/i; // already squeezed
for (const rel of list) {
  const data = fs.readFileSync(path.join(DIST, rel));
  total += data.length;
  if (data.length > LIMIT.one) throw new Error(`${rel} is over itch's 200 MB a file`);
  const deflate = !STORE.test(rel);
  const body = deflate ? zlib.deflateRawSync(data, { level: 9 }) : data;
  const name = Buffer.from(rel, 'utf8');
  const crc = crc32(data);
  const method = deflate ? 8 : 0;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(method, 8);
  local.writeUInt16LE(0, 10); local.writeUInt16LE(0x21, 12);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(name.length, 26);
  const cen = Buffer.alloc(46);
  cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8); cen.writeUInt16LE(method, 10);
  cen.writeUInt16LE(0, 12); cen.writeUInt16LE(0x21, 14); cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(body.length, 20); cen.writeUInt32LE(data.length, 24);
  cen.writeUInt16LE(name.length, 28); cen.writeUInt32LE(offset, 42);
  parts.push(local, name, body);
  central.push(cen, name);
  offset += 30 + name.length + body.length;
}
if (list.length > LIMIT.files) throw new Error(`${list.length} files: itch takes 1,000 at most`);
if (total > LIMIT.total) throw new Error("over itch's 500 MB unpacked");
const cenBuf = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(list.length, 8); end.writeUInt16LE(list.length, 10);
end.writeUInt32LE(cenBuf.length, 12); end.writeUInt32LE(offset, 16);
const out = path.join(ROOT, 'itch', `season-ticket-${version}.zip`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, Buffer.concat([...parts, cenBuf, end]));
console.log(`${path.relative(ROOT, out)}: ${list.length} files, ${(total / 1048576).toFixed(1)} MB unpacked, ${(fs.statSync(out).size / 1048576).toFixed(1)} MB zipped`);
