import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/health': 'http://localhost:2567',
    },
  },
  build: {
    outDir: 'dist',
  },
});
