/* Tab completion for every CLI flavour, from one entry point: complete(flavor, mode, line) → {replace, candidates}.
   `replace` is the new last token (the unique match, else the longest common prefix of the matches, else the token as
   typed); `candidates` are the possible next words. The caller rebuilds the line as lead + replace (+ a space when the
   match is unique), so a full-phrase insert can never duplicate words ("show show version"). Also quickCommands(flavor):
   vendor-correct starter commands for the UX quick buttons. */
import {make,type Device} from '../board.ts';
import {flavorOf,type Flavor} from './common.ts';
import {completions} from './assist.ts';
import {firewallWords} from './firewall.ts';
import type {CliSession,CliMode} from './ios.ts';

export type CompleteFlavor=Flavor|'sonic'|'opengear'|'cumulus';
type Tree={[w:string]:Tree|string};
const T=(o:Record<string,Tree|string>)=>o;
/* command trees for the flavours without a parser-driven grammar (leaf string = help text) */
/* AOS-CX configuration modes (v46: ghost text / ? help per mode) */
const ARUBA_IF=T({description:'Interface description',shutdown:'Disable the interface',no:T({shutdown:'Enable the interface',routing:'Make it a switched (L2) port',description:'Remove the description'}),vlan:T({access:'Access VLAN',trunk:T({allowed:'Allowed VLANs',native:'Native VLAN'})}),
 ip:T({address:'IPv4 address',ospf:'OSPF on this interface','helper-address':'DHCP relay'}),routing:'Make it a routed (L3) port',lag:'Add to a LAG',mtu:'Interface MTU',speed:'Port speed','spanning-tree':T({'port-type':'admin-edge / admin-network','bpdu-guard':'BPDU guard'}),vrrp:'VRRP group',lldp:'LLDP settings',exit:'Leave interface mode',end:'Back to exec'});
const TREES:Partial<Record<string,Tree>>={
 'aruba:config':T({interface:T({vlan:'VLAN interface (SVI)',lag:'Link aggregation',loopback:'Loopback','1/1/1':'Ethernet port'}),vlan:'Create / edit a VLAN',hostname:'Device name',ip:T({route:'Static route','dhcp':'DHCP settings'}),router:T({ospf:'OSPFv2',bgp:'BGP'}),
  no:'Remove a setting','spanning-tree':'Spanning tree (MSTP)',ntp:'Time sync',ssh:'SSH server',user:'Local user',aaa:'Authentication','radius-server':'RADIUS server','snmp-server':'SNMP',logging:'Syslog',vsx:'VSX pair','allow-unsupported-transceiver':'Allow third-party optics',end:'Back to exec',exit:'Back to exec'}),
 'aruba:if':ARUBA_IF,'aruba:svi':T({ip:T({address:'Gateway address','helper-address':'DHCP relay'}),vrrp:'VRRP group',description:'Description',shutdown:'Disable',no:T({shutdown:'Enable'}),exit:'Leave',end:'Back to exec'}),'aruba:po':ARUBA_IF,
 'aruba:vlan':T({name:'VLAN name',description:'VLAN description',exit:'Leave VLAN mode',end:'Back to exec'}),

 aruba:T({show:T({'running-config':'Current configuration',version:'Software version',system:'System information',interface:T({brief:'Interface summary'}),vlan:'VLANs','lldp':T({'neighbor-info':'LLDP neighbours'}),ip:T({route:'IPv4 routes',interface:T({brief:'L3 interfaces'}),ospf:T({neighbors:'OSPF neighbours'})}),images:'Software images in the boot banks',vsx:T({status:'VSX status'}),lacp:T({aggregates:'LAGs'}),environment:'PSU / fans','spanning-tree':'STP'}),
  configure:T({terminal:'Enter configuration mode'}),copy:T({'running-config':T({'startup-config':'Save the configuration'})}),write:T({memory:'Save the configuration'}),boot:T({system:T({primary:'Boot the primary image',secondary:'Boot the secondary image'})}),ping:'Ping',traceroute:'Traceroute',exit:'Exit'}),
 nvue:T({nv:T({show:T({interface:'Interfaces',system:T({image:'Installed images'}),vrf:'VRFs',router:'Routing',bridge:'Bridges'}),set:T({interface:'Interface settings',system:T({hostname:'Hostname'}),router:T({bgp:'BGP',ospf:'OSPF'}),bridge:'Bridges',vrf:'VRFs'}),unset:'Remove a setting',config:T({apply:'Apply the pending revision',diff:'Pending changes',history:'Applied revisions',save:'Save to startup'}),action:T({fetch:T({system:T({image:'Download an image'})}),install:T({system:T({image:T({files:'Install a fetched image'})})}),reboot:T({system:'Reboot'})})}),ping:'Ping',ip:'Linux ip',sudo:'Run as root'}),
 fboss:T({fboss2:T({show:T({port:'Ports',interface:'Interfaces',lldp:'LLDP',arp:'ARP',ndp:'NDP',route:'Routes',transceiver:'Optics',product:'Product data',bgp:'BGP',version:'Agent version'}),set:T({port:'Port state'})}),ip:'Linux ip',ping:'Ping',hostname:'Hostname',uname:'Kernel'}),
 sonic:T({show:T({interfaces:T({status:'Interface status',counters:'Counters',transceiver:'Optics'}),version:'SONiC version',ip:T({route:'Routes',interface:'L3 interfaces',bgp:T({summary:'BGP summary'})}),vlan:T({brief:'VLANs'}),lldp:T({table:'LLDP neighbours'}),runningconfiguration:T({all:'Running configuration'})}),config:T({interface:'Interface settings',vlan:'VLANs',save:'Save config_db.json',reload:'Reload config_db.json',hostname:'Hostname'}),'sonic-installer':T({list:'Installed images',install:'Install an image','set-default':'Default image'}),sudo:'Run as root'}),
 opengear:T({ogcli:T({get:T({ports:'Serial ports','system/version':'Firmware version','system/hostname':'Hostname',physifs:'Network interfaces'}),update:T({port:'Serial port settings','system/hostname':'Hostname'}),help:'Usage'}),pmshell:'Connect to a serial port (Ctrl+] then q to quit)',config:T({'-g':'Get a config value','-s':'Set a config value'}),ifconfig:'Network interfaces',ping:'Ping',exit:'Log out'}),
 ap:T({show:T({version:'Software version',capwap:T({client:T({rcb:'Controller join state'})}),ip:T({interface:T({brief:'Interfaces'})}),'running-config':'AP configuration',boot:'Boot image',dot11:T({radio:'Radios'})}),enable:'Privileged mode',ping:'Ping',exit:'Exit'}),
 unifi:T({info:'Device status','set-inform':'Controller URL','mca-cli':'Device CLI',swctrl:T({port:T({show:'Port status'})}),reboot:'Reboot'}),
};
/** a representative device per flavour (completion works without a board) */
const SAMPLE:Record<string,string>={ios:'c9300-48p',nxos:'nexus-93180yc-fx3',eos:'arista-720xp-48zc2',junos:'ex4400-48p',aruba:'cx6300m-48p',fortios:'fortigate-100f',panos:'pa-3220',fboss:'wedge400',nvue:'sn5600',host:'r760'};
const sampleDev=(f:string):Device=>({...make(f==='host'?'server':f==='fortios'||f==='panos'?'firewall':'switch',0),modelKey:SAMPLE[f]??SAMPLE.ios} as Device);
const lcp=(a:string[])=>{if(!a.length)return '';let p=a[0];for(const x of a)while(!x.toLowerCase().startsWith(p.toLowerCase()))p=p.slice(0,-1);return p;};
const split=(line:string)=>{const m=line.match(/^(.*?)(\S*)$/)!;return {lead:m[1],word:m[2]};};

