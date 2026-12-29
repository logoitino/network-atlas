/* v45 Junos: routing-instances (instance-type vrf / virtual-router, route-distinguisher, vrf-target, interfaces, static routes,
   BGP / OSPF inside the instance), MPLS + LDP (family mpls, protocols mpls / ldp interface), BGP traffic engineering through
   policy-options (policy-statement terms: local-preference, metric, as-path-prepend, community add / set, next-hop self;
   community / prefix-list / as-path definitions; group / neighbor import + export; cluster = route reflector; family inet-vpn),
   802.1X (protocols dot1x authenticator, access radius-server / profile), multicast (protocols pim, igmp, igmp-snooping).
   Parsed at commit into the same NetConfig shapes the IOS / EOS / NX-OS CLIs write (agreed with the engine, v45) and rendered back
   as set statements, so a replayed or rolled-back configuration round-trips. Shows read the engine's runtime calls. */
import type {Board,Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const isIp=(s:string)=>/^\d+\.\d+\.\d+\.\d+$/.test(s)&&s.split('.').every(o=>+o<=255);
const len2mask=(l:number)=>[0,1,2,3].map(i=>String(Math.max(0,Math.min(8,l-8*i))?256-2**(8-Math.max(0,Math.min(8,l-8*i))):0)).join('.');
const mask2len=(m:string)=>m.split('.').reduce((a,o)=>a+((+o).toString(2).match(/1/g)?.length??0),0);
const netOf=(ip:string,mask:string)=>ip.split('.').map((o,i)=>+o&+mask.split('.')[i]).join('.');
const cidr=(s:string)=>{const m=/^(\d+\.\d+\.\d+\.\d+)\/(\d+)$/.exec(s);return m&&isIp(m[1])&&+m[2]<=32?{ip:m[1],mask:len2mask(+m[2]),len:+m[2]}:undefined;};
const RD=/^(\d{1,10}:\d{1,10}|\d+\.\d+\.\d+\.\d+:\d{1,5})$/;
const fail=(path:string,stmt:string,msg:string)=>`[edit ${path}]\n  '${stmt}'\n    ${msg}\nerror: configuration check-out failed`;
const unq=(s:string)=>s.replace(/^"|"$/g,'');
export type J45Api={resolveIf:(d:Device,x:string)=>string|undefined;ifn:(d:Device,p:string)=>string;ports:(d:Device)=>string[]};

/** Parse the v45 statements of a candidate into n (a clone of the device config, already filled by the main parser). */
export function junos45Parse(A:J45Api,d:Device,n:Any,lines:string[]):string|undefined{
 for(const k of ['vrfs','ospfVrfs','ldp','prefixLists','communityLists','asPathLists','dot1xSystemAuth','multicastRouting','pimRp','igmpSnoopingVlans','junosPolicies'])delete n[k];
 if(n.routeMaps)for(const k of Object.keys(n.routeMaps))if(n.routeMaps[k].some((e:Any)=>e.junos))delete n.routeMaps[k];
 for(const o of Object.values(n.ifaces??{}) as Any[]){delete o.vrf;delete o.mpls;delete o.mplsJ;delete o.auth;delete o.pim;delete o.igmpVersion;}
 for(const o of Object.values(n.svis??{}) as Any[]){delete o.vrf;delete o.pim;delete o.igmpVersion;}for(const o of Object.values(n.loopbacks??{}) as Any[])delete o.vrf;
 if(n.aaa){delete n.aaa.dot1x;n.aaa.radius=(n.aaa.radius??[]).filter((r:Any)=>!r.junos);}
 const unit=(x:string):{kind:'if'|'irb'|'lo';key:string}|undefined=>{const m=/^(\S+?)(?:\.(\d+))?$/.exec(x);if(!m)return undefined;if(m[1]==='irb')return {kind:'irb',key:m[2]??'0'};if(m[1]==='lo0')return {kind:'lo',key:m[2]??'0'};const p=A.resolveIf(d,m[1]);return p?{kind:'if',key:p}:undefined;};
 const objOf=(u:{kind:string;key:string})=>u.kind==='irb'?((n.svis??={})[u.key]??={}):u.kind==='lo'?((n.loopbacks??={})[u.key]??={ip:'',mask:''}):((n.ifaces??={})[u.key]??={});
 const vlanId=(name:string)=>{const e=Object.entries(n.vlans??{}).find(([,nm])=>nm===name);return e?+e[0]:/^\d+$/.test(name)?+name:undefined;};
 const inst:Record<string,{type?:string;rd?:string;imp:string[];exp:string[];ifs:string[];tableLabel?:boolean}>={};
 const groups:Record<string,{imp?:string;exp?:string;cluster?:string;vpn?:boolean;lp?:number;nbr:Record<string,{imp?:string;exp?:string}>}>={};
 const pol:Record<string,Record<string,Any>>={};const comm:Record<string,string[]>={};const mplsIf=new Set<string>(),ldpIf=new Set<string>(),famMpls=new Set<string>();
 const vg:Record<string,Record<string,{peerAs?:number;type?:string;nbrs:Record<string,number|undefined>}>>={};let pathCmpMed=false;
 const auth:Record<string,Any>={};let authProfile:string|undefined;const radius:Record<string,{secret?:string}>={};let pimAny=false;const igmp:Record<string,number>={};
 for(const l of lines){let m:RegExpMatchArray|null;
  // ---- routing instances
  if((m=l.match(/^set routing-instances (\S+) (.+)$/))){const nm=m[1],rest=m[2];if(nm==='mgmt_junos')continue;const I=inst[nm]??={imp:[],exp:[],ifs:[]};let r:RegExpMatchArray|null;
   if((r=rest.match(/^instance-type (vrf|virtual-router)$/)))I.type=r[1];
   else if((r=rest.match(/^route-distinguisher (\S+)$/))){if(!RD.test(r[1]))return fail(`routing-instances ${nm}`,rest,`error: invalid route-distinguisher ${r[1]}`);I.rd=r[1];}
   else if((r=rest.match(/^vrf-target (import |export )?target:(\S+)$/))){if(!RD.test(r[2]))return fail(`routing-instances ${nm}`,rest,'error: invalid target community');if(r[1]!=='export ')I.imp.push(r[2]);if(r[1]!=='import ')I.exp.push(r[2]);(I as Any).tgtForm=(I as Any).tgtForm??(r[1]?'split':'both');}
   else if(rest==='vrf-table-label')I.tableLabel=true;
   else if((r=rest.match(/^interface (\S+)$/))){const u=unit(r[1]);if(!u)return fail(`routing-instances ${nm}`,rest,`error: interface ${r[1]} not found`);I.ifs.push(r[1]);}
   else if((r=rest.match(/^routing-options static route (\S+) next-hop (\S+)$/))){const c=cidr(r[1]);if(!c||!isIp(r[2]))return fail(`routing-instances ${nm} routing-options`,rest,'syntax error');n.routes=[...(n.routes??[]),{prefix:netOf(c.ip,c.mask),mask:c.mask,nextHop:r[2],vrf:nm}];}
   else if((r=rest.match(/^protocols bgp group (\S+) (type (internal|external)|peer-as (\d+)|neighbor (\S+)(?: peer-as (\d+))?)$/))){const G=((vg[nm]??={})[r[1]]??={nbrs:{}});if(r[3])G.type=r[3];if(r[4])G.peerAs=+r[4];if(r[5]){if(!isIp(r[5]))return fail(`routing-instances ${nm} protocols bgp`,rest,'syntax error');G.nbrs[r[5]]=r[6]?+r[6]:undefined;}}
   else if((r=rest.match(/^protocols ospf area (\S+) interface (\S+?)(?:\.0)?( passive)?$/))){const area=isIp(r[1])?r[1].split('.').reduce((a,o)=>a*256+ +o,0):+r[1];const o=(n.ospfVrfs??={})[nm]??={pid:1,networks:[]};const p=A.resolveIf(d,r[2]);const ip=p?n.ifaces?.[p]?.ip:undefined;o.networks.push({net:ip??'0.0.0.0',wildcard:ip?'0.0.0.0':'255.255.255.255',area});if(r[3]&&p)o.passive=[...(o.passive??[]),p];}
   else if((r=rest.match(/^protocols ospf export (\S+)$/))){const o=(n.ospfVrfs??={})[nm]??={pid:1,networks:[]};o.redistribute=[{from:'bgp'}];o.exportPolicy=r[1];}
   else return fail(`routing-instances ${nm}`,rest,'syntax error');continue;}
  // ---- MPLS / LDP
  if((m=l.match(/^set interfaces (\S+) unit 0 family mpls$/))){const p=A.resolveIf(d,m[1]);if(p)famMpls.add(p);continue;}
  if((m=l.match(/^set protocols (mpls|ldp) interface (\S+?)(?:\.0)?$/))){if(m[2]==='all'){for(const p of A.ports(d))(m[1]==='mpls'?mplsIf:ldpIf).add(p);continue;}const p=A.resolveIf(d,m[2]);if(!p&&m[2]!=='lo0')return fail(`protocols ${m[1]}`,`interface ${m[2]}`,`error: interface ${m[2]} not found`);if(p)(m[1]==='mpls'?mplsIf:ldpIf).add(p);n.ldp??={};continue;}
  if(/^set protocols ldp( |$)/.test(l)||/^set protocols mpls( |$)/.test(l)){n.ldp??={};continue;}
  // ---- policy-options
  if((m=l.match(/^set policy-options community (\S+) members (\S+)$/))){comm[m[1]]=[...(comm[m[1]]??[]),unq(m[2])];continue;}
  if((m=l.match(/^set policy-options prefix-list (\S+) (\S+)$/))){const c=cidr(m[2]);if(!c)return fail('policy-options',l.slice(4),'syntax error');(n.prefixLists??={})[m[1]]=[...(n.prefixLists?.[m[1]]??[]),{seq:((n.prefixLists?.[m[1]]?.length??0)+1)*5,action:'permit',prefix:`${netOf(c.ip,c.mask)}/${c.len}`,junos:true}];continue;}
  if((m=l.match(/^set policy-options as-path (\S+) (.+)$/))){(n.asPathLists??={})[m[1]]=[{action:'permit',regex:unq(m[2])}];continue;}
  if((m=l.match(/^set policy-options policy-statement (\S+) (?:term (\S+) )?(from|then) (.+)$/))){const t=((pol[m[1]]??={})[m[2]??'__']??={});const v=m[4];let r:RegExpMatchArray|null;
   if(m[3]==='from'){if((r=v.match(/^prefix-list (\S+)$/)))t.prefixList=r[1];else if((r=v.match(/^community (\S+)$/)))t.community=r[1];else if((r=v.match(/^as-path (\S+)$/)))t.asPath=r[1];else t.other=true;}
   else{if((r=v.match(/^local-preference (\d+)$/)))t.localPref=+r[1];else if((r=v.match(/^metric (\d+)$/)))t.med=+r[1];else if((r=v.match(/^as-path-prepend (.+)$/))){const a=unq(r[1]).split(/\s+/);if(a.some(x=>!/^\d+$/.test(x)))return fail(`policy-options policy-statement ${m[1]}`,`then ${v}`,'error: invalid as-path-prepend');t.prepend=a.map(Number);}
    else if((r=v.match(/^community (add|set) (\S+)$/))){t.comm=r[2];t.commAdd=r[1]==='add';}else if(v==='next-hop self')t.nhs=true;else if(v==='accept')t.accept=true;else if(v==='reject')t.reject=true;}
   continue;}
  // ---- BGP extras (the main parser builds groups → neighbors)
  if((m=l.match(/^set protocols bgp group (\S+) (import (\S+)|export (\S+)|cluster (\S+)|family inet-vpn unicast|local-preference (\d+)|neighbor (\S+) (import|export) (\S+))$/))){const G=groups[m[1]]??={nbr:{}};
   if(m[3])G.imp=m[3];else if(m[4])G.exp=m[4];else if(m[5]){if(!isIp(m[5]))return fail(`protocols bgp group ${m[1]}`,`cluster ${m[5]}`,'error: invalid cluster identifier');G.cluster=m[5];}else if(m[6])G.lp=+m[6];else if(m[7]){(G.nbr[m[7]]??={})[m[8]==='import'?'imp':'exp']=m[9];}else G.vpn=true;continue;}
  if(/^set protocols bgp path-selection always-compare-med$/.test(l)){pathCmpMed=true;continue;}
  // ---- 802.1X
  if((m=l.match(/^set protocols dot1x authenticator authentication-profile-name (\S+)$/))){authProfile=m[1];continue;}
  if((m=l.match(/^set protocols dot1x authenticator interface (\S+?)(?:\.0)? (supplicant (single|single-secure|multiple)|mac-radius( restrict)?|guest-vlan (\S+)|server-reject-vlan (\S+)|server-fail vlan-name (\S+)|reauthentication (\d+)|retries \d+|transmit-period (\d+))$/))){
   const p=A.resolveIf(d,m[1]);if(!p)return fail('protocols dot1x authenticator',`interface ${m[1]}`,`error: interface ${m[1]} not found`);const a=auth[p]??={control:'auto',dot1x:true};
   if(m[3])a.hostMode=m[3]==='multiple'?'multi-auth':'single-host';if(m[2].startsWith('mac-radius')){a.mab=true;if(m[4])a.dot1x=false;}const vl=(x:string)=>vlanId(x);
   for(const [i,k] of [[5,'guestVlan'],[6,'failVlan'],[7,'criticalVlan']] as const)if(m[i]){const v=vl(m[i]);if(v===undefined)return fail('protocols dot1x authenticator',`interface ${m[1]} ${m[2]}`,`error: VLAN ${m[i]} is not defined`);a[k]=v;}
   if(m[8])a.reauthPeriod=+m[8];if(m[9])a.txPeriod=+m[9];continue;}
  if((m=l.match(/^set protocols dot1x authenticator interface (\S+?)(?:\.0)?$/))){const p=A.resolveIf(d,m[1]);if(!p)return fail('protocols dot1x authenticator',`interface ${m[1]}`,`error: interface ${m[1]} not found`);auth[p]??={control:'auto',dot1x:true};continue;}
  if((m=l.match(/^set access radius-server (\S+) (secret (\S+)|port \d+|source-address \S+)$/))){if(!isIp(m[1]))return fail('access',l.slice(11),'syntax error');(radius[m[1]]??={}).secret=m[3]?unq(m[3]):radius[m[1]]?.secret;continue;}
  if(/^set access profile \S+ (authentication-order radius|radius (authentication|accounting)-server .+)$/.test(l))continue;
  // ---- multicast
  if((m=l.match(/^set protocols pim interface (\S+?)(?:\.(\d+))?(?: mode sparse)?$/))){pimAny=true;if(m[1]==='all'){for(const p of A.ports(d))if(n.ifaces?.[p]?.ip)objOf({kind:'if',key:p}).pim='sparse-mode';for(const o of Object.values(n.svis??{}) as Any[])if(o.ip)o.pim='sparse-mode';(n as Any).pimAll=true;continue;}
   const u=unit(m[2]?`${m[1]}.${m[2]}`:m[1]);if(!u)return fail('protocols pim',`interface ${m[1]}`,`error: interface ${m[1]} not found`);objOf(u).pim='sparse-mode';continue;}
  if((m=l.match(/^set protocols pim rp (static|local) address (\S+)$/))){if(!isIp(m[2]))return fail('protocols pim rp',l.slice(23),'syntax error');n.pimRp={address:m[2],...(m[1]==='local'?{local:true}:{})};pimAny=true;continue;}
  if((m=l.match(/^set protocols igmp interface (\S+) version ([123])$/))){igmp[m[1]]=+m[2];continue;}
  if((m=l.match(/^set protocols igmp-snooping vlan (\S+) disable$/))){const v=m[1]==='all'?undefined:vlanId(m[1]);if(m[1]==='all')n.igmpSnooping=false;else if(v!==undefined)(n.igmpSnoopingVlans??={})[String(v)]=false;continue;}
  if(/^set protocols igmp-snooping vlan \S+$/.test(l))continue;
 }
 // ---- instances → vrfs
 for(const [nm,I] of Object.entries(inst)){if(!I.type)return fail(`routing-instances ${nm}`,'instance-type','error: instance-type must be specified');
  if(I.type==='vrf'&&!I.rd)return fail(`routing-instances ${nm}`,'route-distinguisher','error: route-distinguisher must be configured for a vrf instance');
  if(I.type==='vrf'&&!I.imp.length&&!I.exp.length)return fail(`routing-instances ${nm}`,'vrf-target',"error: vrf-target or vrf-import/vrf-export must be configured for a vrf instance");
  (n.vrfs??={})[nm]={...(I.rd?{rd:I.rd}:{}),rtImport:[...new Set(I.imp)],rtExport:[...new Set(I.exp)],junosType:I.type,...((I as Any).tgtForm?{tgtForm:(I as Any).tgtForm}:{}),...(I.tableLabel?{tableLabel:true}:{})};
  for(const x of I.ifs){const u=unit(x)!;objOf(u).vrf=nm;}
  for(const [gn,G] of Object.entries(vg[nm]??{})){const v=((n.bgp??={asn:0,neighbors:[],networks:[]}).vrfs??={})[nm]??={neighbors:[],networks:[]};for(const [ip,pa] of Object.entries(G.nbrs))v.neighbors.push({ip,remoteAs:pa??G.peerAs??(G.type==='internal'?n.bgp.asn:0),group:gn});v.redistribute=['connected'];}}
 for(const r of (n.routes??[]) as Any[])if(r.vrf&&!inst[r.vrf])return fail('routing-instances',r.vrf,'error: routing instance not defined');
 for(const p of new Set([...famMpls,...mplsIf,...ldpIf])){const o=objOf({kind:'if',key:p});o.mplsJ={family:famMpls.has(p),mpls:mplsIf.has(p),ldp:ldpIf.has(p)};if(famMpls.has(p)&&mplsIf.has(p)&&ldpIf.has(p))o.mpls=true;}
 {const jrid=n.ospf?.routerId??(n as {junosRouterId?:string}).junosRouterId;if(n.ldp&&jrid)n.ldp.routerId=jrid;const brid=(n as {junosBgpRid?:string}).junosBgpRid??jrid;if(n.bgp&&!n.bgp.routerId&&brid)n.bgp.routerId=brid;}
 // ---- policy → route-maps + lists
 for(const [nm,list] of Object.entries(comm))(n.communityLists??={})[nm]=[{action:'permit',communities:list,junos:true}];
 for(const [nm,terms] of Object.entries(pol)){const entries:Any[]=[];let seq=0;for(const [tn,t] of Object.entries(terms)){seq+=10;const set:Any={},match:Any={};
  if(t.localPref!==undefined)set.localPref=t.localPref;if(t.med!==undefined)set.med=t.med;if(t.prepend)set.asPathPrepend=t.prepend;if(t.comm){set.community=comm[t.comm]??[t.comm];if(t.commAdd)set.communityAdditive=true;set.communityName=t.comm;}
  if(t.prefixList)match.prefixList=t.prefixList;if(t.community)match.community=t.community;if(t.asPath)match.asPath=t.asPath;
  if(!Object.keys(set).length&&!Object.keys(match).length&&!t.nhs)continue;entries.push({seq,action:t.reject?'deny':'permit',junos:true,term:tn,...(Object.keys(set).length?{set}:{}),...(Object.keys(match).length?{match}:{}),...(t.nhs?{nextHopSelf:true}:{}),...(t.accept?{accept:true}:{})});}
  if(entries.length)(n.routeMaps??={})[nm]=entries;}
 // ---- BGP groups → neighbor policy
 if(n.bgp){if(pathCmpMed)n.bgp.alwaysCompareMed=true;else delete n.bgp.alwaysCompareMed;
  const gOf=(ip:string)=>{for(const l of lines){const m=l.match(/^set protocols bgp group (\S+) neighbor (\S+)/);if(m&&m[2]===ip)return m[1];}return undefined;};
  for(const nb of n.bgp.neighbors as Any[]){for(const k of ['routeReflectorClient','routeMapIn','routeMapOut','nextHopSelf','localPref','group'])delete nb[k];const gn=gOf(nb.ip);if(!gn)continue;nb.group=gn;const G=groups[gn];if(!G)continue;
   const imp=G.nbr[nb.ip]?.imp??G.imp,exp=G.nbr[nb.ip]?.exp??G.exp;if(imp)nb.routeMapIn=imp;if(exp&&n.routeMaps?.[exp])nb.routeMapOut=exp;if(G.cluster){nb.routeReflectorClient=true;n.bgp.clusterId=G.cluster;}
   if(exp&&(n.routeMaps?.[exp]??[]).some((e:Any)=>e.nextHopSelf))nb.nextHopSelf=true;if(G.lp!==undefined)nb.localPref=G.lp;nb.sendCommunity='both'; /* Junos advertises communities by default */}
  const vpn=(n.bgp.neighbors as Any[]).filter(nb=>nb.group&&groups[nb.group]?.vpn).map(nb=>nb.ip);if(vpn.length)n.bgp.vpnv4={neighbors:vpn};else delete n.bgp.vpnv4;
  if(!Object.values(groups).some(G=>G.cluster))delete n.bgp.clusterId;}
 // ---- 802.1X
 if(Object.keys(auth).length){n.dot1xSystemAuth=true;n.aaa??={newModel:true};n.aaa.newModel=true;n.aaa.dot1x=['group radius'];if(authProfile)n.aaa.dot1xProfile=authProfile;for(const [p,a] of Object.entries(auth))objOf({kind:'if',key:p}).auth=a;}
 for(const [ip,r] of Object.entries(radius)){n.aaa??={newModel:true};n.aaa.radius=[...(n.aaa.radius??[]).filter((x:Any)=>x.ip!==ip),{name:ip,ip,key:r.secret??'',junos:true}];}
 // ---- multicast
 if(pimAny)n.multicastRouting=true;for(const [k,v] of Object.entries(igmp)){const u=unit(k);if(u)objOf(u).igmpVersion=v;}
 return undefined;}

/** set statements for the v45 state (appended to junosSet) */
export function junos45Set(A:J45Api,d:Device,n:Any):string[]{const L:string[]=[];const I=(p:string)=>A.ifn(d,p);
 const unitName=(kind:'if'|'irb'|'lo',k:string)=>kind==='irb'?`irb.${k}`:kind==='lo'?`lo0.${k}`:`${I(k)}.0`;
 for(const [nm,v0] of Object.entries(n.vrfs??{}) as [string,Any][]){const v={...v0,rtImport:v0.rtImport??[],rtExport:v0.rtExport??[]};const t=v.junosType??(v.rd?'vrf':'virtual-router');L.push(`set routing-instances ${nm} instance-type ${t}`);
  for(const [p,o] of Object.entries(n.ifaces??{}) as [string,Any][])if(o?.vrf===nm&&A.ports(d).includes(p))L.push(`set routing-instances ${nm} interface ${unitName('if',p)}`);
  for(const [k,o] of Object.entries(n.svis??{}) as [string,Any][])if(o?.vrf===nm)L.push(`set routing-instances ${nm} interface ${unitName('irb',k)}`);
  for(const [k,o] of Object.entries(n.loopbacks??{}) as [string,Any][])if(o?.vrf===nm)L.push(`set routing-instances ${nm} interface ${unitName('lo',k)}`);
  if(v.rd)L.push(`set routing-instances ${nm} route-distinguisher ${v.rd}`);
  const both=v.tgtForm!=='split'&&v.rtImport.length===1&&v.rtExport.length===1&&v.rtImport[0]===v.rtExport[0];if(both)L.push(`set routing-instances ${nm} vrf-target target:${v.rtImport[0]}`);else{for(const x of v.rtImport)L.push(`set routing-instances ${nm} vrf-target import target:${x}`);for(const x of v.rtExport)L.push(`set routing-instances ${nm} vrf-target export target:${x}`);}
  if(v.tableLabel)L.push(`set routing-instances ${nm} vrf-table-label`);
  for(const r of (n.routes??[]) as Any[])if(r.vrf===nm)L.push(`set routing-instances ${nm} routing-options static route ${r.prefix}/${mask2len(r.mask)} next-hop ${r.nextHop}`);
  for(const nb of (n.bgp?.vrfs?.[nm]?.neighbors??[]) as Any[]){const g=nb.group??'CE';const ib=nb.remoteAs===n.bgp.asn;L.push(`set routing-instances ${nm} protocols bgp group ${g} type ${ib?'internal':'external'}`,`set routing-instances ${nm} protocols bgp group ${g} neighbor ${nb.ip}${ib?'':` peer-as ${nb.remoteAs}`}`);}
  const o=n.ospfVrfs?.[nm];if(o){for(const p of A.ports(d)){const c=n.ifaces?.[p];if(c?.vrf!==nm||!c.ip)continue;const nw=o.networks.find((x:Any)=>x.net===c.ip||x.wildcard==='255.255.255.255');if(nw)L.push(`set routing-instances ${nm} protocols ospf area ${[24,16,8,0].map(s=>Math.floor(nw.area/2**s)%256).join('.')} interface ${I(p)}.0${o.passive?.includes(p)?' passive':''}`);}if(o.exportPolicy)L.push(`set routing-instances ${nm} protocols ospf export ${o.exportPolicy}`);}}
 // MPLS / LDP
 for(const [p,o] of Object.entries(n.ifaces??{}) as [string,Any][]){if(!A.ports(d).includes(p))continue;const j=o?.mplsJ??(o?.mpls?{family:true,mpls:true,ldp:true}:undefined);if(!j)continue;if(j.family)L.push(`set interfaces ${I(p)} unit 0 family mpls`);if(j.mpls)L.push(`set protocols mpls interface ${I(p)}.0`);if(j.ldp)L.push(`set protocols ldp interface ${I(p)}.0`);}
 // policy-options
 for(const [nm,l] of Object.entries(n.communityLists??{}) as [string,Any[]][])for(const c of l[0]?.communities??[])L.push(`set policy-options community ${nm} members ${c}`);
 for(const [nm,l] of Object.entries(n.prefixLists??{}) as [string,Any[]][])for(const e of l)if(e.action==='permit'&&!e.ge&&!e.le)L.push(`set policy-options prefix-list ${nm} ${e.prefix}`);
 for(const [nm,l] of Object.entries(n.asPathLists??{}) as [string,Any[]][])if(l[0])L.push(`set policy-options as-path ${nm} "${l[0].regex}"`);
 for(const [nm,list] of Object.entries(n.routeMaps??{}) as [string,Any[]][]){if(!list.some(e=>e.junos||e.set||e.match?.prefixList||e.match?.community||e.match?.asPath))continue;
  for(const e of list){if(!e.junos&&!e.set&&!e.match)continue;const P=`set policy-options policy-statement ${nm} term ${e.term??`t${e.seq}`}`;const m=e.match??{},s=e.set??{};
   if(m.prefixList)L.push(`${P} from prefix-list ${m.prefixList}`);if(m.community)L.push(`${P} from community ${m.community}`);if(m.asPath)L.push(`${P} from as-path ${m.asPath}`);
   if(s.localPref!==undefined)L.push(`${P} then local-preference ${s.localPref}`);if(s.med!==undefined)L.push(`${P} then metric ${s.med}`);if(s.asPathPrepend?.length)L.push(`${P} then as-path-prepend "${s.asPathPrepend.join(' ')}"`);
   if(s.community?.length){const cn=s.communityName??`C-${s.community[0].replace(':','-')}`;if(!n.communityLists?.[cn])L.push(...s.community.map((c:string)=>`set policy-options community ${cn} members ${c}`));L.push(`${P} then community ${s.communityAdditive?'add':'set'} ${cn}`);}
   if(e.nextHopSelf)L.push(`${P} then next-hop self`);if(e.action==='deny')L.push(`${P} then reject`);else if(e.accept||e.junos)L.push(`${P} then accept`);}}
 // BGP neighbor policy (the base renderer emits groups IBGP / EBGP)
 const bg=n.bgp;if(bg){if(bg.alwaysCompareMed)L.push('set protocols bgp path-selection always-compare-med');
  for(const nb of (bg.neighbors??[]) as Any[]){const g=nb.remoteAs===bg.asn?'IBGP':'EBGP';const G=nb.routeReflectorClient?'RR-CLIENTS':g;
   if(nb.routeMapIn)L.push(`set protocols bgp group ${G} neighbor ${nb.ip} import ${nb.routeMapIn}`);if(nb.routeMapOut)L.push(`set protocols bgp group ${G} neighbor ${nb.ip} export ${nb.routeMapOut}`);
   if(nb.localPref!==undefined)L.push(`set protocols bgp group ${G} local-preference ${nb.localPref}`);}
  if(bg.vpnv4?.neighbors?.length)for(const g of new Set((bg.neighbors as Any[]).filter(x=>bg.vpnv4.neighbors.includes(x.ip)).map(x=>x.routeReflectorClient?'RR-CLIENTS':x.remoteAs===bg.asn?'IBGP':'EBGP')))L.push(`set protocols bgp group ${g} family inet-vpn unicast`);}
 // 802.1X
 if(n.aaa?.dot1x&&n.dot1xSystemAuth){const prof=n.aaa.dot1xProfile??'DOT1X-PROFILE';L.push(`set protocols dot1x authenticator authentication-profile-name ${prof}`);
  for(const r of (n.aaa.radius??[]) as Any[])if(r.ip)L.push(`set access radius-server ${r.ip} secret "${r.key}"`);L.push(`set access profile ${prof} authentication-order radius`);for(const r of (n.aaa.radius??[]) as Any[])if(r.ip)L.push(`set access profile ${prof} radius authentication-server ${r.ip}`);
  const vn=(id:number)=>n.vlans?.[String(id)]??String(id);
  for(const [p,o] of Object.entries(n.ifaces??{}) as [string,Any][]){const a=o?.auth;if(!a||!A.ports(d).includes(p))continue;const P=`set protocols dot1x authenticator interface ${I(p)}.0`;
   L.push(`${P} supplicant ${a.hostMode==='multi-auth'||a.hostMode==='multi-host'?'multiple':'single'}`);if(a.mab)L.push(`${P} mac-radius${a.dot1x===false?' restrict':''}`);if(a.guestVlan)L.push(`${P} guest-vlan ${vn(a.guestVlan)}`);if(a.failVlan)L.push(`${P} server-reject-vlan ${vn(a.failVlan)}`);if(a.criticalVlan)L.push(`${P} server-fail vlan-name ${vn(a.criticalVlan)}`);if(a.reauthPeriod)L.push(`${P} reauthentication ${a.reauthPeriod}`);if(a.txPeriod)L.push(`${P} transmit-period ${a.txPeriod}`);}}
 // multicast
 if((n as Any).pimAll&&n.multicastRouting)L.push('set protocols pim interface all mode sparse');else{for(const [p,o] of Object.entries(n.ifaces??{}) as [string,Any][])if(o?.pim&&A.ports(d).includes(p))L.push(`set protocols pim interface ${I(p)}.0 mode sparse`);for(const [k,o] of Object.entries(n.svis??{}) as [string,Any][])if(o?.pim)L.push(`set protocols pim interface irb.${k} mode sparse`);for(const [k,o] of Object.entries(n.loopbacks??{}) as [string,Any][])if(o?.pim)L.push(`set protocols pim interface lo0.${k} mode sparse`);}
 if(n.pimRp)L.push(`set protocols pim rp ${n.pimRp.local?'local':'static'} address ${n.pimRp.address}`);
 for(const [p,o] of Object.entries(n.ifaces??{}) as [string,Any][])if(o?.igmpVersion&&A.ports(d).includes(p))L.push(`set protocols igmp interface ${I(p)}.0 version ${o.igmpVersion}`);for(const [k,o] of Object.entries(n.svis??{}) as [string,Any][])if(o?.igmpVersion)L.push(`set protocols igmp interface irb.${k} version ${o.igmpVersion}`);
 if(n.igmpSnooping===false)L.push('set protocols igmp-snooping vlan all disable');for(const [v,on] of Object.entries(n.igmpSnoopingVlans??{}))if(on===false)L.push(`set protocols igmp-snooping vlan ${n.vlans?.[v]??v} disable`);
 return L;}

/** move RR-client neighbours of the base renderer's IBGP group into RR-CLIENTS (Junos `cluster` is a group statement) */
export function junos45FixGroups(n:Any,L:string[]){const bg=n.bgp;if(!bg)return;const rr=(bg.neighbors as Any[]).filter(x=>x.routeReflectorClient).map(x=>x.ip);if(!rr.length)return;
 for(let i=0;i<L.length;i++){const m=L[i].match(/^set protocols bgp group IBGP neighbor (\S+)$/);if(m&&rr.includes(m[1]))L[i]=`set protocols bgp group RR-CLIENTS neighbor ${m[1]}`;}
 const at=L.findIndex(l=>l.startsWith('set protocols bgp group RR-CLIENTS'));L.splice(at<0?L.length:at,0,'set protocols bgp group RR-CLIENTS type internal',`set protocols bgp group RR-CLIENTS cluster ${bg.clusterId??bg.routerId??'0.0.0.0'}`);
 if(bg.networks.length&&!L.includes('set protocols bgp group RR-CLIENTS export EXPORT'))L.push('set protocols bgp group RR-CLIENTS export EXPORT');
 if(!(bg.neighbors as Any[]).some(x=>x.remoteAs===bg.asn&&!x.routeReflectorClient)){for(let i=L.length-1;i>=0;i--)if(/^set protocols bgp group IBGP (type internal|export EXPORT)$/.test(L[i]))L.splice(i,1);}
 /* the base renderer repeats `type` per neighbour; keep one */
 const seen=new Set<string>();for(let i=0;i<L.length;i++){if(/^set protocols bgp group \S+ (type|cluster|export EXPORT)/.test(L[i])){if(seen.has(L[i])){L.splice(i,1);i--;}else seen.add(L[i]);}}}

// ------------------------------------------------------------------ operational shows
const call=(rt:Any,fn:string,b:Board,d:Device,...a:Any[])=>{const f=rt?.[fn];if(!f)return undefined;try{return f.call(rt,b,d.id,...a);}catch{return undefined;}};
export function junos45Show(A:J45Api,b:Board,d:Device,line:string,rt?:NetRuntime):string|undefined{const n=(d.net??{}) as Any;let m:RegExpMatchArray|null;const pn=(p:string)=>A.ports(d).includes(p)?`${A.ifn(d,p)}.0`:p;
 if((m=line.match(/^sh(?:o(?:w)?)? route table (\S+?)\.inet\.0$/))){if(!n.vrfs?.[m[1]])return `error: routing table ${m[1]}.inet.0 not found`;const rs=(call(rt,'vrfRoutes',b,d,m[1])??[]) as Any[];
  const code=(c:string)=>c==='C'?'Direct':c==='L'?'Local':c==='S'?'Static':c.startsWith('O')?'OSPF':c==='B'?'BGP':c;const pref=(c:string,ad:number)=>c==='C'?0:c==='L'?0:c==='S'?5:c.startsWith('O')?10:c==='B'?170:ad;
  return [``,`${m[1]}.inet.0: ${rs.length} destinations, ${rs.length} routes (${rs.length} active, 0 holddown, 0 hidden)`,'+ = Active Route, - = Last Active, * = Both','',...rs.flatMap(r=>[`${`${r.prefix}/${mask2len(r.mask)}`.padEnd(19)}*[${code(r.code)}/${pref(r.code,r.ad)}] 00:12:31${r.code==='B'?`, localpref 100, from ${r.nextHop}`:''}`,`                    ${r.code==='C'||r.code==='L'?'> via':`>  to ${r.nextHop} via`} ${r.iface?pn(r.iface):'lsi.0'}${r.code==='B'?`, Push ${16+rs.indexOf(r)}`:''}`])].join('\n');}
 if(/^sh(?:o(?:w)?)? route instance$/.test(line))return ['Instance             Type','         Primary RIB                                     Active/holddown/hidden','master               forwarding','         inet.0                                          0/0/0',...Object.entries(n.vrfs??{}).flatMap(([nm,v]:[string,Any])=>[`${nm.padEnd(21)}${v.junosType??'vrf'}`,`         ${nm}.inet.0`.padEnd(57)+'0/0/0'])].join('\n');
 const pip=(x:Any)=>{if(isIp(x.peer))return x.peer;const pd=b.devices.find(y=>y.id===x.peer||y.name===x.peer);return (pd?.net as Any)?.ifaces?.[x.peerIface]?.ip??x.peer;};
 if(/^sh(?:o(?:w)?)? ldp neighbor$/.test(line)){const ns=((call(rt,'ldpNeighbors',b,d)??[]) as Any[]).map(x=>({...x,peer:pip(x)}));return ['Address                             Interface       Label space ID     Hold time',...ns.map(x=>`${x.peer.padEnd(36)}${pn(x.iface).padEnd(16)}${`${x.routerId??x.peer}:0`.padEnd(19)}${x.state==='up'||x.state==='Oper'?'12':'0'}`)].join('\n');}
 if(/^sh(?:o(?:w)?)? ldp session$/.test(line)){const ns=(call(rt,'ldpNeighbors',b,d)??[]) as Any[];return ['  Address                           State       Connection  Hold time  Adv. Mode',...ns.map(x=>`${(x.routerId??x.peer).padEnd(36)}${x.state==='up'||x.state==='Oper'?'Operational':'Nonexistent'} ${x.state==='up'||x.state==='Oper'?'Open':'Closed'}        26         DU`)].join('\n');}
 if(/^sh(?:o(?:w)?)? route table mpls\.0$/.test(line)){const l=(call(rt,'lfib',b,d)??[]) as Any[];return [`mpls.0: ${l.length+3} destinations, ${l.length+3} routes (${l.length+3} active, 0 holddown, 0 hidden)`,'+ = Active Route, - = Last Active, * = Both','','0                  *[MPLS/0] 1d 02:13:02, metric 1','                      to table inet.0',...l.flatMap(x=>[`${String(x.inLabel).padEnd(19)}*[LDP/9] 00:12:31, metric 1`,`                    >  to ${x.nextHop} via ${pn(x.iface)}, ${x.outLabel==='pop'?'Pop':x.outLabel==='untagged'?'Pop      (untagged)':`Swap ${x.outLabel}`}`])].join('\n').replace(/via undefined/g,'via lsi.0').replace(/to undefined/g,'to table');}
 if(/^sh(?:o(?:w)?)? route table bgp\.l3vpn\.0$/.test(line)){const t=(call(rt,'vpnv4Table',b,d)??[]) as Any[];return [`bgp.l3vpn.0: ${t.length} destinations, ${t.length} routes (${t.length} active, 0 holddown, 0 hidden)`,'+ = Active Route, - = Last Active, * = Both','',...t.flatMap(r=>[`${r.rd}:${r.prefix}/${r.len}`,`                   *[BGP/170] 00:12:31, localpref 100, from ${r.nextHop}`,`                      AS path: I, validation-state: unverified`,`                    >  to ${r.nextHop}, Push ${r.label}`])].join('\n');}
 if((m=line.match(/^sh(?:o(?:w)?)? route (\d+\.\d+\.\d+\.\d+(?:\/\d+)?)( detail| extensive)?$/))&&(rt as Any)?.bgpTable){const rows=(call(rt,'bgpTable',b,d)??[]) as Any[];const [ip,len]=m[1].split('/');const r=rows.find(x=>x.prefix===ip&&(len===undefined||x.len===+len));if(!r)return m[2]?'':undefined;
  const best=r.paths.filter((p:Any)=>p.best).length;return [``,`inet.0: ${rows.length} destinations, ${rows.reduce((a:number,x:Any)=>a+x.paths.length,0)} routes`,`${r.prefix}/${r.len} (${r.paths.length} entries, ${best} announced)`,...r.paths.flatMap((p:Any)=>[`        ${p.best?'*':' '}BGP    Preference: 170/-${(p.localPref??100)+1}`,`                Next hop: ${p.nextHop}`,`                State: <${p.best?'Active ':''}${p.ibgp?'Int ':''}Ext>`,...(p.best?[]:[`                Inactive reason: ${p.reason??'Not Best in its group'}`]),`                Local AS: ${n.bgp?.asn??0} Peer AS: ${p.asPath[0]??n.bgp?.asn??0}`,`                Age: 12:31  Metric: ${p.metric??0}`,`                Task: BGP_${p.asPath[0]??n.bgp?.asn}.${p.from??p.nextHop}`,`                AS path: ${[...p.asPath].join(' ')} ${p.origin==='i'?'I':p.origin==='e'?'E':'?'}`,...(p.communities?.length?[`                Communities: ${p.communities.join(' ')}`]:[]),...(p.originator?[`                Cluster list:  ${(p.clusterList??[]).join(' ')}`,`                Originator ID: ${p.originator}`]:[]),`                Localpref: ${p.localPref??100}`,`                Router ID: ${p.routerId??p.from??p.nextHop}`])].join('\n');}
 /* 6b: the radius-server verify (intents.ts): authd's counters, from the engine's 802.1X / MAB sessions (each attempt asks the RADIUS server once) */
 if(/^sh(?:o(?:w)?)? network-access aaa statistics authentication$/.test(line)){const ss=((call(rt,'authSessions',b,d)??[]) as Any[]).filter(x=>x.method!=='none'&&x.status!=='guest') /* a guest-VLAN client never reached the server */;const acc=ss.filter(x=>x.status==='authorized').length,rej=ss.filter(x=>x.status==='auth-fail').length;
  return ['Authentication module statistics',`  Requests received: ${ss.length}`,`  Accepts: ${acc}`,`  Rejects: ${rej}`,`  Challenges: ${ss.length-acc-rej}`].join('\n');}
 if(/^sh(?:o(?:w)?)? dot1x interface( detail)?$/.test(line)){const det=/detail/.test(line);const ss=(call(rt,'authSessions',b,d)??[]) as Any[];const ifs=Object.entries(n.ifaces??{}).filter(([,o]:[string,Any])=>o?.auth) as [string,Any][];
  if(!det)return ['802.1X Information:','Interface     Role           State           MAC address          User',...ifs.map(([p])=>{const s=ss.find(x=>x.port===p);return `${pn(p).padEnd(14)}Authenticator  ${(s?(s.status==='authorized'?'Authenticated':s.status==='guest'?'Authenticated':s.status==='auth-fail'?'Held':'Connecting'):'Initialize').padEnd(16)}${(s?.mac??'').padEnd(21)}${s?.user??''}`;})].join('\n');
  return ifs.map(([p,o])=>{const s=ss.find(x=>x.port===p);return [`${pn(p)}`,'  Role: Authenticator',`  Administrative state: Auto`,`  Supplicant mode: ${o.auth.hostMode==='multi-auth'?'Multiple':'Single'}`,'  Number of retries: 3','  Quiet period: 60 seconds',`  Transmit period: ${o.auth.txPeriod??30} seconds`,`  Mac Radius: ${o.auth.mab?'Enabled':'Disabled'}`,`  Mac Radius Restrict: ${o.auth.dot1x===false?'Enabled':'Disabled'}`,`  Reauthentication: ${o.auth.reauthPeriod?'Enabled':'Disabled'}`,...(o.auth.guestVlan?[`  Guest VLAN member: ${n.vlans?.[String(o.auth.guestVlan)]??o.auth.guestVlan}`]:[]),`  Number of connected supplicants: ${s?1:0}`,...(s?[`    Supplicant: ${s.user??s.mac}, ${s.mac}`,`      Operational state: ${s.status==='authorized'?'Authenticated':s.status==='auth-fail'?'Held':'Connecting'}`,`      Authentication method: ${s.method==='mab'?'Mac Radius':'Radius'}`,...(s.vlan?[`      Authenticated VLAN: ${n.vlans?.[String(s.vlan)]??s.vlan}`]:[])]:[])].join('\n');}).join('\n\n');}
 if(/^sh(?:o(?:w)?)? multicast route( extensive)?$/.test(line)){const ms=((call(rt,'mroutes',b,d)??[]) as Any[]).filter(x=>x.source!=='*');return ['Instance: master Family: INET','',...ms.flatMap(x=>[`Group: ${x.group}`,`    Source: ${x.source}/32`,`    Upstream interface: ${pn(x.incoming)}`,`    Downstream interface list:`,...x.outgoing.map((o:string)=>`        ${pn(o)}`),''])].join('\n');}
 if(/^sh(?:o(?:w)?)? pim neighbors$/.test(line)){const ns=(call(rt,'pimNeighbors',b,d)??[]) as Any[];return ['Instance: PIM.master','B = Bidirectional Capable, G = Generation Identifier','H = Hello Option Holdtime, L = Hello Option LAN Prune Delay,','P = Hello Option DR Priority, T = Tracking Bit','','Interface           IP V Mode        Option       Uptime Neighbor addr',...ns.map(x=>`${pn(x.iface).padEnd(20)}4 2             HPLGT      ${x.uptime??'00:03:11'} ${x.address??x.neighbor}`)].join('\n');}
 /* cli-vendors-3: `show pim interfaces` — the PIM-enabled interfaces, with the neighbour count and DR from the engine (intents.ts pim-sparse verify) */
 if(/^sh(?:o(?:w)?)? pim interfaces$/.test(line)){const ns=(call(rt,'pimNeighbors',b,d)??[]) as Any[];const row=(nm:string,keys:string[],o:Any)=>{const here=ns.filter(x=>keys.includes(x.iface));const dr=here.find(x=>x.dr)?.neighbor??o.ip??'';return `${nm.padEnd(20)}Up   S    4  2 ${(here.some(x=>x.dr)?'NotDR,NotCap':'DR,NotCap').padEnd(13)}${String(here.length).padStart(5)} 0/0            ${dr}`;};
  const rows=[...Object.entries(n.ifaces??{}).filter(([p,o]:[string,Any])=>o?.pim&&A.ports(d).includes(p)).map(([p,o]:[string,Any])=>row(pn(p),[p,A.ifn(d,p)],o)),...Object.entries(n.svis??{}).filter(([,o]:[string,Any])=>o?.pim).map(([v,o]:[string,Any])=>row(`irb.${v}`,[`Vlan${v}`,`vlan${v}`,`irb.${v}`],o))];
  return ['Stat = Status, V = Version, NbrCnt = Neighbor Count,','S = Sparse, D = Dense, B = Bidirectional,','DR = Designated Router, DDR = Dual DR, DistDR = Distributed DR,','P2P = Point-to-point link, P2MP = Point-to-Multipoint,','Active = Bidirectional is active, NotCap = Not Bidirectional Capable','','Instance: PIM.master','','Name                Stat Mode IP V State        NbrCnt JoinCnt(sg/*g) DR address',...rows].join('\n');}
 if(/^sh(?:o(?:w)?)? pim rps$/.test(line))return ['Instance: PIM.master','address-family INET','RP address               Type        Mode   Holdtime Timeout Groups Group prefixes',...(n.pimRp?[`${n.pimRp.address.padEnd(25)}${n.pimRp.local?'static':'static'}      sparse        0    None      1 224.0.0.0/4`]:[])].join('\n');
 if(/^sh(?:o(?:w)?)? igmp group$/.test(line)){const gs=(call(rt,'igmpGroups',b,d)??[]) as Any[];return gs.map(g=>[`Interface: ${pn(g.iface)}, Groups: 1`,`    Group: ${g.group}`,'        Group mode: Exclude','        Source: 0.0.0.0',`        Last reported by: ${g.reporter??''}`,'        Timeout:     216 Type: Dynamic'].join('\n')).join('\n');}
 if(/^sh(?:o(?:w)?)? igmp snooping membership$/.test(line)){const gs=(call(rt,'igmpSnoopingGroups',b,d)??[]) as Any[];return ['Instance: default-switch','',...gs.flatMap(g=>[`Vlan: ${n.vlans?.[String(g.vlan)]??g.vlan}`,'Learning-Domain: default',`Interface: ${g.ports.map((p:string)=>pn(p)).join(', ')}`,`    Group: ${g.group}`,'        Group mode: Exclude','        Source: 0.0.0.0','        Timeout: 239 Flags: <V2-hosts>'])].join('\n');}
 return undefined;}

// ------------------------------------------------------------------ MOP restore points (rescue configuration, file copy, load override)
type JRes={board:Board;session:Any;output:string};
export function junos45Mop(b:Board,d:Device,s:Any,line:string,setOf:(d:Device)=>string[],tree:(l:string[])=>string):JRes|undefined{const n=(d.net??{}) as Any;let m:RegExpMatchArray|null;
 const put=(patch:Any,output='',sess=s):JRes=>({board:{...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...(x.net??{}),...patch}}:x)},session:sess,output});
 if(s.mode!=='config'){
  if(line==='request system configuration rescue save')return put({junosRescue:setOf(d)});
  if(line==='request system configuration rescue delete')return put({junosRescue:undefined});
  if(/^sh(?:o(?:w)?)? system configuration rescue$/.test(line))return {board:b,session:s,output:n.junosRescue?`## Rescue configuration\n${tree(n.junosRescue)}`:'error: No rescue configuration is set.'};
  if((m=line.match(/^file copy \/config\/juniper\.conf(?:\.gz)? (\/var\/tmp\/[\w.\-]+)$/)))return put({junosFiles:{...(n.junosFiles??{}),[m[1]]:setOf(d)}});
  if((m=line.match(/^file list (\/var\/tmp\/?)$/)))return {board:b,session:s,output:[`${m[1].replace(/\/?$/,'/')}:`,...Object.keys(n.junosFiles??{}).map(f=>f.replace(/^\/var\/tmp\//,''))].join('\n')};
  return undefined;}
 if(line==='rollback rescue'){if(!n.junosRescue)return {board:b,session:s,output:'error: No rescue configuration is set.\nTip: run the pre-check first (operational mode): request system configuration rescue save — or use rollback 1 for the previous commit.\n\n[edit]'};return {board:b,session:{...s,candidate:[...n.junosRescue]},output:'load complete\n\n[edit]'};}
 if((m=line.match(/^load override (\/var\/tmp\/[\w.\-]+)$/))){const f=n.junosFiles?.[m[1]];if(!f)return {board:b,session:s,output:`error: Could not open configuration file: ${m[1]}\n\n[edit]`};return {board:b,session:{...s,candidate:[...f]},output:'load complete\n\n[edit]'};}
 return undefined;}
