/* v41: one source of truth for vendor commands (src/cli/intents.ts). For EVERY catalog model × EVERY intent the generated lines are
   accepted by that model's own CLI with zero refusals — or the intent is GUI steps / unsupported with a reason. Plus brand checks:
   Cisco syntax only on Cisco, Arista on Arista, Junos set+commit, etc. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {make,type Device,type Kind} from '../src/board.ts';
import {applianceModels,references,type ApplianceKind,type Reference} from '../src/references.ts';
import {commandsFor,checkLines,isCommandValidFor,intentsFor,verifyFor,INTENTS} from '../src/manage.ts';

const all=():Device[]=>[...(Object.keys(applianceModels) as ApplianceKind[]).flatMap(kind=>applianceModels[kind].map(m=>({...make(kind as Kind,0),id:'dut',name:'DUT',modelKey:m.key}) as Device)),
 ...(Object.keys(references) as Reference[]).map(reference=>({...make('switch',0),id:'dut',name:'DUT',reference,modelKey:undefined}) as Device)];
const dev=(kind:Kind,modelKey:string)=>({...make(kind,0),id:'dut',name:'DUT',modelKey}) as Device;
const tag=(d:Device)=>String(d.modelKey??d.reference);

test('catalog-wide: every model × every intent replays on its own CLI with zero refusals, or is GUI / unsupported with a reason',()=>{
 const bad:string[]=[];let cli=0;
 for(const d of all())for(const i of INTENTS){const r=commandsFor(d,i);
  if(r.kind==='unsupported'){if(!r.reason||r.reason.length<8)bad.push(`${tag(d)} ${i}: unsupported without a reason`);continue;}
  if(r.kind==='gui'){if(!r.steps.length)bad.push(`${tag(d)} ${i}: empty GUI steps`);continue;}
  cli++;const dd=r.prereq?{...d,net:{...(d.net??{}),license:r.prereq.licence}} as Device:d;const c=checkLines(undefined,dd,r.lines);
  if(!c.ok)bad.push(`${tag(d)} ${i}: ${c.refusals[0].line.trim()} => ${c.refusals[0].output.slice(0,120)}`);}
 assert.deepEqual(bad,[]);assert.ok(cli>1200,`${cli} CLI intents checked`);
});

test('brand-correct syntax: Cisco only on Cisco, Arista on Arista, Junos set+commit, AOS-CX, FortiOS, PAN-OS, NVUE; GUI for UniFi/Meraki',()=>{
 const L=(k:Kind,m:string,i:string,p={})=>{const r=commandsFor(dev(k,m),i,p);return r.kind==='cli'?r.lines.join('\n'):r.kind==='gui'?`GUI:${r.steps.join(' | ')}`:`UNSUPPORTED:${r.reason}`;};
 assert.match(L('switch','c9300-48p','access-port',{port:'Cu5',vlan:30}),/^enable\nconfigure terminal\nvlan 30\nexit\ninterface Gi1\/0\/5\n switchport mode access\n switchport access vlan 30/);
 assert.match(L('switch','arista-720xp-48zc2','access-port',{port:'Cu5',vlan:30}),/^enable\nconfigure\nvlan 30\nexit\ninterface Ethernet5\n   switchport mode access/);
 assert.match(L('switch','ex4400-48p','access-port',{port:'Cu5',vlan:30}),/^configure\nset vlans v30 vlan-id 30\nset interfaces ge-0\/0\/4 unit 0 family ethernet-switching interface-mode access[\s\S]*commit and-quit$/);
 assert.match(L('switch','cx6300m-48p','access-port',{port:'Cu5',vlan:30}),/interface 1\/1\/5\n    no shutdown\n    no routing\n    vlan access 30/);
 assert.match(L('switch','nexus-93180yc-fx3','svi',{vlan:30,ip:'10.30.0.1',mask:'255.255.255.0'}),/feature interface-vlan\ninterface Vlan30\n ip address 10\.30\.0\.1\/24/);
 assert.match(L('switch','sn5600','access-port',{vlan:30}),/nv set interface swp1 bridge domain br_default access 30\nnv config apply$/);
 assert.match(L('firewall','fortigate-100f','default-route',{nextHop:'203.0.113.1'}),/config router static\n    edit 0\n        set gateway 203\.0\.113\.1/);
 assert.match(L('firewall','pa-3220','hostname',{hostname:'PA1'}),/^configure\nset deviceconfig system hostname PA1\ncommit\nexit$/);
 assert.match(L('switch','arista-720xp-48zc2','hsrp'),/^UNSUPPORTED:HSRP is Cisco-proprietary — on Arista use VRRP or VARP/);assert.match(L('switch','arista-720xp-48zc2','varp'),/ip virtual-router address/);
 assert.match(L('switch','c9300-48p','varp'),/^UNSUPPORTED:VARP .* Arista/);assert.match(L('router','c8300-2n2s-4t2x','vlan'),/^UNSUPPORTED:VLANs is a switch feature/);
 assert.match(L('router','c8300-2n2s-4t2x','svi',{port:'Cu2',vlan:10}),/interface Gi0\/0\/1\.10\n encapsulation dot1Q 10/);
 assert.match(L('switch','usw-pro-24-poe','access-port',{vlan:30}),/^GUI:Open UniFi Network \| Ports/);assert.match(L('switch','ms120-48lp','vlan'),/^GUI:Open Meraki Dashboard/);
 assert.match(L('workstation','precision-5680','host-ip',{ip:'10.1.1.10',mask:'255.255.255.0',gw:'10.1.1.1'}),/^netsh interface ip set address "Ethernet" static 10\.1\.1\.10 255\.255\.255\.0 10\.1\.1\.1$/);
 assert.match(L('server','r760','host-ip',{ip:'10.1.1.10',mask:'255.255.255.0',gw:'10.1.1.1'}),/^ip addr add 10\.1\.1\.10\/24 dev \S+\nip route add default via 10\.1\.1\.1$/);
 assert.match(L('switch','wedge400','vlan'),/^UNSUPPORTED:FBOSS switches take their configuration from the fleet/);
 // Catalyst BGP needs Network Advantage: a reload-bound prerequisite is returned with the lines
 const b=commandsFor(dev('switch','c9300-48p'),'bgp');assert.equal(b.kind,'cli');assert.equal((b as {prereq?:{licence:string}}).prereq?.licence,'network-advantage');
 // aliases from the engine diagnose fixes
 assert.deepEqual(commandsFor(dev('switch','c9300-48p'),'accessVlan',{port:'Cu2',vlan:10}),commandsFor(dev('switch','c9300-48p'),'access-port',{port:'Cu2',vlan:10}));
});

test('verifyFor / intentsFor / isCommandValidFor use the vendor parser',()=>{
 assert.deepEqual(verifyFor(dev('switch','c9300-48p'),'trunk-port'),['show interfaces trunk']);assert.deepEqual(verifyFor(dev('switch','ex4400-48p'),'vlan'),['show vlans']);assert.deepEqual(verifyFor(dev('switch','arista-720xp-48zc2'),'varp'),['show ip virtual-router']);
 assert.ok(intentsFor(dev('switch','c9300-48p')).includes('hsrp'));assert.ok(!intentsFor(dev('switch','arista-720xp-48zc2')).includes('hsrp'));
 assert.deepEqual(isCommandValidFor(dev('switch','c9300-48p'),'spanning-tree mode rapid-pvst'),{ok:true});
 assert.equal(isCommandValidFor(dev('switch','arista-720xp-48zc2'),'standby 1 ip 10.0.0.1').ok,false);
 assert.equal(isCommandValidFor(dev('switch','ex4400-48p'),'set vlans v10 vlan-id 10').ok,true);assert.equal(isCommandValidFor(dev('switch','ex4400-48p'),'vlan 10').ok,false);
});

test('actionPhrase / portAdminPhrase / vendorLabel: prose and toasts in the device\'s own wording',async()=>{const {actionPhrase,portAdminPhrase,vendorLabel,fromIosLines}=await import('../src/cli/intents.ts');
 const D=(k:Kind,m:string)=>dev(k,m);
 assert.equal(portAdminPhrase(D('switch','c9300-48p'),'Cu2',true),'enabled (no shutdown)');
 assert.equal(portAdminPhrase(D('switch','ex4400-48p'),'Cu2',true),'enabled (delete interfaces ge-0/0/1 disable)');
 assert.equal(portAdminPhrase(D('firewall','fortigate-100f'),'Cu2',false),'disabled (set status down)');
 assert.match(portAdminPhrase(D('switch','usw-pro-24-poe'),'Cu2',true),/^enabled \(.*Apply\)$/);
 assert.equal(actionPhrase(D('switch','c9300-48p'),'save'),'write memory');assert.equal(actionPhrase(D('switch','sn5600'),'save'),'nv config save');
 assert.equal(vendorLabel(D('switch','c9300-48p')),'IOS');assert.equal(vendorLabel(D('switch','ex4400-48p')),'Junos');
 assert.deepEqual(fromIosLines(D('switch','c9300-48p'),['vlan 30',' name VOICE']).lines,['vlan 30',' name VOICE']); // IOS passes through unchanged
 assert.ok(fromIosLines(D('switch','ex4400-48p'),['vlan 30',' name VOICE']).lines.some(l=>/^set vlans VOICE vlan-id 30$|^set vlans v30 vlan-id 30$/.test(l)));
});
