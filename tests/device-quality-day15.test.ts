/* Device quality, day 15 (Jan 1, 2027): modules-campus-edge — uplink, extension and
   WAN interface modules for campus switches and edge routers. Finite scope per host is
   docs/MODULE-SCOPE.md (set once today from the vendor data sheets).
   Sources: Cisco Catalyst 9300 / 9200 data sheets; Juniper EX4300 / EX4400 data sheets
   (host fit re-checked today against the EX Series module guide); Cisco Serial NIM data
   sheet; Juniper SRX1500 data sheet (Mini-PIMs scoped out: WAN-circuit simulation). */
import assert from 'node:assert/strict';
import test from 'node:test';
import {make,parseBoard,serializeBoard,blank,ports,type Device} from '../src/board.ts';
import {panelSpec,MODULE_BAYS,MODULE_CARDS,bayCard} from '../src/panels.ts';
import {moduleOfPort,moduleSlots,seatModule,removeModule,moduleChoices,availablePorts} from '../src/anatomy.ts';
import {specByKey,faceplateCounts} from '../src/specs/index.ts';
import {LAYOUT_REV} from '../src/boardMigrate.ts';
import {dev,board,link,show,newRt} from './enterprise-kit.ts';

const jdev=(modelKey:string,slot:string,card?:string)=>({...make('switch',0),id:'c',name:'C',modelKey,...(card?{hw:{modules:[{slot,installed:true,model:card}]}}:{})}) as Device;
const uplinks=(d:Device)=>panelSpec(d).jacks.filter(j=>j.slot&&/^Fo/.test(j.slot)).map(j=>j.label);

test('day 15: scope — every host offers exactly its MODULE-SCOPE.md list, nothing else',()=>{
 const scope:Record<string,string[]>={
  'c9300-48p':['C9300-NM-8X','C9300-NM-4G','C9300-NM-4M','C9300-NM-2Q','C9300-NM-2Y','C9300-NM-BLANK'],
  'c9300x-48hx':['C9300X-NM-8Y','C9300X-NM-2C','C9300X-NM-4C','C9300X-NM-8M','C9300-NM-BLANK'],
  'c9200-48p':['C9200-NM-4X','C9200-NM-4G','C9200-NM-BLANK'],
  'ex4300-48p':['EX-UM-4X4SFP','EX-UM-BLANK'],
  'ex4400-48p':['EX4400-EM-4Y','EX4400-EM-4S','EX4400-EM-1C','EX4400-EM-BLANK'],
  'c8300-2n2s-4t2x':['NIM-BLANK','NIM-2T','NIM-4T'],
 };
 for(const [m,want] of Object.entries(scope)){
  const got=[...new Set(MODULE_BAYS[m].flatMap(b=>b.options))];
  assert.deepEqual([...got].sort(),[...want].sort(),m);
  for(const p of got)assert.ok(MODULE_CARDS[p]&&specByKey(p),`${m}: ${p} needs a card and a spec record`);
 }
 assert.equal(MODULE_BAYS['srx1500'],undefined,'srx1500: Mini-PIMs scoped out, no bay');
});

test('day 15: facts — the Juniper cards carry the data-sheet ports, connectors and speeds',()=>{
 const um=MODULE_CARDS['EX-UM-4X4SFP'];assert.equal(um.ports.reduce((t,g)=>t+g.n,0),4);assert.ok(um.ports.every(g=>g.conn==='SFP+'));
 const y=MODULE_CARDS['EX4400-EM-4Y'];assert.equal(y.ports.reduce((t,g)=>t+g.n,0),4);assert.ok(y.ports.every(g=>g.conn==='SFP28'));
 const s=MODULE_CARDS['EX4400-EM-4S'];assert.equal(s.ports.reduce((t,g)=>t+g.n,0),4);assert.ok(s.ports.every(g=>g.conn==='SFP+'));
 const c=MODULE_CARDS['EX4400-EM-1C'];assert.equal(c.ports.reduce((t,g)=>t+g.n,0),1);assert.equal(c.ports[0].conn,'QSFP28');
 for(const [k,want] of [['ex-um-4x4sfp','datasheet'],['ex4400-em-4s','datasheet'],['ex4400-em-4y','datasheet'],['ex4400-em-1c','datasheet']] as const)
  assert.equal(specByKey(k)!.confidence,want,k);
 assert.equal(specByKey('EX-UM-4X4SFP')!.ports![0].count,4);
 assert.deepEqual(specByKey('EX4400-EM-4Y')!.ports![0].speedsG,[1,10,25]);
 assert.deepEqual(specByKey('EX4400-EM-1C')!.ports![0].speedsG,[40,100]);
});

