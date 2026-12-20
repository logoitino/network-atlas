/* Packet Tracer XML → Network Atlas board, with an honest import report.
   Devices map onto the closest catalogue model; links are re-cabled onto real ports (PT port names first, then the
   first free port that takes the cable); IOS running-configs are replayed line by line through the real CLI
   (runLiveCli), so every line the simulator does not support shows up in the report with the reason. */
import {MAX_X,MAX_Y,MIN_X,MIN_Y,ports,type Board,type Device} from '../../board.ts';
import {plugCable} from '../../liveGuide.ts';
import {runLiveCli,consoleStartCli} from '../../manage.ts';
import {needsSetup} from '../../cli/boot.ts';
import {acceptsCable} from '../../liveGuide.ts';
import {longIf,flavorOf} from '../../cli/common.ts';
import {runningConfig} from '../../cli/ios.ts';
import {Kit} from '../../planner/kit.ts';
import {notSimulatedMessage} from '../../features.ts';
import {readPt,type PtFile} from './schema.ts';
import {mapPtModel,portForPt,type ModelMatch} from './models.ts';
import {mapPtCable} from './cables.ts';
import {serviceSummary} from './services.ts';

export type ImportReport={
 source:{format:'packet-tracer-xml';version:string;activity:boolean};
 devices:{name:string;ptType:string;ptModel:string;model:string;match:ModelMatch;note?:string}[];
 ports:{device:string;from:string;to:string}[];
 config:{device:string;lines:number;applied:number;/** platform boilerplate of a saved config this lab does not need */boilerplate?:number;notSimulated:{line:string;reason:string}[]}[];
 cables:{from:string;to:string;ptType:string;type?:string;status:'exact'|'replaced'|'dropped';note?:string}[];
 positions:{scale:number;clamped:number};
 /** Everything worth reading, one line each (devices substituted, lines not simulated, cables dropped, file parts ignored). */
 notes:string[];
 /** "Imported from Packet Tracer — N notes". */
 banner:string;
};
/** PT logical canvas → our map: PT icons are ~60 px, our faceplates up to ~340 px, so positions are spread ×4. */
export const PT_SCALE=4;
const ERR=/^%|Invalid input|Unknown command|Incomplete command|Ambiguous command|not supported|Bad secrets/m;
const BENIGN=/LICENSE-4|% Access VLAN does not exist|% Creating vlan|Creating vlan |% Note: |% use 'write|% The key modulus|% Generating|%LINK|%LINEPROTO|%SYS-5|%OSPF-5|%EC-5|%BGP-5|%HSRP-5|%DUAL-5|%PLATFORM/;
/** Lines of a saved IOS config that are banners of the file, not commands. */
const SKIP=/^(!.*|end|Building configuration.*|Current configuration.*|version \S+|boot-start-marker|boot-end-marker|exit)$/;
/** Platform boilerplate every saved IOS config carries: counted as "not needed here", never reported as a gap. */
const VLAN1_EMPTY=/^interface Vlan1$/i;
const BOILER=/^(no )?(password \d |stopbits|service timestamps|service password-encryption|ip cef|ipv6 cef|license udi|license boot|memory-size|ip classless|ip domain-lookup|ip domain lookup|spanning-tree extend|crypto pki|certificate |quit$|line aux|scheduler|process cpu|archive$|platform |diagnostic |hw-module|voice-card|multilink|redundancy$|mode none|cts |call-home|banner |^\s)/i;

/** Serial links need the NIM-2T (2 × smart-serial) in a C8300: installed on import when a PT serial link lands on it. */
function ensureNim(d:Device){if(d.kind!=='router'||d.modelKey!=='c8300-2n2s-4t2x')return;const hw=(d.hw??={}) as {modules?:{slot:string;model:string;installed:boolean}[]};hw.modules??=[];if(!hw.modules.some(m=>m.model==='NIM-2T'&&m.installed))hw.modules.push({slot:'NIM1',model:'NIM-2T',installed:true});}

/** The hostname an IOS device takes for a display name (letters, digits and hyphens). Mirrors the CLI's own rule. */
const hostnameOf=(name:string)=>name.trim().replace(/[^A-Za-z0-9-]+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'');

