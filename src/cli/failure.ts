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
 /** canonical intent (src/cli/intents.ts) the line most likely belongs to, with the cue that matched */intentGuess?:{intent:string;why:string};
 /** when the caller passed the step's lines: the one this line was aiming at */stepLine?:string};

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

/** edit distance (keyword typos) */
const lev=(a:string,b:string)=>{const m=a.length,n=b.length;if(Math.abs(m-n)>3)return 9;const D=Array.from({length:m+1},(_,i)=>[i,...Array(n).fill(0)]);for(let j=1;j<=n;j++)D[0][j]=j;for(let i=1;i<=m;i++)for(let j=1;j<=n;j++)D[i][j]=Math.min(D[i-1][j]+1,D[i][j-1]+1,D[i-1][j-1]+(a[i-1]===b[j-1]?0:1));return D[m][n];};
/** the console's own tip often carries the complete form (`… e.g. \`ip address 10.0.10.1 255.255.255.0\``): rebuild it with the learner's own
    arguments — keywords from the example (abbreviations and typos corrected), values from what was typed, missing values from the example */
function fromTip(line:string,output:string):string|undefined{const ex=[...output.matchAll(/`([^`]+)`/g)].map(m=>m[1]).find(x=>/^[a-z]/i.test(x)&&!/<|\|/.test(x));if(!ex)return undefined;
 const T=line.split(/\s+/),E=ex.split(/\s+/);if(!E.length||!(E[0].startsWith(T[0])||lev(T[0],E[0])<=2))return undefined;const isVal=(w:string)=>/^[\d./:-]+$/.test(w)||/^[A-Z]/.test(w)&&/\d/.test(w);
 const out:string[]=[];let i=0;for(;i<T.length&&i<E.length;i++){const t=T[i],e=E[i];if(isVal(e)){out.push(isVal(t)?t:e);continue;}if(e.startsWith(t)||lev(t,e)<=2)out.push(e);else return undefined;}
 if(i<T.length)out.push(...T.slice(i));else out.push(...E.slice(i));const r=out.join(' ');return r!==line?r:undefined;}
/** the step line a refused line was most likely aiming at (same intent; shares an address or a keyword) — for "type the right line" */
export function matchStepLine(f:Pick<CliFailure,'line'|'intentGuess'>,stepLines:string[]):string|undefined{const g=f.intentGuess?.intent;const ips=f.line.match(/\d+\.\d+\.\d+\.\d+/g)??[];
 const score=(l:string)=>(g&&guessIntent(l)?.intent===g?4:0)+ips.filter(ip=>l.includes(ip)).length*3+f.line.split(/\s+/).filter(w=>w.length>2&&l.split(/\s+/).some(x=>x===w||x.startsWith(w))).length;
 const best=stepLines.map(l=>({l,s:score(l)})).sort((a,z)=>z.s-a.s)[0];return best&&best.s>=4?best.l:undefined;}
/** `<interface>`-style placeholders in an equivalent filled from the step's own lines (e.g. Junos `set interfaces <interface> unit 0 …`) */
function fillPlaceholders(eq:string[],stepLines:string[]):string[]{return eq.map(l=>{if(!/<interface>/.test(l))return l;const lead=l.split('<interface>')[0];const hit=stepLines.map(x=>x.startsWith(lead)?x.slice(lead.length).split(/\s+/)[0]:undefined).find(Boolean);return hit?l.replace('<interface>',hit):l;});}

export function failureFor(b:Board,d:Device,s:CliSession,raw:string,output:string,stepLines?:string[]):CliFailure|undefined{const line=raw.trim();if(!line||!isFailureOutput(output))return undefined;
 let rc:ReturnType<typeof recover>;try{rc=recover(d,s,line,errorOnly(output),b);}catch{rc=undefined;}
 if(!rc?.didYouMean&&!rc?.equivalent){const t=fromTip(line,output);if(t)rc={...(rc??{}),didYouMean:t};}
 if(rc?.equivalent&&stepLines?.length)rc={...rc,equivalent:{...rc.equivalent,line:fillPlaceholders(rc.equivalent.line,stepLines)}};
 const recovery=rc&&(rc.didYouMean||rc.equivalent||rc.hint)?{...(rc.didYouMean?{didYouMean:rc.didYouMean}:{}),...(rc.equivalent?{equivalent:rc.equivalent.line,note:rc.equivalent.note}:{}),...(rc.hint?{hint:rc.hint}:{})}:undefined;
 let vendor='';try{vendor=vendorLabel(d);}catch{vendor='';}
 const g=guessIntent(line.replace(/^(nv |set |run |do )/,m=>m==='set '?'set ':''));
 const tipHint=!recovery?.hint?output.match(/^% Tip:\s*(.+)$/m)?.[1]:undefined;const rec=recovery||tipHint?{...(recovery??{}),...(tipHint?{hint:tipHint}:{})}:undefined;
 const base={line,device:d.id,deviceName:d.name,vendor,mode:String(s.mode??'exec'),error:errorOnly(output),...(rec?{recovery:rec}:{}),...(g?{intentGuess:g}:{})};
 const step=stepLines?.length?matchStepLine(base,stepLines):undefined;return {...base,...(step?{stepLine:step}:{})};}

type Sub=(f:CliFailure)=>void;const SUBS=new Set<Sub>();
/** subscribe to per-line CLI failures (every console, every vendor); returns the unsubscribe function */
export function onCliFailure(cb:Sub):()=>void{SUBS.add(cb);return ()=>{SUBS.delete(cb);};}
export function emitCliFailure(f:CliFailure){for(const cb of [...SUBS]){try{cb(f);}catch{/* a subscriber never breaks the console */}}}
