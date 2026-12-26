import { bindings, defineConfig, exports as workerExports } from 'cf/config';

// This configuration targets a separate staging Worker and SQLite namespace.
const name = 'palmstrike-arena-staging';

export default defineConfig({
  worker: {
    name,
    compatibilityDate: '2026-12-26',
    entrypoint: './worker.js',
    exports: { RoomHub: workerExports.durableObject({ storage: 'sqlite' }) },
    env: {
      ROOMS: bindings.durableObject({ worker: name, exportName: 'RoomHub' }),
      ARENA_CONNECTIONS: bindings.rateLimit({ namespace: '41001', simple: { limit: 60, period: 60 } }),
      ARENA_CREATES: bindings.rateLimit({ namespace: '41002', simple: { limit: 12, period: 60 } }),
      REALTIME_SFU_APP_ID: bindings.secret(),
      REALTIME_SFU_BEARER_TOKEN: bindings.secret(),
      REALTIME_TURN_KEY_ID: bindings.secret(),
      REALTIME_TURN_KEY_SECRET: bindings.secret(),
    },
  },
});
