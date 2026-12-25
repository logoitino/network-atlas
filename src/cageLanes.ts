/* One table of QSFP/OSFP cage rates and electrical lanes, read by the breakout intent (cli/intents.ts), the diagnose "Configure: …" text
   (net/optlink.ts breakoutCommand) and the EOS CLI (cli/ios.ts), so the three can never teach different lines (EOS breakout checker round 1).
   OSFP on the 7060X6 / 7800R4 is 800G over 8 × 100G lanes; QSFP-DD 400G over 8 × 50G; QSFP56 200G over 4 × 50G; QSFP28 100G over 4 × 25G;
   QSFP+ 40G over 4 × 10G. EOS rule (Meta fleet Arista configs): `speed <rate>g-<lanes>` is one interface's rate over that many lanes, and a
   breakout is interfaces that each use fewer lanes than the cage has: legs = cage lanes ÷ lanes per interface. Legs of 50G and slower are typed
   as the lane's forced rate (`speed forced 25gfull` on Et16/1-4). */
import type {Device} from './board.ts';
export type CageLanes={gbps:number;lanes:number};
export const CAGE_LANES:Record<string,CageLanes>={OSFP1600:{gbps:1600,lanes:8},OSFP:{gbps:800,lanes:8},'QSFP-DD':{gbps:400,lanes:8},QSFP56:{gbps:200,lanes:4},QSFP28:{gbps:100,lanes:4},'QSFP+':{gbps:40,lanes:4}};
/** The cage a connector string names (`QSFP28`, `OSFP`, `QSFP-DD`…); any other QSFP is a 40G QSFP+; undefined = not a QSFP/OSFP cage. */
export const cageLanes=(connector:string|undefined):CageLanes|undefined=>{const k=String(connector??'');if(!/QSFP|OSFP/i.test(k))return;
 return /OSFP1600/i.test(k)?CAGE_LANES.OSFP1600:/OSFP/i.test(k)?CAGE_LANES.OSFP:/QSFP-?DD/i.test(k)?CAGE_LANES['QSFP-DD']:/QSFP56/i.test(k)?CAGE_LANES.QSFP56:/QSFP28/i.test(k)?CAGE_LANES.QSFP28:CAGE_LANES['QSFP+'];};
/** Electrical lane rates (G) a cage can run: 10/25/50/100/200G, up to its own lane rate. */
export const laneRates=(c:CageLanes):number[]=>[10,25,50,100,200].filter(r=>r<=c.gbps/c.lanes);
/** EOS line typed on each leg of a `legs` × `leg`G breakout, or undefined when it does not fit the cage. */
export function eosLegSpeed(c:CageLanes,legs:number,leg:number):string|undefined{if(legs<2||legs>c.lanes||leg*legs>c.gbps)return;
 if(leg<=50)return `speed forced ${leg}gfull`;const per=c.lanes/legs;return Number.isInteger(per)&&laneRates(c).includes(leg/per)?`speed ${leg}g-${per}`:undefined;}
/** The EOS lines that break a head out: each leg's interface (Ethernet<n>/1..legs: the head's name with its last number counted up) and its speed. */
export function eosBreakoutLines(head:string,c:CageLanes,legs:number,leg:number):string[]|undefined{const s=eosLegSpeed(c,legs,leg);if(!s)return;
 return Array.from({length:legs},(_,i)=>[`interface ${head.replace(/\d+$/,String(i+1))}`,s]).flat();}
/** EOS keeps Et<n>/1's config when the port breaks out or joins again (one interface name, Et<n>/1): move a port's config between the head slot
    and lane 1 (`from` → `to`). Mutates `n` (the device's net being edited) and returns the Device fields to patch (shutdown state, port profile).
    Used by the CLI (`speed …` on the head, `no speed`) and the diagnose "apply" breakout fix, so both leave the config where running-config prints it. */
export function moveLaneConfig(n:{ifaces?:Record<string,object>},d:Pick<Device,'disabled'|'portProfiles'>,from:string,to:string):Partial<Device>{const f=n.ifaces?.[from];if(f){n.ifaces![to]={...f,...(n.ifaces![to]??{})};delete n.ifaces![from];}
 const x:Partial<Device>={};if(d.disabled.includes(from))x.disabled=[...d.disabled.filter(q=>q!==from&&q!==to),to];
 const pp=d.portProfiles?.[from];if(pp){const {[from]:_drop,...rest}=d.portProfiles!;void _drop;x.portProfiles={...rest,[to]:{...pp,...(d.portProfiles?.[to]??{})}};}return x;}
/** The lines that join a split port again, per platform (`n` = the port as the CLI prints it, `rateG` = the whole port's rate). */
export function unbreakLines(f:string,n:string,conf:{legs:number;speed:string},rateG:number):string[]{const mod=/(\d+)\/(\d+)/.exec(n),fpc=/^\w+-(\d+)\/(\d+)\/(\d+)/.exec(n);
 return f==='ios'?[`no hw-module breakout ${/(\d+)$/.exec(n)?.[1]??1}`]:f==='nxos'?[`no interface breakout module ${mod?.[1]??1} port ${mod?.[2]??1} map ${conf.speed}-${conf.legs}x`]:f==='eos'?[`interface ${n}`,'no speed']:f==='junos'?[`delete chassis fpc ${fpc?.[1]??0} pic ${fpc?.[2]??0} port ${fpc?.[3]??0} channel-speed`]:f==='nvue'||f==='cumulus'?[`nv unset interface ${n} link breakout`]:f==='sonic'?[`sudo config interface breakout ${n} 1x${rateG}G -y`]:[];}
