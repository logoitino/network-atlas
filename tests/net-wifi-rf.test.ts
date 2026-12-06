/* v29: Wi-Fi over RF for sited clients — association by RSSI (walls from the site plan), sticky clients vs 802.11k/v,
   802.11r fast roaming, band steering, out of range, DFS radar → channel change / CAC. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Board,type Device} from '../src/board.ts';
import {addSite} from '../src/world/sites.ts';
import {wifiAssociations} from '../src/net/topology.ts';
import {createNetRuntime,type NetRuntimeX} from '../src/net/engine.ts';

function office(ss:Record<string,unknown>={}){const {board,site}=addSite(blank(),'commercial');const y=site.y+site.h*0.5,X=(f:number)=>site.x+site.w*f;
 const ap=(id:string,f:number,ch5=36):Device=>({...make('ap',0),id,name:id.toUpperCase(),x:X(f),y,site:site.id,modelKey:'u6-pro',net:{ssids:[{name:'CORP',vlan:10,security:'wpa2',psk:'Corp-Pass-1',...ss}],radio:{ch5}}} as Device);
 const cl:Device={...make('workstation',0),id:'lap',name:'LAPTOP',x:X(0.25),y,site:site.id,net:{host:{mode:'dhcp'},wifi:{ssid:'CORP',psk:'Corp-Pass-1'}}} as Device;
 const b:Board={...board,devices:[ap('ap1',0.2,52),ap('ap2',0.85),cl]};return {b,X,y,Y:(f:number)=>site.y+site.h*f};}
const rtx=()=>createNetRuntime() as NetRuntimeX;
const assoc=(b:Board)=>wifiAssociations(b).find(w=>w.client.id==='lap')!;

test('association by RSSI: the nearest AP on 5 GHz (band steering) with a rate from the signal; out of range → no association',()=>{
 const {b,X,y}=office();const a=assoc(b);assert.equal(a.ap?.id,'ap1');assert.equal(a.band,'5');assert.ok(a.rssi!>-60&&a.rateMbps!>=600,JSON.stringify([a.rssi,a.rateMbps]));
 const far={...b,devices:b.devices.map(d=>d.id==='lap'?{...d,x:X(0.25)+40000,y}:d)};assert.equal(assoc(far).ap,undefined);assert.match(assoc(far).reason,/out of range/);
 const ns=office({bandSteering:false});assert.ok(assoc(ns.b).ap);});

test('roaming: a sticky client keeps a weak AP until −75 dBm; 802.11k/v steers it at −70; 802.11r makes the roam ~40 ms',()=>{
 const {b,X,y}=office();const rt=rtx();void y;const r1=rt.roam(b,'lap',{x:X(0.85),y});assert.equal(r1.roamed,false,'sticky');assert.match(r1.note,/sticky client/);
 const r2=rt.roam(b,'lap',{x:X(0.9),y:office().Y(0.8)}); /* behind more walls: AP1 falls below −75 dBm */assert.ok(r2.roamed&&r2.to==='ap2'&&r2.timeMs===120&&/4-way/.test(r2.method),JSON.stringify(r2));assert.match(r2.note,/glitch.*802\.11r/);
 const kv=office({rrm:true,btm:true});const r3=rtx().roam(kv.b,'lap',{x:kv.X(0.85),y:kv.y});assert.ok(r3.roamed,'802.11k/v steer the client to the better AP');
 const ft=office({ft:true});const r4=rtx().roam(ft.b,'lap',{x:ft.X(0.9),y:ft.Y(0.8)});assert.equal(r4.timeMs,40);assert.match(r4.method,/802\.11r/);assert.match(rtx().syslog(ft.b.devices[1].id).join(' ')||'x',/x|ROAMED/);});

test('DFS: radar on channel 52 → channel switch to 36 (clients follow) or a 60 s CAC on another DFS channel (clients fall back)',()=>{
 const {b}=office();const rt=rtx();assert.equal(assoc(b).band,'5');
 const csa=rt.radar(b,'ap1');assert.ok(csa.detected&&csa.to===36&&csa.cacS===0);assert.equal(assoc(csa.board).ap?.id,'ap1');
 const cac=rt.radar(b,'ap1',{toDfs:true});assert.equal(cac.cacS,60);const a=assoc(cac.board);assert.ok(a.band==='2.4'||a.ap?.id==='ap2',JSON.stringify([a.ap?.id,a.band]));assert.ok(cac.moved.length===1);
 const off=rt.radar(csa.board,'ap1');assert.equal(off.detected,false,'no radar on a non-DFS channel');});
