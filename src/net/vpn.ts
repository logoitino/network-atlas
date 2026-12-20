/* Site-to-site VPN model (IPsec VTI / policy-based, WireGuard). Pure configuration matching here; the engine adds the
   underlay reachability probe (IKE UDP 500/4500, WireGuard UDP) and does the actual encapsulation hop by hop. */
import type {Board,Device} from '../board.ts';
import type {IpsecTunnel,WgIface,NetPrefix} from './types.ts';
import {isIp,sameNet} from './ip.ts';
import {deviceOnline} from '../hardware.ts';

export const ipsecOf=(d:Device):IpsecTunnel[]=>((d.net as {vpn?:{ipsec?:IpsecTunnel[]}}|undefined)?.vpn?.ipsec)??[];
export const wgOf=(d:Device):WgIface[]=>((d.net as {vpn?:{wireguard?:WgIface[]}}|undefined)?.vpn?.wireguard)??[];
const ownsIp=(d:Device,ip:string)=>Object.values(d.net?.ifaces??{}).some(f=>(f as {ip?:string}).ip===ip)||Object.values(d.net?.svis??{}).some(f=>f.ip===ip)||Object.values(d.net?.loopbacks??{}).some(f=>f.ip===ip);
export const ownerOfIp=(b:Board,ip:string)=>b.devices.find(d=>ownsIp(d,ip));
/** Local tunnel endpoint address: 'ip:<addr>', an interface/port slot, else the outside (WAN) interface. */
export function localIpOf(d:Device,local?:string):string|undefined{
 if(local?.startsWith('ip:'))return local.slice(3);if(local&&isIp(local))return local;
 const loM=local?.match(/^lo(?:opback)?(\d+)$/i);if(loM){const lo=d.net?.loopbacks?.[loM[1]];return lo&&!lo.shutdown?lo.ip:undefined;}
 const ifs=d.net?.ifaces??{};if(local){if((d.disabled??[]).includes(local))return undefined;const f=(ifs as Record<string,{ip?:string;shutdown?:boolean}>)[local];return f&&!f.shutdown?f.ip:undefined;}
 const out=Object.entries(ifs).find(([p,f])=>!(d.disabled??[]).includes(p)&&!(f as {shutdown?:boolean}).shutdown&&(f as {nat?:string;ip?:string}).nat==='outside'&&(f as {ip?:string}).ip)?.[1] as {ip?:string}|undefined;
 return out?.ip??(Object.entries(ifs).find(([p,f])=>!(d.disabled??[]).includes(p)&&!(f as {shutdown?:boolean}).shutdown&&(f as {ip?:string}).ip)?.[1] as {ip?:string}|undefined)?.ip;}
const inNets=(ip:string,nets:NetPrefix[])=>nets.some(n=>isIp(n.prefix)&&isIp(n.mask)&&sameNet(ip,n.prefix,n.mask));
const sameSet=(a:NetPrefix[],b:NetPrefix[])=>a.length===b.length&&a.every(x=>b.some(y=>y.prefix===x.prefix&&y.mask===x.mask));
export const inPrefixList=(ip:string,list:string[])=>list.some(c=>{const [p,l]=c.split('/');const n=Number(l??32);if(!isIp(p))return false;const m=n===0?'0.0.0.0':[0,8,16,24].map(s=>((0xffffffff<<(32-n))>>>(24-s))&255).join('.');return sameNet(ip,p,m);});

