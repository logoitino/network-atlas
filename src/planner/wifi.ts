/* Wi-Fi, admin protection and UniFi controller sites for planner designs.
   - every AP (and every gateway with a radio) gets SSIDs mapped to the design's VLANs with WPA2/WPA3;
   - web-UI / controller gateways get a local admin with a non-default password;
   - UniFi gateways carry the UniFi Network site (`net.unifi`: networks, Wi-Fi, port profiles, WAN) so the UniFi
     Network screen shows the design; home/SMB sites are compiled with compileUnifi (the design IS the compiled site). */
import {areaText} from './units.ts';
import {at,type Board,type Device} from '../board.ts';
import {flavorOf} from '../cli/common.ts';
import {compileUnifi,unifiRole,type USite,type UNetwork,type UWifi,type UPortProfile} from '../cli/unifi.ts';
import type {PlanRequest} from './types.ts';
import {poolSpan} from '../net/dhcpPool.ts';

export type Ssid={name:string;vlan:number;security:'open'|'wpa2'|'wpa3';psk?:string};
const RADIO=/^(archer|udr|ux7|ux\b|eero|nighthawk|deco)/i;
export const hasRadio=(d:Device)=>d.kind==='ap'||((d.kind==='router'||d.kind==='firewall')&&RADIO.test(String(d.modelKey??'')));
export const ADMIN={name:'admin',privilege:15,secret:'Admin-2026!'};

/** SSIDs for a tier: HOME (+ GUEST on VLAN 30) at home; CORP / VOICE / GUEST on the data, voice and guest VLANs elsewhere. */
export function ssidsFor(req:PlanRequest,vlans:{id:number;name:string}[]):Ssid[]{
 const has=(id:number)=>vlans.some(v=>v.id===id),guest=Boolean(req.guestWifi);
 if(req.tier==='home')return [{name:'HOME',vlan:1,security:'wpa2',psk:'Home-WiFi-2026'},...(guest?[{name:'HOME-GUEST',vlan:30,security:'wpa2' as const,psk:'Guest-WiFi-2026'}]:[])];
 return [{name:'CORP',vlan:has(10)?10:1,security:'wpa3',psk:'Corp-WiFi-2026'},...(req.voip&&has(20)?[{name:'VOICE',vlan:20,security:'wpa2' as const,psk:'Voice-WiFi-2026'}]:[]),...(guest&&has(30)?[{name:'GUEST',vlan:30,security:'wpa2' as const,psk:'Guest-WiFi-2026'}]:[])];
}
/** Put SSIDs on every AP / radio gateway and an admin account on web-UI / controller gateways (in place). */
export function designWifi(b:Board,req:PlanRequest,vlans:{id:number;name:string}[]){
 if(!req.wifi)return;const ss=ssidsFor(req,vlans);
 // consumer home (unmanaged switch, untagged LAN): the standalone AP carries only the flat-LAN SSID; guests use the router's radio
 const consumer=req.tier==='home'&&b.devices.some(d=>d.kind==='switch'&&/unmanaged/.test(d.name));
 for(const d of b.devices){if(/^(ISP|MPLS-PE)/.test(d.name))continue;
  if(hasRadio(d))(d.net??={}).ssids=ss.filter(x=>!(consumer&&d.kind==='ap'&&x.vlan!==1)).map(x=>({...x}));
  const f=flavorOf(d);if((d.kind==='router'||d.kind==='firewall')&&!['ios','nxos','eos','junos','aruba','fortios','panos','ftd'].includes(f)){const n=(d.net??={});if(!(n.users??[]).length)n.users=[{...ADMIN}];}}
}

