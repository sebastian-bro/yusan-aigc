// Vite configuration supporting dynamic locked WEB_PORT/API_PORT (default 3000/3001) and disabled sourcemaps.
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

function parsePort(raw: string | undefined, fallback: number): number {
  const num = Number(raw);
  return Number.isInteger(num) && num >= 1 && num <= 65535 ? num : fallback;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const webPort = parsePort(env.WEB_PORT, 3000);
  const apiPort = parsePort(env.API_PORT, 3001);

  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: webPort,
      strictPort: true,
      proxy: {
        '/api': {
          target: `http://127.0.0.1:${apiPort}`,
          changeOrigin: true,
        },
      },
    },
    preview: {
      port: webPort,
      strictPort: true,
    },
    build: {
      sourcemap: false,
      outDir: 'dist',
      emptyOutDir: true,
    },
  };
});
