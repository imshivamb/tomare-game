import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts so tests don't load the Devvit build plugin.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts', 'tools/checks/**/*.test.ts'],
  },
});
