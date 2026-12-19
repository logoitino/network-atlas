import test from 'node:test';
import assert from 'node:assert/strict';
import {bom,ipPlan,interfaceTable,cablingSchedule,deviceConfigs,rackElevationsSVG,topologySVG,designReport,designPack,csv,zip,unzip,crc32,vlanTable,oversubscription} from '../src/export/index.ts';
import {metaPodPreset,campusPreset} from '../src/presets.ts';
import {planNetwork,defaultRequest} from '../src/planner/index.ts';
import {parseBoard,serializeBoard,type Board} from '../src/board.ts';

const pod=()=>metaPodPreset(),campus=()=>campusPreset();
const dec=new TextDecoder('utf-8',{ignoreBOM:true});
/** Balanced-tag check for SVG/XML (no DOMParser in node): every open tag closes in order; self-closing allowed. */
function balanced(xml:string):boolean{
 const stack:string[]=[];const re=/<(\/?)([A-Za-z][\w:-]*)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>/g;let m:RegExpExecArray|null,last=0;
 const body=xml.replace(/<\?xml[^>]*\?>/,'');
 while((m=re.exec(body))){
  if(/[<>]/.test(body.slice(last,m.index)))return false;last=re.lastIndex;
  if(m[4])continue;if(m[1]){if(stack.pop()!==m[2])return false;}else stack.push(m[2]);
 }
 return stack.length===0&&!/[<>]/.test(body.slice(last));
}

test('crc32 and zip: valid STORE archive that round-trips',()=>{
 assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);
 const files=[{name:'README.txt',data:'hello, world\r\n'},{name:'configs/rsw001 ü.txt',data:'x'.repeat(1000)},{name:'bin.dat',data:new Uint8Array([0,1,2,255])},{name:'empty.txt',data:''}];
 const z=zip(files),v=new DataView(z.buffer);
 assert.equal(v.getUint32(0,true),0x04034b50,'local header first');
 assert.equal(v.getUint32(z.length-22,true),0x06054b50,'end of central directory last');
 assert.equal(v.getUint16(z.length-22+10,true),files.length);
 const back=unzip(z);
 assert.deepEqual(back.map(f=>f.name),files.map(f=>f.name));
 back.forEach((f,i)=>assert.deepEqual([...f.data],[...(typeof files[i].data==='string'?new TextEncoder().encode(files[i].data as string):files[i].data as Uint8Array)]));
 const bad=z.slice();bad[30+'README.txt'.length]^=0xff;assert.throws(()=>unzip(bad),/CRC/);
 assert.deepEqual(zip(files),z,'deterministic bytes');
});

test('csv: RFC 4180 escaping, CRLF, nested keys and arrays',()=>{
 const out=csv([{a:'plain',b:'has,comma',c:'say "hi"',d:{e:'line1\nline2'},f:[1,2],g:' lead'},{a:undefined,b:null,c:0,d:{},f:[],g:true}],['a','b','c',{key:'d.e',label:'nested'},'f','g']);
 assert.equal(out,'\uFEFFa,b,c,nested,f,g\r\nplain,"has,comma","say ""hi""","line1\nline2",1; 2," lead"\r\n,,0,,,true\r\n');
});

test('BOM: Meta pod counts chassis, optics both ends, cables and rack power',()=>{
 const B=bom(pod()),q=(cat:string,re:RegExp)=>B.rows.filter(r=>r.category===cat&&re.test(r.model)).reduce((s,r)=>s+r.qty,0);
 assert.equal(q('Chassis',/Minipack2/),4);assert.equal(q('Chassis',/Wedge 400/),1);assert.equal(q('Chassis',/Wedge 100S/),1);assert.equal(q('Chassis',/Yosemite/),6);
 assert.equal(q('Optics',/CWDM4/),8);assert.equal(q('Optics',/200G-FR4/),8);
 assert.equal(B.rows.find(r=>r.category==='Cables'&&r.model==='os2-lc-lc')?.qty,8);assert.equal(B.rows.find(r=>r.category==='Cables'&&r.model==='qsfp28-dac')?.qty,6);
 assert.equal(q('Modules',/PIM-16Q2/),32,'8 PIMs per Minipack2');assert.equal(q('Power supplies',/2000 W/),16);
 assert.equal(q('Racks & power',/^ORv3 power shelf$/),2);assert.equal(q('Racks & power',/^ORv3 BBU shelf$/),2);assert.equal(B.rows.find(r=>r.model==='ORv3-44OU')?.qty,2);
 assert.equal(B.totals.devices,16);assert.ok(B.totals.ru>=40&&B.totals.powerTypW>0&&B.totals.heatBtu>B.totals.powerTypW*3);
 assert.ok(B.rows.every(r=>r.unitPrice===undefined&&r.total===undefined),'no invented prices');assert.equal(B.totals.cost,undefined);
 assert.match(B.rows.find(r=>r.category==='Cables'&&r.model==='os2-lc-lc')!.notes!,/Total \d+(\.\d)? m/);
});

