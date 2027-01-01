/** v86: what a range scan saw, in words a person uses. The scanner (collectorScript.ts) only reports facts: open ports, announced
 *  services, the maker's half of the hardware address. This file works out what each device probably is, says why, and compares
 *  two scans. A guess is called a guess; a device that gave nothing away stays "Unknown device". */
import type {Board,Device,Kind} from '../board.ts';
import {makerOf} from './ouiData.ts';

/** the facts about one address, as the scanner wrote them (parseSeen keeps only these) */
export type Seen={how:string[];ports:number[];services:string[];id?:string;oui?:string;privateAddress?:boolean;self?:boolean;gateway?:boolean;says?:Record<string,string>;upnp?:{name?:string;maker?:string;model?:string;type?:string}};
/** what Atlas keeps with the board, so the next scan can be compared */
export type ScanEntry={id?:string;name:string;ip:string;what:string;ports:number[];maker?:string;why?:string;read?:boolean;/** the hardware drawn is the model it says it is */exact?:boolean;/** only named by another device, never contacted */mentioned?:boolean};
export type ScanMemory={range:string;/** which computer ran it: the codes of another one do not match */by?:string;devices:ScanEntry[]};
/** the name of what stands in for the wiring a scan cannot see */
export const STAND_IN='LAN-wiring-not-seen';
/** devices on the board that a scan only saw, and the stand-in: their hardware and cables are not known */
export function seenOnly(b:Board):Set<string>{const s=b.liveOps?.scan;if(!s)return new Set();const n=new Set(s.devices.filter(d=>!d.read||!d.exact).map(d=>d.name));return new Set(b.devices.filter(d=>n.has(d.name)||d.name.startsWith(STAND_IN)).map(d=>d.id));}
export type Draw={kind:Kind;modelKey?:Device['modelKey'];label:string};
export type Identity={what:string;maker?:string;model?:string;why:string;draw:Draw};

const PORT_WORDS:Record<number,string>={22:'SSH login',53:'DNS',80:'web page',139:'file sharing',443:'secure web page',445:'file sharing',515:'printing',548:'Apple file sharing',554:'camera video',631:'printing',1400:'Sonos',3389:'remote desktop',5000:'AirPlay or storage page',5357:'Windows discovery',7000:'AirPlay',8008:'Google Cast',8009:'Google Cast',8080:'web page',8123:'Home Assistant',8443:'secure web page',32400:'Plex',62078:'iPhone / iPad sync'};
/** "web page, printing": what the open ports mean, each word once */
export const portWords=(ports:number[])=>[...new Set(ports.map(p=>PORT_WORDS[p]??`port ${p}`))].join(', ');

const str=(v:unknown,n:number)=>typeof v==='string'&&v.trim()?v.trim().slice(0,n):undefined;
/** the scanner's facts from an untrusted file: unknown keys dropped, sizes capped. undefined when there are none */
export function parseSeen(v:unknown):Seen|undefined{
 if(!v||typeof v!=='object'||Array.isArray(v))return undefined;
 const o=v as Record<string,unknown>,list=(x:unknown,n:number)=>Array.isArray(x)?x.filter((s):s is string=>typeof s==='string').slice(0,n).map(s=>s.slice(0,60)):[];
 const out:Seen={how:list(o.how,8),services:list(o.services,40),ports:Array.isArray(o.ports)?o.ports.filter((p):p is number=>Number.isInteger(p)&&(p as number)>0&&(p as number)<65536).slice(0,60):[]};
 const id=str(o.id,40),oui=str(o.oui,6);if(id)out.id=id;if(oui&&/^[0-9a-f]{6}$/i.test(oui))out.oui=oui.toUpperCase();
 for(const k of ['privateAddress','self','gateway'] as const)if(o[k]===true)out[k]=true;
 const words=(x:unknown)=>x&&typeof x==='object'&&!Array.isArray(x)?Object.fromEntries(Object.entries(x).filter((e):e is [string,string]=>typeof e[1]==='string').slice(0,12).map(([k,s])=>[k.slice(0,20),s.slice(0,60)])):{};
 const says=words(o.says),upnp=words(o.upnp);if(Object.keys(says).length)out.says=says;if(Object.keys(upnp).length)out.upnp=upnp;
 return out;
}

const LAPTOP:Draw={kind:'workstation',label:'a laptop'},TOWER:Draw={kind:'workstation',modelKey:'optiplex-7010t',label:'a desktop computer'},CAMERA:Draw={kind:'workstation',modelKey:'g5-bullet',label:'a camera'},ROUTER:Draw={kind:'router',modelKey:'archer-ax55',label:'a home router'},AP:Draw={kind:'ap',modelKey:'u6-pro',label:'an access point'};
const NET_MAKERS=new Set(['Ubiquiti','TP-Link','NETGEAR','Linksys','D-Link','eero','Cisco','Cisco Meraki','HPE Aruba','Arista','Juniper','MikroTik','Fortinet','Palo Alto Networks','Huawei','Calix','Nokia','Sagemcom','Technicolor','ARRIS']);
const HOME_MAKERS=new Set(['Espressif','Tuya','Philips Hue','Ecobee','iRobot','Nest']),CAM_MAKERS=new Set(['Reolink','Hikvision','Dahua','Wyze','Ring']),NAS_MAKERS=new Set(['Synology','QNAP','Western Digital']);

