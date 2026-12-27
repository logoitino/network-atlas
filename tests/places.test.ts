/* v76: real places (bank, hospital, airport) built step by step, rooms tied to VLANs, plain-question tests, and adding many devices at once. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_DEVICES,at,parseBoard,serializeBoard,ports,type Board} from '../src/board.ts';
import {PLACES,place} from '../src/places/specs.ts';
import {STAGE_IDS,advance,aclName,deviceId,fullPlace,patchDiff,serverIp,stageBoard,stagesOf,startPlace,switchName,vlanAcl} from '../src/places/build.ts';
import {ask,ruleText} from '../src/places/ask.ts';
import {deviceVlan,roomVlans,vlanReach} from '../src/places/rooms.ts';
import {BULK_KINDS,bulkAdd,freeCopper,usualOn,vlansOf} from '../src/places/bulk.ts';
import {ringPlaces} from '../src/places/ring.ts';
import {stationFor} from '../src/places/furnish.ts';
import {overlaps} from '../src/planner/layout.ts';
import {furnishSite} from '../src/world/zoom.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {evalAcl} from '../src/net/features.ts';
import {checkSetup} from '../src/net/diagnose.ts';
import {hostAddressOf} from '../src/net/topology.ts';
import {runLiveCli,consoleStartCli} from '../src/manage.ts';
import {LAB_PRESETS} from '../src/labs.ts';

/** The next stage, which must exist and fit. */
const next=(b:Board)=>{const a=advance(b);assert.ok(a&&!('error' in a),JSON.stringify(a));return a as Exclude<typeof a,{error:string}>;};
const toEnd=(b:Board)=>{let x=b;while(x.place!.stage!=='rules')x=next(x).board;return x;};
/** What must hold whatever the learner did in between. */
function sound(b:Board,what=''){const c=parseBoard(serializeBoard(b));assert.equal(c.devices.length,b.devices.length,what);
 const ends=b.cables.flatMap(c=>[c.a,c.b]).map(e=>e.device+'|'+e.port);assert.equal(new Set(ends).size,ends.length,`${what}: a port used twice`);for(const c of b.cables)for(const e of [c.a,c.b])assert.ok(at(b,e.device)&&ports(at(b,e.device)!).includes(e.port),`${what}: a cable to nothing`);
 const ips=b.devices.map(d=>hostAddressOf(d).ip).filter(Boolean),twice=ips.filter((x,i)=>ips.indexOf(x)!==i);assert.deepEqual(twice,[],`${what}: an address twice`);assert.equal(new Set(b.devices.map(d=>d.id)).size,b.devices.length,what);}
const idx=(s:string)=>STAGE_IDS.indexOf(s as never);
const off=(b:Board,n:string):Board=>({...b,devices:b.devices.map(d=>d.name===n?{...d,power:false}:d)});
const id=(b:Board,n:string)=>b.devices.find(d=>d.name===n)!.id;

