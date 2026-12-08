import assert from 'node:assert/strict';
import {test} from 'node:test';
import {blank,make,type Board} from '../src/board.ts';
import {runLiveCli,initialCli,completions,cliContextHelp,highlightCli,configDiff,unsavedChanges,type CliSession} from '../src/manage.ts';
import {TEMPLATES,templatesFor,renderTemplate,applyTemplate,templateById} from '../src/templates.ts';

const lab=()=>{const sw={...make('switch',0),id:'sw',name:'SW1',net:{vlans:{'10':'USERS','20':'VOICE'},svis:{'10':{ip:'10.0.10.2',mask:'255.255.255.0'}},acls:{MGMT:{type:'standard' as const,rules:[]}}}};
 const r={...make('router',1),id:'r1',name:'R1',modelKey:'c8300-2n2s-4t2x' as const,net:{ifaces:{Cu1:{ip:'10.0.10.1',mask:'255.255.255.0'}}}};
 const q={...make('switch',2),id:'q',name:'leaf1',reference:'qfx5120-48y' as const},nx={...make('switch',3),id:'nx',name:'N9K',reference:'nexus-93180yc-fx3' as const};
 return {...blank(),devices:[sw,r,q,nx],cables:[{id:'c',a:{device:'sw',port:'Cu1'},b:{device:'r1',port:'Cu1'},media:'copper' as const,type:'cat6-ethernet' as const}]} as Board;};
const run=(b:Board,id:string,lines:string[],s:CliSession=initialCli)=>{for(const l of lines){const r=runLiveCli(b,id,s,l);b=r.board;s=r.session;}return {b,s,d:b.devices.find(x=>x.id===id)!};};

test('completions: keywords with help, real ports, VLANs with names, IPs from neighbours, masks, ACL names, <cr>',()=>{
 const b=lab(),[sw,r]=b.devices;
 const k=completions(sw,initialCli,'sh ip ',b);assert.ok(k.some(c=>c.word==='interface'&&c.kind==='keyword'&&/interface/i.test(c.help)));assert.equal(k.find(c=>c.word==='route')!.insert,'sh ip route ');
 const p=completions(sw,{mode:'config',port:''},'int g',b);assert.equal(p[0].word,'GigabitEthernet1/0/1');assert.equal(p[0].kind,'port');assert.equal(p[0].help,'cabled');assert.ok(p.length<=30);
 const v=completions(sw,{mode:'if',port:'Cu2'},'switchport access vlan ',b);assert.deepEqual(v.map(c=>c.word),['1','10','20']);assert.equal(v[1].help,'USERS');assert.equal(v[1].kind,'vlan');
 const g=completions(sw,{mode:'config',port:''},'ip default-gateway ',b);assert.equal(g[0].word,'10.0.10.1');assert.equal(g[0].kind,'ip');assert.match(g[0].help,/R1.*your Vlan10 subnet/);
 const m=completions(r,{mode:'if',port:'Cu1'},'ip address 10.0.10.1 ',b);assert.equal(m[0].word,'255.255.255.0');assert.equal(m[0].kind,'value');
 const a=completions(sw,{mode:'svi',port:'',vlan:10},'ip access-group ',b);assert.ok(a.some(c=>c.word==='MGMT'));
 assert.ok(completions(sw,initialCli,'show version ',b).some(c=>c.help==='<cr>'));
 assert.ok(completions(b.devices[2],initialCli,'show ',b).some(c=>c.word==='interfaces'));
 assert.ok(completions(b.devices[3],{mode:'config',port:''},'fea',b).some(c=>c.word==='feature'));
});

test('cliContextHelp prints exactly what `?` prints',()=>{
 const b=lab(),sw=b.devices[0];const s:CliSession={mode:'if',port:'Cu2'};
 assert.deepEqual(cliContextHelp(sw,s,'switchport mode '),runLiveCli(b,'sw',s,'switchport mode ?').output.split('\n'));
 assert.match(cliContextHelp(sw,s,'switchport mode ').join('\n'),/access\s+Set trunking mode to ACCESS unconditionally\n\s+dynamic\s+Set trunking mode to dynamically negotiate access or trunk mode\n\s+trunk\s+Set trunking mode to TRUNK unconditionally/);
 assert.deepEqual(cliContextHelp(sw,initialCli,'sh'),['show']);
 assert.match(cliContextHelp(b.devices[2],initialCli,'').join('\n'),/Possible completions:/);
});

