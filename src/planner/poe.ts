/* PoE budgeting, one source of truth (v49 truth pass 2, audit rows A303–A306, A308).

   Two different numbers get called "the PoE watts of a device", and mixing them is the mistake this module exists to
   prevent:

     • PD draw — what the powered device actually consumes (a Catalyst CW9166I draws up to 25.5 W on 802.3at).
     • PSE allocation — what the switch reserves for that port, which is the class maximum at the switch end, higher
       than the PD figure because it covers the worst-case loss in 100 m of cable.

   A switch's PoE budget is spent in PSE watts, so every budget sum here is PSE. IEEE 802.3af/at/bt class table
   (PSE allocation → PD maximum):

       class 0   15.4 W →  12.95 W      class 4   30 W → 25.5 W   (802.3at, "PoE+")
       class 1    4.0 W →   3.84 W      class 5   45 W → 40 W     (802.3bt type 3)
       class 2    7.0 W →   6.49 W      class 6   60 W → 51 W     (802.3bt type 3)
       class 3   15.4 W →  12.95 W      class 7   75 W → 62 W     (802.3bt type 4)
                                        class 8   90 W → 71.3 W   (802.3bt type 4)

   Source: Ethernet Alliance, "IEEE 802.3bt PoE Standard Overview" (audit A306) and the 802.3at/bt clause tables.
   The headroom rule (80 %) is a design choice, not a standard — see HEADROOM below. */

/** PSE allocation (W at the switch) and the PD maximum (W at the device) for each IEEE class. */
export const POE_CLASS:{cls:number;pse:number;pd:number;std:'802.3af'|'802.3at'|'802.3bt type 3'|'802.3bt type 4'}[]=[
 {cls:1,pse:4,pd:3.84,std:'802.3af'},{cls:2,pse:7,pd:6.49,std:'802.3af'},{cls:3,pse:15.4,pd:12.95,std:'802.3af'},
 {cls:4,pse:30,pd:25.5,std:'802.3at'},{cls:5,pse:45,pd:40,std:'802.3bt type 3'},{cls:6,pse:60,pd:51,std:'802.3bt type 3'},
 {cls:7,pse:75,pd:62,std:'802.3bt type 4'},{cls:8,pse:90,pd:71.3,std:'802.3bt type 4'}];
/** The class a device negotiates, and what the switch then reserves for its port. Pass the class when the vendor
    states one — a data sheet's rounded watts can sit a hair above the class limit (a CP-8841 is 6.5 W, class 2,
    where the class-2 PD maximum is 6.49 W) and arithmetic alone would put it a class too high. */
export function poeClassFor(pdWatts:number,cls?:number):{cls:number;pse:number;pd:number;std:string}{
 if(cls!==undefined){const c=POE_CLASS.find(x=>x.cls===cls);if(c)return c;}
 return POE_CLASS.find(c=>pdWatts<=c.pd)??POE_CLASS[POE_CLASS.length-1];
}
/** What the switch reserves for a device drawing `pdWatts` (0 for an unpowered device). */
export const pseWattsFor=(pdWatts:number,cls?:number):number=>pdWatts>0?poeClassFor(pdWatts,cls).pse:0;

/** One headroom rule for every PoE check in the planner: warn once the reserved power passes 80 % of the switch's
    budget. A design choice, not a standard — it leaves room for one more device and for a PSU failure on a switch
    whose budget depends on two supplies. (Audit A308: the advisor used 80 % and the campus builder 90 %.) */
export const HEADROOM=0.8;
export const POE_HEADROOM_WHY=`a design choice: ${Math.round(HEADROOM*100)} % leaves room for another device and for a supply failure`;

/** PD draw (watts at the device) for the powered models this lab plans with, from each vendor's data sheet.
    The budget uses the PSE allocation for the class these fall into, never these numbers directly. */
export const PD_W:Record<string,number>={cw9166i:25.5,'ap-635':21.6,'u6-pro':13,'fap-231f':18.5,'cp-8841':6.5};
/** The class the vendor states, where the data sheet gives one (audit A303, A304). */
export const PD_CLASS:Record<string,number>={cw9166i:4,'cp-8841':2};

export type PoeNeed={pdW:number;pseW:number;lines:{what:string;n:number;pdEach:number;cls:number;pseEach:number}[]};
/** Add up a set of powered devices: what they draw (PD) and what the switches must reserve (PSE, class-rounded). */
export function poeNeed(items:{what:string;n:number;pdEach:number;cls?:number}[]):PoeNeed{
 const lines=items.filter(x=>x.n>0&&x.pdEach>0).map(x=>{const c=poeClassFor(x.pdEach,x.cls);return {...x,cls:c.cls,pseEach:c.pse};});
 return {pdW:Math.round(lines.reduce((s,x)=>s+x.n*x.pdEach,0)),pseW:Math.round(lines.reduce((s,x)=>s+x.n*x.pseEach,0)),lines};
}
/** Does this budget carry that load, with the one headroom rule? `budgetW` is the switch's PoE budget (PSE watts). */
export function poeFits(need:PoeNeed,budgetW:number):{ok:boolean;over:boolean;pct:number;detail:string} {
 const pct=budgetW>0?Math.round(100*need.pseW/budgetW):0,over=need.pseW>budgetW;
 return {ok:need.pseW<=budgetW*HEADROOM,over,pct,
  detail:`${need.pseW} W reserved at the switch (PSE class power) for ${need.pdW} W of device draw, of a ${budgetW} W budget (${pct} %)`};
}
/** One line a plan can print: what the devices draw, what the switch reserves, and why the two differ. */
export const poeExplain=(need:PoeNeed):string=>
 `${need.pdW} W of device draw reserves ${need.pseW} W at the switch: PoE is budgeted per IEEE class (${need.lines.map(l=>`${l.n} × ${l.what} class ${l.cls}, ${l.pdEach} W device → ${l.pseEach} W reserved`).join('; ')}), because the switch allows for cable loss up to 100 m.`;
