import assert from 'node:assert/strict';import {test} from 'node:test';
import {blank,make,type Board,type Device,type Cable} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import {osiView} from '../src/net/osi.ts';

let n=0;const M='255.255.255.0';
const dev=(b:Board,kind:Device['kind'],name:string,extra:Partial<Device>={}):Device=>{const d={...make(kind,n++),id:`${kind}-${name}`,name,...extra};b.devices.push(d);return d;};
const wire=(b:Board,x:Device,p:string,y:Device,q:string)=>{const c:Cable={id:`c${b.cables.length+1}`,a:{device:x.id,port:p},b:{device:y.id,port:q},media:'copper',type:'cat6-ethernet'};b.cables.push(c);return c;};
function lab(){const b=blank();
 const sw=dev(b,'switch','CORE',{portProfiles:{Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:20}},net:{ipRouting:true,svis:{'10':{ip:'10.0.10.1',mask:M},'20':{ip:'10.0.20.1',mask:M}},domain:'lab.local',rsaKeyBits:2048,
  users:[{name:'admin',privilege:15,secret:'cisco123'}],vty:{transport:['ssh'],login:'local'},services:{ntp:{master:true,stratum:3},snmp:{communities:[{name:'public',mode:'ro'}],location:'Rack A'}}}});
 const pc=dev(b,'workstation','PC1',{net:{host:{mode:'static',ip:'10.0.10.11',mask:M,gateway:'10.0.10.1',dns:'10.0.20.10'}}});
 const srv=dev(b,'server','SRV',{net:{host:{mode:'static',ip:'10.0.20.10',mask:M,gateway:'10.0.20.1'},services:{dns:{enabled:true,records:[{name:'www.lab.local',type:'A',value:'10.0.20.10'},{name:'web',type:'CNAME',value:'www.lab.local'}]},http:{enabled:true,https:true,title:'Atlas Intranet'},syslog:{server:true},tftp:{enabled:true},ftp:{enabled:true}},users:[{name:'ops',privilege:1,secret:'pw'}]}});
 wire(b,pc,'Cu1',sw,'Cu1');wire(b,srv,'Cu2',sw,'Cu2');return {b,sw,pc,srv};}
const flags=(r:{events:{headers?:{layer:string;fields:[string,string][]}[]}[]})=>r.events.filter(e=>e.headers?.some(h=>h.layer==='TCP')).map(e=>e.headers!.find(h=>h.layer==='TCP')!.fields.find(f=>f[0]==='Flags')![1]).filter((f,i,a)=>i===0||a[i-1]!==f);

test('DNS: A and CNAME answers over UDP 53, NXDOMAIN, server without DNS → port unreachable',()=>{
 const {b,pc,srv}=lab(),rt=createNetRuntime();
 const r=rt.request(b,pc.id,{app:'dns',target:'10.0.20.10',name:'web'});assert.equal(r.app.ok,true,r.output.join('\n'));assert.equal(r.app.details!.address,'10.0.20.10');
 assert.ok(r.events.some(e=>e.headers?.some(h=>h.layer==='UDP'&&h.fields.some(f=>f[0]==='Destination port'&&f[1]==='53'))));assert.ok(r.events.some(e=>e.headers?.some(h=>h.layer==='DNS')));
 assert.match(rt.request(b,pc.id,{app:'dns',target:'10.0.20.10',name:'nope.lab.local'}).app.summary,/NXDOMAIN/);
 srv.net!.services!.dns!.enabled=false;assert.match(rt.request(b,pc.id,{app:'dns',target:'10.0.20.10',name:'web'}).app.summary,/port unreachable/);});
