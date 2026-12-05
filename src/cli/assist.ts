/* Configuring assistance: structured completions, IOS `?` help, syntax highlighting and config diffs. */
import {ports,type Board,type Device} from '../board.ts';
import {cliName,longIf,flavorOf,extOf,orderedPorts,cableOn,netOf,mask2len,maskToWild} from './common.ts';
import {iosCandidates,runIos,runningConfig,type CliSession} from './ios.ts';
import {runJunos,junosSet} from './junos.ts';
import {vlanName} from './show.ts';

export type Completion={insert:string;word:string;help:string;kind:'keyword'|'arg'|'value'|'port'|'vlan'|'ip'};
const solo=(d:Device):Board=>({version:1,devices:[d],racks:[],cables:[]});
const split=(partial:string)=>{const trailing=/\s$/.test(partial)||partial==='';const lead=trailing?partial:partial.replace(/\S+$/,'');const word=trailing?'':partial.match(/\S+$/)![0];return {lead,word};};

// ------------------------------------------------------------------ value sources
function deviceIps(d:Device):{ip:string;mask?:string;where:string}[]{const n=extOf(d),out:{ip:string;mask?:string;where:string}[]=[];
 for(const p of ports(d)){const c=n.ifaces?.[p];if(c?.ip)out.push({ip:c.ip,mask:c.mask,where:cliName(d,p)});for(const [k,sb] of Object.entries(c?.sub??{}))if(sb.ip)out.push({ip:sb.ip,mask:sb.mask,where:`${cliName(d,p)}.${k}`});}
 for(const [v,sv] of Object.entries(n.svis??{}))if(sv.ip)out.push({ip:sv.ip,mask:sv.mask,where:`Vlan${v}`});
 for(const [k,l] of Object.entries(n.loopbacks??{}))if(l.ip)out.push({ip:l.ip,mask:l.mask,where:`Loopback${k}`});
 if(n.host?.ip)out.push({ip:n.host.ip,mask:n.host.mask,where:'host'});if(n.lease?.ip)out.push({ip:n.lease.ip,mask:n.lease.mask,where:'DHCP lease'});return out;}
function neighborIps(b:Board|undefined,d:Device):{ip:string;help:string}[]{if(!b)return [];const out:{ip:string;help:string}[]=[];const mine=deviceIps(d);
 for(const x of b.devices){if(x.id===d.id)continue;for(const e of deviceIps(x)){const same=mine.find(m=>m.mask&&netOf(m.ip,m.mask)===netOf(e.ip,m.mask));out.push({ip:e.ip,help:`${x.name} ${e.where}${same?` (on your ${same.where} subnet)`:''}`});}}
 return out.sort((a,b2)=>Number(/your/.test(b2.help))-Number(/your/.test(a.help)));}
const MASKS=['255.255.255.0','255.255.255.252','255.255.255.254','255.255.255.255','255.255.255.128','255.255.255.192','255.255.255.224','255.255.255.240','255.255.255.248','255.255.254.0','255.255.252.0','255.255.0.0','255.0.0.0','0.0.0.0'];

