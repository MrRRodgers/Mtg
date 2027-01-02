import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir:"./e2e",testMatch:process.env.COMMANDER_KEYWORD_TARGET_EXPECT_OLD === "1" ? "commander-keyword-target-priority.spec.ts" : ["commander-keyword-target-priority.spec.ts", "commander-mobile-target-overlay.spec.ts"],workers:1,timeout:120_000,
  use:{browserName:"chromium",locale:"en-US",baseURL:"http://127.0.0.1:4178/Mtg/",trace:"retain-on-failure"},
  webServer:{command:"pnpm exec vite preview --host 127.0.0.1 --port 4178 --strictPort",url:"http://127.0.0.1:4178/Mtg/",reuseExistingServer:false,timeout:60_000}
});
