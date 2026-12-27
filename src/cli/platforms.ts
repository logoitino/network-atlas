/* Authentic real-world vendor CLIs for specialized network engineering appliances:
   - F5 BIG-IP r2800 (TMOS / tmsh CLI: L4–L7 virtual servers, pools, active health monitors, SNAT automap, self-IPs, routes)
   - Cisco SNS-3615 Identity Services Engine (ADE-OS / ISE 3.3 CLI: 802.1X RADIUS clients/users, MAB endpoints, TACACS+)
   - Cradlepoint E3000-C18B (NetCloud OS CLI: primary WAN + 5G Sub-6/LTE cellular failover, RSRP/RSRQ/SINR modem telemetry)
   - MikroTik CCR2004-16G-2S+ (RouterOS v7 CLI: hierarchical /ip, /interface, /routing ospf|bgp|isis, /export) */
import {ports,type Board,type Device} from '../board.ts';
import type {NetRuntime,LoadBalancer} from '../net/types.ts';
import {cliName,cloneNet,extOf,hostLabel,isIp,isMask,linkUp,mask2len,netOf,parseCidr,patchDevice,resolveIf,serialOf,uptimeOf} from './common.ts';
import {fmtMac,macFor,portStat} from '../portTelemetry.ts';
import {runningImage} from './firmware.ts';
import {neighbors} from './show.ts';
import type {CliResult,CliSession} from './ios.ts';

const pushHist=(s:CliSession,raw:string):CliSession=>({...s,history:[...(s.history??[]),raw].slice(-80)});
const pingFmt=(b:Board,d:Device,dst:string,rt?:NetRuntime,cnt=4):CliResult=>{
 if(!rt)return {board:b,session:{mode:'exec',port:'',history:[]},output:`PING ${dst}: 56 data bytes (engine offline)`};
 const ip=isIp(dst)?dst:rt.resolve(b,dst);
 if(!ip)return {board:b,session:{mode:'exec',port:'',history:[]},output:`ping: ${dst}: Name or service not known`};
 const r=rt.ping(b,d.id,ip,{count:cnt});
 const rx=(r.replies??[]).filter(x=>x.type==='echo-reply').length;
 const lines=[`PING ${ip} (${ip}) 56(84) bytes of data.`,...(r.replies??[]).map((x,i)=>x.type==='echo-reply'?`64 bytes from ${x.from}: icmp_seq=${i+1} ttl=${x.ttl??64} time=${(x.rtt??0.8).toFixed(2)} ms`:`Request timeout for icmp_seq ${i+1}`),`--- ${ip} ping statistics ---`,`${cnt} packets transmitted, ${rx} received, ${Math.round((cnt-rx)/cnt*100)}% packet loss`];
 return {board:b,session:{mode:'exec',port:'',history:[]},output:lines.join('\n'),events:r.events};
};
const traceFmt=(b:Board,d:Device,dst:string,rt?:NetRuntime):CliResult=>{
 if(!rt)return {board:b,session:{mode:'exec',port:'',history:[]},output:`traceroute to ${dst}`};
 const ip=isIp(dst)?dst:rt.resolve(b,dst);
 if(!ip)return {board:b,session:{mode:'exec',port:'',history:[]},output:`traceroute: unknown host ${dst}`};
 const r=rt.traceroute(b,d.id,ip);
 return {board:b,session:{mode:'exec',port:'',history:[]},output:[`traceroute to ${ip} (${ip}), 30 hops max`,...(r.hops??[]).map(h=>` ${h.ttl}  ${h.from??'*'}  ${h.rtts.map(t=>t!==null?`${t.toFixed(2)} ms`:'*').join('  ')}`)].join('\n'),events:r.events};
};

// ================================================================ 1. F5 BIG-IP r2800 (TMOS / tmsh)
type F5Extra={vlans?:Record<string,{tag:number;iface?:string;tagged?:boolean}>;nodes?:Record<string,string>;pools?:Record<string,{members:{ip:string;port:number}[];monitor:'ping'|'tcp'|'http';method:LoadBalancer['method']}>};
export function f5Prompt(d:Device,s:CliSession):string{
 const bash=(s as CliSession&{f5Bash?:boolean}).f5Bash;
 return bash?`[root@${hostLabel(d)}:Active:Standalone] config #`:`root@(${hostLabel(d)})(cfg-sync Standalone)(Active)(/Common)(tmos)#`;
}

export function f5Running(d:Device):string{
 const n=d.net??{};const fx=(n as {f5?:F5Extra}).f5??{};
 const L:string[]=[`#TMSH-VERSION: ${runningImage(d)?.version??'17.1.1.4'}`,`sys global-settings { hostname ${hostLabel(d)}.local }`];
 if(n.services?.ntp?.servers?.length)L.push(`sys ntp { servers { ${n.services.ntp.servers.join(' ')} } }`);
 if(n.nameServers?.length)L.push(`sys dns { name-servers { ${n.nameServers.join(' ')} } }`);
 for(const [k,v] of Object.entries(fx.vlans??{}))L.push(`net vlan /Common/${k} { tag ${v.tag}${v.iface?` interfaces { ${v.iface} { ${v.tagged?'tagged':'untagged'} } }`:''} }`);
 for(const p of ports(d)){const ic=n.ifaces?.[p],dis=d.disabled.includes(p);if(ic?.description||dis)L.push(`net interface ${cliName(d,p)} {${ic?.description?` description "${ic.description}"`:''}${dis?' disabled':''} }`);}
 for(const p of ports(d)){const ic=n.ifaces?.[p];if(ic?.ip&&ic?.mask)L.push(`net self /Common/SELF_${cliName(d,p)} { address ${ic.ip}/${mask2len(ic.mask)} interface ${cliName(d,p)} allow-service default }`);}
 for(const r of n.routes??[])L.push(`net route /Common/${r.prefix==='0.0.0.0'?'default':r.prefix} { network ${r.prefix}/${mask2len(r.mask)} gw ${r.nextHop} }`);
 for(const [pn,pl] of Object.entries(fx.pools??{}))L.push(`ltm pool /Common/${pn} { load-balancing-mode ${pl.method} members { ${pl.members.map(m=>`/Common/${m.ip}:${m.port}`).join(' ')} } monitor /Common/${pl.monitor==='ping'?'gateway_icmp':pl.monitor} }`);
 for(const lb of n.nat?.loadBalancers??[])L.push(`ltm virtual /Common/${lb.name} { destination /Common/${lb.vip}:${lb.port} ip-protocol ${lb.proto} pool /Common/${(lb as {poolName?:string}).poolName??`${lb.name.replace(/^VS_/,'')}_POOL`} source-address-translation { type automap } }`);
 return L.join('\n');
}

