/* v28b: PAT entry reuse after a WAN switch, static-route withdraw (in net-qa-final), VXLAN L2 stretch with MTU overhead,
   MLAG dual-active host LAG + peer-link failure, Wi-Fi on gateways with built-in radios. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createNetRuntime} from '../src/net/engine.ts';
import {buildCtx,hasRadio} from '../src/net/topology.ts';
import {newLab,place,cable,type Lab} from './scenario-net-kit.ts';
import type {Device} from '../src/board.ts';

const dev=(L:Lab,id:string)=>L.b.devices.find(d=>d.id===id)!;
const setNet=(L:Lab,id:string,n:Partial<NonNullable<Device['net']>>&Record<string,unknown>)=>{const d=dev(L,id);d.net={...(d.net??{}),...n} as never;};
const host=(L:Lab,id:string,ip:string,gw?:string)=>setNet(L,id,{host:{mode:'static',ip,mask:'255.255.255.0',...(gw?{gateway:gw}:{})}});

test('PAT: after a WAN switch a stale translation on the old WAN address is not reused — a new one is built on the new WAN',()=>{
 const L=newLab();place(L,'router','R1','c8300');place(L,'router','ISP','c8300');place(L,'switch','SW','c9300-48p');place(L,'workstation','PC','optiplex-7010t');
 cable(L,'r1','Cu1','isp','Cu1');cable(L,'r1','Cu2','isp','Cu2');cable(L,'r1','Cu3','sw','Cu1');cable(L,'pc','Cu1','sw','Cu2');
 const M='255.255.255.254';setNet(L,'isp',{ifaces:{Cu1:{ip:'10.0.0.1',mask:M},Cu2:{ip:'10.0.0.3',mask:M}},loopbacks:{'0':{ip:'8.8.8.8',mask:'255.255.255.255'}}});
 const acl={'1':{type:'standard',rules:[{seq:10,action:'permit',src:'192.168.1.0',srcWild:'0.0.0.255'}]}};
 const r1=(wan:'Cu1'|'Cu2')=>setNet(L,'r1',{ifaces:{Cu1:{ip:'10.0.0.0',mask:M,nat:'outside'},Cu2:{ip:'10.0.0.2',mask:M,nat:'outside'},Cu3:{ip:'192.168.1.1',mask:'255.255.255.0',nat:'inside'}},acls:acl,
  nat:{overload:{acl:'1',iface:wan}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:wan==='Cu1'?'10.0.0.1':'10.0.0.3'}]} as never);
 host(L,'pc','192.168.1.10','192.168.1.1');r1('Cu1');const rt=createNetRuntime();
 assert.ok(rt.ping(L.b,'pc','8.8.8.8',{count:3}).ok);assert.ok(rt.natTranslations!(L.b,'r1').some(t=>t.insideGlobal.startsWith('10.0.0.0:')));
 r1('Cu2'); // WAN failover to the second uplink
 const p=rt.ping(L.b,'pc','8.8.8.8',{count:3});assert.ok(p.ok,p.output.join(' | '));assert.ok(rt.natTranslations!(L.b,'r1').some(t=>t.insideGlobal.startsWith('10.0.0.2:')),'new translation on the new WAN address');});

/** Two Arista leaves, routed underlay /31 + loopbacks, hosts in VLAN 10 on each side (same subnet), VXLAN VNI 10010. */
function vxLab(opts:{vxlan?:boolean;mtu?:number}={}):Lab{
 const L=newLab();place(L,'switch','L1','arista-720xp-48zc2');place(L,'switch','L2','arista-720xp-48zc2');place(L,'workstation','H1','optiplex-7010t');place(L,'workstation','H2','optiplex-7010t');
 cable(L,'l1','Cu48','l2','Cu48');cable(L,'h1','Cu1','l1','Cu1');cable(L,'h2','Cu1','l2','Cu1');
 for(const [id,me,peer,lo,plo] of [['l1','10.1.0.0','10.1.0.1','1.1.1.1','2.2.2.2'],['l2','10.1.0.1','10.1.0.0','2.2.2.2','1.1.1.1']] as const){
  setNet(L,id,{ipRouting:true,vlans:{'10':'APP'},ifaces:{Cu48:{routed:true,ip:me,mask:'255.255.255.254',...(opts.mtu?{mtu:opts.mtu}:{})}},loopbacks:{'1':{ip:lo,mask:'255.255.255.255'}},routes:[{prefix:plo,mask:'255.255.255.255',nextHop:peer}],
   ...(opts.vxlan===false?{}:{eos:{vxlan:{src:'Loopback1',vlanVni:{'10':10010},vrfVni:{},flood:[plo]}}})});
  dev(L,id).portProfiles={...dev(L,id).portProfiles,Cu1:{mode:'access',vlan:10}};}
 host(L,'h1','10.10.0.11');host(L,'h2','10.10.0.12');return L;}

