// 1024x1024 앱 아이콘 소스 PNG 생성 스크립트 (개발용)
// 사용법: node gen-icon.js app-icon.png && npx tauri icon icons/app-icon.png
'use strict';
const zlib = require('zlib');
const fs = require('fs');

const W = 1024, H = 1024;
const bg = [0x1a, 0x1a, 0x2e, 255];
const circle = [0x63, 0x66, 0xf1, 255];
const white = [255, 255, 255, 255];

const cx = W / 2, cy = H / 2, r = 440;
// 삼각형(재생/다음 모양) 꼭짓점
const tri = [[430, 340], [430, 684], [690, 512]];

function inTriangle(px, py, [a, b, c]) {
  const s = (p1, p2, p) => (p[0] - p2[0]) * (p1[1] - p2[1]) - (p1[0] - p2[0]) * (p[1] - p2[1]);
  const d1 = s(a, b, [px, py]), d2 = s(b, c, [px, py]), d3 = s(c, a, [px, py]);
  const neg = (d1 < 0) || (d2 < 0) || (d3 < 0);
  const pos = (d1 > 0) || (d2 > 0) || (d3 > 0);
  return !(neg && pos);
}

const raw = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  raw[y * (1 + W * 4)] = 0; // filter: none
  for (let x = 0; x < W; x++) {
    const dx = x - cx, dy = y - cy;
    let px = bg;
    if (dx * dx + dy * dy <= r * r) px = circle;
    if (inTriangle(x, y, tri)) px = white;
    const o = y * (1 + W * 4) + 1 + x * 4;
    raw[o] = px[0]; raw[o + 1] = px[1]; raw[o + 2] = px[2]; raw[o + 3] = px[3];
  }
}

const crcTable = [];
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8;  // bit depth
ihdr[9] = 6;  // color type RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
fs.writeFileSync(process.argv[2] || 'app-icon.png', png);
console.log('written', process.argv[2] || 'app-icon.png', png.length, 'bytes');
