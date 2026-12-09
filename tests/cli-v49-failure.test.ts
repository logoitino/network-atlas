/* v49 "Build a complete network" guide: per-line failure context from runLiveCli / runHostSession + onCliFailure subscription */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Device} from '../src/board.ts';
import {runLiveCli,consoleStartCli,runHostSession} from '../src/manage.ts';
import {onCliFailure,guessIntent,type CliFailure} from '../src/cli/failure.ts';
import {createNetRuntime} from '../src/net/engine.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const dev=(m:string,k:Any='switch'):Device=>({...make(k,0),id:'d',name:'SW1',modelKey:m,net:{setupDone:true}} as Any);
function run(d:Device,lines:string[]){let b:Any={...blank(),devices:[d]};let s:Any=consoleStartCli(d);const rs:Any[]=[];for(const l of lines){const r=runLiveCli(b,'d',s,l);b=r.board;s=r.session;rs.push(r);}return rs;}

test('a refused line returns {line, device, mode, error, recovery, intentGuess}; accepted lines carry none; subscribers get the same object',()=>{
 const got:CliFailure[]=[];const off=onCliFailure(f=>got.push(f));
 const rs=run(dev('arista-720xp-48zc2'),['enable','configure','vlan 10','standby 10 ip 10.0.0.1']);off();
 assert.equal(rs[2].failure,undefined);const f=rs[3].failure as CliFailure;assert.ok(f,'failure attached');
 assert.equal(f.line,'standby 10 ip 10.0.0.1');assert.equal(f.device,'d');assert.equal(f.deviceName,'SW1');assert.equal(f.vendor,'EOS');assert.match(f.mode,/vlan|config/);
 assert.match(f.error,/Invalid input/);assert.doesNotMatch(f.error,/Tip|That is/);assert.equal(f.intentGuess?.intent,'hsrp');assert.ok(f.recovery?.equivalent?.some(l=>/vrrp/.test(l)),JSON.stringify(f.recovery));
 assert.deepEqual(got,[f]);});

test('Junos: IOS line in config mode → recovery with the set statements; did-you-mean on a typo; intent guessed',()=>{
 const rs=run(dev('ex4300-48p'),['configure','ip route 0.0.0.0 0.0.0.0 10.0.0.1','sho interfaces terse']);
 const f=rs[1].failure as CliFailure;assert.equal(f.intentGuess?.intent,'static-route');assert.ok(f.recovery?.equivalent?.includes('set routing-options static route 0.0.0.0/0 next-hop 10.0.0.1'));
 const t=run(dev('c9300-48p'),['','enable','configure terminal','hostnme R1'])[3].failure as CliFailure;assert.ok(t,'typo refused');assert.ok(t.recovery?.didYouMean||t.recovery?.hint,JSON.stringify(t));});

test('firewall + host shells: PAN-OS / FortiOS errors and an unknown host command produce failure context',()=>{
 const pa=run({...dev('pa-3410','firewall'),name:'FW-1'} as Any,['configure','set network interface ethernet ethernet1/1 layer3 mtu 99999','commit']);assert.ok(pa.some(r=>r.failure),'PAN-OS refusal');
 const fg=run({...dev('fortigate-100f','firewall'),name:'FG'} as Any,['config system interfacx']);assert.ok(fg[0].failure,'FortiOS parse error');
 const h:Any={...make('workstation',0),id:'d',name:'PC1',modelKey:'linux-ws',net:{setupDone:true}};const b:Any={...blank(),devices:[h]};
 const r=runHostSession(b,createNetRuntime() as Any,'d',{},'ifconfgi eth0');assert.ok(r.failure,'host typo');assert.equal(r.failure!.deviceName,'PC1');});

test('guessIntent covers the build vocabulary across vendors',()=>{
 for(const [l,i] of [['switchport mode trunk','trunk-port'],['set vlans v10 vlan-id 10','vlan'],['set rulebase security rules R1 from trust','acl'],['config firewall policy','acl'],['ip nat inside source list 1 interface Gi0/0 overload','nat-pat'],['nmcli con mod eth0 ipv4.addresses 10.0.0.5/24','interface-ip'],['ip helper-address 10.1.1.1','dhcp-relay'],['logging server 10.9.9.9','syslog'],['commit','save']] as const)assert.equal(guessIntent(l)?.intent,i,l);});
