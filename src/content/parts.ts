/* パーツのデータ（P1-8）。※内容は仮。確定したら書き換える（指示書9の未決事項）。
   map:'maze' は迷路（わかれみち）、map:'rooms' は左右2部屋。
   rooms/cols は map:'rooms' のときだけ使う（左右のラベルと色）。
   chg は「なにを かえる？」の選択肢、key はそのおすすめ（黄色強調）。
   ※ 迷路の形・出口の位置・回転は P1-9（SVG差し替え＋座標データ）で扱う。ここは文言・選択肢が中心。 */
import type { Part } from './types';

export const PARTS: Record<string, Part> = {
  wakare: {
    name: 'わかれみち',
    map: 'maze',
    q: 'どの みちを とおって でぐちまで いくかな？',
    chg: ['rot', 'start', 'gate', 'bug', 'own'],
    key: 'rot',
    set2: 'あかい ところを ゲートで ふさごう',
    obs: ['でぐちに ついた', 'とちゅうで とまった'],
    hint: 'さいしょの まがりかどを よく みてね',
  },
  shimeri: {
    name: 'しめった へや・かわいた へや',
    map: 'rooms',
    rooms: ['しめった', 'かわいた'],
    cols: ['#a9cfe6', '#efe2bf'],
    q: 'どっちの へやに いく かな？',
    chg: ['swap', 'bug', 'own'],
    key: 'swap',
    set2: 'しめった へやに ぬらした スポンジを いれよう',
    obs: ['へやに はいった', 'うごかなかった'],
    hint: 'しばらく まって みよう',
  },
  iro: {
    name: 'あかい へや・あおい へや',
    map: 'rooms',
    rooms: ['あかいろ', 'あおいろ'],
    cols: ['#d6453f', '#3f63c4'],
    q: 'あかいろと あおいろ、どっちが すき かな？',
    chg: ['swap', 'bug', 'own'],
    key: 'swap',
    set2: 'あかい へやに あかシート、あおい へやに あおシートを しこう',
    obs: ['へやに はいった', 'うごかなかった'],
    hint: 'しばらく まって みよう',
  },
  esa: {
    name: 'えさの へや',
    map: 'rooms',
    rooms: ['あまい', 'しょっぱい'],
    cols: ['#f7c6d4', '#d7dde3'],
    q: 'どっちの えさに あつまる かな？',
    chg: ['swap', 'bug', 'own'],
    key: 'swap',
    set2: 'へやに えさを すこし おこう',
    obs: ['あつまった', 'あつまらなかった'],
    hint: 'なんびき いるか かぞえて みよう',
  },
};