/** Tab completion. `d` (optional) gives device-specific words (interface names, VLANs); `mode` is the CLI mode. */
export function complete(flavor:CompleteFlavor,mode:CliMode|string,line:string,d?:Device):{replace:string;candidates:string[]}{
 const {lead,word}=split(line);const w=word.toLowerCase();let cands:string[]=[];const f=flavor==='cumulus'?'nvue':flavor;
 if(f==='ios'||f==='nxos'||f==='eos'||f==='junos'||f==='host'){const dev=d??sampleDev(f);cands=completions(dev,{mode:(mode||'exec') as CliMode,port:''},line).map(c=>c.word).filter(Boolean);}
 else if(f==='fortios'||f==='panos'){const dev=d??sampleDev(f);const s={mode:(mode||'exec') as CliMode,port:'',fos:[]} as unknown as CliSession;cands=firewallWords(dev,s,lead,f).map(x=>x[0]).filter(x=>x.toLowerCase().startsWith(w));}
 else{let node:Tree|string|undefined=(mode&&mode!=='exec'&&mode!=='user'?TREES[`${f}:${['if','if-range'].includes(String(mode))?'if':mode}`]:undefined)??TREES[f];for(const t of lead.trim().split(/\s+/).filter(Boolean)){if(!node||typeof node==='string'){node=undefined;break;}const keys:string[]=Object.keys(node);const k=keys.find(x=>x===t)??(keys.filter(x=>x.startsWith(t)).length===1?keys.find(x=>x.startsWith(t)):undefined);node=k?node[k]:undefined;}
  if(node&&typeof node!=='string')cands=Object.keys(node).filter(x=>x&&x.toLowerCase().startsWith(w));}
 cands=[...new Set(cands)];
 const pre=lcp(cands);const replace=cands.length===1?cands[0]:cands.length>1?(pre.length>word.length?pre:word):word;
 return {replace,candidates:cands};}
/** the full line after pressing Tab */
export function completeLine(flavor:CompleteFlavor,mode:CliMode|string,line:string,d?:Device):string{const {lead}=split(line);const r=complete(flavor,mode,line,d);return lead+r.replace+(r.candidates.length===1&&r.replace===r.candidates[0]?' ':'');}

