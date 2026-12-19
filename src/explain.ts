/* Connection explainer: why this port, this cable, this module. Pure functions over the board.
   Facts are public (IEEE 802.3 clauses, MSAs, TIA-568/TIA-598, OCP specs); typical figures are marked
   as such and simplified for teaching. */
import {at,ports,type Board,type Cable,type CableType,type Device,type Endpoint} from './board.ts';
import {portDisplayName,portTitle} from './portNames.ts';
import {CABLE_TYPES,cableCompatibilityProblem,cageClass,portOptic} from './cabling.ts';
import {deviceOnline,linkDetail,transceivers,type OpticKind} from './hardware.ts';
import {QSFP_OPTICS,isQsfpOptic,CAGE_RATE,OPTIC_TAB_COLOR,opticReachOn,opticSpec,qsaInner,type FibreKind} from './optics.ts';
import {physicalPortForSlot,type PhysicalPort} from './physicalPorts.ts';
import {panelSpec,patchPartner,META_SLOTS,type Jack} from './panels.ts';
import {portStat,poeBudget,portMaxRate,rateLabel} from './portTelemetry.ts';
import {realPortName} from './references.ts';
import {cableAt,opposite} from './builderGuide.ts';
import {powerProfile} from './power.ts';
import {CAT8_REACH_M} from './linkRate.ts';
import {CABLE_SPEC,cableSpecLines,dacAwg,FIBRE_CORD_MIN_BEND_MM,BEND_INSENSITIVE_MM} from './cableSpec.ts';

export type ConnectorFamily='RJ45'|'LC'|'MPO'|'SFP'|'SFP28'|'QSFP28'|'QSFP56'|'QSFP-DD'|'DAC'|'AOC'|'USB'|'console'|'power';
export type ConnectorImg='rj45'|'lc-duplex'|'mpo12'|'sfp-optic'|'qsfp-optic'|'dac'|'aoc'|'usb-c'|'c13'|'busbar';
export type Explain={title:string;summary:string;connector:{name:string;family:ConnectorFamily;img:ConnectorImg};medium?:string;specs:[string,string][];why:string[];alternatives:{option:string;tradeoff:string}[];install:string[];warnings:string[]};

type Info={name:string;family:ConnectorFamily;img:ConnectorImg;medium:string;summary:string;specs:[string,string][];why:string[];alternatives:{option:string;tradeoff:string}[];install:string[]};
const CLEAN='Inspect and clean every fibre end-face before mating (one-click cleaner or lint-free wipe + scope); one speck of dust can cost several dB.';
const CAPS='Keep dust caps on unused optics, cassettes and cable ends.';
const LABEL='Label both ends with the same ID (far device + port) before you dress the cable.';
const BEND_FIBRE=`Respect bend radius: ≥ 10× the cable diameter and never under ${FIBRE_CORD_MIN_BEND_MM} mm for a 2 mm patch cord (TIA-568.3-D); only bend-insensitive fibre (G.657.A2) tolerates ${BEND_INSENSITIVE_MM} mm. Never zip-tie fibre tight — use hook-and-loop.`;
const POLARITY='Keep polarity: the transmit (Tx) of one end must land on the receive (Rx) of the other (A-to-B duplex patch cords do this).';

/** Per-cable-type knowledge. */
/** Cable types documented from cableSpec (construction, rating, connectors) rather than a hand-written card. */
const SPEC_INFO_TYPES=['mpo12-om4-apc','qsfpp-dac','cat6a-sftp','cat6-slim28','mpo12-om5','mpo24-om4','mpo12-lc-harness-om4','mpo12-lc-harness-os2','qsfpdd-4x100g-dac','qsfpdd-4x100g-aoc','osfp-2x400g-dac','osfp-8x100g-dac','qsfpdd-aec','osfp-aec','os2-armored-osp','console-rollover','console-usbc','pwr-c13-c14','pwr-c15-c14','pwr-c15-c20','pwr-c13-c20','pwr-c19-c20','pwr-nema515-c13','pwr-l630-c19'] as const;
function infoFromSpec(t:CableType):Info{const s=CABLE_SPEC[t];const fam:ConnectorFamily=s.family==='fiber'?(t.includes('mpo')?'MPO':'LC'):s.family==='twinax'?'DAC':s.family==='aoc'?'AOC':t.startsWith('pwr-')?'power':t.startsWith('console-')?'console':'RJ45';
 return {name:s.label,family:fam,img:fam==='MPO'?'mpo12':fam==='LC'?'lc-duplex':fam==='DAC'?'dac':fam==='AOC'?'aoc':fam==='power'?'c13':fam==='console'?'usb-c':'rj45',medium:s.core??s.standard,summary:`${s.label}: ${s.notes[0]??s.standard}`,specs:cableSpecLines(t).filter(([k])=>k!=='Note'),why:s.notes.length>1?s.notes.slice(1):[s.family==='twinax'?'Cheapest, lowest-power option for short in-rack runs.':s.family==='aoc'?'Light and thin for runs beyond copper reach without separate optics.':s.family==='fiber'?'Matches the optics and fibre plant at both ends; reach depends on the optic.':t.startsWith('pwr-')?'Feeds equipment power supplies from the rack PDU or circuit.':t.startsWith('console-')?'Out-of-band console access for first-time setup and recovery.':'Standard structured-cabling choice for this port type.'],alternatives:[],install:[...(s.family==='fiber'||s.family==='aoc'?[CLEAN,BEND_FIBRE]:[]),LABEL]};}
