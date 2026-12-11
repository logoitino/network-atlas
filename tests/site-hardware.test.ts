/* Ciena, Ciena XGS-PON, and public commercial/OCP network devices used across DC sites (UCO/EAG/SCU). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,carrier,make,ports,dataPorts,type Board,type Device,type Kind} from '../src/board.ts';
import {applianceModels,modelSource} from '../src/references.ts';
import {specByKey,faceplateCounts} from '../src/specs/index.ts';
import {panelSpec} from '../src/panels.ts';
import {powerProfile,FIXED_PSU} from '../src/power.ts';
import {plugCable} from '../src/liveGuide.ts';
import {cableTypeProblem,cableCompatibilityProblem} from '../src/cabling.ts';
import {readFileSync} from 'node:fs';
import {isTerminalServer} from '../src/service.ts';
import {SFP_OPTICS} from '../src/optics.ts';

const NEW_MODELS:[Kind,string][]=[
 // Ciena & Ciena PON
 ['switch','ciena-8112'],
 ['switch','ciena-3803-mtl'],
 ['patch','pon-splitter-1x32'],
 ['router','ciena-rls'],
 ['router','ciena-waveserver-5'],
 // OCP / DC fabric (complementing Wedge100S, Wedge400, Minipack, Minipack2, Backpack, 7368X4, 7060X6, 7804R4, SN5600, Q3400, GB300)
 ['switch','wedge400c'],
 ['switch','arista-7060dx4-32'],
 ['switch','minipack3'],
 ['switch','arista-7388x5'],
 ['switch','arista-7808r3'],
 // Commercial OOB / office / WAN / lab platforms deployed at UCO, EAG, SCU
 ['server','zpe-nodegrid-t48r'],
 ['switch','qfx10002-72q'],
 ['router','mx304'],
 ['firewall','srx1500'],
 ['router','asr9902'],
 ['router','asr9001'],
 ['switch','c9800-40'],
 ['switch','c9500-32c'],
 ['switch','arista-720xp-48txh'],
 // MPOE / BDF / MDF / IDF / FacNet platforms
 ['switch','arista-7010tx-48'],
 ['switch','arista-7050sx3-48yc8'],
 ['switch','arista-7304x3'],
 ['router','ptx10008'],
 ['router','cisco-8808'],
 ['router','polatis-7000n'],
 ['patch','fap-ose-4u'],
];

const dev=(kind:Kind,modelKey:string,id='d1',extra:Partial<Device>={}):Device=>
 ({...make(kind,0),id,name:id.toUpperCase(),modelKey:modelKey as Device['modelKey'],...extra});

test('all 26 Ciena, PON, OCP and site network devices are registered with public sources, valid faceplates and power profiles',()=>{
 assert.equal(applianceModels.switch.find(m=>!m.meta)?.key,'c9300-48p','Cisco Catalyst 9300-48P stays the first default switch in the equipment tray');
 for(const [kind,key] of NEW_MODELS){
  const list=applianceModels[kind as keyof typeof applianceModels];
  assert.ok(list.some(m=>m.key===key),`missing from applianceModels.${kind}: ${key}`);
  assert.match(modelSource(kind,key)??'',/^https:\/\//,`missing public https source: ${key}`);
  const s=specByKey(key);
  assert.ok(s&&s.vendor&&s.model&&s.source?.url?.startsWith('https://'),`missing spec/source: ${key}`);
  const d=dev(kind,key);
  const p=panelSpec(d);
  assert.ok(p.jacks.length>0,`empty faceplate: ${key}`);
  // in bounds & non-overlapping
  for(const j of p.jacks){
   assert.ok(j.x>=-p.w/2-0.5&&j.x+j.w<=p.w/2+0.5&&j.y>=-p.h/2-0.5&&j.y+j.h<=p.h/2+0.5,`${key} jack ${j.label} out of bounds`);
  }
  for(let i=0;i<p.jacks.length;i++)for(let k=i+1;k<p.jacks.length;k++){
   const a=p.jacks[i],b=p.jacks[k];
   assert.ok(!(a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h),`${key}: ${a.label} overlaps ${b.label}`);
  }
  // faceplate counts agree with spec.ports
  const {spec,panel}=faceplateCounts(d);
  for(const c of new Set([...Object.keys(spec),...Object.keys(panel)])){
   assert.equal(panel[c]??0,spec[c]??0,`${key}: ${c} spec=${spec[c]??0} vs panel=${panel[c]??0}`);
  }
  // power profile present
  assert.ok(powerProfile(d),`missing powerProfile: ${key}`);
  assert.ok(ports(d).length>0,`no ports: ${key}`);
 }
});

test('XGS-PON optics (XGSPON-OLT / XGSPON-ONU) link Ciena 8112 to Ciena 3803-MTL and reject GPON wavelength mismatch',()=>{
 assert.ok((SFP_OPTICS as Record<string,unknown>)['XGSPON-OLT'],'XGSPON-OLT optic exists');
 assert.ok((SFP_OPTICS as Record<string,unknown>)['XGSPON-ONU'],'XGSPON-ONU optic exists');
 const olt=dev('switch','ciena-8112','olt',{optics:{Fo1:'XGSPON-OLT'} as Device['optics']});
 const onu=dev('switch','ciena-3803-mtl','onu');
 const b:Board={...blank(),devices:[olt,onu]};
 const res=plugCable(b,{device:'olt',port:'Fo1'},{device:'onu',port:'Fo1'},'os2-sc-apc');
 assert.ok(res.board&&carrier(res.board,res.board.cables[0]),`8112 XGS-PON OLT ↔ 3803-MTL ONU should link: ${res.reason}`);
 // GPON OLT (1490/1310 nm) must NOT link to XGS-PON ONU (1577/1270 nm) — direct OR through the passive 1x32 splitter
 const gponOlt=dev('switch','ciena-8112','golt',{optics:{Fo1:'GPON-OLT'} as Device['optics']});
 const mismatch=cableTypeProblem({...blank(),devices:[gponOlt,onu]},{device:'golt',port:'Fo1'},{device:'onu',port:'Fo1'},'os2-sc-apc');
 assert.match(mismatch,/XGS-PON|1577|wavelength/i,`GPON OLT ↔ XGS-PON ONU must fail with wavelength mismatch, got: ${mismatch}`);
 const spl=dev('patch','pon-splitter-1x32','spl');
 const xgsPath1=plugCable({...blank(),devices:[olt,spl,onu]},{device:'olt',port:'Fo1'},{device:'spl',port:'Fo1'},'os2-sc-apc').board!;
 const xgsPath2=plugCable(xgsPath1,{device:'spl',port:'Fo2'},{device:'onu',port:'Fo1'},'os2-sc-apc').board!;
 assert.ok(xgsPath2.cables.every(c=>carrier(xgsPath2,c)),'XGS-PON OLT → 1×32 splitter → XGS-PON ONU carries light');
 const badBoard:Board={...blank(),devices:[gponOlt,spl,onu],cables:[
  {id:'c1',a:{device:'golt',port:'Fo1'},b:{device:'spl',port:'Fo1'},media:'fiber',type:'os2-sc-apc'},
  {id:'c2',a:{device:'spl',port:'Fo2'},b:{device:'onu',port:'Fo1'},media:'fiber',type:'os2-sc-apc'},
 ]};
 for(const c of badBoard.cables){
  assert.equal(carrier(badBoard,c),false,`GPON OLT → splitter → XGS-PON ONU must have no carrier on ${c.id}`);
  assert.match(cableCompatibilityProblem(badBoard,c),/wavelength|1577|XGS-PON/i,`expected wavelength mismatch on ${c.id}`);
 }
});

test('ZPE Nodegrid T48R acts as a 48-port OOB terminal server and agrees across power, spec, and tray metadata',()=>{
 const zpe=dev('server','zpe-nodegrid-t48r','cs1');
 assert.equal(isTerminalServer(zpe),true);
 assert.equal(dataPorts(zpe).length,4);
 // FIXED_PSU must agree with spec.psu.fixed for every newly added model
 for(const [,key] of NEW_MODELS){
  const s=specByKey(key)!;
  if(s.psu?.slots)assert.equal(Boolean(s.psu.fixed),FIXED_PSU.has(key),`${key}: spec.psu.fixed must match FIXED_PSU`);
 }
 // Every meta:true switch must match DeviceTray's META classifier
 const traySrc=readFileSync(new URL('../src/ui/DeviceTray.tsx',import.meta.url),'utf8');
 const m=traySrc.match(/const META=(\/[^;]+\/);/);assert.ok(m,'DeviceTray META regex');
 const metaRe=new RegExp(m[1].slice(1,-1));
 for(const sw of applianceModels.switch.filter(x=>x.meta)){
  assert.ok(metaRe.test(sw.key)||/\b(meta|ocp|open compute|facebook)\b/i.test(`${sw.brand} ${sw.model}`),`meta:true switch ${sw.key} must classify into Meta DC`);
 }
});