export type IpsecMatch={peerDev?:Device;peerT?:IpsecTunnel;reason?:string;localIp?:string;natT?:boolean};
/** Phase-1/phase-2 configuration check. `seenAs`: our address as the peer sees it (after NAT), when probed. */
export function ipsecMatch(b:Board,d:Device,t:IpsecTunnel,seenAs?:string):IpsecMatch{
 const localIp=localIpOf(d,t.local);if(t.shutdown)return {reason:'tunnel administratively down',localIp};if(!localIp)return {reason:'no local address for the tunnel',localIp};
 const peerDev=ownerOfIp(b,t.peer);if(!peerDev)return {reason:`no IKE response from ${t.peer} (no such peer)`,localIp};
 if(!deviceOnline(peerDev))return {reason:`peer ${t.peer} does not answer (powered off)`,localIp};
 const cands=ipsecOf(peerDev).filter(x=>!x.shutdown&&(x.peer===localIp||x.peer===seenAs));
 if(!cands.length)return {reason:`${peerDev.name} has no IPsec peer configured for ${seenAs??localIp} — IKE_SA_INIT is rejected (NO_PROPOSAL_CHOSEN / peer not found)`,peerDev,localIp};
 const p=cands[0];
 const tEnc=t.encap??'ipsec',pEnc=p.encap??'ipsec';
 if((tEnc==='gre')!==(pEnc==='gre'))return {reason:'GRE vs IPsec protection mismatch: one tunnel end has IPsec protection enabled and the peer does not',peerDev,peerT:p,localIp};
 if(tEnc==='gre'&&pEnc==='gre')return {peerDev,peerT:p,localIp,...(seenAs&&seenAs!==localIp?{natT:true}:{})};
 if(p.ike.version!==t.ike.version)return {reason:`IKE version mismatch (IKEv${t.ike.version} vs IKEv${p.ike.version})`,peerDev,peerT:p,localIp};
 if(String(p.ike.enc)!==String(t.ike.enc)||String(p.ike.hash)!==String(t.ike.hash)||String(p.ike.dh)!==String(t.ike.dh))return {reason:`phase 1 proposal mismatch (${t.ike.enc}/${t.ike.hash}/DH${t.ike.dh} vs ${p.ike.enc}/${p.ike.hash}/DH${p.ike.dh}) — NO_PROPOSAL_CHOSEN`,peerDev,peerT:p,localIp};
 if(p.psk!==t.psk)return {reason:'pre-shared key mismatch — IKE authentication failed (AUTHENTICATION_FAILED)',peerDev,peerT:p,localIp};
 if(String(p.esp.enc)!==String(t.esp.enc)||String(p.esp.hash)!==String(t.esp.hash)||String(p.esp.pfs??'')!==String(t.esp.pfs??''))return {reason:`phase 2 (ESP) proposal mismatch (${t.esp.enc}/${t.esp.hash}${t.esp.pfs?`/PFS ${t.esp.pfs}`:''} vs ${p.esp.enc}/${p.esp.hash}${p.esp.pfs?`/PFS ${p.esp.pfs}`:''})`,peerDev,peerT:p,localIp};
 if((t.kind==='policy'||p.kind==='policy')&&!(sameSet(t.localNets,p.remoteNets)&&sameSet(t.remoteNets,p.localNets)))return {reason:'phase 2 traffic selectors do not mirror (local/remote networks differ) — TS_UNACCEPTABLE',peerDev,peerT:p,localIp};
 return {peerDev,peerT:p,localIp,...(seenAs&&seenAs!==localIp?{natT:true}:{})};}
/** Does inner traffic src→dst belong to this policy-based tunnel? */
export const policyMatches=(t:IpsecTunnel,src:string|undefined,dst:string)=>t.kind==='policy'&&inNets(dst,t.remoteNets)&&(!src||inNets(src,t.localNets));
/** ESP + outer IP overhead (bytes) for the negotiated transform; +8 B UDP when NAT-T encapsulates. */
export function espOverhead(t:IpsecTunnel,natT=false):number{
 if(t.encap==='gre')return 24;
 const e=String(t.esp.enc).toLowerCase(),h=String(t.esp.hash).toLowerCase();
 const gcm=/gcm/.test(e),iv=gcm?8:/3des|des/.test(e)?8:16,icv=gcm?16:/sha(2-)?512/.test(h)?32:/sha(2-)?384/.test(h)?24:/sha(2-)?256/.test(h)?16:12,pad=gcm?2:8;
 return 20+8+iv+icv+2+pad+(natT?8:0)+(t.encap==='gre-ipsec'?(t.esp.mode==='transport'?4:24):0);}

export type WgMatch={peerDev?:Device;peerIf?:WgIface;peerEntry?:WgIface['peers'][number];reason?:string;endpoint?:string;port?:number};
/** WireGuard: keys must pair up both ways; at least one side needs the other's endpoint. */
export function wgMatch(b:Board,d:Device,w:WgIface,peer:WgIface['peers'][number]):WgMatch{
 // find the device whose WireGuard interface owns this peer's public key
 for(const x of b.devices){if(x.id===d.id)continue;for(const pw of wgOf(x)){if(pw.publicKey!==peer.publicKey)continue;
  const back=pw.peers.find(q=>q.publicKey===w.publicKey);
  if(!back)return {peerDev:x,peerIf:pw,reason:`${x.name} has no peer with our public key — handshake initiation is silently dropped`};
  if(!deviceOnline(x))return {peerDev:x,peerIf:pw,reason:`${x.name} is powered off — no handshake response`};
  const ep=peer.endpoint??back.endpoint;if(!ep)return {peerDev:x,peerIf:pw,peerEntry:back,reason:'no endpoint on either side — nobody can initiate the handshake'};
  const [epIp,epPort]=(peer.endpoint??'').split(':');const toPeer=!!peer.endpoint;
  if(toPeer){if(ownerOfIp(b,epIp)?.id!==x.id)return {peerDev:x,peerIf:pw,peerEntry:back,reason:`endpoint ${peer.endpoint} is not ${x.name} — handshake initiation goes unanswered`};
   if(epPort&&Number(epPort)!==pw.listenPort)return {peerDev:x,peerIf:pw,peerEntry:back,reason:`endpoint port ${epPort} but ${x.name} listens on UDP ${pw.listenPort}`};}
  return {peerDev:x,peerIf:pw,peerEntry:back,endpoint:toPeer?epIp:undefined,port:toPeer?Number(epPort||pw.listenPort):undefined};}}
 return {reason:'no WireGuard interface with that public key — the handshake initiation is never answered'};}
