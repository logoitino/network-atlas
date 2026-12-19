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

export type CompleteFlavor=Flavor|'sonic'|'vtysh'|'opengear'|'cumulus';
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
 fboss:T({}),
 vtysh:T({configure:T({terminal:'Enter FRR configuration mode'}),show:T({'running-config':'FRR running configuration',ip:T({route:'IPv4 RIB',bgp:T({summary:'BGP peer summary',neighbors:'BGP neighbours'}),ospf:T({neighbor:'OSPF neighbours'})})}),write:T({memory:'Save FRR configuration'}),exit:'Exit vtysh'}),
 'vtysh:config':T({hostname:'Router hostname',interface:'Enter interface submode',router:T({bgp:'BGP configuration',ospf:'OSPFv2 configuration'}),ip:T({route:'Static IPv4 route',address:'Interface IPv4 CIDR',ospf:T({area:'Assign interface to OSPF area'})}),bgp:T({'router-id':'BGP router ID'}),neighbor:'BGP peer','address-family':T({ipv4:T({unicast:'IPv4 unicast AF'})}),network:'Advertise prefix','passive-interface':'Suppress OSPF hellos',no:'Negate statement',end:'Return to vtysh exec',exit:'Leave submode'}),
 sonic:T({show:T({interfaces:T({status:'Interface status',counters:'Counters',description:'Interface descriptions',portchannel:'LAGs',transceiver:T({eeprom:'Optic EEPROM & DOM',presence:'Optic presence'})}),version:'SONiC version',platform:T({summary:'Platform & HwSKU',syseeprom:'System EEPROM',psustatus:'PSU status',fan:'Fan trays',temperature:'Sensors'}),ip:T({route:'Routes',interfaces:'L3 interfaces',protocol:'Routing protocols',bgp:T({summary:'BGP summary',neighbors:'BGP neighbours'}),ospf:T({neighbor:'OSPF neighbours'})}),ipv6:T({interfaces:'IPv6 interfaces',route:'IPv6 routes'}),vlan:T({brief:'VLANs',config:'VLAN config'}),mac:'MAC address table',arp:'ARP table',lldp:T({table:'LLDP neighbours',neighbors:'LLDP detail'}),runningconfiguration:T({all:'Running configuration',bgp:'FRR BGP config'})}),config:T({interface:T({startup:'Enable port',shutdown:'Disable port',ip:'Add/remove IP',speed:'Set port speed',mtu:'Set MTU',fec:'Set FEC',description:'Set description',breakout:'Port breakout'}),vlan:T({add:'Create VLAN',del:'Remove VLAN',member:'VLAN membership'}),portchannel:'PortChannel LAG',route:'Static route',save:'Save config_db.json',reload:'Reload config_db.json',hostname:'Hostname'}),'sonic-installer':T({list:'Installed images',install:'Install an image','set-default':'Default image'}),vtysh:'Enter FRRouting CLI',sudo:T({config:T({interface:'Interface settings',vlan:'VLANs',route:'Static routes',hostname:'Hostname',save:'Save config_db.json',reload:'Reload config_db.json'})}),ping:'Ping',traceroute:'Traceroute',ip:'Linux ip'}),
 iosxr:T({show:T({ipv4:T({interface:T({brief:'IPv4 interface summary'})}),ipv6:T({interface:T({brief:'IPv6 interface summary'})}),interfaces:T({brief:'Interface brief',description:'Interface descriptions'}),route:'RIB routes',bgp:T({summary:'BGP summary',neighbors:'BGP neighbours'}),ospf:T({neighbor:'OSPF neighbours',interface:'OSPF interfaces'}),platform:'Node/card state',inventory:'FRU inventory',version:'IOS XR version','running-config':'Active configuration',arp:'ARP cache',lldp:T({neighbors:'LLDP neighbours'}),cdp:T({neighbors:'CDP neighbours'}),logging:'Syslog'}),configure:'Enter candidate config mode',ping:'Ping',traceroute:'Traceroute',exit:'Exit'}),
 'iosxr:config':T({hostname:'Router hostname',interface:'Configure an interface',router:T({static:'Static routes',ospf:'OSPFv2',bgp:'BGP'}),commit:'Commit candidate changes',abort:'Discard candidate changes and exit',show:T({commit:T({changes:T({diff:'Candidate diff'})}),configuration:'Candidate configuration'}),root:'Return to global config',end:'Commit/exit to EXEC',exit:'Leave submode'}),
 ciena:T({software:T({show:'SAOS / Waveserver software version'}),chassis:T({show:'Chassis & PSU health'}),port:T({show:'Port status table',set:'Set port state'}),xcvr:T({show:'Transceiver diagnostics'}),pon:T({olt:T({show:'XGS-PON Micro-OLT status'})}),ptp:T({show:'WaveLogic coherent optical PTPs'}),service:T({show:'Optical tributary services'}),fds:T({show:'Forwarding domains'}),fdb:T({show:'MAC forwarding database'}),ip:T({interface:T({show:'IP interfaces'}),route:T({show:'IP routes'})}),rib:T({show:'IPv4 RIB'}),bgp:T({peer:T({show:'BGP peers'})}),lldp:T({show:'LLDP neighbours'}),alarms:T({show:'Active alarms'}),configuration:T({show:'Running config',save:'Save config'}),show:T({system:'6500 RLS / Polatis system',slots:'6500 RLS slots','optical-power':'Optical power','roadm':T({connections:'ROADM cross-connects'}),'cross-connects':'Polatis OCS cross-connects','port-power':'Polatis OPM power',alarms:'Active alarms','running-config':'Running config'}),config:'Enter SAOS 10 TDS config mode',ping:'Ping',traceroute:'Traceroute'}),
 nodegrid:T({show:T({'/system/about/':'Model, Nodegrid OS version, serial','/settings/devices/':'Serial ports ttyS1..ttyS48','/settings/network_connections/':'OOB NICs'}),set:T({'/settings/devices/ttyS1/':'Configure serial port','/settings/system_preferences/':'System hostname'}),commit:'Commit staged settings',connect:T({ttyS1:'Attach to serial port 1',ttyS2:'Attach to serial port 2'}),cd:'Change directory',ls:'List nodes',pwd:'Current path',ping:'Ping',help:'Help',exit:'Log out'}),
 opengear:T({ogcli:T({get:T({ports:'Serial ports','system/version':'Firmware version','system/hostname':'Hostname',physifs:'Network interfaces'}),update:T({port:'Serial port settings','system/hostname':'Hostname'}),help:'Usage'}),pmshell:'Connect to a serial port (Ctrl+] then q to quit)',config:T({'-g':'Get a config value','-s':'Set a config value'}),ifconfig:'Network interfaces',ping:'Ping',exit:'Log out'}),
 ap:T({show:T({version:'Software version',capwap:T({client:T({rcb:'Controller join state'})}),ip:T({interface:T({brief:'Interfaces'})}),'running-config':'AP configuration',boot:'Boot image',dot11:T({radio:'Radios'})}),enable:'Privileged mode',ping:'Ping',exit:'Exit'}),
 unifi:T({info:'Device status','set-inform':'Controller URL','mca-cli':'Device CLI',swctrl:T({port:T({show:'Port status'})}),reboot:'Reboot'}),
};
/** a representative device per flavour (completion works without a board) */
const SAMPLE:Record<string,string>={ios:'c9300-48p',iosxr:'asr9902',nxos:'nexus-93180yc-fx3',eos:'arista-720xp-48zc2',junos:'ex4400-48p',aruba:'cx6300m-48p',fortios:'fortigate-100f',panos:'pa-3220',sonic:'wedge400',ciena:'ciena-8112',nodegrid:'zpe-nodegrid-t48r',nvue:'sn5600',host:'r760'};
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
  case 'ios':{
   const mk=String(d?.modelKey??'');
   if(/^c9800/i.test(mk))return Q(['Interfaces','show ip interface brief'],['Wireless','show wireless summary'],['APs','show ap summary'],['WLANs','show wlan summary'],['Clients','show wireless client summary'],['Version','show version']);
   return d&&d.kind!=='switch'?Q(['Interfaces','show ip interface brief'],['Routes','show ip route'],['CDP','show cdp neighbors'],['NAT','show ip nat translations'],['Version','show version'],['Logs','show logging']):Q(['Interfaces','show interfaces status'],['VLANs','show vlan brief'],['MAC table','show mac address-table'],['Trunks','show interfaces trunk'],['STP','show spanning-tree summary'],['LLDP','show lldp neighbors'],['Version','show version'],['PoE','show power inline']);
  }
  case 'iosxr':return Q(['Interfaces','show ipv4 interface brief'],['Routes','show route'],['BGP','show bgp summary'],['OSPF','show ospf neighbor'],['Platform','show platform'],['LLDP','show lldp neighbors'],['Version','show version']);
  case 'nxos':return Q(['Interfaces','show interface brief'],['VLANs','show vlan brief'],['MAC table','show mac address-table'],['Routes','show ip route'],['Port-channels','show port-channel summary'],['LLDP','show lldp neighbors'],['Version','show version']);
  case 'eos':return Q(['Interfaces','show interfaces status'],['VLANs','show vlan'],['MAC table','show mac address-table'],['Routes','show ip route'],['MLAG','show mlag'],['LLDP','show lldp neighbors'],['Version','show version']);
  case 'junos':{
   const mk=String(d?.modelKey??'');
   if(d?.kind==='firewall'||/^srx/i.test(mk))return Q(['Interfaces','show interfaces terse'],['Zones','show security zones'],['Policies','show security policies'],['Sessions','show security flow session'],['Routes','show route'],['Alarms','show chassis alarms'],['Version','show version']);
   if(d?.kind==='router'||/^(mx|ptx)\d/i.test(mk))return Q(['Interfaces','show interfaces terse'],['Routes','show route'],['BGP','show bgp summary'],['OSPF','show ospf neighbor'],['LLDP','show lldp neighbors'],['Alarms','show chassis alarms'],['Version','show version']);
   return Q(['Interfaces','show interfaces terse'],['VLANs','show vlans'],['MAC table','show ethernet-switching table'],['Routes','show route'],['LLDP','show lldp neighbors'],['Alarms','show chassis alarms'],['Version','show version']);
  }
  case 'aruba':return Q(['Interfaces','show interface brief'],['VLANs','show vlan'],['MAC table','show mac-address-table'],['Routes','show ip route'],['LLDP','show lldp neighbor-info'],['Images','show images'],['Version','show version']);
  case 'fortios':return d?.kind==='switch'||/^fs-\d/i.test(String(d?.modelKey??''))
   ?Q(['Status','get system status'],['Ports','diagnose switch physical-ports summary'],['VLANs','show switch vlan'],['MAC table','diagnose switch mac-address list'],['LLDP','get switch lldp neighbors-summary'],['PoE','diagnose switch physical-ports poe summary'])
   :Q(['Status','get system status'],['Interfaces','get system interface physical'],['Routes','get router info routing-table all'],['Sessions','diagnose sys session list'],['Policies','show firewall policy'],['HA','get system ha status']);
  case 'panos':return Q(['System','show system info'],['Interfaces','show interface all'],['Routes','show routing route'],['Sessions','show session all'],['Policies','show running security-policy'],['HA','show high-availability state']);
  case 'ftd':return Q(['Version','show version'],['Interfaces','show interface ip brief'],['Routes','show route'],['NAT','show nat'],['Conns','show conn']);
  case 'nvue':return Q(['Interfaces','nv show interface'],['System','nv show system'],['Routes','nv show vrf default router rib ipv4 route'],['Image','nv show system image'],['Pending','nv config diff']);
  case 'nvos':return Q(['System','nv show system'],['Interfaces','nv show interface']);
  case 'sonic':return Q(['Interfaces','show interfaces status'],['IP interfaces','show ip interfaces'],['Routes','show ip route'],['BGP','show ip bgp summary'],['Optics DOM','show interfaces transceiver eeprom'],['LLDP','show lldp table'],['Platform','show platform summary'],['Version','show version']);
  case 'ciena':{
   const mk=String(d?.modelKey??'');
   if(mk==='polatis-7000n')return Q(['System','show system'],['Cross-connects','show cross-connects'],['Port power','show port-power']);
   if(mk==='ciena-rls')return Q(['System','show system'],['Slots','show slots'],['Optical power','show optical-power'],['ROADM','show roadm connections'],['Alarms','show alarms']);
   if(mk==='ciena-waveserver-5')return Q(['Software','software show'],['Chassis','chassis show'],['Ports','port show'],['Coherent PTPs','ptp show'],['Services','service show']);
   return Q(['Software','software show'],['Chassis','chassis show'],['Ports','port show'],['Optics','xcvr show'],['PON OLT','pon olt show'],['Routes','rib show']);
  }
  case 'nodegrid':return Q(['About','show /system/about/'],['Serial ports','show /settings/devices/'],['Network','show /settings/network_connections/'],['Connect ttyS1','connect ttyS1']);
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
