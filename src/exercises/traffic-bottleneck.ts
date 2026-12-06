import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,D,cableOn,linkProblem,plug,type ExerciseModule,type UiSolver} from './kit.ts';
import {simulateTraffic,type Flow} from '../net/traffic.ts';
import type {Board} from '../board.ts';

/** Four desks each push 400 Mb/s (UDP video upload) to the file server behind DSW1. */
export const FLOWS:Flow[]=[1,2,3,4].map(n=>({id:`up-${n}`,src:`pc${n}`,dst:'srv1',proto:'udp',dport:5004,rateMbps:400,app:'custom',label:`PC${n} upload`}));
export function trafficProblem(b:Board,flows:Flow[],maxUtil=0.8):string{
 const r=simulateTraffic(b,flows),out:string[]=[];
 for(const f of r.flows){if(!f.ok)out.push(`${f.id} fails: ${f.reason}.`);else if(f.lossPct>0)out.push(`${f.id} loses ${f.lossPct.toFixed(1)}%.`);}
 for(const l of Object.values(r.links))if(l.util>maxUtil){const c=b.cables.find(x=>x.id===l.cable);const a=c&&D(b,c.a.device),z=c&&D(b,c.b.device);out.push(`${a?.name??'?'} ↔ ${z?.name??'?'} runs at ${Math.round(l.util*100)}% of ${l.capacityMbps} Mb/s.`);}
 return [...new Set(out)].join(' ');
}
export const exercise:Exercise={
 id:'traffic-bottleneck',title:'Find the bottleneck',level:'Core',track:'Traffic',minutes:15,
 summary:'Four desks upload 400 Mb/s each to a file server, but ASW1 reaches the distribution switch over one 1 Gb/s copper link. Find the oversubscribed link and upgrade it.',
 concept:'The slowest, busiest link limits everything behind it; size uplinks for the traffic they carry.',
 objectives:['Read link utilization and loss in the traffic simulator','Size an uplink against the sum of its access ports','Move an uplink from 1G copper to 10G fiber without leaving a loop'],
 setup:()=>board([
  dev('dsw1','switch','DSW1',580,120,{net:{stp:{priority:4096}}}),
  dev('asw1','switch','ASW1',580,320),
  dev('srv1','server','SRV1',900,120,{net:{host:{mode:'static',ip:'10.0.0.100',mask:'255.255.255.0'}}}),
  ...[1,2,3,4].map(n=>host(`pc${n}`,`PC${n}`,220+(n-1)*240,520,`10.0.0.${10+n}`)),
 ],[wire('up1g','asw1','Cu24','dsw1','Cu24','cat6-ethernet'),wire('srv','srv1','Fo1','dsw1','Fo2','om4-lc-lc'),...[1,2,3,4].map(n=>wire(`h${n}`,`pc${n}`,'Cu1','asw1',`Cu${n}`,'cat6-ethernet'))]),
 tasks:[
  {id:'fiber',title:'Add a 10G uplink: ASW1 TenGigabitEthernet1/1/1 → DSW1 TenGigabitEthernet1/1/1 over OM4',why:'10GBASE-SR on OM4 gives ten times the capacity of the copper uplink.',
   check:({board:b})=>{const c=cableOn(b,'asw1','Fo1');if(!c)return fail('ASW1 Te1/1/1 has no cable.');const o=c.a.device==='asw1'?c.b:c.a;if(o.device!=='dsw1'||o.port!=='Fo1')return fail('ASW1 Te1/1/1 must go to DSW1 Te1/1/1.');const l=linkProblem(b,'asw1','Fo1');return l?fail(l):pass();},
   hint:'OM4 multimode duplex between the two Te1/1/1 ports (SR optics seat automatically).',solution:[{device:'asw1',mode:'ui',lines:['Pick OM4 multimode duplex','Connect ASW1 Te1/1/1 → DSW1 Te1/1/1']}],focus:{device:'asw1',port:'Fo1'},ghost:{a:{device:'asw1',port:'Fo1'},b:{device:'dsw1',port:'Fo1'},type:'om4-lc-lc'}},
  {id:'retire',title:'Shut the old 1G uplink ASW1 GigabitEthernet1/0/24',why:'With both links up STP blocks one anyway; shutting the copper link makes the design explicit and frees the port.',
   check:({board:b})=>D(b,'asw1')?.disabled.includes('Cu24')?pass():fail('ASW1 Gi1/0/24 is still enabled.'),hint:'interface Gi1/0/24 → shutdown.',
   solution:[{device:'asw1',mode:'cli',lines:['configure terminal','interface GigabitEthernet1/0/24','description retired 1G uplink','shutdown','end']}],focus:{device:'asw1',port:'Cu24'}},
  {id:'verify',title:'Verify no link is above 80% and no flow loses packets',check:({board:b})=>problems([trafficProblem(b,FLOWS)]),
   hint:'Tools → Traffic generator: every link stays below 80% and no flow shows loss.',solution:[{device:'asw1',mode:'cli',lines:['show interfaces TenGigabitEthernet1/1/1 | include rate']},{device:'asw1',mode:'ui',lines:['Tools → Traffic generator → check the link utilisation column']}],focus:{device:'asw1',port:'Fo1'}},
 ],
 debrief:'Uplinks must be sized for the sum of what is behind them (or oversubscription chosen deliberately). 1.6 Gb/s now uses 16% of a 10G uplink.',
};
export const ui:Record<string,UiSolver>={fiber:b=>plug(b,'asw1','Fo1','dsw1','Fo1','om4-lc-lc')};
export default {exercise,ui} satisfies ExerciseModule;
