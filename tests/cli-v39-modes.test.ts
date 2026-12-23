/* v39 QA: privilege-1 show commands give identical output in user EXEC and privileged EXEC (show etherchannel summary etc.);
   privilege-15 shows (running-config…) stay privileged. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,newRt} from './enterprise-kit.ts';
import {runLiveCli} from '../src/manage.ts';

test('user EXEC shows = privileged EXEC shows (etherchannel, interfaces, vlan, routes, neighbours …); running-config stays privileged',()=>{
const rt=newRt();let b=board([dev('switch','a','SW1','c9300-48p'),dev('switch','z','SW2','c9300-48p')]);b=link(b,'a','Gi1/0/1','z','Gi1/0/1');b=link(b,'a','Gi1/0/2','z','Gi1/0/2');
for(const id of ['a','z'])b=cli(b,id,['enable','configure terminal','interface range Gi1/0/1-2','channel-group 1 mode active','exit','vlan 10','exit','interface vlan 1','ip address 10.0.0.'+(id==='a'?1:2)+' 255.255.255.0','no shutdown','end'],rt).b;
const SH=['show etherchannel summary','show interfaces status','show vlan brief','show ip interface brief','show interfaces trunk','show spanning-tree','show mac address-table','show cdp neighbors','show lldp neighbors','show version','show inventory','show clock','show ip route','show arp','show interfaces Gi1/0/1','show etherchannel port-channel','show lacp neighbor','show port-channel summary','show ip arp','show environment all','show power inline','show logging','show standby brief','show ip ospf neighbor','show vtp status','show users','show interfaces counters','show switch','show license summary','show ip nat translations','show access-lists'];
const diff:string[]=[];for(const l of SH){const u=runLiveCli(b,'a',{mode:'user',port:''},l,rt).output,e=runLiveCli(b,'a',{mode:'exec',port:''},l,rt).output;const norm=(x:string)=>x.replace(/\d\d:\d\d:\d\d(\.\d+)?/g,'T').replace(/\d+[dhms]\d*[hms]?\b/g,'U').replace(/\d+ (weeks?|days?|hours?|minutes?|seconds?)/g,'U').replace(/\d+ (packets (in|out)put|bytes)/g,'N $1'); /* clocks, uptimes and traffic counters can tick between the two calls on a loaded box */if(norm(u)!==norm(e))diff.push(`${l}: user=${u.split('\n').slice(0,2).join('/').slice(0,80)} | exec=${e.split('\n').slice(0,2).join('/').slice(0,80)}`);}
assert.deepEqual(diff,[]);
 const ru=runLiveCli(b,'a',{mode:'user',port:''},'show running-config',rt).output;assert.match(ru,/% Invalid input|% Incomplete|privilege/i);assert.match(runLiveCli(b,'a',{mode:'user',port:''},'show etherchannel summary',rt).output,/Po1\(SU\)\s+LACP\s+Gi1\/0\/1\(P\)\s+Gi1\/0\/2\(P\)/);
});
