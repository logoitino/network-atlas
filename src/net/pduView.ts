/* Packet Tracer's "Inbound PDU Details" / "Outbound PDU Details", made to teach: the frame as it arrived at a device, the
   frame as it left, and a plain list of what this device changed (TTL, MAC rewrite, VLAN tag). The inbound frame is the one
   the previous hop put on the wire toward this device, so nothing is invented: both sides come from recorded events. */
import type {SimEvent} from './types.ts';

export type Header={layer:string;fields:[string,string][]};
export type PduSides={inbound?:Header[];outbound?:Header[];changes:string[];from?:string;
 /** a later event at this same device carries the same packet on (a router's receive is followed by its send) */continues?:boolean;
 /** a later event at this same device drops the same packet (e.g. while ARP resolves the next hop) */thenDrops?:boolean;dropReason?:string};

const LEAVES=new Set<SimEvent['action']>(['send','forward','reply','flood']);

const get=(hs:readonly Header[]|undefined,layer:RegExp,name:string)=>hs?.find(h=>layer.test(h.layer))?.fields.find(([k])=>k===name)?.[1];
/** Identity of one packet across hops: the same ICMP id/seq, TCP/UDP ports or ARP question, and at least one IP address
    unchanged (NAT may rewrite the other). Two frames with the same identity are the same packet on two links. */
function samePacket(a:readonly Header[]|undefined,b:readonly Header[]|undefined):boolean{
 if(!a?.length||!b?.length)return false;
 const arp=(h:readonly Header[])=>['Opcode','Sender IP','Target IP'].map(k=>get(h,/^ARP$/,k)).join('|');
 if(a.some(h=>h.layer==='ARP')||b.some(h=>h.layer==='ARP'))return a.some(h=>h.layer==='ARP')&&b.some(h=>h.layer==='ARP')&&arp(a)===arp(b);
 const l4=(h:readonly Header[])=>[get(h,/^ICMP(v6)?$/,'Type'),get(h,/^ICMP(v6)?$/,'Identifier'),get(h,/^ICMP(v6)?$/,'Sequence'),get(h,/^ICMPv6$/,'Target address'),get(h,/^(TCP|UDP)$/,'Source port'),get(h,/^(TCP|UDP)$/,'Destination port'),get(h,/^TCP$/,'Sequence number')].join('|');
 const ip=(h:readonly Header[])=>[get(h,/^IPv4$/,'Source IP')??get(h,/^IPv6$/,'Source'),get(h,/^IPv4$/,'Destination IP')??get(h,/^IPv6$/,'Destination')];
 const [as,ad]=ip(a),[bs,bd]=ip(b);if(!(as||ad))return false;
 if(as===bs&&ad===bd)return l4(a)===l4(b);
 /* link-local multicast / broadcast (routing and FHRP hellos) is never routed or NATed: two routers' hellos to one group are
    two packets, not one packet translated */
 if(/^224\.0\.0\.|^255\.255\.255\.255$/.test(ad??'')||/^224\.0\.0\.|^255\.255\.255\.255$/.test(bd??''))return false;
 /* exactly one address differs: NAT / PAT may also have rewritten the ICMP identifier or a port, so match on what it keeps */
 if(as===bs||ad===bd){const keep=(h:readonly Header[])=>[get(h,/^ICMP(v6)?$/,'Type'),get(h,/^ICMP(v6)?$/,'Sequence'),get(h,/^TCP$/,'Sequence number'),h.some(x=>x.layer==='TCP')?'tcp':h.some(x=>x.layer==='UDP')?'udp':''].join('|');return keep(a)===keep(b);}
 return false;
}

/** The frame that reached `events[idx].device` carrying this same packet: the latest earlier event that sent it toward this
    device. A PDU this device creates (an ARP request, an echo reply, a new TCP segment) has no inbound frame. */
export function inboundOf(events:readonly SimEvent[],idx:number):SimEvent|undefined{
 const e=events[idx];if(!e)return undefined;
 for(let j=idx-1;j>=0;j--){const p=events[j];if(p.nextDevice===e.device&&p.device!==e.device&&p.kind===e.kind&&samePacket(p.headers,e.headers))return p;}
 return undefined;
}

