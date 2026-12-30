/* Layout migrations that run on the raw JSON of a saved board, before board.ts validates it.
   Validation refuses the WHOLE layout for one bad port or rack unit, so a datasheet correction that removes or retypes a
   port, or makes a chassis taller, must move old saves across first, or a learner's board opens blank.
   Each step looks for evidence of the old faceplate and leaves a board saved with the corrected one exactly as it was. */
import {isQsfpOptic,QSFP_OPTICS} from './optics.ts';

type Obj=Record<string,any>;
type End={device:string;port:string};
export type Resolve={connector:(device:Obj,port:string)=>string|undefined;units:(device:Obj)=>number;/** the split this breakout cable needs on its fast port */split?:(j:Obj,cable:Obj)=>{device:string;port:string;legs:number;speed:string}|undefined;/** every cabled port whose use is known: `want` is the split it needs, none when its cable takes the whole port */uses?:(j:Obj)=>{device:string;port:string;want?:{legs:number;speed:string};cassette?:boolean}[];/** activity items whose checks name ports of this board */checks?:unknown};
const isObj=(v:unknown):v is Obj=>!!v&&typeof v==='object'&&!Array.isArray(v);
/** Breakouts whose legs are SFP-class (the others end in QSFP legs). */
const SFP_LEGS=new Set(['qsfp28-4x25g-dac','mpo12-lc-harness-om4','mpo12-lc-harness-os2']);
const isQsfpCage=(c?:string)=>/^(QSFP|OSFP)/.test(c??'');

/** Stamped into every save (serializeBoard). 1 = Dec 23, 2026: SUP-2 4 + 4, 720XP-48TXH with its SFP28 uplinks, 7808R3 at 16U.
    2 = same day: ASR 9902 with its real 48 ports and numbering.
    3 = Dec 24, 2026: SRX1500 with its real 12 × RJ-45 + 4 × SFP + 4 × SFP+ ports.
    4 = Dec 25, 2026: a breakout cable needs breakout mode on its fast port, as on real switches; Minipack with its real 8 fan trays.
    5 = Dec 25, 2026: breakout mode must match the cable: off for a cable that needs the whole port, on behind a breakout cassette.
    6 = Dec 26, 2026: GB300 compute tray gained Cu2 (OS management) and Cu3 (BlueField-3 DPU OOB) beside the BMC port.
    7 = Dec 27, 2026: BIG-IP r2800 corrected to 4 × RJ45 + 4 × SFP28 (was 8 × SFP28 + 2 × QSFP28); SNS-3615 lost the
    two SFP+ cages it never had (its 10G is BASE-T on LAN1–2).
    8 = Dec 30, 2026: Ciena 8112 corrected to its real 36 × SFP28 + 4 × QSFP-DD (was 32 × SFP28 + 4 × QSFP28).
    Raise it with the next port-count, port-order, connector or height correction, and gate that step on the old number. */
export const LAYOUT_REV=8;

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
 if(rev<2){
  for(const d of of('asr9902')){asr9902Ports(j,d,r);moreFans(j,d,2,3);}
  for(const d of of('c9500-32c'))moreFans(j,d,4,5);
  for(const d of of('c9800-40'))fixedFans(j,d,4);
  for(const d of j.devices)if(isObj(d)&&d.kind==='firewall'&&!d.reference&&(d.modelKey??'fpr-1140')==='fpr-1140')fixedFans(j,d,2); // the default firewall is an 1140
 }
 if(rev<3){
  for(const d of of('srx1500')){srx1500Ports(j,d,r);moreFans(j,d,3,4);}
 }
 if(rev<4){
  for(const d of of('minipack'))moreFans(j,d,4,8);
  breakoutModes(j,r);
 }
 if(rev<5)matchModes(j,r);
 if(rev<6)gb300TrayMgmt(j);
 if(rev<7)for(const d of j.devices){if(!isObj(d))continue;if(d.modelKey==='f5-r2800'||d.modelKey==='cisco-sns-3615')day10Ports(j,d,r);}
 if(rev<8)for(const d of of('ciena-8112'))c8112Ports(j,d,r);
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
  for(const k of ['optics','opticPn','autoOptics','portProfiles'])if(isObj(d[k]))d[k]=Object.fromEntries(Object.entries(d[k]).filter(([p])=>has.has(p)));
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
/** The fields where a vendor CLI keeps an interface as it was typed (found by running every such command). Only these are renamed by
    name: an access list or a VLAN may be called ET49 too, and that is the learner's own word. */
