/* Planner contract: request/plan types, the question list the UI renders, and per-tier defaults. */
import type {Board} from '../board.ts';
import type {BomLine,CableRow} from './kit.ts';
import {AP_RULE} from './wifi.ts';

export type NetworkTier='home'|'small-business'|'commercial'|'enterprise'|'data-center';
export type PlanRequest={tier:NetworkTier;/** How-to scenario to build instead of the plain tier design (src/planner/scenarios). */scenario?:import('./scenarios/index.ts').ScenarioId;users:number;wiredDevices?:number;wifi:boolean;voip:boolean;cameras?:number;servers:number;guestWifi?:boolean;redundancy:'none'|'basic'|'high';sites?:number;internetMbps?:number;budget?:'low'|'medium'|'high';vendor?:'cisco'|'juniper'|'aruba'|'meta-ocp'|'mixed'|'unifi'|'arista'|'fortinet'|'meraki';racks?:number;serversPerRack?:number;east_west_gbps?:number;/** Spare-port headroom for growth, % (default and minimum 20). */growthPct?:number;
 /** Wi-Fi client density (default normal) and the floor area to cover, m²: together they size the AP count (apCountFor). */wifiDensity?:'low'|'normal'|'high';floorAreaM2?:number;
 /** Server operating system for scenarios that build one ('windows' = Windows Server, PowerShell; default Linux). */server?:'linux'|'windows'};
export type PlanQuestion={id:keyof PlanRequest;label:string;help:string;kind:'number'|'boolean'|'choice';choices?:{value:string;label:string}[];min?:number;max?:number;default:unknown;tiers:NetworkTier[]};
export type PlanItem=BomLine;
export type Plan={title:string;summary:string;topology:string;rationale:string[];bom:PlanItem[];vlans:{id:number;name:string;subnet:string;gateway:string;purpose:string}[];cabling:CableRow[];config:string[];warnings:string[];scale:{maxUsers:number;uplinkGbps:number;oversubscription:string};board:Board;checks:{label:string;ok:boolean}[];/** 'rows' = 2D map laid out edge → core → distribution → access blocks; 'racks' = also mounted for the Data Center view. */layoutHint?:'rows'|'racks';/** Equipment advisor output for the same requirements: parts with why + alternatives, assumptions, limitations, tips. */equipment?:import('./advisor.ts').Recommendation;/** Ordered from-scratch build checklist with exact CLI per device. */buildGuide?:import('./guide.ts').BuildStep[];/** True when `board` is the factory-reset variant. */unconfigured?:boolean};