export const CABLE_INFO:Record<CableType,Info>={
 ...Object.fromEntries(SPEC_INFO_TYPES.map(t=>[t,infoFromSpec(t)])) as Record<typeof SPEC_INFO_TYPES[number],Info>,
 'cat6-ethernet':{name:'Cat6 U/UTP patch cord · RJ-45 (8P8C)',family:'RJ45',img:'rj45',medium:'4 twisted copper pairs, 250 MHz (TIA-568 Category 6)',
  summary:'Four twisted copper pairs with RJ-45 plugs: the everyday cable for 1 Gb/s access ports, phones, APs and PCs.',
  specs:[['Standard','TIA-568.2-D Category 6'],['Bandwidth','250 MHz'],['1000BASE-T reach','100 m (90 m permanent link + 10 m cords)'],['10GBASE-T reach','up to 55 m (IEEE 802.3an; alien-crosstalk dependent)'],['PoE','802.3af/at/bt up to 90 W (Type 4) over 4 pairs'],['Wiring','T568B or T568A — same scheme on both ends (straight-through)'],['Bend radius','≥ 4× cable diameter']],
  why:['Endpoints such as PCs, phones and access points have RJ-45 jacks, so a copper patch cord is the natural, cheapest connection.','It carries power as well as data when the switch port supplies PoE.','At 1 Gb/s it reaches 100 m, enough for a whole floor from the wiring closet.'],
  alternatives:[{option:'Cat6A',tradeoff:'Needed for 10GBASE-T beyond 55 m and better heat dissipation for high-power PoE; thicker and dearer.'},{option:'Fibre + SFP',tradeoff:'For runs beyond 100 m or between buildings; needs optics at both ends and no PoE.'}],
  install:['Push until the latch clicks; a half-seated RJ-45 often links at 100 Mb/s or flaps.',LABEL,'Keep within 100 m end to end, including both patch cords.','Do not crush with tight ties or run alongside power cables for long distances.']},
 'cat6a-ethernet':{name:'Cat6A patch cord · RJ-45',family:'RJ45',img:'rj45',medium:'4 twisted copper pairs, 500 MHz (Category 6A)',
  summary:'Augmented Category 6 copper: the cable for 10GBASE-T to 100 m and for high-power PoE access points.',
  specs:[['Standard','TIA-568.2-D Category 6A'],['Bandwidth','500 MHz'],['10GBASE-T reach','100 m (IEEE 802.3an)'],['PoE','802.3bt Type 3/4 (60/90 W at PSE) — lower temperature rise in bundles'],['Bend radius','≥ 4× cable diameter (larger OD than Cat6)']],
  why:['Multi-gigabit (2.5/5/10GBASE-T) Wi-Fi 6/6E access points need more bandwidth than Cat6 guarantees at full length.','Thicker conductors run cooler when PoE bundles carry high power.'],
  alternatives:[{option:'Cat6',tradeoff:'Cheaper and thinner; fine for 1 Gb/s or short 10 Gb/s runs (≤ 55 m).'},{option:'Fibre',tradeoff:'Longer reach and no EMI, but no power for the AP.'}],
  install:['Use Cat6A-rated jacks and patch panels end to end; one Cat6 component limits the channel.',LABEL,'Allow extra space in trays — Cat6A is larger and heavier.']},
 'om4-lc-lc':{name:'OM4 multimode duplex patch cord · LC/UPC',family:'LC',img:'lc-duplex',medium:'50/125 µm laser-optimised multimode fibre (OM4)',
  summary:'Two strands of 50 µm multimode fibre with LC connectors, used with short-reach 850 nm SR optics inside a data hall.',
  specs:[['Fibre','50/125 µm OM4 (TIA-492AAAD)'],['Wavelength','850 nm (VCSEL)'],['10GBASE-SR reach','400 m (300 m on OM3) — IEEE 802.3ae'],['25GBASE-SR reach','100 m (70 m on OM3) — IEEE 802.3by'],['Color code','Aqua jacket = OM3/OM4 (OM4 also sold in Erika violet); OM5 lime (TIA-598)'],['Connector','LC duplex, UPC polish'],['Bend radius','≥ 10× OD; bend-insensitive 7.5 mm']],
  why:['SR optics are the cheapest, lowest-power optics; multimode fibre pairs with them for runs across a row or a data hall.','Fibre is immune to electrical noise and much thinner than copper for the same speed.','LC duplex = one strand to transmit, one to receive.'],
  alternatives:[{option:'OS2 single-mode + LR',tradeoff:'Kilometres of reach; optics cost more.'},{option:'SFP28 DAC',tradeoff:'Cheapest and lowest latency, but only a few metres — same rack only.'},{option:'AOC',tradeoff:'Fixed-length cable with optics built in; no separate modules to clean.'}],
  install:[CLEAN,POLARITY,"Don't mix OM types on one link (OM1/OM2 orange cores give far shorter reach).",BEND_FIBRE,CAPS,LABEL]},
 'os2-lc-lc':{name:'OS2 single-mode duplex patch cord · LC/UPC',family:'LC',img:'lc-duplex',medium:'9/125 µm single-mode fibre (OS2, ITU-T G.652.D)',
  summary:'Two strands of 9 µm single-mode fibre with LC connectors, used with 1310 nm LR/CWDM4/FR4 optics for long reach.',
  specs:[['Fibre','9/125 µm OS2 (ITU-T G.652.D)'],['Wavelengths','1270–1330 nm (CWDM4/FR4 lanes), 1310 nm (LR)'],['10GBASE-LR reach','10 km (IEEE 802.3ae)'],['100G-CWDM4 reach','2 km (CWDM4 MSA); Meta\'s 100G-CWDM4-OCP spec relaxes to 500 m for cost'],['200G/400G-FR4 reach','2 km (IEEE 802.3bs / 802.3cu)'],['Color code','Yellow jacket = single-mode (TIA-598); blue connector = UPC, green = APC'],['Connector','LC duplex, UPC']],
  why:['Single-mode fibre carries light much farther than multimode; it is the default between rows, halls and buildings.','Meta\'s fabric links use duplex single-mode with CWDM4/FR4 optics because two strands carry 100–400 Gb/s using four wavelengths.','Duplex LC keeps fibre count low compared with parallel MPO optics.'],
  alternatives:[{option:'MPO-12 OS2 (DR4/PSM4)',tradeoff:'Parallel fibres: lower-cost optics and 4×100G breakout, but 8 fibres per link and APC MPO handling.'},{option:'OM4 + SR',tradeoff:'Cheaper optics for runs ≤ 100–400 m only.'}],
  install:[CLEAN,POLARITY,"Never mate UPC (blue) with APC (green) connectors.",BEND_FIBRE,'Single-mode lasers are invisible and can harm eyes: never look into an optic or fibre end.',LABEL]},
 'sfp28-dac':{name:'SFP28 passive direct-attach copper (twinax)',family:'DAC',img:'dac',medium:'Shielded twinax copper with SFP28 plugs moulded on',
  summary:'A fixed copper cable with SFP28 plugs on both ends for 10/25 Gb/s links of a few metres, typically server-to-top-of-rack.',
  specs:[['Standard','25GBASE-CR (IEEE 802.3by)'],['Speed','25 Gb/s (10 Gb/s capable)'],['Reach','up to 5 m passive (CA-25G-L with RS-FEC; 3 m CA-N without FEC)'],['Power','≈ 0.1 W per end (passive)'],['Optics','none — the plug is the transceiver']],
  why:['Inside one rack, a DAC is the cheapest, lowest-power and lowest-latency way to connect a server NIC to the TOR switch.','No optics to buy, clean or fail.'],
  alternatives:[{option:'SR optics + OM4',tradeoff:'Any length up to 100 m and thinner cable, at the cost of two optics.'},{option:'AOC',tradeoff:`Longer (≤ ${QSFP_OPTICS.AOC100.reachM} m), lighter cable; more power and cost.`}], /* AOC reach from the engine table; it has no 25G AOC kind — every sub-400G AOC is rated on AOC100 (path/budget attachReach) */
  install:['Order the right length — DACs cannot be cut; coil slack loosely in the cable manager.','Push until the latch clicks; pull only on the tab.','Twinax is stiff: keep bend radius generous so the conductors are not kinked.',LABEL]},
 'qsfp28-dac':{name:'QSFP28 100G passive DAC',family:'DAC',img:'dac',medium:'8-pair twinax copper with QSFP28 plugs',
  summary:'A fixed copper cable with QSFP28 plugs for 100 Gb/s links of a few metres — RSW-to-server or switch-to-switch in one rack.',
  specs:[['Standard','100GBASE-CR4 (IEEE 802.3bj)'],['Lanes','4 × 25 Gb/s NRZ'],['Reach',`up to ${QSFP_OPTICS.DAC100.reachM} m passive (RS-FEC)`],['Power','≈ 0.1 W per end'],['Breakout','also sold as 1×QSFP28 → 4×SFP28 (4 × 25G)']],
  why:['A server sled sits a metre or two below its rack switch, so copper is cheapest and draws no optical power.','Meta-style racks connect multi-host server NICs to the RSW with short DACs.'],
  alternatives:[{option:'100G-SR4 + MPO OM4',tradeoff:'Longer reach (100 m) for twice the optics cost.'},{option:'100G AOC',tradeoff:`Lighter and longer (≤ ${QSFP_OPTICS.AOC100.reachM} m) but uses more power.`}],
  install:['Fixed length — measure the U distance plus manager routing.','Support the weight of the cable; heavy DACs can pull a plug half out of its cage.',LABEL]},
 'qsfp56-dac':{name:'QSFP56 200G passive DAC',family:'DAC',img:'dac',medium:'Twinax copper with QSFP56 plugs',
  summary:'A 200 Gb/s copper cable (4 × 50G PAM4) for very short links between QSFP56 cages.',
  specs:[['Standard','200GBASE-CR4 (IEEE 802.3cd)'],['Lanes','4 × 50 Gb/s PAM4'],['Reach','≈ 3 m passive (RS-FEC required)'],['Power','≈ 0.1 W per end']],
  why:['Within one rack it carries 200 Gb/s with no optics.','PAM4 signalling makes it more sensitive to length than 100G DAC.'],
  alternatives:[{option:'200G-FR4 on OS2',tradeoff:'Kilometres of reach; optics cost and power.'},{option:'100G DAC',tradeoff:'Fits the same cage at half the speed.'}],
  install:['Keep it short (≤ 3 m) and avoid tight bends.',LABEL]},
 'qsfpdd-dac':{name:'QSFP-DD 400G passive DAC',family:'DAC',img:'dac',medium:'Twinax copper with QSFP-DD plugs (8 lanes)',
  summary:'A 400 Gb/s copper cable (8 × 50G PAM4) for links of a couple of metres between QSFP-DD cages.',
  specs:[['Standard','400G-CR8 (QSFP-DD MSA; 8 × 50G PAM4 — simplified)'],['Lanes','8 × 50 Gb/s PAM4'],['Reach',`≈ 2–${QSFP_OPTICS.DAC400.reachM} m passive`],['Power','≈ 0.1 W per end']],
  why:['The cheapest 400G link when both cages are in the same rack.'],
  alternatives:[{option:'400G-DR4 / FR4 optics',tradeoff:'Room-scale reach; ≈ 10–12 W per optic.'}],
  install:['Very thick and heavy: route with a large radius and support it.',LABEL]},
 'qsfp28-aoc':{name:'QSFP28 100G active optical cable',family:'AOC',img:'aoc',medium:'Multimode fibre bundle with optics permanently attached',
  summary:'Two QSFP28 transceivers joined by built-in fibre: plug-and-play 100 Gb/s up to tens of metres.',
  specs:[['Speed','100 Gb/s (4 × 25G, 850 nm VCSEL)'],['Reach',`1–${QSFP_OPTICS.AOC100.reachM} m (fixed-length SKUs; vendor-typical)`],['Power','≈ 2–3 W per end'],['Connector','none exposed — nothing to clean']],
  why:['Longer than a DAC, lighter and thinner, with no separate optics or connectors to clean.'],
  alternatives:[{option:'DAC',tradeoff:`Cheaper and no power, but ≤ ${QSFP_OPTICS.DAC100.reachM} m.`},{option:'SR4 + MPO trunk',tradeoff:'Structured cabling through patch panels; optics replaceable separately.'}],
  install:['Fixed length; the whole cable is replaced if one end fails.','Do not pull on the fibre section; route like fibre (bend radius).',LABEL]},
 'mpo12-om4':{name:'MPO-12 OM4 multimode trunk (Type B)',family:'MPO',img:'mpo12',medium:'12-fibre 50/125 µm OM4 ribbon in one MPO ferrule',
  summary:'One connector carrying 12 multimode fibres; 100GBASE-SR4 uses 8 of them (4 transmit, 4 receive) at 850 nm.',
  specs:[['Standard','100GBASE-SR4 (IEEE 802.3bm)'],['Fibres used','8 of 12 (4 Tx + 4 Rx)'],['Reach','100 m OM4 (70 m OM3)'],['Polarity','Type B trunk (key-up to key-up) for transceiver-to-transceiver'],['Gender','Transceivers have pins (male); patch cords are female'],['Color code','Aqua/Erika violet = OM4']],
  why:['Parallel optics send four 25G lanes over separate fibres, so SR4 optics are cheap but need a multi-fibre connector.','Common for short 100G links inside a data hall and for 4×25G breakout to servers.'],
  alternatives:[{option:'CWDM4 on duplex OS2',tradeoff:'Two fibres instead of eight and longer reach; optics cost more.'},{option:'DAC',tradeoff:'Same rack only.'}],
  install:[CLEAN,'Check pin/gender: a female cord must meet the male (pinned) optic — two pinned ends damage each other.','Use Type B polarity end to end.',BEND_FIBRE,CAPS,LABEL]},
 'mpo12-os2':{name:'MPO-12 OS2 single-mode trunk · APC',family:'MPO',img:'mpo12',medium:'12-fibre 9/125 µm single-mode ribbon, 8° angle-polished',
  summary:'A multi-fibre single-mode cable for parallel optics (100G-PSM4, 400GBASE-DR4) up to 500 m.',
  specs:[['Standards','400GBASE-DR4 (IEEE 802.3bs), 100G-PSM4 MSA'],['Fibres used','8 of 12'],['Reach','500 m'],['Polish','APC (8°, green boot) — required by DR4'],['Breakout','400G-DR4 → 4 × 100G-DR (duplex LC) via MPO-to-LC cassette or harness']],
  why:['DR4 optics are cheaper than FR4 and can break out into four 100G links.','APC polish keeps reflections low for PAM4 lasers.'],
  alternatives:[{option:'FR4 on duplex OS2',tradeoff:'Two fibres, 2 km reach; no breakout.'}],
  install:[CLEAN,'Never mate APC with UPC MPOs.','Single-mode lasers are invisible: never look into the end.',BEND_FIBRE,LABEL]},
  'cat5e-ethernet':{name:'Cat5e U/UTP patch cord · RJ-45',family:'RJ45',img:'rj45',medium:'4 twisted copper pairs, 100 MHz (TIA-568 Category 5e)',
  summary:'The older everyday copper cable: fine for 1 Gb/s (and 2.5/5GBASE-T) at 100 m, not rated for 10GBASE-T.',
  specs:[['Standard','TIA-568.2-D Category 5e'],['Bandwidth','100 MHz'],['1000BASE-T','100 m'],['2.5G/5GBASE-T','100 m (IEEE 802.3bz, installation-dependent)'],['10GBASE-T','not supported'],['Jacket colour','no standard (grey shown)']],
  why:['Most existing office cabling is Cat5e; it still carries 1 Gb/s and multigig 2.5/5G to Wi-Fi 6 APs.'],alternatives:[{option:'Cat6A',tradeoff:'Needed for 10GBASE-T at 100 m.'}],install:[LABEL,'Keep untwisting at terminations under 13 mm.','Keep runs under 100 m channel.']},
 'cat8-ethernet':{name:'Cat8 S/FTP patch cord · shielded RJ-45',family:'RJ45',img:'rj45',medium:'4 individually foil-shielded pairs, 2000 MHz (TIA-568 Category 8)',
  summary:`Short, fully shielded copper for 25G/40GBASE-T inside a row: ${CAT8_REACH_M} m maximum.`,
  specs:[['Standard','TIA-568.2-D Category 8 (ISO Class I/II)'],['Bandwidth','2000 MHz'],['25G/40GBASE-T',`${CAT8_REACH_M} m (IEEE 802.3bq)`],['10GBASE-T',`100 m-class performance is not specified beyond ${CAT8_REACH_M} m channels`],['Shielding','S/FTP, bonded to shielded jacks']],
  why:['Server-to-top-of-rack copper at 25/40 Gb/s where optics or DAC are not wanted (rarely deployed).'],alternatives:[{option:'SFP28/QSFP DAC',tradeoff:'Cheaper and lower power at 25/100G.'}],install:[LABEL,'Use shielded jacks and ground the shield at both ends.',`${CAT8_REACH_M} m maximum channel.`]},
 'om3-lc-lc':{name:'OM3 multimode duplex patch cord · LC/UPC',family:'LC',img:'lc-duplex',medium:'50/125 µm laser-optimised multimode (OM3, 2000 MHz·km)',
  summary:'Aqua multimode fibre for SR optics; shorter reach than OM4 at 10G and above.',
  specs:[['Standard','ISO/IEC 11801 OM3, TIA-492AAAC'],['10GBASE-SR','300 m'],['25GBASE-SR','70 m'],['40G-SR-BD / 100G BiDi','100 m / 70 m'],['Jacket colour','Aqua (TIA-598-C)'],['Attenuation','≤ 3.5 dB/km @ 850 nm']],
  why:['Common in older data halls; fine for 10G SR runs up to 300 m.'],alternatives:[{option:'OM4',tradeoff:'More reach at 25/100G.'},{option:'OS2',tradeoff:'Any distance, needs single-mode optics.'}],install:[CLEAN,POLARITY,BEND_FIBRE,CAPS]},
 'om5-lc-lc':{name:'OM5 wideband multimode duplex patch cord · LC/UPC',family:'LC',img:'lc-duplex',medium:'50/125 µm wideband multimode (OM5, 850–953 nm)',
  summary:'Lime-green wideband multimode fibre: OM4 performance at 850 nm plus support for SWDM/BiDi wavelengths.',
  specs:[['Standard','TIA-492AAAE / ISO/IEC 11801 OM5'],['10GBASE-SR','400 m (as OM4)'],['100G BiDi / SWDM4','150 m'],['Jacket colour','Lime green (TIA-598-D)']],
  why:['Extends BiDi/SWDM duplex links over the same two fibres.'],alternatives:[{option:'OM4',tradeoff:'Same 850 nm reach, cheaper.'}],install:[CLEAN,POLARITY,BEND_FIBRE,CAPS]},
 'mpo16-om4':{name:'MPO-16 OM4 multimode trunk (Type B)',family:'MPO',img:'mpo12',medium:'16 multimode fibres in one ferrule (OM4)',
  summary:'The 16-fibre MPO used by 400GBASE-SR8: eight transmit and eight receive fibres.',
  specs:[['Connector','MPO-16 APC (offset key, 8° angled)'],['Used by','400GBASE-SR8, 800G-SR8'],['Reach','70 m OM3 / 100 m OM4'],['Polarity','Type B (key-up to key-up)'],['Jacket colour','Aqua or violet (OM4)']],
  why:['400G multimode links inside a row.'],alternatives:[{option:'400G-DR4 on MPO-12 OS2',tradeoff:'500 m on single-mode.'}],install:[CLEAN,'MPO-16 does not mate MPO-12; check the key offset.',CAPS]},
  'os2-sc-apc':{name:'OS2 SC/APC simplex GPON drop',family:'LC',img:'lc-duplex',medium:'One 9/125 µm single-mode fibre (G.657.A2): green SC/APC in the plant and at the ONT, blue SC/UPC at the OLT optic',
  summary:'The provider\'s fibre into a home or office: one fibre from the street splitter to the ONT, carrying downstream 1490 nm and upstream 1310 nm on the same strand.',
  specs:[['Standard','ITU-T G.984 GPON (class B+ optics)'],['Rates','2.488 Gb/s down / 1.244 Gb/s up, shared by up to 32–64 homes on the splitter'],['Reach / budget','20 km, 28 dB optical budget (class B+)'],['Connector','SC/APC (green, 8° angled) at the splitter and ONT; SC/UPC (blue) at the OLT SFP — UPC at the OLT, APC in the plant'],['Jacket','Yellow (single-mode)']],
  why:['GPON shares one OLT port among many homes through a passive splitter: no powered gear in the street.'],alternatives:[{option:'XGS-PON (10G symmetric)',tradeoff:'Same fibre plant, newer optics.'},{option:'Cable (DOCSIS) or DSL',tradeoff:'Copper/coax, no fibre to the premises.'}],
  install:['Never look into a lit fibre.','Keep the green APC dust cap on until you plug in.','The OLT SFP is SC/UPC: its end of the run is a blue SC/UPC plug; never push a green APC plug into it.','APC only mates APC: a blue UPC connector in a green adapter loses light and can damage the end-face.','Respect the bend radius at corners; use the wall rosette.']},
  'osfp-dac':{name:'OSFP 800G passive DAC',family:'DAC',img:'dac',medium:'Twinax copper, 8 × 100G PAM4 lanes',
  summary:'Copper direct-attach cable between two 800G OSFP cages in the same rack (GPU node to leaf, or switch to switch).',
  specs:[['Rate','800 Gb/s (8 × 100G PAM4)'],['Reach','≈ 1–2 m passive (approx)'],['Gauge','30 AWG ≤ 1 m, 26 AWG ≤ 2 m (approx)'],['Power','≈ 0.1 W (no optics)']],
  why:['Cheapest, lowest-latency 800G link within one rack.'],alternatives:[{option:'800G 2×DR4 optics + MPO',tradeoff:'500 m, more power and cost.'}],install:['Support the heavy cable near the cage; respect bend radius.']},
 'serial-v35':{name:'Serial V.35 DTE ↔ DCE (Smart Serial)',family:'RJ45',img:'rj45',medium:'Shielded multi-pair serial cable: CAB-SS-V35MT (DTE, male M/34) mated to CAB-SS-V35FC (DCE, female M/34)',
  summary:'A synchronous serial WAN link between two routers\' Smart Serial ports (NIM-2T / NIM-4T): the classic leased-line / lab back-to-back link.',
  specs:[['Interface','ITU-T V.35 synchronous serial over Cisco Smart Serial (LFH-26)'],['Rate','up to 8 Mb/s on NIM-xT; set by the DCE clock rate'],['DTE / DCE','the DCE half supplies the clock: configure `clock rate` on the router with the DCE end'],['Encapsulation','HDLC (Cisco default) or PPP — both ends must match'],['Port names','Serial0/1/0, Serial0/1/1 (NIM bay 1) … Serial0/2/x (NIM bay 2)'],['Length','3 m per half (10 ft)']],
  why:['A real point-to-point WAN circuit in the lab: line protocol, clocking and encapsulation all matter.','Teaches DTE/DCE and why one side must provide the clock.'],
  alternatives:[{option:'Ethernet WAN (fibre or copper hand-off)',tradeoff:'Today\'s normal WAN circuit; no clocking or encapsulation choice.'},{option:'Smart Serial back-to-back cable (CAB-SS-2626X)',tradeoff:'One cable instead of two halves, same DTE/DCE rule.'}],
  install:['Seat a NIM-2T/NIM-4T first (power off unless OIR is supported).','Plug the DTE half into one router and the DCE half into the other, then join the M/34 connectors and tighten the jack screws.','Set `clock rate 64000` (or the circuit speed) on the DCE side; match `encapsulation hdlc|ppp` on both ends.','Check with `show controllers serial` (shows DTE/DCE and clock) and `show interfaces serial`.']},
 'serial-ss-2626x':{name:'Smart Serial back-to-back (CAB-SS-2626X)',family:'RJ45',img:'rj45',medium:'Shielded Smart Serial to Smart Serial crossover, one end wired DTE and one DCE',
  summary:'One cable that joins two routers\' Smart Serial ports directly for a lab serial link — the end marked DCE provides the clock.',
  specs:[['Connectors','Smart Serial (LFH-26) both ends, ends labelled DTE / DCE'],['Rate','up to 8 Mb/s (NIM-xT); set by `clock rate` on the DCE side'],['Encapsulation','HDLC (default) or PPP — both ends must match'],['Length','0.9 m or 3 m']],
  why:['Simplest back-to-back serial link: no V.35 adapters.'],
  alternatives:[{option:'V.35 DTE + DCE cable pair',tradeoff:'Same result with two halves; the usual way to reach a CSU/DSU or modem.'}],
  install:['Plug the DCE end into the router that will clock the line.','Configure `clock rate` there and the same encapsulation on both ends.','Verify `show controllers serial` reports the DCE end with a clock.']},
  'stack-cable':{name:'Stacking cable (StackWise-480/1T/160 or Juniper VC)',family:'DAC',img:'dac',medium:'Vendor-specific shielded stacking cable (StackWise) or QSFP+/QSFP28 DAC (Virtual Chassis)',
  summary:'Joins switches through their dedicated rear stack ports so they behave as one logical switch with one management plane.',
  specs:[['StackWise-480 (C9300)','480 Gb/s stack bandwidth, up to 8 members'],['StackWise-1T (C9300X)','1 Tb/s, C9300X members only'],['StackWise-160 (C9200)','160 Gb/s, needs C9200-STACK-KIT'],['Virtual Chassis (EX4300)','rear 40G QSFP+ VC ports, up to 10 members'],['Lengths','0.5 / 1 / 3 m typical']],
  why:['Stack ports are separate from the front data ports, so stacking never uses up access or uplink ports.','Wire a ring (member 1 Stack 1 → member 2 Stack 2 … last member back to member 1) so one broken cable does not split the stack.'],
  alternatives:[{option:'Separate switches with LACP uplinks',tradeoff:'Independent control planes; more devices to manage.'},{option:'StackWise Virtual / MC-LAG over data ports',tradeoff:'Two chassis only, uses front ports.'}],
  install:['Only stack like with like (StackWise-480 does not mix with StackWise-1T).','Push until the connector latches; tighten captive screws where present.','Close the ring: connect the last member back to the first.','Label both ends with member and stack-port numbers.']},
 'qsfp28-4x25g-dac':{name:'QSFP28 to 4 × SFP28 breakout DAC',family:'DAC',img:'dac',medium:'Twinax copper: one QSFP28 head, four SFP28 legs',
  summary:'Splits one 100G QSFP28 port into four independent 25G ports, typically to four servers in the same rack.',
  specs:[['Standard','100GBASE-CR4 head / 25GBASE-CR legs (IEEE 802.3by)'],['Legs','4 × 25 Gb/s'],['Reach','up to 3 m passive'],['Port naming','e.g. Ethernet1/49/1–4 (NX-OS), Ethernet29/1–4 (EOS), Ethernet112–115 (SONiC)'],['Switch config','the head port must be set to 4×25G breakout mode']],
  why:['Uses one high-density 100G cage to serve four 25G server NICs, saving switch ports and cost.','Each leg is its own interface with its own link, VLAN and counters.'],
  alternatives:[{option:'Four SFP28 DACs from SFP28 ports',tradeoff:'Needs a 25G-port switch; one cable per port.'},{option:'100G-SR4 + MPO-to-4×LC harness',tradeoff:'Longer reach with optics.'}],
  install:['Configure breakout on the switch port before plugging the legs.','Label each leg with its sub-interface (…/1 to …/4).','Fixed length: plan the server positions.']},
 'qsfpdd-2x100g-dac':{name:'QSFP-DD to 2 × QSFP28 breakout DAC',family:'DAC',img:'dac',medium:'Twinax copper: one QSFP-DD head, two QSFP28 legs',
  summary:'Splits one QSFP-DD port into two 100G QSFP28 links.',
  specs:[['Legs','2 × 100 Gb/s (4 × 25G NRZ each)'],['Reach','up to 2–3 m passive'],['Port naming','e.g. Ethernet1/1/1–2'],['Switch config','head port set to 2×100G breakout']],
  why:['Connects a 400G-generation switch to two 100G devices without wasting a full 400G port each.'],
  alternatives:[{option:'Two QSFP28 DACs from 100G ports',tradeoff:'Needs free 100G cages.'}],
  install:['Configure breakout first; label both legs.']},
};

