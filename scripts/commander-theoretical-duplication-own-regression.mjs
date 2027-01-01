import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,db,expected="warning"]=process.argv.slice(2);const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck={commander:['Talrand, Sky Summoner'],main_deck:['Theoretical Duplication',...Array(98).fill('Island')],sideboard:[]};
const names=['Memnite','Ornithopter','Shield Sphere','Myr Scrapling','Phyrexian Walker','Signal Pest','Gingerbrute','Universal Automaton','Raise the Alarm','Revitalize','Myr Sire','Sparring Construct','Gold Myr','Bonded Construct'];
const opp={commander:['Isamaru, Hound of Konda'],main_deck:[...names,...Array(85).fill('Plains')],sideboard:[]},o2={commander:['Saffi Eriksdotter'],main_deck:[...Array(50).fill('Forest'),...Array(49).fill('Plains')],sideboard:[]},o3={commander:['Hope of Ghirapur'],main_deck:Array(99).fill('Wastes'),sideboard:[]};
const exact=()=>JSON.parse(e.export_game_state_json()).state;

const v=e.evaluate_deck_compatibility_js({...deck,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(v.selected_format_compatible);assert.equal(v.coverage.unsupported_cards.some(x=>x.name==="Theoretical Duplication"&&x.gaps.includes("Misparse:wrong_duration")),expected==="warning");console.log(v.coverage.unsupported_cards);
const state=()=>e.get_game_state().state;const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));return r;};
e.initialize_game({player:deck,opponent:opp,ai_decks:[o2,o3],ai_difficulties:['Medium','Medium','Medium']},2,cfg,{match_type:'Bo1'},4,0);
const x=exact(),spell=x.players[0].hand.find(i=>x.objects[i].name==='Theoretical Duplication'),myr=x.players[1].hand.find(i=>x.objects[i].name==='Myr Scrapling');assert(spell&&myr);
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});

let cast=false,turn,ownCast=false,done=false;
for(let n=0;n<1500;n++){
 const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
 if(q.type==='Priority'&&ownCast&&g.stack.length===0){assert.equal(g.turn_number,turn);assert.equal(g.battlefield.filter(id=>g.objects[id].name==='Talrand, Sky Summoner'&&g.objects[id].controller===0).length,1);assert.equal(g.battlefield.filter(id=>g.objects[id].controller===0&&g.objects[id].is_token).length,0);console.log('OWN_CREATURE_EXCLUSION_PASS');done=true;break;}
 if(q.type==='Priority'){
  a=legal.find(x=>x.type==='PlayLand');
  if(!a&&!cast&&g.turn_number>=25&&g.turn_number%4===1&&p===0){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===spell);if(a){cast=true;turn=g.turn_number;console.log('CAST_DUP_OWN_TURN',turn);}}
  if(!a&&cast&&g.turn_number===turn&&p===0&&g.stack.length===0&&!ownCast){a=legal.find(x=>x.type==='CastSpell'&&g.objects[x.data.object_id]?.name==='Talrand, Sky Summoner');if(a){ownCast=true;console.log('CAST_OWN_TALRAND');}}
  a??=legal.find(x=>x.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>id!==spell).slice(0,q.data.count)}};
 a??=legal.find(x=>x.type!=='CancelCast');assert(a,JSON.stringify({q,p}));submit(p,a);
}
assert(cast&&ownCast&&done);
