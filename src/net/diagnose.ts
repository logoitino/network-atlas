/* Goal diagnosis (v41): "why doesn't this work?" for any build — exercise or free-form. A goal is a typed expectation
   (reach, DHCP, internet, VLAN membership, redundancy, routes, neighbors, Wi-Fi, links). diagnoseGoal walks it with the
   real engine (packet walk, ARP, routing, ACL/NAT, DHCP, OSPF) and returns an ordered fault chain from layer 1 up — the
   first entry is the thing to fix first — each with evidence, Show-me targets, a plain-language why (beginner and expert),
   a fix as CLI-agent intents ({device, intent, params} → vendor-correct commands via commandsFor) and GUI/physical steps,
   a pure `apply` ("fix it for me", also the test oracle) and a verify step. inferGoals proposes the expectations a free
   build most likely has, so "Check my setup" needs no typing. */
import type {Board,Device,Cable} from '../board.ts';
import {at,ports,cableTypesForPair,type CableType} from '../board.ts';
import {plugCable} from '../liveGuide.ts';
import {linkDetail} from '../hardware.ts';
import type {GuideTarget} from '../learn/howto.ts';
import {protocolFaults,protocolAreas,areaLabel,type ProtoArea} from './diagnose45.ts';
import {nacBoard} from './doctor.ts';
import {lookupRoute,fhrpProtoOf,fhrpVipMismatches,fhrpSplits,buildCtx,deliver,hostAddressOf,isHostDev,isRouterDev,isL2Port,ospfArea,isPassive,wifiAssociations,ifName,shortIf,BCAST,Rec,voiceOf,type Ctx,type L3If} from './topology.ts';
import {portProfile} from '../switching.ts';
import {createNetRuntime,isInternetNode} from './engine.ts';
import {isIp,sameNet,netOf,maskLen,ip2n,n2ip} from './ip.ts';
import {portDisplayName} from '../portNames.ts';
import {actionPhrase} from '../cli/intents.ts';
import {flavorOf as cliFlavor} from '../cli/common.ts';
import {setSplit} from './optlink.ts';
import {portOptic,cageClass} from '../cabling.ts';
import {panelSpec} from '../panels.ts';
import {QSFP_OPTICS,QSFP_OPTIC_KEYS,isQsfpOptic,opticFitsCage,cableFibre} from '../optics.ts';
import type {NetRuntime,SimResult} from './types.ts';

// ------------------------------------------------------------------ API
export type Goal=
 |{kind:'reach';from:string;to:string|{ip:string};proto?:'icmp'|'tcp'|'udp';port?:number;expect?:'reach'|'block'}
 |{kind:'getDhcp';host:string}
 |{kind:'internet';host:string}
 |{kind:'vlanMember';host:string;vlan:number}
 |{kind:'redundancy';from:string;to:string|{ip:string};fail:{device?:string;cable?:string;port?:{device:string;port:string}}}
 |{kind:'routeLearned';device:string;prefix:string;protocol?:'ospf'|'bgp'|'eigrp'|'rip'|'static'|'connected'}
 |{kind:'neighborUp';device:string;protocol:'ospf'|'bgp'|'eigrp'|'lacp'|'hsrp'|'stp'|'cdp'|'lldp';peer?:string}
 |{kind:'wifiJoin';client:string;ssid?:string}
 |{kind:'linkUp';a:{device:string;port?:string};b:{device:string;port?:string}}
 /** v45: control-plane health of a protocol area (BGP / MPLS L3VPN / 802.1X / multicast) */
 |{kind:'protocol';area:ProtoArea};
export type Layer='power'|'physical'|'datalink'|'network'|'transport'|'service'|'policy';
export type FixIntent={device:string;intent:string;params:Record<string,unknown>};
export type Fault={id:string;layer:Layer;severity:'error'|'warning'|'info';title:string;why:{beginner:string;expert:string};evidence:string[];targets:GuideTarget[];
 hop?:{device:string;inPort?:string;outPort?:string};fix?:{label:string;intents:FixIntent[];gui?:string[];apply?:(b:Board)=>Board};verify:{goal:Goal;label:string}};
export type Diagnosis={goal:Goal;label:string;ok:boolean;faults:Fault[];path?:{device:string;inPort?:string;outPort?:string;note?:string}[];summary:string};

const LAYER_RANK:Record<Layer,number>={power:0,physical:1,datalink:2,network:3,transport:4,policy:5,service:6};

// ------------------------------------------------------------------ helpers
const clone=(b:Board):Board=>structuredClone(b);
const edit=(id:string,f:(d:Device)=>void)=>(b:Board):Board=>{const x=clone(b);const d=x.devices.find(y=>y.id===id);if(d)f(d);return x;};
const net=(d:Device)=>(d.net??=({} as NonNullable<Device['net']>));
const cableAtP=(b:Board,dev:string,p:string):Cable|undefined=>b.cables.find(c=>(c.a.device===dev&&c.a.port===p)||(c.b.device===dev&&c.b.port===p));
const cablesOf=(b:Board,dev:string)=>b.cables.filter(c=>c.a.device===dev||c.b.device===dev);
const farOf=(c:Cable,dev:string,p?:string)=>c.a.device===dev&&(!p||c.a.port===p)?c.b:c.a;
const pn=(d:Device,p:string)=>{try{return shortIf(ifName(d,p));}catch{return portDisplayName(d,p);}};
const wild=(m:string)=>m.split('.').map(x=>255-Number(x)).join('.');
const isPriv=(ip:string)=>/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);

/** the address a device answers on (host address / lease, else its first up interface) */
function ipOf(c:Ctx,d:Device):string|undefined{if(isHostDev(d)){const a=hostAddressOf(d);if(a.ip)return a.ip;}return (c.ifs.get(d.id)??[]).find(i=>i.ip&&i.up&&!i.vip&&i.kind!=='loop')?.ip??(c.ifs.get(d.id)??[]).find(i=>i.ip)?.ip;}
function maskOf(d:Device):string|undefined{return hostAddressOf(d).mask;}
/** the L3 interface owning an address anywhere on the board */
const owner=(c:Ctx,ip:string):L3If|undefined=>{for(const l of c.ifs.values())for(const i of l)if(i.ip===ip)return i;};
/** host NIC as an L3If */
const nicOf=(c:Ctx,d:Device)=>(c.ifs.get(d.id)??[]).find(i=>i.kind==='nic'||i.kind==='phys');
/** the switch port a host hangs off (first cable to a switch) */
function accessOf(b:Board,d:Device):{sw:Device;port:string;hostPort:string}|undefined{for(const cb of cablesOf(b,d.id)){const me=cb.a.device===d.id?cb.a:cb.b,o=farOf(cb,d.id,me.port);const sw=at(b,o.device);if(sw?.kind==='switch')return {sw,port:o.port,hostPort:me.port};
  if(sw?.kind==='patch'){/* follow one panel hop */for(const c2 of cablesOf(b,sw.id)){if(c2===cb)continue;const o2=farOf(c2,sw.id);const s2=at(b,o2.device);if(s2?.kind==='switch')return {sw:s2,port:o2.port,hostPort:me.port};}}}return undefined;}
/** VLAN an L3 interface lives in (SVI / subinterface VLAN, or the access VLAN of the switch port a routed port plugs into) */
function vlanOfIf(c:Ctx,i:L3If):number|undefined{if(i.kind==='svi'||i.kind==='sub')return i.vlan;if(isHostDev(i.dev)){const a=accessOf(c.b,i.dev);if(a&&isL2Port(a.sw,a.port)){const pr=portProfile(a.sw,a.port);return pr.mode==='access'?pr.vlan:undefined;}return;}
 if(i.port){const cb=cableAtP(c.b,i.dev.id,i.port);if(cb){const o=farOf(cb,i.dev.id,i.port);const sw=at(c.b,o.device);if(sw?.kind==='switch'&&isL2Port(sw,o.port)){const pr=portProfile(sw,o.port);return pr.mode==='access'?pr.vlan:undefined;}}}return;}
/** first link on the (hop-shortest) switched path from `from` to `to` that does not carry VLAN v; parallel links count only if all lack it */
function vlanPathGap(b:Board,from:Device,to:Device,v:number):{a:Device;ap:string;z:Device;zp:string}|undefined{if(from.id===to.id)return;
 const carries=(d:Device,p:string)=>{if(d.kind!=='switch'||!isL2Port(d,p))return true;const pr=portProfile(d,p);return pr.mode==='trunk'?pr.allowed.includes(v):pr.vlan===v;};
 const nb=(d:Device)=>cablesOf(b,d.id).map(cb=>{const me=cb.a.device===d.id?cb.a:cb.b,o=cb.a.device===d.id?cb.b:cb.a;return {me,o,od:at(b,o.device)};}).filter(e=>e.od&&(e.od.kind==='switch'||e.od.id===to.id)&&!d.disabled.includes(e.me.port));
 const prev=new Map<string,string>([[from.id,'']]);const q=[from];while(q.length){const d=q.shift()!;if(d.id===to.id)break;for(const e of nb(d)){if(prev.has(e.od!.id))continue;prev.set(e.od!.id,d.id);q.push(e.od!);}}
 if(!prev.has(to.id))return;const chain:Device[]=[];for(let id=to.id;id;id=prev.get(id)!)chain.unshift(at(b,id)!);
 for(let i=0;i+1<chain.length;i++){const a=chain[i],z=chain[i+1];const links=nb(a).filter(e=>e.od!.id===z.id);if(links.length&&links.every(e=>!carries(a,e.me.port)||!carries(z,e.o.port))){const e=links[0];return {a,ap:e.me.port,z,zp:e.o.port};}}
 return;}
/** what one broadcast from an interface reaches (L3 interfaces) and the Layer 2 drop reasons on the way */
function l2From(c:Ctx,from:L3If){if(from.kind==='tun')return {got:[] as ReturnType<typeof deliver>,drops:[] as {device:string;port?:string;reason:string}[]}; /* a tunnel has no Ethernet segment (and no MAC) to listen on */const rec=new Rec();const got=deliver(c,null,rec,from,{src:from.mac,dst:BCAST,kind:'ARP',summary:'diagnose',l3:[]});
 const drops=rec.events.filter(e=>e.action==='drop'&&e.reason&&!/^not flooded out|does not match this interface|has no cable connected/.test(e.reason)).map(e=>({device:e.device,port:e.fromPort,reason:e.reason!}));return {got,drops};}
/** the decisive failure of a simulated operation: its own reason, else the last drop that is not a flood copy / ARP noise */
function decisive(r:SimResult):{device?:string;port?:string;reason:string}|undefined{const ev=r.events.filter(e=>e.action==='drop'&&e.reason&&!/^not flooded out /.test(e.reason));
 const last=[...ev].reverse().find(e=>e.kind!=='ARP')??ev.at(-1);if(r.reason)return {device:last?.device,port:last?.fromPort,reason:r.reason};return last?{device:last.device,port:last.fromPort,reason:last.reason!}:undefined;}

/** A device's own command for an intent (vendor-correct, via the CLI agent's commandsFor), else plain words: no IOS text on a Junos box. */
function say(d:Device|undefined,intent:string,params:Record<string,unknown>,plain:string):string{if(!d)return plain;try{const ph=actionPhrase(d,intent as never,params as never);return ph?(plain?`${plain} (${ph})`:ph):plain;}catch{return plain;}}
// ------------------------------------------------------------------ fault builders
type Ctx2={b:Board;c:Ctx;goal:Goal;verify:{goal:Goal;label:string};out:Fault[]};
function add(x:Ctx2,f:Omit<Fault,'verify'|'id'>&{id?:string}){const id=f.id??`${f.layer}:${f.hop?.device??''}:${f.title.slice(0,40)}`;if(x.out.some(o=>o.id===id))return;x.out.push({...f,id,verify:x.verify});}
const tDev=(id:string):GuideTarget=>({kind:'device',deviceId:id});
const tPort=(id:string,p:string):GuideTarget=>({kind:'port',deviceId:id,slot:p});

