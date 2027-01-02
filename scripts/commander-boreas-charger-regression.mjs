/** CR 608.2d, 609.3, 701.23: Boreas Charger real four-seat games, no altered state. */
import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const [js,wasm,db]=process.argv.slice(2);assert(js&&wasm&&db);const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const decks=[{commander:['Isamaru, Hound of Konda'],main_deck:[...Array(65).fill('Plains'),'Boreas Charger',...Array(28).fill('Snow-Covered Plains'),'Idyllic Grange',...Array(4).fill('Wastes')],sideboard:[]},{commander:['Yahenni, Undying Partisan'],main_deck:['Murder',...Array(14).fill('Swamp'),...Array(84).fill('Snow-Covered Swamp')],sideboard:[]},{commander:['Skrelv, Defector Mite'],main_deck:Array(99).fill('Plains'),sideboard:[]},{commander:['Zurgo Bellstriker'],main_deck:Array(99).fill('Mountain'),sideboard:[]}];for(const [i,d] of decks.entries()){const c=e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(c.selected_format_compatible,JSON.stringify(c));if(i===0)assert(!c.coverage.unsupported_cards.some(c=>c.name==='Boreas Charger'),JSON.stringify(c.coverage));}
const state=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;const submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};
const lands=g=>[0,1,2,3].map(p=>g.battlefield.filter(i=>g.objects[i].controller===p&&g.objects[i].card_types.core_types.includes('Land')).length);
for(const branch of ['positive','noneQualify']){
 e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,cfg,{match_type:'Bo1'},4,0);const start=exact(),id=n=>Object.values(start.objects).find(o=>o.name===n).id,charger=id('Boreas Charger'),murder=id('Murder'),grange=id('Idyllic Grange');assert(start.players[0].hand.includes(charger));assert(start.players[1].hand.includes(murder));for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 let before,cast=false,killed=false,chosen=false,selection=[],expected=0,finished=false,actions=0;const caps=branch==='positive'?[3,6,5,2]:[3,3,3,2];
 for(;actions<1700;actions++){
  const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions,ls=lands(g);let a;
  if(killed&&g.objects[charger].zone==='Graveyard'&&g.stack.length===0&&q.type==='Priority'){
    const after=exact(),afterLs=lands(g);console.log(branch,'resolution done',JSON.stringify({before:before.ls,after:afterLs,selection,expected}));assert.deepEqual(afterLs.slice(1),before.ls.slice(1));assert.equal(afterLs[0],before.ls[0]+(branch==='positive'?1:0));
    if(branch==='positive'){assert(chosen&&expected>0&&selection.length===expected);assert.equal(g.objects[selection[0]].zone,'Battlefield');assert(g.objects[selection[0]].tapped);assert.equal(after.players[0].hand.length,before.hand.length+expected-1);assert(selection.slice(1).every(i=>after.players[0].hand.includes(i)));}else{assert(!chosen&&!selection.length);assert.deepEqual(after.players[0].hand,before.hand);}
    const remaining=before.library.filter(i=>!selection.includes(i));assert.deepEqual([...after.players[0].library].sort((a,b)=>a-b),[...remaining].sort((a,b)=>a-b));assert.notDeepEqual(after.players[0].library,remaining,'library must shuffle even when nobody qualifies');finished=true;break;
  }
  if(actions%100===0)console.log(branch,actions,g.turn_number,ls);
  if(q.type==='Priority'){
   if(ls[p]<caps[p])a=legal.find(a=>a.type==='PlayLand');
   if(!a&&p===0&&!cast){a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===charger);if(a)cast=true;}
   if(!a&&p===1&&cast&&!killed&&g.objects[charger].zone==='Battlefield'&&ls.every((v,i)=>v===caps[i])){a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===murder);if(a){const x=exact();before={ls:[...ls],library:[...x.players[0].library],hand:[...x.players[0].hand]};killed=true;}}
   a??=legal.find(a=>a.type==='PassPriority');
  }else if(q.type==='TargetSelection'&&killed)a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===charger);
  else if(q.type==='NamedChoice'){
   assert(branch==='positive'&&!chosen&&p===0);const valid=ls.map((l,i)=>[i,l]).filter(([i,l])=>i!==0&&l>ls[0]).map(([i])=>String(i));const offers=legal.filter(a=>a.type==='ChooseOption').map(a=>a.data.choice);console.log('opponent options',offers,ls);assert.deepEqual([...offers].sort(),valid.sort());const other=2;expected=ls[other]-ls[0];a=legal.find(a=>a.type==='ChooseOption'&&a.data.choice===String(other));assert(a);chosen=true;
  }else if(q.type==='SearchChoice'){
    console.log(branch,'search',q.data.count,q.data.cards.length,JSON.stringify(q.data.split));assert(p===0);if(branch==='noneQualify'){assert.equal(q.data.count,0);a={type:'SelectCards',data:{cards:[]}};}else{assert(chosen);assert.equal(q.data.count,expected);assert(q.data.reveal);assert.deepEqual(q.data.split,{primary_destination:'Battlefield',primary_count:1,primary_enter_tapped:true,rest_destination:'Hand'});const x=exact();assert(q.data.cards.every(i=>x.objects[i].card_types.subtypes.includes('Plains')));assert(q.data.cards.includes(grange),'nonbasic Plains must be eligible');selection=[grange,...q.data.cards.filter(i=>i!==grange).slice(0,expected-1)];a={type:'SelectCards',data:{cards:selection}};}
  }else if(q.type==='SearchPartitionChoice'){assert(branch==='positive'&&p===0&&expected>1);assert.equal(q.data.primary_count,1);assert.deepEqual([...q.data.cards].sort((a,b)=>a-b),[...selection].sort((a,b)=>a-b));a={type:'SelectCards',data:{cards:[selection[0]]}};
  }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
  else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice'){const x=exact();a={type:'SelectCards',data:{cards:q.data.cards.filter(i=>['Plains','Swamp','Mountain','Snow-Covered Plains','Snow-Covered Swamp','Wastes'].includes(x.objects[i].name)).slice(0,q.data.count)}};}
  else a=legal[0];assert(a,JSON.stringify({branch,q,p,actions}));submit(p,a);
 }
 assert(finished&&cast&&killed&&actions<1700,JSON.stringify({branch,actions,cast,killed,chosen,selection,expected}));console.log(JSON.stringify({branch,actions,chosen,selection,expected,finished}));
}
