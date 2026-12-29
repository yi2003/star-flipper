import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the build can be dropped on any static host or sub-path.
  base: './',
  build: { chunkSizeWarningLimit: 900 },
  test: { testTimeout: 60_000 },
});
