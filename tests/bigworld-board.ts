/* A ≈2000-device world built with the app's own World import (the recipe of net-perf.test.ts), for the UI perf suite. */
import {planNetwork} from '../src/planner/index.ts';
import {defaultRequest} from '../src/planner/types.ts';
import {importAsSiteDetailed} from '../src/world/sites.ts';
import {blank,serializeBoard,type Board} from '../src/board.ts';
const TIERS=['home','small-business','commercial','enterprise','data-center'] as const;
export function bigWorld(minDevices=1900):Board{let b=blank();for(let i=0;i<5||b.devices.length<minDevices;i++){const t=TIERS[i%5];b=importAsSiteDetailed(b,planNetwork(defaultRequest(t)).board,t==='data-center'?'datacenter':t,{name:`${t}-${i}`}).board;}return b;}
if(process.argv[1]?.endsWith('bigworld-board.ts'))process.stdout.write(serializeBoard(bigWorld()));