for(const p of PLACES){
 test(`${p.id}: rooms fit the building, never overlap, and refer to real VLANs`,()=>{
  for(const r of p.rooms){assert.ok(r.x>=0&&r.y>=0&&r.x+r.w<=p.site.w/10&&r.y+r.h<=p.site.h/10,`${r.name} is inside`);assert.ok(r.floor>=1&&r.floor<=p.site.floors);if(r.gear.length)assert.ok(p.vlans.some(v=>v.id===r.vlan),`${r.name} VLAN`);
   for(const q of p.rooms)if(q!==r&&q.floor===r.floor)assert.ok(r.x+r.w<=q.x+1e-6||q.x+q.w<=r.x+1e-6||r.y+r.h<=q.y+1e-6||q.y+q.h<=r.y+1e-6,`${r.name} and ${q.name} overlap`);}
  for(let f=1;f<=p.site.floors;f++)assert.ok(p.rooms.some(r=>r.floor===f&&r.use==='comms'),`floor ${f} has a comms room`);
  assert.deepEqual([...p.fill.flatMap(f=>f.rooms)].sort(),p.rooms.filter(r=>r.gear.length).map(r=>r.id).sort(),'every furnished room is plugged in exactly once');
  assert.equal(new Set(p.vlans.map(v=>v.color)).size,p.vlans.length,'a colour each');
 });
 test(`${p.id}: every stage grows into the next and the last one is the finished design`,()=>{
  let b=startPlace(p.id),last=0;assert.equal(b.devices.length,0);assert.equal(b.sites?.length,1);
  for(let i=1;i<STAGE_IDS.length;i++){const a=next(b);assert.deepEqual(a.notes,[],'nothing to warn about');b=a.board;assert.equal(b.place?.stage,STAGE_IDS[i]);assert.ok(b.devices.length>=last);last=b.devices.length;assert.ok(a.devices.length||a.changed.length,`${STAGE_IDS[i]} does something`);
   for(const c of b.cables)assert.ok(at(b,c.a.device)&&at(b,c.b.device));}
  assert.equal(advance(b),undefined,'nothing after the last stage');
  const f=fullPlace(p.id).board,strip=(d:Board['devices'][number])=>{const {saved:_s,startup:_u,...net}=(d.net??{}) as Record<string,unknown>;void _s;void _u;return {...d,net};};
  assert.deepEqual(b.devices.map(strip).sort((x,y)=>x.id<y.id?-1:1),f.devices.map(strip).sort((x,y)=>x.id<y.id?-1:1));
  assert.deepEqual(b.cables.map(c=>c.id).sort(),f.cables.map(c=>c.id).sort());
  assert.deepEqual(stagesOf(p).map(s=>s.id),[...STAGE_IDS]);
 });
 test(`${p.id}: nothing overlaps on the map and every address is unique`,()=>{
  const b=fullPlace(p.id).board;assert.deepEqual(overlaps(b),[]);
  const ips=b.devices.map(d=>hostAddressOf(d).ip).filter(Boolean);assert.equal(new Set(ips).size,ips.length);
  for(const d of b.devices.filter(d=>d.kind==='workstation'||d.kind==='phone'))assert.ok(hostAddressOf(d).ip,`${d.name} has an address`);
  for(const d of b.devices.filter(d=>d.kind==='ap'))assert.ok(hostAddressOf(d).ip?.startsWith(`10.${p.net}.99.`));
 });
 test(`${p.id}: every question gets the answer it should once the rules are on, and says why`,()=>{
  const b=stageBoard(p.id,'rules');
  for(const t of p.tests){const a=ask(b,t.from,t.to,t.port);assert.equal(a.yes,t.expect==='reach',`${t.question} ${a.say}`);assert.ok(a.path.length>1);
   if(t.expect==='block'){assert.ok(a.blocker,'the rule is named');const d=at(b,a.blocker!.device)!,acl=d.net!.acls![a.blocker!.list];assert.ok(acl.rules.some(r=>ruleText(r)===a.blocker!.line&&r.action==='deny'),'and is a line of that list');assert.equal(a.path.at(-1),d.id,'the way ends where it was stopped');}
   else if(at(b,b.devices.find(d=>d.name===t.to)?.id??''))assert.equal(at(b,a.path.at(-1)!)!.name,t.to);}
  assert.deepEqual(checkSetup(b).filter(x=>!x.ok).map(x=>x.label),[],'Check my setup has nothing to report');
 });
 test(`${p.id}: before the rules exist the core lets the unwanted traffic through`,()=>{
  for(const t of p.tests.filter(t=>t.expect==='block'))assert.equal(ask(stageBoard(p.id,t.since),t.from,t.to,t.port).yes,true,`${t.question} is open at ${t.since}`);
  for(const t of p.tests.filter(t=>t.expect==='reach'))assert.equal(ask(stageBoard(p.id,t.since),t.from,t.to,t.port).yes,true,`${t.question} works at ${t.since}`);
  const dc=p.tests.find(t=>t.since==='tunnel')!;assert.equal(ask(stageBoard(p.id,'datacenter'),dc.from,dc.to,dc.port).yes,false,'the data center is out of reach until the tunnel is up');
 });
 test(`${p.id}: losing one main device changes the way, not the answer`,()=>{
  const b=stageBoard(p.id,'rules'),q=p.tests[0],edge=(x:Board)=>ask(x,q.from,q.to,q.port);
  assert.ok(edge(b).path.includes('edge-1'));
  const e1=edge(off(b,'EDGE-1'));assert.equal(e1.yes,true);assert.ok(e1.path.includes('edge-2')&&!e1.path.includes('edge-1'));
  const c1=edge(off(b,'CORE-1'));assert.equal(c1.yes,true);assert.ok(c1.path.includes('core-2')&&!c1.path.includes('core-1'));
  assert.equal(edge(off(off(b,'EDGE-1'),'EDGE-2')).yes,false,'both gone: no way out');
 });
 test(`${p.id}: the tunnel carries the traffic encrypted and OSPF learned the way`,()=>{
  const b=stageBoard(p.id,'rules'),rt=createNetRuntime();
  assert.ok(rt.routes(b,id(b,'EDGE-1')).some(r=>r.prefix===`10.${p.net+1}.50.0`&&/Tunnel0/.test(String((r as {iface?:string}).iface))));
  assert.ok(rt.ospfNeighbors(b,id(b,'DC-EDGE')).length>=3,'both tunnels and the firewall');
 });
 test(`${p.id}: each room shows the VLAN its devices really use, and what that VLAN may reach`,()=>{
  const b=stageBoard(p.id,'rules'),m=roomVlans(b,b.sites![0]);
  for(const r of p.rooms.filter(r=>r.gear.some(g=>g.kind==='workstation'))){assert.equal(m.get(r.id)?.id,r.vlan,r.name);assert.equal(m.get(r.id)?.name,p.vlans.find(v=>v.id===r.vlan)!.name);}
  for(const v of p.vlans){const q=vlanReach(b,v.id);assert.equal(q.gateway,`10.${p.net}.${v.id}.1`);if(!v.only){assert.equal(q.list,undefined);continue;}assert.equal(q.list,aclName(v));if(v.only==='internet'){assert.match(q.may.join(),/internet/);assert.match(q.never.join(),/any network inside/);}else assert.deepEqual(q.may,v.only.map(o=>`${o.server} over HTTPS`));assert.equal(q.changed,undefined);assert.ok(q.never.length);}
 });
 test(`${p.id}: devices stand inside their own room in the 3D building`,()=>{
  const b=stageBoard(p.id,'rules'),s=b.sites![0],{devices}=furnishSite(b,s);
  for(const r of p.rooms.filter(r=>r.gear.length)){const here=devices.filter(d=>d.zone===r.id);assert.equal(here.length,r.gear.reduce((n,g)=>n+g.count,0),r.name);
   for(const d of here){assert.equal(d.floor,r.floor);assert.ok(d.x>=r.x-1&&d.x<=r.x+r.w+1&&d.z>=r.y-1&&d.z<=r.y+r.h+1,`${d.id} in ${r.name}`);}}
 });
 test(`${p.id}: survives saving and opening`,()=>{
  const b=stageBoard(p.id,'rooms-2'),c=parseBoard(serializeBoard(b));assert.deepEqual(c.place,b.place);assert.equal(c.sites![0].theme,p.id);assert.deepEqual(c.sites![0].zones,b.sites![0].zones);assert.equal(c.devices.length,b.devices.length);
  const a=next(c);assert.equal(a.board.devices.length,stageBoard(p.id,'rooms-3').devices.length,'and goes on from there');
 });
}
test('a place saved with a made-up stage, use or theme opens without it',()=>{
 const j=JSON.parse(serializeBoard(stageBoard('bank','core')));j.place.stage='nonsense';j.sites[0].theme='casino';j.sites[0].zones[0].use='pool';const b=parseBoard(JSON.stringify(j));
 assert.equal(b.place,undefined);assert.equal(b.sites![0].theme,undefined);assert.equal(b.sites![0].zones![0].use,undefined);
});
test("moving on keeps the learner's own work",()=>{
 let b=stageBoard('bank','rooms-1');const core=id(b,'CORE-1'),teller=id(b,'TELLER-01');
 b={...b,devices:b.devices.filter(d=>d.id!=='teller-16').map(d=>d.id===core?{...d,name:'MY-CORE',net:{...d.net,banner:'mine'}}:d.id===teller?{...d,x:9000,y:9000}:d),cables:b.cables.filter(c=>c.a.device!=='teller-16'&&c.b.device!=='teller-16')};
 for(let i=0;i<6;i++){const a=advance(b);if(!a)break;b=next(b).board;}
 assert.equal(at(b,core)!.name,'MY-CORE');assert.equal(at(b,core)!.net!.banner,'mine');assert.ok(at(b,core)!.net!.acls!['GUEST-IN'],'and still gets the rules');assert.equal(at(b,teller)!.x,9000);assert.equal(at(b,'teller-16'),undefined,'a deleted device stays deleted');
 assert.ok(b.cables.every(c=>at(b,c.a.device)&&at(b,c.b.device)));
});
test('patchDiff changes only what the stage changes',()=>{
 assert.deepEqual(patchDiff({a:1,mine:2,n:{x:1,y:9}},{a:1,n:{x:1}},{a:3,n:{x:1,z:4}}),{a:3,mine:2,n:{x:1,y:9,z:4}});
 assert.deepEqual(patchDiff({a:1,b:2},{a:1,b:2},{a:1}),{a:1});assert.deepEqual(patchDiff({b:5},{b:2},{}),{b:5},'a value the learner changed is not taken away');
});
test('the rules can be typed as shown: IOS accepts every line and stores the same list',()=>{
 for(const p of PLACES){let b=stageBoard(p.id,'tunnel');const core=id(b,'CORE-1');let s=consoleStartCli(at(b,core)!);
  const type=(l:string)=>{const r=runLiveCli(b,core,s,l);b=r.board;s=r.session;assert.doesNotMatch(r.output,/% ?(Invalid|Incomplete|Ambiguous)/,`${l}: ${r.output}`);};
  for(const l of ['enable','configure terminal'])type(l);
  for(const v of p.vlans.filter(v=>v.only)){type(`ip access-list extended ${aclName(v)}`);for(const r of vlanAcl(p,v).rules)type(ruleText(r));type(`interface Vlan${v.id}`);type(`ip access-group ${aclName(v)} in`);}
  type('end');
  for(const v of p.vlans.filter(v=>v.only)){const got=at(b,core)!.net!.acls![aclName(v)],want=vlanAcl(p,v),probe=(dst:string,proto:'tcp'|'icmp',dport?:number)=>[got,want].map(a=>evalAcl(a,{src:`10.${p.net}.${v.id}.30`,dst,proto,dport}).permit);
   for(const [d,pr,q] of [['8.8.8.8','icmp'],[`10.${p.net}.10.30`,'icmp'],...p.servers.map(x=>[serverIp(p,x.name),'tcp',443] as const)] as [string,'tcp'|'icmp',number?][]){const [a,z]=probe(d,pr,q);assert.equal(a,z,`${v.name} → ${d}`);}}
  for(const t of p.tests)assert.equal(ask(b,t.from,t.to,t.port).yes,t.expect==='reach',t.question);}
});
test('ask explains a failure that is not a rule, and unknown names',()=>{
 const b=stageBoard('bank','rules');assert.equal(ask(b,'NOBODY','TELLER-01').yes,false);
 const a=ask(off(b,'SW-ATM'),'ATM-01','PAYMENT-SRV',443);assert.equal(a.yes,false);assert.equal(a.blocker,undefined);assert.ok(a.fault?.why.beginner);
});
test('the lab menu offers each place, finished, and every room use that needs one has a station',()=>{
 for(const p of PLACES){const l=LAB_PRESETS.find(x=>x.place===p.id)!;assert.equal(l.make().place?.stage,'rules');}
 assert.equal(place('casino'),undefined);
 for(const p of PLACES)for(const r of p.rooms.filter(r=>r.gear.length&&!['office','vault','ward'].includes(r.use)))assert.ok(stationFor(r.use,r.gear.at(-1)!.name)||stationFor(r.use,r.gear[0].name),r.use);
 for(const p of PLACES)for(const r of p.rooms.filter(r=>r.gear.length))assert.ok(fullPlace(p.id).board.devices.some(d=>d.name===switchName(r)));
});
test('rings never overlap and stay clear of the switch in the middle',()=>{
 for(const box of [{w:96,h:242},{w:200,h:180},{w:340,h:100}])for(const n of [1,2,7,24,48,120]){const {at:q,radius}=ringPlaces(n,box);assert.equal(q.length,n);
  for(let i=0;i<n;i++){assert.ok(Math.abs(q[i].x)>=(380+box.w)/2||Math.abs(q[i].y)>=(110+box.h)/2,'clear of the hub');assert.ok(Math.abs(q[i].x)<=radius&&Math.abs(q[i].y)<=radius);for(let j=i+1;j<n;j++)assert.ok(Math.abs(q[i].x-q[j].x)>=box.w||Math.abs(q[i].y-q[j].y)>=box.h,`${n} of ${box.w}×${box.h}: ${i} and ${j}`);}}
});
test('add many: named, cabled, in the VLAN, addressed by DHCP, reachable, and nothing overlaps',()=>{
 const b=stageBoard('bank','tunnel'),sw=id(b,'SW-SECURITY'),free=freeCopper(b,sw).length;assert.deepEqual(vlansOf(b,sw).map(v=>v.id),[10,20,30,40,45,50,60,99]);
 const r=bulkAdd(b,{hub:sw,what:'pc',count:20,vlan:40,zone:'security'});assert.ok(!('error' in r));if('error' in r)return;
 assert.equal(r.ids.length,20);assert.equal(r.leased,20);assert.equal(freeCopper(r.board,sw).length,free-20);
 const ips=r.board.devices.map(d=>hostAddressOf(d).ip).filter(Boolean);assert.equal(new Set(ips).size,ips.length,'no address twice');
 for(const x of r.ids){const d=at(r.board,x)!;assert.equal(d.zone,'security');assert.equal(deviceVlan(r.board,d),40);assert.match(hostAddressOf(d).ip!,/^10\.20\.40\./);}
 assert.equal(new Set(r.board.devices.map(d=>d.name)).size,r.board.devices.length);assert.deepEqual(overlaps(r.board).filter(([a,z])=>r.ids.some(x=>[a,z].includes(at(r.board,x)!.name))),[]);
 assert.equal(ask(r.board,r.ids[19],'BRANCH-SRV',443).yes,true);
 const again=bulkAdd(r.board,{hub:sw,what:'pc',count:3,vlan:40});assert.ok(!('error' in again)&&again.ids.every(x=>!r.ids.includes(x)));
 parseBoard(serializeBoard(r.board));
});
test('add many: suggests the VLAN and room the switch already serves',()=>{
 const b=stageBoard('hospital','rules');assert.deepEqual(usualOn(b,id(b,'SW-PHARMACY')),{vlan:30,zone:'pharmacy'});assert.deepEqual(usualOn(b,id(b,'SW-ADMIN')),{vlan:40,zone:'admin'});
 assert.deepEqual(usualOn(stageBoard('hospital','departments'),'sw-pharmacy'),{});
});
test('add many: says plainly why it cannot',()=>{
 const b=stageBoard('bank','departments'),sw=id(b,'SW-ATM'),free=freeCopper(b,sw).length,err=(o:Partial<Parameters<typeof bulkAdd>[1]>,x=b)=>{const r=bulkAdd(x,{hub:sw,what:'pc',count:1,vlan:20,...o});return 'error' in r?r.error:'';};
 assert.match(err({count:free+1}),new RegExp(`${free} free copper ports`));assert.match(err({count:0}),/how many/);assert.match(err({count:NaN}),/how many/);assert.match(err({hub:id(b,'EDGE-1')}),/switch/);
 const last=bulkAdd(b,{hub:sw,what:'phone',count:free,vlan:20});assert.ok(!('error' in last),'every free port can be filled');if(!('error' in last))assert.match(err({},last.board),/no free copper port/);
 assert.ok(MAX_DEVICES>=2000);for(const k of BULK_KINDS)assert.ok(!('error' in bulkAdd(b,{hub:sw,what:k.id,count:2,vlan:20})),k.label);
 const nodhcp=stageBoard('bank','departments');const c={...nodhcp,devices:nodhcp.devices.map(d=>d.net?.dhcpPools?{...d,net:{...d.net,dhcpPools:[]}}:d)},r=bulkAdd(c,{hub:sw,what:'pc',count:2,vlan:20});assert.ok(!('error' in r)&&r.leased===0&&/No DHCP server/.test(r.message));void ports;
});

