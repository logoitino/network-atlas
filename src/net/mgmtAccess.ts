/* Who may open a management session (SSH / telnet) on a device, and how to teach admitting one more host, per OS (Ian, 2026-12-12:
   "restrict but allow otherwise"; docs/PLAN-open-items-12-13.md). The engine refuses a session the list denies; the refusal names the list and
   the device's own lines that admit this host.
   - IOS / NX-OS: an access-class on the VTY lines; the switch answers the SYN with a reset ("connection refused").
   - EOS (`management ssh` › `ip access-group`), AOS-CX (control-plane ACL), Junos (lo0 input filter, `then discard`) and FortiOS (admin trusted
     hosts) drop the SYN without an answer, so the client times out. These lists cover every address of the box.
   - PAN-OS (2026-12-14): `set deviceconfig system permitted-ip` limits the MGT (management) interface only; a data interface is managed only through
     the interface management profile it carries (no profile: no management there, which the zone rules of a typed config enforce; a profile's
     own `permitted-ip` list limits the sources, empty means any). A firewall held in state only (Apply, planner) has no zone rules or profiles,
     so its data interfaces stay as they were before 9040612: not limited. Secondary summary citing docs.paloaltonetworks.com 12.1 Device > Setup > Interfaces,
     11.1 Network Profiles > Interface Mgmt and KB 252003.
   - FTD (2026-12-14): `configure ssh-access-list` limits SSH to the Management interface only (secondary summary citing Cisco TechNote 222872);
     `configure network ipv4 manual` puts that address on the lab's management port (Mgmt0), where the engine answers and this list judges.
     SSH to a data interface is enabled from FDM / FMC, which the lab does not model, so the engine refuses it with that reason (engine.ts). `https-access-list` is stored and shown but not enforced: no HTTPS session is judged by it.
   - UniFi: no per-device source-address SSH list (secondary summary citing Ubiquiti Help Center 204909374), so it is never restricted. */
import type {Device} from '../board.ts';
import type {Acl,NetConfig} from './types.ts';
import {flavorOf} from '../cli/common.ts';
import {fosAdmitLines,panosAdmitLines} from '../cli/firewall.ts';

export type MgmtGate={name:string;acl:Acl;os:string;drop:boolean;where:string;/** the interface the list covers, when it is not the whole box */scope?:string;/** PAN-OS: the interface management profile whose list it is */prof?:string};
const n2=(s:string)=>s.split('.').reduce((a,x)=>a*256+Number(x),0);
const wildOf=(mask:string)=>{const m=n2(mask),w=(0xffffffff-m)>>>0;return [w>>>24,(w>>>16)&255,(w>>>8)&255,w&255].join('.');};

const cidrToRule=(cidr:string,seq:number)=>{const [ip,lenStr]=cidr.split('/');const len=lenStr===undefined?32:Number(lenStr);const m=len<=0?0:len>=32?0xffffffff:(~((1<<(32-len))-1))>>>0;const w=(0xffffffff-m)>>>0;return {seq,action:'permit' as const,src:ip,srcWild:[w>>>24,(w>>>16)&255,(w>>>8)&255,w&255].join('.')};};

/** the list that limits management logins on this device, if any. `dst` is the address the session is opened to: PAN-OS and FTD limit only their
    management interface with these lists (a PAN-OS data interface by its management profile's list), so a session to another address of the box
    is not judged by them. Without `dst` (is this device restricted at all?) the management-interface list is returned. */
const MGT_PORT='Mgmt0';
const ipOnly=(x?:string)=>x?.split('/')[0];
/** the management-interface addresses: the lab's management port (net.mgmt / the Mgmt0 slot, topology.ts mgmtCfg) and the address the OS's own
    management lines give it (PAN-OS `deviceconfig system ip-address`, FTD `configure network ipv4 manual`) */
export function mgmtIps(n:NetConfig):string[]{const x=n as NetConfig&{mgmt?:{ip?:string};panosMgmt?:Record<string,string>;ftdMgmt?:{ip?:string}};
 return [x.mgmt?.ip,(n.ifaces?.[MGT_PORT] as {ip?:string}|undefined)?.ip,ipOnly(x.panosMgmt?.['ip-address']),x.ftdMgmt?.ip].filter((v):v is string=>!!v);}
