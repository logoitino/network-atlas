import assert from 'node:assert/strict';import {test} from 'node:test';
import {metaPodPreset} from '../src/presets.ts';
import {createNetRuntime} from '../src/net/engine.ts';

test('Meta pod preset: first cross-rack ping succeeds; RSW holds 4 ECMP paths; traceroute is deterministic',()=>{
 const b=metaPodPreset(),byName=(p:string)=>b.devices.find(d=>d.name.startsWith(p))!;
 const src=byName('twshared101'),rsw=byName('rsw001'),rt=createNetRuntime();
 const p=rt.ping(b,src.id,'10.2.1.13',{count:3});
 const replies=p.output.filter(l=>/^64 bytes from 10\.2\.1\.13/.test(l)).length;
 assert.ok(replies>=2,p.output.join('\n')+'\n'+p.events.filter(e=>e.action==='drop').map(e=>e.reason).join('\n'));
 const paths=rt.routes(b,rsw.id).filter(r=>r.prefix==='10.2.1.0'&&r.mask==='255.255.255.0');
 assert.equal(paths.length,4,JSON.stringify(paths));assert.ok(paths.every(r=>r.code==='B'||r.code==='O'));
 assert.equal(new Set(paths.map(r=>r.nextHop)).size,4);
 const t1=rt.traceroute(b,src.id,'10.2.1.13').output,t2=createNetRuntime().traceroute(b,src.id,'10.2.1.13').output;
 const hops=(o:string[])=>o.filter(l=>/^\s*\d+ /.test(l)).map(l=>l.trim().split(/\s+/)[1]);
 assert.deepEqual(hops(t1),hops(t2));assert.equal(hops(t1).at(-1),'10.2.1.13',t1.join('\n'));assert.equal(hops(t1).length,4);
 assert.ok(rt.ospfNeighbors(b,rsw.id).length===4);
});
