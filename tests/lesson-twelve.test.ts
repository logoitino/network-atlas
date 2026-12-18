import test from 'node:test';
import assert from 'node:assert/strict';
import {DAY_ONE,dayOneHowTo,dayOneSessionOnProjectOpen,dayOneStart,guideCompletion,markLearn,type LearnProgress} from '../src/learn/dayOne.ts';
import {initProgress,saveProgress} from '../src/learn/howto.ts';

const empty={exercises:{}} as LearnProgress;
const arp=dayOneHowTo('arp-gateway');

test('lesson 12 completion advances up the ladder even with no recorded history (Dec 18 feedback)',()=>{
 const c=guideCompletion(arp,empty);
 assert.equal(c.next?.item.id,'career:home');
 assert.match(c.next?.label??'',/^Next: /);
});

test('lesson 12 completion with only itself recorded still advances (sandboxed progress is memory-only)',()=>{
 const c=guideCompletion(arp,markLearn(empty,'dayOne','arp-gateway'));
 assert.equal(c.next?.item.id,'career:home');
});

test('lesson 12 completion with full day-one history still points at the career (unchanged)',()=>{
 const full=DAY_ONE.filter(l=>l.id!=='arp-gateway').reduce((p,l)=>markLearn(p,'dayOne',l.id),empty);
 assert.equal(guideCompletion(arp,full).next?.item.id,'career:home');
});

test('lesson 12 completion respects later ladder progress (career home done moves on)',()=>{
 let p=DAY_ONE.reduce((q,l)=>markLearn(q,'dayOne',l.id),empty) as LearnProgress;
 p={...p,career:{levels:{home:{completedAt:1}}}} as LearnProgress;
 assert.equal(guideCompletion(arp,p).next?.item.id,'howto:home');
});

test('earlier lessons still offer the next lesson in sequence (unchanged)',()=>{
 assert.equal(guideCompletion(dayOneHowTo('save'),empty).next?.item.id,'dayone:repair');
 assert.equal(guideCompletion(dayOneHowTo('network'),empty).next?.item.id,'dayone:cable');
});

test('no progress means no next on the capstone (unchanged)',()=>{
 assert.equal(guideCompletion(arp,undefined).next,undefined);
});

test('project restore keeps the lesson when the board is unchanged, re-derives when it is new',()=>{
 const b=arp.start!(),sess=saveProgress(initProgress(arp,b));
 assert.equal(dayOneSessionOnProjectOpen('day1-arp-gateway',sess,b),'keep');
 assert.equal(dayOneSessionOnProjectOpen('day1-arp-gateway',null,b),'fresh');
 assert.equal(dayOneSessionOnProjectOpen('day1-arp-gateway',sess,dayOneStart('network')),'fresh');
 assert.equal(dayOneSessionOnProjectOpen('day1-arp-gateway','not-json{{{',b),'fresh');
 assert.equal(dayOneSessionOnProjectOpen(null,sess,b),'close');
 assert.equal(dayOneSessionOnProjectOpen('home-build',sess,b),'close');
});
