import macrosPlugin from 'vite-plugin-babel-macros';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Transform lingui macros (e.g. `msg`) in the routers the tests import.
  plugins: [macrosPlugin()],
  test: {
    include: ['**/*.test.ts'],
  },
});
