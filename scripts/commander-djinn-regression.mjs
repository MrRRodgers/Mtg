import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,db,mode='correct',...cases]=process.argv.slice(2);
const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg={...e.getFormatRegistry().find(x=>x.format==='Commander').default_config,allow_debug_actions:true};
const deck={commander:['Talrand, Sky Summoner'],main_deck:['Djinn of Infinite Deceits',...Array(98).fill('Island')],sideboard:[]};
const other=(commander,land)=>({commander:[commander],main_deck:Array(99).fill(land),sideboard:[]});
const decks=[other('Krenko, Mob Boss','Mountain'),other('Baral, Chief of Compliance','Island'),other('Isamaru, Hound of Konda','Plains')];
const v=e.evaluate_deck_compatibility_js({...deck,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(v.selected_format_compatible);assert.equal(v.coverage.unsupported_cards.some(x=>x.name==='Djinn of Infinite Deceits'),mode==='old');
const st=()=>JSON.parse(e.export_game_state_json()).state;const actions=p=>e.get_legal_actions_for_viewer_js(p).actions;
function submit(p,a){assert(a,JSON.stringify({p,waiting:st().waiting_for}));const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status,reason:r.error}));}
function debug(p,t,d){submit(p,{type:'Debug',data:{type:t,data:d}});}
const combat=['BeginCombat','DeclareAttackers','DeclareBlockers','CombatDamage','EndCombat'];
for(const test of cases.length?cases:['combat','illegal','same-controller']){
e.clear_game_state();e.initialize_game({player:deck,opponent:decks[0],ai_decks:decks.slice(1),ai_difficulties:['Medium','Medium','Medium']},42,cfg,{match_type:'Bo1'},4,0);
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let attacker=null,attack=false;
function advance(predicate){for(let n=0;n<500;n++){const g=st(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;if(predicate(g,q,p))return g;let a;
if(q.type==='Priority')a={type:'PassPriority'};else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:attack&&p===0&&g.active_player===0?[[attacker,{type:'Player',data:1}]]:[]}};else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};else a=actions(p).find(x=>x.type!=='CancelCast');submit(p,a);}throw Error('advance failed');}
advance((g,q,p)=>q.type==='Priority'&&p===0&&g.active_player===0&&g.phase==='PreCombatMain'&&!g.stack.length);
const make=(name,owner,zone='Battlefield')=>{const before=new Set(Object.keys(st().objects));debug(0,'CreateCard',{card_name:name,owner,zone,run_etb:false,nonlegendary:false,creation_kind:'Card',count:1});let o=Object.values(st().objects).find(o=>!before.has(String(o.id))&&o.name===name);assert(o,name);return o.id};
const djinn=make('Djinn of Infinite Deceits',0),a=make('Hill Giant',1),b=make('Hill Giant',test==='same-controller'?1:2),legend=make('Thalia, Guardian of Thraben',2);attacker=make('Hill Giant',0);let kill=test==='illegal'?make('Murder',2,'Hand'):null;
const act=()=>actions(0).find(x=>x.type==='ActivateAbility'&&x.data.source_id===djinn);
const initialTurn=st().turn_number;advance((g,q,p)=>q.type==='Priority'&&p===0&&g.active_player===0&&g.turn_number>initialTurn&&g.phase==='PreCombatMain');assert(act(),'untapped Djinn must be usable in main');
if(test==='combat'){
 attack=true;
 for(const phase of combat){advance((g,q,p)=>q.type==='Priority'&&p===0&&g.active_player===0&&g.phase===phase);console.log('COMBAT_GATE',phase,!!act());assert.equal(!!act(),mode==='old');}
 advance((g,q,p)=>q.type==='Priority'&&p===0&&g.active_player===0&&g.phase==='PostCombatMain');assert(act(),'postcombat must be available');
}else{
 advance((g,q,p)=>q.type==='Priority'&&p===0&&g.active_player===1&&g.phase==='BeginCombat');assert.equal(!!act(),mode==='old','opponent combat prohibited');
 advance((g,q,p)=>q.type==='Priority'&&p===0&&g.active_player===1&&g.phase==='End');assert(act(),'opponent end step must be available');
}
submit(0,act());let g=st();assert.equal(g.waiting_for.type,'TargetSelection');let offered=actions(0).filter(x=>x.type==='ChooseTarget').map(x=>x.data.target.Object);assert(offered.includes(a)&&offered.includes(b)&&!offered.includes(legend),'two arbitrary nonlegendary creatures');
submit(0,actions(0).find(x=>x.type==='ChooseTarget'&&x.data.target.Object===a));g=st();assert.equal(g.waiting_for.type,'TargetSelection');if(mode==='correct'){assert(!actions(0).some(x=>x.type==='ChooseTarget'&&x.data.target.Object===a),'targets distinct');let rejected;try{rejected=e.submit_action(0,{type:'ChooseTarget',data:{target:{Object:a}}})}catch{} assert.notEqual(rejected?.status,'applied','duplicate target rejected');assert.equal(st().waiting_for.type,'TargetSelection');}const save=e.export_game_state_json();e.restore_game_state(save);e.resume_restored_game_state();
submit(0,actions(0).find(x=>x.type==='ChooseTarget'&&x.data.target.Object===b));
if(test==='illegal'){advance((g,q,p)=>q.type==='Priority'&&p===2&&g.stack.length===1);debug(2,'AddMana',{player_id:2,mana:['Black','Black','Black','Black']});submit(2,actions(2).find(x=>x.type==='CastSpell'&&x.data.object_id===kill));submit(2,actions(2).find(x=>x.type==='ChooseTarget'&&x.data.target.Object===b));}
g=advance((g,q,p)=>q.type==='Priority'&&!g.stack.length);console.log('RESULT',test,JSON.stringify([g.objects[a].controller,g.objects[b].controller,g.objects[b].zone,g.objects[djinn].tapped]));
assert(g.objects[djinn].tapped);
if(test==='combat'){assert.equal(g.objects[a].controller,2);assert.equal(g.objects[b].controller,1);}
else {assert.equal(g.objects[a].controller,1);if(test==='illegal')assert.equal(g.objects[b].zone,'Graveyard');else assert.equal(g.objects[b].controller,1);}
console.log('DJINN_PASS',test);
}
