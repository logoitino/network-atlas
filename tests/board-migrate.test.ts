import assert from 'node:assert/strict';
import test from 'node:test';
import {make,blank as live,dataPorts,parseBoard,serializeBoard,type Board,type Device} from '../src/board.ts';
import {plugCable} from '../src/liveGuide.ts';
import {seatModule} from '../src/anatomy.ts';
import {authorActivity,checkActivity,exportActivity,importActivity} from '../src/learn/activity.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {initialCli,runLiveCli} from '../src/manage.ts';
import {deviceOnline,fanBays} from '../src/hardware.ts';
import {applianceModels} from '../src/references.ts';
import {linkDetail} from '../src/hardware.ts';
import {portDisplayName} from '../src/portNames.ts';

/** A board as saved before saves were stamped (Dec 23, 2026). `live()` is what the app makes now. */
const blank=():Board=>{const {layoutRev:_,...b}=live();void _;return b as Board;};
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

/* Revision 2 and the two cases left open in v37. */
const asr=(id:string,x:number,o:Partial<Device>={})=>({...make('router',0),id,name:id.toUpperCase(),modelKey:'asr9902',x,...o}) as Device;
const rev=(n:number|undefined,b:Board)=>JSON.stringify({...b,layoutRev:n});
test('ASR 9902: old cables stay on the same kind of port, interface names in settings follow, 400G links are unplugged with a note',()=>{
 for(const r of [undefined,1]){
  const o={optics:{Fo1:'SR',Fo17:'LR4',Fo21:'SR8-400'} as never,net:{ifaces:{Fo1:{ip:'10.0.0.1',mask:'255.255.255.252'}},nat:{overload:{acl:'NAT',iface:'TenGigE0/0/0/0'}}} as never};
  const b=parseBoard(rev(r,{...blank(),devices:[asr('a',90,o),asr('z',400,o)],cables:[cable('c1','Fo1','Fo1','om4-lc-lc','a','z'),cable('c2','Fo17','Fo17','os2-lc-lc','a','z'),cable('c3','Fo21','Fo21','mpo16-om4','a','z')]}));
  assert.deepEqual(b.cables.map(c=>c.id),['c1','c2'],String(r));assert.match(up(b,0),/"up":true/);assert.match(up(b,1),/"up":true/);
  assert.equal((b.devices[0].net as {nat:{overload:{iface:string}}}).nat.overload.iface,portDisplayName(b.devices[0],'Fo1'));
  assert.equal(b.devices[0].optics?.Fo21 && b.devices[0].optics.Fo21!=='empty'?b.devices[0].optics.Fo21:'','');assert.ok(b.notes?.some(n=>/A: the ASR 9902 now has its real 48 ports.*1 cable unplugged/.test(n.text)),JSON.stringify(b.notes));
  const s=serializeBoard(b);assert.equal(serializeBoard(parseBoard(s)),s);
 }
 const now=serializeBoard({...live(),devices:[asr('n',90,{net:{nat:{overload:{acl:'N',iface:'TenGigE0/0/0/12'}}} as never})]});assert.deepEqual(JSON.parse(serializeBoard(parseBoard(now))),JSON.parse(now),'a new save is never renamed');
});
test('a revision-1 save (v37) is not put through the first migration again',()=>{
 const b=parseBoard(rev(1,{...blank(),devices:[dev('core',90,{disabled:['Fo1305'],portProfiles:{Fo1306:{mode:'access',vlan:5}}})]}));
 assert.deepEqual(b.devices[0].disabled,['Fo1305']);assert.deepEqual(b.devices[0].portProfiles,{Fo1306:{mode:'access',vlan:5}});assert.equal(b.notes,undefined);
});
test('clearing an injected fault does not put a 7808R3 back where it no longer fits',()=>{
 const big=dev('big',90,{modelKey:'arista-7808r3',hw:undefined,rack:'r1',unit:1}),top=dev('top',300,{modelKey:'c9300-48p',hw:undefined,rack:'r1',unit:14});
 const b=parseBoard(JSON.stringify({...blank(),racks:[rack('r1')],devices:[big,top],netFaults:[{id:'f1',cause:'duplex-mismatch',target:{device:'big'},snap:{devices:{big},cables:{}}}]})) as Board&{netFaults?:{snap:{devices:Record<string,Device>}}[]};
 const copy=b.netFaults?.[0]?.snap.devices.big;assert.ok(copy,'the fault survives');assert.deepEqual([copy.rack,copy.unit],[b.devices[0].rack,b.devices[0].unit]);
 assert.ok(parseBoard(serializeBoard({...b,devices:[copy,b.devices[1]]})).devices.length===2,'and the board opens again after the fault is cleared');
});
test('an old activity can still be finished: its checks move with the answer, on a board and as a file',()=>{
 const plain=[dev('core',90),dev('peer',400)],done=[dev('core',90,{optics:{Fo1309:'LR4'} as never,portProfiles:{Fo1309:{mode:'trunk',allowed:'1-10'}} as never}),dev('peer',400,{optics:{Fo1309:'LR4'} as never})];
 const act={format:'network-atlas-activity',version:1,id:'a',title:'t',created:0,pages:[],initial:{...blank(),devices:plain},answer:{...blank(),devices:done,cables:[cable('c1','Fo1309','Fo1309','os2-lc-lc')]},
  items:[{id:'i1',group:'g',label:'link',points:1,check:{kind:'link',a:{device:'core',port:'Fo1309'},b:{device:'peer',port:'Fo1309'},up:true}},{id:'i2',group:'g',label:'mode',points:1,check:{kind:'config',device:'core',path:'portProfiles.Fo1309.mode',expect:'trunk'}},{id:'i3',group:'g',label:'port',points:1,check:{kind:'port',device:'core',port:'Fo1309',up:true}}]};
 const file=importActivity(JSON.stringify(act)),held=importActivity(JSON.stringify((parseBoard(JSON.stringify({...blank(),activity:act})) as {activity?:unknown}).activity));
 for(const a of [file,held]){const r=checkActivity(a.answer!,a);assert.deepEqual(r.items.map(i=>i.ok),[true,true,true],JSON.stringify(a.items.map(i=>i.check)));}
 const again=importActivity(exportActivity(file));assert.deepEqual(again.items,file.items,'exporting and importing again changes nothing');
});

