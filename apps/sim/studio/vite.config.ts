import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// A separate entry for Pages. Do not include the town, server or player state on the landing page.
export default defineConfig({
  root: 'studio', base: './', publicDir: false, plugins: [react()],
  build: { outDir: '../../../site/studio', emptyOutDir: true },
});
