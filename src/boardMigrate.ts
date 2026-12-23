/* Layout migrations that run on the raw JSON of a saved board, before board.ts validates it.
   Validation refuses the WHOLE layout for one bad port or rack unit, so a datasheet correction that removes or retypes a
   port, or makes a chassis taller, must move old saves across first, or a learner's board opens blank.
   Each step looks for evidence of the old faceplate and leaves a board saved with the corrected one exactly as it was. */
import {isQsfpOptic,QSFP_OPTICS} from './optics.ts';

type Obj=Record<string,any>;
type End={device:string;port:string};
export type Resolve={connector:(device:Obj,port:string)=>string|undefined;units:(device:Obj)=>number;/** activity items whose checks name ports of this board */checks?:unknown};
const isObj=(v:unknown):v is Obj=>!!v&&typeof v==='object'&&!Array.isArray(v);
/** Breakouts whose legs are SFP-class (the others end in QSFP legs). */
const SFP_LEGS=new Set(['qsfp28-4x25g-dac','mpo12-lc-harness-om4','mpo12-lc-harness-os2']);
const isQsfpCage=(c?:string)=>/^(QSFP|OSFP)/.test(c??'');

/** Stamped into every save (serializeBoard). 1 = Dec 23, 2026: SUP-2 4 + 4, 720XP-48TXH with its SFP28 uplinks, 7808R3 at 16U.
    2 = same day: ASR 9902 with its real 48 ports and numbering.
    Raise it with the next port-count, port-order, connector or height correction, and gate that step on the old number. */
export const LAYOUT_REV=2;

/** Every real save without a stamp was made on the old faceplates (or, for the two day-6 models, in the few hours v36 was live),
    so it is moved without guessing; a step only holds back when the board already holds a part the old faceplate could not take. */
export function migrateLayout(j:Obj,r:Resolve):void{
 const rev=Number(j.layoutRev)||0;
 if(!Array.isArray(j.devices)||!Array.isArray(j.cables)||!Array.isArray(j.racks)||rev>=LAYOUT_REV)return;
 const of=(k:string)=>j.devices.filter((d:unknown)=>isObj(d)&&d.modelKey===k) as Obj[];
 if(rev<1){
  for(const d of of('c9407r'))sup2(j,d,r); // first: a breakout's other end is then on its real cage type
  for(const d of of('arista-720xp-48txh'))txhUplinks(j,d,r);
  for(const d of of('arista-7808r3'))tallerChassis(j,d,r);
 }
 if(rev<2)for(const d of of('asr9902'))asr9902Ports(j,d,r);
 j.layoutRev=LAYOUT_REV;
}
/** An activity carries an initial and an answer board, and checks that name ports: the checks describe the answer, so they move with it. */
export function migrateActivity(a:unknown,r:Resolve):void{
 if(!isObj(a))return;const lead=isObj(a.answer)?a.answer:a.initial;
 for(const b of [a.initial,a.answer])if(isObj(b))migrateLayout(b,b===lead?{...r,checks:a.items}:r);
}
/** Swapping a line card keeps the old card's optics and port settings on the device. On a smaller card those ports do not
    exist, and one of them would make the whole save unreadable: they go when the board is opened. Modular chassis only. */
export function dropStrayModuleSettings(j:Obj,portsOf:(device:Obj)=>readonly string[]|undefined):void{
 if(!Array.isArray(j.devices))return;
 for(const d of j.devices){if(!isObj(d))continue;const list=portsOf(d);if(!list)continue;const has=new Set(list);
  if(Array.isArray(d.disabled))d.disabled=d.disabled.filter((p:unknown)=>has.has(p as string));
  for(const k of ['optics','opticPn','portProfiles'])if(isObj(d[k]))d[k]=Object.fromEntries(Object.entries(d[k]).filter(([p])=>has.has(p)));
 }
}

const endsAt=(j:Obj,d:Obj,slot:string)=>j.cables.flatMap((c:Obj)=>isObj(c)?[[c,c.a,c.b],[c,c.b,c.a]].filter(([,e])=>isObj(e)&&e.device===d.id&&e.port===slot):[]) as [Obj,End,End][];
const opticAt=(d:Obj,slot:string)=>{const o=d.optics?.[slot];return typeof o==='string'&&o!=='empty'?o:'';};
const configured=(d:Obj,slot:string)=>!!opticAt(d,slot)||!!d.portProfiles?.[slot]||!!d.net?.ifaces?.[slot];
/** The class of what is plugged into this port, when that is certain. 'DAC' as an optic proves nothing (a QSFP28 breakout head
    stores it too): the cable type decides, and a breakout only counts when its far end is a cage this file does not change. */
