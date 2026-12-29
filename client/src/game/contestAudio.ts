import { audioManager, type ContestCue } from "../audio/AudioManager";

export type { ContestCue } from "../audio/AudioManager";

/** Contest beeps use the same lifecycle, safety gate and saved SFX gain. */
export function playContestCue(cue: ContestCue): void {
  audioManager.playContestCue(cue);
}
