import { defineConfig } from 'vite'
import { resolve } from 'node:path'

export default defineConfig({
  clearScreen: false,
  server: { port: 5174, strictPort: true },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        overlay: resolve(__dirname, 'overlay.html'),
        bar: resolve(__dirname, 'bar.html'),
      },
    },
  },
  test: { include: ['src/**/*.test.ts'] },
})
