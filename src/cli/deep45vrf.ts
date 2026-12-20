/* v45: VRF-Lite and MPLS L3VPN on IOS-XE / NX-OS / EOS — `vrf definition` (rd, address-family ipv4, route-target),
   legacy `ip vrf`, NX-OS `vrf context`, EOS `vrf instance`; interface `vrf forwarding` / `vrf member` / `vrf`; `ip route vrf`;
   `router ospf N vrf X`; BGP `address-family vpnv4` + `address-family ipv4 vrf X` (EOS / NX-OS `vrf X` under router bgp);
   `mpls ip`, `mpls label protocol ldp`, `mpls ldp router-id`. Shows read the engine (rt.vrfRoutes / ldpNeighbors / lfib /
   vpnv4Table) and print only configured state without it. NetConfig: vrfs, ifaces/svis/loopbacks[].vrf, routes[].vrf,
   ospfVrfs, bgp.vrfs, bgp.vpnv4, ifaces[].mpls, ldp. */
import type {DeepApi} from './deep45bgp.ts';
import {showIpRoute} from './show.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const RD=/^(\d{1,10}:\d{1,10}|\d+\.\d+\.\d+\.\d+:\d{1,5}|auto)$/;
const kindOf=(c:Any):string[]=>String(c.s.cobj??'').split(':');
export const deepVrfPrompt=(cobj:string|undefined)=>{const k=String(cobj??'').split(':');return k[0]==='vrfdef'?(k[2]==='af'?'(config-vrf-af)#':'(config-vrf)#'):k[0]==='ospfvrf'?'(config-router)#':k[0]==='ldp'?'(config-ldp)#':undefined;};
const rt=(c:Any,fn:string,...a:Any[])=>{const f=(c.rt as Any)?.[fn];if(!f)return undefined;try{return f.call(c.rt,c.b,c.d.id,...a);}catch{return undefined;}};

