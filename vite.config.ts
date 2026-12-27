import { defineConfig } from 'vite';

export default defineConfig({
  // three.js alone is larger than Vite's default 500 kB warning threshold
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
});
