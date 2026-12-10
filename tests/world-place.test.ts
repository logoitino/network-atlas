/* v50 QA P1-1: data-centre racks sit inside their hall row (never on the sidewalk), and every device of the site is placed. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {placeDevices,resolveZone} from '../src/world/place.ts';
import {furnishSite} from '../src/world/zoom.ts';
import {devicesIn,zonesOnFloor} from '../src/world/sites.ts';
import {worldSitesBoard} from './world-sites-board.ts';
import {bigWorldBoard} from './big-world-board.ts';
import type {Board,Site} from '../src/board.ts';

const inside=(q:{x:number;y:number;w:number;h:number},s:Site,z:{x:number;y:number;w:number;h:number})=>q.x>=s.x+z.x-.01&&q.y>=s.y+z.y-.01&&q.x+q.w<=s.x+z.x+z.w+.01&&q.y+q.h<=s.y+z.y+z.h+.01;
function checkDc(b:Board,s:Site){
 const racks=b.racks.filter(r=>r.site===s.id);if(!racks.length)return 0;
 for(let f=1;f<=Math.max(1,s.floors??1);f++){const pl=placeDevices(b,s,f),zs=zonesOnFloor(s,f);
  for(const r of racks){const q=pl.rack.get(r.id);if(!q)continue;const z=zs.find(z=>z.kind!=='yard'&&inside(q,s,z));
   assert.ok(z,`${s.name}: rack ${r.name} is outside the building (${JSON.stringify(q)})`);
   const want=resolveZone(s,r.zone,r.row,0,r.name);assert.ok(want);
   const hall=/hall[\s_-]*(\d+)/i.exec(r.zone??'')?.[1];
   if(hall&&r.row&&s.zones!.some(x=>new RegExp(`hall\\s*${hall}\\b.*row\\s*${r.row}\\s*$`,'i').test(x.name)))assert.match(z!.name,new RegExp(`Hall ${hall}\\b.*Row ${r.row}$`,'i'),`${r.name} sits in its own hall row`);}
  for(const d of devicesIn(b,s.id)){const p=pl.dev.get(d.id);if(!p||pl.hidden.has(d.id))continue;assert.ok(p.y<=s.y+s.h&&p.y>=s.y&&p.x>=s.x&&p.x<=s.x+s.w,`${s.name}: ${d.name} placed outside the building`);}}
 // pins: every rack-mounted device of the site is furnished (it gets a 3D place and so a pin candidate)
 const fd=new Set(furnishSite(b,s).devices.map(x=>x.id));for(const d of devicesIn(b,s.id))if(d.rack)assert.ok(fd.has(d.id),`${s.name}: ${d.name} has no place / pin`);
 return racks.length;
}
test('world-sites city: DC-East racks are in Hall 1 rows A–C, none outside',()=>{
 const {board}=worldSitesBoard({city:true});const s=board.sites!.find(x=>x.name==='DC-East')!;assert.ok(checkDc(board,s)>=5);
 const pl=placeDevices(board,s,1);const rows=new Set(board.racks.filter(r=>r.site===s.id).map(r=>s.zones!.find(z=>inside(pl.rack.get(r.id)!,s,z))!.name));
 assert.deepEqual([...rows].sort(),['Hall 1 · Row A','Hall 1 · Row B','Hall 1 · Row C']);
});
test('big world (20 imported sites): every data-centre rack inside its building, in a row/cage',()=>{
 const b=bigWorldBoard();let n=0;for(const s of b.sites??[])if(s.kind==='datacenter'||s.kind==='isp')n+=checkDc(b,s);assert.ok(n>=20,`checked ${n} racks`);
});
test('resolveZone: hall + row → that slot; unknown hall → a row; a zone the site has wins',()=>{
 const {board}=worldSitesBoard({city:true});const s=board.sites!.find(x=>x.name==='DC-East')!;
 assert.equal(resolveZone(s,'hall-2','D')!.name,'Hall 2 · Row D');assert.equal(resolveZone(s,'hall-9','B')!.name.endsWith('Row B'),true);
 assert.equal(resolveZone(s,s.zones![0].id)!.id,s.zones![0].id);assert.equal(resolveZone(s,undefined,undefined,1)!.kind==='row'||resolveZone(s,undefined,undefined,1)!.kind==='cage',true);
});
test('v51: racks spread along their row (evenly, in rack order), never bunched at its west end',()=>{
 const check=(b:Board,s:Site)=>{const pl=placeDevices(b,s,1),by=new Map<string,{f:number;n:string}[]>();
  for(const r of b.racks.filter(r=>r.site===s.id)){const q=pl.rack.get(r.id);if(!q)continue;const z=s.zones!.find(z=>z.kind!=='yard'&&inside(q,s,z))!;assert.ok(z,`${r.name} inside its row slot`);
   const l=by.get(z.id)??[];l.push({f:(q.x+q.w/2-(s.x+z.x))/z.w,n:r.name});by.set(z.id,l);}
  let rows=0;for(const [,l] of by){rows++;l.sort((a,b)=>a.f-b.f);const n=l.length;
   for(let k=0;k<n;k++)assert.ok(Math.abs(l[k].f-(k+.5)/n)<.12,`${l[k].n}: evenly spaced (${l[k].f.toFixed(2)} vs ${((k+.5)/n).toFixed(2)})`);
   if(n>=2)assert.ok(l[n-1].f-l[0].f>=.35,'spread across the row');}
  return rows;};
 const {board}=worldSitesBoard({city:true});assert.ok(check(board,board.sites!.find(x=>x.name==='DC-East')!)>=3);
 const big=bigWorldBoard();let rows=0;for(const s of big.sites??[])if(s.kind==='datacenter')rows+=check(big,s);assert.ok(rows>=4,`${rows} rows checked`);
 // rack order follows the number in the name: 01 west of 02
 const s=board.sites!.find(x=>x.name==='DC-East')!,pl=placeDevices(board,s,1),x=(n:string)=>pl.rack.get(board.racks.find(r=>r.name.endsWith(n))!.id)!.x;assert.ok(x('rack 01')<x('rack 02')&&x('rack 03')<x('rack 04'));
});
