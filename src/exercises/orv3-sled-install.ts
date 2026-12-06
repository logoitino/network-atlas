import type {Exercise} from './types.ts';
import {board,dev,pass,fail,problems,D,patch,cableOn,linkProblem,plug,type ExerciseModule,type UiSolver} from './kit.ts';
import {rackPower,rackThermal} from '../power.ts';
import {mountIssue,type Board} from '../board.ts';

const R='rk-orv3';
const at=(b:Board,id:string,u:number,label:string)=>{const d=D(b,id);return d?.rack!==R?`${label} is not in the ORv3 rack.`:d.unit!==u?`${label} is at OpenU ${d.unit}; mount it at OpenU ${u}.`:mountIssue(b,d,R,u);};
export const exercise:Exercise={
 id:'orv3-sled-install',title:'Install an ORv3 sled',level:'Core',track:'Data center',minutes:10,
 summary:'The rack switch is already in ORv3 rack 001. Add the power shelf and BBU, slide in a Yosemite V3 sled and connect it to the RSW with a QSFP28 DAC.',
 concept:'In an Open Rack, a power shelf feeds a 48 V busbar that sleds plug into, with batteries (BBU) to ride through outages.',
 objectives:['Identify ORv3 power: power shelf → 48 V busbar, BBU for hold-up','Mount a sled in OpenU (48 mm)','Use a short DAC from sled to RSW'],
 setup:()=>board([
  dev('rsw','switch','rsw001.p001',720,140,{modelKey:'wedge400',rack:R,unit:41}),
  dev('pwr','power','pwr001.orv3',160,140,{modelKey:'orv3-power-shelf'}),dev('bbu','power','bbu001.orv3',160,240,{modelKey:'orv3-bbu-shelf'}),
  dev('sled','server','twshared101',160,420,{modelKey:'yosemite-v3',optics:{Fo1:'empty'},net:{host:{mode:'static',ip:'10.1.1.11',mask:'255.255.255.0',gateway:'10.1.1.1'}}}),
 ],[],[{id:R,name:'ORv3 rack 001',units:44,standard:'orv3'}]),
 tasks:[
  {id:'shelf',title:'Mount the power shelf at OpenU 20',why:'Its rectifiers turn AC into 48 V DC on the rear busbar that every sled clips onto.',
   check:({board:b})=>{const p=at(b,'pwr',20,'The power shelf');return p?fail(p):pass();},hint:'Drag pwr001 into the middle of the rack.',solution:[{device:'pwr',mode:'ui',lines:['Data Center → Rack elevation → drag pwr001 to OpenU 20']}],focus:{device:'pwr'}},
  {id:'bbu',title:'Mount the BBU shelf at OpenU 21',why:'Battery backup holds the busbar up through short AC outages and generator start.',
   check:({board:b})=>{const p=at(b,'bbu',21,'The BBU shelf');return p?fail(p):pass();},hint:'Right above the power shelf.',solution:[{device:'bbu',mode:'ui',lines:['Data Center → Rack elevation → drag bbu001 to OpenU 21']}],focus:{device:'bbu'}},
  {id:'sled',title:'Slide the Yosemite V3 sled into OpenU 2',why:'Sleds have no PSUs of their own — they take 48 V straight from the busbar.',
   check:({board:b})=>{const p=at(b,'sled',2,'twshared101');return p?fail(p):pass();},hint:'Bottom of the rack.',solution:[{device:'sled',mode:'ui',lines:['Data Center → Rack elevation → drag twshared101 to OpenU 2']}],focus:{device:'sled'}},
  {id:'dac',title:'Connect twshared101 eth0 to rsw001 eth1/1/1 with a QSFP28 100G passive DAC',
   check:({board:b})=>{const c=cableOn(b,'sled','Fo1');if(!c)return fail('twshared101 has no cable.');const o=c.a.device==='sled'?c.b:c.a;return o.device!=='rsw'||o.port!=='Fo1'?fail('Land the DAC on rsw001 eth1/1/1.'):c.type!=='qsfp28-dac'?fail('Use a QSFP28 DAC.'):(()=>{const l=linkProblem(b,'sled','Fo1');return l?fail(l):pass();})();},
   hint:'Pick QSFP28 100G passive DAC.',solution:[{device:'sled',mode:'ui',lines:['Pick QSFP28 100G passive DAC','Connect twshared101 eth0 → rsw001 eth1/1/1']}],focus:{device:'sled',port:'Fo1'},ghost:{a:{device:'sled',port:'Fo1'},b:{device:'rsw',port:'Fo1'},type:'qsfp28-dac'}},
  {id:'verify',title:'Verify the rack shows BBU hold-up and no power or thermal warnings',check:({board:b})=>{const p=rackPower(b,R);return problems([!(p.holdupS&&p.holdupS>0)&&'No BBU hold-up on the busbar.',...p.warnings,...rackThermal(b,R).warnings]);},
   hint:'Data Center → Rack elevation: read the rack power bar.',solution:[{device:'pwr',mode:'ui',lines:['Data Center → Rack elevation: the rack power bar shows draw, headroom and hold-up']}],focus:{device:'pwr'}},
 ],
 debrief:'Power shelf, BBU, sled on the busbar and a DAC to the RSW — that is a server in service in an Open Rack.',
};
const mount=(b:Board,id:string,u:number):Board=>{const d=D(b,id)!;const why=mountIssue(b,d,R,u);if(why)throw new Error(`${id}@${u}: ${why}`);return patch(b,id,x=>({...x,rack:R,unit:u}));};
export const ui:Record<string,UiSolver>={shelf:b=>mount(b,'pwr',20),bbu:b=>mount(b,'bbu',21),sled:b=>mount(b,'sled',2),dac:b=>plug(b,'sled','Fo1','rsw','Fo1','qsfp28-dac')};
export default {exercise,ui} satisfies ExerciseModule;