test('BOM: campus counts and user-entered prices only',()=>{
 const b={...campus(),project:{company:'Acme',currency:'USD',prices:{'c9300-48p':5200.5,'om4-lc-lc':12}}};
 const B=bom(b),row=(re:RegExp)=>B.rows.find(r=>re.test(r.model)||re.test(r.item));
 assert.equal(row(/^C9500-48Y4C$/)?.qty,1);assert.equal(row(/^C9300-48P$/)?.qty,2);assert.equal(row(/^CW9166I$/)?.qty,1);assert.equal(row(/^CP-8841-K9$/)?.qty,1);
 assert.equal(B.rows.find(r=>r.model==='SFP-10G-SR')?.qty,2);assert.equal(B.rows.find(r=>r.model==='SFP-25G-SR-S')?.qty,2,'both ends counted, by cage type');
 assert.equal(B.rows.find(r=>r.model==='C9300-NM-8X')?.qty,2,'installed network modules');assert.equal(B.rows.find(r=>r.category==='Power supplies'&&/C9300-48P/.test(r.item))?.qty,4);
 const sw=B.rows.find(r=>r.model==='C9300-48P')!;assert.equal(sw.wTotal,sw.wEach!*sw.qty);assert.equal(B.totals.powerTypW,B.rows.reduce((s,r)=>s+(r.wTotal??0),0));
 assert.ok(!B.rows.some(r=>/licen/i.test(r.item+(r.notes??''))),'no invented licence lines');
 assert.equal(row(/^C9300-48P$/)?.unitPrice,5200.5);assert.equal(row(/^C9300-48P$/)?.total,10401);assert.equal(B.rows.find(r=>r.model==='om4-lc-lc')?.total,24);
 assert.equal(row(/^C9500-48Y4C$/)?.unitPrice,undefined);assert.equal(B.totals.cost,10425);assert.equal(B.totals.currency,'USD');assert.ok(B.totals.unpriced>0);
});

test('IP plan, interface table and VLANs',()=>{
 const b=campus(),plan=ipPlan(b),v10=plan.find(r=>r.vlan===10)!;
 assert.equal(v10.subnet,'10.10.10.0/24');assert.equal(v10.gateway,'10.10.10.1');assert.equal(v10.hosts,254);assert.ok(v10.used.includes('pc-1f-01:10.10.10.11'));assert.equal(v10.free,254-v10.used.length);
 assert.ok(interfaceTable(b).some(r=>r.device==='core-1'&&r.interface==='Vlan20'&&r.cidr==='10.10.20.1/24'));
 assert.deepEqual(vlanTable(b).map(v=>v.id),[10,20,30]);
 const p=planNetwork(defaultRequest('small-business')).board,pp=ipPlan(p);
 assert.ok(pp.some(r=>r.dhcp&&/–/.test(r.dhcp)&&r.vlan===10),'DHCP range shown for pooled VLANs');
 assert.ok(ipPlan(pod()).some(r=>r.subnet.endsWith('/31')&&r.hosts===2&&r.free===0));
});

test('cabling schedule: stable IDs, real port names, labels and status',()=>{
 const b=pod(),s=cablingSchedule(b);
 assert.equal(s.length,b.cables.length);assert.equal(s[0].id,'C-0001');assert.equal(new Set(s.map(r=>r.id)).size,s.length);
 assert.ok(s.every(r=>r.status==='up'&&r.length_m>0&&r.type!==r.typeKey&&r.label===`${r.id} ${r.from.device} ${r.from.port} ⇄ ${r.to.device} ${r.to.port}`));
 assert.ok(s.some(r=>/^fsw/.test(r.from.device)&&/^Ethernet\d+$/.test(r.from.port)&&r.from.rack&&r.from.unit),'real names + rack position');
 // same design with shuffled order and fresh cable ids → identical schedule
 const shuffled:Board={...b,devices:[...b.devices].reverse(),cables:[...b.cables].reverse().map((c,i)=>({...c,id:`x${i}`}))};
 const strip=(rows:typeof s)=>rows.map(({cable,...r})=>{void cable;return r;});
 assert.deepEqual(strip(cablingSchedule(shuffled)),strip(s));
 const dac=s.find(r=>r.typeKey==='qsfp28-dac')!;assert.equal(dac.type,'QSFP28 100G passive DAC');assert.ok(dac.length_m<=3,'in-rack DAC is a short patch');
 const fab=s.find(r=>r.typeKey==='os2-lc-lc')!;assert.ok(fab.length_m>=3,'rack-to-rack run');
});

