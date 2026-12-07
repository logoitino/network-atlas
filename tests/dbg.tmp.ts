import {cli,dev,board,link,newRt} from './enterprise-kit.ts';
const rt2=newRt();let c=board([dev('router','r','R1','c8300-2n2s-4t2x'),dev('router','s','R2','c8300-2n2s-4t2x')]);c=link(c,'r','Gi0/0/0','s','Gi0/0/0');
for(const [id,ip] of [['r','10.0.0.1'],['s','10.0.0.2']])c=cli(c,id,['configure terminal','interface Gi0/0/0',`ip address ${ip} 255.255.255.0`,'no shutdown','end'],rt2).b;
c=cli(c,'s',['configure terminal','username admin privilege 15 secret Pa55','aaa new-model','aaa authentication login default local','line vty 0 4','transport input telnet ssh','end'],rt2).b;
console.log(JSON.stringify((rt2 as any).aaaLogin(c,'s','admin','Pa55','vty')));