test('HTTP by name: DNS, TCP 3-way handshake, GET → 200 OK; closed port → RST; ACL on port 80 → admin-prohibited; HTTPS shows TLS',()=>{
 const {b,sw,srv}=lab(),rt=createNetRuntime(),pc=b.devices.find(d=>d.name==='PC1')!;
 const r=rt.request(b,pc.id,{app:'http',target:'www.lab.local'});assert.equal(r.app.ok,true,r.output.join('\n'));assert.match(r.app.summary,/200 OK — "Atlas Intranet"/);
 assert.deepEqual(flags(r).slice(0,3),['SYN','SYN, ACK','ACK']);assert.ok(r.events.some(e=>e.headers?.find(h=>h.layer==='TCP')?.fields.some(f=>f[0]==='Option MSS')));
 assert.ok(r.events.some(e=>e.headers?.some(h=>h.layer==='HTTP'&&h.fields.some(f=>f[1]==='GET / HTTP/1.1'))));
 const s=rt.request(b,pc.id,{app:'https',target:'10.0.20.10'});assert.equal(s.app.ok,true);assert.ok(s.events.some(e=>e.headers?.some(h=>h.layer==='TLS'&&h.fields.some(f=>f[1]==='ClientHello'))));
 srv.net!.services!.http!.enabled=false;const x=rt.request(b,pc.id,{app:'http',target:'10.0.20.10'});assert.equal(x.app.ok,false);assert.match(x.app.summary,/refused.*RST/);assert.ok(flags(x).includes('RST, ACK'));
 srv.net!.services!.http!.enabled=true;sw.net!.acls={'110':{type:'extended',rules:[{seq:10,action:'deny',proto:'tcp',src:'any',dst:'host 10.0.20.10',dport:80},{seq:20,action:'permit',proto:'ip',src:'any',dst:'any'}]}};sw.net!.svis!['10'].aclIn='110' as never;
 (sw.net!.svis!['10'] as Record<string,unknown>).aclIn='110';const y=rt.request(b,pc.id,{app:'http',target:'10.0.20.10'});assert.equal(y.app.ok,false);assert.match(y.app.summary,/administratively prohibited by ACL 110 line 10/);
 assert.equal(rt.request(b,pc.id,{app:'https',target:'10.0.20.10'}).app.ok,true,'port 443 still allowed');});
test('SSH: needs domain + RSA key on IOS, transport ssh, local user; telnet line password and cleartext warning',()=>{
 const {b,sw,pc}=lab(),rt=createNetRuntime();
 const ok=rt.request(b,pc.id,{app:'ssh',target:'10.0.10.1',user:'admin',password:'cisco123'});assert.equal(ok.app.ok,true,ok.output.join('\n'));assert.deepEqual(ok.app.session,{device:sw.id,user:'admin'});assert.ok(ok.events.some(e=>e.headers?.some(h=>h.layer==='SSH')));
 assert.match(rt.request(b,pc.id,{app:'ssh',target:'10.0.10.1',user:'admin',password:'bad'}).app.summary,/Authentication failed/);
 assert.match(rt.request(b,pc.id,{app:'telnet',target:'10.0.10.1'}).app.summary,/transport input does not include telnet/);
 delete sw.net!.domain;assert.match(rt.request(b,pc.id,{app:'ssh',target:'10.0.10.1',user:'admin',password:'cisco123'}).app.summary,/domain-name and an RSA key/);
 sw.net!.vty={transport:['telnet'],login:'line'};sw.net!.lines={vty:{login:true}};assert.match(rt.request(b,pc.id,{app:'telnet',target:'10.0.10.1',password:'x'}).app.summary,/Password required, but none set/);
 sw.net!.lines={vty:{password:'vtypw',login:true}};const t=rt.request(b,pc.id,{app:'telnet',target:'10.0.10.1',password:'vtypw'});assert.equal(t.app.ok,true);assert.ok(t.output.some(l=>/clear text/.test(l)));});
