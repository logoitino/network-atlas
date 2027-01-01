/* v86: the range scanner (atlas-collector.py) and what Atlas makes of its file. The Python is run for real; the network under it is a stub. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {chmodSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {ATLAS_COLLECTOR_SCRIPT} from '../src/import/collectorScript.ts';
import {parseDiscoveryInput} from '../src/import/liveDiscovery.ts';
import {changesLine,compareScans,identify,mapName,parseScanMemory,parseSeen,type Seen} from '../src/import/scanFacts.ts';
import {makerOf} from '../src/import/ouiData.ts';
import {carrier,parseBoard} from '../src/board.ts';
import {overlaps} from '../src/planner/layout.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {runHostCommand} from '../src/hostShell.ts';
import {bom,cablingSchedule,deviceConfigs} from '../src/export/data.ts';
import {designReport} from '../src/export/index.ts';

const inTmp=(f:(dir:string,script:string)=>void)=>{const dir=mkdtempSync(join(tmpdir(),'atlas-scan-'));try{const s=join(dir,'atlas-collector.py');writeFileSync(s,ATLAS_COLLECTOR_SCRIPT);f(dir,s);}finally{rmSync(dir,{recursive:true,force:true});}};
/** run Python with the script loaded as module `m` */
const py=(body:string,env:Record<string,string>={})=>{let out='';inTmp((dir,s)=>{const r=spawnSync('python3',['-c',`import importlib.util,json,sys,struct\nsp=importlib.util.spec_from_file_location('m',${JSON.stringify(s)});m=importlib.util.module_from_spec(sp);sp.loader.exec_module(m)\n${body}`],{encoding:'utf8',env:{...process.env,HOME:dir,...env}});assert.equal(r.status,0,r.stderr);out=r.stdout;});return out.trim();};
const IDLE:Seen={how:['ping'],ports:[],services:[]};

