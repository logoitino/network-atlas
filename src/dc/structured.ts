/* Hall structured cabling per TIA-942 / TIA-568 / TIA-569 / TIA-606: spaces (MDA / HDA / ZDA / EDA), top-of-rack patch
   panel positions, cross-connect vs inter-connect, MPO polarity (Method A/B/C) and cassette mapping, TIA-606 labels,
   every trunk and patch cord with lengths and slack loops, a pull list / cable schedule (CSV), TOR / EOR / MOR
   comparison, OOB management per row and spine placement. */
import {deviceUnits,type Board,type Device,type Site} from '../board.ts';
import {portDisplayName,portTitle} from '../portNames.ts';
import {CABLE_TYPES} from '../cabling.ts';
import {QSFP_OPTICS} from '../optics.ts';
import {FIXED_LENGTHS} from '../cableSpec.ts';
import {RACK_U_MAX,CONSOLE_SERVERS,OOB_SWITCHES,POLARITY,RACK_PDUS,TRAY_FILL_MAX_PCT,TRAYS,type PolarityMethod} from './catalog.ts';
import {circuitForPdu} from './powerPlan.ts';
import {allSlots,calc,dcSite,fibrePlan,labelOf,pdusPerSide,readDc,routeSlots,rowRect,slotOfRack,withDc,type DcIssue,type DcModel,type PlacedSlot} from './model.ts';

const r1=(n:number)=>Math.round(n*10)/10;
export const U_M=.04445;
export const PATCH_LENGTHS=[.5,1,2,3,5,7,10,15,20,30];
export const DAC_LENGTHS=[.5,1,1.5,2,2.5,3,5];
const stdLen=(m:number,list=PATCH_LENGTHS)=>list.find(x=>x>=m)??Math.ceil(m);
/** TIA-569 pathway fill: 40 % recommended for new design, 50 % maximum. */
export const TRAY_FILL={recommended:40,max:TRAY_FILL_MAX_PCT};
const hallCode=(m:DcModel,hallId:string)=>`DH${m.halls.findIndex(h=>h.id===hallId)+1}`;
/** TIA-606-C identifier: hall.row-rack.U.port, e.g. DH1.A03.U42.P05. */
export const tia606=(hall:string,rack:string,u?:number,port?:string|number)=>`${hall}.${rack}${u!==undefined?`.U${String(u).padStart(2,'0')}`:''}${port!==undefined?(typeof port==='number'||/^\d+$/.test(String(port))?`.P${String(port).padStart(2,'0')}`:/^(Fo|Cu|P|Port|Out)\d+$/i.test(String(port))?`.P${String(port).replace(/^\D+/,'').padStart(2,'0')}`/* generic panel / PDU positions print as numbered ports (TIA-606-C) */:/\d/.test(String(port))?`:${port}`:`.${String(port).toUpperCase()}`):''}`;

// ───────────────────────────── spaces
export type Space={kind:'MDA'|'HDA'|'ZDA'|'EDA'|'ER';slotId:string;rackId:string|null;label:string;row:string;note:string};
const SPINE_RE=/spine|fsw|minipack|9336c|7050cx|7368|backpack|super/i;
export const isSpine=(d:Pick<Device,'name'|'modelKey'|'reference'>)=>SPINE_RE.test(`${d.name} ${d.modelKey??''} ${d.reference??''}`);
/** Network row: the row marked role 'network', else the row holding spine switches, else the first row. */
export function networkRow(board:Board,m:DcModel):string|undefined{
 const marked=m.halls.flatMap(h=>h.rows).find(r=>r.role==='network');if(marked)return marked.name;
 const spineRack=board.devices.find(d=>d.rack&&isSpine(d))?.rack,p=spineRack?slotOfRack(m,spineRack):undefined;return p?.row.name??m.halls[0]?.rows[0]?.name;
}
export function spaces(board:Board,site:Site|string):Space[]{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s);if(!m)return [];
 const layout=m.structuredCabling.layout??'TOR',net=networkRow(board,m),slots=allSlots(m),out:Space[]=[];
 const spineRacks=new Set(board.devices.filter(d=>d.rack&&isSpine(d)).map(d=>d.rack));
 for(const p of slots){const lab=p.slot.label??p.slot.id,isMda=p.row.name===net&&(spineRacks.size?spineRacks.has(p.slot.rackId??''):p.slot.position===0);
  const end=p.slot.position===p.row.racks.length-1,mid=p.slot.position===Math.floor((p.row.racks.length-1)/2);
  const hda=!isMda&&p.row.name!==net&&(layout==='EOR'&&end||layout==='MOR'&&mid);
  out.push({kind:isMda?'MDA':hda?'HDA':'EDA',slotId:p.slot.id,rackId:p.slot.rackId,label:lab,row:p.row.name,note:isMda?'Main distribution area: spines / core, MPO trunk field, carrier cross-connects to the MMR':hda?`Horizontal distribution area (${layout}): row switches + patch field`:'Equipment distribution area: servers + top-of-rack panel'});}
 if(m.mmr)out.push({kind:'ER',slotId:'mmr',rackId:null,label:'MMR',row:'—',note:'Entrance room / meet-me room: carrier demarcs, entrance A/B cables'});
 return out;
}

