import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,make,parseBoard,serializeBoard,at,type Board,type Cable} from '../src/board.ts';
import {plugService} from '../src/service.ts';
import {plugCable} from '../src/liveGuide.ts';
import {applyCableAction,cableView,reconnectCarriedCable} from '../src/cableView.ts';
const reload=(b:Board)=>parseBoard(serializeBoard(b));
function fixture(media:'power'|'console'){
 const board=blank(),host={...make('switch',0),id:'host',name:'Host',modelKey:media==='power'?'nexus-9336c-fx2' as const:'c9300-48p' as const,rack:'rack',unit:4},peer=media==='power'?{...make('power',0),id:'peer',name:'PDU A',modelKey:'pdu-1u-c13c19' as const,rack:'rack',unit:1}:{...make('workstation',0),id:'peer',name:'Laptop'};
 board.racks=[{id:'rack',name:'Rack',units:12}];board.devices=[host,peer,{...make('switch',1),id:'data-a'},{...make('switch',2),id:'data-b'}];board.cables=[{id:'data',a:{device:'data-a',port:'Cu1'},b:{device:'data-b',port:'Cu1'},media:'copper',type:'cat6-ethernet'}];
 const plugged=plugService(board,{device:host.id,port:media==='power'?'Pwr1':'Con1'},{device:peer.id,port:media==='power'?'Out1':'Usb1'},media==='power'?'pwr-c13-c14':'console-rollover');assert.ok(plugged.board,plugged.reason);
 const original:Cable={...plugged.cable!,id:'service',createdAt:123456,label:'MDF-01 / IDF-02',lengthM:3.26,routeVia:['manager-front','manager-rear'],jacket:'#A1b2C3'};return {...plugged.board!,serviceCables:[original]};
}

for(const media of ['console','power'] as const)test(`${media} cable metadata survives load, card unplug, carried reconnect and a second load`,()=>{
 const board=fixture(media),loaded=reload(board),original=loaded.serviceCables![0];assert.deepEqual(original,{...board.serviceCables![0],lengthM:3.3});
 const view=cableView(loaded,original.id)!;assert.equal(view.label,'MDF-01 / IDF-02');assert.equal(view.lengthM,3.3);assert.equal(view.estimated,false);
 const unplugged=applyCableAction(loaded,original.id,{kind:'unplug',end:'b'});assert.ok(unplugged.board&&unplugged.held,unplugged.reason);
 if(media==='power')assert.equal(at(unplugged.board!,'host')!.hw!.psus!.find(p=>p.slot===1)!.unfed,true);
 const plugged=plugCable(unplugged.board!,unplugged.held!,original.b,original.type!);assert.ok(plugged.board,plugged.reason);
 const carried=reconnectCarriedCable(unplugged.board!,plugged.board!,original,unplugged.held!),reloaded=reload(carried);assert.deepEqual(reloaded.serviceCables![0],original);assert.deepEqual(reloaded.cables,loaded.cables);assert.equal(reloaded.cables.some(c=>c.media==='power'||c.media==='console'),false);assert.equal(cableView(reloaded,original.id)!.lengthM,3.3);assert.equal(cableView(reloaded,original.id)!.label,original.label);
 if(media==='power')assert.equal(at(reloaded,'host')!.hw?.psus?.find(p=>p.slot===1)?.unfed??false,false);
});

const metadata=['label','lengthM','routeVia','jacket'] as const;
test('service cable metadata follows the data-cable parser bounds and rounding',()=>{
 const cases:Partial<Cable>[]=[{label:'x'.repeat(80),lengthM:200000,routeVia:Array.from({length:8},(_,i)=>`${i}${'r'.repeat(119)}`),jacket:'#aBcDEF'},{label:'ok',lengthM:1.26,routeVia:[],jacket:'#000000'},{lengthM:.04}];
 for(const patch of cases){const board=fixture('console');board.cables[0]={...board.cables[0],...patch};board.serviceCables![0]={...board.serviceCables![0],...patch};for(const k of metadata)if(!(k in patch)){delete board.cables[0][k];delete board.serviceCables![0][k];}const parsed=reload(board);for(const k of metadata)assert.deepEqual(parsed.serviceCables![0][k],parsed.cables[0][k],`metadata parity: ${k}`);assert.equal(parsed.serviceCables!.length,1);}
 const board=fixture('console');board.cables[0].lengthM=1.26;board.serviceCables![0].lengthM=1.26;assert.equal(reload(board).serviceCables![0].lengthM,1.3);assert.equal(reload(board).serviceCables![0].routeVia!.length,2);
});
test('malformed optional metadata is dropped while the valid service cord remains',()=>{
 const cases:Record<string,unknown>[]=[{label:''},{label:'x'.repeat(81)},{label:4},{lengthM:0},{lengthM:-1},{lengthM:200000.1},{lengthM:Infinity},{lengthM:NaN},{lengthM:'3'},{routeVia:'manager'},{routeVia:['']},{routeVia:['r'.repeat(121)]},{routeVia:Array(9).fill('manager')},{routeVia:[1]},{jacket:'#123'},{jacket:'red'},{jacket:'#gggggg'}];
 for(const patch of cases){const board=fixture('power');Object.assign(board.cables[0],patch);Object.assign(board.serviceCables![0],patch);const parsed=reload(board);assert.equal(parsed.serviceCables!.length,1,JSON.stringify(patch));assert.equal(parsed.serviceCables![0].id,'service');assert.equal(parsed.serviceCables![0].createdAt,123456);for(const k of Object.keys(patch) as (typeof metadata[number])[]){assert.equal(parsed.serviceCables![0][k],undefined,`drop malformed ${k}`);assert.equal(parsed.cables[0][k],undefined,`data parity for ${k}`);}}
});
