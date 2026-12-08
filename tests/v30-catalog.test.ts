import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,carrier,make,ports,parseBoard,serializeBoard,type Board,type Device,dataPorts} from '../src/board.ts';
import {plugCable,acceptsCable,autoLink} from '../src/liveGuide.ts';
import {cableTypeProblem,BREAKOUT,CABLE_TYPES,isServiceCable,type CableType} from '../src/cabling.ts';
import {linkDetail} from '../src/hardware.ts';
import {panelSpec,MODULE_BAYS,MODULE_CARDS,bayCard,jackLegend} from '../src/panels.ts';
import {moduleSlots,moduleOfPort,moduleChoices,seatModule,deviceComponents} from '../src/anatomy.ts';
import {physicalPortForSlot} from '../src/physicalPorts.ts';
import {portMaxRate,poeBudget,portStat} from '../src/portTelemetry.ts';
import {applianceModels} from '../src/references.ts';
import {CABLE_SPEC} from '../src/cableSpec.ts';
import {psuSpec} from '../src/psuSpec.ts';
import {QSFP_OPTICS,SFP_OPTICS} from '../src/optics.ts';

const dev=(id:string,kind:Device['kind'],modelKey:string,o:Partial<Device>={})=>({...make(kind,0),id,name:id.toUpperCase(),modelKey,...o}) as Device;
const KEYS=['arista-7060x6-64pe','arista-7050dx4-32s','arista-7050cx4-24d8','arista-7280cr3a-32d4','arista-7804r4','arista-720xp-48zc2','arista-722xpm-48zy8','arista-710p-16p','nexus-9508','udm-pro-max','ucg-ultra','ucg-max','udr7','ux7','usw-pro-max-24-poe','usw-pro-max-48-poe','usw-enterprise-24-poe','usw-pro-aggregation','usw-flex-25g-8-poe','usw-lite-8-poe','usw-lite-16-poe','u7-pro','u7-pro-max','u7-pro-wall','u7-outdoor','unvr','unvr-pro','g5-bullet','g5-dome'];

test('v30 catalog: every new model is listed with a source, draws its real port counts and names', ()=>{
 const all=Object.entries(applianceModels).flatMap(([k,l])=>l.map(m=>({kind:k,...m})));
 for(const k of KEYS){const m=all.find(x=>x.key===k);assert.ok(m?.source?.startsWith('https://'),k);}
 const n=(k:string,kind:Device['kind']='switch')=>dataPorts(dev('x',kind,k)).length;
 assert.equal(n('arista-7060x6-64pe'),66);assert.equal(n('arista-7050dx4-32s'),34);assert.equal(n('arista-7050cx4-24d8'),34);assert.equal(n('arista-7280cr3a-32d4'),36);
 assert.equal(n('arista-720xp-48zc2'),54);assert.equal(n('arista-722xpm-48zy8'),56);assert.equal(n('arista-710p-16p'),18);
 assert.equal(n('usw-pro-max-24-poe'),26);assert.equal(n('usw-pro-max-48-poe'),52);assert.equal(n('usw-pro-aggregation'),32);assert.equal(n('usw-flex-25g-8-poe'),10);
 assert.equal(n('udm-pro-max','router'),11);assert.equal(n('ucg-ultra','router'),5);assert.equal(n('udr7','router'),5);assert.equal(n('ux7','router'),2);
 const sw=dev('a','switch','arista-720xp-48zc2');assert.equal(portMaxRate(sw,'Cu1'),2500);assert.equal(portMaxRate(sw,'Cu48'),5000);assert.equal(poeBudget(sw),1850,'2 × 1050 W load-sharing (Arista datasheet)');assert.equal(poeBudget({...sw,hw:{psus:[{slot:2,installed:false}]}} as Device),909,'single 1050 W: 909 W typical');
 assert.equal(physicalPortForSlot(dev('a','switch','arista-7060x6-64pe'),'Fo1')?.connector,'OSFP');
 assert.equal(panelSpec(dev('a','switch','arista-7060x6-64pe')).jacks.filter(j=>j.slot).map(j=>jackLegend(j)).slice(0,4).join(','),'1,2,3,4');
 assert.equal(portMaxRate(dev('u','ap','u7-pro-max'),'Cu1'),2500);
 // UniFi Lite 8: only ports 1–4 source PoE
 const lite=dev('l','switch','usw-lite-8-poe'),ap=dev('ap','ap','u7-pro');let b:Board={...blank(),devices:[lite,ap]};
 b=plugCable(b,{device:'l',port:'Cu1'},{device:'ap',port:'Cu1'},'cat6-ethernet').board!;assert.equal(portStat(b,lite,'Cu1').poe?.watts!>0,true);
 assert.ok(psuSpec(dev('x','switch','nexus-9508'))?.pid.startsWith('N9K-PAC'));assert.equal(psuSpec(dev('x','router','udm-pro-max'))?.fixed,true);
});

