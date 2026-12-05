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
 l7?:{layer:string;fields:[string,string][]};
};
export type Header={layer:string;fields:[string,string][]};
const hex=(n:number,w=4)=>'0x'+n.toString(16).toUpperCase().padStart(w,'0');
const PROTO:Record<number,string>={1:'ICMP',6:'TCP',17:'UDP',89:'OSPF'};

export function headers(p:Pdu|undefined,l2?:{src:string;dst:string;tag:number|null}):Header[]{
 const out:Header[]=[];if(!p)p={};
 if(l2){
  const type=p.arp?'0x0806 (ARP)':'0x0800 (IPv4)';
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
 if(p.l7)out.push(p.l7);
 return out;
}
