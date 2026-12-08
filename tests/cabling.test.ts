import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,make,ports,carrier,path,opticsStarter,CABLE_TYPES,cableLabel,cableMaterial,cableTypesForPair,cableTypeProblem,cableCompatibilityProblem,endpointConnectorText,parseBoard,type Board,type Cable,type CableType,type Device} from '../src/board.ts';
import {linkDetail,portTransceiverLabel} from '../src/hardware.ts';
import {initialCli,quickLinkDevices,runLiveCli} from '../src/manage.ts';
import {physicalPortForSlot} from '../src/physicalPorts.ts';
import {references} from '../src/references.ts';

const end=(d:Device,port:string)=>({device:d.id,port});
/* lab fixtures: every SFP-family Fo cage starts with a seated SR (cages are empty unless a transceiver is seated) */
const SFPF=new Set(['SFP','SFP+','SFP28','SFP56']);
const boardWith=(...devices:Device[]):Board=>{for(const d of devices)if(d.kind!=='patch'&&!d.optics){const o=Object.fromEntries(ports(d).filter(p=>/^Fo/.test(p)&&SFPF.has(physicalPortForSlot(d,p)?.connector??'')).map(p=>[p,'SR']));if(Object.keys(o).length)d.optics=o as Device['optics'];}return {...blank(),devices};};
const wire=(id:string,x:Device,p:string,y:Device,q:string,type:CableType):Cable=>({id,a:end(x,p),b:end(y,q),media:CABLE_TYPES[type].media,type});
const roundTrip=(b:Board)=>parseBoard(JSON.stringify(b));

test('Cat6 and Cat6A mate only to RJ-45 Ethernet data ports; the workstation uses a simulated adapter',()=>{
 const pc=make('workstation',0),sw=make('switch',1),srv=make('server',2),board=boardWith(pc,sw,srv);
 const a=end(pc,'Cu1'),z=end(sw,'Cu1');
 assert.deepEqual(cableTypesForPair(board,a,z),['cat6-ethernet','cat6a-ethernet','cat5e-ethernet','cat8-ethernet','cat6a-sftp','cat6-slim28']);
 assert.match(endpointConnectorText(pc,'Cu1'),/RJ-45 via simulated USB-C Ethernet adapter/);
 assert.equal(physicalPortForSlot(pc,'Cu1')?.simulated,true);
 assert.match(cableTypeProblem(board,a,z,'om4-lc-lc'),/do not mate.*RJ-45/);
 assert.match(cableTypeProblem(board,a,end(sw,'Fo1'),'cat6-ethernet'),/do not mate.*SFP\+/);
 // The server's dedicated BMC/iDRAC NIC is a real 1G RJ-45 port: it cables to the out-of-band switch.
 assert.deepEqual(cableTypesForPair(board,z,end(srv,'Cu1')),['cat6-ethernet','cat6a-ethernet','cat5e-ethernet','cat8-ethernet','cat6a-sftp','cat6-slim28']);
 assert.deepEqual(cableTypesForPair(board,z,end(srv,'Cu2')),['cat6-ethernet','cat6a-ethernet','cat5e-ethernet','cat8-ethernet','cat6a-sftp','cat6-slim28']);
});

test('branded switch faceplate cages are SFP28/QSFP28 cages, not RJ-45 jacks',()=>{
 for(const reference of Object.keys(references) as (keyof typeof references)[]){
  const x={...make('switch',0),reference,optics:{Fo1:'SR' as const}},y=make('server',1),pc=make('workstation',2),board=boardWith(x,y,pc);
  assert.equal(physicalPortForSlot(x,'Cu1')?.connector,'SFP28');
  assert.match(endpointConnectorText(x,'Cu1'),/SFP28 cage.*not Cat6/);
  assert.deepEqual(cableTypesForPair(board,end(x,'Cu1'),end(pc,'Cu1')),[]);
  assert.match(cableTypeProblem(board,end(x,'Fo1'),end(y,'Fo1'),'om4-lc-lc'),/QSFP28 cage/);
  assert.equal(quickLinkDevices(board,x.id,pc.id).ok,false);
 }
});

test('named recommendations and creation reject occupied ports without treating the installed cable as a conflict',()=>{
 const x=make('switch',0),y=make('switch',1),z=make('switch',2),board=boardWith(x,y,z);
 assert.match(cableTypeProblem(board,end(x,'Fo1'),end(x,'Fo2'),'om4-lc-lc'),/two different devices/);
 const occupied=wire('installed',x,'Fo1',y,'Fo1','om4-lc-lc');
 board.cables=[occupied];
 assert.equal(cableCompatibilityProblem(board,occupied),'');
 assert.equal(carrier(board,occupied),true);
 for(const [a,b] of [[end(x,'Fo1'),end(z,'Fo1')],[end(z,'Fo1'),end(y,'Fo1')]]){
  assert.deepEqual(cableTypesForPair(board,a,b),[]);
  assert.match(cableTypeProblem(board,a,b,'om4-lc-lc'),/already has a cable/);
 }
 assert.throws(()=>roundTrip({...board,cables:[occupied,wire('duplicate-port',x,'Fo1',z,'Fo1','om4-lc-lc')]}),/already has a cable/);
});

