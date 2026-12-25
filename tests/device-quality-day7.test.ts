/* Day-7 device-quality run (2026-12-24, America/Denver): Juniper and HPE Aruba switching,
   routing and wireless. One test per fixed fact; every value below is from the vendor source named in
   each spec's `source` (opened during the run: HPE SRX1500 overview, NetworkScreen EX4400-48P). */
import assert from 'node:assert/strict';
import {handWaiting,restoreHand,stepCables,takeApart} from '../src/fitting.ts';
import {buildHowTo} from '../src/learn/howtos.ts';
import {deviceOnline} from '../src/hardware.ts';
import {checkActivity,importActivity} from '../src/learn/activity.ts';
import {portDisplayName} from '../src/portNames.ts';
import test from 'node:test';
import {make,blank as live,parseBoard,serializeBoard,type Board,type Device} from '../src/board.ts';
import {panelSpec,POE_STD} from '../src/panels.ts';
import {SPECS} from '../src/specs/index.ts';
import {LAYOUT_REV} from '../src/boardMigrate.ts';
import {linkDetail} from '../src/hardware.ts';
import {groupForDate} from '../src/deviceRotation.ts';

const fw=(modelKey:string)=>({...make('firewall',0),id:'dut',name:'DUT',modelKey}) as Device;
const sw=(modelKey:string)=>({...make('switch',0),id:'dut',name:'DUT',modelKey}) as Device;
const spec=(k:string)=>SPECS[k];

test('2026-12-24 (Denver) is day 7: the Juniper/Aruba group',()=>{
 assert.equal(groupForDate('2026-12-24').group.id,'juniper-aruba');
 assert.ok(groupForDate('2026-12-24').group.devices.includes('srx1500'));
 assert.ok(groupForDate('2026-12-24').group.devices.includes('ex4400-48p'));
});

test('LAYOUT_REV is at least 3 after the SRX1500 port correction',()=>{assert.ok(LAYOUT_REV>=3);});

// ── SRX1500: 12 × RJ-45 + 4 × 1G SFP + 4 × 10G SFP+ (HPE SRX1500 overview) ──
test('SRX1500 spec carries 12 RJ-45 + 4 SFP + 4 SFP+ (HPE SRX1500 overview)',()=>{
 const p=spec('srx1500').ports!;
 const rj=p.find(g=>g.connector==='RJ45'),sfp=p.find(g=>g.connector==='SFP'),sfpPlus=p.find(g=>g.connector==='SFP+');
 assert.equal(rj?.count,12);assert.deepEqual(rj?.speedsG,[0.01,0.1,1]);
 assert.equal(sfp?.count,4);assert.deepEqual(sfp?.speedsG,[0.1,1]);
 assert.equal(sfpPlus?.count,4);assert.deepEqual(sfpPlus?.speedsG,[1,10]);
 assert.equal(spec('srx1500').firewall?.interfaces,'12 × 1GbE RJ-45 + 4 × 1G SFP + 4 × 10G SFP+');
 assert.ok(spec('srx1500').notes?.some(n=>/Mini-PIM/.test(n)),'PIM slots noted');
});

test('SRX1500 faceplate draws 12 RJ-45 (ge-0/0/0–11), 4 SFP (ge-0/0/12–15), 4 SFP+ (xe-0/0/16–19)',()=>{
 const j=panelSpec(fw('srx1500')).jacks;
 const rj=j.filter(x=>x.conn==='RJ45'&&x.type==='rj45'),sfp=j.filter(x=>x.conn==='SFP'),sp=j.filter(x=>x.conn==='SFP+');
 assert.equal(rj.length,12);assert.deepEqual(rj.map(x=>x.label),Array.from({length:12},(_,i)=>`ge-0/0/${i}`));
 assert.equal(sfp.length,4);assert.deepEqual(sfp.map(x=>x.label),['ge-0/0/12','ge-0/0/13','ge-0/0/14','ge-0/0/15']);
 assert.deepEqual(sp.map(x=>x.label),['xe-0/0/16','xe-0/0/17','xe-0/0/18','xe-0/0/19']);
 assert.match(panelSpec(fw('srx1500')).model,/12 × 1GbE \+ 4 × 1G SFP/);
 assert.ok(panelSpec(fw('srx1500')).extras.some(e=>/PIM/.test(e.label??'')),'PIM bays drawn');
});

