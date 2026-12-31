import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir:"./e2e",
  testMatch:["commander-card-native-menu.spec.ts"],
  workers:1, timeout:120000,
  use:{browserName:process.env.COMMANDER_NATIVE_MENU_WEBKIT==="1"?"webkit":"chromium",locale:"en-US",baseURL:"http://127.0.0.1:4188/Mtg/",trace:"retain-on-failure"},
  webServer:{command:"pnpm exec vite preview --base /Mtg/ --host 127.0.0.1 --port 4188 --strictPort",url:"http://127.0.0.1:4188/Mtg/",reuseExistingServer:false,timeout:60000},
});
