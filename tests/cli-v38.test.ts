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

test('CP-8841: printed SW / PC are the short and CLI names (description after " · "); CDP/LLDP on the switch show the phone Port ID as Port 1',async()=>{
 const {dev,board,link,show,newRt}=await import('./enterprise-kit.ts');const rt=newRt();let b=board([dev('switch','s','SW1','c9300-48p'),dev('phone','p','PHONE1','cp-8841')]);
 const ph=b.devices[1];assert.equal(cliName(ph,'Cu1'),'SW');assert.equal(cliName(ph,'Cu2'),'PC');assert.equal(portDisplayName(ph,'Cu1','long'),'SW · network port');
 b=link(b,'s','Gi1/0/5','p','SW');const cdp=show(b,'s','show cdp neighbors detail',rt);assert.match(cdp,/Device ID: PHONE1[\s\S]*Port ID \(outgoing port\): Port 1/);
 assert.match(show(b,'s','show cdp neighbors',rt),/PHONE1\n\s+Gi1\/0\/5[^\n]*Port 1/);
});
