import type {LabPage,Panel} from '../motion/workspaceHistory.ts';

/** Progressive left-to-right workspace order in the top bar:
 *  1. Network Builder (#1 primary hands-on workspace)
 *  2. Data Center (scale up: racks, rows, trays, optics, power & cooling)
 *  3. World (scale out: multi-site WAN & 3D city)
 *  4. Project Studio (real-world delivery: Plan, Floor Plans & Takeoff, Design, Materials, Build, Execute, Handover)
 *  5. Exam Center (prove mastery: CCNA, CCNP, JNCIA, Arista, CompTIA Network+)
 *  Note: `plans` lives inside `Project Studio` (and via `#plans` / ⌘K / mobile workspace picker) so it never crowds Network Builder. */
export const TOP_BAR_WORKSPACES:readonly LabPage[]=['network','datacenter','world','studio','exams'];

export function isWorkspaceActive(tabId:LabPage,activePage:LabPage):boolean{
 if(tabId==='studio')return activePage==='studio'||activePage==='plans';
 return activePage===tabId;
}

export type LearnMenuItem=
 |{id:string;label:string;kind:'page';page:LabPage}
 |{id:string;label:string;kind:'panel';panel:Panel}
 |{id:string;label:string;kind:'procedures'}
 |{id:string;label:string;kind:'builds'}
 |{id:string;label:string;kind:'bootcamp'}
 |{id:string;label:string;kind:'start'}
 |{id:string;label:string;kind:'look'}
 |{id:string;label:string;kind:'feedback'};

export type LearnMenuSection={stage:string;items:readonly LearnMenuItem[]};

/** Progressive 4-stage organization for the `Learn ▾` menu:
 *  01 Start & Guided Path -> 02 Hands-On Labs -> 03 Memorize & Reference -> 04 Certify & Settings. */
export const LEARN_SECTIONS:readonly LearnMenuSection[]=[
 {
  stage:'01 · Start & Guided Path',
  items:[
   {id:'visuals',label:'Visual Lab — Access/Trunk, NAT, STP, HSRP, ACL',kind:'page',page:'visuals'},
   {id:'bootcamp',label:'Live Bootcamp Bench — CCNA, Arista, Juniper, Aruba',kind:'bootcamp'},
   {id:'path',label:'Learning path (Day one → Expert)',kind:'panel',panel:'path'},
   {id:'career',label:'Career path',kind:'page',page:'career'},
   {id:'coach',label:'Ask Network Atlas — BGP, Home build & Q&A',kind:'panel',panel:'coach'},
  ],
 },
 {
  stage:'02 · Hands-On Labs & Practice',
  items:[
   {id:'builds',label:'Real-world builds — Bank, Airport, SD-WAN…',kind:'builds'},
   {id:'exercises',label:'Guided exercises',kind:'page',page:'exercises'},
   {id:'academy',label:'Troubleshooting Academy — fix real tickets',kind:'panel',panel:'academy'},
   {id:'protolab',label:'Protocol Lab — which protocol and why?',kind:'panel',panel:'protolab'},
   {id:'procedures',label:'Procedures library',kind:'procedures'},
   {id:'optics',label:'Optics & Fiber — modules, cables and speeds',kind:'page',page:'optics'},
  ],
 },
 {
  stage:'03 · Memorize & Reference',
  items:[
   {id:'drills',label:'Skill drills — unlimited repetition',kind:'panel',panel:'drills'},
   {id:'arcade',label:'Memory Arcade — mnemonics & recall games',kind:'page',page:'arcade'},
   {id:'handbook',label:'Field Handbook — tips from home to data center',kind:'panel',panel:'handbook'},
  ],
 },
 {
  stage:'04 · Certify & Settings',
  items:[
   {id:'ccna',label:'CCNA 200-301 Study Plan (Labs + Pop Quizzes)',kind:'panel',panel:'ccna'},
   {id:'exams',label:'Certification Exam Center (CCNA, CCNP & Arista)',kind:'page',page:'exams'},
   {id:'start',label:'Choose level / Start screen…',kind:'start'},
   {id:'look',label:'Appearance: switch light / dark',kind:'look'},
   {id:'feedback',label:'Report a bug / Feedback…',kind:'feedback'},
  ],
 },
];

