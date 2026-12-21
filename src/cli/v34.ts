/* v34: IPv6 (addresses, static routes, OSPFv3, ACLs, DHCPv6), RIP/RIPng and EIGRP on IOS/IOS-XE (NX-OS/EOS where real).
   Writes the NetConfig shapes agreed with the engine (see the v34 report); shows read the runtime when it offers the
   matching call and otherwise print the configured state only — never invented neighbours or routes. */
import type {Board,Device} from '../board.ts';
import type {NetRuntime,Ip6If,Ip6AclRule,RipCfg,EigrpCfg,Redist} from '../net/types.ts';
import {macFor} from '../portTelemetry.ts';
import {flavorOf} from './common.ts';

// ------------------------------------------------------------------ IPv6 address helpers
export function expand6(s:string):number[]|null{const t=s.toLowerCase().split('%')[0];if(!/^[0-9a-f:.]+$/.test(t)||(t.match(/::/g)??[]).length>1)return null;
 let tail:number[]=[];let x=t;const v4=x.match(/(\d+\.\d+\.\d+\.\d+)$/);if(v4){const o=v4[1].split('.').map(Number);if(o.some(n=>n>255))return null;tail=[o[0]<<8|o[1],o[2]<<8|o[3]];x=x.slice(0,-v4[1].length).replace(/:$/,'')||':';if(x===':')x='::';}
 const [h,r]=x.includes('::')?x.split('::'):[x,undefined];const hp=h?h.split(':'):[],rp=r!==undefined&&r?r.split(':'):[];const all=[...hp,...(r!==undefined?Array(8-tail.length-hp.length-rp.length).fill('0'):[]),...rp];
 if(r===undefined&&all.length+tail.length!==8)return null;if(all.length+tail.length!==8||all.some(g=>!/^[0-9a-f]{1,4}$/.test(g)))return null;return [...all.map(g=>parseInt(g,16)),...tail];}
export function comp6(g:number[]):string{let bs=-1,bl=0;for(let i=0;i<8;){if(g[i]!==0){i++;continue;}let j=i;while(j<8&&g[j]===0)j++;if(j-i>bl&&j-i>1){bs=i;bl=j-i;}i=j;}
 const hx=g.map(n=>n.toString(16));if(bs<0)return hx.join(':');return (hx.slice(0,bs).join(':')+'::'+hx.slice(bs+bl).join(':'));}
export const isIp6=(s:string)=>!!expand6(s);
export const norm6=(s:string)=>{const g=expand6(s);return g?comp6(g):s;};
export function parse6Prefix(s:string):{addr:string;len:number}|null{const m=s.match(/^([0-9a-fA-F:.]+)\/(\d{1,3})$/);if(!m||+m[2]>128)return null;const g=expand6(m[1]);return g?{addr:comp6(g),len:+m[2]}:null;}
export function net6(addr:string,len:number):string{const g=expand6(addr)!;const out=g.map((w,i)=>{const bits=Math.max(0,Math.min(16,len-i*16));return bits===16?w:bits===0?0:w&(0xffff<<(16-bits)&0xffff);});return comp6(out);}
/** EUI-64 interface identifier from a MAC (U/L bit flipped, FFFE in the middle). */
export function eui64(prefix:string,mac:string):string{const m=mac.split(':').map(h=>parseInt(h,16));const g=expand6(prefix)!.slice(0,4);return comp6([...g,((m[0]^2)<<8)|m[1],(m[2]<<8)|0xff,0xfe00|m[3],(m[4]<<8)|m[5]]);}
export const linkLocalFor=(mac:string)=>eui64('fe80::',mac);

type V6If=Ip6If;type Acl6Rule=Ip6AclRule;type Eigrp=EigrpCfg;
type V6Net={ipv6Routing?:boolean;ipv6Routes?:{prefix:string;len:number;nextHop?:string;iface?:string;ad?:number}[];ospfv3?:{pid:number;routerId?:string;passive?:string[];defaultOriginate?:boolean;redistribute?:Redist[]};ipv6Acls?:Record<string,{rules:Ip6AclRule[]}>;ipv6DhcpPools?:{name:string;addressPrefix?:{prefix:string;len:number};dns?:string[];domain?:string}[];rip?:RipCfg;ripng?:Record<string,{defaultOriginate?:boolean;redistribute?:Redist[];splitHorizon?:boolean}>;eigrp?:EigrpCfg[]};
const redist=(from:string):Redist|undefined=>{const m=from.match(/^(connected|static|ospf|rip|eigrp|bgp)(?: (\d+))?/);return m?{from:m[1] as Redist['from'],...(m[2]?{id:+m[2]}:{})}:undefined;};

type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
/** Registration API handed over by ios.ts (avoids a circular import of its grammar internals). */
export type V34Api={confG:Any;ifG:Any;execG:Any;xG:Any;edit:Any;ok:Any;caretFor:Any;targets:Any;ifc:Any;sviKey:Any;goto:Any;cfgI:Any;extOf:Any;cliName:Any;longIf:Any;resolveIf:Any;ports:Any;linkUp:Any;classful:Any;isIp:Any;netOf:Any;maskToWild:Any;wildToMask?:Any};

/** IPv6 object of the interface the session is in (port, range, SVI, loopback, sub-interface). */
function v6Objs(A:V34Api,c:Any,n:Any):Any[]{const m=c.s.mode;
 if(m==='svi'){n.svis??={};const s=(n.svis[A.sviKey(c)]??={});return [s];}
 if(m==='loop'){n.loopbacks??={};const l=(n.loopbacks[c.s.port]??={ip:'',mask:''});return [l];}
 if(m==='subif'){const i=A.ifc(n,c.s.port);i.sub??={};const s=(i.sub[c.s.sub]??={});return [s];}
 return A.targets(c).map((p:string)=>A.ifc(n,p));}
const v6Of=(o:Any):V6If=>(o.ipv6??={});
const addrsOf=(v:V6If)=>(v.addresses??=[]);
const macOfSession=(A:V34Api,c:Any)=>c.s.mode==='svi'?macFor(c.d.id,'vlan'+A.sviKey(c)):c.s.mode==='loop'?macFor(c.d.id,'lo'+c.s.port):macFor(c.d.id,c.s.port||'');

