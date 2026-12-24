import { defineConfig } from 'vite';
// Relative paths, so the build works at any address, including a GitHub Pages project page.
export default defineConfig({ base: './', build: { target: 'es2022', chunkSizeWarningLimit: 900 } });
