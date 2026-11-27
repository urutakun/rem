import { defineConfig, type UserConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const target = process.env.REM_TARGET ?? 'page';

const targets: Record<string, UserConfig> = {
  content: {
    plugins: [react()],
    publicDir: 'public',
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      cssCodeSplit: false,
      modulePreload: false,
      rollupOptions: {
        input: resolve(root, 'src/content/inject.tsx'),
        output: {
          format: 'iife',
          name: 'REMContent',
          entryFileNames: 'content.js',
          inlineDynamicImports: true,
        },
      },
    },
  },
  background: {
    publicDir: false,
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      modulePreload: false,
      rollupOptions: {
        input: resolve(root, 'src/background/service-worker.ts'),
        output: {
          format: 'es',
          entryFileNames: 'background.js',
          inlineDynamicImports: true,
        },
      },
    },
  },
  page: {
    plugins: [react()],
    publicDir: false,
    build: {
      outDir: 'dist',
      emptyOutDir: false,
      modulePreload: false,
      rollupOptions: {
        input: resolve(root, 'standalone.html'),
        output: {
          format: 'es',
          entryFileNames: 'assets/[name].js',
          chunkFileNames: 'assets/[name].js',
          assetFileNames: 'assets/[name][extname]',
        },
      },
    },
  },
};

export default defineConfig(targets[target] ?? targets.page);
