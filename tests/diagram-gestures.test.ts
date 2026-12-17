import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {clientToDiagram,diagramHit,diagramMove,finishMove,gestureMoved,marqueeHits,marqueeSelection,pinchSample,sameDiagramHit} from '../src/diagram/gestures.ts';

const p=(x:number,y:number)=>({x,y});

test('client conversion uses the current SVG matrix, including letterbox translation',()=>{
 const svg={getScreenCTM:()=>({inverse:()=>({a:.5,b:0,c:0,d:.5,e:-50,f:-25})})} as unknown as SVGSVGElement;
 assert.deepEqual(clientToDiagram(svg,120,70),p(10,10));
 assert.equal(clientToDiagram(null,120,70),null);
 const singular={getScreenCTM:()=>({inverse:()=>({a:NaN,b:NaN,c:NaN,d:NaN,e:NaN,f:NaN})})} as unknown as SVGSVGElement;
 assert.equal(clientToDiagram(singular,120,70),null);
});

test('port hits resolve independently from device/cable hits, including folded and colon-containing IDs',()=>{
 const element=(attrs:Record<string,string>)=>({closest:(q:string)=>Object.hasOwn(attrs,q.slice(1,-1))?{getAttribute:(k:string)=>attrs[k]}:null}) as unknown as Element;
 const pills=new Map([['box:west:mgmt:0',{id:'box:west',port:'mgmt:0'}],['grp:0:box:',{id:'grp:0:box',port:''}]]);
 const port={kind:'port',id:'box:west',port:'mgmt:0'} as const;
 assert.deepEqual(diagramHit(element({'data-pill':'box:west:mgmt:0','data-dev':'box:west','data-cable-id':'C1'}),pills),port);
 assert.deepEqual(diagramHit(element({'data-pill':'grp:0:box:'}),pills),{kind:'device',id:'grp:0:box'});
 assert.deepEqual(diagramHit(element({'data-link':'aggregate'}),pills),{kind:'aggregate',id:'aggregate'});
 assert.equal(sameDiagramHit(port,{kind:'device',id:'box:west'}),false);
 assert.equal(sameDiagramHit(port,{...port,port:'mgmt:1'}),false);
 assert.equal(sameDiagramHit(port,{...port}),true);
});

test('terminal events cross the drag threshold even without a prior move frame',()=>{
 assert.equal(gestureMoved(p(20,20),p(22,22),false),false);
 assert.equal(gestureMoved(p(20,20),p(24,20),false),true);
 assert.equal(gestureMoved(p(20,20),p(20,20),true),true);
});

test('move preview and release snap the lead once and preserve all member spacing',()=>{
 const start=p(40,40), lead=p(43,27), members=[{id:'a',...lead},{id:'b',...p(68,43)}];
 const preview=diagramMove(start,p(47,53),lead,[],1);
 assert.deepEqual(preview,p(7,13));
 // No React preview at this position yet: commit must use the final pointer sample.
 const end=diagramMove(start,p(56,62),lead,[p(61,52)],1);
 assert.deepEqual(end,p(18,25));
 assert.deepEqual(finishMove({keep:p(1,2)},members,end),{keep:p(1,2),a:p(61,52),b:p(86,68)});
 assert.equal(finishMove(undefined,members,diagramMove(start,start,lead,[p(42,26)],1)),null);
 assert.deepEqual(diagramMove(start,p(56,62),lead,[p(61,52)],1,true),p(16,22));
});

test('marquee window fully contains devices; crossing only has to touch',()=>{
 const nodes=[{id:'a',center:p(8,8),half:p(2,2)},{id:'b',center:p(15,15),half:p(3,3)},{id:'c',center:p(80,80),half:p(1,1)}];
 assert.deepEqual(marqueeHits(p(0,0),p(13,13),nodes),['a']);
 assert.deepEqual(marqueeHits(p(13,0),p(0,13),nodes),['a','b']);
 assert.deepEqual(marqueeSelection(['keep','a'],['a','b'],'add'),['keep','a','b']);
 assert.deepEqual(marqueeSelection(['keep','a'],['a','b'],'sub'),['keep']);
 assert.deepEqual(marqueeSelection(['keep','a'],['a','b'],'replace'),['a','b']);
});

test('pinch samples follow the midpoint and never divide by zero',()=>{
 assert.deepEqual(pinchSample(p(10,20),p(30,40)),{center:p(20,30),distance:Math.hypot(20,20)});
 assert.equal(pinchSample(p(0,0),p(0,0)).distance,1);
});
