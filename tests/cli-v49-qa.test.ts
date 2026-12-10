/* v49 QA fixes (CLI): P1-3 EOS SSH/domain, P1-4 failure-hook recovery (Junos ip address, typo did-you-mean, step-line match), P2-10 no audit ids in tips,
   P1-2 show ip pim interface (Nbr Count / DR Prior / DR), A395 show mpls forwarding-table labels */
import test from 'node:test';import assert from 'node:assert/strict';
import {make,blank,type Board,type Device} from '../src/board.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {failureFor,matchStepLine} from '../src/cli/failure.ts';
import {planScenario} from '../src/planner/index.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const dev=(m:string,k:Any='switch'):Device=>({...make(k,0),id:'d',name:'SW1',modelKey:m,net:{setupDone:true}} as Any);
function cli(d:Device,lines:string[],b0?:Board,rt?:Any){let b:Board=b0??{...blank(),devices:[d]} as Any;let s:Any=consoleStartCli(d);const rs:Any[]=[];for(const l of lines){const r=runLiveCli(b,d.id,s,l,rt);b=r.board;s=r.session;rs.push(r);}return {b,rs,o:rs.map(r=>r.output as string)};}

test('P1-3 (A198/A199): EOS running-config never prints `ip ssh version`; IOS SSH / domain lines are refused with the EOS form',()=>{
 const p:Any=planScenario('dual-isp-campus' as Any,{vendor:'arista'} as Any);const d=p.board.devices.find((x:Any)=>x.name==='D-SW1');
 const r=cli(d,['enable','show running-config','configure','ip domain name office.lan','ip ssh version 2','crypto key generate rsa modulus 2048','dns domain office.lan','end','show running-config'],p.board);
 assert.doesNotMatch(r.o[1],/ip ssh version/);assert.match(r.o[3],/% Invalid input\n% Tip: EOS sets the DNS domain with `dns domain <name>`/);assert.match(r.o[4],/management ssh/);assert.match(r.o[5],/automatically/);assert.equal(r.o[6],'');assert.match(r.o[8],/^dns domain office\.lan$/m);assert.doesNotMatch(r.o[8],/ip ssh version|ip domain/);
 assert.ok(r.rs[3].failure,'the refused line reaches the guide');
 const ios=cli(dev('c9300-48p'),['','enable','configure terminal','ip domain name office.lan','end','show running-config']);assert.equal(ios.o[3],'');assert.match(ios.o[5],/ip domain name office\.lan/,'IOS unchanged');});

test('P1-4: Junos — IOS `ip address A M` recovers to the family inet address line (interface filled from the step); typo did-you-mean keeps the learner\'s address; step line matched by intent',()=>{
 const j=dev('ex4300-48p');const step=['set interfaces ge-0/0/0 description "WAN circuit to the ISP"','set interfaces ge-0/0/0 unit 0 family inet address 203.0.113.2/30'];
 const r=cli(j,['configure','ip address 203.0.113.2 255.255.255.252']);const out=r.o[1];let s:Any=consoleStartCli(j);s=runLiveCli({...blank(),devices:[j]} as Any,'d',s,'configure').session;
 const f=failureFor({...blank(),devices:[j]} as Any,j,s,'ip address 203.0.113.2 255.255.255.252',out,step)!;
 assert.deepEqual(f.recovery?.equivalent,['set interfaces ge-0/0/0 unit 0 family inet address 203.0.113.2/30']);assert.equal(f.stepLine,step[1],'not the description line');assert.equal(f.intentGuess?.intent,'interface-ip');
 const c=dev('c8300-2n2s-4t2x','router');const t=cli(c,['','enable','configure terminal','interface GigabitEthernet0/0/0','ip addres 10.0.0.1']);const tf=t.rs[4].failure;
 assert.ok(tf,'refused line has failure context');assert.equal(tf.recovery?.didYouMean,'ip address 10.0.0.1 255.255.255.0');assert.match(tf.recovery?.hint??'',/subnet mask/);
 assert.equal(matchStepLine({line:'ip addres 10.0.0.1',intentGuess:{intent:'interface-ip',why:''}},['description uplink','ip address 10.0.0.1 255.255.255.252','no shutdown']),'ip address 10.0.0.1 255.255.255.252');});

test('P2-10: user-facing tips carry no audit ids',()=>{
 const r=cli(dev('c8300-2n2s-4t2x','router'),['','enable','show vlan brief','show interfaces trunk','show spanning-tree']);for(const o of r.o.slice(2))assert.doesNotMatch(o,/AUDIT|\bA\d{3}\b/,o);
 const n=cli(dev('nexus-9336c-fx2'),['configure terminal','logging host 10.0.0.9']);assert.doesNotMatch(n.o[1],/AUDIT|\bA\d{3}\b/);});

test('P1-2: show ip pim interface — Nbr Count, DR Prior and DR from the engine (dr-priority wins the election)',()=>{
 const d=dev('c8300-2n2s-4t2x','router');const b:Any={...blank(),devices:[{...d,net:{setupDone:true,multicastRouting:true,ifaces:{Cu1:{ip:'10.0.2.2',mask:'255.255.255.0',pim:true,pimDrPriority:200}}}}]};
 const rt:Any={routes:()=>[],pimNeighbors:()=>[{iface:'Cu1',neighbor:'10.0.2.1',neighborName:'R1',dr:false}]};
 const o=cli(b.devices[0],['','enable','show ip pim interface'],b,rt).o[2];const row=o.split('\n').find(l=>l.startsWith('10.0.2.2'))!;assert.match(row,/v2\/S\s+1\s+30\s+200\s+10\.0\.2\.2$/,row);
 const rt2:Any={routes:()=>[],pimNeighbors:()=>[{iface:'Cu1',neighbor:'10.0.2.9',neighborName:'R9',dr:true}]};const row2=cli(b.devices[0],['','enable','show ip pim interface'],b,rt2).o[2].split('\n').find(l=>l.startsWith('10.0.2.2'))!;assert.match(row2,/\s1\s+30\s+200\s+10\.0\.2\.9$/);});

test('A395: show mpls forwarding-table — connected VRF prefix `Aggregate`, CE-learned `No Label` + CE interface and next hop, per-VRF aggregate keeps aggregate/<VRF>',()=>{
 const d=dev('c8300-2n2s-4t2x','router');const rt:Any={routes:()=>[],lfib:()=>[{inLabel:20000,outLabel:'aggregate',prefix:'10.1.0.0',len:24,vrf:'RED'},{inLabel:20001,outLabel:'untagged',prefix:'172.16.9.0',len:24,vrf:'RED',iface:'Cu2',nextHop:'172.16.1.2'},{inLabel:20002,outLabel:'untagged',prefix:'vrf:RED',vrf:'RED'},{inLabel:16,outLabel:'pop',prefix:'2.2.2.2',len:32,iface:'Cu1',nextHop:'10.0.0.2'}]};
 const o=cli(d,['','enable','show mpls forwarding-table'],undefined,rt).o[2];
 assert.match(o,/^20000\s+Aggregate\s+10\.1\.0\.0\/24\[V\]\s+0\s*$/m,o);assert.match(o,/^20001\s+No Label\s+172\.16\.9\.0\/24\[V\]\s+0\s+Gi0\/0\/1\s+172\.16\.1\.2$/m);assert.match(o,/^20002\s+No Label\s+IPv4 VRF\[V\]\s+0\s+aggregate\/RED/m);assert.match(o,/^16\s+Pop Label\s+2\.2\.2\.2\/32/m);});