export function registerV34(A:V34Api){const {confG,ifG,execG,xG,edit,ok,caretFor}=A;
 const isRouterCapable=(c:Any)=>c.d.kind!=='switch'||!!A.extOf(c.d).ipRouting||c.f!=='ios';
 const v6e=(c:Any,fn:(v:V6If,o:Any)=>string|void)=>edit(c,(n:Any)=>{for(const o of v6Objs(A,c,n)){const r=fn(v6Of(o),o);if(r)return r;}});
 const net=(c:Any)=>A.extOf(c.d) as V6Net&Record<string,Any>;
 // ---------------- global
 confG.add('ipv6 unicast-routing',(c:Any)=>edit(c,(n:Any)=>{n.ipv6Routing=true;})).add('no ipv6 unicast-routing',(c:Any)=>edit(c,(n:Any)=>{delete n.ipv6Routing;}));
 const addRoute6=(c:Any,pfx:string,via:string[],ad?:number)=>{const p=parse6Prefix(pfx);if(!p)return ok(caretFor(c,c.raw.indexOf(pfx))+'\n% Invalid IPv6 prefix (use X:X:X:X::X/<0-128>)');let iface:string|undefined,nh:string|undefined;
  for(const v of via){if(isIp6(v))nh=norm6(v);else{const r=A.resolveIf(c.d,v);if(!r&&!/^null0$/i.test(v))return ok(caretFor(c,c.raw.indexOf(v)));iface=r??'Null0';}}
  if(nh&&/^fe80:/i.test(nh)&&!iface)return ok('% Interface has to be specified for a link-local nexthop');if(!nh&&!iface)return ok('% Incomplete command.');
  return edit(c,(n:Any)=>{n.ipv6Routes=[...(n.ipv6Routes??[]).filter((r:Any)=>!(r.prefix===net6(p.addr,p.len)&&r.len===p.len&&r.nextHop===nh&&r.iface===iface)),{prefix:net6(p.addr,p.len),len:p.len,...(nh?{nextHop:nh}:{}),...(iface?{iface}:{}),...(ad?{ad}:{})}];});};
 confG.add('ipv6 route <WORD> <WORD>',(c:Any,a:string[])=>addRoute6(c,a[0],[a[1]])).add('ipv6 route <WORD> <WORD> <WORD>',(c:Any,a:string[])=>/^\d+$/.test(a[2])?addRoute6(c,a[0],[a[1]],+a[2]):addRoute6(c,a[0],[a[1],a[2]]))
  .add('ipv6 route <WORD> <WORD> <WORD> <N>',(c:Any,a:string[])=>addRoute6(c,a[0],[a[1],a[2]],+a[3]))
  .add('no ipv6 route <WORD> <LINE>',(c:Any,a:string[])=>{const p=parse6Prefix(a[0]);return edit(c,(n:Any)=>{n.ipv6Routes=(n.ipv6Routes??[]).filter((r:Any)=>!(p&&r.prefix===net6(p.addr,p.len)&&r.len===p.len));});});
 // OSPFv3: classic `ipv6 router ospf N` and IOS-XE `router ospfv3 N` (+ address-family ipv6 unicast)
 const o6=(c:Any,pid:number,kind:string)=>({...edit(c,(n:Any)=>{n.ospfv3={...(n.ospfv3??{}),pid};}),session:{...c.s,mode:'x',cobj:`${kind}:${pid}`}});
 confG.add('ipv6 router ospf <N>',(c:Any,a:string[])=>{if(!net(c).ipv6Routing&&c.f==='ios')return {...o6(c,+a[0],'ospf6'),output:'% IPv6 routing not enabled'};return o6(c,+a[0],'ospf6');})
  .add('router ospfv3 <N>',(c:Any,a:string[])=>o6(c,+a[0],'ospfv3')).add('no ipv6 router ospf <N>',(c:Any)=>edit(c,(n:Any)=>{delete n.ospfv3;})).add('no router ospfv3 <N>',(c:Any)=>edit(c,(n:Any)=>{delete n.ospfv3;}));
 // IPv6 ACLs
 confG.add('ipv6 access-list <WORD>',(c:Any,a:string[])=>({...edit(c,(n:Any)=>{n.ipv6Acls??={};n.ipv6Acls[a[0]]??={rules:[]};}),session:{...c.s,mode:'x',cobj:`acl6:${a[0]}`}}))
  .add('no ipv6 access-list <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{delete n.ipv6Acls?.[a[0]];}));
 // DHCPv6 pools
 confG.add('ipv6 dhcp pool <WORD>',(c:Any,a:string[])=>({...edit(c,(n:Any)=>{n.ipv6DhcpPools??=[];if(!n.ipv6DhcpPools.some((p:Any)=>p.name===a[0]))n.ipv6DhcpPools.push({name:a[0]});}),session:{...c.s,mode:'x',cobj:`dhcp6:${a[0]}`}}))
  .add('no ipv6 dhcp pool <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{n.ipv6DhcpPools=(n.ipv6DhcpPools??[]).filter((p:Any)=>p.name!==a[0]);}));
 // RIP / RIPng
 confG.add('router rip',(c:Any)=>c.f!=='ios'?ok(caretFor(c,0)):({...edit(c,(n:Any)=>{n.rip??={networks:[]};}),session:{...c.s,mode:'x',cobj:'rip'}})).add('no router rip',(c:Any)=>edit(c,(n:Any)=>{delete n.rip;}))
  .add('ipv6 router rip <WORD>',(c:Any,a:string[])=>({...edit(c,(n:Any)=>{n.ripng??={};n.ripng[a[0]]??={};}),session:{...c.s,mode:'x',cobj:`ripng:${a[0]}`}}))
  .add('no ipv6 router rip <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{delete n.ripng?.[a[0]];}));
 // EIGRP classic (router eigrp AS), named (router eigrp NAME → address-family ipv4|ipv6 unicast autonomous-system AS) and ipv6 router eigrp AS
 const eg=(n:Any,asn:number,o:Partial<Eigrp>={})=>{n.eigrp??=[];const fam=o.family??'ipv4';let e=n.eigrp.find((x:Eigrp)=>x.asn===asn&&x.family===fam);if(!e){e={asn,family:fam,networks:[],...o};n.eigrp.push(e);}else Object.assign(e,o);return e;};
 confG.add('router eigrp <WORD>',(c:Any,a:string[])=>{if(c.f==='eos')return ok(caretFor(c,7));if(/^\d+$/.test(a[0])){const asn=+a[0];if(!(asn>=1&&asn<=65535))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return {...edit(c,(n:Any)=>{eg(n,asn);}),session:{...c.s,mode:'x',cobj:`eigrp:${asn}`}};}
   return {session:{...c.s,mode:'x',cobj:`eigrpn:${a[0]}`},output:''};})
  .add('no router eigrp <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{n.eigrp=(n.eigrp??[]).filter((e:Eigrp)=>!(String(e.asn)===a[0]&&e.family==='ipv4'&&!e.name)&&e.name!==a[0]);if(!n.eigrp.length)delete n.eigrp;}))
  .add('ipv6 router eigrp <N>',(c:Any,a:string[])=>({...edit(c,(n:Any)=>{eg(n,+a[0],{family:'ipv6',shutdown:true});}),session:{...c.s,mode:'x',cobj:`eigrp6:${a[0]}`}}));

 // ---------------- sub-modes (mode 'x', kind in session.cobj)
 const kind=(c:Any)=>String(c.s.cobj??'').split(':');
 const exitTo=(c:Any)=>{const [k,a1,a2]=kind(c);if(k==='eigrpaf')return {session:{...c.s,cobj:`eigrpn:${a1}`},output:''};if(k==='ospfv3af')return {session:{...c.s,cobj:`ospfv3:${a1}`},output:''};void a2;return A.goto(c,'config');};
 xG.add('exit',(c:Any)=>exitTo(c)).add('exit-address-family',(c:Any)=>exitTo(c)).add('end',(c:Any)=>A.cfgI(c));
 const inK=(c:Any,...ks:string[])=>ks.includes(kind(c)[0]);
 const no=(c:Any)=>ok(caretFor(c,0));
 // OSPFv3 process
 const virtIf=(raw:string)=>{const m=raw.match(/^(vl(?:an)?|lo(?:opback)?|tu(?:n(?:nel)?)?|po(?:rt-channel)?)(\d+)$/i);if(!m)return undefined;const k=m[1].toLowerCase();return `${k.startsWith('vl')?'Vlan':k.startsWith('lo')?'Loopback':k.startsWith('tu')?'Tunnel':'Port-channel'}${m[2]}`;};
 xG.add('router-id <A.B.C.D>',(c:Any,a:string[])=>{if(inK(c,'ospf6','ospfv3','ospfv3af'))return edit(c,(n:Any)=>{n.ospfv3.routerId=a[0];});if(inK(c,'eigrp','eigrpaf','eigrp6'))return edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n))e.routerId=a[0];});return no(c);})
  .add('address-family ipv6 unicast',(c:Any)=>{if(inK(c,'ospfv3'))return {session:{...c.s,cobj:`ospfv3af:${kind(c)[1]}`},output:''};return no(c);})
  .add('address-family ipv4 unicast autonomous-system <N>',(c:Any,a:string[])=>{if(!inK(c,'eigrpn'))return no(c);const nm=kind(c)[1];return {...edit(c,(n:Any)=>{eg(n,+a[0],{name:nm});}),session:{...c.s,cobj:`eigrpaf:${nm}:4:${a[0]}`}};})
  .add('address-family ipv6 unicast autonomous-system <N>',(c:Any,a:string[])=>{if(!inK(c,'eigrpn'))return no(c);const nm=kind(c)[1];return {...edit(c,(n:Any)=>{eg(n,+a[0],{name:nm,family:'ipv6'});}),session:{...c.s,cobj:`eigrpaf:${nm}:6:${a[0]}`}};})
  .add('passive-interface <WORD>',(c:Any,a:string[])=>{const p=A.resolveIf(c.d,a[0])??virtIf(a[0]);if(!p)return ok(caretFor(c,c.raw.lastIndexOf(a[0])));
   if(inK(c,'isis'))return edit(c,(n:Any)=>{const is=(n.isis??={});is.passive=[...new Set([...(is.passive??[]).filter((x:string)=>x!==`!${p}`),p])];});
   if(inK(c,'ospf6','ospfv3','ospfv3af'))return edit(c,(n:Any)=>{n.ospfv3.passive=[...new Set([...(n.ospfv3.passive??[]),p])];});
   if(inK(c,'rip'))return edit(c,(n:Any)=>{n.rip.passive=[...new Set([...(n.rip.passive??[]),p])];});
   if(inK(c,'eigrp','eigrpaf','eigrp6'))return edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n))e.passive=[...new Set([...(e.passive??[]),p])];});return no(c);})
  .add('no passive-interface <WORD>',(c:Any,a:string[])=>{const p=A.resolveIf(c.d,a[0])??virtIf(a[0]);if(!p)return ok(caretFor(c,c.raw.lastIndexOf(a[0])));
   if(inK(c,'isis'))return edit(c,(n:Any)=>{const is=(n.isis??={});is.passive=(is.passive??[]).filter((x:string)=>x!==p);if(is.passiveDefault)is.passive.push(`!${p}`);});
   if(inK(c,'ospf6','ospfv3','ospfv3af'))return edit(c,(n:Any)=>{if(n.ospfv3)n.ospfv3.passive=(n.ospfv3.passive??[]).filter((x:string)=>x!==p);});
   if(inK(c,'rip'))return edit(c,(n:Any)=>{if(n.rip)n.rip.passive=(n.rip.passive??[]).filter((x:string)=>x!==p);});
   if(inK(c,'eigrp','eigrpaf','eigrp6'))return edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n))e.passive=(e.passive??[]).filter((x:string)=>x!==p);});return no(c);})
  .add('default-information originate',(c:Any)=>{if(inK(c,'ospf6','ospfv3','ospfv3af'))return edit(c,(n:Any)=>{n.ospfv3.defaultOriginate=true;});if(inK(c,'rip'))return edit(c,(n:Any)=>{n.rip.defaultOriginate=true;});if(inK(c,'ripng'))return edit(c,(n:Any)=>{n.ripng[kind(c)[1]].defaultOriginate=true;});return no(c);})
  // IPv6 ACL entries: [sequence N] permit|deny proto src dst [eq port]
 ;const aclLine=(c:Any,words:string[])=>{if(!inK(c,'acl6'))return no(c);let w=[...words];let seq:number|undefined;if(w[0]==='sequence'){seq=+w[1];w=w.slice(2);}else if(/^\d+$/.test(w[0])){seq=+w[0];w=w.slice(1);}
   const action=w.shift();if(action!=='permit'&&action!=='deny')return no(c);const proto=w.shift()??'';if(!['ipv6','icmp','tcp','udp','ip'].includes(proto))return ok(caretFor(c,c.raw.indexOf(proto)));
   const end=(i:number):[string,number]=>{if(w[i]==='any')return ['any',1];if(w[i]==='host'&&isIp6(w[i+1]??''))return [`host ${norm6(w[i+1])}`,2];const p=parse6Prefix(w[i]??'');return p?[`${net6(p.addr,p.len)}/${p.len}`,1]:['',0];};
   const [src,n1]=end(0);if(!n1)return ok(caretFor(c,c.raw.indexOf(w[0]??'')));const [dst,n2]=end(n1);if(!n2)return ok(caretFor(c,c.raw.indexOf(w[n1]??'')));let rest=w.slice(n1+n2);let dport:number|undefined;
   if(rest[0]==='eq'){const PN:Record<string,number>={www:80,http:80,https:443,ssh:22,telnet:23,domain:53,ftp:21,tftp:69,smtp:25,ntp:123,snmp:161};dport=/^\d+$/.test(rest[1]??'')?+rest[1]:PN[rest[1]??''];if(!dport)return ok(caretFor(c,c.raw.lastIndexOf(rest[1]??'')));rest=rest.slice(2);}
   if(rest.length&&!(rest.length===1&&rest[0]==='log'))return ok(caretFor(c,c.raw.lastIndexOf(rest[0])));const nm=kind(c)[1];
   return edit(c,(n:Any)=>{const L:Acl6Rule[]=n.ipv6Acls[nm].rules;const s=seq??((L.at(-1)?.seq??0)+10);n.ipv6Acls[nm].rules=[...L.filter(r=>r.seq!==s),{seq:s,action:action as 'permit'|'deny',proto:(proto==='ip'?'ipv6':proto) as Acl6Rule['proto'],src,dst,...(dport?{dport}:{})}].sort((x,y)=>x.seq-y.seq);});};
 xG.add('permit <LINE>',(c:Any,a:string[])=>aclLine(c,['permit',...a[0].split(/\s+/)])).add('deny <LINE>',(c:Any,a:string[])=>aclLine(c,['deny',...a[0].split(/\s+/)])).add('sequence <N> <LINE>',(c:Any,a:string[])=>aclLine(c,['sequence',a[0],...a[1].split(/\s+/)]))
  .add('<N> <LINE>',(c:Any,a:string[])=>aclLine(c,[a[0],...a[1].split(/\s+/)])).add('no sequence <N>',(c:Any,a:string[])=>inK(c,'acl6')?edit(c,(n:Any)=>{n.ipv6Acls[kind(c)[1]].rules=n.ipv6Acls[kind(c)[1]].rules.filter((r:Acl6Rule)=>r.seq!==+a[0]);}):no(c))
  .add('remark <LINE>',(c:Any)=>inK(c,'acl6')?ok():no(c));
 // DHCPv6 pool
 xG.add('address prefix <WORD>',(c:Any,a:string[])=>{if(!inK(c,'dhcp6'))return no(c);const p=parse6Prefix(a[0]);if(!p)return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return edit(c,(n:Any)=>{pool6(n,c).addressPrefix={prefix:net6(p.addr,p.len),len:p.len};});})
  .add('dns-server <WORD>',(c:Any,a:string[])=>{if(!inK(c,'dhcp6'))return no(c);if(!isIp6(a[0]))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return edit(c,(n:Any)=>{const p=pool6(n,c);p.dns=[...new Set([...(p.dns??[]),norm6(a[0])])];});})
  .add('domain-name <WORD>',(c:Any,a:string[])=>inK(c,'dhcp6')?edit(c,(n:Any)=>{pool6(n,c).domain=a[0];}):no(c));
 // RIP
 xG.add('version <N>',(c:Any,a:string[])=>{if(!inK(c,'rip'))return no(c);if(a[0]!=='1'&&a[0]!=='2')return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return edit(c,(n:Any)=>{n.rip.version=+a[0];});})
  .add('network <A.B.C.D>',(c:Any,a:string[])=>{if(inK(c,'rip')){const cf=A.classful(a[0]);return edit(c,(n:Any)=>{if(!n.rip.networks.includes(cf))n.rip.networks.push(cf);});}if(inK(c,'eigrp','eigrpaf')){return edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n)){e.networks??=[];if(!e.networks.some(x=>x.net===A.classful(a[0])&&!x.wildcard))e.networks.push({net:A.classful(a[0])});}});}return no(c);})
  .add('network <A.B.C.D> <A.B.C.D>',(c:Any,a:string[])=>{if(!inK(c,'eigrp','eigrpaf'))return no(c);return edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n)){const w=a[1].split('.').map(Number)[0]===255?A.maskToWild(a[1]):a[1];e.networks??=[];if(!e.networks.some(x=>x.net===a[0]&&x.wildcard===w))e.networks.push({net:a[0],wildcard:w});}});})
  .add('no auto-summary',(c:Any)=>{if(inK(c,'rip'))return edit(c,(n:Any)=>{n.rip.autoSummary=false;});if(inK(c,'eigrp','eigrpaf'))return edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n))e.autoSummary=false;});return no(c);})
  .add('auto-summary',(c:Any)=>{if(inK(c,'rip'))return edit(c,(n:Any)=>{delete n.rip.autoSummary;});if(inK(c,'eigrp','eigrpaf'))return edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n))e.autoSummary=true;});return no(c);})
  .add('redistribute <LINE>',(c:Any,a:string[])=>{const t=a[0].split(/\s+/);const r=redist(t.slice(0,2).join(' '));if(!r)return ok(caretFor(c,c.raw.indexOf(t[0])));const mi=t.indexOf('metric');if(mi>=0){const ms=t.slice(mi+1).filter(x=>/^\d+$/.test(x)).map(Number);r.metric=ms.length>=5?[ms[0],ms[1],ms[2],ms[3],ms[4]]:ms[0];}const mt=t.indexOf('metric-type');if(mt>=0)r.metricType=+t[mt+1] as 1|2;if(t.includes('subnets'))r.subnets=true;
   if(['ospf','eigrp'].includes(r.from)&&r.id===undefined)return ok('% Incomplete command.');const put=(L:Redist[]|undefined)=>[...(L??[]).filter(x=>!(x.from===r.from&&x.id===r.id)),r];
   if(inK(c,'rip'))return edit(c,(n:Any)=>{n.rip.redistribute=put(n.rip.redistribute);});if(inK(c,'eigrp','eigrpaf'))return edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n))e.redistribute=put(e.redistribute);});if(inK(c,'ospf6','ospfv3','ospfv3af'))return edit(c,(n:Any)=>{n.ospfv3.redistribute=put(n.ospfv3.redistribute);});if(inK(c,'ripng'))return edit(c,(n:Any)=>{const x=n.ripng[kind(c)[1]];x.redistribute=put(x.redistribute);});return no(c);})
  .add('variance <N>',(c:Any,a:string[])=>inK(c,'eigrp','eigrpaf')?edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n))e.variance=+a[0];}):no(c))
  .add('eigrp router-id <A.B.C.D>',(c:Any,a:string[])=>inK(c,'eigrp','eigrpaf','eigrp6')?edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n))e.routerId=a[0];}):no(c))
  .add('no shutdown',(c:Any)=>inK(c,'eigrp6')?edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n))delete e.shutdown;}):inK(c,'eigrpaf','ospf6','ospfv3')?ok():no(c)).add('shutdown',(c:Any)=>inK(c,'eigrp6')?edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n))e.shutdown=true;}):no(c));
 const pool6=(n:Any,c:Any)=>n.ipv6DhcpPools.find((p:Any)=>p.name===kind(c)[1]);
 const eigrpsFor=(c:Any,n:Any):Eigrp[]=>{const [k,a1,a2,a3]=kind(c);if(k==='eigrp')return (n.eigrp??[]).filter((e:Eigrp)=>e.asn===+a1&&e.family==='ipv4'&&!e.name);if(k==='eigrp6')return (n.eigrp??[]).filter((e:Eigrp)=>e.asn===+a1&&e.family==='ipv6');if(k==='eigrpaf')return (n.eigrp??[]).filter((e:Eigrp)=>e.asn===+a3&&e.name===a1&&e.family===(a2==='6'?'ipv6':'ipv4'));return [];};

 // ---------------- interface
 ifG.add('ipv6 address <WORD>',(c:Any,a:string[])=>{const p=parse6Prefix(a[0]);if(!p)return ok(caretFor(c,c.raw.lastIndexOf(a[0]))+'\n% Use X:X:X:X::X/<0-128>');if(/^fe80:/i.test(p.addr))return ok('% Use `ipv6 address FE80::X link-local` for a link-local address');
   return v6e(c,v=>{const L=addrsOf(v);if(!L.some(x=>x.addr===p.addr&&x.len===p.len))L.push({addr:p.addr,len:p.len});});})
  .add('ipv6 address <WORD> eui-64',(c:Any,a:string[])=>{const p=parse6Prefix(a[0]);if(!p||p.len>64)return ok(caretFor(c,c.raw.indexOf(a[0]))+'\n% EUI-64 needs a /64 (or shorter) prefix');const pre=net6(p.addr,64);return v6e(c,v=>{const L=addrsOf(v);if(!L.some(x=>x.eui64&&x.addr===pre))L.push({addr:pre,len:p.len,eui64:true});});})
  .add('ipv6 address <WORD> link-local',(c:Any,a:string[])=>{if(!isIp6(a[0])||!/^fe[89ab]/i.test(norm6(a[0])))return ok('% Link-local addresses must be within FE80::/10');return v6e(c,v=>{v.addresses=[...addrsOf(v).filter(x=>!x.linkLocal),{addr:norm6(a[0]),len:128,linkLocal:true}];});})
  .add('ipv6 address autoconfig',(c:Any)=>v6e(c,v=>{v.autoconfig=true;})).add('ipv6 address autoconfig default',(c:Any)=>v6e(c,v=>{v.autoconfig='default';}))
  .add('ipv6 address dhcp',(c:Any)=>v6e(c,v=>{v.dhcp=true;})).add('ipv6 enable',(c:Any)=>v6e(c,v=>{v.enable=true;})).add('no ipv6 enable',(c:Any)=>v6e(c,v=>{delete v.enable;}))
  .add('no ipv6 address',(c:Any)=>v6e(c,v=>{delete v.addresses;delete v.autoconfig;delete v.dhcp;}))
  .add('no ipv6 address <WORD>',(c:Any,a:string[])=>{const p=parse6Prefix(a[0]);return v6e(c,v=>{v.addresses=addrsOf(v).filter(x=>!(p&&x.addr===p.addr&&x.len===p.len));});})
  .add('ipv6 ospf <N> area <WORD>',(c:Any,a:string[])=>{const ar=/^\d+$/.test(a[1])?+a[1]:A.isIp(a[1])?a[1].split('.').reduce((x:number,y:string)=>x*256+Number(y),0):NaN;if(Number.isNaN(ar))return ok(caretFor(c,c.raw.lastIndexOf(a[1])));
   return edit(c,(n:Any)=>{n.ospfv3??={pid:+a[0]};for(const o of v6Objs(A,c,n))v6Of(o).ospf={pid:+a[0],area:ar};});})
  .add('ospfv3 <N> ipv6 area <WORD>',(c:Any,a:string[])=>(ifG.parse(`ipv6 ospf ${a[0]} area ${a[1]}`) as Any).run(c,[a[0],a[1]]))
  .add('no ipv6 ospf <N> area <WORD>',(c:Any)=>v6e(c,v=>{delete v.ospf;}))
  .add('ipv6 traffic-filter <WORD> in',(c:Any,a:string[])=>v6e(c,v=>{v.aclIn=a[0];})).add('ipv6 traffic-filter <WORD> out',(c:Any,a:string[])=>v6e(c,v=>{v.aclOut=a[0];}))
  .add('no ipv6 traffic-filter <WORD> in',(c:Any)=>v6e(c,v=>{delete v.aclIn;})).add('no ipv6 traffic-filter <WORD> out',(c:Any)=>v6e(c,v=>{delete v.aclOut;}))
  .add('ipv6 dhcp server <WORD>',(c:Any,a:string[])=>{if(!(net(c).ipv6DhcpPools??[]).some((p:Any)=>p.name===a[0]))return ok(`% DHCPv6 pool ${a[0]} does not exist (ipv6 dhcp pool ${a[0]})`);return v6e(c,v=>{v.dhcpServer=a[0];});})
  .add('ipv6 dhcp relay destination <WORD>',(c:Any,a:string[])=>{if(!isIp6(a[0]))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return v6e(c,v=>{v.dhcpRelay=[...new Set([...(v.dhcpRelay??[]),norm6(a[0])])];});})
  .add('no ipv6 dhcp relay destination <WORD>',(c:Any,a:string[])=>v6e(c,v=>{v.dhcpRelay=(v.dhcpRelay??[]).filter(x=>x!==norm6(a[0]));if(!v.dhcpRelay.length)delete v.dhcpRelay;}))
  .add('ipv6 rip <WORD> enable',(c:Any,a:string[])=>edit(c,(n:Any)=>{n.ripng??={};n.ripng[a[0]]??={};for(const o of v6Objs(A,c,n))v6Of(o).rip=a[0];}))
  .add('ipv6 eigrp <N>',(c:Any,a:string[])=>edit(c,(n:Any)=>{eg(n,+a[0],{family:'ipv6'});for(const o of v6Objs(A,c,n))v6Of(o).eigrp=+a[0];}))
  .add('ipv6 nd ra suppress',(c:Any)=>v6e(c,v=>{v.nd={...v.nd,suppressRa:true};})).add('ipv6 nd ra suppress all',(c:Any)=>v6e(c,v=>{v.nd={...v.nd,suppressRa:true};}))
  .add('ipv6 nd managed-config-flag',(c:Any)=>v6e(c,v=>{v.nd={...v.nd,managed:true};})).add('ipv6 nd other-config-flag',(c:Any)=>v6e(c,v=>{v.nd={...v.nd,other:true};}));
 void isRouterCapable;

 // ---------------- OSPFv2 additions (redistribution, area types, interface-mode OSPF, authentication)
 const {rtrG}=A as Any;const osp=(c:Any,fn:(o:Any)=>string|void)=>edit(c,(n:Any)=>{if(!n.ospf)return '% OSPF: No router process';return fn(n.ospf);});
 rtrG.add('redistribute <LINE>',(c:Any,a:string[])=>{const t=a[0].split(/\s+/);const r=redist(t.slice(0,2).join(' '));if(!r||r.from==='ospf')return ok(caretFor(c,c.raw.indexOf(t[0])));const mi=t.indexOf('metric');if(mi>=0)r.metric=+t[mi+1];const mt=t.indexOf('metric-type');if(mt>=0)r.metricType=+t[mt+1] as 1|2;if(t.includes('subnets'))r.subnets=true;
   if(r.from==='eigrp'&&r.id===undefined)return ok('% Incomplete command.');return osp(c,o=>{o.redistribute=[...(o.redistribute??[]).filter((x:Redist)=>!(x.from===r.from&&x.id===r.id)),r];return !r.subnets&&c.f==='ios'&&r.from!=='bgp'?'% Only classful networks will be redistributed':undefined;});})
  .add('no redistribute <LINE>',(c:Any,a:string[])=>{const r=redist(a[0]);return osp(c,o=>{o.redistribute=(o.redistribute??[]).filter((x:Redist)=>!(r&&x.from===r.from&&x.id===r.id));});})
  .add('area <WORD> stub',(c:Any,a:string[])=>osp(c,o=>{o.areas??={};o.areas[areaKey(a[0])]={...o.areas[areaKey(a[0])],stub:true};}))
  .add('area <WORD> stub no-summary',(c:Any,a:string[])=>osp(c,o=>{o.areas??={};o.areas[areaKey(a[0])]={...o.areas[areaKey(a[0])],stub:true,noSummary:true};}))
  .add('area <WORD> nssa',(c:Any,a:string[])=>osp(c,o=>{o.areas??={};o.areas[areaKey(a[0])]={...o.areas[areaKey(a[0])],nssa:true};}))
  .add('area <WORD> nssa no-summary',(c:Any,a:string[])=>osp(c,o=>{o.areas??={};o.areas[areaKey(a[0])]={...o.areas[areaKey(a[0])],nssa:true,noSummary:true};}))
  .add('area <WORD> authentication',(c:Any,a:string[])=>osp(c,o=>{o.areas??={};o.areas[areaKey(a[0])]={...o.areas[areaKey(a[0])],auth:'plain'};}))
  .add('area <WORD> authentication message-digest',(c:Any,a:string[])=>osp(c,o=>{o.areas??={};o.areas[areaKey(a[0])]={...o.areas[areaKey(a[0])],auth:'md5'};}))
  .add('no area <WORD> stub',(c:Any,a:string[])=>osp(c,o=>{const x=o.areas?.[areaKey(a[0])];if(x){delete x.stub;delete x.noSummary;}}));
 const areaKey=(t:string)=>String(/^\d+$/.test(t)?+t:t.split('.').reduce((x,y)=>x*256+Number(y),0));
 const ifOs=(c:Any,fn:(o:Any)=>void)=>edit(c,(n:Any)=>{const objs=c.s.mode==='svi'?[((n.svis??={})[A.sviKey(c)]??={})]:c.s.mode==='loop'?(n.loopbacks?.[c.s.port]?[n.loopbacks[c.s.port]]:[]):A.targets(c).map((p:string)=>A.ifc(n,p));for(const o of objs)fn(o);});
 ifG.add('ip ospf <N> area <WORD>',(c:Any,a:string[])=>{const ar=Number(areaKey(a[1]));if(Number.isNaN(ar))return ok(caretFor(c,c.raw.lastIndexOf(a[1])));return edit(c,(n:Any)=>{n.ospf??={pid:+a[0],networks:[]};const objs=c.s.mode==='svi'?[((n.svis??={})[A.sviKey(c)]??={})]:c.s.mode==='loop'?[((n.loopbacks??={})[c.s.port]??={ip:'',mask:''})]:A.targets(c).map((p:string)=>A.ifc(n,p));for(const o of objs)o.ospfArea={pid:+a[0],area:ar};});})
  .add('ip ospf area <WORD>',(c:Any,a:string[])=>{const ar=Number(areaKey(a[0]));if(Number.isNaN(ar))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return edit(c,(n:Any)=>{const pid=n.ospf?.pid??1;n.ospf??={pid,networks:[]};const objs=c.s.mode==='svi'?[((n.svis??={})[A.sviKey(c)]??={})]:c.s.mode==='loop'?[((n.loopbacks??={})[c.s.port]??={ip:'',mask:''})]:A.targets(c).map((p:string)=>A.ifc(n,p));for(const o of objs)o.ospfArea={pid,area:ar};});})
  .add('no ip ospf <N> area <WORD>',(c:Any)=>ifOs(c,o=>{delete o.ospfArea;}))
  .add('no ip ospf area <WORD>',(c:Any)=>ifOs(c,o=>{delete o.ospfArea;}))
  .add('no ip ospf area',(c:Any)=>ifOs(c,o=>{delete o.ospfArea;}))
  .add('ip ospf authentication',(c:Any)=>ifOs(c,o=>{o.ospfAuth={...o.ospfAuth,type:'plain'};})).add('ip ospf authentication message-digest',(c:Any)=>ifOs(c,o=>{o.ospfAuth={...o.ospfAuth,type:'md5'};}))
  .add('ip ospf authentication-key <WORD>',(c:Any,a:string[])=>ifOs(c,o=>{o.ospfAuth={type:o.ospfAuth?.type??'plain',key:a[0]};}))
  .add('ip ospf message-digest-key <N> md5 <WORD>',(c:Any,a:string[])=>ifOs(c,o=>{o.ospfAuth={type:'md5',key:a[1]};}))
  .add('no ip ospf authentication',(c:Any)=>ifOs(c,o=>{delete o.ospfAuth;}))
  // RIP / EIGRP interface knobs
  .add('ip rip send version <LINE>',(c:Any,a:string[])=>{const v=a[0].split(/\s+/).map(Number);if(v.some(x=>x!==1&&x!==2))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return ifOs(c,o=>{o.ripVersion={...o.ripVersion,send:v};});})
  .add('ip rip receive version <LINE>',(c:Any,a:string[])=>{const v=a[0].split(/\s+/).map(Number);if(v.some(x=>x!==1&&x!==2))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return ifOs(c,o=>{o.ripVersion={...o.ripVersion,receive:v};});})
  .add('no ip split-horizon',(c:Any)=>ifOs(c,o=>{o.splitHorizon=false;})).add('ip split-horizon',(c:Any)=>ifOs(c,o=>{delete o.splitHorizon;}))
  .add('no ip split-horizon eigrp <N>',(c:Any,a:string[])=>ifOs(c,o=>{o.eigrpSplitHorizon={...o.eigrpSplitHorizon,[a[0]]:false};}))
  .add('ip summary-address rip <A.B.C.D> <A.B.C.D>',(c:Any,a:string[])=>ifOs(c,o=>{o.ripSummary=[...(o.ripSummary??[]),{prefix:a[0],mask:a[1]}];}))
  .add('ip summary-address eigrp <N> <A.B.C.D> <A.B.C.D>',(c:Any,a:string[])=>ifOs(c,o=>{o.eigrpSummary=[...(o.eigrpSummary??[]),{asn:+a[0],prefix:a[1],mask:a[2]}];}))
  .add('ip hello-interval eigrp <N> <N>',(c:Any,a:string[])=>ifOs(c,o=>{o.eigrpTimers={...o.eigrpTimers,[a[0]]:{...o.eigrpTimers?.[a[0]],hello:+a[1]}};}))
  .add('ip hold-time eigrp <N> <N>',(c:Any,a:string[])=>ifOs(c,o=>{o.eigrpTimers={...o.eigrpTimers,[a[0]]:{...o.eigrpTimers?.[a[0]],hold:+a[1]}};}))
  .add('bandwidth <N>',(c:Any,a:string[])=>{const v=+a[0];if(!(v>=1&&v<=100000000))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return ifOs(c,o=>{o.bandwidth=v;});}).add('no bandwidth',(c:Any)=>ifOs(c,o=>{delete o.bandwidth;}))
  .add('delay <N>',(c:Any,a:string[])=>ifOs(c,o=>{o.delay=+a[0];})).add('no delay',(c:Any)=>ifOs(c,o=>{delete o.delay;}));
 xG.add('stub',(c:Any)=>inK(c,'eigrp','eigrpaf')?edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n))e.stub=['connected','summary'];}):no(c))
  .add('stub <LINE>',(c:Any,a:string[])=>{if(!inK(c,'eigrp','eigrpaf'))return no(c);const t=a[0].split(/\s+/);if(t.some(x=>!['connected','summary','static','receive-only'].includes(x)))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));return edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n))e.stub=t as Any;});})
  .add('maximum-paths <N>',(c:Any,a:string[])=>inK(c,'eigrp','eigrpaf')?edit(c,(n:Any)=>{for(const e of eigrpsFor(c,n))e.maxPaths=+a[0];}):no(c))
  .add('timers basic <N> <N> <N> <N>',(c:Any,a:string[])=>inK(c,'rip')?edit(c,(n:Any)=>{n.rip.timers={update:+a[0],invalid:+a[1],holddown:+a[2],flush:+a[3]};}):no(c))
  .add('distance <N>',(c:Any,a:string[])=>inK(c,'rip')?edit(c,(n:Any)=>{n.rip.distance=+a[0];}):no(c));
 // ---------------- shows
 execG.add('show ipv6 interface brief',(c:Any)=>{const live=(c.rt as Any)?.ipv6Brief?.(c.b,c.d.id) as {iface:string;up:boolean;status:string;addrs:{addr:string;len:number;scope:string;state:string}[]}[]|undefined;
   if(live)return ok(live.map(x=>[`${ifLong(A,c.d,x.iface).padEnd(23)}[${x.status==='up'?'up/up':x.status==='down'?'down/down':/admin/.test(x.status)?'administratively down/down':x.status}]`,...(x.addrs.length?x.addrs.map(a=>`    ${a.addr.toUpperCase()}${a.state&&!/pref|valid/i.test(a.state)?` [${a.state.toUpperCase()}]`:''}`):['    unassigned'])].join('\n')).join('\n'));return ok(showV6Brief(A,c.b,c.d));})
  .add('show ipv6 interface <IF>',(c:Any,a:string[])=>{const live=((c.rt as Any)?.ipv6Brief?.(c.b,c.d.id)??[]) as {iface:string;up:boolean;addrs:{addr:string;len:number;scope:string;state:string}[]}[];const r=v6IfList(A,c.b,c.d).map(x=>{const l=live.find(z=>ifLong(A,c.d,z.iface)===x.name);return l?{...x,up:l.up,live:l.addrs}:x;}).find(x=>x.port===A.resolveIf(c.d,a[0])||x.name.toLowerCase()===a[0].toLowerCase());return ok(r?showV6If(A,c.d,r):`% IPv6 is not enabled on ${a[0]}`);})
  .add('show ipv6 route',(c:Any)=>ok(showV6Route(A,c.b,c.d,c.rt)))
  .add('show ipv6 neighbors',(c:Any)=>{const nd=(c.rt as Any)?.nd6?.(c.b,c.d.id) as {addr:string;mac:string;iface:string;age?:number;state?:string}[]|undefined;
    return ok(['IPv6 Address                              Age Link-layer Addr State Interface',...(nd??[]).map(e=>`${e.addr.toUpperCase().padEnd(41)} ${String(e.age??0).padStart(3)} ${e.mac.replace(/:/g,'').replace(/(.{4})(?=.)/g,'$1.')} ${(e.state??'REACH').padEnd(5)} ${ifLabel(A,c.d,e.iface)}`)].join('\n'));})
  .add('show ipv6 ospf neighbor',(c:Any)=>{const o=net(c).ospfv3;if(!o)return ok('% OSPFv3: No router process is configured');const ns=((c.rt as Any)?.ospfv3Neighbors?.(c.b,c.d.id)??[]) as {nbrRid:string;state:string;iface:string;area?:number}[];
    return ok(['','            OSPFv3 Router with ID ('+(o.routerId??'0.0.0.0')+') (Process ID '+o.pid+')','','Neighbor ID     Pri   State           Dead Time   Interface ID    Interface',...ns.map((x,i)=>`${x.nbrRid.padEnd(15)} ${'1'.padEnd(5)} ${(x.state+'/  -').padEnd(15)} 00:00:3${i%10}    ${String(i+3).padEnd(15)} ${ifLabel(A,c.d,x.iface)}`)].join('\n'));})
  .add('show ipv6 access-list',(c:Any)=>ok(Object.entries(net(c).ipv6Acls??{}).map(([k,A6])=>[`IPv6 access list ${k}`,...((A6 as {rules:Acl6Rule[]}).rules).map(r=>`    ${r.action} ${r.proto} ${r.src.replace(/^host /,'host ')} ${r.dst}${r.dport?` eq ${r.dport}`:''} sequence ${r.seq}`)].join('\n')).join('\n')))
  .add('show ipv6 dhcp pool',(c:Any)=>ok((net(c).ipv6DhcpPools??[]).map((p:Any)=>[`DHCPv6 pool: ${p.name}`,...(p.addressPrefix?[`  Address allocation prefix: ${p.addressPrefix.prefix}/${p.addressPrefix.len} valid 172800 preferred 86400 (0 in use, 0 conflicts)`]:[]),...(p.dns??[]).map((x:string)=>`  DNS server: ${x}`),...(p.domain?[`  Domain name: ${p.domain}`]:[]),`  Active clients: 0`].join('\n')).join('\n')))
  .add('show ipv6 protocols',(c:Any)=>{const n=net(c);return ok(['IPv6 Routing Protocol is "connected"','IPv6 Routing Protocol is "application"','IPv6 Routing Protocol is "ND"',...(n.ospfv3?[`IPv6 Routing Protocol is "ospf ${n.ospfv3.pid}"`,`  Router ID ${n.ospfv3.routerId??'0.0.0.0'}`]:[]),...Object.keys(n.ripng??{}).map(k=>`IPv6 Routing Protocol is "rip ${k}"`),...(n.eigrp??[]).filter((e:Eigrp)=>e.family==='ipv6').map((e:Eigrp)=>`IPv6 Routing Protocol is "eigrp ${e.asn}"`)].join('\n'));})
  .add('show ip protocols',(c:Any)=>ok(showIpProtocols(A,c.d)))
  .add('show ip rip database',(c:Any)=>{const r=net(c).rip;if(!r)return ok('');const db=((c.rt as Any)?.ripDatabase?.(c.b,c.d.id)) as {routes:Any[];neighbors:Any[]}|undefined;
    if(!db)return ok(r.networks.map(x=>`${x}/${({A:8,B:16,C:24} as Record<string,number>)[Number(x.split('.')[0])<128?'A':Number(x.split('.')[0])<192?'B':'C']}    auto-summary`).join('\n'));
    return ok(db.routes.map((e:Any)=>e.source==='connected'?`${pfx(e.prefix)}    directly connected, ${ifLabel(A,c.d,e.iface??'')}`:e.source==='summary'?`${pfx(e.prefix)}    auto-summary`:e.source==='redistributed'?`${pfx(e.prefix)}    redistributed\n    [${e.metric}] via 0.0.0.0,`:`${pfx(e.prefix)}\n    [${e.metric}] via ${e.nextHop}, 00:00:12, ${ifLabel(A,c.d,e.iface??'')}`).join('\n'));})
  .add('show ip eigrp neighbors',(c:Any)=>ok(showEigrpNbrs(A,c,false)))
  .add('show ipv6 eigrp neighbors',(c:Any)=>ok(showEigrpNbrs(A,c,true)))
  .add('show ip eigrp topology',(c:Any)=>ok(showEigrpTopo(A,c)))
  .add('show ip eigrp interfaces',(c:Any)=>{const es=(net(c).eigrp??[]).filter((e:Eigrp)=>e.family==='ipv4');return ok(es.map((e:Eigrp)=>[`EIGRP-IPv4 Interfaces for AS(${e.asn})`,'                              Xmit Queue   PeerQ        Mean   Pacing Time   Multicast    Pending','Interface              Peers  Un/Reliable  Un/Reliable  SRTT   Un/Reliable   Flow Timer   Routes',...eigrpIfs(A,c.b,c.d,e).map(p=>`${A.cliName(c.d,p).padEnd(22)} ${String(((c.rt as Any)?.eigrpNeighbors?.(c.b,c.d.id)??[]).filter((x:Any)=>x.iface===p&&x.asn===e.asn).length).padEnd(6)} 0/0       0/0          1       0/0            50           0`)].join('\n')).join('\n'));});
}

