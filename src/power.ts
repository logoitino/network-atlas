/* Power and thermal model for the Data Center view. Typical/max watts and PSU ratings follow the public
   datasheets/OCP material for each model where published: a model whose specs/ record (confidence 'datasheet')
   gives typical/max watts or a single PSU rating takes them from there (the overlay after POWER), so the device power card,
   the rack math and the Datasheet tab show one number. Values marked `illustrative` are reasonable class figures, not
   vendor numbers. All results are teaching values. */
import {PHYSICAL} from './specs/physical.ts';
import {SPECS} from './specs/data.ts';
import {isPdu,pduFeed,pduSummary,PDU_MODELS} from './service.ts';
import {airflowProblems} from './psuSpec.ts';
import {LIQUID_SPEC} from './panels.ts';
import {deviceUnits,rackStandard,usesOrv3Adapter,type Board,type Device,type Rack} from './board.ts';
import {modelMount} from './references.ts';
import {deviceOnline,fanBays,psuBays} from './hardware.ts';

export type PowerProfile={typicalW:number;maxW:number;psuCount:number;psuW:number;feed:'ac'|'busbar'|'poe'|'adapter'|'none';illustrative?:boolean};
const P=(typicalW:number,maxW:number,psuCount:number,psuW:number,feed:PowerProfile['feed']='ac',illustrative=false):PowerProfile=>({typicalW,maxW,psuCount,psuW,feed,illustrative});
/** Per-model power: typical draw, maximum draw, PSU bays × rating, and how it is fed. */
export const POWER:Record<string,PowerProfile>={
 'c9300-48p':P(150,590,2,715),'c9200l-24p-4x':P(55,440,2,600,'ac',true),'c9500-48y4c':P(260,450,2,650),
 'ex4300-48p':P(175,1100,2,1100),'cx6300m-48p':P(120,880,2,1050,'ac',true),
 'nexus-93180yc-fx3':P(260,425,2,650),'qfx5120-48y':P(250,360,2,650),'cx-8325-jl625a':P(270,470,2,800,'ac',true),
 'c8300-2n2s-4t2x':P(120,500,2,650,'ac',true),'mx204':P(290,400,2,650),
 'r660':P(350,1100,2,1100,'ac',true),'r760':P(450,1400,2,1400,'ac',true),'dl380-g11':P(450,1600,2,1000,'ac',true),
 'fpr-1140':P(70,150,1,250,'ac',true),'pa-3220':P(195,240,2,650,'ac',true),'fortigate-100f':P(35.3,39.1,2,150,'ac',true),
 'cch-01u':P(0,0,0,0,'none'),
 'pdu-1u-c13c19':P(12,18,0,0,'none',true),'pdu-0u-ap8868':P(14,20,0,0,'none'),'pdu-1u-nema':P(2,4,0,0,'none',true),'opengear-cm8148':P(20,39,2,100,'ac',true),
 'arista-7060x6-64pe':P(1100,2400,2,3000,'ac',true),'arista-7050dx4-32s':P(450,900,2,1100,'ac',true),'arista-7050cx4-24d8':P(420,850,2,1100,'ac',true),'arista-7280cr3a-32d4':P(400,700,2,800,'ac',true),'arista-7804r4':P(4000,6801,8,3000,'ac'),'arista-720xp-48zc2':P(141,2006,2,1050,'ac'),'arista-722xpm-48zy8':P(134,2026,2,1050,'ac'),'arista-710p-16p':P(25,300,0,0,'adapter',true),'nexus-9508':P(3200,9500,8,3000,'ac',true),
 'udm-pro-max':P(40,100,1,100,'ac',true),'ucg-ultra':P(4,6.2,0,0,'adapter',true),'ucg-max':P(8,16.1,0,0,'adapter',true),'udr7':P(14,26,1,50,'ac',true),'ux7':P(8,20,0,0,'adapter',true),'usw-pro-max-24-poe':P(40,450,1,500,'ac',true),'usw-pro-max-48-poe':P(60,800,1,850,'ac',true),'usw-enterprise-24-poe':P(45,450,1,500,'ac',true),'usw-pro-aggregation':P(50,100,1,100,'ac',true),'usw-flex-25g-8-poe':P(14,210,0,0,'adapter',true),'usw-flex-2.5g-8-poe':P(14,210,0,0,'adapter',true),'usw-lite-8-poe':P(6,60,0,0,'adapter',true),'usw-lite-16-poe':P(10,60,1,60,'ac',true),
 'u7-pro':P(15,21,0,0,'poe',true),'u7-pro-max':P(18,25,0,0,'poe',true),'u7-pro-wall':P(15,22,0,0,'poe',true),'u7-outdoor':P(13,19,0,0,'poe',true),'unvr':P(40,105,1,120,'ac',true),'unvr-pro':P(70,220,1,250,'ac',true),'g5-bullet':P(3,4.5,0,0,'poe',true),'g5-dome':P(3,4.5,0,0,'poe',true),'gb300-compute-tray':P(6000,7400,0,0,'busbar',true),'gb300-nvswitch-tray':P(800,1100,0,0,'busbar',true),'gb300-power-shelf':P(0,0,6,5500,'none',true),'sn5600':P(1400,2200,2,3000,'ac',true),'q3400':P(2900,7000,8,2000,'ac',true),'cat6a-24-stp':P(0,0,0,0,'none'),'cat6-48-utp':P(0,0,0,0,'none'),'fhd-1u-4cas':P(0,0,0,0,'none'),'mpo-2u-adapter':P(0,0,0,0,'none'),'hcm-1u':P(0,0,0,0,'none'),'hcm-2u':P(0,0,0,0,'none'),'precision-5680':P(40,130,1,130,'adapter'),'optiplex-7010t':P(60,260,1,260),
 'cw9166i':P(20,25.5,0,0,'poe'),'ap-635':P(17,21.6,0,0,'poe'),'cp-8841':P(5,6.5,0,0,'poe'),
 'c9200-48p':P(110,1000,2,1000,'ac',true),'ex4400-48p':P(160,1600,2,1600,'ac',true),'mx68':P(15,100,0,0,'adapter',true),'ms120-48lp':P(45,450,1,500,'ac',true),'c9407r':P(1200,9000,8,3200,'ac',true),
 'archer-ax55':P(10,18,0,0,'adapter',true),'nokia-g-010g-p':P(5,7,0,0,'adapter',true),'udm-pro':P(20,50,1,100,'ac',true),'usw-pro-24-poe':P(40,450,1,500,'ac',true),'u6-pro':P(10.5,13,0,0,'poe'),
 'c9300x-48hx':P(260,2100,2,1900,'ac',true),'cx6100-48g':P(60,480,1,500,'ac',true),'ex2300-48p':P(75,880,1,920,'ac',true),'fs-148f-poe':P(50,476,1,500,'ac',true),'fap-231f':P(12,17,0,0,'poe',true),
 'arista-7050cx3-32s':P(280,450,2,500,'ac',true),'arista-7280sr3-48yc8':P(330,500,2,600,'ac',true),'nexus-9336c-fx2':P(380,550,2,1100,'ac',true),
 'wedge100s-32x':P(250,400,2,650,'ac',true),'wedge400':P(650,1100,2,1500,'ac',true),
 'minipack':P(1300,3000,4,1500,'ac',true),'minipack2':P(1600,2600,4,2000,'ac',true),'backpack':P(2200,3400,4,2000,'ac',true),'arista-7368x4':P(1100,2000,4,1900,'ac',true),
 'yosemite-v3':P(500,800,0,0,'busbar',true),'tioga-pass':P(300,500,0,0,'busbar',true),'grand-teton':P(7000,10500,0,0,'busbar',true),'bryce-canyon':P(600,1000,0,0,'busbar',true),
 'orv3-power-shelf':P(0,0,6,3000,'none',true),'orv3-bbu-shelf':P(0,0,0,0,'none',true),
 'ciena-8112':P(210,400,2,650,'ac',true),'ciena-3803-mtl':P(7,8.5,0,0,'adapter',true),'pon-splitter-1x32':P(0,0,0,0,'none'),
 'ciena-rls':P(450,900,2,1200,'ac',true),'ciena-waveserver-5':P(750,2000,2,2000,'ac',true),
 'wedge400c':P(420,850,2,1500,'ac',true),'arista-7060dx4-32':P(380,760,2,1100,'ac',true),'minipack3':P(1500,2800,4,3000,'ac',true),
 'arista-7388x5':P(1800,3458,4,3000,'ac',true),'arista-7808r3':P(4800,19698,12,3000,'ac',true),
 'zpe-nodegrid-t48r':P(45,55,2,100,'ac',true),'qfx10002-72q':P(650,1100,2,1600,'ac',true),'mx304':P(600,1200,2,1600,'ac',true),
 'srx1500':P(110,220,2,400,'ac',true),'asr9902':P(450,850,2,1600,'ac',true),'asr9001':P(320,550,2,750,'ac',true),
 'c9800-40':P(150,350,2,750,'ac',true),'c9500-32c':P(350,750,2,1600,'ac',true),'arista-720xp-48txh':P(180,1974,2,1050,'ac',true),
 'arista-7010tx-48':P(48,85,2,150,'ac',true),'arista-7050sx3-48yc8':P(195,390,2,500,'ac',true),'arista-7304x3':P(1600,3200,4,3000,'ac',true),
 'ptx10008':P(4200,8800,6,5500,'ac',true),'cisco-8808':P(4800,9600,8,4800,'ac',true),'polatis-7000n':P(100,140,2,200,'ac',true),'fap-ose-4u':P(0,0,0,0,'none'),
 'f5-r2800':P(95,115,1,250,'ac',true),'cisco-sns-3615':P(180,450,2,770,'ac',true),'cradlepoint-e3000':P(28,130,1,180,'ac',true),'mikrotik-ccr2004-16g-2s':P(32,48,2,150,'ac',true),
};
/* One fact, one source: overlay the datasheet figures from specs/ onto POWER, so the power card and the Datasheet tab show one number
   (PoE switches too, B4-2). A PoE switch whose datasheet figures leave out the PoE load (`powerW.excludesPoe`, e.g. CX 6300M) keeps the
   POWER max, which includes PoE, and the Datasheet tab labels its max "without PoE load"; its typical (no PoE load) still comes from the
   datasheet. One whose figures are both under full PoE load (`powerW.underPoeLoad`, FortiSwitch 148F-POE) gives its max but not its typical,
   which must stay the no-PoE idle draw (B4 checker r1). Fields a spec lists as `approx` are skipped. A row is no longer illustrative once both typical and max come from the datasheet. */
