/* SONiC (Software for Open Networking in the Cloud — Linux Foundation) for OCP open switches:
   Edgecore Wedge 100BF-32X / AS7712-32X, Wedge 400, Celestica Wedge 400C, Minipack (AS8000),
   Minipack2, Minipack3 (64×800G OSFP) and OMP800 / Backpack.
   Operational commands use `show …` (`show interfaces status`, `show ip route`, `show ip bgp summary`,
   `show interfaces transceiver eeprom`, `show lldp table`, `show vlan brief`, `show platform summary`);
   configuration uses `[sudo] config …` (persistent on `sudo config save -y`) plus FRRouting `vtysh`
   (interactive `vtysh` mode or `vtysh -c "…"`). */
import {liveCounters} from './physical.ts';
import {ports as rawPorts,portMedium,type Board,type Device,type PortProfile} from '../board.ts';
import {portOptic,deviceOnline} from '../hardware.ts';
import {QSFP_OPTICS} from '../optics.ts';
import {portStat,fmtMac,macFor,hash} from '../portTelemetry.ts';
import {physicalPortForSlot} from '../physicalPorts.ts';
import type {NetRuntime} from '../net/types.ts';
import {cliName,resolveIf,extOf,cloneNet,patchDevice,hostLabel,mask2len,len2mask,parseCidr,netOf,isIp,ip2n,serialOf,pidOf,hopsFrom,pingTally,orderedPorts as ports,lanePorts,type NetExt,type IfExt} from './common.ts';
import {runningImage,imagesFor,fwState,imageByFile,compatible,patchFw} from './firmware.ts';
import {fetchFile} from './fwcli.ts';
import {bootLog} from './boot.ts';
import * as S from './show.ts';
import {portTraffic} from '../net/trafficStore.ts';
import type {CliSession,CliResult} from './ios.ts';

type VtyState={mode:'exec'|'config'|'if'|'bgp'|'bgp-af'|'ospf';port?:string;asn?:number};
type SonicSession=CliSession&{vty?:VtyState};

export function sonicPrompt(d:Device,s:CliSession):string{
 const v=(s as SonicSession).vty,h=hostLabel(d);
 if(v){
  if(v.mode==='exec')return `${h}#`;
  if(v.mode==='if')return `${h}(config-if)#`;
  if(v.mode==='bgp')return `${h}(config-router)#`;
  if(v.mode==='bgp-af')return `${h}(config-router-af)#`;
  if(v.mode==='ospf')return `${h}(config-router)#`;
  return `${h}(config)#`;
 }
 return `admin@${h.toLowerCase()}:~$`;
}

const table=(head:string[],rows:string[][])=>{
 const w=head.map((h,i)=>Math.max(h.length,...rows.map(r=>(r[i]??'').length)));
 const f=(r:string[])=>r.map((c,i)=>(c??'').padEnd(w[i])).join('  ');
 return [f(head),w.map(x=>'-'.repeat(x)).join('  '),...rows.map(f)].join('\n');
};

function hwPlatform(d:Device):{platform:string;hwsku:string;asic:'broadcom'|'cisco-8000';oem:string;portsCount:number}{
 const m=String(d.modelKey??'').toLowerCase();
 if(m==='wedge400c')return {platform:'x86_64-cel_wedge400c-r0',hwsku:'Celestica-Wedge400C-48',asic:'cisco-8000',oem:'Celestica',portsCount:48};
 if(m==='wedge400')return {platform:'x86_64-accton_wedge400_48x-r0',hwsku:'Accton-Wedge400-48X',asic:'broadcom',oem:'Edgecore (Accton)',portsCount:48};
 if(m==='minipack')return {platform:'x86_64-accton_minipack-r0',hwsku:'Accton-Minipack-AS8000',asic:'broadcom',oem:'Edgecore (Accton)',portsCount:128};
 if(m==='minipack2')return {platform:'x86_64-cel_minipack2-r0',hwsku:'Celestica-Minipack2-128Q56',asic:'broadcom',oem:'Celestica',portsCount:128};
 if(m==='minipack3')return {platform:'x86_64-cel_minipack3-r0',hwsku:'Celestica-Minipack3-64O',asic:'broadcom',oem:'Celestica',portsCount:64};
 if(m==='backpack')return {platform:'x86_64-accton_omp800-r0',hwsku:'Accton-OMP800-128Q',asic:'broadcom',oem:'Edgecore (Accton)',portsCount:128};
 return {platform:'x86_64-accton_wedge100bf_32x-r0',hwsku:'Accton-AS7712-32X',asic:'broadcom',oem:'Edgecore (Accton)',portsCount:32};
}

function opticSummary(d:Device,p:string):{type:string;speedG:number;lanes:number;fec:string;dom:boolean;present:boolean;pn:string;vendor:string}{
 const conn=String(physicalPortForSlot(d,p)?.connector??'QSFP28');
 const maxLanes=/OSFP|QSFP-DD/.test(conn)?8:/QSFP/.test(conn)?4:1;
 const defaultG=conn==='OSFP'?800:conn==='QSFP-DD'?400:conn==='QSFP56'?200:conn==='QSFP28'?100:conn==='SFP28'?25:10;
 const o=String(portMedium(d,p)==='fiber'?portOptic(d,p):'DAC');
 if(o==='empty')return {type:'N/A',speedG:defaultG,lanes:maxLanes,fec:'N/A',dom:false,present:false,pn:'N/A',vendor:'N/A'};
 const q=(QSFP_OPTICS as Record<string,{rate:number;cls:string;dom:boolean;short:string}>)[o];
 if(q){const cu=!q.dom||/DAC/.test(o);return {type:`${q.cls} (${q.short})`,speedG:q.rate,lanes:maxLanes,fec:q.rate>=100?'rs':'none',dom:q.dom&&!cu,present:true,pn:`${q.cls}-${q.rate}G-${o.replace(/-\d+$/,'')}`,vendor:cu?'AMPHENOL':'INNOLIGHT'};}
 if(o==='DAC')return {type:`${conn} Copper DAC`,speedG:defaultG,lanes:maxLanes,fec:defaultG>=100?'rs':'none',dom:false,present:true,pn:`DAC-${defaultG}G-1M`,vendor:'AMPHENOL'};
 return {type:`${conn} ${o}`,speedG:defaultG,lanes:maxLanes,fec:defaultG>=25?'rs':'none',dom:true,present:true,pn:`OPT-${defaultG}G-${o}`,vendor:'FINISAR'};
}

function lanesFor(nm:string,lanes:number):string{
 const n=Number(nm.match(/^Ethernet(\d+)/)?.[1]??0);
 return Array.from({length:lanes},(_,i)=>String(n+i)).join(',');
}
function aliasFor(d:Device,p:string):string{
 const idx=Math.max(0,rawPorts(d).indexOf(p.split('/')[0]));
 const sub=p.includes('/')?(['a','b','c','d','e','f','g','h'][Number(p.split('/')[1])-1]??'a'):'';
 return `etp${idx+1}${sub}`;
}

const slotOf=(d:Device,k?:string)=>{
 if(!k)return undefined;
 if(ports(d).includes(k))return k;
 const r=resolveIf(d,k);if(r)return r;
 const em=k.match(/^etp(\d+)$/i);if(em){const s=rawPorts(d)[Number(em[1])-1];if(s)return s;}
 return undefined;
};
const ifn=(d:Device,k?:string)=>{const p=slotOf(d,k);return p?cliName(d,p):k??'';};
function routeGroups(b:Board,d:Device,rt?:NetRuntime){
 const rs=(rt?rt.routes(b,d.id):S.computeRoutes(b,d)).filter(r=>r.code!=='L');
 const g=new Map<string,typeof rs>();
 for(const r of rs){const k=`${r.prefix}/${mask2len(r.mask)}`;g.set(k,[...(g.get(k)??[]),r]);}
 return g;
}
function peerDev(b:Board,ip:string){return b.devices.find(x=>Object.values(x.net?.ifaces??{}).some(i=>i.ip===ip)||Object.values(x.net?.loopbacks??{}).some(i=>i.ip===ip)||Object.values(x.net?.svis??{}).some(i=>i.ip===ip));}
function bgpPeers(b:Board,d:Device,rt?:NetRuntime){
 const bg=extOf(d).bgp;if(!bg)return [];const rs=rt?.routes(b,d.id)??[];const arp=rt?.arp(b,d.id)??[];
 return bg.neighbors.map(nb=>{
  const pd=peerDev(b,nb.ip),alive=!pd||deviceOnline(pd);
  const est=alive&&(arp.some(a=>a.ip===nb.ip)||rs.some(r=>r.nextHop===nb.ip)||rs.some(r=>r.code==='C'&&ip2n(nb.ip)>=ip2n(r.prefix)&&ip2n(nb.ip)<ip2n(r.prefix)+2**(32-mask2len(r.mask))));
  const rcv=rs.filter(r=>r.code==='B'&&r.nextHop===nb.ip).length;
  return {...nb,est:Boolean(est),rcv:est?rcv:0,rid:pd?.net?.bgp?.routerId??pd?.net?.ospf?.routerId??'0.0.0.0'};
 });
}