/* ---- independent review of 62fc112: one test per finding */
test('review 1: a step never takes rack units, racks or room on the map that are not there',()=>{
 let b=stageBoard('bank','core');const c2=at(b,'core-2')!,copy={...structuredClone(c2),id:'mine',name:'CORE-2-COPY',x:c2.x+3000,unit:Math.min(...b.devices.filter(d=>d.rack===c2.rack).map(d=>d.unit))-1,net:{}};
 b={...b,devices:[...b.devices,copy]};sound(b);const a=next(b).board;sound(a,'after Next');assert.equal(at(a,'mine')!.unit,copy.unit,'mine stays where I put it');sound(toEnd(b),'to the end');
 const gone=stageBoard('bank','core'),rk=gone.racks[0].id,noRack={...gone,racks:[],devices:gone.devices.map(d=>d.rack===rk?{...d,rack:'',unit:1}:d)},r=next(noRack);sound(r.board,'no rack');assert.ok(r.notes.some(x=>/no space in its rack/.test(x)));
 const pc=at(stageBoard('bank','rooms-1'),'teller-01')!,full={...stageBoard('bank','rooms-2')},room=MAX_DEVICES-full.devices.length-20;full.devices=[...full.devices,...Array.from({length:room},(_,i)=>({...pc,id:`x${i}`,name:`X-${i}`,x:-3000+(i%60)*100,y:9000+Math.floor(i/60)*60,net:{}}))];
 const e=advance(full);assert.ok(e&&'error' in e&&/holds 2000 devices/.test(e.error),'says why instead of saving a map that cannot be opened');
});
test('review 2: devices added by hand keep their ports and addresses; the place works around them',()=>{
 for(const [stage,hub,vlan,n] of [['departments','sw-teller',10,20],['departments','sw-teller',10,45],['departments','sw-vault',30,40],['rooms-1','sw-loans',40,30]] as const){let b=stageBoard('bank',stage);const r=bulkAdd(b,{hub,what:'pc',count:n,vlan});assert.ok(!('error' in r));if('error' in r)return;b=r.board;const mine=r.ids.map(x=>[x,hostAddressOf(at(b,x)!).ip,JSON.stringify(b.cables.find(c=>c.a.device===x||c.b.device===x))]);
  const said:string[]=[];while(b.place!.stage!=='rules'){const a=next(b);said.push(...a.notes);b=a.board;sound(b,`${hub} ${n} ${b.place!.stage}`);}
  for(const [x,ip,c] of mine){assert.equal(hostAddressOf(at(b,x!)!).ip,ip);assert.equal(JSON.stringify(b.cables.find(c=>c.a.device===x||c.b.device===x)),c);}
  const loose=b.devices.filter(d=>['workstation','phone','ap'].includes(d.kind)&&!d.net?.wifi&&!b.cables.some(c=>c.a.device===d.id||c.b.device===d.id));if(loose.length)assert.ok(said.some(x=>/found no free port/.test(x)),`${hub} ${n}: ${loose.length} not connected and nobody said so`);if(loose.length)assert.equal(freeCopper(b,hub).length,0,`${hub} ${n}: free ports were left`);
  for(const d of b.devices.filter(d=>d.kind==='workstation'&&!loose.includes(d)))assert.ok(hostAddressOf(d).ip,`${d.name} has an address`);
  assert.deepEqual(overlaps(b),[],'nothing on top of anything');}
});
test("review 3: a list, port, address or VLAN the learner set or deleted is left alone",()=>{
 const own={type:'extended' as const,rules:[{seq:10,action:'deny' as const,proto:'ip' as const,src:'any',dst:'any'}]},base=stageBoard('bank','tunnel'),edit=(f:(n:NonNullable<Board['devices'][number]['net']>)=>void)=>({...base,devices:base.devices.map(d=>{if(d.id!=='core-1')return d;const x=structuredClone(d);f(x.net!);return x;})}),core=(b:Board)=>at(b,'core-1')!.net!;
 let r=next(edit(n=>{n.acls={MINE:own};(n.svis!['60'] as {aclIn?:string}).aclIn='MINE';}));assert.equal((core(r.board).svis!['60'] as {aclIn?:string}).aclIn,'MINE');assert.deepEqual(core(r.board).acls!.MINE,own);assert.equal((core(r.board).svis!['20'] as {aclIn?:string}).aclIn,'ATMS-IN','the others still arrive');assert.ok(r.notes.some(x=>/Your own settings on CORE-1 were kept/.test(x)));
 r=next(edit(n=>{n.acls={'GUEST-IN':own};}));assert.deepEqual(core(r.board).acls!['GUEST-IN'],own);
 r=next(edit(n=>{delete n.svis!['60'];}));assert.equal(core(r.board).svis!['60'],undefined,'a deleted VLAN interface does not come back');
 let b=stageBoard('bank','core');b={...b,devices:b.devices.map(d=>d.id==='core-1'?{...d,net:{...d.net,svis:{...d.net!.svis,'10':{ip:'10.99.10.1',mask:'255.255.255.0'}}}}:d)};assert.equal(core(next(b).board).svis!['10'].ip,'10.99.10.1');
 const full=stageBoard('bank','rooms-2'),port=full.cables.flatMap(c=>[c.a,c.b]).find(e=>e.device==='sw-vault'&&full.cables.some(c=>(c.a===e&&/lock|camera/.test(c.b.device))||(c.b===e&&/lock|camera/.test(c.a.device))))!.port;
 b=stageBoard('bank','rooms-1');b={...b,devices:b.devices.map(d=>d.id==='sw-vault'?{...d,portProfiles:{...d.portProfiles,[port]:{mode:'access' as const,vlan:99}}}:d)};const a=next(b).board;assert.deepEqual(at(a,'sw-vault')!.portProfiles![port],{mode:'access',vlan:99});assert.ok(!a.cables.some(c=>[c.a,c.b].some(e=>e.device==='sw-vault'&&e.port===port)),'and nothing is plugged into it');sound(a);
 for(const d of a.devices.filter(d=>d.zone==='vault'))assert.equal(deviceVlan(a,d),30,`${d.name} still lands in its VLAN`);
});
test('review 4: Ask names the line that dropped the packet, and says when it was the answer',()=>{
 let no=0,back=0;for(const p of PLACES){const b=stageBoard(p.id,'rules'),rt=()=>createNetRuntime(),ends=[...new Set(p.rooms.flatMap(r=>r.gear.map(g=>g.count>1||g.kind==='ap'?`${g.name}-01`:g.name))),...p.servers.map(x=>x.name)];
  for(const f of ends)for(const t of ends){if(f===t)continue;const F=at(b,id(b,f))!,T=at(b,id(b,t))!,a=ask(b,f,t);if(a.yes)continue;no++;const ev=rt().ping(b,F.id,hostAddressOf(T).ip!,{count:4}).events,got=ev.some(e=>e.device===T.id&&e.action==='receive'),drop=[...ev].reverse().find(e=>e.action==='drop'&&/denied by ACL/.test(e.reason??''));
   assert.ok(a.blocker,`${f} → ${t}: ${a.say}`);const m=/denied by ACL (\S+) (?:line (\d+)|implicit)/.exec(drop!.reason!)!;assert.equal(a.blocker!.list,m[1]);assert.equal(a.blocker!.device,drop!.device);assert.equal(a.blocker!.line.split(' ')[0],m[2]??'deny',`${f} → ${t}`);assert.equal(/on its way back/.test(a.say),got,`${f} → ${t}: ${a.say}`);if(got)back++;
   assert.equal(a.path[0],F.id);assert.equal(a.path.at(-1),drop!.device);}}
 assert.ok(no>300&&back>50,`${no} blocked, ${back} on the way back`);
});
test('review 5: a service that is not running is not blamed on the network',()=>{
 const b=stageBoard('bank','rules');let a=ask(b,'TELLER-01','LOAN-01',443);assert.equal(a.yes,false);assert.match(a.say,/LOAN-01 answers, but it offers no web page \(HTTPS\)/);assert.equal(a.fault,undefined);assert.equal(a.path.at(-1),'loan-01');
 a=ask(b,'TELLER-01','BRANCH-SRV',22);assert.equal(a.yes,true);assert.match(a.say,/asks for a login/);
 for(const p of PLACES){const x=stageBoard(p.id,'rules'),pcs=p.rooms.flatMap(r=>r.gear.filter(g=>g.kind!=='ap').map(g=>g.count>1?`${g.name}-01`:g.name)),to=[...pcs,...p.servers.map(s=>s.name)];for(const f of pcs)for(const t of to)if(f!==t)for(const port of [80,443,22])assert.doesNotMatch(ask(x,f,t,port).say,/STP|spanning|ARP/i,`${f} → ${t}:${port}`);}
});
test('review 6: the words about a VLAN are only used for the list the place made; a changed list is shown as it is',()=>{
 const base=stageBoard('bank','rules'),w=(rules:object[],only1=false)=>vlanReach({...base,devices:base.devices.map(d=>d.id==='core-1'||(!only1&&d.id==='core-2')?{...d,net:{...d.net,acls:{...d.net!.acls,'GUEST-IN':{type:'extended' as const,rules:rules as never}}}}:d)},60);
 for(const rules of [[{seq:10,action:'permit',proto:'ip',src:'any',dst:'any'},{seq:20,action:'deny',proto:'ip',src:'any',dst:'10.0.0.0',dstWild:'0.255.255.255'}],[{seq:10,action:'deny',proto:'icmp',src:'any',dst:'any'},{seq:20,action:'permit',proto:'ip',src:'any',dst:'any'}],[{seq:10,action:'permit',proto:'ip',src:'10.9.0.0',srcWild:'0.0.255.255',dst:'any'}]]){const q=w(rules);assert.equal(q.changed,true);assert.deepEqual([q.may,q.never],[[],[]]);assert.equal(q.lines.length,rules.length);assert.equal(w(rules,true).changed,true,'the active gateway is the one that counts');}
});
test('review 7: what the guide says about losing a core is what happens',()=>{
 const b=stageBoard('bank','rules'),x=off(b,'CORE-1');assert.equal(ask(x,'TELLER-01','8.8.8.8').yes,true);assert.equal(ask(x,'LOCK-01','CAMERA-SRV',443).yes,false,'its server hangs off that core');assert.equal(createNetRuntime().dhcpRenew(x,'teller-01').result.ok,false,'and so does DHCP');
 for(const p of PLACES){const say=stagesOf(p)[1].say;assert.doesNotMatch(say,/stops nothing/);assert.match(say,/one core/);}
});
test('review: small ones (a switch that is off, bundled ports, ports set up for something else, a full map around)',()=>{
 let b=stageBoard('bank','tunnel');assert.match((bulkAdd(off(b,'SW-ATM'),{hub:'sw-atm',what:'pc',count:1,vlan:20}) as {error:string}).error,/switched off/);
 const p0=freeCopper(b,'sw-atm')[0];b={...b,devices:b.devices.map(d=>d.id==='sw-atm'?{...d,portProfiles:{...d.portProfiles,[p0]:{mode:'access' as const,vlan:30}}}:d)};let r=bulkAdd(b,{hub:'sw-atm',what:'pc',count:3,vlan:20});assert.ok(!('error' in r));if(!('error' in r))assert.deepEqual(at(r.board,'sw-atm')!.portProfiles![p0],{mode:'access',vlan:30});
 b={...b,devices:b.devices.map(d=>d.id==='sw-atm'?{...d,net:{...d.net,ifaces:{...d.net!.ifaces,[p0]:{channelGroup:{id:5,mode:'active' as const}}}}}:d)};assert.ok(!freeCopper(b,'sw-atm').includes(p0));
 const ren={...b,devices:b.devices.map(d=>d.id==='atm-01'?{...d,name:'CASH-1'}:d)};assert.equal(deviceId('bank','ATM-01'),'atm-01');assert.match(ask(ren,'atm-01','payment-srv',443).say,/^Yes\. CASH-1/);
});
test('whatever is changed between the steps, the map stays sound and can be opened',()=>{
 let seed=7;const rnd=(n:number)=>{seed=(seed*1103515245+12345)%2147483648;return Math.floor(seed/65536)%n;};
 for(const p of PLACES)for(let run=0;run<6;run++){let b=startPlace(p.id);const log:string[]=[];
  while(b.place!.stage!=='rules'){const a=advance(b);assert.ok(a);if('error' in a!)break;b=(a as {board:Board}).board;sound(b,`${p.id} ${run} ${log.join(' ')} → ${b.place!.stage}`);
   for(let k=0;k<4&&b.devices.length;k++){const d=b.devices[rnd(b.devices.length)],sws=b.devices.filter(x=>x.kind==='switch'&&freeCopper(b,x.id).length>8);
    switch(rnd(8)){
     case 0:log.push(`-${d.id}`);b={...b,devices:b.devices.filter(x=>x!==d),cables:b.cables.filter(c=>c.a.device!==d.id&&c.b.device!==d.id)};break;
     case 1:log.push(`mv ${d.id}`);b={...b,devices:b.devices.map(x=>x===d?{...x,x:rnd(9000),y:rnd(6000)}:x)};break;
     case 2:log.push(`off ${d.id}`);b={...b,devices:b.devices.map(x=>x===d?{...x,power:false}:x)};break;
     case 3:if(b.cables.length){const c=b.cables[rnd(b.cables.length)];log.push(`cut ${c.id}`);b={...b,cables:b.cables.filter(x=>x!==c)};}break;
     case 4:case 5:if(sws.length){const h=sws[rnd(sws.length)],v=vlansOf(b,h.id),r=bulkAdd(b,{hub:h.id,what:BULK_KINDS[rnd(3)].id,count:1+rnd(14),vlan:v.length?v[rnd(v.length)].id:1});if(!('error' in r)){log.push(`+${r.ids.length}@${h.id}`);b=r.board;}}break;
     case 6:log.push(`vlan ${d.id}`);if(d.net?.svis){const q=Object.keys(d.net.svis)[0];b={...b,devices:b.devices.map(x=>x===d?{...x,net:{...x.net,svis:Object.fromEntries(Object.entries(x.net!.svis!).filter(([y])=>y!==q))}}:x)};}break;
     default:log.push(`ren ${d.id}`);b={...b,devices:b.devices.map(x=>x===d?{...x,name:`N${rnd(9999)}-${run}-${k}`}:x)};}}}
 }
});