// ------------------------------------------------------------------ show helpers
type V6Row={name:string;port?:string;v:V6If;mac:string;up:boolean;admin:boolean};
function v6IfList(A:V34Api,b:Board,d:Device):V6Row[]{const n=A.extOf(d);const out:V6Row[]=[];
 for(const p of A.ports(d)){const c=n.ifaces?.[p];const v=c?.ipv6 as V6If|undefined;if(v&&(v.addresses?.length||v.enable||v.autoconfig||v.dhcp))out.push({name:A.longIf(d,p),port:p,v,mac:macFor(d.id,p),up:A.linkUp(b,d,p)&&!d.disabled.includes(p),admin:!d.disabled.includes(p)});
  for(const [k,s] of Object.entries(c?.sub??{}) as [string,Any][])if(s.ipv6)out.push({name:`${A.longIf(d,p)}.${k}`,port:`${p}.${k}`,v:s.ipv6,mac:macFor(d.id,p),up:A.linkUp(b,d,p),admin:true});}
 for(const [k,s] of Object.entries(n.svis??{}) as [string,Any][])if(s.ipv6)out.push({name:`Vlan${k}`,v:s.ipv6,mac:macFor(d.id,'vlan'+k),up:!s.shutdown,admin:!s.shutdown});
 for(const [k,s] of Object.entries(n.loopbacks??{}) as [string,Any][])if(s.ipv6)out.push({name:`Loopback${k}`,v:s.ipv6,mac:macFor(d.id,'lo'+k),up:!s.shutdown,admin:!s.shutdown});
 return out;}