/* Checker round 4 (NO-GO), one test per finding. */
const xr=(b:Board,id:string,lines:string[])=>{let s:any={...initialCli,mode:'exec',port:''};for(const l of lines){const r=runLiveCli(b,id,s,l,createNetRuntime());assert.ok(!/^% /m.test(r.output),`${l}: ${r.output}`);b=r.board;s=r.session;}return b;};
/** The same activity as v37 stored it: ASR ports by their old numbers. */
const oldActivity=()=>{
 const old=(s:string)=>s.replace(/TenGigE0\/0\/0\/(\d+)/g,(_,n)=>`TenGigE0/0/0/${Number(n)-12}`);
 const b=xr({...live(),devices:[asr('p',90),asr('q',400)]},'p',['configure','mpls ldp','interface TenGigE0/0/0/12','exit','router hsrp','interface TenGigE0/0/0/13','address-family ipv4','hsrp 1','address 10.0.0.254','commit','end']);
 const a=authorActivity({...b,cables:[cable('c1','Fo3','Fo4','om4-lc-lc','p','q')]},{title:'t'});a.items.push({id:'r1',group:'P',label:'P: runs TenGigE0/0/0/14',points:1,check:{kind:'running',device:'p',line:'interface TenGigE0/0/0/12'}});
 return {now:a,then:JSON.stringify({...a,initial:{...a.initial,layoutRev:1},answer:{...a.answer!,layoutRev:1}}).replace(/"((?:[^"\\\\]|\\\\.)*)"/g,(m)=>old(m))};
};
test('an old activity that names interfaces: the model answer still passes every check, with the port names the router has now',()=>{
 const {now,then}=oldActivity();assert.ok(/TenGigE0\/0\/0\/0"/.test(then)&&!/TenGigE0\/0\/0\/12"/.test(then),'the fixture is old');
 const file=importActivity(then),held=importActivity(JSON.stringify(parseBoard(JSON.stringify({...blank(),activity:JSON.parse(then)})).activity));
 for(const a of [file,held]){const r=checkActivity(a.answer!,a);assert.equal(r.passed,r.total,JSON.stringify(r.items.filter(i=>!i.ok)));assert.deepEqual(a.items.map(i=>[i.label,i.check]),now.items.map(i=>[i.label,i.check]));}
});
test('interface names typed short, lower-case or with a subinterface follow the port; free text is left alone',()=>{
 const b=parseBoard(rev(1,{...blank(),devices:[asr('a',90,{net:{mpls:{ldp:true,ifs:['te0/0/0/12','Te0/0/0/0','Hu0/0/0/16','TenGigE0/0/0/0.100','FourHundredGigE0/0/0/20','Loopback0']},ifaces:{Fo5:{description:'TenGigE0/0/0/3'}},startup:'interface TenGigE0/0/0/0\n description to TenGigE0/0/0/3\n!'} as never})]}));
 const n=b.devices[0].net as any;assert.deepEqual(n.mpls.ifs,['te0/0/0/24','Te0/0/0/12','Hu0/0/0/8','TenGigE0/0/0/12.100','HundredGigE0/0/0/11','Loopback0']);
 assert.equal(n.ifaces.Fo5.description,'TenGigE0/0/0/3');assert.equal(n.startup,'interface TenGigE0/0/0/12\n description to TenGigE0/0/0/3\n!');
});
test('ASR 9902: every change is on the note: USB console cable, a 400G optic with no cable, names in settings on an uncabled router',()=>{
 const text=(d:Device,o:Record<string,unknown>={})=>parseBoard(rev(1,{...blank(),devices:[d,make('workstation',0)].map((x,i)=>i?{...x,id:'pc',name:'PC'}:x) as Device[],...o} as Board)).notes?.map(n=>n.text).join('|')??'';
 assert.match(text(asr('a',90),{serviceCables:[{id:'s1',a:{device:'a',port:'Con2'},b:{device:'pc',port:'Usb1'},media:'console',type:'console-usbc'}]}),/USB console cable was unplugged/);
 const o=text(asr('a',90,{optics:{Fo21:'DAC400'} as never}));assert.match(o,/1 400G optic removed/);assert.doesNotMatch(o,/unchanged/);
 assert.match(text(asr('a',90,{net:{mpls:{ldp:true,ifs:['TenGigE0/0/0/0']}} as never})),/Settings that name an interface were updated/);assert.equal(text(asr('a',90)),'','an untouched router needs no note');
});
test('a chassis saved with every fan tray out stays down on a faceplate with more trays; units with fixed fans run again and say so',()=>{
 const out=(n:number)=>({hw:{fans:Array.from({length:n},(_,i)=>({slot:i+1,installed:false}))}}) as Partial<Device>;
 const open=(d:Device)=>parseBoard(rev(1,{...blank(),devices:[d]}));
 for(const d of [asr('a',90,out(2)),{...make('switch',0),id:'s',name:'S',modelKey:'c9500-32c',...out(4)} as Device])assert.equal(deviceOnline(open(d).devices[0]),false,d.modelKey);
 for(const d of [{...make('switch',0),id:'w',name:'W',modelKey:'c9800-40',...out(4)},{...make('firewall',0),id:'f',name:'F',modelKey:'fpr-1140',...out(2)}] as Device[]){const b=open(d);assert.equal(deviceOnline(b.devices[0]),true);assert.match(b.notes![0].text,/fixed inside/);}
});
test('pulling the last fan tray of any model in the 360° view never makes the save unreadable',()=>{
 for(const [k,list] of Object.entries(applianceModels))for(const m of list){const d={...make(k as Device['kind'],0),id:'d',name:'D',modelKey:m.key} as Device,n=fanBays(d).length;if(!n||!['switch','router','firewall','server'].includes(k))continue;
  assert.equal(parseBoard(serializeBoard({...live(),devices:[{...d,pulledFan:n}]})).devices.length,1,`${m.key} fan ${n}`);}
});