// ───────────────────────────── polarity
/** Fibre position mapping across an MPO-12 trunk (near position → far position) and the cassette/cord rules of each method. */
export function polarityMap(method:PolarityMethod):{map:number[];trunk:string;cassettes:string;cords:string}{
 const map=Array.from({length:12},(_,i)=>method==='A'?i+1:method==='B'?12-i:(i%2?i:i+2));
 return {map,trunk:POLARITY[method].trunk,cassettes:method==='A'?'Type A cassettes both ends':method==='B'?'Type B cassettes both ends (same part)':'Type C (pair-flipped) cassettes',cords:POLARITY[method].patch};
}
/** Duplex polarity check: Tx must land on the far Rx, i.e. an odd number of pair flips end to end.
    Trunk flips: A = 0 (straight), B = 1 (inverted pairs), C = 1 (pair-flipped); each A-to-B duplex cord flips once. */
export const polarityWorks=(method:PolarityMethod,abCords:number)=>((method==='A'?0:1)+abCords)%2===1;

// ───────────────────────────── patch panels per rack
export type PanelPos={slotId:string;rackId:string|null;label:string;fibreU:number[];copperU:number[];conflict?:string};
/** Top-of-rack panel positions: fibre panel (1U, MPO cassettes) at the top U, copper/OOB panel below it; MDA racks get a 4U enclosure. */
export function panelPositions(board:Board,m:DcModel,sp:Space[]=[]):PanelPos[]{
 return allSlots(m).map(p=>{const rk=p.slot.rackId?board.racks.find(r=>r.id===p.slot.rackId):undefined,units=rk?.units??Math.min(RACK_U_MAX,42),mda=sp.find(x=>x.slotId===p.slot.id)?.kind==='MDA';
  const devs=board.devices.filter(d=>d.rack&&d.rack===p.slot.rackId),used=new Set<number>();for(const d of devs)for(let u=d.unit;u<d.unit+deviceUnits(d);u++)used.add(u);
  const base={slotId:p.slot.id,rackId:p.slot.rackId,label:p.slot.label??p.slot.id};
  // a fibre patch panel / enclosure already racked is the panel position
  const pp=devs.filter(d=>d.kind==='patch');
  if(pp.length){const f=pp.flatMap(d=>Array.from({length:Math.max(1,deviceUnits(d))},(_,i)=>d.unit+i)).sort((a,b)=>b-a);return {...base,fibreU:f,copperU:[]};}
  // otherwise the top-most free U (top of rack preferred; any free U with a short drop is acceptable)
  const need=(mda?4:1)+1,free=Array.from({length:units},(_,i)=>units-i).filter(u=>!used.has(u));
  if(free.length<need)return {...base,fibreU:free.slice(0,need-1),copperU:free.slice(need-1,need),conflict:`only ${free.length} free U for ${need} U of patch panels — free rack space or use 0U / rear-mounted panels`};
  return {...base,fibreU:free.slice(0,need-1).sort((a,b)=>b-a),copperU:[free[need-1]]};});
}

