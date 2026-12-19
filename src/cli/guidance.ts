/* v46 guided CLI: inline ghost-text completion, `?` help with the most useful next words first, gentle error recovery
   ("did you mean" for THIS vendor and mode, and this vendor's equivalent when another vendor's syntax was typed), mode breadcrumbs,
   one-key exit to exec, and suggestNext() for the Mission Guide. Pure functions over the existing grammar-driven completions. */
import type {Board,Device} from '../board.ts';
import type {CliSession} from './ios.ts';
import {completions} from './assist.ts';
import {familyOf,commandsFor,fromIosLines,verifyFor,vendorLabel,showCommandsFor} from './intents.ts';
import {flavorOf} from './common.ts';
import {cliName,longIf} from './common.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any

// ------------------------------------------------------------------ usefulness ranking + one-line meanings
const USEFUL:Record<string,string[]>={
 'ios:user':['enable','show','ping','traceroute','ssh'],'ios:exec':['show','configure','ping','copy','traceroute','write','clear','debug','reload'],
 'ios:config':['interface','hostname','vlan','ip','router','no','line','username','spanning-tree','end'],
 'ios:if':['switchport','ip','description','shutdown','no','channel-group','spanning-tree','standby','vrrp','speed'],
 'ios:svi':['ip','description','no','shutdown','standby','vrrp','hsrp'],'ios:subif':['encapsulation','ip','description','no','shutdown'],
 'ios:router':['network','router-id','passive-interface','default-information','redistribute'],'ios:bgp':['neighbor','network','address-family','bgp','redistribute'],
 'ios:vlan':['name','exit','end'],'ios:line':['password','login','transport','exec-timeout','logging'],'ios:dhcp':['network','default-router','dns-server','lease','domain-name'],
 'junos:exec':['show','configure','ping','traceroute','request'],'junos:config':['set','delete','show','commit','run','rollback','exit'],
 'aruba:exec':['show','configure','ping','copy','write'],'aruba:config':['interface','vlan','hostname','ip','router','no','end'],
 'fortios:exec':['show','get','config','execute','diagnose'],'panos:exec':['show','configure','ping','request','test'],'panos:config':['set','delete','show','commit','exit']};
const MEANING:Record<string,string>={enable:'privileged EXEC (needed to configure)',show:'look at state or configuration',configure:'enter configuration mode',ping:'test reachability',traceroute:'trace the path hop by hop',
 interface:'configure a port, VLAN interface or loopback',hostname:'name this device',vlan:'create or edit a VLAN',ip:'IP settings (address, route, routing …)',router:'start a routing protocol',no:'remove / negate a setting',
 line:'console / VTY login settings',username:'local user account',end:'back to privileged EXEC',exit:'up one level',switchport:'access / trunk port settings',description:'label this interface',shutdown:'disable the port',
 'channel-group':'bundle into a port-channel (LACP)','spanning-tree':'STP settings (portfast, BPDU guard …)',standby:'HSRP gateway redundancy',vrrp:'VRRP gateway redundancy',network:'advertise a network',
 'router-id':'fixed router identifier','passive-interface':'advertise but send no hellos',neighbor:'a BGP peer','address-family':'per-protocol (IPv4 / VPNv4 / VRF) settings',name:'name this VLAN',set:'add or change a statement',
 delete:'remove a statement',commit:'apply the candidate configuration',run:'operational command from configuration mode',rollback:'reload an earlier configuration',copy:'copy or save configuration',write:'save the configuration',
 request:'system actions (reboot, rescue save …)',get:'show settings / status (FortiOS)',config:'enter a configuration table (FortiOS)',execute:'run an action (ping, backup …)',encapsulation:'802.1Q VLAN tag on a sub-interface',
 'default-router':'gateway handed to DHCP clients','dns-server':'DNS server handed to DHCP clients',password:'line password',login:'require a login',transport:'allowed protocols (ssh / telnet)'};
const famKey=(d:Device)=>{const f=String(flavorOf(d));return f==='nxos'||f==='eos'?'ios':f;};
const modeKey=(s:CliSession)=>['if','if-range','po','loop'].includes(s.mode)?'if':s.mode;
const rankOf=(d:Device,s:CliSession,w:string)=>{const L=USEFUL[`${famKey(d)}:${modeKey(s)}`]??[];const i=L.indexOf(w);return i<0?99:i;};
export type HelpItem={word:string;meaning:string;kind:string};

/** `?` help: the five most useful next words first (with one-line meanings), then the rest. */
export function helpTop(d:Device,s:CliSession,partial:string,board?:Board):{top:HelpItem[];rest:HelpItem[];runnable:boolean}{
 let c:Any[]=[];try{c=completions(d,s,partial,board);}catch{c=[];}
 const runnable=c.some(x=>x.help==='<cr>');const items=c.filter(x=>x.word).map((x,i)=>({x,i})).sort((a,b)=>rankOf(d,s,a.x.word)-rankOf(d,s,b.x.word)||a.i-b.i).map(({x})=>({word:x.word,meaning:x.help||MEANING[x.word]||'',kind:x.kind}));
 const args=c.filter(x=>!x.word&&x.help&&x.help!=='<cr>').map(x=>({word:x.help.split(/\s+/)[0],meaning:x.help.split(/\s+/).slice(1).join(' '),kind:'arg'}));
 const all=[...items,...args];return {top:all.slice(0,5),rest:all.slice(5),runnable};}

