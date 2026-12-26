import { defineConfig } from 'vite';

const base = process.env.PALMSTRIKE_BASE_PATH || '/';
if (!/^\/(?:[A-Za-z0-9_-]+\/)*$/.test(base)) {
  throw new Error('PALMSTRIKE_BASE_PATH must be a slash-delimited path ending in /');
}

export default defineConfig({
  base,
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
