import { defineConfig } from 'vitest/config';

export default defineConfig({
  // the limits are there for a test that hangs: the five seconds they are by default pass on a machine that is busy with something else (what must be quick has a test that measures it)
  test: { environment: 'node', include: ['src/**/*.test.ts'], testTimeout: 20_000, hookTimeout: 20_000 },
});
