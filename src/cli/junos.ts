/* Juniper Junos CLI: operational `>` and configuration `#` with a candidate configuration of
   `set` statements. The candidate is applied to Device.net only on `commit`. */
import {type Board,type Device,type PortProfile} from '../board.ts';
import {portProfile} from '../switching.ts';
import {portStat,fmtMac} from '../portTelemetry.ts';
import type {NetRuntime,RouteEntry} from '../net/types.ts';
import {cliName,resolveIf,extOf,cloneNet,patchDevice,hostLabel,mask2len,len2mask,netOf,isIp,parseCidr,inSubnet,ip2n,maskToWild,hopsFrom,pingTally,pidOf,serialOf,uptimeOf,linkUp,type NetExt} from './common.ts';
import {orderedPorts as ports} from './common.ts';
import * as S from './show.ts';
import type {CliSession,CliResult} from './ios.ts';

export const junosPrompt=(d:Device,s:CliSession)=>`admin@${hostLabel(d)}${s.mode==='config'?'#':'>'}`;
const ifn=(d:Device,p:string)=>cliName(d,p);

/** Running configuration rendered as `set` statements. */
export function junosSet(d:Device):string[]{
 const n=extOf(d),L:string[]=[`set system host-name ${hostLabel(d)}`];
 if(n.enableSecret)L.push(`set system root-authentication encrypted-password "$6$${n.enableSecret.length}"`);
 for(const p of ports(d)){const c=n.ifaces?.[p]??{},I=ifn(d,p);
  if(c.description)L.push(`set interfaces ${I} description "${c.description}"`);
  if(d.disabled.includes(p))L.push(`set interfaces ${I} disable`);
  if(c.ip&&c.mask)L.push(`set interfaces ${I} unit 0 family inet address ${c.ip}/${mask2len(c.mask)}`);
  for(const [k,sb] of Object.entries(c.sub??{})){L.push(`set interfaces ${I} unit ${k} vlan-id ${sb.vlan}`);if(sb.ip)L.push(`set interfaces ${I} unit ${k} family inet address ${sb.ip}/${mask2len(sb.mask)}`);}
  const pf=d.portProfiles?.[p];
  if(d.kind==='switch'&&pf&&!c.routed){L.push(`set interfaces ${I} unit 0 family ethernet-switching interface-mode ${pf.mode}`);
   const names=(pf.mode==='access'?[pf.vlan]:pf.allowed.length>=4094?['all']:pf.allowed).map(v=>v==='all'?'all':vname(n,v as number));
   for(const v of names)L.push(`set interfaces ${I} unit 0 family ethernet-switching vlan members ${v}`);}
 }
 for(const [v,s] of Object.entries(n.svis??{}))if(s.ip&&s.mask)L.push(`set interfaces irb unit ${v} family inet address ${s.ip}/${mask2len(s.mask)}`);
 for(const [k,l] of Object.entries(n.loopbacks??{}))if(l.ip&&l.mask)L.push(`set interfaces lo0 unit ${k} family inet address ${l.ip}/${mask2len(l.mask)}`);
 for(const [v,nm] of Object.entries(n.vlans??{})){L.push(`set vlans ${nm} vlan-id ${v}`);if(n.svis?.[v])L.push(`set vlans ${nm} l3-interface irb.${v}`);}
 for(const r of n.routes??[])L.push(`set routing-options static route ${r.prefix}/${mask2len(r.mask)} next-hop ${r.nextHop}`);
 if(n.ospf){if(n.ospf.routerId)L.push(`set routing-options router-id ${n.ospf.routerId}`);
  for(const p of ports(d)){const c=n.ifaces?.[p];if(!c?.ip||!c.mask)continue;const nw=n.ospf.networks.find(x=>inSubnet(c.ip!,x.net,S.wildOk(x.wildcard)?len2mask(32-mask2len(x.wildcard==='0.0.0.0'?'255.255.255.255':maskToWild(x.wildcard))):'255.255.255.255'));
   if(nw)L.push(`set protocols ospf area ${areaDot(nw.area)} interface ${ifn(d,p)}.0${n.ospf.passive?.includes(p)?' passive':''}`);}}
 if(n.stp?.priority!==undefined)L.push(`set protocols rstp bridge-priority ${n.stp.priority/1024}k`);
 {const sv=n.services??{};if(n.domain)L.push(`set system domain-name ${n.domain}`);for(const x of n.nameServers??[])L.push(`set system name-server ${x}`);if(sv.ssh?.enabled)L.push('set system services ssh');if(sv.telnet?.enabled)L.push('set system services telnet');if(sv.http?.enabled)L.push(`set system services web-management ${sv.http.https?'https':'http'}`);
  for(const x of sv.ntp?.servers??[])L.push(`set system ntp server ${x}`);for(const c of sv.snmp?.communities??[])L.push(`set snmp community ${c.name} authorization read-${c.mode==='ro'?'only':'write'}`);for(const h of sv.syslog?.hosts??[])L.push(`set system syslog host ${h} any notice`);
  for(const u of n.users??[])L.push(`set system login user ${u.name} class ${u.privilege>=15?'super-user':'read-only'} authentication encrypted-password "$6$${(u.secret??'').length}"`);}
 return L;
}
type Commit={at:string;set:string[]};
const commits=(d:Device):Commit[]=>((d.net??{}) as {junosCommits?:Commit[]}).junosCommits??[];
const vname=(n:NetExt,v:number)=>n.vlans?.[String(v)]??`vlan${v}`;
const areaDot=(a:number)=>[24,16,8,0].map(s=>Math.floor(a/2**s)%256).join('.');

