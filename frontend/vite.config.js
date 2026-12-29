import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Development proxies keep cookies first-party (no CORS/CSRF friction).
// In production the built `dist/` is served by a reverse proxy (see nginx.conf)
// that forwards /api, /uploads and /socket.io to the API service.
// VITE_API_TARGET / VITE_PORT let the Playwright suite run an isolated stack.
const apiTarget = process.env.VITE_API_TARGET || 'http://localhost:4000';
const webPort = Number(process.env.VITE_PORT || 5173);

const proxy = {
  '/api': { target: apiTarget, changeOrigin: true },
  '/uploads': { target: apiTarget, changeOrigin: true },
  '/socket.io': { target: apiTarget, ws: true, changeOrigin: true },
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: webPort,
    strictPort: true,
    proxy,
  },
  preview: {
    port: Number(process.env.VITE_PREVIEW_PORT || 4173),
    proxy,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1400,
  },
});
