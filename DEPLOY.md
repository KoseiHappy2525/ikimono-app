# デプロイ手順（GitHub Pages）

iPad 実機で録音・共有まで試すには HTTPS 配信が必要です。GitHub Pages に公開します。
一度設定すれば、以後は `main` に push するだけで自動公開されます。

---

## 前提
- GitHub アカウント
- このフォルダ（`ikimono-app-handoff`）がローカルの git リポジトリであること（済み）

---

## 1. GitHub に空のリポジトリを作る
GitHub で新規リポジトリを作成（例：`ikimono-app`）。README などは入れず**空**で作る。

> 公開/非公開どちらでもOK（Pages は無料プランの private でも使えます）。

## 2. リモートを登録して push
`<ユーザー名>` と `<リポジトリ名>` を置き換えて、このフォルダで実行：

```bash
git remote add origin https://github.com/<ユーザー名>/<リポジトリ名>.git
```

```bash
git push -u origin main
```

## 3. Pages を有効化（Source を Actions に）
GitHub のリポジトリページで：
**Settings → Pages → Build and deployment → Source** を **「GitHub Actions」** に設定。

## 4. 公開を待つ
- push すると **Actions** タブで「Deploy to GitHub Pages」が自動で走ります（1〜2分）。
- 完了すると公開URLが出ます：`https://<ユーザー名>.github.io/<リポジトリ名>/`
  - （Settings → Pages の上部にも表示されます）

## 5. iPad で開く
iPad の Safari で上記URLを開く → 録音・ZIP共有まで試せます。
- 録音前に、研究者画面の **「マイクを確認」** を一度押して許可しておく。
- Safari の共有メニュー → **「ホーム画面に追加」** でアプリ風に。
  （※ 完全オフライン動作は P0-4（PWA）実装後。現状はネット接続が必要）

---

## 更新するとき
変更して push するだけで再公開されます：

```bash
git add -A && git commit -m "変更内容" && git push
```

---

## 仕組み・設定の場所
- ワークフロー：`.github/workflows/deploy.yml`（push で build → Pages へ公開）
- サブパス対応：`vite.config.ts` が CI で `VITE_BASE=/<リポジトリ名>/` を受け取り、
  `https://<ユーザー名>.github.io/<リポジトリ名>/` 配下で正しく動くようにしている。

### 補足
- **ユーザー/組織サイト**（`<ユーザー名>.github.io` という名前のリポジトリ）に置く場合は、
  ルート配信になるため `deploy.yml` の `VITE_BASE` を `/` にする。
- 独自ドメインを使う場合も同様にルート配信なら `VITE_BASE=/`。
