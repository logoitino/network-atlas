/* Authentic real-world vendor CLIs for specialized network engineering appliances:
   - F5 BIG-IP r2800 (TMOS / tmsh CLI: L4–L7 virtual servers, pools, active health monitors, SNAT automap, self-IPs, routes)
   - Cisco SNS-3615 Identity Services Engine (ADE-OS / ISE 3.3 CLI: 802.1X RADIUS clients/users, MAB endpoints, TACACS+)
   - Cradlepoint E3000-C18B (NetCloud OS CLI: primary WAN + 5G Sub-6/LTE cellular failover, RSRP/RSRQ/SINR modem telemetry)
   - MikroTik CCR2004-16G-2S+ (RouterOS v7 CLI: hierarchical /ip, /interface, /routing ospf|bgp|isis, /export) */
import {ports,type Board,type Device} from '../board.ts';
import type {NetRuntime,LoadBalancer} from '../net/types.ts';
import {cliName,cloneNet,hostLabel,isIp,isMask,linkUp,mask2len,netOf,parseCidr,patchDevice,resolveIf,serialOf,uptimeOf} from './common.ts';
import {runningImage} from './firmware.ts';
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
 if(/^(\?|help)$/i.test(raw))return out('TMSH commands: show /sys version | show /net interface | show /net self | show /net route | show /ltm virtual | show /ltm pool | list /ltm | create /net self <N> address <IP/LEN> interface <1.1> | create /net route default gw <IP> | create /ltm pool <P> members add { <IP:PORT> ... } monitor http | create /ltm virtual <V> destination <VIP:PORT> ip-protocol tcp pool <P> source-address-translation { type automap } | save /sys config | ping <DST>');
 let m=raw.match(/^ping\s+(\S+)$/i);if(m){const r=pingFmt(b,d,m[1],rt);return out(r.output,b,s,r.events);}
 m=raw.match(/^traceroute\s+(\S+)$/i);if(m){const r=traceFmt(b,d,m[1],rt);return out(r.output,b,s,r.events);}
 if(/^arp(\s+-a)?$/i.test(raw))return out((rt?.arp(b,d.id)??[]).map(a=>`? (${a.ip}) at ${a.mac} [ether] on ${a.iface}`).join('\n')||'(ARP cache empty)');

 const cmd=raw.replace(/^tmsh\s+/i,'').trim();
 if(/^show\s+\/?sys\s+version$/i.test(cmd)){const fw=runningImage(d);return out(`Sys::Version\nMain Package\n  Product     BIG-IP\n  Version     ${fw?.version??'17.1.1.4'}\n  Build       0.0.9\n  Edition     Point Release 4\n  Platform    F5 rSeries r2800 (F5OS-A 1.8.0)\n  Serial      ${serialOf(d,'F5S')}\n  Uptime      ${uptimeOf(d).text}`);}
 if(/^show\s+\/?sys\s+hardware$/i.test(cmd))return out(`Sys::Hardware\nPlatform\n  Name           BIG-IP r2800 (1RU)\n  Ports          8x 10/25G SFP28 (1.1-1.8), 2x 40/100G QSFP28 (2.1-2.2)\n  PSU            Dual 850W Hot-Swap Redundant`);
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
  return out([`Modem: Embedded 5G Sub-6 / LTE Cat18 Dual-SIM (mdm1)`,`  SIM1 State   : ${cellUp?'READY (Connected)':'READY (Standby)'}`,`  Technology   : 5G NR SA / n78 (3500 MHz)`,`  APN          : ${apn}`,`  RSRP         : -78 dBm (Excellent)`,`  RSRQ         : -9 dB`,`  SINR         : 21.4 dB`,`  IPv4 Address : ${d.net?.ifaces?.Cu2?.ip??'unassigned'}`].join('\n'));
 }
 if(/^status\s+wan$/i.test(raw)){
  const w1Up=linkUp(b,d,'Cu1'),w2Up=linkUp(b,d,'Cu2');
  const w1Ip=d.net?.ifaces?.Cu1?.ip??'unassigned',w2Ip=d.net?.ifaces?.Cu2?.ip??'unassigned';
  const active=w1Up&&w1Ip!=='unassigned'?'wan1 (Primary Ethernet 2.5G)':w2Up&&w2Ip!=='unassigned'?'wan2 (5G Cellular Failover)':'none';
  return out([`Active WAN Profile : ${active}`,`  1. wan1 (Ethernet 2.5G) : ${w1Up?'connected':'disconnected'}  ip=${w1Ip}`,`  2. wan2 (5G/LTE Modem)  : ${w2Up?'standby/ready':'disconnected'}  ip=${w2Ip}`].join('\n'));
 }
 if(/^status\s+(lan|ethernet)$/i.test(raw)){
  const lanIp=d.net?.ifaces?.Cu3?.ip??d.net?.svis?.['1']?.ip??'unassigned';
  return out(`Primary LAN: ${lanIp}  Ports lan1..lan8 (${ports(d).filter(p=>/^Cu([3-9]|10)$/.test(p)&&linkUp(b,d,p)).length}/8 link up)`);
 }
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
 const n=d.net??{};
 const L=[`# RouterOS ${runningImage(d)?.version??'7.16.1'}`,`# model = CCR2004-16G-2S+`,`/system identity set name=${hostLabel(d)}`];
 for(const p of ports(d).filter(x=>x!=='Mgmt0')){const ic=n.ifaces?.[p],dis=d.disabled.includes(p);if(ic?.description||dis)L.push(`/interface ethernet set [ find default-name=${cliName(d,p)} ]${ic?.description?` comment="${ic.description}"`:''}${dis?' disabled=yes':''}`);}
 for(const p of ports(d).filter(x=>x!=='Mgmt0')){const ic=n.ifaces?.[p];if(ic?.ip&&ic?.mask)L.push(`/ip address add address=${ic.ip}/${mask2len(ic.mask)} interface=${cliName(d,p)}`);}
 for(const [k,lb] of Object.entries(n.loopbacks??{}))if(lb.ip)L.push(`/ip address add address=${lb.ip}/${mask2len(lb.mask||'255.255.255.255')} interface=lo${k==='0'?'':k}`);
 for(const r of n.routes??[])L.push(`/ip route add dst-address=${r.prefix}/${mask2len(r.mask)} gateway=${r.nextHop}${r.ad&&r.ad!==1?` distance=${r.ad}`:''}`);
 if(n.nat?.overload)L.push(`/ip firewall nat add chain=srcnat out-interface=${n.nat.overload.iface} action=masquerade`);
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
 return out(`bad command name ${raw.split(/\s+/)[0]} (line 1 column 1)`);
}
