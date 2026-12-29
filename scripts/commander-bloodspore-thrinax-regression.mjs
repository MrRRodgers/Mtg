import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
const [js,wasm,db,mode='verified']=process.argv.slice(2);const e=await import(pathToFileURL(js));await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>=12);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const decks=[
{commander:['Fynn, the Fangbearer'],main_deck:['Bloodspore Thrinax',...Array(98).fill('Forest')],sideboard:[]},
{commander:['Zurgo Bellstriker'],main_deck:Array(99).fill('Mountain'),sideboard:[]},
{commander:['Isamaru, Hound of Konda'],main_deck:Array(99).fill('Plains'),sideboard:[]},
{commander:['Yoshimaru, Ever Faithful'],main_deck:Array(99).fill('Plains'),sideboard:[]}
],seed=593;
const report=e.evaluate_deck_compatibility_js({...decks[0],selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
assert(report.selected_format_compatible,JSON.stringify(report));
assert.equal(report.coverage.unsupported_cards.some(x=>x.name==='Bloodspore Thrinax'), mode==='baseline',JSON.stringify(report.coverage));
const exact=()=>JSON.parse(e.export_game_state_json()).state,s=()=>e.get_game_state().state;
function submit(p,a){const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));}
for(const sacrifice of [true,false]){
e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,cfg,{match_type:'Bo1'},4,0);
let g=exact(),id=(name)=>Object.values(g.objects).find(o=>o.name===name).id,t=id('Bloodspore Thrinax'),own=id('Fynn, the Fangbearer'),opp=id('Zurgo Bellstriker');
console.log('opening',g.players[0].hand.map(id=>g.objects[id].name));assert(g.players[0].hand.includes(t));
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let played=false,devour=false,recast=false,opponentCast=false,actions=0;
for(;actions<1500;actions++){
 let st=s(),q=st.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;assert(p!=null,JSON.stringify(q));
 if(actions%100===0)console.log('progress',actions,st.objects[t]?.zone,st.objects[own]?.zone,st.objects[opp]?.zone,played,devour,recast);
 if(recast&&opponentCast&&st.stack.length===0&&q.type==='Priority'&&st.objects[own].zone==='Battlefield'&&st.objects[opp].zone==='Battlefield')break;
 let legal=e.get_legal_actions_for_viewer_js(p).actions,a;
 if(q.type==='Priority'){
   a=legal.find(x=>x.type==='PlayLand');
   if(!a&&p===0&&st.objects[own].zone==='Command'&&((!played&&sacrifice)||(played&&st.objects[t].zone==='Battlefield'))){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===own);if(a&&played)recast=true;}
   if(!a&&p===0&&!played&&(!sacrifice||st.objects[own].zone==='Battlefield')){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===t);if(a)played=true;}
   if(!a&&p===0&&!sacrifice&&st.objects[t].zone==='Battlefield'&&st.objects[own].zone==='Command'){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===own);if(a)recast=true;}
   if(!a&&p===1&&played&&st.objects[t].zone==='Battlefield'&&st.objects[opp].zone==='Command'){a=legal.find(x=>x.type==='CastSpell'&&x.data.object_id===opp);if(a)opponentCast=true;}
   a??=legal.find(x=>x.type==='PassPriority');
 }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='CommanderZoneChoice')a=legal.find(x=>x.type==='DecideOptionalEffect'&&x.data.accept===true);
 else if(q.type==='EffectZoneChoice'||q.type==='SacrificeChoice'){console.log('devour',JSON.stringify(q),JSON.stringify(legal.slice(0,6)));devour=true;a={type:'SelectCards',data:{cards:sacrifice?[own]:[]}};}
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.filter(id=>['Forest','Plains','Mountain'].includes(st.objects[id]?.name)).slice(0,q.data.count)}};
 else{console.log('other',q.type,JSON.stringify(q).slice(0,500),JSON.stringify(legal.slice(0,3)));a=legal[0];}
 assert(a,JSON.stringify(q));submit(p,a);
}
let final=exact(),tCount=final.objects[t].counters?.P1P1??0,oCount=final.objects[own].counters?.P1P1??0,oppCount=final.objects[opp].counters?.P1P1??0;console.log(JSON.stringify({sacrifice,actions,played,devour,recast,opponentCast,tCount,oCount,oppCount}));
assert(actions<1500&&played&&recast&&opponentCast);
assert.equal(tCount,sacrifice?1:0);assert.equal(oCount,sacrifice?1:0);assert.equal(oppCount,0);
}