/** SONiC `config_db.json` summary (`show runningconfiguration all` and config exports). */
export function sonicRunning(d:Device):string{
 const n=extOf(d),hw=hwPlatform(d);
 const PORT:Record<string,Record<string,unknown>>={},INTERFACE:Record<string,Record<string,unknown>>={},VLAN:Record<string,unknown>={},VLAN_MEMBER:Record<string,unknown>={},VLAN_INTERFACE:Record<string,unknown>={},LOOPBACK_INTERFACE:Record<string,unknown>={},BGP_NEIGHBOR:Record<string,unknown>={},STATIC_ROUTE:Record<string,unknown>={};
 for(const p of lanePorts(d).filter(x=>x!=='Mgmt0'&&!/^Sk\d/.test(x))){
  const head=p.split('/')[0],bo=(n as {breakout?:Record<string,{legs:number;speed?:string|number}>}).breakout?.[head],boG=bo?.speed?((v=>v>1000?v/1000:v)(parseFloat(String(bo.speed)))):undefined;
  const nm=cliName(d,p),oi=opticSummary(d,head),c=n.ifaces?.[p] as (NonNullable<NetExt['ifaces']>[string]&IfExt)|undefined;
  const lanes=bo?Math.max(1,Math.floor(oi.lanes/Math.max(1,bo.legs))):oi.lanes;
  const sp=c?.speed&&c.speed!=='auto'?Number(c.speed):(boG??oi.speedG/Math.max(1,bo?.legs??1))*1000;
  PORT[nm]={admin_status:d.disabled.includes(p)?'down':'up',alias:aliasFor(d,p),lanes:lanesFor(nm,lanes),mtu:String(c?.mtu??9100),speed:String(sp),...(c?.fec?{fec:c.fec}:oi.fec!=='N/A'?{fec:oi.fec}:{}),...(c?.description?{description:c.description}:{})};
  if(c?.ip&&c.mask){INTERFACE[nm]={};INTERFACE[`${nm}|${c.ip}/${mask2len(c.mask)}`]={};}
  const pf=d.portProfiles?.[p];
  if(pf?.mode==='access'){VLAN[`Vlan${pf.vlan}`]={vlanid:String(pf.vlan)};VLAN_MEMBER[`Vlan${pf.vlan}|${nm}`]={tagging_mode:'untagged'};}
  else if(pf?.mode==='trunk'){for(const v of pf.allowed){VLAN[`Vlan${v}`]={vlanid:String(v)};VLAN_MEMBER[`Vlan${v}|${nm}`]={tagging_mode:c?.nativeVlan===v?'untagged':'tagged'};}}
 }
 for(const [v,nm] of Object.entries(n.vlans??{}))VLAN[`Vlan${v}`]={vlanid:v,description:nm};
 for(const [v,s] of Object.entries(n.svis??{})){VLAN[`Vlan${v}`]??={vlanid:v};if(s.ip&&s.mask){VLAN_INTERFACE[`Vlan${v}`]={};VLAN_INTERFACE[`Vlan${v}|${s.ip}/${mask2len(s.mask)}`]={};}}
 for(const [k,l] of Object.entries(n.loopbacks??{}))if(l.ip&&l.mask){LOOPBACK_INTERFACE[`Loopback${k}`]={};LOOPBACK_INTERFACE[`Loopback${k}|${l.ip}/${mask2len(l.mask)}`]={};}
 if(n.bgp)for(const nb of n.bgp.neighbors)BGP_NEIGHBOR[nb.ip]={asn:String(nb.remoteAs),admin_status:'up',rrclient:0};
 for(const r of n.routes??[])STATIC_ROUTE[`${r.prefix}/${mask2len(r.mask)}`]={nexthop:r.nextHop};
 const db:Record<string,unknown>={
  DEVICE_METADATA:{localhost:{hostname:hostLabel(d),hwsku:hw.hwsku,platform:hw.platform,mac:fmtMac(macFor(d.id,'')),bgp_asn:n.bgp?String(n.bgp.asn):undefined,type:'LeafRouter'}},
  PORT,
  ...(Object.keys(VLAN).length?{VLAN}:{}),
  ...(Object.keys(VLAN_MEMBER).length?{VLAN_MEMBER}:{}),
  ...(Object.keys(VLAN_INTERFACE).length?{VLAN_INTERFACE}:{}),
  ...(Object.keys(INTERFACE).length?{INTERFACE}:{}),
  ...(Object.keys(LOOPBACK_INTERFACE).length?{LOOPBACK_INTERFACE}:{}),
  ...(Object.keys(BGP_NEIGHBOR).length?{BGP_NEIGHBOR}:{}),
  ...(Object.keys(STATIC_ROUTE).length?{STATIC_ROUTE}:{}),
  ...(n.isis?{ISIS:{[n.isis.tag??'1']:{net:n.isis.net,is_type:n.isis.isType??'level-1-2',metric_style:n.isis.metricStyle??'wide',interfaces:Object.fromEntries(ports(d).filter(p=>n.ifaces?.[p]?.isis).map(p=>[cliName(d,p),{network:n.ifaces![p].isis!.network??'broadcast',passive:Boolean(n.ifaces![p].isis!.passive)}]))}}}:{}),
  ...(Object.keys((n as {vrfs?:Record<string,unknown>}).vrfs??{}).length?{VRF:Object.fromEntries(Object.keys((n as {vrfs?:Record<string,unknown>}).vrfs??{}).map(v=>[v,{}]))}:{}),
  ...(Object.keys(n.acls??{}).length?{ACL_TABLE:Object.fromEntries(Object.keys(n.acls??{}).map(a=>[a,{type:'L3',stage:'ingress'}]))}:{}),
  ...(n.sflow?.enabled?{SFLOW:{global:{admin_state:'up'},collectors:(n.sflow.destinations??[]).map(x=>`${x.ip}:${x.port??6343}`)}}:{}),
 };
 return JSON.stringify(db,null,2);
}

