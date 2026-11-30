import { defineConfig, devices } from "@playwright/test";

// This spec starts its own isolated website and fixture backend.
export default defineConfig({
  testDir: ".",
  testMatch: "static-overview-map.spec.ts",
  outputDir: "../test-results/static-overview-isolated",
  workers: 1,
  reporter: "list",
  use: { trace: "retain-on-failure", ...devices["Desktop Chrome"] },
});
