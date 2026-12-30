import { defineConfig } from 'vite';

// In development the page comes from Vite and everything else from a real server: WALLFRAME_SERVER=http://192.0.2.10:8787 bun run dev
const server = process.env.WALLFRAME_SERVER || 'http://localhost:8787';
const ROUTES = '^/(config|pair|health|ha|photos|icloud|frame|agent|metro|football|homelab|proxmox|colis|parcels)(/|\\?|$)';

// Rendered by Android WebView 106. cssTarget chrome61: that WebView rejects 4/8-digit hex colours the minifier would emit.
// Relative base: the address of the server is only known when the page is opened.
export default defineConfig({
  base: './',
  build: { target: 'chrome106', cssTarget: 'chrome61', assetsInlineLimit: 0 },
  server: { host: true, proxy: { [ROUTES]: { target: server, changeOrigin: true, ws: true } } },
});
