import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import fs from 'node:fs';
const [js,wasm,dbPath,mode="correct",...cases]=process.argv.slice(2);
const e=await import(pathToFileURL(resolve(js)).href);
e.initSync({module:fs.readFileSync(wasm)});
assert(e.load_card_database(fs.readFileSync(dbPath))>36000);
const cfg={...e.getFormatRegistry().find(x=>x.format==='Commander').default_config,allow_debug_actions:true};
const ds=[['Rograkh, Son of Rohgahh','Mountain'],['Baral, Chief of Compliance','Island'],['Isamaru, Hound of Konda','Plains'],['Hope of Ghirapur','Wastes']].map(([c,l])=>({commander:[c],main_deck:Array(99).fill(l),sideboard:[]}));
const check=e.evaluate_deck_compatibility_js({commander:ds[0].commander,main_deck:['Crimson Honor Guard',...Array(98).fill('Mountain')],sideboard:[],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(check.selected_format_compatible);
assert.equal(check.coverage.unsupported_cards.some(c=>c.name==='Crimson Honor Guard'),mode==='old');
const g=()=>JSON.parse(e.export_game_state_json()).state, act=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,r}));}; const debug=(type,data)=>act(0,{type:'Debug',data:{type,data}});
const legal=p=>e.get_legal_actions_for_viewer_js(p).actions;
function create(name,owner,zone='Battlefield'){const prev=new Set(Object.keys(g().objects));debug('CreateCard',{card_name:name,owner,zone,run_etb:false,nonlegendary:false,creation_kind:'Card',count:1});return Object.values(g().objects).find(o=>!prev.has(String(o.id))).id}
function setup(active, own, other, action){
 e.clear_game_state();
 e.initialize_game({player:ds[0],opponent:ds[1],ai_decks:ds.slice(2)},123,cfg,{match_type:'Bo1'},4,0);
 for(let p=0;p<4;p++)act(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 const cmd=[0,1,2,3].map(p=>Object.values(g().objects).find(x=>x.owner===p&&x.is_commander).id);
 const guard=create('Crimson Honor Guard',0);
 if(own)debug('MoveToZone',{object_id:cmd[active],to_zone:'Battlefield',simulate:true});
 if(other){const owner=(active+1)%4;debug('MoveToZone',{object_id:cmd[owner],to_zone:'Battlefield',simulate:true});debug('SetController',{object_id:cmd[owner],controller:active})}
 // A creature with the same name as a commander is not actually a commander.
 if(!own)create(ds[active].commander[0],active);
 let ray,bolt;
 if(action==='gain') {
  const owner=(active+1)%4;debug('MoveToZone',{object_id:cmd[owner],to_zone:'Battlefield',simulate:true});
  ray=create('Ray of Command',active,'Hand');for(let i=0;i<5;i++)create('Island',active);
 } 
 if(action==='lose'){bolt=create('Lightning Bolt',0,'Hand');create('Mountain',0);}
 debug('SetPhase',{phase:'PostCombatMain',active_player:active});
 for(let i=0;i<4;i++)act(g().waiting_for.data.player,{type:'PassPriority'});
 let s=g();assert.equal(s.phase,'End');assert(s.stack.some(x=>x.source_id===guard),'guard must always trigger');console.log('trigger',active,own,other,action,s.waiting_for,s.stack.map(x=>x.source_id));
 if(action==='gain'){
  const saved=e.export_game_state_json(); e.restore_game_state(saved); e.resume_restored_game_state();
  assert(g().stack.some(x=>x.source_id===guard),'saved trigger intact');
  const r=legal(active).find(a=>a.type==='CastSpell'&&a.data.object_id===ray);assert(r);act(active,r);while(g().waiting_for.type==='TargetSelection')act(active,{type:'ChooseTarget',data:{target:{Object:cmd[(active+1)%4]}}});
  for(let n=0;n<12&&g().stack.length!==1;n++){assert.equal(g().waiting_for.type,'Priority');act(g().waiting_for.data.player,{type:'PassPriority'})}
  assert.equal(g().objects[cmd[(active+1)%4]].controller,active);
 }
 if(action==='lose'){
  for(let n=0;n<4&&g().waiting_for.data.player!==0;n++)act(g().waiting_for.data.player,{type:'PassPriority'});
  const a=legal(0).find(a=>a.type==='CastSpell'&&a.data.object_id===bolt);assert(a);act(0,a);
  while(g().waiting_for.type==='TargetSelection')act(0,{type:'ChooseTarget',data:{target:{Object:cmd[active]}}});
  for(let n=0;n<12&&(g().stack.length!==1||g().waiting_for.type==='CommanderZoneChoice');n++){
   const q=g().waiting_for; if(q.type==='CommanderZoneChoice')act(q.data.player,legal(q.data.player)[0]);else {assert.equal(q.type,'Priority');act(q.data.player,{type:'PassPriority'})}
  }
  assert.equal(g().objects[cmd[active]].zone==='Battlefield',false);
 }
 const life=g().players.map(p=>p.life);
 for(let n=0;n<12&&g().stack.some(x=>x.source_id===guard);n++){act(g().waiting_for.data.player,{type:'PassPriority'})}
 let end=g();const expected=life.map((l,p)=>p===active&& !((own&&action!=='lose')||other||action==='gain')?l-4:l);
 console.log('result',active,own,other,action,life,end.players.map(p=>p.life),expected);assert.deepEqual(end.players.map(p=>p.life),expected);
}
const selected=cases.length?cases:['no-commander','own-commander','stolen-commander','gain','lose'];
for (const c of selected) {
 if(c==='no-commander'||c==='own-commander')for(let p=0;p<4;p++)setup(p,c==='own-commander',false);
 else if(c==='stolen-commander')setup(1,false,true);
 else if(c==='gain')setup(1,false,false,'gain');
 else if(c==='lose')setup(1,true,false,'lose');
 else assert.fail('Unknown case '+c);
 console.log('CRIMSON_PASS',c);
}
