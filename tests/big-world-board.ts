/* Fixture: a big World board — 20 imported sites (home, small business, commercial, enterprise, data center ×4), ≈1000 devices. */
import {blank,serializeBoard,type Board} from '../src/board.ts';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {importAsSiteDetailed} from '../src/world/sites.ts';
export function bigWorldBoard(n=20):Board{let b:Board=blank();const tiers=[['home','home'],['small-business','small-business'],['commercial','commercial'],['enterprise','enterprise'],['data-center','datacenter']] as const;
 for(let i=0;i<n;i++){const [t,k]=tiers[i%tiers.length];b=importAsSiteDetailed(b,planNetwork(defaultRequest(t)).board,k).board;}return b;}
if(process.argv[1]?.endsWith('big-world-board.ts'))process.stdout.write(serializeBoard(bigWorldBoard()));