export function importPtXml(text:string):{board:Board;report:ImportReport}{return importPt(readPt(text));}

export function importPt(f:PtFile):{board:Board;report:ImportReport}{
 const k=new Kit(),notes:string[]=[...f.ignored];
 const report:ImportReport={source:{format:'packet-tracer-xml',version:f.version,activity:f.activity},devices:[],ports:[],config:[],cables:[],positions:{scale:PT_SCALE,clamped:0},notes,banner:''};
 // ---- devices
 const idOf=new Map<string,string>(),ptOf=new Map<string,PtFile['devices'][number]>();
 // a device Packet Tracer draws but Network Atlas has no equivalent for: counted, not placed
 const SKIP_DEV=/^(Power Distribution Device|Remote Network|Multiuser|Wireless Cloud|Coaxial Splitter|TV|Thin Client)/i;
 for(const d of f.devices){
  if(SKIP_DEV.test(d.type)||SKIP_DEV.test(d.model)||SKIP_DEV.test(d.name)){notes.push(`${d.name}: ${d.type} has no Network Atlas equivalent and was left out.`);continue;}
  const m=mapPtModel(d.type,d.model,d.atlasModel);
  let x=Math.round(d.x*PT_SCALE*100)/100,y=Math.round(d.y*PT_SCALE*100)/100;if(x<MIN_X||x>MAX_X||y<MIN_Y||y>MAX_Y){report.positions.clamped++;x=Math.min(MAX_X,Math.max(MIN_X,x));y=Math.min(MAX_Y,Math.max(MIN_Y,y));}
  const isHost=['workstation','server','phone'].includes(m.kind);
  const host=isHost?(d.host?.ip?{host:{mode:'static' as const,ip:d.host.ip,mask:d.host.mask??'255.255.255.0',...(d.host.gateway?{gateway:d.host.gateway}:{}),...(d.host.dns?{dns:d.host.dns}:{})}}:{host:{mode:'dhcp' as const}}):undefined;
  if(isHost&&!d.host?.ip&&!d.host?.dhcp)notes.push(`${d.name}: no address was saved in the file — set up as a DHCP client.`);
  const svc=d.services||d.dhcpPools?{...(d.services?{services:d.services}:{}),...(d.dhcpPools?{dhcpPools:d.dhcpPools}:{})}:undefined;
  const id=k.add(m.kind,d.name,x,y,{...(m.reference?{reference:m.reference}:m.modelKey?{modelKey:m.modelKey}:{}),...(host||svc?{net:{...host,...svc}}:{})});
  const dv=k.d(id);dv.x=x;dv.y=y; // keep scaled PT coordinates exactly (round-trip)
  idOf.set(d.name,id);if(d.ref)idOf.set(d.ref,id);ptOf.set(id,d);
  report.devices.push({name:d.name,ptType:d.type,ptModel:d.model,model:m.label,match:m.match,...(m.note?{note:m.note}:{})});
  const sum=serviceSummary(d.services,d.dhcpPools??[]);if(sum.length)notes.push(`${d.name}: services imported — ${sum.join(', ')}.`);
  for(const n of d.serviceNotes??[])notes.push(`${d.name}: ${n}`);
  if(m.match!=='exact')notes.push(`${d.name}: ${d.model||d.type} → ${m.label}${m.match==='unsupported'?' (no equivalent)':''}.`);
 }
 if(report.positions.clamped)notes.push(`${report.positions.clamped} device position(s) were outside the map and were moved to its edge.`);
 // ---- links
 const portMap=new Map<string,Map<string,string>>();// device id → PT port name → our port
 const pick=(id:string,ptPort:string,type:NonNullable<ReturnType<typeof mapPtCable>['type']>,dry=false):string|undefined=>{const d=k.d(id);
  const want=portForPt(d,ptPort),free=(p:string)=>!k.used.has(id+'|'+p)&&acceptsCable(k.b,{device:id,port:p},type).ok;
  if(want&&free(want))return want;
  // no direct equivalent (e.g. a 2960's Gi0/1 uplink): switches take the highest free port (keeps 1…N for the access ports), others the first
  const all0=ports(d).filter(p=>p!=='Mgmt0'&&free(p)),same=all0.filter(p=>/cat|ethernet/.test(type)?/^Cu/.test(p):/^Fo/.test(p)),cand=same.length?same:all0,alt=d.kind==='switch'&&!want?cand.filter(p=>!ptOrder.has(id+'|'+p)).at(-1)??cand.at(-1):cand[0];
  if(alt&&want!==alt&&!dry){report.ports.push({device:d.name,from:ptPort,to:longIf(d,alt)});notes.push(`${d.name}: ${ptPort} → ${longIf(d,alt)} (${!want?'no port with that name on the substitute model':k.used.has(id+'|'+want)?`${longIf(d,want)} is already in use`:`${longIf(d,want)} does not take this cable`}).`);}
  return alt;};
 // ports that a later link names exactly: keep them free for it
 const ptOrder=new Set<string>();for(const l of f.links)for(const [n,p] of [[l.from,l.fromPort],[l.to,l.toPort]] as const){const id=idOf.get(n);if(!id)continue;const w=portForPt(k.d(id),p);if(w)ptOrder.add(id+'|'+w);}
 for(const l of f.links){
  const a=idOf.get(l.from),z=idOf.get(l.to),cm=mapPtCable(l.cable,l.atlasCable);
  const row:ImportReport['cables'][number]={from:`${l.from} ${l.fromPort}`,to:`${l.to} ${l.toPort}`,ptType:l.cable,...(cm.type?{type:cm.type}:{}),status:cm.status,...(cm.note?{note:cm.note}:{})};
  if(!a||!z){report.cables.push({...row,status:'dropped',note:`unknown device ${!a?l.from:l.to}`});notes.push(`Link ${row.from} ⇄ ${row.to} dropped: unknown device.`);continue;}
  if(!cm.type){report.cables.push(row);notes.push(`Link ${row.from} ⇄ ${row.to} dropped — ${cm.note}`);continue;}
  if(cm.type==='serial-v35')for(const id of [a,z])ensureNim(k.d(id));
  let pa:string|undefined,pz:string|undefined,r:{board?:Board;reason:string}={reason:'no free port takes this cable'},used=cm.type;
  for(const ty of [cm.type,...(cm.alt??[])]){const ra=pick(a,l.fromPort,ty,true),rz=pick(z,l.toPort,ty,true);if(!ra||!rz)continue;const t=plugCable(k.b,{device:a,port:ra},{device:z,port:rz},ty);if(t.board){pa=ra;pz=rz;r=t;used=ty;break;}r=t;}
  if(r.board){pick(a,l.fromPort,used);pick(z,l.toPort,used);if(used!==cm.type){row.type=used;row.note=`${row.note??''}${row.note?'; ':''}fitted as ${used}`;}}
  if(!r.board){report.cables.push({...row,status:'dropped',note:r.reason});notes.push(`Link ${row.from} ⇄ ${row.to} dropped: ${r.reason}.`);continue;}
  if(r.board&&cm.type==='serial-v35'&&used==='serial-v35'){const rb=r.board,nc=rb.cables[r.board.cables.length-1];const dceA=cm.dceFrom!==false;r={...r,board:{...rb,cables:rb.cables.map(c=>c===nc?{...c,dce:(c.a.device===a)===dceA?'a' as const:'b' as const}:c)}};}
  k.b=r.board!;k.used.add(a+'|'+pa);k.used.add(z+'|'+pz);report.cables.push(row);
  for(const [id,pt,our] of [[a,l.fromPort,pa],[z,l.toPort,pz]] as const){(portMap.get(id)??portMap.set(id,new Map()).get(id)!).set(pt,our!);}
 }
 // ---- configs: replay through the real CLI
 let board=k.b;
 for(const d of board.devices){const pt=ptOf.get(d.id)!;const m=mapPtModel(pt.type,pt.model,pt.atlasModel);
  const cfg=(pt.running.length?pt.running:pt.startup).filter(l=>l.trim()&&!SKIP.test(l.trim()));
  if(!cfg.length)continue;
  if(!m.cli){report.config.push({device:d.name,lines:cfg.length,applied:0,notSimulated:[{line:`(${cfg.length} lines)`,reason:`${m.label} is not configured through an IOS CLI — set it up in its own UI.`}]});notes.push(`${d.name}: configuration (${cfg.length} lines) not replayed — ${m.label} has no IOS CLI.`);continue;}
  const r=replay(board,d,cfg,renameMap(d,cfg,portMap.get(d.id)??new Map()));board=r.board;
  const after=board.devices.find(x=>x.id===d.id);if(after&&after.name!==d.name)notes.push(`${d.name}: renamed to ${after.name} by its own \`hostname\` line.`);report.config.push({device:d.name,lines:cfg.length,applied:r.applied,...(r.skipped?{boilerplate:r.skipped}:{}),notSimulated:r.bad});
  for(const x of r.bad.slice(0,12))notes.push(`${d.name}: "${x.line.trim()}" — ${x.reason}`);if(r.bad.length>12)notes.push(`${d.name}: … ${r.bad.length-12} more lines not simulated.`);
 }
 // a fresh import is a saved state: running = startup on every network device (configs were written with `write memory`)
 board={...board,devices:board.devices.map(d=>{if(!['switch','router','firewall'].includes(d.kind))return d;let startup:string|undefined;try{startup=flavorOf(d)==='ios'||flavorOf(d)==='nxos'||flavorOf(d)==='eos'?runningConfig(d):undefined;}catch{startup=undefined;}return {...d,net:{...(d.net??{}),saved:true,...(startup!==undefined?{startup}:{})}};})};
 // ---- canvas notes
 if(f.notes.length)board={...board,notes:f.notes.map((n,i)=>({id:`pt-note-${i+1}`,x:Math.min(MAX_X,Math.max(MIN_X,n.x*PT_SCALE)),y:Math.min(MAX_Y,Math.max(MIN_Y,n.y*PT_SCALE)),text:n.text.slice(0,500),view:'network' as const}))};
 const applied=report.config.reduce((a,c)=>a+c.applied,0),bad=report.config.reduce((a,c)=>a+c.notSimulated.length,0);
 if(report.config.length)notes.unshift(`Configuration: ${applied} line${applied===1?'':'s'} applied · ${bad} not simulated.`);
 report.banner=`Imported from Packet Tracer — ${notes.length} note${notes.length===1?'':'s'}`;
 return {board,report};
}

