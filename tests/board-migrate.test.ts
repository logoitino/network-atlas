import assert from 'node:assert/strict';
import test from 'node:test';
import {make,blank,dataPorts,parseBoard,serializeBoard,type Board,type Device} from '../src/board.ts';
import {plugCable} from '../src/liveGuide.ts';
import {seatModule} from '../src/anatomy.ts';
import {linkDetail} from '../src/hardware.ts';
import {portDisplayName} from '../src/portNames.ts';

/* C9400X-SUP-2 went from 8 × SFP28 + 2 × QSFP28 to 4 + 4 on Dec 23, 2026. A layout with one bad port is refused whole,
   so boards saved before that must be moved across: each JSON below loaded with the old faceplate. */
const sup=(slot='SUP3')=>({modules:[{slot,installed:true,model:'C9400X-SUP-2'}]});
const dev=(id:string,x:number,o:Partial<Device>={})=>({...make('switch',0),id,name:id.toUpperCase(),modelKey:'c9407r',x,hw:sup(),...o}) as Device;
const cable=(id:string,p:string,q:string,type:string,a='core',b='peer')=>({id,a:{device:a,port:p},b:{device:b,port:q},media:'fiber',type}) as Board['cables'][number];
const two=(o:Partial<Device>={},cables:Board['cables']=[])=>JSON.stringify({...blank(),devices:[dev('core',90,o),dev('peer',400,o)],cables});
const up=(b:Board,i=0)=>JSON.stringify(linkDetail(b,b.cables[i]));

test('sup2 migration: a 100G link on the old ports 9/10 opens on the new ports 5/6 and stays up',()=>{
 const b=parseBoard(two({optics:{Fo1309:'LR4'},disabled:['Fo1310'],portProfiles:{Fo1309:{mode:'trunk',allowed:'1-10'}},net:{ifaces:{Fo1310:{ip:'10.0.0.1',mask:'255.255.255.0',routed:true}}} as never},[cable('c1','Fo1309','Fo1309','os2-lc-lc')]));
 const d=b.devices[0];
 assert.deepEqual([b.cables[0].a.port,b.cables[0].b.port],['Fo1305','Fo1305']);
 assert.equal(portDisplayName(d,'Fo1305'),'HundredGigE3/0/5');
 assert.equal(d.optics?.Fo1305,'LR4');assert.deepEqual(d.disabled,['Fo1306']);assert.equal(d.portProfiles?.Fo1305?.mode,'trunk');
 assert.equal((d.net as {ifaces:Record<string,{ip?:string}>}).ifaces.Fo1306.ip,'10.0.0.1');
 assert.match(up(b),/"(up|ok|carrier)":true/);
});
test('sup2 migration: 25G parts on the old ports 5–8 move to a free 25G port with their config',()=>{
 for(const [type,optic] of [['sfp28-dac','DAC'],['om4-lc-lc','SR']] as const){
  const b=parseBoard(two({optics:{Fo1305:optic},portProfiles:{Fo1305:{mode:'access',vlan:20}}},[cable('c1','Fo1305','Fo1305',type)]));
  assert.equal(b.cables[0].a.port,'Fo1301',type);assert.equal(b.devices[1].optics?.Fo1301,optic);
  assert.deepEqual(b.devices[0].portProfiles?.Fo1301,{mode:'access',vlan:20});assert.match(up(b),/"(up|ok|carrier)":true/,type);
 }
});
test('sup2 migration: more than four 25G links keeps four, unplugs the rest and says so on the map',()=>{
 const ps=[1,2,3,4,5,6].map(n=>`Fo130${n}`),b=parseBoard(two({optics:Object.fromEntries(ps.map(p=>[p,'SR'])) as never},ps.map((p,i)=>cable(`c${i}`,p,p,'om4-lc-lc'))));
 assert.deepEqual(b.cables.map(c=>c.a.port),['Fo1301','Fo1302','Fo1303','Fo1304']);
 assert.ok(b.notes?.some(n=>/CORE SUP3:.*four 25G uplinks.*2 cables unplugged/.test(n.text)),JSON.stringify(b.notes));
});
test('sup2 migration: the second supervisor bay (SUP4) moves too, and only the seated SUP-2 is touched',()=>{
 const o={hw:sup('SUP4'),optics:{Fo1409:'LR4'}} as Partial<Device>;
 const b=parseBoard(two(o,[cable('c1','Fo1409','Fo1409','os2-lc-lc')]));assert.equal(b.cables[0].b.port,'Fo1405');
 const y=parseBoard(two({hw:{modules:[{slot:'SUP3',installed:true,model:'C9400-SUP-1XL-Y'}]},optics:{Fo1305:'SR'}},[cable('c1','Fo1305','Fo1305','om4-lc-lc')]));
 assert.equal(y.cables[0].a.port,'Fo1305','SUP-1XL-Y really has ports 5–8');
});
test('sup2 migration: a board saved with the corrected card is left exactly as it was',()=>{
 const now=(s:string)=>serializeBoard(JSON.parse(s)); // as the app saves it
 const raw=two({optics:{Fo1305:'LR4',Fo1301:'SR'},disabled:['Fo1308'],portProfiles:{Fo1307:{mode:'trunk',allowed:'1-10'}}},[cable('c1','Fo1305','Fo1305','os2-lc-lc'),cable('c2','Fo1301','Fo1301','om4-lc-lc')]);
 const b=parseBoard(now(raw.replaceAll('"allowed":"1-10"','"allowed":[1,2]')));assert.deepEqual(b.cables.map(c=>c.a.port),['Fo1305','Fo1301']);assert.deepEqual(b.devices[0].disabled,['Fo1308']);
 // a 100G port 5 used as a 4 × 25G breakout head stays the head; its leg lands on a 25G port
 const h=parseBoard(now(two({},[cable('b1','Fo1305','Fo1301','qsfp28-4x25g-dac')])));assert.equal(h.cables[0].a.port,'Fo1305');
 const again=parseBoard(serializeBoard(h));assert.equal(again.cables[0].a.port,'Fo1305');
});
test('sup2 migration: a migrated board saves and reopens unchanged',()=>{
 const b=parseBoard(two({optics:{Fo1309:'LR4',Fo1305:'SR'}},[cable('c1','Fo1309','Fo1309','os2-lc-lc'),cable('c2','Fo1305','Fo1305','om4-lc-lc')]));
 const s=serializeBoard(b);assert.equal(serializeBoard(parseBoard(s)),s);
});

