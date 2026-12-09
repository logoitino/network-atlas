/* HPE Aruba AOS-CX (CX 6100/6300/8325): `switch#` prompt (no enable step), configure terminal, VLANs,
   `vlan access|trunk`, `routing`, interface vlan with CIDR addresses, OSPF areas, users and SSH.
   Writes the shared NetConfig / portProfiles so the engine behaves exactly as for the other vendors. */
import {arubaFw,cxBoot,cxBanks} from './fwvendors.ts';
import {runningImage,imagesFor,fwState} from './firmware.ts';
import {keepBaseline,saveStartup,eraseStartup,bootFromStartup} from './startup.ts';
import {xcvrType} from './show.ts';
import {ports,type Board,type Device,type PortProfile} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import {type IfExt,resolveIf,cliName,extOf,cloneNet,patchDevice,isIp,netOf,mask2len,len2mask,maskToWild,inSubnet,n2ip,parseCidr,ip2n,hostLabel,serialOf,uptimeOf,hopsFrom,orderedPorts,type NetExt} from './common.ts';
import {portStat,fmtMac,poeSummary} from '../portTelemetry.ts';
import * as P from './phys-show.ts';
import {portMedium} from '../board.ts';
import {specFor,showVersionLines,showPlatformLines,showLicenseLines} from '../specs/index.ts';
import type {CliSession,CliResult} from './ios.ts';
import {hsrpState} from './ios.ts';

type Reply={type?:string;ttl?:number;rtt?:number};
const vlist=(s:string):number[]|undefined=>{const out:number[]=[];for(const part of s.split(',')){const m=part.match(/^(\d+)(?:-(\d+))?$/);if(!m)return;const a=+m[1],z=+(m[2]??m[1]);if(a<1||z>4094||z<a)return;for(let v=a;v<=z;v++)out.push(v);}return out;};
const compress=(vs:number[])=>{const s=[...new Set(vs)].sort((a,b)=>a-b);const out:string[]=[];for(let i=0;i<s.length;){let j=i;while(j+1<s.length&&s[j+1]===s[j]+1)j++;out.push(j>i?`${s[i]}-${s[j]}`:`${s[i]}`);i=j+1;}return out.join(',');};
const ifName=(d:Device,p:string)=>cliName(d,p);
const range=(d:Device,spec:string):string[]|undefined=>{const out:string[]=[];for(const part of spec.split(',')){const m=part.match(/^(\d+\/\d+\/)(\d+)-(?:\d+\/\d+\/)?(\d+)$/);if(m){for(let i=+m[2];i<=+m[3];i++){const p=resolveIf(d,`${m[1]}${i}`);if(!p)return;out.push(p);}}else{const p=resolveIf(d,part);if(!p)return;out.push(p);}}return out;};
export function arubaPrompt(d:Device,s:CliSession):string{const h=hostLabel(d);
 const tag:Record<string,string>={config:'config',if:'config-if','if-range':'config-if-<range>',vlan:`config-vlan-${s.vlan??''}`,svi:'config-if-vlan',router:`config-ospf-${extOf(d).ospf?.pid??1}`,acl:'config-acl-ip',dhcp:s.pool?'config-dhcp-server-pool':'config-dhcp-server',bgp:'config-bgp',loop:'config-loopback-if',line:'config-user',po:'config-lag-if',hsrp:'config-if-vrrp',mlag:'config-vsx'};
 return s.mode==='exec'||s.mode==='user'?`${h}#`:`${h}(${tag[s.mode]??s.mode})#`;}
/** Like IOS, a global command typed inside a sub-context leaves the context and runs in global configuration. */
/** configuration part of net (firmware/flash state and bookkeeping are not configuration) */
const cfgKey=(n:unknown)=>{const {saved:_s,bootedAt:_b,firmware:_f,startupSnap:_p,...r}=(n??{}) as Record<string,unknown>;void _s;void _b;void _f;void _p;return JSON.stringify(r);};
export function runAruba(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const r00=runAruba1(b,d,session,raw,rt);const nd0=r00.board?.devices.find(x=>x.id===d.id);
 /* any configuration change makes the running-config differ from startup (write memory / boot paths manage `saved` themselves) */
 const changed=nd0&&nd0!==d&&!/^(write memory|copy running-config startup-config|erase startup-config|boot system|y|yes|n|no)\b/i.test(raw.trim())&&(cfgKey(nd0.net)!==cfgKey(d.net)||JSON.stringify(nd0.portProfiles)!==JSON.stringify(d.portProfiles)||JSON.stringify(nd0.disabled)!==JSON.stringify(d.disabled)||nd0.name!==d.name);
 const r0=changed?{...r00,board:patchDevice(r00.board,d.id,{net:{...(nd0!.net??{}),saved:false} as never})}:r00;const r={...r0,board:keepBaseline(r0.board??b,d)};
 if(session.mode==='hsrp'&&/% Invalid input detected/.test(r.output)){const v=Number((session.port??'').split('|')[0]);const r1=runAruba1(b,d,{...session,mode:'svi',vlan:v,port:''},raw,rt);if(!/% Invalid input detected/.test(r1.output))return r1;}
 if(!['exec','user','config'].includes(session.mode)&&/% Invalid input detected/.test(r.output)){const r2=runAruba1(b,d,{...session,mode:'config',pool:undefined,port:'',ports:undefined},raw,rt);if(!/% Invalid input detected/.test(r2.output))return r2;}
 return r;}
