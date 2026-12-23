/* v40 Day one: "What is a network?" → "Send your first ping" → "Reach another network", in tiny steps for someone who
   knows nothing about networking or this app. The app is the teacher: each step says where to click, checks the board
   to see that you did it (whatever you named things), and ends each lesson with a visible win. Plain words; every term
   is explained on first use (`terms` feed the glossary tooltips). Lessons are HowTo guides, so they run in the guide
   panel with Show me / Do it for me / hints. Then the progression ladder recommends what to learn next. */
import type {Board,Device} from '../board.ts';
import {dev,host,wire,board} from '../exercises/kit.ts';
import {reach,linkProblem,cableOn} from '../exercises/kit.ts';
import type {GuideStep,HowTo,GuideTarget} from './howto.ts';
import {boardSig,loadProgress} from './howto.ts';
import type {WhyTopic} from './why.ts';
import type {CareerProgress} from './career.ts';
import {typeAt} from './protocolLab.ts';
import {runHostCommand} from '../hostShell.ts';
import {createNetRuntime} from '../net/engine.ts';
import {CAREER_LEVELS} from './career.ts';

type Lesson={id:string;n:number;title:string;intro:string;win:string;terms:string[];steps:GuideStep[];start?:()=>Board};
const empty=():Board=>board([],[]);
const kind=(b:Board,k:Device['kind'])=>b.devices.filter(d=>d.kind===k);
const pcs=(b:Board)=>kind(b,'workstation');
const withIp=(b:Board,ip:string)=>pcs(b).find(d=>d.net?.host?.ip===ip&&d.net.host.mode!=='dhcp');
const linkUp=(b:Board,a:Device,z:Device)=>b.cables.some(c=>((c.a.device===a.id&&c.b.device===z.id)||(c.a.device===z.id&&c.b.device===a.id))&&!linkProblem(b,c.a.device,c.a.port));
const freePort=(b:Board,d:Device)=>(['Cu1','Cu2','Cu3','Cu4','Cu5','Cu6','Cu7','Cu8'] as string[]).find(p=>!cableOn(b,d.id,p))??'Cu8';
const addDev=(b:Board,d:Device)=>b.devices.some(x=>x.id===d.id)?b:{...b,devices:[...b.devices,d]};
const plug=(b:Board,a:Device|undefined,z:Device|undefined)=>{if(!a||!z||linkUp(b,a,z))return b;return {...b,cables:[...b.cables,wire(`c-${a.id}-${z.id}`,a.id,freePort(b,a),z.id,freePort(b,z),'cat6-ethernet')]};};
const setIp=(b:Board,d:Device|undefined,ip:string,gateway?:string)=>d?{...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...(x.net??{}),host:{mode:'static' as const,ip,mask:'255.255.255.0',...(gateway?{gateway}:{})}}}:x)}:b;
const ok=(v:boolean,yes:string,no:string)=>({ok:v,detail:v?yes:no});
const TOPICS:Record<string,WhyTopic[]>={'network:0':['network'],'network:1':['network'],'cable:0':['cable-category'],'ip:0':['ip-address'],'ip:1':['ip-address'],'ping:0':['verify'],'switch:0':['switch'],'switch:1':['switch','cable-category'],'switch:2':['verify'],'grow:0':['switch','ip-address'],'grow:1':['verify'],'router:0':['router'],'router:1':['router','ip-address'],'router:2':['gateway'],'routing:0':['router','gateway'],'routing:1':['router','verify'],'dhcp:0':['dhcp'],'dhcp:1':['dhcp'],'save:0':['save-config']};
const S=(lesson:string,i:number,title:string,why:string,ui:string[],check:(b:Board)=>{ok:boolean;detail:string},apply?:(b:Board)=>Board,target?:GuideTarget|((b:Board)=>GuideTarget|undefined),o:Partial<GuideStep>={}):GuideStep=>
 ({id:`day1:${lesson}:${i}`,phase:lesson,title,why,do:{ui},check,...(apply?{apply}:{}),source:'howto',...(TOPICS[`${lesson}:${i}`]?{topics:TOPICS[`${lesson}:${i}`]}:{}),...(target?{target}:{}),...o});
const tray=(cat:string):GuideTarget=>({kind:'menu',path:['Device tray',cat]});
const pcAt=(b:Board,i:number)=>pcs(b)[i];
const routerOf=(b:Board)=>kind(b,'router')[0],switchOf=(b:Board)=>kind(b,'switch')[0];
const routerIp=(b:Board,ip:string)=>kind(b,'router').some(r=>Object.values(r.net?.ifaces??{}).some(i=>(i as {ip?:string}).ip===ip));

