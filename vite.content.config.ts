import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// Builds the YouTube content script as a self-contained IIFE bundle
// so Chrome MV3 content_scripts never fail on ES module imports.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, 'src/content/youtube.ts'),
      name: 'BiliPorterContent',
      formats: ['iife'],
      fileName: () => 'content.js',
    },
    rollupOptions: {
      output: {
        extend: true,
      },
    },
  },
});
