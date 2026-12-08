import {LAB_PRESETS} from '../src/labs.ts';import {createNetRuntime} from '../src/net/engine.ts';import {runLiveCli} from '../src/manage.ts';
const b=LAB_PRESETS.find(x=>x.id==='routing')!.make();const sw=b.devices.find(d=>d.kind==='switch')!;const rt=createNetRuntime();
console.log(runLiveCli(b,sw.id,{mode:'exec',port:''},'show logging',rt).output);console.log(JSON.stringify(rt.logs?.(b,sw.id)?.slice(0,3)));