// ── SRX1500 old-save migration (rev<3) ──
const blank=():Board=>{const {layoutRev:_,...b}=live();void _;return b as Board;};
const srx=(id:string,x:number,o:Partial<Device>={})=>({...make('firewall',0),id,name:id.toUpperCase(),modelKey:'srx1500',x,...o}) as Device;
const cable=(id:string,p:string,q:string,type:string,a='core',b='peer')=>({id,a:{device:a,port:p},b:{device:b,port:q},media:'fiber',type}) as Board['cables'][number];

test('SRX1500 migration: a 10G link on the old Fo1 opens on Fo5 with the same interface name and stays up',()=>{
 const b=parseBoard(JSON.stringify({...blank(),devices:[srx('core',90,{optics:{Fo1:'LR'}} as never),srx('peer',400,{optics:{Fo1:'LR'}} as never)],cables:[cable('c1','Fo1','Fo1','os2-lc-lc')]}));
 assert.deepEqual([b.cables[0].a.port,b.cables[0].b.port],['Fo5','Fo5']);
 assert.equal(b.devices[0].optics?.Fo5,'LR');
 assert.match(JSON.stringify(linkDetail(b,b.cables[0])),/"(up|ok|carrier)":true/);
 const s=serializeBoard(b);assert.equal(serializeBoard(parseBoard(s)),s);
});

test('SRX1500 migration: ge-0/0/12–15 keep their cable, address, shutdown state and activity tasks; the copper link stays up through a 1000BASE-T SFP',()=>{
 const net={ifaces:{Cu13:{ip:'10.0.0.1',mask:'255.255.255.0'},Fo1:{ip:'10.9.9.1',mask:'255.255.255.0'}}};
 const wire=(id:string,p:string,q:string)=>({id,a:{device:'core',port:p},b:{device:'w',port:q},media:'copper',type:'cat6-ethernet'}) as Board['cables'][number];
 const core=srx('core',90,{net,disabled:['Cu15'],optics:{Fo1:'LR'}} as never),w={...make('switch',0),id:'w',name:'W',x:400} as Device,cables=[wire('c1','Cu13','Cu1'),wire('c2','Cu16','Cu2')];
 const board={...blank(),layoutRev:2,devices:[core,w],cables},b=parseBoard(JSON.stringify({...board,netFaults:[{id:'f',cause:'duplex-mismatch',target:{device:'core',port:'Cu13'},snap:{devices:{core},cables:{}}}]})) as Board&{netFaults?:{target:{port:string};snap:{devices:Record<string,Device>}}[]};
 assert.deepEqual(b.cables.map(c=>c.a.port),['Fo1','Fo4']);for(const c of b.cables)assert.match(JSON.stringify(linkDetail(b,c)),/"up":true/);
 const d=b.devices[0];assert.equal(d.net!.ifaces!.Fo1.ip,'10.0.0.1');assert.equal(d.net!.ifaces!.Fo5.ip,'10.9.9.1');assert.deepEqual(d.disabled,['Fo3']);assert.equal(d.optics?.Fo5,'LR');assert.equal(portDisplayName(d,'Fo1'),'ge-0/0/12');
 const copy=b.netFaults![0];assert.equal(copy.target.port,'Fo1');assert.equal(copy.snap.devices.core.optics?.Fo1,'T1G');
 assert.match(b.notes![0].text,/2 copper cables on ge-0\/0\/12–15 now use a 1000BASE-T SFP module/);const s=serializeBoard(b);assert.equal(serializeBoard(parseBoard(s)),s);
 const a=importActivity(JSON.stringify({format:'network-atlas-activity',version:1,id:'a',title:'t',pages:[],initial:{...board,cables:[]},answer:board,items:[{id:'l',group:'g',label:'l',points:1,check:{kind:'link',a:cables[0].a,b:cables[0].b,cable:'cat6-ethernet',up:true}},{id:'i',group:'g',label:'i',points:1,check:{kind:'config',device:'core',path:'net.ifaces.Cu13.ip',expect:'10.0.0.1'}},{id:'p',group:'g',label:'p',points:1,check:{kind:'port',device:'core',port:'Cu15',up:false}}]}));
 const res=checkActivity(a.answer!,a);assert.equal(res.passed,3,JSON.stringify(res.items));
 assert.equal(parseBoard(JSON.stringify({...blank(),devices:[srx('core',90)]})).notes,undefined,'an untouched firewall needs no note');
});

