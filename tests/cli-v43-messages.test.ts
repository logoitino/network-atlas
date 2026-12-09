/* v43: "the why behind every error message" — the message catalogue (src/cli/messages.ts) covers every syslog mnemonic and every
   "% …" notice the code can print, explains vendor error lines per vendor, and its next commands run on that device's own CLI. */
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {make,type Device,type Kind} from '../src/board.ts';
import {explainLine,MESSAGES,groupOf,type Group} from '../src/cli/messages.ts';
import {checkLines} from '../src/cli/intents.ts';
import '../src/manage.ts';

const dev=(k:Kind,m:string)=>({...make(k,0),id:'d',name:'D',modelKey:m} as Device);
const REP:Record<Exclude<Group,'any'>,Device>={ios:dev('switch','c9300-48p'),nxos:dev('switch','nexus-9336c-fx2'),eos:dev('switch','arista-720xp-48zc2'),junos:dev('switch','ex4400-48p'),aoscx:dev('switch','cx6300m-48p'),
 fortios:dev('firewall','fortigate-100f'),panos:dev('firewall','pa-3220'),nvue:dev('switch','sn5600'),win:dev('workstation','optiplex-7010t'),linux:dev('server','r760')};
const srcText=(()=>{const files:string[]=[];const walk=(p:string)=>{for(const f of readdirSync(p)){const q=join(p,f);if(statSync(q).isDirectory())walk(q);else if(/\.tsx?$/.test(f)&&!q.endsWith('messages.ts')&&!q.endsWith('citations.data.ts'))files.push(q); /* audit data quotes claims, it emits nothing */}};walk(new URL('../src',import.meta.url).pathname);return files.map(f=>readFileSync(f,'utf8')).join('\n');})();

test('every syslog mnemonic the code emits has a specific catalogue entry (not just the generic family)',()=>{
 const mn=[...new Set(srcText.match(/%[A-Z][A-Z0-9_]+-[0-7]-[A-Z0-9_]+/g))];assert.ok(mn.length>70,`${mn.length} mnemonics`);
 const pick=(x:string)=>/XCVR|MLAG|PFCWD/.test(x)?REP.eos:/ETHPORT|ETH_PORT_CHANNEL/.test(x)?REP.nxos:REP.ios;
 const miss=mn.filter(x=>{const e=explainLine(pick(x),`*Dec  8 14:02:11.123: ${x}: Interface GigabitEthernet1/0/3, changed state to down`);return !e||e.generic;});assert.deepEqual(miss,[]);
 // the severity comes from the mnemonic digit (RFC 5424)
 const e=explainLine(REP.ios,'%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port Gi1/0/5 with BPDU Guard enabled. Disabling port.')!;assert.equal(e.severity,2);assert.equal(e.severityName,'critical');assert.equal(e.why,'portfast');
});