/** Layer 1 of one cable / port: power, cable, carrier (admin down, err-disabled, optics, speed/duplex), as faults. */
function linkFaults(x:Ctx2,d:Device,port:string):boolean{const {b,c}=x;
 if(!d.power){add(x,{layer:'power',severity:'error',title:`${d.name} is powered off`,why:{beginner:`${d.name} has no power, so nothing passes through it.`,expert:`${d.name}: power off — all interfaces down.`},evidence:[`${d.name}: power off`],targets:[tDev(d.id)],hop:{device:d.id},fix:{label:`Power on ${d.name}`,intents:[],gui:[`Select ${d.name} → Physical → power switch On`],apply:edit(d.id,y=>{y.power=true;})}});return true;}
 if(d.psus&&d.psus.length&&d.psus.every(p=>!p)){add(x,{layer:'power',severity:'error',title:`${d.name}: both PSUs are unseated`,why:{beginner:`${d.name}'s power supplies are pulled out, so it is off.`,expert:`${d.name}: no PSU seated.`},evidence:[`${d.name}: PSUs ${d.psus.map((p,i)=>`PSU${i+1} ${p?'ok':'out'}`).join(', ')}`],targets:[{kind:'psu',deviceId:d.id,slot:'psu:1'}],hop:{device:d.id},fix:{label:`Seat ${d.name}'s PSUs`,intents:[],gui:[`Select ${d.name} → Physical → rear → seat PSU1 and PSU2`],apply:edit(d.id,y=>{y.psus=y.psus!.map(()=>true) as never;})}});return true;}
 const cb=cableAtP(b,d.id,port);
 if(!cb){add(x,{layer:'physical',severity:'error',title:`${d.name} ${pn(d,port)}: no cable`,why:{beginner:`Nothing is plugged into ${d.name} ${pn(d,port)}.`,expert:`${d.name} ${pn(d,port)} notconnect.`},evidence:[`${pn(d,port)} is notconnect`],targets:[tPort(d.id,port)],hop:{device:d.id,outPort:port}});return true;}
 /* breakout heads carry one link per lane (Fo1/1 …): any down lane of this cable counts */
 const l=c.peer.get(d.id+'|'+port)?.link??c.links.find(L=>L.cables.includes(cb.id)&&!L.up)??c.links.find(L=>L.cables.includes(cb.id));if(!l||l.up)return false;
 const o=farOf(cb,d.id,port),fd=at(b,o.device)!;const why=l.reason||'no carrier';
 if(fd.kind!=='patch'&&(!fd.power||(fd.psus?.length&&fd.psus.every(q=>!q))))return linkFaults(x,fd,o.port);
 if(d.disabled.includes(port)||fd.disabled.includes(o.port)){const [sd,sp]=d.disabled.includes(port)?[d,port]:[fd,o.port];
  add(x,{layer:'physical',severity:'error',title:`${sd.name} ${pn(sd,sp)} is administratively down (shutdown)`,why:{beginner:`The port on ${sd.name} has been switched off in its configuration.`,expert:`${sd.name} ${pn(sd,sp)}: administratively down — ${say(sd,'no-shutdown',{port:sp},'enable the port')}.`},evidence:[`${pn(sd,sp)} is administratively down, line protocol is down`],targets:[tPort(sd.id,sp)],hop:{device:sd.id,outPort:sp},
   fix:{label:`Enable ${sd.name} ${pn(sd,sp)}`,intents:[{device:sd.id,intent:'no-shutdown',params:{port:sp}}],apply:edit(sd.id,y=>{y.disabled=y.disabled.filter(q=>q!==sp);})}});return true;}
 // optics / twinax realism (optlink.ts): breakout mode, FEC, vendor coding, power class — specific fixes
 {const iss=c.phys.filter(i=>i.cable===cb.id&&i.down);const t=(i:{device:string;port?:string}):GuideTarget[]=>i.port?[tPort(i.device,i.port)]:[tDev(i.device)];
  const bo=iss.find(i=>i.kind==='breakout'&&i.split);if(bo){const r=bo.split!,join=r.legs===1,hd=at(b,bo.device)!,hp=bo.port!;
   add(x,{layer:'physical',severity:'error',title:bo.title,why:{beginner:join?`${hd.name} still treats this port as several slower ones, but the cable in it needs the whole port. Join the port again.`:`This port is split into ${r.legs} slower ones, but ${hd.name} still treats it as one interface. Tell the switch to break the port out.`,expert:bo.detail},evidence:[bo.log],targets:t(bo),hop:{device:hd.id,outPort:hp},
    fix:{label:join?`Turn breakout mode off on ${hd.name} ${pn(hd,hp)}`:`Configure ${r.legs} × ${r.leg}G breakout on ${hd.name} ${pn(hd,hp)}`,intents:[{device:hd.id,intent:'interface-breakout',params:{port:hp,legs:r.legs,...(join?{}:{speed:`${r.leg}g`})}}],apply:(bb:Board)=>{const y=bb.devices.find(q=>q.id===hd.id);return y?setSplit(bb,y,hp,join?undefined:{legs:r.legs,speed:`${r.leg}g`}):bb;}}});return true;} /* EOS: the port's config moves between the head and lane 1, as typing the speed leaves it */
  const fe=iss.find(i=>i.kind==='fec');if(fe){const ends=[[cb.a.device,cb.a.port],[cb.b.device,cb.b.port]] as const;
   add(x,{layer:'physical',severity:'error',title:fe.title,why:{beginner:'Both ends of a fast link must use the same error-correction (FEC) setting, or they cannot understand each other. Set both to the default (auto).',expert:fe.detail},evidence:[fe.log],targets:ends.map(([dv,p])=>tPort(dv,p)),hop:{device:fe.device,outPort:fe.port},
    fix:{label:'Set FEC back to auto (the optic\'s default) on both ends',intents:ends.map(([dv,p])=>({device:dv,intent:'interface-fec',params:{port:p,mode:'auto'}})),apply:(bb:Board)=>{const y=clone(bb);for(const [dv,p] of ends){const f=y.devices.find(q=>q.id===dv)?.net?.ifaces?.[p] as {fec?:string}|undefined;if(f)delete f.fec;}return y;}}});return true;}
  const op=iss.find(i=>i.kind==='optic');if(op){const od=at(b,op.device)!;const op0=op.port!;const vend=/Unsupported transceiver/.test(op.title);
   add(x,{layer:'physical',severity:'error',title:op.title,why:{beginner:vend?`${od.name} only accepts modules coded for its own brand; this one is not, so the port is shut down.`:`The module needs more power than this port can supply.`,expert:op.detail},evidence:[op.log],targets:[{kind:'optic',deviceId:od.id,slot:op0}],hop:{device:od.id,outPort:op0},
    fix:vend?{label:`Fit a ${(()=>{try{return panelSpec(od).brand.split(/\s/)[0];}catch{return od.name;}})()}-coded module (or enable the platform's unsupported-transceiver override)`,intents:[{device:od.id,intent:'service-unsupported-transceiver',params:{}},{device:od.id,intent:'no-shutdown',params:{port:op0}}],gui:[`Select ${od.name} ${pn(od,op0)} → Optic → choose a vendor-coded module`],apply:edit(od.id,y=>{const yy=y as Device&{opticPn?:Record<string,string>};if(yy.opticPn)delete yy.opticPn[op0];})}
     :{label:'Use a high-power port or a lower-power module',intents:[],gui:[`Move the module to a high-power port, or pick a lower-power optic for ${od.name} ${pn(od,op0)}`]}});return true;}}
 if(/err-disabled|BPDU ?Guard|bpduguard/i.test(why)){const guarded=/on port (\S+)/.exec(why)?.[1];const [gd,gp]=c.errDisabled.has(d.id+'|'+port)?[d,port]:[fd,o.port];void guarded;
  add(x,{layer:'datalink',severity:'error',title:`${gd.name} ${pn(gd,gp)} is err-disabled by BPDU guard`,why:{beginner:`${gd.name} shut this port because another switch is plugged into a port meant only for end devices.`,expert:`BPDU received on a BPDU-guard (PortFast) port → err-disabled.`},evidence:[why],targets:[tPort(gd.id,gp)],hop:{device:gd.id,outPort:gp},
   fix:{label:`Remove PortFast / BPDU guard from the inter-switch port, then recover it`,intents:[{device:gd.id,intent:'bpduguard',params:{port:gp,enable:false}},{device:gd.id,intent:'portfast',params:{port:gp,enable:false}},{device:gd.id,intent:'errdisable-recover',params:{port:gp}}],
    apply:edit(gd.id,y=>{const f=(net(y).ifaces??={})[gp]??={};(f as {portfast?:boolean;bpduguard?:boolean}).portfast=false;(f as {bpduguard?:boolean}).bpduguard=false;})}});return true;}
 const optic=/optic|fib(re|er)|wavelength|SR |LR |single-mode|multimode|no light|LOS|reach/i.test(why);
 const speed=!/^Optic\//.test(why)&&/speed mismatch|duplex mismatch|half duplex/i.test(why);
 add(x,{layer:'physical',severity:'error',title:`${d.name} ${pn(d,port)} ↔ ${fd.name} ${pn(fd,o.port)}: link down — ${why.replace(/\.$/,'')}`,why:{beginner:optic?`The optics or the fibre on this link do not match, so no light gets through.`:speed?`The two ends are set to different speeds, so the link never comes up.`:`The link has no carrier: ${why}`,expert:why},evidence:[why],targets:[{kind:'cable',cableId:cb.id},tPort(d.id,port),tPort(fd.id,o.port)],hop:{device:d.id,outPort:port},
  ...(speed?{fix:{label:'Set both ends to auto speed/duplex',intents:[{device:d.id,intent:'speed-duplex',params:{port,speed:'auto',duplex:'auto'}},{device:fd.id,intent:'speed-duplex',params:{port:o.port,speed:'auto',duplex:'auto'}}],
   apply:(bb:Board)=>{const y=clone(bb);for(const [id,p] of [[d.id,port],[fd.id,o.port]] as const){const dv=y.devices.find(q=>q.id===id);const f=(dv?.net?.ifaces?.[p]) as {speed?:string;duplex?:string}|undefined;if(f){delete f.speed;delete f.duplex;}}return y;}}}:
   optic?{fix:opticFix(b,cb,d,port,fd,o.port,why)}:{})});return true;}

/** a host's own setup: address, mask, gateway, cable — returns its NIC when usable */
/** A host on an 802.1X / MAB port of a switch that cannot authenticate anyone (wrong RADIUS key, dead server, no AAA method …):
    that switch-level fault is the cause of whatever the host cannot do — it leads, once, before any symptom (v49 QA P1-1). */
function nacLead(x:Ctx2,h:Device):boolean{const acc=accessOf(x.b,h);if(!acc)return false;const a=(acc.sw.net?.ifaces?.[acc.port] as {auth?:{control?:string}}|undefined)?.auth;
 if(!a?.control||a.control==='force-authorized')return false;const sw=protocolFaults(x.b,'nac').find(f=>/^nac:(key|dead|svc|sys|aaa):/.test(f.id)&&f.targets.some(t=>(t as {deviceId?:string}).deviceId===acc.sw.id));
 if(!sw)return false;add(x,{...sw,verify:x.verify} as Fault);return true;}
function hostFaults(x:Ctx2,h:Device,dst?:string):L3If|undefined{const {b,c}=x;
 if(h.net?.wifi&&!accessOf(b,h)){if(wifiFault(x,h,h.net.wifi.ssid))return;}
 else if(linkFaults(x,h,(accessOf(b,h)?.hostPort)??nicOf(c,h)?.port??ports(h).find(p=>cableAtP(b,h.id,p)&&!/idrac|ilo|bmc|ipmi|mgmt/i.test(String(p)))??ports(h)[0]))return; /* the data NIC, not the BMC (iDRAC/iLO) port */
 if(nacLead(x,h))return;
 const a=hostAddressOf(h);
 if(!a.ip){add(x,{layer:'network',severity:'error',title:`${h.name} has no IP address`,why:{beginner:`${h.name} needs an address before it can talk to anything (static, or DHCP from a server).`,expert:`${h.name}: no IPv4 address (${a.mode==='dhcp'?'DHCP, no lease':'unset'}).`},evidence:[`${h.name}: IPv4 address — none`],targets:[{kind:'tab',deviceId:h.id,tab:'desktop'}],hop:{device:h.id},...addressFix(c,h)});return;}
 if(dst&&!(a.mask&&sameNet(dst,a.ip,a.mask))){
  if(!a.gateway){add(x,{layer:'network',severity:'error',title:`${h.name} has no default gateway`,why:{beginner:`${dst} is on another network, so ${h.name} must send it to its gateway (the router) — and it has none.`,expert:`${h.name}: ${dst} off-link, no default gateway.`},evidence:[`${h.name}: ${a.ip}/${a.mask?maskLen(a.mask):'?'}, gateway none`],targets:[{kind:'tab',deviceId:h.id,tab:'desktop'}],hop:{device:h.id},...gatewayFix(c,h)});return;}
  if(a.mask&&!sameNet(a.gateway,a.ip,a.mask)){add(x,{layer:'network',severity:'error',title:`${h.name}'s gateway ${a.gateway} is not on its own network (${netOf(a.ip,a.mask)}/${maskLen(a.mask)})`,why:{beginner:`A gateway must be on the same network as the computer. ${a.gateway} is not, so ${h.name} cannot reach it.`,expert:`${h.name}: gateway ${a.gateway} outside ${netOf(a.ip,a.mask)}/${maskLen(a.mask)}.`},evidence:[`${h.name}: ${a.ip}/${maskLen(a.mask)} gw ${a.gateway}`],targets:[{kind:'tab',deviceId:h.id,tab:'desktop'}],hop:{device:h.id},...gatewayFix(c,h)});return;}}
 return nicOf(c,h);}
/** a gateway fix: the router/SVI address in the host's own subnet (prefer the one in its L2 domain) */
function gatewayFix(c:Ctx,h:Device):Pick<Fault,'fix'>{const a=hostAddressOf(h);if(!a.ip||!a.mask)return {};const nic=nicOf(c,h);const reach=nic?l2From(c,nic).got:[];
 const cand=reach.find(i=>!isHostDev(i.dev)&&i.ip&&sameNet(i.ip,a.ip!,a.mask!))??[...c.ifs.values()].flat().find(i=>!isHostDev(i.dev)&&i.ip&&i.mask&&sameNet(i.ip,a.ip!,a.mask!)&&(i.vip||true));
 const vip=reach.find(i=>i.vip&&i.ip&&sameNet(i.ip,a.ip!,a.mask!));const gw=(vip??cand)?.ip;if(!gw)return {};
 return {fix:{label:`Set ${h.name}'s default gateway to ${gw}`,intents:[{device:h.id,intent:'host-ip',params:{ip:a.ip,mask:a.mask,gateway:gw}}],gui:[`${h.name} → Desktop → IP Configuration → Default Gateway ${gw}`],
  apply:edit(h.id,y=>{const n=net(y);if(n.host&&n.host.mode==='static'){n.host={...n.host,gateway:gw};}else if(n.lease){n.lease={...n.lease,gateway:gw};}else n.host={mode:'static',ip:a.ip,mask:a.mask,gateway:gw};})}};}

/** why a host cannot reach its gateway at Layer 2 (VLAN mismatch, trunk, missing VLAN, no gateway at all) */
/** Cable an isolated access switch to its gateway switch: a free uplink-class port at each end, the first cable type that
    lights the link, both ends trunking the host VLAN. undefined when no free port pair works. */
function uplinkFix(b0:Board,sw:Device,gw:Device,vlan:number):((b:Board)=>Board)|undefined{const used=(d:Device)=>new Set(b0.cables.flatMap(cb=>[cb.a.device===d.id?cb.a.port:'',cb.b.device===d.id?cb.b.port:'']).filter(Boolean));
 const free=(d:Device)=>{const u=used(d);const ps=ports(d).filter(p=>!u.has(p)&&!/^Mgmt/i.test(p));return [...ps.filter(p=>/^(Fo|Te|Twe|Hu|Eth|Et|xe|et)/i.test(p)),...ps.filter(p=>!/^(Fo|Te|Twe|Hu|Eth|Et|xe|et)/i.test(p)).reverse()];};
 for(const pa of free(sw).slice(0,4))for(const pz of free(gw).slice(0,6)){const A={device:sw.id,port:pa},Z={device:gw.id,port:pz};let types:CableType[]=[];try{types=cableTypesForPair(b0,A,Z);}catch{continue;}
  for(const t of types){let r;try{r=plugCable(b0,A,Z,t);}catch{continue;}if(!r.board)continue;const nb=r.board;const nc=nb.cables.find(x=>!b0.cables.some(y=>y.id===x.id));if(!nc||!linkDetail(nb,nc).up)continue;
   return (b:Board)=>{const q=plugCable(b,A,Z,t);if(!q.board)return b;const y=clone(q.board);for(const [id,p] of [[sw.id,pa],[gw.id,pz]] as const){const d=y.devices.find(z=>z.id===id)!;d.portProfiles={...(d.portProfiles??{}),[p]:{mode:'trunk',allowed:[vlan]} as never};}return y;};}}
 return undefined;}