function runSonicShow(b:Board,d:Device,line:string,rt?:NetRuntime):string|undefined{
 const n=extOf(d),hw=hwPlatform(d),fw=runningImage(d);
 let m:RegExpMatchArray|null;
 if(line==='show version'){
  const ver=fw?.version??'SONiC.202405.10';
  return [
   `SONiC Software Version: ${ver.startsWith('SONiC.')?ver:`SONiC.${ver}`}`,
   'SONiC OS Version: 12',
   'Distribution: Debian 12.6',
   'Kernel: 6.1.0-22-2-amd64',
   `Build commit: 9f4c21e8a`,
   `Build date: ${fw?.compiled??'2024-11-15'}T08:15:00Z`,
   'Built by: sonicbld@sonic-build-workers',
   '',
   `Platform: ${hw.platform}`,
   `HwSKU: ${hw.hwsku}`,
   `ASIC: ${hw.asic}`,
   'ASIC Count: 1',
   `Serial Number: ${serialOf(d,'EC')}`,
   `Model Number: ${pidOf(d)}`,
   'Hardware Revision: R0A',
   `Uptime: ${new Date().toTimeString().slice(0,8)} up 14 days,  3:22,  1 user,  load average: 0.34, 0.29, 0.25`,
   '',
   'Docker images:',
   'REPOSITORY                    TAG               IMAGE ID       SIZE',
   'docker-syncd                  latest            4a8d2c1b9e01   612MB',
   'docker-orchagent              latest            7c1e9f03a412   348MB',
   'docker-fpm-frr                latest            3e90a1b82d14   362MB',
   'docker-lldp                   latest            8b21c4e91f03   311MB',
   'docker-platform-monitor       latest            1d74a8c02b55   429MB',
   'docker-database               latest            6f03e2d19a44   218MB',
  ].join('\n');
 }
 if(line==='show platform summary'){
  return [
   `Platform: ${hw.platform}`,
   `HwSKU: ${hw.hwsku}`,
   `ASIC: ${hw.asic}`,
   'ASIC Count: 1',
   `Serial Number: ${serialOf(d,'EC')}`,
   `Model Number: ${pidOf(d)}`,
   `Manufacturer: ${hw.oem}`,
  ].join('\n');
 }
 if(line==='show platform syseeprom'){
  return [
   'TlvInfo Header:',
   '   Id String:    TlvInfo',
   '   Version:      1',
   'TLV Name             Code Len Value',
   '-------------------- ---- --- -----',
   `Product Name         0x21  16 ${pidOf(d)}`,
   `Part Number          0x22  14 ${hw.hwsku}`,
   `Serial Number        0x23  12 ${serialOf(d,'EC')}`,
   `Base MAC Address     0x24   6 ${fmtMac(macFor(d.id,''))}`,
   `Vendor Name          0x2D  12 ${hw.oem}`,
   `ONIE Version         0x29  10 2023.08.01`,
  ].join('\n');
 }
 if(/^show platform psu(status)?$/i.test(line)){
  const slots=d.modelKey?.includes('minipack')||d.modelKey==='backpack'?4:2;
  const rows=Array.from({length:slots},(_,i)=>{const s=i+1,st=(d.hw?.psus??[]).find(x=>x.slot===s),inst=st?st.installed:true,fail=Boolean(st?.failed);return [`PSU ${s}`,inst?`PSU-${s}-AC`:'N/A',!inst?'NOT PRESENT':fail?'NOT OK':'OK',inst&&!fail?'12.10':'0.00',inst&&!fail?'24.50':'0.00',inst&&!fail?'296.4':'0.0'];} );
  return table(['PSU','Model','Status','Voltage (V)','Current (A)','Power (W)'],rows);
 }
 if(line==='show platform fan'){
  const trays=d.modelKey==='wedge100s-32x'?5:4;
  return table(['Drawer','LED','FAN','Speed','Direction','Presence','Status'],Array.from({length:trays},(_,i)=>{const s=i+1,st=(d.hw?.fans??[]).find(x=>x.slot===s),fail=Boolean(st?.failed),inst=st?st.installed:true;return [`drawer${s}`,fail||!inst?'red':'green',`fan${s}`,inst&&!fail?'55%':'0%',d.airflow==='back-to-front'?'intake':'exhaust',inst?'Present':'Not Present',!inst?'Not Present':fail?'Not OK':'OK'];}));
 }
 if(line==='show platform temperature'){
  return table(['Sensor','Temperature (C)','High TH (C)','Low TH (C)','Crit High TH (C)','Warning'],[['CPU Core','43.5','85.0','0.0','100.0','False'],['Switch ASIC','54.0','95.0','0.0','110.0','False'],['Inlet Ambient','24.2','45.0','5.0','55.0','False']]);
 }
 if((m=line.match(/^show interfaces status(?: (\S+))?$/))){
  const only=m[1]?slotOf(d,m[1]):undefined;
  if(m[1]&&!only)return `Interface ${m[1]} does not exist`;
  const ps=(only?[only]:lanePorts(d).filter(x=>x!=='Mgmt0'&&!/^Sk\d/.test(x)));
  const rows=ps.map(p=>{
   const head=p.split('/')[0],bo=(n as {breakout?:Record<string,{legs:number;speed?:string|number}>}).breakout?.[head],boG=bo?.speed?((v=>v>1000?v/1000:v)(parseFloat(String(bo.speed)))):undefined;
   const nm=cliName(d,p),st=portStat(b,d,p),oi=opticSummary(d,head),c=n.ifaces?.[p] as (NonNullable<NetExt['ifaces']>[string]&IfExt)|undefined,pf=d.portProfiles?.[p];
   const lanes=bo?Math.max(1,Math.floor(oi.lanes/Math.max(1,bo.legs))):oi.lanes;
   const sp=c?.speed&&c.speed!=='auto'?`${Number(c.speed)/1000}G`:`${boG??oi.speedG/Math.max(1,bo?.legs??1)}G`;
   const vl=c?.routed||c?.ip?'routed':pf?.mode==='trunk'?'trunk':pf?.mode==='access'?String(pf.vlan):'routed';
   return [nm,lanesFor(nm,lanes),sp,String(c?.mtu??9100),c?.fec??oi.fec,aliasFor(d,p),vl,st.state==='up'?'up':'down',d.disabled.includes(p)?'down':'up',oi.type,'off'];
  });
  return table(['Interface','Lanes','Speed','MTU','FEC','Alias','Vlan','Oper','Admin','Type','Asym PFC'],rows);
 }
 if(line==='show interfaces description'){
  const rows=lanePorts(d).filter(x=>x!=='Mgmt0'&&!/^Sk\d/.test(x)).map(p=>{const st=portStat(b,d,p),c=n.ifaces?.[p];return [cliName(d,p),st.state==='up'?'up':'down',d.disabled.includes(p)?'down':'up',c?.description??''];});
  return table(['Interface','Oper','Admin','Description'],rows);
 }
 if(line==='show interfaces counters'||line==='show interfaces counters errors'){
  const rows=ports(d).map(p=>{const st=portStat(b,d,p),LC=liveCounters(b,d,p),t=portTraffic(d.id,p);
   return line.endsWith('errors')?[cliName(d,p),'0','0','0',String(t?Math.round(t.dropsPps):0),'0','0']:[cliName(d,p),st.state==='up'?'U':'D',String(LC.inPkts),String(LC.inBytes),String(Math.round(LC.inBps/8)),'0',String(LC.outPkts),String(LC.outBytes),String(Math.round(LC.outBps/8)),String(t?Math.round(t.dropsPps):0)];});
  return line.endsWith('errors')?table(['IFACE','FCS-Err','RCV-Err','XMIT-Err','OutDiscards','RxSymbolErr','Runts'],rows):table(['IFACE','STATE','RX_OK','RX_BPS_BYTES','RX_B/S','RX_DRP','TX_OK','TX_BPS_BYTES','TX_B/S','TX_DRP'],rows);
 }
 if((m=line.match(/^show interfaces transceiver (presence|eeprom)(?: -d)?(?: (\S+))?$/))){
  const kind=m[1],arg=m[2]&&m[2]!=='-d'?m[2]:undefined,only=arg?slotOf(d,arg):undefined;
  if(arg&&!only)return `Error: No such port ${arg}`;
  const ps=only?[only]:ports(d);
  if(kind==='presence')return table(['Port','Presence'],ps.map(p=>[cliName(d,p),opticSummary(d,p).present?'Present':'Not Present']));
  return ps.map(p=>{
   const nm=cliName(d,p),st=portStat(b,d,p),oi=opticSummary(d,p),dm=oi.dom?st.dom:undefined;
   if(!oi.present)return `${nm}: SFP EEPROM Not detected`;
   return [
    `${nm}: SFP EEPROM detected`,
    `        Application Advertisement: ${oi.type}`,
    `        Connector: ${/MPO|SR4|DR4|SR8|2x/i.test(oi.type)?'MPO 1x12':'LC'}`,
    `        Vendor Name: ${oi.vendor}`,
    `        Vendor PN: ${oi.pn}`,
    `        Vendor SN: ${serialOf({...d,id:d.id+p},'INL')}`,
    ...(dm?[
     `        ChannelMonitorValues:`,
     `                RX1Power: ${dm.rx<=-30?'-40.00dBm (LOS)':`${dm.rx.toFixed(2)}dBm`}`,
     `                TX1Bias: 7.12mA`,
     `                TX1Power: ${dm.tx.toFixed(2)}dBm`,
     `        ModuleMonitorValues:`,
     `                Temperature: ${dm.temp.toFixed(2)}C`,
     `                Vcc: ${dm.volt.toFixed(2)}Volts`,
    ]:['        DOM: N/A (passive copper twinax)']),
   ].join('\n');
  }).join('\n\n');
 }
 if(line==='show interfaces portchannel'){
  const lags=new Map<number,string[]>();
  for(const p of ports(d)){const cg=n.ifaces?.[p]?.channelGroup;if(cg)lags.set(cg.id,[...(lags.get(cg.id)??[]),`${cliName(d,p)}(${portStat(b,d,p).state==='up'?'S':'D'})`]);}
  return table(['Flags','Team Dev','Protocol','Ports'],[...lags].map(([id,ms])=>['A',`PortChannel${id}`,'LACP(A)',ms.join(' ')]));
 }
 if(line==='show ip interfaces'||line==='show ip interface'){
  const rows:string[][]=[];const prs=bgpPeers(b,d,rt);
  for(const [k,l] of Object.entries(n.loopbacks??{}))if(l.ip&&l.mask)rows.push([`Loopback${k}`,'',`${l.ip}/${mask2len(l.mask)}`,'up/up','N/A','N/A']);
  for(const [v,s] of Object.entries(n.svis??{}))if(s.ip&&s.mask)rows.push([`Vlan${v}`,'',`${s.ip}/${mask2len(s.mask)}`,s.shutdown?'down/down':'up/up','N/A','N/A']);
  for(const p of lanePorts(d).filter(x=>x!=='Mgmt0'&&!/^Sk\d/.test(x))){
   const c=n.ifaces?.[p];if(!c?.ip||!c.mask)continue;const st=portStat(b,d,p);
   const nb=prs.find(pr=>ip2n(pr.ip)>=ip2n(netOf(c.ip!,c.mask!))&&ip2n(pr.ip)<ip2n(netOf(c.ip!,c.mask!))+2**(32-mask2len(c.mask!)));
   rows.push([cliName(d,p),'',`${c.ip}/${mask2len(c.mask)}`,`${d.disabled.includes(p)?'down':'up'}/${st.state==='up'?'up':'down'}`,nb?hostLabel(peerDev(b,nb.ip)??{...d,name:'peer'}):'N/A',nb?.ip??'N/A']);
  }
  return table(['Interface','Master','IPv4 address/mask','Admin/Oper','BGP Neighbor','Neighbor IP'],rows);
 }
 if(line==='show ipv6 interfaces'||line==='show ipv6 interface'){
  const rows:string[][]=[];
  for(const p of lanePorts(d).filter(x=>x!=='Mgmt0'&&!/^Sk\d/.test(x))){const v6=n.ifaces?.[p]?.ipv6;for(const a of v6?.addresses??[])rows.push([cliName(d,p),`${a.addr}/${a.len}`,`${d.disabled.includes(p)?'down':'up'}/${portStat(b,d,p).state}`,'N/A','N/A']);}
  return table(['Interface','IPv6 address/mask','Admin/Oper','BGP Neighbor','Neighbor IP'],rows);
 }
 if((m=line.match(/^show ip route(?: (\S+))?$/))){
  const g=routeGroups(b,d,rt),flt=m[1];
  const head=['Codes: K - kernel route, C - connected, S - static, R - RIP,','       O - OSPF, I - IS-IS, B - BGP, E - EIGRP, N - NHRP,','       > - selected route, * - FIB route, q - queued, r - rejected',''];
  const body=[...g].filter(([k])=>!flt||k.startsWith(flt)).flatMap(([k,rs])=>{
   const r0=rs[0],code=r0.code==='S*'?'S':r0.code;
   if(code==='C')return [`C>* ${k} is directly connected, ${ifn(d,r0.iface)}, 02:14:10`];
   return [`${code}>* ${k} [${r0.ad}/${r0.metric}] via ${r0.nextHop}, ${ifn(d,r0.iface)}, weight 1, 02:14:10`,...rs.slice(1).map(rx=>`  *${' '.repeat(Math.max(1,code.length))}${''.padEnd(k.length)} via ${rx.nextHop}, ${ifn(d,rx.iface)}, weight 1, 02:14:10`)];
  });
  return [...head,...body].join('\n');
 }
 if(line==='show ipv6 route'){
  const r6=(rt as {routes6?:(b:Board,id:string)=>{code:string;prefix:string;len:number;nextHop?:string;iface:string;ad:number;metric:number}[]}|undefined)?.routes6?.(b,d.id)??[];
  return ['Codes: K - kernel route, C - connected, S - static, O - OSPF6, B - BGP','',...r6.filter(r=>r.code!=='L').map(r=>r.code==='C'?`C>* ${r.prefix}/${r.len} is directly connected, ${ifn(d,r.iface)}`:`${r.code}>* ${r.prefix}/${r.len} [${r.ad}/${r.metric}] via ${r.nextHop}, ${ifn(d,r.iface)}`)].join('\n');
 }
 if(line==='show ip bgp summary'||line==='show bgp ipv4 unicast summary'||line==='show bgp summary'){
  const bg=n.bgp;if(!bg)return '% BGP instance not found';
  const ps=bgpPeers(b,d,rt);
  return [
   `IPv4 Unicast Summary (VRF default):`,
   `BGP router identifier ${bg.routerId??'0.0.0.0'}, local AS number ${bg.asn} vrf-id 0`,
   `BGP table version ${ps.reduce((a,x)=>a+x.rcv,1)}`,
   `RIB entries ${ps.reduce((a,x)=>a+x.rcv,0)+bg.networks.length}, using 1920 bytes of memory`,
   `Peers ${ps.length}, using ${ps.length*724} KiB of memory`,
   '',
   table(['Neighbor','V','AS','MsgRcvd','MsgSent','TblVer','InQ','OutQ','Up/Down','State/PfxRcd','NeighborName'],
    ps.map(x=>[x.ip,'4',String(x.remoteAs),x.est?'284':'0',x.est?'286':'0','0','0','0',x.est?'02:14:10':'never',x.est?String(x.rcv):'Active',hostLabel(peerDev(b,x.ip)??{...d,name:`as${x.remoteAs}`})])),
   '',`Total number of neighbors ${ps.length}`,
  ].join('\n');
 }
 if((m=line.match(/^show (?:ip )?bgp neighbors?(?: (\S+))?$/))){
  const bg=n.bgp;if(!bg)return '% BGP instance not found';
  const ps=bgpPeers(b,d,rt).filter(x=>!m![1]||x.ip===m![1]);if(!ps.length)return `% No such BGP neighbor: ${m[1]}`;
  return ps.map(x=>[
   `BGP neighbor is ${x.ip}, remote AS ${x.remoteAs}, local AS ${bg.asn}, ${x.remoteAs===bg.asn?'internal':'external'} link`,
   `  BGP version 4, remote router ID ${x.est?x.rid:'0.0.0.0'}, local router ID ${bg.routerId??'0.0.0.0'}`,
   `  BGP state = ${x.est?'Established, up for 02:14:10':'Active'}`,
   '  Hold time is 180, keepalive interval is 60 seconds',
   `  ${x.rcv} accepted prefixes`,
  ].join('\n')).join('\n\n');
 }
 if(line==='show ip bgp'||line==='show bgp ipv4 unicast'){
  const bg=n.bgp;if(!bg)return '% BGP instance not found';
  const rs=(rt?rt.routes(b,d.id):[]).filter(r=>r.code==='B');
  return [`BGP table version is 1, local router ID is ${bg.routerId??'0.0.0.0'}, vrf id 0`,'Status codes:  s suppressed, d damped, h history, * valid, > best, = multipath, i internal','Origin codes:  i - IGP, e - EGP, ? - incomplete','','   Network          Next Hop            Metric LocPrf Weight Path',
   ...bg.networks.map(nw=>`*> ${`${nw.prefix}/${mask2len(nw.mask)}`.padEnd(16)} 0.0.0.0                  0         32768 i`),
   ...rs.map(r=>`*> ${`${r.prefix}/${mask2len(r.mask)}`.padEnd(16)} ${(r.nextHop??'0.0.0.0').padEnd(19)}      0             0 i`)].join('\n');
 }
 if(line==='show ip ospf neighbor'||line==='show ip ospf neighbors'){
  const nb=rt?rt.ospfNeighbors(b,d.id):[];
  return table(['Neighbor ID','Pri','State','Dead Time','Address','Interface','RXmtL','RqstL','DBsmL'],nb.map(x=>[x.routerId,String(x.priority),`${x.state}/${x.role}`,'38.120s',x.neighbor,ifn(d,x.iface),'0','0','0']));
 }
 if(line==='show isis neighbor'||line==='show isis neighbors'){
  const nb=rt?.isisNeighbors?.(b,d.id)??[];
  return table(['System Id','Interface','L','State','Holdtime','SNPA'],nb.map(x=>[x.systemId,ifn(d,x.iface),x.level,x.state,String(x.holdTime),x.snpa]));
 }
 if(line==='show bfd peers'){
  const bs=rt?.bfdNeighbors?.(b,d.id)??[];
  return bs.map(x=>`BFD Peer: peer ${x.neighborIp} local-interface ${ifn(d,x.iface)}\n\tStatus: ${x.state.toLowerCase()}\n\tReceive interval: ${x.rxMs}ms, Transmit interval: ${x.txMs}ms`).join('\n')||'BFD Peers: 0';
 }
 if(line==='show sflow'){
  const sf=n.sflow;
  return `sFlow Global Information:\n  sFlow Admin State:          ${sf?.enabled?'up':'down'}\n  Collectors:                 ${(sf?.destinations??[]).map(x=>`${x.ip}:${x.port??6343}`).join(', ')||'none'}`;
 }
 if(line==='show ip protocol'){
  const ps:string[]=[];if(n.bgp)ps.push(`Routing Protocol is "bgp ${n.bgp.asn}"`);if(n.ospf)ps.push(`Routing Protocol is "ospf ${n.ospf.pid}"`);if(n.isis)ps.push(`Routing Protocol is "isis ${n.isis.tag??'1'}"`);
  return ps.join('\n')||'No dynamic routing protocols configured.';
 }
 if(line==='show running-config'){
  const oaNum=(v:unknown)=>typeof v==='number'?v:v&&typeof v==='object'&&'area' in v?Number((v as {area:number}).area):undefined;
  const L=['Building configuration...','','Current configuration:','!',`hostname ${hostLabel(d)}`,'!'];
  for(const [k,lb] of Object.entries(n.loopbacks??{})){const oa=oaNum((lb as {ospfArea?:unknown}).ospfArea);if(!lb.ip&&oa===undefined)continue;L.push(`interface Loopback${k}`);if(lb.ip&&lb.mask)L.push(` ip address ${lb.ip}/${mask2len(lb.mask)}`);if(oa!==undefined)L.push(` ip ospf area ${oa}`);L.push('exit','!');}
  for(const [v,sv] of Object.entries(n.svis??{})){const oa=oaNum((sv as {ospfArea?:unknown}).ospfArea);if(!sv.ip&&oa===undefined)continue;L.push(`interface Vlan${v}`);if(sv.ip&&sv.mask)L.push(` ip address ${sv.ip}/${mask2len(sv.mask)}`);if(oa!==undefined)L.push(` ip ospf area ${oa}`);L.push('exit','!');}
  for(const p of ports(d)){const ic=n.ifaces?.[p];const oa=oaNum(ic?.ospfArea);if(!ic?.ip&&!ic?.isis&&oa===undefined)continue;L.push(`interface ${ifn(d,p)}`);if(ic?.ip&&ic.mask)L.push(` ip address ${ic.ip}/${mask2len(ic.mask)}`);if(oa!==undefined)L.push(` ip ospf area ${oa}`);if(ic?.isis)L.push(` ip router isis ${ic.isis.tag??'1'}`,...(ic.isis.network==='point-to-point'?[' isis network point-to-point']:[]));L.push('exit','!');}
  if(n.isis){L.push(`router isis ${n.isis.tag??'1'}`);if(n.isis.net)L.push(` net ${n.isis.net}`);if(n.isis.isType)L.push(` is-type ${n.isis.isType}`);if(n.isis.metricStyle)L.push(` metric-style ${n.isis.metricStyle}`);L.push('exit','!');}
  if(n.ospf){L.push(`router ospf`);if(n.ospf.routerId)L.push(` ospf router-id ${n.ospf.routerId}`);for(const nw of n.ospf.networks)L.push(` network ${nw.net}/${32-nw.wildcard.split('.').reduce((a,o)=>a+Number(o).toString(2).replace(/0/g,'').length,0)} area ${nw.area}`);L.push('exit','!');}
  if(n.bgp){L.push(`router bgp ${n.bgp.asn}`);if(n.bgp.routerId)L.push(` bgp router-id ${n.bgp.routerId}`);for(const nb of n.bgp.neighbors)L.push(` neighbor ${nb.ip} remote-as ${nb.remoteAs}`);L.push('exit','!');}
  L.push('end');return L.join('\n');
 }
 if(line==='show vlan brief'||line==='show vlan config'){
  const vdb=S.vlanDb(d),rows:string[][]=[];
  for(const [v,nm] of Object.entries(vdb).sort((a,z)=>+a[0]-+z[0])){
   const ip=n.svis?.[v]?.ip&&n.svis?.[v]?.mask?`${n.svis[v].ip}/${mask2len(n.svis[v].mask!)}`:'';
   const mem=ports(d).flatMap(p=>{const pf=d.portProfiles?.[p];if(pf?.mode==='access'&&String(pf.vlan)===v)return [`${cliName(d,p)}(u)`];if(pf?.mode==='trunk'&&pf.allowed.includes(+v))return [`${cliName(d,p)}(${n.ifaces?.[p]?.nativeVlan===+v?'u':'t'})`];return [];});
   rows.push([v,ip,mem.join(', '),nm||'','disabled']);
  }
  return table(['VLAN ID','IP Address','Ports','Description','Proxy ARP'],rows);
 }
 if(line==='show mac'||line==='show mac address-table'||line==='fdbshow'){
  const macs=rt?rt.macTable(b,d.id):[];
  return table(['No.','Vlan','MacAddress','Port','Type'],macs.map((x,i)=>[String(i+1),String(x.vlan),fmtMac(x.mac),ifn(d,x.port),x.type==='static'?'Static':'Dynamic']))+`\nTotal number of entries ${macs.length}`;
 }
 if(line==='show arp'||line==='nbrshow'){
  const a=(rt?.arp(b,d.id)??[]).filter(r=>r.type!=='self');
  return table(['Address','MacAddress','Iface','Vlan'],a.map(r=>[r.ip,fmtMac(r.mac),ifn(d,r.iface),/^Vlan(\d+)/i.exec(r.iface)?.[1]??'-']))+`\nTotal number of entries ${a.length}`;
 }
 if(line==='show lldp table'){
  const ns=S.neighbors(b,d);
  return ['Capability codes: (R) Router, (B) Bridge, (O) Other',table(['LocalPort','RemoteDevice','RemotePortID','Capability','RemotePortDescr'],ns.map(x=>[cliName(d,x.p),hostLabel(x.peer),cliName(x.peer,x.peerPort),x.peer.kind==='router'?'R':x.peer.kind==='switch'?'B,R':'O',cliName(x.peer,x.peerPort)])),`--------------------------------------------------`,`Total entries displayed:  ${ns.length}`].join('\n');
 }
 if((m=line.match(/^show lldp neighbors?(?: (\S+))?$/))){
  const ns=S.neighbors(b,d).filter(x=>!m![1]||slotOf(d,m![1])===x.p);
  return ns.map(x=>['-------------------------------------------------------------------------------','LLDP neighbors:','-------------------------------------------------------------------------------',`Interface:    ${cliName(d,x.p)}, via: LLDP, RID: 1`,`  Chassis:`, `    ChassisID:    mac ${fmtMac(macFor(x.peer.id,''))}`,`    SysName:      ${hostLabel(x.peer)}`,`    SysDescr:     ${pidOf(x.peer)}`,`  Port:`,`    PortID:       ifname ${cliName(x.peer,x.peerPort)}`].join('\n')).join('\n')||'No LLDP neighbors.';
 }
 if(/^show runningconfiguration( all| bgp| interfaces| ports)?$/.test(line)){
  if(line.endsWith(' bgp')){const bg=n.bgp;if(!bg)return '! No BGP configuration';return [`router bgp ${bg.asn}`,...(bg.routerId?[` bgp router-id ${bg.routerId}`]:[]),...bg.neighbors.map(x=>` neighbor ${x.ip} remote-as ${x.remoteAs}`),...(bg.networks.length?[' !',' address-family ipv4 unicast',...bg.networks.map(x=>`  network ${x.prefix}/${mask2len(x.mask)}`),' exit-address-family']:[]),'!'].join('\n');}
  return sonicRunning(d);
 }
 if(line==='show ipv6 bgp summary'||line==='show bgp ipv6 unicast summary'){
  const bg=n.bgp;if(!bg)return '% BGP instance not found';
  return `IPv6 Unicast Summary (VRF default):\nBGP router identifier ${bg.routerId??'0.0.0.0'}, local AS number ${bg.asn} vrf-id 0\nTotal number of neighbors ${bg.neighbors.length}`;
 }
 if(line==='show ndp'){
  return table(['Address','MacAddress','Iface','Vlan'],[]);
 }
 if(line==='show vrf'){
  const vrfs=Object.keys((n as {vrfs?:Record<string,unknown>}).vrfs??{});
  return table(['VRF','Interfaces'],[['default','eth0, Loopback0'],...vrfs.map(v=>[v,'-'])]);
 }
 if(line==='show acl table'){
  const acs=Object.keys(n.acls??{});
  return table(['Name','Type','Binding','Description','Stage','Status'],[['SSH_ONLY','CTRLPLANE','SSH','Control-plane SSH ACL','ingress','Active'],...acs.map(a=>[a,'L3','Ethernet0',`Custom ACL ${a}`,'ingress','Active'])]);
 }
 if(line==='show acl rule'){
  const rows=Object.entries(n.acls??{}).flatMap(([nm,ac])=>ac.rules.map(r=>[nm,`RULE_${r.seq}`,String(r.seq),r.action.toUpperCase(),`${r.proto??'IP'} ${r.src??'any'} -> ${r.dst??'any'}`,'Active']));
  return table(['Table','Rule','Priority','Action','Match','Status'],rows);
 }
 if(line==='show watermark telemetry interval')return 'Watermark telemetry interval: 120 seconds';
 if(line==='show pfc counters'||line==='show pfc priority'){
  return table(['Port Rx','PFC0','PFC1','PFC2','PFC3','PFC4','PFC5','PFC6','PFC7'],ports(d).slice(0,8).map(p=>[cliName(d,p),'0','0','0','0','0','0','0','0']));
 }
 if(line==='show queue counters'){
  return table(['Port','TxQ','Counter/pkts','Counter/bytes','Drop/pkts','Drop/bytes'],ports(d).slice(0,4).flatMap(p=>[[cliName(d,p),'UC0','1420','90880','0','0'],[cliName(d,p),'UC3','840','53760','0','0']]));
 }
 if(line==='show buffer configuration')return 'Pool: ingress_lossless_pool  Size: 33554432  Type: ingress  Mode: dynamic';
 if(line==='show ntp'){const svs=n.services?.ntp?.servers??['0.debian.pool.ntp.org'];return ['synchronised to NTP server ('+svs[0]+') at stratum 3','   remote           refid      st t when poll reach   delay   offset  jitter','==============================================================================',...svs.map(x=>`*${x.padEnd(16)} .GPS.            2 u   42   64  377    0.812   -0.014   0.041`)].join('\n');}
 if(line==='show clock')return new Date().toUTCString();
 if(line==='show uptime')return `up 14 days, 3 hours, 22 minutes`;
 if(line==='show users'){const us=n.users??[];return ['admin    pts/0        '+new Date().toISOString().slice(0,16).replace('T',' ')+' (console)',...us.map(u=>`${u.name.padEnd(8)} pts/1        idle`)].join('\n');}
 if(/^show processes(?: (summary|cpu|memory))?$/.test(line))return 'Tasks: 194 total,   1 running, 193 sleeping,   0 stopped,   0 zombie\n%Cpu(s):  2.4 us,  1.1 sy,  0.0 ni, 96.5 id\nMiB Mem :  32768.0 total,  24110.2 free,   4218.4 used,   4439.4 buff/cache';
 if(line==='show reboot-cause')return 'User issued \'reboot\' command [User: admin, Time: 14 days ago]';
 if(line==='show services'||line==='show system-health summary')return 'System status summary: OK\nServices: bgp (running), swss (running), syncd (running), lldp (running), pmon (running), teamd (running), database (running)';
 if(line==='show environment')return runSonicShow(b,d,'show platform temperature',rt)+'\n\n'+runSonicShow(b,d,'show platform fan',rt);
 return undefined;
}

