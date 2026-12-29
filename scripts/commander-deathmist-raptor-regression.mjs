/** Full four-seat viewer-action fixture. CastSpell -> AlternativeCastChoice FaceDown or automatic unaffordable-front route; all submitted casts/turn-up/choice actions are viewer legal. */
import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const [js,wasm,data,mode]=process.argv.slice(2);assert(js&&wasm&&data);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(data))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const morphs=['Den Protector','Ainok Survivalist','Broodhatch Nantuko','Hooded Hydra','Krosan Colossus','Thelonite Hermit','Kheru Spellsnatcher'].slice(0,6);
const deck=(commander,cards)=>({commander:[commander],main_deck:[...cards,...Array(99-cards.length).fill('Forest')],sideboard:[]});
const decks=[deck('Yedora, Grave Gardener',['Deathmist Raptor',...morphs]),deck('Fynn, the Fangbearer',morphs),deck('Azusa, Lost but Seeking',[]),deck('Toski, Bearer of Secrets',[])];
const s=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;
const id=(g,n,o)=>Object.values(g.objects).find(x=>x.owner===o&&x.name===n)?.id;
const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status,r}));};
let seed=199;
let cov=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert.equal(cov.coverage.unsupported_cards.some(c=>c.name==='Deathmist Raptor'),mode==='--baseline');
for(const branch of mode==='--baseline'?['up']:mode==='--old-engine-candidate'?['up','down','decline']:['up','down','decline','departed']){
 e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
 let g=exact(),raptor=id(g,'Deathmist Raptor',0),ownMorphs=morphs.map(n=>id(g,n,0)),foeMorphs=morphs.map(n=>id(g,n,1));
 assert(raptor&&ownMorphs.every(Boolean)&&foeMorphs.every(Boolean));
 // Keep land-less on first turns so Raptor is discarded by cleanup using legal actions.
 for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 let discarded=false,extraDiscard=false,foeTurned=false,foeNegative=false,ownTurned=false,choice=false,offered=false,raptorTurned=false,done=false;
 let actions=0,ownFaceDown=null,foeFaceDown=null,enteredTurn=null,enteredIncarnation=null,faceDownOffers=0;
 for(;actions<3500;actions++){
   let g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;
   let legal=e.get_legal_actions_for_viewer_js(p).actions,a;
   const full=()=>exact();
   if(foeTurned&&!foeNegative&&q.type==='Priority'&&g.stack.length===0){assert.equal(full().objects[raptor].zone,'Graveyard','opponent turn-up must not return Raptor');foeNegative=true;}
   if(ownTurned&&q.type==='Priority'&&g.stack.length===0){
      const r=full().objects[raptor];
      if(branch==='departed'&&r.zone==='Hand'){assert(!offered&&!choice,'impossible source return must not prompt');done=true;break;}
      if(branch==='decline'&&offered){assert.equal(r.zone,'Graveyard');done=true;break;}
      if(branch==='up'&&r.zone==='Battlefield'){assert(!r.face_down);assert.equal(g.objects[raptor].power,3);assert(g.objects[raptor].keywords.includes('Deathtouch'));done=true;break;}
      if(branch==='down'&&r.zone==='Battlefield'&&!raptorTurned){
        assert(choice);assert(r.face_down);assert.equal(g.objects[raptor].power,2);assert.equal(g.objects[raptor].toughness,2);assert(!g.objects[raptor].keywords.includes('Deathtouch'));assert.equal(e.get_filtered_game_state(1).state.objects[raptor].name,'Hidden Card');assert.equal(r.face_down_cause,'TurnedFaceDown');enteredTurn??=r.entered_battlefield_turn;enteredIncarnation??=r.incarnation;
        if(p===0){a=legal.find(a=>a.type==='TurnFaceUp'&&a.data.object_id===raptor);if(a){raptorTurned=true;submit(p,a);continue;}}
      }
      if(branch==='down'&&raptorTurned&&r.zone==='Battlefield'&&!r.face_down){
        assert.equal(g.objects[raptor].power,4);assert.equal(g.objects[raptor].toughness,4);assert.equal(r.entered_battlefield_turn,enteredTurn,'turning up is not a new entry');assert.equal(r.incarnation,enteredIncarnation,'same permanent');assert(g.objects[raptor].keywords.includes('Deathtouch'));done=true;break;
      }
   }
   if(q.type==='Priority'){
      if(g.active_player===p){
       if(p===0){
         if(discarded&&extraDiscard)a=legal.find(a=>a.type==='PlayLand');
         if(!a&&discarded&&ownFaceDown===null){a=legal.find(a=>a.type==='PlayFaceDown'&&ownMorphs.includes(a.data.object_id));if(!a&&['PreCombatMain','PostCombatMain'].includes(g.phase)&&g.stack.length===0&&Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===p&&o.name==='Forest'&&!o.tapped).length>=3){a=legal.find(a=>a.type==='CastSpell'&&ownMorphs.includes(a.data.object_id));}if(a)ownFaceDown=a.data.object_id;}
         if(!a&&foeNegative&&!ownTurned&&ownFaceDown!==null){a=legal.find(a=>a.type==='TurnFaceUp'&&a.data.object_id===ownFaceDown);if(a){assert(full().objects[ownFaceDown].face_down);ownTurned=true;}}
       }else if(p===1){
          a=legal.find(a=>a.type==='PlayLand');
          if(!a&&foeFaceDown===null){a=legal.find(a=>a.type==='PlayFaceDown'&&foeMorphs.includes(a.data.object_id));if(!a&&['PreCombatMain','PostCombatMain'].includes(g.phase)&&g.stack.length===0&&Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===p&&o.name==='Forest'&&!o.tapped).length>=3){a=legal.find(a=>a.type==='CastSpell'&&foeMorphs.includes(a.data.object_id));}if(a)foeFaceDown=a.data.object_id;}
          if(!a&&discarded&&!foeTurned&&foeFaceDown!==null){a=legal.find(a=>a.type==='TurnFaceUp'&&a.data.object_id===foeFaceDown);if(a){assert(full().objects[foeFaceDown].face_down);foeTurned=true;}}
       }
      }
      a??=legal.find(a=>a.type==='PassPriority');
   }else if(q.type==='AlternativeCastChoice'){
 assert.equal(q.data.keyword.type||q.data.keyword,'FaceDown',JSON.stringify(q));a=legal.find(a=>a.type==='ChooseAlternativeCast'&&a.data.choice.type==='Alternative');assert(a,JSON.stringify(legal));faceDownOffers++;console.log('viewer FaceDown election',p,q.data.object_id,q.data.normal_cost,q.data.alternative_cost);
 }else if(q.type==='CastingVariantChoice'){
 const index=q.data.options.findIndex(x=>x.type==='FaceDown'||x.variant==='FaceDown'||x.variant?.type==='FaceDown'||JSON.stringify(x).includes('FaceDown'));assert(index>=0,JSON.stringify(q));a=legal.find(a=>a.type==='ChooseCastingVariant'&&a.data.index===index);assert(a,JSON.stringify(legal));
 }else if((q.type==='TargetSelection'||q.type==='TriggerTargetSelection')&&p===0&&ownTurned){let st=full();a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object!=null&&(branch==='departed'?a.data.target.Object===raptor:st.objects[a.data.target.Object]?.name==='Forest'));assert(a,JSON.stringify(legal));}else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
   else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
   else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice'){
     let st=full();let count=q.data.count??st.players[p].hand.length-7;
     let cards=q.data.cards??st.players[p].hand;
     if(p===0&&!discarded&&cards.includes(raptor)){a={type:'SelectCards',data:{cards:[raptor,...cards.filter(x=>x!==raptor)].slice(0,count)}};discarded=true;}
     else {a={type:'SelectCards',data:{cards:cards.filter(x=>st.objects[x]?.name==='Forest').slice(0,count)}};if(p===0&&discarded)extraDiscard=true;}
   }else if(q.type==='OptionalEffectChoice'||q.type==='DecideOptionalEffect'||legal.some(a=>a.type==='DecideOptionalEffect')){
      if(p===0&&ownTurned){assert(branch!=='departed','removed source must not offer impossible return');offered=true;a=legal.find(a=>a.type==='DecideOptionalEffect'&&a.data.accept===(branch!=='decline'));}
      else a=legal.find(a=>a.type==='DecideOptionalEffect'&&a.data.accept===false);
   }else if(q.type==='ChooseOneOfBranch'){
      assert(ownTurned&&p===0&&branch!=='departed');assert.equal(q.data.branches.length,2,'both face-up and face-down choices');
      assert(!choice);choice=true;a=legal.find(a=>a.type==='ChooseBranch'&&a.data.index===(branch==='down'?1:0));assert(a,JSON.stringify(legal));
   }else a=legal[0];
   if(actions%300===0)console.log({branch,actions,turn:g.turn_number,phase:g.phase,discarded,foeFaceDown,foeTurned,foeNegative,ownFaceDown,ownTurned,choice,offered,raptorTurned});
   assert(a,JSON.stringify({q,p,actions,branch,legal}));submit(p,a);
 }
 assert(done,JSON.stringify({branch,actions,discarded,foeFaceDown,foeTurned,foeNegative,ownFaceDown,ownTurned,choice,offered,raptorTurned}));
 assert(foeNegative&&ownTurned&&faceDownOffers===2,'both players used actual alternative menu');if(branch==='departed')assert(!offered&&!choice);else {assert(offered);if(mode!=='--baseline'&&branch!=='decline')assert(choice);if(mode==='--baseline')assert(!choice);}
 console.log(JSON.stringify({branch,seed,actions,foeNegative,ownTurned,choice,offered,raptorTurned}));
}
e.clear_game_state();