type Applied={name:string;disabled:string[];portProfiles:Record<string,PortProfile>;net:NetExt};
function parseSet(d:Device,lines:string[]):{ok:true;v:Applied}|{ok:false;err:string}{
 const n=cloneNet(d);n.ifaces={};n.svis={};n.vlans={};n.routes=[];n.loopbacks={};const keepOspf=n.ospf;delete n.ospf;delete n.nameServers;n.users=[] as NonNullable<NetExt["users"]>;if(n.services){delete n.services.ssh;delete n.services.telnet;delete n.services.ntp;delete n.services.snmp;delete n.services.syslog;delete n.services.http;}
 let name=d.name;const disabled:string[]=[],pp:Record<string,PortProfile>={},members:Record<string,string[]>={},modes:Record<string,'access'|'trunk'>={};
 const vlanIds:Record<string,number>={};
 for(const l of lines){const m=l.match(/^set vlans (\S+) vlan-id (\d+)/);if(m)vlanIds[m[1]]=Number(m[2]);}
 const ordered=[...lines.filter(l=>!/^set protocols ospf/.test(l)),...lines.filter(l=>/^set protocols ospf/.test(l))];
 for(const l of ordered){
  const t=l.split(/\s+/).slice(1);let m:RegExpMatchArray|null;
  if((m=l.match(/^set system host-name (\S+)/)))name=m[1];
  else if((m=l.match(/^set interfaces lo0 unit (\d+) family inet address (\S+)/))){const c=parseCidr(m[2]);if(!c)return {ok:false,err:bad(l,m[2])};n.loopbacks??={};n.loopbacks[m[1]]={ip:c.ip,mask:c.mask};}
  else if((m=l.match(/^set interfaces irb unit (\d+) family inet address (\S+)/))){const c=parseCidr(m[2]);if(!c)return {ok:false,err:bad(l,m[2])};n.svis![m[1]]={ip:c.ip,mask:c.mask};}
  else if((m=l.match(/^set interfaces (\S+) (.*)$/))){
   const p=resolveIf(d,m[1]);if(!p)return {ok:false,err:`[edit interfaces]\n  '${m[1]}'\n    error: device ${m[1]} not found\nerror: configuration check-out failed`};
   const rest=m[2],c=(n.ifaces![p]??={});let r:RegExpMatchArray|null;
   if((r=rest.match(/^description "?(.*?)"?$/)))c.description=r[1];
   else if(rest==='disable')disabled.push(p);
   else if((r=rest.match(/^unit 0 family inet address (\S+)/))){const cd=parseCidr(r[1]);if(!cd)return {ok:false,err:bad(l,r[1])};c.ip=cd.ip;c.mask=cd.mask;if(d.kind==='switch')c.routed=true;}
   else if((r=rest.match(/^unit (\d+) vlan-id (\d+)/))){c.sub??={};c.sub[r[1]]={...(c.sub[r[1]]??{ip:'',mask:''}),vlan:Number(r[2])};}
   else if((r=rest.match(/^unit (\d+) family inet address (\S+)/))){const cd=parseCidr(r[2]);if(!cd)return {ok:false,err:bad(l,r[2])};c.sub??={};c.sub[r[1]]={vlan:c.sub[r[1]]?.vlan??Number(r[1]),ip:cd.ip,mask:cd.mask};}
   else if((r=rest.match(/^unit 0 family ethernet-switching interface-mode (access|trunk)/)))modes[p]=r[1] as 'access'|'trunk';
   else if((r=rest.match(/^unit 0 family ethernet-switching vlan members (\S+)/)))(members[p]??=[]).push(r[1]);
  }
  else if((m=l.match(/^set vlans (\S+) vlan-id (\d+)/)))n.vlans![m[2]]=m[1];
  else if((m=l.match(/^set routing-options static route (\S+) next-hop (\S+)/))){const cd=parseCidr(m[1]);if(!cd||!isIp(m[2]))return {ok:false,err:bad(l,m[1])};n.routes!.push({prefix:netOf(cd.ip,cd.mask),mask:cd.mask,nextHop:m[2]});}
  else if((m=l.match(/^set routing-options router-id (\S+)/))){n.ospf??={pid:1,networks:[]};n.ospf.routerId=m[1];}
  else if((m=l.match(/^set protocols ospf area (\S+) interface (\S+?)(?:\.0)?( passive)?$/))){const p=resolveIf(d,m[2]);n.ospf??={pid:keepOspf?.pid??1,networks:[]};const area=isIp(m[1])?ip2n(m[1]):Number(m[1]);const c=p?n.ifaces?.[p]:undefined;
   if(p&&c?.ip)n.ospf.networks.push({net:c.ip,wildcard:'0.0.0.0',area});else if(p)n.ospf.networks.push({net:'0.0.0.0',wildcard:'255.255.255.255',area});if(p&&m[3])n.ospf.passive=[...(n.ospf.passive??[]),p];}
  else if((m=l.match(/^set system services (ssh|telnet)$/))){n.services??={};n.services[m[1] as 'ssh'|'telnet']={enabled:true};}
  else if(/^set system services web-management https?/.test(l)){n.services??={};n.services.http={enabled:true,https:/https/.test(l)};}
  else if((m=l.match(/^set system name-server (\S+)/)))n.nameServers=[...new Set([...(n.nameServers??[]),m[1]])];
  else if((m=l.match(/^set system domain-name (\S+)/)))n.domain=m[1];
  else if((m=l.match(/^set system ntp server (\S+)/))){n.services??={};n.services.ntp={...n.services.ntp,servers:[...new Set([...(n.services.ntp?.servers??[]),m[1]])]};}
  else if((m=l.match(/^set snmp community (\S+) authorization read-(only|write)/))){n.services??={};const sn=n.services.snmp??={communities:[]};sn.communities=[...(sn.communities??[]).filter(x=>x.name!==m![1]),{name:m[1],mode:m[2]==='only'?'ro':'rw'}];}
  else if((m=l.match(/^set system syslog host (\S+)/))){n.services??={};const sy=n.services.syslog??={};sy.hosts=[...new Set([...(sy.hosts??[]),m[1]])];}
  else if((m=l.match(/^set system login user (\S+) class (\S+) authentication encrypted-password/))){const old=(cloneNet(d).users??[]).find(x=>x.name===m![1]);n.users=[...(n.users??[]).filter(x=>x.name!==m![1]),{name:m[1],privilege:m[2]==='super-user'?15:1,secret:old?.secret}];}
  else if((m=l.match(/^set system login user (\S+) class (\S+) authentication plain-text-password-value (\S+)/)))n.users=[...(n.users??[]).filter(x=>x.name!==m![1]),{name:m[1],privilege:m[2]==='super-user'?15:1,secret:m[3]}];
  else if((m=l.match(/^set protocols rstp bridge-priority (\d+)k/)))n.stp={...n.stp,priority:Number(m[1])*1024,mode:'rapid-pvst'};
  void t;
 }
 for(const p of new Set([...Object.keys(modes),...Object.keys(members)])){
  const ids:number[]=[];for(const nm of members[p]??[]){if(nm==='all'){ids.push(...Array.from({length:4094},(_,i)=>i+1));continue;}const v=vlanIds[nm]??(/^\d+$/.test(nm)?Number(nm):undefined);
   if(v===undefined)return {ok:false,err:`[edit interfaces ${ifn(d,p)} unit 0 family ethernet-switching vlan]\n  'members ${nm}'\n    No vlan matches vlan tag ${nm} for interface ${ifn(d,p)}.0\nerror: configuration check-out failed`};ids.push(v);}
  const mode=modes[p]??'access';
  if(mode==='access'&&ids.length>1)return {ok:false,err:`[edit interfaces ${ifn(d,p)} unit 0 family ethernet-switching]\n  'interface-mode access'\n    Access interface ${ifn(d,p)}.0 cannot be member of multiple VLANs\nerror: configuration check-out failed`};
  pp[p]=mode==='access'?{mode:'access',vlan:ids[0]??1}:{mode:'trunk',allowed:[...new Set(ids)].sort((a,b)=>a-b)};
 }
 n.saved=false;
 return {ok:true,v:{name,disabled,portProfiles:pp,net:n}};
}
const bad=(l:string,tok:string)=>`syntax error: ${tok}\n  ${l}\nerror: configuration check-out failed`;

