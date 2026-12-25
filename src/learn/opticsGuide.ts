/* Optics & Fiber learning section (#optics): what modules, connectors and fibers are, what each speed needs, and why a
   technician picks one part over another. Every reach, power and compatibility figure is read from the same tables the
   simulator links with (optics.ts, opticsCatalog.ts, cabling.ts), so a lesson cannot disagree with the lab.
   `src` lists the pages the wording was checked against on 2026-12-23. */
import {CAGE_RATE,isCageClass,opticFitsCage,opticReachOn,QSFP_OPTICS,type CageClass,type FibreKind,type QsfpOptic} from '../optics.ts';
import {BREAKOUT,CABLE_TYPES,cableTypeIsValid,type CableType} from '../cabling.ts';
import {CONNECTOR_DB,DESIGN_MARGIN_DB,MPO_DB,SPLICE_DB,dbPerKm} from '../path/budget.ts';
import {applianceModels,references} from '../references.ts';
import {physicalPortPositions} from '../physicalPorts.ts';
import {metres} from '../fitting.ts';
import type {Device,Kind} from '../board.ts';

export type OpticsSource={label:string;url:string};
export const OPTICS_SOURCES={
 foaFiber:{label:'FOA: Optical fiber',url:'https://www.foa.org/tech/ref/basic/fiber.html'},
 foaColor:{label:'FOA: Fiber color codes',url:'https://www.foa.org/tech/ColCodes.htm'},
 foaPatch:{label:'FOA: Patchcords and polish types',url:'https://www.foa.org/tech/ref/termination/patchcords.html'},
 foaLoss:{label:'FOA: Loss budgets',url:'https://www.thefoa.org/tech/lossbudg.htm'},
 cisco10:{label:'Cisco 10GBASE SFP+ data sheet',url:'https://www.cisco.com/c/en/us/products/collateral/interfaces-modules/transceiver-modules/data_sheet_c78-455693.html'},
 cisco10T:{label:'Cisco SFP+ 10GBASE-T FAQ',url:'https://www.cisco.com/c/en/us/products/collateral/interfaces-modules/transceiver-modules/q-and-a-c67-743938.html'},
 cisco25:{label:'Cisco 25G transceiver FAQ',url:'https://news-blogs.cisco.com/sp/25g-transceiver-faq'},
 cisco100:{label:'Cisco 100GBASE QSFP data sheet',url:'https://www.cisco.com/c/en/us/products/collateral/interfaces-modules/transceiver-modules/datasheet-c78-736282.html'},
 cisco400:{label:'Cisco 400G QSFP-DD data sheet',url:'https://www.cisco.com/c/en/us/products/collateral/interfaces-modules/transceiver-modules/datasheet-c78-743172.html'},
 ciscoLock:{label:'Cisco: unsupported SFP and err-disable',url:'https://www.cisco.com/c/en/us/support/docs/interfaces-modules/gbics/200296-Unsupported-GBIC-SFP-in-sub-module-of.html'},
 arista400:{label:'Arista 400G transceivers Q&A',url:'https://www.arista.com/assets/data/pdf/Datasheets/Arista-400G_Optics_FAQ.pdf'},
 flukeMpo:{label:'Fluke Networks: MPO polarity',url:'https://www.flukenetworks.com/blog/cabling-chronicles/getting-12-and-8-fiber-polarity-right'},
} as const satisfies Record<string,OpticsSource>;
export type SourceId=keyof typeof OPTICS_SOURCES;

export type OpticsTable={caption:string;head:string[];rows:string[][]};
export type OpticsLesson={id:string;title:string;minutes:number;/** the one thing to remember */idea:string;points:string[];table?:OpticsTable;/** "why this, not that" */versus?:{pick:string;over:string;why:string}[];
 check:{q:string;choices:[string,string,string];answer:0|1|2;why:string};/** hands-on follow-up */lab?:{label:string;exercise:string;manual?:boolean};src:SourceId[]};

// ------------------------------------------------------------------------------------------------ tables from the engine's data
const CAGES:{name:string;cls?:CageClass;lanes:string;takes?:string;speed?:string}[]=[
 {name:'SFP',lanes:'1',speed:'1G',takes:'SFP'},{name:'SFP+',lanes:'1',speed:'10G',takes:'SFP+, SFP'},{name:'SFP28',lanes:'1',speed:'25G',takes:'SFP28, SFP+, SFP'},
 {name:'QSFP+',cls:'QSFP+',lanes:'4'},{name:'QSFP28',cls:'QSFP28',lanes:'4'},{name:'QSFP56',cls:'QSFP56',lanes:'4'},{name:'QSFP112',cls:'QSFP112',lanes:'4'},{name:'QSFP-DD',cls:'QSFP-DD',lanes:'8'},{name:'QSFP-DD800',cls:'QSFP-DD800',lanes:'8'},{name:'OSFP',cls:'OSFP',lanes:'8'}];
