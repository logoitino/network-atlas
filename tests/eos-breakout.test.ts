/* EOS breakout, per lane (Meta fleet Arista configs): 4×25G from a QSFP28 = `speed forced 25gfull` on Et<n>/1-4; `speed <rate>g-<lanes>` is one
   interface's rate over that many lanes, so a breakout is interfaces each using fewer lanes than the cage has (800G OSFP: 8×100G `speed 100g-1`,
   4×200G `speed 200g-2`, 2×400G `speed 400g-4`; 400G QSFP-DD 4×100G `speed 100g-2`). One cage table (src/cageLanes.ts) feeds the intent, the
   diagnose "Configure: …" text (optlink breakoutCommand) and the CLI; running-config types back to the same state. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {dev,board,cli,newRt} from './enterprise-kit.ts';
import {commandsFor} from '../src/cli/intents.ts';
import {breakoutCommand} from '../src/net/optlink.ts';
import {runningConfig} from '../src/cli/ios.ts';
import {cliName} from '../src/cli/common.ts';
import {BREAKOUT,cageClass} from '../src/cabling.ts';
import {ports,type Board,type CableType} from '../src/board.ts';
import {plugCable} from '../src/liveGuide.ts';
import {CAGE_LANES} from '../src/cageLanes.ts';
import {diagnoseGoal} from '../src/net/diagnose.ts';

type Bo={legs:number;speed:string;lanes?:number;form?:string};
const bo=(b:Board,id='x')=>(b.devices.find(d=>d.id===id)!.net as {breakout?:Record<string,Bo>}|undefined)?.breakout??{};
const one=(model:string)=>board([dev('switch','x','X1',model)]);
/** type lines in config mode; return the board and every line that printed a `%` refusal */
const typeCfg=(b:Board,lines:string[],id='x')=>{const r=cli(b,id,['enable','configure',...lines,'end'],newRt());const bad=r.out.split('\n').filter(l=>/^%/.test(l.trim()));return {b:r.b,bad,out:r.out};};
const headOf=(model:string,cls:readonly string[])=>{const d=one(model).devices[0];return ports(d).find(p=>{const c=cageClass(d,p);return !!c&&cls.includes(c);});};
/** the running-config interface blocks that carry a speed line, as they would be typed back */
const speedBlocks=(b:Board,id='x')=>{const L=runningConfig(b.devices.find(d=>d.id===id)!).split('\n');const out:string[]=[];
 for(let i=0;i<L.length;i++)if(/^interface /.test(L[i])&&/^ speed /.test(L[i+1]??''))out.push(L[i],L[i+1].trim());return out;};
const MODELS=['arista-7050cx3-32s','arista-7050sx3-48yc8','arista-7280cr3a-32d4','arista-7368x4','arista-7050dx4-32s','arista-7060dx4-32','arista-7050cx4-24d8','arista-7388x5','arista-7808r3','arista-7060x6-64pe','arista-7804r4'];

