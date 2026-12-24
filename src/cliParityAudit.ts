/** Deterministic Brand & Model CLI Fulfillment + CLI <-> Logical Engine <-> UI Parity Harness (`v70`).
   Used by unit tests (`tests/cli-ui-parity.test.ts`, `tests/all-brands-cli-fulfillment.test.ts`) and daily
   device-rotation runs (`docs/DAILY-EXCELLENCE-PLAN.md`) to verify that every brand and model across all
   179 specs / 129 selectable models / 3 chassis references / 24 CLI flavors:
   1) answers its native version/status command AND the hand-picked operational & config commands listed below for its
      flavor / model (not the vendor's whole command reference: zero gaps means none of these is refused)
      with zero parser errors and zero uncaught exceptions,
   2) translates GUI `ConfigTab` actions (`hostname`, `interface description`, `shutdown` / `no shutdown`, `vlan`, `static route`)
      into real vendor CLI lines via `fromIosLines` with zero unexpected untranslated lines, and
   3) replays those exact vendor CLI lines through `runLiveCli` so `device.name`, `device.disabled`, `device.net.ifaces`,
      `device.net.vlans`, and `device.net.routes` update identically for both the logical engine and the UI Inspector. */
import {at,ports,type Board,type Device} from './board.ts';
import {dev,board} from './exercises/kit.ts';
import {applianceModels,references,type ApplianceModel} from './references.ts';
import {SPECS} from './specs/index.ts';
import {cliName,cliPortName,flavorOf,type Flavor} from './cli/common.ts';
import {cliAccess} from './cli/appliance.ts';
import {explainCommand} from './cli/coach.ts';
import {quickCommands} from './cli/complete.ts';
import {familyOf,fromIosLines} from './cli/intents.ts';
import {autocompleteCli,consoleStartCli,initialCli,runLiveCli} from './manage.ts';
import {createNetRuntime} from './net/engine.ts';

export type ParityGap={
 modelKey:string;
 flavor:Flavor;
 stage:'status-cmd'|'command-suite'|'quick-cmd'|'explain'|'tab-complete'|'intent-translate'|'cli-replay'|'ui-hostname'|'ui-description'|'ui-shutdown'|'ui-route'|'ui-vlan';
 detail:string;
};

export const CLI_ERROR_RE=/(^|\n)\s*(% Invalid|% Unrecognized|% Unknown|% Ambiguous|% Parse error|Unknown command|Syntax Error:|Syntax error:|Error: Invalid|Error: No such command|Error: The requested item|Error: unsupported|SHELL PARSER FAILURE|command parse error|bad command name|failure:|syntax error,|unknown command\.|-bash:|-sh:|is not recognized as an internal)/i;

/** Flavors whose configuration lives in a controller/GUI or hardware optical/OOB domain rather than IP/Ethernet port CLI. */
const CONTROLLER_OR_SPECIALIZED=new Set<Flavor>(['none','host','webui','meraki','unifi','ap','nvos','opengear','nodegrid','ise']);
const OPTICAL_L0_L1=new Set(['ciena-rls','ciena-waveserver-5','polatis-7000n']);

export function statusCommandFor(d:Device):string{
 const f=flavorOf(d),mk=String(d.modelKey??d.reference??'');
 if(f==='routeros')return '/system resource print';
 if(f==='f5')return 'show /sys version';
 if(f==='netcloud')return 'status system';
 if(f==='fortios')return 'get system status';
 if(f==='panos')return 'show system info';
 if(f==='nvue'||f==='nvos')return 'nv show system';
 if(f==='ciena')return mk.startsWith('polatis')?'show cross-connects':mk==='ciena-rls'?'show shelf':'software show';
 if(f==='opengear')return 'ogcli get system/hostname';
 if(f==='nodegrid')return 'show /system/about/';
 if(f==='unifi')return 'info';
 if(f==='meraki'||f==='webui')return 'status';
 if(f==='host'){
  if(d.kind==='phone'||/^(g\d-|camera)/i.test(mk))return 'status';
  return d.kind==='workstation'?'ipconfig /all':'ip -br addr';
 }
 if(f==='ap')return /^fap/.test(mk)?'get system status':/^u[67]/.test(mk)?'info':'show version';
 return 'show version';
}

