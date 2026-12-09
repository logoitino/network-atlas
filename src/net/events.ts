/* Network event stream (v43): every syslog line the engine emits from a real state change, as a typed event with the
   device/port it concerns, and rendered the way each platform prints it — IOS / IOS-XE, NX-OS, EOS, Junos, Cumulus/NVUE
   (FRR + kernel), Aruba AOS-CX, FortiOS and PAN-OS. The canonical form is the IOS-style "%FACILITY-SEV-MNEMONIC: text" the
   engine already logs; the vendor renderer maps the common mnemonics to the platform's own message (Junos
   SNMP_TRAP_LINK_DOWN, NX-OS ETHPORT-5-IF_DOWN_LINK_FAILURE, FRR AdjChg, …) and falls back to a faithful generic form. */
import type {Device} from '../board.ts';
import {ports} from '../board.ts';
import {flavorOf} from '../cli/common.ts';
import {ifName,shortIf} from './topology.ts';

export type EventKind='link'|'errdisable'|'stp'|'ospf'|'bgp'|'fhrp'|'lacp'|'poe'|'optic'|'env'|'macflap'|'dhcp'|'config'|'security'|'routing'|'other';
export type EventVendor='ios'|'nxos'|'eos'|'junos'|'nvue'|'aruba'|'fortios'|'panos';
export type NetEvent={/** stable within a runtime */id:string;/** runtime clock (ms) */t:number;device:string;deviceName:string;port?:string;
 kind:EventKind;facility:string;/** RFC 5424 severity 0 emergency … 7 debug */severity:number;mnemonic:string;
 /** canonical IOS-style message (no timestamp) — what explainLine() keys on */message:string;
 /** the line exactly as this device prints it (timestamp, host, process, vendor wording) */text:string;vendor:EventVendor};
export const SEVERITY_NAME=['emergencies','alerts','critical','errors','warnings','notifications','informational','debugging'] as const;

const KIND:[RegExp,EventKind][]=[[/^(LINK|LINEPROTO|ETHPORT|ETH_PORT)$/,'link'],[/^PM$/,'errdisable'],[/^SPANTREE$/,'stp'],[/^OSPF/,'ospf'],[/^BGP/,'bgp'],[/^(HSRP|STANDBY|VRRP)$/,'fhrp'],
 [/^(EC|LACP|ETH_PORT_CHANNEL)$/,'lacp'],[/^ILPOWER$/,'poe'],[/^(SFF8472|PHY|XCVR|TRANSCEIVER)$/,'optic'],[/^(PLATFORM|PLATFORM_ENV|PLATFORM_FAN|PLATFORM_PSU|ENVMON|ENV|THERMAL)/,'env'],
 [/^SW_MATM$/,'macflap'],[/^(DHCP_SNOOPING|SW_DAI|DHCPD)$/,'dhcp'],[/^SYS$/,'config'],[/^(PORT_SECURITY|AUTHMGR|DOT1X|SEC|SESSION_MGR|MAB|RADIUS)/,'security'],[/^(IPRT|RIB|ROUTING|LDP|PIM)/,'routing']];
const PARSE=/^%([A-Z0-9_]+)-(\d)-([A-Z0-9_]+):\s*(.*)$/;
/** device/port an event concerns: the first interface name in the text that is one of this device's ports */
function portOf(d:Device,body:string):string|undefined{for(const p of ports(d)){let n:string;try{n=ifName(d,p);}catch{continue;}const s=shortIf(n);
  if(new RegExp(`(^|[\\s(,])(${n.replace(/[/.]/g,'\\$&')}|${s.replace(/[/.]/g,'\\$&')})([\\s,).:]|$)`).test(body))return p;}return undefined;}
