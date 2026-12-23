/* Cisco IOS XR CLI (ASR 9001, ASR 9902, Cisco 8808):
   - Node-prefixed prompt: `RP/0/RSP0/CPU0:<host>#` on ASR 9001, `RP/0/RP0/CPU0:<host>#` on ASR 9902 / Cisco 8000.
   - Two-stage candidate configuration: `configure` stages edits in a candidate until `commit` applies them;
     `show commit changes diff` / `show configuration` inspects staged edits, `abort` discards and exits.
   - 4-tuple R/S/I/P interfaces (`TenGigE0/0/0/0`, `HundredGigE0/0/0/16`, `FourHundredGigE0/0/0/0`), `ipv4 address`,
     `router static`, `router ospf <tag>`, `router bgp <asn>`, `show ipv4 interface brief`, `show route`, `show bgp summary`. */
import {portStat,fmtMac,macFor} from '../portTelemetry.ts';
import {portOptic,deviceOnline} from '../hardware.ts';
import type {Board,Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import {cliName,resolveIf,extOf,cloneNet,patchDevice,hostLabel,mask2len,len2mask,parseCidr,netOf,isIp,isMask,ip2n,serialOf,pidOf,uptimeOf,hopsFrom,pingTally,orderedPorts as ports,type NetExt,type IfExt} from './common.ts';
import {runningImage,imagesFor,imageByFile,compatible,patchFw} from './firmware.ts';
import {fetchFile} from './fwcli.ts';
import {configDiff} from './diff.ts';
import {specFor,showInventoryLines} from '../specs/index.ts';
import * as S from './show.ts';
import type {CliSession,CliResult} from './ios.ts';

type XrMode='exec'|'config'|'if'|'static'|'static-af'|'ospf'|'ospf-area'|'ospf-if'|'isis'|'isis-af'|'isis-if'|'isis-if-af'|'bgp'|'bgp-af'|'bgp-nbr'|'bgp-nbr-af'|'vrf'|'vrf-af'|'mpls-ldp'|'fhrp';
type XrCand={net:NetExt;disabled:string[];name?:string};
type XrFhrp={proto:'hsrp'|'vrrp';iface?:string;group?:number;vip?:string;priority?:number;preempt?:boolean};
type XrSession=CliSession&{xrMode?:XrMode;xrPort?:string;xrArea?:number;xrNbr?:string;xrVrf?:string;xrFhrpCtx?:{proto:'hsrp'|'vrrp';iface?:string;group?:number};xrCand?:XrCand};

export const xrNode=(d:Device)=>/^asr-?9001/i.test(String(d.modelKey??''))?'RP/0/RSP0/CPU0':'RP/0/RP0/CPU0';

export function iosxrPrompt(d:Device,s:CliSession):string{
 const xs=s as XrSession,m=xs.xrMode??(s.mode==='config'?'config':'exec');
 const h=xs.xrCand?.name?hostLabel({...d,name:xs.xrCand.name}):hostLabel(d),rp=xrNode(d);
 const tag:Record<XrMode,string>={
  exec:'#',config:'(config)#',if:'(config-if)#',static:'(config-static)#','static-af':'(config-static-afi)#',
  ospf:'(config-ospf)#','ospf-area':'(config-ospf-ar)#','ospf-if':'(config-ospf-ar-if)#',
  isis:'(config-isis)#','isis-af':'(config-isis-af)#','isis-if':'(config-isis-if)#','isis-if-af':'(config-isis-if-af)#',
  bgp:'(config-bgp)#','bgp-af':'(config-bgp-af)#','bgp-nbr':'(config-bgp-nbr)#','bgp-nbr-af':'(config-bgp-nbr-af)#',
  vrf:'(config-vrf)#','vrf-af':'(config-vrf-af)#','mpls-ldp':'(config-ldp)#',fhrp:'(config-fhrp)#',
 };
 return `${rp}:${h}${tag[m]??'#'}`;
}

/** Render IOS XR running-config from Device state. */
export function iosxrRunning(d:Device):string{
 const n=extOf(d),ver=runningImage(d)?.version??'7.9.2';
 const L:string[]=[`!! IOS XR Configuration ${ver}`,`!! Last configuration change at ${new Date().toUTCString()} by admin`,'!',`hostname ${hostLabel(d)}`];
 if(n.domain)L.push(`domain name ${n.domain}`);
 for(const ns of n.nameServers??[])L.push(`domain name-server ${ns}`);
 for(const u of n.users??[])L.push(`username ${u.name}`,' group root-lr',` secret 10 $6$${(u.secret??'xr').length}rounds`,'!');
 if(n.services?.ssh?.enabled)L.push('ssh server v2');
 if(n.services?.ntp?.servers?.length){L.push('ntp');for(const sv of n.services.ntp.servers)L.push(` server ${sv}`);L.push('!');}
 for(const lg of n.services?.syslog?.hosts??[])L.push(`logging ${lg}`);
 for(const cm of n.services?.snmp?.communities??[])L.push(`snmp-server community ${cm.name} ${cm.mode.toUpperCase()}`);
 for(const [vnm,vr] of Object.entries((n as {vrfs?:Record<string,{rd?:string}>}).vrfs??{})){
  L.push(`vrf ${vnm}`,' address-family ipv4 unicast',...(vr.rd?[`  rd ${vr.rd}`]:[]),' !','!');
 }
 for(const [k,lb] of Object.entries(n.loopbacks??{}))if(lb.ip&&lb.mask){
  L.push(`interface Loopback${k}`,` ipv4 address ${lb.ip} ${lb.mask}`,'!');
 }
 const mg=(n as {mgmt?:{ip?:string;mask?:string;shutdown?:boolean;description?:string}}).mgmt,mgDis=Boolean(mg?.shutdown)||d.disabled.includes('Mgmt0');
 if((mg?.ip&&mg.mask)||mg?.description||mgDis){
  L.push(`interface MgmtEth0/${/^asr-?9001/i.test(String(d.modelKey??''))?'RSP0':'RP0'}/CPU0/0`,...(mg?.description?[` description ${mg.description}`]:[]),...(mg?.ip&&mg.mask?[` ipv4 address ${mg.ip} ${mg.mask}`]:[]),...(mgDis?[' shutdown']:[]),'!');
 }
 for(const p of ports(d)){
  const c=n.ifaces?.[p] as (NonNullable<NetExt['ifaces']>[string]&IfExt)|undefined;
  const nm=cliName(d,p);
  L.push(`interface ${nm}`);
  if(c?.description)L.push(` description ${c.description}`);
  if((c as {vrf?:string}|undefined)?.vrf)L.push(` vrf ${(c as {vrf?:string}).vrf}`);
  if(c?.mtu)L.push(` mtu ${c.mtu}`);
  if(c?.ip&&c.mask)L.push(` ipv4 address ${c.ip} ${c.mask}`);
  for(const a of c?.ipv6?.addresses??[])L.push(` ipv6 address ${a.addr}/${a.len}`);
  if(d.disabled.includes(p))L.push(' shutdown');
  L.push('!');
  for(const [sk,sb] of Object.entries(c?.sub??{})){
   L.push(`interface ${nm}.${sk}`,` encapsulation dot1q ${sb.vlan}`,...(sb.ip&&sb.mask?[` ipv4 address ${sb.ip} ${sb.mask}`]:[]),'!');
  }
 }
 if((n.routes??[]).length){
  L.push('router static',' address-family ipv4 unicast');
  for(const r of n.routes??[])L.push(`  ${r.prefix}/${mask2len(r.mask)} ${r.nextHop}${r.ad&&r.ad!==1?` ${r.ad}`:''}`);
  L.push(' !','!');
 }
 {const oaNum=(v:unknown)=>typeof v==='number'?v:v&&typeof v==='object'&&'area' in v?Number((v as {area:number}).area):undefined;
  if(n.ospf||ports(d).some(p=>oaNum(n.ifaces?.[p]?.ospfArea)!==undefined)||Object.values(n.loopbacks??{}).some(l=>oaNum((l as {ospfArea?:unknown}).ospfArea)!==undefined)){
   const os=n.ospf??{pid:1,networks:[]};
   L.push(`router ospf ${os.pid}`);
   if(os.routerId)L.push(` router-id ${os.routerId}`);
   const byArea=new Map<number,string[]>();
   for(const p of ports(d)){
    const c=n.ifaces?.[p];
    const oa=oaNum(c?.ospfArea)??(c?.ip&&c?.mask?os.networks.find(nw=>nw.net===c.ip||netOf(c.ip!,len2mask(32-mask2len(nw.wildcard==='0.0.0.0'?'255.255.255.255':nw.wildcard.split('.').map(o=>String(255-+o)).join('.'))))===nw.net)?.area:undefined);
    if(oa!==undefined){const l=byArea.get(oa)??[];l.push(cliName(d,p));byArea.set(oa,l);}
   }
   for(const [k,lb] of Object.entries(n.loopbacks??{})){
    const oa=oaNum((lb as {ospfArea?:unknown}).ospfArea)??(lb.ip&&lb.mask?os.networks.find(nw=>nw.net===lb.ip||netOf(lb.ip,len2mask(32-mask2len(nw.wildcard==='0.0.0.0'?'255.255.255.255':nw.wildcard.split('.').map(o=>String(255-+o)).join('.'))))===nw.net)?.area:undefined);
    if(oa!==undefined){const l=byArea.get(oa)??[];l.push(`Loopback${k}`);byArea.set(oa,l);}
   }
   for(const [ar,ifs] of byArea){
    L.push(` area ${ar}`);
    for(const inf of ifs){L.push(`  interface ${inf}`,...((os.passive??[]).some(q=>q===inf||resolveIf(d,q)===resolveIf(d,inf))?['   passive enable']:[]),'  !');}
    L.push(' !');
   }
   L.push('!');
  }}
 if(n.bgp){
  L.push(`router bgp ${n.bgp.asn}`);
  if(n.bgp.routerId)L.push(` bgp router-id ${n.bgp.routerId}`);
  L.push(' address-family ipv4 unicast');
  for(const nw of n.bgp.networks)L.push(`  network ${nw.prefix}/${mask2len(nw.mask)}`);
  L.push(' !');
  for(const nb of n.bgp.neighbors){
   L.push(` neighbor ${nb.ip}`,`  remote-as ${nb.remoteAs}`,'  address-family ipv4 unicast','  !',' !');
  }
  L.push('!');
 }
 if(n.isis){
  L.push(`router isis ${n.isis.tag??'CORE'}`);
  if(n.isis.isType)L.push(` is-type ${n.isis.isType}`);
  if(n.isis.net)L.push(` net ${n.isis.net}`);
  L.push(' address-family ipv4 unicast');
  if(n.isis.metricStyle)L.push(`  metric-style ${n.isis.metricStyle}`);
  L.push(' !');
  for(const p of ports(d)){
   const ic=n.ifaces?.[p];if(!ic?.isis)continue;
   L.push(` interface ${cliName(d,p)}`);
   if(ic.isis.passive)L.push('  passive');
   else if(ic.isis.network==='point-to-point')L.push('  point-to-point');
   if(ic.bfd)L.push('  bfd fast-detect ipv4');
   L.push('  address-family ipv4 unicast');
   if(ic.isis.metric)L.push(`   metric ${ic.isis.metric}`);
   L.push('  !',' !');
  }
  L.push('!');
 }
 {const mp=(n as {mpls?:{ldp?:boolean;ifs?:string[]}}).mpls;if(mp?.ldp){L.push('mpls ldp',...(mp.ifs??[]).map(i=>` interface ${i}`),'!');}}
 {const fh=(n as {xrFhrp?:XrFhrp[]}).xrFhrp??[];for(const pr of ['hsrp','vrrp'] as const){const list=fh.filter(x=>x.proto===pr);if(list.length){L.push(`router ${pr}`,...list.flatMap(x=>x.iface?[` interface ${x.iface}`,'  address-family ipv4',`   ${pr} ${x.group??1}`,...(x.vip?[`    address ${x.vip}`]:[]),...(x.priority?[`    priority ${x.priority}`]:[]),...(x.preempt?['    preempt']:[]),'   !','  !',' !']:[]),'!');}}}
 L.push('end');
 return L.join('\n');
}

function peerDev(b:Board,ip:string){return b.devices.find(x=>Object.values(x.net?.ifaces??{}).some(i=>i.ip===ip)||Object.values(x.net?.loopbacks??{}).some(i=>i.ip===ip));}

function xrShow(b:Board,d:Device,s:XrSession,line:string,rt?:NetRuntime):CliResult|undefined{
 const n=extOf(d),rp=xrNode(d),ver=runningImage(d)?.version??'7.9.2';
 const out=(output:string,extra:Partial<CliResult>={}):CliResult=>({board:b,session:s as CliSession,output,...extra});
 let m:RegExpMatchArray|null;
 const stamp=`Fri Dec 18 ${new Date().toTimeString().slice(0,8)}.104 UTC`;
 if(line==='show version'){
  return out([stamp,`Cisco IOS XR Software, Version ${ver}`,'Copyright (c) 2013-2026 by Cisco Systems, Inc.','','Build Information:',` Built By     : ingunawa`,` Built On     : ${runningImage(d)?.compiled??'Tue Nov 18 09:31:00 UTC 2026'}`,` Workspace    : /auto/srcarchive/production/${ver}`,` Version      : ${ver}`,` Location     : /opt/cisco/XR/packages/`,'',`cisco ${pidOf(d)} () processor`,`System uptime is ${uptimeOf(d).text}`].join('\n'));
 }
 if(line==='show platform'||line==='admin show platform'){
  const mKey=String(d.modelKey??'');
  const rows=mKey==='cisco-8808'?[
   ['0/RP0/CPU0','8800-RP (Active)','IOS XR RUN','OPERATIONAL'],
   ['0/RP1/CPU0','8800-RP (Standby)','IOS XR RUN','OPERATIONAL'],
   ['0/0/CPU0','88-LC0-36FH-M','IOS XR RUN','OPERATIONAL'],
   ['0/1/CPU0','88-LC0-36FH-M','IOS XR RUN','OPERATIONAL'],
   ['0/FT0','8808-FAN','OPERATIONAL','N/A'],
  ]:mKey==='asr9001'?[
   ['0/RSP0/CPU0','A9K-RSP-120G(Active)','IOS XR RUN','PWR,NSHUT,MON'],
   ['0/0/CPU0','ASR-9001-LC','IOS XR RUN','PWR,NSHUT,MON'],
   ['0/0/0','BUILTIN-4X10G','OK','PWR,NSHUT,MON'],
   ['0/0/1','A9K-MPA-2X40GE','OK','PWR,NSHUT,MON'],
  ]:[
   ['0/RP0/CPU0','ASR-9902-RP(Active)','IOS XR RUN','PWR,NSHUT,MON'],
   ['0/0/CPU0','ASR-9902-LC','IOS XR RUN','PWR,NSHUT,MON'],
   ['0/FT0','ASR-9902-FAN','OPERATIONAL','N/A'],
  ];
  return out([stamp,'Node              Type                       State             Config state','--------------------------------------------------------------------------------',...rows.map(r=>`${r[0].padEnd(18)}${r[1].padEnd(27)}${r[2].padEnd(18)}${r[3]}`)].join('\n'));
 }
 if(line==='show inventory')return out(specFor(d)?showInventoryLines(b,d,p=>cliName(d,p)).join('\n'):'');
 if(line==='show install active')return out([stamp,`Node ${rp.slice(3)} [RP]`,`  Boot Partition: xr_lv0`,`  Active Packages: 1`,`    ${mKeyPkg(d)}-${ver} version=${ver} [Boot image]`].join('\n'));
 if(line==='show running-config'||line==='show run')return out([stamp,iosxrRunning(d)].join('\n'));
 if((m=line.match(/^show (?:running-config|run) (username|router|interface|ntp|logging|snmp-server|ssh|vrf|mpls)(?: (\S+))?$/i))){
  const kw=m[1].toLowerCase(),arg=m[2]?.toLowerCase(),L=iosxrRunning(d).split('\n'),kept:string[]=[];let keep=false;
  for(const l of L){if(!/^\s/.test(l)&&l!=='!'){keep=l.toLowerCase().startsWith(kw)&&(!arg||l.toLowerCase().includes(arg));}if(keep)kept.push(l);}
  return out([stamp,'Building configuration...',`!! IOS XR Configuration ${ver}`,...(kept.length?kept:['% No such configuration item(s)']),'end'].join('\n'));
 }
 if(line==='show configuration'||line==='show config'){
  const cand=s.xrCand?{...d,net:s.xrCand.net,disabled:s.xrCand.disabled,name:s.xrCand.name??d.name}:d;
  return out([stamp,iosxrRunning(cand)].join('\n'));
 }
 if(line==='show commit changes diff'||line==='show configuration commit changes'){
  if(!s.xrCand)return out(`${stamp}\nBuilding configuration...\n!! IOS XR Configuration ${ver}\nend`);
  const A=iosxrRunning(d),B=iosxrRunning({...d,net:s.xrCand.net,disabled:s.xrCand.disabled,name:s.xrCand.name??d.name});
  const dif=configDiff(A,B).filter(x=>x.op!==' ');
  return out([stamp,'Building configuration...',`!! IOS XR Configuration ${ver}`,...(dif.length?dif.map(x=>`${x.op} ${x.line}`):['! No uncommitted changes']),'end'].join('\n'));
 }
 if(line==='show ipv4 interface brief'||line==='show ip interface brief'){
  const rows:string[]=[];
  for(const [k,lb] of Object.entries(n.loopbacks??{}))rows.push(`${`Loopback${k}`.padEnd(28)}${(lb.ip??'unassigned').padEnd(16)}${(lb.shutdown?'Shutdown':'Up').padEnd(10)}${(lb.shutdown?'Down':'Up').padEnd(10)}default`);
  const mg=(n as {mgmt?:{ip?:string;shutdown?:boolean}}).mgmt,mgDis=Boolean(mg?.shutdown)||d.disabled.includes('Mgmt0');
  rows.push(`${`MgmtEth0/${/^asr-?9001/i.test(String(d.modelKey??''))?'RSP0':'RP0'}/CPU0/0`.padEnd(28)}${(mg?.ip??'unassigned').padEnd(16)}${(mgDis?'Shutdown':'Up').padEnd(10)}${(mgDis?'Down':'Up').padEnd(10)}default`);
  for(const p of ports(d)){
   const c=n.ifaces?.[p],st=portStat(b,d,p),adm=d.disabled.includes(p)?'Shutdown':'Up',pr=st.state==='up'&&!d.disabled.includes(p)?'Up':'Down';
   rows.push(`${cliName(d,p).padEnd(28)}${(c?.ip??'unassigned').padEnd(16)}${adm.padEnd(10)}${pr.padEnd(10)}default`);
   for(const [sk,sb] of Object.entries(c?.sub??{}))rows.push(`${`${cliName(d,p)}.${sk}`.padEnd(28)}${(sb.ip??'unassigned').padEnd(16)}${adm.padEnd(10)}${pr.padEnd(10)}default`);
  }
  return out([stamp,'','Interface                   IP-Address      Status    Protocol  Vrf-Name',...rows].join('\n'));
 }
 if(line==='show ipv6 interface brief'){
  const rows=ports(d).map(p=>{const c=n.ifaces?.[p],st=portStat(b,d,p),a=c?.ipv6?.addresses?.[0];return `${cliName(d,p)}: [${d.disabled.includes(p)?'Shutdown':'Up'}/${st.state==='up'?'Up':'Down'}]\n    ${a?a.addr:'unassigned'}`;});
  return out([stamp,...rows].join('\n'));
 }
 if(line==='show interfaces brief'||line==='show interface brief'){
  const rows=ports(d).map(p=>{const st=portStat(b,d,p),dis=d.disabled.includes(p);return `${cliName(d,p).padEnd(26)}${(dis?'admin-down':st.state).padEnd(12)}${(st.state==='up'&&!dis?'up':'down').padEnd(10)}ARPA  ${String(n.ifaces?.[p]?.mtu??1514).padEnd(6)}${st.speed*1000}`;});
  return out([stamp,'','Intf                      Intf        LineP     Encap  MTU   BW (Kbps)','Name                      State       State     Type   (byte)','-------------------------------------------------------------------------',...rows].join('\n'));
 }
 if(line==='show interfaces description'){
  const rows=ports(d).map(p=>{const st=portStat(b,d,p),dis=d.disabled.includes(p);return `${cliName(d,p).padEnd(28)}${(dis?'admin-down':st.state).padEnd(12)}${(st.state==='up'&&!dis?'up':'down').padEnd(10)}${n.ifaces?.[p]?.description??''}`;});
  return out([stamp,'','Interface                   Status      Protocol  Description','--------------------------------------------------------------------------------',...rows].join('\n'));
 }
 if((m=line.match(/^show interfaces?(?: (\S+))?$/))){
  const ps=m[1]?[resolveIf(d,m[1])].filter((x):x is string=>Boolean(x)):ports(d);
  if(m[1]&&!ps.length)return out(`% Interface ${m[1]} not found`);
  return out([stamp,...ps.map(p=>{const st=portStat(b,d,p),dis=d.disabled.includes(p),c=n.ifaces?.[p];return [
   `${cliName(d,p)} is ${dis?'administratively down':st.state==='up'?'up':'down'}, line protocol is ${st.state==='up'&&!dis?'up':'down'}`,
   `  Interface state transitions: ${st.state==='up'?1:0}`,
   `  Hardware is ${cliName(d,p).replace(/\d.*$/,'')}, address is ${fmtMac(macFor(d.id,p),'cisco')}`,
   ...(c?.description?[`  Description: ${c.description}`]:[]),
   ...(c?.ip&&c.mask?[`  Internet address is ${c.ip}/${mask2len(c.mask)}`]:['  Internet address is Unknown']),
   `  MTU ${c?.mtu??1514} bytes, BW ${st.speed*1000} Kbit (Max: ${st.speed*1000} Kbit)`,
  ].join('\n');})].join('\n'));
 }
 if((m=line.match(/^show controllers optics(?: (\S+))?$/i))){
  const ps=m[1]?[resolveIf(d,m[1])].filter((x):x is string=>Boolean(x)):ports(d);
  return out([stamp,...ps.map(p=>{const st=portStat(b,d,p),dm=st.dom;return [`Controller State: ${d.disabled.includes(p)?'Administratively Down':'Up'}`,`Port: ${cliName(d,p)}`,`  Transceiver Type: ${portOptic(d,p)}`,`  Laser Bias Current = ${dm?'7.4 mA':'0.0 mA'}`,`  Actual TX Power = ${dm?`${dm.tx.toFixed(2)} dBm`:'-40.00 dBm'}`,`  RX Power = ${dm?`${dm.rx.toFixed(2)} dBm`:'-40.00 dBm'}`,`  Internal Temperature = ${dm?`${dm.temp.toFixed(2)} Celsius`:'N/A'}`].join('\n');})].join('\n\n'));
 }
 if((m=line.match(/^show (?:ip )?route(?: (ipv4|ipv6|static|bgp|ospf|isis|connected))?$/))){
  const flt=m[1],rs=(rt?rt.routes(b,d.id):S.computeRoutes(b,d));
  const keep=rs.filter(r=>!flt||flt==='ipv4'||(flt==='static'&&/^S/.test(r.code))||(flt==='bgp'&&r.code==='B')||(flt==='ospf'&&/^O/.test(r.code))||(flt==='isis'&&r.code.startsWith('i'))||(flt==='connected'&&(r.code==='C'||r.code==='L')));
  const ifNameXr=(k?:string)=>{if(!k)return '';const p=resolveIf(d,k.split('.')[0]);return p?(k.includes('.')?`${cliName(d,p)}.${k.split('.')[1]}`:cliName(d,p)):k;};
  return out([stamp,'','Codes: C - connected, S - static, R - RIP, B - BGP, (>) - Diversion path','       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area','       N1 - OSPF NSSA external type 1, N2 - OSPF NSSA external type 2','       E1 - OSPF external type 1, E2 - OSPF external type 2, E - EGP','       i - ISIS, L1 - IS-IS level-1, L2 - IS-IS level-2','       ia - IS-IS inter area, su - IS-IS summary null, * - candidate default','       U - per-user static route, o - ODR, L - local, G  - DAGR, l - LISP','',
   (() => {const df=rs.find(r=>r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0');return df?`Gateway of last resort is ${df.nextHop} to network 0.0.0.0`:'Gateway of last resort is not set';})(),'',
   ...keep.map(r=>r.code==='C'||r.code==='L'?`${r.code.padEnd(4)}${r.prefix}/${mask2len(r.mask)} is directly connected, 01:12:04, ${ifNameXr(r.iface)}`:`${r.code.padEnd(4)}${r.prefix}/${mask2len(r.mask)} [${r.ad}/${r.metric}] via ${r.nextHop}, 01:12:04${r.iface?`, ${ifNameXr(r.iface)}`:''}`)].join('\n'));
 }
 if(/^show bgp(?: ipv4 unicast)? summary$/.test(line)||line==='show ip bgp summary'){
  const bg=n.bgp;if(!bg)return out('% BGP instance "default" not configured');
  const rs=rt?.routes(b,d.id)??[],arp=rt?.arp(b,d.id)??[];
  const rows=bg.neighbors.map(nb=>{
   const pd=peerDev(b,nb.ip),alive=!pd||deviceOnline(pd);
   const est=alive&&(arp.some(a=>a.ip===nb.ip)||rs.some(r=>r.nextHop===nb.ip)||rs.some(r=>r.code==='C'&&ip2n(nb.ip)>=ip2n(r.prefix)&&ip2n(nb.ip)<ip2n(r.prefix)+2**(32-mask2len(r.mask))));
   const rcv=rs.filter(r=>r.code==='B'&&r.nextHop===nb.ip).length;
   return `${nb.ip.padEnd(16)}0  ${String(nb.remoteAs).padStart(7)}      142      144        2    0    0 01:12:04 ${est?String(rcv):'Active'}`;
  });
  return out([stamp,'BGP router identifier '+(bg.routerId??'0.0.0.0')+', local AS number '+bg.asn,'BGP generic scan interval 60 secs','BGP table state: Active','','Neighbor        Spk     AS MsgRcvd MsgSent   TblVer  InQ OutQ  Up/Down  St/PfxRcd',...rows].join('\n'));
 }
 if((m=line.match(/^show bgp(?: ipv4 unicast)? neighbors?(?: (\S+))?$/))){
  const bg=n.bgp;if(!bg)return out('% BGP instance "default" not configured');
  const nbs=bg.neighbors.filter(x=>!m![1]||x.ip===m![1]);
  return out([stamp,...nbs.map(x=>`BGP neighbor is ${x.ip}\n Remote AS ${x.remoteAs}, local AS ${bg.asn}\n BGP state = Established, up for 01:12:04`)].join('\n\n'));
 }
 if(line==='show ospf neighbor'||line==='show ospf neighbors'||line==='show ip ospf neighbor'){
  const nb=rt?rt.ospfNeighbors(b,d.id):[];
  return out([stamp,'',`Neighbors for OSPF ${n.ospf?.pid??1}`,'','Neighbor ID     Pri   State           Dead Time   Address         Interface',...nb.map(x=>`${x.routerId.padEnd(16)}${String(x.priority).padEnd(6)}${`${x.state}/${x.role}`.padEnd(16)}00:00:38    ${x.neighbor.padEnd(16)}${cliName(d,resolveIf(d,x.iface)??x.iface)}`),'',`Total neighbor count: ${nb.length}`].join('\n'));
 }
 if(line==='show isis neighbors'||line==='show isis neighbor'){
  const nb=rt?.isisNeighbors?.(b,d.id)??[];
  return out([stamp,'',`IS-IS ${n.isis?.tag??'CORE'} neighbors:`,'System Id      Interface        SNPA           State Holdtime Type IETF-NSF',...nb.map(x=>`${x.systemId.padEnd(15)}${cliName(d,resolveIf(d,x.iface)??x.iface).padEnd(17)}${x.snpa.padEnd(15)}${x.state.padEnd(6)}${String(x.holdTime).padEnd(9)}${x.level.padEnd(5)}Capable`),'',`Total neighbor count: ${nb.length}`].join('\n'));
 }
 if(line==='show isis database'){
  const db=rt?.isisDatabase?.(b,d.id)??[];
  return out([stamp,'',`IS-IS ${n.isis?.tag??'CORE'} Link-State Database:`,'LSPID                 LSP Seq Num  LSP Checksum  LSP Holdtime  ATT/P/OL',...db.map(x=>`${x.lspId.padEnd(22)}${x.seq.padEnd(13)}${x.checksum.padEnd(14)}${String(x.holdtime).padEnd(14)}${x.att}/0/0`)].join('\n'));
 }
 if(line==='show bfd session'||line==='show bfd ipv4 session'){
  const bs=rt?.bfdNeighbors?.(b,d.id)??[];
  return out([stamp,'Interface           Dest Addr           Local det time(int*mult)      State',...bs.map(x=>`${cliName(d,resolveIf(d,x.iface)??x.iface).padEnd(20)}${x.neighborIp.padEnd(20)}${`${x.detectMs}ms(${x.txMs}ms*${x.mult})`.padEnd(30)}${x.state.toUpperCase()}`)].join('\n'));
 }
 if(line==='show ospf interface'){
  if(!n.ospf)return out('% OSPF: Router process not configured');
  const oaNum=(v:unknown)=>typeof v==='number'?v:v&&typeof v==='object'&&'area' in v?Number((v as {area:number}).area):undefined;
  const oMap=(n.ospf as {ifAreas?:Record<string,number>}).ifAreas??{};
  const matchArea=(p:string)=>{const oa=oaNum(n.ifaces?.[p]?.ospfArea);if(oa!==undefined)return oa;if(oMap[p]!==undefined)return oMap[p];const ip=n.ifaces?.[p]?.ip;if(!ip)return undefined;const nw=n.ospf!.networks.find(x=>x.net===ip||(x.wildcard!=='0.0.0.0'&&(ip2n(ip)&~ip2n(x.wildcard))===ip2n(x.net)));return nw?.area;};
  const matchLo=(k:string)=>{const lb=n.loopbacks?.[k];const oa=oaNum((lb as {ospfArea?:unknown}|undefined)?.ospfArea);if(oa!==undefined)return oa;if(oMap[`Loopback${k}`]!==undefined)return oMap[`Loopback${k}`];const ip=lb?.ip;if(!ip)return undefined;return n.ospf!.networks.find(x=>x.net===ip)?.area;};
  const ifs=ports(d).filter(p=>n.ifaces?.[p]?.ip&&matchArea(p)!==undefined);
  const los=Object.keys(n.loopbacks??{}).filter(k=>n.loopbacks?.[k]?.ip&&matchLo(k)!==undefined);
  if(!ifs.length&&!los.length)return out([stamp,'% No OSPF-enabled interfaces'].join('\n'));
  return out([stamp,...ifs.map(p=>{const st=portStat(b,d,p),dis=d.disabled.includes(p),up=st.state==='up'&&!dis;return `${cliName(d,p)} is ${dis?'administratively down':up?'up':'down'}, line protocol is ${up?'up':'down'}\n  Internet Address ${n.ifaces![p]!.ip}/${mask2len(n.ifaces![p]!.mask!)}, Area ${matchArea(p)}`;}),...los.map(k=>{const lb=n.loopbacks![k];return `Loopback${k} is up, line protocol is up\n  Internet Address ${lb.ip}/${mask2len(lb.mask||'255.255.255.255')}, Area ${matchLo(k)}`;})].join('\n'));
 }
 if(line==='show arp'||line==='show ip arp'){
  const a=rt?.arp(b,d.id)??[];
  return out([stamp,'-------------------------------------------------------------------------------',`${rp.slice(3)}`,'-------------------------------------------------------------------------------','Address         Age        Hardware Addr   State      Type  Interface',...a.map(r=>`${r.ip.padEnd(16)}${r.type==='self'?'-'.padEnd(11):'00:02:11   '}${fmtMac(r.mac,'cisco').padEnd(16)}Dynamic    ARPA  ${cliName(d,resolveIf(d,r.iface)??r.iface)}`)].join('\n'));
 }
 if(line==='show lldp neighbors'||line==='show lldp'){return out([stamp,S.showLldp(b,d,false)].join('\n'));}
 if(line==='show lldp neighbors detail')return out([stamp,S.showLldp(b,d,true)].join('\n'));
 if(line==='show cdp neighbors'||line==='show cdp')return out([stamp,S.showCdp(b,d,false)].join('\n'));
 if(line==='show cdp neighbors detail')return out([stamp,S.showCdp(b,d,true)].join('\n'));
 if(/^show logging( last \d+)?$/.test(line))return out([stamp,`Syslog logging: enabled (0 messages dropped, 0 flushes, 0 overruns)`,...ports(d).filter(p=>portStat(b,d,p).state==='up'&&!d.disabled.includes(p)).slice(0,10).map(p=>`${rp}:Dec 18 08:00:01.120 UTC: ifmgr[241]: %PKT_INFRA-LINK-3-UPDOWN : Interface ${cliName(d,p)}, changed state to Up`)].join('\n'));
 if(/^show environment(?: (temperature|power|fans|leds))?$/i.test(line)){
  return out([stamp,'Location          TEMPERATURE   Value (deg C)   Crit    Major   Minor','----------------------------------------------------------------------',`${rp.slice(3).padEnd(18)}Inlet         25.4            65      55      48`,`${rp.slice(3).padEnd(18)}CPU/NP        46.0            105     95      85`,'','Power Module      Type               Status        Output (W)','-------------------------------------------------------------','0/PM0             AC/HVDC-2000W      OK            384','0/PM1             AC/HVDC-2000W      OK            380','','Fan Tray          Status        Speed (RPM)','-------------------------------------------','0/FT0             OPERATIONAL   5400'].join('\n'));
 }
 if(/^show redundancy(?: summary)?$/i.test(line)){
  const dual=String(d.modelKey??'')==='cisco-8808';
  return out([stamp,'    Active Node     Standby Node',`    -----------     ------------`,`    ${rp.slice(3).padEnd(15)} ${dual?'0/RP1/CPU0 (READY, NSR-Ready)':'N/A (Single-RP Platform)'}`].join('\n'));
 }
 if(line==='show route summary'||line==='show ip route summary'){
  const rs=(rt?rt.routes(b,d.id):S.computeRoutes(b,d));
  const cnt=(re:RegExp)=>rs.filter(r=>re.test(r.code)).length;
  return out([stamp,'Route Source                     Routes     Backup     Deleted     Memory(bytes)',`connected                        ${String(cnt(/^C$/)).padEnd(10)} 0          0           ${cnt(/^C$/)*288}`,`local                            ${String(cnt(/^L$/)).padEnd(10)} 0          0           ${cnt(/^L$/)*288}`,`static                           ${String(cnt(/^S/)).padEnd(10)} 0          0           ${cnt(/^S/)*288}`,`ospf ${String(n.ospf?.pid??1).padEnd(27)} ${String(cnt(/^O/)).padEnd(10)} 0          0           ${cnt(/^O/)*288}`,`bgp ${String(n.bgp?.asn??65000).padEnd(28)} ${String(cnt(/^B/)).padEnd(10)} 0          0           ${cnt(/^B/)*288}`,`isis ${String(n.isis?.tag??'CORE').padEnd(27)} ${String(cnt(/^i/)).padEnd(10)} 0          0           ${cnt(/^i/)*288}`,`Total                            ${rs.length}`].join('\n'));
 }
 if(line==='show ipv6 route'||line==='show route ipv6'){
  const r6=(rt as {routes6?:(b:Board,id:string)=>{code:string;prefix:string;len:number;nextHop?:string;iface:string;ad:number;metric:number}[]}|undefined)?.routes6?.(b,d.id)??[];
  return out([stamp,'IPv6 Routing Table - default',...r6.filter(r=>r.code!=='L').map(r=>r.code==='C'?`C    ${r.prefix}/${r.len} is directly connected, 01:12:04, ${cliName(d,resolveIf(d,r.iface)??r.iface)}`:`${r.code.padEnd(4)} ${r.prefix}/${r.len} [${r.ad}/${r.metric}] via ${r.nextHop}, 01:12:04`)].join('\n'));
 }
 if(/^show bgp (vpnv4|ipv6) unicast summary$|^show bgp l2vpn evpn summary$/i.test(line)){
  const bg=n.bgp;if(!bg)return out('% BGP instance "default" not configured');
  const af=/vpnv4/i.test(line)?'VPNv4 Unicast':/evpn/i.test(line)?'L2VPN EVPN':'IPv6 Unicast';
  return out([stamp,`BGP router identifier ${bg.routerId??'0.0.0.0'}, local AS number ${bg.asn}`,`Address Family: ${af}`,'Neighbor        Spk     AS MsgRcvd MsgSent   TblVer  InQ OutQ  Up/Down  St/PfxRcd',...bg.neighbors.map(nb=>`${nb.ip.padEnd(16)}0  ${String(nb.remoteAs).padStart(7)}       42       42        1    0    0 01:12:04 0`)].join('\n'));
 }
 if(line==='show ospf database'||line==='show ip ospf database'){
  if(!n.ospf)return out('% OSPF: Router process not configured');
  return out([stamp,S.ospfDatabase(b,d,rt)].join('\n'));
 }
 if(line==='show mpls ldp neighbor'||line==='show mpls ldp interface'||line==='show mpls forwarding'){
  const mp=(n as {mpls?:{ldp?:boolean;ifs?:string[]}}).mpls;
  if(line.endsWith('forwarding'))return out([stamp,'Local  Outgoing    Prefix             Outgoing     Next Hop        Bytes','Label  Label       or ID              Interface                    Switched','------ ----------- ------------------ ------------ --------------- ------------',...(mp?.ldp?['24000  Pop         10.255.255.0/24    Gi0/0/0/0    point2point     0']:[])].join('\n'));
  return out([stamp,mp?.ldp?`LDP Router-ID: ${n.ospf?.routerId??n.bgp?.routerId??'1.1.1.1'} (${(mp.ifs??[]).length} LDP interfaces active)`:'% MPLS LDP is not enabled (configure -> mpls ldp -> commit)'].join('\n'));
 }
 if(line==='show l2vpn xconnect')return out([stamp,'Legend: ST = State, UP = Up, DN = Down, AD = Admin Down','XConnect                   Segment 1                       Segment 2                ST','------------------------   -----------------------------   ----------------------   --'].join('\n'));
 if(line==='show vrf all'||line==='show ipv4 vrf all interface brief'){
  const vrfs=Object.entries((n as {vrfs?:Record<string,{rd?:string}>}).vrfs??{});
  return out([stamp,'VRF                  RD                  RT-Import          RT-Export','-------------------  ------------------  -----------------  -----------------','default              not set             -                  -',...vrfs.map(([nm,v])=>`${nm.padEnd(21)}${(v.rd??'auto').padEnd(20)}auto               auto`)].join('\n'));
 }
 if(line==='show hsrp'||line==='show vrrp'){
  const want=line.endsWith('hsrp')?'hsrp':'vrrp',fh=((n as {xrFhrp?:XrFhrp[]}).xrFhrp??[]).filter(x=>x.proto===want&&x.iface);
  return out([stamp,`Interface          Grp  Pri  Time  State    Active addr     Standby addr    Group addr`,...fh.map(x=>`${(x.iface??'-').padEnd(19)}${String(x.group??1).padEnd(5)}${String(x.priority??100).padEnd(5)}3     Active   local           unknown         ${x.vip??'0.0.0.0'}`)].join('\n'));
 }
 if(line==='show ntp status'||line==='show ntp associations'){
  const svs=n.services?.ntp?.servers??[];
  return out([stamp,svs.length?`Clock is synchronized, stratum 3, reference is ${svs[0]}\nnominal freq is 1000.0000 Hz, actual freq is 1000.0001 Hz`:'Clock is unsynchronized, stratum 16, no reference clock'].join('\n'));
 }
 if(line==='show clock')return out(`*${new Date().toTimeString().slice(0,8)}.104 UTC ${new Date().toDateString()}`);
 if(line==='show processes cpu')return out([stamp,'CPU utilization for one minute: 3%; five minutes: 3%; fifteen minutes: 2%','  PID    1Min    5Min   15Min Process','    1      0%      0%      0% kernel','  241      1%      1%      1% bgp','  318      1%      1%      0% ospf'].join('\n'));
 if(line==='show memory summary')return out([stamp,'Physical Memory: 16384M total (11920M available)',' Application Memory : 15800M (11920M available)'].join('\n'));
 if(line==='show users')return out([stamp,'   Line            User                 Service  Conns   Idle        Location','*  con0/RP0/CPU0   admin                hardware     0  00:00:00'].join('\n'));
 if(line==='show ssh')return out([stamp,`SSH Server: ${n.services?.ssh?.enabled?'v2 Enabled':'Disabled'}`].join('\n'));
 if(line==='show snmp')return out([stamp,`SNMP agent: ${(n.services?.snmp?.communities?.length??0)>0?'Enabled':'Disabled'}`].join('\n'));
 if((m=line.match(/^ping (?:ipv4 )?(\S+)$/))){if(!rt)return out('% network engine not loaded');const ip=isIp(m[1])?m[1]:rt.resolve(b,m[1]);if(!ip)return out(`% Bad hostname or protocol-address: ${m[1]}`);const r=rt.ping(b,d.id,ip,{count:5}),t=pingTally(r.events,d.id,5,r.ok);
  return out([stamp,`Type escape sequence to abort.`,`Sending 5, 100-byte ICMP Echos to ${ip}, timeout is 2 seconds:`,t.marks,`Success rate is ${t.replies*20} percent (${t.replies}/5), round-trip min/avg/max = 1/1/2 ms`].join('\n'),{events:r.events});}
 if((m=line.match(/^traceroute (?:ipv4 )?(\S+)$/))){if(!rt)return out('% network engine not loaded');const ip=isIp(m[1])?m[1]:rt.resolve(b,m[1]);if(!ip)return out(`% Bad hostname: ${m[1]}`);const r=rt.traceroute(b,d.id,ip);
  return out([stamp,`Type escape sequence to abort.`,`Tracing the route to ${ip}`,'',...hopsFrom(r.output,r.events,r).map((h,i)=>` ${String(i+1).padStart(2)}  ${h?`${h} 1 msec  1 msec  1 msec`:'*  *  *'}`)].join('\n'),{events:r.events});}
 return undefined;
}
const mKeyPkg=(d:Device)=>/^cisco-8808/.test(String(d.modelKey))?'8800-xr':/^asr9902/.test(String(d.modelKey))?'asr9k-mini-x64':'asr9k-px';

export function runIosXr(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const line0=raw.trim().replace(/\s+/g,' ');
 const xs:XrSession={...session,xrMode:(session as XrSession).xrMode??(session.mode==='config'?'config':'exec'),history:line0?[...(session.history??[]),line0].slice(-50):session.history};
 const mode=xs.xrMode!;
 const out=(output:string,board=b,next:Partial<XrSession>={},extra:Partial<CliResult>={}):CliResult=>{
  const nx={...xs,...next};nx.mode=nx.xrMode==='exec'?'exec':'config';
  return {board,session:nx as CliSession,output,...extra};
 };
 // Pipe support (`| include`, `| exclude`, `| begin`)
 const pm=line0.match(/^(.*?)\s*\|\s*(include|exclude|begin)\s+(.+)$/i);
 if(pm){
  const base=runIosXr(b,d,session,pm[1],rt);let re:RegExp;try{re=new RegExp(pm[3],'i');}catch{re=/$^/;}
  const L=base.output.split('\n'),k=pm[2].toLowerCase(),idx=L.findIndex(l=>re.test(l));
  return {...base,output:(k==='include'?L.filter(l=>re.test(l)):k==='exclude'?L.filter(l=>!re.test(l)):idx>=0?L.slice(idx):[]).join('\n')};
 }
 if(!line0)return out('');
 if(raw==='!'&&mode!=='exec')return out('',b,{xrMode:'config',xrPort:undefined,xrVrf:undefined,xrFhrpCtx:undefined});
 if(line0.startsWith('!'))return out('');
 const line=line0.replace(/^do\s+/i,'');
 if(line0==='enable')return out('');
 if(line==='help'||line==='?')return out(mode==='exec'?['Exec commands:','  configure              Enter configuration mode','  terminal length <0..512>  Set lines per screen (0 disables paging)','  show ipv4 interface brief | show interfaces | show route | show bgp summary | show ospf neighbor','  show platform | show version | show running-config | ping | traceroute'].join('\n'):['Config commands (stage in candidate until `commit`):','  hostname <name> | interface <name> | router static | router ospf <id> | router bgp <asn>','  commit                 Commit the configuration changes to running','  show commit changes diff  Show candidate diff','  abort                  Discard uncommitted changes and exit','  root                   Exit to top-level global config','  end                    Exit configuration mode'].join('\n'));

 // `show` / `ping` / `traceroute` work from exec or with `do` (and `show` works directly in XR config mode too!)
 if(/^(show|admin show|ping|traceroute)\b/i.test(line)){
  const norm=line.replace(/^sh(ow?)?\b/i,'show').replace(/\bint(erfaces?)?\b/i,w=>/^interfaces$/i.test(w)||/description|brief/.test(line)?w:'interfaces');
  const sh=xrShow(b,d,xs,norm,rt)??xrShow(b,d,xs,line.replace(/^sh(ow?)?\b/i,'show'),rt);
  if(sh)return sh;
  return out(`% Invalid input detected at '^' marker.`);
 }

 let m:RegExpMatchArray|null;
 if(mode==='exec'){
  if((m=line0.match(/^terminal length (\d+)$/i))){const n2=Number(m[1]);if(!(n2>=0&&n2<=512))return out(`% Invalid input detected at '^' marker.`);return {board:b,session:{...xs,termLen:n2},output:''};}
  if(/^(configure|conf)(?: t(?:erminal)?| exclusive)?$/i.test(line0))return out('',b,{xrMode:'config'});
  if(/^(write|write memory|copy running-config startup-config)$/i.test(line0))return out('Note: IOS XR saves active configuration on `commit` — no separate `write memory` step is required.');
  if((m=line0.match(/^install add source (\S+)(?: synchronous)?$/i))){
   const u=m[1].match(/^(tftp|ftp|http|https):\/\/([^/:]+)\/(.+)$/i);const file=u?u[3]:m[1].replace(/^.*\//,'');
   if(u){const r=fetchFile(b,rt,d,/^ftp$/i.test(u[1])?'ftp':'tftp',u[2],file);if(!r.ok)return out(`Install operation failed: ${r.err}`);}
   const cp=compatible(d,file);if(!cp.ok)return out(`Install operation failed: ${cp.why}`);
   const img=imageByFile(d,file)!;
   return out(`Install operation 1 (install add ${img.file}) completed successfully.`,patchFw(b,d.id,st=>{st.files=[...(st.files??[]).filter(f=>f.name!==img.file),{name:img.file,size:img.sizeB}];st.install={file:img.file,state:'added'};}));
  }
  if((m=line0.match(/^install activate (\S+)(?: synchronous)?$/i))){
   const img=imagesFor(d).find(x=>x.file===m![1]||x.version===m![1]||x.file.startsWith(m![1]));
   if(!img)return out(`Error: Package '${m[1]}' not found in repository (run 'install add source ...' first).`);
   return out(`Install operation 2 (install activate ${img.file}) completed successfully.`,patchFw(b,d.id,st=>{st.running=img.file;st.install={file:img.file,state:'activated'};}));
  }
  if(/^install commit$/i.test(line0))return out('Install operation 3 (install commit) completed successfully.',patchFw(b,d.id,st=>{if(st.install)st.running=st.install.file;delete st.install;}));
  if(/^(exit|quit|logout)$/i.test(line0))return out('');
  return out(`% Invalid input detected at '^' marker.`);
 }

 // ---- Configuration mode (candidate state in xs.xrCand) ----
 const ensureCand=():XrCand=>{
  if(xs.xrCand)return {net:structuredClone(xs.xrCand.net),disabled:[...xs.xrCand.disabled],...(xs.xrCand.name?{name:xs.xrCand.name}:{})};
  const net=cloneNet(d);
  const o=net.ospf as (NonNullable<NetExt['ospf']>&{ifAreas?:Record<string,number>})|undefined;
  if(o){
   const oaNum=(v:unknown)=>typeof v==='number'?v:v&&typeof v==='object'&&'area' in v?Number((v as {area:number}).area):undefined;
   const nextIfAreas:Record<string,number>={};
   const hadIfAreas=o.ifAreas!==undefined;
   for(const p of ports(d)){
    const oa=oaNum(net.ifaces?.[p]?.ospfArea)??(net.ifaces?.[p]?.ip?o.networks.find(nw=>nw.wildcard==='0.0.0.0'&&nw.net===net.ifaces![p]!.ip)?.area:undefined);
    if(oa!==undefined)nextIfAreas[p]=oa;
   }
   for(const [k,lb] of Object.entries(net.loopbacks??{})){
    const oa=oaNum((lb as {ospfArea?:unknown}).ospfArea)??(lb.ip?o.networks.find(nw=>nw.wildcard==='0.0.0.0'&&nw.net===lb.ip)?.area:undefined);
    if(oa!==undefined)nextIfAreas[`Loopback${k}`]=oa;
   }
   if(hadIfAreas||Object.keys(nextIfAreas).length>0)o.ifAreas=nextIfAreas;
  }
  return {net,disabled:[...d.disabled]};
 };
 const stage=(fn:(c:XrCand)=>string|void,next:Partial<XrSession>={}):CliResult=>{
  const c=ensureCand();c.net.ipRouting=true;c.net.saved=true;
  const err=fn(c);if(typeof err==='string'&&err.startsWith('%'))return out(err);
  return out(err??'',b,{...next,xrCand:c});
 };
 const syncXrOspf=(c:XrCand,dropIp?:string)=>{
  const o=c.net.ospf as (NonNullable<NetExt['ospf']>&{ifAreas?:Record<string,number>})|undefined;if(!o?.ifAreas)return;
  const nets:{net:string;wildcard:string;area:number}[]=[];
  const devIps=new Set<string>([...(dropIp?[dropIp]:[]),...ports(d).flatMap(p=>[d.net?.ifaces?.[p]?.ip,c.net.ifaces?.[p]?.ip]),...Object.values(d.net?.loopbacks??{}).map(l=>l.ip),...Object.values(c.net.loopbacks??{}).map(l=>l.ip)].filter((x):x is string=>Boolean(x)));
  for(const [k,ar] of Object.entries(o.ifAreas)){
   if(/^Loopback\d+$/i.test(k)){const lk=k.replace(/\D/g,'');const lb=c.net.loopbacks?.[lk] as {ip?:string;ospfArea?:{pid:number;area:number}}|undefined;if(lb){lb.ospfArea={pid:o.pid,area:ar};if(lb.ip&&!nets.some(x=>x.net===lb.ip))nets.push({net:lb.ip,wildcard:'0.0.0.0',area:ar});}}
   else{c.net.ifaces??={};const ic=(c.net.ifaces[k]??={});ic.ospfArea={pid:o.pid,area:ar};if(ic.ip&&!nets.some(x=>x.net===ic.ip))nets.push({net:ic.ip,wildcard:'0.0.0.0',area:ar});}
  }
  const kept=o.networks.filter(x=>x.wildcard!=='0.0.0.0'||!devIps.has(x.net));
  o.networks=[...kept,...nets.filter(nw=>!kept.some(k=>k.net===nw.net&&k.wildcard===nw.wildcard))];
 };
 if(line0==='abort')return out('',b,{xrMode:'exec',xrPort:undefined,xrArea:undefined,xrNbr:undefined,xrCand:undefined});
 if(line0==='root')return out('',b,{xrMode:'config',xrPort:undefined,xrArea:undefined,xrNbr:undefined});
 if(line0==='commit'||/^commit (force|best-effort|comment .+)$/i.test(line0)){
  if(!xs.xrCand)return out('% No configuration changes to commit.');
  const c=xs.xrCand;syncXrOspf(c);c.net.saved=true;
  const nb=patchDevice(b,d.id,{net:c.net,disabled:c.disabled,...(c.name?{name:c.name}:{})});
  return out('',nb,{xrCand:undefined});
 }
 if(line0==='end'){
  if(xs.xrCand)return out('Uncommitted changes found — run `commit` to apply them or `abort` to discard and exit.');
  return out('',b,{xrMode:'exec',xrPort:undefined,xrArea:undefined,xrNbr:undefined});
 }
 if(line0==='exit'){
  if(mode==='config')return out(xs.xrCand?'Uncommitted changes discarded (use `commit` before `exit` to apply them).':'',b,{xrMode:'exec',xrCand:undefined});
  if(mode==='bgp-nbr-af')return out('',b,{xrMode:'bgp-nbr'});
  if(mode==='bgp-af'||mode==='bgp-nbr')return out('',b,{xrMode:'bgp',xrNbr:undefined});
  if(mode==='ospf-if')return out('',b,{xrMode:'ospf-area',xrPort:undefined});
  if(mode==='ospf-area')return out('',b,{xrMode:'ospf',xrArea:undefined});
  if(mode==='isis-if-af')return out('',b,{xrMode:'isis-if'});
  if(mode==='isis-if')return out('',b,{xrMode:'isis',xrPort:undefined});
  if(mode==='isis-af')return out('',b,{xrMode:'isis'});
  if(mode==='static-af')return out('',b,{xrMode:'static'});
  if(mode==='vrf-af')return out('',b,{xrMode:'vrf'});
  return out('',b,{xrMode:'config',xrPort:undefined,xrVrf:undefined});
 }

 const candDev=():Device=>xs.xrCand?{...d,net:xs.xrCand.net,disabled:xs.xrCand.disabled,name:xs.xrCand.name??d.name}:d;

 if((m=line0.match(/^vrf (\S+)$/i))&&mode!=='if'){const vn=m[1];return stage(c=>{const vs=((c.net as {vrfs?:Record<string,{rd?:string}>}).vrfs??={});vs[vn]??={};},{xrMode:'vrf',xrVrf:vn});}
 if(mode==='vrf'||mode==='vrf-af'){
  if(/^address-family ipv[46] unicast$/i.test(line0))return out('',b,{xrMode:'vrf-af'});
  if((m=line0.match(/^rd (\S+)$/i))&&xs.xrVrf)return stage(c=>{const vs=((c.net as {vrfs?:Record<string,{rd?:string}>}).vrfs??={});(vs[xs.xrVrf!]??={}).rd=m![1];});
  if(/^import|^export|^route-target /i.test(line0))return out('');
 }
 if(/^mpls ldp$/i.test(line0))return stage(c=>{((c.net as {mpls?:{ldp?:boolean;ifs?:string[]}}).mpls??={}).ldp=true;},{xrMode:'mpls-ldp'});
 if(mode==='mpls-ldp'){
  if(/^router-id \S+$/i.test(line0))return out('');
  if((m=line0.match(/^interface (\S+)$/i)))return stage(c=>{const mp=((c.net as {mpls?:{ldp?:boolean;ifs?:string[]}}).mpls??={ldp:true});mp.ifs=[...new Set([...(mp.ifs??[]),m![1]])];});
 }
 if((m=line0.match(/^router (hsrp|vrrp)$/i))){const pr=m[1].toLowerCase() as 'hsrp'|'vrrp';return stage(c=>{const fh=((c.net as {xrFhrp?:XrFhrp[]}).xrFhrp??=[]);if(!fh.some(x=>x.proto===pr))fh.push({proto:pr});},{xrMode:'fhrp',xrFhrpCtx:{proto:pr}});}
 if(mode==='fhrp'&&xs.xrFhrpCtx){
  const ctx=xs.xrFhrpCtx;
  if((m=line0.match(/^interface (\S+)$/i)))return stage(c=>{const fh=((c.net as {xrFhrp?:XrFhrp[]}).xrFhrp??=[]);if(!fh.some(x=>x.proto===ctx.proto&&x.iface===m![1]))fh.push({proto:ctx.proto,iface:m![1],group:1});},{xrFhrpCtx:{...ctx,iface:m[1],group:1}});
  if(/^address-family ipv4$/i.test(line0))return out('');
  if((m=line0.match(/^(?:hsrp|vrrp) (\d+)(?: ipv4 (\S+))?$/i)))return stage(c=>{const fh=((c.net as {xrFhrp?:XrFhrp[]}).xrFhrp??=[]);const e=fh.find(x=>x.proto===ctx.proto&&x.iface===ctx.iface)??(fh.push({proto:ctx.proto,iface:ctx.iface}),fh[fh.length-1]);e.group=+m![1];if(m![2])e.vip=m![2];},{xrFhrpCtx:{...ctx,group:+m[1]}});
  if((m=line0.match(/^address (\S+)$/i)))return stage(c=>{const fh=((c.net as {xrFhrp?:XrFhrp[]}).xrFhrp??=[]);const e=fh.find(x=>x.proto===ctx.proto&&x.iface===ctx.iface);if(e)e.vip=m![1];});
  if((m=line0.match(/^priority (\d+)$/i)))return stage(c=>{const fh=((c.net as {xrFhrp?:XrFhrp[]}).xrFhrp??=[]);const e=fh.find(x=>x.proto===ctx.proto&&x.iface===ctx.iface);if(e)e.priority=+m![1];});
  if(/^preempt$/i.test(line0))return stage(c=>{const fh=((c.net as {xrFhrp?:XrFhrp[]}).xrFhrp??=[]);const e=fh.find(x=>x.proto===ctx.proto&&x.iface===ctx.iface);if(e)e.preempt=true;});
 }
 if(/^(lldp|cdp)$/i.test(line0))return out('');

 // Top-level config statements allowed from any submode in IOS XR (implicit context switch, just like real XR!)
 if((m=line0.match(/^hostname (\S+)$/i)))return stage(c=>{c.name=m![1];},{xrMode:'config'});
 if((m=line0.match(/^domain name (\S+)$/i)))return stage(c=>{c.net.domain=m![1];});
 if((m=line0.match(/^domain name-server (\S+)$/i)))return stage(c=>{c.net.nameServers=[...new Set([...(c.net.nameServers??[]),m![1]])];});
 if((m=line0.match(/^logging (\S+)$/i))&&isIp(m[1]))return stage(c=>{const sv=(c.net.services??={});sv.syslog={...sv.syslog,hosts:[...new Set([...(sv.syslog?.hosts??[]),m![1]])]};});
 if((m=line0.match(/^ntp server (\S+)$/i))||(m=line0.match(/^server (\S+)$/i))&&mode==='config')return stage(c=>{const sv=(c.net.services??={});sv.ntp={...sv.ntp,servers:[...new Set([...(sv.ntp?.servers??[]),m![1]])]};});
 if(line0==='ntp')return out('');
 if((m=line0.match(/^snmp-server community (\S+)(?: (RO|RW))?$/i)))return stage(c=>{const sv=(c.net.services??={});sv.snmp={...(sv.snmp??{communities:[]}),communities:[...(sv.snmp?.communities??[]).filter(x=>x.name!==m![1]),{name:m![1],mode:(m![2]??'RO').toLowerCase() as 'ro'|'rw'}]};});
 if(/^ssh server( v2)?$/i.test(line0))return stage(c=>{(c.net.services??={}).ssh={enabled:true,version:2};});
 if((m=line0.match(/^username (\S+) group (\S+)$/i)))return stage(c=>{if(!(c.net.users??[]).some(u=>u.name===m![1]))c.net.users=[...(c.net.users??[]),{name:m![1],privilege:15,secret:'xr-admin'}];});
 if((m=line0.match(/^username (\S+)(?: secret (?:\d+ )?(\S+)| password (?:\d+ )?(\S+))?$/i)))return stage(c=>{c.net.users=[...(c.net.users??[]).filter(u=>u.name!==m![1]),{name:m![1],privilege:15,secret:m![2]??m![3]??'xr-admin'}];});
 if(/^group root-lr$/i.test(line0)||/^secret (?:\d+ )?\S+$/i.test(line0))return out('');

 // `router static`
 if(/^router static$/i.test(line0))return out('',b,{xrMode:'static'});
 if(/^no router ospf(?:\s+\S+)?$/i.test(line0))return stage(c=>{delete c.net.ospf;for(const ic of Object.values(c.net.ifaces??{}))delete ic.ospfArea;for(const lb of Object.values(c.net.loopbacks??{}))delete (lb as {ospfArea?:unknown}).ospfArea;});
 if(/^router ospf (\S+)$/i.test(line0)){const pid=Number(line0.split(' ')[2])||1;return stage(c=>{c.net.ospf??={pid,networks:[]};},{xrMode:'ospf'});}
 if((m=line0.match(/^router isis (\S+)$/i))){const tag=m[1];return stage(c=>{c.net.isis={...(c.net.isis??{}),tag};},{xrMode:'isis'});}
 if((m=line0.match(/^router bgp (\d+)$/i))){const asn=+m[1];return stage(c=>{c.net.bgp??={asn,neighbors:[],networks:[]};c.net.bgp.asn=asn;},{xrMode:'bgp'});}

 // `no interface ...` & `interface ...` (in global config, if, or ospf-area!)
 if((m=line0.match(/^no interface (\S+(?: \d\S*)?)$/i))){
  const rawIf=m[1].replace(/\s+/g,'');
  if(mode==='ospf-area'||mode==='ospf-if'){
   const p=resolveIf(candDev(),rawIf);
   if(!p&&!/^Loopback\d+$/i.test(rawIf))return out(`% Invalid interface ${rawIf}`);
   const key=p??`Loopback${rawIf.replace(/\D/g,'')}`;
   return stage(c=>{
    const o=c.net.ospf as (NonNullable<NetExt['ospf']>&{ifAreas?:Record<string,number>})|undefined;
    if(o?.ifAreas)delete o.ifAreas[key];
    if(p&&c.net.ifaces?.[p])delete c.net.ifaces[p].ospfArea;
    if(/^Loopback\d+$/i.test(key)){const lk=key.replace(/\D/g,'');if(c.net.loopbacks?.[lk])delete (c.net.loopbacks[lk] as {ospfArea?:unknown}).ospfArea;}
    syncXrOspf(c);
   });
  }
  if(/^Loopback\d+$/i.test(rawIf)){const k=rawIf.replace(/\D/g,'');return stage(c=>{const oldIp=c.net.loopbacks?.[k]?.ip;delete c.net.loopbacks?.[k];const o=c.net.ospf as {ifAreas?:Record<string,number>}|undefined;if(o?.ifAreas)delete o.ifAreas[`Loopback${k}`];syncXrOspf(c,oldIp);});}
 }
 if((m=line0.match(/^interface (\S+(?: \d\S*)?)$/i))){
  const rawIf=m[1].replace(/\s+/g,'');
  if(mode==='ospf-area'||mode==='ospf-if'){
   const p=resolveIf(candDev(),rawIf);
   if(!p&&!/^Loopback\d+$/i.test(rawIf))return out(`% Invalid interface ${rawIf}`);
   const key=p??`Loopback${rawIf.replace(/\D/g,'')}`;
   return stage(c=>{
    const o=(c.net.ospf??={pid:1,networks:[]}) as NonNullable<NetExt['ospf']>&{ifAreas?:Record<string,number>};
    (o.ifAreas??={})[key]=xs.xrArea??0;syncXrOspf(c);
   },{xrMode:'ospf-if',xrPort:key});
  }
  if(mode==='isis'||mode==='isis-af'||mode==='isis-if'||mode==='isis-if-af'){
   const p=resolveIf(candDev(),rawIf);
   if(!p&&!/^Loopback\d+$/i.test(rawIf))return out(`% Invalid interface ${rawIf}`);
   const key=p??`Loopback${rawIf.replace(/\D/g,'')}`;
   return stage(c=>{
    if(p){(c.net.ifaces??={})[p]??={};c.net.ifaces[p].isis={...(c.net.ifaces[p].isis??{}),tag:c.net.isis?.tag??'CORE'};}
   },{xrMode:'isis-if',xrPort:key});
  }
  if(/^Loopback\d+$/i.test(rawIf)){const k=rawIf.replace(/\D/g,'');return stage(c=>{(c.net.loopbacks??={})[k]??={ip:'',mask:''};},{xrMode:'if',xrPort:`Loopback${k}`});}
  if(/^MgmtEth/i.test(rawIf))return out('',b,{xrMode:'if',xrPort:'Mgmt0'});
  const sm=rawIf.match(/^(.+)\.(\d+)$/);
  if(sm){const p=resolveIf(candDev(),sm[1]);if(!p)return out(`% Invalid interface ${rawIf}`);return out('',b,{xrMode:'if',xrPort:`${p}.${sm[2]}`});}
  const p=resolveIf(candDev(),rawIf);if(!p)return out(`% Invalid interface ${rawIf} (available: ${ports(d).slice(0,4).map(q=>cliName(d,q)).join(', ')})`);
  return out('',b,{xrMode:'if',xrPort:p});
 }

 if(mode==='if'&&xs.xrPort){
  const kp=xs.xrPort;
  if(kp==='Mgmt0'){
   if((m=line0.match(/^(?:ipv4|ip) address (\S+)(?: (\S+))?$/i))){const pc=m[2]?{ip:m[1],mask:m[2]}:parseCidr(m[1]);if(!pc||!isIp(pc.ip)||!isMask(pc.mask))return out('% Bad IPv4 address');return stage(c=>{const mg=((c.net as {mgmt?:{ip?:string;mask?:string;shutdown?:boolean}}).mgmt??={});mg.ip=pc.ip;mg.mask=pc.mask;});}
   if(/^no (?:ipv4|ip) address$/i.test(line0))return stage(c=>{const mg=(c.net as {mgmt?:{ip?:string;mask?:string}}).mgmt;if(mg){delete mg.ip;delete mg.mask;}});
   if((m=line0.match(/^(no )?description(?: (.+))?$/i)))return stage(c=>{const mg=((c.net as {mgmt?:{description?:string}}).mgmt??={});if(m![1])delete mg.description;else mg.description=m![2];});
   if(/^(no )?shutdown$/i.test(line0))return stage(c=>{const down=!line0.toLowerCase().startsWith('no ');const mg=((c.net as {mgmt?:{shutdown?:boolean}}).mgmt??={});if(down)mg.shutdown=true;else delete mg.shutdown;c.disabled=c.disabled.filter(x=>x!=='Mgmt0');});
   return out('');
  }
  if(/^Loopback\d+$/i.test(kp)){
   const k=kp.replace(/\D/g,'');
   if((m=line0.match(/^(?:ipv4|ip) address (\S+)(?: (\S+))?$/i))){const pc=m[2]?{ip:m[1],mask:m[2]}:parseCidr(m[1]);if(!pc||!isIp(pc.ip)||!isMask(pc.mask))return out('% Bad IPv4 address');return stage(c=>{const oldIp=c.net.loopbacks?.[k]?.ip;(c.net.loopbacks??={})[k]={...(c.net.loopbacks?.[k]??{}),ip:pc.ip,mask:pc.mask};syncXrOspf(c,oldIp);});}
   if(/^no (?:ipv4|ip) address$/i.test(line0))return stage(c=>{if(c.net.loopbacks?.[k]){const oldIp=c.net.loopbacks[k].ip;c.net.loopbacks[k].ip='';c.net.loopbacks[k].mask='';syncXrOspf(c,oldIp);}});
   if((m=line0.match(/^(no )?description(?: (.+))?$/i)))return stage(c=>{const lb=((c.net.loopbacks??={})[k]??={ip:'',mask:''});if(m![1])delete lb.description;else lb.description=m![2];});
   if(/^(no )?shutdown$/i.test(line0))return stage(c=>{const lb=((c.net.loopbacks??={})[k]??={ip:'',mask:''});if(/^shutdown$/i.test(line0))lb.shutdown=true;else delete lb.shutdown;});
   return out('');
  }
  if(kp.includes('.')){
   const [p,sk]=kp.split('.');
   if((m=line0.match(/^encapsulation dot1q (\d+)$/i)))return stage(c=>{const ic=(c.net.ifaces??={})[p]??={};(ic.sub??={})[sk]={...(ic.sub?.[sk]??{ip:'',mask:''}),vlan:+m![1]};});
   if((m=line0.match(/^(?:ipv4|ip) address (\S+)(?: (\S+))?$/i))){const pc=m[2]?{ip:m[1],mask:m[2]}:parseCidr(m[1]);if(!pc||!isIp(pc.ip)||!isMask(pc.mask))return out('% Bad IPv4 address');return stage(c=>{const ic=(c.net.ifaces??={})[p]??={};(ic.sub??={})[sk]={...(ic.sub?.[sk]??{vlan:+sk}),ip:pc.ip,mask:pc.mask};});}
   return out('');
  }
  if((m=line0.match(/^(no )?description(?: (.+))?$/i)))return stage(c=>{const ic=((c.net.ifaces??={})[kp]??={});if(m![1])delete ic.description;else ic.description=m![2];});
  if((m=line0.match(/^vrf (\S+)$/i)))return stage(c=>{const ic=((c.net.ifaces??={})[kp]??={}) as {vrf?:string};ic.vrf=m![1];});
  if(/^no vrf(?:\s+\S+)?$/i.test(line0))return stage(c=>{const ic=(c.net.ifaces??{})[kp] as {vrf?:string}|undefined;if(ic)delete ic.vrf;});
  if((m=line0.match(/^mtu (\d+)$/i)))return stage(c=>{((c.net.ifaces??={})[kp]??={}).mtu=+m![1];});
  if((m=line0.match(/^(?:ipv4|ip) address (\S+)(?: (\S+))?$/i))){
   const pc=m[2]?{ip:m[1],mask:m[2]}:parseCidr(m[1]);if(!pc||!isIp(pc.ip)||!isMask(pc.mask))return out('% Bad IPv4 address');
   return stage(c=>{const oldIp=c.net.ifaces?.[kp]?.ip;(c.net.ifaces??={})[kp]={...(c.net.ifaces?.[kp]??{}),ip:pc.ip,mask:pc.mask,routed:true};syncXrOspf(c,oldIp);});
  }
  if((m=line0.match(/^no (?:ipv4|ip) address$/i)))return stage(c=>{if(c.net.ifaces?.[kp]){const oldIp=c.net.ifaces[kp].ip;delete c.net.ifaces[kp].ip;delete c.net.ifaces[kp].mask;syncXrOspf(c,oldIp);}});
  if((m=line0.match(/^ipv6 address (\S+\/\d+)$/i))){const [addr,l]=m[1].split('/');return stage(c=>{const ic=(c.net.ifaces??={})[kp]??={};ic.ipv6={...(ic.ipv6??{}),addresses:[...(ic.ipv6?.addresses??[]).filter(a=>a.addr!==addr),{addr,len:+l}]};c.net.ipv6Routing=true;});}
  if(/^shutdown$/i.test(line0))return stage(c=>{if(!c.disabled.includes(kp))c.disabled.push(kp);});
  if(/^no shutdown$/i.test(line0))return stage(c=>{c.disabled=c.disabled.filter(x=>x!==kp);});
 }

 if(mode==='static'||mode==='static-af'){
  if(/^address-family ipv4 unicast$/i.test(line0))return out('',b,{xrMode:'static-af'});
  if((m=line0.match(/^(no )?(\d+\.\d+\.\d+\.\d+\/\d+) (\S+)(?: (\d+))?$/))){
   const neg=Boolean(m[1]),pc=parseCidr(m[2]),nh=m[3],ad=m[4]?+m[4]:undefined;
   if(!pc||!isIp(nh))return out('% Invalid prefix or next-hop');
   return stage(c=>{const pfx=netOf(pc.ip,pc.mask);c.net.routes=(c.net.routes??[]).filter(r=>!(r.prefix===pfx&&r.mask===pc.mask&&r.nextHop===nh));if(!neg)c.net.routes.push({prefix:pfx,mask:pc.mask,nextHop:nh,...(ad?{ad}:{})});});
  }
 }

 if(mode==='ospf'||mode==='ospf-area'||mode==='ospf-if'){
  if((m=line0.match(/^router-id (\S+)$/i))){if(!isIp(m[1]))return out('% Invalid router-id');return stage(c=>{c.net.ospf!.routerId=m![1];});}
  if(/^no router-id(?:\s+\S+)?$/i.test(line0))return stage(c=>{delete c.net.ospf!.routerId;});
  if((m=line0.match(/^area (\S+)$/i))){const ar=isIp(m[1])?ip2n(m[1]):+m[1];return out('',b,{xrMode:'ospf-area',xrArea:ar});}
  if(/^bfd minimum-interval (\d+)$/i.test(line0)){const tx=+line0.split(/\s+/)[2];return stage(c=>{c.net.ospf!.bfd=true;if(xs.xrPort&&c.net.ifaces?.[xs.xrPort]){c.net.ifaces[xs.xrPort].bfd=true;c.net.ifaces[xs.xrPort].bfdTimers={tx,rx:tx,mult:3};}});}
  if(/^bfd fast-detect$/i.test(line0))return stage(c=>{c.net.ospf!.bfd=true;if(xs.xrPort&&c.net.ifaces?.[xs.xrPort])c.net.ifaces[xs.xrPort].bfd=true;});
  if(/^passive( enable)?$/i.test(line0)&&xs.xrPort)return stage(c=>{c.net.ospf!.passive=[...new Set([...(c.net.ospf!.passive??[]),xs.xrPort!])];});
  if(/^passive disable$/i.test(line0)&&xs.xrPort)return stage(c=>{c.net.ospf!.passive=(c.net.ospf!.passive??[]).filter(x=>x!==xs.xrPort);});
 }
 if(mode==='isis'||mode==='isis-af'||mode==='isis-if'||mode==='isis-if-af'){
  if((m=line0.match(/^net (\S+)$/i)))return stage(c=>{(c.net.isis??={}).net=m![1].toLowerCase();});
  if((m=line0.match(/^is-type (level-1|level-2-only|level-1-2)$/i)))return stage(c=>{(c.net.isis??={}).isType=m![1].toLowerCase() as 'level-1'|'level-2-only'|'level-1-2';});
  if(/^address-family ipv4 unicast$/i.test(line0))return out('',b,{xrMode:mode==='isis-if'||mode==='isis-if-af'?'isis-if-af':'isis-af'});
  if((m=line0.match(/^metric-style (wide|narrow)$/i)))return stage(c=>{(c.net.isis??={}).metricStyle=m![1].toLowerCase() as 'wide'|'narrow';});
  if(/^point-to-point$/i.test(line0)&&xs.xrPort&&!xs.xrPort.startsWith('Loopback'))return stage(c=>{const ic=(c.net.ifaces??={})[xs.xrPort!]??={};ic.isis={...(ic.isis??{}),network:'point-to-point'};});
  if(/^passive$/i.test(line0)&&xs.xrPort&&!xs.xrPort.startsWith('Loopback'))return stage(c=>{const ic=(c.net.ifaces??={})[xs.xrPort!]??={};ic.isis={...(ic.isis??{}),passive:true};});
  if((m=line0.match(/^metric (\d+)$/i))&&xs.xrPort&&!xs.xrPort.startsWith('Loopback'))return stage(c=>{const ic=(c.net.ifaces??={})[xs.xrPort!]??={};ic.isis={...(ic.isis??{}),metric:+m![1]};});
  if(/^bfd fast-detect ipv4$/i.test(line0)||/^bfd minimum-interval (\d+)$/i.test(line0))return stage(c=>{(c.net.isis??={}).bfd=true;if(xs.xrPort&&!xs.xrPort.startsWith('Loopback')){const ic=(c.net.ifaces??={})[xs.xrPort!]??={};ic.bfd=true;}});
 }

 if(mode==='bgp'||mode==='bgp-af'||mode==='bgp-nbr'||mode==='bgp-nbr-af'){
  if((m=line0.match(/^bgp router-id (\S+)$/i))){if(!isIp(m[1]))return out('% Invalid router-id');return stage(c=>{c.net.bgp!.routerId=m![1];});}
  if(/^address-family ipv4 unicast$/i.test(line0))return out('',b,{xrMode:mode==='bgp-nbr'||mode==='bgp-nbr-af'?'bgp-nbr-af':'bgp-af'});
  if((m=line0.match(/^neighbor (\S+)$/i))&&isIp(m[1]))return stage(c=>{if(!c.net.bgp!.neighbors.some(x=>x.ip===m![1]))c.net.bgp!.neighbors.push({ip:m![1],remoteAs:65000});},{xrMode:'bgp-nbr',xrNbr:m[1]});
  if((m=line0.match(/^no neighbor (\S+)$/i)))return stage(c=>{c.net.bgp!.neighbors=c.net.bgp!.neighbors.filter(x=>x.ip!==m![1]);},{xrMode:'bgp',xrNbr:undefined});
  if((m=line0.match(/^remote-as (\d+)$/i))&&xs.xrNbr)return stage(c=>{const nb=c.net.bgp!.neighbors.find(x=>x.ip===xs.xrNbr);if(nb)nb.remoteAs=+m![1];});
  if((m=line0.match(/^network (\S+)$/i))){const pc=parseCidr(m[1]);if(!pc)return out('% Invalid prefix');return stage(c=>{const pfx=netOf(pc.ip,pc.mask);c.net.bgp!.networks=[...c.net.bgp!.networks.filter(x=>!(x.prefix===pfx&&x.mask===pc.mask)),{prefix:pfx,mask:pc.mask}];});}
  if(/^(route-policy \S+ (in|out)|ebgp-multihop.*|update-source \S+|description .+|maximum-paths .*|redistribute (connected|static))$/i.test(line0))return out('');
 }

 return out(`% Invalid input detected at '^' marker.`);
}
