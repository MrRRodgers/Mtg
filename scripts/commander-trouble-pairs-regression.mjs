/** Real four-seat Commander, no synthetic state: Trouble in Pairs
 * spares its controller’s Time Warp but skips its opponent’s. */
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const [js,wasm,data]=process.argv.slice(2);
if(!js||!wasm||!data) throw Error('Usage: node commander-trouble-pairs-regression.mjs engine.mjs engine.wasm card-data.json');
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
if(e.load_card_database(await readFile(data))<=36000) throw Error('Actual full card database is required');
const config=e.getFormatRegistry().find(x=>x.format==="Commander").default_config;
const deck=(commander,land)=>({commander:[commander],main_deck:Array(99).fill(land),sideboard:[]});
const decks=[{commander:['Rukarumel, Biologist'],main_deck:['Trouble in Pairs','Time Warp',...Array(49).fill('Plains'),...Array(48).fill('Island')],sideboard:[]},{commander:['Talrand, Sky Summoner'],main_deck:['Time Warp',...Array(98).fill('Island')],sideboard:[]},deck('Zurgo Bellstriker','Mountain'),deck('Isamaru, Hound of Konda','Plains')];
const seed=199;
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
const s=()=>e.get_game_state().state;
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const initial=exact();
const id=(name,player)=>Object.values(initial.objects).find(o=>o.name===name&&o.owner===player).id;
const trouble=id('Trouble in Pairs',0);
const warp=[id('Time Warp',0),id('Time Warp',1)];
const submit=(actor,action)=>{const r=e.submit_action(actor,action);if(r.status!=='applied')throw Error(JSON.stringify({actor,action,r}));};
for(let p=0;p<4;p++)submit(p,{type:"MulliganDecision",data:{choice:{type:"Keep"}}});
let extra=[null,null], proved=[false,false],actions=0,lastTurn=0;
for(;actions<3000;actions++){
 const g=s(), q=g.waiting_for, actor=q.data?.player??q.data?.pending?.[0]?.player;
 const x=exact(), t=x.turn_number;
 if(t!==lastTurn){console.log('TURN',t,x.active_player, x.current_extra_turn);lastTurn=t;}
 for(let p=0;p<2;p++){
  if(extra[p]===null&&x.extra_turns.some(y=>y.player===p)&&x.objects[trouble].zone==='Battlefield'){extra[p]=t; console.log('QUEUED',p,t,x.extra_turns);}
  if(extra[p]!==null&&!proved[p]&&t>extra[p]){
    if(p===0){if(x.active_player!==0||t!==extra[0]+1||x.current_extra_turn==null)throw Error('own warp not taken');}
    else {if(x.active_player!==2||t!==extra[1]+2||x.current_extra_turn!=null)throw Error('opponent warp not skipped');}
    proved[p]=true;
  }
 }
 if(proved.every(Boolean))break;
 const legal=e.get_legal_actions_for_viewer_js(actor).actions;
 let a;
 if(q.type==='Priority'){
  // Play ordinary lands. A deterministic seed provides both color pairs.
  a=legal.find(a=>a.type==='PlayLand');
  if(!a&&actor===0&&x.active_player===0&&x.objects[trouble].zone==='Hand') a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===trouble);
  if(!a&&actor<2&&x.active_player===actor&&x.objects[trouble].zone==='Battlefield'&&(actor===0||proved[0])) a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===warp[actor]);
  a??=legal.find(a=>a.type==='PassPriority');
 } else if(q.type==='DeclareAttackers') a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers') a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardToHandSize') a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>x.objects[id].name==='Island'||x.objects[id].name==='Plains'||x.objects[id].name==='Mountain').slice(0,q.data.count??(x.players[actor].hand.length-7))}};
 else if(q.type==='ChooseTargets'||q.type==='TargetChoice'){console.log('TARGET',JSON.stringify({q,legal}));a=legal.find(a=>JSON.stringify(a).includes('"Player"')&&JSON.stringify(a).includes('"player":'+actor))??legal[actor];}
 else {
  const target=legal.find(a=>(a.type==='ChooseTarget' && a.data?.target?.Player===actor)||(a.type==='SelectTargets'&&a.data?.targets?.length===1&&a.data.targets[0]?.Player===actor));
  if(legal.some(a=>a.type==='ChooseTarget'||a.type==='SelectTargets')) console.log('TARGET',JSON.stringify({actor,legal,target}));
  a=target??legal.find(a=>['ChooseReplacement','SelectCards','OrderTriggers','ChooseCommanderZone'].includes(a.type))??legal[0];
 }
 if(!a)throw Error(JSON.stringify({q,legal})); submit(actor,a);
}
console.log(JSON.stringify({seed,actions,controllerExtraTurnTaken:proved[0],opponentExtraTurnSkipped:proved[1],queuedOnTurns:extra}));
if(!proved.every(Boolean))throw Error('not proved');

e.clear_game_state();