test('v86: the scanner refuses what it must not scan',()=>{
 const o=JSON.parse(py(`import ipaddress
nets=[{"name":"en0","ip":"192.168.1.23","net":ipaddress.ip_network("192.168.1.0/24"),"tunnel":False},{"name":"utun3","ip":"10.8.0.2","net":ipaddress.ip_network("10.8.0.0/16"),"tunnel":True}]
print(json.dumps([m.check_range(r,nets,x)[1] for r,x in [("192.168.1.0/24",False),("192.168.1.64/26",False),("8.8.8.0/24",True),("10.0.0.0/8",True),("192.168.2.0/24",False),("192.168.2.0/24",True),("10.8.4.0/24",False),("fe80::/64",True),("x",True),("127.0.0.0/24",True)]]))`)) as string[];
 assert.deepEqual(o.map(x=>x===''),[true,true,false,false,false,true,false,false,false,false],o.join('\n'));
 inTmp((dir,s)=>{const r=spawnSync('python3',[s],{encoding:'utf8',input:'',env:{...process.env,HOME:dir}});assert.notEqual(r.status,0,'no range and nobody to ask: it must not scan');});
 const vpn=py(`m.own_networks=lambda:[{"name":"utun3","ip":"10.8.0.2","net":m.ipaddress.ip_network("10.8.0.0/24"),"tunnel":True}]
m.default_route=lambda:("10.8.0.1","utun3")
m.scan_range=lambda *a:print("SCANNED")
sys.argv=["x","--range","10.8.0.0/24","--confirm-authorized"]
try:m.main()
except SystemExit as e:print(e)`);
 assert.match(vpn,/VPN is on/);assert.doesNotMatch(vpn,/SCANNED/);
});
test('v86: it reads this computer’s networks and address table on a Mac, Linux and Windows',()=>{
 const o=JSON.parse(py(`mac='''lo0: flags=8049<UP,LOOPBACK,RUNNING,MULTICAST> mtu 16384
\\tinet 127.0.0.1 netmask 0xff000000
en0: flags=8863<UP,BROADCAST,SMART,RUNNING,SIMPLEX,MULTICAST> mtu 1500
\\tether aa:bb:cc:dd:ee:ff
\\tinet 192.168.1.23 netmask 0xffffff00 broadcast 192.168.1.255
utun4: flags=8051<UP,POINTOPOINT,RUNNING,MULTICAST> mtu 1380
\\tinet 10.1.2.3 --> 10.1.2.3 netmask 0xffffffff'''
print(json.dumps([m.parse_ifconfig(mac),m.parse_ip_addr("2: wlan0    inet 10.0.0.5/24 brd 10.0.0.255 scope global wlan0\\n5: tun0    inet 10.9.0.2 peer 10.9.0.1/32 scope global tun0"),m.parse_windows_addr('[{"InterfaceAlias":"Wi-Fi","IPAddress":"192.168.0.9","PrefixLength":24,"Physical":true,"Description":"Intel(R) Wi-Fi 6 AX201"},{"InterfaceAlias":"Ethernet 2","IPAddress":"10.20.30.4","PrefixLength":24,"Physical":true,"Description":"Cisco AnyConnect Virtual Miniport Adapter"},{"InterfaceAlias":"Contoso","IPAddress":"10.20.31.4","PrefixLength":24,"Physical":false,"Description":"Contoso"}]'),
m.parse_arp("? (192.168.1.1) at a4:b1:0:2:3:4 on en0 ifscope [ethernet]\\n? (192.168.1.9) at (incomplete) on en0\\n? (224.0.0.251) at 1:0:5e:0:0:fb on en0"),m.parse_arp("192.168.1.7 dev eth0 lladdr b8:27:eb:11:22:33 REACHABLE\\n192.168.1.8 dev eth0 FAILED"),m.parse_arp("  192.168.0.1           b8-27-eb-11-22-33     dynamic\\n  192.168.0.255         ff-ff-ff-ff-ff-ff     static")]))`));
 assert.deepEqual(o[0].slice(1),[['en0','192.168.1.23',24,false],['utun4','10.1.2.3',32,true]]);assert.deepEqual(o[1],[['wlan0','10.0.0.5',24,false],['tun0','10.9.0.2',32,true]]);assert.deepEqual(o[2],[['Wi-Fi','192.168.0.9',24,false],['Ethernet 2','10.20.30.4',24,true],['Contoso','10.20.31.4',24,true]]);
 assert.deepEqual(o[3],{'192.168.1.1':'A4B100020304'});assert.deepEqual(o[4],{'192.168.1.7':'B827EB112233'});assert.deepEqual(o[5],{'192.168.0.1':'B827EB112233'});
});
test('v86: a hostile answer from the network cannot hang or break it, or send it elsewhere',()=>{
 const o=JSON.parse(py(`import os,random
loop=struct.pack(">HHHHHH",0,0x8400,0,1,0,0)+b"\\xc0\\x0c"+b"\\0"*10
random.seed(7)
for i in range(3000):m.parse_mdns(bytes(random.randrange(256) for _ in range(random.randrange(120))))
for i in range(3000):m.parse_mdns(struct.pack(">HHHHHH",0,0x8400,1,9,9,9)+bytes(random.choice([0,1,3,0xc0,0x0c,16,12,65]) for _ in range(80)))
m.urllib.request.build_opener=lambda *a:(_ for _ in ()).throw(AssertionError("opened"))
print(json.dumps([sorted(m.parse_mdns(loop)["services"]),m.read_upnp("http://10.0.0.9/x","192.168.1.5"),m.read_upnp("file:///etc/passwd","192.168.1.5"),m.read_upnp("http://192.168.1.5@evil.test/","192.168.1.5")]))`));
 assert.deepEqual(o,[[],{},{},{}]);
});
test('v86: a scan reports facts, keeps addresses private, and a proxy-ARP router is one device',()=>{
 const raw=py(`import ipaddress,io,contextlib
net=ipaddress.ip_network("192.168.1.0/24");own={"ip":"192.168.1.23"}
up={"192.168.1.1","192.168.1.23","192.168.1.40"}
m.ping=lambda ip:ip in up
m.arp_table=lambda:{**{f"192.168.1.{i}":"A4B100020304" for i in range(1,255) if i not in (40,77)},"192.168.1.40":"008077AABBCC","192.168.1.77":"3E1122334455"}
m.open_ports=lambda ip:{"192.168.1.1":[53,80],"192.168.1.40":[631]}.get(ip,[])
m.listen_mdns=lambda ip,net:{"192.168.1.40":{"services":{"_ipp._tcp"},"names":[("_ipp._tcp","Brother HL")],"host":"BRN1","txt":{"ty":"HL-L2350DW"}},"10.9.9.9":{"services":set(),"names":[],"host":"","txt":{}}}
m.listen_upnp=lambda ip,net:{"192.168.1.1":{"name":"Router","maker":"TP-Link"}}
m.reverse_names=lambda ips:{}
with contextlib.redirect_stderr(io.StringIO()):a=m.scan_range(net,own,"192.168.1.1");b=m.scan_range(net,own,"192.168.1.1",names=False)
print(json.dumps([a,b]))`);
 const [a,b]=JSON.parse(raw);assert.deepEqual(a.devices.map((d:{mgmtIp:string})=>d.mgmtIp),['192.168.1.1','192.168.1.23','192.168.1.40','192.168.1.77']);
 assert.doesNotMatch(raw,/AABBCC|00020304|3E1122/,'no full hardware address in the file');assert.equal(a.devices[2].seen.oui,'008077');assert.equal(a.devices[3].seen.privateAddress,true);assert.equal(a.devices[3].seen.oui,undefined);assert.equal(a.devices[2].seen.id.length,12);assert.equal(a.devices[2].name,'Brother HL');
 assert.equal(a.devices[2].seen.id,b.devices[2].seen.id,'the same device has the same code in the next scan');assert.ok(!/Brother HL|BRN1|"Router"/.test(JSON.stringify(b)),'--no-names leaves names out');
});
test('v86: with SNMP it follows neighbors, but never leaves the range',()=>{
 inTmp((dir)=>{const w=join(dir,'snmpwalk'),log=join(dir,'log');writeFileSync(w,`#!/usr/bin/env python3
import sys,os
host,oid=sys.argv[-2],sys.argv[-1]
open(${JSON.stringify(log)},'a').write(host+' '+' '.join(sys.argv)+'\\n')
conf=open(os.path.join(os.environ['SNMPCONFPATH'],'snmp.conf')).read()
if 'defCommunity s3cret-ro' not in conf:sys.exit(1)
N={'10.0.0.1':('SW1','10.0.0.2'),'10.0.0.2':('SW2','10.0.9.9')}.get(host)
if not N:sys.exit(1)
if oid.endswith('1.5.0'):print('.'+oid+' "'+N[0]+'"')
elif oid.endswith('1.1.0'):print('.'+oid+' "Cisco IOS C9300-48P"')
elif oid.endswith('2.2.1.2'):print('.1.3.6.1.2.1.2.2.1.2.49 "Te1/1/1"')
elif oid.endswith('4.1.1.9'):print('.1.0.8802.1.1.2.1.4.1.1.9.10.49.1 "'+('SW2' if host=='10.0.0.1' else 'FAR')+'"')
elif oid.endswith('4.1.1.7'):print('.1.0.8802.1.1.2.1.4.1.1.7.10.49.1 "Te1/1/1"')
elif oid.endswith('4.2.1.3'):print('.1.0.8802.1.1.2.1.4.2.1.3.10.49.1.1.4.'+N[1]+' 2')
`);chmodSync(w,0o755);
  const out=py(`import ipaddress
r=m.collect_snmp(["10.0.0.1","10.0.0.7"],"s3cret-ro",ipaddress.ip_network("10.0.0.0/24"),True)
print("JSON"+json.dumps(r))`,{PATH:`${dir}:${process.env.PATH}`});
  const r=JSON.parse(out.slice(out.indexOf('JSON')+4));assert.deepEqual(r.devices.map((d:{name:string})=>d.name),['SW1','SW2']);assert.equal(r.devices[0].neighbors[0].remoteIp,'10.0.0.2');
  const l=readFileSync(log,'utf8');assert.doesNotMatch(l,/10\.0\.9\.9/,'a neighbor outside the range is never asked');assert.doesNotMatch(l,/s3cret/,'the community never shows in a command line');});
});

