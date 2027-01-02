import { memo, useEffect, useRef, useState } from "react";
import { ModalPanelShell } from "../../ui/ModalPanelShell";
import { DECK_RECORD_CHANGED, getCareerMatchRecord, MATCH_KEY_PREFIX } from "../../../services/deckMatchRecords";
import { downloadBackup, type PhaseBackupV1 } from "../../../services/backup";
import { ensurePlayerProfile, PLAYER_PROFILE_CHANGED, PLAYER_PROFILE_KEY, PROFILE_AVATARS, readPlayerProfile, writePlayerProfile, type PlayerProfile, type ProfileAvatar } from "../../../services/playerProfile";
import { parseProfileFile, restoreProfileBackup } from "../../../services/profileTransfer";

const PORTRAITS: Record<ProfileAvatar, string> = { shield:"The Sentinel", swords:"The Blademaster", spark:"The Arcanist", crown:"The Sovereign", leaf:"The Wildkeeper", wave:"The Tidemage", bello:"Bello, Bard of the Brambles" };
const button = "min-h-10 rounded-md border border-white/15 bg-slate-900/90 px-3 py-2 text-xs font-semibold text-white hover:border-amber-400/60 disabled:opacity-50";
const primary = button + " border-amber-500/60 bg-amber-950/80 text-amber-100";

function Portrait({ avatar, className }: { avatar: ProfileAvatar; className: string }) {
  return <img src={import.meta.env.BASE_URL + "profile-portraits/" + avatar + ".webp"} alt="" aria-hidden="true" width={320} height={320} decoding="async" draggable={false} className={"object-cover object-center " + className} />;
}

function Progress({ xp }: { xp: number }) {
  return <span role="progressbar" aria-label="XP to next level" aria-valuenow={xp % 500} aria-valuemin={0} aria-valuemax={500} className="block h-1.5 overflow-hidden rounded-full bg-black/60 ring-1 ring-inset ring-white/10"><span className="block h-full rounded-full bg-gradient-to-r from-amber-700 to-amber-300" style={{width:(xp % 500 / 5) + "%"}} /></span>;
}

