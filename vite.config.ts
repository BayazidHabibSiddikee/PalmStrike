import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    hmr: false,
  },
  build: {
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      input: { index: 'index.html', cameraWorkbench: 'camera-workbench.html' },
      output: {
        codeSplitting: {
        groups: [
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
