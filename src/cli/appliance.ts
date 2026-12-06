/* Access points, controller-managed and consumer gear:
   - Cisco AP (CW9166I): `>`/`#`, show version/ip interface brief/dot11 associations/wlan summary/capwap ip config,
     `capwap ap ip address|default-gateway|hostname`, AireOS-style `config ap name` / `config wlan …` → net.ssids
   - Aruba Instant AP (AP-635): `configure terminal`, `wlan ssid-profile` (essid/vlan/opmode/wpa-passphrase), `ip-address`, show aps/clients/network
   - FortiAP: `cfg -s|-a K=V|-c`, managed by a FortiGate
   - UniFi (U6, UDM Pro, USW): controller-managed UniFi OS shell (`info`, `set-inform`, `ip a`)
   - Consumer Wi-Fi router (Archer): web-UI managed, minimal status only; ONT: no user CLI */
import {ports,type Board,type Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import {flavorOf,extOf,cloneNet,patchDevice,isIp,isMask,mask2len,hostLabel,serialOf,uptimeOf,type NetExt} from './common.ts';
import {fmtMac,macFor} from '../portTelemetry.ts';
import type {CliSession,CliResult} from './ios.ts';

type Wlan={profile:string;ssid:string;vlan:number;security:'open'|'wpa2'|'wpa3';psk?:string;enabled:boolean};
type ApExt=NetExt&{wlans?:Record<string,Wlan>;inform?:string;fapCfg?:Record<string,string>};
type Reply={type?:string;ttl?:number;rtt?:number};
export type CliAccess='cli'|'shell'|'webui'|'controller'|'none';
/** How a device is managed from the console: full CLI, host shell, controller-managed shell, web UI only, or no CLI. */
export function cliAccess(d:Device):CliAccess{const f=flavorOf(d);if(d.kind==='patch'||d.kind==='power'||f==='none')return 'none';if(f==='webui')return 'webui';if(f==='unifi'||f==='meraki'||f==='nvos'||/^u\d|^uap|^u6/.test(String(d.modelKey??'')))return 'controller';if(f==='host')return 'shell';return 'cli';}
export const hasCli=(d:Device)=>cliAccess(d)!=='none';
const apStyle=(d:Device):'cisco'|'aruba'|'unifi'|'forti'=>{const m=String(d.modelKey??'');return /^ap-\d/.test(m)?'aruba':/^(u\d|u6|uap)/.test(m)?'unifi':/^fap/.test(m)?'forti':'cisco';};
export function appliancePrompt(d:Device,s:CliSession):string{const f=flavorOf(d),h=hostLabel(d);
 if(f==='none')return '';if(f==='webui'||f==='meraki')return `${h}>`;if(f==='nvos')return `admin@${h.toLowerCase()}:~$`;
 if(f==='unifi')return d.kind==='switch'||d.kind==='ap'?`${h}-US.v7.1.26#`:`root@${h}:~#`;
 const st=apStyle(d);if(st==='unifi')return `${h}-BZ.v6.6.77#`;if(st==='forti')return `${h} #`;if(st==='aruba')return s.mode==='exec'||s.mode==='user'?`${h}#`:s.mode==='line'?`${h}(SSID Profile "${s.pool??''}")#`:`${h}(config)#`;
 return s.mode==='user'?`${h}>`:`${h}#`;}
const clientsOf=(b:Board,d:Device)=>{const ss=(extOf(d).ssids??[]).map(x=>x.name);return b.devices.filter(x=>x.net?.wifi&&(x.net.wifi.ap===d.id||(!x.net.wifi.ap&&ss.includes(x.net.wifi.ssid))));};
const syncSsids=(n:ApExt)=>{n.ssids=Object.values(n.wlans??{}).filter(w=>w.enabled).map(w=>({name:w.ssid,vlan:w.vlan,security:w.security,...(w.psk?{psk:w.psk}:{})}));};
export function runAppliance(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const f=flavorOf(d);const line=raw.trim().replace(/\s+/g,' ');const s:CliSession={...session,history:line?[...(session.history??[]),line].slice(-50):session.history};
 const out=(output:string,board=b,next:Partial<CliSession>={},extra:Partial<CliResult>={}):CliResult=>({board,session:{...s,...next},output,...extra});
 if(f==='none')return out(`${hostLabel(d)} has no user CLI: an ONT is provisioned by the ISP (OMCI / TR-069). Check its PON and LAN LEDs, or the router behind it.`);
 if(!line)return out('');
 const n0=extOf(d) as ApExt;const h=n0.host;let m:RegExpMatchArray|null;
 const edit=(fn:(n:ApExt)=>string|void,next:Partial<CliSession>={},name?:string):CliResult=>{const n=cloneNet(d) as ApExt;const msg=fn(n);if(typeof msg==='string'&&msg.startsWith('%'))return out(msg);return out(msg??'',patchDevice(b,d.id,{net:n,...(name?{name}:{})}),next);};
 const ipLine=`${h?.ip??n0.lease?.ip??'0.0.0.0'}`;
 const ping=(target:string,style:'ios'|'linux'):CliResult=>{if(!rt)return out('% network engine not loaded');const r=rt.ping(b,d.id,target,{count:style==='ios'?5:4});const reps=((r as {replies?:Reply[]}).replies)??[];const good=reps.filter(x=>x.type==='echo-reply');const c=style==='ios'?5:4;
  return out(style==='ios'?`Type escape sequence to abort.\nSending ${c}, 100-byte ICMP Echos to ${target}, timeout is 2 seconds:\n${reps.map(x=>x.type==='echo-reply'?'!':'.').join('').padEnd(c,'.')}\nSuccess rate is ${Math.round(good.length/c*100)} percent (${good.length}/${c})`
   :[`PING ${target} (${target}): 56 data bytes`,...good.map((x,i)=>`64 bytes from ${target}: seq=${i} ttl=${x.ttl??64} time=${(x.rtt??1).toFixed(3)} ms`),'',`--- ${target} ping statistics ---`,`${c} packets transmitted, ${good.length} packets received, ${Math.round((c-good.length)/c*100)}% packet loss`].join('\n'),b,{},{events:r.events});};
 if(f==='nvos'){const isTray=/nvswitch/.test(String(d.modelKey));
  if(line==='nv show system')return out(['            operational','----------  --------------------------------',`hostname    ${hostLabel(d)}`,`product     ${isTray?'NVIDIA GB300 NVLink Switch Tray (NVLink 5)':'NVIDIA Quantum-X800 Q3400 (XDR InfiniBand)'}`,`version     NVOS 25.02.2002`,`uptime      ${uptimeOf(d).text}`,`managed-by  ${isTray?'NMX-M / NVLink fabric manager':'UFM Enterprise (subnet manager)'}`].join('\n'));
  if(line==='nv show interface'||line==='nv show interface ib')return out(['Interface  State  Speed   Type  Remote',...ports(d).slice(0,8).map((p,i)=>`${(isTray?`nvl${i+1}`:`sw1p${i+1}`).padEnd(10)} ${(b.cables.some(c=>(c.a.device===d.id&&c.a.port===p)||(c.b.device===d.id&&c.b.port===p))?'up':'down').padEnd(6)} ${(isTray?'NVL5':'XDR').padEnd(7)} ${isTray?'nvlink':'ib'}`)].join('\n'));
  if(line==='nv show ib sm'||line==='sminfo')return out(isTray?'NVLink switches have no InfiniBand subnet manager (managed by NMX-M).':'sminfo: sm lid 1 sm guid 0xb83fd2030012ab01, activity count 18421 priority 15 state 3 SMINFO_MASTER (UFM Enterprise)');
  if(line==='help'||line==='nv'||line==='?')return out(`${hostLabel(d)} runs NVIDIA NVOS. Routing/fabric configuration is done by ${isTray?'NMX-M (NVLink fabric manager)':'UFM (InfiniBand subnet manager)'}, not per-port CLI.\nCommands: nv show system | nv show interface | nv show ib sm`);
  if(/^(nv set|nv config|configure|conf t|interface|ip )/.test(line))return out(`Error: ${hostLabel(d)} is fabric-managed: ${isTray?'NVLink partitions and routing are pushed by NMX-M':'InfiniBand routing, partitions (PKeys) and QoS are pushed by UFM / the subnet manager'}. Use the Config tab.`);
  return out(`Error: Invalid command: ${line}. Type 'help'.`);}
 if(f==='meraki'){
  if(/^(show )?(status|system)$/.test(line)||line==='show'||line==='help'||line==='?')return out([`${hostLabel(d)} — Cisco Meraki, cloud-managed from the Meraki dashboard (no local configuration CLI).`,'',`Model        : ${String(d.modelKey).toUpperCase()}`,`Serial       : Q2XX-${serialOf(d,'').slice(0,4)}-${serialOf(d,'').slice(4,8)}`,`Firmware     : ${d.kind==='switch'?'MS 16.9':'MX 18.211'}`,`Uplink IP    : ${ipLine}`,`Dashboard    : ${n0.inform?'connected':'not claimed — add the serial to a dashboard network'}`,'','Configure VLANs, ports, routing and security in the Config tab (dashboard view).'].join('\n'));
  return out(`${hostLabel(d)} is cloud-managed from the Meraki dashboard and has no configuration CLI. Type 'status' for the local status page summary.`);}
 if(f==='webui'){
  if(/^(show )?(status|system)$/.test(line)||line==='show'||line==='help'||line==='?')return out([`${hostLabel(d)} — managed through its web interface (http://${n0.ifaces?Object.values(n0.ifaces).find(x=>x.ip&&/^192\.168\./.test(x.ip))?.ip??'192.168.0.1':'192.168.0.1'}). Use the Config tab for WAN, LAN, Wi-Fi and DHCP settings.`,'',`Model         : ${String(d.modelKey)}`,`Firmware      : 1.3.2 Build 20260514 rel.61012`,`Uptime        : ${uptimeOf(d).text}`,...Object.entries(n0.ifaces??{}).filter(([,x])=>x.ip).map(([k,x])=>`${k.padEnd(14)}: ${x.ip}/${mask2len(x.mask!)}`),`Wi-Fi         : ${(n0.ssids??[]).map(x=>`${x.name} (${x.security})`).join(', ')||'not configured'}`,`DHCP server   : ${(n0.dhcpPools??[]).length?'on':'off'}`].join('\n'));
  return out(`This device has no command-line configuration: it is managed through its web interface (Config tab). Type 'status' for a summary.`);}
 if(f==='unifi'||apStyle(d)==='unifi'){
  if(line==='info'||line==='mca-cli-op info')return out(['',`Model:       ${String(d.modelKey).toUpperCase()}`,`Version:     ${d.kind==='ap'?'6.6.77.15402':'4.0.21.9965'}`,`MAC Address: ${fmtMac(macFor(d.id,'Cu1'))}`,`IP Address:  ${ipLine}`,`Hostname:    ${hostLabel(d)}`,`Uptime:      ${uptimeOf(d).days*86400} seconds`,`NTP:         Synchronized`,'',`Status:      ${n0.inform?`Connected (${n0.inform})`:'Not Adopted (http://unifi:8080/inform)'}`].join('\n'));
  if((m=line.match(/^set-inform (http:\/\/\S+:8080\/inform)$/)))return edit(n=>{n.inform=m![1];return `\nAdoption request sent to '${m![1]}'.\n1. please adopt it on the controller\n2. issue the set-inform command again\n3. <inform_url> will be saved after device is successfully managed`;});
  if(line==='set-inform'||/^set-inform /.test(line))return out('Usage: set-inform http://<controller-ip>:8080/inform');
  if(/^(ip a|ip addr|ip addr show|ifconfig)$/.test(line))return out(`1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN\n    inet 127.0.0.1/8 scope host lo\n2: ${d.kind==='ap'?'eth0':'br0'}: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc fq_codel state UP\n    link/ether ${fmtMac(macFor(d.id,'Cu1')).toLowerCase()} brd ff:ff:ff:ff:ff:ff\n${h?.ip||n0.lease?.ip?`    inet ${ipLine}/${mask2len(h?.mask??n0.lease?.mask??'255.255.255.0')} brd + scope global ${d.kind==='ap'?'eth0':'br0'}`:''}`);
  if(line==='ip route')return out(h?.gateway||n0.lease?.gateway?`default via ${h?.gateway??n0.lease?.gateway} dev br0`:'');
  if(line==='ubnt-device-info summary')return out([`Model:         ${String(d.modelKey)}`,`Serial:        ${serialOf(d,'')}`,`Firmware:      ${d.kind==='ap'?'6.6.77':'4.0.21'}`].join('\n'));
  if((m=line.match(/^ping (\S+)$/)))return ping(m[1],'linux');
  if(line==='help')return out('UniFi devices are configured from the UniFi Network application (controller).\nShell commands: info, set-inform <url>, ip a, ip route, ping <host>, ubnt-device-info summary');
  return out(`-sh: ${line.split(' ')[0]}: not found\nTip: UniFi gear is controller-managed — adopt it with set-inform, then configure it in the Config tab.`);}
 const st=apStyle(d);
 if(st==='forti'){
  if(line==='cfg -s'){const c=n0.fapCfg??{};return out([`ADDR_MODE:=${h?.mode==='static'?'STATIC':'DHCP'}`,`AP_IPADDR:=${h?.ip??'192.168.1.2'}`,`AP_NETMASK:=${h?.mask??'255.255.255.0'}`,`IPGW:=${h?.gateway??'192.168.1.1'}`,`DNS_SERVER:=${h?.dns??'208.91.112.53'}`,`AC_DISCOVERY_TYPE:=${c.AC_DISCOVERY_TYPE??'0'}`,`AC_IPADDR_1:=${c.AC_IPADDR_1??''}`,`WTP_NAME:=${hostLabel(d)}`].join('\n'));}
  if((m=line.match(/^cfg -a (\w+)=(\S*)$/))){const k=m[1],v=m[2];const nh={...(h??{mode:'dhcp' as const})};if(k==='ADDR_MODE'){if(!/^(STATIC|DHCP)$/.test(v))return out(`Invalid value ${v} for ADDR_MODE`);nh.mode=v==='STATIC'?'static':'dhcp';}else if(k==='AP_IPADDR'||k==='IPGW'||k==='DNS_SERVER'){if(!isIp(v))return out(`Invalid IP address ${v}`);if(k==='AP_IPADDR')nh.ip=v;else if(k==='IPGW')nh.gateway=v;else nh.dns=v;}else if(k==='AP_NETMASK'){if(!isMask(v))return out(`Invalid netmask ${v}`);nh.mask=v;}else if(k==='WTP_NAME')return edit(()=>{},{},v);
   return edit(n=>{if(['ADDR_MODE','AP_IPADDR','AP_NETMASK','IPGW','DNS_SERVER'].includes(k))n.host=nh;else{n.fapCfg={...n.fapCfg,[k]:v};}});}
  if(line==='cfg -c')return out('Configuration saved.');
  if(line==='get system status'||line==='info')return out([`Version: FortiAP-${String(d.modelKey).replace(/^fap-/,'').toUpperCase()} v7.4.2,build0634,240201 (GA)`,`Serial-Number: FP231F${serialOf(d,'').slice(0,8)}`,`Hostname: ${hostLabel(d)}`,`IP: ${ipLine}`,`Managed by: ${n0.fapCfg?.AC_IPADDR_1?`FortiGate ${n0.fapCfg.AC_IPADDR_1}`:'not managed (discovery)'}`].join('\n'));
  if((m=line.match(/^ping (\S+)$/)))return ping(m[1],'linux');
  return out(`${line.split(' ')[0]}: command not found\nTip: FortiAP local settings use cfg -s / cfg -a KEY=VALUE / cfg -c; SSIDs are pushed by the managing FortiGate.`);}
 if(st==='aruba'){
  const inCfg=s.mode==='config'||s.mode==='line';
  if(/^(configure|conf)( t| terminal)?$/.test(line))return out('',b,{mode:'config'});
  if(line==='end')return out('',b,{mode:'exec',pool:undefined});
  if(line==='exit')return out('',b,{mode:s.mode==='line'?'config':'exec',pool:undefined});
  if(line==='commit apply'||line==='write memory')return out('committing configuration...\nconfiguration committed.');
  if(line==='show version')return out(`Aruba Operating System Software.\nArubaOS (MODEL: ${String(d.modelKey).toUpperCase()}), Version 8.12.0.1\nWebsite: http://www.arubanetworks.com\nAP uptime is ${uptimeOf(d).text}`);
  if(line==='show aps')return out(['','1 Access Points','---------------','Name               IP Address      Mode    Spectrum  Clients  Type     Mesh Role  2.4 Channel  5.0 Channel  Need Updated  Uptime',`${hostLabel(d).padEnd(19)}${ipLine.padEnd(16)}access  disable   ${String(clientsOf(b,d).length).padEnd(9)}${String(d.modelKey).toUpperCase().padEnd(9)}-          6            36E          No            ${uptimeOf(d).text}`].join('\n'));
  if(line==='show clients')return out(['','Client List','-----------','Name      IP Address    MAC Address        OS  ESSID      Access Point  Channel',...clientsOf(b,d).map(c=>`${hostLabel(c).padEnd(10)}${(c.net?.lease?.ip??c.net?.host?.ip??'0.0.0.0').padEnd(14)}${fmtMac(macFor(c.id,'Cu1')).padEnd(19)}    ${(c.net?.wifi?.ssid??'').padEnd(11)}${hostLabel(d).padEnd(14)}36E`),`Number of Clients   :${clientsOf(b,d).length}`].join('\n'));
  if(line==='show network'||line==='show summary')return out(['','Networks','--------','Profile Name  ESSID      Clients  Type      Band   Authentication Method  Key Management  IP Assignment  Status',...Object.values(n0.wlans??{}).map(w=>`${w.profile.padEnd(14)}${w.ssid.padEnd(11)}${'0'.padEnd(9)}employee  all    None                   ${(w.security==='open'?'None':w.security==='wpa3'?'WPA3-SAE':'WPA2-PSK').padEnd(16)}VLAN ${w.vlan}`.padEnd(30)+`  ${w.enabled?'Enabled':'Disabled'}`)].join('\n'));
  if(line==='show ip interface brief'||line==='show ip interface')return out(`Interface  IP Address / IP Netmask  Admin  Protocol\nbr0        ${ipLine} / ${h?.mask??n0.lease?.mask??'255.255.255.0'}  up     up`);
  if((m=line.match(/^ping (\S+)$/)))return ping(m[1],'linux');
  if(!inCfg)return out(`% Parse error: '${line.split(' ')[0]}'. Use 'configure terminal' to change settings.`);
  if((m=line.match(/^hostname (\S+)$/))&&s.mode==='config')return edit(()=>{},{},m[1]);
  if((m=line.match(/^ip-address (\S+) (\S+) (\S+)(?: (\S+))?(?: \S+)?$/))&&s.mode==='config'){if(!isIp(m[1])||!isMask(m[2])||!isIp(m[3]))return out('% Invalid IP address, netmask or gateway');return edit(n=>{n.host={mode:'static',ip:m![1],mask:m![2],gateway:m![3],...(m![4]&&isIp(m![4])?{dns:m![4]}:{})};});}
  if((m=line.match(/^wlan ssid-profile (\S+)$/))&&s.mode==='config')return edit(n=>{n.wlans??={};n.wlans[m![1]]??={profile:m![1],ssid:m![1],vlan:1,security:'open',enabled:true};syncSsids(n);},{mode:'line',pool:m[1]});
  if((m=line.match(/^no wlan ssid-profile (\S+)$/))&&s.mode==='config')return edit(n=>{delete n.wlans?.[m![1]];syncSsids(n);});
  if(s.mode==='line'){const k=s.pool!;
   if((m=line.match(/^essid (\S+)$/)))return edit(n=>{n.wlans![k].ssid=m![1];syncSsids(n);});
   if((m=line.match(/^vlan (\d+)$/)))return edit(n=>{n.wlans![k].vlan=+m![1];syncSsids(n);});
   if((m=line.match(/^opmode (opensystem|wpa2-psk-aes|wpa3-sae-aes|wpa2-aes|wpa3-aes-ccm-128)$/)))return edit(n=>{n.wlans![k].security=m![1]==='opensystem'?'open':m![1].startsWith('wpa3')?'wpa3':'wpa2';syncSsids(n);});
   if((m=line.match(/^wpa-passphrase (\S{8,63})$/)))return edit(n=>{n.wlans![k].psk=m![1];syncSsids(n);});
   if(/^wpa-passphrase /.test(line))return out('% WPA passphrase must be 8-63 characters.');
   if(line==='enable'||line==='disable')return edit(n=>{n.wlans![k].enabled=line==='enable';syncSsids(n);});
   if(/^(type employee|type guest|rf-band .+|dtim-period \d+)$/.test(line))return out('');}
  return out(`% Parse error: '${line.split(' ')[0]}'`);}
 // ---- Cisco AP
 if(line==='enable'||line==='en')return out('',b,{mode:'exec'});
 if(s.mode==='user'){if(/^(show version|show ip interface brief|ping \S+)$/.test(line)){/* allowed below */}else return out(`                ^\n% Invalid input detected at '^' marker.\nTip: type \`enable\` first.`);}
 if(line==='disable')return out('',b,{mode:'user'});
 if(line==='show version')return out([`Cisco AP Software, (ap1g7), C9166, RELEASE SOFTWARE`,`Technical Support: http://www.cisco.com/techsupport`,`Copyright (c) 1986-2026 by Cisco Systems, Inc.`,`ROM: Bootstrap program is U-Boot boot loader`,`BOOTLDR: U-Boot boot loader Version 108`,'',`${hostLabel(d)} uptime is ${uptimeOf(d).text}`,`Last reload time   : ${new Date(Date.now()-uptimeOf(d).days*86400000).toUTCString()}`,`cisco ${String(d.modelKey).toUpperCase()} ARMv8 Processor rev 4 (v8l) with 1797816/1171544K bytes of memory.`,`Processor board ID ${serialOf(d,'FJC')}`,`AP Running Image     : 17.12.3.0`,`Primary Boot Image   : 17.12.3.0`,`Backup Boot Image    : 17.9.4.27`,`AP Image type        : MOBILITY EXPRESS IMAGE`,`AP Configuration     : MOBILITY EXPRESS CAPABLE`,`1 Multi-Gigabit Ethernet interfaces`,`2 802.11 Radios`,`Base ethernet MAC Address            : ${fmtMac(macFor(d.id,'Cu1'))}`].join('\n'));
 if(line==='show ip interface brief')return out(`Interface                  IP-Address      Method Status                Protocol    Speed  Duplex\nwired0                     ${ipLine.padEnd(16)}${(h?.mode==='static'?'manual':'DHCP').padEnd(7)}up                    up          2500   full\nwired1                     unassigned      unset  administratively down down        auto   auto\nauxiliary-client           unassigned      unset  up                    up          1000   full`);
 if(line==='show capwap ip config')return out([`LWAPP Static IP Configuration`,`IP Address         ${h?.mode==='static'?h.ip:'0.0.0.0'}`,`IP netmask         ${h?.mode==='static'?h.mask:'0.0.0.0'}`,`Default Gateway    ${h?.mode==='static'?h.gateway??'0.0.0.0':'0.0.0.0'}`,`Domain             `,`Nameserver         ${h?.dns??'0.0.0.0'}`].join('\n'));
 if(line==='show wlan summary'||line==='show dot11 wlan'){const w=Object.entries(n0.wlans??{});return out([`Number of WLANs.................................. ${w.length}`,'','WLAN ID  WLAN Profile Name / SSID               Status    Interface Name        PMIPv6 Mobility','-------  -------------------------------------  --------  --------------------  ---------------',...w.map(([id,x])=>`${id.padEnd(9)}${`${x.profile} / ${x.ssid}`.padEnd(39)}${(x.enabled?'Enabled':'Disabled').padEnd(10)}${`vlan${x.vlan}`.padEnd(22)}none`)].join('\n'));}
 if(line==='show dot11 associations'||line==='show client summary'){const cs=clientsOf(b,d);return out([`Number of Clients................................ ${cs.length}`,'','MAC Address        SSID              IP Address       Device       Protocol  State',...cs.map(c=>`${fmtMac(macFor(c.id,'Cu1')).padEnd(19)}${(c.net?.wifi?.ssid??'').padEnd(18)}${(c.net?.lease?.ip??c.net?.host?.ip??'0.0.0.0').padEnd(17)}${hostLabel(c).padEnd(13)}802.11ax  Associated`)].join('\n'));}
 if(line==='show running-config'){const L=[`hostname ${hostLabel(d)}`];if(h?.mode==='static')L.push(`capwap ap ip address ${h.ip} ${h.mask}`,...(h.gateway?[`capwap ap ip default-gateway ${h.gateway}`]:[]));for(const [id,w] of Object.entries(n0.wlans??{}))L.push(`wlan ${w.profile} ${id} ${w.ssid}`,` client vlan ${w.vlan}`,...(w.security==='open'?[' no security wpa']:[` security wpa ${w.security==='wpa3'?'wpa3':'akm psk'}`,...(w.psk?[` security wpa psk set-key ascii 0 ********`]:[])]),w.enabled?' no shutdown':' shutdown');return out(L.join('\n'));}
 if((m=line.match(/^ping (\S+)$/)))return ping(m[1],'ios');
 if((m=line.match(/^capwap ap ip address (\S+) (\S+)$/))){if(!isIp(m[1])||!isMask(m[2]))return out('% Invalid IP address or mask');return edit(n=>{n.host={...(n.host??{}),mode:'static',ip:m![1],mask:m![2]};});}
 if((m=line.match(/^capwap ap ip default-gateway (\S+)$/))){if(!isIp(m[1]))return out('% Invalid gateway');return edit(n=>{n.host={...(n.host??{mode:'static'}),gateway:m![1]};});}
 if((m=line.match(/^capwap ap ip name-server (\S+)$/))){if(!isIp(m[1]))return out('% Invalid name server');return edit(n=>{n.host={...(n.host??{mode:'static'}),dns:m![1]};});}
 if(line==='clear capwap ap ip address')return edit(n=>{n.host={mode:'dhcp'};});
 if((m=line.match(/^capwap ap hostname (\S+)$/))||(m=line.match(/^config ap name (\S+)(?: \S+)?$/)))return edit(()=>{},{},m[1]);
 if((m=line.match(/^config wlan create (\d+) (\S+)(?: (\S+))?$/)))return edit(n=>{n.wlans??={};if(n.wlans[m![1]])return `% WLAN ${m![1]} already exists.`;n.wlans[m![1]]={profile:m![2],ssid:m![3]??m![2],vlan:1,security:'wpa2',enabled:false};syncSsids(n);});
 const wl=(id:string)=>n0.wlans?.[id]?undefined:out(`% WLAN ${id} does not exist (config wlan create ${id} <profile> <ssid>).`);
 if((m=line.match(/^config wlan interface (\d+) (?:vlan)?(\d+)$/)))return wl(m[1])??edit(n=>{n.wlans![m![1]].vlan=+m![2];syncSsids(n);});
 if((m=line.match(/^config wlan security wpa akm psk set-key ascii (\S+) (\d+)$/))){if(m[1].length<8)return out('% PSK must be 8-63 ASCII characters.');return wl(m[2])??edit(n=>{const w=n.wlans![m![2]];w.psk=m![1];if(w.security==='open')w.security='wpa2';syncSsids(n);});}
 if((m=line.match(/^config wlan security (wpa3|wpa2|open) (?:enable )?(\d+)$/)))return wl(m[2])??edit(n=>{n.wlans![m![2]].security=m![1] as Wlan['security'];syncSsids(n);});
 if((m=line.match(/^config wlan (enable|disable) (\d+)$/)))return wl(m[2])??edit(n=>{n.wlans![m![2]].enabled=m![1]==='enable';syncSsids(n);});
 if((m=line.match(/^config wlan delete (\d+)$/)))return wl(m[1])??edit(n=>{delete n.wlans![m![1]];syncSsids(n);});
 if(line==='write memory'||line==='save config')return edit(n=>{n.saved=true;return '[OK]';});
 return out(`${' '.repeat(appliancePrompt(d,s).length+1)}^\n% Invalid input detected at '^' marker.`);
}
