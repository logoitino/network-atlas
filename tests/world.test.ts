/* World view model: site templates, city layout, importing planner builds as sites on one shared board,
   inter-site reachability through the shared ISP POP, and automatic site inference. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {SITE_KINDS,at,blank,parseBoard,serializeBoard,type Board,type SiteKind} from '../src/board.ts';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {createNetRuntime,hostAddressOf} from '../src/net/engine.ts';
import {deviceRole} from '../src/roles.ts';
import {leaseAll} from '../src/planner/verify.ts';
import {fitView,sitesBounds,toScreen,PANEL} from '../src/world/viewMath.ts';
import {freeSpot,connectSiteToIsp,placementHint,siteTemplate,layoutWorld,rectsOverlap,importAsSiteDetailed,importAsSite,autoAssignSites,devicesIn,assignToSite,deleteSite,siteOf,siteSummary,interSiteCables,zonesOnFloor,addSite,cityPlan,mapBox} from '../src/world/sites.ts';

const ping=(b:Board,from:string,ip:string)=>Boolean(createNetRuntime().ping(b,from,ip,{count:3}).replies?.some(r=>r.type==='echo-reply'));

test('templates: zones are inside the site and do not overlap (per floor)',()=>{
 for(const kind of SITE_KINDS){const s=siteTemplate(kind,{floors:kind==='commercial'?5:undefined});
  assert.ok((s.zones??[]).length>=4,`${kind} has rooms`);
  for(const z of s.zones!)assert.ok(z.x>=0&&z.y>=0&&z.x+z.w<=s.w+0.01&&z.y+z.h<=s.h+0.01&&z.w>0&&z.h>0,`${kind} ${z.name} inside`);
  const floors=Math.max(1,s.floors??1);
  for(let f=1;f<=floors;f++){const zs=zonesOnFloor(s,f);for(let i=0;i<zs.length;i++)for(let j=i+1;j<zs.length;j++)assert.ok(!rectsOverlap(zs[i],zs[j]),`${kind} f${f}: ${zs[i].name} overlaps ${zs[j].name}`);}
  assert.equal(new Set(s.zones!.map(z=>z.id)).size,s.zones!.length,`${kind} zone ids unique`);
 }
 const home=siteTemplate('home');assert.ok(home.zones!.some(z=>z.kind==='closet'));
 const dc=siteTemplate('datacenter');for(const k of ['mmr','row','cage','power','cooling','yard','noc','lobby'])assert.ok(dc.zones!.some(z=>z.kind===k),`dc has ${k}`);
 const com=siteTemplate('commercial',{floors:4});for(let f=2;f<=4;f++)assert.ok(com.zones!.some(z=>z.floor===f&&z.kind==='idf'),`IDF on floor ${f}`);assert.ok(com.zones!.some(z=>z.kind==='mdf'));
 const ent=siteTemplate('enterprise');assert.ok(ent.zones!.some(z=>z.kind==='noc')&&ent.zones!.some(z=>z.kind==='mdf'));
});

test('layoutWorld: 30 mixed sites never overlap',()=>{
 let b:Board=blank();for(let i=0;i<30;i++)b=addSite(b,SITE_KINDS[i%SITE_KINDS.length],{x:0,y:0}).board;
 b=layoutWorld(b);const s=b.sites!;assert.equal(s.length,30);
 for(let i=0;i<s.length;i++)for(let j=i+1;j<s.length;j++)assert.ok(!rectsOverlap(s[i],s[j]),`${s[i].name} overlaps ${s[j].name}`);
 const maxX=(k:SiteKind)=>Math.max(...s.filter(x=>x.kind===k).map(x=>x.x+x.w));
 assert.ok(maxX('home')<maxX('isp')&&maxX('isp')<Math.min(...s.filter(x=>x.kind==='commercial').map(x=>x.x)),'homes → POP → downtown');
 assert.ok(maxX('commercial')<Math.min(...s.filter(x=>x.kind==='datacenter').map(x=>x.x)),'data centers at the edge');
 const plan=cityPlan(b);assert.ok(plan.roads.length>4);
 for(const r of plan.roads)for(const x of s)assert.ok(!rectsOverlap({x:Math.min(r.x1,r.x2)-r.w/2+1,y:Math.min(r.y1,r.y2)-r.w/2+1,w:Math.abs(r.x2-r.x1)+r.w-2,h:Math.abs(r.y2-r.y1)+r.w-2},x),`${r.kind} runs through ${x.name}`);
});

function world(){
 let b:Board=blank();const warn:string[]=[];const ids:Record<string,string>={};
 for(const [tier,kind] of [['home','home'],['home','home'],['small-business','small-business'],['commercial','commercial']] as const){
  const r=importAsSiteDetailed(b,planNetwork(defaultRequest(tier)).board,kind);b=r.board;warn.push(...r.warnings);ids[r.site.name]=r.site.id;}
 return {b,warn,ids};
}

test('importAsSite: unique ids, round trip, separate map regions, per-site pings and inter-site reach via ISP POP + NAT',()=>{
 const {b,ids}=world();
 const all=[...b.devices.map(d=>d.id),...b.racks.map(r=>r.id),...b.cables.map(c=>c.id)];assert.equal(new Set(all).size,all.length,'ids unique');
 const p=parseBoard(serializeBoard(b));assert.equal(p.devices.length,b.devices.length);assert.equal(p.cables.length,b.cables.length);assert.equal(p.sites!.length,b.sites!.length);
 assert.ok(b.sites!.some(s=>s.kind==='isp'),'ISP POP site created');
 assert.equal(b.devices.filter(d=>Object.values(d.net?.loopbacks??{}).some(l=>l.ip==='8.8.8.8')).length,1,'one internet');
 for(const s of b.sites!)for(const d of devicesIn(b,s.id))assert.equal(siteOf(b,d.id)?.id,s.id);
 const boxes=Object.values(ids).map(id=>mapBox(devicesIn(b,id)));
 for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++)assert.ok(!rectsOverlap(boxes[i],boxes[j]),'2D map regions overlap');
 assert.ok(interSiteCables(b).length>=4,'every site has a WAN link to the POP');
 const hosts=b.devices.filter(d=>d.net?.host?.mode==='dhcp').map(d=>d.id);
 const l=leaseAll(b,hosts);assert.deepEqual(l.failed,[],'all hosts lease');const lb=l.board;
 for(const [name,sid] of Object.entries(ids)){
  const pcs=devicesIn(lb,sid).filter(d=>d.kind==='workstation'&&hostAddressOf(d).ip);assert.ok(pcs.length>=1,`${name} has PCs`);
  const gw=hostAddressOf(pcs[0]).gateway!;assert.ok(ping(lb,pcs[0].id,gw),`${name}: PC → gateway ${gw}`);
  const peer=pcs.slice(1).find(x=>hostAddressOf(x).gateway===gw);if(peer)assert.ok(ping(lb,pcs[0].id,hostAddressOf(peer).ip!),`${name}: PC → PC on the same LAN`);
  assert.ok(ping(lb,pcs[0].id,'8.8.8.8'),`${name}: PC → internet via shared POP`);
 }
 const smb=ids['Small business 1'],home=ids['Home 1'];
 const fwWan=devicesIn(lb,smb).flatMap(d=>Object.values(d.net?.ifaces??{}).filter(f=>f.nat==='outside').map(f=>f.ip!))[0];
 assert.match(fwWan,/^100\.64\.\d+\.2$/);
 const hpc=devicesIn(lb,home).find(d=>d.kind==='workstation'&&hostAddressOf(d).ip)!;
 assert.ok(ping(lb,hpc.id,fwWan),'home → SMB public address across the ISP');
 const spc=devicesIn(lb,smb).find(d=>d.kind==='workstation'&&hostAddressOf(d).ip)!;
 assert.equal(ping(lb,hpc.id,hostAddressOf(spc).ip!),false,'RFC1918 LAN behind NAT is not routable from another site');
 const sum=siteSummary(lb,lb.sites!.find(s=>s.id===smb)!);assert.ok(sum.devices>5&&sum.subnets.length>=1&&sum.wanLinks===1&&sum.vlans.length>=1,JSON.stringify(sum));
});

test('importAsSite (keep WAN), assign/delete stay pure',()=>{
 const one=importAsSite(blank(),planNetwork(defaultRequest('home')).board,'home',{wan:'keep'});
 assert.equal(one.sites!.length,1);assert.ok(one.devices.every(d=>d.site===one.sites![0].id&&d.zone));
 const sid=one.sites![0].id,z=one.sites![0].zones!.find(x=>x.kind==='office')!.id,d0=one.devices[0].id;
 const moved=assignToSite(one,[d0],sid,z);assert.equal(moved.devices[0].zone,z);
 const del=deleteSite(moved,sid);assert.equal(del.sites!.length,0);assert.equal(del.devices.length,one.devices.length);assert.ok(del.devices.every(d=>!d.site&&!d.zone));
 assert.equal(one.sites!.length,1,'input untouched');
});

test('autoAssignSites groups devices split by ISP/WAN nodes',()=>{
 const {b}=world();
 const stripped:Board={...b,sites:[],devices:b.devices.map(({site:_s,zone:_z,...d})=>d),racks:b.racks.map(({site:_s,zone:_z,...r})=>r)};
 const a=autoAssignSites(stripped);
 const got=new Map(a.devices.map(d=>[d.id,d.site]));const pairs=new Map<string,Set<string>>();
 for(const d of b.devices){if(deviceRole(d,b)==='internet')continue;const g=got.get(d.id);assert.ok(g,`${d.name} assigned`);(pairs.get(d.site!)??pairs.set(d.site!,new Set()).get(d.site!)!).add(g!);}
 for(const [s,set] of pairs){const kind=b.sites!.find(x=>x.id===s)!.kind;assert.equal(set.size,1,`${kind} ${s} maps to one inferred site`);}
 const kinds=a.sites!.map(s=>s.kind);assert.ok(kinds.includes('isp'));assert.equal(kinds.filter(k=>k==='home').length,2,`homes inferred: ${kinds}`);
 assert.ok(a.devices.filter(d=>d.site).every(d=>d.zone),'zoned');
 parseBoard(serializeBoard(a));
});

const publicIp=(b:Board,siteId:string)=>devicesIn(b,siteId).flatMap(d=>[...Object.values(d.net?.ifaces??{}).filter(f=>f.nat==='outside').map(f=>f.ip!),...Object.values(d.net?.loopbacks??{}).filter(l=>/^100\.64\./.test(l.ip)).map(l=>l.ip)])[0];
test('every site public WAN address is reachable from every other site (POP routes each /24), incl. aggregation + DC edge',()=>{
 let b:Board=blank();const ids:string[]=[];
 for(const [tier,kind] of [['home','home'],['small-business','small-business'],['enterprise','enterprise'],['data-center','datacenter']] as const){const r=importAsSiteDetailed(b,planNetwork(defaultRequest(tier)).board,kind);b=r.board;ids.push(r.site.id);}
 assert.ok(b.devices.some(d=>d.name.startsWith('ISP POP aggregation')),'copper handoff went through an aggregation switch');
 const dc=ids[3];assert.ok(devicesIn(b,dc).some(d=>/edge router|EDGE-RTR|border/i.test(d.name)),'DC has an internet edge (its own or one added on import)');assert.equal(siteSummary(b,b.sites!.find(s=>s.id===dc)!).wanLinks,1,'DC has a WAN uplink');
 b=leaseAll(b,b.devices.filter(d=>d.net?.host?.mode==='dhcp').map(d=>d.id)).board;
 const pub=Object.fromEntries(ids.map(id=>[id,publicIp(b,id)]));for(const [id,ip] of Object.entries(pub))assert.ok(ip,`${id} has a public address`);
 const pop=b.devices.find(d=>d.name==='ISP POP core')!;
 for(const id of ids)assert.ok(ping(b,pop.id,pub[id]),`internet → ${id} ${pub[id]}`);
 for(const a of ids.slice(0,3)){const pc=devicesIn(b,a).find(d=>d.kind==='workstation'&&/PC/.test(d.name)&&hostAddressOf(d).ip)!;
  for(const z of ids)if(z!==a)assert.ok(ping(b,pc.id,pub[z]),`${pc.name} (${a}) → ${z} public ${pub[z]}`);}
 assert.equal(connectSiteToIsp(b,dc).board,b,'connect is a no-op when already linked');
});

test('adding a site to an unsited network adopts it as a site (every device gets Device.site)',()=>{
 const sb=planNetwork(defaultRequest('small-business')).board;
 const r=importAsSiteDetailed(sb,planNetwork(defaultRequest('home')).board,'home');const b=r.board;
 assert.ok(b.devices.every(d=>d.site&&b.sites!.some(s=>s.id===d.site)),'all devices sited');
 const smb=b.sites!.find(s=>s.kind==='small-business');assert.ok(smb,`adopted kinds: ${b.sites!.map(s=>s.kind)}`);
 assert.ok(siteSummary(b,smb!).devices>=sb.devices.length-1,`SB card counts ${siteSummary(b,smb!).devices}`);
 for(const d of sb.devices)assert.ok(b.devices.some(x=>x.id===d.id),'ids kept');
 assert.equal(b.devices.filter(d=>Object.values(d.net?.loopbacks??{}).some(l=>l.ip==='8.8.8.8')).length,1,'one internet');
 const lb=leaseAll(b,b.devices.filter(d=>d.net?.host?.mode==='dhcp').map(d=>d.id)).board;
 const home=r.site.id,hpc=devicesIn(lb,home).find(d=>d.kind==='workstation'&&hostAddressOf(d).ip)!;
 assert.ok(ping(lb,hpc.id,publicIp(lb,smb!.id)),'home → adopted SB public address');
 parseBoard(serializeBoard(b));
});

test('placement follows planner names: B2-* in building B, ACC/PC numbers spread floors',()=>{
 const b=importAsSite(blank(),planNetwork(defaultRequest('enterprise')).board,'enterprise');const s=b.sites![0];
 const zoneOf=(n:string)=>s.zones!.find(z=>z.id===b.devices.find(d=>d.name.endsWith(n))!.zone)!;
 assert.match(zoneOf(' B2-AP-1').name,/^Bldg B/);assert.match(zoneOf(' B3-PC-2').name,/^Bldg C/);assert.match(zoneOf(' B1-PC-1').name,/^Bldg A/);
 assert.notEqual(zoneOf(' B1-PC-1').floor,zoneOf(' B1-PC-2').floor,'floors spread');
 const used=new Set(b.devices.filter(d=>d.site===s.id).map(d=>d.zone).filter(Boolean).map(z=>s.zones!.find(x=>x.id===z)!.name.split(' · ')[0]));for(const g of ['Bldg A','Bldg B','Bldg C'])assert.ok(used.has(g),`${g} used`);
 assert.deepEqual(placementHint(s,'EH1 B2-AP-1').building,1);
 assert.ok(!s.zones!.some(z=>/\d$/.test(z.name)&&/IDF|Open office|Offices|Conference/.test(z.name)),'room names carry no floor numbers');
});

test('e2e world (2 homes + SB + commercial + enterprise + DC): internet, public names, public WAN across sites, private LANs stay private',()=>{
 let b:Board=blank();const ids:string[]=[];
 for(const [tier,kind] of [['home','home'],['home','home'],['small-business','small-business'],['commercial','commercial'],['enterprise','enterprise'],['data-center','datacenter']] as const){const r=importAsSiteDetailed(b,planNetwork(defaultRequest(tier)).board,kind);b=r.board;ids.push(r.site.id);}
 assert.ok(b.devices.every(d=>d.site),'every device has Device.site');
 for(const id of ids)assert.equal(siteSummary(b,b.sites!.find(s=>s.id===id)!).wanLinks>=1,true,`${id} has a WAN link`);
 b=leaseAll(b,b.devices.filter(d=>d.net?.host?.mode==='dhcp').map(d=>d.id)).board;parseBoard(serializeBoard(b));
 const rt=createNetRuntime(),pub=Object.fromEntries(ids.map(id=>[id,publicIp(b,id)]));
 const pcOf=(id:string)=>devicesIn(b,id).find(d=>d.kind==='workstation'&&/PC/.test(d.name)&&hostAddressOf(d).ip);
 for(const a of ids){const pc=pcOf(a);if(!pc){assert.match(a,/^dc-/,`${a} has a PC`);continue;}
  assert.ok(ping(b,pc.id,'8.8.8.8'),`${a}: PC → 8.8.8.8`);
  rt.ping(b,pc.id,'8.8.8.8',{count:2}); // warm ARP along the multi-hop ISP path (the engine's DNS forwarder retries one ARP miss only)
  const dns=rt.request(b,pc.id,{app:'dns',target:'www.example.com'});assert.equal(dns.app.ok,true,`${a}: resolve a public name: ${dns.app.summary}`);
  for(const z of ids){if(z===a)continue;assert.ok(ping(b,pc.id,pub[z]),`${a} → ${z} public ${pub[z]}`);
   const priv=pcOf(z);if(priv&&!hostAddressOf(priv).ip!.startsWith(hostAddressOf(pc).ip!.split('.').slice(0,3).join('.')))assert.equal(ping(b,pc.id,hostAddressOf(priv).ip!),false,`${a} must not reach ${z} private ${hostAddressOf(priv).ip}`);}
 }
});

test('addSite / freeSpot never overlap (40 sites, with and without a preferred spot)',()=>{
 let b:Board=blank();
 for(let i=0;i<40;i++){const kind=SITE_KINDS[(i*5)%SITE_KINDS.length],size=siteTemplate(kind);const near=i%2?{x:(i%7)*300,y:(i%5)*200}:undefined;const p=freeSpot(b,size.w,size.h,near);b=addSite(b,kind,{x:p.x,y:p.y}).board;}
 b=addSite(b,'home').board;const s=b.sites!;
 for(let i=0;i<s.length;i++)for(let j=i+1;j<s.length;j++)assert.ok(!rectsOverlap(s[i],s[j]),`${s[i].name} overlaps ${s[j].name}`);
});

test('fitView keeps every site (and its label band) inside the viewport, with and without the docked panel',()=>{
 for(const n of [6,20,31]){let b:Board=blank();for(let i=0;i<n;i++)b=addSite(b,SITE_KINDS[i%SITE_KINDS.length],{x:0,y:0}).board;b=layoutWorld(b);
  for(const size of [{w:1440,h:850},{w:1024,h:640},{w:800,h:900}])for(const inset of [0,PANEL]){
   const v=fitView(sitesBounds(b.sites!)!,size,inset);
   for(const s of b.sites!){const a=toScreen(v,size,s.x,s.y),z=toScreen(v,size,s.x+s.w,s.y+s.h);
    assert.ok(a.x>=0&&a.y-30>=0&&z.x<=size.w-inset+0.5&&z.y<=size.h+0.5,`${n} sites ${size.w}x${size.h} inset ${inset}: ${s.name} at ${a.x|0},${a.y|0}–${z.x|0},${z.y|0}`);}
  }}
});

test('deleteSite returns a new board object (history/undo sees the change)',()=>{
 const b=addSite(blank(),'home').board,d=deleteSite(b,b.sites![0].id);assert.notEqual(d,b);assert.notEqual(d.sites,b.sites);assert.equal(b.sites!.length,1);
});

/* ---------------- physical infrastructure (src/world/infra.ts) ---------------- */
import {siteInfra,heatmap,rssiAt,channelPlan,wallsOf,WALL_DB,FLOOR_DB} from '../src/world/infra.ts';
test('Wi-Fi model: walls by material and floors attenuate; 2.4 GHz reaches further than 5/6 GHz',()=>{
 const ap={x:0,y:0,floor:1},p={x:100,y:0,floor:1};
 const free=rssiAt(ap,p,'5',[]),dry=rssiAt(ap,p,'5',[{x1:50,y1:-10,x2:50,y2:10,floor:1,material:'drywall'}]),con=rssiAt(ap,p,'5',[{x1:50,y1:-10,x2:50,y2:10,floor:1,material:'concrete'}]);
 assert.equal(Math.round(free-dry),WALL_DB.drywall);assert.equal(Math.round(free-con),WALL_DB.concrete);
 assert.ok(rssiAt(ap,{...p,floor:2},'5',[])<free-FLOOR_DB+1,'a floor costs ≥ 15 dB');
 assert.ok(rssiAt(ap,p,'2.4',[])>rssiAt(ap,p,'5',[])&&rssiAt(ap,p,'5',[])>rssiAt(ap,p,'6',[]));
 const plan=channelPlan([{id:'a',x:0,y:0,floor:1},{id:'b',x:120,y:0,floor:1},{id:'c',x:240,y:0,floor:1},{id:'d',x:360,y:0,floor:1}]);
 for(const id of 'abcd')assert.ok([1,6,11].includes(plan[id]['2.4']),'2.4 GHz only 1/6/11');
 assert.notEqual(plan.a['2.4'],plan.b['2.4']);assert.notEqual(plan.b['2.4'],plan.c['2.4']);assert.notEqual(plan.a['5'],plan.b['5']);
});
test('home infrastructure: demarc on the outside wall, SME + UPS in the closet, plates per room, clients, mesh; a concrete wall lowers coverage',()=>{
 const b=importAsSite(blank(),planNetwork(defaultRequest('home')).board,'home'),s=b.sites!.find(x=>x.kind==='home')!;
 const inf=siteInfra(b,s);const kinds=new Set(inf.fixtures.map(f=>f.kind));
 for(const k of ['demarc','drop-entry','sme','ups','wall-plate','outlet','phone-jack'])assert.ok(kinds.has(k as never),`home has ${k}`);
 assert.ok(inf.demarc&&['fibre','coax','dsl'].includes(inf.demarc.kind));
 const closet=s.zones!.find(z=>z.kind==='closet')!;assert.equal(inf.fixtures.find(f=>f.kind==='sme')!.zone,closet.id);
 for(const z of s.zones!.filter(z=>z.kind==='room'||z.kind==='office'))assert.ok(inf.fixtures.some(f=>f.kind==='wall-plate'&&f.zone===z.id),`${z.name} has a wall plate`);
 assert.ok(inf.clients.length>=4,'TV, console, IoT, printer…');assert.ok(inf.runs.some(r=>r.kind==='drop'));
 const h0=heatmap(s,inf.aps,'5',1,inf.walls);assert.ok(h0.coveragePct>50);
 const ap=inf.aps[0],wall={x1:s.x,y1:ap.y+20,x2:s.x+s.w,y2:ap.y+20,floor:1,material:'concrete' as const,added:true};
 const inf2=siteInfra(b,s,{walls:[wall]});assert.ok(heatmap(s,inf2.aps,'5',1,inf2.walls).coveragePct<=h0.coveragePct,'what-if wall never improves coverage');
 const moved=siteInfra(b,s,{moveAp:{[ap.id]:{x:s.x+s.w-5,y:s.y+5}}});assert.equal(moved.aps.find(a=>a.id===ap.id)!.x,s.x+s.w-5,'what-if AP move');
 assert.equal(wallsOf(s).some(w=>w.exterior&&w.material==='brick'),true,'home exterior is brick');
});
test('commercial infrastructure: entrance facility with diverse carriers, riser per floor, horizontal runs ≤ 90 m flagged, APs + channels, IDF PoE/UPS/cooling',()=>{
 const b=importAsSite(blank(),planNetwork(defaultRequest('commercial')).board,'commercial'),s=b.sites!.find(x=>x.kind==='commercial')!;
 const inf=siteInfra(b,s);
 assert.ok(inf.demarc?.diverse&&inf.demarc.entries.length===2,'two diverse carrier entries');
 const floors=s.floors??1;assert.equal(inf.runs.filter(r=>r.kind==='riser').length,floors-1,'riser between consecutive floors');
 const h=inf.runs.filter(r=>r.kind==='horizontal');assert.ok(h.length>=floors*4);for(const r of h)assert.equal(r.ok,r.m<=90,'90 m rule');
 for(let f=2;f<=floors;f++)assert.ok(inf.fixtures.some(x=>x.kind==='wall-plate'&&x.floor===f),`work-area outlets on floor ${f}`);
 for(const k of ['camera','badge-reader','printer','entrance','patch-panel','ups','cooling'])assert.ok(inf.fixtures.some(f=>f.kind===k),`has ${k}`);
 assert.ok(inf.aps.length>=8);for(const a of inf.aps)assert.ok([1,6,11].includes(a.ch['2.4'])&&[36,40,44,48,149,153,157,161].includes(a.ch['5']));
 const mdf=inf.idfs.find(i=>s.zones!.find(z=>z.id===i.zone)?.kind==='mdf')!;assert.ok(mdf.budgetW>0&&mdf.poeW>0&&mdf.runtimeMin>0&&mdf.heatBtuH>0,JSON.stringify(mdf));
 for(let f=1;f<=floors;f++)assert.ok(heatmap(s,inf.aps,'5',f,inf.walls).coveragePct>=80,`floor ${f} 5 GHz coverage (planned APs fill gaps)`);
 // a long building flags > 90 m runs
 const long={...s,w:s.w*4,zones:s.zones!.map(z=>({...z,x:z.x*4,w:z.w*4}))};const inf3=siteInfra({...b,sites:[long]},long);
 assert.ok(inf3.runs.some(r=>r.kind==='horizontal'&&!r.ok)&&inf3.warnings.some(w=>/90 m/.test(w)),'over-length runs are flagged');
});
import {siteWarnings} from '../src/world/infra.ts';
import {cableLength} from '../src/path/lengths.ts';
test('infra horizontal runs for real cables use the shared cable-length model; siteWarnings reports WAN + plant findings',()=>{
 const b=importAsSite(blank(),planNetwork(defaultRequest('commercial')).board,'commercial'),s=b.sites!.find(x=>x.kind==='commercial')!;
 const inf=siteInfra(b,s),real=inf.runs.filter(r=>r.cable);assert.ok(real.length>=8,'endpoint cables become runs');
 for(const r of real){const c=b.cables.find(x=>x.id===r.cable)!;assert.equal(r.m,Math.round(cableLength(b,c).premisesM*10)/10,'same length as src/path/lengths.ts');assert.equal(r.ok,r.m<=90);}
 assert.deepEqual(siteWarnings(b,'nope'),[]);
 const lonely=addSite(b,'home').board,home=lonely.sites!.find(x=>x.kind==='home')!;
 const withDev={...lonely,devices:[...lonely.devices,{...b.devices[0],id:'lonely-pc',name:'Lonely PC',site:home.id}]};
 assert.ok(siteWarnings(withDev,home.id).some(w=>/No WAN uplink/.test(w)),'a site with devices but no WAN is reported');
 const long={...s,w:s.w*4,zones:s.zones!.map(z=>({...z,x:z.x*4,w:z.w*4}))};
 assert.ok(siteWarnings({...b,sites:[long]},s.id).some(w=>/90 m/.test(w)),'over-length runs reach the health detail');
});
test('planner designs never report > 90 m generated runs; enterprise branches become their own branch sites',()=>{
 for(const [t,k] of [['commercial','commercial'],['enterprise','enterprise'],['small-business','small-business']] as const){
  const b=importAsSite(blank(),planNetwork(defaultRequest(t)).board,k),s=b.sites!.find(x=>x.kind===k)!,inf=siteInfra(b,s);
  for(const r of inf.runs.filter(r=>r.kind==='horizontal'&&!r.cable))assert.ok(r.ok&&r.m<=90,`${k}: generated run ${r.m} m`);
  for(const r of inf.runs.filter(r=>r.cable)){const c=b.cables.find(x=>x.id===r.cable)!;assert.equal(r.ok,cableLength(b,c).premisesM<=90,'real cables agree with the Lengths table');}
  if(k==='enterprise'){assert.ok(!devicesIn(b,s.id).some(d=>/\bBR\d+-/.test(d.name)),'no branch gear inside HQ');
   const br=b.sites!.filter(x=>x.kind==='branch');assert.equal(br.length,2,'two branch sites');for(const x of br){const ds=devicesIn(b,x.id);assert.ok(ds.length>=3&&ds.every(d=>/\bBR\d+-/.test(d.name)&&d.zone),`${x.name} holds its own gear`);}
   assert.ok(interSiteCables(b).some(c=>br.some(x=>x.id===c.from||x.id===c.to)),'branches link over the WAN');}
 }
});
test('re-homing rewrites every next hop / NAT / BGP that referenced the replaced ISP, for any ISP numbering and several circuits',()=>{
 const p=planNetwork(defaultRequest('enterprise')).board;
 // same build but with the ISP circuits numbered from 198.51.100.0/24 (not the documentation /24 the importer used to assume)
 const alt=JSON.parse(JSON.stringify(p).replace(/\b203\.0\.113\./g,'198.51.100.')) as Board;
 for(const src of [p,alt]){const r=importAsSiteDetailed(blank(),src,'enterprise'),b=r.board;
  const json=JSON.stringify(b.devices.filter(d=>d.site===r.site.id).map(d=>d.net));assert.ok(!/\b(203\.0\.113|198\.51\.100)\./.test(json),'no reference to the replaced ISP remains');
  const isp=new Set(b.devices.filter(d=>d.site===r.site.id&&/ISP handoff/.test(d.name)).map(d=>d.id));assert.ok(isp.size>=1);
  const ifIps=(id:string)=>Object.values(at(b,id)?.net?.ifaces??{}).filter(f=>f.ip&&f.mask);
  const sameNet=(a:string,c:string,m:string)=>{const n=(x:string)=>x.split('.').reduce((s,o)=>s*256+Number(o),0)>>>0;return ((n(a)&n(m))>>>0)===((n(c)&n(m))>>>0);};
  const fws=b.devices.filter(d=>d.site===r.site.id&&Object.values(d.net?.ifaces??{}).some(f=>f.nat==='outside'));assert.ok(fws.length>=2,'two edge firewalls / circuits');
  for(const fw of fws){const def=fw.net!.routes!.find(x=>x.prefix==='0.0.0.0')!;assert.ok(ifIps(fw.id).some(f=>sameNet(f.ip!,def.nextHop,f.mask!)),`${fw.name} default next hop ${def.nextHop} is on a connected subnet`);
   const owner=b.devices.find(d=>Object.values(d.net?.ifaces??{}).some(f=>f.ip===def.nextHop));assert.ok(owner&&isp.has(owner.id),`${fw.name} next hop belongs to the new ISP handoff`);}
  const lb=leaseAll(b,b.devices.filter(d=>d.net?.host?.mode==='dhcp').map(d=>d.id)).board;
  const pc=devicesIn(lb,r.site.id).find(d=>d.kind==='workstation'&&/PC/.test(d.name)&&hostAddressOf(d).ip)!;assert.ok(ping(lb,pc.id,'8.8.8.8'),'internet through the re-homed circuits');
 }
});
test('city plan: empty world is open terrain (no placeholder park/river/road); hand-placed sites never get a road through them',()=>{
 const e=cityPlan(blank());assert.equal(e.roads.length,0);assert.equal(e.blocks.length,0);
 let b=addSite(blank(),'home',{x:0,y:0}).board;b=addSite(b,'commercial',{x:-170,y:290}).board;
 const p=cityPlan(b);for(const r of p.roads)for(const s of b.sites!)assert.ok(!rectsOverlap({x:Math.min(r.x1,r.x2)-r.w/2+1,y:Math.min(r.y1,r.y2)-r.w/2+1,w:Math.abs(r.x2-r.x1)+r.w-2,h:Math.abs(r.y2-r.y1)+r.w-2},s),'road through a hand-placed site');
 assert.equal(p.blocks.length,0,'no decorative park/river for a two-site world');
 const laid=cityPlan(layoutWorld(b));assert.ok(laid.roads.length>0,'tidy city lays streets');
});
