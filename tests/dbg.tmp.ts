import {dev,board,cli,show,link,newRt} from './enterprise-kit.ts';
const rt=newRt();let b=board([dev('switch','a','A','c9300-48p'),dev('switch','z','Z','c9300-48p')]);b=link(b,'a','Gi1/0/1','z','Gi1/0/1');
const r=cli(b,'a',['configure terminal','interface Gi1/0/1','channel-group 1 mode on','exit','interface Gi1/0/1','channel-group 1 mode passive','end'],rt);console.log(r.out.slice(-500));console.log(show(r.b,'a','show etherchannel summary',rt));console.log(JSON.stringify(r.b.devices[0].net?.ifaces));