function gatewayL2(x:Ctx2,h:Device,nic:L3If,gw:string):boolean{const {b,c}=x;const {got,drops}=l2From(c,nic);if(got.some(i=>i.ip===gw))return false;
 const g=owner(c,gw);const acc=accessOf(b,h);const hv=acc&&isL2Port(acc.sw,acc.port)?portProfile(acc.sw,acc.port):undefined;const hvlan=hv?.mode==='access'?hv.vlan:undefined;
 if(!g&&fhrpVipFaults(x,mm=>mm.members.some(m=>m.vip===gw)||sameNet(gw,mm.subnet,hostAddressOf(h).mask??'255.255.255.0')))return true;
 if(!g){const a=hostAddressOf(h);const l3=b.devices.find(d=>isRouterDev(d)&&d.kind==='switch'&&(c.ifs.get(d.id)??[]).length)??b.devices.find(d=>d.kind==='switch'&&got.some(i=>i.dev.id===d.id));
  add(x,{layer:'network',severity:'error',title:`Nothing answers ${h.name}'s gateway address ${gw}`,why:{beginner:`${h.name} sends off-network traffic to ${gw}, but no router or switch has that address.`,expert:`No interface owns ${gw} (expected an SVI / router interface in ${hvlan!==undefined?`VLAN ${hvlan}`:'this subnet'}).`},evidence:[`no ARP reply for ${gw}`],targets:[tDev(h.id)],hop:{device:h.id},
   ...(l3&&hvlan!==undefined&&a.mask?{fix:{label:`Create the VLAN ${hvlan} gateway ${gw} on ${l3.name}`,intents:[{device:l3.id,intent:'svi',params:{vlan:hvlan,ip:gw,mask:a.mask}},{device:l3.id,intent:'ip-routing',params:{}}],apply:edit(l3.id,y=>{const n=net(y);n.svis={...(n.svis??{}),[String(hvlan)]:{ip:gw,mask:a.mask!}} as never;n.ipRouting=true;})}}:{})});return true;}
 // the access switch has no working uplink at all: a physical cause before any VLAN question
 if(acc){const ups=c.links.filter(l=>(l.a.dev.id===acc.sw.id||l.b.dev.id===acc.sw.id)&&!isHostDev(l.a.dev.id===acc.sw.id?l.b.dev:l.a.dev));
  if(!ups.some(l=>l.up)){const gd=g.dev;add(x,{layer:'physical',severity:'error',title:ups.length?`${acc.sw.name} has no working uplink: ${ups.map(l=>`${l.a.dev.id===acc.sw.id?pn(acc.sw,l.a.port):pn(acc.sw,l.b.port)} ${l.reason??'down'}`).join(', ')}`:`${acc.sw.name} has no uplink cable — ${h.name} cannot reach anything beyond it`,
   why:{beginner:`${h.name}'s switch is not connected to the rest of the network${ups.length?' (its uplinks are down)':''}. Cable it to ${gd.name} (or its distribution switch) and bring the link up.`,expert:ups.length?`all uplinks of ${acc.sw.name} are down`:`no cable from ${acc.sw.name} toward ${gd.name}`},evidence:[`${acc.sw.name}: ${ups.length} uplink(s), none up`],targets:[tDev(acc.sw.id),tDev(gd.id)],hop:{device:acc.sw.id},
   fix:{label:ups.length?`Bring ${acc.sw.name}'s uplink up`:`Cable ${acc.sw.name} to ${gd.name}`,intents:[],gui:[ups.length?`Check the uplink cable/optics of ${acc.sw.name}`:`Builder → Cable: ${acc.sw.name} uplink port → ${gd.name}`],...(!ups.length&&hvlan!==undefined?{apply:uplinkFix(b,acc.sw,gd,hvlan)}:{})}});return true;}}
 // VLAN mismatch: the gateway exists, in another VLAN
 const gv=vlanOfIf(c,g);
 if(acc&&hvlan!==undefined&&gv!==undefined&&gv!==hvlan){const a=hostAddressOf(h);
  const authP=(acc.sw.net?.ifaces?.[acc.port] as {auth?:{control?:string}}|undefined)?.auth;
  if(authP?.control&&authP.control!=='force-authorized'){const sw=protocolFaults(b,'nac').find(f=>/^nac:(key|dead|svc|sys|aaa):/.test(f.id)&&f.targets.some(t=>(t as {deviceId?:string}).deviceId===acc.sw.id));
   if(sw){add(x,{...sw,verify:x.verify} as Fault);return true;} /* the switch cannot authenticate anyone: that is the cause, the fallback VLAN only its symptom */
   add(x,{layer:'service',severity:'error',title:`${h.name} → ${acc.sw.name} ${pn(acc.sw,acc.port)}: 802.1X / MAB put the port in VLAN ${hvlan}, but ${h.name}'s gateway ${gw} is in VLAN ${gv}`,why:{beginner:`This port's VLAN comes from authentication (RADIUS), not from the switch config. Give ${h.name}'s user or MAC VLAN ${gv} on the RADIUS server — don't hard-set the port, that defeats NAC.`,expert:`dynamic VLAN ${hvlan} on an authenticating port; RADIUS Tunnel-Private-Group-ID should be ${gv} for this identity`},evidence:[`${acc.sw.name} ${pn(acc.sw,acc.port)}: VLAN ${hvlan} (from 802.1X / MAB)`,`${gw} is ${g.dev.name} ${g.name} in VLAN ${gv}`],targets:[tPort(acc.sw.id,acc.port),tDev(g.dev.id)],hop:{device:acc.sw.id,inPort:acc.port}});return true;}
  add(x,{layer:'datalink',severity:'error',title:`${h.name} → ${acc.sw.name} ${pn(acc.sw,acc.port)}: access VLAN ${hvlan}, but ${h.name}'s gateway ${gw} is in VLAN ${gv}`,why:{beginner:`${h.name} is plugged into a port in VLAN ${hvlan}, but its network (${a.ip}/${a.mask?maskLen(a.mask):''}) and gateway live in VLAN ${gv}. Put the port in VLAN ${gv}.`,expert:`${acc.sw.name} ${pn(acc.sw,acc.port)} is an access port in VLAN ${hvlan}; ${gw} is on ${g.dev.name} ${g.name} (VLAN ${gv}). Fix: ${say(acc.sw,'access-port',{port:acc.port,vlan:gv},`access VLAN ${gv}`)}.`},
   evidence:[`${acc.sw.name} ${pn(acc.sw,acc.port)}: access VLAN ${hvlan}`,`${gw} is ${g.dev.name} ${g.name} in VLAN ${gv}`],targets:[tPort(acc.sw.id,acc.port),tDev(g.dev.id)],hop:{device:acc.sw.id,inPort:acc.port},
   fix:{label:`Put ${acc.sw.name} ${pn(acc.sw,acc.port)} in VLAN ${gv}`,intents:[{device:acc.sw.id,intent:'access-port',params:{port:acc.port,vlan:gv}}],apply:edit(acc.sw.id,y=>{y.portProfiles={...y.portProfiles,[acc.port]:{mode:'access',vlan:gv}};})}});return true;}

 // the VLAN must be carried on every switch-to-switch link between the host's switch and the gateway: find the first that does not
 if(acc&&hvlan!==undefined){const miss=vlanPathGap(b,acc.sw,g.dev,hvlan);if(miss){const {a,ap,z,zp}=miss;const fixes:FixIntent[]=[];const applies:((bb:Board)=>Board)[]=[];
   for(const [sd,sp] of [[a,ap],[z,zp]] as const){if(sd.kind!=='switch'||!isL2Port(sd,sp))continue;const pr=portProfile(sd,sp);if(pr.mode!=='trunk'||pr.allowed.includes(hvlan))continue;const vlans=[...new Set([...pr.allowed,hvlan])].sort((p,q)=>p-q);
    fixes.push({device:sd.id,intent:'trunk-port',params:{port:sp,vlans}});applies.push(edit(sd.id,y=>{y.portProfiles={...y.portProfiles,[sp]:{mode:'trunk',allowed:vlans}};}));}
   const [bd,bp]=a.kind==='switch'&&isL2Port(a,ap)&&portProfile(a,ap).mode==='trunk'&&!(portProfile(a,ap) as {allowed:number[]}).allowed.includes(hvlan)?[a,ap]:[z,zp];
   add(x,{layer:'datalink',severity:'error',title:`Trunk ${bd.name} ${pn(bd,bp)} does not allow VLAN ${hvlan}`,why:{beginner:`The link between ${a.name} and ${z.name} carries a list of VLANs, and VLAN ${hvlan} (${h.name}'s) is not on it — so ${h.name}'s traffic never reaches its gateway on ${g.dev.name}.`,expert:`${a.name} ${pn(a,ap)} ↔ ${z.name} ${pn(z,zp)}: VLAN ${hvlan} is not in the trunk's allowed list. Fix: ${say(bd,'trunk-port',{port:bp,vlans:[...((portProfile(bd,bp) as {allowed?:number[]}).allowed??[]),hvlan]},`allow VLAN ${hvlan}`)}.`},evidence:[`${bd.name} ${pn(bd,bp)} allowed VLANs: ${(portProfile(bd,bp) as {allowed?:number[]}).allowed?.join(',')??'—'}`],targets:[tPort(a.id,ap),tPort(z.id,zp)],hop:{device:bd.id,outPort:bp},
    ...(fixes.length?{fix:{label:`Allow VLAN ${hvlan} on ${a.name} ${pn(a,ap)} ↔ ${z.name} ${pn(z,zp)}`,intents:fixes,apply:(bb:Board)=>applies.reduce((q,f)=>f(q),bb)}}:{})});return true;}}
 // a Layer 2 obstacle on the way (trunk, VLAN database, STP-blocked isolation)
 const tr=drops.find(d=>/trunk does not allow VLAN (\d+)/.test(d.reason));
 if(tr){const v=Number(/VLAN (\d+)/.exec(tr.reason)![1]);const sd=at(b,tr.device)!;const port=tr.port!;const pr=portProfile(sd,port);const vlans=[...new Set([...(pr.mode==='trunk'?pr.allowed:[]),v])].sort((p,q)=>p-q);
  add(x,{layer:'datalink',severity:'error',title:`Trunk ${sd.name} ${pn(sd,port)} does not allow VLAN ${v}`,why:{beginner:`The link between the switches carries a list of VLANs, and VLAN ${v} is not on it — so ${h.name}'s frames stop here.`,expert:`${sd.name} ${pn(sd,port)}: VLAN ${v} is not in the trunk's allowed list. Fix: ${say(sd,'trunk-port',{port,vlans},`allow VLAN ${v}`)}.`},evidence:[tr.reason],targets:[tPort(sd.id,port)],hop:{device:sd.id,inPort:port},
   fix:{label:`Allow VLAN ${v} on ${sd.name} ${pn(sd,port)}`,intents:[{device:sd.id,intent:'trunk-port',params:{port,vlans,native:pr.mode==='trunk'?(sd.net?.ifaces?.[port]?.nativeVlan??1):1}}],apply:edit(sd.id,y=>{y.portProfiles={...y.portProfiles,[port]:{mode:'trunk',allowed:vlans}};})}});
  // the far end of that trunk must allow it too
  const cb=cableAtP(b,sd.id,port);if(cb){const o=farOf(cb,sd.id,port);const od=at(b,o.device);if(od?.kind==='switch'&&isL2Port(od,o.port)){const op=portProfile(od,o.port);if(op.mode==='trunk'&&!op.allowed.includes(v)){const ov=[...new Set([...op.allowed,v])].sort((p,q)=>p-q);
   add(x,{layer:'datalink',severity:'error',title:`Trunk ${od.name} ${pn(od,o.port)} does not allow VLAN ${v} either`,why:{beginner:`Both ends of a trunk must carry the VLAN.`,expert:`${od.name} ${pn(od,o.port)}: VLAN ${v} is not in the allowed list. Fix: ${say(od,'trunk-port',{port:o.port,vlans:ov},`allow VLAN ${v}`)}.`},evidence:[`allowed ${op.allowed.join(',')}`],targets:[tPort(od.id,o.port)],hop:{device:od.id,inPort:o.port},fix:{label:`Allow VLAN ${v} on ${od.name} ${pn(od,o.port)}`,intents:[{device:od.id,intent:'trunk-port',params:{port:o.port,vlans:ov}}],apply:edit(od.id,y=>{y.portProfiles={...y.portProfiles,[o.port]:{mode:'trunk',allowed:ov}};})}});}}}
  return true;}
 const db=drops.find(d=>/is not in .*VLAN database/.test(d.reason));
 if(db){const v=Number(/VLAN (\d+)/.exec(db.reason)![1]);const sd=at(b,db.device)!;
  add(x,{layer:'datalink',severity:'error',title:`${sd.name}: VLAN ${v} does not exist (deleted or never created)`,why:{beginner:`${sd.name} has no VLAN ${v}, so its ports in that VLAN stay inactive.`,expert:db.reason},evidence:[db.reason],targets:[tDev(sd.id)],hop:{device:sd.id},
   fix:{label:`Create VLAN ${v} on ${sd.name}`,intents:[{device:sd.id,intent:'vlan',params:{vlan:v,name:`VLAN${String(v).padStart(4,'0')}`}}],apply:edit(sd.id,y=>{const n=net(y);n.vlans={...(n.vlans??{}),[String(v)]:`VLAN${String(v).padStart(4,'0')}`};const r=(n as {vlansRemoved?:number[]}).vlansRemoved;if(r)(n as {vlansRemoved?:number[]}).vlansRemoved=r.filter(q=>q!==v);})}});return true;}
 if(drops.length){const d0=drops[0];const sd=at(b,d0.device);add(x,{layer:'datalink',severity:'error',title:`${h.name} cannot reach its gateway ${gw} at Layer 2: ${d0.reason}`,why:{beginner:`Frames from ${h.name} stop at ${sd?.name??'a switch'} before reaching the gateway.`,expert:d0.reason},evidence:drops.slice(0,3).map(d=>d.reason),targets:sd?[d0.port?tPort(sd.id,d0.port):tDev(sd.id)]:[],hop:{device:d0.device,inPort:d0.port}});return true;}
 add(x,{layer:'datalink',severity:'error',title:`${h.name} is not in the same Layer 2 network as its gateway ${gw} (${g.dev.name} ${g.name})`,why:{beginner:`There is no switched path from ${h.name} to ${g.dev.name}.`,expert:`ARP for ${gw} from ${h.name} reaches no interface owning it.`},evidence:[`broadcast from ${h.name} reaches: ${got.map(i=>`${i.dev.name} ${i.name}`).slice(0,5).join(', ')||'nothing'}`],targets:[tDev(h.id),tDev(g.dev.id)],hop:{device:h.id}});return true;}

// ------------------------------------------------------------------ FHRP
/** HSRP/VRRP peers with different virtual IPs: which member is wrong (not the VIP the hosts use / the majority), and the fix */
/** a gateway interface as the device itself names it: IOS/EOS Vlan20, NX-OS Vlan20, Junos irb.20, AOS-CX vlan20, Cumulus vlan20; routed ports by CLI name */
function gwIfName(d:Device|undefined,m:{iface:string;port?:string;vlan?:number}):string{if(!d)return m.iface;if(m.vlan===undefined)return m.port?pn(d,m.port):m.iface;
 const f=String(cliFlavor(d));return f==='junos'?`irb.${m.vlan}`:f==='aruba'||f==='aoscx'?`vlan${m.vlan}`:f==='nvue'||f==='cumulus'?`vlan${m.vlan}`:f==='fortios'?`vlan${m.vlan}`:`Vlan${m.vlan}`;}
