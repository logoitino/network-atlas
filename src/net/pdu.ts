/* Packet Tracer-style "PDU Formats": structured header fields per layer, outermost first. */
import {hash} from '../portTelemetry.ts';

export type Pdu={
 ip?:{src:string;dst:string;ttl:number;proto:number;len?:number};
 icmp?:{type:number;code:number;id:number;seq:number};
 arp?:{op:1|2;smac:string;sip:string;tmac:string;tip:string};
 udp?:{sport:number;dport:number;/** UDP length (header + payload); DHCP's 308 when absent */len?:number};
 dhcp?:{op:1|2;xid:string;ciaddr:string;yiaddr:string;siaddr:string;giaddr?:string;chaddr:string;msg:string};
 ospf?:{rid:string;area:number;dr:string;bdr:string;priority?:number};
 tcp?:{sport:number;dport:number;seq:number;ack:number;flags:string;window:number;mss?:number};
 /** IPv6 base header (next 58 = ICMPv6) and ICMPv6 (128/129 echo, 135/136 neighbor discovery) */
 ip6?:{src:string;dst:string;hl:number;next:number;len?:number};
 icmp6?:{type:number;code:number;target?:string;seq?:number;/** NDP option: source (NS) / target (NA) link-layer address */lla?:string};
 l7?:{layer:string;fields:[string,string][]};
 /* control-plane frames (Packet Tracer parity batch 2b). 802.3 + LLC carries STP and CDP: the Ethernet header then has a
    Length, not an EtherType; LLDP is Ethernet II with EtherType 0x88CC. */
 llc?:{dsap:number;ssap:number;ctrl:number;snap?:{oui:string;pid:number;name:string};/** 802.3 length field: LLC + payload */len:number};
 etherType?:{code:number;name:string};
 stp?:{version:0|2|3;type:0|2;flags:number;rootPrio:number;rootMac:string;cost:number;bridgePrio:number;bridgeMac:string;portId:string;msgAge:number;pvstVlan?:number;/** MSTP: CIST internal root path cost */internalCost?:number};
 cdp?:{deviceId:string;platform:string;portId:string;caps:string;addr?:string;nativeVlan?:number;software?:string};
 lldp?:{chassis:string;portId:string;sysName:string;caps:string;mgmt?:string;pvid?:number;sysDesc?:string};
 hsrp?:{version:1|2;state:'Active'|'Standby';priority:number;group:number;auth:string;vip:string;hello:number;hold:number};
 vrrp?:{version:2|3;vrid:number;priority:number;/** advertisement interval, seconds */interval:number;vip:string};
 rip?:{version:1|2;entries:{ip:string;mask?:string;metric:number}[]};
 eigrp?:{asn:number;k:number[];hold:number;/** named mode carries K6 */k6?:number};
};
export type Header={layer:string;fields:[string,string][]};
const hex=(n:number,w=4)=>'0x'+n.toString(16).toUpperCase().padStart(w,'0');
const PROTO:Record<number,string>={1:'ICMP',6:'TCP',17:'UDP',89:'OSPF',58:'ICMPv6',88:'EIGRP',112:'VRRP'};
const STP_FLAG=(f:number)=>{const w:string[]=[];if(f&0x01)w.push('Topology Change');if(f&0x02)w.push('Proposal');const r=(f>>2)&3;if(r)w.push('Port role: '+['','Alternate/Backup','Root','Designated'][r]);if(f&0x10)w.push('Learning');if(f&0x20)w.push('Forwarding');if(f&0x40)w.push('Agreement');if(f&0x80)w.push('TC Ack');return `${hex(f,2)}${w.length?` (${w.join(', ')})`:''}`;};
const ICMP6:Record<number,string>={128:'Echo Request',129:'Echo Reply',133:'Router Solicitation',134:'Router Advertisement',135:'Neighbor Solicitation',136:'Neighbor Advertisement',1:'Destination Unreachable',3:'Time Exceeded'};