test('links a learner is still connecting by hand survive the update: on any board, and on an SRX1500 with the port moved and its copper SFP added',()=>{
 const h=buildHowTo('small-office','simple'),b=h.start!();let steps=0;
 for(const s of h.steps.filter(x=>stepCables(b,x).length)){const {board,taken}=takeApart(b,stepCables(b,s));steps++;
  const saved=parseBoard(JSON.stringify({...board,layoutRev:2,handLinks:[{guide:h.id,step:s.id,...taken}]}));assert.equal(handWaiting(saved).length,1,s.id);assert.ok(s.check!(restoreHand(saved)).ok,s.id);}
 assert.ok(steps);
 const link={id:'c1',a:{device:'core',port:'Cu13'},b:{device:'w',port:'Cu1'},media:'copper',type:'cat6-ethernet'},ten={id:'c2',a:{device:'core',port:'Fo1'},b:{device:'w',port:'Fo1'},media:'fiber',type:'om4-lc-lc'};
 const w={...make('switch',0),id:'w',name:'W',x:400} as Device,o=parseBoard(JSON.stringify({...blank(),layoutRev:2,devices:[srx('core',90),w],handLinks:[{guide:'g',step:'s',cables:[link,ten],modules:[{end:{device:'core',port:'Fo1'},module:'SR'},{end:{device:'w',port:'Fo1'},module:'SR'}]}]}));
 assert.equal(o.cables.length,0);const back=restoreHand(o);assert.deepEqual(back.cables.map(c=>c.a.port),['Fo1','Fo5']);assert.deepEqual([back.devices[0].optics?.Fo1,back.devices[0].optics?.Fo5],['T1G','SR']);
 for(const c of back.cables)assert.match(JSON.stringify(linkDetail(back,c)),/"up":true/);
});
test('SRX1500 rear: SSD slot, four fans and two PSUs, nothing on top of another part; three pulled trays in an old save keep it down',()=>{
 const d=fw('srx1500') as Device,rear=panelSpec(d,{side:'rear'}).extras.filter(e=>e.kind!=='vent');
 assert.ok(rear.some(e=>e.label==='SSD slot'));assert.ok(!panelSpec(d).extras.some(e=>/SSD/.test(e.label??'')));assert.equal(rear.filter(e=>/^FAN/.test(e.text??'')).length,4);assert.equal(rear.filter(e=>e.kind==='psu').length,2);
 for(let i=0;i<rear.length;i++)for(let k=i+1;k<rear.length;k++){const p=rear[i],q=rear[k];assert.ok(!(p.x<q.x+q.w&&q.x<p.x+p.w&&p.y<q.y+q.h&&q.y<p.y+p.h),`${p.text||p.label} over ${q.text||q.label}`);}
 const b=parseBoard(JSON.stringify({...blank(),layoutRev:2,devices:[srx('core',90,{hw:{fans:[1,2,3].map(slot=>({slot,installed:false}))}} as never)]}));assert.equal(deviceOnline(b.devices[0]),false);
});
test('a VLAN named like a port keeps its name in an activity task',()=>{
 const net={vlans:{'10':'Cu13'}},base={...blank(),layoutRev:2,devices:[srx('core',90,{net} as never)]};
 const a=importActivity(JSON.stringify({format:'network-atlas-activity',version:1,id:'a',title:'t',pages:[],initial:base,answer:base,items:[{id:'v',group:'g',label:'v',points:1,check:{kind:'config',device:'core',path:'net.vlans.10',expect:'Cu13'}}]}));assert.equal(checkActivity(a.answer!,a).passed,1);
});

// ── EX4400-48P: 90 W PoE++ (NetworkScreen EX4400-48P) ──
test('EX4400-48P spec and faceplate say 90 W PoE++ (802.3bt), not 30 W PoE+',()=>{
 assert.equal(spec('ex4400-48p').ports!.find(g=>g.connector==='RJ45')?.poe,'802.3bt-t4');
 assert.equal(POE_STD['ex4400-48p'],'PoE++ · 802.3bt · 90 W');
 assert.equal(panelSpec(sw('ex4400-48p')).jacks.filter(x=>x.conn==='RJ45'&&x.type==='rj45').length,48);
 const fp=panelSpec(sw('ex4400-48p'));
 assert.match(fp.model,/PoE\+\+.*90W/,'faceplate header names 90W PoE++');
 assert.match(fp.note??'',/PoE\+\+.*90W/,'faceplate note names 90W PoE++');
});
