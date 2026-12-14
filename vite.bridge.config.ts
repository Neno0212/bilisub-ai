import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Builds the MAIN-world YouTube page bridge as a self-contained IIFE bundle.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, 'src/content/page-bridge.ts'),
      name: 'BiliPorterPageBridge',
      formats: ['iife'],
      fileName: () => 'page-bridge.js',
    },
    rollupOptions: {
      output: {
        extend: true,
      },
    },
  },
});
