/* v40: per-port shows rendered from the engine's PortDetail — golden outputs per vendor (tests/golden/v40/*.txt) and the CLI
   routing (show interfaces X / status / transceiver detail / power inline / port-security / spanning-tree detail / cdp / lldp /
   capabilities / errdisable recovery) through rt.portDetail, so CLI and hover card show the same object. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import * as V from '../src/cli/portviews.ts';
import {giUp,giDown,giErr,teSfp} from './fixtures/portdetail.ts';
import {dev,board,newRt} from './enterprise-kit.ts';
import {runLiveCli} from '../src/manage.ts';
import type {PortDetail} from '../src/cli/portviews.ts';

const G=(k:string)=>readFileSync(new URL(`./golden/v40/${k}.txt`,import.meta.url),'utf8').replace(/\n$/,'');
const as=(p:PortDetail,name:string,shortName:string)=>({...p,name,shortName});
const CASES:Record<string,()=>string>={int:()=>V.iosInterface(giUp,{switchPort:true}),status:()=>V.iosStatus([giUp,giDown,giErr,teSfp]),err:()=>V.iosCountersErrors([giUp,giErr]),xcvr:()=>V.iosTransceiverDetail([teSfp]),poe:()=>V.iosPowerInline([giUp,giDown],false),poed:()=>V.iosPowerInline([giUp],true),
 psec:()=>V.iosPortSecurity(giErr),stp:()=>V.iosStpInterfaceDetail(giUp),cdp:()=>V.iosCdpDetail([giUp,teSfp]),lldp:()=>V.iosLldpDetail([giUp,teSfp]),cap:()=>V.iosCapabilities(giUp,'C9300-48P'),errd:()=>V.iosErrdisableRecovery(['psecure-violation'],300,[giUp,giErr]),
 nx:()=>V.nxInterface(as(teSfp,'Ethernet1/49','Eth1/49')),nxs:()=>V.nxStatus([as(teSfp,'Ethernet1/49','Eth1/49')]),nxx:()=>V.nxTransceiverDetails([as(teSfp,'Ethernet1/49','Eth1/49')]),
 eos:()=>V.eosInterface(as(teSfp,'Ethernet49/1','Et49/1')),eoss:()=>V.eosStatus([as(teSfp,'Ethernet49/1','Et49/1')]),eosx:()=>V.eosTransceiverDetail([as(teSfp,'Ethernet49/1','Et49/1')]),
 jn:()=>V.junosInterface(as(teSfp,'xe-0/1/0','xe-0/1/0'),true),jo:()=>V.junosOptics(as(teSfp,'xe-0/1/0','xe-0/1/0'))};
for(const [k,fn] of Object.entries(CASES))test(`golden ${k}`,()=>assert.equal(fn(),G(k)));

test('state wording: down / admin down / err-disabled first lines, flags in DOM, IOS 1000Mb/s vs 10Gb/s',()=>{
 assert.equal(V.iosInterface(giDown,{switchPort:true}).split('\n')[0],'GigabitEthernet1/0/2 is down, line protocol is down (notconnect) ');
 assert.equal(V.iosInterface({...giDown,status:{...giDown.status,admin:'down',oper:'disabled'}},{switchPort:true}).split('\n')[0],'GigabitEthernet1/0/2 is administratively down, line protocol is down (disabled) ');
 assert.equal(V.iosInterface(giErr,{switchPort:true}).split('\n')[0],'GigabitEthernet1/0/5 is down, line protocol is down (err-disabled) ');
 assert.equal(V.iosInterface({...giUp,ipv4:[{ip:'10.0.0.1',prefix:30}]},{switchPort:false}).split('\n').slice(0,4).join('|'),'GigabitEthernet1/0/1 is up, line protocol is up |  Hardware is Gigabit Ethernet, address is 0c11.6789.0a01 (bia 0c11.6789.0a01)|  Description: to-PC1|  Internet address is 10.0.0.1/30');
 assert.match(V.iosInterface(giUp,{switchPort:true}),/Full-duplex, 1000Mb\/s, media type is 10\/100\/1000BaseTX/);assert.match(V.iosInterface(teSfp,{switchPort:true}),/Full-duplex, 10Gb\/s, media type is SFP-10GBase-SR/);
 assert.match(V.iosTransceiverDetail([teSfp]),/Te1\/1\/1\s+-12\.1 -\s+2\.0/);
});

test('CLI routes the port shows through rt.portDetail (IOS-XE, NX-OS, EOS, Junos) and falls back when the engine has none',()=>{
 const rt=newRt();const fake=(p:PortDetail)=>Object.assign(Object.create(rt),{portDetail:(_b:unknown,_d:string,port:string)=>({...p,port})});
 const sw=board([dev('switch','s','SW1','c9300-48p')]);const run=(b:typeof sw,id:string,l:string,r:unknown,mode='exec')=>runLiveCli(b,id,{mode:mode as 'exec',port:''},l,r as never).output;
 assert.equal(run(sw,'s','show interfaces GigabitEthernet1/0/1',fake(giUp)),G('int'));assert.equal(run(sw,'s','show interfaces Gi1/0/1',fake(giUp),'user'),G('int'));
 assert.match(run(sw,'s','show interfaces status',fake(giUp)),/^Gi1\/0\/1\s+to-PC1\s+connected\s+10\s+a-full a-1000/m);
 assert.equal(run(sw,'s','show interfaces Te1/1/1 transceiver detail',fake(teSfp)),G('xcvr'));assert.equal(run(sw,'s','show port-security interface Gi1/0/5',fake(giErr)),G('psec'));
 assert.equal(run(sw,'s','show spanning-tree interface Gi1/0/1 detail',fake(giUp)),G('stp'));assert.equal(run(sw,'s','show interfaces Gi1/0/1 capabilities',fake(giUp)),G('cap'));
 assert.match(run(sw,'s','show interfaces Gi1/0/1 | include duplex',fake(giUp)),/^  Full-duplex, 1000Mb\/s, media type is 10\/100\/1000BaseTX$/);
 assert.match(run(sw,'s','show power inline Gi1/0/1 detail',fake(giUp)),/ Interface: Gi1\/0\/1\n Inline Power Mode: auto/);assert.match(run(sw,'s','show cdp neighbors detail',fake(giUp)),/Device ID: SEP00507966A801/);
 const nx=board([dev('switch','n','N1','nexus-93180yc-fx3')]);assert.match(run(nx,'n','show interface Ethernet1/49',fake(as(teSfp,'Ethernet1/49','Eth1/49'))),/^Ethernet1\/49 is up\nadmin state is up, Dedicated Interface/);
 const eo=board([dev('switch','e','E1','arista-720xp-48zc2')]);assert.match(run(eo,'e','show interfaces Ethernet1',fake(as(teSfp,'Ethernet1','Et1'))),/^Ethernet1 is up, line protocol is up \(connected\)/);
 const jn=board([dev('switch','j','J1','ex4400-48p')]);assert.equal(runLiveCli(jn,'j',{mode:'oper',port:''},'show interfaces diagnostics optics ge-0/0/0',fake(as(teSfp,'xe-0/1/0','xe-0/1/0')) as never).output,G('jo'));
 // no engine portDetail → the existing renderer answers
 assert.match(run(sw,'s','show interfaces GigabitEthernet1/0/1',rt),/^GigabitEthernet1\/0\/1 is (up|down), line protocol is/);
});