const llOf=(r:V6Row)=>r.v.addresses?.find(x=>x.linkLocal)?.addr??linkLocalFor(r.mac);
/** global addresses as the interface uses them (EUI-64 entries expanded from the MAC) */
const glob6=(r:V6Row)=>(r.v.addresses??[]).filter(x=>!x.linkLocal).map(x=>({addr:x.eui64?eui64(x.addr,r.mac):x.addr,len:x.len,eui64:x.eui64}));
function showV6Brief(A:V34Api,b:Board,d:Device):string{const L:string[]=[];
 for(const r of v6IfList(A,b,d)){L.push(`${r.name.padEnd(23)}[${r.up?'up/up':r.admin?'down/down':'administratively down/down'}]`);L.push(`    ${llOf(r).toUpperCase()}`);for(const a of glob6(r))L.push(`    ${a.addr.toUpperCase()}`);if(r.v.autoconfig&&!glob6(r).length)L.push('    (autoconfig: waiting for a router advertisement)');}
 return L.join('\n');}
function showV6If(A:V34Api,d:Device,r:V6Row&{live?:{addr:string;len:number;scope:string;state:string}[]}):string{const lv=r.live;const gl=lv?lv.filter(x=>!/link/.test(x.scope)).map(x=>({addr:x.addr,len:x.len,eui64:false,state:x.state})):glob6(r).map(x=>({...x,state:''}));const ll=lv?.find(x=>/link/.test(x.scope))?.addr??llOf(r);return [`${r.name} is ${r.up?'up':'down'}, line protocol is ${r.up?'up':'down'}`,'  IPv6 is enabled, link-local address is '+ll.toUpperCase()+(lv?.find(x=>/link/.test(x.scope)&&/dup/i.test(x.state))?' [DUP]':''),'  No Virtual link-local address(es):',...(gl.length?['  Global unicast address(es):',...gl.map(a=>`    ${a.addr.toUpperCase()}, subnet is ${net6(a.addr,a.len).toUpperCase()}/${a.len}${a.eui64?' [EUI]':''}${/dup/i.test(a.state)?' [DUP]':''}`)]:[]),'  Joined group address(es):','    FF02::1','    FF02::2',...[...new Set([llOf(r),...glob6(r).map(x=>x.addr)].map(x=>{const g=expand6(x)!;return `    FF02::1:FF${(g[6]&255).toString(16).padStart(2,'0').toUpperCase()}:${g[7].toString(16).toUpperCase()}`;}))],'  MTU is 1500 bytes','  ICMP error messages limited to one every 100 milliseconds','  ND DAD is enabled, number of DAD attempts: 1','  ND reachable time is 30000 milliseconds (using 30000)',...(r.v.nd?.suppressRa?['  ND RAs are suppressed (periodic)']:['  ND advertised reachable time is 0 (unspecified)','  ND advertised retransmit interval is 0 (unspecified)','  ND router advertisements are sent every 200 seconds','  ND router advertisements live for 1800 seconds']),`  Hosts use ${r.v.nd?.managed?'DHCP to obtain routable addresses.':'stateless autoconfig for addresses.'}`,...(r.v.aclIn?[`  Inbound access list ${r.v.aclIn}`]:[]),...(r.v.aclOut?[`  Outgoing access list ${r.v.aclOut}`]:[])].join('\n');void A;void d;}
function showV6Route(A:V34Api,b:Board,d:Device,rt?:NetRuntime):string{const n=A.extOf(d) as V6Net&Record<string,Any>;const rows:string[]=[];
 const live=(rt as Any)?.routes6?.(b,d.id) as {code:string;prefix:string;len:number;ad?:number;metric?:number;nextHop?:string;iface?:string}[]|undefined;
 const head=['IPv6 Routing Table - default - '+(live?live.length:0)+' entries','Codes: C - Connected, L - Local, S - Static, U - Per-user Static route','       B - BGP, R - RIP, H - NHRP, I1 - ISIS L1, I2 - ISIS L2','       IA - ISIS interarea, IS - ISIS summary, D - EIGRP, EX - EIGRP external','       ND - ND Default, NDp - ND Prefix, DCE - Destination, NDr - Redirect','       O - OSPF Intra, OI - OSPF Inter, OE1 - OSPF ext 1, OE2 - OSPF ext 2','       ON1 - OSPF NSSA ext 1, ON2 - OSPF NSSA ext 2, la - LISP alt',''];
 if(live){for(const r of live)rows.push(`${r.code.padEnd(3)} ${r.prefix.toUpperCase()}/${r.len} [${r.ad??0}/${r.metric??0}]`,`     via ${r.nextHop?`${r.nextHop.toUpperCase()}${r.iface?`, ${ifLong(A,d,r.iface)}`:''}`:ifLong(A,d,r.iface??'')}${r.code==='C'?', directly connected':r.code==='L'?', receive':''}`);return [...head,...rows].join('\n');}
 // no IPv6 engine yet: configured state only (connected/local of up interfaces and static routes)
 if(!n.ipv6Routing)return '% IPv6 routing not enabled';
 for(const r of v6IfList(A,b,d)){if(!r.up)continue;for(const a of glob6(r)){rows.push(`C   ${net6(a.addr,a.len).toUpperCase()}/${a.len} [0/0]`,`     via ${r.name}, directly connected`,`L   ${a.addr.toUpperCase()}/128 [0/0]`,`     via ${r.name}, receive`);}}
 for(const s of n.ipv6Routes??[])rows.push(`S   ${s.prefix.toUpperCase()}/${s.len} [${s.ad??1}/0]`,`     via ${s.nextHop?s.nextHop.toUpperCase()+(s.iface?`, ${A.cliName(d,s.iface)}`:''):A.cliName(d,s.iface??'')}`);
 rows.push('L   FF00::/8 [0/0]','     via Null0, receive');head[0]=`IPv6 Routing Table - default - ${rows.filter(x=>!/^\s/.test(x)).length} entries`;return [...head,...rows].join('\n');}
