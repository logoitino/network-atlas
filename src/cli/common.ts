/* Shared helpers for the device CLIs and host shells: vendor flavour, interface naming/resolution,
   IPv4 math and NetConfig cloning. Nothing here mutates a Board. */
import {at,carrier,ports,type Board,type Device} from '../board.ts';
import {faceLabel,genericPortName,portDisplayName,registerCliNamer} from '../portNames.ts';
import {realPortName as physicalPortName} from '../physicalPorts.ts';
import {realPortName as cliPortAlias,deviceModelLabel} from '../references.ts';
import {jackFor,mgmtCliName} from '../panels.ts';
import type {NetConfig,SimEvent} from '../net/types.ts';
import {hash} from '../portTelemetry.ts';
import {portsWithLanes,stackMemberNumber} from '../net/topology.ts';

export type Flavor='opengear'|'nodegrid'|'ios'|'iosxr'|'nxos'|'eos'|'junos'|'sonic'|'fboss'|'ciena'|'f5'|'ise'|'netcloud'|'routeros'|'aruba'|'nvue'|'nvos'|'ftd'|'fortios'|'panos'|'ap'|'unifi'|'meraki'|'webui'|'none'|'host';

/** Extra persisted fields the CLI keeps on Device.net beyond the shared contract (sanitizeNet keeps unknown keys). */
export type NetExt=NetConfig&{
 features?:string[];                         // NX-OS `feature ospf` …
 helpers?:Record<string,string[]>;           // ip helper-address per iface key (slot or Vlan10)
 dhcpExcluded?:string[];                     // "A" or "A-B" (global ip dhcp excluded-address)
 startup?:string;                            // startup-config text snapshot (copy run start)
 enablePassword?:string;servicePwEnc?:boolean;noDomainLookup?:boolean;
 lines?:{con?:{password?:string;login?:boolean};vty?:{password?:string;login?:boolean;transport?:string}};
 stpVlan?:Record<string,number>;             // spanning-tree vlan N priority P
 portChannels?:Record<string,{description?:string;shutdown?:boolean}>; // interface port-channel N
 junosCommits?:{at:string;set:string[]}[];
 clockSet?:string;
 bannerLogin?:string;bannerExec?:string;
};
/** Per-interface fields the CLI writes beyond IfaceCfg (engine may adopt them). */
export type IfExt={ospfArea?:number;ospfPid?:number;mtu?:number;aclIn?:string;aclOut?:string;nat?:'inside'|'outside';
 /** Physical-layer settings rendered in every vendor's running config. */
 fec?:'rs'|'fc'|'off'|'auto';poe?:{mode:'auto'|'never'|'static';max?:number};storm?:{broadcast?:number;multicast?:number;unicast?:number;action?:'shutdown'|'trap'};lldp?:{tx?:boolean;rx?:boolean};cdp?:boolean};

