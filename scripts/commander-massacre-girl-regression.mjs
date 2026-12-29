/** Exact four-seat Massacre Girl duration and death-cascade behavioral probe.
 * WotC War of the Spark release notes (2019-04-19): each death triggers;
 * late entrants only receive later effects; delayed ability survives repeated
 * same-turn deaths and ceases after cleanup.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,w,d,mode]=process.argv.slice(2);
assert(js&&w&&d);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(w))});
assert(e.load_card_database(await readFile(d))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(commander,main_deck)=>({commander:[commander],main_deck,sideboard:[]});
const main=["Shield Sphere", "Pulse Tracker", "Abhorrent Overlord", "Abolisher of Bloodlines", "Polluted Mire", "Abundant Maw", "Abyssal Gatekeeper", "Abyssal Gorestalker", "Abyssal Harvester", "Abyssal Horror", "Abyssal Hunter", "Abyssal Nightstalker", "Abyssal Nocturnus", "Abyssal Persecutor", "Abyssal Specter", "Accursed Centaur", "Accursed Horde", "Accursed Marauder", "Bojuka Bog", "Accursed Witch", "Acererak the Archlich", "Leechridden Swamp", "Aclazotz, Deepest Betrayal", "Acolyte of Aclazotz", "Acolyte of Xathrid", "Swamp", "Activated Sleeper", "Witch's Cottage", "Adventurous Eater", "Aether Poisoner", "Cabal Pit", "Agadeem Occultist", "Agate-Blade Assassin", "Agency Coroner", "Agent of Erebos", "Murder", "Agent of the Fates", "Agent Venom", "Agents of HYDRA", "Ahriman", "Aku Djinn", "Akuta, Born of Ash", "Al Bhed Salvagers", "Alchemist's Assistant", "Alesha's Vanguard", "Alley Assailant", "Alley Grifters", "Alley Strangler", "Alpharael, Stonechosen", "Ambitious Aetherborn", "Ambulatory Edifice", "Ambuscade Shaman", "Memnite", "Ammit Eternal", "Ancient Brass Dragon", "Ancient Cellarspawn", "Andradite Leech", "Angel of Suffering", "Angrath's Ambusher", "Animus of Night's Reach", "Takenuma, Abandoned Mire", "Mortuary Mire", "Anrakyr the Traveller", "Anurid Murkdiver", "Apex Witchstalker", "Village Rites", "Aphetto Exterminator", "Aphetto Vulture", "Apocalypse Demon", "Vault of Whispers", "Apprentice Necromancer", "Barren Moor", "Arcbound Condor", "Archdemon of Greed", "Archdemon of Paliano", "Snow-Covered Swamp", "Archetype of Finality", "Archfiend of Depravity", "Archfiend of Despair", "Archfiend of Ifnir", "Archfiend of Sorrows", "Archfiend of Spite", "Archfiend of the Dross", "Archfiend's Vessel", "Archghoul of Thraben", "Archon of Cruelty", "Archpriest of Shadows", "Arco-Flagellant", "Ardyn, the Usurper", "Arisen Gorgon", "Armaggon, Future Shark", "Armed Assailant", "Armix, Filigree Thrasher", "Armor Thrull", "Ornithopter", "Arnim Zola, Bio-Fanatic", "Arnyn, Deathbloom Botanist", "Arrogant Bloodlord", "Arrogant Outlaw"];
const decks=[deck('Massacre Girl',main),deck('Fynn, the Fangbearer',Array(99).fill('Forest')),deck('Isamaru, Hound of Konda',Array(99).fill('Plains')),deck('Rograkh, Son of Rohgahh',Array(99).fill('Mountain'))];
for(const [i,x] of decks.entries()){
 const v=e.evaluate_deck_compatibility_js({...x,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
 assert(v.selected_format_compatible,JSON.stringify(v));
 if(i===0)assert.equal(v.coverage.unsupported_cards.some(c=>c.name==='Massacre Girl'),mode==='--baseline');
}
const seed=199;
e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,cfg,{match_type:'Bo1'},4,0);
const s=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;
const initial=exact();
const id=(name,owner)=>Object.values(initial.objects).find(o=>o.name===name&&o.owner===owner)?.id;
const girl=id('Massacre Girl',0),sphere=id('Shield Sphere',0),pulse=id('Pulse Tracker',0),mem=id('Memnite',0),orni=id('Ornithopter',0),rites=id('Village Rites',0),murder=id('Murder',0),fynn=id('Fynn, the Fangbearer',1),dog=id('Isamaru, Hound of Konda',2),rog=id('Rograkh, Son of Rohgahh',3);
assert([girl,sphere,pulse,mem,orni,rites,murder,fynn,dog,rog].every(Boolean));
assert(initial.players[0].hand.includes(sphere)&&initial.players[0].hand.includes(pulse));
console.log('initial draw prefix',initial.players[0].library.slice(0,6).map(i=>initial.objects[i].name));
const submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status,r}));};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let wipeTurn=null,chain=false,late=false,ritesCast=false,ritesResolved=false,cleanup=false,murderCast=false,done=false;
for(let actions=0;actions<2000;actions++){
 const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,on=i=>g.objects[i]?.zone==='Battlefield';
 const legal=e.get_legal_actions_for_viewer_js(p).actions;
 if(process.env.MASSACRE_DEBUG&&actions%100===0)console.log('progress',actions,g.turn_number,q.type,JSON.stringify({wipeTurn,chain,late,ritesCast,ritesResolved,cleanup,murderCast,zones:[girl,sphere,pulse,mem,orni,rites,murder,fynn,dog,rog].map(i=>g.objects[i]?.zone),swamps:Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===0&&o.card_types?.core_types?.includes('Land')).length}));
 if(wipeTurn!==null&&on(girl)&&!chain&&q.type==='Priority'&&g.stack.length===0){
   assert.equal(g.turn_number,wipeTurn);
   assert(![pulse,fynn,dog,rog].some(on),'initial -1 kills two and independent death triggers cascade across all four creatures');
   assert.equal(g.objects[sphere].toughness,1,'exactly five -1/-1 effects applied to initial surviving Sphere');
   assert.equal(g.objects[girl].power,4);
   assert.equal(g.objects[girl].toughness,4);
   chain=true;
 }
 if(chain&&!late&&on(mem)&&on(orni)&&q.type==='Priority'&&g.stack.length===0){
   assert.equal(g.turn_number,wipeTurn);
   assert.equal(g.objects[mem].toughness,1,'late entrant unaffected by past pump applications');
   assert.equal(g.objects[orni].toughness,2,'late entrant unaffected by past pump applications');late=true;
 }
 if(ritesCast&&!ritesResolved&&q.type==='Priority'&&g.stack.length===0&&g.objects[rites].zone==='Graveyard'){
   assert.equal(g.turn_number,wipeTurn);
   assert(!on(mem),'actual legal sacrifice paid the additional cost');
   assert(!on(sphere),'same-turn death produces another delayed -1/-1, kills survivor');
   assert(!on(orni),'new delayed triggers chain onto former late entrant');
   assert(on(girl)&&g.objects[girl].toughness===4);
   ritesResolved=true;
 }
 if(ritesResolved&&!cleanup&&g.turn_number!==wipeTurn&&q.type==='Priority'){cleanup=true;}
 if(murderCast&&q.type==='Priority'&&g.stack.length===0&&g.objects[murder].zone==='Graveyard'){
   assert(g.turn_number!==wipeTurn&&cleanup);
   assert(!on(fynn),'next-turn Murder actually destroys recast creature');
   assert(on(dog)&&g.objects[dog].toughness===2&&g.objects[dog].power===2,'a death next turn must not produce an expired Massacre Girl delayed trigger');
   assert(on(girl)&&g.objects[girl].toughness===4);done=true;
   console.log(JSON.stringify({seed,actions,wipeTurn,initialSimultaneousDeaths:2,totalInitialDeaths:4,initialSurvivorToughness:1,lateEntrantsUnaffected:true,sameTurnLaterDeathCascade:true,nextTurnDeathNoTrigger:true}));
   break;
 }
 let a;
 if(q.type==='Priority'){
   if(g.active_player===p){
     if(wipeTurn===null){
       a=legal.find(a=>a.type==='PlayLand');
       if(!a&&p===0){
         a=legal.find(a=>a.type==='CastSpell'&&[sphere,pulse].includes(a.data.object_id));
         const swampCount=Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===0&&o.card_types?.core_types?.includes('Land')&&!o.tapped).length;
         if(!a&&swampCount>=6&&[sphere,pulse,fynn,dog,rog].every(on)&&[mem,orni,rites,murder].every(i=>g.objects[i]?.zone==='Hand')){
           a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===girl);
           if(a)wipeTurn=g.turn_number;
         }
       }else if(!a&&p!==0){
         a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===[girl,fynn,dog,rog][p]);
       }
     }else if(g.turn_number===wipeTurn&&p===0&&chain){
       if(!late)a=legal.find(a=>a.type==='CastSpell'&&[mem,orni].includes(a.data.object_id));
       if(!a&&late&&!ritesCast){a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===rites);if(a)ritesCast=true;}
     }else if(cleanup){
       a=legal.find(a=>a.type==='PlayLand');
       if(!a&&p===1&&!on(fynn))a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===fynn);
       if(!a&&p===2&&!on(dog))a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===dog);
       if(!a&&p===0&&!murderCast&&on(fynn)&&on(dog)){
         a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===murder);if(a)murderCast=true;
       }
     }
   }
   a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='CommanderZoneChoice')a=legal.find(a=>a.type==='DecideOptionalEffect'&&a.data.accept===true);
 else if(q.type==='TargetSelection'&&murderCast)a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===fynn);
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice'){
   const state=exact();
   a={type:'SelectCards',data:{cards:q.data.cards.filter(x=>/Swamp|Forest|Mountain|Plains/.test(state.objects[x]?.name)).slice(0,q.data.count??(state.players[p].hand.length-7))}};
 }else if(ritesCast&&!ritesResolved){
   a=legal.find(a=>a.type==='SelectCards'&&a.data.cards?.includes(mem))??legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===mem)??legal[0];
 }else a=legal[0];
 assert(a,JSON.stringify({q,p,legal,actions,wipeTurn,chain,late,ritesCast,ritesResolved,cleanup,murderCast}));submit(p,a);
}
assert(done,JSON.stringify({wipeTurn,chain,late,ritesCast,ritesResolved,cleanup,murderCast}));
e.clear_game_state();
