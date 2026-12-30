import { defineConfig } from 'vitest/config';

/** Whole-app tests. Each file creates and removes its own database. */
export default defineConfig({
  test: {
    globals: true,
    include: ['test/**/*.e2e-spec.ts'],
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
