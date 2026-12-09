/* v46 guided CLI: ghost-text completion, `?` most-useful-first help, gentle recovery (did-you-mean for THIS vendor + mode,
   another vendor's syntax → this vendor's equivalent), breadcrumbs, exit-to-exec, suggestNext for the Mission Guide. */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Board,type Device} from '../src/board.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {ghost,helpTop,recover,recoveryText,breadcrumb,exitToExec,suggestNext} from '../src/cli/guidance.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const dev=(m:string,k:Any='switch'):Device=>({...make(k,0),id:'d',name:'SW1',modelKey:m,net:{setupDone:true}} as Any);
const ENTER:Record<string,string[]>={'c9300-48p':['','enable','configure terminal'],'c8300-2n2s-4t2x':['','enable','configure terminal'],'arista-720xp-48zc2':['enable','configure'],'nexus-9336c-fx2':['configure terminal'],'ex4300-48p':['configure'],'cx6300m-48p':['configure terminal']};
function at(m:string,extra:string[]=[]){const d=dev(m,m.startsWith('c8')?'router':'switch');let b:Board={...blank(),devices:[d]};let s:Any=consoleStartCli(d);for(const l of [...ENTER[m],...extra]){const r=runLiveCli(b,'d',s,l);b=r.board;s=r.session;}
 const run=(l:string)=>{const r=runLiveCli(b,'d',s,l);const prev=s;b=r.board;s=r.session;return {out:r.output,prev};};return {get b(){return b;},get s(){return s;},get d(){return b.devices[0];},run};}

test('ghost text completes the current word (most useful match) or offers the next word, per vendor grammar and mode',()=>{
 for(const m of ['c9300-48p','arista-720xp-48zc2','nexus-9336c-fx2','cx6300m-48p']){const t=at(m);
  assert.deepEqual(ghost(t.d,t.s,'int',t.b),{ghost:'erface',full:'interface'},m);assert.equal(ghost(t.d,t.s,'hostn',t.b).full,'hostname',m);assert.equal(ghost(t.d,t.s,'zzz',t.b).ghost,'',m);assert.equal(ghost(t.d,t.s,'',t.b).ghost,'');}
 const i=at('c9300-48p',['interface GigabitEthernet1/0/5']);assert.equal(ghost(i.d,i.s,'switchport mo',i.b).full,'switchport mode');assert.equal(ghost(i.d,i.s,'sw',i.b).full,'switchport');
 const j=at('ex4300-48p');assert.equal(ghost(j.d,j.s,'com',j.b).full,'commit');
 const e=at('c9300-48p');const x={...e.s,mode:'exec'};assert.equal(ghost(e.d,x,'sh',e.b).full,'show','exec: show ranks above shutdown-like words');});

test('? help lists the 5 most useful next words first, with one-line meanings',()=>{
 const t=at('c9300-48p');const h=helpTop(t.d,t.s,'',t.b);assert.deepEqual(h.top.map(x=>x.word),['interface','hostname','vlan','ip','router']);assert.ok(h.top.every(x=>x.meaning.length>3));assert.ok(h.rest.length>10);
 const i=at('c9300-48p',['interface GigabitEthernet1/0/5']);assert.deepEqual(helpTop(i.d,i.s,'',i.b).top.slice(0,3).map(x=>x.word),['switchport','ip','description']);
 const j=at('ex4300-48p');assert.deepEqual(helpTop(j.d,j.s,'',j.b).top.map(x=>x.word),['set','delete','show','commit','run']);
 const a=at('cx6300m-48p');assert.deepEqual(helpTop(a.d,a.s,'',a.b).top.slice(0,3).map(x=>x.word),['interface','vlan','hostname']);});

