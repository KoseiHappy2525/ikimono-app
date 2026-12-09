import { defineConfig } from 'vite';

// @types/node を入れず、設定ファイル内だけで process.env を参照できるようにする最小宣言。
declare const process: { env: Record<string, string | undefined> };

// GitHub Pages のプロジェクトサイトは https://<user>.github.io/<repo>/ で配信されるため、
// CI では VITE_BASE=/<repo>/ を渡してサブパスに合わせる（.github/workflows/deploy.yml）。
// ローカル（dev / preview）や未指定時は相対パス './' で動く。
// ※ ユーザー/組織サイト（<user>.github.io）に置く場合は VITE_BASE=/ を指定する。
export default defineConfig({
  base: process.env.VITE_BASE || './',
  server: {
    host: true,
  },
});
