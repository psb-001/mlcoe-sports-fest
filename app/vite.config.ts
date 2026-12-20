import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Local dev: /api/* goes to the Worker (npm run dev:worker) backed by local D1.
    // Keep changeOrigin: false so Host & Better Auth cookies match localhost:5173.
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8787',
        changeOrigin: false,
      },
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /node_modules[\\/](react|react-dom|react-router-dom|react-router|scheduler)[\\/]/,
              priority: 40,
            },
            {
              name: 'motion',
              test: /node_modules[\\/](gsap|lenis)[\\/]/,
              priority: 30,
            },
            {
              name: 'query',
              test: /node_modules[\\/](@tanstack[\\/](react-query|query-core)|sonner)[\\/]/,
              priority: 25,
            },
          ],
        },
      },
    },
  },
});
