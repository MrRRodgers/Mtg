import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const [js,wasm,db]=process.argv.slice(2),e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const spells=['Shock','Lightning Bolt','Lava Spike','Play with Fire','Burst Lightning','Searing Spear','Lightning Strike','Incinerate','Magma Jet','Firebolt','Volcanic Hammer','Lava Dart','Tarfire','Wild Slash','Galvanic Blast','Flame Javelin','Flame Rift','Flames of the Blood Hand','Skullcrack','Roil Eruption','Flame Jet','Open Fire','Brimstone Volley'];
const deck=(cmd,isMine)=>{let cards=Array(99).fill('Mountain');for(let i=0;i<spells.length;i++)cards[i*4]=spells[i];if(isMine)cards[0]='Wildfire Devils';return{commander:[cmd],main_deck:cards,sideboard:[]};};
const decks=[deck('Krenko, Mob Boss',true),deck('Zurzoth, Chaos Rider',false),deck('Torbran, Thane of Red Fell',false),deck('Anax, Hardened in the Forge',false)];
const init=(d)=>e.initialize_game({player:d[0],opponent:d[1],ai_decks:d.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,cfg,{match_type:'Bo1'},4,0);
if(process.env.ALLOW_BASELINE_RED!=='1'){const c=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(c.selected_format_compatible);assert(!c.coverage.unsupported_cards.some(x=>x.name==='Wildfire Devils'));}
init(decks);
const s=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state,start=exact(),id=Object.values(start.objects).find(o=>o.name==='Wildfire Devils').id,names=Object.fromEntries(Object.values(start.objects).map(o=>[o.id,o.name]));
console.log('opening',start.players.map(p=>p.hand.map(i=>names[i])));
let events=[];function submit(p,a){const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));events.push(...r.result.events);}
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});

