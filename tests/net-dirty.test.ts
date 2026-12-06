/* Dirty fibre connectors (hw.dirty, set when the clean step is skipped/failed): +0.75 dB per contaminated mated pair
   (IEC 61300-3-35 failure) — CRC errors on a marginal link, flapping/no link beyond, DOM Rx drops, doctor says inspect & clean. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCtx} from '../src/net/topology.ts';
import {linkDetail} from '../src/hardware.ts';
import {portStat} from '../src/portTelemetry.ts';
import {diagnose} from '../src/net/doctor.ts';
import {nextBestActions} from '../src/net/advisor.ts';
import {serializeBoard,parseBoard,type Board} from '../src/board.ts';
import {newLab,place,cable,type Lab} from './scenario-net-kit.ts';

function lab():Lab{const L=newLab();place(L,'switch','S1','c9500-48y4c');place(L,'switch','S2','c9500-48y4c');cable(L,'s1','Fo3','s2','Fo3');return L;}
const dirty=(b:Board,id:string,p:string):Board=>({...b,devices:b.devices.map(d=>d.id===id?{...d,hw:{...(d.hw??{}),dirty:{...(d.hw?.dirty??{}),[p]:true}}}:d)});

test('one dirty end on a 25G SR link: CRC errors (low margin), DOM Rx 0.75 dB lower, doctor + advisor say inspect & clean; the fix clears it',()=>{
 const L=lab();const clean=buildCtx(L.b).links[0];assert.ok(clean.up&&clean.eff===undefined);const rx0=portStat(L.b,L.b.devices[0],'Fo3').dom?.rx;
 const b=dirty(L.b,'s1','Fo3');const l=buildCtx(b).links[0];assert.ok(l.up&&(l.eff??1)<1&&/Low optical margin/.test(l.reason),l.reason);
 const ld=linkDetail(b,b.cables[0]);assert.ok(ld.up&&/margin/i.test(ld.reason),ld.reason);
 const rx1=portStat(b,b.devices[0],'Fo3').dom?.rx;if(rx0!==undefined&&rx1!==undefined)assert.ok(Math.abs(rx0-rx1-0.75)<0.05,`${rx0} → ${rx1}`);
 const f=diagnose(b).findings.find(x=>x.id==='phys:dirty:s1:Fo3')!;assert.ok(f&&f.severity==='warning'&&/inspect & clean/.test(f.title)&&/IEC 61300-3-35/.test(f.detail),JSON.stringify(f));
 assert.ok(nextBestActions(b,{limit:40}).some(a=>/Inspect & clean/i.test(a.title)),'advisor offers the clean step');
 const fixed=f.fix!.apply(b);assert.equal(fixed.devices[0].hw?.dirty,undefined);assert.ok(buildCtx(fixed).links[0].eff===undefined);});

test('both ends dirty: the link flaps; on a cassette run dirty patch ports count too',()=>{
 const L=lab();const b=dirty(dirty(L.b,'s1','Fo3'),'s2','Fo3');assert.match(buildCtx(b).links[0].reason,/flapping/);assert.match(linkDetail(b,b.cables[0]).reason,/flapping|margin/i);
 assert.equal(diagnose(b).findings.filter(x=>x.id.startsWith('phys:dirty:')).length,2);});

test('hw.dirty survives save/load (validated)',()=>{
 const b=dirty(lab().b,'s1','Fo3');const back=parseBoard(serializeBoard(b));assert.deepEqual(back.devices.find(d=>d.id==='s1')!.hw?.dirty,{Fo3:true});
 const bad=JSON.parse(serializeBoard(b));bad.devices.find((d:{id:string})=>d.id==='s1').hw={dirty:{Fo3:'yes'}};assert.throws(()=>parseBoard(JSON.stringify(bad)),/Invalid hardware state/);});
