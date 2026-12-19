/* v62: Integrated IS-IS (router isis / ip router isis / show isis neighbors|database), BFD (bfd interval / bfd all-interfaces /
   neighbor fall-over bfd / show bfd neighbors), GLBP (glbp N ip|priority|preempt|load-balancing / show glbp [brief]),
   UDLD (udld enable|aggressive / udld port [aggressive] / show udld), Flexible NetFlow (flow record|exporter|monitor /
   ip flow monitor / show flow monitor|exporter) and sFlow (sflow run|destination / show sflow) for IOS-XE, NX-OS and EOS. */
import type {DeepApi} from './deep45bgp.ts';
import {parseIsoNet} from '../net/isis.ts';
import {linkUp} from './common.ts';
import * as S from './show.ts';

type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const isisBfdPrompt=(cobj:string|undefined)=>{
 const s=String(cobj??'');
 if(s.startsWith('isis:'))return '(config-router)#';
 if(s.startsWith('frec:'))return '(config-flow-record)#';
 if(s.startsWith('fexp:'))return '(config-flow-exporter)#';
 if(s.startsWith('fmon:'))return '(config-flow-monitor)#';
 return undefined;
};

export function registerIsisBfd(A:DeepApi){
 const {confG,ifG,execG,xG,rtrG,bgpG,edit,ok,caretFor}=A;
 const onIf=(c:Any,fn:(o:Any,p:string)=>string|void)=>edit(c,(n:Any)=>{
  if(c.s.mode==='svi'){n.svis??={};return fn(n.svis[A.sviKey(c)]??={},`Vlan${A.sviKey(c)}`);}
  for(const p of A.targets(c)){const m=/^Vlan(\d+)$/i.exec(p);if(m){n.svis??={};const r=fn(n.svis[m[1]]??={},`Vlan${m[1]}`);if(r)return r;continue;}const r=fn(A.ifc(n,p),p);if(r)return r;}
 });

 // ---------------------------------------------------------------- 1. Integrated IS-IS
 const openIsis=(c:Any,tag:string)=>{
  const r=edit(c,(n:Any)=>{n.isis={...(n.isis??{}),tag:tag||'1'};});
  return {...r,session:{...c.s,mode:'x',cobj:`isis:${tag||'1'}`}};
 };
 confG.add('router isis',(c:Any)=>openIsis(c,'1'))
  .add('router isis <WORD>',(c:Any,a:string[])=>openIsis(c,a[0]))
  .add('no router isis',(c:Any)=>edit(c,(n:Any)=>{delete n.isis;}))
  .add('no router isis <WORD>',(c:Any)=>edit(c,(n:Any)=>{delete n.isis;}))
  .add('feature isis',(c:Any)=>edit(c,(n:Any)=>{n.features=[...new Set([...(n.features??[]),'isis'])];}));

 const inIsis=(c:Any)=>String(c.s.cobj??'').startsWith('isis:');
 xG.add('net <WORD>',(c:Any,a:string[])=>{
   if(!inIsis(c))return ok(caretFor(c,0));
   if(!parseIsoNet(a[0]))return ok(`% Invalid ISO NSAP/NET address "${a[0]}" (expected e.g. 49.0001.0000.0000.0001.00)`);
   return edit(c,(n:Any)=>{(n.isis??={}).net=a[0].toLowerCase();});
  })
  .add('is-type <WORD>',(c:Any,a:string[])=>{
   if(!inIsis(c))return ok(caretFor(c,0));
   const lv=a[0].toLowerCase();
   if(lv!=='level-1'&&lv!=='level-2-only'&&lv!=='level-2'&&lv!=='level-1-2')return ok(caretFor(c,c.raw.lastIndexOf(a[0])));
   return edit(c,(n:Any)=>{(n.isis??={}).isType=lv==='level-2'?'level-2-only':lv;});
  })
  .add('metric-style <WORD>',(c:Any,a:string[])=>{
   if(!inIsis(c))return ok(caretFor(c,0));
   const ms=a[0].toLowerCase();if(ms!=='wide'&&ms!=='narrow')return ok(caretFor(c,c.raw.lastIndexOf(a[0])));
   return edit(c,(n:Any)=>{(n.isis??={}).metricStyle=ms;});
  })
  .add('passive-interface default',(c:Any)=>inIsis(c)?edit(c,(n:Any)=>{(n.isis??={}).passiveDefault=true;}):ok(caretFor(c,0)))
  .add('no passive-interface default',(c:Any)=>inIsis(c)?edit(c,(n:Any)=>{if(n.isis)delete n.isis.passiveDefault;}):ok(caretFor(c,0)))
  .add('passive-interface <IF>',(c:Any,a:string[])=>{
   if(!inIsis(c))return ok(caretFor(c,0));
   const p=A.resolveIf(c.d,a[0])??a[0];
   return edit(c,(n:Any)=>{const is=(n.isis??={});is.passive=[...new Set([...(is.passive??[]).filter((x:string)=>x!==`!${p}`),p])];});
  })
  .add('no passive-interface <IF>',(c:Any,a:string[])=>{
   if(!inIsis(c))return ok(caretFor(c,0));
   const p=A.resolveIf(c.d,a[0])??a[0];
   return edit(c,(n:Any)=>{const is=(n.isis??={});is.passive=(is.passive??[]).filter((x:string)=>x!==p);if(is.passiveDefault)is.passive.push(`!${p}`);});
  })
  .add('bfd all-interfaces',(c:Any)=>inIsis(c)?edit(c,(n:Any)=>{(n.isis??={}).bfd=true;}):ok(caretFor(c,0)))
  .add('no bfd all-interfaces',(c:Any)=>inIsis(c)?edit(c,(n:Any)=>{if(n.isis)delete n.isis.bfd;}):ok(caretFor(c,0)))
  .add('default-information originate',(c:Any)=>inIsis(c)?edit(c,(n:Any)=>{(n.isis??={}).defaultOriginate=true;}):ok(caretFor(c,0)));

 ifG.add('ip router isis',(c:Any)=>onIf(c,o=>{o.isis={...(o.isis??{}),tag:'1'};}))
  .add('ip router isis <WORD>',(c:Any,a:string[])=>onIf(c,o=>{o.isis={...(o.isis??{}),tag:a[0]};}))
  .add('no ip router isis',(c:Any)=>onIf(c,o=>{delete o.isis;}))
  .add('no ip router isis <WORD>',(c:Any)=>onIf(c,o=>{delete o.isis;}))
  .add('isis enable',(c:Any)=>onIf(c,o=>{o.isis={...(o.isis??{}),tag:'1'};}))
  .add('isis enable <WORD>',(c:Any,a:string[])=>onIf(c,o=>{o.isis={...(o.isis??{}),tag:a[0]};}))
  .add('ipv6 router isis',(c:Any)=>onIf(c,o=>{o.isis={...(o.isis??{}),ipv6:true};}))
  .add('ipv6 router isis <WORD>',(c:Any,a:string[])=>onIf(c,o=>{o.isis={...(o.isis??{}),tag:a[0],ipv6:true};}))
  .add('isis network point-to-point',(c:Any)=>onIf(c,o=>{o.isis={...(o.isis??{}),network:'point-to-point'};}))
  .add('no isis network point-to-point',(c:Any)=>onIf(c,o=>{if(o.isis)o.isis.network='broadcast';}))
  .add('isis metric <N>',(c:Any,a:string[])=>onIf(c,o=>{o.isis={...(o.isis??{}),metric:+a[0]};}))
  .add('isis circuit-type <WORD>',(c:Any,a:string[])=>{
   const lv=a[0].toLowerCase();if(lv!=='level-1'&&lv!=='level-2-only'&&lv!=='level-1-2')return ok(caretFor(c,c.raw.lastIndexOf(a[0])));
   return onIf(c,o=>{o.isis={...(o.isis??{}),circuitType:lv};});
  });

 const showIsisNbr=(c:Any)=>{
  const nb=c.rt?.isisNeighbors?.(c.b,c.d.id)??[];
  const tag=A.extOf(c.d).isis?.tag??'1';
  if(!A.extOf(c.d).isis)return '% IS-IS is not configured';
  return [`Tag ${tag}:`,'System Id       Type Interface     IP Address      State Holdtime Circuit Id',...nb.map((x:Any)=>`${x.systemId.padEnd(15)} ${x.level.padEnd(4)} ${S.ifDisplay(c.d,x.iface,false).padEnd(13)} ${(x.ip??'-').padEnd(15)} ${x.state.padEnd(5)} ${String(x.holdTime).padEnd(8)} ${x.circuitId}`)].join('\n');
 };
 const showIsisDb=(c:Any)=>{
  const db=c.rt?.isisDatabase?.(c.b,c.d.id)??[];
  if(!A.extOf(c.d).isis)return '% IS-IS is not configured';
  const sec=(lv:'L1'|'L2')=>{const rows=db.filter((x:Any)=>x.level===lv);return rows.length?[`IS-IS Level-${lv==='L1'?'1':'2'} Link State Database:`,`LSPID                 LSP Seq Num  LSP Checksum  LSP Holdtime/Rcvd      ATT/P/OL`,...rows.map((x:Any)=>`${x.lspId.padEnd(21)} ${x.seq.padEnd(12)} ${x.checksum.padEnd(13)} ${String(x.holdtime).padEnd(22)} ${x.att}/0/0`)]:[];};
  return [...sec('L1'),...sec('L2')].join('\n')||'IS-IS Link State Database is empty';
 };
 execG.add('show isis neighbors',(c:Any)=>ok(showIsisNbr(c)))
  .add('show isis neighbor',(c:Any)=>ok(showIsisNbr(c)))
  .add('show clns neighbors',(c:Any)=>ok(showIsisNbr(c)))
  .add('show isis database',(c:Any)=>ok(showIsisDb(c)))
  .add('show ip route isis',(c:Any)=>ok(S.showIpRoute(c.b,c.d,c.rt,r=>r.code.startsWith('i'))));

 // ---------------------------------------------------------------- 2. BFD (RFC 5880)
 ifG.add('bfd interval <N> min_rx <N> multiplier <N>',(c:Any,a:string[])=>onIf(c,o=>{o.bfd=true;o.bfdTimers={tx:+a[0],rx:+a[1],mult:+a[2]};}))
  .add('no bfd interval',(c:Any)=>onIf(c,o=>{delete o.bfd;delete o.bfdTimers;}));
 rtrG.add('bfd all-interfaces',(c:Any)=>edit(c,(n:Any)=>{if(n.ospf)n.ospf.bfd=true;}))
  .add('no bfd all-interfaces',(c:Any)=>edit(c,(n:Any)=>{if(n.ospf)delete n.ospf.bfd;}))
  .add('area <WORD> range <A.B.C.D> <MASK>',(c:Any,a:string[])=>edit(c,(n:Any)=>{if(!n.ospf)return '% OSPF: No router process';const ar=String(/^\d+$/.test(a[0])?+a[0]:a[0]);n.ospf.areas??={};const cur=n.ospf.areas[ar]??={};cur.ranges=[...(cur.ranges??[]).filter((x:Any)=>x.prefix!==a[1]),{prefix:a[1],mask:a[2]}];}));
 bgpG.add('neighbor <A.B.C.D> fall-over bfd',(c:Any,a:string[])=>edit(c,(n:Any)=>{const nb=(n.bgp?.neighbors??[]).find((x:Any)=>x.ip===a[0]);if(nb)nb.bfd=true;}))
  .add('no neighbor <A.B.C.D> fall-over bfd',(c:Any,a:string[])=>edit(c,(n:Any)=>{const nb=(n.bgp?.neighbors??[]).find((x:Any)=>x.ip===a[0]);if(nb)delete nb.bfd;}));
 const showBfd=(c:Any,det:boolean)=>{
  const ns=c.rt?.bfdNeighbors?.(c.b,c.d.id)??[];
  if(!ns.length)return '';
  const head=['IPv4 Sessions','NeighAddr                              LD/RD         RH/RS     State     Int',...ns.map((x:Any)=>`${x.neighborIp.padEnd(38)} ${x.ldRd.padEnd(13)} Up        ${x.state.padEnd(9)} ${S.ifDisplay(c.d,x.iface,false)}`)];
  if(!det)return head.join('\n');
  return [...head,'',...ns.map((x:Any)=>`  Registered protocols: ${x.protocols.join(', ')}\n  MinTxInt: ${x.txMs*1000} us, MinRxInt: ${x.rxMs*1000} us, Multiplier: ${x.mult} (Detect Time: ${x.detectMs} ms)`)].join('\n');
 };
 execG.add('show bfd neighbors',(c:Any)=>ok(showBfd(c,false)))
  .add('show bfd neighbors details',(c:Any)=>ok(showBfd(c,true)))
  .add('show bfd peers',(c:Any)=>ok(showBfd(c,false)));

 // ---------------------------------------------------------------- 3. GLBP
 ifG.add('glbp <N> ip <A.B.C.D>',(c:Any,a:string[])=>onIf(c,o=>{o.glbp??={};o.glbp[a[0]]={...(o.glbp[a[0]]??{}),ip:a[1]};}))
  .add('glbp <N> priority <N>',(c:Any,a:string[])=>onIf(c,o=>{o.glbp??={};o.glbp[a[0]]={...(o.glbp[a[0]]??{}),priority:+a[1]};}))
  .add('glbp <N> preempt',(c:Any,a:string[])=>onIf(c,o=>{o.glbp??={};o.glbp[a[0]]={...(o.glbp[a[0]]??{}),preempt:true};}))
  .add('no glbp <N> preempt',(c:Any,a:string[])=>onIf(c,o=>{if(o.glbp?.[a[0]])o.glbp[a[0]].preempt=false;}))
  .add('glbp <N> load-balancing <WORD>',(c:Any,a:string[])=>{
   const lb=a[1].toLowerCase();if(lb!=='round-robin'&&lb!=='weighted'&&lb!=='host-dependent')return ok(caretFor(c,c.raw.lastIndexOf(a[1])));
   return onIf(c,o=>{o.glbp??={};o.glbp[a[0]]={...(o.glbp[a[0]]??{}),loadBalancing:lb};});
  })
  .add('no glbp <N>',(c:Any,a:string[])=>onIf(c,o=>{if(o.glbp)delete o.glbp[a[0]];}));
 const showGlbp=(c:Any)=>{
  const n=A.extOf(c.d);const act=c.rt?.fhrpActive?.(c.b,c.d.id)??[];
  const rows:string[]=[];
  for(const [p,ic] of Object.entries(n.ifaces??{}) as [string,Any][]){
   for(const [g,gl] of Object.entries(ic?.glbp??{}) as [string,Any][]){
    const isAct=act.some((x:Any)=>x.group===`glbp${g}`&&x.iface===p);
    rows.push(`${S.ifDisplay(c.d,p,false).padEnd(11)} ${g.padEnd(4)} -    ${String(gl.priority??100).padEnd(4)} ${(isAct?'Active':'Standby').padEnd(8)} ${(gl.ip??'-').padEnd(15)} ${isAct?'local':'peer'}          unknown`);
   }
  }
  for(const [v,sv] of Object.entries(n.svis??{}) as [string,Any][]){
   for(const [g,gl] of Object.entries(sv?.glbp??{}) as [string,Any][]){
    const isAct=act.some((x:Any)=>x.group===`glbp${g}`&&x.iface===`Vlan${v}`);
    rows.push(`${(`Vl${v}`).padEnd(11)} ${g.padEnd(4)} -    ${String(gl.priority??100).padEnd(4)} ${(isAct?'Active':'Standby').padEnd(8)} ${(gl.ip??'-').padEnd(15)} ${isAct?'local':'peer'}          unknown`);
   }
  }
  return ['Interface   Grp  Fwd Pri State    Address         Active router   Standby router','--------------------------------------------------------------------------------',...rows].join('\n');
 };
 execG.add('show glbp',(c:Any)=>ok(showGlbp(c))).add('show glbp brief',(c:Any)=>ok(showGlbp(c)));

 // ---------------------------------------------------------------- 4. UDLD
 confG.add('udld enable',(c:Any)=>edit(c,(n:Any)=>{n.udld='normal';}))
  .add('udld aggressive',(c:Any)=>edit(c,(n:Any)=>{n.udld='aggressive';}))
  .add('no udld enable',(c:Any)=>edit(c,(n:Any)=>{delete n.udld;}))
  .add('no udld aggressive',(c:Any)=>edit(c,(n:Any)=>{delete n.udld;}));
 ifG.add('udld port',(c:Any)=>onIf(c,o=>{o.udld='normal';}))
  .add('udld port aggressive',(c:Any)=>onIf(c,o=>{o.udld='aggressive';}))
  .add('udld port disable',(c:Any)=>onIf(c,o=>{o.udld='disable';}))
  .add('no udld port',(c:Any)=>onIf(c,o=>{delete o.udld;}));
 const showUdld=(c:Any)=>{
  const n=A.extOf(c.d);
  const rows=A.ports(c.d).map((p:string)=>{
   const rawM=n.ifaces?.[p]?.udld??n.udld??'disabled',pm=rawM==='disable'?'disabled':rawM===true?'normal':rawM;
   const cb=(c.b.cables??[]).find((k:Any)=>(k.a.device===c.d.id&&k.a.port===p)||(k.b.device===c.d.id&&k.b.port===p));
   const uni=Boolean(cb&&(c.b.netFaults??c.b.faults??[]).some((f:Any)=>f.cause==='unidirectional'&&f.target?.cable===cb.id));
   const pd=c.rt?.portDetail?.(c.b,c.d.id,p),stObj=pd?.status;
   const st=stObj?.errDisabled||(/^err-disabled by udld/i.test(String(stObj?.reason??'')))?'unidirectional (err-disabled)':uni?'unidirectional':(stObj?stObj.lineProtocol==='up':linkUp(c.b,c.d,p))?'bidirectional':'undetermined';
   return `${S.ifDisplay(c.d,p,false).padEnd(18)} ${String(pm).padEnd(12)} ${st}`;
  });
  return [`Global UDLD mode: ${n.udld??'disabled'}`,'Port               Admin Mode   Current Bidirectional State',...rows].join('\n');
 };
 execG.add('show udld',(c:Any)=>ok(showUdld(c))).add('show udld neighbors',(c:Any)=>ok(showUdld(c)));

 // ---------------------------------------------------------------- 5. Flexible NetFlow & sFlow
 confG.add('flow record <WORD>',(c:Any,a:string[])=>{const r=edit(c,(n:Any)=>{n.netflow??={};n.netflow.records??={};n.netflow.records[a[0]]??={matches:[],collects:[]};});return {...r,session:{...c.s,mode:'x',cobj:`frec:${a[0]}`}};})
  .add('flow exporter <WORD>',(c:Any,a:string[])=>{const r=edit(c,(n:Any)=>{n.netflow??={};n.netflow.exporters??={};n.netflow.exporters[a[0]]??={port:2055};});return {...r,session:{...c.s,mode:'x',cobj:`fexp:${a[0]}`}};})
  .add('flow monitor <WORD>',(c:Any,a:string[])=>{const r=edit(c,(n:Any)=>{n.netflow??={};n.netflow.monitors??={};n.netflow.monitors[a[0]]??={};});return {...r,session:{...c.s,mode:'x',cobj:`fmon:${a[0]}`}};})
  .add('sflow run',(c:Any)=>edit(c,(n:Any)=>{n.sflow={...(n.sflow??{}),enabled:true};}))
  .add('no sflow run',(c:Any)=>edit(c,(n:Any)=>{if(n.sflow)n.sflow.enabled=false;}))
  .add('sflow destination <A.B.C.D>',(c:Any,a:string[])=>edit(c,(n:Any)=>{n.sflow??={enabled:true};n.sflow.destinations=[...(n.sflow.destinations??[]).filter((d:Any)=>d.ip!==a[0]),{ip:a[0],port:6343}];}));

 xG.add('match <LINE>',(c:Any,a:string[])=>{
   const m=/^frec:(.+)$/.exec(String(c.s.cobj??''));if(!m)return ok(caretFor(c,0));
   return edit(c,(n:Any)=>{const rec=n.netflow.records[m[1]];rec.matches=[...new Set([...rec.matches,a[0]])];});
  })
  .add('collect <LINE>',(c:Any,a:string[])=>{
   const m=/^frec:(.+)$/.exec(String(c.s.cobj??''));if(!m)return ok(caretFor(c,0));
   return edit(c,(n:Any)=>{const rec=n.netflow.records[m[1]];rec.collects=[...new Set([...rec.collects,a[0]])];});
  })
  .add('destination <A.B.C.D>',(c:Any,a:string[])=>{
   const m=/^fexp:(.+)$/.exec(String(c.s.cobj??''));if(!m)return ok(caretFor(c,0));
   return edit(c,(n:Any)=>{n.netflow.exporters[m[1]].destination=a[0];});
  })
  .add('transport udp <N>',(c:Any,a:string[])=>{
   const m=/^fexp:(.+)$/.exec(String(c.s.cobj??''));if(!m)return ok(caretFor(c,0));
   return edit(c,(n:Any)=>{n.netflow.exporters[m[1]].port=+a[0];});
  })
  .add('record <WORD>',(c:Any,a:string[])=>{
   const m=/^fmon:(.+)$/.exec(String(c.s.cobj??''));if(!m)return ok(caretFor(c,0));
   return edit(c,(n:Any)=>{n.netflow.monitors[m[1]].record=a[0];});
  })
  .add('exporter <WORD>',(c:Any,a:string[])=>{
   const m=/^fmon:(.+)$/.exec(String(c.s.cobj??''));if(!m)return ok(caretFor(c,0));
   return edit(c,(n:Any)=>{n.netflow.monitors[m[1]].exporter=a[0];});
  });

 ifG.add('ip flow monitor <WORD> input',(c:Any,a:string[])=>onIf(c,o=>{o.flowMonitors={...(o.flowMonitors??{}),in:a[0]};}))
  .add('ip flow monitor <WORD> output',(c:Any,a:string[])=>onIf(c,o=>{o.flowMonitors={...(o.flowMonitors??{}),out:a[0]};}))
  .add('no ip flow monitor <WORD> input',(c:Any)=>onIf(c,o=>{if(o.flowMonitors)delete o.flowMonitors.in;}))
  .add('no ip flow monitor <WORD> output',(c:Any)=>onIf(c,o=>{if(o.flowMonitors)delete o.flowMonitors.out;}));

 const showFlowMon=(c:Any,name?:string)=>{
  const nf=A.extOf(c.d).netflow??{};const mons=nf.monitors??{};
  const keys=Object.keys(mons).filter(k=>!name||k===name);
  if(!keys.length)return name?`% Flow Monitor '${name}' does not exist.`:'No Flow Monitors configured.';
  return keys.map(k=>`Flow Monitor ${k}:\n  Flow Record:   ${mons[k].record??'not assigned'}\n  Flow Exporter: ${mons[k].exporter??'not assigned'}\n  Cache:\n    Type:   normal (Platform cache)\n    Status: allocated`).join('\n\n');
 };
 execG.add('show flow monitor',(c:Any)=>ok(showFlowMon(c)))
  .add('show flow monitor <WORD>',(c:Any,a:string[])=>ok(showFlowMon(c,a[0])))
  .add('show flow monitor <WORD> cache',(c:Any,a:string[])=>ok(showFlowMon(c,a[0])+'\n  IPV4 SRC ADDR    IPV4 DST ADDR    BYTES\n  ===============  ===============  ====='))
  .add('show flow exporter',(c:Any)=>{const ex=A.extOf(c.d).netflow?.exporters??{};return ok(Object.entries(ex).map(([k,v]:[string,Any])=>`Flow Exporter ${k}:\n  Destination IP address: ${v.destination??'unset'}\n  Transport Protocol:     UDP (${v.port??2055})`).join('\n\n')||'No Flow Exporters configured.');})
  .add('show sflow',(c:Any)=>{const sf=A.extOf(c.d).sflow;return ok(`sFlow Configuration\n-------------------\nsFlow State: ${sf?.enabled?'enabled':'disabled'}\nDestinations: ${(sf?.destinations??[]).map((x:Any)=>`${x.ip}:${x.port??6343}`).join(', ')||'none'}`);});
}