export const CAGE_LADDER:readonly CageClass[]=['QSFP+','QSFP28','QSFP56','QSFP112','QSFP-DD','QSFP-DD800','OSFP','OSFP-RHS'];
/** Module sizes a cage takes, straight from the seating rule. */
export function cageTakes(cls:CageClass):CageClass[]{const seen=new Set<CageClass>();for(const k of Object.keys(QSFP_OPTICS) as QsfpOptic[])if(opticFitsCage(k,cls))seen.add(QSFP_OPTICS[k].cls);return CAGE_LADDER.filter(c=>seen.has(c)).reverse();}
const formTable:OpticsTable={caption:'Cages, their speed and what fits in them',head:['Cage','Top speed','Lanes','Takes these modules'],
 rows:CAGES.map(c=>c.cls?[c.name,`${CAGE_RATE[c.cls]}G`,c.lanes,cageTakes(c.cls).join(', ')]:[c.name,c.speed!,c.lanes,c.takes!])};
const mm=(kind:string,g:number)=>(['OM3','OM4','OM5'] as FibreKind[]).map(f=>{const r=opticReachOn(kind,f,g);return r?metres(r):'not rated';});
const reachTable:OpticsTable={caption:'Multimode reach shrinks as speed rises',head:['Module','OM3','OM4','OM5'],
 rows:[['10GBASE-SR',...mm('SR',10)],['25GBASE-SR',...mm('SR',25)],['40GBASE-SR4',...mm('SR4-40',40)],['100GBASE-SR4',...mm('SR4',100)],['400GBASE-SR8',...mm('SR8-400',400)],['800GBASE-SR8',...mm('SR8-800',800)]]};
const smTable:OpticsTable={caption:'Single-mode (OS2): the letter tells you the distance',head:['Letter','Rough reach','Examples in this lab'],
 rows:[['DR',metres(QSFP_OPTICS.DR1.reachM),'100GBASE-DR, 400GBASE-DR4'],['FR',metres(QSFP_OPTICS.FR1.reachM),'100G FR, 400GBASE-FR4'],['LR',metres(QSFP_OPTICS.LR4.reachM),'10GBASE-LR, 100GBASE-LR4'],['ER',metres(opticReachOn('ER','OS2',10)!),'10GBASE-ER'],['ZR',metres(opticReachOn('ZR','OS2',10)!),'10GBASE-ZR, 100G ZR4']]};
const cuTable:OpticsTable={caption:'Cables with the plugs built in',head:['Part','What it is','Longest in this lab'],
 rows:[['DAC','Plain copper twinax',`${metres(QSFP_OPTICS.DAC100.reachM)} at 100G, ${metres(QSFP_OPTICS.DAC400.reachM)} at 400G`],['AEC','Copper with a signal chip in each plug',`${metres(QSFP_OPTICS.AEC400.reachM)} at 400G`],['AOC','Fiber with modules bonded on',`${metres(QSFP_OPTICS.AOC100.reachM)} at 100G, ${metres(QSFP_OPTICS.AOC400.reachM)} at 400G`]]};
const breakoutTable:OpticsTable={caption:'Breakout cables in the tray',head:['Cable','Fast end','Slow ends'],
 rows:(Object.entries(BREAKOUT) as [CableType,NonNullable<(typeof BREAKOUT)[CableType]>][]).filter(([t])=>cableTypeIsValid(t)).flatMap(([t,b])=>{
  const heads=(l:string[])=>l.map(h=>h==='OSFP1600'?'OSFP 1.6T':h).join(' / '),row=(h:string,leg:string[],g:number)=>[CABLE_TYPES[t].label,h,`${b.legs} × ${leg.join(' or ')} (${g}G each)`];
  /* the harness itself has no speed: the module at the fast end sets it */
  return t==='mpo12-lc-harness-om4'?[row(`${heads(b.head.filter(h=>h!=='QSFP+'))} with 100GBASE-SR4`,['SFP28'],25),row('QSFP+ or faster with 40GBASE-SR4',['SFP+','SFP28'],10)]:[row(heads(b.head),b.leg,b.legRate)];})};
