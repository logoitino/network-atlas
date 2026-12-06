import {dev,board,cli,newRt} from './enterprise-kit.ts';
const rt=newRt();let b=board([dev('switch','c','CAT','c9300-48p')]);const r=cli(b,'c',['configure terminal','interface range Gi1/0/47-48','channel-group 1 mode active','lacp rate fast','end'],rt);console.log(r.out.slice(-600));console.log(JSON.stringify(r.b.devices[0].net?.ifaces));
