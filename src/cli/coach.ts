/* CLI coaching: one-line "% Tip:" hints after errors, plain-English command explanations, and
   context-aware next-command suggestions. Pure functions over the board; never change config. */
import {familyOf,showCommandsFor} from './intents.ts';
import {isUnifi,unifiRole} from './unifi.ts';
import {at,type Board,type Device} from '../board.ts';
import {portProfile} from '../switching.ts';
import {cliName,longIf,flavorOf,extOf,orderedPorts,linkUp,mask2len,netOf,maskToWild,cableOn,type Flavor} from './common.ts';
import {iosParse,iosNext,iosExpand,IOS_MODES,type CliMode,type CliSession} from './ios.ts';

let TIPS=true;
/** Turn coaching tips on/off for every console (also `tips` / `no tips` at any prompt). */
export function setCliTips(on:boolean){TIPS=on;}
export const cliTipsOn=()=>TIPS;

// ------------------------------------------------------------------ helpers
function lev(a:string,b:string):number{const m=a.length,n=b.length;const dp=Array.from({length:m+1},(_,i)=>[i,...Array(n).fill(0)]);for(let j=1;j<=n;j++)dp[0][j]=j;
 for(let i=1;i<=m;i++)for(let j=1;j<=n;j++){dp[i][j]=Math.min(dp[i-1][j]+1,dp[i][j-1]+1,dp[i-1][j-1]+(a[i-1]===b[j-1]?0:1));if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])dp[i][j]=Math.min(dp[i][j],dp[i-2][j-2]+1);}return dp[m][n];}
const firstPort=(d:Device)=>{const ps=orderedPorts(d);const front=ps.filter(p=>!/^(Sk|Mg|Con)/.test(p));return front.find(p=>cableOn({version:1,devices:[d],racks:[],cables:[]},d.id,p))??front[0]??ps[0];};
const ifExample=(d:Device)=>{const p=firstPort(d);return p?cliName(d,p):'GigabitEthernet1/0/1';};
const MODE_ENTRY:Partial<Record<CliMode,(d:Device)=>string>>={
 if:d=>`interface ${ifExample(d)}`,vlan:()=>'vlan 10',router:()=>'router ospf 1',dhcp:()=>'ip dhcp pool LAN',line:()=>'line vty 0 4',svi:()=>'interface vlan 10',loop:()=>'interface loopback 0',acl:()=>'ip access-list extended NAME',po:()=>'interface port-channel 1',
};
const MODE_NAME:Partial<Record<CliMode,string>>={if:'an interface',vlan:'a VLAN',router:'a routing-protocol',dhcp:'a DHCP-pool',line:'a line',svi:'an interface',loop:'an interface',acl:'an access-list',po:'a port-channel'};
const EXAMPLES:[RegExp,string][]=[
 [/^ip address$/,'`ip address` needs an address and a mask, e.g. `ip address 10.0.10.1 255.255.255.0`'],
 [/^ip address \S+$/,'add the subnet mask after the address, e.g. `ip address 10.0.10.1 255.255.255.0`'],
 [/^switchport access( vlan)?$/,'give the VLAN number, e.g. `switchport access vlan 20`'],
 [/^switchport mode$/,'choose `switchport mode access` (one VLAN, end hosts) or `switchport mode trunk` (many VLANs, switch links)'],
 [/^switchport trunk allowed( vlan)?$/,'list VLANs, e.g. `switchport trunk allowed vlan 10,20` (or `add 30`)'],
 [/^ip route( \S+){0,2}$/,'a static route needs prefix, mask and next hop, e.g. `ip route 0.0.0.0 0.0.0.0 10.0.0.1`'],
 [/^router( ospf)?$/,'give a process number, e.g. `router ospf 1`'],
 [/^network( \S+){0,2}( area)?$/,'OSPF networks use a wildcard and an area, e.g. `network 10.0.0.0 0.0.0.255 area 0`; DHCP pools use `network 10.0.10.0 255.255.255.0`'],
 [/^hostname$/,'give a name, e.g. `hostname CORE-SW1`'],
 [/^vlan$/,'give a VLAN ID, e.g. `vlan 20`'],
 [/^interface( range| vlan)?$/,'name the interface, e.g. `interface GigabitEthernet1/0/1`, `interface range g1/0/1 - 4` or `interface vlan 10`'],
 [/^ping$/,'give an IP address or hostname, e.g. `ping 10.0.10.1`'],
 [/^channel-group( \d+)?( mode)?$/,'e.g. `channel-group 1 mode active` (LACP)'],
 [/^spanning-tree vlan( \S+)?( priority)?$/,'e.g. `spanning-tree vlan 10 priority 24576` or `spanning-tree vlan 10 root primary` (24576, unless the current root is already lower)'],
 [/^ip dhcp( pool| excluded-address)?$/,'e.g. `ip dhcp excluded-address 10.0.10.1 10.0.10.10` then `ip dhcp pool LAN`'],
 [/^(default-router|dns-server)$/,'give an IP address, e.g. `default-router 10.0.10.1`'],
 [/^encapsulation( dot1q)?$/,'e.g. `encapsulation dot1Q 10` (the VLAN this subinterface carries)'],
 [/^show( ip)?$/,'try `show ip interface brief`, `show running-config` or `show ?` for the list'],
 [/^copy( running-config)?$/,'save with `copy running-config startup-config` (or `write memory`)'],
 [/^access-list( \d+)?$/,'e.g. `access-list 10 permit 10.0.10.0 0.0.0.255`'],
 [/^ip access-group( \S+)?$/,'e.g. `ip access-group 10 in` (apply on the interface)'],
];
const NX_EQUIV:[RegExp,string][]=[[/^show interfaces? status$/,'show interface brief'],[/^show ip int(erface)? br(ief)?$/,'show ip interface brief vrf all'],[/^show etherchannel summary$/,'show port-channel summary'],[/^write( memory)?$/,'copy running-config startup-config']];
const JUNOS_EQUIV:[RegExp,string][]=[[/^sh(ow)? ip int(erface)?( br(ief)?)?$/,'show interfaces terse'],[/^sh(ow)? ip route/,'show route'],[/^sh(ow)? run(ning-config)?$/,'show configuration'],[/^conf(igure)?( t(erminal)?)$/,'configure'],[/^sh(ow)? mac( address-table)?/,'show ethernet-switching table'],[/^sh(ow)? vlan( brief)?$/,'show vlans'],[/^sh(ow)? (cdp|lldp) nei/,'show lldp neighbors'],[/^(write( mem(ory)?)?|copy run(ning-config)? start(up-config)?)$/,'commit (from configuration mode)'],[/^sh(ow)? ip ospf nei/,'show ospf neighbor'],[/^int(erface)? (\S+)/,'set interfaces <name> unit 0 family inet address A.B.C.D/len'],[/^(no )?shut(down)?$/,'set|delete interfaces <name> disable'],[/^hostname (\S+)/,'set system host-name <name>'],[/^vlan (\d+)/,'set vlans NAME vlan-id <id>'],[/^ip route /,'set routing-options static route P/len next-hop A.B.C.D'],[/^enable$/,'nothing — Junos logs you in with full rights; type `configure` to edit'],[/^sh(ow)? spanning-tree/,'show spanning-tree bridge']];
const SONIC_EQUIV:[RegExp,string][]=[[/^sh(ow)? ip int(erface)? br(ief)?$/,'show ip interfaces'],[/^sh(ow)? run(ning-config)?$/,'show runningconfiguration all'],[/^(conf(igure)?( t(erminal)?)?|enable)$/,'sudo config … (or enter `vtysh` for FRRouting `configure terminal`)'],[/^(no )?shut(down)?$/,'sudo config interface startup|shutdown <port>'],[/^write( memory)?$|^copy run/,'sudo config save -y']];

const isError=(out:string)=>/% (Invalid|Incomplete|Ambiguous|Unknown command|Unrecognized)|syntax error|unknown command\.|command not found|subcommand not found|Error: No such command|is not recognized as an internal/.test(out);