/** Inline ghost text: what Tab would add to `partial` (the rest of the current word, or the most useful next word after a space). */
export function ghost(d:Device,s:CliSession,partial:string,board?:Board):{ghost:string;full:string}{
 if(!partial.trim())return {ghost:'',full:partial};let c:Any[]=[];try{c=completions(d,s,partial,board);}catch{return {ghost:'',full:partial};}
 const words=c.filter(x=>x.word&&!x.word.startsWith('<'));if(!words.length)return {ghost:'',full:partial};
 const w=/\s$/.test(partial)?'':(partial.match(/\S+$/)?.[0]??'');const hits=words.filter(x=>x.word.toLowerCase().startsWith(w.toLowerCase())&&x.word.length>w.length);
 if(!hits.length)return {ghost:'',full:partial};
 const best=[...hits].sort((a,b)=>rankOf(d,s,a.word)-rankOf(d,s,b.word))[0];const g=best.word.slice(w.length);return {ghost:g,full:partial+g};}

// ------------------------------------------------------------------ gentle error recovery
const lev=(a:string,b:string)=>{const m=a.length,n=b.length;const dp=Array.from({length:m+1},(_,i)=>[i,...Array(n).fill(0)]);for(let j=1;j<=n;j++)dp[0][j]=j;for(let i=1;i<=m;i++)for(let j=1;j<=n;j++)dp[i][j]=Math.min(dp[i-1][j]+1,dp[i][j-1]+1,dp[i-1][j-1]+(a[i-1]===b[j-1]?0:1));return dp[m][n];};
export const isErrorOutput=(o:string)=>/% ?Invalid (input|command)|% ?Incomplete command|% ?Unknown command|Unknown command:|unknown command\.|syntax error|command parse error|Invalid syntax|% Ambiguous/i.test(o);
/** Equivalent show / save commands across vendors (what the learner meant → what THIS device calls it). */
const SHOW_EQ:{re:RegExp;key:string}[]=[
 {re:/^(sh(ow)? ip (int(erface)?|i) br(ief)?|show interfaces terse|get system interface( physical)?|show interface all|nv show interface)$/i,key:'ip-int-brief'},
 {re:/^(sh(ow)? run(ning-config)?|show configuration|show full-configuration|show config running|nv config show)$/i,key:'run'},
 {re:/^(sh(ow)? ip route|show route|get router info routing-table all|show routing route|nv show vrf default router rib ipv4 route)$/i,key:'routes'},
 {re:/^(sh(ow)? vlans?( brief)?|show vlans|nv show bridge domain br_default vlan)$/i,key:'vlans'},
 {re:/^(wr(ite)?( mem(ory)?)?|copy run(ning-config)? start(up-config)?|commit|nv config save)$/i,key:'save'},
 {re:/^(sh(ow)? (cdp|lldp) nei(ghbors)?|show lldp neighbors?|nv show interface lldp)$/i,key:'neighbors'},
 {re:/^(sh(ow)? ip ospf nei(ghbor)?|show ospf neighbor|get router info ospf neighbor)$/i,key:'ospf'},
 {re:/^(sh(ow)? (ip )?bgp summ(ary)?|show bgp summary|get router info bgp summary)$/i,key:'bgp'},
 {re:/^(sh(ow)? (ip )?arp|show arp( no-resolve)?|get system arp)$/i,key:'arp'},
 {re:/^(sh(ow)? mac( address-table|-address-table)?|show ethernet-switching table|show mac-address-table)$/i,key:'mac'}];