/** Hierarchical `show configuration` rendering of set statements. */
const LEAF2=new Set(['address','host-name','vlan-id','members','next-hop','interface-mode','description','router-id','l3-interface','bridge-priority','encrypted-password']);
const PAIR=new Set(['unit','family','area','interface','route','community','host','user','server','class']);
const stmtSplit=(l:string)=>{const t0=l.split(/\s+/).slice(1);const k=t0.length>=2&&LEAF2.has(t0[t0.length-2])?2:1;const raw=t0.slice(0,t0.length-k),path:string[]=[];for(let i=0;i<raw.length;i++){if(PAIR.has(raw[i])&&i+1<raw.length&&!(raw[i]==='interface'&&raw[i-1]==='protocols')){path.push(`${raw[i]} ${raw[i+1]}`);i++;}else path.push(raw[i]);}return {path,leaf:t0.slice(t0.length-k).join(' ')};};
export function renderTree(lines:string[]):string{
 type T={kids:Map<string,T>;leaves:string[]};const root:T={kids:new Map(),leaves:[]};
 for(const l of lines){const {path,leaf}=stmtSplit(l);let n=root;for(const p of path){let k=n.kids.get(p);if(!k){k={kids:new Map(),leaves:[]};n.kids.set(p,k);}n=k;}n.leaves.push(leaf);}
 const out:string[]=[];const walk=(n:T,ind:string)=>{for(const l of n.leaves)out.push(`${ind}${l};`);for(const [k,v] of n.kids){out.push(`${ind}${k} {`);walk(v,ind+'    ');out.push(`${ind}}`);}};
 walk(root,'');return out.join('\n');
}
function compare(run:string[],cand:string[]):string{
 const add=cand.filter(l=>!run.includes(l)),del=run.filter(l=>!cand.includes(l));
 const groups=new Map<string,string[]>();
 for(const [sign,l] of [...del.map(l=>['-',l] as const),...add.map(l=>['+',l] as const)]){const {path,leaf}=stmtSplit(l);const k=`[edit ${path.join(' ')}]`;groups.set(k,[...(groups.get(k)??[]),`${sign}   ${leaf};`]);}
 return [...groups].map(([k,v])=>`${k}\n${v.join('\n')}`).join('\n');
}