function eigrpIfs(A:V34Api,b:Board,d:Device,e:Eigrp):string[]{const n=A.extOf(d);const out:string[]=[];const ipToWild=(ip:string,net:string,w?:string)=>{if(!w)return A.classful(ip)===net;const wi=w.split('.').map(Number),ni=net.split('.').map(Number),ii=ip.split('.').map(Number);return ii.every((x,i)=>(x&~wi[i]&255)===(ni[i]&~wi[i]&255));};
 for(const p of A.ports(d)){const c=n.ifaces?.[p];if(c?.ip&&(e.networks??[]).some(x=>ipToWild(c.ip,x.net,x.wildcard)))out.push(p);}
 for(const [k,s] of Object.entries(n.svis??{}) as [string,Any][])if(s.ip&&(e.networks??[]).some(x=>ipToWild(s.ip,x.net,x.wildcard)))out.push(`Vlan${k}`);void b;return out;}
const ifLong=(A:V34Api,d:Device,x:string)=>{const p=A.ports(d).includes(x)?x:A.resolveIf(d,x);return p?A.longIf(d,p):x;};
/** router-id when none is configured: highest loopback address, else highest interface address (IOS rule) */
const autoRid=(A:V34Api,d:Device):string=>{const n=A.extOf(d);const n2=(ip:string)=>ip.split('.').reduce((a,x)=>a*256+Number(x),0);const best=(l:string[])=>l.filter(Boolean).sort((x,y)=>n2(y)-n2(x))[0];
 return best(Object.values(n.loopbacks??{}).map((l:Any)=>l.ip))??best([...Object.values(n.ifaces??{}).map((o:Any)=>o.ip),...Object.values(n.svis??{}).map((o:Any)=>o.ip)])??'0.0.0.0';};