/** Per-optic knowledge (SFP family plus every QSFP module in optics.ts). */
type ModInfo={name:string;family:ConnectorFamily;img:ConnectorImg;summary:string;specs:[string,string][];why:string[];alternatives:{option:string;tradeoff:string}[];install:string[]};
const qs=(o:keyof typeof QSFP_OPTICS)=>QSFP_OPTICS[o];
const WHY:Record<string,string[]>={
 LX:['1G uplinks over single-mode inside a campus (10 km).'],'GPON-OLT':['The provider end of a GPON tree: one OLT port feeds up to 32–64 homes through a passive splitter.'],'GPON-ONT':['The subscriber end: an SFP-stick ONT, or the optic built into an ONT box.'],'XGSPON-OLT':['10G symmetrical XGS-PON Micro-OLT SFP+ (ITU-T G.9807.1, Tx 1577 nm / Rx 1270 nm): one Ciena 8112 cage feeds up to 128 rack ONUs through passive splitters.'],'XGSPON-ONU':['10G symmetrical XGS-PON ONU optic (Tx 1270 nm / Rx 1577 nm): built into rack-top ONUs like the Ciena 3803-MTL, OMCI-managed by the upstream OLT.'],ZX:['1G links to remote sites over dark fibre without amplifiers.'],ER:['10G between buildings or metro sites up to 40 km.'],ZR:['10G metro/dark-fibre links up to 80 km.'],
 'CWDM4-2K':['Standard 2 km CWDM4 for campus/data-centre interconnect; the OCP 500 m variant is cheaper inside one hall.'],LR4:['The classic 100G 10 km duplex single-mode optic.'],ER4L:['100G metro links ~30–40 km over dark fibre (FEC needed beyond ~30 km).'],ZR4:['100G up to 80 km without external amplifiers (SOA inside the module).'],
 DR1:['Single-wavelength 100G for 500 m; the breakout partner of 400G-DR4.'],FR1:['Single-wavelength 100G for 2 km; the breakout partner of 400G-FR4/XDR4.'],BIDI40:['Re-uses existing duplex multimode (two fibres) for 40G instead of an 8-fibre MPO.'],BIDI100:['100G over existing duplex multimode LC.'],
 'SR8-400':['400G multimode inside a row; breaks out to 8 × 50G or 2 × 200G.'],'2xSR4-800':['Two 400GBASE-SR4 multimode links from one OSFP cage (≤ 60 m OM3 / 100 m OM4).'],'VR4-400':['400GBASE-VR4: the 50 m very-short-reach class (30 m OM3 / 50 m OM4-OM5) — vendor "SR4" parts such as NVIDIA MMA1Z00-NS400 are this class, not IEEE 400GBASE-SR4 (100 m).'],'VR8-800':['800GBASE-VR8: 8 × 100G multimode at the 50 m very-short-reach class (30 m OM3 / 50 m OM4-OM5); 800GBASE-SR8 reaches 100 m.'],'2xVR4-800':['Two 400G VR4-class multimode links from one OSFP cage to GPU-node NICs in the same row (≤ 30 m OM3 / 50 m OM4).'],'2xDR4-800':['Two 400G single-mode links from one OSFP cage; the standard AI-fabric leaf/spine optic (500 m).'],'DR8-800':['One 800G link over 8 fibre pairs (500 m), or breakout to 8 × 100G DR.'],'2xFR4-800':['Two 400G 2 km duplex single-mode links from one cage (DCI inside a campus).'],'DR8-1600':['Placeholder for 1.6T (200G/lane) OSFP optics — values approximate.'],'LR4-400':['400G over 10 km duplex single-mode.'],'ZR-400':['400G data-centre interconnect over amplified DWDM (80–120 km), plugged straight into a router port.'],
};
function modFromSpec(k:string):ModInfo{
 const s=opticSpec(k)!,q=isQsfpOptic(k)?QSFP_OPTICS[k]:undefined,reach=s.reachByFibre?Object.entries(s.reachByFibre).map(([f,m])=>`${m>=1000?`${m/1000} km`:`${m} m`} ${f}`).join(' / '):`${s.reachM} m`;
 return {name:s.label,family:q?(q.cls==='QSFP-DD'||q.cls==='QSFP-DD800'||q.cls==='QSFP112'||q.cls==='OSFP'||q.cls==='OSFP-RHS'||q.cls==='OSFP1600'?'QSFP-DD':q.cls==='QSFP56'?'QSFP56':'QSFP28'):'SFP',img:q?'qsfp-optic':'sfp-optic',summary:`${s.standard??s.short}: ${s.label.split(' · ').slice(1).join(' · ')}.${s.approx?' Some figures are vendor-typical (approximate).':''}`,
  specs:[['Standard',s.standard??s.short],['Wavelength',s.wavelength?`${s.wavelength} nm`:'—'],['Reach',reach],['Connector / fibre',`${s.connector??'LC duplex'} · ${s.fibre??''}`],['Tx power',s.txMin!==undefined?`${s.txMin} to ${s.txMax} dBm`:'—'],['Rx sensitivity',s.rxSens!==undefined?`${s.rxSens} dBm`:'—'],['Power',s.powerW?`≈ ${s.powerW} W`:'—'],['Pull-tab colour',OPTIC_TAB_COLOR[k]??'—'],['Source',s.source]],
  why:WHY[k]??[`Use where ${s.short} matches the port speed and the plant (${reach}).`],alternatives:[],install:[CLEAN,POLARITY,s.reachM>=40000?'Long-reach optics can overload a receiver on short links: use an attenuator under ~20 km (check DOM Rx against the high warning).':'Insert until it clicks; latch the bail.',CAPS]};
}
export const OPTIC_INFO:Record<OpticKind,ModInfo>={
 SR:{name:'SFP+/SFP28 SR · 850 nm multimode',family:'SFP28',img:'sfp-optic',summary:'A short-reach laser module (VCSEL, 850 nm) for multimode fibre.',
  specs:[['Standards','10GBASE-SR (802.3ae) / 25GBASE-SR (802.3by)'],['Wavelength','850 nm'],['Reach','400 m @10G / 100 m @25G on OM4'],['Fibre','OM3/OM4 multimode, duplex LC'],['Power','≈ 1 W'],['Bail colour','Beige/black (SR convention)']],
  why:['Cheapest optical option for runs inside a building.','Pairs with aqua OM3/OM4 fibre.'],alternatives:[{option:'LR',tradeoff:'10 km on single-mode; more expensive.'},{option:'DAC',tradeoff:'Same rack only, no optics.'}],install:[CLEAN,'Insert until it clicks; close the bail to latch.',CAPS]},
 LR:{name:'SFP+/SFP28 LR · 1310 nm single-mode',family:'SFP28',img:'sfp-optic',summary:'A long-reach DFB laser module (1310 nm) for single-mode fibre.',
  specs:[['Standards','10GBASE-LR (802.3ae) / 25GBASE-LR (802.3cc)'],['Wavelength','1310 nm'],['Reach','10 km'],['Fibre','OS2 single-mode, duplex LC'],['Power','≈ 1–1.5 W'],['Bail colour','Blue (LR convention)']],
  why:['For links between buildings or across a campus.'],alternatives:[{option:'SR',tradeoff:'Cheaper but ≤ 400 m.'}],install:[CLEAN,'Too much power on very short links can saturate the receiver — check DOM Rx.',CAPS]},
 DAC:{...{name:'SFP28 DAC plug',family:'DAC' as const,img:'dac' as const},summary:CABLE_INFO['sfp28-dac'].summary,specs:CABLE_INFO['sfp28-dac'].specs,why:CABLE_INFO['sfp28-dac'].why,alternatives:CABLE_INFO['sfp28-dac'].alternatives,install:CABLE_INFO['sfp28-dac'].install},
 empty:{name:'Empty cage',family:'SFP',img:'sfp-optic',summary:'No module is seated: the cage cannot link until an optic or DAC is inserted.',specs:[['Status','no transceiver']],why:['Unused cages are left empty with a dust plug to save cost and power.'],alternatives:[{option:'Seat an optic or DAC',tradeoff:'Choose by distance: DAC in-rack, SR in-room, LR/CWDM4/FR4 across buildings.'}],install:['Keep the cage dust plug in until you insert a module.']},
 'CWDM4':{name:'QSFP28 100G-CWDM4 (Meta CWDM4-OCP)',family:'QSFP28',img:'qsfp-optic',summary:'A 100 Gb/s module that multiplexes four wavelengths onto one pair of single-mode fibres.',
  specs:[['Standard','100G CWDM4 MSA; Meta\'s 100G-CWDM4-OCP (OCP) relaxes reach to 500 m and temperature range for cost'],['Wavelengths','1271 / 1291 / 1311 / 1331 nm × 25G'],['Reach',`${qs('CWDM4').reachM} m (OCP) · 2 km (MSA)`],['Fibre','OS2, duplex LC'],['Power','≈ 3.5 W']],
  why:['Meta standardised on duplex single-mode in the data center so one fibre plant carries 100G today and 200/400G FR4 later.','Only two fibres per link instead of eight for SR4/PSM4.'],alternatives:[{option:'100G-SR4',tradeoff:'Cheaper optic but 8 multimode fibres and ≤ 100 m.'},{option:'100G-PSM4',tradeoff:'Parallel single-mode, 8 fibres, 500 m.'}],install:[CLEAN,POLARITY,CAPS]},
 'SR4':{name:'QSFP28 100GBASE-SR4',family:'QSFP28',img:'qsfp-optic',summary:'A 100 Gb/s short-reach parallel optic: four 25G lanes on eight multimode fibres.',
  specs:[['Standard','100GBASE-SR4 (IEEE 802.3bm)'],['Wavelength','850 nm'],['Reach','100 m OM4 / 70 m OM3'],['Connector','MPO-12 (male, pinned)'],['Power','≈ 2.5 W'],['Breakout','4 × 25GBASE-SR']],
  why:['Lowest-cost 100G optic for short links; can break out to four 25G servers.'],alternatives:[{option:'CWDM4',tradeoff:'Duplex single-mode, longer reach.'}],install:[CLEAN,'Use female MPO cords and Type B polarity.',CAPS]},
 'PSM4':{name:'QSFP28 100G-PSM4',family:'QSFP28',img:'qsfp-optic',summary:'A 100 Gb/s parallel single-mode optic: 4 × 25G on eight fibres at 1310 nm.',
  specs:[['Standard','100G PSM4 MSA'],['Wavelength','1310 nm'],['Reach','500 m'],['Connector','MPO-12 APC'],['Power','≈ 3 W']],
  why:['Cheaper than CWDM4 (no wavelength mux) where fibre count is not a concern; supports 4 × 25G breakout.'],alternatives:[{option:'CWDM4',tradeoff:'Two fibres, longer reach.'}],install:[CLEAN,'APC MPO only.',CAPS]},
 'FR4-200':{name:'QSFP56 200GBASE-FR4',family:'QSFP56',img:'qsfp-optic',summary:'A 200 Gb/s module: four 50G PAM4 wavelengths on one pair of single-mode fibres.',
  specs:[['Standard','200GBASE-FR4 (IEEE 802.3bs); OCP 200G-FR4 contributed by Meta'],['Wavelengths','CWDM 1271–1331 nm × 50G PAM4'],['Reach','2 km'],['Fibre','OS2, duplex LC'],['Power','≈ 6 W (typical, illustrative)']],
  why:['Meta deployed 200G-FR4 at scale for its 200G fabrics (Minipack2 / Wedge 400 generation) on the same duplex single-mode plant as CWDM4.'],alternatives:[{option:'200G DAC',tradeoff:'Same rack only.'},{option:'CWDM4',tradeoff:'Fits the same cage at 100G.'}],install:[CLEAN,POLARITY,CAPS]},
 'FR4-400':{name:'QSFP-DD 400GBASE-FR4',family:'QSFP-DD',img:'qsfp-optic',summary:'A 400 Gb/s module: four 100G PAM4 wavelengths on one pair of single-mode fibres.',
  specs:[['Standard','400GBASE-FR4 (IEEE 802.3cu); Meta 400G-FR4 OCP spec'],['Wavelengths','CWDM 1271–1331 nm × 100G PAM4'],['Reach','2 km'],['Fibre','OS2, duplex LC'],['Power','≈ 10–12 W']],
  why:['Keeps the duplex single-mode plant while quadrupling capacity over 100G.'],alternatives:[{option:'400G-DR4',tradeoff:'Cheaper, parallel fibre, breakout to 4×100G; 500 m.'}],install:[CLEAN,POLARITY,'Expect a hot module: keep fans and airflow healthy.',CAPS]},
 'DR4-400':{name:'QSFP-DD 400GBASE-DR4',family:'QSFP-DD',img:'qsfp-optic',summary:'A 400 Gb/s parallel single-mode optic: four 100G PAM4 lanes on eight fibres.',
  specs:[['Standard','400GBASE-DR4 (IEEE 802.3bs)'],['Wavelength','1311 nm'],['Reach','500 m'],['Connector','MPO-12 APC'],['Breakout','4 × 100G-DR (duplex LC)'],['Power','≈ 10 W']],
  why:['400G spine/fabric links that also need to break out to four 100G ports.'],alternatives:[{option:'400G-FR4',tradeoff:'Two fibres and 2 km; no breakout.'}],install:[CLEAN,'APC MPO only; check breakout cassette polarity.',CAPS]},
 ...Object.fromEntries((['LX','ZX','ER','ZR','CWDM4-2K','LR4','ER4L','ZR4','DR1','FR1','BIDI40','BIDI100','SR8-400','LR4-400','ZR-400','2xSR4-800','2xVR4-800','2xDR4-800','DR8-800','2xFR4-800','DR8-1600','GPON-OLT','GPON-ONT','XGSPON-OLT','XGSPON-ONU','SR4-40','LR4-40','LR1','ZRP-400','SR4-BO','DR4-BO','T1G','T10G','BX25-U','BX25-D','CWDM10','CWDM25','DWDM10T','DWDM25T'] as const).map(k=>[k,modFromSpec(k)])) as Record<'LX'|'ZX'|'ER'|'ZR'|'CWDM4-2K'|'LR4'|'ER4L'|'ZR4'|'DR1'|'FR1'|'BIDI40'|'BIDI100'|'SR8-400'|'LR4-400'|'ZR-400'|'2xSR4-800'|'2xVR4-800'|'2xDR4-800'|'DR8-800'|'2xFR4-800'|'DR8-1600'|'GPON-OLT'|'GPON-ONT'|'XGSPON-OLT'|'XGSPON-ONU'|'SR4-40'|'LR4-40'|'LR1'|'ZRP-400'|'SR4-BO'|'DR4-BO'|'T1G'|'T10G'|'BX25-U'|'BX25-D'|'CWDM10'|'CWDM25'|'DWDM10T'|'DWDM25T',ModInfo>,
 'DAC40':{name:'QSFP+ 40G DAC plug',family:'DAC',img:'dac',summary:CABLE_INFO['qsfp28-dac'].summary,specs:[['Rate','40 Gb/s (4 × 10G)'],['Reach',`≤ ${QSFP_OPTICS.DAC40.reachM} m passive (40GBASE-CR4)`]],why:['Cheapest 40G link inside a rack.'],alternatives:[],install:CABLE_INFO['qsfp28-dac'].install},
 'AEC400':{name:'400G AEC end',family:'DAC',img:'dac',summary:CABLE_INFO['qsfpdd-aec'].summary,specs:CABLE_INFO['qsfpdd-aec'].specs,why:CABLE_INFO['qsfpdd-aec'].why,alternatives:[],install:CABLE_INFO['qsfpdd-aec'].install},
 'AEC800':{name:'800G AEC end',family:'DAC',img:'dac',summary:CABLE_INFO['osfp-aec'].summary,specs:CABLE_INFO['osfp-aec'].specs,why:CABLE_INFO['osfp-aec'].why,alternatives:[],install:CABLE_INFO['osfp-aec'].install},
 'AOC400':{name:'400G AOC end',family:'AOC',img:'aoc',summary:CABLE_INFO['qsfpdd-4x100g-aoc'].summary,specs:CABLE_INFO['qsfpdd-4x100g-aoc'].specs,why:CABLE_INFO['qsfpdd-4x100g-aoc'].why,alternatives:[],install:CABLE_INFO['qsfpdd-4x100g-aoc'].install},
 'DAC800':{name:'OSFP 800G DAC plug',family:'DAC',img:'dac',summary:CABLE_INFO['osfp-dac'].summary,specs:CABLE_INFO['osfp-dac'].specs,why:CABLE_INFO['osfp-dac'].why,alternatives:CABLE_INFO['osfp-dac'].alternatives,install:CABLE_INFO['osfp-dac'].install},
 'DAC100':{name:'QSFP28 100G DAC plug',family:'DAC',img:'dac',summary:CABLE_INFO['qsfp28-dac'].summary,specs:CABLE_INFO['qsfp28-dac'].specs,why:CABLE_INFO['qsfp28-dac'].why,alternatives:CABLE_INFO['qsfp28-dac'].alternatives,install:CABLE_INFO['qsfp28-dac'].install},
 'DAC200':{name:'QSFP56 200G DAC plug',family:'DAC',img:'dac',summary:CABLE_INFO['qsfp56-dac'].summary,specs:CABLE_INFO['qsfp56-dac'].specs,why:CABLE_INFO['qsfp56-dac'].why,alternatives:CABLE_INFO['qsfp56-dac'].alternatives,install:CABLE_INFO['qsfp56-dac'].install},
 'DAC400':{name:'QSFP-DD 400G DAC plug',family:'DAC',img:'dac',summary:CABLE_INFO['qsfpdd-dac'].summary,specs:CABLE_INFO['qsfpdd-dac'].specs,why:CABLE_INFO['qsfpdd-dac'].why,alternatives:CABLE_INFO['qsfpdd-dac'].alternatives,install:CABLE_INFO['qsfpdd-dac'].install},
 'QSA28-SR':{...modFromSpec('QSA28-SR'),why:['Lets one 100G QSFP28 port serve a single 25G SFP28 peer: the QSA28 adapter carries a 25G-SR SFP28 and the port runs one lane at 25G.','The port must be set to that speed (NX-OS `speed 25000`; Junos channelizes the port).'],alternatives:[{option:'100G-SR4 + MPO→4×LC harness with breakout',tradeoff:'Serves four 25G peers from one port.'},{option:'Use a native SFP28 port',tradeoff:'No adapter, no speed config.'}]},
 /* v42 engine kinds (net/optics catalogue) */'SR4-200':modFromSpec('SR4-200'),'DR4-200':modFromSpec('DR4-200'),'SR42-400':modFromSpec('SR42-400'),'SR4-400':modFromSpec('SR4-400'),'VR4-400':modFromSpec('VR4-400'),'DR4-400R':modFromSpec('DR4-400R'),'DR4P-400':modFromSpec('DR4P-400'),'XDR4-400':modFromSpec('XDR4-400'),'2xFR4-400':modFromSpec('2xFR4-400'),'SR8-800':modFromSpec('SR8-800'),'VR8-800':modFromSpec('VR8-800'),'FR8-800':modFromSpec('FR8-800'),'2xLR4-800':modFromSpec('2xLR4-800'),'ZR-800':modFromSpec('ZR-800'),'ACC800':modFromSpec('ACC800'),'4WDM40':modFromSpec('4WDM40'),'2xDR4-800R':modFromSpec('2xDR4-800R'),'DR8-800R':modFromSpec('DR8-800R'),
 'QSA28-LR':{...modFromSpec('QSA28-LR'),why:['A 25G-LR SFP28 in a QSA28 adapter: one 25G single-mode link from a QSFP28 port (10 km).','Set the port speed to 25000.']},
 'AOC100':{name:'QSFP28 100G AOC end',family:'AOC',img:'aoc',summary:CABLE_INFO['qsfp28-aoc'].summary,specs:CABLE_INFO['qsfp28-aoc'].specs,why:CABLE_INFO['qsfp28-aoc'].why,alternatives:CABLE_INFO['qsfp28-aoc'].alternatives,install:CABLE_INFO['qsfp28-aoc'].install},
};