function terse(b:Board,d:Device):string{
 const n=extOf(d),rows=['Interface               Admin Link Proto    Local                 Remote'];
 for(const p of ports(d)){const st=portStat(b,d,p),adm=d.disabled.includes(p)?'down':'up',lk=st.state==='up'?'up':'down',c=n.ifaces?.[p],I=ifn(d,p);
  rows.push(`${I.padEnd(23)} ${adm.padEnd(5)} ${lk}`);
  if(c?.ip)rows.push(`${(I+'.0').padEnd(23)} ${adm.padEnd(5)} ${lk.padEnd(4)} inet     ${c.ip}/${mask2len(c.mask!)}`);
  else if(d.kind==='switch'&&d.portProfiles?.[p])rows.push(`${(I+'.0').padEnd(23)} ${adm.padEnd(5)} ${lk.padEnd(4)} eth-switch`);
  for(const [k,s] of Object.entries(c?.sub??{}))rows.push(`${(`${I}.${k}`).padEnd(23)} ${adm.padEnd(5)} ${lk.padEnd(4)} inet     ${s.ip?`${s.ip}/${mask2len(s.mask)}`:''}`);
 }
 const svis=Object.entries(n.svis??{});if(svis.length){rows.push(`${'irb'.padEnd(23)} up    up`);for(const [v,s] of svis)rows.push(`${('irb.'+v).padEnd(23)} up    up   inet     ${s.ip?`${s.ip}/${mask2len(s.mask!)}`:''}`);}
 rows.push(`${'lo0'.padEnd(23)} up    up`,...Object.entries(n.loopbacks??{}).filter(([,l])=>l.ip).map(([k,l])=>`${('lo0.'+k).padEnd(23)} up    up   inet     ${l.ip}/${mask2len(l.mask)}`),`${'me0'.padEnd(23)} up    up`);
 return rows.join('\n');
}
function route(b:Board,d:Device,rt?:NetRuntime,filter?:(r:RouteEntry)=>boolean,longest=false):string{
 let rs=(rt?rt.routes(b,d.id):S.computeRoutes(b,d)).filter(r=>!filter||filter(r)).sort((x,y)=>ip2n(x.prefix)-ip2n(y.prefix));
 const proto:Record<string,string>={C:'Direct',L:'Local',S:'Static','S*':'Static',O:'OSPF',B:'BGP'};
 const ifv=(k?:string)=>k?(/^Vlan(\d+)/.test(k)?k.replace(/^Vlan/,'irb.'):k.includes('.')?`${ifn(d,k.split('.')[0])}.${k.split('.')[1]}`:`${ifn(d,k)}.0`):'';
 if(longest&&rs.length)rs=[rs.reduce((a,x)=>mask2len(x.mask)>mask2len(a.mask)?x:a)];
 return [`inet.0: ${rs.length} destinations, ${rs.length} routes (${rs.length} active, 0 holddown, 0 hidden)`,'+ = Active Route, - = Last Active, * = Both','',...rs.flatMap(r=>[`${(`${r.prefix}/${mask2len(r.mask)}`).padEnd(18)} *[${proto[r.code]}/${r.code==='C'||r.code==='L'?0:r.code==='O'?10:5}] 1d 02:13:44${r.code==='O'?`, metric ${r.metric}`:''}`,r.code==='L'?`                      Local via ${ifv(r.iface)}`:r.nextHop?`                    >  to ${r.nextHop}${r.iface?` via ${ifv(r.iface)}`:''}`:`                    >  via ${ifv(r.iface)}`])].join('\n');
}
function ethSwitch(b:Board,d:Device,rt?:NetRuntime):string{
 const rows=S.macRows(b,d,rt),n=extOf(d);
 return ['','MAC flags (S - static MAC, D - dynamic MAC, L - locally learned, P - Persistent static','           SE - statistics enabled, NM - non configured MAC, R - remote PE MAC, O - ovsdb MAC)','',`Ethernet switching table : ${rows.length} entries, ${rows.length} learned`,'Routing instance : default-switch','   Vlan                MAC                 MAC         Age    Logical                NH        RTR ','   name                address             flags              interface              Index     ID',...rows.map(r=>`   ${vname(n,r.vlan).padEnd(19)} ${fmtMac(r.mac).padEnd(19)} ${r.type==='static'?'S':'D'}             -   ${(ifn(d,r.port)+'.0').padEnd(22)} 0         0`)].join('\n');
}
function vlans(b:Board,d:Device):string{
 const n=extOf(d),ids=new Set<number>([1,...Object.keys(n.vlans??{}).map(Number)]);
 return ['Routing instance        VLAN name             Tag          Interfaces',...[...ids].sort((a,b)=>a-b).map(v=>{const mem=ports(d).filter(p=>{const pr=portProfile(d,p);return pr.mode==='access'?pr.vlan===v:pr.allowed.includes(v);}).map(p=>`${ifn(d,p)}.0${linkUp(b,d,p)?'*':''}`);return `default-switch          ${(v===1?'default':vname(n,v)).padEnd(21)} ${String(v).padEnd(12)} ${mem.join('\n'+' '.repeat(59))}`;})].join('\n');
}
function lldp(b:Board,d:Device):string{
 const ns=S.neighbors(b,d);return ['Local Interface    Parent Interface    Chassis Id          Port info          System Name',...ns.map(x=>`${ifn(d,x.p).padEnd(18)} -                   ${fmtMac(portStat(b,x.peer,x.peerPort).mac).padEnd(19)} ${cliName(x.peer,x.peerPort).padEnd(18)} ${x.peer.name}`)].join('\n');
}

