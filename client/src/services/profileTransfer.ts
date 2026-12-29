import { applyBackup, buildBackup, isBackupV1, mergeDeckCollections, type PhaseBackupV1 } from "./backup";
import { isUserOwnedStorageKey, PROFILE_REPLACEMENT_KEY } from "../constants/storage";
import { MATCH_KEY_PREFIX, readRecord } from "./deckMatchRecords";
import { ensurePlayerProfile, isPlayerProfile, PLAYER_PROFILE_KEY, writePlayerProfile } from "./playerProfile";
import { withSavedDeckLibrary } from "./savedDeckTransaction";

const MAX_BACKUP = 8 * 1024 * 1024;
const safeKey = (s: string) => s.length > 0 && s.length <= 200 && !["__proto__", "constructor", "prototype"].includes(s) && !/[\u0000-\u001f]/.test(s);
function record(v: unknown): v is Record<string, unknown> { return !!v && typeof v === "object" && !Array.isArray(v); }
function safeTree(v: unknown, depth = 0): boolean {
  if (depth > 40) return false;
  if (Array.isArray(v)) return v.every(x => safeTree(x, depth + 1));
  if (record(v)) return Object.entries(v).every(([k, x]) => safeKey(k) && !/^(api[-_]?key|access[-_]?token|refresh[-_]?token|auth[-_]?token|player[-_]?token|password|credential|client[-_]?secret|secret|authorization)$/i.test(k) && safeTree(x, depth + 1));
  return v === null || ["string", "number", "boolean"].includes(typeof v);
}
const parse = (raw: string | null | undefined): unknown => raw == null ? null : JSON.parse(raw);
function validDeck(raw: string): boolean {
  const d = parse(raw);
  const entry = (x: unknown) => record(x) && typeof x.name === "string" && x.name.length > 0 && x.name.length <= 300 && Number.isSafeInteger(x.count) && Number(x.count) > 0 && Number(x.count) <= 10000;
  return record(d) && safeTree(d) && Array.isArray(d.main) && d.main.every(entry)
    && Array.isArray(d.sideboard) && d.sideboard.every(entry)
    && (d.commander === undefined || Array.isArray(d.commander) && d.commander.every(x => typeof x === "string" || record(x) && typeof x.name === "string"));
}
function validateBackup(value: unknown): PhaseBackupV1 {
  if (!isBackupV1(value) || !record(value) || !record(value.decks)) throw new Error("Unsupported or invalid backup file.");
  const fields = ["version","exportedAt","preferences","draftWorkspacePreferences","decks","deckMetadata","deckFolders","activeDeck","feedSubscriptions","feedDeckOrigins","playerProfile","matchRecords"];
  if (Object.keys(value).some(k => !fields.includes(k))) throw new Error("Unexpected backup fields.");
  if (!Object.entries(value.decks).every(([n, raw]) => safeKey(n) && validDeck(raw))) throw new Error("A deck is malformed.");
  for (const raw of [value.preferences, value.draftWorkspacePreferences, value.deckMetadata, value.deckFolders, value.feedSubscriptions, value.feedDeckOrigins]) {
    if (!safeTree(parse(raw))) throw new Error("Invalid or unsafe settings or deck metadata.");
  }
  const prefs = parse(value.preferences);
  if (prefs !== null && (!record(prefs) || !record(prefs.state))) throw new Error("Invalid preferences.");
  const draftPrefs = parse(value.draftWorkspacePreferences);
  if (draftPrefs !== null && !record(draftPrefs)) throw new Error("Invalid draft preferences.");
  const meta = parse(value.deckMetadata);
  if (meta !== null && (!record(meta) || !Object.values(meta).every(x => record(x) && typeof x.addedAt === "number" && Number.isFinite(x.addedAt)
    && (x.matchRecordId === undefined || typeof x.matchRecordId === "string" && safeKey(x.matchRecordId))))) throw new Error("Invalid deck metadata.");
  const folders = parse(value.deckFolders);
  if (folders !== null && (!Array.isArray(folders) || !folders.every(x => record(x) && typeof x.id === "string" && typeof x.name === "string" && typeof x.order === "number" && Number.isFinite(x.order)))) throw new Error("Invalid deck folders.");
  const subscriptions = parse(value.feedSubscriptions);
  if (subscriptions !== null && (!Array.isArray(subscriptions) || !subscriptions.every(x => record(x) && typeof x.sourceId === "string" && typeof x.url === "string" && ["bundled","remote"].includes(String(x.type))))) throw new Error("Invalid feed subscriptions.");
  const origins = parse(value.feedDeckOrigins);
  if (origins !== null && (!record(origins) || !Object.values(origins).every(x => typeof x === "string"))) throw new Error("Invalid feed origins.");
  if (value.activeDeck !== null && !safeKey(value.activeDeck)) throw new Error("Invalid active deck.");
  if (value.playerProfile !== undefined && !isPlayerProfile(value.playerProfile)) throw new Error("Invalid player profile.");
  if (value.matchRecords !== undefined) {
    if (!value.playerProfile || !record(value.matchRecords) || Object.keys(value.matchRecords).length > 25000) throw new Error("Invalid match history.");
    for (const [id, match] of Object.entries(value.matchRecords)) {
      if (!safeKey(id) || !record(match) || ![2, 3].includes(Object.keys(match).length)
        || !(match.deckId === null || typeof match.deckId === "string" && safeKey(match.deckId))
        || !["win", "loss", "draw"].includes(String(match.outcome))
        || (match.profileId !== undefined && match.profileId !== value.playerProfile.id)
        || Object.keys(match).some(k => !["deckId","outcome","profileId"].includes(k))) throw new Error("Invalid match history.");
    }
  }
  return value;
}
export async function parseProfileFile(file: File): Promise<PhaseBackupV1> {
  if (file.size > MAX_BACKUP) throw new Error("Backup is too large (8 MB maximum).");
  try { return validateBackup(JSON.parse(await file.text())); }
  catch (e) { throw new Error(e instanceof SyntaxError ? "Backup contains invalid JSON." : (e as Error).message); }
}
export function exportProfileBackup(): PhaseBackupV1 {
  ensurePlayerProfile();
  return buildBackup();
}
const metadata = (b: PhaseBackupV1): Record<string, { matchRecordId?: string; addedAt?: number }> => (parse(b.deckMetadata) ?? {}) as Record<string,{matchRecordId?: string; addedAt?: number}>;