const EQ_BY:Record<string,Record<string,string>>={
 'ip-int-brief':{ios:'show ip interface brief',nxos:'show ip interface brief',eos:'show ip interface brief',junos:'show interfaces terse',aruba:'show ip interface brief',fortios:'get system interface physical',panos:'show interface all',nvue:'nv show interface'},
 run:{ios:'show running-config',nxos:'show running-config',eos:'show running-config',junos:'show configuration',aruba:'show running-config',fortios:'show full-configuration',panos:'show config running',nvue:'nv config show'},
 routes:{ios:'show ip route',nxos:'show ip route',eos:'show ip route',junos:'show route',aruba:'show ip route',fortios:'get router info routing-table all',panos:'show routing route',nvue:'nv show vrf default router rib ipv4 route'},
 vlans:{ios:'show vlan brief',nxos:'show vlan brief',eos:'show vlan',junos:'show vlans',aruba:'show vlan',nvue:'nv show bridge domain br_default vlan'},
 save:{ios:'write memory',nxos:'copy running-config startup-config',eos:'write memory',junos:'commit',aruba:'write memory',panos:'commit',nvue:'nv config save'},
 neighbors:{ios:'show cdp neighbors',nxos:'show cdp neighbors',eos:'show lldp neighbors',junos:'show lldp neighbors',aruba:'show lldp neighbor-info',nvue:'nv show interface lldp'},
 ospf:{ios:'show ip ospf neighbor',nxos:'show ip ospf neighbors',eos:'show ip ospf neighbor',junos:'show ospf neighbor',aruba:'show ip ospf neighbors',fortios:'get router info ospf neighbor'},
 bgp:{ios:'show ip bgp summary',nxos:'show bgp ipv4 unicast summary',eos:'show ip bgp summary',junos:'show bgp summary',aruba:'show bgp all summary',fortios:'get router info bgp summary',panos:'show routing protocol bgp summary'}, /* FortiOS BGP and the PAN-OS legacy routing engine are modelled (firewall.ts), so these run */
 arp:{ios:'show ip arp',nxos:'show ip arp',eos:'show ip arp',junos:'show arp no-resolve',aruba:'show arp',fortios:'get system arp'},
 mac:{ios:'show mac address-table',nxos:'show mac address-table',eos:'show mac address-table',junos:'show ethernet-switching table',aruba:'show mac-address-table'}};
const fl=(d:Device)=>{const f=String(flavorOf(d));return f==='cumulus'?'nvue':f;};

/** Common Cisco IOS configuration lines → Junos set statements (`<interface>` where IOS relies on the interface sub-mode). */
export function junosFromIos(d:Device,raw:string):string[]{const l=raw.trim();let m:RegExpMatchArray|null;const I='<interface>';const len=(mk:string)=>mk.split('.').reduce((a,o)=>a+((+o).toString(2).match(/1/g)?.length??0),0);
 const vn=(v:string)=>{const n=(d.net as Any)?.vlans?.[v];return n??`v${v}`;};const jn=(x:string)=>{try{const p=(d.net&&x)?x:x;const r=cliName(d,p);return r||x;}catch{return x;}};
 if((m=l.match(/^hostname (\S+)$/)))return [`set system host-name ${m[1]}`];
 if((m=l.match(/^ip domain[- ]name (\S+)$/)))return [`set system domain-name ${m[1]}`];
 if((m=l.match(/^ip name-server (.+)$/)))return m[1].split(/\s+/).map(x=>`set system name-server ${x}`);
 if((m=l.match(/^ntp server (\S+)/)))return [`set system ntp server ${m[1]}`];
 if((m=l.match(/^logging (?:host )?(\d+\.\d+\.\d+\.\d+)$/)))return [`set system syslog host ${m[1]} any info`]; /* AUDIT-2 A267: same facility/severity as the syslog intent */
 if((m=l.match(/^snmp-server community (\S+) (ro|rw)/i)))return [`set snmp community ${m[1]} authorization read-${m[2].toLowerCase()==='ro'?'only':'write'}`];
 if((m=l.match(/^username (\S+)(?: privilege (\d+))? (?:secret|password)(?: \d)? \S+$/)))return [`set system login user ${m[1]} class ${Number(m[2]??1)>=15?'super-user':'read-only'} authentication plain-text-password`];
 if(/^enable (secret|password) /.test(l))return ['set system root-authentication plain-text-password'];
 if((m=l.match(/^ip route (\S+) (\S+) (\S+)(?: (\d+))?$/))&&/^\d/.test(m[2]))return [`set routing-options static route ${m[1]}/${len(m[2])} next-hop ${m[3]}${m[4]?` preference ${m[4]}`:''}`];
 if((m=l.match(/^ip default-gateway (\S+)$/)))return [`set routing-options static route 0.0.0.0/0 next-hop ${m[1]}`];
 if((m=l.match(/^vlan (\d+)$/)))return [`set vlans ${vn(m[1])} vlan-id ${m[1]}`];
 if((m=l.match(/^interface (\S+)$/))){const p=jn(m[1]);return [`edit interfaces ${/^[a-z]+-\d/.test(p)?p:I}`];}
 if((m=l.match(/^switchport mode (access|trunk)$/)))return [`set interfaces ${I} unit 0 family ethernet-switching interface-mode ${m[1]}`];
 if((m=l.match(/^switchport access vlan (\d+)$/)))return [`set interfaces ${I} unit 0 family ethernet-switching vlan members ${vn(m[1])}`];
 if((m=l.match(/^switchport trunk allowed vlan ([\d,\-]+)$/)))return [`set interfaces ${I} unit 0 family ethernet-switching vlan members [ ${m[1].split(',').map(v=>/-/.test(v)?v:vn(v)).join(' ')} ]`];
 if((m=l.match(/^switchport trunk native vlan (\d+)$/)))return [`set interfaces ${I} native-vlan-id ${m[1]}`];
 if((m=l.match(/^switchport voice vlan (\d+)$/)))return [`set switch-options voip interface ${I}.0 vlan ${vn(m[1])}`];
 if((m=l.match(/^ip address (\S+) (\S+)$/))&&/^\d/.test(m[2]))return [`set interfaces ${I} unit 0 family inet address ${m[1]}/${len(m[2])}`];
 if((m=l.match(/^description (.+)$/)))return [`set interfaces ${I} description "${m[1]}"`];
 if(l==='shutdown')return [`set interfaces ${I} disable`];if(l==='no shutdown')return [`delete interfaces ${I} disable`];
 if((m=l.match(/^router ospf \d+$/)))return ['edit protocols ospf'];
 if((m=l.match(/^network (\S+) (\S+) area (\S+)$/)))return [`set protocols ospf area ${m[3]} interface ${I}`];
 if((m=l.match(/^router-id (\S+)$/)))return [`set routing-options router-id ${m[1]}`];
 if((m=l.match(/^router bgp (\d+)$/)))return [`set routing-options autonomous-system ${m[1]}`];
 /* AUDIT-2 A292: every Junos BGP group needs `type external|internal` (Junos BGP docs) */
 if((m=l.match(/^neighbor (\S+) remote-as (\d+)$/)))return ['set protocols bgp group EBGP type external',`set protocols bgp group EBGP neighbor ${m[1]} peer-as ${m[2]}`];
 /* AUDIT-2 A291: Junos VSTP is the per-VLAN protocol that interoperates with PVST+ and Rapid-PVST+ */
 if((m=l.match(/^spanning-tree mode (rapid-pvst|pvst|mst)$/)))return [m[1]==='mst'?'set protocols mstp':'set protocols vstp vlan all'];
 if((m=l.match(/^spanning-tree portfast$/)))return [`set protocols rstp interface ${I} edge`];
 /* AUDIT-2 A293: aeN interfaces exist only after `chassis aggregated-devices ethernet device-count N` (Junos chassis docs) */
 if((m=l.match(/^channel-group (\d+) mode (active|passive)$/)))return [`set chassis aggregated-devices ethernet device-count ${Math.max(1,+m[1])}`,`set interfaces ${I} ether-options 802.3ad ae${+m[1]-1}`,`set interfaces ae${+m[1]-1} aggregated-ether-options lacp ${m[2]}`];
 if((m=l.match(/^ip helper-address (\S+)$/)))return ['set forwarding-options dhcp-relay server-group DHCP '+m[1],'set forwarding-options dhcp-relay group USERS active-server-group DHCP',`set forwarding-options dhcp-relay group USERS interface irb.<vlan>`];
 return [];}