test('highlightCli: prompt, command words, interfaces, IPs, up/down, % errors, comments',()=>{
 const c=highlightCli('SW1# show ip interface brief');assert.deepEqual(c.map(x=>x.cls),['comment','cmd','kw','kw','kw']);assert.equal(c.map(x=>x.text).join(''),'SW1# show ip interface brief');
 const o=highlightCli('GigabitEthernet1/0/1   10.0.10.1       YES manual up                    up');assert.deepEqual(o.map(x=>x.cls),['iface','ip','ok','kw','ok','ok']);
 assert.deepEqual(highlightCli('Gi1/0/2      notconnect   1').map(x=>x.cls),['iface','err','num']);
 assert.equal(highlightCli("% Invalid input detected at '^' marker.")[0].cls,'err');
 assert.equal(highlightCli('no shutdown')[0].cls,'neg');assert.equal(highlightCli('!')[0].cls,'comment');
 const j=highlightCli('set interfaces xe-0/0/0 unit 0 family inet address 10.0.0.1/31','junos');assert.ok(j.some(x=>x.cls==='iface'&&x.text.trim()==='xe-0/0/0'));assert.ok(j.some(x=>x.cls==='ip'&&x.text.trim()==='10.0.0.1/31'));
 assert.equal(highlightCli(' description "uplink to core"').find(x=>x.text.includes('"'))!.cls,'str');
});

test('configDiff keeps the parent context; unsavedChanges counts running vs startup',()=>{
 const b=lab();const before=runLiveCli(b,'sw',initialCli,'show running-config').output;
 const x=run(b,'sw',['conf t','interface g1/0/2','description uplink','exit','vlan 30','name LAB','end']);
 const diff=configDiff(before,runLiveCli(x.b,'sw',initialCli,'show running-config').output);
 assert.deepEqual(diff.filter(l=>l.op!==' '||/^interface/.test(l.line)).slice(0,4),[{op:'+',line:'vlan 30'},{op:'+',line:' name LAB'},{op:' ',line:'interface GigabitEthernet1/0/2'},{op:'+',line:' description uplink'}]);
 assert.equal(configDiff(before,before).length,0);
 assert.equal(unsavedChanges(make('switch',5)),0);
 assert.ok(unsavedChanges(x.d)>0);const w=runLiveCli(x.b,'sw',initialCli,'write memory');assert.equal(unsavedChanges(w.board.devices[0]),0);
 const y=run(w.board,'sw',['conf t','hostname CORE','end']);assert.equal(unsavedChanges(y.d),2);
});