export const DAY_ONE:Lesson[]=[
 {id:'network',n:1,title:'What is a network?',intro:'A network is two or more devices connected so they can share information. Let\'s put two computers on the map.',win:'You have two computers — the start of every network.',terms:['network','device'],
  steps:[S('network',0,'Add a computer','A device is anything that sends or receives data — a computer, phone, printer or server.',['Open the device library (on the left of a wide screen, along the bottom otherwise)','Click "End devices"','Drag a PC onto the map'],b=>ok(pcs(b).length>=1,'One computer on the map.','No computer yet — drag a PC from End devices.'),b=>addDev(b,host('pc1','PC1',300,320)),tray('End devices')),
   S('network',1,'Add a second computer','A network needs at least two devices that want to talk.',['Drag another PC onto the map, a little to the right'],b=>ok(pcs(b).length>=2,'Two computers.','Add one more PC.'),b=>addDev(b,host('pc2','PC2',800,320)),tray('End devices'))]},
 {id:'cable',n:2,title:'Cables and ports',intro:'Devices talk over cables plugged into ports — the sockets on the back. A green light means the link works.',win:'Link light green: the two computers are physically connected.',terms:['cable','port','link'],
  steps:[S('cable',0,'Connect the two computers with a Cat6 cable','A port is a socket on a device. Ethernet ports take copper cables like Cat6; plugging both ends in makes a link.',['Open Connections in the device tray','Pick "Cat6 Ethernet"','Click PC1\'s port, then PC2\'s port'],
   b=>{const [a,z]=pcs(b);return ok(Boolean(a&&z&&linkUp(b,a,z)),'Link up — both ends show a green light.','Cable PC1 to PC2 (Connections → Cat6, click both ports).');},b=>plug(b,pcAt(b,0),pcAt(b,1)),tray('Connections'))]},
 {id:'ip',n:3,title:'IP addresses',intro:'Being connected is not enough: each device needs an address so the others know where to send data. That address is the IP address.',win:'Both computers have addresses in the same network.',terms:['IP address','subnet mask'],
  steps:[S('ip',0,'Give the first computer the address 192.168.1.10','An IP address is like a street address. The subnet mask (255.255.255.0) says which addresses are "local" — here everything starting 192.168.1.',['Select PC1','Open Desktop → IP Configuration','Choose Static, type 192.168.1.10 and mask 255.255.255.0'],b=>ok(Boolean(withIp(b,'192.168.1.10')),'PC1 is 192.168.1.10.','Set a computer to 192.168.1.10 / 255.255.255.0 (Desktop → IP Configuration).'),b=>setIp(b,pcAt(b,0),'192.168.1.10'),b=>{const d=pcAt(b,0);return d?{kind:'tab',deviceId:d.id,tab:'desktop'}:undefined;}),
   S('ip',1,'Give the second computer 192.168.1.11','Same first three numbers = same network, so they can talk directly. Each address must be unique.',['Select PC2 → Desktop → IP Configuration → Static 192.168.1.11 / 255.255.255.0'],b=>ok(Boolean(withIp(b,'192.168.1.11')),'PC2 is 192.168.1.11.','Set the other computer to 192.168.1.11 / 255.255.255.0.'),b=>setIp(b,pcAt(b,1),'192.168.1.11'),b=>{const d=pcAt(b,1);return d?{kind:'tab',deviceId:d.id,tab:'desktop'}:undefined;})]},
 {id:'ping',n:4,title:'Send your first ping',intro:'Ping sends a small "are you there?" message and waits for the answer. It is the first test every network engineer runs.',win:'Replies from 192.168.1.11 — your first working network!',terms:['ping'],
  steps:[S('ping',0,'From PC1, ping 192.168.1.11','A reply proves the cable, the ports and the addresses all work together.',['Select PC1 → Desktop → Command Prompt','Type: ping 192.168.1.11'],b=>{const a=withIp(b,'192.168.1.10');return ok(Boolean(a&&reach(b,a.id,'192.168.1.11')),'Reply from 192.168.1.11.','No reply yet — check the cable and both addresses.');},undefined,b=>{const d=withIp(b,'192.168.1.10');return d?{kind:'tab',deviceId:d.id,tab:'desktop'}:undefined;},{do:{ui:['Select PC1 → Desktop → Command Prompt','Type: ping 192.168.1.11'],cli:{device:'pc1',lines:['ping 192.168.1.11'],shell:'host'}},onDemand:true,requiresCheck:true})]},
 {id:'switch',n:5,title:'What is a switch?',intro:'One cable joins two devices. To connect many, plug them all into a switch: it learns who is on which port and passes data only where it needs to go.',win:'Both computers talk through the switch.',terms:['switch'],
  steps:[S('switch',0,'Add a switch','A switch has many ports and connects devices in the same network.',['Device tray → Switches → drag a switch between the two PCs'],b=>ok(kind(b,'switch').length>=1,'Switch placed.','Drag a switch onto the map.'),b=>addDev(b,dev('sw1','switch','SW1',550,320)),tray('Switches')),
   S('switch',1,'Move both computers onto the switch','Delete the direct cable and plug each computer into the switch instead.',['Select the PC1–PC2 cable → Delete','Connections → Cat6: PC1 → switch, PC2 → switch'],
    b=>{const s=switchOf(b),[a,z]=pcs(b);return ok(Boolean(s&&a&&z&&linkUp(b,a,s)&&linkUp(b,z,s)),'Both computers are on the switch.','Cable each computer to the switch.');},
    b=>{const s=switchOf(b),[a,z]=pcs(b);let nb={...b,cables:b.cables.filter(c=>!(a&&z&&((c.a.device===a.id&&c.b.device===z.id)||(c.a.device===z.id&&c.b.device===a.id))))};nb=plug(nb,a,s);return plug(nb,z,s);},b=>{const s=switchOf(b);return s?{kind:'device',deviceId:s.id}:undefined;}),
   S('switch',2,'Ping again through the switch','The addresses did not change — the switch is invisible to the computers.',['PC1 → Command Prompt → ping 192.168.1.11'],b=>{const a=withIp(b,'192.168.1.10');return ok(Boolean(a&&reach(b,a.id,'192.168.1.11')),'Replies through the switch.','No reply — check both switch cables.');},undefined,b=>{const d=withIp(b,'192.168.1.10');return d?{kind:'tab',deviceId:d.id,tab:'desktop'}:undefined;},{onDemand:true,requiresCheck:true})]},
 {id:'grow',n:6,title:'Add a third computer',intro:'Growing a network with a switch is just: plug in, give an address.',win:'Three computers, one network.',terms:[],
  steps:[S('grow',0,'Add PC3, plug it into the switch and give it 192.168.1.12','Every new device needs its own unique address in the same network.',['Drag a PC, cable it to the switch, Desktop → IP Configuration → 192.168.1.12 / 255.255.255.0'],
   b=>{const c=withIp(b,'192.168.1.12'),s=switchOf(b);return ok(Boolean(c&&s&&linkUp(b,c,s)),'PC3 is on the switch at 192.168.1.12.',!c?'No computer has 192.168.1.12 yet.':'PC3 is not cabled to the switch.');},
   b=>{let nb=addDev(b,host('pc3','PC3',550,520));nb=plug(nb,nb.devices.find(d=>d.id==='pc3'),switchOf(nb));return setIp(nb,nb.devices.find(d=>d.id==='pc3'),'192.168.1.12');},tray('End devices')),
   S('grow',1,'Ping PC3 from PC1','',['PC1 → Command Prompt → ping 192.168.1.12'],b=>{const a=withIp(b,'192.168.1.10');return ok(Boolean(a&&reach(b,a.id,'192.168.1.12')),'Reply from PC3.','No reply from 192.168.1.12.');},undefined,b=>{const d=withIp(b,'192.168.1.10');return d?{kind:'tab',deviceId:d.id,tab:'desktop'}:undefined;},{onDemand:true,requiresCheck:true})]},
 {id:'router',n:7,title:'What is a router?',intro:'A switch connects devices in one network. A router connects different networks — like your home to the internet. Your computers need to know the router\'s address: the default gateway.',win:'Your network has a door to other networks.',terms:['router','default gateway'],
  steps:[S('router',0,'Add a router and cable it to the switch','A router has a port (and an address) in each network it connects.',['Device tray → Routers → drag a router above the switch','Connections → Cat6: router → switch'],
   b=>{const r=routerOf(b),s=switchOf(b);return ok(Boolean(r&&s&&linkUp(b,r,s)),'Router connected to the switch.','Add a router and cable it to the switch.');},b=>{let nb=addDev(b,dev('r1','router','R1',550,120));return plug(nb,routerOf(nb),switchOf(nb));},tray('Routers')),
   S('router',1,'Give the router\'s LAN port the address 192.168.1.1','The router\'s address in your network is the gateway every computer will use.',['Select the router → Config → Interface (the port to the switch) → IP 192.168.1.1 / 255.255.255.0 → On'],
    b=>ok(routerIp(b,'192.168.1.1'),'Router port is 192.168.1.1.','Set the router\'s port toward the switch to 192.168.1.1.'),
    b=>{const r=routerOf(b),s=switchOf(b);if(!r||!s)return b;const c=b.cables.find(x=>(x.a.device===r.id&&x.b.device===s.id)||(x.b.device===r.id&&x.a.device===s.id));const p=c?(c.a.device===r.id?c.a.port:c.b.port):'Cu1';
     return {...b,devices:b.devices.map(d=>d.id===r.id?{...d,disabled:d.disabled.filter(x=>x!==p),net:{...(d.net??{}),ifaces:{...(d.net?.ifaces??{}),[p]:{ip:'192.168.1.1',mask:'255.255.255.0'}}}}:d)};},b=>{const r=routerOf(b);return r?{kind:'tab',deviceId:r.id,tab:'config'}:undefined;}),
   S('router',2,'Set every computer\'s default gateway to 192.168.1.1','The gateway is the door out: anything not in 192.168.1.x goes to the router.',['Each PC → Desktop → IP Configuration → Default gateway 192.168.1.1'],
    b=>{const miss=pcs(b).filter(p=>p.net?.host?.gateway!=='192.168.1.1');return ok(pcs(b).length>0&&!miss.length,'Every computer uses 192.168.1.1 as its gateway.',`${miss.map(p=>p.name).join(', ')} still need the gateway.`);},
    b=>pcs(b).reduce((nb,p)=>p.net?.host?.ip?setIp(nb,p,p.net.host.ip,'192.168.1.1'):nb,b))]},
 {id:'routing',n:8,title:'Reach another network',intro:'Now a second network, 192.168.2.0, on the router\'s other port. Your PC will reach it through the gateway — that is routing.',win:'PC1 reached a different network: you just routed!',terms:['routing','network address'],
  steps:[S('routing',0,'Add PC4 on the router\'s second port: 192.168.2.10, gateway 192.168.2.1','A different network has different first three numbers — and the router needs an address in it too.',['Drag a PC, cable it to a free router port','Router → Config → that port → 192.168.2.1 / 255.255.255.0 → On','PC4 → IP Configuration → 192.168.2.10, mask 255.255.255.0, gateway 192.168.2.1'],
   b=>{const p=withIp(b,'192.168.2.10'),r=routerOf(b);return ok(Boolean(p&&r&&linkUp(b,p,r)&&routerIp(b,'192.168.2.1')&&p.net?.host?.gateway==='192.168.2.1'),'PC4 sits in 192.168.2.0 behind the router.',!p?'No computer has 192.168.2.10 yet.':!routerIp(b,'192.168.2.1')?'The router has no 192.168.2.1 port yet.':'Check PC4\'s cable to the router and its gateway.');},
   b=>{const r=routerOf(b);if(!r)return b;let nb=addDev(b,host('pc4','PC4',900,120));const p4=nb.devices.find(d=>d.id==='pc4')!;const port=freePort(nb,r);nb={...nb,cables:[...nb.cables,wire('c-r1-pc4',r.id,port,p4.id,'Cu1','cat6-ethernet')]};
    nb={...nb,devices:nb.devices.map(d=>d.id===r.id?{...d,disabled:d.disabled.filter(x=>x!==port),net:{...(d.net??{}),ifaces:{...(d.net?.ifaces??{}),[port]:{ip:'192.168.2.1',mask:'255.255.255.0'}}}}:d)};return setIp(nb,p4,'192.168.2.10','192.168.2.1');},tray('End devices')),
   S('routing',1,'From PC1, ping 192.168.2.10','Your ping leaves through the gateway, the router forwards it into the other network, and the reply comes back the same way.',['PC1 → Command Prompt → ping 192.168.2.10','Then try: tracert 192.168.2.10 — you will see the router as the first hop'],
    b=>{const a=withIp(b,'192.168.1.10');return ok(Boolean(a&&reach(b,a.id,'192.168.2.10')),'Reply from 192.168.2.10 — routed through the router.','No reply — check gateways on both PCs and both router ports.');},undefined,b=>{const d=withIp(b,'192.168.1.10');return d?{kind:'tab',deviceId:d.id,tab:'desktop'}:undefined;},{onDemand:true,requiresCheck:true})]},
 {id:'dhcp',n:9,title:'Let the router hand out addresses (DHCP)',intro:'Typing addresses gets old. DHCP lets the router give every new device an address, mask and gateway automatically.',win:'A new laptop got its address on its own.',terms:['DHCP'],
  steps:[S('dhcp',0,'Turn on a DHCP pool for 192.168.1.0/24 on the router','DHCP = automatic addressing: the device asks, the router answers with a free address and the gateway.',['Router → CLI: ip dhcp excluded-address 192.168.1.1 192.168.1.20','ip dhcp pool LAN → network 192.168.1.0 255.255.255.0 → default-router 192.168.1.1'],
   b=>ok(kind(b,'router').some(r=>(r.net?.dhcpPools??[]).some(p=>p.network==='192.168.1.0')),'DHCP pool for 192.168.1.0 is on.','No DHCP pool for 192.168.1.0 yet.'),
   b=>{const r=routerOf(b);return r?typeAt(b,r.id,['ip dhcp excluded-address 192.168.1.1 192.168.1.20','ip dhcp pool LAN','network 192.168.1.0 255.255.255.0','default-router 192.168.1.1','dns-server 192.168.1.1']).board:b;},b=>{const r=routerOf(b);return r?{kind:'tab',deviceId:r.id,tab:'cli'}:undefined;}),
   S('dhcp',1,'Add a laptop on the switch set to DHCP, then run ipconfig /renew','The laptop has no address until it asks — then it gets one from the pool.',['Drag a laptop, cable it to the switch, Desktop → IP Configuration → DHCP','Command Prompt → ipconfig /renew'],
    b=>{const l=pcs(b).find(p=>p.net?.host?.mode==='dhcp'&&p.net.lease?.ip);return ok(Boolean(l),`${l?.name} got ${l?.net?.lease?.ip}.`,'No DHCP client has a lease yet — set a laptop to DHCP and run ipconfig /renew.');},
    b=>{let nb=addDev(b,host('lap1','LAPTOP1',300,520));nb=plug(nb,nb.devices.find(d=>d.id==='lap1'),switchOf(nb));try{return runHostCommand(nb,createNetRuntime(),'lap1','ipconfig /renew').board;}catch{return nb;}},tray('End devices'),{do:{ui:['Drag a laptop, cable it to the switch, Desktop → IP Configuration → DHCP'],cli:{device:'lap1',lines:['ipconfig /renew'],shell:'host'}}})]},
 {id:'save',n:10,title:'Save your work and what\'s next',intro:'Devices keep changes in memory until you save them; the app keeps your whole map when you export it.',win:'Your router configuration is saved. Next, practice diagnosing and repairing a broken connection.',terms:['configuration'],
  steps:[S('save',0,'Save the router\'s configuration','Without saving, a power cut erases what you configured.',['Router → CLI → copy running-config startup-config (or: write memory)'],
   b=>ok(kind(b,'router').some(r=>Boolean(r.net?.saved)),'Router configuration saved.','The router has unsaved changes — copy running-config startup-config.'),
   b=>{const r=routerOf(b);return r?typeAt(b,r.id,['do write memory']).board:b;},b=>{const r=routerOf(b);return r?{kind:'tab',deviceId:r.id,tab:'cli'}:undefined;})]},
 {id:'repair',n:11,title:'Repair your first network',intro:'Two computers have a working cable, but cannot talk. Find the address that puts them on different networks, fix it, and verify the reply.',win:'You traced the problem from the cable to the address and verified the repair — the same process you will use in larger networks.',terms:['link','IP address','subnet mask','ping'],
  start:()=>board([host('pc1','PC1',300,320,'192.168.1.10'),host('pc2','PC2',800,320,'192.168.2.11')],[wire('repair-wire','pc1','Cu1','pc2','Cu1','cat6-ethernet')]),
  steps:[S('repair',0,'Put both computers on the same network','The link light only tells you the Ethernet link is up. With a /24 mask, these two addresses are on different networks. There is no router between them.',['Look at the cable: its link is already up.','Select PC2 → Desktop → IP Configuration. Compare its address to PC1’s 192.168.1.10.','Set PC2 to Static: 192.168.1.11, mask 255.255.255.0. Leave the gateway blank.'],
   b=>{const d=pcs(b).find(p=>p.id==='pc2'),h=d?.net?.host;return ok(h?.mode==='static'&&h.ip==='192.168.1.11'&&h.mask==='255.255.255.0','PC2 is 192.168.1.11/24. Now test the connection.',`PC2 is ${h?.ip??'unaddressed'}${h?.mask?` with mask ${h.mask}`:''}. Give it 192.168.1.11 with mask 255.255.255.0.`);},
   b=>setIp(b,pcs(b).find(p=>p.id==='pc2'),'192.168.1.11'),{kind:'tab',deviceId:'pc2',tab:'desktop'},{topics:['ip-address'],requiresCheck:true}),
   {id:'day1:repair:1',phase:'repair',title:'Verify the repair with ping',why:'Matching addresses are not proof of connectivity. A ping reply shows that this test packet and its reply made the round trip.',do:{ui:['PC1 → Desktop → Command Prompt → ping 192.168.1.11 (or select Check to send a test ping).']},target:{kind:'tab',deviceId:'pc1',tab:'desktop'},
    expect:'A reply from PC2 (192.168.1.11).',onDemand:true,requiresCheck:true,topics:['verify'],source:'howto',
    check:b=>{const a=pcs(b).find(p=>p.id==='pc1'),z=pcs(b).find(p=>p.id==='pc2');if(!a||!z)return {ok:false,detail:'Both original computers are needed. Reopen the activity from the learning path to restore the lab.'};
     const src=a.net?.host,dst=z.net?.host;if(src?.mode!=='static'||src.ip!=='192.168.1.10'||src.mask!=='255.255.255.0'||dst?.mode!=='static'||dst.ip!=='192.168.1.11'||dst.mask!=='255.255.255.0')return {ok:false,detail:'Use 192.168.1.10/24 on PC1 and 192.168.1.11/24 on PC2. Each needs its own address.'};
     if(b.devices.length!==2||b.cables.length!==1||!linkUp(b,a,z))return {ok:false,detail:'Use the two original computers connected by one working Ethernet cable.'};
     return ok(reach(b,a.id,dst.ip),'PC1 received a ping reply from PC2 (192.168.1.11).','No reply from PC2. Check power, the cable, and both IPv4 settings.');}}]},
 {id:'arp-gateway',n:12,title:'Follow ARP and your default gateway',intro:'PC1 can reach its local router (192.168.1.1), but cannot reach PC2 (192.168.2.10) across the router. See how ARP finds a local MAC address, fix PC1’s default gateway, and verify the routed reply.',win:'You separated local Ethernet/ARP delivery from routed IP forwarding — and saw why PC1’s ARP table holds the router’s MAC, not PC2’s.',terms:['ARP','MAC address','default gateway','routing'],
  start:()=>board([
   host('pc1','PC1',180,340,'192.168.1.10','255.255.255.0','192.168.1.254'),
   dev('sw1','switch','SW1',360,340),
   {...dev('r1','router','R1',550,180),disabled:[],net:{ipRouting:true,ifaces:{Cu1:{ip:'192.168.1.1',mask:'255.255.255.0'},Cu2:{ip:'192.168.2.1',mask:'255.255.255.0'}}}},
   host('pc2','PC2',740,340,'192.168.2.10','255.255.255.0','192.168.2.1'),
  ],[
   wire('arp-pc1-sw1','pc1','Cu1','sw1','Cu1','cat6-ethernet'),
   wire('arp-sw1-r1','sw1','Cu2','r1','Cu1','cat6-ethernet'),
   wire('arp-r1-pc2','r1','Cu2','pc2','Cu1','cat6-ethernet'),
  ]),
  steps:[S('arp-gateway',0,'Point PC1 at the real default gateway (192.168.1.1)','Before sending a packet to another subnet, PC1 checks its subnet mask: 192.168.2.10 is not in 192.168.1.0/24, so PC1 uses ARP (RFC 826) to ask for its default gateway’s MAC address. Right now PC1 asks for 192.168.1.254 — which nobody owns — even though R1 answers locally at 192.168.1.1.',['Confirm local delivery works first: PC1 → Desktop → Command Prompt → ping 192.168.1.1, then run arp -a to see R1’s MAC.','Compare PC1’s default gateway (192.168.1.254) with R1’s LAN address (192.168.1.1).','Select PC1 → Desktop → IP Configuration → set Default gateway to 192.168.1.1 (keep 192.168.1.10 and mask 255.255.255.0).'],
   b=>{const d=pcs(b).find(p=>p.id==='pc1'),h=d?.net?.host;return ok(h?.mode==='static'&&h.ip==='192.168.1.10'&&h.mask==='255.255.255.0'&&h.gateway==='192.168.1.1','PC1 now uses 192.168.1.1 as its default gateway. Now verify the routed path.',`PC1 currently has gateway ${h?.gateway||'none'} (address ${h?.ip??'unset'}). Set PC1 to 192.168.1.10 / 255.255.255.0 with default gateway 192.168.1.1.`);},
   b=>setIp(b,pcs(b).find(p=>p.id==='pc1'),'192.168.1.10','192.168.1.1'),{kind:'tab',deviceId:'pc1',tab:'desktop'},{topics:['arp','gateway'],requiresCheck:true}),
   {id:'day1:arp-gateway:1',phase:'arp-gateway',title:'Verify the routed ping and inspect ARP',why:'As a packet crosses R1, the IP header stays 192.168.1.10 → 192.168.2.10 while the Ethernet frame header is rewritten at each hop. That is why PC1’s ARP table only stores 192.168.1.1 (its local next hop), never PC2’s MAC.',do:{ui:['PC1 → Desktop → Command Prompt → ping 192.168.2.10 (or select Check), then run arp -a and notice only 192.168.1.1 appears.']},target:{kind:'tab',deviceId:'pc1',tab:'desktop'},
    expect:'A routed reply from PC2 (192.168.2.10) through R1 (192.168.1.1).',onDemand:true,requiresCheck:true,topics:['arp','verify'],source:'howto',
    check:b=>{const a=pcs(b).find(p=>p.id==='pc1'),z=pcs(b).find(p=>p.id==='pc2'),sw=kind(b,'switch').find(x=>x.id==='sw1'),r=kind(b,'router').find(x=>x.id==='r1');
     if(!a||!z||!sw||!r)return {ok:false,detail:'All four original devices (PC1, SW1, R1, PC2) are needed. Reopen the lesson from the learning path to restore the lab.'};
     const src=a.net?.host,dst=z.net?.host;
     if(src?.mode!=='static'||src.ip!=='192.168.1.10'||src.mask!=='255.255.255.0'||src.gateway!=='192.168.1.1'||dst?.mode!=='static'||dst.ip!=='192.168.2.10'||dst.mask!=='255.255.255.0'||dst.gateway!=='192.168.2.1')return {ok:false,detail:'Keep PC1 at 192.168.1.10/24 (gateway 192.168.1.1) and PC2 at 192.168.2.10/24 (gateway 192.168.2.1).'};
     if(!routerIp(b,'192.168.1.1')||!routerIp(b,'192.168.2.1'))return {ok:false,detail:'R1 must keep 192.168.1.1 and 192.168.2.1 on its two router ports.'};
     if(b.devices.length!==4||b.cables.length!==3||!linkUp(b,a,sw)||!linkUp(b,sw,r)||!linkUp(b,r,z))return {ok:false,detail:'Keep the original routed topology: PC1 → SW1 → R1 → PC2 with all three Ethernet links up.'};
     return ok(reach(b,a.id,dst.ip),'PC1 received a routed reply from PC2 (192.168.2.10) via R1 (192.168.1.1).','No routed reply from PC2. Check PC1’s gateway, R1’s ports, and all three links.');}}]},
];
/** The board a lesson starts from: earlier lessons completed, unless it needs its own controlled fault. */
export function dayOneStart(lessonId:string):Board{
 const start=DAY_ONE.find(l=>l.id===lessonId)?.start;if(start)return start();
 let b=empty();for(const l of DAY_ONE){if(l.id===lessonId)break;if(l.start)continue;for(const s of l.steps)if(s.apply&&!s.check?.(b).ok)b=s.apply(b);}return b;
}
/** A day-one lesson as a guide. */
export function dayOneHowTo(lessonId:string):HowTo{
 const l=DAY_ONE.find(x=>x.id===lessonId);if(!l)throw new Error(`Unknown lesson ${lessonId}`);
 return {id:`day1-${l.id}`,title:`Day one ${l.n} · ${l.title}`,scenario:'day-one',level:'beginner',mode:'simple',summary:`${l.intro} Win: ${l.win}`,phases:[{id:l.id,title:l.title}],steps:l.steps,start:()=>dayOneStart(l.id),...(l.id==='save'?{keepUnsaved:true}:{})};
}

