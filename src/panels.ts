import {psuSpec} from './psuSpec.ts';
import {FIXED_FANS} from './hardware.ts';
import {isServicePort,servicePort} from './service.ts';
import type {Device} from './board.ts';
import {powerProfile,FIXED_PSU} from './power.ts';
import {deviceUnits} from './board.ts';

/* Front/rear panel layouts shared by the 2D map, Data Center racks, cabling connectors and 3D meshes.
   Port counts, grouping and numbering follow each model's published faceplate; proportions are
   compressed so ports stay clickable. Only jacks with a `slot` are simulated lab interfaces. */
export type JackType='rj45'|'sfp'|'qsfp'|'lc'|'mpo'|'usb'|'serial'|'blank';
export type Conn='QSFP112'|'QSFP-DD800'|'OSFP-RHS'|'QSFP+'|'PON'|'OSFP1600'|'OSFP'|'STACK'|'SFP56'|'RJ45'|'SFP'|'SFP+'|'SFP28'|'QSFP'|'QSFP28'|'QSFP56'|'QSFP-DD'|'LC'|'MPO'|'USB'|'SmartSerial'|'management';
export type Jack={/** Combo (shared-media) connector: the second face of the interface in this slot — one interface, two connectors (FortiGate 13–16). */combo?:string;/** Field-replaceable module bay this jack belongs to. */module?:string;/** Copper line rate in Gb/s when it differs from 1G (mGig 2.5/5/10). */rate?:number;x:number;y:number;w:number;h:number;type:JackType;conn:Conn;label:string;slot?:string;simulated?:boolean;/** Silkscreen legend printed by the jack when it differs from the derived one (e.g. 'WAN1', 'SFP3'). */legend?:string};
export type Extra={kind:'psu'|'module'|'vent'|'screen'|'led'|'text'|'button'|'ground';x:number;y:number;w:number;h:number;fill?:string;text?:string;/** Name of the part (not drawn on the faceplate; text is). */label?:string;/** Module handle / latch colour (airflow-coded on fans and PSUs). */handle?:string};
export type Shape='rack'|'laptop'|'tower'|'ap'|'disk'|'phone';
export type PanelSpec={/** What the opposite face carries when the ports are not on the front (UniFi gateways, FPR-1140, Cradlepoint E3000). LEDs left to right carry their labels. */otherFace?:{view:string;extras:Extra[];note?:string};/** server jack labels carry their OS interface name (hostNamed) */hostNamed?:boolean;w:number;h:number;u:number;shape:Shape;body:string;bezel:string;ink:string;brand:string;model:string;view:string;jacks:Jack[];extras:Extra[];note?:string;legend?:string[];poe?:boolean;/** Hot-swap fan trays drawn at the rear (defaults per kind). */fans?:number;/** Jacks already resized to real aperture proportions (trueScaleJacks). */trueScale?:boolean;/** rearJacks/rearExtras describe the COMPLETE rear face (vendor rear layout), not just extra ports. */rearFull?:boolean;/** Note shown for the rear face when rearFull. */rearNote?:string;/** Front-I/O gear: data or stack ports on the REAR face (rear-face coordinates; carry slots). */rearJacks?:Jack[];/** Extra rear-face drawing (coolant QDs, NVLink spine) for front-I/O gear. */rearExtras?:Extra[];/** Rack the gear is built for: 19-inch EIA (default) or 21-inch Open Rack V3. */rackStandard?:RackStandard};
export type RackStandard='eia19'|'orv3';
type D=Pick<Device,'kind'|'reference'|'modelKey'>;

export const RACK_FACE_W=340, U_H=44;
/* Open Rack V3: 21-inch (537 mm) equipment bay and 48 mm OpenU, against the 19-inch face (482.6 mm)
   and 44.45 mm EIA RU that RACK_FACE_W/U_H represent. */
export const ORV3_FACE_W=Math.round(RACK_FACE_W*537/482.6), ORV3_U_H=Math.round(U_H*48/44.45*10)/10;
/** 2D face width of a rack bay: 340 for 19-inch EIA, 378 for the 21-inch ORv3 bay. */
export const rackFaceW=(standard:RackStandard='eia19')=>standard==='orv3'?ORV3_FACE_W:RACK_FACE_W;
/** 2D height of one rack unit: 44 per EIA RU, 47.5 per 48 mm OpenU. */
export const rackUnitH=(standard:RackStandard='eia19')=>standard==='orv3'?ORV3_U_H:U_H;

const REF={
 'nexus-93180yc-fx3':{brand:'Cisco',model:'Nexus N9K-C93180YC-FX3',qsfp:6,body:'#2d3338',light:false},
 'qfx5120-48y':{brand:'Juniper',model:'QFX5120-48Y',qsfp:8,body:'#2a2d30',light:false},
 'cx-8325-jl625a':{brand:'HPE Aruba',model:'CX 8325-48Y8C',qsfp:8,body:'#d7dbd8',light:true},
} as const;

/** Two-row port field, odd numbers on top (Cisco/Aruba) or even-from-zero on top (Juniper). */
function field(count:number,o:{x0:number;y0:number;pitch:number;rowGap:number;block:number;blockGap:number;w:number;h:number;type:JackType;conn:Conn;name:(n:number)=>string;slot:(n:number)=>string|undefined}){
 const out:Jack[]=[];
 for(let n=1;n<=count;n++){
  const col=Math.floor((n-1)/2),row=(n-1)%2;
  out.push({x:o.x0+col*o.pitch+Math.floor(col/o.block)*o.blockGap,y:o.y0+row*o.rowGap,w:o.w,h:o.h,type:o.type,conn:o.conn,label:o.name(n),slot:o.slot(n)});
 }
 return out;
}
function cages(count:number,o:{x0:number;y0:number;pitch:number;rowGap:number;w:number;h:number;type:JackType;conn:Conn;name:(i:number)=>string;slot:(i:number)=>string|undefined}){
 return Array.from({length:count},(_,k):Jack=>{const i=k+1,col=Math.floor(k/2),row=k%2;return {x:o.x0+col*o.pitch,y:o.y0+row*o.rowGap,w:o.w,h:o.h,type:o.type,conn:o.conn,label:o.name(i),slot:o.slot(i)};});
}
const leds=(x:number,n=2):Extra[]=>Array.from({length:n},(_,i)=>({kind:'led',x,y:-8+i*6,w:3,h:3,fill:i===2?'#e0b23a':'#3fd27c'}));
/** Blue beacon/locator LED under a three-LED column. */
const beaconLed=(x:number):Extra=>({kind:'led',x,y:10,w:3,h:3,fill:'#3b82f6',label:'BEACON'});
/** Catalyst 9200 mode LEDs (HIG): SYST, STAT, SPD in the first column, STCK and PoE beside them (MODE selects which the port LEDs show). */
const C9200_MODE_LEDS:Extra[]=[{kind:'led',x:-158,y:-10,w:3,h:3,fill:'#3fd27c',label:'SYST'},{kind:'led',x:-158,y:-4,w:3,h:3,fill:'#3fd27c',label:'STAT'},{kind:'led',x:-158,y:2,w:3,h:3,fill:'#3a3f43',label:'SPD'},{kind:'led',x:-153,y:-10,w:3,h:3,fill:'#3a3f43',label:'STCK'},{kind:'led',x:-153,y:-4,w:3,h:3,fill:'#3a3f43',label:'PoE'}];
const cu4=(n:number)=>n<=4?`Cu${n}`:undefined;
const fo2=(i:number)=>i<=2?`Fo${i}`:undefined;
const rack=(p:Omit<PanelSpec,'w'|'shape'|'h'>&{h?:number}):PanelSpec=>({w:RACK_FACE_W,shape:'rack',h:p.h??p.u*U_H,...p});

/** Model-specific panels added in v15; older saves keep their established port names. */
export const PANEL_MODELS=new Set(['f5-r2800','cisco-sns-3615','cradlepoint-e3000','mikrotik-ccr2004-16g-2s','pdu-0u-ap8868','pdu-1u-c13c19','pdu-1u-nema','opengear-cm8148','zpe-nodegrid-t48r','ciena-8112','ciena-3803-mtl','pon-splitter-1x32','ciena-rls','ciena-waveserver-5','wedge400c','arista-7060dx4-32','minipack3','arista-7388x5','arista-7808r3','qfx10002-72q','mx304','srx1500','asr9902','asr9001','c9800-40','c9500-32c','arista-720xp-48txh','arista-7010tx-48','arista-7050sx3-48yc8','arista-7304x3','ptx10008','cisco-8808','polatis-7000n','fap-ose-4u','arista-7060x6-64pe','arista-7050dx4-32s','arista-7050cx4-24d8','arista-7280cr3a-32d4','arista-7804r4','arista-720xp-48zc2','arista-722xpm-48zy8','arista-710p-16p','nexus-9508','udm-pro-max','ucg-ultra','ucg-max','udr7','ux7','usw-pro-max-24-poe','usw-pro-max-48-poe','usw-enterprise-24-poe','usw-pro-aggregation','usw-flex-25g-8-poe','usw-flex-2.5g-8-poe','usw-lite-8-poe','usw-lite-16-poe','u7-pro','u7-pro-max','u7-pro-wall','u7-outdoor','unvr','unvr-pro','g5-bullet','g5-dome','gb300-compute-tray','gb300-nvswitch-tray','gb300-power-shelf','sn5600','q3400','cat6a-24-stp','cat6-48-utp','fhd-1u-4cas','mpo-2u-adapter','hcm-1u','hcm-2u','c9200-48p','ex4400-48p','mx68','ms120-48lp','c9407r','archer-ax55','nokia-g-010g-p','udm-pro','usw-pro-24-poe','u6-pro','c9300x-48hx','cx6100-48g','ex2300-48p','fs-148f-poe','fap-231f','arista-7050cx3-32s','arista-7280sr3-48yc8','nexus-9336c-fx2','wedge100s-32x','wedge400','minipack','minipack2','backpack','arista-7368x4','yosemite-v3','tioga-pass','grand-teton','bryce-canyon','orv3-power-shelf','orv3-bbu-shelf','c9200l-24p-4x','c9500-48y4c','ex4300-48p','cx6300m-48p','mx204','pa-3220','fortigate-100f','r660','dl380-g11','optiplex-7010t','cw9166i','ap-635','cp-8841']);
export const defaultPanelModel=(d:D)=>d.modelKey??(d.kind==='ap'?'cw9166i':d.kind==='phone'?'cp-8841':d.kind==='power'?'orv3-power-shelf':undefined);
export const usesPanelPorts=(d:D)=>{const m=defaultPanelModel(d);return Boolean(m&&PANEL_MODELS.has(m));};

/** Status-LED legends, one label per front LED in panel order (illustrative of each vendor's style). */
const LEGEND:Record<string,string[]>={
 'arista-7060x6-64pe':['STATUS','FAN','PSU1','PSU2'],'arista-7050dx4-32s':['STATUS','FAN','PSU1','PSU2'],'arista-7050cx4-24d8':['STATUS','FAN','PSU1','PSU2'],'arista-7280cr3a-32d4':['STATUS','FAN','PSU1','PSU2'],'arista-720xp-48zc2':['STATUS','FAN','PSU'],'arista-722xpm-48zy8':['STATUS','FAN','PSU'],'arista-710p-16p':['STATUS','POE','LOCATOR'],'nexus-9508':['STS','FAN','PSU'],'arista-7804r4':['STATUS','FAN','PSU'],
 'c9200-48p':['SYST','STAT','SPD','STCK','PoE','BEACON'],'ex4400-48p':['ALM','SYS','MST'],'c9407r':['SYS','FAN','PSU'],
 'archer-ax55':['PWR','INTERNET','WIFI'],'c9300x-48hx':['UID','SYST','ACTV','STCK','SPED','PoE'],'cx6100-48g':['HEALTH','LOCATOR'],'ex2300-48p':['ALM','SYS','MST'],'fs-148f-poe':['STATUS','PWR'],
 'arista-7050cx3-32s':['STATUS','FAN','PSU1','PSU2'],'arista-7280sr3-48yc8':['STATUS','FAN','PSU1','PSU2'],'nexus-9336c-fx2':['STS','ENV','BCN'],
 'nexus-93180yc-fx3':['BCN','STS','ENV'],'qfx5120-48y':['ALM','SYS'],'cx-8325-jl625a':['HLTH','LOC'],
 'c9300-48p':['UID','SYST','ACTV','STCK','SPED','PoE'],'c9200l-24p-4x':['SYST','STAT','SPD','STCK','PoE','BEACON'],'c9500-48y4c':['SYST','BCN'],'ex4300-48p':['ALM','SYS'],'cx6300m-48p':['HLTH','LOC'],
 'mx204':['ALM','SYS'],
 'wedge100s-32x':['SYS','FAN','PSU1','PSU2'],'wedge400':['SYS','FAN','PSU1','PSU2'],'minipack':['SYS','FAN','PSU','SCM'],'minipack2':['SYS','FAN','PSU','SCM'],'backpack':['SYS','FAN','PSU','FC'],'arista-7368x4':['STATUS','FAN','PSU1','PSU2'],
 'yosemite-v3':['PWR','ID'],'tioga-pass':['PWR','ID'],'grand-teton':['PWR','GPU','NIC'],'bryce-canyon':['PWR','HDD'],'orv3-power-shelf':['AC','DC','ALM'],'gb300-power-shelf':['AC','DC','ALM'],'orv3-bbu-shelf':['CHG','BKP','ALM'],'c8300-2n2s-4t2x':['SYS'],'fpr-1140':['PWR','STATUS','ACTIVE','SSD'],'pa-3220':['PWR','STS','HA','TMP','ALM','FANS','PWR1','PWR2'],'fortigate-100f':['PWR','STATUS','HA'],
 /* v43: access points carry one status LED (CW9166 multi-colour, Aruba SYS, UniFi light ring); phones a lit line key */
 'cw9166i':['STATUS'],'ap-635':['STATUS'],'fap-231f':['STATUS'],'u6-pro':['STATUS'],'u7-pro':['STATUS'],'u7-pro-max':['STATUS'],'u7-pro-wall':['STATUS'],'u7-outdoor':['STATUS'],'cp-8841':['LINE1'],
};
/** Default status-LED legend per vendor family (used when a model has no explicit LEGEND entry). */
export function ledLegend(brand:string,model:string,kind:string):string[]{
 const b=`${brand} ${model}`.toLowerCase();
 if(/nexus/.test(b))return ['STS','ENV','BCN'];
 if(/juniper|qfx|ex4|mx2/.test(b))return ['ALM','SYS','MST'];
 if(/aruba|hpe cx|cx /.test(b))return ['HEALTH','FAN','LOCATOR'];
 if(/catalyst|c9/.test(b))return ['SYST','STAT','SPD','PoE'];
 if(kind==='firewall'||/fortigate|palo|firepower|pa-/.test(b))return ['PWR','STATUS','HA'];
 if(kind==='server'||/poweredge|proliant|dell|hpe/.test(b))return ['PWR','STATUS','ID'];
 if(kind==='router')return ['PWR','STAT','SYS'];
 return ['PWR','STATUS'];
}
const POE_MODELS=new Set(['arista-720xp-48zc2','arista-720xp-48txh','arista-722xpm-48zy8','arista-710p-16p','usw-pro-max-24-poe','usw-pro-max-48-poe','usw-enterprise-24-poe','usw-flex-25g-8-poe','usw-flex-2.5g-8-poe','usw-lite-8-poe','usw-lite-16-poe','c9200-48p','ex4400-48p','ms120-48lp','usw-pro-24-poe','c9300x-48hx','cx6100-48g','ex2300-48p','fs-148f-poe','c9300-48p','c9200l-24p-4x','ex4300-48p','cx6300m-48p']);
const specCache=new Map<string,PanelSpec>();
export type PanelSide='front'|'rear';
/** Which physical face a spec draws ('Rear I/O' servers draw their rear by default). */
export const panelFace=(spec:Pick<PanelSpec,'view'>):PanelSide=>/^rear/i.test(spec.view)?'rear':'front';
/** Face layout of a model. Default (no side) is the face this lab has always drawn (the I/O face); pass
    `{side:'front'|'rear'}` for a specific face — the other face shows PSUs/fans/inlets or drive bays. */
export function panelSpec(d:D,o?:{side?:PanelSide}):PanelSpec{
 const primary=primarySpec(d);
 if(!o?.side||o.side===panelFace(primary))return primary;
 const k=`${d.kind}|${d.reference??''}|${defaultPanelModel(d)??''}|${o.side}|${(d as {airflow?:string}).airflow??''}|${modSig(d)}`;
 let hit=faceCache.get(k);if(!hit){hit=otherFace(d,primary,o.side);if(hit.shape==='rack'){const own=new Set(primary.rearJacks??[]);hit={...hit,jacks:hit.jacks.some(j=>!own.has(j))?trueScaleJacks(hit.jacks,hit.w,hit.h).map((j,i)=>own.has(hit!.jacks[i])?hit!.jacks[i]:j):hit.jacks};}faceCache.set(k,hit);}
 return hit;
}
const faceCache=new Map<string,PanelSpec>();
function otherFace(d:D,s:PanelSpec,side:PanelSide):PanelSpec{
 const base={...s,view:side==='rear'?'Rear':'Front',jacks:[] as Jack[],extras:[] as Extra[],legend:undefined,poe:false};
 // Vendor-exact rear layouts (rearFull): the model lists every rear part itself.
 if(side==='rear'&&s.rearFull)return {...base,view:'Rear',jacks:[...(s.rearJacks??[])],extras:[...(s.rearExtras??[])],legend:s.rearExtras?.filter(e=>e.kind==='led').map(e=>e.label??'LED'),note:s.rearNote??'Rear panel.'};
 if(s.shape!=='rack')return {...base,extras:[{kind:'text',x:-s.w/4,y:-6,w:s.w/2,h:12,text:side==='rear'?'Rear · no ports':'Front · no ports'}],note:'This face has no network ports.'};
 if(s.otherFace)return {...base,view:s.otherFace.view,extras:[...s.otherFace.extras],legend:s.otherFace.extras.filter(e=>e.kind==='led').map(e=>e.label??'LED'),note:s.otherFace.note??'This face has no network ports.'};
 // Passive panels and cable managers: the rear is cable termination (keystone backs / cassette MPO ports), never service jacks.
 if(d.kind==='patch'){
  const ex:Extra[]=[{kind:'module',x:-s.w/2+14,y:-Math.min(s.h/2-4,16),w:s.w-44,h:Math.min(s.h-8,32),fill:'#24282c',text:s.jacks.some(j=>j.type==='lc')?'Cassette rear · MPO-12 trunk ports':s.jacks.length?'Keystone backs · rear cable-support bar':'Cable manager · rear fingers'},{kind:'ground',x:s.w/2-20,y:-4,w:7,h:7,fill:'#b87333',text:'⏚'}];
  return {...base,view:'Rear · cable termination',extras:ex,note:'Rear of a passive panel: horizontal cable terminates on the keystone backs (punch-down IDC, T568A/B colour code) or the cassette MPO ports. No power, no service ports.'};
 }
 const W=s.w,H=s.h,ear=s.rackStandard==='orv3'?4:12,prof=powerProfile(d),flow=((d as {airflow?:string}).airflow??'front-to-back'),hand=handleHex(d,flow);
 if(side==='front'){
  if(d.kind==='server'&&(d.modelKey??'r760')==='r760')return r760Front(base,W,H,ear);
  // Rear-I/O servers: drive bays behind a bezel, control panels at the ears.
  const cols=s.u>1?8:10,rows=s.u>1?2:1,bw=(W-2*ear-30)/cols,bh=(H-14)/rows,extras:Extra[]=[]; // bottom 10 units stay clear for the model label
  for(let r=0;r<rows;r++)for(let i=0;i<cols;i++)extras.push({kind:'module',x:-W/2+ear+15+i*bw,y:-H/2+4+r*bh,w:bw-1.5,h:bh-1.5,fill:'#1a1d20',text:`${r*cols+i}`});
  // Control-panel ears (Dell PowerEdge / HPE ProLiant front): left ear = system health + system ID; right ear = power
  // button, USB and the iDRAC Direct (Dell, micro-USB) / iLO service port (HPE).
  const hpe=/hpe/i.test(s.brand),eL=-W/2+2,eR=W/2-ear+1;
  extras.push({kind:'led',x:eL+3,y:-H/2+6,w:3,h:3,fill:'#5c97db',label:'System health / ID'},{kind:'button',x:eL+3,y:-H/2+12,w:5,h:4,fill:'#c9d1d6',label:'System ID button'},{kind:'led',x:eL+3,y:-H/2+19,w:3,h:3,fill:'#3fd27c',label:'Drive / temperature / electrical status'});
  extras.push({kind:'button',x:eR+2,y:-H/2+5,w:6,h:6,fill:'#c9d1d6',label:'Power button (LED ring)'});
  const fj:Jack[]=[{x:eR+2,y:-H/2+14,w:6,h:3,type:'usb',conn:'USB',label:'Front USB 2.0'},{x:eR+2,y:-H/2+20,w:5,h:3,type:'usb',conn:'USB',label:hpe?'iLO service port (USB)':'iDRAC Direct (micro-USB)'}];
  return {...base,view:'Front · drive bays',jacks:fj,extras,legend:['ID','PWR'],note:`Front: hot-swap drive bays behind the bezel (example population); left ear: system health/ID; right ear: power button, USB and ${hpe?'the iLO service port':'iDRAC Direct'}. Network ports are on the rear I/O face.`};
 }
 // UniFi rack gear (UDM, USW, UNVR): no console or OOB port on the chassis — the rear carries only the AC inlet,
 // the DC backup input for UniFi Power Backup / USP-RPS, and fan vents (Ubiquiti manuals and tech specs).
 if(s.brand==='Ubiquiti'&&s.u>0){
  // DC input per model, from each model's UI tech specs / user guide ("Power method").
  const DC_IN:Record<string,string>={'usw-pro-24-poe':'USP-RPS DC input (52 V / 11.5 V)','usw-pro-max-24-poe':'USP-RPS DC input','usw-pro-max-48-poe':'USP-RPS DC input','usw-enterprise-24-poe':'USP-RPS DC input',
   'usw-pro-aggregation':'USP-RPS DC input','unvr':'USP-RPS DC input','unvr-pro':'USP-RPS DC input (11.5 V)','udm-pro':'USP-RPS DC input','udm-pro-max':'USP-RPS DC input (11.5 V)'};
  const dcLabel=DC_IN[d.modelKey??''],dcIn=Boolean(dcLabel);
  const jk:Jack[]=[{x:W/2-ear-30,y:-5,w:12,h:9,type:'blank',conn:'management',label:'AC power inlet (IEC C14, 100–240 V)'},...(dcIn?[{x:W/2-ear-56,y:-4,w:14,h:7,type:'blank' as const,conn:'management' as const,label:dcLabel}]:[])];
  const ex:Extra[]=[{kind:'vent',x:-W/2+ear+10,y:-H/2+5,w:W*.42,h:H-10},...(prof.psuCount>0?[{kind:'psu' as const,x:W/2-ear-34,y:-H/2+4,w:30,h:H-8,fill:'#d5dbde',text:'',label:'Internal PSU (fixed, not field-replaceable)'}]:[])];
  return {...base,view:'Rear · power',jacks:jk,extras:ex,legend:[],note:`Rear: AC inlet${dcIn?` and ${dcLabel}`:''}; no console or OOB management port — UniFi gear is managed by the UniFi Network application (console access only via an internal header).`};
 }
 const extras:Extra[]=[],jacks:Jack[]=[];
 // Central service strip: console / management / USB the front face does not already carry, plus the ground lug.
 const hasFront=(re:RegExp)=>[...s.jacks,...(s.rearJacks??[])].some(j=>re.test(j.label)); // front or the model's own rear jacks
 const sy=-Math.min(H/2-3,15);
 const deskUnit=s.u===0,CONSUMER_REAR=new Set(['g5-bullet','nokia-g-010g-p','ciena-3803-mtl','ucg-max','usw-flex-25g-8-poe','usw-flex-2.5g-8-poe','usw-lite-8-poe','usw-lite-16-poe']);
 const noSvc=noRearSvc(d);
 // Only rack-mount network and server gear gets the generic service strip; cameras, ONTs, desktop/consumer gear and power
 // shelves list their own rear parts (no phantom USB/console/ground).
 const svcOk=s.shape==='rack'&&!deskUnit&&!noSvc&&['switch','router','firewall','server'].includes(d.kind)&&!CONSUMER_REAR.has(d.modelKey??'');
 // spaced 16 apart so the CON / MGMT legends never print on top of each other (QA40b)
 if(svcOk&&!hasFront(/console|debug|vga/i))jacks.push({x:-24,y:sy,w:10,h:8,type:'rj45',conn:'management',label:'Console · RS-232 (RJ-45)'});
 if(svcOk&&!hasFront(/mgmt|management|em0|eth0|ma1|\bmgt\b|fxp0|idrac|ilo|bmc/i)&&!(s.rearJacks??[]).some(j=>j.slot==='Mgmt0')&&d.kind!=='power')jacks.push({x:-8,y:sy,w:10,h:8,type:'rj45',conn:'management',label:`${['switch','router','firewall'].includes(d.kind)?mgmtCliName(d,s.brand):'Mgmt0'} · OOB management (RJ-45)`});
 if(svcOk&&![...s.jacks,...(s.rearJacks??[])].some(j=>j.type==='usb'))jacks.push({x:8,y:sy+1.5,w:8,h:5,type:'usb',conn:'USB',label:'USB · image / config / console'});
 if(svcOk)extras.push({kind:'ground',x:-18,y:Math.min(H/2-10,sy+11),w:7,h:7,fill:'#b87333',text:'⏚'});
 // keep the strip clear of the model's own rear ports / modules (e.g. EX4300 QSFP+ VC ports)
 {const own=[...(s.rearJacks??[]),...(s.rearExtras??[])],hit=(a:{x:number;y:number;w:number;h:number})=>own.some(o=>a.x<o.x+o.w+1&&a.x+a.w>o.x-1&&a.y<o.y+o.h+1&&a.y+a.h>o.y-1);
  const placed:{x:number;y:number;w:number;h:number}[]=[];for(const j of [...jacks,...extras.filter(e=>e.kind==='ground')]){let g=0;while((hit(j)||placed.some(o=>j.x<o.x+o.w+1&&j.x+j.w>o.x-1&&j.y<o.y+o.h+1&&j.y+j.h>o.y-1))&&g++<30)j.x-=6;placed.push(j);}}
 jacks.push(...(s.rearJacks??[]));extras.push(...(s.rearExtras??[]));
 if(d.modelKey==='pdu-0u-ap8868')return {...base,view:'Rear · mounting',jacks:[{x:-6,y:-296,w:12,h:9,type:'blank',conn:'management',label:'Power input cord (CS8365 3-phase 208 V 50 A, 1.83 m, exits at the top)'}],extras:[{kind:'module',x:-10,y:-250,w:20,h:10,fill:'#2a2f34',text:'',label:'Tool-less mounting button (upper)'},{kind:'module',x:-10,y:240,w:20,h:10,fill:'#2a2f34',text:'',label:'Tool-less mounting button (lower)'},{kind:'ground',x:-4,y:280,w:7,h:7,fill:'#b87333',text:'⏚'}],note:'Back of a ZeroU PDU: two tool-less mounting buttons that lock into the rack side channel; input cord leaves at the top.'};
 if(d.kind==='power'&&/^pdu-/.test(d.modelKey??'')){
  // Rack PDU: the rear is a blank chassis with the hardwired input cord and the mounting buttons.
  return {...base,view:'Rear · input cord',jacks:[{x:-W/2+ear+4,y:-4,w:12,h:9,type:'blank',conn:'management',label:'Power input cord (hardwired, to the facility receptacle)'}],extras:[{kind:'ground',x:W/2-30,y:-4,w:7,h:7,fill:'#b87333',text:'⏚'},{kind:'module',x:-60,y:-6,w:120,h:12,fill:'#2a2f34',text:'',label:'Tool-less mounting buttons'}],note:'Rear of a rack PDU: hardwired input cord and mounting buttons; outlets face the equipment on the front.'};
 }
 if(d.kind==='power'){
  extras.push({kind:'module',x:22,y:-Math.min(H/2-3,18),w:60,h:Math.min(H-6,36),fill:'#b87333',text:'48 V busbar clip'});
  // A BBU shelf charges from and discharges onto the 48 V busbar: no AC input. Power shelves take 3-phase AC.
  if(/bbu/.test(d.modelKey??''))return {...base,view:'Rear · busbar',jacks:[],extras:[...extras,{kind:'ground',x:-W/2+ear+6,y:-4,w:7,h:7,fill:'#b87333',text:'⏚'}],note:'Rear: the clip that charges from and discharges onto the rack\'s 48 V busbar (no AC input).'};
  extras.push({kind:'ground',x:-W/2+ear+20,y:-4,w:7,h:7,fill:'#b87333',text:'⏚'});
  jacks.push({x:-W/2+ear+4,y:-4,w:9,h:8,type:'blank',conn:'management',label:'AC input · 3-phase inlet'});
  return {...base,view:'Rear · busbar & AC input',jacks,extras,note:'Rear: AC input and the clip that drives the rack\'s 48 V busbar.'};
 }
 if(prof.feed==='busbar'){
  extras.push({kind:'module',x:-22,y:-Math.min(H/2-3,20),w:44,h:Math.min(H-6,40),fill:'#b87333',text:'48 V busbar clip'});
 }else{
  // Gear whose PSUs are on the front face (modular chassis) has none at the rear.
  if(FIXED_PSU.has(d.modelKey??(d.kind==='firewall'?'fpr-1140':''))){jacks.push({x:W/2-ear-20,y:-4,w:9,h:8,type:'blank',conn:'management',label:`AC power inlet · internal fixed ${prof.psuW} W PSU (C14)`});}
  // PSU side per vendor (Arista fixed switches: PSUs on the left of the rear, fans on the right); inlet type from the PSU spec.
  const lay=rearPsuLayout(d,s),left=lay==='left',inl=/C20/.test(psuSpec(d)?.connector??'')?'C20':/C16/.test(psuSpec(d)?.connector??'')?'C16':prof.psuW>=2000?'C20':'C14';
  const n=s.extras.some(e=>e.kind==='psu')||FIXED_PSU.has(d.modelKey??(d.kind==='firewall'?'fpr-1140':''))?0:Math.min(8,prof.psuCount),pw=Math.min(52,(W/2-ear-24)/Math.max(1,n)-4),ph=Math.min(H-8,40);
  for(let i=0;i<n;i++){
   // split layouts put one PSU at each end of the rear (7060X6: PSU1 far left; Aruba 8325: PSU2 far left, PSU1 far right)
   const sp=(lay==='split'||lay==='split-rev')&&n===2,x=sp?((lay==='split')===(i===0)?-W/2+ear+4:W/2-ear-pw-4):left?-W/2+ear+4+i*(pw+4):W/2-ear-(n-i)*(pw+4),y=-ph/2;
   const pn=/juniper/i.test(s.brand)?i:i+1; /* Juniper numbers PSU and fan slots from 0 */
   extras.push({kind:'psu',x,y,w:pw,h:ph,fill:'#8d969c',text:`PSU ${pn}`,label:`PSU ${pn} · ${psuSpec(d)?.pid??`${prof.psuW} W AC`}`,...(hand?{handle:hand}:{})});
   jacks.push({x:x+pw-12,y:-4,w:9,h:8,type:'blank',conn:'management',label:`PSU ${pn} · ${inl} AC inlet (${prof.psuW} W)`});
  }
 }
 // Fixed internal fans (no field-replaceable trays) show as grilles, not FRU modules (hardware.FIXED_FANS).
 const fixedFans=FIXED_FANS.has(d.modelKey??(d.kind==='firewall'?'fpr-1140':''));if(fixedFans&&s.fans!==0)extras.push({kind:'vent',x:-W/2+ear+4,y:-Math.min(H-8,40)/2,w:Math.min(120,W/2-ear-30),h:Math.min(H-8,40),label:'Fixed fan grille (fans not field-replaceable)'});
 const fans=fixedFans?0:s.fans??psuSpec(d)?.fanTray?.count??(d.kind==='switch'?3:d.kind==='server'||d.kind==='router'?4:2),fw=Math.min(40,(W/2-ear-28)/Math.max(1,fans)-3),fh=Math.min(H-8,40);
 const layF=rearPsuLayout(d,s),splitF=layF==='split'||layF==='split-rev',fanLeft=layF!=='left'||prof.feed==='busbar',fanX0=splitF?Math.min(52,(W/2-ear-24)/2-4)+8:0;
 // QA40: fan handle colour follows the configured airflow per vendor (Cisco Nexus burgundy = port-side intake, blue = exhaust;
 // Arista red = forward, blue = reverse); fixed-colour or label-only conventions draw a neutral handle
 for(let i=0;i<fans;i++)extras.push({kind:'module',x:fanLeft?-W/2+ear+fanX0+i*(fw+3):W/2-ear-(fans-i)*(fw+3),y:-fh/2,w:fw,h:fh,fill:'#2b3035',text:`FAN ${/juniper/i.test(s.brand)?i:i+1} ${flow==='back-to-front'?'⊗':'⊙'}`,...(hand?{handle:hand}:{})});
 // Airflow legend in the free centre strip under the ground lug (clear of the brand line at the bottom-left).
 if(s.fans!==0)extras.push({kind:'text',x:-26,y:Math.min(H/2-8,sy+19),w:50,h:7,text:flow==='back-to-front'?'⊗ AIR B→F':'⊙ AIR F→B',label:flow==='back-to-front'?'Airflow: intake at the rear (back-to-front)':'Airflow: exhaust at the rear (front-to-back)'});
 if(!extras.length)extras.push({kind:'text',x:-W/4,y:-6,w:W/2,h:12,text:jacks.length?'Rear · power input only':'Rear · no ports'});
 return {...base,view:'Rear · power & cooling',jacks,extras,note:`Rear: ${prof.feed==='busbar'?'48 V busbar connection':`${prof.psuCount} × ${prof.psuW} W PSUs`}${fans?`, ${fans} fan trays`:''}. ⊙ = air leaves toward you, ⊗ = air enters. ${prof.illustrative?'Power figures are typical, illustrative.':''}`.trim()};
}
/** PowerEdge R760 front (Dell R760 Technical Guide "Front view", 24 × 2.5-inch configuration; front ports USB 2.0, VGA and iDRAC
    Direct micro-AB USB): left control panel = status LEDs + system health / System ID button; 24 vertical 2.5-inch bays; right
    control panel = power button, USB 2.0, iDRAC Direct (micro-AB) with its status LED, VGA. */
function r760Front(base:PanelSpec,W:number,H:number,ear:number):PanelSpec{
 const extras:Extra[]=[],x0=-W/2+ear+8,bw=(W-2*ear-16)/24;
 for(let i=0;i<24;i++)extras.push({kind:'module',x:x0+i*bw,y:-H/2+4,w:bw-1.2,h:H-14,fill:'#1a1d20',text:`${i}`,label:`Drive bay ${i} (2.5-inch SAS/SATA/NVMe)`});
 const eL=-W/2+2,eR=W/2-ear+1;
 extras.push({kind:'led',x:eL+3,y:-H/2+38,w:3,h:3,fill:'#5c97db',label:'System health / ID'},...['Drive','Temperature','Electrical','Memory','PCIe'].map((n,i):Extra=>({kind:'led',x:eL+3,y:-H/2+5+i*5,w:3,h:3,fill:'#3fd27c',label:`${n} status indicator`})),
  {kind:'button',x:eL+2,y:-H/2+31,w:6,h:6,fill:'#5c97db',label:'System health and System ID indicator / button'},
  {kind:'button',x:eR+2,y:-H/2+5,w:6,h:6,fill:'#c9d1d6',label:'Power button (LED ring)'},{kind:'led',x:eR+3,y:-H/2+38,w:3,h:3,fill:'#3fd27c',label:'iDRAC Direct LED'});
 const jacks:Jack[]=[{x:eR+2,y:-H/2+14,w:6,h:3,type:'usb',conn:'USB',label:'Front USB 2.0'},{x:eR+2,y:-H/2+20,w:5,h:3,type:'usb',conn:'USB',label:'iDRAC Direct (micro-AB USB)'},{x:eR+2,y:-H/2+26,w:6,h:10,type:'blank',conn:'USB',label:'Front VGA',legend:'VGA'}];
 return {...base,view:'Front · drive bays',jacks,extras,legend:['DRV','TEMP','ELEC','MEM','PCIE','ID','iDRAC'],note:'Front (Dell R760 Technical Guide): 24 × 2.5-inch hot-swap drive bays (example configuration; 8/16 × 2.5-inch, 12 × 3.5-inch and E3.S fronts exist); left control panel: status LEDs and the system health / System ID button; right control panel: power button, USB 2.0, iDRAC Direct (micro-AB USB) and VGA. Network ports are on the rear I/O face.'};
}
/** Front-panel buttons the real gear has (Cisco MODE, recessed RESET on Meta/OCP switches and firewalls). */
/** Beacon/locator/ID legends (any vendor naming). */
export const BEACON_LEGENDS=new Set(['BCN','BEACON','LOC','LOCATOR','ID','UID']);
function paintBeacon(extras:Extra[],legend?:string[]):Extra[]{
 if(!legend)return extras;const leds=extras.filter(e=>e.kind==='led').sort((a,b)=>a.x-b.x||a.y-b.y);
 const blue=new Set(leds.filter((_,i)=>BEACON_LEGENDS.has(legend[i]??'')));
 return extras.map(e=>blue.has(e)?{...e,fill:'#3b82f6'}:e);
}
/** Short legend printed beside a jack: CON / MGMT / USB / BMC for service jacks, else the port number. */
export function jackLegend(j:Pick<Jack,'label'|'type'|'conn'>&{legend?:string;module?:string}):string{
 if(j.legend!==undefined)return j.legend;
 // host NIC labels lead with the OS interface name ("eno1 · LOM port 1"): the printed legend comes from the text after it
 const l=/^[a-z][a-z0-9]* · /.test(j.label)?j.label.replace(/^[a-z][a-z0-9]* · /,''):j.label,head=l.split(' · ')[0].replace(/\s*\([^)]*\)/g,'').trim();
 if(j.type==='usb')return 'USB';
 if(/console|debug/i.test(l))return 'CON';
 if(/\b(idrac|ilo|bmc)\b/i.test(l))return 'BMC';
 if(j.conn==='management'&&/inlet|power|input/i.test(l))return '';
 // Short single-token names are the silkscreen itself: mgmt → MGMT, ha1 → HA1, dmz → DMZ, wan1 → WAN1, x1 → X1.
 if(/^(mgmt|ha\d|dmz|wan\d|x\d)$/i.test(head))return head.toUpperCase();
 if(j.conn==='management')return 'MGMT';
 if(j.type==='blank')return '';
 const m=head.match(/^(LOM|OCP NIC) port (\d+)/i);if(m)return `${/^lom/i.test(m[1])?'LOM':'OCP'}${m[2]}`;
 // Lane-suffixed names (EOS Ethernet29/1, FBOSS eth1/29/1): the port number is the one before the lane.
 const nums=head.match(/\d+/g)??[];
 // a line-card jack (module bay) names slot/port (NX-OS Ethernet2/1): the lane form needs three numbers there (EOS Ethernet3/5/1) — QA40b P0
 if(j.type==='qsfp'&&/^e(th|t\d)/i.test(head) /* HundredGigE1/0/1 is port 1, not lane 1 of port 0 */&&nums.length>=(j.module?3:2)&&/\/1$/.test(head))return nums[nums.length-2];
 return nums[nums.length-1]??'';
}
/** Where to print a plug tag (e.g. 'C6', 'DAC') so it never covers a jack: outside the port field, beyond the port number. */
export function plugTagAnchor(spec:Pick<PanelSpec,'jacks'|'w'|'h'>,j:Pick<Jack,'x'|'y'|'w'|'h'>):{x:number;y:number}{
 const above=spec.jacks.some(o=>o!==j&&Math.abs(o.x-j.x)<Math.max(1,j.w*.3)&&o.y<j.y-.5),below=spec.jacks.some(o=>o!==j&&Math.abs(o.x-j.x)<Math.max(1,j.w*.3)&&o.y>j.y+.5);
 const x=j.x+j.w/2;
 // above the port number (which sits at j.y-3), never on the legend line
 if(!above)return {x,y:Math.max(-spec.h/2+2.6,j.y-6.9)};
 if(!below)return {x,y:Math.min(spec.h/2-.6,j.y+j.h+8)};
 return {x:j.x+j.w+1.2,y:j.y+j.h/2+1};
}
/** Fan/PSU handle colour for the device's airflow from the model's PSU spec (undefined: no colour code). */
export function handleHex(d:D,flow:string):string|undefined{
 const sp=psuSpec(d);if(!sp)return undefined;const dir=flow==='back-to-front'?'port-side-exhaust':'port-side-intake';
 const h=(sp.airflow.find(a=>a.dir===dir)??sp.airflow[0])?.handle??'';
 return /burgundy/i.test(h)?'#7b2232':/\bred\b/i.test(h)?'#c0392b':/blue/i.test(h)?'#2f6fd6':/gold|orange/i.test(h)?'#d29a2a':undefined;
}
/** PoE standard printed by the PoE port field, per model (QA40: not every PoE switch is 802.3at). */
export const POE_STD:Record<string,string>={'c9300-48p':'PoE+ · 802.3at · 30 W','c9300x-48hx':'UPOE+ · 802.3bt Type 4 · 90 W','c9200-48p':'PoE+ · 802.3at · 30 W','c9200l-24p-4x':'PoE+ · 802.3at · 30 W',
 'ex4300-48p':'PoE+ · 802.3at · 30 W','ex4400-48p':'PoE++ · 802.3bt · 90 W','ex2300-48p':'PoE+ · 802.3at · 30 W','arista-720xp-48zc2':'802.3at 30 W · 802.3bt 60 W (41–48)','arista-720xp-48txh':'802.3bt Type 3 · 60 W','arista-722xpm-48zy8':'802.3bt Type 3 · 60 W','arista-710p-16p':'PoE+ · 802.3at · 30 W'};
export const poeStandardOf=(d:D)=>POE_STD[d.reference??defaultPanelModel(d)??'']??'PoE+ · 802.3at';
function serviceButtons(d:D,s:PanelSpec):Extra[]{
 if(s.shape!=='rack'||/^rear/i.test(s.view))return [];
 const leds=s.extras.filter(e=>e.kind==='led');if(!leds.length||s.extras.some(e=>e.kind==='button'))return []; // the model places its own buttons
 const minX=Math.min(...leds.map(e=>e.x)),maxY=Math.max(...leds.map(e=>e.y+e.h)),minY=Math.min(...leds.map(e=>e.y));
 // QA40: by model family, not a substring — Nexus has no MODE button; the high-performance C9500 has RESET; Catalyst 9200/9300 MODE
 const mdl=`${s.brand} ${s.model}`;if(/nexus|N9K-|Catalyst 9800/i.test(mdl))return []; // the 9800 wireless controllers have none either
 const key=String(d.modelKey??d.reference??'');const isCisco=(/catalyst/i.test(mdl)||/^c9[23]00/.test(key))&&!/C9500-(48Y4C|24Y4C|32C|32QC)/i.test(mdl);
 if(/C9500-(48Y4C|24Y4C|32C|32QC)/i.test(mdl))return [];
 const label=isCisco?'MODE':'RESET';if(!isCisco&&!(d.modelKey&&Object.hasOwn(META_SLOTS,d.modelKey))&&d.kind!=='firewall')return [];
 const rects=[...s.jacks,...s.extras];const free=(x:number,y:number,w:number,h:number)=>x>=-s.w/2&&x+w<=s.w/2&&y>=-s.h/2&&y+h<=s.h/2&&!rects.some(r=>x<r.x+r.w&&r.x<x+w&&y<r.y+r.h&&r.y<y+h);
 for(const [x,y] of [[minX,maxY+2],[minX,minY-6],[minX+6,maxY+2],[minX-6,maxY+2],[minX+6,minY]])if(free(x,y,4,4))return [{kind:'button',x,y,w:4,h:4,fill:'#c9d1d6',label}];
 return [];
}
/* ───────── true-scale jacks (v31): every aperture keeps its real width:height ───────── */
/** Real connector sizes (mm, W × H) as seen on the faceplate: RJ-45 aperture 11.7 × 13.5 (ganged jacks on a 14 mm pitch), SFP cage
    14 × 8.6, QSFP cage 18.4 × 8.6, QSFP-DD 18.75 × 8.6, OSFP 22.6 × 13, LC duplex adapter 12.7 × 9.5, MPO adapter
    12.6 × 7.6, USB-A 12 × 4.5, USB mini/micro-B 7 × 3.5. One size per connector across every faceplate. */
export const JACK_MM:Record<string,[number,number]>={RJ45:[11.7,13.5],management:[11.7,13.5],SFP:[14,8.6],'SFP+':[14,8.6],SFP28:[14,8.6],SFP56:[14,8.6],PON:[14,8.6],
 QSFP:[18.4,8.6],'QSFP+':[18.4,8.6],QSFP28:[18.4,8.6],QSFP56:[18.4,8.6],'QSFP-DD':[18.75,8.6],OSFP:[22.6,13],OSFP1600:[22.6,13],STACK:[18.4,8.6],LC:[12.7,9.5],MPO:[12.6,7.6],USB:[12,4.5]};
/** Panel units per mm on both axes (340 units = 482.6 mm): jacks keep their true shape in the uniformly-scaled 2D view. */
export const UNIT_MM=RACK_FACE_W/482.6,UNIT_X=UNIT_MM,UNIT_Y=UNIT_MM;
const realSize=(j:Jack):[number,number]|undefined=>{if(j.type==='blank')return;const mm=j.type==='usb'?(/mini|micro|type-c|usb-c/i.test(j.label)?[7,3.5] as [number,number]:JACK_MM.USB):JACK_MM[j.conn as string];if(!mm)return;
 // Cages mounted on their side (2RU 64 × OSFP: vertical cages in two rows of 32) keep that orientation.
 const portrait=j.h>j.w*1.15,rot=j.type!=='rj45'&&portrait&&mm[0]>mm[1];return rot?[mm[1]*UNIT_MM,mm[0]*UNIT_MM]:[mm[0]*UNIT_MM,mm[1]*UNIT_MM];};
/** Which row of a stacked pair a jack is in (stacked RJ-45 / cages): top row latches/bails up, bottom row down. */
export function jackRow(jacks:readonly Jack[],j:Jack):'top'|'bottom'|'single'{
 const cx=j.x+j.w/2,cy=j.y+j.h/2;let above=false,below=false;
 for(const o of jacks){if(o===j)continue;const ox=o.x+o.w/2,oy=o.y+o.h/2;if(Math.abs(ox-cx)>Math.max(o.w,j.w)/2)continue;if(oy<cy-j.h*.5&&cy-oy<(o.h+j.h)*.9)above=true;if(oy>cy+j.h*.5&&oy-cy<(o.h+j.h)*.9)below=true;}
 return above&&!below?'bottom':below&&!above?'top':'single';
}
/** Resize every jack of a rack face to its real size (centres stay put). A family only shrinks (uniformly, on that
    face) when true scale would touch a neighbour or leave the face. */
export function trueScaleJacks(jacks:Jack[],w:number,h:number):Jack[]{
 // one scale per connector family per line card (a dense card must not shrink the cages of its neighbours)
 const keyOf=(j:Jack)=>`${j.type}|${JACK_MM[j.conn as string]?j.conn:j.type}|${j.module??''}`;
 const t=jacks.map(j=>realSize(j)),k=new Map<string,number>();
 for(let i=0;i<jacks.length;i++){const r=t[i];if(!r)continue;const key=keyOf(jacks[i]);if(!k.has(key))k.set(key,1);k.set(key,Math.min(k.get(key)!,(h-2)/r[1],(w-4)/r[0]));}
 const cx=(j:Jack)=>j.x+j.w/2,cy=(j:Jack)=>j.y+j.h/2;
 for(let pass=0;pass<6;pass++){let changed=false;
  for(let i=0;i<jacks.length;i++)for(let n=i+1;n<jacks.length;n++){const a=jacks[i],b=jacks[n],ra=t[i],rb=t[n];if(!ra&&!rb)continue;
   const gap=a.type===b.type&&a.conn===b.conn?.45:.9; // ganged RJ-45 blocks and cage arrays share walls
   const ka=ra?k.get(keyOf(a))!:1,kb=rb?k.get(keyOf(b))!:1,wa=ra?ra[0]*ka:a.w,ha=ra?ra[1]*ka:a.h,wb=rb?rb[0]*kb:b.w,hb=rb?rb[1]*kb:b.h;
   const ox=(wa+wb)/2+gap-Math.abs(cx(a)-cx(b)),oy=(ha+hb)/2+gap-Math.abs(cy(a)-cy(b));if(ox<=0||oy<=0)continue;
   // shrink along the axis that needs the least change, both families proportionally
   const fx=Math.max(.05,(Math.abs(cx(a)-cx(b))-gap)/((wa+wb)/2)),fy=Math.max(.05,(Math.abs(cy(a)-cy(b))-gap)/((ha+hb)/2)),f=Math.min(1,Math.max(fx,fy));
   if(f<.999){if(ra)k.set(keyOf(a),ka*f);if(rb&&keyOf(b)!==keyOf(a))k.set(keyOf(b),kb*f);changed=true;}}
  if(!changed)break;}
 return jacks.map((j,i)=>{const r=t[i];if(!r)return j;const kk=k.get(keyOf(j))!,nw=+(r[0]*kk).toFixed(3),nh=+(r[1]*kk).toFixed(3);return {...j,x:+(cx(j)-nw/2).toFixed(3),y:+(cy(j)-nh/2).toFixed(3),w:nw,h:nh};});
}
/** Re-space a rack face to the vendor pitch before true-scale sizing: where same-connector neighbours in a row sit closer
    than the real part plus its wall (RJ-45 ganged 14 mm, SFP 14.4 mm, QSFP 19 mm…), stretch the face's layout horizontally
    (positions of every jack and part, keeping groups and gaps) as far as the 19-inch face allows. */
export function spreadToVendorPitch(s:PanelSpec):PanelSpec{
 const sized=s.jacks.map(j=>({j,r:realSize(j)}));let f=1;
 for(const a of sized){if(!a.r)continue;for(const b of sized){if(b===a||!b.r||b.j.conn!==a.j.conn||b.j.type!==a.j.type)continue;
  const dy=Math.abs((a.j.y+a.j.h/2)-(b.j.y+b.j.h/2)),dx=(b.j.x+b.j.w/2)-(a.j.x+a.j.w/2);if(dy>Math.max(a.j.h,b.j.h)*.5||dx<=0.5)continue;
  const need=a.r[0]+.45;if(dx<need)f=Math.max(f,need/dx);}}
 if(f<=1.005)return s;f=Math.min(f,1.6);
 const items:{x:number;w:number}[]=[...s.jacks,...s.extras.filter(e=>e.w>0)];if(!items.length)return s;
 const lo=Math.min(...items.map(i=>i.x)),hi=Math.max(...items.map(i=>i.x+i.w)),c=(lo+hi)/2,L=-s.w/2+1.5,R=s.w/2-1.5;
 const span=(g:number)=>{let a=Infinity,b=-Infinity;for(const i of items){const m=c+(i.x+i.w/2-c)*g,hw=i.w/2;a=Math.min(a,m-hw);b=Math.max(b,m+hw);}return [a,b];};
 let g=f;while(g>1.001){const [a,b]=span(g);if(b-a<=R-L)break;g-=.005;}if(g<=1.001)return s;
 const [a,b]=span(g),shift=a<L?L-a:b>R?R-b:0,mv=<T extends {x:number;w:number}>(i:T):T=>({...i,x:+(c+(i.x+i.w/2-c)*g-i.w/2+shift).toFixed(3)});
 return {...s,jacks:s.jacks.map(mv),extras:s.extras.map(e=>e.w>0?mv(e):e)};
}
function primarySpec(d:D):PanelSpec{
 const k=`${d.kind}|${d.reference??''}|${defaultPanelModel(d)??''}|${modSig(d)}`;
 let hit=specCache.get(k);
 if(!hit){const base=baseSpec(d),m=d.reference??defaultPanelModel(d)??(d.kind==='router'?'c8300-2n2s-4t2x':d.kind==='firewall'?'fpr-1140':d.kind==='switch'?'c9300-48p':'');const ledsL=base.extras.filter(e=>e.kind==='led'),own=ledsL.length&&ledsL.every(e=>e.label)?ledsL.map(e=>e.label!):undefined;
  // QA40: a model's own legend (or its labelled LEDs) wins over the shared LEGEND table
  const tbl=LEGEND[m],legend=base.legend??(tbl&&tbl.length===ledsL.length?tbl:own??tbl)??(ledsL.length?ledLegend(base.brand,base.model,d.kind):undefined);hit={...base,...withMgmt(d,{...base,jacks:assignSlots(base.jacks,d.kind)}),extras:paintBeacon([...base.extras,...serviceButtons(d,base)],legend),legend,poe:POE_MODELS.has(m)};specCache.set(k,hit);}
 if(d.kind==='server'&&!hit.hostNamed){const nm=hostNamed(hit.jacks),rn=hit.rearJacks?hostNamed(hit.rearJacks,hit.jacks.filter(j=>j.slot).length):undefined;hit={...hit,hostNamed:true,jacks:nm,...(rn?{rearJacks:rn}:{})};specCache.set(k,hit);}
 if(hit.shape==='rack'&&!hit.trueScale){hit=spreadToVendorPitch(hit);hit={...hit,trueScale:true,jacks:trueScaleJacks(hit.jacks,hit.w,hit.h),...(hit.rearJacks?{rearJacks:trueScaleJacks(hit.rearJacks,hit.w,hit.h)}:{})};specCache.set(k,hit);}
 return hit;
}
/** Host NIC names (QA v37): every server jack label starts with the OS interface name the CLI prints ("idrac · iDRAC dedicated",
    "eno1 · LOM port 1", "ens3f0 · OCP NIC port 1"), so the faceplate, port pickers and console all show one name.
    Dell/HPE: dedicated BMC (idrac / ilo), LOM → eno<n>, OCP 3.0 → ens3f<n-1>, PCIe → ens1f<n-1>; NVIDIA tray / OCP sled
    NICs and anything unnamed → eth<i> in faceplate order. Labels that already start with "name · " are kept. */
export function hostIfNameOf(label:string,i:number):string{
 let m:RegExpMatchArray|null;
 if((m=label.match(/^([a-z][a-z0-9]*) · /))||(m=label.match(/^[A-Z][^·]* · ([a-z][a-z0-9]*) · /)))return m[1];
 // NVIDIA GB300 tray: each ConnectX-8 is its own PCIe NIC (ens1f0…ens4f0), the BlueField-3 DPU's two ports ens5f0/ens5f1
 if((m=label.match(/^CX8 (\d+)/)))return `ens${m[1]}f0`;if((m=label.match(/^DPU p(\d)/)))return `ens5f${m[1]}`;
 if(/iDRAC/i.test(label))return 'idrac';if(/\biLO\b/.test(label))return 'ilo';if(/\bBMC\b/i.test(label))return 'bmc';
 if((m=label.match(/^LOM(?: NIC)? port (\d+)/i))||(m=label.match(/BASE-T port (\d+)/i)))return `eno${m[1]}`;
 if((m=label.match(/^OCP NIC port (\d+)/i)))return `ens3f${Number(m[1])-1}`;
 if((m=label.match(/PCIe.*port (\d+)/i)))return `ens1f${Number(m[1])-1}`;
 return `eth${i}`;
}
/** OS interface name shown in a host jack label: the leading name, or the one after a vendor port tag ("CX8 1 · ens1f0 · …"). */
export const hostLabelIf=(label:string):string|undefined=>(label.match(/^([a-z][a-z0-9]*) · /)??label.match(/^[A-Z][^·]* · ([a-z][a-z0-9]*) · /))?.[1];
const VENDOR_TAG=/^(CX8 \d+|DPU p\d|BMC|Compute slot \d+|Port \d+) · /;
function hostNamed(jacks:Jack[],start=0):Jack[]{let i=start;return jacks.map(j=>{if(!j.slot)return j;const n=hostIfNameOf(j.label,i++);if(hostLabelIf(j.label))return j;
 // a vendor port tag stays first (it is printed on the tray); the OS name follows it
 const v=j.label.match(VENDOR_TAG);return {...j,label:v?`${v[1]} · ${n} · ${j.label.slice(v[0].length)}`:`${n} · ${j.label}`};});}
function baseSpec(d:D):PanelSpec{
 const modular=modularSpec(d);if(modular)return modular;
 const meta=metaSpec(defaultPanelModel(d))??newSpec(defaultPanelModel(d))??newSpec2(defaultPanelModel(d))??patchSpec2(defaultPanelModel(d))??aiSpec(defaultPanelModel(d))??v30Spec(defaultPanelModel(d))??siteHardwareSpec(defaultPanelModel(d));if(meta)return meta;
 const mkRef=String(d.modelKey??'');
 const refKey:keyof typeof REF|undefined=d.reference??(mkRef==='nexus-93180yc-fx3'||mkRef==='qfx5120-48y'||mkRef==='cx-8325-jl625a'?mkRef:undefined);
 if(d.kind==='switch'&&refKey){
  const r=REF[refKey];
  const sfp=field(48,{x0:-147,y0:-9,pitch:10.15,rowGap:10,block:6,blockGap:1.6,w:9.9,h:6.1,type:'sfp',conn:'SFP28',name:n=>refKey==='qfx5120-48y'?`xe-0/0/${n-1}`:refKey==='cx-8325-jl625a'?`1/1/${n}`:`Ethernet1/${n}`,slot:cu4});
  const q=cages(r.qsfp,{x0:106,y0:-10,pitch:13.9,rowGap:11,w:13,h:6.1,type:'qsfp',conn:'QSFP28',name:i=>refKey==='nexus-93180yc-fx3'?`Ethernet1/${48+i}`:refKey==='qfx5120-48y'?`et-0/0/${47+i}`:`1/1/${48+i}`,slot:fo2});
  if(refKey==='nexus-93180yc-fx3'){
   // Cisco Nexus 93180YC-FX3 HIG: port-side left — BCN (blue), STS, ENV LEDs and the timing I/O (1PPS and 10 MHz SMB, GNSS antenna SMA);
   // rear: PSU 1 / PSU 2, four fan modules (NXA-FAN-35CFM-PI/-PE), console, mgmt0, USB and the ToD port (RJ-45, RS-422). No MODE button.
   // timing I/O are coax (SMB/SMA) connectors, not Ethernet: drawn as gold barrels beside the LEDs (no lab slot)
   const tim:Extra[]=[{kind:'module',x:-165,y:-11,w:3.4,h:3.4,fill:'#c9a34a',label:'1PPS · SMB timing input/output'},{kind:'module',x:-165,y:-4,w:3.4,h:3.4,fill:'#c9a34a',label:'10 MHz · SMB frequency reference'},{kind:'module',x:-165,y:3,w:3.6,h:3.6,fill:'#d4af37',label:'GNSS · SMA antenna input'}];
   const lx=-159.5;
   return rack({u:1,body:r.body,bezel:'#454c53',ink:'#e9eef0',brand:r.brand,model:r.model,view:'Front',jacks:[...sfp,...q],extras:[...tim,{kind:'led',x:lx,y:-11,w:3,h:3,fill:'#3b82f6',label:'BCN'},{kind:'led',x:lx,y:-5,w:3,h:3,fill:'#3fd27c',label:'STS'},{kind:'led',x:lx,y:1,w:3,h:3,fill:'#3fd27c',label:'ENV'}],fans:4,
    rearJacks:[{x:22,y:-4,w:10,h:8,type:'rj45',conn:'management',label:'ToD · RS-422 time-of-day (RJ-45)',legend:'ToD'}],note:'48 × 1/10/25G SFP28 + 6 × 40/100G QSFP28 (1 RU); timing: 1PPS/10 MHz SMB + GNSS SMA; rear: 2 PSUs + 4 fan modules (blue = port-side exhaust, burgundy = port-side intake).'});
  }
  if(refKey==='qfx5120-48y'){
   // QFX5120 HW guide: the port panel carries only ports; chassis status LEDs, console, two management ports (C0/C1), Reset, USB and
   // 5 fan modules (4+1) + 2 PSUs are on the FRU (rear) panel
   return rack({u:1,body:r.body,bezel:'#454c53',ink:'#e9eef0',brand:r.brand,model:r.model,view:'Front',jacks:[...sfp,...q],extras:[],fans:5,
    rearJacks:[{x:-24,y:-13,w:10,h:8,type:'rj45',conn:'management',label:'em0 · C0 management (RJ-45)'},{x:-24,y:-2,w:10,h:8,type:'rj45',conn:'management',label:'em1 · C1 management (RJ-45)'},{x:-10,y:-13,w:10,h:8,type:'rj45',conn:'management',label:'Console · RS-232 (RJ-45)'},{x:-10,y:-1,w:7,h:3.5,type:'usb',conn:'USB',label:'USB'}],
    rearExtras:[{kind:'led',x:4,y:-13,w:3,h:3,fill:'#3a3f43',label:'ALM'},{kind:'led',x:4,y:-8,w:3,h:3,fill:'#3fd27c',label:'SYS'},{kind:'led',x:4,y:-3,w:3,h:3,fill:'#3fd27c',label:'MST'},{kind:'led',x:4,y:2,w:3,h:3,fill:'#3b82f6',label:'ID'},{kind:'button',x:10,y:-13,w:4,h:4,fill:'#c9d1d6',label:'Reset'}],
    legend:[],note:'Port panel: 48 × SFP28 (xe-0/0/0–47) + 8 × QSFP28 (et-0/0/48–55) only. Rear (FRU) panel: status LEDs, console, C0/C1 management, USB, Reset, 5 fan modules, 2 PSUs.'});
  }
  if(refKey==='cx-8325-jl625a'){
   // 8325 install guide Table 3: front LEDs PS1 / PS2 / Fan / Global status / UID, RJ-45 OOBM, RJ-45 console, micro-USB console, USB-A, Reset;
   // rear (Table 16): PSU 2, fans 6…1, PSU 1 (red latch = front-to-back, blue = back-to-front), no service ports
   const svc:Jack[]=[{x:-161,y:-15,w:9,h:8,type:'rj45',conn:'management',label:'mgmt · OOBM (RJ-45)'},{x:-161,y:-5,w:9,h:8,type:'rj45',conn:'management',label:'Console (RJ-45)'},{x:-159,y:5,w:5,h:3,type:'usb',conn:'USB',label:'Console · micro-USB'},{x:-160,y:10,w:7,h:3.5,type:'usb',conn:'USB',label:'USB-A'}];
   const q8=cages(r.qsfp,{x0:106,y0:-10,pitch:12,rowGap:11,w:11,h:6.1,type:'qsfp',conn:'QSFP28',name:i=>`1/1/${48+i}`,slot:fo2});
   return rack({u:1,body:r.body,bezel:'#aeb5b1',ink:'#1f2a2f',brand:r.brand,model:r.model,view:'Front',jacks:[...sfp,...q8,...svc],extras:[{kind:'led',x:-167,y:-14,w:3,h:3,fill:'#3fd27c',label:'PS1'},{kind:'led',x:-167,y:-9,w:3,h:3,fill:'#3fd27c',label:'PS2'},{kind:'led',x:-167,y:-4,w:3,h:3,fill:'#3fd27c',label:'Fan'},{kind:'led',x:-167,y:1,w:3,h:3,fill:'#3fd27c',label:'Global'},{kind:'led',x:-167,y:6,w:3,h:3,fill:'#3b82f6',label:'UID'},{kind:'button',x:-167,y:11,w:3,h:3,fill:'#c9d1d6',label:'Reset'}],fans:6,legend:[],
    note:'Front: 48 × SFP28 (1/1/1–48), 8 × QSFP28 (1/1/49–56), status LEDs, OOBM, RJ-45 + micro-USB console, USB-A, Reset. Rear: PSU 2, fans 6…1, PSU 1.'});
  }
  return rack({u:1,body:r.body,bezel:r.light?'#aeb5b1':'#454c53',ink:r.light?'#1f2a2f':'#e9eef0',brand:r.brand,model:r.model,view:'Front',jacks:[...sfp,...q],extras:leds(-158)});
 }
 switch(defaultPanelModel(d)){
  case 'c9200l-24p-4x':{
   const rj=field(24,{x0:-112,y0:-9,pitch:10.4,rowGap:10.5,block:6,blockGap:5,w:8.4,h:7.4,type:'rj45',conn:'RJ45',name:n=>`GigabitEthernet1/0/${n}`,slot:cu4});
   const up=cages(4,{x0:60,y0:-9,pitch:12,rowGap:10.5,w:10,h:6.6,type:'sfp',conn:'SFP+',name:i=>`TenGigabitEthernet1/1/${i}`,slot:fo2});
   return rack({u:1,body:'#24292d',bezel:'#41474d',ink:'#e9eef0',brand:'Cisco',model:'Catalyst C9200L-24P-4X',view:'Front',jacks:[...rj,...up,{x:-134,y:-9,w:5,h:3,type:'usb',conn:'USB',label:'USB mini-B console'},{x:-135,y:-3,w:7,h:3.5,type:'usb',conn:'USB',label:'USB Type-A (storage)'}],rearJacks:[{x:-18,y:-4,w:10,h:8,type:'rj45',conn:'management',label:'Console · RS-232 (RJ-45)'}],extras:[...C9200_MODE_LEDS,{...beaconLed(-158),y:8},{kind:'button',x:-153,y:2,w:4,h:4,fill:'#c9d1d6',label:'MODE'}],note:'C9200L HIG front: Blue Beacon (UID), MODE, mode LEDs, USB mini-B console, USB-A; rear: RJ-45 console, MGMT, fixed fans, 2 PSU slots, StackWise-80.'});
  }
  case 'c9500-48y4c':{
   const sfp=field(48,{x0:-147,y0:-9,pitch:10.15,rowGap:10,block:6,blockGap:1.6,w:9.9,h:6.1,type:'sfp',conn:'SFP28',name:n=>`TwentyFiveGigE1/0/${n}`,slot:n=>n<=4?`Cu${n}`:n===47?'Fo1':n===48?'Fo2':undefined});
   const q=cages(4,{x0:110,y0:-10,pitch:13.9,rowGap:11,w:13,h:6.1,type:'qsfp',conn:'QSFP28',name:i=>`HundredGigE1/0/${48+i}`,slot:()=>undefined});
   return rack({u:1,body:'#1d2125',bezel:'#3d444a',ink:'#e9eef0',brand:'Cisco',model:'Catalyst C9500-48Y4C',view:'Front',jacks:[...sfp,...q,{x:139,y:-11,w:10,h:8,type:'rj45',conn:'management',label:'GigabitEthernet0/0 · management (RJ-45)',slot:'Mgmt0'},{x:139,y:1,w:10,h:8,type:'rj45',conn:'management',label:'Console · RS-232 (RJ-45)'},{x:151,y:-10,w:5,h:3,type:'usb',conn:'USB',label:'USB mini-B console'},{x:150,y:-4,w:7,h:3.5,type:'usb',conn:'USB',label:'USB 3.0 Type-A'}],
    extras:[...leds(-158),{kind:'button',x:152,y:3,w:3,h:3,fill:'#c9d1d6',label:'RESET'}],note:'All data ports are SFP28/QSFP28 cages: use optics or DAC, not Cat6. Front (C9500 HIG): management port, RJ-45 and USB mini-B console, USB 3.0, Reset.'});
  }
  case 'ex4300-48p':{
   const rj=field(48,{x0:-128,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:n=>`ge-0/0/${n-1}`,slot:cu4});
   const up=cages(4,{x0:122,y0:-9,pitch:11,rowGap:10.5,w:9,h:6.4,type:'sfp',conn:'SFP+',name:i=>`xe-0/2/${i-1}`,slot:fo2});
   return rack({u:1,body:'#2a2d30',bezel:'#4a4f54',ink:'#e9eef0',brand:'Juniper',model:'EX4300-48P',view:'Front',jacks:[...rj,...up,{x:-160,y:6,w:5,h:3,type:'usb',conn:'USB',label:'Console · mini-USB'}],extras:[{kind:'module',x:118,y:-13,w:26,h:27,fill:'#33373b'},{kind:'screen',x:-160,y:-13,w:24,h:7,fill:'#1d3b2a',label:'LCD panel (2 × 16 characters)'},{kind:'button',x:-160,y:-4,w:4,h:4,fill:'#c9d1d6',label:'Menu'},{kind:'button',x:-155,y:-4,w:4,h:4,fill:'#c9d1d6',label:'Enter'},{kind:'led',x:-148,y:-4,w:3,h:3,fill:'#3a3f43',label:'ALM'},{kind:'led',x:-148,y:1,w:3,h:3,fill:'#3fd27c',label:'SYS'},{kind:'led',x:-148,y:6,w:3,h:3,fill:'#3fd27c',label:'MST'}],rearFull:true,
    // Rear (Juniper EX4300 hardware guide, Figure 13), seen from the rear left to right: management (em0), USB, console and
    // ESD point; fan module 0; the 4 QSFP+ VC ports with their LEDs; fan module 1; PSU 0 and PSU 1.
    rearJacks:[{x:-158,y:-13,w:8.2,h:9.5,type:'rj45',conn:'management',label:'em0 · management (RJ-45)'},{x:-147,y:-12,w:8.5,h:3.2,type:'usb',conn:'USB',label:'USB (rear)'},{x:-158,y:2,w:8.2,h:9.5,type:'rj45',conn:'management',label:'Console · RS-232 (RJ-45)'},
     ...Array.from({length:4},(_,i):Jack=>({x:-96+i*14,y:-3,w:13,h:6.1,type:'qsfp',conn:'STACK',label:`et-0/1/${i} · rear 40G QSFP+ (Virtual Chassis port)`,slot:`Sk${i+1}`}))],
    rearExtras:[{kind:'ground',x:-147,y:3,w:6,h:6,fill:'#b87333',text:'⏚',label:'ESD point'},{kind:'module',x:-134,y:-19,w:32,h:38,fill:'#2b3035',text:'FAN 0',label:'Fan module 0'},
     ...Array.from({length:4},(_,i):Extra=>({kind:'module',x:-91+i*14,y:-9,w:2.4,h:2.4,fill:'#3fd27c',text:'',label:`QSFP+ ${i} link LED`})),{kind:'module',x:-38,y:-19,w:32,h:38,fill:'#2b3035',text:'FAN 1',label:'Fan module 1'},
     {kind:'psu',x:2,y:-19,w:80,h:38,fill:'#8d969c',text:'PSU 0',label:'PSU 0 · JPSU-1100-AC-AFO'},{kind:'psu',x:86,y:-19,w:80,h:38,fill:'#8d969c',text:'PSU 1',label:'PSU 1 · JPSU-1100-AC-AFO'}],
    rearNote:'Rear (EX4300 HW guide): em0, USB and console with the ESD point; fan modules 0 and 1 either side of the 4 QSFP+ Virtual Chassis ports; PSU 0 and PSU 1.',note:'Four rear 40G QSFP+ ports are Virtual Chassis ports by default; joining members with a VC cable (QSFP+ DAC) is modeled as a stacking cable. Converting them to 40G network uplinks is not modeled.'});
  }
  case 'cx6300m-48p':{
   const rj=field(48,{x0:-128,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:n=>`1/1/${n}`,slot:cu4});
   const up=cages(4,{x0:122,y0:-9,pitch:11,rowGap:10.5,w:9,h:6.4,type:'sfp',conn:'SFP56',name:i=>`1/1/${48+i}`,slot:fo2});
   return rack({u:1,body:'#d9dcd9',bezel:'#a9b0ac',ink:'#1f2a2f',brand:'HPE Aruba',model:'CX 6300M 48G Class 4 PoE 4SFP56 · JL661A',view:'Front',jacks:[...rj,...up,{x:-150,y:2,w:9,h:8,type:'rj45',conn:'management',label:'mgmt · OOBM (RJ-45)'},{x:-150,y:-8,w:5,h:3,type:'usb',conn:'USB',label:'Console · USB-C'},{x:-150,y:-4,w:7,h:3.5,type:'usb',conn:'USB',label:'USB-A auxiliary'}],extras:[{kind:'led',x:-167,y:-15,w:3,h:3,fill:'#3b82f6',label:'UID'},{kind:'led',x:-167,y:-10,w:3,h:3,fill:'#3fd27c',label:'Global'},{kind:'led',x:-167,y:-5,w:3,h:3,fill:'#3a3f43',label:'PoE'},{kind:'led',x:-167,y:0,w:3,h:3,fill:'#3a3f43',label:'Spd'},{kind:'led',x:-167,y:5,w:3,h:3,fill:'#3a3f43',label:'Stk'},{kind:'led',x:-167,y:10,w:3,h:3,fill:'#3a3f43',label:'Back'},{kind:'button',x:-150,y:-14,w:4,h:4,fill:'#c9d1d6',label:'LED Mode'},{kind:'button',x:-144,y:-14,w:4,h:4,fill:'#c9d1d6',label:'Reset'}],note:'Front (6300F/M guide): UID, global status and mode LEDs, LED Mode and Reset buttons, USB-C console, USB-A aux, OOBM; rear: 2 fan trays + 2 PSU slots. 4 × SFP56 uplinks run 1/10/25/50 Gb/s; SFP/SFP+/SFP28 optics and SFP28 DAC fit. 50G (SFP56) optics are not in the lab optic list, so links run at the optic\'s rate.'});
  }
  case 'mx204':{
   // Junos numbering (MX204 HW guide): et-0/0/0–3 = 4 × QSFP28 (PIC 0), xe-0/1/0–7 = 8 × SFP+ (PIC 1); silkscreen shows the port number.
   // MX204 HW guide Figure 16 "MX204 Ports", callouts left to right: 1 rate-selectable QSFP28 ports, 2 MGMT, 3 BITS (with LEDs), 4 USB,
   // 5 1PPS + 10 MHz GPS in/out, 6 ONLINE LED, 7 SSD1 LED, 8 OFFLINE button, 9 RESET button, 10 SSD0 LED, 11 ALM LED, 12 OK/FAIL LED,
   // 13 ToD (reserved), 14 CON, 15 eight 10GbE SFP+ ports, 16 GM/PTP port.
   const q=cages(4,{x0:-152,y0:-10,pitch:15,rowGap:11,w:13,h:6.1,type:'qsfp',conn:'QSFP28',name:i=>`et-0/0/${i-1}`,slot:i=>i<=2?`Cu${i}`:undefined}).map((j,i):Jack=>({...j,legend:String(i)}));
   const x=cages(8,{x0:6,y0:-9,pitch:12,rowGap:10.5,w:9.9,h:6.1,type:'sfp',conn:'SFP+',name:i=>`xe-0/1/${i-1}`,slot:fo2}).map((j,i):Jack=>({...j,legend:String(i)}));
   const re:Jack[]=[{x:-118,y:-11,w:9,h:8,type:'rj45',conn:'management',label:'fxp0 · MGMT management (RJ-45)'},{x:-118,y:1,w:9,h:8,type:'blank',conn:'management',label:'BITS · RJ-48 external clock (with LEDs)',legend:'BITS'},{x:-106,y:-10,w:7,h:3.5,type:'usb',conn:'USB',label:'USB'},
    {x:-38,y:-11,w:9,h:8,type:'blank',conn:'management',label:'ToD · time-of-day (RJ-45, reserved)',legend:'ToD'},{x:-38,y:1,w:9,h:8,type:'rj45',conn:'management',label:'CON · console RS-232 (RJ-45)'},{x:58,y:-4,w:9,h:8,type:'blank',conn:'management',label:'GM/PTP · PTP grandmaster clock port',legend:'PTP'}];
   const gps:Extra[]=['1PPS in','1PPS out','10MHz in','10MHz out'].map((l,i):Extra=>({kind:'module',x:-104+(i%2)*5,y:-3+Math.floor(i/2)*6,w:3.4,h:3.4,fill:'#c9a34a',label:`${l} · SMB (GPS timing)`}));
   const fp:Extra[]=[{kind:'led',x:-90,y:-11,w:3,h:3,fill:'#3fd27c',label:'ONLINE'},{kind:'led',x:-90,y:-5,w:3,h:3,fill:'#3a3f43',label:'SSD1'},{kind:'button',x:-84,y:-11,w:4,h:4,fill:'#c9d1d6',label:'OFFLINE'},{kind:'button',x:-84,y:-4,w:4,h:4,fill:'#c9d1d6',label:'RESET'},
    {kind:'led',x:-76,y:-11,w:3,h:3,fill:'#3a3f43',label:'SSD0'},{kind:'led',x:-76,y:-5,w:3,h:3,fill:'#3a3f43',label:'ALM'},{kind:'led',x:-76,y:1,w:3,h:3,fill:'#3fd27c',label:'OK/FAIL'}];
   return rack({u:1,body:'#2a2d30',bezel:'#4a4f54',ink:'#e9eef0',brand:'Juniper',model:'MX204',view:'Front',jacks:[...q,...re,...x],extras:[...gps,...fp],note:'Front per the MX204 HW guide (Fig. 16): QSFP28, RE ports (MGMT, BITS, USB, GPS timing, LEDs, OFFLINE/RESET, ToD, CON), SFP+, GM/PTP. No RJ-45 data ports: cable it with optics or DAC.'});
  }
  case 'pa-3220':{
   // PA-3200 hardware reference (front panel): MGT, HA1-A + HA1-B (RJ-45 HA control), HSCI (SFP+ HA2/HA3, direct attach), RJ-45 + micro-USB
   // console, USB, eight status LEDs (PWR STS HA TMP ALM FANS PWR1 PWR2)
   const jacks:Jack[]=[{x:-150,y:-11,w:10,h:8,type:'rj45',conn:'management',label:'MGT'},{x:-150,y:1,w:10,h:8,type:'rj45',conn:'management',label:'HA1-A',legend:'HA1-A'},{x:-138,y:1,w:10,h:8,type:'rj45',conn:'management',label:'HA1-B',legend:'HA1-B'},{x:-138,y:-10.5,w:10,h:7,type:'sfp',conn:'SFP+',label:'HSCI · SFP+ HA2/HA3 data link (direct attach)',legend:'HSCI',slot:'Fo9'},{x:-150,y:13,w:10,h:8,type:'rj45',conn:'management',label:'Console · RS-232 (RJ-45)'},{x:-163,y:13,w:5,h:3,type:'usb',conn:'USB',label:'Micro-USB console'},{x:-164,y:4,w:8,h:4,type:'usb',conn:'USB',label:'USB (front)'}];
   jacks.push(...field(12,{x0:-114,y0:-11,pitch:12.5,rowGap:12,block:3,blockGap:4,w:10,h:8,type:'rj45',conn:'RJ45',name:n=>`ethernet1/${n}`,slot:n=>n<=2?`Cu${n}`:undefined}));
   jacks.push(...cages(4,{x0:-28,y0:-10.5,pitch:12.5,rowGap:12,w:10,h:7,type:'sfp',conn:'SFP',name:i=>`ethernet1/${12+i}`,slot:()=>undefined}));
   jacks.push(...cages(4,{x0:6,y0:-10.5,pitch:12.5,rowGap:12,w:10,h:7,type:'sfp',conn:'SFP+',name:i=>`ethernet1/${16+i}`,slot:i=>i===1?'Fo1':undefined}));
   return rack({body:'#2b2e31',bezel:'#4b5055',ink:'#f2f5f6',brand:'Palo Alto Networks',model:'PA-3220',view:'Front',jacks,
    // Rear (PA-3200 hardware reference, QA40 P1-4), seen from the rear: PS1 left, the system SSD bay, the fan tray (3 fans, exhaust),
    // two ground studs, PS2 right. No network or service ports at the rear.
    rearFull:true,rearNote:'Rear: PS1 (left) and PS2 (right) hot-swap 650 W AC PSUs, the system SSD bay, a fan tray with three fans (front-to-back, exhaust at the rear) and two ground studs.',
    rearExtras:[{kind:'psu',x:-160,y:-15,w:52,h:30,fill:'#8d969c',text:'PS1',label:'PS1 · 650 W AC PSU (hot-swap)'},{kind:'module',x:-100,y:-9,w:34,h:16,fill:'#2b3034',text:'SSD',label:'System SSD bay (240 GB, hot-swap)'},
     ...[1,2,3].map((n,i):Extra=>({kind:'module',x:-56+i*30,y:-14,w:27,h:28,fill:'#1d2124',text:`FAN ${n}`,label:`Fan ${n} · fan tray (exhaust)`})),
     {kind:'ground',x:44,y:4,w:6,h:6,fill:'#c9a34a',text:'⏚',label:'Ground stud 1'},{kind:'ground',x:54,y:4,w:6,h:6,fill:'#c9a34a',text:'⏚',label:'Ground stud 2'},
     {kind:'psu',x:108,y:-15,w:52,h:30,fill:'#8d969c',text:'PS2',label:'PS2 · 650 W AC PSU (hot-swap)'}],
    rearJacks:[{x:-122,y:-4,w:9,h:8,type:'blank',conn:'management',label:'PS1 · C14 AC inlet (650 W)'},{x:146,y:-4,w:9,h:8,type:'blank',conn:'management',label:'PS2 · C14 AC inlet (650 W)'}],extras:['PWR','STS','HA','TMP','ALM','FANS','PWR1','PWR2'].map((l,i):Extra=>({kind:'led',x:96+Math.floor(i/4)*30,y:-13+(i%4)*7,w:3,h:3,fill:l==='ALM'?'#3a3f43':'#3fd27c',label:l})),u:2,note:'2 RU (3.5 in) appliance (PA-3200 hardware reference).'});
  }
  case 'fortigate-100f':{
   const jacks:Jack[]=[{x:-150,y:-11,w:10,h:8,type:'rj45',conn:'RJ45',label:'wan1',slot:'Cu1',legend:'WAN1'},{x:-150,y:1,w:10,h:8,type:'rj45',conn:'RJ45',label:'wan2',slot:'Cu3',legend:'WAN2'},{x:-136,y:-11,w:10,h:8,type:'rj45',conn:'management',label:'mgmt'},{x:-136,y:1,w:10,h:8,type:'rj45',conn:'management',label:'ha1'}];
   jacks.push({x:-124,y:-11,w:10,h:8,type:'rj45',conn:'RJ45',label:'dmz · DMZ data interface (RJ-45)',slot:'Cu19',legend:'DMZ'},{x:-124,y:1,w:10,h:8,type:'rj45',conn:'management',label:'ha2'},{x:-162,y:-11,w:9,h:8,type:'rj45',conn:'management',label:'Console · RS-232 (RJ-45)'},{x:-162,y:3,w:8,h:4,type:'usb',conn:'USB',label:'USB (front)'});
   // FortiGate 100F data sheet: 12 × GE RJ-45 (1–12), 4 × GE RJ-45/SFP shared-media pairs (13–16: one of each pair is active),
   // 4 × GE SFP (17–20), 2 × 10GE SFP+ FortiLink (X1/X2). No port21–24.
   jacks.push(...field(12,{x0:-110,y0:-11,pitch:12,rowGap:12,block:4,blockGap:4,w:10,h:8,type:'rj45',conn:'RJ45',name:n=>`port${n}`,slot:n=>n===1?'Cu2':`Cu${n+2}`}));
   // slot ids kept from the 16+8 layout so saved cables stay put: shared RJ-45 13–16 = Cu15–18, SFP 17–20 = Fo2–5, X1/X2 = Fo1/Fo10;
   // a shared-media pair is ONE interface (Cu15–18 = port13–16) with two connectors: the SFP face is a combo jack, not a second slot; DMZ is Cu19
   jacks.push(...field(4,{x0:-30,y0:-11,pitch:12,rowGap:12,block:4,blockGap:0,w:10,h:8,type:'rj45',conn:'RJ45',name:n=>`port${12+n} · RJ-45/SFP shared media (one interface: RJ-45 or the SFP beside it)`,slot:n=>`Cu${14+n}`}).map((j,i):Jack=>({...j,legend:String(13+i)})));
   jacks.push(...cages(4,{x0:-4,y0:-10.5,pitch:12,rowGap:12,w:10,h:7,type:'sfp',conn:'SFP',name:i=>`port${12+i} · SFP face of the shared-media interface (RJ-45 ${12+i} or this SFP, not both)`,slot:()=>undefined}).map((j,i):Jack=>({...j,legend:String(13+i),combo:`Cu${15+i}`})));
   jacks.push(...cages(4,{x0:24,y0:-10.5,pitch:12,rowGap:12,w:10,h:7,type:'sfp',conn:'SFP',name:i=>`port${16+i}`,slot:i=>`Fo${1+i}`}).map((j,i):Jack=>({...j,legend:String(17+i)})));
   jacks.push(...cages(2,{x0:54,y0:-10.5,pitch:12,rowGap:12,w:10,h:7,type:'sfp',conn:'SFP+',name:i=>`x${i}`,slot:i=>i===1?'Fo1':'Fo10'}));
   return rack({u:1,body:'#2f3236',bezel:'#50555a',ink:'#f2f5f6',brand:'Fortinet',model:'FortiGate 100F',view:'Front',jacks,extras:[...leds(90,3),{kind:'text',x:110,y:-6,w:50,h:12,text:'FORTINET'}],
    // Rear (FortiGate 100F data sheet: "dual built-in non-hot swappable power supplies"): two IEC C14 inlets, fixed fan
    // vents and the ground point — no PSU or fan modules.
    rearFull:true,rearJacks:[{x:110,y:-5,w:9,h:9,type:'blank',conn:'management',label:'PSU 1 · C14 AC inlet (built-in, not hot-swappable)'},{x:130,y:-5,w:9,h:9,type:'blank',conn:'management',label:'PSU 2 · C14 AC inlet (built-in, not hot-swappable)'}],
    rearExtras:[{kind:'vent',x:-150,y:-14,w:90,h:28,label:'Fixed fan exhaust'},{kind:'vent',x:-40,y:-14,w:90,h:28,label:'Fixed fan exhaust'},{kind:'ground',x:150,y:-3,w:6,h:6,fill:'#b87333',text:'⏚'},{kind:'text',x:62,y:-4,w:40,h:7,text:'⊙ AIR F→B',label:'Airflow: exhaust at the rear'}],
    rearNote:'Rear: two built-in (non-hot-swappable) AC inputs on IEC C14 inlets and fixed fans (FortiGate 100F data sheet).',note:'Front: wan1/wan2, mgmt, dmz, ha1/ha2, 16 × GE internal, 8 × GE SFP (4 shared with ports 13–16), 2 × 10G SFP+ (FortiLink). The DMZ port is drawn as a dedicated port (not a lab data slot); shared-port behaviour is simplified.'});
  }
  case 'r660':{
   const jacks:Jack[]=[
    {x:-96,y:4,w:10,h:8,type:'rj45',conn:'management',label:'iDRAC dedicated',slot:'Cu1'},
    {x:-78,y:4,w:10,h:8,type:'rj45',conn:'RJ45',label:'LOM port 1',slot:'Cu2'},{x:-65,y:4,w:10,h:8,type:'rj45',conn:'RJ45',label:'LOM port 2'},
    {x:-30,y:4.5,w:12,h:7,type:'sfp',conn:'SFP28',label:'OCP NIC port 1 (SFP28)',slot:'Fo1'},{x:-15,y:4.5,w:12,h:7,type:'sfp',conn:'SFP28',label:'OCP NIC port 2 (SFP28)'},
    {x:10,y:5,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0'},{x:22,y:4,w:14,h:7,type:'blank',conn:'USB',label:'VGA'},{x:40,y:5,w:8,h:5,type:'usb',conn:'USB',label:'USB 2.0'},
   ];
   // Rear per Dell R660 ISM "Rear view of the system": BOSS-N1 (1), PSU 1 (2), risers (3/5), System ID button (4), PSU 2 (6),
   // VGA (7), USB 2.0 (8), USB 3.0 (9), iDRAC9 (10), OCP NIC (11), LOM NIC ports (12).
   const extras:Extra[]=[{kind:'psu',x:-166,y:-18,w:44,h:36,fill:'#8d969c',text:'PSU 1'},{kind:'psu',x:122,y:-18,w:44,h:36,fill:'#8d969c',text:'PSU 2'},{kind:'module',x:-38,y:1,w:44,h:14,fill:'#3d4349',text:'',label:'OCP 3.0 NIC slot'},
    {kind:'module',x:-120,y:1,w:20,h:15,fill:'#2b3034',text:'BOSS',label:'BOSS-N1 boot module (2 × M.2 NVMe, hot-plug)'},{kind:'button',x:56,y:5,w:5,h:5,fill:'#5c97db',label:'System ID button (rear)'}];
   for(let i=0;i<3;i++)extras.push({kind:'module',x:-110+i*60,y:-18,w:54,h:15,fill:'#2b3034',text:`Slot ${i+1}`});
   return rack({u:1,body:'#33383d',bezel:'#50575d',ink:'#e9eef0',brand:'Dell',model:'PowerEdge R660 · rear',view:'Rear I/O',jacks,extras,note:'Rear (Dell R660 ISM): BOSS-N1, PSU 1 / PSU 2, three low-profile PCIe slots, VGA, USB 2.0 + USB 3.0, iDRAC9, System ID button, OCP 3.0 NIC and LOM ports. Card population is an example build.'});
  }
  case 'dl380-g11':{
   const jacks:Jack[]=[
    {x:-100,y:22,w:10,h:8,type:'rj45',conn:'management',label:'iLO dedicated',slot:'Cu1'},
    ...[1,2,3,4].map((i):Jack=>({x:-80+(i-1)*12,y:22,w:10,h:8,type:'rj45',conn:'RJ45',label:`OCP 1GbE BASE-T port ${i} (example)`,slot:i===1?'Cu2':undefined})),
    {x:-6,y:22.5,w:12,h:7,type:'sfp',conn:'SFP28',label:'PCIe 10/25GbE SFP28 port 1 (example)',slot:'Fo1'},{x:9,y:22.5,w:12,h:7,type:'sfp',conn:'SFP28',label:'PCIe 10/25GbE SFP28 port 2 (example)'},
    {x:34,y:23,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0 (1)'},{x:46,y:22,w:14,h:7,type:'blank',conn:'USB',label:'VGA'},
    {x:34,y:32,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0 (2)'},{x:46,y:32,w:14,h:7,type:'blank',conn:'USB',label:'Serial port (optional)',legend:'SER'},
   ];
   // Rear per HPE DL380 Gen11 QuickSpecs "Rear View – Standard": primary riser slots 1–3, secondary 4–6, tertiary 7–8, two OCP 3.0
   // slots, 2 × USB 3.0, VGA, optional serial, iLO, UID LED, optional NS204i-u boot device, PSU 1 and 2.
   const extras:Extra[]=[{kind:'psu',x:110,y:-40,w:56,h:38,fill:'#a2abb1',text:'PSU 1'},{kind:'psu',x:110,y:2,w:56,h:38,fill:'#a2abb1',text:'PSU 2'},
    {kind:'module',x:-86,y:17,w:56,h:18,fill:'#3d4349',text:'',label:'OCP 3.0 slot 1 (example 4 × 1GbE BASE-T)'},{kind:'module',x:64,y:17,w:40,h:18,fill:'#3d4349',text:'OCP 2',label:'OCP 3.0 slot 2 (empty)'},
    {kind:'led',x:-160,y:21,w:3,h:3,fill:'#3b82f6',label:'UID'},{kind:'button',x:-153,y:20,w:5,h:5,fill:'#c9d1d6',label:'UID button'},{kind:'module',x:-160,y:30,w:44,h:10,fill:'#2b3034',text:'NS204i-u',label:'NS204i-u boot device (optional, 2 × M.2 RAID 1)'}];
   const riser=(n:number,x:number,slots:number[])=>slots.forEach((s,k)=>extras.push({kind:'module',x,y:-40+k*(slots.length===3?17:25.5),w:82,h:slots.length===3?15:23,fill:'#4a5257',text:`PCIe slot ${s}`,label:`${['Primary','Secondary','Tertiary'][n]} riser · PCIe slot ${s}`}));
   riser(0,-160,[1,2,3]);riser(1,-72,[4,5,6]);riser(2,16,[7,8]);
   return rack({u:2,body:'#5d666c',bezel:'#7d868c',ink:'#f2f5f6',brand:'HPE',model:'ProLiant DL380 Gen11 · rear',view:'Rear I/O',jacks,extras,note:'Rear (HPE QuickSpecs): 8 PCIe slots on three risers (primary 1–3, secondary 4–6, tertiary 7–8), two OCP 3.0 slots, 2 × USB 3.0, VGA, optional serial, iLO, UID LED, optional NS204i-u boot device, PSU 1/2. Card population is an example build; PSU position approximated.'});
  }
  case 'optiplex-7010t':
   return {w:96,h:190,u:0,shape:'tower',body:'#2c3135',bezel:'#4a5257',ink:'#e9eef0',brand:'Dell',model:'OptiPlex 7010 Tower · rear',view:'Rear I/O',jacks:[
    {x:-12,y:-28,w:12,h:10,type:'rj45',conn:'RJ45',label:'NIC1 · Integrated RJ-45 Ethernet',slot:'Cu1'},
    {x:-30,y:-48,w:9,h:5,type:'usb',conn:'USB',label:'USB 3.2 Gen 1 (1)'},{x:-18,y:-48,w:9,h:5,type:'usb',conn:'USB',label:'USB 3.2 Gen 1 (2)'},{x:4,y:-48,w:16,h:7,type:'blank',conn:'USB',label:'DisplayPort'},
    {x:4,y:-38,w:16,h:7,type:'blank',conn:'USB',label:'HDMI 1.4b',legend:'HDMI'},{x:-30,y:-40,w:9,h:5,type:'usb',conn:'USB',label:'USB 2.0 (Smart Power On) (1)'},{x:-18,y:-40,w:9,h:5,type:'usb',conn:'USB',label:'USB 2.0 (Smart Power On) (2)'},
   ],extras:[{kind:'psu',x:-38,y:-88,w:76,h:30,fill:'#8d969c',text:'PSU'},{kind:'module',x:-38,y:0,w:76,h:70,fill:'#22272b',text:'3 × expansion slots',label:'Expansion card slots (3); optional video module (DP / HDMI 2.1 / VGA) and serial port not fitted'},{kind:'led',x:30,y:-48,w:4,h:4,fill:'#3fd27c'}],
    note:'Rear (Dell OptiPlex Tower 7010 owner\'s manual "Back"): RJ-45 GbE, DisplayPort 1.4a, HDMI 1.4b, 2 × USB 3.2 Gen 1, 2 × USB 2.0 with Smart Power On, PSU, 3 expansion slots. Optional serial / video module not drawn.'};
  case 'cw9166i':
   return {w:150,h:150,u:0,shape:'ap',body:'#f4f6f7',bezel:'#c8d0d4',ink:'#1f2a2f',brand:'Cisco',model:'Catalyst CW9166I',view:'Ceiling AP',jacks:[{x:-6,y:62,w:12,h:9,type:'rj45',conn:'RJ45',label:'GigabitEthernet0 · mGig Ethernet (PoE in)',slot:'Cu1'},{x:-30,y:62,w:9,h:7,type:'rj45',conn:'management',label:'Console port (service)'},{x:18,y:63,w:10,h:6,type:'blank',conn:'management',label:'DC power input (optional; PoE normally)'}],extras:[{kind:'led',x:-3,y:-3,w:6,h:6,fill:'#3fd27c'}],note:'PoE power is assumed on; Wi-Fi radios are not simulated.'};
  case 'ap-635':
   return {w:150,h:150,u:0,shape:'disk',body:'#f4f6f7',bezel:'#c8d0d4',ink:'#1f2a2f',brand:'HPE Aruba',model:'AP-635',view:'Ceiling AP',jacks:[{x:-6,y:62,w:12,h:9,type:'rj45',conn:'RJ45',label:'eth0 · E0 Ethernet 2.5 GbE (802.3bt PoE in)',slot:'Cu1'},{x:8,y:62,w:12,h:9,type:'rj45',conn:'RJ45',label:'eth1 · E1 Ethernet 2.5 GbE (PoE/data failover)',slot:'Cu2'},{x:-30,y:63,w:9,h:6,type:'usb',conn:'USB',label:'Console (USB, service)'},{x:24,y:63,w:10,h:6,type:'blank',conn:'management',label:'DC power input (optional; PoE normally)'}],extras:[{kind:'led',x:-3,y:-3,w:6,h:6,fill:'#3fd27c'}],note:'802.3bt Class 5 PD (runs restricted on 802.3at). E1 is the second 2.5 GbE port for hitless PoE/data failover. Wi-Fi radios are not simulated.'};
  case 'cp-8841':
   return {w:160,h:120,u:0,shape:'phone',body:'#2b2f33',bezel:'#4b5156',ink:'#e9eef0',brand:'Cisco',model:'IP Phone 8841',view:'Desk phone',jacks:[{x:58,y:20,w:11,h:9,type:'rj45',conn:'RJ45',label:'SW · network port',slot:'Cu1'},{x:58,y:34,w:11,h:9,type:'rj45',conn:'RJ45',label:'PC · PC port',slot:'Cu2'},{x:58,y:6,w:9,h:6,type:'blank',conn:'management',label:'Power cube input (optional; PoE normally)'}],extras:[{kind:'led',x:62,y:-50,w:5,h:3,fill:'#e0473a'}],note:'PoE power is assumed on; voice VLAN is taught as an access VLAN.'};
 }
 if(d.kind==='switch'){
  // Catalyst C9300-48P: 48 × 1G RJ-45 in four blocks of 12 (odd top, even bottom) + C9300-NM-8X module.
  const rj=field(48,{x0:-126,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:n=>`Gi1/0/${n}`,slot:cu4});
  const up=cages(8,{x0:119,y0:-9,pitch:10.5,rowGap:10.5,w:9,h:6.4,type:'sfp',conn:'SFP+',name:i=>`Te1/1/${i}`,slot:fo2});
  return rack({u:1,body:'#1f2327',bezel:'#3a4047',ink:'#e9eef0',brand:'Cisco',model:'C9300-48P',view:'Front',jacks:[...rj,...up,...C9300_FRONT_USB],extras:[{kind:'module',x:116,y:-13,w:46,h:27,fill:'#2b3035'},...C9300_LEDS],...c9300Rear(STACK_FAMILY['c9300-48p'],'PWR-C1-715WAC-P','FAN-T1')});
 }
 if(d.kind==='router'){
  // Catalyst 8300-2N2S-4T2X (2RU): two NIM + two SM bays, 4 × 1G RJ-45, 2 × 10G SFP+.
  // C8300 HIG Table 3: stacked pairs, even on top — 0/0/0 + 0/0/2 on the upper row, 0/0/1 + 0/0/3 below; 10G 0/0/4 over 0/0/5
  const jacks:Jack[]=[0,1,2,3].map(i=>({x:30+Math.floor(i/2)*13,y:i%2?22:11,w:10,h:8,type:'rj45' as const,conn:'RJ45' as const,label:`GigabitEthernet0/0/${i}`,slot:i<2?`Cu${i+1}`:undefined}));
  [4,5].forEach((n,i)=>jacks.push({x:62,y:i?23:12,w:11,h:7,type:'sfp',conn:'SFP+',label:`TenGigabitEthernet0/0/${n}`,slot:`Fo${i+1}`}));
  // I/O side service ports (C8300 hardware installation guide, Figure 3 / Table 3): USB-A 3.0 (USB 0), RJ-45 console,
  // micro-USB console and USB-C 3.0 (USB 1).
  jacks.push({x:-62,y:23,w:8,h:4,type:'usb',conn:'USB',label:'USB 0 · Type-A 3.0'},{x:-50,y:20,w:10,h:8,type:'rj45',conn:'management',label:'CON · RJ-45 console'},{x:-36,y:23,w:5,h:3,type:'usb',conn:'USB',label:'Micro-USB console'},{x:-27,y:23,w:6,h:3,type:'usb',conn:'USB',label:'USB 1 · Type-C 3.0'});
  return rack({u:2,body:'#2b3036',bezel:'#474e55',ink:'#e9eef0',brand:'Cisco',model:'C8300-2N2S-4T2X',view:'Front',jacks,extras:[{kind:'module',x:-160,y:-38,w:150,h:30,fill:'#3a4048',text:'SM 1'},{kind:'module',x:-2,y:-38,w:150,h:30,fill:'#3a4048',text:'SM 2'},{kind:'module',x:-160,y:-2,w:84,h:22,fill:'#363c43',text:'NIM 1'},{kind:'module',x:-70,y:-2,w:84,h:22,fill:'#363c43',text:'NIM 2'},{kind:'led',x:150,y:20,w:3,h:3,fill:'#3fd27c'}]});
 }
 if(d.kind==='firewall'){
  // Firepower 1100 HIG: no connectors or LEDs on the front. Rear panel callouts left to right: power switch, inlet, management, SFP 9–12,
  // USB-A, USB mini-B and RJ-45 console, data ports 1–8 (left to right, top to bottom), LEDs, reset, SSD. Jack order keeps the slot ids.
  const jacks:Jack[]=[];
  for(let i=1;i<=8;i++)jacks.push({x:18+((i-1)%4)*13,y:i<=4?-11:0,w:10,h:8,type:'rj45',conn:'RJ45',label:`Ethernet1/${i}`,slot:i<=2?`Cu${i}`:undefined});
  for(let i=1;i<=4;i++)jacks.push({x:-76+((i-1)%2)*14,y:i<=2?-10.5:0.5,w:11,h:7,type:'sfp',conn:'SFP',label:`Ethernet1/${i+8}`,slot:i===1?'Fo1':undefined});
  jacks.push({x:-98,y:-6,w:10,h:8,type:'rj45',conn:'management',label:'Management1/1'},{x:-10,y:-6,w:10,h:8,type:'rj45',conn:'management',label:'Console'},{x:-40,y:-4,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0 Type-A'},{x:-25,y:-3,w:5,h:3,type:'usb',conn:'USB',label:'USB mini-B console'},{x:-134,y:-6,w:11,h:10,type:'blank',conn:'management',label:'AC power inlet · internal fixed 250 W PSU (C14)'});
  return rack({u:1,body:'#1d2024',bezel:'#3d4248',ink:'#e9eef0',brand:'Cisco',model:'Secure Firewall 1140',view:'Rear I/O',jacks,extras:[{kind:'button',x:-150,y:-5,w:7,h:7,fill:'#c9d1d6',label:'Power switch'},...['PWR','STATUS','ACTIVE','SSD'].map((label,i):Extra=>({kind:'led',x:78,y:-12+i*6,w:3,h:3,fill:'#3fd27c',label})),{kind:'button',x:91,y:7,w:3,h:3,fill:'#c9d1d6',label:'RESET'},{kind:'module',x:98,y:-10,w:50,h:20,fill:'#2b3035',text:'',label:'SSD bay (200 GB, field-replaceable)'}],
   otherFace:{view:'Front · no ports',extras:[{kind:'vent',x:-150,y:-12,w:300,h:24}],note:'Front: vents only. Every port, LED and the power inlet are on the rear (Cisco Firepower 1100 hardware guide); air flows from the port side to this side.'},
   note:'Ports, LEDs, console, SSD bay and the power inlet are all on the rear; the front has none (Cisco Firepower 1100 hardware guide). One fixed fan and one fixed AC supply.'});
 }
 if(d.kind==='server'){
  // PowerEdge R760 rear (Dell R760 ISM "Rear view of the system", Figure 1), seen from the rear. Top row: riser 1 (slots 1–2), BOSS
  // module, riser 2 (slots 3, 6), riser 3 (slots 4–5), VGA, riser 4 (slots 7–8). Bottom row: PSU 1, LOM NIC ports, OCP 3.0 NIC,
  // System ID button, iDRAC9, USB 3.0, USB 2.0, PSU 2. Jack order (iDRAC, LOM 1/2, OCP 1/2) keeps the established slot ids.
  const jacks:Jack[]=[
   {x:-2,y:16,w:10,h:8,type:'rj45',conn:'management',label:'iDRAC dedicated',slot:'Cu1'},
   {x:-104,y:16,w:10,h:8,type:'rj45',conn:'RJ45',label:'LOM port 1',slot:'Cu2'},
   {x:-91,y:16,w:10,h:8,type:'rj45',conn:'RJ45',label:'LOM port 2'},
   {x:-66,y:17,w:12,h:7,type:'sfp',conn:'SFP28',label:'OCP NIC port 1 (SFP28)',slot:'Fo1'},
   {x:-51,y:17,w:12,h:7,type:'sfp',conn:'SFP28',label:'OCP NIC port 2 (SFP28)'},
   {x:14,y:17,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0'},{x:26,y:17,w:8,h:5,type:'usb',conn:'USB',label:'USB 2.0'},{x:56,y:-26,w:14,h:7,type:'blank',conn:'USB',label:'VGA'},
  ];
  const extras:Extra[]=[{kind:'psu',x:-166,y:2,w:56,h:38,fill:'#8d969c',text:'PSU 1',label:'PSU 1 (primary)'},{kind:'psu',x:110,y:2,w:56,h:38,fill:'#8d969c',text:'PSU 2',label:'PSU 2 (secondary)'},
   {kind:'module',x:-72,y:10,w:50,h:22,fill:'#3d4349',text:'OCP 3.0',label:'OCP 3.0 NIC card (optional)'},{kind:'button',x:-14,y:17,w:5,h:5,fill:'#5c97db',label:'System ID button (rear)'},
   {kind:'module',x:-110,y:-40,w:16,h:38,fill:'#2b3034',text:'BOSS',label:'BOSS-N1 boot module (rear)'}];
  const slot=(s:number,riser:number,x:number)=>extras.push({kind:'module',x,y:-40,w:24,h:38,fill:'#2b3034',text:`Slot ${s}`,label:`Riser ${riser} · PCIe slot ${s}`});
  slot(1,1,-166);slot(2,1,-138);slot(3,2,-88);slot(6,2,-60);slot(4,3,-28);slot(5,3,0);slot(7,4,110);slot(8,4,138);
  return rack({u:2,body:'#33383d',bezel:'#50575d',ink:'#e9eef0',brand:'Dell',model:'PowerEdge R760 · rear',view:'Rear I/O',jacks,extras,
   note:'Rear (Dell R760 ISM): 8 PCIe slots on four risers (1: slots 1–2, 2: 3 and 6, 3: 4–5, 4: 7–8), BOSS-N1, VGA, PSU 1 / PSU 2, USB 2.0 + USB 3.0, iDRAC9, System ID button, OCP 3.0 NIC and LOM ports. Card population is an example build.'});
 }
 if(d.kind==='patch'){
  const jacks:Jack[]=[];
  for(let i=1;i<=24;i++)jacks.push({x:-132+(i-1)*11.2+Math.floor((i-1)/6)*4,y:-4,w:9,h:8,type:'lc',conn:'LC',label:`LC ${String(i).padStart(2,'0')}`,slot:i<=2?`Fo${i}`:undefined});
  return rack({u:1,body:'#1c1f22',bezel:'#3b4045',ink:'#e9eef0',brand:'Corning',model:'CCH-01U · 24 LC',view:'Front',jacks,extras:[]});
 }
 // Precision 5680 laptop (no RJ-45 on the chassis) with the simulated USB-C Ethernet adapter.
 return {w:170,h:104,u:0,shape:'laptop',body:'#c7cdd2',bezel:'#9aa3aa',ink:'#1f2a2f',brand:'Dell',model:'Precision 5680 · 16-inch laptop',view:'Laptop',jacks:[{x:72,y:36,w:11,h:9,type:'rj45',conn:'RJ45',label:'NIC1 · USB-C Ethernet adapter (simulated)',slot:'Cu1',simulated:true},{x:-84,y:36,w:9,h:6,type:'usb',conn:'USB',label:'USB-C power (Thunderbolt 4)'}],extras:[{kind:'screen',x:-62,y:-50,w:124,h:76},{kind:'led',x:-60,y:34,w:3,h:3,fill:'#f4f6f7'}]};
}

/* Full port maps: every faceplate data jack is a simulator slot. Jacks that already carried a slot keep it
   (old saves keep their meaning); every other data jack gets the next Cu (RJ-45) or Fo (cage/LC) index in
   panel order. Management/console/USB jacks stay non-data, except a server's dedicated BMC NIC. */
const isDataJack=(j:Jack,kind:D['kind'])=>(j.type==='sfp'&&j.conn!=='management' /* a WLC's redundancy SFP is a service port */)||j.type==='qsfp'||j.type==='lc'||(j.type==='rj45'&&(j.conn==='RJ45'||(kind==='server'&&j.conn==='management'&&!/console/i.test(j.label))));
function assignSlots(jacks:Jack[],kind:D['kind']):Jack[]{
 const max=(pre:string)=>Math.max(0,...jacks.map(j=>j.slot?.startsWith(pre)?Number(j.slot.slice(2)):0));
 let cu=max('Cu'),fo=max('Fo');
 return jacks.map(j=>j.slot||j.simulated||j.combo||!isDataJack(j,kind)?j:{...j,slot:j.type==='rj45'?`Cu${++cu}`:`Fo${++fo}`});
}
const slotCache=new Map<string,readonly string[]>();
/** Every simulated slot of a model in faceplate order (slot ids stay stable; legacy-only slots not on the panel go last). */
export function panelSlots(d:D,base:readonly string[]):readonly string[]{
 const k=`${d.kind}|${d.reference??''}|${d.modelKey??''}|${modSig(d)}`;let hit=slotCache.get(k);
 if(!hit){const sp=panelSpec(d),onPanel=[...new Set([...sp.jacks,...(sp.rearJacks??[])].map(j=>j.slot).filter((s):s is string=>Boolean(s)))];hit=modSig(d)?onPanel:[...onPanel,...base.filter(s=>!onPanel.includes(s))];
  // The OOB management jack (Mgmt0) is listed last so data-port pickers (quick link, planners) never land on it first.
  if(hit.includes('Mgmt0'))hit=[...hit.filter(x=>x!=='Mgmt0'),'Mgmt0'];slotCache.set(k,hit);}
 return hit;
}
/** Patch-panel through-run partner: LC adapters pair Fo1↔Fo2, Fo3↔Fo4 … (front jumper ↔ trunk side). */
/** A patch panel's odd/even ports are the two sides of one through-run (Fo1↔Fo2, Cu1↔Cu2 …). */
export const patchPartner=(port:string)=>{const m=port.match(/^(Cu|Fo)(\d+)$/),n=Number(m?.[2]);return m&&Number.isInteger(n)&&n>0?`${m[1]}${n%2?n+1:n-1}`:undefined;};
/** Polatis 7000n all-optical cross-connect partner: looks up `port`'s CLI label (e.g. OPT-1) in `net.ocsMap` (default OPT-1↔OPT-17, OPT-2↔OPT-18) in either direction. */
export function ocsPartner(d:D&{net?:{ocsMap?:Record<string,string>}},port:string):string|undefined{
 if(d.modelKey!=='polatis-7000n')return undefined;
 const s=panelSpec(d),j=s.jacks.find(x=>x.slot===port),nm=(j?.label.split(' · ')[0]??port).toUpperCase();
 const m=d.net?.ocsMap??{'OPT-1':'OPT-17','OPT-2':'OPT-18'};
 const peer=m[nm]??Object.entries(m).find(([,v])=>v.toUpperCase()===nm)?.[0];if(!peer)return undefined;
 return s.jacks.find(x=>x.label.split(' · ')[0].toUpperCase()===peer.toUpperCase())?.slot;
}
/** The device has a real RJ-45 out-of-band management jack (board slot Mgmt0, CLI name mgmtCliName). */
export const hasMgmtPort=(d:D)=>['switch','router','firewall'].includes(d.kind)&&Boolean(jackFor(d,'Mgmt0'));
export function jackFor(d:D,slot:string){const s=panelSpec(d);return s.jacks.find(j=>j.slot===slot)??s.rearJacks?.find(j=>j.slot===slot);}
/** The jack of a slot only if it sits on the face being drawn (rear ports never get a box on the front view). */
export function faceJack(d:D,slot:string,side?:PanelSide):Jack|undefined{return panelSpec(d,side?{side}:undefined).jacks.find(j=>j.slot===slot);}
/** Click/highlight box for a port on a face: generous (≥ 14 units) where space allows, clamped to half the gap to the
    nearest neighbour so it never covers the next port. */
export function portHitBox(d:D,slot:string,side?:PanelSide):{x:number;y:number;w:number;h:number}|undefined{
 const s=panelSpec(d,side?{side}:undefined),j=s.jacks.find(x=>x.slot===slot);if(!j)return;
 const cx=j.x+j.w/2,cy=j.y+j.h/2;let hx=Math.max(7,j.w/2+2.5),hy=Math.max(7,j.h/2+2.5);
 for(const o of s.jacks){if(o===j)continue;const ox=o.x+o.w/2,oy=o.y+o.h/2,dx=Math.abs(ox-cx),dy=Math.abs(oy-cy);
  if(dy<(o.h+j.h)/2)hx=Math.min(hx,Math.max(j.w/2+.2,dx-o.w/2-.2));if(dx<(o.w+j.w)/2)hy=Math.min(hy,Math.max(j.h/2+.2,dy-o.h/2-.2));}
 return {x:cx-hx,y:cy-hy,w:hx*2,h:hy*2};
}
/** Center of a simulated port relative to the device center. */
/** CLI name of the out-of-band management port by platform (board slot Mgmt0). */
export function mgmtCliName(d:D,brand?:string):string{
 const m=d.modelKey??d.reference??'',b=(brand??panelSpec(d).brand).toLowerCase();
 if(/^fpr-/.test(m))return 'Management1/1';if(/^(c8300|c9800)/.test(m))return 'GigabitEthernet0';if(/nexus/.test(m))return 'mgmt0';
 if(/^asr-?9001/i.test(m))return 'MgmtEth0/RSP0/CPU0/0';if(/^(asr-?99|cisco-88)/i.test(m))return 'MgmtEth0/RP0/CPU0/0';
 if(m==='arista-7804r4')return 'Management1/1';if(/^(mx|srx|ptx)/.test(m))return 'fxp0';if(/^f5-/.test(m)||/f5/.test(b))return 'mgmt';
 return /cisco/.test(b)?'GigabitEthernet0/0':/arista/.test(b)?'Management1':/juniper/.test(b)?'em0':/aruba|hpe/.test(b)?'mgmt':/fortinet/.test(b)?'mgmt':/palo alto/.test(b)?'MGT':'eth0';
}
const MGMT_RE=/mgmt|management|\bem0\b|\bfxp0\b|\beth0\b|\bma1\b|\bmgt\b/i;
/** Give the real OOB management jack the board slot Mgmt0 (front jack if the model has one there, else the rear
    service strip), on managed switches, routers and firewalls that physically have one. */
function withMgmt(d:D,s:PanelSpec):Pick<PanelSpec,'jacks'|'rearJacks'>{
 const plain={jacks:s.jacks,...(s.rearJacks?{rearJacks:s.rearJacks}:{})};
 if(!['switch','router','firewall'].includes(d.kind)||s.u===0||s.shape!=='rack'||s.brand==='Ubiquiti'||noRearSvc(d))return plain;
 const isMg=(j:Jack)=>j.type==='rj45'&&MGMT_RE.test(j.label)&&!/console|serial/i.test(j.label);
 if([...s.jacks,...(s.rearJacks??[])].some(j=>isMg(j)&&j.slot))return plain; // an OOB jack already wired as a data slot (GB300 trays)
 const fi=s.jacks.findIndex(j=>isMg(j)&&j.conn==='management');
 if(fi>=0)return {...plain,jacks:s.jacks.map((j,i)=>i===fi?{...j,slot:'Mgmt0'}:j)};
 const ri=(s.rearJacks??[]).findIndex(j=>isMg(j));
 if(ri>=0)return {...plain,rearJacks:s.rearJacks!.map((j,i)=>i===ri?{...j,slot:'Mgmt0'}:j)};
 // Rear service strip position (beside the console), same place the generic rear drawing uses.
 const sy=-Math.min(s.h/2-3,15);
 return {...plain,rearJacks:[...(s.rearJacks??[]),{x:-6,y:sy,w:10,h:8,type:'rj45',conn:'management',label:`${mgmtCliName(d,s.brand)} · OOB management (RJ-45)`,slot:'Mgmt0'}]};
}
/** Front-panel port number from a jack label: ignores parenthetical notes and ' · ' suffixes ("Port 3 (GbE PoE+ 30 W)" → 3, "Ethernet15 (5G · PD)" → 15, "ge-0/0/7" → 7). */
export function frontPortNumber(label:string):number{const l=label.replace(/\([^)]*\)/g,'').split(' · ')[0].trim();const m=l.match(/(\d+)(?!.*\d)/);return m?Number(m[1]):NaN;}
export function faceplatePort(d:D,slot:string):[number,number]{const j=jackFor(d,slot);if(j)return [j.x+j.w/2,j.y+j.h/2];const s=isServicePort(slot)?servicePort(d as Device,slot):undefined;return s?[s.x,s.y]:[0,0];}

/* ───────────── Open Compute Project (OCP) data-center hardware ─────────────
   Port counts, cage classes and module structure follow the public OCP specs cited in references.ts.
   Exact millimetre placement is compressed so every cage stays clickable; jack labels use standard
   SONiC `Ethernet<lane>` names (`Ethernet0`, `Ethernet4`, …; `Ethernet128`, `Ethernet136` on 8-lane 400G/800G cages). */
type MetaSlots=Record<number,string>;
const sonicFixed=(port:number,lanes=4)=>`Ethernet${(port-1)*lanes}`;
const sonicWedge400=(port:number)=>port<=32?`Ethernet${(port-1)*4}`:`Ethernet${128+(port-33)*8}`;
const sonicMod=(mod:number,port:number,tag:string)=>`Ethernet${((mod-1)*16+port-1)*4} · ${tag}${mod}/${port}`;
/** Horizontal status-LED row; the decal writes the legend to the right of each LED. */
const ledRow=(x0:number,y:number,n:number,step=15):Extra[]=>Array.from({length:n},(_,i)=>({kind:'led',x:x0+i*step,y,w:3,h:3,fill:'#3fd27c'}));
/** 64 × OSFP in 2 RU as built: landscape cages in belly-to-belly pairs (upper cage right side up, lower one upside down —
    NVIDIA SN5000 user manual §6.7.2), 16 columns × 2 pairs. Ports 1–32 in the upper pair row (odd upper, even lower),
    33–64 in the lower pair row. 32 landscape OSFP (22.6 mm) cannot fit across a 19-inch face. */
function osfp64(name:(p:number)=>string,legendOf:(p:number)=>string,x0=-130,pitch=16.6):Jack[]{
 const out:Jack[]=[];
 for(let p=1;p<=64;p++){const pair=p<=32?0:1,k=(p-1)%32,col=Math.floor(k/2),lower=k%2===1;
  out.push({x:x0+col*pitch+Math.floor(col/8)*3,y:-36+pair*40+(lower?11.5:0),w:15.9,h:9.2,type:'qsfp',conn:'OSFP',label:name(p),legend:legendOf(p)});}
 return out;
}
const ledCol=(x:number,y0:number,n:number,step=6):Extra[]=>Array.from({length:n},(_,i)=>({kind:'led',x,y:y0+i*step,w:3,h:3,fill:'#3fd27c'}));
/** Column-paired cage grid (1 top, 2 below, 3 top …) with per-port name and slot. */
function grid(n:number,o:{x0:number;y0:number;pitch:number;rowGap:number;rows?:number;w:number;h:number;conn:Conn;name:(p:number)=>string;slots?:MetaSlots;first?:number}):Jack[]{
 const rows=o.rows??2;
 return Array.from({length:n},(_,k):Jack=>{const p=(o.first??1)+k,col=Math.floor(k/rows),row=k%rows;return {x:o.x0+col*o.pitch,y:o.y0+row*o.rowGap,w:o.w,h:o.h,type:'qsfp',conn:o.conn,label:o.name(p),slot:o.slots?.[p]};});
}
const mgmt=(x:number,y:number,vertical=true,prefix=''):Jack[]=>[
 {x,y,w:11,h:9,type:'rj45',conn:'management',label:`${prefix}eth0 · OOB management (RJ-45)`},
 {x:vertical?x:x+15,y:vertical?y+12:y,w:11,h:9,type:'rj45',conn:'management',label:`${prefix}Console · RS-232 (RJ-45)`},
 {x:vertical?x+1.5:x+30,y:vertical?y+24:y+2,w:8,h:5,type:'usb',conn:'USB',label:`${prefix}USB (recovery / image install)`},
];
const orv3=(p:Omit<PanelSpec,'w'|'shape'|'h'|'rackStandard'>):PanelSpec=>({w:ORV3_FACE_W,shape:'rack',h:p.u*ORV3_U_H,rackStandard:'orv3',...p});
const META_DARK={body:'#23272b',bezel:'#3d444a',ink:'#e9eef0'};

/** Simulator slots per Meta/OCP model, in board order. Exported so board.ts `ports(d)` stays in sync. */
export const META_SLOTS:Record<string,readonly string[]>={
 'gb300-power-shelf':[],
 'wedge100s-32x':['Fo1','Fo2','Fo3','Fo4','Fo5','Fo6','Fo7','Fo8'],
 'wedge400':['Fo1','Fo2','Fo3','Fo4','Fo5','Fo6','Fo7','Fo8'],
 'wedge400c':['Fo1','Fo2','Fo3','Fo4','Fo5','Fo6','Fo7','Fo8'],
 'minipack':['Fo1','Fo2','Fo3','Fo4','Fo5','Fo6','Fo7','Fo8'],
 'minipack2':['Fo1','Fo2','Fo3','Fo4','Fo5','Fo6','Fo7','Fo8'],
 'minipack3':['Fo1','Fo2','Fo3','Fo4','Fo5','Fo6','Fo7','Fo8'],
 'backpack':['Fo1','Fo2','Fo3','Fo4','Fo5','Fo6','Fo7','Fo8'],
 'arista-7368x4':['Fo1','Fo2','Fo3','Fo4','Fo5','Fo6','Fo7','Fo8'],
 'arista-7388x5':['Fo1','Fo2','Fo3','Fo4','Fo5','Fo6','Fo7','Fo8'],
 'yosemite-v3':['Fo1'],'tioga-pass':['Fo1'],'grand-teton':['Fo1','Fo2','Fo3'],'bryce-canyon':['Fo1','Fo2'],
 'orv3-power-shelf':[],'orv3-bbu-shelf':[],
};
const s4=(a:number,b:number):MetaSlots=>({[a]:'Fo1',[a+1]:'Fo2',[a+2]:'Fo3',[a+3]:'Fo4',[b]:'Fo5',[b+1]:'Fo6',[b+2]:'Fo7',[b+3]:'Fo8'});

/** Modular chassis with vertical PIMs (Minipack family): 8 PIMs × 16 cages, SCM strip below. */
function minipackSpec(gen:1|2):PanelSpec{
 const conn:Conn=gen===2?'QSFP56':'QSFP28',jacks:Jack[]=[],extras:Extra[]=[];
 for(let pim=1;pim<=8;pim++){
  const px=-156+(pim-1)*39;
  extras.push({kind:'module',x:px,y:-84,w:37,h:142,fill:gen===2?'#2b3138':'#2a2f34',text:`PIM ${pim}`});
  const slots:MetaSlots|undefined=pim===1?{1:'Fo1',2:'Fo2',3:'Fo3',4:'Fo4'}:pim===8?{1:'Fo5',2:'Fo6',3:'Fo7',4:'Fo8'}:undefined;
  for(let p=1;p<=16;p++){const col=(p-1)%2,row=Math.floor((p-1)/2);jacks.push({x:px+3+col*17,y:-70+row*15.5,w:14,h:11,type:'qsfp',conn,label:sonicMod(pim,p,'PIM'),module:`PIM${pim}`,slot:slots?.[p]});}
 }
 extras.push({kind:'module',x:-156,y:62,w:312,h:22,fill:'#1b1f23',text:''},...ledRow(-96,71,4,16),{kind:'text',x:20,y:66,w:120,h:14,text:gen===2?'MINIPACK2':'MINIPACK'});
 jacks.push(...mgmt(-150,67,false,'SCM '));
 return rack({u:4,...META_DARK,body:gen===2?'#1f2429':'#22272c',brand:gen===2?'Celestica · OCP':'Edgecore · OCP',model:gen===2?'Minipack2 · 8 PIM × 16 × 200G QSFP56':'Minipack (AS8000) · 8 PIM × 16 × 100G QSFP28',view:'Front',jacks,extras,fans:gen===2?4:8,
  note:gen===2?'128 × 200G QSFP56 (PIM-16Q2) running SONiC. SCM management ports sit on the front strip; fan trays and PSUs are at the rear.':'128 × 100G QSFP28 across 8 hot-swap PIMs (Edgecore AS8000 / OCP Minipack) running SONiC. SCM ports are on the front strip; fan trays and PSUs are at the rear.'});
}

function metaSpec(m:string|undefined):PanelSpec|undefined{
 switch(m){
  case 'wedge100s-32x':{
   const jacks=[...mgmt(-160,-19),...grid(32,{x0:-134,y0:-15,pitch:18.4,rowGap:16,w:16,h:12,conn:'QSFP28',name:p=>sonicFixed(p,4),slots:s4(1,29)})];
   return rack({u:1,...META_DARK,body:'#1e2226',brand:'Edgecore · OCP',model:'Wedge 100BF-32X (AS7712-32X) · 32 × 100G QSFP28',view:'Front',jacks,extras:[{kind:'led',x:-147,y:-15,w:3,h:3,fill:'#3fd27c',label:'Power'},{kind:'led',x:-147,y:-9,w:3,h:3,fill:'#3fd27c',label:'Heartbeat'}],fans:5,
    note:'Open Compute 1RU ToR switch running SONiC (Ethernet0–Ethernet124). System LEDs: Power and Heartbeat; 4+1 redundant hot-swap fan modules and 2 hot-swap PSUs at the rear (Edgecore Wedge 100BF-32X / AS7712-32X datasheet).'});
  }
  case 'wedge400':{
   const jacks:Jack[]=[...mgmt(-161,-32),...grid(32,{x0:-136,y0:-20,pitch:12.4,rowGap:21,w:11,h:15,conn:'QSFP56',name:sonicWedge400,slots:{1:'Fo1',2:'Fo2',3:'Fo3',4:'Fo4'}}),
    ...grid(16,{x0:70,y0:-21,pitch:11.3,rowGap:22,w:10.4,h:17,conn:'QSFP-DD',name:sonicWedge400,first:33,slots:{33:'Fo5',34:'Fo6',35:'Fo7',36:'Fo8'}}),
    // Rackmon (OCP Wedge 400C spec): 3 × RJ-45 RS-485 to the rack power shelves/BBUs and 1 × RJ-45 GPIO, under the BMC ports.
    ...[1,2,3].map((n,i):Jack=>({x:i%2?-152:-164,y:i<2?4:16,w:10,h:9,type:'rj45',conn:'management',label:`Rackmon RS-485 ${n} (RJ-45, rack power monitoring)`,legend:`485-${n}`})),{x:-152,y:16,w:10,h:9,type:'rj45',conn:'management',label:'Rackmon GPIO (RJ-45)',legend:'GPIO'}];
   return rack({u:2,...META_DARK,body:'#1c2024',brand:'Edgecore · OCP',model:'Wedge 400 · 32 × 200G QSFP56 + 16 × 400G QSFP-DD',view:'Front',jacks,extras:[...ledCol(-147,-32,4,7),{kind:'text',x:-164,y:28,w:26,h:6,text:'RACKMON'},{kind:'text',x:-130,y:24,w:80,h:12,text:'WEDGE 400'},{kind:'text',x:70,y:24,w:90,h:12,text:'400G QSFP-DD UPLINKS'}],fans:4,
    note:'2RU OCP ToR switch running SONiC: 32 × QSFP56 downlinks (Ethernet0–Ethernet124) and 16 × QSFP-DD uplinks (Ethernet128–Ethernet248) per the OCP Wedge 400 spec; BMC console, OOB GE, USB and Rackmon RS-485.'});
  }
  case 'minipack':return minipackSpec(1);
  case 'minipack2':return minipackSpec(2);
  case 'backpack':{
   const jacks:Jack[]=[],extras:Extra[]=[];
   for(let lc=1;lc<=8;lc++){
    const y=-170+(lc-1)*40;extras.push({kind:'module',x:-160,y,w:320,h:37,fill:'#2a3036',text:''},{kind:'text',x:-158,y:y+2,w:18,h:8,text:`LC${lc}`});
    const slots:MetaSlots|undefined=lc===1?{1:'Fo1',2:'Fo2',3:'Fo3',4:'Fo4'}:lc===8?{1:'Fo5',2:'Fo6',3:'Fo7',4:'Fo8'}:undefined;
    for(let p=1;p<=16;p++)jacks.push({x:-138+(p-1)*18.6,y:y+13,w:15,h:12,type:'qsfp',conn:'QSFP28',label:sonicMod(lc,p,'LC'),module:`LC${lc}`,slot:slots?.[p]});
   }
   extras.push({kind:'module',x:-160,y:152,w:266,h:20,fill:'#1b1f23',text:'',label:'System control module (SCM · x86 microserver)'},...ledRow(-100,160,4,16),{kind:'text',x:20,y:155,w:80,h:14,text:'OMP800'},
    {kind:'module',x:110,y:154,w:48,h:16,fill:'#2a3036',text:'CMM',label:'Chassis management module (CMM · chassis BMC: fans, PSUs, card power)'});
   jacks.push(...mgmt(-154,156,false,'SCM '));
   return rack({u:8,...META_DARK,brand:'Edgecore · OCP',model:'Backpack (OMP800) · 8 line cards × 16 × 100G QSFP28',view:'Front',jacks,extras,fans:4,
    note:'8RU modular OCP fabric switch (Edgecore OMP800) running SONiC: 8 × 16-port 100G line cards, 4 rear fabric cards, System Control Module (SCM) and Chassis Management Module (CMM).'});
  }
  case 'arista-7368x4':{
   const jacks:Jack[]=[],extras:Extra[]=[];
   for(let card=1;card<=8;card++){
    const cx=card%2?-156:6,cy=-84+Math.floor((card-1)/2)*38;
    extras.push({kind:'module',x:cx,y:cy,w:150,h:36,fill:'#2e3439',text:''},{kind:'text',x:cx+1,y:cy+1,w:8,h:5,text:String(card)});
    const slots:MetaSlots|undefined=card===1?{1:'Fo1',2:'Fo2',3:'Fo3',4:'Fo4'}:card===8?{1:'Fo5',2:'Fo6',3:'Fo7',4:'Fo8'}:undefined;
    jacks.push(...grid(16,{x0:cx+10,y0:cy+6,pitch:17.5,rowGap:14,w:14,h:11,conn:'QSFP28',name:p=>`Ethernet${card}/${p}/1`,slots}));
   }
   extras.push({kind:'module',x:-156,y:70,w:312,h:16,fill:'#1b1f23',text:''},...ledRow(-100,76,4,18),{kind:'text',x:40,y:72,w:100,h:12,text:'ARISTA 7368X4'});
   jacks.push(...mgmt(-150,73,false,'Ma1 / '));
   return rack({u:4,body:'#2a2e33',bezel:'#474e55',ink:'#eef2f4',brand:'Arista',model:'7368X4 · 8 × 7368X4-16C (16 × 100G QSFP28)',view:'Front',jacks,extras,fans:5,
    note:'4RU modular OCP-class fabric switch. Drawn with 16 × 100G linecards; 200G/400G linecards exist. Arista EOS names (EthernetX/Y/1) are used here.'});
  }
  case 'yosemite-v3':{
   const extras:Extra[]=[];
   for(let i=0;i<4;i++)extras.push({kind:'module',x:-182+i*62,y:-88,w:58,h:150,fill:'#2b3137',text:`Delta Lake ${i+1}`});
   extras.push({kind:'module',x:70,y:-30,w:110,h:34,fill:'#173c33',text:'OCP NIC 3.0 · multi-host'},{kind:'module',x:70,y:12,w:110,h:24,fill:'#2a2f34',text:'Baseboard / BMC'},...ledRow(74,70,2,18),{kind:'vent',x:70,y:44,w:110,h:20});
   const jacks:Jack[]=[{x:150,y:-24,w:20,h:14,type:'qsfp',conn:'QSFP28',label:'eth0 · OCP 3.0 multi-host NIC (4 hosts share this port)',slot:'Fo1'},{x:-180,y:70,w:8,h:5,type:'usb',conn:'USB',label:'OCP debug card USB'}];
   return orv3({u:4,body:'#30363b',bezel:'#4d555c',ink:'#eef2f4',brand:'OCP',model:'Yosemite V3 sled · 4 × Delta Lake 1S',view:'Front I/O',jacks,extras,fans:4,
    note:'Front-serviced ORv3 multi-host sled. Four Delta Lake 1S server cards share one OCP NIC 3.0 port; sled height and NIC speed are illustrative.'});
  }
  case 'tioga-pass':{
   const jacks:Jack[]=[{x:40,y:-12,w:20,h:14,type:'qsfp',conn:'QSFP28',label:'eth0 · OCP mezzanine NIC (QSFP28)',slot:'Fo1'},{x:70,y:-10,w:8,h:5,type:'usb',conn:'USB',label:'USB'},{x:84,y:-11,w:14,h:7,type:'blank',conn:'USB',label:'OCP debug header'}];
   return orv3({u:2,body:'#30363b',bezel:'#4d555c',ink:'#eef2f4',brand:'OCP',model:'Tioga Pass · 2S Xeon',view:'Front I/O',jacks,extras:[{kind:'module',x:-182,y:-38,w:100,h:76,fill:'#2a2f34',text:'PCIe riser'},{kind:'module',x:-76,y:-38,w:100,h:76,fill:'#2a2f34',text:'M.2 / boot'},{kind:'module',x:30,y:-24,w:110,h:30,fill:'#173c33',text:''},...ledRow(120,24,2,18),{kind:'vent',x:-182,y:30,w:200,h:8}],fans:4,
    note:'Dual-socket Open Rack compute sled. Shown in an ORv3 bay; mezzanine NIC speed is illustrative.'});
  }
  case 'grand-teton':{
   const jacks:Jack[]=[{x:-176,y:96,w:20,h:14,type:'qsfp',conn:'QSFP56',label:'eth0 · frontend NIC (200G)',slot:'Fo1'},{x:170,y:100,w:8,h:5,type:'usb',conn:'USB',label:'OCP debug card USB (serial console)'}];
   for(let i=1;i<=8;i++)jacks.push({x:-120+(i-1)*36,y:96,w:22,h:16,type:'qsfp',conn:'QSFP-DD',label:`beth${i-1} · backend RDMA NIC ${i} (400G)`,slot:i===1?'Fo2':i===2?'Fo3':undefined});
   return orv3({u:8,body:'#2b3035',bezel:'#4b535a',ink:'#eef2f4',brand:'OCP',model:'Grand Teton · 8-GPU AI training',view:'Front I/O',jacks,
    extras:[{kind:'module',x:-182,y:-182,w:364,h:150,fill:'#1d2a24',text:'GPU tray · 8 × accelerator'},{kind:'module',x:-182,y:-26,w:364,h:110,fill:'#2a2f34',text:'CPU head node · 2S'},{kind:'module',x:-182,y:90,w:364,h:30,fill:'#173c33',text:''},...ledRow(-170,140,3,22),{kind:'vent',x:-182,y:150,w:364,h:26}],fans:4,
    note:'OCP 8-GPU AI training chassis: one backend RDMA NIC per GPU plus a frontend NIC in an Open Rack V3 bay.'});
  }
  case 'bryce-canyon':{
   const jacks:Jack[]=[{x:-150,y:52,w:20,h:14,type:'qsfp',conn:'QSFP28',label:'Compute slot 1 · OCP mezzanine NIC',slot:'Fo1'},{x:40,y:52,w:20,h:14,type:'qsfp',conn:'QSFP28',label:'Compute slot 2 · OCP mezzanine NIC',slot:'Fo2'},{x:-120,y:55,w:8,h:5,type:'usb',conn:'USB',label:'Slot 1 USB · OCP debug console'},{x:70,y:55,w:8,h:5,type:'usb',conn:'USB',label:'Slot 2 USB'}];
   return orv3({u:4,body:'#2d3338',bezel:'#4b535a',ink:'#eef2f4',brand:'OCP',model:'Bryce Canyon · 72 × 3.5″ HDD',view:'Front',jacks,
    extras:[{kind:'module',x:-182,y:-88,w:364,h:126,fill:'#24292e',text:'Drive drawer · 72 HDD (top-loaded)'},{kind:'module',x:-182,y:44,w:178,h:36,fill:'#173c33',text:''},{kind:'module',x:4,y:44,w:178,h:36,fill:'#173c33',text:''},...ledRow(130,86,2,18)],fans:4,
    note:'Storage chassis: two compute slots and SAS expanders under a pull-out 72-drive drawer.'});
  }
  case 'orv3-power-shelf':{
   const extras:Extra[]=[];for(let i=1;i<=6;i++)extras.push({kind:'psu',x:-184+(i-1)*52,y:-21,w:48,h:42,fill:'#9aa4ab',text:`PSU ${i}`});
   extras.push(...ledCol(132,-18,3,10));
   return orv3({u:1,body:'#3a4046',bezel:'#5b636a',ink:'#f2f5f6',brand:'OCP',model:'Open Rack V3 power shelf · 6 × PSU, 48 V busbar',view:'Front',jacks:[{x:150,y:-6,w:11,h:9,type:'rj45',conn:'management',label:'Shelf manager · RS-485/Modbus (RJ-45)'}],extras,fans:0,
    note:'AC→48 V DC rectifier shelf feeding the rear busbar. Power and Modbus telemetry are not simulated; it has no network data port.'});
  }
  case 'orv3-bbu-shelf':{
   const extras:Extra[]=[];for(let i=1;i<=6;i++)extras.push({kind:'module',x:-184+(i-1)*52,y:-21,w:48,h:42,fill:'#41606b',text:`BBU ${i}`});
   extras.push(...ledCol(132,-18,3,10));
   return orv3({u:1,body:'#3a4046',bezel:'#5b636a',ink:'#f2f5f6',brand:'OCP',model:'Open Rack V3 BBU shelf · 6 × Li-ion BBU',view:'Front',jacks:[{x:150,y:-6,w:11,h:9,type:'rj45',conn:'management',label:'Shelf manager · RS-485/Modbus (RJ-45)'}],extras,fans:0,
    note:'Battery backup on the 48 V busbar (ride-through on AC loss). Charge state is not simulated.'});
  }
 }
 return undefined;
}

/* ───────────── Additional catalog gear (v27) ─────────────
   Port counts, connectors and speeds follow each vendor's public datasheet (see references.ts `source`).
   Faceplate placement is compressed to the 2D face like the other models; notes mark approximations. */
/** Models whose simulator slots come only from their panel jacks (no legacy Cu1–Cu4/Fo1–Fo2 aliases). */
export const MODEL_SLOTS:Record<string,readonly string[]>={
 'archer-ax55':[],'nokia-g-010g-p':[],'udm-pro':[],'usw-pro-24-poe':[],'u6-pro':[],'c9300x-48hx':[],'cx6100-48g':[],'ex2300-48p':[],'fs-148f-poe':[],'fap-231f':[],
 'arista-7050cx3-32s':[],'arista-7280sr3-48yc8':[],'nexus-9336c-fx2':[],
};
const desk=(p:Omit<PanelSpec,'shape'|'u'>):PanelSpec=>({shape:'rack',u:0,...p});
function newSpec(m:string|undefined):PanelSpec|undefined{
 switch(m){
  case 'archer-ax55':{
   const lan=Array.from({length:4},(_,i):Jack=>({x:-40+i*16,y:-6,w:12,h:10,type:'rj45',conn:'RJ45',label:`LAN ${i+1} (1 GbE)`}));
   return desk({w:260,h:40,body:'#1d2024',bezel:'#3a3f44',ink:'#e9eef0',brand:'TP-Link',model:'Archer AX55 · Wi-Fi 6 AX3000 router',view:'Ports (back of unit)',
    jacks:[{x:-118,y:-5,w:9,h:8,type:'blank',conn:'management',label:'DC power input (12 V adapter)'},{x:-80,y:-4,w:10,h:6,type:'usb',conn:'USB',label:'USB 3.0 (storage / media sharing)'},{x:-62,y:-6,w:12,h:10,type:'rj45',conn:'RJ45',label:'WAN · Internet (1 GbE)'},...lan],
    extras:[{kind:'button',x:-102,y:-3,w:5,h:5,fill:'#c9d1d6',label:'POWER'},{kind:'button',x:32,y:-2,w:4,h:4,fill:'#c9d1d6',label:'RESET'},{kind:'button',x:44,y:-3,w:6,h:5,fill:'#c9d1d6',label:'WPS'},...ledRow(70,-1,3,16)],
    fans:0,note:'Desktop Wi-Fi 6 router: configure SSIDs, WPA2/WPA3 security, and WPS in Config → Wi-Fi & Wireless. Ports, speeds and buttons follow the TP-Link datasheet.'});
  }
  case 'nokia-g-010g-p':
   return desk({w:170,h:40,body:'#f2f4f5',bezel:'#c9d0d4',ink:'#1f2a2f',brand:'Nokia',model:'G-010G-P · GPON ONT',view:'Ports (back of unit)',
    jacks:[{x:-70,y:-6,w:12,h:12,type:'lc',conn:'PON',label:'PON · SC/APC (GPON 2.5G down / 1.25G up, class B+)',slot:'Fo1',legend:'PON'},{x:-30,y:-6,w:12,h:10,type:'rj45',conn:'RJ45',label:'LAN 1 (1 GbE)'},{x:0,y:-5,w:9,h:8,type:'blank',conn:'management',label:'DC power input (12 V adapter)'}],
    extras:[...ledRow(30,-1,3,16)],legend:['PWR','PON','LAN'],fans:0,note:'GPON ONT: the PON port (SC/APC, green) takes the provider\'s simplex single-mode drop (OS2 SC/APC) from the splitter/OLT; Rx 1490 nm down, Tx 1310 nm up. The LAN port feeds the home router.'});
  case 'udm-pro':{
   const lan=field(8,{x0:-62,y0:-9,pitch:12,rowGap:10.5,block:4,blockGap:4,w:10,h:7.4,type:'rj45',conn:'RJ45',name:n=>`Port ${n} (LAN, 1 GbE)`,slot:()=>undefined});
   return rack({u:1,body:'#e9ecee',bezel:'#c3cacd',ink:'#1f2a2f',brand:'Ubiquiti',model:'UniFi Dream Machine Pro (UDM-Pro)',view:'Front',
    jacks:[...lan,{x:4,y:-9,w:10,h:7.4,type:'rj45',conn:'RJ45',label:'Port 9 (WAN, 1 GbE)'},{x:22,y:-9,w:10,h:6.6,type:'sfp',conn:'SFP+',label:'Port 10 (WAN, 10G SFP+)'},{x:22,y:1.5,w:10,h:6.6,type:'sfp',conn:'SFP+',label:'Port 11 (LAN, 10G SFP+)'}],
    extras:[{kind:'screen',x:-150,y:-11,w:34,h:20},{kind:'module',x:52,y:-14,w:96,h:28,fill:'#d4d9dc',text:'3.5" HDD bay'},{kind:'led',x:-108,y:-2,w:3,h:3,fill:'#3b82f6'}],legend:['STATUS'],fans:1,
    note:'Gateway/firewall with UniFi controller. Port layout per Ubiquiti datasheet (8 × GbE LAN, GbE WAN, 2 × 10G SFP+); status LED position approximated.'});
  }
  case 'usw-pro-24-poe':{
   const rj=field(24,{x0:-112,y0:-9,pitch:10.4,rowGap:10.5,block:6,blockGap:5,w:8.4,h:7.4,type:'rj45',conn:'RJ45',name:n=>`Port ${n} (GbE ${n<=16?'PoE+':'PoE++'})`,slot:()=>undefined});
   const up=cages(2,{x0:60,y0:-9,pitch:12,rowGap:10.5,w:10,h:6.6,type:'sfp',conn:'SFP+',name:i=>`Port ${24+i} (10G SFP+)`,slot:()=>undefined});
   return rack({u:1,body:'#e9ecee',bezel:'#c3cacd',ink:'#1f2a2f',brand:'Ubiquiti',model:'UniFi Switch Pro 24 PoE (USW-Pro-24-PoE)',view:'Front',jacks:[...rj,...up],
    extras:[{kind:'screen',x:-156,y:-8,w:24,h:16},{kind:'led',x:-164,y:-2,w:3,h:3,fill:'#3b82f6'}],legend:['STATUS'],fans:2,note:'16 × PoE+ and 8 × PoE++ GbE, 2 × 10G SFP+, 400 W PoE budget (Ubiquiti datasheet). Status LED position approximated.'});
  }
  case 'u6-pro':
   return {w:150,h:150,u:0,shape:'disk',body:'#f4f6f7',bezel:'#d5dbde',ink:'#1f2a2f',brand:'Ubiquiti',model:'UniFi U6 Pro · Wi-Fi 6 AP',view:'Ceiling AP',jacks:[{x:-6,y:62,w:12,h:9,type:'rj45',conn:'RJ45',label:'PoE In · Ethernet 1 GbE (802.3at PoE+ in)'}],extras:[{kind:'led',x:-3,y:-3,w:6,h:6,fill:'#3b82f6'}],note:'PoE-powered only (802.3at, 13 W max). Wi-Fi radios are not simulated.'};
  case 'c9300x-48hx':{
   const rj=field(48,{x0:-126,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:n=>`TenGigabitEthernet1/0/${n}`,slot:()=>undefined});
   const nm=cages(8,{x0:119,y0:-9,pitch:10.5,rowGap:10.5,w:9,h:6.4,type:'sfp',conn:'SFP28',name:i=>`TwentyFiveGigE1/1/${i}`,slot:()=>undefined});
   return rack({u:1,body:'#1f2327',bezel:'#3a4047',ink:'#e9eef0',brand:'Cisco',model:'Catalyst C9300X-48HX · 48 × mGig UPOE+, C9300X-NM-8Y',view:'Front',jacks:[...rj,...nm,...C9300_FRONT_USB],extras:[{kind:'module',x:116,y:-13,w:46,h:27,fill:'#2b3035'},...C9300_LEDS],...c9300Rear(STACK_FAMILY['c9300x-48hx'],'PWR-C1-1900WAC-P','FAN-T4'),fans:3,
    note:'48 × 100M–10G multigigabit UPOE+ (90 W) RJ-45; uplinks shown with the C9300X-NM-8Y (8 × 1/10/25G SFP28) network module. Stacking and power-stack ports at the rear are not modeled.'});
  }
  case 'cx6100-48g':{
   const rj=field(48,{x0:-128,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:n=>`1/1/${n}`,slot:()=>undefined});
   const up=cages(4,{x0:122,y0:-9,pitch:11,rowGap:10.5,w:9,h:6.4,type:'sfp',conn:'SFP+',name:i=>`1/1/${48+i}`,slot:()=>undefined});
   return rack({u:1,body:'#d9dcd9',bezel:'#a9b0ac',ink:'#1f2a2f',brand:'HPE Aruba',model:'CX 6100 48G Class 4 PoE 4SFP+ · JL675A',view:'Front',jacks:[...rj,...up,{x:-160,y:3,w:5,h:3,type:'usb',conn:'USB',label:'Console · USB-C'},{x:-160,y:8,w:7,h:3.5,type:'usb',conn:'USB',label:'USB-A'}],extras:[{kind:'led',x:-160,y:-13,w:3,h:3,fill:'#3b82f6',label:'UID'},{kind:'led',x:-160,y:-8,w:3,h:3,fill:'#3fd27c',label:'Global'},{kind:'led',x:-154,y:-13,w:3,h:3,fill:'#3a3f43',label:'PoE'},{kind:'led',x:-154,y:-8,w:3,h:3,fill:'#3a3f43',label:'Spd'},{kind:'button',x:-148,y:-13,w:4,h:4,fill:'#c9d1d6',label:'LED Mode'},{kind:'button',x:-148,y:-6,w:4,h:4,fill:'#c9d1d6',label:'Reset'}],fans:2,note:'48 × 1G PoE+ (370 W budget), 4 × 1/10G SFP+ (HPE datasheet). No OOBM port (in-band or USB-C console); internal PSU and fans.'});
  }
  case 'ex2300-48p':{
   const rj=field(48,{x0:-128,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:n=>`ge-0/0/${n-1}`,slot:()=>undefined});
   const up=cages(4,{x0:122,y0:-9,pitch:11,rowGap:10.5,w:9,h:6.4,type:'sfp',conn:'SFP+',name:i=>`xe-0/1/${i-1}`,slot:()=>undefined});
   return rack({u:1,body:'#2a2d30',bezel:'#4a4f54',ink:'#e9eef0',brand:'Juniper',model:'EX2300-48P',view:'Front',jacks:[...rj,...up,{x:-152,y:8,w:5,h:3,type:'usb',conn:'USB',label:'Console · mini-USB'}],extras:[{kind:'led',x:-167,y:-12,w:3,h:3,fill:'#3fd27c',label:'SYS'},{kind:'led',x:-167,y:-6,w:3,h:3,fill:'#3a3f43',label:'ALM'},{kind:'led',x:-167,y:0,w:3,h:3,fill:'#3fd27c',label:'MST'},{kind:'led',x:-152,y:-14,w:3,h:3,fill:'#3a3f43',label:'SPD'},{kind:'led',x:-152,y:-9,w:3,h:3,fill:'#3a3f43',label:'DX'},{kind:'led',x:-152,y:-4,w:3,h:3,fill:'#3a3f43',label:'EN'},{kind:'led',x:-152,y:1,w:3,h:3,fill:'#3a3f43',label:'PoE'},{kind:'button',x:-167,y:7,w:4,h:4,fill:'#c9d1d6',label:'Factory reset / Mode'}],fans:2,note:'48 × 1G PoE+ (740 W budget), 4 × 1/10G SFP+ uplinks (Juniper datasheet).'});
  }
  case 'fs-148f-poe':{
   const rj=field(48,{x0:-128,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:n=>`port${n}`,slot:()=>undefined});
   const up=cages(4,{x0:122,y0:-9,pitch:11,rowGap:10.5,w:9,h:6.4,type:'sfp',conn:'SFP+',name:i=>`port${48+i}`,slot:()=>undefined});
   return rack({u:1,body:'#2f3236',bezel:'#50555a',ink:'#f2f5f6',brand:'Fortinet',model:'FortiSwitch 148F-POE',view:'Front',jacks:[...rj,...up],extras:leds(-158),fans:2,note:'48 × GE (ports 1–24 PoE/PoE+, 370 W budget; ports 25–48 data only), 4 × 10GE SFP+ (Fortinet datasheet); managed from FortiGate via FortiLink.'});
  }
  case 'fap-231f':
   // 231F quick-start guide: LAN1/PoE + LAN2 (both 1 GbE), console RJ-45, USB, DC input. Only the two LAN ports are lab ports.
   return {w:150,h:150,u:0,shape:'ap',body:'#f4f6f7',bezel:'#c8d0d4',ink:'#1f2a2f',brand:'Fortinet',model:'FortiAP 231F · Wi-Fi 6 AP',view:'Ceiling AP',jacks:[{x:-14,y:62,w:12,h:9,type:'rj45',conn:'RJ45',label:'lan1 · LAN1 GbE (802.3at PoE in)'},{x:2,y:62,w:12,h:9,type:'rj45',conn:'RJ45',label:'lan2 · LAN2 GbE'}],extras:[{kind:'led',x:-3,y:-3,w:6,h:6,fill:'#3fd27c'}],note:'Tri-radio Wi-Fi 6 (2×2 + scan); LAN1 is the 802.3at PoE-in port, LAN2 is data only. PoE-powered (17 W max); radios not simulated. Console, USB and DC input not modeled.'};
  case 'arista-7050cx3-32s':{
   // Real layout: status LEDs at the far left, 32 QSFP28 (odd top / even bottom), then the two SFP+ ports at the right.
   const q=grid(32,{x0:-152,y0:-15,pitch:18.2,rowGap:16,w:16,h:12,conn:'QSFP28',name:p=>`Ethernet${p}/1`});
   const sfp=cages(2,{x0:146,y0:-12,pitch:12,rowGap:13,w:10,h:7,type:'sfp',conn:'SFP+',name:i=>`Ethernet${32+i}`,slot:()=>undefined});
   return rack({u:1,body:'#2a2e33',bezel:'#474e55',ink:'#eef2f4',brand:'Arista',model:'7050CX3-32S · 32 × 100G QSFP28 + 2 × 10G SFP+',view:'Front',jacks:[...q,...sfp],extras:ledCol(-164,-15,4,7),fans:4,note:'32 × 100G QSFP28 and 2 × 10G SFP+ (Arista datasheet). Management/console/USB are on the rear in this model.'});
  }
  case 'arista-7280sr3-48yc8':{
   const sfp=field(48,{x0:-147,y0:-9,pitch:10.15,rowGap:10,block:6,blockGap:1.6,w:9.9,h:6.1,type:'sfp',conn:'SFP28',name:n=>`Ethernet${n}`,slot:()=>undefined});
   const q=cages(8,{x0:106,y0:-10,pitch:13.9,rowGap:11,w:13,h:6.1,type:'qsfp',conn:'QSFP28',name:i=>`Ethernet${48+i}/1`,slot:()=>undefined});
   return rack({u:1,body:'#2a2e33',bezel:'#474e55',ink:'#eef2f4',brand:'Arista',model:'7280SR3-48YC8 · 48 × 25G SFP28 + 8 × 100G QSFP28',view:'Front',jacks:[...sfp,...q],extras:ledCol(-163,-15,4,7),fans:4,note:'Deep-buffer leaf/edge router: 48 × 1/10/25G SFP28, 8 × 100G QSFP28 (Arista datasheet).'});
  }
  case 'nexus-9336c-fx2':{
   const q=grid(36,{x0:-150,y0:-14,pitch:16.6,rowGap:15,w:14,h:11,conn:'QSFP28',name:p=>`Ethernet1/${p}`});
   return rack({u:1,body:'#2d3338',bezel:'#454c53',ink:'#e9eef0',brand:'Cisco',model:'Nexus N9K-C9336C-FX2 · 36 × 40/100G QSFP28',view:'Front',jacks:q,extras:ledCol(-166,-15,3,8),fans:6,note:'36 × 40/100G QSFP28 spine/leaf (Cisco datasheet); 40G and breakout modes are not modeled.'});
  }
 }
 return undefined;
}

/* ───────────── v28 catalog gear: C9200-48P, EX4400-48P, Meraki MX68 / MS120-48LP, Catalyst C9407R ───────────── */
/** C9407R module bays: slots 1–2 and 5–7 take line cards, 3–4 take supervisors (Cisco hardware installation guide). */
export const C9407R_SLOTS:{slot:string;bay:number;model:string;kind:'sup'|'lc'|'blank';conn?:Conn;ports?:number;name?:(port:number)=>string}[]=[
 {slot:'LC1',bay:1,model:'C9400-LC-48U (48 × 10/100/1000 UPOE)',kind:'lc',conn:'RJ45',ports:48,name:p=>`GigabitEthernet1/0/${p}`},
 {slot:'LC2',bay:2,model:'C9400-LC-48U (48 × 10/100/1000 UPOE)',kind:'lc',conn:'RJ45',ports:48,name:p=>`GigabitEthernet2/0/${p}`},
 {slot:'SUP3',bay:3,model:'C9400-SUP-1 (supervisor, 8 × 10G SFP+ uplinks)',kind:'sup',conn:'SFP+',ports:8,name:p=>`TenGigabitEthernet3/0/${p}`},
 {slot:'SUP4',bay:4,model:'Supervisor slot (blank cover)',kind:'blank'},
 {slot:'LC5',bay:5,model:'C9400-LC-24XS (24 × 10G/1G SFP+)',kind:'lc',conn:'SFP+',ports:24,name:p=>`TenGigabitEthernet5/0/${p}`},
 {slot:'LC6',bay:6,model:'C9400-LC-48T (48 × 10/100/1000, no PoE)',kind:'lc',conn:'RJ45',ports:48,name:p=>`GigabitEthernet6/0/${p}`},
 {slot:'LC7',bay:7,model:'Line-card slot (blank cover)',kind:'blank'},
];
Object.assign(MODEL_SLOTS,{'c9200-48p':[],'ex4400-48p':[],'mx68':[],'ms120-48lp':[],'c9407r':[]});
/** Rear stack ports (dedicated stacking connectors) per model; slots Sk1/Sk2 carry the 'stack-cable' type. */
export /** Vendors whose fixed switches put the PSUs on the left of the rear panel (fans to the right). */
const REAR_PSU_LEFT=(brand:string)=>/arista/i.test(brand);
/** Where the PSUs sit on the rear (QA40b, vendor HIG rear figures, seen from the rear): Arista fixed switches and Cisco Nexus PSUs
    on the left (fans to their right); 7060X6 one PSU at each end (PSU1 left); Aruba 8325 PSU2 left / PSU1 right with the fans
    between; everything else PSUs on the right. */
const REAR_PSU_MODEL:Record<string,'left'|'right'|'split'|'split-rev'>={'arista-7060x6-64pe':'split','cx-8325-jl625a':'split-rev','nexus-9336c-fx2':'left','nexus-93180yc-fx3':'left'};
function rearPsuLayout(d:D,s:PanelSpec):'left'|'right'|'split'|'split-rev'{const k=d.reference??d.modelKey??'';return REAR_PSU_MODEL[k]??(REAR_PSU_LEFT(s.brand)||/nexus/i.test(s.model)?'left':'right');}
/** Models with no console, OOB-management or USB port on the chassis (cloud/controller managed or passive). */
/** Models with no rear service strip and no OOB management jack (C8300: console/USB on the I/O side, no mgmt Ethernet;
    CX 6100: USB-C console on the front, no OOBM). */
const NO_REAR_SERVICE=new Set(['ms120-48lp','mx68','pdu-1u-nema','cx6100-48g','c8300-2n2s-4t2x','cradlepoint-e3000','mikrotik-ccr2004-16g-2s']);
const noRearSvc=(d:D)=>NO_REAR_SERVICE.has(d.modelKey??(d.kind==='router'&&!d.reference?'c8300-2n2s-4t2x':''));
export const STACK_FAMILY:Record<string,string>={'c9300-48p':'StackWise-480','c9300x-48hx':'StackWise-1T','c9200-48p':'StackWise-160','ex4300-48p':'Virtual Chassis (QSFP+ VC ports)'};
/** StackPower connectors (C9300 / C9300X rear, beside the StackWise ports): power sharing across a stack. */
export const STACKPOWER:Extra[]=[{kind:'module',x:18,y:2,w:11,h:8,fill:'#3d4a57',text:'SP1',label:'StackPower 1 (CAB-SPWR cable)'},{kind:'module',x:31,y:2,w:11,h:8,fill:'#3d4a57',text:'SP2',label:'StackPower 2 (CAB-SPWR cable)'}];
/** C9300 front, left to right (Cisco C9300 HIG Figure 1): Beacon LED in the UID button, the status LED column
    (SYST, ACTV, STCK, SPED, PoE — Tables 4–8) with the MODE button under it, then the USB mini-B console and USB-A. */
const C9300_LEDS:Extra[]=[{kind:'led',x:-164,y:-3,w:4,h:4,fill:'#3b82f6',label:'BEACON'},
 ...['SYST','ACTV','STCK','SPED','PoE'].map((n,i):Extra=>({kind:'led',x:-155,y:-16+i*5.2,w:2.6,h:2.6,fill:'#3fd27c',label:n}))]; // the MODE button itself comes from the shared front-button list (FRONT_BUTTONS)
/** C9300 front: USB mini-B console (5-pin) and USB 2.0 Type-A beside the LED block (Cisco C9300 HIG). */
const C9300_FRONT_USB:Jack[]=[{x:-135,y:-12,w:6,h:3.5,type:'usb',conn:'USB',label:'USB mini-B console (5-pin)'},{x:-136,y:-4,w:8,h:3.5,type:'usb',conn:'USB',label:'USB 2.0 Type-A (images, config)'}];
/** Catalyst 9300 / 9300X rear panel, left to right (Cisco C9300 Hardware Installation Guide, Figure 5): USB 3.0 SSD
    port, MGMT RJ-45, StackWise ports, PSU 1 and PSU 2, BEACON LED, RJ-45 CONSOLE, three fan modules, StackPower. */
function c9300Rear(family:string,psuPid:string,fanPid:string):{rearJacks:Jack[];rearExtras:Extra[];rearFull:true;rearNote:string}{
 return {rearFull:true,
  rearJacks:[{x:-152,y:-13,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0 (SSD storage)'},{x:-153,y:0,w:10,h:8,type:'rj45',conn:'management',label:'GigabitEthernet0/0 · MGMT (RJ-45 10/100/1000)'},
   {x:-137,y:-14,w:12,h:9,type:'qsfp',conn:'STACK',label:`StackPort1 · ${family}`,slot:'Sk1'},{x:-137,y:3,w:12,h:9,type:'qsfp',conn:'STACK',label:`StackPort2 · ${family}`,slot:'Sk2'},
   {x:4,y:2,w:10,h:8,type:'rj45',conn:'management',label:'Console · RS-232 (RJ-45)'}],
  rearExtras:[{kind:'psu',x:-120,y:-19,w:58,h:31,fill:'#8d969c',text:'PSU 1',label:`PSU 1 · ${psuPid}`},{kind:'psu',x:-58,y:-19,w:58,h:31,fill:'#8d969c',text:'PSU 2',label:`PSU 2 · ${psuPid}`},
   {kind:'led',x:2,y:-12,w:3,h:3,fill:'#4f8cff',label:'BEACON'},
   ...[1,2,3].map((n,i):Extra=>({kind:'module',x:22+i*32,y:-14,w:30,h:33,fill:'#2b3035',text:`FAN ${n}`,label:`Fan module ${n} · ${fanPid}`})),
   {kind:'module',x:122,y:-15,w:14,h:10,fill:'#3d4a57',text:'SP1',label:'StackPower 1 (CAB-SPWR cable)'},{kind:'module',x:122,y:3,w:14,h:10,fill:'#3d4a57',text:'SP2',label:'StackPower 2 (CAB-SPWR cable)'},
   {kind:'ground',x:144,y:-4,w:7,h:7,fill:'#b87333',text:'⏚'},{kind:'text',x:-56,y:14,w:54,h:7,text:'⊙ AIR F→B',label:'Airflow: exhaust at the rear (front-to-back)'}],
  rearNote:`Rear (Cisco C9300 HIG): USB 3.0 SSD port, MGMT, StackWise ports, two ${psuPid} PSUs, BEACON, RJ-45 console, three ${fanPid} fan modules, StackPower connectors, ground lug.`};
}
const stackRear=(family:string):Jack[]=>[{x:16,y:-10,w:10,h:8,type:'qsfp',conn:'STACK',label:`StackPort1 · ${family}`,slot:'Sk1'},{x:31,y:-10,w:10,h:8,type:'qsfp',conn:'STACK',label:`StackPort2 · ${family}`,slot:'Sk2'}];
function newSpec2(m:string|undefined):PanelSpec|undefined{
 switch(m){
  case 'c9200-48p':{
   const rj=field(48,{x0:-126,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:n=>`GigabitEthernet1/0/${n}`,slot:()=>undefined});
   const up=cages(4,{x0:121,y0:-9,pitch:11,rowGap:10.5,w:9,h:6.4,type:'sfp',conn:'SFP+',name:i=>`TenGigabitEthernet1/1/${i}`,slot:()=>undefined});
   return rack({u:1,body:'#1f2327',bezel:'#3a4047',ink:'#e9eef0',brand:'Cisco',model:'Catalyst C9200-48P · 48 × 1G PoE+, C9200-NM-4X',view:'Front',jacks:[...rj,...up,{x:-136,y:-9,w:5,h:3,type:'usb',conn:'USB',label:'USB mini-B console'},{x:-137,y:-3,w:7,h:3.5,type:'usb',conn:'USB',label:'USB Type-A (storage)'}],extras:[{kind:'module',x:118,y:-13,w:26,h:27,fill:'#2b3035'},...C9200_MODE_LEDS,{kind:'led',x:-158,y:8,w:3,h:3,fill:'#3b82f6',label:'BEACON'},{kind:'button',x:-153,y:2,w:4,h:4,fill:'#c9d1d6',label:'MODE'}],rearJacks:[...stackRear(STACK_FAMILY['c9200-48p']),{x:-18,y:-4,w:10,h:8,type:'rj45',conn:'management',label:'Console · RS-232 (RJ-45)'}],fans:2,
    note:'48 × 1G PoE+ (740 W PoE budget with a 1000 W PSU), C9200-NM-4X uplink module (4 × 10G SFP+); StackWise-160 needs the C9200-STACK-KIT (assumed installed).'});
  }
  case 'ex4400-48p':{
   const rj=field(48,{x0:-128,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:n=>`ge-0/0/${n-1}`,slot:()=>undefined});
   const em=cages(4,{x0:122,y0:-9,pitch:11,rowGap:10.5,w:9,h:6.4,type:'sfp',conn:'SFP28',name:i=>`xe-0/2/${i-1}`,slot:()=>undefined});
   return rack({u:1,body:'#2a2d30',bezel:'#4a4f54',ink:'#e9eef0',brand:'Juniper',model:'EX4400-48P · 48 × 1G PoE++ (90W), EX4400-EM-4Y',view:'Front',jacks:[...rj,...em],extras:[{kind:'module',x:118,y:-13,w:26,h:27,fill:'#33373b'},...leds(-158,3)],
    rearJacks:[{x:18,y:-10,w:12,h:9,type:'qsfp',conn:'QSFP28',label:'et-0/1/0 · rear 100G QSFP28 (VC port by default)',slot:'Fo5'},{x:32,y:-10,w:12,h:9,type:'qsfp',conn:'QSFP28',label:'et-0/1/1 · rear 100G QSFP28 (VC port by default)',slot:'Fo6'}],fans:2,
    note:'48 × 1G PoE++ (90W per port, 802.3bt), 2 × 100G QSFP28 rear ports (Virtual Chassis by default, convertible to uplinks), extension module shown as EX4400-EM-4Y (4 × 1/10/25G SFP28). PoE budget is PSU-dependent (illustrative).'});
  }
  case 'mx68':{
   const lan=Array.from({length:10},(_,i):Jack=>({x:-60+i*13,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:`Port ${i+3} (LAN, 1 GbE${i>=8?', PoE+':''})`}));
   return desk({w:280,h:40,body:'#f1f3f4',bezel:'#c9d0d4',ink:'#1f2a2f',brand:'Cisco Meraki',model:'MX68 · cloud-managed security appliance',view:'Ports (back of unit)',
    jacks:[{x:-130,y:-5,w:9,h:8,type:'blank',conn:'management',label:'DC power input (external adapter)'},{x:-112,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:'WAN 1 · Internet 1 (1 GbE)'},{x:-96,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:'WAN 2 · Internet 2 (1 GbE)'},{x:-80,y:-4,w:9,h:6,type:'usb',conn:'USB',label:'USB 2.0 (3G/4G modem)'},...lan],
    extras:[{kind:'button',x:76,y:-2,w:4,h:4,fill:'#c9d1d6',label:'RESET'},{kind:'led',x:96,y:-1,w:4,h:4,fill:'#f4f6f7'}],legend:['STATUS'],fans:0,
    note:'2 × GbE WAN, 10 × GbE LAN (ports 11–12 PoE+), USB for a cellular modem (Meraki datasheet). Cloud-managed from the Meraki Dashboard: no local CLI.'});
  }
  case 'ms120-48lp':{
   const rj=field(48,{x0:-128,y0:-9,pitch:8.9,rowGap:10.5,block:6,blockGap:3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:n=>`Port ${n}`,slot:()=>undefined});
   const up=cages(4,{x0:122,y0:-9,pitch:11,rowGap:10.5,w:9,h:6.4,type:'sfp',conn:'SFP',name:i=>`Port ${48+i} (1G SFP)`,slot:()=>undefined});
   return rack({u:1,body:'#f1f3f4',bezel:'#c9d0d4',ink:'#1f2a2f',brand:'Cisco Meraki',model:'MS120-48LP · cloud-managed access switch',view:'Front',jacks:[...rj,...up],extras:[{kind:'led',x:-160,y:-2,w:4,h:4,fill:'#f4f6f7'},{kind:'button',x:-152,y:-2,w:4,h:4,fill:'#c9d1d6',label:'RESET'}],legend:['STATUS'],fans:1,
    note:'48 × GbE (PoE+ budget 370 W), 4 × 1G SFP uplinks (Meraki datasheet). Configured from the Meraki Dashboard, not a local CLI.'});
  }
  case 'c9407r':return c9407rSpec();
 }
 return undefined;
}

/* ───────────── v29 structured cabling: keystone copper panels, fibre enclosures, cable managers ───────────── */
Object.assign(MODEL_SLOTS,{'cat6a-24-stp':[],'cat6-48-utp':[],'cat6-24-fixed':[],'fhd-1u-4cas':[],'mpo-2u-adapter':[],'hcm-1u':[],'hcm-2u':[],'vcm-6in':[],'vcm-10in':[],'blank-1u-toolless':[],'blank-2u-toolless':[],'shelf-1u-cantilever':[]});
/** Structured-cabling detail per patch model (wiring scheme, shielding, cassettes and polarity). */
export const PATCH_SPEC:Record<string,{kind:'copper'|'fibre'|'manager';ports:number;wiring?:'T568A'|'T568B';shielded?:boolean;category?:string;cassettes?:{model:string;mpo:'MPO-12'|'MPO-24';lcDuplex:number;polarity:'A'|'B'|'C'}[];note:string;source?:string;approx?:boolean}>={
 'cch-01u':{kind:'fibre',ports:24,note:'Corning CCH-01U: 1U housing for CCH adapter panels (24 LC shown).'},
 'cat6a-24-stp':{kind:'copper',ports:24,wiring:'T568B',shielded:true,category:'Cat6A',note:'1U 24-port shielded keystone panel (F/UTP jacks, bonded to the rack ground bar).',approx:true},
 'cat6-48-utp':{kind:'copper',ports:48,wiring:'T568B',shielded:false,category:'Cat6',note:'2U 48-port unshielded keystone panel with rear cable-support bar.',approx:true},
 'fhd-1u-4cas':{kind:'fibre',ports:28,cassettes:[1,2,3,4].map(()=>({model:'MPO-12 → 6 × LC duplex cassette (OS2/OM4)',mpo:'MPO-12' as const,lcDuplex:6,polarity:'B' as const})),note:'1U fibre enclosure with 4 cassettes: each rear MPO-12 (pinned cassette, key-up) breaks out to 6 LC duplex adapters on the front (24 LC duplex). Front Fo1–Fo24, rear Mpo1–Mpo4; cassette type (A/B) per hw.cassetteType.',approx:true},
 'mpo-2u-adapter':{kind:'fibre',ports:48,note:'2U enclosure with 4 MPO adapter panels (6 key-up/key-up MPO adapters each, 24 adapters): front Mpo1/3/5…, rear Mpo2/4/6… pass through in pairs. A pinned MPO must meet an unpinned MPO through each adapter.',approx:true},
 'cat6-24-fixed':{kind:'copper',ports:24,wiring:'T568B',shielded:false,category:'Cat6',note:'1U 24-port fixed Cat6 panel: printed circuit board with 110-style IDC punch-down blocks on the rear (T568A/B colour code on the label); ports cannot be swapped like keystones.',approx:true},
 'hcm-1u':{kind:'manager',ports:0,note:'Panduit NetManager NM1: 1RU dual-sided horizontal manager, finger duct with pass-through holes front and rear, hinged covers.',approx:true,source:'Panduit NetManager datasheet'},
 'hcm-2u':{kind:'manager',ports:0,note:'Panduit NetManager NM2: 2RU high-capacity dual-sided horizontal manager (88.9 × 482.6 × 332.7 mm), finger duct front and rear with hinged covers.',source:'Panduit NM2 (3.5 × 19.0 × 13.1 in.)'},
 'vcm-6in':{kind:'manager',ports:0,note:'Panduit PatchRunner 2: 6 in. (152 mm) wide dual-sided vertical manager mounted in the 0U channel between racks; front and rear fingers, hinged doors, bend-radius spools.',approx:true,source:'Panduit PatchRunner 2 Enhanced (PE2VSD06xx)'},
 'vcm-10in':{kind:'manager',ports:0,note:'Panduit PatchRunner 2: 10 in. (254 mm) wide dual-sided vertical manager for high-density patching.',approx:true,source:'Panduit PatchRunner 2 Enhanced (PE2VSD10xx)'},
 'blank-1u-toolless':{kind:'manager',ports:0,note:'APC AR8136BLK: 1U tool-less modular blanking panel; snaps into square-hole rails to stop hot-aisle air recirculating to the cold aisle.',source:'APC AR8136BLK product page'},
 'blank-2u-toolless':{kind:'manager',ports:0,note:'Two APC AR8136BLK 1U tool-less blanking modules filling 2U.',source:'APC AR8136BLK product page'},
 'shelf-1u-cantilever':{kind:'manager',ports:0,note:'Tripp Lite SRSHELF2P1U: 1U vented cantilever (2-post front-mount) fixed shelf, 18.1 kg capacity, 305 mm deep — stand desktop units (UCG-Max, UX7, home routers) on it.',source:'Tripp Lite SRSHELF2P1U'},
};
function patchSpec2(m:string|undefined):PanelSpec|undefined{
 switch(m){
  case 'cat6a-24-stp':{
   const jacks:Jack[]=Array.from({length:24},(_,i):Jack=>({x:-134+i*10.6+Math.floor(i/6)*5,y:-4,w:8.4,h:8,type:'rj45',conn:'RJ45',label:`Port ${String(i+1).padStart(2,'0')} · Cat6A F/UTP keystone (T568B)`,legend:String(i+1)}));
   return rack({u:1,body:'#2a2e32',bezel:'#4b5157',ink:'#e9eef0',brand:'Keystone',model:'24-port Cat6A shielded patch panel',view:'Front',jacks,extras:[{kind:'text',x:-150,y:-14,w:30,h:6,text:'CAT6A STP'},{kind:'text',x:-150,y:8,w:30,h:5,text:'T568B'},{kind:'module',x:-134,y:-20.5,w:270,h:4,fill:'#f2f2ee',text:'',label:'write-on port label strip'}],fans:0,note:PATCH_SPEC['cat6a-24-stp'].note,
    rearFull:true,rearJacks:[],rearExtras:[...Array.from({length:24},(_,i):Extra=>({kind:'module',x:134-(i*10.6+Math.floor(i/6)*5)-8.4,y:-12,w:8.4,h:10,fill:'#b8bec3',text:'',label:`keystone ${i+1} rear (shielded F/UTP, cable clamp)`})),{kind:'module',x:-150,y:6,w:300,h:3,fill:'#b87333',text:'',label:'ground bar (bonds every keystone shield)'},{kind:'ground',x:150,y:-4,w:7,h:7,fill:'#b87333',text:'⏚'}],rearNote:'Rear: 24 shielded keystones bonded to a copper ground bar with a lug to the rack TGB (TIA-607).'});
  }
  case 'cat6-48-utp':{
   const jacks:Jack[]=Array.from({length:48},(_,i):Jack=>{const row=Math.floor(i/24),c=i%24;return {x:-134+c*10.6+Math.floor(c/6)*5,y:row?6:-16,w:8.4,h:8,type:'rj45',conn:'RJ45',label:`Port ${String(i+1).padStart(2,'0')} · Cat6 U/UTP keystone (T568B)`,legend:String(i+1)};});
   const rearExtras:Extra[]=Array.from({length:8},(_,k):Extra=>({kind:'module',x:-140+(k%4)*72,y:k<4?-12:10,w:64,h:20,fill:'#e8e6df',text:'',label:`110-style punch-down block, ports ${k*6+1}–${k*6+6} (T568A/B colour code)`}));
   return rack({u:2,body:'#25292d',bezel:'#454b51',ink:'#e9eef0',brand:'Keystone',model:'48-port Cat6 patch panel',view:'Front',jacks,extras:[{kind:'text',x:-152,y:-4,w:14,h:6,text:'CAT6'}],fans:0,note:PATCH_SPEC['cat6-48-utp'].note,
    rearFull:true,rearJacks:[],rearExtras:[...rearExtras,{kind:'module',x:-150,y:34,w:300,h:3,fill:'#9aa3a9',text:'',label:'rear cable-support bar'}],rearNote:'Rear: 110-style IDC punch-down blocks (T568A/B colour-coded) and a cable-support bar.'});
  }
  case 'fhd-1u-4cas':{
   const jacks:Jack[]=[],extras:Extra[]=[];
   for(let c=0;c<4;c++){extras.push({kind:'module',x:-150+c*76,y:-14,w:72,h:28,fill:'#30363c',text:'',label:`Cassette ${c+1}`},{kind:'text',x:-148+c*76,y:-20,w:40,h:5,text:`CASSETTE ${c+1}`});
    for(let k=0;k<6;k++){const n=c*6+k+1;jacks.push({x:-146+c*76+k*11.2,y:-4,w:9,h:8,type:'lc',conn:'LC',label:`C${c+1}-${k+1} · LC duplex (cassette ${c+1} position ${k+1})`,legend:`${n}`,slot:`Fo${n}`});}}
   // Rear: each cassette's MPO-12 adapter (pinned / male cassette side, key-up), seen from the rear so cassette 1 is on the right.
   const rearJacks:Jack[]=[],rearExtras:Extra[]=[];
   for(let c=0;c<4;c++){const cx=150-c*76-36;rearExtras.push({kind:'module',x:cx-36,y:-14,w:72,h:28,fill:'#30363c',text:'',label:`Cassette ${c+1} rear`},{kind:'text',x:cx-34,y:-14,w:40,h:6,text:`CASSETTE ${c+1}`});
    rearJacks.push({x:cx-9,y:-4,w:18,h:7,type:'mpo',conn:'MPO',label:`Cassette ${c+1} rear · MPO-12 adapter, pinned (male) cassette, key-up · serves Fo${c*6+1}–Fo${c*6+6}`,legend:`MPO ${c+1}`,slot:`Mpo${c+1}`});}
   return rack({u:1,body:'#1c1f22',bezel:'#3b4045',ink:'#e9eef0',brand:'Fibre enclosure',model:'1U · 4 × MPO-12 cassettes · 24 LC duplex',view:'Front',jacks,extras,fans:0,note:PATCH_SPEC['fhd-1u-4cas'].note,rearFull:true,rearJacks,rearExtras,rearNote:'Rear: four cassette MPO-12 adapters (pinned cassettes, key-up). Plug unpinned (female) MPO-12 trunks here; each cassette breaks out to 6 LC duplex positions on the front.'});
  }
  case 'mpo-2u-adapter':{
   const jacks:Jack[]=[],extras:Extra[]=[];
   for(let p=0;p<4;p++){extras.push({kind:'module',x:-150+p*76,y:-34,w:72,h:68,fill:'#2b3036',text:'',label:`Adapter panel ${p+1}`},{kind:'text',x:-148+p*76,y:-33,w:50,h:6,text:`PANEL ${p+1}`});
    for(let k=0;k<6;k++){const a=p*6+k+1;jacks.push({x:-144+p*76+(k%3)*22,y:-20+Math.floor(k/3)*22,w:16,h:8,type:'mpo',conn:'MPO',label:`P${p+1}-${k+1} front · MPO adapter ${a} (key-up to key-up, Type B) — passes through to rear Mpo${2*a}`,legend:`${k+1}`,slot:`Mpo${2*a-1}`});}}
   // Rear: the other side of each adapter (pass-through pairs Mpo1↔Mpo2, Mpo3↔Mpo4 …), mirrored as seen from the rear.
   const rearJacks:Jack[]=jacks.map((j,i):Jack=>({...j,x:-(j.x+j.w),label:`${j.label.split(' front')[0]} rear · MPO adapter ${i+1} — passes through to front Mpo${2*i+1}`,slot:`Mpo${2*i+2}`}));
   const rearExtras:Extra[]=extras.map(e=>({...e,x:e.kind==='text'?-(e.x+e.w)+2:-(e.x+e.w),label:`${e.label??e.text} rear`}));
   return rack({u:2,body:'#1c1f22',bezel:'#3b4045',ink:'#e9eef0',brand:'Fibre enclosure',model:'2U · 4 MPO adapter panels (24 × MPO-12)',view:'Front',jacks,extras,fans:0,note:PATCH_SPEC['mpo-2u-adapter'].note,rearFull:true,rearJacks,rearExtras,rearNote:'Rear: the far side of each MPO adapter (pass-through Mpo1↔Mpo2, Mpo3↔Mpo4 …). A pinned connector must meet an unpinned one through each adapter.'});
  }
  case 'hcm-1u':case 'hcm-2u':{
   // NetManager finger duct: a row of flexible fingers with pass-through holes behind, same on the rear (dual-sided).
   const u=m==='hcm-1u'?1:2,H=u*44,extras:Extra[]=[];
   for(let i=0;i<24;i++)extras.push({kind:'module',x:-150+i*12.6,y:-H/2+5,w:5,h:H-10,fill:'#0f1214',text:'',label:'finger'});
   for(let i=0;i<4;i++)extras.push({kind:'module',x:-120+i*72,y:-4,w:22,h:8,fill:'#050607',text:'',label:'pass-through hole'});
   extras.push({kind:'text',x:-160,y:-H/2+1,w:40,h:5,text:'PANDUIT'});
   return rack({u,body:'#15181a',bezel:'#2f3438',ink:'#cfd6da',brand:'Panduit',model:`NetManager NM${u} · ${u}RU horizontal manager`,view:'Front',jacks:[],extras,fans:0,note:PATCH_SPEC[m].note,rearFull:true,rearJacks:[],rearExtras:extras.map(e=>({...e,x:-(e.x+e.w)})),rearNote:'Rear: the same finger duct (dual-sided manager).'});
  }
  case 'vcm-6in':case 'vcm-10in':{
   // Vertical manager in the 0U channel: drawn like a 0U strip (w ≈ width, h = 45RU); fingers both sides, door hinge, spools.
   const w=m==='vcm-6in'?60:96,h=600,extras:Extra[]=[];
   for(let i=0;i<45;i++){extras.push({kind:'module',x:-w/2+2,y:-h/2+6+i*13,w:7,h:4,fill:'#0f1214',text:'',label:'finger'});extras.push({kind:'module',x:w/2-9,y:-h/2+6+i*13,w:7,h:4,fill:'#0f1214',text:'',label:'finger'});}
   for(const y of [-200,0,200])extras.push({kind:'module',x:-10,y,w:20,h:20,fill:'#2b3035',text:'',label:'bend-radius spool'});
   extras.push({kind:'text',x:-w/2+4,y:h/2-14,w:w-8,h:8,text:m==='vcm-6in'?'6 in.':'10 in.'});
   return {w,h,u:0,shape:'rack',body:'#15181a',bezel:'#2f3438',ink:'#cfd6da',brand:'Panduit',model:`PatchRunner 2 · ${m==='vcm-6in'?'6':'10'} in. vertical manager`,view:'Front',jacks:[],extras,fans:0,note:PATCH_SPEC[m].note,rearFull:true,rearJacks:[],rearExtras:extras,rearNote:'Rear: the same fingers (dual-sided).'};
  }
  case 'blank-1u-toolless':case 'blank-2u-toolless':{
   const u=m==='blank-1u-toolless'?1:2,H=u*44,extras:Extra[]=[];
   for(let k=0;k<u;k++){const y=-H/2+k*44;extras.push({kind:'module',x:-168,y:y+12,w:6,h:20,fill:'#2b2f33',text:'',label:'tool-less latch'},{kind:'module',x:162,y:y+12,w:6,h:20,fill:'#2b2f33',text:'',label:'tool-less latch'});if(k)extras.push({kind:'module',x:-160,y,w:320,h:1,fill:'#0b0d0e',text:'',label:'module seam'});}
   return rack({u,body:'#111315',bezel:'#1d2023',ink:'#9aa3a9',brand:'APC',model:u===1?'AR8136BLK · 1U tool-less blanking panel':'2 × AR8136BLK · 2U tool-less blanking',view:'Front',jacks:[],extras,fans:0,note:PATCH_SPEC[m].note,rearFull:true,rearJacks:[],rearExtras:[{kind:'module',x:-150,y:-H/2+6,w:300,h:H-12,fill:'#0d0f10',text:'',label:'solid panel back (no airflow path)'}],rearNote:'Rear: back of the blanking panel (solid — no airflow path).'});
  }
  case 'shelf-1u-cantilever':{
   const extras:Extra[]=[];for(let i=0;i<18;i++)extras.push({kind:'module',x:-140+i*16,y:-3,w:10,h:6,fill:'#050607',text:'',label:'vent slot'});
   return rack({u:1,body:'#1a1d20',bezel:'#2c3135',ink:'#cfd6da',brand:'Tripp Lite',model:'SRSHELF2P1U · 1U vented cantilever shelf',view:'Front',jacks:[],extras,fans:0,note:PATCH_SPEC[m].note,rearFull:true,rearJacks:[],rearExtras:[{kind:'module',x:-150,y:16,w:300,h:4,fill:'#2c3135',text:'',label:'shelf rear lip (cantilever, no rear mount)'}],rearNote:'Rear: open (cantilever shelf, front-mounted only).'});
  }
  case 'cat6-24-fixed':{
   const jacks:Jack[]=Array.from({length:24},(_,i):Jack=>({x:-134+i*10.6+Math.floor(i/6)*5,y:-2,w:8.4,h:8,type:'rj45',conn:'RJ45',label:`Port ${String(i+1).padStart(2,'0')} · Cat6 fixed (110 IDC rear, T568B)`,legend:String(i+1)}));
   const extras:Extra[]=[{kind:'text',x:-150,y:-14,w:30,h:6,text:'CAT6'},{kind:'module',x:-134,y:-20.5,w:270,h:4,fill:'#f2f2ee',text:'',label:'write-on port label strip'}];
   const rearExtras:Extra[]=Array.from({length:4},(_,k):Extra=>({kind:'module',x:-140+k*72,y:-12,w:64,h:22,fill:'#e8e6df',text:'',label:`110-style punch-down block, ports ${k*6+1}–${k*6+6} (T568A/B colour code)`}));
   return rack({u:1,body:'#24282c',bezel:'#454b51',ink:'#e9eef0',brand:'Generic',model:'24-port Cat6 fixed punch-down panel',view:'Front',jacks,extras,fans:0,note:PATCH_SPEC['cat6-24-fixed'].note,rearFull:true,rearJacks:[],rearExtras:[...rearExtras,{kind:'module',x:-150,y:14,w:300,h:3,fill:'#9aa3a9',text:'',label:'rear cable-support bar'}],rearNote:'Rear: 110-style IDC punch-down blocks (T568A/B colour-coded) and a cable-support bar.'});
  }
 }
 return undefined;
}
/** TIA-606-C patch-port identifier: [floor-space.]cabinet-RU:port, e.g. "1A.AB01-42:07". */
/** Low-level TIA-606-C formatter `[FS.]CAB-UU:PORT` (cabinet not truncated; a numeric port is zero-padded, a port token such as
    Te1/1/1 is kept). Board-aware identifiers come from tia606Id / cableLabelFor in src/learn/procedures.ts. */
export function tia606Label(rackId:string,unit:number,port:number|string,floorSpace?:string):string{
 const cab=rackId.replace(/[^A-Za-z0-9]/g,'').toUpperCase()||'R';
 return `${floorSpace?`${floorSpace}.`:''}${cab}-${String(unit).padStart(2,'0')}:${typeof port==='number'?String(port).padStart(2,'0'):port}`;
}
/** T568A/T568B pin → pair colour (TIA-568.2-D). Pins 1-2 and 3-6 swap between the two schemes. */
export function keystonePinout(scheme:'T568A'|'T568B'):{pin:number;colour:string;pair:number}[]{
 const B=['white/orange','orange','white/green','blue','white/blue','green','white/brown','brown'],A=['white/green','green','white/orange','blue','white/blue','orange','white/brown','brown'];
 const pairB=[2,2,3,1,1,3,4,4],pairA=[3,3,2,1,1,2,4,4];
 return (scheme==='T568B'?B:A).map((colour,i)=>({pin:i+1,colour,pair:(scheme==='T568B'?pairB:pairA)[i]}));
}
/** MPO-12 polarity methods (TIA-568.3-D): which far-end fibre position each near-end position lands on, and what flips. */
export function mpoPolarity(method:'A'|'B'|'C'):{map:number[];trunk:string;patchCords:string;note:string}{
 const p=Array.from({length:12},(_,i)=>i+1);
 if(method==='A')return {map:p,trunk:'Type A (key-up to key-down, straight 1→1)',patchCords:'one A-to-B and one A-to-A duplex cord',note:'The flip happens in one patch cord.'};
 if(method==='B')return {map:p.map(n=>13-n),trunk:'Type B (key-up to key-up, reversed 1→12)',patchCords:'A-to-B duplex cords at both ends',note:'The flip happens in the trunk; also used for parallel optics (SR4/DR4) end-to-end.'};
 return {map:p.map(n=>n%2?n+1:n-1),trunk:'Type C (key-up to key-down, pair-flipped 1→2, 2→1 …)',patchCords:'A-to-B duplex cords at both ends',note:'The flip happens pair-wise in the trunk; not usable for parallel optics.'};
}
/** Duplex polarity: an A-to-B patch cord lands Tx (position A) on the far Rx (position B). */
export const DUPLEX_POLARITY='A→B: position A at one end is position B at the other, so transmit always meets receive.';

/* ───────────── v29 AI systems: NVIDIA GB300 NVL72 trays, Spectrum-X SN5600, Quantum-X800 Q3400 ─────────────
   Public NVIDIA material (GB300 NVL72 product page, ConnectX-8 / BlueField-3 / SN5600 / Q3400 datasheets).
   Exact faceplate positions are not published at this detail: layouts are illustrative and marked approx. */
Object.assign(MODEL_SLOTS,{'gb300-compute-tray':[],'gb300-nvswitch-tray':[],'gb300-power-shelf':[],'sn5600':[],'q3400':[]});
const QD=(x:number,y:number,label:string,blue:boolean):Extra=>({kind:'module',x,y,w:10,h:10,fill:blue?'#2563eb':'#dc2626',text:'',label});
function aiSpec(m:string|undefined):PanelSpec|undefined{
 switch(m){
  case 'gb300-compute-tray':{
   const jacks:Jack[]=[],extras:Extra[]=[];
   // Two ConnectX-8 IO boards, each carrying two 800G OSFP cages (one per GPU) — HPE GB300 NVL72 QuickSpecs.
   for(let b=0;b<2;b++)extras.push({kind:'module',x:26+b*66,y:-12,w:58,h:23,fill:'#2a3138',text:'',label:`ConnectX-8 IO board ${b+1} (2 × 800G OSFP · GPU ${2*b+1}–${2*b+2})`});
   for(let i=0;i<4;i++)jacks.push({x:30+Math.floor(i/2)*66+(i%2)*26,y:-8,w:24,h:15,type:'qsfp',conn:'OSFP-RHS',label:`CX8 ${i+1} · ConnectX-8 SuperNIC 800G OSFP-RHS flat-top (IO board ${Math.floor(i/2)+1}, backend scale-out, GPU ${i+1})`,legend:`CX${i+1}`});
   for(let i=0;i<2;i++)jacks.push({x:-40+i*24,y:-7,w:20,h:13,type:'qsfp',conn:'QSFP112',label:`DPU p${i} · BlueField-3 B3220 200GbE (frontend, QSFP112 cage)`,legend:`DPU${i}`});
   // Front I/O (Lenovo GB300-NVL72 tech specs): RJ-45 BMC 1GbE + OS management + BlueField-3 DPU OOB, USB 3.0, USB 2.0 (UART), Mini DisplayPort.
   jacks.push({x:-62,y:-6,w:11,h:9,type:'rj45',conn:'management',label:'BMC · 1GbE OOB management (RJ-45)'},{x:-62,y:5,w:11,h:8,type:'rj45',conn:'management',label:'OS management (RJ-45)'},{x:-48,y:6,w:11,h:8,type:'rj45',conn:'management',label:'DPU OOB management (RJ-45)'},{x:-74,y:-8,w:8,h:5,type:'usb',conn:'USB',label:'USB 2.0 · UART service console'},{x:-74,y:0,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0'},{x:-76,y:9,w:7,h:4,type:'blank',conn:'USB',label:'Mini DisplayPort (local video)',legend:'mDP'});
   for(let i=0;i<8;i++)extras.push({kind:'module',x:-184+i*13,y:-19,w:11,h:27,fill:'#2b3138',text:'',label:`E1.S NVMe bay ${i+1}`});
   // LEDs in a column with their legends to the right (clear of each other); power button below them.
   extras.push(...ledCol(158,-16,3,8),{kind:'button',x:176,y:9,w:6,h:6,fill:'#c9d1d6',label:'POWER'});
   return orv3({u:1,body:'#3b444c',bezel:'#8d979f',ink:'#76b900',brand:'NVIDIA',model:'GB300 NVL72 compute tray · 2 × Grace + 4 × Blackwell Ultra',view:'Front I/O',jacks,extras,fans:0,legend:['PWR','STAT','BEACON'],
    rearExtras:[QD(-170,-12,'Coolant supply quick-disconnect (blue)',true),QD(-156,-12,'Coolant return quick-disconnect (red)',false),{kind:'module',x:40,y:-18,w:130,h:36,fill:'#6b7280',text:'NVLink spine connectors',label:'NVLink 5 blind-mate connectors to the rack cable cartridges (1.8 TB/s per GPU)'}],
    note:'1U liquid-cooled tray: 2 Grace CPUs and 4 Blackwell Ultra GPUs on cold plates, 4 × ConnectX-8 800G OSFP on 2 IO boards (2 cages each, one per GPU, backend), BlueField-3 2 × 200G (frontend), front I/O RJ-45 BMC 1GbE + OS management + BlueField-3 DPU OOB + USB 3.0 + USB 2.0 (UART) + Mini DisplayPort (Lenovo GB300-NVL72 tech specs), 8 × E1.S. Rear: NVLink spine blind-mate, coolant QDs, busbar clip. Faceplate positions illustrative (approx).'});
  }
  case 'gb300-nvswitch-tray':{
   const jacks:Jack[]=[{x:-62,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:'MGMT · 1GbE OOB (RJ-45)'},{x:-48,y:-6,w:11,h:9,type:'rj45',conn:'management',label:'Console · RS-232 (RJ-45)'},{x:-34,y:-4,w:8,h:5,type:'usb',conn:'USB',label:'USB · service'}];
   const extras:Extra[]=[{kind:'module',x:0,y:-16,w:80,h:32,fill:'#22302a',text:'NVLink switch',label:'NVLink 5 switch ASIC 1'},{kind:'module',x:86,y:-16,w:80,h:32,fill:'#22302a',text:'NVLink switch',label:'NVLink 5 switch ASIC 2'},...ledCol(-180,-16,3,8)];
   return orv3({u:1,body:'#323a33',bezel:'#7f8a80',ink:'#76b900',brand:'NVIDIA',model:'GB300 NVL72 NVLink switch tray · 2 × NVLink 5 switch',view:'Front',jacks,extras,fans:0,legend:['PWR','STAT','BEACON'],
    rearExtras:[QD(-170,-12,'Coolant supply quick-disconnect (blue)',true),QD(-156,-12,'Coolant return quick-disconnect (red)',false),{kind:'module',x:34,y:-18,w:140,h:36,fill:'#6b7280',text:'NVLink cable cartridge',label:'NVLink spine: copper cable cartridge (field-replaceable)'}],
    note:'9 switch trays form the NVLink 5 domain (72 GPUs, ≈ 130 TB/s). All NVLink cabling is the rear copper spine (cable cartridges), not front ports; the front has only management. Layout illustrative (approx).'});
  }
  case 'gb300-power-shelf':{
   const extras:Extra[]=[];for(let i=1;i<=6;i++)extras.push({kind:'psu',x:-184+(i-1)*52,y:-21,w:48,h:42,fill:'#9aa4ab',text:`PSU ${i}`});
   extras.push(...ledCol(132,-18,3,10));
   return orv3({u:1,body:'#3a4046',bezel:'#5b636a',ink:'#f2f5f6',brand:'ORv3 HPR',model:'33 kW power shelf · 6 × 5.5 kW PSU, 48/50 V busbar',view:'Front',jacks:[{x:150,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:'PMC · shelf power-management controller 1GbE (OOB)'}],extras,
    note:'ORv3 high-power-rack shelf: 6 hot-swap 5.5 kW PSUs (N+1 within the shelf), 33 kW per shelf; NVL72 racks use several shelves N+N across A/B feeds (approx).'});
  }
  case 'sn5600':{
   const jacks:Jack[]=osfp64(p=>`swp${p} · OSFP 800G (2 × 400G)`,p=>String(p));
   jacks.push({x:160,y:-31,w:9,h:6,type:'sfp',conn:'SFP28',label:'swp65 · SFP28 25G'},{x:160,y:-10,w:10,h:8,type:'rj45',conn:'management',label:'eth0 · OOB management (RJ-45)'},{x:160,y:2,w:10,h:8,type:'rj45',conn:'management',label:'Console · RS-232 (RJ-45)'},{x:161,y:14,w:8,h:5,type:'usb',conn:'USB',label:'USB'});
   return rack({u:2,body:'#1d2226',bezel:'#3d454c',ink:'#76b900',brand:'NVIDIA',model:'Spectrum-X SN5600 · 64 × 800G OSFP',view:'Front',jacks,extras:ledCol(-166,-18,4,7),fans:4,
    note:'Spectrum-4 Ethernet switch for Spectrum-X: 64 × 800G OSFP (128 × 400G / 256 × 200G with breakout) + 1 × 25G SFP28, 51.2 Tb/s. Hot-swap PSUs and fans.'});
  }
  case 'q3400':{
   // 72 twin-port OSFP cages, each carrying two 800G XDR logical ports (NVOS names swNp1 / swNp2; splits swNp1s1…).
   const jacks:Jack[]=[];for(let c=0;c<72;c++){const col=Math.floor(c/4),row=c%4;for(const h of [1,2])jacks.push({x:-152+col*16.6,y:-70+row*36+(h-1)*15.5,w:14,h:14,type:'qsfp',conn:'OSFP',label:`sw${c+1}p${h} · 800G XDR (cage ${c+1}, ${h===1?'upper':'lower'} port)`,legend:h===1?String(c+1):''});}
   // NVIDIA Q32xx/Q34xx user manual: front USB 2.0 type A, two MGT ports, the FNM (fabric management) port and the console.
   jacks.push({x:150,y:-70,w:10,h:8,type:'rj45',conn:'management',label:'eth0 · MGT 1 OOB management (RJ-45)'},{x:150,y:-58,w:10,h:8,type:'rj45',conn:'management',label:'eth1 · MGT 2 (RJ-45)'},{x:150,y:-46,w:10,h:8,type:'rj45',conn:'management',label:'Console · RS-232 (RJ-45)'},{x:151,y:-34,w:8,h:5,type:'usb',conn:'USB',label:'USB 2.0 type A'},{x:149,y:-24,w:12,h:9,type:'blank',conn:'management',label:'FNM · fabric management port (UFM)'});
   return rack({u:4,body:'#1d2226',bezel:'#3d454c',ink:'#76b900',brand:'NVIDIA',model:'Quantum-X800 Q3400-RA · 144 × 800G (72 twin-port OSFP)',view:'Front',jacks,extras:ledCol(-168,-70,4,7),fans:10,
    note:'Quantum-X800 InfiniBand XDR switch: 144 ports of 800 Gb/s through 72 twin-port OSFP cages (115.2 Tb/s); NVOS names each logical port swNp1/swNp2 (cage N), e.g. sw23p1.'});
  }
 }
 return undefined;
}
/** Liquid-cooling data per model (direct-to-chip cold plates). Flow and ΔT are vendor-typical (approx). */
export const LIQUID_SPEC:Record<string,{coldPlates:string;flowLpm:number;qd:string;note:string}>={
 'gb300-compute-tray':{coldPlates:'2 × Grace CPU + 4 × Blackwell Ultra GPU + ConnectX-8',flowLpm:11,qd:'Blind-mate / UQD-style supply (blue) & return (red) to the rack manifold',note:'≈ 80–90 % of tray heat to liquid; the rest by rack/row air (approx).'},
 'gb300-nvswitch-tray':{coldPlates:'2 × NVLink 5 switch ASIC',flowLpm:2,qd:'UQD-style supply & return',note:'approx'},
};

/* ───────────── rack elevation level of detail ───────────── */
const SHORT_MODEL:Record<string,string>={'gb300-compute-tray':'compute tray','gb300-nvswitch-tray':'NVLink switch tray','gb300-power-shelf':'power shelf','orv3-power-shelf':'power shelf','orv3-bbu-shelf':'BBU shelf','yosemite-v3':'Yosemite V3 sled','tioga-pass':'Tioga Pass sled'};
/** Short human name of a device's model for group labels ("compute tray", "Catalyst C9300-48P"). */
export const shortModelName=(d:D)=>SHORT_MODEL[d.modelKey??'']??panelSpec(d).model.split(' · ')[0];
export type RackRun={rack:string;model:string;label:string;count:number;total:number;topUnit:number;bottomUnit:number;devices:string[]};
/** Consecutive same-model runs in each rack (top → bottom), for low-zoom elevation labels. `total` counts that model in the whole rack. */
export function rackRuns(board:{racks:{id:string}[];devices:(D&{id:string;rack:string;unit:number})[]},minRun=3):RackRun[]{
 const out:RackRun[]=[];
 for(const r of board.racks){
  const devs=board.devices.filter(d=>d.rack===r.id&&deviceUnits(d)>0).sort((a,b)=>b.unit-a.unit);let cur:RackRun|undefined;
  for(const d of devs){const m=d.modelKey??d.kind,top=d.unit+deviceUnits(d)-1;
   if(cur&&cur.model===m&&cur.bottomUnit===top+1){cur.count++;cur.bottomUnit=d.unit;cur.devices.push(d.id);continue;}
   if(cur&&cur.count>=minRun)out.push(cur);cur={rack:r.id,model:m,label:shortModelName(d),count:1,total:0,topUnit:top,bottomUnit:d.unit,devices:[d.id]};}
  if(cur&&cur.count>=minRun)out.push(cur);
  for(const run of out.filter(x=>x.rack===r.id))run.total=devs.filter(d=>(d.modelKey??d.kind)===run.model).length;
 }
 return out;
}

/* ───────────── v30 field-replaceable modules (network modules, line cards, supervisors) ─────────────
   A module bay lists the cards a technician can seat (real PIDs). The selected card (device.hw.modules[].model,
   default otherwise) decides which jacks the faceplate draws. Slot names stay stable: default cards keep the
   numbering they always had; a swapped card gets its own stable range (see moduleSlotName). */
type CardPorts={n:number;conn:Conn;type:JackType;rate?:number;name:(bay:number,p:number)=>string;poe?:boolean};
export type ModuleCard={pid:string;label:string;kind:'nm'|'lc'|'sup'|'nim'|'blank';ports:CardPorts[];mgmt?:boolean;note?:string;approx?:boolean};
export type ModuleBay={bay:string;num:number;kind:'nm'|'lc'|'sup'|'nim';def:string;options:string[]};
const PG=(n:number,conn:Conn,name:(bay:number,p:number)=>string,o:{rate?:number;poe?:boolean}={}):CardPorts=>({n,conn,type:conn==='RJ45'?'rj45':conn.startsWith('QSFP')||conn.startsWith('OSFP')?'qsfp':'sfp',name,...o});
const C=(pid:string,label:string,kind:ModuleCard['kind'],ports:CardPorts[],o:Partial<ModuleCard>={}):[string,ModuleCard]=>[pid,{pid,label,kind,ports,...o}];
export const MODULE_CARDS:Record<string,ModuleCard>=Object.fromEntries([
 // Catalyst 9300 network modules (C9300-48P / -24P etc.)
 C('C9300-NM-8X','8 × 10G SFP+','nm',[PG(8,'SFP+',(_,p)=>`Te1/1/${p}`)]),
 C('C9300-NM-4G','4 × 1G SFP','nm',[PG(4,'SFP',(_,p)=>`Gi1/1/${p}`)]),
 C('C9300-NM-4M','4 × mGig 100M–10G RJ-45','nm',[PG(4,'RJ45',(_,p)=>`Te1/1/${p}`,{rate:10})]),
 C('C9300-NM-2Q','2 × 40G QSFP+','nm',[PG(2,'QSFP+',(_,p)=>`Fo1/1/${p}`)]),
 C('C9300-NM-2Y','2 × 25G SFP28','nm',[PG(2,'SFP28',(_,p)=>`Twe1/1/${p}`)]),
 // Catalyst 9300X network modules
 C('C9300X-NM-8Y','8 × 1/10/25G SFP28','nm',[PG(8,'SFP28',(_,p)=>`TwentyFiveGigE1/1/${p}`)]),
 C('C9300X-NM-2C','2 × 40/100G QSFP28','nm',[PG(2,'QSFP28',(_,p)=>`HundredGigE1/1/${p}`)]),
 C('C9300X-NM-4C','4 × 40/100G QSFP28','nm',[PG(4,'QSFP28',(_,p)=>`HundredGigE1/1/${p}`)]),
 C('C9300X-NM-8M','8 × mGig 100M–10G RJ-45','nm',[PG(8,'RJ45',(_,p)=>`TenGigabitEthernet1/1/${p}`,{rate:10})]),
 // Catalyst 9200 data sheet, Table 3: the 2Y and 2Q modules fit only the C9200-24PXG / 48PXG, so the C9200-48P takes these
 C('C9200-NM-4X','4 × 1/10G SFP+','nm',[PG(4,'SFP+',(_,p)=>`TenGigabitEthernet1/1/${p}`)]),
 C('C9200-NM-4G','4 × 1G SFP','nm',[PG(4,'SFP',(_,p)=>`GigabitEthernet1/1/${p}`)]),
 C('C9200-NM-BLANK','No network module (blank cover)','blank',[]),
 C('C9300-NM-BLANK','Blank cover','blank',[]),
 // Catalyst 9400 supervisors and line cards (Cisco line-card data sheet)
 C('C9400-SUP-1','Supervisor 1 · 8 × 10G SFP+ uplinks','sup',[PG(8,'SFP+',(b,p)=>`TenGigabitEthernet${b}/0/${p}`)],{mgmt:true}),
 C('C9400-SUP-1XL','Supervisor 1XL · 8 × 10G SFP+ uplinks','sup',[PG(8,'SFP+',(b,p)=>`TenGigabitEthernet${b}/0/${p}`)],{mgmt:true}),
 C('C9400-SUP-1XL-Y','Supervisor 1XL-Y · 8 × 10G uplinks (25G on ports 1 and 5)','sup',[PG(8,'SFP28',(b,p)=>`TwentyFiveGigE${b}/0/${p}`)],{mgmt:true}),
 C('C9400X-SUP-2','Supervisor 2 · 4 × 25G SFP28 + 4 × 100G QSFP28 uplinks','sup',[PG(4,'SFP28',(b,p)=>`TwentyFiveGigE${b}/0/${p}`),PG(4,'QSFP28',(b,p)=>`HundredGigE${b}/0/${p+4}`)],{mgmt:true}),
 C('C9400-SUP-BLANK','Supervisor slot blank cover','blank',[]),
 C('C9400-LC-48U','48 × 1G UPOE (60 W)','lc',[PG(48,'RJ45',(b,p)=>`GigabitEthernet${b}/0/${p}`,{poe:true})]),
 C('C9400-LC-48P','48 × 1G PoE+','lc',[PG(48,'RJ45',(b,p)=>`GigabitEthernet${b}/0/${p}`,{poe:true})]),
 C('C9400-LC-48H','48 × 1G UPOE+ (90 W, 802.3bt)','lc',[PG(48,'RJ45',(b,p)=>`GigabitEthernet${b}/0/${p}`,{poe:true})]),
 C('C9400-LC-48UX','24 × mGig 10G + 24 × 1G UPOE','lc',[PG(24,'RJ45',(b,p)=>`TenGigabitEthernet${b}/0/${p}`,{rate:10,poe:true}),PG(24,'RJ45',(b,p)=>`GigabitEthernet${b}/0/${p+24}`,{poe:true})]),
 C('C9400-LC-48HX','48 × mGig 10G UPOE+ (90 W)','lc',[PG(48,'RJ45',(b,p)=>`TenGigabitEthernet${b}/0/${p}`,{rate:10,poe:true})]),
 C('C9400-LC-48T','48 × 1G (no PoE)','lc',[PG(48,'RJ45',(b,p)=>`GigabitEthernet${b}/0/${p}`)]),
 C('C9400-LC-48S','48 × 1G SFP','lc',[PG(48,'SFP',(b,p)=>`GigabitEthernet${b}/0/${p}`)]),
 C('C9400-LC-24XS','24 × 10G/1G SFP+','lc',[PG(24,'SFP+',(b,p)=>`TenGigabitEthernet${b}/0/${p}`)]),
 C('C9400-LC-24S','24 × 1G SFP','lc',[PG(24,'SFP',(b,p)=>`GigabitEthernet${b}/0/${p}`)]),
 C('C9400-LC-48XS','48 × 10G/1G SFP+','lc',[PG(48,'SFP+',(b,p)=>`TenGigabitEthernet${b}/0/${p}`)]),
 C('C9400-LC-BLANK','Line-card slot blank cover','blank',[]),
 // Nexus 9500 line cards / supervisors
 C('N9K-X9736C-FX','36 × 100G QSFP28 (MACsec)','lc',[PG(36,'QSFP28',(b,p)=>`Ethernet${b}/${p}`)]),
 C('N9K-X9732C-EX','32 × 100G QSFP28','lc',[PG(32,'QSFP28',(b,p)=>`Ethernet${b}/${p}`)]),
 C('N9K-X9716D-GX','16 × 400G QSFP-DD','lc',[PG(16,'QSFP-DD',(b,p)=>`Ethernet${b}/${p}`)]),
 C('N9K-X97160YC-EX','48 × 25G SFP28 + 4 × 100G QSFP28','lc',[PG(48,'SFP28',(b,p)=>`Ethernet${b}/${p}`),PG(4,'QSFP28',(b,p)=>`Ethernet${b}/${p+48}`)]),
 C('N9K-SUP-B+','Supervisor B+ (mgmt, console, USB)','sup',[],{mgmt:true}),
 C('N9K-SUP-A+','Supervisor A+ (mgmt, console, USB)','sup',[],{mgmt:true}),
 C('N9K-C9508-LC-BLANK','Line-card blank','blank',[]),
 C('N9K-SUP-BLANK','Supervisor blank','blank',[]),
 // Arista 7800R4
 C('7800R4C-36PE-LC','36 × 800G OSFP (7800R4C-36PE)','lc',[PG(36,'OSFP',(b,p)=>`Ethernet${b}/${p}/1`)]),
 C('7800R4-36D-LC','36 × 400G QSFP-DD','lc',[PG(36,'QSFP-DD',(b,p)=>`Ethernet${b}/${p}/1`)],{approx:true,note:'QSFP-DD 400G variant (approximate PID).'}),
 C('7800R4-SUP','Supervisor (mgmt, console, USB)','sup',[],{mgmt:true,approx:true}),
 C('7800-LC-BLANK','Line-card blank','blank',[]),
 C('7800-SUP-BLANK','Supervisor blank','blank',[]),
 // Cisco NIM serial WAN modules for the Catalyst 8300 / ISR 4000 NIM bays (Cisco "Serial Network Interface Modules" data
 // sheet): Smart Serial 26-pin (LFH-26) ports, sync up to 8 Mb/s, DTE or DCE set by the attached cable, HDLC / PPP / Frame
 // Relay. Interface names Serial0/<NIM bay>/<port>.
 C('NIM-2T','2-port serial WAN (Smart Serial, sync/async)','nim',[{n:2,type:'serial',conn:'SmartSerial',name:(b,p)=>`Serial0/${b}/${p-1}`}]),
 C('NIM-4T','4-port serial WAN (Smart Serial, sync/async)','nim',[{n:4,type:'serial',conn:'SmartSerial',name:(b,p)=>`Serial0/${b}/${p-1}`}]),
 C('NIM-BLANK','NIM slot blank cover','blank',[]),
 // Juniper EX4300 uplink module (EX4300 hardware documentation: the single front-panel slot of the 24/48-port models
 // takes EX-UM-4X4SFP; the 8-port and QSFP variants fit only the -32F/-48MP, which are not in the app).
 C('EX-UM-4X4SFP','4 × 1/10G SFP+','nm',[PG(4,'SFP+',(_,p)=>`xe-0/2/${p-1}`)]),
 C('EX-UM-BLANK','Uplink slot blank cover','blank',[],{approx:true,note:'Cover PID is illustrative: every empty slot ships with a blank cover for EMI and airflow.'}),
 // Juniper EX4400 extension modules (EX4400 hardware documentation: one slot on every model, hot-insertable/removable FRUs).
 C('EX4400-EM-4S','4 × 1/10G SFP+','nm',[PG(4,'SFP+',(_,p)=>`xe-0/2/${p-1}`)]),
 C('EX4400-EM-4Y','4 × 1/10/25G SFP28','nm',[PG(4,'SFP28',(_,p)=>`xe-0/2/${p-1}`)]),
 C('EX4400-EM-1C','1 × 40/100G QSFP28','nm',[PG(1,'QSFP28',()=>`et-0/2/0`)]),
 C('EX4400-EM-BLANK','Extension slot blank cover','blank',[],{approx:true,note:'Cover PID is illustrative: every empty slot ships with a blank cover for EMI and airflow.'}),
]);
const BAYS=(spec:[string,number,ModuleBay['kind'],string,string[]][]):ModuleBay[]=>spec.map(([bay,num,kind,def,options])=>({bay,num,kind,def,options}));
const C9400_LC=['C9400-LC-48U','C9400-LC-48P','C9400-LC-48H','C9400-LC-48UX','C9400-LC-48HX','C9400-LC-48T','C9400-LC-48S','C9400-LC-24S','C9400-LC-24XS','C9400-LC-48XS','C9400-LC-BLANK'],C9400_SUP=['C9400-SUP-1','C9400-SUP-1XL','C9400-SUP-1XL-Y','C9400X-SUP-2','C9400-SUP-BLANK'];
const N9K_LC=['N9K-X9736C-FX','N9K-X9732C-EX','N9K-X9716D-GX','N9K-X97160YC-EX','N9K-C9508-LC-BLANK'],N9K_SUP=['N9K-SUP-B+','N9K-SUP-A+','N9K-SUP-BLANK'],R4_LC=['7800R4C-36PE-LC','7800R4-36D-LC','7800-LC-BLANK'],R4_SUP=['7800R4-SUP','7800-SUP-BLANK'];
export const MODULE_BAYS:Record<string,ModuleBay[]>={
 'c9300-48p':BAYS([['NM',1,'nm','C9300-NM-8X',['C9300-NM-8X','C9300-NM-4G','C9300-NM-4M','C9300-NM-2Q','C9300-NM-2Y','C9300-NM-BLANK']]]),
 'c9300x-48hx':BAYS([['NM',1,'nm','C9300X-NM-8Y',['C9300X-NM-8Y','C9300X-NM-2C','C9300X-NM-4C','C9300X-NM-8M','C9300-NM-BLANK']]]),
 'c9200-48p':BAYS([['NM',1,'nm','C9200-NM-4X',['C9200-NM-4X','C9200-NM-4G','C9200-NM-BLANK']]]),
 'ex4300-48p':BAYS([['PIC2',2,'nm','EX-UM-4X4SFP',['EX-UM-4X4SFP','EX-UM-BLANK']]]),
 'ex4400-48p':BAYS([['EM',2,'nm','EX4400-EM-4Y',['EX4400-EM-4Y','EX4400-EM-4S','EX4400-EM-1C','EX4400-EM-BLANK']]]),
 'c9407r':BAYS([['LC1',1,'lc','C9400-LC-48U',C9400_LC],['LC2',2,'lc','C9400-LC-48U',C9400_LC],['SUP3',3,'sup','C9400-SUP-1',C9400_SUP],['SUP4',4,'sup','C9400-SUP-BLANK',C9400_SUP],['LC5',5,'lc','C9400-LC-24XS',C9400_LC],['LC6',6,'lc','C9400-LC-48T',C9400_LC],['LC7',7,'lc','C9400-LC-BLANK',C9400_LC]]),
 'nexus-9508':BAYS([['LC1',1,'lc','N9K-X9736C-FX',N9K_LC],['LC2',2,'lc','N9K-X9736C-FX',N9K_LC],['LC3',3,'lc','N9K-X97160YC-EX',N9K_LC],['LC4',4,'lc','N9K-X9736C-FX',N9K_LC],['LC5',5,'lc','N9K-C9508-LC-BLANK',N9K_LC],['LC6',6,'lc','N9K-C9508-LC-BLANK',N9K_LC],['LC7',7,'lc','N9K-C9508-LC-BLANK',N9K_LC],['LC8',8,'lc','N9K-C9508-LC-BLANK',N9K_LC],['SUP27',27,'sup','N9K-SUP-B+',N9K_SUP],['SUP28',28,'sup','N9K-SUP-BLANK',N9K_SUP]]),
 'c8300-2n2s-4t2x':BAYS([['NIM1',1,'nim','NIM-BLANK',['NIM-BLANK','NIM-2T','NIM-4T']],['NIM2',2,'nim','NIM-BLANK',['NIM-BLANK','NIM-2T','NIM-4T']]]),
 'arista-7804r4':BAYS([['SUP1',1,'sup','7800R4-SUP',R4_SUP],['SUP2',2,'sup','7800-SUP-BLANK',R4_SUP],['LC3',3,'lc','7800R4C-36PE-LC',R4_LC],['LC4',4,'lc','7800R4C-36PE-LC',R4_LC],['LC5',5,'lc','7800-LC-BLANK',R4_LC],['LC6',6,'lc','7800-LC-BLANK',R4_LC]]),
};
type HwMods={hw?:{modules?:{slot:string;model?:string;installed?:boolean}[]}};
/** Card selected in a bay: the device's hw.modules[].model when it names a card this bay accepts, else the default. */
/** Model key for module bays (the legacy default switch is a C9300-48P). */
export const modKey=(d:D)=>d.modelKey??(d.reference?'':d.kind==='switch'?'c9300-48p':d.kind==='router'?'c8300-2n2s-4t2x':'');
export function bayCard(d:D,bay:string):ModuleCard|undefined{
 const b=MODULE_BAYS[modKey(d)]?.find(x=>x.bay===bay);if(!b)return;
 const m=(d as HwMods).hw?.modules?.find(x=>x.slot===bay)?.model;return MODULE_CARDS[m&&b.options.includes(m)?m:b.def];
}
export const moduleOptions=(d:D,bay:string):ModuleCard[]=>(MODULE_BAYS[modKey(d)]?.find(x=>x.bay===bay)?.options??[]).map(p=>MODULE_CARDS[p]);
/** Cache signature of the selected cards (empty when every bay holds its default). */
export function modSig(d:D):string{
 const bays=MODULE_BAYS[modKey(d)];if(!bays)return '';
 return bays.map(b=>{const c=bayCard(d,b.bay)!;return c.pid===b.def?'':`${b.bay}=${c.pid}`;}).filter(Boolean).join(',');
}
/** Lay one card's ports out inside its slot rectangle (odd top / even bottom, like the real faceplates). */
function cardJacks(card:ModuleCard,bay:ModuleBay,r:{x:number;y:number;w:number;h:number},slotOf:(conn:Conn,i:number)=>string|undefined):Jack[]{
 const out:Jack[]=[];const total=card.ports.reduce((t,g)=>t+g.n,0);if(!total&&!card.mgmt)return out;
 let x=r.x+(card.mgmt?64:30);const avail=r.w-(x-r.x)-8;
 // vendor pitch per connector (SFP 14.4 mm, QSFP 19 mm, OSFP 23 mm, RJ-45 14 mm) in panel units, scaled down only if the card is too narrow
 const realPitch=(g:typeof card.ports[number])=>g.type==='qsfp'?(g.conn.startsWith('OSFP')?16.4:13.6):g.type==='sfp'?10.3:9.9;
 const need=card.ports.reduce((t,g)=>t+Math.ceil(g.n/2)*realPitch(g),0)+(card.ports.length-1)*4,fit=Math.min(1,avail/Math.max(1,need));
 let cu=0,fo=0;
 for(const g of card.ports){
  // Horizontal line cards (N9508, 7800R4, C9400): cages lie flat — landscape, in stacked belly-to-belly pairs.
  const pitch=realPitch(g)*fit,big=g.type==='qsfp',w=Math.min(pitch*.92,big?18:g.type==='sfp'?11:9),h=big?Math.min(r.h*.36,w*(g.conn.startsWith('OSFP')?.58:.47)):g.type==='sfp'?Math.min(7,w*.62):7.4;
  for(let p=1;p<=g.n;p++){const col=Math.floor((p-1)/2),row=(p-1)%2;
   const idx=g.conn==='RJ45'?++cu:++fo;
   out.push({x:x+col*pitch,y:r.y+r.h/2-(row?-2:h+2),w,h,type:g.type,conn:g.conn,label:g.name(bay.num,p),slot:slotOf(g.conn,idx),module:bay.bay,...(g.rate?{rate:g.rate}:{})});}
  x+=Math.ceil(g.n/2)*pitch+4*fit;
 }
 if(card.mgmt)out.push({x:r.x+8,y:r.y+r.h/2-9,w:10,h:8,type:'rj45',conn:'management',label:`Slot ${bay.num} · Mgmt (RJ-45)`,module:bay.bay},{x:r.x+22,y:r.y+r.h/2-9,w:10,h:8,type:'rj45',conn:'management',label:`Slot ${bay.num} · Console (RJ-45)`,module:bay.bay},{x:r.x+36,y:r.y+r.h/2-7.5,w:8,h:5,type:'usb',conn:'USB',label:`Slot ${bay.num} · USB`,module:bay.bay});
 return out;
}
/** Generic modular chassis: slots stacked top to bottom, PSUs in a row at the bottom. */
function chassisSpec(model:string,d:D|undefined,o:{rear?:Extra[];u:number;brand:string;title:string;body:string;bezel:string;ink:string;/** one row per entry; an array puts bays side by side (left to right) */order:(string|string[])[];/** non-bay modules drawn as one extra row below the slots (e.g. system controllers) */extraRow?:{text:string;label:string}[];psus:number;psuLabel?:string;note:string;slotName:(bay:ModuleBay,card:ModuleCard,conn:Conn,i:number)=>string|undefined;fans?:number}):PanelSpec{
 const bays=MODULE_BAYS[model],H=o.u*U_H,top=-H/2+8,psuH=Math.min(56,H*.14),slotArea=H-16-psuH-8,slotH=slotArea/o.order.length,x0=-158,w=316;
 const jacks:Jack[]=[],extras:Extra[]=[];
 const rows=o.order.length+(o.extraRow?.length?1:0),rowH=slotArea/rows;void slotH;
 o.order.forEach((row,k)=>{const ids=Array.isArray(row)?row:[row],cw=w/ids.length,y=top+k*rowH;
  ids.forEach((bayId,c)=>{const bay=bays.find(b=>b.bay===bayId)!,card=d?bayCard(d,bayId)!:MODULE_CARDS[bay.def],x=x0+c*cw,cw2=cw-(ids.length>1?3:0);
   extras.push({kind:'module',x,y,w:cw2,h:rowH-3,fill:card.kind==='blank'?'#3a4046':card.kind==='sup'?'#2f3a44':'#2a3036',text:card.kind==='blank'?`Slot ${bay.num} · blank`:card.kind==='sup'?`${bayId} · ${card.pid}`:'',label:`${bayId}: ${card.pid} — ${card.label}`});
   jacks.push(...cardJacks(card,bay,{x,y,w:cw2,h:rowH-3},(conn,i)=>o.slotName(bay,card,conn,i)));});
 });
 if(o.extraRow?.length){const n=o.extraRow.length,cw=w/n,y=top+o.order.length*rowH;o.extraRow.forEach((m,c)=>extras.push({kind:'module',x:x0+c*cw,y,w:cw-3,h:rowH-3,fill:'#2b343c',text:m.text,label:m.label}));}
 const pw=w/o.psus;for(let i=0;i<o.psus;i++)extras.push({kind:'psu',x:x0+i*pw+1,y:H/2-psuH-6,w:pw-3,h:psuH,fill:'#9aa4ab',text:`PSU ${i+1}`});
 extras.push(...ledCol(-166,top+4,3,7));
 // a chassis with its own rear module column (fabric modules + fan trays) draws no generic rear fans on top of it (QA40b)
 return rack({u:o.u,body:o.body,bezel:o.bezel,ink:o.ink,brand:o.brand,model:o.title,view:'Front',jacks,extras,fans:o.rear?0:o.fans??1,note:o.note,...(o.rear?{rearExtras:o.rear}:{})});
}
/** Rear module column of a chassis: n fabric modules side by side above a row of fan trays. */
const chassisRear=(u:number,fm:number,fans:number,fmPid:string,fanPid:string):Extra[]=>{const H=u*U_H,fw=300/fm,fh=H*.45,top=-H/2+10,out:Extra[]=[];for(let i=0;i<fm;i++)out.push({kind:'module',x:-150+i*fw,y:top,w:fw-4,h:fh,fill:'#30363c',text:`FM${i+1}`,label:`Fabric module ${i+1} · ${fmPid}`});const tw=300/fans;for(let i=0;i<fans;i++)out.push({kind:'module',x:-150+i*tw,y:top+fh+8,w:tw-4,h:H*.38,fill:'#25292d',text:`FAN ${i+1}`,label:`Fan tray ${i+1} · ${fanPid}`});return out;};
/** Default slot names of a chassis' default population (the numbering old saves use). */
const defaultNames=new Map<string,Map<string,string[]>>();
function defaultBayNames(model:string,build:()=>PanelSpec,kind:D['kind']):Map<string,string[]>{
 let m=defaultNames.get(model);if(m)return m;m=new Map();
 for(const j of assignSlots(build().jacks,kind))if(j.module&&j.slot){const l=m.get(j.module)??[];l.push(j.slot);m.set(j.module,l);}
 defaultNames.set(model,m);return m;
}
const C9407R_ORDER=['LC1','LC2','SUP3','SUP4','LC5','LC6','LC7'];
function c9407rSpec(d?:D):PanelSpec{
 const base=(dev?:D)=>chassisSpec('c9407r',dev,{u:10,brand:'Cisco',title:'Catalyst C9407R · 7-slot modular chassis',body:'#22272b',bezel:'#3d444a',ink:'#e9eef0',order:C9407R_ORDER,psus:8,
  note:'7 slots: line cards in 1–2 and 5–7, supervisors in 3–4; up to 8 PSUs at the bottom. Default population: 2 × C9400-LC-48U, SUP-1, LC-24XS, LC-48T, two blank covers. Swap cards in Anatomy (supervisor 40G uplink mode not modeled).',
  slotName:()=>undefined});
 if(!d||!modSig(d))return base();
 // A swapped card gets Cu/Fo 1000 + bay·100 + n; untouched cards keep their default names.
 const def=defaultBayNames('c9407r',()=>base(),'switch'),spec=base(d),counters=new Map<string,number>();
 return {...spec,jacks:spec.jacks.map(j=>{if(!j.module||(j.type!=='rj45'&&j.type!=='sfp'&&j.type!=='qsfp')||j.conn==='management')return j;
  const bay=MODULE_BAYS.c9407r.find(b=>b.bay===j.module)!,card=bayCard(d,bay.bay)!,k=(counters.get(j.module)??0)+1;counters.set(j.module,k);
  const same=card.pid===bay.def;return {...j,slot:same?def.get(j.module)?.[k-1]:`${j.type==='rj45'?'Cu':'Fo'}${1000+bay.num*100+k}`};})};
}
// Nexus 9508 HIG: line cards 1–8 top to bottom, then the two supervisors (slots 27/28) side by side, then the system controllers (29/30)
const N9508_ORDER:(string|string[])[]=['LC1','LC2','LC3','LC4','LC5','LC6','LC7','LC8',['SUP27','SUP28']];
function n9508Spec(d?:D):PanelSpec{
 return chassisSpec('nexus-9508',d,{u:13,brand:'Cisco',title:'Nexus 9508 · 8-slot modular chassis',body:'#25292d',bezel:'#454c53',ink:'#e9eef0',order:N9508_ORDER,extraRow:[{text:'SC1 · N9K-SC-A',label:'System controller 1 (slot 29) · N9K-SC-A'},{text:'SC2 · N9K-SC-A',label:'System controller 2 (slot 30) · N9K-SC-A'}],psus:8,fans:3,
  rear:chassisRear(13,6,3,'N9K-C9508-FM-E2','N9K-C9508-FAN'),
  note:'Front (Nexus 9508 HIG): line cards 1–8 top to bottom, supervisors 27/28 side by side, system controllers 29/30, up to 8 × 3 kW PSUs at the bottom. Rear: 6 fabric modules (slots 21–26, N9K-C9508-FM-E2 for the -FX/-EX cards) and 3 fan trays. Default: 3 × X9736C-FX + X97160YC-EX.',
  slotName:(bay,_c,conn,i)=>`${conn==='RJ45'?'Cu':'Fo'}${bay.num*100+i}`});
}
const R4_ORDER=['LC3','LC4','SUP1','SUP2','LC5','LC6'];
function r4Spec(d?:D):PanelSpec{
 return chassisSpec('arista-7804r4',d,{u:10,brand:'Arista',title:'7804R4 · 4-slot modular chassis (7800R4)',body:'#2a2e33',bezel:'#474e55',ink:'#eef2f4',order:R4_ORDER,psus:8,fans:3,
  rear:chassisRear(10,6,3,'7804R4-FM','FAN-7804'),
  note:'7804R4 (10 RU, Arista 7800R4 datasheet): 2 supervisors (slots 1–2), 4 line-card slots (3–6) and 8 grid-redundant PSU slots (24 kW) insert from the front; 6 fabric slots and the fan trays from the rear. 74 kg empty / 203 kg fully loaded, 6801 W max. Default: 2 × 7800R4C-36PE line cards (36 × 800G OSFP).',
  slotName:(bay,_c,conn,i)=>`${conn==='RJ45'?'Cu':'Fo'}${bay.num*100+i}`});
}
/** Fixed switches with one network-module bay: swap the NM's jacks in place (front ports keep their names). */
function nmSwap(d:D,base:PanelSpec,match:RegExp,r:{x:number;y:number;w:number;h:number}):PanelSpec{
 const bay=MODULE_BAYS[modKey(d)][0],card=bayCard(d,bay.bay)!;
 const named=assignSlots(base.jacks,d.kind),kept=named.filter(j=>!match.test(j.label));
 const fr=kept.filter(j=>j.slot?.startsWith('Cu')).length;
 const nm=cardJacks(card,bay,{x:r.x-30,y:r.y,w:r.w+30,h:r.h},(conn,i)=>conn==='RJ45'?`Cu${fr+i}`:`Fo${i}`).map(j=>({...j,x:j.x,y:j.y}));
 const modRe=/C9[23]00X?-NM-\w+|EX-UM-\w+|EX4400-EM-\w+/;
 return {...base,model:modRe.test(base.model)?base.model.replace(modRe,card.pid):`${base.model} · ${card.pid}`,jacks:[...kept,...nm],note:`${base.note??''} Network module: ${card.pid} (${card.label}).`.trim()};
}
/** Catalyst 8300-2N2S-4T2X with NIM serial cards: Smart Serial ports drawn inside their NIM bay, slot ids Se1… in bay
    order (NIM1 ports first), CLI names Serial0/<bay>/<port>. */
function c8300Nims(d:D):PanelSpec{
 const {modelKey:_,...rest}=d as D&HwMods;void _;delete (rest as HwMods).hw;const base=baseSpec({...rest,kind:'router',modelKey:undefined,reference:undefined} as D);
 const rect:Record<string,{x:number;y:number;w:number;h:number}>={NIM1:{x:-160,y:-2,w:84,h:22},NIM2:{x:-70,y:-2,w:84,h:22}};
 const jacks:Jack[]=[];let se=0;const cards:string[]=[];
 for(const bay of MODULE_BAYS['c8300-2n2s-4t2x']){const card=bayCard(d,bay.bay)!,r=rect[bay.bay];if(card.kind==='blank')continue;cards.push(`${bay.bay}: ${card.pid}`);
  // LFH-26 Smart Serial receptacle ≈ 18.3 × 8.6 mm (13.2 × 6.2 panel units)
  const n=card.ports.reduce((t,g)=>t+g.n,0),W=n>2?12:13.2,H=6.2,gap=Math.max(2,(r.w-14-n*W)/Math.max(1,n-1));
  card.ports.forEach(g=>{for(let p=1;p<=g.n;p++)jacks.push({x:r.x+7+(p-1)*(W+gap),y:r.y+r.h/2-H/2+2,w:W,h:H,type:'serial',conn:'SmartSerial',label:`${g.name(bay.num,p)} · Smart Serial (V.35 / X.21 / RS-232 by cable)`,slot:`Se${++se}`,module:bay.bay});});}
 const extras=base.extras.map(e=>{const m=e.kind==='module'?/^NIM (\d)$/.exec(e.text??''):null;if(!m)return e;const b=`NIM${m[1]}`,c=bayCard(d,b)!;return c.kind==='blank'?e:{...e,fill:'#2a3036',text:'',label:`${b} · ${c.pid}`};});
 for(const bay of MODULE_BAYS['c8300-2n2s-4t2x']){const c=bayCard(d,bay.bay)!;if(c.kind==='blank')continue;const r=rect[bay.bay];extras.push({kind:'text',x:r.x+3,y:r.y-1,w:30,h:5,text:c.pid});}
 return {...base,jacks:[...base.jacks,...jacks],extras,note:`${base.note??''} Serial WAN: ${cards.join(', ')} — Smart Serial ports; the cable end decides DTE or DCE (the DCE end supplies the clock).`.trim()};
}
/** Specs that depend on the seated modules (called before the fixed-model builders). */
function modularSpec(d:D):PanelSpec|undefined{
 const m=d.modelKey;
 if(m==='c9407r')return c9407rSpec(d);
 if(m==='nexus-9508')return n9508Spec(d);
 if(m==='arista-7804r4')return r4Spec(d);
 const mk=modKey(d);
 if(mk==='c8300-2n2s-4t2x'&&modSig(d))return c8300Nims(d);
 if((mk==='c9300-48p'||mk==='c9300x-48hx'||mk==='c9200-48p')&&modSig(d)){const {modelKey:_,...rest}=d as D&HwMods;void _;delete (rest as HwMods).hw;const base=mk==='c9300-48p'?baseSpec({...rest,modelKey:undefined} as D):mk==='c9200-48p'?newSpec2(mk)!:newSpec(mk)!;
  return nmSwap(d,base,mk==='c9300-48p'?/^Te1\/1\//:mk==='c9200-48p'?/^TenGigabitEthernet1\/1\//:/^TwentyFiveGigE1\/1\//,mk==='c9200-48p'?{x:118,y:-13,w:26,h:27}:{x:116,y:-13,w:46,h:27});}
 if((mk==='ex4300-48p'||mk==='ex4400-48p')&&modSig(d)){const {modelKey:_,...rest}=d as D&HwMods;void _;delete (rest as HwMods).hw;const base=mk==='ex4300-48p'?baseSpec({...rest,modelKey:'ex4300-48p'} as D):newSpec2(mk)!;
  return nmSwap(d,base,/^xe-0\/2\//,{x:118,y:-13,w:26,h:27});}
 return undefined;
}

/* ───────────── v30 catalog: Arista (latest), Ubiquiti UniFi (latest), Nexus 9508 ───────────── */
Object.assign(MODEL_SLOTS,Object.fromEntries(['arista-7060x6-64pe','arista-7050dx4-32s','arista-7050cx4-24d8','arista-7280cr3a-32d4','arista-7804r4','arista-720xp-48zc2','arista-722xpm-48zy8','arista-710p-16p','nexus-9508','udm-pro-max','ucg-ultra','ucg-max','udr7','ux7','usw-pro-max-24-poe','usw-pro-max-48-poe','usw-enterprise-24-poe','usw-pro-aggregation','usw-flex-25g-8-poe','usw-flex-2.5g-8-poe','usw-lite-8-poe','usw-lite-16-poe','u7-pro','u7-pro-max','u7-pro-wall','u7-outdoor','unvr','unvr-pro','g5-bullet','g5-dome','pdu-1u-c13c19','pdu-1u-nema','opengear-cm8148','pdu-0u-ap8868'].map(k=>[k,[]])));
const AR={body:'#2a2e33',bezel:'#474e55',ink:'#eef2f4',brand:'Arista'},UBQ={body:'#e9ecee',bezel:'#c3cacd',ink:'#1f2a2f',brand:'Ubiquiti'};
const rj=(n:number,o:{x0:number;y0?:number;pitch?:number;block?:number;blockGap?:number;name:(n:number)=>string;rate?:(n:number)=>number|undefined;first?:number}):Jack[]=>
 field(n,{x0:o.x0,y0:o.y0??-9,pitch:o.pitch??8.9,rowGap:10.5,block:o.block??6,blockGap:o.blockGap??3.6,w:7.8,h:7.4,type:'rj45',conn:'RJ45',name:k=>o.name(k+(o.first??0)),slot:()=>undefined}).map((j,k)=>{const r=o.rate?.(k+1+(o.first??0));return r?{...j,rate:r}:j;});
const sfps=(n:number,o:{x0:number;conn:Conn;name:(i:number)=>string;pitch?:number;y0?:number}):Jack[]=>cages(n,{x0:o.x0,y0:o.y0??-9,pitch:o.pitch??11,rowGap:10.5,w:9,h:6.6,type:'sfp',conn:o.conn,name:o.name,slot:()=>undefined});
const ubqRow=(n:number,o:{x0:number;name:(n:number)=>string;rate?:(n:number)=>number|undefined;first?:number;pitch?:number})=>rj(n,{x0:o.x0,pitch:o.pitch??10.4,block:6,blockGap:5,name:o.name,rate:o.rate,first:o.first});
const ubqDisplay=(x:number):Extra[]=>[{kind:'module',x,y:-12,w:24,h:16,fill:'#0f1b24',text:'',label:'1.3" touchscreen (status display)'},{kind:'led',x:x+28,y:-12,w:3,h:3,fill:'#3b82f6',label:'STATUS'}];
const hdd=(n:number,x0:number,y:number,w:number,h:number):Extra[]=>Array.from({length:n},(_,i)=>({kind:'module',x:x0+i*(w+3),y,w,h,fill:'#d5dbde',text:'',label:`HDD bay ${i+1} (3.5"/2.5")`}));
/** UniFi recessed factory-reset button (every current UniFi gateway/switch tech-spec sheet lists "(1) Factory reset"). */
const UBQ_RESET=(x:number,y:number):Extra=>({kind:'button',x,y,w:3,h:3,fill:'#9aa3a9',label:'Factory reset (recessed pin button)'});
/** 0.96" LCM status display of the UniFi desktop gateways (UCG-Ultra / UCG-Max / UDR7 / UX7 tech specs). */
/** The real front of a UniFi desk gateway: the 0.96" status display (LCM) and the logo; the ports are on the back. */
const UBQ_FRONT=()=>({view:'Front · status display',extras:[{kind:'module' as const,x:-9,y:-8,w:18,h:16,fill:'#0f1b24',text:'',label:'0.96" status display (LCM)'},{kind:'text' as const,x:-8,y:10,w:16,h:5,text:'UniFi'}],note:'Front: the 0.96" status display; all ports, power and the reset button are on the back.'});
const UBQ_LCM=(x:number,y=-8,w=18,h=16):Extra=>({kind:'module',x,y,w,h,fill:'#0f1b24',text:'',label:'0.96" status display (LCM)'});
/* QA40c (part C) legends: Wedge 100S system LEDs are Power + Heartbeat (Edgecore Wedge 100-32X datasheet); SN5600's 4th LED is the
   blue UID (NVIDIA SN5400/SN5600 QSG LED table); DL380 Gen11 rear UID LED (HPE QuickSpecs); single-LED UniFi desk units say STATUS. */
Object.assign(LEGEND,{'wedge100s-32x':['PWR','HB'],'sn5600':['STATUS','FAN','PSU','UID'],'dl380-g11':['UID'],
 'ucg-ultra':['STATUS'],'ucg-max':['STATUS'],'udr7':['STATUS'],'ux7':['STATUS'],'usw-flex-25g-8-poe':['STATUS'],'usw-flex-2.5g-8-poe':['STATUS'],'usw-lite-8-poe':['STATUS'],'usw-lite-16-poe':['STATUS'],'g5-bullet':['STATUS'],
 'udm-pro-max':['STATUS'],'usw-pro-max-24-poe':['STATUS'],'usw-pro-max-48-poe':['STATUS'],'usw-enterprise-24-poe':['STATUS'],'usw-pro-aggregation':['STATUS'],'unvr':['STATUS'],'unvr-pro':['STATUS']});
function v30Spec(m:string|undefined):PanelSpec|undefined{
 switch(m){
  // ── Arista data centre ──
  case 'arista-7060x6-64pe':{
   const q=osfp64(p=>`Ethernet${p}/1`,p=>String(p));
   const s=sfps(2,{x0:150,conn:'SFP+',name:i=>`Ethernet${64+i}`,y0:-6,pitch:0}).map((j,k)=>({...j,x:150,y:k?8:-6}));
   const svc:Jack[]=[{x:148,y:-32,w:9,h:8,type:'rj45',conn:'management',label:'Management1 · RJ-45'},{x:148,y:20,w:9,h:8,type:'rj45',conn:'management',label:'Console (RJ-45)'},{x:149,y:31,w:7,h:3.5,type:'usb',conn:'USB',label:'USB Type-A'}];
   return rack({u:2,...AR,model:'7060X6-64PE · 64 × 800G OSFP + 2 × 10G SFP+ (Tomahawk 5)',view:'Front',jacks:[...q,...s,...svc],extras:ledCol(-166,-30,4,8),fans:4,
    note:'2RU: 64 × 800G OSFP as 32 belly-to-belly pairs in 16 columns (ports 1–32 upper pairs, 33–64 lower; odd above even), 2 × SFP+ at the right, status LEDs at the left. Removable supervisor, PSUs and fans at the rear (Arista datasheet).'});
  }
  case 'arista-7050dx4-32s':{
   const q=grid(32,{x0:-152,y0:-15,pitch:18.2,rowGap:16,w:16,h:12,conn:'QSFP-DD',name:p=>`Ethernet${p}/1`});
   return rack({u:1,...AR,model:'7050DX4-32S · 32 × 400G QSFP-DD + 2 × 10G SFP+',view:'Front',jacks:[...q,...sfps(2,{x0:146,conn:'SFP+',name:i=>`Ethernet${32+i}`,pitch:0}).map((j,k)=>({...j,x:146,y:k?2:-12}))],extras:ledCol(-164,-15,4,7),fans:5,
    note:'1RU, 32 × 400G QSFP-DD (12.8 Tb/s) + 2 × SFP+ (Arista 7050X4 datasheet).'});
  }
  case 'arista-7050cx4-24d8':{
   const a=grid(24,{x0:-152,y0:-15,pitch:16.6,rowGap:16,w:14.5,h:12,conn:'QSFP56',name:p=>`Ethernet${p}/1`});
   const b=grid(8,{x0:52,y0:-15,pitch:18.2,rowGap:16,w:16,h:12,conn:'QSFP-DD',name:p=>`Ethernet${24+p}/1`});
   return rack({u:1,...AR,model:'7050CX4-24D8 · 24 × 200G QSFP56 + 8 × 400G QSFP-DD + 2 × SFP+',view:'Front',jacks:[...a,...b,...sfps(2,{x0:146,conn:'SFP+',name:i=>`Ethernet${32+i}`,pitch:0}).map((j,k)=>({...j,x:146,y:k?2:-12}))],extras:ledCol(-164,-15,4,7),fans:5,
    note:'1RU, 24 × QSFP56 200G, 8 × QSFP-DD 400G and 2 × SFP+ (Arista 7050X4 datasheet).'});
  }
  case 'arista-7280cr3a-32d4':{
   const a=grid(32,{x0:-152,y0:-15,pitch:16.4,rowGap:16,w:14.5,h:12,conn:'QSFP28',name:p=>`Ethernet${p}/1`});
   const b=grid(4,{x0:118,y0:-15,pitch:19,rowGap:16,w:16,h:12,conn:'QSFP-DD',name:p=>`Ethernet${32+p}/1`});
   return rack({u:1,...AR,model:'7280CR3-32D4 · 32 × 100G QSFP28 + 4 × 400G QSFP-DD',view:'Front',jacks:[...a,...b],extras:ledCol(-164,-15,4,7),fans:3,
    note:'1RU Jericho2C deep-buffer router: 32 × 100G QSFP28 and 4 × 400G QSFP-DD (Arista 7280R3 datasheet).'});
  }
  // ── Arista campus ──
  case 'arista-720xp-48zc2':{
   const r=rj(48,{x0:-160,pitch:9.9,blockGap:1.4,name:n=>`Ethernet${n}`,rate:n=>n<=40?2.5:5});
   const s=sfps(4,{x0:96,pitch:10.4,conn:'SFP28',name:i=>`Ethernet${48+i}`});
   const q=grid(2,{x0:124,y0:-13,pitch:0,rowGap:14,w:13,h:6.1,conn:'QSFP28',name:p=>`Ethernet${52+p}/1`}).map((j,k)=>({...j,x:124,y:k?2:-10}));
   return rack({u:1,...AR,model:'720XP-48ZC2 · 40 × 2.5G (30 W) + 8 × 5G (60 W) PoE, 4 × 25G, 2 × 100G',view:'Front',jacks:[...r,...s,...q],extras:[...ledCol(147,-12,3,7)],fans:3,
    note:'Ports 1–40 mGig 100M–2.5G @ 30 W, 41–48 mGig 100M–5G @ 60 W, 4 × SFP28 and 2 × QSFP28 uplinks (Arista 720XP datasheet). PoE budget depends on the PSUs fitted (illustrative).'});
  }
  case 'arista-722xpm-48zy8':{
   const r=rj(48,{x0:-128,name:n=>`Ethernet${n}`,rate:()=>2.5});
   const s=sfps(8,{x0:106,conn:'SFP28',name:i=>`Ethernet${48+i}`,pitch:12});
   return rack({u:1,...AR,model:'722XPM-48ZY8 · 48 × 2.5G (60 W PoE) + 8 × 25G SFP28, MACsec',view:'Front',jacks:[...r,...s],extras:ledCol(-162,-12,3,7),fans:3,
    note:'48 × mGig 100M–2.5G @ 60 W PoE and 8 × 25G SFP28 uplinks with 256-bit MACsec (Arista 722XPM datasheet). PoE budget illustrative.'});
  }
  case 'arista-710p-16p':{
   // Half-width 1U, fanless: two fit side by side on a rack tray (Arista 710P datasheet: 248 mm deep, 2.3 kg).
   const a=rj(12,{x0:-74,pitch:9.6,name:n=>`Ethernet${n} · 1G PoE 30 W`});
   const b=rj(2,{x0:-14,pitch:9.6,first:12,name:n=>`Ethernet${n} · 5G PoE 60 W`,rate:()=>5});
   const c:Jack[]=[{x:-2,y:-9,w:7.8,h:7.4,type:'rj45',conn:'RJ45',label:'Ethernet15 · 5G · PoE PD in, up to 90 W',legend:'15',rate:5},{x:-2,y:1.5,w:7.8,h:7.4,type:'rj45',conn:'RJ45',label:'Ethernet16 · 5G',legend:'16',rate:5}];
   const s=[...sfps(2,{x0:12,conn:'SFP+',name:i=>`Ethernet${16+i}`}),/* 710P QSG fig 8-2: no management port — in-band only; USB + console */{x:31,y:-10,w:7,h:3.5,type:'usb' as const,conn:'USB' as const,label:'USB Type-A'},{x:30,y:1,w:9,h:7,type:'rj45' as const,conn:'management' as const,label:'Console (RJ-45)'},{x:44,y:-5,w:9,h:8,type:'blank' as const,conn:'management' as const,label:'DC power input (external PSU; or PoE PD on Ethernet15)'}];
   return {...rack({u:1,...AR,model:'710P-16P · half-width fanless PoE',view:'Front',jacks:[...a,...b,...c,...s],extras:[...ledCol(-84,-10,3,6),{kind:'button',x:-84,y:10,w:4,h:4,fill:'#c9d1d6',label:'MODE'}],fans:0,
    note:'Half-width 1U fanless switch (two per 1U tray): 12 × 1G PoE (30 W), 2 × 5G PoE (60 W), one 5G PD port that can power the switch from 802.3bt (90 W), one 5G and 2 × 10G SFP+ (Arista 710P datasheet).'}),w:180};
  }
  // ── UniFi gateways ──
  case 'udm-pro-max':{
   const lan=ubqRow(8,{x0:-104,name:n=>`Port ${n} (LAN, GbE)`}).map(j=>({...j,y:j.y-3}));
   const jacks:Jack[]=[...lan,{x:-50,y:-12,w:7.8,h:7.4,type:'rj45',conn:'RJ45',label:'Port 9 (WAN, 2.5 GbE)',rate:2.5},...sfps(2,{x0:-30,conn:'SFP+',y0:-12,name:i=>i===1?'Port 10 (WAN 2, 10G SFP+)':'Port 11 (LAN, 10G SFP+)'})];
   return rack({u:1,...UBQ,model:'UDM-Pro-Max',view:'Front',jacks,extras:[...ubqDisplay(-150),UBQ_RESET(-122,5),...hdd(2,40,-15,58,30)],legend:['STATUS'],fans:1,
    note:'Front: touchscreen, 8 × GbE LAN, 2.5 GbE WAN, 2 × 10G SFP+ (WAN 2 / LAN), factory-reset button, two hot-swap 3.5" HDD bays on the right (Ubiquiti tech specs; reset position approximated). Internal 100 W PSU; RPS DC input at the rear.'});
  }
  case 'ucg-ultra':
   return desk({w:150,h:40,...UBQ,model:'UniFi Cloud Gateway Ultra (UCG-Ultra)',view:'Ports (back)',jacks:[...[1,2,3,4].map((n,i):Jack=>({x:-60+i*13,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:`Port ${n} (LAN, GbE)`})),{x:-4,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:'Port 5 (WAN, 2.5 GbE)',rate:2.5},{x:20,y:-4,w:10,h:6,type:'usb',conn:'USB',label:'USB-C power (5 V / 3 A)'}],
    extras:[{kind:'led',x:62,y:-2,w:3,h:3,fill:'#3b82f6'},UBQ_RESET(68,-1)],otherFace:UBQ_FRONT(),legend:['STATUS'],fans:0,note:'4 × GbE LAN, 1 × 2.5 GbE WAN, USB-C power (5 V / 3 A), factory-reset button at the back; the 0.96" status display is on the front (Ubiquiti tech specs).'});
  case 'ucg-max':
   return desk({w:170,h:42,...UBQ,model:'UniFi Cloud Gateway Max (UCG-Max)',view:'Ports (back)',jacks:[...[1,2,3,4].map((n,i):Jack=>({x:-66+i*13,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:`Port ${n} (LAN, 2.5 GbE)`,rate:2.5})),{x:-10,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:'Port 5 (WAN, 2.5 GbE)',rate:2.5},{x:14,y:-4,w:10,h:6,type:'usb',conn:'USB',label:'USB-C power (5 V / 5 A, adapter included)'}],
    extras:[{kind:'led',x:68,y:-2,w:3,h:3,fill:'#3b82f6'},UBQ_RESET(76,-1),{kind:'module',x:30,y:10,w:30,h:6,fill:'#c9d1d6',text:'',label:'M.2 NVMe slot (internal; 512 GB pre-installed, none on UCG-Max-NS)'}],otherFace:UBQ_FRONT(),legend:['STATUS'],fans:0,note:'5 × 2.5 GbE (1 WAN + 4 LAN), USB-C power 5 V / 5 A, 0.96" status display (front), factory-reset button, internal M.2 NVMe for UniFi Protect, fanless (Ubiquiti UCG-Max datasheet).'});
  case 'udr7':
   return desk({w:170,h:46,...UBQ,model:'UniFi Dream Router 7 (UDR7)',view:'Ports (back)',jacks:[...[1,2,3].map((n,i):Jack=>({x:-70+i*13,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:`Port ${n} (LAN, 2.5 GbE${n===3?', PoE out 15.4 W (802.3af)':''})`,rate:2.5})),{x:-28,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:'Port 4 (WAN, 2.5 GbE)',rate:2.5},{x:-10,y:-5,w:11,h:7,type:'sfp',conn:'SFP+',label:'Port 5 (WAN 2, 10G SFP+)'},{x:26,y:-5,w:9,h:8,type:'blank',conn:'management',label:'AC power inlet (internal 50 W PSU, 100–240 V)'}],
    extras:[{kind:'module',x:8,y:-3,w:9,h:3,fill:'#2b3035',text:'',label:'microSD slot (64 GB pre-installed, UniFi Protect)'},UBQ_RESET(40,-1),{kind:'led',x:72,y:-2,w:4,h:4,fill:'#3b82f6'}],otherFace:UBQ_FRONT(),legend:['STATUS'],fans:0,note:'Wi-Fi 7 router: 4 × 2.5 GbE (one PoE out, 15.4 W; one WAN) and a 10G SFP+ WAN; internal 50 W AC/DC PSU (AC cord, no adapter); pre-installed 64 GB microSD; 0.96" status display; factory-reset button; no USB (Ubiquiti tech specs). PoE-out port number approximated; the status display is on the front face.'});
  case 'ux7':
   return desk({w:120,h:40,...UBQ,model:'UniFi Express 7 (UX7)',view:'Ports (back)',jacks:[{x:-40,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:'Port 1 (WAN, 10 GbE)',rate:10},{x:-24,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:'Port 2 (LAN, 2.5 GbE)',rate:2.5},{x:-6,y:-4,w:10,h:6,type:'usb',conn:'USB',label:'USB-C power (5 V / 5 A)'}],
    extras:[UBQ_RESET(10,-1),{kind:'led',x:38,y:-2,w:4,h:4,fill:'#3b82f6'}],otherFace:UBQ_FRONT(),legend:['STATUS'],fans:0,note:'Wi-Fi 7 gateway: 10 GbE WAN, 2.5 GbE LAN, USB-C power (5 V / 5 A), factory-reset button at the back; 0.96" status display on the front (Ubiquiti tech specs).'});
  // ── UniFi switches ──
  case 'usw-pro-max-24-poe':{
   const r=ubqRow(24,{x0:-112,name:n=>`Port ${n} (${n>16?'2.5 GbE PoE++ 60 W':n>8?'GbE PoE++ 60 W':'GbE PoE+ 32 W'})`,rate:n=>n>16?2.5:undefined});
   return rack({u:1,...UBQ,model:'USW-Pro-Max-24-PoE',view:'Front',jacks:[...r,...sfps(2,{x0:62,conn:'SFP+',name:i=>`Port ${24+i} (10G SFP+)`,pitch:12})],extras:[...ubqDisplay(-150),UBQ_RESET(-122,5),{kind:'text',x:-112,y:12,w:60,h:6,text:'ETHERLIGHTING',label:'Etherlighting: per-port colour light ring (VLAN / speed / PoE indication)'}],legend:['STATUS'],fans:2,
    note:'8 × 2.5 GbE PoE++ (60 W, ports 17–24), 8 × GbE PoE++ (60 W, ports 9–16), 8 × GbE PoE+ (32 W, ports 1–8), 2 × 10G SFP+, 400 W PoE budget, Etherlighting per-port light rings, factory-reset button (Ubiquiti tech specs; PoE++ on ports 9–24; reset position approximated).'});
  }
  case 'usw-pro-max-48-poe':{
   const r=ubqRow(48,{x0:-128,pitch:8.9,name:n=>`Port ${n} (${n>40?'2.5 GbE PoE++ 64 W':n>32?'2.5 GbE PoE+ 32 W':n>24?'GbE PoE++ 64 W':'GbE PoE+ 32 W'})`,rate:n=>n>32?2.5:undefined});
   return rack({u:1,...UBQ,model:'USW-Pro-Max-48-PoE',view:'Front',jacks:[...r,...sfps(4,{x0:112,conn:'SFP+',name:i=>`Port ${48+i} (10G SFP+)`,pitch:12})],extras:ubqDisplay(-160).map(e=>({...e,x:e.x+(e.kind==='screen'?2:0)})),legend:['STATUS'],fans:2,
    note:'1–24 GbE PoE+ (32 W), 25–32 GbE PoE++ (64 W), 33–40 2.5 GbE PoE+ (32 W), 41–48 2.5 GbE PoE++ (64 W), 4 × 10G SFP+, 720 W PoE budget (Ubiquiti tech specs; the PoE block split follows the vendor group order, as on the Pro Max 24).'});
  }
  case 'usw-enterprise-24-poe':{
   const r=ubqRow(24,{x0:-112,name:n=>`Port ${n} (${n<=12?'GbE':'2.5 GbE'} PoE+)`,rate:n=>n>12?2.5:undefined});
   return rack({u:1,...UBQ,model:'USW-Enterprise-24-PoE',view:'Front',jacks:[...r,...sfps(2,{x0:62,conn:'SFP+',name:i=>`Port ${24+i} (10G SFP+)`,pitch:12})],extras:ubqDisplay(-150),legend:['STATUS'],fans:2,
    note:'1–12 GbE PoE+, 13–24 2.5 GbE PoE+, 2 × 10G SFP+, 400 W PoE budget, Layer 3 (Ubiquiti; 1G block first per the vendor port order and the Pro Max family convention).'});
  }
  case 'usw-pro-aggregation':{
   const a=cages(28,{x0:-120,y0:-9,pitch:11.2,rowGap:10.5,w:9,h:6.6,type:'sfp',conn:'SFP+',name:i=>`Port ${i} (10G SFP+)`,slot:()=>undefined});
   const b=cages(4,{x0:44+40,y0:-9,pitch:13,rowGap:10.5,w:10,h:6.8,type:'sfp',conn:'SFP28',name:i=>`Port ${28+i} (25G SFP28)`,slot:()=>undefined});
   return rack({u:1,...UBQ,model:'USW-Pro-Aggregation',view:'Front',jacks:[...a,...b],extras:ubqDisplay(-152),legend:['STATUS'],fans:2,
    note:'28 × 10G SFP+ and 4 × 25G SFP28 uplinks, Layer 3, internal 100 W PSU with USP-RPS DC backup input (Ubiquiti datasheet).'});
  }
  case 'usw-flex-25g-8-poe':
  case 'usw-flex-2.5g-8-poe':
   return desk({w:190,h:44,...UBQ,model:'UniFi Switch Flex 2.5G 8 PoE (USW-Flex-2.5G-8-PoE)',view:'Ports',jacks:[...ubqRow(8,{x0:-80,pitch:12,name:n=>`Port ${n} (2.5 GbE PoE++ 64 W)`,rate:()=>2.5}),{x:-18,y:-9,w:7.8,h:7.4,type:'rj45',conn:'RJ45',label:'Port 9 (10 GbE · PoE+++ in)',rate:10},{x:-6,y:-8,w:10,h:6.6,type:'sfp',conn:'SFP+',label:'Port 10 (10G SFP+)'},{x:12,y:-5,w:9,h:8,type:'blank',conn:'management',label:'DC power input (optional 210 W adapter)'}],
    extras:[UBQ_RESET(25,-1),{kind:'led',x:40,y:-2,w:4,h:4,fill:'#3b82f6'}],legend:['STATUS'],fans:0,note:'8 × 2.5 GbE, all PoE++ out (up to 64 W per port); 10G uplink as RJ-45 (takes PoE+++ to power the switch: 76 W PoE out) or SFP+; 196 W PoE with the optional adapter; recessed reset button beside the power input (Ubiquiti spec table via Techolam / StorageReview).'});
  case 'usw-lite-8-poe':
   return desk({w:170,h:40,...UBQ,model:'UniFi Switch Lite 8 PoE (USW-Lite-8-PoE)',view:'Ports',jacks:[...[1,2,3,4,5,6,7,8].map((n,i):Jack=>({x:-70+i*13,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:`Port ${n} (GbE${n<=4?' PoE+':''})`})),{x:38,y:-5,w:9,h:8,type:'blank',conn:'management',label:'DC power input (52 V adapter)'}],
    extras:[{kind:'led',x:56,y:-2,w:4,h:4,fill:'#3b82f6'}],legend:['STATUS'],fans:0,note:'8 × GbE, ports 1–4 PoE+ (52 W budget), external adapter (Ubiquiti datasheet; PoE ports drawn as 1–4, positions approximated).'});
  case 'usw-lite-16-poe':
   return desk({w:240,h:44,...UBQ,model:'UniFi Switch Lite 16 PoE (USW-Lite-16-PoE)',view:'Front',jacks:[...ubqRow(16,{x0:-100,pitch:11,name:n=>`Port ${n} (GbE${n<=8?' PoE+':''})`})],
    extras:[{kind:'led',x:-112,y:-2,w:4,h:4,fill:'#3b82f6'}],legend:['STATUS'],fans:0,note:'16 × GbE, ports 1–8 PoE+ (45 W budget), fanless (Ubiquiti datasheet; PoE ports drawn as 1–8, positions approximated).'});
  // ── UniFi Wi-Fi 7 APs ──
  case 'u7-pro':case 'u7-pro-max':
   return {w:150,h:150,u:0,shape:'disk',body:'#f4f6f7',bezel:'#d5dbde',ink:'#1f2a2f',brand:'Ubiquiti',model:m==='u7-pro'?'UniFi U7 Pro · Wi-Fi 7 (6 GHz)':'UniFi U7 Pro Max · Wi-Fi 7 (6 GHz)',view:'Ceiling AP',jacks:[{x:-6,y:62,w:12,h:9,type:'rj45',conn:'RJ45',label:'PoE In · Ethernet 2.5 GbE (802.3at PoE+ in)',rate:2.5}],extras:[{kind:'led',x:-3,y:-3,w:6,h:6,fill:'#3b82f6'}],note:m==='u7-pro'?'Tri-band Wi-Fi 7 (2.4/5/6 GHz), 2.5 GbE PoE+ uplink, ~21 W (Ubiquiti).':'Tri-band Wi-Fi 7 with Real-Time Spectral Analysis, 2.5 GbE PoE+ uplink, 25 W max (Ubiquiti tech specs). Radios not simulated.'};
  case 'u7-pro-wall':
   return {w:110,h:170,u:0,shape:'ap',body:'#f4f6f7',bezel:'#d5dbde',ink:'#1f2a2f',brand:'Ubiquiti',model:'UniFi U7 Pro Wall · Wi-Fi 7',view:'Wall AP',jacks:[{x:-6,y:70,w:12,h:9,type:'rj45',conn:'RJ45',label:'PoE In · Ethernet 2.5 GbE (802.3at PoE+ in)',rate:2.5}],extras:[{kind:'led',x:-3,y:-60,w:6,h:6,fill:'#3b82f6'}],note:'Wall-mount tri-band Wi-Fi 7, 2.5 GbE PoE+, 22 W max (Ubiquiti tech specs).'};
  case 'u7-outdoor':
   return {w:110,h:180,u:0,shape:'ap',body:'#f4f6f7',bezel:'#d5dbde',ink:'#1f2a2f',brand:'Ubiquiti',model:'UniFi U7 Outdoor · Wi-Fi 7 (IPX6)',view:'Outdoor AP',jacks:[{x:-6,y:76,w:12,h:9,type:'rj45',conn:'RJ45',label:'Ethernet 2.5 GbE (802.3at PoE+ in, weatherproof gland)',rate:2.5}],extras:[{kind:'led',x:-3,y:-64,w:6,h:6,fill:'#3b82f6'}],note:'Dual-band (2.4/5 GHz) Wi-Fi 7 with a directional internal and two external omni antennas, IPX6, 2.5 GbE PoE+, 19 W max (Ubiquiti tech specs).'};
  // ── UniFi Protect ──
  case 'unvr':
   return rack({u:1,...UBQ,model:'UNVR',view:'Front',jacks:[{x:-60,y:-9,w:7.8,h:7.4,type:'rj45',conn:'RJ45',label:'Port 1 (GbE)'},{x:-48,y:-9,w:10,h:6.6,type:'sfp',conn:'SFP+',label:'Port 2 (10G SFP+)'}],extras:[...ubqDisplay(-150),...hdd(4,-20,-15,44,30)],legend:['STATUS'],fans:1,
    note:'4 × 2.5"/3.5" HDD/SSD bays (75 W drive budget), GbE + 10G SFP+, UniFi Protect console (Ubiquiti tech specs).'});
  case 'unvr-pro':
   return rack({u:2,...UBQ,model:'UNVR-Pro',view:'Front',jacks:[{x:-120,y:24,w:7.8,h:7.4,type:'rj45',conn:'RJ45',label:'Port 1 (GbE)'},{x:-106,y:24,w:10,h:6.6,type:'sfp',conn:'SFP+',label:'Port 2 (10G SFP+)'}],extras:[{kind:'module',x:-150,y:-30,w:34,h:24,fill:'#0f1b24',text:'',label:'Touchscreen (status display)'},{kind:'led',x:-158,y:-20,w:3,h:3,fill:'#3b82f6'},...hdd(7,-90,-32,32,52)],legend:['STATUS'],fans:2,
    note:'2U, 7 × 2.5"/3.5" HDD/SSD bays (135 W drive budget), GbE + 10G SFP+, up to 70 cameras HD / 35 × 2K (Ubiquiti Protect camera limits).'});
  case 'g5-bullet':
   return desk({w:130,h:48,body:'#f4f6f7',bezel:'#d5dbde',ink:'#1f2a2f',brand:'Ubiquiti',model:'UniFi Protect G5 Bullet (2K)',view:'Camera',jacks:[{x:40,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:'PoE In · Ethernet 10/100 MbE (802.3af PoE in)',rate:0.1}],extras:[{kind:'module',x:-60,y:-16,w:30,h:32,fill:'#20262b',text:'',label:'Lens + IR LEDs (9 m / 30 ft night vision)'},{kind:'led',x:-20,y:-12,w:3,h:3,fill:'#3b82f6'},{kind:'module',x:-20,y:4,w:4,h:4,fill:'#2b3035',text:'',label:'Microphone'},{kind:'button',x:20,y:-2,w:4,h:4,fill:'#9aa3a9',label:'Factory reset'}],legend:['STATUS'],fans:0,note:'2K bullet camera: 10/100 MbE RJ-45, 802.3af PoE (4 W max), IR to 9 m (30 ft), built-in microphone, factory-reset button (Ubiquiti G5 Bullet tech specs).'});
  case 'g5-dome':
   return {w:120,h:120,u:0,shape:'disk',body:'#f4f6f7',bezel:'#d5dbde',ink:'#1f2a2f',brand:'Ubiquiti',model:'UniFi Protect G5 Dome',view:'Camera',jacks:[{x:-6,y:48,w:12,h:9,type:'rj45',conn:'RJ45',label:'PoE In · Ethernet 10/100 MbE (802.3af PoE in)',rate:0.1}],extras:[{kind:'led',x:-3,y:-3,w:6,h:6,fill:'#20262b'}],note:'2K dome camera: 10/100 MbE RJ-45, 802.3af PoE (5 W max), IR to 9 m (Ubiquiti G5 Dome specs).'};
  case 'nexus-9508':return n9508Spec();
  case 'arista-7804r4':return r4Spec();
  // ── service plane: rack PDUs and a console (terminal) server ──
  case 'pdu-1u-c13c19':{
   const out:Jack[]=[];
   for(let i=0;i<24;i++)out.push({x:-128+Math.floor(i/2)*16.5,y:i%2?2:-12,w:9,h:8.5,type:'blank',conn:'management',label:`Outlet ${i+1} (C13)`});
   for(let i=0;i<6;i++)out.push({x:72+Math.floor(i/2)*21,y:i%2?2:-13,w:13,h:10,type:'blank',conn:'management',label:`Outlet ${25+i} (C19)`});
   out.push({x:-160,y:-11,w:10,h:8,type:'rj45',conn:'RJ45',label:'Network (SNMP / HTTPS metering)'},{x:-160,y:1,w:10,h:8,type:'rj45',conn:'management',label:'Serial console (RJ-45, PDU setup)'},{x:140,y:-5,w:12,h:9,type:'blank',conn:'management',label:'Power input cord (208 V 3-phase, hardwired)'});
   return rack({u:1,body:'#1e2226',bezel:'#3a4148',ink:'#e9eef0',brand:'Rack PDU',model:'Metered PDU · 24 × C13 + 6 × C19 (208 V)',view:'Outlets',jacks:out,extras:[{kind:'module',x:-148,y:-12,w:16,h:10,fill:'#0f1b24',text:'',label:'Load display (A / kW per bank)'},{kind:'led',x:-146,y:4,w:3,h:3,fill:'#3fd27c'}],legend:['STATUS'],fans:0,
    note:'Metered rack PDU: 24 × IEC C13 and 6 × C19 outlets, per-outlet load in telemetry. Name it "… A" or "… B" for the A/B feed. Patch PSU inlets to outlets with C13/C14 or C19/C20 cords (Anatomy → PSU inlet).'});
  }
  case 'pdu-0u-ap8868':{
   // Vertical ZeroU strip (drawn top → bottom): 6 groups of 6 × C13 with one C19 each, display + network at the top,
   // breakers between groups; input cord exits at the top. Group layout approximated from APC photos.
   const out:Jack[]=[];let n=0,y=-262;
   for(let g=0;g<6;g++){for(let i=0;i<6;i++){out.push({x:-6,y,w:12,h:9,type:'blank',conn:'management',label:`Outlet ${++n} (C13)`});y+=11;}y+=3;out.push({x:-8,y,w:16,h:12,type:'blank',conn:'management',label:`Outlet ${++n} (C19)`});y+=18;}
   // keep outlet numbering C13 first then C19 per service.ts: renumber so C13 = 1–36, C19 = 37–42
   let c13=0,c19=36;for(const j of out){if(j.label.includes('C13'))j.label=`Outlet ${++c13} (C13)`;else j.label=`Outlet ${++c19} (C19)`;}
   out.push({x:-6,y:-292,w:12,h:9,type:'rj45',conn:'RJ45',label:'Network (SNMP / HTTPS metering)'},{x:-6,y:-280,w:12,h:9,type:'rj45',conn:'management',label:'Serial console (RJ-45)'});
   return {w:44,h:600,u:0,shape:'rack',body:'#1e2226',bezel:'#3a4148',ink:'#e9eef0',brand:'APC',model:'AP8868 · 0U metered PDU',view:'Outlets (vertical)',jacks:out,extras:[{kind:'module',x:-14,y:-298,w:28,h:4,fill:'#0f1b24',text:'',label:'Load display (A per phase)'},{kind:'led',x:12,y:-280,w:3,h:3,fill:'#3fd27c'}],legend:['STATUS'],fans:0,
    note:'ZeroU vertical PDU in the rack side channel (left = feed A, right = feed B): 36 × C13 + 6 × C19, 10,000 VA at 208 V 3-phase (35 A max, ≈ 8 kW usable at 80 %), CS8365 input. Real size 1829 × 56 × 51 mm (drawn compressed).'};
  }
  case 'pdu-1u-nema':{
   const out:Jack[]=[];
   for(let i=0;i<8;i++)out.push({x:-110+i*22,y:-6,w:12,h:12,type:'blank',conn:'management',label:`Outlet ${i+1} (5-15R)`});
   for(let i=0;i<2;i++)out.push({x:80+i*30,y:-8,w:18,h:16,type:'blank',conn:'management',label:`Outlet ${9+i} (L6-30R)`});
   out.push({x:-150,y:-5,w:12,h:9,type:'blank',conn:'management',label:'Power input cord (hardwired)'});
   return rack({u:1,body:'#24282c',bezel:'#41484f',ink:'#e9eef0',brand:'Rack PDU',model:'Basic PDU · 8 × NEMA 5-15R + 2 × L6-30R',view:'Outlets',jacks:out,extras:[{kind:'led',x:-160,y:-2,w:3,h:3,fill:'#3fd27c'}],legend:['POWER'],fans:0,
    note:'Office / edge power: NEMA 5-15R (120 V) for adapter and C14 gear via NEMA 5-15P → C13 cords; L6-30R (208 V 30 A) for C20 inlets via L6-30P → C19 cords (illustrative).'});
  }
  case 'opengear-cm8148':{
   const ser:Jack[]=[];for(let i=0;i<48;i++)ser.push({x:-130+Math.floor(i/2)*9.4,y:i%2?1.5:-9,w:7.8,h:7.4,type:'rj45',conn:'management',label:`ports-${i+1} · Serial ${i+1} (RS-232 console, straight/rollover)`,legend:String(i+1)});
   const net:Jack[]=[{x:100,y:-9,w:7.8,h:7.4,type:'rj45',conn:'RJ45',label:'net1 · GbE'},{x:100,y:1.5,w:7.8,h:7.4,type:'rj45',conn:'RJ45',label:'net2 · GbE'},{x:112,y:-8,w:9,h:6.6,type:'sfp',conn:'SFP+',label:'net3 · SFP+ (10G)'},{x:112,y:2,w:9,h:6.6,type:'sfp',conn:'SFP+',label:'net4 · SFP+ (10G)'},{x:126,y:-9,w:7.8,h:7.4,type:'rj45',conn:'management',label:'Console · local RJ-45 (Cisco rolled X1)'},{x:126,y:2,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0 host 1'},{x:136,y:2,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0 host 2'}];
   return rack({u:1,body:'#1f2a33',bezel:'#3b4a56',ink:'#e9eef0',brand:'Opengear',model:'CM8148-10G console server · 48 × serial',view:'Front',jacks:[...ser,...net],extras:ledCol(-160,-10,3,7),legend:['POWER','STATUS','ALARM'],fans:0,
    note:'Out-of-band console server (CM8148-10G): 48 RJ-45 serial ports (software-selectable straight/rollover, 50–230400 bps), 2 × 1000BASE-T + 2 × 10G SFP+ uplinks; dual AC PSUs (2 × C14), passive cooling, 20/39 W.'});
  }
 }
 return undefined;
}

/* ───────────── Ciena optical + XGS-PON, OCP fabric & DC-site commercial platforms ───────────── */
Object.assign(MODEL_SLOTS,Object.fromEntries(['f5-r2800','cisco-sns-3615','cradlepoint-e3000','mikrotik-ccr2004-16g-2s','ciena-8112','ciena-3803-mtl','pon-splitter-1x32','ciena-rls','ciena-waveserver-5','arista-7060dx4-32','arista-7808r3','zpe-nodegrid-t48r','qfx10002-72q','mx304','srx1500','asr9902','asr9001','c9800-40','c9500-32c','arista-720xp-48txh','arista-7010tx-48','arista-7050sx3-48yc8','arista-7304x3','ptx10008','cisco-8808','polatis-7000n','fap-ose-4u'].map(k=>[k,[]])));
Object.assign(LEGEND,{
 'ciena-8112':['PWR','STAT','ALM','SYNC'],'ciena-3803-mtl':['PWR','PON','ALM'],'ciena-rls':['PWR','ALM','ACT','OSC'],'ciena-waveserver-5':['PWR','STAT','ALM','FAN'],
 'wedge400c':['SYS','FAN','PSU','BMC'],'minipack3':['SYS','FAN','PSU','BMC'],'arista-7060dx4-32':['STATUS','FAN','PSU1','PSU2'],'arista-7388x5':['SYS','FAN','PSU','BMC'],'arista-7808r3':['STATUS','FAN','PSU'],
 'zpe-nodegrid-t48r':['POWER','STATUS','ALARM'],'qfx10002-72q':['ALM','SYS','MST'],'mx304':['ALM','SYS','MST'],'srx1500':['ALM','PWR','STAT'],
 'asr9902':['SYS','STAT','ALM'],'asr9001':['SYS','STAT','ALM'],'c9800-40':['PWR','SYS','ALM','HA'],'c9500-32c':['SYST','STAT','ACTV'],'arista-720xp-48txh':['STATUS','FAN','PSU'],
 'arista-7010tx-48':['STATUS','FAN','PSU'],'arista-7050sx3-48yc8':['STATUS','FAN','PSU1','PSU2'],'arista-7304x3':['STATUS','FAN','PSU'],
 'ptx10008':['ALM','SYS','MST'],'cisco-8808':['SYS','STAT','ALM'],'polatis-7000n':['PWR','STAT','ALM'],
 'f5-r2800':['PWR','STAT','ALM','HA'],'cisco-sns-3615':['PWR','SYS','ID'],'mikrotik-ccr2004-16g-2s':['PWR','USR','FAULT'],
});
const CIENA={body:'#1b2229',bezel:'#394552',ink:'#eef3f7',brand:'Ciena'};
const JUN={body:'#2a2d30',bezel:'#484f55',ink:'#eef2f4',brand:'Juniper'};
const CIS={body:'#38424a',bezel:'#5c6973',ink:'#eef2f4',brand:'Cisco'};

function siteHardwareSpec(m:string|undefined):PanelSpec|undefined{
 switch(m){
  case 'ciena-8112':{
   const s=cages(36,{x0:-148,y0:-10,pitch:12.4,rowGap:12,w:10.5,h:7,type:'sfp',conn:'SFP28',name:i=>`Ethernet${i} · 1/10/25G SFP28 / XGS-PON uOLT`,slot:()=>undefined});
   const q=grid(4,{x0:84,y0:-12,pitch:18,rowGap:13,w:14,h:10,conn:'QSFP-DD',name:i=>`Ethernet${36+i} · 100/200/400G QSFP-DD`});
   const svc:Jack[]=[{x:132,y:-10,w:9,h:7.5,type:'rj45',conn:'management',label:'Mgmt · 1GbE RJ-45'},{x:132,y:2,w:8,h:5,type:'usb',conn:'USB',label:'Console · USB-C'}];
   return rack({u:1,...CIENA,model:'8112 · XGS-PON OLT Aggregator (36 × SFP28/uOLT + 4 × QSFP-DD)',view:'Front',jacks:[...s,...q,...svc],extras:ledCol(-162,-12,4,7),fans:4,
    note:'1RU SAOS 10 OLT aggregator: 36 × 1/10/25G SFP28 cages accept 10G XGS-PON Micro-OLT pluggables (XGSPON-OLT) + 4 × 100/200/400G QSFP-DD uplinks (2 grey + 2 grey/coherent); 1+1 PSUs, 4 hot-swap fans.'});
  }
  case 'ciena-3803-mtl':{
   const lan:Jack[]=Array.from({length:4},(_,i)=>({x:-50+i*14,y:-6,w:11,h:9,type:'rj45',conn:'RJ45',label:`ETH ${i+1} · 10/100/1000BASE-T OOB`,legend:String(i+1)}));
   const usb:Jack[]=[{x:18,y:-4,w:8,h:5,type:'usb',conn:'USB',label:'USB-C 2.0 host · data + power to 0473 console server'}];
   return desk({w:176,h:40,...CIENA,model:'3803-MTL · DCOM 4-Port XGS-PON ONU',view:'Front (canopy slot)',
    jacks:[{x:-76,y:-6,w:12,h:12,type:'lc',conn:'PON',label:'XGS-PON · SC/APC (10G sym, Rx 1577 nm / Tx 1270 nm)',slot:'Fo1',legend:'PON'},...lan,...usb],
    extras:ledRow(46,-1,3,12),fans:0,
    note:'Fanless DCOM XGS-PON ONU module (48 VDC, 7/8.5 W) for the Ciena 0480 canopy: 1 × SC/APC XGS-PON uplink, 4 × 10/100/1000BASE-T RJ-45 OOB ports, 1 × USB-C host for the 0473 console server (4 × RS-232). OMCI-managed by parent 8112 OLT.'});
  }
  case 'pon-splitter-1x32':{
   const trunk:Jack={x:-154,y:-6,w:12,h:12,type:'lc',conn:'PON',label:'PON Trunk · SC/APC (from OLT)',slot:'Fo1',legend:'IN'};
   const br:Jack[]=Array.from({length:32},(_,i)=>({x:-130+Math.floor(i/2)*17.4,y:i%2?2:-11,w:11,h:8,type:'lc',conn:'PON',label:`Branch ${i+1} · SC/APC (to ONU)`,slot:`Fo${i+2}`,legend:String(i+1)}));
   return rack({u:1,body:'#1e252a',bezel:'#3e4b54',ink:'#e9eef0',brand:'Passive PON',model:'1×32 Optical Splitter · SC/APC (OS2, ≈17 dB loss)',view:'Front',jacks:[trunk,...br],
    extras:[{kind:'text',x:-164,y:-18,w:32,h:6,text:'TRUNK'},{kind:'text',x:-130,y:-19,w:90,h:6,text:'1×32 SC/APC BRANCHES'}],fans:0,
    note:'Unpowered 1×32 PLC passive optical splitter: Fo1 takes the SC/APC trunk from an OLT port (XGSPON-OLT or GPON-OLT); Fo2–Fo33 feed up to 32 ONUs/ONTs.'});
  }
  case 'ciena-rls':{
   const sfp:Jack[]=Array.from({length:16},(_,i)=>({x:-106+(i%4)*42,y:-64+Math.floor(i/4)*34,w:16,h:12,type:'sfp',conn:'SFP28',label:`DWDM-${i+1} · C/L-band optical add/drop`,legend:`L${i+1}`,slot:`Fo${i+1}`}));
   const qsfp:Jack[]=Array.from({length:4},(_,i)=>({x:84,y:-64+i*34,w:22,h:12,type:'qsfp',conn:'QSFP28',label:`Express-${i+1} · ROADM optical trunk`,legend:`E${i+1}`,slot:`Fo${17+i}`}));
   const svc:Jack[]=[{x:-152,y:-64,w:10,h:9,type:'rj45',conn:'management',label:'CTM Mgmt · RJ-45'},{x:-152,y:-48,w:10,h:9,type:'rj45',conn:'management',label:'CTM Console · RJ-45'}];
   const slots:Extra[]=[{kind:'module',x:-158,y:-74,w:36,h:148,fill:'#26303a',text:'CTM',label:'CTM controller card'},{kind:'module',x:-116,y:-74,w:188,h:148,fill:'#222c35',text:'',label:'RLA / CCMD / DLM optical slots'},{kind:'module',x:78,y:-74,w:78,h:148,fill:'#26303a',text:'',label:'Express optical mux'},...ledCol(-150,10,4,10)];
   return rack({u:4,...CIENA,model:'6500 RLS · R4 8-Slot DWDM Reconfigurable Line System',view:'Front',jacks:[...sfp,...qsfp,...svc],extras:slots,fans:3,
    note:'4RU R4 8-slot modular DWDM line system (ROADM / ILA, C+L-band, 60+ Tb/s per fiber): CTM controller, RLA amplifiers, CCMD add/drop and express trunks; ZTP, bi-directional OTDR, open APIs; NETCONF / SSH / serial management.'});
  }
  case 'ciena-waveserver-5':{
   const cl=grid(16,{x0:-144,y0:-28,pitch:17.5,rowGap:24,w:14,h:12,conn:'QSFP-DD',name:i=>`Client-${Math.ceil(i/4)}/${((i-1)%4)+1} · 400G QSFP-DD`});
   const ln:Jack[]=Array.from({length:8},(_,i)=>({x:8+Math.floor(i/2)*22,y:i%2?0:-26,w:16,h:12,type:'qsfp',conn:'QSFP-DD',label:`Line-${Math.floor(i/2)+1}/${(i%2)+1} · WaveLogic 400G-ZR+ DWDM`,legend:`WL${i+1}`,slot:`Fo${17+i}`}));
   const svc:Jack[]=[{x:118,y:-26,w:10,h:9,type:'rj45',conn:'management',label:'Mgmt · RJ-45'},{x:118,y:-10,w:10,h:9,type:'rj45',conn:'management',label:'Console · RJ-45'}];
   return rack({u:2,...CIENA,model:'Waveserver 5 · 16 × 400G Client + 8 × Coherent DWDM Line',view:'Front',jacks:[...cl,...ln,...svc],
    extras:[...ledCol(-160,-24,4,10),{kind:'text',x:-144,y:26,w:120,h:10,text:'4 × WAVELOGIC 5e/6e SLEDS'},{kind:'text',x:8,y:26,w:90,h:10,text:'DWDM LINE'}],fans:4,
    note:'2RU compact DCI transponder (up to 12.8 Tb/s): 4 double-width traffic modules drawn, 16 × 400G QSFP-DD client ports and 8 × coherent DWDM line ports (tunable 200–800G); the 64 × QSFP28 client side is not drawn. Redundant field-replaceable PSUs, fan unit, ZTP.'});
  }
  case 'wedge400c':{
   const jacks:Jack[]=[...mgmt(-161,-32),...grid(32,{x0:-136,y0:-20,pitch:12.4,rowGap:21,w:11,h:15,conn:'QSFP56',name:sonicWedge400,slots:{1:'Fo1',2:'Fo2',3:'Fo3',4:'Fo4'}}),
    ...grid(16,{x0:70,y0:-21,pitch:11.3,rowGap:22,w:10.4,h:17,conn:'QSFP-DD',name:sonicWedge400,first:33,slots:{33:'Fo5',34:'Fo6',35:'Fo7',36:'Fo8'}}),
    ...[1,2,3].map((n,i):Jack=>({x:i%2?-152:-164,y:i<2?4:16,w:10,h:9,type:'rj45',conn:'management',label:`Rackmon RS-485 ${n} · RJ-45`,legend:`485-${n}`})),{x:-152,y:16,w:10,h:9,type:'rj45',conn:'management',label:'Rackmon GPIO · RJ-45',legend:'GPIO'}];
   return rack({u:2,...META_DARK,body:'#1c2228',brand:'Celestica · OCP',model:'Wedge 400C · 32 × 200G QSFP56 + 16 × 400G QSFP-DD (G100)',view:'Front',jacks,
    extras:[...ledCol(-147,-32,4,7),{kind:'text',x:-164,y:28,w:26,h:6,text:'RACKMON'},{kind:'text',x:-130,y:24,w:90,h:12,text:'WEDGE 400C'},{kind:'text',x:70,y:24,w:90,h:12,text:'400G QSFP-DD UPLINKS'}],fans:4,
    note:'2RU OCP Wedge 400C running SONiC (`cisco-8000` ASIC): Cisco Silicon One G100 (12.8 Tb/s), 32 × 200G QSFP56 downlinks + 16 × 400G QSFP-DD uplinks, BMC + Rackmon RS-485.'});
  }
  case 'arista-7060dx4-32':{
   const q=grid(32,{x0:-152,y0:-15,pitch:18.2,rowGap:16,w:16,h:12,conn:'QSFP-DD',name:p=>`Ethernet${p}/1`});
   return rack({u:1,...AR,model:'7060DX4-32 · 32 × 400G QSFP-DD + 2 × SFP+',view:'Front',jacks:[...q,...sfps(2,{x0:146,conn:'SFP+',name:i=>`Ethernet${32+i}`,pitch:0}).map((j,k)=>({...j,x:146,y:k?2:-12}))],extras:ledCol(-164,-15,4,7),fans:4,
    note:'1RU 32 × 400G QSFP-DD (Tomahawk 3, 12.8 Tb/s) ToR/leaf switch running Arista EOS.'});
  }
  case 'minipack3':{
   const slots:MetaSlots={1:'Fo1',2:'Fo2',3:'Fo3',4:'Fo4',61:'Fo5',62:'Fo6',63:'Fo7',64:'Fo8'};
   const jacks:Jack[]=[];
   for(let p=1;p<=64;p++){const col=(p-1)%16,row=Math.floor((p-1)/16);
    jacks.push({x:-142+col*17.8,y:-66+row*28,w:14,h:14,type:'qsfp',conn:'OSFP',label:sonicFixed(p,8),legend:String(p),slot:slots[p]});}
   // Minipack3 spec: a QSFP28 management port (100GbE CR4 / 50GbE CR2) sits top-right as port 65; drawn but not a lab data slot.
   jacks.push({x:142,y:-66,w:14,h:14,type:'qsfp',conn:'QSFP28',label:'Port 65 · QSFP28 100G/50G management (Minipack3 spec, top right)',legend:'65',simulated:true});
   jacks.push(...mgmt(-154,54,false,'SCM '));
   return rack({u:4,...META_DARK,brand:'Celestica · OCP',model:'Minipack3 · 64 × 800G OSFP Fixed (TH5, 51.2T)',view:'Front',jacks,
    extras:[{kind:'module',x:-158,y:48,w:316,h:28,fill:'#1b1f23',text:'',label:'System control module (SCM)'},...ledRow(-90,60,4,16),{kind:'text',x:24,y:54,w:124,h:14,text:'MINIPACK3 · 51.2T'}],fans:4,
    note:'4RU fixed-configuration Tomahawk 5 (51.2 Tb/s) OCP switch running SONiC: 64 × 800G OSFP (Ethernet0–Ethernet504); leaf / spine / AI fabric platform.'});
  }
  case 'arista-7388x5':{
   const jacks:Jack[]=[],extras:Extra[]=[];
   for(let pim=1;pim<=8;pim++){
    const col0=(pim-1)%2,row0=Math.floor((pim-1)/2),px=col0?0:-158,py=-84+row0*36;
    extras.push({kind:'module',x:px,y:py,w:154,h:32,fill:'#2c3238',text:''},{kind:'text',x:px+2,y:py+1,w:22,h:7,text:`IM${pim}`});
    const sl:MetaSlots|undefined=pim===1?{1:'Fo1',2:'Fo2',3:'Fo3',4:'Fo4'}:pim===8?{5:'Fo5',6:'Fo6',7:'Fo7',8:'Fo8'}:undefined;
    for(let p=1;p<=8;p++){const cc=(p-1)%4,rr=Math.floor((p-1)/4);
     jacks.push({x:px+30+cc*30,y:py+3+rr*15,w:24,h:13,type:'qsfp',conn:'QSFP-DD',label:`Ethernet${pim}/${p}/1 · 400G QSFP-DD`,legend:`${p}`,slot:sl?.[p]});}
   }
   extras.push({kind:'module',x:-158,y:60,w:316,h:22,fill:'#1b1f23',text:'',label:'DCS-7388-SUP supervisor'},...ledRow(-90,68,4,16),{kind:'text',x:24,y:64,w:124,h:12,text:'7388X5 · 25.6T'});
   jacks.push(...mgmt(-152,64,false,'SUP '));
   return rack({u:4,...AR,model:'7388X5 · 8-module 400G chassis (25.6T)',view:'Front',jacks,extras,fans:5,
    note:'4RU modular chassis (Arista 7388X5 datasheet): 8 × 8×400G QSFP-DD interface modules (16CD2/8DR/8D) drawn 2 columns × 4 rows, DCS-7388-SUP supervisor strip; 4 × PSU (N+N) and 5 fans (N+1) at the rear.'});
  }
  case 'arista-7808r3':{
   const jacks:Jack[]=[],extras:Extra[]=[];
   for(let lc=1;lc<=8;lc++){
    const y=-336+(lc-1)*68;
    extras.push({kind:'module',x:-158,y,w:316,h:62,fill:lc<=2?'#2c3238':'#1d2125',text:lc<=2?'':`LC${lc} · blank`},{kind:'text',x:-156,y:y+2,w:20,h:7,text:`LC${lc}`});
    if(lc<=2){
     for(let p=1;p<=36;p++){const col=Math.floor((p-1)/2),row=(p-1)%2;
      jacks.push({x:-134+col*16,y:y+12+row*22,w:13,h:14,type:'qsfp',conn:'QSFP-DD',label:`Ethernet${lc+2}/${p}/1 · 400G QSFP-DD`,legend:String(p)});}
    }
   }
   extras.push({kind:'module',x:-158,y:216,w:152,h:36,fill:'#24292e',text:'SUP1'},{kind:'module',x:6,y:216,w:152,h:36,fill:'#24292e',text:'SUP2'},
    ...Array.from({length:12},(_,i):Extra=>({kind:'psu',x:-158+i*26.5,y:258,w:23.5,h:56,fill:'#1c2024',text:`P${i+1}`,label:`PSU ${i+1} (3 kW)`})),...ledCol(-164,-334,3,8));
   return rack({u:16,...AR,model:'7808R3 · 8-Slot Modular AI/DC Chassis (7800R3)',view:'Front',jacks,extras,fans:6,
    note:'16RU 8-slot Jericho2C+ deep-buffer modular chassis (Arista 7800R3 datasheet): modelled with 2 × 36×400G QSFP-DD line cards, dual supervisors and 12 × 3 kW PSUs; 6 fabric modules and fan trays at the rear.'});
  }
  case 'zpe-nodegrid-t48r':{
   const ser:Jack[]=[];for(let i=0;i<48;i++)ser.push({x:-130+Math.floor(i/2)*9.4,y:i%2?1.5:-9,w:7.8,h:7.4,type:'rj45',conn:'management',label:`ttyS${i+1} · Serial ${i+1} (RS-232 console)`,legend:String(i+1)});
   const net:Jack[]=[{x:100,y:-9,w:7.8,h:7.4,type:'rj45',conn:'RJ45',label:'eth0 · GbE'},{x:100,y:1.5,w:7.8,h:7.4,type:'rj45',conn:'RJ45',label:'eth1 · GbE'},{x:112,y:-8,w:9,h:6.6,type:'sfp',conn:'SFP+',label:'sfp0 · SFP+ (1/2.5/10G)'},{x:112,y:2,w:9,h:6.6,type:'sfp',conn:'SFP+',label:'sfp1 · SFP+ (1/2.5/10G)'},{x:126,y:-9,w:7.8,h:7.4,type:'rj45',conn:'management',label:'Console · local RJ-45'},{x:126,y:2,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0 host'},{x:136,y:2,w:8,h:5,type:'usb',conn:'USB',label:'USB 2.0 host 1'},{x:136,y:-9,w:8,h:5,type:'usb',conn:'USB',label:'USB 2.0 host 2'}];
   return rack({u:1,body:'#1c252c',bezel:'#3a4956',ink:'#e9eef0',brand:'ZPE Systems',model:'Nodegrid Serial Console T48R · 48 × serial (OOB)',view:'Front',jacks:[...ser,...net],extras:ledCol(-160,-10,3,7),fans:2,
    note:'1RU out-of-band console server (NSC-T48R-STND-DAC-SFP): 48 × RJ-45 RS-232 serial ports @ 230.4 Kb/s, 2 × GbE + 2 × SFP+ uplinks, 1 × USB 3.0 + 2 × USB 2.0, HDMI; dual AC PSUs, 45 W typical.'});
  }
  case 'qfx10002-72q':{
   const q:Jack[]=[];
   for(let p=0;p<72;p++){const col=Math.floor(p/4),row=p%4;
    q.push({x:-150+col*16.6,y:-35+row*17.5,w:13.5,h:12,type:'qsfp',conn:'QSFP+',label:`et-0/0/${p} · 40G/100G QSFP`,legend:String(p)});}
   return rack({u:2,...JUN,model:'QFX10002-72Q · 72 × 40G/100G QSFP Spine/Core',view:'Front',jacks:q,extras:ledCol(-162,-30,3,10),fans:3,
    note:'2RU Q5 deep-buffer spine/core switch: 72 × 40G QSFP+ (24 ports support 100G QSFP28), 2.88 Tb/s full duplex.'});
  }
  case 'mx304':{
   const q100=grid(16,{x0:-144,y0:-24,pitch:17.5,rowGap:22,w:14,h:12,conn:'QSFP28',name:i=>`et-0/0/${i-1} · 100G QSFP28`});
   const q400=grid(4,{x0:12,y0:-24,pitch:22,rowGap:22,w:17,h:12,conn:'QSFP-DD',name:i=>`et-1/0/${i-1} · 400G QSFP-DD`});
   const svc:Jack[]=[{x:114,y:-22,w:10,h:9,type:'rj45',conn:'management',label:'fxp0 · Mgmt (RJ-45)'},{x:114,y:-6,w:10,h:9,type:'rj45',conn:'management',label:'Console · RJ-45'}];
   return rack({u:2,...JUN,model:'MX304 · 2RU Universal Routing Platform (4.8T)',view:'Front',jacks:[...q100,...q400,...svc],
    extras:[...ledCol(-160,-22,3,10),{kind:'text',x:-144,y:26,w:110,h:10,text:'LMIC 0/1 · 100G'},{kind:'text',x:12,y:26,w:70,h:10,text:'LMIC 2 · 400G'}],fans:4,
    note:'2RU Trio 6 modular universal router (3 LMIC slots, up to 4.8 Tb/s); modelled with 16 × 100G QSFP28 + 4 × 400G QSFP-DD.'});
  }
  case 'srx1500':{
   const cu=rj(12,{x0:-142,pitch:11,block:4,blockGap:4,name:n=>`ge-0/0/${n-1}`});
   const sfp=sfps(4,{x0:-10,pitch:12,conn:'SFP',name:i=>`ge-0/0/${11+i}`});
   const sp=sfps(4,{x0:44,pitch:14,conn:'SFP+',name:i=>`xe-0/0/${15+i}`});
   const svc:Jack[]=[{x:108,y:-9,w:9,h:7.5,type:'rj45',conn:'management',label:'fxp0 · Mgmt (RJ-45)'},{x:108,y:2,w:9,h:7.5,type:'rj45',conn:'management',label:'Console · RJ-45'}];
   return rack({u:1,...JUN,model:'SRX1500 · 12 × 1GbE + 4 × 1G SFP + 4 × 10G SFP+ Firewall',view:'Front',jacks:[...cu,...sfp,...sp,...svc],extras:[...ledCol(-160,-10,3,7),{kind:'module',x:-142,y:14,w:60,h:8,fill:'#2b3035',text:'PIM 1 · PIM 2',label:'2 × Mini-PIM WAN module slots (modules noted, not separately cableable)'}],rearExtras:[{kind:'module',x:27,y:-9,w:15,h:18,fill:'#2b3035',text:'',label:'SSD slot'}],fans:4,
    note:'1RU Junos services gateway / OOB WAN firewall: 12 × 1GbE RJ-45 (ge-0/0/0–11) + 4 × 100M/1G SFP (ge-0/0/12–15) + 4 × 1/10G SFP+ (xe-0/0/16–19) and 2 Mini-PIM slots on the front; SSD slot, 4 fans and 2 PSU slots at the rear (Juniper SRX1500 chassis guide).'});
  }
  case 'asr9902':{
   // Odd ports are the top row, even the bottom (Cisco Live TECSPG-3204 slide 88; HIG figure 10: "Top ports support QSFP-DD").
   // Data sheet + HIG "Fixed Ports": slice 0 = 0–23, slice 1 = 24–47; 0–7 and 40–47 SFP28, 8–10 and 36–38 QSFP28, 11 and 39 QSFP-DD (100G max), 12–35 SFP+.
   // Slot ids keep saved boards cabled: Fo1–16 were SFP+, Fo17–20 QSFP28 and Fo21–22 QSFP-DD before Dec 23, 2026.
   const SLOT:Record<number,number>={8:17,9:18,10:19,36:20,11:21,39:22,37:47,38:48};
   const slotOf=(n:number)=>`Fo${SLOT[n]??(n>=12&&n<=27?n-11:n<=7?23+n:n<=35?n+3:n-1)}`;
   let x=-146;const ports:Jack[]=[];
   for(let n=0;n<48;n+=2){const q=(n>=8&&n<=11)||(n>=36&&n<=39);
    for(const [k,y] of [[n+1,-36],[n,-18]] as const)ports.push(q?{x,y,w:14,h:9,type:'qsfp',conn:'QSFP28',label:`HundredGigE0/0/0/${k}${k===11||k===39?' · QSFP-DD cage, 100G max':''}`,slot:slotOf(k)}:{x,y,w:9.4,h:7,type:'sfp',conn:n<8||n>=40?'SFP28':'SFP+',label:`${n<8||n>=40?'TwentyFiveGigE':'TenGigE'}0/0/0/${k}`,slot:slotOf(k)});
    x+=q?15.2:10.4;if(n===6||n===10||n===22||n===34||n===38)x+=3;}
   const byslot=[...ports].sort((a,b)=>Number(a.slot!.slice(2))-Number(b.slot!.slice(2)));
   const svc:Jack[]=[{x:-118,y:14,w:10,h:9,type:'rj45',conn:'management',label:'MgmtEth0/RP0/CPU0/0'},{x:-102,y:14,w:10,h:9,type:'rj45',conn:'management',label:'MgmtEth0/RP0/CPU0/1 · second management port'},{x:-146,y:14,w:10,h:9,type:'rj45',conn:'management',label:'Console · RJ-45'},{x:-132,y:14,w:10,h:9,type:'rj45',conn:'management',label:'AUX · RJ-45 (auxiliary serial)',legend:'AUX'},{x:-86,y:16,w:8,h:4,type:'usb',conn:'USB',label:'USB Type-A'}];
   return rack({u:2,...CIS,model:'ASR 9902 · Compact IOS-XR Router (24×10G + 16×25G + 8×100G)',view:'Front',jacks:[...byslot,...svc],extras:[...ledCol(-160,-34,3,10),{kind:'text',x:-60,y:14,w:50,h:9,text:'RP0'},{kind:'module',x:14,y:6,w:140,h:26,fill:'#2b3035',text:'',label:'RP1 · redundant route processor (A99-RP-F)'}],fans:3,
    note:'2RU compact 800 Gb/s IOS-XR router, 48 fixed ports in two slices: 24 × 10G SFP+ (0/0/0/12–35), 16 × 10/25G SFP28 (0–7, 40–47), 6 × 100G QSFP28 (8–10, 36–38) and 2 × QSFP-DD cages that run at up to 100G (11, 39). The real router cannot run every port at full speed at once: each slice is set to one port mode (`hw-module location … slice … config-mode`). This lab does not model the port modes, and the GPS and BITS timing connectors on the RP are not drawn.'});
  }
  case 'asr9001':{
   const s=cages(4,{x0:-136,y0:-20,pitch:16,rowGap:20,w:11,h:8,type:'sfp',conn:'SFP+',name:i=>`TenGigE0/0/0/${i-1}`,slot:()=>undefined});
   const q=grid(2,{x0:-76,y0:-20,pitch:0,rowGap:22,w:16,h:12,conn:'QSFP+',name:i=>`FortyGigE0/0/1/${i-1}`}).map((j,k)=>({...j,x:-76,y:k?2:-20}));
   const svc:Jack[]=[{x:116,y:-20,w:10,h:9,type:'rj45',conn:'management',label:'MgmtEth0/RSP0/CPU0/0'},{x:116,y:-4,w:10,h:9,type:'rj45',conn:'management',label:'Console · RJ-45'}];
   return rack({u:2,...CIS,model:'ASR 9001 · IOS-XR Edge Router (4×10G + 2×MPA)',view:'Front',jacks:[...s,...q,...svc],
    extras:[...ledCol(-158,-20,3,10),{kind:'module',x:-42,y:-28,w:140,h:24,fill:'#2c353c',text:'MPA BAY 0'},{kind:'module',x:-42,y:2,w:140,h:24,fill:'#2c353c',text:'MPA BAY 1'}],fans:1,
    note:'2RU 120 Gb/s IOS-XR WAN gateway: 4 × 10G SFP+ built-in (TenGigE0/0/0/0–3) + MPA bay (FortyGigE0/0/1/0–1).'});
  }
  case 'c9800-40':{
   // Cisco 9800-40 HIG "Front View", callouts left to right: LEDs, RJ-45 console, USB console, USB 0/1, SP, RP (RJ-45), RP (SFP), SSD LED, TE0-TE3
   const s=sfps(4,{x0:84,pitch:16,conn:'SFP+',name:i=>`TenGigabitEthernet0/0/${i-1}`});
   const svc:Jack[]=[{x:-18,y:-9,w:9,h:7.5,type:'rj45',conn:'management',label:'GigabitEthernet0 · SP service / management (RJ-45)',legend:'SP'},{x:-2,y:-9,w:9,h:7.5,type:'rj45',conn:'management',label:'RP · redundancy port (RJ-45 10/100/1000)',legend:'RP'},{x:16,y:-9,w:9,h:6.6,type:'sfp',conn:'management',label:'RP · redundancy port (1G SFP)',legend:'RP'},
    {x:-84,y:-9,w:9,h:7.5,type:'rj45',conn:'management',label:'Console · RJ-45'},{x:-66,y:-6,w:5,h:3,type:'usb',conn:'USB',label:'USB mini-B console'},{x:-50,y:-9,w:7,h:3.5,type:'usb',conn:'USB',label:'USB 3.0 port 0'},{x:-50,y:-2,w:7,h:3.5,type:'usb',conn:'USB',label:'USB 3.0 port 1'}];
   const led=(x:number,y:number,label:string,fill='#3fd27c'):Extra=>({kind:'led',x,y,w:3,h:3,fill,label});
   return rack({u:1,...CIS,model:'Catalyst 9800-40 · Wireless LAN Controller (4 × 10G SFP+)',view:'Front',jacks:[...s,...svc],
    extras:[led(-158,-12,'PWR'),led(-158,-5,'SYS'),led(-158,2,'ALM'),led(-158,9,'HA'),led(-66,-12,'EN','#3a3f43'),led(29,-12,'LINK','#3a3f43'),led(42,-6,'SSD ACT','#3a3f43'),{kind:'text',x:-146,y:-4,w:52,h:8,text:'C9800-40 WLC'}],
    legend:['PWR','SYS','ALM','HA'],rearExtras:[{kind:'button',x:31,y:-4,w:7,h:7,fill:'#c9d1d6',label:'Power / standby switch'}],fans:6,note:'1RU IOS-XE wireless controller: 4 × 10G SFP+ data/CAPWAP ports, SP management and RP redundancy ports (use the RJ-45 or the SFP RP, not both), RJ-45 and USB console, 40 Gbps, up to 2,000 APs. Rear: 6 internal fans, 2 hot-swap AC PSUs, power switch.'});
  }
  case 'c9500-32c':{
   const q=grid(32,{x0:-146,y0:-14,pitch:17,rowGap:16,w:15,h:11,conn:'QSFP28',name:p=>`HundredGigE1/0/${p}`});
   const svc:Jack[]=[{x:128,y:-14,w:9.5,h:8.5,type:'rj45',conn:'management',label:'GigabitEthernet0/0 · MGMT (RJ-45 10/100/1000)'},{x:128,y:2,w:9.5,h:8.5,type:'rj45',conn:'management',label:'Console · RS-232 (RJ-45)'},{x:144,y:-12,w:5,h:3,type:'usb',conn:'USB',label:'USB mini-B console'},{x:143,y:4,w:7,h:3.5,type:'usb',conn:'USB',label:'USB 3.0 Type-A (storage)'}];
   return rack({u:1,...CIS,model:'Catalyst C9500-32C · 32 × 100G QSFP28 Core/WAN',view:'Front',jacks:[...q,...svc],extras:[...ledCol(-160,-12,3,8),{kind:'button',x:145,y:-4,w:3,h:3,fill:'#c9d1d6',label:'RESET'}],
    rearExtras:[{kind:'module',x:27,y:-9,w:15,h:18,fill:'#2b3035',text:'',label:'SATA SSD module (storage bay)'}],fans:5,
    note:'1RU 32 × 100G QSFP28 Catalyst 9500 high-performance switch (6.4 Tb/s, IOS-XE, StackWise Virtual). Front: MGMT, RJ-45 and USB mini-B console, USB 3.0, reset; rear: 5 fan modules (0–4), 2 PSUs, SATA SSD module (Cisco HIG; positions approximated).'});
  }
  case 'arista-720xp-48txh':{
   const r=rj(48,{x0:-160,pitch:9.9,blockGap:1.4,name:n=>`Ethernet${n}`,rate:()=>10});
   const s=sfps(4,{x0:96,pitch:10.4,conn:'SFP28',name:i=>`Ethernet${48+i}`});
   const q=grid(2,{x0:140,y0:-12,pitch:0,rowGap:14,w:14,h:8,conn:'QSFP28',name:p=>`Ethernet${52+p}/1`}).map((j,k)=>({...j,x:140,y:k?2:-10}));
   const svc:Jack[]=[{x:158,y:-10,w:9,h:7.5,type:'rj45',conn:'management',label:'Management1'},{x:158,y:2,w:9,h:7.5,type:'rj45',conn:'management',label:'Console · RJ-45'}];
   return rack({u:1,...AR,model:'CCS-720XP-48TXH-2C-S · 48 × mGig PoE + 4 × 25G + 2 × 100G QSFP28',view:'Front',jacks:[...r,...s,...q,...svc],extras:ledCol(-166,-10,3,7),fans:3,poe:true,
    note:'1RU campus/lab switch: 48 × mGig (100M–10G) @ 90W PoE RJ-45 + 4 × 25G SFP28 (Ethernet49–52) + 2 × 100G QSFP28 uplinks (Ethernet53–54); three hot-swap fans, dual PSUs (Arista 720XP datasheet).'});
  }
  case 'arista-7010tx-48':{
   const r=rj(48,{x0:-160,pitch:9.9,blockGap:1.4,name:n=>`Ethernet${n}`});
   const s=sfps(4,{x0:96,pitch:12,conn:'SFP+',name:i=>`Ethernet${48+i}`});
   const svc:Jack[]=[{x:138,y:-10,w:9,h:7.5,type:'rj45',conn:'management',label:'Management1'},{x:138,y:2,w:9,h:7.5,type:'rj45',conn:'management',label:'Console · RJ-45'}];
   return rack({u:1,...AR,model:'7010TX-48 · 48 × 1GbE + 4 × 10G SFP+ (IDF / OOB Mgmt)',view:'Front',jacks:[...r,...s,...svc],extras:ledCol(-166,-10,3,7),fans:2,
    note:'1RU low-power IDF / OOB / BMC management switch: 48 × 1GbE RJ-45 + 4 × 10G SFP+ uplinks; dual hot-swap PSUs.'});
  }
  case 'arista-7050sx3-48yc8':{
   const s=cages(48,{x0:-154,y0:-10,pitch:9.6,rowGap:12,w:7.8,h:7,type:'sfp',conn:'SFP28',name:i=>`Ethernet${i}`,slot:()=>undefined});
   const q=grid(8,{x0:88,y0:-12,pitch:16,rowGap:13,w:13,h:10,conn:'QSFP28',name:i=>`Ethernet${48+i}/1`});
   return rack({u:1,...AR,model:'7050SX3-48YC8 · 48 × 25G SFP28 + 8 × 100G QSFP28 (BMS / Leaf)',view:'Front',jacks:[...s,...q],extras:ledCol(-164,-12,4,7),fans:4,
    note:'1RU 2.0 Tb/s BMS / DC leaf switch: 48 × 25G SFP28 + 8 × 100G QSFP28 uplinks; dual hot-swap PSUs.'});
  }
  case 'arista-7304x3':{
   const jacks:Jack[]=[],extras:Extra[]=[];
   for(let lc=1;lc<=4;lc++){
    const y=-166+(lc-1)*60;
    extras.push({kind:'module',x:-158,y,w:316,h:52,fill:lc<=2?'#2c3238':'#1d2125',text:lc<=2?'':`LC${lc} · blank`},{kind:'text',x:-156,y:y+2,w:20,h:7,text:`LC${lc}`});
    if(lc<=2){
     for(let p=1;p<=32;p++){const col=Math.floor((p-1)/2),row=(p-1)%2;
      jacks.push({x:-132+col*17.5,y:y+10+row*18,w:13.5,h:12,type:'qsfp',conn:'QSFP28',label:`Ethernet${lc+2}/${p}/1 · 100G QSFP28`,legend:String(p)});}
    }
   }
   extras.push({kind:'module',x:-158,y:80,w:152,h:32,fill:'#24292e',text:'SUP1'},{kind:'module',x:6,y:80,w:152,h:32,fill:'#24292e',text:'SUP2'},
    ...Array.from({length:4},(_,i):Extra=>({kind:'psu',x:-158+i*80,y:120,w:72,h:44,fill:'#1c2024',text:`PSU ${i+1}`,label:`PSU ${i+1} (3 kW)`})),...ledCol(-164,-164,3,8));
   return rack({u:8,...AR,model:'7304X3 · 8RU 4-Slot Modular Aggregation Chassis',view:'Front',jacks,extras,fans:4,
    note:'8RU 4-slot modular campus/facility aggregation chassis: modelled with 2 × 32×100G QSFP28 line cards, dual supervisors and 4 × 3 kW PSUs.'});
  }
  case 'ptx10008':{
   const jacks:Jack[]=[],extras:Extra[]=[];
   for(let lc=0;lc<8;lc++){
    const y=-272+lc*56;
    extras.push({kind:'module',x:-158,y,w:316,h:50,fill:lc<2?'#2d3236':'#1d2125',text:lc<2?'':`FPC ${lc} · blank`},{kind:'text',x:-156,y:y+2,w:24,h:7,text:`FPC${lc}`});
    if(lc<2){
     for(let p=0;p<36;p++){const col=Math.floor(p/2),row=p%2;
      jacks.push({x:-134+col*16,y:y+10+row*18,w:13,h:12,type:'qsfp',conn:'QSFP-DD',label:`et-${lc}/0/${p} · 400G QSFP-DD`,legend:String(p)});}
    }
   }
   extras.push({kind:'module',x:-158,y:180,w:152,h:34,fill:'#24292e',text:'RE0'},{kind:'module',x:6,y:180,w:152,h:34,fill:'#24292e',text:'RE1'},
    ...Array.from({length:6},(_,i):Extra=>({kind:'psu',x:-158+i*53,y:222,w:48,h:48,fill:'#1c2024',text:`P${i+1}`,label:`PSU ${i+1} (5.5 kW)`})),...ledCol(-164,-270,3,8));
   return rack({u:13,...JUN,model:'PTX10008 · 13RU 8-Slot Core/Backbone Router',view:'Front',jacks,extras,fans:2,
    note:'13RU 8-slot Express-silicon Junos Evolved core/backbone router: modelled with 2 × 36×400G QSFP-DD FPCs (et-0/0/0–35, et-1/0/0–35), dual routing engines and 6 × 5.5 kW PSUs.'});
  }
  case 'cisco-8808':{
   const jacks:Jack[]=[],extras:Extra[]=[];
   for(let lc=0;lc<8;lc++){
    const y=-336+lc*68;
    extras.push({kind:'module',x:-158,y,w:316,h:60,fill:lc<2?'#323c44':'#1d2328',text:lc<2?'':`LC${lc} · blank`},{kind:'text',x:-156,y:y+2,w:20,h:7,text:`LC${lc}`});
    if(lc<2){
     for(let p=0;p<36;p++){const col=Math.floor(p/2),row=p%2;
      jacks.push({x:-134+col*16,y:y+12+row*22,w:13,h:13,type:'qsfp',conn:'QSFP-DD',label:`FourHundredGigE0/${lc}/0/${p} · 400G QSFP-DD`,legend:String(p)});}
    }
   }
   extras.push({kind:'module',x:-158,y:216,w:152,h:44,fill:'#263038',text:'RP0'},{kind:'module',x:6,y:216,w:152,h:44,fill:'#263038',text:'RP1'},
    ...Array.from({length:8},(_,i):Extra=>({kind:'psu',x:-158+i*40,y:272,w:36,h:64,fill:'#1c2228',text:`P${i+1}`,label:`PSU ${i+1} (4.8 kW)`})),...ledCol(-164,-332,3,10));
   return rack({u:16,...CIS,model:'Cisco 8808 · 16RU 8-Slot IOS-XR Core Router',view:'Front',jacks,extras,fans:4,
    note:'16RU 8-slot Silicon One IOS-XR core/backbone router: modelled with 2 × 36×400G QSFP-DD line cards (FourHundredGigE0/0/0/0–35, FourHundredGigE0/1/0/0–35), dual RPs and 8 × 4.8 kW PSUs.'});
  }
  case 'polatis-7000n':{
   const opt:Jack[]=Array.from({length:32},(_,i)=>({x:-142+(i%8)*22,y:-64+Math.floor(i/8)*34,w:14,h:12,type:'sfp',conn:'SFP28',label:`OPT-${i+1} · All-optical matrix port`,legend:String(i+1),slot:`Fo${i+1}`}));
   const trk:Jack[]=Array.from({length:4},(_,i)=>({x:54,y:-64+i*34,w:20,h:12,type:'qsfp',conn:'QSFP28',label:`TRK-${i+1} · Optical trunk group`,legend:`T${i+1}`,slot:`Fo${33+i}`}));
   const svc:Jack[]=[{x:116,y:-64,w:10,h:9,type:'rj45',conn:'management',label:'Mgmt · RJ-45'},{x:116,y:-48,w:10,h:9,type:'rj45',conn:'management',label:'Console · RJ-45'}];
   return rack({u:4,body:'#1a242b',bezel:'#3a4c59',ink:'#eef4f7',brand:'Polatis',model:'Series 7000n · All-Optical Circuit Switch (MPOE OCS)',view:'Front',jacks:[...opt,...trk,...svc],
    extras:[...ledCol(-160,-60,3,10),{kind:'text',x:-142,y:66,w:160,h:10,text:'DIRECTLIGHT ALL-OPTICAL MATRIX'}],fans:2,
    note:'4RU all-optical beam-steering Optical Circuit Switch (up to 384×384 dark-fiber matrix, 1.5 dB typical / 2.7 dB max loss, 50 ms switch, protocol/rate agnostic to 400G+).'});
  }
  case 'fap-ose-4u':{
   const jacks:Jack[]=Array.from({length:48},(_,i)=>({x:-144+(i%12)*24,y:-62+Math.floor(i/12)*34,w:14,h:12,type:'lc',conn:'LC',label:`FAP-${i+1} · OS2 LC duplex (pairs Fo${i%2?i:i+1}↔Fo${i%2?i+1:i+2})`,legend:String(i+1),slot:`Fo${i+1}`}));
   return rack({u:4,body:'#1c2126',bezel:'#3c444c',ink:'#e9eef0',brand:'Corning / OSE',model:'4U MPOE Fiber Entrance Panel / Optical Splice Enclosure (48-LC)',view:'Front',jacks,
    extras:[{kind:'text',x:-144,y:66,w:210,h:10,text:'MPOE ENTRANCE / OPTICAL SPLICE ENCLOSURE (OS2)'}],fans:0,
    note:'Unpowered 4RU MPOE fiber entrance / optical splice enclosure (OSE / FAP): terminates outside-plant trunks (3456-SMFO → 96-SMFO) as passive LC duplex pairs (Fo1↔Fo2 …).'});
  }
  case 'f5-r2800':{
   // r2000 series front (F5 platform guide): 4 × 10G/1G RJ45 (1.1–1.4), 4 × 25/10/1G SFP28 (2.1–2.4), mgmt, USB 3.0,
   // serial console + failover, removable M.2 SSD, LCD. Rear: single 250 W AC PSU + blank (dual DC optional).
   const rj:Jack[]=Array.from({length:4},(_,i)=>({x:-92+Math.floor(i/2)*14,y:i%2?2:-9,w:10,h:8,type:'rj45',conn:'RJ45',label:`1.${i+1} · 10G/1G RJ45`,legend:`1.${i+1}`}));
   const sfp:Jack[]=Array.from({length:4},(_,i)=>({x:-30+Math.floor(i/2)*14,y:i%2?2:-9,w:10,h:7,type:'sfp',conn:'SFP28',label:`2.${i+1} · 25/10/1G SFP28`,legend:`2.${i+1}`}));
   const svc:Jack[]=[{x:48,y:-9,w:9,h:8,type:'rj45',conn:'management',label:'mgmt · OOB management RJ-45',slot:'Mgmt0'},{x:48,y:2,w:9,h:8,type:'rj45',conn:'management',label:'Console · serial console (RJ-45)'},{x:62,y:2,w:9,h:8,type:'rj45',conn:'management',label:'Failover · serial failover (RJ-45)'},{x:64,y:-9,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0'}];
   return rack({u:1,body:'#1f252c',bezel:'#c8102e',ink:'#f1f5f9',brand:'F5',model:'BIG-IP r2800 · L4–L7 Load Balancer / ADC',view:'Front',jacks:[...rj,...sfp,...svc],
    extras:[...ledCol(-158,-12,3,7),{kind:'module',x:-140,y:-11,w:36,h:22,fill:'#0f172a',text:'F5 LCD',label:'Front LCD status panel'},{kind:'module',x:8,y:-9,w:30,h:18,fill:'#2b3035',text:'SSD',label:'M.2 SSD assembly (removable)'}],
    // Rear (F5 r2000/r4000 platform guide): one PSU, one power blank, and the chassis ground terminal.
    rearFull:true,rearNote:'Rear: single 250 W AC PSU + power blank and the chassis ground terminal (dual DC PSUs optional).',
    rearJacks:[{x:-56,y:-4,w:9,h:9,type:'blank',conn:'management',label:'PSU · C14 AC inlet (250 W, single + blank)'}],
    rearExtras:[{kind:'psu',x:-60,y:-15,w:44,h:30,fill:'#8d969c',text:'PSU',label:'PSU · 250 W AC (hot-swap)'},{kind:'module',x:-8,y:-15,w:44,h:30,fill:'#2b3034',text:'BLANK',label:'Power blank (second PSU bay; fitted on dual-DC builds)'},{kind:'ground',x:150,y:-3,w:6,h:6,fill:'#b87333',text:'⏚',label:'Chassis ground terminal'}],
    fans:4,
    note:'1RU F5 rSeries BIG-IP r2800 ADC (TMOS tmsh CLI): 4 × 10G/1G RJ45 (1.1–1.4) + 4 × 25/10/1G SFP28 (2.1–2.4), single 250 W AC PSU.'});
  }
  case 'cisco-sns-3615':{
   // Rear (SNS 3600 install guide): LAN1–2 dual 1/10G BASE-T (GE0–1, speed follows the link partner), quad 1G
   // (GE2–5), dedicated CIMC mgmt, serial, VGA, 2 × USB 3.0, UID, 2 PSUs. No SFP+ cages: 10G is BASE-T.
   const cimc:Jack={x:-104,y:-4,w:9,h:8,type:'rj45',conn:'management',label:'CIMC · Cisco IMC OOB management RJ-45'};
   const lan:Jack[]=Array.from({length:2},(_,i)=>({x:-86+i*13,y:-4,w:9,h:8,type:'rj45',conn:'RJ45',rate:10,label:`GigabitEthernet${i} · 1/10G BASE-T LAN${i+1} (ISE RADIUS)`,legend:`GE${i}`}));
   const quad:Jack[]=Array.from({length:4},(_,i)=>({x:-60+i*13,y:-4,w:9,h:8,type:'rj45',conn:'RJ45',label:`GigabitEthernet${i+2} · 1GbE (PCIe quad, ISE RADIUS)`,legend:`GE${i+2}`}));
   const con:Jack={x:42,y:-4,w:9,h:8,type:'rj45',conn:'management',label:'Console · RJ-45'};
   const usb:Jack[]=[{x:12,y:-4,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0 (1)'},{x:22,y:-4,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0 (2)'}];
   const vga:Jack={x:-6,y:-4,w:12,h:7,type:'blank',conn:'USB',label:'VGA · DB-15 video'};
   return rack({u:1,...CIS,hostNamed:true,model:'SNS-3615 · Identity Services Engine (ISE 3.3)',view:'Rear I/O',jacks:[cimc,...lan,...quad,vga,...usb,con],
    extras:[...ledCol(-118,-10,3,8),{kind:'led',x:-108,y:-10,w:3,h:3,fill:'#3b82f6',label:'UID'},{kind:'button',x:-108,y:-4,w:5,h:5,fill:'#c9d1d6',label:'UID button'},{kind:'psu',x:-166,y:-18,w:42,h:36,fill:'#8d969c',text:'PSU 1'},{kind:'psu',x:124,y:-18,w:42,h:36,fill:'#8d969c',text:'PSU 2'},{kind:'text',x:58,y:-4,w:60,h:8,text:'CISCO ISE AAA'}],fans:7,
    note:'1RU Cisco Secure Network Server SNS-3615 running ISE 3.3 (ADE-OS CLI): dual 770 W hot-swap PSUs, CIMC + GigabitEthernet0–1 (dual 1/10G BASE-T) + GigabitEthernet2–5 (quad 1G) for 802.1X RADIUS, MAB and TACACS+; serial, VGA, 2 × USB, UID.'});
  }
  case 'cradlepoint-e3000':{
   // Data sheet: 9 × GbE + 1 × 2.5GbE RJ-45 and 1 × SFP+, every one LAN/WAN switchable, all on the rear. The Cat 18 LTE modem is inside:
   // it has SMA antenna connectors and SIM slots, never an RJ-45. Port names are the ones this lab uses.
   const wan1:Jack={x:-60,y:-4,w:10,h:8,rate:2.5,type:'rj45',conn:'RJ45',label:'wan1 · 2.5GbE Ethernet (LAN/WAN)',legend:'2.5G'};
   const wan2:Jack={x:-44,y:-4,w:10,h:8,type:'rj45',conn:'RJ45',label:'wan2 · GbE Ethernet (LAN/WAN)',legend:'WAN2'};
   const lan:Jack[]=Array.from({length:8},(_,i)=>({x:-24+Math.floor(i/2)*13,y:i%2?2:-9,w:9,h:8,type:'rj45',conn:'RJ45',label:`lan${i+1} · GbE LAN/WAN${i<4?' (802.3bt PoE)':''}`,legend:String(i+1)}));
   const sfp:Jack={x:34,y:-4,w:10,h:7,type:'sfp',conn:'SFP+',label:'sfp1 · 10G SFP+ (LAN/WAN)',legend:'SFP+'};
   const sma=(x:number,label:string):Extra=>({kind:'button',x,y:-13,w:5,h:5,fill:'#c8a24a',label});
   return rack({u:1,body:'#1e242b',bezel:'#f59e0b',ink:'#f8fafc',brand:'Cradlepoint',model:'E3000-C18B · Enterprise LTE Branch Router',view:'Rear I/O',jacks:[wan1,wan2,...lan,sfp,{x:-86,y:-4,w:9,h:8,type:'rj45',conn:'management',label:'Console · RJ-45'},{x:-100,y:-3,w:7,h:3.5,type:'usb',conn:'USB',label:'USB 2.0 Type-A'},{x:138,y:-5,w:10,h:9,type:'blank',conn:'management',label:'DC power input · 54 V external supply (180 W)'}],poe:true,
    extras:[...[0,1,2,3].map(i=>sma(-152+i*9,`Cellular antenna ${i+1} (SMA)`)),...[0,1,2,3].map(i=>sma(84+i*9,`Wi-Fi antenna ${i+1} (RP-SMA)`)),sma(126,'GNSS/GPS antenna (SMA)'),{kind:'button',x:-112,y:-2,w:3,h:3,fill:'#c9d1d6',label:'Factory reset (recessed)'},{kind:'button',x:152,y:-3,w:5,h:5,fill:'#c9d1d6',label:'Power switch'}],fans:0,
    otherFace:{view:'Front · status and SIM',extras:[...['PWR','VPN','MC400','MODEM','WI-FI'].map((l,i):Extra=>({kind:'led',x:-150+i*20,y:-2,w:3,h:3,fill:'#3fd27c',label:l})),{kind:'module',x:-20,y:-8,w:60,h:16,fill:'#2b3035',text:'',label:'Modular modem expansion slot (MC400)'},{kind:'module',x:70,y:-6,w:40,h:12,fill:'#2b3035',text:'',label:'Dual SIM slots (2FF, below the removable cover)'}],note:'Front: status LEDs (power, VPN, plug-in modem, internal modem, Wi-Fi), signal-strength bars (not drawn), modem expansion slot and SIM cover. All network ports are on the rear.'},
    note:'Cradlepoint E3000-C18B running NetCloud OS: 1 × 2.5GbE + 9 × GbE RJ-45 and 1 × 10G SFP+, all LAN/WAN switchable; 4 PoE ports (802.3bt, 140 W total); internal Cat 18 LTE modem on SMA antennas. For 5G it controls a Cradlepoint 5G Wideband Adapter over Ethernet (a captive modem): in this lab that link is wan2. Which RJ-45 ports carry PoE is approximated.'});
  }
  case 'mikrotik-ccr2004-16g-2s':{
   const eth:Jack[]=Array.from({length:16},(_,i)=>({x:-122+Math.floor(i/2)*13,y:i%2?2:-9,w:9,h:8,type:'rj45',conn:'RJ45',label:`ether${i+1} · 1GbE`,legend:String(i+1)}));
   const sfp:Jack[]=Array.from({length:2},(_,i)=>({x:-6+i*15,y:-4,w:10,h:7,type:'sfp',conn:'SFP+',label:`sfp-sfpplus${i+1} · 10G SFP+`,legend:`SFP+${i+1}`}));
   const svc:Jack[]=[{x:34,y:-9,w:9,h:8,type:'rj45',conn:'management',label:'Console · RJ-45'},{x:34,y:2,w:8,h:5,type:'usb',conn:'USB',label:'USB 3.0'}];
   return rack({u:1,body:'#e5e7eb',bezel:'#374151',ink:'#111827',brand:'MikroTik',model:'CCR2004-16G-2S+ · Cloud Core Router (RouterOS v7)',view:'Front',jacks:[...eth,...sfp,...svc],
    extras:[...ledCol(-158,-10,3,8),{kind:'text',x:56,y:-4,w:92,h:8,text:'ROUTEROS v7 CCR2004'}],fans:2,
    note:'1RU MikroTik CCR2004-16G-2S+ Cloud Core Router (RouterOS v7): 16 × 1G RJ-45 (ether1–ether16) + 2 × 10G SFP+ (sfp-sfpplus1–2), dual redundant AC PSUs.'});
  }
 }
 return undefined;
}
