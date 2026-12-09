import {sameNet} from './net/ip.ts';
import {at,blank,catalog,make,ports,type Board,type Cable,type Device,type Endpoint,type PortProfile} from './board.ts';
import {portProfile} from './switching.ts';

export const sameEndpoint=(a:Endpoint,b:Endpoint)=>a.device===b.device&&a.port===b.port;
/* endpoint → index of the first cable on it, per cables array (big boards look up every port). A hit is verified (a cable on this
   endpoint still sits at that index), else the index is rebuilt once; a miss is trusted (the index is rebuilt whenever the array length changes). */
const CABLE_AT=new WeakMap<readonly Cable[],{n:number;m:Map<string,number>}>();
const cableIdx=(cs:readonly Cable[],force:boolean)=>{let x=CABLE_AT.get(cs);if(!x||force||x.n!==cs.length){const m=new Map<string,number>();cs.forEach((c,i)=>{for(const e of [c.a,c.b]){const k=e.device+'\u0001'+e.port;if(!m.has(k))m.set(k,i);}});x={n:cs.length,m};CABLE_AT.set(cs,x);}return x;};
const onEnd=(c:Cable|undefined,end:Endpoint)=>!!c&&(sameEndpoint(c.a,end)||sameEndpoint(c.b,end));
export const cableAt=(board:Board,end:Endpoint)=>{const cs=board.cables;if(cs.length<64)return cs.find(c=>onEnd(c,end));const k=end.device+'\u0001'+end.port;
 let i=cableIdx(cs,false).m.get(k);if(i===undefined)return undefined;if(onEnd(cs[i],end))return cs[i];i=cableIdx(cs,true).m.get(k);return i===undefined?undefined:cs[i];};
export const opposite=(c:Cable,e:Endpoint)=>sameEndpoint(c.a,e)?c.b:c.a;
export const noEnd=():Endpoint=>({device:'',port:''});

const pc='practice-workstation',access='practice-access',dist='practice-distribution',server='practice-server';
export const practiceVlan=20;
export function wiringPractice():Board{
 const board=blank();
 board.devices=[
  {...make('workstation',0),id:pc,name:'Workstation',x:250,y:430,vlan:practiceVlan},
  {...make('switch',1),id:access,name:'Access switch',x:390,y:280,vlan:10},
  {...make('switch',2),id:dist,name:'Distribution switch',x:640,y:120,vlan:10},
  {...make('server',3),id:server,name:'Application server',x:900,y:280,vlan:practiceVlan},
 ];
 return board;
}

export function isPractice(b:Board){return [[pc,'workstation'],[access,'switch'],[dist,'switch'],[server,'server']].every(([id,kind])=>at(b,id)?.kind===kind);}
export function practiceEndpoints(b:Board):[string,string]|undefined{return isPractice(b)?[pc,server]:undefined;}

const practiceLinks=[
 {a:{device:pc,port:'Cu1'},b:{device:access,port:'Cu1'},purpose:'Connect the workstation’s simulated Ethernet adapter to the access switch.'},
 {a:{device:access,port:'Fo1'},b:{device:dist,port:'Fo1'},purpose:'Join the two switches through their optical uplink ports.'},
 {a:{device:dist,port:'Cu1'},b:{device:server,port:'Cu2'},purpose:'Connect the distribution switch to the server’s data NIC, not the management port.'},
];
export function nextPracticeLink(b:Board){
 if(!isPractice(b))return undefined;
 return practiceLinks.find(({a,b:end})=>{const c=cableAt(b,a);return !c||!sameEndpoint(opposite(c,a),end);});
}

export function wantedProfile(b:Board,d:Device,port:string):{profile:PortProfile;why:string}|undefined{
 if(d.kind!=='switch')return undefined;
 const end={device:d.id,port},link=cableAt(b,end);if(!link)return undefined;
 const far=opposite(link,end),peer=at(b,far.device);if(!peer)return undefined;
 // a routed port (no switchport / NVUE address / channel member) is configured by definition
 const ic=d.net?.ifaces?.[port] as {routed?:boolean;ip?:string;channelGroup?:unknown}|undefined;if(ic?.routed||ic?.ip||ic?.channelGroup)return undefined;
 if(peer.kind==='server'||peer.kind==='workstation'||peer.kind==='ap'||peer.kind==='phone'){
  // engine-addressed hosts (IP / DHCP): an explicitly configured access port whose VLAN routes the host's subnet is correct, whatever the legacy device VLAN says
  const pf=d.portProfiles?.[port],hip=peer.net?.host?.ip??peer.net?.lease?.ip;
  if(pf&&pf.mode==='access'&&(peer.net?.host||peer.net?.lease)){const svi=d.net?.svis?.[String(pf.vlan)];if(!hip||!svi?.ip||!svi.mask||sameNet(hip,svi.ip,svi.mask)||!Object.values(d.net?.svis??{}).some(x=>x.ip&&x.mask&&sameNet(hip,x.ip,x.mask)))return undefined;}
  // A trunk whose native VLAN carries the host's untagged frames is valid (APs and phones are often trunked this way).
  const cur=portProfile(d,port);if(cur.mode==='trunk'&&((d.net?.ifaces?.[port]?.nativeVlan??1)===peer.vlan||peer.kind==='ap'||peer.kind==='phone'))return undefined;
  return {profile:{mode:'access',vlan:peer.vlan},why:`${peer.name} sends untagged frames in this lab. Give the switch port access VLAN ${peer.vlan}.`};
 }
 if(peer.kind!=='switch')return undefined;
 if(isPractice(b)&&((d.id===access&&peer.id===dist)||(d.id===dist&&peer.id===access))&&port==='Fo1'&&far.port==='Fo1'){
  return {profile:{mode:'trunk',allowed:[practiceVlan]},why:`Set both ends of the switch uplink to trunk and allow VLAN ${practiceVlan}. The uplink will then carry tagged VLAN ${practiceVlan} frames.`};
 }
 const farProfile=portProfile(peer,far.port);
 if(farProfile.mode==='trunk')return {profile:{mode:'trunk',allowed:farProfile.allowed},why:`The far switch uses a trunk. Match its allowed VLANs if both ends should carry the same traffic.`};
 return undefined;
}
export function profileMatches(a:PortProfile,b:PortProfile){
 if(a.mode==='access'&&b.mode==='access')return a.vlan===b.vlan;
 return a.mode==='trunk'&&b.mode==='trunk'&&a.allowed.length===b.allowed.length&&a.allowed.every(v=>b.allowed.includes(v));
}
export function nextPracticeConfig(b:Board):Endpoint|undefined{
 if(!isPractice(b)||nextPracticeLink(b))return undefined;
 for(const id of [access,dist]){
  const d=at(b,id)!;
  for(const p of ports(d)){
   const want=wantedProfile(b,d,p);
   if(want&&!profileMatches(portProfile(d,p),want.profile))return {device:id,port:p};
  }
 }
 return undefined;
}

/** Schematic port anchors, not to-scale hardware drawings. Lines and hit targets use the same coordinates. */
export function diagramPortOffset(d:Device,port:string):[number,number]{
 const all=catalog[d.kind].ports as readonly string[],i=all.indexOf(port);
 return [(i-(all.length-1)/2)*19,24];
}

export function cableLegend(c:Cable){
 if(c.type==='sfp28-dac')return 'dac';
 if(c.type==='os2-lc-lc')return 'os2';
 return c.media==='fiber'?'fiber':'copper';
}