const CONN:Record<string,{name:string;family:ConnectorFamily;img:ConnectorImg}>={
 RJ45:{name:'RJ-45 (8P8C) copper jack',family:'RJ45',img:'rj45'},management:{name:'RJ-45 management jack',family:'RJ45',img:'rj45'},
 'SFP':{name:'SFP cage (1 Gb/s)',family:'SFP',img:'sfp-optic'},'SFP+':{name:'SFP+ cage (10 Gb/s)',family:'SFP',img:'sfp-optic'},SFP28:{name:'SFP28 cage (10/25 Gb/s)',family:'SFP28',img:'sfp-optic'},
 QSFP:{name:'QSFP28 cage (legacy)',family:'QSFP28',img:'qsfp-optic'},QSFP28:{name:'QSFP28 cage (100 Gb/s)',family:'QSFP28',img:'qsfp-optic'},QSFP56:{name:'QSFP56 cage (200 Gb/s)',family:'QSFP56',img:'qsfp-optic'},'QSFP-DD':{name:'QSFP-DD cage (400 Gb/s)',family:'QSFP-DD',img:'qsfp-optic'},
 LC:{name:'LC duplex adapter',family:'LC',img:'lc-duplex'},'QSFP+':{name:'QSFP+ cage (40 Gb/s)',family:'QSFP28',img:'qsfp-optic'},PON:{name:'GPON PON port (SC/APC)',family:'LC',img:'lc-duplex'},OSFP:{name:'OSFP cage (800 Gb/s)',family:'QSFP-DD',img:'qsfp-optic'},OSFP1600:{name:'OSFP cage (1.6 Tb/s twin-port)',family:'QSFP-DD',img:'qsfp-optic'},USB:{name:'USB port',family:'USB',img:'usb-c'},
};
/** Typical reach of an optic on its fibre in metres (DAC/AOC: cable reach). */
export function opticReachM(o:OpticKind,rateG?:number,fibre?:FibreKind):number|undefined{
 if(o==='empty')return;
 if(o==='SR'&&!fibre)return rateG&&rateG>10?100:400;
 return opticReachOn(o,fibre,rateG);
}