export function headers(p:Pdu|undefined,l2?:{src:string;dst:string;tag:number|null}):Header[]{
 const out:Header[]=[];if(!p)p={};
 if(l2){
  const type=p.etherType?`${hex(p.etherType.code)} (${p.etherType.name})`:p.arp?'0x0806 (ARP)':p.ip6?'0x86DD (IPv6)':'0x0800 (IPv4)';
  const f:[string,string][]=[['Destination MAC',l2.dst],['Source MAC',l2.src]];
  if(l2.tag!==null)f.push(['802.1Q TPID','0x8100'],['PCP',p.stp?'7':'0'],['DEI','0'],['VID',String(l2.tag)]);
  if(p.llc)f.push(['Length',String(p.llc.len)]);else f.push(['EtherType',type]);
  f.push(['FCS',hex(hash(l2.src+l2.dst+(p.llc?'llc'+p.llc.len:type)+(l2.tag??''))>>>0,8)]);
  out.push({layer:p.llc?(l2.tag!==null?'IEEE 802.3 + 802.1Q':'IEEE 802.3'):l2.tag!==null?'Ethernet 802.1Q':'Ethernet II',fields:f});
 }
 if(p.llc){const f:[string,string][]=[['DSAP',hex(p.llc.dsap,2)+(p.llc.dsap===0x42?' (Spanning Tree BPDU)':p.llc.dsap===0xaa?' (SNAP)':'')],['SSAP',hex(p.llc.ssap,2)],['Control',hex(p.llc.ctrl,2)+' (unnumbered information)']];
  if(p.llc.snap)f.push(['SNAP OUI',p.llc.snap.oui+(p.llc.snap.oui==='0x00000C'?' (Cisco)':'')],['SNAP protocol ID',`${hex(p.llc.snap.pid)} (${p.llc.snap.name})`]);
  out.push({layer:p.llc.snap?'LLC + SNAP':'LLC',fields:f});}
 if(p.stp){const s=p.stp,bid=(pr:number,mac:string)=>`${pr} / ${mac}`;
  out.push({layer:s.version===0?'STP BPDU (802.1D)':s.version===2?'RSTP BPDU (802.1w)':'MSTP BPDU (802.1s)',fields:[['Protocol ID','0x0000'],['Version',`${s.version} (${['STP','','RSTP','MSTP'][s.version]})`],['BPDU type',s.type===0?'0x00 (Configuration)':'0x02 (Rapid/Multiple Spanning Tree)'],['Flags',STP_FLAG(s.flags)],
   ['Root bridge ID',bid(s.rootPrio,s.rootMac)],[s.version===3?'CIST external root path cost':'Root path cost',String(s.cost)],...(s.internalCost!==undefined?[['CIST internal root path cost',String(s.internalCost)] as [string,string]]:[]),['Bridge ID',bid(s.bridgePrio,s.bridgeMac)],['Port ID',s.portId],['Message age',String(s.msgAge)],['Max age','20'],['Hello time','2'],['Forward delay','15'],...(s.pvstVlan!==undefined?[['PVST+ VLAN (originating VLAN TLV)',String(s.pvstVlan)] as [string,string]]:[])]});}
 if(p.cdp){const c=p.cdp;out.push({layer:'CDP',fields:[['Version','2'],['TTL','180 seconds'],['Checksum',hex(hash(c.deviceId+c.portId)&0xffff)],['Device ID',c.deviceId],...(c.software?[['Software version',c.software] as [string,string]]:[]),['Platform',c.platform],...(c.addr?[['Addresses',c.addr] as [string,string]]:[]),['Port ID',c.portId],['Capabilities',c.caps],...(c.nativeVlan!==undefined?[['Native VLAN',String(c.nativeVlan)] as [string,string]]:[]),['Duplex','Full']]});}
 if(p.lldp){const l=p.lldp;out.push({layer:'LLDP',fields:[['Chassis ID (MAC address)',l.chassis],['Port ID (interface name)',l.portId],['Time to live','120 seconds'],['System name',l.sysName],...(l.sysDesc?[['System description',l.sysDesc] as [string,string]]:[]),['System capabilities',l.caps],...(l.mgmt?[['Management address',l.mgmt] as [string,string]]:[]),...(l.pvid!==undefined?[['Port VLAN ID (802.1)',String(l.pvid)] as [string,string]]:[]),['End of LLDPDU','']]});}
 if(p.arp)out.push({layer:'ARP',fields:[['Hardware type','1 (Ethernet)'],['Protocol type','0x0800'],['Opcode',p.arp.op===1?'1 (request)':'2 (reply)'],['Sender MAC',p.arp.smac],['Sender IP',p.arp.sip],['Target MAC',p.arp.tmac],['Target IP',p.arp.tip]]});
 if(p.ip){const len=p.ip.len??(20+(p.icmp?8+56:p.udp?(p.udp.len??8+300):p.ospf?44:0));
  out.push({layer:'IPv4',fields:[['Version','4'],['IHL','5 (20 bytes)'],['DSCP','0'],['Total length',String(len)],['Identification',hex(hash(p.ip.src+p.ip.dst+(p.icmp?.seq??0))&0xffff)],['Flags','0x0'],['TTL',String(p.ip.ttl)],['Protocol',`${p.ip.proto} (${PROTO[p.ip.proto]??'?'})`],['Header checksum',hex(hash(`${p.ip.src}|${p.ip.dst}|${p.ip.ttl}|${p.ip.proto}`)&0xffff)],['Source IP',p.ip.src],['Destination IP',p.ip.dst]]});}
 if(p.icmp)out.push({layer:'ICMP',fields:[['Type',String(p.icmp.type)],['Code',String(p.icmp.code)],['Checksum',hex(hash(`${p.icmp.type}|${p.icmp.code}|${p.icmp.seq}`)&0xffff)],['Identifier',String(p.icmp.id)],['Sequence',String(p.icmp.seq)]]});
 if(p.ospf)out.push({layer:'OSPF Hello',fields:[['Version','2'],['Type','1 (Hello)'],['Router ID',p.ospf.rid],['Area ID',String(p.ospf.area)],['Hello interval','10'],['Dead interval','40'],['Priority',String(p.ospf.priority??1)],['Designated router',p.ospf.dr],['Backup designated router',p.ospf.bdr]]});
 if(p.tcp)out.push({layer:'TCP',fields:[['Source port',String(p.tcp.sport)],['Destination port',String(p.tcp.dport)],['Sequence number',String(p.tcp.seq)],['Acknowledgment number',String(p.tcp.ack)],['Data offset',p.tcp.mss?'6 (24 bytes)':'5 (20 bytes)'],['Flags',p.tcp.flags],['Window',String(p.tcp.window)],['Checksum',hex(hash(`${p.tcp.sport}|${p.tcp.dport}|${p.tcp.seq}|${p.tcp.flags}`)&0xffff)],...(p.tcp.mss?[['Option MSS',String(p.tcp.mss)] as [string,string]]:[])]});
 if(p.udp)out.push({layer:'UDP',fields:[['Source port',String(p.udp.sport)],['Destination port',String(p.udp.dport)],['Length',String(p.udp.len??8+300)],['Checksum',hex(hash(`${p.udp.sport}|${p.udp.dport}|${p.dhcp?.xid??''}`)&0xffff)]]});
 if(p.dhcp)out.push({layer:'DHCP',fields:[['Op',p.dhcp.op===1?'1 (BOOTREQUEST)':'2 (BOOTREPLY)'],['Hardware type','1'],['Hops',p.dhcp.giaddr&&p.dhcp.giaddr!=='0.0.0.0'?'1':'0'],['Transaction ID','0x'+p.dhcp.xid],['ciaddr',p.dhcp.ciaddr],['yiaddr',p.dhcp.yiaddr],['siaddr',p.dhcp.siaddr],['giaddr',p.dhcp.giaddr??'0.0.0.0'],['chaddr',p.dhcp.chaddr],['Option 53 (message type)',p.dhcp.msg]]});
 /* HSRP v1 (RFC 2281): version 0, state 16 Active / 8 Standby; HSRP v2: version 2, state 6 Active / 5 Standby */
 if(p.hsrp){const h=p.hsrp,v2=h.version===2;out.push({layer:`HSRP v${h.version}`,fields:[['Version',v2?'2':'0'],['Op code','0 (Hello)'],['State',h.state==='Active'?(v2?'6 (Active)':'16 (Active)'):(v2?'5 (Standby)':'8 (Standby)')],['Hello time',`${h.hello} seconds`],['Hold time',`${h.hold} seconds`],['Priority',String(h.priority)],['Group',String(h.group)],['Authentication',h.auth||'(none)'],['Virtual IP address',h.vip]]});}
 if(p.vrrp){const v=p.vrrp,ck:[string,string]=['Checksum',hex(hash(v.vip+v.vrid)&0xffff)];out.push(v.version===3?{layer:'VRRP v3',fields:[['Version','3'],['Type','1 (Advertisement)'],['Virtual router ID',String(v.vrid)],['Priority',String(v.priority)],['IPvX address count','1'],['Max advertise interval',`${v.interval*100} centiseconds`],ck,['IPv4 address',v.vip]]}
  :{layer:'VRRP v2',fields:[['Version','2'],['Type','1 (Advertisement)'],['Virtual router ID',String(v.vrid)],['Priority',String(v.priority)],['IP address count','1'],['Authentication type','0 (none)'],['Advertisement interval',`${v.interval} seconds`],ck,['IP address',v.vip]]});}
 if(p.rip){const r=p.rip;out.push({layer:`RIP v${r.version}`,fields:[['Command','2 (Response)'],['Version',String(r.version)],...r.entries.flatMap((e,i)=>[[`Route ${i+1}`,`${e.ip}${r.version===2&&e.mask?' mask '+e.mask:''} metric ${e.metric}`] as [string,string]])]});}
 if(p.eigrp){const e=p.eigrp;out.push({layer:'EIGRP',fields:[['Version','2'],['Opcode','5 (Hello)'],['Checksum',hex(hash('eigrp'+e.asn)&0xffff)],['Flags','0x00000000'],['Sequence','0'],['Acknowledge','0'],['Autonomous system',String(e.asn)],['K values',`K1=${e.k[0]} K2=${e.k[1]} K3=${e.k[2]} K4=${e.k[3]} K5=${e.k[4]}${e.k6!==undefined?` K6=${e.k6}`:''}`],['Hold time',`${e.hold} seconds`]]});}
 if(p.ip6){const pl=p.ip6.len??(p.icmp6?(p.icmp6.target?24+(p.icmp6.lla?8:0):8+56):0);
  out.push({layer:'IPv6',fields:[['Version','6'],['Traffic class','0'],['Flow label',hex(hash(p.ip6.src+p.ip6.dst)&0xfffff,5)],['Payload length',String(pl)],['Next header',`${p.ip6.next} (${PROTO[p.ip6.next]??'?'})`],['Hop limit',String(p.ip6.hl)],['Source',p.ip6.src],['Destination',p.ip6.dst]]});}
 if(p.icmp6){const f:[string,string][]=[['Type',`${p.icmp6.type} (${ICMP6[p.icmp6.type]??'ICMPv6'})`],['Code',String(p.icmp6.code)],['Checksum',hex(hash(`${p.icmp6.type}|${p.icmp6.target??''}|${p.icmp6.seq??0}`)&0xffff)]];
  if(p.icmp6.target){f.push(['Target address',p.icmp6.target]);if(p.icmp6.lla)f.push([p.icmp6.type===135?'Option: source link-layer address':'Option: target link-layer address',p.icmp6.lla]);}else f.push(['Identifier','1'],['Sequence',String(p.icmp6.seq??1)]);
  out.push({layer:'ICMPv6',fields:f});}
 if(p.l7)out.push(p.l7);
 return out;
}
