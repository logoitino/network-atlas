/* Guided exercises in learning order: Starter → core switching → routing/services → troubleshooting → data center. */
import type {Exercise} from './types.ts';
import type {ExerciseModule,UiSolver} from './kit.ts';
import cableSmallOffice from './cable-small-office.ts';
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
import trafficBottleneck from './traffic-bottleneck.ts';
import trafficVoice from './traffic-voice.ts';
import dcRackPower from './dc-rack-power.ts';
import dcOrv3Rack from './dc-orv3-rack.ts';

const MODULES:ExerciseModule[]=[cableSmallOffice,switchBasics,vlansAccess,trunkNative,stpRootPortfast,routerOnAStick,l3SwitchSvi,dhcpRelay,staticRoutes,ospfSingleArea,tsTrunkVlans,tsHostGateway,tsFiberDown,trafficBottleneck,trafficVoice,dcRackPower,dcOrv3Rack,dcRswBringup,dcEcmpPlaneFailure,dcFbossDarkOptic];
export const EXERCISES:Exercise[]=MODULES.map(m=>m.exercise);
/** Programmatic equivalents of 'ui' solution steps: UI_SOLVERS[exerciseId][taskId](board) → board ("Show me" / tests). */
export const UI_SOLVERS:Record<string,Record<string,UiSolver>>=Object.fromEntries(MODULES.map(m=>[m.exercise.id,m.ui??{}]));
export const exerciseById=(id:string)=>EXERCISES.find(e=>e.id===id);
export type {ExerciseModule,UiSolver};
