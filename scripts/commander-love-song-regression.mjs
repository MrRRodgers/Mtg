/** Four legal Commander decks in the exact packaged WASM. Drive only legal
 * game actions for all three Read Ahead starts, later chapters, and restoration
 * of the real bounded chapter choice. No fabricated state. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasm,data]=process.argv.slice(2); assert(js&&wasm&&data);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(data))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(commander,land,extra=[])=>({commander:[commander],main_deck:[...extra,...Array(99-extra.length).fill(land)],sideboard:[]});
const decks=[deck('Isamaru, Hound of Konda','Plains',['Love Song of Night and Day','Memnite']),deck('Yoshimaru, Ever Faithful','Plains'),deck('Rograkh, Son of Rohgahh','Mountain'),deck('Skrelv, Defector Mite','Plains')];
for(const d of decks){
 const v=e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
 assert.equal(v.selected_format_compatible,true);
 if(d===decks[0])assert.equal(v.coverage.supported_unique,v.coverage.total_unique,JSON.stringify(v.coverage));
}
const seed=199;
const s=()=>e.get_game_state().state;
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const submit=(actor,action)=>{const r=e.submit_action(actor,action);assert.equal(r.status,'applied',JSON.stringify({actor,action,status:r.status,result:r}));};
const hand=x=>x.players.map(p=>p.hand.length);
const count=(o,kind)=>o?.counters?.[kind]??0;
for(const start of [1,2,3]){
 e.clear_game_state();
 const initResult=e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
 const initial=exact();
 const id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
 const saga=id('Love Song of Night and Day'),own=id('Isamaru, Hound of Konda'),mem=id('Memnite'),opponent=id('Yoshimaru, Ever Faithful'),decoy=id('Rograkh, Son of Rohgahh');
 assert(initial.players[0].hand.includes(saga)&&initial.players[0].hand.includes(mem),'seed must offer card and decoy');
 for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 let cast=false,chosen=false,restored=false,drawTarget=false,targets=[],chapters=[],actions=0,choiceHands,checkedInitial=false,aiChoice=false;
 for(;actions<1500;actions++){
   const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
   assert(actor!=null,JSON.stringify(q));
   const board=id=>g.objects[id]?.zone==='Battlefield';
   const birds=Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.name==='Bird'&&o.controller===0);
   const isSettled=chosen&&g.stack.length===0&&q.type==='Priority';
   if(isSettled&&!checkedInitial){
     checkedInitial=true;
     const x=exact(),after=hand(x);
     assert.deepEqual(after,choiceHands.map((n,i)=>n+(start===1&&(i===0||i===3)?2:0)),'only controller and selected opponent draw during chapter I');
     assert.equal(birds.length,start===2?1:0,'skipped chapters did not make a Bird');
     if(start<3)assert.equal(count(x.objects[saga],'lore'),start);
   }
   if(birds.length&&!chapters.includes(2)){
     assert.equal(birds.length,1);
     const b=birds[0];assert.equal(b.power,1);assert.equal(b.toughness,1);
     assert(b.keywords.includes('Flying'));assert(b.card_types.subtypes.includes('Bird'));
     assert.deepEqual(b.color??b.colors,['White']);
     chapters.push(2);
   }
   if(chosen&&isSettled&&g.objects[saga].zone==='Graveyard'){
     assert.equal(count(g.objects[own],'P1P1'),1,'selected own creature counter');
     assert.equal(count(g.objects[opponent],'P1P1'),1,'selected opponent creature counter');
     assert.equal(count(g.objects[decoy],'P1P1'),0,'unselected creature unaffected');
     assert.equal(count(g.objects[mem],'P1P1'),0,'unselected own creature unaffected');
     assert.equal(birds.length,start===3?0:1);
     assert.equal(drawTarget,start===1);
     assert.deepEqual(targets,[own,opponent]);
     assert(restored&&aiChoice&&checkedInitial);
     console.log(JSON.stringify({start,actions,drawTarget,targets,bird:birds.length,finalSaga:g.objects[saga].zone,restored,aiChoice}));
     break;
   }
   const legal=e.get_legal_actions_for_viewer_js(actor).actions;
   let a;
   if(q.type==='Priority'){
     if(g.active_player===actor){
       a=legal.find(a=>a.type==='PlayLand');
       if(!a&&actor===0){
         a=legal.find(a=>a.type==='CastSpell'&&[own,mem].includes(a.data.object_id)&&!board(a.data.object_id));
         if(!a&&!cast&&board(own)&&board(mem)&&board(opponent)&&board(decoy)){
           a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===saga);
           if(a){cast=true;console.log('cast saga',start,g.turn_number);}
         }
       } else if(!a&&actor!==0) a=legal.find(a=>a.type==='CastSpell');
     }
     a??=legal.find(a=>a.type==='PassPriority');
   }else if(q.type==='NamedChoice'&&actor===0&&cast&&!chosen){
     assert.deepEqual(q.data.options,['1','2','3']);
     assert.equal(exact().objects[saga].zone,'Stack','read-ahead choice must occur before actual battlefield entry');
     assert.equal(q.data.source?.binding,'PendingEntry','choice must own the pending entry rather than a post-entry continuation');
     assert.equal(count(g.objects[saga],'lore'),0,'no pre-entry counters published');
     choiceHands=hand(exact());
     const saved=e.export_game_state_json();
     e.restore_game_state(saved);
     e.resume_restored_game_state();
     assert.equal(s().waiting_for.type,'NamedChoice');
     assert.deepEqual(s().waiting_for.data.options,['1','2','3']);
     assert.equal(s().waiting_for.data.source?.binding,'PendingEntry');
     assert.equal(exact().objects[saga].zone,'Stack');
     restored=true;
     const proposal=e.get_ai_action_proposal('Medium',0);
     assert(proposal&&proposal.action?.type==='ChooseOption'&&['1','2','3'].includes(proposal.action.data.choice),JSON.stringify(proposal));
     aiChoice=true;
     a={type:'ChooseOption',data:{choice:String(start)}};chosen=true;
   }else if(q.type==='TriggerTargetSelection'&&actor===0&&q.data.source_id===saga){
     const available=q.data.selection.current_legal_targets;
     assert.equal(g.objects[saga].zone,'Battlefield');
     assert.equal(count(g.objects[saga],'lore'),q.data.description==='Chapter 1'?1:3);
     console.log('target prompt',start,q.data.description,JSON.stringify(available));
     if(q.data.description==='Chapter 1'){
       assert.deepEqual(available.map(x=>x.Player).sort(),[1,2,3]);
       a=legal.find(a=>a.type==='ChooseTarget'&&a.data?.target?.Player===3);
       drawTarget=true;
     }else{
       assert.equal(q.data.description,'Chapter 3');
       const target=targets.length===0?own:opponent;
       if(targets.length) assert(!available.some(x=>x.Object===own),'second target must be distinct');
       a=legal.find(a=>a.type==='ChooseTarget'&&a.data?.target?.Object===target);
       targets.push(target);
     }
   }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
   else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
   else if(q.type==='DiscardToHandSize'){
     const x=exact();a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>['Plains','Mountain'].includes(x.objects[id].name)).slice(0,q.data.count??(x.players[actor].hand.length-7))}};
   }else a=legal.find(a=>['ChooseTarget','SelectCards','ChooseReplacement','OrderTriggers','ChooseCommanderZone'].includes(a.type))??legal[0];
   assert(a,JSON.stringify({q,legal})); submit(actor,a);
 }
 assert(actions<1500,'did not complete all chapters in real match');
}
e.clear_game_state();