const modelKey=(d:Device)=>String(d.modelKey??'');
/* flavorOf is a pure function of (model, reference, kind): memoised (it runs for every port name and log line) */
const FLAVOR_MEMO=new Map<string,Flavor>();
export function flavorOf(d:Device):Flavor{const k=`${d.modelKey??''}|${d.reference??''}|${d.kind}`;let f=FLAVOR_MEMO.get(k);if(f===undefined){f=flavorOfRaw(d);FLAVOR_MEMO.set(k,f);}return f;}
function flavorOfRaw(d:Device):Flavor{
 const m=modelKey(d),r=String(d.reference??'');
 if(d.kind==='patch'||d.kind==='power')return 'none';
 if(/^(cch-\d|cat6[a-]?-\d|fhd-\d|mpo-\d|hcm-\d|vcm-\d|blank-\d|shelf-\d|fap-ose-|pon-splitter|.*-blank$)/.test(m))return 'none';
 if(/^zpe-nodegrid/.test(m))return 'nodegrid';
 if(/^opengear/.test(m))return 'opengear';
 if(/^(wedge|minipack|backpack)/.test(m))return 'sonic';
 if(/^(asr-?9\d+|cisco-88\d+)/i.test(m))return 'iosxr';
 if(/^(ciena-(8112|waveserver|rls)|polatis-7000)/i.test(m))return 'ciena';
 if(/^f5-r\d+/i.test(m))return 'f5';
 if(/^cisco-sns-\d+/i.test(m))return 'ise';
 if(/^cradlepoint-/i.test(m))return 'netcloud';
 if(/^mikrotik-/i.test(m))return 'routeros';
 if(/^(sn\d|nvidia-sn|spectrum)/i.test(m))return 'nvue';
 if(/^(q\d{4}|qm\d|quantum|gb\d+-nvswitch)/i.test(m))return 'nvos';
 if(/^(ms\d|mr\d|mg\d|mv\d|mx(6[4-8]|75|8[45]|95|105|250|450)\b)/.test(m))return 'meraki';
 if(r.startsWith('nexus')||/^(n9k|nexus)/.test(m))return 'nxos';
 if(r.startsWith('qfx')||/^(ex|qfx|mx|srx|ptx)\d/.test(m))return 'junos';
 if(/7368|arista|^dcs-/.test(m))return 'eos';
 if(/^cx-?\d/.test(m)||r.startsWith('cx-'))return 'aruba';
 if(/^(fortigate|fg-|fs-\d)/.test(m))return 'fortios';
 if(/^pa-\d/.test(m))return 'panos';
 if(/^fpr-?\d/.test(m))return 'ftd';
 if(/^(udm|ucg|udr|uxg|usg|usw|ux\d|ux7|unvr|uck|express)/i.test(m))return 'unifi';
 if(d.kind==='ap')return 'ap';
 if(/^(archer|deco)/.test(m))return 'webui';
 if(/^nokia-g|ont|ciena-3803/.test(m))return 'none';
 if(d.kind==='switch'||d.kind==='router'||d.kind==='firewall')return 'ios';
 return 'host';
}

// ---------------------------------------------------------------- interface names
const legacyName=(d:Device,p:string)=>d.reference?physicalPortName(d,p):cliPortAlias(d,p);
/** Short interface name the device prints (Gi1/0/1, Ethernet1/49, xe-0/0/0, eth1/1/1 …). */
// The board the CLI is currently running against (set by runLiveCli): breakout lanes and stack member numbers depend on it.
let CUR_B:Board|undefined;
export const setCliBoard=(b?:Board)=>{CUR_B=b;};
/** Ports with breakout heads expanded into their lane interfaces (Fo45/1…/4) when a breakout cable is fitted. */
export const lanePorts=(d:Device):readonly string[]=>{const base=CUR_B&&CUR_B.devices.some(x=>x.id===d.id)?portsWithLanes(CUR_B,d):ports(d);const bo=(d.net as {breakout?:Record<string,{legs:number}>}|undefined)?.breakout;
 if(!bo)return base;return base.flatMap(p=>bo[p]&&!p.includes('/')?Array.from({length:bo[p].legs},(_,i)=>`${p}/${i+1}`):[p]);};
