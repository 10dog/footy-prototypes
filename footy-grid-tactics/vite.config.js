import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5182, strictPort: true },
  build: { chunkSizeWarningLimit: 1200 },
});
