import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const [js,wasm,db,mode='verified']=process.argv.slice(2);const e=await import(pathToFileURL(js));await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>=12);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const cheap=['Llanowar Elves','Elvish Mystic','Fyndhorn Elves','Birds of Paradise','Arbor Elf','Boreal Druid','Essence Warden','Elvish Visionary','Grizzly Bears','Priest of Titania','Sakura-Tribe Elder','Jadelight Ranger','Elvish Archdruid','Elvish Pioneer'];
const removal=['Swords to Plowshares','Path to Exile','Generous Gift','Oblation','Fateful Absence','Declaration in Stone','Journey to Nowhere','Banishing Light','Stroke of Midnight','Get Lost'];
const decks=[
{commander:['Rishkar, Peema Renegade'],main_deck:['Bloodspore Thrinax',...cheap,...Array(98-cheap.length).fill('Forest')],sideboard:[]},
{commander:['Zurgo Bellstriker'],main_deck:Array(99).fill('Mountain'),sideboard:[]},
{commander:['Isamaru, Hound of Konda'],main_deck:[...removal,...Array(99-removal.length).fill('Plains')],sideboard:[]},
{commander:['Yoshimaru, Ever Faithful'],main_deck:Array(99).fill('Plains'),sideboard:[]}
],seed=593;
const report=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(report.selected_format_compatible,JSON.stringify(report));
assert.equal(report.coverage.unsupported_cards.some(x=>x.name==='Bloodspore Thrinax'), mode==='baseline',JSON.stringify(report.coverage));
const exact=()=>JSON.parse(e.export_game_state_json()).state,s=()=>e.get_game_state().state,count=(g,id)=>g.objects[id]?.counters?.P1P1??0;
function submit(p,a){const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));}
e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,cfg,{match_type:'Bo1'},4,0);
let g=exact(),id=(name)=>Object.values(g.objects).find(o=>o.name===name).id,t=id('Bloodspore Thrinax'),own=id('Rishkar, Peema Renegade'),opp=id('Zurgo Bellstriker');
console.log('opening',g.players.map(p=>p.hand.map(id=>g.objects[id].name)));assert(g.players[0].hand.includes(t));
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let played=false,devour=false,recast=false,opponentCast=false,actions=0,firstVictim=null,next=null,last=null,change=false,removed=false,removeId=null,secondEntry=false,thirdEntry=false,oldCount;
for(;actions<3500;actions++){
 let st=s(),q=st.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;assert(p!=null,JSON.stringify(q));
 if(actions%100===0)console.log('progress',actions,st.objects[t]?.zone,st.objects[own]?.zone,st.objects[opp]?.zone,firstVictim,next,last,played,devour,recast,change,removed,count(st,t),count(st,own));
 if(thirdEntry&&st.stack.length===0&&q.type==='Priority')break;
 if(q.type==='Priority'&&st.stack.length===0){
  if(played&&st.objects[t].zone==='Battlefield'&&!recast){assert.equal(count(st,t),2,'devour two');assert.equal(st.objects[firstVictim].zone,'Graveyard');}
  if(change&&st.objects[t].zone==='Battlefield'&&count(st,t)===3){assert.equal(count(st,own),2,'prior entrant unchanged');}
  if(next!==null&&st.objects[next].zone==='Battlefield'&&!secondEntry){assert.equal(count(st,next),3);assert.equal(count(st,own),2);secondEntry=true;}
  if(removeId!==null&&st.objects[t].zone!=='Battlefield')removed=true;
  if(last!==null&&st.objects[last].zone==='Battlefield'){assert.equal(count(st,last),0);assert.equal(count(st,own),2);assert.equal(count(st,next),3);assert.equal(count(st,opp),0);thirdEntry=true;}
 }
 let legal=e.get_legal_actions_for_viewer_js(p).actions,a;
 if(q.type==='Priority'){
   a=legal.find(x=>x.type==='PlayLand');
   if(!a&&p===0&&st.objects[own].zone==='Command'&&(!played||devour)){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===own);if(a&&played)recast=true;}
   if(!a&&p===0&&!firstVictim){a=legal.find(x=>x.type==='CastSpell'&&cheap.includes(st.objects[x.data.object_id]?.name));if(a)firstVictim=a.data.object_id;}
   if(!a&&p===0&&!played&&st.objects[own].zone==='Battlefield'&&firstVictim&&st.objects[firstVictim].zone==='Battlefield'){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===t);if(a)played=true;}
   if(!a&&p===0&&change&&count(st,t)===3&&!next){a=legal.find(x=>x.type==='CastSpell'&&cheap.includes(st.objects[x.data.object_id]?.name));if(a)next=a.data.object_id;}
   if(!a&&p===0&&removed&&!last){a=legal.find(x=>x.type==='CastSpell'&&cheap.includes(st.objects[x.data.object_id]?.name));if(a)last=a.data.object_id;}
   if(!a&&p===1&&played&&st.objects[t].zone==='Battlefield'&&st.objects[opp].zone==='Command'){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===opp);if(a)opponentCast=true;}
   if(!a&&p===2&&secondEntry&&!removeId&&st.objects[t].zone==='Battlefield'){let ex=exact();a=legal.find(x=>x.type==='CastSpell'&&removal.includes(ex.objects[x.data.object_id]?.name));if(a)removeId=a.data.object_id;}
   a??=legal.find(x=>x.type==='PassPriority');
 }else if(q.type==='TargetSelection'||q.type==='TriggerTargetSelection'){
   console.log('target selection',p,JSON.stringify(q).slice(0,600),JSON.stringify(legal.slice(0,8)));
   if(p===0&&!played){a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target===null)??legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===own);}
   else if(p===0&&recast){if(!change){a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===t);if(a)change=true;}a??=legal.find(x=>x.type==='ChooseTarget'&&x.data.target===null);}
   else if(p===2&&removeId){a=legal.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===t);}
   a??=legal[0];
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='CommanderZoneChoice')a=legal.find(x=>x.type==='DecideOptionalEffect'&&x.data.accept===true);
 else if(q.type==='EffectZoneChoice'||q.type==='SacrificeChoice'){console.log('choice',JSON.stringify(q).slice(0,600));if(q.data.effect_kind==='Sacrifice'&&q.data.source_id===t){devour=true;a={type:'SelectCards',data:{cards:[own,firstVictim]}};}else a=legal[0];}
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>['Forest','Plains','Mountain'].includes(st.objects[id]?.name)).slice(0,q.data.count)}};
 else{console.log('other',q.type,JSON.stringify(q).slice(0,500),JSON.stringify(legal.slice(0,3)));a=legal[0];}
 assert(a,JSON.stringify(q));submit(p,a);
}
let final=exact();console.log(JSON.stringify({actions,played,devour,recast,opponentCast,change,removed,secondEntry,thirdEntry,thrinax:final.objects[t]?.zone,oldCounters:count(final,own),nextCounters:count(final,next),lastCounters:count(final,last),oppCounters:count(final,opp)}));
assert(actions<3500&&played&&devour&&recast&&opponentCast&&change&&removed&&secondEntry&&thirdEntry);
