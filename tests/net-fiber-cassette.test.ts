/* MPO cassette paths: LC cord → cassette → MPO trunk → cassette → LC cord. Polarity methods A/B/C, port mapping, and the loss
   budget per mated pair decide whether light reaches the far receiver. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCtx,fiberReports} from '../src/net/topology.ts';
import {newLab,place,type Lab} from './scenario-net-kit.ts';
import type {Cable} from '../src/board.ts';
import {seatCabledOptics} from '../src/opticsSeat.ts'; /* cages are empty until a transceiver is seated */

let n=0;
const fib=(a:string,pa:string,z:string,pz:string,x:Partial<Cable>&{polarity?:string;cordPolarity?:string}={}):Cable=>({id:'f'+(n++),a:{device:a,port:pa},b:{device:z,port:pz},media:'fiber',...x} as Cable);
/** S1 Fo3 → cassette panel P1 (front Fo1) ⇢ MPO trunk P1 Mpo1 ↔ P2 Mpo1 ⇢ P2 front Fo1 → S2 Fo3. */
function path(o:{trunk?:'A'|'B'|'C';cords?:['A-B'|'A-A','A-B'|'A-A'];casType?:'A'|'B';farPort?:number;trunkM?:number;s2Port?:string}={}):Lab{const L=newLab();
 place(L,'switch','S1','c9500-48y4c');place(L,'switch','S2','c9500-48y4c');place(L,'patch','P1','fhd-1u-4cas' as never);place(L,'patch','P2','fhd-1u-4cas' as never);
 if(o.casType)for(const id of ['p1','p2'])(L.b.devices.find(d=>d.id===id) as {hw?:object}).hw={cassetteType:o.casType};
 const [c1,c2]=o.cords??['A-B','A-B'];
 L.b={...L.b,cables:[fib('s1','Fo3','p1','Fo1',{cordPolarity:c1}),fib('p1','Mpo1','p2','Mpo1',{polarity:o.trunk??'B',...(o.trunkM?{lengthM:o.trunkM}:{})}),fib('p2',`Fo${o.farPort??1}`,'s2',o.s2Port??'Fo3',{cordPolarity:c2})]};seatCabledOptics(L.b);return L;}
const link=(L:Lab)=>buildCtx(L.b).links.find(l=>(l.a.dev.id==='s1'||l.b.dev.id==='s1')&&(l.a.dev.id==='s2'||l.b.dev.id==='s2'));

test('Method B (Type-B trunk, Type-B cassettes, A-B cords) passes light end to end through 2 cassettes; loss is counted per mated pair',()=>{
 const L=path();const l=link(L);assert.ok(l&&l.up,l?.reason);assert.equal(l!.cables.length,3,'three cable segments, one logical link');
 const r=fiberReports.get(l!.id)!;assert.equal(r.cassettes,2);assert.equal(r.lcPairs,2);assert.equal(r.mpoPairs,2);assert.ok(r.polarityOk&&r.lossDb>1.0&&r.lossDb<1.2,JSON.stringify(r));});

test('polarity: Method A needs one A-A cord; A-B on both ends of a Type-A trunk lands Tx on Tx; Method C with Type-A cassettes works',()=>{
 assert.equal(link(path({trunk:'A',casType:'A',cords:['A-B','A-B']}))!.up,false);assert.match(link(path({trunk:'A',casType:'A',cords:['A-B','A-B']}))!.reason,/transmit lands on transmit/);
 assert.ok(link(path({trunk:'A',casType:'A',cords:['A-B','A-A']}))!.up,'Method A');assert.ok(link(path({trunk:'C',casType:'A'}))!.up,'Method C');});

test('port mapping: a Type-B trunk with Type-A cassettes mirrors the LC positions (port 1 arrives on port 6)',()=>{
 const wrong=path({casType:'A'});assert.equal(link(wrong),undefined,'nothing is patched at far port 6, so no link');
 const mirrored=path({casType:'A',farPort:6});assert.ok(link(mirrored)?.up,'the circuit really appears on far LC 6');assert.ok(fiberReports.get(link(mirrored)!.id)!.remapped);});

test('reach and loss: 25GBASE-SR stops at 100 m on OM4 (306 m: no link); within reach, a thin margin (< 0.5 dB) means CRC errors',()=>{
 const far=link(path({trunkM:300}))!;assert.equal(far.up,false);assert.match(far.reason,/exceeds the 100 m 25GBASE-SR reach on OM4/);
 const T=path({trunkM:60});(T.b as {fiberGrade?:string}).fiberGrade='standard';const tight=link(T)!;assert.ok(tight.up&&(tight.eff??1)<1,`${tight.reason} eff=${tight.eff}`);
 const r=fiberReports.get(tight.id)!;assert.ok(r.notes.some(n=>/checked: TSB-6000/.test(n)),r.notes.join(' | '));});