export type TuckedPanel=
 |{kind:'workflow';label:string;step:string}
 |{kind:'focus';label:string;deviceId:string;port?:string;liveOpen:boolean}
 |{kind:'learn';label:string;panel:Panel}
 |{kind:'career';label:string}
 |{kind:'howto';label:string}
 |{kind:'exercise';label:string}
 |{kind:'planner';label:string}
 |{kind:'fail';label:string}
 |{kind:'ai';label:string}
 |{kind:'traffic';label:string}
 |{kind:'osi';label:string;from?:string;to?:string}
 |{kind:'path';label:string;from:string}
 |{kind:'inspect';label:string;deviceId:string}
 |{kind:'history';label:string}
 |{kind:'unifi';label:string;deviceId:string};

export type OpenPanelsSnapshot={
 tools:boolean;
 toolStep:string;
 toolStepLabel:string;
 focusDeviceId?:string;
 focusDeviceName?:string;
 focusPort?:string;
 liveOpen:boolean;
 learnHost:Panel|null;
 careerOpen:boolean;
 howtoOpen:boolean;
 guideOpen:boolean;
 hasExercise:boolean;
 plannerOpen:boolean;
 failOpen:boolean;
 aiOpen:boolean;
 trafficOpen:boolean;
 osiOpen:{from?:string;to?:string}|null;
 pathFrom?:string|null;
 inspectId?:string;
 inspectDeviceName?:string;
 historyOpen:boolean;
 unifiFor:string|null;
};

const LEARN_LABELS:Record<Panel,string>={
 path:'Learning path',
 protolab:'Protocol Lab',
 academy:'Troubleshooting Academy',
 handbook:'Field Handbook',
 drills:'Skill drills',
 coach:'Ask Network Atlas',
 ccna:'CCNA study plan',
};

/** Determines which open menu/drawer should be remembered on the 1-click "Resume" chip when clicking blank canvas tucks everything away without cancelling. */
export function pickTuckedPanel(s:OpenPanelsSnapshot):TuckedPanel|null{
 if(s.learnHost)return {kind:'learn',label:LEARN_LABELS[s.learnHost]??'Learning panel',panel:s.learnHost};
 if(s.careerOpen)return {kind:'career',label:'Career path'};
 if(s.howtoOpen)return {kind:'howto',label:'How-to guides'};
 if(s.guideOpen)return {kind:'exercise',label:s.hasExercise?'Guided exercise':'Guided exercises'};
 if(s.plannerOpen)return {kind:'planner',label:'Assistant'};
 if(s.failOpen)return {kind:'fail',label:'Failure lab'};
 if(s.aiOpen)return {kind:'ai',label:'AI job simulator'};
 if(s.trafficOpen)return {kind:'traffic',label:'Traffic generator'};
 if(s.osiOpen)return {kind:'osi',label:'OSI layers',from:s.osiOpen.from,to:s.osiOpen.to};
 if(s.pathFrom!==undefined&&s.pathFrom!==null)return {kind:'path',label:'Path inspector',from:s.pathFrom};
 if(s.inspectId)return {kind:'inspect',label:`Inspect tables${s.inspectDeviceName?` · ${s.inspectDeviceName}`:''}`,deviceId:s.inspectId};
 if(s.historyOpen)return {kind:'history',label:'History'};
 if(s.unifiFor)return {kind:'unifi',label:'UniFi Network',deviceId:s.unifiFor};
 if(s.focusDeviceId)return {kind:'focus',label:`${s.liveOpen?'CLI':'Configure'}${s.focusDeviceName?` · ${s.focusDeviceName}`:''}`,deviceId:s.focusDeviceId,port:s.focusPort,liveOpen:s.liveOpen};
 if(s.tools)return {kind:'workflow',label:`Build workflow · ${s.toolStepLabel}`,step:s.toolStep};
 return null;
}
