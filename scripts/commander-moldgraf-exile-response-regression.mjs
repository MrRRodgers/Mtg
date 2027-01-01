import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,db,seedArg="14",countArg="3",mode="probe"]=process.argv.slice(2);const seed=Number(seedArg),count=Number(countArg);const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const fodder=['Spore Frog','Llanowar Elves','Elvish Mystic','Fyndhorn Elves','Elvish Visionary','Sakura-Tribe Elder','Myr Scrapling','Hope of Ghirapur','Universal Automaton','Memnite','Caustic Caterpillar','Squirrel Sovereign','Llanowar Visionary','Gingerbrute','Elvish Pioneer','Wall of Blossoms','Jaspera Sentinel','Wild Growth','Haywire Mite','Elvish Rejuvenator'];
const outlets=["Altar of Dementia","Sol Ring","Phyrexian Altar","Greater Good"];
const noms=['Moldgraf Monstrosity',...fodder,...outlets];
const deck={commander:['Ghalta, Primal Hunger'],main_deck:[...noms,...Array(99-noms.length).fill('Forest')],sideboard:[]};
const opp={commander:['Ayara, First of Locthwain'],main_deck:['Disfigure','Cling to Dust','Coffin Purge','Ebony Charm','Shred Memory','Faerie Macabre','Soul-Guide Lantern','Dark Ritual','Duress','Thoughtseize','Cremate','Sign in Blood',"Night's Whisper",...Array(86).fill('Swamp')],sideboard:[]},o2={commander:['Saffi Eriksdotter'],main_deck:Array(99).fill('Forest'),sideboard:[]},o3={commander:['Hope of Ghirapur'],main_deck:Array(99).fill('Wastes'),sideboard:[]};
const exact=()=>JSON.parse(e.export_game_state_json()).state;

const v=e.evaluate_deck_compatibility_js({...deck,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});assert(v.selected_format_compatible);assert.equal(v.coverage.unsupported_cards.some(c=>c.name==="Moldgraf Monstrosity"),mode!=="supported");
e.initialize_game({player:deck,opponent:opp,ai_decks:[o2,o3],ai_difficulties:['Medium','Medium','Medium']},seed,cfg,{match_type:'Bo1'},4,0);
const st=()=>e.get_game_state().state;const submit=(p,a)=>{const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,r:r.status}));return r;};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let sacrificed=[],mold,altar,paying=null,finalSac=false,seenTrigger=false,done=false,saved=false,exileResponse=false,targeted=false;
for(let n=0;n<1700;n++){
 const g=st(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=(q.type==='Priority'&&p>1)?[{type:'PassPriority'}]:e.get_legal_actions_for_viewer_js(p).actions;let a;
 mold??=g.battlefield.find(i=>g.objects[i].name==='Moldgraf Monstrosity');altar??=g.battlefield.find(i=>g.objects[i].name==="Altar of Dementia");
 if(finalSac){
   if(g.objects[mold]?.zone==='Graveyard'||g.objects[mold]?.zone==='Exile')seenTrigger=true;
   if(seenTrigger&&q.type==='Priority'&&g.stack.length&&!saved){const save=e.export_game_state_json();e.restore_game_state(save);e.resume_restored_game_state();saved=true;}
   if(q.type==='EffectZoneChoice'){assert.notEqual(q.data.zone,'Graveyard','Random graveyard selection must not ask for manual choice');}
   if(seenTrigger&&q.type==='TargetSelection'&&p===0)throw Error('Random returned cards must not target');

   if(q.type==='Priority'&&!g.stack.length&&seenTrigger&&g.objects[mold]?.zone==='Exile'){
      const returned=sacrificed.filter(i=>g.objects[i].zone==='Battlefield');console.log('RESULT',seed,count,returned,sacrificed.map(i=>[i,g.objects[i].name,g.objects[i].zone]),g.objects[mold].zone);
      if(mode!=='probe')assert.equal(returned.length,Math.min(count,2));assert(saved,'Saved death trigger restored before resolution');assert(exileResponse&&targeted,'Opponent actually cast Cremate targeting Moldgraf');for(const i of sacrificed){assert.equal(g.objects[i].owner,0);if(returned.includes(i))assert.equal(g.objects[i].controller,0);else assert.equal(g.objects[i].zone,'Graveyard');}assert.equal(g.objects[mold].zone,'Exile');done=true;break;
   }
   if(q.type!=='Priority'&&q.type!=='PayCost'&&q.type!=='TargetSelection')console.log('AFTER_SAC',q.type,JSON.stringify(q.data).slice(0,500),JSON.stringify(legal.slice(0,4)));
 }
 if(q.type==='Priority'){
  if(!finalSac)a=legal.find(x=>x.type==='PlayLand');
  if(!a&&p===1&&seenTrigger&&!exileResponse&&g.objects[mold]?.zone==='Graveyard'&&g.stack.length){a=legal.find(x=>x.type==='CastSpell'&&exact().objects[x.data.object_id]?.name==='Cremate');if(a){exileResponse=true;console.log('CAST_RESPONSE',a.data.object_id);}}

  if(!a&&p===0&&!finalSac){
     a=legal.find(x=>x.type==='CastSpell'&&g.objects[x.data.object_id]?.name==="Altar of Dementia");
     a??=legal.find(x=>x.type==='CastSpell'&&fodder.includes(g.objects[x.data.object_id]?.name)&&!['Wild Growth','Elvish Rejuvenator'].includes(g.objects[x.data.object_id]?.name));
     a??=legal.find(x=>x.type==='CastSpell'&&g.objects[x.data.object_id]?.name==='Moldgraf Monstrosity');
     if(!a&&altar&&mold&&!g.stack.length){
       if(!sacrificed.length&&p===0&&n%50===0)console.log("READY",g.battlefield.filter(i=>g.objects[i].controller===0).map(i=>g.objects[i].name),legal.filter(x=>x.type.includes("Activate")).slice(0,10));
       const candidates=g.battlefield.filter(i=>g.objects[i].controller===0&&fodder.includes(g.objects[i].name));
       if(sacrificed.length<count&&candidates.length){paying=candidates[0];a=legal.find(x=>x.type==='ActivateAbility'&&x.data.source_id===altar);if(a)console.log('SAC',paying,g.objects[paying].name);}
       else if(sacrificed.length===count){paying=mold;a=legal.find(x=>x.type==='ActivateAbility'&&x.data.source_id===altar);if(a){console.log('SAC_MOLD',mold,sacrificed);}}
     }
  }
  a??=legal.find(x=>x.type==='PassPriority');
 }else if(q.type==='TargetSelection'){if(p===1&&exileResponse){a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===mold);assert(a);targeted=true;console.log('EXILE_SOURCE_TARGET',mold);}else a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Player===1);}
 else if(q.type==='PayCost'&&paying!==null){a=legal.find(x=>x.type==='SelectCards'&&x.data.cards.includes(paying));if(!a)console.log('PAY',JSON.stringify(q.data).slice(0,1000),legal.slice(0,5));else{if(paying===mold)finalSac=true;else sacrificed.push(paying);paying=null;}}
 else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.filter(i=>!["Altar of Dementia","Moldgraf Monstrosity"].includes(g.objects[i]?.name)).slice(0,q.data.count)}};
 else if(q.type==='SelectCards')console.log('SELECT',q.type,JSON.stringify(q.data).slice(0,400));
 a??=legal.find(x=>x.type!=='CancelCast');assert(a,JSON.stringify({q,p}));submit(p,a);
}
assert(done,JSON.stringify({sacrificed,mold,altar,finalSac,seenTrigger}));
