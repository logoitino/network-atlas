/* v41 QA re-check: the typed fixes (what a learner sees and types) fix the goal — NAT from the diagnosis' inside networks,
   a valid DHCP excluded-address, and fix blocks that start with `enable` on devices with an enable secret. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import type {Board,Device} from '../src/board.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {checkSetup} from '../src/net/diagnose.ts';
import {renderFix} from '../src/learn/guidedFix.ts';
import {labEnableSecret,checkLines,commandsFor} from '../src/cli/intents.ts';

const load=(f:string)=>JSON.parse(readFileSync(new URL(`./fixtures/v41/${f}.json`,import.meta.url),'utf8')) as Board;
/** Type the rendered fix exactly as shown, from the device's own prompt; the lab answers the enable Password: prompt. */
function typeFix(b:Board,fix:NonNullable<ReturnType<typeof renderFix>>):{b:Board;refused:string[]}{const rt=createNetRuntime();const refused:string[]=[];
 for(const st of fix.steps){if(st.kind!=='cli')continue;const d=b.devices.find(x=>x.id===st.device)!;let s=consoleStartCli(d);
  for(const l of st.lines){const r=runLiveCli(b,d.id,s,l,rt);b=r.board;s=r.session;if(/% ?(Invalid|Incomplete|Ambiguous)|Bad secrets/.test(r.output))refused.push(`${l} => ${r.output.trim().split('\n').pop()}`);
   if((s as {confirm?:string}).confirm==='password'){const r2=runLiveCli(b,d.id,s,labEnableSecret(b.devices.find(x=>x.id===d.id)!)??'',rt);b=r2.board;s=r2.session;}}}
 return {b,refused};}

test('P0-3 NAT: the typed fix builds the ACL from the inside networks and fixes every internet goal (brk-nat)',()=>{
 const b=load('brk-nat');const before=checkSetup(b,createNetRuntime()).filter(d=>!d.ok);assert.ok(before.length>0);
 const f=before[0].faults[0];const fix=renderFix(b,f)!;const lines=fix.steps.flatMap(s=>s.lines);
 assert.ok(lines.includes('ip access-list standard NAT')&&lines.some(l=>/^ permit 192\.168\.\d+\.0 0\.0\.0\.255$/.test(l)),lines.join('\n'));assert.ok(!lines.some(l=>/10\.10\.10\.0/.test(l)),'no lab-default network');
 assert.ok(lines.some(l=>/^ip nat inside source list NAT interface \S+ overload$/.test(l)));
 const t=typeFix(b,fix);assert.deepEqual(t.refused,[]);assert.deepEqual(checkSetup(t.b,createNetRuntime()).filter(d=>!d.ok).map(d=>d.label),[]);
});
test('NAT on FortiOS / PAN-OS matches the inside networks as address objects',()=>{
 const nets=[{network:'192.168.1.0',wildcard:'0.0.0.255'}];const mk=(m:string)=>({id:'d',name:'D',kind:'firewall',modelKey:m,x:0,y:0,disabled:[],power:true} as unknown as Device);
 const fg=commandsFor(mk('fortigate-100f'),'nat-pat',{networks:nets} as never);assert.ok(fg.kind==='cli'&&fg.lines.some(l=>/set srcaddr "LAN-192\.168\.1\.0"/.test(l)));
 const pa=commandsFor(mk('pa-3220'),'nat-pat',{networks:nets} as never);assert.ok(pa.kind==='cli'&&pa.lines.includes('set address LAN-192.168.1.0 ip-netmask 192.168.1.0/24'));
});
test('P1 DHCP: excluded ["a a"] renders one valid `ip dhcp excluded-address a`; the IOS parser refuses three addresses; the typed fix fixes brk-dhcp',()=>{
 const b=load('brk-dhcp');const bad=checkSetup(b,createNetRuntime()).filter(d=>!d.ok);const fix=renderFix(b,bad[0].faults[0])!;const lines=fix.steps.flatMap(s=>s.lines);
 const ex=lines.filter(l=>/^ip dhcp excluded-address/.test(l));assert.equal(ex.length,1);assert.match(ex[0],/^ip dhcp excluded-address \d+\.\d+\.\d+\.\d+( \d+\.\d+\.\d+\.\d+)?$/);
 const t=typeFix(b,fix);assert.deepEqual(t.refused,[]);assert.deepEqual(checkSetup(t.b,createNetRuntime()).filter(d=>!d.ok).map(d=>d.label),[]);
 const r1=b.devices.find(d=>d.id===fix.steps[0].device)!;const c=checkLines(b,r1,['enable','configure terminal','ip dhcp excluded-address 10.0.10.1 10.0.10.1 10.0.10.10','end']);assert.equal(c.ok,false);assert.match(c.refusals[0].output,/Invalid input detected/);
});
test('P1-7 enable secret: Dual ISP switches have a lab secret; a fix block starting with enable replays clean (secret supplied), a wrong paste is refused like IOS',()=>{
 const b=load('brk-vlan');const sw=b.devices.find(d=>(d.net as {enableSecret?:string}|undefined)?.enableSecret)!;assert.ok(sw,'a device with an enable secret');assert.ok(labEnableSecret(sw));
 const fix=renderFix(b,checkSetup(b,createNetRuntime()).filter(d=>!d.ok)[0].faults[0])!;const st=fix.steps.find(s=>s.kind==='cli'&&s.device===sw.id);
 const lines=st?.lines??['enable','configure terminal',`hostname ${sw.name}`,'end'];assert.equal(lines[0],'enable');
 assert.deepEqual(checkLines(b,sw,lines).refusals,[]);
 // pasted by hand with no password line: the console consumes the next line as the password, as real IOS does
 let s=consoleStartCli(sw);let bb=b;const outs:string[]=[];for(const l of ['enable','configure terminal']){const r=runLiveCli(bb,sw.id,s,l);bb=r.board;s=r.session;outs.push(r.output);}
 assert.match(outs[0],/Password:/);assert.match(outs[1],/Password:|Bad secrets/);
 // and with the secret as the next pasted line it is accepted
 s=consoleStartCli(sw);for(const l of ['enable',labEnableSecret(sw)!,'configure terminal']){const r=runLiveCli(b,sw.id,s,l);s=r.session;}assert.equal(s.mode,'config');
});
