import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

const backend = process.env.SYNCROOM_BACKEND_URL || 'http://127.0.0.1:8083'

export default defineConfig({
  plugins: [vue()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: backend, changeOrigin: false },
      '/ws': { target: backend, ws: true },
    },
  },
})
