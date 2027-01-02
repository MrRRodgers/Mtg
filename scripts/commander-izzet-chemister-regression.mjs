/** Legal four-player Commander regression: CR 607.2a / 608.2g. Izzet Chemister
 * exiles prior instant/sorcery cards and, even after self-sacrifice, casts a
 * chosen subset at no mana cost during that same resolution. Unrelated exile
 * cards must not appear; casts left behind lose access.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [js,wasm,db]=process.argv.slice(2);assert(js&&wasm&&db);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36_000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const red=['Lightning Bolt',...Array(13).fill('Snow-Covered Mountain'),'Shock',...Array(10).fill('Wastes'),'Lava Spike','Smoldering Crater','Forgotten Cave','Dwarven Ruins','Ramunap Ruins','Desert of the Fervent','Izzet Chemister',...Array(67).fill('Mountain')];
assert.equal(red.length,99);
const white=[...Array(16).fill('Plains'),...Array(83).fill('Snow-Covered Plains')];white[15]='Soul-Guide Lantern';
const decks=[
  {commander:['Krenko, Mob Boss'],main_deck:red,sideboard:[]},
  {commander:['Isamaru, Hound of Konda'],main_deck:white,sideboard:[]},
  {commander:['Kytheon, Hero of Akros'],main_deck:Array(99).fill('Plains'),sideboard:[]},
  {commander:['Skrelv, Defector Mite'],main_deck:Array(99).fill('Plains'),sideboard:[]},
];
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,cfg,{match_type:'Bo1'},4,0);
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const s=()=>e.get_game_state().state;
const initial=exact();
const id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
const chem=id('Izzet Chemister'), bolt=id('Lightning Bolt'), spike=id('Lava Spike'), shock=id('Shock'), lantern=id('Soul-Guide Lantern');
for(const [i,d] of decks.entries()){
 const report=e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
 assert(report.selected_format_compatible,JSON.stringify(report));
 if(i===0)assert(!report.coverage.unsupported_cards.some(c=>c.name==='Izzet Chemister'),JSON.stringify(report.coverage));
}
const submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};
const submitDiscard=(q,g)=>({type:'SelectCards',data:{cards:q.data.cards.filter(i=>g.objects[i]?.name.includes('Mountain')||g.objects[i]?.name.includes('Plains')||g.objects[i]?.name==='Wastes').slice(0,q.data.count)}});
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
assert([chem,bolt,spike,shock].every(i=>initial.players[0].hand.includes(i)),'all four fixtures in reproducible opening hand');
assert(initial.players[1].hand.includes(lantern),'opposing exile source in opening hand');
function common(g,q,p,legal){
 if(q.type==='DeclareAttackers')return {type:'DeclareAttackers',data:{attacks:[]}};
 if(q.type==='DeclareBlockers')return {type:'DeclareBlockers',data:{assignments:[]}};
 if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')return submitDiscard(q,g);
 return legal[0];
}
let sourceActions=[],sourceCast=false,spellCasts=[],lanternCast=false,lanternTarget=false,save,actions=0,expectedTarget=null;
for(;actions<2200;actions++){
 if(actions%200===0)console.log('setup progress',actions);
 const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;
 let a;
 if(q.type==='Priority'){
   if(p===0&&g.active_player===0&&g.stack.length===0&&[bolt,spike,shock].every(i=>g.objects[i].zone==='Exile')&&g.objects[chem].zone==='Battlefield'&&!g.objects[chem].tapped){
     assert.equal(sourceActions.length,2);assert(lanternTarget);
     const sac=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===chem&&a.data.ability_index===1);
     if(sac){save=e.export_game_state_json();console.log('setup',JSON.stringify({actions,turn:g.turn_number,sourceActions,spellCasts,life:g.players.map(x=>x.life),sac}));break;}
   }
   a=legal.find(a=>a.type==='PlayLand');
   if(!a&&p===0&&g.stack.length===0){
      const spells=[shock,bolt,spike].filter(i=>!spellCasts.includes(i));
      a=legal.find(a=>a.type==='CastSpell'&&spells.includes(a.data.object_id));
      if(a){spellCasts.push(a.data.object_id);expectedTarget={Player:3};}
      if(!a&&!sourceCast){a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===chem);sourceCast=!!a;}
      if(!a&&[bolt,spike].some(i=>g.objects[i].zone==='Graveyard')&&!g.objects[chem].tapped){
         a=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===chem&&a.data.ability_index===0);
         if(a){const want=[bolt,spike].find(i=>g.objects[i].zone==='Graveyard');sourceActions.push(want);expectedTarget={Object:want};}
      }
   }
   if(!a&&p===1&&g.objects[shock].zone==='Graveyard'&&!lanternCast){
     a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===lantern);
     if(a){lanternCast=true;expectedTarget={Object:shock};}
   }
   a??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='TargetSelection'||q.type==='TriggerTargetSelection'){
    assert(expectedTarget,JSON.stringify({q,p,actions}));
    a=legal.find(a=>a.type==='ChooseTarget'&&JSON.stringify(a.data.target)===JSON.stringify(expectedTarget));
    if(q.type==='TriggerTargetSelection'){assert.equal(p,1);assert.deepEqual(expectedTarget,{Object:shock});lanternTarget=true;}
    expectedTarget=null;
 }else a=common(g,q,p,legal);
 assert(a,JSON.stringify({q,p,actions,sourceActions,spellCasts}));
 submit(p,a);
}
assert(save,'legal setup must succeed');
for(const desired of [[bolt,spike],[spike],[]]){
 e.restore_game_state(save);e.resume_restored_game_state();
 let choseSac=false,offers=0,doneChoosing=false,steps=0,finished=false;
 const chosen=[];
 for(;steps<400;steps++){
   const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;
   let a;
   if(choseSac&&g.objects[chem].zone==='Graveyard'&&g.stack.length===0&&q.type==='Priority'){
      assert(offers>0,'linked exile must open a resolution-only cast window');
      assert.deepEqual(chosen,desired);
      for(const card of [bolt,spike])assert.equal(g.objects[card].zone,desired.includes(card)?'Graveyard':'Exile');
      assert.equal(g.objects[shock].zone,'Exile','unrelated exile is not cast');
      assert.equal(g.players[3].life,32-3*desired.length);
      for(const player of [0,1,2,3])assert(!e.get_legal_actions_for_viewer_js(player).actions.some(a=>a.type==='CastSpell'&&[bolt,spike,shock].includes(a.data.object_id)),'no lingering permissions');
      finished=true;break;
   }
   if(q.type==='Priority'){
      if(!choseSac&&p===0){a=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===chem&&a.data.ability_index===1);choseSac=!!a;}
      a??=legal.find(a=>a.type==='PassPriority');
   }else if(q.type==='CastOffer'){
      assert.equal(p,0);assert.equal(g.objects[chem].zone,'Graveyard','source was sacrificed as cost');
      const eligible=legal.filter(a=>a.type==='FreeCastWindowChoice'&&a.data.selection!=null).map(a=>a.data.selection).sort((a,b)=>a-b);
      const expect=[bolt,spike].filter(i=>!chosen.includes(i)).sort((a,b)=>a-b);
      assert.deepEqual(eligible,expect,'only this source linked cards offered, never unrelated exile');
      offers++;
      if(chosen.length<desired.length){const want=desired[chosen.length];a=legal.find(a=>a.type==='FreeCastWindowChoice'&&a.data.selection===want);chosen.push(want);}
      else {a=legal.find(a=>a.type==='FreeCastWindowChoice'&&a.data.selection==null);doneChoosing=true;}
   }else if(q.type==='TargetSelection'){
      assert.equal(p,0);a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Player===3);
   }else a=common(g,q,p,legal);
   assert(a,JSON.stringify({q,p,steps,chosen,desired,offers,doneChoosing}));
   submit(p,a);
 }
 assert(finished,JSON.stringify({desired,steps}));
 console.log(JSON.stringify({desired,chosen,offers,steps,finished}));
}