// ================================================================ progression ladder
export type LadderItem={id:string;kind:'dayone'|'career'|'exercise'|'howto'|'lab';ref:string;title:string};
export type LadderStage={id:string;title:string;blurb:string;proof:string;items:LadderItem[]};
const I=(kind:LadderItem['kind'],ref:string,title:string):LadderItem=>({id:`${kind}:${ref}`,kind,ref,title});
export const LADDER:LadderStage[]=[
 {id:'day-one',title:'Day one',blurb:'Start with two computers. Cable, address, switch, route, and repair a small network.',proof:'Bring a link up, send a ping, and restore connectivity after an address fault.',items:DAY_ONE.map(l=>I('dayone',l.id,l.title))},
 {id:'home',title:'Home',blurb:'Connect a home to an ISP, set up Wi-Fi, and separate guests from trusted devices.',proof:'Show that a guest reaches the internet without reaching the private LAN.',items:[I('career','home','Career level 1 · Home network'),I('howto','home','How-to: home network'),I('exercise','cable-small-office','Cable a small office')]},
 {id:'small-office',title:'Small office',blurb:'Segment an office with VLANs, IEEE 802.1Q trunks, and least-privilege access.',proof:'Verify what is allowed and what is blocked, not just that the configuration was accepted.',items:[I('exercise','vlans-access','VLANs and access ports'),I('exercise','trunk-native','802.1Q trunk'),I('lab','two-offices','Protocol lab: two offices'),I('exercise','secure-ssh','Secure device access with SSH'),I('exercise','acl-extended','Test an access policy with an ACL'),I('career','small-business','Career level 2 · Small business'),I('howto','small-office','How-to: small office')]},
 {id:'campus',title:'Campus',blurb:'Build resilient switching and gateways. Compare spanning tree, LACP, and first-hop redundancy.',proof:'Break a link in the simulator, then show which path stays available and why.',items:[I('exercise','stp-root-portfast','Spanning tree'),I('lab','lacp-vs-stp','Protocol lab: LACP vs STP'),I('exercise','etherchannel-lacp','EtherChannel'),I('lab','gateway','Protocol lab: HSRP'),I('howto','dual-isp-campus','How-to: dual-ISP campus'),I('career','commercial','Career level 3 · Commercial')]},
 {id:'routing',title:'Routing',blurb:'Connect IPv4 and IPv6 networks with static routes, OSPF, and address services.',proof:'Check the route and next hop, then verify traffic from a host that is not on the local subnet.',items:[I('exercise','static-routes','Static and default routes'),I('lab','branch-failover','Protocol lab: survive a link failure'),I('exercise','ospf-single-area','OSPF single area'),I('exercise','ipv6-slaac','IPv6 address and DNS setup'),I('exercise','dhcp-relay','Relay DHCP across subnets'),I('lab','campus-40','Protocol lab: 40 subnets'),I('exercise','dual-isp-campus','Dual-ISP campus exercise')]},
 {id:'wan',title:'WAN',blurb:'Connect sites with BGP, VPNs, and SD-WAN, and compare how a busy link handles voice.',proof:'Show a backup path taking over or explain which traffic gets priority during congestion.',items:[I('lab','two-isps','Protocol lab: two ISPs'),I('exercise','nat-pat','NAT/PAT'),I('lab','voice-better-link','Protocol lab: voice over the better link'),I('exercise','qos-voice','Protect voice during congestion'),I('howto','sdwan-branch','How-to: SD-WAN branch'),I('howto','multisite-vpn','How-to: multi-site VPN'),I('career','enterprise','Career level 4 · Enterprise')]},
 {id:'data-center',title:'Data center',blurb:'Rack and cable gear, match optical media, and build leaf–spine fabrics with EVPN.',proof:'Find the cause of a dark link, restore it, and verify a path across the fabric.',items:[I('exercise','rack-and-stack','Rack and stack'),I('exercise','optics-101','Optics 101'),I('exercise','ts-fiber-down','Diagnose a dark fiber link'),I('lab','dc-fabric','Protocol lab: a 100-leaf fabric'),I('howto','dc-evpn','How-to: DC leaf–spine EVPN'),I('career','data-center','Career level 5 · Data center')]},
 {id:'expert',title:'Expert',blurb:'Practice advanced routing, access control, AI fabrics, colocation, and disaster recovery.',proof:'Explain the design trade-off and capture before-and-after evidence for a fault or policy change.',items:[I('howto','bgp-te','How-to: BGP traffic engineering'),I('howto','mpls-l3vpn','How-to: MPLS L3VPN'),I('howto','dot1x-nac','How-to: 802.1X network access'),I('howto','multicast-video','How-to: multicast video'),I('exercise','ccie-ei-capstone','CCIE EI v1.2 · 23-node full-stack lab'),I('howto','ai-pod','How-to: AI pod'),I('howto','colo-mmr','How-to: colo / MMR'),I('howto','dr-pair','How-to: DR pair')]},
];
/** Learn progress kept beside the exercise/career progress (same storage key). */
export type LearnProgress=CareerProgress&{learn?:{dayOne?:string[];labs?:string[];howtos?:string[]}};
export function ladderDone(p:LearnProgress):Set<string>{
 const s=new Set<string>();for(const id of p.learn?.dayOne??[])s.add(`dayone:${id}`);for(const id of p.learn?.labs??[])s.add(`lab:${id}`);for(const id of p.learn?.howtos??[])s.add(`howto:${id}`);
 for(const [id,e] of Object.entries(p.exercises??{}))if((e as {best?:number}).best!==undefined&&(e as {best:number}).best>=1)s.add(`exercise:${id}`);
 for(const [id,r] of Object.entries(p.career?.levels??{}))if((r as {completedAt?:number}|undefined)?.completedAt)s.add(`career:${id}`);void CAREER_LEVELS;
 return s;
}
/** Where the learner is on the ladder and what to do next (the first item not done, in order), with a one-line reason. */
export function nextOnLadder(p:LearnProgress):{stage:LadderStage;item:LadderItem;reason:string;done:number;total:number}|undefined{
 const done=ladderDone(p);const all=LADDER.flatMap(s=>s.items);
 for(const st of LADDER){const it=st.items.find(i=>!done.has(i.id));if(it){const idx=st.items.indexOf(it);
  return {stage:st,item:it,reason:idx===0?`Start ${st.title}: ${st.blurb}`:`Next in ${st.title} (${idx} of ${st.items.length} done)`,done:all.filter(i=>done.has(i.id)).length,total:all.length};}}
 return undefined;
}
/** Mark a day-one lesson / lab / how-to complete in the progress object (pure). */
export function markLearn(p:LearnProgress,kind:'dayOne'|'labs'|'howtos',id:string):LearnProgress{
 const l=p.learn??{};const cur=l[kind]??[];return cur.includes(id)?p:{...p,learn:{...l,[kind]:[...cur,id]}};
}

