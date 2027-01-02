import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const [js,wasm,db,mode='correct',...cases]=process.argv.slice(2);
assert(js&&wasm&&db);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36000);
const cfg={...e.getFormatRegistry().find(x=>x.format==='Commander').default_config,allow_debug_actions:true};
const deck={commander:['Prossh, Skyraider of Kher'],main_deck:['Lavalanche',...Array(32).fill('Swamp'),...Array(33).fill('Mountain'),...Array(33).fill('Forest')],sideboard:[]};
const other=(commander,land)=>({commander:[commander],main_deck:Array(99).fill(land),sideboard:[]});
const decks=[other('Talrand, Sky Summoner','Island'),other('Isamaru, Hound of Konda','Plains'),other('Krenko, Mob Boss','Mountain')];
const v=e.evaluate_deck_compatibility_js({...deck,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(v.selected_format_compatible); assert.equal(v.coverage.unsupported_cards.some(x=>x.name==='Lavalanche'),mode==='old');
const st=()=>JSON.parse(e.export_game_state_json()).state;
function submit(p,a){assert(a,JSON.stringify({p,waiting:st().waiting_for}));const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status,reason:r.error}));}
function debug(p,t,d){submit(p,{type:'Debug',data:{type:t,data:d}});}
const actions=p=>e.get_legal_actions_for_viewer_js(p).actions;
function advance(predicate){for(let n=0;n<200;n++){const g=st(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;if(predicate(g,q,p))return g;let a;
if(q.type==='Priority')a={type:'PassPriority'};else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};else a=actions(p).find(x=>x.type!=='CancelCast');submit(p,a);}throw Error('advance failed');}
for(const test of cases.length?cases:['player','walker','illegal','zero']){
e.clear_game_state();
e.initialize_game({player:deck,opponent:decks[0],ai_decks:decks.slice(1),ai_difficulties:['Medium','Medium','Medium']},41,cfg,{match_type:'Bo1'},4,0);
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
advance((g,q,p)=>q.type==='Priority'&&p===0&&g.active_player===0&&g.phase==='PreCombatMain'&&!g.stack.length);
const make=(name,owner,zone='Battlefield')=>{const before=new Set(Object.keys(st().objects));debug(0,'CreateCard',{card_name:name,owner,zone,run_etb:false,nonlegendary:false,creation_kind:'Card',count:1});let o=Object.values(st().objects).find(o=>!before.has(String(o.id))&&o.name===name);assert(o,name);return o.id};
const spell=make('Lavalanche',0,'Hand'),a=make('Hill Giant',1),b=make('Blurred Mongoose',1),pro=make('Kor Firewalker',1),other1=make('Hill Giant',0),other2=make('Hill Giant',2),other3=make('Hill Giant',3);
let walker=make('Jace Beleren',1),removal=test==='illegal'?make("Hero's Downfall",2,'Hand'):null;
assert.equal(st().objects[walker].zone,'Battlefield','planeswalker must have loyalty');
debug(0,'AddMana',{player_id:0,mana:['Black','Red','Green',...Array(4).fill('Black')]});
submit(0,actions(0).find(x=>x.type==='CastSpell'&&x.data.object_id===spell));
const target=test==='walker'||test==='illegal'?{Object:walker}:{Player:1};
const x=test==='zero'?0:4;
let g=st();assert.equal(g.waiting_for.type,'TargetSelection');
const offered=actions(0).filter(x=>x.type==='ChooseTarget').map(x=>x.data.target);
assert(offered.some(t=>JSON.stringify(t)===JSON.stringify(target)));
assert(!offered.some(t=>[a,b,pro,other1,other2,other3].includes(t.Object)),'creatures are not targets');
assert.equal(offered.filter(t=>t.Player!=null).length,4);
submit(0,{type:'ChooseTarget',data:{target}});
assert.equal(st().waiting_for.type,'ChooseXValue');
const save=e.export_game_state_json();e.restore_game_state(save);e.resume_restored_game_state();
submit(0,actions(0).find(z=>z.type==='ChooseX'&&z.data.value===x));
if(test==='illegal'){
advance((g,q,p)=>q.type==='Priority'&&p===2&&g.stack.length===1);
debug(2,'AddMana',{player_id:2,mana:['Black','Black','Black']});
submit(2,actions(2).find(z=>z.type==='CastSpell'&&z.data.object_id===removal));
submit(2,actions(2).find(z=>z.type==='ChooseTarget'&&z.data.target.Object===walker));
}
g=advance((g,q,p)=>q.type==='Priority'&&!g.stack.length&&g.objects[spell].zone==='Graveyard');
const damage=g.damage_dealt_this_turn.filter(d=>d.source_id===spell);
console.log(test, JSON.stringify({life:g.players.map(p=>p.life),damage:damage.map(d=>[d.target,d.amount]),zones:[a,b,pro,other1,other2,other3,walker].map(id=>[g.objects[id].name,g.objects[id].zone])}));
assert.deepEqual(g.players.map(p=>p.life),test==='player'?[40,36,40,40]:[40,40,40,40]);
const damageTarget=(id)=>damage.find(d=>d.target.Object===id);
if(test==='player'||test==='walker'){
assert.equal(g.objects[a].zone,'Graveyard');assert.equal(g.objects[b].zone,'Graveyard');assert.equal(damageTarget(a)?.amount,4);assert.equal(damageTarget(b)?.amount,4);
if(test==='player')assert.equal(damage.find(d=>d.target.Player===1)?.amount,4);
else {assert.equal(damageTarget(walker)?.amount,4);assert.equal(g.objects[walker].zone,'Graveyard');}
}else {assert.equal(g.objects[a].zone,'Battlefield');assert.equal(g.objects[b].zone,'Battlefield');assert.equal(damage.length,0);}
for(const id of [pro,other1,other2,other3]){assert.equal(g.objects[id].zone,'Battlefield');assert(!damageTarget(id),'protection and untargeted seats untouched');}
console.log('LAVALANCHE_PASS',test);
}