/** What a device probably is. The order matters: what a device says about itself comes before what its maker usually builds. */
export function identify(name:string,s:Seen):Identity{
 const maker=s.upnp?.maker&&!/^(unknown|manufacturer)$/i.test(s.upnp.maker)?s.upnp.maker:s.says?.usb_mfg??s.says?.manufacturer??makerOf(s.oui);
 const model=s.says?.md??s.says?.ty??s.says?.am??s.says?.usb_mdl??s.upnp?.model??s.says?.model;
 const has=(...p:number[])=>p.some(x=>s.ports.includes(x)),svc=(...n:string[])=>n.some(x=>s.services.some(y=>y.startsWith(x+'.'))),text=`${name} ${model??''} ${s.says?.model??''} ${maker??''}`;
 const is=(what:string,why:string,draw:Draw):Identity=>({what,...(maker?{maker}:{}),...(model?{model}:{}),why,draw});
 if(s.gateway||/InternetGatewayDevice/i.test(s.upnp?.type??''))return is('Router',s.gateway?'this network’s way out':'it says it is an internet gateway',s.gateway?ROUTER:AP);
 if(s.self)return is('This computer','the computer the scan ran on',LAPTOP);
 if(/print|laserjet|jetdirect|officejet|multi-environment/i.test(s.says?.snmp??''))return is('Printer','it says so over SNMP',TOWER);
 if(/phone/i.test(s.says?.snmp??''))return is('Desk phone','it says so over SNMP',LAPTOP);
 if(/\bAppleTV|Apple TV\b/i.test(text))return is('TV or streaming box','it says it is an Apple TV',TOWER);
 if(NAS_MAKERS.has(maker??'')||/DiskStation|RackStation|\bQNAP\b/i.test(text))return is('Network storage',`${maker??'its maker'} makes storage`,TOWER);
 if(/MacBook|iMac|\bMac(?:mini|Pro|Studio)?\d/i.test(text)||svc('_companion-link')&&has(445,548,22))return is('Mac','it says it is one',LAPTOP);
 if(/AudioAccessory|HomePod/i.test(text)||svc('_sonos')||has(1400)||/Sonos|Bose/.test(maker??'')||svc('_googlecast')&&/\b(mini|home|audio|speaker|hub)\b/i.test(model??''))return is('Smart speaker',svc('_googlecast','_airplay','_sonos')?'it offers to play music':'it answers like a speaker',TOWER);
 if((svc('_ipp','_ipps','_printer','_pdl-datastream')||has(515,631)||/^(Brother|Canon|Epson)$/.test(maker??''))&&!has(548)&&!svc('_companion-link'))return is('Printer','it offers printing',TOWER);
 if(svc('_googlecast','_androidtvremote2','_amzn-wplay')||has(8008,8009)||/Roku|Vizio|Hisense|TCL|Chromecast|Fire ?TV|\bTV\b/i.test(text))return is('TV or streaming box','it offers to show video',TOWER);
 if(has(554)||svc('_rtsp','_axis-video')||CAM_MAKERS.has(maker??''))return is('Camera',has(554)?'it offers camera video':`${maker??'its maker'} makes cameras`,CAMERA);
 if(has(8123)||svc('_home-assistant'))return is('Home Assistant','it runs Home Assistant',TOWER);
 if(has(62078)||/iPhone|iPad/i.test(text))return is('iPhone or iPad',has(62078)?'it answers like one':'its name says so',LAPTOP);
 if(svc('_airplay')&&maker&&maker!=='Apple')return /Samsung|LG|Sony|Hisense|TCL|Vizio|Roku/i.test(maker)?is('TV or streaming box',`it offers AirPlay, and ${maker} makes TVs`,TOWER):is('TV or speaker','it offers AirPlay',TOWER);
 if(has(3389,5357))return is('Windows computer','it answers like Windows',TOWER);
 if(svc('_hue','_hap','_matter')||HOME_MAKERS.has(maker??''))return is('Smart home device',svc('_hue','_hap','_matter')?'it offers home control':`${maker} parts are common in smart home devices`,TOWER);
 if(maker==='Nintendo')return is('Game console','its maker',TOWER);
 if(NET_MAKERS.has(maker??''))return is('Network device','its maker builds routers, switches and access points',AP);
 if(has(445,139,548))return is('Computer or file server','it shares files',TOWER);
 if(has(22))return is('Linux computer or network device','it offers SSH login',TOWER);
 if(svc('_airplay','_raop','_companion-link')||maker==='Apple')return is('Apple device',maker==='Apple'?'its maker':'it uses Apple services',LAPTOP);
 if(s.privateAddress)return is('Phone, tablet or laptop','it hides its hardware address, as phones and laptops do',LAPTOP);
 if(maker)return is(`${maker} device`,'its maker; it gave nothing else away',LAPTOP);
 return is('Unknown device','it answered but gave nothing away',LAPTOP);
}