/** Comprehensive real-world command suite tailored to each brand & model. */
export function brandModelCommandSuite(d:Device):(string|string[])[]{
 const f=flavorOf(d),mk=String(d.modelKey??d.reference??'').toLowerCase(),p0=ports(d).find(p=>!/^(Pwr|Out|Con|Usb|Sk|Ser|Mgmt)/.test(p));
 const if0=p0?cliName(d,p0):undefined;
 switch(f){
  case 'none':return [];
  case 'webui':return ['status','show status','help'];
  case 'meraki':return ['status','show status','show interfaces','show arp','show vlans','show routes'];
  case 'nvos':return /nvswitch/.test(mk)
   ?['nv show system','nv show platform','nv show platform environment','nv show interface','nv show nvlink','nv show partition','ibstat']
   :['nv show system','nv show platform','nv show platform environment','nv show interface','nv show ib sm','ibstat','ibswitches','ibhosts','ibnetdiscover','perfquery'];
  case 'nvue':return ['nv show system','nv show system cpu','nv show system memory','nv show system reboot','nv show platform','nv show platform transceiver','nv show platform environment fan','nv show platform environment psu','nv show platform environment temperature','nv show interface','nv show bridge domain br_default','nv show bridge domain br_default vlan','nv show bridge domain br_default stp','nv show bridge domain br_default mac-table','nv show vrf','nv show vrf default router rib ipv4 route','nv show vrf default router rib ipv6 route','nv show router ospf','nv show vrf default router nexthop','nv show qos roce','nv show qos pfc','nv show evpn','nv show lldp','nv show service ntp','nv show service ssh','nv show acl'];
  case 'sonic':return ['show version','show platform summary','show platform syseeprom','show platform psustatus','show platform fan','show platform temperature','show interfaces status','show interfaces description','show interfaces counters','show interfaces transceiver eeprom','show interfaces portchannel','show ip interfaces','show ipv6 interfaces','show ip route','show ipv6 route','show ip ospf neighbor','show isis neighbors','show bfd peers','show vlan brief','show mac','show arp','show ndp','show lldp table','show vrf','show acl table','show acl rule','show pfc counters','show queue counters','show ntp','show clock','show uptime','show users','show processes summary','show reboot-cause','show services','docker ps','show runningconfiguration all',['vtysh','configure terminal','router bgp 65100','bgp router-id 10.255.0.1','end','show ip bgp summary','exit']];
  case 'iosxr':return ['show version','show platform','show inventory','show environment','show redundancy','show ipv4 interface brief','show ipv6 interface brief','show interfaces brief','show interfaces description','show controllers optics','show route','show route summary','show route ipv6','show ospf neighbor','show isis neighbors','show isis database','show bfd session','show mpls ldp neighbor','show mpls forwarding','show l2vpn xconnect','show vrf all','show hsrp','show vrrp','show arp','show lldp neighbors','show cdp neighbors','show ntp status','show clock','show processes cpu','show memory summary','show users',['configure','vrf CUST-A','address-family ipv4 unicast','exit','exit','mpls ldp','exit','abort']];
  case 'junos':{
   const base:(string|string[])[]=['show version','show chassis hardware','show chassis environment','show chassis alarms','show chassis fpc','show chassis routing-engine','show system alarms','show system uptime','show system users','show system processes summary','show system storage','show system memory','show system ntp','show interfaces terse','show interfaces descriptions','show interfaces diagnostics optics','show route','show route summary','show route table inet6.0','show route forwarding-table','show ospf neighbor','show isis adjacency','show isis database','show bfd session','show arp','show ipv6 neighbors','show lldp neighbors','show firewall','show configuration','show system commit'];
   if(d.kind==='switch')base.push('show vlans','show ethernet-switching table','show spanning-tree bridge','show spanning-tree interface','show virtual-chassis');
   if(d.kind==='firewall'||/^srx/.test(mk))base.push('show security zones','show security policies','show security flow session','show security nat source rule all');
   if(d.kind==='router')base.push('show mpls lsp','show ldp neighbor','show rsvp neighbor','show evpn instance');
   return base;
  }
  case 'aruba':return ['show version','show system','show environment','show module','show inventory','show interface brief','show interface status','show interface description','show interface transceiver','show vlan','show spanning-tree','show lacp aggregates','show lacp interfaces','show vsx status','show mac-address-table','show arp','show ipv6 neighbors','show lldp neighbor-info','show cdp neighbor-info','show ip interface brief','show ipv6 interface brief','show ip route','show ipv6 route','show ip ospf neighbors','show isis neighbors','show bfd','show vrf','show access-list','show capacities','show ntp status','show ssh server','show clock','show user-list'];
  case 'panos':return ['show system info','show system resources','show system disk-space','show system environmentals','show system software status','show interface all','show interface hardware','show interface logical','show interface management','show routing route','show routing summary','show routing fib','show routing protocol ospf neighbor','show routing protocol bgp summary','show routing protocol bfd summary','show arp all','show mac all','show lldp neighbors all','show vlan all','show zone all','show session info','show session all','show running security-policy','show running nat-policy','show vpn ike-sa','show vpn ipsec-sa','show vpn flow','show vpn tunnel','show high-availability state','show ntp','show clock','show admins','show jobs all','show counter global'];
  case 'fortios':return d.kind==='switch'
   ?['get system status','get system interface','get switch interface','get switch vlan','diagnose switch physical-ports summary','diagnose switch physical-ports poe summary','diagnose switch mac-address list','diagnose switch-controller switch-info mac-table','diagnose switch trunk list','diagnose switch mclag info','diagnose switch poe status','get switch lldp neighbors-summary','show switch vlan','show switch interface']
   :['get system status','get system performance status','get system interface','get system interface physical','get system arp','get system ha status','get system session list','get system session status','get system admin','get system ntp','get system dns','get hardware status',...(if0?[`get hardware nic ${if0}`]:[]),'get router info routing-table all','get router info routing-table summary','get router info ospf neighbor','get router info bgp summary','get router info isis neighbor','get router info bfd neighbor','get vpn ipsec tunnel summary','get vpn ike gateway','get firewall policy','get system sdwan','diagnose sys top','diagnose hardware deviceinfo nic','diagnose ip arp list','diagnose netlink interface list','diagnose firewall iprope list'];
  case 'ftd':return ['show version','show managers','show network','show interface ip brief','show ipv6 interface brief','show route','show nat','show conn','show xlate','show arp','show cpu','show memory','show disk','show ntp','show time','show clock','show processes','show failover','show access-control-config','show vpn-sessiondb',['expert','uname -a','pmtool status','snort -V','exit'],['system support diagnostic-cli','show version','exit']];
  case 'f5':return ['show /sys version','show /sys hardware','show /sys cpu','show /sys memory','show /sys clock','show /sys license','show /sys performance all-stats','show /sys failover','show /cm sync-status','show /net interface','show /net vlan','show /net self','show /net route','show /net arp','show /net trunk','show /net lldp-neighbors','show /ltm virtual','show /ltm pool','show /ltm node','show /ltm monitor','show /ltm persistence persist-records','show /sys connection','list /sys ntp','list /sys dns','list /sys snmp','list /auth user',['bash','bigstart status','uname -a','exit']];
  case 'ise':return ['show version','show application status ise','show interface','show ip route','show running-config','show ntp','show clock','show cpu','show memory','show disks','show inventory','show udi','show ports','show repository','show backup status','show restore status','show crypto key mypubkey rsa','show logging application','show ise radius-clients','show ise users','show ise mab','show ise sessions','show ise posture','show ise trustsec'];
  case 'netcloud':return ['status system','status wan','status modem','status lan','status ethernet','status vpn','status bgp','status ospf','status dhcp','status firewall','status gps','status wifi','status ntp','devices','interfaces','wan','lan','route','arp','dns','lldp','log','uptime','version','get config'];
  case 'routeros':return ['/system resource print','/system routerboard print','/system identity print','/system clock print','/system health print','/system license print','/system package print','/system ntp client print','/user print','/log print','/interface print','/interface ethernet print','/interface bridge print','/interface bridge port print','/interface vlan print','/interface bonding print','/interface vrrp print','/interface wireguard print','/interface gre print','/ip address print','/ip route print','/ip arp print','/ip dns print','/ip neighbor print','/ip dhcp-server print','/ip dhcp-server lease print','/ip pool print','/ip dhcp-client print','/ip firewall filter print','/ip firewall nat print','/ip firewall mangle print','/ip firewall connection print','/ip service print','/ipv6 address print','/ipv6 route print','/routing bgp connection print','/routing bgp session print','/routing ospf instance print','/routing ospf area print','/routing ospf interface-template print','/routing ospf neighbor print','/routing isis instance print','/routing isis neighbor print','/routing bfd session print','/export'];
  case 'ciena':
   if(mk==='polatis-7000n')return ['show system','show version','show inventory','show ports','show cross-connects','show port-power','show alarms','show running-config'];
   if(mk==='ciena-rls')return ['show shelf','show system','show version','show slots','show inventory','show interface','show optical-power','show roadm connections','show amp','show osc','show ntp','show users','show alarms','show running-config'];
   if(mk==='ciena-waveserver-5')return ['software show','system show','chassis show','port show','ptp show','xcvr show','service show','pm show','ntp show','ip interface show','lldp show','alarms show','configuration show'];
   return ['software show','system show','chassis show','port show','xcvr show','pon olt show','fds show','fdb show','ip interface show','rib show','bgp peer show','ospf neighbor show','isis neighbor show','bfd session show','lacp show','stp show','ntp show','user show','arp show','log show','lldp show','alarms show','configuration show'];
  case 'opengear':return ['ogcli get system/hostname','ogcli get system/version','ogcli get system/time','ogcli get system/CellModem','ogcli get ports','ogcli get physifs','ogcli get users','ogcli get services/ntp','ogcli get services/snmp','ogcli get lldp','pmshell -l','ifconfig','ip addr','ip route','uptime','uname -a'];
  case 'nodegrid':return ['show /system/about/','show /system/date_and_time/','show /system/resources/','show /system/network/','show /settings/devices/','show /settings/network_connections/','show /settings/users/','show /settings/ntp/','show /settings/snmp/','show /settings/auditing/','show /access/','pwd','ls'];
  case 'unifi':{
   const base=['info','ubnt-device-info summary','ip a','ip -br a','ip route','ip neigh','arp -a','uptime','uname -a','df -h','free -m','ps','mca-status'];
   if(d.kind==='switch')base.push('swctrl port show','swctrl poe show','swctrl vlan show','swctrl mac show','swctrl lldp show','swctrl stp show');
   return base;
  }
  case 'ap':
   if(/^u[67]/.test(mk))return ['info','ubnt-device-info summary','iwconfig','ip a','ip -br a','uptime','mca-status'];
   if(/^fap/.test(mk))return ['get system status','info','cfg -s','cw_diag -c wtp-cfg','ifconfig','iwconfig','uptime','arp -a'];
   if(/^ap-\d/.test(mk))return ['show version','show aps','show clients','show network','show summary','show radio','show ip interface brief','show clock','show arp','show lldp neighbors','show log','show running-config'];
   return [['enable','show version','show capwap client rcb','show capwap ip config','show summary','show ip interface brief','show wlan summary','show clients','show radio','show clock','show arp','show cdp neighbors','show running-config']];
  case 'host':
   if(d.kind==='phone'||/^(g\d-|camera)/i.test(mk))return ['status','ip addr','ip route','uptime','help'];
   if(d.kind==='workstation')return ['ipconfig','ipconfig /all','ipconfig /flushdns','route print','arp -a','netstat -ano','netsh interface ip show config','netsh wlan show interfaces','Get-NetIPConfiguration','Get-NetAdapter','Get-NetRoute','hostname','whoami','ver','systeminfo'];
   return ['ip addr','ip -br addr','ip link','ip route','ip -6 addr','ip -6 route','ip neigh','ifconfig','route -n','arp -a','ss -tulnp','netstat -rn','cat /etc/resolv.conf','cat /etc/hosts','uname -a','hostname','uptime','free -h','df -h','lscpu','lspci','lldpctl',...(/gb300|grand-teton/.test(mk)?['nvidia-smi','nvidia-smi topo -m','ibstat','ibv_devinfo','nvsm show health']:[])];
  case 'nxos':return ['show version','show inventory','show module','show environment','show vpc','show vpc brief','show port-channel summary','show interface brief','show interface status','show interface transceiver','show ip interface brief','show ip route','show ip ospf neighbors','show isis adjacency','show bfd neighbors','show nve peers','show nve vni','show mac address-table','show ip arp','show cdp neighbors','show lldp neighbors','show feature','show hsrp brief','show vrrp','show vrf','show system resources','show hostname','show clock',['configure terminal','feature bgp','feature ospf','feature nv overlay','feature vpc','vpc domain 1','peer-keepalive destination 192.168.0.2 source 192.168.0.1','exit','end']];
  case 'eos':return ['show version','show inventory','show environment all','show interfaces status','show interfaces transceiver','show mlag','show mlag detail','show port-channel summary','show vlan','show spanning-tree','show mac address-table','show ip interface brief','show ip route','show ip ospf neighbor','show isis neighbors','show bfd peers','show vxlan vni','show vxlan vtep','show ip virtual-router','show lldp neighbors','show hostname','show boot-config','show extensions','show clock'];
  default:{
   const base:(string|string[])[]=['show version','show inventory','show environment all','show ip interface brief','show ipv6 interface brief','show ip route','show ip route summary','show ip ospf neighbor','show ip ospf database','show ip eigrp neighbors','show isis neighbors','show bfd neighbors','show standby brief','show vrrp brief','show glbp brief','show ip arp','show cdp neighbors','show lldp neighbors','show access-lists','show ip nat translations','show ip dhcp binding','show ntp status','show clock','show processes cpu','show processes memory','show users','show ssh','show line','show vrf','show route-map','show policy-map','show platform software status control-processor brief','show license summary'];
   if(d.kind==='switch'){if(!/^c9800/.test(mk))base.push('show switch detail');base.push('show switch','show interfaces status','show interfaces trunk','show interfaces switchport','show vlan brief','show spanning-tree','show spanning-tree summary','show etherchannel summary','show mac address-table','show mac address-table count','show storm-control','show monitor session all','show port-security','show ip dhcp snooping','show errdisable recovery','show udld');}
   if(/^c9800/.test(mk))base.push('show wireless summary','show wlan summary','show ap summary','show wireless client summary','show wireless tag policy summary','show wireless profile policy summary','show mobility summary',['configure terminal','wlan CORP 1 CORP','client vlan 10','security wpa psk set-key ascii 0 SuperSecret123','no shutdown','end']);
   return base;
  }
 }
}

