/* Negotiated line rate of a twisted-pair link (IEEE 802.3 clause 28/40 auto-negotiation, 802.3bz 2.5G/5GBASE-T,
   NBASE-T / Cisco mGig). Pure and dependency-free so telemetry, the topology builder and the link budget all agree.
   Rules (TIA-568.2-D channel, TIA TSB-155, IEEE 802.3bz):
   - 10GBASE-T: Cat6A 100 m, Cat6 55 m, Cat5e not specified.
   - Cat8: TIA-568.2-D specifies it only as a 30 m two-connector channel, at every rate (25/40GBASE-T and slower).
   - 2.5GBASE-T: 100 m on Cat5e; 5GBASE-T: 100 m on Cat6 (on Cat5e only with alien-crosstalk mitigation — not assumed).
   - 1000BASE-T / 100BASE-TX: 100 m on Cat5e and better.
   An mGig / NBASE-T PHY advertises every rate up to its maximum and the link trains at the highest rate the channel
   carries — it comes up slower instead of failing. Beyond 100 m the channel itself is out of spec (net/phys copperLength). */

export type CopperCat='cat5e'|'cat6'|'cat6a'|'cat8';
/** Cat8 channel reach (m) at every rate: the one source the engine, budget, spec card, DC catalogue, labels and handbook read (tests/backlog-b4 B4-1). */
export const CAT8_REACH_M=30;
export const COPPER_RATES=[40000,25000,10000,5000,2500,1000,100] as const;
const STD:Record<number,string>={100:'100BASE-TX',1000:'1000BASE-T',2500:'2.5GBASE-T',5000:'5GBASE-T',10000:'10GBASE-T',25000:'25GBASE-T',40000:'40GBASE-T'};
export const copperStd=(mbps:number)=>STD[mbps]??`${mbps/1000}GBASE-T`;
export const CAT_LABEL:Record<CopperCat,string>={cat5e:'Cat5e',cat6:'Cat6',cat6a:'Cat6A',cat8:'Cat8'};

/** Copper category of a cable type (undefined for non-twisted-pair). Untyped legacy copper is treated as Cat6. */
export function copperCategory(type:string|undefined,media?:string):CopperCat|undefined{
 switch(type){
  case 'cat5e-ethernet':return 'cat5e';
  case 'cat6-ethernet':case 'cat6-slim28':return 'cat6';
  case 'cat6a-ethernet':case 'cat6a-sftp':return 'cat6a';
  case 'cat8-ethernet':return 'cat8';
 }
 return !type&&media==='copper'?'cat6':undefined;
}
/** Channel reach (m) of a category at a rate; 0 = not specified. */
export function copperReachM(cat:CopperCat,mbps:number):number{
 if(cat==='cat8')return mbps<=40000?CAT8_REACH_M:0; /* a 30 m channel at any speed: the link engine (hardware.cableReachM) enforces the same */
 if(mbps>10000)return 0;
 if(mbps===10000)return cat==='cat6a'?100:cat==='cat6'?55:0;
 // 802.3bz qualifies 5GBASE-T on Class E (Cat6) 100 m; on Class D (Cat5e) only with alien-crosstalk mitigation
 if(mbps===5000)return cat==='cat5e'?0:100;
 return 100;
}
/** Rates a PHY of this maximum advertises: mGig/NBASE-T (2.5/5/10G) advertise every lower rate; 1G PHYs 1000/100. */
export function advertised(maxMbps:number):number[]{return COPPER_RATES.filter(r=>r<=maxMbps&&(maxMbps>1000||r<=1000));}
export type CopperRate={mbps:number;nominalMbps:number;downshifted:boolean;standard:string;reason?:string};
/** Highest rate both ends advertise that the category carries over this length. */
export function negotiateCopper(cat:CopperCat,maxA:number,maxB:number,lengthM:number):CopperRate{
 const nominal=Math.min(maxA,maxB),common=advertised(maxA).filter(r=>advertised(maxB).includes(r));
 const L=Math.min(lengthM,100); /* past 100 m the channel limit (not the rate) is the problem */
 const pick=common.find(r=>copperReachM(cat,r)>=L)??common[common.length-1]??nominal;
 if(pick>=nominal)return {mbps:nominal,nominalMbps:nominal,downshifted:false,standard:copperStd(nominal)};
 const lim=copperReachM(cat,nominal);
 const why=lim?`${copperStd(nominal)} on ${CAT_LABEL[cat]} reaches only ${lim} m and this run is ${Math.round(lengthM)} m`:`${copperStd(nominal)} is not specified on ${CAT_LABEL[cat]}`;
 return {mbps:pick,nominalMbps:nominal,downshifted:true,standard:copperStd(pick),reason:`Negotiated down to ${copperStd(pick)} (${pick>=1000?`${pick/1000} Gb/s`:`${pick} Mb/s`}): ${why} (IEEE 802.3bz / NBASE-T down-shift). Use Cat6A for 10G to 100 m.`};
}
