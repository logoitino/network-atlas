import type {Exercise} from './types.ts';
import {board,dev,pass,fail,problems,D,patch,cableOn,linkProblem,plug,type ExerciseModule,type UiSolver} from './kit.ts';
import {rackPower,rackThermal} from '../power.ts';
import {mountIssue,type Board} from '../board.ts';

const R='rk-orv3';
const SLEDS=[['sled1',2,'Fo1'],['sled2',7,'Fo2'],['sled3',12,'Fo3']] as const;
const mounted=(b:Board,id:string,label:string)=>D(b,id)?.rack===R?'':`${label} is not mounted in the ORv3 rack.`;
export const exercise:Exercise={
 id:'dc-orv3-rack',title:'Build an Open Rack V3 rack',level:'Data center',track:'Data center',minutes:20,
 summary:'Stand up an empty 21-inch ORv3 rack: power shelf and BBU on the 48 V busbar, three Yosemite V3 sleds, a Wedge 400 RSW on 19-inch adapters, and DACs from every sled.',
 concept:'Building a complete Open Rack: power and batteries first, then sleds, then the rack switch and short copper cables.',
 objectives:['Know what powers an ORv3 rack (power shelf rectifiers → 48 V busbar, BBU for hold-up)','Mount 19-inch gear on adapter brackets in an ORv3 bay','Cable sleds to the RSW with QSFP28 DACs'],
 setup:()=>board([
  dev('pwr','power','pwr001.orv3',160,120,{modelKey:'orv3-power-shelf'}),dev('bbu','power','bbu001.orv3',160,200,{modelKey:'orv3-bbu-shelf'}),
  ...SLEDS.map(([id],i)=>dev(id,'server',`twshared10${i+1}`,160+i*170,420,{modelKey:'yosemite-v3',optics:{Fo1:'DAC100'},net:{host:{mode:'static',ip:`10.1.1.${11+i}`,mask:'255.255.255.0',gateway:'10.1.1.1'}}})),
  dev('rsw','switch','rsw001.p001',720,140,{modelKey:'wedge400'}),
 ],[],[{id:R,name:'ORv3 rack 001',units:44,standard:'orv3'}]),
 tasks:[
  {id:'power',title:'Mount the power shelf at OpenU 20 and the BBU shelf at OpenU 21',why:'Rectifiers feed the 48 V busbar every sled clips onto; the BBU rides through AC interruptions.',
   check:({board:b})=>{const p=problems([mounted(b,'pwr','The power shelf'),mounted(b,'bbu','The BBU shelf')]);if(!p.ok)return p;const r=rackPower(b,R);return r.holdupS===undefined&&b.devices.some(d=>d.rack===R&&d.kind==='server')?fail('Busbar has no BBU hold-up.'):pass();},
   hint:'Drag both shelves into the middle of the ORv3 rack.',solution:[{device:'pwr',mode:'ui',lines:['Data Center → Rack elevation → drag pwr001 to OpenU 20 and bbu001 to OpenU 21']}],focus:{device:'pwr'}},
  {id:'sleds',title:'Mount the three Yosemite V3 sleds at OpenU 2, 7 and 12',
   check:({board:b})=>problems(SLEDS.map(([id],i)=>mounted(b,id,`twshared10${i+1}`))),hint:'Each Yosemite V3 chassis takes several OpenU; leave the shelves in the middle.',
   solution:[{device:'sled1',mode:'ui',lines:['Drag twshared101 to OpenU 2, twshared102 to 7, twshared103 to 12']}],focus:{device:'sled1'}},
  {id:'rsw',title:'Mount rsw001 (Wedge 400) at the top of the rack on 19-inch adapters',why:'Top-of-rack keeps sled DACs short; a 19-inch switch needs adapter brackets and its own PSUs in an ORv3 bay.',
   check:({board:b})=>problems([mounted(b,'rsw','rsw001')]),hint:'Mount it at OpenU 41.',solution:[{device:'rsw',mode:'ui',lines:['Drag rsw001 to OpenU 41 (19-inch adapter brackets)']}],focus:{device:'rsw'}},
  {id:'dacs',title:'Connect each sled to rsw001 eth1/1/1–eth1/3/1 with QSFP28 100G passive DACs',
   check:({board:b})=>problems(SLEDS.map(([id,,port],i)=>{const c=cableOn(b,id,'Fo1');if(!c)return `twshared10${i+1} has no DAC.`;const o=c.a.device===id?c.b:c.a;return o.device!=='rsw'||o.port!==port?`twshared10${i+1} should land on rsw001 eth1/${i+1}/1.`:c.type!=='qsfp28-dac'?`twshared10${i+1} needs a QSFP28 DAC.`:linkProblem(b,id,'Fo1');})),
   hint:'Pick QSFP28 100G passive DAC in the tray.',solution:[{device:'rsw',mode:'ui',lines:['Pick QSFP28 100G passive DAC','Connect twshared101 eth0 → rsw001 eth1/1/1, twshared102 → eth1/2/1, twshared103 → eth1/3/1']}],focus:{device:'sled1',port:'Fo1'},ghost:{a:{device:'sled1',port:'Fo1'},b:{device:'rsw',port:'Fo1'},type:'qsfp28-dac'}},
  {id:'verify',title:'Verify the rack shows power hold-up and no power or thermal warnings',
   check:({board:b})=>{const p=rackPower(b,R),t=rackThermal(b,R);return problems([!(p.holdupS&&p.holdupS>0)&&'No BBU hold-up time on the busbar.',...p.warnings,...t.warnings]);},
   hint:'Data Center → Rack elevation: read the rack power bar.',solution:[{device:'pwr',mode:'ui',lines:['Data Center → Rack elevation: the rack power bar shows draw, N+1 headroom and BBU hold-up']}],focus:{device:'pwr'}},
 ],
 debrief:'A complete ORv3 rack: rectifiers and BBU on the busbar, sleds drawing 48 V, and the RSW top-of-rack on adapters with every sled on a short DAC.',
};
const mount=(b:Board,id:string,unit:number):Board=>{const d=D(b,id)!;const why=mountIssue(b,{...d},R,unit);if(why)throw new Error(`${id}@${unit}: ${why}`);return patch(b,id,x=>({...x,rack:R,unit}));};
export const ui:Record<string,UiSolver>={
 power:b=>mount(mount(b,'pwr',20),'bbu',21),
 sleds:b=>SLEDS.reduce((x,[id,u])=>mount(x,id,u),b),
 rsw:b=>mount(b,'rsw',41),
 dacs:b=>SLEDS.reduce((x,[id,,port])=>plug(x,id,'Fo1','rsw',port,'qsfp28-dac'),b),
};
export default {exercise,ui} satisfies ExerciseModule;