const SCAN=(devices:unknown[],extra={})=>JSON.stringify({schema:'network-atlas-collector-v1',collectedAt:'2027-01-01T10:00:00Z',source:'range-scan',scan:{range:'192.168.1.0/24',gateway:'192.168.1.1',seconds:9},devices,...extra});
const dev=(ip:string,name:string,seen:Partial<Seen>={})=>({name,mgmtIp:ip,seen:{...IDLE,...seen}});
test('v86: it says what each device probably is, and admits when it does not know',()=>{
 const what=(name:string,s:Partial<Seen>)=>identify(name,{...IDLE,...s}).what;
 assert.equal(what('x',{gateway:true}),'Router');assert.equal(what('x',{ports:[631]}),'Printer');assert.equal(what('TV',{services:['_airplay._tcp'],says:{model:'AppleTV14,1'}}),'TV or streaming box');
 assert.equal(what('Kitchen',{services:['_googlecast._tcp'],says:{md:'Google Home Mini'}}),'Smart speaker');assert.equal(what('x',{services:['_googlecast._tcp'],says:{md:'Chromecast'},ports:[8008]}),'TV or streaming box');
 assert.equal(what('x',{ports:[554]}),'Camera');assert.equal(what('x',{ports:[62078]}),'iPhone or iPad');assert.equal(what('x',{ports:[3389,445]}),'Windows computer');assert.equal(what('mac',{services:['_companion-link._tcp','_smb._tcp'],ports:[445],says:{model:'Mac14,2'}}),'Mac');
 assert.equal(what('x',{privateAddress:true}),'Phone, tablet or laptop');assert.equal(what('192.168.1.9',{}),'Unknown device');
 assert.equal(makerOf('B827EB'),'Raspberry Pi');assert.equal(makerOf('b8:27:eb'),'Raspberry Pi');assert.equal(makerOf('FFFFFF'),undefined);
 assert.equal(mapName("Ian's iPhone"),'Ians-iPhone');assert.equal(mapName('192.168.1.9'),'192.168.1.9');
});
test('v86: a scan becomes a working map that does not pretend to know the cables',()=>{
 const many=[dev('192.168.1.1','Router',{gateway:true,ports:[53]}),dev('192.168.1.23','Mac',{self:true}),...Array.from({length:90},(_,i)=>dev(`192.168.1.${100+i}`,'iPhone',{how:['arp'],privateAddress:true,id:'p'+i}))];
 for(const list of [many,many.slice(0,8),many.slice(0,2),many.slice(1,4)]){const r=parseDiscoveryInput(SCAN(list));assert.ok(r.ok,r.error);const b=r.board,real=r.devices.filter(d=>!d.standIn);
  assert.equal(real.length,list.length);assert.equal(new Set(real.map(d=>d.name)).size,list.length,'two phones with one name stay two devices');assert.equal(b.liveOps!.linkCount,0);assert.equal(b.liveOps!.deviceCount,list.length);assert.match(r.warnings[0],/not the cables/);
  assert.equal(b.cables.filter(c=>!carrier(b,c)).length,0);assert.deepEqual(overlaps(b,0,{labels:true}),[]);
  const back=parseBoard(JSON.stringify(b));assert.equal(back.liveOps!.scan!.devices.length,list.length,'the scan is kept with the board');
  const rt=createNetRuntime(),h=b.devices.filter(d=>d.net?.host);assert.match(String(runHostCommand(b,rt,h[0].id,`ping ${h.at(-1)!.net!.host!.ip}`).output),/Received = 4/);}
 const r=parseDiscoveryInput(SCAN([dev('192.168.1.1','Router',{gateway:true}),{name:'SW1',mgmtIp:'192.168.1.2',vendor:'cisco',model:'C9300-48P',role:'switch',seen:IDLE,interfaces:[{name:'Te1/1/1'}],neighbors:[{localPort:'Te1/1/1',remoteDevice:'SW2',remotePort:'Te1/1/1',protocol:'lldp'}]},dev('192.168.1.50','TV')]));
 assert.equal(r.board.liveOps!.linkCount,1,'a link a switch reported is a real link');assert.equal(r.board.liveOps!.scan!.devices.find(d=>d.name==='SW1')!.read,true);
});
test('v86: two scans are compared by device, not by address',()=>{
 const mem=(l:unknown[])=>parseDiscoveryInput(SCAN(l)).board.liveOps!.scan!;
 const a=mem([dev('192.168.1.1','Router',{gateway:true,id:'r'}),dev('192.168.1.5','TV',{id:'t',ports:[80]}),dev('192.168.1.6','Old',{id:'o'}),dev('192.168.1.7','NoCode')]),b=mem([dev('192.168.1.1','Router',{gateway:true,id:'r'}),dev('192.168.1.9','TV',{id:'t',ports:[80,22]}),dev('192.168.1.8','New',{id:'n'}),dev('192.168.1.7','NoCode')]);
 const c=compareScans(a,b);assert.deepEqual([c.added.map(d=>d.name),c.missing.map(d=>d.name),c.moved.map(d=>d.was),c.opened[0].ports,c.same],[['New'],['Old'],['192.168.1.5'],[22],2]);
 assert.equal(changesLine(c),'1 new, 1 missing, 1 at a new address, 1 offering something new');assert.equal(changesLine(compareScans(a,a)),'Nothing changed');
});
test('v86: a broken or hostile file never throws',()=>{
 for(const s of [null,5,[],{ports:'x',how:5,services:{},says:[1],upnp:'x'},{ports:[1e9,-1,'5'],how:[null],oui:'zz',id:{}}])parseSeen(s);
 for(const s of [null,5,{range:5,devices:[]},{range:'x',devices:[null,5,{name:1},{name:'a',ip:'b',ports:'x'}]}])parseScanMemory(s);
 for(const x of [{scan:5},{scan:{range:'x'}},{scan:{range:'192.168.1.0/99'}},{devices:[{name:'<img src=x onerror=alert(1)>',mgmtIp:'192.168.1.3',seen:IDLE}]},{devices:[]}]){const r=parseDiscoveryInput(SCAN([dev('192.168.1.1','R')],x));assert.ok(typeof r.ok==='boolean');if(r.ok)assert.ok(r.devices.every(d=>/^[\w.-]+$/.test(d.name)));}
});

