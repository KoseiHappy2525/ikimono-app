// Kiwi Maru（@fontsource/kiwi-maru, OFL-1.1）のうち、アプリで使う字を含む分割ファイルだけを読む CSS を作る。
// 全部（2つの太さで約7.6MB）を PWA に取り込むと重いので、子ども向けの文に出てくる字の分だけにしぼる。
// 使い方：文言を変えたら  node scripts/gen-fonts.mjs  → src/fonts.css を作り直す。
// 入っていない字（子どもが打った漢字など）は styles.css の次のフォント（ヒラギノ丸ゴ）で出る。
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const pkg = join(root, 'node_modules/@fontsource/kiwi-maru');
const WEIGHTS = ['400', '500'];

// アプリの文に出てくる字（src の .ts と index.html）。ASCII の数字・記号も入れておく。
const used = new Set();
const add = (s) => { for (const ch of s) used.add(ch.codePointAt(0)); };
// コメント（研究用の漢字のメモ）は表示されないので数えない
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1').replace(/<!--[\s\S]*?-->/g, '');
const walk = (dir) => {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (/\.(ts|html)$/.test(f.name)) add(strip(readFileSync(p, 'utf8')));
  }
};
walk(join(root, 'src'));
add(readFileSync(join(root, 'index.html'), 'utf8'));
for (let c = 0x20; c < 0x7f; c++) used.add(c);

const inRange = (range) => range.split(',').some((r) => {
  const [a, b] = r.trim().replace(/^U\+/i, '').split('-').map((h) => parseInt(h, 16));
  for (const c of used) if (c >= a && c <= (b ?? a)) return true;
  return false;
});

let css = '/* scripts/gen-fonts.mjs が作るファイル（手で直さない）。Kiwi Maru © The Kiwi Maru Project Authors, SIL OFL 1.1 */\n';
let files = 0;
for (const w of WEIGHTS) {
  const src = readFileSync(join(pkg, `${w}.css`), 'utf8');
  for (const block of src.match(/@font-face\s*{[^}]*}/g)) {
    const range = block.match(/unicode-range:\s*([^;]+);/)[1];
    if (!inRange(range)) continue;
    const file = block.match(/url\(\.\/files\/([^)]+\.woff2)\)/)[1];
    css += `@font-face{font-family:'Kiwi Maru';font-style:normal;font-display:swap;font-weight:${w};src:url(../node_modules/@fontsource/kiwi-maru/files/${file}) format('woff2');unicode-range:${range}}\n`;
    files++;
  }
}
writeFileSync(join(root, 'src/fonts.css'), css);
console.log(`src/fonts.css: ${files} files（${used.size} 字から）`);
