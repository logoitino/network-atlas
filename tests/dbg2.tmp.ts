import {LAB_PRESETS} from '../src/labs.ts';import {createNetRuntime} from '../src/net/engine.ts';import {runLiveCli} from '../src/manage.ts';
const b=LAB_PRESETS.find(x=>x.id==='routing')!.make();const sw=b.devices.find(d=>d.kind==='switch')!;const rt=createNetRuntime();
for(const l of ['show vlan brief','show interfaces trunk','show spanning-tree summary','show spanning-tree vlan 10','show running-config | section vlan'])console.log('##',l,'\n'+runLiveCli(b,sw.id,{mode:'exec',port:''},l,rt).output.slice(0,700));