const sharedRt=createNetRuntime();

export function auditModelCommandSuite(d:Device):{ran:number;gaps:ParityGap[]}{
 const fl=flavorOf(d),key=String(d.modelKey??d.reference??d.kind),suite=brandModelCommandSuite(d),gaps:ParityGap[]=[];
 if(!suite.length)return {ran:0,gaps};
 const b0:Board={version:1,devices:[d],racks:[],cables:[]},initSes=fl==='ftd'?consoleStartCli(d):initialCli;
 let ran=0;
 for(const item of suite){
  try{
   if(Array.isArray(item)){
    let sb=b0,ss={...initSes};
    for(const line of item){
     ran++;
     const r=runLiveCli(sb,d.id,ss,line,sharedRt);
     sb=r.board;ss=r.session;
     if(CLI_ERROR_RE.test(r.output)){gaps.push({modelKey:key,flavor:fl,stage:'command-suite',detail:`[${line}] -> ${r.output.trim().split('\n')[0]}`});break;}
     const ex=explainCommand(d,line);
     if(!ex||/not a command|not a recognised command/i.test(ex))gaps.push({modelKey:key,flavor:fl,stage:'explain',detail:`[${line}] -> ${ex}`});
    }
   }else{
    ran++;
    const r=runLiveCli(b0,d.id,{...initSes},item,sharedRt);
    if(CLI_ERROR_RE.test(r.output))gaps.push({modelKey:key,flavor:fl,stage:'command-suite',detail:`"${item}" -> ${r.output.trim().split('\n')[0]}`});
    const ex=explainCommand(d,item);
    if(!ex||/not a command|not a recognised command/i.test(ex))gaps.push({modelKey:key,flavor:fl,stage:'explain',detail:`"${item}" -> ${ex}`});
   }
  }catch(e){
   gaps.push({modelKey:key,flavor:fl,stage:'command-suite',detail:`CRASH on ${JSON.stringify(item)}: ${(e as Error).message}`});
  }
 }
 for(const qc of quickCommands(fl,d)){
  ran++;
  const qr=runLiveCli(b0,d.id,{...initSes,mode:'exec'},qc.cmd,sharedRt);
  if(CLI_ERROR_RE.test(qr.output))gaps.push({modelKey:key,flavor:fl,stage:'quick-cmd',detail:`"${qc.cmd}" -> ${qr.output.trim().split('\n')[0]}`});
  const ex=explainCommand(d,qc.cmd);
  if(!ex||/not a command|not a recognised command/i.test(ex))gaps.push({modelKey:key,flavor:fl,stage:'explain',detail:`quick "${qc.cmd}" -> ${ex}`});
 }
 const stWord=statusCommandFor(d).split(/\s+/)[0]??'';
 if(stWord.length>=3&&fl!=='webui'&&fl!=='meraki'&&fl!=='host'){
  const pfx=stWord.slice(0,Math.max(2,stWord.length-1));
  const done=autocompleteCli(d,{...initSes,mode:'exec'},pfx);
  if(typeof done!=='string'||!done.length)gaps.push({modelKey:key,flavor:fl,stage:'tab-complete',detail:`autocomplete("${pfx}") returned empty`});
 }
 return {ran,gaps};
}

