import {dev,board,cli} from './enterprise-kit.ts';import {ports} from '../src/board.ts';import {cliName,flavorOf} from '../src/cli/common.ts';
let b=board([dev('switch','l','L','sn5600'),dev('switch','n','N','gb300-nvswitch-tray'),dev('switch','q','Q','q3400'),dev('server','t','T','gb300-compute-tray')]);for(const d of b.devices)console.log(d.id,flavorOf(d),ports(d).slice(0,4).map(p=>p+'='+cliName(d,p)));
const r=cli(b,'l',['nv set system hostname MX1','nv set interface swp2 ip address 10.99.0.2/24','nv config apply -y']);console.log(r.out);
