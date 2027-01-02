import {readFile} from 'node:fs/promises';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,db,...cases]=process.argv.slice(2);
assert(js&&wasm&&db,'usage: script engine.mjs engine.wasm card-data.json [case...]');
const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
for(const mode of cases.length?cases:['decline','accept','self','self-accept','illegal','cannot-sacrifice']){
console.log('MODE',mode);
const cfg={...e.getFormatRegistry().find(x=>x.format==='Commander').default_config,allow_debug_actions:true};
const deck={commander:['Krenko, Mob Boss'],main_deck:[...Array(98).fill('Mountain'),"Enchanter's Bane"],sideboard:[]};
const opp={commander:['Talrand, Sky Summoner'],main_deck:Array(99).fill('Island'),sideboard:[]},o2={commander:['Baral, Chief of Compliance'],main_deck:Array(99).fill('Island'),sideboard:[]},o3={commander:["Jace, Vryn's Prodigy"],main_deck:Array(99).fill('Island'),sideboard:[]};
const v=e.evaluate_deck_compatibility_js({...deck,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});console.log('COMPAT',v.selected_format_compatible,v.coverage.unsupported_cards);assert(v.selected_format_compatible);assert.equal(v.coverage.unsupported_cards.length,0);
e.initialize_game({player:deck,opponent:opp,ai_decks:[o2,o3],ai_difficulties:['Medium','Medium','Medium']},42,cfg,{match_type:'Bo1'},4,0);
const st=()=>JSON.parse(e.export_game_state_json()).state;
const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status,reason:r.error}));return r;};
const debug=(p,t,d)=>submit(p,{type:'Debug',data:{type:t,data:d}});
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
function advance(predicate){for(let n=0;n<260;n++){const g=st(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;if(predicate(g,q,p))return g;let a;
 if(q.type==='Priority')a={type:'PassPriority'};else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.slice(0,q.data.count)}};else throw Error('Unexpected waiting_for '+JSON.stringify(q));
 assert(a,JSON.stringify(q));submit(p,a);}throw Error('advance failed');}
advance((g,q,p)=>q.type==='Priority'&&p===0&&g.active_player===0&&g.phase==='PreCombatMain'&&!g.stack.length);
const make=(name,owner,zone='Battlefield')=>debug(0,'CreateCard',{card_name:name,owner,zone,run_etb:false,nonlegendary:false,creation_kind:'Card',count:1});
make("Enchanter's Bane",0,'Hand');
const baneId=Object.values(st().objects).find(o=>o.name==="Enchanter's Bane"&&o.zone==='Hand').id;
debug(0,'AddMana',{player_id:0,mana:['Red','Red']});
submit(0,e.get_legal_actions_for_viewer_js(0).actions.find(a=>a.type==='CastSpell'&&a.data.object_id===baneId));
advance((g,q,p)=>g.objects[baneId].zone==='Battlefield'&&q.type==='Priority'&&!g.stack.length);
const self=mode.startsWith('self');
const targetName=self?"Enchanter's Bane":mode==='illegal'?'Ghostly Prison':mode==='zero'?"Urza's Saga":'Rhystic Study';
if(!self){make(targetName,1);make('Propaganda',2);make('Island',1);make('Hill Giant',1);};
if(mode==='illegal'){make('Disenchant',2,'Hand');}
if(mode==='cannot-sacrifice')make('Sigarda, Host of Herons',1);
let g=advance((g,q,p)=>g.phase==='End'&&q.type!=='Priority');console.log('END_WAIT',JSON.stringify(g.waiting_for));assert.equal(g.waiting_for.type,self?'OptionalEffectChoice':'TriggerTargetSelection');
let target=Object.values(g.objects).find(o=>o.zone==='Battlefield'&&o.name===targetName).id;
console.log('TARGET',target);if(!self){assert(g.waiting_for.data.selection.current_legal_targets.some(x=>x.Object===target));assert.equal(g.waiting_for.data.selection.current_legal_targets.length,3);}
if(!self)submit(0,{type:'ChooseTarget',data:{target:{Object:target}}});
if(mode==='illegal'){
  advance((g,q,p)=>q.type==='Priority'&&p===2&&g.stack.length===1);
  debug(2,'AddMana',{player_id:2,mana:['White','White']});
  g=st();const cast=e.get_legal_actions_for_viewer_js(2).actions.find(a=>a.type==='CastSpell'&&g.objects[a.data.object_id].name==='Disenchant');submit(2,cast);g=st();console.log('DISENCHANT WAIT',JSON.stringify(g.waiting_for));const choice=e.get_legal_actions_for_viewer_js(2).actions.find(a=>a.type==='ChooseTarget'&&a.data.target.Object===target);assert(choice);submit(2,choice);
}
g=advance((g,q,p)=>g.phase==='End'&&q.type!=='Priority'||g.active_player!==0||['illegal','cannot-sacrifice'].includes(mode)&&g.phase==='End'&&!g.stack.length);console.log('CHOICE',JSON.stringify(g.waiting_for));
if(mode!=='illegal' && !(mode==='cannot-sacrifice'&&g.waiting_for.type==='Priority')){assert.equal(g.waiting_for.data?.player,self?0:1);let p=g.waiting_for.data.player;let legal=e.get_legal_actions_for_viewer_js(p).actions;console.log('CHOICE_ACTIONS',JSON.stringify(legal));let a=legal.find(a=>a.type==='DecideOptionalEffect' && a.data?.accept===(mode==='accept'||mode==='self-accept'||mode==='cannot-sacrifice'));assert(a,'exact sacrifice response available');const saved=e.export_game_state_json();e.restore_game_state(saved);e.resume_restored_game_state();assert.equal(st().waiting_for.data.player,p);assert(e.get_legal_actions_for_viewer_js(p).actions.some(x=>JSON.stringify(x)===JSON.stringify(a)));submit(p,a);}
g=advance((g,q,p)=>g.phase==='End'&&q.type==='Priority'&&!g.stack.length||g.active_player!==0);assert.equal(g.active_player,0);assert.equal(g.phase,'End');console.log('FINAL',g.players.map(p=>p.life),g.objects[target].zone,JSON.stringify(g.waiting_for));console.log('DAMAGE_TALLY',JSON.stringify(g.damage_tally),JSON.stringify(g.damage_dealt_this_turn),JSON.stringify(g.player_damage_history));
const expectedLife=mode==='decline'||mode==='cannot-sacrifice'?[40,37,40,40]:mode==='self'?[38,40,40,40]:[40,40,40,40];
assert.deepEqual(g.players.map(p=>p.life),expectedLife);
assert.equal(g.objects[target].zone, ['accept','self-accept','illegal'].includes(mode)?'Graveyard':'Battlefield');
if(['decline','self','cannot-sacrifice'].includes(mode)){assert.deepEqual(g.damage_dealt_this_turn.map(d=>[d.source_id,d.source_name,d.source_controller,d.target.Player,d.amount,d.is_combat]),[[target,targetName,self?0:1,self?0:1,self?2:3,false]]);}else assert.equal(g.damage_dealt_this_turn.length,0);
if(mode==='decline'){advance((g,q,p)=>g.active_player===1&&g.phase==='End'&&!g.stack.length&&q.type==='Priority');assert.equal(st().players[1].life,37,'no trigger on opponent end step');}
console.log('PASS',mode);
}