function partIn(j:Obj,d:Obj,slot:string,r:Resolve):'sfp'|'qsfp'|undefined{
 const o=opticAt(d,slot);if(o&&o!=='DAC')return isQsfpOptic(o as never)||/^QSA/.test(o)?'qsfp':'sfp'; // a QSA adapter sits in a QSFP cage
 for(const [c,,far] of endsAt(j,d,slot)){const t=String(c.type??'');
  if(t==='sfp28-dac')return 'sfp';
  if(SFP_LEGS.has(t)){const peer=j.devices.find((x:Obj)=>x?.id===far?.device);if(!peer||peer.modelKey==='arista-720xp-48txh'||(d.modelKey==='c9407r'&&peer.modelKey==='c9407r'))return undefined;
   return isQsfpCage(r.connector(peer,far.port))?'sfp':'qsfp';} // the head sits at the QSFP end
  if(/^(qsfp|mpo)/.test(t))return 'qsfp';
 }
 return undefined;
}
/** Renames slots everywhere the board stores them; a slot mapped to null no longer exists, so its settings go. `names` maps the
    CLI names those ports had to the ones they have now: NAT, routes and SD-WAN settings refer to interfaces by name. */
function movePorts(j:Obj,d:Obj,r:Resolve,to:Map<string,string|null>,names:Map<string,string>=new Map()):void{
 const rename=(v:any):any=>{
  if(typeof v==='string')return to.get(v)??names.get(v)??v;
  if(Array.isArray(v))return v.filter(x=>!(typeof x==='string'&&to.get(x)===null)).map(rename);
  if(!isObj(v))return v;
  return Object.fromEntries(Object.entries(v).filter(([k])=>to.get(k)!==null).map(([k,x])=>[to.get(k)??names.get(k)??k,rename(x)]));
 };
 const device=(x:Obj)=>{for(const k of ['disabled','portProfiles','optics','opticPn','net','hw'])if(x[k]!==undefined)x[k]=rename(x[k]);};
 const refs=(v:any):void=>{if(Array.isArray(v)){v.forEach(refs);return;}if(!isObj(v))return;if(v.device===d.id&&typeof v.port==='string'&&to.get(v.port))v.port=to.get(v.port);Object.values(v).forEach(refs);};
 device(d);refs(j.cables);refs(j.goals);
 if(Array.isArray(r.checks))for(const it of r.checks){const c=it?.check;if(!isObj(c))continue;refs(c);if(c.device===d.id&&typeof c.path==='string')c.path=c.path.split('.').map((s:string)=>to.get(s)??s).join('.');}
 for(const s of faultCopies(j,d))device(s);
 if(Array.isArray(j.netFaults))for(const f of j.netFaults){refs(f?.target);refs(f?.snap?.cables);}
}
/** The copies of a device kept inside injected faults: clearing the fault puts them back on the board, so they change with it. */
const faultCopies=(j:Obj,d:Obj):Obj[]=>(Array.isArray(j.netFaults)?j.netFaults:[]).map((f:Obj)=>f?.snap?.devices?.[d.id]).filter(isObj);
/** Says on the map what a migration had to change (never silently drop or move the learner's work). */
function note(j:Obj,d:Obj,id:string,text:string):void{
 const n={id:`${id}-${d.id}`.slice(0,80),x:Number(d.x)||0,y:(Number(d.y)||0)-40,text,view:'network'};
 j.notes=[n,...(Array.isArray(j.notes)?j.notes:[]).filter((x:Obj)=>x?.id!==n.id)]; // first: only the first 200 notes are kept
}

/** C9400X-SUP-2: drawn as 8 × SFP28 + 2 × QSFP28 until the Cisco install note corrected it (Dec 23, 2026) to 4 × SFP28
    (ports 1–4) + 4 × QSFP28 (ports 5–8). Old 100G slots …09/…10 become …05/…06; anything on the old 25G ports 5–8 moves to
    a free port 1–4, and what does not fit in four 25G ports is unplugged. */