test('modules: swap Catalyst NMs and C9400/Nexus/7800R4 line cards; ports follow the card, default names stay stable', ()=>{
 const c=dev('c','switch','c9300-48p');assert.equal(bayCard(c,'NM')!.pid,'C9300-NM-8X');assert.deepEqual(moduleChoices(c,'NM').map(x=>x.pid).slice(0,2),['C9300-NM-8X','C9300-NM-4G']);
 const m4={...c,hw:{modules:[{slot:'NM',installed:true,model:'C9300-NM-4M'}]}};assert.deepEqual(ports(m4).filter(p=>/^Cu(49|5\d)$/.test(p)),['Cu49','Cu50','Cu51','Cu52']);assert.equal(portMaxRate(m4,'Cu50'),10000);assert.equal(moduleOfPort(m4,'Cu50'),'NM');
 const q={...c,hw:{modules:[{slot:'NM',installed:true,model:'C9300-NM-2Q'}]}};assert.equal(physicalPortForSlot(q,'Fo1')?.connector,'QSFP+');
 const w=dev('w','switch','wedge100s-32x');const r=plugCable({...blank(),devices:[q,w]},{device:'c',port:'Fo1'},{device:'w',port:'Fo1'},'qsfpp-dac');assert.ok(r.board&&carrier(r.board,r.board.cables[0]),r.reason);assert.equal(portMaxRate(r.board!.devices[0],'Fo1'),40000);
 assert.ok(!plugCable({...blank(),devices:[q,w]},{device:'c',port:'Fo1'},{device:'w',port:'Fo1'},'qsfp28-dac').board,'a 100G QSFP28 DAC does not run in a 40G QSFP+ cage');
 // seating a card drops cables that lost their port
 const pc=dev('pc','workstation','optiplex-7010t');let b:Board={...blank(),devices:[c,pc]};
 const lr=plugCable({...b,devices:[c,dev('s','switch','c9500-48y4c')]},{device:'c',port:'Fo5'},{device:'s',port:'Fo1'},'os2-lc-lc');assert.ok(lr.board);b=lr.board!;
 const s=seatModule(b,c,'NM','C9300-NM-2Y');assert.equal(s.dropCables.length,1);
 // C9407R: untouched cards keep v28 names; swapped card gets its own range
 const k=dev('k','switch','c9407r'),p0=dataPorts(k);assert.equal(p0.length,176);
 const k2={...k,hw:{modules:[{slot:'LC2',installed:true,model:'C9400-LC-48HX'}]}},p2=dataPorts(k2);
 assert.ok(p2.includes('Cu97')&&p2.includes('Cu1201')&&!p2.includes('Cu49'));assert.equal(portMaxRate(k2,'Cu1201'),10000);assert.equal(moduleOfPort(k2,'Cu1201'),'LC2');
 assert.ok(moduleSlots(k).some(m=>/C9400-LC-BLANK.*empty/.test(m.model)));
 const nx=dev('n','switch','nexus-9508');assert.equal(dataPorts(nx).length,36+36+52+36);assert.equal(panelSpec(nx).jacks.find(j=>j.slot==='Fo401')?.label,'Ethernet4/1');
 const nx2={...nx,hw:{modules:[{slot:'LC5',installed:true,model:'N9K-X9716D-GX'}]}};assert.equal(dataPorts(nx2).length,160+16);assert.equal(physicalPortForSlot(nx2,'Fo501')?.connector,'QSFP-DD');
 const r4=dev('r','switch','arista-7804r4');assert.equal(dataPorts(r4).length,72);assert.equal(physicalPortForSlot(r4,'Fo301')?.connector,'OSFP');
 assert.ok(deviceComponents(r4).some(x=>x.id==='module:LC3'));
 for(const [mk,bays] of Object.entries(MODULE_BAYS))for(const bay of bays)for(const p of bay.options)assert.ok(MODULE_CARDS[p],`${mk} ${bay.bay} ${p}`);
 assert.equal(parseBoard(serializeBoard({...blank(),devices:[k2]})).devices[0].hw?.modules?.[0].model,'C9400-LC-48HX');
});

