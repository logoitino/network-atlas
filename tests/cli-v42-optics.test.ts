/* v42: vendor-coded optics overrides and what the NOS reads from the module EEPROM, per vendor; breakout config per vendor. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,make,type Board,type Device,type Kind} from '../src/board.ts';
import {runLiveCli,consoleStartCli,type CliSession} from '../src/manage.ts';
import {extOf} from '../src/cli/common.ts';

const dev=(kind:Kind,modelKey:string,extra:Partial<Device>={})=>({...make(kind,0),id:'d',name:'D',modelKey,...extra}) as Device;
function typeAll(d:Device,lines:string[]):{b:Board;outs:string[]}{let b:Board={...blank(),devices:[d]};let s:CliSession=consoleStartCli(d);const outs:string[]=[];
 if((s as {setup?:unknown}).setup){for(const l of ['','no','']){const r=runLiveCli(b,d.id,s,l);b=r.board;s=r.session;}}
 for(const l of lines){const r=runLiveCli(b,d.id,s,l);b=r.board;s=r.session;outs.push(r.output);}return {b,outs};}
const net=(b:Board)=>extOf(b.devices[0]) as Record<string,unknown>;

test('IOS-XE: service unsupported-transceiver (with Cisco\'s support warning), gbic-invalid detect/recovery, show run, show errdisable recovery',()=>{
 const {b,outs}=typeAll(dev('switch','c9300-48p'),['enable','configure terminal','service unsupported-transceiver','no errdisable detect cause gbic-invalid','errdisable recovery cause gbic-invalid','end','show running-config','show errdisable recovery']);
 assert.match(outs[2],/^Warning: When Cisco determines that a fault or defect can be traced to\nthe use of third-party transceivers/);
 assert.equal(net(b).serviceUnsupportedTransceiver,true);assert.deepEqual(net(b).errdisableDetect,{gbicInvalid:false});
 assert.match(outs[6],/^service unsupported-transceiver$/m);assert.match(outs[6],/^no errdisable detect cause gbic-invalid$/m);assert.match(outs[6],/^errdisable recovery cause gbic-invalid$/m);
 assert.match(outs[7],/^gbic-invalid\s+Enabled/m);
 const u=typeAll(b.devices[0],['enable','configure terminal','no service unsupported-transceiver','errdisable detect cause gbic-invalid','end']);assert.equal(net(u.b).serviceUnsupportedTransceiver,undefined);assert.equal(net(u.b).errdisableDetect,undefined);
});

test('NX-OS: service unsupported-transceiver sets the flag (no IOS warning text)',()=>{
 const {b,outs}=typeAll(dev('switch','nexus-93180yc-fx3'),['configure terminal','service unsupported-transceiver','end','show running-config']);
 assert.equal(outs[1],'');assert.equal(net(b).serviceUnsupportedTransceiver,true);assert.match(outs[3],/^service unsupported-transceiver$/m);
});

test('EOS: only the Arista-issued key form unlocks (bad key refused); transceiver hardware shows the EEPROM and Arista qualification',()=>{
 const d=dev('switch','arista-7050cx3-32s',{optics:{Fo1:'LR',Fo2:'SR'} as never,opticPn:{Fo1:'GEN-10GBASE-LR'}});
 const {b,outs}=typeAll(d,['enable','configure','service unsupported-transceiver ACME not-a-key','service unsupported-transceiver','end','show interfaces transceiver hardware','show inventory']);
 assert.match(outs[2],/Invalid unsupported-transceiver key/);assert.match(outs[3],/% Incomplete command/);assert.equal(net(b).serviceUnsupportedTransceiver,undefined);
 assert.match(outs[5],/Name: Et1\/1\nMedia type: 10GBASE-LR\nVendor name: OEM\nVendor part number: GEN-10GBASE-LR\nVendor serial number: G\d{6}[A-Z]\nVendor revision: 0\d\nArista qualified: no \(port held errdisabled: xcvr-unsupported\)/);
 assert.match(outs[5],/Name: Et2\/1[\s\S]*Vendor name: Arista Networks[\s\S]*Arista qualified: yes/);
 assert.match(outs[6],/GEN-10GBASE-LR/);
 const k=typeAll(d,['enable','configure','service unsupported-transceiver ACME 0123456789abcdef','end','show running-config']);assert.equal(net(k.b).serviceUnsupportedTransceiver,true);assert.match(k.outs[4],/^service unsupported-transceiver ACME 0123456789abcdef$/m);
});

test('AOS-CX: allow-unsupported-transceiver asks to confirm; y sets the flag; show run + show allow-unsupported-transceiver',()=>{
 const {b,outs}=typeAll(dev('switch','cx6300m-48p'),['configure terminal','allow-unsupported-transceiver','y','end','show running-config','show allow-unsupported-transceiver']);
 assert.match(outs[1],/^Warning: The use of unsupported transceivers, DACs, and AOCs is at your own risk[\s\S]*Continue \(y\/n\)\? $/);
 assert.equal(net(b).allowUnsupportedTransceiver,true);assert.match(outs[4],/^allow-unsupported-transceiver$/m);assert.equal(outs[5],'Allow unsupported transceivers : yes');
 const n=typeAll(dev('switch','cx6300m-48p'),['configure terminal','allow-unsupported-transceiver','n']);assert.equal(net(n.b).allowUnsupportedTransceiver,undefined);
});

test('Junos: non-Juniper optic → minor alarm + NON-JNPR in show chassis hardware; channel-speed breakout commits into net.breakout',()=>{
 const d=dev('switch','ex4400-48p',{optics:{Fo1:'SR',Fo2:'SR'} as never,opticPn:{Fo1:'SFP-10G-SR',Fo2:'EX-SFP-10GE-SR'}});
 const {outs}=typeAll(d,['show chassis alarms','show chassis hardware']);
 assert.match(outs[0],/Minor\s+FPC 0 PIC 2 Xcvr 0: Unsupported optic \(CISCO-FINISAR SFP-10G-SR, non-Juniper\)/);assert.doesNotMatch(outs[0],/Xcvr 1: Unsupported/);
 assert.match(outs[1],/Xcvr 0\s+NON-JNPR\s+FNS\d{6}[A-Z]\s+SFP-10G-SR/);assert.match(outs[1],/Xcvr 1\s+REV 01\s+740-0\d{5}\s+1AC\d{6}[A-Z]\s+EX-SFP-10GE-SR/);
 const bo=typeAll(dev('switch','ex4400-48p'),['configure','set chassis fpc 0 pic 1 port 1 channel-speed 25g','commit and-quit','show configuration | display set']);
 assert.deepEqual(Object.values(net(bo.b).breakout as object),[{legs:4,speed:'25g'}]);assert.match(bo.outs[3],/set chassis fpc 0 pic 1 port 1 channel-speed 25g/);
 const bad=typeAll(dev('switch','ex4400-48p'),['configure','set chassis fpc 0 pic 2 port 0 channel-speed 25g','commit']);assert.match(bad.outs[2],/does not support channelization|invalid channel speed/);
});

test('IOS-XE inventory lists the seated part (Device.opticPn → catalogue PN), Catalyst hw-module breakout stored + rendered; NX-OS show interface breakout',()=>{
 const d=dev('switch','c9500-48y4c',{optics:{Cu1:'SR',Fo48:'SR4'} as never,opticPn:{Cu1:'GEN-25G-SR'.replace('GEN-25G-SR','SFP-25G-SR-S')}});
 const inv=typeAll(d,['enable','show inventory']).outs[1];assert.match(inv,/PID: SFP-25G-SR-S/);
 const {b,outs}=typeAll(dev('switch','c9500-48y4c'),['enable','configure terminal','hw-module breakout 52','end','show running-config']);
 assert.deepEqual(Object.values(net(b).breakout as object),[{legs:4,speed:'25g'}]);assert.match(outs[4],/^hw-module breakout 52$/m);
 const nx=typeAll(dev('switch','nexus-9336c-fx2'),['configure terminal','interface breakout module 1 port 1 map 25g-4x','end','show interface breakout']);assert.match(nx.outs[3],/^1\s+1\s+25g-4x$/m);
});

test('FEC per vendor writes ifaces[p].fec (engine names) and renders back; intents interface-fec / interface-breakout / service-unsupported-transceiver',async()=>{
 const {commandsFor,checkLines}=await import('../src/cli/intents.ts');
 const c9=typeAll(dev('switch','c9500-48y4c'),['enable','configure terminal','interface Twe1/0/1','fec cl91','end','show running-config interface Twe1/0/1']);assert.equal((net(c9.b).ifaces as Record<string,{fec?:string}>).Cu1.fec,'rs');assert.match(c9.outs[5],/^ fec cl91$/m);
 const nx=typeAll(dev('switch','nexus-9336c-fx2'),['configure terminal','interface Ethernet1/1','fec fc-fec','end']);assert.ok(Object.values(net(nx.b).ifaces as Record<string,{fec?:string}>).some(x=>x.fec==='fc'));
 const eo=typeAll(dev('switch','arista-7050cx3-32s'),['enable','configure','interface Ethernet1/1','error-correction encoding reed-solomon','end']);assert.ok(Object.values(net(eo.b).ifaces as Record<string,{fec?:string}>).some(x=>x.fec==='rs'));
 for(const [k,m,i,pr] of [['switch','c9500-48y4c','interface-fec',{mode:'rs'}],['switch','nexus-9336c-fx2','interface-fec',{mode:'fc'}],['switch','arista-7050cx3-32s','interface-fec',{mode:'rs'}],['switch','sn5600','interface-fec',{mode:'rs'}],['switch','cx6300m-48p','interface-fec',{mode:'rs'}],
   ['switch','nexus-9336c-fx2','interface-breakout',{legs:4,speed:'25g'}],['switch','arista-7050cx3-32s','interface-breakout',{legs:4,speed:'25g'}],['switch','sn5600','interface-breakout',{legs:2}],['switch','ex4400-48p','interface-breakout',{legs:4,speed:'25g'}],
   ['switch','c9300-48p','service-unsupported-transceiver',{}],['switch','nexus-93180yc-fx3','service-unsupported-transceiver',{}],['switch','cx6300m-48p','service-unsupported-transceiver',{}],['switch','arista-7050cx3-32s','service-unsupported-transceiver',{customer:'ACME',key:'0123456789abcdef'}]] as const){
  const d=dev(k,m);const r=commandsFor(d,i,pr as never);assert.equal(r.kind,'cli',`${m} ${i}: ${JSON.stringify(r)}`);const c=checkLines(undefined,d,(r as {lines:string[]}).lines);assert.deepEqual(c.refusals,[],`${m} ${i}`);}
 assert.equal(commandsFor(dev('switch','ex4400-48p'),'service-unsupported-transceiver').kind,'unsupported');assert.equal(commandsFor(dev('switch','arista-7050cx3-32s'),'service-unsupported-transceiver').kind,'unsupported');
});
