import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// @types/node を入れず、設定ファイル内だけで process.env を参照できるようにする最小宣言。
declare const process: { env: Record<string, string | undefined> };

// GitHub Pages のプロジェクトサイトは https://<user>.github.io/<repo>/ で配信されるため、
// CI では VITE_BASE=/<repo>/ を渡してサブパスに合わせる（.github/workflows/deploy.yml）。
// ローカル（dev / preview）や未指定時は相対パス './' で動く。
// ※ ユーザー/組織サイト（<user>.github.io）に置く場合は VITE_BASE=/ を指定する。
// ビルド時刻を埋め込む（画面の版表示用。キャッシュが更新されたか一目で分かる）。
const BUILD_ID = new Date().toISOString().slice(5, 16).replace('T', ' ');

export default defineConfig({
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  base: process.env.VITE_BASE || './',
  server: {
    host: true,
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['apple-touch-icon.png', 'icons/*.png'],
      manifest: {
        name: 'いきものに きいて みよう',
        short_name: 'いきもの',
        description: '子どもの生き物観察アプリ（卒業研究）',
        lang: 'ja',
        dir: 'ltr',
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'landscape',
        background_color: '#f3f2ee',
        theme_color: '#f3f2ee',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // アプリの全資産を事前キャッシュ（初回オンライン後はオフラインで動く）
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff,woff2}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
});
