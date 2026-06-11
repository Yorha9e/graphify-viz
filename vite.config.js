import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: true,
    rollupOptions: {
      // GSAP and Three.js are loaded as UMD globals via <script> in
      // index.html. Externalizing them keeps the bundle small AND makes
      // the dist/ portable: it can be shipped inside the Python
      // package without node_modules.
      external: ['gsap', 'three', 'three/examples/jsm/controls/OrbitControls.js'],
      output: {
        globals: {
          gsap: 'gsap',
          three: 'THREE',
          'three/examples/jsm/controls/OrbitControls.js': 'OrbitControls',
        },
      },
    },
  },
  server: {
    port: 5173,
    open: true,
  },
})
