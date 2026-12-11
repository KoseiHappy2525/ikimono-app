import './styles.css';
import { putAudio, getAudio, deleteAudio, clearAudio, persistStorage, type AudioRecord } from './db';
import { Recorder, recordingSupported, checkMic } from './recorder';
import { buildZip } from './export';
import { stageAuto } from './stage';
import { ttsSupported, speak, cancelSpeech } from './speech';
import { CREATURES, PARTS } from './content'; // 生き物・パーツの中身（P1-8: データ外部化）

// ビルド時刻（vite.config.ts の define で埋め込み）。画面の版表示に使う。
declare const __BUILD_ID__: string;
const BUILD_ID = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';

/* いきものに きいて みよう — 試作（prototype_index.html）からの移植。
   P0-1: フローと見た目を試作のまま移植。
   P0-2: 録音を getUserMedia + MediaRecorder + IndexedDB で実装。
   P0-3: 読み上げを Web Speech API（speechSynthesis, src/speech.ts）で実装。
   P0-5: 記録の ZIP 書き出し（src/export.ts）。
   PWA（P0-4）・研究者画面の入口変更（P0-6）・再開（P0-7）は後続で対応する。 */

/* 1回の録音の安全上限（ミリ秒）。指示書 9 章で上限時間は未決（目安2分）のため、
   暴走防止の安全弁として 3 分で自動停止する。確定したらここを調整する。 */
const MAX_REC_MS = 180000;

// =====================================================================
// 以下、prototype_index.html の <script> をそのまま移植（モジュール化のみ）
// =====================================================================

const KEY = 'kansatsu-app-v2';
const UI_KEY = 'kansatsu-ui-v1'; // 画面などのUI状態（P0-7: 途中再開）
const STEPS = ['じゅんび', 'よそう', 'みる', 'けっか', 'かえる'];
const STEP_OF: Record<string, number> = { set: 0, junbi: 0, yosou: 1, kansatsu: 2, kekka: 3, kaeru: 4 };
const RATE: Record<string, string> = { hit: 'ぴったり あたった', near: 'ちょっと ちがった', miss: 'ぜんぜん ちがった' };
const CHG: Record<string, string> = {
  rot: 'パーツを まわす', start: 'スタートを かえる', gate: 'ふさぐ でぐちを かえる',
  swap: 'へやを いれかえる', bug: 'ちがう こに する', own: 'じぶんで かんがえた'
};
const VARIANT: Record<string, string> = { A: 'おおきい こ', B: 'ちいさい こ', C: 'べつの こ' };
const STAMPS = ['えっ！', 'やっぱり！', 'なんで？', 'おもしろい！', 'もう いっかい！'];
const PENS = ['#222222', '#2b8fd6', '#e4572e', '#3a9d5d', '#ecc92e'];
const STAGE = ['0 見たままを言う', '1 予想とのズレに気づく', '2 自分なりに解釈する', '3 解釈を確かめに行く'];
const RECQ = 'きょう わかった こと、なんでも おしえて！';

// 生き物・パーツの中身は src/content/ に外部化（P1-8）。ここでは import して使う。
// でぐち（ゲート）の位置。冊子パーツA（SVG「アートボード7」の迷路）を 100×100 に正規化した実寸。
// 迷路の下は通路が3か所: B0=ひだり端(x18)=スタート, B1=中央(x50), B2=中央右(x80)=でぐち。
// ひだり2か所(L1/L2), みぎ1か所(R1) も でぐち。冊子ページ7で「スタート」は下の左端。
const OP: Record<string, any> = {
  B0: { r: [13.7, 96.8, 9, 3.2], s: [18.2, 91], o: [18.2, 105], d: 'b' },
  L1: { r: [0, 14.4, 3.3, 11], s: [8, 19.9], o: [-5, 19.9], d: 'l' }, L2: { r: [0, 34.2, 3.3, 11], s: [8, 39.7], o: [-5, 39.7], d: 'l' },
  R1: { r: [96.7, 14.4, 3.3, 11], s: [92, 19.9], o: [105, 19.9], d: 'r' }, B1: { r: [45.5, 96.8, 9, 3.2], s: [50, 91], o: [50, 105], d: 'b' },
  B2: { r: [75.5, 96.8, 9, 3.2], s: [80, 91], o: [80, 105], d: 'b' }
};

let store: any = { pid: '', sessions: [] };
try { const raw = localStorage.getItem(KEY); if (raw) store = Object.assign(store, JSON.parse(raw)); } catch (e) {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {} };
persistStorage(); // 保存が消えにくくなるよう永続化を要求（結果は使わない）

const S: any = { screen: 'intro', setStep: 0, cmp: false, memo: null, memoPen: PENS[0], err: '', jtool: 'start', creature: null, howto: false, confirmReset: false, timer: null,
  recording: false, recStartAt: 0, recErr: '', micDenied: false, micCheck: '' };