function role(b:Board,d:Device,port:string,p?:PhysicalPort):string[]{
 const out:string[]=[],c=p?.connector;
 if(d.kind==='patch')return [`A patch panel is the fixed, labelled end of structured cabling: a permanent trunk runs behind it and short patch cords connect in front, so moves and changes never disturb the trunk. Here ${port} is passed straight through to ${patchPartner(port)} (a passive through-run — no electronics, no speed or VLAN of its own).`];
 if(d.kind==='switch'){
  if(d.modelKey&&Object.hasOwn(META_SLOTS,d.modelKey)){
   const n=Number(port.slice(2));
   if(d.modelKey.startsWith('wedge'))out.push(n>=5&&n<=8?'On an OCP rack switch (RSW) this is a fabric uplink: one per plane, so traffic can leave the rack over four independent fabric switches (4-plane Clos design).':'On an OCP rack switch (RSW) this is a server downlink to a server NIC in the same rack.');
   else out.push('On an OCP modular fabric switch (FSW), each PIM cage terminates one rack switch or spine uplink; ports run SONiC and are named Ethernet0, Ethernet4, … by SerDes lane.');
  }else if(c==='RJ45')out.push(poeBudget(d)?'An access port: it connects one endpoint (PC, phone, AP) and can supply PoE power on the same cable.':'An access port for one wired endpoint.');
  else if(c==='SFP+'||c==='SFP28'||c?.startsWith('QSFP'))out.push(port.startsWith('Cu')?'A data cage that this lab historically named Cu*: it takes optics or DAC, not Cat6.':'An uplink/aggregation cage: higher speed than the access ports, it connects to other switches, routers or servers.');
 }
 if(d.kind==='server'){
  if(d.modelKey==='yosemite-v3')out.push('Yosemite V3 uses one OCP NIC 3.0 multi-host card: four Delta Lake server cards share this single port, each with its own PCIe link and MAC — fewer cables and switch ports per server.');
  else if(c==='management')out.push('The dedicated BMC/iDRAC/iLO management NIC: out-of-band access for power, console and firmware, separate from production traffic.');
  else out.push('A server NIC port: production traffic to the top-of-rack switch.');
 }
 if(d.kind==='router')out.push('A routed interface: it joins different IP networks (WAN/LAN) rather than extending one VLAN.');
 if(d.kind==='firewall')out.push('A firewall interface: traffic crossing it is inspected against security policy (zones).');
 if(d.kind==='ap')out.push('The AP\'s only wired port: it carries both data and PoE power from the switch.');
 if(d.kind==='phone')out.push('The phone\'s network port; the phone powers from PoE and can pass a PC through its second port.');
 if(d.kind==='workstation')out.push('The computer\'s Ethernet connection to its access switch.');
 return out;
}

