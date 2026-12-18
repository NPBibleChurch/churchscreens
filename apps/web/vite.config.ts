import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

const target = process.env.API_URL ?? 'http://localhost:8080';
export default defineConfig({
  plugins: [react(), tailwind()],
  server: { port: 5173, proxy: { '/api': { target, ws: true, changeOrigin: false }, '/device': { target, ws: true }, '/blob': target } },
  build: { outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 900 },
});
