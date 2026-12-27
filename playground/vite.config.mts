import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
const nodeShim = fileURLToPath(new URL('./src/node-shim.ts', import.meta.url));

export default defineConfig({
  root,
  base: '/tslox/',
  resolve: {
    alias: [
      { find: /^fs$/, replacement: nodeShim },
      { find: /^readline$/, replacement: nodeShim },
    ],
  },
  server: {
    fs: {
      allow: [fileURLToPath(new URL('..', import.meta.url))],
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
});