const laneName=(d:Device,base:string,lane:number)=>{
 if(/^swp\d+$/.test(base))return `${base}s${lane-1}`;
 if(flavorOf(d)==='sonic'&&/^Ethernet(\d+)$/.test(base)){const n0=Number(base.slice(8));return `Ethernet${n0+(lane-1)}`;}
 if(flavorOf(d)==='eos'&&/^Ethernet\d+\/1$/.test(base))return base.replace(/\/1$/,`/${lane}`); /* EOS: QSFP port n is Ethernet<n>/1 (its first lane); a breakout adds Ethernet<n>/2-4, not Ethernet<n>/1/2 */
 if(/^(eth|Ethernet)\d+\/\d+\/1$/.test(base))return base.replace(/\/1$/,`/${lane}`);
 if(/^(et|xe)-\d+\/\d+\/\d+$/.test(base))return `${base.replace(/^et-/,'xe-')}:${lane-1}`;
 return `${base}/${lane}`;
};
const stackNo=(d:Device)=>{if(!CUR_B||d.kind!=='switch')return 1;try{return stackMemberNumber(CUR_B,d.id);}catch{return 1;}};
/** Switch number applied at the last reload (StackWise Virtual / `switch N renumber M`); a pending renumber does not rename ports. */
export const chassisNo=(d:Device):number=>{const n=d.net as {svl?:{switchNumber?:number};switchNumber?:number}|undefined;return flavorOf(d)==='ios'&&d.kind==='switch'?(n?.svl?.switchNumber??n?.switchNumber??1):1;};
export const cliName=(d:Device,p:string):string=>{
 {const lm=/^(\w+)\/(\d)$/.exec(p);if(lm&&ports(d).includes(lm[1]))return laneName(d,cliName(d,lm[1]),Number(lm[2]));}
 const k=stackNo(d)>1?stackNo(d):chassisNo(d);if(k>1){const raw=cliNameRaw(d,p);return /^(ge|xe|et|mge)-0\//.test(raw)?raw.replace(/^(\w+)-0\//,`$1-${k-1}/`):raw.replace(/^([A-Za-z]+)1\//,`$1${k}/`);}
 return cliNameRaw(d,p);};
const cliNameRaw=(d:Device,p:string):string=>{
 // stack and service sockets are not CLI interfaces: their printed name (StackPort1, et-0/1/0, Console, PSU 1) — src/portNames.ts
 if(/^(Sk|Pwr|Out|Con|Usb|Ser)\d+$/.test(p)){const f=faceLabel(d,p),h=f?.split(' · ')[0].replace(/\s*\([^)]*\)/g,'').trim();
  /* Catalyst StackWise: IOS-XE names the stack ports StackPort<member>/<n> (show switch stack-ports); Junos VC ports keep their printed et-0/1/x */
  const sk=/^Sk(\d+)$/.exec(p);if(sk&&flavorOf(d)==='ios'&&(!h||/^Stack/i.test(h)))return `StackPort1/${sk[1]}`; /* member number applied by cliName */
  return h&&!/^(Sk|Pwr|Out|Con|Usb|Ser)\d+$/.test(h)?h:genericPortName(p);}
 if(p==='Mgmt0'){const f0=flavorOf(d);return f0==='nxos'?'mgmt0':f0==='eos'&&!/7804/.test(String(d.modelKey))?'Management1':f0==='junos'?(/^(mx|srx|ptx)/.test(String(d.reference??d.modelKey))?'fxp0':'em0'):f0==='aruba'||f0==='f5'?'mgmt':f0==='iosxr'?`MgmtEth0/${/^asr-?9001/i.test(String(d.modelKey??''))?'RSP0':'RP0'}/CPU0/0`:f0==='sonic'?'eth0':f0==='ios'&&d.modelKey==='c9800-40'?'GigabitEthernet0':mgmtCliName(d);}
 const f=flavorOf(d);
 if(f==='sonic'){const j=jackFor(d,p)?.label?.split(' · ')[0];if(j&&/^Ethernet\d+$/.test(j))return j;const i=Math.max(0,ports(d).indexOf(p));return `Ethernet${i*4}`;}
 if(f==='iosxr'){const j=jackFor(d,p)?.label?.split(' · ')[0];if(j&&!/\s/.test(j))return j;const i=Math.max(0,ports(d).indexOf(p));return `TenGigE0/0/0/${i}`;}
 if(f==='ciena'){const j=jackFor(d,p)?.label?.split(' · ')[0];if(j&&!/\s/.test(j))return j;}
 if(f==='f5'||f==='netcloud'||f==='routeros'){const j=jackFor(d,p)?.label?.split(' · ')[0];if(j&&!/\s/.test(j))return j;}
 if(f==='ise'){const j=jackFor(d,p)?.label?.split(' · ')[0];if(j)return j;}
 if(f==='unifi'&&(d.kind==='switch'||d.kind==='router')){const j=jackFor(d,p)?.label?.match(/^Port \d+/)?.[0];if(j)return j.replace(' ','');if(d.kind==='router'){const idx=Math.max(0,ports(d).indexOf(p));return `eth${idx}`;}}
 if(f==='nvue'){const j=jackFor(d,p)?.label;if(j&&/^swp\d/.test(j))return j.split(/\s/)[0];const ps=ports(d).filter(x=>!/^(Sk|Mg|Con)/.test(x));const i=ps.indexOf(p);return i>=0?`swp${i+1}`:p.toLowerCase();}
 if(f==='eos'){const j=jackFor(d,p)?.label?.split(' · ')[0].split(' (')[0];/* faceplate notes such as "Ethernet1 (1G PoE 30 W)" are not part of the name */if(j&&/^Et/.test(j))return j;const i=ports(d).indexOf(p);return `Ethernet${p.startsWith('Fo')?31+ports(d).filter(x=>x.startsWith('Fo')).indexOf(p):i+1}/1`;}
 if(d.kind==='server')return serverIfName(d,p);
 const j0=jackFor(d,p)?.label;const j=j0&&j0.includes(' · ')?j0.split(' · ')[0]:j0;/* module jacks: "Serial0/1/0 · Smart Serial" → Serial0/1/0 */const n=j&&!/\s/.test(j)?j:legacyName(d,p);
 if(/\s/.test(n)){

  const i=Math.max(0,ports(d).indexOf(p));
  /* gear without an interface CLI (PCs, phones, UniFi/Meraki APs): the printed port name from src/portNames.ts, never a made-up interface */
  if(d.kind==='workstation'||d.kind==='phone'||d.kind==='ap'||!['switch','router','firewall','server','patch','power'].includes(String(d.kind)))return portDisplayName(d,p,'short');
  return d.kind==='firewall'?`Ethernet1/${i+1}`:`Ethernet${i}`;
 }
 return n.replace('TenGigabitEthernet','Te').replace(/^TenGi(?=\d)/,'Te').replace('GigabitEthernet','Gi').replace('TwentyFiveGigE','Twe').replace('HundredGigE','Hu');
};
/** IOS long form for show ip interface brief / running-config (GigabitEthernet1/0/1). */
export function longIf(d:Device,p:string):string{
 const s=cliName(d,p);
 return s.replace(/^Gi(?=\d)/,'GigabitEthernet').replace(/^(Te|TenGi)(?=\d)/,'TenGigabitEthernet').replace(/^Twe(?=\d)/,'TwentyFiveGigE').replace(/^Hu(?=\d)/,'HundredGigE').replace(/^Fo(?=\d+\/)/,'FortyGigabitEthernet');
}
const splitIf=(n:string):[string,string]=>{const m=n.trim().match(/^([A-Za-z][A-Za-z-]*?)\s*(\d[\d/:.-]*)?$/);if(m)return [m[1].toLowerCase(),m[2]??''];return ['',n.trim()];};
/** Resolve any typed interface form (GigabitEthernet1/0/1, gi1/0/1, g1/0/1, Te1/1/1, e1/49, eth1/1, xe-0/0/0, Cu1) to a simulator slot. */
export function resolveIf(d:Device,tok:string):string|undefined{
 if(tok==='Mgmt0'&&ports(d).includes('Mgmt0'))return 'Mgmt0';
 if(ports(d).includes('Mgmt0')){const f0=flavorOf(d);const re=f0==='nxos'?/^mgmt ?0$/i:f0==='eos'?/^ma(n(a(g(e(m(e(n(t)?)?)?)?)?)?)?)? ?1(\/1)?$/i:f0==='junos'?/^(em0|fxp0)$/i:f0==='aruba'?/^mgmt$/i:f0==='panos'?/^mgt$/i:f0==='sonic'||f0==='nvue'?/^eth0$/i:f0==='iosxr'?/^mgmteth\S*$/i:null;if(re?.test(tok))return 'Mgmt0';
  if(f0==='ios'&&/^(mgmt|em|ma|management)\d/i.test(tok))return undefined;}
 const r=resolveIf0(d,tok);if(r)return r;
 /* end hosts and APs: the OS adapter names (Windows "Ethernet", Linux eth0/eth1, AP Gi0) still address their wired NICs in order */
 if(!['switch','router','firewall','server','patch','power'].includes(String(d.kind))){const nics=ports(d).filter(x=>/^(Cu|Fo)\d/.test(x));const m=tok.trim().match(/^(?:ethernet|eth|gigabitethernet|gi)\s*(\d*)$/i);if(m&&nics.length){const i=m[1]===''?0:Number(m[1]);return /^(ethernet)$/i.test(tok.trim())?nics[0]:nics[i];}}
 // stacked switch: also accept the member-local name (Gi1/0/24 typed on member 2 = Gi2/0/24)
 const k=stackNo(d);if(k>1){const m=tok.trim().match(/^([A-Za-z-]*?)\s*1\/(\d+\/\d+.*)$/);if(m)return resolveIf0(d,`${m[1]}${k}/${m[2]}`);const j=tok.trim().match(/^(ge|xe|et|mge)-0\/(.*)$/);if(j)return resolveIf0(d,`${j[1]}-${k-1}/${j[2]}`);}
}
function resolveIf0(d:Device,tok:string):string|undefined{
 const t=tok.trim();if(!t)return;
 const [ta,tn]=splitIf(t);
 for(const p of lanePorts(d)){
  if(p.toLowerCase()===t.toLowerCase())return p;
  for(const name of [longIf(d,p),cliName(d,p)]){
   if(name.toLowerCase()===t.toLowerCase())return p;
   const [a,n]=splitIf(name);
   if(n&&n===tn&&(ta===''?a==='':a.startsWith(ta)||(ta==='tengi'&&a==='tengigabitethernet')||(ta==='te'&&a==='tengige')||(ta==='hu'&&a==='hundredgige')||(ta==='fh'&&a==='fourhundredgige')||(ta==='fo'&&a==='fortygige')||(ta==='eth'&&a==='ethernet')))return p;
  }
 }
 // SONiC backward-compatible alias: accept PIM/port `eth<M>/<P>/<lane>` on OCP switches so older saved scripts still resolve
 if(flavorOf(d)==='sonic'){
  const em=t.match(/^eth(\d+)\/(\d+)(?:\/(\d+))?$/i);
  if(em){const mod=+em[1],pt=+em[2],ln=Math.max(1,+(em[3]??1))-1;const base=mod>1?((mod-1)*16+pt-1)*4:String(d.modelKey??'').startsWith('wedge400')&&pt>32?128+(pt-33)*8:d.modelKey==='minipack3'?(pt-1)*8:(pt-1)*4;const want=`Ethernet${base+ln}`;for(const p of lanePorts(d))if(cliName(d,p)===want)return p;}
 }
}
/** `g1/0/1-3, g1/0/4` → slots, or an error token. */
export function resolveRange(d:Device,raw:string):{ports?:string[];bad?:string}{
 const out:string[]=[];
 for(const part0 of raw.split(',')){
  const part=part0.trim().replace(/\s*-\s*/,'-');if(!part)continue;
  const m=part.match(/^(.*?)(\d+)-(\d+)$/);
  if(m&&!resolveIf(d,part)){
   const [,head,lo,hi]=m;for(let i=Number(lo);i<=Number(hi);i++){const p=resolveIf(d,head+i);if(!p)return {bad:part};out.push(p);} 
  }else{const p=resolveIf(d,part);if(!p)return {bad:part};out.push(p);}
 }
 return out.length?{ports:[...new Set(out)]}:{bad:raw};
}