/** Common Cisco IOS lines → FortiOS `config … / edit … / set … / end` blocks or PAN-OS `set …` statements (`<port>` where IOS relies on the interface sub-mode) */
export function fwFromIos(f:'fortios'|'panos',raw:string):string[]{const l=raw.trim();let m:RegExpMatchArray|null;const len=(mk:string)=>mk.split('.').reduce((a,o)=>a+((+o).toString(2).match(/1/g)?.length??0),0);const FG=f==='fortios';const P='ethernet1/1';
 if((m=l.match(/^hostname (\S+)$/)))return FG?['config system global',`    set hostname ${m[1]}`,'end']:[`set deviceconfig system hostname ${m[1]}`];
 if((m=l.match(/^interface (\S+)$/)))return FG?['config system interface',`    edit ${/^port\d|^wan\d|^internal/.test(m[1])?m[1]:'port1'}`]:[`set network interface ethernet ${/^ethernet\d/.test(m[1])?m[1]:P} layer3 …`];
 if((m=l.match(/^ip address (\S+) (\S+)$/))&&/^\d/.test(m[2]))return FG?['config system interface','    edit <port>',`        set ip ${m[1]} ${m[2]}`,'        set allowaccess ping https ssh','    next','end']:[`set network interface ethernet <ethernet1/N> layer3 ip ${m[1]}/${len(m[2])}`,'set zone <trust> network layer3 <ethernet1/N>'];
 if((m=l.match(/^ip route (\S+) (\S+) (\S+)$/))&&/^\d/.test(m[2]))return FG?['config router static','    edit 0',`        set dst ${m[1]} ${m[2]}`,`        set gateway ${m[3]}`,'        set device <port>','    next','end']:[`set network virtual-router default routing-table ip static-route R1 destination ${m[1]}/${len(m[2])} nexthop ip-address ${m[3]}`];
 if((m=l.match(/^ip default-gateway (\S+)$/)))return fwFromIos(f,`ip route 0.0.0.0 0.0.0.0 ${m[1]}`);
 if((m=l.match(/^ip (?:domain[- ]name|domain name) (\S+)$/)))return FG?['config system dns',`    set domain ${m[1]}`,'end']:[`set deviceconfig system domain ${m[1]}`];
 if((m=l.match(/^ip name-server (\S+)/)))return FG?['config system dns',`    set primary ${m[1]}`,'end']:[`set deviceconfig system dns-setting servers primary ${m[1]}`];
 if((m=l.match(/^ntp server (\S+)/)))return FG?['config system ntp','    set ntpsync enable','    config ntpserver','        edit 1',`            set server ${m[1]}`,'        next','    end','end']:[`set deviceconfig system ntp-servers primary-ntp-server ntp-server-address ${m[1]}`];
 if((m=l.match(/^logging (?:host )?(\d+\.\d+\.\d+\.\d+)$/)))return FG?['config log syslogd setting','    set status enable',`    set server ${m[1]}`,'end']:[`set shared log-settings syslog SYSLOG server s1 server ${m[1]}`];
 if((m=l.match(/^snmp-server community (\S+)/)))return FG?['config system snmp community','    edit 1',`        set name ${m[1]}`,'    next','end']:[`set deviceconfig system snmp-setting access-setting version v2c snmp-community-string ${m[1]}`];
 if((m=l.match(/^username (\S+)(?: privilege \d+)? (?:secret|password) (?:\d )?(\S+)$/)))return FG?['config system admin',`    edit ${m[1]}`,`        set password ${m[2]}`,'        set accprofile super_admin','    next','end']:[`set mgt-config users ${m[1]} password`,`set mgt-config users ${m[1]} permissions role-based superuser yes`];
 if(/^(ip nat inside source|ip nat (inside|outside)$)/.test(l))return FG?['config firewall policy','    edit 0','        set srcintf <inside-port>','        set dstintf <wan-port>','        set srcaddr all','        set dstaddr all','        set action accept','        set schedule always','        set service ALL','        set nat enable','    next','end']:['set rulebase nat rules PAT from trust to untrust source any destination any service any source-translation dynamic-ip-and-port interface-address interface <ethernet1/N>'];
 if(/^(access-list|ip access-list|permit |deny )/.test(l))return FG?['config firewall policy','    edit 0','        set srcintf <in-port>','        set dstintf <out-port>','        set srcaddr <address>','        set dstaddr <address>','        set service <SERVICE>','        set action accept|deny','        set schedule always','    next','end']:['set rulebase security rules <NAME> from <zone> to <zone> source <addr> destination <addr> application any service <service> action allow|deny'];
 if(/^(no shutdown|shutdown)$/.test(l))return FG?['config system interface','    edit <port>',`        set status ${l==='shutdown'?'down':'up'}`,'    next','end']:[];
 if(/^(write( memory)?|copy run\S* start\S*)$/.test(l))return FG?['(FortiOS saves each change as soon as `end` closes the block — nothing to write)']:['commit'];
 if(/^(show running-config|show run)$/.test(l))return FG?['show full-configuration']:['show config running'];
 if(/^show ip route$/.test(l))return FG?['get router info routing-table all']:['show routing route'];
 if(/^show ip interface brief$/.test(l))return FG?['get system interface physical']:['show interface all'];
 if(/^(conf(igure)?( t(erminal)?)?)$/.test(l))return FG?['(FortiOS has no configure mode — open a block: config system interface … end)']:['configure'];
 if(/^enable$/.test(l))return FG?['(FortiOS has no enable — you are already admin)']:['(PAN-OS has no enable — type `configure` to change the configuration)'];
 return [];}