test('day 15: the seated module decides the uplinks; each port knows its bay',()=>{
 assert.deepEqual(uplinks(jdev('ex4300-48p','PIC2')),['xe-0/2/0','xe-0/2/1','xe-0/2/2','xe-0/2/3'],'ex4300 default');
 const d4s=jdev('ex4400-48p','EM','EX4400-EM-4S');
 assert.ok(uplinks(d4s).every(l=>/^xe-0\/2\/[0-3]$/.test(l))&&uplinks(d4s).length===4,`EM-4S: ${uplinks(d4s)}`);
 const d1c=jdev('ex4400-48p','EM','EX4400-EM-1C');
 assert.deepEqual(uplinks(d1c),['et-0/2/0']);
 assert.deepEqual(uplinks(jdev('ex4400-48p','EM','EX4400-EM-BLANK')),[]);
 assert.equal(bayCard(jdev('ex4300-48p','PIC2'),'PIC2')!.pid,'EX-UM-4X4SFP');
 assert.equal(moduleOfPort(jdev('ex4400-48p','EM'),'Fo1'),'EM');
 assert.equal(moduleOfPort(jdev('ex4300-48p','PIC2'),'Fo4'),'PIC2');
 assert.match(panelSpec(d4s).model,/EX4400-EM-4S/);
 assert.match(panelSpec(jdev('ex4300-48p','PIC2','EX-UM-BLANK')).model,/EX-UM-BLANK/);
 assert.match(moduleSlots(jdev('ex4400-48p','EM','EX4400-EM-1C'))[0].model,/EX4400-EM-1C/);
});

test('day 15: fit — a bay refuses cards from the other vendor (options never list them)',()=>{
 assert.ok(!MODULE_BAYS['ex4300-48p'][0].options.some(p=>p.startsWith('EX4400-EM')),'no EX4400 card in the EX4300 bay');
 assert.ok(!MODULE_BAYS['ex4400-48p'][0].options.some(p=>p.startsWith('EX-UM')),'no EX4300 card in the EX4400 bay');
 assert.ok(!MODULE_BAYS['c9300-48p'][0].options.some(p=>p.startsWith('EX')),'no Juniper card in the Catalyst bay');
 assert.ok(moduleChoices(jdev('ex4400-48p','EM'),'EM').map(c=>c.pid).includes('EX4400-EM-1C'));
});

test('day 15: works — EM-4Y links come up at 25G, EM-1C at 100G, removal drops the ports',()=>{
 const rt=newRt();
 let b=board([dev('switch','a','A','ex4400-48p'),dev('switch','z','Z','ex4400-48p')]);
 b=link(b,'a','xe-0/2/0','z','xe-0/2/0');
 assert.match(show(b,'a','show interfaces xe-0/2/0',rt),/Physical link is Up[\s\S]*Speed: 25Gbps/);
 const c1={...dev('switch','a','A','ex4400-48p'),hw:{modules:[{slot:'EM',installed:true,model:'EX4400-EM-1C'}]}} as Device;
 const c2={...dev('switch','z','Z','ex4400-48p'),hw:{modules:[{slot:'EM',installed:true,model:'EX4400-EM-1C'}]}} as Device;
 let q=board([c1,c2]);q=link(q,'a','et-0/2/0','z','et-0/2/0');
 assert.match(show(q,'a','show interfaces et-0/2/0',rt),/Physical link is Up[\s\S]*Speed: 100Gbps/);
 const out=removeModule(c1,'EM');
 assert.ok(!availablePorts({...c1,...out} as Device).includes('Fo1'),'removed module: its ports go dark');
});

test('day 15: c8300 — seating a serial NIM draws its Smart Serial ports, blanks draw none',()=>{
 const c={...make('router',0),id:'c',name:'C',modelKey:'c8300-2n2s-4t2x'} as Device;
 const b={...blank(),devices:[c]};
 assert.equal(panelSpec(c).jacks.filter(j=>j.type==='serial').length,0);
 const t2={...c,...seatModule(b,c,'NIM1','NIM-2T').device} as Device;
 assert.deepEqual(panelSpec(t2).jacks.filter(j=>j.type==='serial').map(j=>j.label.split(' · ')[0]),['Serial0/1/0','Serial0/1/1']);
 const t4={...c,...seatModule(b,c,'NIM2','NIM-4T').device} as Device;
 assert.deepEqual(panelSpec(t4).jacks.filter(j=>j.type==='serial').map(j=>j.label.split(' · ')[0]),['Serial0/2/0','Serial0/2/1','Serial0/2/2','Serial0/2/3']);
 assert.ok(parseBoard(serializeBoard({...b,devices:[t2]})).devices.length,'seated-NIM board reopens');
});
test('day 15: old saves — defaults keep every port and cable; LAYOUT_REV stays 8',()=>{
 assert.equal(LAYOUT_REV,8);
 for(const [m,fo] of [['ex4300-48p',['Fo1','Fo2','Fo3','Fo4']],['ex4400-48p',['Fo1','Fo2','Fo3','Fo4','Fo5','Fo6']]] as const){
  const c={...make('switch',0),id:'c',name:'C',modelKey:m} as Device;
  const before=ports(c);
  assert.equal(before.filter(p=>/^Cu/.test(p)).length,48,`${m}: 48 access ports`);
  assert.deepEqual(before.filter(p=>/^Fo/.test(p)),[...fo],`${m}: uplink slots`);
  const b={...blank(),devices:[c]};
  const rt=parseBoard(serializeBoard(b));
  assert.deepEqual(ports(rt.devices[0] as Device),before,`${m}: round-trip keeps ports`);
  const Sul=faceplateCounts(c);
  assert.deepEqual(Sul.panel,Sul.spec,`${m}: panel draws exactly the spec ports`);
 }
 const c={...make('switch',0),id:'c',name:'C',modelKey:'ex4400-48p',hw:{modules:[{slot:'EM',installed:true,model:'EX4400-EM-4S'}]}} as Device;
 const b={...blank(),devices:[c]};
 assert.ok(parseBoard(serializeBoard(b)).devices.length,'swapped-module board reopens');
});
