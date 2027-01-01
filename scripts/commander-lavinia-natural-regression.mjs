import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,db,mode="seeds",seedArg="1"]=process.argv.slice(2);const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck={commander:['Lavinia, Azorius Renegade'],main_deck:[...Array(50).fill('Plains'),...Array(49).fill('Island')],sideboard:[]};
const rocks=['Sol Ring','Mana Vault'];const costly=['Thran Dynamo','Basalt Monolith','Worn Powerstone','Hedron Archive','Darksteel Ingot','Spectral Searchlight','Pristine Talisman','Relic of Legends','Commander\'s Sphere','Coalition Relic','Firemind Vessel','Hedron Archive','Icy Manipulator','Unstable Obelisk','Golden Egg'].filter((v,i,a)=>a.indexOf(v)===i&&v!=='Golden Egg');const free=['Memnite','Ornithopter','Welding Jar','Lotus Petal','Spellbook','Tormod\'s Crypt'];
const names=[...rocks,...costly,...free];
const opp={commander:['Hope of Ghirapur'],main_deck:[...names,...Array(99-names.length).fill('Wastes')],sideboard:[]};
const o2={commander:['Baral, Chief of Compliance'],main_deck:Array(99).fill('Island'),sideboard:[]},o3={commander:["Jace, Vryn's Prodigy"],main_deck:Array(99).fill('Island'),sideboard:[]};
const v=e.evaluate_deck_compatibility_js({...opp,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(v.selected_format_compatible,JSON.stringify(v));
const setup=seed=>e.initialize_game({player:deck,opponent:opp,ai_decks:[o2,o3],ai_difficulties:['Medium','Medium','Medium']},seed,cfg,{match_type:'Bo1'},4,0);
const exact=()=>JSON.parse(e.export_game_state_json()).state;
if(mode==='seeds'){for(let seed=1;seed<=60;seed++){setup(seed);let g=exact();let hand=p=>g.players[p].hand.map(i=>g.objects[i].name);let h0=hand(0),h1=hand(1);if(h0.includes('Island')&&h0.includes('Plains')&&h1.some(x=>rocks.includes(x))&&h1.some(x=>costly.includes(x))&&h1.filter(x=>x==='Wastes').length>=2)console.log('SEED',seed,h1.join('|'));}process.exit(0);}
setup(Number(seedArg));const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));return r;};for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let lav,rock,done=false;
for(let n=0;n<600;n++){
 const g=exact(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=q.type==='Priority'&&p!==g.active_player?[{type:'PassPriority'}]:e.get_legal_actions_for_viewer_js(p).actions;let a;
 lav??=g.battlefield.find(i=>g.objects[i].name==='Lavinia, Azorius Renegade');rock??=g.battlefield.find(i=>rocks.includes(g.objects[i].name));
 if(q.type==='Priority'){
   if(p===0&&!lav){const lands=g.battlefield.filter(i=>g.objects[i].controller===0&&g.objects[i].card_types.core_types.includes('Land')).map(i=>g.objects[i].name);const missing=['Plains','Island'].filter(x=>!lands.includes(x));a=legal.find(x=>x.type==='PlayLand'&&missing.includes(g.objects[x.data.object_id??x.data.card_id]?.name));}
   a??=legal.find(x=>x.type==='PlayLand');
   if(!a&&p===0&&!lav)a=legal.find(x=>x.type==='CastSpell'&&g.objects[x.data.object_id]?.name==='Lavinia, Azorius Renegade');
   if(!a&&p===1&&!rock&&!lav)a=legal.find(x=>x.type==='CastSpell'&&rocks.includes(g.objects[x.data.object_id]?.name));
   if(!a&&p===1&&lav&&rock&&g.active_player===1&&g.phase==='PreCombatMain'&&!g.stack.length){
     const count=g.battlefield.filter(id=>g.objects[id].controller===1&&g.objects[id].card_types.core_types.includes('Land')).length;
     const hand=g.players[1].hand.map(id=>g.objects[id]).filter(o=>costly.includes(o.name)&&o.mana_cost.generic>count&&o.mana_cost.generic<=count+2);
     if(hand.length&&count>=2){console.log('NATURAL',g.turn_number,count,g.objects[rock].name,hand.map(o=>o.name),legal.filter(x=>x.type==='CastSpell').map(x=>g.objects[x.data.object_id]?.name));const offered=hand.some(o=>legal.some(x=>x.type==='CastSpell'&&x.data.object_id===o.id));assert.equal(offered,mode==='red');done=true;break;}
   }
   a??=legal.find(x=>x.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.slice(0,q.data.count)}};
 a??=legal.find(x=>x.type!=='CancelCast');assert(a,JSON.stringify(q));submit(p,a);
}
assert(done);console.log('NATURAL_LAVINIA_PASS');
