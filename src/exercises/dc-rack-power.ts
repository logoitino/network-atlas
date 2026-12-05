import type {Exercise} from './types.ts';
import {board,dev,pass,fail,problems,D,patch,type ExerciseModule,type UiSolver} from './kit.ts';
import {rackPower,rackThermal,PDU_FEED_W} from '../power.ts';
import type {Board,Device} from '../board.ts';

const srv=(n:number,rack:string,unit:number):Device=>dev(`srv${String(n).padStart(2,'0')}`,'server',`srv${String(n).padStart(2,'0')}`,rack==='rk-a'?300:820,100+((unit-1)%24)*18,{modelKey:'r760',rack,unit});
export const exercise:Exercise={
 id:'dc-rack-power',title:'Rack power and airflow',level:'Data center',track:'Data center',minutes:15,
 summary:'Rack A is fed by two 208 V 30 A PDUs (A/B), but its load no longer survives losing one feed, a switch blows hot air into the cold aisle and the empty U have no blanking panels.',
 concept:'Redundant A/B power only protects you if one feed can carry the whole rack; airflow must run front-to-back everywhere.',
 objectives:['Size A/B power for N+1: the whole rack must fit on one feed','Keep front-to-back airflow consistent with the hot/cold aisle','Use blanking panels to stop recirculation'],
 setup:()=>board([
  dev('tor1','switch','tor-a1',300,80,{rack:'rk-a',unit:42,airflow:'back-to-front'} as Partial<Device>),
  ...Array.from({length:12},(_,i)=>srv(i+1,'rk-a',2+i*2)),
  dev('tor2','switch','tor-b1',820,80,{rack:'rk-b',unit:42}),
 ],[],[{id:'rk-a',name:'Rack A',units:42,blanking:false},{id:'rk-b',name:'Rack B',units:42}] as Board['racks']),
 tasks:[
  {id:'balance',title:`Move srv11 and srv12 to Rack B so Rack A fits on one ${PDU_FEED_W} W feed`,why:'A/B feeds are redundant only if either one alone can carry the whole rack.',
   check:({board:b})=>{const p=rackPower(b,'rk-a');return p.drawW<=p.usableW?pass():fail(`Rack A draws ${p.drawW} W; one feed carries ${p.usableW} W.`);},
   hint:'Each R760 draws ~450 W typical. Drag two servers into free U in Rack B.',
   solution:[{device:'srv11',mode:'ui',lines:['Data Center → drag srv11 to Rack B U2','Drag srv12 to Rack B U4']}],focus:{device:'srv11'}},
  {id:'airflow',title:'Set tor-a1 airflow to front-to-back',why:'Everything in the row breathes in from the cold aisle and exhausts to the hot aisle; one reversed switch heats every inlet around it.',
   check:({board:b})=>(D(b,'tor1') as Device&{airflow?:string})?.airflow==='back-to-front'?fail('tor-a1 still exhausts into the cold aisle (back-to-front).'):pass(),
   hint:'Select tor-a1 → Hardware → Airflow: front-to-back (port-side intake fans/PSUs).',solution:[{device:'tor1',mode:'ui',lines:['Select tor-a1 → set Airflow to front-to-back (swap fan trays and PSUs)']}],focus:{device:'tor1'}},
  {id:'blanking',title:'Install blanking panels in Rack A',why:'Open U let hot exhaust loop back to the front and raise inlet temperature.',
   check:({board:b})=>(b.racks.find(r=>r.id==='rk-a') as {blanking?:boolean})?.blanking===false?fail('Rack A has open U without blanking panels.'):pass(),
   hint:'Select Rack A → Blanking panels: on.',solution:[{device:'tor1',mode:'ui',lines:['Select Rack A → enable blanking panels']}],focus:{device:'tor1'}},
  {id:'verify',title:'Verify both racks show no power or thermal warnings',
   check:({board:b})=>problems(['rk-a','rk-b'].flatMap(r=>[...rackPower(b,r).warnings,...rackThermal(b,r).warnings])),hint:'Open the power/thermal bars in Data Center.',
   solution:[{device:'tor1',mode:'ui',lines:['Data Center → check both racks\' power and thermal bars are green']}],focus:{device:'tor1'}},
 ],
 debrief:'Rack A now survives losing a feed, all gear breathes front-to-back and the open U are sealed.',
};
const move=(b:Board,id:string,unit:number)=>patch(b,id,d=>({...d,rack:'rk-b',unit,x:820}));
export const ui:Record<string,UiSolver>={
 balance:b=>move(move(b,'srv11',2),'srv12',4),
 airflow:b=>patch(b,'tor1',d=>({...d,airflow:'front-to-back'} as Device)),
 blanking:b=>({...b,racks:b.racks.map(r=>{if(r.id!=='rk-a')return r;const {blanking:_,...rest}=r as typeof r&{blanking?:boolean};return rest;})}),
};
export default {exercise,ui} satisfies ExerciseModule;
