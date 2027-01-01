/* v38: IOS/IOS-XE policy-based routing — `route-map NAME permit|deny SEQ` (match ip address / set ip next-hop
   [verify-availability … track N] / set interface / set ip default next-hop), interface `ip policy route-map NAME`,
   `show route-map`, `show ip policy`, `debug ip policy`. NetConfig shapes: net.routeMaps (RouteMapEntry[]),
   iface.policyRouteMap (engine: src/net/sdwan.ts pbrSteer). */
import type {L2Api} from './v34b.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Rm={seq:number;action:'permit'|'deny';matchAcl?:string[];matchInterface?:string[];setNextHop?:{ip:string;track?:number}[];setIface?:string[];setDefaultNextHop?:string[]};

export const pbrPrompt=(cobj:string|undefined)=>String(cobj??'').startsWith('rmap:')?'(config-route-map)#':undefined;
export const cur=(c:Any):{name:string;seq:number}|undefined=>{const m=/^rmap:(.+):(\d+)$/.exec(String(c.s.cobj??''));return m?{name:m[1],seq:Number(m[2])}:undefined;};

export function registerPbr(A:L2Api){const {confG,ifG,execG,xG,edit,ok,caretFor}=A;
 const entry=(c:Any,fn:(e:Rm)=>string|void)=>{const k=cur(c);if(!k)return ok(caretFor(c,0));return edit(c,(n:Any)=>{n.routeMaps??={};const list:Rm[]=n.routeMaps[k.name]??=[];let e=list.find(x=>x.seq===k.seq);if(!e){e={seq:k.seq,action:'permit'};list.push(e);list.sort((a,b)=>a.seq-b.seq);}return fn(e);});};
 const open=(c:Any,name:string,action:'permit'|'deny',seq:number)=>{if(!(seq>=0&&seq<=65535))return ok(caretFor(c,c.raw.lastIndexOf(String(seq))));
  const r=edit(c,(n:Any)=>{n.routeMaps??={};const list:Rm[]=n.routeMaps[name]??=[];const e=list.find(x=>x.seq===seq);if(e)e.action=action;else{list.push({seq,action});list.sort((a,b)=>a.seq-b.seq);}});
  return {...r,session:{...c.s,mode:'x',cobj:`rmap:${name}:${seq}`}};};
 confG.add('route-map <WORD>',(c:Any,a:string[])=>{const n=A.extOf(c.d);const list:Rm[]=n.routeMaps?.[a[0]]??[];return open(c,a[0],'permit',list.length?list[list.length-1].seq:10);})
  .add('route-map <WORD> permit',(c:Any,a:string[])=>open(c,a[0],'permit',10)).add('route-map <WORD> deny',(c:Any,a:string[])=>open(c,a[0],'deny',10))
  .add('route-map <WORD> permit <N>',(c:Any,a:string[])=>open(c,a[0],'permit',+a[1])).add('route-map <WORD> deny <N>',(c:Any,a:string[])=>open(c,a[0],'deny',+a[1]))
  .add('no route-map <WORD>',(c:Any,a:string[])=>edit(c,(n:Any)=>{if(n.routeMaps)delete n.routeMaps[a[0]];}))
  .add('no route-map <WORD> permit <N>',(c:Any,a:string[])=>edit(c,(n:Any)=>{if(n.routeMaps?.[a[0]])n.routeMaps[a[0]]=n.routeMaps[a[0]].filter((x:Rm)=>x.seq!==+a[1]);}))
  .add('no route-map <WORD> deny <N>',(c:Any,a:string[])=>edit(c,(n:Any)=>{if(n.routeMaps?.[a[0]])n.routeMaps[a[0]]=n.routeMaps[a[0]].filter((x:Rm)=>x.seq!==+a[1]);}));
 // match / set (route-map mode)
 xG.add('match ip address <LINE>',(c:Any,a:string[])=>{if(!cur(c))return ok(caretFor(c,0));const acls=a[0].split(/\s+/);if(acls.some(x=>x==='prefix-list'))return ok('% "match ip address prefix-list" applies to routing protocols; policy routing matches access lists');return entry(c,e=>{e.matchAcl=[...new Set([...(e.matchAcl??[]),...acls])];});})
  .add('match interface <LINE>',(c:Any,a:string[])=>{if(!cur(c))return ok(caretFor(c,0));const ks:string[]=[];for(const x of a[0].split(/\s+/)){const p=A.resolveIf(c.d,x);if(!p&&!/^(dialer|tunnel|loopback)\d+$/i.test(x))return ok(caretFor(c,c.raw.lastIndexOf(x)));ks.push(p??x);}return entry(c,e=>{e.matchInterface=[...new Set([...(e.matchInterface??[]),...ks])];});})
  .add('no match interface',(c:Any)=>entry(c,e=>{delete e.matchInterface;}))
  .add('no match ip address',(c:Any)=>entry(c,e=>{delete e.matchAcl;})).add('no match ip address <LINE>',(c:Any,a:string[])=>entry(c,e=>{const rm=a[0].split(/\s+/);e.matchAcl=(e.matchAcl??[]).filter(x=>!rm.includes(x));if(!e.matchAcl.length)delete e.matchAcl;}))
  .add('set ip next-hop verify-availability <A.B.C.D> <N> track <N>',(c:Any,a:string[])=>{if(!A.isIp(a[0]))return ok(caretFor(c,c.raw.lastIndexOf(a[0])));const seq=+a[1],tr=+a[2];
    return entry(c,e=>{const l=(e.setNextHop??[]).filter(x=>x.ip!==a[0]);const withSeq=[...l.map((x,i)=>({...x,_s:(x as Any)._s??i+1})),{ip:a[0],track:tr,_s:seq}].sort((p,q)=>p._s-q._s);e.setNextHop=withSeq.map(x=>({ip:x.ip,...(x.track!==undefined?{track:x.track}:{}),_s:x._s} as Any));});})
  .add('set ip next-hop <LINE>',(c:Any,a:string[])=>{const ips=a[0].split(/\s+/);if(ips[0]==='verify-availability')return ok('% Incomplete command.');const bad=ips.find(x=>!A.isIp(x));if(bad)return ok(caretFor(c,c.raw.lastIndexOf(bad)));return entry(c,e=>{e.setNextHop=[...(e.setNextHop??[]).filter(x=>x.track!==undefined),...ips.map(ip=>({ip}))];});})
  .add('no set ip next-hop',(c:Any)=>entry(c,e=>{delete e.setNextHop;})).add('no set ip next-hop <LINE>',(c:Any,a:string[])=>entry(c,e=>{const rm=a[0].split(/\s+/);e.setNextHop=(e.setNextHop??[]).filter(x=>!rm.includes(x.ip));if(!e.setNextHop.length)delete e.setNextHop;}))
  .add('set interface <LINE>',(c:Any,a:string[])=>{const ns=a[0].split(/\s+/);const ks:string[]=[];for(const x of ns){if(/^null0$/i.test(x)){ks.push('Null0');continue;}const p=A.resolveIf(c.d,x);if(!p&&!/^(tunnel|dialer|loopback)\d+$/i.test(x))return ok(caretFor(c,c.raw.lastIndexOf(x)));ks.push(p??x);}return entry(c,e=>{e.setIface=ks;});})
  .add('no set interface',(c:Any)=>entry(c,e=>{delete e.setIface;}))
  .add('set ip default next-hop <LINE>',(c:Any,a:string[])=>{const ips=a[0].split(/\s+/);const bad=ips.find(x=>!A.isIp(x));if(bad)return ok(caretFor(c,c.raw.lastIndexOf(bad)));return entry(c,e=>{e.setDefaultNextHop=ips;});})
  .add('no set ip default next-hop',(c:Any)=>entry(c,e=>{delete e.setDefaultNextHop;}))
  .add('description <LINE>',(c:Any,a:string[])=>cur(c)?entry(c,e=>{(e as Any).description=a[0];}):ok(caretFor(c,0)));
 // interface
 const onIf=(c:Any,fn:(o:Any)=>void)=>edit(c,(n:Any)=>{if(c.s.mode==='svi'){n.svis??={};fn(n.svis[A.sviKey(c)]??={});return;}for(const p of A.targets(c)){const m=/^Vlan(\d+)$/i.exec(p);if(m){n.svis??={};fn(n.svis[m[1]]??={});continue;}fn(A.ifc(n,p));}});
 ifG.add('ip policy route-map <WORD>',(c:Any,a:string[])=>onIf(c,o=>{o.policyRouteMap=a[0];})).add('no ip policy route-map',(c:Any)=>onIf(c,o=>{delete o.policyRouteMap;})).add('no ip policy route-map <WORD>',(c:Any)=>onIf(c,o=>{delete o.policyRouteMap;}));
 // shows
 const trackUp=(c:Any,id:number):boolean|undefined=>{const t=((c.rt as Any)?.trackState?.(c.b,c.d.id)??[]) as {id:number;up:boolean}[];const x=t.find(y=>Number(y.id)===id);return x?x.up:undefined;};
 const showMaps=(c:Any,only?:string)=>{const maps=(A.extOf(c.d).routeMaps??{}) as Record<string,Rm[]>;const L:string[]=[];const ctr=((c.rt as Any)?.pbrCounters?.(c.b,c.d.id)??{}) as Record<string,{pkts:number;bytes:number}>;
  for(const [nm,list] of Object.entries(maps)){if(only&&nm!==only)continue;for(const e of list){L.push(`route-map ${nm}, ${e.action}, sequence ${e.seq}`,'  Match clauses:',...(e.matchAcl?.length?[`    ip address (access-lists): ${e.matchAcl.join(' ')} `]:[]),...(e.matchInterface?.length?[`    interface ${e.matchInterface.map(p=>A.ports(c.d).includes(p)?A.cliName(c.d,p):p).join(' ')} `]:[]),'  Set clauses:',
   ...(e.setNextHop??[]).filter(x=>x.track!==undefined).map(x=>{const u=trackUp(c,x.track!);return `    ip next-hop verify-availability ${x.ip} ${(x as Any)._s??1} track ${x.track}  ${u===undefined?'[down]':u?'[up]':'[down]'}`;}),
   ...((e.setNextHop??[]).filter(x=>x.track===undefined).length?[`    ip next-hop ${(e.setNextHop??[]).filter(x=>x.track===undefined).map(x=>x.ip).join(' ')}`]:[]),
   ...(e.setIface?.length?[`    interface ${e.setIface.map(p=>p==='Null0'||!A.ports(c.d).includes(p)?p:A.cliName(c.d,p)).join(' ')}`]:[]),...(e.setDefaultNextHop?.length?[`    ip default next-hop ${e.setDefaultNextHop.join(' ')}`]:[]),
   `  Policy routing matches: ${ctr[`${nm}:${e.seq}`]?.pkts??0} packets, ${ctr[`${nm}:${e.seq}`]?.bytes??0} bytes`);}}
  return only&&!L.length?`%route-map ${only} not found`:L.join('\n');};
 execG.add('show route-map',(c:Any)=>ok(showMaps(c))).add('show route-map <WORD>',(c:Any,a:string[])=>ok(showMaps(c,a[0])))
  .add('show ip policy',(c:Any)=>{const n=A.extOf(c.d);const rows:string[]=[];for(const [p,o] of Object.entries(n.ifaces??{}) as [string,Any][])if(o?.policyRouteMap)rows.push(`${(A.ports(c.d).includes(p)?A.cliName(c.d,p):p).padEnd(15)}${o.policyRouteMap}`);for(const [v,o] of Object.entries(n.svis??{}) as [string,Any][])if(o?.policyRouteMap)rows.push(`${`Vlan${v}`.padEnd(15)}${o.policyRouteMap}`);return ok(['Interface      Route map',...rows].join('\n'));})
  .add('debug ip policy',(c:Any)=>({session:{...c.s,debugPolicy:true},output:'Policy routing debugging is on'}))
  .add('undebug ip policy',(c:Any)=>({session:{...c.s,debugPolicy:false},output:'Policy routing debugging is off'})).add('no debug ip policy',(c:Any)=>({session:{...c.s,debugPolicy:false},output:'Policy routing debugging is off'}));
}