export function auditSelectableModel(kind:Device['kind'],key:ApplianceModel):ParityGap[]{
 const gaps:ParityGap[]=[];
 if((kind as string)==='power'||kind==='patch')return gaps;
 const d:Device={...dev('aud1',kind,'lab-node-1',100,100),modelKey:key};
 const fl=flavorOf(d),acc=cliAccess(d),fam=familyOf(d);
 if(acc==='none'||fl==='none')return gaps;

 const b0:Board={version:1,devices:[d],racks:[],cables:[]};
 // 1. Native status/version command
 const stCmd=statusCommandFor(d);
 const initSes=fl==='ftd'?consoleStartCli(d):initialCli;
 const rStatus=runLiveCli(b0,d.id,{...initSes},stCmd,sharedRt);
 if(!rStatus.output.trim()||CLI_ERROR_RE.test(rStatus.output)){
  gaps.push({modelKey:key,flavor:fl,stage:'status-cmd',detail:`"${stCmd}" -> ${rStatus.output.trim().slice(0,120)}`});
 }

 if(CONTROLLER_OR_SPECIALIZED.has(fl)||OPTICAL_L0_L1.has(key)||fl==='ftd')return gaps;

 // 3. GUI ConfigTab -> Vendor CLI translation (`fromIosLines`) + replay -> Logical/UI state verification
 const dataPort=ports(d).find(p=>!/^(Pwr|Out|Con|Usb|Sk|Ser|Mgmt)/.test(p));
 const pname=dataPort?cliPortName(b0,d,dataPort):undefined;
 const iosOps:string[]=[
  'hostname atlas-verify-01',
  ...(pname?[`interface ${pname}`,' description CORE-UPLINK',' shutdown']:[]),
  ...(kind==='switch'&&fam!=='nvue'?['vlan 20',' name ENGINEERING']:[]),
  ...(kind==='router'?['ip route 198.51.100.0 255.255.255.0 10.0.0.254']:[]),
 ];
 const tr=fromIosLines(d,iosOps);
 if(tr.untranslated.length>0){
  gaps.push({modelKey:key,flavor:fl,stage:'intent-translate',detail:tr.untranslated.join('; ')});
  return gaps;
 }

 const needsConfT=['ios','eos','nxos','aruba'].includes(fl)&&!tr.lines.some(l=>/^(conf|enable)/i.test(l.trim()));
 const script=needsConfT?['enable','configure terminal',...tr.lines,'end']:tr.lines;
 let b=b0,s={...initialCli};
 for(const rawLine of script){
  const line=rawLine.trim();
  if(!line||line.startsWith('#')||line.startsWith('!'))continue;
  const step=runLiveCli(b,d.id,s,line,sharedRt);
  b=step.board;s=step.session;
  if(CLI_ERROR_RE.test(step.output)||/Validation Error/i.test(step.output)){
   gaps.push({modelKey:key,flavor:fl,stage:'cli-replay',detail:`"${line}" -> ${step.output.trim().slice(0,140)}`});
   return gaps;
  }
 }

 const after=at(b,d.id)!;
 if(after.name!=='atlas-verify-01'){
  gaps.push({modelKey:key,flavor:fl,stage:'ui-hostname',detail:`expected name "atlas-verify-01", got "${after.name}"`});
 }
 if(dataPort){
  const gotDesc=after.net?.ifaces?.[dataPort]?.description;
  if(gotDesc!=='CORE-UPLINK'){
   gaps.push({modelKey:key,flavor:fl,stage:'ui-description',detail:`expected ${pname} (${dataPort}) description "CORE-UPLINK", got ${JSON.stringify(gotDesc)}`});
  }
  if(!after.disabled.includes(dataPort)){
   gaps.push({modelKey:key,flavor:fl,stage:'ui-shutdown',detail:`expected ${pname} (${dataPort}) in device.disabled after shutdown`});
  }
 }
 if(kind==='switch'&&fam!=='nvue'&&!after.net?.vlans?.['20']){
  gaps.push({modelKey:key,flavor:fl,stage:'ui-vlan',detail:`expected VLAN 20 in device.net.vlans`});
 }
 if(kind==='router'&&!(after.net?.routes??[]).some(r=>r.prefix==='198.51.100.0'&&r.nextHop==='10.0.0.254')){
  gaps.push({modelKey:key,flavor:fl,stage:'ui-route',detail:`expected 198.51.100.0/24 -> 10.0.0.254 in device.net.routes`});
 }
 return gaps;
}

