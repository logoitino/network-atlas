/* v35: quick diagnostic command chips per CLI flavor (each verified to run on that flavor's engine — tests/cli-quick.test.ts). */
import type {Device} from '../board.ts';
import {flavorOf} from '../cli/common.ts';
import {vendorQuickCommands,completeFlavorOf} from '../manage.ts';

/** Quick diagnostic commands in the device's own CLI dialect. */
/** Quick chips come from the CLI engine's per-flavor list (vendorQuickCommands); a selected port adds its own detail chip. */
export function quickCommands(d:Device,port?:string):{label:string;cmd:string}[]{
 /* gear without a shell of its own (patch panels, PDUs, IP phones / cameras): no CLI chips */
 if(d.kind==='patch'||d.kind==='power'||d.kind==='phone'||(d.kind==='workstation'&&/^g\d-|camera/i.test(String(d.modelKey??''))))return [];
 let q:{label:string;cmd:string}[]=[];try{q=vendorQuickCommands(completeFlavorOf(d),d);}catch{q=[];}
 if(!q.length)q=localQuickCommands(d);
 const f=flavorOf(d);const detail=port&&['ios','nxos','eos','junos','aruba'].includes(f)?[{label:`${port} detail`,cmd:f==='aruba'?`show interface ${port}`:`show interfaces ${port}`}]:[];
 // optics telemetry stays one click away on gear with cages (the engine list may leave it out)
 const dom=['ios','nxos','eos'].includes(f)&&!q.some(x=>/transceiver/.test(x.cmd))?[{label:'Optics DOM',cmd:'show interfaces transceiver'}]:[];
 return [...q.slice(0,1),...detail,...q.slice(1),...dom].filter((x,i,a)=>a.findIndex(y=>y.cmd===x.cmd)===i);
}
/** fallback when the engine has no list for a flavor */
function localQuickCommands(d:Device,port?:string):{label:string;cmd:string}[]{
 const f=flavorOf(d),sw=d.kind==='switch';const p=port??'';
 switch(f){
  case 'junos':return [{label:'Interfaces',cmd:'show interfaces terse'},...(p?[{label:`${p} detail`,cmd:`show interfaces ${p}`}]:[]),{label:'LLDP Neighbors',cmd:'show lldp neighbors'},...(sw?[{label:'VLANs',cmd:'show vlans'},{label:'MAC table',cmd:'show ethernet-switching table'}]:[{label:'Routes',cmd:'show route'}]),{label:'Optics DOM',cmd:'show interfaces diagnostics optics'},{label:'Power & Temp',cmd:'show chassis environment'}];
  case 'aruba':return [{label:'Interfaces',cmd:'show interface brief'},...(p?[{label:`${p} detail`,cmd:`show interface ${p}`}]:[]),{label:'LLDP Neighbors',cmd:'show lldp neighbor-info'},{label:'VLANs',cmd:'show vlan'},{label:'MAC table',cmd:'show mac-address-table'},{label:'Power & Temp',cmd:'show environment'}];
  case 'fortios':return sw?[{label:'Status',cmd:'get system status'},{label:'Ports',cmd:'diagnose switch physical-ports summary'},{label:'VLANs',cmd:'show switch vlan'},{label:'MAC table',cmd:'diagnose switch mac-address list'},{label:'LLDP',cmd:'get switch lldp neighbors-summary'},{label:'PoE',cmd:'diagnose switch physical-ports poe summary'}]:[{label:'Interfaces',cmd:'get system interface physical'},{label:'Status',cmd:'get system status'},{label:'Routes',cmd:'get router info routing-table all'},{label:'ARP',cmd:'get system arp'},{label:'Sessions',cmd:'diagnose sys session stat'}];
  case 'panos':return [{label:'Interfaces',cmd:'show interface all'},{label:'System',cmd:'show system info'},{label:'Routes',cmd:'show routing route'},{label:'ARP',cmd:'show arp all'},{label:'Sessions',cmd:'show session all'},{label:'HA',cmd:'show high-availability state'}];
  case 'sonic':return [{label:'Interfaces',cmd:'show interfaces status'},{label:'IP interfaces',cmd:'show ip interfaces'},{label:'Routes',cmd:'show ip route'},{label:'BGP',cmd:'show ip bgp summary'},{label:'Optics DOM',cmd:'show interfaces transceiver eeprom'},{label:'LLDP',cmd:'show lldp table'},{label:'Version',cmd:'show version'}];
  case 'iosxr':return [{label:'Interfaces',cmd:'show ipv4 interface brief'},{label:'Routes',cmd:'show route'},{label:'BGP',cmd:'show bgp summary'},{label:'Platform',cmd:'show platform'},{label:'LLDP',cmd:'show lldp neighbors'},{label:'Version',cmd:'show version'}];
  case 'ciena':{const mk=String(d.modelKey??'');return mk==='polatis-7000n'?[{label:'System',cmd:'show system'},{label:'Cross-connects',cmd:'show cross-connects'},{label:'Port power',cmd:'show port-power'}]:mk==='ciena-rls'?[{label:'System',cmd:'show system'},{label:'Slots',cmd:'show slots'},{label:'Optical power',cmd:'show optical-power'}]:mk==='ciena-waveserver-5'?[{label:'Software',cmd:'software show'},{label:'Chassis',cmd:'chassis show'},{label:'Ports',cmd:'port show'},{label:'Coherent PTPs',cmd:'ptp show'}]:[{label:'Software',cmd:'software show'},{label:'Ports',cmd:'port show'},{label:'Optics',cmd:'xcvr show'},{label:'Routes',cmd:'rib show'}];}
  case 'nodegrid':return [{label:'About',cmd:'show /system/about/'},{label:'Serial ports',cmd:'show /settings/devices/'},{label:'Network',cmd:'show /settings/network_connections/'}];
  case 'f5':return [{label:'Version',cmd:'show /sys version'},{label:'Interfaces',cmd:'show /net interface'},{label:'Virtual VIPs',cmd:'show /ltm virtual'},{label:'Pools',cmd:'show /ltm pool'}];
  case 'ise':return [{label:'ISE Status',cmd:'show application status ise'},{label:'Interfaces',cmd:'show interface'},{label:'RADIUS NADs',cmd:'show ise radius-clients'},{label:'Users',cmd:'show ise users'}];
  case 'netcloud':return [{label:'WAN Status',cmd:'status wan'},{label:'5G Modem',cmd:'status modem'},{label:'Routes',cmd:'route'}];
  case 'routeros':return [{label:'Interfaces',cmd:'/interface print'},{label:'Addresses',cmd:'/ip address print'},{label:'Routes',cmd:'/ip route print'}];
  case 'nvos':return [{label:'Interfaces',cmd:'nv show interface'},{label:'Subnet manager',cmd:'nv show ib sm'},{label:'System',cmd:'nv show system'}];
  case 'ap':case 'unifi':case 'meraki':case 'webui':case 'none':case 'host':return []; // no switch CLI: the device's own app / shell
  case 'nvue':return [{label:'Interfaces',cmd:'nv show interface'},{label:'System',cmd:'nv show system'},{label:'Platform',cmd:'nv show platform'},{label:'Environment',cmd:'nv show platform environment fan'}];
  case 'nxos':case 'eos':case 'ios':case 'ftd':default:{
   const ftd=f==='ftd';if(ftd)return [{label:'Interfaces',cmd:'show interface ip brief'},{label:'Routes',cmd:'show route'},{label:'Version',cmd:'show version'},{label:'Running config',cmd:'show running-config'}];
   return [{label:'Interfaces',cmd:sw?'show interfaces status':'show ip interface brief'},...(p?[{label:`${p} detail`,cmd:`show interfaces ${p}`}]:[]),...(sw?[{label:'MAC table',cmd:'show mac address-table'},{label:'VLANs',cmd:'show vlan brief'}]:[{label:'Routes',cmd:'show ip route'}]),{label:'Optics DOM',cmd:'show interfaces transceiver'},{label:'LLDP Neighbors',cmd:'show lldp neighbors'},{label:'Power & Temp',cmd:f==='nxos'?'show environment':f==='eos'?'show environment all':'show environment'},...(f==='ios'&&sw?[{label:'Stack',cmd:'show switch'}]:[])];}
 }
}