export function vendorOfDevice(d:Device):EventVendor{const f=String(flavorOf(d));return f==='nxos'?'nxos':f==='eos'?'eos':f==='junos'?'junos':f==='nvue'||f==='cumulus'||f==='sonic'||f==='fboss'?'nvue':f==='aoscx'||f==='aruba'?'aruba':f==='fortios'?'fortios':f==='panos'?'panos':'ios';}

const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
/** wall time for runtime ms: platforms with a battery RTC (and NTP-synced IOS) show the lab's date; an unsynchronised IOS box counts from *Mar 1 */
function wall(d:Device,t:number):{date:Date;synced:boolean}{const ios=vendorOfDevice(d)==='ios';const synced=!ios||!!(d.net as {ntp?:{servers?:string[]}|string[]}|undefined)?.ntp||!!(d.net?.services as {ntp?:{client?:unknown;servers?:string[]}}|undefined)?.ntp;
 const base=synced?Date.UTC(2026,11,8,14,0,0):Date.UTC(1993,2,1,0,0,0);return {date:new Date(base+t),synced};}
const p2=(n:number)=>String(n).padStart(2,'0');
function stampOf(v:EventVendor,d:Device,t:number,wallMs?:number):string{const w0=wall(d,t);const date=wallMs!==undefined?new Date(wallMs):w0.date,synced=wallMs!==undefined?true:w0.synced;const mon=MON[date.getUTCMonth()],day=String(date.getUTCDate()).padStart(2,' '),hms=`${p2(date.getUTCHours())}:${p2(date.getUTCMinutes())}:${p2(date.getUTCSeconds())}`,ms=String(date.getUTCMilliseconds()).padStart(3,'0');
 const iso=`${date.getUTCFullYear()}-${p2(date.getUTCMonth()+1)}-${p2(date.getUTCDate())}T${hms}.${ms}`;
 switch(v){case 'ios':return `${synced?'':'*'}${mon} ${day} ${hms}.${ms}`;case 'nxos':return `${date.getUTCFullYear()} ${mon} ${day} ${hms}`;case 'eos':case 'junos':return `${mon} ${day} ${hms}`;
  case 'nvue':return `${iso}000+00:00`;case 'aruba':return `${iso}Z`;case 'fortios':return `date=${iso.slice(0,10)} time=${hms}`;case 'panos':return `${mon} ${p2(date.getUTCDate())} ${hms}`;}}
const pidOf=(d:Device,proc:string)=>1000+((d.id+proc).split('').reduce((h,c)=>(h*31+c.charCodeAt(0))>>>0,7)%8000);