export type Recovery={didYouMean?:string;equivalent?:{line:string[];from:string;note:string;/** exact translation: shown instead of a generic coach tip */strong?:boolean};hint?:string};
/** After an error: the closest valid command for this vendor and mode, and this vendor's equivalent of another vendor's syntax. */
export function recover(d:Device,s:CliSession,line:string,output:string,board?:Board):Recovery|undefined{
 const raw=line.trim();if(!raw||!isErrorOutput(output))return undefined;const out:Recovery={};const f=fl(d);
 // 1) a show / save command from another vendor (Junos configuration mode runs operational commands with `run`)
 const jcfg=f==='junos'&&s.mode==='config';
 const abbrevOf=(x:string,full:string)=>{const a=x.toLowerCase().split(/\s+/),b=full.toLowerCase().split(/\s+/);return a.length===b.length&&a.every((w,i)=>b[i].startsWith(w));};
 for(const e of SHOW_EQ)if(e.re.test(raw)){const mine0=EQ_BY[e.key][f];if(mine0&&abbrevOf(raw,mine0))break; /* the vendor's own command (maybe abbreviated): the failure is something else (mode, privilege) */const mine=mine0&&jcfg&&/^show /.test(mine0)?`run ${mine0}`:mine0;if(mine&&mine.toLowerCase()!==raw.toLowerCase()&&e.key==='save'&&(f==='panos'||f==='junos')&&s.mode!=='config'){out.equivalent={line:['configure',mine],from:'another vendor',note:`${vendorLabel(d)} saves with \`commit\`, which runs in configuration mode:`,strong:true};break;} /* 6b: `commit` is refused in operational mode */
  if(mine&&mine.toLowerCase()!==raw.toLowerCase()){out.equivalent={line:[mine],from:'another vendor',note:jcfg&&/^run /.test(mine)?`In Junos configuration mode, run operational commands with \`run\`:`:`${vendorLabel(d)} calls it:`,...(jcfg?{strong:true}:{})};}break;}
 // 1b) Cisco IOS configuration lines on Junos → the set statements
 /* 1c) Cisco IOS lines on FortiOS / PAN-OS → the object-based equivalents */
 if(!out.equivalent&&(f==='fortios'||f==='panos')){const j=fwFromIos(f,raw);if(j.length){const cfgMode=f==='panos'&&s.mode==='config';out.equivalent={line:f==='panos'&&!cfgMode&&j[0].startsWith('set ')?['configure',...j,'commit']:j,from:'Cisco IOS',note:`That is Cisco IOS syntax — on ${f==='fortios'?'FortiOS':'PAN-OS'} it is${f==='panos'&&!cfgMode&&j[0].startsWith('set ')?' (in configuration mode)':''}:`,strong:true};}}
 if(!out.equivalent&&f==='junos'){const j=junosFromIos(d,raw);if(j.length)out.equivalent={line:s.mode==='config'?j:['configure',...j,'commit'],from:'Cisco IOS',note:`That is Cisco IOS syntax — on Junos it is${s.mode==='config'?'':' (in configuration mode)'}:`,strong:true};}
 // 2) IOS configuration syntax on a non-IOS device → this vendor's lines
 const fam=familyOf(d);
 if(!out.equivalent&&fam!=='ios-sw'&&fam!=='ios-rt'&&!['exec','user'].includes(s.mode)&&!fam.startsWith('junos')){const ctx=s.port?[`interface ${cliName(d,s.port)}`]:s.mode==='svi'&&s.vlan!==undefined?[`interface Vlan${s.vlan}`]:[];
  let m:RegExpMatchArray|null;let lines:string[]=[];
  if((m=raw.match(/^standby (\d+) (ip (\S+)|priority (\d+)|preempt)$/))){const g=m[1],what=m[2].startsWith('ip')?{k:'ip',v:m[3]}:m[4]?{k:'priority',v:m[4]}:{k:'preempt',v:''};
   const f0=String(flavorOf(d));
   lines=f0==='nxos'?['feature hsrp',`hsrp ${g}`,what.k==='ip'?`  ip ${what.v}`:what.k==='priority'?`  priority ${what.v}`:'  preempt']
    :f0==='eos'?[what.k==='ip'?`vrrp ${g} ipv4 ${what.v}`:what.k==='priority'?`vrrp ${g} priority-level ${what.v}`:`vrrp ${g} preempt`]
    :f0==='aruba'?[`vrrp ${g} address-family ipv4`,what.k==='ip'?`  address ${what.v} primary`:what.k==='priority'?`  priority ${what.v}`:'  preempt','  no shutdown']
    :f0==='junos'?[`set interfaces irb unit <vlan> family inet address <this-ip/len> vrrp-group ${g} ${what.k==='ip'?`virtual-address ${what.v}`:what.k==='priority'?`priority ${what.v}`:'preempt'}`]:[];}
  else{try{const t=fromIosLines(d,[...ctx,...(ctx.length?[' '+raw]:[raw])]);if(!t.untranslated.length)lines=t.lines;}catch{/* not IOS either */}}
  if(lines.length)out.equivalent={line:lines,from:'Cisco IOS',note:`That is Cisco IOS syntax — on ${vendorLabel(d)} it is:`,strong:true};}
 // 3) Junos `set …` typed on a non-Junos device
 if(!out.equivalent&&/^set (interfaces|vlans|routing-options|protocols|system)\b/.test(raw)&&!fam.startsWith('junos'))out.hint=`\`set …\` statements are Junos syntax — ${vendorLabel(d)} configures with ${fam.startsWith('ios')||fam==='nxos'||fam==='eos'||fam==='aoscx'?'`configure terminal` and IOS-style commands':'its own commands'} (type ? to list them).`;
 // 3b) EXEC commands typed in IOS configuration mode need `do`
 if(!out.equivalent&&fam.startsWith('ios')&&!['exec','user'].includes(s.mode)&&/^(show|sh|ping|traceroute|copy|write|wr|clear|dir)\b/i.test(raw))out.didYouMean=`do ${raw}`;
 // 4) did you mean (closest valid word at the first wrong token, for THIS vendor + mode)
 const words=raw.split(/\s+/);let lead='';
 if(!out.didYouMean)for(let i=0;i<words.length;i++){let c:Any[]=[];try{c=completions(d,s,lead,board).filter(x=>x.word&&!x.word.startsWith('<'));}catch{break;}
  const w=words[i].toLowerCase();if(!c.length)break;if(c.some(x=>x.word.toLowerCase()===w||(x.word.toLowerCase().startsWith(w)&&c.filter(y=>y.word.toLowerCase().startsWith(w)).length===1))||c.some(x=>x.kind!=='keyword')){lead+=words[i]+' ';continue;}
  const best=c.map(x=>({k:x.word,dist:lev(w,x.word.toLowerCase().slice(0,Math.max(w.length,Math.min(x.word.length,w.length+1))))})).sort((a,b)=>a.dist-b.dist||rankOf(d,s,a.k)-rankOf(d,s,b.k))[0];
  if(best&&w.length>=2&&best.dist<=(w.length<=4?1:2))out.didYouMean=[...lead.trim().split(/\s+/).filter(Boolean),best.k,...words.slice(i+1)].join(' ');break;}
 if(out.didYouMean&&out.equivalent)delete out.didYouMean;
 return Object.keys(out).length?out:undefined;}
