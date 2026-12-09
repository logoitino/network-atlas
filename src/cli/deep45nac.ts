/* v45: 802.1X / MAB with RADIUS (IOS-XE first; NX-OS / EOS spellings where real) and IP multicast (IGMP snooping, PIM-SM, RP).
   NetConfig shapes agreed with the engine (v45): aaa.dot1x / aaa.authz (method lists), dot1xSystemAuth, ifaces[].auth
   {control,dot1x,mab,hostMode,order,guestVlan,failVlan,criticalVlan}; multicastRouting, ifaces/svis[].pim, pimRp {address,groups},
   igmpSnooping:false, igmpSnoopingVlans, ifaces[].igmpVersion. Shows read rt.authSessions / mroutes / igmpGroups /
   igmpSnoopingGroups / pimNeighbors and never invent state. */
import type {DeepApi} from './deep45bgp.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const rt=(c:Any,fn:string,...a:Any[])=>{const f=(c.rt as Any)?.[fn];if(!f)return undefined;try{return f.call(c.rt,c.b,c.d.id,...a);}catch{return undefined;}};
const METH=/^(group \S+|local|none|default)( (group \S+|local|none))*$/;
const MC=/^2(2[4-9]|3\d)\.\d+\.\d+\.\d+$/;

export function registerDeepNacMc(A:DeepApi){const {confG,ifG,execG,edit,ok,caretFor}=A;
 const aaa=(c:Any,fn:(x:Any)=>string|void)=>edit(c,(n:Any)=>{if(!n.aaa?.newModel&&c.f==='ios')return '% AAA: Warning: aaa new-model is not enabled';n.aaa??={newModel:true};return fn(n.aaa);});
 const meth=(s:string)=>s.split(/\s+/).reduce((acc:string[],t,i,arr)=>{if(t==='group'){acc.push(`group ${arr[i+1]}`);}else if(arr[i-1]!=='group')acc.push(t);return acc;},[]);
 confG.add('aaa authentication dot1x default <LINE>',(c:Any,a:string[])=>METH.test(a[0])?aaa(c,x=>{x.dot1x=meth(a[0]);}):ok(caretFor(c,c.raw.lastIndexOf(a[0]))))
  .add('no aaa authentication dot1x default',(c:Any)=>aaa(c,x=>{delete x.dot1x;}))
  .add('aaa authorization network default <LINE>',(c:Any,a:string[])=>METH.test(a[0])?aaa(c,x=>{x.authz=meth(a[0]);}):ok(caretFor(c,c.raw.lastIndexOf(a[0]))))
  .add('no aaa authorization network default',(c:Any)=>aaa(c,x=>{delete x.authz;}))
  .add('aaa group server radius <WORD>',(c:Any,a:string[])=>({...aaa(c,x=>{x.groups??={};x.groups[a[0]]??=[];}),session:{...c.s,mode:'x',cobj:`radgrp:${a[0]}`}}))
  .add('dot1x system-auth-control',(c:Any)=>edit(c,(n:Any)=>{n.dot1xSystemAuth=true;})).add('no dot1x system-auth-control',(c:Any)=>edit(c,(n:Any)=>{delete n.dot1xSystemAuth;}))
  .add('feature dot1x',(c:Any)=>c.f!=='nxos'?ok(caretFor(c,0)):edit(c,(n:Any)=>{n.features=[...new Set([...(n.features??[]),'dot1x'])];n.dot1xSystemAuth=true;}))
  .add('dot1x system-auth-control enable',(c:Any)=>c.f==='ios'?ok(caretFor(c,c.raw.lastIndexOf('enable'))):edit(c,(n:Any)=>{n.dot1xSystemAuth=true;}));
 A.xG.add('server name <WORD>',(c:Any,a:string[])=>{const m=/^radgrp:(.+)$/.exec(String(c.s.cobj??''));if(!m)return ok(caretFor(c,0));return edit(c,(n:Any)=>{n.aaa.groups[m[1]]=[...new Set([...n.aaa.groups[m[1]],a[0]])];});});
 // ---- per-port authentication
 const au=(c:Any,fn:(x:Any)=>string|void)=>{if(c.s.mode==='svi'||c.s.mode==='loop')return ok(caretFor(c,0));return edit(c,(n:Any)=>{for(const p of A.targets(c)){const o=A.ifc(n,p);const pf=(c.d.portProfiles??{})[p];if(pf?.mode==='trunk'&&c.f==='ios')return `% Authentication is not supported on a trunk port (${A.cliName(c.d,p)})`;o.auth??={control:'force-authorized'};const r=fn(o.auth);if(r)return r;}});};
 for(const ctl of ['auto','force-authorized','force-unauthorized'])ifG.add(`authentication port-control ${ctl}`,(c:Any)=>au(c,x=>{x.control=ctl;})).add(`access-session port-control ${ctl}`,(c:Any)=>au(c,x=>{x.control=ctl;})).add(`dot1x port-control ${ctl}`,(c:Any)=>au(c,x=>{x.control=ctl;x.dot1x=true;}));
 ifG.add('no authentication port-control',(c:Any)=>au(c,x=>{x.control='force-authorized';}))
  .add('dot1x pae authenticator',(c:Any)=>au(c,x=>{x.dot1x=true;})).add('no dot1x pae',(c:Any)=>au(c,x=>{delete x.dot1x;})).add('dot1x pae authenticator',(c:Any)=>au(c,x=>{x.dot1x=true;}))
  .add('dot1x port-control',(c:Any)=>ok('% Incomplete command.'))
  .add('mab',(c:Any)=>au(c,x=>{x.mab=true;})).add('no mab',(c:Any)=>au(c,x=>{delete x.mab;})).add('dot1x mac-auth-bypass',(c:Any)=>au(c,x=>{x.mab=true;}))
  .add('dot1x mac based authentication',(c:Any)=>au(c,x=>{x.mab=true;})).add('no dot1x mac based authentication',(c:Any)=>au(c,x=>{delete x.mab;}))
  .add('dot1x host-mode single-host',(c:Any)=>au(c,x=>{x.hostMode='single-host';})).add('dot1x host-mode multi-host',(c:Any)=>au(c,x=>{x.hostMode='multi-host';}))
  .add('dot1x timeout tx-period <N>',(c:Any,a:string[])=>au(c,x=>{x.txPeriod=+a[0];}))
  .add('authentication periodic',(c:Any)=>au(c,x=>{x.reauth=true;})).add('authentication timer reauthenticate <N>',(c:Any,a:string[])=>au(c,x=>{x.reauthPeriod=+a[0];}));
 for(const hm of ['single-host','multi-host','multi-auth','multi-domain'])ifG.add(`authentication host-mode ${hm}`,(c:Any)=>au(c,x=>{x.hostMode=hm;})).add(`access-session host-mode ${hm}`,(c:Any)=>au(c,x=>{x.hostMode=hm;}));
 ifG.add('authentication order <LINE>',(c:Any,a:string[])=>{const t=a[0].split(/\s+/);if(t.some(x=>!['dot1x','mab','webauth'].includes(x))||new Set(t).size!==t.length)return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return au(c,x=>{x.order=t;});})
  .add('authentication priority <LINE>',(c:Any,a:string[])=>au(c,x=>{x.priority=a[0].split(/\s+/);}))
  .add('authentication event fail action authorize vlan <N>',(c:Any,a:string[])=>au(c,x=>{x.failVlan=+a[0];}))
  .add('authentication event no-response action authorize vlan <N>',(c:Any,a:string[])=>au(c,x=>{x.guestVlan=+a[0];}))
  .add('authentication event server dead action authorize vlan <N>',(c:Any,a:string[])=>au(c,x=>{x.criticalVlan=+a[0];}))
  .add('authentication event server alive action reinitialize',(c:Any)=>au(c,x=>{x.reinitOnAlive=true;}))
  .add('dot1x guest-vlan <N>',(c:Any,a:string[])=>au(c,x=>{x.guestVlan=+a[0];}));
 // ---- multicast
 confG.add('ip multicast-routing',(c:Any)=>edit(c,(n:Any)=>{n.multicastRouting=true;})).add('ip multicast-routing distributed',(c:Any)=>edit(c,(n:Any)=>{n.multicastRouting=true;}))
  .add('no ip multicast-routing',(c:Any)=>edit(c,(n:Any)=>{delete n.multicastRouting;}))
  .add('feature pim',(c:Any)=>c.f!=='nxos'?ok(caretFor(c,0)):edit(c,(n:Any)=>{n.features=[...new Set([...(n.features??[]),'pim'])];n.multicastRouting=true;}))
  .add('ip pim rp-address <A.B.C.D>',(c:Any,a:string[])=>edit(c,(n:Any)=>{n.pimRp={address:a[0]};}))
  .add('ip pim rp-address <A.B.C.D> <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{n.pimRp={address:a[0],groups:a[1]};}))
  .add('ip pim rp-address <A.B.C.D> group-list <CIDR>',(c:Any,a:string[])=>edit(c,(n:Any)=>{n.pimRp={address:a[0],groups:a[1]};}))
  .add('no ip pim rp-address <A.B.C.D>',(c:Any)=>edit(c,(n:Any)=>{delete n.pimRp;}))
  .add('ip igmp snooping',(c:Any)=>edit(c,(n:Any)=>{delete n.igmpSnooping;})).add('no ip igmp snooping',(c:Any)=>edit(c,(n:Any)=>{n.igmpSnooping=false;}))
  .add('ip igmp snooping vlan <N>',(c:Any,a:string[])=>edit(c,(n:Any)=>{if(n.igmpSnoopingVlans)delete n.igmpSnoopingVlans[a[0]];}))
  .add('no ip igmp snooping vlan <N>',(c:Any,a:string[])=>edit(c,(n:Any)=>{(n.igmpSnoopingVlans??={})[a[0]]=false;}))
  .add('router multicast',(c:Any)=>c.f!=='eos'?ok(caretFor(c,0)):{session:{...c.s,mode:'x',cobj:'eosmc:'},output:''})
  .add('router pim sparse-mode',(c:Any)=>c.f!=='eos'?ok(caretFor(c,0)):{session:{...c.s,mode:'x',cobj:'eospim:'},output:''});
 {const pe=(A.xG.parse('exit') as Any)?.run;A.xG.add('exit',(c:Any,a:string[])=>{const k=String(c.s.cobj??'');if(/^eos(mc|pim):ipv4$/.test(k))return {session:{...c.s,cobj:k.replace(/ipv4$/,'')},output:''};if(/^eos(mc|pim):$|^radgrp:/.test(k))return A.goto(c,'config');return pe(c,a);});}
 A.xG.add('ipv4',(c:Any)=>/^eos(mc|pim):/.test(String(c.s.cobj??''))?{session:{...c.s,cobj:String(c.s.cobj).replace(/:.*$/,':ipv4')},output:''}:ok(caretFor(c,0)))
  .add('routing',(c:Any)=>String(c.s.cobj)==='eosmc:ipv4'?edit(c,(n:Any)=>{n.multicastRouting=true;}):ok(caretFor(c,0)))
  .add('rp address <A.B.C.D>',(c:Any,a:string[])=>String(c.s.cobj)==='eospim:ipv4'?edit(c,(n:Any)=>{n.pimRp={address:a[0]};}):ok(caretFor(c,0)));
 const onL3=(c:Any,fn:(o:Any)=>void)=>edit(c,(n:Any)=>{if(c.s.mode==='svi'){n.svis??={};fn(n.svis[A.sviKey(c)]??={});return;}if(c.s.mode==='loop'){n.loopbacks??={};fn(n.loopbacks[c.s.port]??={ip:'',mask:''});return;}for(const p of A.targets(c))fn(A.ifc(n,p));});
 ifG.add('ip pim sparse-mode',(c:Any)=>{if(c.f==='ios'&&!A.extOf(c.d).multicastRouting)return {...onL3(c,o=>{o.pim='sparse-mode';}),output:'WARNING: "ip multicast-routing" is not configured, IP Multicast packets will not be forwarded'};return onL3(c,o=>{o.pim='sparse-mode';});})
  .add('no ip pim sparse-mode',(c:Any)=>onL3(c,o=>{delete o.pim;})).add('pim ipv4 sparse-mode',(c:Any)=>c.f!=='eos'?ok(caretFor(c,0)):onL3(c,o=>{o.pim='sparse-mode';}))
  .add('ip igmp version <N>',(c:Any,a:string[])=>['1','2','3'].includes(a[0])?onL3(c,o=>{o.igmpVersion=+a[0];}):ok(caretFor(c,c.raw.lastIndexOf(a[0]))))
  .add('ip igmp join-group <A.B.C.D>',(c:Any,a:string[])=>MC.test(a[0])?onL3(c,o=>{o.igmpJoins=[...new Set([...(o.igmpJoins??[]),a[0]])];}):ok('% Invalid multicast group address'));
 // ---- shows: 802.1X
 type Sess={port:string;mac:string;user?:string;method:string;status:string;vlan?:number;server?:string;reason?:string};
 const sessions=(c:Any)=>(rt(c,'authSessions')??[]) as Sess[];const pn=(c:Any,p:string)=>A.ports(c.d).includes(p)?A.cliName(c.d,p):p;
 const authPorts=(c:Any)=>Object.entries(A.extOf(c.d).ifaces??{}).filter(([,o]:[string,Any])=>o?.auth) as [string,Any][];
 const st=(s:Sess)=>s.status==='authorized'||s.status==='force-authorized'?'Auth':s.status==='guest'||s.status==='critical'?'Auth':s.status==='auth-fail'?'Unauth':'Unauth';
 execG.add('show authentication sessions',(c:Any)=>{const ss=sessions(c);if(!ss.length)return ok(authPorts(c).length?'No sessions currently exist':'No sessions currently exist');
   return ok(['Interface                MAC Address    Method  Domain  Status Fg  Session ID',...ss.map((s,i)=>`${pn(c,s.port).padEnd(25)}${s.mac.replace(/:/g,'').replace(/(.{4})(?!$)/g,'$1.').padEnd(15)}${s.method.padEnd(8)}${'DATA'.padEnd(8)}${st(s).padEnd(7)}    ${(0x0a0a0a00+i).toString(16).toUpperCase().padStart(24,'0')}`),'','Session count = '+ss.length].join('\n'));})
  .add('show authentication sessions interface <IF>',(c:Any,a:string[])=>sessDetail(c,a[0])).add('show authentication sessions interface <IF> details',(c:Any,a:string[])=>sessDetail(c,a[0]))
  .add('show access-session',(c:Any)=>(execG.parse('show authentication sessions') as Any).run(c,[])).add('show access-session interface <IF> details',(c:Any,a:string[])=>sessDetail(c,a[0]))
  .add('show dot1x all',(c:Any)=>dot1x(c,false)).add('show dot1x all detail',(c:Any)=>dot1x(c,true)).add('show dot1x all summary',(c:Any)=>{const ss=sessions(c);return ok(['Interface       PAE     Client          Status','------------------------------------------------------------',...authPorts(c).filter(([,o])=>o.auth.dot1x||o.auth.mab).map(([p])=>{const s=ss.find(x=>x.port===p&&x.method!=='none')??ss.find(x=>x.port===p);return `${pn(c,p).padEnd(16)}AUTH    ${(s?.mac.replace(/:/g,'').replace(/(.{4})(?!$)/g,'$1.')??'none').padEnd(16)}${s?(['authorized','guest','critical','force-authorized'].includes(s.status)?'AUTHORIZED':'UNAUTHORIZED'):'UNAUTHORIZED'}`;})].join('\n'));})
  .add('show mab all',(c:Any)=>ok(authPorts(c).filter(([,o])=>o.auth.mab).map(([p])=>{const s=sessions(c).find(x=>x.port===p&&x.method==='mab');return [`MAB details for ${A.longIf(c.d,p)}`,'-------------------------------------',`Mac-Auth-Bypass           = Enabled`,...(s?[`MAC Address               = ${s.mac}`,`Status                    = ${s.status==='authorized'?'Authorized':'Unauthorized'}`]:[])].join('\n');}).join('\n\n')))
  .add('show dot1x',(c:Any)=>ok(`Sysauthcontrol              ${A.extOf(c.d).dot1xSystemAuth?'Enabled':'Disabled'}\nDot1x Protocol Version            3`));
 const dot1x=(c:Any,det:boolean)=>{const n=A.extOf(c.d);const ss=sessions(c);const L=[`Sysauthcontrol              ${n.dot1xSystemAuth?'Enabled':'Disabled'}`,'Dot1x Protocol Version            3',''];
  for(const [p,o] of authPorts(c).filter(([,x])=>x.auth.dot1x)){const s=ss.find(x=>x.port===p);L.push(`Dot1x Info for ${A.longIf(c.d,p)}`,'-----------------------------------',`PAE                       = AUTHENTICATOR`,`QuietPeriod               = 60`,`ServerTimeout             = 0`,`SuppTimeout               = 30`,`ReAuthMax                 = 2`,`MaxReq                    = 2`,`TxPeriod                  = ${o.auth.txPeriod??30}`,
   ...(det&&s?['',`Dot1x Authenticator Client List`,'-------------------------------',`EAP Method                = ${s.method==='dot1x'?'PEAP':'(MAB)'}`,`Supplicant                = ${s.mac.replace(/:/g,'').replace(/(.{4})(?!$)/g,'$1.')}`,`Session ID                = 0A0A0A0A000000${(L.length%90+10)}`,`    Auth SM State         = ${s.status==='authorized'?'AUTHENTICATED':s.status==='auth-fail'?'HELD':'CONNECTING'}`,`    Auth BEND SM State    = IDLE`]:[]),'');}
  if(!n.dot1xSystemAuth)L.push('% dot1x is globally disabled: configure "dot1x system-auth-control"');return ok(L.join('\n'));};
 const sessDetail=(c:Any,ifn:string)=>{const p=A.resolveIf(c.d,ifn);if(!p)return ok(caretFor(c,c.raw.lastIndexOf(ifn)));const o=A.extOf(c.d).ifaces?.[p]?.auth;const ss=sessions(c).filter(s=>s.port===p);
  if(!ss.length)return ok(o?`No sessions match supplied criteria.`:`% Authentication not configured on ${A.longIf(c.d,p)}`);
  return ok(ss.map(s=>[`            Interface:  ${A.longIf(c.d,p)}`,`               IIF-ID:  0x0${(p.length*7).toString(16)}0F2A1`,`          MAC Address:  ${s.mac.replace(/:/g,'').replace(/(.{4})(?!$)/g,'$1.')}`,`         IPv6 Address:  Unknown`,`         IPv4 Address:  Unknown`,`            User-Name:  ${s.user??s.mac.replace(/:/g,'').toLowerCase()}`,`               Status:  ${s.status==='authorized'?'Authorized':s.status==='guest'?'Authorized (guest VLAN)':s.status==='critical'?'Authorized (critical VLAN)':s.status==='auth-fail'?'Unauthorized (authentication failed)':'Unauthorized'}`,
   `               Domain:  DATA`,`       Oper host mode:  ${o?.hostMode??'single-host'}`,`     Oper control dir:  both`,...(s.vlan?[`      Vlan Group:  Vlan: ${s.vlan}`]:[]),`      Session timeout:  N/A`,...(s.server?[`  Server Policies:\n            Server: ${s.server}`]:[]),'','Method status list:','       Method           State',`        ${s.method.padEnd(17)}${s.status==='authorized'?'Authc Success':s.status==='auth-fail'?'Authc Failed':'Running'}`,...(s.reason?['',`Reason: ${s.reason}`]:[])].join('\n')).join('\n\n'));};
 // ---- shows: multicast
 execG.add('show ip mroute',(c:Any)=>{if(!A.extOf(c.d).multicastRouting)return ok('% IP multicast routing is not enabled');const ms=(rt(c,'mroutes')??[]) as {source:string;group:string;rp?:string;incoming:string;rpfNbr?:string;outgoing:string[];flags:string}[];
   return ok(['IP Multicast Routing Table','Flags: D - Dense, S - Sparse, B - Bidir Group, s - SSM Group, C - Connected,','       L - Local, P - Pruned, R - RP-bit set, F - Register flag,','       T - SPT-bit set, J - Join SPT, M - MSDP created entry, E - Extranet,','       X - Proxy Join Timer Running, A - Candidate for MSDP Advertisement,','Outgoing interface flags: H - Hardware switched, A - Assert winner, p - PIM Join','Interface state: Interface, Next-Hop or VCD, State/Mode','',
    ...ms.flatMap(m=>[`(${m.source==='*'?'*':m.source}, ${m.group}), 00:02:15/00:03:12, ${m.source==='*'?`RP ${m.rp??A.extOf(c.d).pimRp?.address??'0.0.0.0'}, `:''}flags: ${m.flags}`,`  Incoming interface: ${m.incoming?pn(c,m.incoming):'Null'}, RPF nbr ${m.rpfNbr??'0.0.0.0'}`,'  Outgoing interface list:',...(m.outgoing.length?m.outgoing.map(o=>`    ${pn(c,o)}, Forward/Sparse, 00:02:15/00:03:05`):['    Null']),''])].join('\n'));})
  .add('show ip igmp groups',(c:Any)=>{const gs=(rt(c,'igmpGroups')??[]) as {group:string;iface:string;uptime?:string;reporter?:string}[];return ok(['IGMP Connected Group Membership','Group Address    Interface                Uptime    Expires   Last Reporter   Group Accounted',...gs.map(g=>`${g.group.padEnd(17)}${pn(c,g.iface).padEnd(25)}${(g.uptime??'00:01:02').padEnd(10)}00:02:38  ${(g.reporter??'').padEnd(16)}`)].join('\n'));})
  .add('show ip igmp snooping groups',(c:Any)=>{if(A.extOf(c.d).igmpSnooping===false)return ok('% IGMP snooping is globally disabled');const gs=(rt(c,'igmpSnoopingGroups')??[]) as {vlan:number;group:string;ports:string[]}[];return ok(['Vlan      Group                    Type        Version     Port List','-----------------------------------------------------------------------',...gs.map(g=>`${String(g.vlan).padEnd(10)}${g.group.padEnd(25)}igmp        v2          ${g.ports.map(p=>pn(c,p)).join(', ')}`)].join('\n'));})
  .add('show ip igmp snooping',(c:Any)=>{const n=A.extOf(c.d);return ok(['Global IGMP Snooping configuration:','-------------------------------------------',`IGMP snooping             : ${n.igmpSnooping===false?'Disabled':'Enabled'}`,'IGMPv3 snooping (minimal) : Enabled','Report suppression        : Enabled',...Object.entries(n.igmpSnoopingVlans??{}).map(([v,on])=>`Vlan ${v}: IGMP snooping ${on===false?'Disabled':'Enabled'}`)].join('\n'));})
  .add('show ip pim neighbor',(c:Any)=>{const ns=((rt(c,'pimNeighbors')??[]) as {address?:string;neighbor?:string;iface:string;uptime?:string;dr?:boolean}[]).map(x=>({...x,address:x.address??x.neighbor??''}));return ok(['PIM Neighbor Table','Mode: B - Bidir Capable, DR - Designated Router, N - Default DR Priority,','      P - Proxy Capable, S - State Refresh Capable, G - GenID Capable,','      L - DR Load-balancing Capable','Neighbor          Interface                Uptime/Expires    Ver   DR','Address                                                            Prio/Mode',...ns.map(x=>`${x.address.padEnd(18)}${pn(c,x.iface).padEnd(25)}${(x.uptime??'00:03:11')}/00:01:33 v2    1 / ${x.dr?'DR ':''}S P G`)].join('\n'));})
  .add('show ip pim rp mapping',(c:Any)=>{const r=A.extOf(c.d).pimRp;return ok(r?['PIM Group-to-RP Mappings','',`Group(s): ${r.groups&&/\//.test(r.groups)?r.groups:'224.0.0.0/4'}, Static${r.groups&&!/\//.test(r.groups)?`, ACL: ${r.groups}`:''}`,`    RP: ${r.address} (?)`].join('\n'):'PIM Group-to-RP Mappings\n');})
  .add('show ip pim interface',(c:Any)=>{const n=A.extOf(c.d);const rows=[...Object.entries(n.ifaces??{}).filter(([,o]:[string,Any])=>o?.pim).map(([p,o]:[string,Any])=>`${(o.ip??'').padEnd(16)}${pn(c,p).padEnd(19)}v2/S   0      30     1          ${o.ip??''}`),...Object.entries(n.svis??{}).filter(([,o]:[string,Any])=>o?.pim).map(([v,o]:[string,Any])=>`${(o.ip??'').padEnd(16)}${`Vlan${v}`.padEnd(19)}v2/S   0      30     1          ${o.ip??''}`)];return ok(['Address          Interface          Ver/   Nbr    Query  DR         DR','                                    Mode   Count  Intvl  Prior',...rows].join('\n'));});
}

/** running-config for 802.1X and multicast */
export function deepNacMcInject(A:DeepApi,d:Any,L:string[],f:string){const n=A.extOf(d);const g:string[]=[];
 if(n.aaa?.dot1x)g.push(`aaa authentication dot1x default ${n.aaa.dot1x.join(' ')}`);if(n.aaa?.authz)g.push(`aaa authorization network default ${n.aaa.authz.join(' ')}`);
 for(const [nm,list] of Object.entries(n.aaa?.groups??{}) as [string,string[]][])g.push(`aaa group server radius ${nm}`,...list.map(s=>` server name ${s}`),'!');
 if(n.dot1xSystemAuth&&f!=='nxos')g.push(f==='eos'?'dot1x system-auth-control':'dot1x system-auth-control');
 if(n.multicastRouting&&f!=='nxos')g.push(f==='eos'?'router multicast\n   ipv4\n      routing\n!':'ip multicast-routing distributed');
 if(n.pimRp)g.push(f==='eos'?`router pim sparse-mode\n   ipv4\n      rp address ${n.pimRp.address}\n!`:f==='nxos'?`ip pim rp-address ${n.pimRp.address}${n.pimRp.groups?` group-list ${n.pimRp.groups}`:''}`:`ip pim rp-address ${n.pimRp.address}${n.pimRp.groups?` ${n.pimRp.groups}`:''}`);
 if(n.igmpSnooping===false)g.push('no ip igmp snooping');for(const [v,on] of Object.entries(n.igmpSnoopingVlans??{}))if(on===false)g.push(`no ip igmp snooping vlan ${v}`);
 if(g.length){const lines=g.flatMap(x=>x.split('\n'));const i=L.findIndex(l=>/^interface /.test(l));L.splice(i<0?L.length-1:i,0,...lines);}
 const sp=f==='ios'?' ':f==='nxos'?'  ':'   ';
 const put=(hdr:string,lines:string[])=>{const i=L.indexOf(hdr);if(i<0||!lines.length)return;let j=i+1;while(j<L.length&&L[j].startsWith(' '))j++;L.splice(j,0,...lines);};
 const l3=(o:Any)=>[...(o?.pim?[f==='eos'?`${sp}pim ipv4 sparse-mode`:`${sp}ip pim sparse-mode`]:[]),...(o?.igmpVersion?[`${sp}ip igmp version ${o.igmpVersion}`]:[]),...(o?.igmpJoins??[]).map((x:string)=>`${sp}ip igmp join-group ${x}`)];
 for(const [p,o] of Object.entries(n.ifaces??{}) as [string,Any][]){if(!A.ports(d).includes(p))continue;const a=o?.auth;const lines=[...l3(o)];
  if(a){if(f==='ios'){if(a.hostMode)lines.push(` authentication host-mode ${a.hostMode}`);if(a.order)lines.push(` authentication order ${a.order.join(' ')}`);if(a.priority)lines.push(` authentication priority ${a.priority.join(' ')}`);if(a.failVlan)lines.push(` authentication event fail action authorize vlan ${a.failVlan}`);if(a.guestVlan)lines.push(` authentication event no-response action authorize vlan ${a.guestVlan}`);if(a.criticalVlan)lines.push(` authentication event server dead action authorize vlan ${a.criticalVlan}`);if(a.reinitOnAlive)lines.push(' authentication event server alive action reinitialize');
    if(a.control&&a.control!=='force-authorized')lines.push(` authentication port-control ${a.control}`);if(a.reauth)lines.push(' authentication periodic');if(a.reauthPeriod)lines.push(` authentication timer reauthenticate ${a.reauthPeriod}`);if(a.mab)lines.push(' mab');if(a.dot1x)lines.push(' dot1x pae authenticator');if(a.txPeriod)lines.push(` dot1x timeout tx-period ${a.txPeriod}`);}
   else{if(a.dot1x||a.control)lines.push(`${sp}dot1x port-control ${a.control??'auto'}`);if(a.mab)lines.push(f==='nxos'?`${sp}dot1x mac-auth-bypass`:`${sp}dot1x mac based authentication`);if(a.guestVlan)lines.push(`${sp}dot1x guest-vlan ${a.guestVlan}`);if(a.hostMode&&f==='eos')lines.push(`${sp}dot1x host-mode ${a.hostMode==='single-host'?'single-host':'multi-host'}`);}}
  put(`interface ${A.longIf(d,p)}`,lines);}
 for(const [v,o] of Object.entries(n.svis??{}) as [string,Any][])put(`interface ${f==='nxos'?'Vlan':'Vlan'}${v}`,l3(o));
 for(const [k,o] of Object.entries(n.loopbacks??{}) as [string,Any][])put(`interface ${f==='nxos'?'loopback':'Loopback'}${k}`,l3(o));}