// ---------------------------------------------------------------- IPv4
export const IPV4=/^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
export const isIp=(s:string)=>IPV4.test(s);
export const ip2n=(s:string)=>s.split('.').reduce((a,o)=>a*256+Number(o),0);
export const n2ip=(n:number)=>[24,16,8,0].map(s=>Math.floor(n/2**s)%256).join('.');
export const len2mask=(l:number)=>n2ip(l===0?0:(0xffffffff-(2**(32-l)-1)));
export const mask2len=(m:string)=>{const n=ip2n(m);let l=0;for(let i=31;i>=0;i--){if(Math.floor(n/2**i)%2)l++;else break;}return l;};
export const isMask=(m:string)=>isIp(m)&&len2mask(mask2len(m))===m;
export const netOf=(ip:string,mask:string)=>n2ip(ip2n(ip)-ip2n(ip)%2**(32-mask2len(mask)));
export const bcastOf=(ip:string,mask:string)=>n2ip(ip2n(netOf(ip,mask))+2**(32-mask2len(mask))-1);
export const wildToMask=(w:string)=>n2ip(0xffffffff-ip2n(w));
export const maskToWild=(m:string)=>n2ip(0xffffffff-ip2n(m));
export const inSubnet=(ip:string,net:string,mask:string)=>netOf(ip,mask)===netOf(net,mask);
export const classfulLen=(ip:string)=>{const o=Number(ip.split('.')[0]);return o<128?8:o<192?16:24;};
export function parseCidr(s:string):{ip:string;mask:string;len:number}|undefined{const m=s.match(/^(\d+\.\d+\.\d+\.\d+)\/(\d{1,2})$/);if(!m||!isIp(m[1])||Number(m[2])>32)return;return {ip:m[1],len:Number(m[2]),mask:len2mask(Number(m[2]))};}

