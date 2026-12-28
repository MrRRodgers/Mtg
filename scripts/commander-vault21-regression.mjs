/** Actual packaged WASM with only the independently verified Vault 21 rules
 * overlaid, preserving all metadata/warnings. Legal Commander deck, real game
 * actions, exact Chapter III selection and Treasury count. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [js, wasm, db] = process.argv.slice(2);
assert(js && wasm && db);
const e = await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db)) > 36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const two=['Arcane Signet','Mind Stone','Thought Vessel','Fellwar Stone','Fire Diamond','Ruby Medallion','Swiftfoot Boots','Lightning Greaves','Iron Myr','Prismatic Lens','Guardian Idol','Coldsteel Heart','Liquimetal Torque','Wayfarer\'s Bauble','Bitter Reunion','Tormenting Voice','Thrill of Possibility','Impact Tremors','Abrade','Pyroclasm','Cathartic Reunion','Shenanigans','Hoarding Dragon'];
const others=['Sol Ring','Ornithopter','Memnite','Command Tower','Blasphemous Act','Chain Reaction',"Commander's Sphere",'Worn Powerstone'];
const cards=['Vault 21: House Gambit',...two,...others];
const deck=(commander,land,cards=[])=>({commander:[commander],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const decks=[deck('Zurgo Bellstriker','Mountain',cards),deck('Isamaru, Hound of Konda','Plains'),deck('Grothama, All-Devouring','Forest'),deck('Skrelv, Defector Mite','Plains')];
for(const d of decks)assert.equal(e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false}).selected_format_compatible,true);
const exact=()=>JSON.parse(e.export_game_state_json()).state,s=()=>e.get_game_state().state;
const init=seed=>{e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0)};
const decline=process.argv.includes('--decline');
let seed;
for(seed=2;seed<3;seed++){
 init(seed);const g=exact();const hand=g.players[0].hand.map(id=>g.objects[id].name), upcoming=g.players[0].library.slice(0,5).map(id=>g.objects[id].name);
 if(hand.includes('Vault 21: House Gambit')&&hand.filter(x=>x==='Mountain').length>=2&&[...hand,...upcoming].filter(x=>two.includes(x)).length>=3){console.log({seed,hand,upcoming});break;}
}
assert(seed<400);
const initial=exact(),id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
const vault=id('Vault 21: House Gambit');
const submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,r:r.status}));};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let activated=false,discarded=0,chosen=null,expected=null,actions=0;
const mv=(o)=> (o.mana_cost?.generic??0)+(o.mana_cost?.shards??[]).length;
for(;actions<1800;actions++){
 const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
 if(chosen&&g.objects[vault]?.zone==='Graveyard'&&q.type==='Priority'&&g.stack.length===0)break;
 const legal=e.get_legal_actions_for_viewer_js(actor).actions;
 let a;
 if(q.type==='Priority'){
   a=legal.find(a=>a.type==='PlayLand');
   if(!a&&actor===0&&!activated){a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===vault);if(a)activated=true;}
   a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardChoice'&&actor===0&&activated){
   const g=exact();discarded++;
   const cards=q.data.cards;
   const pick=cards.find(id=>!two.includes(g.objects[id].name)&&g.objects[id].name==='Mountain')??cards.find(id=>!two.includes(g.objects[id].name))??cards[0];
   a={type:'SelectCards',data:{cards:[pick]}};
 }else if(q.type==='ChooseFromZoneChoice'&&actor===0&&activated){
   const g=exact();const cards=q.data.cards;
   assert(!chosen&&cards.length>0&&cards.every(id=>g.players[0].hand.includes(id)&&!g.objects[id].card_types.core_types.includes('Land')));
   const groups=new Map();
   for(const id of cards){const cost=mv(g.objects[id]);const bucket=groups.get(cost)??[];bucket.push(id);groups.set(cost,bucket);}
   chosen=Array.from(groups.values()).sort((a,b)=>b.length-a.length).flat().slice(0,5);
   expected=chosen.filter(id=>chosen.some(other=>other!==id&&mv(g.objects[id])===mv(g.objects[other]))).length;
   assert(expected>=2,'actual offer must contain duplicate mana values');
   if(decline){chosen=[];expected=0;}
   console.log({chosen:chosen.map(id=>[g.objects[id].name,mv(g.objects[id])]),expected,offered:cards.length,discarded});
   a={type:'SelectCards',data:{cards:chosen}};
 }else a=legal.find(a=>['SelectCards','ChooseTarget','ChooseReplacement','OrderTriggers','ChooseCommanderZone','ChooseManaColor'].includes(a.type))??legal[0];
 assert(a,JSON.stringify({q,legal}));submit(actor,a);
}
const after=exact();
assert(activated&&chosen);
assert.equal(discarded,2,'both real initial chapter abilities resolved');
assert.equal(after.objects[vault].zone,'Graveyard');
assert(chosen.every(id=>after.objects[id].zone==='Hand'));
const tokens=Object.values(after.objects).filter(o=>o.zone==='Battlefield'&&o.name==='Treasure'&&o.controller===0&&o.is_token).length;
assert.equal(tokens,expected,'exact duplicate-mana-value multiplicity');
console.log({actions,seed,decline,discarded,tokens,selected:chosen.map(id=>after.objects[id].name),status:'PASS candidate rules atop current packaged engine'});
