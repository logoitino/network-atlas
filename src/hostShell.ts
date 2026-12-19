/* Host command prompts: Windows `C:\>` on workstations, Linux bash on servers, minimal status shells
   on IP phones / APs. All network behaviour comes from the NetRuntime; configuration lives on Device.net.host. */
import {vendorDepot} from './cli/firmware.ts';
import {netstat,host6,winIpv6Lines} from './cli/hostapps.ts';
import {deepHostCommand} from './deepHost.ts';
import {hostBuildCommand} from './hostBuild.ts';
import {isIp6,net6} from './cli/v34.ts';
import {liveCounters} from './cli/physical.ts';
import {at,ports,type Board,type Device} from './board.ts';
import {deviceOnline} from './hardware.ts';
import {portStat,fmtMac,macFor} from './portTelemetry.ts';
import type {NetRuntime,SimEvent} from './net/types.ts';
import type {NetExt} from './cli/common.ts';
import {isMask,ip2n,n2ip,serverIfName,cliName,hostLabel,mask2len,bcastOf,netOf,isIp,parseCidr,inSubnet,hopsFrom,pingTally,linkUp,extOf} from './cli/common.ts';
import {neighbors} from './cli/show.ts';
import {portTraffic} from './net/trafficStore.ts';
import {cliTipsOn} from './cli/coach.ts';
import {wifiAssociations} from './net/topology.ts';
import {ethtoolModule} from './cli/phys-show.ts';
import {poolSpan} from './net/dhcpPool.ts';

export type HostOs='windows'|'linux'|'appliance';
export function hostOs(d:Device):HostOs{
 if(d.kind==='workstation')return /^(g\d-|camera)/i.test(String(d.modelKey??''))?'appliance':'windows';
 if(d.kind==='server')return (d.net?.host as {os?:string}|undefined)?.os==='windows'?'windows':'linux'; /* Windows Server: net.host.os */
 return 'appliance';
}
export function hostPrompt(d:Device):string{
 const os=hostOs(d);
 return os==='windows'?((extOf(d).hostExtra as {ps?:boolean}|undefined)?.ps?'PS C:\\Users\\admin>':'C:\\>'):os==='linux'?`[admin@${hostLabel(d).toLowerCase()} ~]$`:`${hostLabel(d)}>`;
}
/** Which NIC carries the host IP: the first port with carrier, else the first port. */
function nic(b:Board,d:Device):string{return ports(d).find(p=>linkUp(b,d,p))??ports(d)[0];}
/** The OS name of a host's active NIC (eno1, eth0, Ethernet …) — used by the advisor's generated commands. */
export const hostNicName=(b:Board,d:Device)=>ifName(d,nic(b,d));
/* the OS's own interface name: Windows "Ethernet", server NIC names, embedded-Linux appliances eth0… (never the faceplate text) */
const ifName=(d:Device,p:string)=>hostOs(d)==='windows'?'Ethernet':d.kind==='server'?serverIfName(d,p):(()=>{const c=cliName(d,p);return /^(eth|en|wlan|br)\d/.test(c)?c:`eth${Math.max(0,ports(d).filter(x=>/^(Cu|Fo)\d/.test(x)).indexOf(p))}`;})();
const winMac=(m:string)=>m.toUpperCase().replace(/:/g,'-');
type Out={board:Board;output:string;events?:SimEvent[]};

function addr(b:Board,d:Device,rt:NetRuntime){
 const a=rt.hostAddress(b,d.id);const n=extOf(d);
 return {...a,ip:a.ip??(n.host?.mode==='static'?n.host.ip:n.lease?.ip),mask:a.mask??(n.host?.mode==='static'?n.host.mask:n.lease?.mask),gateway:a.gateway??(n.host?.mode==='static'?n.host.gateway:n.lease?.gateway),dns:a.dns??(n.host?.mode==='static'?n.host.dns:n.lease?.dns)};
}
const resolveT=(b:Board,rt:NetRuntime,t:string)=>isIp(t)?t:rt.resolve(b,t);

export function runHostCommand(board:Board,rt:NetRuntime,deviceId:string,line:string):Out{
 const d=at(board,deviceId);const out=(output:string,b=board,events?:SimEvent[]):Out=>({board:b,output,...(events?{events}:{})});
 if(!d)return out('Device no longer exists.');
 if(!deviceOnline(d))return out(`${d.name} is powered off.`);
 const raw=line.trim();if(!raw)return out('');
 const os=hostOs(d);
 {const x=deepHostCommand(board,rt,d,os==='linux'?raw.replace(/^sudo\s+/,''):raw,os,ifName(d,ports(d).find(p=>/^(Cu|Fo)\d/.test(p))??'Cu1'));if(x)return x;} /* v45: iperf multicast, 802.1X supplicant (src/deepHost.ts) */
 /* v49 full build: nmcli / netplan / resolvectl / dig @ / journalctl / ls / files / DHCP+DNS roles / host firewalls; PowerShell + netsh advfirewall (src/hostBuild.ts) */
 {const x=hostBuildCommand(board,rt,d,raw,os,(bb,l)=>runHostCommand(bb,rt,deviceId,l),p=>ifName(d,p));if(x)return x;}
 if(os==='windows'){const r=windows(board,rt,d,raw,out);if(/^netsh\s+\S/i.test(raw)&&/^'netsh' is not recognized/.test(r.output))return out(`The following command was not found: ${raw.replace(/^netsh\s+/i,'')}.`); /* netsh's own error */
  if((extOf(d).hostExtra as {ps?:boolean}|undefined)?.ps&&/is not recognized as an internal or external command/.test(r.output)){const c=raw.split(/\s+/)[0];return out(`${c} : The term '${c}' is not recognized as the name of a cmdlet, function, script file, or operable program.\nCheck the spelling of the name, or if a path was included, verify that the path is correct and try again.`);}
  return r;}
 if(os==='linux')return linux(board,rt,d,raw.replace(/^sudo\s+/,''),out);
 return appliance(board,rt,d,raw,out);
}

