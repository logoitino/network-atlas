/* Configuration templates: practical baselines a learner fills in and applies through the real CLI. */
import {at,type Board,type Device,type Kind} from './board.ts';
import type {NetRuntime} from './net/types.ts';
import {flavorOf,resolveIf,resolveRange,isIp,isMask,cliName,longIf,maskToWild,netOf,orderedPorts} from './cli/common.ts';
import {vlanListOk} from './cli/parser.ts';
import {runLiveCli,initialCli,cliPrompt} from './manage.ts';
import {checkLines} from './cli/intents.ts';

export type TemplateVar={key:string;label:string;default?:string;kind:'text'|'ip'|'mask'|'vlan'|'vlanList'|'port'|'portRange'|'secret';help:string};
export type Template={id:string;title:string;description:string;appliesTo:Kind[];vendor:'ios'|'junos'|'nxos';vars:TemplateVar[];lines:(v:Record<string,string>)=>string[]};

const V=(key:string,label:string,kind:TemplateVar['kind'],help:string,def?:string):TemplateVar=>({key,label,kind,help,...(def!==undefined?{default:def}:{})});
const wild=(m:string)=>maskToWild(m);

export const TEMPLATES:Template[]=[
 {id:'access-baseline',title:'Access switch baseline',description:'Hostname, MOTD banner, enable secret, SSH, management SVI with default gateway, NTP and syslog — the first things every new access switch gets.',appliesTo:['switch'],vendor:'ios',
  vars:[V('hostname','Hostname','text','Device name shown in the prompt and CDP/LLDP','ACC-SW1'),V('secret','Enable secret','secret','Password for privileged EXEC (stored hashed)','Class123!'),V('domain','Domain name','text','Needed to generate SSH keys','lab.local'),V('mgmtVlan','Management VLAN','vlan','VLAN for the switch\'s own IP','99'),V('mgmtIp','Management IP','ip','Address of the management SVI','10.0.99.11'),V('mgmtMask','Mask','mask','Subnet mask','255.255.255.0'),V('gateway','Default gateway','ip','Router address on the management VLAN','10.0.99.1'),V('ntp','NTP server','ip','Time source','10.0.99.1'),V('syslog','Syslog server','ip','Where log messages are sent','10.0.99.50')],
  lines:v=>['configure terminal',`hostname ${v.hostname}`,`enable secret ${v.secret}`,'service password-encryption','no ip domain-lookup',`ip domain-name ${v.domain}`,'banner motd #Authorized access only. Activity is monitored.#',`vlan ${v.mgmtVlan}`,'name MGMT','exit',`interface vlan ${v.mgmtVlan}`,'description Management',`ip address ${v.mgmtIp} ${v.mgmtMask}`,'no shutdown','exit',`ip default-gateway ${v.gateway}`,`ntp server ${v.ntp}`,`logging host ${v.syslog}`,'service timestamps log datetime msec','crypto key generate rsa modulus 2048','ip ssh version 2','end']},
 {id:'secure-mgmt',title:'Secure management (SSH only)',description:'Local admin user, SSH-only VTY lines with login local, exec-timeout on console and VTY, and login block-for against password guessing.',appliesTo:['switch','router'],vendor:'ios',
  vars:[V('domain','Domain name','text','Needed for SSH keys','lab.local'),V('user','Admin user','text','Local username','admin'),V('password','Admin secret','secret','Password for that user','Cisco123!'),V('timeout','Idle timeout (min)','text','Minutes before an idle session is logged out','10')],
  lines:v=>['configure terminal',`ip domain-name ${v.domain}`,'crypto key generate rsa modulus 2048','ip ssh version 2',`username ${v.user} privilege 15 secret ${v.password}`,'line vty 0 15','transport input ssh','login local',`exec-timeout ${v.timeout} 0`,'exit','line console 0',`exec-timeout ${v.timeout} 0`,'logging synchronous','exit','login block-for 120 attempts 3 within 60','end']},
 {id:'vlan-access',title:'VLAN + access ports',description:'Create a VLAN, name it and put a range of edge ports in it as access ports.',appliesTo:['switch'],vendor:'ios',
  vars:[V('vlan','VLAN ID','vlan','1–4094','10'),V('name','VLAN name','text','Shown in show vlan brief','USERS'),V('ports','Ports','portRange','e.g. Gi1/0/1-4','Gi1/0/1-4')],
  lines:v=>['configure terminal',`vlan ${v.vlan}`,`name ${v.name}`,'exit',`interface range ${v.ports}`,'switchport mode access',`switchport access vlan ${v.vlan}`,'no shutdown','end']},
 {id:'trunk-uplink',title:'Trunk uplink',description:'802.1Q trunk to another switch: allowed VLAN list, a non-default native VLAN and DTP disabled.',appliesTo:['switch'],vendor:'ios',
  vars:[V('port','Uplink port','port','Port facing the other switch','Te1/1/1'),V('allowed','Allowed VLANs','vlanList','e.g. 10,20,99','10,20,99'),V('native','Native VLAN','vlan','Untagged VLAN (use an unused one)','999')],
  lines:v=>['configure terminal',`interface ${v.port}`,'description Uplink trunk','switchport mode trunk',`switchport trunk native vlan ${v.native}`,`switchport trunk allowed vlan ${v.allowed}`,'switchport nonegotiate','no shutdown','end']},
 {id:'edge-stp',title:'Edge ports: PortFast + BPDU Guard',description:'Hosts start forwarding immediately; a switch plugged into an edge port gets err-disabled instead of causing a loop.',appliesTo:['switch'],vendor:'ios',
  vars:[V('ports','Edge ports','portRange','Ports to PCs/phones/printers','Gi1/0/1-4')],
  lines:v=>['configure terminal',`interface range ${v.ports}`,'spanning-tree portfast','spanning-tree bpduguard enable','end']},
 {id:'port-security',title:'Port security on edge ports',description:'Limit each edge port to a few MAC addresses, learn them sticky and restrict violators.',appliesTo:['switch'],vendor:'ios',
  vars:[V('ports','Edge ports','portRange','Access ports to protect','Gi1/0/1-4'),V('max','Max MACs','text','Addresses allowed per port (phone + PC = 2)','2')],
  lines:v=>['configure terminal',`interface range ${v.ports}`,'switchport mode access','switchport port-security',`switchport port-security maximum ${v.max}`,'switchport port-security violation restrict','switchport port-security mac-address sticky','end']},
 {id:'router-on-a-stick',title:'Router-on-a-stick',description:'Route between two VLANs on one router trunk link with 802.1Q subinterfaces.',appliesTo:['router'],vendor:'ios',
  vars:[V('port','Trunk interface','port','Router port facing the switch trunk','Gi0/0/0'),V('vlanA','VLAN A','vlan','First VLAN','10'),V('gwA','Gateway A','ip','Router address in VLAN A','10.0.10.1'),V('vlanB','VLAN B','vlan','Second VLAN','20'),V('gwB','Gateway B','ip','Router address in VLAN B','10.0.20.1'),V('mask','Mask','mask','Mask for both VLANs','255.255.255.0')],
  lines:v=>['configure terminal',`interface ${v.port}`,'no shutdown','exit',`interface ${v.port}.${v.vlanA}`,`encapsulation dot1Q ${v.vlanA}`,`ip address ${v.gwA} ${v.mask}`,'exit',`interface ${v.port}.${v.vlanB}`,`encapsulation dot1Q ${v.vlanB}`,`ip address ${v.gwB} ${v.mask}`,'end']},
 {id:'svi-routing',title:'Inter-VLAN routing with SVIs',description:'Turn a multilayer switch into the default gateway for two VLANs.',appliesTo:['switch'],vendor:'ios',
  vars:[V('vlanA','VLAN A','vlan','First VLAN','10'),V('gwA','Gateway A','ip','SVI address','10.0.10.1'),V('vlanB','VLAN B','vlan','Second VLAN','20'),V('gwB','Gateway B','ip','SVI address','10.0.20.1'),V('mask','Mask','mask','Mask for both','255.255.255.0')],
  lines:v=>['configure terminal','ip routing',`vlan ${v.vlanA}`,'exit',`vlan ${v.vlanB}`,'exit',`interface vlan ${v.vlanA}`,`ip address ${v.gwA} ${v.mask}`,'no shutdown','exit',`interface vlan ${v.vlanB}`,`ip address ${v.gwB} ${v.mask}`,'no shutdown','end']},
 {id:'dhcp-server',title:'DHCP pool + relay',description:'A DHCP pool with excluded addresses on this device, and ip helper-address on the gateway interface for clients in another subnet.',appliesTo:['router','switch'],vendor:'ios',
  vars:[V('pool','Pool name','text','Any name','USERS'),V('network','Network','ip','Subnet to lease from','10.0.10.0'),V('mask','Mask','mask','Subnet mask','255.255.255.0'),V('gateway','Default router','ip','Clients\' gateway','10.0.10.1'),V('dns','DNS server','ip','Clients\' DNS','10.0.10.1'),V('exclLow','Exclude from','ip','First reserved address','10.0.10.1'),V('exclHigh','Exclude to','ip','Last reserved address','10.0.10.10')],
  lines:v=>['configure terminal',`ip dhcp excluded-address ${v.exclLow} ${v.exclHigh}`,`ip dhcp pool ${v.pool}`,`network ${v.network} ${v.mask}`,`default-router ${v.gateway}`,`dns-server ${v.dns}`,'end']},
 {id:'dhcp-relay',title:'DHCP relay (ip helper-address)',description:'Forward DHCP broadcasts from a gateway interface to a central DHCP server.',appliesTo:['router','switch'],vendor:'ios',
  vars:[V('iface','Gateway interface','text','e.g. Vlan10 or Gi0/0/0.10','Vlan10'),V('server','DHCP server','ip','Server address','10.0.99.10')],
  lines:v=>['configure terminal',`interface ${v.iface}`,`ip helper-address ${v.server}`,'end']},
 {id:'ospf-single',title:'OSPF single area',description:'Enable OSPF area 0 on a network, set a stable router ID and stop hellos toward user LANs.',appliesTo:['router','switch'],vendor:'ios',
  vars:[V('pid','Process ID','text','Local number','1'),V('rid','Router ID','ip','Unique per router','1.1.1.1'),V('network','Network','ip','Network to advertise','10.0.0.0'),V('mask','Mask','mask','Its mask','255.255.255.0'),V('passive','Passive interface','text','LAN interface (optional)','')],
  lines:v=>['configure terminal',`router ospf ${v.pid}`,`router-id ${v.rid}`,`network ${netOf(v.network,v.mask)} ${wild(v.mask)} area 0`,...(v.passive?[`passive-interface ${v.passive}`]:[]),'end']},
 {id:'nat-overload',title:'Internet edge: default route + NAT overload',description:'Static default route to the ISP and PAT so the inside LAN shares the outside address.',appliesTo:['router'],vendor:'ios',
  vars:[V('inside','Inside interface','port','Toward the LAN','Gi0/0/0'),V('outside','Outside interface','port','Toward the ISP','Gi0/0/1'),V('isp','ISP next hop','ip','Provider gateway','203.0.113.1'),V('lan','Inside network','ip','LAN to translate','10.0.0.0'),V('lanMask','Inside mask','mask','LAN mask','255.0.0.0')],
  lines:v=>['configure terminal',`ip route 0.0.0.0 0.0.0.0 ${v.isp}`,`access-list 1 permit ${netOf(v.lan,v.lanMask)} ${wild(v.lanMask)}`,`interface ${v.inside}`,'ip nat inside','exit',`interface ${v.outside}`,'ip nat outside','exit',`ip nat inside source list 1 interface ${v.outside} overload`,'end']},
 {id:'acl-vty',title:'Standard ACL on VTY lines',description:'Only the management subnet may open SSH/telnet sessions to this device.',appliesTo:['router','switch'],vendor:'ios',
  vars:[V('acl','ACL number','text','1–99','10'),V('network','Management network','ip','Allowed source subnet','10.0.99.0'),V('mask','Mask','mask','Its mask','255.255.255.0')],
  lines:v=>['configure terminal',`access-list ${v.acl} permit ${netOf(v.network,v.mask)} ${wild(v.mask)}`,'line vty 0 15',`access-class ${v.acl} in`,'end']},
 {id:'acl-web',title:'Extended ACL: allow web to a server',description:'Permit HTTP/HTTPS to one server and ICMP, deny and log everything else entering an interface.',appliesTo:['router','switch'],vendor:'ios',
  vars:[V('name','ACL name','text','Named ACL','WEB-IN'),V('server','Web server','ip','Server address','10.0.20.12'),V('iface','Interface','text','Where to apply (inbound)','Gi0/0/0')],
  lines:v=>['configure terminal',`ip access-list extended ${v.name}`,`permit tcp any host ${v.server} eq 80`,`permit tcp any host ${v.server} eq 443`,'permit icmp any any','deny ip any any log','exit',`interface ${v.iface}`,`ip access-group ${v.name} in`,'end']},
 {id:'lacp',title:'LACP EtherChannel trunk',description:'Bundle two or more links with LACP and configure the port-channel as a trunk once.',appliesTo:['switch'],vendor:'ios',
  vars:[V('ports','Member ports','portRange','Links to bundle','Gi1/0/23-24'),V('group','Channel group','text','Port-channel number','1'),V('allowed','Allowed VLANs','vlanList','VLANs on the bundle','10,20,99')],
  lines:v=>['configure terminal',`interface range ${v.ports}`,`channel-group ${v.group} mode active`,'no shutdown','exit',`interface port-channel ${v.group}`,'switchport mode trunk',`switchport trunk allowed vlan ${v.allowed}`,'end']},
 {id:'junos-basic',title:'Junos basic system',description:'Host name, root password, SSH, an interface address and a VLAN — committed in one go.',appliesTo:['switch','router'],vendor:'junos',
  vars:[V('hostname','Host name','text','System host-name','leaf1'),V('root','Root password','secret','root-authentication','Juniper123!'),V('iface','Interface','port','e.g. xe-0/0/0','xe-0/0/0'),V('cidr','Address/len','text','e.g. 10.0.0.1/31','10.0.0.1/31'),V('vlanName','VLAN name','text','Name','USERS'),V('vlan','VLAN ID','vlan','Tag','10')],
  lines:v=>['configure',`set system host-name ${v.hostname}`,`set system root-authentication plain-text-password-value ${v.root}`,'set system services ssh',`set interfaces ${v.iface} unit 0 family inet address ${v.cidr}`,`set vlans ${v.vlanName} vlan-id ${v.vlan}`,'commit and-quit']},
 {id:'nxos-features',title:'NX-OS features baseline',description:'Enable the features NX-OS needs before their commands exist (OSPF, SVIs, LACP), plus hostname and NTP.',appliesTo:['switch'],vendor:'nxos',
  vars:[V('hostname','Hostname','text','Switch name','leaf-nx1'),V('ntp','NTP server','ip','Time source','10.0.99.1')],
  lines:v=>['configure terminal','feature ospf','feature interface-vlan','feature lacp',`hostname ${v.hostname}`,`ntp server ${v.ntp}`,'end']},
];

