import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  testMatch: ["commander-support-notice-review.spec.ts"],
  workers: 1,
  timeout: 120000,
  use: {
    browserName: process.env.PW_BROWSER === "webkit" ? "webkit" : "chromium",
    locale: "en-US",
    baseURL: "http://127.0.0.1:4178/Mtg/",
  },
  webServer: {
    command: "pnpm exec vite preview --host 127.0.0.1 --port 4178 --strictPort",
    url: "http://127.0.0.1:4178/Mtg/",
    reuseExistingServer: false,
    timeout: 60000,
  },
});