/** The recovery as console lines (shown under the device's own error). */
export function recoveryText(r:Recovery|undefined):string{if(!r)return '';const L:string[]=[];if(r.didYouMean)L.push(`% Did you mean: ${r.didYouMean}`);if(r.equivalent)L.push(`% ${r.equivalent.note}`,...r.equivalent.line.map(l=>`    ${l}`));if(r.hint)L.push(`% ${r.hint}`);return L.join('\n');}

// ------------------------------------------------------------------ breadcrumbs + exit to exec
/** `R1 › config › interface Gi0/0/1` as segments. */
export function breadcrumb(d:Device,s:CliSession):string[]{const host=d.name;const f=fl(d);const L=[host];
 if(f==='junos'){L.push(s.mode==='config'?'configuration':'operational');return L;}
 if(f==='fortios'){const p=(s as Any).fos as {sec:string;edit?:string}[]|undefined;if(p?.length){for(const x of p)L.push(x.edit?`${x.sec} › edit ${x.edit}`:x.sec);}else L.push('exec');return L;}
 if(f==='panos'){L.push(s.mode==='config'?'configure':'operational');return L;}
 if(f==='sonic'){const v=(s as Any).vty as {mode:string;port?:string}|undefined;if(!v){L.push('bash');return L;}L.push('vtysh');if(v.mode!=='exec')L.push('config');if(v.mode==='if'&&v.port)L.push(`interface ${v.port}`);else if(v.mode!=='exec'&&v.mode!=='config')L.push(v.mode);return L;}
 if(f==='iosxr'){const xm=String((s as Any).xrMode??(s.mode==='config'?'config':'exec'));if(xm==='exec'){L.push('exec');return L;}L.push('config');if(xm!=='config')L.push(xm);return L;}
 if(s.mode==='user'){L.push('user');return L;}if(s.mode==='exec'){L.push('exec');return L;}L.push('config');
 const pn=(p:string)=>{try{return longIf(d,p);}catch{try{return cliName(d,p);}catch{return p;}}};const cobj=String(s.cobj??'');
 const sub:Record<string,()=>string|undefined>={if:()=>`interface ${pn(s.port)}`,'if-range':()=>`interface range ${(s.ports??[]).map(pn).join(', ')}`,subif:()=>`interface ${pn(s.port)}${s.sub?'.'+s.sub:''}`,svi:()=>`interface Vlan${s.vlan}`,loop:()=>`interface Loopback${s.port}`,po:()=>`interface Port-channel${s.port}`,
  vlan:()=>`vlan ${(s.vlans??[s.vlan]).join(',')}`,router:()=>'router ospf',bgp:()=>'router bgp',bgpnbr:()=>`router bgp › neighbor ${s.nbr}`,line:()=>`line ${s.line==='con'?'console 0':'vty'}`,dhcp:()=>`ip dhcp pool ${s.pool??''}`,acl:()=>`access-list ${s.acl??''}`,hsrp:()=>`interface › hsrp ${String(s.hsrp??'').split('|')[0]}`,
  x:()=>{const k=cobj.split(':');return k[0]==='rmap'?`route-map ${k[1]} ${k[2]}`:k[0]==='vrfdef'?`vrf ${k[1]}${k[2]==='af'?' › address-family ipv4':''}`:k[0]==='ospfvrf'?`router ospf vrf ${k[1]}`:k[0]==='radius'?`radius server ${k[1]}`:k[0]==='radgrp'?`aaa group server radius ${k[1]}`:k[0]||undefined;}};
 const lab=sub[s.mode]?.();if(lab){L.push(lab);if(s.af&&(s.mode==='bgp'||s.mode==='bgpnbr'))L.push(`address-family ${s.af.replace(/^vrf:/,'ipv4 vrf ')}`);}
 else if(s.mode!=='config')L.push(String(s.mode));
 return L;}