function runAruba1(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const line=raw.trim().replace(/\s+/g,' ');const s:CliSession={...session,mode:session.mode==='user'?'exec':session.mode,history:line?[...(session.history??[]),line].slice(-50):session.history};
 const out=(output:string,board=b,next:Partial<CliSession>={},extra:Partial<CliResult>={}):CliResult=>({board,session:{...s,...next},output,...extra});
 {const fw=s.confirm?undefined:arubaFw(b,d,s as never,line,rt);if(fw)return fw;}
 if(!line||line.startsWith('!'))return out('');
 // ---- boot system (AOS-CX reboot): optional save, confirm, boot from startup-config
 if(s.confirm==='reloadsave'){const yes=/^y(es)?$/i.test(line);if(!yes&&!/^n(o)?$/i.test(line))return out('Do you want to save the current configuration (y/n)? ',b,{confirm:'reloadsave'});const nb=yes?patchDevice(b,d.id,{net:saveStartup(d,{startup:arubaRunning(d)})}):b;return out((yes?'The running configuration was saved to the startup configuration.\n':'')+'This will reboot the entire switch and render it unavailable until the process is complete.\nContinue (y/n)? ',nb,{confirm:'reload'});}
 if(s.confirm==='reload'){if(!/^y(es)?$/i.test(line))return out('',b,{confirm:undefined});const st=bootFromStartup(d);const bank=((s as {fwPlan?:{bank?:string}}).fwPlan?.bank??cxBanks(d).active) as 'primary'|'secondary';const tgt=cxBoot(d,bank);const fwHw={...fwState(d),banks:cxBanks(d),activeBank:bank,running:tgt.file,lastReset:'Reboot requested'};const nb=patchDevice(b,d.id,{net:{...(st.device.net??{}),firmware:fwHw,bootedAt:Date.now()} as never,portProfiles:st.device.portProfiles,disabled:st.device.disabled});const nd=nb.devices.find(x=>x.id===d.id)!;
  const lines=['The system is going down for reboot.','','ServiceOS Information:',`      Version:                 ${runningImage(d)?.rom??'FL.01.13.0003'}`,`      Build Date:              ${runningImage(d)?.compiled??'2024-11-18'} 10:12:17 UTC`,'','Boot Profiles:','0. Service OS Console',`1. Primary Software Image [${arubaImg(d,'primary')}]`,`2. Secondary Software Image [${arubaImg(d,'secondary')}]`,'',`Select profile(${bank}): `,`        Booting ${bank} software image...`,'Verifying Image...','Image Info:','         Name: ArubaOS-CX',`      Version: ${tgt.image?.version??''}`,'','Loading kernel...','[  OK  ] Started Hardware Abstraction Layer.','[  OK  ] Started Configuration Daemon.',...(st.lost?[st.factory?'Startup configuration erased: booting with the factory default configuration.':'Unsaved running-config changes were discarded; applying the startup configuration.']:['Applying the startup configuration.']),'[  OK  ] Reached target AOS-CX switch.','',`(C) Copyright 2017-2024 Hewlett Packard Enterprise Development LP`,'','We\'d like to keep you up to date about:','  * Software feature updates','  * New product announcements','  * Special events','',`${hostLabel(nd)} login: admin`,'Password:',...ports(nd).filter(p=>p!=='Mgmt0'&&!nd.disabled.includes(p)&&portStat(nb,nd,p).state==='up').map(p=>`Interface ${ifName(nd,p)} is up`)];
  return {board:nb,session:{mode:'exec',port:'',history:s.history},output:lines.join('\n'),stream:{lines,ms:Math.round(4000/lines.length)}};}
 if(/^boot system( primary| secondary)?$/.test(line)&&(s.mode==='exec')){const bank=(line.split(' ')[2]??cxBanks(d).active) as 'primary'|'secondary';if(!cxBoot(d,bank).image)return out(`The ${bank} image is empty or invalid. Use copy tftp://… ${bank} first.`);return extOf(d).saved===false?out('Do you want to save the current configuration (y/n)? ',b,{confirm:'reloadsave',fwPlan:{bank}}):out('This will reboot the entire switch and render it unavailable until the process is complete.\nContinue (y/n)? ',b,{confirm:'reload',fwPlan:{bank}});}
 if(line==='erase startup-config'&&s.mode==='exec')return out('',patchDevice(b,d.id,{net:eraseStartup(d)}));
 const pr=arubaPrompt(d,s);const bad=(tok?:string)=>{const i=tok?Math.max(0,raw.indexOf(tok)):0;return out(`${' '.repeat(pr.length+1+i)}^\n% Invalid input detected at '^' marker.`);};
 const n0=extOf(d);const edit=(fn:(n:NetExt,pp:Record<string,PortProfile>,dis:Set<string>)=>string|void,next:Partial<CliSession>={},name?:string):CliResult=>{const n=cloneNet(d);const pp={...(d.portProfiles??{})};const dis=new Set(d.disabled);const msg=fn(n,pp,dis);if(typeof msg==='string'&&msg.startsWith('%'))return out(msg);
  {const vv=(n as NetExt&{voiceVlans?:number[]}).voiceVlans??[];if(vv.length)for(const [p,pf] of Object.entries(pp)){if(pf.mode!=='trunk')continue;const v=pf.allowed.find(x=>vv.includes(x)&&x!==(n.ifaces?.[p]?.nativeVlan??1));if(v){n.ifaces??={};(n.ifaces[p]??={}).voiceVlan=v;}}}
  /* AOS-CX has no global `ip routing`: an addressed `interface vlan`, a routed port or a static route routes by default */
  if(Object.values(n.svis??{}).some(x=>x.ip)||(n.routes??[]).length>0||Object.values(n.ifaces??{}).some(x=>x.routed&&x.ip)||n.ospf||n.bgp)n.ipRouting=true;else delete n.ipRouting;return out(msg??'',patchDevice(b,d.id,{net:n,portProfiles:pp,disabled:[...dis],...(name?{name}:{})}),next);};
 /* v42: `allow-unsupported-transceiver` (global config) asks for confirmation; the flag lets third-party optics link (engine: net/optlink.ts) */
 if(s.confirm==='allowxcvr'){if(!/^y(es)?$/i.test(line))return out('',b,{confirm:undefined});return edit(n=>{(n as NetExt&{allowUnsupportedTransceiver?:boolean}).allowUnsupportedTransceiver=true;},{confirm:undefined});}
 /* the HTTPS (REST / web UI) server per VRF — shown in every running-config, accepted on replay */
 if(/^(no )?https-server vrf \S+$/.test(line)&&s.mode==='config')return edit(n=>{const x=n as NetExt&{httpsVrfs?:string[]};const v=line.split(' ').pop()!;x.httpsVrfs=line.startsWith('no ')?(x.httpsVrfs??['default']).filter(z=>z!==v):[...new Set([...(x.httpsVrfs??[]),v])];});
 if(line==='allow-unsupported-transceiver'&&s.mode==='config')return out('Warning: The use of unsupported transceivers, DACs, and AOCs is at your own risk\nand may void support and warranty. Please see HPE Warranty terms and Pluggable\nTransceiver Policy for more information.\n\nContinue (y/n)? ',b,{confirm:'allowxcvr'});
 if(line==='no allow-unsupported-transceiver'&&s.mode==='config')return edit(n=>{delete (n as NetExt&{allowUnsupportedTransceiver?:boolean}).allowUnsupportedTransceiver;});
 if(line==='show allow-unsupported-transceiver')return out(`Allow unsupported transceivers : ${(extOf(d) as NetExt&{allowUnsupportedTransceiver?:boolean}).allowUnsupportedTransceiver?'yes':'no'}`);
 const tgt=():string[]=>s.mode==='if-range'?(s.ports??[]):s.mode==='po'?ports(d).filter(p=>extOf(d).ifaces?.[p]?.channelGroup?.id===Number(String(s.port).replace(/\D/g,''))):s.port?[s.port]:[];
 let m:RegExpMatchArray|null;
 // ---- mode navigation
 if(line==='end')return out('',b,{mode:'exec',port:'',ports:undefined,vlan:undefined});
 if(line==='exit'){if(s.mode==='exec')return out('');if(s.mode==='dhcp'&&s.pool)return out('',b,{pool:undefined});if(s.mode==='hsrp')return out('',b,{mode:'svi',vlan:Number((s.port??'').split('|')[0]),port:''});return out('',b,{mode:s.mode==='config'?'exec':'config',port:'',ports:undefined,vlan:undefined});}
 if(/^(conf|config|configure)( t| term| terminal)?$/.test(line)&&s.mode==='exec')return out('',b,{mode:'config'});
 if(line==='enable')return out('');
 // ---- show / exec commands work in every mode
 if(/^(show|sh) /.test(line)||/^(ping|traceroute|write|copy) /.test(line)||line==='write memory'){const r=arubaShow(b,d,line.replace(/^sh /,'show '),rt);if(r!==undefined)return typeof r==='string'?out(r):out(r.output,r.board,{}, r.events?{events:r.events}:{});return bad(line.split(' ')[1]);}
 if(s.mode==='exec')return bad(line.split(' ')[0]);
 // ---- global config
 if((m=line.match(/^hostname (\S+)$/)))return edit(()=>{},{},m[1]);
 if(line==='router vrrp enable'||line==='no router vrrp enable')return edit(n=>{(n as NetExt&{vrrpOn?:boolean}).vrrpOn=line==='router vrrp enable';deriveFhrp(n);});
 if(line==='vsx')return edit(n=>{(n as NetExt&{vsx?:Vsx}).vsx??={};},{mode:'mlag',port:''});
 if(line==='no vsx')return edit(n=>{delete (n as NetExt&{vsx?:Vsx}).vsx;deriveFhrp(n);});
 if((m=line.match(/^vlan ([\d,-]+)$/))){const vs=vlist(m[1]);if(!vs)return bad(m[1]);return edit(n=>{n.vlans??={};for(const v of vs)n.vlans[String(v)]??=`VLAN${String(v).padStart(4,'0')}`;},{mode:'vlan',vlan:vs[0],vlans:vs});}
 if((m=line.match(/^no vlan ([\d,-]+)$/))){const vs=vlist(m[1]);if(!vs)return bad(m[1]);return edit(n=>{for(const v of vs)delete n.vlans?.[String(v)];});}
 if((m=line.match(/^interface vlan ?(\d+)$/))){const v=+m[1];return edit(n=>{n.svis??={};n.svis[String(v)]??={};},{mode:'svi',vlan:v,port:''});}
 if((m=line.match(/^interface loopback ?(\d+)$/)))return edit(n=>{n.loopbacks??={};n.loopbacks[m![1]]??={ip:'',mask:''};},{mode:'loop',port:m[1]});
 if(line==='interface mgmt'&&s.mode==='config')return out('',b,{mode:'mgmt' as never,port:'Mgmt0'});
 if((s.mode as string)==='mgmt'){type M={ip?:string;mask?:string;gateway?:string;vrf?:string;shutdown?:boolean;dns?:string};const mg=(fn:(x:M)=>string|void)=>edit(n=>fn(((n as {mgmt?:M}).mgmt??={vrf:'mgmt'})));
  if((m=line.match(/^ip static (\d+\.\d+\.\d+\.\d+)\/(\d+)$/))){if(!isIp(m[1])||+m[2]>32)return out('Invalid IPv4 address.');const ip=m[1],len=+m[2];return mg(x=>{x.ip=ip;x.mask=len2mask(len);});}
  if((m=line.match(/^default-gateway (\S+)$/))){if(!isIp(m[1]))return out('Invalid IPv4 address.');const gw=m[1];return mg(x=>{x.gateway=gw;});}
  if(line==='ip dhcp')return mg(x=>{delete x.ip;delete x.mask;});
  if(line==='shutdown'||line==='no shutdown')return mg(x=>{if(line==='shutdown')x.shutdown=true;else delete x.shutdown;});
  if(line==='exit')return out('',b,{mode:'config',port:''});if(line==='end')return out('',b,{mode:'exec',port:''});return out('Invalid input: '+line.split(' ')[0]);}
 if((m=line.match(/^interface lag ?(\d+)$/))){const id=m[1];const r=edit(n=>{n.portChannels??={};n.portChannels[id]??={};});return {...r,session:{...s,mode:'po',port:`lag${id}`,ports:ports(d).filter(p=>extOf(d).ifaces?.[p]?.channelGroup?.id===+id)}};}

 if((m=line.match(/^interface (\S+)$/))){const r=range(d,m[1]);if(!r||!r.length)return out(`% Interface ${m[1]} not found — still in (config)`);return out('',b,r.length>1||m[1].includes('-')?{mode:'if-range',ports:r,port:r[0]}:{mode:'if',port:r[0],ports:undefined});}
 if((m=line.match(/^ip route (\S+) (\S+)(?: distance (\d+))?$/))){const c=parseCidr(m[1]);if(!c)return bad(m[1]);if(!isIp(m[2]))return bad(m[2]);const ad=m[3]?Number(m[3]):undefined;if(ad!==undefined&&!(ad>=1&&ad<=255))return bad(m[3]);return edit(n=>{n.routes=[...(n.routes??[]).filter(r=>!(r.prefix===netOf(c.ip,c.mask)&&r.mask===c.mask&&r.nextHop===m![2])),{prefix:netOf(c.ip,c.mask),mask:c.mask,nextHop:m![2],...(ad?{ad}:{})}];});} /* `distance N`: floating static */
 if((m=line.match(/^no ip route (\S+) (\S+)$/))){const c=parseCidr(m[1]);if(!c)return bad(m[1]);return edit(n=>{n.routes=(n.routes??[]).filter(r=>!(r.prefix===netOf(c.ip,c.mask)&&r.nextHop===m![2]));});}
 if((m=line.match(/^router ospf (\d+)$/)))return edit(n=>{n.ospf??={pid:+m![1],networks:[]};n.ipRouting=true;},{mode:'router'});
 if((m=line.match(/^ssh server vrf (default|mgmt)$/)))return edit(n=>{n.services??={};n.services.ssh={enabled:true,version:2};n.rsaKeyBits??=2048;n.domain??='local';});
 if((m=line.match(/^no ssh server vrf (default|mgmt)$/)))return edit(n=>{n.services??={};n.services.ssh={enabled:false,version:2};});
 if((m=line.match(/^user (\S+) group (administrators|operators|auditors) password (plaintext|ciphertext) (\S+)$/)))return edit(n=>{n.users=[...(n.users??[]).filter(u=>u.name!==m![1]),{name:m![1],privilege:m![2]==='administrators'?15:1,secret:m![4]}];});
 if((m=line.match(/^ntp server (\S+)(?: iburst)?(?: vrf \S+)?$/)))return edit(n=>{n.services??={};const x=n.services.ntp??={};x.servers=[...new Set([...(x.servers??[]),m![1]])];});
 if(/^ntp (enable|vrf \S+)$/.test(line))return out('');
 if((m=line.match(/^logging (\S+)(?: vrf \S+)?(?: severity \S+)?$/))&&isIp(m[1]))return edit(n=>{n.services??={};const x=n.services.syslog??={};x.hosts=[...new Set([...(x.hosts??[]),m![1]])];});
 if((m=line.match(/^snmp-server community (\S+)$/)))return edit(n=>{n.services??={};const x=n.services.snmp??={};x.communities=[...(x.communities??[]).filter(c=>c.name!==m![1]),{name:m![1],mode:'ro'}];});
 if(/^snmp-server (vrf \S+|system-location .+|system-contact .+)$/.test(line))return out('');
 if((m=line.match(/^ip dns server-address (\S+)(?: vrf \S+)?$/)))return edit(n=>{n.nameServers=[...new Set([...(n.nameServers??[]),m![1]])];});
 if((m=line.match(/^ip dns domain-name (\S+)$/)))return edit(n=>{n.domain=m![1];});
 if((m=line.match(/^banner motd (.)(.*)\1?$/)))return edit(n=>{n.banner=m![2].replace(new RegExp(`\\${m![1]}$`),'');});
 if((m=line.match(/^spanning-tree vlan (\S+) priority (\d+)$/))){const pr=+m[2];if(pr>15)return bad(m[2]);const vs=m[1].split(',').flatMap(x=>{const [a,z]=x.split('-').map(Number);return Array.from({length:(z||a)-a+1},(_,i)=>a+i);});if(vs.some(v=>!(v>=1&&v<=4094)))return bad(m[1]);return edit(n=>{n.stpVlan={...(n.stpVlan??{})};for(const v of vs)n.stpVlan[String(v)]=pr*4096;});}
 if((m=line.match(/^spanning-tree priority (\d+)$/))){const pr=+m[1];if(pr>15)return bad(m[1]);return edit(n=>{n.stp={...n.stp,priority:pr*4096} as never;});}
 if(/^(spanning-tree|spanning-tree mode (mstp|rpvst)|no spanning-tree)$/.test(line))return edit(n=>{n.stp={...n.stp,mode:line.includes('rpvst')?'rapid-pvst':line.startsWith('no')?'none':'mst'} as never;});
 // ---- ACLs, DHCP server, BGP (AOS-CX syntax)
 if((m=line.match(/^access-list ip (\S+)$/)))return edit(n=>{n.acls??={};n.acls[m![1]]??={type:'extended',rules:[]};},{mode:'acl',pool:m[1]});
 if((m=line.match(/^no access-list ip (\S+)$/)))return edit(n=>{delete n.acls?.[m![1]];});
 if(s.mode==='acl'){const nm=s.pool!;
  if((m=line.match(/^(?:(\d+) )?(permit|deny) (any|ip|tcp|udp|icmp) (\S+) (\S+)(?: eq (\d+))?(?: log)?$/))){const ad=(t:string):{a:string;w?:string}|undefined=>{if(t==='any')return {a:'any'};if(isIp(t))return {a:`host ${t}`};const mm=t.match(/^(\d+\.\d+\.\d+\.\d+)\/(\S+)$/);if(!mm)return;const mask=isIp(mm[2])?mm[2]:len2mask(+mm[2]);return mask==='255.255.255.255'?{a:`host ${mm[1]}`}:{a:netOf(mm[1],mask),w:maskToWild(mask)};};
   const S1=ad(m[4]),D1=ad(m[5]);if(!S1)return bad(m[4]);if(!D1)return bad(m[5]);return edit(n=>{const acl=n.acls![nm];const seq=m![1]?+m![1]:((acl.rules.at(-1)?.seq??0)+10);acl.rules=[...acl.rules.filter(r=>r.seq!==seq),{seq,action:m![2] as 'permit'|'deny',...(m![3]!=='any'&&m![3]!=='ip'?{proto:m![3] as 'tcp'}:{}),src:S1.a,...(S1.w?{srcWild:S1.w}:{}),dst:D1.a,...(D1.w?{dstWild:D1.w}:{}),...(m![6]?{dport:+m![6]}:{})}].sort((x,z)=>x.seq-z.seq);});}
  if((m=line.match(/^no (\d+)$/)))return edit(n=>{n.acls![nm].rules=n.acls![nm].rules.filter(r=>r.seq!==+m![1]);});
  return bad(line.split(' ')[0]);}
 if((m=line.match(/^apply access-list ip (\S+) (in|out)$/))&&(s.mode==='if'||s.mode==='svi'||s.mode==='if-range')){if(!n0.acls?.[m[1]])return out(`Access-list ${m[1]} does not exist.`);const k=m[2]==='in'?'aclIn':'aclOut';return edit(n=>{if(s.mode==='svi'){const x=n.svis![String(s.vlan)]??={};(x as Record<string,string>)[k]=m![1];}else{n.ifaces??={};for(const p of tgt())(n.ifaces[p]??={})[k]=m![1];}});}
 if(/^dhcp-server vrf \S+$/.test(line))return out('',b,{mode:'dhcp',pool:undefined});
 if(s.mode==='dhcp'){
  if((m=line.match(/^pool (\S+)$/)))return edit(n=>{n.dhcpPools??=[];if(!n.dhcpPools.some(p=>p.name===m![1]))n.dhcpPools.push({name:m![1],network:'',mask:''});},{pool:m[1]});
  if(line==='exit'&&s.pool)return out('',b,{pool:undefined});
  if(/^(authoritative|enable|disable)$/.test(line))return out('');
  if(s.pool){const pn=s.pool;
   if((m=line.match(/^range (\S+) (\S+)(?: prefix-len (\d+))?$/))){if(!isIp(m[1])||!isIp(m[2]))return bad(m[1]);return edit(n=>{const p=n.dhcpPools!.find(x=>x.name===pn)!;const len=m![3]?+m![3]:mask2len(Object.values(n.svis??{}).find(x=>x.ip&&x.mask&&netOf(x.ip,x.mask)===netOf(m![1],x.mask))?.mask??'255.255.255.0');const mask=len2mask(len);p.network=netOf(m![1],mask);p.mask=mask;const ex:string[]=[];const hosts=2**(32-len);for(let x=ip2n(p.network)+1;x<ip2n(p.network)+hosts-1&&ex.length<4096;x++)if(x<ip2n(m![1])||x>ip2n(m![2]))ex.push(n2ip(x));if(ex.length)p.excluded=ex;else delete p.excluded;});}
   if((m=line.match(/^default-router (\S+)$/)))return edit(n=>{n.dhcpPools!.find(x=>x.name===pn)!.gateway=m![1];});
   if((m=line.match(/^dns-server (\S+)$/)))return edit(n=>{n.dhcpPools!.find(x=>x.name===pn)!.dns=m![1];});
   if(/^lease /.test(line))return out('');}
  return bad(line.split(' ')[0]);}
 if((m=line.match(/^router bgp (\d+)$/)))return edit(n=>{n.bgp??={asn:+m![1],neighbors:[],networks:[]};},{mode:'bgp'});
 if(s.mode==='bgp'){
  if((m=line.match(/^bgp router-id (\S+)$/)))return edit(n=>{n.bgp!.routerId=m![1];});
  if((m=line.match(/^neighbor (\S+) remote-as (\d+)$/))){if(!isIp(m[1]))return bad(m[1]);return edit(n=>{n.bgp!.neighbors=[...n.bgp!.neighbors.filter(x=>x.ip!==m![1]),{ip:m![1],remoteAs:+m![2]}];});}
  if((m=line.match(/^network (\S+)$/))){const c=parseCidr(m[1]);if(!c)return bad(m[1]);return edit(n=>{const pfx=netOf(c.ip,c.mask);n.bgp!.networks=[...n.bgp!.networks.filter(x=>!(x.prefix===pfx&&x.mask===c.mask)),{prefix:pfx,mask:c.mask}];});}
  if(/^(address-family ipv4 unicast|exit-address-family|neighbor \S+ activate|maximum-paths \d+|bgp bestpath .+|neighbor \S+ description .+|redistribute (connected|static))$/.test(line))return out('');
  return bad(line.split(' ')[0]);}
 // ---- vlan mode
 if(s.mode==='vlan'){if(line==='voice'||line==='no voice')return edit(n=>{const x=n as NetExt&{voiceVlans?:number[]};const vs=s.vlans??[s.vlan!];x.voiceVlans=line==='voice'?[...new Set([...(x.voiceVlans??[]),...vs])]:(x.voiceVlans??[]).filter(v=>!vs.includes(v));});if((m=line.match(/^name (\S+)$/)))return edit(n=>{for(const v of s.vlans??[s.vlan!])n.vlans![String(v)]=m![1];});if(line==='no shutdown'||line==='shutdown')return out('');return bad(line.split(' ')[0]);}
 // ---- interface modes
 if(s.mode==='if'||s.mode==='if-range'||s.mode==='po'){const ps=tgt();
  if(line==='no shutdown'||line==='shutdown')return edit((n,pp,dis)=>{for(const p of ps)line==='shutdown'?dis.add(p):dis.delete(p);});
  if((m=line.match(/^description (.+)$/)))return edit(n=>{n.ifaces??={};for(const p of ps)(n.ifaces[p]??={}).description=m![1];});
  if((m=line.match(/^vlan access (\d+)$/))){const v=+m[1];if(!n0.vlans?.[String(v)]&&v!==1)return out(`VLAN ${v} does not exist.`);return edit((n,pp)=>{for(const p of ps){if(n.ifaces?.[p]?.routed)return `Interface ${ifName(d,p)} is configured as a routed port: use 'no routing' first.`;pp[p]={mode:'access',vlan:v};}});}
  if((m=line.match(/^vlan trunk native (\d+)$/)))return edit((n,pp)=>{n.ifaces??={};for(const p of ps){const c=n.ifaces[p]??={};if(+m![1]===1)delete c.nativeVlan;else c.nativeVlan=+m![1];const cur=pp[p];pp[p]=cur?.mode==='trunk'?cur:{mode:'trunk',allowed:[]};}});
  if((m=line.match(/^vlan trunk allowed (all|[\d,-]+)$/))){const vs=m[1]==='all'?Array.from({length:4094},(_,i)=>i+1):vlist(m[1]);if(!vs)return bad(m[1]);return edit((n,pp)=>{for(const p of ps){const cur=pp[p];pp[p]={mode:'trunk',allowed:[...new Set([...(cur?.mode==='trunk'&&m![1]!=='all'?cur.allowed:[]),...vs])].sort((a,z)=>a-z)};}});}
  if(line==='routing'||line==='no routing')return edit((n,pp)=>{n.ifaces??={};for(const p of ps){const c=n.ifaces[p]??={};if(line==='routing'){c.routed=true;delete pp[p];}else{delete c.routed;delete c.ip;delete c.mask;}}n.ipRouting=true;});
  if((m=line.match(/^ip address (\S+)$/))){const c=parseCidr(m[1]);if(!c)return bad(m[1]);if(ps.length!==1)return bad('ip');const p=ps[0];if(!n0.ifaces?.[p]?.routed)return out("Interface is not a routed port. Use 'routing' first.");return edit(n=>{const x=n.ifaces![p];x.ip=c.ip;x.mask=c.mask;});}
  if((m=line.match(/^ip ospf (\d+) area (\S+)$/))){const p=ps[0];const ip=n0.ifaces?.[p]?.ip;if(!ip)return out('IP address must be configured before enabling OSPF.');const area=isIp(m[2])?ip2n(m[2]):+m[2];return edit(n=>{n.ospf??={pid:+m![1],networks:[]};n.ospf.networks=[...n.ospf.networks.filter(x=>x.net!==ip),{net:ip,wildcard:'0.0.0.0',area}];});}
  if((m=line.match(/^lag (\d+)$/)))return edit(n=>{n.ifaces??={};for(const p of ps)(n.ifaces[p]??={}).channelGroup={id:+m![1],mode:'active'};});
  if((m=line.match(/^lacp mode (active|passive)$/)))return edit(n=>{for(const p of ps){const c=n.ifaces?.[p];if(c?.channelGroup)c.channelGroup.mode=m![1] as 'active'|'passive';}});
  if((m=line.match(/^(?:lacp )?hash (l2-src-dst|l3-src-dst|l4-src-dst)$/))&&s.mode==='po'){const h={'l2-src-dst':'src-dst-mac','l3-src-dst':'src-dst-ip','l4-src-dst':'src-dst-ip-l4port'}[m[1]]!;return edit(n=>{(n as {lagHash?:string}).lagHash=h;});}
  if((m=line.match(/^lacp rate (fast|slow)$/))){const r=m[1];return edit(n=>{for(const p of ps){const c=(n.ifaces??={})[p]??={};if(r==='fast')(c as {lacpRate?:string}).lacpRate='fast';else delete (c as {lacpRate?:string}).lacpRate;}});}
  const px=(fn:(x:IfExt&{speed?:string;duplex?:string},p:string)=>string|void)=>edit(n=>{n.ifaces??={};for(const p of ps){const r=fn((n.ifaces[p]??={}) as never,p);if(typeof r==='string')return r;}});
  if((m=line.match(/^speed (auto|10-full|100-full|1000-full|2500-full|5000-full|10g-full|25g-full|40g-full|100g-full)$/))){const v=m[1];return px(x=>{if(v==='auto'){delete x.speed;delete x.duplex;}else{x.speed=({'10-full':'10','100-full':'100','1000-full':'1000','10g-full':'10000','25g-full':'25000','40g-full':'40000','100g-full':'100000'} as Record<string,string>)[v]??'1000';x.duplex='full';}});}
  if((m=line.match(/^mtu (\d+)$/))){const v=+m[1];if(v<46||v>9198)return out(`Invalid MTU value ${v}. Valid range is 46-9198.`);return px(x=>{x.mtu=v;});}
  if(line==='no mtu')return px(x=>{delete x.mtu;});
  if((m=line.match(/^fec (cl91-rs|cl108-rs|cl74-fc|off|auto)$/))){const v=m[1];if(!ps.every(p=>portMedium(d,p)==='fiber'&&portStat(b,d,p).speed!==10000&&!/SFP\+/.test(String(portStat(b,d,p).connector))))return out('FEC configuration is only supported on 25G and faster interfaces.');return px(x=>{if(v==='auto')delete x.fec;else x.fec=v==='off'?'off':v==='cl74-fc'?'fc':'rs';});}
  if((m=line.match(/^(no )?lldp (transmit|receive)$/)))return px(x=>{x.lldp={...x.lldp,[m![2]==='transmit'?'tx':'rx']:!m![1]};if(x.lldp.tx!==false&&x.lldp.rx!==false)delete x.lldp;});
  if(line==='no power-over-ethernet')return px(x=>{x.poe={mode:'never'};});
  if(line==='power-over-ethernet')return px(x=>{delete x.poe;});
  if((m=line.match(/^power-over-ethernet (allocate-by (class|usage)|priority (low|high|critical)|pre-std-detect|assigned-class \d+)$/)))return px(x=>{x.poe=x.poe??{mode:'auto'};});
  if((m=line.match(/^rate-limit (broadcast|multicast|unknown-unicast) (\d+) (kbps|percent)$/))){const k=m[1]==='unknown-unicast'?'unicast':m[1] as 'broadcast';const v=+m[2];return px(x=>{x.storm={...x.storm,[k]:m![3]==='percent'?v:v};(x.storm as {unit?:string}).unit=m![3];});}
  if(line==='spanning-tree port-type admin-edge'||line==='spanning-tree port-type admin-network')return px(x=>{(x as {portfast?:boolean}).portfast=line.endsWith('edge')||undefined;});
  if(line==='spanning-tree bpdu-guard'||line==='no spanning-tree bpdu-guard')return px(x=>{(x as {bpduguard?:boolean}).bpduguard=!line.startsWith('no')||undefined;});
  if(line==='spanning-tree root-guard'||line==='no spanning-tree root-guard')return px(x=>{(x as {rootguard?:boolean}).rootguard=!line.startsWith('no')||undefined;});
  if(line==='loop-protect'||line==='no loop-protect')return px(x=>{(x as {loopProtect?:boolean}).loopProtect=!line.startsWith('no')||undefined;});
  if((m=line.match(/^(no )?lldp med (\S+)/)))return px(x=>{(x as {lldpMed?:boolean}).lldpMed=!m![1]||undefined;});
  return bad(line.split(' ')[0]);}
 if(s.mode==='hsrp'){const [k,g]=(s.port??'').split('|');const grp=(n:NetExt)=>{seedVrrp(n);return (((n.svis![k]??={}) as SviX).vrrp??={})[g]??={priority:100,preempt:true,shutdown:true};};
  if((m=line.match(/^address (\S+)(?: (primary|secondary))?$/))){if(!isIp(m[1]))return bad(m[1]);const ip=m[1];return edit(n=>{grp(n).address=ip;deriveFhrp(n);});}
  if((m=line.match(/^priority (\d+)$/))){const v=+m[1];if(!(v>=1&&v<=254))return out(`Invalid priority ${v}. Valid range is 1-254.`);return edit(n=>{grp(n).priority=v;deriveFhrp(n);});}
  if(line==='preempt'||line==='no preempt')return edit(n=>{grp(n).preempt=line==='preempt';deriveFhrp(n);});
  if(line==='shutdown'||line==='no shutdown')return edit(n=>{grp(n).shutdown=line==='shutdown';deriveFhrp(n);});
  if((m=line.match(/^timers advertise (\d+)$/))){const v=+m[1];return edit(n=>{grp(n).adv=v;});}
  if((m=line.match(/^version (2|3)$/))){const v=+m[1];return edit(n=>{grp(n).version=v;});}
  if(line==='exit')return out('',b,{mode:'svi',vlan:+k,port:''});
  return bad(line.split(' ')[0]);}
 if(s.mode==='mlag'){const vx=(n:NetExt)=>((n as NetExt&{vsx?:Vsx}).vsx??={});
  if((m=line.match(/^inter-switch-link lag (\d+)$/))){const id=m[1];return edit(n=>{vx(n).isl=+id;deriveFhrp(n);});}
  if((m=line.match(/^role (primary|secondary)$/))){const r=m[1] as 'primary'|'secondary';return edit(n=>{vx(n).role=r;deriveFhrp(n);});}
  if((m=line.match(/^keepalive peer (\S+) source (\S+)(?: vrf \S+)?$/))){if(!isIp(m[1])||!isIp(m[2]))return bad(m[1]);const pr2=m[1],src=m[2];return edit(n=>{vx(n).keepalive={peer:pr2,source:src};});}
  if((m=line.match(/^system-mac (\S+)$/))){const mac=m[1];return edit(n=>{vx(n).systemMac=mac;});}
  if(line==='vsx-sync vsx-global'||/^vsx-sync /.test(line))return edit(n=>{vx(n).sync=true;});
  if(line==='exit')return out('',b,{mode:'config',port:''});
  return bad(line.split(' ')[0]);}
 if(s.mode==='svi'){const k=String(s.vlan);
  if((m=line.match(/^ip address (\S+)$/))){const c=parseCidr(m[1]);if(!c)return bad(m[1]);return edit(n=>{const x=n.svis![k]??={};x.ip=c.ip;x.mask=c.mask;n.ipRouting=true;n.vlans??={};n.vlans[k]??=`VLAN${k.padStart(4,'0')}`;});}
  if(line==='no shutdown'||line==='shutdown')return edit(n=>{const x=n.svis![k]??={};if(line==='shutdown')x.shutdown=true;else delete x.shutdown;});
  if((m=line.match(/^ip helper-address (\S+)$/)))return edit(n=>{const x=n.svis![k]??={};x.helper=[...new Set([...(x.helper??[]),m![1]])];n.helpers??={};n.helpers[`Vlan${k}`]=x.helper;});
  if((m=line.match(/^ip ospf (\d+) area (\S+)$/))){const ip=n0.svis?.[k]?.ip;if(!ip)return out('IP address must be configured before enabling OSPF.');const area=isIp(m[2])?ip2n(m[2]):+m[2];return edit(n=>{n.ospf??={pid:+m![1],networks:[]};n.ospf.networks=[...n.ospf.networks.filter(x=>x.net!==ip),{net:ip,wildcard:'0.0.0.0',area}];});}
  if((m=line.match(/^active-gateway ip mac (\S+)$/))){const mac=m[1];return edit(n=>{const x=(n.svis![k]??={}) as SviX;x.ag={...(x.ag??{ip:''}),mac};deriveFhrp(n);});}
  if((m=line.match(/^active-gateway ip (\S+)(?: mac (\S+))?$/))){if(!isIp(m[1]))return bad(m[1]);const ag=m;return edit(n=>{const x=(n.svis![k]??={}) as SviX;x.ag={ip:ag[1],...(ag[2]?{mac:ag[2]}:x.ag?.mac?{mac:x.ag.mac}:{})};deriveFhrp(n);});}
  if(line==='no active-gateway ip')return edit(n=>{const x=(n.svis![k]??={}) as SviX;delete x.ag;deriveFhrp(n);});
  if((m=line.match(/^vrrp (\d+) address-family ipv4$/))){const g=+m[1];if(!(g>=1&&g<=255))return bad(m[1]);return edit(n=>{seedVrrp(n);const x=(n.svis![k]??={}) as SviX;x.vrrp??={};x.vrrp[String(g)]??={priority:100,preempt:true,shutdown:true};deriveFhrp(n);},{mode:'hsrp',port:`${k}|${g}`});}
  if((m=line.match(/^no vrrp (\d+) address-family ipv4$/))){const g=m[1];return edit(n=>{seedVrrp(n);const x=(n.svis![k]??={}) as SviX;delete x.vrrp?.[g];deriveFhrp(n);});}
  if((m=line.match(/^description (.+)$/)))return edit(n=>{(n.svis![k]??={}).description=m![1];});
  return bad(line.split(' ')[0]);}
 if(s.mode==='loop'){if((m=line.match(/^ip ospf (\d+) area (\S+)$/))){const ip=n0.loopbacks?.[s.port]?.ip;if(!ip)return out('IP address must be configured before enabling OSPF.');const area=isIp(m[2])?ip2n(m[2]):+m[2];return edit(n=>{n.ospf??={pid:+m![1],networks:[]};n.ospf.networks=[...n.ospf.networks.filter(x=>x.net!==ip),{net:ip,wildcard:'0.0.0.0',area}];});}
  if((m=line.match(/^ip address (\S+)$/))){const c=parseCidr(m[1]);if(!c)return bad(m[1]);return edit(n=>{n.loopbacks![s.port]={...n.loopbacks![s.port],ip:c.ip,mask:c.mask};});}return bad(line.split(' ')[0]);}
 if(s.mode==='router'){
  if((m=line.match(/^router-id (\S+)$/))){if(!isIp(m[1]))return bad(m[1]);return edit(n=>{n.ospf!.routerId=m![1];});}
  if((m=line.match(/^area (\S+)$/)))return out('');
  if(line==='passive-interface default')return edit(n=>{n.ospf!.passive=[...new Set([...(n.ospf!.passive??[]),'default'])];});
  if((m=line.match(/^(no )?passive-interface (vlan ?\d+|\S+)$/))){const p=resolveIf(d,m[2])??(m[2].match(/^vlan ?(\d+)$/i)?`Vlan${m[2].replace(/\D/g,'')}`:undefined);if(!p)return bad(m[2]);return edit(n=>{n.ospf!.passive=m![1]?(n.ospf!.passive??[]).filter(x=>x!==p):[...new Set([...(n.ospf!.passive??[]),p])];});}
  if(/^(redistribute (connected|static)|default-information originate( always)?|maximum-paths \d+)$/.test(line))return edit(n=>{if(line.startsWith('default-information'))n.ospf!.defaultOriginate=line.endsWith('always')?'always':true;});
  return bad(line.split(' ')[0]);}
 return bad(line.split(' ')[0]);
}
/** AOS-CX running-config. */
export function arubaRunning(d:Device):string{const n=extOf(d);const L:string[]=['Current configuration:','!',`!Version ArubaOS-CX ${runningImage(d)?.version??'FL.10.13.1040'}`,'!export-password: default',`hostname ${hostLabel(d)}`];
 if((n as {allowUnsupportedTransceiver?:boolean}).allowUnsupportedTransceiver)L.push('allow-unsupported-transceiver');
 if(n.banner)L.push(`banner motd !${n.banner}!`);
 for(const u of n.users??[])L.push(`user ${u.name} group ${u.privilege===15?'administrators':'operators'} password ciphertext AQBapW${(u.secret??'').length}xN8w==`);
 for(const x of n.services?.ntp?.servers??[])L.push(`ntp server ${x} iburst`);if(n.services?.ntp?.servers?.length)L.push('ntp enable');
 for(const x of n.services?.syslog?.hosts??[])L.push(`logging ${x}`);for(const c of n.services?.snmp?.communities??[])L.push(`snmp-server community ${c.name}`);
 if(n.services?.ssh?.enabled)L.push('ssh server vrf default');for(const x of n.nameServers??[])L.push(`ip dns server-address ${x}`);
 {const mm=(n as {mgmt?:{ip?:string;mask?:string;gateway?:string;shutdown?:boolean}}).mgmt;if(mm){L.push('interface mgmt',mm.shutdown?'    shutdown':'    no shutdown',...(mm.ip?[`    ip static ${mm.ip}/${mask2len(mm.mask!)}`]:['    ip dhcp']),...(mm.gateway?[`    default-gateway ${mm.gateway}`]:[]));}}
 {const vx=vsxOf(n);if(vx){L.push('vsx');if(vx.systemMac)L.push(`    system-mac ${vx.systemMac}`);if(vx.isl!==undefined)L.push(`    inter-switch-link lag ${vx.isl}`);if(vx.role)L.push(`    role ${vx.role}`);if(vx.keepalive)L.push(`    keepalive peer ${vx.keepalive.peer} source ${vx.keepalive.source}`);if(vx.sync)L.push('    vsx-sync vsx-global');}
  const anyVrrp=Object.values(n.svis??{}).some(x=>Object.keys((x as SviX).vrrp??{}).length)||(!vx&&Object.values(n.svis??{}).some(x=>!(x as SviX).ag&&Object.values(x.standby??{}).some(g=>g.ip)));if((n as NetExt&{vrrpOn?:boolean}).vrrpOn||(anyVrrp&&(n as NetExt&{vrrpOn?:boolean}).vrrpOn!==false))L.push('router vrrp enable');}
 {const st=n.stp as {priority?:number;mode?:string}|undefined;const pv=Object.entries(n.stpVlan??{}).filter(([,p])=>p!==32768);if(st?.mode!=='none')L.push('spanning-tree');if(pv.length||st?.mode==='rapid-pvst')L.push('spanning-tree mode rpvst');if(st?.priority!==undefined&&st.priority!==32768)L.push(`spanning-tree priority ${Math.round(st.priority/4096)}`);
  const byP=new Map<number,number[]>();for(const [v,p] of pv)byP.set(p,[...(byP.get(p)??[]),+v]);for(const [p,vs] of byP)L.push(`spanning-tree vlan ${vs.sort((a,z)=>a-z).join(',')} priority ${Math.round(p/4096)}`);}
 for(const [v,nm] of Object.entries(n.vlans??{}).sort((a,z)=>+a[0]-+z[0]))L.push(`vlan ${v}`,`    name ${nm}`);if(!n.vlans?.['1'])L.splice(L.length-2*Object.keys(n.vlans??{}).length,0,'vlan 1');
 for(const [name,acl] of Object.entries(n.acls??{})){if(/^ZONE-|^NAT-ZONE$/.test(name))continue;const a=(x?:string,w?:string)=>!x||x==='any'?'any':x.startsWith('host ')?x.slice(5):`${x}/${mask2len(maskToWild(w&&isIp(w)?w:'0.0.0.0'))}`;
  L.push(`access-list ip ${name}`,...[...acl.rules].sort((x,z)=>x.seq-z.seq).map(r=>`    ${r.seq} ${r.action} ${r.proto&&r.proto!=='ip'?r.proto:'any'} ${a(r.src,r.srcWild)} ${acl.type==='standard'?'any':a(r.dst,r.dstWild)}${r.dport!==undefined?` eq ${r.dport}`:''}`));}
 {const lags=new Map<number,string[]>();for(const k of Object.keys(n.portChannels??{}))lags.set(+k,[]);for(const p of orderedPorts(d)){const g=n.ifaces?.[p]?.channelGroup;if(g)lags.set(g.id,[...(lags.get(g.id)??[]),p]);}
  for(const [id,ms] of [...lags].sort((a,z)=>a[0]-z[0])){const c0=(n.ifaces?.[ms[0]]??{channelGroup:{id,mode:'on'}}) as NonNullable<typeof n.ifaces>[string];const pf=d.portProfiles?.[ms[0]];L.push(`interface lag ${id}`,'    no shutdown');if(pf?.mode==='access')L.push(`    vlan access ${pf.vlan}`);else if(pf?.mode==='trunk'){if(c0.nativeVlan&&c0.nativeVlan!==1)L.push(`    vlan trunk native ${c0.nativeVlan}`);L.push(`    vlan trunk allowed ${compress(pf.allowed)}`);}if(c0.channelGroup!.mode!=='on')L.push(`    lacp mode ${c0.channelGroup!.mode}`);{const h=(n as {lagHash?:string}).lagHash;if(h)L.push(`    hash ${h==='src-dst-mac'?'l2-src-dst':h==='src-dst-ip-l4port'?'l4-src-dst':'l3-src-dst'}`);}if((c0 as {lacpRate?:string}).lacpRate==='fast')L.push('    lacp rate fast');}}
 for(const p of orderedPorts(d)){const c=n.ifaces?.[p];const pf=d.portProfiles?.[p];const off=d.disabled.includes(p);if(!c&&!pf&&!off)continue;L.push(`interface ${ifName(d,p)}`);if(c?.description)L.push(`    description ${c.description}`);L.push(off?'    shutdown':'    no shutdown');
  if(c?.routed){L.push('    routing');if(c.ip)L.push(`    ip address ${c.ip}/${mask2len(c.mask!)}`);}else if(pf?.mode==='access')L.push(`    vlan access ${pf.vlan}`);else if(pf?.mode==='trunk'){if(c?.nativeVlan&&c.nativeVlan!==1)L.push(`    vlan trunk native ${c.nativeVlan}`);L.push(`    vlan trunk allowed ${compress(pf.allowed)}`);}
  if(c?.aclIn)L.push(`    apply access-list ip ${c.aclIn} in`);
  {const x=c as (IfExt&{speed?:string;duplex?:string})|undefined;if(x?.speed&&x.speed!=='auto')L.push(`    speed ${({'10':'10-full','100':'100-full','1000':'1000-full','10000':'10g-full','25000':'25g-full','40000':'40g-full','100000':'100g-full'} as Record<string,string>)[x.speed]??x.speed}`);if(x?.mtu)L.push(`    mtu ${x.mtu}`);if(x?.fec)L.push(`    fec ${x.fec==='rs'?'cl91-rs':x.fec==='fc'?'cl74-fc':'off'}`);
   if(x?.lldp?.tx===false)L.push('    no lldp transmit');if(x?.lldp?.rx===false)L.push('    no lldp receive');if(x?.poe?.mode==='never')L.push('    no power-over-ethernet');else if(x?.poe)L.push('    power-over-ethernet allocate-by class');{const y=x as {portfast?:boolean;bpduguard?:boolean;rootguard?:boolean;loopProtect?:boolean;lldpMed?:boolean}|undefined;if(y?.portfast)L.push('    spanning-tree port-type admin-edge');if(y?.bpduguard)L.push('    spanning-tree bpdu-guard');if(y?.rootguard)L.push('    spanning-tree root-guard');if(y?.loopProtect)L.push('    loop-protect');}
   for(const k of ['broadcast','multicast','unicast'] as const)if(x?.storm?.[k]!==undefined)L.push(`    rate-limit ${k==='unicast'?'unknown-unicast':k} ${x.storm[k]} ${(x.storm as {unit?:string}).unit??'percent'}`);}
  if(c?.channelGroup)L.push(`    lag ${c.channelGroup.id}`);const ar=c?.ip?n.ospf?.networks.find(x=>x.net===c.ip||(isIp(x.wildcard)&&inSubnet(c.ip!,x.net,maskToWild(x.wildcard)))):undefined;if(ar)L.push(`    ip ospf ${n.ospf!.pid} area ${[24,16,8,0].map(sh=>Math.floor(ar.area/2**sh)%256).join('.')}`);}
 for(const [k,lb] of Object.entries(n.loopbacks??{}))if(lb.ip){L.push(`interface loopback ${k.replace(/\D/g,'')}`,`    ip address ${lb.ip}/${mask2len(lb.mask)}`);const ar=n.ospf?.networks.find(y=>y.net===lb.ip||(isIp(y.wildcard)&&inSubnet(lb.ip,y.net,maskToWild(y.wildcard))));if(ar)L.push(`    ip ospf ${n.ospf!.pid} area ${[24,16,8,0].map(sh=>Math.floor(ar.area/2**sh)%256).join('.')}`);}
 for(const [v,x] of Object.entries(n.svis??{}).sort((a,z)=>+a[0]-+z[0])){L.push(`interface vlan ${v}`);if(x.description)L.push(`    description ${x.description}`);if(x.ip)L.push(`    ip address ${x.ip}/${mask2len(x.mask!)}`);const F:string[]=[];{const sx=x as SviX;const legacy=!sx.ag&&!sx.vrrp?Object.values(x.standby??{}).find(g=>g.ip):undefined;
  if(sx.ag?.ip){F.push(`    active-gateway ip mac ${sx.ag.mac??agMac(v)}`,`    active-gateway ip ${sx.ag.ip}`);}
  for(const [g,r] of Object.entries(sx.vrrp??{}).sort((a2,z2)=>+a2[0]-+z2[0])){F.push(`    vrrp ${g} address-family ipv4`);if(r.address)F.push(`        address ${r.address} primary`);if(r.priority!==100)F.push(`        priority ${r.priority}`);if(!r.preempt)F.push('        no preempt');if(r.adv)F.push(`        timers advertise ${r.adv}`);if(r.version)F.push(`        version ${r.version}`);F.push(r.shutdown?'        shutdown':'        no shutdown');}
  if(legacy){if(vsxOf(n)){F.push(`    active-gateway ip mac ${agMac(v)}`,`    active-gateway ip ${legacy.ip}`);}else{F.push(`    vrrp ${v} address-family ipv4`,`        address ${legacy.ip} primary`,...((legacy.priority??100)!==100?[`        priority ${legacy.priority}`]:[]),...(legacy.preempt===false?['        no preempt']:[]),'        no shutdown');}}}for(const h of x.helper??n.helpers?.[`Vlan${v}`]??[])L.push(`    ip helper-address ${h}`);{const ax=x as {aclIn?:string};if(ax.aclIn)L.push(`    apply access-list ip ${ax.aclIn} in`);}const ar=x.ip?n.ospf?.networks.find(y=>y.net===x.ip||(isIp(y.wildcard)&&inSubnet(x.ip!,y.net,maskToWild(y.wildcard)))):undefined;if(ar)L.push(`    ip ospf ${n.ospf!.pid} area ${[24,16,8,0].map(sh=>Math.floor(ar.area/2**sh)%256).join('.')}`);if(x.shutdown)L.push('    shutdown');L.push(...F);}
 for(const r of n.routes??[])L.push(`ip route ${r.prefix}/${mask2len(r.mask)} ${r.nextHop}${r.ad?` distance ${r.ad}`:''}`);
 if(n.dhcpPools?.length){L.push('dhcp-server vrf default');for(const p of n.dhcpPools){const ex=new Set(p.excluded??[]);const hosts=2**(32-mask2len(p.mask));let lo='',hi='';for(let x=ip2n(p.network)+1;x<ip2n(p.network)+hosts-1;x++){const ip=n2ip(x);if(!ex.has(ip)){if(!lo)lo=ip;hi=ip;}}
  L.push(`    pool ${p.name}`,`        range ${lo} ${hi} prefix-len ${mask2len(p.mask)}`,...(p.gateway?[`        default-router ${p.gateway}`]:[]),...(p.dns?[`        dns-server ${p.dns}`]:[]),'        exit');}L.push('    authoritative','    enable');}
 if(n.bgp){L.push(`router bgp ${n.bgp.asn}`);if(n.bgp.routerId)L.push(`    bgp router-id ${n.bgp.routerId}`);for(const x of n.bgp.neighbors)L.push(`    neighbor ${x.ip} remote-as ${x.remoteAs}`);L.push('    address-family ipv4 unicast',...n.bgp.neighbors.map(x=>`        neighbor ${x.ip} activate`),...n.bgp.networks.map(x=>`        network ${x.prefix}/${mask2len(x.mask)}`),'    exit-address-family');}
 if(n.ospf){L.push(`router ospf ${n.ospf.pid}`);if(n.ospf.routerId)L.push(`    router-id ${n.ospf.routerId}`);for(const p of n.ospf.passive??[])L.push(p==='default'?'    passive-interface default':`    passive-interface ${ports(d).includes(p)?ifName(d,p):p.replace(/^Vlan/,'vlan')}`);if(n.ospf.defaultOriginate)L.push(`    default-information originate${n.ospf.defaultOriginate==='always'?' always':''}`);for(const a of [...new Set(n.ospf.networks.map(x=>x.area))])L.push(`    area ${[24,16,8,0].map(sh=>Math.floor(a/2**sh)%256).join('.')}`);}
 for(const v of (n as {httpsVrfs?:string[]}).httpsVrfs??['default'])L.push(`https-server vrf ${v}`);return L.join('\n');}