const IFACE_FIELD=new Set(['iface','viaIf','ifs','updateSource','peerLink','src','source','extIface','passive','matchInterface','setIface','dest','ftpSource','tftpSource','routerId','transport']);
/** Words the learner chose: these fields are left exactly as they are, and so are the keys of these maps. */
const OWN_WORDS=new Set(['description','comment','remark','banner','label','text','name','hostname','domain','acl','routeMap','vrf','pool']);
const OWN_KEYS=new Set(['vlans','acls','ipv6Acls','vrfs','routeMaps','prefixLists','classMaps','policyMaps','records','exporters','monitors','ripng','login']);
/** Renames slots everywhere the board stores them; a slot mapped to null no longer exists, so its settings go. `names` maps the
    CLI names those ports had to the ones they have now, also in short, lower-case and subinterface form (te0/0/0/3, FH0/0/0/20). */
function movePorts(j:Obj,d:Obj,r:Resolve,to:Map<string,string|null>,names:Map<string,string>=new Map()):boolean{
 const parts=(n:string)=>n.match(/^([A-Za-z]+)(.*)$/)!.slice(1),alias=[...names].map(([o,n])=>({was:parts(o),now:parts(n)}));
 const short=(full:string,typed:string)=>full.toLowerCase().startsWith(typed.toLowerCase())||(full==='FourHundredGigE'&&/^fh$/i.test(typed));
 const named=(v:string)=>{const m=v.match(/^([A-Za-z]{2,})( ?)(\d+(?:\/\d+)*)(\.\d+)?$/),hit=m&&alias.filter(a=>a.was[1]===m[3]&&short(a.was[0],m[1]));
  return m&&hit&&hit.length===1?`${hit[0].now[0]===hit[0].was[0]?m[1]:hit[0].now[0]}${m[2]}${hit[0].now[1]}${m[4]??''}`:undefined;};
 const slot=(v:string)=>{const m=v.match(/^([A-Za-z]+\d+)(\.\d+)?$/),t=m?to.get(m[1]):undefined;return t?t+(m![2]??''):t;}; // undefined: not one of these ports
 const inText=(s:string)=>s.replace(/\b[A-Za-z]{2,} ?\d+(?:\/\d+)+(?:\.\d+)?/g,w=>named(w)??w); // needs a slash: "ET49" in running text may be a name
 /** Config lines, except the ones a person wrote. */
 const config=(s:string)=>s.split('\n').map(l=>/^\s*(description|remark|banner|name)\b/i.test(l)?l:inText(l)).join('\n');
 const rename=(v:any,field:string):any=>{
  if(typeof v==='string')return OWN_WORDS.has(field)?v:field==='startup'?config(v):slot(v)??(IFACE_FIELD.has(field)?named(v):undefined)??v;
  if(Array.isArray(v))return v.filter(x=>OWN_WORDS.has(field)||!(typeof x==='string'&&slot(x)===null)).map(x=>rename(x,field));
  if(!isObj(v))return v;
  if(OWN_KEYS.has(field))return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,typeof x==='string'?x:rename(x,'')]));
  return Object.fromEntries(Object.entries(v).filter(([k])=>slot(k)!==null).map(([k,x])=>[slot(k)??k,rename(x,slot(k)?'':k)]));
 };
 const device=(x:Obj)=>{for(const k of ['disabled','portProfiles','optics','opticPn','autoOptics','net','hw'])if(x[k]!==undefined)x[k]=rename(x[k],k);};
 const refs=(v:any):void=>{if(Array.isArray(v)){v.forEach(refs);return;}if(!isObj(v))return;if(v.device===d.id&&typeof v.port==='string'&&to.get(v.port))v.port=to.get(v.port);Object.values(v).forEach(refs);};
 const before=JSON.stringify(d.net??null);
 device(d);refs(j.cables);refs(j.goals);refs(j.handLinks); // links the learner is still connecting by hand wait on the board too
 if(Array.isArray(r.checks))for(const it of r.checks){const c=it?.check;if(!isObj(c))continue;refs(c);
  // a link's label names both ends, "A port ↔ B port": only this device's half is its own
  if(c.kind==='link'){if(typeof it.label==='string'){const h=it.label.split(' ↔ ');[c.a,c.b].forEach((e,i)=>{if(e?.device===d.id&&h[i])h[i]=inText(h[i]);});it.label=h.join(' ↔ ');}continue;}
  if(c.device!==d.id)continue;
  let doubt=false;
  if(typeof c.line==='string'){const was=c.regex?c.line.replace(/\\\//g,'/'):c.line; // in a pattern, \/ is just /
   c.line=config(was);doubt=!!c.regex&&c.line===was&&names.size>0&&alias.some(a=>new RegExp(`\\b${a.was[0].slice(0,2)}|\\bfh`,'i').test(was));}
  const keys=typeof c.path==='string'?c.path.split('.') as string[]:[],last=keys.at(-1)??'';
  if(keys.length)c.path=keys.map((s,i)=>OWN_KEYS.has(keys[i-1])?s:slot(s)??s).join('.');
  if(c.expect!==undefined)c.expect=rename(c.expect,OWN_KEYS.has(keys.at(-2)??'')?'name':/^\d+$/.test(last)?keys.at(-2)??'':last);
  // "P: TenGigE0/0/0/12 description to TenGigE…": the first name is the port the task is about, what follows may be the learner's text
  if(typeof it.label==='string')it.label=OWN_WORDS.has(last)?it.label.replace(/\b[A-Za-z]{2,} ?\d+(?:\/\d+)+(?:\.\d+)?/,(w:string)=>named(w)??w):inText(it.label);
  if(doubt&&typeof it.label==='string')it.label+=' (port numbers changed: this pattern may still ask for an old one)';
 }
 for(const s of faultCopies(j,d))device(s);
 if(Array.isArray(j.netFaults))for(const f of j.netFaults){refs(f?.target);refs(f?.snap?.cables);}
 return JSON.stringify(d.net??null)!==before;
}
/** The copies of a device kept inside injected faults: clearing the fault puts them back on the board, so they change with it. */
const faultCopies=(j:Obj,d:Obj):Obj[]=>(Array.isArray(j.netFaults)?j.netFaults:[]).map((f:Obj)=>f?.snap?.devices?.[d.id]).filter(isObj);
/** The lab used to bring breakout legs up on a port that was never set to breakout mode. Now it asks for the mode, as real switches do,
    so the ports old boards already split get it, and their links stay up. */