export function runF5(b:Board,d:Device,s0:CliSession,raw0:string,rt?:NetRuntime):CliResult{
 const s=pushHist(s0,raw0),raw=raw0.trim();
 if(!raw||raw.startsWith('#'))return {board:b,session:s,output:''};
 const out=(output:string,nb=b,ns=s,events?:CliResult['events']):CliResult=>({board:nb,session:ns,output,...(events?{events}:{})});
 if(raw==='bash')return out('',b,{...s,f5Bash:true} as CliSession);
 if(raw==='tmsh')return out('',b,{...s,f5Bash:false} as CliSession);
 if(raw==='exit'||raw==='quit')return (s as {f5Bash?:boolean}).f5Bash?out('',b,{...s,f5Bash:false} as CliSession):out('');
 if((s as {f5Bash?:boolean}).f5Bash&&!/^tmsh\s/i.test(raw)){
  if(raw==='uname -a')return out(`Linux ${hostLabel(d)}.local 3.10.0-862.14.4.el7.ve.x86_64 #1 SMP x86_64 GNU/Linux`);
  if(raw==='uptime')return out(` ${new Date().toTimeString().slice(0,8)} up ${uptimeOf(d).text}, 1 user, load average: 0.18, 0.15, 0.12`);
  if(/^ip (-br )?(a|addr|address)( show)?$|^ifconfig$/.test(raw))return out(['1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536','    inet 127.0.0.1/8 scope host lo',...ports(d).filter(p=>p!=='Mgmt0').flatMap((p,i)=>{const ic=d.net?.ifaces?.[p];return [`${i+2}: ${cliName(d,p)}: <BROADCAST,MULTICAST${linkUp(b,d,p)?',UP,LOWER_UP':''}> mtu 1500`,...(ic?.ip&&ic.mask?[`    inet ${ic.ip}/${mask2len(ic.mask)} scope global ${cliName(d,p)}`]:[])];})].join('\n'));
  if(/^ip (r|route)( show)?$/.test(raw))return out((rt?.routes(b,d.id)??[]).filter(r=>r.code!=='L').map(r=>r.code==='C'?`${r.prefix}/${mask2len(r.mask)} dev ${r.iface??'1.1'} scope link`:`${r.prefix==='0.0.0.0'?'default':`${r.prefix}/${mask2len(r.mask)}`} via ${r.nextHop}`).join('\n'));
  if(raw==='df -h')return out('Filesystem      Size  Used Avail Use% Mounted on\n/dev/mapper/vg--db--vda-set.1.root  20G  4.8G   14G  26% /\n/dev/mapper/vg--db--vda-dat.share   30G  2.1G   26G   8% /shared');
  if(raw==='free -m'||raw==='free -h')return out('              total        used        free      shared  buff/cache   available\nMem:          32768        8420       18112         512        6236       23800');
  if(raw==='bigstart status')return out('bigd         run (pid 4812) 14 days\nmcpd         run (pid 4401) 14 days\ntmm          run (pid 5120) 14 days\nhttpd        run (pid 4910) 14 days');
  let bm=raw.match(/^ping\s+(?:-c\s+\d+\s+)?(\S+)$/i);if(bm){const r=pingFmt(b,d,bm[1],rt);return out(r.output,b,s,r.events);}
  bm=raw.match(/^traceroute\s+(\S+)$/i);if(bm){const r=traceFmt(b,d,bm[1],rt);return out(r.output,b,s,r.events);}
  if(raw==='help'||raw==='?')return out('F5 BIG-IP bash shell: tmsh | bigstart status | ip a | ip route | df -h | free -m | uname -a | uptime | ping <host> | exit');
  return out(`-bash: ${raw.split(/\s+/)[0]}: command not found`);
 }
 if(/^(\?|help)$/i.test(raw))return out('TMSH commands: show /sys version | show /net interface | show /net self | show /net route | show /ltm virtual | show /ltm pool | list /ltm | create /net self <N> address <IP/LEN> interface <1.1> | create /net route default gw <IP> | create /ltm pool <P> members add { <IP:PORT> ... } monitor http | create /ltm virtual <V> destination <VIP:PORT> ip-protocol tcp pool <P> source-address-translation { type automap } | save /sys config | ping <DST>');
 let m=raw.match(/^ping\s+(\S+)$/i);if(m){const r=pingFmt(b,d,m[1],rt);return out(r.output,b,s,r.events);}
 m=raw.match(/^traceroute\s+(\S+)$/i);if(m){const r=traceFmt(b,d,m[1],rt);return out(r.output,b,s,r.events);}
 if(/^arp(\s+-a)?$/i.test(raw))return out((rt?.arp(b,d.id)??[]).map(a=>`? (${a.ip}) at ${a.mac} [ether] on ${a.iface}`).join('\n')||'(ARP cache empty)');

 const cmd=raw.replace(/^tmsh\s+/i,'').trim();
 if(/^show\s+\/?sys\s+version$/i.test(cmd)){const fw=runningImage(d);return out(`Sys::Version\nMain Package\n  Product     BIG-IP\n  Version     ${fw?.version??'17.1.1.4'}\n  Build       0.0.9\n  Edition     Point Release 4\n  Platform    F5 rSeries r2800 (F5OS-A 1.8.0)\n  Serial      ${serialOf(d,'F5S')}\n  Uptime      ${uptimeOf(d).text}`);}
 if(/^show\s+\/?sys\s+hardware$/i.test(cmd))return out(`Sys::Hardware\nPlatform\n  Name           BIG-IP r2800 (1RU)\n  Ports          4x 10G/1G RJ45 (1.1-1.4), 4x 25/10/1G SFP28 (2.1-2.4)\n  PSU            Single 250W AC + blank (dual DC optional)`);
 if(/^show\s+\/?sys\s+cpu$/i.test(cmd))return out('Sys::System CPU Information\n  Utilization (5s / 1m / 5m):  3% / 4% / 3%\n  TMM CPU Cores             :  8 Dedicated x86_64 Cores');
 if(/^show\s+\/?sys\s+memory$/i.test(cmd))return out('Sys::System Memory Information\n  Memory Used (bytes)  Total     Used      Available\n  TMM Allocator        24.0G     4.2G      19.8G\n  Linux Host           32.0G     8.4G      23.6G');
 if(/^show\s+\/?sys\s+clock$/i.test(cmd))return out(`Sys::Clock\n${new Date().toUTCString()}`);
 if(/^show\s+\/?sys\s+license$/i.test(cmd))return out(`Sys::License\nLicensed Version    ${runningImage(d)?.version??'17.1.1.4'}\nRegistration Key    F5-R2800-LTM-DNS-AFM-ACTIVE\nActive Modules      LTM, APM, AFM, DNS (BIG-IP Best Bundle)`);
 if(/^show\s+\/?sys\s+performance\s+all-stats$/i.test(cmd)){const ss=(rt?.lbStatus?.(b,d.id)??[]).reduce((a,v)=>a+v.servers.reduce((k,x)=>k+x.sessions,0),0);return out(`Sys::Performance\nConnections     Current: ${ss}   Average: ${ss}   Max: ${Math.max(12,ss)}\nThroughput(bps) In: ${ss*64000}   Out: ${ss*62000}\nCPU Utilization 4%`);}
 if(/^show\s+\/?sys\s+failover$/i.test(cmd))return out(`Failover active for ${uptimeOf(d).text} (Standalone / Active)`);
 if(/^show\s+\/?cm\s+sync-status$/i.test(cmd))return out('----------------------------------------------------------------------------\nCM::Sync Status\n----------------------------------------------------------------------------\nColor    green\nStatus   Standalone\nSummary  1 device in device group (in sync)');
 if(/^show\s+\/?sys\s+connection$/i.test(cmd)){const st=rt?.lbStatus?.(b,d.id)??[];const rows=st.flatMap(v=>v.servers.filter(x=>x.sessions>0).map(x=>`any:any  ${v.vip}:${v.port}  ${x.ip}:${x.port}  ${v.proto}  14  (tmm: 0)`));return out([...rows,`Total records returned: ${rows.length}`].join('\n'));}
 if(/^show\s+\/?net\s+vlan$/i.test(cmd)||/^list\s+\/?net\s+vlan$/i.test(cmd)){const fx=((d.net as {f5?:F5Extra}|undefined)?.f5)??{};const vs=Object.entries(fx.vlans??{});return out(vs.length?vs.map(([k,v])=>`Net::Vlan: ${k}   Tag: ${v.tag}   Interface: ${v.iface??'-'} (${v.tagged?'tagged':'untagged'})`).join('\n'):'No VLANs configured.');}
 if(/^show\s+\/?net\s+arp$/i.test(cmd)){const a=rt?.arp(b,d.id)??[];return out(['Net::Arp','Name             Address          HWaddress          Vlan              Status',...a.map(x=>`${x.ip.padEnd(16)} ${x.ip.padEnd(16)} ${fmtMac(x.mac).padEnd(18)} /Common/${x.iface.padEnd(9)} resolved`)].join('\n'));}
 if(/^show\s+\/?net\s+trunk$/i.test(cmd))return out('Net::Trunk: none configured.');
 if(/^show\s+\/?net\s+lldp-neighbors$/i.test(cmd)){const ns=neighbors(b,d);return out(['Net::LLDP Neighbors','Local Port  Chassis ID         System Name        Remote Port',...ns.map(x=>`${cliName(d,x.p).padEnd(11)} ${fmtMac(macFor(x.peer.id,'')).padEnd(18)} ${hostLabel(x.peer).padEnd(18)} ${cliName(x.peer,x.peerPort)}`)].join('\n'));}
 if(/^show\s+\/?net\s+fdb$/i.test(cmd))return out('Net::FDB: 0 dynamic entries');
 if(/^show\s+\/?ltm\s+node(\s+\S+)?$/i.test(cmd)||/^list\s+\/?ltm\s+node$/i.test(cmd)){
  const fx=((d.net as {f5?:F5Extra}|undefined)?.f5)??{};
  const ips=[...new Set([...Object.values(fx.nodes??{}),...Object.values(fx.pools??{}).flatMap(p=>p.members.map(m2=>m2.ip))])];
  return out(ips.length?ips.map(ip=>`Ltm::Node: ${ip}  Availability: available (up)  State: enabled`).join('\n'):'Ltm::Node: none configured.');
 }
 if(/^show\s+\/?ltm\s+monitor$/i.test(cmd))return out('Ltm::Monitor: /Common/gateway_icmp (icmp)  Interval: 5s  Timeout: 16s\nLtm::Monitor: /Common/http (http)          Interval: 5s  Timeout: 16s\nLtm::Monitor: /Common/tcp (tcp)            Interval: 5s  Timeout: 16s');
 if(/^show\s+\/?ltm\s+persistence\s+persist-records$/i.test(cmd))return out('Sys::Persistent Connections\nTotal records returned: 0');
 if(/^list\s+\/?sys\s+ntp$/i.test(cmd))return out(`sys ntp {\n    servers { ${(d.net?.services?.ntp?.servers??['pool.ntp.org']).join(' ')} }\n    timezone UTC\n}`);
 if(/^list\s+\/?sys\s+dns$/i.test(cmd))return out(`sys dns {\n    name-servers { ${(d.net?.nameServers??['8.8.8.8']).join(' ')} }\n}`);
 if(/^list\s+\/?sys\s+snmp$/i.test(cmd))return out(`sys snmp {\n    communities { public { community-name ${(d.net?.services?.snmp?.communities?.[0]?.name)??'public'} access ro } }\n}`);
 if(/^list\s+\/?auth(\s+user)?$/i.test(cmd)){const us=d.net?.users??[];return out(['auth user admin { role admin shell bash }',...us.map(u=>`auth user ${u.name} { role ${(u.privilege??15)>=15?'admin':'operator'} }`)].join('\n'));}
 if(/^list\s+\/?sys$/i.test(cmd))return out([`sys global-settings { hostname ${hostLabel(d)}.local }`,`sys ntp { servers { ${(d.net?.services?.ntp?.servers??['pool.ntp.org']).join(' ')} } }`,`sys dns { name-servers { ${(d.net?.nameServers??['8.8.8.8']).join(' ')} } }`].join('\n'));
 if(/^list\s+\/?net\s+route$/i.test(cmd))return out((d.net?.routes??[]).map(r=>`net route /Common/${r.prefix==='0.0.0.0'?'default':r.prefix} { network ${r.prefix}/${mask2len(r.mask)} gw ${r.nextHop} }`).join('\n')||'No static routes configured.');
 if(/^list\s+\/?ltm\s+(pool|virtual)$/i.test(cmd))return out(f5Running(d).split('\n').filter(l=>l.startsWith('ltm ')).join('\n')||'(none)');
 m=cmd.match(/^modify\s+\/?sys\s+ntp\s+servers\s+(?:add|replace-all-with)\s*\{\s*([^}]+)\}$/i);
 if(m){const svs=m[1].trim().split(/\s+/).filter(Boolean);const n=cloneNet(d);(n.services??={}).ntp={servers:svs};return out('',patchDevice(b,d.id,{net:n}));}
 m=cmd.match(/^modify\s+\/?sys\s+dns\s+name-servers\s+(?:add|replace-all-with)\s*\{\s*([^}]+)\}$/i);
 if(m){const ns=m[1].trim().split(/\s+/).filter(Boolean);const n=cloneNet(d);n.nameServers=ns;return out('',patchDevice(b,d.id,{net:n}));}
 if(/^show\s+\/?net\s+interface$/i.test(cmd)){
  const rows=ports(d).filter(p=>p!=='Mgmt0').map(p=>`${cliName(d,p).padEnd(8)} ${(d.disabled.includes(p)?'disabled':linkUp(b,d,p)?'up':'down').padEnd(10)} ${p.startsWith('Fo9')||p.startsWith('Fo10')?'100G':'25G'}   0      0`);
  return out(['-----------------------------------------------------','Net::Interface','Name     Status     Speed  PktsIn PktsOut','-----------------------------------------------------',...rows].join('\n'));
 }
 if(/^show\s+\/?net\s+self$/i.test(cmd)||/^list\s+\/?net\s+self$/i.test(cmd)){
  const rows=ports(d).flatMap(p=>{const ic=d.net?.ifaces?.[p];return ic?.ip&&ic?.mask?[`net self SELF_${cliName(d,p)} { address ${ic.ip}/${mask2len(ic.mask)} interface ${cliName(d,p)} }`]:[];});
  return out(rows.join('\n')||'No self IPs configured.');
 }
 if(/^show\s+\/?net\s+route$/i.test(cmd)){
  const rs=rt?.routes(b,d.id)??[];
  return out(['----------------------------------------------------------------','Net::Routes','Name                Destination         Type       NextHop','----------------------------------------------------------------',...rs.map(r=>`${(r.code==='C'?'connected':r.prefix==='0.0.0.0'?'default':r.prefix).padEnd(20)}${`${r.prefix}/${mask2len(r.mask)}`.padEnd(20)}${(r.code==='C'?'interface':'gw').padEnd(11)}${r.nextHop??r.iface??'-'}`)].join('\n'));
 }
 if(/^show\s+\/?ltm\s+virtual(\s+\S+)?$/i.test(cmd)){
  const st=rt?.lbStatus?.(b,d.id)??[];
  if(!st.length)return out('Ltm::Virtual Server: none configured.');
  return out(st.map(v=>{
   const upCnt=v.servers.filter(x=>x.up).length;
   const avail=upCnt>0?'available':'offline';
   return [`Ltm::Virtual Server: ${v.name}`,`---------------------------------------------------------`,`  Status`, `    Availability     : ${avail}`,`    State            : enabled`,`    Reason           : ${upCnt>0?`The virtual server is available (${upCnt}/${v.servers.length} pool members healthy)`:'The children pool member(s) are down'}`,`  Destination        : ${v.vip}:${v.port} (${v.proto.toUpperCase()})`,`  Load Balancing     : ${v.method}`].join('\n');
  }).join('\n\n'));
 }
 if(/^show\s+\/?ltm\s+pool(\s+\S+)?(\s+members)?$/i.test(cmd)){
  const fx=((d.net as {f5?:F5Extra}|undefined)?.f5)??{};
  const st=rt?.lbStatus?.(b,d.id)??[];
  const names=Object.keys(fx.pools??{});
  if(!names.length&&!st.length)return out('Ltm::Pool: none configured.');
  return out(names.map(pn=>{
   const pl=fx.pools![pn];
   const live=st.find(x=>x.servers.some(sv=>pl.members.some(pm=>pm.ip===sv.ip)));
   const mLines=pl.members.map(pm=>{
    const lv=live?.servers.find(x=>x.ip===pm.ip);
    const up=lv?lv.up:true;
    return `  | Ltm::Pool Member: ${pm.ip}:${pm.port}  Availability: ${up?'available (up)':'offline (down)'}  Monitor: ${lv?.why??pl.monitor}`;
   });
   return [`---------------------------------------------------------`,`Ltm::Pool: ${pn}`,`---------------------------------------------------------`,`  Availability : ${mLines.some(l=>l.includes('available'))?'available':'offline'}`,`  Mode         : ${pl.method}`,`  Monitor      : ${pl.monitor}`,...mLines].join('\n');
  }).join('\n\n'));
 }
 if(/^list(\s+\/?(ltm|net|all))?$/i.test(cmd)||/^show\s+running-config$/i.test(cmd))return out(f5Running(d));
 if(/^save\s+\/?sys\s+config$/i.test(cmd)){const n=cloneNet(d);n.saved=true;n.startup=f5Running({ ...d, net:n });return out('Saving running configuration...\n  /config/bigip.conf\n  /config/bigip_base.conf',patchDevice(b,d.id,{net:n}));}
 // modify /sys global-settings hostname <name>
 m=cmd.match(/^(?:modify|create)\s+\/?sys\s+global-settings\s+hostname\s+"?([A-Za-z0-9._-]+)"?$/i);
 if(m){const clean=m[1].split('.')[0]||m[1];const n=cloneNet(d);(n as {hostname?:string}).hostname=clean;return out('',patchDevice(b,d.id,{name:clean,net:n}));}
 // modify /net interface <1.1> [description "<text>"|<word>] [disabled|enabled]
 m=cmd.match(/^modify\s+\/?net\s+interface\s+(\S+)\s+(.+)$/i);
 if(m){
  const p=resolveIf(d,m[1]);if(!p)return out(`01070712:3: Interface "${m[1]}" not found (use 1.1..1.8 or 2.1..2.2).`);
  const tail=m[2].trim();const n=cloneNet(d);n.ifaces??={};const ic={...(n.ifaces[p]??{})};
  const dm=tail.match(/\bdescription\s+(?:"([^"]*)"|(\S+))/i);
  if(dm)ic.description=(dm[1]??dm[2])||undefined;
  n.ifaces[p]=ic;
  const dis=/\bdisabled\b/i.test(tail)?[...new Set([...d.disabled,p])]:/\benabled\b/i.test(tail)?d.disabled.filter(x=>x!==p):d.disabled;
  return out('',patchDevice(b,d.id,{net:n,disabled:dis}));
 }
 // create / modify /net vlan <name> (accepts tag <id> and interfaces add { <if> } in either order)
 m=cmd.match(/^(?:create|modify)\s+\/?net\s+vlan\s+(?:\/Common\/)?(\S+)\s+(.+)$/i);
 if(m){
  const vName=m[1],tail=m[2];
  const tagM=tail.match(/\btag\s+(\d+)/i),ifM=tail.match(/\binterfaces\s+(?:add|replace-all-with)\s*\{\s*(\S+)(?:\s*\{\s*(tagged|untagged)\s*\})?\s*\}/i);
  const n=cloneNet(d) as ReturnType<typeof cloneNet>&{f5?:F5Extra};n.f5??={};n.f5.vlans??={};
  const prev=n.f5.vlans[vName];
  n.f5.vlans[vName]={tag:tagM?Number(tagM[1]):(prev?.tag??1),...(ifM?{iface:ifM[1],tagged:ifM[2]?.toLowerCase()==='tagged'}:prev?.iface?{iface:prev.iface,tagged:prev.tagged}:{})};
  return out('',patchDevice(b,d.id,{net:n}));
 }
 // create / modify /net self <name> address <ip>/<len> interface|vlan <ifOrVlan>
 m=cmd.match(/^(?:create|modify)\s+\/?net\s+self\s+(?:\/Common\/)?(\S+)\s+address\s+(\S+)\s+(?:interface|vlan)\s+(?:\/Common\/)?(\S+)(?:\s+allow-service\s+\S+)?$/i);
 if(m){
  const cd=parseCidr(m[2]);if(!cd)return out(`Syntax Error: invalid CIDR "${m[2]}"`);
  const n=cloneNet(d) as ReturnType<typeof cloneNet>&{f5?:F5Extra};
  const vIf=n.f5?.vlans?.[m[3]]?.iface;
  const p=resolveIf(d,vIf??m[3]);
  if(!p)return out(`01070712:3: Interface or VLAN "${m[3]}" not found (use 1.1..1.8 or 2.1..2.2).`);
  n.ifaces??={};n.ifaces[p]={...(n.ifaces[p]??{}),ip:cd.ip,mask:cd.mask};
  return out('',patchDevice(b,d.id,{net:n,disabled:d.disabled.filter(x=>x!==p)}));
 }
 m=cmd.match(/^delete\s+\/?net\s+self\s+(?:\/Common\/)?SELF_(\S+)$/i);
 if(m){
  const p=resolveIf(d,m[1]);if(!p)return out('');
  const n=cloneNet(d);if(n.ifaces?.[p]){delete n.ifaces[p].ip;delete n.ifaces[p].mask;}
  return out('',patchDevice(b,d.id,{net:n}));
 }
 // create /net route <name|default> [network <cidr>] gw <ip>
 m=cmd.match(/^(?:create|modify)\s+\/?net\s+route\s+(?:\/Common\/)?(\S+)(?:\s+network\s+(\S+))?\s+gw\s+(\S+)$/i);
 if(m){
  const dstStr=m[2]??(m[1].toLowerCase()==='default'?'0.0.0.0/0':m[1]);
  const cd=parseCidr(dstStr);if(!cd||!isIp(m[3]))return out(`Syntax Error: invalid route "${dstStr}" gw "${m[3]}"`);
  const n=cloneNet(d);n.routes=(n.routes??[]).filter(r=>!(r.prefix===cd.ip&&r.mask===cd.mask));
  n.routes.push({prefix:netOf(cd.ip,cd.mask),mask:cd.mask,nextHop:m[3]});
  return out('',patchDevice(b,d.id,{net:n}));
 }
 // create /ltm node <name> address <ip>
 m=cmd.match(/^(?:create|modify)\s+\/?ltm\s+node\s+(?:\/Common\/)?(\S+)\s+address\s+(\S+)$/i);
 if(m){if(!isIp(m[2]))return out(`Syntax Error: invalid IP "${m[2]}"`);const n=cloneNet(d) as ReturnType<typeof cloneNet>&{f5?:F5Extra};n.f5??={};n.f5.nodes??={};n.f5.nodes[m[1]]=m[2];return out('',patchDevice(b,d.id,{net:n}));}
 // create /ltm pool <name> members add { <ip>:<port> ... } [monitor <m>] [load-balancing-mode <mode>]
 m=cmd.match(/^(?:create|modify)\s+\/?ltm\s+pool\s+(?:\/Common\/)?(\S+)\s+members\s+(?:add|replace-all-with)\s*\{\s*([^}]+)\}(.*)$/i);
 if(m){
  const pName=m[1],memRaw=m[2].trim().split(/\s+/).filter(Boolean),tail=m[3]??'';
  const members:{ip:string;port:number}[]=[];
  const n=cloneNet(d) as ReturnType<typeof cloneNet>&{f5?:F5Extra};n.f5??={};n.f5.pools??={};
  for(const tok of memRaw){
   const clean=tok.replace(/^\/Common\//,'');
   const [hostPart,portPart]=clean.split(':');
   const ip=isIp(hostPart)?hostPart:n.f5.nodes?.[hostPart];
   const port=Number(portPart||80);
   if(!ip||!isIp(ip)||!(port>=1&&port<=65535))return out(`Syntax Error: invalid pool member "${tok}" (expected <ip>:<port>)`);
   members.push({ip,port});
  }
  const monM=tail.match(/\bmonitor\s+(?:\/Common\/)?(http|https|tcp|gateway_icmp|icmp)\b/i);
  const lbM=tail.match(/\bload-balancing-mode\s+(round-robin|least-connections-member|least-session|ratio-member|weighted|source-ip)\b/i);
  const monitor:'ping'|'tcp'|'http'=monM?(monM[1].toLowerCase().includes('icmp')?'ping':monM[1].toLowerCase().startsWith('http')?'http':'tcp'):'http';
  const modeRaw=lbM?.[1]?.toLowerCase()??'round-robin';
  const method:LoadBalancer['method']=modeRaw.startsWith('least')?'least-session':modeRaw.startsWith('ratio')||modeRaw==='weighted'?'weighted':modeRaw==='source-ip'?'source-ip':'round-robin';
  n.f5.pools[pName]={members,monitor,method};
  // Sync any existing virtual server referencing this pool
  for(const lb of n.nat?.loadBalancers??[])if((lb as LoadBalancer&{poolName?:string}).poolName===pName){lb.servers=members.map(x=>({ip:x.ip,port:x.port,status:'active'}));lb.method=method;lb.monitor={type:monitor,name:monitor};}
  return out('',patchDevice(b,d.id,{net:n}));
 }
 // create /ltm virtual <name> destination <vip>:<port> [ip-protocol <tcp|udp>] pool <pool> ...
 m=cmd.match(/^(?:create|modify)\s+\/?ltm\s+virtual\s+(?:\/Common\/)?(\S+)\s+destination\s+(?:\/Common\/)?(\d+\.\d+\.\d+\.\d+):(\d+)(.*)$/i);
 if(m){
  const vName=m[1],vip=m[2],vport=Number(m[3]),tail=m[4]??'';
  if(!isIp(vip)||!(vport>=1&&vport<=65535))return out(`Syntax Error: invalid destination "${vip}:${vport}"`);
  const poolM=tail.match(/\bpool\s+(?:\/Common\/)?(\S+)/i);
  const protoM=tail.match(/\bip-protocol\s+(tcp|udp)\b/i);
  const persist=/\bpersist\b/i.test(tail);
  const n=cloneNet(d) as ReturnType<typeof cloneNet>&{f5?:F5Extra};
  const pl=poolM?n.f5?.pools?.[poolM[1]]:undefined;
  if(poolM&&!pl)return out(`01070312:3: Pool "/Common/${poolM[1]}" was not found.`);
  n.nat??={};
  const lbs=(n.nat.loadBalancers??[]).filter(x=>x.name!==vName);
  const lbEntry:LoadBalancer&{poolName?:string}={
   name:vName,vip,port:vport,proto:(protoM?.[1]?.toLowerCase() as 'tcp'|'udp')??'tcp',
   method:persist?'source-ip':(pl?.method??'round-robin'),
   monitor:pl?{type:pl.monitor,name:pl.monitor}:{type:'tcp',name:'tcp'},
   servers:(pl?.members??[]).map(x=>({ip:x.ip,port:x.port,status:'active' as const})),
   ...(poolM?{poolName:poolM[1]}:{}),
  };
  lbs.push(lbEntry);
  n.nat.loadBalancers=lbs;
  return out('',patchDevice(b,d.id,{net:n}));
 }
 m=cmd.match(/^delete\s+\/?ltm\s+(virtual|pool)\s+(?:\/Common\/)?(\S+)$/i);
 if(m){
  const n=cloneNet(d) as ReturnType<typeof cloneNet>&{f5?:F5Extra};
  if(m[1].toLowerCase()==='virtual'&&n.nat?.loadBalancers)n.nat.loadBalancers=n.nat.loadBalancers.filter(x=>x.name!==m![2]);
  if(m[1].toLowerCase()==='pool'&&n.f5?.pools)delete n.f5.pools[m[2]];
  return out('',patchDevice(b,d.id,{net:n}));
 }
 return out(`Syntax Error: unexpected argument "${raw.split(/\s+/)[0]}"`);
}

