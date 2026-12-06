import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {liveSuggestion,deviceChecklist,rackPowerStep} from '../src/liveGuide.ts';
import {plugService,syncPowerFeeds,serviceTypesFor} from '../src/service.ts';
import {explainChange} from '../src/learn/moments.ts';

const rack={id:'rk',name:'Rack A01',units:42};
const sw=():Device=>({...make('switch',0),id:'sw',name:'Ethernet switch 1',rack:'rk',unit:39});
const srv=():Device=>({...make('server',1),id:'srv',name:'Server 1',modelKey:'r760' as never,rack:'rk',unit:30});
const pdu=(id:string,name:string,side:'left'|'right'):Device=>({...make('power',2),id,name,modelKey:'pdu-0u-ap8868' as never,rack:'rk',unit:1,zeroU:{side}});
const B=(devices:Device[]):Board=>syncPowerFeeds({...blank(),racks:[rack],devices});
const cord=(b:Board,dev:string,psu:number,p:string,out:number)=>{const d=b.devices.find(x=>x.id===dev)!;const types=serviceTypesFor(d,`Pwr${psu}`);let r:ReturnType<typeof plugService>={reason:'no cord type'};
 for(const t of types){for(let o=out;o<out+40&&!r.board;o++){r=plugService(b,{device:dev,port:`Pwr${psu}`},{device:p,port:`Out${o}`},t);}if(r.board)break;}assert.ok(r.board,r.reason);return r.board!;};

test('#26 DC start: no "drag a switch and an endpoint" — rack first, then power',()=>{
 const empty=liveSuggestion(blank(),{view:'dc'});assert.doesNotMatch(empty.body,/switch and an endpoint/);assert.match(empty.title,/rack/i);
 const withRack=liveSuggestion({...blank(),racks:[rack]},{view:'dc'});assert.match(withRack.title,/Power the rack/);assert.match(withRack.body,/rack → power → mount → cable/);assert.match(withRack.body,/PDU A and PDU B/);
 assert.match(liveSuggestion(blank(),{}).body,/switch and an endpoint/,'Network Builder start unchanged');
});

test('#9 DC: racked gear without a PDU → power first, never "cable it"',()=>{
 const b=B([sw(),srv()]);
 for(const ctx of [{view:'dc' as const},{device:'sw',view:'dc' as const}]){const s=liveSuggestion(b,ctx);assert.match(s.title,/Power Rack A01 first|Rack power/i,JSON.stringify(s));assert.doesNotMatch(s.title+s.body,/^Cable|cable it/i);}
 assert.equal(deviceChecklist(b,b.devices[0],'dc').find(i=>!i.done)!.label,'Rack power first');
 assert.equal(rackPowerStep(b,b.devices[0]),undefined,'outside DC view and with no PDU, builder racks are not nagged');
});

test('#9 DC: with PDUs, the guide asks for cords PSU 1 → A, PSU 2 → B before any data cable',()=>{
 let b=B([sw(),srv(),pdu('pa','PDU A1','left'),pdu('pb','PDU B1','right')]);
 const s1=liveSuggestion(b,{device:'sw'});assert.match(s1.title,/cord PSU 1 to PDU A1/,s1.title);assert.equal(s1.actions[0]?.kind,'focus');
 const pduCard=liveSuggestion(b,{device:'pa'});assert.match(pduCard.title,/feeds the rack/i,pduCard.title);assert.doesNotMatch(pduCard.title,/cable it/i);
 b=cord(b,'sw',1,'pa',1);assert.match(liveSuggestion(b,{device:'sw'}).title,/cord PSU 2 to PDU B1/);
 b=cord(b,'sw',2,'pb',1);b=cord(b,'srv',1,'pa',2);b=cord(b,'srv',2,'pb',2);
 assert.equal(rackPowerStep(b,b.devices.find(d=>d.id==='sw')!),undefined);
 const after=liveSuggestion(b,{device:'sw'});assert.doesNotMatch(after.title,/PSU|power/i,'power done → normal next step (cabling)');
 assert.equal(deviceChecklist(b,b.devices.find(d=>d.id==='sw')!).find(i=>i.label==='Redundant power')?.done,true);
 const one=cord(cord(B([sw(),pdu('pa','PDU A1','left'),pdu('pb','PDU B1','right')]),'sw',1,'pa',1),'sw',2,'pa',2);
 assert.match(liveSuggestion(one,{device:'sw'}).title,/both PSUs on feed A/);
 assert.equal(deviceChecklist(one,one.devices[0]).find(i=>i.label==='Redundant power')?.done,false);
});

test('#10 power moment reflects real feed state (unfed PSUs), then cords and A/B redundancy',()=>{
 const before=B([sw(),srv()]);
 const after=B([sw(),srv(),pdu('pa','PDU A1','left')]);
 const added=explainChange(before,after,'pa')!;assert.match(added.title,/Added PDU A1 \(feed A\)/);assert.match(added.tryNext!,/Add PDU B/);
 const sc=explainChange(before,after,'sw')!;assert.match(sc.title,/has no power yet/,sc.title);assert.doesNotMatch(sc.what+sc.why+(sc.concept??''),/PSU 1 OK|Redundant \(1\+1\) power removes/);assert.match(sc.what,/no cord/);
 const both=B([sw(),pdu('pa','PDU A1','left'),pdu('pb','PDU B1','right')]);
 const c1=cord(both,'sw',1,'pa',1);const m1=explainChange(both,c1,'sw')!;assert.match(m1.title,/Power cord: Ethernet switch 1 PSU 1 → PDU A1/);assert.match(m1.tryNext!,/Cord PSU 2 to PDU B/);
 const c2=cord(c1,'sw',2,'pb',1);const m2=explainChange(c1,c2,'sw')!;assert.match(m2.title,/PSU 2 → PDU B1/);
 // without the cord card (device-only diff) the PSU card now says redundant on A and B
 const m3=explainChange({...c1,serviceCables:c2.serviceCables},c2,'sw')!;assert.match(m3.title,/redundant power on A and B/,m3.title);
 for(const c of [added,sc,m1,m2,m3])if(c.tryNext)assert.ok(c.tryNext.length<=42,c.tryNext);
});