function breakoutModes(j:Obj,r:Resolve):void{
 const waiting=(Array.isArray(j.handLinks)?j.handLinks:[]).flatMap((h:Obj)=>Array.isArray(h?.cables)?h.cables:[]),told=new Set<Obj>(),slower=new Set<Obj>();
 /* a 100G SR4 used to link with 10G ports; its lanes run at 25G, so those splits get the 40G SR4, whose lanes run at 10G */
 for(const d of j.devices)if(isObj(d)&&isObj(d.optics))for(const [p,o] of Object.entries(d.optics)){if(o!=='SR4-BO')continue;
  const legs=[...j.cables,...waiting].filter((c:Obj)=>isObj(c)&&c.type==='mpo12-lc-harness-om4').flatMap((c:Obj)=>c.a?.device===d.id&&c.a.port===p?[c.b]:c.b?.device===d.id&&c.b.port===p?[c.a]:[]) as End[];
  const cages=legs.map(e=>{const x=j.devices.find((y:Obj)=>y?.id===e?.device);return x?r.connector(x,e.port):undefined;});if(!cages.includes('SFP+')||!cages.every(k=>k==='SFP+'||k==='SFP28'))continue; /* one 10G-only leg: the whole split runs at 10G, which an SFP28 port does too */
  for(const x of [d,...faultCopies(j,d)])if(x.optics?.[p]==='SR4-BO'){x.optics[p]='SR4-40';if(isObj(x.opticPn))delete x.opticPn[p];if(isObj(x.net?.breakout?.[p]))x.net.breakout[p].speed='10g';}
  for(const h of Array.isArray(j.handLinks)?j.handLinks:[])for(const m of Array.isArray(h?.modules)?h.modules:[])if(m?.end?.device===d.id&&m.end.port===p){m.module='SR4-40';delete m.pn;}
  slower.add(d);}
 for(const c of [...j.cables,...waiting]){const s=isObj(c)?r.split?.(j,c):undefined,d=s&&j.devices.find((x:Obj)=>x?.id===s.device);if(!s||!d)continue;
  for(const x of [d,...faultCopies(j,d)]){const net=isObj(x.net)?x.net:x.net=({});if(!isObj(net.breakout))net.breakout={};if(net.breakout[s.port])continue;net.breakout[s.port]={legs:s.legs,speed:s.speed};if(x===d)told.add(d);}}
 for(const d of told)note(j,d,'breakout',`${d.name}: a breakout cable now needs breakout mode on its fast port, as on a real switch. It was set for you, so links that were up stay up.${slower.has(d)?' Ports split toward a 10G port now hold a 40G SR4 module, so every leg of that split runs at 10G.':''}`);
 for(const d of slower)if(!told.has(d))note(j,d,'breakout',`${d.name}: ports split toward a 10G port now hold a 40G SR4 module, so every leg of that split runs at 10G. Links that were up stay up.`);
}
/** Until now a normal cable linked in a port that was still split, and lanes behind a breakout cassette came up without the split. Both
    need the right mode now, so ports old boards already use this way get it, and their links stay up. A split port with nothing in it stays as it is. */
