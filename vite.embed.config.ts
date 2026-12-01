import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

// One self-contained embed.html: sandboxed (opaque origin) iframes cannot load
// separate module scripts without CORS headers, and one file is simpler to ship.
export default defineConfig({
  plugins: [react(), viteSingleFile()],
  base: './',
  publicDir: false,
  build: { outDir: 'dist-embed', emptyOutDir: true, rollupOptions: { input: 'embed.html' } },
})
