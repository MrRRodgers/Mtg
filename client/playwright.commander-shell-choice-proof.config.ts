import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  testMatch: "commander-shell-choice-visibility.spec.ts",
  workers: 1,
  timeout: 120000,
  use: { browserName:"chromium", locale:"en-US", baseURL:"http://127.0.0.1:4188/Mtg/" },
  webServer: {
    command: "pnpm exec vite preview --host 127.0.0.1 --port 4188 --strictPort",
    url: "http://127.0.0.1:4188/Mtg/",
    reuseExistingServer: false,
    timeout: 60000,
  },
});