test('design grade toggle: TIA-568.3-D maxima fail a 25G two-cassette channel; vendor standard grade passes with little margin; low-loss passes — sources cited',()=>{
 const g=(grade:string)=>{const L=path();(L.b as {fiberGrade?:string}).fiberGrade=grade;return L;};
 const tia=link(g('tia-max'))!;assert.equal(tia.up,false);assert.match(tia.reason,/25GBASE-SR channel budget/);
 const std=link(g('standard'))!;assert.ok(std.up&&(std.eff??1)<1,'standard grade: margin under 0.5 dB → CRC');
 const ll=link(g('low-loss'))!;const r=fiberReports.get(ll.id)!;assert.ok(ll.up&&r.grade==='low-loss'&&r.phy==='25GBASE-SR');
 assert.ok(r.notes.some(n=>/802\.3by/.test(n))&&r.notes.some(n=>/low-loss/.test(n)));
 const rt=fiberReports.get(link(g('tia-max'))!.id)!;assert.ok(rt.notes.some(n=>/TIA-568\.3-D/.test(n)));assert.ok(Math.abs(rt.lossDb-(4*0.75+0.108))<0.02,String(rt.lossDb));});

/** S1 Fo45 (100G QSFP28 SR4) ⇢ MPO trunk ⇢ cassette P1 rear Mpo1; front LC 1–4 → four 25G SFP28 ports on S2. */
function breakout(o:{kind?:'breakout-4xLC'|'pairwise';trunk?:'A'|'B';cord?:'A-B'|'A-A';noMode?:boolean}={}):Lab{const L=newLab();
 place(L,'switch','S1','c9500-48y4c');place(L,'switch','S2','c9500-48y4c');place(L,'patch','P1','fhd-1u-4cas' as never);
 (L.b.devices.find(d=>d.id==='p1') as {hw?:object}).hw={cassetteKind:o.kind??'breakout-4xLC'};
 (L.b.devices.find(d=>d.id==='s1') as {optics?:object}).optics={Fo45:'SR4-BO'};if(!o.noMode)(L.b.devices.find(d=>d.id==='s1') as {net?:object}).net={...L.b.devices.find(d=>d.id==='s1')!.net,breakout:{Fo45:{legs:4,speed:'25g'}}}; /* a QSFP28 cage holds a module only when one is seated: 100G-SR4 in breakout mode */
 L.b={...L.b,cables:[fib('s1','Fo45','p1','Mpo1',{polarity:o.trunk??'B'}),...[1,2,3,4].map(j=>fib('p1',`Fo${j}`,'s2',`Fo${2+j}`,{cordPolarity:o.cord??'A-B'}))]};seatCabledOptics(L.b);return L;}
const laneLinks=(L:Lab)=>buildCtx(L.b).links.filter(l=>[l.a,l.b].some(e=>e.dev.id==='s1'&&/^Fo45\/\d$/.test(e.port)));

test('parallel optic breakout through a cassette: a 100G SR4 port becomes four 25G lanes, each an LC duplex channel to its own endpoint',()=>{
 const L=breakout();const ls=laneLinks(L);assert.equal(ls.length,4,JSON.stringify(buildCtx(L.b).links.map(l=>l.a.port+'-'+l.b.port+' '+l.reason)));
 assert.ok(ls.every(l=>l.up&&l.speed===25000),JSON.stringify(ls.map(l=>[l.up,l.speed,l.reason])));
 assert.deepEqual(ls.map(l=>[l.a,l.b].find(e=>e.dev.id==='s1')!.port).sort(),['Fo45/1','Fo45/2','Fo45/3','Fo45/4']);
 assert.deepEqual(ls.map(l=>[l.a,l.b].find(e=>e.dev.id==='s2')!.port).sort(),['Fo3','Fo4','Fo5','Fo6']);});

test('v75: the port behind a breakout cassette needs breakout mode, like one with a breakout cable',()=>{
 const no=laneLinks(breakout({noMode:true}));assert.ok(no.length===4&&no.every(l=>!l.up&&/not configured for breakout \(4 × 25G\)/.test(l.reason)),JSON.stringify(no.map(l=>l.reason)));});

test('breakout needs a breakout cassette and the matching polarity: a pair-wise 12-fibre cassette or an A-A cord on a Type-B trunk gives no light',()=>{
 const pw=laneLinks(breakout({kind:'pairwise'}));assert.ok(pw.length===4&&pw.every(l=>!l.up&&/pair-wise 12-fibre cassette/.test(l.reason)),JSON.stringify(pw.map(l=>l.reason)));
 const aa=laneLinks(breakout({cord:'A-A'}));assert.ok(aa.every(l=>!l.up&&/transmit lands on transmit/.test(l.reason)));
 assert.ok(laneLinks(breakout({trunk:'A',cord:'A-A'})).every(l=>l.up),'Type-A trunk + A-A cords also works');});

