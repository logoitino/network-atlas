import {applianceModels,references} from './src/references.ts';import {make} from './src/board.ts';import {portDisplayName,allPortIds,INTERNAL_PORT_ID} from './src/portNames.ts';import {servicePorts} from './src/service.ts';import {realPortName} from './src/references.ts';
const all:any[]=[];for(const [k,list] of Object.entries(applianceModels as any))for(const m of list as any[])all.push({...make(k as any,0),id:'x',modelKey:m.key});for(const r of Object.keys(references))all.push({...make('switch',0),id:'x',reference:r});
for(const k of ['switch','router','firewall','server','workstation','ap','phone','patch'])all.push({...make(k as any,0),id:'x'});
const names=new Map<string,number>();let bad=0;
for(const d of all){for(const p of [...allPortIds(d),...servicePorts(d).map(s=>s.port)]){for(const c of ['short','long','cli','label','aria'] as const){const n=portDisplayName(d,p,c);if(INTERNAL_PORT_ID.test(n)||n.endsWith(' '+p)||new RegExp(`\\b${p}\\b`).test(n)&&c!=='long'){bad++;if(bad<15)console.log('BAD',d.modelKey??d.reference??d.kind,p,c,n);}}
 const rp=realPortName(d,p);if(INTERNAL_PORT_ID.test(rp)){bad++;if(bad<25)console.log('RP',d.modelKey??d.kind,p,rp);}
 const s=portDisplayName(d,p);if(s.split(' ').length>=2&&!/^(Port|LAN|WAN|SFP|PSU|Outlet|USB|Console|Serial|MPO|Cassette|StackPort|PoE|Stack|CX8|DPU|Compute|USB console)/.test(s))names.set(`${d.kind}:${s}`,(names.get(`${d.kind}:${s}`)??0)+1);}}
console.log('bad',bad);console.log([...names.keys()].slice(0,60).join(' | '));
