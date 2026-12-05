import type {Device} from './board.ts';
import {realPortName} from './references.ts';
type Endpoint={device:string;port:string};
type CableLike={id:string;a:Endpoint;b:Endpoint;media:'copper'|'fiber';type?:string};
export function physicalPortPositions(d:Pick<Device,'kind'|'reference'|'modelKey'>){
 if(d.kind==='switch'&&d.reference==='nexus-93180yc-fx3')return Array.from({length:54},(_,i)=>({slot:i<4?`Cu${i+1}`:i>=48&&i<50?`Fo${i-47}`:undefined,label:`Ethernet1/${i+1}`,x:-3.5+(i%27)*.27,y:i<27?.2:-.2}));
 if(d.kind==='switch'&&d.reference==='qfx5120-48y')return Array.from({length:56},(_,i)=>({slot:i<4?`Cu${i+1}`:i>=48&&i<50?`Fo${i-47}`:undefined,label:i<48?`xe-0/0/${i}`:`et-0/0/${i}`,x:-3.6+(i%28)*.26,y:i<28?.2:-.2}));
 if(d.kind==='switch'&&d.reference==='cx-8325-jl625a')return Array.from({length:56},(_,i)=>({slot:i<4?`Cu${i+1}`:i>=48&&i<50?`Fo${i-47}`:undefined,label:`1/1/${i+1}`,x:-3.6+(i%28)*.26,y:i<28?.2:-.2}));
 const shapes:Record<Device['kind'],Array<{p:string;label:string;x:number;y:number}>>={
  switch:[...Array.from({length:4},(_,i)=>({p:`Cu${i+1}`,label:`Gi1/0/${i+1}`,x:-2.2+i*.48,y:-.18})),{p:'Fo1',label:'SFP+ uplink cage 1',x:1.4,y:-.18},{p:'Fo2',label:'SFP+ uplink cage 2',x:1.9,y:-.18}],
  router:[{p:'Cu1',label:'GigabitEthernet0/0/0',x:-1.1,y:0},{p:'Cu2',label:'GigabitEthernet0/0/1',x:-.5,y:0},{p:'Fo1',label:'TenGigabitEthernet0/0/4',x:.6,y:0},{p:'Fo2',label:'TenGigabitEthernet0/0/5',x:1.2,y:0}],
  server:[{p:'Cu1',label:'iDRAC · simulated RJ-45',x:-.75,y:0},{p:'Cu2',label:'LOM · simulated RJ-45',x:-.25,y:0},{p:'Fo1',label:'OCP · simulated SFP',x:.4,y:0}],
  firewall:[{p:'Cu1',label:'Ethernet1/1 · RJ-45',x:-.9,y:0},{p:'Cu2',label:'Ethernet1/2 · RJ-45',x:-.4,y:0},{p:'Fo1',label:'Ethernet1/9 · SFP',x:.55,y:0}],
  patch:[{p:'Fo1',label:'LC duplex 01/02',x:-.6,y:0},{p:'Fo2',label:'LC duplex 03/04',x:.2,y:0}],
  workstation:[{p:'Cu1',label:'USB-C Ethernet adapter · simulated',x:.55,y:-.45}],
  ap:[{p:'Cu1',label:'Ethernet (PoE in)',x:0,y:-.4}],
  phone:[{p:'Cu1',label:'SW network port',x:.5,y:-.2}],
  power:[],
 };
 return shapes[d.kind].map((x,i)=>({slot:x.p,label:x.label,x:x.x,y:x.y}));
}
export function cableAnchors(devices:Device[],cables:CableLike[]){
 const byId=new Map(devices.map(d=>[d.id,d]));
 return cables.map(c=>{
  const a=byId.get(c.a.device),b=byId.get(c.b.device);if(!a||!b)return null;
  const pa=physicalPortPositions(a).find(p=>p.slot===c.a.port),pb=physicalPortPositions(b).find(p=>p.slot===c.b.port);
  const na=place(a),nb=place(b);
  return {id:c.id,x1:na.x+(pa?.x??0),y1:na.y+(pa?.y??26),x2:nb.x+(pb?.x??0),y2:nb.y+(pb?.y??26),label:`${c.type??c.media}: ${a.name} ${realPortName(a,c.a.port)} ↔ ${b.name} ${realPortName(b,c.b.port)}`};
 });
}
function place(d:Device){return {x:d.x,y:d.y};}
export function menuSectionCount(devices:Device[],deviceId:string){const d=devices.find(x=>x.id===deviceId);return d?physicalPortPositions(d).length:0;}