const OPS:[RegExp,(b:Board,d:Device,m:RegExpMatchArray,s:CliSession,rt?:NetRuntime)=>Partial<CliResult>|string][]=[
 [/^sh(o(w)?)? int(e(r(f(a(c(es?)?)?)?)?)?)? terse$/,(b,d)=>terse(b,d)],
 [/^sh(o(w)?)? int\S* (\S+) terse$/,(b,d,m)=>terse(b,d).split('\n').filter((l,i)=>i===0||l.startsWith(m[4])).join('\n')],
 [/^sh(o(w)?)? int\S* diagnostics optics$/,(b,d)=>runOpticsFallback(b,d)],
 [/^sh(o(w)?)? route$/,(b,d,_m,_s,rt)=>route(b,d,rt)],
 [/^sh(o(w)?)? route protocol (ospf|static|direct|local|bgp)$/,(b,d,m,_s,rt)=>{const want={ospf:['O'],static:['S','S*'],direct:['C'],local:['L'],bgp:['B']}[m[3] as 'ospf']!;return route(b,d,rt,r=>want.includes(r.code));}],
 [/^sh(o(w)?)? route (\d+\.\d+\.\d+\.\d+(?:\/\d+)?)$/,(b,d,m,_s,rt)=>{const [ip,len]=m[3].split('/');return route(b,d,rt,r=>len?r.prefix===netOf(ip,len2mask(Number(len)))&&mask2len(r.mask)===Number(len):inSubnet(ip,r.prefix,r.mask),true);}],
 [/^sh(o(w)?)? ospf interface$/,(b,d)=>{const n=extOf(d);return ['Interface           State   Area            DR ID           BDR ID          Nbrs',...ports(d).filter(p=>n.ifaces?.[p]?.ip&&n.ospf?.networks.some(x=>x.net===n.ifaces![p]!.ip||inSubnet(n.ifaces![p]!.ip!,x.net,len2mask(32-mask2len(x.wildcard==='0.0.0.0'?'255.255.255.255':maskToWild(x.wildcard)))))).map(p=>`${(ifn(d,p)+'.0').padEnd(19)} ${(n.ospf!.passive?.includes(p)?'DRother':'DR').padEnd(7)} ${areaDot(n.ospf!.networks[0]?.area??0).padEnd(15)} ${(n.ospf!.routerId??n.ifaces![p]!.ip!).padEnd(15)} 0.0.0.0         0`),...Object.entries(n.loopbacks??{}).filter(([,l])=>l.ip).map(([k])=>`${('lo0.'+k).padEnd(19)} DR      ${areaDot(n.ospf?.networks[0]?.area??0).padEnd(15)} ${(n.ospf?.routerId??'0.0.0.0').padEnd(15)} 0.0.0.0         0`)].join('\n');}],
 [/^sh(o(w)?)? arp( no-resolve)?$/,(b,d,_m,_s,rt)=>{const a=rt?.arp(b,d.id)??[];return ['MAC Address       Address         Name                      Interface               Flags',...a.map(r=>`${fmtMac(r.mac)} ${r.ip.padEnd(15)} ${r.ip.padEnd(25)} ${(/^Vlan/.test(r.iface)?r.iface.replace('Vlan','irb.'):ifn(d,r.iface)+'.0').padEnd(23)} none`),`Total entries: ${a.length}`].join('\n');}],
 [/^sh(o(w)?)? eth\S* table$/,(b,d,_m,_s,rt)=>ethSwitch(b,d,rt)],
 [/^sh(o(w)?)? vlans?$/,(b,d)=>vlans(b,d)],
 [/^sh(o(w)?)? lldp neighbors?$/,(b,d)=>lldp(b,d)],
 [/^sh(o(w)?)? conf\S*$/,(_b,d)=>`## Last commit: ${new Date().toISOString().replace('T',' ').slice(0,19)} UTC by admin\nversion 23.4R1.9;\n${renderTree(junosSet(d))}`],
 [/^sh(o(w)?)? conf\S* \| display set$/,(_b,d)=>junosSet(d).join('\n')],
 [/^sh(o(w)?)? ver\S*$/,(_b,d)=>[`fpc0:`,'--------------------------------------------------------------------------',`Hostname: ${hostLabel(d)}`,`Model: ${pidOf(d).toLowerCase()}`,'Junos: 23.4R1.9',`JUNOS OS Kernel 64-bit  [20231207.0b3e8fa_builder_stable_12_234]`,'(Simulated lab device)'].join('\n')],
 [/^sh(o(w)?)? chassis hardware$/,(_b,d)=>['Hardware inventory:','Item             Version  Part number  Serial number     Description',`Chassis                                ${serialOf(d,'WS37').padEnd(17)} ${pidOf(d)}`,`Pseudo CB 0`,`Routing Engine 0          BUILTIN      BUILTIN           RE-${pidOf(d)}`,`FPC 0            REV 22   650-084176   ${serialOf(d,'WZ').padEnd(17)} ${pidOf(d)}`,...ports(d).filter(p=>p.startsWith('Fo')).map((p,i)=>`  Xcvr ${i}         REV 01   740-031980   ${serialOf({...d,id:d.id+p},'ARM').padEnd(17)} ${d.optics?.[p]==='LR'?'SFP+-10G-LR':'SFP+-10G-SR'}`)].join('\n')],
 [/^sh(o(w)?)? chassis env\S*$/,(b,d)=>S.showEnvironment(b,d)],
 [/^sh(o(w)?)? ospf neighbor$/,(b,d,_m,_s,rt)=>{const ns=(rt?.ospfNeighbors(b,d.id)??[]) as {routerId:string;neighbor:string;iface:string;state:string;priority?:number;address?:string}[];return ['Address          Interface              State           ID               Pri  Dead',...ns.map(x=>`${(x.address??x.neighbor).padEnd(16)} ${((resolveIf(d,x.iface)?ifn(d,resolveIf(d,x.iface)!):x.iface)+'.0').padEnd(22)} ${x.state.split('/')[0][0]+x.state.split('/')[0].slice(1).toLowerCase().padEnd(15)} ${x.routerId.padEnd(16)} ${String(x.priority??128).padStart(3)}    3${x.routerId.length%10}`)].join('\n');}],
 [/^sh(o(w)?)? system commit$/,(_b,d)=>{const h=commits(d);return h.length?h.map((c,i)=>`${i}   ${c.at} UTC by admin via cli`).join('\n'):'0   (factory default) by root via other';}],
 [/^sh(o(w)?)? system uptime$/,(_b,d)=>`Current time: ${new Date().toISOString().replace('T',' ').slice(0,19)} UTC\nSystem booted: ${uptimeOf(d).text} ago\n${uptimeOf(d).text.split(',')[0]} up`],
 [/^sh(o(w)?)? interfaces (\S+)$/,(b,d,m)=>{const p=resolveIf(d,m[3]);if(!p)return `error: device ${m[3]} not found`;const st=portStat(b,d,p),C=st.counters;return [`Physical interface: ${ifn(d,p)}, ${d.disabled.includes(p)?'Administratively down':'Enabled'}, Physical link is ${st.state==='up'?'Up':'Down'}`,`  Interface index: ${650+ports(d).indexOf(p)}, SNMP ifIndex: ${510+ports(d).indexOf(p)}`,`  Link-level type: Ethernet, MTU: 1514, LAN-PHY mode, Speed: ${st.speedLabel==='auto'?'10Gbps':st.speedLabel.replace(' ','')}, Duplex: Full-Duplex`,`  Current address: ${fmtMac(st.mac)}, Hardware address: ${fmtMac(st.mac)}`,`  Last flapped   : ${st.lastChange}`,`  Input rate     : ${C.inRate} bps (${Math.round(C.inRate/4900)} pps)`,`  Output rate    : ${C.outRate} bps (${Math.round(C.outRate/5950)} pps)`].join('\n');}],
];
function runOpticsFallback(b:Board,d:Device){return ports(d).filter(p=>p.startsWith('Fo')).map(p=>{const st=portStat(b,d,p);return `Physical interface: ${ifn(d,p)}\n    Laser output power                        :  ${st.dom?(10**(st.dom.tx/10)).toFixed(4)+' mW / '+st.dom.tx.toFixed(2)+' dBm':'N/A'}\n    Receiver signal average optical power     :  ${st.dom?(st.dom.rx<=-30?'0.0000 mW / - Inf dBm (LOS / mismatch)':(10**(st.dom.rx/10)).toFixed(4)+' mW / '+st.dom.rx.toFixed(2)+' dBm'):'N/A'}`;}).join('\n');}

