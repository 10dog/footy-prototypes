import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5184, strictPort: true },
  build: { chunkSizeWarningLimit: 1200 },
});
