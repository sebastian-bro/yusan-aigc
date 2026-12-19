// Vite config supporting dual-stack localhost, dynamic PORT/WEB_PORT/API_PORT (3000/3001), and no sourcemaps.
import net from 'node:net';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

function parsePort(raw: string | undefined, fallback: number): number {
  const num = Number(raw);
  return Number.isInteger(num) && num >= 1 && num <= 65535 ? num : fallback;
}

function resolveDualStackHost(explicitHost: string | undefined): Promise<string> {
  if (explicitHost && explicitHost !== '0.0.0.0' && explicitHost !== '::') {
    return Promise.resolve(explicitHost);
  }
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve('0.0.0.0'));
    probe.once('listening', () => {
      probe.close(() => resolve('::'));
    });
    probe.listen({ host: '::', port: 0, ipv6Only: false });
  });
}

export default defineConfig(async ({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const webPort = parsePort(env.PORT || env.WEB_PORT, 3000);
  const apiPort = parsePort(env.API_PORT, webPort + 1);
  const dualStackHost = await resolveDualStackHost(env.HOST?.trim());

  return {
    plugins: [react(), tailwindcss()],
    server: {
      host: dualStackHost,
      port: webPort,
      strictPort: true,
      proxy: {
        '/api': {
          target: `http://localhost:${apiPort}`,
          changeOrigin: true,
        },
      },
    },
    preview: {
      host: dualStackHost,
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