/** Every interface name the config mentions, mapped onto a port of the substitute model (links win, then the model's
    own numbering rule), so `interface GigabitEthernet0/1` on a 2911 lands on the C8300's second port. */
function renameMap(d:Device,cfg:string[],pm:Map<string,string>):Map<string,string>{
 const out=new Map(pm),taken=new Set(pm.values());
 for(const l of cfg){const m=l.match(/^\s*interface\s+([A-Za-z][\w./-]*)\s*$/i);
  if(!m||out.has(m[1])||/^(Vlan|Loopback|Port-channel|Tunnel|Dialer|BVI|nve)/i.test(m[1]))continue;
  // a subinterface (Gi0/0/0.10) is its parent's name plus the .N tag: map the parent and keep the suffix
  const dot=m[1].indexOf('.');if(dot>0){const parent=m[1].slice(0,dot);const pp=out.get(parent)??portForPt(d,parent);
   if(pp){if(!out.has(parent)){out.set(parent,pp);taken.add(pp);}out.set(m[1],`${pp}${m[1].slice(dot)}`);}continue;}
  // an uplink the substitute names differently (a 2960's Gi0/1 → one of our 10G uplinks); switches only
  const p=portForPt(d,m[1])??(d.kind==='switch'?ports(d).find(q=>q!=='Mgmt0'&&!taken.has(q)&&/^Fo/.test(q)):undefined);
  if(p&&!taken.has(p)){out.set(m[1],p);taken.add(p);}}
 return out;
}

