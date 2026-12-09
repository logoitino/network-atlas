/* v49 "truth" corrections (fact-check audit /tmp/atlas/truth/AUDIT-1.md) — each test names its AUDIT id and source. */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Board,type Device} from '../src/board.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {commandsFor,checkLines} from '../src/cli/intents.ts';
import {explainLine} from '../src/cli/messages.ts';
import {unsupportedOpticLog} from '../src/net/optlink.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const dev=(m:string,k:Any='switch'):Device=>({...make(k,0),id:'d',name:'SW1',modelKey:m,net:{setupDone:true}} as Any);
function cli(d:Device,lines:string[],rt?:Any){let b:Board={...blank(),devices:[d]};let s:Any=consoleStartCli(d);const out:string[]=[];for(const l of lines){const r=runLiveCli(b,'d',s,l,rt);b=r.board;s=r.session;out.push(r.output);}return {b,out};}

test('A095: Cumulus offers VRRP (nv set interface vlanX ip vrrp virtual-router …) and replays it; HSRP is refused with the VRRP/VRR hint (CL 5.9 VRRP docs)',()=>{
 const d=dev('sn5600');const r=commandsFor(d,'vrrp',{vlan:10,group:10,vip:'10.10.10.1',priority:120});assert.equal(r.kind,'cli');
 assert.ok((r as Any).body.includes('nv set interface vlan10 ip vrrp virtual-router 10 address 10.10.10.1'),JSON.stringify(r));assert.ok((r as Any).body.includes('nv set interface vlan10 ip vrrp virtual-router 10 priority 120'));
 assert.deepEqual(checkLines(undefined,d,(r as Any).lines).refusals,[]);
 const h=commandsFor(d,'hsrp',{vlan:10,group:10,vip:'10.10.10.1'});assert.equal(h.kind,'unsupported');assert.match((h as Any).reason,/VRRP .*VRR/);
 const t=cli(d,['nv set bridge domain br_default vlan 10','nv set interface vlan10 ip address 10.10.10.2/24','nv set interface vlan10 ip vrrp virtual-router 10 address 10.10.10.1','nv set interface vlan10 ip vrrp virtual-router 10 priority 120','nv config apply']);
 const g=(t.b.devices[0].net as Any).svis['10'].standby['10'];assert.deepEqual(g,{proto:'vrrp',ip:'10.10.10.1',priority:120});
 assert.match(cli(t.b.devices[0],['nv config show -o commands']).out[0],/nv set interface vlan10 ip vrrp virtual-router 10 address 10\.10\.10\.1/);
 assert.match(cli(d,['nv set interface vlan10 ip vrrp virtual-router 10 priority 255','nv config apply']).out.join('\n'),/out of range \(1-254\)/);});

test('A101: third-party optic on a Catalyst IOS-XE switch logs %PLATFORM_PM-6-MODULE_ERRDISABLE then %PM-4-ERR_DISABLE gbic-invalid; classic IOS 15 keeps %PHY-4-UNSUPPORTED_TRANSCEIVER; NX-OS shows "SFP vendor not supported" (Cisco doc 200296)',()=>{
 const xe=unsupportedOpticLog(dev('c9300-48p'),'gbic-invalid','Gi1/1/1','SFP-10G-SR-3P');assert.match(xe,/^%PLATFORM_PM-6-MODULE_ERRDISABLE: The inserted SFP module with interface name Gi1\/1\/1 is not supported\n%PM-4-ERR_DISABLE: gbic-invalid error detected on Gi1\/1\/1, putting Gi1\/1\/1 in err-disable state$/);
 assert.match(unsupportedOpticLog(dev('ws-c2960x-48fpd-l'),'gbic-invalid','Gi1/0/49','X'),/^%PHY-4-UNSUPPORTED_TRANSCEIVER: Unsupported transceiver found in Gi1\/0\/49\n%PM-4-ERR_DISABLE: gbic-invalid/);
 assert.equal(unsupportedOpticLog(dev('nexus-93180yc-fx3'),'gbic-invalid','Ethernet1/14','X'),'Ethernet1/14 is down (SFP vendor not supported)');
 const s=dev('c9300-48p');for(const l of xe.split('\n'))assert.ok(explainLine(s,l),l);assert.equal(explainLine(s,xe.split('\n')[0])?.id,'xcvr-unsupported');
 assert.equal(explainLine(dev('nexus-93180yc-fx3'),'Ethernet1/14 is down (SFP vendor not supported)')?.id,'xcvr-unsupported');});

