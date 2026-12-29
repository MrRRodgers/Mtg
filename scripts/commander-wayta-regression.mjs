/** Actual packaged WASM + card DB, four legal Commander decks, ordinary draws,
 * legal cast/activation and target selection, no fixture-state mutations.
 * Usage: node commander-wayta-regression.mjs JS WASM DB [--old-data]
 * Old data must fail the exact friendly-target discounted-payment assertion. */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js,wasm,db]=process.argv.slice(2);
assert(js&&wasm&&db);
const oldData=process.argv.includes('--old-data');
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasm))});
assert(e.load_card_database(await readFile(db))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const bodies=['Grizzly Bears','Runeclaw Bear','Bear Cub','Balduvian Bears','Forest Bear','Silvercoat Lion','Glory Seeker','Goblin Roughrider','Armored Warhorse','Watchwolf','Centaur Courser','Trained Armodon','Pillarfield Ox','Alpine Grizzly'];
const commander='Wayta, Trainer Prodigy';
const basic=(commander,land)=>({commander:[commander],main_deck:Array(99).fill(land),sideboard:[]});
const lands=99-bodies.length;
const decks=[{commander:[commander],main_deck:[...bodies,...Array(Math.floor(lands/3)).fill('Forest'),...Array(Math.floor(lands/3)).fill('Plains'),...Array(lands-2*Math.floor(lands/3)).fill('Mountain')],sideboard:[]},basic('Isamaru, Hound of Konda','Plains'),basic('Zurgo Bellstriker','Mountain'),basic('Skrelv, Defector Mite','Plains')];
for(const d of decks) {
 const c=e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
 assert.equal(c.selected_format_compatible,true,JSON.stringify(c));
 if(d.commander[0]===commander) {
    const gaps=c.coverage.unsupported_cards.find(x=>x.name===commander)?.gaps??[];
    if(oldData)assert(gaps.length>0,'old negative must retain the printed warning');
    else assert.deepEqual(gaps,[],'repaired printed card must be supported');
    console.log({gaps,oldData});
 }
}
const s=()=>e.get_game_state().state;
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const init=seed=>{e.clear_game_state();e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0)};
const on=(g,id)=>g.objects[id]?.zone==='Battlefield';
const untapped=g=>Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===0&&o.card_types?.core_types.includes('Land')&&!o.tapped);
const seed=23;
function run(friendly) {
 init(seed);
 const start=exact();
 const id=(name,p)=>Object.values(start.objects).find(o=>o.name===name&&o.owner===p)?.id;
 const wayta=id(commander,0),opps=decks.slice(1).map((d,i)=>id(d.commander[0],i+1));
 const coming=[...start.players[0].hand,...start.players[0].library.slice(0,10)];
 const body=coming.find(id=>bodies.includes(start.objects[id]?.name));
 assert(body&&wayta&&opps.every(x=>x!=null),'seed must provide ordinary body draw');
 const chosen=friendly?body:opps[0];
 const submit=(actor,a)=>{
    const r=e.submit_action(actor,a);
    assert.equal(r.status,'applied',JSON.stringify({actor,a,status:r.status,result:r.result}));
    return r;
 };
 console.log({seed,friendly,body:start.objects[body].name});
 for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 let activated=false,selected=0,before=null,firstObj=null,secondObj=null,stackSeen=false,actions=0;
 for(;actions<1700;actions++) {
    const g=s(),q=g.waiting_for,actor=q.data?.player??q.data?.pending?.[0]?.player;
    assert(actor!=null,JSON.stringify(q));
    if(activated&&selected===2&&q.type==='Priority'){
       if(g.stack.length===0)break;
       if(!stackSeen){
          stackSeen=true;
          assert.equal(g.objects[wayta].tapped,true,'tap paid after both targets locked');
          assert.equal(untapped(g).length,before-(friendly?1:3),'actual untapped lands must decrease by exactly the printed target-dependent cost');
          assert.equal(g.objects[wayta].damage_marked,0,'fight not yet resolved');
       }
    }
    const legal=e.get_legal_actions_for_viewer_js(actor).actions;
    let a;
    if(q.type==='Priority'){
       if(!activated&&actor===0&&on(g,wayta)&&on(g,body)&&opps.every(o=>on(g,o))&&untapped(g).length>=3&&untapped(g).some(l=>l.name==='Forest')){
          a=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===wayta&&a.data.ability_index===0);
          if(a){activated=true;before=untapped(g).length;firstObj=exact().objects[wayta];secondObj=exact().objects[chosen];}
       }
       if(!a&&!activated){
          a=legal.find(a=>a.type==='PlayLand');
          if(!a&&actor===0)a=legal.find(a=>a.type==='CastSpell'&&[wayta,body].includes(a.data.object_id)&&!on(g,a.data.object_id));
          if(!a&&actor!==0&&!on(g,opps[actor-1]))a=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===opps[actor-1]);
       }
       a??=legal.find(a=>a.type==='PassPriority');
    }else if(q.type==='TargetSelection'){
       assert(activated&&actor===0&&selected<2);
       assert.equal(untapped(g).length,before,'mana paid after both targets, never during announcement');
       assert.equal(g.objects[wayta].tapped,false,'tap paid after both targets, never during announcement');
       const targets=legal.filter(a=>a.type==='ChooseTarget').map(a=>a.data.target?.Object);
       if(!selected)assert(!targets.includes(opps[0]),'first target must be your own creature');
       else assert(!targets.includes(wayta),'second target must be distinct');
       const target=selected===0?wayta:chosen;
       a=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===target);
       assert(a,JSON.stringify({targets,target,selected,q}));
       selected++;
    }else if(q.type==='DeclareAttackers')a={type:'DeclareAttackers',data:{attacks:[]}};
    else if(q.type==='DeclareBlockers')a={type:'DeclareBlockers',data:{assignments:[]}};
    else if(q.type==='DiscardChoice'){
       assert(!activated);
       const cards=q.data.cards.filter(id=>['Plains','Forest','Mountain'].includes(g.objects[id]?.name));
       assert(cards.length>=q.data.count);
       a={type:'SelectCards',data:{cards:cards.slice(0,q.data.count)}};
    }else{
       assert(!activated,JSON.stringify({unexpected_after_activation:q}));
       a=legal.find(a=>['ChooseCommanderZone','ChooseManaColor','ChooseReplacement','OrderTriggers','SelectCards'].includes(a.type));
    }
    assert(a,JSON.stringify({q,actor,activated,selected}));
    submit(actor,a);
 }
 const g=exact(),one=g.objects[wayta],two=g.objects[chosen];
 assert(activated&&selected===2&&stackSeen&&g.stack.length===0,'must execute and resolve actual Wayta fight');
 assert.equal(one.zone,'Battlefield');
 assert.equal(two.zone,'Battlefield');
 // Both bodies chosen for printed power below the other's toughness. Wayta
 // deals exactly 1 to the other creature; Wayta takes only that body's power.
 assert.equal(two.damage_marked,1);
 assert.equal(one.damage_marked,secondObj.power??secondObj.base_power??2);
 assert.equal(untapped(g).length,before-(friendly?1:3));
 for(const id of opps.filter(id=>id!==chosen))assert.equal(g.objects[id].damage_marked,0);
 console.log(JSON.stringify({seed,actions,friendly,manaSpent:before-untapped(g).length,waytaDamage:one.damage_marked,otherDamage:two.damage_marked,other:two.name,sourceTapped:one.tapped}));
}
run(true);
if(!oldData)run(false);
e.clear_game_state();