const pfx=(p:string)=>{const m=p.match(/^(.+)\/(\d+\.\d+\.\d+\.\d+)$/);return m?`${m[1]}/${m[2].split('.').map(Number).reduce((a,x)=>a+x.toString(2).replace(/0/g,'').length,0)}`:p;};
/** interface label from the engine (a CLI name or a board slot) */
const ifLabel=(A:V34Api,d:Device,x:string)=>{if(!x)return '';const p=A.ports(d).includes(x)?x:A.resolveIf(d,x);return p?A.cliName(d,p):x;};
function showEigrpNbrs(A:V34Api,c:Any,v6:boolean):string{const es=(A.extOf(c.d).eigrp??[]).filter((e:Eigrp)=>(e.family==='ipv6')===v6);if(!es.length)return '';
 const live=(((c.rt as Any)?.eigrpNeighbors?.(c.b,c.d.id))??[]) as {addr?:string;iface?:string;asn:number;holdS?:number;srttMs?:number;q?:number;handle?:number}[];
 return es.map((e:Eigrp)=>[`EIGRP-IPv${v6?6:4} Neighbors for AS(${e.asn})`,'H   Address                 Interface              Hold Uptime   SRTT   RTO  Q  Seq','                                                   (sec)         (ms)       Cnt Num',...live.filter(x=>x.asn===e.asn).map((x,i)=>`${String(x.handle??i).padEnd(3)} ${String(x.addr??'').padEnd(23)} ${ifLabel(A,c.d,x.iface??'').padEnd(22)} ${String(x.holdS??13).padStart(2)} 00:01:12 ${String(x.srttMs??1).padStart(4)}  ${String(Math.max(100,(x.srttMs??1)*6)).padStart(4)}  ${x.q??0}  ${3+i}`)].join('\n')).join('\n');}
