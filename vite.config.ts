import { defineConfig } from 'vite';

// GitHub Pages 等のサブパス配信にも対応できるよう base は相対パスにしておく。
// （P0-4 の PWA 対応・配信設定でここを調整する想定）
export default defineConfig({
  base: './',
  server: {
    host: true,
  },
});
