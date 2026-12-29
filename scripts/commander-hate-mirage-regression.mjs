import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
// Exact packaged engine regression for the restated-target cardinality,
// haste, and delayed exile (CR 608.2c, 603.7, 707.2). Real four-seat games
// submit only legal actions from seeded deck lists.
const [js, wasmPath, dataPath] = process.argv.slice(2);
assert(js && wasmPath && dataPath);
const e=await import(pathToFileURL(resolve(js)).href);
const wasm=await readFile(wasmPath);
await e.default({module_or_path:await WebAssembly.compile(wasm)});
assert(e.load_card_database(await readFile(dataPath))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(name,land)=>({commander:[name],main_deck:Array(99).fill(land),sideboard:[]});
const decks=[
 {commander:['Zurgo Bellstriker'],main_deck:[...Array(65).fill('Mountain'),'Hate Mirage',...Array(33).fill('Snow-Covered Mountain')],sideboard:[]},
 deck('Isamaru, Hound of Konda','Plains'),
 deck('Baral, Chief of Compliance','Island'),
 deck('Rograkh, Son of Rohgahh','Mountain'),
];
const verdict=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(verdict.selected_format_compatible, JSON.stringify(verdict));
assert(!verdict.coverage.unsupported_cards.some(card=>card.name==='Hate Mirage'), JSON.stringify(verdict.coverage));
const s=()=>e.get_game_state().state;
const exact=()=>JSON.parse(e.export_game_state_json()).state;
for(const desired of [2,1,0]){
 e.clear_game_state();
 e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,config,{match_type:'Bo1'},4,0);
 const initial=exact(),id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
 const mirage=id('Hate Mirage'),[own,a,b,c]=decks.map(d=>id(d.commander[0]));
 assert(initial.players[0].hand.includes(mirage),'Hate Mirage in deterministic opening hand');
 function submit(p,action){let r=e.submit_action(p,action);assert.equal(r.status,'applied',JSON.stringify({p,action,r}));}
 for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 let cast=false,selected=[],copied=false,tokenIds=[],done=false;
 for(let n=0;n<1600;n++){
   const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;
   let zone=id=>g.objects[id]?.zone,on=id=>zone(id)==='Battlefield';
   if(cast&&zone(mirage)==='Graveyard'&&!copied){
      const state=exact(),tokens=Object.values(state.objects).filter(o=>o.is_token&&o.controller===0&&o.zone==='Battlefield');
      assert.equal(tokens.length,desired);assert.deepEqual(tokens.map(t=>t.name).sort(),selected.map(id=>g.objects[id].name).sort());
      for(const t of tokens){assert(JSON.stringify(t.keywords).includes('Haste'),'copy gains haste');}
      assert([a,b,c].every(on),'original creatures remain');
      tokenIds=tokens.map(t=>t.id);copied=true;
      if(!desired){done=true;console.log('zero targets created zero tokens',n);break;}
   }
   if(copied&&tokenIds.every(id=>!on(id))){
      assert([a,b,c].every(on),'originals remain after delayed exile');
      assert.equal(g.phase,'End','the copies leave at the beginning of the next end step');
      done=true;console.log('next end step exiled',desired,tokenIds,n);break;
   }
   assert(p!=null);const legal=e.get_legal_actions_for_viewer_js(p).actions;
   let action;
   if(q.type==='Priority'){
      action=legal.find(x=>x.type==='PlayLand');
      if(!action&&!cast)action=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===[own,a,b,c][p]);
      if(!action&&!cast&&p===0&&[a,b,c].every(on)){
        action=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===mirage);
        if(action)cast=true;
      }
      action??=legal.find(x=>x.type==='PassPriority');
   }else if(q.type==='TargetSelection'&&cast){
      if(selected.length<desired){const next=[a,b][selected.length];action=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===next);if(action)selected.push(next);}
      else action=legal.find(x=>x.type==='ChooseTarget'&&x.data.target===null)||legal.find(x=>x.type==='SelectTargets'&&x.data.targets?.length===0);
   }else if(q.type==='DeclareAttackers')action={type:'DeclareAttackers',data:{attacks:[]}};
   else if(q.type==='DeclareBlockers')action={type:'DeclareBlockers',data:{assignments:[]}};
   else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')action={type:'SelectCards',data:{cards:q.data.cards.filter(x=>/(Plains|Island|Mountain)/.test(g.objects[x]?.name)).slice(0,q.data.count)}};
   else action=legal[0];
   assert(action,JSON.stringify({p,q,legal,cast,selected,copied,n}));submit(p,action);
 }
 assert(done,'must resolve and exile correct tokens');
}
e.clear_game_state();