function runVtyLine(b:Board,d:Device,s:SonicSession,line:string,rt?:NetRuntime):CliResult{
 const v:VtyState={...(s.vty??{mode:'exec'})};
 const out=(output:string,board=b,nv:VtyState|null=v):CliResult=>({board,session:{...s,vty:nv??undefined} as CliSession,output});
 const edit=(fn:(x:NetExt,pp:Record<string,PortProfile>,dis:Set<string>)=>string|void,nv:VtyState=v,name?:string):CliResult=>{
  const x=cloneNet(d),pp={...(d.portProfiles??{})},dis=new Set(d.disabled);x.ipRouting=true;x.saved=false;
  const msg=fn(x,pp,dis);if(typeof msg==='string'&&msg.startsWith('%'))return out(msg,b,nv);
  return out(msg??'',patchDevice(b,d.id,{net:x,portProfiles:Object.keys(pp).length?pp:undefined,disabled:[...dis],...(name?{name}:{})}),nv);
 };
 let m:RegExpMatchArray|null;
 if(!line||line.startsWith('!'))return out('');
 if(line==='?'||line==='help')return out([
  'FRRouting vtysh commands:',
  '  configure terminal       Enter global configuration mode',
  '  terminal length <0..512> Set lines per screen (0 disables paging)',
  '  interface <ifname>       Enter interface submode (ip address, ip ospf area, shutdown)',
  '  router bgp <asn>         Enter BGP configuration (bgp router-id, neighbor, address-family)',
  '  router ospf              Enter OSPF configuration (ospf router-id, network <cidr> area <a>)',
  '  ip route <pfx> <nh>      Add static IPv4 route',
  '  show running-config      Display FRR running configuration',
  '  show ip route | bgp summary | ospf neighbor',
  '  end / exit               Leave submode or exit vtysh',
 ].join('\n'));
 if(line==='end')return out('',b,{mode:'exec'});
 if(line==='exit'||line==='quit'){
  if(v.mode==='exec')return out('',b,null);
  if(v.mode==='bgp-af')return out('',b,{...v,mode:'bgp'});
  return out('',b,{mode:'config'});
 }
 if(/^(write|write memory|copy running-config startup-config)$/.test(line)){const x=cloneNet(d);x.saved=true;return out('Building Configuration...\nIntegrated configuration saved to /etc/sonic/frr/frr.conf',patchDevice(b,d.id,{net:x}));}
 if(line.startsWith('show ')||line.startsWith('do show ')){const sh=runSonicShow(b,d,line.replace(/^do /,''),rt);return out(sh??`% Unknown command: ${line}`);}
 if(/^(configure|conf)( t| term| terminal)?$/.test(line)&&v.mode==='exec')return out('',b,{mode:'config'});
 if((m=line.match(/^terminal length (\d+)$/i))&&v.mode==='exec'){const n2=Number(m[1]);if(!(n2>=0&&n2<=512))return out(`% Unknown command: ${line}`);return {board:b,session:{...s,termLen:n2,vty:v} as CliSession,output:''};}
 if(v.mode==='exec')return out(`% Unknown command: ${line}`);
 if((m=line.match(/^hostname (\S+)$/)))return edit(()=>{},v,m[1]);
 if((m=line.match(/^ip route (\S+) (\S+)(?: (\d+))?$/))){const c=parseCidr(m[1]);if(!c||!isIp(m[2]))return out('% Malformed address');const ad=m[3]?+m[3]:undefined;return edit(x=>{x.routes=[...(x.routes??[]).filter(r=>!(r.prefix===netOf(c.ip,c.mask)&&r.mask===c.mask&&r.nextHop===m![2])),{prefix:netOf(c.ip,c.mask),mask:c.mask,nextHop:m![2],...(ad?{ad}:{})}] ;});}
 if((m=line.match(/^no ip route (\S+)(?: (\S+))?$/))){const c=parseCidr(m[1]);if(!c)return out('% Malformed address');return edit(x=>{x.routes=(x.routes??[]).filter(r=>!(r.prefix===netOf(c.ip,c.mask)&&r.mask===c.mask&&(!m![2]||r.nextHop===m![2])));});}
 if((m=line.match(/^interface (\S+)$/)))return out('',b,{...v,mode:'if',port:m[1]});
 if((m=line.match(/^router bgp (\d+)$/))){const asn=+m[1];return edit(x=>{x.bgp??={asn,neighbors:[],networks:[]};x.bgp.asn=asn;},{mode:'bgp',asn});}
 if(/^no router ospf(?:\s+\d+)?$/.test(line))return edit(x=>{delete x.ospf;for(const ic of Object.values(x.ifaces??{}))delete ic.ospfArea;for(const lb of Object.values(x.loopbacks??{}))delete (lb as {ospfArea?:unknown}).ospfArea;for(const sv of Object.values(x.svis??{}))delete (sv as {ospfArea?:unknown}).ospfArea;});
 if((m=line.match(/^router ospf(?: (\d+))?$/))){const pid=+(m[1]??1);return edit(x=>{x.ospf??={pid,networks:[]};},{mode:'ospf'});}
 if((m=line.match(/^router isis(?: (\S+))?$/))){const tag=m[1]??'1';return edit(x=>{x.isis={...(x.isis??{}),tag};},{mode:'isis' as never});}
 if(v.mode==='if'&&v.port){
  if((m=v.port.match(/^lo(?:opback\s*(\d*))?$/i))){
   const lk=m[1]||'0';
   if((m=line.match(/^ip address (\S+)$/))){const c=parseCidr(m[1]);if(!c)return out('% Can\'t set interface IP address');return edit(x=>{(x.loopbacks??={})[lk]={...(x.loopbacks[lk]??{}),ip:c.ip,mask:c.mask};});}
   if((m=line.match(/^(no )?ip ospf area (\S+)$/))){const area=isIp(m[2])?ip2n(m[2]):+m[2];return edit(x=>{x.ospf??={pid:1,networks:[]};const lb=((x.loopbacks??={})[lk]??={ip:'',mask:''}) as {ospfArea?:{pid:number;area:number}};if(m![1])delete lb.ospfArea;else lb.ospfArea={pid:1,area};});}
   return out('');
  }
  const vm=v.port.match(/^Vlan(\d+)$/i);
  if(vm){
   if((m=line.match(/^ip address (\S+)$/))){const c=parseCidr(m[1]);if(!c)return out('% Can\'t set interface IP address');return edit(x=>{(x.vlans??={})[vm[1]]??=`Vlan${vm[1]}`;(x.svis??={})[vm[1]]={...(x.svis[vm[1]]??{}),ip:c.ip,mask:c.mask};});}
   if(line==='shutdown'||line==='no shutdown')return edit(x=>{(x.vlans??={})[vm[1]]??=`Vlan${vm[1]}`;(x.svis??={})[vm[1]]={...(x.svis?.[vm[1]]??{}),shutdown:line==='shutdown'};});
   if((m=line.match(/^(no )?ip ospf area (\S+)$/))){const area=isIp(m[2])?ip2n(m[2]):+m[2];return edit(x=>{x.ospf??={pid:1,networks:[]};const sv=((x.svis??={})[vm[1]]??={}) as {ospfArea?:{pid:number;area:number}};if(m![1])delete sv.ospfArea;else sv.ospfArea={pid:1,area};});}
   return out('');
  }
  const p=slotOf(d,v.port);if(!p)return out(`% Interface ${v.port} does not exist`);
  if((m=line.match(/^ip address (\S+)$/))){const c=parseCidr(m[1]);if(!c)return out('% Can\'t set interface IP address');return edit((x,pp)=>{{(x.ifaces??={})[p]={...(x.ifaces[p]??{}),ip:c.ip,mask:c.mask,routed:true};delete pp[p];}});}
  if((m=line.match(/^ipv6 address (\S+\/\d+)$/))){const [addr,l]=m[1].split('/');return edit(x=>{const ic=(x.ifaces??={})[p]??={};ic.routed=true;ic.ipv6={...(ic.ipv6??{}),addresses:[...(ic.ipv6?.addresses??[]).filter(a=>a.addr!==addr),{addr,len:+l}]};});}
  if((m=line.match(/^description (.+)$/)))return edit(x=>{(x.ifaces??={})[p]={...(x.ifaces[p]??{}),description:m![1].replace(/^"|"$/g,'')};});
  if(line==='no description')return edit(x=>{if(x.ifaces?.[p])delete x.ifaces[p].description;});
  if(line==='no switchport'||line==='switchport')return edit((x,pp)=>{{const ic=(x.ifaces??={})[p]??={};if(line==='no switchport'){ic.routed=true;delete pp[p];}else{delete ic.routed;delete ic.ip;delete ic.mask;delete ic.ospfArea;}}});
  if(line==='shutdown'||line==='no shutdown')return edit((_x,_p,dis)=>{if(line==='shutdown')dis.add(p);else dis.delete(p);});
  if((m=line.match(/^(no )?ip ospf area (\S+)$/))){const area=isIp(m[2])?ip2n(m[2]):+m[2];return edit(x=>{x.ospf??={pid:1,networks:[]};const ic=(x.ifaces??={})[p]??={};if(m![1])delete ic.ospfArea;else{ic.routed=true;ic.ospfArea={pid:1,area};}});}
  if((m=line.match(/^ip router isis(?: (\S+))?$/)))return edit(x=>{const ic=(x.ifaces??={})[p]??={};ic.routed=true;ic.isis={...(ic.isis??{}),tag:m![1]??'1'};});
  if(line==='isis network point-to-point')return edit(x=>{const ic=(x.ifaces??={})[p]??={};ic.isis={...(ic.isis??{}),network:'point-to-point'};});
 }
 if((v.mode as string)==='isis'){
  if((m=line.match(/^net (\S+)$/)))return edit(x=>{(x.isis??={}).net=m![1].toLowerCase();});
  if((m=line.match(/^is-type (level-1|level-2-only|level-1-2)$/)))return edit(x=>{(x.isis??={}).isType=m![1] as 'level-1'|'level-2-only'|'level-1-2';});
  if((m=line.match(/^metric-style (wide|narrow)$/)))return edit(x=>{(x.isis??={}).metricStyle=m![1] as 'wide'|'narrow';});
 }
 if(v.mode==='bgp'||v.mode==='bgp-af'){
  if((m=line.match(/^(?:bgp )?router-id (\S+)$/))){if(!isIp(m[1]))return out('% Malformed router-id');return edit(x=>{x.bgp!.routerId=m![1];});}
  if((m=line.match(/^neighbor (\S+) remote-as (\d+|external|internal)$/))){
   const peerIp=m[1],ra=m[2]==='internal'?(extOf(d).bgp?.asn??65000):m[2]==='external'?(peerDev(b,peerIp)?.net?.bgp?.asn??65000):+m[2];
   if(!isIp(peerIp))return out(`% Invalid neighbor ${peerIp}`);
   return edit(x=>{x.bgp!.neighbors=[...x.bgp!.neighbors.filter(y=>y.ip!==peerIp),{ip:peerIp,remoteAs:ra}];});
  }
  if((m=line.match(/^no neighbor (\S+)/)))return edit(x=>{if(x.bgp)x.bgp.neighbors=x.bgp.neighbors.filter(y=>y.ip!==m![1]);});
  if(/^address-family ipv4( unicast)?$/.test(line))return out('',b,{...v,mode:'bgp-af'});
  if(line==='exit-address-family')return out('',b,{...v,mode:'bgp'});
  if((m=line.match(/^network (\S+)$/))){const c=parseCidr(m[1]);if(!c)return out('% Invalid prefix');return edit(x=>{const pfx=netOf(c.ip,c.mask);x.bgp!.networks=[...x.bgp!.networks.filter(y=>!(y.prefix===pfx&&y.mask===c.mask)),{prefix:pfx,mask:c.mask}];});}
  if(/^(maximum-paths \d+|bgp bestpath .+|neighbor \S+ (activate|description .+|soft-reconfiguration .+|timers .+)|redistribute (connected|static))$/.test(line))return out('');
 }
 if(v.mode==='ospf'){
  if((m=line.match(/^(?:ospf )?router-id (\S+)$/))){if(!isIp(m[1]))return out('% Invalid router-id');return edit(x=>{x.ospf!.routerId=m![1];});}
  if(/^no (?:ospf )?router-id(?:\s+\S+)?$/.test(line))return edit(x=>{delete x.ospf!.routerId;});
  if((m=line.match(/^(no )?network (\S+) area (\S+)$/))){const c=parseCidr(m[2]);if(!c)return out('% Invalid prefix');const area=isIp(m[3])?ip2n(m[3]):+m[3];const wild=[0,1,2,3].map(i=>255-Number(c.mask.split('.')[i])).join('.');return edit(x=>{const base=x.ospf!.networks.filter(y=>!(y.net===netOf(c.ip,c.mask)&&y.wildcard===wild));x.ospf!.networks=m![1]?base:[...base,{net:netOf(c.ip,c.mask),wildcard:wild,area}];});}
  if((m=line.match(/^(no )?passive-interface (\S+)$/))){const neg=Boolean(m[1]),rawP=m[2],key=/^default$/i.test(rawP)?'default':/^vlan\s*\d+$/i.test(rawP)?`Vlan${rawP.replace(/\D/g,'')}`:(slotOf(d,rawP)??rawP);return edit(x=>{const cur=x.ospf!.passive??[];x.ospf!.passive=neg?cur.filter(y=>y!==key):[...new Set([...cur,key])];});}
 }
 return out(`% Unknown command: ${line}`);
}

