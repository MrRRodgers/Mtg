import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,db,seedStr="5",targetStr="1",mode="diagnostic"]=process.argv.slice(2);const seed=Number(seedStr),target=Number(targetStr);const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck={commander:['Tariel, Reckoner of Souls'],main_deck:[...Array(33).fill('Mountain'),...Array(33).fill('Plains'),...Array(33).fill('Swamp')],sideboard:[]};const sac=['Mogg Fanatic','Fanatical Firebrand','Skirk Prospector','Goblin Sledder','Mogg Raider','Reckless Barbarian'];const names=[...sac,'Lightning Bolt','Shock','Seal of Fire'];
const opp={commander:['Norin the Wary'],main_deck:[...names,...Array(90).fill('Mountain')],sideboard:[]},o2={commander:['Saffi Eriksdotter'],main_deck:[...Array(50).fill('Forest'),...Array(49).fill('Plains')],sideboard:[]},o3={commander:['Hope of Ghirapur'],main_deck:Array(99).fill('Wastes'),sideboard:[]};
const exact=()=>JSON.parse(e.export_game_state_json()).state;

const state=()=>e.get_game_state().state;const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));return r;};
const v=e.evaluate_deck_compatibility_js({...deck,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(v.selected_format_compatible);assert.equal(v.coverage.unsupported_cards.some(c=>c.name==="Tariel, Reckoner of Souls"),mode!=="supported");
e.initialize_game({player:deck,opponent:opp,ai_decks:[o2,o3],ai_difficulties:['Medium','Medium','Medium']},seed,cfg,{match_type:'Bo1'},4,0);
const x=exact(),fan=x.players[1].hand.find(i=>x.objects[i].name==='Mogg Fanatic'),raider=x.players[1].hand.find(i=>x.objects[i].name==='Mogg Raider');assert(fan&&raider);const ids=[fan,raider];
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let tariel,activated=false,done=false,before;let count=0,targets=0;
for(let n=0;n<1600;n++){
 const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
 tariel??=g.battlefield.find(i=>g.objects[i].name==='Tariel, Reckoner of Souls');
 if(activated){
  if(q.type==='TargetSelection'){
   targets++;
   const choices=legal.filter(x=>x.type==='ChooseTarget').map(x=>x.data.target.Player).sort();assert.deepEqual(choices,[1,2,3]);assert(ids.every(i=>g.objects[i].zone==='Graveyard'));
   const save=e.export_game_state_json(); e.restore_game_state(save);e.resume_restored_game_state();assert.deepEqual(e.get_legal_actions_for_viewer_js(0).actions.filter(x=>x.type==='ChooseTarget').map(x=>x.data.target.Player).sort(),choices);
  } else if(q.type==='Priority'&&g.stack.length===0){
   assert.equal(targets,1); const found=ids.filter(i=>g.objects[i].zone==='Battlefield'&&g.objects[i].controller===0);
   assert.equal(found.length,target===1?1:0); for(const i of ids){assert.equal(g.objects[i].owner,1);if(!found.includes(i))assert.equal(g.objects[i].zone,'Graveyard');}
   assert(!legal.some(x=>x.type==='ActivateAbility'&&x.data.source_id===tariel));console.log('PASS',seed,target,found,ids.map(i=>[i,g.objects[i].zone,g.objects[i].controller,g.objects[i].owner]));done=true;break;
  } else assert.equal(q.type,'Priority','No additional manual selection during resolution');
 }
 if(q.type==='Priority'){
  a=legal.find(x=>x.type==='PlayLand'&&!g.battlefield.some(i=>g.objects[i].controller===p&&g.objects[i].name===g.objects[x.data.object_id].name))??legal.find(x=>x.type==='PlayLand');
  if(!a&&p===0&&!activated){a=legal.find(x=>x.type==='CastSpell'&&g.objects[x.data.object_id]?.name==='Tariel, Reckoner of Souls');if(!a&&tariel&&ids.every(i=>g.objects[i].zone==='Graveyard')&&g.stack.length===0){a=legal.find(x=>x.type==='ActivateAbility'&&x.data.source_id===tariel);if(a){activated=true;before=exact();console.log('ACTIVATE',JSON.stringify(a));}}}
  if(!a&&p===1&&!activated){
    a=legal.find(x=>x.type==='CastSpell'&&ids.includes(x.data.object_id));
    if(!a&&g.stack.length===0){a=legal.find(x=>x.type==='ActivateAbility'&&ids.includes(x.data.source_id));if(a){count++;console.log('SAC',a.data.source_id,count);}}
  }
  a??=legal.find(x=>x.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='TargetSelection'){if(activated)a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Player===target);else a=legal.find(x=>x.type==='ChooseTarget'&&((x.data.target?.Player===0)||(x.data.target?.Object===raider)||(x.data.target?.Object===fan)));}
 else if(q.type==='PayCost'){console.log('PAY',q.data.kind, q.data.choices);a=legal.find(x=>x.type==='SelectCards'&&x.data.cards.includes(raider))??legal.find(x=>x.type==='SelectCards'&&x.data.cards.includes(fan));}
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>!ids.includes(id)).slice(0,q.data.count)}};
 a??=legal.find(x=>x.type!=='CancelCast');assert(a,JSON.stringify({q,p}));submit(p,a);
}
assert(activated&&done);