/** The platform's own wording for the common messages; generic otherwise. */
function vendorBody(v:EventVendor,d:Device,ev:{facility:string;sev:number;mn:string;body:string;port?:string}):string{const host=d.name,b=ev.body,n=ev.port?ifName(d,ev.port):'';const down=/changed state to (administratively )?down|is down|Link failure/i.test(b),up=/changed state to up/i.test(b);
 const ios=`%${ev.facility}-${ev.sev}-${ev.mn}: ${b}`;
 switch(v){
  case 'ios':return ios;
  case 'nxos':{if(ev.facility==='LINK'&&ev.mn==='UPDOWN')return down?`%ETHPORT-5-IF_DOWN_${/administratively/.test(b)?'ADMIN_DOWN':'LINK_FAILURE'}: Interface ${n} is down (${/administratively/.test(b)?'Administratively down':'Link failure'})`:`%ETHPORT-5-IF_UP: Interface ${n} is up in mode access`;
   if(ev.facility==='LINEPROTO')return `%ETHPORT-5-IF_${up?'UP':'DOWN'}: Interface ${n} is ${up?'up':'down'}`;if(ev.facility==='OSPF'){const m=/Nbr (\S+) on (\S+) from (\S+) to (\S+)/.exec(b);if(m)return `%OSPF-5-ADJCHANGE: ospf-1 [${pidOf(d,'ospf')}] Nbr ${m[1]} on ${m[2]} went ${m[4]==='FULL'?'FULL':'DOWN'}`;}
   if(ev.facility==='HSRP'){const m=/(\S+) Grp (\d+) state (\S+) -> (\S+)/.exec(b);if(m)return `%HSRP_ENGINE-5-STATECHANGE: ${m[1]} Grp ${m[2]} state ${m[3]} -> ${m[4]}`;}
   if(ev.facility==='VRRP'){const m=/(\S+) Grp (\d+) state (\S+) -> (\S+)/.exec(b);if(m)return `%VRRP_ENG-5-STATECHANGE: ${m[1]} vr ${m[2]} state ${m[3]} -> ${m[4]}`;}
   if(ev.facility==='PIM'){const m=/neighbor (\S+) (UP|DOWN) on interface (\S+)/.exec(b);if(m)return `%PIM-5-NBRCHG: pim [${pidOf(d,'pim')}] neighbor ${m[1]} ${m[2]} on interface ${m[3]}`;const r=/DR change from neighbor (\S+) to (\S+) on interface (\S+)/.exec(b);if(r)return `%PIM-5-DRCHG: pim [${pidOf(d,'pim')}] DR change from ${r[1]} to ${r[2]} on interface ${r[3]}`;}
   if(ev.facility==='EC')return `%ETH_PORT_CHANNEL-5-PORT_${/bundled/.test(b)?'UP':'DOWN'}: ${b.replace(/^Interface /,'')}`;if(ev.facility==='PM')return `%ETHPORT-2-IF_DOWN_ERROR_DISABLED: ${b}`;return ios;}
  case 'eos':{const agent=ev.facility==='LINK'||ev.facility==='LINEPROTO'?'Ebra':ev.facility==='OSPF'?'Ospf':ev.facility==='BGP'?'Bgp':ev.facility==='SPANTREE'?'Stp':ev.facility==='EC'?'LagProtocol':ev.facility==='SYS'?'ConfigAgent':ev.facility==='PM'?'Ebra':ev.facility==='PIM'?'PimSm':ev.facility==='LDP'?'Ldp':/^(DOT1X|MAB|SESSION_MGR|AUTHMGR)$/.test(ev.facility)?'Dot1x':ev.facility==='RADIUS'?'Aaa':'SuperServer';
   if(ev.facility==='VRRP'){const m=/(\S+) Grp (\d+) state (\S+) -> (\S+)/.exec(b);if(m)return `Vrrp: %VRRP-6-STATECHANGE: ${m[1]} vrid ${m[2]} state changed from ${m[3]} to ${m[4]}`;}
   if(ev.facility==='LINK'&&ev.mn==='UPDOWN')return `${agent}: %LINEPROTO-5-UPDOWN: Line protocol on Interface ${n}, changed state to ${up?'up':'down'}`;if(ev.facility==='LINEPROTO')return '';if(ev.facility==='SYS'&&ev.mn==='CONFIG_I')return `${agent}: %SYS-5-CONFIG_I: Configured from console by admin on con0 (0.0.0.0)`;return `${agent}: ${ios}`;}
  case 'junos':{if(ev.facility==='LINK'&&ev.mn==='UPDOWN'){const idx=500+(ev.port?ports(d).indexOf(ev.port):0);return `mib2d[${pidOf(d,'mib2d')}]: SNMP_TRAP_LINK_${up?'UP':'DOWN'}: ifIndex ${idx}, ifAdminStatus ${/administratively/.test(b)?'down(2)':'up(1)'}, ifOperStatus ${up?'up(1)':'down(2)'}, ifName ${n}`;}
   if(ev.facility==='LINEPROTO')return '';
   if(ev.facility==='OSPF'){const m=/Nbr (\S+) on (\S+) from (\S+) to (\S+)(?:, (.*))?/.exec(b);if(m)return `rpd[${pidOf(d,'rpd')}]: RPD_OSPF_NBR${m[4]==='FULL'?'UP':'DOWN'}: OSPF neighbor ${m[1]} (realm ospf-v2 ${m[2]}.0 area 0.0.0.0) state changed from ${cap(m[3])} to ${cap(m[4])} due to ${m[4]==='FULL'?'LoadDone':'InActiveTimer'}`;}
   if(ev.facility==='BGP'){const m=/neighbor (\S+) (Up|Down)(.*)/.exec(b);if(m)return `rpd[${pidOf(d,'rpd')}]: BGP_NEIGHBOR_STATE_CHANGED: BGP peer ${m[1]} (External AS ${d.net?.bgp?.neighbors?.find(x=>x.ip===m[1])?.remoteAs??'?'}) changed state from ${m[2]==='Up'?'OpenConfirm to Established (event RecvKeepAlive)':'Established to Idle (event HoldTime)'}`;}
   if(ev.facility==='LDP'){const m=/Neighbor (\S+?):0 \(\d+\) is (UP|DOWN)/.exec(b);if(m)return m[2]==='UP'?`rpd[${pidOf(d,'rpd')}]: RPD_LDP_NBRUP: LDP neighbor ${m[1]} (lo0.0) is up`:`rpd[${pidOf(d,'rpd')}]: RPD_LDP_NBRDOWN: LDP neighbor ${m[1]} (lo0.0) is down, reason: session keepalive timeout`;}
   if(ev.facility==='PIM'){const m=/neighbor (\S+) (UP|DOWN) on interface (\S+)/.exec(b);if(m)return m[2]==='UP'?`rpd[${pidOf(d,'rpd')}]: RPD_PIM_NBRUP: Instance PIM.master: PIM new neighbor ${m[1]} interface ${m[3]}`:`rpd[${pidOf(d,'rpd')}]: RPD_PIM_NBRDOWN: Instance PIM.master: PIM neighbor ${m[1]} (interface ${m[3]}) removed due to: hello hold time expiry`;}
   if(ev.facility==='SESSION_MGR'||ev.facility==='AUTHMGR')return ''; /* Junos dot1xd logs the session result only */
   if(ev.facility==='DOT1X'||ev.facility==='MAB'){const m=/client \((\S+)\) on Interface (\S+)/.exec(b);const mac=m?.[1]??'';const ifn=m?.[2]??'';return ev.mn==='SUCCESS'?`dot1xd[${pidOf(d,'dot1xd')}]: DOT1XD_AUTH_SESSION_AUTHENTICATED: Authenticated session for client ${mac} on interface ${ifn} (${ev.facility==='MAB'?'mac-radius':'dot1x'})`:`dot1xd[${pidOf(d,'dot1xd')}]: DOT1XD_AUTH_SESSION_DELETED: Authentication session for client ${mac} on interface ${ifn} deleted (${ev.facility==='MAB'?'mac-radius':'dot1x'} failure)`;}
   if(ev.facility==='SYS'&&ev.mn==='CONFIG_I')return `mgd[${pidOf(d,'mgd')}]: UI_COMMIT: User 'admin' requested 'commit' operation (comment: none)`;
   if(ev.facility==='PM')return `l2ald[${pidOf(d,'l2ald')}]: L2ALD_BPDU_BLOCK: ${b}`;
   if(ev.facility==='EC'){const m=/Po(\d+)/.exec(b);return /bundled/.test(b)?`lacpd[${pidOf(d,'lacpd')}]: LACP_INTF_MUX_STATE_CHANGED: ae${Number(m?.[1]??1)-1}: Lacp state changed from ATTACHED to COLLECTING_DISTRIBUTING`:`lacpd[${pidOf(d,'lacpd')}]: LACPD_TIMEOUT: ae${Number(m?.[1]??1)-1}: lacp current while timer expired current Receive State: CURRENT`;}
   if(ev.facility==='HSRP'||ev.facility==='VRRP'){const m=/(\S+) Grp (\d+) state (\S+) -> (\S+)/.exec(b);if(m){const irb=m[1].replace(/^Vlan/i,'irb.');const master=/Active|Master/.test(m[4]);return `vrrpd[${pidOf(d,'vrrpd')}]: VRRPD_NEW_${master?'MASTER':'BACKUP'}: Interface ${irb} became VRRP ${master?'master':'backup'} for group ${m[2]} with ${master?'master reason masterNoResponse':'backup reason priority'}`;}}
   if(ev.facility==='SPANTREE'){const m=/vlan (\d+)/i.exec(b);if(ev.mn==='TOPOTRAP')return `eswd[${pidOf(d,'eswd')}]: ESWD_STP_TOPOLOGY_CHANGE: Topology change detected for VLAN ${m?.[1]??''}`;const rp=/New Root Port is (\S+)\./.exec(b);return `eswd[${pidOf(d,'eswd')}]: ESWD_STP_STATE_CHANGE_INFO: STP state for interface ${rp?.[1]??'(local)'}.0 context id ${m?.[1]??0} changed from DISCARDING to FORWARDING (new root port)`;}
   if(ev.facility==='SYS'&&ev.mn==='RESTART')return `syslogd: restart`;
   if(ev.facility==='ILPOWER')return `poed[${pidOf(d,'poed')}]: POE_POWER_DENIED: ${b}`;if(ev.facility==='SFF8472'||ev.facility==='XCVR'||ev.facility==='PHY')return `chassisd[${pidOf(d,'chassisd')}]: CHASSISD_SFP_${ev.sev<=3?'ALARM':'WARNING'}: ${b}`;
   return `${ev.facility.toLowerCase()}d[${pidOf(d,ev.facility)}]: ${ev.facility}_${ev.mn}: ${b}`;}
  case 'nvue':{if(ev.facility==='LINK'&&ev.mn==='UPDOWN')return `kernel: [${(pidOf(d,'k')/10).toFixed(6)}] ${n}: Link is ${up?'Up - 100Gbps/Full - flow control off':'Down'}`;if(ev.facility==='LINEPROTO')return `switchd[${pidOf(d,'switchd')}]: sync_port.c: ${n}: ${up?'up':'down'}`;
   if(ev.facility==='OSPF'){const m=/Nbr (\S+) on (\S+) from (\S+) to (\S+)/.exec(b);if(m)return `ospfd[${pidOf(d,'ospfd')}]: AdjChg: Nbr ${m[1]}(default) on ${m[2]}: ${cap(m[3])} -> ${m[4]==='FULL'?'Full':'Deleted'} (${m[4]==='FULL'?'LoadingDone':'InactivityTimer'})`;}
   if(ev.facility==='BGP'){const m=/neighbor (\S+) (Up|Down)(.*)/.exec(b);if(m)return `bgpd[${pidOf(d,'bgpd')}]: [M59KS-A3ZXZ] %ADJCHANGE: neighbor ${m[1]} in vrf default ${m[2]}${m[2]==='Down'?' Peer closed the session':''}`;}
   if(ev.facility==='SYS'&&ev.mn==='RESTART')return `systemd[1]: Started switchd.service - Cumulus Linux Switch Daemon.`;
   if(ev.facility==='SYS'&&ev.mn==='CONFIG_I')return `nvued[${pidOf(d,'nvued')}]: Config apply succeeded (revision applied by cumulus)`;return `switchd[${pidOf(d,'switchd')}]: ${ios}`;}
  case 'aruba':{const lvl=ev.sev<=3?'LOG_ERR':ev.sev===4?'LOG_WARN':'LOG_INFO';if(ev.facility==='LINK'&&ev.mn==='UPDOWN')return `intfd[${pidOf(d,'intfd')}]: Event|403|${lvl}|AMM|1/1|Link status for interface ${n} is ${up?'up':'down'}`;
   if(ev.facility==='LINEPROTO')return '';
   if(ev.facility==='EC'){const m=/Po(\d+)/.exec(b);return `lacpd[${pidOf(d,'lacpd')}]: Event|1307|${lvl}|AMM|1/1|LAG lag${m?.[1]??1} ${/bundled/.test(b)?'is up':'is down: no member is in collecting-distributing state'}`;}
   if(ev.facility==='HSRP'||ev.facility==='VRRP'){const m=/(\S+) Grp (\d+) state (\S+) -> (\S+)/.exec(b);if(m)return `vrrpd[${pidOf(d,'vrrpd')}]: Event|4705|LOG_INFO|AMM|1/1|VRRP group ${m[2]} on ${m[1].toLowerCase()} transitioned to ${/Active|Master/.test(m[4])?'Master':'Backup'}`;}
   if(ev.facility==='SPANTREE'){const m=/vlan (\d+)/i.exec(b);return ev.mn==='TOPOTRAP'?`mstpd[${pidOf(d,'mstpd')}]: Event|2003|LOG_INFO|AMM|1/1|Topology change received on VLAN ${m?.[1]??''}`:`mstpd[${pidOf(d,'mstpd')}]: Event|2001|LOG_INFO|AMM|1/1|${b}`;}
   if(ev.facility==='SYS'&&ev.mn==='RESTART')return `hpe-sysmond[${pidOf(d,'sysmond')}]: Event|1201|LOG_INFO|AMM|1/1|System booted (reason: power on)`;
   if(ev.facility==='OSPF')return `ospfv2d[${pidOf(d,'ospfv2d')}]: Event|2005|${lvl}|AMM|1/1|${b}`;if(ev.facility==='SYS')return `hpe-config[${pidOf(d,'cfg')}]: Event|9301|LOG_INFO|AMM|1/1|Configuration changed by admin`;return `${ev.facility.toLowerCase()}d[${pidOf(d,ev.facility)}]: Event|${ev.sev}000|${lvl}|AMM|1/1|${b}`;}
  case 'fortios':{const lvl=['emergency','alert','critical','error','warning','notice','information','debug'][ev.sev];return `devname="${host}" logid="01000${20000+ev.sev*11}" type="event" subtype="system" level="${lvl}" msg="${b.replace(/"/g,"'")}"`;}
  case 'panos':return `1,SYSTEM,general,0,${['critical','critical','critical','high','medium','low','informational','informational'][ev.sev]},${b.replace(/,/g,';')}`;}}
