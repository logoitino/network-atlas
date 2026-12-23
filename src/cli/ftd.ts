/* Cisco Secure Firewall Threat Defense (FTD, e.g. Firepower 1140): the `>` CLISH shell and the ASA-style
   diagnostic CLI (`system support diagnostic-cli` → firepower>/firepower#). FTD is normally managed by FMC/FDM;
   in the lab the diagnostic CLI also accepts IOS-style configuration (it runs the shared IOS engine), and
   UI command batches (initialCli) land there. */
import {ports,type Board,type Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import {extOf,cloneNet,patchDevice,isIp,isMask,mask2len,hostLabel,cliName,resolveIf,type NetExt} from './common.ts';
import {specFor,showVersionLines,showLicenseLines} from '../specs/index.ts';
import {complete} from './complete.ts';
import type {CliSession,CliResult} from './ios.ts';
import {poolSpan} from '../net/dhcpPool.ts';

type FtdX=NetExt&{ftdMgmt?:{mode:'manual'|'dhcp';ip?:string;mask?:string;gw?:string};ftdSshAcl?:string[];ftdHttpsAcl?:string[]};
const nameif=(n:NetExt,key:string)=>{const [p,s]=key.split('.');const c=n.ifaces?.[p];const x=(s?c?.sub?.[s]:c) as {nat?:string;description?:string}|undefined;return x?.nat==='outside'?'outside':x?.nat==='inside'&&!s?'inside':(x?.description??(s?`vlan${s}`:`if${p.replace(/\D/g,'')}`)).toLowerCase().replace(/[^a-z0-9_-]/g,'-');};
const secLevel=(nm:string)=>nm==='outside'?0:nm==='inside'?100:50;
const wild2mask=(w?:string)=>w?w.split('.').map(x=>String(255-Number(x))).join('.'):'255.255.255.255';
/** ASA-style running configuration rendered from NetConfig. */
export function ftdRunning(d:Device):string{const n=extOf(d) as FtdX;const L=[': Saved',':',`: Serial Number: ${String(d.id).toUpperCase().slice(0,11)}`,`: Hardware:   ${specFor(d)?.model??'FPR-1140'}, 8192 MB RAM, CPU Atom C3000 series 2200 MHz, 1 CPU (8 cores)`,':','NGFW Version 7.4.2 ','!',`hostname ${hostLabel(d)}`,'enable password ***** encrypted','strong-encryption-disable','no asp load-balance per-packet auto','names','no mac-address auto','!'];
 const keys:string[]=[];
 for(const p of ports(d)){const c=n.ifaces?.[p];const nm=cliName(d,p);L.push(`interface ${nm}`);if(c?.ip){const ni=nameif(n,p);keys.push(p);L.push(` nameif ${ni}`,` security-level ${secLevel(ni)}`,` ip address ${c.ip} ${c.mask}`);}else L.push(' no nameif',' no security-level',' no ip address');if(d.disabled.includes(p))L.push(' shutdown');L.push('!');
  for(const [k,s] of Object.entries(c?.sub??{})){const ni=nameif(n,`${p}.${k}`);keys.push(`${p}.${k}`);L.push(`interface ${nm}.${k}`,` vlan ${s.vlan}`,` nameif ${ni}`,` security-level ${secLevel(ni)}`,...(s.ip?[` ip address ${s.ip} ${s.mask}`]:[]),'!');}}
 L.push('interface Management1/1',' management-only',' nameif diagnostic',' security-level 0',' no ip address','!','ftp mode passive','ngips conn-match vlan-id','no object-group-search access-control');
 const ifOf=(ip:string)=>keys.find(k=>{const [p,s]=k.split('.');const c=n.ifaces?.[p];const x=s?c?.sub?.[s]:c;return x?.ip&&x.mask&&ip.split('.').every((o,i)=>(Number(o)&Number(x.mask!.split('.')[i]))===(Number(x.ip!.split('.')[i])&Number(x.mask!.split('.')[i])));});
 for(const [name,acl] of Object.entries(n.acls??{})){if(/^ZONE-|^NAT-ZONE$/.test(name))continue;for(const r of acl.rules){const a=(x?:string,w?:string)=>!x||x==='any'?'any':x.startsWith('host ')?x:`${x} ${wild2mask(w)}`;L.push(acl.type==='standard'?`access-list ${name} standard ${r.action} ${a(r.src,r.srcWild)}`:`access-list ${name} extended ${r.action} ${r.proto??'ip'} ${a(r.src,r.srcWild)} ${a(r.dst,r.dstWild)}${r.dport?` eq ${r.dport}`:''}`);}}
 if(n.nat?.overload){const out=nameif(n,resolveIf(d,n.nat.overload.iface)??n.nat.overload.iface);L.push('object network obj-any',' subnet 0.0.0.0 0.0.0.0',`nat (any,${out}) source dynamic obj-any interface`);}
 for(const st of n.nat?.static??[])L.push(`object network obj-${st.inside}`,` host ${st.inside}`,` nat (inside,outside) static ${st.outside}`);
 for(const k of keys){const [p,s]=k.split('.');const c=n.ifaces?.[p];const x=(s?c?.sub?.[s]:c) as {aclIn?:string;aclOut?:string}|undefined;if(x?.aclIn)L.push(`access-group ${x.aclIn} in interface ${nameif(n,k)}`);if(x?.aclOut)L.push(`access-group ${x.aclOut} out interface ${nameif(n,k)}`);}
 for(const r of n.routes??[]){const k=ifOf(r.nextHop);L.push(`route ${k?nameif(n,k):'outside'} ${r.prefix} ${r.mask} ${r.nextHop} ${r.ad??1}`);}
 for(const p of n.dhcpPools??[]){const k=p.gateway?ifOf(p.gateway):undefined;const sp=poolSpan(p,{skip:[p.gateway,...(k?[((k.includes('.')?n.ifaces?.[k.split('.')[0]]?.sub?.[k.split('.')[1]]:n.ifaces?.[k]) as {ip?:string}|undefined)?.ip]:[])]}); /* the range the engine leases (exclusions, B6-1), not a fixed .100-.200, and never the interface's own address (checker round 1) */if(k&&sp)L.push(`dhcpd address ${sp.first}-${sp.last} ${nameif(n,k)}`,...(p.dns?[`dhcpd dns ${p.dns} interface ${nameif(n,k)}`]:[]),`dhcpd enable ${nameif(n,k)}`);}
 {const sv=n.services??{};for(const h of sv.syslog?.hosts??[]){const k=ifOf(h);L.push(`logging host ${k?nameif(n,k):'inside'} ${h}`);}for(const x of sv.ntp?.servers??[])L.push(`ntp server ${x}`);for(const c of sv.snmp?.communities??[])L.push(`snmp-server community ***** ${c.mode}`.replace(' ro','').replace(' rw',''),`snmp-server host-group inside any community ${c.name}`);for(const u of n.users??[])L.push(`username ${u.name} password ***** pbkdf2 privilege ${u.privilege}`);if(sv.ssh?.enabled)L.push('ssh 0.0.0.0 0.0.0.0 inside','ssh version 2');}
 L.push('timeout xlate 3:00:00','timeout conn 1:00:00','user-identity default-domain LOCAL','no snmp-server location','no snmp-server contact','crypto ca trustpool policy','telnet timeout 5','ssh stricthostkeycheck','ssh timeout 5','console timeout 0',`: end`);
 return L.join('\n');}
export const ftdPrompt=(d:Device,s:CliSession)=>(s as {ftdExpert?:boolean}).ftdExpert?`admin@${hostLabel(d).toLowerCase()}:~$`:s.ftd==='clish'?'>':'';
export function runFtdClish(b:Board,d:Device,session:CliSession,raw:string,rt:NetRuntime|undefined,ios:(b:Board,d:Device,s:CliSession,raw:string,rt?:NetRuntime)=>CliResult):CliResult{
 const line=raw.trim().replace(/\s+/g,' ');const s:CliSession={...session,history:line?[...(session.history??[]),line].slice(-50):session.history};
 const out=(output:string,board=b,next:Partial<CliSession>={},extra:Partial<CliResult>={}):CliResult=>({board,session:{...s,...next},output,...extra});
 if(!line)return out('');const n=extOf(d) as FtdX;let m:RegExpMatchArray|null;
 const viaIos=(cmd:string)=>{const r=ios(b,d,{mode:'exec',port:''},cmd,rt);return out(r.output,r.board,{},r.events?{events:r.events}:{});};
 if((s as {ftdExpert?:boolean}).ftdExpert){
  if(/^(exit|logout)$/i.test(line))return out('logout',b,{ftdExpert:false} as never);
  if(line==='whoami')return out('admin');
  if(line==='pwd')return out('/home/admin');
  if(line==='uname -a')return out(`Linux ${hostLabel(d).toLowerCase()} 5.10.205-ftd #1 SMP x86_64 Cisco Firepower Threat Defense GNU/Linux`);
  if(line==='uptime')return out(` ${new Date().toTimeString().slice(0,8)} up 14 days, 2:11, 1 user, load average: 0.22, 0.19, 0.16`);
  if(/^ip (-br )?(a|addr|address)( show)?$/.test(line)){const g=n.ftdMgmt;return out(['1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN','    inet 127.0.0.1/8 scope host lo',`2: br1: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 state UP`,`    inet ${g?.ip??'192.168.45.45'}/${mask2len(g?.mask??'255.255.255.0')} scope global br1`].join('\n'));}
  if(/^ip (r|route)( show)?$/.test(line)){const g=n.ftdMgmt;return out(`default via ${g?.gw??'192.168.45.1'} dev br1\n192.168.45.0/24 dev br1 proto kernel scope link`);}
  if(line==='df -h')return out('Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda1        42G   14G   26G  35% /\n/dev/sda2        64G   18G   43G  30% /ngfw');
  if(line==='free -m'||line==='free -h')return out('              total        used        free      shared  buff/cache   available\nMem:           8192        3410        2612         144        2170        4480');
  if(line==='snort -V'||line==='snort --version')return out('   ,,_     -*> Snort++ <*-\n  o"  )~   Version 3.1.72.0-104 (Cisco Secure Firewall Threat Defense)\n   \'\'\'\'    By Martin Roesch & The Snort Team');
  if(line==='pmtool status')return out('sftunnel (normal) - Running\nsfwmanager (normal) - Running\nSnort3 (normal) - Running\nlina (normal) - Running');
  if((m=line.match(/^ping (?:-c \d+ )?(\S+)$/)))return viaIos(`ping ${m[1]}`);
  if(line==='help'||line==='?')return out('FTD Expert Linux shell: uname -a | uptime | ip a | ip route | df -h | free -m | snort -V | pmtool status | ping <host> | exit');
  return out(`-bash: ${line.split(' ')[0]}: command not found`);
 }
 if(line==='expert')return out('',b,{ftdExpert:true} as never);
 if(line==='help'||line==='?')return out(['  configure          Change to Configuration mode (network, ssh-access-list, https-access-list, disable-ssh-access, disable-https-access)','  exit               Exit this CLI session','  expert             Invoke a shell','  ping               Ping a host to check reachability','  show               Display system information. Enter show ? for options','  system             Control system operation (e.g. system support diagnostic-cli)','  traceroute         Trace route to a host'].join('\n'));
 if(/\?$/.test(line)){
  const ql=raw.trimStart().slice(0,-1);
  if(/^ping\s*$/i.test(ql)||/^traceroute\s*$/i.test(ql))return out('  <hostname|ip>      Target IPv4/IPv6 address or hostname');
  const r=complete('ftd','exec',ql,d,s);
  const ws=[...new Set(r.candidates)].sort();
  return out(ws.length?ws.map(w=>`  ${w}`).join('\n'):'Syntax error: Illegal parameter');
 }
 if(line==='system support diagnostic-cli')return out("Attaching to Diagnostic CLI ... Click 'Ctrl+a then d' to detach.\nType help or '?' for a list of available commands.\n",b,{ftd:'diag',mode:'user',port:''});
 if(line==='show version')return out(specFor(d)?showVersionLines({...d}).join('\n'):`Cisco Firepower Threat Defense ${String(d.modelKey)} Version 7.4.2`);
 if(line==='show license summary'||line==='show license all')return out(showLicenseLines({...d}).join('\n'));
 if(line==='show running-config'||line==='show run')return out(ftdRunning(d));
 if(line==='show interface ip brief')return viaIos('show ip interface brief');
 if(line==='show ipv6 interface brief')return viaIos('show ipv6 interface brief');
 if(line==='show interface detail'||line==='show interface')return viaIos('show interfaces');
 if(line==='show arp')return viaIos('show ip arp');
 if(line==='show route')return out(ftdRoute(b,d,rt));
 if(line==='show cpu'||line==='show cpu usage')return out('CPU utilization for 5 seconds = 4%; 1 minute: 5%; 5 minutes: 4%');
 if(line==='show memory')return out(['Free memory:        4928114688 bytes (57%)','Used memory:        3661819904 bytes (43%)','-------------     ------------------','Total memory:       8589934592 bytes (100%)'].join('\n'));
 if(line==='show disk'||line==='show disk-manager')return out(['Filesystem      Size  Used Avail Use% Mounted on','/dev/sda1        42G   14G   26G  35% /','/dev/sda2        64G   18G   43G  30% /ngfw/var'].join('\n'));
 if(line==='show ntp'){const svs=n.services?.ntp?.servers??[];return out(['NTP Server            : '+(svs.join(', ')||'time.cisco.com'),'Status                : Being Used',`Clock Synchronized    : ${svs.length?'Yes (Stratum 3)':'Local Clock'}`].join('\n'));}
 if(line==='show time'||line==='show clock')return out(`UTC - ${new Date().toUTCString()}`);
 if(line==='show processes')return out(['  PID STAT COMMAND','    1 S    /sbin/init',' 1842 S    /ngfw/usr/local/sf/bin/sftunnel',' 2110 S    /ngfw/usr/local/sf/bin/lina -p',' 2498 S    /ngfw/usr/local/sf/bin/snort -Q --daq nfq'].join('\n'));
 if(line==='show failover'){const ha=n.ha;return out(ha?`Failover On\nFailover unit ${ha.priority>=150?'Primary':'Secondary'}\nFailover LAN Interface: ha-link\n        This host: Primary - Active\n        Other host: Secondary - Standby Ready`:'Failover Off');}
 if(line==='show access-control-config'){const rules=Object.entries(n.acls??{}).filter(([k])=>!/^ZONE-|^NAT-ZONE$/.test(k));return out(['===================[ ACP: Default-Access-Policy ]===================','Default Action        : Block all traffic',...rules.flatMap(([nm,ac])=>ac.rules.map((r,i)=>`Rule ${i+1} (${nm}): Action=${r.action.toUpperCase()} Proto=${r.proto??'any'} Src=${r.src??'any'} Dst=${r.dst??'any'}${r.dport?` Port=${r.dport}`:''}`))].join('\n'));}
 if(/^show vpn-sessiondb(?: (summary|l2l|anyconnect))?$/i.test(line)){const ipsec=n.vpn?.ipsec??[];return out(['---------------------------------------------------------------------------','VPN Session Summary','---------------------------------------------------------------------------',`Active : Cumulative : Peak Concur : Inactive :VLAN Mapping : License`,`   ${String(ipsec.length).padStart(2)}  :         ${String(ipsec.length).padStart(2)} :          ${String(ipsec.length).padStart(2)} :        0 :           0 : 250`,...ipsec.map(t=>`  IKEv2 IPsec L2L Peer ${t.peer} (${t.name})`)].join('\n'));}
 if(line==='show blocks')return out('  SIZE    MAX    LOW    CNT\n     0   2700   2698   2700\n     4    200    199    200\n    80   1000    995   1000\n  1550   8464   8420   8464');
 if(line==='show asp drop')return out('Frame drop:\n  No route to host (no-route)                                     0\n  Flow is denied by configured rule (acl-drop)                    0\n\nLast clearing: Never');
 if(line==='show audit')return out(`${new Date().toISOString().slice(0,19)}Z admin@console: session opened (CLISH)`);
 if((m=line.match(/^traceroute (?:system )?(\S+)$/)))return viaIos(`traceroute ${m[1]}`);
 if(line==='show nat'){const ov=n.nat?.overload;const st=n.nat?.static??[];return out([...(st.length?['','Auto NAT Policies (Section 2)',...st.map((x,i)=>`${i+1} (inside) to (outside) source static obj-${x.inside} ${x.outside}\n    translate_hits = 0, untranslate_hits = 0`)]:[]),...(ov?['','Manual NAT Policies (Section 1)',`1 (any) to (${nameif(n,resolveIf(d,ov.iface)??ov.iface)}) source dynamic obj-any interface`,`    translate_hits = ${(rt as unknown as {natTranslations?:(b:Board,id:string)=>unknown[]})?.natTranslations?.(b,d.id)?.length??0}, untranslate_hits = 0`]:[])].join('\n')||'No NAT policies configured.');}
 if(line==='show conn'||line==='show conn count'||line==='show conn detail'){/* connections the data plane holds: the engine's stateful sessions through this firewall */
  const ss=((rt as unknown as {fwSessions?:(id:string)=>{proto:string;src:string;dst:string;sport?:number;dport?:number;ingress:string;t:number}[]})?.fwSessions?.(d.id))??[];const zone=(port:string)=>{const z=(n as {zones?:Record<string,string[]>}).zones;for(const [k,v] of Object.entries(z??{}))if(v.includes(port))return k;return /^(Cu1|Fo1)$/.test(port)?'outside':'inside';};
  const head=`${ss.length} in use, ${Math.max(ss.length,(n as {connPeak?:number}).connPeak??ss.length)} most used`;if(line==='show conn count')return out(head);
  const idle=(t:number)=>{const s0=Math.max(0,Math.round((Date.now()-t)/1000));return `${Math.floor(s0/3600)}:${String(Math.floor(s0%3600/60)).padStart(2,'0')}:${String(s0%60).padStart(2,'0')}`;};
  return out([head,'Inspect Snort:','        preserve-connection: 0 enabled, 0 in effect, 0 most enabled, 0 most in effect','',...ss.map(x=>{const pr=x.proto.toUpperCase();const zi=zone(x.ingress),zo=zi==='outside'?'inside':'outside';
   return pr==='ICMP'?`ICMP ${zo}  ${x.dst}:0 ${zi}  ${x.src}:${x.sport??1}, idle ${idle(x.t)}, bytes 448, flags `:`${pr} ${zo}  ${x.dst}:${x.dport??0} ${zi}  ${x.src}:${x.sport??0}, idle ${idle(x.t)}, bytes ${(x.sport??1)%9000+512}, flags ${pr==='TCP'?'UIO N1':'- N1'}`;})].join('\n'));}
 if(line==='show xlate'){const t=((rt as unknown as {natTranslations?:(b:Board,id:string)=>{proto:string;insideGlobal:string;insideLocal:string;outsideGlobal:string}[]})?.natTranslations?.(b,d.id))??[];return out([`${t.length} in use, ${t.length} most used`,'Flags: D - DNS, e - extended, I - identity, i - dynamic, r - portmap,','       s - static, T - twice, N - net-to-net',...t.map(x=>`${x.proto.toUpperCase()} PAT from inside:${x.insideLocal} to outside:${x.insideGlobal} flags ri idle 0:00:01 timeout 0:00:30`)].join('\n'));}
 if((m=line.match(/^ping (?:system )?(\S+)$/)))return viaIos(`ping ${m[1]}`);
 if((m=line.match(/^configure network ipv4 manual (\S+) (\S+) (\S+)$/))){if(!isIp(m[1])||!isMask(m[2])||!isIp(m[3]))return out('Syntax error: Illegal parameter');const nn=cloneNet(d) as FtdX;nn.ftdMgmt={mode:'manual',ip:m[1],mask:m[2],gw:m[3]};nn.mgmt={...(nn.mgmt??{}),ip:m[1],mask:m[2],gateway:m[3]}; /* the Management interface is the lab's management port (Mgmt0, its own VRF): the engine answers there and the ssh-access-list judges it */return out('Setting IPv4 network configuration.\nNetwork settings changed.\n',patchDevice(b,d.id,{net:nn}));}
 if(line==='configure network ipv4 dhcp'){const nn=cloneNet(d) as FtdX;nn.ftdMgmt={mode:'dhcp'};if(nn.mgmt){const {ip:_i,mask:_m,gateway:_g,...rest}=nn.mgmt;void _i;void _m;void _g;nn.mgmt=rest;} /* the lab's management port takes no DHCP lease: no address there */return out('Setting IPv4 network configuration.\nNetwork settings changed.\n',patchDevice(b,d.id,{net:nn}));}
 if(line==='show network'){const g=n.ftdMgmt;return out(['===============[ System Information ]===============',`Hostname                  : ${hostLabel(d)}`,`Management port           : 8305`,`IPv4 Default route`,`  Gateway                 : ${g?.gw??'192.168.45.1'}`,'','======================[ management0 ]======================','State                     : Enabled','Link                      : Up','Channels                  : Management & Events',`MTU                       : 1500`,'----------------------[ IPv4 ]----------------------',`Configuration             : ${g?.mode==='manual'?'Manual':'DHCP'}`,`Address                   : ${g?.ip??'192.168.45.45'}`,`Netmask                   : ${g?.mask??'255.255.255.0'}`].join('\n'));}
 if((m=line.match(/^configure (ssh|https)-access-list (\S+)$/))){
  /* secondary summary citing Cisco TechNote 222872 (https://www.cisco.com/c/en/us/support/docs/security/secure-firewall-threat-defense/222872-configure-management-access-for-ssh-and.html):
     CLISH `configure ssh-access-list <cidr>[,<cidr>...]` applies to the Management Interface and overwrites the entire current list. */
  const entries=m[2].split(',').map(x=>x.trim()).filter(Boolean);
  const validCidr=(c:string)=>{if(c==='::/0')return true;const [ip,len]=c.split('/');const n=Number(len);return isIp(ip)&&len!==undefined&&Number.isInteger(n)&&n>=0&&n<=32;};
  if(!entries.length||!entries.every(validCidr))return out('Syntax error: Illegal parameter');
  const nn=cloneNet(d) as FtdX;
  if(m[1]==='ssh'){nn.ftdSshAcl=entries;nn.services={...(nn.services??{}),ssh:{enabled:true,version:2}};}
  else{nn.ftdHttpsAcl=entries;nn.services={...(nn.services??{}),http:{...(nn.services?.http??{enabled:false}),https:true}};}
  return out(`The ${m[1]} access list was changed successfully.`,patchDevice(b,d.id,{net:nn}));
 }
 if(line==='configure disable-ssh-access'){const nn=cloneNet(d) as FtdX;nn.ftdSshAcl=[];nn.services={...(nn.services??{}),ssh:{enabled:false,version:2}};return out('SSH access disabled.',patchDevice(b,d.id,{net:nn}));}
 if(line==='configure disable-https-access'){const nn=cloneNet(d) as FtdX;nn.ftdHttpsAcl=[];nn.services={...(nn.services??{}),http:{...(nn.services?.http??{enabled:false}),https:false}};return out('HTTPS access disabled.',patchDevice(b,d.id,{net:nn}));}
 if(line==='show ssh-access-list'||line==='show https-access-list'){
  const proto=line==='show ssh-access-list'?'ssh':'https';
  const lst=proto==='ssh'?n.ftdSshAcl:n.ftdHttpsAcl;
  const rows=lst===undefined?['anywhere']:lst.length?lst.map(c=>c==='0.0.0.0/0'?'anywhere':c):[];
  return out(rows.length?rows.map(c=>`ACCEPT     tcp  --  ${c.padEnd(20)}  anywhere             state NEW tcp dpt:${proto}`).join('\n'):`No ${proto} access list entries (access disabled).`);
 }
 if(line==='configure manager show'||line==='show managers')return out('No managers configured. (Lab: configure this FTD from the Config tab or the diagnostic CLI.)');
 if(/^(exit|logout)$/.test(line))return out('');
 if(/^(enable|conf t|configure terminal|interface |hostname |show ip )/.test(line))return out(`Syntax error: Illegal parameter\nTip: FTD's \`>\` prompt is the Threat Defense CLI. For ASA-style commands use \`system support diagnostic-cli\` (then \`enable\`); configuration is normally pushed by FMC/FDM (Config tab).`);
 return out('Syntax error: Illegal parameter');
}
function ftdRoute(b:Board,d:Device,rt?:NetRuntime):string{const rs=rt?rt.routes(b,d.id):[];const n=extOf(d);const nmOf=(iface?:string)=>{if(!iface)return '';const key=resolveIf(d,iface.split('.')[0]);if(!key)return iface;const sub=iface.split('.')[1];return nameif(n,sub?`${key}.${sub}`:key);};
 const def=rs.find(r=>r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0');
 return ['','Codes: L - local, C - connected, S - static, R - RIP, M - mobile, B - BGP','       D - EIGRP, EX - EIGRP external, O - OSPF, IA - OSPF inter area','       * - candidate default, U - per-user static route, o - ODR','',def?`Gateway of last resort is ${def.nextHop} to network 0.0.0.0`:'Gateway of last resort is not set','',
  ...rs.map(r=>r.code==='C'||r.code==='L'?`${r.code.padEnd(8)} ${r.prefix} ${r.mask} is directly connected, ${nmOf(r.iface)}`:`${(r.code==='S*'?'S*':r.code).padEnd(8)} ${r.prefix} ${r.mask} [${r.ad}/${r.metric}] via ${r.nextHop}, ${nmOf(r.iface)}`)].join('\n');}
void mask2len;
