import { defineConfig } from "@playwright/test";

// Drives the real Electron app against e2e/fake-graph.ts. Run `npm run build` first.
export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  use: { trace: "retain-on-failure" },
});
