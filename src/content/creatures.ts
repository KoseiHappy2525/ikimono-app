/* 生き物のデータ（P1-8）。※内容は仮。確定したら書き換える（指示書9の未決事項）。
   追加のしかた: 下の { ... } を1つ足すだけ。キー（dango など）は parts の parts:[...] と対応。
   子どもに見える文字はすべて ひらがな・カタカナ・分かち書きで。 */
import type { Creature } from './types';

export const CREATURES: Record<string, Creature> = {
  dango: {
    name: 'ダンゴムシ',
    color: '#4a4a7a',
    parts: ['wakare', 'shimeri', 'akari'],
    catch: [
      'いしや うえきばちの したを そっと めくって さがそう',
      'あみの スプーンで つちごと すくおう',
      'スプーンを ゆらして つちを おとそう',
      'ケースの ★に やさしく いれよう',
    ],
  },
  waraji: {
    name: 'ワラジムシ',
    color: '#7a6a5a',
    parts: ['wakare', 'shimeri'],
    catch: [
      'しめった おちばや いしの したを さがそう',
      'うごきが はやいので スプーンで さきまわり',
      'つちを おとして そっと ケースへ',
      'つかまえたら すぐ フタを しめよう',
    ],
  },
  ari: {
    name: 'アリ',
    color: '#3a2a22',
    parts: ['esa', 'wakare'],
    catch: [
      'ぎょうれつを みつけよう',
      'あまい えさを すこし おいて まとう',
      'あつまったら スプーンで そっと すくおう',
      'かむ アリも いるので てで さわらない',
    ],
  },
};
