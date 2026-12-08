import {planNetwork} from '../src/planner/index.ts';import {defaultRequest} from '../src/planner/types.ts';
for(let i=0;i<2;i++)planNetwork(defaultRequest('enterprise'));
const ts:number[]=[];for(let i=0;i<7;i++){const t=performance.now();planNetwork(defaultRequest('enterprise'));ts.push(performance.now()-t);}ts.sort((a,b)=>a-b);console.log('enterprise median',ts[3].toFixed(0),'min',ts[0].toFixed(0));
