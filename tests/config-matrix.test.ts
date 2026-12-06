/* CONFIG MATRIX: every appliance model gets the same baseline through its own CLI flavour, and the
   result is checked in the device configuration and the vendor's own show output.
   Cells: ✓ works · – unsupported by design (not a capability of that platform/role in the lab) · ✗ bug */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {applianceModels} from '../src/references.ts';
import {make,ports,type Device,type Kind} from '../src/board.ts';
import {flavorOf,cliName} from '../src/cli/common.ts';
import {board,cli,host,show,newRt} from './enterprise-kit.ts';

const FEATURES=['hostname','mgmt','vlan','access','trunk','l3','static','ssh','ntp','syslog','snmp','save'] as const;
type F=typeof FEATURES[number];type Cell='✓'|'–'|'✗';
type Plan={lines:string[];host?:boolean;checks:Partial<Record<F,(d:Device,run:string)=>boolean>>;byDesign:F[]};

const has=(re:RegExp)=>(_d:Device,run:string)=>re.test(run);
function plan(d:Device):Plan{
 const f=flavorOf(d),ps=ports(d),p1=cliName(d,ps[0]),p2=cliName(d,ps[1]??ps[0]),p3=cliName(d,ps[2]??ps[1]??ps[0]);
 const n=(x:Device)=>x.net??{};
 const common={hostname:(x:Device)=>x.name==='MX1',ntp:(x:Device)=>!!n(x).services?.ntp?.servers?.includes('10.99.0.10'),syslog:(x:Device)=>!!n(x).services?.syslog?.hosts?.includes('10.99.0.10'),snmp:(x:Device)=>!!n(x).services?.snmp?.communities?.some(c=>c.name==='MXRO'),ssh:(x:Device)=>!!n(x).users?.some(u=>u.name==='netops')&&!!n(x).services?.ssh?.enabled};
 const l2=d.kind==='switch';
 if(f==='ios'||f==='eos'||f==='nxos'){
  const nx=f==='nxos',eos=f==='eos';
  const lines=[...(eos?['enable']:[]),'configure terminal','hostname MX1',...(nx?['feature interface-vlan','feature ssh']:[]),
   ...(l2?[...(nx||eos?[]:['vlan 99','name MGMT','exit']),'interface vlan 99',nx||eos?'ip address 10.99.0.2/24':'ip address 10.99.0.2 255.255.255.0','no shutdown','exit',...(nx||eos?['ip route 0.0.0.0/0 10.99.0.1']:['ip default-gateway 10.99.0.1'])]
       :[`interface ${p1}`,'ip address 10.99.0.2 255.255.255.0','no shutdown','exit']),
   ...(l2?['vlan 10','name USERS','exit',`interface ${p2}`,'switchport mode access','switchport access vlan 10','exit',`interface ${p3}`,'switchport mode trunk','switchport trunk allowed vlan 10,99','exit']
       :[`interface ${p2}.10`,'encapsulation dot1Q 10','ip address 10.10.0.1 255.255.255.0','exit']),
   ...(l2?[...(nx?[]:['ip routing']),'interface vlan 10',nx||eos?'ip address 10.10.0.1/24':'ip address 10.10.0.1 255.255.255.0','no shutdown','exit']:[`interface ${p3}`,'ip address 10.20.0.1 255.255.255.0','no shutdown','exit']),
   nx||eos?'ip route 10.50.0.0/16 10.99.0.1':'ip route 10.50.0.0 255.255.0.0 10.99.0.1',
   ...(nx?['username netops password N3tops! role network-admin','ssh key rsa 2048','ntp server 10.99.0.10 use-vrf default','logging server 10.99.0.10','snmp-server community MXRO group network-operator']
     :eos?['username netops privilege 15 secret N3tops!','management ssh','exit','ntp server 10.99.0.10','logging host 10.99.0.10','snmp-server community MXRO ro']
     :['ip domain-name lab.example','crypto key generate rsa modulus 2048','ip ssh version 2','username netops privilege 15 secret N3tops!','line vty 0 15','transport input ssh','login local','exit','ntp server 10.99.0.10','logging host 10.99.0.10','snmp-server community MXRO RO']),
   'end',nx?'copy running-config startup-config':'write memory'];
  return {lines,byDesign:l2?[]:['vlan','access'],checks:{...common,
   mgmt:x=>l2?n(x).svis?.['99']?.ip==='10.99.0.2'&&(n(x).defaultGateway==='10.99.0.1'||!!n(x).routes?.some(r=>r.prefix==='0.0.0.0')):Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.99.0.2'),
   vlan:x=>n(x).vlans?.['10']==='USERS',access:x=>JSON.stringify(x.portProfiles?.[ps[1]])===JSON.stringify({mode:'access',vlan:10}),
   trunk:x=>l2?x.portProfiles?.[ps[2]]?.mode==='trunk':Object.values(n(x).ifaces??{}).some(i=>i.sub?.['10']?.vlan===10),
   l3:x=>l2?n(x).svis?.['10']?.ip==='10.10.0.1':Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.20.0.1'),
   static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0'&&r.mask==='255.255.0.0'),
   save:x=>!!n(x).saved&&!!n(x).startup}};
 }
 if(f==='junos'){
  const lines=['configure','set system host-name MX1','set system services ssh','set system login user netops class super-user authentication plain-text-password-value N3tops!','set system ntp server 10.99.0.10','set system syslog host 10.99.0.10 any notice','set snmp community MXRO authorization read-only',
   ...(l2?['set vlans MGMT vlan-id 99','set vlans MGMT l3-interface irb.99','set interfaces irb unit 99 family inet address 10.99.0.2/24','set vlans USERS vlan-id 10','set vlans USERS l3-interface irb.10','set interfaces irb unit 10 family inet address 10.10.0.1/24',
     `set interfaces ${p2} unit 0 family ethernet-switching interface-mode access`,`set interfaces ${p2} unit 0 family ethernet-switching vlan members USERS`,`set interfaces ${p3} unit 0 family ethernet-switching interface-mode trunk`,`set interfaces ${p3} unit 0 family ethernet-switching vlan members USERS`,`set interfaces ${p3} unit 0 family ethernet-switching vlan members MGMT`]
    :[`set interfaces ${p1} unit 0 family inet address 10.99.0.2/24`,`set interfaces ${p2} unit 10 vlan-id 10`,`set interfaces ${p2} unit 10 family inet address 10.10.0.1/24`,`set interfaces ${p3} unit 0 family inet address 10.20.0.1/24`]),
   'set routing-options static route 0.0.0.0/0 next-hop 10.99.0.1','set routing-options static route 10.50.0.0/16 next-hop 10.99.0.1','commit and-quit'];
  return {lines,byDesign:l2?[]:['vlan','access'],checks:{...common,ssh:x=>!!n(x).users?.some(u=>u.name==='netops')&&!!n(x).services?.ssh?.enabled,
   mgmt:x=>(l2?n(x).svis?.['99']?.ip==='10.99.0.2':Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.99.0.2'))&&!!n(x).routes?.some(r=>r.prefix==='0.0.0.0'),
   vlan:x=>n(x).vlans?.['10']==='USERS',access:x=>JSON.stringify(x.portProfiles?.[ps[1]])===JSON.stringify({mode:'access',vlan:10}),
   trunk:x=>l2?x.portProfiles?.[ps[2]]?.mode==='trunk':Object.values(n(x).ifaces??{}).some(i=>i.sub?.['10']?.vlan===10),
   l3:x=>l2?n(x).svis?.['10']?.ip==='10.10.0.1':Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.20.0.1'),
   static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0'),save:x=>((x.net??{}) as {junosCommits?:unknown[]}).junosCommits!==undefined}};
 }
 if(f==='fboss'){
  return {lines:['fboss2 config hostname MX1','fboss2 config vlan 10 name USERS',`fboss2 config interface ${p1} address 10.10.0.1/24`,'fboss2 config route 10.50.0.0/16 nexthop 10.10.0.254'],
   byDesign:['mgmt','access','trunk','ssh','ntp','syslog','snmp','save'],
   checks:{hostname:common.hostname,vlan:x=>n(x).vlans?.['10']==='USERS',l3:x=>Object.values(n(x).ifaces??{}).some(i=>i.ip==='10.10.0.1'),static:x=>!!n(x).routes?.some(r=>r.prefix==='10.50.0.0')}};
 }
 // end devices
 if(d.kind==='server')return {host:true,lines:['hostnamectl set-hostname MX1',`ip addr add 10.99.0.20/24 dev ${p1}`,'ip route add default via 10.99.0.1','systemctl enable --now sshd','systemctl enable --now chronyd','systemctl enable --now rsyslog','systemctl enable --now snmpd'],
  byDesign:['vlan','access','trunk','l3','static','save'],checks:{hostname:common.hostname,mgmt:x=>n(x).host?.ip==='10.99.0.20'&&n(x).host?.gateway==='10.99.0.1',ssh:x=>!!n(x).services?.ssh?.enabled,ntp:x=>!!n(x).services?.ntp?.master,syslog:x=>!!n(x).services?.syslog?.server,snmp:x=>!!n(x).services?.snmp?.communities?.length}};
 if(d.kind==='workstation')return {host:true,lines:['Rename-Computer -NewName MX1','netsh interface ip set address "Ethernet" static 10.99.0.30 255.255.255.0 10.99.0.1','netsh interface ip set dns "Ethernet" static 10.99.0.10'],
  byDesign:['vlan','access','trunk','l3','static','ssh','ntp','syslog','snmp','save'],checks:{hostname:common.hostname,mgmt:x=>n(x).host?.ip==='10.99.0.30'&&n(x).host?.gateway==='10.99.0.1'&&n(x).host?.dns==='10.99.0.10'}};
 if(d.kind==='ap'||d.kind==='phone')return {host:true,lines:['ip address 10.99.0.40 255.255.255.0 10.99.0.1','ip dns 10.99.0.10'],
  byDesign:['hostname','vlan','access','trunk','l3','static','ssh','ntp','syslog','snmp','save'],checks:{mgmt:x=>n(x).host?.ip==='10.99.0.40'&&n(x).host?.dns==='10.99.0.10'}};
 return {lines:[],byDesign:[...FEATURES],checks:{}};
}

test('config matrix: every model accepts the baseline through its own CLI and reflects it in its config',()=>{
 const rt=newRt();
 const models:{kind:Kind;key:string;ref?:boolean}[]=[...Object.entries(applianceModels).flatMap(([k,l])=>l.map(m=>({kind:k as Kind,key:m.key}))),{kind:'switch',key:'nexus-93180yc-fx3',ref:true},{kind:'switch',key:'qfx5120-48y',ref:true},{kind:'switch',key:'cx-8325-jl625a',ref:true}];
 const rows:string[]=[];const bugs:string[]=[];let ok=0,design=0;
 for(const m of models){
  const d0:Device={...make(m.kind,0),id:'mx',name:'Factory',...(m.ref?{reference:m.key as never}:{modelKey:m.key as never}),net:{setupDone:true} as Device['net']};
  if(m.kind==='patch'){d0.net=undefined;}
  let b=board([d0]);const p=plan(d0);const errs:string[]=[];
  if(p.lines.length){const r=p.host?host(b,'mx',p.lines,rt):cli(b,'mx',p.lines,rt);b=r.b;errs.push(...r.errors);}
  const d=b.devices[0];const run=d.kind==='patch'||!p.lines.length?'':p.host?'':show(b,'mx',flavorOf(d)==='fboss'?'fboss2 config show':flavorOf(d)==='junos'?'show configuration | display set':'show running-config',rt);
  const f2=flavorOf(d);const hostShow=p.host&&p.lines.length?host(b,'mx',[d.kind==='workstation'?'netsh interface ip show config':d.kind==='server'?'ip a':'show ip'],rt).out:'';
  const R:Partial<Record<F,RegExp>>=f2==='junos'?{hostname:/set system host-name MX1/,static:/static route 10\.50\.0\.0\/16 next-hop 10\.99\.0\.1/,ntp:/set system ntp server 10\.99\.0\.10/,syslog:/syslog host 10\.99\.0\.10/,snmp:/set snmp community MXRO authorization read-only/,ssh:/set system services ssh/}
   :f2==='fboss'?{l3:/"10\.10\.0\.1\/24"/,static:/10\.50\.0\.0\/16/}
   :p.host?{mgmt:/10\.99\.0\.(20|30|40)/}
   :{hostname:/hostname MX1/,static:/ip route 10\.50\.0\.0(\/16| 255\.255\.0\.0) 10\.99\.0\.1/,ntp:/ntp server 10\.99\.0\.10/,syslog:/logging host 10\.99\.0\.10/,snmp:/snmp-server community MXRO/,ssh:/username netops privilege 15/,vlan:/vlan 10\n name USERS/,l3:/ip address 10\.(10|20)\.0\.1/};
  const shown=(feat:F)=>{const re=R[feat];return !re||re.test(p.host?hostShow:run);};
  const cells=FEATURES.map(feat=>{if(p.byDesign.includes(feat)){design++;return '–';}const chk=p.checks[feat];const good=!!chk&&chk(d,run)&&shown(feat)&&!errs.length;if(good)ok++;else bugs.push(`${m.key}: ${feat}${errs.length?` (${errs[0]})`:!shown(feat)?' (not shown in config/show output)':''}`);return good?'✓':'✗';});
  rows.push(`${m.key.padEnd(18)} ${flavorOf(d).padEnd(5)} ${cells.join('  ')}`);
 }
 const table=[`${'model'.padEnd(18)} ${'cli'.padEnd(5)} ${FEATURES.map(f=>f.slice(0,2)).join(' ')}`,...rows,'',`✓ ${ok}  – ${design} (unsupported by design)  ✗ ${bugs.length}`].join('\n');
 console.log('\nCONFIG MATRIX ('+FEATURES.join(', ')+')\n'+table);
 assert.deepEqual(bugs,[],'matrix bugs');
});
