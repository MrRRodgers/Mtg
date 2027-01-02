/** Real four-seat Commander game. Reins targets one opponent (not self),
 * untaps both creature cohorts, transfers current control in both directions,
 * grants haste only to those creatures, and expires at cleanup. Each side
 * may legally have no creatures. No state injection or mocked effects. */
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
const deck=(c,l,extras=[])=>({commander:[c],main_deck:[...extras,...Array(99-extras.length).fill(l)],sideboard:[]});
const ds=[deck('Baral, Chief of Compliance','Island',['Reins of Power']),deck('Isamaru, Hound of Konda','Plains'),deck('Zurgo Bellstriker','Mountain'),deck('Toski, Bearer of Secrets','Forest')];
const verdict=e.evaluate_deck_compatibility_js({...ds[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(!verdict.coverage.unsupported_cards.some(c=>c.name==='Reins of Power'),JSON.stringify(verdict.coverage));
const s=()=>e.get_game_state().state, exact=()=>JSON.parse(e.export_game_state_json()).state;
const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};
const seed=14;
for(const mode of ['both','opponent-empty','caster-empty']){
 e.clear_game_state();
 e.initialize_game({player:ds[0],opponent:ds[1],ai_decks:ds.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
 const first=exact();const ids=ds.map(d=>Object.values(first.objects).find(o=>o.name===d.commander[0]).id),spell=Object.values(first.objects).find(o=>o.name==='Reins of Power').id;
 assert(first.players[0].hand.includes(spell));
 const present=[mode!=='caster-empty',mode!=='opponent-empty',true,true];
 for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 let cast=false,targeted=false,settled=false,turn=null,done=false,pre=null;
 for(let i=0;i<1800;i++){
   const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;
   const on=id=>g.objects[id]?.zone==='Battlefield';
   if(cast&&!settled&&g.objects[spell]?.zone==='Stack'){
     // Snapshot the payment-settled battlefield before spell resolution.
     pre=exact();
   }
   if(cast&&!settled&&g.stack.length===0&&q.type==='Priority'&&g.objects[spell]?.zone==='Graveyard'){
     assert(targeted);
     assert.equal(g.turn_number,turn);
     for(let j=0;j<4;j++){
       const obj=g.objects[ids[j]];
       if(!present[j]){assert.equal(obj.zone,'Command');continue}
       assert.equal(obj.controller,j===0?1:j===1?0:j,JSON.stringify({mode,j,obj}));
       if(j<2){assert.equal(obj.tapped,false);assert(obj.keywords.includes('Haste'))}
       else{assert(!obj.keywords.includes('Haste'));if(j===2)assert(obj.tapped,'other opponent creature stayed tapped')}
     }
     assert(pre,'capture settled mana payment before spell resolution');
     {
       const before=Object.values(pre.objects).filter(o=>o.zone==='Battlefield'&&!o.card_types.core_types.includes('Creature'));
       for(const o of before){
         assert.equal(g.objects[o.id].controller,o.controller);
         assert.equal(g.objects[o.id].tapped,o.tapped,'noncreature tap status unchanged');
       }
     }
     settled=true;
   }
   if(settled&&g.turn_number!==turn&&q.type==='Priority'){
     for(let j=0;j<4;j++){
       if(!present[j])continue;
       assert.equal(g.objects[ids[j]].controller,j);
       assert(!g.objects[ids[j]].keywords.includes('Haste'));
     }
     console.log(JSON.stringify({seed,mode,actions:i,turn,exactOpponent:true,reciprocal:true,hasteAndUntap:true,unrelatedUnchanged:true,cleanup:true}));done=true;break;
   }
   let a;
   if(q.type==='Priority'){
     if(!cast){
       a=legal.find(a=>a.type==='PlayLand')??(present[p]&&!on(ids[p])?legal.find(a=>a.type==='CastSpell'&&a.data.object_id===ids[p]):null);
       if(!a&&p===0&&present.every((yes,j)=>!yes||on(ids[j]))&&[0,1,2].every(j=>!present[j]||g.objects[ids[j]].tapped)){
         a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===spell);
         if(a){cast=true;turn=g.turn_number}
       }
     }
     a??=legal.find(a=>a.type==='PassPriority');
   }else if(q.type==='TargetSelection'&&cast){
     assert(!targeted,'one and only one opponent target');
     const seats=legal.filter(a=>a.type==='ChooseTarget').map(a=>a.data.target?.Player).sort();
     assert.deepEqual(seats,[1,2,3],'self must not be a legal target');
     a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Player===1);targeted=true;
   }else if(q.type==='DeclareAttackers'){
     a={type:'DeclareAttackers',data:{attacks:(!cast||p===3)&&q.data.valid_attacker_ids.includes(ids[p])?[[ids[p],{type:'Player',data:(p+1)%4}]]:[]}};
   }else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
   else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice'){
     const st=exact();a={type:'SelectCards',data:{cards:q.data.cards.filter(x=>/Island|Plains|Mountain|Forest/.test(st.objects[x]?.name)).slice(0,q.data.count??(st.players[p].hand.length-7))}};
   }else a=legal[0];
   assert(a,JSON.stringify({mode,i,q,p,legal}));submit(p,a);
 }
 assert(done,JSON.stringify({mode,cast,targeted,settled,turn}));
}
e.clear_game_state();
