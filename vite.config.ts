import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    // three.js alone is ~960 kB minified (its own long-cached chunk).
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      output: {
        // Separate, long-cacheable vendor chunks.
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\/]three[\/]/ },
            { name: 'postprocessing', test: /node_modules[\/](postprocessing|n8ao)[\/]/ },
            { name: 'vendor', test: /node_modules[\/]/ },
          ],
        },
      },
    },
  },
});
