/* "Challenge me" (Packet Tracer parity, our way): before you read the answer, predict what this device does with the PDU
   and which layer made the decision. Every answer is taken from the recorded event itself (its action, its device, its
   reason), so the quiz can never disagree with the simulation. */
import type {SimEvent} from '../net/types.ts';

export type ChoiceId='forward'|'flood'|'drop'|'receive'|'reply'|'send'|'learn';
export type Challenge={id:string;prompt:string;choices:{id:string;label:string}[];answer:string;explain:string};

export const ACTION_TEXT:Record<ChoiceId,string>={
 forward:'Forwards it out one port toward the destination',
 flood:'Floods it out every port in the VLAN except the one it came in on',
 drop:'Drops it — the PDU goes no further',
 receive:'Takes it in — it is addressed to this device (its IP, a broadcast, or a multicast group it listens to)',
 reply:'Answers it',
 send:'Creates and sends it — the PDU starts here',
 learn:'Records the sender in its table and goes on',
};

export type DeviceRole='switch'|'router'|'host'|'firewall'|'other';
/** What the recorded event tells us beyond its action: the packet arrived from another device (transit) or carries on from
    this device in a later event (a router's receive is followed by its send). */
export type EventContext={routed?:boolean;transit?:boolean;continues?:boolean;thenDrops?:boolean;/** the later drop's reason, for a receive that is dropped afterwards */dropReason?:string};

/** The answer to "what does this device do with it": a router's receive-then-send of a packet that is not its own is a forward. */
/** control-plane hellos are link-local: never routed, so a receive or send of one is never a forward */
const CONTROL=/^(STP|CDP|LLDP|LACP|VTP|ISIS|RIP|EIGRP|OSPF|OSPFv3|HSRP|VRRP)$/;
export function effectiveAction(e:Pick<SimEvent,'action'>&{kind?:string},cx:EventContext={}):ChoiceId{
 const a=(e.action in ACTION_TEXT?e.action:'forward') as ChoiceId;if(e.kind&&CONTROL.test(e.kind))return a;
 if(a==='send'&&cx.transit)return 'forward';
 if(a==='receive'&&cx.continues)return 'forward';
 if(a==='receive'&&cx.thenDrops)return 'drop';
 return a;
}