// ================================================================ 2. Cisco SNS-3615 (ADE-OS / ISE 3.3)
export function isePrompt(d:Device,s:CliSession):string{
 const h=hostLabel(d).toLowerCase();
 if(s.mode==='if')return `${h}/admin(config-GigabitEthernet)#`;
 if(s.mode==='config')return `${h}/admin(config)#`;
 return `${h}/admin#`;
}

export function iseRunning(d:Device):string{
 const n=d.net??{},h=n.host,aaa=n.services?.aaa;
 const L=['!',`hostname ${hostLabel(d)}`,'!'];
 const gi0Ip=n.ifaces?.Cu2?.ip??h?.ip,gi0Mask=n.ifaces?.Cu2?.mask??h?.mask,gi0Desc=n.ifaces?.Cu2?.description;
 L.push('interface GigabitEthernet 0',...(gi0Desc?[`  description ${gi0Desc}`]:[]),...(gi0Ip&&gi0Mask?[`  ip address ${gi0Ip} ${gi0Mask}`]:['  no ip address']),...(d.disabled.includes('Cu2')?['  shutdown']:[]),'!');
 for(let i=1;i<=5;i++){const sl=`Cu${i+2}`,ic=n.ifaces?.[sl],dis=d.disabled.includes(sl);if((ic?.ip&&ic?.mask)||ic?.description||dis)L.push(`interface GigabitEthernet ${i}`,...(ic?.description?[`  description ${ic.description}`]:[]),...(ic?.ip&&ic.mask?[`  ip address ${ic.ip} ${ic.mask}`]:[]),...(dis?['  shutdown']:[]),'!');}
 for(let i=6;i<=7;i++){const sl=`Fo${i-5}`,ic=n.ifaces?.[sl],dis=d.disabled.includes(sl);if((ic?.ip&&ic?.mask)||ic?.description||dis)L.push(`interface TenGigabitEthernet ${i}`,...(ic?.description?[`  description ${ic.description}`]:[]),...(ic?.ip&&ic.mask?[`  ip address ${ic.ip} ${ic.mask}`]:[]),...(dis?['  shutdown']:[]),'!');}
 if(h?.gateway)L.push(`ip default-gateway ${h.gateway}`);
 if(n.nameServers?.length)L.push(`ip name-server ${n.nameServers.join(' ')}`);
 for(const s of n.services?.ntp?.servers??[])L.push(`ntp server ${s}`);
 for(const cm of n.services?.snmp?.communities??[])L.push(`snmp-server community ${cm.name} ${cm.mode}`);
 for(const lg of n.services?.syslog?.hosts??[])L.push(`logging ${lg}`);
 if(aaa){
  for(const c of aaa.clients??[])L.push(`ise radius-client ${c.name} ip ${c.ip} key ${c.key}`);
  for(const u of aaa.users??[])L.push(`ise user ${u.name} password ${u.password}${u.vlan?` vlan ${u.vlan}`:''}${u.privilege?` priv ${u.privilege}`:''}`);
  for(const mb of aaa.mab??[])L.push(`ise mab ${mb.mac}${mb.vlan?` vlan ${mb.vlan}`:''}`);
  if(aaa.tacacs)L.push('ise tacacs enable');
 }
 L.push('end');
 return L.join('\n');
}

