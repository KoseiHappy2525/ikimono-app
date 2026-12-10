# 引き継ぎメモ（いきものに きいて みよう）

新しい会話にこの内容を貼り付ければ続きを進められます。
（メモ `ikimono-app-project.md` も自動で読み込まれますが、これ単体でも続けられるようにしています）

---

卒研の子ども向けiPad観察アプリ「いきものに きいて みよう」の続きをお願いします。

## 場所・環境
- 作業フォルダ: `/Users/saitoukousei/Desktop/卒研claude/卒研/ikimono-app-handoff`
- リポジトリ: github.com/KoseiHappy2525/ikimono-app（public）
- 公開URL: https://koseihappy2525.github.io/ikimono-app/
- 技術: Vite + 素のTypeScript（UIライブラリなし）。PWA/オフライン対応。
  録音=MediaRecorder+IndexedDB、読み上げ=speechSynthesis、書き出し=JSZip。
- 冊子SVG素材: `/Users/saitoukousei/Desktop/卒研claude/卒研/svgデータ/SVG/`
  （アートボード4〜13＝A4各ページ。迷路=6おきかた/7なぞり、8/9=しめり、10/11=いろ、12/13=てんとう）
- 指示書: 同プロジェクトの `CLAUDE_CODE_PROMPT.md`（P0〜P2）／試作の正は `prototype_index.html`

## 運用ルール（重要）
- gitのCLI認証なし → アシスタントはコミットまで。pushは必ずユーザーが GitHub Desktop の「Push origin」で行う。
- mainへpushすると GitHub Actions が自動デプロイ。
- iOSのPWAキャッシュが古いまま残りやすい。反映しない時は iPadで ①Safari 2回リロード ②設定→Safari→詳細→Webサイトデータ→koseihappy2525.github.io を削除。
- intro画面の左下に「v MM-DD hh:mm」（ビルド時刻）を表示中 → iPadでキャッシュが更新されたか一目で判別できる。
- 子ども向け文言はすべて ひらがな/カタカナ＋分かち書き。研究者画面は漢字OK。横向きiPad・指操作・観察中は静か（アニメ/音なし）。

## 現状（すべてコミット&プッシュ済み。HEAD=38ad373）
- P0全部 + P1-8（コンテンツ外部化 `src/content/creatures.ts`・`parts.ts`・`types.ts`）実装済み。
- 研究者画面: 説明画面の右下を3秒長押しで入る。runごと詳細カード（録音再生・書き起こし・大人メモ・段階0〜3判定）。
- 迷路(P1-9): 冊子パーツA(アートボード7)を100×100に実寸トレース（main.tsの `mazeG`/`MAZE_WALLS`/`OP`）。配色=枠`#b9b9b9`/通路白/壁`#cbcbcb`。
  - でぐち: 下3通路 B0(左端x18=スタート)/B1(中央x50)/B2(中央右x80)、左L1/L2、右R1。
  - デフォルトのふさぐ(close)=左辺2か所 L1/L2（R1はあける）。B0=start。
  - 回転(かえる)は「3×3迷路の内部の壁 MAZE_WALLS だけ」rotate。枠・でぐち・スタートは固定。
- じゅんびは2ステップ:
  - 1/2=おきかた（`mazeOkikataSVG`）: 4×4グリッドに 3×3迷路(左上)＋扉パーツ（右上1×1・左下1×1=★・下中央1×2、右列は空き）が上から順に落ちてハマる（`.dropin`）。冊子アートボード6どおり。
  - 2/2=「あかい ところを ゲートで ふさごう」＋最後に★へいきもの。
  - ※なぞり/ゲーム画面(よそう/みる/けっか)はフル表示のまま（冊子ページ7）。
- 【ハマりどころ】`mazeOkikataSVG`の迷路は `scale(0.75)` と `.dropin`(落下アニメ)を**別々の`<g>`**に分けること。同じ要素に付けるとCSSアニメのtransformがscaleを上書きして迷路が全面(4×4)描画になり他パーツに被る（`fb6fc19`で修正済み）。

## 確認手順
- 開発プレビュー: `cd ikimono-app-handoff && npm run dev` → ブラウザペインで http://localhost:5173/
  （ビューポートは横向き1024×768に。落下アニメの静止確認は `.dropin{animation:none}` をJSで注入。ただし `transform:none` は付けない＝scaleが消えるため）
- ビルド確認: `npm run build`

## 次の候補（未対応。急がない）
- 部屋パーツ(しめり/いろ)のおきかた(じゅんび1/2)を冊子8・10に合わせる（今は2部屋がグリッドに落ちる簡易版）。
- 「いろ」の内容: 冊子は あかいろ/あおいろ(赤青)だが、アプリは今 あかるい/くらい(明暗)の仮のまま → 冊子に合わせるか要判断。
- P1-10: 生き物/パーツの画像素材を `public/assets` へ（要素材）。
- 指示書9の未決事項（最終組合せ・問題文・かえる選択肢・捕まえ方・録音上限時間・グループ運用）。
- 実機でしか検証できない: 録音の実キャプチャ・読み上げの実音声・PWA機内モード通し＋ホーム画面追加。

迷ったら質問してください。検証は2027年1月12・13日に子どもで実施予定。
