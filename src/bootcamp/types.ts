/* Multi-Brand Live Bootcamp Bench types (v80):
   One persistent enterprise rack in front of the learner from Module 1 through the end,
   layering one networking fundamental at a time with brand-native CLI, Load & tweak,
   live checks, and "Start at any module" checkpointing. */
import type {Device} from '../board.ts';

export type BootcampBrand='cisco'|'arista'|'juniper'|'aruba';
export type BootcampTrackId='cisco-ccna'|'arista-ace-a'|'juniper-jncia'|'aruba-acsa';
export type BootcampLevel='associate'|'professional';

export type BootcampVerifySpec={
 id:string;
 label:string;
 /** 'ask' = reachability check (default); 'stp-root' = verify STP root election; 'ospf-nbrs' = verify FULL OSPF adjacencies */
 kind?:'ask'|'stp-root'|'ospf-nbrs';
 from:string; // device name on the rack (e.g. 'PC-1', 'CORE-SW1')
 to:string;   // device name or IP (e.g. 'SRV-1', '8.8.8.8', or min neighbor count)
 expect:'reach'|'block';
 /** optional live failure simulation (power off a device on a scratch copy to prove redundancy!) */
 powerOff?:string;
 /** optional link cuts on a scratch copy (e.g. force traffic across the LACP core bundle) */
 cutLinks?:[string,string][];
 why:string;
};

export type BootcampModuleSpec={
 id:string;
 index:number;
 title:string;
 domain:string;
 /** Instructor-style 2-3 sentence concept brief */
 concept:string;
 /** Why this fundamental matters in real networks */
 why:string;
 /** 2-4 crisp bullet takeaways */
 keyFacts:string[];
 /** Devices touched in this module (in learning order: Device #1 by hand, twin #2 Load & tweak) */
 focusDevices:string[];
 /** Live end-to-end verification tests for this module */
 verifies:BootcampVerifySpec[];
};

export type BootcampTrackSpec={
 id:BootcampTrackId;
 brand:BootcampBrand;
 brandLabel:string;
 certCode:string;
 title:string;
 level:BootcampLevel;
 osLabel:string;
 fhrpLabel:'HSRP'|'VRRP';
 minutes:number;
 summary:string;
 hardwareNote:string;
 modules:BootcampModuleSpec[];
};

export type BootcampBoardState={
 trackId:BootcampTrackId;
 moduleIdx:number;
};

export type BootcampTaskCheck={label:string;ok:boolean};
export type BootcampTask={
 deviceId:string;
 deviceName:string;
 role:string;
 mode:'by-hand'|'clone';
 cloneFromId?:string;
 cloneFromName?:string;
 title:string;
 say:string;
 target:Device;
 checks:BootcampTaskCheck[];
 done:boolean;
};

export type BootcampVerifyResult={
 id:string;
 label:string;
 ok:boolean;
 detail:string;
};