/** Which OSI layer made this device's decision, from its role, the action and the reason recorded. */
export function decidingLayer(e:Pick<SimEvent,'action'|'reason'|'kind'>,role:DeviceRole,cx:EventContext|boolean={}):{layer:number;why:string}{
 const c0:EventContext=typeof cx==='boolean'?{routed:cx}:cx,c:EventContext=CONTROL.test(e.kind)?{...(c0.dropReason?{dropReason:c0.dropReason}:{})}:c0;
 const r=(e.reason||c.dropReason||'').toLowerCase(),act=effectiveAction(e,c);
 const L2C=/^(STP|CDP|LLDP|LACP|VTP|ISIS)$/.test(e.kind),notMine=/does not run|has not joined|nothing listens|is not in (hsrp|vrrp) group|but not as \d|no ospf neighbour|is not running|is passive in|ignores this rip/i.test(r),
  /* a switch flooding a hello, or an STP-blocked port dropping one, is still decided by that layer's own rules below */
  L3C=/^(RIP|EIGRP|OSPF|OSPFv3|HSRP|VRRP)$/.test(e.kind)&&(act==='send'||act==='receive'||act==='drop'&&notMine);
 /* control-plane hellos (batch 2b): the protocol, not a forwarding table, decided */
 if(L2C&&e.kind==='ISIS'&&(act==='send'||act==='receive'||(act==='drop'&&notMine)))return {layer:2,why:act==='drop'?`IS-IS IIH runs directly over IEEE 802.3 + LLC (CLNS, no IP header): ${e.reason||c.dropReason}.`:act==='send'?'IS-IS sends its IIH hello directly inside an IEEE 802.3 + LLC (0xFE/0xFE) CLNS frame to a link-local multicast MAC (01:80:c2:00:00:14/15 or 09:00:2b:00:00:05) without IP.':'The router reads the CLNS IS-IS Hello frame directly from Layer 2 LLC (0xFE/0xFE) — no IP header or default gateway is used.'};
 /* control-plane hellos (batch 2b): the protocol, not a forwarding table, decided */
 if(L2C&&(act!=='drop'||notMine))return {layer:2,why:act==='drop'?`${e.kind} is a layer 2 control protocol: a device that does not run it discards the frame at layer 2.`:act==='send'?`${e.kind} is a layer 2 control protocol: the frame goes to a reserved multicast MAC on this one link and is never forwarded or routed.`:`The device's layer 2 control plane reads the ${e.kind} frame (it is addressed to a reserved multicast MAC, not to an IP).`};
 if(L3C&&act==='drop'&&/has not joined/.test(r))return {layer:2,why:'The network card only accepts the multicast groups (multicast MACs) the device has joined; this one it has not, so the frame is discarded at layer 2.'};
 if(L3C&&act==='drop'&&/UDP \d+/i.test(r))return {layer:4,why:'Nothing listens on that UDP port on this device, so the transport layer discards it.'};
 if(L3C&&act==='drop'&&role==='host')return {layer:2,why:'A host runs no routing or gateway-election protocol: its network card has not joined this multicast group, so the frame is discarded at layer 2.'};
 if(L3C)return {layer:3,why:act==='drop'?`${e.kind}'s own configuration on this device decided not to take it: ${e.reason||c.dropReason}. No neighbour or election forms with the sender.`:e.kind==='HSRP'||e.kind==='VRRP'?`${e.kind} is part of the layer 3 control plane: the routers on this segment elect which one answers for the virtual gateway IP.`:`${e.kind} is part of the layer 3 control plane: routers use it to find neighbours and exchange routes.`};
 if(/\bips\b|signature|intrusion/.test(r))return {layer:7,why:'An intrusion-prevention signature matched what is inside the packet.'};
 if(/access-list|\bacl\b|deny|traffic-filter|firewall|policy|zone/.test(r))return {layer:/\b(tcp|udp)\b|port \d/.test(r)?4:3,why:/\b(tcp|udp)\b|port \d/.test(r)?'A filter rule matched the packet\'s TCP or UDP port.':'A filter rule matched the packet\'s IP addresses or protocol.'};
 if(/giant|mtu/.test(r))return {layer:role==='switch'?2:3,why:'The frame is larger than the interface MTU, so it cannot be sent.'};
 if(/no cable|interface down|not connected|link is down/.test(r))return {layer:1,why:'There is no working link on that port.'};
 if(/stp|spanning|blocking|err-disabled|port-security|vlan|trunk|native|mac table/.test(r))return {layer:2,why:'The switch\'s layer 2 rules (VLAN, spanning tree, MAC table or port security) decided.'};
 if(/arp for .* unresolved|route|ttl|hop limit|unreachable|next hop|unicast-routing|no ip address|does not forward|is a host/.test(r))return {layer:3,why:/arp for .* unresolved/.test(r)?'The next hop\'s MAC address is not known yet: IOS drops this packet while ARP resolves it, and the next one goes through.':/no ip address/.test(r)?'The receiving interface has no IP address, so the packet cannot be handed to layer 3.':/does not forward|is a host/.test(r)?'A host does not route packets for others.':'The routing decision (route table, TTL or hop limit) decided.'};
 if(c.routed||c.continues||(c.transit&&e.action==='send')||act==='forward'&&(role==='router'||role==='firewall'))return {layer:3,why:'It routed the packet: the TTL went down by one and the frame was rebuilt for the next link, which only a layer 3 decision does.'};
 if(e.kind==='ARP'||e.kind==='NDP')return {layer:role==='switch'&&act!=='send'&&act!=='reply'?2:3,why:e.kind==='ARP'?'ARP maps an IP address to a MAC address on the local network.':'Neighbor discovery is IPv6\'s ARP.'};
 if(role==='switch'&&(act==='forward'||act==='flood'||act==='learn'||act==='drop'))return {layer:2,why:'A switch looks only at the Ethernet header: the destination MAC and the VLAN.'};
 const app=/HTTP|DNS|SSH|TELNET|FTP|TFTP|NTP|SNMP|SYSLOG|SMTP|POP3|RADIUS|TACACS/.test(e.kind);
 if(act==='send')return {layer:app?7:3,why:app?'An application on this device started the conversation.':'The device compared the destination with its own subnet and chose where to send it — directly, or to its default gateway.'};
 if(act==='receive'||act==='reply')return {layer:app?7:3,why:app?'The packet is for this device, so it is handed up to the application.':'The packet is addressed to this device\'s own IP, so it is handed up the stack.'};
 if(act==='drop')return {layer:3,why:'This device\'s own IP settings decided.'};
 return {layer:3,why:'The routing decision decided.'};
}

/** Up to two questions for one event: what the device does, and which layer decided. */
export function challengesFor(e:SimEvent,deviceName:string,role:DeviceRole,cx:EventContext|boolean={}):Challenge[]{
 const c:EventContext=typeof cx==='boolean'?{routed:cx}:cx,act=effectiveAction(e,c);
 const pool:ChoiceId[]=role==='switch'?['forward','flood','drop','receive']:role==='host'?['receive','reply','drop','send']:['forward','drop','receive','reply'];
 const ids=[...new Set([act,...pool])].slice(0,4).sort();
 const q1:Challenge={id:'action',prompt:`${e.kind} at ${deviceName}: what does ${deviceName} do with it?`,
  choices:ids.map(id=>({id,label:ACTION_TEXT[id]})),answer:act,explain:`${ACTION_TEXT[act]}.${act==='drop'&&e.action==='receive'?` ${deviceName} takes the frame in (it is addressed to its MAC), but drops the packet in a later event — open that event for the reason.`:''}${act==='forward'&&e.action==='receive'?` ${deviceName} takes the frame in because it is addressed to its MAC, then routes the packet on in the next event.`:act==='forward'&&e.action==='send'?' The packet arrived from another device and leaves toward its destination: that is forwarding, not creating.':''}${(e.reason||c.dropReason)?` Reason: ${e.reason||c.dropReason}.`:''} ${e.summary}`.trim()};
 const d=decidingLayer(e,role,c);
 const layers=[...new Set([d.layer,1,2,3,4,7])].slice(0,4).sort((a,b)=>a-b);
 const NAME:Record<number,string>={1:'Layer 1 — physical',2:'Layer 2 — data link (MAC, VLAN)',3:'Layer 3 — network (IP)',4:'Layer 4 — transport (ports)',7:'Layer 7 — application'};
 const q2:Challenge={id:'layer',prompt:`Which layer made ${deviceName}'s decision?`,choices:layers.map(n=>({id:String(n),label:NAME[n]})),answer:String(d.layer),explain:d.why};
 return [q1,q2];
}
