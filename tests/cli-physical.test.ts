/* Physical-layer detail in every CLI: environment + alarms, transceiver DOM from the optical budget, TDR from cable
   length, PoE detail, error counters; physical settings in every vendor's running config; NVIDIA NVUE + RoCE; GPU host tools. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,host,show,newRt} from './enterprise-kit.ts';
import {setCableLength} from '../src/path/lengths.ts';
import {ports,type Board,type Device} from '../src/board.ts';
import {cliName} from '../src/cli/common.ts';
import {linkDetail} from '../src/hardware.ts';

const patch=(b:Board,id:string,p:Partial<Device>)=>({...b,devices:b.devices.map(d=>d.id===id?{...d,...p}:d)});

test('IOS physical: environment, alarms for a failed PSU and reversed airflow, DOM, TDR from cable length, PoE detail, counters',()=>{
 const rt=newRt();let b=board([dev('switch','c','C1','c9300-48p'),dev('switch','d','D1','c9500-48y4c'),dev('phone','ph','PH','cp-8841'),dev('workstation','pc','PC','optiplex-7010t')]);
 b=link(b,'c','Te1/1/1','d','Twe1/0/1');b=link(b,'ph','GigabitEthernet0','c','Gi1/0/1');b=link(b,'pc','Ethernet','c','Gi1/0/2');
 const pcCable=b.cables.find(x=>x.a.device==='pc'||x.b.device==='pc')!;b=setCableLength(b,pcCable.id,37);
 // healthy first
 assert.match(show(b,'c','show environment all',rt),/1      1\s+\d+\s+OK\s+Front to Back[\s\S]*SYSTEM TEMPERATURE is OK[\s\S]*1A\s+\S+\s+\S+\s+OK/);
 assert.match(show(b,'c','show facility-alarm status',rt),/Critical: 0  Major: 0  Minor: 0/);
 // fail PSU 2, reverse the airflow
 b=patch(b,'c',{hw:{psus:[{slot:2,installed:true,failed:true}]},airflow:'back-to-front'} as Partial<Device>);
 const env=show(b,'c','show environment power',rt);assert.match(env,/1B\s+\S+\s+\S+\s+No Input Power/);
 const fa=show(b,'c','show facility-alarm status',rt);assert.match(fa,/Major: [1-9]/);assert.match(fa,/PSU 2 failed/);assert.match(fa,/Airflow direction mismatch/);
 assert.match(show(b,'c','show logging',rt),/%PLATFORM_PM-3-PWR_FAIL: PSU 2 failed[\s\S]*%PLATFORM_FAN-4-AIRFLOW_MISMATCH/);
 assert.match(show(b,'c','show environment fan',rt),/Back to Front/);
 // transceivers: Rx from the optical budget (short SR link: a little below Tx), unplugged → -40 / LOS
 const tx=show(b,'c','show interfaces transceiver',rt);const m=tx.match(/Te1\/1\/1\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)/);assert.ok(m,tx);
 const txp=Number(m![4]),rxp=Number(m![5]);assert.ok(rxp<txp+1&&rxp>txp-4,`rx ${rxp} vs tx ${txp}`);
 assert.match(show(b,'c','show interfaces Te1/1/1 transceiver detail',rt),/Optical\s+High Alarm|Receive Power \(dBm\)[\s\S]*Te1\/1\/1/);
 // TDR: pair lengths follow the 37 m cable; an empty port is Open
 const t=show(b,'c','show cable-diagnostics tdr interface Gi1/0/2',rt);assert.match(t,/Gi1\/0\/2\s+1G\s+Pair A\s+3[678]\s+\+\/- 1  meters Pair A\s+Normal/);
 assert.match(show(b,'c','show cable-diagnostics tdr interface Gi1/0/9',rt),/Pair A\s+N\/A\s+N\/A\s+Open/);
 assert.match(show(b,'c','show cable-diagnostics tdr interface Te1/1/1',rt),/only supported on copper/);
 assert.match(cli(b,'c',['test cable-diagnostics tdr interface Gi1/0/2'],rt).out,/TDR test started on interface Gi1\/0\/2/);
 // PoE detail for the phone
 const pd=show(b,'c','show power inline Gi1/0/1 detail',rt);assert.match(pd,/Inline Power Mode: auto\n Operational status: on\n Device Detected: yes/);assert.match(pd,/IEEE Class: \d/);
 assert.match(show(b,'c','show interfaces counters errors',rt),/Port\s+Align-Err\s+FCS-Err[\s\S]*Gi1\/0\/1\s+0\s+0/);
 assert.match(show(b,'c','show controllers ethernet-controller Gi1/0/1',rt),/Transmit Gi1\/0\/1\s+Receive[\s\S]*LINK STATUS: UP/);
});

test('physical shows on NX-OS, EOS, Junos, AOS-CX, FortiOS and PAN-OS',()=>{
 const rt=newRt();let b=board([dev('switch','nx','NX','nexus-93180yc-fx3'),dev('switch','e','E','arista-7368x4'),dev('switch','j','J','ex4300-48p'),dev('switch','cx','CX','cx6100-48g'),dev('firewall','fg','FG','fortigate-100f'),dev('firewall','pa','PA','pa-3220'),dev('switch','q','Q','qfx5120-48y')]);
 b=link(b,'j','xe-0/2/0','q','xe-0/0/0');
 assert.match(show(b,'nx','show environment',rt),/Fan:[\s\S]*Power Supply:[\s\S]*Temperature:/);
 assert.match(show(b,'e','show environment cooling',rt),/System cooling status is: Ok/);assert.match(show(b,'e','show environment power',rt),/Total power consumption/);assert.match(show(b,'e','show environment temperature',rt),/System temperature status is: Ok/);
 assert.match(show(b,'j','show chassis environment',rt),/Class Item\s+Status\s+Measurement[\s\S]*Power[\s\S]*Fans/);
 assert.match(show(b,'j','show interfaces diagnostics optics xe-0/2/0',rt),/Laser output power\s+:\s+[\d.]+ mW \/ -?[\d.]+ dBm[\s\S]*Receiver signal average optical power/);
 assert.match(show(b,'j','show chassis alarms',rt),/No alarms currently active/);
 assert.match(show(b,'cx','show environment',rt),/Fan information[\s\S]*PSU[\s\S]*Temperature information/);
 assert.match(show(b,'fg','get system sensor',rt),/CPU Core 0/);assert.match(show(b,'fg','diagnose hardware deviceinfo nic port1',rt),/Driver Name\s+:FortiASIC/);
 assert.match(show(b,'pa','show system environmentals',rt),/Thermal[\s\S]*Fan Speed[\s\S]*Power Supplies/);
 const bad=patch(b,'j',{hw:{fans:[{slot:1,installed:false}]}} as Partial<Device>);assert.match(show(bad,'j','show chassis alarms',rt),/alarms currently active[\s\S]*Fan tray 1 not present/);
});

test('running-config reflects physical settings on every vendor (speed/duplex/MTU, FEC, PoE, storm-control, LLDP)',()=>{
 const rt=newRt();let b=board([dev('switch','c','C','c9300-48p'),dev('switch','d','D','c9500-48y4c'),dev('switch','nx','NX','nexus-93180yc-fx3'),dev('switch','e','E','arista-7368x4'),dev('switch','j','J','ex4300-48p'),dev('switch','cx','CX','cx6100-48g'),dev('firewall','fg','FG','fortigate-100f'),dev('firewall','pa','PA','pa-3220')]);
 let r=cli(b,'c',['configure terminal','interface Gi1/0/5','speed 100','duplex full','mtu 9000','power inline static max 15400','storm-control broadcast level 5','storm-control action trap','no lldp transmit','no cdp enable','exit','lldp run','end'],rt);b=r.b;assert.deepEqual(r.errors,[]);
 const rc=show(b,'c','show running-config interface Gi1/0/5',rt);for(const x of [' speed 100',' duplex full',' mtu 9000',' power inline static max 15400',' storm-control broadcast level 5.00',' storm-control action trap',' no lldp transmit',' no cdp enable'])assert.ok(rc.includes(x),`IOS: ${x}\n${rc}`);
 assert.match(show(b,'c','show running-config',rt),/^lldp run$/m);
 assert.match(cli(b,'c',['configure terminal','interface Gi1/0/5','fec cl91'],rt).out,/FEC is only configurable on 25G/);
 r=cli(b,'d',['configure terminal','interface Twe1/0/1','fec cl108','end'],rt);b=r.b;assert.deepEqual(r.errors,[]);assert.match(show(b,'d','show running-config interface Twe1/0/1',rt),/ fec cl91/);
 r=cli(b,'nx',['configure terminal','interface Ethernet1/49','fec rs-fec','mtu 9216','no lldp transmit','end'],rt);b=r.b;assert.deepEqual(r.errors,[]);assert.match(show(b,'nx','show running-config',rt),/interface Ethernet1\/49[\s\S]*? mtu 9216\n fec rs-fec\n no lldp transmit/);
 r=cli(b,'e',['enable','configure terminal','interface Ethernet1/1/1','error-correction encoding reed-solomon','storm-control broadcast level 2','end'],rt);b=r.b;assert.deepEqual(r.errors,[]);assert.match(show(b,'e','show running-config',rt),/interface Ethernet1\/1\/1[\s\S]*? error-correction encoding reed-solomon\n storm-control broadcast level 2\.00/);
 r=cli(b,'j',['configure','set interfaces ge-0/0/3 speed 1g','set interfaces ge-0/0/3 mtu 9192','set poe interface ge-0/0/3 disable','set protocols lldp interface ge-0/0/3 disable','set forwarding-options storm-control-profiles SC all bandwidth-percentage 10','set interfaces ge-0/0/3 unit 0 family ethernet-switching storm-control SC','set interfaces xe-0/2/0 gigether-options fec fec91','commit'],rt);b=r.b;assert.deepEqual(r.errors,[]);
 const js=show(b,'j','show configuration | display set',rt);for(const x of ['set interfaces ge-0/0/3 mtu 9192','set interfaces ge-0/0/3 speed 1g','set poe interface ge-0/0/3 disable','set protocols lldp interface ge-0/0/3 disable','storm-control SC-10','set interfaces xe-0/2/0 gigether-options fec fec91'])assert.ok(js.includes(x),`Junos: ${x}\n${js}`);
 r=cli(b,'cx',['configure terminal','interface 1/1/5','speed 1000-full','mtu 9198','no lldp transmit','no power-over-ethernet','rate-limit broadcast 10 percent','end'],rt);b=r.b;assert.deepEqual(r.errors,[]);
 const cx=show(b,'cx','show running-config interface 1/1/5',rt);for(const x of ['speed 1000-full','mtu 9198','no lldp transmit','no power-over-ethernet','rate-limit broadcast 10 percent'])assert.ok(cx.includes(x),`AOS-CX: ${x}\n${cx}`);
 r=cli(b,'fg',['config system interface','edit "port3"','set ip 10.3.3.1 255.255.255.0','set speed 1000full','set mtu-override enable','set mtu 9000','next','end'],rt);b=r.b;assert.deepEqual(r.errors,[]);
 assert.match(show(b,'fg','show system interface',rt),/edit "port3"[\s\S]*set speed 1000full[\s\S]*set mtu-override enable[\s\S]*set mtu 9000/);
 const fgd=b.devices.find(x=>x.id==='fg')!;const p3=Object.entries(fgd.net!.ifaces!).find(([,c])=>c.ip==='10.3.3.1')![1] as {speed?:string;mtu?:number};assert.equal(p3.speed,'1000');assert.equal(p3.mtu,9000);
 r=cli(b,'pa',['configure','set network interface ethernet ethernet1/3 layer3 ip 10.9.9.1/24','set network interface ethernet ethernet1/3 link-speed 1000','set network interface ethernet ethernet1/3 link-duplex full','set network interface ethernet ethernet1/3 layer3 mtu 9000','commit','exit'],rt);b=r.b;assert.deepEqual(r.errors,[]);
 assert.match(show(b,'pa','show config running',rt),/link-speed 1000;[\s\S]*link-duplex full;/);
});

test('NVIDIA Spectrum-X (SN5600, NVUE): interfaces, eBGP with remote-as external, RoCE lossless QoS, nv show; GPU-host RDMA tools',()=>{
 const rt=newRt();let b=board([dev('switch','l1','LEAF1','sn5600'),dev('switch','l2','LEAF2','sn5600'),dev('server','g1','GPU1','gb300-compute-tray'),dev('server','g2','GPU2','gb300-compute-tray'),dev('server','gt','GT','grand-teton')]);
 const L1=b.devices[0];assert.match(show(b,'l1','nv show system',rt),/build\s+Cumulus Linux/);void L1;
 const S1='swp1',S2='swp2';
 b=link(b,'l1',S1,'l2',S1);b=link(b,'g1','ens1f0','l1',S2);b=link(b,'g2','ens1f0','l2',S2);
 for(const c of b.cables)assert.ok(linkDetail(b,c).up,`${c.type}: ${linkDetail(b,c).reason}`);
 const cfg=(h:string,asn:number,me:string,peer:string,net:string)=>[`nv set system hostname ${h}`,`nv set interface ${S1} ip address ${me}/31`,`nv set interface ${S1} link mtu 9216`,`nv set interface ${S1} link fec rs`,`nv set interface ${S2} ip address ${net}.1/24`,`nv set interface lo ip address 10.255.0.${asn%10}/32`,
  `nv set router bgp autonomous-system ${asn}`,`nv set router bgp router-id 10.255.0.${asn%10}`,`nv set vrf default router bgp neighbor ${peer} remote-as external`,`nv set vrf default router bgp address-family ipv4-unicast network ${net}.0/24`,
  'nv set qos roce mode lossless','nv set qos pfc default-global switch-priority 3','nv set qos congestion-control default-global traffic-class 3 min-threshold 150KB','nv set qos congestion-control default-global traffic-class 3 max-threshold 1500KB','nv config apply -y','nv config save'];
 let r=cli(b,'l1',cfg('leaf1',65101,'10.0.0.0','10.0.0.1','10.1.1'),rt);b=r.b;assert.deepEqual(r.errors,[]);assert.match(r.out,/applied \[rev_id:/);
 r=cli(b,'l2',cfg('leaf2',65102,'10.0.0.1','10.0.0.0','10.1.2'),rt);b=r.b;assert.deepEqual(r.errors,[]);
 // the first leaf learns its external peer AS once the peer exists (re-apply = BGP OPEN exchange)
 r=cli(b,'l1',['nv config apply -y'],rt);b=r.b;
 assert.equal(b.devices[0].name,'leaf1');assert.equal(b.devices[0].net?.bgp?.neighbors[0].remoteAs,65102);
 const roce=show(b,'l1','nv show qos roce',rt);assert.match(roce,/mode\s+lossless/);assert.match(roce,/pfc-priority\s+3/);assert.match(roce,/min-threshold\s+150 KB[\s\S]*max-threshold\s+1500 KB/);
 assert.match(show(b,'l1','nv show interface',rt),new RegExp(`${S1}\\s+up\\s+up\\s+9216\\s+\\S+\\s+leaf2\\s+${S1}\\s+swp\\s+IP Address: 10\\.0\\.0\\.0/31`));
 assert.match(show(b,'l1',`nv show interface ${S1} link`,rt),/fec\s+rs/);
 assert.match(show(b,'l1','nv show vrf default router bgp neighbor',rt),/10\.0\.0\.1\s+65102\s+Established/);
 assert.match(show(b,'l1','nv config show -o commands',rt),/nv set qos roce mode lossless/);
 assert.match(cli(b,'l1',['nv set interface swp99 ip address 1.1.1.1/24','nv config apply -y'],rt).out,/Invalid config[\s\S]*swp99 does not exist/);
 assert.match(cli(b,'l1',['net show interface'],rt).out,/NCLU \(net\) was removed/);
 for(const [g,net] of [['g1','10.1.1'],['g2','10.1.2']] as const){const h=host(b,g,[`ip addr add ${net}.10/24 dev ens1f0`,`ip route add default via ${net}.1`],rt);b=h.b;assert.deepEqual(h.errors,[]);}
 rt.ping(b,'g1','10.1.2.10',{count:1});assert.ok(rt.ping(b,'g1','10.1.2.10').ok,'GPU1 → GPU2 across the NVUE eBGP fabric');
 assert.match(show(b,'l1',"sudo vtysh -c 'show ip bgp summary'",rt),/10\.0\.0\.1\s+4\s+65102[\s\S]*\s+1\s+\d+$/m);
 // GPU host RDMA tools
 assert.match(host(b,'g1',['ibdev2netdev'],rt).out,/mlx5_0 port 1 ==> ens1f0 \(Up\)/);assert.match(host(b,'gt',['ibdev2netdev'],rt).out,/mlx5_0 port 1 ==> beth0 \(Down\)[\s\S]*mlx5_7 port 1 ==> beth7/);
 let h=host(b,'g1',['mlnx_qos -i ens1f0 --pfc 0,0,0,1,0,0,0,0 --trust dscp'],rt);b=h.b;assert.match(h.out,/Priority trust state: dscp[\s\S]*enabled     0   0   0   1   0   0   0   0/);
 assert.match(host(b,'g1',['mlnx_qos -i ens1f0'],rt).out,/enabled     0   0   0   1/);
 assert.match(host(b,'g1',['show_gids'],rt).out,/mlx5_0\t1\t3\t.*10\.1\.1\.10\s+\tv2\tens1f0/);
 assert.match(host(b,'g1',['ethtool -m ens1f0'],rt).out,/Identifier\s+: 0x03 \(SFP\)[\s\S]*Rcvr signal avg optical power\(Channel 1\) : [\d.]+ mW \/ -?[\d.]+ dBm/);assert.match(host(b,'gt',['ethtool -m beth3'],rt).out,/Module not present|Identifier/);
});

test('QA: NVUE apply on a preset only changes what was edited (applied config imported first)',async()=>{
 const {gb300Nvl72PodPreset}=await import('../src/presets.ts');const {runLiveCli,initialCli}=await import('../src/manage.ts');
 let b=gb300Nvl72PodPreset();const leaf=b.devices.find(d=>/^leaf1\./.test(d.name))!;
 const key=(d:Device)=>JSON.stringify({ifs:Object.entries(d.net?.ifaces??{}).filter(([,c])=>c.ip).map(([p,c])=>p+c.ip).sort(),svis:d.net?.svis,bgp:d.net?.bgp,pp:d.portProfiles,vlans:d.net?.vlans,roce:(d.net as {roce?:unknown}).roce});
 const before=key(leaf);let s=initialCli;
 assert.match(runLiveCli(b,leaf.id,s,'nv config show -o commands').output,/nv set vrf default router bgp neighbor \S+ remote-as 65000/);
 for(const l of ['nv set interface swp37 link state down','nv config apply -y']){const r=runLiveCli(b,leaf.id,s,l);b=r.board;s=r.session;}
 const after=b.devices.find(d=>d.id===leaf.id)!;assert.equal(key(after),before,'addresses, BGP, VLANs, port profiles and RoCE unchanged');
 assert.deepEqual(after.disabled.filter(p=>!leaf.disabled.includes(p)).length,1,'only swp37 went down');
});

test('QA: vendor-correct environment, Junos PoE and hardware/environment consistency, transceiver lists, per-device temperatures',()=>{
 const rt=newRt();let b=board([dev('switch','e','E','arista-7050cx3-32s'),dev('switch','j','J','ex4300-48p'),dev('switch','q','Q','qfx5120-48y'),dev('switch','nx','NX','nexus-9336c-fx2'),dev('switch','c1','C1','c9300-48p'),dev('switch','c2','C2','c9500-48y4c')]);
 const ea=show(b,'e','show environment all',rt);assert.match(ea,/System cooling status is[\s\S]*Total power consumption[\s\S]*System temperature status/);assert.doesNotMatch(ea,/PoE/);
 assert.match(show(b,'j','show poe interface',rt),/Interface\s+Admin[\s\S]*ge-0\/0\/0/);assert.match(show(b,'q','show poe interface',rt),/error: PoE is not supported/);
 const env=show(b,'j','show chassis environment',rt),hw=show(b,'j','show chassis hardware',rt);
 assert.equal((env.match(/Power Supply \d/g)??[]).length,(hw.match(/^Power Supply \d/gm)??[]).length,'same PSU count');assert.equal((env.match(/Fan Tray \d/g)??[]).length,(hw.match(/^Fan Tray \d/gm)??[]).length,'same fan count');
 const nx=show(b,'nx','show interface transceiver details',rt);assert.ok((nx.match(/transceiver is not present/g)??[]).length===0,nx.slice(0,300));
 assert.match(show(b,'e','show interfaces transceiver',rt),/No transceivers|Port/);
 const t=(id:string)=>Number((show(b,id,'show environment temperature',rt).match(/ASIC Temperature Value: (\d+)/)??[])[1]);assert.notEqual(t('c1'),t('c2'),'temperatures differ per model/device');
});

test('QA: Windows ping statistics, tracert names the ISP hop, server ip addr shows inet',()=>{
 const rt=newRt();let b=board([dev('workstation','pc','PC','optiplex-7010t'),dev('router','r','R','c8300-2n2s-4t2x'),dev('router','isp','ISP / Internet','c8300-2n2s-4t2x'),dev('server','s','S','r760'),dev('switch','sw','SW','c9300-48p')]);
 b=link(b,'pc','Ethernet','sw','Gi1/0/1');b=link(b,'s','eno1','sw','Gi1/0/2');b=link(b,'r','Gi0/0/1','sw','Gi1/0/3');b=link(b,'r','Gi0/0/0','isp','Gi0/0/0');
 b=cli(b,'r',['configure terminal','interface Gi0/0/1','ip address 10.0.0.1 255.255.255.0','no shutdown','interface Gi0/0/0','ip address 203.0.113.2 255.255.255.252','no shutdown','exit','ip route 0.0.0.0 0.0.0.0 203.0.113.1','end'],rt).b;
 b=cli(b,'isp',['configure terminal','interface Gi0/0/0','ip address 203.0.113.1 255.255.255.252','no shutdown','interface Loopback0','ip address 8.8.8.8 255.255.255.255','exit','ip route 10.0.0.0 255.0.0.0 203.0.113.2','end'],rt).b;
 b=host(b,'pc',['netsh interface ip set address "Ethernet" static 10.0.0.10 255.255.255.0 10.0.0.1'],rt).b;b=host(b,'s',['ip addr add 10.0.0.20/24 dev eno1','ip route add default via 10.0.0.1'],rt).b;host(b,'pc',['ping 8.8.8.8'],rt);
 const p=host(b,'pc',['ping 8.8.8.8'],rt).out;assert.match(p,/Packets: Sent = 4, Received = 4, Lost = 0 \(0% loss\),\nApproximate round trip times in milli-seconds:\n    Minimum = 0ms, Maximum = 0ms, Average = 0ms/);
 const tr=host(b,'pc',['tracert 8.8.8.8'],rt).out;assert.match(tr,/1\s+<1 ms\s+<1 ms\s+<1 ms\s+10\.0\.0\.1\n\s+2\s+<1 ms\s+<1 ms\s+<1 ms\s+isp-internet\.net \[8\.8\.8\.8\]\n\nTrace complete\./);
 assert.match(host(b,'pc',['tracert -d 8.8.8.8'],rt).out,/\s8\.8\.8\.8\n/);
 assert.match(host(b,'s',['ip addr'],rt).out,/inet 10\.0\.0\.20\/24 brd 10\.0\.0\.255 scope global eno1/);
});
