/* Meta FBOSS (Wedge / Minipack / Backpack): CentOS-style root shell with the `fboss2` CLI.
   Configuration is the agent JSON (agent.conf): `fboss2 config …` stages edits in a config session; `fboss2 config session commit` writes and reloads it. `fboss2 set port …` is operational (immediate). */
import {fbossFw} from './fwvendors.ts';
import {configDiff} from './diff.ts';
import {liveCounters} from './physical.ts';
import {medium,type Board,type Device} from '../board.ts';
import {portOptic,deviceOnline} from '../hardware.ts';
import {QSFP_OPTICS} from '../optics.ts';
import {portStat,fmtMac,macFor,hash} from '../portTelemetry.ts';
import type {NetRuntime} from '../net/types.ts';
import {cliName,resolveIf,extOf,cloneNet,patchDevice,hostLabel,mask2len,parseCidr,netOf,isIp,ip2n,serialOf,pidOf,hopsFrom,pingTally} from './common.ts';
import {portMedium} from '../board.ts';
import {orderedPorts as ports} from './common.ts';
import * as S from './show.ts';
import {portTraffic} from '../net/trafficStore.ts';
import type {CliSession,CliResult} from './ios.ts';

export const fbossPrompt=(d:Device,_s:CliSession)=>`[root@${hostLabel(d).toLowerCase()} ~]#`;
const table=(head:string[],rows:string[][])=>{const w=head.map((h,i)=>Math.max(h.length,...rows.map(r=>r[i].length)));const f=(r:string[])=>' '+r.map((c,i)=>c.padEnd(w[i])).join('  ');return [f(head),' '+w.map(x=>'-'.repeat(x)).join('  '),...rows.map(f)].join('\n');};
type OI={media:string;speed:string;profile:string;dom:boolean;present:boolean};
function opticInfo(d:Device,p:string):OI{
 const o=String(portMedium(d,p)==='fiber'?portOptic(d,p):'DAC') as string;const q=(QSFP_OPTICS as Record<string,{rate:number;cls:string;dom:boolean;short:string}>)[o];
 if(o==='empty')return {media:'--',speed:'--',profile:'--',dom:false,present:false};
 if(q){const lanes=q.rate>=800||/SR8|DR8|2x|2×/i.test(o+' '+q.short)?8:q.rate>=100?4:q.rate>=50?2:1,pam=q.rate>=200,cu=!q.dom||/DAC/.test(o);
  return {media:`${q.short.replace(' ','-')} ${q.cls}`,speed:`${q.rate}G`,profile:`PROFILE_${q.rate}G_${lanes}_${pam?'PAM4_RS544X2N':cu?'NRZ_CL91':'NRZ_RS528'}_${cu?'COPPER':'OPTICAL'}`,dom:q.dom&&!/DAC/.test(o),present:true};}
 if(o==='DAC')return {media:'25G-CR DAC SFP28',speed:'25G',profile:'PROFILE_25G_1_NRZ_CL74_COPPER',dom:false,present:true};
 return {media:`${o==='LR'?'10G-LR':'10G-SR'} SFP+`,speed:'10G',profile:'PROFILE_10G_1_NRZ_NOFEC_OPTICAL',dom:true,present:true};
}
const speed=(d:Device,p:string)=>opticInfo(d,p).speed;
const slotOf=(d:Device,k?:string)=>k?(ports(d).includes(k)?k:resolveIf(d,k)):undefined;
const ifn=(d:Device,k?:string)=>{const p=slotOf(d,k);return p?cliName(d,p):k??'';};
const vlanOf=(d:Device,k?:string)=>{const p=slotOf(d,k);if(!p&&k&&/^vlan\d+/i.test(k))return `vlan${k.slice(4)}`;return `fboss${2000+Math.max(0,ports(d).indexOf(p??''))+1}`;};
function routeGroups(b:Board,d:Device,rt?:NetRuntime){const rs=(rt?rt.routes(b,d.id):S.computeRoutes(b,d)).filter(r=>r.code!=='L');const g=new Map<string,typeof rs>();for(const r of rs){const k=`${r.prefix}/${mask2len(r.mask)}`;g.set(k,[...(g.get(k)??[]),r]);}return g;}
function peerDev(b:Board,ip:string){return b.devices.find(x=>Object.values(x.net?.ifaces??{}).some(i=>i.ip===ip)||Object.values(x.net?.loopbacks??{}).some(i=>i.ip===ip));}
function bgpPeers(b:Board,d:Device,rt?:NetRuntime){const bg=extOf(d).bgp;if(!bg)return [];const rs=rt?.routes(b,d.id)??[];const arp=rt?.arp(b,d.id)??[];
 return bg.neighbors.map(nb=>{const pd=peerDev(b,nb.ip);const alive=!pd||deviceOnline(pd);const est=alive&&(arp.some(a=>a.ip===nb.ip)||rs.some(r=>r.nextHop===nb.ip)||rs.some(r=>(r.code==='C')&&ip2n(nb.ip)>=ip2n(r.prefix)&&ip2n(nb.ip)<ip2n(r.prefix)+2**(32-mask2len(r.mask))));const rcv=rs.filter(r=>r.code==='B'&&r.nextHop===nb.ip).length;return {...nb,est:Boolean(est),rcv:est?rcv:0,rid:pd?.net?.bgp?.routerId??pd?.net?.ospf?.routerId??'0.0.0.0'};});}