export function runIse(b:Board,d:Device,s0:CliSession,raw0:string,rt?:NetRuntime):CliResult{
 const s=pushHist(s0,raw0),raw=raw0.trim(),low=raw.toLowerCase();
 if(!raw||raw.startsWith('!'))return {board:b,session:s,output:''};
 const out=(output:string,nb=b,ns=s,events?:CliResult['events']):CliResult=>({board:nb,session:ns,output,...(events?{events}:{})});
 if(/^(\?|help)$/i.test(raw))return out('Cisco ADE-OS / ISE commands: show version | show application status ise | show interface | show ip route | show running-config | show ise radius-clients | show ise users | show ise mab | configure terminal | interface GigabitEthernet 0 | ip default-gateway <IP> | ise radius-client <N> ip <IP> key <KEY> | ise user <U> password <PW> [vlan <V>] [priv <1-15>] | ise mab <MAC> [vlan <V>] | ise tacacs enable | write memory | ping <IP>');

 if(s.mode==='if'){
  if(low==='exit')return out('',b,{...s,mode:'config',port:''});
  if(low==='end')return out('',b,{...s,mode:'exec',port:''});
  let m=raw.match(/^ip\s+address\s+(\S+)\s+(\S+)$/i);
  if(m){
   if(!isIp(m[1])||!isMask(m[2]))return out('% Invalid IPv4 address or subnet mask');
   const n=cloneNet(d),tgt=s.port||'Cu2';
   if(tgt==='Cu2')n.host={...(n.host??{mode:'static'}),mode:'static',ip:m[1],mask:m[2]};
   n.ifaces??={};n.ifaces[tgt]={...(n.ifaces[tgt]??{}),ip:m[1],mask:m[2]};
   n.services??={};n.services.aaa??={enabled:true,radius:true,tacacs:true,clients:[],users:[]};n.services.aaa.enabled=true;
   return out('',patchDevice(b,d.id,{net:n,disabled:d.disabled.filter(x=>x!==tgt)}));
  }
  if(low==='no ip address'){
   const n=cloneNet(d),tgt=s.port||'Cu2';
   const oldIp=n.ifaces?.[tgt]?.ip;
   if(n.ifaces?.[tgt]){delete n.ifaces[tgt].ip;delete n.ifaces[tgt].mask;}
   if(n.host&&(tgt==='Cu2'||(oldIp&&n.host.ip===oldIp))){delete n.host.ip;delete n.host.mask;}
   return out('',patchDevice(b,d.id,{net:n}));
  }
  m=raw.match(/^(no\s+)?description(?:\s+(.+))?$/i);
  if(m){
   const n=cloneNet(d),tgt=s.port||'Cu2';
   n.ifaces??={};
   if(m[1]){if(n.ifaces[tgt])delete n.ifaces[tgt].description;}
   else n.ifaces[tgt]={...(n.ifaces[tgt]??{}),description:(m[2]??'').trim()};
   return out('',patchDevice(b,d.id,{net:n}));
  }
  if(low==='no shutdown'||low==='shutdown'){
   const dis=low==='shutdown'?[...new Set([...d.disabled,s.port||'Cu2'])]:d.disabled.filter(x=>x!==(s.port||'Cu2'));
   return out('',patchDevice(b,d.id,{disabled:dis}));
  }
  return out(`% Invalid input detected at '${raw}'`);
 }

 if(s.mode==='config'){
  if(low==='exit'||low==='end')return out('',b,{...s,mode:'exec',port:''});
  let m=raw.match(/^hostname\s+([A-Za-z0-9-]+)$/i);
  if(m){const n=cloneNet(d);(n as {hostname?:string}).hostname=m[1];return out('',patchDevice(b,d.id,{name:m[1],net:n}));}
  m=raw.match(/^interface\s+(?:GigabitEthernet|Gi)\s*([0-5])$/i);
  if(m)return out('',b,{...s,mode:'if',port:`Cu${Number(m[1])+2}`});
  m=raw.match(/^interface\s+(?:TenGigabitEthernet|Te)\s*([67])$/i);
  if(m)return out('',b,{...s,mode:'if',port:`Fo${Number(m[1])-5}`});
  m=raw.match(/^ip\s+default-gateway\s+(\S+)$/i);
  if(m){if(!isIp(m[1]))return out('% Invalid gateway IP');const n=cloneNet(d);n.host={...(n.host??{mode:'static'}),gateway:m[1]};return out('',patchDevice(b,d.id,{net:n}));}
  m=raw.match(/^ip\s+name-server\s+(\S+)$/i);
  if(m){if(!isIp(m[1]))return out('% Invalid DNS IP');const n=cloneNet(d);n.nameServers=[m[1]];n.host={...(n.host??{mode:'static'}),dns:m[1]};return out('',patchDevice(b,d.id,{net:n}));}
  m=raw.match(/^ntp\s+server\s+(\S+)$/i);
  if(m){const n=cloneNet(d);n.services??={};n.services.ntp={servers:[m[1]]};return out('',patchDevice(b,d.id,{net:n}));}
  m=raw.match(/^ise\s+radius-client\s+(\S+)\s+ip\s+(\S+)\s+key\s+(\S+)$/i);
  if(m){
   if(!isIp(m[2]))return out('% Invalid client IP');
   const n=cloneNet(d);n.services??={};const aaa=n.services.aaa??={enabled:true,radius:true,tacacs:true,clients:[],users:[]};
   aaa.enabled=true;aaa.radius=true;aaa.clients=[...(aaa.clients??[]).filter(c=>c.name!==m![1]&&c.ip!==m![2]),{name:m[1],ip:m[2],key:m[3]}];
   return out('',patchDevice(b,d.id,{net:n}));
  }
  m=raw.match(/^no\s+ise\s+radius-client\s+(\S+)$/i);
  if(m){const n=cloneNet(d);if(n.services?.aaa?.clients)n.services.aaa.clients=n.services.aaa.clients.filter(c=>c.name!==m![1]);return out('',patchDevice(b,d.id,{net:n}));}
  m=raw.match(/^ise\s+user\s+(\S+)\s+password\s+(\S+)(?:\s+vlan\s+(\d+))?(?:\s+priv\s+(\d+))?$/i);
  if(m){
   const n=cloneNet(d);n.services??={};const aaa=n.services.aaa??={enabled:true,radius:true,tacacs:true,clients:[],users:[]};
   aaa.enabled=true;aaa.radius=true;
   aaa.users=[...(aaa.users??[]).filter(u=>u.name!==m![1]),{name:m[1],password:m[2],...(m[3]?{vlan:Number(m[3])}:{}),privilege:m[4]?Number(m[4]):15}];
   return out('',patchDevice(b,d.id,{net:n}));
  }
  m=raw.match(/^no\s+ise\s+user\s+(\S+)$/i);
  if(m){const n=cloneNet(d);if(n.services?.aaa?.users)n.services.aaa.users=n.services.aaa.users.filter(u=>u.name!==m![1]);return out('',patchDevice(b,d.id,{net:n}));}
  m=raw.match(/^ise\s+mab\s+([0-9a-fA-F:.-]+)(?:\s+vlan\s+(\d+))?$/i);
  if(m){
   const n=cloneNet(d);n.services??={};const aaa=n.services.aaa??={enabled:true,radius:true,tacacs:true,clients:[],users:[]};
   aaa.enabled=true;aaa.radius=true;aaa.mab=[...(aaa.mab??[]).filter(x=>x.mac.toLowerCase()!==m![1].toLowerCase()),{mac:m[1].toLowerCase(),...(m[2]?{vlan:Number(m[2])}:{}) }];
   // Also mirror MAB into aaa.users as colon/dot/bare MAC if needed by nac.ts
   const hex=m[1].replace(/[^0-9a-fA-F]/g,'').toLowerCase();
   if(hex.length===12){const macColon=hex.match(/.{2}/g)!.join(':');aaa.users=[...(aaa.users??[]).filter(u=>u.name!==macColon),{name:macColon,password:macColon,...(m[2]?{vlan:Number(m[2])}:{}) }];}
   return out('',patchDevice(b,d.id,{net:n}));
  }
  m=raw.match(/^ise\s+tacacs\s+(enable|disable)$/i);
  if(m){const n=cloneNet(d);n.services??={};const aaa=n.services.aaa??={enabled:true,radius:true,tacacs:true,clients:[],users:[]};aaa.enabled=true;aaa.tacacs=m[1].toLowerCase()==='enable';return out('',patchDevice(b,d.id,{net:n}));}
  if(/^clock\s+timezone\s+\S+/i.test(raw)||/^repository\s+\S+/i.test(raw))return out('');
  m=raw.match(/^snmp-server\s+community\s+(\S+)(?:\s+(ro|rw))?$/i);
  if(m){const n=cloneNet(d);(n.services??={}).snmp={communities:[{name:m[1],mode:(m[2]??'ro').toLowerCase() as 'ro'|'rw'}]};return out('',patchDevice(b,d.id,{net:n}));}
  m=raw.match(/^logging\s+(\S+)$/i);
  if(m&&isIp(m[1])){const n=cloneNet(d);(n.services??={}).syslog={hosts:[m[1]]};return out('',patchDevice(b,d.id,{net:n}));}
  return out(`% Invalid input detected at '${raw}'`);
 }

 if(/^conf(igure)?(\s+t(erminal)?)?$/i.test(raw))return out('',b,{...s,mode:'config'});
 if(low==='write memory'||low==='wr'||low==='copy running-config startup-config'){const n=cloneNet(d);n.saved=true;n.startup=iseRunning({...d,net:n});return out('Generating configuration...\n[OK]',patchDevice(b,d.id,{net:n}));}
 let m=raw.match(/^ping\s+(\S+)$/i);if(m){const r=pingFmt(b,d,m[1],rt);return out(r.output,b,s,r.events);}
 m=raw.match(/^traceroute\s+(\S+)$/i);if(m){const r=traceFmt(b,d,m[1],rt);return out(r.output,b,s,r.events);}
 if(/^show\s+version$/i.test(raw))return out(`Cisco Application Deployment Engine OS Release: 3.3\nADE-OS Build Version: ${runningImage(d)?.version??'3.3.0.430'}\nSystem Architecture: x86_64\nCisco Identity Services Engine — SNS-3615-K9\nSerial Number: ${serialOf(d,'FCH')}\nUptime: ${uptimeOf(d).text}`);
 if(/^show\s+application(\s+status\s+ise)?$/i.test(raw))return out(['ISE PROCESS NAME                       STATE            PROCESS ID','--------------------------------------------------------------------','Database Listener                      running          4102','Application Server                     running          6819','Profiler Database                      running          5210','ISE Messaging Service                  running          4890','Policy Service (RADIUS 1812/1813)      running          7104',`Device Admin (TACACS+ 49)              ${d.net?.services?.aaa?.tacacs===false?'disabled':'running'}          7188`,'pxGrid Infrastructure Service          running          7410'].join('\n'));
 if(/^show\s+interface/i.test(raw)){
  const n=d.net??{},h=n.host,rows:string[]=[];
  const flg=(sl:string)=>d.disabled.includes(sl)?'4098<BROADCAST,MULTICAST>':'4163<UP,BROADCAST,RUNNING,MULTICAST>';
  const gi0Ip=n.ifaces?.Cu2?.ip??h?.ip,gi0Mask=n.ifaces?.Cu2?.mask??h?.mask;
  rows.push(`GigabitEthernet 0: flags=${flg('Cu2')}  mtu 1500\n        inet ${gi0Ip??'unassigned'}  netmask ${gi0Mask??'0.0.0.0'}`);
  for(let i=1;i<=5;i++){const sl=`Cu${i+2}`,ic=n.ifaces?.[sl];if(ic?.ip||d.disabled.includes(sl))rows.push(`GigabitEthernet ${i}: flags=${flg(sl)}  mtu 1500\n        inet ${ic?.ip??'unassigned'}  netmask ${ic?.mask??'0.0.0.0'}`);}
  for(let i=6;i<=7;i++){const sl=`Fo${i-5}`,ic=n.ifaces?.[sl];if(ic?.ip||d.disabled.includes(sl))rows.push(`TenGigabitEthernet ${i}: flags=${flg(sl)}  mtu 1500\n        inet ${ic?.ip??'unassigned'}  netmask ${ic?.mask??'0.0.0.0'}`);}
  return out(rows.join('\n'));
 }
 if(/^show\s+ip\s+route$/i.test(raw)){
  const n=d.net??{},h=n.host,rLines:string[]=[],addressed:[string,string,string][]=[];
  const gi0Ip=n.ifaces?.Cu2?.ip??h?.ip,gi0Mask=n.ifaces?.Cu2?.mask??h?.mask;
  if(gi0Ip&&gi0Mask&&!d.disabled.includes('Cu2'))addressed.push(['GigabitEthernet0',gi0Ip,gi0Mask]);
  for(let i=1;i<=5;i++){const sl=`Cu${i+2}`,ic=n.ifaces?.[sl];if(ic?.ip&&ic?.mask&&!d.disabled.includes(sl))addressed.push([`GigabitEthernet${i}`,ic.ip,ic.mask]);}
  for(let i=6;i<=7;i++){const sl=`Fo${i-5}`,ic=n.ifaces?.[sl];if(ic?.ip&&ic?.mask&&!d.disabled.includes(sl))addressed.push([`TenGigabitEthernet${i}`,ic.ip,ic.mask]);}
  for(const [devNm,ip,mk] of addressed)rLines.push(`${netOf(ip,mk)}/${mask2len(mk)} dev ${devNm} proto kernel scope link src ${ip}`);
  if(!rLines.length)rLines.push('(no IPv4 address)');
  if(h?.gateway){const gwDev=addressed.find(([,ip,mk])=>netOf(ip,mk)===netOf(h.gateway!,mk))?.[0]??addressed[0]?.[0]??'GigabitEthernet0';rLines.push(`default via ${h.gateway} dev ${gwDev}`);}
  return out(rLines.join('\n'));
 }
 if(/^show\s+(running-config|startup-config)$/i.test(raw))return out(iseRunning(d));
 if(/^show\s+ntp$/i.test(raw))return out(`Configured NTP servers: ${(d.net?.services?.ntp?.servers??['none']).join(', ')}\nsynchronised to NTP server, stratum 3`);
 if(/^show\s+logging/i.test(raw))return out(`2026-12-19 00:00:01 INFO  [ise-psc] RADIUS Policy Service listening on UDP/1812, UDP/1813; TACACS+ TCP/49.`);
 if(/^show\s+ise\s+radius-clients$/i.test(raw)){const cs=d.net?.services?.aaa?.clients??[];return out(cs.length?['NAD Name         IP Address       Shared Secret','---------------  ---------------  -------------',...cs.map(c=>`${c.name.padEnd(15)}  ${c.ip.padEnd(15)}  ${c.key}`)].join('\n'):'No RADIUS network access devices configured.');}
 if(/^show\s+ise\s+users$/i.test(raw)){const us=d.net?.services?.aaa?.users??[];return out(us.length?['Username         VLAN    Privilege','---------------  ------  ---------',...us.map(u=>`${u.name.padEnd(15)}  ${String(u.vlan??'-').padEnd(6)}  ${u.privilege??15}`)].join('\n'):'No ISE internal identity users configured.');}
 if(/^show\s+ise\s+mab$/i.test(raw)){const ms=d.net?.services?.aaa?.mab??[];return out(ms.length?ms.map(x=>`${x.mac}  VLAN ${x.vlan??'default'}`).join('\n'):'No MAB endpoints configured.');}
 if(/^show\s+ise\s+sessions$/i.test(raw)){const us=d.net?.services?.aaa?.users??[],ms=d.net?.services?.aaa?.mab??[];return out([`Active RADIUS/802.1X & MAB Sessions: ${us.length+ms.length}`,...us.map((u,i)=>`  Session-${1001+i}  Identity=${u.name.padEnd(14)}  Method=DOT1X   VLAN=${u.vlan??1}   Status=Authz-Success`),...ms.map((x,i)=>`  Session-${2001+i}  Endpoint=${x.mac.padEnd(14)}  Method=MAB     VLAN=${x.vlan??1}   Status=Authz-Success`)].join('\n'));}
 if(/^show\s+ise\s+posture$/i.test(raw))return out('ISE Posture Service: Enabled\nDefault Posture Policy: Compliant -> PermitAccess, NonCompliant -> Quarantine-VLAN');
 if(/^show\s+ise\s+trustsec$/i.test(raw))return out('Cisco TrustSec (SGT) Matrix:\n  SGT 2  (TrustSec_Devices)   SGT 4  (Employees)   SGT 16 (Contractors)   SGT 255 (Quarantine)\n  XP/SXPv4 Listener: Enabled (TCP/64999)');
 if(/^show\s+clock$/i.test(raw))return out(new Date().toUTCString());
 if(/^show\s+uptime$/i.test(raw))return out(uptimeOf(d).text);
 if(/^show\s+timezone$/i.test(raw))return out('UTC');
 if(/^show\s+cpu$/i.test(raw))return out('Processor 0: Intel(R) Xeon(R) Silver 4314 CPU @ 2.40GHz (16 cores / 32 threads)\nCPU utilization: user 4.1%, system 1.8%, idle 94.1%');
 if(/^show\s+memory$/i.test(raw))return out('Total memory:   65536 MB\nUsed memory:    18432 MB (28%)\nFree memory:    47104 MB (72%)');
 if(/^show\s+disks$/i.test(raw))return out('disk: /dev/sda (RAID-1 2x 600GB SAS)\n  /           64 GB   24% used\n  /opt       480 GB   19% used (ISE DB & Logs)');
 if(/^show\s+inventory$/i.test(raw))return out(`NAME: "SNS-3615-K9 chassis", DESCR: "Cisco Secure Network Server 3615"\nPID: SNS-3615-K9, VID: V02, SN: ${serialOf(d,'FCH')}`);
 if(/^show\s+udi$/i.test(raw))return out(`PID: SNS-3615-K9\nSN:  ${serialOf(d,'FCH')}`);
 if(/^show\s+ports$/i.test(raw))return out(['tcp 0.0.0.0:22   LISTEN (sshd)','tcp 0.0.0.0:443  LISTEN (ise-admin-https)','tcp 0.0.0.0:49   LISTEN (ise-tacacs+)','udp 0.0.0.0:1812 UNCONN (ise-radius-auth)','udp 0.0.0.0:1813 UNCONN (ise-radius-acct)','tcp 0.0.0.0:8910 LISTEN (pxgrid)'].join('\n'));
 if(/^show\s+tech-support$/i.test(raw))return out(`=== Cisco ADE-OS / ISE 3.3 Tech-Support Summary (${hostLabel(d)}) ===\nPID: SNS-3615-K9  SN: ${serialOf(d,'FCH')}  Uptime: ${uptimeOf(d).text}\n${iseRunning(d)}`);
 if(/^show\s+repository$/i.test(raw))return out('Repository Name    Protocol   Server / Path\n-----------------  ---------  -------------------------\nlocaldisk          disk:      /localdisk');
 if(/^show\s+backup\s+status$/i.test(raw))return out('%% Configuration backup status: no active backup in progress (last backup: SUCCESS)');
 if(/^show\s+restore\s+status$/i.test(raw))return out('%% Restore status: no restore operation in progress');
 if(/^show\s+crypto\s+key\s+mypubkey\s+rsa$/i.test(raw))return out(`Key pair was generated at: 00:00:05 UTC\nKey name: ${hostLabel(d)}.ise.local\nKey type: RSA-2048`);
 if(/^show\s+arp$/i.test(raw))return out((rt?.arp(b,d.id)??[]).map(a=>`? (${a.ip}) at ${fmtMac(a.mac)} [ether] on GigabitEthernet0`).join('\n')||'(ARP cache empty)');
 if(/^show\s+users$/i.test(raw))return out('USERNAME    ROLE      TTY       LOGIN TIME\nadmin       Admin     pts/0     active');
 return out(`% Invalid command '${raw}'`);
}

