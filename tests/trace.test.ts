import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,make} from '../src/board.ts';
import {traceRun,traceFromPort} from '../src/ui/dnd/trace.ts';

test('trace follows a run through two patch panels end to end', ()=>{
 const b=blank(),ws=make('workstation',0),p1=make('patch',1),p2=make('patch',2),sw=make('switch',3);
 b.devices.push(ws,p1,p2,sw);
 const C=(id:string,a:[string,string],z:[string,string])=>b.cables.push({id,a:{device:a[0],port:a[1]},b:{device:z[0],port:z[1]},media:'fiber',type:'om4-lc-lc'});
 C('c1',[ws.id,'Cu1'],[p1.id,'Fo1']);C('c2',[p1.id,'Fo2'],[p2.id,'Fo1']);C('c3',[p2.id,'Fo2'],[sw.id,'Fo1']);
 for(const id of ['c1','c2','c3']){const r=traceRun(b,id)!;assert.deepEqual(r.hops.map(h=>h.cable.id),['c1','c2','c3']);assert.equal(r.start.device,ws.id);assert.equal(r.end.device,sw.id);assert.equal(r.panels.length,2);}
 assert.equal(traceFromPort(b,{device:p2.id,port:'Fo1'})!.hops.length,3);
 assert.equal(traceFromPort(b,{device:sw.id,port:'Fo2'}),undefined);
});
test('a panel side with no trunk ends the trace on the panel', ()=>{
 const b=blank(),ws=make('workstation',0),p1=make('patch',1);b.devices.push(ws,p1);
 b.cables.push({id:'c1',a:{device:ws.id,port:'Cu1'},b:{device:p1.id,port:'Fo1'},media:'fiber'});
 const r=traceRun(b,'c1')!;assert.equal(r.hops.length,1);assert.deepEqual(r.end,{device:p1.id,port:'Fo2'});
});