// ───────────────────────────── cable schedule
export type ScheduleRow={id:string;kind:'trunk'|'patch'|'jumper'|'dac'|'copper'|'oob'|'console'|'power';/** From the design (no board cable yet). */planned?:boolean;labelA:string;labelB:string;from:string;to:string;type:string;connector:string;fibres:number;polarity:string;lengthM:number;slackM:number;route:string;notes:string};
export function cableSchedule(board:Board,site:Site|string):{rows:ScheduleRow[];csv:string;totals:{kind:string;count:number;metres:number}[]}{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s);if(!s||!m)return {rows:[],csv:'',totals:[]};
 const fp=fibrePlan(board,s.id),sp=spaces(board,s),panels=panelPositions(board,m,sp),rows:ScheduleRow[]=[],pol=m.structuredCabling.polarity,cc=m.structuredCabling.crossConnect??false;
 const slotOf=(rk:string)=>slotOfRack(m,rk),code=(rk:string)=>{const p=slotOf(rk);return p?hallCode(m,p.hall.id):'DH?';},lab=(rk:string)=>slotOf(rk)?.slot.label??rk;
 const panelU=(rk:string)=>panels.find(x=>x.rackId===rk)?.fibreU[0]??42,dev=new Map(board.devices.map(d=>[d.id,d]));
 const mda=sp.find(x=>x.kind==='MDA');
 fp.trunks.forEach((t,i)=>{rows.push({id:`T${String(i+1).padStart(3,'0')}`,kind:'trunk',labelA:tia606(code(t.from),lab(t.from),panelU(t.from)),labelB:tia606(code(t.to),lab(t.to),panelU(t.to)),from:`${lab(t.from)} fibre panel`,to:`${lab(t.to)} fibre panel`,type:t.type,connector:t.type.includes('MPO-24')?'MPO-24':'MPO-12',fibres:t.fibreCount,polarity:`Method ${pol}`,lengthM:t.lengthM,slackM:6,route:t.trays.map(x=>labelOf(m,x)).join(' → '),notes:`${t.cassette}; ${t.fibresUsed}/${t.fibreCount} fibres used`});});
 // patch cords device ↔ top-of-rack panel, both ends of every structured link (+ MDA cross-connect jumpers)
 let pc=0;
 for(const l of fp.links){const c=board.cables.find(x=>x.id===l.cableId)!,A=dev.get(c.a.device)!,B=dev.get(c.b.device)!;
  if(!l.fibres){rows.push({id:`D${String(++pc).padStart(4,'0')}`,kind:'dac',labelA:tia606(code(A.rack),lab(A.rack),A.unit,portDisplayName(A,c.a.port,'label')),labelB:tia606(code(B.rack),lab(B.rack),B.unit,portDisplayName(B,c.b.port,'label')),from:portTitle(A,c.a.port),to:portTitle(B,c.b.port),type:l.cableType,connector:'—',fibres:0,polarity:'—',lengthM:stdLen(l.lengthM,FIXED_LENGTHS[c.type as keyof typeof FIXED_LENGTHS]??DAC_LENGTHS) /* the cable's own stocked lengths (an AOC comes in 7, 10, 15 … m), B4 checker r1 */,slackM:0,route:'point-to-point',notes:l.problems.join(' ')||'Inter-rack DAC/AOC'});continue;}
  for(const [d,port] of [[A,c.a.port],[B,c.b.port]] as [Device,string][]){const u=panelU(d.rack),len=stdLen(Math.abs(u-d.unit)*U_M+1.2);
   rows.push({id:`P${String(++pc).padStart(4,'0')}`,kind:'patch',labelA:tia606(code(d.rack),lab(d.rack),d.unit,portDisplayName(d,port,'label')),labelB:tia606(code(d.rack),lab(d.rack),u,pc),from:portTitle(d,port),to:`${lab(d.rack)} panel U${u}`,type:l.fibre==='OS2'?'OS2 duplex patch cord':'OM4 duplex patch cord',connector:l.connector,fibres:l.fibres,polarity:l.connector.startsWith('MPO')?`Method ${pol} MPO cord`:'A-to-B duplex',lengthM:len,slackM:r1(len-(Math.abs(u-d.unit)*U_M+.6)),route:'in-rack (vertical manager)',notes:''});}
  if(cc&&mda)rows.push({id:`J${String(++pc).padStart(4,'0')}`,kind:'jumper',labelA:`MDA.XC.${pc}`,labelB:`MDA.XC.${pc+1}`,from:'MDA cross-connect (equipment side)',to:'MDA cross-connect (trunk side)',type:`${l.fibre} jumper`,connector:l.connector,fibres:l.fibres,polarity:'A-to-B',lengthM:3,slackM:1,route:'MDA patch field',notes:'Cross-connect: re-patch without touching active equipment'});
 }
 // intra-rack DACs / copper
 for(const c of board.cables){const A=dev.get(c.a.device),B=dev.get(c.b.device);if(!A||!B||!A.rack||A.rack!==B.rack||!slotOf(A.rack))continue;const t=c.type?CABLE_TYPES[c.type]:undefined,len=stdLen(Math.abs(A.unit-B.unit)*U_M+.5,t?.material==='copper'&&c.type!=='cat6-ethernet'&&c.type!=='cat6a-ethernet'?DAC_LENGTHS:PATCH_LENGTHS);
  rows.push({id:`D${String(++pc).padStart(4,'0')}`,kind:t?.material==='copper'&&c.type?.includes('dac')?'dac':t?.material==='copper'?'copper':'patch',labelA:tia606(code(A.rack),lab(A.rack),A.unit,portDisplayName(A,c.a.port,'label')),labelB:tia606(code(B.rack),lab(B.rack),B.unit,portDisplayName(B,c.b.port,'label')),from:portTitle(A,c.a.port),to:portTitle(B,c.b.port),type:t?.label??c.media,connector:t?.connector??'—',fibres:t?.material==='fiber'?2:0,polarity:'—',lengthM:len,slackM:r1(len-Math.abs(A.unit-B.unit)*U_M),route:'in-rack',notes:''});}
 // planned plant from the design when the board has no inter-rack links yet: one uplink trunk per rack to the MDA + its patch cords
 const slotsAll=allSlots(m),mdaSlot=slotsAll.find(p=>p.slot.id===mda?.slotId)??slotsAll.find(p=>p.row.role==='network')??slotsAll[0];
 if(!fp.trunks.length&&mdaSlot){let n=0;
  for(const p of slotsAll){if(p===mdaSlot||spaces0(sp,p.slot.id)==='MDA')continue;const rt=routeSlots(p,mdaSlot),code=hallCode(m,p.hall.id),lab=p.slot.label??p.slot.id,mlab=mdaSlot.slot.label??'MDA';
   rows.push({id:`T${String(++n).padStart(3,'0')}`,kind:'trunk',planned:true,labelA:tia606(code,lab,42),labelB:tia606(hallCode(m,mdaSlot.hall.id),mlab,42),from:`${lab} fibre panel`,to:`${mlab} (MDA)`,type:'OS2 24-fibre MPO-24 trunk',connector:'MPO-24',fibres:24,polarity:`Method ${pol}`,lengthM:rt.lengthM,slackM:6,route:rt.trays.map(t=>labelOf(m,t)).join(' → '),notes:'Planned: TOR uplinks (4 × duplex) + growth'});
   for(let k=1;k<=2;k++)rows.push({id:`P${String(++pc).padStart(4,'0')}`,kind:'patch',planned:true,labelA:tia606(code,lab,40,k),labelB:tia606(code,lab,42,k),from:`${lab} TOR uplink ${k}`,to:`${lab} panel U42`,type:'OS2 duplex patch cord',connector:'LC',fibres:2,polarity:'A-to-B duplex',lengthM:2,slackM:1.3,route:'in-rack (vertical manager)',notes:'Planned'});}}
 // power whips: A/B from the floor PDU / RPP to every rack (each rack PDU), routed overhead
 let w=0;for(const p of slotsAll){const pdu=RACK_PDUS[p.slot.rackPdu??'apc-ap8941']??RACK_PDUS['apc-ap8941'],c=circuitForPdu(pdu),n=pdusPerSide(p.slot),r=p.rect,cx=r.x+r.w/2,ty=rowRect(p.row).y+rowRect(p.row).d/2,code=hallCode(m,p.hall.id),lab=p.slot.label??p.slot.id;
  for(const [side,id] of [['A',p.slot.powerFeedA],['B',p.slot.powerFeedB]] as [string,string|null][]){const f=id?p.hall.pdus.find(x=>x.id===id):undefined;if(!f)continue;const len=Math.ceil((Math.abs(f.x+.4-cx)+Math.abs(f.y+.6-ty)+2*2.45+3)*1.1);
   for(let k=1;k<=n;k++)rows.push({id:`W${String(++w).padStart(4,'0')}`,kind:'power',planned:!p.slot.rackId,labelA:`${code}.${labelOf(m,f.id).split(' · ')[0].replace(/\s+/g,'-')}.CB${String(w).padStart(2,'0')}`,labelB:`${code}.${lab}.PDU-${side}${n>1?k:''}`,from:labelOf(m,f.id),to:`${lab} rack PDU ${side}${n>1?k:''}`,type:`${c.label} whip (${c.conductor})`,connector:c.receptacle,fibres:0,polarity:'—',lengthM:len,slackM:3,route:`overhead ladder → row ${p.row.name}`,notes:`${pdu.vendor} ${pdu.model}`});}}
 // OOB copper + console per device
 if(m.structuredCabling.oob!==false)for(const o of oobPlan(board,s)?.cables??[])rows.push(o);
 const kinds=[...new Set(rows.map(r=>r.kind))],totals=kinds.map(k=>({kind:k,count:rows.filter(r=>r.kind===k).length,metres:r1(rows.filter(r=>r.kind===k).reduce((a,r)=>a+r.lengthM,0))}));
 const cols:(keyof ScheduleRow)[]=['id','kind','labelA','labelB','from','to','type','connector','fibres','polarity','lengthM','slackM','route','notes'];
 const esc=(v:unknown)=>{const x=String(v??'');return /[",\n]/.test(x)?`"${x.replace(/"/g,'""')}"`:x;};
 return {rows,csv:[cols.join(','),...rows.map(r=>cols.map(k=>esc(r[k])).join(','))].join('\n'),totals};
}

const spaces0=(sp:Space[],slotId:string)=>sp.find(x=>x.slotId===slotId)?.kind;
// ───────────────────────────── OOB
export type OobRow={row:string;hallId:string;devices:number;consoleServers:number;oobSwitches:number;placement:string;longestM:number};
const MGMT_KINDS=new Set(['switch','router','firewall','server','power']);
export function oobPlan(board:Board,site:Site|string):{rows:OobRow[];cables:ScheduleRow[];model:{console:string;switch:string}}|undefined{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s);if(!s||!m)return;
 const out:OobRow[]=[],cables:ScheduleRow[]=[],cs=CONSOLE_SERVERS[0],sw=OOB_SWITCHES[0];let n=0;
 for(const h of m.halls)for(const row of h.rows){const racks=row.racks.map(x=>x.rackId).filter(Boolean) as string[];
  const devs=board.devices.filter(d=>racks.includes(d.rack)&&MGMT_KINDS.has(d.kind)&&deviceUnits(d)>0),design=devs.length||row.racks.length*8;
  const end=row.racks[row.racks.length-1],rr=rowRect(row),endX=rr.x+rr.w-.3;let longest=0;
  for(const d of devs){const p=slotOfRack(m,d.rack)!,len=Math.ceil((Math.abs(p.rect.x+p.rect.w/2-endX)+2*(2.6-d.unit*U_M)+2)*1.1);longest=Math.max(longest,len);const code=hallCode(m,h.id);
   cables.push({id:`M${String(++n).padStart(4,'0')}`,kind:'oob',labelA:tia606(code,p.slot.label??'',d.unit,'MGMT'),labelB:`${code}.${row.name}-OOB.P${String(n).padStart(2,'0')}`,from:`${d.name} mgmt`,to:`Row ${row.name} OOB switch`,type:'Cat6 U/UTP',connector:'RJ-45',fibres:0,polarity:'—',lengthM:len,slackM:1,route:`row ${row.name} ladder`,notes:len>90?'Over 90 m permanent link: move OOB switch closer':''});
   if(d.kind!=='server')cables.push({id:`C${String(n).padStart(4,'0')}`,kind:'console',labelA:tia606(code,p.slot.label??'',d.unit,'CON'),labelB:`${code}.${row.name}-CS.P${String(n).padStart(2,'0')}`,from:`${d.name} console`,to:`Row ${row.name} console server`,type:'Cat6 rollover (RJ-45)',connector:'RJ-45',fibres:0,polarity:'—',lengthM:len,slackM:1,route:`row ${row.name} ladder`,notes:''});}
  if(!devs.length){const code=hallCode(m,h.id);for(const sl of row.racks){const r=allSlots(m).find(p=>p.slot.id===sl.id)!.rect,len=Math.ceil((Math.abs(r.x+r.w/2-endX)+2*1.6+2)*1.1);longest=Math.max(longest,len);
   cables.push({id:`M${String(++n).padStart(4,'0')}`,kind:'oob',planned:true,labelA:tia606(code,sl.label??'',41,'OOB'),labelB:`${code}.${row.name}-OOB.P${String(n).padStart(2,'0')}`,from:`${sl.label} OOB panel`,to:`Row ${row.name} OOB switch`,type:'Cat6 U/UTP (6-pack bundle)',connector:'RJ-45',fibres:0,polarity:'—',lengthM:len,slackM:1,route:`row ${row.name} ladder`,notes:'Planned: mgmt + console drops for the rack'});}}
  out.push({row:row.name,hallId:h.id,devices:design,consoleServers:Math.max(1,Math.ceil(devs.filter(d=>d.kind!=='server').length/cs.ports)),oobSwitches:Math.max(1,Math.ceil(design/sw.ports)),placement:`${end?.label??'row end'} (end of row ${row.name})`,longestM:longest});}
 return {rows:out,cables,model:{console:cs.label,switch:sw.label}};
}

// ───────────────────────────── TOR / EOR / MOR
/** Server-run media bands read the link engine's reach table (optics.ts), not numbers of their own: an AEC (400G, 7 m) covers
    DAC-length runs, a 400G AOC 30 m; past that, structured fibre with optics (checker AOC leftovers). Read at call time. */
const AEC_M=()=>QSFP_OPTICS.AEC400.reachM,AOC_M=()=>QSFP_OPTICS.AOC400.reachM;
export type LayoutOption={mode:'TOR'|'EOR'|'MOR';switches:number;serverCables:number;uplinks:number;serverMedia:string;avgServerM:number;longestServerM:number;totalCableM:number;trayLoadPct:number;notes:string};
export function compareLayouts(board:Board,site:Site|string,o:{serversPerRack?:number;planes?:number}={}):LayoutOption[]{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s);if(!s||!m)return [];
 const planes=o.planes??4,slots=allSlots(m).filter(p=>p.row.role!=='network'),net=networkRow(board,m),netRow=m.halls.flatMap(h=>h.rows).find(r=>r.name===net);
 const srv=(p:PlacedSlot)=>{const n=board.devices.filter(d=>d.rack===p.slot.rackId&&d.kind==='server').length;return n||o.serversPerRack||16;};
 const toNet=(p:PlacedSlot)=>{if(!netRow)return 20;const nr=rowRect(netRow);return Math.abs(p.rect.x-nr.x)+Math.abs(p.rect.y-nr.y)+6;};
 const rowsOf=[...new Set(slots.map(p=>p.row))];
 const opt=(mode:LayoutOption['mode']):LayoutOption=>{let sw=0,sc=0,up=0,total=0,longest=0,sum=0,worstRowArea=0;
  for(const row of rowsOf){const ps=slots.filter(p=>p.row===row),rr=rowRect(row);
   if(mode==='TOR'){for(const p of ps){const n=srv(p);sw+=1;sc+=n;total+=n*2;sum+=n*2;longest=Math.max(longest,2);up+=planes;total+=planes*toNet(p);}
    worstRowArea=Math.max(worstRowArea,ps.length*planes*7);continue;}
   const ax=mode==='EOR'?rr.x+rr.w:rr.x+rr.w/2,servers=ps.reduce((a,p)=>a+srv(p),0),n=Math.max(2,Math.ceil(servers/48)*2);sw+=n;up+=n*planes;let area=0;
   for(const p of ps){const l=Math.ceil(Math.abs(p.rect.x+p.rect.w/2-ax)+2*1.5+2);sc+=srv(p);total+=srv(p)*l;sum+=srv(p)*l;longest=Math.max(longest,l);area+=srv(p)*(l>7?7:44);}
   worstRowArea=Math.max(worstRowArea,area);total+=n*planes*toNet(ps[ps.length-1]);}
  const avg=sc?r1(sum/sc):0,media=mode==='TOR'?'DAC (in rack, ≤ 3 m)':longest>AOC_M()?`Fibre + optics (beyond the ${AOC_M()} m AOC)`:longest>AEC_M()?`AOC (≤ ${AOC_M()} m) or Cat6A / fibre`:`AEC / DAC (≤ ${AEC_M()} m)`;
  return {mode,switches:sw,serverCables:sc,uplinks:up,serverMedia:media,avgServerM:avg,longestServerM:longest,totalCableM:Math.round(total),trayLoadPct:Math.round(worstRowArea/(300*100)*100),
   notes:mode==='TOR'?'Fewest horizontal cables; one switch per rack (more switches, more uplink optics). Rack is the failure domain.':mode==='EOR'?'Fewer, larger switches in the row-end HDA; every server port crosses the overhead tray: watch tray fill and reach.':'Switches mid-row halve the longest run vs EOR; same tray load, shorter cables.'};};
 return [opt('TOR'),opt('EOR'),opt('MOR')];
}
export const setLayout=(board:Board,siteId:string,layout:'TOR'|'EOR'|'MOR')=>withDc(board,siteId,m=>{m.structuredCabling.layout=layout;});
export const setPolarity=(board:Board,siteId:string,p:PolarityMethod)=>withDc(board,siteId,m=>{m.structuredCabling.polarity=p;});
export const setCrossConnect=(board:Board,siteId:string,on:boolean)=>withDc(board,siteId,m=>{m.structuredCabling.crossConnect=on;});

// ───────────────────────────── spine placement
/** Rank rows as the spine / network row by trunk length: the best row minimises the longest and total trunk distance. */
export function spinePlacement(board:Board,site:Site|string):{row:string;maxM:number;avgM:number}[]{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s);if(!m)return [];
 const rows=m.halls.flatMap(h=>h.rows),slots=allSlots(m);
 return rows.map(r=>{const rr=rowRect(r),c={x:rr.x+rr.w/2,y:rr.y+rr.d/2},d=slots.filter(p=>p.row!==r).map(p=>Math.abs(p.rect.x-c.x)+Math.abs(p.rect.y-c.y)+6);return {row:r.name,maxM:r1(Math.max(0,...d)*1.1),avgM:r1(d.reduce((a,b)=>a+b,0)/Math.max(1,d.length)*1.1)};}).sort((a,b)=>a.maxM-b.maxM||a.avgM-b.avgM);
}

// ───────────────────────────── issues
export function cablingIssues(board:Board,site:Site|string):DcIssue[]{
 const s=typeof site==='string'?dcSite(board,site):site,m=readDc(s),c=s?calc(board,s):undefined;if(!s||!m||!c)return [];
 const out:DcIssue[]=[],sp=spaces(board,s);
 for(const t of c.trays){if(t.fillPct>TRAY_FILL.recommended&&t.fillPct<=TRAY_FILL.max)out.push({id:`tia569-${t.id}`,group:'tia569',item:`${t.id.replace(/^tray-/,'')} · ${t.fillPct} %`,severity:'info',category:'cabling',title:`Tray ${t.id} at ${t.fillPct} % (> 40 % TIA-569 design)`,detail:'Plan new pathways at ≤ 40 % fill so growth stays under the 50 % maximum.'});}
 const pp=panelPositions(board,m,sp);for(const p of pp)if(p.conflict)out.push({id:`panel-${p.slotId}`,group:'panel',item:`${p.label} · ${p.conflict.split(' ')[0]}`,severity:'warn',category:'cabling',title:`Rack ${p.label}: no rack space for patch panels`,detail:p.conflict,target:{slotId:p.slotId}});
 if(!sp.some(x=>x.kind==='MDA'))out.push({id:'no-mda',severity:'warn',category:'cabling',title:'No MDA identified',detail:'Mark a network row (spines / core) as the main distribution area (TIA-942).'});
 const lay=compareLayouts(board,s).find(x=>x.mode===(m.structuredCabling.layout??'TOR'));if(lay&&lay.mode!=='TOR'&&lay.longestServerM>AEC_M())out.push({id:'eor-reach',severity:'info',category:'cabling',title:`${lay.mode}: longest server run ${lay.longestServerM} m`,detail:`Beyond DAC/AEC reach — plan ${lay.serverMedia}.`});
 const oob=oobPlan(board,s);for(const r of oob?.rows??[])if(r.longestM>90)out.push({id:`oob-${r.row}`,severity:'warn',category:'cabling',title:`Row ${r.row} OOB copper run ${r.longestM} m`,detail:'Over the 90 m permanent-link limit (TIA-568): place the OOB switch mid-row.'});
 return out;
}
export {TRAYS};

// ───────────────────────────── v38: building spaces (TIA-942-B / BICSI 002) and MMR cross-connect records
/** TIA-942-B space role of a site zone (by kind / id), with the enterprise name used alongside it. */
export type SpaceRole={tia:'ER'|'MMR'|'MDA'|'HDA'|'ZDA'|'EDA'|'TR'|'ELEC'|'MECH'|'NOC'|'DOCK'|'HALL'|'YARD';title:string;enterprise:string;holds:string};
export const SPACE_ROLES:Record<SpaceRole['tia'],Omit<SpaceRole,'tia'>>={
 ER:{title:'Entrance room',enterprise:'demarc',holds:'carrier demarcs and entrance facilities (two diverse for Tier III+)'},
 MMR:{title:'Meet-me room',enterprise:'—',holds:'carrier and customer cross-connect panels'},
 MDA:{title:'Main distribution area',enterprise:'MDF / core room',holds:'core/spine, border leaves, edge routers, firewalls, main cross-connect'},
 HDA:{title:'Horizontal distribution area',enterprise:'IDF / TR',holds:'EoR/MoR switches, horizontal cross-connect'},
 ZDA:{title:'Zone distribution area',enterprise:'consolidation point',holds:'zone patch panels under floor / overhead'},
 EDA:{title:'Equipment distribution area',enterprise:'server rows',holds:'server cabinets and TOR switches'},
 TR:{title:'Telecommunications room',enterprise:'IDF (office floors)',holds:'office access switches'},
 ELEC:{title:'Electrical room',enterprise:'—',holds:'switchgear, UPS, batteries, RPPs'},
 MECH:{title:'Mechanical plant',enterprise:'—',holds:'chillers, towers, pumps, CDUs'},
 NOC:{title:'Network operations centre',enterprise:'NOC / security desk',holds:'operations, badge/CCTV head-end'},
 DOCK:{title:'Loading dock & staging',enterprise:'—',holds:'receiving, unboxing, burn-in staging (keeps cardboard out of the white space)'},
 HALL:{title:'Computer room (data hall)',enterprise:'white space',holds:'rows of EDA cabinets plus HDA/MDA positions'},
 YARD:{title:'Generator / plant yard',enterprise:'—',holds:'generators, fuel, outdoor plant'},
};
/** TIA role of a site zone (undefined for plain rooms the standard does not name). */
export function zoneRole(z:{id:string;kind:string;name?:string}):SpaceRole['tia']|undefined{
 if(z.kind==='mmr')return /^er\b|entrance/i.test(`${z.id} ${z.name??''}`)?'ER':'MMR';
 return ({mdf:'MDA',idf:'TR',hall:'HALL',power:'ELEC',cooling:'MECH',noc:'NOC',yard:'YARD',row:'EDA'} as Record<string,SpaceRole['tia']>)[z.kind]??(/dock|staging/i.test(`${z.id} ${z.name??''}`)?'DOCK':undefined);
}
/** Every named space of a data-center site: its zones by TIA role, plus the MDA/HDA/EDA rack positions from spaces(). */
export function siteSpaces(board:Board,siteId:string):{zones:{id:string;name:string;role:SpaceRole['tia'];title:string;rect:{x:number;y:number;w:number;d:number}}[];racks:Space[]}{
 const s=dcSite(board,siteId);if(!s)return {zones:[],racks:[]};
 const zones=(s.zones??[]).flatMap(z=>{const r=zoneRole(z);return r&&z.kind!=='row'?[{id:z.id,name:z.name,role:r,title:SPACE_ROLES[r].title,rect:{x:z.x,y:z.y,w:z.w,d:z.h}}]:[];});
 return {zones,racks:spaces(board,s)};
}
/** All MMR cross-connect records (v38 `xc`); carriers without records report their legacy count only. */
export function crossConnects(m:DcModel):{carrier:string;demarc:string;count:number;records:import('./model.ts').CrossConnect[]}[]{
 return m.mmr.carriers.map(c=>({carrier:c.name,demarc:c.demarc,count:Math.max(c.crossConnects,c.xc?.length??0),records:c.xc??[]}));
}
/** Order a cross-connect: LOA reference, carrier demarc → MMR panel port; status starts at "ordered". */
export function addCrossConnect(board:Board,siteId:string,carrier:string,o:{loa:string;port?:string;demarc?:string}):Board{
 return withDc(board,siteId,m=>{const c=m.mmr.carriers.find(x=>x.name===carrier)??m.mmr.carriers[0];if(!c)return;const xc=c.xc??(c.xc=[]);
  xc.push({id:`XC-${String(m.mmr.carriers.reduce((n,x)=>n+(x.xc?.length??0),0)+1).padStart(4,'0')}`,carrier:c.name,loa:o.loa.slice(0,40),demarc:o.demarc??c.demarc,port:o.port??`MMR-PP01:${String(xc.length+1).padStart(2,'0')}`,status:'ordered'});
  c.crossConnects=Math.max(c.crossConnects,xc.length);});
}
export function setCrossConnectStatus(board:Board,siteId:string,id:string,status:import('./model.ts').CrossConnect['status']):Board{
 return withDc(board,siteId,m=>{for(const c of m.mmr.carriers)for(const x of c.xc??[])if(x.id===id)x.status=status;});
}
