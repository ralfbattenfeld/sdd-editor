import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Relative asset paths — the built app must work from any host path
  // (GitHub Pages serves it from /sdd-editor/, local preview from /).
  base: './',
  server: {
    port: 5173,
  },
})