export const TIERS:{value:NetworkTier;label:string;blurb:string}[]=[
 {value:'home',label:'Home',blurb:'One flat LAN behind a gateway that does NAT, DHCP and firewalling; one PoE switch and one Wi-Fi AP.'},
 {value:'small-business',label:'Small business (5–50 users)',blurb:'Firewall with router-on-a-stick, PoE access switches, VLANs for data/voice/guest/management.'},
 {value:'commercial',label:'Commercial / branch (50–300)',blurb:'Collapsed core pair of L3 switches, PoE access, Wi-Fi coverage, voice, cameras, server VLAN, OSPF.'},
 {value:'enterprise',label:'Enterprise (300+ / multi-site)',blurb:'Three-tier core / distribution / access, firewall pair, server block, WAN to branch sites.'},
 {value:'data-center',label:'Data center',blurb:'Spine/leaf fabric: OCP SONiC RSW + fabric planes in Open Rack V3, or Nexus/QFX/CX leaf-spine.'},
];
const ALL:NetworkTier[]=['home','small-business','commercial','enterprise','data-center'];
const CAMPUS:NetworkTier[]=['home','small-business','commercial','enterprise'];
export const PLAN_QUESTIONS:PlanQuestion[]=[
 {id:'tier',label:'What kind of network?',help:'Sets the design pattern. Each tier has different defaults for redundancy, VLANs and hardware.',kind:'choice',choices:TIERS.map(t=>({value:t.value,label:t.label})),default:'small-business',tiers:ALL},
 {id:'users',label:'How many people use the network?',help:`Drives switch-port count, Wi-Fi AP count (about 1 AP per ${AP_RULE.perAp.normal} clients at ${AP_RULE.clientsPerUser} devices per person, so about 1 per ${Math.round(AP_RULE.perAp.normal/AP_RULE.clientsPerUser)} people — the planner's AP rule) and subnet sizes.`,kind:'number',min:1,max:20000,default:25,tiers:CAMPUS},
 {id:'wiredDevices',label:'Wired devices (desktops, printers)',help:'Wired ports needed on access switches. Leave equal to users when everyone has a desk PC.',kind:'number',min:0,max:20000,default:25,tiers:CAMPUS},
 {id:'wifi',label:'Wi-Fi coverage?',help:'Adds PoE-powered access points; APs need PoE+ from the access switch.',kind:'boolean',default:true,tiers:CAMPUS},
 {id:'guestWifi',label:'Guest Wi-Fi?',help:'A separate guest VLAN that reaches the internet but is blocked from internal subnets by an ACL.',kind:'boolean',default:true,tiers:CAMPUS},
 {id:'voip',label:'IP phones (VoIP)?',help:'Adds a voice VLAN so calls can be prioritised and phones get PoE.',kind:'boolean',default:true,tiers:CAMPUS},
 {id:'cameras',label:'Security cameras',help:'PoE IP cameras go on their own VLAN so video cannot be reached from user PCs.',kind:'number',min:0,max:2000,default:0,tiers:CAMPUS},
 {id:'growthPct',label:'Growth headroom (%)',help:'Spare ports to leave free for new desks and devices; at least 20 % is recommended.',kind:'number',min:20,max:200,default:20,tiers:CAMPUS},
 {id:'servers',label:'On-site servers',help:'File/app/DHCP servers. Commercial and larger plans put them in a server VLAN or server block.',kind:'number',min:0,max:500,default:1,tiers:CAMPUS},
 {id:'redundancy',label:'How much redundancy?',help:'none = cheapest, single points of failure; basic = dual uplinks / dual core; high = everything paired, including the firewall and fabric planes.',kind:'choice',choices:[{value:'none',label:'None'},{value:'basic',label:'Basic'},{value:'high',label:'High'}],default:'basic',tiers:ALL},
 {id:'sites',label:'Number of sites (HQ + branches)',help:'Branches get a router and a small PoE switch linked to HQ over a WAN circuit running OSPF.',kind:'number',min:1,max:20,default:1,tiers:['commercial','enterprise']},
 {id:'internetMbps',label:'Internet bandwidth (Mb/s)',help:'Used to check the firewall throughput class and the WAN uplink.',kind:'number',min:10,max:100000,default:1000,tiers:CAMPUS},
 {id:'budget',label:'Budget',help:'low prefers smaller models; high picks larger firewalls and faster rack switches.',kind:'choice',choices:[{value:'low',label:'Low'},{value:'medium',label:'Medium'},{value:'high',label:'High'}],default:'medium',tiers:ALL},
 {id:'vendor',label:'Preferred vendor',help:'Picks equivalent models from Cisco, Juniper, HPE Aruba, Arista or OCP open hardware where this lab models them.',kind:'choice',choices:[{value:'cisco',label:'Cisco'},{value:'juniper',label:'Juniper'},{value:'aruba',label:'HPE Aruba'},{value:'unifi',label:'Ubiquiti UniFi (home / SMB / commercial)'},{value:'arista',label:'Arista (campus / DC)'},{value:'meta-ocp',label:'OCP / SONiC'},{value:'mixed',label:'Mixed / no preference'}],default:'cisco',tiers:ALL},
 {id:'racks',label:'Server racks',help:'One rack switch (RSW/leaf) per rack. Each rack uplinks once to every fabric plane / spine.',kind:'number',min:1,max:40,default:4,tiers:['data-center']},
 {id:'serversPerRack',label:'Servers per rack',help:'Sets RSW downlink count, rack power draw and the oversubscription ratio.',kind:'number',min:1,max:40,default:8,tiers:['data-center']},
 {id:'east_west_gbps',label:'East-west traffic needed (Gb/s total)',help:'Server-to-server bandwidth across racks; compared with fabric capacity.',kind:'number',min:1,max:1000000,default:1600,tiers:['data-center']},
];

export function defaultRequest(tier:NetworkTier):PlanRequest{
 switch(tier){
  case 'home':return {tier,users:4,wiredDevices:2,wifi:true,voip:false,cameras:0,servers:0,guestWifi:true,redundancy:'none',sites:1,internetMbps:500,budget:'low',vendor:'mixed'};
  case 'small-business':return {tier,users:25,wiredDevices:25,wifi:true,voip:true,cameras:4,servers:1,guestWifi:true,redundancy:'basic',sites:1,internetMbps:500,budget:'medium',vendor:'cisco'};
  case 'commercial':return {tier,users:150,wiredDevices:150,wifi:true,voip:true,cameras:12,servers:4,guestWifi:true,redundancy:'basic',sites:1,internetMbps:1000,budget:'medium',vendor:'cisco'};
  case 'enterprise':return {tier,users:1200,wiredDevices:1200,wifi:true,voip:true,cameras:40,servers:12,guestWifi:true,redundancy:'high',sites:3,internetMbps:10000,budget:'high',vendor:'cisco'};
  case 'data-center':return {tier,users:0,wifi:false,voip:false,servers:32,redundancy:'high',racks:4,serversPerRack:8,east_west_gbps:1600,budget:'high',vendor:'cisco'};
 }
}