export function registerDeepVrf(A:DeepApi){const {confG,ifG,execG,xG,bgpG,edit,ok,caretFor}=A;
 /* A045: VPN labels per prefix by default; one label per VRF with the IOS-XE global knob */
 confG.add('mpls label mode all-vrfs protocol all-afs per-vrf',(c:Any)=>c.f!=='ios'?ok(caretFor(c,0)):edit(c,(n:Any)=>{n.mplsLabelPerVrf=true;})).add('no mpls label mode all-vrfs protocol all-afs per-vrf',(c:Any)=>c.f!=='ios'?ok(caretFor(c,0)):edit(c,(n:Any)=>{delete n.mplsLabelPerVrf;}))
  .add('mpls label mode all-vrfs protocol all-afs per-prefix',(c:Any)=>c.f!=='ios'?ok(caretFor(c,0)):edit(c,(n:Any)=>{delete n.mplsLabelPerVrf;}));
 const vrfs=(n:Any)=>(n.vrfs??={}) as Record<string,{rd?:string;rtImport:string[];rtExport:string[]}>;
 const enter=(c:Any,name:string,legacy=false)=>{const r=edit(c,(n:Any)=>{vrfs(n)[name]??={rtImport:[],rtExport:[]};if(legacy)(vrfs(n)[name] as Any).legacy=true;});return {...r,session:{...c.s,mode:'x',cobj:`vrfdef:${name}`}};};
 const prevDef=(confG.parse('vrf definition X') as Any)?.run,prevInst=(confG.parse('vrf instance X') as Any)?.run,prevCtx=(confG.parse('vrf context X') as Any)?.run;
 confG.add('vrf definition <WORD>',(c:Any,a:string[])=>c.f!=='ios'?ok(caretFor(c,0)):/^(Mgmt-intf|Mgmt-vrf)$/.test(a[0])&&prevDef?prevDef(c,a):enter(c,a[0]))
  .add('ip vrf <WORD>',(c:Any,a:string[])=>c.f!=='ios'?ok(caretFor(c,0)):enter(c,a[0],true))
  .add('vrf instance <WORD>',(c:Any,a:string[])=>c.f!=='eos'?ok(caretFor(c,0)):a[0]==='MGMT'&&prevInst?prevInst(c,a):enter(c,a[0]))
  .add('vrf context <WORD>',(c:Any,a:string[])=>c.f!=='nxos'?ok(caretFor(c,0)):a[0]==='management'&&prevCtx?prevCtx(c,a):enter(c,a[0]))
  .add('no vrf definition <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{delete vrfs(n)[a[0]];})).add('no ip vrf <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{delete vrfs(n)[a[0]];}))
  .add('no vrf context <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{delete vrfs(n)[a[0]];})).add('no vrf instance <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{delete vrfs(n)[a[0]];}));
 const prevX=(sample:string)=>(xG.parse(sample) as Any)?.run as ((c:Any,a:string[])=>Any)|undefined;const pDesc=prevX('description x'),pRid=prevX('router-id 1.1.1.1'),pNs=prevX('no shutdown');
 const inVrf=(c:Any)=>kindOf(c)[0]==='vrfdef';const V=(c:Any,fn:(v:Any)=>string|void)=>{const name=kindOf(c)[1];return edit(c,(n:Any)=>fn(vrfs(n)[name]??={rtImport:[],rtExport:[]}));};
 const rtAdd=(c:Any,dir:'import'|'export'|'both',val:string)=>{if(!RD.test(val))return ok(caretFor(c,c.raw.lastIndexOf(val)));return V(c,v=>{if(dir!=='export')v.rtImport=[...new Set([...v.rtImport,val])];if(dir!=='import')v.rtExport=[...new Set([...v.rtExport,val])];});};
 xG.add('rd <WORD>',(c:Any,a:string[])=>{if(!inVrf(c))return ok(caretFor(c,0));if(!RD.test(a[0])||(a[0]==='auto'&&c.f!=='nxos'))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return V(c,v=>{if(v.rd&&v.rd!==a[0]&&c.f==='ios')return `% Do "no rd ${v.rd}" to remove the old RD before setting the new one`;v.rd=a[0];});})
  .add('no rd <WORD>',(c:Any)=>inVrf(c)?V(c,v=>{delete v.rd;}):ok(caretFor(c,0)))
  .add('address-family ipv4',(c:Any)=>inVrf(c)?{session:{...c.s,cobj:`vrfdef:${kindOf(c)[1]}:af`},output:''}:ok(caretFor(c,0)))
  .add('address-family ipv4 unicast',(c:Any)=>inVrf(c)?{session:{...c.s,cobj:`vrfdef:${kindOf(c)[1]}:af`},output:''}:ok(caretFor(c,0)))
  .add('description <LINE>',(c:Any,a:string[])=>inVrf(c)?V(c,v=>{v.description=a[0];}):(pDesc?pDesc(c,a):ok(caretFor(c,0))));
 for(const dir of ['import','export','both'] as const){xG.add(`route-target ${dir} <WORD>`,(c:Any,a:string[])=>inVrf(c)?rtAdd(c,dir,a[0]):ok(caretFor(c,0))).add(`no route-target ${dir} <WORD>`,(c:Any,a:string[])=>inVrf(c)?V(c,v=>{if(dir!=='export')v.rtImport=v.rtImport.filter((x:string)=>x!==a[0]);if(dir!=='import')v.rtExport=v.rtExport.filter((x:string)=>x!==a[0]);}):ok(caretFor(c,0)));
  xG.add(`route-target ${dir} <WORD> evpn`,(c:Any,a:string[])=>inVrf(c)?rtAdd(c,dir,a[0]):ok(caretFor(c,0)));}
 {const pe=(xG.parse('exit') as Any)?.run,pa=(xG.parse('exit-address-family') as Any)?.run;
  xG.add('exit',(c:Any,a:string[])=>{const k=kindOf(c);if(k[0]==='vrfdef'&&k[2]==='af')return {session:{...c.s,cobj:`vrfdef:${k[1]}`},output:''};if(k[0]==='vrfdef'||k[0]==='ospfvrf'||k[0]==='ldp')return A.goto(c,'config');return pe(c,a);})
   .add('exit-address-family',(c:Any,a:string[])=>{const k=kindOf(c);if(k[0]==='vrfdef')return {session:{...c.s,cobj:`vrfdef:${k[1]}`},output:''};return pa(c,a);});}
 // ---- interface membership
 const member=(c:Any,name:string)=>{const n0=A.extOf(c.d);if(!n0.vrfs?.[name])return ok(c.f==='nxos'?`% VRF ${name} not found, please create VRF first`:`% VRF ${name} not configured`);
  const msgs:string[]=[];const r=edit(c,(n:Any)=>{const one=(o:Any,label:string)=>{if(o.ip&&o.vrf!==name){msgs.push(c.f==='nxos'?`Warning: Deleted all L3 config on interface ${label}`:c.f==='eos'?`! Interface ${label} IP address ${o.ip} removed due to enabling VRF ${name}`:`% Interface ${label} IP address ${o.ip} removed due to enabling VRF ${name}`);delete o.ip;delete o.mask;}o.vrf=name;};
   if(c.s.mode==='loop'){n.loopbacks??={};one(n.loopbacks[c.s.port]??={ip:'',mask:''},`Loopback${c.s.port}`);return;}if(c.s.mode==='svi'){n.svis??={};one(n.svis[A.sviKey(c)]??={},`Vlan${A.sviKey(c)}`);return;}
   for(const p of A.targets(c))one(A.ifc(n,p),A.longIf(c.d,p));});return {...r,output:[r.output,...msgs].filter(Boolean).join('\n')};};
 const unmember=(c:Any)=>edit(c,(n:Any)=>{const one=(o:Any)=>{if(o?.vrf){delete o.vrf;delete o.ip;delete o.mask;}};if(c.s.mode==='loop'){one(n.loopbacks?.[c.s.port]);return;}if(c.s.mode==='svi'){one(n.svis?.[A.sviKey(c)]);return;}for(const p of A.targets(c))one(A.ifc(n,p));});
 ifG.add('vrf forwarding <WORD>',(c:Any,a:string[])=>c.f==='nxos'?ok(caretFor(c,c.raw.indexOf('forwarding'))):member(c,a[0])).add('no vrf forwarding <WORD>',(c:Any)=>unmember(c)).add('no vrf forwarding',(c:Any)=>unmember(c))
  .add('ip vrf forwarding <WORD>',(c:Any,a:string[])=>c.f!=='ios'?ok(caretFor(c,c.raw.indexOf('vrf'))):member(c,a[0])).add('no ip vrf forwarding <WORD>',(c:Any)=>unmember(c))
  .add('vrf member <WORD>',(c:Any,a:string[])=>c.f!=='nxos'?ok(caretFor(c,c.raw.indexOf('member'))):member(c,a[0])).add('no vrf member <WORD>',(c:Any)=>unmember(c))
  .add('vrf <WORD>',(c:Any,a:string[])=>c.f!=='eos'?ok(caretFor(c,0)):member(c,a[0])).add('no vrf',(c:Any)=>c.f==='eos'?unmember(c):ok(caretFor(c,3)))
  .add('mpls ip',(c:Any)=>edit(c,(n:Any)=>{for(const p of A.targets(c))A.ifc(n,p).mpls=true;if(c.s.mode==='svi'){n.svis??={};(n.svis[A.sviKey(c)]??={}).mpls=true;}}))
  .add('no mpls ip',(c:Any)=>edit(c,(n:Any)=>{for(const p of A.targets(c))delete A.ifc(n,p).mpls;if(c.s.mode==='svi')delete n.svis?.[A.sviKey(c)]?.mpls;}));
 // ---- static routes in a VRF
 const prevRoute=(confG.parse('ip route vrf X 0.0.0.0 0.0.0.0 1.1.1.1') as Any)?.run,prevRouteC=(confG.parse('ip route vrf X 0.0.0.0/0 1.1.1.1') as Any)?.run;
 const vroute=(c:Any,vrf:string,prefix:string,mask:string,nh:string,ad?:number)=>{if(!A.isIp(nh))return ok(caretFor(c,c.raw.lastIndexOf(nh)));if(A.netOf(prefix,mask)!==prefix)return ok('%Inconsistent address and mask');
  return edit(c,(n:Any)=>{n.routes=[...(n.routes??[]).filter((r:Any)=>!(r.vrf===vrf&&r.prefix===prefix&&r.mask===mask&&r.nextHop===nh)),{prefix,mask,nextHop:nh,vrf,...(ad?{ad}:{})}];});};
 confG.add('ip route vrf <WORD> <A.B.C.D> <MASK> <A.B.C.D>',(c:Any,a:string[])=>A.extOf(c.d).vrfs?.[a[0]]?vroute(c,a[0],a[1],a[2],a[3]):prevRoute?prevRoute(c,a):ok(`% VRF ${a[0]} not configured`))
  .add('ip route vrf <WORD> <A.B.C.D> <MASK> <A.B.C.D> <N>',(c:Any,a:string[])=>A.extOf(c.d).vrfs?.[a[0]]?vroute(c,a[0],a[1],a[2],a[3],+a[4]):ok(`% VRF ${a[0]} not configured`))
  .add('ip route vrf <WORD> <CIDR> <A.B.C.D>',(c:Any,a:string[])=>{if(!A.extOf(c.d).vrfs?.[a[0]])return prevRouteC?prevRouteC(c,a):ok(`% VRF ${a[0]} not configured`);const [p,l]=a[1].split('/');return vroute(c,a[0],p,A.len2mask(+l),a[2]);});
 // ---- OSPF in a VRF (PE-CE)
 const prevOspf=(confG.parse('router ospf 1') as Any)?.run;void prevOspf;
 confG.add('router ospf <PID> vrf <WORD>',(c:Any,a:string[])=>{if(!A.extOf(c.d).vrfs?.[a[1]])return ok(`% VRF ${a[1]} not configured`);const r=edit(c,(n:Any)=>{n.ospfVrfs??={};n.ospfVrfs[a[1]]??={pid:+a[0],networks:[]};});return {...r,session:{...c.s,mode:'x',cobj:`ospfvrf:${a[1]}`}};})
  .add('no router ospf <PID> vrf <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{if(n.ospfVrfs)delete n.ospfVrfs[a[1]];}));
 const O=(c:Any,fn:(o:Any)=>string|void)=>{const k=kindOf(c);if(k[0]!=='ospfvrf')return ok(caretFor(c,0));return edit(c,(n:Any)=>fn(n.ospfVrfs[k[1]]));};
 const pPass=(xG.parse('passive-interface Vlan10') as Any)?.run;
 xG.add('network <A.B.C.D> <A.B.C.D> area <WORD>',(c:Any,a:string[])=>O(c,o=>{const area=A.isIp(a[2])?a[2].split('.').map(Number).reduce((x:number,y:number)=>x*256+y,0):+a[2];o.networks=[...o.networks.filter((x:Any)=>!(x.net===a[0]&&x.wildcard===a[1])),{net:a[0],wildcard:a[1],area}];}))
  .add('router-id <A.B.C.D>',(c:Any,a:string[])=>kindOf(c)[0]==='ospfvrf'?O(c,o=>{o.routerId=a[0];}):(pRid?pRid(c,a):ok(caretFor(c,0))))
  .add('passive-interface <WORD>',(c:Any,a:string[])=>kindOf(c)[0]==='ospfvrf'?O(c,o=>{const p=A.resolveIf(c.d,a[0])??a[0];o.passive=[...new Set([...(o.passive??[]),p])];}):(pPass?pPass(c,a):ok(caretFor(c,0))))
  .add('redistribute bgp <N>',(c:Any,a:string[])=>O(c,o=>{o.redistribute=[...(o.redistribute??[]).filter((r:Any)=>r.from!=='bgp'),{from:'bgp',id:+a[0]}];}))
  .add('redistribute bgp <N> subnets',(c:Any,a:string[])=>O(c,o=>{o.redistribute=[...(o.redistribute??[]).filter((r:Any)=>r.from!=='bgp'),{from:'bgp',id:+a[0]}];}));
 // ---- BGP: vpnv4 + per-VRF address families
 const bgpX=(c:Any,fn:(x:Any)=>string|void)=>edit(c,(n:Any)=>{if(!n.bgp)return '% BGP not active';return fn(n.bgp);});
 const vrfAf=(c:Any)=>/^vrf:(.+)$/.exec(String(c.s.af??''))?.[1];
 bgpG.add('address-family vpnv4',(c:Any)=>({session:{...c.s,af:'vpnv4'},output:''})).add('address-family vpnv4 unicast',(c:Any)=>({session:{...c.s,af:'vpnv4'},output:''}))
  .add('address-family ipv4 vrf <WORD>',(c:Any,a:string[])=>{if(c.f!=='ios')return ok(caretFor(c,c.raw.indexOf('vrf')));if(!A.extOf(c.d).vrfs?.[a[0]])return ok(`%VRF ${a[0]} does not exist`);return {...bgpX(c,x=>{x.vrfs??={};x.vrfs[a[0]]??={neighbors:[],networks:[]};}),session:{...c.s,af:`vrf:${a[0]}`}};})
  .add('vrf <WORD>',(c:Any,a:string[])=>{if(c.f==='ios')return ok(caretFor(c,0));if(!A.extOf(c.d).vrfs?.[a[0]])return ok(`% VRF ${a[0]} not found`);return {...bgpX(c,x=>{x.vrfs??={};x.vrfs[a[0]]??={neighbors:[],networks:[]};}),session:{...c.s,af:`vrf:${a[0]}`}};});
 const wrap=(pat:string,sample:string,fn:(c:Any,a:string[],vrf:string,orig:Any)=>Any)=>{const orig=(bgpG.parse(sample) as Any)?.run;bgpG.add(pat,(c:Any,a:string[])=>{const v=vrfAf(c);return v?fn(c,a,v,orig):c.s.af==='vpnv4'&&/activate/.test(pat)?fn(c,a,'',orig):orig?orig(c,a):ok(caretFor(c,0));});};
 const VB=(c:Any,v:string,fn:(x:Any)=>string|void)=>bgpX(c,x=>{x.vrfs??={};return fn(x.vrfs[v]??={neighbors:[],networks:[]});});
 wrap('neighbor <A.B.C.D> remote-as <N>','neighbor 1.1.1.1 remote-as 1',(c,a,v)=>VB(c,v,x=>{const e=x.neighbors.find((y:Any)=>y.ip===a[0]);if(e)e.remoteAs=+a[1];else x.neighbors.push({ip:a[0],remoteAs:+a[1]});}));
 wrap('neighbor <A.B.C.D> activate','neighbor 1.1.1.1 activate',(c,a,v,orig)=>{if(c.s.af==='vpnv4')return bgpX(c,x=>{if(!x.neighbors.some((y:Any)=>y.ip===a[0]))return '% Specify remote-as or peer-group commands first';x.vpnv4??={neighbors:[]};x.vpnv4.neighbors=[...new Set([...x.vpnv4.neighbors,a[0]])];});return v?VB(c,v,x=>{if(!x.neighbors.some((y:Any)=>y.ip===a[0]))return '% Specify remote-as or peer-group commands first';}):orig(c,a);});
 wrap('network <A.B.C.D> mask <MASK>','network 1.0.0.0 mask 255.0.0.0',(c,a,v)=>VB(c,v,x=>{if(!x.networks.some((y:Any)=>y.prefix===a[0]&&y.mask===a[1]))x.networks.push({prefix:a[0],mask:a[1]});}));
 wrap('network <CIDR>','network 1.0.0.0/8',(c,a,v)=>{const [p,l]=a[0].split('/');return VB(c,v,x=>{const m=A.len2mask(+l);if(!x.networks.some((y:Any)=>y.prefix===p&&y.mask===m))x.networks.push({prefix:p,mask:m});});});
 for(const r of ['connected','static'])wrap(`redistribute ${r}`,`redistribute ${r}`,(c,_a,v)=>VB(c,v,x=>{x.redistribute=[...new Set([...(x.redistribute??[]),r])];}));
 wrap('redistribute ospf <N>','redistribute ospf 1',(c,_a,v)=>VB(c,v,x=>{x.redistribute=[...new Set([...(x.redistribute??[]),'ospf'])];}));
 wrap('rd <WORD>','rd 1:1',(c,a,v)=>edit(c,(n:Any)=>{(vrfs(n)[v]??={rtImport:[],rtExport:[]}).rd=a[0];}));
 for(const dir of ['import','export','both'] as const)bgpG.add(`route-target ${dir} vpn-ipv4 <WORD>`,(c:Any,a:string[])=>{const v=vrfAf(c);if(!v||c.f!=='eos')return ok(caretFor(c,0));return edit(c,(n:Any)=>{const x=vrfs(n)[v]??={rtImport:[],rtExport:[]};if(dir!=='export')x.rtImport=[...new Set([...x.rtImport,a[0]])];if(dir!=='import')x.rtExport=[...new Set([...x.rtExport,a[0]])];});});
 // ---- MPLS / LDP globals
 confG.add('feature mpls ldp',(c:Any)=>c.f!=='nxos'?ok(caretFor(c,0)):edit(c,(n:Any)=>{n.features=[...new Set([...(n.features??[]),'mpls ldp'])];})).add('feature mpls l3vpn',(c:Any)=>c.f!=='nxos'?ok(caretFor(c,0)):edit(c,(n:Any)=>{n.features=[...new Set([...(n.features??[]),'mpls l3vpn'])];}));
 confG.add('mpls label protocol ldp',(c:Any)=>edit(c,(n:Any)=>{n.ldp??={};}))
  .add('mpls ldp router-id <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{(n.ldp??={}).routerId=a[0];})).add('mpls ldp router-id <WORD> force',(c:Any,a:string[])=>edit(c,(n:Any)=>{(n.ldp??={}).routerId=a[0];n.ldp.force=true;}))
  .add('mpls ip',(c:Any)=>c.f==='ios'?ok():edit(c,(n:Any)=>{n.mplsGlobal=true;n.ldp??={};}))
  .add('mpls ldp configuration',(c:Any)=>c.f!=='nxos'?ok(caretFor(c,c.raw.indexOf('configuration'))):{...edit(c,(n:Any)=>{n.ldp??={};}),session:{...c.s,mode:'x',cobj:'ldp:'}})
  .add('mpls ldp',(c:Any)=>c.f!=='eos'?ok('% Incomplete command.'):{...edit(c,(n:Any)=>{n.ldp??={};}),session:{...c.s,mode:'x',cobj:'ldp:'}});
 xG.add('router-id <WORD>',(c:Any,a:string[])=>kindOf(c)[0]==='ldp'?edit(c,(n:Any)=>{(n.ldp??={}).routerId=a[0];}):kindOf(c)[0]==='ospfvrf'?O(c,o=>{o.routerId=a[0];}):(pRid?pRid(c,a):ok(caretFor(c,0)))).add('router-id <WORD> force',(c:Any,a:string[])=>kindOf(c)[0]==='ldp'?edit(c,(n:Any)=>{(n.ldp??={}).routerId=a[0];n.ldp.force=true;}):ok(caretFor(c,0)))
  .add('router-id interface <WORD>',(c:Any,a:string[])=>kindOf(c)[0]==='ldp'?edit(c,(n:Any)=>{(n.ldp??={}).routerId=a[0];}):ok(caretFor(c,0)))
  .add('no shutdown',(c:Any,a:string[])=>kindOf(c)[0]==='ldp'?edit(c,(n:Any)=>{(n.ldp??={}).enabled=true;}):(pNs?pNs(c,a):ok(caretFor(c,0))));
 // ---- shows
 const prevRv=(execG.parse('show ip route vrf X') as Any)?.run as ((c:Any,a:string[])=>Any)|undefined;
 const peerIp=(c:Any,peer:string,pif?:string)=>{if(A.isIp(peer))return peer;const pd=c.b.devices.find((x:Any)=>x.id===peer||x.name===peer);const ip=pd&&pif?(pd.net?.ifaces?.[pif]?.ip):undefined;if(ip)return ip;if(!pd)return undefined;const mine=Object.values(A.extOf(c.d).ifaces??{}) as {ip?:string;mask?:string}[];for(const o of Object.values(pd.net?.ifaces??{}) as {ip?:string}[])for(const m of mine)if(o.ip&&m.ip&&m.mask&&A.netOf(o.ip,m.mask)===A.netOf(m.ip,m.mask)&&o.ip!==m.ip)return o.ip;return undefined;};
 const shortIf=(s:string)=>s.replace(/^HundredGigE/,'Hu').replace(/^FortyGigabitEthernet/,'Fo').replace(/^TwentyFiveGigE/,'Twe').replace(/^TenGigabitEthernet/,'Te').replace(/^GigabitEthernet/,'Gi').replace(/^FastEthernet/,'Fa').replace(/^Ethernet/,'Et').replace(/^Loopback/,'Lo');
 const localLdpId=(c:Any)=>{const n=A.extOf(c.d);const r=n.ldp?.routerId;if(r&&A.isIp(r))return r;const m=/^loopback\s*(\d+)$/i.exec(String(r??''));const lb=(n.loopbacks??{}) as Record<string,{ip?:string}>;if(m&&lb[m[1]]?.ip)return lb[m[1]].ip;const ips=Object.values(lb).map(x=>x.ip).filter((x):x is string=>!!x&&A.isIp(x)).sort((a,b)=>b.split('.').reduce((p,o)=>p*256+ +o,0)-a.split('.').reduce((p,o)=>p*256+ +o,0));return ips[0]??n.bgp?.routerId??'0.0.0.0';};
 const vrfList=(c:Any)=>Object.entries(A.extOf(c.d).vrfs??{}) as [string,Any][];
 const membersOf=(c:Any,v:string)=>{const n=A.extOf(c.d);const out:string[]=[];for(const [p,o] of Object.entries(n.ifaces??{}) as [string,Any][])if(o?.vrf===v)out.push(A.cliName(c.d,p));for(const [k,o] of Object.entries(n.svis??{}) as [string,Any][])if(o?.vrf===v)out.push(`Vl${k}`);for(const [k,o] of Object.entries(n.loopbacks??{}) as [string,Any][])if(o?.vrf===v)out.push(`Lo${k}`);return out;};
 const showVrf=(c:Any)=>ok(['  Name                             Default RD            Protocols   Interfaces',...vrfList(c).map(([nm,v])=>`  ${nm.padEnd(33)}${(v.rd??'<not set>').padEnd(22)}ipv4        ${membersOf(c,nm).join(' ')}`)].join('\n'));
 execG.add('show vrf',(c:Any)=>showVrf(c)).add('show ip vrf',(c:Any)=>showVrf(c))
  .add('show vrf detail',(c:Any)=>ok(vrfList(c).map(([nm,v0])=>({nm,v:{...v0,rtImport:v0.rtImport??[],rtExport:v0.rtExport??[]}})).map(({nm,v})=>[`VRF ${nm} (VRF Id = ${Object.keys(A.extOf(c.d).vrfs).indexOf(nm)+2}); default RD ${v.rd??'<not set>'}; default VPNID <not set>`,`  Interfaces:`,`    ${membersOf(c,nm).join(' ')||'(none)'}`,'Address family ipv4 unicast (Table ID = 0x'+(Object.keys(A.extOf(c.d).vrfs).indexOf(nm)+2)+'):',`  Export VPN route-target communities`,`    ${v.rtExport.map((x:string)=>`RT:${x}`).join('  ')||'(none)'}`,`  Import VPN route-target communities`,`    ${v.rtImport.map((x:string)=>`RT:${x}`).join('  ')||'(none)'}`].join('\n')).join('\n\n')))
  .add('show ip route vrf <WORD>',(c:Any,a:string[])=>{if(!A.extOf(c.d).vrfs?.[a[0]])return prevRv?prevRv(c,a):ok(`% IP routing table ${a[0]} does not exist`);const rs=rt(c,'vrfRoutes',a[0]);
   const txt=showIpRoute(c.b,{...c.d,net:{...A.extOf(c.d),ipRouting:true}},{routes:()=>rs??[]} as Any);return ok(c.f==="ios"?`\nRouting Table: ${a[0]}\n${txt}`:c.f==='nxos'?txt.replace('VRF "default"',`VRF "${a[0]}"`):txt.replace('VRF: default',`VRF: ${a[0]}`));})
  .add('show mpls ldp neighbor',(c:Any)=>{const ns=((rt(c,'ldpNeighbors')??[]) as {peer:string;routerId?:string;iface:string;peerIface?:string;state:string}[]).map(x=>({...x,peer:peerIp(c,x.peer,x.peerIface)??x.peer}));const lid=localLdpId(c);
   return ok(ns.map((x,i)=>[`    Peer LDP Ident: ${x.routerId??x.peer}:0; Local LDP Ident ${lid}:0`,(()=>{const pa=x.routerId??x.peer;const n2=(q:string)=>q.split('.').reduce((p,o)=>p*256+ +o,0);const localActive=n2(lid)>n2(pa); /* A042 (RFC 5036 §2.5.4): the higher transport address is active and connects to the other's TCP 646 */
     return localActive?`        TCP connection: ${pa}.646 - ${lid}.${11000+i}`:`        TCP connection: ${pa}.${11000+i} - ${lid}.646`;})(),`        State: ${x.state==='up'||x.state==='Oper'?'Oper':x.state}; Msgs sent/rcvd: ${40+i}/${41+i}; Downstream`,`        Up time: 00:0${1+i}:12`,`        LDP discovery sources:`,`          ${A.ports(c.d).includes(x.iface)?A.longIf(c.d,x.iface):x.iface}, Src IP addr: ${x.peer}`].join('\n')).join('\n'));})
  .add('show mpls forwarding-table',(c:Any)=>{const l=((rt(c,'lfib')??[]) as {inLabel:number;outLabel:number|'pop'|'untagged';prefix:string;len?:number;iface?:string;nextHop?:string;vrf?:string}[]).map(x=>({...x,prefix:x.prefix.startsWith('vrf:')?'IPv4 VRF[V]':x.len!==undefined&&!x.prefix.includes('/')?`${x.prefix}/${x.len}${x.vrf?'[V]':''}`:x.prefix,outLabel:x.prefix.startsWith('vrf:')?'untagged' as const:String(x.outLabel)==='aggregate'||(x.vrf&&!x.nextHop&&!x.iface&&x.outLabel!=='pop')?'aggregate' as never:x.outLabel,
    /* v49 A395: per-prefix VPN labels — a connected VRF prefix shows `Aggregate` (no interface); a CE-learned one `No Label` + the CE-facing interface and next hop; the per-VRF aggregate label keeps `aggregate/<VRF>` */
    iface:x.prefix.startsWith('vrf:')?`aggregate/${x.vrf??x.prefix.slice(4)}`:x.iface??'',nextHop:x.nextHop??''}));
   return ok(['Local      Outgoing   Prefix           Bytes Label   Outgoing   Next Hop','Label      Label      or Tunnel Id     Switched      interface',...l.map(x=>`${String(x.inLabel).padEnd(11)}${(x.outLabel==='pop'?'Pop Label':x.outLabel==='untagged'?'No Label':String(x.outLabel)==='aggregate'?'Aggregate':String(x.outLabel)).padEnd(11)}${x.prefix.padEnd(17)}0             ${shortIf(A.ports(c.d).includes(x.iface)?A.cliName(c.d,x.iface):x.iface).padEnd(11)}${x.nextHop}`)].join('\n'));})
  .add('show ip cef vrf <WORD> <A.B.C.D>',(c:Any,a:string[])=>cef(c,a[0],a[1])).add('show ip cef vrf <WORD> <A.B.C.D> <MASK>',(c:Any,a:string[])=>cef(c,a[0],a[1],a[2])).add('show ip cef vrf <WORD> <CIDR>',(c:Any,a:string[])=>{const [p,l]=a[1].split('/');return cef(c,a[0],p,A.len2mask(+l));}).add('show ip cef vrf <WORD>',(c:Any,a:string[])=>cef(c,a[0]))
  .add('show mpls interfaces',(c:Any)=>{const n=A.extOf(c.d);return ok(['Interface              IP            Tunnel   BGP Static Operational',...Object.entries(n.ifaces??{}).filter(([,o]:[string,Any])=>o?.mpls).map(([p])=>`${A.longIf(c.d,p).padEnd(23)}Yes (ldp)     No       No  No     Yes`)].join('\n'));})
  .add('show bgp vpnv4 unicast all',(c:Any)=>vpn(c)).add('show ip bgp vpnv4 all',(c:Any)=>vpn(c));
 const cef=(c:Any,v:string,ip?:string,mask?:string)=>{if(!A.extOf(c.d).vrfs?.[v])return ok(`% IP routing table ${v} does not exist`);const rs=((rt(c,'vrfRoutes',v)??[]) as {code:string;prefix:string;mask:string;nextHop?:string;iface?:string}[]);const lf=((rt(c,'lfib')??[]) as Any[]);const vp=((rt(c,'vpnv4Table')??[]) as Any[]);
  const n2=(x:string)=>x.split('.').reduce((p,o)=>p*256+ +o,0);const m2l=(m:string)=>A.mask2len(m);
  const pick=ip?rs.filter(r=>mask?r.prefix===A.netOf(ip,mask)&&r.mask===mask:((n2(ip)&(m2l(r.mask)?(~0<<(32-m2l(r.mask)))>>>0:0))>>>0)===n2(r.prefix)).sort((a,b)=>m2l(b.mask)-m2l(a.mask)).slice(0,1):rs;
  if(ip&&!pick.length)return ok(`0.0.0.0/0\n  no route`);
  const line=(r:Any)=>{const pfx=`${r.prefix}/${m2l(r.mask)}`;if(r.code==='C')return [`${pfx}`,`  attached to ${r.iface?A.longIf(c.d,r.iface):''}`];if(r.code==='L')return [`${pfx}`,`  receive for ${r.iface?A.longIf(c.d,r.iface):''}`];
   const vr=vp.find((x:Any)=>x.prefix===r.prefix&&x.len===m2l(r.mask)&&!x.local);const lsp=lf.find((x:Any)=>`${x.prefix}`.startsWith(`${r.nextHop}/`));
   return [`${pfx}`,`  nexthop ${lsp?.nextHop??r.nextHop} ${lsp?.iface?A.longIf(c.d,lsp.iface):r.iface?A.longIf(c.d,r.iface):''}${vr?` label ${lsp&&lsp.outLabel!=='pop'?`${lsp.outLabel}-`:''}${vr.label}`:''}`];};
  return ok(ip?pick.flatMap(line).join('\n'):['Prefix               Next Hop             Interface',...pick.map(r=>`${`${r.prefix}/${m2l(r.mask)}`.padEnd(21)}${(r.code==='C'?'attached':r.code==='L'?'receive':r.nextHop??'').padEnd(21)}${r.iface?A.longIf(c.d,r.iface):''}`)].join('\n'));};
 const vpn=(c:Any)=>{const bg=A.extOf(c.d).bgp;if(!bg)return ok('% BGP not active');const t=(rt(c,'vpnv4Table')??[]) as {rd:string;prefix:string;len:number;nextHop:string;label:number;vrfsImported:string[]}[];const byRd=new Map<string,typeof t>();for(const r of t)byRd.set(r.rd,[...(byRd.get(r.rd)??[]),r]);
  return ok([`BGP table version is ${t.length+1}, local router ID is ${bg.routerId??'0.0.0.0'}`,'Status codes: s suppressed, d damped, h history, * valid, > best, i - internal,','Origin codes: i - IGP, e - EGP, ? - incomplete','','     Network          Next Hop            Metric LocPrf Weight Path',...[...byRd].flatMap(([rd,rs])=>{const v=vrfList(c).find(([,x])=>x.rd===rd)?.[0];return [`Route Distinguisher: ${rd}${v?` (default for vrf ${v})`:''}`,...rs.map(r=>` *> ${`${r.prefix}/${r.len}`.padEnd(17)}${r.nextHop.padEnd(20)}     0         ${r.nextHop==='0.0.0.0'?'32768':'    0'} ?`)];})].join('\n'));};
}

/** running-config: vrf definitions before the interfaces, membership first in each interface, ip route vrf, router ospf N vrf,
    BGP vpnv4 / ipv4 vrf address families, MPLS globals */
export function deepVrfInject(A:DeepApi,d:Any,L:string[],f:string){const n=A.extOf(d);const vr=(n.vrfs??{}) as Record<string,Any>;
 const put=(hdr:string,line:string,first=true)=>{const i=L.indexOf(hdr);if(i<0)return;let j=i+1;if(first){while(j<L.length&&/^\s+description /.test(L[j]))j++;}else while(j<L.length&&L[j].startsWith(' '))j++;L.splice(j,0,line);};
 const ip=f==='ios'?' ':f==='nxos'?'  ':'   ';
 for(const nm of Object.keys(vr)){for(const hdrRe of [new RegExp(`^vrf definition ${nm}$`),new RegExp(`^vrf instance ${nm}$`),new RegExp(`^vrf context ${nm}$`)]){const i=L.findIndex(l=>hdrRe.test(l));if(i<0)continue;let j=i+1;while(j<L.length&&/^\s/.test(L[j]))j++;if(L[j]==='!')j++;L.splice(i,j-i);}}
 const blk:string[]=[];for(const [nm,v0] of Object.entries(vr)){const v={...v0,rtImport:v0.rtImport??[],rtExport:v0.rtExport??[]};
  if(f==='ios'&&v.legacy)blk.push(`ip vrf ${nm}`,...(v.rd?[` rd ${v.rd}`]:[]),...v.rtExport.map((x:string)=>` route-target export ${x}`),...v.rtImport.map((x:string)=>` route-target import ${x}`),'!');
  else if(f==='ios')blk.push(`vrf definition ${nm}`,...(v.description?[` description ${v.description}`]:[]),...(v.rd?[` rd ${v.rd}`]:[]),' !',' address-family ipv4',...v.rtExport.map((x:string)=>`  route-target export ${x}`),...v.rtImport.map((x:string)=>`  route-target import ${x}`),' exit-address-family','!');
  else if(f==='nxos')blk.push(`vrf context ${nm}`,...(v.rd?[`  rd ${v.rd}`]:[]),...(v.rtExport.length||v.rtImport.length?['  address-family ipv4 unicast',...v.rtExport.map((x:string)=>`    route-target export ${x}`),...v.rtImport.map((x:string)=>`    route-target import ${x}`)]:[]),'');
  else blk.push(`vrf instance ${nm}`,...(v.description?[`   description ${v.description}`]:[]),'!');}
 if(blk.length){const i=L.findIndex(l=>/^interface /.test(l));L.splice(i<0?L.length-1:i,0,...blk);}
 const vl=(nm:string)=>f==='ios'?(vr[nm]?.legacy?` ip vrf forwarding ${nm}`:` vrf forwarding ${nm}`):f==='nxos'?`  vrf member ${nm}`:`   vrf ${nm}`;
 for(const [p,o] of Object.entries(n.ifaces??{}) as [string,Any][]){if(!A.ports(d).includes(p))continue;const hdr=`interface ${A.longIf(d,p)}`;if(o?.vrf)put(hdr,vl(o.vrf));if(o?.mpls)put(hdr,`${ip}mpls ip`,false);}
 for(const [k,o] of Object.entries(n.svis??{}) as [string,Any][])if(o?.vrf)put(`interface ${f==='nxos'?'Vlan':'Vlan'}${k}`,vl(o.vrf));
 for(const [k,o] of Object.entries(n.loopbacks??{}) as [string,Any][])if(o?.vrf)put(`interface ${f==='nxos'?'loopback':'Loopback'}${k}`,vl(o.vrf));
 const vrts=((n.routes??[]) as Any[]).filter(r=>r.vrf);if(vrts.length){const i=L.findIndex(l=>/^ip route |^ip http|^line |^end$/.test(l));L.splice(i<0?L.length:i,0,...vrts.map(r=>f==='ios'?`ip route vrf ${r.vrf} ${r.prefix} ${r.mask} ${r.nextHop}${r.ad?` ${r.ad}`:''}`:`ip route vrf ${r.vrf} ${r.prefix}/${A.mask2len(r.mask)} ${r.nextHop}${r.ad?` ${r.ad}`:''}`));}
 const ov=Object.entries(n.ospfVrfs??{}) as [string,Any][];if(ov.length){const i=L.findIndex(l=>/^router bgp |^ip route |^line |^end$/.test(l));L.splice(i<0?L.length:i,0,...ov.flatMap(([v,o])=>[`router ospf ${o.pid} vrf ${v}`,...(o.routerId?[` router-id ${o.routerId}`]:[]),...(o.redistribute??[]).map((r:Any)=>` redistribute ${r.from}${r.id?` ${r.id}`:''}${f==='ios'?'':''}`),...(o.passive??[]).map((p:string)=>` passive-interface ${A.ports(d).includes(p)?A.longIf(d,p):p}`),...o.networks.map((x:Any)=>` network ${x.net} ${x.wildcard} area ${x.area}`),'!']));}
 if(n.ldp){const g:string[]=[];if(f==='ios'){g.push('mpls label protocol ldp');if(n.mplsLabelPerVrf)g.push('mpls label mode all-vrfs protocol all-afs per-vrf');if(n.ldp.routerId)g.push(`mpls ldp router-id ${n.ldp.routerId}${n.ldp.force?' force':''}`);}else if(f==='eos'){if(n.mplsGlobal)g.push('mpls ip');g.push('mpls ldp',...(n.ldp.routerId?[`   router-id interface ${n.ldp.routerId}`]:[]),...(n.ldp.enabled?['   no shutdown']:[]),'!');}else{g.push('mpls ldp configuration',...(n.ldp.routerId?[`  router-id ${n.ldp.routerId}`]:[]),'');}
  const i=L.findIndex(l=>/^interface /.test(l));L.splice(i<0?L.length-1:i,0,...g);}
 const bg=n.bgp;if(!bg)return;const bi=L.findIndex(l=>/^router bgp /.test(l));if(bi<0)return;let end=bi+1;while(end<L.length&&L[end]!=='!'&&/^ /.test(L[end]))end++;const add:string[]=[];
 if(bg.vpnv4?.neighbors?.length){if(f==='ios')add.push(' !',' address-family vpnv4',...bg.vpnv4.neighbors.flatMap((x:string)=>[`  neighbor ${x} activate`,`  neighbor ${x} send-community extended`]),' exit-address-family');else if(f==='eos')add.push('   !','   address-family vpn-ipv4',...bg.vpnv4.neighbors.map((x:string)=>`      neighbor ${x} activate`));else add.push('  address-family vpnv4 unicast');}
 const bvr={...(f==='eos'?Object.fromEntries(Object.entries(vr).filter(([,v])=>v.rd||(v.rtImport??[]).length||(v.rtExport??[]).length).map(([k])=>[k,{neighbors:[],networks:[]}])):{}),...(bg.vrfs??{})};
 for(const [v,x0] of Object.entries(bvr) as [string,Any][]){const x={...x0,neighbors:x0.neighbors??[],networks:x0.networks??[]};const red=(x.redistribute??[]).map((r:string)=>r==='ospf'?`redistribute ospf ${n.ospfVrfs?.[v]?.pid??1}${f==='ios'?' match internal external 1 external 2':''}`:`redistribute ${r}`);
  if(f==='ios')add.push(' !',` address-family ipv4 vrf ${v}`,...red.map((r:string)=>`  ${r}`),...x.neighbors.flatMap((y:Any)=>[`  neighbor ${y.ip} remote-as ${y.remoteAs}`,`  neighbor ${y.ip} activate`]),...x.networks.map((y:Any)=>`  network ${y.prefix} mask ${y.mask}`),' exit-address-family');
  else if(f==='eos')add.push('   !',`   vrf ${v}`,...(vr[v]?.rd?[`      rd ${vr[v].rd}`]:[]),...(vr[v]?.rtImport??[]).map((r:string)=>`      route-target import vpn-ipv4 ${r}`),...(vr[v]?.rtExport??[]).map((r:string)=>`      route-target export vpn-ipv4 ${r}`),...(x.neighbors??[]).map((y:Any)=>`      neighbor ${y.ip} remote-as ${y.remoteAs}`),...(x.networks??[]).map((y:Any)=>`      network ${y.prefix}/${A.mask2len(y.mask)}`),...red.map((r:string)=>`      ${r}`));
  else add.push(`  vrf ${v}`,...x.neighbors.flatMap((y:Any)=>[`    neighbor ${y.ip}`,`      remote-as ${y.remoteAs}`,'      address-family ipv4 unicast']),...(x.networks.length||red.length?['    address-family ipv4 unicast',...x.networks.map((y:Any)=>`      network ${y.prefix}/${A.mask2len(y.mask)}`),...red.map((r:string)=>`      ${r}`)]:[]));}
 L.splice(end,0,...add);}
