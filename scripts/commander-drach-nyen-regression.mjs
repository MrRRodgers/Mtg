/** Drach'Nyen four-player Commander: tied linked exile, owner-independent; optional target. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasm,dbPath]=process.argv.slice(2);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(dbPath))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(cmd,cards,land)=>({commander:[cmd],main_deck:[...cards,...Array(99-cards.length).fill(land)],sideboard:[]});
const cards=["Drach'Nyen",...Array(49).fill('Swamp')];cards[15]='Strionic Resonator';
const decks=[deck('Anje Falkenrath',cards,'Mountain'),deck('Isamaru, Hound of Konda',['Swords to Plowshares'],'Plains'),deck('Kytheon, Hero of Akros',[],'Plains'),deck('Yargle, Glutton of Urborg',[],'Swamp')];
const coverage=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(coverage.selected_format_compatible);assert(!coverage.coverage.unsupported_cards.some(c=>c.name==="Drach'Nyen"),JSON.stringify(coverage));
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,cfg,{match_type:'Bo1'},4,0);
const s=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state;
const initial=exact(), names=Object.fromEntries(Object.values(initial.objects).map(o=>[o.id,o.name]));
const id=n=>Object.values(initial.objects).find(o=>o.name===n).id;
const drach=id("Drach'Nyen"), own=id('Anje Falkenrath'), target=id('Isamaru, Hound of Konda'), other=id('Kytheon, Hero of Akros'), resonator=id('Strionic Resonator'), swords=id('Swords to Plowshares'), unrelated=id('Yargle, Glutton of Urborg');
const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let actions=0,save;
function common(g,q,p,legal){
 if(q.type==='DeclareAttackers')return {type:'DeclareAttackers',data:{attacks:[]}};
 if(q.type==='DeclareBlockers')return {type:'DeclareBlockers',data:{assignments:[]}};
 if(q.type==='DiscardToHandSize')return {type:'SelectCards',data:{cards:q.data.cards.filter(i=>['Mountain','Plains','Swamp'].includes(names[i])).slice(0,q.data.count)}};
 return legal[0];
}
for(;actions<2500;actions++){
 const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;
 let a;
 if(actions%200===0)console.log('progress',actions,g.turn_number,[drach,own,target,other].map(i=>g.objects[i]?.zone));
 if(q.type==='Priority'){
   a=legal.find(x=>x.type==='PlayLand');
   if(!a&&g.stack.length===0){
    const who=[own,target,other,unrelated][p];
    if(who)a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===who);
    if(!a&&p===0)a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===resonator);
    if(!a&&p===1&&g.objects[unrelated].zone==='Battlefield')a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===swords);
    if(!a&&p===0&&[own,target,other,resonator].every(i=>g.objects[i].zone==='Battlefield')&&g.objects[unrelated].zone==='Exile'&&Object.values(g.objects).filter(o=>o.controller===0&&o.zone==='Battlefield'&&['Swamp','Mountain'].includes(o.name)&&!o.tapped).length>=8)a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===drach);
   }
   a??=legal.find(x=>x.type==='PassPriority');
 }else if(q.type==='TriggerTargetSelection'||q.type==='TargetSelection'){
   const offered=legal.filter(x=>x.type==='ChooseTarget');
   if(p===0&&offered.some(x=>x.data.target?.Object===target)&&g.objects[drach].zone==='Battlefield'){save=e.export_game_state_json();break;}
   a=p===1?legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===unrelated):legal[0];
 }else if(q.type==='CommanderZoneChoice')a=legal.find(x=>x.type==='DecideOptionalEffect'&&x.data.accept===false);
 else a=common(g,q,p,legal);
 assert(a,JSON.stringify({q,p,actions,legal}));submit(p,a);
}
assert(save,'linked trigger reached');
for(let branch of ['exile','decline','command','copy']){
 e.restore_game_state(save);e.resume_restored_game_state();
 let chose=false,equipped=false,done=false,copied=false,retargeted=false;
 for(let i=0;i<400;i++){
  const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,legal=e.get_legal_actions_for_viewer_js(p).actions;
  let a;
  if(q.type==='Priority'){
   if(equipped&&g.stack.length===0){
    const state=exact();let power=g.objects[own].power;
    console.log('result',branch,{power,keywords:g.objects[own].keywords,target:state.objects[target].zone,links:state.exile_links});
    assert.equal(power,branch==='exile'?3:branch==='copy'?5:1);
    assert.equal(state.objects[target].zone,['exile','copy'].includes(branch)?'Exile':branch==='command'?'Command':'Battlefield');
    assert.equal(state.objects[other].zone,branch==='copy'?'Exile':'Battlefield');
    assert.equal(state.objects[unrelated].zone,'Exile');
    if(branch==='copy')assert(copied&&retargeted);
    const linked=state.exile_links.filter(link=>link.source_id===drach).map(link=>link.exiled_id).sort((a,b)=>a-b);
    assert.deepEqual(linked,branch==='copy'?[target,other].sort((a,b)=>a-b):branch==='exile'?[target]:[]);
    assert(!linked.includes(unrelated),"unrelated Swords exile must not contribute");
    assert(g.objects[own].keywords?.some(k=>k==='Menace'||k?.type==='Menace'));
    done=true;break;
   }
   if(branch==='copy'&&p===0&&chose&&!copied&&g.stack.length){a=legal.find(x=>x.type==='ActivateAbility'&&x.data.source_id===resonator);if(a)copied=true;}
   a??=legal.find(x=>x.type==='PlayLand');
   if(!a&&p===0&&chose&&g.stack.length===0){a=legal.find(x=>x.type==='ActivateAbility'&&x.data.source_id===drach);if(a)equipped=true;}
   a??=legal.find(x=>x.type==='PassPriority');
  }else if(q.type==='TriggerTargetSelection'||q.type==='TargetSelection'){
   if(!chose){a=legal.find(x=>x.type==='ChooseTarget'&&(branch==='decline'?x.data.target==null:x.data.target?.Object===target));chose=true;}
   else if(branch==='copy'&&copied&&!retargeted){console.log('copy target',q,legal);a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object!=null);}
   else a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===own);
  }else if(q.type==='CopyRetarget'){console.log('retarget',q,legal);assert.equal(p,0);assert(q.data.target_slots[0].current.Object===target);a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===other);retargeted=true;
  }else if(q.type==='CommanderZoneChoice'){
   a=legal.find(x=>x.type==='DecideOptionalEffect'&&x.data.accept===(branch==='command'));
  }else a=common(g,q,p,legal);
  assert(a,JSON.stringify({q,p,legal,branch}));submit(p,a);
 }
 assert(done);
}
console.log('PASS',actions);e.clear_game_state();