function fhrpVipFaults(x:Ctx2,filter:(m:ReturnType<typeof fhrpVipMismatches>[number])=>boolean):boolean{const {b,c}=x;let any=false;
 for(const mm of fhrpVipMismatches(b).filter(filter)){const [net0,]=[mm.subnet];
  const hostGw=new Map<string,number>();for(const h of b.devices.filter(d=>isHostDev(d))){const g=hostAddressOf(h).gateway;if(g&&mm.members.some(m=>sameNet(g,m.vip,'255.255.255.255')||m.vip===g))hostGw.set(g,(hostGw.get(g)??0)+1);}
  const votes=new Map<string,number>();for(const m of mm.members)votes.set(m.vip,(votes.get(m.vip)??0)+1+(hostGw.get(m.vip)??0)*10);
  const right=[...votes].sort((p,q)=>q[1]-p[1])[0][0];const wrong=mm.members.filter(m=>m.vip!==right);void net0;
  const act=mm.members.find(m=>(c.ifs.get(m.device)??[]).some(i=>i.vip&&i.ip===m.vip));const P=mm.proto==='hsrp'?'HSRP':'VRRP';const N=(id:string)=>at(b,id)?.name??id;
  const title=`${P} group ${mm.group}: ${mm.members.map(m=>`${N(m.device)} VIP ${m.vip.split('.').slice(-1)[0]==='0'?m.vip:'.'+m.vip.split('.').pop()}`).join(' vs ')} — split`;
  add(x,{layer:'network',severity:'error',title,why:{beginner:`The routers sharing the default gateway disagree on its address. ${act?`${N(act.device)} is active and answers ${act.vip}`:'Only one address is answered'}; ${wrong.map(w=>`${N(w.device)} has ${w.vip}`).join(', ')}, so if the active router fails, hosts using ${right} lose their gateway.`,expert:`${mm.subnet}: ${P} group ${mm.group} virtual IPs differ (${mm.members.map(m=>`${N(m.device)} ${gwIfName(at(b,m.device),m)} ${m.vip}`).join(', ')}) — ${mm.proto==='hsrp'?'%HSRP-4-DIFFVIP1 on the standby':'VRRP address-list mismatch'}; hosts use ${right}.`},
   evidence:mm.members.map(m=>`${N(m.device)} ${gwIfName(at(b,m.device),m)}: ${mm.proto==='hsrp'?'standby':'vrrp'} ${mm.group} ${mm.proto==='hsrp'?'ip ':''}${m.vip} (priority ${m.priority})`),targets:mm.members.map(m=>tDev(m.device)),hop:{device:wrong[0].device},
   fix:{label:`Set ${P} group ${mm.group} VIP to ${right} on ${wrong.map(w=>`${N(w.device)} ${gwIfName(at(b,w.device),w)}`).join(' and ')}`,intents:wrong.map(w=>({device:w.device,intent:mm.proto==='hsrp'?'hsrp':'vrrp',params:{...(w.vlan!==undefined?{vlan:w.vlan}:{port:w.port}),group:Number(mm.group),vip:right,...(w.priority!==100?{priority:w.priority}:{})}} /* the group's virtual IP only — never the interface's own address */)),
    apply:(bb:Board)=>{let y=bb;for(const w of wrong)y=edit(w.device,d=>{const sb=w.vlan!==undefined?(d.net!.svis![String(w.vlan)] as {standby?:Record<string,{ip?:string}>}).standby:(d.net!.ifaces![w.port!] as {standby?:Record<string,{ip?:string}>}).standby;if(sb?.[mm.group])sb[mm.group].ip=right;})(y);return y;}}});any=true;}
 return any;}
// ------------------------------------------------------------------ routing / OSPF
/** OSPF neighbors that should form on a device's segments but do not, with the cause */
export function ospfIssues(c:Ctx,d:Device):{me:L3If;peer:L3If;cause:string;fix?:Fault['fix'];title:string}[]{const out:ReturnType<typeof ospfIssues>=[];if(!d.net?.ospf)return out;
 const mtuOf=(i:L3If)=>{const v=/^Vlan(\d+)$/i.exec(i.name)?.[1];return (v?(i.dev.net?.svis?.[v] as {mtu?:number}|undefined)?.mtu:i.port?(i.dev.net?.ifaces?.[i.port] as {mtu?:number}|undefined)?.mtu:undefined)??1500;};
 for(const i of c.ifs.get(d.id)??[]){if(!i.ip||!i.mask||!i.up||i.vip||i.kind==='loop')continue;const aMe=ospfArea(d,i);
  const heard=l2From(c,i).got.filter(o=>o.dev.id!==d.id&&isRouterDev(o.dev)&&o.ip&&!o.vip&&sameNet(o.ip,i.ip!,i.mask!));
  for(const o of heard){const has=(c.adj.get(d.id)??[]).some(a=>a.me.key===i.key&&a.nbr.key===o.key);if(has)continue;const aO=o.dev.net?.ospf?ospfArea(o.dev,o):undefined;
   if(aMe===undefined&&aO===undefined)continue;
   if(aMe===undefined||aO===undefined){const [nd,ni]=aMe===undefined?[d,i]:[o.dev,o];const m=ni.mask!;const a0=aMe??aO!;
    out.push({me:i,peer:o,title:`OSPF is not enabled on ${nd.name} ${ni.name}`,cause:`${nd.name} ${ni.name} (${ni.ip}) is not covered by an OSPF network statement`,fix:{label:`Add ${netOf(ni.ip!,m)} ${wild(m)} area ${a0} to OSPF on ${nd.name}`,intents:[{device:nd.id,intent:'ospf',params:{area:a0,networks:[{network:netOf(ni.ip!,m),wildcard:wild(m),area:a0}]}}],apply:edit(nd.id,y=>{const os=y.net!.ospf!;os.networks=[...(os.networks??[]),{net:netOf(ni.ip!,m),wildcard:wild(m),area:a0}];})}});continue;}
   if((isPassive(o.dev,o)||isPassive(d,i))&&(c.adj.get(d.id)??[]).some(a=>a.nbr.dev.id===o.dev.id))continue; /* passive on purpose: they are already neighbors over another link */
   if(isPassive(o.dev,o)||isPassive(d,i)){const [pd,pi]=isPassive(d,i)?[d,i]:[o.dev,o];out.push({me:i,peer:o,title:`${pd.name} ${pi.name} is OSPF passive`,cause:`${pd.name} ${pi.name} is passive, so it sends no hellos — ${say(pd,'ospf-passive-off',{port:pi.port??pi.name},'turn passive off')}`,fix:{label:`Let ${pd.name} ${pi.name} send OSPF hellos (not passive)`,intents:[{device:pd.id,intent:'ospf-passive-off',params:{port:pi.port??pi.name}}],apply:edit(pd.id,y=>{const os=y.net!.ospf!;os.passive=(os.passive??[]).filter(p=>![pi.name,shortIf(pi.name),pi.port].map(q=>String(q).toLowerCase()).includes(p.toLowerCase()));})}});continue;}
   if(aMe!==aO){out.push({me:i,peer:o,title:`OSPF area mismatch on ${d.name} ${i.name} (area ${aMe}) ↔ ${o.dev.name} ${o.name} (area ${aO})`,cause:`hellos carry different area IDs (${aMe} vs ${aO})`,fix:{label:`Put ${o.dev.name} ${o.name} in area ${aMe}`,intents:[{device:o.dev.id,intent:'ospf',params:{area:aMe,networks:[{network:netOf(o.ip!,o.mask!),wildcard:wild(o.mask!),area:aMe}]}}],apply:edit(o.dev.id,y=>{const os=y.net!.ospf!;os.networks=(os.networks??[]).map(n=>sameNet(o.ip!,n.net,n.wildcard.split('.').map(q=>String(255-Number(q))).join('.'))?{...n,area:aMe!}:n);})}});continue;}
   const m1=mtuOf(i),m2=mtuOf(o);if(m1!==m2){const [hd,hi,lo]=m1>m2?[d,i,m2]:[o.dev,o,m1];out.push({me:i,peer:o,title:`OSPF neighbor ${d.name} ↔ ${o.dev.name} stuck in EXSTART/EXCHANGE: MTU mismatch ${m1} vs ${m2}`,cause:`interface MTU ${m1} on ${d.name} ${i.name} vs ${m2} on ${o.dev.name} ${o.name}: database description packets are rejected`,
     fix:{label:`Set MTU ${lo} on ${hd.name} ${hi.name} (or ignore MTU in OSPF on both ends)`,intents:[{device:hd.id,intent:'interface-mtu',params:{port:hi.port??hi.name,mtu:lo}}],apply:edit(hd.id,y=>{const f=(net(y).ifaces??={})[hi.port!]??={};(f as {mtu?:number}).mtu=lo;})}});continue;}
   if(o.mask!==i.mask){out.push({me:i,peer:o,title:`OSPF subnet mask mismatch ${d.name} ${i.name} /${maskLen(i.mask!)} ↔ ${o.dev.name} ${o.name} /${maskLen(o.mask!)}`,cause:'hello network mask differs'});continue;}}}
 return out;}
/** next hop from `d` toward the subnet owning `ip`: BFS over routers sharing connected subnets */
function nextHopToward(c:Ctx,d:Device,ip:string):{nh:string;via:Device}|undefined{const R=c.b.devices.filter(x=>isRouterDev(x)||x.kind==='router'||x.kind==='firewall');
 const ownsNet=(x:Device)=>(c.ifs.get(x.id)??[]).some(i=>i.ip&&i.mask&&i.up&&sameNet(ip,i.ip,i.mask));
 const nb=(x:Device)=>{const out:{dev:Device;ip:string}[]=[];for(const i of c.ifs.get(x.id)??[]){if(!i.ip||!i.mask||!i.up||i.kind==='loop')continue;for(const y of R){if(y.id===x.id)continue;const o=(c.ifs.get(y.id)??[]).find(k=>k.ip&&k.up&&!k.vip&&k.mask&&sameNet(k.ip,i.ip!,i.mask!));if(o)out.push({dev:y,ip:o.ip!});}}return out;};
 const prev=new Map<string,{from:string;ip:string}>();const q=[d.id];const seen=new Set([d.id]);
 while(q.length){const id=q.shift()!;const x=at(c.b,id)!;if(id!==d.id&&ownsNet(x)){let cur=id,step=prev.get(cur)!;while(step.from!==d.id){cur=step.from;step=prev.get(cur)!;}return {nh:step.ip,via:at(c.b,cur)!};}
  for(const n of nb(x))if(!seen.has(n.dev.id)){seen.add(n.dev.id);prev.set(n.dev.id,{from:id,ip:n.ip});q.push(n.dev.id);}}
 return undefined;}
/** Is the missing route explained by links that are down? Try bringing every admin-shut routed port (and any down link
    between routers) back: when the route to dst then exists, report each such port as the physical cause with a no-shutdown fix. */
function downLinkCause(x:Ctx2,d:Device,dst:string,hop?:Fault['hop']):boolean{const {b,c}=x;
 const shut:{dev:Device;port:string;peer?:Device}[]=[];
 for(const l of c.links){if(l.up)continue;for(const [me,them] of [[l.a,l.b],[l.b,l.a]] as const){if(isHostDev(me.dev)||!me.dev.disabled.includes(me.port))continue;shut.push({dev:me.dev,port:me.port,peer:them.dev});}}
 if(!shut.length)return false;
 const restore=(bb:Board,list:typeof shut)=>{const y=clone(bb);for(const s0 of list){const t=y.devices.find(q=>q.id===s0.dev.id);if(t)t.disabled=t.disabled.filter(p=>p!==s0.port);}return y;};
 const routed=(bb:Board)=>{try{const c2=buildCtx(bb);const dd=at(bb,d.id);if(!dd)return false;return !!lookupRoute(c2,dd,dst);}catch{return false;}};
 if(!routed(restore(b,shut)))return false;
 /* the smallest set that matters: ports whose restoration alone brings the route back; else all of them together */
 const each=shut.filter(s0=>routed(restore(b,[s0])));const need=each.length?each:shut;
 for(const s0 of need){const pnm=pn(s0.dev,s0.port);
  add(x,{layer:'physical',severity:'error',title:`${s0.dev.name} ${pnm}${s0.peer?` (to ${s0.peer.name})`:''} is administratively down — ${d.name} loses its route to ${dst}`,
   why:{beginner:`The link from ${s0.dev.name} toward ${s0.peer?.name??'its neighbour'} has been switched off (shutdown), so the route to ${dst} disappears. Turn the port back on — adding a static route would not help, the path itself is down.`,
    expert:`${s0.dev.name} ${pnm} admin down; with it up, ${d.name} learns ${dst} again (${say(s0.dev,'no-shutdown',{port:s0.port},'no shutdown')}).`},
   evidence:[`${d.name}: no route to ${dst}`,`${s0.dev.name} ${pnm}: administratively down`],targets:[tPort(s0.dev.id,s0.port),tDev(d.id)],hop:hop??{device:s0.dev.id,outPort:s0.port},
   fix:{label:`Enable ${s0.dev.name} ${pnm}`,intents:[{device:s0.dev.id,intent:'no-shutdown',params:{port:s0.port}}],apply:edit(s0.dev.id,y=>{y.disabled=y.disabled.filter(q=>q!==s0.port);})}});}
 return true;}
