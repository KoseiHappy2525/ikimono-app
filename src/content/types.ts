/* コンテンツの型（P1-8）。
   生き物・パーツの中身は src/content/creatures.ts と parts.ts を編集すれば、
   ロジック（src/main.ts）を触らずに差し替えられる。ここは「どんな項目があるか」の定義。 */

// maze=迷路3×3 / rooms=左右2部屋 / tray=3×1トレイ（しめり。中央下に1×1スタート）
// pair=縦長1×2の部屋が左右、その間(下)に1×1スタート（いろ。色パーツ1/2キット）
// food=3×3のU字（中央・上の真ん中は穴）。左右の腕の上端に食べ物のくぼみ、中央の穴に1×1スタート（えさ）
export type MapKind = 'maze' | 'rooms' | 'tray' | 'pair' | 'food';

// 「なにを かえる？」の選択肢キー
//  rot=パーツを まわす / start=スタートを かえる / gate=ふさぐ でぐちを かえる
//  swap=へやを いれかえる / bug=ちがう こに する / own=じぶんで かんがえた
export type ChangeKey = 'rot' | 'start' | 'gate' | 'swap' | 'bug' | 'own';

export interface Creature {
  name: string;      // 画面に出す名前（カタカナ）
  color: string;     // アイコンの色（#rrggbb）
  parts: string[];   // この生き物で使えるパーツのキー（parts.ts のキー）。並び順＝表示順
  catch: string[];   // つかまえかた（基本4ステップ。増減は自由）
}

export interface Part {
  name: string;              // パーツ名（画面見出し）
  map: MapKind;              // 地図の種類（迷路=maze / 部屋=rooms）
  q: string;                 // 問題文（「○○かな？」）
  chg: ChangeKey[];          // 「なにを かえる？」に出す選択肢
  key: ChangeKey;            // そのうち おすすめ（黄色で強調）1つ
  set2: string;              // じゅんび2の文（パーツごとの準備）
  obs: [string, string];     // 観察のあとの2択ボタン（[できた側, できなかった側]）
  hint: string;              // こまったとき用のヒント（答えは出さない）
  rooms?: [string, string];  // 部屋型(map:'rooms')のときの左右ラベル
  cols?: [string, string];   // 部屋型のときの左右の色（#rrggbb）
}
