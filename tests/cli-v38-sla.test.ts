/* v38 QA: IOS-XE show ip sla statistics / summary measured through the engine; design-pack layout.json carries per-device portNames. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,show,newRt} from './enterprise-kit.ts';
import {parseBoard} from '../src/board.ts';
import {serializeBoardForHumans,designPack} from '../src/export/index.ts';

test('show ip sla statistics [N] / summary: RTT, return code, successes/failures from engine probes; unknown id; unscheduled',()=>{
 const rt=newRt();let b=board([dev('router','r1','R1','c8300-2n2s-4t2x'),dev('router','r2','R2','c8300-2n2s-4t2x')]);b=link(b,'r1','Gi0/0/1','r2','Gi0/0/1');
 b=cli(b,'r2',['enable','configure terminal','interface Gi0/0/1','ip address 10.3.3.2 255.255.255.252','no shutdown','end'],rt).b;
 const r=cli(b,'r1',['enable','configure terminal','interface Gi0/0/1','ip address 10.3.3.1 255.255.255.252','no shutdown','exit','ip sla 1','icmp-echo 10.3.3.2 source-interface GigabitEthernet0/0/1','frequency 5','exit','ip sla schedule 1 life forever start-time now','ip sla 2','icmp-echo 10.9.9.9','exit','ip sla schedule 2 life forever start-time now','ip sla 3','icmp-echo 10.3.3.2','exit','track 1 ip sla 1 reachability','end'],rt);
 assert.deepEqual(r.errors,[]);b=r.b;
 const s1=show(b,'r1','show ip sla statistics 1',rt);assert.match(s1,/IPSLAs Latest Operation Statistics\n\nIPSLA operation id: 1\n        Latest RTT: \d+ milliseconds\nLatest operation start time: \d\d:\d\d:\d\d UTC \w{3} \w{3} \d+ \d{4}\nLatest operation return code: OK\nNumber of successes: [1-9]\d*\nNumber of failures: 0\nOperation time to live: Forever/);
 const all=show(b,'r1','show ip sla statistics',rt);assert.match(all,/IPSLA operation id: 2\n        Latest RTT: NoConnection\/Busy\/Timeout[\s\S]*return code: (Timeout|No connection)\nNumber of successes: 0\nNumber of failures: [1-9]/);assert.match(all,/IPSLA operation id: 3[\s\S]*not scheduled/);
 assert.match(show(b,'r1','show ip sla summary',rt),/\*1\s+icmp-echo\s+10\.3\.3\.2\s+RTT=\d+\s+OK/);assert.match(show(b,'r1','show ip sla statistics 9',rt),/No entries found for operation 9/);
});

test('design pack layout.json: internal ids stay the keys; each device adds portNames (id → printed/CLI name); re-imports unchanged',()=>{
 const b=board([dev('switch','s','SW1','c9300-48p'),dev('phone','p','PH','cp-8841')]);const j=JSON.parse(serializeBoardForHumans(b)) as {devices:{id:string;portNames:Record<string,string>}[]};
 assert.equal(j.devices[0].portNames.Cu1,'Gi1/0/1');assert.equal(j.devices[0].portNames.Sk1,'StackPort1/1');assert.equal(j.devices[1].portNames.Cu1,'SW');
 const lay=designPack(b).find(f=>f.name==='layout.json')!;assert.match(String(lay.data),/"portNames":/);assert.equal(parseBoard(String(lay.data)).devices.length,2);
});