/** One "% Tip:" line for an error, or '' when no tip adds value. */
export function coachTip(d:Device,s:CliSession,line:string,output:string):string{
 if(!TIPS||!isError(output)||/Not simulated in Network Atlas/.test(output))return '';
 /* the console already explained it (e.g. "HSRP isn't supported on … EOS uses VRRP / VARP"): one tip, never two that contradict */
 if(/(^|\n)% Tip:/.test(output))return '';
 const raw=line.trim();if(!raw)return '';
 const f=flavorOf(d);
 if(f==='junos'){const cfg=s.mode!=='exec'&&s.mode!=='user';
  if(!cfg&&/^(set|delete|edit|commit|rollback|activate|deactivate)\b/.test(raw)&&!/^set cli\b/i.test(raw))return `% Tip: \`${raw.split(/\s+/)[0]}\` is a configuration-mode command — type \`configure\` first (changes apply on \`commit\`).`;
  if(cfg&&/^(ping|traceroute|clear|request|monitor|telnet|ssh)\b/.test(raw))return `% Tip: in configuration mode, run operational commands with \`run\` (\`run ${raw}\`).`;
  if(/^en(able)?$/.test(raw))return '% Tip: Junos has no `enable` — you are logged in with full rights; type `configure` to change the configuration.';
  for(const [re,eq] of JUNOS_EQUIV)if(re.test(raw))return `% Tip: on Junos use \`${eq}\`.`;return '% Tip: Junos commands: `show interfaces terse`, `show route`, `configure` → `set …` → `commit`. Type `?` for the list.';}
 if(f==='sonic'){for(const [re,eq] of SONIC_EQUIV)if(re.test(raw))return `% Tip: on SONiC use \`${eq}\`.`;return '';}
 if(f==='iosxr'){if(/^ip address /i.test(raw))return '% Tip: IOS XR uses `ipv4 address <ip> <mask>` (or `/len`), staged until `commit`.';if(/^write|^copy run/i.test(raw))return '% Tip: IOS XR saves active config on `commit` (inside `configure` mode).';return '';}
 if(f==='ciena'||f==='nodegrid'||f==='opengear'||f==='nvue'||f==='nvos')return '';
 if(f==='host'||f==='ap'||f==='unifi'||f==='meraki'||f==='webui'||f==='none')return '';
 if(f==='fortios'){if(/^(interface|ip address|hostname|show run|show ip|conf(igure)? t|enable|no shut)/.test(raw))return '% Tip: FortiOS is object based: `config system interface` → `edit "port1"` → `set ip 192.168.1.1 255.255.255.0` → `next` → `end`. Policies live under `config firewall policy`.';return /^config /.test(raw)?'% Tip: sections include `system interface`, `router static`, `firewall policy`, `firewall address`, `system dhcp server`, `system admin`.':'';}
 if(f==='panos'){if(/^(interface|ip address|hostname|show run|show ip|conf t|enable)/.test(raw))return '% Tip: PAN-OS uses `configure` → `set network interface ethernet ethernet1/1 layer3 ip 192.168.1.1/24` → `set zone trust network layer3 ethernet1/1` → `commit`.';return /^set /.test(raw)&&!/^set cli\b/i.test(raw)?'% Tip: set statements need configuration mode — type `configure` first.':'';}
 if(f==='aruba'){if(/^switchport/.test(raw))return '% Tip: on AOS-CX use `vlan access 10` or `vlan trunk allowed 10,20` under the interface.';if(/^ip address \S+ \S+$/.test(raw))return '% Tip: AOS-CX takes CIDR addresses: `ip address 10.0.10.1/24` (physical ports need `routing` first).';if(/^enable$/.test(raw))return '';return '';}
 if(f==='nxos'){for(const [re,eq] of NX_EQUIV)if(re.test(raw))return `% Tip: on NX-OS use \`${eq}\`.`;
  if(/^router ospf/.test(raw))return '% Tip: NX-OS needs `feature ospf` before `router ospf`.';
  if(/^int(erface)? vlan/.test(raw))return '% Tip: NX-OS needs `feature interface-vlan` before SVIs.';
  if(/channel-group .* (active|passive)/.test(raw))return '% Tip: NX-OS needs `feature lacp` for LACP modes (or use `mode on`).';}
 if((f==='eos'||f==='nxos'||f==='ios')&&/^(set|delete|commit)\b/.test(raw)&&/% Invalid/.test(output))return /^commit/.test(raw)?(f==='eos'?'% Tip: EOS applies each command immediately; `write memory` saves it (`commit` exists only inside `configure session NAME`).':'% Tip: IOS applies each command immediately — save with `write memory` (or `copy running-config startup-config`).'):`% Tip: \`${raw.split(/\s+/)[0]}\` is Junos/PAN-OS syntax — on ${f==='eos'?'EOS':f==='nxos'?'NX-OS':'IOS'} configure line by line, e.g. \`vlan 10\` → \`name USERS\`.`;
 if((f==='ios'||f==='nxos'||f==='eos')&&/^int(e(r(f(a(c(e)?)?)?)?)?)?\s+\S/i.test(raw)&&/% Invalid/.test(output)){const nm=raw.replace(/^\S+\s+(range\s+)?/i,'');const ps=orderedPorts(d);return `% Tip: ${nm} is not an interface on this ${d.kind} — you are still in global configuration. Its ports are ${ps.length?`${cliName(d,ps[0])} … ${cliName(d,ps[ps.length-1])}`:'listed by `show interfaces status`'} (Vlan, Loopback and Port-channel too).`;}
 const mode=s.mode;
 // 1) the command exists in another mode
 if(/% (Invalid|Incomplete|Unknown command)/.test(output)){
  const okIn=(m:CliMode)=>{const k=iosParse(d,m,raw);return k==='ok';};
  if(mode==='user'&&okIn('exec'))return '% Tip: you\'re in user EXEC (`>`) — type `enable` first.';
  if((mode==='user'||mode==='exec')&&okIn('config'))return `% Tip: \`${raw.split(/\s+/)[0]}\` is a configuration command — type \`configure terminal\` first.`;
  if(mode!=='user'&&mode!=='exec'&&okIn('exec'))return `% Tip: that is an EXEC command — prefix it with \`do\` (\`do ${raw}\`) or type \`end\` first.`;
  for(const m of ['if','vlan','router','dhcp','line','acl'] as CliMode[]){if(m===mode||(m==='if'&&['if','if-range','subif','svi','loop','po'].includes(mode)))continue;
   if(okIn(m)){const tk=raw.trim().split(/\s+/);const kw=(/^(ip|no|spanning-tree|channel-group|standby)$/.test(tk[0])&&tk[1]?tk.slice(0,tk[0]==='ip'&&tk[2]&&!/^\d/.test(tk[2])?3:2):tk.slice(0,1)).join(' ');
    if(tk[0]==='switchport'&&d.kind!=='switch')return `% Tip: \`switchport\` only exists on switch ports — ${d.name}'s interfaces are routed: use \`interface ${MODE_ENTRY.if!(d).replace(/^interface /,'')}\` then \`ip address …\` (or a dot1Q sub-interface for VLANs).`;
    return `% Tip: \`${kw}\` is ${MODE_NAME[m]} command — enter \`${MODE_ENTRY[m]!(d)}\` first.`;}}
  if(['if','if-range'].includes(mode)&&d.kind!=='switch'&&/^(sw|switchport)/.test(raw))return '% Tip: routers have no switchports — give the interface an `ip address`, or use a subinterface (`interface g0/0/0.10` + `encapsulation dot1Q 10`).';
  if(mode==='if'&&d.kind==='switch'&&/^ip addr/.test(raw)&&!extOf(d).ifaces?.[s.port]?.routed)return '% Tip: a switchport has no IP — use `no switchport` first, or put the address on an SVI (`interface vlan 10`).';
 }
 // 2) missing argument
 if(/% Incomplete/.test(output)){const exp=expandIn(d,mode,raw);for(const [re,tip] of EXAMPLES)if(re.test(exp))return `% Tip: ${tip}.`;
  const nx=iosNext(d,mode,raw);if(nx){const opts=[...nx.kws.slice(0,5),...nx.args.slice(0,2)];if(opts.length)return `% Tip: \`${exp}\` needs more — next can be ${opts.map(o=>`\`${o}\``).join(', ')} (type \`${raw} ?\`).`;}}
 // 3) ambiguous
 if(/% Ambiguous/.test(output)){const lead=raw.replace(/\S+$/,''),word=raw.match(/\S+$/)![0].toLowerCase();const nx=iosNext(d,mode,lead);const c=(nx?.kws??[]).filter(k=>k.startsWith(word));if(c.length)return `% Tip: \`${word}\` matches ${c.slice(0,6).map(x=>`\`${x}\``).join(', ')} — type a few more letters.`;}
 // 4) typo at the caret / unknown first word
 const words=raw.split(/\s+/);let lead='',i=0;
 for(;i<words.length;i++){const nx=iosNext(d,mode,lead);if(!nx)break;const w=words[i].toLowerCase();const hit=nx.kws.filter(k=>k.startsWith(w));const argOk=nx.args.length>0&&iosNext(d,mode,lead+words[i]+' ')!==undefined;
  if(hit.length===1||argOk||nx.kws.includes(w)){lead+=words[i]+' ';continue;}
  const best=nx.kws.map(k=>({k,dist:Math.min(...[w.length,w.length+1].map(l=>lev(w,k.slice(0,l))))})).sort((a,b)=>a.dist-b.dist)[0]; /* compare against at least as many letters as typed: `ip` must not become `ping` */
  if(best&&w.length>=3&&best.dist<=(w.length<=4?1:2)&&!/^(vtp|mls|mac|track|glbp|isis)$/.test(w)){const fixed=[...lead.trim().split(/\s+/).filter(Boolean),best.k,...words.slice(i+1)].join(' ');const pk=iosParse(d,mode,fixed);if(pk!=='ok'&&pk!=='incomplete')break;const full=expandIn(d,mode,fixed);return `% Tip: did you mean \`${full}\`?`;} /* suggest only a small edit that really parses */
  break;}
 if(/% Unknown command/.test(output)&&words.length===1)return '% Tip: IOS treats an unknown single word as a host to telnet to — check the spelling or type `?` for the command list.';
 return '';
}
function expandIn(d:Device,mode:CliMode,line:string):string{try{const e=iosExpand(d,mode,line);return e||line;}catch{return line;}}

