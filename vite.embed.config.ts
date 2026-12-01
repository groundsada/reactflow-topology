import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relative base so the bundle can be served from any path by RTMon or SiteRM.
export default defineConfig({
  plugins: [react()],
  base: './',
  publicDir: false,
  build: { outDir: 'dist-embed', emptyOutDir: true, rollupOptions: { input: 'embed.html' } },
})