for(const [k,p] of Object.entries(POWER)){
 const s=SPECS[k];if(!s||s.confidence!=='datasheet'||p.feed==='none')continue;const ax=s.approx??[],ok=(f:string)=>!ax.includes(f)&&!ax.includes(f.split('.')[0]);
 const typ=ok('powerW.typical')&&!s.powerW?.underPoeLoad?s.powerW?.typical:undefined,max=ok('powerW.max')&&!s.powerW?.excludesPoe?s.powerW?.max:undefined,ws=ok('psu.options')?[...new Set((s.psu?.options??[]).map(o=>o.watts))]:[];
 POWER[k]={...p,...(typ!==undefined?{typicalW:typ}:{}),...(max!==undefined?{maxW:max}:{}),...(ws.length===1&&p.psuCount?{psuW:ws[0]}:{}),illustrative:Boolean(p.illustrative)&&!(typ!==undefined&&max!==undefined)};
}
export const KIND_MODEL:Record<Device['kind'],string>={switch:'c9300-48p',router:'c8300-2n2s-4t2x',server:'r760',firewall:'fpr-1140',patch:'cch-01u',workstation:'precision-5680',ap:'cw9166i',phone:'cp-8841',power:'orv3-power-shelf'};
/** Models whose PSU is internal and fixed (not field-replaceable, no hot-swap bays). */
export const FIXED_PSU=new Set(['cradlepoint-e3000','udr7','ex2300-48p','cx6100-48g','opengear-cm8148','zpe-nodegrid-t48r','ciena-3803-mtl','fpr-1140','udm-pro-max','usw-pro-aggregation','usw-pro-max-24-poe','usw-pro-max-48-poe','usw-enterprise-24-poe','usw-lite-16-poe','unvr','unvr-pro','fs-148f-poe']);
/** Default PSU part number per model (datasheet). */
export const PSU_PID:Record<string,string>={'c9200l-24p-4x':'PWR-C5-600WAC','c9200-48p':'PWR-C6-1KWAC','c9300-48p':'PWR-C1-715WAC-P','c9300x-48hx':'PWR-C1-1900WAC-P'};
export const powerProfile=(d:Pick<Device,'kind'|'reference'|'modelKey'>):PowerProfile=>POWER[d.reference??d.modelKey??KIND_MODEL[d.kind]]??POWER[KIND_MODEL[d.kind]];

