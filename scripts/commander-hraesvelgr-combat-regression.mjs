import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,db,seed='14',expected='warning']=process.argv.slice(2);const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const names=['Memnite','Gingerbrute','Ornithopter','Shield Sphere','Myr Scrapling','Sol Ring','Opt','Consider','Ponder','Sparring Construct','Universal Automaton','Silver Myr'];const deck={commander:['Hraesvelgr of the First Brood'],main_deck:[...names,...Array(87).fill('Island')],sideboard:[]};
const opp={commander:['Isamaru, Hound of Konda'],main_deck:Array(99).fill('Plains'),sideboard:[]},o2={commander:['Saffi Eriksdotter'],main_deck:[...Array(50).fill('Forest'),...Array(49).fill('Plains')],sideboard:[]},o3={commander:['Hope of Ghirapur'],main_deck:Array(99).fill('Wastes'),sideboard:[]};
const v=e.evaluate_deck_compatibility_js({...deck,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});console.log('compat',v.selected_format_compatible,v.coverage.unsupported_cards);assert(v.selected_format_compatible);assert.equal(v.coverage.unsupported_cards.some(x=>x.name==='Hraesvelgr of the First Brood'&&x.gaps.includes('Misparse:wrong_object')),expected==='warning');
const exact=()=>JSON.parse(e.export_game_state_json()).state;const state=()=>e.get_game_state().state;const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));return r;};
e.initialize_game({player:deck,opponent:opp,ai_decks:[o2,o3],ai_difficulties:['Medium','Medium','Medium']},Number(seed),cfg,{match_type:'Bo1'},4,0);
console.log('OPEN',exact().players[0].hand.map(id=>[id,exact().objects[id].name]));
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let dragon,creature,triggered=false,target,oldPower,verified=false,attacked=false,other,blockChecked=false;
for(let n=0;n<700;n++){
 let g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions,a;
 if(q.type==='Priority'&&triggered&&g.stack.length===0&&!verified){assert.equal(g.objects[target].power,oldPower+1);assert(g.objects[target].static_definitions.some(s=>s.mode==='CantBeBlocked'));other=g.battlefield.find(i=>g.objects[i].name==='Memnite');assert(!g.objects[other].static_definitions.some(s=>s.mode==='CantBeBlocked'));verified=true;console.log('PUMP_PASS',target,other);}
 if(blockChecked&&q.type==='Priority'&&g.turn_number>17){assert.equal(g.objects[target].power,oldPower);assert(!g.objects[target].static_definitions.some(s=>s.mode==='CantBeBlocked'));assert.equal(g.players[1].life,38);assert.equal(g.objects[other].zone,'Graveyard');console.log('EXPIRY_PASS');break;}
 if(q.type==='Priority'){
  a=legal.find(x=>x.type==='PlayLand');
  if(!a&&!triggered){
   if(p===0)a=legal.find(x=>x.type==='CastSpell'&&g.objects[x.data.object_id]?.name==='Hraesvelgr of the First Brood');
   if(p===0&&!a)a=legal.find(x=>x.type==='CastSpell'&&['Memnite','Gingerbrute','Ornithopter','Shield Sphere','Myr Scrapling','Sparring Construct','Universal Automaton','Silver Myr','Sol Ring'].includes(g.objects[x.data.object_id]?.name));
   if(p!==0&&!a)a=legal.find(x=>x.type==='CastSpell'&&['Isamaru, Hound of Konda','Saffi Eriksdotter','Hope of Ghirapur'].includes(g.objects[x.data.object_id]?.name));
  }
  a??=legal.find(x=>x.type==='PassPriority');
 }else if(q.type==='DeclareAttackers'){a={type:'DeclareAttackers',data:{attacks:[]}};if(verified&&p===0&&!attacked){assert(q.data.valid_attacker_ids.includes(target)&&q.data.valid_attacker_ids.includes(other));a={type:'DeclareAttackers',data:{attacks:[[target,{type:'Player',data:1}],[other,{type:'Player',data:1}]]}};attacked=true;}}else if(q.type==='DeclareBlockers'){a={type:'DeclareBlockers',data:{assignments:[]}};if(attacked&&p===1&&!blockChecked){const block=q.data.valid_blocker_ids.find(i=>g.objects[i].name==='Isamaru, Hound of Konda');assert(block);assert.deepEqual(q.data.valid_block_targets[block],[other]);assert(!legal.some(x=>x.type==='DeclareBlockers'&&x.data.assignments.some(y=>y[1]===target)));const prev=exact();let r;try{r=e.submit_action(1,{type:'DeclareBlockers',data:{assignments:[[block,target]]}});}catch{r={status:'rejected'}}assert.notEqual(r.status,'applied');assert.deepEqual(exact().waiting_for,prev.waiting_for);a={type:'DeclareBlockers',data:{assignments:[[block,other]]}};blockChecked=true;console.log('LEGAL_BLOCKER_PASS',target,other,block);}}else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.slice(0,q.data.count)}};
 else if(q.type==='TriggerTargetSelection'&&p===0){console.log('TARGET',JSON.stringify(q).slice(0,3000),JSON.stringify(legal).slice(0,2500));let id=g.battlefield.find(i=>g.objects[i].controller===0&&g.objects[i].name!=='Hraesvelgr of the First Brood'&&g.objects[i].card_types.core_types.includes('Creature')&&g.objects[i].power>0);if(!id)id=g.battlefield.find(i=>g.objects[i].name==='Hraesvelgr of the First Brood');a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===id);if(a){target=id;oldPower=g.objects[id].power;triggered=true;}}
 a??=legal.find(x=>x.type!=='CancelCast');assert(a,JSON.stringify({q,p}));submit(p,a);
}
assert(triggered&&verified&&attacked&&blockChecked);