export function runJunos(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const line=raw.trim().replace(/\s+/g,' ');const s:CliSession={...session,history:line?[...(session.history??[]),line].slice(-50):session.history};
 const out=(output:string,extra:Partial<CliResult>={}):CliResult=>({board:b,session:s,output,...extra});
 if(!line)return out('');
 const pr=junosPrompt(d,s);
 const syntax=(tok:string,msg:string)=>`${' '.repeat(pr.length+1+Math.max(0,raw.indexOf(tok)))}^\n${msg}`;
 const pipe=line.match(/^(.*?)\s*\|\s*(match|except|count|display set|last|trim \d+)\s*(.*)$/);
 if(pipe&&!/^sh(o(w)?)? \| compare/.test(line)&&!(s.mode==='config'&&/^sh(o(w)?)?$/.test(pipe[1]))){
  if(pipe[2]==='display set'&&/^sh(o(w)?)? conf/.test(pipe[1]))return out(junosSet(d).join('\n'));
  const base=runJunos(b,d,{...s,history:session.history},pipe[1],rt);const L=base.output.split('\n');let re:RegExp;try{re=new RegExp(pipe[3].replace(/^"|"$/g,''),'i');}catch{re=/$^/;}
  const o=pipe[2]==='match'?L.filter(l=>re.test(l)):pipe[2]==='except'?L.filter(l=>!re.test(l)):pipe[2]==='count'?[`Count: ${L.length} lines`]:pipe[2]==='last'?L.slice(-Number(pipe[3]||10)):L;
  return {...base,session:{...base.session,history:s.history},output:o.join('\n')};
 }
 let mm2:RegExpMatchArray|null;
 if(s.mode!=='config'){
  if(line==='?')return out('Possible completions:\n  clear                Clear information in the system\n  configure            Manipulate software configuration information\n  exit                 Exit the management session\n  ping                 Ping remote target\n  request              Make system-level requests\n  show                 Show system information\n  traceroute           Trace route to remote host');
  if(/^conf(i(g(u(re?)?)?)?)?$/.test(line)||line==='edit'){return {board:b,session:{...s,mode:'config',port:'',candidate:junosSet(d)},output:'Entering configuration mode\n\n[edit]'};}
  if(/^(exit|quit)$/.test(line))return out('');
  if(/^sh(o(w)?)? \?$/.test(line)||line==='show')return out('Possible completions:\n  arp                  Show system Address Resolution Protocol table entries\n  chassis              Show chassis information\n  configuration        Show current configuration\n  ethernet-switching   Show Ethernet-switching information\n  interfaces           Show interface information\n  lldp                 Show LLDP information\n  route                Show routing table information\n  system               Show system information\n  version              Show software process revision levels\n  vlans                Show VLAN information');
  let m=line.match(/^ping (\S+)(?: count (\d+))?(?: rapid)?$/);
  if(m){if(!rt)return out('ping: network simulation engine not loaded');const ip=isIp(m[1])?m[1]:rt.resolve(b,m[1]);if(!ip)return out(`ping: cannot resolve ${m[1]}: Unknown host`);const n=Math.min(100,Number(m[2]??5));const r=rt.ping(b,d.id,ip,{count:n});const reps=((r as {replies?:{type?:string;ttl?:number;rtt?:number;from?:string}[]}).replies)??[];const t=pingTally(r.events,d.id,n,r.ok);
   const good=reps.length?reps.filter(x=>x.type==='echo-reply'):Array.from({length:t.replies},()=>({ttl:64,rtt:1.2}));const rtts=good.map(x=>x.rtt??1);const mn=Math.min(...rtts),mx=Math.max(...rtts),avg=rtts.reduce((a,x)=>a+x,0)/(rtts.length||1),sd=Math.sqrt(rtts.reduce((a,x)=>a+(x-avg)**2,0)/(rtts.length||1));
   const L=reps.length?reps.map((x,i)=>x.type==='echo-reply'?`64 bytes from ${ip}: icmp_seq=${i} ttl=${x.ttl??64} time=${(x.rtt??1).toFixed(3)} ms`:x.type?.startsWith('unreachable')?`36 bytes from ${x.from}: Destination ${x.type==='unreachable-host'?'Host':'Net'} Unreachable`:`Request timeout for icmp_seq ${i}`):good.map((x,i)=>`64 bytes from ${ip}: icmp_seq=${i} ttl=${x.ttl} time=${(x.rtt??1).toFixed(3)} ms`);
   return out([`PING ${ip} (${ip}): 56 data bytes`,...L,'',`--- ${ip} ping statistics ---`,`${n} packets transmitted, ${good.length} packets received, ${Math.round((n-good.length)/n*100)}% packet loss`,...(good.length?[`round-trip min/avg/max/stddev = ${mn.toFixed(3)}/${avg.toFixed(3)}/${mx.toFixed(3)}/${sd.toFixed(3)} ms`]:[])].join('\n'),{events:r.events});}
  m=line.match(/^traceroute (\S+)$/);
  if(m){if(!rt)return out('traceroute: network simulation engine not loaded');const ip=isIp(m[1])?m[1]:rt.resolve(b,m[1]);if(!ip)return out(`traceroute: unknown host ${m[1]}`);const r=rt.traceroute(b,d.id,ip);return out([`traceroute to ${ip} (${ip}), 30 hops max, 52 byte packets`,...hopsFrom(r.output,r.events).map((h,i)=>` ${i+1}  ${h?`${h} (${h})  1.123 ms  0.912 ms  0.877 ms`:'* * *'}`)].join('\n'),{events:r.events});}
  for(const [re,fn] of OPS){const mm=line.match(re);if(mm){const r=fn(b,d,mm,s,rt);return typeof r==='string'?out(r):{board:b,session:s,output:'',...r};}}
  if(/^rollback\b/.test(line))return out(`${' '.repeat(pr.length+1)}^\nerror: 'rollback' is a configuration-mode command — type \`configure\` first`);
  if(/^commit\b/.test(line))return out(`${' '.repeat(pr.length+1)}^\nerror: 'commit' is a configuration-mode command — type \`configure\` first`);
  if((mm2=line.match(/^sh(?:o(?:w)?)? conf\S* ((?:interfaces|vlans|protocols|routing-options|system|snmp)(?: \S+)*)$/))){const pre=`set ${mm2[1]}`;const sel=junosSet(d).filter(l=>l===pre||l.startsWith(pre+' ')).map(l=>'set '+l.slice(pre.length+1));return out(sel.length?renderTree(sel.filter(l=>l!=='set ')):'');}
  if(/^(sh|sho|show)\b/.test(line)){const tok=line.split(' ')[1]??'';return out(syntax(tok,`syntax error, expecting <command>.`));}
  return out(syntax(line.split(' ')[0],'unknown command.'));
 }
 // configuration mode
 const cand=s.candidate??junosSet(d);
 const keep=(c:string[],output:string,extra:Partial<CliSession>={}):CliResult=>({board:b,session:{...s,candidate:c,...extra},output});
 if(line==='?')return keep(cand,'Possible completions:\n  commit               Commit current set of changes\n  delete               Delete a data element\n  exit                 Exit from this level\n  rollback             Roll back to previous committed configuration\n  run                  Run an operational-mode command\n  set                  Set a parameter\n  show                 Show a parameter\n  top                  Exit to top level of configuration');
 let m=line.match(/^set (.+)$/);
 if(m){const st=`set ${m[1].replace(/\s+/g,' ')}`;
  if(!/^set (system|interfaces|vlans|routing-options|protocols)\b/.test(st))return keep(cand,syntax(m[1].split(' ')[0],'syntax error.'));
  const unique=/ (host-name|interface-mode|vlan-id|description|router-id|bridge-priority) /;
  let next=cand;if(unique.test(st)){const head=st.replace(/ (\S+ ?"?[^"]*"?)$/,'');const key=st.match(unique)![0];next=cand.filter(l=>!(l.startsWith(st.split(key)[0]+key)));void head;}
  if(/ family inet address /.test(st)&&!parseCidr(st.split(' ').pop()!))return keep(cand,syntax(st.split(' ').pop()!,'error: invalid prefix length / address'));
  return keep(next.includes(st)?next:[...next,st],'\n[edit]');}
 m=line.match(/^(delete|del) (.+)$/);
 if(m){const pfx=`set ${m[2]}`;const next=cand.filter(l=>!(l===pfx||l.startsWith(pfx+' ')));if(next.length===cand.length)return keep(cand,`warning: statement not found\n\n[edit]`);return keep(next,'\n[edit]');}
 if(/^sh(o(w)?)? \| compare$/.test(line)||/^sh(o(w)?)? \| compare rollback 0$/.test(line))return keep(cand,compare(junosSet(d),cand)+'\n\n[edit]');
 if(/^sh(o(w)?)? \| display set$/.test(line))return keep(cand,cand.join('\n')+'\n\n[edit]');
 if(/^sh(o(w)?)?$/.test(line))return keep(cand,`## Last changed: ${new Date().toISOString().replace('T',' ').slice(0,19)} UTC\nversion 23.4R1.9;\n${renderTree(cand)}\n\n[edit]`);
 if(/^commit check$/.test(line)){const r=parseSet(d,cand);return keep(cand,r.ok?'configuration check succeeds\n\n[edit]':r.err+'\n\n[edit]');}
 if(/^commit( and-quit| comment .*| confirmed( \d+)?)?$/.test(line)){
  const r=parseSet(d,cand);if(!r.ok)return keep(cand,r.err+'\n\n[edit]');
  const hist=[{at:new Date().toISOString().replace('T',' ').slice(0,19),set:cand},...commits(d)].slice(0,6);if(commits(d).length===0)hist.splice(1,0,{at:'(previous)',set:junosSet(d)});
  const nb=patchDevice(b,d.id,{name:r.v.name,disabled:[...d.disabled.filter(p=>!ports(d).includes(p)),...r.v.disabled],portProfiles:r.v.portProfiles,net:{...r.v.net,junosCommits:hist.slice(0,6)} as NetExt});
  const quit=line.includes('and-quit');
  return {board:nb,session:quit?{...s,mode:'exec',candidate:undefined}:{...s,candidate:junosSet({...d,name:r.v.name,disabled:r.v.disabled,portProfiles:r.v.portProfiles,net:r.v.net})},output:`configuration check succeeds\ncommit complete${quit?'\nExiting configuration mode':'\n\n[edit]'}`};
 }
 if(/^rollback( 0)?$/.test(line))return keep(junosSet(d),'load complete\n\n[edit]');
 if((m=line.match(/^rollback ([1-5])$/))){const h=commits(d)[Number(m[1])];if(!h)return keep(cand,`error: rollback ${m[1]} not available (${Math.max(0,commits(d).length-1)} commits stored)\n\n[edit]`);return keep(h.set,'load complete\n\n[edit]');}
 if(/^rollback \d+$/.test(line))return keep(cand,'error: invalid rollback index (0-5 in lab)\n\n[edit]');
 if(/^(exit|quit)( configuration-mode)?$/.test(line)||line==='top'&&false){
  const dirty=compare(junosSet(d),cand);
  return {board:b,session:{...s,mode:'exec',candidate:undefined},output:dirty?'The configuration has been changed but not committed\nExit with uncommitted changes? [yes,no] (yes) yes\n\nExiting configuration mode':'Exiting configuration mode'};
 }
 if(line==='top')return keep(cand,'\n[edit]');
 m=line.match(/^run (.+)$/);if(m){const r=runJunos(b,d,{...s,mode:'exec'},m[1],rt);return {...r,session:{...s,candidate:cand}};}
 return keep(cand,syntax(line.split(' ')[0],'syntax error.'));
}
export function completeJunos(_d:Device,s:CliSession,raw:string):string{
 const words=s.mode==='config'?['set ','delete ','show | compare','commit','commit check','rollback 0','run ','exit']:['show interfaces terse','show route','show ethernet-switching table','show vlans','show lldp neighbors','show configuration','show version','configure','ping '];
 const low=raw.trimStart().toLowerCase();const m=words.filter(w=>w.startsWith(low));return m.length===1?m[0]:raw;
}
