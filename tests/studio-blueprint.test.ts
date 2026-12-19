import {test} from 'node:test';
import assert from 'node:assert/strict';
import {findOutline,imageType,isOutline,parseBlueprintBackup,planArea,surveyScale,pointInOutline,blueprintFiles,type OutlinePoint} from '../src/ui/studio/blueprint.ts';
const P=(x:number,y:number):OutlinePoint=>({x,y});
const L=[P(14,12),P(91,12),P(91,47),P(55,47),P(55,85),P(14,85)];
function drawing(pts:OutlinePoint[],close=true){const w=112,h=100,a=new Uint8Array(w*h).fill(246);const pen=(x:number,y:number)=>{for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)a[(y+j)*w+x+i]=10;};
 for(let k=0;k<pts.length-(close?0:1);k++){const f=pts[k],t=pts[(k+1)%pts.length],n=Math.ceil(Math.hypot(t.x-f.x,t.y-f.y));for(let j=0;j<=n;j++)pen(Math.round(f.x+(t.x-f.x)*j/n),Math.round(f.y+(t.y-f.y)*j/n));}return {a,w,h};}
test('automatic outline stays concave and registered to the original raster, ignoring isolated notes',()=>{const {a,w,h}=drawing(L);for(let x=7;x<83;x++)a[96*w+x]=20;const p=findOutline(a,w,h);assert.ok(p&&isOutline(p,w,h));assert.ok(pointInOutline(P(29,68),p));assert.ok(!pointInOutline(P(72,68),p),'must not turn an L into a rectangle');assert.ok(Math.abs(planArea(p)-planArea(L))/planArea(L)<.13);});
test('an open sketch and an empty drawing do not invent a perimeter',()=>{const {a,w,h}=drawing(L,false);assert.equal(findOutline(a,w,h),null);assert.equal(findOutline(new Uint8Array(w*h).fill(240),w,h),null);});
test('an interior room does not stand in for an open exterior and an inset page frame is not a building',()=>{
 const {a,w,h}=drawing(L,false);const room=drawing([P(23,23),P(74,23),P(74,38),P(23,38)]).a;
 for(let i=0;i<a.length;i++)if(room[i]<20)a[i]=room[i];assert.equal(findOutline(a,w,h),null);
 const frame=drawing([P(5,5),P(106,5),P(106,94),P(5,94)]).a;assert.equal(findOutline(frame,w,h),null);
 for(let x=0;x<=14;x++)for(let dy=-1;dy<=1;dy++)a[(12+dy)*w+x]=10;
 assert.equal(findOutline(a,w,h),null,'cropped outer wall must veto the closed room');
});
test('reverse-contrast blueprint, valid simple polygon, coincident and crossing endpoint rejection',()=>{const {a,w,h}=drawing(L);assert.ok(findOutline(a.map(v=>255-v),w,h));assert.ok(!isOutline([P(0,0),P(30,30),P(0,30),P(30,0)],w,h));assert.ok(!isOutline([P(0,0),P(30,0),P(30,0),P(0,30)],w,h));assert.ok(!pointInOutline(P(100,99),L));});
test('backup preserves real source bytes and preferred view, but rejects unsafe image URLs and invented scale',()=>{
 const source={name:'sample.png',width:112,height:100,mime:'image/png',dataUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg=='};
 const raw={format:'network-atlas-blueprint-v1',blueprint:{source,points:L,markers:[],wallM:3,view:'3d',checked:true,metersPerPixel:.5}};
 const p=parseBlueprintBackup(JSON.stringify(raw));assert.deepEqual(p.source,source);assert.equal(p.view,'3d');assert.equal(p.metersPerPixel,undefined);
 const draft=parseBlueprintBackup(JSON.stringify({...raw,blueprint:{...raw.blueprint,checked:'false'}}));assert.equal(draft.view,undefined);assert.equal(blueprintFiles(draft)['blueprint/outline.svg'],undefined);
 const malformed={...draft,checked:'false'} as unknown as typeof draft;assert.equal(blueprintFiles(malformed)['blueprint/outline.svg'],undefined);
 assert.equal(imageType(new Uint8Array([255,216,255,0])), 'image/jpeg');
 const bytes=Buffer.alloc(2_000_001);Buffer.from(source.dataUrl.split(',')[1],'base64').copy(bytes);
 assert.throws(()=>parseBlueprintBackup(JSON.stringify({...raw,blueprint:{...raw.blueprint,source:{...source,dataUrl:'data:image/png;base64,'+bytes.toString('base64')}}})),/original image/);
 assert.throws(()=>parseBlueprintBackup(JSON.stringify({...raw,blueprint:{...raw.blueprint,source:{...source,dataUrl:'https://example.com/file.png'}}})),/original image/);
});
test('dimensions are supplied by the user; area and download remain in source coordinates',()=>{assert.equal(surveyScale(P(10,10),P(110,10),10),.1);assert.equal(surveyScale(P(10,10),P(10,10),10),null);const f=blueprintFiles({source:{name:'untrusted/path.png',mime:'image/png',dataUrl:'data:image/png;base64,YWJj',width:112,height:100},points:L,checked:true,wallM:3,markers:[{id:'m1',x:30,y:38,kind:'Receiving',label:'<door>'}]});assert.ok(f['blueprint/original.png'] instanceof Uint8Array);assert.match(String(f['blueprint/outline.svg']),/&lt;door&gt;/);assert.match(String(f['blueprint/README.txt']),/not calibrated/i);});
