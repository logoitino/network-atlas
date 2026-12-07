import {dev,board,cli,show,link,newRt} from './enterprise-kit.ts';
const rt=newRt();let b=board([dev('router','r','R1','c8300-2n2s-4t2x'),dev('router','s','R2','c8300-2n2s-4t2x')]);b=link(b,'r','Gi0/0/0','s','Gi0/0/0');
for(const [id,ip] of [['r','2001:db8:12::1'],['s','2001:db8:12::2']])b=cli(b,id,['configure terminal','ipv6 unicast-routing','interface Gi0/0/0',`ipv6 address ${ip}/64`,'ipv6 ospf 1 area 0','no shutdown','exit','ipv6 router ospf 1',`router-id ${id==='r'?'1.1.1.1':'2.2.2.2'}`,'end'],rt).b;
for(const l of ['ping 2001:db8:12::2','show ipv6 interface brief','show ipv6 route','show ipv6 neighbors','show ipv6 ospf neighbor','traceroute 2001:db8:12::2'])console.log('##',l,'\n'+show(b,'r',l,rt));
