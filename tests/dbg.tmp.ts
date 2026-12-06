import {dev,board,cli,show,newRt} from './enterprise-kit.ts';
const rt=newRt();let b=board([dev('switch','e','E','arista-7368x4'),dev('switch','nx','NX','nexus-93180yc-fx3')]);
let r=cli(b,'e',['enable','configure terminal','interface Ethernet1/1/1','speed 25g-4','exit','interface Ethernet1/1/2','no switchport','ip address 10.0.0.1/31','end'],rt);b=r.b;console.log(r.errors,JSON.stringify(b.devices[0].net));
console.log(show(b,'e','show running-config',rt).split('\n').filter(l=>/Ethernet1\/1\/|speed|10\.0\.0/.test(l)).join('\n'));
r=cli(b,'nx',['configure terminal','interface breakout module 1 port 49 map 25g-4x','interface Ethernet1/49/3','no switchport','ip address 10.9.9.1/31','end'],rt);b=r.b;console.log(r.errors,JSON.stringify(b.devices[1].net?.ifaces));