/* ------------------------------------------------------------------ UniFi Network site */
const len=(m:string)=>m.split('.').reduce((a,o)=>a+(Number(o).toString(2).match(/1/g)?.length??0),0);
const n2=(x:string)=>x.split('.').reduce((a,o)=>a*256+Number(o),0)>>>0,ip=(n:number)=>[n>>>24,(n>>>16)&255,(n>>>8)&255,n&255].join('.');
/** The UniFi Network site describing a planner design behind gateway `gwId`. */
export function unifiSiteFor(b:Board,gwId:string,req:PlanRequest,vlans:{id:number;name:string;subnet:string;gateway:string;purpose:string}[]):USite|undefined{
 const gw=at(b,gwId);if(!gw||unifiRole(gw)!=='gateway')return;const n=gw.net??{};
 const wanPort=Object.entries(n.ifaces??{}).find(([,c])=>c.nat==='outside')?.[0],lanPort=Object.entries(n.ifaces??{}).find(([,c])=>c.nat==='inside'||Object.keys(c.sub??{}).length)?.[0];
 const wanIf=wanPort?n.ifaces![wanPort]:undefined,wanGw=(n.routes??[]).find(r=>r.mask==='0.0.0.0')?.nextHop;
 const pools=b.devices.flatMap(d=>d.net?.dhcpPools??[]);
 const nets:UNetwork[]=vlans.map(v=>{const [net,l]=v.subnet.split('/'),size=2**(32-Number(l)),pool=pools.find(p=>p.network===net),sp=pool?.excluded?.length?poolSpan(pool):undefined; /* the first leasable address: runs, IOS 'A B' or single addresses, any order (B6-1, checker round 1) */
  const start=sp?n2(sp.first):n2(net)+100;
  return {id:`net${v.id}`,name:v.name.replace(/-BR\d+$/,''),vlan:v.id,subnet:`${v.gateway}/${l}`,purpose:/guest/i.test(v.name)?'guest':/camera|iot/i.test(v.name)?'iot':'corporate',zone:/guest/i.test(v.name)?'hotspot':'internal',
   dhcp:{enabled:Boolean(pool),start:ip(Math.min(start,n2(net)+size-3)),end:ip(sp?Math.max(n2(sp.last),Math.min(start,n2(net)+size-3)):n2(net)+size-2) /* exclusions at the top of the pool trim its end too */,dns:pool?.dns?[pool.dns]:undefined,leaseH:/guest/i.test(v.name)?8:24}};});
 const netOfVlan=(id:number)=>nets.find(x=>x.vlan===id)?.id;
 const wifi:UWifi[]=ssidsFor(req,vlans).map((s,i)=>({id:`wifi${i+1}`,name:s.name,network:netOfVlan(s.vlan)??nets[0]?.id??'default',security:s.security==='wpa3'?'wpa3':'wpa2-wpa3',psk:s.psk,bands:s.security==='wpa3'?['2.4','5','6']:['2.4','5'],enabled:true}));
 // port profiles from the design's switch ports (access VLAN → that network; trunks → a profile per allowed set)
 const profiles:UPortProfile[]=[],ports:USite['ports']={};
 for(const d of b.devices){if(unifiRole(d)!=='switch')continue;const pp:Record<string,{profile:string}>={};
  for(const [p,pr] of Object.entries(d.portProfiles??{})){if(pr.mode==='access'){const id=netOfVlan(pr.vlan);if(id)pp[p]={profile:`net:${id}`};continue;}
   const nat=d.net?.ifaces?.[p]?.nativeVlan??1,tag=pr.allowed.filter(v=>v!==nat).map(netOfVlan).filter((x):x is string=>Boolean(x)),key=`trunk-${nat}-${tag.join('-')}`;
   if(!profiles.some(x=>x.id===key))profiles.push({id:key,name:`Trunk (native ${nat===1?'Default':nets.find(x=>x.vlan===nat)?.name??nat}; ${tag.length} tagged)`,native:netOfVlan(nat)??'none',tagged:tag});pp[p]={profile:key};}
  ports[d.id]=pp;}
 // cameras only talk to the recorder / servers (the planner's CAMERAS-IN policy as UniFi traffic rules)
 const cam=nets.find(x=>x.vlan===40),srv=nets.find(x=>x.vlan===50),rules:USite['rules']=[];
 if(cam){if(srv)rules.push({id:'r-cam-nvr',name:'Cameras → NVR / servers',action:'allow',from:cam.id,to:srv.id,enabled:true});
  rules.push({id:'r-cam-int',name:'Cameras → internal blocked',action:'block',from:cam.id,to:'zone:internal',enabled:true});
  for(const x of nets.filter(y=>y.zone==='internal'&&y!==cam&&y!==srv))rules.push({id:`r-${x.id}-cam`,name:`${x.name} → cameras blocked`,action:'block',from:x.id,to:cam.id,enabled:true});}
 return {version:1,name:req.tier==='home'?'Home':'Default',networks:nets,wifi,profiles,ports,rules,forwards:[],
  wan:{wan1:{port:wanPort??'Cu1',mode:wanIf?.ip&&wanGw?'static':'dhcp',...(wanIf?.ip&&wanGw?{ip:wanIf.ip,mask:wanIf.mask,gw:wanGw}:{}),name:'Internet 1'},mode:'failover'},
  ...(lanPort?{lanPort}:{}),vpn:{siteToSite:[],teleport:false},ids:'notify',dns:['8.8.8.8'],adopted:b.devices.filter(x=>x.id!==gwId&&(unifiRole(x)==='switch'||unifiRole(x)==='ap')).map(x=>x.id)};
}
/** Attach the UniFi Network site to every UniFi gateway; `compile` turns it into the running design (home / SMB). */
export function attachUnifi(b:Board,req:PlanRequest,vlans:Parameters<typeof unifiSiteFor>[3],compile:boolean):{board:Board;notes:string[]}{
 let out=b;const notes:string[]=[];
 for(const gw of b.devices.filter(d=>unifiRole(d)==='gateway')){const s=unifiSiteFor(out,gw.id,req,vlans);if(!s)continue;
  if(compile){const r=compileUnifi(out,gw.id,s);if(r.problems.length){notes.push(...r.problems.map(p=>`UniFi site: ${p}`));}else{out=r.board;notes.push(...r.notes);continue;}}
  out={...out,devices:out.devices.map(d=>d.id===gw.id?{...d,net:{...(d.net??{}),unifi:s} as never}:d)};}
 return {board:out,notes};
}
export {len as _len};