const lossTable:OpticsTable={caption:'Typical loss used by the lab’s light budget',head:['Part of the path','Loss'],
 rows:[['Multimode fiber at 850 nm',`${dbPerKm('OM4',850)} dB per km`],['Single-mode fiber at 1310 nm',`${dbPerKm('OS2',1310)} dB per km`],['LC connector pair',`${CONNECTOR_DB} dB`],['MPO connector pair',`${MPO_DB} dB`],['Splice',`${SPLICE_DB} dB`],['Margin to keep on long single-mode links',`${DESIGN_MARGIN_DB} dB`]]};

// ------------------------------------------------------------------------------------------------ lessons
export const OPTICS_LESSONS:OpticsLesson[]=[
 {id:'module',title:'What a module does',minutes:3,idea:'A cage is an empty slot. The module turns electricity into light, and the cable only fits once the module is in.',
  points:['A switch or server port for fiber is a metal cage. On its own it cannot connect to anything.','The module (also called a transceiver or optic) goes into the cage. One side sends light (Tx), the other receives it (Rx).','Fit in this order: check the module matches the far end, clean the connector, slide the module in until it clicks, then plug the cable.','Take apart in reverse: cable out first, then the module.','Modules are hot-swappable, so the switch stays on.','Never look into a module or a fiber end. The light is invisible and can harm your eyes.'],
  check:{q:'You have a new switch with an empty SFP+ cage and an LC fiber cable. What goes in first?',choices:['The fiber cable','The module','Either one'],answer:1,why:'An LC plug has nothing to hold on to in an empty cage. The module provides the LC socket.'},
  lab:{label:'Fit three links by hand',exercise:'optics-101',manual:true},src:['cisco10']},
 {id:'form-factors',title:'Sizes and speeds',minutes:4,idea:'The name of the cage tells you its top speed. A slower module of the same family usually fits a faster cage, never the other way round.',
  points:['SFP cages are narrow and carry one lane. QSFP cages are wider and carry four. QSFP-DD and OSFP carry eight.','Speed = number of lanes × speed of each lane. QSFP28 is 4 × 25G = 100G.','A QSFP-DD port accepts QSFP+, QSFP28 and QSFP56 modules. The switch must also support that speed on that port.','OSFP is a different shape. An OSFP module does not fit a QSFP-DD cage, and a QSFP-DD module does not fit an OSFP cage.','The two ends of a link may still use different shapes, as long as both speak the same standard, such as 400GBASE-DR4.'],
  table:formTable,check:{q:'Which module fits a QSFP-DD (400G) cage?',choices:['An OSFP 800G module','A QSFP28 100G module','An SFP+ 10G module'],answer:1,why:'QSFP-DD keeps the QSFP shape, so older QSFP modules fit. OSFP and SFP+ are different sizes.'},src:['cisco400','arista400','cisco25']},
 {id:'fiber',title:'Multimode or single-mode',minutes:4,idea:'Multimode is for short runs with low-cost modules. Single-mode is for distance and for speeds you have not bought yet.',
  points:['Multimode has a wide core (50 microns, or 62.5 in old cable). Light takes many paths, which blurs the signal over distance.','Single-mode has a core of about 9 microns. Light takes one path, so it goes much further.','Jacket colors: aqua is OM3 or OM4, lime green is OM5, yellow is single-mode. Old orange cable is usually OM1 or OM2.','Color is a hint, not proof. Read the printing on the jacket.','Module and fiber must match: SR modules use multimode, and DR, FR, LR, ER and ZR use single-mode.'],
  table:reachTable,versus:[{pick:'OM4 multimode',over:'OS2 single-mode',why:'inside one room, because the SR modules at each end are the cheapest optical option.'},{pick:'OS2 single-mode',over:'OM4 multimode',why:'between buildings, or when you expect to move to faster speeds, because the same fiber keeps working at every speed.'}],
  check:{q:'A 25G link must cross 90 m of OM3. What happens?',choices:['It works: OM3 reaches 300 m','It is too far: 25GBASE-SR reaches 70 m on OM3','It works if you clean the ends'],answer:1,why:'300 m is the 10G figure. At 25G the same fiber reaches 70 m, so use OM4 (100 m) or single-mode.'},
  lab:{label:'Find a dark fiber link',exercise:'ts-fiber-down'},src:['foaFiber','foaColor','cisco10']},
 {id:'names',title:'Read any module name',minutes:3,idea:'The name is a spec: speed, distance letter, then how many lanes or colors of light.',
  points:['The front is the speed: 10GBASE, 100GBASE, 400GBASE.','S is short (multimode). D is about 500 m, F 2 km, L 10 km, E 40 km, Z 80 km (single-mode).','T means twisted-pair copper with an RJ-45 plug. C means a copper DAC.','The number at the end is the count of lanes. In SR4 and DR4 each lane has its own fibers, so they use an MPO connector.','In FR4 and LR4 the four lanes are four colors of light sharing one pair of fibers, so they use a normal LC connector.','CWDM4 also puts four colors on one fiber pair.'],
  table:smTable,check:{q:'What does 400GBASE-FR4 need?',choices:['Eight fibers and an MPO connector','One pair of single-mode fibers with LC','Multimode fiber'],answer:1,why:'F means 2 km of single-mode, and the four lanes are four colors on one fiber pair.'},src:['cisco100','cisco400']},
 {id:'connectors',title:'Connectors and polarity',minutes:4,idea:'Transmit must land on receive, and green never plugs into blue.',
  points:['LC duplex is the small two-fiber connector on most modules. MPO holds 12 or 16 fibers in one plug. SC is common on home fiber.','APC connectors are green and polished at an angle. UPC connectors are polished straight, and blue on single-mode. Do not mix them.','DR4 and other single-mode MPO links use the angled (APC) type.','Polarity: one end’s transmit must reach the other end’s receive. A duplex LC cord crosses the pair for you.','For an MPO cable straight between two parallel modules, use a Type B trunk.','Look at the connector with a scope and clean it every time, even a new one.'],
  check:{q:'You swapped a cord and both ends now show no light received. The cord is good. What is the likely cause?',choices:['Polarity: transmit is meeting transmit','The fiber is too short','The switch needs a reboot'],answer:0,why:'If transmit lands on transmit, neither receiver sees light. Flip the pair at one end.'},
  lab:{label:'Cable a patch panel',exercise:'patch-panel-cabling'},src:['foaPatch','foaColor','flukeMpo']},
 {id:'copper',title:'DAC, AEC, AOC and RJ-45 modules',minutes:3,idea:'Inside a rack, a cable with built-in plugs beats two modules and a fiber.',
  points:['A DAC is copper cable with a plug fixed on each end. There is no separate module to buy or clean.','DACs suit links inside a rack or to the next rack.','An AEC is copper with a chip in each plug, for a little more distance.','An AOC looks the same but is fiber inside. It is thinner and lighter than copper.','A copper module puts an RJ-45 jack in an SFP cage. The 10G kind reaches up to 30 m on Cat6A and uses up to 2.5 W, so it runs warm.'],
  table:cuTable,versus:[{pick:'DAC',over:'two SR modules and fiber',why:'inside one rack: fewer parts, less power, nothing to clean.'},{pick:'AOC',over:'DAC',why:'when the run is longer than copper reaches, or the cable bundle would block airflow.'},{pick:'Modules and fiber',over:'AOC',why:'when the path goes through a patch panel, or you want to replace one part instead of the whole cable.'}],
  check:{q:'A server sits 2 m below its 25G switch in the same rack. What is the simplest link?',choices:['Two 25GBASE-LR modules and single-mode fiber','A 25G DAC','A 25G AOC through a patch panel'],answer:1,why:'2 m is well inside DAC range. It needs no modules and uses the least power.'},src:['cisco10','cisco10T','cisco400']},
 {id:'choose',title:'Choose the right one',minutes:4,idea:'Start with speed and distance. Then pick the shortest-reach part that still covers the run.',
  points:['1. Speed: the fastest rate both ports support.','2. Distance: measure the real cable path, not the straight line.','3. Fiber: is there already multimode or single-mode in the building? Reuse it if it reaches.','4. Growth: will this link need more speed soon? Single-mode is the safer choice.','5. Then compare power, price and spares. Buying one module type for the whole site keeps spares simple.','Longer reach is not better. It costs more, and very long-reach modules can send too much light down a short cable.'],
  versus:[{pick:'10GBASE-SR',over:'10GBASE-LR',why:'for 80 m in one room with multimode in place: both work, SR costs less.'},{pick:'100GBASE-DR',over:'100GBASE-LR4',why:'for 300 m of single-mode: DR covers 500 m, so paying for 10 km adds nothing.'},{pick:'100G CWDM4',over:'100GBASE-SR4',why:'when only one LC fiber pair is available: SR4 needs eight fibers.'},{pick:'400GBASE-DR4',over:'400GBASE-FR4',why:'when you may want to split the port into four 100G links. FR4 cannot be split, but needs only two fibers.'}],
  check:{q:'Two 100G switches, 300 m apart, single-mode with LC connectors. Best fit?',choices:['100GBASE-SR4','100GBASE-DR','100G ZR4'],answer:1,why:'DR covers 500 m on one LC pair. SR4 stops at 100 m and needs multimode. ZR4 is built for 80 km.'},src:['cisco100','cisco10']},
 {id:'match',title:'Both ends must match',minutes:3,idea:'Same standard, same speed, right brand coding. Shape can differ.',
  points:['Both ends need the same standard, or two that are designed to work together, such as 100G DR, FR and LR.','An SR module at one end and an LR module at the other gives no link.','BiDi modules come as pairs or matching types. Check both part numbers.','Many switches check who made the module. Cisco puts a port into err-disable when the module is not supported, unless you override it.','A 100G QSFP28 port can meet a 25G SFP28 port through a QSA28 adapter, or feed four of them through a breakout cable.'],
  check:{q:'The module clicks in, but the port goes err-disabled at once. What do you check first?',choices:['The length of the fiber','Whether the switch supports that module','The VLAN'],answer:1,why:'An unsupported module is refused as soon as it is read, before any cable matters.'},src:['arista400','ciscoLock','cisco25']},
 {id:'fec',title:'Fast lanes need error correction',minutes:3,idea:'From 25G per lane up, links expect a few bit errors and repair them with FEC. Both ends must use the same FEC.',
  points:['Up to 25G per lane, light is either on or off: one bit at a time (NRZ).','From 50G per lane, light uses four brightness levels: two bits at a time (PAM4). It is faster but easier to disturb.','FEC (forward error correction) adds spare bits so the receiver can repair errors.','25GBASE-SR needs RS-FEC to reach its full distance.','If one end has FEC on and the other has it off, the link stays down even with good light.'],
  check:{q:'Light levels are good at both ends of a 100G link, but it stays down. What is worth checking next?',choices:['The FEC setting on both ends','The hostname','The spanning-tree priority'],answer:0,why:'Good light with no link often means the two ends disagree on FEC or speed.'},src:['cisco25','cisco400']},
 {id:'light',title:'Light levels and cleaning',minutes:4,idea:'Received light must be above the module’s limit, with some to spare. Most weak links are dirty links.',
  points:['Light is measured in dBm. The numbers are often negative, and closer to zero is brighter.','Losing 3 dB means losing half the light.','Budget = transmit power minus the lowest level the receiver can read. Fiber, connectors and splices all use some of it.','Read the levels on the switch with the DOM command, for example show interfaces transceiver.','No light at all: wrong polarity, broken fiber, or the far end is off. Weak light: dirt, a tight bend, or too many connectors.','A slow drop over weeks usually means a connector is getting dirty.'],
  table:lossTable,check:{q:'Receive power has dropped from -4 dBm to -7 dBm. How much light was lost?',choices:['About 3%','About half','Nothing: both are negative'],answer:1,why:'A 3 dB drop halves the light. Clean and inspect the connectors first.'},
  lab:{label:'Trace a fault in the light path',exercise:'ts-fiber-down'},src:['foaLoss','cisco10']},
 {id:'breakout',title:'Split one fast port into many',minutes:3,idea:'A breakout cable turns one 100G, 400G or 800G port into several slower ones.',
  points:['It works because fast ports are made of lanes. A 100G SR4 module has four 25G lanes; a 40G SR4 module has four 10G lanes.','Match the slow ports to the lanes: 100G SR4 feeds 25G ports, 40G SR4 feeds 10G ports.','The switch port must be put into breakout mode first.','DAC breakouts are for one or two racks. For distance, use a parallel module (SR4 or DR4) with an MPO-to-LC harness.','FR4 and LR4 cannot be split this way, because their lanes share one pair of fibers.'],
  table:breakoutTable,check:{q:'Which module can feed four separate 100G ports?',choices:['400GBASE-FR4','400GBASE-DR4','400ZR'],answer:1,why:'DR4 has four independent lanes on separate fibers, one per 100G port.'},src:['cisco400','arista400','cisco25']},
 {id:'long',title:'Long distance and shared fiber',minutes:3,idea:'When fiber is scarce or long, use colors of light instead of more strands.',
  points:['Single-mode BiDi modules send one color each way, so a link needs a single strand.','CWDM and DWDM give every link its own color, then combine them onto one fiber pair with a passive filter.','Coherent modules (400ZR, 800ZR) carry very high speeds between cities on a DWDM system.','PON is how homes get fiber: one provider port (OLT) shares a fiber with many homes through a splitter. PON modules never link with Ethernet modules.','Long-reach modules send strong light. On a short test cable, add an attenuator or the receiver can be overloaded.'],
  versus:[{pick:'CWDM or DWDM',over:'more fiber',why:'when laying new cable between buildings costs more than the filters and modules.'}],
  check:{q:'Why add an attenuator when testing an 80 km module on a 2 m cord?',choices:['To make the link faster','To stop too much light reaching the receiver','To change the color of the light'],answer:1,why:'The fiber would normally absorb most of that light. On a short cord it all arrives at once.'},src:['cisco10','cisco400']},
];