function matchModes(j:Obj,r:Resolve):void{
 for(const u of r.uses?.(j)??[]){const d=j.devices.find((x:Obj)=>x?.id===u.device);if(!d||u.want&&!u.cassette)continue;let told=false; /* a breakout cable whose mode is wrong was already down: that is for the learner to find */
  for(const x of [d,...faultCopies(j,d)]){const bo=isObj(x.net?.breakout)?x.net.breakout:undefined,set=isObj(bo?.[u.port])&&Number(bo[u.port].legs)>1?bo[u.port]:undefined;
   if(u.want){if(set&&set.legs===u.want.legs&&String(set.speed).toLowerCase()===u.want.speed)continue;const net=isObj(x.net)?x.net:x.net=({});net.breakout={...bo,[u.port]:{...u.want}};}
   else{if(!bo?.[u.port])continue;delete bo[u.port];if(!Object.keys(bo).length)delete x.net.breakout;
    if(/7368|arista|^dcs-/i.test(`${x.modelKey??''}${x.reference??''}`)){/* EOS keeps a split port's settings on lane 1 */const lane=`${u.port}/1`,mv=(o:unknown)=>{if(isObj(o)&&o[lane]!==undefined){o[u.port]=isObj(o[lane])?{...o[lane],...(isObj(o[u.port])?o[u.port]:{})}:o[u.port]??o[lane];delete o[lane];}};mv(x.net.ifaces);mv(x.portProfiles);}}
   if(x===d)told=true;}
  if(told)note(j,d,`mode-${u.port}`.replace('/','-'),u.want?`${d.name}: the breakout cassette behind this device splits one of its ports into ${u.want.legs} lanes, and the port now needs breakout mode for that. It was set for you, so links that were up stay up.`:`${d.name}: a port was still in breakout mode with a normal cable in it. A real switch would keep that link down, so breakout mode was turned off for you and the link stays up.`);}
}
/** Day-9 (Dec 26, 2026): the GB300 compute tray gained Cu2 (OS management) and Cu3 (BlueField-3 DPU OOB)
    beside the BMC port (Lenovo GB300-NVL72 tech specs). Added ports need no move: no rev-5 board can reference
    slots that did not exist, and every existing slot kept its name and faceplate order, so cables, settings,
    injected faults, activities and handLinks come across untouched — the step only drops a stray Cu2/Cu3 entry
    (defensive: none can exist) and the rev gate above stamps the board. */
function gb300TrayMgmt(j:Obj):void{
 for(const d of j.devices){if(!isObj(d)||d.modelKey!=='gb300-compute-tray')continue;
  for(const k of ['optics','opticPn','autoOptics','portProfiles'])if(isObj(d[k]))for(const p of ['Cu2','Cu3'])delete d[k][p];}
}
/** Day-10 (Dec 27, 2026): the BIG-IP r2800 was corrected to its real 4 × 10G/1G RJ45 (1.1–1.4) + 4 × 25/10/1G
    SFP28 (2.1–2.4), and the SNS-3615 lost the two SFP+ cages it never had (its 10G is BASE-T on LAN1–2). Cables on
    cages that still exist stay put; cables on removed cages are unplugged, and a note on the map says what changed.
    F5 interface numbers are plain digits (1.1, not Ethernet1/1), so no CLI-name rename applies: settings keyed by
    slot move with the slot, and the note tells the learner the new numbers. */