/** `shelf`: a rack power shelf's share of the busbar load (output), its AC input and conversion efficiency. */
export type DevicePower={typicalW:number;maxW:number;actualW:number;psus:{count:number;installed:number;ratingW:number;redundant:boolean};feed:PowerProfile['feed'];illustrative:boolean;shelf?:ShelfLoad};
export type ShelfLoad={outputW:number;inputW:number;lossW:number;efficiencyPct:number;loadPct:number;sharePct:number;shelves:number;capacityW:number};
/** Draw of one device. `traffic` 0..1 moves the draw from typical toward max; powered-off or PSU-less devices draw 0. */
export function devicePower(d:Device,o:{traffic?:number;board?:Board}={}):DevicePower{
 const p=powerProfile(d),t=Math.min(1,Math.max(0,o.traffic??0));
 if(o.board&&isShelf(d)){const s=shelfLoad(o.board,d,o);return {typicalW:0,maxW:0,actualW:s?s.lossW:0,psus:{count:p.psuCount,installed:psuBays(d).filter(b=>b.ok).length,ratingW:p.psuW,redundant:true},feed:p.feed,illustrative:true,...(s?{shelf:s}:{})};}
 const installed=psuBays(d).filter(b=>b.ok).length;
 const on=d.kind==='patch'?false:deviceOnline(d);
 const actualW=on?Math.round((p.typicalW+(p.maxW-p.typicalW)*t)*10)/10:0;
 return {typicalW:p.typicalW,maxW:p.maxW,actualW,psus:{count:p.psuCount,installed,ratingW:p.psuW,redundant:installed>=2&&(installed-1)*p.psuW>=p.maxW},feed:p.feed,illustrative:Boolean(p.illustrative)};
}