test('finding 1: diagnose breakoutCommand (EOS) types the per-lane lines the interface-breakout intent types',()=>{
 const d=one('arista-7050cx3-32s').devices[0];
 assert.equal(breakoutCommand(d,'Fo1',4,25),'interface Ethernet1/1 / speed forced 25gfull / interface Ethernet1/2 / speed forced 25gfull / interface Ethernet1/3 / speed forced 25gfull / interface Ethernet1/4 / speed forced 25gfull');
 const x=one('arista-7060x6-64pe').devices[0];const s=breakoutCommand(x,'Fo1',8,100);assert.match(s,/^interface Ethernet1\/1 \/ speed 100g-1 \//);assert.doesNotMatch(s,/100g-8/);
 assert.match(breakoutCommand(x,'Fo1',2,400),/^interface Ethernet1\/1 \/ speed 400g-4 \/ interface Ethernet1\/2 \/ speed 400g-4$/);
 const r=commandsFor(d,'interface-breakout',{port:'Ethernet1/1',legs:4,speed:'25g'}) as {lines:string[]};
 assert.deepEqual(r.lines.filter(l=>!/^(enable|configure|end|exit)$/.test(l.trim())).map(l=>l.trim()),breakoutCommand(d,'Fo1',4,25).split(' / '));
});

test('finding 2: one cage table — OSFP 800G/8 lanes, QSFP-DD 400G/8, QSFP56 200G/4, QSFP28 100G/4, QSFP+ 40G/4; intent lines follow it',()=>{
 assert.deepEqual([CAGE_LANES.OSFP,CAGE_LANES['QSFP-DD'],CAGE_LANES.QSFP56,CAGE_LANES.QSFP28,CAGE_LANES['QSFP+']],[{gbps:800,lanes:8},{gbps:400,lanes:8},{gbps:200,lanes:4},{gbps:100,lanes:4},{gbps:40,lanes:4}]);
 const x=one('arista-7060x6-64pe').devices[0],L=(p:object)=>(commandsFor(x,'interface-breakout',p as never) as {lines:string[]}).lines.map(l=>l.trim());
 assert.ok(L({legs:2}).includes('speed 400g-4'),'2 legs of an 800G OSFP are 400G each');assert.ok(L({legs:4}).includes('speed 200g-2'));assert.ok(L({legs:8}).includes('speed 100g-1'));
 const dd=one('arista-7050dx4-32s').devices[0];assert.ok((commandsFor(dd,'interface-breakout',{legs:4,speed:'100g'}) as {lines:string[]}).lines.map(l=>l.trim()).includes('speed 100g-2'));
 assert.ok((commandsFor(dd,'interface-breakout',{legs:2,speed:'100g'}) as {lines:string[]}).lines.map(l=>l.trim()).includes('speed 100g-4'));
});

test('finding 3/4 sweep: every breakout cable × every EOS head it fits — intent lines, diagnose lines and running-config all give legs × rate',()=>{
 let n=0;
 for(const [type,spec] of Object.entries(BREAKOUT))for(const m of MODELS)for(const cls of spec!.head){const head=headOf(m,[cls]);if(!head)continue; /* every cage class of the model the cable fits (7050CX4: QSFP56 and QSFP-DD) */n++;const want={legs:spec!.legs,speed:`${spec!.legRate}g`};const tag=`${type} on ${m} ${head}`;
  const d=one(m).devices[0];const r=commandsFor(d,'interface-breakout',{port:cliName(d,head),legs:spec!.legs,speed:`${spec!.legRate}g`});assert.equal(r.kind,'cli',`${tag}: ${JSON.stringify(r)}`);
  const lines=(r as {lines:string[]}).lines.filter(l=>!/^(enable|configure|configure terminal|end)$/.test(l.trim()));
  const a=typeCfg(one(m),lines);assert.deepEqual(a.bad,[],`${tag} intent`);assert.deepEqual({legs:bo(a.b)[head]?.legs,speed:bo(a.b)[head]?.speed},want,`${tag} intent`);
  const z=typeCfg(one(m),breakoutCommand(d,head,spec!.legs,spec!.legRate).split(' / '));assert.deepEqual(z.bad,[],`${tag} diagnose`);assert.deepEqual({legs:bo(z.b)[head]?.legs,speed:bo(z.b)[head]?.speed},want,`${tag} diagnose`);
  const blocks=speedBlocks(a.b);assert.equal(blocks.length,spec!.legs*2,`${tag}: one speed line per leg\n${blocks.join('\n')}`);
  const back=typeCfg(one(m),blocks);assert.deepEqual(back.bad,[],`${tag} retyped`);assert.deepEqual(bo(back.b)[head],bo(a.b)[head],`${tag}: running-config types back to the same state`);assert.deepEqual(speedBlocks(back.b),blocks,tag);
  /* the diagnose "apply" writes {legs,speed} straight into net.breakout: its running-config must type back too */
  const ap=one(m);(ap.devices[0] as {net?:object}).net={breakout:{[head]:want}};const ab=speedBlocks(ap);assert.equal(ab.length,spec!.legs*2,`${tag} applied`);
  const back2=typeCfg(one(m),ab);assert.deepEqual(back2.bad,[],`${tag} applied retyped`);assert.deepEqual({legs:bo(back2.b)[head]?.legs,speed:bo(back2.b)[head]?.speed},want,`${tag} applied retyped`);}
 assert.equal(n,50,`swept ${n} cable × head-cage pairs`);
});

test('finding 3: legs = cage lanes ÷ lanes per interface; typed form printed back; 400g-8 on OSFP is not a breakout; 25G/10G/2×100G heads',()=>{
 let t=typeCfg(one('arista-7060x6-64pe'),['interface Ethernet1/1','speed 100g-2']);assert.deepEqual(t.bad,[]);assert.equal(bo(t.b).Fo1?.legs,4);assert.equal(bo(t.b).Fo1?.speed,'100g');
 assert.match(runningConfig(t.b.devices[0]),/interface Ethernet1\/1\n speed 100g-2\n/);assert.match(runningConfig(t.b.devices[0]),/interface Ethernet1\/4\n speed 100g-2\n/);
 t=typeCfg(one('arista-7060x6-64pe'),['interface Ethernet1/1','speed 400g-8']);assert.deepEqual(t.bad,[]);assert.equal(bo(t.b).Fo1,undefined,'one 400G interface over 8 lanes');
 t=typeCfg(one('arista-7050dx4-32s'),['interface Ethernet1/1','speed forced 25gfull']);assert.deepEqual(t.bad,[]);assert.equal(bo(t.b).Fo1?.legs,4,'4×25G in a QSFP-DD: 4 legs, not 16');
 t=typeCfg(one('arista-7050cx4-24d8'),['interface Ethernet1/1','speed forced 25gfull']);assert.deepEqual(t.bad,[]);assert.equal(bo(t.b).Fo1?.legs,4,'QSFP56 4×25G');
 t=typeCfg(one('arista-7050cx3-32s'),['interface Ethernet1/1','speed forced 10gfull']);assert.deepEqual(t.bad,[]);assert.deepEqual([bo(t.b).Fo1?.legs,bo(t.b).Fo1?.speed],[4,'10g'],'QSFP28 4×10G');
 assert.match(runningConfig(t.b.devices[0]),/interface Ethernet1\/2\n speed forced 10gfull\n/);
 t=typeCfg(one('arista-7050dx4-32s'),['interface Ethernet1/1','speed 100g-4']);assert.deepEqual(t.bad,[]);assert.equal(bo(t.b).Fo1?.legs,2,'100G over 4 of a QSFP-DD\'s 8 lanes: 2 interfaces');
 /* QSFP-DD + 2×100G cable fitted: `speed forced 100gfull` follows the fitted cable (2 legs) */
 let b=board([dev('switch','x','X1','arista-7050dx4-32s'),dev('switch','y','Y1','arista-7050cx3-32s')]);
 for(const [k,p] of [[1,'Fo1'],[2,'Fo2']] as const){const r=plugCable(b,{device:'y',port:p},{device:'x',port:'Fo1'},'qsfpdd-2x100g-dac' as CableType);assert.ok(r.board,`${k}: ${r.reason}`);b=r.board!;}
 t=typeCfg(b,['interface Ethernet1/1','speed forced 100gfull']);assert.deepEqual(t.bad,[]);assert.deepEqual([bo(t.b).Fo1?.legs,bo(t.b).Fo1?.speed],[2,'100g']);
 const back=typeCfg(b,speedBlocks(t.b));assert.deepEqual(bo(back.b).Fo1,bo(t.b).Fo1,'typed back on the same board');
});

test('finding 6: after the breakout is created on lane 1 the session is on lane 1 (config lands on Et1/1, shows in running-config)',()=>{
 const t=typeCfg(one('arista-7050cx3-32s'),['interface Ethernet1/1','description uplink','speed forced 25gfull','no switchport','ip address 10.0.0.1/31']);assert.deepEqual(t.bad,[]);
 const n=t.b.devices[0].net!;assert.equal(n.ifaces?.['Fo1/1']?.ip,'10.0.0.1');assert.equal(n.ifaces?.Fo1?.ip,undefined);
 assert.match(runningConfig(t.b.devices[0]),/interface Ethernet1\/1\n description uplink\n speed forced 25gfull\n no switchport\n ip address 10\.0\.0\.1\/31/);
 /* undo: lane 1's config goes back to the whole port (same Et1/1 name on EOS) */
 const u=typeCfg(t.b,['interface Ethernet1/1','no speed']);assert.deepEqual(u.bad,[]);assert.equal(bo(u.b).Fo1,undefined);assert.equal(u.b.devices[0].net?.ifaces?.Fo1?.ip,'10.0.0.1');
 assert.match(runningConfig(u.b.devices[0]),/interface Ethernet1\/1\n description uplink\n no switchport\n ip address 10\.0\.0\.1\/31/);
});

test('finding 7: SFP refuses lane forms; a 100G speed on lane 3 does not wipe the breakout; no speed forced / default speed undo it',()=>{
 const sx=one('arista-7050sx3-48yc8');let t=typeCfg(sx,['interface Ethernet1','speed 100g-4']);assert.match(t.out,/% Breakout speeds are only valid on QSFP ports/);
 t=typeCfg(sx,['interface Ethernet1','speed forced 10gfull']);assert.deepEqual(t.bad,[],'a forced rate on an SFP port is fine');
 const br=typeCfg(one('arista-7050cx3-32s'),['interface Ethernet1/1','speed forced 25gfull']).b;
 t=typeCfg(br,['interface Ethernet1/3','speed forced 100gfull']);assert.equal(t.bad.length,1,t.out);assert.equal(bo(t.b).Fo1?.legs,4,'breakout kept');
 t=typeCfg(br,['interface Ethernet1/3','speed forced 25gfull']);assert.deepEqual(t.bad,[]);assert.equal(bo(t.b).Fo1?.legs,4,'retyping a lane\'s own rate is fine');
 t=typeCfg(br,['interface Ethernet1/3','no speed']);assert.equal(t.bad.length,1,'another lane cannot undo the whole port');assert.equal(bo(t.b).Fo1?.legs,4);
 for(const undo of ['no speed forced 25gfull','default speed','no speed']){t=typeCfg(br,['interface Ethernet1/1',undo]);assert.deepEqual(t.bad,[],undo);assert.equal(bo(t.b).Fo1,undefined,undo);}
});

test('checker round 2 (1): the diagnose "apply" breakout moves the head\'s config onto lane 1 on EOS, as typing the speed does',()=>{
 let b=board([dev('switch','x','X1','arista-7050cx3-32s'),dev('server','s','S1','r760')]);
 b=typeCfg(b,['interface Ethernet1/1','description uplink','no switchport','ip address 10.0.0.1/31']).b;assert.equal(b.devices[0].net?.ifaces?.Fo1?.ip,'10.0.0.1');
 const r=plugCable(b,{device:'s',port:'Fo1'},{device:'x',port:'Fo1'},'qsfp28-4x25g-dac' as CableType,true);assert.ok(r.board,r.reason);b=r.board!; /* by hand: the switch is not configured yet */
 const g={kind:'linkUp' as const,a:{device:'s',port:'Fo1'},b:{device:'x'}};const dg=diagnoseGoal(b,undefined,g);const f=dg.faults.find(x=>/breakout/.test(x.title));assert.ok(f?.fix?.apply,JSON.stringify(dg.faults.map(x=>x.title)));
 const ap=f!.fix!.apply!(b);const x=ap.devices.find(d=>d.id==='x')!;assert.equal(bo(ap).Fo1?.legs,4);assert.equal(x.net?.ifaces?.['Fo1/1']?.ip,'10.0.0.1');assert.equal(x.net?.ifaces?.Fo1,undefined);
 assert.match(runningConfig(x),/interface Ethernet1\/1\n description uplink\n speed forced 25gfull\n no switchport\n ip address 10\.0\.0\.1\/31/);
 assert.match(cli(ap,'x',['show ip interface brief'],newRt()).out,/Ethernet1\/1\s+10\.0\.0\.1\/31/);
});

test('checker round 2 (2): before a cable is fitted, show ip interface brief keeps lane 1\'s address (no empty head row wins the de-dup)',()=>{
 const t=typeCfg(one('arista-7050cx3-32s'),['interface Ethernet1/1','speed forced 25gfull','no switchport','ip address 10.0.0.1/31','interface Ethernet1/2','no switchport','ip address 10.0.0.3/31']);assert.deepEqual(t.bad,[]);
 const out=cli(t.b,'x',['show ip interface brief'],newRt()).out;assert.match(out,/Ethernet1\/1\s+10\.0\.0\.1\/31/);assert.match(out,/Ethernet1\/2\s+10\.0\.0\.3\/31/);
});
