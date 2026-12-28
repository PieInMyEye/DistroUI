import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Dev: the Vite server proxies /api to the FastAPI backend on :8000, so the
// client only ever talks to same-origin paths (also true in production,
// where FastAPI serves the built bundle itself).
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    outDir: fileURLToPath(new URL('./dist', import.meta.url)),
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Recharts is the heavyweight; isolating it lets browsers cache it
        // across app updates and parse the shell chunk first.
        manualChunks: {
          'react-vendor': ['react', 'react-dom', 'react-dom/client'],
          'table-vendor': ['@tanstack/react-table'],
          charts: ['recharts'],
        },
      },
    },
  },
  server: {
    port: 3000,
    // Bind on every interface so container/preview proxies can reach it.
    host: '0.0.0.0',
    allowedHosts: true,
  },
});
