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
  case 'fortios':return [{label:'Interfaces',cmd:'get system interface physical'},{label:'Status',cmd:'get system status'},{label:'Routes',cmd:'get router info routing-table all'},{label:'ARP',cmd:'get system arp'},{label:'Sessions',cmd:'diagnose sys session stat'}];
  case 'panos':return [{label:'Interfaces',cmd:'show interface all'},{label:'System',cmd:'show system info'},{label:'Routes',cmd:'show routing route'},{label:'ARP',cmd:'show arp all'},{label:'Sessions',cmd:'show session all'},{label:'HA',cmd:'show high-availability state'}];
  case 'fboss':return [{label:'Ports',cmd:'fboss2 show port'},{label:'LLDP Neighbors',cmd:'fboss2 show lldp'},{label:'Optics DOM',cmd:'fboss2 show transceiver'},{label:'Routes',cmd:'fboss2 show route'},{label:'Interfaces',cmd:'fboss2 show interface counters'},{label:'ARP',cmd:'fboss2 show arp'},{label:'Version',cmd:'fboss2 show version'}];
  case 'nvos':return [{label:'Interfaces',cmd:'nv show interface'},{label:'Subnet manager',cmd:'nv show ib sm'},{label:'System',cmd:'nv show system'}];
  case 'ap':case 'unifi':case 'meraki':case 'webui':case 'none':case 'host':return []; // no switch CLI: the device's own app / shell
  case 'nvue':return [{label:'Interfaces',cmd:'nv show interface'},{label:'System',cmd:'nv show system'},{label:'Platform',cmd:'nv show platform'},{label:'Environment',cmd:'nv show platform environment fan'}];
  case 'nxos':case 'eos':case 'ios':case 'ftd':default:{
   const ftd=f==='ftd';if(ftd)return [{label:'Interfaces',cmd:'show interface ip brief'},{label:'Routes',cmd:'show route'},{label:'Version',cmd:'show version'},{label:'Running config',cmd:'show running-config'}];
   return [{label:'Interfaces',cmd:sw?'show interfaces status':'show ip interface brief'},...(p?[{label:`${p} detail`,cmd:`show interfaces ${p}`}]:[]),...(sw?[{label:'MAC table',cmd:'show mac address-table'},{label:'VLANs',cmd:'show vlan brief'}]:[{label:'Routes',cmd:'show ip route'}]),{label:'Optics DOM',cmd:'show interfaces transceiver'},{label:'LLDP Neighbors',cmd:'show lldp neighbors'},{label:'Power & Temp',cmd:f==='nxos'?'show environment':f==='eos'?'show environment all':'show environment'},...(f==='ios'&&sw?[{label:'Stack',cmd:'show switch'}]:[])];}
 }
}
