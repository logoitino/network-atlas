/* Meta FBOSS (Wedge / Minipack / Backpack): CentOS-style root shell with the `fboss2` CLI.
   Configuration is normally agent JSON; the lab maps `fboss2 config …` / `fboss2 set port …` to Device.net. */
import {medium,ports,type Board,type Device} from '../board.ts';
import {portOptic} from '../hardware.ts';
import {portStat,fmtMac,macFor} from '../portTelemetry.ts';
import type {NetRuntime} from '../net/types.ts';
import {cliName,resolveIf,extOf,cloneNet,patchDevice,hostLabel,mask2len,parseCidr,netOf,isIp,ip2n,serialOf,pidOf,hopsFrom,pingTally} from './common.ts';
import * as S from './show.ts';
import type {CliSession,CliResult} from './ios.ts';

export const fbossPrompt=(d:Device,_s:CliSession)=>`[root@${hostLabel(d).toLowerCase()} ~]#`;
const table=(head:string[],rows:string[][])=>{const w=head.map((h,i)=>Math.max(h.length,...rows.map(r=>r[i].length)));const f=(r:string[])=>' '+r.map((c,i)=>c.padEnd(w[i])).join('  ');return [f(head),' '+w.map(x=>'-'.repeat(x)).join('  '),...rows.map(f)].join('\n');};
const speed=(d:Device,p:string)=>medium(p)==='fiber'?'100G':'25G';