// ------------------------------------------------------------------ explainCommand
type Ex=[RegExp,(m:RegExpMatchArray,d:Device)=>string];
const IOS_EX:Ex[]=[
 [/^enable$/,()=>'Moves from user EXEC (`>`) to privileged EXEC (`#`), where you can view the full configuration and enter configuration mode. Nothing on the network changes.'],
 [/^disable$/,()=>'Drops back from privileged EXEC (`#`) to user EXEC (`>`). Nothing on the network changes.'],
 [/^configure terminal$/,()=>'Enters global configuration mode. Commands typed from now on change the running configuration immediately — the live network reacts as you type.'],
 [/^(end|exit)$/,m=>m[1]==='end'?'Leaves configuration mode and returns to privileged EXEC (like Ctrl-Z). Changes already made stay in effect.':'Leaves the current mode one level up (interface → global config → EXEC).'],
 [/^hostname (\S+)/,m=>`Renames the device to ${m[1]}. The prompt changes immediately and neighbours learn the new name through CDP/LLDP.`],
 [/^enable secret/,()=>'Sets the (hashed) password required by `enable`. Protects privileged EXEC; traffic is not affected.'],
 [/^banner motd/,()=>'Sets the message shown to anyone who connects to the console or VTY lines.'],
 [/^vlan (\S+)$/,m=>`Creates VLAN ${m[1]} in the switch's VLAN database and enters VLAN configuration mode. Ports join it with \`switchport access vlan ${m[1].split(',')[0]}\`; trunks must allow it to carry it between switches.`],
 [/^name (\S+)$/,m=>`Gives the current VLAN the name ${m[1]} (shown in \`show vlan brief\`). Forwarding is unchanged.`],
 [/^no vlan (\S+)/,m=>`Deletes VLAN ${m[1]}. Access ports still assigned to it become inactive and stop forwarding until moved to an existing VLAN.`],
 [/^interface range (.+)/,m=>`Selects several interfaces (${m[1]}) at once; every command that follows is applied to each of them.`],
 [/^interface vlan (\d+)/,m=>`Creates/edits the switched virtual interface (SVI) for VLAN ${m[1]} — the layer-3 gateway for hosts in that VLAN once it has an IP address and \`ip routing\` is on.`],
 [/^interface (loopback|Loopback)\s*(\d+)/,m=>`Creates logical interface Loopback${m[2]}: always up, ideal for router IDs and management addresses.`],
 [/^interface (port-channel|Port-channel)\s*(\d+)/,m=>`Edits Port-channel${m[2]}, the logical bundle of physical links; settings here apply to every member port.`],
 [/^interface (\S+)\.(\d+)$/,m=>`Creates subinterface ${m[1]}.${m[2]} for router-on-a-stick: pair it with \`encapsulation dot1Q ${m[2]}\` and an IP address to route that VLAN.`],
 [/^interface (\S+)$/,m=>`Enters configuration mode for interface ${m[1]}; the following commands (switchport, ip address, shutdown…) change only that port.`],
 [/^description (.+)/,m=>`Labels the interface "${m[1]}". Documentation only — shown in show commands.`],
 [/^shutdown$/,()=>'Administratively disables the interface: the link goes down, the peer loses carrier and every path through this port stops.'],
 [/^no shutdown$/,()=>'Enables the interface. If cabled to a powered, enabled peer the link comes up and traffic can flow.'],
 [/^switchport mode access$/,()=>'Makes the port an access port: it carries one VLAN, untagged — the usual setting for PCs, phones and servers.'],
 [/^switchport access vlan (\d+)/,m=>`Puts the access port in VLAN ${m[1]}. The attached host can now only talk directly to devices in VLAN ${m[1]}; reaching other VLANs needs a router or SVI.`],
 [/^switchport mode trunk$/,()=>'Makes the port an 802.1Q trunk that carries many VLANs tagged — used between switches and to routers or APs.'],
 [/^switchport trunk allowed vlan (add |remove )?(\S+)/,m=>`${m[1]?.trim()==='add'?'Adds':m[1]?.trim()==='remove'?'Removes':'Limits the trunk to'} VLAN(s) ${m[2]}${m[1]?' on the trunk\'s allowed list':''}. VLANs not allowed are dropped on this link.`],
 [/^switchport trunk native vlan (\d+)/,m=>`Frames in VLAN ${m[1]} cross this trunk untagged. Both ends must agree or traffic leaks between VLANs.`],
 [/^no switchport$/,()=>'Turns the switch port into a routed (layer-3) port so it can take an IP address. It stops switching VLAN traffic.'],
 [/^ip address (\S+) (\S+)/,m=>`Assigns ${m[1]}/${mask2len(m[2])} to the interface. The device now owns that address, answers ARP for it and adds a connected route to ${netOf(m[1],m[2])}/${mask2len(m[2])}.`],
 [/^ip helper-address (\S+)/,m=>`Relays DHCP broadcasts heard on this interface to the server ${m[1]}, so hosts here can get addresses from a server in another subnet.`],
 [/^ip default-gateway (\S+)/,(m,d)=>`Gives this layer-2 switch's own management traffic (ping, SSH, SNMP, syslog from its SVI) a gateway ${m[1]} for other subnets. It does not route user traffic and is ignored while \`ip routing\` is on${d.net?.ipRouting?' — which it is on this switch, so use `ip route 0.0.0.0 0.0.0.0 '+m[1]+'` instead':''}.`],
 [/^ip routing$/,()=>'Turns on IPv4 routing on a multilayer switch so SVIs and routed ports forward between subnets.'],
 [/^ip route (\S+) (\S+) (\S+)/,m=>`Adds a static route: traffic for ${m[1]}/${mask2len(m[2])} is sent to next hop ${m[3]}.${m[1]==='0.0.0.0'?' This is the default route (gateway of last resort).':''}`],
 [/^router ospf (\d+)/,m=>`Starts OSPF process ${m[1]} and enters router configuration. Add \`network\` statements to choose which interfaces run OSPF.`],
 [/^network (\S+) (\S+) area (\S+)/,m=>`Enables OSPF in area ${m[3]} on every interface whose address falls in ${m[1]} (wildcard ${m[2]}); the router forms adjacencies and advertises those subnets.`],
 [/^router-id (\S+)/,m=>`Sets the OSPF router ID to ${m[1]} — the name this router uses in the link-state database.`],
 [/^passive-interface (\S+)/,m=>`Advertises ${m[1]}'s subnet in OSPF but stops sending hellos there, so no neighbours form on it.`],
 [/^ip dhcp pool (\S+)/,m=>`Creates DHCP pool ${m[1]} on this device; add \`network\`, \`default-router\` and \`dns-server\` to start handing out leases.`],
 [/^network (\S+) (\S+)$/,m=>`Sets the DHCP pool's subnet to ${m[1]}/${mask2len(m[2])}; clients get addresses from this range.`],
 [/^default-router (\S+)/,m=>`DHCP clients receive ${m[1]} as their default gateway.`],
 [/^dns-server (\S+)/,m=>`DHCP clients receive ${m[1]} as their DNS server.`],
 [/^ip dhcp excluded-address (\S+)( \S+)?/,m=>`Keeps ${m[1]}${m[2]?` – ${m[2].trim()}`:''} out of every DHCP pool (reserve them for gateways and servers).`],
 /* name the protocol the mode really runs: mst/mstp is MSTP (802.1s, Arista EOS's default), not PVST+; EOS has no pvst mode */
 [/^spanning-tree mode (\S+)/,(m,d)=>/^mstp?$/.test(m[1])?'Runs MSTP (802.1s, rapid convergence like 802.1w): VLANs share a few spanning-tree instances (all in MST0 until you map them), each with one root and one priority. It is the default on Arista EOS and Aruba AOS-CX.'
  :m[1]==='pvst'&&flavorOf(d)==='eos'?'Arista EOS has no PVST+ mode (its modes are mstp, rapid-pvst, backup and none): use `spanning-tree mode rapid-pvst` for a spanning tree per VLAN.'
  :`Runs ${m[1]==='rapid-pvst'||m[1]==='rpvst'?'Rapid PVST+ (802.1w, converges in about a second)':'PVST+ (classic 802.1D)'} for every VLAN.`],
 /* AOS-CX priorities are 0-15, a multiple of 4096 (citation A277); its CIST is `spanning-tree priority`, an MSTI `spanning-tree instance N priority` (task 7) */
 [/^spanning-tree vlan (\S+) priority (\d+)/,(m,d)=>flavorOf(d)==='aruba'?`Sets this switch's bridge priority for VLAN ${m[1]} to ${m[2]} × 4096 = ${+m[2]*4096} (AOS-CX takes 0–15). It counts in \`spanning-tree mode rpvst\`; in MSTP, the AOS-CX default, use \`spanning-tree priority\`. The lowest priority becomes root bridge.`:`Sets this switch's bridge priority for VLAN ${m[1]} to ${m[2]}; the lowest priority becomes root bridge and decides which links forward or block.`],
 [/^spanning-tree priority (\d+)$/,(m,d)=>flavorOf(d)==='aruba'?`Sets this switch's MSTP bridge priority for instance 0 (the CIST) to ${m[1]} × 4096 = ${+m[1]*4096} (AOS-CX takes 0–15). In MSTP, the AOS-CX default, the lowest priority becomes root for every VLAN in instance 0.`:''], /* '' → "not a command": IOS / EOS / NX-OS refuse it */
 [/^spanning-tree instance (\d+) vlan (\S+)$/,(m,d)=>flavorOf(d)!=='aruba'?'':`Maps VLAN ${m[2]} to MST instance ${m[1]}: those VLANs then follow that instance's root and priority instead of instance 0's.`],
 [/^spanning-tree instance (\d+) priority (\d+)$/,(m,d)=>flavorOf(d)!=='aruba'?'':`Sets this switch's bridge priority for MST instance ${m[1]} to ${m[2]} × 4096 = ${+m[2]*4096}; the lowest priority becomes root for every VLAN mapped to that instance.`],
 [/^spanning-tree vlan (\S+) root (primary|secondary)/,m=>`Makes this switch the ${m[2]} root for VLAN ${m[1]} (priority ${m[2]==='primary'?24576:28672}).`],
 [/^spanning-tree portfast$/,()=>'Lets an edge port skip listening/learning and forward immediately — only for ports to single hosts.'],
 [/^spanning-tree bpduguard enable$/,()=>'Err-disables the port if a BPDU arrives — protects against someone plugging a switch into an edge port.'],
 [/^channel-group (\d+) mode (\S+)/,m=>`Adds the port to EtherChannel ${m[1]} (${m[2]==='active'||m[2]==='passive'?'LACP':m[2]==='on'?'static, no negotiation':'PAgP'}). Bundled links act as one logical link with combined bandwidth.`],
 [/^encapsulation dot1q (\d+)/i,m=>`This subinterface sends and receives frames tagged with VLAN ${m[1]}, routing that VLAN on a trunk link.`],
 [/^switchport port-security$/,()=>'Enables port security: only allowed MAC addresses may send on this access port; others trigger the violation action.'],
 [/^switchport port-security maximum (\d+)/,m=>`Allows at most ${m[1]} MAC address(es) on the port.`],
 [/^switchport port-security mac-address sticky/,()=>'Learns the MAC addresses seen on the port and writes them into the running configuration.'],
 [/^switchport port-security violation (\S+)/,m=>`On a violation the port will ${m[1]==='shutdown'?'go err-disabled (needs shutdown/no shutdown to recover)':m[1]==='restrict'?'drop the offending frames and log/count them':'silently drop the offending frames'}.`],
 [/^access-list (\d+) (permit|deny) (.+)/,m=>`Adds a line to ACL ${m[1]}: ${m[2]} traffic matching "${m[3]}". Nothing is filtered until the ACL is applied with \`ip access-group\`.`],
 [/^ip access-group (\S+) (in|out)/,m=>`Filters packets ${m[2]==='in'?'entering':'leaving'} this interface with ACL ${m[1]}; anything not permitted is dropped (implicit deny).`],
 [/^ip nat (inside|outside)$/,m=>`Marks the interface as the NAT ${m[1]} side.`],
 [/^ip nat inside source list (\S+) interface (\S+) overload/,m=>`Enables PAT: hosts matching ACL ${m[1]} share the address of ${m[2]} when leaving through it.`],
 [/^ip nat inside source static (\S+) (\S+)/,m=>`Permanently maps inside host ${m[1]} to public address ${m[2]} (one-to-one NAT).`],
 [/^(copy running-config startup-config|write memory|write)$/,()=>'Saves the running configuration to NVRAM so it survives a reload.'],
 [/^reload$/,()=>'Restarts the device. Unsaved changes would be lost on real hardware; links drop while it boots.'],
 [/^ping (\S+)/,m=>`Sends ICMP echo requests to ${m[1]}. "!" = reply, "." = timeout, "U" = unreachable — tests end-to-end layer-3 reachability.`],
 [/^traceroute (\S+)/,m=>`Lists each router hop on the path to ${m[1]} by sending probes with increasing TTL.`],
 [/^show running-config/,()=>'Displays the active configuration the device is using right now.'],
 [/^show startup-config/,()=>'Displays the saved configuration loaded at the next boot.'],
 [/^show ip interface brief/,()=>'One line per interface: IP address, admin status and line protocol — the fastest health check.'],
 [/^show ip route/,()=>'Shows the routing table: connected, static and OSPF routes and the gateway of last resort.'],
 [/^show (ip )?arp/,()=>'Shows IP-to-MAC mappings this device has learned with ARP.'],
 [/^show mac address-table/,()=>'Shows which MAC addresses the switch has learned on which port and VLAN.'],
 [/^show vlan/,()=>'Lists VLANs, their names and the access ports in each.'],
 [/^show interfaces trunk/,()=>'Lists trunk ports, native VLAN and the VLANs allowed, active and forwarding on each.'],
 [/^show interfaces status/,()=>'One line per port: connected/notconnect/disabled, VLAN, duplex, speed and media type.'],
 [/^show interfaces (\S+) transceiver/,m=>`Shows optical diagnostics (temperature, voltage, TX/RX power) for the module in ${m[1]}.`],
 [/^show interfaces? (\S+)/,m=>`Detailed status and counters for ${m[1]}: line state, speed, errors and traffic rates.`],
 [/^show spanning-tree/,()=>'Shows the root bridge and each port\'s STP role and state (forwarding, blocking).'],
 [/^show ip ospf neighbor/,()=>'Lists OSPF neighbours and adjacency state; FULL means routes are being exchanged.'],
 [/^show ip ospf/,()=>'Shows OSPF process, interface or database details.'],
 [/^show ip dhcp binding/,()=>'Lists addresses this DHCP server has leased and to which clients.'],
 [/^show (cdp|lldp) neighbors/,m=>`Lists directly connected devices discovered via ${m[1].toUpperCase()}: name, local and remote port.`],
 [/^show etherchannel summary|^show port-channel summary/,()=>'Lists port-channels and member flags (P = bundled, I = stand-alone, D = down).'],
 [/^show access-lists/,()=>'Lists ACL entries with their match counters.'],
 [/^show ip nat translations/,()=>'Lists active NAT/PAT translations.'],
 [/^show port-security/,()=>'Shows port-security limits, learned addresses and violations.'],
 [/^show version/,()=>'Shows software version, uptime, model and serial number.'],
 [/^show (environment|inventory|power inline|clock|history|logging)/,m=>`Displays ${m[1]} information. Read-only.`],
 [/^show /,()=>'Read-only status command; it does not change the network.'],
 [/^terminal length (\d+)$/i,m=>+m[1]===0?'Disables `--More--` output paging for this session so long outputs print all at once.':`Sets the terminal screen length to ${m[1]} lines per \`--More--\` page for this session.`],
 [/^terminal (no )?monitor$/i,m=>m[1]?'Stops copying live syslog messages to this terminal session.':'Copies live syslog messages to this terminal session.'],
 [/^page$/i,()=>'Re-enables `--More--` output paging for this AOS-CX session.'],
 [/^no page$/i,()=>'Disables `--More--` output paging for this AOS-CX session.'],
 [/^feature (\S+(?: \S+)?)/,m=>`Enables the NX-OS ${m[1]} feature so its commands become available.`],
 [/^nv overlay evpn$/,()=>'Enables the BGP EVPN control plane for VXLAN overlays on Cisco NX-OS.'],
 [/^vpc domain (\d+)/,m=>`Creates/enters Cisco NX-OS vPC domain ${m[1]} for active-active multi-chassis LACP EtherChannels.`],
 [/^peer-keepalive destination (\S+) source (\S+)/,m=>`Configures the out-of-band NX-OS vPC heartbeat between ${m[2]} and peer ${m[1]} to detect dual-active split-brain.`],
 [/^(?:role|system)-priority (\d+)/,m=>`Sets the NX-OS vPC priority to ${m[1]} (lower value is preferred).`],
 [/^vpc peer-link$/,()=>'Designates this Port-channel as the NX-OS vPC peer-link carrying control state and orphan traffic.'],
 [/^vpc (\d+)$/,m=>`Binds this Port-channel to NX-OS vPC member ID ${m[1]} across both vPC peers.`],
 [/^wlan (\S+) (\d+) (\S+)/,m=>`Creates/enters Cisco Catalyst 9800 WLC WLAN profile ${m[1]} (ID ${m[2]}) broadcasting SSID "${m[3]}".`],
 [/^client vlan (\d+)/,m=>`Maps wireless clients joining this WLC WLAN onto VLAN ${m[1]}.`],
 [/^security wpa/,()=>'Configures WPA2/WPA3 authentication or the pre-shared key on this Catalyst 9800 WLAN profile.'],
 [/^no (.+)/,m=>`Removes or reverts \`${m[1]}\` — the opposite of the command without \`no\`.`],
];
/* FortiOS / FortiSwitchOS edit configuration in tables: `config <table>` → `edit <entry>` → `set <key> <value>` → `next` → `end`.
   Before, every one of these lines was called "not a command" (HANDOFF 8b, 2026-12-12) */