test('every "% …" notice / error string in the consoles is explained on IOS (specific or the validation family)',()=>{
 const lits=[...new Set((srcText.match(/[`'"]% ?[A-Z][^`'"$\\\n]{3,80}/g)??[]).map(x=>x.slice(1)))].filter(x=>!/^% ?Tip/.test(x));assert.ok(lits.length>200,`${lits.length} literals`);
 const miss=lits.filter(x=>!explainLine(REP.ios,x));assert.deepEqual(miss,[]);
 const share=lits.filter(x=>explainLine(REP.ios,x)!.generic).length/lits.length;assert.ok(share<0.9,`generic share ${share}`);
});

const SAMPLES:[Exclude<Group,'any'>,string,string][]=[
 ['ios',"% Invalid input detected at '^' marker.",'ios-invalid-input'],['ios','% Incomplete command.','ios-incomplete'],['ios','% Ambiguous command:  "sh i"','ios-ambiguous'],['ios','% Bad secrets','ios-bad-secret'],
 ['ios','Translating "foo"...domain server (255.255.255.255)\n% Unrecognized host or address, or protocol not running.','ios-unresolved'],
 ['nxos',"% Invalid command at '^' marker.",'nxos-invalid-cmd'],['nxos','% Invalid host/interface foo','nxos-invalid-host'],
 ['eos','ping: foo: Name or service not known','linux-unresolved'],['eos',"% Invalid input",'ios-invalid-input'],
 ['junos','error: configuration check-out failed','junos-commit'],['junos','syntax error, expecting <command>.','junos-syntax'],['junos','warning: statement not found','junos-notfound'],
 ['aoscx',"% Invalid input detected at '^' marker.",'ios-invalid-input'],
 ['fortios',"command parse error before 'interfaces'",'fortios-parse'],['fortios',"value parse error before 'up'",'fortios-value'],['fortios','entry not found in datasource','fortios-entry'],['fortios','Command fail. Return code -61','fortios-cmdfail'],
 ['panos','Invalid syntax.','panos-syntax'],['panos','Unknown command: ping','panos-syntax'],['panos','Commit failed','panos-commit'],['panos',"rulebase -> security -> rules -> WEB -> from 'trust' is not a valid reference",'panos-commit'],
 ['nvue','Invalid config [rev_id: changeset/cumulus/2]','nvue-invalid'],['nvue','ping: foo: Temporary failure in name resolution','linux-unresolved'],
 ['win','Request timed out.','host-timeout'],['win','Reply from 192.168.1.10: Destination host unreachable.','host-unreach'],['win','PING: transmit failed. General failure.','host-general'],['win','Ping request could not find host foo. Please check the name and try again.','host-notfound'],
 ['win',"'show' is not recognized as an internal or external command,",'host-cmd-unknown'],['linux','connect: Network is unreachable','host-unreach'],['linux','bash: show: command not found','host-cmd-unknown'],
 ['ios','%OSPF-5-ADJCHG: Process 1, Nbr 2.2.2.2 on Gi0/0/1 from FULL to DOWN, Neighbor Down: Dead timer expired','ospf-adj'],['ios','%PM-4-ERR_DISABLE: bpduguard error detected on Gi1/0/5, putting Gi1/0/5 in err-disable state','err-disable'],
 ['eos','Ethernet1 errdisabled: transceiver QSFP-100G-LR4-3P is not supported on this switch (xcvr-unsupported)','xcvr-arista'],
 ['nxos','2026 Dec  8 14:00:01 D-SW2 %HSRP_ENGINE-5-STATECHANGE: Vlan10 Grp 10 state Standby -> Active','hsrp'],['nxos','2026 Dec  8 14:00:01 D-SW2 %VRRP_ENG-5-STATECHANGE: Vlan10 Grp 10 state Backup -> Master','vrrp'],
 ['eos','Dec  8 14:00:01 D-SW2 Vrrp: %VRRP-6-STATECHANGE: Vlan10 Grp 10 state Backup -> Master','vrrp'],['ios','%VRRP-6-STATECHANGE: Vl10 Grp 10 state Backup -> Master','vrrp'],['ios','%HSRP-5-STATECHANGE: Vlan10 Grp 10 state Standby -> Active','hsrp'],
];
test('vendor error lines get their vendor-specific entry (PAN-OS, FortiOS, Junos, NVUE, NX-OS, EOS, hosts)',()=>{
 for(const [g,line,id] of SAMPLES){const e=explainLine(REP[g],line);assert.equal(e?.id,id,`${g}: ${line}`);assert.ok(e!.beginner&&e!.expert&&e!.causes.length,`${id} has meaning + causes`);}
 // the same text is explained per vendor: "% Invalid input" on Junos is not an IOS message
 assert.notEqual(explainLine(REP.junos,"% Invalid input detected at '^' marker.")?.id,'ios-invalid-input');
 assert.equal(groupOf(REP.fortios),'fortios');
});

test('next commands are in the device\'s own syntax: every concrete suggestion runs on that device\'s CLI',()=>{
 const bad:string[]=[];
 for(const [g,line] of SAMPLES){const d=REP[g];const e=explainLine(d,line)!;for(const n of e.next){if(/[<>]|^\?$|\?$|^debug |^cat |^validate |^commit check|^show \| compare|^show config diff|^nv config diff/.test(n))continue;
  const seq=g==='ios'||g==='eos'?['enable',n]:[n];const r=checkLines(undefined,d,seq);if(!r.ok)bad.push(`${g} [${e.id}] ${n} => ${r.refusals[0].output.slice(0,80)}`);}}
 assert.deepEqual(bad,[]);
 // fixes are rendered through the intents for the device
 const bp=explainLine(REP.ios,'%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port GigabitEthernet1/0/5 with BPDU Guard enabled. Disabling port.')!;assert.equal(bp.fix?.intent,'errdisable-recover');assert.ok(bp.fix!.lines.some(l=>/interface Gi1\/0\/5/.test(l)),JSON.stringify(bp.fix));
 const ex=explainLine(REP.junos,'error: configuration check-out failed')!;assert.ok(ex.next.includes('show | compare'));
});

test('catalogue hygiene: ids unique; each entry has beginner + expert meaning, causes and a severity 0–7',()=>{
 const ids=MESSAGES.map(m=>m.id);assert.equal(new Set(ids).size,ids.length);for(const m of MESSAGES){assert.ok(m.beginner.length>10&&m.expert.length>10&&m.causes.length>0&&m.sev>=0&&m.sev<=7,m.id);}
});

test('engine event stream: every sample line (all vendors) and every rt.events() line from vendor labs is explained by a specific entry',async()=>{
 const byV:Record<string,Device>={ios:REP.ios,junos:dev('switch','ex4300-48p'),eos:REP.eos,aruba:REP.aoscx,nxos:REP.nxos,nvue:REP.nvue};
 const lines=readFileSync(new URL('./fixtures/v43/events-samples.txt',import.meta.url),'utf8').split('\n').filter(Boolean).map(l=>{const m=/^\S+\s+(\S+)\s+(\S+)\s+(.*)$/.exec(l)!;return {v:m[1],kind:m[2],text:m[3]};});
 assert.ok(lines.length>=24);const miss=lines.filter(x=>{const e=explainLine(byV[x.v],x.text);return !e||e.generic;}).map(x=>`${x.v} ${x.kind}: ${x.text}`);assert.deepEqual(miss,[]);
 // the vendor line explains the same event as the IOS one
 for(const x of lines){const e=explainLine(byV[x.v],x.text)!;const want={'LINK-3-UPDOWN':'link-updown','EC-5-UNBUNDLE':'etherchannel','EC-5-BUNDLE':'etherchannel','SPANTREE-5-ROOTCHANGE':'stp-root','SPANTREE-5-TOPOTRAP':'stp-root','SYS-5-RESTART':'sys-misc'}[x.kind];if(want)assert.equal(e.id,want,`${x.v} ${x.kind}`);}
 // live: the engine's own events from the Dual ISP lab with the switches on each vendor, after a distribution switch dies and a port is shut
 const {createNetRuntime}=await import('../src/net/engine.ts');const {planScenario}=await import('../src/planner/index.ts');
 const bad:string[]=[];let n=0;
 for(const m of ['c9300-48p','ex4300-48p','arista-720xp-48zc2','cx6300m-48p','nexus-9336c-fx2','sn5600']){const rt=createNetRuntime() as unknown as {events:(b:unknown,id?:string)=>{device:string;text:string}[]};
  let b=structuredClone(planScenario('dual-isp-campus').board);for(const d of b.devices)if(/^(A|D)-SW/.test(d.name))d.modelKey=m;rt.events(b);
  b=structuredClone(b);b.devices.find(d=>d.name==='D-SW1')!.power=false;b.devices.find(d=>d.name==='A-SW1')!.disabled.push('Cu3');rt.events(b);b=structuredClone(b);b.devices.find(d=>d.name==='D-SW1')!.power=true;
  for(const e of rt.events(b)){const d=b.devices.find(x=>x.id===e.device)!;if(!e.text)continue;n++;const x=explainLine(d,e.text);if(!x||x.generic)bad.push(`${m} ${d.name}: ${e.text}`);}}
 assert.ok(n>30,`${n} live events`);assert.deepEqual([...new Set(bad.map(x=>x.replace(/\d+/g,'#')))],[]);
});