/* the first review of v86 found each of these */
test('v86: no hardware address or marked serial number hides in a name, and nothing a device says can drive the terminal',()=>{
 const o=JSON.parse(py(`print(json.dumps([m.clean(*a) for a in [("Sonos-949F3E123456",),("BRW0080927AFBCE",),("HP LaserJet SN VNB3K12345 [3c:52:82:ab:cd:ef]",),("NPI3C5282","94C6913C5282"),("NAD0080927AFBCE",),("Brother HL-L2350DW series",),("Living Room TV",),("\\x1b[2J\\x07Evil\\r\\n  10.0.0.1  Router\\u202e",),("x"*500,)]]))`)) as string[];
 assert.deepEqual(o.slice(0,2),['Sonos','BRW']);assert.doesNotMatch(o[2],/VNB3|3c|ab:cd/i);assert.match(o[2],/HP LaserJet/);assert.equal(o[3],'NPI');assert.doesNotMatch(o[4],/0080927/);assert.deepEqual(o.slice(5,7),['Brother HL-L2350DW series','Living Room TV']);assert.doesNotMatch(o[7],/[\x00-\x1f\u202e]/);assert.equal(o[8].length,60);
});
test('v86: a device that answers one letter at a time, or with a page of spaces, cannot hold the scan up',()=>{
 const o=JSON.parse(py(`import socket,threading,time
s=socket.socket();s.bind(("127.0.0.1",0));s.listen()
def one(c):
  try:
    c.send(b"HTTP/1.1 200 OK\\r\\n")
    while True:c.send(b"X");time.sleep(.3)
  except OSError:pass
def serve():
  while True:threading.Thread(target=one,args=(s.accept()[0],),daemon=True).start()
threading.Thread(target=serve,daemon=True).start()
t=time.time();a=m.read_all_upnp({"127.0.0.1":f"http://127.0.0.1:{s.getsockname()[1]}/","10.0.0.2":"http://["},2);took=time.time()-t
class R:
  def __enter__(s):return s
  def __exit__(s,*a):pass
  def read(s,n):return b"<friendlyName>"+b" "*65000
m.urllib.request.build_opener=lambda *a:type("O",(),{"open":lambda s,u,timeout:R()})()
t=time.time();m.read_upnp("http://10.0.0.1/","10.0.0.1");print(json.dumps([a,took,time.time()-t]))`));
 assert.deepEqual(o[0],{});assert.ok(o[1]<8,`slow page: ${o[1]} s`);assert.ok(o[2]<3,`page of spaces: ${o[2]} s`);
});
test('v86: a VPN that leaves the default route alone is still noticed',()=>{
 assert.deepEqual(JSON.parse(py(`import sys as S
S.platform="linux"
m.run=lambda c,timeout=15:"default via 192.168.1.1 dev wlan0" if c[3]=="show" else "1.1.1.1 dev tun0 src 10.8.0.2"
a=m.default_route();S.platform="darwin"
m.run=lambda c,timeout=15:"  gateway: 192.168.1.1\\n  interface: en0\\n" if c[3]=="default" else "  interface: utun5\\n"
print(json.dumps([a,m.default_route(),bool(m.TUNNEL_RE.match("feth1234")),m.in_range("999.1.1.1",m.ipaddress.ip_network("10.0.0.0/8"))]))`)),[['192.168.1.1','tun0'],['192.168.1.1','utun5'],true,false]);
});
test('v86: a printer that allows SNMP stays a printer, and --no-names holds with SNMP too',()=>{
 const o=py(`import ipaddress,io,contextlib
net=ipaddress.ip_network("192.168.1.0/24")
m.ping=lambda ip:ip in ("192.168.1.2","192.168.1.40");m.arp_table=lambda:{};m.open_ports=lambda ip:[631] if ip.endswith("40") else [22];m.listen_mdns=lambda *a:{};m.listen_upnp=lambda *a:{};m.reverse_names=lambda ips:{}
m.collect_snmp=lambda ips,c,n,f:{"devices":[{"name":"LobbyPrinter","mgmtIp":"192.168.1.40","vendor":"generic","model":"HP ETHERNET MULTI-ENVIRONMENT","role":"switch","interfaces":[{"name":"eth0"}],"neighbors":[]},{"name":"CORE-SECRET","mgmtIp":"192.168.1.2","vendor":"cisco","model":"Cisco IOS C9300","role":"switch","interfaces":[],"neighbors":[{"localPort":"Te1/1/1","remoteDevice":"FAR-SECRET","remotePort":"Te1","protocol":"lldp"}]}]}
with contextlib.redirect_stderr(io.StringIO()):print(json.dumps([m.scan_range(net,{"ip":"192.168.1.2"},"","ro",n) for n in (True,False)]))`);
 const [a,b]=JSON.parse(o);assert.doesNotMatch(JSON.stringify(b),/SECRET|Lobby/);
 const r=parseDiscoveryInput(JSON.stringify(a)),e=r.board.liveOps!.scan!.devices;assert.equal(e.find(d=>d.ip==='192.168.1.40')!.what,'Printer');assert.equal(e.find(d=>d.ip==='192.168.1.40')!.read,undefined);assert.equal(e.find(d=>d.ip==='192.168.1.2')!.read,true);
 assert.equal(parseDiscoveryInput(JSON.stringify(b)).board.liveOps!.linkCount,1);
});
test('v86: comparing scans of different ranges or from different computers does not invent changes',()=>{
 const mem=(range:string,by:string,l:[string,string,string][])=>({range,by,devices:l.map(([ip,name,id])=>({ip,name,id,what:'x',ports:[]}))});
 const a=mem('192.168.0.0/23','A',[['192.168.0.5','TV','1'],['192.168.1.9','NAS','2']]);
 const c=compareScans(a,mem('192.168.0.0/23','B',[['192.168.0.5','TV','8'],['192.168.1.9','NAS','9']]));assert.equal(changesLine(c),'Nothing changed');assert.equal(c.otherComputer,true);
 const d=compareScans(a,mem('192.168.0.0/24','A',[['192.168.0.5','TV','1']]));assert.equal(changesLine(d),'Nothing changed');assert.equal(d.partly,true);
});
test('v86: big networks, and names that repeat across subnets, keep every device',()=>{
 const r=parseDiscoveryInput(JSON.stringify({schema:'network-atlas-collector-v1',source:'range-scan',scan:{range:'192.168.0.0/22',gateway:'192.168.0.1'},devices:Array.from({length:1022},(_,i)=>dev(`192.168.${(i+1)>>8}.${(i+1)&255}`,'iPhone'))}));
 assert.ok(r.ok,r.error);assert.equal(r.board.liveOps!.deviceCount,1022);assert.equal(parseBoard(JSON.stringify(r.board)).devices.length,r.board.devices.length);
});
test('v86: guesses the first review got wrong, and a parts list without invented hardware',()=>{
 const what=(s:Partial<Seen>)=>identify('x',{...IDLE,...s}).what;
 assert.equal(what({services:['_airplay._tcp'],says:{manufacturer:'Samsung'}}),'TV or streaming box');assert.equal(what({services:['_ipp._tcp','_smb._tcp'],says:{model:'MacBookPro18,3'}}),'Mac');assert.equal(what({services:['_ipp._tcp'],upnp:{maker:'Synology'}}),'Network storage');
 const b=parseDiscoveryInput(SCAN([dev('192.168.1.1','Router',{gateway:true}),dev('192.168.1.5','TV')])).board,rows=bom(b).rows;
 assert.equal(rows.find(x=>/not identified/.test(x.item))!.qty,2);assert.doesNotMatch(JSON.stringify(rows),/Archer|C9300|Precision|cat6/i);assert.deepEqual(cablingSchedule(b),[]);
});

