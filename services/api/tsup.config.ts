import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts', 'src/worker.ts', 'src/db/migrate.ts', 'src/db/seed.ts'],
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  sourcemap: true,
  clean: true,
  splitting: false,
  dts: false,
  // The shared domain package is TypeScript source; bundle it so the runtime
  // image does not need a TypeScript loader.
  noExternal: ['@insurecore/shared'],
  external: ['pg-native'],
});