export function runFboss(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const line=raw.trim().replace(/\s+/g,' ');const s={...session,history:line?[...(session.history??[]),line].slice(-50):session.history};
 const out=(output:string,board=b,extra:Partial<CliResult>={}):CliResult=>({board,session:s,output,...extra});
 {const fw=fbossFw(b,d,s as never,raw.trim().replace(/\s+/g,' '));if(fw)return fw;}
 if(!line)return out('');
 const pp=line.match(/^(.*?)\s*\|\s*(grep|egrep|head|tail|wc -l)\s*(.*)$/);
 if(pp){const base=runFboss(b,d,session,pp[1],rt);const L=base.output.split('\n');const inv=/^-v\s/.test(pp[3]);const pat=pp[3].replace(/^-[vi]+\s+/,'').replace(/^["']|["']$/g,'');let re:RegExp;try{re=new RegExp(pat,/-\w*i/.test(pp[3])?'i':'');}catch{re=/$^/;}const num=Number((pp[3].match(/\d+/)??['10'])[0]);
  const o=pp[2]==='head'?L.slice(0,num):pp[2]==='tail'?L.slice(-num):pp[2]==='wc -l'?[String(L.length)]:L.filter(l=>re.test(l)!==inv);return {...base,session:s,output:o.join('\n')};}
 const n=extOf(d);
 // fboss2 config edits land in a config session (a candidate agent.conf); `fboss2 config session commit` writes it and reloads wedge_agent/bgpd.
 const pend=(s as CliSession&{fbossCand?:{net:ReturnType<typeof cloneNet>;name?:string}}).fbossCand;
 const cur=pend?{...d,net:pend.net as never,name:pend.name??d.name}:d;
 const edit=(fn:(x:ReturnType<typeof cloneNet>)=>string|void,delta:Partial<Device>={})=>{const x=cloneNet(cur);const msg=fn(x);if(msg)return out(msg);const nm=(delta.name as string|undefined)??pend?.name;
  return {board:b,session:{...s,fbossCand:{net:x,...(nm?{name:nm}:{})}} as CliSession,output:`Change staged in config session (${pend?'session open':'new session'}). Review: fboss2 config session diff · apply: fboss2 config session commit`};};
 let m:RegExpMatchArray|null;
 if(line==='fboss2 config session diff'){if(!pend)return out('No config session in progress.');const A=agentConf(d).split('\n'),Bc=agentConf(cur).split('\n');const dif=configDiff(A.join('\n'),Bc.join('\n')).filter(x=>x.op!==' ');return out(dif.length?['--- /etc/coop/agent.conf (running)','+++ config session (candidate)',...dif.map(x=>`${x.op}${x.line}`)].join('\n'):'No changes in config session.');}
 if(line==='fboss2 config session commit'){if(!pend)return out('No config session in progress.');const x=pend.net;x.saved=true;const bgpCh=JSON.stringify(x.bgp)!==JSON.stringify(n.bgp);
  return {board:patchDevice(b,d.id,{net:x as never,...(pend.name?{name:pend.name}:{})}),session:{...s,fbossCand:undefined} as CliSession,output:['Config session committed to /etc/coop/agent.conf (revision '+(Date.now()%100000)+').','wedge_agent: config reload applied (warm boot, no traffic impact).',...(bgpCh?['bgpd: configuration reloaded; peers re-evaluated.']:[])].join('\n')};}
 if(line==='fboss2 config session abort'||line==='fboss2 config session discard'||line==='fboss2 config session rebase'){if(!pend)return out('No config session in progress.');return {board:b,session:{...s,fbossCand:undefined} as CliSession,output:'Config session discarded.'};}
 if(/^(systemctl restart wedge_agent|systemctl restart wedge_agent\.service)$/.test(line))return out(`${pend?'Note: the open config session is not committed — run fboss2 config session commit.\n':''}wedge_agent.service restarted: cold boot of the running agent.conf (ports flap for ~90 s on real hardware).`);
 if(/^(vi|vim|nano) \/etc\/coop\/agent\.conf$/.test(line))return out('Edit the agent configuration with fboss2 config … (config session), then fboss2 config session commit — the lab has no full-screen editor.');
 if(line==='fboss2'||line==='fboss2 --help'||line==='fboss2 -h')return out('Usage: fboss2 [OPTIONS] SUBCOMMAND\n\nSubcommands:\n  show        Show object info\n  set         Set object\n  config      Edit the agent configuration (session diff/commit)\n  clear       Clear object info');
 if(line==='fboss2 show'||line==='fboss2 show --help')return out('Subcommands:\n  arp  interface  lldp  ndp  port  product  route  transceiver  version');
 if(/^fboss2 show port( \S+)?$/.test(line)){const only=line.split(' ')[3];
  const rows=ports(d).filter(p=>!only||cliName(d,p)===only).map((p,i)=>{const st=portStat(b,d,p),oi=opticInfo(d,p);return [String(i+1),cliName(d,p),d.disabled.includes(p)?'Disabled':'Enabled',st.state==='up'?'Up':'Down',st.state==='up'?'Active':'Inactive',oi.present?'Present':'Absent',String(i),oi.speed,oi.profile,String(i+1),'No'];});
  return out(table(['ID','Name','AdminState','LinkState','ActiveState','Transceiver','TcvrID','Speed','ProfileID','HwLogicalPortId','Drained'],rows));}
 if(/^fboss2 show interface( \S+)?$/.test(line)){
  const rows=ports(d).map((p,i)=>{const st=portStat(b,d,p),c=n.ifaces?.[p];return [cliName(d,p),st.state==='up'?'up':'down',speed(d,p),String(2000+i+1),'9412',c?.ip?`${c.ip}/${mask2len(c.mask!)}`:'',c?.description??''];});
  return out(table(['Interface','Status','Speed','VLAN','MTU','Addresses','Description'],rows));}
 if(line==='fboss2 show interface counters'){const rows=ports(d).map(p=>{const t=portTraffic(d.id,p),st=portStat(b,d,p),up=st.state==='up';const LC=liveCounters(b,d,p);void up;return [cliName(d,p),String(LC.inBytes),String(LC.inPkts),String(LC.outBytes),String(LC.outPkts),String(t?Math.round(t.dropsPps):0),String(LC.inBps),String(LC.outBps)];});
  return out(table(['Interface','InBytes','InUcastPkts','OutBytes','OutUcastPkts','OutDiscards','InBps','OutBps'],rows));}
 if(line==='fboss2 show lldp'){const ns=S.neighbors(b,d);return out(table(['Local Int','Status','Expected-Peer','LLDP-Peer','Peer-Int','Platform','Peer Description'],ns.map(x=>[cliName(d,x.p),'up','--',hostLabel(x.peer),cliName(x.peer,x.peerPort),pidOf(x.peer),hostLabel(x.peer).slice(0,24)])));}
 if(line==='fboss2 show arp'){const a=(rt?.arp(b,d.id)??[]).filter(r=>r.type!=='self'&&!Object.values(n.ifaces??{}).some(x=>x.ip===r.ip)&&!Object.values(n.svis??{}).some(x=>x.ip===r.ip));return out(table(['IP Address','MAC Address','Interface','VLAN','State','TTL','CLASSID','Voq Switch','Resolved Since'],a.map(r=>[r.ip,fmtMac(r.mac),ifn(d,r.iface),vlanOf(d,r.iface),'REACHABLE',String(Math.max(1,300-r.age*60)),'0','--','--'])));}
 if(line==='fboss2 show ndp')return out(table(['IP Address','MAC Address','Port','VLAN','State','TTL','CLASSID','Voq Switch','Resolved Since'],[]));
 if(line==='fboss2 show route'||line==='fboss2 show route details'){const g=routeGroups(b,d,rt);
  return out([...g].map(([k,rs])=>`Network Address: ${k}${rs[0].code==='C'?' (connected)':''}\n${rs.map(r=>`\t${r.nextHop?`${r.nextHop} dev ${ifn(d,r.iface)||'--'}`:`DIRECTLY CONNECTED dev ${ifn(d,r.iface)}`}${line.endsWith('details')?` weight 1 (${({C:'interface',S:'static','S*':'static',B:'bgp',O:'ospf'} as Record<string,string>)[r.code]??r.code}, admin distance ${r.ad})`:''}`).join('\n')}`).join('\n')||'No routes.');}
 if(/^fboss2 show transceiver( \S+)?$/.test(line)){const only=line.split(' ')[3];const rows=ports(d).filter(p=>!only||cliName(d,p)===only).map(p=>{const st=portStat(b,d,p),oi=opticInfo(d,p),dm=oi.dom?st.dom:undefined;return [cliName(d,p),st.state==='up'?'Up':'Down',oi.present?'Present':'Absent',oi.media,dm?dm.temp.toFixed(2):'--',dm?dm.volt.toFixed(2):'--',dm?dm.tx.toFixed(2):'--',dm?(dm.rx<=-30?'-40.00 (LOS)':dm.rx.toFixed(2)):'--',oi.present?'GENERIC':'--',oi.present?serialOf({...d,id:d.id+p},'G'):'--'];});
  return out(table(['Interface','Status','Transceiver','CfgMediaType','Temperature (C)','Voltage (V)','Tx Power (dBm)','Rx Power (dBm)','Vendor','Serial'],rows));}
 if(line==='fboss2 show product'||line==='fboss2 show product details'){const p=pidOf(d);return out([`Product: ${p.toUpperCase().replace(/-/g,'')}`,'OEM: Celestica','Product Version: 1',`Serial: ${serialOf(d,'MP2')}`,`Mgmt MAC Address: ${fmtMac(macFor(d.id,'mgmt'))}`,`BMC MAC Address: ${fmtMac(macFor(d.id,'bmc'))}`,`Extended MAC Start: ${fmtMac(macFor(d.id,'ext'))}`,'Extended MAC Size: 256',`Product Name: ${p.toUpperCase()}`].join('\n'));}
 if(line==='fboss2 show bgp summary'){const bg=extOf(d).bgp;if(!bg)return out('BGP is not configured on this switch (no bgp section in agent/bgpd config).');const ps=bgpPeers(b,d,rt);
  return out([`BGP summary for ${hostLabel(d).toLowerCase()}`,`  Router ID: ${bg.routerId??'0.0.0.0'}   Local AS: ${bg.asn}`,`  Peers: ${ps.length}  Established: ${ps.filter(x=>x.est).length}`,'',table(['Peer','AS','State','Up/Down','PfxRcvd','PfxSent','Description'],ps.map(x=>[x.ip,String(x.remoteAs),x.est?'ESTABLISHED':'ACTIVE',x.est?'2d03h':'00:0'+(hash(x.ip)%9)+':'+String(hash(x.ip+'s')%60).padStart(2,'0'),String(x.rcv),String(x.est?bg.networks.length:0),`peer-as${x.remoteAs}`]))].join('\n'));}
 if((m=line.match(/^fboss2 show bgp neighbors?(?: (\S+))?$/))){const bg=extOf(d).bgp;if(!bg)return out('BGP is not configured on this switch.');const ps=bgpPeers(b,d,rt).filter(x=>!m![1]||x.ip===m![1]);if(!ps.length)return out(`No such BGP peer: ${m[1]}`);
  return out(ps.map(x=>[`BGP neighbor is ${x.ip}, remote AS ${x.remoteAs}, local AS ${bg.asn}`,`  BGP state = ${x.est?'Established, up for 2d03h':'Active'}`,`  Peer router ID: ${x.est?x.rid:'0.0.0.0'}`,`  Local router ID: ${bg.routerId??'0.0.0.0'}`,`  Hold time 30 s, keepalive interval 10 s`,`  Prefixes received: ${x.rcv}, advertised: ${x.est?bg.networks.length:0}`,`  Address families: IPv4 Unicast, IPv6 Unicast`].join('\n')).join('\n\n'));}
 if(line==='fboss2 show version')return out('Package Name: wedge_agent\nPackage Version: 2026.11.28-1\nBuild Time: 2026-11-28 09:12:44\nBuild Platform: centos stream 9 (simulated)');
 if((m=line.match(/^fboss2 set port (\S+) state (enable|disable)$/))){const p=resolveIf(d,m[1]);if(!p)return out(`Invalid port name: ${m[1]}`);const dis=m[2]==='disable';return out(`Port ${cliName(d,p)}: ${dis?'disabled':'enabled'}`,patchDevice(b,d.id,{disabled:dis?[...new Set([...d.disabled,p])]:d.disabled.filter(x=>x!==p)}));}
 if((m=line.match(/^fboss2 config interface (\S+) (?:address|ipv4) (\S+)$/))){const p=resolveIf(d,m[1]),c=parseCidr(m[2]);if(!p)return out(`Invalid port name: ${m[1]}`);if(!c)return out(`Invalid address: ${m[2]}`);return edit(x=>{(x.ifaces??={})[p]={...(x.ifaces[p]??{}),ip:c.ip,mask:c.mask,routed:true};});}
 if((m=line.match(/^fboss2 config interface (\S+) description (.+)$/))){const p=resolveIf(d,m[1]);if(!p)return out(`Invalid port name: ${m[1]}`);return edit(x=>{(x.ifaces??={})[p]={...(x.ifaces[p]??{}),description:m![2]};});}
 if((m=line.match(/^fboss2 config interface (\S+) (?:address|ipv4) delete$/))){const p=resolveIf(d,m[1]);if(!p)return out(`Invalid port name: ${m[1]}`);return edit(x=>{const c=x.ifaces?.[p];if(c){delete c.ip;delete c.mask;}});}
 if((m=line.match(/^fboss2 config route (\S+) nexthop (\S+)$/))){const c=parseCidr(m[1]);if(!c||!isIp(m[2]))return out('Invalid prefix or next hop');return edit(x=>{x.routes=[...(x.routes??[]).filter(r=>!(r.prefix===netOf(c.ip,c.mask)&&r.mask===c.mask)),{prefix:netOf(c.ip,c.mask),mask:c.mask,nextHop:m![2]}];});}
 if((m=line.match(/^fboss2 config route (\S+) delete$/))){const c=parseCidr(m[1]);if(!c)return out('Invalid prefix');return edit(x=>{x.routes=(x.routes??[]).filter(r=>!(r.prefix===netOf(c.ip,c.mask)&&r.mask===c.mask));});}
 if((m=line.match(/^fboss2 config bgp asn (\d+)$/)))return edit(x=>{x.bgp={asn:Number(m![1]),neighbors:x.bgp?.neighbors??[],networks:x.bgp?.networks??[],...(x.bgp?.routerId?{routerId:x.bgp.routerId}:{})};});
 if((m=line.match(/^fboss2 config bgp router-id (\S+)$/))){if(!isIp(m[1]))return out(`Invalid router-id: ${m[1]}`);if(!(extOf(cur).bgp))return out('BGP is not configured — run fboss2 config bgp asn <N> first'); /* the candidate session counts */return edit(x=>{x.bgp!.routerId=m![1];});}
 if((m=line.match(/^fboss2 config bgp neighbor (\S+) remote-as (\d+)$/))){if(!isIp(m[1]))return out(`Invalid neighbor address: ${m[1]}`);if(!(extOf(cur).bgp))return out('BGP is not configured — run fboss2 config bgp asn <N> first'); /* the candidate session counts */return edit(x=>{x.bgp!.neighbors=[...x.bgp!.neighbors.filter(y=>y.ip!==m![1]),{ip:m![1],remoteAs:Number(m![2])}];});}
 if((m=line.match(/^fboss2 config bgp neighbor (\S+) delete$/)))return edit(x=>{if(x.bgp)x.bgp.neighbors=x.bgp.neighbors.filter(y=>y.ip!==m![1]);});
 if((m=line.match(/^fboss2 config bgp network (\S+)$/))){const c=parseCidr(m[1]);if(!c)return out(`Invalid prefix: ${m[1]}`);if(!(extOf(cur).bgp))return out('BGP is not configured — run fboss2 config bgp asn <N> first'); /* the candidate session counts */return edit(x=>{const pfx=netOf(c.ip,c.mask);x.bgp!.networks=[...x.bgp!.networks.filter(y=>!(y.prefix===pfx&&y.mask===c.mask)),{prefix:pfx,mask:c.mask}];});}
 if((m=line.match(/^fboss2 config vlan (\d+) name (\S+)$/)))return edit(x=>{(x.vlans??={})[m![1]]=m![2];});
 if((m=line.match(/^fboss2 config hostname (\S+)$/)))return edit(()=>{},{name:m[1]});
 if(line==='fboss2 config session show'&&pend)return out(agentConf(cur));
 if(line==='fboss2 config show'||line==='cat /etc/coop/agent.conf')return out(agentConf(d));
 if(/^fboss2 /.test(line)){const bad=line.split(' ').slice(1).find((w,i,a)=>i===a.length-1)??'';return out(`${line.split(' ').slice(1,3).join(' ')}: subcommand not found\nRun with --help for more information.\n(The following argument was not expected: ${bad})`.replace(/^/, 'error: '));}
 if(line==='hostname')return out(hostLabel(d).toLowerCase());
 if(line==='uptime')return out(` ${new Date().toTimeString().slice(0,8)} up ${ip2n('0.0.0.'+(d.id.length%200))%40+3} days,  2:13,  1 user,  load average: 0.42, 0.38, 0.35`);
 if(/^ip (a|addr|address)( show)?$/.test(line)){const L=['1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000','    link/loopback 00:00:00:00:00:00 brd 00:00:00:00:00:00','    inet 127.0.0.1/8 scope host lo',`2: eth0: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc mq state UP group default qlen 1000`,`    link/ether ${fmtMac(macFor(d.id,'mgmt'))} brd ff:ff:ff:ff:ff:ff`];
  ports(d).forEach((p,i)=>{const c=n.ifaces?.[p],up=portStat(b,d,p).state==='up';L.push(`${i+3}: fboss${2000+i+1}: <BROADCAST,MULTICAST${up?',UP,LOWER_UP':''}> mtu 9412 qdisc fq_codel state ${up?'UNKNOWN':'DOWN'} group default qlen 500`,`    link/ether ${fmtMac(macFor(d.id,''))} brd ff:ff:ff:ff:ff:ff`,...(c?.ip?[`    inet ${c.ip}/${mask2len(c.mask!)} scope global fboss${2000+i+1}`,'       valid_lft forever preferred_lft forever']:[]));});return out(L.join('\n'));}
 if(/^ip (r|route)( show)?$/.test(line)){const g=routeGroups(b,d,rt);const proto=(c:string)=>c==='B'?'bgp':c==='O'?'ospf':c==='C'?'kernel':'static';
  return out([...g].map(([k,rs])=>{const pfx=k==='0.0.0.0/0'?'default':k;if(rs[0].code==='C')return `${pfx} dev ${vlanOf(d,rs[0].iface)} proto kernel scope link`;if(rs.length===1)return `${pfx} via ${rs[0].nextHop} dev ${vlanOf(d,rs[0].iface)} proto ${proto(rs[0].code)} metric 20`;return [`${pfx} proto ${proto(rs[0].code)} metric 20`,...rs.map(r=>`\tnexthop via ${r.nextHop} dev ${vlanOf(d,r.iface)} weight 1`)].join('\n');}).join('\n'));}
 if(/^ip (n|neigh|neighbor)( show)?$/.test(line)){const a=rt?.arp(b,d.id)??[];return out(a.map(r=>`${r.ip} dev fboss${2000+ports(d).indexOf(r.iface)+1} lladdr ${fmtMac(r.mac)} REACHABLE`).join('\n'));}
 if((m=line.match(/^ping (?:-c (\d+) )?(\S+)$/))){if(!rt)return out('ping: network simulation engine not loaded');const ip=isIp(m[2])?m[2]:rt.resolve(b,m[2]);if(!ip)return out(`ping: ${m[2]}: Name or service not known`);const c=Number(m[1]??4),r=rt.ping(b,d.id,ip,{count:c}),t=pingTally(r.events,d.id,c,r.ok);
  return out([`PING ${ip} (${ip}) 56(84) bytes of data.`,...Array.from({length:t.replies},(_,i)=>`64 bytes from ${ip}: icmp_seq=${i+1} ttl=64 time=0.${300+i*17} ms`),'',`--- ${ip} ping statistics ---`,`${c} packets transmitted, ${t.replies} received, ${Math.round((c-t.replies)/c*100)}% packet loss, time ${c*1000-996}ms`].join('\n'),b,{events:r.events});}
 if((m=line.match(/^traceroute (\S+)$/))){if(!rt)return out('traceroute: engine not loaded');const ip=isIp(m[1])?m[1]:rt.resolve(b,m[1]);if(!ip)return out(`${m[1]}: Name or service not known`);const r=rt.traceroute(b,d.id,ip);return out([`traceroute to ${ip} (${ip}), 30 hops max, 60 byte packets`,...hopsFrom(r.output,r.events).map((h,i)=>` ${i+1}  ${h?`${h} (${h})  0.412 ms  0.388 ms  0.371 ms`:'* * *'}`)].join('\n'),b,{events:r.events});}
 if(/^(exit|logout)$/.test(line))return out('logout');
 if(/^(enable|configure|conf t|show )/.test(line))return out(`-bash: ${line.split(' ')[0]}: command not found\n(FBOSS has no IOS shell — use fboss2 show … / fboss2 config …)`);
 return out(`-bash: ${line.split(' ')[0]}: command not found`);
}

/** /etc/coop/agent.conf (JSON) as the agent sees it: ports with their speed profile, L3 interfaces, static routes, BGP. */
export function agentConf(d:Device):string{const n=extOf(d);const ps=ports(d);
 const cfg={version:0,sw:{ports:ps.map((p,i)=>({logicalID:i+1,name:cliName(d,p),state:d.disabled.includes(p)?1:2,speed:Number(String(opticInfo(d,p).speed).replace(/\D/g,''))*1000||(portMedium(d,p)==='fiber'?100000:25000),profileID:opticInfo(d,p).profile,ingressVlan:2000+i+1})),
  interfaces:ps.map((p,i)=>({intfID:2000+i+1,vlanID:2000+i+1,ipAddresses:n.ifaces?.[p]?.ip?[`${n.ifaces[p]!.ip}/${mask2len(n.ifaces[p]!.mask!)}`]:[],...(n.ifaces?.[p]?.description?{description:n.ifaces[p]!.description}:{})})),
  staticRoutesWithNhops:(n.routes??[]).map(r=>({prefix:`${r.prefix}/${mask2len(r.mask)}`,nexthops:[r.nextHop]}))},
  ...(n.bgp?{bgp:{local_as:n.bgp.asn,router_id:n.bgp.routerId,peers:n.bgp.neighbors.map(x=>({peer_addr:x.ip,remote_as:x.remoteAs})),networks:n.bgp.networks.map(x=>`${x.prefix}/${mask2len(x.mask)}`)}}:{}),hostname:d.name};
 return JSON.stringify(cfg,null,2);}