function day10Ports(j:Obj,d:Obj,r:Resolve):void{
 const f5=d.modelKey==='f5-r2800',gone=f5?['Fo5','Fo6','Fo7','Fo8','Fo9','Fo10']:['Fo1','Fo2'];
 const on=(s:string,e:unknown)=>isObj(e)&&e.device===d.id&&e.port===s;
 const used=(s:string)=>endsAt(j,d,s).length>0||configured(d,s)||d.disabled?.includes?.(s)||d.optics?.[s]!==undefined;
 // links the learner is still connecting by hand, and the frozen copies inside injected faults, also hold removed-cage
 // state: validation would drop them silently, so their presence alone must trigger the move and its note
 const waitingOn=(s:string)=>(Array.isArray(j.handLinks)?j.handLinks:[]).some(h=>isObj(h)&&[...(Array.isArray(h.cables)?h.cables as Obj[]:[]),...(Array.isArray(h.modules)?h.modules as Obj[]:[])].some(c=>[c?.a,c?.b,c?.end].some(e=>on(s,e))));
 // frozen fault snapshots keep cables as a record keyed by cable id (board.ts), not an array: read both forms
 const snapCables=(f:Obj):Obj[]=>{const c=isObj(f?.snap)?(f.snap as Obj).cables:undefined;return Array.isArray(c)?c.filter(isObj):isObj(c)?Object.values(c).filter(isObj):[];};
 const faultOn=(s:string)=>faultCopies(j,d).some(x=>configured(x,s)||x.disabled?.includes?.(s)||x.optics?.[s]!==undefined)
  ||(Array.isArray(j.netFaults)?j.netFaults:[]).some(f=>isObj(f?.snap)&&(snapCables(f).some(c=>[c.a,c.b].some(e=>on(s,e)))||Object.values((f.snap as Obj).devices??{}).some(c=>isObj(c)&&(configured(c,s)||c.disabled?.includes?.(s)||c.optics?.[s]!==undefined))));
 if(!gone.some(s=>used(s)||waitingOn(s)||faultOn(s)))return;
 const lost=new Set<Obj>();for(const s of gone)for(const [c] of endsAt(j,d,s))lost.add(c);
 if(lost.size)j.cables=j.cables.filter((c:Obj)=>!lost.has(c));
 // links the learner is still connecting by hand cannot land on a removed cage either
 let waiting=0;
 if(Array.isArray(j.handLinks))for(const h of j.handLinks){if(!isObj(h))continue;
  if(Array.isArray(h.cables)){const was=h.cables.length;h.cables=(h.cables as Obj[]).filter(c=>![c?.a,c?.b].some(e=>on(e?.port,e)));waiting+=was-h.cables.length;}
  if(Array.isArray(h.modules)){const was=h.modules.length;h.modules=(h.modules as Obj[]).filter(m=>!on(m?.end?.port,m?.end));waiting+=was-h.modules.length;}}
 // frozen fault copies come back onto the board when the fault clears, so their removed-cage cables go too (either form)
 let snapped=0;
 for(const f of (Array.isArray(j.netFaults)?j.netFaults:[]) as Obj[]){if(!isObj(f?.snap))continue;const c=(f.snap as Obj).cables;
  if(Array.isArray(c)){const was=c.length;f.snap.cables=(c as Obj[]).filter(x=>!isObj(x)||![x.a,x.b].some(e=>on(e?.port,e)));snapped+=was-(f.snap.cables as Obj[]).length;}
  else if(isObj(c)){const was=Object.keys(c).length,keep=Object.fromEntries(Object.entries(c).filter(([,x])=>!isObj(x)||![(x as Obj).a,(x as Obj).b].some(e=>on((e as Obj)?.port,e))));snapped+=was-Object.keys(keep).length;(f.snap as Obj).cables=keep;}}
 movePorts(j,d,r,new Map(gone.map(s=>[s,null] as [string,null])));
 // a task that asks for a cable these cages cannot take any more could never be passed
 if(Array.isArray(r.checks))for(const c of lost)for(const it of [...linkChecks(r,c),...pastPanels(j,d,c).flatMap(x=>linkChecks(r,x).filter(t=>t.check.up))])r.checks.splice(r.checks.indexOf(it),1);
 const n=lost.size;
 note(j,d,f5?'f5r2800':'sns3615',f5?`${d.name}: the BIG-IP r2800 has 4 × RJ45 (1.1–1.4) + 4 × SFP28 (2.1–2.4), not 8 × SFP28 + 2 × QSFP28. Cables on its four SFP28 cages stayed; the old 1.1–1.4 numbers now name the RJ45 ports, the SFP28 cages are 2.1–2.4.${n?` ${n} cable${n>1?'s':''} unplugged: those cages do not exist.`:''}${waiting?` ${waiting} half-connected link${waiting>1?'s':''} removed.`:''}${snapped?` ${snapped} cable${snapped>1?'s':''} inside an injected fault removed.`:''}`:`${d.name}: the SNS-3615 has no SFP+ cages (its 10G is BASE-T on LAN1–2), so its two 10G cages are gone.${n?` ${n} cable${n>1?'s':''} unplugged: a fibre optic cannot go in an RJ-45 port.`:''}${waiting?` ${waiting} half-connected link${waiting>1?'s':''} removed.`:''}${snapped?` ${snapped} cable${snapped>1?'s':''} inside an injected fault removed.`:''} Its six RJ-45, CIMC, console and settings are unchanged.`);
}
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
 movePorts(j,d,r,to,new Map([...to].flatMap(([s,t])=>[[eth(s),eth(t!)],[eth(s).slice(0,-2),eth(t!).slice(0,-2)]])));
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
/** The 100G optic that lights the same fibre as a 200/400G one. */
const TO_100G={'FR4-400':'FR1','FR4-200':'FR1','LR4-400':'LR4','DR4-400':'PSM4','DR4P-400':'PSM4','DR4-200':'PSM4','ZR-400':'ZR4','ZRP-400':'ZR4','SR4-400':'SR4','SR42-400':'SR4','SR4-200':'SR4'} as const;
/** What the router at the other end of a 400G link already changed on it, so both notes tell the same story. */
const SHARED=new WeakMap<Obj,{slower:number;lost:number}>();
const shared=(d:Obj)=>{let s=SHARED.get(d);if(!s)SHARED.set(d,s={slower:0,lost:0});return s;};
/** Fibre grades and jackets that take the same optic (OM5 for OM4, armoured for plain). */
const sameFibre=(type:string)=>type==='os2-armored-osp'?'os2-lc-lc':type.replace('om5','om4');
/** The cables this one continues into through patch panels (front port n pairs with its neighbour, as patchPartner does): they carry the same link. */
function pastPanels(j:Obj,d:Obj,c:Obj):Obj[]{
 const out:Obj[]=[];let at:Obj=c.a?.device===d.id?c.b:c.a,from=c;
 for(let i=0;i<20;i++){const p=j.devices.find((x:Obj)=>x?.id===at?.device),m=String(at?.port??'').match(/^(Cu|Fo)(\d+)$/);if(p?.kind!=='patch'||!m)break;
  const n=Number(m[2]),port=`${m[1]}${n%2?n+1:n-1}`,next=j.cables.find((x:Obj)=>x!==from&&!out.includes(x)&&[x?.a,x?.b].some(e=>e?.device===p.id&&e.port===port));if(!next)break;
  out.push(next);from=next;at=next.a.device===p.id&&next.a.port===port?next.b:next.a;}
 return out;
}
/** The activity items that ask for this cable. */
const linkChecks=(r:Resolve,c:Obj):Obj[]=>(Array.isArray(r.checks)?r.checks:[]).filter((it:Obj)=>it?.check?.kind==='link'&&[[c.a,c.b],[c.b,c.a]].some(([x,y])=>it.check.a?.device===x?.device&&it.check.a?.port===x?.port&&it.check.b?.device===y?.device&&it.check.b?.port===y?.port));
/** Ciena 8112: drawn with 32 × SFP28 + 4 × QSFP28 until its data sheet corrected it (Dec 30, 2026) to
    36 × 1/10/25G SFP28 + 4 × 100/200/400G QSFP-DD. The 32 SFP28 cages keep their slots; the four QSFP
    uplinks move from Fo33–36 to Fo37–40 behind the new cages. QSFP-DD takes the old QSFP28 optics, so
    cables and modules ride along; only the slot ids and the Ethernet33–36 interface names change. */
