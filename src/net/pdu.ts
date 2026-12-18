/* Packet Tracer-style "PDU Formats": structured header fields per layer, outermost first. */
import {hash} from '../portTelemetry.ts';

export type Pdu={
 ip?:{src:string;dst:string;ttl:number;proto:number;len?:number};
 icmp?:{type:number;code:number;id:number;seq:number};
 arp?:{op:1|2;smac:string;sip:string;tmac:string;tip:string};
 udp?:{sport:number;dport:number};
 dhcp?:{op:1|2;xid:string;ciaddr:string;yiaddr:string;siaddr:string;giaddr?:string;chaddr:string;msg:string};
 ospf?:{rid:string;area:number;dr:string;bdr:string;priority?:number};
 tcp?:{sport:number;dport:number;seq:number;ack:number;flags:string;window:number;mss?:number};
 /** IPv6 base header (next 58 = ICMPv6) and ICMPv6 (128/129 echo, 135/136 neighbor discovery) */
 ip6?:{src:string;dst:string;hl:number;next:number;len?:number};
 icmp6?:{type:number;code:number;target?:string;seq?:number;/** NDP option: source (NS) / target (NA) link-layer address */lla?:string};
 l7?:{layer:string;fields:[string,string][]};
};
export type Header={layer:string;fields:[string,string][]};
const hex=(n:number,w=4)=>'0x'+n.toString(16).toUpperCase().padStart(w,'0');
const PROTO:Record<number,string>={1:'ICMP',6:'TCP',17:'UDP',89:'OSPF',58:'ICMPv6'};
const ICMP6:Record<number,string>={128:'Echo Request',129:'Echo Reply',133:'Router Solicitation',134:'Router Advertisement',135:'Neighbor Solicitation',136:'Neighbor Advertisement',1:'Destination Unreachable',3:'Time Exceeded'};

export function headers(p:Pdu|undefined,l2?:{src:string;dst:string;tag:number|null}):Header[]{
 const out:Header[]=[];if(!p)p={};
 if(l2){
  const type=p.arp?'0x0806 (ARP)':p.ip6?'0x86DD (IPv6)':'0x0800 (IPv4)';
  const f:[string,string][]=[['Destination MAC',l2.dst],['Source MAC',l2.src]];
  if(l2.tag!==null)f.push(['802.1Q TPID','0x8100'],['PCP','0'],['DEI','0'],['VID',String(l2.tag)]);
  f.push(['EtherType',type],['FCS',hex(hash(l2.src+l2.dst+type+(l2.tag??''))&0xffffffff,8)]);
  out.push({layer:l2.tag!==null?'Ethernet 802.1Q':'Ethernet II',fields:f});
 }
 if(p.arp)out.push({layer:'ARP',fields:[['Hardware type','1 (Ethernet)'],['Protocol type','0x0800'],['Opcode',p.arp.op===1?'1 (request)':'2 (reply)'],['Sender MAC',p.arp.smac],['Sender IP',p.arp.sip],['Target MAC',p.arp.tmac],['Target IP',p.arp.tip]]});
 if(p.ip){const len=p.ip.len??(20+(p.icmp?8+56:p.udp?8+300:p.ospf?44:0));
  out.push({layer:'IPv4',fields:[['Version','4'],['IHL','5 (20 bytes)'],['DSCP','0'],['Total length',String(len)],['Identification',hex(hash(p.ip.src+p.ip.dst+(p.icmp?.seq??0))&0xffff)],['Flags','0x0'],['TTL',String(p.ip.ttl)],['Protocol',`${p.ip.proto} (${PROTO[p.ip.proto]??'?'})`],['Header checksum',hex(hash(`${p.ip.src}|${p.ip.dst}|${p.ip.ttl}|${p.ip.proto}`)&0xffff)],['Source IP',p.ip.src],['Destination IP',p.ip.dst]]});}
 if(p.icmp)out.push({layer:'ICMP',fields:[['Type',String(p.icmp.type)],['Code',String(p.icmp.code)],['Checksum',hex(hash(`${p.icmp.type}|${p.icmp.code}|${p.icmp.seq}`)&0xffff)],['Identifier',String(p.icmp.id)],['Sequence',String(p.icmp.seq)]]});
 if(p.ospf)out.push({layer:'OSPF Hello',fields:[['Version','2'],['Type','1 (Hello)'],['Router ID',p.ospf.rid],['Area ID',String(p.ospf.area)],['Hello interval','10'],['Dead interval','40'],['Priority',String(p.ospf.priority??1)],['Designated router',p.ospf.dr],['Backup designated router',p.ospf.bdr]]});
 if(p.tcp)out.push({layer:'TCP',fields:[['Source port',String(p.tcp.sport)],['Destination port',String(p.tcp.dport)],['Sequence number',String(p.tcp.seq)],['Acknowledgment number',String(p.tcp.ack)],['Data offset',p.tcp.mss?'6 (24 bytes)':'5 (20 bytes)'],['Flags',p.tcp.flags],['Window',String(p.tcp.window)],['Checksum',hex(hash(`${p.tcp.sport}|${p.tcp.dport}|${p.tcp.seq}|${p.tcp.flags}`)&0xffff)],...(p.tcp.mss?[['Option MSS',String(p.tcp.mss)] as [string,string]]:[])]});
 if(p.udp)out.push({layer:'UDP',fields:[['Source port',String(p.udp.sport)],['Destination port',String(p.udp.dport)],['Length',String(8+300)],['Checksum',hex(hash(`${p.udp.sport}|${p.udp.dport}|${p.dhcp?.xid??''}`)&0xffff)]]});
 if(p.dhcp)out.push({layer:'DHCP',fields:[['Op',p.dhcp.op===1?'1 (BOOTREQUEST)':'2 (BOOTREPLY)'],['Hardware type','1'],['Hops',p.dhcp.giaddr&&p.dhcp.giaddr!=='0.0.0.0'?'1':'0'],['Transaction ID','0x'+p.dhcp.xid],['ciaddr',p.dhcp.ciaddr],['yiaddr',p.dhcp.yiaddr],['siaddr',p.dhcp.siaddr],['giaddr',p.dhcp.giaddr??'0.0.0.0'],['chaddr',p.dhcp.chaddr],['Option 53 (message type)',p.dhcp.msg]]});
 if(p.ip6){const pl=p.ip6.len??(p.icmp6?(p.icmp6.target?24+(p.icmp6.lla?8:0):8+56):0);
  out.push({layer:'IPv6',fields:[['Version','6'],['Traffic class','0'],['Flow label',hex(hash(p.ip6.src+p.ip6.dst)&0xfffff,5)],['Payload length',String(pl)],['Next header',`${p.ip6.next} (${PROTO[p.ip6.next]??'?'})`],['Hop limit',String(p.ip6.hl)],['Source',p.ip6.src],['Destination',p.ip6.dst]]});}
 if(p.icmp6){const f:[string,string][]=[['Type',`${p.icmp6.type} (${ICMP6[p.icmp6.type]??'ICMPv6'})`],['Code',String(p.icmp6.code)],['Checksum',hex(hash(`${p.icmp6.type}|${p.icmp6.target??''}|${p.icmp6.seq??0}`)&0xffff)]];
  if(p.icmp6.target){f.push(['Target address',p.icmp6.target]);if(p.icmp6.lla)f.push([p.icmp6.type===135?'Option: source link-layer address':'Option: target link-layer address',p.icmp6.lla]);}else f.push(['Identifier','1'],['Sequence',String(p.icmp6.seq??1)]);
  out.push({layer:'ICMPv6',fields:f});}
 if(p.l7)out.push(p.l7);
 return out;
}
