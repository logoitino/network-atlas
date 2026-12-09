/* v49 "Build a complete network" guide support: per-line failure context.
   runLiveCli attaches `failure` to its result for a refused / erroring line and emits it to subscribers (onCliFailure),
   so the guided path can coach: what was typed, where, the device's own error, the recovery (did-you-mean / this vendor's
   equivalent of another vendor's syntax) and what the learner was probably trying to do (intentGuess, a canonical intent). */
import type {Board,Device} from '../board.ts';
import type {CliSession} from './ios.ts';
import {recover,isErrorOutput} from './guidance.ts';
import {REFUSED,vendorLabel} from './intents.ts';

export type CliFailure={line:string;device:string;deviceName:string;vendor:string;mode:string;
 /** the device's own error text (without the console's tip / recovery lines) */error:string;
 recovery?:{didYouMean?:string;equivalent?:string[];note?:string;hint?:string};
 /** canonical intent (src/cli/intents.ts) the line most likely belongs to, with the cue that matched */intentGuess?:{intent:string;why:string}};

/** keyword cues → canonical intent; first match wins (vendor-neutral: IOS / NX-OS / EOS / Junos set / AOS-CX / FortiOS / PAN-OS / NVUE / host shells) */
const CUES:[RegExp,string,string][]=[
 [/^(hostname|set system host-name|set hostname|nv set system hostname|set deviceconfig system hostname)\b/i,'hostname','sets the device name'],
 [/^(write( memory)?|copy run\S* start\S*|commit|nv config (apply|save)|save config)\b/i,'save','saves / commits the configuration'],
 [/^(standby \d|hsrp \d)/i,'hsrp','first-hop redundancy (HSRP)'],
 [/\bvrrp\b/i,'vrrp','first-hop redundancy (VRRP)'],
 [/^(ip virtual-router|ip vrr)\b|\bvrr address\b/i,'varp','anycast gateway (VARP / VRR)'],
 [/\b(channel-group|lag \d|802\.3ad|aggregated-ether|interface port-channel|bond-slaves|bond0|team0)\b/i,'port-channel','link aggregation'],
 [/\bspanning-tree (vlan(-id)? \S+ (priority|root))|bridge-priority|stp priority/i,'stp-root','spanning-tree root placement'],
 [/\bspanning-tree mode\b|protocols (rstp|vstp|mstp)/i,'stp-mode','spanning-tree mode'],
 [/\bspanning-tree (portfast|port type edge)|\bedge\b.*rstp/i,'portfast','edge (portfast) port'],
 [/\bbpduguard|bpdu-protect|bpdu-block/i,'bpduguard','BPDU guard'],
 [/\bswitchport voice|voip interface|voice vlan/i,'voice-vlan','voice VLAN'],
 [/\bswitchport (mode trunk|trunk)|interface-mode trunk|vlan trunk|bridge domain \S+ vlan /i,'trunk-port','trunk port'],
 [/\bswitchport (mode access|access)|interface-mode access|vlan access|bridge domain \S+ access /i,'access-port','access port'],
 [/^(vlan \d|set vlans|nv set bridge domain \S+ vlan|vlan database)/i,'vlan','creates a VLAN'],
 [/\b(ip dhcp pool|dhcp-server|dhcp server|config system dhcp server|set network dhcp)\b/i,'dhcp-pool','DHCP server pool'],
 [/\b(ip helper-address|dhcp-relay|dhcp relay|ip dhcp relay)\b/i,'dhcp-relay','DHCP relay'],
 [/\b(ip nat|nat (inside|outside)|set rulebase nat|config firewall (vip|ippool)|source-nat|masquerade|nat-pat)\b/i,'nat-pat','NAT'],
 [/\b(access-list|ip access-group|firewall (family|filter)|set rulebase security|config firewall policy|iptables|nft |New-NetFirewallRule|netsh advfirewall|ufw )\b/i,'acl','traffic filter / security policy'],
 [/\b(zone|set zone|config system zone|set network zone)\b/i,'zone','security zone'],
 [/\b(router ospf|protocols ospf|ip ospf|ospf area|network \S+ \S+ area)\b/i,'ospf','OSPF'],
 [/\b(router bgp|protocols bgp|neighbor \S+ remote-as|peer-as)\b/i,'bgp','BGP'],
 [/\b(ip route|ipv6 route|routing-options static|router static|config router static|set network virtual-router \S+ routing-table|route add|ip route add|New-NetRoute)\b/i,'static-route','static route'],
 [/\b(ntp server|set system ntp|ntp-servers|config system ntp|timedatectl|w32tm)\b/i,'ntp','time (NTP)'],
 [/\b(logging (host|server)|syslog|log-settings)\b/i,'syslog','syslog'],
 [/\bsnmp/i,'snmp','SNMP'],
 [/\b(username|crypto key|ip ssh|management ssh|feature ssh|set system services ssh|ssh server|login user|admin-ssh|disable-ssh)\b/i,'ssh','management access (SSH / users)'],
 [/\b(ip default-gateway|default-gateway|gateway )\b/i,'default-route','default gateway'],
 [/\b(ip address|family inet address|ipv4 address|layer3 ip|set ip |address \d+\.\d+\.\d+\.\d+\/\d+|netsh interface ip|New-NetIPAddress|ip addr add|nmcli .*ipv4\.addresses)\b/i,'interface-ip','interface address'],
 [/\b(nameserver|dns-server|name-server|dns domain|ip domain|resolvectl|Set-DnsClientServerAddress|dns-setting)\b/i,'dns','DNS settings'],
 [/\b(description|alias)\b/i,'description','interface description'],
 [/\bmtu\b/i,'interface-mtu','MTU'],
 [/\b(speed|duplex)\b/i,'speed-duplex','speed / duplex'],
 [/^(no shut(down)?|shut(down)?|set interfaces \S+ disable|link state (up|down))\b/i,'shutdown','port admin state'],
 [/\b(dot1x|authentication |mab\b|radius)/i,'dot1x','802.1X / RADIUS'],
 [/\b(port-security|mac-limit)\b/i,'port-security','port security'],
];
export function guessIntent(line:string):{intent:string;why:string}|undefined{const l=line.trim();for(const [re,intent,why] of CUES)if(re.test(l))return {intent,why};return undefined;}

