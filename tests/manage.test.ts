import assert from 'node:assert/strict';
import {test} from 'node:test';
import {make,opticsStarter,parseBoard,stackStarter} from '../src/board.ts';
import {autocompleteCli,deleteDevice,initialCli,quickLinkDevices,runLiveCli} from '../src/manage.ts';
import {stackChain} from '../src/stacking.ts';

test('deleteDevice removes attached cables and heals stacked neighbors cleanly',()=>{
 const b=stackStarter();
 const [,sw1,sw2,sw3]=b.devices;
 const res=deleteDevice(b,sw2.id);
 assert.equal(res.board.devices.length,b.devices.length-1);
 assert.deepEqual(stackChain(res.board,sw1.id).map(d=>d.id),[sw1.id,sw3.id]);
 assert.deepEqual(parseBoard(JSON.stringify(res.board)),res.board);
});

test('quickLinkDevices chooses fiber between switches and copper to workstations',()=>{
 const b={version:1 as const,racks:[],cables:[],devices:[make('workstation',0),make('switch',1),make('server',2)]};
 const r1=quickLinkDevices(b,b.devices[1].id,b.devices[2].id);
 assert.equal(r1.ok,true);
 assert.equal(r1.board.cables[0].media,'fiber');
 const r2=quickLinkDevices(r1.board,b.devices[0].id,b.devices[1].id);
 assert.equal(r2.ok,true);
 assert.equal(r2.board.cables[1].media,'copper');
 const full=quickLinkDevices(r2.board,b.devices[0].id,b.devices[2].id);
 assert.equal(full.ok,false);
});

test('live CLI inspects optics, edits transceiver and hostname on the shared board, and pings peers',()=>{
 let b=opticsStarter();
 const [,leafA,,srv]=b.devices;
 let s=initialCli;
 const dom=runLiveCli(b,leafA.id,s,'show interfaces transceiver');
 assert.match(dom.output,/-40\.0 --/);
 for(const cmd of ['conf t','hostname Core-Leaf-A','int Fo1','transceiver cwdm4','end']){
  const r=runLiveCli(b,leafA.id,s,cmd);
  b=r.board;s=r.session;
 }
 assert.equal(b.devices[1].name,'Core-Leaf-A');
 const lldp=runLiveCli(b,leafA.id,s,'show lldp neighbors');
 assert.match(lldp.output,/^Leaf-2\s/m,"LLDP system name is the hostname (display-name model suffix dropped)");
 const ping=runLiveCli(b,b.devices[0].id,initialCli,`ping ${srv.name}`);
 assert.match(ping.output,/100 percent/);
 assert.equal(ping.trace?.links.length,3);
 assert.match(autocompleteCli(b.devices[1],{mode:'config',port:''},'int eth1/4'),/^interface Ethernet1\/4\d?$/);
});
