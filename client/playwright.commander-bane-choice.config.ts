import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch:"commander-enchanters-bane-choice.spec.ts",
  workers:1,
  timeout:180000,
  expect:{timeout:15000},
  use:{
    browserName:"chromium",
    locale:"en-US",
    baseURL:"http://127.0.0.1:4189/Mtg/",
    trace:"retain-on-failure"
  },
  webServer:{
    command:"pnpm exec vite preview --host 127.0.0.1 --port 4189 --strictPort",
    url:"http://127.0.0.1:4189/Mtg/",
    reuseExistingServer:false,
    timeout:60000
  }
});