/** The keystrokes that return to privileged EXEC / operational mode from anywhere (empty when already there). */
export function exitToExec(d:Device,s:CliSession):string[]{const f=fl(d);
 if(f==='junos')return s.mode==='config'?['exit configuration-mode']:[];if(f==='panos')return s.mode==='config'?['exit']:[];
 if(f==='fortios'){const n=((s as Any).fos as unknown[]|undefined)?.length??0;return Array(n).fill('end');}
 if(f==='iosxr'){const xm=String((s as Any).xrMode??(s.mode==='config'?'config':'exec'));return xm==='exec'?[]:(s as Any).xrCand?['abort']:['end'];}
 if(f==='sonic'){const v=(s as Any).vty as {mode:string}|undefined;return !v?[]:v.mode==='exec'?['exit']:['end','exit'];}
 if(['ios','nxos','eos','aruba'].includes(f))return s.mode==='exec'||s.mode==='user'?[]:['end'];return [];}

// ------------------------------------------------------------------ Mission Guide
export type NextStep={cmd:string;why:string};
/** What to type next, given the mode and the last lines typed: finish the sub-mode's typical work, then verify, then save. */
export function suggestNext(d:Device,mode:CliSession['mode']|string,lastLines:string[],board?:Board):NextStep[]{const f=fl(d);const last=lastLines.map(l=>l.trim()).filter(Boolean);const L=last.at(-1)??'';const out:NextStep[]=[];const has=(re:RegExp)=>last.some(l=>re.test(l));
 const push=(cmd:string,why:string)=>{if(cmd&&!out.some(x=>x.cmd===cmd)&&!last.includes(cmd))out.push({cmd,why});};
 if(f==='junos'){if(mode!=='config'){push('configure','enter configuration mode');for(const c of showCommandsFor(d).slice(0,2))push(c,'see the current state');}
  else{if(last.some(l=>/^(set|delete) /.test(l))&&!has(/^commit/)){push('show | compare','review the change before committing');push('commit check','validate without applying');push('commit','apply the candidate configuration');}else push('set ','add a statement');}return out.slice(0,5);}
 if(!['ios','nxos','eos','aruba'].includes(f)){for(const c of showCommandsFor(d).slice(0,3))push(c,'see the current state');return out.slice(0,5);}
 const port=(L.match(/^interface (\S+)/)??[])[1];
 if(mode==='user')push('enable','privileged EXEC is needed to configure and see everything');
 if(mode==='exec'||mode==='user'){if(has(/^(configure|conf)( t(erminal)?)?$/)&&!has(/^(write|copy run)/)){const r=commandsFor(d,'save');push(r.kind==='cli'?r.body.join(' ; '):'write memory','save so the change survives a reload');}push('configure terminal','enter configuration mode');for(const c of showCommandsFor(d).slice(0,2))push(c,'see the current state');}
 else if(['if','if-range','po'].includes(String(mode))){const sw=d.kind==='switch';if(port||/^interface /.test(L))push('description ','label the port (what is connected)');
  if(sw&&!has(/^switchport mode/))push('switchport mode access','an end-device port (use trunk for a switch / AP uplink)');if(sw&&has(/^switchport mode access/)&&!has(/^switchport access vlan/))push('switchport access vlan ','put the port in its VLAN');
  if(sw&&has(/^switchport mode trunk/)&&!has(/allowed vlan/))push('switchport trunk allowed vlan ','carry only the VLANs needed');if(!sw&&!has(/^ip address/))push('ip address ','address the routed interface');if(!has(/^no shutdown$/))push('no shutdown','enable the port');push('end','back to exec to verify');}
 else if(mode==='svi'){if(!has(/^ip address/))push('ip address ','the VLAN gateway address');if(!has(/^no shutdown$/))push('no shutdown','bring the SVI up');push('end','back to exec to verify');}
 else if(mode==='router'){push('router-id ','a fixed, predictable router ID');push('network ','advertise your connected networks');push('passive-interface ','no hellos toward hosts');push('end','back to exec to verify');}
 else if(mode==='bgp'){push('neighbor ','add a peer (neighbor X remote-as N)');push('network ','advertise a prefix (exact mask)');push('end','back to exec to verify');}
 else if(mode==='vlan'){if(!has(/^name /))push('name ','a readable VLAN name');push('exit','back to global configuration');}
 else if(mode==='config'){const lastCmd=L.split(/\s+/)[0];if(/^(hostname|vlan|ip|router|interface)$/.test(lastCmd)||!last.length){push('interface ','configure a port');push('vlan ','create a VLAN');}push('end','finish and verify');}
 if(/^(if|svi|router|bgp|vlan|config)$/.test(String(mode))&&last.length){const v=verifyAfter(d,last);if(v)push(`do ${v}`,'check it took effect without leaving config mode');}
 void board;return out.slice(0,5);}
function verifyAfter(d:Device,last:string[]):string|undefined{const t=last.join('\n');const V=(i:string,p:Any={})=>verifyFor(d,i,p)[0];
 if(/switchport access vlan|switchport mode access/.test(t))return V('access-port');if(/trunk/.test(t))return V('trunk-port');if(/^router ospf|network .* area/m.test(t))return V('ospf');if(/^router bgp|neighbor /m.test(t))return V('bgp');
 if(/^vlan /m.test(t))return V('vlan');if(/ip address/.test(t))return V('interface-ip');return undefined;}

