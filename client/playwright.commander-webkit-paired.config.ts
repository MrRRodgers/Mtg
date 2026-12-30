import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  testMatch: ["commander-webkit-timing-paired.spec.ts"],
  workers: 1,
  retries: 0,
  timeout: 240000,
  use: { browserName: "webkit", locale: "en-US" },
  webServer: [
    { command: "pnpm exec vite preview --host 127.0.0.1 --port 4178 --strictPort --outDir dist-paired-old", url: "http://127.0.0.1:4178/Mtg/", reuseExistingServer: false, timeout: 60000 },
    { command: "pnpm exec vite preview --host 127.0.0.1 --port 4179 --strictPort --outDir dist-paired-new", url: "http://127.0.0.1:4179/Mtg/", reuseExistingServer: false, timeout: 60000 },
  ],
});