function c8112Ports(j:Obj,d:Obj,r:Resolve):void{
 const old=['Fo33','Fo34','Fo35','Fo36'],used=(s:string)=>endsAt(j,d,s).length>0||configured(d,s)||d.disabled?.includes?.(s)||d.optics?.[s]!==undefined;
 const waitingOn=(s:string)=>(Array.isArray(j.handLinks)?j.handLinks:[]).some(h=>isObj(h)&&[...(Array.isArray(h.cables)?h.cables as Obj[]:[]),...(Array.isArray(h.modules)?h.modules as Obj[]:[])].some(c=>[c?.a,c?.b,c?.end].some(e=>isObj(e)&&e.device===d.id&&e.port===s)));
 // frozen fault snapshots also hold old-slot state: their presence alone must trigger the move and its note
 const snapOn=(s:string)=>faultCopies(j,d).some(x=>configured(x,s))
  ||(Array.isArray(j.netFaults)?j.netFaults:[]).some(f=>isObj(f?.snap)&&((Array.isArray((f.snap as Obj).cables)?(f.snap as Obj).cables as Obj[]:isObj((f.snap as Obj).cables)?Object.values((f.snap as Obj).cables as Obj):[]) as Obj[]).some(c=>isObj(c)&&[c.a,c.b].some(e=>isObj(e)&&e.device===d.id&&e.port===s)));
 if(!old.some(s=>used(s)||waitingOn(s)||snapOn(s)))return;
 const to=new Map(old.map((s,i)=>[s,`Fo${37+i}`] as [string,string]));
 const names=new Map([33,34,35,36].map(n=>[`Ethernet${n}`,`Ethernet${n+4}`] as [string,string]));
 const renamed=movePorts(j,d,r,to,names);
 note(j,d,'c8112',`${d.name}: the Ciena 8112 now has its real 36 × SFP28 + 4 × QSFP-DD ports (was 32 + 4 × QSFP28), so its four QSFP uplinks moved from Fo33–36 to Fo37–40 as Ethernet37–40.${renamed?' Settings that name an interface were updated to match.':' Your cables are unchanged.'}`);
}
/** ASR 9902: drawn with 16 SFP+, 4 QSFP28 and 2 × 400G until its data sheet corrected it (Dec 23, 2026) to 48 ports. The slot ids of the
    old ports still hold the same kind of cage, so cables stay put; only the interface names change, and the two QSFP-DD cages stop at 100G. */