const FOS_TABLE:Record<string,string>={'system interface':'interfaces: addresses, VLAN interfaces (vlanid on a parent port) and who may manage the device on each (allowaccess)','system console':'console settings such as output paging (more vs standard)','switch vlan':'the switch\'s VLANs','switch interface':'the switch ports: native and allowed VLANs, edge (PortFast) mode, PoE, LLDP','switch trunk':'link aggregation groups (LACP bundles)','switch lldp-profile':'LLDP-MED profiles, such as the voice VLAN a phone learns','switch stp instance':'spanning-tree (MSTP) instances; instance 0 carries every VLAN, so its priority picks the root','switch stp settings':'spanning-tree timers and settings','router static':'static routes','router ospf':'OSPF','router bgp':'BGP','firewall policy':'the policies that allow traffic between interfaces (FortiOS denies anything no policy allows)','firewall address':'named addresses for policies','system dhcp server':'DHCP servers per interface','system admin':'administrator accounts','system ha':'the high-availability cluster','system global':'global settings such as the hostname','vpn ipsec phase1-interface':'IPsec tunnels (phase 1)','vpn ipsec phase2-interface':'IPsec selectors (phase 2)','system sdwan':'SD-WAN members, health checks and rules'};
const FOS_KEY:Record<string,string>={'native-vlan':'the untagged VLAN of this port','allowed-vlans':'the tagged VLANs this port carries','vlanid':'the VLAN ID of this VLAN interface','interface':'the parent interface (internal = the switch itself)','ip':'the address and mask','allowaccess':'which management protocols this interface answers (ping, https, ssh…)','gateway':'the next hop','dst':'the destination prefix','edge-port':'edge (PortFast) mode: the port forwards at once, for end devices only','description':'a description','mode':'the mode','output':'console output paging (more = paged, standard = unpaged)','members':'the member ports','status':'enable or disable','srcintf':'where the traffic comes in','dstintf':'where it goes out','action':'accept or deny','nat':'source NAT on the way out','service':'the services (ports) it matches','schedule':'when it applies','vdom':'the virtual domain','password':'the password','accprofile':'the admin profile (rights)','hostname':'the hostname'};
const FOS_EX:Ex[]=[
 [/^config (.+)$/,m=>`Opens the \`${m[1]}\` table${FOS_TABLE[m[1]]?` (${FOS_TABLE[m[1]]})`:''}. FortiOS edits configuration in tables: \`edit\` an entry, \`set\` its values, \`next\`, then \`end\`.`],
 [/^edit (.+)$/,m=>`Selects entry ${m[1]} in the open table, creating it if it does not exist.`],
 [/^next$/,()=>'Finishes this entry; you stay in the table to edit another.'],
 [/^end$/,()=>'Closes the table. FortiOS applies the change at once (there is no separate save).'],
 [/^set priority (\d+)$/,m=>+m[1]>255?`Sets the bridge priority of this spanning-tree instance to ${m[1]} (steps of 4096; the lowest wins root: 24576 is the usual root, 28672 the backup).`:`Sets this entry's priority to ${m[1]}: on a FortiGate HA unit, the higher priority is preferred as primary (uptime is compared first unless \`override\` is enabled); on a spanning-tree instance, 0 is the most preferred root.`],
 [/^set (\S+) (.+)$/,m=>`Sets ${FOS_KEY[m[1]]?`${FOS_KEY[m[1]]} (\`${m[1]}\`)`:`\`${m[1]}\``} to ${m[2]} on this entry.`],
 [/^unset (\S+)$/,m=>`Clears \`${m[1]}\` on this entry, back to its default.`],
 [/^show (.+)$/,m=>`Shows the configuration of \`${m[1]}\` (the commands that build it).`],
 [/^(get|diagnose) (.+)$/,m=>`Shows live state: \`${m[1]} ${m[2]}\`.`],
];
const JUNOS_EX:Ex[]=[
 [/^configure$/,()=>'Enters Junos configuration mode. Changes go to a candidate configuration and do nothing until `commit`.'],
 [/^set cli screen-length (\d+)$/i,m=>+m[1]===0?'Disables Junos output paging for this operational session so long outputs print without stopping.':`Sets Junos operational output paging to ${m[1]} lines per screen.`],
 [/^set interfaces (\S+) unit (\d+) family inet address (\S+)/,m=>`Stages IP ${m[3]} on ${m[1]}.${m[2]} in the candidate configuration (applied on commit).`],
 [/^set interfaces (\S+) unit 0 family ethernet-switching interface-mode (\S+)/,m=>`Stages ${m[1]} as a layer-2 ${m[2]} port.`],
 [/^set interfaces (\S+) unit 0 family ethernet-switching vlan members (\S+)/,m=>`Stages ${m[1]} as a member of VLAN ${m[2]}.`],
 [/^set interfaces (\S+) disable/,m=>`Stages an administrative shutdown of ${m[1]}.`],
 [/^set vlans (\S+) vlan-id (\d+)/,m=>`Stages VLAN ${m[2]} named ${m[1]}.`],
 [/^set routing-options static route (\S+) next-hop (\S+)/,m=>`Stages a static route to ${m[1]} via ${m[2]}.`],
 [/^set protocols ospf area (\S+) interface (\S+)/,m=>`Stages OSPF area ${m[1]} on ${m[2]}.`],
 [/^set system host-name (\S+)/,m=>`Stages the hostname ${m[1]}.`],
 [/^delete (.+)/,m=>`Removes \`${m[1]}\` from the candidate configuration.`],
 [/^commit check$/,()=>'Validates the candidate configuration without applying it.'],
 [/^commit/,()=>'Validates and activates the candidate configuration — the network changes now. Junos keeps the previous versions for rollback.'],
 [/^rollback (\d)?/,m=>`Loads ${m[1]&&m[1]!=='0'?`the configuration from ${m[1]} commit(s) ago`:'the active configuration'} into the candidate (discarding uncommitted edits); commit to apply.`],
 [/^show \| compare/,()=>'Shows the differences between the candidate and the active configuration.'],
 [/^show interfaces terse/,()=>'One line per interface/unit with admin/link state and addresses.'],
 [/^show route/,()=>'Shows the inet.0 routing table.'],
 [/^show ethernet-switching table/,()=>'Shows learned MAC addresses per VLAN and interface.'],
 [/^show configuration/,()=>'Shows the active configuration.'],
 [/^show /,()=>'Read-only status command.'],
 [/^ping (\S+)/,m=>`Sends ICMP echo requests to ${m[1]}.`],
];
const SONIC_EX:Ex[]=[
 [/^show interfaces status/,()=>'Lists every front-panel SONiC port with lanes, speed, MTU, FEC, VLAN/routed mode and admin/oper link state.'],
 [/^show interfaces counters/,()=>'Shows byte/packet counters and error/drop rates per interface.'],
 [/^show ip interfaces/,()=>'Lists L3 interfaces (physical, VlanN, Loopback) with IPv4 prefixes and BGP neighbours.'],
 [/^show lldp (table|neighbors)/,()=>'Lists LLDP neighbours per port — used to verify cabling against the expected topology.'],
 [/^show ip route/,()=>'Shows the FRRouting RIB/FIB, including ECMP next hops and egress interfaces.'],
 [/^show arp|^nbrshow/,()=>'Shows the switch\'s IPv4 ARP neighbour table.'],
 [/^show interfaces transceiver/,()=>'Shows optic EEPROM vendor/part number and per-lane DOM optical power readings.'],
 [/^show (ip )?bgp/,()=>'Shows FRRouting BGP peers, session state and prefix counts.'],
 [/^show platform summary|^show version/,()=>'Shows SONiC version, Debian kernel, HwSKU, ASIC family and container images.'],
 [/^show runningconfiguration/,()=>'Displays the active SONiC / FRRouting running configuration.'],
 [/^show (vlan|mac|ipv6|isis|bfd|vrf|acl|pfc|queue|watermark|ntp|clock|uptime|users|processes|reboot-cause|services|environment|ndp|sflow)/,m=>`Displays SONiC ${m[1]} operational state and counters. Read-only.`],
 [/^docker (ps|stats)/,()=>'Displays the running SONiC Docker microservice containers (`syncd`, `swss`, `bgp`, `lldp`, `pmon`, `database`).'],
 [/^terminal length (\d+)$/i,m=>+m[1]===0?'Disables `--More--` output paging inside FRRouting `vtysh`.':`Sets FRRouting \`vtysh\` paging to ${m[1]} lines per screen.`],
 [/^(?:sudo )?config interface (startup|shutdown) (\S+)/,m=>`${m[1]==='shutdown'?'Disables':'Enables'} port ${m[2]} in CONFIG_DB.`],
 [/^(?:sudo )?config interface ip add (\S+) (\S+)/,m=>`Assigns ${m[2]} to ${m[1]} in SONiC CONFIG_DB (run \`sudo config save -y\` to persist).`],
 [/^(?:sudo )?config route add prefix (\S+) nexthop (\S+)/,m=>`Adds a static route to ${m[1]} via ${m[2]}.`],
 [/^vtysh/,()=>'Opens or executes commands inside the FRRouting daemon CLI (`router bgp`, `router ospf`).'],
 [/^(?:router (?:bgp|ospf|isis)|bgp router-id|neighbor \S+ remote-as|address-family ipv4|exit-address-family)/,()=>'Configures dynamic routing inside SONiC\'s FRRouting (`vtysh`) daemon.'],
 [/^ip (a|addr|route|neigh)/,()=>'Linux view of the switch\'s kernel interfaces, routes or neighbours.'],
];
const HOST_EX:Ex[]=[
 [/^ipconfig \/all/i,()=>'Shows full adapter details: MAC, DHCP server, lease times, DNS.'],
 [/^ipconfig \/release/i,()=>'Gives the DHCP address back; the PC has no IPv4 address until it renews.'],
 [/^ipconfig \/renew/i,()=>'Runs DHCP (Discover/Offer/Request/Ack) to get an address, mask, gateway and DNS.'],
 [/^ipconfig/i,()=>'Shows the PC\'s IPv4 address, mask and default gateway.'],
 [/^ping/i,()=>'Sends ICMP echo requests to test reachability; replies show round-trip time and TTL.'],
 [/^tracert|^traceroute/i,()=>'Lists each router hop on the way to the destination.'],
 [/^arp -a/i,()=>'Shows the PC\'s ARP cache: neighbours\' IP-to-MAC mappings.'],
 [/^nslookup/i,()=>'Asks the DNS server to resolve a name.'],
 [/^netsh interface ip set address .* static/i,()=>'Sets a static IP address, mask and gateway on the adapter (DHCP off).'],
 [/^netsh interface ip set address .* dhcp/i,()=>'Switches the adapter back to DHCP.'],
 [/^ip (?:-(?:br(?:ief)?|4|6|s) )*(?:a(?:ddr(?:ess)?)?|link)(?: show| list)?(?:\s+\S+)?$/i,()=>'Lists the server\'s interfaces with link state, MAC and IP addresses.'],
 [/^ifconfig/i,()=>'Displays network interface configuration, IP/MAC addresses and packet counters.'],
 [/^(?:Get-NetIPConfiguration|Get-NetAdapter|Get-NetRoute|Test-NetConnection|hostname|whoami|ver|systeminfo|tasklist)/i,()=>'Windows PowerShell / Command Prompt network and system diagnostic command.'],
 [/^(?:nmcli|resolvectl|systemctl|dig|host|curl|iptables|nft|cat \/etc\/)/i,()=>'Linux network manager, DNS, service or firewall inspection command.'],
 [/^ip addr add/i,()=>'Adds a static IP address to an interface.'],
 [/^ip route add default/i,()=>'Sets the default gateway.'],
 [/^ip (?:-(?:br(?:ief)?|4|6) )*(?:r|ro|route)(?: show)?/i,()=>'Shows the kernel IPv4 or IPv6 routing table.'],
 [/^ip route/i,()=>'Shows the kernel routing table.'],
 [/^ip (?:-(?:br(?:ief)?|4|6) )*(?:n|neigh|neighbor)/i,()=>'Shows the ARP/NDP neighbour table.'],
 [/^netsh (?:interface|wlan|advfirewall)\b/i,()=>'Inspects or configures Windows network interfaces, Wi-Fi profiles, or Windows Defender Firewall.'],
 [/^(?:status|help|renew|dhcp renew|show (?:ip|network|status|voice|sip|registration|cdp|lldp))\b/i,()=>'Embedded endpoint / IP phone / PoE camera network status or DHCP command.'],
 [/^dhclient/i,()=>'Requests a DHCP lease on the interface.'],
 [/^ethtool/i,()=>'Shows NIC speed, duplex and link state.'],
 [/^lldpctl/i,()=>'Shows the switch port this server is cabled to (LLDP).'],
 [/^(route|netstat)/i,()=>'Displays the host\'s kernel IP routing table or active TCP/UDP sockets.'],
 [/^ss\b/i,()=>'Lists active listening and established TCP/UDP sockets (`ss -tulnp`).'],
 [/^(uptime|free|df|lscpu|lspci|uname)/i,m=>`Displays Linux host ${m[1]} hardware/resource telemetry. Read-only.`],
 [/^nvidia-smi/i,()=>'Displays NVIDIA GPU health, HBM memory usage, power draw, or NVLink topology (`nvidia-smi topo -m`).'],
 [/^(ibstat|ibv_devinfo|nvsm)/i,()=>'Displays InfiniBand / RoCE HCA port link rate and NVSM chassis health.'],
];
/** One-paragraph plain-English explanation of what `line` does on this device and its effect on the network. */
export function explainCommand(d:Device,line:string):string{
 const raw0=line.trim().replace(/\s+/g,' ');if(!raw0)return 'Type a command to see what it does.';
 const hasNoMore=/\s+\|\s*no-more$/i.test(raw0),raw=hasNoMore?raw0.replace(/\s+\|\s*no-more$/i,''):raw0;
 const withNoMore=(txt:string)=>hasNoMore?`${txt} (\`| no-more\` prints the entire output without \`--More--\` paging.)`:txt;
 const f=flavorOf(d);
 if(isUnifi(d)){const U:[RegExp,string][]=[[/^info$/,'Shows the UniFi device model, firmware, IP and whether it is adopted (its inform URL). Read-only.'],[/^set-inform/,'Points the device at a UniFi Network controller (http://<gateway>:8080/inform) so it can be adopted; after adoption its whole configuration comes from the controller.'],[/^swctrl port show/,'Lists every switch port with link, speed, native/tagged VLANs and the port profile pushed by the controller.'],[/^swctrl poe show/,'Shows PoE mode, class and power per port.'],[/^swctrl vlan show/,'Shows which ports carry each network VLAN.'],[/^swctrl (mac|lldp|stp|sfp) show/,'Shows UniFi switch L2 forwarding, LLDP neighbour, STP or SFP state.'],[/^iwconfig/,'Lists the AP radios: one VAP per SSID per band (2.4/5/6 GHz) with its security.'],[/^wlanconfig/,'Lists associated Wi-Fi clients on that VAP.'],[/^ip (-br )?(a|addr|route|neigh)|^arp/,'Linux view of the UniFi OS interfaces, routes and ARP neighbours.'],[/^(ubnt-|uptime|uname|df|free|ps|mca-)/,'UniFi OS system / daemon diagnostic command.']];
  for(const [re,t] of U)if(re.test(raw))return withNoMore(t);return `${d.name} runs UniFi firmware and is configured from the UniFi Network application (Config tab), not by CLI.`;}
 if(f==='ftd')return withNoMore(/^show /i.test(raw)?`Read-only Cisco Secure Firewall Threat Defense (CLISH) inspection: \`${raw}\`.`:raw==='expert'?'Opens the FTD underlying Linux diagnostic bash shell (`exit` returns to CLISH `>`).':raw==='system support diagnostic-cli'?'Attaches to the read-only LINA ASA-style diagnostic CLI.':`Cisco Secure Firewall Threat Defense command: \`${raw}\`.`);
 if(f==='nvos')return withNoMore(`Read-only NVIDIA NVOS / InfiniBand / NVLink fabric diagnostic: \`${raw}\`.`);
 if(f==='meraki'||f==='webui')return withNoMore(`Local status summary on ${d.name}: \`${raw}\`.`);
 if(f==='ap')return withNoMore(/^show |^get |^cfg -s|^iwconfig|^ifconfig|^cw_diag/i.test(raw)?`Read-only wireless AP status/radio inspection: \`${raw}\`.`:`Wireless AP command: \`${raw}\`.`);
 if(f==='aruba'&&/^(router isis|bfd$|vrf |ipv6 address|ip router isis|isis network)/.test(raw))return `Configures HPE Aruba AOS-CX \`${raw}\`.`;
 if(f!=='nxos'&&/^(vpc |peer-keepalive |nv overlay\b)/i.test(raw))return `\`${raw0}\` is not a command on this OS (Cisco NX-OS syntax — HPE Aruba AOS-CX uses \`vsx\`, Arista EOS uses \`mlag configuration\`).`;
 if(!(f==='ios'&&/^c9800/i.test(String(d.modelKey??'')))&&/^wlan \S+ \d+ \S+/i.test(raw))return `\`${raw0}\` is not a command on this device (Catalyst 9800 IOS-XE Wireless LAN Controller syntax).`;
 const tryEx=(list:Ex[],text:string)=>{for(const [re,fn] of list){const m=text.match(re);if(m)return fn(m,d);}return '';};
 if(f==='junos'){const jNorm=raw.replace(/^sh(?:o(?:w)?)?(?=\s)/i,'show').replace(/^show int\S*(?=\s|$)/i,'show interfaces').replace(/^show conf\S*(?=\s|$)/i,'show configuration');const hit=tryEx(JUNOS_EX,jNorm);return hit?withNoMore(hit):`\`${raw}\` is not a command this Junos lab understands — try \`?\`.`; }
 if(f==='fortios'){const hit=tryEx(FOS_EX,raw);return hit?withNoMore(hit):`\`${raw}\` is not a command this FortiOS lab understands — try \`?\`.`; }
 if(f==='sonic'){const hit=tryEx(SONIC_EX,raw)||tryEx(IOS_EX,raw);return hit?withNoMore(hit):`\`${raw}\` is not a command this SONiC switch understands — try \`help\`.`; }
 if(f==='panos'){
  if(/^set cli pager (on|off)$/i.test(raw))return withNoMore(/off$/i.test(raw)?'Disables `--More--` output paging for this PAN-OS CLI session.':'Re-enables `--More--` output paging for this PAN-OS CLI session.');
  if(raw==='configure')return 'Enters PAN-OS candidate configuration mode; changes apply when you run `commit`.';
  if(raw==='commit'||raw==='validate full'||raw==='commit check')return raw==='commit'?'Validates and commits candidate PAN-OS changes to the running firewall policy and network stack.':'Validates candidate PAN-OS configuration without committing.';
  if(/^set /.test(raw))return `Stages \`${raw}\` in the PAN-OS candidate configuration (run \`commit\` to activate).`;
  if(/^delete /.test(raw))return `Removes \`${raw.slice(7)}\` from the PAN-OS candidate configuration (run \`commit\` to activate).`;
  if(/^show /.test(raw))return withNoMore(`Read-only PAN-OS status/configuration inspection: \`${raw}\`.`);
  return withNoMore(tryEx(IOS_EX,raw)||`\`${raw}\` — PAN-OS CLI command (type \`?\` for options).`);
 }
 if(f==='nvue'){
  if(/^nv show /.test(raw))return withNoMore(`Read-only Cumulus NVUE state query: \`${raw}\`.`);
  if(/^nv (set|unset) /.test(raw))return `Stages \`${raw}\` in the pending Cumulus NVUE revision (run \`nv config apply\` to activate).`;
  if(/^nv config (apply|diff|save|history)/.test(raw))return /apply/.test(raw)?'Applies pending Cumulus NVUE configuration changes.':/diff/.test(raw)?'Shows pending Cumulus NVUE changes before `nv config apply`.':'Manages Cumulus NVUE configuration revisions.';
  return withNoMore(tryEx(HOST_EX,raw)||`\`${raw}\` — Cumulus NVUE / Linux command.`);
 }
 if(f==='f5')return withNoMore(/^(tmsh )?(show|list) /.test(raw)?`Read-only F5 BIG-IP TMOS query: \`${raw}\`.`:`F5 BIG-IP TMOS \`tmsh\` command: \`${raw}\`.`);
 if(f==='ise')return withNoMore(/^show /i.test(raw)?`Read-only Cisco ISE ADE-OS status command: \`${raw}\`.`:tryEx(IOS_EX,raw)||`Cisco ISE ADE-OS command: \`${raw}\`.`);
 if(f==='netcloud')return withNoMore(/^(status|get|route|arp)\b/.test(raw)?`Read-only Cradlepoint NetCloud OS status query: \`${raw}\`.`:`Cradlepoint NetCloud OS command: \`${raw}\`.`);
 if(f==='routeros')return withNoMore(/\bprint$|^\/export\b/.test(raw)?`Read-only MikroTik RouterOS inspection: \`${raw}\`.`:`MikroTik RouterOS v7 command: \`${raw}\`.`);
 if(f==='iosxr')return withNoMore(tryEx(IOS_EX,raw)||`\`${raw}\` — IOS XR command (use \`configure\` → \`commit\`, \`show ipv4 interface brief\`, \`show route\`).`);
 if(f==='ciena')return withNoMore(`\`${raw}\` — optical / SAOS command (type \`help\` for this shelf's CLI).`);
 if(f==='nodegrid'||f==='opengear')return withNoMore(`\`${raw}\` — console-server command (type \`help\` for serial/port commands).`);
 if(f==='host'||d.kind==='workstation'||d.kind==='server'){const hit=tryEx(HOST_EX,raw)||tryEx(IOS_EX,raw);return hit?withNoMore(hit):`\`${raw}\` is not a recognised command on this host.`;}
 let exp=raw.replace(/^do /,'');
 for(const m of IOS_MODES){try{if(iosParse(d,m,exp)==='ok'){exp=iosExpand(d,m,exp);break;}}catch{/* ignore */}}
 const text=tryEx(IOS_EX,exp);
 if(text)return withNoMore((raw.startsWith('do ')?'Runs this EXEC command from configuration mode. ':'')+text);
 return `\`${raw0}\` is not a command this ${({ios:'Cisco IOS',nxos:'NX-OS',eos:'Arista EOS',aruba:'AOS-CX'} as Record<string,string>)[f]??'device'} lab understands — type \`?\` for the list.`;
}