test('gentle recovery: did-you-mean for this vendor and mode; `do` for EXEC commands in IOS config; IOS syntax → this vendor\'s equivalent',()=>{
 const t=at('c9300-48p');let r=t.run('hostnme X');assert.equal(recover(t.d,r.prev,'hostnme X',r.out,t.b)?.didYouMean,'hostname X');
 r=t.run('show ip interface brief');assert.equal(recover(t.d,r.prev,'show ip interface brief',r.out,t.b)?.didYouMean,'do show ip interface brief');
 assert.match(r.out,/do show ip interface brief/,'the console prints the fix under the IOS error');
 const e=at('arista-720xp-48zc2',['interface Ethernet5','no switchport']);r=e.run('standby 10 ip 10.0.0.1');const re=recover(e.d,r.prev,'standby 10 ip 10.0.0.1',r.out,e.b)!;assert.deepEqual(re.equivalent?.line,['vrrp 10 ipv4 10.0.0.1']);assert.match(recoveryText(re),/Cisco IOS syntax — on EOS it is:\n    vrrp 10 ipv4 10\.0\.0\.1/);
 const n=at('nexus-9336c-fx2',['feature interface-vlan','interface Vlan10']);r=n.run('standby 10 ip 10.0.0.1');assert.match(r.out,/Invalid command/,'NX-OS refuses IOS `standby`');assert.deepEqual(recover(n.d,r.prev,'standby 10 ip 10.0.0.1',r.out,n.b)?.equivalent?.line,['feature hsrp','hsrp 10','  ip 10.0.0.1']);
 const a=at('cx6300m-48p',['interface vlan 10']);r=a.run('standby 10 priority 120');assert.deepEqual(recover(a.d,r.prev,'standby 10 priority 120',r.out,a.b)?.equivalent?.line,['vrrp 10 address-family ipv4','  priority 120','  no shutdown']);
 const j=at('ex4300-48p');j.run('exit');const s0=j.s;r=j.run('show ip interface brief');assert.deepEqual(recover(j.d,s0,'show ip interface brief',r.out,j.b)?.equivalent?.line,['show interfaces terse']);
 r=j.run('show running-config');assert.deepEqual(recover(j.d,j.s,'show running-config',r.out,j.b)?.equivalent?.line,['show configuration']);
 const c=at('c9300-48p');r=c.run('set interfaces ge-0/0/1 description x');assert.match(recoveryText(recover(c.d,r.prev,'set interfaces ge-0/0/1 description x',r.out,c.b)),/Junos syntax/);
 const ok=at('c9300-48p');r=ok.run('hostname R1');assert.equal(recover(ok.d,r.prev,'hostname R1',r.out,ok.b),undefined,'no recovery after a valid command');});

test('breadcrumbs follow the mode on every vendor; exit-to-exec returns from anywhere',()=>{
 const t=at('c9300-48p',['interface GigabitEthernet1/0/5']);assert.deepEqual(breadcrumb(t.d,t.s),['SW1','config','interface GigabitEthernet1/0/5']);assert.deepEqual(exitToExec(t.d,t.s),['end']);
 t.run('end');assert.deepEqual(breadcrumb(t.d,t.s),['SW1','exec']);assert.deepEqual(exitToExec(t.d,t.s),[]);
 const r=at('c8300-2n2s-4t2x',['router bgp 65001','address-family ipv4 unicast']);assert.deepEqual(breadcrumb(r.d,r.s),['SW1','config','router bgp','address-family ipv4']);
 const v=at('c8300-2n2s-4t2x',['vrf definition RED','address-family ipv4']);assert.deepEqual(breadcrumb(v.d,v.s),['SW1','config','vrf RED › address-family ipv4']);
 const j=at('ex4300-48p');assert.deepEqual(breadcrumb(j.d,j.s),['SW1','configuration']);assert.deepEqual(exitToExec(j.d,j.s),['exit configuration-mode']);j.run('exit configuration-mode');assert.deepEqual(breadcrumb(j.d,j.s),['SW1','operational']);
 const n=at('nexus-9336c-fx2',['feature interface-vlan','interface Vlan10']);assert.deepEqual(breadcrumb(n.d,n.s),['SW1','config','interface Vlan10']);for(const l of exitToExec(n.d,n.s))n.run(l);assert.equal(n.s.mode,'exec');});

test('suggestNext (Mission Guide): finish the sub-mode, verify in place, then save',()=>{
 const t=at('c9300-48p',['interface GigabitEthernet1/0/5']);const s1=suggestNext(t.d,'if',['interface GigabitEthernet1/0/5'],t.b).map(x=>x.cmd);assert.ok(s1.includes('switchport mode access')&&s1.includes('no shutdown'),s1.join('|'));
 const s2=suggestNext(t.d,'if',['interface GigabitEthernet1/0/5','switchport mode access'],t.b).map(x=>x.cmd);assert.ok(s2.includes('switchport access vlan ')&&!s2.includes('switchport mode access'),s2.join('|'));
 const s3=suggestNext(t.d,'if',['interface GigabitEthernet1/0/5','switchport mode access','switchport access vlan 10','no shutdown'],t.b);assert.ok(s3.some(x=>/^do show/.test(x.cmd)),JSON.stringify(s3));
 const s4=suggestNext(t.d,'exec',['configure terminal','hostname R1','end'],t.b).map(x=>x.cmd);assert.equal(s4[0],'write memory');
 const j=at('ex4300-48p');const s5=suggestNext(j.d,'config',['set vlans v10 vlan-id 10'],j.b).map(x=>x.cmd);assert.deepEqual(s5.slice(0,3),['show | compare','commit check','commit']);
 for(const m of Object.keys(ENTER)){const x=at(m);const r=suggestNext(x.d,x.s.mode,[],x.b);assert.ok(r.length>0&&r.length<=5,m);}});