/** How many access points a site needs — the one rule the planner, the advisor and Project Studio share.

    These are RULES OF THUMB for a first bill of materials, not a standard and not a survey (audit A300). No vendor
    publishes this exact table; they are the middle of the ranges vendor planning tools use, deliberately conservative
    for an office:

      • 1.5 client devices per person (a laptop and a phone). Vendor capacity planners ask for the device count, not
        the head count, and 1.5–3 is the usual office assumption.
      • 30 / 25 / 15 clients per AP at low / normal / high density. Aruba's own rough-order-of-magnitude calculator
        defaults to 60 clients per radio for venues; an office AP with two radios at 25 clients each is well inside
        that, which is what you want when the figure has to hold without a survey.
      • 250 / 150 / 100 m² per AP for coverage in open office space. Dense construction, high ceilings or anything
        needing voice-grade coverage (−67 dBm at the cell edge) needs more APs than this.

    Anything that matters — a warehouse, a lecture hall, voice or location services — needs a predictive survey and
    then a validation survey; the planner says so wherever it prints an AP count. */
export type WifiDensity='low'|'normal'|'high';
export const AP_RULE={clientsPerUser:1.5,perAp:{low:30,normal:25,high:15},m2PerAp:{low:250,normal:150,high:100}} as const;
/** One sentence a plan can print beside an AP count, so the number is never read as a survey result. */
export const AP_RULE_WHY='a planning rule of thumb (about 1.5 devices per person, 25 clients or 150 m² per AP at normal density), not a survey: confirm the count and the placement with a predictive survey before ordering';
/** v52: the same rule in the reader's area unit (ft² for US readers, m² elsewhere; node stays metric). */
export const apRuleWhy=()=>AP_RULE_WHY.replace('150 m² per AP',`${areaText(AP_RULE.m2PerAp.normal)} per AP`);
export function apCountFor(users:number,o:{density?:WifiDensity;floorAreaM2?:number}={}):{aps:number;clients:number;byClients:number;byArea:number;perAp:number;m2PerAp:number}{
 const d=o.density??'normal',perAp=AP_RULE.perAp[d],m2PerAp=AP_RULE.m2PerAp[d];
 const clients=Math.ceil(Math.max(0,users)*AP_RULE.clientsPerUser),byClients=Math.ceil(clients/perAp),byArea=o.floorAreaM2?Math.ceil(o.floorAreaM2/m2PerAp):0;
 return {aps:Math.max(1,byClients,byArea),clients,byClients,byArea,perAp,m2PerAp};
}
