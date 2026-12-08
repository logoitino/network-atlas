import {applianceModels,references} from './src/references.ts';import {make,ports} from './src/board.ts';import {panelSpec} from './src/panels.ts';
const all:any[]=[];for(const k of ['switch','router','firewall'])for(const m of (applianceModels as any)[k])all.push({...make(k as any,0),id:'x',modelKey:m.key});for(const r of Object.keys(references))all.push({...make('switch',0),id:'x',reference:r});
for(const d of all){if(!ports(d).includes('Mgmt0'))continue;const s=panelSpec(d),js=[...s.jacks,...(s.rearJacks??[]),...panelSpec(d,{side:'rear'}).jacks];if(js.some(j=>j.slot==='Mgmt0'))continue;
 const mg=js.filter(j=>j.conn==='management').map(j=>j.label.slice(0,40));console.log(d.modelKey??d.reference,'|',mg.join(' ; '));}
