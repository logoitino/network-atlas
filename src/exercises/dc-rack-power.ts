import type {Exercise} from './types.ts';
import {board,dev,pass,fail,problems,D,patch,type ExerciseModule,type UiSolver} from './kit.ts';
import {rackPower,rackThermal,PDU_FEED_W} from '../power.ts';
import {airflowProblems} from '../psuSpec.ts';
import {deviceUnits,type Board,type Device} from '../board.ts';

/** Rack A: 12 × R760 (U1–U24) under a Nexus 93180YC-FX3 ToR at U42. Its PSUs/fans are the blue port-side-exhaust SKUs (wrong for a
    front-to-back row). Blanks fill U25–U41 except a missing pair at U33–34; three spare 2U blanks wait on the cart. */
const srv=(n:number,rack:string,unit:number):Device=>dev(`srv${String(n).padStart(2,'0')}`,'server',`srv${String(n).padStart(2,'0')}`,rack==='rk-a'?300:820,100+((unit-1)%24)*18,{modelKey:'r760',rack,unit});
const blank=(id:string,u2:boolean,rack:string,unit:number,x=300,y=100):Device=>dev(id,'patch',`Blank ${u2?2:1}U`,x,y,{modelKey:(u2?'blank-2u-toolless':'blank-1u-toolless') as never,power:false,rack,unit});
const EXHAUST={psus:[1,2].map(slot=>({slot,installed:true,airflow:'port-side-exhaust' as const,model:'NXA-PAC-650W-PE'})),fans:[1,2,3].map(slot=>({slot,installed:true,airflow:'port-side-exhaust' as const}))};
const SPARES=['spare1','spare2','spare3'];
const openU=(b:Board,rack:string)=>{const r=b.racks.find(x=>x.id===rack)!;const used=new Set<number>();for(const d of b.devices)if(d.rack===rack&&!d.zeroU)for(let k=0;k<Math.max(1,deviceUnits(d));k++)used.add(d.unit+k);return Array.from({length:r.units},(_,i)=>i+1).filter(u=>!used.has(u));};
export const exercise:Exercise={
 id:'dc-rack-power',title:'Rack power and airflow',level:'Data center',track:'Data center',minutes:15,
 summary:`Rack A is fed by two 208 V 30 A PDUs (A/B, ${PDU_FEED_W} W usable each). Its load no longer survives losing one feed, the ToR switch has the wrong-airflow PSUs and fans, and there are open U in the rack front.`,
 concept:'Redundant A/B power only protects you if one feed can carry the whole rack; every device must breathe front-to-back, and open U must be blanked.',
 objectives:['Size A/B power for N+1: the whole rack must fit on one feed','Match PSU/fan airflow SKUs (port-side intake vs exhaust) to the hot/cold aisle','Fill open U with blanking panels to stop recirculation'],
 setup:()=>board([
  dev('tor1','switch','tor-a1',300,80,{reference:'nexus-93180yc-fx3',rack:'rk-a',unit:42,hw:EXHAUST} as Partial<Device>),
  ...Array.from({length:12},(_,i)=>srv(i+1,'rk-a',1+i*2)),
  ...[25,27,29,31,35,37,39].map(u=>blank(`blk${u}`,true,'rk-a',u)),blank('blk41',false,'rk-a',41),
  dev('tor2','switch','tor-b1',820,80,{reference:'nexus-93180yc-fx3',rack:'rk-b',unit:42}),
  ...SPARES.map((id,i)=>blank(id,true,'',1,520,420+i*40)),
 ],[],[{id:'rk-a',name:'Rack A',units:42,blanking:false},{id:'rk-b',name:'Rack B',units:42}] as Board['racks']),
 tasks:[
  {id:'balance',title:`Move srv11 and srv12 to Rack B so Rack A fits on one ${PDU_FEED_W} W feed`,why:'A/B feeds are redundant only if either one alone can carry the whole rack.',
   check:({board:b})=>{const p=rackPower(b,'rk-a');return p.drawW<=p.usableW?pass():fail(`Rack A draws ${p.drawW} W; one feed carries ${p.usableW} W.`);},
   hint:'Each R760 draws ~450 W typical. Drag two servers to the bottom of Rack B.',
   solution:[{device:'srv11',mode:'ui',lines:['Data Center → Rack elevation → drag srv11 to Rack B U1 and srv12 to Rack B U3']}],focus:{device:'srv11'}},
  {id:'airflow',title:'Swap tor-a1\'s PSUs and fans to port-side intake (burgundy) modules',why:'The row breathes front-to-back; blue port-side-exhaust modules blow hot air into the cold aisle and heat every inlet around them.',
   check:({board:b})=>{const d=D(b,'tor1');const p=d?airflowProblems(d):['tor-a1 is missing.'];return p.length?fail(p[0]):pass();},
   hint:'Select tor-a1 → Physical → Anatomy → each PSU and fan → Swap to NXA-PAC-650W-PI / NXA-FAN-35CFM-PI (port-side intake).',
   solution:[{device:'tor1',mode:'ui',lines:['Select tor-a1 → Physical → Anatomy','PSU 1, PSU 2 → Swap to NXA-PAC-650W-PI · port-side intake','Fan 1–4 → Swap to NXA-FAN-35CFM-PI · port-side intake']}],focus:{device:'tor1'}},
  {id:'blanking',title:'Fill every open U in Rack A with the spare tool-less blanking panels',why:'Open U let hot exhaust loop back to the front and raise inlet temperature.',
   check:({board:b})=>{const o=openU(b,'rk-a');return o.length?fail(`Rack A has ${o.length} open U (${o.slice(0,6).map(u=>`U${u}`).join(', ')}${o.length>6?'…':''}).`):pass();},
   hint:'After the move, U21–U24 and U33–U34 are open: drag the three 2U blanks from the cart into them.',
   solution:[{device:'tor1',mode:'ui',lines:['Data Center → Rack elevation → drag the 2U blanks to Rack A U21, U23 and U33']}],focus:{device:'tor1'}},
  {id:'verify',title:'Verify both racks show no power, thermal or airflow warnings',
   check:({board:b})=>problems([...['rk-a','rk-b'].flatMap(r=>[...rackPower(b,r).warnings,...rackThermal(b,r).warnings]),...['tor1','tor2'].flatMap(id=>{const d=D(b,id);return d?airflowProblems(d):[];})]),hint:'Data Center → Rack elevation: both racks\' power and thermal bars are green.',
   solution:[{device:'tor1',mode:'ui',lines:['Data Center → Rack elevation → check both racks\' power and thermal bars are green']}],focus:{device:'tor1'}},
 ],
 debrief:'Rack A now survives losing a feed, every module breathes front-to-back and the rack front is sealed.',
};
const move=(b:Board,id:string,unit:number)=>patch(b,id,d=>({...d,rack:'rk-b',unit,x:820}));
export const ui:Record<string,UiSolver>={
 balance:b=>move(move(b,'srv11',1),'srv12',3),
 airflow:b=>patch(b,'tor1',d=>({...d,hw:{...d.hw,psus:(d.hw?.psus??[]).map(p=>({...p,airflow:'port-side-intake' as const,model:'NXA-PAC-650W-PI'})),fans:(d.hw?.fans??[]).map(f=>({...f,airflow:'port-side-intake' as const}))}})),
 blanking:b=>[['spare1',21],['spare2',23],['spare3',33]].reduce((x,[id,u])=>patch(x,id as string,d=>({...d,rack:'rk-a',unit:u as number,x:300})),b),
};
export default {exercise,ui} satisfies ExerciseModule;