function arubaShow(b:Board,d:Device,line:string,rt?:NetRuntime):string|CliResult|undefined{const n=extOf(d);let m:RegExpMatchArray|null;
 const pipe=line.match(/^(.*?) \| (include|exclude|begin) (.+)$/);if(pipe){const r=arubaShow(b,d,pipe[1],rt);const txt=typeof r==='string'?r:r?.output;if(txt===undefined)return;const re=new RegExp(pipe[3],'i');const ls=txt.split('\n');return pipe[2]==='include'?ls.filter(x=>re.test(x)).join('\n'):pipe[2]==='exclude'?ls.filter(x=>!re.test(x)).join('\n'):ls.slice(Math.max(0,ls.findIndex(x=>re.test(x)))).join('\n');}
 if(line==='write memory'||line==='copy running-config startup-config'){const nb=patchDevice(b,d.id,{net:saveStartup(d,{startup:arubaRunning(d)})});return {board:nb,session:{mode:'exec',port:''},output:'Copying configuration: [Success]'};}
 if(line==='show power-over-ethernet'||line==='show power-over-ethernet brief'){const ps=poeSummary(b,d);if(!ps)return `PoE is not supported on ${hostLabel(d)}.`;const rows=orderedPorts(d).filter(p=>portMedium(d,p)!=='fiber').map(p=>{const st=portStat(b,d,p);const x=st.poe;const on=x?.status==='delivering';return `${ifName(d,p).padEnd(10)}${(d.disabled.includes(p)?'No':'Yes').padEnd(8)}${(on?'Delivering':'Searching').padEnd(12)}${'low'.padEnd(9)}${(x?.watts??0).toFixed(1).padStart(7)} W  ${(on&&x?.cls?`${x.cls}`:'-').padEnd(6)}${on?'802.3at':'-'}`;});
  return ['',`  Product model     : ${String(d.modelKey).toUpperCase()}`,`  Total Available Power      : ${ps.budget.toFixed(2)} W`,`  Total Power Drawn          : ${ps.used.toFixed(2)} W`,`  Total Power Reserved       : ${ps.used.toFixed(2)} W`,`  Total Remaining Power      : ${(ps.budget-ps.used).toFixed(2)} W`,'','  PoE Power Information','','Port      Admin   Status      Priority  Drawn       Class PD Type','--------- ------- ----------- -------- ----------- ----- -------',...rows].join('\n');}
 {const em=line.match(/^show environment(?: (fan|power-supply|temperature))?$/);if(em)return P.arubaEnv(b,d,(em[1]??'all') as 'all');}
 {const tm=line.match(/^show interface(?: (\S+))? transceiver(?: detail)?$/);if(tm){const p=tm[1]?resolveIf(d,tm[1]):undefined;if(tm[1]&&!p)return;return P.arubaTransceiver(b,d,x=>cliName(d,x),p);}}
 if(line==='show system resource-utilization'||line==='show events -s'||line==='show logging')return [...P.envSyslog(b,d).map(l=>`${new Date().toISOString().slice(0,19)} hpe-sysmond[811]: Event|${/FAN/.test(l)?'2515':'2501'}|LOG_${/-1-/.test(l)?'CRIT':'WARN'}|AMM|1/1|${l.replace(/^%[^:]+: /,'')}`)].join('\n')||'No events.';
 {const cm=line.match(/^show interface (\S+) cable-diagnostic$/)??line.match(/^diagnostic cable-diagnostic (\S+)$/);if(cm){const p=resolveIf(d,cm[1]);if(!p)return;const t=P.iosTdr(b,d,x=>cliName(d,x),p);return t;}}
 if(line==='show running-config')return arubaRunning(d);
 /* `show vrrp [brief]`: groups per VLAN interface, state elected across the peers (priority, then highest address) */
 if(/^show vrrp( brief| detail)?$/.test(line)){const rows=hsrpState(b,d,rt);const n0=extOf(d);
  const row=(r:typeof rows[number])=>{const x=(n0.svis?.[r.iface.replace(/^vlan\s*/i,'')]??{}) as SviX;const vr=x.vrrp?.[r.group];return {...r,vlan:r.iface.replace(/^vlan\s*/i,''),admin:vr?.shutdown?'Down':'Up',ver:vr?.version??3,adv:vr?.adv??1};};
  const R=rows.map(row);const st=(r:typeof R[number])=>r.admin==='Down'?'INIT':r.state==='Active'?'MASTER':r.state==='Standby'?'BACKUP':'INIT';
  if(!R.length)return ('No VRRP groups are configured.');
  if(/brief/.test(line))return ([' Interface    Group  Owner  State    Pri  Adv  Pre  Virtual IP Address',' ---------    -----  -----  -------  ---  ---  ---  ------------------',...R.map(r=>` vlan${String(r.vlan).padEnd(8)} ${String(r.group).padEnd(6)} N      ${st(r).padEnd(8)} ${String(r.priority).padEnd(4)} ${String(r.adv).padEnd(4)} ${r.preempt?'Y':'N'}    ${r.vip}`)].join('\n'));
  return (R.map(r=>[`VRRP is ${(n0 as NetExt&{vrrpOn?:boolean}).vrrpOn===false?'disabled':'enabled'}`,'',`Interface vlan${r.vlan} - Group ${r.group} - Address-Family IPv4`,`  State is ${st(r)}`,`  State duration ${Math.max(1,uptimeOf(d).m)} mins`,`  Virtual IP address is ${r.vip}`,`  Virtual MAC address is 00:00:5e:00:01:${(Number(r.group)%256).toString(16).padStart(2,'0')}`,`  Advertisement interval is ${r.adv*1000} msec`,`  Version ${r.ver}`,`  Preemption ${r.preempt?'Enabled':'Disabled'}`,`  Priority is ${r.priority}`,`  Master Router is ${r.active==='local'?`${hostLabel(d)} (local)`:r.active||'unknown'}`].join('\n')).join('\n\n'));}
 if((m=line.match(/^show running-config interface (.+)$/))){const want=m[1].replace(/\s+/g,'').toLowerCase();const txt=arubaRunning(d).split('\n');const i=txt.findIndex(x=>x.replace(/\s+/g,'').toLowerCase()===`interface${want}`);if(i<0)return '';const j=txt.findIndex((x,k)=>k>i&&!x.startsWith('    '));return txt.slice(i,j<0?undefined:j).join('\n');}
 if(line==='show startup-config')return n.startup??'No saved configuration';
 if(line==='show vlan'){const rows=[['1','DEFAULT_VLAN_1'],...Object.entries(n.vlans??{}).filter(([v])=>v!=='1')].sort((a,z)=>+a[0]-+z[0]);
  return ['','--------------------------------------------------------------------------------------------------','VLAN  Name                              Status  Reason          Type      Interfaces','--------------------------------------------------------------------------------------------------',...rows.map(([v,nm])=>{const ifs=orderedPorts(d).filter(p=>{const pf=d.portProfiles?.[p];return pf?pf.mode==='access'?pf.vlan===+v:pf.allowed.includes(+v):v==='1'&&!n.ifaces?.[p]?.routed;}).map(p=>ifName(d,p));return `${v.padEnd(6)}${nm.padEnd(34)}${(ifs.some(p=>portStat(b,d,resolveIf(d,p)!).state==='up')||n.svis?.[v]?'up':'down').padEnd(8)}${'ok'.padEnd(16)}${'static'.padEnd(10)}${compressIfs(ifs)}`;})].join('\n');}
 if(line==='show interface brief'){return ['--------------------------------------------------------------------------------------------------------','Port       Native  Mode   Type           Enabled Status  Reason                  Speed   Description','           VLAN                                                                  (Mb/s)','--------------------------------------------------------------------------------------------------------',...orderedPorts(d).map(p=>{const st=portStat(b,d,p);const pf=d.portProfiles?.[p];const c=n.ifaces?.[p];const off=d.disabled.includes(p);return `${ifName(d,p).padEnd(11)}${(c?.routed?'--':pf?.mode==='access'?String(pf.vlan):String(c?.nativeVlan??1)).padEnd(8)}${(c?.routed?'routed':pf?.mode==='trunk'?'trunk':'access').padEnd(7)}${xcvrType(d,p,'aruba').slice(0,14).padEnd(15)}${(off?'no':'yes').padEnd(8)}${(st.state==='up'?'up':'down').padEnd(8)}${(off?'Administratively down':st.state==='up'?'':'Waiting for link').padEnd(24)}${(st.state==='up'?String(st.speed):'--').padEnd(8)}${c?.description??'--'}`;})].join('\n');}
 if(line==='show ip interface brief'||line==='show ip interface brief all'){const rows:string[]=[];for(const [v,x] of Object.entries(n.svis??{}))rows.push(`vlan${v.padEnd(13)}${(x.ip?`${x.ip}/${mask2len(x.mask!)}`:'No Address').padEnd(20)}${x.shutdown?'down':'up'}`);for(const p of orderedPorts(d)){const c=n.ifaces?.[p];if(c?.ip)rows.push(`${ifName(d,p).padEnd(17)}${`${c.ip}/${mask2len(c.mask!)}`.padEnd(20)}${portStat(b,d,p).state==='up'&&!d.disabled.includes(p)?'up':'down'}`);}for(const [k,lb] of Object.entries(n.loopbacks??{}))if(lb.ip)rows.push(`loopback${k.replace(/\D/g,'').padEnd(9)}${`${lb.ip}/${mask2len(lb.mask)}`.padEnd(20)}up`);return ['','Interface        IP Address          Interface Status','                                    link/admin',...rows].join('\n');}
 if(line==='show ip route'){const rs=rt?rt.routes(b,d.id):[];return ['','Displaying ipv4 routes selected for forwarding','',"Origin Codes: C - connected, S - static, L - local","              R - RIP, B - BGP, O - OSPF, D - DHCP",'Type Codes:   E - External BGP, I - Internal BGP, V - VPN, EV - EVPN','              IA - OSPF internal area, E1 - OSPF external type 1','              E2 - OSPF external type 2','','VRF: default','','Prefix              Nexthop          Interface     VRF(egress)       Origin/   Distance/    Age','                                                                     Type      Metric','--------------------------------------------------------------------------------------------------------',...rs.map(r=>`${`${r.prefix}/${mask2len(r.mask)}`.padEnd(20)}${(r.nextHop??'-').padEnd(17)}${(r.iface?shortIfAruba(d,r.iface):'-').padEnd(14)}${'-'.padEnd(18)}${(r.code==='S*'?'S':r.code==='O'&&(r as {ia?:boolean}).ia?'O/IA':r.code).padEnd(10)}${`[${r.ad}/${r.metric}]`.padEnd(13)}${r.code==='C'||r.code==='L'?'-':'00h:12m:04s'}`),'',`Total Route Count : ${rs.length}`].join('\n');}
 if(line==='show ip ospf neighbors'||line==='show ip ospf neighbor'){const nb=rt?rt.ospfNeighbors(b,d.id):[];return [`VRF : default                          Process : ${n.ospf?.pid??1}`,'===================================================','',`Total Number of Neighbors : ${nb.length}`,'','Neighbor ID      Priority  State             Nbr Address       Interface','-------------------------------------------------------------------------',...nb.map(x=>`${x.routerId.padEnd(17)}${String(x.priority).padEnd(10)}${`${x.state}/${x.role}`.padEnd(18)}${x.neighbor.padEnd(18)}${shortIfAruba(d,x.iface)}`)].join('\n');}
 if(line==='show version'&&specFor(d))return showVersionLines({...d}).join('\n');
 if(line==='show system'&&specFor(d))return [...showPlatformLines({...d}),'',`Hostname                 : ${hostLabel(d)}`].join('\n');
 if(line==='show license')return showLicenseLines({...d}).join('\n');
 if(line==='show version')return showVersionLines(d).join('\n');
 if(line==='show system')return [`Hostname                 : ${hostLabel(d)}`,`System Description       : ${runningImage(d)?.version??'FL.10.13.1040'}`,`Product Name             : ${String(d.modelKey??d.reference)}`,`Chassis Serial Nbr       : SG${serialOf(d,'').slice(0,8)}`,`Base MAC Address         : ${fmtMac(portStat(b,d,ports(d)[0]).mac)}`,`Up Time                  : ${uptimeOf(d).text}`].join('\n');
 if(line==='show ssh server'||line==='show ssh server all-vrfs')return [`SSH server configuration on VRF default :`,'',`IP Version           : IPv4 and IPv6`,`SSH Version          : 2.0`,`TCP Port             : 22`,`Status               : ${n.services?.ssh?.enabled?'enabled':'disabled'}`].join('\n');
 if(line==='show ntp status')return [`NTP Status Information`,'',`NTP                   : ${n.services?.ntp?.servers?.length?'Enabled':'Disabled'}`,`NTP Authentication    : Disabled`,`NTP Server Connections: ${(n.services?.ntp?.servers??[]).join(', ')||'None'}`].join('\n');
 if(line==='show lacp aggregates'){const lags=[...new Set(Object.values(n.ifaces??{}).map(c=>c.channelGroup?.id).filter((x):x is number=>x!==undefined))];return lags.map(id=>[`Aggregate name   : lag${id}`,`Interfaces       : ${ports(d).filter(p=>n.ifaces?.[p]?.channelGroup?.id===id).map(p=>ifName(d,p)).join(' ')}`,`Heartbeat rate   : Slow`,`Aggregate mode   : Active`].join('\n')).join('\n\n')||'No LAG configured.';}
 if(line==='show mac-address-table'){const t=rt?rt.macTable(b,d.id):[];return [`MAC age-time            : 300 seconds`,`Number of MAC addresses : ${t.length}`,'','MAC Address          VLAN     Type                      Port','--------------------------------------------------------------',...t.map(e=>`${fmtMac(e.mac).padEnd(21)}${String(e.vlan).padEnd(9)}${'dynamic'.padEnd(26)}${shortIfAruba(d,e.port)}`)].join('\n');}
 if(line==='show arp'){const a=rt?rt.arp(b,d.id):[];return ['','IPv4 Address     MAC                Port         Physical Port                                      State      VRF','----------------------------------------------------------------------------------------------------------',...a.map(e=>`${e.ip.padEnd(17)}${fmtMac(e.mac).padEnd(19)}${e.iface.padEnd(13)}${''.padEnd(51)}reachable  default`),'',`Total Number Of ARP Entries Listed: ${a.length}.`].join('\n');}
 if(line==='show lldp neighbor-info'){return ['','LLDP Neighbor Information','=========================','',`Total Neighbor Entries          : ${b.cables.filter(c=>c.a.device===d.id||c.b.device===d.id).length}`,'','LOCAL-PORT  CHASSIS-ID         PORT-ID                SYS-NAME',...b.cables.filter(c=>c.a.device===d.id||c.b.device===d.id).map(c=>{const mine=c.a.device===d.id?c.a:c.b,peer=c.a.device===d.id?c.b:c.a;const pd=b.devices.find(x=>x.id===peer.device);return pd?`${ifName(d,mine.port).padEnd(12)}${fmtMac(portStat(b,pd,peer.port).mac).padEnd(19)}${cliName(pd,peer.port).padEnd(23)}${hostLabel(pd)}`:'';}).filter(Boolean)].join('\n');}
 if((m=line.match(/^ping (\S+)(?: repetitions (\d+))?(?: vrf \S+)?$/))){if(!rt)return '% network engine not loaded';const c=+(m[2]??5);const r=rt.ping(b,d.id,m[1],{count:c});const reps=((r as {replies?:Reply[]}).replies)??[];const good=reps.filter(x=>x.type==='echo-reply');
  return {board:b,session:{mode:'exec',port:''},events:r.events,output:[`PING ${m[1]} (${m[1]}) 100(128) bytes of data.`,...good.map((x,i)=>`108 bytes from ${m![1]}: icmp_seq=${i+1} ttl=${x.ttl??64} time=${(x.rtt??1).toFixed(3)} ms`),'',`--- ${m[1]} ping statistics ---`,`${c} packets transmitted, ${good.length} received, ${Math.round((c-good.length)/c*100)}% packet loss, time ${c*1000}ms`].join('\n')};}
 if((m=line.match(/^traceroute (\S+)/))){if(!rt)return '% network engine not loaded';const r=rt.traceroute(b,d.id,m[1]);return {board:b,session:{mode:'exec',port:''},events:r.events,output:[`traceroute to ${m[1]} (${m[1]}), 1 hops min, 30 hops max, 3 sec. timeout, 3 probes`,...hopsFrom(r.output,r.events,r).map((h,i)=>`  ${i+1}   ${h?`${h}  0.${400+i*80}ms  0.${380+i*80}ms  0.${370+i*80}ms`:'*  *  *'}`)].join('\n')};}
 if((m=line.match(/^show interface (\S+)$/))){const p=resolveIf(d,m[1]);if(!p)return;const st=portStat(b,d,p);const off=d.disabled.includes(p);return [`Interface ${ifName(d,p)} is ${off?'down':st.state==='up'?'up':'down'}`,` Admin state is ${off?'down':'up'}`,` Link state: ${st.state==='up'?'up':'down'} for ${st.state==='up'?'12 minutes':'0 seconds'}`,` Description: ${n.ifaces?.[p]?.description??''}`,` Hardware: Ethernet, MAC Address: ${fmtMac(st.mac)}`,` MTU 1500`,` Type 1GbT`,` Full-duplex`,` Speed ${st.state==='up'?st.speed:0} Mb/s`].join('\n');}
 return undefined;}
