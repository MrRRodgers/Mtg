import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
const [js,wasm,db]=process.argv.slice(2),e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const spells=['Shock','Lightning Bolt','Lava Spike','Play with Fire','Burst Lightning','Searing Spear','Lightning Strike','Incinerate','Magma Jet','Firebolt','Volcanic Hammer','Lava Dart','Tarfire','Wild Slash','Galvanic Blast','Flame Javelin','Flame Rift','Flames of the Blood Hand','Skullcrack','Roil Eruption','Flame Jet','Open Fire','Brimstone Volley'];
const deck=(cmd,isMine)=>{let cards=Array(99).fill('Mountain');for(let i=0;i<spells.length;i++)cards[i*4]=spells[i];if(isMine)cards[0]='Wildfire Devils';return{commander:[cmd],main_deck:cards,sideboard:[]};};
const decks=[deck('Krenko, Mob Boss',true),deck('Zurzoth, Chaos Rider',false),deck('Torbran, Thane of Red Fell',false),deck('Anax, Hardened in the Forge',false)];
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},593,cfg,{match_type:'Bo1'},4,0);
const s=()=>e.get_game_state().state,exact=()=>JSON.parse(e.export_game_state_json()).state,start=exact(),id=Object.values(start.objects).find(o=>o.name==='Wildfire Devils').id,names=Object.fromEntries(Object.values(start.objects).map(o=>[o.id,o.name]));
console.log('opening',start.players.map(p=>p.hand.map(i=>names[i])));
let events=[];function submit(p,a){const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status}));events.push(...r.result.events);}
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let cast=false,done=false,sourceResolved=false,triggerSeen=0,selected,old;
for(let i=0;i<1600;i++){const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player,L=e.get_legal_actions_for_viewer_js(p).actions;let a;
 if(q.type==='Priority'){
  if(g.objects[id].zone==='Battlefield')sourceResolved=true;
  if(sourceResolved&&g.active_player===0&&g.phase==='Upkeep'&&g.stack.length)triggerSeen++;
  if(selected!==undefined&&g.stack.length===0){
   const now=exact();assert.equal(now.objects[selected].zone,'Exile');assert(old.every(c=>c===selected||now.objects[c].zone==='Graveyard'));
   console.log('resolved selected original stays exile',selected);done=true;break;
  }
  if(!cast&&p===0&&g.players.filter((pl,k)=>k!==0&&pl.graveyard.filter(i=>spells.includes(names[i])).length>=2).length>=2){a=L.find(x=>x.type==='CastSpell'&&x.data.object_id===id);if(a)cast=true;}
  if(!a&&!cast){a=L.find(x=>x.type==='PlayLand');if(!a&&g.players[p].graveyard.filter(i=>spells.includes(names[i])).length<2)a=L.find(x=>x.type==='CastSpell'&&spells.includes(names[x.data.object_id]));}
  a??=L.find(x=>x.type==='PassPriority');
 }else if(q.type==='EffectZoneChoice'&&sourceResolved&&q.data.effect_kind==='ChangeZone'){
  const state=exact(),cards=q.data.cards;const owners=cards.map(c=>state.objects[c].owner);console.log('exile choice',p,owners,cards);assert(owners.length>=2);assert(owners.every(o=>o===owners[0]));assert.equal(p,owners[0],'randomly chosen player must be chooser, not Wildfire controller');if(p!==0){const wrong=e.submit_action(0,{type:'SelectCards',data:{cards:[cards[0]]}});assert.equal(wrong.status,'rejected');selected=cards[0];old=cards;a={type:'SelectCards',data:{cards:[selected]}};}else a={type:'SelectCards',data:{cards:[cards[0]]}};
 }else if(sourceResolved&&q.type==='OptionalEffectChoice'){assert.equal(p,0,'copy cast decision belongs to Devils controller');a=L.find(x=>x.type==='DecideOptionalEffect'&&x.data.accept===false);}
 else if(sourceResolved&&q.type==='CastFromZoneChoice'){assert.equal(p,0);a=L.find(x=>x.type.toLowerCase().includes('decline'))??L.find(x=>x.data?.accept===false)??L.at(-1);}
 else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='TargetSelection'){a=L.find(x=>x.type==='ChooseTarget'&&x.data.target?.Player===(p+1)%4)??L[0];}
 else if(q.type==='DiscardToHandSize')a={type:'SelectCards',data:{cards:q.data.cards.slice(0,q.data.count)}};
 else {console.log('other choice',q.type,p,JSON.stringify(L).slice(0,300));a=L[0];}
 assert(a,JSON.stringify({i,q,p,L}));submit(p,a);if(i%100===0)console.log(i,g.turn_number,cast,g.objects[id].zone,g.players.map(x=>x.graveyard.length));
}
assert(done,'reach opponent graveyard choice and decline copy');console.log('PASS');
