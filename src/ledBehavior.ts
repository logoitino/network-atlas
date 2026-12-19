/* LED behaviour from vendor LED tables (hardware installation guides / UniFi LED reference), shared by the 2D
   faceplate, the 3D chassis and Anatomy:
   - port activity blink rate driven by the engine's per-port counters (utilisation %), not a free-running timer;
   - link colour by speed where the vendor encodes speed (UniFi 10/100 amber, Etherlighting by speed);
   - STATUS / SYS boot sequences per family with typical durations (power-on → POST → OS load → ready);
   - UniFi status ring/LED states (factory default, initialising, upgrading, adopted, locating, isolated).
   Durations are typical boot times from vendor guides and field measurements (approximate; scale them for UI). */
import type {Device} from './board.ts';
import {panelSpec} from './panels.ts';

export type LedColour='off'|'green'|'amber'|'red'|'blue'|'white';
export type LedPattern={colour:LedColour;/** Blink frequency (Hz); 0 = steady. */hz:number;/** Second colour for alternating patterns. */alt?:LedColour;meaning:string};
export type LedFamily='cisco'|'arista'|'juniper'|'aruba'|'unifi'|'nvidia'|'meta'|'generic';

export function ledFamily(d:Pick<Device,'kind'|'modelKey'|'reference'>):LedFamily{return familyOfBrand(panelSpec(d).brand);}
/** LED family from a faceplate brand string. */
export function familyOfBrand(brand:string):LedFamily{
 const b=brand.toLowerCase();
 return /cisco|meraki/.test(b)?'cisco':/arista/.test(b)?'arista':/juniper/.test(b)?'juniper':/aruba|hpe/.test(b)?'aruba':/ubiquiti/.test(b)?'unifi':/nvidia|mellanox/.test(b)?'nvidia':/meta|ocp|facebook/.test(b)?'meta':'generic';
}

/** Activity blink rate from port utilisation (%): a PHY LED stretcher flickers faster as frames arrive more often.
    0 % → steady (link only); ~0.1 % → 2 Hz; 1 % → 4 Hz; ≥ 50 % → 12 Hz (looks near-solid flicker). */
export function activityHz(utilPct:number):number{
 if(!(utilPct>0.02))return 0;
 return Math.round(Math.min(12,2+3.2*Math.log10(1+utilPct*10))*10)/10;
}

/** Link LED colour for a port at a speed (Mb/s), per vendor convention. */
export function linkColour(f:LedFamily,speedMbps:number):{colour:LedColour;meaning:string}{
 if(f==='unifi'){if(speedMbps<1000)return {colour:'amber',meaning:'10/100 Mb/s link (amber)'};if(speedMbps>1000)return {colour:'blue',meaning:`${speedMbps>=10000?'10 G':'2.5/5 G'} link (Etherlighting speed colour)`};return {colour:'green',meaning:'1 Gb/s link'};}
 if(f==='juniper'&&speedMbps<1000)return {colour:'green',meaning:'10/100 Mb/s link (EX status LED in speed mode shows one blink per speed step)'};
 return {colour:'green',meaning:`Link up at ${speedMbps>=1000?`${speedMbps/1000} G`:`${speedMbps} M`}`};
}
/** The port's link LED for a state, per vendor LED table (QA40):
    - up: link colour by speed, blinking with activity;
    - cable in but no carrier: OFF on Catalyst / Juniper / Aruba / Arista / UniFi (amber is reserved for faults);
    - err-disabled, STP blocking or a fault: amber;
    - administratively down: Catalyst/Juniper off, Arista yellow, Nexus amber (also amber when the cage is empty);
    - device unpowered: off. */
