import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir:"./e2e",testMatch:["commander-mobile-combat-skip-observation.spec.ts"],
  workers:1,timeout:120000,
  use:{browserName:process.env.COMMANDER_SKIP_WEBKIT==="1"?"webkit":"chromium",
    locale:"en-US",baseURL:"https://mrrrodgers.github.io/Mtg/",trace:"retain-on-failure"},
});