function windows(b:Board,rt:NetRuntime,d:Device,raw:string,out:(o:string,b?:Board,e?:SimEvent[])=>Out):Out{
 if(/^ping\s/i.test(raw)&&/\s-t(\s|$)/i.test(raw)){const r=windows(b,rt,d,raw.replace(/\s-t(?=\s|$)/i,' -n 8').replace(/\s+/g,' '),out);return {...r,output:`${r.output}\nControl-C\n^C\n(continuous ping: the lab stops after 8 echoes — on a real PC press Ctrl+C)`};} /* ping -t: until Ctrl+C */
 const low=raw.toLowerCase().replace(/\s+/g,' ');const p=nic(b,d),mac=macFor(d.id,p),wifiUp=Boolean(d.net?.wifi&&wifiAssociations(b).find(w=>w.client.id===d.id)?.ap),up=linkUp(b,d,p)||wifiUp;
 const block=(all:boolean,bb=b,released=false)=>{const a=addr(bb,d,rt),n=extOf(at(bb,d.id)!);const L=['','Windows IP Configuration',''];
  if(all)L.push(`   Host Name . . . . . . . . . . . . : ${hostLabel(d)}`,'   Primary Dns Suffix  . . . . . . . : ','   Node Type . . . . . . . . . . . . : Hybrid','   IP Routing Enabled. . . . . . . . : No','   WINS Proxy Enabled. . . . . . . . : No','');
  L.push('','Ethernet adapter Ethernet:','');
  if(!up){L.push('   Media State . . . . . . . . . . . : Media disconnected','   Connection-specific DNS Suffix  . : ',...(all?['   Description . . . . . . . . . . . : Intel(R) Ethernet Connection (17) I219-LM',`   Physical Address. . . . . . . . . : ${winMac(mac)}`,`   DHCP Enabled. . . . . . . . . . . : ${a.mode==='static'?'No':'Yes'}`,'   Autoconfiguration Enabled . . . . : Yes']:[]));return L.join('\n');}
  const hx=(at(bb,d.id)!.net??{}) as {apipa?:boolean};const dhcp=a.mode!=='static';const apipa=!a.ip&&dhcp&&!released&&Boolean(hx.apipa);
  L.push(`   Connection-specific DNS Suffix  . : ${dhcpDomain(b,d,a)??''}`);
  if(all)L.push('   Description . . . . . . . . . . . : Intel(R) Ethernet Connection (17) I219-LM',`   Physical Address. . . . . . . . . : ${winMac(mac)}`,`   DHCP Enabled. . . . . . . . . . . : ${dhcp?'Yes':'No'}`,'   Autoconfiguration Enabled . . . . : Yes');
  const v6=winIpv6Lines(host6(bb,rt,d),all);L.push(...v6.addr);
  if(apipa)L.push(`   Autoconfiguration IPv4 Address. . : 169.254.${parseInt(mac.slice(12,14),16)}.${parseInt(mac.slice(15,17),16)}${all?'(Preferred) ':''}`,'   Subnet Mask . . . . . . . . . . . : 255.255.0.0');
  else L.push(`   IPv4 Address. . . . . . . . . . . : ${a.ip??'0.0.0.0'}${all?'(Preferred) ':''}`,`   Subnet Mask . . . . . . . . . . . : ${a.mask??'0.0.0.0'}`);
  if(all&&dhcp&&n.lease){const t=new Date();L.push(`   Lease Obtained. . . . . . . . . . : ${t.toLocaleString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'})}`,`   Lease Expires . . . . . . . . . . : ${new Date(t.getTime()+86400000).toLocaleString('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'})}`);}
  if(v6.gw&&a.gateway)L.push(`   Default Gateway . . . . . . . . . : ${v6.gw}`,`                                       ${a.gateway}`);else L.push(`   Default Gateway . . . . . . . . . : ${v6.gw??a.gateway??''}`);
  if(all){const h=host6(bb,rt,d);if(h?.dhcp)L.push(`   DHCPv6 IAID . . . . . . . . . . . : 100${mac.slice(-5).replace(':','')}`,`   DHCPv6 Client DUID. . . . . . . . : 00-01-00-01-2C-${winMac(mac).slice(-17)}`);}
  if(all){if(dhcp&&n.lease)L.push(`   DHCP Server . . . . . . . . . . . : ${n.lease.server}`);const d6=host6(bb,rt,d)?.dns??[];L.push(`   DNS Servers . . . . . . . . . . . : ${[...d6,...(a.dns?[a.dns]:[])][0]??''}`,...[...d6,...(a.dns?[a.dns]:[])].slice(1).map(x=>`                                       ${x}`),'   NetBIOS over Tcpip. . . . . . . . : Enabled');}
  return L.join('\n');};
 let m:RegExpMatchArray|null;
 if(low==='ipconfig')return out(block(false));
 if(/^netstat( -[a-z]+)*$/.test(low)&&low!=='netstat -r')return out(netstat(b,rt,d,'windows',addr(b,d,rt).ip,low.replace(/^netstat\s*/,'')));
 if((m=raw.match(/^ping(?:\s+-6)?(?:\s+-n\s+(\d+))?\s+(::1|localhost6)(?:\s+-n\s+(\d+))?$/i))){const n=Math.min(100,Number(m[1]??m[3]??4));return out(['','Pinging ::1 with 32 bytes of data:',...Array.from({length:n},()=>'Reply from ::1: time<1ms'),'',`Ping statistics for ::1:`,`    Packets: Sent = ${n}, Received = ${n}, Lost = 0 (0% loss),`,'Approximate round trip times in milli-seconds:','    Minimum = 0ms, Maximum = 0ms, Average = 0ms'].join('\n'));}
 if((m=raw.match(/^ping(?:\s+-6)?(?:\s+-n\s+(\d+))?\s+([0-9a-fA-F:]+:[0-9a-fA-F:.%]*)(?:\s+-n\s+(\d+))?$/i))&&isIp6(m[2].split('%')[0])){const n=Math.min(100,Number(m[1]??m[3]??4)),ip=m[2].split('%')[0];const h=host6(b,rt,d);if(!h?.addrs.length)return out('PING: transmit failed. General failure.');
  const r=rt.ping(b,d.id,ip,{count:n,size:32});const reps=(r as {replies?:{type?:string;kind?:string;from?:string}[]}).replies??[];const good=reps.filter(x=>x.type==='echo-reply'||x.kind==='reply').length||(r.ok&&!reps.length?n:0);
  const lines=Array.from({length:n},(_,i)=>{const x=reps[i];if(x&&(x.type==='echo-reply'||x.kind==='reply'))return `Reply from ${ip}: time${i%3?'=1ms':'<1ms'}`;if(!x&&i<good)return `Reply from ${ip}: time<1ms`;if(x?.type?.startsWith('unreachable'))return `Reply from ${x.from??ip}: Destination ${x.type==='unreachable-admin'?'prohibited by administrative rules':'host unreachable'}.`;return 'Request timed out.';});
  return out(['',`Pinging ${ip} with 32 bytes of data:`,...lines,'',`Ping statistics for ${ip}:`,`    Packets: Sent = ${n}, Received = ${good}, Lost = ${n-good} (${Math.round((n-good)/n*100)}% loss),`,...(good?['Approximate round trip times in milli-seconds:','    Minimum = 0ms, Maximum = 1ms, Average = 0ms']:[])].join('\n'),b,r.events);}
 if(low==='ipconfig /all')return out(block(true));
 if((low==='ipconfig /release'||low==='ipconfig /renew')&&addr(b,d,rt).mode==='static')return out(`\nWindows IP Configuration\n\nThe operation failed as no adapter is in the state permissible for\nthis operation.`);
 if(low==='ipconfig /release'){const n={...structuredClone(d.net??{})};delete n.lease;const nb={...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:n}:x)};return out(block(false,nb,true),nb);}
 if(low==='ipconfig /renew'){if(!up)return out('\nWindows IP Configuration\n\nNo operation can be performed on Ethernet while it has its media disconnected.');const r0=rt.dhcpRenew(b,d.id);const a=addr(r0.board,d,rt);const failed=!(r0.result.ok&&a.ip);/* Wi-Fi: Windows keeps retrying DHCP in the background, so a failed renew does not pin APIPA */const r={...r0,board:{...r0.board,devices:r0.board.devices.map(x=>x.id===d.id?{...x,net:{...x.net,apipa:(failed&&!wifiUp)||undefined} as Device['net']}:x)}};return out(!failed?block(false,r.board):`\nWindows IP Configuration\n\nAn error occurred while renewing interface ${wifiUp&&!linkUp(b,d,p)?'Wi-Fi':'Ethernet'} : unable to contact your DHCP server. Request has timed out.`,r.board,r.result.events);}
 if((m=raw.match(/^netsh\s+interface\s+ip(?:v4)?\s+set\s+address\s+(?:name=)?"?([^"]+?)"?\s+(?:source=)?static\s+(\S+)\s+(\S+)(?:\s+(\S+))?\s*$/i))){if(m[1].toLowerCase()!=='ethernet')return out(`The interface "${m[1]}" could not be found.`);if(!isIp(m[2])||!isIp(m[3])||(m[4]&&!isIp(m[4])))return out('The parameter is incorrect.');return out('',setHost(b,d,{mode:'static',ip:m[2],mask:m[3],gateway:m[4],dns:extOf(d).host?.dns}));}
 if((m=raw.match(/^netsh\s+interface\s+ip(?:v4)?\s+set\s+address\s+(?:name=)?"?([^"]+?)"?\s+(?:source=)?dhcp\s*$/i)))return out(extOf(d).host?.mode==='dhcp'?'DHCP is already enabled on this interface.':'',setHost(b,d,{mode:'dhcp'}));
 if((m=raw.match(/^netsh\s+interface\s+ip(?:v4)?\s+set\s+dns(?:servers)?\s+(?:name=)?"?([^"]+?)"?\s+(?:source=)?static\s+(\S+)/i))){if(!isIp(m[2]))return out('The parameter is incorrect.');const h=extOf(d).host??{mode:'dhcp' as const};return out('',setHost(b,d,{...h,dns:m[2]}));}
 if((m=raw.trim().match(/^netsh\s+wlan\s+connect\s+(?:name|ssid)=("[^"]+"|\S+)(?:\s+user=(\S+)\s+password=(\S+)|\s+key=(\S+))?/i)))return wifiJoin(b,rt,d,m[1].replace(/"/g,''),m[4],out,'Connection request was completed successfully.',m[2],m[3]);
 if(/^netsh\s+wlan\s+disconnect/i.test(raw))return out('Disconnection request was completed successfully for interface "Wi-Fi".',setWifi(b,d,undefined));
 if(/^netsh\s+wlan\s+show\s+networks?/i.test(raw)){const n=wifiScan(b,d);const wAuth=(s:string)=>s==='open'?'Open':s==='wpa3-enterprise'?'WPA3-Enterprise':s==='wpa2-enterprise'?'WPA2-Enterprise':s==='wpa3'?'WPA3-Personal':'WPA2-Personal';return out(n.length?`\nInterface name : Wi-Fi\nThere are ${n.length} networks currently visible.\n\n`+n.map((x,i)=>`SSID ${i+1} : ${x.ssid}\n    Network type            : Infrastructure\n    Authentication          : ${wAuth(x.security)}\n    Encryption              : ${x.security==='open'?'None':'CCMP'}\n    Signal                  : ${x.signal}%`).join('\n\n'):'\nInterface name : Wi-Fi\nThere are 0 networks currently visible.');}
 if(/^netsh\s+wlan\s+show\s+interfaces?/i.test(raw))return out(`\nThere is 1 interface on the system:\n\n    Name                   : Wi-Fi\n    ${wifiStatus(b,d)}`);
 if(/^netsh\s+interface\s+ip(?:v4)?\s+show\s+(config|addresses)/i.test(raw)){const a=addr(b,d,rt);return out(['','Configuration for interface "Ethernet"',`    DHCP enabled:                         ${a.mode==='static'?'No':'Yes'}`,...(a.ip?[`    IP Address:                           ${a.ip}`,`    Subnet Prefix:                        ${netOf(a.ip,a.mask??'255.255.255.0')}/${mask2len(a.mask??'255.255.255.0')} (mask ${a.mask})`]:[]),...(a.gateway?[`    Default Gateway:                      ${a.gateway}`,'    Gateway Metric:                       0']:[]),'    InterfaceMetric:                      25',`    ${a.mode==='static'?'Statically Configured DNS Servers:':'DNS servers configured through DHCP:'}    ${a.dns??'None'}`,'    Register with which suffix:           Primary only'].join('\n'));}
 if(low==='w32tm /query /status'){const ntp=b.devices.find(x=>x.net?.services?.ntp?.master);return out(`Leap Indicator: 0(no warning)\nStratum: ${ntp?(ntp.net!.services!.ntp!.stratum??8)+1:0} (${ntp?'secondary reference - syncd by (S)NTP':'unspecified'})\nPrecision: -23 (119.209ns per tick)\nLast Successful Sync Time: ${ntp?new Date().toLocaleString():'unspecified'}\nSource: ${ntp?ntpAddr(ntp):'Local CMOS Clock'}\nPoll Interval: 10 (1024s)`);}
 if((m=raw.match(/^(?:rename-computer\s+(?:-newname\s+)?|netdom renamecomputer \S+ \/newname:)(\S+?)(?:\s+-(?:restart|force))*$/i))){const nm=m[1].replace(/^"|"$/g,'');if(!/^[A-Za-z0-9-]{1,15}$/.test(nm))return out(`Rename-Computer : The specified computer name "${nm}" is not valid (1-15 letters, digits or hyphens).`);return out(`WARNING: The changes will take effect after you restart the computer ${hostLabel(d)}.`,{...b,devices:b.devices.map(x=>x.id===d.id?{...x,name:nm}:x)});}
 if(low==='ipconfig /flushdns')return out('\nWindows IP Configuration\n\nSuccessfully flushed the DNS Resolver Cache.');
 if((m=raw.match(/^netsh\s+interface\s+ipv4\s+set\s+subinterface\s+"?([^"]+?)"?\s+mtu=(\d+)(?:\s+store=\S+)?$/i))){const v=Number(m[2]);if(v<576||v>9216)return out('The parameter is incorrect.');return out('Ok.',setMtu(b,d,v));}
 if(/^ping\s/i.test(raw)&&/\s-[lfi]\b/i.test(raw)){const tk=raw.trim().split(/\s+/).slice(1);let ttl:number|undefined;let n=4,size=32,df=false,t='';for(let i=0;i<tk.length;i++){const k=tk[i].toLowerCase();if(k==='-n')n=Number(tk[++i]);else if(k==='-l')size=Number(tk[++i]);else if(k==='-f')df=true;else if(k==='-i'){ttl=Number(tk[++i]);if(!(ttl>=1&&ttl<=255))return out('Bad value for option -i, valid range is from 1 to 255.');}else t=tk[i];}
  const ip=resolveT(b,rt,t);if(!ip)return out(`Ping request could not find host ${t}. Please check the name and try again.`);if(!Number.isFinite(size)||size<0||size>65500)return out('Bad value for option -l, valid range is from 0 to 65500.');
  const r=rt.ping(b,d.id,ip,{count:Math.min(100,n||4),size,df,...(ttl?{ttl}:{})});return out(winPingFix(r.output.join('\n'),Math.min(100,n||4),ip),b,r.events);}
 if((m=raw.match(/^ping(?:\s+-n\s+(\d+))?\s+(\S+)(?:\s+-n\s+(\d+))?$/i))){const n=Math.min(100,Number(m[1]??m[3]??4)),t=m[2],ip=resolveT(b,rt,t);
  if(!ip)return out(`Ping request could not find host ${t}. Please check the name and try again.`);
  if(!addr(b,d,rt).ip)return out('PING: transmit failed. General failure.');
  const r=rt.ping(b,d.id,ip,{count:n,size:32});if(r.output.length)return out(winPingFix(r.output.join('\n'),n,ip),b,r.events);const tl=pingTally(r.events,d.id,n,r.ok);const gw=addr(b,d,rt).ip;
  const lines=Array.from({length:n},(_,i)=>i<n-tl.replies?(tl.unreachable&&gw?`Reply from ${gw}: Destination host unreachable.`:'Request timed out.'):`Reply from ${ip}: bytes=32 time${i%3?'=1ms':'<1ms'} TTL=${(r as {replies?:{ttl?:number}[]}).replies?.[i]?.ttl??128}`);
  return out(['',`Pinging ${isIp(t)?ip:`${t} [${ip}]`} with 32 bytes of data:`,...lines,'',`Ping statistics for ${ip}:`,`    Packets: Sent = ${n}, Received = ${tl.unreachable?n:tl.replies}, Lost = ${tl.unreachable?0:n-tl.replies} (${tl.unreachable?0:Math.round((n-tl.replies)/n*100)}% loss),`,...(tl.replies?['Approximate round trip times in milli-seconds:','    Minimum = 0ms, Maximum = 1ms, Average = 0ms']:[])].join('\n'),b,r.events);}
 if((m=raw.match(/^tracert\s+(?:-d\s+)?(\S+)$/i))){const ip=resolveT(b,rt,m[1]);if(!ip)return out(`Unable to resolve target system name ${m[1]}.`);if(!addr(b,d,rt).ip)return out('Unable to contact IP driver. General failure.');const r=rt.traceroute(b,d.id,ip);if(r.output.length)return out(/-d\s/i.test(raw)?r.output.join('\n'):winTraceNames(b,r.output.join('\n')),b,r.events);const hops=hopsFrom(r.output,r.events,r);
  return out(['',`Tracing route to ${isIp(m[1])?ip:`${m[1]} [${ip}]`}`,'over a maximum of 30 hops:','',...hops.map((h,i)=>`  ${String(i+1).padStart(2)}    ${h?'<1 ms    <1 ms    <1 ms':'*        *        *   '}  ${h??'Request timed out.'}`),'','Trace complete.'].join('\n'),b,r.events);}
 if(low==='arp -a'||low==='arp -g'){const a=rt.arp(b,d.id),me=addr(b,d,rt).ip;if(!a.length)return out('No ARP Entries Found.');return out(['',`Interface: ${me??'0.0.0.0'} --- 0xc`,'  Internet Address      Physical Address      Type',...a.map(e=>`  ${e.ip.padEnd(21)} ${winMac(e.mac).toLowerCase().padEnd(21)} ${e.type==='static'?'static':'dynamic'}`)].join('\n'));}
 if(low==='arp -d'||low==='arp -d *'){rt.clearArp(d.id);return out('');}
 if((m=raw.match(/^nslookup\s+(\S+)(?:\s+(\S+))?$/i))){const r=dnsLookup(b,rt,d,m[1],m[2]);
  if(r.noServer)return out(`*** Default servers are not available\nServer:  UnKnown\nAddress:  127.0.0.1\n\n*** UnKnown can't find ${m[1]}: No response from server`+tip('no DNS server is set — open the PC\'s IP Configuration and fill in DNS Server.'));
  if(r.timeout)return out(`DNS request timed out.\n    timeout was 2 seconds.\nServer:  UnKnown\nAddress:  ${r.server}\n\nDNS request timed out.\n    timeout was 2 seconds.\n*** Request to UnKnown timed-out`+tip(`${r.server} did not answer — check it is reachable (ping ${r.server}) and runs the DNS service.`));
  return out(r.ip?`Server:  UnKnown\nAddress:  ${r.server}\n\n${r.authoritative?'':'Non-authoritative answer:\n'}Name:    ${r.fqdn}\nAddress:  ${r.ip}`:`Server:  UnKnown\nAddress:  ${r.server}\n\n*** UnKnown can't find ${m[1]}: Non-existent domain`+tip(`add an A record for ${m[1]} on the DNS server (Config → Services & access → DNS).`));}
 if((m=raw.match(/^(?:curl(?:\.exe)?|invoke-webrequest(?:\s+-uri)?|iwr)\s+(?:-[a-zA-Z]+\s+)*(\S+)$/i))){const w=web(b,rt,d,m[1]);const ps=/^(invoke|iwr)/i.test(raw);
  if(!w.ok)return out((ps?`Invoke-WebRequest : Unable to connect to the remote server\nAt line:1 char:1\n+ ${raw}\n+ ~~~~~~~~~~~~~~~~~~~~~~~~~\n    + CategoryInfo          : InvalidOperation: (System.Net.HttpWebRequest:HttpWebRequest) [Invoke-WebRequest], WebException`:`curl: (${w.code}) ${w.err}`)+webTip(w.code));
  return out(ps?`\nStatusCode        : 200\nStatusDescription : OK\nContent           : ${w.body.slice(0,60)}...\nRawContentLength  : ${w.body.length}\n`:w.body);}
 if(low==='hostname')return out(hostLabel(d));
 if(low==='whoami')return out(`${hostLabel(d).toLowerCase()}\\admin`);
 if(low==='systeminfo'){const a=addr(b,d,rt);return out([`Host Name:                 ${hostLabel(d)}`,`OS Name:                   Microsoft Windows 11 Pro`,`OS Version:                10.0.22631 N/A Build 22631`,`System Model:              ${String(d.modelKey??'Workstation').toUpperCase()}`,`System Type:               x64-based PC`,`Total Physical Memory:     16,384 MB`,`Network Card(s):           1 NIC(s) Installed.`,`                           [01]: Intel(R) Ethernet Connection I219-LM`,`                                 IP address(es): ${a.ip??'(none)'}`].join('\n'));}
 if(low==='getmac'||low==='getmac /v')return out(['','Physical Address    Transport Name','=================== ==========================================================',`${winMac(mac)}   ${up?`\\Device\\Tcpip_{${mac.replace(/:/g,'').toUpperCase()}-7C1D-4B8E-9F0A-2D6E5B3C1A90}`:'Media disconnected'}`].join('\n'));
 if(low==='netstat -r'||low==='route print'){const a=addr(b,d,rt);const L=['===========================================================================','Interface List',` 12...${mac.replace(/:/g,' ')} ......Intel(R) Ethernet Connection (17) I219-LM`,'  1...........................Software Loopback Interface 1','===========================================================================','','IPv4 Route Table','===========================================================================','Active Routes:','Network Destination        Netmask          Gateway       Interface  Metric'];
  if(a.gateway&&a.ip)L.push(`          0.0.0.0          0.0.0.0     ${a.gateway.padStart(12)}  ${a.ip.padStart(13)}     25`);
  L.push('        127.0.0.0        255.0.0.0         On-link         127.0.0.1    331');
  if(a.ip&&a.mask)L.push(`  ${netOf(a.ip,a.mask).padStart(15)}  ${a.mask.padStart(15)}         On-link  ${a.ip.padStart(16)}    281`,`  ${a.ip.padStart(15)}  255.255.255.255         On-link  ${a.ip.padStart(16)}    281`);
  L.push('===========================================================================','Persistent Routes:','  None');return out(L.join('\n'));}
 if(low==='cls')return out('');
 if(low==='help'||low==='?')return out('Network Atlas PC Command Line 1.0 — commands:\n  ipconfig [/all | /release | /renew | /flushdns]\n  netsh interface ip set address|dns … | show config\n  ping [-n count] host\n  tracert host\n  arp -a | arp -d\n  nslookup name [server]\n  curl http(s)://host  |  Invoke-WebRequest url\n  ssh user@host  |  telnet host\n  w32tm /query /status\n  hostname | whoami | systeminfo | getmac | netstat -an | netstat -r | route print');
 return out(`'${raw.split(/\s+/)[0]}' is not recognized as an internal or external command,\noperable program or batch file.`);
}

function linux(b:Board,rt:NetRuntime,d:Device,raw:string,out:(o:string,b?:Board,e?:SimEvent[])=>Out):Out{
 const low=raw.replace(/\s+/g,' ');const p0=nic(b,d);let m:RegExpMatchArray|null;
 // ---- Linux 802.1Q sub-interfaces, bonding and static routes (net.hostExtra)
 const hx=()=>structuredClone(extOf(d).hostExtra??{}) as NonNullable<NetExt['hostExtra']>;
 const setHx=(x:NonNullable<NetExt['hostExtra']>,msg='')=>out(msg,{...b,devices:b.devices.map(y=>y.id===d.id?{...y,net:{...y.net,hostExtra:x}}:y)});
 const physOf=(nm:string)=>ports(d).find(p=>ifName(d,p)===nm);const H0=extOf(d).hostExtra;const bondNm=H0?.bond?.name;
 if((m=low.match(/^(?:sudo )?ip link add link (\S+) name (\S+) type vlan id (\d+)$/))){const par=physOf(m[1])??(m[1]===bondNm?m[1]:undefined);if(!par)return out(`Cannot find device "${m[1]}"`);const v=Number(m[3]);if(v<1||v>4094)return out('Error: argument "id" is wrong: invalid VLAN id');const x=hx();if((x.vlans??[]).some(y=>y.vlan===v))return out('RTNETLINK answers: File exists');x.vlans=[...(x.vlans??[]),{vlan:v,ip:'',mask:''}];return setHx(x);}
 if((m=low.match(/^(?:sudo )?ip link (?:add (?:name )?|set )(\S+) type bond(?: mode (\S+))? xmit_hash_policy (\S+)$/))||(m=low.match(/^(?:sudo )?ip link set (\S+) type bond xmit_hash_policy (\S+)$/))){const pol=m[3]??m[2];const nm=m[1];if(!['layer2','layer2+3','layer3+4','encap2+3','encap3+4'].includes(pol))return out(`Error: argument "${pol}" is wrong: invalid xmit_hash_policy`);
  const x=hx();if(!x.bond&&/ add /.test(low)){const mode=(m[3]?m[2]:'balance-rr') as 'active-backup'|'802.3ad'|'balance-rr';x.bond={name:nm,mode,members:[]};}if(!x.bond||x.bond.name!==nm)return out(`Cannot find device "${nm}"`);(x.bond as {xmitHashPolicy?:string}).xmitHashPolicy=pol;return setHx(x,'');}
 if((m=low.match(/^(?:sudo )?ip link add (?:name )?(\S+) type bond(?: mode (\S+))?$/))){const mode=(m[2]??'balance-rr') as 'active-backup'|'802.3ad'|'balance-rr';if(!['active-backup','802.3ad','balance-rr'].includes(mode))return out(`Error: argument "${m[2]}" is wrong: invalid mode`);const x=hx();if(x.bond)return out('RTNETLINK answers: File exists');x.bond={name:m[1],mode,members:[]};return setHx(x,mode==='active-backup'?'':`(lab: bonding mode ${mode} is simulated as active-backup — one member carries traffic, the other takes over on failure)`);}
 if((m=low.match(/^(?:sudo )?ip link set (?:dev )?(\S+) master (\S+)$/))){const p=physOf(m[1]);if(!p)return out(`Cannot find device "${m[1]}"`);const x=hx();if(!x.bond||x.bond.name!==m[2])return out(`Cannot find device "${m[2]}"`);x.bond.members=[...new Set([...x.bond.members,p])];return setHx(x);}
 if((m=low.match(/^(?:sudo )?ip link set (?:dev )?(\S+) nomaster$/))){const p=physOf(m[1]);const x=hx();if(!p||!x.bond)return out(`Cannot find device "${m[1]}"`);x.bond.members=x.bond.members.filter(y=>y!==p);return setHx(x);}
 if((m=low.match(/^(?:sudo )?ip link (?:del|delete) (?:dev )?(\S+)$/))){const x=hx();const vm=m[1].match(/\.(\d+)$/);if(vm&&(x.vlans??[]).some(y=>y.vlan===Number(vm[1]))){x.vlans=x.vlans!.filter(y=>y.vlan!==Number(vm[1]));return setHx(x);}if(x.bond?.name===m[1]){delete x.bond;return setHx(x);}return out(`Cannot find device "${m[1]}"`);}
 if((m=low.match(/^(?:sudo )?ip link set (?:dev )?(\S+) (up|down)$/))){const p=physOf(m[1]);if(p){const dis=new Set(d.disabled);if(m[2]==='down')dis.add(p);else dis.delete(p);return out('',{...b,devices:b.devices.map(y=>y.id===d.id?{...y,disabled:[...dis]}:y)});}if(m[1]===bondNm||/\.\d+$/.test(m[1]))return out('');return out(`Cannot find device "${m[1]}"`);}
 if((m=low.match(/^(?:sudo )?ip (?:a|addr|address) add (\S+) dev (\S+\.(\d+))$/))){const c=parseCidr(m[1]);if(!c)return out(`Error: any valid prefix is expected rather than "${m[1]}".`);const x=hx();const v=(x.vlans??[]).find(y=>y.vlan===Number(m![3]));if(!v)return out(`Cannot find device "${m[2]}"`);v.ip=c.ip;v.mask=c.mask;return setHx(x);}
 if((m=low.match(/^(?:sudo )?ip (?:a|addr|address) add (\S+) dev (\S+)$/))&&m[2]===bondNm){const c=parseCidr(m[1]);if(!c)return out(`Error: any valid prefix is expected rather than "${m[1]}".`);const h=extOf(d).host;return out('',setHost(b,d,{mode:'static',ip:c.ip,mask:c.mask,gateway:h?.mode==='static'?h.gateway:undefined,dns:h?.dns}));}
 if((m=low.match(/^(?:sudo )?ip (?:r|route) add (\d+\.\d+\.\d+\.\d+\/\d+) via (\S+)(?: dev \S+)?(?: metric \d+)?$/))&&m[1]!=='0.0.0.0/0'){const c=parseCidr(m[1]);if(!c||!isIp(m[2]))return out(`Error: inet prefix is expected rather than "${m[1]}".`);const a=addr(b,d,rt);const nets=[...(a.ip&&a.mask?[{ip:a.ip,mask:a.mask}]:[]),...(H0?.vlans??[]).filter(v=>v.ip)];if(!nets.some(x=>inSubnet(m![2],x.ip,x.mask)))return out('Error: Nexthop has invalid gateway.');const x=hx();const pfx=netOf(c.ip,c.mask);if((x.routes??[]).some(r=>r.prefix===pfx&&r.mask===c.mask))return out('RTNETLINK answers: File exists');x.routes=[...(x.routes??[]),{prefix:pfx,mask:c.mask,nextHop:m[2]}];return setHx(x);}
 if((m=low.match(/^(?:sudo )?ip (?:r|route) (?:del|delete) (\d+\.\d+\.\d+\.\d+\/\d+)(?: via \S+)?$/))&&m[1]!=='0.0.0.0/0'){const c=parseCidr(m[1]);const x=hx();const before=(x.routes??[]).length;x.routes=(x.routes??[]).filter(r=>!(c&&r.prefix===netOf(c.ip,c.mask)&&r.mask===c.mask));if(x.routes.length===before)return out('RTNETLINK answers: No such process');return setHx(x);}
 if((m=raw.match(/^echo(?: (.*))?$/))&&!/>>|>/.test(raw))return out((m[1]??'').replace(/^["']|["']$/g,'').replace(/\$HOSTNAME/g,hostLabel(d).toLowerCase()));
 if(bondNm&&(m=low.match(/^cat \/proc\/net\/bonding\/(\S+)$/))){if(m[1]!==bondNm)return out(`cat: /proc/net/bonding/${m[1]}: No such file or directory`);const bd=H0!.bond!;const act=bd.members.find(p=>linkUp(b,d,p));
  return out([`Ethernet Channel Bonding Driver: v6.1.0`,'',`Bonding Mode: ${bd.mode==='802.3ad'?'IEEE 802.3ad Dynamic link aggregation':bd.mode==='active-backup'?'fault-tolerance (active-backup)':'load balancing (round-robin)'}`,...(bd.mode==='802.3ad'||(bd as {xmitHashPolicy?:string}).xmitHashPolicy?[`Transmit Hash Policy: ${(bd as {xmitHashPolicy?:string}).xmitHashPolicy??'layer2'} (${({layer2:0,'layer3+4':1,'layer2+3':2,'encap2+3':3,'encap3+4':4} as Record<string,number>)[(bd as {xmitHashPolicy?:string}).xmitHashPolicy??'layer2']})`]:[]),...(bd.mode!=='balance-rr'?[`Currently Active Slave: ${act?ifName(d,act):'None'}`]:[]),`MII Status: ${act?'up':'down'}`,'MII Polling Interval (ms): 100','',...bd.members.flatMap(p=>[`Slave Interface: ${ifName(d,p)}`,`MII Status: ${linkUp(b,d,p)?'up':'down'}`,`Speed: ${linkUp(b,d,p)?portStat(b,d,p).speed+' Mbps':'Unknown'}`,`Duplex: ${linkUp(b,d,p)?'full':'unknown'}`,`Permanent HW addr: ${fmtMac(macFor(d.id,p))}`,''])].join('\n'));}
 /* TFTP/FTP root: the files this server offers (net.ftpFiles); firmware images come from the vendor portal over the internet */
 if(/^ls( -l| -lh)? \/(srv\/tftp|var\/lib\/tftpboot|srv\/ftp)\/?$/.test(low)){const fs=((d.net as {ftpFiles?:{name:string;size:number}[]}|undefined)?.ftpFiles)??[];return out(/-l/.test(low)?[`total ${fs.length}`,...fs.map(f=>`-rw-r--r--. 1 tftp tftp ${String(f.size).padStart(12)} Dec  7 09:00 ${f.name}`)].join('\n'):fs.map(f=>f.name).join('  '));}
 if((m=raw.match(/^(?:curl\s+(?:-[sSLfk]+\s+)*-o\s+(\S+)\s+(https?:\/\/\S+)|wget\s+(?:-q\s+)?-P\s+(\S+)\s+(https?:\/\/\S+))$/))){const dest=m[1]??((m[3]??'').replace(/\/?$/,'/')+(m[4]??'').replace(/^.*\//,''));const url=m[2]??m[4]??'';const file=url.replace(/^.*\//,'');
  if(!/^\/(srv\/tftp|var\/lib\/tftpboot|srv\/ftp)\//.test(dest))return out(`curl: (23) Failure writing output to destination (save images under /srv/tftp/ so the TFTP service offers them)`);
  let online=false;try{online=rt.ping(b,d.id,'8.8.8.8',{count:1}).ok;}catch{online=false;}if(!online)return out(`curl: (6) Could not resolve host: ${url.replace(/^https?:\/\/([^/]+).*$/,'$1')}\n(this server has no internet path — give it a default gateway through the ISP/firewall and a DNS server)`);
  const img=vendorDepot().find(x=>x.file===file);if(!img)return out(`curl: (22) The requested URL returned error: 404 (${file} is not a published software image)`);
  const nb={...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...(x.net??{}),ftpFiles:[...(((x.net as {ftpFiles?:{name:string;size:number}[]}|undefined)?.ftpFiles)??[]).filter(f=>f.name!==file),{name:file,size:img.sizeB}]}}:x)};
  return out(`  % Total    % Received % Xferd  Average Speed   Time\n100 ${String(Math.round(img.sizeB/1048576)).padStart(5)}M  100 ${String(Math.round(img.sizeB/1048576)).padStart(5)}M    0     0  48.2M      0  0:00:${String(Math.min(59,Math.round(img.sizeB/50e6))).padStart(2,'0')}\nmd5: ${img.md5}  ${dest}`,nb);}
 if(/^ip -6 (a|addr|address)( show| list)?$/.test(low)){const h=host6(b,rt,d);const p=nic(b,d);const nm=ifName(d,p);return out(['1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 state UNKNOWN qlen 1000','    inet6 ::1/128 scope host','       valid_lft forever preferred_lft forever',...(h?[`2: ${nm}: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 state UP qlen 1000`,...h.addrs.flatMap(a=>[`    inet6 ${a.addr}/${a.len} scope ${/link/.test(a.scope)?'link':'global'}${a.origin==='slaac'||a.origin==='auto'?' dynamic mngtmpaddr':a.origin==='dhcp'||a.origin==='dhcpv6'?' dynamic':''}${/dup/i.test(a.state)?' dadfailed tentative':''}`,`       valid_lft ${/link/.test(a.scope)?'forever':'2591990sec'} preferred_lft ${/link/.test(a.scope)?'forever':'604790sec'}`])]:[])].join('\n'));}
 if(/^ip -6 (r|ro|route)( show)?$/.test(low)){const h=host6(b,rt,d);const nm=ifName(d,nic(b,d));if(!h)return out('::1 dev lo proto kernel metric 256 pref medium');return out(['::1 dev lo proto kernel metric 256 pref medium',...h.addrs.filter(a=>!/link/.test(a.scope)).map(a=>`${netPfx6(a.addr,a.len)}/${a.len} dev ${nm} proto ${a.origin==='static'?'kernel':'ra'} metric 100 pref medium`),`fe80::/64 dev ${nm} proto kernel metric 1024 pref medium`,...(h.gateway?[`default via ${h.gateway} dev ${nm} proto ${h.ra?'ra':'static'} metric 100 pref medium`]:[])].join('\n'));}
 if((m=low.match(/^(?:ping6|ping -6)(?: -c (\d+))? (\S+)$/))||(m=low.match(/^ping(?: -c (\d+))? ([0-9a-f:]+:[0-9a-f:.]*)$/))){const n=Math.min(100,Number(m[1]??4)),ip=m[2];if(ip==='::1'||ip==='localhost6')return out([`PING ::1(::1) 56 data bytes`,...Array.from({length:n},(_,i)=>`64 bytes from ::1: icmp_seq=${i+1} ttl=64 time=0.0${30+i} ms`),'','--- ::1 ping statistics ---',`${n} packets transmitted, ${n} received, 0% packet loss, time ${n-1}ms`].join('\n'));
  if(!isIp6(ip))return out(`ping: ${ip}: Name or service not known`);if(!host6(b,rt,d)?.addrs.length)return out('ping: connect: Network is unreachable');const r=rt.ping(b,d.id,ip,{count:n,size:56});const reps=(r as {replies?:{type?:string;kind?:string}[]}).replies??[];const good=reps.filter(x=>x.type==='echo-reply'||x.kind==='reply').length||(r.ok&&!reps.length?n:0);
  return out([`PING ${ip}(${ip}) 56 data bytes`,...Array.from({length:n},(_,i)=>i<good?`64 bytes from ${ip}: icmp_seq=${i+1} ttl=64 time=0.${400+i*13} ms`:''),'',`--- ${ip} ping statistics ---`,`${n} packets transmitted, ${good} received, ${Math.round((n-good)/n*100)}% packet loss, time ${n-1}ms`].filter((x,i)=>x!==''||i===n+1).join('\n'),b,r.events);}
 if(/^(netstat|ss)( -[a-z]+)*$/.test(low)&&!/^netstat -r/.test(low)&&!/^ss -tuln/.test(low))return out(netstat(b,rt,d,'linux',addr(b,d,rt).ip,low.replace(/^\S+\s*/,'')));
 if(/^ip (-4 )?(a|addr|address)( show| list)?( \S+)?$/.test(low)){const a=addr(b,d,rt);const only=low.split(' ').slice(-1)[0];
  const L=['1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000','    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00','    inet 127.0.0.1/8 scope host lo','       valid_lft forever preferred_lft forever'];
  ports(d).forEach((p,i)=>{const up=linkUp(b,d,p),nm=ifName(d,p),dis=d.disabled.includes(p);L.push(`${i+2}: ${nm}: <${up?'BROADCAST,MULTICAST,UP,LOWER_UP':dis?'BROADCAST,MULTICAST':'NO-CARRIER,BROADCAST,MULTICAST,UP'}> mtu 1500 qdisc mq state ${up?'UP':'DOWN'} group default qlen 1000`,`    link/ether ${fmtMac(macFor(d.id,p))} brd ff:ff:ff:ff:ff:ff`);
   if(p===p0&&a.ip&&a.mask)L.push(`    inet ${a.ip}/${mask2len(a.mask)} brd ${bcastOf(a.ip,a.mask)} scope global ${a.mode==='dhcp'?'dynamic ':''}${nm}`,`       valid_lft ${a.mode==='dhcp'?'86385sec':'forever'} preferred_lft ${a.mode==='dhcp'?'86385sec':'forever'}`);});
  {const X=extOf(d).hostExtra;let k=ports(d).length+2;const bd=X?.bond;const mainNm=bd?bd.name:ifName(d,p0);
   if(bd){for(let i=0;i<L.length;i++)for(const p of bd.members)if(L[i].includes(`: ${ifName(d,p)}: <`))L[i]=L[i].replace(' mtu 1500 qdisc mq',` mtu 1500 qdisc mq master ${bd.name}`);
    const strip=L.findIndex(l=>/^    inet (?!127)/.test(l));if(strip>=0)L.splice(strip,2);const up=bd.members.some(p=>linkUp(b,d,p));
    L.push(`${k++}: ${bd.name}: <BROADCAST,MULTICAST,MASTER${up?',UP,LOWER_UP':''}> mtu 1500 qdisc noqueue state ${up?'UP':'DOWN'} group default qlen 1000`,`    link/ether ${fmtMac(macFor(d.id,bd.members[0]??p0))} brd ff:ff:ff:ff:ff:ff`,...(a.ip&&a.mask?[`    inet ${a.ip}/${mask2len(a.mask)} brd ${bcastOf(a.ip,a.mask)} scope global ${bd.name}`,'       valid_lft forever preferred_lft forever']:[]));}
   for(const v of X?.vlans??[]){const up=linkUp(b,d,bd?.members.find(p=>linkUp(b,d,p))??p0);L.push(`${k++}: ${mainNm}.${v.vlan}@${mainNm}: <BROADCAST,MULTICAST${up?',UP,LOWER_UP':''}> mtu 1500 qdisc noqueue state ${up?'UP':'LOWERLAYERDOWN'} group default qlen 1000`,`    link/ether ${fmtMac(macFor(d.id,bd?.members[0]??p0))} brd ff:ff:ff:ff:ff:ff`,...(v.ip?[`    inet ${v.ip}/${mask2len(v.mask)} brd ${bcastOf(v.ip,v.mask)} scope global ${mainNm}.${v.vlan}`,'       valid_lft forever preferred_lft forever']:[]));}}
  if(['a','addr','address','show','list'].includes(only))return out(L.join('\n'));
  const blocks=L.join('\n').split(/\n(?=\d+: )/);const hit=blocks.filter(x=>x.includes(`: ${only}:`));return out(hit.length?hit.join('\n'):`Device "${only}" does not exist.`);}
 if((m=low.match(/^ip (?:a|addr|address) add (\S+) dev (\S+)$/))){const c=parseCidr(m[1]);if(!c)return out(`Error: any valid prefix is expected rather than "${m[1]}".`);if(!ports(d).some(p=>ifName(d,p)===m![2]))return out(`Cannot find device "${m[2]}"`);const h=extOf(d).host;if(h?.mode==='static'&&h.ip===c.ip)return out('RTNETLINK answers: File exists');return out('',setHost(b,d,{mode:'static',ip:c.ip,mask:c.mask,gateway:h?.mode==='static'?h.gateway:undefined,dns:h?.dns}));}
 if((m=low.match(/^ip (?:a|addr|address) (?:del|delete) (\S+) dev (\S+)$/))){const c=parseCidr(m[1]);const h=extOf(d).host;if(!c||h?.ip!==c.ip)return out('RTNETLINK answers: Cannot assign requested address');return out('',setHost(b,d,{mode:'static',dns:h?.dns}));}
 if((m=low.match(/^ip (?:r|route) add default via (\S+)(?: dev \S+)?$/))){const cur=addr(b,d,rt);const h0=extOf(d).host;const h=cur.ip&&cur.mask?{mode:'static' as const,ip:cur.ip,mask:cur.mask,gateway:h0?.mode==='static'?h0.gateway:cur.mode==='dhcp'?undefined:cur.gateway,dns:cur.dns}:h0;if(!isIp(m[1]))return out(`Error: inet prefix is expected rather than "${m[1]}".`);if(!h?.ip||!h.mask||!inSubnet(m[1],h.ip,h.mask))return out('Error: Nexthop has invalid gateway.');if(h.gateway)return out('RTNETLINK answers: File exists');return out('',setHost(b,d,{...h,gateway:m[1]}));}
 if(/^ip (r|route) (del|delete) default/.test(low)){const h=extOf(d).host;if(!h?.gateway)return out('RTNETLINK answers: No such process');return out('',setHost(b,d,{...h,gateway:undefined}));}
 if(/^ip -s link( show)?( \S+)?$/.test(low))return out(ports(d).map((p,i)=>{const t=portTraffic(d.id,p),st=portStat(b,d,p),up=linkUp(b,d,p);const LC=liveCounters(b,d,p),rx=LC.inBytes,tx=LC.outBytes;void t;void st;return `${i+2}: ${ifName(d,p)}: <BROADCAST,MULTICAST${up?',UP,LOWER_UP':''}> mtu 1500 qdisc mq state ${up?'UP':'DOWN'} mode DEFAULT group default qlen 1000\n    link/ether ${fmtMac(macFor(d.id,p))} brd ff:ff:ff:ff:ff:ff\n    RX:  bytes packets errors dropped  missed   mcast\n    ${String(rx).padStart(10)} ${String(Math.round(rx/800)).padStart(7)}      0       0       0       0\n    TX:  bytes packets errors dropped carrier collsns\n    ${String(tx).padStart(10)} ${String(Math.round(tx/900)).padStart(7)}      0       0       0       0`;}).join('\n'));
 if(/^ip (r|route)( show)?$/.test(low)){const a=addr(b,d,rt),X=extOf(d).hostExtra,nm=X?.bond?.name??ifName(d,p0);const vl=(X?.vlans??[]).filter(v=>v.ip);const devFor=(ip:string)=>{const v=vl.find(x=>inSubnet(ip,x.ip,x.mask));return v?`${nm}.${v.vlan}`:nm;};if((!a.ip||!a.mask)&&!vl.length)return out('');return out([...(a.gateway?[`default via ${a.gateway} dev ${devFor(a.gateway)} proto ${a.mode==='dhcp'?'dhcp':'static'} metric 100`]:[]),...(X?.routes??[]).map(r=>`${r.prefix}/${mask2len(r.mask)} via ${r.nextHop} dev ${devFor(r.nextHop)}`),...(a.ip&&a.mask?[`${netOf(a.ip,a.mask)}/${mask2len(a.mask)} dev ${nm} proto kernel scope link src ${a.ip} metric 100`]:[]),...vl.map(v=>`${netOf(v.ip,v.mask)}/${mask2len(v.mask)} dev ${nm}.${v.vlan} proto kernel scope link src ${v.ip}`)].join('\n'));}
 if(/^ip (n|neigh|neighbor|neighbour)( show)?$/.test(low))return out(rt.arp(b,d.id).map(e=>`${e.ip} dev ${ifName(d,ports(d).includes(e.iface)?e.iface:p0)} lladdr ${fmtMac(e.mac)} ${e.age>3?'STALE':'REACHABLE'}`).join('\n'));
 if(/^ip link( show)?$/.test(low))return out(ports(d).map((p,i)=>`${i+2}: ${ifName(d,p)}: <BROADCAST,MULTICAST${linkUp(b,d,p)?',UP,LOWER_UP':''}> mtu 1500 qdisc mq state ${linkUp(b,d,p)?'UP':'DOWN'} mode DEFAULT group default qlen 1000\n    link/ether ${fmtMac(macFor(d.id,p))} brd ff:ff:ff:ff:ff:ff`).join('\n'));
 if((m=low.match(/^(?:sudo\s+)?ip link set (?:dev )?(\S+) mtu (\d+)$/))){const v=Number(m[2]);if(v<68||v>9216)return out('Error: mtu less than device minimum.');return out('',setMtu(b,d,v));}
 if(/^ping\s/.test(low)&&/\s-(s|M|t)\b/.test(raw)){const tk=raw.trim().split(/\s+/).slice(1);let n=4,size=56,df=false,ttl:number|undefined,t='';
  for(let i=0;i<tk.length;i++){const k=tk[i];if(k==='-c')n=Number(tk[++i]);else if(/^-c\d+$/.test(k))n=Number(k.slice(2));else if(k==='-s')size=Number(tk[++i]);else if(k==='-M'){const v=tk[++i];if(!['do','dont','want','probe'].includes(v))return out(`ping: invalid -M argument: ${v}`);df=v==='do'||v==='probe';}else if(k==='-t'){ttl=Number(tk[++i]);if(!(ttl>=1&&ttl<=255))return out(`ping: ttl ${tk[i]} out of range`);}else t=k;}
  if(!(size>=0&&size<=65507))return out(`ping: invalid argument: '${size}': out of range: 0 <= value <= 65507`);const ip=resolveT(b,rt,t);if(!ip)return out(`ping: ${t}: Name or service not known`);
  const r=rt.ping(b,d.id,ip,{count:Math.min(100,n||4),size,df,...(ttl?{ttl}:{})});if(r.output.length)return out(r.output.join('\n'),b,r.events);const tl=pingTally(r.events,d.id,n,r.ok);
  return out([`PING ${t} (${ip}) ${size}(${size+28}) bytes of data.`,...Array.from({length:tl.replies},(_,i)=>`${size+8} bytes from ${ip}: icmp_seq=${i+1} ttl=62 time=0.${(312+i*41)%900} ms`),'',`--- ${t} ping statistics ---`,`${n} packets transmitted, ${tl.replies} received, ${Math.round((n-tl.replies)/n*100)}% packet loss, time ${n-1}ms`].join('\n'),b,r.events);}
 if((m=low.match(/^ping(?: -c ?(\d+))? (\S+)(?: -c ?(\d+))?$/))){const n=Math.min(100,Number(m[1]??m[3]??4)),ip=resolveT(b,rt,m[2]);if(!ip)return out(`ping: ${m[2]}: Name or service not known`);
  const r=rt.ping(b,d.id,ip,{count:n,size:56});if(r.output.length)return out(r.output.join('\n'),b,r.events);const t=pingTally(r.events,d.id,n,r.ok);const L=[`PING ${m[2]} (${ip}) 56(84) bytes of data.`];
  for(let i=0;i<n;i++)if(i>=n-t.replies)L.push(`64 bytes from ${ip}: icmp_seq=${i+1} ttl=${ip===addr(b,d,rt).gateway?255:62} time=0.${(312+i*41)%900} ms`);else if(t.unreachable)L.push(`From ${addr(b,d,rt).ip??'0.0.0.0'} icmp_seq=${i+1} Destination Host Unreachable`);
  if(!m[1]&&!m[3])L.push('^C');
  L.push('',`--- ${m[2]} ping statistics ---`,`${n} packets transmitted, ${t.replies} received, ${t.unreachable?`+${n-t.replies} errors, `:''}${Math.round((n-t.replies)/n*100)}% packet loss, time ${n*1000-997}ms`,...(t.replies?['rtt min/avg/max/mdev = 0.312/0.455/0.611/0.102 ms']:[]));return out(L.join('\n'),b,r.events);}
 if((m=low.match(/^(?:traceroute|tracepath)(?: -n)? (\S+)$/))){const ip=resolveT(b,rt,m[1]);if(!ip)return out(`${m[1]}: Name or service not known\nCannot handle "host" cmdline arg \`${m[1]}' on position 1 (argc 1)`);const r=rt.traceroute(b,d.id,ip);if(r.output.length)return out(r.output.join('\n'),b,r.events);const h=hopsFrom(r.output,r.events,r);
  return out([`traceroute to ${m[1]} (${ip}), 30 hops max, 60 byte packets`,...h.map((x,i)=>` ${i+1}  ${x?`${x} (${x})  0.${400+i*90} ms  0.${380+i*90} ms  0.${360+i*90} ms`:'* * *'}`)].join('\n'),b,r.events);}
 // ---- GPU / RDMA host helpers (ConnectX NICs): module EEPROM, RDMA device map, PFC/trust, RoCE GIDs
 if((m=low.match(/^(?:sudo )?ethtool -m (\S+)$/))){const p=ports(d).find(x=>ifName(d,x)===m![1]);if(!p)return out(`netlink error: no device matches name (offset 24)\nnetlink error: No such device`);return out(ethtoolModule(b,d,p,m[1]));}
 const rdma=()=>ports(d).filter(p=>/^(beth|ens\d+f|eth[1-9]|enp)/.test(ifName(d,p))||(d.modelKey==='grand-teton'&&ifName(d,p)!=='eth0')).map((p,i)=>({p,ib:`mlx5_${i}`,nm:ifName(d,p)}));
 if(low==='ibdev2netdev'||low==='ibdev2netdev -v'){const r=rdma();if(!r.length)return out('');return out(r.map(x=>`${x.ib} port 1 ==> ${x.nm} (${linkUp(b,d,x.p)?'Up':'Down'})`).join('\n'));}
 if((m=low.match(/^(?:sudo )?mlnx_qos -i (\S+)(.*)$/))){const nm=m[1];const p=ports(d).find(x=>ifName(d,x)===nm);if(!p)return out(`Netlink error: Cannot find device "${nm}"`);
  const q=structuredClone(((d.net??{}) as {hostQos?:Record<string,{pfc:number[];trust:'pcp'|'dscp'}>}).hostQos??{});const cur=q[nm]??{pfc:[0,0,0,0,0,0,0,0],trust:'pcp'};let changed=false;
  const pf=m[2].match(/--pfc ([01](?:,[01]){7})/);if(pf){cur.pfc=pf[1].split(',').map(Number);changed=true;}const tr=m[2].match(/--trust (pcp|dscp)/);if(tr){cur.trust=tr[1] as 'pcp'|'dscp';changed=true;}
  if(m[2].trim()&&!pf&&!tr)return out('Usage: mlnx_qos -i <interface> [--pfc 0,0,0,1,0,0,0,0] [--trust pcp|dscp]');
  const nb=changed?{...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...x.net,hostQos:{...q,[nm]:cur}} as Device['net']}:x)}:b;
  return out([`DCBX mode: OS controlled`,`Priority trust state: ${cur.trust}`,...(cur.trust==='dscp'?['dscp2prio mapping:',...Array.from({length:8},(_,i)=>`\tprio:${i} dscp:${Array.from({length:8},(_,j)=>String(i*8+j).padStart(2,'0')).join(',')},`)]:[]),'default priority:','Receive buffer size (bytes): 130944,130944,0,0,0,0,0,0,','Cable len: 7','PFC configuration:','\tpriority    0   1   2   3   4   5   6   7',`\tenabled     ${cur.pfc.join('   ')}   `,`\tbuffer      0   0   0   ${cur.pfc[3]?1:0}   0   0   0   0   `,'tc: 1 ratelimit: unlimited, tsa: vendor','\t priority:  1',`tc: 0 ratelimit: unlimited, tsa: ets, bw: 50%`,'\t priority:  0',`tc: 3 ratelimit: unlimited, tsa: ets, bw: 50%`,'\t priority:  3'].join('\n'),nb);}
 if(low==='show_gids'){const r=rdma();const a=addr(b,d,rt);const ipOf=(nm:string)=>nm===ifName(d,nic(b,d))?a.ip:undefined;
  return out(['DEV\tPORT\tINDEX\tGID\t\t\t\t\tIPv4  \t\tVER\tDEV','---\t----\t-----\t---\t\t\t\t\t------------  \t---\t---',...r.flatMap(x=>{const mac=fmtMac(macFor(d.id,x.p)).replace(/[:-]/g,'').toLowerCase();const ll=`fe80:0000:0000:0000:${mac.slice(0,4)}:${mac.slice(4,6)}ff:fe${mac.slice(6,8)}:${mac.slice(8,12)}`;const ip=ipOf(x.nm);
   return [`${x.ib}\t1\t0\t${ll}\t\t\tv1\t${x.nm}`,`${x.ib}\t1\t1\t${ll}\t\t\tv2\t${x.nm}`,...(ip?[`${x.ib}\t1\t2\t0000:0000:0000:0000:0000:ffff:${ip.split('.').map(o=>Number(o).toString(16).padStart(2,'0')).join('').replace(/(.{4})/,'$1:')}\t${ip}  \tv1\t${x.nm}`,`${x.ib}\t1\t3\t0000:0000:0000:0000:0000:ffff:${ip.split('.').map(o=>Number(o).toString(16).padStart(2,'0')).join('').replace(/(.{4})/,'$1:')}\t${ip}  \tv2\t${x.nm}`]:[])];}),`n_gids_found=${r.length*2+(a.ip?2:0)}`].join('\n'));}
 if((m=low.match(/^ethtool (\S+)$/))){const p=ports(d).find(x=>ifName(d,x)===m![1]);if(!p)return out(`Cannot get device settings: No such device\nNo data available`);const st=portStat(b,d,p);
  return out([`Settings for ${m[1]}:`,'\tSupported ports: [ TP FIBRE ]','\tSupported link modes:   1000baseT/Full','\t                        10000baseT/Full','\t                        25000baseCR/Full','\tAdvertised auto-negotiation: Yes',`\tSpeed: ${st.state==='up'?st.speed+'Mb/s':'Unknown!'}`,`\tDuplex: ${st.state==='up'?'Full':'Unknown! (255)'}`,`\tPort: ${st.connector==='RJ45'?'Twisted Pair':'Direct Attach Copper'}`,'\tPHYAD: 0','\tTransceiver: internal','\tAuto-negotiation: on','\tSupports Wake-on: d','\tWake-on: d','\tCurrent message level: 0x00000007 (7)','\t\t\t       drv probe link',`\tLink detected: ${st.state==='up'?'yes':'no'}`].join('\n'));}
 if(low==='lldpctl'||low==='lldpcli show neighbors'){const ns=neighbors(b,d);return out(['-------------------------------------------------------------------------------','LLDP neighbors:','-------------------------------------------------------------------------------',...ns.map(n=>[`Interface:    ${ifName(d,n.p)}, via: LLDP, RID: 1, Time: 0 day, 02:13:44`,'  Chassis:     ',`    ChassisID:    mac ${fmtMac(macFor(n.peer.id,''))}`,`    SysName:      ${n.peer.name}`,`    SysDescr:     ${n.model}`,`    Capability:   Bridge, ${n.peer.kind==='switch'?'on':'off'}`,`    Capability:   Router, ${n.peer.kind==='router'||extOf(n.peer).ipRouting?'on':'off'}`,'  Port:        ',`    PortID:       ifname ${cliName(n.peer,n.peerPort)}`,`    PortDescr:    ${cliName(n.peer,n.peerPort)}`,'-------------------------------------------------------------------------------'].join('\n'))].join('\n'));}
 if(low==='ip -br link'||low==='ip -brief link')return out(ports(d).map(p=>`${ifName(d,p).padEnd(16)} ${(linkUp(b,d,p)?'UP':'DOWN').padEnd(14)} ${fmtMac(macFor(d.id,p))} <BROADCAST,MULTICAST${linkUp(b,d,p)?',UP,LOWER_UP':''}>`).concat(['lo               UNKNOWN        00:00:00:00:00:00 <LOOPBACK,UP,LOWER_UP>']).join('\n'));
 if(low==='ip -br addr'||low==='ip -br a'||low==='ip -brief address'){const a=addr(b,d,rt);return out(['lo               UNKNOWN        127.0.0.1/8 ::1/128',...ports(d).map(p=>`${ifName(d,p).padEnd(16)} ${(linkUp(b,d,p)?'UP':'DOWN').padEnd(14)} ${p===p0&&a.ip&&a.mask?`${a.ip}/${mask2len(a.mask)} `:''}fe80::${macFor(d.id,p).slice(9).replace(/:/g,'')}/64`)].join('\n'));}
 if(/^ss -(tuln|lntu|ltn|tln|lnt)$/.test(low))return out(['Netid State  Recv-Q Send-Q Local Address:Port  Peer Address:Port','udp   UNCONN 0      0            0.0.0.0:68         0.0.0.0:*','udp   UNCONN 0      0          127.0.0.1:323        0.0.0.0:*','tcp   LISTEN 0      128          0.0.0.0:22         0.0.0.0:*','tcp   LISTEN 0      4096       127.0.0.1:631        0.0.0.0:*','tcp   LISTEN 0      128             [::]:22            [::]:*'].join('\n'));
 if((m=low.match(/^mtr (?:-r )?(?:-c ?(\d+) )?(?:-r )?(\S+)$/))){const ip=resolveT(b,rt,m[2]);if(!ip)return out(`mtr: Failed to resolve host: ${m[2]}: Name or service not known`);const r=rt.traceroute(b,d.id,ip),h=hopsFrom(r.output,r.events,r),c=Number(m[1]??10);
  return out([`Start: ${new Date().toISOString().replace('T',' ').slice(0,19)}+0000`,`HOST: ${hostLabel(d).toLowerCase().padEnd(26)} Loss%   Snt   Last   Avg  Best  Wrst StDev`,...h.map((x,i)=>`  ${String(i+1).padStart(2)}.|-- ${(x??'???').padEnd(26)} ${x?'  0.0%':'100.0%'} ${String(c).padStart(5)}  ${x?(0.4+i*0.3).toFixed(1).padStart(5):'  0.0'} ${x?(0.5+i*0.3).toFixed(1).padStart(5):'  0.0'} ${x?(0.3+i*0.3).toFixed(1).padStart(5):'  0.0'} ${x?(0.8+i*0.3).toFixed(1).padStart(5):'  0.0'}   0.1`)].join('\n'),b,r.events);}
 if((m=raw.match(/^(?:sudo\s+)?hostnamectl set-hostname (\S+)$/))){const nm=m[1];return out('',{...b,devices:b.devices.map(x=>x.id===d.id?{...x,name:nm}:x)});}
 if(low==='hostname')return out(hostLabel(d).toLowerCase());
 if((m=low.match(/^dhclient(?: -v)?(?: (\S+))?$/))){const r=rt.dhcpRenew(b,d.id);const a=addr(r.board,d,rt);const nm=m[1]??ifName(d,p0);
  if(!low.includes('-v'))return out(r.result.ok?'':`dhclient: No DHCPOFFERS received.`,r.board,r.result.events);
  return out([`Internet Systems Consortium DHCP Client 4.4.3`,`Listening on LPF/${nm}/${fmtMac(macFor(d.id,p0))}`,`DHCPDISCOVER on ${nm} to 255.255.255.255 port 67 interval 3`,...(r.result.ok&&a.ip?[`DHCPOFFER of ${a.ip} from ${extOf(at(r.board,d.id)!).lease?.server??a.gateway}`,`DHCPREQUEST for ${a.ip} on ${nm} to 255.255.255.255 port 67`,`DHCPACK of ${a.ip} from ${extOf(at(r.board,d.id)!).lease?.server??a.gateway}`,`bound to ${a.ip} -- renewal in 43185 seconds.`]:['No DHCPOFFERS received.'])].join('\n'),r.board,r.result.events);}
 if((m=low.match(/^(?:nslookup|host)\s+(\S+)(?:\s+(\S+))?$/))){const r=dnsLookup(b,rt,d,m[1],m[2]);if(!r.server)return out(';; connection timed out; no servers could be reached');
  if(low.startsWith('host '))return out(r.ip?`${r.fqdn} has address ${r.ip}`:`Host ${m[1]} not found: 3(NXDOMAIN)`);
  return out(r.ip?`Server:\t\t${r.server}\nAddress:\t${r.server}#53\n\n${r.authoritative?'':'Non-authoritative answer:\n'}Name:\t${r.fqdn}\nAddress: ${r.ip}\n`:`Server:\t\t${r.server}\nAddress:\t${r.server}#53\n\n** server can't find ${m[1]}: NXDOMAIN\n`);}
 if((m=low.match(/^dig\s+(?:\+short\s+)?(\S+)(?:\s+\+short)?$/))){const r=dnsLookup(b,rt,d,m[1]);if(low.includes('+short'))return out(r.ip??'');return out(`; <<>> DiG 9.16.23 <<>> ${m[1]}\n;; ->>HEADER<<- opcode: QUERY, status: ${r.ip?'NOERROR':'NXDOMAIN'}, id: ${(m[1].length*7919)%65535}\n;; QUESTION SECTION:\n;${m[1]}.\t\t\tIN\tA\n${r.ip?`\n;; ANSWER SECTION:\n${m[1]}.\t\t300\tIN\tA\t${r.ip}\n`:''}\n;; SERVER: ${r.server??'0.0.0.0'}#53(${r.server??'0.0.0.0'})`);}
 if((m=raw.match(/^curl\s+(?:-[a-zA-Z]+\s+)*(\S+)$/))){const w=web(b,rt,d,m[1]);return out(w.ok?w.body:`curl: (${w.code}) ${w.err}`+webTip(w.code));}
 if(/^(ntpdate -q|chronyc sources)/.test(low)){const ntp=b.devices.find(x=>x.net?.services?.ntp?.master);return out(ntp?`server ${ntpAddr(ntp)}, stratum ${ntp.net!.services!.ntp!.stratum??8}, offset -0.000213, delay 0.02563\n${new Date().toUTCString()} ntpdate: adjust time server ${ntpAddr(ntp)} offset -0.000213 sec`:'ntpdate: no server suitable for synchronization found');}
 // systemd services on Linux servers (nginx/httpd, rsyslog, named/bind9, chronyd, tftpd, vsftpd, snmpd, sshd) → device services
 if((m=low.match(/^(?:sudo\s+)?systemctl\s+(start|stop|restart|enable --now|disable --now|status|is-active)\s+(\S+?)(?:\.service)?$/))){
  const SVC:Record<string,'http'|'syslog'|'dns'|'ntp'|'tftp'|'ftp'|'snmp'|'ssh'>={nginx:'http',httpd:'http',apache2:'http',rsyslog:'syslog','syslog-ng':'syslog',named:'dns',bind9:'dns',dnsmasq:'dns',unbound:'dns',chronyd:'ntp',ntpd:'ntp','tftpd-hpa':'tftp',tftpd:'tftp',vsftpd:'ftp',snmpd:'snmp',sshd:'ssh',ssh:'ssh'};
  const k=SVC[m[2]];if(!k)return out(`Failed to ${m[1].split(' ')[0]} ${m[2]}.service: Unit ${m[2]}.service not found.`);
  const sv0=d.net?.services??{},isOn=k==='http'?(sv0.http?sv0.http.enabled:d.kind==='server'):k==='syslog'?!!sv0.syslog?.server:k==='ntp'?!!sv0.ntp?.master:k==='ssh'?(sv0.ssh?sv0.ssh.enabled:d.kind==='server'):k==='snmp'?!!sv0.snmp?.communities?.length:!!(sv0[k] as {enabled?:boolean}|undefined)?.enabled;
  if(m[1]==='status'||m[1]==='is-active')return out(m[1]==='is-active'?(isOn?'active':'inactive'):`● ${m[2]}.service\n     Loaded: loaded (/usr/lib/systemd/system/${m[2]}.service; ${isOn?'enabled':'disabled'})\n     Active: ${isOn?'active (running)':'inactive (dead)'}`);
  const on=m[1]!=='stop'&&!m[1].startsWith('disable');const n=structuredClone(d.net??{});const sv=(n.services??={});
  if(k==='http')sv.http={...sv.http,enabled:on};else if(k==='syslog')sv.syslog={...sv.syslog,server:on};else if(k==='dns')sv.dns={enabled:on,records:sv.dns?.records??[]};
  else if(k==='ntp')sv.ntp={...sv.ntp,master:on,stratum:sv.ntp?.stratum??3};else if(k==='snmp')sv.snmp={...sv.snmp,communities:on?(sv.snmp?.communities?.length?sv.snmp.communities:[{name:'public',mode:'ro'}]):[]};
  else if(k==='ssh')sv.ssh={enabled:on,version:2};else sv[k]={enabled:on};
  return out('',{...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:n}:x)});}
 // ---- Linux services (lab: systemd units + dnsmasq/hosts files map to net.services / net.dhcpPools)
 if((m=raw.match(/^echo\s+["']?(\d+\.\d+\.\d+\.\d+)\s+([\w.-]+)(?:\s+[\w.-]+)*["']?\s*>>\s*\/etc\/hosts$/))){const sv=structuredClone(d.net?.services??{}) as NonNullable<NonNullable<Device['net']>['services']>;sv.dns={enabled:sv.dns?.enabled??false,records:[...(sv.dns?.records??[]).filter(r=>r.name!==m![2]),{name:m[2],type:'A',value:m[1]}]};return out('',{...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...x.net,services:sv}}:x)});}
 if(low==='cat /etc/hosts')return out(['127.0.0.1   localhost localhost.localdomain','::1         localhost localhost.localdomain',...(d.net?.services?.dns?.records??[]).filter(r=>r.type==='A').map(r=>`${r.value.padEnd(11)} ${r.name}`)].join('\n'));
 if((m=raw.match(/^echo\s+["']?dhcp-(range|option)=([\w-]+),(.+?)["']?\s*>>\s*\/etc\/dnsmasq\.conf$/))){const pools=structuredClone(d.net?.dhcpPools??[]);const tag=m[2],args=m[3].split(',').map(x=>x.trim());let p=pools.find(x=>x.name===tag);
  if(m[1]==='range'){const [start,end,mask]=args;if(!isIp(start)||!isIp(end)||!isMask(mask??''))return out('dnsmasq: bad dhcp-range (expected tag,start,end,mask)');const net=netOf(start,mask);const excl:string[]=[];for(let x=ip2n(net)+1;x<ip2n(start)&&excl.length<1024;x++)excl.push(n2ip(x));const bc=ip2n(net)+2**(32-mask2len(mask))-1;for(let x=ip2n(end)+1;x<bc&&excl.length<2048;x++)excl.push(n2ip(x));
   if(!p){p={name:tag,network:net,mask};pools.push(p);}p.network=net;p.mask=mask;p.excluded=excl;}
  else{const [opt,val]=args;if(!p)return out(`dnsmasq: dhcp-option for unknown tag ${tag} (define dhcp-range first)`);if(!isIp(val??''))return out('dnsmasq: bad dhcp-option value');if(opt==='3'||opt==='option:router')p.gateway=val;else if(opt==='6'||opt==='option:dns-server')p.dns=val;else return out(`dnsmasq: option ${opt} not modelled (use 3=router or 6=dns-server)`);}
  return out('',{...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...x.net,dhcpPools:pools}}:x)});}
 if(low==='cat /etc/dnsmasq.conf'){const base=((): string=>{return ((d.net?.dhcpPools??[]).flatMap(p=>{const sp=poolSpan(p),st=sp?.first??'',en=sp?.last??''; /* runs or single addresses (src/net/dhcpPool.ts, B6-1) */return [`dhcp-range=${p.name},${st},${en},${p.mask}`,...(p.gateway?[`dhcp-option=${p.name},3,${p.gateway}`]:[]),...(p.dns?[`dhcp-option=${p.name},6,${p.dns}`]:[])];}).join('\n'));})();const extra=((d.net as {hostExtra?:{files?:Record<string,string>}}|undefined)?.hostExtra?.files?.['/etc/dnsmasq.conf']??'').split('\n').filter(l=>l&&!/^dhcp-(range|option)=/.test(l));return out([base,...extra].filter(Boolean).join('\n'));}
 if(/^(?:sudo\s+)?nmcli\s+(?:dev|device)\s+wifi(\s+list)?$/.test(low)){const n=wifiScan(b,d);const nmSec=(s:string)=>s==='open'?'--':s==='wpa3-enterprise'?'WPA3 802.1X':s==='wpa2-enterprise'?'WPA2 802.1X':s==='wpa3'?'WPA3':'WPA2';return out(['IN-USE  SSID'.padEnd(30)+'MODE   CHAN  SIGNAL  SECURITY',...n.map(x=>`${x.inUse?'*':' '}       ${x.ssid.padEnd(22)}Infra  ${String(x.channel).padEnd(6)}${String(x.signal).padEnd(8)}${nmSec(x.security)}`)].join('\n'));}
 if((m=raw.trim().match(/^(?:sudo\s+)?nmcli\s+(?:dev|device)\s+wifi\s+connect\s+("[^"]+"|\S+)(?:\s+(?:802-1x\.identity|user)\s+(\S+)\s+(?:802-1x\.password|password)\s+(\S+)|\s+password\s+(\S+))?$/)))return wifiJoin(b,rt,d,m[1].replace(/"/g,''),m[4],out,`Device 'wlan0' successfully activated.`,m[2],m[3]);
 if(/^(?:sudo\s+)?nmcli\s+(?:dev|device)\s+disconnect\s+wlan0$/.test(low))return out(`Device 'wlan0' successfully disconnected.`,setWifi(b,d,undefined));
 if(/^iw\s+dev\s+wlan0\s+link$/.test(low)||low==='iwconfig')return out(wifiStatus(b,d));
 if(low==='cat /etc/resolv.conf'){const a=addr(b,d,rt);return out(`# Generated by NetworkManager\n${extOf(d).domain?`search ${extOf(d).domain}\n`:''}${a.dns?`nameserver ${a.dns}`:''}`);}
 if(low==='cat /etc/hostname')return out(hostLabel(d).toLowerCase());
 if(low==='uname -a')return out(`Linux ${hostLabel(d).toLowerCase()} 5.14.0-427.el9.x86_64 #1 SMP PREEMPT_DYNAMIC x86_64 GNU/Linux`);
 if(low==='ifconfig'||/^ifconfig \S+$/.test(low)){const a=addr(b,d,rt),only=low.split(' ')[1];const blocks=ports(d).filter(p=>!only||ifName(d,p)===only).map(p=>{const t=portTraffic(d.id,p),st=portStat(b,d,p),up=linkUp(b,d,p);const LC=liveCounters(b,d,p),rx=LC.inBytes,tx=LC.outBytes;void t;void st;
  return [`${ifName(d,p)}: flags=${up?'4163<UP,BROADCAST,RUNNING,MULTICAST>':'4099<UP,BROADCAST,MULTICAST>'}  mtu 1500`,...(p===p0&&a.ip&&a.mask?[`        inet ${a.ip}  netmask ${a.mask}  broadcast ${bcastOf(a.ip,a.mask)}`]:[]),`        ether ${fmtMac(macFor(d.id,p))}  txqueuelen 1000  (Ethernet)`,`        RX packets ${Math.round(rx/800)}  bytes ${rx} (${(rx/1048576).toFixed(1)} MiB)`,'        RX errors 0  dropped 0  overruns 0  frame 0',`        TX packets ${Math.round(tx/900)}  bytes ${tx} (${(tx/1048576).toFixed(1)} MiB)`,'        TX errors 0  dropped 0 overruns 0  carrier 0  collisions 0',''].join('\n');});
  if(only&&!blocks.length)return out(`${only}: error fetching interface information: Device not found`);return out([...blocks,'lo: flags=73<UP,LOOPBACK,RUNNING>  mtu 65536\n        inet 127.0.0.1  netmask 255.0.0.0\n        loop  txqueuelen 1000  (Local Loopback)'].join('\n'));}
 if(low==='clear')return out('');
 if(low==='help')return out('Commands: ip addr|route|neigh|link [add|del] | ping -c N host | traceroute | mtr | ethtool IFACE | lldpctl | ss -tuln | dhclient IFACE | nslookup|host|dig NAME | curl URL | ssh user@host | telnet host | ntpdate -q | cat /etc/resolv.conf | hostname');
 return out(`-bash: ${raw.split(/\s+/)[0]}: command not found`);
}

/* ---- Wi-Fi: clients associate by SSID (net.wifi); APs map SSIDs to VLANs (net.ssids) ---- */
function setWifi(b:Board,d:Device,w:{ssid:string;psk?:string;user?:string;password?:string}|undefined):Board{return {...b,devices:b.devices.map(x=>{if(x.id!==d.id)return x;const n={...(x.net??{})};if(w)n.wifi=w;else delete n.wifi;delete n.lease;return {...x,net:n};})};}
function wifiJoin(b:Board,rt:NetRuntime,d:Device,ssid:string,psk:string|undefined,out:(o:string,b?:Board,e?:SimEvent[])=>Out,ok:string,user?:string,password?:string):Out{
 const nb=setWifi(b,d,{ssid,...(psk?{psk}:{}),...(user?{user}:{}),...(password?{password}:{})}),st=wifiAssociations(nb).find(w=>w.client.id===d.id);
 if(!st?.ap)return out(`${d.kind==='workstation'&&!/linux/i.test(String(d.modelKey))?'There is no profile/network matching':'Error: Connection activation failed:'} ${st?.reason??'not associated'}`,nb);
 if(nb.devices.find(x=>x.id===d.id)!.net?.host?.mode==='static')return out(`${ok} (${st.reason})`,nb);
 const r=rt.dhcpRenew(nb,d.id);return out(`${ok} (${st.reason})${r.result.ok?'':'\nDHCP: no offer received on this SSID/VLAN.'}`,r.board,r.result.events);}
export {hasWifiNic,wifiScan,type WifiNetwork} from './net/wifiClient.ts';
import {wifiScan} from './net/wifiClient.ts';
/** Join an SSID with a passphrase (the Desktop Wi-Fi app / netsh wlan connect / nmcli): associates, then leases an address by DHCP. */
export function wifiConnect(b:Board,rt:NetRuntime,d:Device,ssid:string,psk?:string,eapUser?:string,eapPassword?:string):{board:Board;ok:boolean;message:string;events?:SimEvent[]}{
 const nb=setWifi(b,d,{ssid,...(psk?{psk}:{}),...(eapUser?{user:eapUser,password:eapPassword??''}:{})}),st=wifiAssociations(nb).find(w=>w.client.id===d.id);
 if(!st?.ap)return {board:b,ok:false,message:st?.reason??'Not associated'};
 if(nb.devices.find(x=>x.id===d.id)!.net?.host?.mode==='static')return {board:nb,ok:true,message:`Connected to ${ssid} (${st.reason})`};
 const r=rt.dhcpRenew(nb,d.id);return {board:r.board,ok:true,message:`Connected to ${ssid}${r.result.ok?' — got an address by DHCP':' — but no DHCP offer on this network'}`,events:r.result.events};
}
/** Forget the saved network (disconnect). */
export const wifiForget=(b:Board,d:Device):Board=>setWifi(b,d,undefined);
export function wifiStatus(b:Board,d:Device):string{const st=wifiAssociations(b).find(w=>w.client.id===d.id);if(!st)return 'Wi-Fi: not configured';return st.ap?`SSID ${st.ssid} · AP ${st.ap.name} · ${st.security?.toUpperCase()} · VLAN ${st.vlan} · state connected`:`SSID ${st.ssid} · state disconnected (${st.reason})`;}

/** Host NIC MTU (ip link set … mtu N / netsh … mtu=N). */
function setMtu(b:Board,d:Device,mtu:number):Board{const p=nic(b,d);return {...b,devices:b.devices.map(x=>x.id!==d.id?x:{...x,net:{...(x.net??{}),ifaces:{...(x.net?.ifaces??{}),[p]:{...(x.net?.ifaces?.[p]??{}),mtu}}}})};}

function appliance(b:Board,rt:NetRuntime,d:Device,raw:string,out:(o:string,b?:Board,e?:SimEvent[])=>Out):Out{
 const low=raw.toLowerCase().replace(/\s+/g,' ');const a=addr(b,d,rt),p=nic(b,d);
 if(/^show (ip|network|status)( interface)?$/.test(low)||low==='status')return out([`${d.kind==='phone'?'Network Configuration':/^(g\d-|camera)/i.test(String(d.modelKey??''))?'Camera Network Interface':'AP Management Interface'} (${hostLabel(d)})`,`  Link            : ${linkUp(b,d,p)?'Up':'Down'}${portStat(b,d,p).poe?.status==='delivering'?' (PoE powered)':''}`,`  MAC Address     : ${fmtMac(macFor(d.id,p),'cisco')}`,`  DHCP            : ${a.mode==='static'?'Disabled':'Enabled'}`,`  IP Address      : ${a.ip??'0.0.0.0'}`,`  Subnet Mask     : ${a.mask??'0.0.0.0'}`,`  Default Router  : ${a.gateway??'0.0.0.0'}`,`  DNS Server      : ${a.dns??'0.0.0.0'}`].join('\n'));
 let m=low.match(/^ping (\S+)$/);
 if(m){const ip=resolveT(b,rt,m[1]);if(!ip)return out(`Unknown host ${m[1]}`);const r=rt.ping(b,d.id,ip,{count:5}),t=pingTally(r.events,d.id,5,r.ok);return out(`Sending 5 ICMP echoes to ${ip}\n${t.marks}\nSuccess rate is ${t.replies*20} percent (${t.replies}/5)`,b,r.events);}
 m=low.match(/^(renew|dhcp renew)$/);if(m){const r=rt.dhcpRenew(b,d.id);return out(r.result.ok?'DHCP lease renewed.':'DHCP renew failed: no offer received.',r.board,r.result.events);}
 let mm:RegExpMatchArray|null;
 if((mm=low.match(/^ip address (\S+) (\S+)(?: (\S+))?$/))){if(!isIp(mm[1])||!isMask(mm[2])||(mm[3]&&!isIp(mm[3])))return out('% Invalid address, mask or gateway');return out('IP configuration saved. (static)',setHost(b,d,{mode:'static',ip:mm[1],mask:mm[2],gateway:mm[3],dns:extOf(d).host?.dns}));}
 if(low==='ip address dhcp'){const r=rt.dhcpRenew(setHost(b,d,{mode:'dhcp'}),d.id);return out(r.result.ok?'DHCP enabled — lease obtained.':'DHCP enabled — no offer received yet.',r.board,r.result.events);}
 if((mm=low.match(/^ip (?:dns|name-server) (\S+)$/))){if(!isIp(mm[1]))return out('% Invalid address');const h=extOf(d).host??{mode:'dhcp' as const};return out('DNS server saved.',setHost(b,d,{...h,dns:mm[1]}));}
 if(d.kind==='ap'){const ss=d.net?.ssids??[];const save=(list:typeof ss)=>({...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...(x.net??{}),ssids:list}}:x)});
  if((mm=raw.trim().match(/^wlan\s+(\S+)\s+(\d{1,4})(?:\s+(open|wpa2|wpa3)(?:\s+(\S+))?)?$/i))){const v=Number(mm[2]),sec=(mm[3]??'wpa2').toLowerCase() as 'open'|'wpa2'|'wpa3',psk=mm[4];
   if(v<1||v>4094)return out('% VLAN must be 1-4094');if(sec!=='open'&&(!psk||psk.length<8))return out('% WPA2/WPA3 needs a pre-shared key of at least 8 characters: wlan NAME VLAN wpa2 PSK');
   return out(`WLAN ${mm[1]} → VLAN ${v} (${sec.toUpperCase()}) enabled.`,save([...ss.filter(x=>x.name!==mm![1]),{name:mm[1],vlan:v,security:sec,...(psk&&sec!=='open'?{psk}:{})}]));}
  if((mm=raw.trim().match(/^no\s+wlan\s+(\S+)$/i)))return ss.some(x=>x.name===mm![1])?out(`WLAN ${mm[1]} removed.`,save(ss.filter(x=>x.name!==mm![1]))):out(`% WLAN ${mm[1]} does not exist`);
  if(/^show (wlan|wlan summary|ssid)$/.test(low)){const as=wifiAssociations(b).filter(w=>w.ap?.id===d.id);return out(['WLAN  SSID                 VLAN  Security  Clients','----  -------------------  ----  --------  -------',...ss.map((x,i)=>`${String(i+1).padEnd(4)}  ${x.name.padEnd(19)}  ${String(x.vlan).padEnd(4)}  ${x.security.toUpperCase().padEnd(8)}  ${as.filter(w=>w.ssid===x.name).length}`)].join('\n'));}
  if(/^show (wireless )?clients?( summary)?$/.test(low)){const as=wifiAssociations(b).filter(w=>w.ap?.id===d.id);return out([`Number of clients: ${as.length}${as.length>30?'  (above the 25–30 clients-per-AP guidance)':''}`,'Client           SSID                 VLAN  IP',...as.map(w=>`${w.client.name.padEnd(16)} ${w.ssid.padEnd(20)} ${String(w.vlan).padEnd(5)} ${addr(b,w.client,rt).ip??'-'}`)].join('\n'));}
 }
 if(low==='help'||low==='?')return out(`Commands: show ip | ip address A M [GW] | ip address dhcp | ip dns A | show network | status | ping HOST | renew${d.kind==='ap'?' | wlan SSID VLAN [open|wpa2|wpa3] [PSK] | no wlan SSID | show wlan summary | show clients':''}`);
 return out(`% Unknown command "${raw}". Type help.`);
}

/** Write a host's IP configuration from the command line (netsh / ip addr): static clears the DHCP lease. */
function setHost(b:Board,d:Device,h:{mode:'static'|'dhcp';ip?:string;mask?:string;gateway?:string;dns?:string}):Board{
 const keep=(({os,vlanTag,igmpJoins,dot1x})=>Object.fromEntries(Object.entries({os,vlanTag,igmpJoins,dot1x}).filter(([,v])=>v!==undefined)))(((d.net?.host??{}) as Record<string,unknown>)); /* the host's OS (Windows Server), VLAN tag, joins and supplicant survive an address change */
 const n={...structuredClone(d.net??{}),host:{...keep,...Object.fromEntries(Object.entries(h).filter(([,v])=>v!==undefined))} as typeof h} as NonNullable<Device['net']>&{apipa?:boolean};
 if(h.mode==='static'){delete n.lease;delete n.apipa;}
 return {...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:n}:x)};
}

const ipsOf=(x:Device)=>{const n=x.net;if(!n)return [];return [n.host?.ip,n.lease?.ip,...Object.values(n.svis??{}).map(v=>v.ip),...Object.values(n.loopbacks??{}).map(v=>v.ip),...Object.values(n.ifaces??{}).map(v=>v.ip)].filter((v):v is string=>Boolean(v));};
const ntpAddr=(x:Device)=>ipsOf(x)[0]??'0.0.0.0';
/** Resolve a name via the host's DNS server: records on a device running a DNS service (ip dns server / server DNS), else the engine's resolver. */
function dnsLookup(b:Board,rt:NetRuntime,d:Device,name:string,server?:string):{server?:string;ip?:string;fqdn:string;authoritative:boolean;timeout?:boolean;noServer?:boolean}{
 const a=addr(b,d,rt);const srv=server??a.dns;if(!srv)return {fqdn:name,authoritative:false,noServer:true};
 if(isIp(name))return {server:srv,ip:name,fqdn:name,authoritative:false};
 const req=reqOf(rt);
 if(req){const r=req(b,d.id,{app:'dns',target:srv,name});if(r.app.ok)return {server:srv,ip:r.app.details?.address,fqdn:name,authoritative:false};if(/NXDOMAIN/i.test(r.app.summary))return {server:srv,fqdn:name,authoritative:false};return {server:srv,fqdn:name,authoritative:false,timeout:true};}
 const owner=b.devices.find(x=>ipsOf(x).includes(srv));
 if(!owner)return {server:srv,fqdn:name,authoritative:false,timeout:true};
 try{if(!rt.ping(b,d.id,srv,{count:1}).ok)return {server:srv,fqdn:name,authoritative:false,timeout:true};}catch{/* ignore */}
 const recs=owner.net?.services?.dns?.records??[];const want=name.toLowerCase();
 let rec=recs.find(r=>r.name.toLowerCase()===want||r.name.toLowerCase()===`${want}.${(owner.net?.domain??'').toLowerCase()}`);
 for(let i=0;rec?.type==='CNAME'&&i<4;i++)rec=recs.find(r=>r.name.toLowerCase()===rec!.value.toLowerCase());
 const dnsOn=owner.net?.services?.dns?.enabled??(owner.kind==='server');
 if(!dnsOn)return {server:srv,fqdn:name,authoritative:false,timeout:true};
 return {server:srv,ip:rec?.value??(recs.length?undefined:rt.resolve(b,name)),fqdn:rec?.name??name,authoritative:false};
}
/** HTTP(S) GET from a host: resolves the name, checks reachability and that the target runs the web service. */
/** Failures that come back at once (ICMP unreachable / no route / no gateway / link down) — only silent drops time out. */
const NOROUTE=/no route|unreachable|prohibited|no default gateway|link down|no IP address|not routing|transmit failed/i;
function web(b:Board,rt:NetRuntime,d:Device,url:string):{ok:true;body:string}|{ok:false;code:number;err:string}{
 const m=url.match(/^(?:(https?):\/\/)?([^/:]+)(?::(\d+))?(\/.*)?$/i);if(!m)return {ok:false,code:3,err:'URL using bad/illegal format or missing URL'};
 const https=(m[1]??'http').toLowerCase()==='https',host=m[2];const port=Number(m[3]??(https?443:80));
 const req=reqOf(rt);
 if(req){const r=req(b,d.id,{app:https?'https':'http',target:host});if(r.app.ok){const title=r.app.details?.title??host;return {ok:true,body:`<!DOCTYPE html>\n<html>\n<head><title>${title}</title></head>\n<body>\n<h1>${title}</h1>\n<p>Served by ${r.app.details?.server??host} over ${https?'HTTPS':'HTTP'}.</p>\n</body>\n</html>`};}
  const sm=r.app.summary;if(/Could not resolve|Unknown host/i.test(sm))return {ok:false,code:6,err:`Could not resolve host: ${host}`};if(/refused|RST|closed/i.test(sm))return {ok:false,code:7,err:`Failed to connect to ${host} port ${port}: Connection refused`};if(NOROUTE.test(sm))return {ok:false,code:7,err:`Failed to connect to ${host} port ${port} after 3 ms: No route to host`};return {ok:false,code:28,err:`Failed to connect to ${host} port ${port} after 21000 ms: Timed out`};}
 const ip=isIp(host)?host:dnsLookup(b,rt,d,host).ip;if(!ip)return {ok:false,code:6,err:`Could not resolve host: ${host}`};
 try{const pr=rt.ping(b,d.id,ip,{count:1});if(!pr.ok){const why=[...pr.output,...pr.events.map(e=>e.reason??'')].join(' ');return NOROUTE.test(why)?{ok:false,code:7,err:`Failed to connect to ${host} port ${port} after 3 ms: No route to host`}:{ok:false,code:28,err:`Failed to connect to ${host} port ${port} after 21000 ms: Timed out`};}}catch{/* ignore */}
 const t=b.devices.find(x=>ipsOf(x).includes(ip));const h=t?.net?.services?.http;
 const on=t&&(h?(https?h.https:h.enabled):t.kind==='server'&&!https);
 if(!on)return {ok:false,code:7,err:`Failed to connect to ${host} port ${port}: Connection refused`};
 const title=h?.title??`${t!.name} web server`;
 return {ok:true,body:`<!DOCTYPE html>\n<html>\n<head><title>${title}</title></head>\n<body>\n<h1>${title}</h1>\n<p>Served by ${t!.name} (${ip}) over ${https?'HTTPS':'HTTP'}.</p>\n</body>\n</html>`};
}

type AppQ={app:'dns'|'http'|'https'|'ssh'|'telnet';target:string;name?:string;user?:string;password?:string};
type AppR={ok:boolean;output:string[];app:{ok:boolean;summary:string;details?:Record<string,string>}};
function reqOf(rt:NetRuntime):((b:Board,from:string,q:AppQ)=>AppR)|undefined{const r=(rt as unknown as {request?:(b:Board,from:string,q:AppQ)=>AppR}).request;return typeof r==='function'?r.bind(rt):undefined;}
const tip=(t:string)=>cliTipsOn()?`\nTip: ${t}`:'';

const webTip=(code:number)=>code===7?tip('the server refused the connection — enable HTTP/HTTPS on it (Config → Services & access, or `ip http server`).'):code===6?tip('the name did not resolve — check the DNS server and its A record (nslookup <name>).'):code===28?tip('no answer — check the path with ping/tracert and any ACL in between.'):'';

/** Windows ping summary: always the Packets line; sub-millisecond replies give Minimum/Average 0 ms like real Windows. */
function winPingFix(txt:string,n:number,ip:string):string{
 const rep=[...txt.matchAll(/^Reply from \S+: bytes=\d+ time([<=])(\d+)ms/gm)];const lost=(txt.match(/^(Request timed out\.|General failure\.|PING: transmit failed)/gm)??[]).length;const unr=(txt.match(/Destination (host|net) unreachable/g)??[]).length;
 if(!/Packets: Sent =/.test(txt))txt=txt.replace(/\s*$/,'')+`\n\nPing statistics for ${ip}:\n    Packets: Sent = ${n}, Received = ${rep.length+unr}, Lost = ${n-rep.length-unr} (${Math.round((n-rep.length-unr)/n*100)}% loss),`;
 if(rep.length){const ms=rep.map(m=>m[1]==='<'?0:Number(m[2]));const mn=Math.min(...ms),mx=Math.max(...ms),av=Math.round(ms.reduce((a,x)=>a+x,0)/ms.length);const line=`    Minimum = ${mn}ms, Maximum = ${mx}ms, Average = ${av}ms`;
  txt=/Minimum = /.test(txt)?txt.replace(/^\s*Minimum = .*$/m,line):txt.replace(/\s*$/,'')+`\nApproximate round trip times in milli-seconds:\n${line}`;}
 return txt;}
/** Windows tracert resolves hop names (reverse DNS) unless -d: a DNS A record or the provider's own device name. */
function winTraceNames(b:Board,txt:string):string{
 const ptr=new Map<string,string>();for(const x of b.devices){for(const r of x.net?.services?.dns?.records??[])if(r.type==='A'&&isIp(r.value))ptr.set(r.value,r.name);}
 const owner=(ip:string)=>b.devices.find(x=>Object.values(x.net?.ifaces??{}).some(c=>c.ip===ip||Object.values(c.sub??{}).some(sb=>sb.ip===ip))||Object.values(x.net?.loopbacks??{}).some(l=>l.ip===ip)||Object.values(x.net?.svis??{}).some(v=>v.ip===ip));
 return txt.replace(/^([ \t]+\d+[ \t]+.*?ms[ \t]+)(\d+\.\d+\.\d+\.\d+)[ \t]*$/gm,(all,pre:string,ip:string)=>{const nm=ptr.get(ip)??((o=>o&&/^(ISP|MPLS|carrier|internet)/i.test(o.name)?o.name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')+'.net':undefined)(owner(ip)));return nm?`${pre}${nm} [${ip}]`:all;});}

/** DHCP option 15: the domain-name of the pool that leased this host its address (IOS `domain-name`, UniFi network domain). */
function dhcpDomain(b:Board,d:Device,a:{ip?:string;mask?:string;method?:string}):string|undefined{if(d.net?.host?.mode!=='dhcp'||!a.ip)return;
 for(const x of b.devices)for(const p of x.net?.dhcpPools??[]){const dm=(p as {domain?:string}).domain;if(dm&&p.mask&&netOf(a.ip,p.mask)===p.network)return dm;}}
const netPfx6=(a:string,len:number)=>net6(a,len);
