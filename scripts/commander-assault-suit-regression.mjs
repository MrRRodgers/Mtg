/** CR 508.1c, 701.21: Actual four-player Commander game, no altered state.
 * node scripts/commander-assault-suit-regression.mjs JS WASM DB [--baseline]
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasm,db,baseline]=process.argv.slice(2);assert(js&&wasm&&db);
const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const d=(commander,land)=>({commander:[commander],main_deck:Array(99).fill(land),sideboard:[]});
const decks=[{commander:['Isamaru, Hound of Konda'],main_deck:['Gideon Blackblade',...Array(64).fill('Plains'),'Assault Suit',...Array(33).fill('Snow-Covered Plains')],sideboard:[]},{commander:['Yahenni, Undying Partisan'],main_deck:['Viscera Seer',...Array(14).fill('Swamp'),...Array(84).fill('Snow-Covered Swamp')],sideboard:[]},d('Skrelv, Defector Mite','Plains'),d('Zurgo Bellstriker','Mountain')];
for(const [i,deck] of decks.entries()){const c=e.evaluate_deck_compatibility_js({...deck,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(c.selected_format_compatible,JSON.stringify(c));if(i===0)assert.equal(c.coverage.unsupported_cards.some(c=>c.name==='Assault Suit'),baseline==='--baseline');}
const state=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;
function submit(p,a){const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({actor:p,action:a,status:r.status}));}
e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,cfg,{match_type:'Bo1'},4,0);const initial=exact(),id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
const wearer=id('Isamaru, Hound of Konda'),suit=id('Assault Suit'),walker=id('Gideon Blackblade'),sacOutlet=id('Yahenni, Undying Partisan'),other=id('Viscera Seer');assert(initial.players[0].hand.includes(suit)&&initial.players[0].hand.includes(walker));assert(initial.players[1].hand.includes(other));
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let equipped=false,activatedEquip=false,tappedBefore=false,accepted=false,handed=false,checkedSac=false,sacCast=false,combat=false,declined=false,returned=false,actions=0;
for(;actions<1900;actions++){
 const g=state(),q=g.waiting_for, p=q.data?.player??q.data?.pending?.[0]?.player; assert(p!=null,JSON.stringify(q));const legal=e.get_legal_actions_for_viewer_js(p).actions;const on=id=>g.objects[id]?.zone==='Battlefield';let a;
 if(actions%50===0)console.log("progress",actions,g.turn_number,g.phase,[wearer,suit,walker,sacOutlet,other].map(id=>[g.objects[id]?.name,g.objects[id]?.zone,g.objects[id]?.controller]),activatedEquip);
 if(!equipped&&activatedEquip&&g.objects[wearer]?.power===4&&g.objects[wearer]?.toughness===4){equipped=true;assert(g.objects[wearer].keywords.some(k=>k==='Haste'||k.type==='Haste'));console.log('equipped',g.turn_number);}
 if(accepted&&!handed&&g.objects[wearer].controller===1){handed=true;assert(!g.objects[wearer].tapped,'handoff untaps equipped creature');assert.equal(g.objects[suit].controller,0);console.log('handed',g.turn_number);}
 if(handed&&combat&&g.objects[wearer].controller===0&&g.stack.length===0){returned=true;break;}
 if(q.type==='Priority'){
   a=legal.find(a=>a.type==='PlayLand');
   if(!a&&!equipped){const want=p===0?[wearer,walker,suit]:p===1?[sacOutlet,other]:[];a=legal.find(a=>a.type==='CastSpell'&&want.includes(a.data.object_id));}
   if(!a&&!activatedEquip&&p===0&&[wearer,walker,suit,sacOutlet,other].every(on)){a=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===suit);if(a)activatedEquip=true;}
   if(!a&&handed&&!checkedSac&&p===1){a=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===sacOutlet);if(a){checkedSac=true;sacCast=true;console.log('sac option',JSON.stringify(a));}}
   a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='TargetSelection'&&!equipped&&activatedEquip){a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===wearer);}
 else if(q.type==='OptionalEffectChoice'){
   const yes=equipped&&tappedBefore&&!accepted&&g.active_player===1;
   if(yes){assert.equal(p,0);assert(g.objects[wearer].tapped);accepted=true;}
   else if(handed)declined=true;
   a={type:'DecideOptionalEffect',data:{accept:yes}};
 }else if(q.type==='DeclareAttackers'){
   if(equipped&&!tappedBefore&&p===0&&q.data.valid_attacker_ids.includes(wearer)){tappedBefore=true;a={type:'DeclareAttackers',data:{attacks:[[wearer,{type:'Player',data:2}]]}};}
   else if(handed&&p===1&&q.data.valid_attacker_ids.includes(wearer)){
     const targets=q.data.valid_attack_targets_by_attacker?.[wearer]??q.data.valid_attack_targets;
     assert(Array.isArray(targets));
     const self=targets.some(t=>t.type==='Player'&&t.data===0),pw=targets.some(t=>t.type==='Planeswalker'&&t.data===walker),otherPlayer=targets.some(t=>t.type==='Player'&&t.data===2);
     console.log('targets',JSON.stringify(targets));assert.equal(self,baseline==='--baseline','Suit controller must not be attacked');assert.equal(pw,baseline==='--baseline','Suit controller planeswalker must not be attacked');assert(otherPlayer,'other opponent still legal');assert(checkedSac,'sacrifice tested before combat');combat=true;a={type:'DeclareAttackers',data:{attacks:[[wearer,{type:'Player',data:2}]]}};
   }else a={type:'DeclareAttackers',data:{attacks:[]}};
 }else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>g.objects[id]?.name.includes('Plains')||g.objects[id]?.name.includes('Swamp')||g.objects[id]?.name.includes('Mountain')).slice(0,q.data.count)}};
 else if(sacCast&&q.type==='PayCost'){assert.deepEqual(q.data.choices,[other]);assert.equal(q.data.count,1);a={type:'SelectCards',data:{cards:[other]}};sacCast=false;}
 else a=legal[0];
 assert(a,JSON.stringify({q,p,actions,equipped,handed,accepted,sacCast,tappedBefore}));submit(p,a);
}
assert(equipped&&tappedBefore&&accepted&&handed&&checkedSac&&!sacCast&&combat&&returned&&actions<1900,JSON.stringify({actions,equipped,tappedBefore,accepted,handed,checkedSac,combat,returned}));const result=state();assert.equal(result.objects[wearer].zone,'Battlefield');assert.equal(result.objects[wearer].controller,0);assert.equal(result.objects[other].zone,'Graveyard');console.log(JSON.stringify({actions,baseline:baseline==='--baseline',equipped:true,handoff:true,sacrificeProtected:true,attackRestriction:baseline!=='--baseline',returned:true}));