// ------------------------------------------------------------------------------------------------ progress
const KEY='atlas.optics.done';
export const loadOpticsDone=():string[]=>{try{const v=JSON.parse(localStorage.getItem(KEY)??'[]');return Array.isArray(v)?v.filter(x=>OPTICS_LESSONS.some(l=>l.id===x)):[];}catch{return [];}};
export const saveOpticsDone=(ids:string[])=>{try{localStorage.setItem(KEY,JSON.stringify(ids));}catch{/* private mode */}};

/** Open a given lesson (search, palette). Kept until the page reads it, and announced for a page that is already open. */
let wanted:string|undefined;
export function requestOpticsLesson(id?:string){wanted=id;if(typeof window!=='undefined')window.dispatchEvent(new Event('atlas:optics-lesson'));}
export function takeOpticsLesson():string|undefined{const id=OPTICS_LESSONS.some(l=>l.id===wanted)?wanted:undefined;wanted=undefined;return id;}

// ------------------------------------------------------------------------------------------------ devices by speed
export type SpeedDevice={key:string;kind:Kind;name:string;brand:string;ports:{type:string;count:number;speedG:number;rates:readonly number[];module:boolean}[];topG:number};
/** Speeds a module port runs: its own list for SFP cages, the cage speed for the wider ones (a slower module may fit too, if the switch supports it). */
export const runsAt=(d:SpeedDevice,g:number)=>d.ports.some(p=>p.module&&p.rates.includes(g));
let cached:SpeedDevice[]|undefined;
/** Every model in the library with its data ports counted by type, from the same port map the simulator uses. */
export function devicesBySpeed():SpeedDevice[]{
 if(cached)return cached;const out:SpeedDevice[]=[];
 const add=(d:Pick<Device,'kind'|'reference'|'modelKey'>,key:string,name:string,brand:string)=>{const by=new Map<string,SpeedDevice['ports'][number]>();
  for(const p of physicalPortPositions(d)){const c=p.connector;let g=0,mod=true;
   if(isCageClass(c))g=CAGE_RATE[c];else if(c==='QSFP')g=100;else if(c==='SFP'||c==='SFP+'||c==='SFP28'||c==='SFP56')g=c==='SFP56'?50:Math.max(...(p.opticalRates??[1]));else if(c==='RJ45'){g=p.rate??1;mod=false;}else continue;
   const k=`${c}|${g}`,r=by.get(k)??{type:c==='RJ45'?'RJ-45':c==='OSFP1600'?'OSFP (1.6T)':c,count:0,speedG:g,rates:!isCageClass(c)&&mod&&p.opticalRates?.length?p.opticalRates:[g],module:mod};r.count++;by.set(k,r);}
  const ps=[...by.values()].sort((a,b)=>b.speedG-a.speedG);if(ps.length)out.push({key,kind:d.kind,name,brand,ports:ps,topG:ps[0].speedG});};
 for(const [kind,list] of Object.entries(applianceModels) as [Kind,{key:string;brand:string;model:string}[]][]){if(kind==='patch')continue;for(const m of list)if(m.key!=='polatis-7000n')/* all-optical: no speed of its own, no modules */add({kind,modelKey:m.key} as never,m.key,m.model,m.brand);}
 for(const [id,r] of Object.entries(references))add({kind:'switch',reference:id} as never,id,r.model,r.brand);
 return cached=out;
}
export const LINK_SPEEDS=[1,10,25,40,100,200,400,800] as const;