const cidrGate=(ips:string[])=>({type:'standard' as const,rules:ips.filter(c=>/^\d+\.\d+\.\d+\.\d+(\/\d+)?$/.test(c)).map((c,i)=>cidrToRule(c,10*(i+1)))});
export function mgmtGate(d:Device,dst?:string):MgmtGate|undefined{const n=d.net;if(!n)return;const os=flavorOf(d);
 if(os==='fortios'){const us=n.users??[];if(!us.length||us.some(u=>!(u.trusthosts??[]).length))return; /* an admin without trusted hosts trusts every address */
  const hosts=[...new Set(us.flatMap(u=>u.trusthosts??[]))];
  return {name:'trusted hosts',os,drop:true,where:'not a trusted host of any administrator',acl:{type:'standard',rules:hosts.map((h,i)=>{const [ip,mask]=h.split(/\s+/);return {seq:10*(i+1),action:'permit' as const,src:ip,srcWild:wildOf(mask??'255.255.255.255')};})}};}
 if(os==='panos'){const onMgt=dst===undefined||mgmtIps(n).includes(dst);
  if(!onMgt){/* a data interface: its interface management profile's permitted-ip list, if that profile has one (no profile: the zone rules of a typed
     config refuse management there, a state-held firewall has neither and is not limited; an empty list: any address may use the services the profile enables) */
   const key=Object.entries(n.ifaces??{}).flatMap(([p,c])=>[...(c.ip===dst?[p]:[]),...Object.entries(c.sub??{}).filter(([,x])=>x.ip===dst).map(([v])=>`${p}.${v}`)])[0];
   const prof=key?(n as {panosIfProfile?:Record<string,string>}).panosIfProfile?.[key]:undefined;const lst=prof?(n as {panosProfilePermitted?:Record<string,string[]>}).panosProfilePermitted?.[prof]??[]:[];
   if(!prof||!lst.length||lst.includes('0.0.0.0/0'))return;
   return {name:prof,prof,os,drop:true,where:`not in the permitted-ip list of interface management profile ${prof}`,scope:`through ${dst}`,acl:cidrGate(lst)};}
  const ips=(n as NetConfig&{panosPermittedIps?:string[]}).panosPermittedIps??[];
  if(!ips.length||ips.includes('0.0.0.0/0'))return; /* an empty MGT permitted-ip list allows any address */
  return {name:'permitted-ip',os,drop:true,where:'not in the MGT interface permitted-ip list',scope:'through its MGT (management) interface',acl:cidrGate(ips)};
 }
 if(os==='ftd'){if(dst!==undefined&&!mgmtIps(n).includes(dst))return; /* the list covers the Management interface only (TechNote 222872) */
  const ips=(n as NetConfig&{ftdSshAcl?:string[]}).ftdSshAcl;
  if(!ips||!ips.length||ips.includes('0.0.0.0/0'))return;
  return {name:'ssh-access-list',os,drop:true,where:'not in the ssh-access-list of the Management interface',scope:'through its Management interface',acl:cidrGate(ips)};
 }
 const name=n.vty?.acl??n.mgmtAcl;const acl=name?n.acls?.[name]:undefined;if(!name||!acl)return; /* a missing list limits nothing, as on IOS */
 const where=os==='eos'?`ip access-group ${name} on management ssh`:os==='aruba'?`control-plane access list ${name}`:os==='junos'?`filter ${name} on lo0 discarded the SYN`:`access-class ${name} on the VTY lines`;
 return {name,acl,os,drop:os==='eos'||os==='aruba'||os==='junos',where};}

