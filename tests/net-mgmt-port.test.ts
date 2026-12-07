/* Management-port routing (v35): device-originated traffic out of Mgmt0/eth0 in the management VRF with its gateway —
   Cumulus/NVUE services use the mgmt VRF by default, IOS-XE / NX-OS need the explicit VRF (with a hint when only the
   management VRF reaches the server), Junos em0 / EOS Management1 sit in the default table. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {createNetRuntime} from '../src/net/engine.ts';
import type {NetConfig} from '../src/net/types.ts';

const cab=(id:string,a:string,ap:string,z:string,zp:string)=>({id,a:{device:a,port:ap},b:{device:z,port:zp},media:'copper',type:'cat6-ethernet'} as never);
/** device X (Mgmt0) — OOB switch — management router (10.0.0.1 / 10.9.0.1) — TFTP server 10.9.0.10 on another subnet */
function oob(model:string,kind:'switch'|'router',net:Partial<NetConfig>,disabled:string[]=[]):Board{const b=blank();
 b.devices.push({...make(kind,0),id:'x',name:'X',modelKey:model,net,disabled} as Device,{...make('switch',1),id:'oob',name:'OOB'} as Device,
  {...make('router',2),id:'mr',name:'MGMT-RTR',modelKey:'c8300-2n2s-4t2x',net:{ifaces:{Cu1:{ip:'10.0.0.1',mask:'255.255.255.0'},Cu2:{ip:'10.9.0.1',mask:'255.255.255.0'}}}} as Device,
  {...make('server',3),id:'t',name:'TFTP',net:{host:{mode:'static',ip:'10.9.0.10',mask:'255.255.255.0',gateway:'10.9.0.1'},services:{tftp:{enabled:true}}}} as Device);
 b.cables.push(cab('m','x','Mgmt0','oob','Cu1'),cab('r','mr','Cu1','oob','Cu2'),cab('s','t','Cu1','mr','Cu2'));return b;}
const tftp=(b:Board,vrf?:string)=>createNetRuntime().request(b,'x',{app:'tftp',target:'10.9.0.10',...(vrf?{vrf}:{})} as never);

test('Cumulus / NVUE: eth0 (ifaces.Mgmt0 + gateway) is in the mgmt VRF and NVUE services use it by default — TFTP to a server behind the management router works',()=>{
 const b=oob('sn5600','switch',{ifaces:{Mgmt0:{ip:'10.0.0.5',mask:'255.255.255.0',gateway:'10.0.0.1'} as never}});
 const r=tftp(b);assert.ok(r.app.ok,r.output.join(' | '));assert.ok(r.events.some(e=>e.device==='x'&&/10\.0\.0\.5 → 10\.9\.0\.10/.test(e.summary)),'sourced from eth0');
 const off=oob('sn5600','switch',{ifaces:{Mgmt0:{ip:'10.0.0.5',mask:'255.255.255.0'} as never}});assert.equal(tftp(off).app.ok,false,'no gateway: the remote subnet is unreachable');
 const down=oob('sn5600','switch',{ifaces:{Mgmt0:{ip:'10.0.0.5',mask:'255.255.255.0',gateway:'10.0.0.1'} as never}},['Mgmt0']);assert.equal(tftp(down).app.ok,false,'eth0 shut');});

test('IOS-XE: Gi0/0 is in Mgmt-vrf — without `vrf Mgmt-vrf` the global table has no route (with a hint); with it the transfer and `ping vrf` work',()=>{
 const b=oob('c9300-48p','switch',{mgmt:{ip:'10.0.0.5',mask:'255.255.255.0',gateway:'10.0.0.1'}} as never);
 const no=tftp(b);assert.equal(no.app.ok,false);assert.match(no.app.summary,/reachable only in the management VRF \(Mgmt-vrf\)/);
 assert.ok(tftp(b,'Mgmt-vrf').app.ok);assert.ok(createNetRuntime().ping(b,'x','10.9.0.10',{count:3,vrf:'management'}).ok);
 const nx=oob('nexus-9336c-fx2','switch',{mgmt:{ip:'10.0.0.5',mask:'255.255.255.0',gateway:'10.0.0.1'}} as never);assert.match(tftp(nx).app.summary,/\(management\)/);assert.ok(tftp(nx,'management').app.ok);});

test('Junos (mgmt_junos) / EOS (vrf MGMT) keep management separate (explicit VRF, with a hint); with the port in the default table the management gateway becomes the last-resort route',()=>{
 const j=oob('ex4400-48p','switch',{mgmt:{ip:'10.0.0.5',mask:'255.255.255.0',gateway:'10.0.0.1'}} as never);assert.match(tftp(j).app.summary,/\(mgmt_junos\)/);assert.ok(tftp(j,'mgmt_junos').app.ok);
 const jd=oob('ex4400-48p','switch',{mgmt:{ip:'10.0.0.5',mask:'255.255.255.0',gateway:'10.0.0.1',vrf:'default'}} as never);const rt=createNetRuntime();
 const d=rt.routes(jd,'x').find(r=>r.prefix==='0.0.0.0');assert.equal(d?.nextHop,'10.0.0.1');assert.equal(d?.iface,'em0');assert.ok(tftp(jd).app.ok,'em0 in inet.0: plain request');
 const e=oob('arista-720xp-48zc2','switch',{mgmt:{ip:'10.0.0.5',mask:'255.255.255.0',gateway:'10.0.0.1'}} as never);assert.equal(tftp(e).app.ok,false);assert.ok(tftp(e,'MGMT').app.ok);});
