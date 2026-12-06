/* v29: IDS/IPS signatures driven by traffic-generator flows; IPS blocks + logs, IDS logs only; inline throughput cap. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {createNetRuntime,type NetRuntimeX} from '../src/net/engine.ts';
import {performanceReport} from '../src/net/perf.ts';
import {SIGNATURES,ipsCapMbps} from '../src/net/ips.ts';
import type {Board} from '../src/board.ts';

const sb=()=>{const rt=createNetRuntime() as NetRuntimeX;let b=planNetwork(defaultRequest('small-business')).board;for(const d of b.devices.filter(d=>d.net?.host?.mode==='dhcp')){const r=rt.dhcpRenew(b,d.id);if(r.result.ok)b=r.board;}return {rt,b};};
const withIps=(b:Board,mode:'ids'|'ips',disabled?:string[])=>({...b,devices:b.devices.map(d=>d.id==='fw-1'?{...d,net:{...d.net,ips:{mode,...(disabled?{disabled}:{})}} as never}:d)});
const ATTACKS=[
 {id:'scan',src:'pc-1',dst:'isp-internet',proto:'tcp' as const,dport:80,rateMbps:1,ports:500,want:'scan.portsweep'},
 {id:'ssh',src:'pc-1',dst:'isp-internet',proto:'tcp' as const,dport:22,rateMbps:1,attempts:60,want:'ssh.bruteforce'},
 {id:'c2',src:'pc-2',dst:'isp-internet',proto:'tcp' as const,dport:443,rateMbps:1,domain:'malware-c2.example',want:'dns.bad-domain'},
 {id:'smb',src:'isp-internet',dst:'fw-1',proto:'tcp' as const,dport:445,rateMbps:1,want:'smb.inbound'},
];
test('IPS: each attack flow matches its signature, is blocked and logged; benign traffic passes',()=>{
 const {rt,b}=sb();const bi=withIps(b,'ips');const flows=[...ATTACKS.map(({want:_w,...f})=>f),{id:'web',src:'pc-1',dst:'isp-internet',proto:'tcp' as const,dport:443,rateMbps:20,domain:'www.example.com'}];
 const r=rt.traffic(bi,flows);
 for(const a of ATTACKS){const fr=r.flows.find(x=>x.id===a.id)!;assert.equal(fr.ok,false,a.id);assert.match(fr.reason!,/IPS on FW-1 blocked it/);assert.ok(r.security.some(e=>e.flow===a.id&&e.signature===a.want&&e.action==='blocked'),a.id);}
 assert.ok(r.flows.find(x=>x.id==='web')!.ok,'benign flow passes');
 const logs=rt.logs!(bi,'fw-1').join('\n');assert.match(logs,/%IPS-2-SIGNATURE: \[1:\d+:1\] ET SCAN Potential SSH brute force/);assert.match(logs,/dropped \(IPS\)/);});
test('IDS: same hits, alert only — flows still delivered; disabled signatures stay quiet; no inspection without config',()=>{
 const {rt,b}=sb();const r=rt.traffic(withIps(b,'ids',['scan.portsweep']),ATTACKS.map(({want:_w,...f})=>f));
 assert.ok(r.flows.every(f=>f.ok),'IDS never blocks');assert.ok(r.security.every(e=>e.action==='alert'));assert.ok(!r.security.some(e=>e.signature==='scan.portsweep'),'disabled');assert.ok(r.security.some(e=>e.signature==='ssh.bruteforce'));
 assert.equal(rt.traffic(b,ATTACKS.map(({want:_w,...f})=>f)).security.length,0);assert.ok(SIGNATURES.length>=6);});
test('IPS throughput: inline inspection on a UDR7 caps traffic at its 2.3 Gb/s IPS rate (links are 2.5/10G) and is reported as the limit',async()=>{
 const {newLab,place,cable}=await import('./scenario-net-kit.ts');
 const L=newLab();place(L,'router','GW','udr7');place(L,'router','ISP','c8300');place(L,'switch','SW','usw-pro-max-24-poe');for(const i of [1,2,3])place(L,'workstation','PC'+i,'optiplex-7010t');
 cable(L,'gw','Fo1','isp','Fo1');cable(L,'gw','Cu1','sw','Cu17');for(const i of [1,2,3])cable(L,'pc'+i,'Cu1','sw','Cu'+i);
 const d=(id:string)=>L.b.devices.find(x=>x.id===id)!;
 d('isp').net={ifaces:{Fo1:{ip:'203.0.113.1',mask:'255.255.255.252'}}} as never;
 d('gw').net={ifaces:{Fo1:{ip:'203.0.113.2',mask:'255.255.255.252'},Cu1:{ip:'192.168.1.1',mask:'255.255.255.0'}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'203.0.113.1'}],ips:{mode:'ips'}} as never;
 for(const i of [1,2,3])d('pc'+i).net={host:{mode:'static',ip:'192.168.1.1'+i,mask:'255.255.255.0',gateway:'192.168.1.1'}} as never;
 assert.equal(ipsCapMbps(d('gw')),2300);
 const flows=[1,2,3].map(i=>({id:'bulk'+i,src:'pc'+i,dst:'isp',proto:'tcp' as const,dport:443,rateMbps:1000}));
 const p=performanceReport(L.b,flows);const tot=p.flows.reduce((t,f)=>t+f.throughputMbps,0);assert.ok(Math.abs(tot-2300)<1,`${tot} ≈ 2300`);
 assert.ok(p.flows.every(f=>f.limit.factor==='firewall throughput'&&/IPS inspection on .* saturated \(2\.3 Gb\/s/.test(f.limit.detail)),JSON.stringify(p.flows.map(f=>f.limit)));
 d('gw').net={...d('gw').net,ips:{mode:'ids'}} as never;assert.ok(performanceReport(L.b,flows).flows.reduce((t,f)=>t+f.throughputMbps,0)>2450,'IDS (passive) does not cap: the 2.5G LAN link is the limit');});