const compressIfs=(ifs:string[])=>ifs.join(', ').slice(0,60);
const shortIfAruba=(d:Device,n:string)=>{const p=resolveIf(d,n);return p?cliName(d,p):n.replace(/^Vlan/,'vlan');};

type VrrpG={address?:string;priority:number;preempt:boolean;shutdown:boolean;adv?:number;version?:number};
type SviX={ag?:{ip:string;mac?:string};vrrp?:Record<string,VrrpG>;standby?:Record<string,{ip?:string;priority?:number;preempt?:boolean;proto?:'hsrp'|'vrrp'}>};
type Vsx={isl?:number;role?:'primary'|'secondary';keepalive?:{peer:string;source:string};systemMac?:string;sync?:boolean};
const vsxOf=(n:NetExt)=>(n as NetExt&{vsx?:Vsx}).vsx;
const agMac=(v:string|number)=>`00:00:5e:00:01:${(Number(v)%256).toString(16).padStart(2,'0')}`;
/** A gateway modelled as `svis[].standby` (planner / import / engine apply) becomes the AOS-CX VRRP objects it stands for — same
    VIP, priority and preempt, group up and `router vrrp enable` — before a CLI edit, so editing a group changes it in place. */
function seedVrrp(n:NetExt){let any=false;for(const x of Object.values(n.svis??{}) as SviX[]){if(x.ag)continue;for(const [g,sb] of Object.entries(x.standby??{})){if(g==='ag'||(sb.proto&&sb.proto!=='vrrp')||x.vrrp?.[g])continue;
  (x.vrrp??={})[g]={...(sb.ip?{address:sb.ip}:{}),priority:sb.priority??100,preempt:sb.preempt??true,shutdown:false};any=true;}}
 if(any&&(n as NetExt&{vrrpOn?:boolean}).vrrpOn===undefined)(n as NetExt&{vrrpOn?:boolean}).vrrpOn=true;}