export function portLinkLed(f:LedFamily,model:string,state:'up'|'down'|'disabled'|'notconnect'|'off',o:{speed?:number;util?:number;reason?:string;emptyCage?:boolean}={}):LedPattern{
 const nexus=/nexus|N9K-/i.test(model);
 if(state==='up')return {...linkColour(f,o.speed||1000),hz:activityHz(o.util??0)};
 if(state==='off')return {colour:'off',hz:0,meaning:'Device unpowered'};
 if(state==='disabled')return nexus?{colour:'amber',hz:0,meaning:'Port disabled (Nexus: amber)'}:disabledPort(f);
 const why=o.reason??'';
 // v49 A136 (Cisco Catalyst 9300 HIG, STAT mode): solid amber = not forwarding (disabled by management, address violation /
 // err-disable, or STP); blinking amber = STP-blocked, only receiving control frames; alternating green-amber = link fault.
 if(f==='cisco'&&!nexus){
  if(/link fault|error frame|crc|excessive (collisions|errors)/i.test(why))return {colour:'amber',alt:'green',hz:1,meaning:'Link fault: error frames affecting connectivity (alternating green-amber)'};
  if(/blocking|stp/i.test(why))return {colour:'amber',hz:1,meaning:'STP blocked, only receiving control frames (blinking amber)'};
  if(/err-disabled|BPDU|violation|fault/i.test(why))return {colour:'amber',hz:0,meaning:'Not forwarding: err-disabled / address violation (solid amber)'};
 }
 if(/err-disabled|blocking|BPDU|violation|fault/i.test(why))return {colour:'amber',hz:0,meaning:/blocking/i.test(why)?'STP blocking (amber)':'Err-disabled / port fault (amber)'};
 if(nexus&&o.emptyCage)return {colour:'amber',hz:0,meaning:'No transceiver in the cage (Nexus: amber)'};
 return {colour:'off',hz:0,meaning:state==='down'?'Cable in, no link (LED off)':'No link'};
}
/** Catalyst access switches have ONE bi-colour LED per port whose meaning follows the MODE button (STAT by default). */
export const singlePortLed=(model:string)=>/catalyst/i.test(model);
/** Port LED when the port is administratively disabled. */
export function disabledPort(f:LedFamily):LedPattern{
 // Cisco Catalyst: off = no link or administratively shut down (amber = STP blocking); Arista: yellow = disabled in software.
 return f==='arista'?{colour:'amber',hz:0,meaning:'Port disabled in software (Arista: yellow)'}:{colour:'off',hz:0,meaning:'No link or administratively shut down'};
}

/** Boot phases of the system/status LED, in order, with typical durations (ms). */
export const BOOT_SEQUENCE:Record<LedFamily,{phase:string;led:LedPattern;ms:number}[]>={
 cisco:[{phase:'power-on',led:{colour:'amber',hz:0,meaning:'Receiving power, hardware initialising'},ms:5_000},{phase:'POST',led:{colour:'green',hz:1,meaning:'Power-on self test / ROMMON'},ms:60_000},{phase:'IOS XE load',led:{colour:'green',hz:1,meaning:'Loading IOS XE packages'},ms:180_000},{phase:'ready',led:{colour:'green',hz:0,meaning:'System operating normally'},ms:0}],
 /* v49 A144: the Arista QSG documents only "Status blinking green — system is powering up" (no amber boot phases) */
 arista:[{phase:'power-up',led:{colour:'green',hz:1,meaning:'Status blinking green: system powering up (Aboot, then EOS)'},ms:160_000},{phase:'ready',led:{colour:'green',hz:0,meaning:'Status green: operating normally'},ms:0}],
 juniper:[{phase:'power-on',led:{colour:'amber',hz:0,meaning:'ALM/SYS initialising'},ms:10_000},{phase:'loader',led:{colour:'green',hz:1,meaning:'SYS blinking green: Junos booting'},ms:200_000},{phase:'ready',led:{colour:'green',hz:0,meaning:'SYS steady green: Junos running'},ms:0}],
 aruba:[{phase:'power-on',led:{colour:'amber',hz:0,meaning:'HLTH amber: self test'},ms:15_000},{phase:'AOS-CX boot',led:{colour:'green',hz:1,meaning:'HLTH blinking green: booting'},ms:150_000},{phase:'ready',led:{colour:'green',hz:0,meaning:'HLTH solid green: normal'},ms:0}],
 unifi:[{phase:'power-on',led:{colour:'white',hz:0,meaning:'Steady white during power-up'},ms:5_000},{phase:'initialising',led:{colour:'white',hz:2,meaning:'Flashing white: initialising'},ms:60_000},{phase:'ready',led:{colour:'blue',hz:0,meaning:'Steady blue: adopted and running'},ms:0}],
 nvidia:[{phase:'power-on',led:{colour:'amber',hz:0,meaning:'Status amber: BIOS/ONIE'},ms:30_000},{phase:'Cumulus boot',led:{colour:'green',hz:1,meaning:'Status blinking green: NOS loading'},ms:120_000},{phase:'ready',led:{colour:'green',hz:0,meaning:'Status green'},ms:0}],
 meta:[{phase:'power-on',led:{colour:'amber',hz:0,meaning:'BMC up, ONIE/host starting'},ms:20_000},{phase:'SONiC boot',led:{colour:'green',hz:1,meaning:'syncd and orchagent initialising SAI ASIC'},ms:150_000},{phase:'ready',led:{colour:'green',hz:0,meaning:'SYS green'},ms:0}],
 generic:[{phase:'power-on',led:{colour:'amber',hz:0,meaning:'Powering up'},ms:5_000},{phase:'booting',led:{colour:'green',hz:1,meaning:'Booting'},ms:90_000},{phase:'ready',led:{colour:'green',hz:0,meaning:'Running'},ms:0}],
};
/** v49 A141: Nexus 93180YC-FX3 STS LED (HIG): flashing amber = booting (normal), green = operational. */
export const NEXUS_BOOT:{phase:string;led:LedPattern;ms:number}[]=[{phase:'booting',led:{colour:'amber',hz:1,meaning:'STS flashing amber: the switch is booting up'},ms:180_000},{phase:'ready',led:{colour:'green',hz:0,meaning:'STS green: the switch is operational'},ms:0}];
export const isNexusModel=(model:string)=>/nexus|N9K-|93180|9336|9364/i.test(model);
/** Total boot time (ms) of a family. */
export const bootDurationMs=(f:LedFamily)=>BOOT_SEQUENCE[f].reduce((t,p)=>t+p.ms,0);
/** System LED `elapsedMs` after power-on (ready once the sequence completes). */
export function statusLedAt(d:Pick<Device,'kind'|'modelKey'|'reference'>,elapsedMs:number):{phase:string;led:LedPattern;progress:number}{
 const f=ledFamily(d),seq=isNexusModel(panelSpec(d).model)?NEXUS_BOOT:BOOT_SEQUENCE[f],total=seq.reduce((a,p)=>a+p.ms,0);let t=0;
 for(const p of seq){if(p.ms===0||elapsedMs<t+p.ms)return {phase:p.phase,led:p.led,progress:Math.min(1,Math.max(0,elapsedMs/total))};t+=p.ms;}
 return {phase:'ready',led:seq[seq.length-1].led,progress:1};
}