function farOf(b:Board,e:Endpoint){const c=cableAt(b,e);if(!c)return;const f=opposite(c,e),fd=at(b,f.device);return fd?{c,f,fd}:undefined;}

/** A port (with or without a cable): what the jack/cage is, which module is seated and why, and what it connects to. */
export function explainEndpoint(board:Board,e:Endpoint):Explain{
 const d=at(board,e.device);
 if(!d)return {title:'Unknown port',summary:'This device is not on the board.',connector:{name:'—',family:'RJ45',img:'rj45'},specs:[],why:[],alternatives:[],install:[],warnings:['Device not found.']};
 if(d.kind==='power'){
  const p=powerProfile(d),shelf=d.modelKey==='orv3-power-shelf';
  return {title:`${d.name} · ORv3 ${shelf?'power shelf':'BBU shelf'}`,summary:shelf?'Rectifiers convert facility AC to 48 V DC and feed the rack\'s vertical busbar; every ORv3 sled blind-mates to it — no power cords.':'Lithium-ion battery modules on the 48 V busbar ride through utility outages until generators start.',
   connector:{name:'48 V DC busbar clip',family:'power',img:'busbar'},medium:'48 V DC busbar (Open Rack V3)',
   specs:[['Rack','Open Rack V3, 21-inch bay, 48 mm OpenU'],...(shelf?[['Capacity',`${p.psuCount} × ${p.psuW} W = ${p.psuCount*p.psuW/1000} kW (N+1: ${(p.psuCount-1)*p.psuW/1000} kW) — illustrative`] as [string,string]]:[['Role','Hold-up on AC loss (BBU)'] as [string,string]]),['Management','RS-485 / Modbus to the rack manager (not simulated)']],
   why:['A shared DC busbar removes per-server AC power supplies, cutting conversion losses and cords (OCP Open Rack).'],alternatives:[{option:'19-inch rack with A/B PDUs',tradeoff:'Each device has its own AC PSUs and two cords.'}],install:['Seat shelves fully so the rear clip engages the busbar; never hot-plug a shelf by its handles while energised without following the vendor procedure.'],warnings:d.power?[]:['Shelf is switched off: the busbar loses this shelf\'s capacity.']};
 }
 const p=physicalPortForSlot(d,e.port),jack:Jack|undefined=p?undefined:panelSpec(d).jacks.find(j=>j.label===e.port);
 const conn=p?.connector??jack?.conn,name=portDisplayName(d,e.port);void p;
 const base=CONN[conn??'']??{name:'Port',family:'RJ45' as const,img:'rj45' as const};
 const warnings:string[]=[],why=role(board,d,e.port,p),specs:[string,string][]=[['Port',name],['Connector',base.name]];
 if(jack&&!p){
  const console=/console/i.test(jack.label),usb=jack.type==='usb';
  return {title:`${d.name} · ${jack.label}`,summary:console?'The serial console: a direct CLI on the device even when the network is down.':usb?'A service USB port for images, recovery or a console adapter.':'An out-of-band management port, kept separate from production traffic.',
   connector:console?{name:'RJ-45 serial console',family:'console',img:'rj45'}:usb?{name:'USB',family:'USB',img:'usb-c'}:{name:'RJ-45 management',family:'RJ45',img:'rj45'},
   specs:console?[['Signal','RS-232, typically 9600 8N1 (Cisco/Arista), 115200 on many OCP/SONiC boxes'],['Cable','Rollover RJ-45 → DB9 or USB serial adapter']]:usb?[['Use','firmware/image, recovery, USB-console']]:[['Network','dedicated OOB management VLAN/network'],['Speed','1 Gb/s']],
   why:console?['When remote access fails (bad config, boot loop) the console is how you get back in.']:usb?['Field recovery without a network.']:['Separating management from production means you can still reach the box when the data plane is broken.'],
   alternatives:console?[{option:'Terminal server',tradeoff:'Remote console access to many devices.'}]:[],install:console?['Use a rollover (Cisco) cable — a normal Ethernet patch cord will not work.','Set the terminal speed to match the device.']:['Connect to the OOB management switch, never to a production access port.'],warnings:[]};
 }
 const st=ports(d).includes(e.port)?portStat(board,d,e.port):undefined,optic=p&&!['RJ45','management','USB','LC'].includes(p.connector)&&d.kind!=='patch'?portOptic(d,e.port):undefined;
 const rate=portMaxRate(d,e.port);specs.push(['Max rate',rateLabel(rate)]);
 if(optic)specs.push(['Seated module',transceivers[optic].label]);
 if(st&&poeBudget(d)&&p?.connector==='RJ45')specs.push(['PoE budget',`${poeBudget(d)} W per switch (802.3af 15.4 W · at 30 W · bt 60/90 W per port at the PSE)`]);
 if(optic==='empty')warnings.push(`${name} has no module: seat an optic or DAC before cabling.`);
 const far=farOf(board,e);
 if(far){
  const ld=linkDetail(board,far.c);
  why.push(`Connected to ${far.fd.name} ${portDisplayName(far.fd,far.f.port)} with ${CABLE_TYPES[far.c.type??(far.c.media==='fiber'?'om4-lc-lc':'cat6-ethernet')].label}.`);
  if(!ld.up)warnings.push(ld.reason);
  if(st?.dom&&st.dom.status!=='ok')warnings.push(`Optical receive level ${st.dom.rx} dBm is ${st.dom.status==='los'?'loss of signal':st.dom.status==='low'?'below the warning threshold':'above the warning threshold'}.`);
  if(st?.poe?.status==='delivering')specs.push(['PoE delivered',`${st.poe.watts} W (class ${st.poe.cls})`]);
 }else why.push('No cable yet.');
 if(!deviceOnline(d)&&d.kind!=='patch')warnings.push(`${d.name} is powered off or has no seated PSU.`);
 const fits=conn==='RJ45'?['Cat6 for 1 Gb/s; Cat6A for 10GBASE-T or high-power PoE']:conn==='SFP+'?['SR + OM4 (≤ 300–400 m)','LR + OS2 (10 km)']:conn==='SFP28'?['SFP28 DAC in-rack','SR + OM4 (≤ 100 m @25G)','LR + OS2']:conn&&cageClass(d,e.port)?['DAC in-rack',`${CAGE_RATE[cageClass(d,e.port)!]}G FR4/CWDM4 on duplex OS2`,'SR4/DR4 on MPO-12']:conn==='LC'?['OM4 or OS2 LC jumper — match the trunk behind the panel']:[];
 return {title:`${d.name} · ${name}`,summary:`${base.name} on ${d.name}${optic&&optic!=='empty'?` with ${transceivers[optic].short} seated`:''}.`,connector:base,medium:optic&&optic!=='empty'?OPTIC_INFO[optic].name:undefined,specs,why:why.length?why:['A data port on this device.'],alternatives:fits.map(f=>({option:f,tradeoff:'Fits this port as modelled.'})),install:conn==='RJ45'?['Use a cable rated for the speed and PoE class.',LABEL]:conn==='LC'?[CLEAN,POLARITY,CAPS]:[CLEAN,'Seat modules until they click; close the bail.',CAPS,LABEL],warnings};
}