export const PlayerProfileCard = memo(function PlayerProfileCard() {
  const [profile, setProfile] = useState<PlayerProfile | null>(() => readPlayerProfile());
  const [career, setCareer] = useState(() => getCareerMatchRecord());
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<PlayerProfile | null>(null);
  const [incoming, setIncoming] = useState<PhaseBackupV1 | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [status, setStatus] = useState("");
  const [busy,setBusy] = useState(false);
  const currentProfileId = useRef(profile?.id);
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const hero = useRef<HTMLElement>(null);
  const editor = useRef<HTMLElement>(null);

  useEffect(() => {
    let frame = 0;
    const refreshCareer = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        setCareer(getCareerMatchRecord());
      });
    };
    const refreshProfile = () => {
      const next = readPlayerProfile();
      if (next?.id !== currentProfileId.current) {
        currentProfileId.current = next?.id;
        refreshCareer();
      }
      setProfile(previous => previous?.id === next?.id && previous?.name === next?.name && previous?.avatar === next?.avatar ? previous : next);
    };
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === PLAYER_PROFILE_KEY) refreshProfile();
      if (!event.key || event.key.startsWith(MATCH_KEY_PREFIX)) refreshCareer();
    };
    window.addEventListener(PLAYER_PROFILE_CHANGED, refreshProfile);
    window.addEventListener(DECK_RECORD_CHANGED, refreshCareer);
    window.addEventListener("storage", onStorage);
    try { ensurePlayerProfile(); refreshProfile(); } catch { /* local storage unavailable */ }
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener(PLAYER_PROFILE_CHANGED, refreshProfile);
      window.removeEventListener(DECK_RECORD_CHANGED, refreshCareer);
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  function showProfile() {
    try {
      setDraft(ensurePlayerProfile());
      setEditing(false); setStatus(""); setIncoming(null); setConfirmReplace(false); setOpen(true);
    } catch { setStatus("Local profile storage is unavailable."); }
  }
  function edit() {
    setDraft(profile); setStatus(""); setEditing(true);
    requestAnimationFrame(() => editor.current?.scrollIntoView({block:"start",behavior:"instant"}));
  }
  function save() {
    if (!draft) return;
    try { writePlayerProfile({ ...draft, name: draft.name.trim() }); setEditing(false); setStatus("Profile saved."); requestAnimationFrame(() => { if (hero.current?.parentElement) hero.current.parentElement.scrollTop = 0; }); }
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
    <button ref={trigger} onClick={showProfile} type="button" aria-label="Open player profile" className="flex w-full items-center gap-3 overflow-hidden rounded-card border border-amber-600/30 bg-gradient-to-r from-[#1e1a20] via-[#10182a] to-[#111d2e] p-2.5 text-left">
      <Portrait avatar={profile?.avatar ?? "shield"} className="h-14 w-12 shrink-0 rounded-md ring-1 ring-amber-400/50" />
      <span className="min-w-0 flex-1 space-y-1">
        <span className="block truncate font-serif text-lg font-bold text-amber-100">{profile?.name ?? "Player"}</span>
        <span className="block text-xs text-slate-300">Level {career.level} · {career.completed} matches · {career.wins}W / {career.losses}L / {career.draws}D</span>
        <span className="block max-w-52"><Progress xp={career.xp}/></span>
      </span>
      <span className="shrink-0 pr-1 text-xs font-semibold uppercase tracking-wider text-amber-200">Profile ›</span>
    </button>
    {status && !open && <p role="status" className="text-sm text-amber-200">{status}</p>}
    {open && draft && <ModalPanelShell title="Player profile" eyebrow="COMMANDER TABLE" onClose={() => { if (!busy) setOpen(false); }} returnFocusRef={trigger} maxWidthClassName="max-w-none lg:max-w-2xl" bodyClassName="overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-3" instant>
      <section ref={hero} className="overflow-hidden rounded-xl border border-amber-500/30 bg-gradient-to-br from-[#282029] via-[#141e30] to-[#0d1624] p-3">
        <div className="flex items-center gap-3">
          <Portrait avatar={profile?.avatar ?? draft.avatar} className="h-24 w-20 shrink-0 rounded-md ring-1 ring-amber-300/70 sm:h-28 sm:w-24" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded border border-amber-500/60 bg-amber-950/60 px-2 py-0.5 text-[10px] font-bold uppercase tracking-widest text-amber-100">Level {career.level}</span>
              <span className="text-xs text-slate-400">{PORTRAITS[profile?.avatar ?? draft.avatar]}</span>
            </div>
            <h3 className="mt-1 truncate font-serif text-2xl font-bold text-amber-100">{profile?.name ?? draft.name}</h3>
            <div className="mt-2"><Progress xp={career.xp}/></div>
            <p className="mt-1 text-xs leading-snug text-slate-200">{career.xp} XP · {500-career.xp%500} XP to next level · {career.winRate === null ? "No completed matches" : career.winRate+"% win rate"}</p>
            {!editing && <button className={button + " mt-2"} type="button" onClick={edit}>Edit profile</button>}
          </div>
        </div>
        <div className="mt-3 grid grid-cols-4 divide-x divide-white/10 rounded-lg border border-white/10 bg-black/20 py-2 text-center">
          {[[career.completed,"Matches","text-slate-100"],[career.wins,"Wins","text-emerald-300"],[career.losses,"Losses","text-rose-300"],[career.draws,"Draws","text-slate-300"]].map(([n,l,c])=><div key={l} className="min-w-0"><div className={"text-xl font-bold tabular-nums " + c}>{n}</div><div className="text-[10px] uppercase tracking-wide text-slate-400">{l}</div></div>)}
        </div>
        <p className="mt-2 text-xs text-slate-400">100 XP per completed tracked Commander match. Undo reverses provisional results. Deck records are in My Decks.</p>
      </section>
      {editing && <section ref={editor} className="space-y-2 rounded-lg border border-amber-400/25 bg-[#101929] p-3">
        <label className="block text-xs font-semibold text-slate-200" htmlFor="profile-name">Display name</label>
        <input id="profile-name" maxLength={32} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} className="w-full rounded-md border border-white/20 bg-black/20 px-3 py-2 text-white" />
        <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-200">Choose a portrait</span><span className="text-xs text-amber-200">{PORTRAITS[draft.avatar]}</span></div>
        <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-7">
          {PROFILE_AVATARS.map(a=><button key={a} type="button" aria-label={a} title={PORTRAITS[a]} aria-pressed={draft.avatar===a} onClick={()=>setDraft({...draft,avatar:a})} className={"relative min-w-0 overflow-hidden rounded-md border-2 focus-visible:outline-amber-200 "+(draft.avatar===a?"border-amber-400":"border-white/10 hover:border-amber-500/60")}><Portrait avatar={a} className="aspect-square w-full" />{draft.avatar===a && <span aria-hidden="true" className="absolute bottom-0 right-0 rounded-tl bg-amber-400 px-1 text-xs font-bold text-black">✓</span>}</button>)}
        </div>
        {draft.avatar==="bello" && <p className="text-xs text-slate-400">Original fan-inspired woodland bard portrait (not official card art).</p>}
        <div className="flex flex-wrap gap-2"><button className={primary} type="button" onClick={save}>Save profile</button><button className={button} type="button" onClick={()=>{setEditing(false);requestAnimationFrame(()=>{ if (hero.current?.parentElement) hero.current.parentElement.scrollTop = 0; });}}>Cancel</button></div>
      </section>}
      <section className="space-y-2 rounded-xl border border-white/10 bg-slate-900/50 p-3">
        <h3 className="font-semibold text-white">Portable backup</h3>
        <p className="text-xs text-fg-muted">Transfer a file with your profile, decks, completed records and settings. Current games, custom images and credentials stay on this device.</p>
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
});