function routeFaults(x:Ctx2,d:Device,dst:string,hop?:Fault['hop']):void{const {c}=x;
 for(const iss of ospfIssues(c,d))add(x,{layer:'network',severity:'error',title:`${d.name} has no route to ${dst}: ${iss.title}`,why:{beginner:`${d.name} would learn the way to ${dst} from its neighbor ${iss.peer.dev.name}, but they never become OSPF neighbors: ${iss.cause}.`,expert:iss.cause},evidence:[`${d.name}: no route to ${dst}`,`OSPF ${d.name} ${iss.me.name} ↔ ${iss.peer.dev.name} ${iss.peer.name}: not FULL`],targets:[tDev(d.id),tDev(iss.peer.dev.id)],hop:hop??{device:d.id},...(iss.fix?{fix:iss.fix}:{})});
 if(x.out.length)return;
 // the remote router does not advertise the destination network
 const ow=[...c.ifs.values()].flat().find(i=>!isHostDev(i.dev)&&i.ip&&i.mask&&!i.vip&&i.kind!=='loop'&&sameNet(dst,i.ip,i.mask))??owner(c,dst); /* the router that owns the destination network */
 if(ow&&d.net?.ospf&&ow.dev.net?.ospf&&ospfArea(ow.dev,ow)===undefined&&ow.dev.id!==d.id){const m=ow.mask!;const a0=ow.dev.net.ospf.networks?.[0]?.area??0;
  add(x,{layer:'network',severity:'error',title:`${ow.dev.name} does not advertise ${netOf(ow.ip!,m)}/${maskLen(m)} into OSPF`,why:{beginner:`${ow.dev.name} knows the network ${dst} is on, but never tells the other routers about it.`,expert:`${ow.dev.name} ${ow.name} not matched by any OSPF network statement.`},evidence:[`${d.name}: no route to ${dst}`,`${ow.dev.name}: network ${netOf(ow.ip!,m)} not in OSPF`],targets:[tDev(ow.dev.id)],hop:hop??{device:d.id},
   fix:{label:`Advertise ${netOf(ow.ip!,m)} ${wild(m)} area ${a0} on ${ow.dev.name}`,intents:[{device:ow.dev.id,intent:'ospf',params:{area:a0,networks:[{network:netOf(ow.ip!,m),wildcard:wild(m),area:a0}]}}],apply:edit(ow.dev.id,y=>{const os=y.net!.ospf!;os.networks=[...(os.networks??[]),{net:netOf(ow.ip!,m),wildcard:wild(m),area:a0}];})}});return;}
 if(downLinkCause(x,d,dst,hop))return; /* a shut / failed link on the way: that is the cause, a static route would only paper over it */
 const nh=nextHopToward(c,d,dst);const om=ow?.mask??'255.255.255.0';const pfx=netOf(dst,om);
 add(x,{layer:'network',severity:'error',title:`${d.name} has no route to ${dst}`,why:{beginner:`${d.name} does not know where the network ${pfx}/${maskLen(om)} is${nh?` — it is reached through ${nh.via.name} (${nh.nh})`:''}. Add a route or run a routing protocol.`,expert:`${d.name}: no RIB entry for ${dst}${nh?`; next hop ${nh.nh} (${nh.via.name})`:''}.`},evidence:[`${d.name}: % Network not in table (${dst})`],targets:[tDev(d.id)],hop:hop??{device:d.id},
  ...(nh?{fix:{label:`Add a static route to ${pfx}/${maskLen(om)} via ${nh.nh} on ${d.name}`,intents:[{device:d.id,intent:'static-route',params:{prefix:pfx,mask:om,nextHop:nh.nh}}],apply:edit(d.id,y=>{const n=net(y);n.routes=[...(n.routes??[]),{prefix:pfx,mask:om,nextHop:nh.nh}];})}}:{})});}

// ------------------------------------------------------------------ classify an engine failure
function classify(x:Ctx2,r:SimResult,src:Device,dst:string){const {b,c}=x;const why=decisive(r);if(!why)return;const d=why.device?at(b,why.device):undefined;const hop={device:why.device??src.id,...(why.port?{inPort:why.port}:{})};const R=why.reason;
 let m:RegExpExecArray|null;
 if((m=/no route to (\S+) in the routing table/.exec(R))&&d){
  // a provider/internet router dropping a private source: NAT missing at the edge
  /* who dropped what: a private destination at the provider is either an untranslated request (NAT missing) or a reply the
     edge un-NATed and then sent back out its default route because it has no return route to that inside network */
  if(isInternetNode(c,d)&&isPriv(m[1])){const evs=r.events;const di=evs.map(e=>e.device===d.id&&e.action==='drop'&&/no route to/.test(e.reason??'')).lastIndexOf(true);const de=evs[di];
   const sm=/(\d+\.\d+\.\d+\.\d+) → (\d+\.\d+\.\d+\.\d+)/.exec(de?.summary??'');const pktSrc=sm?.[1];
   /* the request reached the provider with a private source → nothing translated it (NAT missing), whatever the reply then did */
   const untranslated=evs.some(e=>{const dv=at(b,e.device);if(!dv||!isInternetNode(c,dv)||e.action!=='receive')return false;const q=/(\d+\.\d+\.\d+\.\d+) → /.exec(e.summary??'');return !!q&&isPriv(q[1]);});
   if(pktSrc&&!isPriv(pktSrc)&&!untranslated){const sender=[...evs.slice(0,di)].reverse().find(e=>e.device!==d.id&&(e.action==='send'||e.action==='forward'));const edge=sender?at(b,sender.device):undefined;
    if(edge&&!isInternetNode(c,edge)){const before=x.out.length;routeFaults(x,edge,m[1],{device:edge.id});for(const f of x.out.slice(before)){f.why={beginner:`The reply from the internet gets back to ${edge.name} and is translated back to ${m[1]}, but ${edge.name} has no route to that inside network, so it sends the reply back out to the internet, where it dies. NAT is working — the return route is missing.`,expert:`${edge.name}: NAT un-translates the reply to ${m[1]} and then has no RIB entry for it — the default route points it back to ${d.name} (${R}). ${f.why.expert}`};f.evidence=[...f.evidence,`${d.name}: ${R} (a reply from ${pktSrc})`];}return;}}}
  if(isInternetNode(c,d)&&isPriv(hostAddressOf(src).ip??'')&&!isPriv(dst)){natFault(x,src,d,R);return;}
  if(isInternetNode(c,d)&&isPriv(m[1])){const path=pathOf(r)??[];const cand=[...path].reverse().map(p=>at(b,p.device)).filter((dv):dv is Device=>!!dv&&!isInternetNode(c,dv)&&!isHostDev(dv));const edgeId=(cand.find(dv=>dv.kind==='router'||dv.kind==='firewall')??cand[0])?.id;const edge=edgeId?at(b,edgeId):undefined;
   add(x,{layer:'network',severity:'error',title:`${edge?.name??'The edge'} sends traffic for the private network ${m[1]} to the internet (${d.name}) instead of a VPN / private route`,why:{beginner:`${m[1]} is a private address at another site. The internet cannot deliver it — ${edge?.name??'the edge'} needs a route for that site through the VPN tunnel (or SD-WAN overlay).`,expert:`${d.name}: ${R}. ${edge?.name??'edge'} matches its default route for ${m[1]}; add a route via the tunnel / hub.`},evidence:[R],targets:edge?[tDev(edge.id)]:[tDev(d.id)],hop:{device:edge?.id??d.id}});return;}
  routeFaults(x,d,m[1],hop);return;}
 if((m=/denied by ACL (\S+)(?:.* on (\S+) (in|out))?/.exec(R))&&d){const acl=m[1];const ifn=m[2];const dir=(m[3]??'in') as 'in'|'out';
  const port=Object.entries(d.net?.ifaces??{}).find(([p,f])=>(f as {aclIn?:string;aclOut?:string})[dir==='in'?'aclIn':'aclOut']===acl&&(!ifn||[pn(d,p),ifName(d,p),p].some(q=>q.toLowerCase()===ifn.toLowerCase())))?.[0];
  const svi=!port?Object.entries(d.net?.svis??{}).find(([,s])=>(s as {aclIn?:string;aclOut?:string})[dir==='in'?'aclIn':'aclOut']===acl)?.[0]:undefined;
  add(x,{layer:'policy',severity:'error',title:`${d.name}: access list ${acl} blocks this traffic${ifn?` (${ifn} ${dir})`:''}`,why:{beginner:`${d.name} has a filter (access list ${acl}) that throws this traffic away. Change the list to permit it, or remove it from the interface.`,expert:R},evidence:[R],targets:[port?tPort(d.id,port):tDev(d.id)],hop,
   fix:{label:`Remove access list ${acl} from ${port?pn(d,port):svi?`Vlan${svi}`:'the interface'} (${dir}) — or add a permit line before the deny`,intents:[{device:d.id,intent:'acl-remove',params:{port:port??(svi?`Vlan${svi}`:ifn),dir,aclName:acl}}],
    apply:edit(d.id,y=>{if(port){const f=y.net!.ifaces![port] as {aclIn?:string;aclOut?:string};delete f[dir==='in'?'aclIn':'aclOut'];}else if(svi){const s=y.net!.svis![svi] as {aclIn?:string;aclOut?:string};delete s[dir==='in'?'aclIn':'aclOut'];}})}});return;}
 /* host firewall (ufw / firewalld / Windows Defender Firewall) drops the traffic at the destination host (or the sender's own egress) */
 if((m=/denied by (Windows Defender Firewall|host firewall \(ufw\/firewalld\)) on (\S+): .* — (ICMP echo|TCP (\d+)|UDP (\d+)) (from|to) (\S+)/.exec(R))&&d){const dir=m[6]==='from'?'in':'out';const proto=m[3]==='ICMP echo'?'icmp':m[4]?'tcp':'udp';const port=Number(m[4]??m[5])||undefined;
  const win=/Windows/.test(m[1]);const what=proto==='icmp'?'ping (ICMP echo)':`${proto.toUpperCase()} ${port}`;
  const rule={dir,proto,...(port?{port}:{}),action:'allow',name:`Allow ${what}`} as const;
  add(x,{layer:'policy',severity:'error',title:`${d.name}: its ${m[1]} blocks ${what} ${dir==='in'?'coming in':'going out'}`,why:{beginner:`${d.name} itself throws this traffic away — its own firewall has no rule letting ${what} ${dir==='in'?'in':'out'}. The network is fine; open the port on the host.`,expert:R},evidence:[R],targets:[tDev(d.id)],hop,
   fix:{label:`Allow ${what} ${dir==='in'?'inbound':'outbound'} in ${d.name}'s firewall`,intents:[{device:d.id,intent:'host-firewall-allow',params:{...rule}}],
    gui:[win?`${d.name} → Windows Defender Firewall → ${dir==='in'?'Inbound':'Outbound'} Rules → New Rule → ${proto==='icmp'?'Custom: ICMPv4 Echo Request':`Port ${proto.toUpperCase()} ${port}`} → Allow`:`${d.name} → ${proto==='icmp'?'ufw allow proto icmp (or firewall-cmd --add-icmp-block-inversion)':`sudo ufw allow ${port}/${proto}  (firewalld: sudo firewall-cmd --add-port=${port}/${proto} --permanent && sudo firewall-cmd --reload)`}`],
    apply:edit(d.id,y=>{const n=y.net as {hostFirewall?:{rules:unknown[]}};if(n.hostFirewall)n.hostFirewall.rules=[{...rule},...(n.hostFirewall.rules??[])];})}});return;}
 if((m=/egress interface (\S+) is down/.exec(R))&&d){const i=(c.ifs.get(d.id)??[]).find(k=>k.name===m![1]);if(i?.port&&linkFaults(x,d,i.port))return;}
 if(/powered off/.test(R)&&d){linkFaults(x,d,ports(d)[0]);return;}
 if(/PORT_SECURITY|port-security/i.test(R)&&d){const port=why.port??'';add(x,{layer:'datalink',severity:'error',title:`${d.name} ${pn(d,port)}: port security violation`,why:{beginner:`${d.name} only allows a set number of devices on this port, and a new one appeared.`,expert:R},evidence:[R],targets:[tPort(d.id,port)],hop,fix:{label:`Raise the maximum MAC addresses on ${pn(d,port)} and recover the port`,intents:[{device:d.id,intent:'port-security',params:{port,maxMac:4}},{device:d.id,intent:'errdisable-recover',params:{port}}],apply:edit(d.id,y=>{const f=y.net?.ifaces?.[port] as {portSecurity?:{max?:number}}|undefined;if(f?.portSecurity)f.portSecurity.max=Math.max(4,(f.portSecurity.max??1)+2);})}});return;}
 if(/DHCP snooping/i.test(R)&&d){const port=why.port??'';add(x,{layer:'datalink',severity:'error',title:`${d.name}: DHCP snooping drops the server's reply on ${pn(d,port)} (untrusted)`,why:{beginner:`${d.name} protects against fake DHCP servers and does not trust the port the real server is on.`,expert:R},evidence:[R],targets:[tPort(d.id,port)],hop,fix:{label:`Trust ${d.name} ${pn(d,port)} for DHCP snooping`,intents:[{device:d.id,intent:'dhcp-snooping-trust',params:{port}}],apply:edit(d.id,y=>{const f=(net(y).ifaces??={})[port]??={};(f as {dhcpTrust?:boolean}).dhcpTrust=true;})}});return;}
 if(/TTL exceeded/.test(R)){add(x,{layer:'network',severity:'error',title:`Routing loop toward ${dst}`,why:{beginner:`Two routers keep sending the packet back and forth until it expires.`,expert:R},evidence:[R],targets:d?[tDev(d.id)]:[],hop});return;}
 if((m=/ARP incomplete for (?:next hop )?(\S+)/i.exec(R))&&d){const tgt=m[1];const o=owner(c,tgt);
  /* the far host cannot answer ARP: diagnose that host's own side (its port, VLAN, trunks to its gateway) */
  if(o&&isHostDev(o.dev)){const before=x.out.length;const nic=hostFaults(x,o.dev,undefined);const gw=hostAddressOf(o.dev).gateway;if(x.out.length>before)return;if(nic&&gw&&gatewayL2(x,o.dev,nic,gw))return;}}
 if((m=/next hop (\S+) .*unreachable|ARP for (\S+) was unresolved|ARP incomplete for (?:next hop )?(\S+)|Destination host unreachable|no ARP reply/i.exec(R))&&d){const tgt=m[1]??m[2]??m[3];const eg=(c.ifs.get(d.id)??[]).find(i=>i.ip&&i.mask&&tgt&&sameNet(tgt,i.ip,i.mask));
  if(eg?.port&&linkFaults(x,d,eg.port))return;
  if(eg&&tgt){const o=owner(c,tgt);if(!o){add(x,{layer:'network',severity:'error',title:`${d.name}: nothing answers ${tgt}`,why:{beginner:`${d.name} sends the traffic to ${tgt}, but no device has that address.`,expert:R},evidence:[R],targets:[tDev(d.id)],hop});return;}
   const {drops}=l2From(c,eg);if(drops.length){const tr=drops[0];add(x,{layer:'datalink',severity:'error',title:`${d.name} cannot reach ${tgt} at Layer 2: ${tr.reason}`,why:{beginner:`The switches between ${d.name} and ${o.dev.name} do not pass this traffic.`,expert:tr.reason},evidence:drops.slice(0,3).map(z=>z.reason),targets:[tDev(tr.device)],hop:{device:tr.device,inPort:tr.port}});return;}}}
 add(x,{layer:/ACL|NAT|policy|zone/i.test(R)?'policy':/VLAN|trunk|STP|802\.1Q|native/i.test(R)?'datalink':/carrier|cable|optic|link/i.test(R)?'physical':'network',severity:'error',title:`${d?.name??'Path'}: ${R}`,why:{beginner:`The packet is dropped at ${d?.name??'a device'}: ${R}`,expert:R},evidence:[R],targets:d?[why.port?tPort(d.id,why.port):tDev(d.id)]:[],hop});}