// ------------------------------------------------------------------ nextCommands
export type NextCmd={cmd:string;why:string};
/** 3–5 context-aware commands to try next for this console session. */
export function nextCommands(board:Board,deviceId:string,session:CliSession):NextCmd[]{
 const d=at(board,deviceId);if(!d)return [];const f:Flavor=flavorOf(d);const n=extOf(d);const last=(session.history??[]).at(-1)??'';
 const out:NextCmd[]=[];const add=(cmd:string,why:string)=>{if(out.length<5&&!out.some(x=>x.cmd===cmd))out.push({cmd,why});};
 if(session.setup){const st=session.setup.step;const ans:Record<number,NextCmd[]>={0:[{cmd:'yes',why:'run the setup wizard'},{cmd:'no',why:'skip it and configure by hand'}],1:[{cmd:'yes',why:'basic management setup'},{cmd:'no',why:'leave the wizard'}],2:[{cmd:'',why:`accept the default name [${d.kind==='router'?'Router':'Switch'}]`},{cmd:'SW1',why:'or type a hostname'}],3:[{cmd:'Class123',why:'enable secret (stored hashed)'}],4:[{cmd:'Enable123',why:'enable password — must differ from the secret'}],5:[{cmd:'Vty123',why:'password for telnet/ssh lines'}],6:[{cmd:'yes',why:'configure a management interface'},{cmd:'no',why:'skip the management interface'}],7:[{cmd:d.kind==='switch'?'Vlan1':cliName(d,orderedPorts(d)[0]),why:'interface for management'}],8:[{cmd:'10.0.0.2',why:'management IP address'}],9:[{cmd:'',why:'accept 255.255.255.0'}],10:[{cmd:'2',why:'save and exit (default)'},{cmd:'0',why:'go to the prompt without saving'},{cmd:'1',why:'start the questions again'}]};return ans[st]??[];}
 if(isUnifi(d)&&(f==='unifi'||f==='ap')){const r=unifiRole(d);const site=(d.net as {unifi?:unknown}|undefined)?.unifi;
  if(r==='gateway')return [{cmd:'info',why:'UniFi OS, Network application and adoption status'},...(site?[]:[{cmd:'help',why:'set up the site in the Config tab (UniFi Network): networks, WiFi, WAN'}]),{cmd:'ip route',why:'WAN default route(s) and LAN networks'},{cmd:'ubnt-device-info summary',why:'model, firmware, serial'}];
  if(r==='switch')return [{cmd:'info',why:'adoption state and inform URL'},{cmd:'swctrl port show',why:'link, speed, native/tagged VLANs and port profile per port'},{cmd:'swctrl poe show',why:'PoE mode and power per port'},{cmd:'set-inform http://192.168.1.1:8080/inform',why:'point the switch at the controller to adopt it'}];
  if(d.kind==='server')return [{cmd:'info',why:'UniFi OS and Protect NVR status'},{cmd:'ip a',why:'NVR network interfaces'},{cmd:'ubnt-device-info summary',why:'model, firmware, serial'}];
  return [{cmd:'info',why:'adoption state and inform URL'},{cmd:'iwconfig',why:'SSIDs broadcast per band'},{cmd:'wlanconfig ath0 list sta',why:'associated Wi-Fi clients'},{cmd:'set-inform http://192.168.1.1:8080/inform',why:'adopt the AP'}];}
 if(session.pending)return session.pending.stage==='user'?[{cmd:'admin',why:'the username configured on the target (username … secret …)'}]:[{cmd:'<password>',why:'the target\'s vty/line password or the user\'s secret'}];
 if(session.remote?.length){const hop=session.remote.at(-1)!;const inner=nextCommands({...board,devices:board.devices.map(x=>x.id===hop.deviceId?x:x)},hop.deviceId,hop.session);return [...inner.slice(0,4),{cmd:'exit',why:`close the ${hop.proto} session to ${hop.name}`}];}
 const ports=orderedPorts(d);const up=ports.filter(p=>linkUp(board,d,p)),down=ports.filter(p=>cableOn(board,d.id,p)&&!linkUp(board,d,p));
 if(f==='junos'){if(session.mode==='config'){const dirty=(session.candidate??[]).length>0;add('show | compare','review what will change');if(dirty)add('commit check','validate before applying');add('commit','apply the candidate configuration');add(`set interfaces ${up[0]?cliName(d,up[0]):'xe-0/0/0'} unit 0 family inet address 10.0.0.1/24`,'give an interface an address');add('exit','leave configuration mode');}
  else{add('show interfaces terse','check link state and addresses');add('show lldp neighbors','confirm cabling');add('show route','check routes');add('configure','start editing');}return out;}
 if(f==='sonic'){add('show interfaces status','port and transceiver status');add('show lldp table','verify neighbours');add('show ip route','check ECMP routes');if(n.bgp)add('show ip bgp summary','BGP sessions');add('show interfaces transceiver eeprom','optic DOM levels');return out;}
 if(f==='iosxr'){if(session.mode==='config'){add('show commit changes diff','inspect staged changes');add('commit','apply candidate config');add('abort','discard uncommitted changes and exit');}else{add('show ipv4 interface brief','L3 interface state');add('show route','RIB routes');if(n.bgp)add('show bgp summary','BGP peers');add('configure','enter candidate config mode');}return out;}
 if(f==='host')return out;
 /* other network OSes: the vendor's own look-around commands (src/cli/intents.ts) and its way into configuration */
 if(!['ios','nxos','eos'].includes(f)){const fam=familyOf(d);const enter:Record<string,[string,string]>={aoscx:['configure terminal','start configuring (AOS-CX)'],'fos-fw':['config system interface','edit interfaces (FortiOS config blocks)'],'fos-sw':['config switch interface','edit switch ports (FortiSwitchOS)'],panos:['configure','enter configuration mode (set … then commit)'],nvue:['nv config diff','review pending NVUE changes before nv config apply']};
  for(const c of showCommandsFor(d).slice(0,4))add(c,'see interfaces, neighbours and state in this vendor\'s syntax');if(enter[fam])add(enter[fam][0],enter[fam][1]);return out;}
 const mode=session.mode,sw=d.kind==='switch';
 const hostPort=ports.find(p=>{const c=cableOn(board,d.id,p);if(!c)return false;const o=c.a.device===d.id?c.b:c.a;const od=at(board,o.device);return od&&['workstation','server','phone','ap'].includes(od.kind);});
 const swPort=ports.find(p=>{const c=cableOn(board,d.id,p);if(!c)return false;const o=c.a.device===d.id?c.b:c.a;const od=at(board,o.device);return od&&(od.kind==='switch'||od.kind==='router');});
 const vlanIds=Object.keys(n.vlans??{}).map(Number).filter(v=>v>1);const vl=vlanIds[0]??10;
 switch(mode){
  case 'user':add('enable','privileged EXEC for show running-config and configuration');add('show ip interface brief','quick interface health check');add('show version','model, software and uptime');break;
  case 'exec':
   if(down.length)add(`show interfaces ${cliName(d,down[0])}`,`${cliName(d,down[0])} is cabled but down — see why`);
   add('configure terminal','start configuring');add('show ip interface brief','interface status and addresses');
   if(sw)add('show vlan brief','which ports are in which VLAN');
   if(n.saved===false)add('copy running-config startup-config','save your changes');
   if(n.ospf)add('show ip ospf neighbor','check OSPF adjacencies');else add('show running-config','review the configuration');
   break;
  case 'config':
   if(/^vlan/.test(last)||/^name/.test(last)){add(`interface range ${hostPort?cliName(d,hostPort):'g1/0/1'} - ${hostPort?cliName(d,hostPort).match(/\d+$/)![0]:'4'}`,'put ports into the new VLAN');add('do show vlan brief','verify the VLAN exists');}
   if(sw&&hostPort&&portProfile(d,hostPort).mode!=='access')add(`interface ${cliName(d,hostPort)}`,`configure the port to ${'the host'}`);
   if(sw&&swPort&&portProfile(d,swPort).mode!=='trunk')add(`interface ${cliName(d,swPort)}`,'make the switch-to-switch link a trunk');
   if(sw&&!vlanIds.length)add('vlan 10','create a VLAN for users');
   /* a management SVI wants a way off its subnet, in this OS's spelling (EOS has no `ip default-gateway`: a static default route);
      `ip routing` only when the switch looks like a gateway (two SVIs, or a .1 address), not for one management address (2026-12-12) */
   {const sv=Object.values(n.svis??{}).filter(x=>x.ip),gw=sv[0]?.ip?.replace(/\.\d+$/,'.1')??'10.0.10.1';
    const gwLike=sv.length>=2||sv.some(x=>/\.1$/.test(x.ip!)); /* two SVIs, or a .1 address: it is meant to be a gateway */
    if(sw&&sv.length&&!gwLike&&!n.ipRouting&&!n.defaultGateway&&!(n.routes??[]).some(r=>r.mask==='0.0.0.0'))add(f==='eos'?`ip route 0.0.0.0/0 ${gw}`:`ip default-gateway ${gw}`,'let the switch\'s management SVI reach other subnets (L2 switch)');
    if(sw&&gwLike&&!n.ipRouting)add('ip routing','your SVIs have addresses — enable routing between VLANs');}
   if(!sw&&d.kind==='router'&&!ports.some(p=>n.ifaces?.[p]?.ip))add(`interface ${cliName(d,ports[0])}`,'give the router an interface address');
   if(!n.ospf&&(d.kind==='router'||n.ipRouting))add('router ospf 1','advertise your subnets dynamically');
   add('end','back to privileged EXEC');
   break;
  case 'vlan':add(`name ${['USERS','VOICE','SERVERS','MGMT'][vlanIds.indexOf(session.vlan??vl)%4]??'USERS'}`,'give the VLAN a readable name');add(`interface range ${hostPort?cliName(d,hostPort):'g1/0/1'} - ${hostPort?(Number(cliName(d,hostPort).match(/\d+$/)![0])+3):4}`,'select ports to put in this VLAN');add(`interface vlan ${session.vlan??vl}`,'create the VLAN gateway (SVI)');add('do show vlan brief','verify');break;
  case 'if':case 'if-range':{
   const p=session.port||session.ports?.[0]||'';const isHost=p&&p===hostPort,isSw=p&&p===swPort;
   if(p&&d.disabled.includes(p))add('no shutdown','the port is administratively down');
   if(sw&&!extOf(d).ifaces?.[p]?.routed){if(isSw){add('switchport mode trunk','switch-to-switch links carry many VLANs');add(`switchport trunk allowed vlan ${vlanIds.length?vlanIds.join(','):'10,20'}`,'limit the trunk to your VLANs');}else{add('switchport mode access','end hosts use access ports');add(`switchport access vlan ${vl}`,`put the host in VLAN ${vl}`);if(isHost)add('spanning-tree portfast','hosts don\'t need STP delays');}}
   else{add('ip address 10.0.10.1 255.255.255.0','give the interface an address');if(p&&d.disabled.includes(p))add('no shutdown','enable it');}
   add('description <text>','document what is connected');add('do show interfaces status','verify the port');break;}
  case 'subif':add(`encapsulation dot1Q ${session.sub}`,'tag this subinterface with its VLAN');add(`ip address 10.0.${session.sub}.1 255.255.255.0`,'gateway address for that VLAN');add('exit','back to global config');add('do show ip interface brief','verify');break;
  case 'svi':add(`ip address 10.0.${session.vlan}.1 255.255.255.0`,'gateway address for the VLAN');add('no shutdown','bring the SVI up');if(!n.ipRouting)add('exit',' then `ip routing` to route between VLANs');add('do show ip interface brief','verify the SVI is up/up');break;
  case 'loop':add('ip address 1.1.1.1 255.255.255.255','a /32 for router-id and management');add('exit','back to global config');break;
  case 'router':{const nets=ports.map(p=>n.ifaces?.[p]).filter(x=>x?.ip&&x.mask).map(x=>`network ${netOf(x!.ip!,x!.mask!)} ${maskToWild(x!.mask!)} area 0`);for(const x of nets.slice(0,2))add(x,'run OSPF on that subnet');for(const [v,s2] of Object.entries(n.svis??{}))if(s2.ip&&s2.mask)add(`network ${netOf(s2.ip,s2.mask)} ${maskToWild(s2.mask)} area 0`,`advertise VLAN ${v}`);if(!n.ospf?.routerId)add('router-id 1.1.1.1','a stable router ID');add('do show ip ospf neighbor','check adjacencies');break;}
  case 'dhcp':{const pool=n.dhcpPools?.find(x=>x.name===session.pool);if(!pool?.network)add('network 10.0.10.0 255.255.255.0','the subnet to lease from');if(!pool?.gateway)add('default-router 10.0.10.1','clients\' gateway');if(!pool?.dns)add('dns-server 8.8.8.8','clients\' DNS server');add('exit','then `ip dhcp excluded-address` for static hosts');add('do show ip dhcp pool','verify');break;}
  case 'line':add('password cisco','line password');add('login','require the password');add('transport input ssh','allow SSH only');break;
  case 'acl':add('permit ip any any','end with an explicit permit if needed (implicit deny)');add('exit','then apply with `ip access-group` on an interface');break;
  case 'po':add('switchport mode trunk','configure the bundle once — members inherit it');add('do show etherchannel summary','check the members are bundled (P)');break;
 }
 if(out.length<3){add('do show running-config','review the configuration');add('end','back to privileged EXEC');}
 void longIf;
 return out.slice(0,5);
}
