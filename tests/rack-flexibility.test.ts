/* Unit tests for flexible rack placement, U-nudging, auto-shelf desktop mounting, unracking, and bench stacking. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {at,blank,isShelf,make,type Board} from '../src/board.ts';
import {findOpenRackUnit,nudgeDeviceUnit,placeOnRackWithAutoShelf,unrackDevice} from '../src/rackManipulation.ts';
import {placeOnStack,unstackDevice} from '../src/stacking.ts';

function rackBoard():Board{
 const b=blank();
 b.racks=[{id:'rk1',name:'Rack A',units:24}];
 const sw1={...make('switch',0),id:'sw1',name:'SW1',rack:'rk1',unit:10};
 const sw2={...make('switch',1),id:'sw2',name:'SW2',rack:'rk1',unit:11};
 const srv={...make('server',2),id:'srv1',name:'SRV1',rack:'',unit:1};
 const homeRtr={...make('router',3),id:'home1',name:'Home Router',modelKey:'archer-ax55',rack:'',unit:1};
 b.devices=[sw1,sw2,srv,homeRtr];
 b.cables=[{id:'c1',media:'copper',type:'cat6-ethernet',a:{device:'sw1',port:'Cu1'},b:{device:'home1',port:'Cu1'}}];
 return b;
}

test('findOpenRackUnit finds open slots and nudgeDeviceUnit moves up/down cleanly even skipping occupied U slots',()=>{
 const b=rackBoard();
 const srv=at(b,'srv1')!;
 const open=findOpenRackUnit(b,'rk1',srv);
 assert.equal(open,1,'server defaults to lowest open U (U1)');

 // SW1 at U10 has SW2 blocking U11 -> nudging SW1 Up (+1) jumps cleanly over SW2 to U12!
 const up=nudgeDeviceUnit(b,'sw1',1);
 assert.equal(up.issue,'');
 assert.equal(up.unit,12,'SW1 jumped over SW2 at U11 to land cleanly at U12');
 assert.equal(at(up.board,'sw1')!.unit,12);

 // Nudging SW1 Down (-1) from U12 jumps over SW2 at U11 back to U10!
 const dn=nudgeDeviceUnit(up.board,'sw1',-1);
 assert.equal(dn.issue,'');
 assert.equal(dn.unit,10);
});

test('placeOnRackWithAutoShelf mounts rackable gear directly and auto-installs a 1U vented shelf for desktop units',()=>{
 let b=rackBoard();
 // Rackable server mounts directly without creating a shelf
 const rSrv=placeOnRackWithAutoShelf(b,'srv1','rk1');
 assert.equal(rSrv.ok,true,rSrv.message);
 assert.equal(at(rSrv.board,'srv1')!.rack,'rk1');
 assert.equal(rSrv.board.devices.filter(isShelf).length,0);
 b=rSrv.board;

 // Desktop router (archer-ax55) automatically installs a 1U shelf and lands right on top of it!
 const rDesk=placeOnRackWithAutoShelf(b,'home1','rk1');
 assert.equal(rDesk.ok,true,rDesk.message);
 const shelves=rDesk.board.devices.filter(isShelf);
 assert.equal(shelves.length,1,'1U vented cantilever shelf auto-installed');
 const mounted=at(rDesk.board,'home1')!;
 assert.equal(mounted.rack,'rk1');
 assert.equal(mounted.unit,shelves[0].unit+1,'desktop router sits directly on top of the shelf');
 assert.ok((mounted.shelfU??0)>=1,'shelfU set for desktop unit');

 // Nudging the shelf-mounted desktop unit moves the shelf + desktop unit together!
 const moved=nudgeDeviceUnit(rDesk.board,'home1',1);
 assert.equal(moved.issue,'');
 assert.equal(at(moved.board,'home1')!.unit,mounted.unit+1);
 assert.equal(at(moved.board,shelves[0].id)!.unit,shelves[0].unit+1);

 // Nudging the shelf ITSELF also keeps its desktop rider paired cleanly!
 const movedByShelf=nudgeDeviceUnit(moved.board,shelves[0].id,-1);
 assert.equal(movedByShelf.issue,'');
 assert.equal(at(movedByShelf.board,shelves[0].id)!.unit,shelves[0].unit);
 assert.equal(at(movedByShelf.board,'home1')!.unit,mounted.unit);

 // Unracking the shelf cleanly unracks its desktop rider too (no orphaned shelfU on reload!)
 const unrShelf=unrackDevice(movedByShelf.board,shelves[0].id);
 assert.equal(at(unrShelf.board,shelves[0].id)!.rack,'');
 assert.equal(at(unrShelf.board,'home1')!.rack,'');
 assert.equal(at(unrShelf.board,'home1')!.shelfU,undefined);
 assert.equal(unrShelf.board.cables.length,1,'cables preserved on unrack');

 // 0U side-channel PDU mounts on left side channel (NOT on a 1U shelf!)
 const withPdu:Board={...b,devices:[...b.devices,{...make('patch',9),id:'pdu0',name:'PDU-A',modelKey:'pdu-0u-ap8868'}]};
 const rPdu=placeOnRackWithAutoShelf(withPdu,'pdu0','rk1');
 assert.equal(rPdu.ok,true,rPdu.message);
 assert.equal(at(rPdu.board,'pdu0')!.zeroU?.side,'left');
 assert.equal(at(rPdu.board,'pdu0')!.shelfU,undefined);
 assert.equal(rPdu.board.devices.filter(isShelf).length,0,'0U PDU never spawns a shelf');
});

test('bench/desk stacking stacks any device cleanly on another and unstacks back to desk',()=>{
 const b=rackBoard();
 const st=placeOnStack(b,'home1','srv1');
 assert.equal(at(st.board,'home1')!.stackOn,'srv1');
 const unst=unstackDevice(st.board,'home1');
 assert.equal(at(unst.board,'home1')!.stackOn,undefined);
});