const cap=(s:string)=>s.charAt(0)+s.slice(1).toLowerCase();

/** Build a typed event from a canonical message logged by `dev` at runtime time t. */
export function makeEvent(d:Device,t:number,message:string,seq:number,wallMs?:number,iosStamp?:string):NetEvent|undefined{const m=PARSE.exec(message);const v=vendorOfDevice(d);
 const facility=m?.[1]??'SYS',sev=m?Number(m[2]):6,mn=m?.[3]??'MSG',body=m?.[4]??message;const port=portOf(d,body);
 const kind=(KIND.find(([re])=>re.test(facility))?.[1])??'other';const vb=vendorBody(v,d,{facility,sev,mn,body,port});if(vb==='')return undefined; /* a platform that prints one line where IOS prints two */
 const st=stampOf(v,d,t,wallMs);const text=v==='ios'?(iosStamp!==undefined?`${iosStamp}${vb}`:`${st}: ${vb}`):v==='nxos'?`${st} ${d.name} ${vb}`:v==='fortios'?`${st} ${vb}`:v==='panos'?`${st} ${d.name} ${vb}`:`${st} ${d.name} ${vb}`;
 return {id:`${d.id}#${seq}`,t,device:d.id,deviceName:d.name,...(port?{port}:{}),kind,facility,severity:sev,mnemonic:mn,message:`%${facility}-${sev}-${mn}: ${body}`,text,vendor:v};}