test('A106 / A107 / A109: the invented mnemonics are gone (LINK-4-SPEED_DOWNSHIFT, ETH-4-CRC, XCVR-4-UNSUPPORTED)',()=>{
 const d=dev('c9300-48p');for(const l of ['%LINK-4-SPEED_DOWNSHIFT: Gi1/0/1 speed downshifted','%ETH-4-CRC: CRC errors on Gi1/0/1','%ETH_PORT-4-CRC: x'])assert.notEqual(explainLine(d,l)?.id,l.includes('DOWNSHIFT')?'speed-downshift':'crc',l);
 const a=unsupportedOpticLog(dev('arista-7050cx3-32s'),'xcvr-unsupported','Ethernet1','QSFP-100G-LR4-3P');assert.doesNotMatch(a,/^%/,'no invented EOS syslog mnemonic');assert.equal(explainLine(dev('arista-7050cx3-32s'),a)?.id,'xcvr-arista');});

test('A028: show ip bgp prints the RPKI legend only when RPKI is configured (Cisco BGP command reference)',()=>{
 const t=cli(dev('c8300-2n2s-4t2x','router'),['','enable','configure terminal','router bgp 65001','neighbor 10.0.0.2 remote-as 65002','end','show ip bgp']);
 assert.doesNotMatch(t.out.at(-1)!,/RPKI validation codes/);assert.match(t.out.at(-1)!,/Origin codes: i - IGP, e - EGP, \? - incomplete/);
 const d2={...dev('c8300-2n2s-4t2x','router'),net:{setupDone:true,bgp:{asn:65001,neighbors:[],networks:[],rpki:{servers:['10.0.0.9']}}}} as Any as Device;assert.match(cli(d2,['','enable','show ip bgp']).out.at(-1)!,/RPKI validation codes: V valid, I invalid, N Not found/);});

test('A042: show mpls ldp neighbor — the higher transport address is active and connects to the other side\'s TCP 646 (RFC 5036 §2.5.4)',()=>{
 const base={...dev('c8300-2n2s-4t2x','router'),net:{setupDone:true,ldp:{routerId:'1.1.1.1'}}} as Any as Device;
 const rt=(peer:string)=>({routes:()=>[],ldpNeighbors:()=>[{peer,routerId:peer,iface:'Cu1',state:'Oper'}]});
 const lower=cli(base,['','enable','show mpls ldp neighbor'],rt('2.2.2.2')).out.at(-1)!;assert.match(lower,/TCP connection: 2\.2\.2\.2\.\d+ - 1\.1\.1\.1\.646/,'peer is higher → peer active, we listen on 646');
 const b2={...base,net:{setupDone:true,ldp:{routerId:'9.9.9.9'}}} as Any as Device;assert.match(cli(b2,['','enable','show mpls ldp neighbor'],rt('2.2.2.2')).out.at(-1)!,/TCP connection: 2\.2\.2\.2\.646 - 9\.9\.9\.9\.\d+/,'we are higher → we connect to the peer\'s 646');});

test('A060: show dot1x all — ServerTimeout default 30 s (Cisco 802.1X configuration guide)',()=>{
 const t=cli(dev('c9300-48p'),['','enable','configure terminal','dot1x system-auth-control','interface GigabitEthernet1/0/5','authentication port-control auto','dot1x pae authenticator','end','show dot1x all']);assert.match(t.out.at(-1)!,/ServerTimeout\s+= 30/);});

test('A032 / A033: NX-OS has no router-level default local-preference; no platform accepts `neighbor X local-preference` — route-map hint instead',()=>{
 const n=cli(dev('nexus-9336c-fx2'),['configure terminal','feature bgp','router bgp 65001','default local-preference 150','bgp default local-preference 150','neighbor 10.0.0.2','exit','neighbor 10.0.0.2 local-preference 200']);
 assert.match(n.out[3],/Invalid command[\s\S]*route-map/);assert.match(n.out[4],/Invalid command[\s\S]*route-map/);assert.match(n.out[7],/Invalid[\s\S]*set local-preference/);
 for(const [m,ent] of [['arista-720xp-48zc2',['enable','configure']],['c8300-2n2s-4t2x',['','enable','configure terminal']]] as const){const t=cli(dev(m,m.startsWith('c8')?'router':'switch'),[...ent,'router bgp 65001','neighbor 10.0.0.2 remote-as 65002','neighbor 10.0.0.2 local-preference 200']);assert.match(t.out.at(-1)!,/Invalid[\s\S]*set local-preference/,m);}
 const e=cli(dev('arista-720xp-48zc2'),['enable','configure','router bgp 65001','bgp default local-preference 150','end','show running-config']);assert.match(e.out.at(-1)!,/bgp default local-preference 150/,'EOS/IOS keep the router-level default');});
