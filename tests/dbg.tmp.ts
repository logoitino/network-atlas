import {dev,board,cli,show,link,newRt} from './enterprise-kit.ts';
const rt=newRt();let b=board([dev('switch','c','C','c9300-48p'),dev('switch','d','D','c9500-48y4c'),dev('workstation','pc','PC','optiplex-7010t')]);
b=link(b,'c','Te1/1/1','d','Twe1/0/1');b=link(b,'pc','Ethernet','c','Gi1/0/1');
const r=cli(b,'c',['configure terminal','interface Gi1/0/1','power inline static max 15400','storm-control broadcast level 5.00','storm-control action shutdown','no lldp transmit','no cdp enable','mtu 9000','interface Te1/1/1','fec cl91','exit','lldp run','end'],rt);b=r.b;console.log(r.errors);
console.log(show(b,'c','show running-config interface Gi1/0/1',rt));console.log(show(b,'c','show running-config | include lldp|fec',rt));
for(const c of ['show environment all','show interfaces transceiver','show interfaces Te1/1/1 transceiver detail','show cable-diagnostics tdr interface Gi1/0/1','show cable-diagnostics tdr interface Gi1/0/2','show power inline Gi1/0/1 detail','show facility-alarm status']){console.log('###',c);console.log(show(b,'c',c,rt).split('\n').slice(0,14).join('\n'));}
