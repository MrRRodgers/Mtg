/** Reveal result is a single referent; independent creature/land tests (Dryad Arbor). */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasm,db]=process.argv.slice(2);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(cmd,cards,land)=>({commander:[cmd],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const cards=['Druidic Satchel',...Array(13).fill('Swamp'),'Vampiric Tutor',...Array(10).fill('Snow-Covered Swamp'),'Demonic Consultation',...Array(7).fill('Forest'),'Llanowar Elves','Dryad Arbor','Dark Ritual',...Array(63).fill('Snow-Covered Forest')];assert.equal(cards.length,99);
const decks=[deck('Glissa, the Traitor',cards,'Swamp'),deck('Isamaru, Hound of Konda',[],'Plains'),deck('Kytheon, Hero of Akros',[],'Plains'),deck('Yargle, Glutton of Urborg',[],'Swamp')];
const coverage=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(coverage.selected_format_compatible);assert(!coverage.coverage.unsupported_cards.some(c=>c.name==='Druidic Satchel'),JSON.stringify(coverage.coverage));
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,cfg,{match_type:'Bo1'},4,0);
const s=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;
const initial=exact(),names=Object.fromEntries(Object.values(initial.objects).map(o=>[o.id,o.name])),id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
const satchel=id('Druidic Satchel'),tutor=id('Vampiric Tutor'),consult=id('Demonic Consultation'),creature=id('Llanowar Elves'),both=id('Dryad Arbor'),other=id('Dark Ritual');
console.log('opening',initial.players[0].hand.map(i=>names[i]),'library targets', [creature,both,other].map(i=>initial.objects[i].zone));
assert(initial.players[0].hand.includes(satchel)&&initial.players[0].hand.includes(tutor)&&initial.players[0].hand.includes(consult));
assert([creature,both,other].every(i=>initial.players[0].library.includes(i)));
const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
function common(g,q,p,legal){
 if(q.type==='DeclareAttackers')return {type:'DeclareAttackers',data:{attacks:[]}};
 if(q.type==='DeclareBlockers')return {type:'DeclareBlockers',data:{assignments:[]}};
 if(q.type==='DiscardToHandSize')return {type:'SelectCards',data:{cards:q.data.cards.filter(i=>['Plains','Swamp','Snow-Covered Swamp','Forest','Snow-Covered Forest'].includes(names[i])).slice(0,q.data.count)}};
 return legal[0];
}
let save,actions=0;
for(;actions<900;actions++){
 const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;
 let a;
 if(q.type==='Priority'){
  if(p===0&&g.active_player===0&&g.stack.length===0&&g.objects[satchel].zone==='Battlefield'&&Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===0&&['Swamp','Snow-Covered Swamp','Forest','Snow-Covered Forest'].includes(o.name)&&!o.tapped).length>=3){save=e.export_game_state_json();break;}
  a=legal.find(x=>x.type==='PlayLand'&&['Plains','Swamp','Snow-Covered Swamp','Forest','Snow-Covered Forest'].includes(names[x.data.object_id]));
  if(!a&&p===0&&g.stack.length===0)a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===satchel);
  a??=legal.find(x=>x.type==='PassPriority');
 } else a=common(g,q,p,legal);
 assert(a,JSON.stringify({q,p,actions,legal}));submit(p,a);
}
assert(save,'setup satchel plus tutor mana');const snap=exact();assert([creature,both,other].every(i=>snap.players[0].library.includes(i)));
const land=snap.players[0].library.find(i=>names[i]==='Swamp');
for(const [branch,want,tokenExpected,landExpected,lifeExpected] of [['creature',creature,1,false,38],['land',land,0,true,38],['both',both,1,true,38],['other',other,0,false,40],['empty',null,0,false,40]]){
 e.restore_game_state(save);e.resume_restored_game_state();
 let cast=false,chosen=false,activated=false,done=false;
 for(let i=0;i<120;i++){
  const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;
  let a;
  if(q.type==='Priority'){
   if(activated&&g.stack.length===0){
    const state=exact(), tokens=Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===0&&o.name==='Saproling');
    console.log('result',branch,{top:state.players[0].library[0],want,zone:state.objects[want]?.zone,tokens:tokens.length,life:state.players[0].life});
    assert.equal(tokens.length,tokenExpected);assert.equal(state.players[0].life,lifeExpected);
    if(branch==='empty')assert.equal(state.players[0].library.length,0);
    else{
     assert.equal(state.objects[want].zone,landExpected?'Battlefield':'Library');
     if(!landExpected)assert.equal(state.players[0].library[0],want);
     if(landExpected){assert.equal(state.objects[want].controller,0);assert.equal(state.objects[want].tapped,false);}
    }
    if(tokenExpected){const t=state.objects[tokens[0].id];assert.equal(tokens[0].power,1);assert.equal(tokens[0].toughness,1);assert.deepEqual(t.card_types.core_types,['Creature']);assert(t.card_types.subtypes.includes('Saproling'));assert.deepEqual(t.color,['Green']);assert.equal(t.owner,0);}
    assert.equal(state.players[0].lands_played_this_turn,snap.players[0].lands_played_this_turn,'putting a land onto battlefield does not consume a land play');
    done=true;break;
   }
   if(!cast&&p===0){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===(branch==='empty'?consult:tutor));if(a)cast=true;}
   if(!a&&p===0&&chosen&&g.stack.length===0){if(branch==='empty')assert.equal(exact().players[0].library.length,0);else assert.equal(exact().players[0].library[0],want);a=legal.find(x=>x.type==='ActivateAbility'&&x.data.source_id===satchel);if(a)activated=true;}
   a??=legal.find(x=>x.type==='PassPriority');
  }else if(q.type==='SearchChoice'||q.type==='SearchLibraryChoice'||q.type==='ChooseFromZoneChoice'){
   assert.equal(p,0);assert(q.data.cards.includes(want));a={type:'SelectCards',data:{cards:[want]}};chosen=true;
  }else if(q.type==='NamedChoice'){
   console.log('named',q.type,JSON.stringify(q.data).slice(0,100),legal.length);assert.equal(branch,'empty');a=legal.find(x=>x.type==='ChooseOption'&&String(x.data.choice).toLowerCase()==='mountain')??{type:'ChooseOption',data:{choice:'Mountain'}};chosen=true;
  }else a=common(g,q,p,legal);
  assert(a,JSON.stringify({q,p,legal,branch}));submit(p,a);
 }
 assert(done,branch);
}
console.log('PASS',actions);e.clear_game_state();