test('device configs: IOS, NX-OS (no clock), Junos, SONiC and hosts',()=>{
 const c=deviceConfigs(campus());assert.ok(c.find(x=>x.device==='core-1')!.text.includes('hostname core-1'));assert.ok(c.some(x=>x.flavor==='host'));
 const f=deviceConfigs(pod()).find(x=>x.flavor==='sonic')!;assert.doesNotThrow(()=>JSON.parse(f.text));assert.match(f.filename,/\.txt$/);
 const nx=deviceConfigs(planNetwork({...defaultRequest('data-center'),vendor:'cisco',racks:2}).board).find(x=>x.flavor==='nxos')!;assert.ok(nx&&!/last done at/.test(nx.text));
 const jn=deviceConfigs(planNetwork({...defaultRequest('commercial'),vendor:'juniper'}).board).find(x=>x.flavor==='junos')!;assert.match(jn.text,/^set system host-name /m);
 assert.equal(new Set(c.map(x=>x.filename)).size,c.length);
});

test('topology: port labels at link ends, subnet/VLAN on links, tight viewBox',()=>{
 const t=topologySVG(campus());
 assert.match(t,/>Gi1\/0\/1</,'port label');assert.match(t,/>trunk 10,20,30</);assert.match(t,/>VLAN 10</);
 const p=topologySVG(pod());assert.match(p,/>10\.200\.0\.\d+\/31</,'routed link subnet');
 const vb=t.match(/viewBox="(-?[\d.]+) (-?[\d.]+) ([\d.]+) ([\d.]+)"/)!;assert.ok(Number(vb[3])<1500&&Number(vb[4])<900,`compact ${vb[3]}×${vb[4]}`);
});

test('SVG drawings are well formed and labelled',()=>{
 for(const b of [pod(),campus(),planNetwork(defaultRequest('enterprise')).board,{version:1,devices:[],racks:[],cables:[]} as Board]){
  const t=topologySVG(b),r=rackElevationsSVG(b);
  assert.ok(balanced(t),'topology balanced');assert.ok(balanced(r),'racks balanced');
  assert.match(t,/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg"/);assert.match(r,/^<svg xmlns=/);
 }
 const r=rackElevationsSVG(pod());assert.match(r,/Front/);assert.match(r,/Rear/);assert.match(r,/Power \d+ W of/);assert.match(r,/>42</);
 const t=topologySVG({...campus(),project:{company:'Acme & Co',site:'HQ <1>',revision:'B'}});assert.match(t,/Acme &amp; Co — HQ &lt;1&gt;/);assert.match(t,/Legend/);assert.match(t,/Cat6 Ethernet/);
});

test('design report: every section, project metadata, print CSS',()=>{
 const b={...campus(),project:{company:'Acme',site:'Denver HQ',author:'Ian',revision:'C',notes:'Mock-up for procurement'}};
 const h=designReport(b);
 for(const id of ['title','summary','topology','racks','bom','ip-plan','interfaces','vlans','cabling','power','configs','assumptions'])assert.match(h,new RegExp(`<section id="${id}"`),id);
 assert.ok(!/<details/.test(h),'appendices are plain sections so they print');assert.match(h,/Site: <b>Denver HQ<\/b>/);assert.match(h,/W each/);
 assert.match(designReport(b,{date:'2026-12-05',diagnosis:false}),/Date: <b>2026-12-05<\/b>/);
 const noRacks=designReport({...b,racks:[],devices:b.devices.map(d=>({...d,rack:''}))},{diagnosis:false});assert.ok(!/<section id="racks"/.test(noRacks)&&!/<section id="power"/.test(noRacks),'no rack sections without racks');
 assert.match(h,/@page\{size:A4/);assert.match(h,/Acme/);assert.match(h,/Denver HQ/);assert.match(h,/Revision: <b>C<\/b>/);assert.match(h,/health score/);assert.match(h,/Oversubscription/);
 assert.match(h,/<article class="cfg"><h3>core-1/);assert.match(h,/prices are user-entered/i);assert.ok(!/<script/i.test(h),'self-contained, no scripts');
 assert.ok(oversubscription(b).length>0);
});

test('design pack: expected files, valid zip, deterministic, layout reloads',()=>{
 const b=campus(),pack=designPack(b),names=pack.map(f=>f.name);
 for(const n of ['README.txt','report.html','bom.csv','ip-plan.csv','cabling.csv','topology.svg','racks.svg','layout.json'])assert.ok(names.includes(n),n);
 assert.ok(names.filter(n=>n.startsWith('configs/')).length>=3);
 const z1=zip(pack),z2=zip(designPack(b));assert.deepEqual(z1,z2,'deterministic');
 const files=unzip(z1);assert.equal(files.length,pack.length);
 const layout=dec.decode(files.find(f=>f.name==='layout.json')!.data);assert.equal(parseBoard(layout).devices.length,b.devices.length);
 assert.equal(serializeBoard(parseBoard(layout)),serializeBoard(parseBoard(serializeBoard(b))));
 const cab=dec.decode(files.find(f=>f.name==='cabling.csv')!.data);assert.match(cab,/^\uFEFFid,from_device,from_port/);assert.match(cab,/,Cat6 Ethernet,cat6-ethernet,/);assert.match(cab,/\r\nC-0001,/);
 const p=designPack(planNetwork(defaultRequest('data-center')).board,{diagnosis:false});assert.ok(p.length>10);assert.ok(unzip(zip(p)).length===p.length);
});