/* Checker round 5 (NO-GO), one test per finding. */
test("a learner's own words are never renamed, even when they look like a port; only fields that hold an interface are",()=>{
 const txh={...make('switch',0),id:'t',name:'T',modelKey:'arista-720xp-48txh',x:90,optics:{Fo1:'DAC100'},net:{vlans:{'10':'eth49','20':'Ethernet49/1'},vrfs:{ET49:{rd:'1:1'}},
  acls:{ET49:{type:'extended',rules:[]},ET53:{type:'extended',rules:[{action:'deny',proto:'ip',src:'any',dst:'any'}]}},bgp:{asn:65000,networks:[],neighbors:[{ip:'10.0.0.2',remoteAs:65000,updateSource:'et49/1'}]},startup:'vlan 10\n name eth49\nip access-list ET49\ninterface Ethernet49/1'}} as unknown as Device;
 const b=parseBoard(JSON.stringify({...blank(),devices:[txh,{...txh,id:'u',name:'U',x:400,net:{}}],cables:[cable('c1','Fo1','Fo1','qsfp28-dac','t','u')]}));
 const n=b.devices[0].net as any;assert.equal(b.cables[0].a.port,'Fo5');assert.deepEqual(n.vlans,{'10':'eth49','20':'Ethernet49/1'});assert.deepEqual(Object.keys(n.acls),['ET49','ET53']);assert.equal(n.acls.ET53.rules.length,1);assert.deepEqual(Object.keys(n.vrfs),['ET49']);
 assert.equal(n.bgp.neighbors[0].updateSource,'et53/1');assert.equal(n.startup,'vlan 10\n name eth49\nip access-list ET49\ninterface Ethernet53/1');
});
test('a task about a description names the port it checks, on ASR 9902 and on SUP-2; the description itself is kept',()=>{
 const act=(b:Board,items:unknown[],layoutRev?:number)=>importActivity(JSON.stringify({format:'network-atlas-activity',version:1,id:'a',title:'t',pages:[],initial:{...b,layoutRev,devices:b.devices.map(d=>({...d,net:{}}))},answer:{...b,layoutRev},items}));
 const it=(device:string,slot:string,name:string,text:string)=>[{id:'i',group:'g',label:`P: ${name} description ${text}`,points:1,check:{kind:'config',device,path:`net.ifaces.${slot}.description`,expect:text}}];
 const a=act({...blank(),devices:[asr('p',90,{net:{ifaces:{Fo13:{description:'to TenGigE0/0/0/3'}}}} as never)]},it('p','Fo13','TenGigE0/0/0/12','to TenGigE0/0/0/3'),1);
 assert.equal(a.items[0].label,'P: TenGigE0/0/0/24 description to TenGigE0/0/0/3');assert.equal(checkActivity(a.answer!,a).passed,1);
 const s=act({...blank(),devices:[dev('core',90,{optics:{Fo1309:'LR4'} as never,net:{ifaces:{Fo1309:{description:'up'}}} as never})]},it('core','Fo1309','HundredGigE3/0/1','up'));
 assert.equal(s.items[0].label,'P: HundredGigE3/0/5 description up');assert.equal(checkActivity(s.answer!,s).passed,1);
});
test('ASR 9902 400G links: every pair that has a 100G optic for the same fibre stays connected at 100G, also inside an activity and after a fault is cleared',()=>{
 for(const [o,type] of [['DAC400','qsfpdd-dac'],['FR4-400','os2-lc-lc'],['LR4-400','os2-lc-lc'],['DR4-400','mpo12-os2'],['DR4P-400','mpo12-os2'],['ZR-400','os2-lc-lc'],['SR42-400','mpo12-om4']] as const)for(const peer of ['asr9902','arista-7060dx4-32']){
  const far=peer==='asr9902'?'Fo22':'Fo1',z=peer==='asr9902'?asr('z',400,{optics:{[far]:o} as never}):{...make('switch',0),id:'z',name:'Z',x:400,modelKey:peer,optics:{[far]:o}} as Device;
  const board={...blank(),devices:[asr('a',90,{optics:{Fo21:o} as never}),z],cables:[cable('c1','Fo21',far,type,'a','z')]};
  const items=[{id:'i',group:'Cabling',label:`A FourHundredGigE0/0/0/20 ↔ Z x (${type})`,points:1,check:{kind:'link',a:{device:'a',port:'Fo21'},b:{device:'z',port:far},cable:type,up:true}}];
  const b=parseBoard(rev(1,{...board,netFaults:[{id:'f',cause:'dirty-connector',target:{cable:'c1'},snap:{devices:{},cables:{c1:board.cables[0]}}}]} as unknown as Board)) as Board&{netFaults?:{snap:{cables:Record<string,{type:string}>}}[]};
  assert.match(up(b,0),/"up":true/,`${o} ${peer} ${up(b,0)}`);assert.match(b.notes![0].text,/1 400G link now runs at 100G/);assert.equal(b.netFaults?.[0]?.snap.cables.c1.type,b.cables[0].type);
  const a=importActivity(JSON.stringify({format:'network-atlas-activity',version:1,id:'a',title:'t',pages:[],initial:{...board,cables:[],layoutRev:1},answer:{...board,layoutRev:1},items}));
  const r=checkActivity(a.answer!,a);assert.deepEqual([r.passed,r.total],[1,1],`${o} ${peer} ${JSON.stringify(r.items)}`);assert.match(a.items[0].label,/^A HundredGigE0\/0\/0\/11 ↔/);
  const s=serializeBoard(b);assert.equal(serializeBoard(parseBoard(s)),s);
 }
 const a=importActivity(JSON.stringify({format:'network-atlas-activity',version:1,id:'a',title:'t',pages:[],initial:{...blank(),layoutRev:1,devices:[asr('a',90),asr('z',400)]},answer:{...blank(),layoutRev:1,devices:[asr('a',90,{optics:{Fo21:'SR8-400'} as never}),asr('z',400,{optics:{Fo21:'SR8-400'} as never})],cables:[cable('c1','Fo21','Fo21','mpo16-om4','a','z')]},
  items:[{id:'i',group:'g',label:'l',points:1,check:{kind:'link',a:{device:'z',port:'Fo21'},b:{device:'a',port:'Fo21'},cable:'mpo16-om4'}},{id:'k',group:'g',label:'k',points:1,check:{kind:'port',device:'a',port:'Fo1',up:true}}]}));
 assert.deepEqual(a.items.map(i=>i.id),['k'],'a task nobody can pass any more is dropped');
});
test('running-config patterns: \\/ is read as /, and one that cannot be read says so; FH is short for FourHundredGigE',()=>{
 const net={mpls:{ldp:true,ifs:['TenGigE0/0/0/0','FH0/0/0/20']}} as never,p=(line:string)=>({id:line,group:'g',label:'L',points:1,check:{kind:'running',device:'a',line,regex:true}});
 const a=importActivity(JSON.stringify({format:'network-atlas-activity',version:1,id:'a',title:'t',pages:[],initial:{...blank(),layoutRev:1,devices:[asr('a',90)]},answer:{...blank(),layoutRev:1,devices:[asr('a',90,{net})]},items:[p('interface TenGigE0\\/0\\/0\\/0$'),p('interface TenGigE0/0/0/[0-3]$'),p('^version 17')]}));
 const r=checkActivity(a.answer!,a);assert.equal(r.items[0].ok,true);assert.equal(r.items[2].ok,true);assert.match(a.items[1].label,/may still ask for an old one/);assert.equal(a.items[2].label,'L');
 assert.deepEqual((a.answer!.devices[0].net as any).mpls.ifs,['TenGigE0/0/0/12','HundredGigE0/0/0/11']);
});
test('a shut-down unit is recognised however its pulled trays were stored, and the default firewall counts as an 1140',()=>{
 const open=(d:Device)=>parseBoard(rev(1,{...blank(),devices:[d]}));const out=(...s:number[])=>({fans:s.map(slot=>({slot,installed:false}))});
 assert.equal(deviceOnline(open(asr('a',90,{pulledFan:1,hw:out(2)} as never)).devices[0]),false);
 for(const d of [{...make('firewall',0),id:'f',name:'F',modelKey:undefined,hw:out(1,2)},{...make('switch',0),id:'w',name:'W',modelKey:'c9800-40',pulledFan:4,hw:out(1,2,3)}] as Device[]){const b=open(d);assert.equal(deviceOnline(b.devices[0]),true);assert.match(b.notes?.[0].text??'',/fixed inside/,d.name);}
});