/* Day 6 (same date): the 7808R3 grew from 13RU to 16RU and the 720XP-48TXH gained four SFP28 uplinks ahead of its 100G pair. */
const rack=(id:string,units=42)=>({id,name:id.toUpperCase(),units});
const racked=(unit:number,others:[string,number][],units=42)=>parseBoard(JSON.stringify({...blank(),racks:[rack('r1',units)],devices:[dev('big',90,{modelKey:'arista-7808r3',hw:undefined,rack:'r1',unit}),...others.map(([id,u],i)=>dev(id,300+i*100,{modelKey:'c9300-48p',hw:undefined,rack:'r1',unit:u}))]}));
test('7808R3 migration: a rack that was full at 13U opens, with the chassis in the nearest gap that takes 16U',()=>{
 const b=racked(1,[['top',14]]);assert.deepEqual(b.devices.map(d=>[d.rack,d.unit]),[['r1',15],['r1',14]]);assert.ok(b.notes?.some(n=>/BIG: a 7808R3 is 16U.*Moved to U15/.test(n.text)));
 const t=racked(30,[]);assert.equal(t.devices[0].unit,27,'top of a 42U rack');
});
test('7808R3 migration: with no 16U gap left it is unracked, never refused; a good position is untouched',()=>{
 const b=racked(1,[['top',14]],24);assert.equal(b.devices[0].rack,'');assert.ok(b.notes?.some(n=>/taken out of the rack/.test(n.text)));
 const ok=racked(1,[['top',17]]);assert.equal(ok.devices[0].unit,1);assert.equal(ok.notes,undefined);
});
test('720XP-48TXH migration: 100G links on the old Ethernet49/50 slots move to 53/54 and stay up',()=>{
 for(const [optic,type] of [['LR4','os2-lc-lc'],['DAC100','qsfp28-dac']] as const){
  const x=(id:string,at:number)=>dev(id,at,{modelKey:'arista-720xp-48txh',hw:undefined,optics:{Fo1:optic} as never,portProfiles:{Fo2:{mode:'trunk',allowed:'1-10'}}});
  const b=parseBoard(JSON.stringify({...blank(),devices:[x('core',90),x('peer',400)],cables:[cable('c1','Fo1','Fo1',type)]}));
  assert.equal(b.cables[0].a.port,'Fo5',type);assert.equal(b.cables[0].b.port,'Fo5',type);assert.equal(b.devices[0].portProfiles?.Fo6?.mode,'trunk');assert.match(up(b),/"up":true/,type);
  const s=serializeBoard(b);assert.equal(serializeBoard(parseBoard(s)),s);
 }
 const n=dev('new',90,{modelKey:'arista-720xp-48txh',hw:undefined,optics:{Fo1:'SR',Fo5:'LR4'} as never});
 assert.deepEqual(parseBoard(JSON.stringify({...blank(),devices:[n]})).devices[0].optics,{Fo1:'SR',Fo5:'LR4'},'25G in Ethernet49 is the corrected faceplate');
});

