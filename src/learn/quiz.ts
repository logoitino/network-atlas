/* One-question checks after a teaching moment. Deterministic: a seed rotates through each topic's questions,
   and the same question is never asked twice in a row. */
import type {TeachingCard} from './moments.ts';

export type QuizQuestion={q:string;choices:string[];answer:number;explain:string};
const Q=(q:string,choices:string[],answer:number,explain:string):QuizQuestion=>({q,choices,answer,explain});

export const QUIZ:Record<string,QuizQuestion[]>={
 cabling:[
  Q('Which cable joins a PC\'s RJ-45 port to a switch access port?',['Cat6 copper patch cable','OS2 single-mode fiber','QSFP28 DAC','Console rollover cable'],0,'RJ-45 ports take twisted-pair copper such as Cat6 (up to 100 m).'),
  Q('What is the maximum length of a standard Cat6 Ethernet run?',['10 m','100 m','550 m','10 km'],1,'Twisted-pair Ethernet is specified to 100 m end to end.'),
 ],
 optics:[
  Q('A 2 km link between buildings needs…',['SR optics on OM4','LR optics on OS2 single-mode','A Cat6 cable','A passive DAC'],1,'LR (1310 nm) on single-mode fiber reaches 10 km; SR multimode stops around 400 m.'),
  Q('Why does a link stay dark with LR on one end and SR on the other?',['The VLANs differ','The optics use different wavelengths/fiber types','The cable is too short','Spanning tree blocks it'],1,'Both ends need the same optic type and speed, matched to the fiber.'),
  Q('Which is cheapest for a 2 m server-to-switch link in the same rack?',['LR optics','SR optics + OM4','A DAC (direct attach copper)','A media converter'],2,'A DAC has the transceivers built in: cheapest and lowest power for a few metres.'),
 ],
 hardware:[
  Q('Why install two power supplies on separate A/B feeds?',['To double the port speed','So one PSU or feed can fail without an outage','To enable PoE','It is required for SSH'],1,'1+1 redundant power removes a single point of failure.'),
  Q('A switch\'s SYST LED is solid amber. What does that usually mean?',['Booting normally','A hardware fault (fan/PSU/POST)','All ports are up','The beacon is on'],1,'Green = healthy, blinking = booting, amber = fault.'),
 ],
 interfaces:[
  Q('show ip interface brief says "administratively down". What fixes it?',['Replace the cable','no shutdown on the interface','Change the VLAN','Reload the switch'],1,'"Administratively down" means someone shut the port in the configuration.'),
  Q('Status up, protocol down usually points to a problem at…',['Layer 1 only','Layer 2 (encapsulation/keepalives)','Layer 7','DNS'],1,'Up/down: the physical link is up but the data-link protocol is not.'),
 ],
 vlan:[
  Q('Two PCs on the same switch in VLAN 10 and VLAN 20 want to talk. What do they need?',['A crossover cable','A router or Layer 3 switch','The same MAC address','Nothing'],1,'Each VLAN is a separate broadcast domain; traffic between them must be routed.'),
  Q('Which command puts a port into VLAN 30?',['switchport trunk allowed vlan 30','switchport access vlan 30','vlan 30 name ACCESS','ip vlan 30'],1,'switchport access vlan sets the single VLAN of an access port.'),
 ],
 trunk:[
  Q('What does an 802.1Q trunk add to each frame?',['An IP header','A VLAN tag','A TCP port','A checksum only'],1,'The 4-byte 802.1Q tag carries the VLAN ID.'),
  Q('Hosts in VLAN 20 cannot cross a trunk but VLAN 10 can. Most likely cause?',['VLAN 20 is not in the allowed list','The cable is bad','DNS is down','The PCs need new MACs'],0,'A VLAN missing from switchport trunk allowed vlan is dropped on that trunk.'),
 ],
 stp:[
  Q('What problem does Spanning Tree Protocol prevent?',['IP address conflicts','Layer 2 loops and broadcast storms','Slow DNS','Duplex mismatches'],1,'STP blocks redundant paths so frames cannot loop forever.'),
  Q('Which switch becomes the STP root bridge?',['The one with the most ports','The lowest bridge priority (then lowest MAC)','The newest one','The one with the highest IP'],1,'Lowest bridge ID wins; set priority to choose the root.'),
 ],
 etherchannel:[
  Q('What does an LACP EtherChannel do?',['Encrypts links','Bundles several links into one logical link','Assigns IP addresses','Blocks loops'],1,'Members act as one port: more bandwidth and no STP blocking between them.'),
  Q('Which channel-group mode actively negotiates LACP?',['on','active','desirable','auto'],1,'LACP modes are active and passive; "on" forces a bundle with no negotiation.'),
 ],
 'port-security':[
  Q('Port security with violation shutdown sees an unknown MAC. The port becomes…',['trunking','err-disabled','faster','part of VLAN 1'],1,'The port is err-disabled until the cause is removed and it is restarted.'),
  Q('What does "mac-address sticky" do?',['Blocks all MACs','Learns the connected MAC and saves it in the config','Changes the switch MAC','Enables PoE'],1,'Sticky turns dynamically learned MACs into configured secure MACs.'),
 ],
 'ip-addressing':[
  Q('With mask 255.255.255.0, are 10.1.1.20 and 10.1.2.20 on the same subnet?',['Yes','No'],1,'/24 compares the first three octets: 10.1.1 ≠ 10.1.2.'),
  Q('How many usable hosts does a /30 subnet have?',['1','2','4','30'],1,'/30 = 4 addresses: network, two hosts, broadcast — ideal for point-to-point links.'),
  Q('Which address is private (RFC 1918)?',['8.8.8.8','172.16.5.1','203.0.113.1','1.1.1.1'],1,'Private ranges: 10/8, 172.16/12 and 192.168/16.'),
 ],
 gateway:[
  Q('A PC can ping hosts on its subnet but nothing else. What is most likely wrong?',['The cable','The default gateway','The MAC address','The VLAN name'],1,'Off-subnet traffic goes to the default gateway; a wrong or missing gateway breaks only remote traffic.'),
  Q('What is a default route (0.0.0.0/0) used for?',['Only local traffic','Any destination not matched by a more specific route','DHCP','Blocking traffic'],1,'It is the gateway of last resort.'),
 ],
 routing:[
  Q('Which device forwards packets between different subnets?',['Hub','Layer 2 switch','Router / Layer 3 switch','Patch panel'],2,'Routing is a Layer 3 function.'),
  Q('Router-on-a-stick uses…',['One subinterface per VLAN on a trunk','One cable per VLAN','DHCP relay','Spanning tree'],0,'Tagged subinterfaces (encapsulation dot1Q) act as each VLAN\'s gateway.'),
 ],
 'static-route':[
  Q('A ping reaches the far LAN but replies never return. What should you check?',['The return route on the far router','The local cable','The switch hostname','DNS'],0,'Routing must work in both directions.'),
  Q('In "ip route 192.168.3.0 255.255.255.0 10.0.23.2", what is 10.0.23.2?',['The destination network','The next-hop router','The mask','The source'],1,'The last address is where to send packets for that network.'),
 ],
 ospf:[
  Q('What must match for two OSPF routers to become neighbors?',['Hostname','Area and subnet (plus timers)','Router-ID','Enable secret'],1,'Neighbors share a subnet, area and hello/dead timers; router-IDs must be different.'),
  Q('Why use a loopback address as the OSPF router-ID?',['It is faster','A loopback never goes down, so the ID is stable','It is required by DHCP','It hides the router'],1,'Stable router-IDs make adjacencies and troubleshooting predictable.'),
 ],
 dhcp:[
  Q('What are the four DHCP messages, in order?',['Discover, Offer, Request, Ack','Hello, Update, Ack, Bye','Request, Reply, Confirm, Done','SYN, SYN-ACK, ACK, FIN'],0,'DORA: Discover, Offer, Request, Acknowledge.'),
  Q('Why does a remote VLAN need "ip helper-address"?',['To encrypt DHCP','Routers drop broadcasts; the helper relays DHCP to the server','To assign VLANs','To speed up DNS'],1,'The relay turns the broadcast into a unicast to the DHCP server.'),
 ],
 dns:[
  Q('What does DNS do?',['Assigns IP addresses','Translates names to IP addresses','Encrypts traffic','Finds MAC addresses'],1,'DNS resolves names such as files.lab.local to addresses.'),
  Q('Ping by IP works but ping by name fails. What is wrong?',['The cable','DNS (server setting or record)','The default gateway','The VLAN'],1,'If IP works, routing is fine; the name lookup is failing.'),
 ],
 nat:[
  Q('What does PAT (NAT overload) let you do?',['Share one public IP among many private hosts','Encrypt traffic','Assign VLANs','Run OSPF'],0,'Each connection gets a unique source port on the shared public address.'),
  Q('Which interface is "ip nat outside"?',['The LAN side','The internet/ISP side','The console','A loopback'],1,'Inside = private LAN, outside = public network.'),
 ],
 acl:[
  Q('What happens to traffic that matches no line in an access list?',['It is permitted','It is denied by the implicit deny','It is logged only','It is routed elsewhere'],1,'Every ACL ends with an invisible deny any.'),
  Q('Which port does an ACL match to allow HTTPS?',['TCP 22','TCP 80','TCP 443','UDP 53'],2,'HTTPS uses TCP 443; HTTP 80, SSH 22, DNS 53.'),
 ],
 ssh:[
  Q('Why prefer SSH over Telnet for device management?',['It is faster','SSH encrypts the session, Telnet sends passwords in clear text','Telnet needs a license','SSH uses UDP'],1,'Anyone sniffing a Telnet session can read the password.'),
  Q('What must exist before "crypto key generate rsa" works on IOS?',['A hostname and domain name','A DHCP pool','An OSPF process','A VLAN 99'],0,'Keys are named hostname.domain.'),
 ],
 'save-config':[
  Q('Where do your changes live until you save them?',['startup-config (NVRAM)','running-config (RAM)','Flash image','DNS server'],1,'running-config is lost on reload unless copied to startup-config.'),
  Q('Which command saves the configuration?',['show running-config','copy running-config startup-config','reload','erase startup-config'],1,'copy run start (or write memory) saves to NVRAM.'),
 ],
 services:[
  Q('Which protocol keeps device clocks in sync?',['SNMP','NTP','Syslog','DHCP'],1,'NTP synchronizes time so logs from different devices line up.'),
  Q('What does SNMP with a read-only community allow?',['Changing the config','Reading counters and status','Encrypting traffic','Assigning IPs'],1,'RO lets monitoring tools read, never write.'),
 ],
 osi:[
  Q('At which OSI layer do VLANs and MAC addresses work?',['Layer 1','Layer 2','Layer 3','Layer 7'],1,'Layer 2 (data link) handles frames, MACs and VLANs.'),
  Q('A wrong default gateway is a problem at which layer?',['Layer 1','Layer 2','Layer 3','Layer 4'],2,'Gateways and IP routing are Layer 3 (network).'),
 ],
 arp:[
  Q('What does ARP do?',['Finds the MAC address for an IP on the local subnet','Assigns IPs','Translates names','Blocks loops'],0,'Hosts ARP before sending a frame to a local IP (or their gateway).'),
  Q('Why does the first ping often time out?',['DNS is slow','The sender is still resolving the MAC with ARP','The cable warms up','STP is blocking'],1,'The first packet is dropped while ARP completes.'),
 ],
};
export const QUIZ_TOPICS=Object.keys(QUIZ);