/* the second review: the same promises with SNMP on. A made-up snmpwalk answers, so the whole path runs */
const snmpScan=(names:boolean)=>{let out='';inTmp(dir=>{const w=join(dir,'snmpwalk');writeFileSync(w,`#!/usr/bin/env python3
import sys
host,oid=sys.argv[-2],sys.argv[-1]
D={'10.0.0.2':('SW-ABCDEF.corp.lan','Cisco IOS Software [Everest], Catalyst L3 Switch Software (CAT9K_IOSXE), Version 16.9',[('CORP-PC','3C 52 82 AB CD EF ','10.0.0.9')]),
'10.0.0.40':('NPI-LOBBY','HP ETHERNET MULTI-ENVIRONMENT,ROM none,JETDIRECT,JD153',[('SW-CORE','3c52.82ab.cdef','10.0.0.2')]),
'10.0.0.41':('SEP-DESK','Cisco IP Phone 7960',[('SW-CORE','Port 1','10.0.0.2')]),
'10.0.0.50':('J97','Hewlett-Packard J9729A Switch 2920-48G-PoE+',[]),
'10.0.0.60':('payroll-box','Linux payroll-box 6.1.0 x86_64',[]),
'10.0.0.70':('ODD1','Acme NetBox 24T',[('FAR-SW','Gi0/1','192.168.9.9')])}.get(host)
if not D:sys.exit(1)
T='.1.0.8802.1.1.2.1.4.1.1.%d.10.%d.1 "%s"'
if oid.endswith('1.5.0'):print('.'+oid+' "'+D[0]+'"')
elif oid.endswith('1.1.7.0'):print('.'+oid+' '+('6' if host=='10.0.0.70' else '72'))
elif oid.endswith('1.1.0'):print('.'+oid+' "'+D[1]+'"')
elif oid.endswith('2.2.1.2'):print('.1.3.6.1.2.1.2.2.1.2.1 "Gi1/0/1"');print('.1.3.6.1.2.1.2.2.1.2.2 "to payroll 3c:52:82:ab:cd:ef"')
elif oid.endswith('4.1.1.9'):[print(T%(9,i+1,n[0])) for i,n in enumerate(D[2])]
elif oid.endswith('4.1.1.7'):[print(T%(7,i+1,n[1])) for i,n in enumerate(D[2])]
elif oid.endswith('4.2.1.3'):[print('.1.0.8802.1.1.2.1.4.2.1.3.10.%d.1.1.4.%s 2'%(i+1,n[2])) for i,n in enumerate(D[2])]
`);chmodSync(w,0o755);
 out=py(`import ipaddress,io,contextlib
up={"10.0.0.2":[22],"10.0.0.9":[],"10.0.0.40":[631],"10.0.0.50":[22],"10.0.0.60":[22],"10.0.0.70":[]}
m.ping=lambda ip:ip in up
m.arp_table=lambda:{"10.0.0.2":"3C5282ABCDEF"}
m.open_ports=lambda ip:up.get(ip,[])
m.listen_mdns=lambda *a:{};m.listen_upnp=lambda *a:{};m.reverse_names=lambda ips:{}
with contextlib.redirect_stdout(io.StringIO()),contextlib.redirect_stderr(io.StringIO()):r=m.scan_range(ipaddress.ip_network("10.0.0.0/24"),{"ip":"10.0.0.99"},"","ro",${names?'True':'False'})
print(json.dumps(r))`,{PATH:`${dir}:${process.env.PATH}`});});return out;};
test('v86: with SNMP on, no hardware address reaches the file in any field or any way of writing it',()=>{
 const raw=snmpScan(true);assert.doesNotMatch(raw.replace(/"id": "\w+"/g,''),/3c[ :.-]?52[ :.-]?82[ :.-]?ab|ABCDEF|ab[ :.-]?cd[ :.-]?ef/i);assert.match(raw,/"oui": "3C5282"/);
 const o=JSON.parse(py(`print(json.dumps([m.clean(x) for x in ["3c 52 82 ab cd ef","3c52.82ab.cdef","TV 3C-52-82-AB-CD-EF","192.168.110.100","GigabitEthernet1/0/12"]]))`));assert.deepEqual(o,['','','TV','192.168.110.100','GigabitEthernet1/0/12']);
});
test('v86: a printer or phone with a neighbor is not a switch; a switch is, and its link is kept',()=>{
 const r=parseDiscoveryInput(snmpScan(true));assert.ok(r.ok,r.error);const e=(ip:string)=>r.board.liveOps!.scan!.devices.find(d=>d.ip===ip)!;
 assert.equal(e('10.0.0.40').what,'Printer');assert.equal(e('10.0.0.40').read,undefined);assert.equal(e('10.0.0.60').read,undefined);
 assert.equal(e('10.0.0.2').what,'Switch');assert.equal(e('10.0.0.2').read,true);assert.equal(r.devices.find(d=>d.mgmtIp==='10.0.0.50')!.vendor,'aruba','Hewlett-Packard switches keep their maker');assert.equal(r.board.liveOps!.linkCount,2);
 assert.equal(e('10.0.0.70').read,true,'gear by the job it says it does');assert.ok(r.warnings.some(w=>/answered SNMP/.test(w))&&!r.warnings.some(w=>/^No device/.test(w)));
 const far=r.board.liveOps!.scan!.devices.find(d=>d.name==='FAR-SW')!;assert.deepEqual([far.read,far.mentioned,far.what,far.why],[undefined,true,'Not contacted','named by ODD1']);assert.equal(r.board.liveOps!.deviceCount,7);
 const again=parseBoard(JSON.stringify(r.board));assert.doesNotMatch(JSON.stringify(bom(again).rows),/9300/,'hardware nobody identified is not in the parts list');assert.ok(!compareScans(r.board.liveOps!.scan!,{...r.board.liveOps!.scan!,devices:r.board.liveOps!.scan!.devices.filter(d=>!d.mentioned)}).missing.length);
 assert.equal(py(`g=lambda s:bool(m.NETWORK_GEAR_RE.search(s) and not m.NOT_GEAR_RE.search(s))
print(g("Cisco IP Phone 7960 switch"),g("Cisco IOS Software"),g("curious biosphere"))`),'False True False');
});
test('v86: --no-names leaves no name in descriptions, port labels or interfaces either',()=>{
 const raw=snmpScan(false);assert.doesNotMatch(raw,/payroll|CORP|LOBBY|DESK|SW-|FAR|ODD/i);assert.ok(parseDiscoveryInput(raw).ok);
});
test('v86: unrelated networks are not "unchanged", big maps stay one network, and exports invent no settings',()=>{
 const m=(range:string,ip:string)=>({range,devices:[{ip,name:'a',what:'x',ports:[]}]});const c=compareScans(m('192.168.1.0/24','192.168.1.5'),m('10.0.0.0/24','10.0.0.5'));assert.equal(c.apart,true);assert.match(changesLine(c),/different ranges, with no addresses in common/);
 assert.equal(compareScans(m('192.168.0.0/23','192.168.1.5'),m('192.168.1.0/24','192.168.1.5')).apart,false);assert.equal(compareScans(m('192.168.1.0/24','192.168.1.5'),m('192.168.0.0/23','192.168.0.5')).apart,false);
 const b=parseDiscoveryInput(JSON.stringify({schema:'network-atlas-collector-v1',source:'range-scan',scan:{range:'192.168.0.0/22',gateway:'192.168.0.1'},devices:Array.from({length:1022},(_,i)=>dev(`192.168.${(i+1)>>8}.${(i+1)&255}`,'iPhone'))})).board;
 const near=new Map<string,string[]>();for(const x of b.cables)for(const [p,q] of [[x.a.device,x.b.device],[x.b.device,x.a.device]])near.set(p,[...(near.get(p)??[]),q]);
 const seen=new Set([b.devices[0].id]),todo=[b.devices[0].id];while(todo.length)for(const n of near.get(todo.pop()!)??[])if(!seen.has(n)){seen.add(n);todo.push(n);}assert.equal(seen.size,b.devices.length);
 const small=parseDiscoveryInput(SCAN([dev('192.168.1.1','Router',{gateway:true}),dev('192.168.1.5','Printer',{ports:[631]})])).board,cfg=deviceConfigs(small);assert.equal(cfg.length,2);for(const f of cfg)assert.match(f.text,/not read, so there is no configuration/);assert.doesNotMatch(designReport(small,{diagnosis:false}),/OptiPlex|Archer/);
});

