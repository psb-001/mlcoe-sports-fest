import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    // Local dev: /api/* goes to the Worker (npm run dev:worker) backed by local D1.
    proxy: {
      "/api": "http://127.0.0.1:8787",
    },
  },
})