export type QuickCommand={label:string;cmd:string};
/** vendor-correct starter commands for the quick buttons (status, interfaces, VLANs/L2, routes, neighbours, version) */
export function quickCommands(flavor:CompleteFlavor|string,d?:Device):QuickCommand[]{const f=flavor==='cumulus'?'nvue':flavor;
 const Q=(...p:[string,string][])=>p.map(([label,cmd])=>({label,cmd}));
 switch(f){
  case 'ios':return d&&d.kind!=='switch'?Q(['Interfaces','show ip interface brief'],['Routes','show ip route'],['CDP','show cdp neighbors'],['NAT','show ip nat translations'],['Version','show version'],['Logs','show logging']):Q(['Interfaces','show interfaces status'],['VLANs','show vlan brief'],['MAC table','show mac address-table'],['Trunks','show interfaces trunk'],['STP','show spanning-tree summary'],['LLDP','show lldp neighbors'],['Version','show version'],['PoE','show power inline']);
  case 'nxos':return Q(['Interfaces','show interface brief'],['VLANs','show vlan brief'],['MAC table','show mac address-table'],['Routes','show ip route'],['Port-channels','show port-channel summary'],['LLDP','show lldp neighbors'],['Version','show version']);
  case 'eos':return Q(['Interfaces','show interfaces status'],['VLANs','show vlan'],['MAC table','show mac address-table'],['Routes','show ip route'],['MLAG','show mlag'],['LLDP','show lldp neighbors'],['Version','show version']);
  case 'junos':return Q(['Interfaces','show interfaces terse'],['VLANs','show vlans'],['MAC table','show ethernet-switching table'],['Routes','show route'],['LLDP','show lldp neighbors'],['Alarms','show chassis alarms'],['Version','show version']);
  case 'aruba':return Q(['Interfaces','show interface brief'],['VLANs','show vlan'],['MAC table','show mac-address-table'],['Routes','show ip route'],['LLDP','show lldp neighbor-info'],['Images','show images'],['Version','show version']);
  case 'fortios':return Q(['Status','get system status'],['Interfaces','get system interface physical'],['Routes','get router info routing-table all'],['Sessions','diagnose sys session list'],['Policies','show firewall policy'],['HA','get system ha status']);
  case 'panos':return Q(['System','show system info'],['Interfaces','show interface all'],['Routes','show routing route'],['Sessions','show session all'],['Policies','show running security-policy'],['HA','show high-availability state']);
  case 'ftd':return Q(['Version','show version'],['Interfaces','show interface ip brief'],['Routes','show route'],['NAT','show nat'],['Conns','show conn']);
  case 'nvue':return Q(['Interfaces','nv show interface'],['System','nv show system'],['Routes','nv show vrf default router rib ipv4 route'],['Image','nv show system image'],['Pending','nv config diff']);
  case 'nvos':return Q(['System','nv show system'],['Interfaces','nv show interface']);
  case 'fboss':return Q(['Ports','fboss2 show port'],['Interfaces','fboss2 show interface'],['LLDP','fboss2 show lldp'],['Routes','fboss2 show route'],['Optics','fboss2 show transceiver'],['Product','fboss2 show product'],['Version','fboss2 show version']);
  case 'sonic':return Q(['Interfaces','show interfaces status'],['VLANs','show vlan brief'],['Routes','show ip route'],['BGP','show ip bgp summary'],['LLDP','show lldp table'],['Version','show version']);
  case 'opengear':return Q(['Serial ports','ogcli get ports'],['Version','ogcli get system/version'],['Interfaces','ifconfig'],['Connect','pmshell']);
  case 'ap':{const mk=String(d?.modelKey??'');
   if(/^ap-\d/.test(mk))return Q(['Version','show version'],['APs','show aps'],['Networks','show network'],['Clients','show clients'],['Interfaces','show ip interface brief']);
   if(/^fap/.test(mk))return Q(['Status','get system status'],['Config','cfg -s']);
   if(/^(u\d|u6|uap)/.test(mk))return Q(['Status','info'],['Wireless','iwconfig']);
   return Q(['Version','show version'],['Controller','show capwap client rcb'],['Summary','show summary'],['Clients','show clients'],['Interfaces','show ip interface brief']);}
  case 'unifi':return d?.kind==='switch'?Q(['Status','info'],['Ports','swctrl port show']):Q(['Status','info'],['Addresses','ip a'],['Device','ubnt-device-info summary']);
  case 'meraki':return Q(['Status','show status']);
  case 'host':return d&&(d.kind==='patch'||d.kind==='power'||d.kind==='phone'||(d.kind==='workstation'&&/^g\d-|camera/i.test(String(d.modelKey??''))))?[]:d&&d.kind==='workstation'?Q(['IP config','ipconfig /all'],['ARP','arp -a'],['Route','route print'],['Netstat','netstat -an']):Q(['Addresses','ip -br addr'],['Routes','ip route'],['Neighbours','ip neigh'],['Sockets','ss -tuln']);
  default:return [];}
}
/** flavour of a device for the functions above */
export const completeFlavorOf=(d:Device):CompleteFlavor=>/^(cm\d|opengear|og-)/i.test(String(d.modelKey??''))?'opengear':flavorOf(d);