function asr9902Ports(j:Obj,d:Obj,r:Resolve):void{
 const names=new Map<string,string>(Array.from({length:16},(_,i)=>[`TenGigE0/0/0/${i}`,`TenGigE0/0/0/${i+12}`]));
 [[16,8],[17,9],[18,10],[19,36]].forEach(([a,b])=>names.set(`HundredGigE0/0/0/${a}`,`HundredGigE0/0/0/${b}`));
 [[20,11],[21,39]].forEach(([a,b])=>names.set(`FourHundredGigE0/0/0/${a}`,`HundredGigE0/0/0/${b}`));
 // Its QSFP-DD cages stop at 100G. A 400G link keeps its cable and gets the 100G optic for it, when the other end can take one too.
 const lost=new Set<Obj>(),mine=shared(d);let optics=0;const drop=(c:Obj,peer?:Obj)=>{lost.add(c);mine.lost++;if(peer&&peer!==d)shared(peer).lost++;};
 const seat=(x:Obj,s:string,o:string)=>{for(const y of [x,...faultCopies(j,x)]){(y.optics??={})[s]=o;if(isObj(y.opticPn))delete y.opticPn[s];}};
 for(const s of ['Fo21','Fo22']){
  const o=opticAt(d,s),fast=!!o&&isQsfpOptic(o as never)&&QSFP_OPTICS[o as keyof typeof QSFP_OPTICS].rate>100,ends=endsAt(j,d,s);
  for(const [c,,far] of ends){const type=String(c.type??'');if(!fast&&!/^(qsfpdd|osfp|qsfp56|qsfp112)/.test(type))continue;
   const peer=j.devices.find((x:Obj)=>x?.id===far?.device),dac=/^(qsfpdd|qsfp56)-dac$/.test(type),as=dac?'DAC100':TO_100G[o as keyof typeof TO_100G],was={...c};
   if(!as||!peer||ends.length>1||!isQsfpCage(r.connector(peer,far.port))||!(dac||opticAt(peer,far.port)===o)||(!dac&&QSFP_OPTICS[as as keyof typeof QSFP_OPTICS].cable!==sameFibre(type))||Number(c.lengthM)>QSFP_OPTICS[as as keyof typeof QSFP_OPTICS].reachM){drop(c,peer);continue;}
   if(dac)for(const x of [c,...(Array.isArray(j.netFaults)?j.netFaults:[]).map((f:Obj)=>f?.snap?.cables?.[c.id])])if(isObj(x))x.type='qsfp28-dac'; // clearing a fault puts its copy back
   seat(d,s,as);seat(peer,far.port,as);mine.slower++;if(peer!==d)shared(peer).slower++;
   for(const it of linkChecks(r,was))if(it.check.cable){it.check.cable=c.type;if(typeof it.label==='string')it.label=it.label.replace(type,String(c.type));}
  }
  if(fast&&opticAt(d,s)===o){if(!ends.length)optics++;for(const x of [d,...faultCopies(j,d)])if(isObj(x.optics)){delete x.optics[s];if(isObj(x.opticPn))delete x.opticPn[s];}}
 }
 // a task that asks for a cable these ports cannot take any more could never be passed
 if(Array.isArray(r.checks))for(const c of lost)for(const it of [...linkChecks(r,c),...pastPanels(j,d,c).flatMap(x=>linkChecks(r,x).filter(it=>it.check.up))])r.checks.splice(r.checks.indexOf(it),1);
 if(lost.size)j.cables=j.cables.filter((c:Obj)=>!lost.has(c));
 // the old faceplate also had a USB console, which the real router does not
 const onUsb=(c:Obj)=>[c?.a,c?.b].some(e=>e?.device===d.id&&e.port==='Con2'),usb=Array.isArray(j.serviceCables)&&j.serviceCables.some(onUsb);
 if(usb)j.serviceCables=j.serviceCables.filter((c:Obj)=>!onUsb(c));
 const renamed=movePorts(j,d,r,new Map(),names),used=Object.keys(d.net?.ifaces??{}).length>0||j.cables.some((c:Obj)=>c?.a?.device===d.id||c?.b?.device===d.id);
 if(mine.lost||optics||mine.slower||usb||renamed||used)note(j,d,'asr9902',[`${d.name}: the ASR 9902 now has its real 48 ports, so interface numbers changed (the first 10G port is TenGigE0/0/0/12).`,
  mine.slower?`${mine.slower} 400G link${mine.slower>1?'s':''} now run${mine.slower>1?'':'s'} at 100G with 100G optics: that is the most its QSFP-DD ports do.`:'',
  mine.lost?`${mine.lost} cable${mine.lost>1?'s':''} unplugged: its QSFP-DD ports run at 100G, not 400G.`:'',optics?`${optics} 400G optic${optics>1?'s':''} removed: its QSFP-DD ports run at 100G.`:'',
  usb?'Its USB console cable was unplugged: the real router has an RJ-45 console only.':'',renamed?'Settings that name an interface were updated to match.':'',!mine.lost&&!mine.slower&&!optics&&!usb?'Your cables are unchanged.':''].filter(Boolean).join(' '));
}
/** Every one of the old trays was pulled or failed: the unit had shut down. Reads both ways a pulled tray is stored, as fanBays does. */
const allFansOut=(x:Obj,trays:number)=>Array.from({length:trays},(_,i)=>i+1).every(s=>{const h=Array.isArray(x.hw?.fans)?x.hw.fans.find((y:Obj)=>y?.slot===s):undefined;return h?h.installed===false||!!h.failed:x.pulledFan===s;});
/** The faceplate gained fan trays: a chassis that had shut down over its fans must not come back up on the new ones. */
function moreFans(j:Obj,d:Obj,was:number,now:number):void{
 for(const x of [d,...faultCopies(j,d)])if(allFansOut(x,was))for(let s=was+1;s<=now;s++){const f=((x.hw??={}).fans??=[]) as Obj[],i=f.findIndex(y=>y?.slot===s);if(i>=0)f.splice(i,1);f.push({slot:s,installed:false});}
}
/** Drawn with trays you could pull, but the real fans are fixed inside: the pulled ones go back, and a unit that had shut down over it says why it runs again. */
function fixedFans(j:Obj,d:Obj,was:number):void{
 const off=allFansOut(d,was);
 for(const x of [d,...faultCopies(j,d)]){delete x.pulledFan;if(isObj(x.hw))delete x.hw.fans;}
 if(off)note(j,d,'fans',`${d.name}: its fans are fixed inside the chassis and cannot be pulled, so it is running again.`);
}
/** SRX1500: drawn with 16 × RJ-45 until the HPE SRX1500 overview corrected it (Dec 24, 2026) to 12 × RJ-45 (ge-0/0/0–11),
    4 × 1G SFP (ge-0/0/12–15) and 4 × 10G SFP+ (xe-0/0/16–19). Every interface keeps its name, so everything set on it moves with it:
    the SFP+ slots Fo1–Fo4 become Fo5–Fo8, and Cu13–Cu16 become the SFP slots Fo1–Fo4. A Cat6 cable there stays plugged, in a 1000BASE-T SFP. */
