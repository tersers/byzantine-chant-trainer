import { defineConfig } from 'vitest/config';

// The app is served at https://tasos.ca/byzantine-chant/. It is built into dist/byzantine-chant/ and
// dist/ is deployed as static assets (see wrangler.jsonc), so URLs map straight onto files.
const BASE = '/byzantine-chant/';

export default defineConfig({
  base: BASE,
  build: {
    outDir: `dist${BASE}`,
    // Keep the AudioWorklet script a real file: some browsers won't load a worklet from a data: URL.
    assetsInlineLimit: (file) => (file.endsWith('worklet.js') ? false : undefined),
  },
  test: {
    environment: 'node',
  },
});