function natFault(x:Ctx2,src:Device,isp:Device,R:string){const {b,c}=x;
 // the edge = the router cabled to the provider on the way
 const edge=b.devices.find(d=>(d.kind==='router'||d.kind==='firewall')&&!isInternetNode(c,d)&&cablesOf(b,d.id).some(cb=>farOf(cb,d.id).device===isp.id));
 const out=edge?cablesOf(b,edge.id).find(cb=>farOf(cb,edge.id).device===isp.id):undefined;const outP=out?(out.a.device===edge!.id?out.a.port:out.b.port):undefined;
 const inP=edge?Object.keys(edge.net?.ifaces??{}).find(p=>p!==outP&&edge.net!.ifaces![p].ip):undefined;const sip=hostAddressOf(src).ip!;
 /* the inside networks = the edge's own inside interface subnets + the private routes it reaches through them + the source's subnet */
 const outIf=edge&&outP?(c.ifs.get(edge.id)??[]).find(i=>i.port===outP&&i.kind==='phys'):undefined;
 const nets=new Map<string,string>();const addNet=(ip:string,mask:string)=>{if(!isPriv(ip))return;const n0=netOf(ip,mask);if(![...nets].some(([k,m])=>sameNet(n0,k,m)&&maskLen(m)<=maskLen(mask)))nets.set(n0,mask);};
 if(edge){for(const i of c.ifs.get(edge.id)??[])if(i.ip&&i.mask&&i!==outIf&&i.kind!=='loop'&&!i.vip)addNet(i.ip,i.mask);
  for(const r of c.rib.get(edge.id)??[])if(r.prefix!=='0.0.0.0'&&r.code!=='L'&&r.iface!==outIf?.name&&isIp(r.prefix))addNet(r.prefix,r.mask);}
 {const sa=hostAddressOf(src);if(sa.ip&&sa.mask)addNet(sa.ip,sa.mask);}
 /* only subnets with hosts behind NAT inside: transit links and loopbacks never source user traffic */
 const hostIps=b.devices.filter(d=>isHostDev(d)&&!isInternetNode(c,d)).map(d=>hostAddressOf(d).ip).filter((v):v is string=>!!v);
 const inside=[...nets].filter(([n0,m])=>hostIps.some(ip=>sameNet(ip,n0,m))).sort((p,q)=>ip2n(p[0])-ip2n(q[0])).slice(0,24).map(([network,mask])=>({network,mask,wildcard:wild(mask)}));
 const insideIfs=edge?Object.keys(edge.net?.ifaces??{}).filter(p=>p!==outP&&edge.net!.ifaces![p].ip):[];
 /* an MX204 cannot PAT (inline NAT is one-to-one; NAPT needs a services card it has no slot for): say so, as the build's NAT step does (build.ts junosNatWhy; B5 checker round 2) */
 const mx=edge?.modelKey==='mx204';
 add(x,{layer:'policy',severity:'error',title:`No NAT on ${edge?.name??'the edge router'}: ${src.name}'s private address ${sip} goes to the internet untranslated`,why:{beginner:`Private addresses (10.x, 192.168.x) cannot travel the internet. The edge router must translate them to its public address (NAT/PAT); the internet has no way back to ${sip}.`,expert:`${isp.name}: ${R} — source ${sip} is RFC 1918; ${mx?`${edge!.name} has no NAT, but an MX204 cannot PAT (its inline NAT is one-to-one); on a real network PAT runs on an SRX or the firewall`:`${edge?.name??'the edge'} needs inside/outside NAT with port overload (PAT)${(ph=>ph?` — ${ph}`:'')(edge&&outP&&inP?say(edge,'nat-pat',{insideIf:inP,outsideIf:outP,aclName:'NAT',networks:inside},''):'')}`}.`},evidence:[R],targets:edge?[tDev(edge.id)]:[tDev(isp.id)],hop:{device:edge?.id??isp.id},
  ...(edge&&outP&&inP?{fix:{label:mx?`Turn on the lab's stand-in NAT on ${edge.name} (inside ${pn(edge,inP)}, outside ${pn(edge,outP)}; a real MX204 cannot PAT)`:`Configure NAT overload on ${edge.name} (inside ${pn(edge,inP)}, outside ${pn(edge,outP)})`,intents:[{device:edge.id,intent:'nat-pat',params:{insideIf:inP,insideIfs,outsideIf:outP,aclName:'NAT',networks:inside,rules:inside.map(n=>({action:'permit',src:`${n.network} ${n.wildcard}`}))}}],
   apply:edit(edge.id,y=>{const n=net(y);n.acls={...(n.acls??{}),NAT:{type:'standard',rules:inside.map((n,k)=>({seq:(k+1)*10,action:'permit' as const,src:n.network,srcWild:n.wildcard}))}} as never;
    for(const p of Object.keys(n.ifaces??{})){const f=n.ifaces![p] as {nat?:string;ip?:string};if(!f.ip)continue;f.nat=p===outP?'outside':'inside';}n.nat={...(n.nat??{}),overload:{acl:'NAT',iface:outP}};})}}:{})});}

// ------------------------------------------------------------------ goals
/** the first-hop redundancy protocol(s) a device actually runs, for labels: HSRP on Cisco, VRRP elsewhere, VARP on EOS MLAG gateways */
function fhrpLabel(d:Device|undefined):string{if(!d)return 'HSRP/VRRP';const ps=new Set<string>();const n=d.net;for(const x of [...Object.values(n?.svis??{}),...Object.values(n?.ifaces??{})])for(const e of Object.values((x as {standby?:Record<string,{proto?:string}>}).standby??{}))ps.add(fhrpProtoOf(d,e).toUpperCase());return ps.size?[...ps].sort().join('/'):'HSRP/VRRP';}
function labelOf(b:Board,g:Goal):string{const N=(id:string)=>at(b,id)?.name??id;const T=(t:string|{ip:string})=>typeof t==='string'?N(t):t.ip;
 switch(g.kind){case 'reach':return `${N(g.from)} ${g.expect==='block'?'cannot reach':'reaches'} ${T(g.to)}${g.port?` (${g.proto??'tcp'}/${g.port})`:''}`;case 'getDhcp':return `${N(g.host)} gets an address by DHCP`;case 'internet':return `${N(g.host)} reaches the internet`;
  case 'vlanMember':return `${N(g.host)} is in VLAN ${g.vlan}`;case 'redundancy':return `${N(g.from)} still reaches ${T(g.to)} when ${g.fail.device?N(g.fail.device):g.fail.cable?'that cable':`${N(g.fail.port!.device)} ${g.fail.port!.port}`} fails`;
  case 'routeLearned':return `${N(g.device)} learns ${g.prefix}${g.protocol?` by ${g.protocol.toUpperCase()}`:''}`;case 'neighborUp':return g.protocol==='hsrp'?`${N(g.device)}'s gateway redundancy (${fhrpLabel(at(b,g.device))}) peers agree`:`${N(g.device)} has a ${g.protocol.toUpperCase()} neighbor${g.peer?` ${N(g.peer)}`:''}`;case 'wifiJoin':return `${N(g.client)} joins Wi-Fi${g.ssid?` ${g.ssid}`:''}`;
  case 'linkUp':return `${N(g.a.device)} ↔ ${N(g.b.device)} link is up`;
  case 'protocol':return areaLabel[g.area];}}

function pathOf(r:SimResult):Diagnosis['path']{const out:NonNullable<Diagnosis['path']>=[];for(const e of r.events){if(e.action!=='forward'&&e.action!=='send'&&e.action!=='receive')continue;if(e.kind==='ARP')continue;if(out.at(-1)?.device===e.device)continue;out.push({device:e.device,...(e.fromPort?{inPort:e.fromPort}:{}),...(e.toPort?{outPort:e.toPort}:{})});if(out.length>24)break;}return out;}

/** Leased board for a DHCP host with no address yet (a host renews before it can talk) */
function withLease(b:Board,rt:NetRuntime,h:Device):{board:Board;ok:boolean;result?:SimResult}{const a=hostAddressOf(h);if(a.ip||a.mode!=='dhcp')return {board:b,ok:true};const r=(rt as unknown as {dhcpRenew?:(b:Board,id:string)=>{board:Board;result:SimResult}}).dhcpRenew?.(b,h.id);if(!r)return {board:b,ok:false};return {board:r.result.ok?r.board:b,ok:r.result.ok,result:r.result};}