test('matching SR uses OM4, matching LR uses OS2, and empty cages or unmatched optics cannot make LC links',()=>{
 const x=make('switch',0),y=make('router',1),panel=make('patch',2),board=boardWith(x,y,panel);
 const a=end(x,'Fo1'),z=end(y,'Fo1'),passive=end(panel,'Fo1');
 assert.match(portTransceiverLabel(x,'Fo1'),/SR.*10 Gb\/s/);
 assert.doesNotMatch(portTransceiverLabel(x,'Fo1'),/25/);
 assert.deepEqual(cableTypesForPair(board,a,z),['om4-lc-lc','om3-lc-lc','om5-lc-lc']);
 assert.deepEqual(cableTypesForPair(board,a,passive),['om4-lc-lc','om3-lc-lc','om5-lc-lc']);
 x.optics={Fo1:'LR'};y.optics={Fo1:'LR'};
 assert.deepEqual(cableTypesForPair(board,a,z),['os2-lc-lc','os2-armored-osp']);
 assert.deepEqual(cableTypesForPair(board,a,passive),['os2-lc-lc','os2-armored-osp']);
 assert.match(cableTypeProblem(board,a,passive,'om4-lc-lc'),/set to LR.*requires SR/);
 y.optics.Fo1='SR';assert.deepEqual(cableTypesForPair(board,a,z),[]);
 assert.match(cableTypeProblem(board,a,z,'os2-lc-lc'),/matching optics/);
 x.optics.Fo1='empty';assert.deepEqual(cableTypesForPair(board,a,passive),[]);
 assert.match(cableTypeProblem(board,a,passive,'om4-lc-lc'),/empty SFP\+ cage/);
});

test('SFP28 DAC is electrical twinax for two 25 Gb/s SFP28 slots with DAC selected',()=>{
 const x=make('server',0),y=make('server',1),sw=make('switch',2),panel=make('patch',3),board=boardWith(x,y,sw,panel);
 const a=end(x,'Fo1'),z=end(y,'Fo1');
 x.optics={Fo1:'DAC'};y.optics={Fo1:'SR'};sw.optics={Fo1:'DAC'};
 assert.deepEqual(cableTypesForPair(board,a,z),[]);
 assert.match(cableTypeProblem(board,a,z,'sfp28-dac'),/Select DAC at both ends/);
 assert.equal(cableTypeProblem(board,a,end(sw,'Fo1'),'sfp28-dac'),'','an SFP28 DAC is backward compatible with an SFP+ cage (links at 10G)');
 assert.match(cableTypeProblem(board,a,end(panel,'Fo1'),'sfp28-dac'),/SFP28 or SFP\+ cages|Passive duplex LC adapter/);
 assert.match(cableTypeProblem(board,a,end(panel,'Fo1'),'sfp28-dac'),/Passive duplex LC adapter/);
 assert.deepEqual(cableTypesForPair(board,a,end(panel,'Fo1')),[]);
 y.optics.Fo1='DAC';assert.deepEqual(cableTypesForPair(board,a,z),['sfp28-dac']);
 x.optics.Fo2='empty';y.optics.Fo2='empty'; // second OCP ports (full port map) stay unpopulated
 const linked=quickLinkDevices(board,x.id,y.id);
 assert.equal(linked.ok,true);
 const dac=linked.board.cables[0];
 assert.equal(dac.type,'sfp28-dac');assert.equal(dac.media,'fiber');assert.equal(cableMaterial(dac),'copper');
 assert.match(cableLabel(dac),/DAC twinax/);
 assert.deepEqual(roundTrip(linked.board),linked.board);
 assert.match(linkDetail(linked.board,dac).reason,/DAC twinax carrier up/);
 const iface={mode:'if' as const,port:'Fo1'};
 assert.match(runLiveCli(linked.board,x.id,iface,'cable-test').output,/DAC twinax.*Twinax electrical continuity OK/);
 const telemetry=runLiveCli(linked.board,x.id,initialCli,'show interfaces transceiver').output;
 assert.match(telemetry,/Optical DOM: N\/A · twinax link OK/);assert.doesNotMatch(telemetry,/dBm/);
 assert.equal(runLiveCli(board,sw.id,iface,'transceiver dac').board.devices.find(d=>d.id===sw.id)?.optics?.Fo1,'DAC','an SFP28 DAC end seats in an SFP+ cage (10G)');
 y.optics.Fo1='SR';
 assert.match(linkDetail(roundTrip(linked.board),dac).reason,/Select DAC at both ends/);
 assert.equal(carrier(linked.board,dac),false);
});

