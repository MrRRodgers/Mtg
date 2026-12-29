/** Real four-seat Commander gameplay: three unaffordable attempts do not pay or
 * untap or add combat, decline at eight, pay exactly eight at ten, untap all
 * participating own creatures (not opponent), extra combat before main phase,
 * repeated attack adds energy and unaffordable attempt cannot add third combat.
 * The current engine offers an impossible Accept prompt; resolve verifies
 * no effect and no hang. No fabricated game state. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasm,data]=process.argv.slice(2);assert(js&&wasm&&data);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(data))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(c,l,extras=[])=>({commander:[c],main_deck:[...extras,...Array(99-extras.length).fill(l)],sideboard:[]});
const ds=[deck('Rograkh, Son of Rohgahh','Mountain',['Lightning Runner']),deck('Isamaru, Hound of Konda','Plains'),deck('Baral, Chief of Compliance','Island'),deck('Yargle, Glutton of Urborg','Swamp')];
const r=e.evaluate_deck_compatibility_js({...ds[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(!r.coverage.unsupported_cards.some(c=>c.name==='Lightning Runner'),JSON.stringify(r.coverage));
const s=()=>e.get_game_state().state, exact=()=>JSON.parse(e.export_game_state_json()).state;
const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};
e.initialize_game({player:ds[0],opponent:ds[1],ai_decks:ds.slice(2),ai_difficulties:['Medium','Medium','Medium']},14,config,{match_type:'Bo1'},4,0);
const first=exact(),light=Object.values(first.objects).find(o=>o.name==='Lightning Runner').id, buddy=Object.values(first.objects).find(o=>o.name===ds[0].commander[0]).id,other=Object.values(first.objects).find(o=>o.name===ds[2].commander[0]).id;
console.log('seeded',first.players[0].hand.includes(light),light,buddy);
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let attacks=0,paid=false,declined=false,lastAttackTurn=null,done=false;
let paidEnergyChecked=false, pendingAttack=false, declinedTurn=null, paidTurn=null, extraSeen=false, repeatInsufficient=false;
let initialEnergy=0, insufficient=0;
for(let i=0;i<2000;i++){
 const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;
 const on=id=>g.objects[id]?.zone==='Battlefield';
 const energy=g.players[0].energy;
 if(i%200===0)console.log('progress',i,g.turn_number,energy);
 if(paid&&!paidEnergyChecked&&q.type==='Priority'&&g.stack.length===0){
   console.log('PAID RESULT',i,energy,g.objects[light]?.tapped,g.objects[buddy]?.tapped,g.phase);
   assert.equal(energy,2,'10 energy minus exactly 8');
   assert.equal(g.objects[light].tapped,false);assert.equal(g.objects[buddy].tapped,false);assert(g.objects[other].tapped,'unrelated tapping status unchanged');
   paidEnergyChecked=true;
 }
 if(paid&&g.turn_number===paidTurn&&g.phase==='PostCombatMain'){
  assert(extraSeen&&repeatInsufficient,'extra combat must precede postcombat main and repeat trigger');assert.equal(energy,4);
  console.log(JSON.stringify({actions:i,insufficientAttempts:3,declinedAtEight:true,paidAtTen:true,paidEnergy:8,ownUntapped:true,opponentUntouched:true,sameTurnExtraCombat:true,repeatedAttackEnergy:4,repeatInsufficient:true}));done=true;break;
 }
 let a;
 if(q.type==='Priority'){
   if(!paid){
     a=legal.find(a=>a.type==='PlayLand');
     if(!a&&p===2)a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===other);
     if(!a&&p===0)a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===buddy)??legal.find(a=>a.type==='CastSpell'&&a.data.object_id===light);
   }
   a??=legal.find(a=>a.type==='PassPriority');
 } else if(q.type==='DeclareAttackers'){
  if(p===0&&q.data.valid_attacker_ids.includes(light)){
   if(paid&&lastAttackTurn===g.turn_number){
     console.log('EXTRA COMBAT',i,g.turn_number,energy,q.data.valid_attacker_ids);
     assert(!extraSeen,'unaffordable repeat payment must not create third combat');
     assert(q.data.valid_attacker_ids.includes(buddy));assert(paidEnergyChecked&&declined&&insufficient===3);
     assert.equal(energy,2);extraSeen=true;attacks++;initialEnergy=energy;
     a={type:'DeclareAttackers',data:{attacks:[light,buddy].map(id=>[id,{type:'Player',data:1}])}};submit(p,a);continue
   }
   attacks++;assert.notEqual(lastAttackTurn,g.turn_number,'no extra combat without payment');lastAttackTurn=g.turn_number;
   assert.equal(energy,(attacks-1)*2);
   if(attacks<=3)insufficient++;
   pendingAttack=true;initialEnergy=energy;
   console.log('ATTACK',i,attacks,lastAttackTurn,energy);
   a={type:'DeclareAttackers',data:{attacks:q.data.valid_attacker_ids.filter(id=>id===light||id===buddy).map(id=>[id,{type:'Player',data:1}])}};
  } else a={type:'DeclareAttackers',data:{attacks:p===2&&q.data.valid_attacker_ids.includes(other)?[[other,{type:'Player',data:3}]]:[]}};
 } else if(q.type==='DeclareBlockers'){
   if(p===1&&attacks&&lastAttackTurn===g.turn_number){
     if(!paid||extraSeen){assert.equal(energy,initialEnergy+2);assert(g.objects[light].tapped);assert(g.objects[buddy].tapped);}
   }
   a={type:'DeclareBlockers',data:{assignments:[]}};
 } else if(legal.some(a=>a.type==='DecideOptionalEffect')){
   console.log('OPTION',i,attacks,energy,JSON.stringify(q),JSON.stringify(legal));
   // The current optional-payment UI offers Accept even with insufficient energy; force the attempt to verify the engine does not pay or execute its children.
   assert.equal(energy,extraSeen?4:attacks*2);
   const yes=attacks<=3||attacks>=5; a=legal.find(a=>a.type==='DecideOptionalEffect'&&a.data.accept===yes);
   if(attacks===4){declined=true;declinedTurn=g.turn_number;}
   if(extraSeen){repeatInsufficient=true;}else if(attacks>=5&&yes){paid=true;paidTurn=g.turn_number;}
 }else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice'){let st=exact();a={type:'SelectCards',data:{cards:q.data.cards.filter(x=>/Island|Plains|Mountain|Swamp/.test(st.objects[x]?.name)).slice(0,q.data.count??(st.players[p].hand.length-7))}}}
 else a=legal[0];
 assert(a,JSON.stringify({q,p,legal}));submit(p,a);
}
assert(done,JSON.stringify({attacks,paid,declined,lastAttackTurn,paidEnergyChecked,insufficient}));