/** First-hop redundancy the engine runs, derived from the AOS-CX objects:
    VRRP groups (need `router vrrp enable` and `no shutdown`) keep their priority/preempt;
    active-gateway answers for the VIP — with VSX both peers are active (primary carries the higher priority), standalone it is the owner. */
function deriveFhrp(n:NetExt){const vx=vsxOf(n);const on=(n as NetExt&{vrrpOn?:boolean}).vrrpOn===true;
 for(const x of Object.values(n.svis??{}) as SviX[]){if(!x.vrrp&&!x.ag)continue;const sb:NonNullable<SviX['standby']>={};
  for(const [g,r] of Object.entries(x.vrrp??{}))if(on&&!r.shutdown&&r.address)sb[g]={ip:r.address,priority:r.priority,preempt:r.preempt,proto:'vrrp'};
  if(x.ag?.ip)sb.ag={ip:x.ag.ip,priority:vx?.role==='secondary'?100:110,preempt:true,proto:'vrrp'};
  if(Object.keys(sb).length)x.standby=sb;else delete x.standby;}}
/** image version in a boot bank: primary = what runs (unless secondary was booted), secondary = previous release */
function arubaImg(d:Device,bank:'primary'|'secondary'):string{return cxBoot(d,bank).image?.version??'';}
