import { beforeEach, describe, expect, it, vi } from "vitest";
import { ACTIVE_DECK_KEY, DECK_METADATA_KEY, PREFERENCES_KEY, STORAGE_KEY_PREFIX } from "../../constants/storage";
import { buildBackup, buildCloudBackup, importBackupFromFile } from "../backup";
import { bindSoloDeckMatch, getCareerMatchRecord, getDeckMatchRecord, MATCH_KEY_PREFIX, recordSoloDeckOutcome } from "../deckMatchRecords";
import { ensurePlayerProfile, readPlayerProfile, writePlayerProfile } from "../playerProfile";
import { exportProfileBackup, parseProfileFile, restoreProfileBackup } from "../profileTransfer";
const raw = (name="Island") => JSON.stringify({main:[{name,count:99}],sideboard:[],commander:["Baral, Chief of Compliance"]});
const file = (v:unknown) => new File([JSON.stringify(v)],"profile.json",{type:"application/json"});
function save(name:string, card="Island"){ localStorage.setItem(STORAGE_KEY_PREFIX+name,raw(card)); }
beforeEach(()=>localStorage.clear());
describe("local player profile portable backup",()=>{
 it("deduplicates completed matches, undoes provisional results, counts random and deleted-deck history",async()=>{
   const profile=ensurePlayerProfile();writePlayerProfile({...profile,name:"Ryan",avatar:"wave"});
   save("Jaws");await bindSoloDeckMatch("g1","Jaws");recordSoloDeckOutcome("g1","win");recordSoloDeckOutcome("g1","win");
   expect(getCareerMatchRecord()).toMatchObject({wins:1,xp:100,level:1});
   recordSoloDeckOutcome("g1",null);expect(getCareerMatchRecord().completed).toBe(0);
   recordSoloDeckOutcome("g1","win");await bindSoloDeckMatch("random",null);recordSoloDeckOutcome("random","draw");
   localStorage.removeItem(STORAGE_KEY_PREFIX+"Jaws");
   expect(getCareerMatchRecord()).toMatchObject({completed:2,wins:1,draws:1,xp:200});
 });
 it("exports and restores identity, stable records, decks and preferences on another device, repeatedly",async()=>{
   writePlayerProfile({...ensurePlayerProfile(),name:"Ryan",avatar:"crown"});
   save("Jaws");localStorage.setItem(ACTIVE_DECK_KEY,"Jaws");
   localStorage.setItem(PREFERENCES_KEY,JSON.stringify({state:{language:"en"},version:43}));
   await bindSoloDeckMatch("id1","Jaws");recordSoloDeckOutcome("id1","win");
   await bindSoloDeckMatch("still-playing","Jaws");
   const portable=exportProfileBackup();
   expect(portable.matchRecords).not.toHaveProperty("still-playing");
   const oldMeta=localStorage.getItem(DECK_METADATA_KEY);
   expect(buildCloudBackup()).not.toHaveProperty("playerProfile");
   expect(buildCloudBackup()).not.toHaveProperty("matchRecords");
   localStorage.clear();
   localStorage.setItem("phase-llm-endpoints","private-key-local");localStorage.setItem("unrelated-save","untouched");
   await restoreProfileBackup(await parseProfileFile(file(portable)),"overwrite");
   expect(readPlayerProfile()).toEqual(portable.playerProfile);
   expect(localStorage.getItem(DECK_METADATA_KEY)).toEqual(oldMeta);
   expect(JSON.parse(localStorage.getItem(PREFERENCES_KEY)!).state.language).toBe("en");
   expect(getDeckMatchRecord("Jaws").wins).toBe(1);
   expect(getCareerMatchRecord().completed).toBe(1);
   await restoreProfileBackup(portable,"merge");
   expect(getCareerMatchRecord().completed).toBe(1);
   expect(localStorage.getItem("phase-llm-endpoints")).toBe("private-key-local");
   expect(localStorage.getItem("unrelated-save")).toBe("untouched");
 });
 it("round-trips Bello and accepts all six prior portrait IDs",async()=>{
   const identity=ensurePlayerProfile();
   for(const avatar of ["shield","swords","spark","crown","leaf","wave","bello"] as const){
     writePlayerProfile({...identity,name:"Ryan",avatar});
     const portable=exportProfileBackup();
     expect(portable.version).toBe(1);
     localStorage.clear();
     await restoreProfileBackup(await parseProfileFile(file(portable)),"overwrite");
     expect(readPlayerProfile()).toEqual({...identity,name:"Ryan",avatar});
   }
 });
 it("same-profile merge retains local changed deck and conflicting outcome, copies distinct deck once",async()=>{
   ensurePlayerProfile();save("Jaws");await bindSoloDeckMatch("win","Jaws");recordSoloDeckOutcome("win","win");
   const remote=exportProfileBackup(); const profile=remote.playerProfile!;
   const oldRecord=remote.matchRecords!.win;
   save("Jaws","Mountain");recordSoloDeckOutcome("win","loss");
   const incoming={...remote,decks:{...remote.decks,Other:raw("Forest")},matchRecords:{win:{...oldRecord,outcome:"win" as const},new:{deckId:"other-id",outcome:"draw" as const,profileId:profile.id}},deckMetadata:JSON.stringify({...JSON.parse(remote.deckMetadata!),Other:{addedAt:1,matchRecordId:"other-id"}})};
   await restoreProfileBackup(incoming,"merge");await restoreProfileBackup(incoming,"merge");
   expect(localStorage.getItem(STORAGE_KEY_PREFIX+"Jaws")).toBe(raw("Mountain"));
   expect(localStorage.getItem(STORAGE_KEY_PREFIX+"Other")).toBe(raw("Forest"));
   expect(getCareerMatchRecord()).toMatchObject({wins:0,losses:1,draws:1,completed:2});
   expect(getDeckMatchRecord("Other").draws).toBe(1);
   expect(Object.keys(buildBackup().decks)).toHaveLength(2);
 });
 it("merges identical legacy deck IDs and keeps colliding deck/folder imports idempotent",async()=>{
   const profile=ensurePlayerProfile();save("Same");save("Collision","Mountain");
   localStorage.setItem("phase-deck-folders",JSON.stringify([{id:"folder",name:"Local",order:1}]));
   const local=exportProfileBackup();
   const incoming={...local,decks:{Same:raw(),Collision:raw("Forest")},
     deckMetadata:JSON.stringify({Same:{addedAt:1,matchRecordId:"same-record"},Collision:{addedAt:2,matchRecordId:"other-record",folderId:"folder"}}),
     deckFolders:JSON.stringify([{id:"folder",name:"Remote",order:2}]),
     matchRecords:{legacy:{deckId:"same-record",outcome:"win" as const,profileId:profile.id},collision:{deckId:"other-record",outcome:"draw" as const,profileId:profile.id}}};
   await restoreProfileBackup(incoming,"merge");await restoreProfileBackup(incoming,"merge");
   expect(getDeckMatchRecord("Same").wins).toBe(1);
   expect(getDeckMatchRecord("Collision (Imported)").draws).toBe(1);
   expect(Object.keys(buildBackup().decks)).toHaveLength(3);
   expect(JSON.parse(buildBackup().deckFolders!)).toHaveLength(2);
 });
 it("rejects a different-profile merge, preserves pending records and legacy V1 imports",async()=>{
   const old=ensurePlayerProfile();save("Old");await bindSoloDeckMatch("pending","Old");
   const local=exportProfileBackup();const remote={...local,playerProfile:{id:"other-profile-id",name:"Other",avatar:"leaf" as const},matchRecords:{}};
   await expect(restoreProfileBackup(remote,"merge")).rejects.toThrow("Different profile");
   await restoreProfileBackup(remote,"overwrite");recordSoloDeckOutcome("pending","win");
   expect(getCareerMatchRecord().completed).toBe(0);
   expect(JSON.parse(localStorage.getItem(MATCH_KEY_PREFIX+"pending")!).profileId).toBe(old.id);
   const {playerProfile: _p,matchRecords: _m,...legacy}=remote;
   await restoreProfileBackup(await parseProfileFile(file(legacy)),"overwrite");
   expect(readPlayerProfile()?.id).toBe(remote.playerProfile.id);
 });
 it("old Settings importer refuses profile-bearing files but still imports V1 deck/settings files",async()=>{
   save("Keep"); const profile=ensurePlayerProfile(); const portable=exportProfileBackup();
   await expect(importBackupFromFile(file(portable),"overwrite")).rejects.toThrow("Player profile");
   expect(localStorage.getItem(STORAGE_KEY_PREFIX+"Keep")).toBe(raw());
   const {playerProfile: _p,matchRecords: _m,...legacy}=portable;
   await importBackupFromFile(file({...legacy,decks:{Legacy:raw("Forest")}}),"merge");
   expect(localStorage.getItem(STORAGE_KEY_PREFIX+"Legacy")).toBe(raw("Forest"));
   expect(readPlayerProfile()).toEqual(profile);
 });
 it("rolls back portable data when a local storage write fails, leaving unrelated saves untouched",async()=>{
   save("Keep");const b=exportProfileBackup();
   localStorage.setItem("unrelated-save","keep");
   const original = localStorage.setItem.bind(localStorage);
   let failed=false;
   const spy=vi.spyOn(localStorage,"setItem").mockImplementation(function(k:string,v:string) {
     if(k===STORAGE_KEY_PREFIX+"Incoming"&&!failed){failed=true;throw new Error("simulated quota");}
     return original(k,v);
   });
   try {
     await expect(restoreProfileBackup({...b,decks:{Incoming:raw("Forest")}},"overwrite")).rejects.toThrow("simulated quota");
     expect(failed).toBe(true);
     expect(localStorage.getItem(STORAGE_KEY_PREFIX+"Keep")).toBe(raw());
     expect(localStorage.getItem(STORAGE_KEY_PREFIX+"Incoming")).toBeNull();
     expect(localStorage.getItem("unrelated-save")).toBe("keep");
     expect(readPlayerProfile()).toEqual(b.playerProfile);
   } finally { spy.mockRestore(); }
 });
 it("rejects malformed or malicious backups before mutating local data",async()=>{
   save("Keep");const b=exportProfileBackup();
   await expect(parseProfileFile(file({...b,decks:{bad:"{}"}}))).rejects.toThrow("malformed");
   await expect(parseProfileFile(file({...b,preferences:'{"state":{"apiKey":"secret"}}'}))).rejects.toThrow("unsafe");
   await expect(parseProfileFile(file({...b,matchRecords:{g:{deckId:"x",outcome:"bogus"}}}))).rejects.toThrow("Invalid match history");
   await expect(parseProfileFile(file({...b,playerProfile:{...b.playerProfile,avatar:"https://unknown"}}))).rejects.toThrow("Invalid player profile");
   expect(localStorage.getItem(STORAGE_KEY_PREFIX+"Keep")).toBe(raw());
 });
});