/** One 208 V 30 A single-phase PDU feed derated to 80 %: 208 × 30 × 0.8 ≈ 4,992 W. */
export const PDU_FEED_W=4992;
/** ORv3 power shelf: 6 × 3 kW rectifiers (18 kW nameplate, 15 kW with N+1); illustrative per the ORv3 spec family. */
export const HPR_SHELF_W=33000,HPR_SHELF_N1_W=27500;
export const ORV3_SHELF_W=18000,ORV3_SHELF_N1_W=15000,BBU_SHELF_HOLDUP_KWS=18*90;
/** Feed of an ORv3 HPR power shelf: N+N across A/B, the lower shelf group (bottom half of the rack) on feed A, the upper on B. */
export const shelfFeed=(r:Pick<Rack,'units'>|undefined,d:Pick<Device,'unit'>):'A'|'B'=>d.unit<=(r?.units??48)/2?'A':'B';
export type RackPower={drawW:number;capacityW:number;usableW:number;feeds:'A/B'|'busbar 48V';headroomW:number;overloaded:boolean;holdupS?:number;/** Per-feed load from corded rack PDUs (A = left 0U / 'A' PDUs, B = right / 'B'). */feedLoad?:{A:{watts:number;capacityW:number};B:{watts:number;capacityW:number}};warnings:string[]};
export function rackPower(board:Board,rackId:string,o:{traffic?:number}={}):RackPower{
 const r=board.racks.find(x=>x.id===rackId),devs=board.devices.filter(d=>d.rack===rackId&&deviceUnits(d)>0),warnings:string[]=[...rackStabilityWarnings(board,rackId)];
 const orv3=rackStandard(r)==='orv3',pw=devs.map(d=>({d,p:devicePower(d,o)}));
 const drawW=Math.round(pw.reduce((s,x)=>s+x.p.actualW,0));
 for(const {d,p} of pw){
  if(orv3&&p.feed==='busbar')continue;
  if(p.feed==='ac'&&p.psus.count===1)warnings.push(`${d.name} has a single PSU on feed A only: it drops if that feed fails.`);
  else if(p.feed==='ac'&&p.psus.count>=2&&p.psus.installed<2&&p.actualW>0)warnings.push(`${d.name} is running on one PSU (one feed): no A/B redundancy.`);
 }
 if(orv3){
  // Standard ORv3 shelves are 18 kW (15 kW at N+1), one N+1 pool. ORv3 HPR shelves (GB300 NVL72) are 33 kW (27.5 kW at N+1)
  // and N+N across the A/B feeds (specs/nvidia.ts): one feed's shelf group must carry the whole rack, so usable is the smaller group.
  const shelfDevs=devs.filter(d=>(d.modelKey==='orv3-power-shelf'||d.modelKey==='gb300-power-shelf')&&d.power),shelves=shelfDevs.length,bbus=devs.filter(d=>d.modelKey==='orv3-bbu-shelf'&&d.power).length;
  const shelfW=shelfDevs.reduce((s,d)=>s+(d.modelKey==='gb300-power-shelf'?HPR_SHELF_W:ORV3_SHELF_W),0),shelfN1=shelfDevs.reduce((s,d)=>s+(d.modelKey==='gb300-power-shelf'?HPR_SHELF_N1_W:ORV3_SHELF_N1_W),0);
  const hpr=shelfDevs.filter(d=>d.modelKey==='gb300-power-shelf'),side=(f:'A'|'B')=>hpr.filter(d=>shelfFeed(r,d)===f).length*HPR_SHELF_W,hA=side('A'),hB=side('B');
  const busUsable=hpr.length?(hA&&hB?Math.min(hA,hB):hA+hB)+(shelfN1-hpr.length*HPR_SHELF_N1_W):shelfN1;
  const busW=Math.round(pw.filter(x=>x.p.feed==='busbar').reduce((s,x)=>s+x.p.actualW,0)),acW=drawW-busW;
  const capacityW=shelfW+(acW>0?2*PDU_FEED_W:0),usableW=busUsable+(acW>0?PDU_FEED_W:0);
  if(!shelves&&busW>0)warnings.push('No ORv3 power shelf in this rack: the 48 V busbar is unpowered.');
  else if(busW>shelfW)warnings.push(`Busbar load ${busW} W exceeds ${shelves} power shel${shelves===1?'f':'ves'} (${shelfW} W).`);
  else if(hpr.length&&!(hA&&hB))warnings.push(`HPR power shelves on feed ${hA?'A':'B'} only (feed ${hA?'B':'A'} shelves off or missing): no A/B redundancy — losing feed ${hA?'A':'B'} drops the busbar.`);
  else if(hpr.length&&busW>busUsable)warnings.push(`Busbar load ${busW} W exceeds one feed's HPR shelves (${busUsable} W): if feed A or feed B fails, the other feed's shelves overload — not N+N at this load.`);
  else if(busW>shelfN1)warnings.push(`Busbar load ${busW} W exceeds N+1 shelf capacity (${shelfN1} W): one rectifier failure overloads the shelf.`);
  if(acW>PDU_FEED_W)warnings.push(`19-inch gear on the rack PDUs draws ${acW} W: one feed cannot carry it (${PDU_FEED_W} W).`);
  if(!bbus&&busW>0)warnings.push('No BBU shelf: an AC interruption drops the busbar immediately.');
  const holdupS=bbus&&busW>0?Math.round(bbus*BBU_SHELF_HOLDUP_KWS*1000/busW):undefined;
  return {drawW,capacityW,usableW,feeds:'busbar 48V',headroomW:usableW-drawW,overloaded:busW>shelfW||acW>2*PDU_FEED_W,...(holdupS!==undefined?{holdupS}:{}),warnings};
 }
 // Rack PDUs present (1U or 0U): feed capacity comes from their input rating; a 0U strip's side decides its feed (left A, right B).
 const pdus=board.devices.filter(d=>d.rack===rackId&&isPdu(d));
 if(pdus.length){
  const cap=(f:'A'|'B')=>pdus.filter(p=>pduFeed(p)===f).reduce((t,p)=>t+(PDU_MODELS[p.modelKey!]?.inputW??0),0),A=cap('A'),Bc=cap('B');
  const load=(f:'A'|'B')=>pdus.filter(p=>pduFeed(p)===f).reduce((t,p)=>t+(pduSummary(board,p)?.watts??0),0),la=load('A'),lb=load('B');
  if(!Bc)warnings.push('Only feed A PDUs in this rack: no A/B redundancy — add a feed B PDU (0U on the right side).');
  if(!A)warnings.push('Only feed B PDUs in this rack: no A/B redundancy — add a feed A PDU (0U on the left side).');
  // 80 % rule (NEC 210.20 / UL listing practice): continuous load ≤ 80 % of the circuit's rated capacity. PDU_MODELS.inputW
  // is that continuous limit; ratedW is the 100 % circuit capacity.
  const rated=(f:'A'|'B')=>pdus.filter(p=>pduFeed(p)===f).reduce((t,p)=>t+(PDU_MODELS[p.modelKey!]?.ratedW??0),0);
  for(const [f,l,c] of [['A',la,A],['B',lb,Bc]] as const)if(c&&l<=c&&l>c*.9)warnings.push(`Feed ${f} PDUs at ${Math.round(l/c*100)} % of their 80 % continuous limit (${l} W of ${c} W): little headroom.`);
  if(la>A&&A)warnings.push(`Feed A PDUs carry ${la} W, over the 80 % continuous limit (${A} W of ${rated('A')} W rated).`);if(lb>Bc&&Bc)warnings.push(`Feed B PDUs carry ${lb} W, over the 80 % continuous limit (${Bc} W of ${rated('B')} W rated).`);
  const usable=A&&Bc?Math.min(A,Bc):A+Bc;
  if(A&&Bc&&drawW>usable)warnings.push(`Rack draws ${drawW} W: one feed (${usable} W) cannot carry it if the other fails.`);
  for(const {d} of pw)if(modelMount(d.kind,d.modelKey)==='orv3')warnings.push(`${d.name} expects ORv3 busbar power, not a 19-inch PDU.`);
  return {drawW,capacityW:A+Bc,usableW:usable,feeds:'A/B',headroomW:usable-drawW,overloaded:drawW>A+Bc,feedLoad:{A:{watts:la,capacityW:A},B:{watts:lb,capacityW:Bc}},warnings};
 }
 const capacityW=2*PDU_FEED_W,usableW=PDU_FEED_W;
 if(drawW>usableW&&drawW<=capacityW)warnings.push(`Rack draws ${drawW} W: A/B is not redundant — one feed (${PDU_FEED_W} W, 80 % of a 208 V 30 A circuit) cannot carry the load if the other fails.`);
 if(drawW>capacityW)warnings.push(`Rack draws ${drawW} W, more than both PDU feeds (${capacityW} W): breakers trip.`);
 for(const {d} of pw)if(modelMount(d.kind,d.modelKey)==='orv3')warnings.push(`${d.name} expects ORv3 busbar power, not a 19-inch PDU.`);
 return {drawW,capacityW,usableW,feeds:'A/B',headroomW:usableW-drawW,overloaded:drawW>capacityW,warnings};
}