let cast=false,sourceResolved=false,save,setup=0;
const pass=L=>L.find(x=>x.type==='PassPriority');
function common(q,p,L,g,names,stopDiscard=false){
 if(q.type==='Priority')return pass(L);
 if(q.type==='DeclareAttackers')return {type:'DeclareAttackers',data:{attacks:[]}};
 if(q.type==='DeclareBlockers')return {type:'DeclareBlockers',data:{assignments:[]}};
 if(q.type==='TargetSelection')return L.find(x=>x.type==='ChooseTarget'&&x.data.target?.Player===(p+1)%4)??L[0];
 if(q.type==='DiscardToHandSize')return {type:'SelectCards',data:{cards:q.data.cards.slice(0,q.data.count)}};
 return L[0];
}
for(;setup<1600;setup++){const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,L=e.get_legal_actions_for_viewer_js(p).actions;let a;
 if(q.type==='Priority'){
  if(g.objects[id].zone==='Battlefield')sourceResolved=true;
  if(!cast&&p===0&&g.players.filter((pl,k)=>k!==0&&pl.graveyard.filter(i=>spells.includes(names[i])).length>=2).length>=2){a=L.find(x=>x.type==='CastSpell'&&x.data.object_id===id);if(a)cast=true;}
  if(!a&&!cast){a=L.find(x=>x.type==='PlayLand');if(!a&&g.players[p].graveyard.filter(i=>spells.includes(names[i])).length<2)a=L.find(x=>x.type==='CastSpell'&&spells.includes(names[x.data.object_id]));}
  a??=pass(L);
 }else if(q.type==='EffectZoneChoice'&&sourceResolved&&q.data.effect_kind==='ChangeZone'){
   const state=exact(),cards=q.data.cards,owners=cards.map(c=>state.objects[c].owner);
   console.log('exile choice',p,owners,cards);
   assert(cards.length>=2&&owners.every(o=>o===owners[0]));
   assert.equal(p,owners[0],'randomly chosen player must choose their own graveyard card');
   if(p!==0){save=e.export_game_state_json();break;}
   a={type:'SelectCards',data:{cards:[cards[0]]}};
 }else if(sourceResolved&&q.type==='ChooseFromZoneChoice'){
   assert.equal(p,0,'Wildfire copy offer belongs to its controller');
   assert.equal(q.data.source_id,id);assert(q.data.up_to);
   a=L.find(x=>x.type==='SelectCards'&&x.data.cards.length===0);
 }else a=common(q,p,L,g,names);
 assert(a,JSON.stringify({setup,q,p,L}));submit(p,a);if(setup%100===0)console.log(setup,g.turn_number,cast,g.objects[id].zone,g.players.map(x=>x.graveyard.length));
}
assert(save&&sourceResolved,'reach an actual opposing player graveyard choice');const snap=exact();
const chooser=snap.waiting_for.data.player,offered=snap.waiting_for.data.cards;
const selected=offered.find(c=>snap.objects[c].name==='Shock');
assert(selected,'fixture reaches public Shock card in randomly selected opponent graveyard');
const tapped=Object.values(snap.objects).filter(o=>o.zone==='Battlefield'&&o.controller===0).map(o=>[o.id,o.tapped]);const beforeLife=snap.players.map(p=>p.life);
for(const branch of ['decline','cast']){
 e.restore_game_state(save);e.resume_restored_game_state();events=[];
 const prior=exact(),q=prior.waiting_for;assert.equal(q.data.player,chooser);assert(q.data.cards.includes(selected));
 assert.equal(e.submit_action(0,{type:'SelectCards',data:{cards:[selected]}}).status,'rejected','Devils controller cannot pick opposing card');
 assert.equal(exact().waiting_for.data.player,chooser);
 assert.equal(exact().objects[selected].zone,'Graveyard');
 submit(chooser,{type:'SelectCards',data:{cards:[selected]}});
 let copyOffer=false,sawCopy=false,done=false;
 for(let j=0;j<100;j++){
  const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,L=e.get_legal_actions_for_viewer_js(p).actions;let a;
  const now=exact();
  assert.equal(now.objects[selected].zone,'Exile','original exiled card remains in exile');
  assert.equal(now.objects[selected].exiled_by,chooser,'randomly selected player performs exile');
  if(q.type==='Priority'){
   const copies=Object.values(now.objects).filter(o=>o.zone==='Stack'&&o.name==='Shock'&&o.id!==selected&&o.is_copy);
   for(const copy of copies){assert.equal(copy.controller,0);assert.equal(copy.owner,0);sawCopy=true;}
   if(copyOffer&&g.stack.length===0){
    assert(offered.every(c=>c===selected||now.objects[c].zone==='Graveyard'));
    assert.deepEqual(tapped.map(([oid])=>[oid,now.objects[oid].tapped]),tapped,'free copy consumes no mana source');
    const expected=beforeLife.slice();if(branch==='cast')expected[2]-=2;
    assert.deepEqual(now.players.map(p=>p.life),expected);
    assert.equal(sawCopy,branch==='cast','only accepted copy goes on stack');
    console.log('result',branch,{chosenBy:chooser,original:selected,copyController:0,life:expected});done=true;break;
   }
   a=pass(L);
  }else if(q.type==='ChooseFromZoneChoice'){
   assert.equal(p,0);assert.equal(q.data.source_id,id);assert(q.data.up_to);assert.equal(q.data.cards.length,1);copyOffer=true;
   const wrong=e.submit_action(chooser,{type:'SelectCards',data:{cards:[q.data.cards[0]]}});assert.equal(wrong.status,'rejected','exiling player cannot make controller copy decision');
   a=L.find(x=>x.type==='SelectCards'&&x.data.cards.length===(branch==='cast'?1:0));assert(a);
  }else if(q.type==='TargetSelection'){
   assert.equal(p,0);a=L.find(x=>x.type==='ChooseTarget'&&x.data.target?.Player===2);assert(a);
  }else a=common(q,p,L,g,names);
  assert(a,JSON.stringify({branch,q,p,L}));submit(p,a);
 }
 assert(done,branch);
}
e.clear_game_state();
// Negative control: no seat has any eligible graveyard card, so the actual
// random-player enter trigger must neither prompt nor create/cast a copy.
const emptyDecks=decks.map((d,k)=>({...d,main_deck:k===0?['Wildfire Devils',...Array(98).fill('Mountain')]:Array(99).fill('Mountain')}));
init(emptyDecks);events=[];const emptyStart=exact(),emptyId=Object.values(emptyStart.objects).find(o=>o.name==='Wildfire Devils').id;
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});let emptyCast=false,emptyDone=false,emptySawTrigger=false;
for(let j=0;j<700;j++){
 const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,L=e.get_legal_actions_for_viewer_js(p).actions;let a;
 if(q.type==='Priority'){
  if(emptyCast&&g.objects[emptyId].zone==='Battlefield'&&g.stack.length>0)emptySawTrigger=true;
  if(emptySawTrigger&&g.stack.length===0){
   assert(g.players.every(x=>x.graveyard.length===0));assert(g.players.every(x=>x.life===40));assert(!Object.values(exact().objects).some(o=>o.zone==='Exile'));
   assert(!Object.values(exact().objects).some(o=>o.is_copy));emptyDone=true;break;
  }
  if(!emptyCast&&p===0){a=L.find(x=>x.type==='CastSpell'&&x.data.object_id===emptyId);if(a)emptyCast=true;}
  a??=L.find(x=>x.type==='PlayLand')??pass(L);
 }else{
  assert(!emptySawTrigger||!['EffectZoneChoice','ChooseFromZoneChoice','TargetSelection','OptionalEffectChoice'].includes(q.type),'no choice offered from empty graveyard');
  a=common(q,p,L,g,names);
 }
 assert(a,JSON.stringify({q,p,L}));submit(p,a);
}
assert(emptyCast&&emptySawTrigger&&emptyDone,'actual empty-graveyard trigger resolves no-op');
console.log('PASS',setup,'decline, cast, empty');e.clear_game_state();