function showEigrpTopo(A:V34Api,c:Any):string{const es=(A.extOf(c.d).eigrp??[]).filter((e:Eigrp)=>e.family==='ipv4');if(!es.length)return '';
 const topo=(((c.rt as Any)?.eigrpTopology?.(c.b,c.d.id))??[]) as {asn:number;entries:{prefix:string;fd:number;successors:{nextHop?:string;iface:string;metric:number;rd:number}[];feasible:{nextHop?:string;iface:string;metric:number;rd:number}[];state?:string;external?:boolean;summary?:boolean}[]}[];
 const via=(x:{nextHop?:string;iface:string;metric:number;rd:number})=>x.nextHop?`        via ${x.nextHop} (${x.metric}/${x.rd}), ${ifLabel(A,c.d,x.iface)}`:`        via ${x.iface==='Null0'?'Summary':x.iface==='Rstatic'?'Rstatic':'Connected'} (${x.metric}/${x.rd})${x.iface&&x.iface!=='Null0'&&x.iface!=='Rstatic'?', '+ifLabel(A,c.d,x.iface):x.iface==='Null0'?', Null0':''}`;
 return es.map((e:Eigrp)=>{const t=topo.find(x=>x.asn===e.asn);return [`EIGRP-IPv4 Topology Table for AS(${e.asn})/ID(${e.routerId??autoRid(A,c.d)})`,'Codes: P - Passive, A - Active, U - Update, Q - Query, R - Reply,','       r - reply Status, s - sia Status','',...(t?.entries??[]).flatMap(x=>[`${x.state??'P'} ${pfx(x.prefix)}, ${x.successors.length} successors, FD is ${x.fd}`,...x.successors.map(via),...x.feasible.map(via)])].join('\n');}).join('\n');}
function showIpProtocols(A:V34Api,d:Device):string{const n=A.extOf(d) as V6Net&Record<string,Any>;const L:string[]=['*** IP Routing is NSF aware ***',''];
 if(n.ospf)L.push(`Routing Protocol is "ospf ${n.ospf.pid}"`,'  Outgoing update filter list for all interfaces is not set','  Incoming update filter list for all interfaces is not set',`  Router ID ${n.ospf.routerId??'0.0.0.0'}`,'  Routing for Networks:',...n.ospf.networks.map((x:Any)=>`    ${x.net} ${x.wildcard} area ${x.area}`),'  Distance: (default is 110)','');
 if(n.rip)L.push('Routing Protocol is "rip"','  Outgoing update filter list for all interfaces is not set','  Incoming update filter list for all interfaces is not set','  Sending updates every 30 seconds, next due in 12 seconds','  Invalid after 180 seconds, hold down 180, flushed after 240',`  Redistributing: rip${(n.rip.redistribute??[]).map(x=>', '+x.from+(x.id?' '+x.id:'')).join('')}`,`  Default version control: send version ${n.rip.version??1}, receive ${n.rip.version===2?'version 2':'any version'}`,`  Automatic network summarization is ${n.rip.autoSummary===false?'not ':''}in effect`,'  Maximum path: 4','  Routing for Networks:',...n.rip.networks.map(x=>`    ${x}`),...(n.rip.passive?.length?['  Passive Interface(s):',...n.rip.passive.map(p=>`    ${A.cliName(d,p)}`)]:[]),'  Distance: (default is 120)','');
 for(const e of n.eigrp??[])if(e.family==='ipv4')L.push(`Routing Protocol is "eigrp ${e.asn}"`,'  Outgoing update filter list for all interfaces is not set','  Incoming update filter list for all interfaces is not set','  Default networks flagged in outgoing updates','  Default networks accepted from incoming updates',`  EIGRP-IPv4 Protocol for AS(${e.asn})${e.name?` (named ${e.name})`:''}`,'    Metric weight K1=1, K2=0, K3=1, K4=0, K5=0',`    Router-ID: ${e.routerId??'0.0.0.0'}`,`  Automatic Summarization: ${e.autoSummary?'enabled':'disabled'}`,`  Maximum path: 4`,`  Maximum hopcount 100`,`  Maximum metric variance ${e.variance??1}`,'  Routing for Networks:',...(e.networks??[]).map(x=>`    ${x.net}${x.wildcard?'/'+wildLen(x.wildcard):''}`),...(e.passive?.length?['  Passive Interface(s):',...e.passive.map(p=>`    ${A.cliName(d,p)}`)]:[]),'  Distance: internal 90 external 170','');
 return L.join('\n');}
const wildLen=(w:string)=>32-w.split('.').map(Number).reduce((a,x)=>a+x.toString(2).replace(/0/g,'').length,0);

