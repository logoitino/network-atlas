import {applianceModels,references} from './src/references.ts';import {make} from './src/board.ts';import {portDisplayName,allPortIds,INTERNAL_PORT_ID,faceLabel} from './src/portNames.ts';import {servicePorts} from './src/service.ts';
const all:any[]=[];for(const [k,list] of Object.entries(applianceModels as any))for(const m of list as any[])all.push({...make(k as any,0),id:'x',modelKey:m.key});for(const r of Object.keys(references))all.push({...make('switch',0),id:'x',reference:r});
for(const k of ['switch','router','firewall','server','workstation','ap','phone','patch'])all.push({...make(k as any,0),id:'x'});
const rows:string[]=[];
for(const d of all){const ids=[...allPortIds(d),...servicePorts(d).map(s=>s.port)];const bad=ids.map(p=>[p,portDisplayName(d,p),faceLabel(d,p)??'']).filter(([p,n,l])=>INTERNAL_PORT_ID.test(n)||n===p||/generic/.test('')||(!l&&!/^Mgmt/.test(p)));
 if(bad.length)rows.push(`${d.kind}/${d.modelKey??d.reference??'-'}: `+bad.slice(0,5).map(x=>x.join('|')).join(' ; '));}
console.log(rows.length);console.log(rows.join('\n'));