test('v46 QA: NX-OS `standby` gets one tip with the hsrp equivalent; Junos config-mode IOS shows → run …; common IOS config lines → Junos set statements',()=>{
 const n=at('nexus-9336c-fx2',['feature interface-vlan','interface Vlan10']);let r=n.run('standby 10 ip 10.0.0.1');assert.match(r.out,/% Invalid command at '\^' marker\./);assert.match(r.out,/That is Cisco IOS syntax — on NX-OS it is:\n    feature hsrp\n    hsrp 10\n      ip 10\.0\.0\.1/);assert.equal((r.out.match(/% (Tip|That is)/g)??[]).length,1,'exactly one tip');
 const j=at('ex4300-48p');r=j.run('show ip interface brief');assert.match(r.out,/syntax error\./);assert.match(r.out,/run show interfaces terse/);
 r=j.run('show interfaces');assert.doesNotMatch(r.out,/syntax error/,'a real hierarchy still shows the candidate');
 for(const [ios,want] of [['hostname R1','set system host-name R1'],['ip route 0.0.0.0 0.0.0.0 10.0.0.1','set routing-options static route 0.0.0.0/0 next-hop 10.0.0.1'],['vlan 10','set vlans v10 vlan-id 10'],['switchport access vlan 10','set interfaces <interface> unit 0 family ethernet-switching vlan members v10'],
  ['ip address 10.1.1.1 255.255.255.0','set interfaces <interface> unit 0 family inet address 10.1.1.1/24'],['interface ge-0/0/1','edit interfaces ge-0/0/1'],['ntp server 10.0.0.5','set system ntp server 10.0.0.5'],['spanning-tree mode rapid-pvst','set protocols vstp vlan all']] as const){
  r=j.run(ios);assert.match(r.out,/That is Cisco IOS syntax — on Junos it is:/,ios);assert.ok(r.out.includes(`    ${want}`),`${ios} → ${r.out}`);assert.equal((r.out.match(/% (Tip|That is)/g)??[]).length,1,`${ios}: one tip`);}
 j.run('exit');r=j.run('hostname R1');assert.match(r.out,/\(in configuration mode\):\n    configure\n    set system host-name R1\n    commit/);});

test('v47: Junos show interfaces terse <name> matches the name exactly (plus its units / a * wildcard), never a prefix',()=>{
 const d={...dev('ex4300-48p'),net:{setupDone:true,ifaces:{}}} as Any as Device;const b={...blank(),devices:[d]} as Board;let s:Any=consoleStartCli(d);
 s=runLiveCli(b,'d',s,'configure').session;for(const l of ['set interfaces ge-0/0/1 unit 0 family inet address 10.0.0.1/24','commit'])s=runLiveCli(b,'d',s,l).session;
 const b2=runLiveCli(b,'d',s,'commit').board;let s2:Any=consoleStartCli(b2.devices[0]);
 const o=(c:string)=>{const r=runLiveCli(b2,'d',s2,c);s2=r.session;return r.output;};
 const one=o('show interfaces terse ge-0/0/1');const names=one.split('\n').slice(1).map(l=>l.split(/\s+/)[0]).filter(Boolean);assert.ok(names.length>=1&&names.every(n=>n==='ge-0/0/1'||n==='ge-0/0/1.0'),names.join(','));assert.ok(!names.some(n=>/^ge-0\/0\/1\d/.test(n)));
 const unit=o('show interfaces terse ge-0/0/1.0').split('\n').slice(1).map(l=>l.split(/\s+/)[0]).filter(Boolean);assert.ok(unit.every(n=>n==='ge-0/0/1.0'),unit.join(','));
 const wild=o('show interfaces terse ge-0/0/1*').split('\n').slice(1).map(l=>l.split(/\s+/)[0]).filter(Boolean);assert.ok(wild.includes('ge-0/0/10')&&wild.includes('ge-0/0/1'),'a wildcard still lists ge-0/0/1x');
 assert.match(o('show interfaces terse ge-0/0/99'),/error: device ge-0\/0\/99 not found/);
 s2=runLiveCli(b2,'d',s2,'configure').session;const r=o('run show interfaces terse ge-0/0/1');assert.ok(r.split('\n').slice(1).filter(Boolean).every(l=>/^ge-0\/0\/1(\.0)?\s/.test(l)),r);});
