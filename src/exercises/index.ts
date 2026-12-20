/* Guided exercises in learning order: Starter → core switching → routing/services → troubleshooting → data center. */
import type {Exercise} from './types.ts';
import type {ExerciseModule,UiSolver} from './kit.ts';
import {learningPath} from './skills.ts';
import meetYourSwitch from './meet-your-switch.ts';
import firstBoot from './first-boot.ts';
import mgmtAddress from './mgmt-address.ts';
import secureSsh from './secure-ssh.ts';
import nameThings from './name-things.ts';
import timeAndLogs from './time-and-logs.ts';
import webPage from './web-page.ts';
import sevenLayers from './seven-layers.ts';
import cableSmallOffice from './cable-small-office.ts';
import rackAndStack from './rack-and-stack.ts';
import patchPanelCabling from './patch-panel-cabling.ts';
import optics101 from './optics-101.ts';
import orv3SledInstall from './orv3-sled-install.ts';
import switchBasics from './switch-basics.ts';
import vlansAccess from './vlans-access.ts';
import trunkNative from './trunk-native.ts';
import stpRootPortfast from './stp-root-portfast.ts';
import routerOnAStick from './router-on-a-stick.ts';
import l3SwitchSvi from './l3-switch-svi.ts';
import dhcpRelay from './dhcp-relay.ts';
import staticRoutes from './static-routes.ts';
import ospfSingleArea from './ospf-single-area.ts';
import tsTrunkVlans from './ts-trunk-vlans.ts';
import tsHostGateway from './ts-host-gateway.ts';
import tsFiberDown from './ts-fiber-down.ts';
import dcRswBringup from './dc-rsw-bringup.ts';
import dcEcmpPlaneFailure from './dc-ecmp-plane-failure.ts';
import dcFbossDarkOptic from './dc-fboss-dark-optic.ts';
import trafficBottleneck,{FLOWS as BOTTLENECK_FLOWS} from './traffic-bottleneck.ts';
import trafficVoice,{FLOWS as VOICE_FLOWS} from './traffic-voice.ts';
import dcRackPower from './dc-rack-power.ts';
import dcOrv3Rack from './dc-orv3-rack.ts';
import etherchannelLacp from './etherchannel-lacp.ts';
import aclExtended from './acl-extended.ts';
import natPat from './nat-pat.ts';
import portSecurity from './port-security.ts';

import ebgpPeering from './ebgp-peering.ts';
import firewallZones from './firewall-zones.ts';
import ospfMultiArea from './ospf-multi-area.ts';
import isisSpCore from './isis-sp-core.ts';
import bgpTeRr from './bgp-te-rr.ts';
import vxlanEvpnLeafSpine from './vxlan-evpn-leaf-spine.ts';
import vrfMplsL3vpn from './vrf-mpls-l3vpn.ts';
import ipsecGreVpn from './ipsec-gre-vpn.ts';
import iseDot1xNac from './ise-dot1x-nac.ts';
import daiArpSecurity from './dai-arp-security.ts';
import multicastPimIgmp from './multicast-pim-igmp.ts';
import loadBalancerVip from './load-balancer-vip.ts';
import wan5gBfdFailover from './wan-5g-bfd-failover.ts';
import wlcWpa3Enterprise from './wlc-wpa3-enterprise.ts';
import greOverIpsecOspf from './gre-over-ipsec-ospf.ts';
import iosxeVxlanEvpn from './iosxe-vxlan-evpn.ts';
import mstVlanLoadbalance from './mst-vlan-loadbalance.ts';
import vrfLiteSegmentation from './vrf-lite-segmentation.ts';
import ipv6Ospfv3Dualstack from './ipv6-ospfv3-dualstack.ts';
import eigrpSummaryVariance from './eigrp-summary-variance.ts';
import ccieEiCapstone from './ccie-ei-capstone.ts';

