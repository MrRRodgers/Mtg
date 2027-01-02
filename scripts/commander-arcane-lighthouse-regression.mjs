/** Exact packaged engine + card data, real four-seat Commander match.
 * Arcane Lighthouse's {1},{T} affects existing enemy creatures, denies later
 * grants, leaves its controller's creature and a later entrant unaffected,
 * and expires at cleanup. No fabricated game state.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const [js, wasmPath, dataPath] = process.argv.slice(2);
assert(js&&wasmPath&&dataPath);
const e=await import(pathToFileURL(resolve(js)).href);
await e.default({module_or_path:await WebAssembly.compile(await readFile(wasmPath))});
assert(e.load_card_database(await readFile(dataPath))>36000);
const config=e.getFormatRegistry().find(x=>x.format==='Commander').default_config;
const deck=(commander,main_deck)=>({commander:[commander],main_deck,sideboard:[]});
const decks=[
 deck('Fynn, the Fangbearer',['Arcane Lighthouse','Gladecover Scout',...Array(97).fill('Forest')]),
 deck("Yeva, Nature's Herald",[...Array(48).fill('Forest'),'Silhana Ledgewalker','Gladecover Scout',...Array(49).fill('Snow-Covered Forest')]),
 deck('Bristly Bill, Spine Sower',[...Array(14).fill('Forest'),'Blurred Mongoose',...Array(2).fill('Wastes'),"Gaea's Gift",...Array(81).fill('Snow-Covered Forest')]),
 deck('Rograkh, Son of Rohgahh',Array(99).fill('Mountain')),
];
for(const d of decks){
 const verdict=e.evaluate_deck_compatibility_js({...d,selected_format:'Commander',selected_match_type:'Bo1',player_count:4,summary_only:false});
 assert.equal(verdict.selected_format_compatible,true,JSON.stringify(verdict));
 if(d===decks[0])assert(!verdict.coverage.unsupported_cards.some(c=>c.name==='Arcane Lighthouse'),JSON.stringify(verdict.coverage));
}
const seed=199;
e.clear_game_state();
e.initialize_game({player:decks[0],opponent:decks[1],ai_decks:decks.slice(2),ai_difficulties:['Medium','Medium','Medium']},seed,config,{match_type:'Bo1'},4,0);
const s=()=>e.get_game_state().state;
const exact=()=>JSON.parse(e.export_game_state_json()).state;
const initial=exact();
const id=(name,owner)=>Object.values(initial.objects).find(o=>o.name===name&&o.owner===owner).id;
const lighthouse=id('Arcane Lighthouse',0), own=id('Gladecover Scout',0),
      enemy=id('Silhana Ledgewalker',1), late=id('Gladecover Scout',1), yeva=id("Yeva, Nature's Herald",1),
      shroud=id('Blurred Mongoose',2), gift=id("Gaea's Gift",2);
for(const [seat,fixture] of [[0,lighthouse],[0,own],[1,enemy],[1,late],[2,shroud],[2,gift]]){
 assert(initial.players[seat].hand.includes(fixture),'test card must be in seeded opening hand');
}
const hex=(g,id)=>g.objects[id]?.keywords?.includes('Hexproof');
const veil=(g,id)=>g.objects[id]?.keywords?.includes('Shroud');
const submit=(p,action)=>{let r=e.submit_action(p,action);assert.equal(r.status,'applied',JSON.stringify({p,action,status:r.status,r}));};
for(let p=0;p<4;p++)submit(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
let activated=false,activationTurn=null,settled=false,lateCast=false,giftCast=false,giftResolved=false,done=false;
for(let actions=0;actions<2000;actions++){
 const g=s(),q=g.waiting_for,p=q.data?.player??q.data?.pending?.[0]?.player;
 const on=id=>g.objects[id]?.zone==='Battlefield';
 const untappedForests=owner=>Object.values(g.objects).filter(o=>o.zone==='Battlefield'&&o.controller===owner&&o.name.endsWith('Forest')&&!o.tapped).length;
 const legal=e.get_legal_actions_for_viewer_js(p).actions;
 if(activated&&!settled&&g.stack.length===0&&q.type==='Priority'){
    assert.equal(g.turn_number,activationTurn);
    assert(g.objects[lighthouse].tapped);
    assert(hex(g,own),'own hexproof unaffected');
    assert(!hex(g,enemy),'opponent hexproof removed');
    assert(!veil(g,shroud),'opponent shroud removed');
    settled=true;
 }
 if(lateCast&&on(late)){
    assert(hex(g,late),'a creature entering later is outside the frozen application population');
 }
 if(giftCast&&!giftResolved&&g.objects[gift]?.zone==='Graveyard'&&g.stack.length===0&&q.type==='Priority'){
    assert(on(shroud)&&!hex(g,shroud)&&!veil(g,shroud));
    assert(g.objects[shroud].keywords.includes('Trample'),'other keywords still granted');
    assert(g.objects[shroud].keywords.includes('Reach'),'other keywords still granted');
    assert(g.objects[shroud].keywords.includes('Indestructible'),'other keywords still granted');
    assert.equal(g.objects[shroud].counters?.P1P1,1);
    const state=exact();
    const installed=state.transient_continuous_effects.filter(t=>t.affected?.id===shroud);
    assert(!installed.some(t=>t.modifications?.some(m=>m.type==='AddKeyword'&&m.keyword==='Hexproof')),
        'a denied resolving keyword effect must never be created, not just hidden while denial lasts');
    giftResolved=true;
 }
 if(settled&&lateCast&&on(late)&&giftResolved&&g.turn_number!==activationTurn&&q.type==='Priority'){
    assert(hex(g,own)&&hex(g,enemy)&&hex(g,late)&&veil(g,shroud),'printed keywords restored; late creature still unaffected');
    console.log(JSON.stringify({seed,actions,activationTurn,opponentHexproofRemoved:true,opponentShroudRemoved:true,lateCreatureRetained:true,otherKeywordsGranted:true,deniedGrantNeverCreated:true,restoredAtCleanup:true}));
    done=true;break;
 }
 let action;
 if(q.type==='Priority'){
    if(g.active_player===p&&!activated){
      if(p===0) action=legal.find(a=>a.type==='PlayLand'&&a.data.object_id===lighthouse)??legal.find(a=>a.type==='PlayLand');
      else action=legal.find(a=>a.type==='PlayLand');
      if(!action&&p===0&&!on(own))action=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===own);
      if(!action&&p===1){action=legal.find(a=>a.type==='CastSpell'&&[enemy,yeva].includes(a.data.object_id));}
      if(!action&&p===2)action=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===shroud);
      if(!action&&p===0&&on(lighthouse)&&on(own)&&on(enemy)&&on(shroud)&&on(yeva)&&untappedForests(1)>=1&&untappedForests(2)>=2){
        assert(hex(g,own)&&hex(g,enemy)&&veil(g,shroud),'printed keywords are present before activation');
        if(exact().players[1].hand.includes(late)&&exact().players[2].hand.includes(gift)){
          action=legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===lighthouse&&a.data.ability_index===1);
          if(action){activated=true;activationTurn=g.turn_number;}
        }
      }
    }
    if(!action&&settled&&p===1&&!lateCast){
       action=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===late);
       if(action)lateCast=true;
    }
    if(!action&&settled&&p===2&&!giftCast){
       action=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===gift);
       if(action)giftCast=true;
    }
    action??=legal.find(a=>a.type==='PassPriority');
 }else if(q.type==='TargetSelection'&&giftCast&&!giftResolved){
   action=legal.find(a=>a.type==='ChooseTarget'&&a.data.target?.Object===shroud);
   assert(action,'previously shrouded creature can now be legally targeted');
 }else if(q.type==='DeclareAttackers')action={type:'DeclareAttackers',data:{attacks:[]}};
 else if(q.type==='DeclareBlockers')action={type:'DeclareBlockers',data:{assignments:[]}};
 else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice'){
   const state=exact();action={type:'SelectCards',data:{cards:q.data.cards.filter(x=>/Forest|Mountain|Wastes/.test(state.objects[x]?.name)).slice(0,q.data.count??(state.players[p].hand.length-7))}};
 }
 else action=legal[0];
 assert(action,JSON.stringify({q,p,legal,actions,activated,settled,lateCast,giftCast}));submit(p,action);
}
assert(done,JSON.stringify({activated,settled,lateCast,giftCast,giftResolved}));
e.clear_game_state();
