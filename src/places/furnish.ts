/* What stands in a place's rooms: one station per device (a cash machine, a bedside, a check-in kiosk …) and the furniture that makes the
   room recognisable. Boxes in metres, like the rest of the interior (world/zoom.ts draws them); pure, so the tests can check it. */
import type {SiteZone} from '../board.ts';
import type {DevPlace,Item} from '../world/zoom.ts';
import type {RoomUse} from './types.ts';

type Box=[x:number,y:number,z:number,w:number,h:number,d:number,color:string];
export type Station={props:Box[];/** the device itself, relative to the station */dev:{x?:number;y:number;z?:number;w:number;h:number;d:number}};
const WOOD='#b98e62',DARK='#334155',STEEL='#cbd5e1',WHITE='#f1f5f9',GLASS='#bfe3f2',SEAT='#475569';
const SCREEN={y:1.0,w:.56,h:.36,d:.05},desk=(c=WOOD):Box[]=>[[0,.72,0,1.4,.06,.7,c],[-.62,.35,0,.05,.68,.6,DARK],[.62,.35,0,.05,.68,.6,DARK],[0,.25,.62,.5,.5,.5,SEAT],[0,.75,.84,.5,.55,.08,SEAT]];
/** The station a device of this room stands at; undefined = the ordinary desk. */
export function stationFor(use:RoomUse|undefined,name:string):Station|undefined{
 switch(use){
  case 'atm':return {props:[[0,.75,0,.76,1.5,.66,'#1e3a8a'],[0,1.62,0,.84,.24,.7,'#f59e0b'],[0,.86,.4,.6,.06,.16,STEEL]],dev:{y:1.2,z:.34,w:.42,h:.32,d:.06}};
  case 'teller':return {props:[[0,.52,0,1.5,1.04,.6,'#7c5a3a'],[0,1.07,0,1.6,.06,.72,STEEL],[0,1.6,.24,1.5,.9,.03,GLASS],[0,.3,-.8,.45,.6,.45,SEAT]],dev:{y:1.3,z:-.08,w:.5,h:.34,d:.05}};
  case 'vault':return /^LOCK/.test(name)?{props:[[0,1.1,-.2,1.1,2.2,.3,'#64748b'],[0,1.1,-.02,.9,2,.1,'#94a3b8'],[-.3,1.1,.08,.08,.5,.08,'#fbbf24']],dev:{x:.7,y:1.35,w:.18,h:.26,d:.08}}:undefined;
  case 'comms':return undefined;
  case 'reception':return {props:[[0,.36,0,.7,.05,.7,WOOD],[0,.18,0,.08,.34,.08,DARK],[0,.24,.85,.8,.42,.7,'#5b7c99'],[0,.62,1.16,.8,.5,.14,'#4b6a86']],dev:{y:.4,w:.34,h:.03,d:.24}};
  case 'security':return {props:[...desk('#475569'),[0,1.75,-.7,1.6,.9,.06,'#0f172a']],dev:SCREEN};
  case 'tower':return {props:[...desk('#475569'),[0,.95,-.2,1.3,.4,.3,DARK]],dev:{y:1.32,z:-.15,w:.6,h:.34,d:.05}};
  case 'ward':return /^PUMP/.test(name)?{props:[[0,.35,.2,.95,.3,2,WHITE],[0,.56,.35,.93,.12,1.6,'#7fb3d5'],[0,.62,-.6,.6,.12,.36,'#ffffff'],[0,.7,-.84,.95,.8,.06,'#cbd5e1'],[.72,.75,-.6,.04,1.5,.04,STEEL]],dev:{x:.72,y:1.25,z:-.6,w:.2,h:.3,d:.14}}
   :{props:[[0,.6,-.6,.05,1.2,.05,STEEL],[0,.04,-.6,.5,.06,.5,DARK]],dev:{y:1.3,z:-.6,w:.44,h:.32,d:.08}};
  case 'theatre':return {props:[[0,.8,.4,.7,.12,2,'#2dd4bf'],[0,.38,.4,.3,.74,.5,STEEL],[0,2.35,.4,1,.14,1,WHITE],[0,2.75,.4,.08,.7,.08,STEEL],[-1.1,.6,.2,.05,1.2,.05,STEEL]],dev:{x:-1.1,y:1.35,z:.2,w:.5,h:.36,d:.07}};
  case 'imaging':return {props:[[0,1.9,0,2.2,.5,1.1,WHITE],[0,.3,0,2.2,.6,1.1,WHITE],[-.85,1.1,0,.5,1.1,1.1,WHITE],[.85,1.1,0,.5,1.1,1.1,WHITE],[0,.82,1,.7,.12,2.6,'#7fb3d5'],[0,.4,1.9,.4,.75,.4,STEEL]],dev:{x:.85,y:1.5,z:.6,w:.34,h:.26,d:.06}};
  case 'pharmacy':return {props:[[0,1,0,1.3,2,.55,WHITE],...[.45,.9,1.35,1.8].map((y):Box=>[0,y,.29,1.2,.04,.03,'#14b8a6'])],dev:{y:1.55,z:.32,w:.36,h:.24,d:.05}};
  case 'checkin':return /^KIOSK/.test(name)?{props:[[0,.55,0,.5,1.1,.35,'#0369a1'],[0,.03,0,.7,.06,.55,DARK]],dev:{y:1.32,w:.44,h:.42,d:.07}}
   :{props:[[0,.52,0,1.5,1.04,.6,'#0369a1'],[0,1.07,0,1.6,.06,.7,STEEL],[1.05,.2,0,.5,.4,1.6,DARK]],dev:{y:1.3,w:.5,h:.34,d:.05}};
  case 'gate':return {props:[[0,.52,0,1.3,1.04,.55,'#0f766e'],[0,1.07,0,1.4,.06,.65,STEEL]],dev:{y:1.3,w:.5,h:.34,d:.05}};
  case 'baggage':return /^BELT/.test(name)?{props:[[0,.35,0,2.6,.5,.9,DARK],[0,.63,0,2.6,.06,.8,'#0f172a'],[-.7,.86,0,.6,.4,.42,'#b45309'],[.5,.84,0,.5,.36,.38,'#1d4ed8']],dev:{x:1.15,y:1,z:.5,w:.24,h:.3,d:.12}}
   :{props:[[0,.35,0,2.6,.5,.9,DARK],[0,1.25,0,1.4,1.2,1.2,STEEL],[0,.95,0,1.46,.5,.7,'#0f172a']],dev:{x:0,y:2,w:.5,h:.3,d:.08}};
  default:return undefined;
 }
}
/** Furniture of the room itself. `bare` = no devices yet, so the room should still say what it is. */
export function roomProps(z:SiteZone,x0:number,z0:number,y:number):Box[]{
 const w=z.w*.1,d=z.h*.1,cx=x0+w/2,out:Box[]=[],b=(x:number,h:number,q:number,ww:number,hh:number,dd:number,c:string)=>out.push([x0+x,y+h,z0+q,ww,hh,dd,c]);
 switch(z.use as RoomUse|undefined){
  case 'vault':for(let i=0;i<Math.floor((w-2)/.7);i++)for(let r=0;r<3;r++)b(1+i*.7,.4+r*.55,.35,.62,.48,.4,(i+r)%2?'#94a3b8':'#a8b3c2');break;
  case 'reception':b(w/2,.55,1.1,Math.min(5,w*.3),1.1,.8,'#7c5a3a');for(const s of [.12,.88]){b(w*s,.3,1,.6,.6,.6,'#d6cfc3');b(w*s,.95,1,.8,.9,.8,'#5f8f4a');}break;
  case 'gate':for(let r=0;r<3;r++)for(let i=0;i<Math.floor((w-6)/.65);i++){const x=3+i*.65,q=d-2-r*2.2;if(i%9===8)continue;b(x,.42,q,.56,.08,.5,'#0f766e');b(x,.75,q+.24,.56,.55,.07,'#0f766e');}break;
  case 'comms':b(w-1,.9,1.2,.8,1.8,.9,DARK);b(w-1,1.5,1.66,.5,.12,.03,'#22c55e');b(1,.95,1.2,.9,1.9,.8,'#dfe5ea');b(1,1.2,1.62,.6,.7,.03,'#94a3b8');b(w/2,.72,d*.55,1.6,.06,.7,'#475569');for(const s of [-.7,.7])b(w/2+s,.35,d*.55,.05,.7,.6,DARK);break;
  case 'atm':for(const s of [.3,.5,.7])b(w*s,.5,d-1.6,.06,1,.06,'#fbbf24');b(w/2,.92,d-1.6,w*.4,.05,.04,'#b91c1c');break;
  default:}
 void cx;return out;
}
/** Boxes as interior items (floor and kind filled in by the caller's list). */
export const asItems=(boxes:Box[],x=0,y=0,z=0):Item[]=>boxes.map(([bx,by,bz,w,h,d,color])=>({kind:'prop',x:x+bx,y:y+by,z:z+bz,w,h,d,color}));
export const stationDev=(s:Station,x:number,y:number,z:number):Pick<DevPlace,'x'|'y'|'z'|'w'|'h'|'d'>=>({x:x+(s.dev.x??0),y:y+s.dev.y,z:z+(s.dev.z??0),w:s.dev.w,h:s.dev.h,d:s.dev.d});
