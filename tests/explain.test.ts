import {budget} from './timing.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {CABLE_TYPES,type CableType} from '../src/cabling.ts';
import {transceivers,type OpticKind} from '../src/hardware.ts';
import {CABLE_INFO,OPTIC_INFO,explainCable,explainEndpoint,explainModule,type Explain} from '../src/explain.ts';
import {plugCable} from '../src/liveGuide.ts';
import {metaPodPreset,campusPreset} from '../src/presets.ts';
import {opticsStarter,starter} from '../src/board.ts';

const full=(x:Explain,tag:string)=>{assert.ok(x.title&&x.summary,tag);assert.ok(x.why.length>0,`${tag} why`);assert.ok(x.specs.length>0,`${tag} specs`);assert.ok(x.install.length>0,`${tag} install`);};

test('every cable type and optic has non-empty knowledge', ()=>{
 for(const t of Object.keys(CABLE_TYPES) as CableType[]){const i=CABLE_INFO[t];assert.ok(i.why.length&&i.specs.length&&i.install.length&&i.summary,t);}
 for(const o of Object.keys(transceivers) as OpticKind[]){const i=OPTIC_INFO[o];assert.ok(i&&i.why.length&&i.specs.length&&i.install.length&&i.summary,o);}
 assert.ok(CABLE_INFO['om4-lc-lc'].specs.some(([k,v])=>k==='Color code'&&/Aqua/.test(v)));
 assert.ok(CABLE_INFO['cat6-ethernet'].specs.some(([,v])=>/55 m/.test(v)));
 assert.ok(CABLE_INFO['cat6a-ethernet'].specs.some(([,v])=>/100 m/.test(v)));
});

test('explainCable covers every cable in the presets with full content', ()=>{
 for(const b of [metaPodPreset(),campusPreset(),starter()])for(const c of b.cables){const x=explainCable(b,c.id);full(x,`${c.type}`);assert.deepEqual(x.warnings,[],`${c.type}: ${x.warnings.join(' | ')}`);}
});

test('mismatched or down links produce warnings', ()=>{
 const b=opticsStarter();const fiber=b.cables.find(c=>c.media==='fiber')!;
 const x=explainCable(b,fiber.id);assert.ok(x.warnings.length>0,'LR vs SR mismatch in the optics starter');
 const pod=metaPodPreset();const up=pod.cables.find(c=>c.type==='os2-lc-lc')!;
 const rsw=pod.devices.find(d=>d.id===up.a.device)!;rsw.optics={...rsw.optics,[up.a.port]:'SR4'};
 assert.ok(explainCable(pod,up.id).warnings.some(w=>/mismatch|same|optic/i.test(w)));
 const off=metaPodPreset();off.devices.find(d=>d.id===off.cables[0].a.device)!.power=false;
 assert.ok(explainCable(off,off.cables[0].id).warnings.length>0);
});

test('endpoints: access PoE port, cage, patch panel, management jack, Yosemite multi-host NIC, ORv3 busbar', ()=>{
 const s=starter(),sw=s.devices.find(d=>d.kind==='switch')!;
 const acc=explainEndpoint(s,{device:sw.id,port:'Cu1'});full(acc,'access');assert.ok(acc.why.some(w=>/PoE/.test(w)));assert.equal(acc.connector.family,'RJ45');
 const up=explainEndpoint(s,{device:sw.id,port:'Fo1'});assert.ok(up.why.some(w=>/uplink/i.test(w)));
 const b:Board=blank(),patch:Device={...make('patch',0),id:'p'},w100:Device={...make('switch',1),id:'w',modelKey:'wedge100s-32x'},yv3:Device={...make('server',2),id:'y',modelKey:'yosemite-v3'},pwr:Device={...make('power',3),id:'pw'};
 b.devices=[patch,w100,yv3,pwr];
 assert.ok(explainEndpoint(b,{device:'p',port:'Fo3'}).why.some(w=>/structured cabling.*Fo4/.test(w)));
 assert.match(explainEndpoint(b,{device:'w',port:'eth0 · OOB management (RJ-45)'}).summary,/management/);
 assert.match(explainEndpoint(b,{device:'w',port:'Console · RS-232 (RJ-45)'}).connector.family,/console/);
 assert.ok(explainEndpoint(b,{device:'w',port:'Fo5'}).why.some(w=>/plane/.test(w)));
 assert.ok(explainEndpoint(b,{device:'y',port:'Fo1'}).why.some(w=>/multi-host/.test(w)));
 const bus=explainEndpoint(b,{device:'pw',port:'busbar'});assert.equal(bus.connector.img,'busbar');full(bus,'busbar');
});

test('explainModule explains the seated optic and flags far-end mismatch', ()=>{
 const pod=metaPodPreset(),up=pod.cables.find(c=>c.type==='os2-lc-lc')!;
 const m=explainModule(pod,up.a)!;full(m,'module');assert.match(m.title,/FR4|CWDM4/);assert.deepEqual(m.warnings,[]);
 const dac=pod.cables.find(c=>c.type==='qsfp28-dac')!;assert.equal(explainModule(pod,dac.a)!.connector.family,'DAC');
 const s=starter(),pc=s.devices.find(d=>d.kind==='workstation')!;assert.equal(explainModule(s,{device:pc.id,port:'Cu1'}),undefined);
 const w=plugCable((()=>{const b=blank();b.devices=[{...make('switch',0),id:'a',name:'A',modelKey:'wedge400'},{...make('switch',0),id:'b',name:'B',modelKey:'minipack2',optics:{Fo1:'CWDM4'}}];return b;})(),{device:'a',port:'Fo5'},{device:'b',port:'Fo2'},'os2-lc-lc').board!;
 w.devices[1].optics={...w.devices[1].optics,Fo2:'CWDM4'};assert.ok(explainModule(w,{device:'a',port:'Fo5'})!.warnings.some(w=>/Far end/.test(w)));
});

test('explain calls are fast (< 2 ms each)', ()=>{
 const pod=metaPodPreset();let n=0;const t=performance.now();
 for(let k=0;k<5;k++)for(const c of pod.cables){explainCable(pod,c.id);explainEndpoint(pod,c.a);explainModule(pod,c.b);n+=3;}
 const per=(performance.now()-t)/n;assert.ok(per<budget(2),`${per.toFixed(3)} ms per call`);
});