const app = document.getElementById('app')!;
const esc = (v: any) => String(v ?? '').replace(/[&<>"']/g, (c: string) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]);
const sess = () => { const s = store.sessions[store.sessions.length - 1]; return s && !s.endedAt ? s : null; };
const run = () => { const s = sess(); return s && s.runs.length ? s.runs[s.runs.length - 1] : null; };
const tri = () => { const r = run(); return r ? r.trials[r.trials.length - 1] : null; };
const part = () => PARTS[run().part];
// 研究者画面の表示用。内容差し替えで消えたキーの古い記録でも落ちないよう、名前が無ければキーを出す。
const partName = (k: string) => (PARTS[k] ? PARTS[k].name : k);
const creatureName = (k: string) => (CREATURES[k] ? CREATURES[k].name : k); // 旧 'waraji' など消えたキーの記録用
// よそうをタップ予想にするパーツ（しめり=tray / いろ=pair / えさ=food）。
const isTap = (p: any) => p && (p.map === 'tray' || p.map === 'pair' || p.map === 'food');
// みる・けっか も「部屋タップ」で くらべる（しめり・いろ）。えさ(food)は みる=あつまった/あつまらなかった なので別。
const isTapRoom = (p: any) => p && (p.map === 'tray' || p.map === 'pair');
const ev = (type: string, data?: any) => { const s = sess(); if (!s) return; s.events.push(Object.assign({ t: Date.now(), screen: S.screen, run: s.runs.length, type }, data || {})); save(); };

function newTrial(prev?: any) {
  return { n: prev ? prev.n + 1 : 1, rot: prev ? prev.rot : 0, swap: prev ? prev.swap : false,
    gates: prev ? Object.assign({}, prev.gates) : { B0: 'start', L1: 'close', L2: 'close', R1: 'open', B1: 'open', B2: 'open' },
    bug: prev ? prev.bug : 'A', pred: [], res: [], rating: null, changes: [], ownText: '', obsStart: null, obsEnd: null, outcome: null,
    predRoom: null, resRoom: null };  // tray(しめり)のタップ予想／実際のへや（0/1。うごかなかった=null）
}

function star(cx: number, cy: number, r: number) {
  let p = '';
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; p += (i ? 'L' : 'M') + (cx + rr * Math.cos(a)).toFixed(2) + ' ' + (cy + rr * Math.sin(a)).toFixed(2); }
  return p + 'Z';
}
const poly = (st: any, dash?: boolean) => `<polyline points="${st.p.map((q: any) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')}" fill="none" stroke="${st.c}" stroke-width="${st.w}" stroke-linecap="round" stroke-linejoin="round"${dash ? ' stroke-dasharray="2.5 2.5" opacity=".75"' : ''}/>`;
const startMark = (x: number, y: number) => `<circle cx="${x}" cy="${y}" r="5.2" fill="#ecc92e"/><path d="${star(x, y, 3.6)}" fill="#222222"/>`;
// タップ予想の「わく」。濃い赤青の部屋でも見えるよう、白フチ＋色芯の二重線にする。
const roomRing = (x: number, y: number, w: number, h: number, core: string) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="none" stroke="#ffffff" stroke-width="3.6"/>`
  + `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="none" stroke="${core}" stroke-width="2"/>`;
// 背景色が濃いか（文字を白にするか）を判定。部屋の色ラベルに使う。
const isDark = (hex: string) => {
  const h = hex.replace('#', ''); const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b < 140;
};

// 冊子パーツA（SVG「アートボード7」左の迷路：枠143.64,279.14 / 146.45角）を
// 100×100 に正規化してトレース。scale(100/146.45) → 0.68283、原点を枠左上へ。
const MAZE_WALLS = `<g transform="scale(0.68283) translate(-143.64 -279.14)" fill="#cbcbcb">`
  + `<path d="M162.54,374.13v46.73s-11.95-.02-11.95-.02c-1.21,0-2.19-.99-2.19-2.2v-73.29h60.74v28.78H162.54Z"/>`
  + `<rect x="224.67" y="344.87" width="28.01" height="75.97"/>`
  + `<path d="M283.36,420.83l-14.52-.04v-104.51h16.47v102.6C285.31,419.96,284.44,420.83,283.36,420.83Z"/>`
  + `<rect x="148.4" y="316.28" width="104.28" height="13.26"/>`
  + `<path d="M151.18,283.81h131.3c1.56,0,2.83,1.27,2.83,2.83v13.54h-136.91v-13.59C148.4,285.05,149.64,283.81,151.18,283.81Z"/>`
  + `<rect x="177.97" y="389.4" width="30.49" height="31.43"/></g>`;
function mazeG(t: any, o: any) {
  // 枠（#b9b9b9）＋白い通路＋壁（#cbcbcb）：冊子の見た目に合わせる。
  // 回転は「3×3迷路の中の壁」だけ。枠・でぐち・スタートは固定（＝スタートと出口の位置はそのまま、通路だけ変わる）。
  let g = `<rect x="0" y="0" width="100" height="100" rx="4.1" fill="#b9b9b9"/>`
    + `<rect x="3.2" y="3.2" width="93.6" height="93.6" rx="1.9" fill="#ffffff"/>`
    + `<g transform="rotate(${t.rot} 50 50)">${MAZE_WALLS}</g>`;
  for (const k in OP) {
    const op = OP[k], st = t.gates[k], r = op.r;
    g += `<rect x="${r[0]}" y="${r[1]}" width="${r[2]}" height="${r[3]}" fill="#ffffff"/>`;
    if (st === 'close') g += `<rect x="${r[0]}" y="${r[1]}" width="${r[2]}" height="${r[3]}" fill="#e4572e"${o.blink ? ' class="blink"' : ''}/>`;
    if (st === 'open') { const [x, y] = op.o, d = op.d; g += `<path d="${d === 'l' ? `M${x + 3} ${y - 3}L${x - 2} ${y}L${x + 3} ${y + 3}Z` : d === 'r' ? `M${x - 3} ${y - 3}L${x + 2} ${y}L${x - 3} ${y + 3}Z` : `M${x - 3} ${y - 3}L${x} ${y + 2}L${x + 3} ${y - 3}Z`}" fill="#5fb8b0"/>`; }
    if (st === 'start' && !o.bare) g += startMark(op.s[0], op.s[1]);
    if (o.edit) g += `<rect data-op="${k}" x="${op.o[0] - 8}" y="${op.o[1] - 8}" width="16" height="16" fill="transparent" style="cursor:pointer"/>`;
  }
  return g;
}
// じゅんび1/2「おきかた」用：4×4グリッドに 3×3迷路パーツ＋扉パーツ（でぐち）が
// 上から落ちてハマる図（冊子アートボード6どおり）。ゲームのなぞり画面はフル表示(mazeG)のまま。
function mazeOkikataSVG(t: any) {
  const C = 25; // 1マス
  // 4×4 グリッド（うすいマス＝スロット）
  let grid = '';
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++)
    grid += `<rect x="${c * C + 1.5}" y="${r * C + 1.5}" width="${C - 3}" height="${C - 3}" rx="3" fill="#ececec"/>`;
  // 3×3 迷路パーツ（枠＋壁＋でぐちの白い開口。状態マークは無し）を 0.75 倍で左上に。
  let openings = '';
  for (const k in OP) { const r = OP[k].r; openings += `<rect x="${r[0]}" y="${r[1]}" width="${r[2]}" height="${r[3]}" fill="#ffffff"/>`; }
  const mazePiece = `<rect x="0" y="0" width="100" height="100" rx="4.1" fill="#b9b9b9"/>`
    + `<rect x="3.2" y="3.2" width="93.6" height="93.6" rx="1.9" fill="#ffffff"/>`
    + `<g transform="rotate(${t.rot} 50 50)">${MAZE_WALLS}</g>${openings}`;
  // scale(縮小)と dropin(落下アニメ)は別の<g>に分ける。
  // 同じ要素だと .dropin の transform(translateY) が scale を上書きして全面(4×4)になってしまう。
  const maze = `<g transform="scale(0.75)"><g class="dropin">${mazePiece}</g></g>`;
  // 扉パーツ（でぐち）：白い角丸タイル。少しずつ遅れて落ちる。
  const tile = (x: number, y: number, w: number, h: number, delay: number, star?: boolean) =>
    `<g class="dropin" style="animation-delay:${delay}s"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="#ffffff" stroke="#cbcbcb" stroke-width="2.5"/>${star ? startMark(x + w / 2, y + h / 2) : ''}</g>`;
  const doors = tile(1.5, 76.5, 22, 22, 0.15, true)        // 左下 1×1 = スタート
    + tile(76.5, 1.5, 22, 22, 0.3)                          // 右上 1×1 = でぐち
    + tile(26.5, 76.5, 47, 22, 0.45);                       // 下中央 1×2 = でぐち
  return `<svg class="map" viewBox="-10 -10 120 120" role="img" aria-label="わかれみちの おきかた">${grid}${maze}${doors}</svg>`;
}
// じゅんび1/2「おきかた」用（部屋型）：4×4グリッドに 2部屋モジュール(1×2)＋スタートタイル(1×1)が
// 上から落ちてハマる図（冊子アートボード8・10どおり）。ゲームのちず(roomsG)はフル表示のまま。
// ※冊子では しめり=連結1×2 / いろ=分離2枚 と描き分けるが、アプリの地図は全パーツ共通（2部屋＋通路＋★）
//   なので、おきかたも連結モジュールに統一している。
function roomsOkikataSVG(t: any, p: any) {
  const C = 25;
  let grid = '';
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++)
    grid += `<rect x="${c * C + 1.5}" y="${r * C + 1.5}" width="${C - 3}" height="${C - 3}" rx="3" fill="#ececec"/>`;
  // 2部屋モジュール（1×2）: グレーのトレイに2つの部屋（色＝パーツの左右の色）。row1 / cols0-1。
  const ord = t.swap ? [1, 0] : [0, 1];
  const cell = (cx: number, i: number) =>
    `<rect x="${cx}" y="28.5" width="20" height="18" rx="2.5" fill="${p.cols[ord[i]]}"/>`
    + `<text x="${cx + 10}" y="39.5" text-anchor="middle" font-size="4.6" font-weight="800" fill="${isDark(p.cols[ord[i]]) ? '#ffffff' : '#222222'}">${p.rooms[ord[i]]}</text>`;
  const roomMod = `<g class="dropin"><rect x="1.5" y="26.5" width="47" height="22" rx="4" fill="#cfcfcf" stroke="#bdbdbd" stroke-width="1.5"/>${cell(3.5, 0)}${cell(26, 1)}</g>`;
  // スタートタイル（1×1）: 白いタイル＋★。少し遅れて落ちる。row3 / col1。
  const startTile = `<g class="dropin" style="animation-delay:.3s"><rect x="26.5" y="76.5" width="22" height="22" rx="4" fill="#ffffff" stroke="#cbcbcb" stroke-width="2.5"/>${startMark(37.5, 87.5)}</g>`;
  return `<svg class="map" viewBox="-10 -10 120 120" role="img" aria-label="${p.name}の おきかた">${grid}${roomMod}${startTile}</svg>`;
}
function roomsG(t: any, p: any, o: any) {
  const ord = t.swap ? [1, 0] : [0, 1];
  let g = `<rect x="0" y="0" width="100" height="100" rx="5" fill="#c9c9c9"/><rect x="1.5" y="1.5" width="97" height="97" rx="4" fill="none" stroke="#b3b3b3" stroke-width="3"/>`;
  g += `<rect x="46" y="66" width="8" height="30" fill="#fff"/><rect x="20" y="62" width="60" height="8" fill="#fff"/><rect x="20" y="54" width="8" height="10" fill="#fff"/><rect x="72" y="54" width="8" height="10" fill="#fff"/>`;
  [[6, ord[0]], [54, ord[1]]].forEach(([x, i]) => {
    g += `<rect x="${x}" y="8" width="40" height="48" rx="3" fill="${p.cols[i]}"${o.blink ? ' class="blink"' : ''}/>`;
    g += `<text x="${x + 20}" y="34" text-anchor="middle" font-size="7.5" font-weight="800" fill="${isDark(p.cols[i]) ? '#ffffff' : '#222222'}">${p.rooms[i]}</text>`;
  });
  return g + (o.bare ? '' : startMark(50, 88));
}
// しめり用の地図：実物キット shimeri_3x1（仕切りのない横長トレイ＋中央下の開口）＋ 1×1スタート。
// 3セル＝ひだり(rooms[0]) / まんなか「みち」(中立) / みぎ(rooms[1])。★は中央下の1×1から入る。
function trayG(t: any, p: any, o: any) {
  const ord = t.swap ? [1, 0] : [0, 1];
  const cellX = (absRoom: number) => (ord[0] === absRoom ? 8 : 68); // そのへやが いま 左(8)か 右(68)か
  let g = `<rect x="3" y="16" width="94" height="44" rx="5" fill="#c9c9c9"/><rect x="5" y="18" width="90" height="40" rx="3" fill="none" stroke="#b3b3b3" stroke-width="2.5"/>`;
  const roomCell = (x: number, i: number) =>
    `<rect x="${x}" y="22" width="24" height="32" rx="3" fill="${p.cols[ord[i]]}"${o.blink ? ' class="blink"' : ''}/>`
    + `<text x="${x + 12}" y="41" text-anchor="middle" font-size="6.5" font-weight="800" fill="${isDark(p.cols[ord[i]]) ? '#ffffff' : '#222222'}">${p.rooms[ord[i]]}</text>`;
  g += roomCell(8, 0);                                                            // ひだりの へや
  g += `<rect x="38" y="22" width="24" height="32" rx="3" fill="#f1f1f1"/>`;      // まんなか＝ラベルなし（みちの空き）
  g += roomCell(68, 1);                                                           // みぎの へや
  g += `<rect x="38" y="72" width="24" height="22" rx="3" fill="#ffffff" stroke="#b3b3b3" stroke-width="2.5"/>`; // 中央下の 1×1 スタート
  g += `<rect x="44" y="52" width="12" height="24" fill="#ffffff"/>`;             // 中央の開口→スタートへの通路
  if (!o.bare) g += startMark(50, 83);
  // よそう＝くろいわく／じっさい＝あおいわく（タップ予想の結果を へやに表示）
  const ring = (absRoom: number, color: string, pad: number) => roomRing(cellX(absRoom) - pad, 22 - pad, 24 + pad * 2, 32 + pad * 2, color);
  if (o.pred && t.predRoom != null) g += ring(t.predRoom, '#222222', 1.5);
  if (o.res && t.resRoom != null) g += ring(t.resRoom, '#2b8fd6', 4);
  if (o.tap) {                                                                    // よそう画面：へやをタップで予想
    g += `<rect data-act="pickRoom" data-v="${ord[0]}" x="6" y="20" width="28" height="36" fill="transparent" style="cursor:pointer"/>`;
    g += `<rect data-act="pickRoom" data-v="${ord[1]}" x="66" y="20" width="28" height="36" fill="transparent" style="cursor:pointer"/>`;
  }
  return g;
}
// しめり じゅんび1/2「おきかた」：4×4グリッドに 3×1トレイ(row1/cols0-2)＋1×1スタート(row2/col1=まんなかの真下)が落ちる。
function trayOkikataSVG(t: any, p: any) {
  const C = 25;
  let grid = '';
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++)
    grid += `<rect x="${c * C + 1.5}" y="${r * C + 1.5}" width="${C - 3}" height="${C - 3}" rx="3" fill="#ececec"/>`;
  const ord = t.swap ? [1, 0] : [0, 1];
  const cell = (cx: number, i: number) =>
    `<rect x="${cx}" y="28.5" width="20" height="18" rx="2.5" fill="${p.cols[ord[i]]}"/>`
    + `<text x="${cx + 10}" y="39.5" text-anchor="middle" font-size="4.6" font-weight="800" fill="${isDark(p.cols[ord[i]]) ? '#ffffff' : '#222222'}">${p.rooms[ord[i]]}</text>`;
  const mid = `<rect x="27.5" y="28.5" width="20" height="18" rx="2.5" fill="#f1f1f1"/>`; // まんなか＝ラベルなし
  const tray = `<g class="dropin"><rect x="1.5" y="26.5" width="72" height="22" rx="4" fill="#cfcfcf" stroke="#bdbdbd" stroke-width="1.5"/>${cell(3.5, 0)}${mid}${cell(51.5, 1)}</g>`;
  const startTile = `<g class="dropin" style="animation-delay:.3s"><rect x="26.5" y="51.5" width="22" height="22" rx="4" fill="#ffffff" stroke="#cbcbcb" stroke-width="2.5"/>${startMark(37.5, 62.5)}</g>`;
  return `<svg class="map" viewBox="-10 -10 120 120" role="img" aria-label="${p.name}の おきかた">${grid}${tray}${startTile}</svg>`;
}
// いろ用の地図：実物キット「色パーツ1/2（縦長1×2の部屋）が左右、その間(下)に 1×1スタート」。
// 左右の部屋をタップして よそう／じっさい を記録（しめりと同じタップ方式）。
function pairG(t: any, p: any, o: any) {
  const ord = t.swap ? [1, 0] : [0, 1];
  const roomX = (absRoom: number) => (ord[0] === absRoom ? 4 : 66); // そのへやが いま 左(4)か 右(66)か
  const room = (x: number, i: number) =>
    `<rect x="${x}" y="6" width="30" height="74" rx="4" fill="${p.cols[ord[i]]}"${o.blink ? ' class="blink"' : ''}/>`
    + `<text x="${x + 15}" y="26" text-anchor="middle" font-size="6.5" font-weight="800" fill="${isDark(p.cols[ord[i]]) ? '#ffffff' : '#222222'}">${p.rooms[ord[i]]}</text>`;
  let g = room(4, 0) + room(66, 1);                                               // 左右の 縦長(1×2) 部屋
  g += `<rect x="37" y="50" width="26" height="26" rx="3" fill="#ffffff" stroke="#b3b3b3" stroke-width="2.5"/>`; // 間(下)の 1×1 スタート
  g += `<rect x="30" y="56" width="12" height="14" fill="#ffffff"/><rect x="58" y="56" width="12" height="14" fill="#ffffff"/>`; // 左右の部屋への開口（通路）
  if (!o.bare) g += startMark(50, 63);
  const ring = (absRoom: number, color: string, pad: number) => roomRing(roomX(absRoom) - pad, 6 - pad, 30 + pad * 2, 74 + pad * 2, color);
  if (o.pred && t.predRoom != null) g += ring(t.predRoom, '#222222', 1.5);
  if (o.res && t.resRoom != null) g += ring(t.resRoom, '#2b8fd6', 4);
  if (o.tap) {
    g += `<rect data-act="pickRoom" data-v="${ord[0]}" x="2" y="4" width="34" height="78" fill="transparent" style="cursor:pointer"/>`;
    g += `<rect data-act="pickRoom" data-v="${ord[1]}" x="64" y="4" width="34" height="78" fill="transparent" style="cursor:pointer"/>`;
  }
  return g;
}
// いろ じゅんび1/2「おきかた」：4×4グリッドに 縦1×2の部屋が左右(col0/col2)＋間(col1/row1)に 1×1スタートが落ちる。
function pairOkikataSVG(t: any, p: any) {
  const C = 25;
  let grid = '';
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++)
    grid += `<rect x="${c * C + 1.5}" y="${r * C + 1.5}" width="${C - 3}" height="${C - 3}" rx="3" fill="#ececec"/>`;
  const ord = t.swap ? [1, 0] : [0, 1];
  const room = (x: number, i: number, delay: number) =>
    `<g class="dropin" style="animation-delay:${delay}s"><rect x="${x}" y="1.5" width="22" height="47" rx="4" fill="${p.cols[ord[i]]}"/>`
    + `<text x="${x + 11}" y="15" text-anchor="middle" font-size="4.6" font-weight="800" fill="${isDark(p.cols[ord[i]]) ? '#ffffff' : '#222222'}">${p.rooms[ord[i]]}</text></g>`;
  const rooms = room(1.5, 0, 0) + room(51.5, 1, 0.15);                            // 左右の 縦1×2 部屋（col0 / col2）
  const startTile = `<g class="dropin" style="animation-delay:.35s"><rect x="26.5" y="26.5" width="22" height="22" rx="4" fill="#ffffff" stroke="#cbcbcb" stroke-width="2.5"/>${startMark(37.5, 37.5)}</g>`; // 間(col1/row1)の 1×1
  return `<svg class="map" viewBox="-10 -10 120 120" role="img" aria-label="${p.name}の おきかた">${grid}${rooms}${startTile}</svg>`;
}
// えさ用の地図：実物キット「えさパーツ3x3」＝ U字（左の列3マス・右の列3マス・下の真ん中1マス）。
// 中央と上の真ん中は穴。中はひとつながりのU字の通路で、左右の腕の上端(左上・右上)に くぼみ＝あまい/しょっぱい。
// 中央の穴に 1×1スタートを置き、穴の下側の開口から 下の通路へ出る（★→下→左右→腕を上がって えさ）。
// あつまると おもう えさを タップして よそう。みる=あつまった/あつまらなかった なので じっさいのわくは無し。
const FOOD_WELL_X = [6, 70];                  // 左・右の くぼみ（腕の上端）の x
function foodG(t: any, p: any, o: any) {
  const ord = t.swap ? [1, 0] : [0, 1];      // ord[0]=左の えさの絶対index, ord[1]=右
  const wellX = (absFood: number) => (ord[0] === absFood ? FOOD_WELL_X[0] : FOOD_WELL_X[1]);
  let g = `<path d="M2 2H34V66H66V2H98V98H2Z" fill="#c9c9c9" stroke="#b3b3b3" stroke-width="2.5" stroke-linejoin="round"/>`; // U字の本体（かべ）
  g += `<path d="M6 6H30V70H70V6H94V94H6Z" fill="#f1f1f1"/>`;                       // U字の通路（ゆか）
  g += `<rect x="44" y="60" width="12" height="13" fill="#f1f1f1"/>`;                 // 穴の下側の開口（スタート→下の通路）
  [0, 1].forEach(i => {                       // i=0は左の腕, i=1は右の腕
    const x = FOOD_WELL_X[i], abs = ord[i];
    g += `<rect x="${x}" y="6" width="24" height="26" rx="2" fill="${p.cols[abs]}"${o.blink ? ' class="blink"' : ''}/>`; // くぼみ（えさ）
    g += `<text x="${x + 12}" y="21" text-anchor="middle" font-size="4.8" font-weight="800" fill="${isDark(p.cols[abs]) ? '#ffffff' : '#222222'}">${p.rooms[abs]}</text>`;
  });
  g += `<rect x="37" y="37" width="26" height="26" rx="3" fill="#ffffff" stroke="#b3b3b3" stroke-width="2.5"/>`; // 中央の穴に置く 1×1 スタート
  g += `<rect x="45" y="60" width="10" height="6" fill="#ffffff"/>`;                  // スタートの下の口（開口とつなぐ）
  if (!o.bare) g += startMark(50, 50);
  if (o.pred && t.predRoom != null) g += roomRing(wellX(t.predRoom) - 1.5, 4.5, 27, 29, '#222222'); // 予想した えさに くろいわく
  if (o.res && t.resRoom != null) g += roomRing(wellX(t.resRoom) - 4, 2, 32, 34, '#2b8fd6');          // あつまった えさに あおいわく
  if (o.tap) [0, 1].forEach(i => { g += `<rect data-act="pickRoom" data-v="${ord[i]}" x="${FOOD_WELL_X[i] - 4}" y="2" width="32" height="64" fill="transparent" style="cursor:pointer"/>`; });
  return g;
}
// えさ じゅんび1/2「おきかた」：4×4グリッドに U字の えさパーツ(cols0-2/rows0-2、中央と上の真ん中は穴)が落ち、
// つぎに 中央(col1/row1)へ 1×1スタートが落ちる。上の真ん中(col1/row0)は 空いたまま。
function foodOkikataSVG(t: any, p: any) {
  const C = 25;
  let grid = '';
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++)
    grid += `<rect x="${c * C + 1.5}" y="${r * C + 1.5}" width="${C - 3}" height="${C - 3}" rx="3" fill="#ececec"/>`;
  const ord = t.swap ? [1, 0] : [0, 1];
  const well = (x: number, abs: number) => `<rect x="${x}" y="4" width="17" height="17" rx="2" fill="${p.cols[abs]}"/>`;
  const u = `<g class="dropin"><path d="M1.5 1.5H24V50H51V1.5H73.5V73.5H1.5Z" fill="#cfcfcf" stroke="#bdbdbd" stroke-width="1.5" stroke-linejoin="round"/>`
    + `<path d="M4 4H21V53H54V4H71V71H4Z" fill="#e3e3e3"/>${well(4, ord[0])}${well(54, ord[1])}`
    + `<rect x="33.5" y="49" width="8" height="5" fill="#e3e3e3"/></g>`;          // 開口
  const startTile = `<g class="dropin" style="animation-delay:.3s"><rect x="26.5" y="26.5" width="22" height="22" rx="4" fill="#ffffff" stroke="#cbcbcb" stroke-width="2.5"/>${startMark(37.5, 37.5)}</g>`;
  return `<svg class="map" viewBox="-10 -10 120 120" role="img" aria-label="${p.name}の おきかた">${grid}${u}${startTile}</svg>`;
}
function mapSVG(t: any, o?: any) {
  o = o || {};
  const p = PARTS[o.part || run().part];
  const base = p.map === 'maze' ? mazeG(t, o) : p.map === 'tray' ? trayG(t, p, o) : p.map === 'pair' ? pairG(t, p, o) : p.map === 'food' ? foodG(t, p, o) : roomsG(t, p, o);
  let s = '';
  if (o.pred) t.pred.forEach((st: any) => s += poly(st, o.res));
  if (o.res) t.res.forEach((st: any) => s += poly(st));
  return `<svg class="${o.cls === undefined ? 'map' : o.cls}" ${o.id ? `id="${o.id}"` : ''} viewBox="-10 -10 120 120" role="img" aria-label="${p.name}の ちず">${base}<g id="${o.id ? o.id + '-ink' : ''}">${s}</g></svg>`;
}

function bugSVG(w: number, ck?: string, v?: string) {
  const key = ck || (run() && run().creature) || 'dango';
  const c = CREATURES[key] || CREATURES.dango, k = ({ A: 1, B: 0.72, C: 0.88 } as Record<string, number>)[v || 'A']; // 消えたキー(旧waraji)はダンゴムシの絵で代用
  if (key === 'tento') return `<svg width="${w}" height="${w * 0.7}" viewBox="0 0 40 28" aria-hidden="true"><g transform="translate(20 14) scale(${k}) translate(-20 -14)"><path d="M14 6 L11 2 M20 4 L20 1 M28 5 L31 2 M14 22 L11 26 M20 24 L20 27 M28 23 L31 26" stroke="#222222" stroke-width="1.4" stroke-linecap="round"/><ellipse cx="9" cy="14" rx="5" ry="5.5" fill="#222222"/><circle cx="6.5" cy="11.5" r="1.1" fill="#ffffff"/><circle cx="6.5" cy="16.5" r="1.1" fill="#ffffff"/><ellipse cx="23" cy="14" rx="13" ry="11" fill="${c.color}"/><path d="M11 14 H36" stroke="#222222" stroke-width="1.2"/>${[[16, 9], [25, 7], [31, 10.5], [16, 19], [25, 21], [31, 17.5]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2" fill="#222222"/>`).join('')}</g></svg>`;
  if (key === 'ari') return `<svg width="${w}" height="${w * 0.7}" viewBox="0 0 40 28" aria-hidden="true"><g transform="translate(20 14) scale(${k}) translate(-20 -14)"><circle cx="9" cy="14" r="4" fill="${c.color}"/><ellipse cx="18" cy="14" rx="4" ry="3.2" fill="${c.color}"/><ellipse cx="29" cy="14" rx="7" ry="5.5" fill="${c.color}"/><path d="M15 11 L12 5 M19 11 L20 5 M21 17 L24 23 M16 17 L13 23 M6 11 L3 6 M7 11 L5 4" stroke="${c.color}" stroke-width="1.4" stroke-linecap="round"/></g></svg>`;
  return `<svg width="${w}" height="${w * 0.7}" viewBox="0 0 40 28" aria-hidden="true"><g transform="translate(20 14) scale(${k}) translate(-20 -14)"><ellipse cx="21" cy="15" rx="17" ry="10.5" fill="${c.color}"/>${[12, 17, 22, 27, 32].map(x => `<path d="M${x} 5.5 Q${x - 2} 15 ${x} 24.5" stroke="#ffffff" stroke-opacity=".35" stroke-width="1" fill="none"/>`).join('')}<circle cx="6.5" cy="13" r="1.6" fill="#ffffff"/></g></svg>`;
}
// まだ押せない（選んでいない）ときは主ボタンを薄く見せる。押せば理由が出るよう、無効にはしない
const wait = (notReady: boolean) => notReady ? ' wait' : '';
// けっかの凡例：わく（部屋・えさ）か せん（わかれみち）の色見本つき
const legend = (a: string, b: string, line?: boolean) => `<p class="legend"><span><i class="sw p${line ? ' ln' : ''}"></i>${a}</span><span><i class="sw r${line ? ' ln' : ''}"></i>${b}</span></p>`;
const hint = (txt: string) => `<div class="hint">${bugSVG(64)}<div class="bubble">こまったら：${txt}</div></div>`;

function top(problem: boolean) {
  const r = run();
  // 生き物名とパーツ名は2行に分ける（「ダンゴムシ・ワラジムシ」のように長くても ステップ表示を つぶさない）
  const left = S.creature ? `<div class="blob">${CREATURES[S.creature].name}${problem && r ? '<small>' + PARTS[r.part].name + '</small>' : ''}</div>` : `<div class="blob">いきものに きいて みよう</div>`;
  const mid = problem ? `<div class="tri">${tri().n}かいめ</div><ol class="steps">${STEPS.map((s, i) => `<li class="${i === STEP_OF[S.screen] ? 'on' : i < STEP_OF[S.screen] ? 'done' : ''}">${s}</li>`).join('')}</ol>` : '<div class="spacer"></div>';
  return `<header class="top">${left}${mid}${problem ? '<button class="bikkuri" data-act="memo">びっくり！</button>' : ''}<button class="endbtn" data-act="endAsk">おしまい</button></header>`;
}
function history() {
  const done = run().trials.filter((t: any) => t.rating);
  if (!done.length) return '';
  return `<div><p class="sub" style="margin-bottom:6px">これまでに ためした こと</p><div class="hist">${done.map((t: any) => `<div class="th">${mapSVG(t, { pred: true, res: true, cls: '' })}${t.n}かいめ<br>${RATE[t.rating]}</div>`).join('')}</div></div>`;
}

const V: Record<string, () => string> = {
  intro() {
    return `<div class="intro"><div><h1>いきものに<br>きいて みよう</h1>
    <ol class="flow"><li><b>1</b>みたい いきものと パーツを えらぶ</li><li><b>2</b>よそうして、みて、くらべる</li><li><b>3</b>パーツを くみかえて、また ためす</li><li><b>4</b>わかった ことを こえで のこす</li></ol>
    <button class="big" data-act="begin">はじめる</button></div>
    <div class="setart"><svg viewBox="0 0 240 180" width="100%" style="max-width:440px" aria-hidden="true"><rect x="10" y="40" width="110" height="110" rx="10" fill="#e6e6e6"/>${[0, 1, 2].map(i => [0, 1, 2].map(j => `<rect x="${16 + i * 34}" y="${46 + j * 34}" width="31" height="31" rx="4" fill="#c9c9c9"/>`).join('')).join('')}<rect x="130" y="40" width="100" height="110" rx="10" fill="#222"/><rect x="136" y="46" width="88" height="98" rx="6" fill="#fff"/><rect x="146" y="60" width="50" height="10" rx="5" fill="#ecc92e"/><rect x="146" y="80" width="68" height="6" rx="3" fill="#d9d8d2"/><rect x="146" y="94" width="58" height="6" rx="3" fill="#d9d8d2"/><rect x="146" y="116" width="40" height="16" rx="6" fill="#e4572e"/><g transform="translate(40 88)">${bugSVG(60, 'dango').replace('<svg', '<svg x="0" y="0"')}</g></svg></div></div>
    <div class="gate" id="adult-gate" aria-hidden="true" title="おとなのかた：ここを3びょう ながおしで きろく画面"></div>
    <div class="ver" aria-hidden="true">v ${BUILD_ID}</div>`;
  },
  creature() {
    return top(false) + `<main class="wide pick"><p class="q">きょうは どの いきものを みる？</p><div class="pickers">${Object.keys(CREATURES).map(k => `<button class="pk" data-act="pickCreature" data-v="${k}">${bugSVG(180, k)}<span>${CREATURES[k].name.replace('・', '・<wbr>')}</span></button>`).join('')}</div></main>`;
  },
  parts() {
    const c = CREATURES[S.creature], s = sess();
    const did = (k: string) => s.runs.filter((r: any) => r.creature === S.creature && r.part === k && r.reflect).length;
    return top(false) + `<main class="wide pick"><div class="row">${bugSVG(70, S.creature)}<p class="q" style="flex:1">${c.name}で どの パーツを ためす？</p><button class="ghost" data-act="howto">つかまえかたを みる</button></div>
    <div class="pickers">${c.parts.map((k: string) => `<button class="pk" data-act="pickPart" data-v="${k}">${did(k) ? `<span class="badge">${did(k)}かい やった</span>` : ''}${mapSVG(newTrial(), { part: k, cls: '' }).replace('<svg', '<svg width="150" height="150"')}${PARTS[k].name}<small>${PARTS[k].q}</small></button>`).join('')}</div>
    <div class="row"><button class="ghost" data-act="toCreature">いきものを えらびなおす</button></div></main>`;
  },
  set() {
    const t = tri(), st = S.setStep, p = part();
    // じゅんびは2ステップ。1/2=グリッドに実物パーツが上から降りてきて「置き方」, 2/2=どこにゲートを差し込むか（＋最後に★へいきものを置く）
    let dropArt: string;
    if (p.map === 'maze') {
      // 迷路：4×4グリッドに 3×3迷路＋扉パーツ（でぐち）が落ちてハマる（冊子おきかた）
      dropArt = mazeOkikataSVG(t);
    } else if (p.map === 'tray') {
      // しめり：3×1トレイ＋中央下の1×1スタートが落ちてハマる（実物キット shimeri_3x1）
      dropArt = trayOkikataSVG(t, p);
    } else if (p.map === 'pair') {
      // いろ：縦1×2の部屋が左右＋間(下)の1×1スタートが落ちてハマる（実物キット 色パーツ1/2）
      dropArt = pairOkikataSVG(t, p);
    } else if (p.map === 'food') {
      // えさ：3×3トレイ（左奥・右奥の食べ物）＋中央の1×1スタートが落ちてハマる（実物キット えさパーツ3x3）
      dropArt = foodOkikataSVG(t, p);
    } else {
      // 部屋：2部屋モジュール＋スタートタイルがグリッドに落ちてハマる（冊子アートボード8・10）
      dropArt = roomsOkikataSVG(t, p);
    }
    const art = [dropArt, mapSVG(t, { blink: true })][st];
    const cName = CREATURES[run().creature].name;
    const txt = [[`「${p.name}」の パーツを グリッドに おこう`, 'うえから おりてくるよ。'], [p.set2, `さいごに ★に ${cName}を おいて フタを しめよう。`]][st];
    return top(true) + `<main class="stage"><div class="setart">${art}</div><div class="panel"><p class="sub">じゅんび ${st + 1} / 2</p><p class="q">${txt[0]}</p><p class="sub">${txt[1]}</p>
    <div class="spacer"></div><div class="acts">${st ? '<button class="ghost" data-act="setprev">もどる</button>' : ''}<button class="big" data-act="setnext">${st < 1 ? 'つぎへ' : 'じゅんび できた！'}</button></div></div></main>`;
  },
  yosou() {
    const t = tri(), p = part();
    if (isTap(p)) {  // しめり・いろ・えさ：線を描かず、おもう ほうを タップして よそう
      const food = p.map === 'food';
      return top(true) + `<main class="stage"><div class="mapbox">${mapSVG(t, { pred: true, tap: true })}</div><div class="panel">
      <p class="q">${p.q}</p><p class="sub">${food ? 'あつまると おもう えさを タッチしてね。' : 'いくと おもう へやを タッチしてね。'}</p>
      <div class="spacer"></div>${hint(food ? 'どっちに あつまりそう？' : 'どっちに いきそう？')}<p class="err" role="alert">${esc(S.err)}</p><div class="acts"><button class="big${wait(t.predRoom == null)}" data-act="yosouDone">よそう できた！</button></div></div></main>`;
    }
    return top(true) + `<main class="stage"><div class="mapbox">${mapSVG(t, { pred: true, id: 'draw' })}</div><div class="panel">
    <p class="q">${p.q}</p><p class="sub">★から ゆびで なぞろう。なんぼん かいても いいよ。</p>
    <div class="row"><button class="ghost" data-act="undo" data-v="pred">ひとつ もどす</button><button class="ghost" data-act="clear" data-v="pred">ぜんぶ けす</button></div>
    <div class="spacer"></div>${hint('どこに いきそうかな？')}<p class="err" role="alert">${esc(S.err)}</p><div class="acts"><button class="big${wait(!t.pred.length)}" data-act="yosouDone">よそう できた！</button></div></div></main>`;
  },
  kansatsu() {
    const p = part();
    const head = top(true) + `<main class="calm">${bugSVG(150, run().creature, tri().bug)}<p class="q">${CREATURES[run().creature].name}を よく みてね</p><p class="sub">がめんは みなくて だいじょうぶ。おわったら ボタンを おしてね。</p><div class="timer" id="timer">0:00</div>`;
    if (isTapRoom(p)) {  // しめり・いろ：実際に いった へやを タップ
      return head + `<p class="sub">どっちの へやに いった？</p><div class="row" style="justify-content:center;flex-wrap:wrap"><button class="big" data-act="obsRoom" data-v="0">${p.rooms[0]}</button><button class="big" data-act="obsRoom" data-v="1">${p.rooms[1]}</button><button class="ghost" data-act="obsRoom" data-v="x">うごかなかった</button></div></main>`;
    }
    const o = p.obs;  // えさ・迷路：あつまった/あつまらなかった などの2択
    return head + `<div class="row" style="justify-content:center"><button class="big" data-act="obsEnd" data-v="a">${o[0]}</button><button class="ghost" data-act="obsEnd" data-v="b">${o[1]}</button></div></main>`;
  },
  kekka() {
    const t = tri(), pp = part();
    if (isTapRoom(pp)) {  // しめり・いろ：よそう(タップ)と じっさい(タップ)を 自動で くらべる。ちずの へやを押して じっさいを えらび直せる
      const moved = t.resRoom != null;
      return top(true) + `<main class="stage"><div class="mapbox">${mapSVG(t, { pred: true, res: true, tap: true })}</div><div class="panel">
      <p class="q">よそうは どうだった？</p>${legend('よそう', 'じっさい')}
      <p class="sub">じっさいに いった へやを ちずで タッチしてね。</p>
      <div class="row"><button class="chip" data-act="resNone" aria-pressed="${!moved}">うごかなかった</button></div>
      <div class="row">${Object.keys(RATE).map(k => `<button class="chip" data-act="rate" data-v="${k}" aria-pressed="${t.rating === k}">${RATE[k]}</button>`).join('')}</div>
      <div class="spacer"></div><p class="err" role="alert">${esc(S.err)}</p><div class="acts"><button class="big${wait(!t.rating || (pp.map === 'food' && t.outcome === pp.obs[0] && t.resRoom == null))}" data-act="kekkaNext">つぎへ</button></div></div></main>`;
    }
    if (pp.map === 'food') {  // えさ：あつまった えさを ちずで タップ → よそう(くろ)と くらべて自動判定
      const none = t.outcome === pp.obs[1];  // あつまらなかった
      const guide = none ? 'けっか：あつまらなかった' : t.resRoom != null ? `けっか：${pp.rooms[t.resRoom]}に あつまった` : 'あつまった えさを ちずで タッチしてね。';
      return top(true) + `<main class="stage"><div class="mapbox">${mapSVG(t, { pred: true, res: true, tap: true })}</div><div class="panel">
      <p class="q">よそうは どうだった？</p>${legend('よそう', 'あつまった えさ')}
      <p class="sub">${guide}</p>
      <div class="row"><button class="chip" data-act="resNone" aria-pressed="${none}">${pp.obs[1]}</button></div>
      <div class="row">${Object.keys(RATE).map(k => `<button class="chip" data-act="rate" data-v="${k}" aria-pressed="${t.rating === k}">${RATE[k]}</button>`).join('')}</div>
      <div class="spacer"></div><p class="err" role="alert">${esc(S.err)}</p><div class="acts"><button class="big${wait(!t.rating || (pp.map === 'food' && t.outcome === pp.obs[0] && t.resRoom == null))}" data-act="kekkaNext">つぎへ</button></div></div></main>`;
    }
    if (!S.cmp) return top(true) + `<main class="stage"><div class="mapbox">${mapSVG(t, { res: true, id: 'draw' })}</div><div class="panel">
      <p class="q">じっさいに とおった みちを なぞろう</p><p class="sub">あおい せんで かこう。もどった ところも そのまま。</p>
      <div class="row"><button class="ghost" data-act="undo" data-v="res">ひとつ もどす</button><button class="ghost" data-act="clear" data-v="res">ぜんぶ けす</button></div>
      <div class="spacer"></div>${hint('もどった ところも かこう')}<p class="err" role="alert">${esc(S.err)}</p><div class="acts"><button class="big${wait(!t.res.length)}" data-act="resDone">よそうと くらべる</button></div></div></main>`;
    return top(true) + `<main class="stage"><div class="mapbox">${mapSVG(t, { pred: true, res: true })}</div><div class="panel">
      <p class="q">よそうは どうだった？</p>${legend('よそう', 'じっさい', true)}
      <div class="row">${Object.keys(RATE).map(k => `<button class="chip" data-act="rate" data-v="${k}" aria-pressed="${t.rating === k}">${RATE[k]}</button>`).join('')}</div>
      <div class="row"><button class="ghost" data-act="recmp">せんを かきなおす</button></div>
      <div class="spacer"></div><p class="err" role="alert">${esc(S.err)}</p><div class="acts"><button class="big${wait(!t.rating)}" data-act="kekkaNext">つぎへ</button></div></div></main>`;
  },
  kaeru() {
    const t = tri(), p = part();
    const q = t.rating === 'hit' ? 'ほんとうに いつも そう なるかな？' : 'どうして よそうと ちがったのかな？';
    return top(true) + `<main class="stage"><div class="panel"><p class="sub">${RATE[t.rating]} ひとへ</p><p class="q">${q}<br>なにかを かえて、もう いちど ためそう！</p>${history()}${hint(p.hint)}</div>
    <div class="panel"><p class="q" style="font-size:22px">なにを かえる？（いくつでも）</p><div class="grid2">${p.chg.map((k: string) => `<button class="card${k === p.key ? ' key' : ''}" data-act="chg" data-v="${k}" aria-pressed="${t.changes.includes(k)}">${CHG[k]}</button>`).join('')}</div>
    ${t.changes.includes('own') ? `<input data-field="ownText" placeholder="なにを かえる？" value="${esc(t.ownText)}" aria-label="じぶんで かんがえた こと">` : ''}
    <div class="spacer"></div><p class="err" role="alert">${esc(S.err)}</p><div class="acts"><button class="big${wait(!t.changes.length)}" data-act="again">これで ためす</button></div>
    <div class="acts"><button class="ghost" data-act="toRec" data-v="understood">わかった きが する！</button><button class="ghost" data-act="toRec" data-v="stop">この パーツは ここまで</button></div></div></main>`;
  },
  junbi() {
    const r = run(), t = tri(), prev = r.trials[r.trials.length - 2], ch = prev ? prev.changes : [];
    const tools: [string, string][] = [];
    if (ch.includes('start')) tools.push(['start', '★ スタートを えらぶ']);
    if (ch.includes('gate')) tools.push(['gate', 'でぐちを ふさぐ／あける']);
    if (tools.length && !tools.find(x => x[0] === S.jtool)) S.jtool = tools[0][0];
    return top(true) + `<main class="stage"><div class="mapbox">${mapSVG(t, { edit: tools.length > 0, id: 'jmap' })}</div><div class="panel">
    <p class="q">ちずで かえて みよう</p><p class="sub">かえたら、キットの パーツも おなじに してね。</p>
    ${ch.includes('rot') ? `<div class="row"><button class="ghost" data-act="rot" data-v="-90">ひだりに まわす</button><button class="ghost" data-act="rot" data-v="90">みぎに まわす</button><span class="sub">${t.rot}ど</span></div>` : ''}
    ${ch.includes('swap') ? `<div class="row"><button class="ghost" data-act="swap">へやを いれかえる</button></div>` : ''}
    ${tools.length ? `<div class="row">${tools.map(x => `<button class="chip" data-act="jtool" data-v="${x[0]}" aria-pressed="${S.jtool === x[0]}">${x[1]}</button>`).join('')}</div><p class="sub">ちずの ふちの でぐちを タッチしてね。</p>` : ''}
    ${ch.includes('bug') ? `<div class="row">${Object.keys(VARIANT).map(k => `<button class="card" data-act="bug" data-v="${k}" aria-pressed="${t.bug === k}">${bugSVG(46, r.creature, k)}${VARIANT[k]}</button>`).join('')}</div>` : ''}
    ${ch.includes('own') ? `<p class="sub">じぶんで かんがえた こと：${esc(prev.ownText) || '（まだ かいて いないよ）'}</p>` : ''}
    <div class="spacer"></div><div class="acts"><button class="big" data-act="junbiDone">キットも おなじに した！</button></div></div></main>`;
  },
  rec() {
    const r = run(), done = r.trials.filter((t: any) => t.rating);
    const micSvg = `<svg width="44" height="44" viewBox="0 0 24 24" aria-hidden="true"><rect x="8.5" y="3" width="7" height="12" rx="3.5" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>`;
    const canRec = recordingSupported() && !S.micDenied;
    const mic = canRec
      ? `<button class="mic${S.recording ? ' on' : ''}" data-act="recToggle" id="micbtn" aria-pressed="${S.recording}">${micSvg}<span id="miclabel">${S.recording ? 'おわったら タッチ' : 'タッチして はなす'}</span>${S.recording ? '<span class="rectime" id="rectime">0:00</span>' : ''}</button>${S.recErr ? `<p class="err" role="alert">${esc(S.recErr)}</p>` : ''}`
      : `<button class="mic" disabled aria-disabled="true" style="opacity:.55">${micSvg}${S.micDenied ? 'マイクが つかえません' : 'ろくおん できません'}</button><p class="sample">${S.micDenied ? 'マイクが きょかされて いません。おとなの かたが したに かいて ください。' : 'この ブラウザでは ろくおん できません。おとなの かたが したに かいて ください。'}</p>`;
    const audio = r.reflect.audio || [];
    const clips = audio.length
      ? `<div class="cliplist">${audio.map((a: any, i: number) => `<div class="clip"><span class="sub" style="flex:none">${i + 1}</span><audio controls preload="none" data-audio-id="${esc(a.id)}"></audio><button class="ghost" data-act="delAudio" data-v="${esc(a.id)}" aria-label="この ろくおんを けす">けす</button></div>`).join('')}</div>`
      : '';
    return top(false) + `<main class="stage"><div class="panel"><p class="sub">きょう ためした こと</p><div class="hist" style="flex-wrap:wrap">${done.map((t: any) => `<div class="th">${mapSVG(t, { pred: true, res: true, cls: '' })}${t.n}かいめ</div>`).join('')}</div></div>
    <div class="panel"><div class="row" style="flex-wrap:nowrap;align-items:flex-start"><p class="q" style="flex:1">${RECQ}</p>${ttsSupported() ? `<button class="ghost" data-act="speak" aria-label="しつもんを よみあげる" style="flex:none"><svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>` : ''}</div>
    <p class="sub">ちずを みながら、おもいついた ことを はなしてね。せいかいは ないよ。なんかいでも とりなおせるよ。</p>${mic}${clips}
    <textarea data-field="recText" id="ftext" rows="3" placeholder="はなした こと（おとなが かくよう）" aria-label="はなした こと">${esc(r.reflect.text)}</textarea>
    <label class="note">大人のメモ（表情・しぐさ・聞き返したことなど）<input data-field="recNote" value="${esc(r.reflect.note)}"></label>
    <div class="spacer"></div><div class="acts"><button class="big" data-act="recDone">きろく できた！</button></div></div></main>`;
  },
  release() {
    return `<main class="wide"><p class="q" style="font-size:clamp(30px,4vw,42px)">さいごに、いきものを<br>もとの ばしょに かえそう</p>
    <ol class="howto"><li><b>1</b>フタを そっと あけよう</li><li><b>2</b>スプーンで やさしく すくおう</li><li><b>3</b>みつけた ばしょに かえそう<span class="sub">いしの した なら いしも もどしてね</span></li><li><b>4</b>てを あらおう</li></ol>
    <div class="row"><button class="big" data-act="released">かえした！</button><button class="ghost" data-act="backFromEnd">まだ つづける</button></div></main>`;
  },
  bye() {
    return `<main class="calm">${bugSVG(160, S.creature || 'dango')}<p class="q">いきものに きいて くれて ありがとう！</p><p class="sub">また いっしょに ためそうね。</p><button class="big" data-act="toIntro">さいしょに もどる</button></main>`;
  },
  adult() {
    const runs = store.sessions.flatMap((s: any) => s.runs.map((r: any) => ({ s, r })));
    return `<main class="adult"><div class="row"><button class="ghost" data-act="toIntro">もどる</button><h2 style="margin:0">記録（研究者用）</h2></div>
    <label>参加者ID（つぎに始める回から記録されます）<input data-field="pid" value="${esc(store.pid)}" placeholder="C01"></label>
    <p class="sample">記録はこのiPadのブラウザの中にだけ保存されます。毎回終わったら下のボタンでコピーして書き出してください。</p>
    <div class="row"><button class="ghost" data-act="checkMic">マイクを確認</button><span class="sub">${{ '': '準備のときに一度押して、マイクの使用を許可しておいてください（録音に必要）。', checking: '確認中…', ok: '✓ マイクは使えます。', denied: '✗ マイクが許可されていません。iPadの設定＞Safari（またはこのアプリ）＞マイク を確認してください。', error: '✗ このブラウザでは録音できません（HTTPS接続か確認してください）。' }[S.micCheck] || ''}</span></div>
    <div class="scroll"><table><thead><tr><th>ID</th><th>開始</th><th>生き物</th><th>パーツ</th><th>試行</th><th>評価の並び</th><th>変えたこと</th><th>終わり方</th><th>わかったこと</th><th>大人メモ</th><th>目安</th><th>判定</th></tr></thead><tbody>
    ${runs.map(({ s, r }: any) => { const a = stageAuto(r), d = r.trials.filter((t: any) => t.rating); return `<tr><td>${esc(s.pid)}</td><td>${new Date(r.startedAt).toLocaleString('ja-JP')}</td><td>${creatureName(r.creature)}</td><td>${partName(r.part)}</td><td>${d.length}</td><td>${d.map((t: any) => ({ hit: '○', near: '△', miss: '×' } as Record<string, string>)[t.rating]).join(' ')}</td><td>${esc(d.flatMap((t: any) => t.changes).join(' '))}</td><td>${END_LABEL(r)}</td><td>${esc(r.reflect && r.reflect.text)}</td><td>${esc(r.reflect && r.reflect.note)}</td><td>${a === null ? '—' : a}</td><td>${r.stageFinal ?? '—'}</td></tr>`; }).join('') || '<tr><td colspan="12">まだ記録はありません</td></tr>'}
    </tbody></table></div>
    <p class="sample">目安：0 結果を記録／1 予想とのズレ（△×や「えっ！」）／2 「わかったこと」の答えあり／3 さらに、変えてもう一度ためした。判定は自分で選んでください。</p>
    <h3 style="margin:16px 0 4px">くわしく（回ごと：録音の再生・書き起こし・段階）</h3>
    ${runs.length ? runs.map(({ s, r }: any, i: number) => adultCard(s, r, i)).join('') : '<p class="sample">まだ記録はありません。</p>'}
    <div class="row"><button class="ghost" data-act="exportZip">ZIPで書き出す（CSV・JSON・音声）</button><span class="sub">${esc(S.zipStat || '毎回の検証のあとに押して、ファイルに保存／AirDropで渡してください。')}</span></div>
    <div class="row"><button class="ghost" data-act="copy" data-v="csv">表をCSVでコピー</button><button class="ghost" data-act="copy" data-v="json">全記録をJSONでコピー</button><span class="sub" id="copied"></span></div>
    <textarea id="copybox" readonly aria-label="コピー用"></textarea>
    <div class="row">${S.confirmReset ? '<span>本当にすべての記録を消しますか？</span><button class="ghost" data-act="resetYes" style="border-color:var(--gate);color:var(--gate)">消す</button><button class="ghost" data-act="resetNo">やめる</button>' : '<button class="ghost" data-act="resetAsk">記録をすべて消す</button>'}</div></main>`;
  }
};

// stageAuto は src/stage.ts に共通化（研究者画面と書き出しで共用）。

const END_LABEL = (r: any) => r.reflect ? (r.reflect.endReason === 'understood' ? 'わかった' : r.reflect.endReason === 'stop' ? 'ここまで' : '途中') : '途中';

// 研究者画面の run ごと詳細カード（録音の再生・書き起こし・大人メモ・段階判定）
function adultCard(s: any, r: any, i: number) {
  const a = stageAuto(r);
  const d = r.trials.filter((t: any) => t.rating);
  const audio = (r.reflect && r.reflect.audio) || [];
  const marks = d.map((t: any) => ({ hit: '○', near: '△', miss: '×' } as Record<string, string>)[t.rating]).join(' ') || '—';
  return `<div class="rcard">
    <div class="row" style="justify-content:space-between"><div><b>${i + 1}.</b> ${esc(s.pid) || '(ID未設定)'}　${creatureName(r.creature)}・${partName(r.part)}</div><span class="sub">${new Date(r.startedAt).toLocaleString('ja-JP')}</span></div>
    <div class="sub">${d.length}回／評価 ${marks}／終わり ${END_LABEL(r)}</div>
    <div class="sub">録音：${audio.length ? `<div class="cliplist">${audio.map((x: any, j: number) => `<div class="clip"><span class="sub" style="flex:none">${j + 1}</span><audio controls preload="none" data-audio-id="${esc(x.id)}"></audio></div>`).join('')}</div>` : 'なし'}</div>
    <label class="rfield">わかったこと（書き起こし）<textarea data-rtext="${r.id}" rows="2" placeholder="録音を聞いて、子どもの言ったことを書き起こす">${esc(r.reflect ? r.reflect.text : '')}</textarea></label>
    <label class="rfield">大人メモ（表情・しぐさ・聞き返し）<input data-rnote="${r.id}" value="${esc(r.reflect ? r.reflect.note : '')}"></label>
    <div class="row"><span class="sub">自動の目安：<b>${a === null ? '—' : a}</b></span><span class="sub" style="margin-left:8px">段階の判定：</span><select data-rid="${r.id}"><option value="">未</option>${STAGE.map((x, k) => `<option value="${k}" ${String(r.stageFinal) === String(k) ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
  </div>`;
}

function memoView() {
  const m = S.memo;
  return `<div class="overlay"><div class="sheet" role="dialog" aria-label="びっくりメモ"><div class="row"><p class="q" style="font-size:26px">びっくりメモ</p><span class="sub">えでも じでも いいよ</span><div class="spacer"></div><button class="ghost" data-act="memoClose">とじる</button></div>
  <svg class="memo-svg" id="memodraw" viewBox="0 0 160 90"><g id="memodraw-ink">${m.strokes.map((st: any) => poly(st)).join('')}</g></svg>
  <div class="row">${PENS.map(c => `<button class="pen" data-act="memoPen" data-v="${c}" aria-pressed="${S.memoPen === c}" aria-label="ペンの いろ" style="background:${c}"></button>`).join('')}<button class="ghost" data-act="undo" data-v="memo">ひとつ もどす</button></div>
  <div class="row">${STAMPS.map(s => `<button class="chip" data-act="stamp" data-v="${esc(s)}" aria-pressed="${m.stamps.includes(s)}">${s}</button>`).join('')}</div>
  <input data-field="memoText" placeholder="ことばで かくなら" value="${esc(m.text)}" aria-label="ことばで かく">
  <button class="big" data-act="memoSave">メモを のこす</button></div></div>`;
}
function howtoView() {
  const c = CREATURES[S.creature];
  return `<div class="overlay"><div class="sheet" role="dialog" aria-label="つかまえかた"><div class="row">${bugSVG(70, S.creature)}<p class="q" style="font-size:26px;flex:1">${c.name}の つかまえかた</p><button class="ghost" data-act="howtoClose">とじる</button></div>
  <ol class="howto">${c.catch.map((x: string, i: number) => `<li><b>${i + 1}</b>${x}</li>`).join('')}</ol>
  <p class="sub">やさしく あつかおう。おわったら もとの ばしょに かえそうね。</p></div></div>`;
}

function render() {
  clearInterval(S.timer);
  if (recTimer) { clearInterval(recTimer); recTimer = null; }
  app.innerHTML = V[S.screen]() + (S.memo ? memoView() : '') + (S.howto ? howtoView() : '');
  const d = document.getElementById('draw');
  if (d) bindDraw(d, S.screen === 'yosou' ? tri().pred : tri().res, S.screen === 'yosou' ? '#222222' : '#2b8fd6', 2.4, S.screen === 'yosou' ? 'pred' : 'res');
  const md = document.getElementById('memodraw');
  if (md) bindDraw(md, S.memo.strokes, null, 1.6, 'memo');
  if (S.screen === 'kansatsu') {
    const el = document.getElementById('timer');
    S.timer = setInterval(() => { const s = Math.floor((Date.now() - tri().obsStart) / 1000); if (el) el.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }, 1000);
  }
  if (S.screen === 'rec' || S.screen === 'adult') {
    hydrateAudio(); // 録音画面・研究者画面で <audio> に objectURL を割り当て
  } else {
    revokeAllAudio();
  }
  if (S.screen === 'rec' && S.recording) {
    const el = document.getElementById('rectime');
    const tick = () => {
      const ms = Date.now() - S.recStartAt;
      if (el) el.textContent = fmtTime(ms);
      if (ms >= MAX_REC_MS && S.recording) stopRecording(); // 安全上限で自動停止
    };
    tick();
    recTimer = setInterval(tick, 500) as any;
  }
  if (S.screen === 'intro') bindAdultGate(); // 研究者画面への入口（右下3秒長押し）
  saveUI();
}

// 説明画面の右下を3秒長押しで研究者画面へ（子どもが誤って開かないように隠す）
function bindAdultGate() {
  const gate = document.getElementById('adult-gate');
  if (!gate) return;
  let timer: any = null;
  const cancel = () => { if (timer) { clearTimeout(timer); timer = null; } gate.classList.remove('holding'); };
  gate.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { gate.setPointerCapture(e.pointerId); } catch (err) { /* noop */ }
    cancel();
    gate.classList.add('holding'); // 押している間だけ手ごたえ（薄い丸が3秒で育つ）
    timer = window.setTimeout(() => { timer = null; gate.classList.remove('holding'); ACT.adult(); }, 3000);
  });
  gate.addEventListener('pointerup', cancel);
  gate.addEventListener('pointercancel', cancel);
}
function bindDraw(svg: any, arr: any[], color: string | null, width: number, kind: string) {
  const ink = document.getElementById(svg.id + '-ink')!;
  let cur: any = null, el: any = null;
  const pt = (e: PointerEvent) => { const p = svg.createSVGPoint(); p.x = e.clientX; p.y = e.clientY; const q = p.matrixTransform(svg.getScreenCTM().inverse()); return [q.x, q.y]; };
  svg.addEventListener('pointerdown', (e: PointerEvent) => { e.preventDefault(); svg.setPointerCapture(e.pointerId); cur = { c: color || S.memoPen, w: width, p: [pt(e)], t: Date.now() }; arr.push(cur); ink.insertAdjacentHTML('beforeend', poly(cur)); el = ink.lastElementChild; });
  svg.addEventListener('pointermove', (e: PointerEvent) => { if (!cur) return; const p = pt(e), l = cur.p[cur.p.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 0.6) return; cur.p.push(p); el.setAttribute('points', cur.p.map((q: any) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ')); });
  const end = () => { if (cur) { S.err = ''; ev('stroke', { kind, pts: cur.p.length }); if (kind !== 'memo') document.querySelectorAll('.big.wait[data-act=yosouDone],.big.wait[data-act=resDone]').forEach(b => b.classList.remove('wait')); } cur = null; };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
}
function go(screen: string) { cancelSpeech(); S.screen = screen; S.err = ''; ev('enter', {}); render(); window.scrollTo(0, 0); }
function ensureSess() { if (!sess()) { store.sessions.push({ id: 's' + Date.now(), pid: store.pid, startedAt: Date.now(), runs: [], events: [] }); save(); } }

// ---- 途中で閉じても続きから（P0-7） ---------------------------------------
// 記録（store）は localStorage で永続化済み。ここでは画面などの UI 状態を保存し、
// 起動時に store と突き合わせて整合する画面にだけ復元する。
function saveUI() {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify({
      screen: S.screen, creature: S.creature, setStep: S.setStep, cmp: S.cmp, jtool: S.jtool
    }));
  } catch (e) { /* noop */ }
}
function restoreUI() {
  let ui: any = null;
  try { ui = JSON.parse(localStorage.getItem(UI_KEY) || 'null'); } catch (e) { ui = null; }
  if (!ui) return;
  const s = sess(), r = run(), t = tri();
  // 補助状態（画面決定のあとで個別に補正する）
  if (typeof ui.setStep === 'number') S.setStep = ui.setStep;
  if (typeof ui.cmp === 'boolean') S.cmp = ui.cmp;
  if (ui.jtool) S.jtool = ui.jtool;
  if (ui.creature && CREATURES[ui.creature]) S.creature = ui.creature;

  const needRun = ['set', 'junbi', 'yosou', 'kansatsu', 'kekka', 'kaeru', 'rec'];
  let screen = ui.screen;

  if (needRun.includes(screen)) {
    // 進行中の run が、いまのコンテンツに無いパーツ（例: 旧キー）を指していたら
    // 復帰せずパーツ選びへ戻す。内容差し替えで保存データが壊れていてもクラッシュしない。
    if (s && r && t && PARTS[r.part] && CREATURES[r.creature]) {
      S.creature = r.creature; // 進行中の run に合わせる（確実）
      if (screen === 'set') S.setStep = Math.min(Math.max(S.setStep | 0, 0), 1);
      if (screen === 'rec' && !r.reflect) screen = 'kaeru';   // 反省がまだなら一つ戻す
      if (screen === 'kaeru' && !t.rating) screen = 'kekka';  // 評価がまだなら結果へ
    } else {
      screen = s ? (S.creature ? 'parts' : 'creature') : 'intro';
    }
  } else if (screen === 'parts') {
    if (!s) screen = 'intro';
    else if (!S.creature) screen = 'creature';
  } else if (screen === 'creature') {
    if (!s) screen = 'intro';
  } else {
    // intro / adult / release / bye などは再開対象にせず最初に戻す
    screen = 'intro';
  }
  S.screen = screen;
}

const ACT: Record<string, (v?: any) => void> = {
  begin() { ensureSess(); go('creature'); },
  pickCreature(v) { S.creature = v; ev('creature', { v }); go('parts'); },
  toCreature() { go('creature'); },
  howto() { S.howto = true; ev('howto', { creature: S.creature }); render(); },
  howtoClose() { S.howto = false; render(); },
  pickPart(v) {
    const s = sess();
    s.runs.push({ id: 'r' + Date.now(), creature: S.creature, part: v, startedAt: Date.now(), trials: [newTrial()], memos: [], reflect: null });
    save(); S.setStep = 0; S.cmp = false; go('set');
  },
  setnext() { if (S.setStep < 1) { S.setStep++; render(); } else go('yosou'); },
  setprev() { S.setStep--; render(); },
  undo(v) { (v === 'memo' ? S.memo.strokes : tri()[v]).pop(); save(); render(); },
  clear(v) { tri()[v] = []; ev('clear', { kind: v }); render(); },
  yosouDone() {
    const t = tri(), tap = isTap(part());
    if (tap ? t.predRoom == null : !t.pred.length) { S.err = tap ? 'いくと おもう へやを タッチしてね' : 'まず ちずに なぞってね'; return render(); }
    t.obsStart = Date.now(); ev('predict', tap ? { predRoom: t.predRoom } : {}); go('kansatsu');
  },
  pickRoom(v) {
    const t = tri(), p = part();
    if (S.screen === 'yosou') { t.predRoom = +v; S.err = ''; ev('pickPred', { predRoom: t.predRoom }); render(); return; }
    if (S.screen === 'kekka' && (isTapRoom(p) || p.map === 'food')) {  // けっか：ちずの へや/えさを押して じっさいを えらび直す（判定も つけ直す）
      t.resRoom = +v; t.outcome = p.map === 'food' ? `${p.rooms[+v]}に ${p.obs[0]}` : p.rooms[+v];  // えさは「あまいに あつまった」（CSVでも分かる）
      t.rating = t.resRoom === t.predRoom ? 'hit' : 'miss'; S.err = '';
      ev('pickRes', { resRoom: t.resRoom, rating: t.rating }); render();
    }
  },
  resNone() {  // けっか：「うごかなかった」（えさは「あつまらなかった」）に えらび直す
    const t = tri(), p = part(); t.resRoom = null; t.outcome = p.map === 'food' ? p.obs[1] : 'うごかなかった'; t.rating = 'miss'; S.err = '';
    ev('pickRes', { resRoom: null, rating: t.rating }); render();
  },
  obsRoom(v) {
    const t = tri(); t.obsEnd = Date.now();
    if (v === 'x') { t.resRoom = null; t.outcome = 'うごかなかった'; }
    else { t.resRoom = +v; t.outcome = part().rooms[+v]; }
    t.rating = t.resRoom != null && t.resRoom === t.predRoom ? 'hit' : 'miss';  // 予想と同じへや=ぴったり、ちがえば=ちがった（手で直せる）
    ev('observe', { outcome: t.outcome, resRoom: t.resRoom, rating: t.rating }); S.cmp = true; go('kekka');
  },
  obsEnd(v) {
    const t = tri(), p = part(); t.obsEnd = Date.now(); t.outcome = p.obs[v === 'a' ? 0 : 1];
    if (p.map === 'food') {  // えさ：あつまった→けっかで どの えさか タップして判定／あつまらなかった=ちがった
      t.resRoom = null; t.rating = v === 'a' ? null : 'miss';
      ev('observe', { outcome: t.outcome, rating: t.rating }); S.cmp = true; go('kekka');
    } else {                 // 迷路など：じっさいの線を描いてから手で判定
      ev('observe', { outcome: t.outcome }); S.cmp = false; go('kekka');
    }
  },
  resDone() { if (!tri().res.length) { S.err = 'じっさいの みちを なぞってね'; return render(); } S.cmp = true; render(); },
  recmp() { S.cmp = false; render(); },
  rate(v) { tri().rating = v; S.err = ''; ev('rate', { v }); render(); },
  kekkaNext() {
    const t = tri(), p = part();
    if (p.map === 'food' && t.outcome === p.obs[0] && t.resRoom == null) { S.err = 'あつまった えさを ちずで タッチしてね'; return render(); }
    if (!t.rating) { S.err = 'どれかを えらんでね'; return render(); }
    go('kaeru');
  },
  chg(v) { const c = tri().changes, i = c.indexOf(v); i < 0 ? c.push(v) : c.splice(i, 1); S.err = ''; save(); render(); },
  again() { const r = run(), t = tri(); if (!t.changes.length) { S.err = 'かえる ものを えらんでね'; return render(); } ev('change', { changes: t.changes.slice(), own: t.ownText }); r.trials.push(newTrial(t)); save(); S.cmp = false; go('junbi'); },
  rot(v) { const t = tri(); t.rot = (t.rot + Number(v) + 360) % 360; ev('rotate', { rot: t.rot }); render(); },
  swap() { const t = tri(); t.swap = !t.swap; ev('swap', { swap: t.swap }); render(); },
  jtool(v) { S.jtool = v; render(); },
  bug(v) { tri().bug = v; ev('bug', { v }); render(); },
  junbiDone() { go('yosou'); },
  toRec(v) { const r = run(); r.reflect = r.reflect || { text: '', note: '', audio: [] }; if (!r.reflect.audio) r.reflect.audio = []; r.reflect.endReason = v; ev('toRec', { reason: v }); go('rec'); speakQ(); },
  async recToggle() {
    if (!REC) REC = new Recorder();
    if (S.recording) { await stopRecording(); return; }
    cancelSpeech(); // 読み上げ中なら止めてから録音
    try {
      await REC.start();
      S.recording = true; S.recStartAt = Date.now(); S.recErr = '';
      ev('audioStart', {}); render();
    } catch (e: any) {
      const name = e && (e.name || '');
      if (name === 'NotAllowedError' || name === 'SecurityError') S.micDenied = true;
      else S.recErr = 'ろくおんを はじめられませんでした';
      S.recording = false; render();
    }
  },
  delAudio(v) { removeAudio(v); },
  async checkMic() {
    S.micCheck = 'checking'; render();
    const r = await checkMic();
    S.micCheck = r;
    if (r === 'ok') S.micDenied = false; else if (r === 'denied') S.micDenied = true;
    render();
  },
  speak() { speakQ(); },
  async recDone() { if (S.recording) await stopRecording(); ev('recDone', {}); go('parts'); },
  memo() { S.memo = { strokes: [], stamps: [], text: '' }; render(); },
  memoPen(v) { S.memoPen = v; render(); },
  stamp(v) { const a = S.memo.stamps, i = a.indexOf(v); i < 0 ? a.push(v) : a.splice(i, 1); render(); },
  memoClose() { S.memo = null; render(); },
  memoSave() { const m = S.memo; if (m.strokes.length || m.stamps.length || m.text.trim()) { run().memos.push(Object.assign({ t: Date.now(), trial: tri().n }, m)); ev('memo', { stamps: m.stamps }); } S.memo = null; render(); },
  endAsk() { cancelSpeech(); if (S.recording) abortRecording(); S.back = S.screen; ev('endAsk', {}); S.screen = 'release'; render(); },
  backFromEnd() { S.screen = S.back || 'creature'; render(); },
  released() { const s = sess(); if (s) { s.released = Date.now(); s.endedAt = Date.now(); save(); } S.screen = 'bye'; render(); },
  toIntro() { S.screen = 'intro'; S.creature = null; S.confirmReset = false; render(); },
  adult() { S.screen = 'adult'; S.zipStat = ''; render(); },
  copy(v) {
    const q = (x: any) => '"' + String(x ?? '').replace(/"/g, '""') + '"';
    let out: string;
    if (v === 'json') out = JSON.stringify(store, null, 1);
    else {
      const h = ['pid', 'session', 'run_start', 'creature', 'part', 'trials', 'ratings', 'changes', 'end', 'understood_text', 'adult_note', 'stage_auto', 'stage_final', 'memos'];
      out = [h.join(',')].concat(store.sessions.flatMap((s: any) => s.runs.map((r: any) => { const d = r.trials.filter((t: any) => t.rating); return [s.pid, s.id, new Date(r.startedAt).toLocaleString('ja-JP'), r.creature, r.part, d.length, d.map((t: any) => t.rating).join(' '), d.map((t: any) => t.changes.join('+')).join(' / '), r.reflect ? r.reflect.endReason : 'unfinished', r.reflect && r.reflect.text, r.reflect && r.reflect.note, stageAuto(r), r.stageFinal ?? '', r.memos.length].map(q).join(','); }))).join('\n');
    }
    const box = document.getElementById('copybox') as HTMLTextAreaElement; box.value = out;
    const say = (m: string) => { const sp = document.getElementById('copied'); if (sp) sp.textContent = m; };
    const fail = () => { box.focus(); box.select(); say('下の枠を長押ししてコピーしてください'); };
    try { navigator.clipboard.writeText(out).then(() => say('コピーしました'), fail); } catch (e) { fail(); }
  },
  async exportZip() {
    S.zipStat = '書き出しています…'; render();
    try {
      const { blob, filename, audioCount } = await buildZip(store);
      const file = new File([blob], filename, { type: 'application/zip' });
      const dl = () => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
      };
      // iPad では navigator.share で「ファイルに保存」や AirDrop に渡せる。使えなければ通常のダウンロード。
      if ((navigator as any).canShare && (navigator as any).canShare({ files: [file] })) {
        try {
          await (navigator as any).share({ files: [file], title: filename });
          S.zipStat = `書き出しました：${filename}（音声 ${audioCount} 件）`;
        } catch (e: any) {
          if (e && e.name === 'AbortError') { S.zipStat = '書き出しを やめました'; }
          else { dl(); S.zipStat = `ダウンロードしました：${filename}（音声 ${audioCount} 件）`; }
        }
      } else {
        dl();
        S.zipStat = `ダウンロードしました：${filename}（音声 ${audioCount} 件）`;
      }
      ev('exportZip', { filename, audioCount });
    } catch (e) {
      S.zipStat = '書き出しに失敗しました';
    }
    render();
  },
  resetAsk() { S.confirmReset = true; render(); },
  resetNo() { S.confirmReset = false; render(); },
  resetYes() { store.sessions = []; save(); clearAudio().catch(() => {}); revokeAllAudio(); S.confirmReset = false; render(); }
};

app.addEventListener('click', e => {
  const target = e.target as HTMLElement;
  const op = target.closest('[data-op]') as HTMLElement | null;
  if (op && S.screen === 'junbi') {
    const t = tri(), k = op.dataset.op!;
    if (S.jtool === 'start') { for (const g in t.gates) if (t.gates[g] === 'start') t.gates[g] = 'close'; t.gates[k] = 'start'; }
    else if (t.gates[k] !== 'start') t.gates[k] = t.gates[k] === 'close' ? 'open' : 'close';
    ev('gate', { gates: Object.assign({}, t.gates) }); render(); return;
  }
  const b = target.closest('[data-act]') as HTMLElement | null;
  if (b && ACT[b.dataset.act!]) ACT[b.dataset.act!](b.dataset.v);
});
function findRun(rid: string) {
  for (const s of store.sessions) { const r = s.runs.find((x: any) => x.id === rid); if (r) return r; }
  return null;
}
app.addEventListener('input', e => {
  const target = e.target as HTMLInputElement;
  // 研究者画面：run ごとの書き起こし・大人メモ
  const rt = target.dataset.rtext, rn = target.dataset.rnote;
  if (rt || rn) {
    const r = findRun((rt || rn) as string);
    if (r) { if (!r.reflect) r.reflect = { text: '', note: '', audio: [] }; if (rt) r.reflect.text = target.value; else r.reflect.note = target.value; save(); }
    return;
  }
  const f = target.dataset.field; if (!f) return;
  const v = target.value;
  if (f === 'pid') store.pid = v;
  else if (f === 'memoText') S.memo.text = v;
  else if (f === 'recText') run().reflect.text = v;
  else if (f === 'recNote') run().reflect.note = v;
  else if (tri()) tri()[f] = v;
  save();
});
app.addEventListener('change', e => {
  const target = e.target as HTMLSelectElement;
  const rid = target.dataset.rid; if (!rid) return;
  for (const s of store.sessions) { const r = s.runs.find((x: any) => x.id === rid); if (r) { r.stageFinal = target.value === '' ? null : Number(target.value); save(); } }
});

// ---- 録音（P0-2）の実行まわり --------------------------------------------
let REC: Recorder | null = null;
let recTimer: number | null = null;
const audioUrls = new Map<string, string>(); // 再生用の objectURL キャッシュ（id -> URL）

function fmtTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
}

async function stopRecording() {
  if (recTimer) { clearInterval(recTimer); recTimer = null; }
  if (!REC) { S.recording = false; render(); return; }
  const res = await REC.stop();
  S.recording = false;
  if (res && res.blob && res.blob.size > 0) {
    const r = run(), s = sess();
    if (r && r.reflect) {
      r.reflect.audio = r.reflect.audio || [];
      const id = 'a' + Date.now();
      const seq = r.reflect.audio.length + 1;
      const t = Date.now();
      try {
        const rec: AudioRecord = { id, blob: res.blob, mime: res.mime, sessionId: s ? s.id : '', runId: r.id, seq, durationMs: res.durationMs, t };
        await putAudio(rec);
        r.reflect.audio.push({ id, mime: res.mime, durationMs: res.durationMs, t, seq });
        ev('audioSave', { id, mime: res.mime, durationMs: res.durationMs });
        save();
      } catch (e) {
        S.recErr = 'ろくおんの ほぞんに しっぱいしました';
      }
    }
  }
  render();
}

function abortRecording() {
  if (recTimer) { clearInterval(recTimer); recTimer = null; }
  if (REC) REC.abort();
  S.recording = false;
}

async function removeAudio(id: string) {
  const r = run();
  if (r && r.reflect && r.reflect.audio) r.reflect.audio = r.reflect.audio.filter((a: any) => a.id !== id);
  const url = audioUrls.get(id);
  if (url) { URL.revokeObjectURL(url); audioUrls.delete(id); }
  try { await deleteAudio(id); } catch (e) {}
  ev('audioDel', { id }); save(); render();
}

/* rec 画面の <audio data-audio-id> に、IndexedDB から読んだ Blob の objectURL を割り当てる。
   再描画のたびに不要になった URL は破棄する。 */
async function hydrateAudio() {
  const els = Array.from(app.querySelectorAll('audio[data-audio-id]')) as HTMLAudioElement[];
  const needed = new Set<string>();
  for (const el of els) {
    const id = el.dataset.audioId!;
    needed.add(id);
    let url = audioUrls.get(id);
    if (!url) {
      const rec = await getAudio(id);
      if (!rec) continue;
      url = URL.createObjectURL(rec.blob);
      audioUrls.set(id, url);
    }
    if (el.getAttribute('src') !== url) el.setAttribute('src', url);
  }
  for (const [id, url] of Array.from(audioUrls.entries())) {
    if (!needed.has(id)) { URL.revokeObjectURL(url); audioUrls.delete(id); }
  }
}

function revokeAllAudio() {
  if (!audioUrls.size) return;
  for (const url of audioUrls.values()) URL.revokeObjectURL(url);
  audioUrls.clear();
}

// ---- 読み上げ（P0-3）: Web Speech API（speechSynthesis） -------------------
function speakQ() { if (S.screen === 'rec') speak(RECQ, { rate: 0.9 }); }

restoreUI(); // P0-7: 前回の画面・回から再開
render();