export type Airflow='front-to-back'|'back-to-front';
/** Default airflow: everything in this lab ships port-side/front intake (front-to-back) unless overridden on the device. */
export const deviceAirflow=(d:Pick<Device,'airflow'|'kind'>):Airflow|'none'=>d.kind==='ap'||d.kind==='phone'||d.kind==='workstation'||d.kind==='patch'?'none':d.airflow??'front-to-back';
export const BTU_PER_W=3.412;
export type RackThermal={heatW:number;heatBtu:number;inletC:number;exhaustC:number;warnings:string[]};
/** Cold-aisle supply 24 °C (ASHRAE recommended 18–27 °C); recirculation from reversed airflow or open U raises inlet. */
export function rackThermal(board:Board,rackId:string,o:{traffic?:number;supplyC?:number}={}):RackThermal{
 const r=board.racks.find(x=>x.id===rackId),devs=board.devices.filter(d=>d.rack===rackId&&deviceUnits(d)>0),warnings:string[]=[];
 const heatW=Math.round(devs.reduce((s,d)=>s+devicePower(d,o).actualW,0));
 let inletC=o.supplyC??24;
 for(const d of devs){const bad=fanBays(d).filter(f=>!f.ok).length;if(bad&&devicePower(d,o).actualW>0){warnings.push(`${d.name} has ${bad} failed or missing fan tray${bad>1?'s':''}: its exhaust runs hotter and it reports amber.`);inletC+=.5*bad;}}
 for(const d of devs)if(deviceAirflow(d)==='back-to-front'&&devicePower(d,o).actualW>0){warnings.push(`${d.name} exhausts into the cold aisle — reverse-airflow mismatch (set front-to-back or turn the device).`);inletC+=1.5;}
 for(const d of devs)for(const w of airflowProblems(d))if(!warnings.includes(w))warnings.push(w);
 const used=devs.reduce((s,d)=>s+deviceUnits(d),0),open=(r?.units??0)-used;
 if(r&&r.blanking===false&&open>0&&heatW>0){warnings.push(`${open} open U without blanking panels: hot exhaust recirculates to the front.`);inletC+=Math.min(3,open*.15);}
 inletC=Math.round(inletC*10)/10;
 const exhaustC=Math.round((inletC+(heatW?10+Math.min(10,heatW/2000):0))*10)/10;
 if(inletC>27)warnings.push(`Inlet ${inletC} °C is above the ASHRAE recommended 27 °C.`);
 if(r&&usesOrv3AdapterAny(board,r))warnings.push('19-inch gear in an ORv3 rack: confirm its airflow matches the rack (front-to-back).');
 return {heatW,heatBtu:Math.round(heatW*BTU_PER_W),inletC,exhaustC,warnings};
}
const usesOrv3AdapterAny=(b:Board,r:Rack)=>b.devices.some(d=>d.rack===r.id&&usesOrv3Adapter(d,r)&&deviceAirflow(d)==='back-to-front');