/** UniFi status LED / ring states (UniFi device LED reference). */
export type UnifiState='factory'|'initialising'|'upgrading'|'adopted'|'locating'|'isolated'|'disabled';
export const UNIFI_LED:Record<UnifiState,LedPattern>={
 factory:{colour:'white',hz:0,meaning:'Steady white: factory default, waiting to be adopted'},
 initialising:{colour:'white',hz:2,meaning:'Flashing white: initialising / booting'},
 upgrading:{colour:'white',hz:1,alt:'blue',meaning:'Alternating white/blue: firmware upgrade in progress — do not power off'},
 adopted:{colour:'blue',hz:0,meaning:'Steady blue: adopted, normal operation'},
 locating:{colour:'blue',hz:4,meaning:'Quickly flashing blue: locate (Identify) from the UniFi application'},
 isolated:{colour:'blue',hz:.5,meaning:'Steady blue with periodic flashing: isolated (no uplink / mesh)'},
 disabled:{colour:'off',hz:0,meaning:'LED disabled in the UniFi application (device still running)'},
};
/** UniFi state of a device from simple lab facts: unconfigured → factory, configured → adopted. */
export function unifiState(d:Device&{net?:unknown;unifi?:{adopted?:boolean;upgrading?:boolean;locate?:boolean}}):UnifiState{
 const u=d.unifi;if(!d.power)return 'disabled';if(u?.upgrading)return 'upgrading';if(u?.locate)return 'locating';
 return u?.adopted||d.net?'adopted':'factory';
}
/** Beacon / locator LED patterns. */
export const BEACON:Record<LedFamily,LedPattern>={
 cisco:{colour:'blue',hz:1,meaning:'BEACON blue: locator on (hw-module beacon on)'},arista:{colour:'blue',hz:2,meaning:'Locator LED flashing (locator-led)'},
 juniper:{colour:'blue',hz:1,meaning:'Chassis beacon (request chassis beacon)'},aruba:{colour:'blue',hz:1,meaning:'LOC LED (led locator on)'},
 unifi:UNIFI_LED.locating,nvidia:{colour:'blue',hz:1,meaning:'UID LED'},meta:{colour:'blue',hz:1,meaning:'UID / beacon LED'},generic:{colour:'blue',hz:1,meaning:'Locator'},
};
/** PoE port LED (vendor tables: green delivering, amber fault/denied, off none). */
export function poeLed(status:'delivering'|'denied'|'fault'|'disabled'|'none'|string,overBudget=false):LedPattern{
 if(status==='delivering')return overBudget?{colour:'amber',hz:1,meaning:'PoE budget exceeded'}:{colour:'green',hz:0,meaning:'Delivering PoE'};
 if(status==='denied'||status==='fault')return {colour:'amber',hz:1,meaning:'PoE fault / power denied'};
 if(status==='disabled')return {colour:'amber',hz:0,meaning:'PoE disabled on the port'};
 return {colour:'off',hz:0,meaning:'No powered device'};
}

/** CSS colours for LED colours (2D faceplate). */
export const LED_HEX:Record<LedColour,string>={off:'#141a1e',green:'#3fdc85',amber:'#f2a33a',red:'#ef4444',blue:'#4f8cff',white:'#f4f6f8'};
