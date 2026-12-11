import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,carrier,make,ports,type Board,type Device} from '../src/board.ts';
import {plugCable} from '../src/liveGuide.ts';
import {cageClass,cableTypeProblem} from '../src/cabling.ts';
import {linkDetail,transceivers,opticsForPort} from '../src/hardware.ts';
import {QSFP_OPTICS,SFP_OPTICS,OPTIC_TAB_COLOR,opticReachOn,opticSpec} from '../src/optics.ts';
import {portMaxRate} from '../src/portTelemetry.ts';
import {OPTIC_INFO} from '../src/explain.ts';
import {OPTICS,opticForSim} from '../src/dc/catalog.ts';

const sw=(id:string,modelKey:string,i=0)=>({...make('switch',i),id,name:id.toUpperCase(),modelKey}) as Device;
const port=(d:Device,cls:string)=>ports(d).find(p=>cageClass(d,p)===cls)!;
const len=(b:Board,m:number):Board=>({...b,cables:b.cables.map(c=>({...c,lengthM:m}))});
const at=(b:Board,m:number)=>{const L=len(b,m);return linkDetail(L,L.cables[0]);};

test('every modelled optic carries public physical data and a pull-tab colour', ()=>{
 for(const [k,s] of [...Object.entries(SFP_OPTICS),...Object.entries(QSFP_OPTICS)]){
  if(k.startsWith('DAC')||k.startsWith('AOC')||k.startsWith('AEC')||k.startsWith('ACC')||(s as {mode?:string}).mode==='copper')continue;
  assert.ok(s.wavelength>0&&s.reachM>0&&(s.powerW??0)>0&&s.connector&&s.fibre&&s.source,k);
  assert.ok(s.rxSens!==undefined&&s.txMin!==undefined&&s.txMax!==undefined&&s.rxSens<s.txMax!,`${k} Tx/Rx`);
  assert.match(OPTIC_TAB_COLOR[k],/^#[0-9a-f]{6}$/,k);assert.ok(OPTIC_INFO[k as keyof typeof OPTIC_INFO],`${k} explained`);
  assert.ok(opticForSim(k),`${k} maps to a catalogue optic`);
 }
 // pull-tab conventions
 assert.equal(OPTIC_TAB_COLOR.ER,'#dc2626');assert.equal(OPTIC_TAB_COLOR.ZR,'#f4f4f5');assert.equal(OPTIC_TAB_COLOR.LR4,'#2563eb');assert.equal(OPTIC_TAB_COLOR.CWDM4,'#16a34a');
 assert.equal(opticReachOn('CWDM4','OS2'),500);assert.equal(opticReachOn('CWDM4-2K','OS2'),2000);assert.equal(opticReachOn('BIDI40','OM4'),150);assert.equal(opticReachOn('SR8-400','OM3'),70);
 assert.equal(opticReachOn('LR4','OM4'),0,'single-mode optic on multimode fibre');
 assert.equal(OPTICS['qsfp28-100g-lr4'].simKey,'LR4');assert.match(OPTIC_INFO.LR4.specs.map(s=>s.join(' ')).join(';'),/Rx sensitivity -10.6 dBm/);
 assert.ok(Object.keys(transceivers).every(k=>k==='empty'||opticSpec(k)||k.startsWith('DAC')||k==='AOC100'));
});

test('SFP long-reach optics: ER/ZR are 10G, LX/ZX 1G; both ends must match; OM3/OM5 carry SR', ()=>{
 const a=sw('a','c9500-48y4c',0),z=sw('z','c9500-48y4c',1),fa=port(a,'SFP28')??'Fo1';
 assert.deepEqual(opticsForPort(a,'Fo1'),['SR','LR','LX','ZX','ER','ZR','CWDM10','CWDM25','DWDM10T','DWDM25T','BX25-U','BX25-D','T1G','T10G','GPON-OLT','GPON-ONT','XGSPON-OLT','XGSPON-ONU','DAC','empty']);
 let b:Board={...blank(),devices:[{...a,optics:{Fo1:'ER'}},{...z,optics:{Fo1:'ER'}}]};void fa;
 b=plugCable(b,{device:'a',port:'Fo1'},{device:'z',port:'Fo1'},'os2-lc-lc').board!;assert.ok(carrier(b,b.cables[0]));
 assert.equal(portMaxRate(b.devices[0],'Fo1'),10000,'ER is a 10G optic in a 25G cage');
 assert.match(at(b,45000).reason,/exceeds the 40 km reach of 10G ER/);assert.ok(at(b,35000).up);
 const mixed={...b,devices:[b.devices[0],{...b.devices[1],optics:{Fo1:'LR'}}]};assert.match(linkDetail(mixed,mixed.cables[0]).reason,/same optic type/);
 for(const t of ['om3-lc-lc','om5-lc-lc'] as const){const r=plugCable({...blank(),devices:[a,z]},{device:'a',port:'Fo1'},{device:'z',port:'Fo1'},t);assert.ok(r.board&&carrier(r.board,r.board.cables[0]),t);}
 const om3=plugCable({...blank(),devices:[a,z]},{device:'a',port:'Fo1'},{device:'z',port:'Fo1'},'om3-lc-lc').board!;
 assert.match(at(om3,90).reason,/70 m reach of SR · 850 nm on OM3/);
});

test('QSFP long-reach, single-lambda, BiDi and 400G optics seat and respect reach', ()=>{
 const w=sw('w','wedge100s-32x',0),v=sw('v','wedge100s-32x',1),q=port(w,'QSFP28');
 // LR4 preset on both ends: plugCable keeps it, 10 km reach
 let b:Board={...blank(),devices:[{...w,optics:{[q]:'LR4'}},{...v,optics:{[q]:'LR4'}}]};
 b=plugCable(b,{device:'w',port:q},{device:'v',port:q},'os2-lc-lc').board!;assert.equal(b.devices[0].optics?.[q],'LR4');assert.ok(carrier(b,b.cables[0]));
 assert.ok(!at(b,12000).up);assert.ok(at(b,9000).up);
 // BiDi over duplex multimode LC
 const bi=plugCable({...blank(),devices:[w,v]},{device:'w',port:q},{device:'v',port:q},'om4-lc-lc').board!;assert.equal(bi.devices[0].optics?.[q],'BIDI100');assert.ok(carrier(bi,bi.cables[0]));
 // default stays the OCP CWDM4 for OS2 LC
 const cw=plugCable({...blank(),devices:[{...w,optics:{}},{...v,optics:{}}]},{device:'w',port:q},{device:'v',port:q},'os2-lc-lc').board!;assert.equal(cw.devices[0].optics?.[q],'CWDM4');
 // 400G
 const x=sw('x','wedge400',0),y=sw('y','wedge400',1),dd=port(x,'QSFP-DD');
 const sr8=plugCable({...blank(),devices:[x,y]},{device:'x',port:dd},{device:'y',port:dd},'mpo16-om4').board!;assert.equal(sr8.devices[0].optics?.[dd],'SR8-400');assert.ok(carrier(sr8,sr8.cables[0]));
 let zr:Board={...blank(),devices:[{...x,optics:{[dd]:'ZR-400'}},{...y,optics:{[dd]:'ZR-400'}}]};zr=plugCable(zr,{device:'x',port:dd},{device:'y',port:dd},'os2-lc-lc').board!;
 assert.ok(at(zr,100000).up);assert.equal(portMaxRate(zr.devices[0],dd),400000);
 assert.match(cableTypeProblem({...blank(),devices:[w,v]},{device:'w',port:q},{device:'v',port:q},'mpo16-om4'),/QSFP|cage|MPO/i);
});

test('copper categories: Cat5e/Cat8 mate RJ-45; Cat8 is limited to 30 m', ()=>{
 const s=sw('s','c9300-48p',0),pc={...make('workstation',1),id:'pc',name:'PC',modelKey:'optiplex-7010t'} as Device;
 for(const t of ['cat5e-ethernet','cat8-ethernet'] as const){const r=plugCable({...blank(),devices:[s,pc]},{device:'s',port:'Cu1'},{device:'pc',port:'Cu1'},t);assert.ok(r.board&&carrier(r.board,r.board.cables[0]),t);}
 const c8=plugCable({...blank(),devices:[s,pc]},{device:'s',port:'Cu1'},{device:'pc',port:'Cu1'},'cat8-ethernet').board!;
 assert.match(at(c8,40).reason,/30 m reach of Cat8/);
});

test('GPON: ONT PON port (SC/APC) takes only the OS2 SC/APC drop; ISP SFP gets a class B+ OLT optic; home plan links ISP → ONT → router and pings 8.8.8.8', async ()=>{
 const {planNetwork,defaultRequest}=await import('../src/planner/index.ts');const {createNetRuntime}=await import('../src/net/engine.ts');const {acceptsCable}=await import('../src/liveGuide.ts');
 const ont={...make('router',0),id:'ont',name:'ONT',modelKey:'nokia-g-010g-p'} as Device,isp={...make('router',1),id:'isp',name:'ISP',modelKey:'c8300-2n2s-4t2x'} as Device;
 assert.ok(ports(ont).includes('Fo1'));const b0:Board={...blank(),devices:[isp,ont]};
 assert.equal(acceptsCable(b0,{device:'ont',port:'Fo1'},'os2-lc-lc').ok,false);assert.equal(acceptsCable(b0,{device:'ont',port:'Fo1'},'os2-sc-apc').ok,true);
 const sfp=ports(isp).find(p=>cageClass(isp,p)===undefined&&/^Fo/.test(p))!;
 const r=plugCable(b0,{device:'isp',port:sfp},{device:'ont',port:'Fo1'},'os2-sc-apc');assert.ok(r.board,r.reason);const b=r.board!;
 assert.equal(b.devices[0].optics?.[sfp],'GPON-OLT');assert.ok(carrier(b,b.cables[0]));assert.equal(portMaxRate(b.devices[1],'Fo1'),2488);
 assert.ok(!linkDetail({...b,cables:[{...b.cables[0],lengthM:25000}]},{...b.cables[0],lengthM:25000}).up,'beyond the 20 km class B+ reach');
 const two={...b0,devices:[isp,{...isp,id:'isp2',name:'ISP2'} as Device]};const r2=plugCable(two,{device:'isp',port:sfp},{device:'isp2',port:sfp},'os2-sc-apc');assert.ok(r2.board&&carrier(r2.board,r2.board.cables[0]),'OLT SFP ↔ ONT SFP stick');
 assert.equal(SFP_OPTICS['GPON-OLT'].txNm,1490);assert.equal(SFP_OPTICS['GPON-ONT'].txNm,1310);assert.equal(SFP_OPTICS['GPON-ONT'].reachM,20000);
 const p=planNetwork(defaultRequest('home')).board,o=p.devices.find(d=>d.modelKey==='nokia-g-010g-p')!;assert.ok(o,'home plan has the ONT');
 const oc=p.cables.filter(c=>c.a.device===o.id||c.b.device===o.id);assert.deepEqual(oc.map(c=>c.type).sort(),['cat6-ethernet','os2-sc-apc']);assert.ok(oc.every(c=>carrier(p,c)));
 const pc=p.devices.find(d=>d.kind==='workstation')!;const rt=createNetRuntime();rt.ping(p,pc.id,'8.8.8.8');assert.ok(rt.ping(p,pc.id,'8.8.8.8',{count:3}).replies?.some(x=>x.type==='echo-reply'));
});