export function diagnoseGoal(b0:Board,rt0:NetRuntime|undefined,goal:Goal):Diagnosis{
 const rt=createNetRuntime();void rt0; /* a fresh runtime: the verdict never depends on warm caches from earlier clicks */
 const label=labelOf(b0,goal);const verify={goal,label};
 const done=(b:Board,faults:Fault[],ok:boolean,summary:string,path?:Diagnosis['path']):Diagnosis=>{faults.sort((p,q)=>LAYER_RANK[p.layer]-LAYER_RANK[q.layer]);return {goal,label,ok,faults,...(path?.length?{path}:{}),summary:ok?summary:faults[0]?`Fails: ${faults[0].title}`:summary};};
 const mk=(b:Board):Ctx2=>({b,c:buildCtx(b),goal,verify,out:[]});
 switch(goal.kind){
  case 'protocol':{const fs=protocolFaults(b0,goal.area).map(f=>({...f,verify}));return done(b0,fs as Fault[],!fs.some(f=>f.severity==='error'),fs.length?'':`Works: ${label}`);}
  case 'reach':case 'internet':case 'redundancy':{
   let b=nacBoard(b0); /* 802.1X / MAB: check the VLANs the switch really runs (RADIUS-assigned, guest, fail, critical) */
   if(goal.kind==='redundancy'){const f=goal.fail;b=clone(b0);if(f.device){const d=b.devices.find(x=>x.id===f.device);if(d)d.power=false;}if(f.cable)b.cables=b.cables.filter(cb=>cb.id!==f.cable);if(f.port){const d=b.devices.find(x=>x.id===f.port!.device);if(d)d.disabled=[...d.disabled,f.port.port];}}
   const from=goal.kind==='internet'?goal.host:goal.from;const to=goal.kind==='internet'?undefined:goal.to;const gport=goal.kind==='reach'?goal.port:undefined;let src=at(b,from);if(!src)return done(b,[],false,`unknown device ${from}`);
   const L=withLease(b,rt,src);b=L.board;src=at(b,from)!; /* the leased copy of the host */let x=mk(b);
   let dst:string|undefined;
   if(goal.kind==='internet'){const inet=b.devices.find(d=>isInternetNode(x.c,d));if(!inet){add(x,{layer:'network',severity:'error',title:'This network has no internet connection (no ISP / internet device)',why:{beginner:'Add an ISP router or "Internet" cloud and cable your edge router to it.',expert:'No internet node on the board.'},evidence:[],targets:[{kind:'menu',path:['Device tray','WAN']}]});return done(b,x.out,false,'');}
    dst=(x.c.ifs.get(inet.id)??[]).find(i=>i.ip==='8.8.8.8')?.ip??'8.8.8.8';}
   else dst=typeof to==='string'?(()=>{const t=at(b,to);return t?ipOf(x.c,t):undefined;})():to!.ip;
   if(!dst){add(x,{layer:'network',severity:'error',title:`${typeof to==='string'?at(b,to)?.name??to:''} has no IP address to reach`,why:{beginner:'The destination needs an address first.',expert:'Destination has no IPv4 address.'},evidence:[],targets:typeof to==='string'?[tDev(to)]:[]});return done(b,x.out,false,'');}
   if(!L.ok&&L.result){diagDhcp(x,src,L.result);return done(b,x.out,false,'');}
   // source host checks (L1 → L3) before sending anything
   let pre=false;if(isHostDev(src)){const nic=hostFaults(x,src,dst);if(!nic)pre=true;else{const a=hostAddressOf(src);if(a.gateway&&a.mask&&!sameNet(dst,a.ip!,a.mask)&&gatewayL2(x,src,nic,a.gateway))pre=true;
     else if(a.mask&&sameNet(dst,a.ip!,a.mask)){const {got}=l2From(x.c,nic);if(!got.some(i=>i.ip===dst)){const t=owner(x.c,dst);if(t&&isHostDev(t.dev)){const tn=nicOf(x.c,t.dev);if(tn&&hostFaults(x,t.dev,undefined)===undefined)pre=true;}if(!pre&&gatewayL2(x,src,nic,dst))pre=true;}}}}
   if(pre)return done(b,x.out,false,'');
   const r=gport?(rt as unknown as {request:(b:Board,from:string,req:{app:string;target:string})=>SimResult&{app:{ok:boolean;summary:string}}}).request(b,src.id,{app:gport===80?'http':gport===443?'https':gport===22?'ssh':gport===53?'dns':gport===23?'telnet':'http',target:dst}):rt.ping(b,src.id,dst,{count:4});
   const ok=gport?(r as {app?:{ok:boolean}}).app?.ok===true:r.ok;const path=pathOf(r);
   if(goal.kind==='reach'&&goal.expect==='block'){if(!ok)return done(b,[],true,`Blocked as expected: ${label}`,path);
    add(x,{layer:'policy',severity:'error',title:`${src.name} reaches ${dst} but should be blocked`,why:{beginner:'Nothing filters this traffic yet. Add an access list (or firewall policy) on the router between them.',expert:'No ACL/zone policy denies the flow.'},evidence:[`reply from ${dst}`],targets:[tDev(src.id)]});return done(b,x.out,false,'',path);}
   if(ok)return done(b,[],true,`Works: ${label}`,path);
   classify(x,r,src,dst);
   if(!x.out.length)add(x,{layer:'network',severity:'error',title:`${src.name} cannot reach ${dst}`,why:{beginner:'The traffic does not come back. Use Simulation to follow the packet.',expert:r.output.slice(-2).join(' ')},evidence:r.output.slice(-3),targets:[tDev(src.id)]});
   if(goal.kind==='redundancy')for(const f of x.out)f.title=`After ${goal.fail.device?at(b0,goal.fail.device)?.name:goal.fail.cable?'the cable':'the port'} fails: ${f.title}`;
   return done(b,x.out,false,'',path);}
  case 'getDhcp':{const h=at(b0,goal.host);if(!h)return done(b0,[],false,'unknown host');const x=mk(b0);
   if(hostFaults(x,h,undefined)===undefined&&x.out.some(f=>f.layer==='power'||f.layer==='physical'))return done(b0,x.out,false,'');x.out.length=0;
   if(h.net?.wifi&&!accessOf(b0,h)?wifiFault(x,h,h.net.wifi.ssid):linkFaults(x,h,(accessOf(b0,h)?.hostPort)??ports(h)[0]))return done(b0,x.out,false,'');
   const r=(rt as unknown as {dhcpRenew:(b:Board,id:string)=>{board:Board;result:SimResult}}).dhcpRenew(b0,h.id);
   if(r.result.ok){const l=r.board.devices.find(d=>d.id===h.id)?.net?.lease;return done(b0,[],true,`Works: ${h.name} leased ${l?.ip??'an address'}`);}
   if(nacLead(x,h))return done(b0,x.out,false,'');
   diagDhcp(x,h,r.result);return done(b0,x.out,false,'');}
  case 'vlanMember':{const h=at(b0,goal.host);const x=mk(b0);if(!h)return done(b0,[],false,'unknown host');const acc=accessOf(b0,h);
   if(!acc){linkFaults(x,h,ports(h)[0]);return done(b0,x.out,false,'');}const pr=portProfile(acc.sw,acc.port);const v=pr.mode==='access'?(h.kind==='phone'?voiceOf(acc.sw,acc.port)??pr.vlan:pr.vlan):undefined;
   if(v===goal.vlan)return done(b0,[],true,`Works: ${h.name} is in VLAN ${v} via ${acc.sw.name} ${pn(acc.sw,acc.port)}`);
   add(x,{layer:'datalink',severity:'error',title:`${h.name} → ${acc.sw.name} ${pn(acc.sw,acc.port)}: ${pr.mode==='access'?`access VLAN ${pr.vlan}`:'trunk port'}, expected VLAN ${goal.vlan}`,why:{beginner:`The switch port decides the VLAN. Set ${acc.sw.name} ${pn(acc.sw,acc.port)} to access VLAN ${goal.vlan}.`,expert:say(acc.sw,'access-port',{port:acc.port,vlan:goal.vlan},`make it an access port in VLAN ${goal.vlan}`)},evidence:[`${pn(acc.sw,acc.port)}: ${pr.mode} ${pr.mode==='access'?pr.vlan:''}`],targets:[tPort(acc.sw.id,acc.port)],hop:{device:acc.sw.id,inPort:acc.port},
    fix:{label:`Access VLAN ${goal.vlan} on ${acc.sw.name} ${pn(acc.sw,acc.port)}`,intents:[{device:acc.sw.id,intent:'access-port',params:{port:acc.port,vlan:goal.vlan}}],apply:edit(acc.sw.id,y=>{y.portProfiles={...y.portProfiles,[acc.port]:{mode:'access',vlan:goal.vlan}};})}});return done(b0,x.out,false,'');}
  case 'linkUp':{const x=mk(b0);const a=at(b0,goal.a.device),z=at(b0,goal.b.device);if(!a||!z)return done(b0,[],false,'unknown device');
   const cb=b0.cables.find(c=>(c.a.device===a.id&&c.b.device===z.id&&(!goal.a.port||c.a.port===goal.a.port))||(c.b.device===a.id&&c.a.device===z.id&&(!goal.a.port||c.b.port===goal.a.port)));
   if(!cb){add(x,{layer:'physical',severity:'error',title:`No cable between ${a.name} and ${z.name}`,why:{beginner:`Connect ${a.name} to ${z.name} with a cable.`,expert:'no cable'},evidence:[],targets:[tDev(a.id),tDev(z.id)]});return done(b0,x.out,false,'');}
   const p=cb.a.device===a.id?cb.a.port:cb.b.port;if(linkFaults(x,a,p))return done(b0,x.out,false,'');return done(b0,[],true,`Works: ${a.name} ${pn(a,p)} ↔ ${z.name} is up`);}
  case 'routeLearned':{const d=at(b0,goal.device);const x=mk(b0);if(!d)return done(b0,[],false,'unknown device');const [pfx,len]=goal.prefix.split('/');
   const rib=x.c.rib.get(d.id)??[];const code=goal.protocol==='ospf'?/^O/:goal.protocol==='bgp'?/^B/:goal.protocol==='eigrp'?/^D/:goal.protocol==='rip'?/^R/:goal.protocol==='static'?/^S/:goal.protocol==='connected'?/^C/:/./;
   const hit=rib.find(r=>r.prefix===pfx&&(len===undefined||maskLen(r.mask)===Number(len))&&code.test(r.code));if(hit)return done(b0,[],true,`Works: ${d.name} has ${hit.code} ${pfx}/${maskLen(hit.mask)}`);
   routeFaults(x,d,pfx);return done(b0,x.out,false,'');}
  case 'neighborUp':{const d=at(b0,goal.device);const x=mk(b0);if(!d)return done(b0,[],false,'unknown device');
   if(goal.protocol==='ospf'){const adj=(x.c.adj.get(d.id)??[]).filter(a=>a.state==='FULL'&&(!goal.peer||a.nbr.dev.id===goal.peer));if(adj.length)return done(b0,[],true,`Works: ${d.name} has ${adj.length} FULL OSPF neighbor(s)`);
    for(const iss of ospfIssues(x.c,d))if(!goal.peer||iss.peer.dev.id===goal.peer)add(x,{layer:'network',severity:'error',title:iss.title,why:{beginner:`${d.name} and ${iss.peer.dev.name} hear each other but do not become OSPF neighbors: ${iss.cause}.`,expert:iss.cause},evidence:[iss.cause],targets:[tDev(d.id),tDev(iss.peer.dev.id)],hop:{device:d.id},...(iss.fix?{fix:iss.fix}:{})});
    if(!x.out.length){if(!d.net?.ospf)add(x,{layer:'network',severity:'error',title:`OSPF is not configured on ${d.name}`,why:{beginner:`Start OSPF on ${d.name} and add its networks.`,expert:'router ospf missing'},evidence:[],targets:[tDev(d.id)]});
     else add(x,{layer:'network',severity:'error',title:`${d.name} hears no OSPF router on any interface`,why:{beginner:'No other OSPF router is on the same network as any of its interfaces.',expert:'no hellos received'},evidence:[],targets:[tDev(d.id)]});}
    return done(b0,x.out,false,'');}
   if(goal.protocol==='lacp'){const ch=x.c.channels.filter(c0=>c0.dev===d.id);const bad=ch.flatMap(c0=>c0.members.filter(m=>m.state!=='P').map(m=>({c0,m})));if(ch.length&&!bad.length)return done(b0,[],true,`Works: ${ch.map(c0=>`Po${c0.id}`).join(', ')} bundled`);
    for(const {c0,m} of bad)add(x,{layer:'datalink',severity:'error',title:`${d.name} Po${c0.id}: ${pn(d,m.port)} is not bundled (${m.state==='I'?'stand-alone':m.state==='s'?'suspended':m.state==='H'?'hot-standby':'down'})`,why:{beginner:`This member did not join the bundle${m.why?`: ${m.why}`:''}.`,expert:m.why??m.state},evidence:[m.why??''],targets:[tPort(d.id,m.port)],hop:{device:d.id,outPort:m.port}});
    if(!ch.length)add(x,{layer:'datalink',severity:'error',title:`${d.name} has no port-channel`,why:{beginner:'Group the parallel links into a port-channel (LACP active on both ends).',expert:'no channel-group'},evidence:[],targets:[tDev(d.id)]});return done(b0,x.out,false,'');}
   if(goal.protocol==='bgp'){const s=x.c.bgpInfo.get(d.id)??[];const est=s.filter(p=>p.state==='Established');if(est.length&&(!goal.peer||est.some(p=>at(b0,goal.peer!)&&ipOf(x.c,at(b0,goal.peer!)!)===p.peer)))return done(b0,[],true,`Works: ${est.length} BGP session(s) Established`);
    for(const p of s.filter(q=>q.state!=='Established'))add(x,{layer:'network',severity:'error',title:`${d.name}: BGP neighbor ${p.peer} is ${p.state}`,why:{beginner:'The BGP session is not up: check the neighbor address, remote AS on both sides, and that the routers can reach each other.',expert:`neighbor ${p.peer} remote-as ${p.remoteAs}: ${p.state}`},evidence:[`${p.peer} ${p.state}`],targets:[tDev(d.id)]});
    if(!x.out.length)add(x,{layer:'network',severity:'error',title:`${d.name} has no BGP neighbors configured`,why:{beginner:'Add BGP neighbors.',expert:'no neighbors'},evidence:[],targets:[tDev(d.id)]});return done(b0,x.out,false,'');}
   if(goal.protocol==='hsrp'){if(fhrpVipFaults(x,mm=>mm.members.some(m=>m.device===d.id)))return done(b0,x.out,false,'');const sp=fhrpSplits(b0).filter(f=>f.devices.includes(d.id));
    for(const f of sp)add(x,{layer:'network',severity:'error',title:`Group ${f.group} (${f.vip}): two active gateways — ${f.why}`,why:{beginner:'The gateway routers do not hear each other, so both act as the active gateway.',expert:f.why},evidence:[f.why],targets:f.devices.map(tDev),hop:{device:d.id}});
    return x.out.length?done(b0,x.out,false,''):done(b0,[],true,`Works: ${d.name}'s HSRP/VRRP groups agree with their peers`);}
   return done(b0,[],true,`${goal.protocol.toUpperCase()} check not modelled in detail`);}
  case 'wifiJoin':{const x=mk(b0);const cl=at(b0,goal.client);if(!cl)return done(b0,[],false,'unknown client');const a=wifiAssociations(b0).find(w=>w.client.id===cl.id);
   if(a?.ap&&(!goal.ssid||a.ssid===goal.ssid))return done(b0,[],true,`Works: ${cl.name} joined ${a.ssid} on ${a.ap.name}`);
   wifiFault(x,cl,goal.ssid);return done(b0,x.out,false,'');}}}
function wifiFault(x:Ctx2,cl:Device,ssid0?:string):boolean{const b0=x.b;const a=wifiAssociations(b0).find(w=>w.client.id===cl.id);if(a?.ap&&(!ssid0||a.ssid===ssid0))return false;const goal={ssid:ssid0};
   const why=a?.reason??`${cl.name} has no Wi-Fi settings`;const psk=/passphrase|password|psk|key/i.test(why);const aps=b0.devices.filter(d=>(d.net?.ssids??[]).some(s=>s.name===(goal.ssid??cl.net?.wifi?.ssid)));const ss=aps[0]?.net?.ssids?.find(s=>s.name===(goal.ssid??cl.net?.wifi?.ssid));
   add(x,{layer:psk?'policy':'physical',severity:'error',title:`${cl.name} cannot join Wi-Fi${goal.ssid?` ${goal.ssid}`:''}: ${why}`,why:{beginner:psk?`The Wi-Fi password on ${cl.name} does not match the network's.`:/range|signal/i.test(why)?`${cl.name} is too far from an access point broadcasting the network.`:`${why}`,expert:why},evidence:[why],targets:[tDev(cl.id),...(aps[0]?[tDev(aps[0].id)]:[])],hop:{device:cl.id},
    ...(psk&&ss?.psk?{fix:{label:`Set ${cl.name}'s Wi-Fi passphrase to the network's`,intents:[{device:cl.id,intent:'ssid-psk',params:{ssid:ss.name,psk:ss.psk}}],gui:[`${cl.name} → Desktop → Wi-Fi → ${ss.name} → passphrase`],apply:edit(cl.id,y=>{const w=y.net!.wifi!;w.psk=ss.psk;})}}:{})});return true;}

function diagDhcp(x:Ctx2,h:Device,r:SimResult){const {b,c}=x;const R=decisive(r)?.reason??r.output.join(' ');
 /* a host DHCP server's own firewall drops the DISCOVER (UDP 67 not open) */
 {const fm=/(Windows Defender Firewall|host firewall \(ufw\/firewalld\)) on (\S+) drops DHCP \(UDP 67\)/.exec(r.output.join('\n'));const srv=fm?b.devices.find(d=>d.name===fm[2]):undefined;
  if(fm&&srv){const win=/Windows/.test(fm[1]);const rule={dir:'in',proto:'udp',port:67,action:'allow',name:'Allow DHCP server (UDP 67)'} as const;
   add(x,{layer:'policy',severity:'error',title:`${srv.name}: its ${fm[1]} blocks DHCP requests (UDP 67)`,why:{beginner:`${srv.name} runs the DHCP service, but its own firewall throws the requests away. Open UDP 67 on ${srv.name}.`,expert:r.output.join(' ')},evidence:r.output.filter(l=>/UDP 67/.test(l)),targets:[tDev(srv.id)],
    fix:{label:`Allow DHCP (UDP 67) inbound in ${srv.name}'s firewall`,intents:[{device:srv.id,intent:'host-firewall-allow',params:{...rule}}],gui:[win?`${srv.name} → Windows Defender Firewall → Inbound Rules → enable "DHCP Server v4 (UDP-In)"`:`${srv.name} → sudo ufw allow 67/udp  (firewalld: sudo firewall-cmd --add-service=dhcp --permanent && sudo firewall-cmd --reload)`],
     apply:edit(srv.id,y=>{const n=y.net as {hostFirewall?:{rules:unknown[]}};if(n.hostFirewall)n.hostFirewall.rules=[{...rule},...(n.hostFirewall.rules??[])];})}});return;}}
 if(/DHCP snooping/i.test(R)){classify(x,r,h,'');return;}
 const nic=nicOf(c,h);const reach=nic?l2From(c,nic).got:[];
 const gwIf=reach.find(i=>!isHostDev(i.dev)&&i.ip&&i.mask&&!i.vip&&(i.kind==='svi'||i.kind==='sub'||i.kind==='phys'))??reach.find(i=>i.ip&&!isHostDev(i.dev));
 const pools=b.devices.flatMap(d=>(d.net?.dhcpPools??[]).map(p=>({d,p})));
 if(!gwIf){if(nic){const acc=accessOf(b,h);add(x,{layer:'datalink',severity:'error',title:`${h.name}'s DHCP request reaches no router or server in its VLAN${acc?` (${acc.sw.name} ${pn(acc.sw,acc.port)})`:''}`,why:{beginner:`${h.name} broadcasts "I need an address", but nothing that can answer is in its VLAN.`,expert:R},evidence:[R],targets:acc?[tPort(acc.sw.id,acc.port)]:[tDev(h.id)],hop:{device:h.id}});}return;}
 const subnet=gwIf.mask?netOf(gwIf.ip!,gwIf.mask):'';const mine=pools.find(q=>q.p.network===subnet||(gwIf.mask&&isIp(q.p.network)&&sameNet(gwIf.ip!,q.p.network,q.p.mask)));
 if(!mine){const d=gwIf.dev;const m=gwIf.mask!;const name=`POOL-${subnet.split('.').slice(0,3).join('-')}`;
  add(x,{layer:'service',severity:'error',title:`No DHCP pool for ${subnet}/${maskLen(m)} (${h.name}'s network)`,why:{beginner:`Nobody hands out addresses on ${h.name}'s network. Create a DHCP pool on ${d.name} (or a server).`,expert:`No pool covers ${subnet}/${maskLen(m)}; gateway ${gwIf.ip} on ${d.name} ${gwIf.name}.`},evidence:[R],targets:[tDev(d.id)],hop:{device:d.id},
   fix:{label:`Create DHCP pool ${name} on ${d.name}: ${subnet}/${maskLen(m)}, gateway ${gwIf.ip}`,intents:[{device:d.id,intent:'dhcp-pool',params:{poolName:name,network:subnet,net:subnet,mask:m,gateway:gwIf.ip,dns:'8.8.8.8',excluded:[`${gwIf.ip} ${gwIf.ip}`]}}],
   apply:(bb:Board)=>{const y=edit(d.id,q=>{const n=net(q);n.dhcpPools=[...(n.dhcpPools??[]),{name,network:subnet,mask:m,gateway:gwIf.ip,dns:'8.8.8.8',excluded:[`${gwIf.ip} ${gwIf.ip}`]}];})(bb);const r=(createNetRuntime() as unknown as {dhcpRenew:(b:Board,id:string)=>{board:Board;result:SimResult}}).dhcpRenew(y,h.id);return r.result.ok?r.board:y; /* the host renews right away, as a PC does */}}});return;}
 const inDomain=reach.some(i=>i.dev.id===mine.d.id);
 if(!inDomain){const helpers=gwIf.helper??[];const srv=ipOf(c,mine.d);
  if(!srv||!helpers.includes(srv)){const port=gwIf.kind==='svi'?`Vlan${gwIf.vlan}`:gwIf.kind==='sub'?`${gwIf.port}.${gwIf.vlan}`:gwIf.port!;
   add(x,{layer:'service',severity:'error',title:`${gwIf.dev.name} ${gwIf.name} does not relay DHCP to ${mine.d.name}${srv?` (${srv})`:''}`,why:{beginner:`The DHCP server ${mine.d.name} is on another network. ${gwIf.dev.name} must forward ${h.name}'s request to it (ip helper-address).`,expert:`${gwIf.dev.name} ${gwIf.name} has no DHCP relay to ${srv} — ${say(gwIf.dev,'dhcp-relay',{port:gwIf.port??gwIf.name,helper:srv},'add a DHCP relay (helper)')}`},evidence:[R],targets:[tDev(gwIf.dev.id)],hop:{device:gwIf.dev.id},
    ...(srv?{fix:{label:`Relay DHCP to ${srv} on ${gwIf.dev.name} ${gwIf.name}`,intents:[{device:gwIf.dev.id,intent:'dhcp-relay',params:{port,helper:srv}}],apply:edit(gwIf.dev.id,y=>{const n=net(y);if(gwIf.kind==='svi'){const s=n.svis![String(gwIf.vlan)] as {helper?:string[]};s.helper=[...(s.helper??[]),srv];}else if(gwIf.kind==='sub'){const s=n.ifaces![gwIf.port!].sub![String(gwIf.vlan)] as {helper?:string[]};s.helper=[...(s.helper??[]),srv];}else{const f=n.ifaces![gwIf.port!] as {helper?:string[]};f.helper=[...(f.helper??[]),srv];}})}}:{})});return;}}
 add(x,{layer:'service',severity:'error',title:`${h.name} gets no DHCP lease: ${R}`,why:{beginner:`The DHCP exchange fails: ${R}`,expert:R},evidence:r.output.slice(-3),targets:[tDev(mine.d.id)],hop:{device:mine.d.id}});}