test('NTP stratum, SNMP community check, syslog, TFTP, FTP login',()=>{
 const {b,pc,sw}=lab(),rt=createNetRuntime();
 const ntp=rt.request(b,pc.id,{app:'ntp',target:'10.0.10.1'});assert.equal(ntp.app.ok,true);assert.equal(ntp.app.details!.stratum,'3');
 assert.equal(rt.request(b,pc.id,{app:'snmp',target:'10.0.10.1',password:'public'}).app.details!.sysName,'CORE');
 assert.match(rt.request(b,pc.id,{app:'snmp',target:'10.0.10.1',password:'private'}).app.summary,/wrong community/);
 assert.equal(rt.request(b,sw.id,{app:'syslog',target:'10.0.20.10'}).app.ok,true);assert.match(rt.request(b,pc.id,{app:'syslog',target:'10.0.10.1'}).app.summary,/unreachable/);
 assert.equal(rt.request(b,pc.id,{app:'tftp',target:'10.0.20.10',name:'r1.cfg'}).app.ok,true);
 assert.equal(rt.request(b,pc.id,{app:'ftp',target:'10.0.20.10',user:'ops',password:'pw'}).app.ok,true);assert.match(rt.request(b,pc.id,{app:'ftp',target:'10.0.20.10',user:'ops',password:'x'}).app.summary,/530/);
 assert.match(rt.request(b,pc.id,{app:'ntp',target:'10.0.20.10'}).app.summary,/unreachable/);});
test('OSI view covers all 7 layers on the real path and names the blocking layer',()=>{
 const {b,pc,sw}=lab();const v=osiView(b,pc.id,'10.0.20.10','https');assert.equal(v.ok,true);assert.deepEqual(v.layers.map(l=>l.n),[1,2,3,4,5,6,7]);
 assert.equal(v.layers[0].hops.length,2);assert.match(v.layers[0].hops[0].detail,/cat6-ethernet, RJ-45, 1 Gb\/s full-duplex/);
 assert.ok(v.layers[2].hops.some(h=>/route C 10\.0\.20\.0\/24/.test(h.detail)&&/TTL 128→127/.test(h.detail)));assert.match(v.layers[3].summary,/TCP port 443/);assert.match(v.layers[5].summary,/TLS/);
 (sw.net!.svis!['10'] as Record<string,unknown>).aclIn='110';sw.net!.acls={'110':{type:'extended',rules:[{seq:10,action:'deny',proto:'tcp',src:'any',dst:'any',dport:443},{seq:20,action:'permit',proto:'ip',src:'any',dst:'any'}]}};
 const x=osiView(b,pc.id,'10.0.20.10','https');assert.equal(x.ok,false);assert.equal(x.layers[3].blocked,true);assert.match(x.layers[3].summary,/BLOCKED at Layer 4: denied by ACL 110 line 10/);assert.match(x.layers[6].summary,/Not reached/);
 sw.disabled=['Cu1'];assert.equal(osiView(b,pc.id,'10.0.20.10','http').layers[0].blocked,true);});
test('hardware hooks: removed module / failed PSUs take links down',()=>{
 const {b,pc,sw}=lab(),rt=createNetRuntime();(sw as unknown as {hw:unknown}).hw={modules:[{slot:'NM-1',removed:true,ports:['Cu2']}]};
 const r=rt.ping(b,pc.id,'10.0.20.10');assert.equal(r.ok,false);assert.equal(rt.ipBrief(b,sw.id).find(x=>x.iface==='GigabitEthernet1/0/2')!.status,'down');
 (sw as unknown as {hw:unknown}).hw={psus:[1,2,3,4].map(slot=>({slot,installed:true,failed:true}))};assert.equal(rt.ping(b,pc.id,'10.0.10.1').ok,false);});
test('OSI view checks the listener: no web server on a PC → L4 TCP RST, L5–7 not reached',()=>{
 const {b,pc}=lab(),pc2=dev(b,'workstation','PC2',{net:{host:{mode:'static',ip:'10.0.10.12',mask:M,gateway:'10.0.10.1'}}});b.devices.find(d=>d.name==='CORE')!.portProfiles!.Cu3={mode:'access',vlan:10};wire(b,pc2,'Cu1',b.devices.find(d=>d.name==='CORE')!,'Cu3');
 const v=osiView(b,pc.id,'10.0.10.12','http');assert.equal(v.layers[3].blocked,true);assert.match(v.layers[3].summary,/PC2 has no HTTP service on tcp\/80/);assert.match(v.layers[3].hops[0].detail,/SYN → RST, ACK/);assert.match(v.layers[6].summary,/Not reached/);
 const ok=osiView(b,pc.id,'10.0.20.10','http');assert.match(ok.layers[6].summary,/200 OK/);});
