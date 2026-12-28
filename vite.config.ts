import { defineConfig } from 'vite';
import { handTrackerPlugin } from './scripts/prepare-hand-ai.mjs';

export default defineConfig({
  plugins: [handTrackerPlugin()],
  worker: { format: 'es' },
  server: {
    hmr: false,
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      output: {
        codeSplitting: {
        groups: [
          {
            name: 'arena-camera-budget',
            test: /src[\\/]game[\\/](?:arenaCameraBudget|cameraRenderPacer|cameraPreflight)[.]ts$/,
            priority: 5,
          },
          {
            name: 'engine-vendor',
            test: /node_modules[\\/](?:three|xrblocks|three-mesh-bvh|three-pathfinding)(?:[\\/]|$)/,
            priority: 10,
          },
        ],
      },
      },
    },
  },
});
