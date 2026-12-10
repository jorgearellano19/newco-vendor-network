import { defineConfig } from 'vitest/config';
// Tests always run in fixture mode with prompt v2, regardless of a local .env (loadEnvFile does not override these).
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    env: { EXTRACTOR_MODE: 'fixture', PROMPT_VERSION: 'v2', FORCE_EXTRACTOR_FAILURE: 'false' },
  },
});
