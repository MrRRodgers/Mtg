import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["commander-mobile-combat-skip.spec.ts", "commander-keyword-target-priority.spec.ts", "commander-shell-choice-visibility.spec.ts", "commander-live-preview-status.spec.ts", "commander-arena-lanes.spec.ts", "commander-enchanters-bane-choice.spec.ts", "commander-trigger-target-undo.spec.ts", "commander-landscape-game-log.spec.ts", "commander-card-art-retry.spec.ts", "commander-terminal-resume.spec.ts", "commander-action-undo.spec.ts", "commander-combat-undo.spec.ts", "commander-gold-outline.spec.ts", "commander-whats-new.spec.ts", "commander-card-longpress-menu.spec.ts", "commander-counted-permanent-preview.spec.ts", "commander-card-native-menu.spec.ts", "commander-mobile-attack-assignment.spec.ts", "commander-opponent-spell-preview.spec.ts", "commander-mobile-stable-rail.spec.ts", "commander-mobile-crowded-board.spec.ts", "commander-mobile-discover.spec.ts", "commander-mobile-target-overlay.spec.ts", "commander-mobile-hand-mana.spec.ts", "commander-mobile-attachment-packing.spec.ts", "commander-mobile-damage-dock.spec.ts", "commander-desktop-rail-jitter.spec.ts", "commander-portrait-support.spec.ts", "commander-landscape-support-summary.spec.ts", "commander-landscape-combat-layout.spec.ts", "commander-settings-navigation.spec.ts", "commander-player-profile.spec.ts", "commander-counter-visibility.spec.ts", "commander-free-cast-preview.spec.ts"],
  workers: 1,
  timeout: 120000,
  use: {
    browserName: "chromium",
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
