import {dev,board,link,cli,show,newRt,host} from './enterprise-kit.ts';
const rt=newRt();let b=board([dev('router','a','HQ','c8300-2n2s-4t2x'),dev('router','i','ISP-X','c8300-2n2s-4t2x'),dev('router','z','BR','c8300-2n2s-4t2x')]);
b=link(b,'a','Gi0/0/0','i','Gi0/0/0');b=link(b,'z','Gi0/0/0','i','Gi0/0/1');
b=cli(b,'i',['configure terminal','interface Gi0/0/0','ip address 203.0.113.1 255.255.255.252','no shutdown','interface Gi0/0/1','ip address 198.51.100.1 255.255.255.252','no shutdown','end'],rt).b;
const side=(id:string,me:string,gw:string,peer:string,tip:string,lo:string,rnet:string)=>cli(b,id,['configure terminal','interface Gi0/0/0',`ip address ${me} 255.255.255.252`,'no shutdown','interface Loopback1',`ip address ${lo} 255.255.255.0`,'exit',`ip route 0.0.0.0 0.0.0.0 ${gw}`,
 'crypto isakmp policy 10','encryption aes 256','hash sha256','authentication pre-share','group 14','exit',`crypto isakmp key Lab-Secret-1 address ${peer}`,'crypto ipsec transform-set TS esp-aes 256 esp-sha256-hmac','mode tunnel','exit','crypto ipsec profile VTI','set transform-set TS','exit',
 'interface Tunnel0',`ip address ${tip} 255.255.255.252`,'tunnel source Gi0/0/0','tunnel mode ipsec ipv4',`tunnel destination ${peer}`,'tunnel protection ipsec profile VTI','exit',`ip route ${rnet} 255.255.255.0 Tunnel0`,'end'],rt);
let r=side('a','203.0.113.2','203.0.113.1','198.51.100.2','172.16.0.1','10.1.1.1','10.2.2.0');console.log(r.errors??r.out.split('\n').filter(l=>/%|ERROR/.test(l)).join('\n'));b=r.b;
r=side('z','198.51.100.2','198.51.100.1','203.0.113.2','172.16.0.2','10.2.2.1','10.1.1.0');b=r.b;
console.log(JSON.stringify(b.devices[0].net?.vpn));
console.log(show(b,'a','show crypto isakmp sa',rt));console.log(show(b,'a','show crypto session',rt));console.log(show(b,'a','show interfaces tunnel 0',rt));
rt.ping(b,'a','10.2.2.1',{count:1});console.log(rt.ping(b,'a','10.2.2.1',{source:'10.1.1.1'} as any).output.join('\n'));console.log(show(b,'a','show crypto ipsec sa',rt).slice(0,900));console.log(show(b,'a','show running-config',rt).split('\n').filter(l=>/crypto|Tunnel|tunnel|isakmp|transform|set |encr|hash|group|ip route/.test(l)).join('\n'));
