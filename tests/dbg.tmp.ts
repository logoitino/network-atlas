import {planScenario} from '../src/planner/index.ts';import {runRemainingSteps} from '../src/ui/guideRunner.ts';import {createNetRuntime} from '../src/net/engine.ts';import {buildHowTo} from '../src/learn/howtos.ts';
const id='app-hosting' as any;const h=buildHowTo(id,'expert'),b0=h.start!();const g=planScenario(id,{},{unconfigured:true}).buildGuide??[];
g.forEach((s:any,i:number)=>{if(i>=30&&i<=52)console.log(i,s.phase,s.device,s.title,(s.cli??[]).slice(0,3).join(' | ').slice(0,200));});
const rt=createNetRuntime();const r=runRemainingSteps(b0,g,new Set(),rt,new Map());
const s=g[42] as any;console.log(JSON.stringify(s).slice(0,600));
const fw=r.board.devices.find((d:any)=>d.id==='edge-fw-1')!;console.log(JSON.stringify((fw.net as any).nat),JSON.stringify((fw.net as any).ha??''));
const tr=rt.traceroute(r.board,'isp-internet','198.51.100.5');console.log(JSON.stringify(tr.hops??tr).slice(0,600));
const pg=rt.ping(r.board,'isp-internet','198.51.100.5',{count:2});console.log(pg.summary??JSON.stringify(pg).slice(0,400));
console.log(g.filter((s:any)=>s.device==='edge-fw-1').map((s:any)=>(s.cli??[]).filter((l:string)=>/nat|address 198|interface ethernet1\/1 layer3 ip/.test(l)).join('\n')).join('\n').slice(0,1500));
