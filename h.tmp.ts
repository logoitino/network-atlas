import './src/cli/common.ts';import {make} from './src/board.ts';import {panelSpec,jackLegend} from './src/panels.ts';
const d={...make('switch',0),id:'x',modelKey:'nexus-9508'} as any;const s=panelSpec(d);const byMod=new Map<string,string[]>();for(const j of s.jacks)if(j.module){const a=byMod.get(j.module)??[];a.push(jackLegend(j));byMod.set(j.module,a);}
for(const [m,a] of byMod)console.log(m,a.slice(0,6).join(' '));
