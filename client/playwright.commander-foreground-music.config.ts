import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["commander-foreground-music.spec.ts"],
  workers: 1,
  timeout: 180000,
  projects: [
    { name: "Android Chrome", use: { ...devices["Pixel 7"], browserName: "chromium", viewport: { width: 852, height: 393 }, serviceWorkers: "block" } },
    { name: "iPhone WebKit", use: { ...devices["iPhone 13"], browserName: "webkit", viewport: { width: 852, height: 393 }, serviceWorkers: "block" } },
  ],
  use: { locale: "en-US", baseURL: "http://127.0.0.1:4178/Mtg/" },
  webServer: {
    command: "pnpm exec vite preview --host 127.0.0.1 --port 4178 --strictPort",
    url: "http://127.0.0.1:4178/Mtg/",
    reuseExistingServer: false,
    timeout: 60000,
  },
});