/** Replay saved-config lines at the device console; sub-mode lines keep their indentation, global lines return to
    (config) first. Interface names are rewritten onto the ports the links were placed on. */
function replay(b0:Board,d0:Device,cfg:string[],pm:Map<string,string>):{board:Board;applied:number;skipped:number;bad:{line:string;reason:string}[]}{
 // a router's `interface Vlan1` holding only `no ip address` / `shutdown` is the platform's default block, not config
 const v1=cfg.findIndex(l=>VLAN1_EMPTY.test(l.trim()));
 const emptyVlan1=d0.kind!=='switch'&&v1>=0&&cfg.slice(v1+1).filter(l=>/^\s/.test(l)).every(()=>true)&&cfg.slice(v1+1,v1+4).filter(l=>/^\s/.test(l)).every(l=>/^\s*(no ip address|shutdown|duplex|speed)\s*$/i.test(l));
 let b=b0;const bootLic=cfg.map(l=>l.match(/^\s*license boot level (network-(?:advantage|premier))/i)?.[1]?.toLowerCase()).find(Boolean);
 if(bootLic)b={...b,devices:b.devices.map(x=>x.id===d0.id?{...x,net:{...(x.net??{}),license:bootLic}}:x)};
 let ss=consoleStartCli(b.devices.find(x=>x.id===d0.id)!);const bad:{line:string;reason:string}[]=[];let applied=0,skipped=0;let enableSecret:string|undefined;let blocked:{line:string;reason:string}|undefined;
 const send=(l:string)=>{const r=runLiveCli(b,d0.id,ss,l);b=r.board;ss=r.session;return r.output;};
 const dev=()=>b.devices.find(x=>x.id===d0.id)!;
 if(needsSetup(dev()))send('no');
 if(/Password:\s*$/.test(send('enable'))){send('');}
 send('configure terminal');
 // longest name first, so Gi0/0/0.10 is rewritten before Gi0/0/0; a subinterface keeps its .N tag
 const ren=[...pm].sort((a,b)=>b[0].length-a[0].length).map(([pt,our])=>{const dot=our.indexOf('.');
  const to=dot>0?`${longIf(dev(),our.slice(0,dot))}${our.slice(dot)}`:longIf(dev(),our);
  return [new RegExp(`${pt.replace(/[.*+?^${}()|[\]\\/]/g,'\\$&')}(?![\\w.])`,'gi'),to] as const;});
 for(const raw of cfg){
  let line=raw;for(const [re,to] of ren)line=line.replace(re,to);
  // `hostname X` where X is only the display name made legal for IOS ("ISP / Internet" → "ISP-Internet"):
  // apply nothing and keep the name the file drew, so a round trip does not quietly rename the device
  if(/^hostname /.test(line)&&hostnameOf(dev().name)===line.slice(9).trim()){applied++;continue;}
  if(!/^\s/.test(line)&&String(ss.mode)!=='config'){for(let i=0;i<3&&String(ss.mode)!=='config';i++)send('exit');}
  // lines inside a refused block (the sub-commands of `interface Serial0/0/0`, `router eigrp 10` …) share its reason
  if(/^\s/.test(line)&&blocked){if(blocked.reason==='BOILERPLATE'){skipped++;continue;}bad.push({line:raw,reason:`inside "${blocked.line.trim()}" — ${blocked.reason}`});continue;}
  if(!/^\s/.test(line))blocked=undefined;
  const out=send(line);const m=line.match(/^enable secret (?:\d+ )?(\S+)$/);if(m)enableSecret=m[1];
  if(ERR.test(out)&&!BENIGN.test(out)&&(BOILER.test(line.trim())||(VLAN1_EMPTY.test(line.trim())&&emptyVlan1))){skipped++;if(VLAN1_EMPTY.test(line.trim()))blocked={line:raw,reason:'BOILERPLATE'};continue;}
  if(ERR.test(out)&&!BENIGN.test(out)){const why=notSimulatedMessage(line)?.replace(/^% /,'')??(out.split('\n').map(s=>s.trim()).find(s=>/^%/.test(s)&&!/Invalid input detected/.test(s))?.replace(/^% /,'')??'not supported by the simulated CLI');bad.push({line:raw,reason:why});if(!/^\s/.test(line))blocked={line:raw,reason:why};}
  else applied++;
 }
 send('end');const w=send('write memory');if(/Password:/.test(w)&&enableSecret)send(enableSecret);
 return {board:b,applied,skipped,bad};
}