/** Context-aware candidates for the token under the cursor (up to 30, most relevant first). */
export function completions(d:Device,session:CliSession,partial:string,board?:Board):Completion[]{
 const f=flavorOf(d);const {lead,word}=split(partial);const w=word.toLowerCase();const out:Completion[]=[];
 const push=(c:Omit<Completion,'insert'>)=>{if(out.length<60&&!out.some(x=>x.word===c.word))out.push({...c,insert:`${lead}${c.word}${c.word?' ':''}`});};
 if(f==='junos'||f==='fboss'||f==='host'){for(const [k,h] of staticWords(d,session,lead))if(k.toLowerCase().startsWith(w))push({word:k,help:h,kind:/^[a-z]+-\d|^eth\d|^Ethernet/.test(k)?'port':'keyword'});return out.slice(0,30);}
 const c=iosCandidates(d,session,lead);if(!c)return [];
 for(const k of c.kws)if(k.k.startsWith(w))push({word:k.k,help:k.help,kind:'keyword'});
 const n=extOf(d);const leadL=lead.trim().toLowerCase();
 for(const a of c.args){
  if(a.iface){
   const ps=orderedPorts(d).sort((x,y)=>Number(Boolean(board&&cableOn(board,d.id,y)))-Number(Boolean(board&&cableOn(board,d.id,x))));
   for(const p of ps){const nm=longIf(d,p),sh=cliName(d,p);if(nm.toLowerCase().startsWith(w)||sh.toLowerCase().startsWith(w)){const cb=board&&cableOn(board,d.id,p);const desc=n.ifaces?.[p]?.description;push({word:w&&sh.toLowerCase().startsWith(w)&&!nm.toLowerCase().startsWith(w)?sh:nm,help:desc??(cb?'cabled':'not connected'),kind:'port'});}}
   if(/^(interface|int|no interface|do show run|show running-config interface)/.test(leadL)||a.help.includes('Vlan')){for(const v of Object.keys(n.svis??{}))if(`vlan${v}`.startsWith(w))push({word:`Vlan${v}`,help:`SVI for VLAN ${v}`,kind:'port'});for(const k of Object.keys(n.loopbacks??{}))if(`loopback${k}`.startsWith(w))push({word:`Loopback${k}`,help:'loopback',kind:'port'});}
   continue;}
  const nm=a.name,help=a.help;
  if(/VLAN/i.test(help)){const ids=[...new Set(['1',...Object.keys(n.vlans??{})])].map(Number).sort((x,y)=>x-y);for(const v of ids)if(String(v).startsWith(w))push({word:String(v),help:vlanName(d,v),kind:'vlan'});if(!out.some(x=>x.kind==='vlan'))push({word:'',help:`${nm}  ${help}`,kind:'arg'});continue;}
  if(nm==='A.B.C.D'&&/mask/i.test(help)){const prev=lead.trim().split(/\s+/).at(-1)??'';const own=deviceIps(d).find(e=>e.ip===prev);const list=own?.mask?[own.mask,...MASKS]:MASKS;for(const m of list)if(m.startsWith(w))push({word:m,help:`/${mask2len(m)}`,kind:'value'});continue;}
  if(nm==='A.B.C.D'&&/wild/i.test(help)){for(const e of deviceIps(d))if(e.mask){const wc=maskToWild(e.mask);if(wc.startsWith(w))push({word:wc,help:`matches ${netOf(e.ip,e.mask)}/${mask2len(e.mask)} (${e.where})`,kind:'value'});}for(const x of ['0.0.0.255','0.0.0.0','0.0.0.3'])if(x.startsWith(w))push({word:x,help:'wildcard',kind:'value'});continue;}
  if(nm==='A.B.C.D'||nm==='WORD'&&/destination|hostname/i.test(help)){
   const wantNet=/^(router ospf|network)|^ip route$|^ip route \S+$/.test(leadL)||/^network$/.test(leadL);
   if(wantNet&&!/^ip route \S+ \S+$/.test(leadL)){for(const e of deviceIps(d))if(e.mask){const net=netOf(e.ip,e.mask);if(net.startsWith(w))push({word:net,help:`network of ${e.where}`,kind:'ip'});}if('0.0.0.0'.startsWith(w)&&/^ip route/.test(leadL))push({word:'0.0.0.0',help:'default route',kind:'ip'});}
   else if(/^ip address$|^ip dhcp excluded-address$/.test(leadL)){for(const e of deviceIps(d))if(e.ip.startsWith(w))push({word:e.ip,help:`current ${e.where}`,kind:'ip'});}
   else{for(const x of neighborIps(board,d))if(x.ip.startsWith(w))push({word:x.ip,help:x.help,kind:'ip'});if(nm==='WORD'&&board)for(const x of board.devices)if(x.id!==d.id&&x.name.toLowerCase().startsWith(w)&&!/\s/.test(x.name))push({word:x.name,help:'hostname',kind:'value'});}
   if(!out.some(x=>x.kind==='ip'))push({word:'',help:`${nm}  ${help}`,kind:'arg'});continue;}
  if(nm==='WORD'&&/access-group|access-class|source list|show (ip )?access-lists/.test(leadL)){for(const k of Object.keys(n.acls??{}))if(k.toLowerCase().startsWith(w))push({word:k,help:`${n.acls![k].type} ACL, ${n.acls![k].rules.length} entries`,kind:'value'});continue;}
  if(nm==='WORD'&&/^ip dhcp pool|^no ip dhcp pool|^show ip dhcp pool/.test(leadL)){for(const p of n.dhcpPools??[])if(p.name.toLowerCase().startsWith(w))push({word:p.name,help:`${p.network}/${p.mask?mask2len(p.mask):''}`,kind:'value'});}
  push({word:'',help:`${nm}  ${help}`,kind:'arg'});
 }
 if(c.runnable&&!w)push({word:'',help:'<cr>',kind:'keyword'});
 const rank=(x:Completion)=>x.word&&x.word.toLowerCase()===w?0:x.kind==='keyword'&&x.word?1:x.word?2:3;
 return out.map((x,i)=>({x,i})).sort((a,b2)=>rank(a.x)-rank(b2.x)||a.i-b2.i).map(y=>y.x).slice(0,30);
}
function staticWords(d:Device,s:CliSession,lead:string):[string,string][]{
 const f=flavorOf(d),l=lead.trim();
 if(f==='junos'){if(s.mode==='config'){if(!l)return [['set','Set a parameter'],['delete','Delete a data element'],['show','Show a parameter'],['commit','Commit current set of changes'],['rollback','Roll back to previous committed configuration'],['run','Run an operational-mode command'],['exit','Exit from this level']];
   if(/^set$|^delete$/.test(l))return [['interfaces','Interface configuration'],['vlans','VLAN configuration'],['routing-options','Protocol-independent routing option configuration'],['protocols','Routing protocol configuration'],['system','System parameters']];
   if(/^(set|delete) interfaces$/.test(l))return ports(d).map(p=>[cliName(d,p),'interface'] as [string,string]);return [];}
  if(!l)return [['show','Show system information'],['configure','Manipulate software configuration information'],['ping','Ping remote target'],['traceroute','Trace route to remote host'],['exit','Exit the management session']];
  if(l==='show')return [['interfaces','Show interface information'],['route','Show routing table information'],['ethernet-switching','Show Ethernet-switching information'],['vlans','Show VLAN information'],['lldp','Show LLDP information'],['configuration','Show current configuration'],['ospf','Show OSPF information'],['version','Show software process revision levels']];return [];}
 if(f==='fboss'){if(!l)return [['fboss2','FBOSS CLI'],['ip','Linux ip command'],['ping','ping'],['traceroute','traceroute'],['hostname','hostname']];if(l==='fboss2')return [['show','Show object info'],['set','Set object'],['config','Lab: agent config edits']];
  if(l==='fboss2 show')return [['port',''],['interface',''],['lldp',''],['arp',''],['ndp',''],['route',''],['transceiver',''],['product',''],['bgp',''],['version','']];if(/^fboss2 set port$/.test(l))return ports(d).map(p=>[cliName(d,p),'port'] as [string,string]);return [];}
 if(d.kind==='workstation')return l?[]:[['ipconfig','IP configuration'],['ping','send echo requests'],['tracert','trace route'],['nslookup','DNS lookup'],['curl','HTTP request'],['arp','ARP cache'],['netsh','network shell'],['ssh','secure shell'],['telnet','telnet client']];
 return l?[]:[['ip','show / manipulate routing and devices'],['ping','send echo requests'],['traceroute','trace route'],['dig','DNS lookup'],['curl','HTTP request'],['ethtool','NIC settings'],['lldpctl','LLDP neighbours'],['dhclient','DHCP client'],['ssh','secure shell']];
}