export function runSonic(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const line0=raw.trim().replace(/\s+/g,' ');
 const s:SonicSession={...session,history:line0?[...(session.history??[]),line0].slice(-50):session.history};
 const out=(output:string,board=b,extra:Partial<CliResult>={},ns:SonicSession=s):CliResult=>({board,session:ns as CliSession,output,...extra});
 if(!line0)return out('');
 // Pipe support (`| grep`, `| head`, `| tail`, `| wc -l`)
 const pp=line0.match(/^(.*?)\s*\|\s*(grep|egrep|head|tail|wc -l)\s*(.*)$/);
 if(pp&&!/^vtysh\s+-c/.test(line0)){
  const base=runSonic(b,d,session,pp[1],rt),L=base.output.split('\n');
  const inv=/^-v\s/.test(pp[3]),pat=pp[3].replace(/^-[vi]+\s+/,'').replace(/^["']|["']$/g,'');
  let re:RegExp;try{re=new RegExp(pat,/-\w*i/.test(pp[3])?'i':'');}catch{re=/$^/;}
  const num=Number((pp[3].match(/\d+/)??['10'])[0]);
  const o=pp[2]==='head'?L.slice(0,num):pp[2]==='tail'?L.slice(-num):pp[2]==='wc -l'?[String(L.length)]:L.filter(l=>re.test(l)!==inv);
  return {...base,session:s as CliSession,output:o.join('\n')};
 }
 // Inside interactive `vtysh`
 if(s.vty)return runVtyLine(b,d,s,line0,rt);

 const line=line0.replace(/^sudo\s+/,'');
 let m:RegExpMatchArray|null;

 // `sonic-installer` firmware management
 if(line==='sonic-installer list'){
  const st=fwState(d),run=runningImage(d),nxt=imageByFile(d,st.install?.file??'')??run;
  const avail=imagesFor(d).map(i=>i.version.startsWith('SONiC.')?i.version:`SONiC.${i.version}`);
  const curV=run?.version?(run.version.startsWith('SONiC.')?run.version:`SONiC.${run.version}`):'SONiC.202405.10';
  const nxtV=nxt?.version?(nxt.version.startsWith('SONiC.')?nxt.version:`SONiC.${nxt.version}`):curV;
  return out([`Current: ${curV}`,`Next: ${nxtV}`,`Available: `,...[...new Set([curV,...avail])].map(v=>v)].join('\n'));
 }
 const fmtSonicVer=(v:string)=>v.startsWith('SONiC.')?v:`SONiC.${v}`;
 if((m=line.match(/^sonic-installer install(?:\s+-y)?\s+(\S+)$/))){
  const u=m[1].match(/^(tftp|ftp|http|https):\/\/([^/:]+)\/(.+)$/i);
  const file=u?u[3]:m[1].replace(/^.*\//,'');
  if(u){const r=fetchFile(b,rt,d,/^ftp$/i.test(u[1])?'ftp':'tftp',u[2],file);if(!r.ok)return out(`Error: Unable to download image ${m[1]} (${r.err})`);}
  const cp=compatible(d,file);if(!cp.ok)return out(`Error: ${cp.why}`);
  const img=imageByFile(d,file)!;
  return out(`Installing image ${fmtSonicVer(img.version)} and setting it as default...\nCommand succeeded`,patchFw(b,d.id,st=>{st.install={file:img.file,state:'activated',prev:runningImage(d)?.file};}));
 }
 if((m=line.match(/^sonic-installer set-default (\S+)$/))){
  const img=imagesFor(d).find(x=>fmtSonicVer(x.version)===fmtSonicVer(m![1])||x.file===m![1]);
  if(!img)return out(`Error: Image ${m[1]} does not exist`);
  return out(`Setting ${fmtSonicVer(img.version)} as default...`,patchFw(b,d.id,st=>{st.install={file:img.file,state:'activated',prev:runningImage(d)?.file};}));
 }
 if(line==='reboot'){
  const st=fwState(d),b2=st.install?.state==='activated'?patchFw(b,d.id,x=>{x.running=st.install!.file;delete x.install;x.lastReset='Reboot command';}):b;
  const nd=b2.devices.find(x=>x.id===d.id)!;const bl=bootLog(nd);
  return {board:b2,session:s as CliSession,output:bl.join('\n'),stream:{lines:bl,ms:Math.round(3500/Math.max(1,bl.length))}};
 }

 // `vtysh` interactive or `-c "..."`
 if(line==='vtysh')return out(`Hello, this is FRRouting (version 8.5.4).\nCopyright 1996-2005 Kunihiro Ishiguro, et al.`,b,{},{...s,vty:{mode:'exec'}});
 if(line.startsWith('vtysh ')){
  const cmds=[...line0.matchAll(/-c\s+(?:"([^"]+)"|'([^']+)'|(\S+))/g)].map(x=>x[1]??x[2]??x[3]);
  if(!cmds.length)return out('% Usage: vtysh [-c "command"]');
  let curB=b,curS:SonicSession={...s,vty:{mode:'exec'}};const outs:string[]=[];
  for(const c of cmds){const curD=curB.devices.find(x=>x.id===d.id)!;const r=runVtyLine(curB,curD,curS,c,rt);curB=r.board;curS=r.session as SonicSession;if(r.output)outs.push(r.output);}
  return {board:curB,session:{...s} as CliSession,output:outs.join('\n')};
 }

 // `show ...`
 if(line.startsWith('show ')||line==='fdbshow'||line==='nbrshow'){
  const sh=runSonicShow(b,d,line,rt);
  if(sh!==undefined)return out(sh);
  return out(`Error: No such command "${line.split(' ').slice(1).join(' ')}".`);
 }

 // `[sudo] config ...`
 const edit=(fn:(x:NetExt,pp:Record<string,PortProfile>,dis:Set<string>)=>string|void,msg='',name?:string):CliResult=>{
  const x=cloneNet(d),pp={...(d.portProfiles??{})},dis=new Set(d.disabled);x.ipRouting=true;x.saved=false;
  const err=fn(x,pp,dis);if(typeof err==='string'&&err)return out(err);
  return out(msg,patchDevice(b,d.id,{net:x,portProfiles:Object.keys(pp).length?pp:undefined,disabled:[...dis],...(name?{name}:{})}));
 };
 if(line==='config save'||line==='config save -y'){const x=cloneNet(d);x.saved=true;return out('Saving /etc/sonic/config_db.json',patchDevice(b,d.id,{net:x}));}
 if(line==='config reload'||line==='config reload -y')return out('Reloading configuration from /etc/sonic/config_db.json ... done.');
 if((m=line.match(/^config hostname (\S+)$/)))return edit(()=>{},'Please note loaded setting will be lost after system reboot. To preserve setting, run `config save`.',m[1]);
 if((m=line.match(/^config interface (startup|shutdown) (\S+)$/))){const p=slotOf(d,m[2]);if(!p)return out(`Error: Interface name ${m[2]} is invalid!`);return edit((_x,_pp,dis)=>{if(m![1]==='shutdown')dis.add(p);else dis.delete(p);});}
 if((m=line.match(/^config interface speed (\S+) (\d+)$/))){const p=slotOf(d,m[1]);if(!p)return out(`Error: Interface name ${m[1]} is invalid!`);return edit(x=>{(((x.ifaces??={})[p]??={}) as IfExt&{speed?:string}).speed=m![2];});}
 if((m=line.match(/^config interface mtu (\S+) (\d+)$/))){const p=slotOf(d,m[1]),v=+m[2];if(!p)return out(`Error: Interface name ${m[1]} is invalid!`);if(v<68||v>9216)return out('Error: MTU must be between 68 and 9216');return edit(x=>{(((x.ifaces??={})[p]??={}) as IfExt).mtu=v;});}
 if((m=line.match(/^config interface fec (\S+) (rs|fc|none|auto)$/))){const p=slotOf(d,m[1]);if(!p)return out(`Error: Interface name ${m[1]} is invalid!`);return edit(x=>{const ic=((x.ifaces??={})[p]??={}) as IfExt;if(m![2]==='auto')delete ic.fec;else ic.fec=m![2]==='none'?'off':m![2] as 'rs'|'fc';});}
 if((m=line.match(/^config interface description (\S+) (.+)$/))){const p=slotOf(d,m[1]);if(!p)return out(`Error: Interface name ${m[1]} is invalid!`);const desc=m[2].replace(/^"|"$/g,'');return edit(x=>{if(desc){(x.ifaces??={})[p]={...(x.ifaces[p]??{}),description:desc};if(p==='Mgmt0')((x as {mgmt?:{description?:string}}).mgmt??={}).description=desc;}else{if(x.ifaces?.[p])delete x.ifaces[p].description;if(p==='Mgmt0'){const mg=(x as {mgmt?:{description?:string}}).mgmt;if(mg)delete mg.description;}}});}
 if((m=line.match(/^config interface breakout (\S+) (\d+)x(\d+)G(?:\s+-y)?$/i))){const p=slotOf(d,m[1]);if(!p)return out(`Error: Interface name ${m[1]} is invalid!`);const legs=+m[2],sp=`${m[3]}g`;return edit(x=>{const bx=x as NetExt&{breakout?:Record<string,{legs:number;speed:string}>};bx.breakout??={};if(legs===1){delete bx.breakout[p.split('/')[0]];if(!Object.keys(bx.breakout).length)delete bx.breakout;}else bx.breakout[p.split('/')[0]]={legs,speed:sp};},`Breakout process completed on ${cliName(d,p)}.`);}
 if((m=line.match(/^config interface ip remove (\S+)$/i))){
  const ifTok=m[1];
  if(/^eth0$/i.test(ifTok))return edit(x=>{const mg=(x as {mgmt?:{ip?:string;mask?:string}}).mgmt;if(mg){delete mg.ip;delete mg.mask;}if(x.ifaces?.Mgmt0){delete x.ifaces.Mgmt0.ip;delete x.ifaces.Mgmt0.mask;}});
  const lm=ifTok.match(/^Loopback(\d+)$/i);
  if(lm)return edit(x=>{if(x.loopbacks)delete x.loopbacks[lm[1]];});
  const vm=ifTok.match(/^Vlan(\d+)$/i);
  if(vm)return edit(x=>{if(x.svis)delete x.svis[vm[1]];});
  const p=slotOf(d,ifTok);if(!p)return out(`Error: Interface name ${ifTok} is invalid!`);
  return edit(x=>{if(x.ifaces?.[p]){delete x.ifaces[p].ip;delete x.ifaces[p].mask;delete x.ifaces[p].routed;delete x.ifaces[p].ospfArea;}});
 }
 if((m=line.match(/^config interface ip (add|remove) (\S+) (\S+)(?: (\S+))?$/))){
  const act=m[1],ifTok=m[2],c=parseCidr(m[3]),gw=m[4];if(!c)return out(`Error: IP address ${m[3]} is invalid!`);
  if(/^eth0$/i.test(ifTok))return edit(x=>{const mg=((x as {mgmt?:{ip?:string;mask?:string;gateway?:string}}).mgmt??={});x.ifaces??={};if(act==='remove'){delete mg.ip;delete mg.mask;if(x.ifaces.Mgmt0){delete x.ifaces.Mgmt0.ip;delete x.ifaces.Mgmt0.mask;}}else{mg.ip=c.ip;mg.mask=c.mask;if(gw&&isIp(gw))mg.gateway=gw;if(rawPorts(d).includes('Mgmt0'))x.ifaces.Mgmt0={...(x.ifaces.Mgmt0??{}),ip:c.ip,mask:c.mask};}});
  const lm=ifTok.match(/^Loopback(\d+)$/i);
  if(lm)return edit(x=>{x.loopbacks??={};if(act==='remove')delete x.loopbacks[lm[1]];else x.loopbacks[lm[1]]={...(x.loopbacks[lm[1]]??{}),ip:c.ip,mask:c.mask};});
  const vm=ifTok.match(/^Vlan(\d+)$/i);
  if(vm)return edit(x=>{x.vlans??={};x.vlans[vm[1]]??=`Vlan${vm[1]}`;x.svis??={};if(act==='remove')delete x.svis[vm[1]];else x.svis[vm[1]]={...(x.svis[vm[1]]??{}),ip:c.ip,mask:c.mask};});
  const p=slotOf(d,ifTok);if(!p)return out(`Error: Interface name ${ifTok} is invalid!`);
  return edit((x,pp)=>{x.ifaces??={};if(act==='remove'){delete x.ifaces[p]?.ip;delete x.ifaces[p]?.mask;}else{x.ifaces[p]={...(x.ifaces[p]??{}),ip:c.ip,mask:c.mask,routed:true};delete pp[p];if(gw&&isIp(gw))x.routes=[...(x.routes??[]).filter(r=>r.prefix!=='0.0.0.0'),{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:gw}];}});
 }
 if((m=line.match(/^config vlan (add|del) (\d+)$/))){const v=+m[2];if(v<1||v>4094)return out('Error: VLAN ID must be in range 1..4094');return edit((x,pp)=>{x.vlans??={};if(m![1]==='del'){delete x.vlans[String(v)];for(const [k,pr] of Object.entries(pp))if(pr.mode==='access'&&pr.vlan===v)delete pp[k];}else x.vlans[String(v)]??=`Vlan${v}`;});}
 if((m=line.match(/^config vlan description (\d+) (.+)$/))){const v=+m[1];if(v<1||v>4094)return out('Error: VLAN ID must be in range 1..4094');return edit(x=>{(x.vlans??={})[String(v)]=m![2].replace(/^"|"$/g,'');});}
 if((m=line.match(/^config vlan member add(?: (-u|--untagged))? (\d+) (\S+)$/))){const untag=Boolean(m[1]),v=+m[2],p=slotOf(d,m[3]);if(!p)return out(`Error: Interface name ${m[3]} is invalid!`);return edit((x,pp)=>{if(!x.vlans?.[String(v)]&&v!==1)return `Error: Vlan${v} doesn't exist`;if(x.ifaces?.[p]?.ip)return `Error: ${cliName(d,p)} has IP address configured`;if(untag)pp[p]={mode:'access',vlan:v};else{const cur=pp[p];const al=cur?.mode==='trunk'?[...new Set([...cur.allowed,v])].sort((a,z)=>a-z):cur?.mode==='access'?[...new Set([cur.vlan,v])].sort((a,z)=>a-z):[v];pp[p]={mode:'trunk',allowed:al};if(cur?.mode==='access')(x.ifaces??={})[p]={...(x.ifaces[p]??{}),nativeVlan:cur.vlan};}});}
 if((m=line.match(/^config vlan member del (\d+) (\S+)$/))){const v=+m[1],p=slotOf(d,m[2]);if(!p)return out(`Error: Interface name ${m[2]} is invalid!`);return edit((_x,pp)=>{const cur=pp[p];if(cur?.mode==='access'&&cur.vlan===v)delete pp[p];else if(cur?.mode==='trunk'){const rem=cur.allowed.filter(x=>x!==v);if(rem.length)pp[p]={mode:'trunk',allowed:rem};else delete pp[p];}});}
 if((m=line.match(/^config portchannel (add|del) PortChannel(\d+)$/i)))return edit(x=>{x.portChannels??={};if(m![1]==='del')delete x.portChannels[m![2]];else x.portChannels[m![2]]??={};});
 if((m=line.match(/^config portchannel member (add|del) PortChannel(\d+) (\S+)$/i))){const p=slotOf(d,m[3]);if(!p)return out(`Error: Interface ${m[3]} is invalid!`);return edit(x=>{x.ifaces??={};if(m![1]==='del')delete x.ifaces[p]?.channelGroup;else(x.ifaces[p]??={}).channelGroup={id:+m![2],mode:'active'};});}
 if((m=line.match(/^config route (add|del) prefix (\S+) nexthop (\S+)$/))){const c=parseCidr(m[2]);if(!c||!isIp(m[3]))return out('Error: Invalid prefix or nexthop');return edit(x=>{const pfx=netOf(c.ip,c.mask);x.routes=(x.routes??[]).filter(r=>!(r.prefix===pfx&&r.mask===c.mask&&r.nextHop===m![3]));if(m![1]==='add')x.routes.push({prefix:pfx,mask:c.mask,nextHop:m![3]});});}
 if((m=line.match(/^config bgp remove neighbor (\S+)$/)))return edit(x=>{if(x.bgp)x.bgp.neighbors=x.bgp.neighbors.filter(y=>y.ip!==m![1]);});
 if(/^config bgp (startup|shutdown) /.test(line))return out('');
 if((m=line.match(/^config ntp (add|del) (\S+)$/)))return edit(x=>{const sv=(x.services??={});const cur=sv.ntp?.servers??[];sv.ntp={...sv.ntp,servers:m![1]==='del'?cur.filter(y=>y!==m![2]):[...new Set([...cur,m![2]])]};});
 if((m=line.match(/^config syslog (add|del) (\S+)$/)))return edit(x=>{const sv=(x.services??={});const cur=sv.syslog?.hosts??[];sv.syslog={...sv.syslog,hosts:m![1]==='del'?cur.filter(y=>y!==m![2]):[...new Set([...cur,m![2]])]};});
 if((m=line.match(/^config snmp community (add|replace) (\S+) (ro|rw)$/i)))return edit(x=>{const sv=(x.services??={});sv.snmp={...(sv.snmp??{communities:[]}),communities:[...(sv.snmp?.communities??[]).filter(c=>c.name!==m![2]),{name:m![2],mode:m![3].toLowerCase() as 'ro'|'rw'}]};});
 if((m=line.match(/^config vrf (add|del) (\S+)$/)))return edit(x=>{const vs=((x as {vrfs?:Record<string,object>}).vrfs??={});if(m![1]==='del')delete vs[m![2]];else vs[m![2]]={};});
 if((m=line.match(/^config acl add table (\S+)(?: \S+)*$/)))return edit(x=>{(x.acls??={})[m![1]]??={type:'extended',rules:[]};});
 if((m=line.match(/^config acl remove table (\S+)$/)))return edit(x=>{delete x.acls?.[m![1]];});
 if(/^config (qos reload|sflow .+)$/.test(line))return edit(x=>{if(/^config sflow enable/.test(line))x.sflow={...(x.sflow??{}),enabled:true};if(/^config sflow disable/.test(line))x.sflow={...(x.sflow??{}),enabled:false};});
 if((m=line.match(/^useradd (?:-m )?(?:-G \S+ )?(?:-s \S+ )?(\S+)$/)))return edit(x=>{x.users=[...(x.users??[]).filter(u=>u.name!==m![1]),{name:m![1],privilege:15,secret:'sonic-admin'}];});
 if((m=line.match(/^echo ["']?([^:"']+):([^"']+)["']?\s*\|\s*(?:sudo\s+)?chpasswd$/)))return edit(x=>{x.users=[...(x.users??[]).filter(u=>u.name!==m![1]),{name:m![1],privilege:15,secret:m![2]}];});
 if(/^install -d /.test(line))return out('');
 if(/^sed -i .*\/etc\/ssh\/sshd_config/.test(line))return edit(x=>{(x.services??={}).ssh={enabled:true,version:2};});
 if(/^systemctl (enable|restart|reload|status) (ssh|sshd|ntp|chrony|snmp|lldpd?)$/.test(line))return edit(x=>{if(/ssh/.test(line)){(x.services??={}).ssh={enabled:true,version:2};}},/status/.test(line)?'● active (running)':'');
 if(/^sonic-db-cli CONFIG_DB hset "PORT\|([^"]+)" description "([^"]*)"$/.test(line)){const k=line.match(/^sonic-db-cli CONFIG_DB hset "PORT\|([^"]+)" description "([^"]*)"$/)!;const p=slotOf(d,k[1]);if(!p)return out(`Error: Invalid port ${k[1]}`);return edit(x=>{(x.ifaces??={})[p]={...(x.ifaces[p]??{}),description:k[2]};});}
 if(/^config /.test(line))return out(`Error: No such command "${line.slice(7)}". Try: config interface | config vlan | config route | config hostname | config save`);

 // Linux shell utilities on the SONiC host
 if(line==='hostname')return out(hostLabel(d).toLowerCase());
 if(line==='docker ps'||line==='docker container ls')return out(table(['CONTAINER ID','IMAGE','COMMAND','STATUS','NAMES'],[['4a8d2c1b9e01','docker-syncd:latest','"/usr/bin/supervisord"','Up 14 days','syncd'],['7c1e9f03a412','docker-orchagent:latest','"/usr/bin/supervisord"','Up 14 days','swss'],['3e90a1b82d14','docker-fpm-frr:latest','"/usr/bin/supervisord"','Up 14 days','bgp'],['8b21c4e91f03','docker-lldp:latest','"/usr/bin/supervisord"','Up 14 days','lldp'],['1d74a8c02b55','docker-platform-monitor:latest','"/usr/bin/supervisord"','Up 14 days','pmon'],['6f03e2d19a44','docker-database:latest','"/usr/bin/supervisord"','Up 14 days','database']]));
 if(/^docker stats/.test(line))return out(table(['NAME','CPU %','MEM USAGE / LIMIT','MEM %'],[['syncd','1.20%','512MiB / 32GiB','1.56%'],['swss','0.85%','288MiB / 32GiB','0.88%'],['bgp','0.44%','196MiB / 32GiB','0.60%']]));
 if(line==='uname -r')return out('6.1.0-22-2-amd64');
 if(line==='uname -a')return out(`Linux ${hostLabel(d).toLowerCase()} 6.1.0-22-2-amd64 #1 SMP PREEMPT_DYNAMIC Debian 6.1.94-1 x86_64 GNU/Linux`);
 if(line==='uptime')return out(` ${new Date().toTimeString().slice(0,8)} up 14 days,  3:22,  1 user,  load average: 0.34, 0.29, 0.25`);
 if((m=line.match(/^id(?: (\S+))?$/))){const u=m[1]??'admin';return out(u==='admin'||(extOf(d).users??[]).some(x=>x.name===u)?`uid=1000(${u}) gid=1000(${u}) groups=1000(${u}),27(sudo),999(docker)`:`id: ‘${u}’: no such user`);}
 if(/^ip (-br )?(a|addr|address)( show)?$/.test(line)){
  const n0=extOf(d),mg0=(n0 as {mgmt?:{ip?:string;mask?:string}}).mgmt,ethIp=mg0?.ip??n0.ifaces?.Mgmt0?.ip,ethMask=mg0?.mask??n0.ifaces?.Mgmt0?.mask,ethUp=!d.disabled.includes('Mgmt0');
  if(line.includes('-br '))return out(['lo               UNKNOWN        127.0.0.1/8 ::1/128',`eth0             ${(ethUp?'UP':'DOWN').padEnd(14)} ${ethIp&&ethMask?`${ethIp}/${mask2len(ethMask)}`:''}`,...ports(d).map(p=>{const c=n0.ifaces?.[p];return `${cliName(d,p).padEnd(16)} ${(portStat(b,d,p).state==='up'?'UP':'DOWN').padEnd(14)} ${c?.ip?`${c.ip}/${mask2len(c.mask!)}`:''}`;})].join('\n'));
  const L=['1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN','    inet 127.0.0.1/8 scope host lo',`2: eth0: <BROADCAST,MULTICAST${ethUp?',UP,LOWER_UP':''}> mtu 1500 state ${ethUp?'UP':'DOWN'}`,`    link/ether ${fmtMac(macFor(d.id,'mgmt'))} brd ff:ff:ff:ff:ff:ff`,...(ethIp&&ethMask?[`    inet ${ethIp}/${mask2len(ethMask)} scope global eth0`]:[])];
  ports(d).forEach((p,i)=>{const c=n0.ifaces?.[p],up=portStat(b,d,p).state==='up';L.push(`${i+3}: ${cliName(d,p)}: <BROADCAST,MULTICAST${up?',UP,LOWER_UP':''}> mtu ${c?.mtu??9100} state ${up?'UP':'DOWN'}`,`    link/ether ${fmtMac(macFor(d.id,''))} brd ff:ff:ff:ff:ff:ff`,...(c?.ip?[`    inet ${c.ip}/${mask2len(c.mask!)} scope global ${cliName(d,p)}`]:[]));});
  return out(L.join('\n'));
 }
 if(/^ip (r|route)( show)?$/.test(line)){
  const g=routeGroups(b,d,rt),proto=(c:string)=>c==='B'?'bgp':c==='O'?'ospf':c==='C'?'kernel':'static';
  return out([...g].map(([k,rs])=>{const pfx=k==='0.0.0.0/0'?'default':k;if(rs[0].code==='C')return `${pfx} dev ${ifn(d,rs[0].iface)} proto kernel scope link`;if(rs.length===1)return `${pfx} via ${rs[0].nextHop} dev ${ifn(d,rs[0].iface)} proto ${proto(rs[0].code)} metric 20`;return [`${pfx} proto ${proto(rs[0].code)} metric 20`,...rs.map(r=>`\tnexthop via ${r.nextHop} dev ${ifn(d,r.iface)} weight 1`)].join('\n');}).join('\n'));
 }
 if(/^ip (n|neigh|neighbor)( show)?$/.test(line)){const a=(rt?.arp(b,d.id)??[]).filter(r=>r.type!=='self');return out(a.map(r=>`${r.ip} dev ${ifn(d,r.iface)} lladdr ${fmtMac(r.mac)} REACHABLE`).join('\n'));}
 if((m=line.match(/^ping (?:-c (\d+) )?(\S+)$/))){if(!rt)return out('ping: network simulation engine not loaded');const ip=isIp(m[2])?m[2]:rt.resolve(b,m[2]);if(!ip)return out(`ping: ${m[2]}: Name or service not known`);const c=Number(m[1]??4),r=rt.ping(b,d.id,ip,{count:c}),t=pingTally(r.events,d.id,c,r.ok);
  return out([`PING ${ip} (${ip}) 56(84) bytes of data.`,...Array.from({length:t.replies},(_,i)=>`64 bytes from ${ip}: icmp_seq=${i+1} ttl=64 time=0.${300+i*17} ms`),'',`--- ${ip} ping statistics ---`,`${c} packets transmitted, ${t.replies} received, ${Math.round((c-t.replies)/c*100)}% packet loss, time ${c*1000-996}ms`].join('\n'),b,{events:r.events});}
 if((m=line.match(/^traceroute (\S+)$/))){if(!rt)return out('traceroute: engine not loaded');const ip=isIp(m[1])?m[1]:rt.resolve(b,m[1]);if(!ip)return out(`${m[1]}: Name or service not known`);const r=rt.traceroute(b,d.id,ip);return out([`traceroute to ${ip} (${ip}), 30 hops max, 60 byte packets`,...hopsFrom(r.output,r.events,r).map((h,i)=>` ${i+1}  ${h?`${h} (${h})  0.412 ms  0.388 ms  0.371 ms`:'* * *'}`)].join('\n'),b,{events:r.events});}
 if(line==='help'||line==='?')return out(['SONiC CLI — common commands:','  show version | show platform summary | show interfaces status | show interfaces transceiver eeprom','  show ip interfaces | show ip route | show ip bgp summary | show vlan brief | show mac | show lldp table','  sudo config interface <startup|shutdown|ip|speed|mtu|fec|description|breakout> …','  sudo config vlan <add|del|member> … | sudo config route <add|del> … | sudo config save -y','  vtysh        enter the FRRouting shell (configure terminal, router bgp, router ospf)'].join('\n'));
 if(/^(exit|logout)$/.test(line))return out('logout');
 if(/^(enable|configure terminal|conf t)$/.test(line))return out(`-bash: ${line.split(' ')[0]}: command not found\nTip: SONiC uses \`sudo config …\` from bash, or \`vtysh\` for the FRRouting \`configure terminal\` CLI.`);
 return out(`-bash: ${line.split(' ')[0]}: command not found`);
}
