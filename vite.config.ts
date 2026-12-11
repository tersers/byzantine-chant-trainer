import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base so the build works from any path, including GitHub Pages project sites.
  base: './',
  test: {
    environment: 'node',
  },
});