test('optics: copper SFP modules, 25G BiDi pairs, CWDM/DWDM, 40G QSFP+, OpenZR+, breakout harness', ()=>{
 const a=dev('a','switch','c9500-48y4c'),z=dev('z','switch','c9500-48y4c',{id:'z'}),pc=dev('pc','workstation','optiplex-7010t');
 let r=plugCable({...blank(),devices:[a,pc]},{device:'a',port:'Fo1'},{device:'pc',port:'Cu1'},'cat6a-ethernet');assert.ok(r.board,r.reason);assert.equal(r.board!.devices[0].optics?.Fo1,'T1G','a 1G desktop NIC gets a 1000BASE-T SFP (GLC-TE), not a 10GBASE-T SFP+');assert.ok(carrier(r.board!,r.board!.cables[0]));
 assert.equal(autoLink({...blank(),devices:[a,pc]},'a','pc').board,undefined,'quick-link never improvises a copper SFP');
 const L=(b:Board,m:number)=>{const c={...b.cables[0],lengthM:m};return linkDetail({...b,cables:[c]},c);};
 const r10={...r.board!,devices:r.board!.devices.map((d,i)=>i===0?{...d,optics:{...d.optics,Fo1:'T10G' as const}}:d)} as Board; /* a 10GBASE-T SFP+ seated by hand */
 assert.match(L(r10,40).reason,/30 m reach of 10GBASE-T SFP\+/);
 const bx=(oa:string,oz:string)=>{const b={...blank(),devices:[{...a,optics:{Fo1:oa}},{...z,optics:{Fo1:oz}}]} as Board;const p=plugCable(b,{device:'a',port:'Fo1'},{device:'z',port:'Fo1'},'os2-lc-lc');return p.board&&carrier(p.board,p.board.cables[0]);};
 assert.equal(bx('BX25-U','BX25-D'),true);assert.ok(!bx('BX25-U','BX25-U'));assert.equal(bx('DWDM25T','DWDM25T'),true);
 assert.equal(SFP_OPTICS.DWDM10T.reachM,80000);assert.match(SFP_OPTICS.DWDM10T.grid!,/C-band/);
 // OpenZR+ 400G over 100 km single span
 const x=dev('x','switch','arista-7050dx4-32s'),y=dev('y','switch','arista-7050dx4-32s',{id:'y'});
 let zb={...blank(),devices:[{...x,optics:{Fo1:'ZRP-400'}},{...y,optics:{Fo1:'ZRP-400'}}]} as Board;zb=plugCable(zb,{device:'x',port:'Fo1'},{device:'y',port:'Fo1'},'os2-lc-lc').board!;assert.ok(L(zb,100000).up);assert.equal(QSFP_OPTICS['ZRP-400'].rate,400);
 // 100G-SR4 → 4 × 25G SR over an MPO-12 → LC harness
 const h=dev('h','switch','wedge100s-32x'),servers=[1,2,3,4].map(i=>dev(`s${i}`,'server','r760',{id:`s${i}`}));let hb:Board={...blank(),devices:[h,...servers]};
 for(let i=1;i<=4;i++){const p=plugCable(hb,{device:'h',port:'Fo1'},{device:`s${i}`,port:'Fo1'},'mpo12-lc-harness-om4');assert.ok(p.board,p.reason);hb=p.board!;}
 assert.equal(hb.devices[0].optics?.Fo1,'SR4-BO');assert.ok(hb.cables.every(c=>carrier(hb,c)));assert.equal(portMaxRate(hb.devices[1],'Fo1'),25000);assert.deepEqual(hb.cables.map(c=>c.lane),[1,2,3,4]);
 assert.equal(BREAKOUT['osfp-8x100g-dac']!.legs,8);
});