const KEYWORDS:[RegExp,string][]=[[/cable|cat6|copper/i,'cabling'],[/optic|transceiver|fiber|dac|os2|om4/i,'optics'],[/psu|power|fan|syst|beacon|module/i,'hardware'],[/shut|enabled|interface/i,'interfaces'],
 [/trunk|native|allowed vlan/i,'trunk'],[/vlan/i,'vlan'],[/port-channel|etherchannel|lacp/i,'etherchannel'],[/spanning|stp|portfast|bpdu|priority/i,'stp'],[/port security|sticky/i,'port-security'],
 [/dhcp|lease|helper/i,'dhcp'],[/dns|nslookup/i,'dns'],[/\b(NAT|PAT)\b/,'nat'],[/access list|acl/i,'acl'],[/ssh|telnet|vty|remote access/i,'ssh'],[/ospf/i,'ospf'],[/default route|gateway/i,'gateway'],
 [/static route/i,'static-route'],[/routing|subinterface|svi|router/i,'routing'],[/ip settings|address|mask/i,'ip-addressing'],[/saved|hostname|secret|banner|setup/i,'save-config'],[/service|ntp|snmp|syslog|http/i,'services']];
/** Quiz topics for a teaching card: its explicit topics, else keyword matches on its title, then the OSI layer. */
export function topicsFromCard(card:Pick<TeachingCard,'title'|'what'|'layer'|'topics'>):string[]{
 const out=(card.topics??[]).filter(t=>QUIZ[t]);
 for(const [re,t] of KEYWORDS)if(re.test(card.title)&&!out.includes(t))out.push(t);
 if(!out.length)out.push('osi');
 return out;
}

let last='';
/** Reset the "not twice in a row" memory (tests, new session). */
export function resetQuiz(){last='';}
/** One check question for a card or topic. `seed` rotates deterministically; never returns the previous question again. */
export function quizFor(cardOrTopic:TeachingCard|string,seed=0):QuizQuestion|null{
 const topics=typeof cardOrTopic==='string'?[cardOrTopic].filter(t=>QUIZ[t]):topicsFromCard(cardOrTopic);
 const pool=topics.flatMap(t=>QUIZ[t]??[]);
 if(!pool.length)return null;
 const s=Math.abs(Math.floor(seed));let q=pool[s%pool.length];
 if(q.q===last&&pool.length>1)q=pool[(s+1)%pool.length];
 if(q.q===last){const other=QUIZ.osi.find(x=>x.q!==last);if(other)q=other;}
 last=q.q;return q;
}