/* Round 2 of the review: saves the first version of the migration broke. */
const plug=(b:Board,a:string,p:string,c:string,q:string,t:string)=>{const r=plugCable(b,{device:a,port:p},{device:c,port:q},t as never);assert.ok(r.board,`${p} ${t}: ${r.reason}`);return r.board!;};
const swap=(b:Board,id:string,slot:string,pid:string)=>{const d=b.devices.find(x=>x.id===id)!,r=seatModule(b,d,slot,pid);return {...b,cables:b.cables.filter(c=>!r.dropCables.includes(c.id)),devices:b.devices.map(x=>x.id===id?{...x,...r.device}:x)};};
test('a save from the corrected app is never migrated: SUP-1XL-Y swapped for a SUP-2, stray 25G optic, 100G on ports 6 and 7',()=>{
 for(const [port,type] of [['Fo1306','qsfp28-dac'],['Fo1307','os2-lc-lc']] as const){
  let b:Board={...blank(),devices:[dev('core',90,{hw:{modules:[{slot:'SUP3',installed:true,model:'C9400-SUP-1XL-Y'}]}}),dev('peer',300,{modelKey:'c9300-48p',hw:undefined}),dev('spine',500,{modelKey:'nexus-9336c-fx2',hw:undefined})]};
  b=plug(b,'core','Fo1305','peer','Fo1','om4-lc-lc');b=swap(b,'core','SUP3','C9400X-SUP-2');b=plug(b,'core',port,'spine','Fo1',type);
  const n=b.cables.findIndex(c=>[c.a.port,c.b.port].includes(port)),was=up(b,n),r=parseBoard(serializeBoard(b));
  assert.deepEqual(r.cables.map(c=>[c.a.port,c.b.port]),b.cables.map(c=>[c.a.port,c.b.port]),type);assert.equal(up(r,n),was);assert.equal(r.notes,undefined);
 }
});
test('48TXH re-cabled on v36: the old 100G link takes the free 100G port, and with none free it stays where it is',()=>{
 const x=(id:string,at:number,optics:object)=>dev(id,at,{modelKey:'arista-720xp-48txh',hw:undefined,optics:optics as never}),s=dev('spine',500,{modelKey:'nexus-9336c-fx2',hw:undefined,optics:{Fo1:'LR4',Fo2:'LR4',Fo3:'LR4'} as never});
 const go=(optics:object,cables:Board['cables'])=>parseBoard(JSON.stringify({...blank(),devices:[x('core',90,optics),s],cables}));
 const one=go({Fo1:'LR4',Fo5:'LR4'},[cable('c1','Fo1','Fo1','os2-lc-lc','core','spine'),cable('c2','Fo5','Fo3','os2-lc-lc','core','spine')]);
 assert.deepEqual(one.cables.map(c=>c.a.port),['Fo6','Fo5']);assert.match(up(one),/"up":true/);
 const full=go({Fo1:'LR4',Fo5:'LR4',Fo6:'LR4'},[cable('c1','Fo1','Fo1','os2-lc-lc','core','spine'),cable('c2','Fo5','Fo2','os2-lc-lc','core','spine'),cable('c3','Fo6','Fo3','os2-lc-lc','core','spine')]);
 assert.deepEqual(full.cables.map(c=>c.a.port),['Fo1','Fo5','Fo6']);
});
test('sup2 migration: a live link never lands on a shut port, and a breakout moves the same way whichever chassis is listed first',()=>{
 const b=parseBoard(two({optics:{Fo1305:'SR'},disabled:['Fo1301','Fo1302','Fo1303','Fo1304']},[cable('c1','Fo1305','Fo1305','om4-lc-lc')]));assert.match(up(b),/"up":true/);
 for(const order of [['leg','head'],['head','leg']]){
  const r=parseBoard(JSON.stringify({...blank(),devices:order.map((i,k)=>dev(i,90+k*300)),cables:[cable('b1','Fo1309','Fo1305','qsfp28-4x25g-dac','head','leg')]}));
  assert.deepEqual([r.cables[0].a.port,r.cables[0].b.port],['Fo1305','Fo1301'],order.join());assert.match(up(r),/"up":true/,order.join());
 }
});
test('a smaller line card in the slot: optics and settings left on ports it does not have do not make the save unreadable',()=>{
 let b:Board={...blank(),devices:[dev('core',90,{hw:{modules:[{slot:'LC7',installed:true,model:'C9400-LC-48XS'}]}})]};
 const last=dataPorts(b.devices[0]).filter(p=>/^Fo17\d\d$/.test(p)).at(-1)!,first='Fo1701';
 b.devices[0]={...b.devices[0],optics:{[last]:'SR',[first]:'SR'},disabled:[last],portProfiles:{[last]:{mode:'access',vlan:9},[first]:{mode:'access',vlan:9}}};
 for(const pid of ['C9400-LC-24S','C9400-LC-BLANK']){const r=parseBoard(serializeBoard(swap(b,'core','LC7',pid))).devices[0];assert.equal(r.optics?.[last],undefined);assert.deepEqual(r.disabled,[]);if(pid==='C9400-LC-24S')assert.deepEqual(r.portProfiles?.[first],{mode:'access',vlan:9});}
 assert.throws(()=>parseBoard(JSON.stringify({...blank(),devices:[dev('fixed',90,{modelKey:'c9500-48y4c',hw:undefined,disabled:['Fo999']})]})),/Invalid or duplicate device/,'fixed switches stay strict');
});
test('an activity keeps its boards on the same revision as the board that carries it',()=>{
 const old={...blank(),devices:[dev('core',90,{optics:{Fo1309:'LR4'} as never})]},act={format:'network-atlas-activity',version:1,pages:[],items:[],initial:old,answer:old};
 const b=parseBoard(JSON.stringify({...blank(),activity:act}));const a=(b as {activity?:{initial:Board;answer:Board}}).activity!;
 assert.equal(a.initial.devices[0].optics?.Fo1305,'LR4');assert.equal(a.answer.devices[0].optics?.Fo1305,'LR4');
 const fresh={...blank(),activity:{...act,initial:{...blank(),devices:[dev('core',90,{disabled:['Fo1305']})]},answer:undefined}} as unknown as Board;
 const r=(parseBoard(serializeBoard(fresh)) as {activity?:{initial:Board}}).activity!;assert.deepEqual(r.initial.devices[0].disabled,['Fo1305']);assert.deepEqual(parseBoard(JSON.stringify(r.initial)).devices[0].disabled,['Fo1305']);
});