function sup2(j:Obj,d:Obj,r:Resolve):void{
 if(!Array.isArray(d.hw?.modules))return;
 for(const m of [...d.hw.modules]){
  if(!isObj(m)||m.model!=='C9400X-SUP-2'||(m.slot!=='SUP3'&&m.slot!=='SUP4'))continue;
  const S=(p:number)=>`Fo1${m.slot.slice(3)}${String(p).padStart(2,'0')}`,used=(s:string)=>endsAt(j,d,s).length>0||configured(d,s);
  const gone=[9,10].map(S).some(s=>used(s)||d.disabled?.includes?.(s)||d.optics?.[s]!==undefined);
  const parts=[5,6,7,8].map(p=>partIn(j,d,S(p),r));
  if(!gone&&parts.includes('qsfp')&&!parts.includes('sfp'))continue; // 100G parts only on 5–8 and nothing on 9/10: already the corrected card
  const shut=(s:string)=>!!d.disabled?.includes?.(s),live=(s:string)=>endsAt(j,d,s).length>0&&!shut(s);
  const to=new Map<string,string|null>([[S(9),S(5)],[S(10),S(6)]]),free=[1,2,3,4].map(S).filter(s=>!used(s)).sort((x,y)=>Number(shut(x))-Number(shut(y)));
  const old=[5,6,7,8].map(S).sort((x,y)=>Number(endsAt(j,d,y).length>0)-Number(endsAt(j,d,x).length>0)),open:string[]=[]; // cabled ports get the free cages first
  for(const s of old){const t=used(s)?free.shift()??null:null;to.set(s,t);if(t&&live(s))open.push(t);}
  const lost=new Set(old.filter(s=>to.get(s)===null).flatMap(s=>endsAt(j,d,s).map(([c])=>c))),cleared=old.filter(s=>to.get(s)===null&&used(s)&&!endsAt(j,d,s).length).length;
  const moved=[...to].filter(([s,t])=>t&&used(s)).length;
  if(lost.size)j.cables=j.cables.filter((c:Obj)=>!lost.has(c));
  if(Array.isArray(d.disabled))d.disabled=d.disabled.filter((s:string)=>!open.includes(s)); // a live link must not land on a port that was shut while empty
  if(moved||lost.size||cleared)note(j,d,`sup2-${m.slot}`,`${d.name} ${m.slot}: a C9400X-SUP-2 has four 25G uplinks (ports 1–4) and four 40/100G uplinks (ports 5–8), so this board was updated.${moved?` ${moved} port${moved>1?'s':''} renumbered.`:''}${lost.size?` ${lost.size} cable${lost.size>1?'s':''} unplugged: no 25G port left.`:''}${cleared?` Settings on ${cleared} unused port${cleared>1?'s':''} removed.`:''}`);
  const bay=m.slot.slice(3),names=new Map([1,2].map(p=>[`HundredGigE${bay}/0/${p}`,`HundredGigE${bay}/0/${p+4}`]));
  for(const p of [5,6,7,8]){const t=to.get(S(p));if(t)names.set(`TwentyFiveGigE${bay}/0/${p}`,`TwentyFiveGigE${bay}/0/${Number(t.slice(-2))}`);}
  movePorts(j,d,r,to,names);
 }
}
/** CCS-720XP-48TXH: gained its 4 × SFP28 uplinks (Ethernet49–52) on Dec 23, 2026, so the two 100G ports moved from slots
    Fo1/Fo2 to Fo5/Fo6 (Ethernet53–54). */
function txhUplinks(j:Obj,d:Obj,r:Resolve):void{
 const old=['Fo1','Fo2'],used=(s:string)=>endsAt(j,d,s).length>0||configured(d,s),on36=['Fo3','Fo4','Fo5','Fo6'].some(s=>used(s)||d.disabled?.includes?.(s));
 const move=(s:string)=>{const p=partIn(j,d,s,r);return p==='qsfp'||(!p&&!on36);}; // a 25G part, or settings on a board edited with the new uplinks, belongs where it is
 // the board may have been re-cabled on the new ports already: never move onto one that is in use
 const free=['Fo5','Fo6'].filter(s=>!used(s)),to=new Map<string,string|null>();
 for(const s of old.filter(s=>used(s)&&move(s))){const want=s==='Fo1'?'Fo5':'Fo6',t=free.includes(want)?want:free[0];if(!t)continue;free.splice(free.indexOf(t),1);to.set(s,t);}
 for(const s of old)if(!on36&&!to.has(s)&&!used(s)&&d.disabled?.includes?.(s)&&free.length)to.set(s,free.shift()!);
 if(!to.size)return;
 if(Array.isArray(d.disabled)){const open=[...to].filter(([s])=>!d.disabled.includes(s)).map(([,t])=>t);d.disabled=d.disabled.filter((s:string)=>!open.includes(s));}
 const eth=(s:string)=>`Ethernet${48+Number(s.slice(2))}/1`,links=[...to].filter(([s])=>endsAt(j,d,s).length>0),stuck=old.filter(s=>!to.has(s)&&used(s)&&move(s));
 const text=`${d.name}: a 720XP-48TXH has four 25G uplinks (Ethernet49–52) before its two 100G ports (Ethernet53–54).${links.length?` ${links.length} 100G link${links.length>1?'s':''} moved to ${links.map(([,t])=>`Ethernet${48+Number(t!.slice(2))}`).join(' and ')}.`:' Its 100G port settings moved there.'}${stuck.length?` ${stuck.map(s=>`Ethernet${48+Number(s.slice(2))}`).join(' and ')} could not move: both 100G ports are in use.`:''}`;
 movePorts(j,d,r,to,new Map([...to].map(([s,t])=>[eth(s),eth(t!)])));
 note(j,d,'txh',text);
}
/** 7808R3: 13RU until the datasheet corrected it to 16RU (Dec 23, 2026). When 16 units no longer fit where it was racked,
    use another gap in the same rack, else stand it on the floor with its cables on. */