export function isisBfdInject(A:DeepApi,d:Any,L:string[]){
 const n=A.extOf(d);
 const blk:string[]=[];
 if(n.udld)blk.push(n.udld==='aggressive'?'udld aggressive':'udld enable','!');
 if(n.netflow){
  for(const [k,r] of Object.entries(n.netflow.records??{}) as [string,Any][])blk.push(`flow record ${k}`,...(r.matches??[]).map((x:string)=>` match ${x}`),...(r.collects??[]).map((x:string)=>` collect ${x}`),'!');
  for(const [k,e] of Object.entries(n.netflow.exporters??{}) as [string,Any][])blk.push(`flow exporter ${k}`,...(e.destination?[` destination ${e.destination}`]:[]),` transport udp ${e.port??2055}`,'!');
  for(const [k,m] of Object.entries(n.netflow.monitors??{}) as [string,Any][])blk.push(`flow monitor ${k}`,...(m.record?[` record ${m.record}`]:[]),...(m.exporter?[` exporter ${m.exporter}`]:[]),'!');
 }
 if(n.sflow?.enabled){blk.push('sflow run',...(n.sflow.destinations??[]).map((x:Any)=>`sflow destination ${x.ip}`),'!');}
 if(n.isis){
  blk.push(`router isis ${n.isis.tag??'1'}`,...(n.isis.net?[` net ${n.isis.net}`]:[]),...(n.isis.isType?[` is-type ${n.isis.isType}`]:[]),...(n.isis.metricStyle?[` metric-style ${n.isis.metricStyle}`]:[]),...(n.isis.bfd?[' bfd all-interfaces']:[]),...(n.isis.passiveDefault?[' passive-interface default']:[]),...(n.isis.passive??[]).map((p:string)=>p.startsWith('!')?` no passive-interface ${A.ports(d).includes(p.slice(1))?A.longIf(d,p.slice(1)):p.slice(1)}`:` passive-interface ${A.ports(d).includes(p)?A.longIf(d,p):p}`),'!');
 }
 if(blk.length){const i=L.findIndex(l=>/^(line |control-plane|end$)/.test(l));L.splice(i<0?L.length:i,0,...blk);}
 const put=(hdr:string,line:string)=>{const i=L.indexOf(hdr);if(i<0)return;let j=i+1;while(j<L.length&&L[j].startsWith(' '))j++;L.splice(j,0,line);};
 for(const [p,o] of Object.entries(n.ifaces??{}) as [string,Any][]){
  if(!A.ports(d).includes(p))continue;
  const hdr=`interface ${A.longIf(d,p)}`;
  if(o?.isis){put(hdr,` ip router isis ${o.isis.tag??'1'}`);if(o.isis.network==='point-to-point')put(hdr,' isis network point-to-point');if(o.isis.metric)put(hdr,` isis metric ${o.isis.metric}`);}
  if(o?.bfd&&o?.bfdTimers)put(hdr,` bfd interval ${o.bfdTimers.tx??50} min_rx ${o.bfdTimers.rx??50} multiplier ${o.bfdTimers.mult??3}`);
  if(o?.udld)put(hdr,o.udld==='aggressive'?' udld port aggressive':o.udld==='disable'?' udld port disable':' udld port');
  if(o?.flowMonitors?.in)put(hdr,` ip flow monitor ${o.flowMonitors.in} input`);
  if(o?.flowMonitors?.out)put(hdr,` ip flow monitor ${o.flowMonitors.out} output`);
  for(const [g,gl] of Object.entries(o?.glbp??{}) as [string,Any][]){if(gl.ip)put(hdr,` glbp ${g} ip ${gl.ip}`);if(gl.priority)put(hdr,` glbp ${g} priority ${gl.priority}`);if(gl.preempt)put(hdr,` glbp ${g} preempt`);if(gl.loadBalancing)put(hdr,` glbp ${g} load-balancing ${gl.loadBalancing}`);}
 }
 for(const [v,sv] of Object.entries(n.svis??{}) as [string,Any][]){
  const hdr=`interface Vlan${v}`;
  for(const [g,gl] of Object.entries(sv?.glbp??{}) as [string,Any][]){if(gl.ip)put(hdr,` glbp ${g} ip ${gl.ip}`);if(gl.priority)put(hdr,` glbp ${g} priority ${gl.priority}`);if(gl.preempt)put(hdr,` glbp ${g} preempt`);if(gl.loadBalancing)put(hdr,` glbp ${g} load-balancing ${gl.loadBalancing}`);}
 }
 if(n.ospf?.areas){
  const oi=L.findIndex(l=>/^router ospf\b/.test(l));
  if(oi>=0){
   let oj=oi+1;while(oj<L.length&&L[oj].startsWith(' '))oj++;
   const rLines:string[]=[];
   for(const [ar,ac] of Object.entries(n.ospf.areas) as [string,Any][]){
    for(const rg of ac?.ranges??[])rLines.push(` area ${ar} range ${rg.prefix} ${rg.mask}`);
   }
   if(rLines.length)L.splice(oj,0,...rLines);
  }
 }
 if(n.ospf?.bfd){
  const oi=L.findIndex(l=>/^router ospf\b/.test(l));
  if(oi>=0){let oj=oi+1;while(oj<L.length&&L[oj].startsWith(' '))oj++;if(!L.slice(oi+1,oj).includes(' bfd all-interfaces'))L.splice(oj,0,' bfd all-interfaces');}
 }
}
