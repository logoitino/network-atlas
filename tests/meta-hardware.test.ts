import {linkDetail} from '../src/hardware.ts';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,carrier,make,mountIssue,parseBoard,ports,type Board,type Device,type Kind,type Rack,dataPorts} from '../src/board.ts';
import {applianceModels,modelSource} from '../src/references.ts';
import {panelSpec,rackFaceW,rackUnitH,META_SLOTS} from '../src/panels.ts';
import {CABLE_STYLE,CABLE_TYPES,cableTypeProblem,cableCompatibilityProblem,type CableType} from '../src/cabling.ts';
import {acceptsCable,plugCable} from '../src/liveGuide.ts';
import {portStat} from '../src/portTelemetry.ts';
import {metaPodPreset,campusPreset} from '../src/presets.ts';
import {sceneAppliance} from '../src/sceneCableAnchors.ts';
import {disposeGroup} from '../src/chassis.ts';

const META=Object.values(applianceModels).flat().filter(m=>m.meta);
const kindOf=(key:string)=>(Object.keys(applianceModels) as Kind[]).find(k=>applianceModels[k as keyof typeof applianceModels].some(m=>m.key===key))!;
const devOf=(key:string,extra:Partial<Device>={}):Device=>({...make(kindOf(key),0),modelKey:key as Device['modelKey'],...extra});

