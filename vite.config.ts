import { defineConfig } from 'vite';
import { rehearsalAssetsPlugin } from './scripts/rehearsal-assets.mjs';
import { handTrackerPlugin } from './scripts/prepare-hand-ai.mjs';

export default defineConfig(({ mode }) => ({
  define: { __PALMSTRIKE_REHEARSAL__: JSON.stringify((mode === 'rehearsal' || mode === 'static-beta')), __PALMSTRIKE_STATIC_BETA__: JSON.stringify(mode === 'static-beta') },
  publicDir: (mode === 'rehearsal' || mode === 'static-beta') ? false : 'public',
  plugins: [handTrackerPlugin(), ...((mode === 'rehearsal' || mode === 'static-beta') ? [rehearsalAssetsPlugin({staticBeta:mode==='static-beta'})] : [])],
  worker: { format: 'es' },
  server: {
    hmr: false,
  },
  build: {
    outDir: mode==='static-beta'?'dist-static-beta':mode==='rehearsal'?'dist-rehearsal':'dist',
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      output: {
        codeSplitting: {
        groups: [
          {
            name: 'avatar-identity',
            test: /src[\\/](?:vrmLibrary|game[\\/]replayCast)[.]ts$/,
            priority: 5,
          },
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
}));
