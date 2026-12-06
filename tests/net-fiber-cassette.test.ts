/* MPO cassette paths: LC cord → cassette → MPO trunk → cassette → LC cord. Polarity methods A/B/C, port mapping, and the loss
   budget per mated pair decide whether light reaches the far receiver. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildCtx,fiberReports} from '../src/net/topology.ts';
import {newLab,place,type Lab} from './scenario-net-kit.ts';
import type {Cable} from '../src/board.ts';

let n=0;
const fib=(a:string,pa:string,z:string,pz:string,x:Partial<Cable>&{polarity?:string;cordPolarity?:string}={}):Cable=>({id:'f'+(n++),a:{device:a,port:pa},b:{device:z,port:pz},media:'fiber',...x} as Cable);
/** S1 Fo3 → cassette panel P1 (front Fo1) ⇢ MPO trunk P1 Mpo1 ↔ P2 Mpo1 ⇢ P2 front Fo1 → S2 Fo3. */
function path(o:{trunk?:'A'|'B'|'C';cords?:['A-B'|'A-A','A-B'|'A-A'];casType?:'A'|'B';farPort?:number;trunkM?:number;s2Port?:string}={}):Lab{const L=newLab();
 place(L,'switch','S1','c9500-48y4c');place(L,'switch','S2','c9500-48y4c');place(L,'patch','P1','fhd-1u-4cas' as never);place(L,'patch','P2','fhd-1u-4cas' as never);
 if(o.casType)for(const id of ['p1','p2'])(L.b.devices.find(d=>d.id===id) as {hw?:object}).hw={cassetteType:o.casType};
 const [c1,c2]=o.cords??['A-B','A-B'];
 L.b={...L.b,cables:[fib('s1','Fo3','p1','Fo1',{cordPolarity:c1}),fib('p1','Mpo1','p2','Mpo1',{polarity:o.trunk??'B',...(o.trunkM?{lengthM:o.trunkM}:{})}),fib('p2',`Fo${o.farPort??1}`,'s2',o.s2Port??'Fo3',{cordPolarity:c2})]};return L;}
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

test('loss budget: a long multimode trunk at 25G exceeds the 1.9 dB channel budget — no link; margin under 0.5 dB means CRC errors',()=>{
 const far=link(path({trunkM:300}))!;assert.equal(far.up,false);assert.match(far.reason,/exceeds the 1.9 dB channel budget/);
 const tight=link(path({trunkM:140}))!;assert.ok(tight.up&&(tight.eff??1)<1,`${tight.reason} eff=${tight.eff}`);});