export function pduSides(events:readonly SimEvent[],idx:number):PduSides{
 const e=events[idx];if(!e)return {changes:[]};
 const prev=inboundOf(events,idx);
 const leaves=LEAVES.has(e.action)&&Boolean(e.nextDevice||e.action==='send'||e.action==='reply');
 /* a drop or a receive records the frame exactly as it arrived */
 /* inbound = the frame on the wire as the previous hop sent it; a drop or receive with no recorded previous hop shows its own copy */
 const inbound=prev?.headers??(!leaves?e.headers:undefined);
 const outbound=leaves?e.headers:undefined;
 let continues=false,thenDrops=false,dropReason='';
 if(e.action==='receive')for(let k=idx+1;k<events.length&&k-idx<=80;k++){const n=events[k];if(n.device!==e.device||n.kind!==e.kind)continue;
  if(LEAVES.has(n.action)&&samePacket(inbound,n.headers)){continues=true;break;}if(n.action==='drop'&&samePacket(inbound,n.headers??inbound)){thenDrops=true;dropReason=n.reason??'';break;}}
 return {...(inbound?{inbound}:{}),...(outbound?{outbound}:{}),changes:inbound&&outbound?fieldChanges(inbound,outbound):[],...(prev?{from:prev.device}:{}),...(continues?{continues}:{}),...(thenDrops?{thenDrops,...(dropReason?{dropReason}:{})}:{})};
}

const field=(hs:readonly Header[],layerRe:RegExp,name:string)=>hs.find(h=>layerRe.test(h.layer))?.fields.find(([k])=>k===name)?.[1];
const vid=(hs:readonly Header[])=>field(hs,/802\.1Q/,'VID');

/** What the device changed between the inbound and outbound frame, in words a learner can follow. */
export function fieldChanges(inb:readonly Header[],out:readonly Header[]):string[]{
 const ch:string[]=[];
 const ttlI=field(inb,/^IPv4$/,'TTL'),ttlO=field(out,/^IPv4$/,'TTL');
 if(ttlI&&ttlO&&ttlI!==ttlO)ch.push(`TTL ${ttlI} → ${ttlO}: a router decrements TTL by one at every hop, so a looping packet dies instead of circling forever.`);
 const hlI=field(inb,/^IPv6$/,'Hop limit'),hlO=field(out,/^IPv6$/,'Hop limit');
 if(hlI&&hlO&&hlI!==hlO)ch.push(`Hop limit ${hlI} → ${hlO}: IPv6's TTL, decremented by one at every router.`);
 const l2=/^Ethernet/;
 const sI=field(inb,l2,'Source MAC'),sO=field(out,l2,'Source MAC'),dI=field(inb,l2,'Destination MAC'),dO=field(out,l2,'Destination MAC');
 if(sI&&sO&&sI!==sO)ch.push(`Source MAC ${sI} → ${sO}: the frame is rebuilt for the next link, so it now comes from this device's own interface.`);
 if(dI&&dO&&dI!==dO)ch.push(`Destination MAC ${dI} → ${dO}: addressed to the next hop on the outgoing link (found with ARP or IPv6 neighbor discovery).`);
 const vI=vid(inb),vO=vid(out);
 if(!vI&&vO)ch.push(`802.1Q tag added (VLAN ${vO}): the frame leaves on a trunk, so it carries its VLAN number.`);
 else if(vI&&!vO)ch.push(`802.1Q tag removed (was VLAN ${vI}): the frame leaves on an access port, which sends untagged frames.`);
 else if(vI&&vO&&vI!==vO)ch.push(`VLAN tag ${vI} → ${vO}.`);
 const srcI=field(inb,/^IPv4$/,'Source IP')??field(inb,/^IPv4$/,'Source'),srcO=field(out,/^IPv4$/,'Source IP')??field(out,/^IPv4$/,'Source');
 if(srcI&&srcO&&srcI!==srcO)ch.push(`Source IP ${srcI} → ${srcO}: NAT translated the address.`);
 const dstI=field(inb,/^IPv4$/,'Destination IP')??field(inb,/^IPv4$/,'Destination'),dstO=field(out,/^IPv4$/,'Destination IP')??field(out,/^IPv4$/,'Destination');
 if(dstI&&dstO&&dstI!==dstO)ch.push(`Destination IP ${dstI} → ${dstO}: NAT translated the address.`);
 const idI=field(inb,/^ICMP$/,'Identifier'),idO=field(out,/^ICMP$/,'Identifier');
 if(idI&&idO&&idI!==idO)ch.push(`ICMP identifier ${idI} → ${idO}: PAT tells many inside hosts' pings apart by their identifier, the way it uses ports for TCP and UDP.`);
 for(const L of ['TCP','UDP'])for(const k of ['Source port','Destination port']){const a=field(inb,new RegExp(`^${L}$`),k),b=field(out,new RegExp(`^${L}$`),k);if(a&&b&&a!==b)ch.push(`${L} ${k.toLowerCase()} ${a} → ${b}: PAT translated the port.`);}
 return ch;
}
