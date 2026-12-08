/* v38: cliName takes stack, service and non-CLI port names from src/portNames.ts (no made-up interface names). */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {make,ports,type Device} from '../src/board.ts';
import {cliName,resolveIf} from '../src/cli/common.ts';
import {portDisplayName,INTERNAL_PORT_ID} from '../src/portNames.ts';

const dv=(kind:string,modelKey:string,extra:Partial<Device>={})=>({...make(kind as never,0),id:'x',modelKey,...extra}) as Device;
test('cliName: Catalyst stack ports are StackPort<member>/<n>; service ports and APs/PCs/phones use the printed name; OS adapter names still resolve',()=>{
 const sw=dv('switch','c9300-48p');assert.equal(cliName(sw,'Sk1'),'StackPort1/1');assert.equal(cliName(sw,'Sk2'),'StackPort1/2');
 for(const [k,m] of [['ap','u7-pro'],['workstation','precision-5680'],['phone','cp-8841']] as const){const d=dv(k,m);for(const p of ports(d)){const c=cliName(d,p);assert.equal(c,portDisplayName(d,p,'short'),`${m} ${p}`);assert.doesNotMatch(c,INTERNAL_PORT_ID);}}
 assert.notEqual(cliName(dv('ap','u7-pro'),'Cu1'),'GigabitEthernet0');assert.notEqual(cliName(dv('workstation','precision-5680'),'Cu1'),'Ethernet');
 for(const p of ports(sw).filter(x=>/^(Con|Usb|Pwr)\d/.test(x)))assert.equal(cliName(sw,p),portDisplayName(sw,p,'cli'));
 const pc=dv('workstation','precision-5680');assert.equal(resolveIf(pc,'Ethernet'),ports(pc).find(x=>/^Cu/.test(x)));assert.equal(resolveIf(pc,'eth0'),ports(pc).find(x=>/^Cu/.test(x)));
});