/** the lines, typed on that device, that admit one more host */
export function admitLines(d:Device,g:MgmtGate,ip:string):string[]{const nm=g.name;
 switch(g.os){
  case 'nxos':return ['configure terminal',`ip access-list ${nm}`,`permit ip ${ip}/32 any`];
  case 'eos':return ['enable','configure terminal',`ip access-list standard ${nm}`,`permit host ${ip}`];
  case 'aruba':return ['configure terminal',`access-list ip ${nm}`,`${nextSeq(g)} permit tcp ${ip} any eq 22`];
  case 'junos':return ['configure',`set firewall family inet filter ${nm} term SSH-ALLOWED from source-address ${ip}/32`,'commit'];
  case 'fortios':{const u=(d.net?.users??[])[0];const used=(u?.trusthosts??[]).length;return ['config system admin',`edit "${u?.name??'admin'}"`,`set trusthost${Math.min(10,used+1)} ${ip} 255.255.255.255`,'end'];}
  case 'panos':return ['configure',g.prof?`set network profiles interface-management-profile ${g.prof} permitted-ip ${ip}/32`:`set deviceconfig system permitted-ip ${ip}/32`,'commit'];
  case 'ftd':{const cur=(d.net as NetConfig&{ftdSshAcl?:string[]}|undefined)?.ftdSshAcl??[];return [`configure ssh-access-list ${[...new Set([...cur,`${ip}/32`])].join(',')}`];} /* Cisco TechNote 222872: overwrites whole list in one comma-separated command */
  default:return ['enable','configure terminal',`ip access-list standard ${nm}`,`permit host ${ip}`];}}
/* AOS-CX takes a sequence number on every entry: the next one above the first deny */
function nextSeq(g:MgmtGate){const r=g.acl.rules,deny=Math.min(Infinity,...r.filter(x=>x.action==='deny').map(x=>x.seq));const used=r.filter(x=>x.action==='permit'&&x.seq<deny).map(x=>x.seq);const nx=(used.length?Math.max(...used):0)+10;return nx<deny?nx:deny-1;} /* above the first deny (AOS-CX: the SSH deny at 900) */

