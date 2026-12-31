/** Isolated actual four-seat Shield Broker game against exact deployed engine. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasm,db]=process.argv.slice(2);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(commander,land,cards=[])=>({commander:[commander],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const burn=['Shock','Lightning Bolt','Incinerate','Lightning Strike','Play with Fire','Burst Lightning','Flame Slash','Searing Spear','Volcanic Hammer' ];
const reds=['Memnite','Ornithopter','Goblin Guide','Goblin Piker','Raging Goblin','Iron Myr','Bronze Sable','Crimson Kobolds','Kobolds of Kher Keep','Goblin Raider','Goblin Roughrider','Goblin Assailant'];
const blues=['Memnite','Ornithopter','Coral Merfolk','Merfolk of the Pearl Trident','Maritime Guard','Triton Shorestalker','Mist-Cloaked Herald','Bronze Sable','Silver Myr'];
const whites=['Savannah Lions','Elite Vanguard','Glory Seeker','Silvercoat Lion','Loyal Pegasus','Ajani’s Sunstriker'.replace('’',"'"),'Memnite','Ornithopter','Bronze Sable','Gold Myr'];
const bounce=['Unsummon','Disperse','Boomerang','Vapor Snag','Fading Hope','Echoing Truth'];
const flickers=['Cloudshift','Ephemerate','Momentary Blink','Flicker of Fate','Justiciar\'s Portal','Acrobatic Maneuver','Scrollshift','Essence Flux'];
const p3={commander:['Perrie, the Pulverizer'],main_deck:[...flickers,'Gladecover Scout',...Array(30).fill('Plains'),...Array(30).fill('Island'),...Array(30).fill('Forest')],sideboard:[]};
const d=[deck('Baral, Chief of Compliance','Island',['Shield Broker',...blues,...bounce]),deck('Zurgo Bellstriker','Mountain',[...burn,...reds]),deck('Isamaru, Hound of Konda','Plains',whites),p3];
for(const x of d){const r=e.evaluate_deck_compatibility_js({...x,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert.equal(r.selected_format_compatible,true,JSON.stringify(r));}
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const s=()=>e.get_game_state().state;
const seed=14;
e.clear_game_state();e.initialize_game({player:d[0],opponent:d[1],ai_decks:d.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,cfg,{match_type:'Bo1'},4,0);
const initial=exact();
const id=(name,owner)=>Object.values(initial.objects).find(o=>o.name===name&&o.owner===owner)?.id;
const cmd=d.map((x,p)=>id(x.commander[0],p));
const broker=id('Shield Broker',0), scout=id('Gladecover Scout',3);
const own=blues.map(n=>id(n,0)), red=reds.map(n=>id(n,1)), white=whites.map(n=>id(n,2)), burns=burn.map(n=>id(n,1)), bounces=bounce.map(n=>id(n,0)), flicker=flickers.map(n=>id(n,3));
assert([broker,scout,...cmd,...own,...red,...white,...burns,...bounces,...flicker].every(Number.isInteger),'all test objects identified');
console.log('OPENING',initial.players.map(p=>p.hand.map(id=>initial.objects[id].name)));
const submit=(actor,a)=>{const r=e.submit_action(actor,a);assert.equal(r.status,'applied',JSON.stringify({actor,a,status:r.status}));};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let brokerCast=false, targetSelected=false, stolen=false, perrieCast=false, shield2Selected=false, twoShields=false, bounceCast=false, bounced=false, burnCount=0, burnObject=null, burnTargeted=false, checkedBurn=0, returned=false, flickerCast=false, flickerTargetSelected=false, readdSelected=false, final=false, victim=null, steps=0;
const shield=o=>o?.counters?.shield??o?.counters?.Shield??0;
const damage=o=>o?.damage_marked??o?.marked_damage??o?.damage??0;
const choose=(legal,id)=>legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===id);
const spell=(legal,ids)=>legal.find(a=>a.type==='CastSpell'&&ids.includes(a.data.object_id));
for(;steps<4000;steps++){
 const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
 assert(actor!=null,JSON.stringify(q));
 const board=id=>g.objects[id]?.zone==='Battlefield';
 const legal=e.get_legal_actions_for_viewer_js(actor).actions;
 if(steps%200===0)console.log('PROGRESS',steps,g.turn_number,q.type,actor,{brokerCast,targetSelected,stolen,twoShields,bounced,burnCount,checkedBurn,returned,flickerCast,final},[broker,...cmd].map(id=>g.objects[id]?.zone));
 if(q.type==='Priority'&&g.stack.length===0){
  if(targetSelected&&!stolen){const x=exact(),v=x.objects[victim];assert.equal(v.controller,0);assert.equal(shield(v),1);assert.equal(v.zone,'Battlefield');assert([...cmd,broker,...own,...red.filter(i=>i!==victim),...white].filter(board).every(i=>shield(x.objects[i])===0),'no other card receives a shield');stolen=true;console.log('STOLEN',victim,v.controller,shield(v));}
  if(shield2Selected&&!twoShields){const v=exact().objects[victim];assert.equal(v.controller,0);assert.equal(shield(v),2);twoShields=true;console.log('TWO_SHIELDS',victim);}
  if(bounceCast&&!bounced&&g.objects[broker]?.zone==='Hand'){const v=exact().objects[victim];assert.equal(v.controller,0);assert.equal(shield(v),2);bounced=true;console.log('BROKER_LEFT',victim);}
  if(burnCount>checkedBurn&&g.objects[burnObject]?.zone==='Graveyard'){const v=exact().objects[victim];console.log('BURN_SETTLED',burnCount,g.objects[burnObject]?.name,burnTargeted,JSON.stringify(v.counters),v.controller,damage(v));assert(burnTargeted,'victim explicitly targeted by the burn');assert.equal(v.zone,'Battlefield');assert.equal(shield(v),2-burnCount);assert.equal(v.controller,burnCount===2?1:0);assert.equal(damage(v),0);checkedBurn=burnCount;console.log('BURN',burnCount,v.controller,shield(v),damage(v));if(burnCount===2)returned=true;}
  if(readdSelected&&!final){const v=exact().objects[victim];assert.equal(v.zone,'Battlefield');assert.equal(v.controller,1,'expired control cannot revive when a new shield is received');assert.equal(shield(v),1);final=true;console.log('READD_NO_REVIVAL',victim);break;}
 }
 let a;
 if(q.type==='Priority'){
  a=legal.find(a=>a.type==='PlayLand');
  if(!a&&actor===0){
   if(!board(cmd[0]))a=spell(legal,[cmd[0]]);
   if(!a&&!own.some(board))a=spell(legal,own);
   if(!a&&!brokerCast&&board(cmd[0])&&board(cmd[1])&&board(cmd[2])&&own.some(board)&&red.some(board)&&white.some(board)){
    a=spell(legal,[broker]);if(a)brokerCast=true;
   }
   if(!a&&twoShields&&!bounceCast){a=spell(legal,bounces);if(a){bounceCast=true;console.log('BOUNCE_CAST',g.turn_number);}}
  }else if(!a&&actor===1){
   if(!board(cmd[1]))a=spell(legal,[cmd[1]]);
   if(!a&&!red.some(board))a=spell(legal,red);
   if(!a&&bounced&&burnCount<2&&checkedBurn===burnCount&&g.stack.length===0){
    a=spell(legal,burns.filter(i=>i!==id('Burst Lightning',1)));if(a){burnCount++;burnObject=a.data.object_id;burnTargeted=false;console.log('BURN_CAST',g.objects[burnObject]?.name,burnObject,JSON.stringify(a));}
   }
  }else if(!a&&actor===2){
   if(!board(cmd[2]))a=spell(legal,[cmd[2]]);
   if(!a&&!white.some(board))a=spell(legal,white);
  }else if(!a&&actor===3){
   if(!board(scout)&&!brokerCast)a=spell(legal,[scout]);
   if(!a&&stolen&&!perrieCast){a=spell(legal,[cmd[3]]);if(a)perrieCast=true;}
   if(!a&&returned&&!flickerCast&&g.stack.length===0){a=spell(legal,flicker);if(a){flickerCast=true;console.log('FLICKER_CAST',g.turn_number);}}
  }
  a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='TriggerTargetSelection'||q.type==='TargetSelection'){
  const targets=legal.filter(a=>a.type==='ChooseTarget').map(a=>a.data.target?.Object);
  if(actor===0&&brokerCast&&!targetSelected){
   assert(own.some(board)&&red.some(board)&&white.some(board));assert(![...cmd,broker,...own].some(i=>targets.includes(i)),'commanders and own creatures excluded');
   assert(red.filter(board).every(i=>targets.includes(i))&&white.filter(board).every(i=>targets.includes(i)),'all eligible opponents included');
   if(board(scout))assert(!targets.includes(scout),'hexproof excluded');
   victim=red.find(i=>board(i)&&targets.includes(i));assert(victim);a=choose(legal,victim);targetSelected=true;console.log('TARGET_SET',targets,'selected',victim,'own',own.filter(board),'commanders',cmd.filter(board),'hexproofOnBoard',board(scout));
  }else if(actor===3&&perrieCast&&!shield2Selected){a=choose(legal,victim);shield2Selected=true;}
  else if(actor===0&&bounceCast&&!bounced){a=choose(legal,broker);}
  else if(actor===1&&burnCount>checkedBurn){a=choose(legal,victim);burnTargeted=true;console.log('BURN_TARGET',JSON.stringify(q),JSON.stringify(a));}
  else if(actor===3&&flickerCast&&!readdSelected){
   // A cast blink targets Perrie; its subsequent ETB targets the former victim.
   if(q.type==='TriggerTargetSelection'||flickerTargetSelected){a=choose(legal,victim);readdSelected=true;}
   else{a=choose(legal,cmd[3]);flickerTargetSelected=true;}
  }
  assert(a,JSON.stringify({q,legal,actor,burnCount,checkedBurn,stolen,bounceCast,perrieCast,flickerCast}));
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardToHandSize'){const x=exact();const land=q.data.cards.filter(id=>['Plains','Mountain','Island','Forest'].includes(x.objects[id].name));const count=q.data.count??(x.players[actor].hand.length-7);a={type:'SelectCards',data:{cards:[...land,...q.data.cards.filter(id=>!land.includes(id))].slice(0,count)}};}
 else if(q.type==='CommanderZoneChoice'){a=legal.find(a=>a.type==='DecideOptionalEffect'&&a.data.accept===false);}
 else if(q.type==='SelectCards'&&actor===1){a=legal.find(a=>a.type==='SelectCards'&&a.data.cards?.length===0)??legal[0];}
 else a=legal[0];
 assert(a&&a.type!=='CancelCast',JSON.stringify({q,legal,steps}));if(burnCount>checkedBurn)console.log('BURN_ACTION',actor,q.type,JSON.stringify(a),g.objects[burnObject]?.zone,g.stack.length);submit(actor,a);
}
assert(final&&targetSelected&&stolen&&twoShields&&bounced&&returned&&readdSelected,JSON.stringify({steps,brokerCast,targetSelected,stolen,twoShields,bounced,burnCount,checkedBurn,returned,flickerCast,readdSelected,final}));
console.log('SHIELD_BROKER_MULTIPLE_TARGETS_DURATIONS_PASS',steps);
