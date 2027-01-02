/** CR 903.3, 115.1c, 608.2c, 122.1; actual browser rules-engine
 * test. A legal Commander game activates Forge against a real recently
 * cast commander. Creature and planeswalker cases exercise the separate
 * counter gates; old commanders must not become valid targets next turn.
 * Usage: node scripts/commander-forge-of-heroes-regression.mjs JS WASM DB
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [js, wasm, db, selectedCommander] = process.argv.slice(2);
assert(js && wasm && db);
const e = await import(pathToFileURL(resolve(js)).href);
await e.default({ module_or_path: await WebAssembly.compile(await readFile(wasm)) });
assert(e.load_card_database(await readFile(db)) > 36_000);
const config = e.getFormatRegistry().find(x => x.format === 'Commander').default_config;
const opponents = [
  { commander: ['Zurgo Bellstriker'], main_deck: Array(99).fill('Mountain'), sideboard: [] },
  { commander: ['Skrelv, Defector Mite'], main_deck: Array(99).fill('Plains'), sideboard: [] },
  { commander: ['Kytheon, Hero of Akros'], main_deck: Array(99).fill('Plains'), sideboard: [] },
];
const exact = () => JSON.parse(e.export_game_state_json()).state;
const s = () => e.get_game_state().state;
const seed = 593;
for (const { commander, basic, snow, requirement, loyalty } of [
  { commander: 'Isamaru, Hound of Konda', basic:'Plains', snow:'Snow-Covered Plains', requirement:1, loyalty:null },
  { commander: 'Daretti, Scrap Savant', basic:'Mountain', snow:'Snow-Covered Mountain', requirement:4, loyalty:3 },
]) {
  if (selectedCommander && commander !== selectedCommander) continue;
  const deck = { commander: ['Isamaru, Hound of Konda'], main_deck: [...Array(65).fill('Plains'), 'Forge of Heroes', ...Array(33).fill('Snow-Covered Plains')], sideboard: [] };
  // Forge may target ANY commander, including one controlled by an opponent.
  // Put the walker in seat 1 so its generic mana cannot accidentally tap seat
  // 0's Forge while paying the commander spell cost.
  const walker = loyalty !== null;
  const foe = walker ? {commander:[commander],main_deck:Array(99).fill(basic),sideboard:[]} : opponents[0];
  const caster = walker ? 1 : 0;
  const report = e.evaluate_deck_compatibility_js({ ...deck, selected_format:'Commander', selected_match_type:'Bo1', player_count:4, summary_only:false });
  assert(report.selected_format_compatible, JSON.stringify(report));
  assert(!report.coverage.unsupported_cards.some(card => card.name === 'Forge of Heroes'), JSON.stringify(report.coverage));
  e.clear_game_state();
  e.initialize_game({ player: deck, opponent: foe, ai_decks: opponents.slice(1), ai_difficulties:['Medium','Medium','Medium'] }, seed, config, { match_type:'Bo1' }, 4, 0);
  const initial = exact();
  const id = name => Object.values(initial.objects).find(o=>o.name===name).id;
  const forge=id('Forge of Heroes'), leader=id(commander);
  assert(initial.players[0].hand.includes(forge));
  function submit(player, action) {
    const result=e.submit_action(player,action);
    assert.equal(result.status,'applied',JSON.stringify({player,action,status:result.status}));
  }
  for(let i=0;i<4;i++) submit(i,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
  let cast=false, activated=false, resolved=false, activationTurn, castTurn, actions=0;
  for(;actions<1600;actions++) {
    const g=s(), q=g.waiting_for, player=q.data?.player ?? q.data?.pending?.[0]?.player;
    assert(player!=null,JSON.stringify(q));
    const on=card=>g.objects[card]?.zone==='Battlefield';
    const legal=e.get_legal_actions_for_viewer_js(player).actions;
    const activate=()=>legal.find(a=>a.type==='ActivateAbility'&&a.data.source_id===forge&&a.data.ability_index===1);
    if(activated&&!resolved&&g.stack.length===0) {
      const leaderObject=exact().objects[leader];
      assert(on(leader));
      assert(g.objects[forge].tapped);
      const row=leaderObject.counters;
      const counter = kind => row[kind]??0;
      if(loyalty===null) {
        assert.equal(counter('P1P1'),1,JSON.stringify(row));
        assert.equal(counter('loyalty'),0);
      } else {
        assert.equal(counter('loyalty'),loyalty+1,JSON.stringify(row));
        assert.equal(counter('P1P1'),0);
      }
      resolved=true;
    }
    let a;
    if(q.type==='Priority') {
      if(resolved && player===0 && g.active_player===0 && g.turn_number>activationTurn && !g.objects[forge].tapped) {
        assert(!activate(), 'old commander must not offer the Forge ability on a later turn');
        break;
      }
      a=player===0?legal.find(a=>a.type==='PlayLand'&&a.data.object_id===forge):null;
      a??=legal.find(a=>a.type==='PlayLand');
      if(!a&&!cast&&player===caster&&on(forge)) {
        const castAction=legal.find(a=>a.type==='CastSpell'&&a.data.object_id===leader);
        if(castAction) {
          a=castAction;
          cast=true;
          castTurn=g.turn_number;
        }
      }
      if(!a&&cast&&!activated&&player===0&&on(leader)) {
        a=activate();
        if(a) { activated=true;activationTurn=g.turn_number; }
        else if(g.objects[forge].tapped&&g.turn_number===castTurn) throw new Error('Forge spent unexpectedly');
      }
      a??=legal.find(a=>a.type==='PassPriority');
    } else if(q.type==='TargetSelection') {
      assert(activated&&!resolved);
      const targets=legal.filter(a=>a.type==='ChooseTarget');
      assert.deepEqual(targets.map(t=>t.data.target),[{Object:leader}]);
      a=targets[0];
    } else if(q.type==='DeclareAttackers') a={type:'DeclareAttackers',data:{attacks:[]}};
    else if(q.type==='DeclareBlockers') a={type:'DeclareBlockers',data:{assignments:[]}};
    else if(q.type==='DiscardToHandSize'||q.type==='DiscardChoice') a={type:'SelectCards',data:{cards:q.data.cards.slice(0,q.data.count)}};
    else a=legal[0];
    assert(a,JSON.stringify({q,player,cast,activated,resolved,actions}));
    submit(player,a);
  }
  assert(cast&&activated&&resolved&&actions<1600,JSON.stringify({commander,cast,activated,resolved,actions}));
  console.log(JSON.stringify({commander,actions,counters:exact().objects[leader].counters,recentOnly:true}));
  e.clear_game_state();
}
