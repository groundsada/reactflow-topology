import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Classic scripts and stylesheets load in an opaque-origin iframe without CORS;
// ES modules do not. Keep the deployable HTML readable and the bundle external.
export default defineConfig({
  plugins: [react()],
  base: './',
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  resolve: { alias: { dagre: 'dagre/dist/dagre.js' } },
  publicDir: 'embed-static',
  build: {
    outDir: 'dist-embed',
    emptyOutDir: true,
    minify: false,
    cssMinify: false,
    lib: { entry: 'src/embed.tsx', name: 'SiteRMTopology', formats: ['iife'], fileName: () => 'embed.js', cssFileName: 'embed' },
  },
})
