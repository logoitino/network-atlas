/* v45 "Type it": the engine's diagnose45 fix intents, rendered by intents.ts for the device's own CLI and typed into its console,
   must make the protocol goal pass — the same result as the engine's fix.apply. */
import {test} from 'node:test';import assert from 'node:assert/strict';
import {diagnoseGoal,type Goal} from '../src/net/diagnose.ts';
import {bgpLab,l3vpn,nacLab,mlab} from './net-v45-labs.ts';
import {ifc,patchNet} from './net-v45-kit.ts';
import {commandsFor} from '../src/cli/intents.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {Board} from '../src/board.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const run=(b:Board,area:string)=>diagnoseGoal(b,undefined,{kind:'protocol',area} as Goal);
function typeFix(b:Board,area:string,rounds=6){const rt=createNetRuntime();for(let k=0;k<rounds;k++){const d=run(b,area);if(d.ok)return {b,ok:true,typed:k};const f=d.faults.find(q=>q.fix?.intents?.length);if(!f){const g=d.faults.find(q=>q.fix?.apply&&q.fix.gui?.length);if(g){b=g.fix!.apply!(b);continue;} /* GUI-only fixes (RADIUS server user list, host supplicant) */return {b,ok:false,why:d.faults.map(q=>q.title).join(' | ')};}
  for(const it of f.fix!.intents){const dev=b.devices.find(x=>x.id===it.device)!;const r=commandsFor(dev,it.intent,it.params as Any);assert.equal(r.kind,'cli',`${it.intent} ${JSON.stringify(it.params)} → ${JSON.stringify(r)}`);
   let s:Any=consoleStartCli(dev);for(const l of [...((r as Any).prereq?.lines??[]),...(r as Any).lines]){const o=runLiveCli(b,dev.id,s,l,rt);b=o.board;s=o.session;assert.doesNotMatch(o.output,/% (Invalid|Incomplete)|syntax error|check-out failed/,`${dev.name}: ${l} → ${o.output}`);}}}
 return {b,ok:run(b,area).ok,why:run(b,area).faults.map(q=>q.title).join(' | ')};}

test('Type it: BGP next-hop-self and route-reflector-client fixes typed on IOS-XE make the BGP goal pass',()=>{
 const a=typeFix(bgpLab({rr:true}).b,'bgp');assert.ok(a.ok,a.why);const b=typeFix(bgpLab({nhs:true}).b,'bgp');assert.ok(b.ok,b.why);});
test('Type it: L3VPN route-target import and MPLS-on-core-link fixes',()=>{
 const L=l3vpn();patchNet(L,'pe2',n=>{(n.vrfs as Record<string,{rtImport:string[]}>).A.rtImport=['100:99'];});const a=typeFix(L.b,'vpn');assert.ok(a.ok,a.why);
 const M=l3vpn();ifc(M,'p','Cu2',{mpls:false});const b=typeFix(M.b,'vpn');assert.ok(b.ok,b.why);});
test('Type it: 802.1X fixes (RADIUS key, system-auth-control, AAA method list) on the C9300',()=>{
 for(const o of [{key:'wrong'},{sysAuth:false},{authz:false}] as Any[]){const r=typeFix(nacLab(o).b,'nac');assert.ok(r.ok,`${JSON.stringify(o)}: ${r.why}`);}});
test('Type it: multicast RP and PIM fixes',()=>{
 for(const o of [{rp3:true},{pimR2toR3:false}] as Any[]){const r=typeFix(mlab(o).b,'mcast');assert.ok(r.ok,`${JSON.stringify(o)}: ${r.why}`);}});