test('templates: ≥14, render validates against the device, every template applies cleanly through the CLI',()=>{
 assert.ok(TEMPLATES.length>=14);assert.equal(new Set(TEMPLATES.map(t=>t.id)).size,TEMPLATES.length);
 const b=lab(),[sw,r,q,nx]=b.devices;
 const bad=renderTemplate(templateById('vlan-access')!,{vlan:'5000',ports:'Gi9/9/9'},sw);assert.deepEqual(bad.errors,['VLAN ID: VLAN must be 1–4094','Ports: "Gi9/9/9" is not an interface on SW1']);
 assert.match(renderTemplate(templateById('router-on-a-stick')!,{},sw).errors.join(),/for router devices/);
 assert.match(renderTemplate(templateById('junos-basic')!,{},sw).errors.join(),/uses JUNOS syntax/);
 assert.match(renderTemplate(templateById('ospf-single')!,{},nx).errors.join(),/feature ospf/);
 assert.ok(templatesFor(sw).length>=10);assert.deepEqual(templatesFor(q).map(t=>t.id),['junos-basic']);assert.ok(templatesFor(nx).some(t=>t.id==='nxos-features'));
 for(const t of TEMPLATES){const dev=t.vendor==='junos'?q:t.vendor==='nxos'?nx:t.appliesTo.includes('switch')?sw:r;let bb=b;const vars:Record<string,string>={};
  if(t.id==='acl-web'||t.id==='dhcp-relay'){bb=applyTemplate(bb,dev.id,templateById('svi-routing')!,{}).board;if(t.id==='acl-web')vars.iface='Vlan10';}
  const res=applyTemplate(bb,dev.id,t,vars);assert.deepEqual(res.errors,[],`${t.id}: ${res.errors.join('; ')}`);assert.ok(res.output.length>0);}
 const v=applyTemplate(b,'sw',templateById('vlan-access')!,{vlan:'30',name:'LAB',ports:'Gi1/0/5-6'});const d=v.board.devices[0];
 assert.equal(d.net!.vlans!['30'],'LAB');assert.deepEqual(d.portProfiles!.Cu5??d.portProfiles![Object.keys(d.portProfiles!)[0]],{mode:'access',vlan:30});assert.match(v.output,/SW1\(config-if-range\)# switchport access vlan 30/);
 const j=applyTemplate(b,'q',templateById('junos-basic')!,{});assert.equal(j.board.devices[2].name,'leaf1');assert.equal(j.board.devices[2].net!.ifaces!.Cu1.ip,'10.0.0.1');
 const n=applyTemplate(b,'r1',templateById('nat-overload')!,{});assert.deepEqual(n.board.devices[1].net!.nat!.overload,{acl:'1',iface:'Cu2'});
});

test('v25 fixes: pasted config skips the setup dialog, NX-OS ranges, failed interface drops to (config), config diffs, Junos section/rollback, server NIC names',async()=>{
 const {consoleStartCli,cliPrompt}=await import('../src/manage.ts');const {serverIfName}=await import('../src/cli/common.ts');
 const fresh={...make('switch',0),id:'sw',name:'Ethernet switch 1'};let b:Board={...blank(),devices:[fresh]},s=consoleStartCli(fresh),out='';
 for(const l of ['enable','conf t','hostname PASTED','end']){const r=runLiveCli(b,'sw',s,l);b=r.board;s=r.session;out+=r.output+'\n';}
 assert.match(out,/% Setup dialog skipped — continuing to the CLI\nPress RETURN to get started!/);assert.doesNotMatch(out,/Please answer/);assert.equal(b.devices[0].name,'PASTED');assert.equal(b.devices[0].net!.setupDone,true);
 let b2:Board={...blank(),devices:[fresh]},s2=consoleStartCli(fresh);const o1=runLiveCli(b2,'sw',s2,'maybe');assert.match(o1.output,/Please answer/);const o2=runLiveCli(o1.board,'sw',o1.session,'whatever');assert.match(o2.output,/Setup dialog skipped/);assert.equal(o2.session.setup,undefined);
 const nx={...make('switch',1),id:'nx',name:'N9K',reference:'nexus-93180yc-fx3' as const};
 const n=run({...blank(),devices:[nx]},'nx',['conf t','interface ethernet1/1-4','description edge','exit','interface Ethernet1/1-2, Ethernet1/49','shutdown','end']);
 assert.equal(n.d.net!.ifaces!.Cu4.description,'edge');assert.deepEqual([...n.d.disabled].sort(),['Cu1','Cu2','Fo1']);
 const lb=lab();const f=run(lb,'sw',['conf t','interface g1/0/2','description ok']);const bad=runLiveCli(f.b,'sw',f.s,'interface g1/0/99');
 assert.match(bad.output,/% Invalid input detected at '\^' marker\./);assert.doesNotMatch(bad.output,/not found — still in/);assert.equal(bad.session.mode,'config');assert.equal(cliPrompt(lb.devices[0],bad.session),'SW1(config)#');
 assert.match(runLiveCli(bad.board,'sw',bad.session,'description wrong').output,/Invalid input/);
 const w=run(lb,'sw',['write memory','conf t','hostname SW9','interface g1/0/2','description up','end']);
 assert.equal(runLiveCli(w.b,'sw',initialCli,'show archive config differences').output,'!Contextual Config Diffs:\n-hostname SW1\n+hostname SW9\ninterface GigabitEthernet1/0/2\n +description up');
 assert.match(runLiveCli(lb,'sw',initialCli,'show archive config differences').output,/%Error opening nvram:startup-config/);
 const nd=run(n.b,'nx',['copy running-config startup-config','conf t','interface e1/3','description changed','end']);
 assert.match(runLiveCli(nd.b,'nx',initialCli,'show running-config diff').output,/\*\*\* Startup-config\n--- Running-config[\s\S]*-  description edge\n\+  description changed/);
 assert.equal(runLiveCli(nd.b,'nx',initialCli,'show running-config | head 1').output,'!Command: show running-config');
 const q={...make('switch',2),id:'q',name:'leaf1',reference:'qfx5120-48y' as const};
 assert.match(runLiveCli({...blank(),devices:[q]},'q',initialCli,'rollback 1').output,/'rollback' is a configuration-mode command — type `configure` first/);
 const j=run({...blank(),devices:[q]},'q',['configure','set interfaces xe-0/0/0 unit 0 family inet address 10.0.0.1/31','commit and-quit']);
 assert.equal(runLiveCli(j.b,'q',j.s,'show configuration interfaces').output,'xe-0/0/0 {\n    unit 0 {\n        family inet {\n            address 10.0.0.1/31;\n        }\n    }\n}');
 const r660={...make('server',3),modelKey:'r660' as const};assert.deepEqual(['Cu1','Cu2','Fo1'].map(p=>serverIfName(r660,p)),['idrac','eno1','ens3f0']);
 const gt={...make('server',4),modelKey:'grand-teton' as never};assert.deepEqual(['Fo1','Fo2'].map(p=>serverIfName(gt,p)),['eth0','beth0']);
});