// ------------------------------------------------------------------ inferred goals / Check my setup
export function inferGoals(b:Board):{goal:Goal;label:string;why:string}[]{const c=buildCtx(b);const out:{goal:Goal;label:string;why:string}[]=[];
 const hosts=b.devices.filter(d=>isHostDev(d)&&!isInternetNode(c,d)&&d.kind!=='ap'&&d.kind!=='patch'&&(d.net?.host||d.net?.lease||d.net?.wifi));
 const pools=b.devices.some(d=>d.net?.dhcpPools?.length);const routing=b.devices.some(d=>isRouterDev(d));const inet=b.devices.find(d=>isInternetNode(c,d));
 const push=(goal:Goal,why:string)=>out.push({goal,label:labelOf(b,goal),why});
 for(const h of hosts){if(h.net?.wifi)push({kind:'wifiJoin',client:h.id,ssid:h.net.wifi.ssid},'a Wi-Fi client should associate');
  const a=hostAddressOf(h);if(a.mode==='dhcp'&&pools)push({kind:'getDhcp',host:h.id},'the host is set to DHCP and a pool exists');
  if(a.gateway)push({kind:'reach',from:h.id,to:{ip:a.gateway}},'every host reaches its default gateway');}
 // one representative host per subnet
 const rep=new Map<string,Device>();for(const h of hosts){const a=hostAddressOf(h);const ip=a.ip,m=a.mask;if(ip&&m){const k=netOf(ip,m);if(!rep.has(k))rep.set(k,h);}else if(a.mode==='dhcp'){const acc=accessOf(b,h);const k=acc?`${acc.sw.id}|${portProfile(acc.sw,acc.port).mode==='access'?(portProfile(acc.sw,acc.port) as {vlan:number}).vlan:0}`:h.id;if(!rep.has(k))rep.set(k,h);}}
 const reps=[...rep.values()];
 if(routing)for(let i=0;i+1<reps.length;i++)push({kind:'reach',from:reps[i].id,to:reps[i+1].id},'hosts in different networks reach each other when a router / Layer 3 switch exists');
 if(inet)for(const h of reps)push({kind:'internet',host:h.id},'an internet connection exists');
 // same-subnet neighbors (switching only)
 if(!routing)for(const h of hosts)for(const o of hosts){if(h.id>=o.id)continue;const a=hostAddressOf(h),z=hostAddressOf(o);if(a.ip&&z.ip&&a.mask&&sameNet(z.ip,a.ip,a.mask)){push({kind:'reach',from:h.id,to:o.id},'hosts on the same network reach each other');break;}}
 /* every first-hop redundancy group: its peers must agree (VIP, version, auth) */
 {const fh=new Set<string>();for(const d of b.devices){const n=d.net;if(!n||d.kind==='patch')continue;const has=Object.values(n.svis??{}).some(x=>x.standby&&Object.keys(x.standby).length)||Object.values(n.ifaces??{}).some(x=>x.standby&&Object.keys(x.standby).length);if(!has)continue;const nets=[...Object.values(n.svis??{}),...Object.values(n.ifaces??{})].filter(x=>x.standby&&x.ip&&x.mask).map(x=>netOf(x.ip!,x.mask!));if(nets.some(z=>fh.has(z)))continue;nets.forEach(z=>fh.add(z));push({kind:'neighborUp',device:d.id,protocol:'hsrp'},'gateway-redundancy peers must agree on the virtual IP, version and authentication');}}
 for(const a of protocolAreas(b))push({kind:'protocol',area:a},'this network runs '+a.toUpperCase()+': its control plane should be consistent');
 const seen=new Set<string>();return out.filter(g=>{const k=JSON.stringify(g.goal);if(seen.has(k))return false;seen.add(k);return true;}).slice(0,30);}
export function checkSetup(b:Board,rt?:NetRuntime):Diagnosis[]{const r=inferGoals(b).map(g=>{const d=diagnoseGoal(b,rt,g.goal);
  /* an inferred host-to-host goal that fails only on an access list / zone policy is most likely deliberate isolation (guest, cameras): report it, not as a failure */
  if(!d.ok&&((g.goal.kind==='reach'&&typeof g.goal.to==='string')||g.goal.kind==='internet')&&d.faults[0]?.layer==='policy'&&/access list|policy|zone/.test(d.faults[0].title)){return {...d,ok:true,faults:d.faults.map(f=>({...f,severity:'info' as const})),summary:`Blocked on purpose? ${d.faults[0].title} — keep it if this isolation is intended`};}
  return d;});
 /* a control-plane fault (route-targets, LDP, VPNv4, BGP next hop, PIM, RADIUS) that explains a reachability failure is its cause:
    when applying that fault's fix makes the failing goal pass, it becomes the goal's first fault (never a CE static route instead) */
 {const proto=r.filter(d=>!d.ok&&d.goal.kind==='protocol'&&d.faults.some(f=>f.fix?.apply));
  if(proto.length)for(const d of r){if(d.ok||d.goal.kind==='protocol')continue;for(const p of proto){const f=p.faults.find(q=>{if(!q.fix?.apply)return false;const z=diagnoseGoal(q.fix.apply(b),rt,d.goal);return z.ok||(((d.goal.kind==='reach'&&typeof d.goal.to==='string')||d.goal.kind==='internet')&&z.faults[0]?.layer==='policy'&&/access list|policy|zone/.test(z.faults[0].title));}); /* deliberate isolation left after the fix counts as resolved */if(f){d.faults=[{...f,verify:{goal:d.goal,label:d.label}},...d.faults];d.summary=`Fails: ${f.title}`;break;}}}}
 /* a symptom with no fix of its own is usually a consequence of a fault already listed: point it at that fix (re-check after it) */
 const firstFix=r.find(d=>!d.ok&&d.faults[0]?.fix?.apply)?.faults[0];
 if(firstFix)for(const d of r)if(!d.ok&&d.faults[0]&&!d.faults[0].fix){d.faults[0]={...d.faults[0],fix:{label:`Likely fixed by the step above (${firstFix.fix!.label}) — re-check after it`,intents:[],apply:firstFix.fix!.apply}};}return [...r.filter(d=>!d.ok),...r.filter(d=>d.ok)];}

/** A concrete optic swap for an optic/optic or reach mismatch: copy the near end's module to the far end (when it fits),
    or pick a module of the same rate and cage whose reach covers the run on this fibre. */
function opticFix(b:Board,cb:Cable,d:Device,port:string,fd:Device,fp:string,why:string):NonNullable<Fault['fix']>{
 const oa=String(portOptic(d,port)),oz=String(portOptic(fd,fp));const gui=[`Select ${d.name} ${pn(d,port)} or ${fd.name} ${pn(fd,fp)} → Optic → choose a matching module`];
 const set=(pairs:[Device,string,string][])=>(bb:Board)=>{const y=clone(bb);for(const [dv,p,k] of pairs){const t=y.devices.find(q=>q.id===dv.id);if(t)t.optics={...(t.optics??{}),[p]:k as never};}return y;};
 const fits=(dv:Device,p:string,k:string)=>{const cls=cageClass(dv,p);return !!cls&&isQsfpOptic(k)&&opticFitsCage(k,cls);};
 if(/^Optic\/speed mismatch/.test(why)&&isQsfpOptic(oa)){if(fits(fd,fp,oa))return {label:`Fit ${QSFP_OPTICS[oa].short} in ${fd.name} ${pn(fd,fp)} too (both ends must match)`,intents:[],gui,apply:set([[fd,fp,oa]])};
  if(isQsfpOptic(oz)&&fits(d,port,oz))return {label:`Fit ${QSFP_OPTICS[oz].short} in ${d.name} ${pn(d,port)} too`,intents:[],gui,apply:set([[d,port,oz]])};}
 const m=/(\d+(?:\.\d+)?) m exceeds the (\d+(?:\.\d+)?) (k?m) reach of/.exec(why);
 if(m&&isQsfpOptic(oa)){const len=Number(m[1]);const fib=cableFibre(cb.type);const cur=QSFP_OPTICS[oa];
  const k=QSFP_OPTIC_KEYS.find(x=>{const q=QSFP_OPTICS[x] as {rate:number;reachByFibre?:Partial<Record<string,number>>;cable:string};return q.rate===cur.rate&&fib&&(q.reachByFibre?.[fib]??0)>=len&&fits(d,port,x)&&fits(fd,fp,x)&&q.cable===cur.cable;})
   ??QSFP_OPTIC_KEYS.find(x=>{const q=QSFP_OPTICS[x] as {rate:number;reachByFibre?:Partial<Record<string,number>>};return q.rate===cur.rate&&fib&&(q.reachByFibre?.[fib]??0)>=len&&fits(d,port,x)&&fits(fd,fp,x);});
  if(k)return {label:`Use ${QSFP_OPTICS[k].short} at both ends (reach ${Math.max(...Object.values((QSFP_OPTICS[k] as {reachByFibre?:Record<string,number>}).reachByFibre??{0:0}))} m) for this ${len} m run`,intents:[],gui,apply:set([[d,port,k],[fd,fp,k]])};}
 return {label:'Match the optics to each other and to the fibre (SR ↔ multimode, LR/DR/FR ↔ single-mode)',intents:[],gui};}

/** A host with no address: renew DHCP when a server answers, else a free static address on its VLAN's gateway subnet. */
function addressFix(c:Ctx,h:Device):Pick<Fault,'fix'>{const a=hostAddressOf(h);
 if(a.mode==='dhcp'){const r=(createNetRuntime() as unknown as {dhcpRenew:(b:Board,id:string)=>{board:Board;result:SimResult}}).dhcpRenew(c.b,h.id);
  if(r.result.ok)return {fix:{label:`Renew ${h.name}'s DHCP lease`,intents:[{device:h.id,intent:'host-dhcp',params:{}}],gui:[`${h.name} → Desktop → IP Configuration → DHCP (renew)`],apply:(bb:Board)=>{const q=(createNetRuntime() as unknown as {dhcpRenew:(b:Board,id:string)=>{board:Board;result:SimResult}}).dhcpRenew(bb,h.id);return q.result.ok?q.board:bb;}}};}
 const nic=nicOf(c,h);const gw=nic?l2From(c,nic).got.find(i=>!isHostDev(i.dev)&&i.ip&&i.mask&&!i.vip&&(i.kind==='svi'||i.kind==='sub'||i.kind==='phys')):undefined;if(!gw?.ip||!gw.mask)return {};
 const used=new Set([...c.ifs.values()].flat().map(i=>i.ip).filter(Boolean) as string[]);const base=ip2n(netOf(gw.ip,gw.mask)),size=2**(32-maskLen(gw.mask));let ip:string|undefined;
 for(let k=10;k<size-1;k++){const cand=n2ip(base+k);if(!used.has(cand)){ip=cand;break;}}if(!ip)return {};const vip=[...c.ifs.values()].flat().find(i=>i.vip&&i.ip&&sameNet(i.ip,gw.ip!,gw.mask!))?.ip;const g=vip??gw.ip;
 return {fix:{label:`Give ${h.name} ${ip}/${maskLen(gw.mask)} with gateway ${g}`,intents:[{device:h.id,intent:'host-ip',params:{ip,mask:gw.mask,gateway:g}}],gui:[`${h.name} → Desktop → IP Configuration → Static: ${ip} / ${gw.mask} / ${g}`],apply:edit(h.id,y=>{net(y).host={mode:'static',ip,mask:gw.mask!,gateway:g} as never;})}};}
