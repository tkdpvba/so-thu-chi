import { defineConfig } from 'vite';
import path from 'node:path';
export default defineConfig({
  base: './',
  build: { outDir: 'dist-test', chunkSizeWarningLimit: 5000, target: 'es2020' },
  resolve: { alias: [{ find: /^\.\/firebase\.js$/, replacement: path.resolve('test/mock-firebase.js') }] },
});
