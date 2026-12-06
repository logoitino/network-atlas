import {dev,board,cli} from './enterprise-kit.ts';
import {resolveIf} from '../src/cli/common.ts';
let b=board([dev('switch','j','J','ex2300-48p')]);
console.log(resolveIf(b.devices[0],'xe-0/1/0'),resolveIf(b.devices[0],'xe-0/2/0'));
const r=cli(b,'j',['configure','set vlans DATA vlan-id 10','set interfaces ae1 unit 0 family ethernet-switching interface-mode trunk','set interfaces ae1 unit 0 family ethernet-switching vlan members DATA','set interfaces xe-0/1/0 ether-options 802.3ad ae1','set interfaces ae1 aggregated-ether-options lacp active','commit']);
console.log(r.out.split('\n').slice(-4).join('\n'),JSON.stringify(r.b.devices[0].portProfiles),JSON.stringify(r.b.devices[0].net?.ifaces));
import {ports} from '../src/board.ts';
const d=b.devices[0];console.log(ports(d).slice(-6));
