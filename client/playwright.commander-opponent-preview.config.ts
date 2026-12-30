import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  testMatch: ["commander-opponent-spell-preview.spec.ts"],
  workers: 1,
  timeout: 120000,
  use: {
    browserName: process.env.COMMANDER_PREVIEW_WEBKIT === "1" ? "webkit" : "chromium",
    locale: "en-US",
    baseURL: "http://127.0.0.1:4186/Mtg/",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "pnpm exec vite preview --base /Mtg/ --host 127.0.0.1 --port 4186 --strictPort",
    url: "http://127.0.0.1:4186/Mtg/",
    reuseExistingServer: false,
    timeout: 60000,
  },
});