// ================================================================ 3. Cradlepoint E3000-C18B (NetCloud OS)
export function netcloudPrompt(d:Device):string{return `[admin@${hostLabel(d)}: /]$`;}
export function netcloudRunning(d:Device):string{
 const n=d.net??{},nc=((n as {netcloud?:{apn?:string}}).netcloud)??{},apn=((n as {ncApn?:string}).ncApn)??nc.apn??'broadband';
 return JSON.stringify({system:{system_id:hostLabel(d)},lan:n.ifaces?.Cu3?.ip?`${n.ifaces.Cu3.ip}/${mask2len(n.ifaces.Cu3.mask||'255.255.255.0')}`:'192.168.0.1/24',wan:{primary:n.ifaces?.Cu1?.ip?`${n.ifaces.Cu1.ip}/${mask2len(n.ifaces.Cu1.mask||'255.255.255.252')}`:null,cellular:n.ifaces?.Cu2?.ip?`${n.ifaces.Cu2.ip}/${mask2len(n.ifaces.Cu2.mask||'255.255.255.252')}`:null,apn}},null,2);
}

export function runNetcloud(b:Board,d:Device,s0:CliSession,raw0:string,rt?:NetRuntime):CliResult{
 const s=pushHist(s0,raw0),raw=raw0.trim();
 if(!raw||raw.startsWith('#'))return {board:b,session:s,output:''};
 const out=(output:string,nb=b,ns=s,events?:CliResult['events']):CliResult=>({board:nb,session:ns,output,...(events?{events}:{})});
 if(/^(\?|help)$/i.test(raw))return out('NetCloud OS CLI: status system | status wan | status modem | status lan | route | arp | get config | set config/system/system_id <NAME> | set config/lan/ip_address <CIDR> | set config/wan/primary <CIDR> gw <IP> | set config/wan/cellular [apn <APN>] ip <CIDR> gw <IP> [metric <M>] | save | ping <DST> | traceroute <DST>');
 if(raw==='exit'||raw==='quit')return out('');
 let m=raw.match(/^ping\s+(\S+)$/i);if(m){const r=pingFmt(b,d,m[1],rt);return out(r.output,b,s,r.events);}
 m=raw.match(/^traceroute\s+(\S+)$/i);if(m){const r=traceFmt(b,d,m[1],rt);return out(r.output,b,s,r.events);}
 if(raw==='arp')return out((rt?.arp(b,d.id)??[]).map(a=>`${a.ip.padEnd(16)} ${a.mac}  ${a.iface}`).join('\n')||'(empty)');
 if(raw==='route'){const rs=rt?.routes(b,d.id)??[];return out(['Destination        Gateway            Iface     Metric',...rs.map(r=>`${`${r.prefix}/${mask2len(r.mask)}`.padEnd(18)} ${(r.nextHop??'0.0.0.0').padEnd(18)} ${(r.iface??'-').padEnd(9)} ${r.ad}`)].join('\n'));}
 if(/^status(\s+system)?$/i.test(raw))return out(`Product: Cradlepoint E3000-C18B\nNetCloud OS: ${runningImage(d)?.version??'7.24.90'}\nSystem ID: ${hostLabel(d)}\nSerial: ${serialOf(d,'CP2')}\nUptime: ${uptimeOf(d).text}`);
 if(/^status\s+modem$/i.test(raw)){
  const cellUp=linkUp(b,d,'Cu2');
  const apn=((d.net as {ncApn?:string}|undefined)?.ncApn)??'broadband';
  return out([`Modem: Cradlepoint 5G Wideband Adapter, controlled over wan2 (internal modem: Cat 18 LTE, dual SIM, standby)`,`  SIM1 State   : ${cellUp?'READY (Connected)':'READY (Standby)'}`,`  Technology   : 5G NR SA / n78 (3500 MHz)`,`  APN          : ${apn}`,`  RSRP         : -78 dBm (Excellent)`,`  RSRQ         : -9 dB`,`  SINR         : 21.4 dB`,`  IPv4 Address : ${d.net?.ifaces?.Cu2?.ip??'unassigned'}`].join('\n'));
 }
 if(/^status\s+wan$/i.test(raw)){
  const w1Up=linkUp(b,d,'Cu1'),w2Up=linkUp(b,d,'Cu2');
  const w1Ip=d.net?.ifaces?.Cu1?.ip??'unassigned',w2Ip=d.net?.ifaces?.Cu2?.ip??'unassigned';
  const active=w1Up&&w1Ip!=='unassigned'?'wan1 (Primary Ethernet 2.5G)':w2Up&&w2Ip!=='unassigned'?'wan2 (5G adapter, cellular failover)':'none';
  return out([`Active WAN Profile : ${active}`,`  1. wan1 (Ethernet 2.5G) : ${w1Up?'connected':'disconnected'}  ip=${w1Ip}`,`  2. wan2 (5G adapter)    : ${w2Up?'standby/ready':'disconnected'}  ip=${w2Ip}`].join('\n'));
 }
 if(/^status\s+(lan|ethernet)$/i.test(raw)||/^lan$/i.test(raw)){
  const lanIp=d.net?.ifaces?.Cu3?.ip??d.net?.svis?.['1']?.ip??'unassigned';
  return out(`Primary LAN: ${lanIp}  Ports lan1..lan8 (${ports(d).filter(p=>/^Cu([3-9]|10)$/.test(p)&&linkUp(b,d,p)).length}/8 link up)`);
 }
 if(/^wan$/i.test(raw))return runNetcloud(b,d,s0,'status wan',rt);
 if(/^version$/i.test(raw))return out(`NetCloud OS ${runningImage(d)?.version??'7.24.90'} (Cradlepoint E3000-C18B, Serial ${serialOf(d,'CP2')})`);
 if(/^uptime$/i.test(raw))return out(uptimeOf(d).text);
 if(/^reboot$/i.test(raw))return out('System reboot scheduled ...');
 if(/^(interfaces|devices)$/i.test(raw))return out(ports(d).filter(p=>p!=='Mgmt0').map(p=>`${cliName(d,p).padEnd(10)} ${(d.disabled.includes(p)?'disabled':linkUp(b,d,p)?'up':'down').padEnd(10)} ${d.net?.ifaces?.[p]?.ip??'unassigned'}`).join('\n'));
 if(/^log$/i.test(raw))return out(`${new Date().toISOString()} [INFO] wan-mgr: E3000-C18B Dual-WAN health monitor active`);
 if(/^dns$/i.test(raw))return out(`DNS Servers: ${(d.net?.nameServers??['8.8.8.8','1.1.1.1']).join(', ')}`);
 if(/^lldp$/i.test(raw)){const ns=neighbors(b,d);return out(ns.length?ns.map(x=>`${cliName(d,x.p)} -> ${hostLabel(x.peer)} (${cliName(x.peer,x.peerPort)})`).join('\n'):'No LLDP neighbors.');}
 if(/^status\s+vpn$/i.test(raw)){const ts=d.net?.vpn?.ipsec??[];return out(ts.length?ts.map(t=>`Tunnel ${t.name}: peer ${t.peer} state=${t.shutdown?'down':'up'} (IKEv${t.ike.version})`).join('\n'):'IPsec / AutoVPN Tunnels: 0 configured');}
 if(/^status\s+bgp$/i.test(raw)){const bg=d.net?.bgp;return out(bg?`BGP AS ${bg.asn} Router-ID ${bg.routerId??'0.0.0.0'} — Neighbors: ${bg.neighbors.map(x=>`${x.ip} (AS ${x.remoteAs})`).join(', ')||'none'}`:'BGP: disabled');}
 if(/^status\s+ospf$/i.test(raw)){const nb=rt?.ospfNeighbors(b,d.id)??[];return out(d.net?.ospf?`OSPF Process ${d.net.ospf.pid}: ${nb.length} neighbor(s) (${nb.map(x=>`${x.routerId} ${x.state}`).join(', ')||'none'})`:'OSPF: disabled');}
 if(/^status\s+dhcp$/i.test(raw)){const ps=d.net?.dhcpPools??[];return out(ps.length?ps.map(p=>`Pool ${p.name}: ${p.network}/${mask2len(p.mask)} gw ${p.gateway??'-'}`).join('\n'):'DHCP Server: enabled on Primary LAN (192.168.0.100-192.168.0.200)');}
 if(/^status\s+firewall$/i.test(raw))return out(`Zone Firewall: Stateful NAT/SPI active (${Object.keys(d.net?.acls??{}).length} policy sets)`);
 if(/^status\s+gps$/i.test(raw))return out('GNSS / GPS Receiver: 3D Fix (8 satellites)  Lat: 40.7608 N  Lon: 111.8910 W  HDOP: 0.9');
 if(/^status\s+wifi$/i.test(raw)){const ss=d.net?.ssids??[];return out(`Wi-Fi 6 (802.11ax Dual-Band 2.4/5 GHz): ${ss.length?ss.map(x=>`${x.name} (${x.security})`).join(', '):'Radio Ready (0 custom SSIDs)'}`);}
 if(/^status\s+ntp$/i.test(raw))return out(`NTP Client: Synchronized (${(d.net?.services?.ntp?.servers??['pool.ntp.org']).join(', ')})`);
 if(/^get(\s+config.*)?$/i.test(raw)){
  return out(JSON.stringify({system:{system_id:hostLabel(d)},lan:{ip_address:d.net?.ifaces?.Cu3?.ip??null},wan:{primary:d.net?.ifaces?.Cu1?.ip??null,cellular:d.net?.ifaces?.Cu2?.ip??null,apn:((d.net as {ncApn?:string}|undefined)?.ncApn)??'broadband'}},null,2));
 }
 if(raw==='save'){const n=cloneNet(d);n.saved=true;return out('Configuration saved to flash.',patchDevice(b,d.id,{net:n}));}
 m=raw.match(/^set\s+\/?config\/system\/system_id\s+"?([A-Za-z0-9._-]+)"?$/i);
 if(m){const n=cloneNet(d);(n as {hostname?:string}).hostname=m[1];return out(`system_id = "${m[1]}"`,patchDevice(b,d.id,{name:m[1],net:n}));}
 m=raw.match(/^set\s+\/?config\/lan\/(?:0\/)?ip_address\s+(\S+)$/i);
 if(m){
  const cd=isIp(m[1])?{ip:m[1],mask:'255.255.255.0'}:parseCidr(m[1]);if(!cd)return out(`Invalid CIDR "${m[1]}"`);
  const n=cloneNet(d);n.ifaces??={};
  n.ifaces.Cu3={...(n.ifaces.Cu3??{}),ip:cd.ip,mask:cd.mask,nat:'inside'};
  return out(`lan.ip_address = "${m[1]}"`,patchDevice(b,d.id,{net:n,disabled:d.disabled.filter(x=>x!=='Cu3')}));
 }
 m=raw.match(/^(?:set\s+\/?config\/routing\/routes\/\d+\s+|route\s+add\s+)(\S+)\s+(?:gw|gateway)\s+(\S+)(?:\s+metric\s+(\d+))?$/i);
 if(m){
  const cd=parseCidr(m[1]);if(!cd||!isIp(m[2]))return out(`Invalid route "${m[1]}" gw "${m[2]}"`);
  const ad=m[3]?Number(m[3]):1;const n=cloneNet(d);
  n.routes=(n.routes??[]).filter(r=>!(r.prefix===netOf(cd.ip,cd.mask)&&r.mask===cd.mask&&r.nextHop===m![2]));
  n.routes.push({prefix:netOf(cd.ip,cd.mask),mask:cd.mask,nextHop:m[2],ad});
  return out(`route ${netOf(cd.ip,cd.mask)}/${mask2len(cd.mask)} via ${m[2]}`,patchDevice(b,d.id,{net:n}));
 }
 m=raw.match(/^set\s+\/?config\/interfaces\/(\S+)\/(description|disabled|ip_address)\s+"?([^"]*)"?$/i);
 if(m){
  const p=resolveIf(d,m[1]);if(!p)return out(`Unknown interface "${m[1]}"`);
  const fld=m[2].toLowerCase(),val=m[3].trim();
  const n=cloneNet(d);n.ifaces??={};
  if(fld==='description'){if(val)n.ifaces[p]={...(n.ifaces[p]??{}),description:val};else if(n.ifaces[p])delete n.ifaces[p].description;return out(`${m[1]}.description = "${val}"`,patchDevice(b,d.id,{net:n}));}
  if(fld==='ip_address'){
   if(!val||/^(none|0\.0\.0\.0(?:\/0)?|-)$/i.test(val)){if(n.ifaces[p]){delete n.ifaces[p].ip;delete n.ifaces[p].mask;}return out(`${m[1]}.ip_address = ""`,patchDevice(b,d.id,{net:n}));}
   const cd=isIp(val)?{ip:val,mask:'255.255.255.0'}:parseCidr(val);if(!cd)return out(`Invalid CIDR "${val}"`);
   n.ifaces[p]={...(n.ifaces[p]??{}),ip:cd.ip,mask:cd.mask,...(p==='Cu1'?{nat:'outside' as const}:p==='Cu3'?{nat:'inside' as const}:{})};
   return out(`${m[1]}.ip_address = "${val}"`,patchDevice(b,d.id,{net:n,disabled:d.disabled.filter(x=>x!==p)}));
  }
  const off=/^(true|1|yes|down)$/i.test(val);
  return out(`${m[1]}.disabled = ${off}`,patchDevice(b,d.id,{disabled:off?[...new Set([...d.disabled,p])]:d.disabled.filter(x=>x!==p)}));
 }
 m=raw.match(/^set\s+\/?config\/wan\/primary\s+(\S+)(?:\s+gw\s+(\S+))?$/i);
 if(m){
  const cd=parseCidr(m[1]);if(!cd||(m[2]&&!isIp(m[2])))return out('Invalid primary WAN CIDR or gateway');
  const n=cloneNet(d);n.ifaces??={};n.ifaces.Cu1={...(n.ifaces.Cu1??{}),ip:cd.ip,mask:cd.mask,nat:'outside'};
  if(m[2]){
   n.routes=(n.routes??[]).filter(r=>!(r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0'&&(r.ad??1)===1));
   n.routes.push({prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:m[2],ad:1});
  }
  n.acls??={};n.acls.NC_NAT={type:'standard',rules:[{seq:10,action:'permit',src:'any'}]};
  n.nat={...(n.nat??{}),overload:{acl:'NC_NAT',iface:'wan1'}};
  n.natRules=[{acl:'NC_NAT',iface:'wan1',overload:true},{acl:'NC_NAT',iface:'wan2',overload:true}];
  return out(`wan.primary = "${m[1]}"${m[2]?` gw "${m[2]}" (AD 1)`:''}`,patchDevice(b,d.id,{net:n,disabled:d.disabled.filter(x=>x!=='Cu1')}));
 }
 m=raw.match(/^set\s+config\/wan\/cellular(?:\s+apn\s+(\S+))?\s+ip\s+(\S+)\s+gw\s+(\S+)(?:\s+metric\s+(\d+))?$/i);
 if(m){
  const apn=m[1]??'broadband',cd=parseCidr(m[2]),gw=m[3],ad=Number(m[4]??50);
  if(!cd||!isIp(gw))return out('Invalid cellular WAN CIDR or gateway');
  const n=cloneNet(d) as ReturnType<typeof cloneNet>&{ncApn?:string};
  n.ncApn=apn;n.ifaces??={};n.ifaces.Cu2={...(n.ifaces.Cu2??{}),ip:cd.ip,mask:cd.mask,nat:'outside'};
  n.routes=(n.routes??[]).filter(r=>!(r.prefix==='0.0.0.0'&&r.mask==='0.0.0.0'&&r.nextHop===gw));
  n.routes.push({prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:gw,ad});
  n.acls??={};n.acls.NC_NAT={type:'standard',rules:[{seq:10,action:'permit',src:'any'}]};
  n.natRules=[{acl:'NC_NAT',iface:'wan1',overload:true},{acl:'NC_NAT',iface:'wan2',overload:true}];
  return out(`wan.cellular = "${m[2]}" gw "${gw}" apn "${apn}" (backup AD ${ad})`,patchDevice(b,d.id,{net:n,disabled:d.disabled.filter(x=>x!=='Cu2')}));
 }
 return out(`Unknown command: ${raw}`);
}

// ================================================================ 4. MikroTik CCR2004-16G-2S+ (RouterOS v7)
export function routerOsPrompt(d:Device):string{return `[admin@${hostLabel(d)}] >`;}

const rosArgs=(s:string):Record<string,string>=>{
 const kv:Record<string,string>={};
 for(const m of s.matchAll(/([a-zA-Z0-9._-]+)=("[^"]*"|\S+)/g))kv[m[1].toLowerCase()]=m[2].replace(/^"|"$/g,'');
 return kv;
};

export function routerOsExport(d:Device):string{
 const n=d.net??{},rv=((n as {rosVlans?:Record<string,string>}).rosVlans)??{};
 const L=[`# RouterOS ${runningImage(d)?.version??'7.16.1'}`,`# model = CCR2004-16G-2S+`,`/system identity set name=${hostLabel(d)}`];
 for(const [v,nm] of Object.entries(n.vlans??{}))L.push(`/interface vlan add interface=${rv[v]??'ether1'} name=${nm||`vlan${v}`} vlan-id=${v}`);
 for(const p of ports(d).filter(x=>x!=='Mgmt0')){const ic=n.ifaces?.[p],dis=d.disabled.includes(p);if(ic?.description||dis)L.push(`/interface ethernet set [ find default-name=${cliName(d,p)} ]${ic?.description?` comment="${ic.description}"`:''}${dis?' disabled=yes':''}`);}
 for(const p of ports(d).filter(x=>x!=='Mgmt0')){const ic=n.ifaces?.[p];if(ic?.ip&&ic?.mask)L.push(`/ip address add address=${ic.ip}/${mask2len(ic.mask)} interface=${cliName(d,p)}`);for(const a of ic?.ipv6?.addresses??[])L.push(`/ipv6 address add address=${a.addr}/${a.len} interface=${cliName(d,p)}`);}
 for(const [k,lb] of Object.entries(n.loopbacks??{}))if(lb.ip)L.push(`/ip address add address=${lb.ip}/${mask2len(lb.mask||'255.255.255.255')} interface=lo${k==='0'?'':k}`);
 for(const r of n.routes??[])L.push(`/ip route add dst-address=${r.prefix}/${mask2len(r.mask)} gateway=${r.nextHop}${r.ad&&r.ad!==1?` distance=${r.ad}`:''}`);
 if(n.nat?.overload)L.push(`/ip firewall nat add chain=srcnat out-interface=${n.nat.overload.iface} action=masquerade`);
 for(const [ak,ac] of Object.entries(n.acls??{}))if(ak!=='ROS_NAT')for(const r of ac.rules)L.push(`/ip firewall filter add chain=forward action=${r.action==='permit'?'accept':'drop'}${r.proto?` protocol=${r.proto}`:''}${r.src&&r.src!=='any'?` src-address=${r.src}`:''}${r.dst&&r.dst!=='any'?` dst-address=${r.dst}`:''}`);
 if(n.services?.ntp?.servers?.length)L.push(`/system ntp client set enabled=yes servers=${n.services.ntp.servers.join(',')}`);
 for(const u of n.users??[])L.push(`/user add name=${u.name} group=${(u.privilege??15)>=15?'full':'read'}`);
 if(n.ospf){L.push(`/routing ospf instance add name=default${n.ospf.routerId?` router-id=${n.ospf.routerId}`:''}`);for(const p of ports(d).filter(x=>x!=='Mgmt0')){const oa=n.ifaces?.[p]?.ospfArea;if(oa)L.push(`/routing ospf interface-template add interfaces=${cliName(d,p)} area=${typeof oa==='number'?oa:oa.area}${(n.ospf.passive??[]).includes(cliName(d,p))?' passive':''}`);}for(const [k,lb] of Object.entries(n.loopbacks??{})){const oa=(lb as {ospfArea?:number|{pid:number;area:number}}).ospfArea;if(oa!==undefined)L.push(`/routing ospf interface-template add interfaces=lo${k==='0'?'':k} area=${typeof oa==='number'?oa:oa.area}`);}for(const [v,sv] of Object.entries(n.svis??{})){const oa=(sv as {ospfArea?:number|{pid:number;area:number}}).ospfArea;if(oa!==undefined)L.push(`/routing ospf interface-template add interfaces=vlan${v} area=${typeof oa==='number'?oa:oa.area}`);}}
 if(n.bgp){for(const nb of n.bgp.neighbors)L.push(`/routing bgp connection add name=peer-${nb.ip} local.as=${n.bgp.asn} remote.address=${nb.ip} remote.as=${nb.remoteAs}`);}
 if(n.isis?.net){L.push(`/routing isis instance add name=${n.isis.tag??'default'} system-id=${n.isis.net} level=${n.isis.isType??'level-1-2'}`);for(const p of ports(d).filter(x=>x!=='Mgmt0')){const is=n.ifaces?.[p]?.isis;if(is)L.push(`/routing isis interface-template add interfaces=${cliName(d,p)}${is.network==='point-to-point'?' type=ptp':''}${is.passive?' passive':''}`);}}
 return L.join('\n');
}

export function runRouterOs(b:Board,d:Device,s0:CliSession,raw0:string,rt?:NetRuntime):CliResult{
 const s=pushHist(s0,raw0),raw=raw0.trim();
 if(!raw||raw.startsWith('#'))return {board:b,session:s,output:''};
 const out=(output:string,nb=b,ns=s,events?:CliResult['events']):CliResult=>({board:nb,session:ns,output,...(events?{events}:{})});
 if(/^(\?|help)$/i.test(raw))return out('RouterOS v7 commands: /system resource print | /system identity set name=<N> | /interface print | /ip address add address=<CIDR> interface=<ether1|lo> | /ip address print | /ip route add dst-address=<CIDR> gateway=<IP> [distance=<D>] | /ip route print | /ip firewall nat add chain=srcnat out-interface=<IF> action=masquerade | /routing ospf ... | /routing bgp ... | /routing isis ... | /ping <IP> | /tool traceroute <IP> | /export');
 if(raw==='quit'||raw==='/quit'||raw==='exit')return out('');

 const cmd=raw.startsWith('/')?raw:'/'+raw;
 let m=cmd.match(/^\/ping\s+(\S+)(?:\s+count=(\d+))?$/i);
 if(m){const r=pingFmt(b,d,m[1],rt,Number(m[2]||4));return out(r.output,b,s,r.events);}
 m=cmd.match(/^\/tool\s+traceroute\s+(\S+)$/i);
 if(m){const r=traceFmt(b,d,m[1],rt);return out(r.output,b,s,r.events);}

 if(/^\/export(\s+(compact|terse))?$/i.test(cmd)){const n=cloneNet(d);n.saved=true;return out(routerOsExport(d),patchDevice(b,d.id,{net:n}));}
 if(/^\/system\s+resource\s+print$/i.test(cmd))return out(`                   uptime: ${uptimeOf(d).text}\n                  version: ${runningImage(d)?.version??'7.16.1'} (stable)\n               build-time: Oct/10/2024 12:00:00\n              total-memory: 4096.0MiB\n                      cpu: ARM64\n                cpu-count: 4\n            architecture-name: arm64\n               board-name: CCR2004-16G-2S+\n                 platform: MikroTik`);
 if(/^\/system\s+routerboard\s+print$/i.test(cmd))return out(`       routerboard: yes\n             model: CCR2004-16G-2S+\n     serial-number: ${serialOf(d,'HE5')}\n     firmware-type: al64\n  current-firmware: 7.16.1`);
 if(/^\/system\s+identity\s+print$/i.test(cmd))return out(`  name: ${hostLabel(d)}`);
 if(/^\/system\s+identity\s+set\b/i.test(cmd)){const kv=rosArgs(cmd);if(!kv.name)return out('failure: name required');const n=cloneNet(d);(n as {hostname?:string}).hostname=kv.name;return out('',patchDevice(b,d.id,{name:kv.name,net:n}));}

 if(/^\/interface\s+print/i.test(cmd)){
  const rows=ports(d).filter(p=>p!=='Mgmt0').map((p,i)=>{const desc=d.net?.ifaces?.[p]?.description;return `${desc?` ;;; ${desc}\n`:''} ${String(i).padStart(2)} ${d.disabled.includes(p)?'X':linkUp(b,d,p)?'R':' '} ${cliName(d,p).padEnd(16)} ether     1500`;});
  return out(['Flags: X - DISABLED, R - RUNNING',' #   NAME             TYPE       MTU',...rows].join('\n'));
 }
 if(/^\/interface\s+(?:ethernet\s+)?(set|disable|enable)\b/i.test(cmd)){
  const act=cmd.match(/^\/interface\s+(?:ethernet\s+)?(set|disable|enable)\b/i)![1].toLowerCase();
  const findM=cmd.match(/\[\s*find\s+(?:default-)?name=("?)([^"\]\s]+)\1\s*\]/i);
  const stripped=cmd.replace(/^\/interface\s+(?:ethernet\s+)?(?:set|disable|enable)\s+/i,'').replace(/\[\s*find[^\]]*\]\s*/i,'');
  const kv=rosArgs(stripped);
  const posIf=!findM?stripped.split(/\s+/).find(t=>t&&!t.includes('=')):undefined;
  const ifName=findM?.[2]??kv.numbers??posIf;
  const p=ifName?resolveIf(d,ifName):undefined;
  if(!p)return out(`input does not match any value of interface (${ifName??''})`);
  const n=cloneNet(d);n.ifaces??={};const ic={...(n.ifaces[p]??{})};
  if(kv.comment!==undefined)ic.description=kv.comment||undefined;
  n.ifaces[p]=ic;
  let dis=d.disabled;
  if(act==='disable'||/^(yes|true)$/i.test(kv.disabled??''))dis=[...new Set([...d.disabled,p])];
  else if(act==='enable'||/^(no|false)$/i.test(kv.disabled??''))dis=d.disabled.filter(x=>x!==p);
  return out('',patchDevice(b,d.id,{net:n,disabled:dis}));
 }
 if(/^\/ip\s+address\s+print$/i.test(cmd)){
  const rows:string[]=[];let idx=0;
  for(const p of ports(d)){const ic=d.net?.ifaces?.[p];if(ic?.ip&&ic?.mask)rows.push(` ${String(idx++).padStart(2)}   ${`${ic.ip}/${mask2len(ic.mask)}`.padEnd(18)} ${netOf(ic.ip,ic.mask).padEnd(16)} ${cliName(d,p)}`);}
  for(const [k,lb] of Object.entries(d.net?.loopbacks??{}))if(lb.ip)rows.push(` ${String(idx++).padStart(2)}   ${`${lb.ip}/${mask2len(lb.mask||'255.255.255.255')}`.padEnd(18)} ${lb.ip.padEnd(16)} lo${k==='0'?'':k}`);
  return out(['Columns: ADDRESS, NETWORK, INTERFACE',' #   ADDRESS            NETWORK          INTERFACE',...rows].join('\n'));
 }
 if(/^\/ip\s+address\s+add\b/i.test(cmd)){
  const kv=rosArgs(cmd);const cd=kv.address?parseCidr(kv.address):undefined;
  if(!cd||!kv.interface)return out('failure: address=<ip/len> and interface=<name> required');
  const n=cloneNet(d);
  if(/^lo(\d*)$/i.test(kv.interface)){const k=kv.interface.slice(2)||'0';n.loopbacks??={};n.loopbacks[k]={...(n.loopbacks[k]??{}),ip:cd.ip,mask:cd.mask};return out('',patchDevice(b,d.id,{net:n}));}
  const p=resolveIf(d,kv.interface);if(!p)return out(`input does not match any value of interface (${kv.interface})`);
  n.ifaces??={};n.ifaces[p]={...(n.ifaces[p]??{}),ip:cd.ip,mask:cd.mask};
  return out('',patchDevice(b,d.id,{net:n,disabled:d.disabled.filter(x=>x!==p)}));
 }
 if(/^\/ip\s+address\s+remove\b/i.test(cmd)){
  const n=cloneNet(d);
  const loM=cmd.match(/interface=lo(\d*)/i);
  if(loM){delete n.loopbacks?.[loM[1]||'0'];return out('',patchDevice(b,d.id,{net:n}));}
  const ifM=cmd.match(/interface=([^\s\]]+)/i);
  const p=ifM?resolveIf(d,ifM[1]):undefined;
  if(p&&n.ifaces?.[p]){delete n.ifaces[p].ip;delete n.ifaces[p].mask;}
  return out('',patchDevice(b,d.id,{net:n}));
 }
 if(/^\/ip\s+route\s+print$/i.test(cmd)){
  const rs=(rt?.routes(b,d.id)??[]).filter(r=>r.code!=='L');
  const rFlag=(c:string)=>c==='C'?'Ac':c.startsWith('S')?'As':c.startsWith('O')?'DAo':c==='B'?'DAb':c.startsWith('R')?'DAr':c.startsWith('D')?'DAe':c.startsWith('i')?'DAi':'DA';
  return out(['Flags: D - DYNAMIC; A - ACTIVE; c - CONNECT, s - STATIC, o - OSPF, b - BGP, i - ISIS, r - RIP','Columns: DST-ADDRESS, GATEWAY, DISTANCE',...rs.map((r,i)=>` ${String(i).padStart(2)}  ${rFlag(r.code).padEnd(3)} ${`${r.prefix}/${mask2len(r.mask)}`.padEnd(19)} ${(r.nextHop??r.iface??'-').padEnd(17)} ${r.ad}`)].join('\n'));
 }
 if(/^\/ip\s+route\s+add\b/i.test(cmd)){
  const kv=rosArgs(cmd);const dst=kv['dst-address']??'0.0.0.0/0';const cd=parseCidr(dst);const gw=kv.gateway;
  if(!cd||!gw||!isIp(gw))return out('failure: valid dst-address and gateway required');
  const ad=kv.distance?Number(kv.distance):1;
  const n=cloneNet(d);n.routes=(n.routes??[]).filter(r=>!(r.prefix===netOf(cd.ip,cd.mask)&&r.mask===cd.mask&&r.nextHop===gw));
  n.routes.push({prefix:netOf(cd.ip,cd.mask),mask:cd.mask,nextHop:gw,ad});
  return out('',patchDevice(b,d.id,{net:n}));
 }
 if(/^\/ip\s+route\s+remove\b/i.test(cmd)){
  const dstM=cmd.match(/dst-address=([^\s\]]+)/i),gwM=cmd.match(/gateway=([^\s\]]+)/i);
  const cd=dstM?parseCidr(dstM[1]):undefined;
  const n=cloneNet(d);
  if(cd)n.routes=(n.routes??[]).filter(r=>!(r.prefix===netOf(cd.ip,cd.mask)&&r.mask===cd.mask&&(!gwM||r.nextHop===gwM[1])));
  return out('',patchDevice(b,d.id,{net:n}));
 }
 if(/^\/ip\s+dns\s+set\b/i.test(cmd)){const kv=rosArgs(cmd);if(!kv.servers||!isIp(kv.servers))return out('failure: invalid servers');const n=cloneNet(d);n.nameServers=[kv.servers];return out('',patchDevice(b,d.id,{net:n}));}
 if(/^\/ip\s+dns\s+print$/i.test(cmd))return out(`  servers: ${(d.net?.nameServers??[]).join(',')}`);
 if(/^\/ip\s+arp\s+print$/i.test(cmd))return out((rt?.arp(b,d.id)??[]).map((a,i)=>` ${i} DC ${a.ip.padEnd(16)} ${a.mac}  ${a.iface}`).join('\n')||'(empty)');
 if(/^\/ip\s+firewall\s+nat\s+add\b/i.test(cmd)){
  const kv=rosArgs(cmd);const outIf=kv['out-interface'];
  if(kv.chain==='srcnat'&&kv.action==='masquerade'&&outIf){
   const p=resolveIf(d,outIf);if(!p)return out(`input does not match any value of out-interface (${outIf})`);
   const n=cloneNet(d);n.ifaces??={};
   for(const q of ports(d))if(n.ifaces[q]?.ip)n.ifaces[q]={...n.ifaces[q],nat:q===p?'outside':'inside'};
   n.acls??={};n.acls.ROS_NAT={type:'standard',rules:[{seq:10,action:'permit',src:'any'}]};
   n.nat={...(n.nat??{}),overload:{acl:'ROS_NAT',iface:cliName(d,p)}};
   return out('',patchDevice(b,d.id,{net:n}));
  }
  return out('');
 }
 if(/^\/ip\s+firewall\s+nat\s+print$/i.test(cmd))return out(d.net?.nat?.overload?` 0    chain=srcnat action=masquerade out-interface=${d.net.nat.overload.iface}`:'Flags: X - disabled');
 if(/^\/routing\s+ospf\s+instance\s+add\b/i.test(cmd)){const kv=rosArgs(cmd);const n=cloneNet(d);n.ospf={...(n.ospf??{pid:1,networks:[]}),...(kv['router-id']?{routerId:kv['router-id']}:{})};return out('',patchDevice(b,d.id,{net:n}));}
 if(/^\/routing\s+ospf\s+area\s+add\b/i.test(cmd))return out('');
 if(/^\/routing\s+ospf\s+interface-template\s+add\b/i.test(cmd)){
  const kv=rosArgs(cmd);const areaNum=kv.area==='backbone'?0:Number((kv.area??'0').replace(/\D+/g,'')||0);
  if(kv.interfaces&&/^lo(\d*)$/i.test(kv.interfaces)){const k=kv.interfaces.slice(2)||'0';const n=cloneNet(d);n.ospf??={pid:1,networks:[]};n.loopbacks??={};const lb=(n.loopbacks[k]??={ip:'',mask:''}) as {ospfArea?:{pid:number;area:number}};lb.ospfArea={pid:1,area:areaNum};return out('',patchDevice(b,d.id,{net:n}));}
  if(kv.interfaces&&/^vlan(\d+)$/i.test(kv.interfaces)){const vid=kv.interfaces.replace(/\D+/g,'');const n=cloneNet(d);n.ospf??={pid:1,networks:[]};n.svis??={};const sv=(n.svis[vid]??={}) as {ospfArea?:{pid:number;area:number}};sv.ospfArea={pid:1,area:areaNum};return out('',patchDevice(b,d.id,{net:n}));}
  const p=kv.interfaces?resolveIf(d,kv.interfaces):undefined;if(!p)return out('failure: valid interfaces=<name> required');
  const n=cloneNet(d);n.ospf??={pid:1,networks:[]};n.ifaces??={};n.ifaces[p]={...(n.ifaces[p]??{}),ospfArea:{pid:1,area:areaNum}};
  if(/\bpassive\b/i.test(cmd))n.ospf.passive=[...new Set([...(n.ospf.passive??[]),cliName(d,p)])];
  return out('',patchDevice(b,d.id,{net:n}));
 }
 if(/^\/routing\s+ospf\s+interface-template\s+remove\b/i.test(cmd)){
  const ifM=cmd.match(/interfaces=([^\s\]]+)/i);
  const n=cloneNet(d);
  if(!ifM){delete n.ospf;for(const ic of Object.values(n.ifaces??{}))delete ic.ospfArea;for(const lb of Object.values(n.loopbacks??{}))delete (lb as {ospfArea?:unknown}).ospfArea;for(const sv of Object.values(n.svis??{}))delete (sv as {ospfArea?:unknown}).ospfArea;return out('',patchDevice(b,d.id,{net:n}));}
  if(/^lo(\d*)$/i.test(ifM[1])){const k=ifM[1].slice(2)||'0';if(n.loopbacks?.[k])delete (n.loopbacks[k] as {ospfArea?:unknown}).ospfArea;return out('',patchDevice(b,d.id,{net:n}));}
  if(/^vlan(\d+)$/i.test(ifM[1])){const vid=ifM[1].replace(/\D+/g,'');if(n.svis?.[vid])delete (n.svis[vid] as {ospfArea?:unknown}).ospfArea;return out('',patchDevice(b,d.id,{net:n}));}
  const p=resolveIf(d,ifM[1]);
  if(p&&n.ifaces?.[p])delete n.ifaces[p].ospfArea;
  return out('',patchDevice(b,d.id,{net:n}));
 }
 if(/^\/routing\s+ospf\s+neighbor\s+print$/i.test(cmd))return out((rt?.ospfNeighbors(b,d.id)??[]).map((x,i)=>` ${i} instance=default router-id=${x.routerId} address=${x.neighbor} interface=${x.iface} state=${x.state}`).join('\n')||'(no OSPF neighbors)');
 if(/^\/routing\s+bgp\s+connection\s+add\b/i.test(cmd)){
  const kv=rosArgs(cmd);const asn=Number(kv['local.as']||65000),rasn=Number(kv['remote.as']||65000),rip=kv['remote.address'];
  if(!rip||!isIp(rip))return out('failure: remote.address required');
  const n=cloneNet(d);n.bgp??={asn,neighbors:[],networks:[]};n.bgp.asn=asn;
  n.bgp.neighbors=[...n.bgp.neighbors.filter(x=>x.ip!==rip),{ip:rip,remoteAs:rasn}];
  return out('',patchDevice(b,d.id,{net:n}));
 }
 if(/^\/routing\s+isis\s+instance\s+add\b/i.test(cmd)){
  const kv=rosArgs(cmd);const net=kv['system-id']??kv.net;if(!net)return out('failure: system-id=<ISO-NET> required');
  const lvRaw=(kv.level??'l1-l2').toLowerCase();
  const isType=lvRaw==='l1'||lvRaw==='level-1'?'level-1':lvRaw==='l2'||lvRaw==='level-2-only'?'level-2-only':'level-1-2';
  const n=cloneNet(d);n.isis={tag:kv.name??'default',net,isType,metricStyle:'wide'};
  return out('',patchDevice(b,d.id,{net:n}));
 }
 if(/^\/routing\s+isis\s+interface-template\s+add\b/i.test(cmd)){
  const kv=rosArgs(cmd);const p=kv.interfaces?resolveIf(d,kv.interfaces):undefined;if(!p)return out('failure: valid interfaces=<name> required');
  const isPtp=kv.type==='ptp'||kv.type==='point-to-point'||/\bpoint-to-point\b/i.test(cmd);
  const n=cloneNet(d);n.ifaces??={};n.ifaces[p]={...(n.ifaces[p]??{}),isis:{tag:n.isis?.tag??'default',...(isPtp?{network:'point-to-point'}:{}),passive:/\bpassive\b/i.test(cmd)}};
  return out('',patchDevice(b,d.id,{net:n}));
 }
 if(/^\/routing\s+isis\s+neighbor\s+print$/i.test(cmd))return out((rt?.isisNeighbors?.(b,d.id)??[]).map((x,i)=>` ${i} system-id=${x.systemId} interface=${x.iface} level=${x.level} state=${x.state}`).join('\n')||'(no IS-IS neighbors)');
 if(/^\/routing\s+isis\s+instance\s+print$/i.test(cmd))return out(d.net?.isis?` 0 name="${d.net.isis.tag??'default'}" system-id=${d.net.isis.net??'none'} level=${d.net.isis.isType??'level-1-2'}`:'(no IS-IS instances)');
 if(/^\/routing\s+bfd\s+session\s+print$/i.test(cmd))return out((rt?.bfdNeighbors?.(b,d.id)??[]).map((x,i)=>` ${i} U remote-address=${x.neighborIp} interface=${x.iface} state=${x.state} uptime=01:12:04`).join('\n')||'(no BFD sessions)');
 if(/^\/routing\s+bgp\s+connection\s+print$/i.test(cmd)){const bg=d.net?.bgp;return out(bg?bg.neighbors.map((nb,i)=>` ${i}   name="peer-${nb.ip}" local.as=${bg.asn} remote.address=${nb.ip} remote.as=${nb.remoteAs}`).join('\n'):'(no BGP connections)');}
 if(/^\/routing\s+bgp\s+session\s+print$/i.test(cmd)){const bg=d.net?.bgp;if(!bg)return out('(no BGP sessions)');const rs=rt?.routes(b,d.id)??[],arp=rt?.arp(b,d.id)??[];return out(bg.neighbors.map((nb,i)=>{const est=arp.some(a=>a.ip===nb.ip)||rs.some(r=>r.nextHop===nb.ip);const pfx=rs.filter(r=>r.code==='B'&&r.nextHop===nb.ip).length;return ` ${i} ${est?'E':' '} name="peer-${nb.ip}" remote.address=${nb.ip} remote.as=${nb.remoteAs} prefix-count=${pfx} uptime=${est?'01:12:04':'0s'}`;}).join('\n'));}
 if(/^\/routing\s+ospf\s+instance\s+print$/i.test(cmd))return out(d.net?.ospf?` 0   name="default" version=2 router-id=${d.net.ospf.routerId??'main'}`:'(no OSPF instances)');
 if(/^\/routing\s+ospf\s+area\s+print$/i.test(cmd))return out(d.net?.ospf?' 0   name="backbone" instance=default area-id=0.0.0.0':'(no OSPF areas)');
 if(/^\/routing\s+ospf\s+interface-template\s+print$/i.test(cmd)){const rows=ports(d).filter(p=>d.net?.ifaces?.[p]?.ospfArea!==undefined).map((p,i)=>{const oa=d.net!.ifaces![p]!.ospfArea;return ` ${i}   interfaces=${cliName(d,p)} area=${typeof oa==='number'?oa:(oa as {area:number}).area}`;});return out(rows.join('\n')||'(no OSPF interface templates)');}
 if(/^\/system\s+clock\s+print$/i.test(cmd)){const now=new Date();return out(`            time: ${now.toTimeString().slice(0,8)}\n            date: ${now.toISOString().slice(0,10)}\n  time-zone-name: UTC`);}
 if(/^\/system\s+health\s+print$/i.test(cmd))return out('Columns: NAME, VALUE, TYPE\n #  NAME              VALUE  TYPE\n 0  cpu-temperature      44  C\n 1  board-temperature    33  C\n 2  psu1-state           ok\n 3  psu2-state           ok');
 if(/^\/system\s+license\s+print$/i.test(cmd))return out(`  software-id: ${serialOf(d,'MK').slice(0,4)}-${serialOf(d,'MK').slice(4,8)}\n       nlevel: 6\n     features: `);
 if(/^\/system\s+package\s+print$/i.test(cmd))return out(`Columns: NAME, VERSION\n #  NAME      VERSION\n 0  routeros  ${runningImage(d)?.version??'7.16.1'}`);
 if(/^\/system\s+ntp\s+client\s+print$/i.test(cmd)){const svs=d.net?.services?.ntp?.servers??[];return out(`         enabled: ${svs.length>0?'yes':'no'}\n         servers: ${svs.join(',')}\n          status: ${svs.length>0?'synchronized':'stopped'}`);}
 if(/^\/system\s+ntp\s+client\s+set\b/i.test(cmd)){const kv=rosArgs(cmd);const n=cloneNet(d);if(kv.servers)(n.services??={}).ntp={servers:kv.servers.split(',').filter(Boolean)};return out('',patchDevice(b,d.id,{net:n}));}
 if(/^\/system\s+history\s+print$/i.test(cmd))return out((s.history??[]).slice(-10).map((h,i)=>` ${i} ${h}`).join('\n'));
 if(/^\/system\s+reboot$/i.test(cmd))return out('Reboot, yes? [y/N]: y\nSystem will reboot shortly');
 if(/^\/user\s+print$/i.test(cmd)){const us=d.net?.users??[];return out(['Columns: NAME, GROUP',' #  NAME   GROUP',' 0  admin  full',...us.map((u,i)=>` ${i+1}  ${u.name.padEnd(6)} ${(u.privilege??15)>=15?'full':'read'}`)].join('\n'));}
 if(/^\/user\s+add\b/i.test(cmd)){const kv=rosArgs(cmd);if(!kv.name)return out('failure: name required');const n=cloneNet(d);n.users=[...(n.users??[]).filter(u=>u.name!==kv.name),{name:kv.name,privilege:kv.group==='read'?1:15,secret:kv.password??'mikrotik'}];return out('',patchDevice(b,d.id,{net:n}));}
 if(/^\/log\s+print$/i.test(cmd))return out(`${new Date().toTimeString().slice(0,8)} system,info router initialized (${hostLabel(d)})`);
 if(/^\/interface\s+ethernet\s+print$/i.test(cmd)){
  const rows=ports(d).filter(p=>p!=='Mgmt0').map((p,i)=>` ${String(i).padStart(2)} ${d.disabled.includes(p)?'X':linkUp(b,d,p)?'R':' '} ${cliName(d,p).padEnd(16)} 1500  ${fmtMac(macFor(d.id,p))}`);
  return out(['Flags: X - DISABLED, R - RUNNING',' #   NAME             MTU   MAC-ADDRESS',...rows].join('\n'));
 }
 if((m=cmd.match(/^\/interface\s+ethernet\s+monitor\s+(\S+)(?:\s+once)?$/i))){const p=resolveIf(d,m[1]);if(!p)return out(`input does not match any value of numbers (${m[1]})`);const st=portStat(b,d,p);return out(`            name: ${cliName(d,p)}\n          status: ${st.state==='up'?'link-ok':'no-link'}\n auto-negotiation: done\n            rate: ${st.speed>=1000?`${st.speed/1000}Gbps`:`${st.speed}Mbps`}\n     full-duplex: yes`);}
 if(/^\/interface\s+bridge\s+print$/i.test(cmd))return out(Object.keys(d.net?.vlans??{}).length?' 0 R name="bridge1" mtu=1500 vlan-filtering=yes':'Flags: X - disabled, R - running');
 if(/^\/interface\s+bridge\s+port\s+print$/i.test(cmd)){const rows=ports(d).filter(p=>d.portProfiles?.[p]).map((p,i)=>` ${i}   ${cliName(d,p).padEnd(12)} bridge1  ${d.portProfiles![p].mode==='access'?d.portProfiles![p].vlan:1}`);return out([' #   INTERFACE     BRIDGE   PVID',...rows].join('\n'));}
 if(/^\/interface\s+vlan\s+print$/i.test(cmd)){const vs=Object.entries(d.net?.vlans??{}),rv=((d.net as {rosVlans?:Record<string,string>}|undefined)?.rosVlans)??{};return out([' #   NAME       MTU   VLAN-ID  INTERFACE',...vs.map(([v,nm],i)=>` ${i} R ${(nm||`vlan${v}`).padEnd(10)} 1500  ${v.padEnd(8)} ${rv[v]??'ether1'}`)].join('\n'));}
 if(/^\/interface\s+vlan\s+add\b/i.test(cmd)){const kv=rosArgs(cmd);const vid=kv['vlan-id'];if(!vid)return out('failure: vlan-id required');const n=cloneNet(d) as ReturnType<typeof cloneNet>&{rosVlans?:Record<string,string>};(n.vlans??={})[vid]=kv.name??`vlan${vid}`;if(kv.interface)(n.rosVlans??={})[vid]=kv.interface;return out('',patchDevice(b,d.id,{net:n}));}
 if(/^\/interface\s+bonding\s+print$/i.test(cmd)){const lags=ports(d).filter(p=>d.net?.ifaces?.[p]?.channelGroup);return out(lags.length?` 0 R name="bond1" mode=802.3ad slaves=${lags.map(p=>cliName(d,p)).join(',')}`:'Flags: X - disabled, R - running');}
 if(/^\/interface\s+vrrp\s+print$/i.test(cmd))return out('Flags: X - disabled, R - running, M - master, B - backup');
 if(/^\/interface\s+wireguard\s+print$/i.test(cmd)){const wg=d.net?.vpn?.wireguard??[];return out(wg.length?wg.map((w,i)=>` ${i} R name="${w.iface}" listen-port=${w.listenPort} public-key="${w.publicKey}"`).join('\n'):'Flags: X - disabled, R - running');}
 if(/^\/interface\s+gre\s+print$/i.test(cmd))return out('Flags: X - disabled, R - running');
 if(/^\/ip\s+neighbor\s+print$/i.test(cmd)){const ns=neighbors(b,d);return out(['Columns: INTERFACE, ADDRESS, MAC-ADDRESS, IDENTITY, PLATFORM',...ns.map((x,i)=>` ${i} ${cliName(d,x.p).padEnd(14)} ${(Object.values(x.peer.net?.ifaces??{})[0]?.ip??'-').padEnd(15)} ${fmtMac(macFor(x.peer.id,'')).padEnd(18)} ${hostLabel(x.peer).padEnd(14)} ${x.model}`)].join('\n'));}
 if(/^\/ip\s+dhcp-server\s+print$/i.test(cmd)){const ps=d.net?.dhcpPools??[];return out(['Columns: NAME, INTERFACE, ADDRESS-POOL',...ps.map((p,i)=>` ${i} ${p.name.padEnd(14)} ether2     ${p.name}`)].join('\n'));}
 if(/^\/ip\s+dhcp-server\s+lease\s+print$/i.test(cmd)){const ps=d.net?.dhcpPools??[];const ls=b.devices.filter(x=>x.id!==d.id&&x.net?.lease&&ps.some(p=>p.network&&netOf(x.net!.lease!.ip,p.mask)===p.network));return out(['Columns: ADDRESS, MAC-ADDRESS, HOST-NAME, STATUS',...ls.map((x,i)=>` ${i} ${x.net!.lease!.ip.padEnd(16)} ${fmtMac(macFor(x.id,'Cu1')).padEnd(18)} ${hostLabel(x).padEnd(14)} bound`)].join('\n'));}
 if(/^\/ip\s+pool\s+print$/i.test(cmd)){const ps=d.net?.dhcpPools??[];return out(['Columns: NAME, RANGES',...ps.map((p,i)=>` ${i} ${p.name.padEnd(14)} ${p.network}/${mask2len(p.mask)}`)].join('\n'));}
 if(/^\/ip\s+dhcp-client\s+print$/i.test(cmd))return out('Columns: INTERFACE, USE-PEER-DNS, ADD-DEFAULT-ROUTE, STATUS');
 if(/^\/ip\s+firewall\s+filter\s+print$/i.test(cmd)){const rules=Object.entries(d.net?.acls??{}).filter(([k])=>k!=='ROS_NAT');return out(['Flags: X - disabled, I - invalid; D - dynamic',...rules.flatMap(([,ac])=>ac.rules.map((r,i)=>` ${i}    chain=forward action=${r.action==='permit'?'accept':'drop'} protocol=${r.proto??'ip'} src-address=${r.src??'0.0.0.0/0'}`))].join('\n'));}
 if(/^\/ip\s+firewall\s+filter\s+add\b/i.test(cmd)){const kv=rosArgs(cmd);const n=cloneNet(d);const acl=((n.acls??={}).FILTER??={type:'extended',rules:[]});acl.rules.push({seq:(acl.rules.length+1)*10,action:kv.action==='drop'||kv.action==='reject'?'deny':'permit',...(kv.protocol?{proto:kv.protocol as 'tcp'}:{}),src:kv['src-address']??'any',dst:kv['dst-address']??'any'});return out('',patchDevice(b,d.id,{net:n}));}
 if(/^\/ip\s+firewall\s+mangle\s+print$/i.test(cmd))return out('Flags: X - disabled, I - invalid; D - dynamic');
 if(/^\/ip\s+firewall\s+connection\s+print$/i.test(cmd))return out('Flags: E - expected, S - seen-reply, A - assured, C - confirmed\nColumns: PROTOCOL, SRC-ADDRESS, DST-ADDRESS, TCP-STATE');
 if(/^\/ip\s+service\s+print$/i.test(cmd))return out('Flags: X - DISABLED, I - INVALID\n #   NAME     PORT  CERTIFICATE\n 0   telnet     23\n 1   ftp        21\n 2   www        80\n 3   ssh        22\n 4   api      8728\n 5   winbox   8291');
 if(/^\/ipv6\s+address\s+print$/i.test(cmd)){const rows=ports(d).flatMap(p=>(d.net?.ifaces?.[p]?.ipv6?.addresses??[]).map(a=>`${a.addr}/${a.len}  ${cliName(d,p)}`));return out(['Flags: D - DYNAMIC; G - GLOBAL, L - LINK-LOCAL','Columns: ADDRESS, INTERFACE',...rows.map((r,i)=>` ${i}  G ${r}`)].join('\n'));}
 if(/^\/ipv6\s+address\s+add\b/i.test(cmd)){const kv=rosArgs(cmd);const p=kv.interface?resolveIf(d,kv.interface):undefined;if(!p||!kv.address?.includes('/'))return out('failure: address=<addr/len> and interface=<name> required');const [addr,l]=kv.address.split('/');const n=cloneNet(d);const ic=((n.ifaces??={})[p]??={});ic.ipv6={...(ic.ipv6??{}),addresses:[...(ic.ipv6?.addresses??[]).filter(x=>x.addr!==addr),{addr,len:+l}]};n.ipv6Routing=true;return out('',patchDevice(b,d.id,{net:n}));}
 if(/^\/ipv6\s+route\s+print$/i.test(cmd)){const r6=(rt as {routes6?:(b:Board,id:string)=>{code:string;prefix:string;len:number;nextHop?:string;iface:string;ad:number}[]}|undefined)?.routes6?.(b,d.id)??[];return out(['Flags: D - DYNAMIC; A - ACTIVE; c - CONNECT, s - STATIC','Columns: DST-ADDRESS, GATEWAY, DISTANCE',...r6.filter(r=>r.code!=='L').map((r,i)=>` ${i}  A${r.code.toLowerCase()} ${`${r.prefix}/${r.len}`.padEnd(24)} ${(r.nextHop??r.iface).padEnd(18)} ${r.ad}`)].join('\n'));}
 if(/^\/ipv6\s+nd\s+print$/i.test(cmd))return out('Flags: X - disabled, I - invalid; * - default\n 0  * interface=all ra-interval=3m20s-10m');
 return out(`bad command name ${raw.split(/\s+/)[0]} (line 1 column 1)`);
}
