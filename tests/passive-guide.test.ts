import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {deviceChecklist,liveSuggestion,passiveRole} from '../src/liveGuide.ts';
import {plug} from '../src/exercises/kit.ts';

const R={id:'rk',name:'Rack A01',units:42};
const P=(id:string,model:string,unit:number,o:Partial<Device>={}):Device=>({...make('patch',0),id,name:id.toUpperCase(),modelKey:model as never,rack:'rk',unit,...o});
const sw:Device={...make('switch',1),id:'sw',name:'SW1',rack:'rk',unit:40};
const B=(devices:Device[],racks=[R]):Board=>({...blank(),racks,devices});

test('#21 passive hardware never shows power/"cable it"; each gets a placement checklist',()=>{
 const items=[P('blk','blank-1u-toolless',20),P('hcm','hcm-1u',39),P('vcm','vcm-6in',1,{zeroU:{side:'left'}} as Partial<Device>),P('shf','shelf-1u-cantilever',30)];
 for(const x of items){assert.ok(passiveRole(x),x.modelKey);const l=deviceChecklist(B([sw,...items]),x);assert.ok(l.length>=2,x.id);
  for(const i of l)assert.doesNotMatch(i.label,/cable it|power|cabled|links up/i,`${x.id}: ${i.label}`);
  const s=liveSuggestion(B([sw,...items]),{device:x.id});assert.doesNotMatch(s.title+s.body,/cable it|Cable .* with|cord PSU/i,`${x.id}: ${s.title}`);}
 const lbl=(id:string)=>deviceChecklist(B([sw,...items]),items.find(x=>x.id===id)!).map(i=>i.label).join(' | ');
 assert.match(lbl('blk'),/Covers empty U for airflow/);assert.match(lbl('hcm'),/Route cables through it/);assert.match(lbl('vcm'),/Route cables through it/);assert.match(lbl('shf'),/Place a desktop unit on it/);
});

test('placement checks become done when the real situation is right',()=>{
 const hcm=P('hcm','hcm-1u',39),host:Device={...make('workstation',2),id:'pc',name:'PC',x:100,y:400};
 let b=B([sw,hcm,host]);assert.equal(deviceChecklist(b,hcm).find(i=>i.label==='Route cables through it')!.done,false);
 b=plug(b,'pc','Cu1','sw','Cu1','cat6-ethernet');assert.equal(deviceChecklist(b,hcm).find(i=>i.label==='Route cables through it')!.done,true);
 assert.equal(deviceChecklist(b,hcm).find(i=>i.label==='Next to a switch or patch panel')!.done,true);
 const blk=P('blk','blank-1u-toolless',20);assert.equal(deviceChecklist(B([blk],[{...R,blanking:false}]),blk).find(i=>/airflow/.test(i.label))!.done,false);
 assert.equal(deviceChecklist(B([blk]),blk).find(i=>/airflow/.test(i.label))!.done,true);
 const shf=P('shf','shelf-1u-cantilever',30),gw:Device={...make('router',3),id:'gw',name:'GW-1',modelKey:'ucg-max' as never,rack:'rk',unit:31};
 assert.equal(deviceChecklist(B([shf]),shf).find(i=>/desktop/.test(i.label))!.done,false);assert.equal(deviceChecklist(B([shf,gw]),shf).find(i=>/desktop/.test(i.label))!.done,true);
 const loose=P('l','hcm-1u',1,{rack:'',unit:1});assert.equal(deviceChecklist(B([loose]),loose)[0].done,false);
 const done=liveSuggestion(B([shf,gw]),{device:'shf'});assert.match(done.title,/is in place/);assert.match(done.body,/Nothing to power or configure/);
});

test('board-level guide does not flag passive items as "isn\'t connected"',()=>{
 const s=liveSuggestion(B([P('blk','blank-1u-toolless',20),P('hcm','hcm-1u',39)]),{});assert.doesNotMatch(s.title,/isn't connected/);
});