/** the device's own error text: drop the console's coaching lines (% Tip / Did you mean / equivalents) */
const errorOnly=(o:string)=>{const L=o.split('\n');const i=L.findIndex(l=>/^% (Tip:|Did you mean:|That is |In Junos configuration mode|.* calls it)/.test(l));return (i<0?L:L.slice(0,i)).join('\n').replace(/\n+$/,'');};
export const isFailureOutput=(o:string)=>isErrorOutput(o)||REFUSED.test(errorOnly(o))||/is not recognized as (an internal|the name of a cmdlet)|: command not found|^\S+: not found$|Unknown host|bad command|Error: (invalid|either|Cannot)|RTNETLINK answers|Invalid (argument|parameter)/m.test(o); /* host shells (cmd / PowerShell / bash / iproute2) */

export function failureFor(b:Board,d:Device,s:CliSession,raw:string,output:string):CliFailure|undefined{const line=raw.trim();if(!line||!isFailureOutput(output))return undefined;
 let rc:ReturnType<typeof recover>;try{rc=recover(d,s,line,errorOnly(output),b);}catch{rc=undefined;}
 const recovery=rc&&(rc.didYouMean||rc.equivalent||rc.hint)?{...(rc.didYouMean?{didYouMean:rc.didYouMean}:{}),...(rc.equivalent?{equivalent:rc.equivalent.line,note:rc.equivalent.note}:{}),...(rc.hint?{hint:rc.hint}:{})}:undefined;
 let vendor='';try{vendor=vendorLabel(d);}catch{vendor='';}
 const g=guessIntent(line.replace(/^(nv |set |run |do )/,m=>m==='set '?'set ':''));
 return {line,device:d.id,deviceName:d.name,vendor,mode:String(s.mode??'exec'),error:errorOnly(output),...(recovery?{recovery}:{}),...(g?{intentGuess:g}:{})};}

type Sub=(f:CliFailure)=>void;const SUBS=new Set<Sub>();
/** subscribe to per-line CLI failures (every console, every vendor); returns the unsubscribe function */
export function onCliFailure(cb:Sub):()=>void{SUBS.add(cb);return ()=>{SUBS.delete(cb);};}
export function emitCliFailure(f:CliFailure){for(const cb of [...SUBS]){try{cb(f);}catch{/* a subscriber never breaks the console */}}}
