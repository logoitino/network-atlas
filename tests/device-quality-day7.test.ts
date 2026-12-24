/* Day-7 device-quality run (2026-12-24, America/Denver): Juniper and HPE Aruba switching,
   routing and wireless. One test per fixed fact; every value below is from the vendor source named in
   each spec's `source` (opened during the run: HPE SRX1500 overview, NetworkScreen EX4400-48P). */
import assert from 'node:assert/strict';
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

test('LAYOUT_REV is 3 after the SRX1500 port correction',()=>{assert.equal(LAYOUT_REV,3);});

// ── SRX1500: 12 × RJ-45 + 4 × 1G SFP + 4 × 10G SFP+ (HPE SRX1500 overview) ──
test('SRX1500 spec carries 12 RJ-45 + 4 SFP + 4 SFP+ (HPE SRX1500 overview)',()=>{
 const p=spec('srx1500').ports!;
 const rj=p.find(g=>g.connector==='RJ45'),sfp=p.find(g=>g.connector==='SFP'),sfpPlus=p.find(g=>g.connector==='SFP+');
 assert.equal(rj?.count,12);assert.deepEqual(rj?.speedsG,[0.01,0.1,1]);
 assert.equal(sfp?.count,4);assert.deepEqual(sfp?.speedsG,[1]);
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

test('SRX1500 migration: a cable on the old RJ-45 Cu13 is unplugged with a note on the map',()=>{
 const b=parseBoard(JSON.stringify({...blank(),devices:[srx('core',90),srx('peer',400)],cables:[cable('c1','Cu13','Cu13','cat6')]}));
 assert.equal(b.cables.length,0);
 assert.ok(b.notes?.some(n=>/SRX1500 has 12 × 1GbE RJ-45.*unplugged/.test(n.text)),JSON.stringify(b.notes));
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