// ------------------------------------------------------------------ running-config
export const redLine=(r:Redist)=>` redistribute ${r.from}${r.id!==undefined?' '+r.id:''}${r.metric!==undefined?' metric '+(Array.isArray(r.metric)?r.metric.join(' '):r.metric):''}${r.metricType?' metric-type '+r.metricType:''}${r.subnets?' subnets':''}`;
export function v34Inject(A:V34Api,d:Device,L:string[]){const n=A.extOf(d) as V6Net&Record<string,Any>;const f=String((d as Any).__flavor??'ios');void f;
 const before=(re:RegExp)=>{const i=L.findIndex(l=>re.test(l));return i<0?Math.max(0,L.length-1):i;};
 const glob:string[]=[];if(n.ipv6Routing)glob.push('ipv6 unicast-routing');
 for(const p of (n.ipv6DhcpPools??[]) as Any[])glob.push(`ipv6 dhcp pool ${p.name}`,...(p.addressPrefix?[` address prefix ${p.addressPrefix.prefix.toUpperCase()}/${p.addressPrefix.len}`]:[]),...(p.dns??[]).map((x:string)=>` dns-server ${x}`),...(p.domain?[` domain-name ${p.domain}`]:[]),'!');
 if(glob.length)L.splice(before(/^interface /),0,...glob);
 // interface ipv6 lines
 const lines=(v:V6If,ind=' '):string[]=>[...(v.enable?[`${ind}ipv6 enable`]:[]),...(v.addresses??[]).map(a=>a.linkLocal?`${ind}ipv6 address ${a.addr.toUpperCase()} link-local`:a.eui64?`${ind}ipv6 address ${a.addr.toUpperCase()}/${a.len} eui-64`:`${ind}ipv6 address ${a.addr.toUpperCase()}/${a.len}`),...(v.autoconfig?[`${ind}ipv6 address autoconfig${v.autoconfig==='default'?' default':''}`]:[]),...(v.dhcp?[`${ind}ipv6 address dhcp`]:[]),
  ...(v.nd?.suppressRa?[`${ind}ipv6 nd ra suppress`]:[]),...(v.nd?.managed?[`${ind}ipv6 nd managed-config-flag`]:[]),...(v.nd?.other?[`${ind}ipv6 nd other-config-flag`]:[]),...(v.dhcpServer?[`${ind}ipv6 dhcp server ${v.dhcpServer}`]:[]),...(v.dhcpRelay??[]).map(x=>`${ind}ipv6 dhcp relay destination ${x.toUpperCase()}`),...(v.rip?[`${ind}ipv6 rip ${v.rip} enable`]:[]),...(v.eigrp?[`${ind}ipv6 eigrp ${v.eigrp}`]:[]),...(v.ospf?[`${ind}ipv6 ospf ${v.ospf.pid} area ${v.ospf.area}`]:[]),...(v.aclIn?[`${ind}ipv6 traffic-filter ${v.aclIn} in`]:[]),...(v.aclOut?[`${ind}ipv6 traffic-filter ${v.aclOut} out`]:[])];
 const put=(hdr:string,v:V6If|undefined)=>{if(!v)return;const add=lines(v);if(!add.length)return;const i=L.findIndex(l=>l===hdr);if(i<0)return;let j=i+1;while(j<L.length&&/^ /.test(L[j]))j++;L.splice(j,0,...add);};
 for(const p of A.ports(d)){const c=n.ifaces?.[p];if(c?.ipv6)put(`interface ${A.longIf(d,p)}`,c.ipv6);for(const [k,s] of Object.entries(c?.sub??{}) as [string,Any][])if(s.ipv6)put(`interface ${A.longIf(d,p)}.${k}`,s.ipv6);}
 for(const [k,s] of Object.entries(n.svis??{}) as [string,Any][])if(s.ipv6)put(`interface Vlan${k}`,s.ipv6);
 for(const [k,s] of Object.entries(n.loopbacks??{}) as [string,Any][])if(s.ipv6)put(`interface Loopback${k}`,s.ipv6);
 // OSPFv2 additions + per-interface routing knobs
 {const oi=L.findIndex(l=>/^router ospf /.test(l));if(oi>=0&&n.ospf){const o=n.ospf as Any;const add=[...Object.entries(o.areas??{}).flatMap(([k,x]:[string,Any])=>[...(x.auth?[` area ${k} authentication${x.auth==='md5'?' message-digest':''}`]:[]),...(x.stub?[` area ${k} stub${x.noSummary?' no-summary':''}`]:[]),...(x.nssa?[` area ${k} nssa${x.noSummary?' no-summary':''}`]:[])]),...(o.redistribute??[]).map(redLine)];L.splice(oi+1,0,...add);}}
 const knobs=(o:Any):string[]=>{const fl=flavorOf(d);const oa=o.ospfArea!==undefined&&fl!=='nxos'?(typeof o.ospfArea==='number'?{pid:n.ospf?.pid??1,area:o.ospfArea}:o.ospfArea):undefined;const oaLine=oa?(fl==='eos'?` ip ospf area ${[24,16,8,0].map(sh=>Math.floor(oa.area/2**sh)%256).join('.')}`:` ip ospf ${oa.pid} area ${oa.area}`):undefined;return [...(o.bandwidth?[` bandwidth ${o.bandwidth}`]:[]),...(o.delay?[` delay ${o.delay}`]:[]),...(oaLine?[oaLine]:[]),...(o.ospfAuth?[` ip ospf authentication${o.ospfAuth.type==='md5'?' message-digest':''}`,...(o.ospfAuth.key?[o.ospfAuth.type==='md5'?` ip ospf message-digest-key 1 md5 ${o.ospfAuth.key}`:` ip ospf authentication-key ${o.ospfAuth.key}`]:[])]:[]),
  ...(o.ripVersion?.send?[` ip rip send version ${o.ripVersion.send.join(' ')}`]:[]),...(o.ripVersion?.receive?[` ip rip receive version ${o.ripVersion.receive.join(' ')}`]:[]),...(o.splitHorizon===false?[' no ip split-horizon']:[]),...Object.entries(o.eigrpSplitHorizon??{}).filter(([,v])=>v===false).map(([k])=>` no ip split-horizon eigrp ${k}`),
  ...(o.ripSummary??[]).map((x:Any)=>` ip summary-address rip ${x.prefix} ${x.mask}`),...(o.eigrpSummary??[]).map((x:Any)=>` ip summary-address eigrp ${x.asn} ${x.prefix} ${x.mask}`),...Object.entries(o.eigrpTimers??{}).flatMap(([k,t]:[string,Any])=>[...(t.hello?[` ip hello-interval eigrp ${k} ${t.hello}`]:[]),...(t.hold?[` ip hold-time eigrp ${k} ${t.hold}`]:[])])];};
 const putK=(hdr:string,o:Any)=>{const add=knobs(o);if(!add.length)return;const i=L.findIndex(l=>l===hdr);if(i<0)return;let j=i+1;while(j<L.length&&/^ /.test(L[j]))j++;L.splice(j,0,...add);};
 for(const p of A.ports(d)){const c=n.ifaces?.[p];if(c)putK(`interface ${A.longIf(d,p)}`,c);}
 for(const [k,sv] of Object.entries(n.svis??{}))putK(`interface Vlan${k}`,sv);for(const [k,lb] of Object.entries(n.loopbacks??{}))putK(`interface Loopback${k}`,lb);
 // routing processes + static routes + ACLs
 const tail:string[]=[];
 if(n.rip)tail.push('router rip',...(n.rip.version===2?[' version 2']:n.rip.version===1?[' version 1']:[]),...(n.rip.passive??[]).map(p=>` passive-interface ${A.cliName(d,p)}`),...n.rip.networks.map(x=>` network ${x}`),...(n.rip.defaultOriginate?[' default-information originate']:[]),...(n.rip.redistribute??[]).map(redLine),...(n.rip.autoSummary===false?[' no auto-summary']:[]),'!');
 for(const e of n.eigrp??[]){if(e.name){tail.push(`router eigrp ${e.name}`,` !`,` address-family ipv${e.family==='ipv6'?6:4} unicast autonomous-system ${e.asn}`,...(e.networks??[]).map(x=>`  network ${x.net}${x.wildcard?' '+x.wildcard:''}`),...(e.routerId?[`  eigrp router-id ${e.routerId}`]:[]),' exit-address-family','!');continue;}
  if(e.family==='ipv6'){tail.push(`ipv6 router eigrp ${e.asn}`,...(e.shutdown?[' shutdown']:[' no shutdown']),...(e.routerId?[` eigrp router-id ${e.routerId}`]:[]),...(e.passive??[]).map(p=>` passive-interface ${A.cliName(d,p)}`),'!');continue;}
  tail.push(`router eigrp ${e.asn}`,...(e.networks??[]).map(x=>` network ${x.net}${x.wildcard?' '+x.wildcard:''}`),...(e.passive??[]).map(p=>` passive-interface ${A.cliName(d,p)}`),...(e.redistribute??[]).map(redLine),...(e.variance?[` variance ${e.variance}`]:[]),...(e.routerId?[` eigrp router-id ${e.routerId}`]:[]),...(e.autoSummary?[' auto-summary']:[]),'!');}
 if(n.ospfv3)tail.push(`ipv6 router ospf ${n.ospfv3.pid}`,...(n.ospfv3.routerId?[` router-id ${n.ospfv3.routerId}`]:[]),...(n.ospfv3.passive??[]).map(p=>` passive-interface ${A.cliName(d,p)}`),...(n.ospfv3.defaultOriginate?[' default-information originate']:[]),...(n.ospfv3.redistribute??[]).map(redLine),'!');
 for(const k of Object.keys(n.ripng??{}))tail.push(`ipv6 router rip ${k}`,...(n.ripng![k].redistribute??[]).map(redLine),...(n.ripng![k].defaultOriginate?[' default-information originate']:[]),'!');
 for(const r of n.ipv6Routes??[])tail.push(`ipv6 route ${r.prefix.toUpperCase()}/${r.len}${r.iface?' '+A.cliName(d,r.iface):''}${r.nextHop?' '+r.nextHop.toUpperCase():''}${r.ad?' '+r.ad:''}`);
 for(const [k,R] of Object.entries(n.ipv6Acls??{}))tail.push(`ipv6 access-list ${k}`,...(R as {rules:Acl6Rule[]}).rules.map(r=>` sequence ${r.seq} ${r.action} ${r.proto} ${r.src} ${r.dst}${r.dport?' eq '+r.dport:''}`),'!');
 if(tail.length)L.splice(before(/^(line |ip http|ntp |end$)/),0,...tail);}

/** prompt for the generic sub-mode */
export function xPrompt(cobj:string|undefined):string{const k=String(cobj??'').split(':')[0];return ({ospf6:'(config-rtr)#',ospfv3:'(config-router)#',ospfv3af:'(config-router-af)#',acl6:'(config-ipv6-acl)#',dhcp6:'(config-dhcpv6)#',rip:'(config-router)#',ripng:'(config-rtr)#',eigrp:'(config-router)#',eigrp6:'(config-rtr)#',eigrpn:'(config-router)#',eigrpaf:'(config-router-af)#'} as Record<string,string>)[k]??'(config)#';}
