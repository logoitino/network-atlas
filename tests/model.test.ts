import assert from 'node:assert/strict';
import {test} from 'node:test';
import {change,cli,initial,link,trace,tutor} from '../src/model.ts';
const repair=()=>{const off=change(initial,{type:'power'}).lab;const sr=change(off,{type:'optic',optic:'SR'}).lab;return change(sr,{type:'power'}).lab;};
test('bad optic stops ARP at access; maintenance stops before access',()=>{assert.deepEqual(trace(initial).nodes,['host','access']);assert.deepEqual(trace(change(initial,{type:'power'}).lab).nodes,['host']);});
test('maintenance gates swaps, and recovered carrier depends on optics',()=>{assert.equal(change(initial,{type:'optic',optic:'SR'}).lab,initial);assert.equal(link(repair()).up,true);});
test('fresh console evidence then retrace required for completion',()=>{const early=trace(repair()).lab;assert.equal(early.trace,'reachable');const read=cli(early,'exec','show interfaces status').lab;assert.equal(tutor(read).heading,'Retrace the request');const done=trace(read).lab;assert.equal(tutor(done).heading,'Exercise complete');assert.deepEqual(trace(read).nodes,['host','access','core','access','host']);});
test('optical output reflects installed module and old evidence is invalidated',()=>{const r=cli(repair(),'exec','show interfaces transceiver detail');assert.match(r.text,/10GBASE-SR/);assert.equal(change(r.lab,{type:'power'}).lab.evidence,null);});
test('CLI admin changes follow modes and update the same link',()=>{const s=repair();const config=cli(s,'exec','conf t');const port=cli(s,config.mode,'int Te1/1/1');const disabled=cli(s,port.mode,'shut').lab;assert.equal(link(disabled).up,false);assert.equal(link(cli(disabled,'port','no shut').lab).up,true);assert.equal(cli(s,'exec','shutdown').lab,s);});
