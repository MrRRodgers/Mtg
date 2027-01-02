import fs from 'node:fs';import assert from 'node:assert/strict';import {pathToFileURL} from 'node:url';import {resolve} from 'node:path';
const [js,wasm,dbPath]=process.argv.slice(2);const e=await import(pathToFileURL(resolve(js)).href); e.initSync({module:fs.readFileSync(wasm)});assert(e.load_card_database(fs.readFileSync(dbPath))>36000);
const cfg={...e.getFormatRegistry().find(x=>x.format==='Commander').default_config,allow_debug_actions:true};
const ds=[['Valgavoth, Harrower of Souls','Mountain'],['Baral, Chief of Compliance','Island'],['Isamaru, Hound of Konda','Plains'],['Hope of Ghirapur','Wastes']].map(([c,l])=>({commander:[c],main_deck:Array(99).fill(l),sideboard:[]}));
const g=()=>JSON.parse(e.export_game_state_json()).state, legal=()=>e.get_legal_actions_for_viewer_js(0).actions;
function act(p,a){const r=e.submit_action(p,a);assert.equal(r.status,'applied',JSON.stringify({p,a,r}));}
function debug(type,data){act(0,{type:'Debug',data:{type,data}})}
function create(name,zone='Battlefield'){const prev=new Set(Object.keys(g().objects));debug('CreateCard',{card_name:name,owner:0,zone,run_etb:false,nonlegendary:false,creation_kind:'Card',count:1});return Object.values(g().objects).find(o=>!prev.has(String(o.id))).id}
const land={W:'Plains',U:'Island',B:'Swamp',R:'Mountain',G:'Forest'};
const cases=[['Daxos of Meletis','WU',1,'Azorius Signet'],['Dimir Cutpurse','UB',1,'Dimir Signet'],['Mayhem Devil','BR',1,'Rakdos Signet'],['Ghor-Clan Rampager','RG',2,'Gruul Signet'],['Loxodon Smiter','GW',1,'Selesnya Signet'],["Kingpin's Pet",'WB',1,'Orzhov Signet'],['Spellheart Chimera','UR',1,'Izzet Signet'],['Dreg Mangler','BG',1,'Golgari Signet'],['Skyknight Legionnaire','RW',1,'Boros Signet'],['Trygon Predator','GU',1,'Simic Signet'],['Rafiq of the Many','GWU',1,'Simic Signet'],['Fusion Elemental','WUBRG',0,'Rakdos Signet'],['Watchwolf','GW',0,'Selesnya Signet'],['Rhox War Monk','GWU',0,'Azorius Signet'],['Sprouting Thrinax','BRG',0,'Rakdos Signet'],['Sedraxis Specter','UBR',0,'Dimir Signet'],['Woolly Thoctar','RGW',0,'Gruul Signet'],['Boros Reckoner','RRW',0,'Boros Signet']];
let passed=0;const errors=[];
for(const [name,colors,generic,signet] of cases)for(const mode of ['lands','signet-and-rock','costed-only-necessary']){
 if(mode==='costed-only-necessary'&&(colors.length!==2||generic<1))continue;
 try{
 e.clear_game_state();e.initialize_game({player:ds[0],opponent:ds[1],ai_decks:ds.slice(2)},123,cfg,{match_type:'Bo1'},4,0);
 for(let p=0;p<4;p++)act(p,{type:'MulliganDecision',data:{choice:{type:'Keep'}}});
 let names=[...colors].map(c=>land[c]).concat(Array(generic).fill(land[colors[0]]));
 if(mode==='signet-and-rock')names.push('Mind Stone',signet);
 if(mode==='costed-only-necessary')names=[...Array(generic+1).fill(land[colors[0]]),'Mind Stone',signet];
 let ids=names.map(n=>create(n));let spell=create(name,'Hand');debug('SetPhase',{phase:'PreCombatMain',active_player:0});
 const cast=legal().find(a=>a.type==='CastSpell'&&a.data.object_id===spell);assert(cast,'not offered');assert.equal(cast.data.payment_mode.type,'Auto');
 act(0,cast);const paid=g();assert.equal(paid.waiting_for.type,'Priority');assert.equal(paid.stack.length,1);assert(paid.stack.some(s=>s.source_id===spell));
 for(let i=0;i<12&&g().stack.length;i++)act(g().waiting_for.data.player,{type:'PassPriority'});
 assert.equal(g().objects[spell].zone,'Battlefield');console.log('MULTICOLOR_PASS',name,mode,JSON.stringify(ids.map(id=>[paid.objects[id].name,paid.objects[id].tapped])));passed++;
 }catch(err){errors.push([name,mode,String(err),g().waiting_for.type]);console.log('MULTICOLOR_FAIL',JSON.stringify(errors.at(-1)));}
}
console.log('MATRIX_RESULT',JSON.stringify({passed,failures:errors}));assert.equal(errors.length,0);