test('cables: MPO polarity, OM5/MPO-24, AEC, armored OSP, 800G breakouts; console cables and power cords live on the service plane', ()=>{
 const w=dev('w','switch','wedge100s-32x'),v=dev('v','switch','wedge100s-32x',{id:'v'});
 let b={...blank(),devices:[{...w,optics:{Fo1:'SR4'}},{...v,optics:{Fo1:'SR4'}}]} as Board;b=plugCable(b,{device:'w',port:'Fo1'},{device:'v',port:'Fo1'},'mpo12-om4').board!;assert.ok(carrier(b,b.cables[0]));
 const A={...b,cables:[{...b.cables[0],polarity:'A' as const}]};assert.match(linkDetail(A,A.cables[0]).reason,/Type A/);
 assert.ok(plugCable({...blank(),devices:[w,v]},{device:'w',port:'Fo1'},{device:'v',port:'Fo1'},'mpo12-om5').board,'OM5 MPO carries SR4');
 const s8=dev('s','switch','arista-7050dx4-32s'),t8=dev('t','switch','arista-7050dx4-32s',{id:'t'});const m24=plugCable({...blank(),devices:[s8,t8]},{device:'s',port:'Fo1'},{device:'t',port:'Fo1'},'mpo24-om4');assert.ok(m24.board,m24.reason);assert.equal(m24.board!.devices[0].optics?.Fo1,'SR8-400');
 const aec=plugCable({...blank(),devices:[s8,t8]},{device:'s',port:'Fo1'},{device:'t',port:'Fo1'},'qsfpdd-aec');assert.ok(aec.board&&carrier(aec.board,aec.board.cables[0]),aec.reason);
 const osp=plugCable({...blank(),devices:[dev('a','switch','c9500-48y4c'),dev('z','switch','c9500-48y4c',{id:'z'})]},{device:'a',port:'Fo1'},{device:'z',port:'Fo1'},'os2-armored-osp');assert.ok(osp.board&&carrier(osp.board,osp.board.cables[0]));
 const sx=dev('x','switch','arista-7060x6-64pe');let ob:Board={...blank(),devices:[sx,s8]};const o=plugCable(ob,{device:'x',port:'Fo1'},{device:'s',port:'Fo1'},'osfp-2x400g-dac');assert.ok(o.board&&carrier(o.board,o.board.cables[0]),o.reason);
 for(const t of Object.keys(CABLE_TYPES) as CableType[])assert.ok(CABLE_SPEC[t],t);
 assert.ok(isServiceCable('pwr-c13-c14')&&isServiceCable('console-rollover'));
 assert.match(acceptsCable({...blank(),devices:[w]},{device:'w',port:'Fo1'},'pwr-c19-c20').reason,/power cord: it plugs a PSU inlet/);
 assert.match(cableTypeProblem({...blank(),devices:[w,v]},{device:'w',port:'Fo1'},{device:'v',port:'Fo1'},'console-usbc'),/network data port.*USB-C console/);
 assert.equal(CABLE_SPEC['pwr-l630-c19'].connectors[0].name,'NEMA L6-30P (circuit receptacle)');
});

test('v28 QA: real PSU PIDs, airflow choices only with variants, empty cages, cable tooltip, MPO polarity setter', async ()=>{
 const {airflowOptions}=await import('../src/psuSpec.ts');const {psuBays}=await import('../src/hardware.ts');const {cableTooltip}=await import('../src/cableSpec.ts');const {setCablePolarity,mpoPolarityChoices}=await import('../src/cabling.ts');
 const k=dev('k','switch','c9407r');assert.equal(new Set(airflowOptions(k,'psu').map(o=>o.dir)).size,1);assert.equal(airflowOptions(k,'psu')[0].pid,'C9400-PWR-3200AC');
 const bad={...k,hw:{psus:[{slot:1,installed:true,model:'PSU · port-side exhaust'}]}} as Device;assert.equal(psuBays(bad)[0].model,'C9400-PWR-3200AC');
 assert.ok(new Set(airflowOptions(dev('n','switch','arista-7060x6-64pe'),'psu').map(o=>o.dir)).size>=2);
 const x=dev('x','switch','arista-7060x6-64pe');assert.equal(portStat({...blank(),devices:[x]},x,'Fo1').dom,undefined);
 assert.match(cableTooltip('om4-lc-lc'),/^OM4[^\n]*\nStandard: /);assert.equal(mpoPolarityChoices('om4-lc-lc').length,0);assert.equal(mpoPolarityChoices('mpo12-om4')[0].value,'B');
 const w=dev('w','switch','wedge100s-32x'),v=dev('v','switch','wedge100s-32x',{id:'v'});let b={...blank(),devices:[{...w,optics:{Fo1:'SR4'}},{...v,optics:{Fo1:'SR4'}}]} as Board;b=plugCable(b,{device:'w',port:'Fo1'},{device:'v',port:'Fo1'},'mpo12-om4').board!;
 const a=setCablePolarity(b,b.cables[0].id,'A');assert.equal(a.cables[0].polarity,'A');assert.equal(setCablePolarity(a,a.cables[0].id,'B').cables[0].polarity,undefined);
});
