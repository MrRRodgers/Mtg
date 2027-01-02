import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,db]=process.argv.slice(2),e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config,deck=(cmd,main_deck)=>({commander:[cmd],main_deck,sideboard:[]});
const decks=[deck('Kynaios and Tiro of Meletis',Array.from({length:99},(_,i)=>['Island','Forest','Mountain','Plains'][i%4])),deck('Ghalta, Primal Hunger',Array.from({length:99},(_,i)=>i===0?'Dryad Arbor':'Forest')),deck('Kytheon, Hero of Akros',Array.from({length:99},(_,i)=>i===14?'Containment Priest':'Plains')),deck('Yargle, Glutton of Urborg',Array(99).fill('Swamp'))];
const s=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},1495,cfg,{match_type:'Bo1'},4,0);
const start=exact(),objects=start.objects,names=Object.fromEntries(Object.values(objects).map(o=>[o.id,o.name])),id=Object.values(objects).find(o=>o.name==='Kynaios and Tiro of Meletis').id;
const arbor=Object.values(objects).find(o=>o.name==='Dryad Arbor').id,priest=Object.values(objects).find(o=>o.name==='Containment Priest').id;console.log('specials',arbor,priest,start.objects[arbor].zone,start.objects[priest].zone);console.log('opening',start.players.map(p=>p.hand.map(i=>names[i])));
const submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let cast=false,save,setup=0;
const coverage=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(coverage.selected_format_compatible);assert(!coverage.coverage.unsupported_cards.some(c=>c.name==='Kynaios and Tiro of Meletis'));
function common(q,L){if(q.type==='DeclareAttackers')return {type:'DeclareAttackers',data:{attacks:[]}};if(q.type==='DeclareBlockers')return {type:'DeclareBlockers',data:{assignments:[]}};if(q.type==='DiscardToHandSize')return {type:'SelectCards',data:{cards:q.data.cards.slice(0,q.data.count)}};return L[0];}
for(;setup<800;setup++){
 const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,L=e.get_legal_actions_for_viewer_js(p).actions;let a;
 if(q.type==='Priority'){
  if(cast&&g.active_player===0&&g.phase==='End'&&g.stack.length){save=e.export_game_state_json();break;}
  if(p===2&&!cast){a=L.find(x=>x.type==='CastSpell'&&x.data.object_id===priest);}
  if(!cast&&p===0&&g.objects[priest].zone==='Battlefield'&&g.objects[arbor].zone==='Hand'){a=L.find(x=>x.type==='CastSpell'&&x.data.object_id===id);if(a)cast=true;}
  if(!a&&!cast){const controlled=new Set(Object.values(g.objects).filter(o=>o.controller===0&&o.zone==='Battlefield').map(o=>o.name));a=L.find(x=>x.type==='PlayLand'&&p===0&&!controlled.has(names[x.data.object_id]))??L.find(x=>x.type==='PlayLand'&&x.data.object_id!==arbor);}
  a??=L.find(x=>x.type==='PassPriority');
 }else a=common(q,L);
 assert(a,JSON.stringify({setup,q,p,L}));submit(p,a);if(setup%100===0)console.log(setup,g.turn_number,cast);
}
assert(save&&cast);const snap=exact(),turn=snap.turn_number,drawn=snap.players[0].library[0];assert.equal(snap.objects[id].zone,'Battlefield');assert(snap.objects[drawn].card_types.core_types.includes('Land'));
for(const [branch,accept] of [['replacement',[true,true,false,true]]]){
 e.restore_game_state(save);e.resume_restored_game_state();let done=false,prompts=[],picks=[];
 for(let i=0;i<100;i++){
  const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,L=e.get_legal_actions_for_viewer_js(p).actions;let a;
  if(q.type==='Priority'){
   if(g.phase==='End'&&g.turn_number===turn&&g.stack.length===0){const now=exact();
    const deltas=now.players.map((x,k)=>snap.players[k].library.length-x.library.length);
    assert.deepEqual(deltas,[1,1,1,0]);
    assert.deepEqual(prompts,[0,1,2,3]);assert.equal(picks.length,accept.filter(Boolean).length);
    for(let c of picks){if(c===arbor){assert.equal(now.objects[c].zone,'Exile');}else {assert.equal(now.objects[c].zone,'Battlefield');assert.equal(now.objects[c].owner,now.objects[c].controller);assert.equal(now.objects[c].tapped,false);}}
    for(let k=0;k<4;k++)assert.equal(now.players[k].lands_played_this_turn,snap.players[k].lands_played_this_turn);
    assert.equal(now.objects[drawn].zone,accept[0]?'Battlefield':'Hand');
    console.log('result',branch,deltas,picks);done=true;break;
   }
   a=L.find(x=>x.type==='PassPriority');
  }else if(q.type==='ChooseFromZoneChoice'){
   assert.equal(p,prompts.length);prompts.push(p);
   const state=exact();assert(picks.every(c=>state.objects[c].zone==='Hand'),'all prior private choices remain in hand until final choice');
   assert.equal(state.objects[drawn].zone,'Hand');
   const choices=L.filter(x=>x.type==='SelectCards');assert(choices.some(x=>x.data.cards.length===0));
   assert(choices.filter(x=>x.data.cards.length===1).every(x=>state.objects[x.data.cards[0]].owner===p&&state.objects[x.data.cards[0]].zone==='Hand'&&state.objects[x.data.cards[0]].card_types.core_types.includes('Land')));
   a=choices.find(x=>accept[p]?(x.data.cards.length===1&&(p!==0||x.data.cards[0]===drawn)&&(p!==1||x.data.cards[0]===arbor)):x.data.cards.length===0);
   assert(a);picks.push(...a.data.cards);
  }else throw Error('unexpected '+q.type);
  assert(a);submit(p,a);
 }
 assert(done,branch);
}
console.log('PASS',setup);e.clear_game_state();