function srx1500Ports(j:Obj,d:Obj,r:Resolve):void{
 const used=(s:string)=>endsAt(j,d,s).length>0||configured(d,s),copper=['Cu13','Cu14','Cu15','Cu16'],sfp=['Fo1','Fo2','Fo3','Fo4'];
 const wired=copper.map((s,i)=>endsAt(j,d,s).length>0?sfp[i]:'').filter(Boolean),waiting=(Array.isArray(j.handLinks)?j.handLinks:[]) as Obj[],mine=(c:Obj)=>[c?.a,c?.b].some(e=>e?.device===d.id&&[...copper,...sfp].includes(e.port)),any=[...copper,...sfp].some(used)||waiting.some(h=>Array.isArray(h?.cables)&&h.cables.some(mine));
 const later=waiting.flatMap(h=>(Array.isArray(h?.cables)?h.cables as Obj[]:[]).flatMap(c=>[c?.a,c?.b].filter(e=>e?.device===d.id&&copper.includes(e.port)).map(e=>({h,port:sfp[copper.indexOf(e.port)]}))));
 movePorts(j,d,r,new Map([...sfp.map((s,i)=>[s,`Fo${i+5}`] as const),...copper.map((s,i)=>[s,sfp[i]] as const)]));
 for(const x of [d,...faultCopies(j,d)])for(const s of wired)(x.optics??={})[s]='T1G';
 for(const {h,port} of later)if(Array.isArray(h.modules)&&!h.modules.some((m:Obj)=>m?.end?.device===d.id&&m.end.port===port))h.modules.push({end:{device:d.id,port},module:'T1G'});
 if(any)note(j,d,'srx1500',`${d.name}: the SRX1500 now has its real ports, 12 × RJ-45, 4 × 1G SFP and 4 × 10G SFP+. Interface names, cables and settings are unchanged.${wired.length?` ${wired.length} copper cable${wired.length>1?'s':''} on ge-0/0/12–15 now use${wired.length>1?'':'s'} a 1000BASE-T SFP module.`:''}`);
}