function tallerChassis(j:Obj,d:Obj,r:Resolve):void{
 const rack=d.rack&&j.racks.find((x:Obj)=>x?.id===d.rack);if(!rack||!(rack.units>=6&&rack.units<=48))return;
 const h=r.units(d),others=j.devices.filter((x:Obj)=>isObj(x)&&x!==d&&x.rack===d.rack).map((x:Obj)=>[x.unit,x.unit+r.units(x)]).filter(([a,b]:number[])=>b>a);
 const fits=(u:number)=>u>=1&&u+h-1<=rack.units&&others.every(([a,b]:number[])=>u>=b||a>=u+h);
 if(fits(d.unit))return;
 const was=d.unit;let u=0;for(let x=1;x+h-1<=rack.units;x++)if(fits(x)&&(!u||Math.abs(x-was)<Math.abs(u-was)))u=x;
 for(const x of [d,...faultCopies(j,d)])if(u)x.unit=u;else{x.rack='';x.unit=1;}
 note(j,d,'taller',`${d.name}: a 7808R3 is 16U tall, not 13U, so it no longer fits at U${was} in ${rack.name}. ${u?`Moved to U${u}.`:'It was taken out of the rack; its cables are still connected.'}`);
}
/** ASR 9902: drawn with 16 SFP+, 4 QSFP28 and 2 × 400G until its data sheet corrected it (Dec 23, 2026) to 48 ports. The slot ids of the
    old ports still hold the same kind of cage, so cables stay put; only the interface names change, and the two QSFP-DD cages stop at 100G. */
function asr9902Ports(j:Obj,d:Obj,r:Resolve):void{
 const names=new Map<string,string>(Array.from({length:16},(_,i)=>[`TenGigE0/0/0/${i}`,`TenGigE0/0/0/${i+12}`]));
 [[16,8],[17,9],[18,10],[19,36]].forEach(([a,b])=>names.set(`HundredGigE0/0/0/${a}`,`HundredGigE0/0/0/${b}`));
 [[20,11],[21,39]].forEach(([a,b])=>names.set(`FourHundredGigE0/0/0/${a}`,`HundredGigE0/0/0/${b}`));
 const lost=new Set<Obj>();
 for(const s of ['Fo21','Fo22']){const o=opticAt(d,s),fast=!!o&&isQsfpOptic(o as never)&&QSFP_OPTICS[o as keyof typeof QSFP_OPTICS].rate>100;
  for(const x of [d,...faultCopies(j,d)])if(fast&&isObj(x.optics)){delete x.optics[s];if(isObj(x.opticPn))delete x.opticPn[s];}
  for(const [c] of endsAt(j,d,s))if(fast||/^(qsfpdd|osfp|qsfp56|qsfp112)/.test(String(c.type??'')))lost.add(c);}
 if(lost.size)j.cables=j.cables.filter((c:Obj)=>!lost.has(c));
 const touched=lost.size>0||Object.keys(d.net?.ifaces??{}).length>0||j.cables.some((c:Obj)=>c?.a?.device===d.id||c?.b?.device===d.id);
 movePorts(j,d,r,new Map(),names);
 if(touched)note(j,d,'asr9902',`${d.name}: the ASR 9902 now has its real 48 ports, so interface numbers changed (the first 10G port is TenGigE0/0/0/12).${lost.size?` ${lost.size} cable${lost.size>1?'s':''} unplugged: its QSFP-DD ports run at 100G, not 400G.`:' Your cables and settings are unchanged.'}`);
}