// ---------------------------------------------------------------- board helpers
export const cloneNet=(d:Device):NetExt=>structuredClone(d.net??{}) as NetExt;
export const extOf=(d:Device):NetExt=>(d.net??{}) as NetExt;
export function patchDevice(b:Board,id:string,delta:Partial<Device>):Board{return {...b,devices:b.devices.map(x=>x.id===id?{...x,...delta}:x)};}
export function cableOn(b:Board,id:string,p:string){return b.cables.find(x=>(x.a.device===id&&x.a.port===p)||(x.b.device===id&&x.b.port===p));}
export const linkUp=(b:Board,d:Device,p:string)=>{const c=cableOn(b,d.id,p);return Boolean(c&&carrier(b,c))&&!d.disabled.includes(p);};
/** Valid hostname (RFC 1123 label: letters, digits, hyphen; ≤63) from a free-form display name: the part before a
    "·"/"|"/"—" model suffix, spaces and other characters → hyphen, no leading/trailing hyphen ("Leaf-1 · Nexus" → "Leaf-1"). */
export function toHostname(name:string,fallback='Device',dots=false):string{const base=name.split(/\s*[·•|—–]\s*|\s+-\s+/)[0]??'';
 const h=base.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(dots?/[^A-Za-z0-9.-]+/g:/[^A-Za-z0-9-]+/g,'-').replace(/-{2,}/g,'-').replace(/^[-.]+|[-.]+$/g,'').slice(0,dots?253:63).replace(/[-.]+$/,'');return h||fallback;}