export function auditAllSelectableModels():{checked:number;gaps:ParityGap[]}{
 const all=Object.entries(applianceModels).flatMap(([kind,list])=>list.map(m=>({kind:kind as Device['kind'],...m})));
 const gaps:ParityGap[]=[];
 for(const m of all){
  gaps.push(...auditSelectableModel(m.kind,m.key));
 }
 return {checked:all.length,gaps};
}

export function auditAllBrandsAndModels():{checked:number;specsChecked:number;commandsExecuted:number;gaps:ParityGap[]}{
 const all=Object.entries(applianceModels).flatMap(([kind,list])=>list.map(m=>({kind:kind as Device['kind'],...m})));
 const seenKeys=new Set<string>(all.map(m=>m.key));
 const gaps:ParityGap[]=[];
 let commandsExecuted=0,checked=0;
 for(const m of all){
  checked++;
  const d:Device={...dev('aud1',m.kind,'lab-node-1',100,100),modelKey:m.key};
  const r=auditModelCommandSuite(d);
  commandsExecuted+=r.ran;
  gaps.push(...r.gaps,...auditSelectableModel(m.kind,m.key));
 }
 for(const refId of Object.keys(references) as (keyof typeof references)[]){
  checked++;
  seenKeys.add(refId);
  const d:Device={...dev('ref1','switch','ref-node-1',100,100),reference:refId,modelKey:undefined};
  const r=auditModelCommandSuite(d);
  commandsExecuted+=r.ran;
  gaps.push(...r.gaps);
 }
 // Also verify statusCommandFor, quickCommands, and explainCommand across all 179 datasheet SPECS (including linecards, supervisors & datasheet aliases)
 let specsChecked=0;
 for(const [key,spec] of Object.entries(SPECS)){
  specsChecked++;
  if(spec.osFamily&&spec.osFamily!=='none'&&!seenKeys.has(key)){
   const d:Device={...dev('sp2','switch','spec-mod-1',100,100),modelKey:key as never};
   const fl=flavorOf(d),acc=cliAccess(d);
   if(acc!=='none'&&fl!=='none'){
    const b0:Board={version:1,devices:[d],racks:[],cables:[]},ses=fl==='ftd'?consoleStartCli(d):initialCli;
    commandsExecuted++;
    const st=statusCommandFor(d),sr=runLiveCli(b0,d.id,{...ses},st,sharedRt);
    if(!sr.output.trim()||CLI_ERROR_RE.test(sr.output))gaps.push({modelKey:key,flavor:fl,stage:'status-cmd',detail:`"${st}" -> ${sr.output.trim().slice(0,120)}`});
    for(const qc of quickCommands(fl,d)){
     commandsExecuted++;
     const qr=runLiveCli(b0,d.id,{...ses,mode:'exec'},qc.cmd,sharedRt);
     if(CLI_ERROR_RE.test(qr.output))gaps.push({modelKey:key,flavor:fl,stage:'quick-cmd',detail:`"${qc.cmd}" -> ${qr.output.trim().split('\n')[0]}`});
     const ex=explainCommand(d,qc.cmd);
     if(!ex||/not a command|not a recognised command/i.test(ex))gaps.push({modelKey:key,flavor:fl,stage:'explain',detail:`quick "${qc.cmd}" -> ${ex}`});
    }
   }
  }
 }
 return {checked,specsChecked,commandsExecuted,gaps};
}