test('v86: network gear of many makers is recognized, and what is not gear is not',()=>{
 const gear=['Aruba JL665A 6300M 48G FL.10.10','ExtremeXOS (X440G2-48t) version 31.7','Brocade Communications Systems, ICX7250, IronWare','Ruckus Wireless, Inc. ICX7150','Dell EMC Networking N3248TE-ON','PowerConnect 5548','HPE Comware Platform Software','H3C Comware Software','Huawei Versatile Routing Platform Software VRP','Cisco Adaptive Security Appliance Version 9.16','Cisco Firepower Threat Defense','Meraki MX64 Cloud Managed Security Appliance','Meraki MR46 Cloud Managed AP','D-Link DGS-1210-28','ZyXEL GS1900-24','SonicWALL TZ 370','WatchGuard Fireware v12','pfSense fw 2.7 FreeBSD','Linux UDM-Pro 4.19','OpenWrt 23.05','SONiC Software Version','Cumulus Linux 5.6','RouterOS CCR2004','FortiGate-100F','Arista Networks EOS version 4.30','Juniper Networks, Inc. ex4300 JUNOS 21','Cisco NX-OS(tm) nxos.9.3','Linux ubnt 4.14','EdgeSwitch 24-Port','Hewlett-Packard J9729A'];
 const not=['HP ETHERNET MULTI-ENVIRONMENT,JETDIRECT','Brother NC-8300h print server','Cisco IP Phone 8841','Hardware: Intel64 Family 6 - Software: Windows Version 10.0','Linux DiskStation 4.4.302','Linux nas 5.10','APC Smart-UPS 1500 UPS','AXIS P3245 Network Camera','VMware ESXi 8.0'];
 const o=JSON.parse(py(`import json as j
print(j.dumps([[m.is_gear(x,0) for x in j.loads(${JSON.stringify(JSON.stringify(gear))})],[m.is_gear(x,76 if "Windows" in x else 72) for x in j.loads(${JSON.stringify(JSON.stringify(not))})],m.is_gear("Acme box",2),m.is_gear("Acme box",72),m.infer_vendor("RouterOS CCR2004"),m.clean("Facade Decade")]))`));
 assert.deepEqual(gear.filter((_,i)=>!o[0][i]),[]);assert.deepEqual(not.filter((_,i)=>o[1][i]),[]);assert.deepEqual(o.slice(2),[true,false,'generic','Facade Decade']);
 assert.equal(identify('x',{...IDLE,how:['snmp'],says:{snmp:'HP JETDIRECT'}}).what,'Printer');
});
test('v86: on Windows a virtual switch is named, not silently dropped',()=>{
 const o=py(`m.sys.platform="win32"
m.run=lambda c,timeout=15:json.dumps([{"InterfaceAlias":"vEthernet (External)","IPAddress":"192.168.1.9","PrefixLength":24,"Physical":False,"Description":"Hyper-V Virtual Ethernet Adapter"}]) if "Get-NetIPAddress" in c[-1] else json.dumps({"NextHop":"192.168.1.1","InterfaceAlias":"vEthernet (External)"})
m.scan_range=lambda net,*a:{"schema":"x","scan":{"seconds":1},"devices":[],"net":str(net)}
import os
for extra in ([],["--allow-vpn"]):
  m.sys.argv=["x","--range","192.168.1.0/24","--confirm-authorized","--out",os.path.join(os.environ["HOME"],"o.json")]+extra
  try:m.main();print("RAN")
  except SystemExit as e:print(e)`);
 assert.match(o,/vEthernet \(External\).*--allow-vpn/);assert.match(o,/RAN/);
});

