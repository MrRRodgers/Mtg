import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  testMatch: [
    "commander-arena-lanes.spec.ts",
    "commander-mobile-crowded-board.spec.ts",
    "commander-landscape-combat-layout.spec.ts",
    "commander-landscape-support-summary.spec.ts",
    "commander-mobile-attachment-packing.spec.ts",
    "commander-mobile-stable-rail.spec.ts",
    "commander-portrait-support.spec.ts",
  ],
  workers: 2,
  timeout: 120000,
  use: { browserName: "chromium", locale: "en-US", baseURL: "http://127.0.0.1:4178/Mtg/" },
  webServer: {
    command: `pnpm exec vite preview --host 127.0.0.1 --port 4178 --strictPort${process.env.ARENA_PREVIEW_DIST ? ` --outDir "${process.env.ARENA_PREVIEW_DIST}"` : ""}`,
    url: "http://127.0.0.1:4178/Mtg/",
    reuseExistingServer: false,
    timeout: 60000,
  },
});
