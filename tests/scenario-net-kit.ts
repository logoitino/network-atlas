/* Shared helpers for the network-engine scenario tests (home / small business / commercial): place real gear,
   cable it with valid media, drive every device through its real CLI / host shell, and check results like an
   engineer would. (The CLI agent's enterprise/DC scenarios use tests/enterprise-kit.ts.) */
import assert from 'node:assert/strict';
import {blank,make,cableTypesForPair,type Board,type Device,type Kind,type CableType} from '../src/board.ts';
import type {ApplianceModel} from '../src/references.ts';
import {plugCable} from '../src/liveGuide.ts';
import {linkDetail} from '../src/hardware.ts';
import {runLiveCli,runHostSession,initialCli,type CliSession,type HostSession} from '../src/manage.ts';
import {createNetRuntime,hostAddressOf,isHostDev} from '../src/net/engine.ts';
import {diagnose} from '../src/net/doctor.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {cliName} from '../src/cli/common.ts';

export type Lab={b:Board;rt:ReturnType<typeof createNetRuntime>;log:string[]};
export function newLab():Lab{return {b:blank(),rt:createNetRuntime(),log:[]};}
let seq=0;
/** Place a device; network gear starts with its factory hostname (Switch/Router) until configured. */
export function place(L:Lab,kind:Kind,name:string,modelKey?:ApplianceModel,extra:Partial<Device>={}):Device{const d:Device={...make(kind,seq++),id:name.toLowerCase().replace(/[^a-z0-9-]/g,'-'),name:kind==='switch'?'Switch':kind==='router'||kind==='firewall'?'Router':name,...(modelKey?{modelKey}:{}),...extra};L.b={...L.b,devices:[...L.b.devices,d]};return d;}
/** Plug a cable using the first cable type that really gives carrier between the two ports (seats optics/DAC as needed). */
export function cable(L:Lab,a:string,pa:string,z:string,pz:string,prefer?:CableType):string{
 const A={device:a,port:pa},Z={device:z,port:pz};const types=[...(prefer?[prefer]:[]),...cableTypesForPair(L.b,A,Z)];
 for(const t of types){const r=plugCable(L.b,A,Z,t);if(!r.board)continue;const nc=r.board.cables.find(c=>!L.b.cables.some(o=>o.id===c.id))!;if(linkDetail(r.board,nc).up){L.b=r.board;return t;}}
 assert.fail(`no working cable between ${a} ${pa} and ${z} ${pz} (tried ${types.join(', ')||'none'})`);}
const BAD=/^% (Invalid|Incomplete|Ambiguous|Unrecognized|Unknown)|% Invalid input|Command rejected|^Command fail|^Unknown action|^Invalid syntax|^Unknown command/m;
/** Type lines into a device console from privileged EXEC; fails on any IOS error. Returns all output. */
export function cli(L:Lab,dev:string,lines:string[],opts:{allowErrors?:boolean}={}):string{let s:CliSession=initialCli,out='';
 for(const line of lines){const r=runLiveCli(L.b,dev,s,line,L.rt);L.b=r.board;s=r.session;out+=r.output+'\n';L.log.push(`${dev}# ${line}\n${r.output}`);
  if(!opts.allowErrors&&BAD.test(r.output))assert.fail(`${dev}: "${line}" → ${r.output}`);}
 return out;}
export function sh(L:Lab,dev:string,line:string,s:HostSession={}):{out:string;s:HostSession}{const r=runHostSession(L.b,L.rt,dev,s,line);L.b=r.board;L.log.push(`${dev}> ${line}\n${r.output}`);return {out:r.output,s:r.session};}
export const dev=(L:Lab,id:string)=>L.b.devices.find(d=>d.id===id)!;
export const addr=(L:Lab,id:string)=>hostAddressOf(dev(L,id));
/** The interface name the device's own CLI uses for a slot (Gi1/0/1, Ethernet1/2, wan1 …). */
export const ifn=(L:Lab,id:string,slot:string)=>cliName(dev(L,id),slot);
/** Ping twice (the first packet may be eaten by ARP on routers); true when the second run gets replies. */
export function reach(L:Lab,from:string,to:string){L.rt.ping(L.b,from,to,{count:2});return L.rt.ping(L.b,from,to,{count:3}).ok;}
export function hosts(L:Lab){return L.b.devices.filter(isHostDev);}
/** No Network Doctor errors and no fix/setup advice above priority 60. */
export function healthy(L:Lab,label:string){const d=diagnose(L.b,{rt:L.rt});assert.deepEqual(d.findings.filter(f=>f.severity==='error').map(f=>`${f.id}: ${f.title}`),[],`${label}: doctor errors`);
 const adv=nextBestActions(L.b,{rt:L.rt,limit:50}).filter(a=>(a.kind==='fix'||a.kind==='setup')&&a.priority>60);assert.deepEqual(adv.map(a=>`${a.id} (${a.priority}): ${a.title}`),[],`${label}: advisor still has work`);return d;}
export {assert};
