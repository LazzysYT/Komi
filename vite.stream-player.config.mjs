import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const { VITE_MEDIA_CDN_URL = '' } = loadEnv(mode, process.cwd(), 'VITE_MEDIA_CDN_URL');
  return {
    base: './',
    envPrefix: [],
    define: { __KOMI_MEDIA_CDN_URL__: JSON.stringify(VITE_MEDIA_CDN_URL) },
    plugins: [react()],
    worker: { format: 'es' },
    publicDir: false,
    build: {
      outDir: 'dist/stream-player',
      cssCodeSplit: false,
      rollupOptions: {
        preserveEntrySignatures: 'strict',
        input: fileURLToPath(new URL('./src/components/player/mount.jsx', import.meta.url)),
        output: {
          entryFileNames: 'player.js',
          assetFileNames: (asset) => asset.names.some((name) => name.endsWith('.css'))
            ? 'player.css' : 'assets/[name]-[hash][extname]',
        },
      },
    },
  };
});
