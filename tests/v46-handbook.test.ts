import test from 'node:test';
import assert from 'node:assert/strict';
import {cards,card,search,tipsFor,cardAt,STAGES,SCALES,type TipContext} from '../src/learn/handbook.ts';
import {WHY} from '../src/learn/why.ts';
import {LAB_PRESETS} from '../src/labs.ts';
import {SCENARIO_IDS} from '../src/planner/index.ts';
import {EXERCISES} from '../src/exercises/index.ts';
import {PROTOCOL_LAB} from '../src/learn/protocolLab.ts';
import {TICKETS} from '../src/learn/academy.ts';
import {DAY_ONE} from '../src/learn/dayOne.ts';

test('handbook: ~150 cards with the UX base fields, every stage and scale covered, all three levels',()=>{
 const cs=cards();assert.ok(cs.length>=150,`${cs.length} cards`);assert.equal(new Set(cs.map(c=>c.id)).size,cs.length,'unique ids');
 for(const c of cs){for(const k of ['id','title','phase','scale','level','body','tips','tags'] as const)assert.ok(c[k]!==undefined&&(!(Array.isArray(c[k]))||(c[k] as unknown[]).length>0),`${c.id}.${k}`);
  assert.ok(['plan','design','materials','build','execute','handover'].includes(c.phase),c.id);assert.ok(c.why.length>20&&c.body.length>30,c.id);assert.ok(c.pitfalls.length>=1,`${c.id}: pitfalls`);}
 for(const s of STAGES)assert.ok(cs.filter(c=>c.stage===s).length>=5,s);for(const s of SCALES)assert.ok(cs.filter(c=>c.scale.includes(s)).length>=20,s);
 for(const l of ['beginner','intermediate','expert'] as const)assert.ok(cs.filter(c=>c.level===l).length>=20,l);
 assert.ok(cs.filter(c=>c.rules.length).length>=100,'rule-of-thumb numbers on most cards');
});

test('handbook: the classic rules of thumb are there',()=>{
 const all=cards().map(c=>c.rules.join(' ')).join(' | ');
 for(const re of [/100 m/,/90 m/,/20–30 %/,/80 % of breaker/,/× 3\.412/,/1550/,/\/24/,/N\+1/,/2N/,/OM4 400 m/,/≤ 40 %/,/18–27 °C/,/0\.75 dB/,/20:1/,/3:1/])assert.match(all,re,String(re));
});

test('handbook: every "Do it in the app" link and Why topic resolves',()=>{
 const ok:Record<string,Set<string>>={lab:new Set(LAB_PRESETS.map(l=>l.id)),howto:new Set(SCENARIO_IDS as string[]),exercise:new Set(EXERCISES.map(e=>e.id)),'protocol-lab':new Set(PROTOCOL_LAB.map(s=>s.id)),academy:new Set(TICKETS.map(t=>t.id)),'dc-guide':new Set(['simple','expert']),'day-one':new Set(DAY_ONE.map(d=>d.id))};
 const topics=new Set(WHY.map(w=>w.topic));
 for(const c of cards()){for(const l of c.links)assert.ok(ok[l.kind]?.has(l.id),`${c.id}: broken link ${l.kind}:${l.id}`);for(const t of c.topics)assert.ok(topics.has(t),`${c.id}: unknown topic ${t}`);}
 assert.ok(cards().filter(c=>c.links.length).length>=90,'most cards link into the app');
});

test('handbook: search, levels and contextual Pro tips',()=>{
 assert.ok(search({q:'poe budget'}).some(c=>c.id==='mat-poe-budget'));assert.ok(search({stage:'troubleshoot',scale:'home'}).length>=3);assert.ok(search({level:'beginner'}).every(c=>c.level==='beginner'));
 const c=card('mat-fiber-type')!;assert.ok(cardAt(c,'beginner').rules.length<=cardAt(c,'expert').rules.length);
 const where:TipContext['where'][]=['tray','port','inspector','dc-floor','guide-step','studio'];for(const w of where){const t=tipsFor({where:w});assert.ok(t.length>=1&&t.length<=3,w);}
 assert.equal(tipsFor({where:'port',kind:'om4-lc-lc'})[0].tags.includes('fiber')||tipsFor({where:'port',kind:'om4-lc-lc'})[0].tags.includes('lc'),true);
 assert.ok(tipsFor({where:'tray',kind:'cat6a-ethernet'}).some(x=>x.id==='mat-cat-choice'));assert.ok(tipsFor({where:'port',kind:'qsfp-dd'}).some(x=>x.id==='mat-dac-aoc-optics'));
 assert.ok(tipsFor({where:'guide-step',topic:'trunk'}).some(x=>x.id==='cfg-trunks'));assert.ok(tipsFor({where:'dc-floor',scale:'ai-pod'}).every(x=>x.scale.includes('ai-pod')));
 assert.ok(tipsFor({where:'inspector',kind:'switch',phase:'configure'}).every(x=>x.stage==='configure'||x.tags.some(t=>['vlan','trunk','stp'].includes(t))));
});

test('QA v45: handbook depth differs clearly by level — beginner short and plain, expert with every rule, pitfall and vendor note',()=>{
 const len=(l:'beginner'|'intermediate'|'expert')=>cards().reduce((n,c)=>{const x=cardAt(c,l);return n+[x.body,x.why,...x.tips,...x.rules,...x.pitfalls,...Object.values(x.vendor??{})].join(' ').length;},0);
 assert.ok(len('beginner')<len('intermediate')*0.75,'beginner noticeably shorter');assert.ok(len('expert')>len('intermediate'),'expert richer');
 for(const c of cards()){const b=cardAt(c,'beginner'),e=cardAt(c,'expert');assert.equal(b.tips.length,1);assert.equal(b.rules.length,0);assert.equal(b.pitfalls.length,0);assert.doesNotMatch(b.body,/\(/,'no parenthetical detail');
  assert.deepEqual(e.rules,c.rules);assert.deepEqual(e.pitfalls,c.pitfalls);if(c.vendor)assert.deepEqual(e.vendor,c.vendor);assert.ok(e.links.length>=b.links.length);}
});