/** The whole link end to end. */
export function explainCable(board:Board,cableId:string):Explain{
 const c=board.cables.find(x=>x.id===cableId);
 if(!c)return {title:'Unknown cable',summary:'This cable is not on the board.',connector:{name:'—',family:'RJ45',img:'rj45'},specs:[],why:[],alternatives:[],install:[],warnings:['Cable not found.']};
 const type:CableType=c.type??(c.media==='fiber'?'om4-lc-lc':'cat6-ethernet'),info=CABLE_INFO[type],x=at(board,c.a.device),y=at(board,c.b.device);
 const ld=linkDetail(board,c),warnings:string[]=[];if(!ld.up)warnings.push(ld.reason);
 const problem=cableCompatibilityProblem(board,c);if(problem&&problem!==ld.reason)warnings.push(problem);
 const specs:[string,string][]=[...info.specs];
 const st=x?portStat(board,x,c.a.port):undefined;
 if(st){specs.unshift(['Negotiated speed',st.state==='up'?st.speedLabel:'link down']);if(st.lengthM!==undefined)specs.unshift(['Length (modelled)',`${st.lengthM} m`]);}
 const ends=[[x,c.a],[y,c.b]] as const;
 const optics=ends.map(([d,e])=>d&&d.kind!=='patch'&&!['RJ45','management'].includes(physicalPortForSlot(d,e.port)?.connector??'')?portOptic(d,e.port):undefined);
 const why=[`${x?.name??'?'} ${x?portDisplayName(x,c.a.port):c.a.port} ↔ ${y?.name??'?'} ${y?portDisplayName(y,c.b.port):c.b.port}.`,...info.why];
 const sameRack=Boolean(x?.rack&&x.rack===y?.rack);
 if(info.family==='DAC')why.push(sameRack?'Both ends are in the same rack — exactly where a DAC is the right choice.':'The ends are in different racks: a DAC this long is unusual — fibre with optics is the normal choice.');
 else if(info.family==='LC'||info.family==='MPO')why.push(sameRack?'Both ends are in one rack; a DAC would also work if both cages support it.':'The ends are in different racks/rows, so fibre is the right medium.');
 // Copper cables: a copper SFP (1000BASE-T / 10GBASE-T) is a transceiver too, but its reach is the twisted-pair channel —
 // never show an optic (SR/LR) reach on a Cat6; an optical module at a copper end is the fault itself.
 const copper=CABLE_TYPES[type].media==='copper'&&CABLE_TYPES[type].material==='copper'&&/^cat/.test(type);
 const o=copper?undefined:optics.find(v=>v&&v!=='empty');
 if(copper){const cu=optics.find(v=>v==='T1G'||v==='T10G');if(cu)specs.push(['Copper transceiver',`${transceivers[cu].short} (${cu==='T1G'?'1000BASE-T, 100 m':'10GBASE-T SFP+, ≈ 30 m on Cat6A'})`]);}
 if(o){const reach=opticReachM(o,st?st.speed/1000:undefined);if(reach!==undefined){specs.push(['Optic reach',`${reach} m (${transceivers[o].short})`]);if(st?.lengthM&&st.lengthM>reach)warnings.push(`Modelled length ${st.lengthM} m exceeds the ${reach} m reach of ${transceivers[o].short}.`);}}
 if(!copper&&optics[0]&&optics[1]&&optics[0]!==optics[1]&&optics[0]!=='empty'&&optics[1]!=='empty'&&!(qsaInner(optics[0])===optics[1]||qsaInner(optics[1])===optics[0]))warnings.push(`The two ends carry different modules (${transceivers[optics[0]].short} vs ${transceivers[optics[1]].short}): optics must match at both ends.`);
 if(x?.kind==='patch'||y?.kind==='patch')why.push('One end lands on a patch panel: the panel passes light through to its paired adapter and the trunk behind it.');
 // Construction detail (jacket rating, AWG, shielding, OD, bend radius, connector gender/polish).
 for(const [k,v] of cableSpecLines(type))if(!['Standard','Note','Max length'].includes(k))specs.push([k,v]);
 const lm=(c as {lengthM?:number}).lengthM,awg=lm!==undefined?dacAwg(type,lm):undefined;if(awg)specs.push(['Gauge at this length',`${awg} AWG (${lm} m)`]);
 return {title:`${info.name}`,summary:info.summary,connector:{name:info.name,family:info.family,img:info.img},medium:info.medium,specs,why,alternatives:info.alternatives,install:info.install,warnings};
}

