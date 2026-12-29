import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const [js,wasm,db,mode='patched']=process.argv.slice(2);
const e=await import(pathToFileURL(js));await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36000);
let cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const fetches=['Evolving Wilds','Terramorphic Expanse','Escape Tunnel','Fabled Passage','Prismatic Vista','Flooded Strand','Arid Mesa','Marsh Flats','Windswept Heath','Brokers Hideout','Cabaretti Courtyard','Obscura Storefront','Maestros Theater','Riveteers Overlook','Esper Panorama','Bant Panorama','Naya Panorama','Myriad Landscape'];
const cheap=['Sol Ring','Ornithopter','Memnite','Ragavan, Nimble Pilferer','Monastery Swiftspear','Goblin Guide','Goblin Bushwhacker','Fanatical Firebrand','Frenzied Goblin','Goblin Javelineer','Skirk Prospector','Solemn Simulacrum','Iron Myr','Foundry Street Denizen','Reckless Lackey'];
const decks=[
{commander:['Arcades, the Strategist'],main_deck:['Endless Detour',...Array(33).fill('Forest'),...Array(33).fill('Plains'),...Array(32).fill('Island')],sideboard:[]},
{commander:['Zurgo Bellstriker'],main_deck:['Lightning Bolt',...cheap,...Array(98-cheap.length).fill('Mountain')],sideboard:[]},
{commander:['Isamaru, Hound of Konda'],main_deck:[...fetches,...Array(99-fetches.length).fill('Plains')],sideboard:[]},
{commander:['Llanowar Elves'],main_deck:Array(99).fill('Forest'),sideboard:[]}
];
// fourth needs legendary
decks[3].commander=['Yoshimaru, Ever Faithful'];decks[3].main_deck=Array(99).fill('Plains');
let exact=()=>JSON.parse(e.export_game_state_json()).state,s=()=>e.get_game_state().state;
function submit(p,a){let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,r:r.status}));}
let seed=593;
const red = mode === 'baseline';
const report=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(report.selected_format_compatible,JSON.stringify(report));
assert.equal(report.coverage.unsupported_cards.some(x=>x.name==='Endless Detour'),red,JSON.stringify(report.coverage));
for(let branch of (red?['spell']:['spell','permanent','graveyard'])){
 e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,cfg,{match_type:'Bo1'},4,0);
 let g=exact(),id=(name)=>Object.values(g.objects).find(o=>o.name===name).id, detour=id('Endless Detour'),bolt=id('Lightning Bolt'),shock=id('Lightning Bolt'),zurgo=id('Zurgo Bellstriker'),isamaru=id('Isamaru, Hound of Konda');
 console.log('opening',g.players.map(p=>p.hand.map(id=>[id,g.objects[id].name])));
 for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 let first=false, second=false, cast=false, target=false, chosen=false, actions=0, victim=branch==='spell'?bolt:null,grave=null,noncommander=null;
 for(;actions<2000;actions++){
  let st=s(),q=st.waiting_for;if(actions%100===0)console.log('progress',actions,st.turn,st.objects[bolt]?.zone,st.objects[zurgo]?.zone,st.objects[isamaru]?.zone,grave,second,cast);let p=q.data?.player??q.data?.pending?.[0]?.player;assert(p!=null,JSON.stringify(q));let legal=e.get_legal_actions_for_viewer_js(p).actions,a;
  if(chosen && st.stack.length===0&&q.type==='Priority')break;
  if(q.type==='Priority'){
   let source=Object.values(st.objects).filter(o=>o.controller===0&&o.zone==='Battlefield'&&!o.tapped).map(o=>o.name);
   let ready=['Forest','Plains','Island'].every(x=>source.includes(x));
   if(!cast&&p===2&&!grave){let x=exact();a=legal.find(a=>a.type==='PlayLand'&&fetches.includes(x.objects[a.data.object_id]?.name));} if(!cast&&!a)a=legal.find(x=>x.type==='PlayLand');
   if(!grave){let f=Object.values(st.objects).find(o=>o.owner===2&&o.zone==='Graveyard'&&fetches.includes(o.name));if(f){grave=f.id;if(victim===null)victim=grave;}} if(!a&&p===2&&!grave){let f=Object.values(st.objects).filter(o=>o.controller===2&&o.zone==='Battlefield'&&fetches.includes(o.name));a=legal.find(x=>x.type==='ActivateAbility'&&f.some(o=>o.id===x.data.source_id));if(a){grave=a.data.source_id;if(victim===null)victim=grave;}}
   if(!a&&p===1&&!noncommander){let ex=exact();a=legal.find(x=>x.type==='CastSpell'&&cheap.includes(ex.objects[x.data.object_id]?.name));if(a)noncommander=a.data.object_id;} if(!a&&p===1&&st.objects[zurgo].zone==='Command')a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===zurgo);
   if(!a&&p===2&&st.objects[isamaru].zone==='Command')a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===isamaru);
   if(!a&&p===1&&ready&&grave&&noncommander&&st.objects[noncommander]?.zone==='Battlefield'&&st.objects[grave]?.zone==='Graveyard'&&st.objects[zurgo].zone==='Battlefield'&&st.objects[isamaru].zone==='Battlefield'&&!second){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===shock);if(a)second=true;}
   if(!a&&p===0&&second&&!cast&&st.stack.some(x=>x.id===shock)){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===detour);if(a)cast=true;else if(red){console.log(JSON.stringify({baseline:true,detourCastUnavailable:true,actions,targetsExpected:[shock,noncommander,zurgo,isamaru,grave]}));process.exit(0);}}
   a??=legal.find(x=>x.type==='PassPriority');
  }else if(q.type==='TargetSelection'){
    let ids=legal.filter(x=>x.type==='ChooseTarget').map(x=>x.data.target?.Object);
    if(cast&&p===0){if(red){assert(!ids.includes(shock)||!ids.includes(noncommander),JSON.stringify(ids));console.log(JSON.stringify({baseline:true,targetPool:ids,missingStack:!ids.includes(shock),missingPermanent:!ids.includes(noncommander),actions}));process.exit(0);}if(branch==='permanent')victim=noncommander;assert(ids.includes(noncommander));console.log(branch,'targets',ids);assert(ids.includes(shock)&&ids.includes(zurgo)&&ids.includes(grave)&&ids.includes(isamaru));assert(!ids.some(id=>['Forest','Island','Plains','Mountain'].includes(st.objects[id]?.name)));target=true;a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===victim);}
    else a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Player===3);
  }else if(q.type==='TopOrBottomChoice'){
    assert.equal(p,branch==='graveyard'?2:1);assert.equal(q.data.object_id,victim);chosen=true;a={type:'ChooseTopOrBottom',data:{top:branch!=='permanent'}};
  }else if(q.type==='SearchLibraryChoice'||q.type==='EffectZoneChoice'){a=legal.find(x=>x.type==='SelectCards'&&x.data.cards.length>0)??legal[0];}
  else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
  else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
  else if(q.type==='CommanderZoneChoice')a=legal.find(x=>x.type==='DecideOptionalEffect'&&x.data.accept===false);
  else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>['Forest','Island','Plains','Mountain'].includes(st.objects[id]?.name)).slice(0,q.data.count)}};
  else a=legal[0];assert(a,JSON.stringify({branch,q,cast,second,actions}));submit(p,a);
 }
 assert(chosen&&target&&cast&&actions<2000,JSON.stringify({branch,chosen,target,cast,first,second,actions}));let final=exact(),library=final.players[branch==='graveyard'?2:1].library;assert.equal(final.objects[victim].zone,'Library');assert.equal(branch==='permanent'?library.at(-1):library[0],victim);
 console.log({branch,actions,ownerChoice:chosen,zone:final.objects[victim].zone,top:library[0],bottom:library.at(-1)});
}