test('review 8: with equipment switched off or unplugged, Ask says so, never crashes and never blames a healthy setting',()=>{
 const main=['EDGE-1','EDGE-2','CORE-1','CORE-2','ISP','DC-EDGE','DC-FW','DC-SW'];let no=0;
 for(const p of PLACES){const b=stageBoard(p.id,'rules'),sets=[...main.map(x=>[x]),['EDGE-1','EDGE-2'],['CORE-1','CORE-2'],['EDGE-1','CORE-1'],['DC-EDGE','DC-FW']];
  for(const s of sets){const x=s.reduce(off,b);for(const t of p.tests){const a=ask(x,t.from,t.to,t.port);if(t.expect==='block'){assert.equal(a.yes,false);continue;}if(a.yes)continue;no++;assert.match(a.say,/switched off, and there is no other way/,`${p.id} without ${s}: ${t.question} ${a.say}`);assert.ok(s.some(n=>a.say.includes(n)));assert.equal(a.fault,undefined);assert.ok(a.path.every(i=>at(x,i)!.power));}}
  for(const n of ['ISP','DC-FW','DC-EDGE','EDGE-1']){const i=id(b,n),x={...b,cables:b.cables.filter(c=>c.a.device!==i&&c.b.device!==i)};for(const t of p.tests)assert.doesNotMatch(ask(x,t.from,t.to,t.port).say,/passive/,`${n} unplugged`);}
  const e=[id(b,'EDGE-1'),id(b,'EDGE-2')],x={...b,cables:b.cables.filter(c=>!e.includes(c.a.device)&&!e.includes(c.b.device))},a=ask(x,p.tests[0].from,p.tests[0].to,p.tests[0].port);assert.equal(a.yes,false);assert.doesNotMatch(a.say+(a.fault?.why.beginner??''),/passive/);}
 assert.ok(no>=40,`${no}`);
});