test('v86: no pattern in the script has a doubled backslash (it would never match)',()=>{
 const bad=ATLAS_COLLECTOR_SCRIPT.split('\n').filter(l=>/r"[^"]*\\\\[bdsSw]/.test(l));assert.deepEqual(bad,[]);
 assert.deepEqual(JSON.parse(py(`print(json.dumps([m.infer_vendor("IOS XE Software"),m.infer_vendor("curious")]))`)),['cisco','generic']);
});

test('v86: every drawing a scan can pick opens as a board, and UniFi gear is drawn as what it is',()=>{
 const models=['','SRX345','FortiGate-100F','PA-3220','Linux UDM-Pro-Max 4.19','UniFi Dream Machine','MX204','C8300','7280SR3','7050SX3','EX4400-48P','EX2300-48P','8325','6300M','6100','N9K-C93180YC-FX3','C9200L-24P','C9300-48P'],vendors=['cisco','arista','juniper','aruba','fortinet','paloalto','ubiquiti','generic'],roles=['switch','core-switch','router','firewall','ap','server','workstation'];
 const devices=vendors.flatMap(v=>roles.flatMap(role=>models.map(model=>({vendor:v,role,model}))));
 for(let i=0;i<devices.length;i+=200){const r=parseDiscoveryInput(SCAN(devices.slice(i,i+200).map((d,k)=>({...d,name:`d${i+k}`,mgmtIp:`192.168.1.${k+1}`,seen:{...IDLE,how:['snmp']},interfaces:[{name:'Gi1/0/1'}],neighbors:[]}))));assert.ok(r.ok,`${i}: ${r.error}`);if(!i)assert.deepEqual(overlaps(r.board,0),[]);}
 const r=parseDiscoveryInput(SCAN([{vendor:'ubiquiti',role:'router',model:'Linux UDM-Pro 4.19',name:'UDM',mgmtIp:'192.168.1.1',seen:IDLE,interfaces:[{name:'eth0'}],neighbors:[]},{vendor:'ubiquiti',role:'switch',model:'UniFi USW-24',name:'USW',mgmtIp:'192.168.1.2',seen:IDLE,interfaces:[{name:'Gi1/0/1'}],neighbors:[{localPort:'Gi1/0/1',remoteDevice:'GW',remotePlatform:'UniFi Dream Machine',remotePort:'eth1',protocol:'lldp'}]}]));
 assert.ok(r.ok,r.error);const k=(n:string)=>r.board.devices.find(d=>d.name===n)!;assert.equal(k('UDM').kind,'router');assert.equal(k('USW').modelKey,'usw-pro-24-poe');assert.equal(k('GW').kind,'router');
 assert.equal(py(`print(m.infer_role("gw","Linux UDM-Pro 4.19"))`),'router');
});
test('v86: the parts list of a scanned network holds only what was read',()=>{
 const sw=(model:string,ip:string,nb:unknown[]=[])=>({vendor:'cisco',role:'switch',model,name:'S'+ip,mgmtIp:`192.168.1.${ip}`,seen:IDLE,interfaces:[{name:'Gi1/0/1'}],neighbors:nb});
 const rows=bom(parseDiscoveryInput(SCAN([sw('C9300-48P','2',[{localPort:'Gi1/0/1',remoteDevice:'FAR',remotePort:'Gi1/0/2',protocol:'lldp'}]),sw('C9300-24T','3'),dev('192.168.1.9','TV')])).board).rows;
 assert.deepEqual([...new Set(rows.map(x=>x.category))],['Chassis']);assert.equal(rows.find(x=>/9300/.test(x.item+x.model))!.qty,1);assert.match(rows.find(x=>/not identified/.test(x.item))!.notes!,/S3/);assert.equal(rows.find(x=>/not contacted/.test(x.item))!.notes,'FAR');
});

test('v86: a thousand switches still fit on the board',()=>{
 const r=parseDiscoveryInput(JSON.stringify({schema:'network-atlas-collector-v1',source:'range-scan',scan:{range:'10.0.0.0/22'},devices:Array.from({length:1022},(_,i)=>({vendor:'cisco',role:'switch',model:'C9300-48P',name:`S${i}`,mgmtIp:`10.0.${(i+1)>>8}.${(i+1)&255}`,seen:IDLE,interfaces:[{name:'Gi1/0/1'}],neighbors:[]}))}));
 assert.ok(r.ok,r.error);assert.equal(r.board.liveOps!.deviceCount,1022);
});