test('fixed FBOSS model keys exist and every Meta model cites a public source', ()=>{
 for(const k of ['wedge100s-32x','wedge400','minipack','minipack2','backpack'])assert.ok(META.some(m=>m.key===k),k);
 for(const m of META)assert.match(modelSource(kindOf(m.key),m.key)??'',/^https:\/\//,m.key);
});

test('every Meta model has an in-bounds, non-overlapping jack for each simulated slot', ()=>{
 for(const m of META){
  const d=devOf(m.key),spec=panelSpec(d);
  for(const s of META_SLOTS[m.key])assert.ok(ports(d).includes(s),`${m.key} keeps ${s}`);
  for(const slot of ports(d))assert.ok(spec.jacks.some(j=>j.slot===slot),`${m.key} ${slot}`);
  for(const j of spec.jacks){
   assert.ok(j.x>=-spec.w/2&&j.x+j.w<=spec.w/2&&j.y>=-spec.h/2&&j.y+j.h<=spec.h/2,`${m.key} ${j.label} out of bounds`);
  }
  for(const [i,a] of spec.jacks.entries())for(const b of spec.jacks.slice(i+1))
   assert.ok(!(a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h),`${m.key}: ${a.label} overlaps ${b.label}`);
  if(spec.rackStandard==='orv3'){assert.equal(spec.w,rackFaceW('orv3'));assert.equal(spec.h,(m.u??1)*rackUnitH('orv3'));}
 }
 assert.equal(rackFaceW(),340);assert.equal(rackUnitH(),44);assert.ok(rackFaceW('orv3')>340&&rackUnitH('orv3')>44);
 assert.match(panelSpec(devOf('minipack2')).jacks.find(j=>j.slot==='Fo1')!.label,/^Ethernet0 · PIM1\/1$/);
});

test('mountIssue enforces Open Rack V3 vs 19-inch rules', ()=>{
 const b=blank(),eia:Rack={id:'r1',name:'EIA',units:42},orv3:Rack={id:'r2',name:'ORv3',units:44,standard:'orv3'};b.racks=[eia,orv3];
 assert.match(mountIssue(b,devOf('yosemite-v3'),'r1',1),/21-inch Open Rack V3/);
 assert.equal(mountIssue(b,devOf('yosemite-v3'),'r2',1),'');
 assert.match(mountIssue(b,devOf('minipack2'),'r2',1),/19-inch EIA chassis/);
 assert.equal(mountIssue(b,devOf('minipack2'),'r1',1),'');
 assert.equal(mountIssue(b,devOf('wedge100s-32x'),'r2',1),'','19-inch Wedge mounts in ORv3 via adapter brackets');
 assert.match(mountIssue(b,devOf('orv3-power-shelf'),'r1',1),/Open Rack V3/);
 const saved=JSON.stringify({version:1,racks:[orv3,{id:'r3',name:'Old',units:24}],devices:[],cables:[]});
 assert.deepEqual(parseBoard(saved).racks.map(r=>r.standard),['orv3',undefined]);
 assert.throws(()=>parseBoard(JSON.stringify({version:1,racks:[{id:'r4',name:'x',units:24,standard:'23in'}],devices:[],cables:[]})));
});

function pair(a:string,b:string,optA?:Record<string,string>,optB?:Record<string,string>):Board{
 const board=blank();board.devices=[devOf(a,{id:'a',name:'A',optics:optA as Device['optics']}),devOf(b,{id:'b',name:'B',optics:optB as Device['optics']})];return board;
}
const A={device:'a',port:'Fo5'},Z={device:'b',port:'Fo1'};

test('QSFP optics and cables: class, cable family and speed must match', ()=>{
 // CWDM4 ↔ CWDM4 on duplex LC OS2.
 assert.equal(cableTypeProblem(pair('wedge100s-32x','minipack',{Fo5:'CWDM4'},{Fo1:'CWDM4'}),A,Z,'os2-lc-lc'),'');
 // SR4 needs MPO-12 OM4, not LC OS2.
 assert.match(cableTypeProblem(pair('wedge100s-32x','minipack',{Fo5:'SR4'},{Fo1:'SR4'}),A,Z,'os2-lc-lc'),/mismatch/i);
 assert.equal(cableTypeProblem(pair('wedge100s-32x','minipack',{Fo5:'SR4'},{Fo1:'SR4'}),A,Z,'mpo12-om4'),'');
 // Speed mismatch: 100G CWDM4 vs 200G FR4.
 assert.match(cableTypeProblem(pair('wedge400','minipack2',{Fo5:'CWDM4'},{Fo1:'FR4-200'}),A,Z,'os2-lc-lc'),/speed mismatch/i);
 // 100G DAC fits QSFP28, not SFP+ / SFP28 DAC does not fit QSFP.
 const mixed=blank();mixed.devices=[devOf('wedge100s-32x',{id:'a',name:'A'}),{...make('switch',1),id:'b',name:'B'}];
 assert.equal(acceptsCable(mixed,{device:'a',port:'Fo1'},'qsfp28-dac').ok,true);
 assert.equal(acceptsCable(mixed,{device:'b',port:'Fo1'},'qsfp28-dac').ok,false);
 assert.equal(acceptsCable(mixed,{device:'a',port:'Fo1'},'sfp28-dac').ok,false);
 // 200G DAC does not fit a 100G QSFP28 cage; 100G DAC is accepted by a QSFP56 cage.
 assert.equal(acceptsCable(mixed,{device:'a',port:'Fo1'},'qsfp56-dac').ok,false);
 assert.equal(acceptsCable(pair('minipack2','minipack2'),{device:'a',port:'Fo1'},'qsfp28-dac').ok,true);
});

test('plugCable seats the fastest common optic and brings carrier up', ()=>{
 const w400=plugCable(pair('wedge400','minipack2'),A,Z,'os2-lc-lc');
 assert.ok(w400.board,w400.reason);
 assert.equal(w400.board!.devices[0].optics?.Fo5,'FR4-200');assert.equal(w400.board!.devices[1].optics?.Fo1,'FR4-200');
 assert.equal(carrier(w400.board!,w400.board!.cables[0]),true);
 assert.equal(portStat(w400.board!,w400.board!.devices[0],'Fo5').speed,200000);
 assert.ok(portStat(w400.board!,w400.board!.devices[0],'Fo5').dom?.status==='ok');
 const w100=plugCable(pair('wedge100s-32x','minipack2'),A,Z,'os2-lc-lc');
 assert.equal(w100.board!.devices[1].optics?.Fo1,'CWDM4');
 assert.equal(portStat(w100.board!,w100.board!.devices[1],'Fo1').speed,100000);
 const dd=plugCable(pair('wedge400','wedge400'),{device:'a',port:'Fo5'},{device:'b',port:'Fo6'},'qsfpdd-dac');
 assert.ok(dd.board,dd.reason);assert.equal(portStat(dd.board!,dd.board!.devices[0],'Fo5').speed,400000);
 const mpo=plugCable(pair('wedge400','wedge400'),{device:'a',port:'Fo5'},{device:'b',port:'Fo6'},'mpo12-os2');
 assert.equal(mpo.board!.devices[0].optics?.Fo5,'DR4-400');
});

test('CABLE_STYLE covers every cable type', ()=>{
 for(const t of Object.keys(CABLE_TYPES) as CableType[])assert.match(CABLE_STYLE[t].color,/^#[0-9a-f]{6}$/i,t);
});

test('presets parse back, every cable has carrier and IPs are set', ()=>{
 for(const make of [metaPodPreset,campusPreset]){
  const b=make(),again=parseBoard(JSON.stringify(b));
  assert.equal(again.cables.length,b.cables.length);
  for(const c of again.cables)assert.equal(carrier(again,c),true,`${make.name}: ${cableCompatibilityProblem(again,c)}`);
 }
 const pod=metaPodPreset();
 assert.equal(pod.devices.filter(d=>d.modelKey==='minipack2').length,4);
 assert.equal(pod.racks.filter(r=>r.standard==='orv3').length,2);
 const rsw=pod.devices.find(d=>d.name.startsWith('rsw001'))!;
 assert.equal(rsw.net?.ifaces?.Fo5?.mask,'255.255.255.254');
 assert.match(rsw.name,/^rsw001\.p001\.f01\./);
});

test('Meta meshes build with a socket for every simulated slot', ()=>{
 for(const m of META){
  const d=devOf(m.key),b=blank();b.devices=[d];
  const app=sceneAppliance(d,b);
  for(const slot of ports(d))assert.ok(app.sockets.has(slot),`${m.key} ${slot}`);
  disposeGroup(app.mesh);
 }
});

test('a cable that does not fit its cage or module never keeps a board from opening: it loads as a down link that says why', ()=>{
 const save=(a:string,b:string,pa:string,pb:string,type:string,oa?:Record<string,string>,ob?:Record<string,string>)=>{const board=pair(a,b,oa,ob);board.devices.forEach((d,i)=>{d.rack='';d.x=100+i*100;});return JSON.stringify({...board,cables:[{id:'c1',a:{device:'a',port:pa},b:{device:'b',port:pb},media:'fiber',type}]});};
 const why=(raw:string)=>{const b=parseBoard(raw);assert.equal(b.cables.length,1);const r=linkDetail(b,b.cables[0]);assert.equal(r.up,false);return r.reason;};
 assert.match(why(save('wedge400','c9300-48p','Fo5','Fo1','qsfp28-dac')),/QSFP/);
 assert.match(why(save('wedge400','minipack2','Fo1','Fo1','mpo12-om4',{Fo1:'FR4-200'},{Fo1:'FR4-200'})),/mismatch/i);
 assert.match(why(save('wedge100s-32x','minipack2','Fo1','Fo1','qsfp56-dac')),/QSFP|fit/);
 assert.ok(why(save('wedge100s-32x','minipack2','Fo1','Fo1','om4-lc-lc')));
 assert.equal(parseBoard(save('wedge100s-32x','minipack2','Fo5','Fo1','os2-lc-lc',{Fo5:'CWDM4'},{Fo1:'CWDM4'})).cables.length,1);
 /* a port that does not exist, or is taken twice, is still a broken file */
 assert.throws(()=>parseBoard(save('wedge400','minipack2','Fo99','Fo1','os2-lc-lc')),/valid ports/);
});

test('full port maps: legacy slots keep their jacks, every faceplate data port is simulated', ()=>{
 const c9300={...make('switch',0)},w100=devOf('wedge100s-32x'),mp2=devOf('minipack2');
 assert.equal(dataPorts(c9300).length,58,'48 RJ-45 + 8 SFP+ + 2 rear StackWise ports');assert.deepEqual(ports(c9300).slice(0,5),['Cu1','Cu2','Cu3','Cu4','Cu5']);assert.deepEqual(ports(c9300).slice(48,50),['Fo1','Fo2'],'faceplate order: 48 RJ-45 then the NM-8X uplinks');
 assert.equal(dataPorts(w100).length,32);assert.equal(dataPorts(mp2).length,128);
 assert.equal(panelSpec(w100).jacks.find(j=>j.slot==='Fo5')!.label,'Ethernet112');
 assert.equal(panelSpec(w100).jacks.find(j=>j.slot==='Fo9')!.label,'Ethernet16');
 const patch=make('patch',0);assert.equal(dataPorts(patch).length,24);
});

test('mountNote, FBOSS profile names, idle telemetry', async ()=>{
 const {mountNote}=await import('../src/board.ts');const {portProfileName}=await import('../src/portTelemetry.ts');
 const b=blank();b.racks=[{id:'r2',name:'ORv3',units:44,standard:'orv3'},{id:'r1',name:'EIA',units:42}];
 assert.match(mountNote(b,{...devOf('wedge100s-32x'),rack:'r2'}),/adapter brackets/);
 assert.equal(mountNote(b,{...devOf('wedge100s-32x'),rack:'r1'}),'');
 const w=plugCable(pair('wedge400','minipack2'),A,Z,'os2-lc-lc').board!;
 assert.equal(portProfileName(w.devices[0],'Fo5'),'PROFILE_200G_4_PAM4_RS544X2N_OPTICAL');
 const dd=plugCable(pair('wedge400','wedge400'),{device:'a',port:'Fo5'},{device:'b',port:'Fo6'},'qsfpdd-dac').board!;
 assert.equal(portProfileName(dd.devices[0],'Fo5'),'PROFILE_400G_8_PAM4_RS544X2N_COPPER');
 const st=portStat(w,w.devices[0],'Fo5');assert.ok(st.counters.inRate<1000&&st.flaps===0);assert.match(st.lastChange,/ago/);
 assert.equal(portStat(dd,dd.devices[0],'Fo5').dom,undefined,'DAC has no DOM');
});

test('autoLink seats/swaps DAC at both ends; legacy branded cages take SFP28/QSFP28 optics and DAC', async ()=>{
 const {autoLink}=await import('../src/liveGuide.ts');
 const b=blank(),rack={id:'r1',name:'R1',units:42};b.racks=[rack];
 const nx:Device={...make('switch',0),id:'nx',name:'NX',reference:'nexus-93180yc-fx3',modelKey:undefined,rack:'r1',unit:30,optics:{Cu1:'SR'}};
 const srv:Device={...make('server',1),id:'sv',name:'SV',rack:'r1',unit:10,optics:{Fo1:'SR'}};
 b.devices=[nx,srv];
 const r=autoLink(b,'nx','sv');assert.ok(r.board,r.reason);assert.equal(r.type,'sfp28-dac');
 const nb=r.board!;assert.equal(nb.devices[0].optics?.[r.a!.port],'DAC');assert.equal(nb.devices[1].optics?.[r.z!.port],'DAC');assert.equal(carrier(nb,nb.cables[0]),true);
 // Cu1 on the Nexus is an SFP28 cage: SFP28 DAC and SR/OM4 both work there; QSFP28 Fo1 takes 100G optics.
 assert.equal(acceptsCable(b,{device:'nx',port:'Cu1'},'sfp28-dac').ok,true);
 assert.equal(acceptsCable(b,{device:'nx',port:'Cu1'},'om4-lc-lc').ok,true);
 assert.equal(acceptsCable(b,{device:'nx',port:'Fo1'},'qsfp28-dac').ok,true);
 assert.equal(acceptsCable(b,{device:'nx',port:'Fo1'},'mpo12-om4').ok,true);
});

test('VLAN lists save compactly and old arrays still load; limits are exported', async ()=>{
 const {compactVlans,parseVlanList,serializeBoard,MAX_DEVICES,MAX_CABLES}=await import('../src/board.ts');
 assert.equal(compactVlans(Array.from({length:4094},(_,i)=>i+1)),'1-4094');assert.equal(compactVlans([10,20,21,22,30]),'10,20-22,30');
 assert.deepEqual(parseVlanList('10,20-22'),[10,20,21,22]);assert.deepEqual(parseVlanList([[1,3],7]),[1,2,3,7]);assert.equal(parseVlanList('0-5'),undefined);
 const b=blank(),sw={...make('switch',0),id:'s1',name:'S1',portProfiles:{Fo1:{mode:'trunk' as const,allowed:Array.from({length:4094},(_,i)=>i+1)}}};b.devices=[sw];
 const text=serializeBoard(b);assert.ok(text.length<2000,'allow-all trunk is stored as a range');
 const back=parseBoard(text).devices[0].portProfiles!.Fo1;assert.equal(back.mode==='trunk'&&back.allowed.length,4094);
 assert.equal(parseBoard(JSON.stringify(b)).devices[0].portProfiles!.Fo1.mode,'trunk','old full arrays still load');
 assert.ok(MAX_DEVICES>=250&&MAX_CABLES>=1000);
 assert.throws(()=>parseBoard('{nope'),/not valid JSON/);assert.throws(()=>parseBoard(JSON.stringify({version:1,racks:[],devices:Array(MAX_DEVICES+1).fill({}),cables:[]})),/limit is 2000/);
});