/** CLI hostname: net.hostname when configured, else the sanitised display name — used by prompts, running-config and LLDP/CDP system names. */
export const hostLabel=(d:Device)=>{const h=(d.net as {hostname?:string}|undefined)?.hostname;const dots=['sonic','fboss','host','nvue','nvos','nodegrid'].includes(flavorOf(d) as string);return h&&(dots?/^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/:/^[A-Za-z0-9][A-Za-z0-9-]{0,62}$/).test(h)?h:toHostname(d.name,d.kind==='router'?'Router':d.kind==='switch'?'Switch':'Device',dots);};
export const isOcpHost=(d:Device)=>/^(yosemite|tioga|grand-teton|bryce)/.test(String(d.modelKey??''));
export const serialOf=(d:Device,prefix='FOC')=>`${prefix}${(hash(d.id+'sn')%9000+1000)}${String.fromCharCode(65+hash(d.id)%26)}${String.fromCharCode(65+hash(d.id+'x')%26)}${(hash(d.id+'y')%90+10)}`;
export const uptimeOf=(d:Device)=>{const bt=(d.net as {bootedAt?:number}|undefined)?.bootedAt;if(bt){const mins=Math.max(0,Math.floor((Date.now()-bt)/60000));const days=Math.floor(mins/1440),h=Math.floor(mins%1440/60),m=mins%60;return {days,h,m,text:days?`${days} day${days===1?'':'s'}, ${h} hour${h===1?'':'s'}, ${m} minute${m===1?'':'s'}`:h?`${h} hour${h===1?'':'s'}, ${m} minute${m===1?'':'s'}`:`${m} minute${m===1?'':'s'}`};}const days=hash(d.id+'up')%40+1,h=hash(d.id+'uph')%24,m=hash(d.id+'upm')%60;return {days,h,m,text:`${days} day${days===1?'':'s'}, ${h} hour${h===1?'':'s'}, ${m} minute${m===1?'':'s'}`};};
export {deviceModelLabel,at};
/** Model PID as printed by show version / inventory. */
export function pidOf(d:Device):string{
 const m=modelKey(d),ref=d.reference??m;
 if(ref==='nexus-93180yc-fx3')return 'N9K-C93180YC-FX3';
 if(ref==='qfx5120-48y')return 'QFX5120-48Y-AFI';
 if(ref==='cx-8325-jl625a')return 'JL625A';
 if(m)return m.toUpperCase();
 return ({switch:'C9300-48P',router:'C8300-2N2S-4T2X',firewall:'FPR-1140',server:'R760',workstation:'PRECISION-5680',ap:'CW9166I',phone:'CP-8841',patch:'CCH-01U'} as Record<string,string>)[d.kind];
}
/** Hop IPs out of a traceroute SimResult: SimResult.hops when the engine provides it, else numbered hop lines only. */
export function hopsFrom(lines:string[],events:SimEvent[],res?:unknown):(string|null)[]{
 const h=(res as {hops?:unknown[]}|undefined)?.hops;
 if(Array.isArray(h)&&h.length)return h.map(x=>typeof x==='string'?x:x&&typeof x==='object'?((x as {ip?:string;from?:string}).ip??(x as {from?:string}).from??null):null);
 const hops:(string|null)[]=[];
 for(const l of lines){if(!/^\s*\d+\s/.test(l))continue;const m=l.match(/(\d+\.\d+\.\d+\.\d+)/);hops.push(m?m[1]:null);}
 if(!hops.length&&!lines.length)for(const e of events)if(e.kind==='ICMP'&&e.action==='reply'){const m=e.summary.match(/(\d+\.\d+\.\d+\.\d+)/);if(m&&!hops.includes(m[1]))hops.push(m[1]);}
 return hops;
}
/** Count echo replies that made it back to the source in a ping SimResult. */
export function pingTally(ev:SimEvent[],from:string,count:number,ok:boolean):{replies:number;unreachable:boolean;marks:string}{
 let r=ev.filter(e=>e.kind==='ICMP'&&e.device===from&&e.action==='receive'&&/reply/i.test(e.summary)).length;
 if(r>count)r=count;if(r===0&&ok)r=count;
 const unreachable=!ok&&ev.some(e=>e.action==='drop'&&/unreach|no route/i.test(e.reason??e.summary));
 const lost=count-r;
 return {replies:r,unreachable,marks:(unreachable?'U.'.repeat(count).slice(0,lost):'.'.repeat(lost))+'!'.repeat(r)};
}

