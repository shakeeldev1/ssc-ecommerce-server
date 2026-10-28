import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    globals: true,
    root: './',
    include: ['test/**/*.e2e-spec.ts'],
    fileParallelism: false,
    // Each file cold-starts the compiled server and logs in several accounts; 30s was too tight here.
    hookTimeout: 120_000,
    testTimeout: 15_000,
  },
});