// ================================================================ completion card (v41)
export type GuideCompletion={title:string;win:string;achieved:string[];next?:{label:string;item:LadderItem};back:string};
/** What the guide panel shows when every step checks out: the win, what you did, and the next lesson (day one) or the next
    item on the ladder (any other guide). */
export function guideCompletion(h:Pick<HowTo,'id'|'title'|'steps'|'scenario'>,p?:LearnProgress):GuideCompletion{
 const achieved=h.steps.filter(s=>!s.extra&&!s.realGear).map(s=>s.title).slice(0,6);
 if(String(h.id).startsWith('day1-')){const id=String(h.id).slice(5),i=DAY_ONE.findIndex(l=>l.id===id),l=DAY_ONE[i],nx=DAY_ONE[i+1];
  const after=p?nextOnLadder(markLearn(p,'dayOne',id)):undefined;
  // the capstone (no nx) advances up the ladder even when earlier lessons are unrecorded: finishing it proves the stage,
  // and sandboxed progress is memory-only, so rewinding to lesson 1 would loop the learner (Dec 18 feedback).
  const up=!nx&&p?nextOnLadder({...p,learn:{...(p.learn??{}),dayOne:DAY_ONE.map(x=>x.id)}})??after:after;
  return {title:`Lesson ${l?.n??''} complete: ${l?.title??h.title}`,win:l?.win??'Every step checks out.',achieved,back:'Back to path',
   ...(nx?{next:{label:`Next lesson: ${nx.title} ▸`,item:{id:`dayone:${nx.id}`,kind:'dayone',ref:nx.id,title:nx.title}}}:up?{next:{label:`Next: ${up.item.title} ▸`,item:up.item}}:{})};}
 const after=p?nextOnLadder(h.scenario&&h.scenario!=='exercise'?markLearn(p,'howtos',h.scenario):p):undefined;
 return {title:`${h.title}: done`,win:'Every step checks out on your network.',achieved,back:'Back to path',...(after?{next:{label:`Next: ${after.item.title} ▸`,item:after.item}}:{})};
}
/** A project backup restore must not silently drop the learner's lesson tasks (Dec 18 feedback): a day-one lesson guide
    checks the live board, so it reopens on the restored work — the same board keeps its ticks, a new board re-derives
    them from the new work. Build/career guides are board-specific and still close. */
export function dayOneSessionOnProjectOpen(howId:string|null|undefined,savedProgress:string|null|undefined,b:Board):'close'|'keep'|'fresh'{
 if(!howId||!howId.startsWith('day1-'))return 'close';
 try{const s=loadProgress(savedProgress??null);if(s?.sig===boardSig(b))return 'keep';}catch{/* unparsable session: re-derive */}
 return 'fresh';}
