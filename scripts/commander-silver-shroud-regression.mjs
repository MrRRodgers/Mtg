/** Actual current packaged game, four legal Commander decks.
 * Flash, chosen own target, ETB attachment / shroud expiry, normal equip.
 * Usage: node this.mjs <engine JS> <WASM> <card-data.json> */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasm,data]=process.argv.slice(2);
assert(js&&wasm&&data);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(data))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(commander,land,extra=[])=>({commander:[commander],main_deck:[...extra,...Array(99-extra.length).fill(land)],sideboard:[]});
const decks=[deck('Isamaru, Hound of Konda','Plains',['Silver Shroud Costume','Memnite']),deck('Yoshimaru, Ever Faithful','Plains'),deck('Rograkh, Son of Rohgahh','Mountain'),deck('Kytheon, Hero of Akros','Plains')];
for(const d of decks){
 const verdict=e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
 assert.equal(verdict.selected_format_compatible,true,JSON.stringify(verdict));
}
const seed=199;
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
const s=()=>e.get_game_state().state;
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const initial=exact();
const id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
const costume=id('Silver Shroud Costume'), own=id('Isamaru, Hound of Konda'), second=id('Memnite'), enemy=id('Yoshimaru, Ever Faithful');
assert(initial.players[0].hand.includes(costume)&&initial.players[0].hand.includes(second),JSON.stringify(initial.players[0].hand.map(id=>initial.objects[id].name)));
const submit=(actor,action)=>{const r=e.submit_action(actor,action);assert.equal(r.status,'applied',JSON.stringify({actor,action,status:r.status}));};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let cast=false, etbSelected=false, attached=false, expired=false, equipActivated=false, equipSelected=false,equipped=false,attacked=false,blockedProof=false, actions=0, castTurn;
const shrouded=o=>o.keywords?.includes('Shroud');
const attachedTarget=o=>o.attached_to?.Object??o.attached_to?.data??o.attached_to;
for(;actions<1600;actions++){
 const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
 assert(actor!=null,JSON.stringify(q));
 const board=id=>g.objects[id]?.zone==='Battlefield';
 const legal=e.get_legal_actions_for_viewer_js(actor).actions;
 if(etbSelected&&!attached&&g.stack.length===0&&q.type==='Priority'&&board(costume)){
   const x=exact();
   console.log('attachment snapshot',JSON.stringify({attachment:x.objects[costume].attached_to, own:g.objects[own].keywords, ownRaw:x.objects[own].keywords}));
   assert.equal(attachedTarget(x.objects[costume]),own,'actual equipment attaches to selected creature');
   assert(shrouded(g.objects[own]),'ETB creature gains shroud');
   assert(!shrouded(g.objects[second]),'unselected creature has no shroud');
   assert(!shrouded(g.objects[enemy]),'opponent has no shroud');
   attached=true;
 }
 if(attached&&!expired&&g.turn_number!==castTurn&&q.type==='Priority'){
   assert(!shrouded(g.objects[own]),'shroud expired at end of flashed-in turn');
   assert.equal(attachedTarget(exact().objects[costume]),own,'equipment stays attached after shroud expires');
   expired=true;
 }
 if(equipSelected&&!equipped&&g.stack.length===0&&q.type==='Priority'){
   assert.equal(attachedTarget(exact().objects[costume]),second,'equip transfers to different own creature');
   assert(!shrouded(g.objects[second]),'normal equip grants no ETB shroud');
   equipped=true;
 }
 if(attacked&&g.players[1].life===39){blockedProof=true;break;}
 let a;
 if(q.type==='Priority'){
   if(actor===0&&g.active_player!==0&&g.phase==='End'&&!cast&&board(own)&&board(second)&&board(enemy)){
     a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===costume);
     if(a){cast=true;castTurn=g.turn_number;console.log('flash cast',castTurn,g.active_player);}
   }
   if(!a&&actor===0&&g.active_player===0){
     a=legal.find(a=>a.type==='PlayLand');
     if(!a&&!board(own))a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===own);
     if(!a&&!board(second))a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===second);
     if(!a&&expired&&!equipActivated){
       a=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===costume&&a.data.ability_index===0);
       if(a){equipActivated=true;console.log('equip activate',g.turn_number);}
     }
   }
   if(!a&&actor!==0&&g.active_player===actor){
     a=legal.find(a=>a.type==='PlayLand')??legal.find(a=>a.type==='CastSpell');
   }
   a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='DeclareAttackers'){
   if(actor===0&&equipped&&!attacked&&q.data.valid_attacker_ids.includes(second)){
     assert(board(enemy)&&!g.objects[enemy].tapped,'opponent has an untapped normal ground blocker');
     attacked=true;
     a={type:'DeclareAttackers',data:{attacks:[[second,{type:'Player',data:1}]]}};
   }else a={type:'DeclareAttackers',data:{attacks:[]}};
 }else if(q.type==='DeclareBlockers'){
   if(actor===1&&attacked){
     const illegal={type:'DeclareBlockers',data:{assignments:[[enemy,second]]}};
     const rejected=e.submit_action(actor,illegal);
     assert.notEqual(rejected.status,'applied','equipped creature cannot legally be blocked');
     console.log('blocking forbidden',rejected.status);
   }
   a={type:'DeclareBlockers',data:{assignments:[]}};
 }
 else if(q.type==='TriggerTargetSelection'&&actor===0&&cast&&!etbSelected){
   console.log('etb targets',JSON.stringify(q.data.selection.current_legal_targets));
   const targets=legal.filter(a=>a.type==='ChooseTarget').map(a=>a.data.target?.Object);
   assert(targets.includes(own)&&targets.includes(second)&&!targets.includes(enemy),'legal target exactly own creatures');
   a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===own);
   assert(a);etbSelected=true;
 }else if(q.type==='TargetSelection'&&actor===0&&equipActivated&&!equipSelected){
   a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===second);
   assert(a,JSON.stringify({q,legal}));equipSelected=true;
 }else if(q.type==='DiscardToHandSize'){
   const x=exact();a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>['Plains','Mountain'].includes(x.objects[id].name)).slice(0,q.data.count??(x.players[actor].hand.length-7))}};
 }else a=legal.find(a=>['ChooseTarget','SelectCards','ChooseReplacement','OrderTriggers','ChooseCommanderZone'].includes(a.type))??legal[0];
 assert(a,JSON.stringify({q,legal}));
 submit(actor,a);
}
assert(cast&&etbSelected&&attached&&expired&&equipActivated&&equipSelected&&equipped&&attacked&&blockedProof&&actions<1600,JSON.stringify({cast,etbSelected,attached,expired,equipActivated,equipSelected,actions}));
console.log(JSON.stringify({seed,actions,flash:true,ownCreatureOnly:true,shroudExpires:true,equipTransfers:true,equippedCantBeBlocked:true}));
e.clear_game_state();
