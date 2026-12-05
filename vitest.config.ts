import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      include: ['src/core/select.ts', 'src/core/utm.ts'],
      thresholds: { lines: 95, perFile: true },
    },
  },
});
