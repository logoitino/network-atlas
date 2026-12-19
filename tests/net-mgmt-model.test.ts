/* Every health-check / advisor tip speaks the device's own management model — sweep every catalog model and make sure no tip
   names another vendor's tool (no "UniFi controller" on an NVLink tray, no "enable secret" on FBOSS …). */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applianceModels} from '../src/references.ts';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {flavorOf} from '../src/cli/common.ts';
import {diagnose} from '../src/net/doctor.ts';
import {nextBestActions} from '../src/net/advisor.ts';

type Rule={re:RegExp;allow:(f:string,m:string)=>boolean;what:string};
const RULES:Rule[]=[
 {re:/UniFi/i,allow:(f,m)=>f==='unifi'||/^(u\d|uap|u6|ucg|udm|udr|usw|ux)/i.test(m),what:'UniFi'},
 {re:/Meraki/i,allow:f=>f==='meraki',what:'Meraki'},
 {re:/enable secret/i,allow:f=>f==='ios',what:'IOS enable secret'},
 {re:/NMX-M|NVOS/,allow:f=>f==='nvos',what:'NVOS/NMX-M'},
 {re:/Firepower Device Manager|\bFDM\b/,allow:f=>f==='ftd',what:'FDM'},
 {re:/FortiOS|config system admin/,allow:f=>f==='fortios',what:'FortiOS'},
 {re:/PAN-OS|mgt-config/,allow:f=>f==='panos',what:'PAN-OS'},
 {re:/root-authentication|Junos/,allow:f=>f==='junos',what:'Junos'},
 {re:/AOS-CX/,allow:f=>f==='aruba',what:'AOS-CX'},
 {re:/SONiC/,allow:f=>f==='sonic',what:'SONiC'},
 {re:/IOS XR|root-lr/,allow:f=>f==='iosxr',what:'IOS XR'},
 {re:/Nodegrid/i,allow:f=>f==='nodegrid',what:'Nodegrid'},
 {re:/\bnv (set|show|config)\b/,allow:f=>f==='nvue'||f==='nvos',what:'NVUE/NVOS nv'},
 {re:/role network-admin/,allow:f=>f==='nxos'||f==='eos',what:'NX-OS/EOS username role'}];
const textOf=(x:{title:string;detail?:string;why?:string;fix?:{label:string;cli?:{lines:string[]}[]};cli?:{lines:string[]}[];verify?:{command:string}})=>
 [x.title,x.detail??'',x.why??'',x.fix?.label??'',...(x.fix?.cli??x.cli??[]).flatMap(c=>c.lines),x.verify?.command??''].join('\n');

test('every catalog model: doctor + advisor tips use only that device\'s own management tool',()=>{
 const bad:string[]=[];let n=0;
 for(const [kind,list] of Object.entries(applianceModels))for(const m of list){
  const d:Device={...make(kind as never,0),id:'dut',modelKey:m.key} as Device;const b:Board={...blank(),devices:[d]};const f=String(flavorOf(d));n++;
  let items:{title:string}[]=[];try{items=[...diagnose(b).findings.filter(x=>x.devices.includes('dut')),...nextBestActions(b,{limit:60}).filter(a=>a.target.device==='dut'||(a.involves??[]).includes('dut'))];}catch(e){bad.push(`${kind}/${m.key}: threw ${(e as Error).message}`);continue;}
  for(const it of items){const t=textOf(it as never);for(const r of RULES)if(r.re.test(t)&&!r.allow(f,m.key))bad.push(`${kind}/${m.key} (${f}): "${it.title}" mentions ${r.what}`);
   if(['power','patch','server','workstation','phone'].includes(kind)&&/password|secret/i.test(t)&&!/PDU|SNMP/.test(t))bad.push(`${kind}/${m.key}: credential tip on facility/end-device gear: "${it.title}"`);}}
 assert.ok(n>40,`${n} models swept`);assert.deepEqual(bad,[]);});

test('spot checks: NVLink tray → NVOS/NMX-M, FBOSS → Linux sudo user with SSH keys, NX-OS → username role, Junos → root-authentication, FTD → FDM',()=>{
 const tip=(kind:string,key:string)=>{const d={...make(kind as never,0),id:'dut',modelKey:key} as Device;return diagnose({...blank(),devices:[d]}).findings.find(x=>x.id==='sec:admin-password:dut'||x.id==='sec:enable-secret:dut');};
 const pick=(re:RegExp)=>{for(const [kind,list] of Object.entries(applianceModels))for(const m of list){const d={...make(kind as never,0),modelKey:m.key} as Device;if(re.test(String(flavorOf(d))))return [kind,m.key] as const;}return undefined;};
 const want:[RegExp,RegExp][]=[[/^nvos$/,/NVOS|NMX-M/],[/^sonic$/,/sudo user with SSH keys/],[/^iosxr$/,/root-lr/],[/^nxos$/,/network-admin/],[/^junos$/,/root authentication/i],[/^ftd$/,/Firepower Device Manager/],[/^ios$/,/enable secret/]];
 for(const [fl,re] of want){const k=pick(fl);if(!k)continue;const t=tip(k[0],k[1]);assert.ok(t&&re.test(t.title+t.detail),`${fl}: ${t?.title}`);}});