export function runFboss(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const line=raw.trim().replace(/\s+/g,' ');const s={...session,history:line?[...(session.history??[]),line].slice(-50):session.history};
 const out=(output:string,board=b,extra:Partial<CliResult>={}):CliResult=>({board,session:s,output,...extra});
 if(!line)return out('');
 const n=extOf(d);
 const edit=(fn:(x:ReturnType<typeof cloneNet>)=>string|void,delta:Partial<Device>={})=>{const x=cloneNet(d);const msg=fn(x);x.saved=false;return out(msg??'Config applied. wedge_agent warm boot not required (simulated).',patchDevice(b,d.id,{net:x,...delta}));};
 let m:RegExpMatchArray|null;
 if(line==='fboss2'||line==='fboss2 --help'||line==='fboss2 -h')return out('Usage: fboss2 [OPTIONS] SUBCOMMAND\n\nSubcommands:\n  show        Show object info\n  set         Set object\n  config      Lab: map agent config edits to the simulator\n  clear       Clear object info');
 if(line==='fboss2 show'||line==='fboss2 show --help')return out('Subcommands:\n  arp  interface  lldp  ndp  port  product  route  transceiver  version');
 if(/^fboss2 show port( \S+)?$/.test(line)){const only=line.split(' ')[3];
  const rows=ports(d).filter(p=>!only||cliName(d,p)===only).map((p,i)=>{const st=portStat(b,d,p),o=medium(p)==='fiber'?portOptic(d,p):'DAC';return [String(i+1),cliName(d,p),d.disabled.includes(p)?'Disabled':'Enabled',st.state==='up'?'Up':'Down',st.state==='up'?'Active':'Inactive',o==='empty'?'Absent':'Present',String(i),speed(d,p),medium(p)==='fiber'?'PROFILE_100G_4_NRZ_RS528_OPTICAL':'PROFILE_25G_1_NRZ_CL74_COPPER',String(i+1),'No'];});
  return out(table(['ID','Name','AdminState','LinkState','ActiveState','Transceiver','TcvrID','Speed','ProfileID','HwLogicalPortId','Drained'],rows));}
 if(/^fboss2 show interface( \S+)?$/.test(line)){
  const rows=ports(d).map((p,i)=>{const st=portStat(b,d,p),c=n.ifaces?.[p];return [cliName(d,p),st.state==='up'?'up':'down',speed(d,p),String(2000+i+1),'9412',c?.ip?`${c.ip}/${mask2len(c.mask!)}`:'',c?.description??''];});
  return out(table(['Interface','Status','Speed','VLAN','MTU','Addresses','Description'],rows));}
 if(line==='fboss2 show lldp'){const ns=S.neighbors(b,d);return out(table(['Local Int','Status','Expected-Peer','LLDP-Peer','Peer-Int','Platform','Peer Description'],ns.map(x=>[cliName(d,x.p),'up','--',x.peer.name,cliName(x.peer,x.peerPort),pidOf(x.peer),x.peer.name.slice(0,24)])));}
 if(line==='fboss2 show arp'){const a=rt?.arp(b,d.id)??[];return out(table(['IP Address','MAC Address','Interface','VLAN','State','TTL','CLASSID','Voq Switch','Resolved Since'],a.map(r=>[r.ip,fmtMac(r.mac),cliName(d,r.iface)||r.iface,`fboss${2000+Math.max(0,ports(d).indexOf(r.iface))+1}`,'REACHABLE',String(300-r.age*60),'0','--','--'])));}
 if(line==='fboss2 show ndp')return out(table(['IP Address','MAC Address','Port','VLAN','State','TTL','CLASSID','Voq Switch','Resolved Since'],[]));
 if(line==='fboss2 show route'||line==='fboss2 show route details'){const rs=(rt?rt.routes(b,d.id):S.computeRoutes(b,d)).filter(r=>r.code!=='L');
  return out(rs.map(r=>`Network Address: ${r.prefix}/${mask2len(r.mask)}${r.code==='C'?' (connected)':''}\n\t${r.nextHop?`via ${r.nextHop}`:`via ${cliName(d,r.iface??'')}`}${r.iface?` dev ${cliName(d,r.iface)}`:''}`).join('\n')||'No routes.');}
 if(/^fboss2 show transceiver( \S+)?$/.test(line)){const rows=ports(d).map(p=>{const st=portStat(b,d,p),o=medium(p)==='fiber'?portOptic(d,p):'DAC';return [cliName(d,p),st.state==='up'?'Up':'Down',o==='empty'?'Absent':'Present',o==='LR'?'QSFP28 100G-CWDM4':o==='SR'?'QSFP28 100G-SR4':'QSFP28 100G-CR4 DAC',st.dom?st.dom.temp.toFixed(2):'--',st.dom?st.dom.volt.toFixed(2):'--',st.dom?st.dom.tx.toFixed(2):'--',st.dom?(st.dom.rx<=-30?'-40.00 (LOS)':st.dom.rx.toFixed(2)):'--','FINISAR',serialOf({...d,id:d.id+p},'FNS')];});
  return out(table(['Interface','Status','Transceiver','CfgMediaType','Temperature (C)','Voltage (V)','Tx Power (dBm)','Rx Power (dBm)','Vendor','Serial'],rows));}
 if(line==='fboss2 show product'||line==='fboss2 show product details'){const p=pidOf(d);return out([`Product: ${p.toUpperCase().replace(/-/g,'')}`,'OEM: Celestica','Product Version: 1',`Serial: ${serialOf(d,'MP2')}`,`Mgmt MAC Address: ${fmtMac(macFor(d.id,'mgmt'))}`,`BMC MAC Address: ${fmtMac(macFor(d.id,'bmc'))}`,`Extended MAC Start: ${fmtMac(macFor(d.id,'ext'))}`,'Extended MAC Size: 256',`Product Name: ${p.toUpperCase()}`].join('\n'));}
 if(line==='fboss2 show version')return out('Package Name: wedge_agent\nPackage Version: 2026.11.28-1\nBuild Time: 2026-11-28 09:12:44\nBuild Platform: centos stream 9 (simulated)');
 if((m=line.match(/^fboss2 set port (\S+) state (enable|disable)$/))){const p=resolveIf(d,m[1]);if(!p)return out(`Invalid port name: ${m[1]}`);const dis=m[2]==='disable';return out(`Port ${cliName(d,p)}: ${dis?'disabled':'enabled'}`,patchDevice(b,d.id,{disabled:dis?[...new Set([...d.disabled,p])]:d.disabled.filter(x=>x!==p)}));}
 if((m=line.match(/^fboss2 config interface (\S+) (?:address|ipv4) (\S+)$/))){const p=resolveIf(d,m[1]),c=parseCidr(m[2]);if(!p)return out(`Invalid port name: ${m[1]}`);if(!c)return out(`Invalid address: ${m[2]}`);return edit(x=>{(x.ifaces??={})[p]={...(x.ifaces[p]??{}),ip:c.ip,mask:c.mask,routed:true};});}
 if((m=line.match(/^fboss2 config interface (\S+) description (.+)$/))){const p=resolveIf(d,m[1]);if(!p)return out(`Invalid port name: ${m[1]}`);return edit(x=>{(x.ifaces??={})[p]={...(x.ifaces[p]??{}),description:m![2]};});}
 if((m=line.match(/^fboss2 config interface (\S+) (?:address|ipv4) delete$/))){const p=resolveIf(d,m[1]);if(!p)return out(`Invalid port name: ${m[1]}`);return edit(x=>{const c=x.ifaces?.[p];if(c){delete c.ip;delete c.mask;}});}
 if((m=line.match(/^fboss2 config route (\S+) nexthop (\S+)$/))){const c=parseCidr(m[1]);if(!c||!isIp(m[2]))return out('Invalid prefix or next hop');return edit(x=>{x.routes=[...(x.routes??[]).filter(r=>!(r.prefix===netOf(c.ip,c.mask)&&r.mask===c.mask)),{prefix:netOf(c.ip,c.mask),mask:c.mask,nextHop:m![2]}];});}
 if((m=line.match(/^fboss2 config route (\S+) delete$/))){const c=parseCidr(m[1]);if(!c)return out('Invalid prefix');return edit(x=>{x.routes=(x.routes??[]).filter(r=>!(r.prefix===netOf(c.ip,c.mask)&&r.mask===c.mask));});}
 if((m=line.match(/^fboss2 config vlan (\d+) name (\S+)$/)))return edit(x=>{(x.vlans??={})[m![1]]=m![2];});
 if((m=line.match(/^fboss2 config hostname (\S+)$/)))return edit(()=>{},{name:m[1]});
 if(line==='fboss2 config show'||line==='cat /etc/coop/agent.conf'){const cfg={sw:{ports:ports(d).map((p,i)=>({logicalID:i+1,name:cliName(d,p),state:d.disabled.includes(p)?1:2,speed:medium(p)==='fiber'?100000:25000,ingressVlan:2000+i+1})),interfaces:ports(d).map((p,i)=>({intfID:2000+i+1,vlanID:2000+i+1,ipAddresses:n.ifaces?.[p]?.ip?[`${n.ifaces[p]!.ip}/${mask2len(n.ifaces[p]!.mask!)}`]:[],description:n.ifaces?.[p]?.description})),staticRoutesWithNhops:(n.routes??[]).map(r=>({prefix:`${r.prefix}/${mask2len(r.mask)}`,nexthops:[r.nextHop]}))}};return out(JSON.stringify(cfg,null,2));}
 if(line==='hostname')return out(hostLabel(d).toLowerCase());
 if(line==='uptime')return out(` ${new Date().toTimeString().slice(0,8)} up ${ip2n('0.0.0.'+(d.id.length%200))%40+3} days,  2:13,  1 user,  load average: 0.42, 0.38, 0.35`);
 if(/^ip (a|addr|address)( show)?$/.test(line)){const L=['1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000','    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00','    inet 127.0.0.1/8 scope host lo',`2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc mq state UP group default qlen 1000`,`    link/ether ${fmtMac(macFor(d.id,'mgmt'))} brd ff:ff:ff:ff:ff:ff`];
  ports(d).forEach((p,i)=>{const c=n.ifaces?.[p],up=portStat(b,d,p).state==='up';L.push(`${i+3}: fboss${2000+i+1}: <BROADCAST,MULTICAST${up?',UP,LOWER_UP':''}> mtu 9412 qdisc fq_codel state ${up?'UNKNOWN':'DOWN'} group default qlen 500`,`    link/ether ${fmtMac(macFor(d.id,''))} brd ff:ff:ff:ff:ff:ff`,...(c?.ip?[`    inet ${c.ip}/${mask2len(c.mask!)} scope global fboss${2000+i+1}`,'       valid_lft forever preferred_lft forever']:[]));});return out(L.join('\n'));}
 if(/^ip (r|route)( show)?$/.test(line)){const rs=(rt?rt.routes(b,d.id):S.computeRoutes(b,d)).filter(r=>r.code!=='L');return out(rs.map(r=>r.nextHop?`${r.prefix==='0.0.0.0'?'default':`${r.prefix}/${mask2len(r.mask)}`} via ${r.nextHop} dev fboss${2001} proto static`:`${r.prefix}/${mask2len(r.mask)} dev fboss${2000+ports(d).indexOf(r.iface??'')+1} proto kernel scope link`).join('\n'));}
 if(/^ip (n|neigh|neighbor)( show)?$/.test(line)){const a=rt?.arp(b,d.id)??[];return out(a.map(r=>`${r.ip} dev fboss${2000+ports(d).indexOf(r.iface)+1} lladdr ${fmtMac(r.mac)} REACHABLE`).join('\n'));}
 if((m=line.match(/^ping (?:-c (\d+) )?(\S+)$/))){if(!rt)return out('ping: network simulation engine not loaded');const ip=isIp(m[2])?m[2]:rt.resolve(b,m[2]);if(!ip)return out(`ping: ${m[2]}: Name or service not known`);const c=Number(m[1]??4),r=rt.ping(b,d.id,ip,{count:c}),t=pingTally(r.events,d.id,c,r.ok);
  return out([`PING ${ip} (${ip}) 56(84) bytes of data.`,...Array.from({length:t.replies},(_,i)=>`64 bytes from ${ip}: icmp_seq=${i+1} ttl=64 time=0.${300+i*17} ms`),'',`--- ${ip} ping statistics ---`,`${c} packets transmitted, ${t.replies} received, ${Math.round((c-t.replies)/c*100)}% packet loss, time ${c*1000-996}ms`].join('\n'),b,{events:r.events});}
 if((m=line.match(/^traceroute (\S+)$/))){if(!rt)return out('traceroute: engine not loaded');const ip=isIp(m[1])?m[1]:rt.resolve(b,m[1]);if(!ip)return out(`${m[1]}: Name or service not known`);const r=rt.traceroute(b,d.id,ip);return out([`traceroute to ${ip} (${ip}), 30 hops max, 60 byte packets`,...hopsFrom(r.output,r.events).map((h,i)=>` ${i+1}  ${h?`${h} (${h})  0.412 ms  0.388 ms  0.371 ms`:'* * *'}`)].join('\n'),b,{events:r.events});}
 if(/^(exit|logout)$/.test(line))return out('logout');
 if(/^(enable|configure|conf t|show )/.test(line))return out(`-bash: ${line.split(' ')[0]}: command not found\n(FBOSS has no IOS shell — use fboss2 show … / fboss2 config …)`);
 return out(`-bash: ${line.split(' ')[0]}: command not found`);
}