test('QA #1/#7/#8: the run verdict is authoritative for every cable, port status, DOM and the trace; polarity changes it; trace labels the real cassette positions',async()=>{
 const {linkDetail}=await import('../src/hardware.ts');const {portStat}=await import('../src/portTelemetry.ts');const {traceRun}=await import('../src/ui/dnd/trace.ts');
 const far=path({trunkM:300});const s1=far.b.devices.find(d=>d.id==='s1')!;
 for(const c of far.b.cables){const ld=linkDetail(far.b,c);assert.equal(ld.up,false,`cable ${c.a.port}-${c.b.port}`);assert.match(ld.reason,/reach/);}
 const ps=portStat(far.b,s1,'Fo3');assert.equal(ps.state,'down');if(ps.dom)assert.ok(ps.dom.rx<=-30&&ps.dom.status==='los',JSON.stringify(ps.dom));
 // polarity selector: Type-A trunk with Type-B cassettes and A-B cords → Tx on Tx everywhere; back to Type-B → up everywhere
 const pa=path({trunk:'A',casType:'A'});for(const c of pa.b.cables)assert.match(linkDetail(pa.b,c).reason,/transmit lands on transmit/);
 const mir=path({trunk:'A'});for(const c of mir.b.cables)assert.match(linkDetail(mir.b,c).reason,/mirrors the fibre order.*Fo6, where nothing is patched/);
 const ok=path();for(const c of ok.b.cables)assert.ok(linkDetail(ok.b,c).up);
 // trace: start at the S1 cord → cassette P1 front Fo1 → P1 rear Mpo1 → trunk → P2 Mpo1 → P2 front Fo1 → S2
 const tr=traceRun(ok.b,ok.b.cables[0].id)!;assert.equal(tr.hops.length,3);assert.deepEqual(tr.hops.map(h=>`${h.from.device}:${h.from.port}>${h.to.device}:${h.to.port}`),['s1:Fo3>p1:Fo1','p1:Mpo1>p2:Mpo1','p2:Fo1>s2:Fo3']);
 assert.deepEqual([tr.start,tr.end].map(e=>e.device+':'+e.port),['s1:Fo3','s2:Fo3']);});

test('QA #3: parseBoard keeps the fibre design grade and cassette type/kind (validated); the verdict survives a save/load',async()=>{
 const {serializeBoard,parseBoard}=await import('../src/board.ts');
 const L=path({trunk:'A',casType:'A',cords:['A-B','A-A']});(L.b as {fiberGrade?:string}).fiberGrade='tia-max';(L.b.devices.find(d=>d.id==='p2') as {hw?:object}).hw={cassetteType:'A',cassetteKind:'pairwise'};
 const back=parseBoard(serializeBoard(L.b));assert.equal(back.fiberGrade,'tia-max');assert.deepEqual(back.devices.find(d=>d.id==='p1')!.hw,{cassetteType:'A'});assert.equal(back.devices.find(d=>d.id==='p2')!.hw?.cassetteKind,'pairwise');
 const BL={b:back} as Lab;assert.equal(link(BL)?.up,link(L)?.up);assert.match(link(BL)!.reason,/25GBASE-SR channel budget/,'tia-max survives reload');
 assert.throws(()=>parseBoard(serializeBoard({...L.b,fiberGrade:'bogus'} as never)),/fibre design grade/);
 const bad=JSON.parse(serializeBoard(L.b));bad.devices.find((d:{id:string})=>d.id==='p1').hw={cassetteType:'Z'};assert.throws(()=>parseBoard(JSON.stringify(bad)),/Invalid hardware state/);});

test('dirty connector inside a cassette run adds 0.75 dB to the path loss and is named in the notes',()=>{
 const L=path();const base=fiberReports.get(link(L)!.id)!.lossDb;
 const p1=L.b.devices.find(d=>d.id==='p1')!;(p1 as {hw?:object}).hw={dirty:{Fo1:true}};const l=link(L)!;const r=fiberReports.get(l.id)!;
 assert.ok(Math.abs(r.lossDb-base-0.75)<0.02,`${base} → ${r.lossDb}`);assert.ok(r.notes.some(n=>/Dirty connector on .*(C1-1|LC 01|Fo1).*IEC 61300-3-35/.test(n)));assert.ok(!l.up||(l.eff??1)<1,'margin gone: CRC or down');});
