import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The built bundle is served by the Python WebUI server under /static/dist/,
// while the dev server proxies API + Socket.IO calls to the running backend.
export default defineConfig({
  base: '/static/dist/',
  plugins: [react(), tailwindcss()],
  build: {
    // When this repo is cloned into the main project as `web/`, the default
    // lands on the directory the Python WebUI server serves. Standalone
    // builds (CI, local preview) can point anywhere with the env var.
    outDir: process.env.CHIYUKI_WEBUI_OUTDIR || '../plugins/web_ui/static/dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: 'http://localhost:8080', changeOrigin: true },
      '/avatars': { target: 'http://localhost:8080', changeOrigin: true },
      '/socket.io': { target: 'http://localhost:8080', ws: true },
    },
  },
});
