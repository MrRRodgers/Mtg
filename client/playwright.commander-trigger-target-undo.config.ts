import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  testMatch: ["commander-trigger-target-undo.spec.ts", "commander-combat-undo.spec.ts"],
  workers: 1,
  timeout: 240_000,
  use: { browserName: "chromium", locale: "en-US", baseURL: "http://127.0.0.1:4178/Mtg/", trace: "retain-on-failure" },
  webServer: { command: "pnpm exec vite preview --host 127.0.0.1 --port 4178 --strictPort", url: "http://127.0.0.1:4178/Mtg/", reuseExistingServer: false, timeout: 60_000 },
});
