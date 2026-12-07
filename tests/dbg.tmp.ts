import {LAB_PRESETS} from '../src/labs.ts';import {EXERCISES} from '../src/exercises/index.ts';import {runningConfig} from '../src/cli/ios.ts';import {runLiveCli,initialCli} from '../src/manage.ts';import {flavorOf} from '../src/cli/common.ts';import {createNetRuntime} from '../src/net/engine.ts';
import type {Board} from '../src/board.ts';
const ERR=/^%\s*(Invalid|Incomplete|Ambiguous|Unrecognized)/m;const fails=new Map<string,string>();
function replay(tag:string,b:Board){for(const d of b.devices){if(flavorOf(d)!=='ios'||!d.net)continue;let rc:string;try{rc=runningConfig(d);}catch{continue;}
 const fresh={...d,net:{}} as typeof d;delete (fresh as any).portProfiles;let bb:Board={...b,devices:b.devices.map(x=>x.id===d.id?fresh:x)};let s:any=initialCli;let r=runLiveCli(bb,d.id,s,'configure terminal');bb=r.board;s=r.session;
 for(const raw of rc.split('\n')){const l=raw.replace(/\s+$/,'');if(!l.trim()||/^(!|end$|Building configuration|Current configuration|version |\s*exit-address-family$)/.test(l.trim())&&!/^ exit-address-family/.test(l))continue;r=runLiveCli(bb,d.id,s,l);bb=r.board;s=r.session;if(ERR.test(r.output)){const k=l.trim().replace(/\d+(\.\d+){0,3}/g,'N').slice(0,60);if(!fails.has(k))fails.set(k,`${tag}/${d.name} [${s.mode}]: ${l.trim()} → ${r.output.trim().split('\n').slice(-1)[0]}`);}}}}
for(const p of LAB_PRESETS){try{replay(p.id,p.make());}catch(e){console.log('ERR',p.id,String(e).slice(0,100));}}
for(const e of EXERCISES){try{replay(e.id,e.setup());}catch(x){}}
console.log([...fails.values()].join('\n'));console.log('total',fails.size);
