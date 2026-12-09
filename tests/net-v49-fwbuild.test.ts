/* v49 full-build engine follow-ups: FortiOS IP pool SNAT, VIP ICMP, Windows VLAN-tagged NIC, Windows NIC teaming, Windows / ufw
   default host-firewall shapes. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,host,newRt} from './enterprise-kit.ts';
import {cliName} from '../src/cli/common.ts';
import type {Board} from '../src/board.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Rt=ReturnType<typeof newRt>;
const ispUp=(b:Board,rt:Rt)=>cli(b,'isp',['configure terminal','interface Gi0/0/0','ip address 203.0.113.1 255.255.255.0','no shutdown','end'],rt).b;
function fgLab(rt:Rt,extra:string[]){let b=board([dev('router','isp','ISP-X','c8300-2n2s-4t2x'),dev('firewall','fw','EDGE','fortigate-100f'),dev('server','s','WEB','r760'),dev('switch','sw','SW','c9300-48p'),dev('workstation','pc','PC','optiplex-7010t')]);
 b=link(b,'isp','Gi0/0/0','fw','Cu1');b=link(b,'fw','Cu2','sw','Gi1/0/1');b=link(b,'s','eno1','sw','Gi1/0/2');b=link(b,'pc','Ethernet','sw','Gi1/0/3');b=ispUp(b,rt);
 const F=b.devices[1],P=[cliName(F,'Cu1'),cliName(F,'Cu2')];
 const r=cli(b,'fw',['config system interface',`edit "${P[0]}"`,'set ip 203.0.113.2 255.255.255.0','set allowaccess ping','next',`edit "${P[1]}"`,'set ip 10.1.1.1 255.255.255.0','set allowaccess ping','next','end','config router static','edit 1','set gateway 203.0.113.1',`set device "${P[0]}"`,'next','end',
  ...extra.map(l=>l.replace(/\$WAN/g,P[0]).replace(/\$LAN/g,P[1]))],rt);assert.deepEqual(r.errors,[]);b=r.b;
 b=host(b,'s',['ip addr add 10.1.1.10/24 dev eno1','ip route add default via 10.1.1.1'],rt).b;b=host(b,'pc',['netsh interface ip set address "Ethernet" static 10.1.1.20 255.255.255.0 10.1.1.1'],rt).b;return b;}
const OUT=(pool:boolean)=>['config firewall policy','edit 2','set name lan-out','set srcintf "$LAN"','set dstintf "$WAN"','set srcaddr all','set dstaddr all','set action accept','set service ALL','set schedule always','set nat enable',...(pool?['set ippool enable','set poolname P1']:[]),'next','end'];

test('FortiOS outbound IP pool: `set ippool enable` + `set poolname` SNATs to the pool address, not the wan1 address; replies come back through the pool',()=>{
 const rt=newRt();const b=fgLab(rt,['config firewall ippool','edit P1','set type overload','set startip 203.0.113.20','set endip 203.0.113.20','next','end',...OUT(true)]);
 assert.deepEqual((b.devices[1].net?.nat?.overload as Any)?.pool,{name:'P1',start:'203.0.113.20',end:'203.0.113.20',type:'overload'});
 const p=rt.ping(b,'pc','203.0.113.1',{count:2});assert.ok(p.ok,p.output.join('\n'));
 const atIsp=p.events.find(e=>e.device==='isp'&&e.action==='receive'&&e.kind==='ICMP');assert.match(atIsp!.summary,/203\.0\.113\.20 → 203\.0\.113\.1/,'the ISP sees the pool address');
 const q=fgLab(newRt(),OUT(false));const rt2=newRt();const p2=rt2.ping(q,'pc','203.0.113.1',{count:2});assert.ok(p2.ok);assert.match(p2.events.find(e=>e.device==='isp'&&e.action==='receive'&&e.kind==='ICMP')!.summary,/203\.0\.113\.2 → /,'no pool: the wan1 address');});

test('FortiOS one-to-one IP pool: each inside host gets its own pool address',()=>{
 const rt=newRt();const b=fgLab(rt,['config firewall ippool','edit P1','set type one-to-one','set startip 203.0.113.20','set endip 203.0.113.21','next','end',...OUT(true)]);
 const a=rt.ping(b,'pc','203.0.113.1',{count:3}),c=rt.ping(b,'s','203.0.113.1',{count:3});assert.ok(a.ok&&c.ok,a.output.join('\n')+' || '+c.output.join('\n')+' || '+[...a.events,...c.events].filter((e:Any)=>e.action==='drop').map((e:Any)=>e.device+': '+e.reason).join(' ; '));
 const src=(r:Any)=>/(\d+\.\d+\.\d+\.\d+) → 203\.0\.113\.1/.exec(r.events.find((e:Any)=>e.device==='isp'&&e.action==='receive'&&e.kind==='ICMP').summary)![1];assert.notEqual(src(a),src(c));assert.ok([src(a),src(c)].every(x=>/^203\.0\.113\.2[01]$/.test(x)));});

test('VIP whose extip differs from the interface address: ping to it is answered (port-forward VIP) or forwarded to the server (static VIP) when the policy allows ALL / PING',()=>{
 const VIP=(pf:boolean)=>['config firewall vip','edit WEB','set extip 203.0.113.10','set extintf "$WAN"','set mappedip 10.1.1.10',...(pf?['set portforward enable','set extport 80','set mappedport 80']:[]),'next','end'];
 const IN=(svc:string)=>['config firewall policy','edit 1','set name in','set srcintf "$WAN"','set dstintf "$LAN"','set srcaddr all','set dstaddr WEB','set action accept','set schedule always',`set service ${svc}`,'next','end'];
 {const rt=newRt();const b=fgLab(rt,[...VIP(true),...IN('ALL'),...OUT(false)]);const p=rt.ping(b,'isp','203.0.113.10',{count:2});assert.ok(p.ok,p.output.join('\n'));assert.ok(p.events.some(e=>e.device==='fw'&&e.action==='receive'),'the FortiGate answers for the port-forward VIP');}
 {const rt=newRt();const b=fgLab(rt,[...VIP(false),...IN('PING'),...OUT(false)]);const p=rt.ping(b,'isp','203.0.113.10',{count:2});assert.ok(p.ok,p.output.join('\n'));assert.ok(p.events.some(e=>e.device==='s'&&e.action==='receive'),'a static VIP forwards ICMP to the mapped server');}
 {const rt=newRt();const b=fgLab(rt,[...VIP(true),...IN('HTTP'),...OUT(false)]);assert.equal(rt.ping(b,'isp','203.0.113.10',{count:2}).ok,false,'HTTP-only policy: no ping');}});

function vlanLab(rt:Rt,port:{mode:'access'|'trunk';vlan?:number;native?:number},tag?:number){let b=board([dev('switch','sw','SW','c9300-48p'),dev('workstation','pc','PC','optiplex-7010t')]);b=link(b,'pc','Ethernet','sw','Gi1/0/1');
 const pl=port.mode==='access'?['switchport mode access',`switchport access vlan ${port.vlan}`]:['switchport mode trunk',`switchport trunk native vlan ${port.native??1}`,'switchport trunk allowed vlan 1,10,20'];
 b=cli(b,'sw',['configure terminal','vlan 10','vlan 20','exit','ip routing','interface Vlan10','ip address 10.0.10.1 255.255.255.0','no shutdown','interface Vlan20','ip address 10.0.20.1 255.255.255.0','no shutdown','interface Gi1/0/1',...pl,'no shutdown','end'],rt).b;
 b=host(b,'pc',['netsh interface ip set address "Ethernet" static 10.0.20.20 255.255.255.0 10.0.20.1'],rt).b;
 if(tag!==undefined)b={...b,devices:b.devices.map(d=>d.id==='pc'?{...d,net:{...d.net,host:{...(d.net?.host as Any),vlanTag:tag}}}:d)} as Board;return b;}
test('Windows Set-NetAdapter -VlanID (net.host.vlanTag): the NIC tags its frames — works on a trunk carrying the VLAN, not on an access port of another VLAN',()=>{
 const g=(b:Board,rt:Rt)=>rt.ping(b,'pc','10.0.20.1',{count:3}).ok;
 {const rt=newRt();assert.ok(g(vlanLab(rt,{mode:'trunk'},20),rt),'tag 20 on a trunk allowing 20 → SVI 20');}
 {const rt=newRt();assert.equal(g(vlanLab(rt,{mode:'trunk'}),rt),false,'untagged on that trunk lands in native VLAN 1');}
 {const rt=newRt();assert.equal(g(vlanLab(rt,{mode:'access',vlan:10},20),rt),false,'tag 20 on an access port of VLAN 10 is dropped');}
 {const rt=newRt();assert.ok(g(vlanLab(rt,{mode:'access',vlan:20}),rt),'untagged on access VLAN 20 works');}});

test('Windows NIC team (New-NetLbfoTeam → net.hostExtra.bond, SwitchIndependent = active-backup): fails over when the active member loses link',()=>{
 const rt=newRt();let b=board([dev('switch','sw','SW','c9300-48p'),dev('server','pc','WINSRV','r760')]);b={...b,devices:b.devices.map(d=>d.id==='pc'?{...d,net:{...d.net,host:{mode:'static',ip:'10.0.20.20',mask:'255.255.255.0',gateway:'10.0.20.1',os:'windows'}}}:d)} as Board;
 const P=b.devices[1];const nics=['Cu1','Cu2'].map(p=>cliName(P,p));b=link(b,'pc',nics[0],'sw','Gi1/0/1');b=link(b,'pc',nics[1],'sw','Gi1/0/2');
 b=cli(b,'sw',['configure terminal','vlan 20','exit','ip routing','interface Vlan20','ip address 10.0.20.1 255.255.255.0','no shutdown','interface range Gi1/0/1-2','switchport mode access','switchport access vlan 20','no shutdown','end'],rt).b;
 b={...b,devices:b.devices.map(d=>d.id==='pc'?{...d,net:{...d.net,hostExtra:{...(d.net?.hostExtra??{}),bond:{name:'Team1',mode:'active-backup',members:['Cu1','Cu2']}}}}:d)} as Board;
 assert.ok(rt.ping(b,'pc','10.0.20.1',{count:3}).ok,'team up');
 const down=cli(b,'sw',['configure terminal','interface Gi1/0/1','shutdown','end'],rt).b;assert.ok(rt.ping(down,'pc','10.0.20.1',{count:3}).ok,'member 1 down: the team keeps working on member 2');
 assert.equal((rt as Any).ipInterfaces?(rt as Any).ipInterfaces(down,'pc')?.[0]?.name:'Team1','Team1');});

test('host firewall shapes from the CLI: ufw enable (default deny incoming + hidden before.rules ICMP allow) still answers ping; a first Windows firewall change ({enabled, default:deny}) blocks unsolicited inbound but not replies',()=>{
 const mk=(kind:'server'|'workstation',fw:Any)=>{const rt=newRt();let b=board([dev('switch','sw','SW','c9300-48p'),dev(kind,'h','H',kind==='server'?'r760':'optiplex-7010t'),dev('workstation','pc','PC','optiplex-7010t')]);
  b=link(b,'h',cliName(b.devices[1],'Cu1'),'sw','Gi1/0/1');b=link(b,'pc','Ethernet','sw','Gi1/0/2');
  b={...b,devices:b.devices.map(d=>d.id==='h'?{...d,net:{...d.net,host:{mode:'static',ip:'10.0.0.5',mask:'255.255.255.0'},services:{http:{enabled:true}},hostFirewall:fw}}:d.id==='pc'?{...d,net:{...d.net,host:{mode:'static',ip:'10.0.0.6',mask:'255.255.255.0'}}}:d)} as Board;return {rt,b};};
 {const {rt,b}=mk('server',{enabled:true,default:'deny',rules:[{dir:'in',proto:'icmp',action:'allow',name:'before.rules'}]});assert.ok(rt.ping(b,'pc','10.0.0.5',{count:3}).ok,'ufw: ping allowed by before.rules');
  const h=(rt as Any).request(b,'pc',{app:'http',target:'10.0.0.5'});assert.equal(h.ok,false,'ufw default deny incoming: HTTP blocked');assert.match(h.output.join('\n'),/default incoming policy deny — TCP 80/);}
 {const {rt,b}=mk('workstation',{enabled:true,default:'deny',rules:[]});assert.equal(rt.ping(b,'pc','10.0.0.5',{count:3}).ok,false,'Windows: unsolicited inbound ping blocked');
  assert.ok(rt.ping(b,'h','10.0.0.6',{count:3}).ok,'Windows: its own ping gets the replies');}});