/** Exactly what the device prints for `<partial>?`. */
export function cliContextHelp(d:Device,session:CliSession,partial:string):string[]{
 const f=flavorOf(d);const line=`${partial}?`;
 if(f==='junos'){if(!partial.trim())return runJunos(solo(d),d,session,'?').output.split('\n');return ['Possible completions:',...staticWords(d,session,partial).map(([k,h])=>`  ${k.padEnd(20)} ${h}`)];}
 if(f==='fboss'||f==='host'){const ws=staticWords(d,session,partial);return ws.length?ws.map(([k,h])=>`  ${k.padEnd(14)} ${h}`):[`-bash: ?: command not found`];}
 const r=runIos(solo(d),d,{...session},line);return r.output.split('\n');
}

// ------------------------------------------------------------------ highlighting
export type Seg={text:string;cls:'cmd'|'kw'|'iface'|'ip'|'num'|'str'|'neg'|'comment'|'err'|'ok'};
const OK=/^(up|connected|FWD|FULL|Established|ESTABLISHED|forwarding|Enabled|Active|Up|enabled|active|trunking|Desg|Root|P2p|OK|ok|YES|success|!+)$/;
const BAD=/^(down|notconnect|err-disabled|administratively|disabled|BLK|blocking|Down|Disabled|Inactive|failed|unreachable|NO|Altn|LOS|timeout|refused|DOWN|INIT|Idle|ACTIVE|\.{2,}|U+)$/;
const IFACE=/^((Gi(gabitEthernet)?|Te(nGigabitEthernet)?|TenGi|Twe(ntyFiveGigE)?|Hu(ndredGigE)?|Fo(rtyGigabitEthernet)?|Eth(ernet)?|Et|Po(rt-channel)?|Lo(opback)?|Vl(an)?|irb|lo|ae|eno|ens|eth|fboss)\d[\d/.:]*(\/\d+)*|(xe|ge|et|mge)-\d+\/\d+\/\d+(\.\d+)?|eth\d+\/\d+\/\d+|Ethernet\d|lo0(\.\d+)?)$/i;
const IPRE=/^\d{1,3}(\.\d{1,3}){3}(\/\d{1,2})?$/;
const CMDS=new Set(['show','configure','conf','interface','int','ip','ipv6','no','switchport','vlan','name','router','network','ping','traceroute','enable','disable','end','exit','hostname','description','shutdown','spanning-tree','channel-group','encapsulation','access-list','username','line','transport','login','password','set','delete','commit','rollback','run','fboss2','copy','write','reload','do','ntp','logging','snmp-server','crypto','banner','service','feature','clock','ssh','telnet','ipconfig','tracert','nslookup','curl','netsh','dhclient','debug','clear','terminal','permit','deny','default-router','dns-server','passive-interface','router-id']);
const KW=new Set(['mode','access','trunk','allowed','native','add','remove','address','route','ospf','area','brief','running-config','startup-config','terminal','vlan','secret','standard','extended','in','out','any','host','eq','overload','inside','outside','source','list','priority','portfast','bpduguard','enable','active','passive','on','dot1Q','dot1q','unit','family','inet','interfaces','vlans','protocols','routing-options','system','static','next-hop','vlan-id','members','interface-mode','ethernet-switching','terse','version','status','detail','summary','neighbor','neighbors','database','table','transceiver','lldp','cdp','arp','mac','address-table','routing','helper-address','pool','excluded-address','default-gateway','domain-name','name-server','ssh','http','server','master','community','RO','RW','trap','timezone','modulus','rsa','generate','key','local','input','exec-timeout','synchronous','permit','deny','log','tcp','udp','icmp','port-security','maximum','violation','sticky','restrict','protect','shutdown','root','primary','secondary','nonegotiate']);
/** Colour classes for a command or an output line. */
export function highlightCli(line:string,vendor:'ios'|'junos'|'nxos'|'fboss'='ios'):Seg[]{
 if(!line)return [];
 if(/^\s*%/.test(line)){const ok2=/^\s*%(Warning|LINK-3-UPDOWN.*\bup\b|LINEPROTO.*\bup\b|SYS-5)/.test(line);return [{text:line,cls:ok2?/Warning/.test(line)?'comment':'ok':'err'}];}
 if(/^\s*(!|#(?!\s*$)(?=.*[a-z]))/.test(line)&&!/^\S+#/.test(line)||(vendor==='junos'&&/^\s*(##|\/\*)/.test(line)))return [{text:line,cls:'comment'}];
 if(/^\s*\^\s*$/.test(line))return [{text:line,cls:'err'}];
 if(/^(error:|syntax error|-bash:|curl: \(|.*is not recognized as an internal)/.test(line.trim()))return [{text:line,cls:'err'}];
 const out:Seg[]=[];let rest=line;
 const pm=line.match(/^(\S*?(?:[>#$]|\]#|\]\$))(\s)/);
 let isCmd=false;if(pm&&/^[\w.@:[\]~() -]+[>#$]$/.test(pm[1])){out.push({text:pm[1],cls:'comment'});rest=line.slice(pm[1].length);isCmd=true;}
 const toks=rest.match(/\s+|"[^"]*"|\S+/g)??[];let first=true;let pending='';let freeText=false;
 if(!isCmd){const f0=rest.trim().split(/\s+/)[0]?.toLowerCase();isCmd=CMDS.has(f0)&&!/\s{3,}/.test(rest.trim());}
 for(const t of toks){if(/^\s+$/.test(t)){pending+=t;continue;}
  let cls:Seg['cls'];const bare=t.replace(/[,;()]+$/,'');
  if(t.startsWith('"'))cls='str';
  else if(isCmd&&first)cls=bare.toLowerCase()==='no'?'neg':'cmd';
  else if(IPRE.test(bare))cls='ip';
  else if(IFACE.test(bare))cls='iface';
  else if(OK.test(bare))cls='ok';
  else if(BAD.test(bare))cls='err';
  else if(/^-?\d+([.:]\d+)*%?$/.test(bare)||/^0x[0-9a-f]+$/i.test(bare))cls='num';
  else if(isCmd&&(KW.has(bare)||KW.has(bare.toLowerCase())))cls='kw';
  else if(isCmd&&bare.toLowerCase()==='no')cls='neg';
  else cls=isCmd?(freeText?'str':'kw'):'kw';
  if(isCmd&&/^(description|name|banner|remark|title|location|contact)$/i.test(bare))freeText=true;
  out.push({text:pending+t,cls});pending='';first=false;}
 if(pending)out.length?out[out.length-1].text+=pending:out.push({text:pending,cls:'kw'});
 return out;
}

// ------------------------------------------------------------------ diffs
type Blk={head:string;kids:string[]};
const NOISE=/^(Building configuration|Current configuration :|Using \d+ out of|!Time:|!Command:|!Running configuration last done|## Last (changed|commit)|end$)/;
function blocks(text:string):Blk[]{const out:Blk[]=[];for(const raw of text.split(/\r?\n/)){const l=raw.replace(/\s+$/,'');if(!l.trim()||/^!+$/.test(l.trim())||NOISE.test(l.trim()))continue;
 if(/^\s/.test(l)&&out.length)out[out.length-1].kids.push(l);else out.push({head:l,kids:[]});}return out;}
function lcs<T>(a:T[],b:T[],eq:(x:T,y:T)=>boolean):[number,number][]{const n=a.length,m=b.length;const dp=Array.from({length:n+1},()=>new Uint32Array(m+1));
 for(let i=n-1;i>=0;i--)for(let j=m-1;j>=0;j--)dp[i][j]=eq(a[i],b[j])?dp[i+1][j+1]+1:Math.max(dp[i+1][j],dp[i][j+1]);
 const pairs:[number,number][]=[];let i=0,j=0;while(i<n&&j<m){if(eq(a[i],b[j])){pairs.push([i,j]);i++;j++;}else if(dp[i+1][j]>=dp[i][j+1])i++;else j++;}return pairs;}
export type DiffLine={op:' '|'+'|'-';line:string};
/** Hierarchy-aware diff: unchanged blocks are omitted; changed children keep their parent line as context. */
export function configDiff(a:string,b:string):DiffLine[]{
 const A=blocks(a),B=blocks(b),out:DiffLine[]=[];
 const pairs=lcs(A,B,(x,y)=>x.head===y.head);let i=0,j=0;
 const all=(blk:Blk,op:'+'|'-')=>{out.push({op,line:blk.head});for(const k of blk.kids)out.push({op,line:k});};
 for(const [pi,pj] of [...pairs,[A.length,B.length] as [number,number]]){
  while(i<pi)all(A[i++],'-');while(j<pj)all(B[j++],'+');
  if(pi>=A.length||pj>=B.length)break;
  const x=A[pi],y=B[pj];const kp=lcs(x.kids,y.kids,(p,q)=>p===q);
  if(kp.length!==x.kids.length||kp.length!==y.kids.length){out.push({op:' ',line:x.head});let ki=0,kj=0;
   for(const [qi,qj] of [...kp,[x.kids.length,y.kids.length] as [number,number]]){while(ki<qi)out.push({op:'-',line:x.kids[ki++]});while(kj<qj)out.push({op:'+',line:y.kids[kj++]});ki=qi+1;kj=qj+1;}}
  i=pi+1;j=pj+1;
 }
 return out;
}
/** Configuration text the device would save (IOS-like vendors) or the committed set (Junos). */
export function currentConfig(d:Device):string{return flavorOf(d)==='junos'?junosSet(d).join('\n'):runningConfig(d);}
/** Number of lines that differ between running and startup (0 when the device was never configured). */
export function unsavedChanges(d:Device):number{
 const f=flavorOf(d);if(f==='junos'||f==='fboss'||f==='host')return 0;
 const st=extOf(d).startup;const run=runningConfig(d);
 if(!st){const pristine=runningConfig({...d,net:undefined,portProfiles:undefined,disabled:[],optics:undefined});const diff=configDiff(pristine,run).filter(x=>x.op!==' ');
  const meaningful=diff.filter(x=>!/^hostname /.test(x.line.trim()));return meaningful.length?diff.length:0;}
 return configDiff(st,run).filter(x=>x.op!==' ').length;
}
