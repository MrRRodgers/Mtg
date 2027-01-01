import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,db,mode='probe']=process.argv.slice(2);const e=await import(pathToFileURL(resolve(js)).href);await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});assert(e.load_card_database(await readFile(db))>36000);
const cfg={...e.getFormatRegistry().find(x=>x.format==='Commander').default_config,allow_debug_actions:true};
const deck={commander:['Lavinia, Azorius Renegade'],main_deck:[...Array(50).fill('Plains'),...Array(49).fill('Island')],sideboard:[]};
const opp={commander:['Talrand, Sky Summoner'],main_deck:Array(99).fill('Island'),sideboard:[]},o2={commander:['Baral, Chief of Compliance'],main_deck:Array(99).fill('Island'),sideboard:[]},o3={commander:["Jace, Vryn's Prodigy"],main_deck:Array(99).fill('Island'),sideboard:[]};
const v=e.evaluate_deck_compatibility_js({...deck,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});console.log('COMPAT',v.selected_format_compatible,v.coverage.unsupported_cards);assert(v.selected_format_compatible);if(mode==='correct')assert(!v.coverage.unsupported_cards.some(c=>c.name==='Lavinia, Azorius Renegade'));
const init=e.initialize_game({player:deck,opponent:opp,ai_decks:[o2,o3],ai_difficulties:['Medium','Medium','Medium']},42,cfg,{match_type:'Bo1'},4,0);console.log('INIT',JSON.stringify(init).slice(0,500));
const st=()=>JSON.parse(e.export_game_state_json()).state;
const submit=(p,a)=>{let r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,status:r.status,reason:r.error}));return r;};
const debug=(p,t,d)=>submit(p,{type:'Debug',data:{type:t,data:d}});
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
function advance(predicate){for(let n=0;n<260;n++){const g=st(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;if(predicate(g,q,p))return g;let a;
 if(q.type==='Priority')a={type:'PassPriority'};else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice')a={type:'SelectCards',data:{cards:q.data.cards.slice(0,q.data.count)}};else{const legal=e.get_legal_actions_for_viewer_js(p).actions;a=legal.find(x=>x.type!=='CancelCast');}
 assert(a,JSON.stringify(q));submit(p,a);}throw Error('advance failed');}
const main=(seat)=>(g,q,p)=>q.type==='Priority'&&p===seat&&g.active_player===seat&&g.phase==='PreCombatMain'&&!g.stack.length;
advance(main(0));
debug(0,'AddMana',{player_id:0,mana:['White','Blue']});
const g0=st(),lav=Object.values(g0.objects).find(o=>o.name==='Lavinia, Azorius Renegade').id;
let actions=e.get_legal_actions_for_viewer_js(0).actions;let cast=actions.find(x=>x.type==='CastSpell'&&x.data.object_id===lav);console.log('CAST LAV',lav,cast);submit(0,cast);
advance((g,q,p)=>g.objects[lav].zone==='Battlefield'&&g.stack.length===0&&q.type==='Priority'&&p===0);
console.log('LAV STATIC',JSON.stringify(st().objects[lav].static_definitions)); 
for(const [who,count] of [[0,4],[1,1],[2,3],[3,0]])if(count)debug(0,'CreateCard',{card_name:'Island',owner:who,zone:'Battlefield',run_etb:false,nonlegendary:false,creation_kind:'Card',count});
for(const who of [1,2,3])for(const card_name of ['Think Twice','Opt','Ornithopter','Memnite','Cancel','Fact or Fiction','Blue Sun\'s Zenith','Spellbook'])debug(0,'CreateCard',{card_name,owner:who,zone:'Hand',run_etb:false,nonlegendary:false,creation_kind:'Card',count:1});
// The controlling seat is exempt even from a higher-than-land-count spell.
debug(0,'CreateCard',{card_name:'Time Warp',owner:0,zone:'Hand',run_etb:false,nonlegendary:false,creation_kind:'Card',count:1});
debug(0,'AddMana',{player_id:0,mana:Array(10).fill('Blue')});
assert(e.get_legal_actions_for_viewer_js(0).actions.some(x=>x.type==='CastSpell'&&st().objects[x.data.object_id]?.name==='Time Warp'));
advance(main(1));
debug(1,'AddMana',{player_id:1,mana:Array(10).fill('Blue')});
let g=st();
const names=e.get_legal_actions_for_viewer_js(1).actions.filter(x=>x.type==='CastSpell').map(x=>g.objects[x.data.object_id]?.name);
console.log('SEAT1 LEGAL',names);
if(mode==='correct')assert(!names.includes('Think Twice')&&names.includes('Opt')&&names.includes('Memnite'));
if(mode==='probe')assert(names.includes('Think Twice'));
let free=e.get_legal_actions_for_viewer_js(1).actions.find(x=>x.type==='CastSpell'&&g.objects[x.data.object_id]?.name==='Memnite');const mem=free.data.object_id;submit(1,free);
advance((g,q,p)=>q.type==='Priority'&&p===1&&!g.stack.length&&['Graveyard','Battlefield'].includes(g.objects[mem].zone));
console.log('MEMNITE_ZONE',st().objects[mem].zone);assert.equal(st().objects[mem].zone,'Graveyard');
// A paid noncreature spell at exactly one land is allowed and not countered.
let opt=e.get_legal_actions_for_viewer_js(1).actions.find(x=>x.type==='CastSpell'&&st().objects[x.data.object_id]?.name==='Opt');
assert(opt);let optId=opt.data.object_id;submit(1,opt);
let gs=st();assert(gs.stack.some(x=>x.source_id===optId));assert(!gs.stack.some(x=>x.source_id===lav),'paid Opt incorrectly triggered Lavinia');
advance((g,q,p)=>q.type==='Priority'&&p===1&&!g.stack.length&&g.objects[optId].zone==='Graveyard');
console.log('PAID_OPT_PASS');
// A saved match must keep the static and the per-caster distinction.
let saved=e.export_game_state_json();e.restore_game_state(saved);e.resume_restored_game_state();
advance(main(2));debug(2,'AddMana',{player_id:2,mana:Array(10).fill('Blue')});
let seat2=st(),legal2=e.get_legal_actions_for_viewer_js(2).actions.filter(x=>x.type==='CastSpell').map(x=>seat2.objects[x.data.object_id]?.name);
console.log('SEAT2',legal2);if(mode==='correct')assert(legal2.includes('Think Twice')&&!legal2.includes('Fact or Fiction')&&legal2.includes("Blue Sun's Zenith"));
const xSpell=e.get_legal_actions_for_viewer_js(2).actions.find(x=>x.type==='CastSpell'&&st().objects[x.data.object_id]?.name==="Blue Sun's Zenith");assert(xSpell);const xId=xSpell.data.object_id;submit(2,xSpell);
assert.equal(st().waiting_for.type,'TargetSelection');submit(2,{type:'ChooseTarget',data:{target:{Player:2}}});assert.equal(st().waiting_for.type,'ChooseXValue');
let xactions=e.get_legal_actions_for_viewer_js(2).actions;console.log('X_CHOICES',JSON.stringify(xactions).slice(0,2000));
if(mode==='correct'){
  let rejection;try{rejection=e.submit_action(2,{type:'ChooseX',data:{value:1}});}catch(err){rejection={status:'rejected',message:String(err)};}
  assert.notEqual(rejection?.status,'applied','X=1 exceeds three lands; cannot cast');
  assert.equal(st().waiting_for.type,'ChooseXValue','illegal X must not advance cast');
}
const zero=e.get_legal_actions_for_viewer_js(2).actions.find(x=>x.type==='ChooseX'&&x.data.value===0);
assert(zero,'X=0 must remain available');submit(2,zero);
advance((g,q,p)=>q.type==='Priority'&&p===2&&!g.stack.length&&g.objects[xId].zone==='Library');
console.log('ANNOUNCED_X_PASS');
advance(main(3));debug(3,'AddMana',{player_id:3,mana:Array(10).fill('Blue')});
let seat3=st(),legal3=e.get_legal_actions_for_viewer_js(3).actions.filter(x=>x.type==='CastSpell').map(x=>seat3.objects[x.data.object_id]?.name);
console.log('SEAT3',legal3);if(mode==='correct')assert(!legal3.includes('Opt')&&!legal3.includes('Think Twice')&&legal3.includes("Jace, Vryn's Prodigy")&&legal3.includes('Spellbook'));
let spellbook=e.get_legal_actions_for_viewer_js(3).actions.find(x=>x.type==='CastSpell'&&st().objects[x.data.object_id]?.name==='Spellbook');assert(spellbook);
let spellbookId=spellbook.data.object_id;submit(3,spellbook);advance((g,q,p)=>q.type==='Priority'&&p===3&&!g.stack.length&&['Graveyard','Battlefield'].includes(g.objects[spellbookId].zone));assert.equal(st().objects[spellbookId].zone,'Graveyard');console.log('ZERO_NONCREATURE_COUNTER_PASS');
console.log('LAVINIA_MULTIPLAYER_PASS');
