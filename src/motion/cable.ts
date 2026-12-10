/* Cable physics for drag/drop: connector families, jacket diameter, minimum bend radius and stiffness per
   cable type, a real catenary solver for the trailing cable, and link-negotiation timing per medium.
   Values are typical datasheet figures (TIA-568.2-D patch cords, Corning/Panduit fibre cordage, SFF-8665
   twinax) used as teaching approximations. */
import {CABLE_TYPES,type CableType} from '../cabling.ts';
import {minBendM} from '../cableSpec.ts';
/** Fibre cords bend to the cable spec's minimum (one source with the 3D bend warning and the tooltip). */
const bendMm=(t:CableType)=>Math.round(minBendM(t)*10000)/10;

export type ConnectorFamily='rj45'|'rj45-shielded'|'lc-duplex'|'sc-apc'|'mpo'|'sfp-dac'|'qsfp-dac'|'osfp-dac'|'qsfp-aoc'|'c13'|'c19'|'nema'|'console-rj45'|'usb-c'|'stack';
export interface CableMech{connector:ConnectorFamily;diameterMm:number;minBendMm:number;stiffness:number;color:string;label:string;
 /** Real-world mating procedure shown in the first-use coach mark. */
 procedure:string;medium:'copper'|'fibre'|'dac'|'aoc'|'power'|'console'|'stack'}

export function cableMech(t:CableType):CableMech{
 const label=CABLE_TYPES[t].label;
 if(t.startsWith('pwr-'))return {connector:t.includes('c19')?'c19':t.includes('nema')?'nema':'c13',diameterMm:t.includes('c19')||t.includes('l630')?9.5:7.5,minBendMm:60,stiffness:.55,color:'#1f2937',label,medium:'power',
  procedure:'Power cord: confirm the PDU outlet and the feed (A or B) first, seat the C13/C19 fully until it stops, then fit the retention clip. Route A and B cords down opposite sides so one pull cannot take out both.'};
 if(t==='console-rollover')return {connector:'console-rj45',diameterMm:4.5,minBendMm:20,stiffness:.2,color:'#5aa9e6',label,medium:'console',procedure:'Console: rollover cable from the device CONSOLE port to your USB-serial adapter, 9600 8N1, no flow control. It carries no network traffic.'};
 if(t==='console-usbc')return {connector:'usb-c',diameterMm:4,minBendMm:18,stiffness:.2,color:'#334155',label,medium:'console',procedure:'USB-C console: the device enumerates a serial port on your laptop; it overrides the RJ-45 console while connected on most platforms.'};
 if(t==='stack-cable')return {connector:'stack',diameterMm:8,minBendMm:70,stiffness:.75,color:'#334155',label,medium:'stack',procedure:'Stack cable: ring topology (last switch back to first) so one cable failure does not split the stack. Seat until both latches click; power the members after cabling.'};
 const conn=CABLE_TYPES[t].connector;
 if(/dac|aec/.test(t)){const q=t.startsWith('osfp')?'osfp-dac':t.startsWith('qsfp')?'qsfp-dac':'sfp-dac';const thick=q==='sfp-dac'?4.6:q==='qsfp-dac'?7.2:9;
  return {connector:q,diameterMm:thick,minBendMm:Math.round(thick*10),stiffness:.85,color:'#111827',label,medium:'dac',procedure:'Direct-attach copper: the plug is the transceiver. Push straight in until it clicks, never bend twinax tighter than ~10× its diameter, and support the weight — passive DAC is heavy and stiff.'};}
 if(/aoc/.test(t))return {connector:'qsfp-aoc',diameterMm:3,minBendMm:30,stiffness:.35,color:'#00a3a1',label,medium:'aoc',procedure:'Active optical cable: transceivers are bonded to the fibre — no cleaning needed at the ends, but respect the 30 mm bend radius; a kink is a dead cable.'};
 if(/mpo/.test(t))return {connector:'mpo',diameterMm:3,minBendMm:30,stiffness:.3,color:/os2/.test(t)?'#f5d100':/om5/.test(t)?'#7ac142':'#00a3a1',label,medium:'fibre',
  procedure:'MPO: inspect and clean both ferrules (12/16/24 fibres) before mating, align the key (up/up for Type B), check polarity A/B/C and push until it latches. Never look into a lit MPO.'};
 if(/sc-apc/.test(t))return {connector:'sc-apc',diameterMm:3,minBendMm:bendMm(t),stiffness:.25,color:'#f5d100',label,medium:'fibre',procedure:'SC/APC (green): angled 8° polish — never mate with a blue UPC connector. Inspect and clean, then push until the body clicks.'};
 if(/lc/.test(conn.toLowerCase())||/om\d|os2/.test(t)){const sm=/os2/.test(t),om=t.match(/om(\d)/)?.[1];
  return {connector:'lc-duplex',diameterMm:t.includes('armored')?6:2,minBendMm:t.includes('armored')?60:bendMm(t),stiffness:t.includes('armored')?.7:.22,color:sm?'#f5d100':om==='3'||om==='4'?'#00a3a1':om==='5'?'#7ac142':'#00a3a1',label,medium:'fibre',
   procedure:`Fibre: inspect & clean both ends before mating (one-click cleaner, then scope). Check Tx→Rx polarity, ${sm?'use single-mode (yellow) with LR/FR optics':'use multimode with SR optics'}, push the LC duplex until the latch clicks. Keep bends above ${bendMm(t)} mm.`};}
 const shielded=/sftp|cat8/.test(t),slim=t.includes('slim');
 return {connector:shielded?'rj45-shielded':'rj45',diameterMm:slim?3.8:t.startsWith('cat5e')?5.2:t.startsWith('cat6a')||t.startsWith('cat8')?7.2:6,minBendMm:slim?15:t.startsWith('cat6a')||t.startsWith('cat8')?29:24,stiffness:t.startsWith('cat6a')||t.startsWith('cat8')?.5:slim?.18:.35,color:'#2b6cb0',label,medium:'copper',
  procedure:`Copper: press the RJ-45 in until the latch clicks, then tug gently to confirm. Keep the bend radius ≥4× the jacket (${slim?'~15':t.startsWith('cat6a')?'~29':'~24'} mm) and stay under 100 m channel length${shielded?'; shielded cords need a bonded rack to drain the shield':''}.`};
}

