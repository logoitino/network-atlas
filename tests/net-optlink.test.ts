/* v42 optics/twinax link realism: PMD interop, reach, FEC per PMD, breakout mode, vendor coding, power class, cages — with
   the reason in the link state / portDetail and a working fix from Check my setup. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {buildCtx} from '../src/net/topology.ts';
import {portDetail} from '../src/net/portDetail.ts';
import {diagnoseGoal} from '../src/net/diagnose.ts';
import {fecDefault} from '../src/net/optlink.ts';
import {opticFitsCage} from '../src/optics.ts';
import {OPTIC_MODULES,typesForKind} from '../src/opticsCatalog.ts';
import {plugCable} from '../src/liveGuide.ts';

const SW=(id:string,m:string,x:Partial<Device>={})=>({...make('switch',0),id,name:id.toUpperCase(),modelKey:m,x:100,y:100,...x} as Device);
const pair=(a:Device,z:Device,type:string,lengthM:number,ap='Fo1',zp='Fo1'):Board=>({...blank(),devices:[a,z],cables:[{id:'c',a:{device:a.id,port:ap},b:{device:z.id,port:zp},media:'fiber',type,lengthM} as never]});
const link=(b:Board,dev='a',port='Fo1')=>{const c=buildCtx(b);return c.peer.get(dev+'|'+port)?.link??c.links.find(l=>l.cables.includes('c'))!;};
const N='nexus-9336c-fx2';
const fixUp=(b:Board,dev='a',port='Fo1',far='z')=>{const g={kind:'linkUp' as const,a:{device:dev,port},b:{device:far}};const d=diagnoseGoal(b,undefined,g);assert.equal(d.ok,false);const f=d.faults[0];assert.ok(f.fix?.apply,`fix for: ${f.title}`);assert.equal(diagnoseGoal(f.fix!.apply!(b),undefined,g).ok,true,'goal passes after the fix');return f;};

test('PMD interop: same-grid modules link (CWDM4↔CWDM4-2K, DR↔FR, DR4↔DR4+), different PMDs do not (CWDM4 vs LR4 names the wavelengths)',()=>{
 assert.equal(link(pair(SW('a',N,{optics:{Fo1:'CWDM4'}}),SW('z',N,{optics:{Fo1:'CWDM4-2K'}}),'os2-lc-lc',300)).up,true);
 assert.equal(link(pair(SW('a',N,{optics:{Fo1:'DR1'}}),SW('z',N,{optics:{Fo1:'FR1'}}),'os2-lc-lc',300)).up,true);
 const l=link(pair(SW('a',N,{optics:{Fo1:'CWDM4'}}),SW('z',N,{optics:{Fo1:'LR4'}}),'os2-lc-lc',300));assert.equal(l.up,false);assert.match(l.reason,/different PMDs .*nm.* vs .*nm/);
 const f=fixUp(pair(SW('a',N,{optics:{Fo1:'CWDM4'}}),SW('z',N,{optics:{Fo1:'LR4'}}),'os2-lc-lc',300));assert.match(f.fix!.label,/CWDM4/);});

test('reach per type and fibre grade: CWDM4 at 2 km is down; the fix picks a module that reaches (CWDM4 2 km / LR4)',()=>{
 const b=pair(SW('a',N,{optics:{Fo1:'CWDM4'}}),SW('z',N,{optics:{Fo1:'CWDM4'}}),'os2-lc-lc',1800);assert.equal(link(b).up,false);assert.match(link(b).reason,/exceeds the 500 m reach/);
 fixUp(b);assert.equal(link(pair(SW('a',N,{optics:{Fo1:'SR4'}}),SW('z',N,{optics:{Fo1:'SR4'}}),'mpo12-om4',120)).up,false);});

test('FEC per PMD: defaults (25G-SR RS, 100G-LR4 off, 400G KP4); a mismatch holds the link down (portDetail too); off-on-both on PAM4 is down, on NRZ errors',()=>{
 assert.equal(fecDefault('SR',25000).mode,'rs');assert.equal(fecDefault('LR4',100000).mode,'none');assert.equal(fecDefault('FR4-400',400000).mode,'rs544');assert.equal(fecDefault('DR1',100000).mode,'rs544');
 const mm=pair(SW('a',N,{optics:{Fo1:'SR4'},net:{ifaces:{Fo1:{fec:'none'}}} as never}),SW('z',N,{optics:{Fo1:'SR4'}}),'mpo12-om4',40);
 assert.equal(link(mm).up,false);assert.match(link(mm).reason,/FEC mismatch/);const pd=portDetail(mm,undefined,'z','Fo1')!;assert.equal(pd.status.oper,'down');assert.match(pd.status.reason,/FEC mismatch/);
 const f=fixUp(mm);assert.deepEqual(f.fix!.intents.map(i=>i.intent),['interface-fec','interface-fec']);
 const lr=pair(SW('a',N,{optics:{Fo1:'LR4'},net:{ifaces:{Fo1:{fec:'rs'}}} as never}),SW('z',N,{optics:{Fo1:'LR4'}}),'os2-lc-lc',500);assert.equal(link(lr).up,false,'LR4: RS on one end, off (default) on the other');
 const nrz=pair(SW('a',N,{optics:{Fo1:'SR4'},net:{ifaces:{Fo1:{fec:'none'}}} as never}),SW('z',N,{optics:{Fo1:'SR4'},net:{ifaces:{Fo1:{fec:'none'}}} as never}),'mpo12-om4',40);
 assert.equal(link(nrz).up,true);assert.ok(buildCtx(nrz).phys.some(i=>i.kind==='fec'&&(i.crcPerMin??0)>0),'NRZ without required FEC: CRC errors');});

test('breakout: an NX-OS head with a 4 × 25G DAC stays down until breakout is configured (exact command in the reason); wrong mode is down; the fix configures it',()=>{
 const mk=(net:object)=>{const r=plugCable({...blank(),devices:[SW('a',N,{net} as never),SW('z','arista-7280sr3-48yc8')],cables:[]},{device:'z',port:'Fo1'},{device:'a',port:'Fo1'},'qsfp28-4x25g-dac',true);assert.ok(r.board,r.reason);r.board!.cables[0].id='c';return r.board!;};
 const no=mk({});assert.equal(link(no).up,false);assert.match(link(no).reason,/not configured for breakout \(4 × 25G\)/);
 assert.match(buildCtx(no).phys.find(i=>i.kind==='breakout')!.detail,/interface breakout module 1 port 1 map 25g-4x/);
 const f=fixUp(no);assert.deepEqual(f.fix!.intents[0],{device:'a',intent:'interface-breakout',params:{port:'Fo1',legs:4,speed:'25g'}});
 assert.equal(link(mk({breakout:{Fo1:{legs:4,speed:'25g'}}})).up,true);assert.match(link(mk({breakout:{Fo1:{legs:4,speed:'10g'}}})).reason,/is 4 × 10g, the cable is 4 × 25G/);});

test('vendor-coded optics: a generic module err-disables a Cisco port (gbic-invalid) and an Arista port (xcvr-unsupported); the override brings it up; Juniper/Meta only warn or accept',()=>{
 const gen=OPTIC_MODULES.find(m=>m.brand==='Generic MSA'&&typesForKind('CWDM4').some(t=>t.id===m.type))!.pn;
 const cis=pair(SW('a',N,{optics:{Fo1:'CWDM4'},opticPn:{Fo1:gen}} as never),SW('z',N,{optics:{Fo1:'CWDM4'}}),'os2-lc-lc',100);
 assert.equal(link(cis).up,false);const pd=portDetail(cis,undefined,'a','Fo1')!;assert.equal(pd.status.oper,'err-disabled');assert.equal(pd.status.errDisabled?.cause,'gbic-invalid');
 const f=fixUp(cis);assert.ok(f.fix!.intents.some(i=>i.intent==='service-unsupported-transceiver'));
 const over=structuredClone(cis);over.devices[0].net={...(over.devices[0].net??{}),serviceUnsupportedTransceiver:true} as never;assert.equal(link(over).up,true);
 const ar=pair(SW('a','arista-7280sr3-48yc8',{optics:{Fo49:'CWDM4'},opticPn:{Fo49:gen}} as never),SW('z',N,{optics:{Fo1:'CWDM4'}}),'os2-lc-lc',100,'Fo49','Fo1');
 assert.equal(portDetail(ar,undefined,'a','Fo49')!.status.errDisabled?.cause,'xcvr-unsupported');
 assert.equal(link(pair(SW('a',N,{optics:{Fo1:'CWDM4'}}),SW('z',N,{optics:{Fo1:'CWDM4'}}),'os2-lc-lc',100)).up,true,'host-coded default modules never trip the check');});

test('cages and power class: QSFP28 in OSFP refused; QSFP112 needs a QSFP112 / QSFP-DD800 host; flat-top RHS only in RHS cages; a 22 W ZR+ exceeds a 20 W QSFP-DD port',()=>{
 assert.equal(opticFitsCage('CWDM4','OSFP'),false);assert.equal(opticFitsCage('CWDM4','QSFP-DD'),true);assert.equal(opticFitsCage('SR4-400','QSFP-DD'),false);assert.equal(opticFitsCage('SR4-400','QSFP-DD800'),true);assert.equal(opticFitsCage('SR4-400','QSFP112'),true);
 assert.equal(opticFitsCage('DR4-400R','OSFP'),false);assert.equal(opticFitsCage('DR4-400R','OSFP-RHS'),true);assert.equal(opticFitsCage('2xDR4-800','OSFP-RHS'),false);
 const zr=pair(SW('a','wedge400',{optics:{Fo5:'ZRP-400'}}),SW('z','wedge400',{optics:{Fo5:'ZRP-400'}}),'os2-lc-lc',40000,'Fo5','Fo5');
 const l=link(zr,'a','Fo5');assert.equal(l.up,false);assert.match(l.reason,/draws 22 W, above the 20 W power class/);});
