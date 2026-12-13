import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const here = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  server: {
    host: '0.0.0.0',
    allowedHosts: ['.e2b.app'],
    fs: { allow: [path.resolve(here, '../..')] },
    hmr: false,
  },
  build: { rollupOptions: { output: { manualChunks: { three: ['three'] } } } },
});
