/* v39: per-egress NAT — ip nat inside source route-map NAME interface IF overload (net.natRules) with route-map match interface;
   each ISP circuit translates to its own address; show ip nat translations / statistics per egress; running-config. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,host,show,newRt} from './enterprise-kit.ts';

test('dual-ISP per-egress NAT: ISP1 translates to Gi0/0/0, after its loss ISP2 translates to Gi0/0/1; statistics refcounts per route-map',()=>{
const rt=newRt();let b=board([dev('router','r','EDGE','c8300-2n2s-4t2x'),dev('router','i1','ISP1','c8300-2n2s-4t2x'),dev('router','i2','ISP2','c8300-2n2s-4t2x'),dev('router','n','NET','c8300-2n2s-4t2x'),dev('workstation','pc','PC','optiplex-7010t'),dev('server','s','WEB','r760')]);
b=link(b,'r','Gi0/0/0','i1','Gi0/0/0');b=link(b,'r','Gi0/0/1','i2','Gi0/0/0');b=link(b,'r','Gi0/0/2','pc','Ethernet');b=link(b,'i1','Gi0/0/1','n','Gi0/0/0');b=link(b,'i2','Gi0/0/1','n','Gi0/0/1');b=link(b,'n','Gi0/0/2','s','eno1');
const C=(id:string,l:string[])=>{const r=cli(b,id,['enable','configure terminal',...l,'end'],rt);assert.deepEqual(r.errors,[],id);b=r.b;};
C('i1',['interface Gi0/0/0','ip address 198.51.100.1 255.255.255.252','no shutdown','interface Gi0/0/1','ip address 10.91.0.1 255.255.255.252','no shutdown','exit','ip route 0.0.0.0 0.0.0.0 10.91.0.2']);
C('i2',['interface Gi0/0/0','ip address 203.0.113.1 255.255.255.252','no shutdown','interface Gi0/0/1','ip address 10.92.0.1 255.255.255.252','no shutdown','exit','ip route 0.0.0.0 0.0.0.0 10.92.0.2']);
C('n',['interface Gi0/0/0','ip address 10.91.0.2 255.255.255.252','no shutdown','interface Gi0/0/1','ip address 10.92.0.2 255.255.255.252','no shutdown','interface Gi0/0/2','ip address 192.0.2.1 255.255.255.0','no shutdown','exit','ip route 198.51.100.0 255.255.255.252 10.91.0.1','ip route 203.0.113.0 255.255.255.252 10.92.0.1']);
C('r',['interface Gi0/0/0','ip address 198.51.100.2 255.255.255.252','ip nat outside','no shutdown','interface Gi0/0/1','ip address 203.0.113.2 255.255.255.252','ip nat outside','no shutdown','interface Gi0/0/2','ip address 10.1.1.1 255.255.255.0','ip nat inside','no shutdown','exit',
 'access-list 10 permit 10.1.1.0 0.0.0.255','route-map ISP1 permit 10','match ip address 10','match interface GigabitEthernet0/0/0','exit','route-map ISP2 permit 10','match ip address 10','match interface GigabitEthernet0/0/1','exit',
 'ip nat inside source route-map ISP1 interface GigabitEthernet0/0/0 overload','ip nat inside source route-map ISP2 interface GigabitEthernet0/0/1 overload','ip route 0.0.0.0 0.0.0.0 198.51.100.1','ip route 0.0.0.0 0.0.0.0 203.0.113.1 10']);
b=host(b,'pc',['netsh interface ip set address "Ethernet" static 10.1.1.10 255.255.255.0 10.1.1.1'],rt).b;b=host(b,'s',['ip addr add 192.0.2.10/24 dev eno1','ip route add default via 192.0.2.1'],rt).b;
assert.match(host(b,'pc',['ping 192.0.2.10'],rt).out,/Received = [34]/);assert.match(show(b,'r','show ip nat translations',rt),/icmp 198\.51\.100\.2:\d+\s+10\.1\.1\.10:\d+/);const st1=show(b,'r','show ip nat statistics',rt);assert.match(st1,/\[Id: 1\] route-map ISP1 interface GigabitEthernet0\/0\/0 refcount 1\n\[Id: 2\] route-map ISP2 interface GigabitEthernet0\/0\/1 refcount 0/);assert.match(st1,/Total active translations: 1 \(0 static, 1 dynamic; 1 extended\)/);
const r2=cli(b,'r',['enable','configure terminal','interface Gi0/0/0','shutdown','end'],rt);b=r2.b;assert.match(host(b,'pc',['ping 192.0.2.10'],rt).out,/Received = [34]/);assert.match(show(b,'r','show ip nat translations',rt),/icmp 203\.0\.113\.2:\d+\s+10\.1\.1\.10/);assert.match(show(b,'r','show ip nat statistics',rt),/route-map ISP2 interface GigabitEthernet0\/0\/1 refcount 1/);
const run=show(b,'r','show running-config',rt);assert.match(run,/ip nat inside source route-map ISP1 interface GigabitEthernet0\/0\/0 overload\nip nat inside source route-map ISP2 interface GigabitEthernet0\/0\/1 overload/);assert.match(run,/route-map ISP2 permit 10\n match ip address 10\n match interface GigabitEthernet0\/0\/1/);
 const nr=(b.devices[0].net as {natRules?:unknown[];routeMaps?:Record<string,{matchInterface?:string[]}[]>});assert.deepEqual(nr.natRules,[{routeMap:'ISP1',iface:'Cu1',overload:true},{routeMap:'ISP2',iface:'Cu2',overload:true}]);assert.deepEqual(nr.routeMaps!.ISP1[0].matchInterface,['Cu1']);
 assert.match(cli(b,'r',['enable','configure terminal','ip nat inside source route-map ISP1 pool NOPE overload'],rt).out,/%Pool NOPE not found/);
});