test('incomplete typed LC runs can be installed but have no carrier; remote optics constrain later segments',()=>{
 const x=make('switch',0),m=make('patch',1),n=make('patch',2),y=make('router',3),board=boardWith(x,m,n,y);
 assert.deepEqual(cableTypesForPair(board,end(m,'Fo2'),end(n,'Fo1')),['om4-lc-lc','os2-lc-lc','om3-lc-lc','om5-lc-lc','os2-armored-osp']);
 const first=wire('first',x,'Fo1',m,'Fo1','om4-lc-lc');board.cables=[first];
 assert.match(linkDetail(board,first).reason,/Passive LC run is open.*LC 02/);
 assert.deepEqual(cableTypesForPair(board,end(m,'Fo2'),end(n,'Fo1')),['om4-lc-lc','om3-lc-lc','om5-lc-lc']);
 const mid=wire('mid',m,'Fo2',n,'Fo1','om4-lc-lc');board.cables.push(mid);
 assert.deepEqual(cableTypesForPair(board,end(n,'Fo2'),end(y,'Fo1')),['om4-lc-lc','om3-lc-lc','om5-lc-lc']);
 const last=wire('last',n,'Fo2',y,'Fo1','om4-lc-lc');board.cables.push(last);
 assert.equal(board.cables.every(c=>carrier(board,c)),true);
 assert.equal(path(board,x.id,y.id).links.length,3);
 y.disabled=['Fo1'];assert.match(linkDetail(board,first).reason,/administratively down/);
 y.disabled=[];y.optics={Fo1:'LR'};
 assert.match(linkDetail(board,first).reason,/Optical mismatch.*requires SR/);
 assert.match(path(board,x.id,y.id).message,/Path blocked.*Optical mismatch/);
});

test('a legacy middle segment cannot mask a named fiber-family mismatch across a passive run',()=>{
 const x=make('switch',0),a=make('patch',1),b=make('patch',2),y=make('switch',3),board=boardWith(x,a,b,y);
 y.optics={Fo1:'LR'};
 board.cables=[wire('first',x,'Fo1',a,'Fo1','om4-lc-lc'),{id:'legacy',a:end(a,'Fo2'),b:end(b,'Fo1'),media:'fiber'}];
 assert.deepEqual(cableTypesForPair(board,end(b,'Fo2'),end(y,'Fo1')),[]);
 assert.match(cableTypeProblem(board,end(b,'Fo2'),end(y,'Fo1'),'os2-lc-lc'),/Fiber family mismatch/);
 board.cables.push(wire('last',b,'Fo2',y,'Fo1','os2-lc-lc'));
 const restored=roundTrip(board);assert.deepEqual(restored,board);
 for(const c of restored.cables)assert.match(linkDetail(restored,c).reason,/Fiber family mismatch/);
 assert.match(path(restored,x.id,y.id).message,/Path blocked.*Fiber family mismatch/);
});

test('import saves typed physical faults without admitting structurally invalid cables',()=>{
 const x=make('switch',0),y=make('switch',1),pc=make('workstation',2),board=boardWith(x,y,pc);
 const lc=wire('optical',x,'Fo1',y,'Fo1','om4-lc-lc'),cat=wire('copper',pc,'Cu1',x,'Cu1','cat6a-ethernet');board.cables=[lc,cat];
 x.optics={Fo1:'empty'};
 assert.deepEqual(roundTrip(board),board);
 assert.match(linkDetail(roundTrip(board),lc).reason,/empty SFP\+ cage/);
 x.optics.Fo1='SR';assert.equal(carrier(roundTrip(board),lc),true);
 x.reference='nexus-93180yc-fx3';
 assert.deepEqual(roundTrip(board),board);
 assert.match(cableCompatibilityProblem(roundTrip(board),lc),/QSFP28 cage/);
 assert.match(cableCompatibilityProblem(roundTrip(board),cat),/No transceiver.*SFP28 cage/);
 assert.throws(()=>roundTrip({...board,cables:[{...lc,media:'copper'}]}),/slot lane.*named cable type/);
 assert.throws(()=>roundTrip({...board,cables:[{...lc,b:end(y,'Fo99')}]}),/valid ports/);
 assert.throws(()=>parseBoard(JSON.stringify({...board,cables:[{...lc,type:'__proto__'}]})),/Invalid or duplicate cable/);
});

test('type-less challenge optics and lab aliases remain readable and repairable',()=>{
 const saved=opticsStarter(),board=roundTrip(saved);
 assert.deepEqual(board,saved);
 const [client,leaf,,,]=board.devices;
 assert.equal(carrier(board,board.cables[0]),true);
 assert.match(linkDetail(board,board.cables[1]).reason,/Optical mismatch/);
 leaf.optics!.Fo1='CWDM4'; /* QSFP28 cages: match Leaf-2's CWDM4 */
 assert.equal(path(board,client.id,board.devices[3].id).links.length,3);
});