/** Typical time from mating to carrier: 1000BASE-T autoneg + master/slave resolution ~2–3 s, fibre (no autoneg, PCS lock) ~1 s,
    passive DAC ~0.5 s (AEC adds retimer CDR lock), stacking ring election ~3 s. Power/console have no data link. */
export function negotiationMs(t:CableType):number{
 const m=cableMech(t);
 switch(m.medium){case 'copper':return 2600;case 'fibre':return 1000;case 'aoc':return 1100;case 'dac':return /aec/.test(t)?800:500;case 'stack':return 3000;default:return 0;}
}

/** Catenary through two points with the given arc length (≥ chord); returns SVG points. Gravity is +y (screen down). */
export function catenary(x1:number,y1:number,x2:number,y2:number,length:number,n=28):[number,number][]{
 const dx=x2-x1,dy=y2-y1,chord=Math.hypot(dx,dy),L=Math.max(length,chord*1.0005);
 if(Math.abs(dx)<1){// hanging straight down: a U-loop whose depth uses the slack
  const sag=(L-Math.abs(dy))/2,bottom=Math.max(y1,y2)+sag;return Array.from({length:n+1},(_,i)=>{const t=i/n;const y=t<.5?y1+(bottom-y1)*Math.sin(t*Math.PI):y2+(bottom-y2)*Math.sin(t*Math.PI);return [x1+dx*t+Math.sin(t*Math.PI)*Math.min(12,sag*.2),y];});
 }
 const h=Math.abs(dx),target=Math.sqrt(L*L-dy*dy)/h;// solve sinh(z)/z = target, z=h/(2a)
 let z=target<1.0001?.0001:Math.sqrt(6*(target-1));for(let i=0;i<40;i++){const f=Math.sinh(z)/z-target,df=(Math.cosh(z)*z-Math.sinh(z))/(z*z);const nz=z-f/df;if(!isFinite(nz))break;z=Math.max(1e-4,nz);if(Math.abs(f)<1e-9)break;}
 const a=h/(2*z),sgn=Math.sign(dx),xm=Math.atanh(Math.max(-.999999,Math.min(.999999,-dy/L)))*a;// solve in y-up space (dy flipped), then flip back// offset of vertex from chord midpoint (in local x)
 const mid=h/2,x0=mid-xm,c=-a*Math.cosh((0-x0)/a);// local y(u) = a cosh((u-x0)/a)+c, y(0)=0
 const pts:[number,number][]=[];for(let i=0;i<=n;i++){const u=h*i/n,y=-(a*Math.cosh((u-x0)/a)+c);pts.push([x1+sgn*u,y1+y]);}
 // numerical guard: make sure the far end lands on (x2,y2)
 const err=pts[n][1]-y2;if(Math.abs(err)>.5)for(let i=0;i<=n;i++)pts[i][1]-=err*i/n;
 return pts;
}

/** Trailing-cable path for a held cable: catenary sag reduced by stiffness and limited so the ends leave the
    connector straight for at least the min bend radius (scaled to map units by `mmToUnit`). */
export function heldCablePath(t:CableType,from:[number,number],to:[number,number],mmToUnit=.25):{d:string;width:number;color:string;sag:number}{
 const m=cableMech(t),[x1,y1]=from,[x2,y2]=to,chord=Math.hypot(x2-x1,y2-y1);
 const slack=1+(1-m.stiffness)*.28+.04;// floppy fibre ~30 % slack, stiff DAC ~8 %
 const pts=catenary(x1,y1,x2,y2,chord*slack+20*(1-m.stiffness));
 // stiffness: blend toward the chord (a stiff cable resists sag between supports)
 const k=m.stiffness*.55;const out=pts.map(([x,y],i)=>{const t2=i/(pts.length-1),lx=x1+(x2-x1)*t2,ly=y1+(y2-y1)*t2;return [x*(1-k)+lx*k,y*(1-k)+ly*k] as [number,number];});
 // straight exit from the connector body for the bend radius
 const lead=Math.min(chord*.25,m.minBendMm*mmToUnit*2+6);out.splice(1,0,[x1,y1+lead]);
 const sag=Math.max(...out.map(p=>p[1]))-Math.max(y1,y2);
 const d='M'+out.map(p=>`${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' L');
 return {d,width:Math.max(1.2,m.diameterMm*.42),color:m.color,sag};
}