/** Ports in faceplate order (numeric order of the printed names), never simulator slot order. */
const OP_MEMO=new WeakMap<Device,{k:string;v:string[]}>();
/* memoised per device object on what the order reads (model, hardware / optics, breakout lanes, interface names) */
export function orderedPorts(d:Device):string[]{const k=`${d.modelKey??''}|${d.reference??''}|${d.kind}|${JSON.stringify(d.hw??null)}|${JSON.stringify(d.optics??null)}|${JSON.stringify((d.net as {breakout?:unknown}|undefined)?.breakout??null)}|${JSON.stringify((d as {opticPn?:unknown}).opticPn??null)}`;
 const h=OP_MEMO.get(d);if(h&&h.k===k)return [...h.v];const v=orderedPorts0(d);OP_MEMO.set(d,{k,v});return [...v];}
function orderedPorts0(d:Device):string[]{
 const key=(p:string)=>(cliName(d,p).match(/\d+/g)??['999']).map(Number);
 const pre=(p:string)=>/^(Te|Tw|Hu|Fo|xe|et|Eth.*\/(49|5\d))/.test(cliName(d,p))?1:0;
 return [...lanePorts(d)].filter(p=>!/^Sk\d/.test(p)&&p!=='Mgmt0').sort((a,b)=>{const ka=key(a),kb=key(b);for(let i=0;i<Math.max(ka.length,kb.length);i++){const x=(ka[i]??-1)-(kb[i]??-1);if(x)return x;}return pre(a)-pre(b);});
}

/** Linux interface name for a server port, derived from the faceplate label so the OS view and the UI agree:
 *  "eth0 · …" → eth0, "LOM port N" / "OCP 1GbE BASE-T port N" → enoN, "OCP NIC port N" → ens3f(N-1),
 *  "PCIe … port N" → ens1f(N-1), dedicated iDRAC/iLO/BMC → idrac/ilo/bmc, Meta OCP hosts → ethN, unlabeled → eno1/eno2/ens1f0/ens1f1. */