/** a name that fits on the map: "Ian's iPhone" → "Ians-iPhone". An address stays an address */
export const mapName=(raw:string)=>/^\d{1,3}(\.\d{1,3}){3}$/.test(raw.trim())?raw.trim():raw.normalize('NFKD').replace(/['’"]/g,'').replace(/[^A-Za-z0-9_-]+/g,'-').replace(/-+/g,'-').replace(/^-|-$/g,'').slice(0,30);

/** is this address inside "192.168.1.0/24"? An unreadable range holds everything */
function inRange(ip:string,range:string):boolean{const m=/^(\d+)\.(\d+)\.(\d+)\.(\d+)\/(\d+)$/.exec(range),n=(s:string)=>s.split('.').reduce((a,o)=>a*256+Number(o),0);if(!m)return true;const size=2**(32-Number(m[5]));return Math.floor(n(ip)/size)===Math.floor(n(range.split('/')[0])/size);}
export type ScanChanges={added:ScanEntry[];missing:ScanEntry[];moved:{now:ScanEntry;was:string}[];opened:{now:ScanEntry;ports:number[]}[];same:number;/** the two scans cover different ranges: only addresses in both count */partly:boolean;/** run from two computers: matched by address and name */otherComputer:boolean;/** no address is in both scans: there is nothing to compare */apart:boolean};
/** What changed between two scans of one network. A device is the same one when its code matches; without a code, when name and address do. */
export function compareScans(prev:ScanMemory,next:ScanMemory):ScanChanges{
 const real=(m:ScanMemory):ScanMemory=>({...m,devices:m.devices.filter(d=>!d.mentioned)});prev=real(prev);next=real(next);
 const otherComputer=Boolean(prev.by&&next.by&&prev.by!==next.by),bare=(l:ScanEntry[])=>otherComputer?l.map(({id:_,...e})=>e as ScanEntry):l;
 const left=bare(prev.devices),out:ScanChanges={added:[],missing:[],moved:[],opened:[],same:0,partly:prev.range!==next.range,otherComputer,apart:![...next.devices,{ip:next.range.split('/')[0]}].some(d=>inRange(d.ip,prev.range))&&!inRange(prev.range.split('/')[0],next.range)};
 const take=(f:(p:ScanEntry)=>boolean)=>{const i=left.findIndex(f);return i<0?undefined:left.splice(i,1)[0];};
 const pairs=bare(next.devices).map(n=>({n,p:n.id?take(p=>p.id===n.id):undefined}));
 for(const x of pairs)x.p??=take(p=>(!p.id||!x.n.id)&&p.ip===x.n.ip&&p.name===x.n.name)??take(p=>(!p.id||!x.n.id)&&p.ip===x.n.ip);
 for(const {n,p} of pairs){if(!p){if(inRange(n.ip,prev.range))out.added.push(n);continue;}
  const opened=n.ports.filter(k=>!p.ports.includes(k));if(p.ip!==n.ip)out.moved.push({now:n,was:p.ip});if(opened.length)out.opened.push({now:n,ports:opened});if(p.ip===n.ip&&!opened.length)out.same++;}
 out.missing=left.filter(p=>inRange(p.ip,next.range));return out;
}
/** the changes in one line, or that nothing changed */
export function changesLine(c:ScanChanges):string{
 if(c.apart)return 'The two scans cover different ranges, with no addresses in common';
 const parts=[c.added.length&&`${c.added.length} new`,c.missing.length&&`${c.missing.length} missing`,c.moved.length&&`${c.moved.length} at a new address`,c.opened.length&&`${c.opened.length} offering something new`].filter(Boolean);
 return parts.length?parts.join(', '):'Nothing changed';
}
/** the saved memory from an untrusted board file */
export function parseScanMemory(v:unknown):ScanMemory|undefined{
 const o=v as {range?:unknown;devices?:unknown}|null;if(!o||typeof o!=='object'||!Array.isArray(o.devices)||typeof o.range!=='string')return undefined;
 const devices=o.devices.slice(0,1100).flatMap((d):ScanEntry[]=>{if(!d||typeof d!=='object')return [];const e=d as Record<string,unknown>,name=str(e.name,40),ip=str(e.ip,40)??'',mentioned=e.mentioned===true;if(!name||!ip&&!mentioned)return [];const id=str(e.id,40),maker=str(e.maker,60),why=str(e.why,90);
  return [{name,ip,what:str(e.what,60)??'Unknown device',ports:Array.isArray(e.ports)?e.ports.filter((p):p is number=>Number.isInteger(p)).slice(0,60):[],...(id?{id}:{}),...(maker?{maker}:{}),...(why?{why}:{}),...(e.read===true?{read:true}:{}),...(e.exact===true?{exact:true}:{}),...(mentioned?{mentioned}:{})}];});
 const by=str((o as {by?:unknown}).by,20);
 return {range:o.range.slice(0,40),...(by?{by}:{}),devices};
}