/** Merge by stable deck identity first. Existing local edits and conflicting match outcomes win. */
function mergedBackup(local: PhaseBackupV1, incoming: PhaseBackupV1): PhaseBackupV1 {
  const lm = metadata(local), im = metadata(incoming);
  const names = new Set<string>();
  const idRemap = new Map<string, string>();
  for (const [name, raw] of Object.entries(incoming.decks)) {
    const id = im[name]?.matchRecordId;
    const existing = Object.keys(local.decks).find(n => (id && lm[n]?.matchRecordId === id)
      || (local.decks[n] === raw && (n === name || n === name + " (Imported)" || n.startsWith(name + " (Imported "))));
    if (existing !== undefined) {
      let existingId = lm[existing]?.matchRecordId;
      if (id && !existingId && local.decks[existing] === raw) {
        lm[existing] = { addedAt: im[name]?.addedAt ?? Date.now(), ...lm[existing], matchRecordId: id };
        existingId = id;
      }
      if (id && existingId) idRemap.set(id, existingId);
    } else names.add(name);
  }
  const filtered = { ...incoming, decks: Object.fromEntries(Object.entries(incoming.decks).filter(([name]) => names.has(name))) };
  const merged = mergeDeckCollections({ ...local, deckMetadata: JSON.stringify(lm) }, filtered, "Imported");
  const matches = { ...local.matchRecords };
  for (const [id, match] of Object.entries(incoming.matchRecords ?? {})) {
    if (!Object.hasOwn(matches,id)) matches[id] = { ...match, deckId: match.deckId === null ? null : idRemap.get(match.deckId) ?? match.deckId };
  }
  return { ...merged, playerProfile: local.playerProfile, matchRecords: matches };
}
const owned = (k: string) => isUserOwnedStorageKey(k) || k === PLAYER_PROFILE_KEY || k === PROFILE_REPLACEMENT_KEY || k.startsWith(MATCH_KEY_PREFIX);
function snapshot(): Map<string, string> {
  const entries = new Map<string,string>();
  for (let i=0;i<localStorage.length;i++) { const k=localStorage.key(i); if(k && owned(k)) { const value=localStorage.getItem(k); if(value!==null) entries.set(k,value); } }
  return entries;
}
/** Use existing deck transaction and backup application. Preserve pending game bindings,
 * credentials and game checkpoints; roll back local portable writes on failure. */
export async function restoreProfileBackup(incoming: PhaseBackupV1, mode: "merge" | "overwrite"): Promise<void> {
  validateBackup(incoming);
  await withSavedDeckLibrary(txn => {
    const current = exportProfileBackup();
    if (mode === "merge" && incoming.playerProfile && incoming.playerProfile.id !== current.playerProfile?.id) throw new Error("Different profile. Export this profile first and choose Replace.");
    const next = mode === "merge" ? mergedBackup(current, incoming) : incoming;
    const before = snapshot();
    try {
      const result = applyBackup(txn, next, "overwrite");
      if (result.malformedKeys.length) throw new Error("Backup failed validation.");
      if (mode === "overwrite" && incoming.playerProfile) {
        for (const k of before.keys()) if (k.startsWith(MATCH_KEY_PREFIX)) {
          const m = readRecord(k);
          if (m?.outcome && (!m.profileId || m.profileId === current.playerProfile?.id)) localStorage.removeItem(k);
          else if (m && !m.profileId) localStorage.setItem(k, JSON.stringify({...m,profileId:current.playerProfile?.id}));
        }
        writePlayerProfile(incoming.playerProfile);
      }
      const profile = ensurePlayerProfile();
      for (const [id, match] of Object.entries(next.matchRecords ?? {})) {
        const k = MATCH_KEY_PREFIX + id;
        const existing = readRecord(k);
        if (existing && (mode === "merge" || existing.outcome === null)) continue;
        localStorage.setItem(k, JSON.stringify({ ...match, profileId: profile.id }));
      }
    } catch (e) {
      for (const k of snapshot().keys()) if (!before.has(k)) localStorage.removeItem(k);
      for (const [k,v] of before) localStorage.setItem(k,v);
      throw e;
    }
  });
}
