import { defineConfig } from 'vitest/config';

/** Quick tests of single rules. No database needed. */
export default defineConfig({
  test: { globals: true, include: ['src/**/*.spec.ts'] },
});