/** Liquid loop for a rack of direct-to-chip cooled gear: flow, supply/return temperature and heat split.
    ΔT = P / (ṁ · cp), water/PG25 cp ≈ 4.0 kJ/kg·K (approx); supply defaults to 35 °C (ASHRAE W32–W40 class). */
export function rackLiquid(board:Board,rackId:string,o:{supplyC?:number;traffic?:number}={}):{liquidKW:number;airKW:number;flowLpm:number;supplyC:number;returnC:number;trays:number;warnings:string[]}{
 const devs=board.devices.filter(d=>d.rack===rackId&&d.modelKey&&LIQUID_SPEC[d.modelKey]);
 const supplyC=o.supplyC??35,warnings:string[]=[];let liquidW=0,airW=0,flow=0;
 for(const d of devs){const w=devicePower(d,o).actualW,frac=d.modelKey==='gb300-compute-tray'?.85:.8;liquidW+=w*frac;airW+=w*(1-frac);if(d.power)flow+=LIQUID_SPEC[d.modelKey!].flowLpm;}
 const dT=flow>0?liquidW/1000/(flow/60*1.03*4.0):0,returnC=Math.round((supplyC+dT)*10)/10;
 if(returnC>65)warnings.push(`Coolant return ${returnC} °C is above a typical 65 °C limit: raise flow or lower supply temperature.`);
 if(supplyC>45)warnings.push(`Supply ${supplyC} °C is above the ASHRAE W45 class.`);
 return {liquidKW:Math.round(liquidW/100)/10,airKW:Math.round(airW/100)/10,flowLpm:Math.round(flow),supplyC,returnC,trays:devs.length,warnings};
}