export function serverIfName(d:Device,p:string):string{
 const j=jackFor(d,p)?.label??'';let m:RegExpMatchArray|null;const idx=Math.max(0,ports(d).indexOf(p));
 if((m=j.match(/^([a-z][a-z0-9]*) · /))||(m=j.match(/^[A-Z][^·]* · ([a-z][a-z0-9]*) · /)))return m[1]; /* the faceplate label's interface name (panels hostIfNameOf) is the one source */
 if(/iDRAC/i.test(j))return 'idrac';if(/\biLO\b/.test(j))return 'ilo';if(/\bBMC\b/i.test(j))return 'bmc';
 if((m=j.match(/^LOM port (\d+)/i))||(m=j.match(/BASE-T port (\d+)/i)))return `eno${m[1]}`;
 if((m=j.match(/^OCP NIC port (\d+)/i)))return `ens3f${Number(m[1])-1}`;
 if((m=j.match(/PCIe.*port (\d+)/i)))return `ens1f${Number(m[1])-1}`;
 if(isOcpHost(d))return `eth${idx}`;
 return ({Cu1:'eno1',Cu2:'eno2',Fo1:'ens1f0',Fo2:'ens1f1'} as Record<string,string>)[p]??`eth${idx}`;
}

/** The interface name a device's CLI prints for a port (swp12, eno1, Gi1/0/1, Ethernet1/49/2, ge-1/0/3 …) — breakout
    lanes and stack member numbers included. Use this from the path inspector / link tables so names match the console. */
export function cliPortName(b:Board,d:Device,port:string):string{const prev=CUR_B;CUR_B=b;try{return cliName(d,port);}finally{CUR_B=prev;}}
/** Board most recently handed to the CLI (setCliBoard) — for helpers that only receive a device. */
export const curBoard=():Board|undefined=>CUR_B;
/* ---- IOS password encodings: type 7 (reversible Vigenère, the real IOS algorithm) and type 9 (one-way). */
const XLAT='dsfd;kfoA,.iyewrkldJKDHSUBsgvca69834ncxv9873254k;fg87';
/** `service password-encryption` type 7 text for a password (seed 0-15 chosen from the text so output is stable) */
export function type7Encode(pw:string,seed?:number):string{let h=0;for(const ch of pw)h=(h*31+ch.charCodeAt(0))>>>0;const s0=seed??h%16;return String(s0).padStart(2,'0')+Array.from(pw).map((ch,i)=>((ch.charCodeAt(0)^XLAT.charCodeAt((s0+i)%53))&255).toString(16).toUpperCase().padStart(2,'0')).join('');}
/** decode a type 7 string back to the password (undefined when malformed) */
export function type7Decode(t:string):string|undefined{if(!/^\d{2}([0-9A-Fa-f]{2})*$/.test(t))return undefined;const s0=Number(t.slice(0,2));if(s0>15)return undefined;let out='';for(let i=2,k=0;i<t.length;i+=2,k++)out+=String.fromCharCode(parseInt(t.slice(i,i+2),16)^XLAT.charCodeAt((s0+k)%53));return out;}
const h32=(x:string)=>{let h=2166136261;for(const ch of x){h^=ch.charCodeAt(0);h=Math.imul(h,16777619)>>>0;}return h>>>0;};
/** deterministic one-way "type 9" text for a secret (stands in for scrypt) */
export const secret9=(pw:string)=>`$9$${h32(pw).toString(36)}$${h32(pw+'s').toString(36)}${h32('x'+pw).toString(36)}`;
/** does a typed password match a stored secret? (plain text, or a type 5/8/9 hash entered as `secret 9 $9$…`) */
export function secretOk(stored:{secret?:string;secretType?:string|number}|undefined,pw:string):boolean{if(!stored||stored.secret===undefined)return false;return stored.secretType&&String(stored.secretType)!=='0'?secret9(pw)===stored.secret:stored.secret===pw;}

// v38: src/portNames.ts reads CLI interface names through this registration (keeps portNames free of import cycles)
registerCliNamer({cliName,flavorOf});