/** the refusal the client prints: the reason, then (SSH only) who may log in and how to admit this host */
export function mgmtRefusal(d:Device,g:MgmtGate,app:'ssh'|'telnet',ip:string):string{
 const head=g.drop?`% Connection timed out; remote host not responding (${g.where})`:`% Connection refused by remote host (${g.where})`;
 if(app==='telnet')return head; /* telnet is off on purpose: no advice to admit it */
 const who=g.os==='fortios'?`Only the administrators' trusted hosts may log in to ${d.name}`:g.prof?`Only the networks in the permitted-ip list of profile ${g.prof} may log in to ${d.name} ${g.scope}`:`Only the networks in ${g.name} may log in to ${d.name}${g.scope?` ${g.scope}`:''}`;
 return `${head}\n${who} (normally the management and server VLANs). To allow this host for the lab: on ${d.name} (from its console, or a host that may log in), ${admitLines(d,g,ip).map(l=>`\`${l}\``).join(' → ')}. Until then, log in from the console or from a host in an allowed network.`;}

/* ---- the restriction itself, for the build plan (lines + Apply) and the planner (state): one place, so Apply stores exactly what the lines
   store (B1) and the plan and the build restrict alike. `nets` are /24 network addresses (the management and server VLANs).
   UniFi is not here: it has no per-device source-address SSH list (secondary summary citing Ubiquiti Help Center 204909374). ---- */
export const RESTRICT_OS=['ios','nxos','eos','aruba','junos','fortios','panos'] as const;
const JT='set firewall family inet filter MGMT-SSH term';
/** NX-OS / EOS / AOS-CX / Junos / PAN-OS: the list and the line that applies it (IOS puts `access-class` inside its VTY block; FortiOS sets trusted hosts in the admin;
    PAN-OS's list covers its MGT interface only). FTD is not here: the build and planner do not configure it from the CLI (FDM / FMC), and a typed
    `configure ssh-access-list` is handled in ftd.ts */
export function restrictLines(os:string,nets:string[]):string[]{
 switch(os){
  case 'nxos':return ['ip access-list MGMT-SSH',...nets.map((x,i)=>`  ${10*(i+1)} permit ip ${x}/24 any`),'exit','line vty','  access-class MGMT-SSH in','exit'];
  case 'eos':return ['ip access-list standard MGMT-SSH',...nets.map((x,i)=>`   ${10*(i+1)} permit ${x}/24`),'exit','management ssh','   ip access-group MGMT-SSH in','exit'];
  /* a control-plane ACL filters everything the CPU receives in that VRF (OSPF, VSX, pings): permit SSH from the allowed networks, deny other SSH, permit the rest (checker) */
  case 'aruba':return ['access-list ip MGMT-SSH',...nets.map((x,i)=>`    ${10*(i+1)} permit tcp ${x}/255.255.255.0 any eq 22`),'    900 deny tcp any any eq 22','    1000 permit any any any','exit','apply access-list ip MGMT-SSH control-plane vrf default'];
  case 'junos':return [...nets.map(x=>`${JT} SSH-ALLOWED from source-address ${x}/24`),`${JT} SSH-ALLOWED from protocol tcp`,`${JT} SSH-ALLOWED from destination-port ssh`,`${JT} SSH-ALLOWED then accept`,
   `${JT} SSH-OTHERS from protocol tcp`,`${JT} SSH-OTHERS from destination-port ssh`,`${JT} SSH-OTHERS then discard`,`${JT} REST then accept`,'set interfaces lo0 unit 0 family inet filter input MGMT-SSH']; /* REST: lo0 filters everything the box receives (routing protocols, pings) */
  case 'fortios':return nets.slice(0,10).map((x,i)=>`  set trusthost${i+1} ${x} 255.255.255.0`);
  case 'panos':return nets.map(x=>`set deviceconfig system permitted-ip ${x}/24`);
  default:return ['ip access-list standard MGMT-SSH',...nets.map(x=>` permit ${x} 0.0.0.255`),'exit'];}}
/** the state those lines leave (what each OS's parser stores) */
export function restrictState(n:NetConfig,os:string,nets:string[]):void{const W='0.0.0.255';if(os!=='fortios'&&os!=='panos')n.acls??={}; /* FortiOS / PAN-OS keep their own lists, not an ACL */
 switch(os){
  case 'nxos':n.acls!['MGMT-SSH']={type:'extended',rules:nets.map((x,i)=>({seq:10*(i+1),action:'permit',proto:'ip',src:x,srcWild:W,dst:'any'}))};n.mgmtAcl='MGMT-SSH';return;
  case 'eos':n.acls!['MGMT-SSH']={type:'standard',rules:nets.map((x,i)=>({seq:10*(i+1),action:'permit',src:x,srcWild:W}))};n.mgmtAcl='MGMT-SSH';return;
  case 'aruba':n.acls!['MGMT-SSH']={type:'extended',rules:[...nets.map((x,i)=>({seq:10*(i+1),action:'permit' as const,proto:'tcp' as const,src:x,srcWild:W,dst:'any',dport:22})),{seq:900,action:'deny',proto:'tcp',src:'any',dst:'any',dport:22},{seq:1000,action:'permit',src:'any',dst:'any'}]};n.mgmtAcl='MGMT-SSH';return;
  case 'junos':n.acls!['MGMT-SSH']={type:'extended',rules:[...nets.map((x,i)=>({seq:10+i,action:'permit' as const,proto:'tcp' as const,src:x,srcWild:W,dst:'any',dport:22,term:'SSH-ALLOWED'})),
   {seq:20,action:'deny',proto:'tcp',src:'any',dst:'any',dport:22,term:'SSH-OTHERS'},{seq:30,action:'permit',src:'any',dst:'any',term:'REST'}] as Acl['rules']};n.mgmtAcl='MGMT-SSH';return;
  case 'panos':{const cidrs=nets.map(x=>`${x}/24`);(n as NetConfig&{panosPermittedIps?:string[]}).panosPermittedIps=cidrs;
   const pan=(n as {panos?:string[]}).panos;if(Array.isArray(pan)){(n as {panos?:string[]}).panos=[...pan.filter(l=>!/^set deviceconfig system permitted-ip /.test(l)),...cidrs.map(c=>`set deviceconfig system permitted-ip ${c}`)];}return;}
  case 'fortios':{const u=(n.users??=[]).find(x=>x.name==='admin')??n.users[0];if(!u)return;u.trusthosts=nets.slice(0,10).map(x=>`${x} 255.255.255.0`);
   /* a FortiGate / FortiSwitch whose config is a FortiOS tree shows (and recompiles) that tree: write the admin there too, or `show` would hide what the engine enforces */
   type Sec={settings:Record<string,string[]>;edits:Record<string,{settings:Record<string,string[]>;sections:Record<string,unknown>}>;order:string[]};const fos=(n as {fos?:{sections:Record<string,Sec>}}).fos;
   if(fos){const S=fos.sections['system admin']??={settings:{},edits:{},order:[]};if(!S.edits[u.name]){S.edits[u.name]={settings:{},sections:{}};S.order.push(u.name);}const e=S.edits[u.name].settings;
    e.accprofile??=[u.privilege===15?'super_admin':'prof_admin'];if(u.secret)e.password??=[u.secret];for(let i=1;i<=10;i++)delete e[`trusthost${i}`];u.trusthosts.forEach((h,i)=>{e[`trusthost${i+1}`]=h.split(/\s+/);});}
   return;}
  default:n.acls!['MGMT-SSH']={type:'standard',rules:nets.map((x,i)=>({seq:10*(i+1),action:'permit',src:x,srcWild:W}))};n.vty={...(n.vty??{transport:['ssh'],login:'local'}),acl:'MGMT-SSH'};}}

/* ---- VLAN 99 (Ian, 2026-12-13: block, and teach allow): PROTECT-MGMT, inbound on the gateway's user VLANs (data, voice), denies every management
   network and permits the rest (servers, VLAN 99 itself and the internet's replies to the APs are never filtered). A refused ping or SSH says so and
   gives the gateway's own lines that admit this host, placed above the deny. ---- */
export const PROTECT_MGMT_ACL='PROTECT-MGMT';
/** deny each management /24 (seq 100, 110 …), permit everything else (seq 1000); 10, 20 … stay free for admitted hosts */
export function protectMgmtAcl(mgNets:string[]):Acl{return {type:'extended',rules:[...mgNets.map((x,i)=>({seq:100+10*i,action:'deny' as const,proto:'ip' as const,src:'any',dst:x,dstWild:'0.0.0.255'})),{seq:1000,action:'permit',proto:'ip',src:'any',dst:'any'}]};}
/* the next sequence number above the first deny (10, 20 …) */
function admitSeq(gw:Device):{seq:number;deny:number}{const r=gw.net?.acls?.[PROTECT_MGMT_ACL]?.rules??[];const deny=Math.min(100,...r.filter(x=>x.action==='deny').map(x=>x.seq));const used=r.filter(x=>x.seq<deny).map(x=>x.seq);const seq=used.length?Math.max(...used)+10:10;return {seq:seq<deny?seq:deny-1,deny};}
export function vlanAdmitLines(gw:Device,src:string,dst:string):string[]{const net=dst.replace(/\.\d+$/,'.0');const nm=PROTECT_MGMT_ACL;const {seq,deny}=admitSeq(gw);
 switch(flavorOf(gw)){
  case 'nxos':return ['configure terminal',`ip access-list ${nm}`,`${seq} permit ip ${src}/32 ${net}/24`];
  case 'eos':return ['enable','configure terminal',`ip access-list ${nm}`,`${seq} permit ip host ${src} ${net}/24`];
  case 'aruba':return ['configure terminal',`access-list ip ${nm}`,`${seq} permit any ${src} ${net}/255.255.255.0`];
  case 'junos':{const t=`t${seq}`,F=`set firewall family inet filter ${nm} term ${t}`; /* t10, t20 …: the build's term names, numbered above the deny (t100) */return ['configure',`${F} from source-address ${src}/32`,`${F} from destination-address ${net}/24`,`${F} then accept`,`insert firewall family inet filter ${nm} term ${t} before term t${deny}`,'commit'];} /* a new term goes last: insert it above the deny */
  case 'fortios':return fosAdmitLines(gw,src,dst);
  case 'panos':return panosAdmitLines(gw,src,dst); /* VLAN 99 is its own zone; interzone traffic is denied unless a rule allows it */
  case 'ftd':return ['Firepower Device Manager › Policies › Access Control › + (add rule)',`Source network ${src}/32, destination network ${net}/24, action Allow`,'Place it above the rule that blocks VLAN 99, then Deploy']; /* the FTD diagnostic CLI is read-only: FDM configures it */
  default:return ['enable','configure terminal',`ip access-list extended ${nm}`,`${seq} permit ip host ${src} ${net} 0.0.0.255`];}}
export function vlanTeach(gw:Device,src:string,dst:string):string{
 return `${PROTECT_MGMT_ACL} on ${gw.name} keeps the user VLANs out of the management VLAN (VLAN 99), so a user PC cannot even reach a switch's management address. To allow this host for the lab: on ${gw.name}, ${vlanAdmitLines(gw,src,dst).map(l=>`\`${l}\``).join(' → ')}. Until then, manage the switches from a server or the console.`;}
