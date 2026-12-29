/** CR 115.1d, 400.7, 607.2a: actual four-seat Commander match; branches restore an unedited legal save. */
import assert from 'node:assert/strict';import {readFile,writeFile} from 'node:fs/promises';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const [js,wasm,db]=process.argv.slice(2);assert(js&&wasm&&db);const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const decks=[{commander:['Giada, Font of Hope'],main_deck:['Sol Ring',...Array(64).fill('Plains'),'Angel of Serenity',...Array(33).fill('Snow-Covered Plains')],sideboard:[]},{commander:['Yahenni, Undying Partisan'],main_deck:['Viscera Seer',...Array(14).fill('Swamp'),'Murder',...Array(83).fill('Snow-Covered Swamp')],sideboard:[]},{commander:['Skrelv, Defector Mite'],main_deck:[...Array(70).fill('Plains'),'Ornithopter',...Array(28).fill('Snow-Covered Plains')],sideboard:[]},{commander:['Zurgo Bellstriker'],main_deck:Array(99).fill('Mountain'),sideboard:[]}];
for(const [i,d] of decks.entries()){const c=e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(c.selected_format_compatible,JSON.stringify(c));if(i===0)assert(!c.coverage.unsupported_cards.some(c=>c.name==='Angel of Serenity'),JSON.stringify(c.coverage));}
e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,cfg,{match_type:'Bo1'},4,0);const state=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;const initial=exact(),id=n=>Object.values(initial.objects).find(o=>o.name===n).id;const angel=id('Angel of Serenity'),sol=id('Sol Ring'),giada=id('Giada, Font of Hope'),seer=id('Viscera Seer'),murder=id('Murder'),orn=id('Ornithopter'),skrelv=id('Skrelv, Defector Mite');for(const [p,i] of [[0,angel],[0,sol],[1,seer],[1,murder],[2,orn]])assert(initial.players[p].hand.includes(i),JSON.stringify({p,i,name:initial.objects[i].name}));
function submit(p,a){const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));}
function common(g,q,p,legal){if(q.type==='DeclareAttackers')return {type:'DeclareAttackers',data:{attacks:[]}};if(q.type==='DeclareBlockers')return {type:'DeclareBlockers',data:{assignments:[]}};if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice'){const z=exact();return {type:'SelectCards',data:{cards:q.data.cards.filter(id=>['Plains','Swamp','Mountain','Snow-Covered Plains','Snow-Covered Swamp'].includes(z.objects[id]?.name)).slice(0,q.data.count)}};}return legal[0];}
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let actions=0,angelCast=false,seerSac=false,save;
for(;actions<1000;actions++){
 const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
 if(q.type==='TriggerTargetSelection'&&q.data.source_id===angel){save=e.export_game_state_json();console.log('reached exact target choice',actions,g.turn_number,JSON.stringify(q.data.selection));break;}
 if(actions%100===0)console.log('setup',actions,g.turn_number,[angel,sol,giada,seer,orn].map(i=>[g.objects[i]?.name,g.objects[i]?.zone]));
 if(q.type==='Priority'){
  a=legal.find(a=>a.type==='PlayLand');if(!a){const wanted=p===0?[sol,giada]:p===1?[seer]:p===2?[orn]:[];a=legal.find(a=>a.type==='CastSpell'&&wanted.includes(a.data.object_id)&&g.objects[a.data.object_id].zone!=='Battlefield');}
  if(!a&&p===1&&!seerSac&&g.objects[seer].zone==='Battlefield'){a=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===seer);if(a)seerSac=true;}
  if(!a&&p===0&&!angelCast&&g.objects[seer].zone==='Graveyard'&&g.objects[orn].zone==='Battlefield'){
    a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===angel);if(a)angelCast=true;
  }
  a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='PayCost'&&seerSac){assert(q.data.choices.includes(seer));a={type:'SelectCards',data:{cards:[seer]}};}
 else a=common(g,q,p,legal);assert(a,JSON.stringify({q,p,actions}));submit(p,a);
}
assert(save&&angelCast&&seerSac,'fixture reached genuine mixed-zone target selection');
for(const branch of ['normal','decline','earlySourceDies','targetDies']){
 e.restore_game_state(save);e.resume_restored_game_state();let selected=[],choice=false,usedMurder=false,returned=false,exiled=false,steps=0;
 for(;steps<300;steps++){
  const g=state(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;let a;
  const zone=id=>g.objects[id]?.zone;
  if(choice&&branch==='decline'&&g.stack.length===0){assert.equal(zone(seer),'Graveyard');assert.equal(zone(orn),'Battlefield');assert(!exact().exile_links.some(x=>x.source_id===angel));break;}
  if(choice&&!exiled&&zone(seer)==='Exile'&&zone(orn)==='Exile'){exiled=true;const links=exact().exile_links.filter(x=>x.source_id===angel);console.log(branch,'exile links',JSON.stringify(links));assert.deepEqual(links.map(x=>x.exiled_id).sort((a,b)=>a-b),branch==='earlySourceDies'?[]:[seer,orn].sort((a,b)=>a-b));}
  if(branch==='normal'&&exiled&&usedMurder&&zone(angel)==='Graveyard'&&g.stack.length===0){assert.equal(zone(seer),'Hand');assert.equal(zone(orn),'Hand');assert(exact().players[1].hand.includes(seer));assert(exact().players[2].hand.includes(orn));returned=true;break;}
  if(branch==='targetDies'&&choice&&g.stack.length===0){assert.equal(zone(angel),'Battlefield');assert.equal(zone(seer),'Exile');assert.equal(zone(orn),'Graveyard','the old battlefield target cannot be reidentified in the graveyard');const linked=exact().exile_links.filter(x=>x.source_id===angel);assert.deepEqual(linked.map(x=>x.exiled_id),[seer]);exiled=true;break;}
  if(branch==='earlySourceDies'&&exiled&&g.stack.length===0){assert.equal(zone(angel),'Graveyard');assert.equal(zone(seer),'Exile');assert.equal(zone(orn),'Exile');break;}
  if(q.type==='TriggerTargetSelection'&&q.data.source_id===angel){
    assert.equal(p,0);const choices=legal.filter(a=>a.type==='ChooseTarget');const offers=choices.map(a=>a.data.target?.Object).filter(Number.isInteger);console.log(branch,'slot',q.data.selection.current_slot,offers);
    if(!selected.length){assert(offers.includes(seer)&&offers.includes(orn));assert(!offers.includes(angel)&&!offers.includes(sol)&&!offers.includes(murder));}
    assert(!selected.filter(Number.isInteger).some(id=>offers.includes(id)),'prior targets cannot be selected again');
    const pick=[seer,orn,null][selected.length];selected.push(pick);a=choices.find(a=>pick===null?a.data.target===null:a.data.target?.Object===pick);
  }else if(q.type==='OptionalEffectChoice'&&p===0){assert(!choice);choice=true;a={type:'DecideOptionalEffect',data:{accept:branch!=='decline'}};}
  else if(q.type==='Priority'){
    if(p===1&&!usedMurder&&((branch==='normal'&&exiled)||(['earlySourceDies','targetDies'].includes(branch)&&selected.length===3&&!choice&&zone(angel)==='Battlefield'))){a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===murder);if(a)usedMurder=true;}
    a??=legal.find(a=>a.type==='PassPriority');
  }else if(q.type==='TargetSelection'&&usedMurder){a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===(branch==='targetDies'?orn:angel));}
  else a=common(g,q,p,legal);
  assert(a,JSON.stringify({q,p,branch,steps,selected,choice,usedMurder}));submit(p,a);
 }
 assert(steps<300&&choice&&selected.length===3,JSON.stringify({branch,steps,choice,selected,exiled,returned}));if(branch==='normal')assert(exiled&&returned);if(['earlySourceDies','targetDies'].includes(branch))assert(usedMurder&&exiled&&!returned);if(branch==='decline')assert(!exiled);console.log(JSON.stringify({branch,steps,selected,choice,exiled,returned}));
}
