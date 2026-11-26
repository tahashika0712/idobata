import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// 開発サーバーから backend へ中継する先。Cloudflare Tunnel でこのポート(5173)だけを公開すれば、
// HMDブラウザ向けのUIと VRChat ワールド向けの /api/vrc/world-state を同じURLで配信できる。
const backendTarget =
  process.env.VITE_DEV_PROXY_TARGET || "http://localhost:3000";

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173, // idea-discussion/backendのCORS設定に合わせたポート
    host: "0.0.0.0",
    allowedHosts: process.env.VITE_FRONTEND_ALLOWED_HOSTS?.split(",") || [],
    proxy: {
      "/api": { target: backendTarget, changeOrigin: true },
      "/uploads": { target: backendTarget, changeOrigin: true },
      "/socket.io": { target: backendTarget, changeOrigin: true, ws: true },
    },
  },
  esbuild: {
    keepNames: true,
    minifyIdentifiers: false,
  },
});
