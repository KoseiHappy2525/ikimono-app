/* アイコン生成（PWA / Add to Home Screen 用）。
   使い方: node scripts/gen-icons.mjs
   ダンゴムシ（アプリの bugSVG と同じ形）を navy、背景は brand yellow。 */
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'public');
mkdirSync(join(OUT, 'icons'), { recursive: true });

function bug() {
  return `
    <ellipse cx="21" cy="15" rx="17" ry="10.5" fill="#4a4a7a"/>
    ${[12, 17, 22, 27, 32].map(x => `<path d="M${x} 5.5 Q${x - 2} 15 ${x} 24.5" stroke="#ffffff" stroke-opacity=".4" stroke-width="1" fill="none"/>`).join('')}
    <circle cx="6.5" cy="13" r="1.7" fill="#ffffff"/>`;
}
function icon(scale) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <rect width="512" height="512" rx="104" fill="#ecc92e"/>
    <g transform="translate(256 262) scale(${scale}) translate(-20 -14)">${bug()}</g>
  </svg>`;
}

const any = Buffer.from(icon(7.6));       // 通常（フルブリード）
const maskable = Buffer.from(icon(5.8));  // マスカブル（セーフゾーン内に小さめ）

async function png(svg, size, path) {
  await sharp(svg).resize(size, size).png().toFile(join(OUT, path));
  console.log('wrote', path, size);
}

await png(any, 192, 'icons/icon-192.png');
await png(any, 512, 'icons/icon-512.png');
await png(maskable, 512, 'icons/icon-maskable-512.png');
await png(any, 180, 'apple-touch-icon.png');
console.log('done');
