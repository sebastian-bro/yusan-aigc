// Vite configuration enforcing isolated port 13100, API proxy to 13101, and disabled production sourcemaps.
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 13100,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:13101',
        changeOrigin: true,
      },
    },
  },
  build: {
    sourcemap: false,
    outDir: 'dist',
    emptyOutDir: true,
  },
});