const MODULES:ExerciseModule[]=[meetYourSwitch,firstBoot,mgmtAddress,secureSsh,nameThings,timeAndLogs,webPage,sevenLayers,rackAndStack,cableSmallOffice,optics101,patchPanelCabling,switchBasics,vlansAccess,trunkNative,stpRootPortfast,mstVlanLoadbalance,etherchannelLacp,vtpBasics,iosxeVxlanEvpn,routerOnAStick,l3SwitchSvi,dhcpRelay,staticRoutes,ripV2,eigrpBasics,eigrpSummaryVariance,ospfSingleArea,ospfMultiArea,isisSpCore,ebgpPeering,bgpTeRr,vrfLiteSegmentation,vrfMplsL3vpn,multicastPimIgmp,hsrpTracking,dualIspCampus,wan5gBfdFailover,pppChap,ipv6Slaac,ipv6Ospfv3Dualstack,natPat,loadBalancerVip,ipsecGreVpn,greOverIpsecOspf,pppoeDialer,aclExtended,firewallZones,portSecurity,dhcpSnooping,daiArpSecurity,iseDot1xNac,wlcWpa3Enterprise,tsTrunkVlans,tsHostGateway,tsFiberDown,trafficBottleneck,trafficVoice,qosVoice,ccieEiCapstone,dcRackPower,orv3SledInstall,dcOrv3Rack,dcRswBringup,vxlanEvpnLeafSpine,dcEcmpPlaneFailure,dcFbossDarkOptic];
/** v34 exercises (IPv6, RIP/EIGRP, VTP, DHCP snooping, HSRP tracking, QoS, PPP/PPPoE). */
import ipv6Slaac from './ipv6-slaac.ts';
import ripV2 from './rip-v2.ts';
import eigrpBasics from './eigrp-basics.ts';
import vtpBasics from './vtp-basics.ts';
import dhcpSnooping from './dhcp-snooping.ts';
import hsrpTracking from './hsrp-tracking.ts';
import dualIspCampus from './dual-isp-campus.ts';
import qosVoice from './qos-voice.ts';
import pppChap from './ppp-chap.ts';
import pppoeDialer from './pppoe-dialer.ts';
/** Written and checked against standard IOS, held back until the v34 CLI/engine features land (see each file's `requires`). */
const PENDING:ExerciseModule[]=[];
const PATH_ORDER=learningPath().flatMap(s=>s.exercises);
const rank=(id:string)=>{const i=PATH_ORDER.indexOf(id);return i<0?PATH_ORDER.length:i;};
MODULES.sort((a,b)=>rank(a.exercise.id)-rank(b.exercise.id));
/** Catalog in learning-path order (Foundations → … → Data center). */
export const EXERCISES:Exercise[]=MODULES.map(m=>m.exercise);
export const PENDING_EXERCISES:Exercise[]=PENDING.map(m=>m.exercise);
/* v37 (LRN-8): "Go to device" opens the view the task is done in — the console when its first step is CLI on that device,
   the Desktop when it is a host command — unless the task already says. */
for(const e of [...EXERCISES,...PENDING_EXERCISES])for(const t of e.tasks){const f=t.focus,st=t.solution?.[0];if(!f||f.open||!st||st.device!==f.device)continue;
 if(st.mode==='cli')f.open='cli';else if(st.mode==='host')f.open='desktop';}
/** Programmatic equivalents of 'ui' solution steps: UI_SOLVERS[exerciseId][taskId](board) → board ("Show me" / tests). */
export const UI_SOLVERS:Record<string,Record<string,UiSolver>>=Object.fromEntries([...MODULES,...PENDING].map(m=>[m.exercise.id,m.ui??{}]));
export const exerciseById=(id:string)=>EXERCISES.find(e=>e.id===id);
/** Catalog grouped by learning-path stage, in order (for the gallery). Stages with no live exercise are omitted. */
export function catalogStages():{stage:string;exercises:Exercise[]}[]{
 return learningPath().map(s=>({stage:s.stage,exercises:s.exercises.map(id=>exerciseById(id)).filter((e):e is Exercise=>Boolean(e))})).filter(s=>s.exercises.length);
}
export type {ExerciseModule,UiSolver};

/** Flows the traffic exercises check against; the UI loads them into the traffic generator. */
export const EXERCISE_FLOWS:Record<string,import('../net/traffic.ts').Flow[]>={[trafficBottleneck.exercise.id]:BOTTLENECK_FLOWS,[trafficVoice.exercise.id]:VOICE_FLOWS};
export {SKILLS,SKILL_IDS,EXERCISE_SKILLS,mastery,recommend,learningPath,adaptiveHint,unlocked,exerciseScore,LEVEL_LABEL,type SkillId,type Skill,type Progress,type ExerciseProgress,type SkillLevel} from './skills.ts';