export function templateById(id:string){return TEMPLATES.find(t=>t.id===id);}
/** Templates that make sense for this device (kind and CLI flavour). */
const NX_OK=['ospf-single','vlan-access','trunk-uplink','svi-routing','edge-stp','lacp','acl-vty'];
export function templatesFor(d:Device):Template[]{const f=flavorOf(d);const vendor=f==='nxos'?'nxos':f==='junos'?'junos':f==='ios'?'ios':f==='eos'?'eos':undefined;if(!vendor)return [];
 /* IOS templates are Cisco IOS syntax: offered on IOS-XE, and on NX-OS / EOS only where the same lines are valid there (each is checked on the device's own parser) */
 return TEMPLATES.filter(t=>t.appliesTo.includes(d.kind)&&(t.vendor===vendor||(vendor==='nxos'||vendor==='eos')&&t.vendor==='ios'&&(vendor==='eos'||NX_OK.includes(t.id))&&templateValid(t,d)));}
const TV=new Map<string,boolean>();
function templateValid(t:Template,d:Device):boolean{const k=`${t.id}|${String(d.modelKey??d.reference)}|${d.kind}`;let v=TV.get(k);if(v===undefined){const r=renderTemplate(t,{},d);v=!r.errors.length&&checkLines(undefined,d,[...(flavorOf(d)==='eos'?['enable']:[]),...r.lines]).ok;TV.set(k,v);}return v;}