/** The seated optic/DAC itself (undefined for RJ-45, LC panel or management ports). */
export function explainModule(board:Board,e:Endpoint):Explain|undefined{
 const d=at(board,e.device);if(!d||d.kind==='patch')return;
 const p=physicalPortForSlot(d,e.port);if(!p||['RJ45','management','USB','LC','bay'].includes(p.connector))return;
 const o=portOptic(d,e.port),info=OPTIC_INFO[o],warnings:string[]=[];
 const cls=cageClass(d,e.port);
 if(o==='empty')warnings.push('Empty cage: no link is possible until a module is seated.');
 if(cls&&!isQsfpOptic(o)&&o!=='empty')warnings.push(`${transceivers[o].short} is an SFP-class setting in a ${cls} cage (legacy lab default) — real QSFP cages take QSFP modules or QSA adapters.`);
 if(!cls&&isQsfpOptic(o))warnings.push(`${transceivers[o].short} is a QSFP module but ${portDisplayName(d,e.port)} is an ${p.connector} cage.`);
 const far=farOf(board,e);
 if(far&&far.fd.kind!=='patch'){const fo=portOptic(far.fd,far.f.port);if(fo!==o)warnings.push(`Far end ${far.fd.name} has ${transceivers[fo].short}: both ends need the same module type.`);}
 const st=ports(d).includes(e.port)?portStat(board,d,e.port):undefined;
 const specs:[string,string][]=[...info.specs];if(st?.dom)specs.push(['DOM now',`Tx ${st.dom.tx} dBm · Rx ${st.dom.rx} dBm · ${st.dom.temp} °C (simulated)`]);
 return {title:`${info.name} in ${portTitle(d,e.port)}`,summary:info.summary,connector:{name:info.name,family:info.family,img:info.img},medium:isQsfpOptic(o)?CABLE_INFO[QSFP_OPTICS[o].cable].medium:o==='SR'?CABLE_INFO['om4-lc-lc'].medium:o==='LR'?CABLE_INFO['os2-lc-lc'].medium:undefined,specs,why:[...info.why,`It sits in ${realPortName(d,e.port)} (${p.connector}), which ${cls?`runs natively at ${CAGE_RATE[cls]} Gb/s`:`runs at up to ${rateLabel(portMaxRate(d,e.port))}`}.`],alternatives:info.alternatives,install:info.install,warnings};
}
