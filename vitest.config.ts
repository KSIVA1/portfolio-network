import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    exclude: [...configDefaults.exclude, 'tests/live/**'],
    coverage: {
      include: ['src/core/select.ts', 'src/core/utm.ts'],
      thresholds: { lines: 95, perFile: true },
    },
  },
});
