/** Local display identity, not an account or credential. */
export const PLAYER_PROFILE_KEY = "phase-player-profile";
export const PLAYER_PROFILE_CHANGED = "phase:player-profile-changed";
export const PROFILE_AVATARS = ["shield", "swords", "spark", "crown", "leaf", "wave", "bello"] as const;
export type ProfileAvatar = typeof PROFILE_AVATARS[number];
export interface PlayerProfile { id: string; name: string; avatar: ProfileAvatar }
export function isPlayerProfile(value: unknown): value is PlayerProfile {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const p = value as PlayerProfile;
  return Object.keys(p).length === 3 && typeof p.id === "string" && /^[A-Za-z0-9-]{8,80}$/.test(p.id)
    && typeof p.name === "string" && p.name === p.name.trim() && p.name.length >= 1 && p.name.length <= 32
    && !/[\u0000-\u001f\u007f]/.test(p.name) && PROFILE_AVATARS.includes(p.avatar);
}
export function readPlayerProfile(): PlayerProfile | null {
  try { const p: unknown = JSON.parse(localStorage.getItem(PLAYER_PROFILE_KEY) ?? "null"); return isPlayerProfile(p) ? p : null; }
  catch { return null; }
}
export function writePlayerProfile(profile: PlayerProfile): void {
  if (!isPlayerProfile(profile)) throw new Error("Choose a valid name and avatar.");
  localStorage.setItem(PLAYER_PROFILE_KEY, JSON.stringify(profile));
  window.dispatchEvent(new Event(PLAYER_PROFILE_CHANGED));
}
export function ensurePlayerProfile(): PlayerProfile {
  const current = readPlayerProfile();
  if (current) return current;
  const next: PlayerProfile = { id: globalThis.crypto.randomUUID(), name: "Player", avatar: "shield" };
  writePlayerProfile(next);
  return next;
}
