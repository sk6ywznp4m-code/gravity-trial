import { configDefaults, defineConfig } from "vitest/config";

// Playwright-тесты (e2e/) запускаются отдельно: pnpm test:e2e
export default defineConfig({
  test: { exclude: [...configDefaults.exclude, "e2e/**"] },
});
