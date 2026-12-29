import { useEffect, useRef, useState } from "react";
import { ModalPanelShell } from "../../ui/ModalPanelShell";
import { DECK_RECORD_CHANGED, getCareerMatchRecord, MATCH_KEY_PREFIX } from "../../../services/deckMatchRecords";
import { downloadBackup, type PhaseBackupV1 } from "../../../services/backup";
import { ensurePlayerProfile, PLAYER_PROFILE_CHANGED, PLAYER_PROFILE_KEY, PROFILE_AVATARS, readPlayerProfile, writePlayerProfile, type PlayerProfile } from "../../../services/playerProfile";
import { parseProfileFile, restoreProfileBackup } from "../../../services/profileTransfer";

const GLYPHS = { shield:"🛡", swords:"⚔", spark:"✦", crown:"♛", leaf:"❧", wave:"≋" };
const button = "min-h-11 rounded-lg border border-slate-500/50 bg-slate-800 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50";

export function PlayerProfileCard() {
  const [profile, setProfile] = useState<PlayerProfile | null>(() => readPlayerProfile());
  const [career, setCareer] = useState(() => getCareerMatchRecord());
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<PlayerProfile | null>(null);
  const [incoming, setIncoming] = useState<PhaseBackupV1 | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [status, setStatus] = useState("");
  const [busy,setBusy] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const refresh = (event?: Event) => {
      if (event instanceof StorageEvent && event.key !== null && event.key !== PLAYER_PROFILE_KEY && !event.key.startsWith(MATCH_KEY_PREFIX)) return;
      setProfile(readPlayerProfile()); setCareer(getCareerMatchRecord());
    };
    try { ensurePlayerProfile(); refresh(); } catch { /* local storage unavailable */ }
    for (const event of [PLAYER_PROFILE_CHANGED, DECK_RECORD_CHANGED, "storage"]) window.addEventListener(event, refresh);
    return () => { for (const event of [PLAYER_PROFILE_CHANGED, DECK_RECORD_CHANGED, "storage"]) window.removeEventListener(event, refresh); };
  }, []);

  function edit() {
    try {
      setDraft(ensurePlayerProfile());
      setStatus(""); setIncoming(null); setConfirmReplace(false); setOpen(true);
    } catch { setStatus("Local profile storage is unavailable."); }
  }
  function save() {
    if (!draft) return;
    try { writePlayerProfile({ ...draft, name: draft.name.trim() }); setStatus("Profile saved."); }
    catch (e) { setStatus((e as Error).message); }
  }
  async function chooseFile(file?: File) {
    if (!file) return;
    setIncoming(null); setConfirmReplace(false); setStatus(""); setBusy(true);
    try { setIncoming(await parseProfileFile(file)); }
    catch (e) { setStatus((e as Error).message); }
    finally { setBusy(false); }
  }
  async function restore(mode: "merge" | "overwrite") {
    if (!incoming || busy) return;
    setBusy(true); setStatus("");
    try {
      if (mode === "overwrite") downloadBackup();
      await restoreProfileBackup(incoming, mode);
      setStatus("Backup restored. Reloading…");
      window.location.reload();
    } catch (e) { setStatus((e as Error).message); setBusy(false); }
  }
  const differentProfile = !!incoming?.playerProfile && incoming.playerProfile.id !== profile?.id;
  return <>
    <button ref={trigger} onClick={edit} type="button" aria-label="Open player profile" className="flex w-full items-center gap-3 rounded-card border border-sky-300/20 p-3 text-left surface-card sm:p-4">
      <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-xl border border-amber-300/30 bg-amber-950/40 text-2xl text-amber-100">{GLYPHS[profile?.avatar ?? "shield"]}</span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-lg font-semibold text-white">{profile?.name ?? "Player"}</span>
        <span className="block text-xs text-fg-muted">Level {career.level} · {career.completed} matches · {career.wins}W / {career.losses}L / {career.draws}D</span>
        <span className="mt-1 block h-1.5 max-w-52 overflow-hidden rounded-full bg-slate-700" aria-label={String(career.xp % 500) + " of 500 XP to next level"}><span className="block h-full rounded-full bg-amber-400" style={{width:(career.xp % 500 / 5) + "%"}} /></span>
      </span>
      <span className="shrink-0 text-xs font-semibold text-sky-200">Profile ›</span>
    </button>
    {status && !open && <p role="status" className="text-sm text-amber-200">{status}</p>}
    {open && draft && <ModalPanelShell title="Player profile" subtitle="Private to this browser. Transfer it with a backup file." onClose={() => { if (!busy) setOpen(false); }} returnFocusRef={trigger} maxWidthClassName="max-w-xl" bodyClassName="space-y-5">
      <div className="space-y-3">
        <label className="block text-sm font-semibold text-white" htmlFor="profile-name">Display name</label>
        <input id="profile-name" maxLength={32} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} className="w-full rounded-lg border border-slate-500 bg-slate-900 p-3 text-white" />
        <div className="text-sm font-semibold">Choose an avatar</div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {PROFILE_AVATARS.map(a=><button key={a} type="button" aria-label={a} aria-pressed={draft.avatar===a} onClick={()=>setDraft({...draft,avatar:a})} className={button+" text-2xl "+(draft.avatar===a?"border-amber-300 bg-amber-950":"")}>{GLYPHS[a]}</button>)}
        </div>
        <button className={button} type="button" onClick={save}>Save profile</button>
      </div>
      <section className="rounded-xl border border-white/10 p-3">
        <h3 className="font-semibold text-white">Career · Level {career.level}</h3>
        <div className="mt-2 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
          {[[career.completed,"Matches"],[career.wins,"Wins"],[career.losses,"Losses"],[career.draws,"Draws"]].map(([n,l])=><div key={l} className="rounded-lg bg-slate-800 p-2"><div className="text-xl font-bold text-white">{n}</div>{l}</div>)}
        </div>
        <p className="mt-2 text-sm">{career.xp} XP · {500-career.xp%500} XP to next level · {career.winRate === null ? "No completed matches" : career.winRate+"% win rate"}</p>
        <p className="mt-1 text-xs text-fg-muted">100 XP per completed tracked Commander match, including losses and draws. Undo reverses provisional results. Deck records are available in My Decks.</p>
      </section>
      <section className="space-y-2 rounded-xl border border-white/10 p-3">
        <h3 className="font-semibold text-white">Transfer to another device</h3>
        <p className="text-xs text-fg-muted">One file with profile, decks, completed records and settings. Current games, custom images and credentials stay on this device.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={busy} onClick={()=>{try{downloadBackup();setStatus("Backup downloaded.");}catch(e){setStatus((e as Error).message);}}}>Export profile backup</button>
          <button type="button" className={button} disabled={busy} onClick={()=>input.current?.click()}>Import profile backup</button>
          <input ref={input} type="file" accept=".json,application/json" aria-label="Select profile backup file" className="sr-only" onChange={e=>{void chooseFile(e.target.files?.[0]);e.target.value="";}} />
        </div>
        {incoming && <div className="space-y-2 rounded-lg border border-sky-300/30 p-3">
          <p className="font-semibold">Backup preview · Version {incoming.version}</p>
          <p>{incoming.playerProfile?.name ?? "Older deck/settings backup"} · {Object.keys(incoming.decks).length} decks · {Object.keys(incoming.matchRecords??{}).length} completed matches</p>
          <p className="text-xs text-fg-muted">{incoming.preferences ? "Includes settings." : "No settings included."} {differentProfile ? "Different profile; replacement only." : "Merge keeps your local profile and settings, preserving existing decks and match results."}</p>
          {!differentProfile && <button type="button" disabled={busy} className={button} onClick={()=>void restore("merge")}>Merge into this profile</button>}
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={confirmReplace} onChange={e=>setConfirmReplace(e.target.checked)} disabled={busy} className="mt-1" />Replace my current deck library, settings and imported profile records. Save a backup of my current data first.</label>
          <button type="button" className={button} disabled={busy||!confirmReplace} onClick={()=>void restore("overwrite")}>Back up and replace</button>
          <button type="button" className={button} disabled={busy} onClick={()=>{setIncoming(null);setConfirmReplace(false);}}>Cancel import</button>
        </div>}
      </section>
      {status && <p role="status" className="text-sm text-amber-200">{status}</p>}
    </ModalPanelShell>}
  </>;
}
