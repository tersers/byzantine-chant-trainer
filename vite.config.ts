import { defineConfig } from 'vitest/config';

// The app is served at https://tasos.ca/byzantine-chant/ (worker/ explains how that path reaches
// Cloudflare Pages). It is built into dist/byzantine-chant/ so the Pages project serves it at the
// same path, which keeps its preview URLs working too. dist/ is the folder that gets deployed.
const BASE = '/byzantine-chant/';

export default defineConfig({
  base: BASE,
  build: {
    outDir: `dist${BASE}`,
  },
  test: {
    environment: 'node',
  },
});