const isShelf=(d:Pick<Device,'modelKey'>)=>d.modelKey==='orv3-power-shelf'||d.modelKey==='gb300-power-shelf';
/** Titanium-class rectifier efficiency vs load (approx): 94 % at 10 %, 96 % at 20 %, 97.5 % at 50 %, 97 % at 100 %. */
export function rectifierEfficiency(loadFrac:number):number{const pts:[number,number][]=[[0,.9],[.1,.94],[.2,.96],[.5,.975],[1,.97]];const x=Math.max(0,Math.min(1,loadFrac));for(let i=1;i<pts.length;i++)if(x<=pts[i][0]){const [x0,y0]=pts[i-1],[x1,y1]=pts[i];return y0+(y1-y0)*(x-x0)/(x1-x0);}return .97;}
/** A power shelf's share of its rack's busbar load: shelves share the load equally (active current sharing). */
export function shelfLoad(board:Board,d:Device,o:{traffic?:number}={}):ShelfLoad|undefined{
 if(!isShelf(d)||!d.rack)return;
 const devs=board.devices.filter(x=>x.rack===d.rack&&deviceUnits(x)>0),shelves=devs.filter(x=>isShelf(x)&&x.power&&deviceOnline(x));
 if(!d.power||!shelves.some(x=>x.id===d.id))return {outputW:0,inputW:0,lossW:0,efficiencyPct:0,loadPct:0,sharePct:0,shelves:shelves.length,capacityW:d.modelKey==='gb300-power-shelf'?HPR_SHELF_W:ORV3_SHELF_W};
 const bus=devs.reduce((t,x)=>{const p=powerProfile(x);return p.feed==='busbar'?t+devicePower(x,o).actualW:t;},0);
 const cap=d.modelKey==='gb300-power-shelf'?HPR_SHELF_W:ORV3_SHELF_W,outputW=Math.round(bus/shelves.length),eff=rectifierEfficiency(outputW/cap),inputW=Math.round(outputW/eff);
 return {outputW,inputW,lossW:inputW-outputW,efficiencyPct:Math.round(eff*1000)/10,loadPct:Math.round(outputW/cap*1000)/10,sharePct:Math.round(1000/shelves.length)/10,shelves:shelves.length,capacityW:cap};
}