test('VXLAN: VLAN 10 stretched between VTEPs over the routed underlay (VNI 10010); +50 B overhead needs underlay MTU; no VXLAN → no L2 path',()=>{
 const L=vxLab(),rt=createNetRuntime();const r=rt.ping(L.b,'h1','10.10.0.12',{count:3});assert.ok(r.ok,r.output.join(' | '));
 assert.ok(r.events.some(e=>/VXLAN VNI 10010 1\.1\.1\.1 → 2\.2\.2\.2/.test(e.summary)),'encapsulated hop shown');
 assert.ok(rt.macTable(L.b,'l1').some(m=>/^Vx1 \(/.test(m.port)),'remote MACs learned behind the VTEP');
 const big=rt.ping(L.b,'h1','10.10.0.12',{size:1472,df:true,count:2});assert.equal(big.ok,false);assert.ok(big.events.some(e=>/exceeds the underlay MTU 1500/.test(e.reason??'')));
 const J=vxLab({mtu:9214});assert.ok(createNetRuntime().ping(J.b,'h1','10.10.0.12',{size:1472,df:true,count:3}).ok,'jumbo underlay carries full-size frames');
 assert.equal(createNetRuntime().ping(vxLab({vxlan:false}).b,'h1','10.10.0.12',{count:2}).ok,false);});

/** MLAG pair A/B (peer-link Po1000 on Cu47+Cu48), host bundled LACP across both (mlag 10 on Po10). */
function mlagLab(peerLinkUp=true){
 const L=newLab();place(L,'switch','A','arista-720xp-48zc2');place(L,'switch','B','arista-720xp-48zc2');place(L,'server','S','r760');place(L,'workstation','PC','optiplex-7010t');
 cable(L,'a','Cu47','b','Cu47');cable(L,'a','Cu48','b','Cu48');cable(L,'s','Cu1','a','Cu1');cable(L,'s','Cu2','b','Cu1');cable(L,'pc','Cu1','b','Cu2');
 for(const id of ['a','b']){setNet(L,id,{vlans:{'10':'APP'},ifaces:{Cu47:{channelGroup:{id:1000,mode:'active'}},Cu48:{channelGroup:{id:1000,mode:'active'}},Cu1:{channelGroup:{id:10,mode:'active'}}},
  eos:{mlag:{domain:'MLAG1',peerLink:'Port-Channel1000'},mlagIds:{'Port-Channel10':10}}});const d=dev(L,id);d.portProfiles={...d.portProfiles,Cu1:{mode:'access',vlan:10},Cu2:{mode:'access',vlan:10},Cu47:{mode:'trunk',allowed:[10]},Cu48:{mode:'trunk',allowed:[10]}};
  if(!peerLinkUp)d.disabled=['Cu47','Cu48'];}
 setNet(L,'s',{ifaces:{Cu1:{channelGroup:{id:1,mode:'active'}},Cu2:{channelGroup:{id:1,mode:'active'}}}});host(L,'s','10.10.0.20');host(L,'pc','10.10.0.30');return L;}

test('MLAG: a host LACP bundle split across the MLAG pair is one active-active Port-Channel; peer-link down → the secondary disables its MLAG ports',()=>{
 const L=mlagLab();const c=buildCtx(L.b);const po=c.links.find(l=>l.members&&(l.a.dev.id==='s'||l.b.dev.id==='s'))!;
 assert.ok(po,'bundle formed');assert.equal(po.members!.length,2,'both members active (dual-active)');
 const ch=c.channels.filter(x=>x.id===10||x.dev==='s');assert.ok(ch.every(x=>x.up),JSON.stringify(ch.map(x=>[x.dev,x.id,x.up])));
 assert.ok(createNetRuntime().ping(L.b,'pc','10.10.0.20',{count:3}).ok);
 const D=mlagLab(false);const c2=buildCtx(D.b);const sec=c2.links.find(l=>(l.a.dev.id==='b'&&l.a.port==='Cu1')||(l.b.dev.id==='b'&&l.b.port==='Cu1'));
 assert.ok(sec&&!sec.up&&/MLAG peer-link down: secondary .* disables its MLAG interfaces/.test(sec.reason),sec?.reason);
 const s=c2.links.find(l=>(l.a.dev.id==='s'||l.b.dev.id==='s')&&l.up);assert.ok(s,'host keeps forwarding through the primary');});

test('Wi-Fi on a UniFi gateway with built-in radios (UDR7): clients associate, get DHCP and reach the gateway',()=>{
 const L=newLab();place(L,'router','GW','udr7');place(L,'workstation','LAP','optiplex-7010t');const gw=dev(L,'gw');assert.ok(hasRadio(gw),'UDR7 has Wi-Fi radios in its datasheet');
 setNet(L,'gw',{ifaces:{Cu1:{ip:'192.168.1.1',mask:'255.255.255.0',nat:'inside'}},ssids:[{name:'Home',vlan:1,security:'wpa2',psk:'S3cret-Pass'}],dhcpPools:[{name:'LAN',network:'192.168.1.0',mask:'255.255.255.0',gateway:'192.168.1.1'}]} as never);
 setNet(L,'lap',{host:{mode:'dhcp'},wifi:{ssid:'Home',psk:'S3cret-Pass'}} as never);
 const rt=createNetRuntime();const r=rt.dhcpRenew(L.b,'lap');assert.ok(r.result.ok,r.result.output.join(' | '));assert.equal(r.board.devices.find(d=>d.id==='lap')!.net!.lease!.gateway,'192.168.1.1');
 assert.ok(rt.ping(r.board,'lap','192.168.1.1',{count:3}).ok);
 setNet(L,'lap',{host:{mode:'dhcp'},wifi:{ssid:'Home',psk:'wrong'}} as never);assert.equal(createNetRuntime().dhcpRenew(L.b,'lap').result.ok,false,'wrong PSK: no association');});