/* Checker round 6 (GO), follow-ups. */
const act400=(devices:Device[],cables:Record<string,unknown>[])=>JSON.stringify({format:'network-atlas-activity',version:1,id:'a',title:'t',pages:[],initial:{...blank(),layoutRev:1,devices},answer:{...blank(),layoutRev:1,devices,cables},
 items:cables.map((c:any)=>({id:c.id,group:'Cabling',label:c.id,points:1,check:{kind:'link',a:c.a,b:c.b,cable:c.type,up:true}}))});
test('a 400G link longer than the 100G optic reaches is unplugged with the note, never left down as "runs at 100G"',()=>{
 const o={optics:{Fo21:'DR4P-400'} as never},pair=[asr('a',90,o),asr('z',400,o)];
 for(const [m,ok] of [[499,true],[501,false],[2000,false]] as const){const c={...cable('c1','Fo21','Fo21','mpo12-os2','a','z'),lengthM:m},b=parseBoard(rev(1,{...blank(),devices:pair,cables:[c]} as Board));
  assert.equal(b.cables.length,ok?1:0,String(m));assert.match(b.notes![0].text,ok?/now runs at 100G/:/1 cable unplugged/);if(ok)assert.match(up(b,0),/"up":true/);
  const a=importActivity(act400(pair,[c])),r=checkActivity(a.answer!,a);assert.equal(r.passed,r.total,String(m));}
});
test('a 400G link through a patch panel: the tasks on both sides of the panel go together, others stay',()=>{
 const o={optics:{Fo21:'FR4-400',Fo1:'SR'} as never},panel={...make('patch',0),id:'p',name:'P',x:250,modelKey:'cch-01u'} as Device;
 const a=importActivity(act400([asr('a',90,o),panel,asr('z',400,o)],[cable('c1','Fo21','Fo1','os2-lc-lc','a','p'),cable('c2','Fo2','Fo21','os2-lc-lc','p','z'),cable('c3','Fo1','Fo1','om4-lc-lc','a','z')]));
 const r=checkActivity(a.answer!,a);assert.deepEqual([r.passed,r.total],[1,1],JSON.stringify(r.items));assert.equal(a.items[0].id,'c3');
});
test('fibre grades that take the same optic convert too, and a pattern about a loopback gets no port warning',()=>{
 for(const [o,type] of [['SR42-400','mpo12-om5'],['FR4-400','os2-armored-osp']] as const){const b=parseBoard(rev(1,{...blank(),devices:[asr('a',90,{optics:{Fo21:o} as never}),asr('z',400,{optics:{Fo21:o} as never})],cables:[cable('c1','Fo21','Fo21',type,'a','z')]}));assert.equal(b.cables.length,1,type);assert.match(up(b,0),/"up":true/,type);}
 const a=importActivity(JSON.stringify({format:'network-atlas-activity',version:1,id:'a',title:'t',pages:[],initial:{...blank(),layoutRev:1,devices:[asr('a',90)]},answer:{...blank(),layoutRev:1,devices:[asr('a',90)]},items:[{id:'i',group:'g',label:'L',points:1,check:{kind:'running',device:'a',line:'^interface Loopback0$',regex:true}}]}));assert.equal(a.items[0].label,'L');
});