/** Fill defaults, validate every variable (against the device when given) and produce the CLI lines. */
export function renderTemplate(t:Template,vars:Record<string,string>,d?:Device):{lines:string[];errors:string[]}{
 const v:Record<string,string>={},errors:string[]=[];
 for(const x of t.vars){let dflt=x.default;
  /* interface defaults follow the device: a port that exists on THIS model (Vlan on switches, a routed port on routers) */
  if(d&&dflt&&x.key==='iface'&&!resolveIf(d,dflt)&&!(d.kind==='switch'&&/^vlan\d/i.test(dflt))){const p=orderedPorts(d).find(q=>/^(Cu|Fo)\d/.test(q));if(p)dflt=cliName(d,p);}
  const raw=(vars[x.key]??dflt??'').trim();v[x.key]=raw;
  if(!raw){if(x.default===''||x.kind==='text'&&x.default==='')continue;errors.push(`${x.label}: required`);continue;}
  switch(x.kind){
   case 'ip':if(!isIp(raw))errors.push(`${x.label}: "${raw}" is not an IPv4 address`);break;
   case 'mask':if(!isMask(raw))errors.push(`${x.label}: "${raw}" is not a valid subnet mask`);break;
   case 'vlan':if(!/^\d+$/.test(raw)||+raw<1||+raw>4094)errors.push(`${x.label}: VLAN must be 1–4094`);break;
   case 'vlanList':if(!vlanListOk(raw))errors.push(`${x.label}: use VLAN IDs like 10,20,30-40`);break;
   case 'port':if(d){const p=resolveIf(d,raw);if(!p)errors.push(`${x.label}: ${d.name} has no interface "${raw}" (try ${cliName(d,Object.keys(d.portProfiles??{})[0]??'Cu1')})`);else v[x.key]=t.vendor==='junos'?cliName(d,p):longIf(d,p);}break;
   case 'portRange':if(d){const r=resolveRange(d,raw);if(!r.ports)errors.push(`${x.label}: "${r.bad??raw}" is not an interface on ${d.name}`);}break;
   case 'secret':if(raw.length<4)errors.push(`${x.label}: use at least 4 characters`);if(/\s/.test(raw))errors.push(`${x.label}: no spaces`);break;
   case 'text':if(/\s/.test(raw)&&!/name|title/i.test(x.key))errors.push(`${x.label}: no spaces`);break;
  }}
 if(d){const f=flavorOf(d);const vendor=f==='nxos'?'nxos':f==='junos'?'junos':'ios';
  if(!t.appliesTo.includes(d.kind))errors.push(`${t.title} is for ${t.appliesTo.join('/')} devices, not a ${d.kind}`);
  if(t.vendor!==vendor&&!(t.vendor==='ios'&&vendor==='nxos'&&NX_OK.includes(t.id)))errors.push(`${t.title} uses ${t.vendor.toUpperCase()} syntax; ${d.name} runs ${vendor.toUpperCase()}`);
  if(vendor==='nxos'&&t.vendor==='ios'){const feats=((d.net??{}) as {features?:string[]}).features??[];const need=t.id==='svi-routing'?'interface-vlan':t.id==='ospf-single'?'ospf':t.id==='lacp'?'lacp':'';if(need&&!feats.includes(need))errors.push(`On NX-OS enable \`feature ${need}\` first (NX-OS features baseline).`);}
  v.__vendor=vendor;}
 return {lines:errors.length?[]:t.lines(v),errors};
}

const ERR=/(^|\n)\s*(% (Invalid|Incomplete|Ambiguous|Unknown|Bad|Please|Command rejected|Access VLAN does not exist)|syntax error|error: |Please create RSA keys)/;
/** Render and run a template through the live CLI; returns the transcript and any lines the device rejected. */
export function applyTemplate(board:Board,deviceId:string,t:Template,vars:Record<string,string>,rt?:NetRuntime):{board:Board;output:string;errors:string[]}{
 const d=at(board,deviceId);if(!d)return {board,output:'',errors:['Device not found']};
 const r=renderTemplate(t,vars,d);if(r.errors.length)return {board,output:'',errors:r.errors};
 let b=board,s=initialCli,out='';const errors:string[]=[];
 for(const line of r.lines){const dev=at(b,deviceId)!;const pr=cliPrompt(dev,s);const res=runLiveCli(b,deviceId,s,line,rt);b=res.board;s=res.session;
  out+=`${pr} ${line}\n${res.output?res.output+'\n':''}`;
  if(ERR.test(res.output))errors.push(`${line}: ${res.output.split('\n').find(l=>/%|error/i.test(l))?.trim()??'rejected'}`);}
 return {board:b,output:out.trimEnd(),errors};
}
