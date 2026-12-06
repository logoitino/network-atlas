/* UniFi end to end: a UniFi OS gateway (UDM Pro) hosting the Network application, an adopted USW Pro switch and a
   U6/U7 AP. Networks/VLANs, DHCP, guest isolation, port profiles with PoE, a 6 GHz WPA3 SSID, WAN failover. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,link,cli,host,show,newRt} from './enterprise-kit.ts';
import {compileUnifi,defaultSite,newNetwork,newWifi,newProfile,newRule,validateSite,siteOf,apBands,type USite} from '../src/cli/unifi.ts';
import {hostAddressOf} from '../src/net/engine.ts';
import type {Board,Device} from '../src/board.ts';
import {applianceModels} from '../src/references.ts';

const wifiClient=(b:Board,id:string,ssid:string,psk?:string)=>({...b,devices:b.devices.map(d=>d.id===id?{...d,net:{...d.net,host:{mode:'dhcp' as const},wifi:{ssid,...(psk?{psk}:{})}}}:d)});
function lab(apModel='u6-pro'){
 const rt=newRt();let b=board([dev('router','isp1','ISP-A','c8300-2n2s-4t2x'),dev('router','isp2','ISP-B','c8300-2n2s-4t2x'),dev('router','udm','UDM-Pro','udm-pro'),dev('switch','usw','USW-Pro-24-PoE','usw-pro-24-poe'),
  dev('ap','ap','U-AP',apModel),dev('workstation','pc','PC','optiplex-7010t'),dev('workstation','guest','GUEST','precision-5680'),dev('workstation','lap','LAPTOP','precision-5680'),dev('phone','cam','CAMERA','cp-8841')]);
 b=link(b,'udm','Cu9','isp1','Gi0/0/0');b=link(b,'udm','Cu8','isp2','Gi0/0/0');b=link(b,'udm','Cu1','usw','Cu1');b=link(b,'ap','GigabitEthernet0','usw','Cu2');b=link(b,'pc','Ethernet','usw','Cu3');b=link(b,'cam','GigabitEthernet0','usw','Cu4');
 for(const [id,net] of [['isp1','203.0.113'],['isp2','198.51.100']] as const)b=cli(b,id,['configure terminal',`interface Gi0/0/0`,`ip address ${net}.1 255.255.255.252`,'no shutdown','interface Loopback0','ip address 8.8.8.8 255.255.255.255','end'],rt).b;
 return {rt,b};
}
function site(b:Board,bands:USite['wifi'][number]['bands']=['2.4','5','6']):USite{const gw=b.devices.find(d=>d.id==='udm')!;const s=defaultSite(b,gw);
 const corp=newNetwork(s,'Corporate',10,'10.10.10.1/24'),guest=newNetwork(s,'Guest',30,'10.10.30.1/24','guest'),cams=newNetwork(s,'Cameras',40,'10.10.40.1/24','iot');
 s.networks.push(corp,guest,cams);
 s.wifi.push(newWifi('Office',corp.id,'Office-Pass-1',bands,'wpa3'),newWifi('Office-Guest',guest.id,'Guest-Pass-1',['2.4','5']));
 const camProf=newProfile('Cameras PoE',cams.id,'none','auto');s.profiles.push(camProf);
 s.ports={usw:{Cu3:{profile:`net:${corp.id}`},Cu4:{profile:camProf.id},Cu24:{profile:'disabled'}}};
 s.rules.push(newRule('Cameras cannot reach Corporate',  'block',cams.id,corp.id));
 s.wan={wan1:{port:'Cu9',mode:'static',ip:'203.0.113.2',mask:'255.255.255.252',gw:'203.0.113.1',name:'Fiber'},wan2:{port:'Cu8',mode:'dhcp',name:'LTE backup'},mode:'failover'};
 return s;}

test('UniFi: networks, DHCP per VLAN, guest isolation, port profiles + PoE, zone rule, WAN failover — compiled and simulated',()=>{
 let {rt,b}=lab();const s=site(b,['2.4','5']);
 const r=compileUnifi(b,'udm',s);assert.deepEqual(r.problems,[]);b=r.board;
 const udm=b.devices.find(d=>d.id==='udm')!;assert.ok(siteOf(udm),'site stored on the gateway');
 const usw=b.devices.find(d=>d.id==='usw')!;assert.deepEqual(usw.portProfiles?.Cu3,{mode:'access',vlan:10});assert.deepEqual(usw.portProfiles?.Cu4,{mode:'access',vlan:40});assert.equal(usw.portProfiles?.Cu1?.mode,'trunk');assert.ok(usw.disabled.includes('Cu24'));
 b=host(b,'lap',['netsh wlan connect name=Office key=Office-Pass-1'],rt).b;b=host(b,'guest',['netsh wlan connect name=Office-Guest key=Guest-Pass-1'],rt).b;
 b=host(b,'pc',['ipconfig /renew'],rt).b;b=host(b,'cam',['renew'],rt).b;
 const ip=(id:string)=>hostAddressOf(b.devices.find(d=>d.id===id)!).ip??'';
 assert.match(ip('pc'),/^10\.10\.10\.\d+$/);assert.match(ip('lap'),/^10\.10\.10\.\d+$/);assert.match(ip('guest'),/^10\.10\.30\.\d+$/);assert.match(ip('cam'),/^10\.10\.40\.\d+$/);
 const ping=(f:string,t:string)=>{rt.ping(b,f,t,{count:1});return rt.ping(b,f,t).ok;};
 assert.ok(ping('pc','8.8.8.8'),'corporate → internet (masquerade on WAN1)');assert.ok(ping('lap',ip('pc')),'Wi-Fi corporate ↔ wired corporate');
 assert.ok(ping('guest','8.8.8.8'),'guest → internet');assert.equal(ping('guest',ip('pc')),false,'guest isolated from Corporate');
 assert.equal(ping('cam',ip('pc')),false,'rule: Cameras cannot reach Corporate');assert.ok(ping('pc',ip('cam')),'Corporate may reach Cameras (stateful replies)');
 // WAN failover: unplug WAN1 → default route via WAN2 (lab DHCP lease from ISP-B)
 b={...b,cables:b.cables.filter(c=>!(c.a.device==='udm'&&c.a.port==='Cu9')&&!(c.b.device==='udm'&&c.b.port==='Cu9'))};
 assert.ok(ping('pc','8.8.8.8'),'after WAN1 loss: internet via WAN2');
});

test('UniFi: 6 GHz needs WPA3 and a 6 GHz-capable AP; validation messages; shells on gateway, switch and AP',()=>{
 let {rt,b}=lab('u6-pro');const s=site(b);
 const bad=structuredClone(s);bad.wifi[0].security='wpa2';assert.ok(validateSite(b,b.devices.find(d=>d.id==='udm')!,bad).some(p=>/6 GHz requires WPA3/.test(p)));
 const dup=structuredClone(s);dup.networks[2].vlan=10;assert.ok(validateSite(b,b.devices.find(d=>d.id==='udm')!,dup).some(p=>/VLAN 10 already used/.test(p)));
 let r=compileUnifi(b,'udm',s);assert.deepEqual(r.problems,[]);b=r.board;
 const ap=b.devices.find(d=>d.id==='ap')!;assert.ok(!apBands(ap).includes('6'),'U6 Pro has no 6 GHz radio');
 const off=(ap.net!.ssids as {name:string;bands:string[]}[]).find(x=>x.name==='Office')!;assert.deepEqual(off.bands,['2.4','5'],'6 GHz not broadcast by a U6 Pro');
 // U7 Pro: tri-band, the 6 GHz WPA3 SSID is broadcast on 6 GHz too
 // a tri-band AP (U7 Pro when the catalog has it; else the U6 with a 6 GHz radio fitted) broadcasts the WPA3 SSID on 6 GHz too
 const hasU7=Object.values(applianceModels).flat().some(m=>m.key==='u7-pro');
 let b7=hasU7?lab('u7-pro').b:{...b,devices:b.devices.map(d=>d.id==='ap'?{...d,modelKey:'u7-pro' as never}:d)};if(!hasU7)b7={...b7,devices:b7.devices.map(d=>d.id==='ap'?{...b.devices.find(x=>x.id==='ap')!,modelKey:'u7-pro' as never}:d)};
 r=compileUnifi(b7,'udm',site(b7));assert.deepEqual(r.problems,[]);b7=r.board;
 const ap7=b7.devices.find(d=>d.id==='ap')!;assert.deepEqual(apBands(ap7),['2.4','5','6']);assert.ok((ap7.net!.ssids as {name:string;bands:string[]}[]).find(x=>x.name==='Office')!.bands.includes('6'));
 // shells
 assert.match(show(b,'udm','info',rt),/Model:\s+UDM-PRO[\s\S]*Network Application/);
 assert.match(show(b,'usw','swctrl port show',rt),/Port\s+Link\s+Speed[\s\S]*\n\s*3\s+Up[\s\S]*24\s+Disabled/);
 assert.match(show(b,'usw','swctrl poe show',rt),/Port\s+OpMode/);
 assert.match(show(b,'usw','info',rt),/Status:\s+Connected \(http:\/\/192\.168\.1\.1:8080\/inform\)/);
 assert.match(show(b,'ap','iwconfig',rt),/ESSID:"Office"/);
 assert.match(show(b,'udm','mca-cli-op info',rt),/Model/);
 assert.match(show(b,'udm','ip route',rt),/default via 203\.0\.113\.1 dev/);
 assert.match(cli(b,'udm',['configure terminal'],rt).out,/Network application/);
});

test('UniFi catalog: every UniFi gateway, switch and AP is adopted and configured by the Network application',()=>{
 const rows:string[]=[];const all=Object.entries(applianceModels).flatMap(([k,l])=>l.map(m=>({kind:k,key:m.key})));
 const gws=all.filter(m=>/^(udm|ucg|udr|ux7)/.test(m.key)),sws=all.filter(m=>/^usw/.test(m.key)),aps=all.filter(m=>m.kind==='ap'&&/^u[67]/.test(m.key));
 assert.ok(gws.length>=5&&sws.length>=6&&aps.length>=4,`catalog has UniFi gear (${gws.length}/${sws.length}/${aps.length})`);
 for(const g of gws){
  const devs=[dev('router','gw','GW',g.key),...sws.map((s,i)=>dev('switch',`sw${i}`,`SW${i}`,s.key)),...aps.map((a,i)=>dev('ap',`ap${i}`,`AP${i}`,a.key))];let b=board(devs);
  const gwd=b.devices[0];const s=defaultSite(b,gwd);const iot=newNetwork(s,'IoT',20,'10.20.0.1/24','iot');s.networks.push(iot);s.wifi.push(newWifi('Home',s.networks[0].id,'Home-Pass-1',['2.4','5','6'],'wpa3'));
  const prof=newProfile('IoT only',iot.id,'none','off');s.profiles.push(prof);s.ports={sw0:{[b.devices[1].id?'Cu1':'Cu1']:{profile:prof.id}}};
  s.wan.wan1={...s.wan.wan1,mode:'static',ip:'198.51.100.2',mask:'255.255.255.252',gw:'198.51.100.1'};
  const r=compileUnifi(b,'gw',s);assert.deepEqual(r.problems,[],g.key);b=r.board;const G=b.devices[0];
  assert.ok(Object.values(G.net!.ifaces??{}).some(c=>c.sub?.['20']?.ip==='10.20.0.1'),`${g.key}: VLAN 20 sub-interface`);assert.equal(G.net!.dhcpPools?.length,2,`${g.key}: DHCP pools`);
  assert.ok(G.net!.routes?.some(x=>x.prefix==='0.0.0.0'&&x.nextHop==='198.51.100.1'),`${g.key}: WAN default`);rows.push(`${g.key}: ✓ networks/DHCP/NAT/WAN`);
  if(g===gws[0]){for(const [i,sw] of sws.entries()){const d=b.devices.find(x=>x.id===`sw${i}`)!;assert.ok(Object.keys(d.portProfiles??{}).length>0,`${sw.key}: port profiles`);assert.ok(d.net?.svis?.['1']?.ip,`${sw.key}: mgmt`);rows.push(`${sw.key}: ✓ adopted, port profiles, mgmt ${d.net!.svis!['1'].ip}`);}
   const p0=b.devices.find(x=>x.id==='sw0')!;assert.deepEqual(p0.portProfiles?.Cu1,{mode:'access',vlan:20});
   for(const [i,ap] of aps.entries()){const d=b.devices.find(x=>x.id===`ap${i}`)!;const ss=(d.net!.ssids as {name:string;bands:string[]}[]).find(x=>x.name==='Home')!;
    assert.deepEqual(ss.bands,apBands(d),`${ap.key}: SSID on the AP's own bands`);rows.push(`${ap.key}: ✓ SSID Home on ${ss.bands.join('/')} GHz`);}}}
 console.log(rows.join('\n'));
});

test('UniFi QA: no IOS boot/prompts/next steps on UniFi gear',async()=>{
 const {bootLog,nextCommands,consoleStartCli,explainCommand,runLiveCli}=await import('../src/manage.ts');
 const b=board([dev('router','u','UDM','udm-pro'),dev('switch','s','USW','usw-pro-24-poe'),dev('ap','a','AP','u7-pro')]);
 for(const d of b.devices){const boot=bootLog(d).join('\n');assert.doesNotMatch(boot,/%LINK|%SYS|IOS|Press RETURN/,d.modelKey);const nx=nextCommands(b,d.id,consoleStartCli(d)).map(x=>x.cmd).join(' ');assert.doesNotMatch(nx,/configure terminal|enable|show ip interface brief/,d.modelKey);
  assert.match(runLiveCli(b,d.id,consoleStartCli(d),'?').output,/UniFi/);assert.match(explainCommand(d,'info'),/adopted/);}
});