/** running-config: route-maps after the ACLs, `ip policy route-map` inside each interface block */
export function pbrInject(A:L2Api,d:Any,L:string[]){const n=A.extOf(d);const maps=(n.routeMaps??{}) as Record<string,Rm[]>;const blk:string[]=[];
 for(const [nm,list] of Object.entries(maps))for(const e of list){blk.push(`route-map ${nm} ${e.action} ${e.seq}`,...(((e as Any).description)?[` description ${(e as Any).description}`]:[]),...(e.matchAcl?.length?[` match ip address ${e.matchAcl.join(' ')}`]:[]),...(e.matchInterface?.length?[` match interface ${e.matchInterface.map(p=>A.ports(d).includes(p)?A.longIf(d,p):p).join(' ')}`]:[]),
  ...(e.setNextHop??[]).filter(x=>x.track!==undefined).map(x=>` set ip next-hop verify-availability ${x.ip} ${(x as Any)._s??1} track ${x.track}`),...((e.setNextHop??[]).filter(x=>x.track===undefined).length?[` set ip next-hop ${(e.setNextHop??[]).filter(x=>x.track===undefined).map(x=>x.ip).join(' ')}`]:[]),
  ...(e.setIface?.length?[` set interface ${e.setIface.map(p=>p==='Null0'||!A.ports(d).includes(p)?p:A.longIf(d,p)).join(' ')}`]:[]),...(e.setDefaultNextHop?.length?[` set ip default next-hop ${e.setDefaultNextHop.join(' ')}`]:[]),'!');}
 if(blk.length){const i=L.findIndex(l=>/^(line |control-plane|end$)/.test(l));L.splice(i<0?L.length:i,0,...blk);}
 const put=(hdr:string,line:string)=>{const i=L.indexOf(hdr);if(i<0)return;let j=i+1;while(j<L.length&&L[j].startsWith(' '))j++;L.splice(j,0,line);};
 for(const [p,o] of Object.entries(n.ifaces??{}) as [string,Any][])if(o?.policyRouteMap&&A.ports(d).includes(p))put(`interface ${A.longIf(d,p)}`,` ip policy route-map ${o.policyRouteMap}`);
 for(const [v,o] of Object.entries(n.svis??{}) as [string,Any][])if(o?.policyRouteMap)put(`interface Vlan${v}`,` ip policy route-map ${o.policyRouteMap}`);
}