/* ───────── rack stability: heaviest gear lowest (APC / Dell / HPE rack installation guides) ───────── */
/** Heavy gear (≥ 25 kg: chassis, GPU/storage servers) above something at most half its mass is worth a warning;
    ordinary 1–2U switches and routers of similar weight are not. */
const topHeavy=(upperKg:number,lowerKg:number)=>upperKg>=25&&upperKg>=2*lowerKg;
/** Mass of a device (kg) from specs/physical.ts; undefined when unknown. */
export function deviceKg(d:Pick<Device,'modelKey'|'reference'>):number|undefined{const p=PHYSICAL[d.modelKey??d.reference??''];return p?.loaded??p?.kg;}
/** Pairs where heavier gear sits above lighter gear in a rack (top-heavy loading risks tipping when a rail slides out). */
export function rackStabilityWarnings(board:Board,rackId:string):string[]{
 // ORv3 racks centre their power shelves / BBUs on the busbar by design; rack PDUs and power gear are excluded.
 const rk=board.racks.find(r=>r.id===rackId);if(rackStandard(rk)==='orv3')return [];
 const devs=board.devices.filter(d=>d.rack===rackId&&deviceUnits(d)>0&&d.kind!=='power'&&d.kind!=='patch').map(d=>({d,kg:deviceKg(d)})).filter((x):x is {d:Device;kg:number}=>x.kg!==undefined).sort((a,b)=>a.d.unit-b.d.unit);
 const out:string[]=[];
 for(let i=0;i<devs.length;i++)for(let j=0;j<i;j++){const hi=devs[i],lo=devs[j];if(topHeavy(hi.kg,lo.kg)){out.push(`${hi.d.name} (${hi.kg} kg, U${hi.d.unit}) is mounted above lighter ${lo.d.name} (${lo.kg} kg, U${lo.d.unit}): load the heaviest gear at the bottom so the rack stays stable.`);break;}}
 return out;
}
/** Stability advice for mounting `d` at `unit` (non-blocking; '' when fine). */
export function mountWarning(board:Board,d:Device,rack:string,unit:number):string{
 if(!rack||d.kind==='power'||d.kind==='patch'||rackStandard(board.racks.find(r=>r.id===rack))==='orv3')return '';const kg=deviceKg(d);if(kg===undefined)return '';
 const below=board.devices.filter(x=>x.id!==d.id&&x.rack===rack&&x.kind!=='power'&&x.kind!=='patch'&&deviceUnits(x)>0&&x.unit<unit).map(x=>({x,kg:deviceKg(x)})).filter(v=>v.kg!==undefined&&topHeavy(kg,v.kg!));
 if(below.length){const w=below.sort((a,b)=>a.kg!-b.kg!)[0];return `Rack stability: ${d.name} (${kg} kg) would sit above lighter ${w.x.name} (${w.kg} kg) — mount the heaviest gear lowest.`;}
 return '';
}
