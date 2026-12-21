import {fromIosLines,familyOf,vendorLabel} from '../cli/intents.ts';
import {useEffect,useRef,useState} from 'react';
import {ports,type Board,type Device,type PortProfile} from '../board.ts';
import {realPortName} from '../references.ts';
import {cliPortName,flavorOf} from '../cli/common.ts';
import {MerakiSdwan,isMerakiMx} from './MerakiSdwan.tsx';
import {ImpairControl} from './ImpairControl.tsx';
/** v37 N5: a host's ports by the name its OS / CLI prints (eno3, ens1f1), never the simulator slot id (Cu3, Fo2). */
function hostPortName(b:Board,d:Device,p:string):string{const n=realPortName(d,p);if(!(d.kind==='server'||d.kind==='workstation'))return n;try{return cliPortName(b,d,p)||n;}catch{return n;}} /* hosts: the CLI name is the single source (faceplate = CLI) */
import {portProfile} from '../switching.ts';
import {hasStpPriority,stpPrioritySet,stpShown,junosVstp} from '../net/stpSet.ts';
import type {NetRuntime} from '../net/types.ts';
import {ServicesForm} from './ServicesForm.tsx';
import {ServerServices,PppoeServerForm} from './ServerServices.tsx';
import {configurableByCli,providerOwned} from '../planner/guide.ts';
import {InterfacesTable} from './InterfacesTable.tsx';
import {TemplatesForm} from './TemplatesForm.tsx';
import {currentConfig} from '../manage.ts';
import {cableAt} from '../builderGuide.ts';
import {fhrpProtoOf,hasRadio} from '../net/topology.ts';
import type {Acl,AclRule,DhcpPool,IfaceCfg,NetConfig,StandbyGroup,StaticRoute} from '../net/types.ts';

const IPV4=/^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const okIp=(s:string)=>IPV4.test(s.trim());
const okMask=(s:string)=>{if(!okIp(s))return false;const b=s.split('.').map(Number).reduce((a,o)=>a*256+o,0)>>>0;const inv=(~b)>>>0;return (inv&(inv+1))===0;};
const cidr=(m:string)=>m.split('.').map(Number).reduce((a,o)=>a+o.toString(2).split('1').length-1,0);
export const isRouterLike=(d:Device)=>d.kind==='router'||d.kind==='firewall'||(d.kind==='switch'&&Boolean(d.net?.ipRouting));
/** End hosts (PC-style Desktop tab). The console server (Opengear CM8148) is a managed OOB appliance with its own CLI, not a host. */
export const isHost=(d:Device)=>(d.kind==='workstation'||d.kind==='server'||d.kind==='ap'||d.kind==='phone')&&d.modelKey!=='opengear-cm8148'&&d.modelKey!=='zpe-nodegrid-t48r'&&d.modelKey!=='cisco-sns-3615';

type Section={id:string;label:string;group:string};

/** Packet Tracer-style Config tab: GUI forms that write the same config the CLI does, with the equivalent commands echoed in this device's own syntax (src/cli/intents.ts). */
export function ConfigTab({board,device,onNet,onPatch,note,initialPort,onRunCli,rt}:{rt?:NetRuntime;board:Board;device:Device;onNet:(net:NetConfig,cmds:string[])=>void;onPatch:(delta:Partial<Device>,msg:string)=>void;note:(m:string)=>void;initialPort?:string;onRunCli?:(lines:string[])=>void}){
 const d=device,net=d.net??{},sw=d.kind==='switch',rl=isRouterLike(d)||d.kind==='switch',wifiCap=hasRadio(d);
 const [showAllPorts,setShowAllPorts]=useState(false);
 const sections:Section[]=[{id:'templates',label:'Quick setup (templates)',group:'Global'},{id:'global',label:'Settings',group:'Global'},...(wifiCap?[{id:'wifi',label:'Wi-Fi & Wireless',group:'Wireless'}]:[]),...(d.kind==='server'?[{id:'srv',label:'Server services (HTTP, DHCP, DNS, FTP…)',group:'Services'}]:[]),...(d.kind!=='patch'&&(d.kind as string)!=='power'&&d.kind!=='server'?[{id:'services',label:'Access, DNS, web, time & monitoring',group:'Services'}]:[]),...((d.kind==='router'||d.kind==='firewall')&&(Boolean(net.pppoeServer)||providerOwned(d)&&!configurableByCli(d))?[{id:'pppoe',label:'PPPoE server (provider)',group:'Services'}]:[]),
  ...(rl?[{id:'static',label:'Static',group:'Routing'},{id:'ospf',label:'OSPF',group:'Routing'},{id:'protocols',label:'BGP, EIGRP, IS-IS & VRF',group:'Routing'},{id:'dhcp',label:'DHCP pools',group:'Services'},{id:'acl',label:'Access lists',group:'Security'},{id:'nat',label:'NAT',group:'Security'}]:[]),
  ...(sw?[{id:'vlans',label:'VLAN database',group:'Switching'}]:[]),
  ...(isMerakiMx(d)?[{id:'sdwan',label:'SD-WAN & traffic shaping',group:'Security & SD-WAN'}]:[]),
  ...(ports(d).length>1?[{id:'interfaces',label:`All interfaces (${ports(d).length})`,group:'Interface'}]:[]),
  ...ports(d).filter(p=>{const mgTop=p==='Mgmt0'?(net as {mgmt?:{ip?:string;description?:string}}).mgmt:undefined;return showAllPorts||ports(d).length<=12||p===initialPort||Boolean(cableAt(board,{device:d.id,port:p}))||Boolean(net.ifaces?.[p]?.ip||net.ifaces?.[p]?.description||net.ifaces?.[p]?.sub)||Boolean(mgTop?.ip||mgTop?.description);}).map(p=>({id:'if:'+p,label:hostPortName(board,d,p).replace(/^TenGigabitEthernet/,'Te').replace(/^TwentyFiveGigE/,'Twe').replace(/^HundredGigE/,'Hu').replace(/^GigabitEthernet/,'Gi').replace(/^Ethernet/,'Eth'),group:'Interface'})),
  ...Object.keys(net.loopbacks??{}).map(k=>({id:'lo:'+k,label:`Loopback${k}`,group:'Interface'})),
  ...(sw?Object.keys(net.svis??{}).map(v=>({id:'svi:'+v,label:`Vlan${v}`,group:'Interface'})):[]),
 ];
 const [sec,setSec]=useState(initialPort?'if:'+initialPort:d.kind==='server'?'srv':wifiCap&&(d.kind==='ap'||d.modelKey==='archer-ax55')?'wifi':'global');
 const [log,setLog]=useState<string[]>([]);
 const logRef=useRef<HTMLPreElement>(null);
 useEffect(()=>{if(initialPort)setSec('if:'+initialPort);},[initialPort]);
 useEffect(()=>{if(logRef.current)logRef.current.scrollTop=logRef.current.scrollHeight;},[log]);
 const logCmds=(cmds:string[])=>setLog(l=>{const out=[...l];for(const c of cmds){if(!c.startsWith(' ')&&out.includes(c)&&/^(line |interface |router |ip dhcp pool )/.test(c)){out.push(c);continue;}if(out[out.length-1]!==c||/^no router ospf\b/.test(c))out.push(c);}return out.slice(-60);});
 const apply=(next:NetConfig,cmds:string[])=>{onNet(next,cmds);logCmds(cmds);};
 const cur=sections.some(s=>s.id===sec)?sec:'global';
 let group='';
 return <section className={`cfg-tab${cur==='srv'||cur==='pppoe'||cur==='sdwan'?' cfg-wide':''}`} aria-label="Device configuration">
  <nav className="cfg-nav" aria-label="Configuration sections">{sections.map(s=>{const h=s.group!==group?(group=s.group):'';return <div key={s.id}>{h&&<h5>{h}</h5>}<button aria-pressed={cur===s.id} onClick={()=>setSec(s.id)}>{s.label}</button></div>;})}{ports(d).length>12&&<button className="cfg-more" onClick={()=>setShowAllPorts(v=>!v)}>{showAllPorts?'Show used ports only':`Show all ${ports(d).length} ports`}</button>}</nav>
  <div className="cfg-pane">
   {cur==='global'&&<GlobalForm board={board} d={d} net={net} apply={apply} onPatch={onPatch} note={note} logCmds={logCmds}/>}
   {cur==='wifi'&&<WifiConfigForm d={d} net={net} apply={apply} note={note}/>}
   {cur==='templates'&&<TemplatesForm device={d} onRunCli={lines=>onRunCli?onRunCli(lines):note('Open the CLI to run these commands.')}/>}
   {cur==='interfaces'&&<InterfacesTable board={board} device={d} onOpen={p=>setSec('if:'+p)} onOpenSvi={v=>setSec('svi:'+v)} onOpenLoopback={k=>setSec('lo:'+k)} onRunCli={lines=>onRunCli?onRunCli(lines):note('Open the CLI to run these commands.')}/>}
   {cur==='services'&&<ServicesForm device={d} apply={apply} note={note}/>}
   {cur==='srv'&&<ServerServices board={board} device={d} rt={rt} apply={apply} note={note}/>}
   {cur==='sdwan'&&<MerakiSdwan board={board} device={d} rt={rt} apply={apply} note={note}/>}
   {cur==='pppoe'&&<PppoeServerForm net={net} apply={apply} note={note}/>}
   {cur==='static'&&<StaticForm net={net} apply={apply} note={note}/>}
   {cur==='ospf'&&<OspfForm d={d} net={net} apply={apply} note={note}/>}
   {cur==='protocols'&&<ProtocolsForm board={board} d={d} net={net} rt={rt}/>}
   {cur==='dhcp'&&<DhcpForm net={net} apply={apply} note={note}/>}
   {cur==='acl'&&<AclForm net={net} apply={apply} note={note}/>}
   {cur==='nat'&&<NatForm d={d} net={net} apply={apply} note={note}/>}
   {cur==='vlans'&&<VlanForm net={net} apply={apply} note={note} onAddSvi={v=>{apply({...net,svis:{...net.svis,[v]:{...(net.svis?.[v]??{})}}},[`interface vlan ${v}`]);setSec('svi:'+v);}}/>}
   {cur.startsWith('if:')&&<IfaceForm d={d} port={cur.slice(3)} apply={apply} onPatch={onPatch} note={note} logCmds={logCmds}/>}
   {cur.startsWith('if:')&&cur!=='if:Mgmt0'&&(d.kind==='router'||d.kind==='firewall')&&<ImpairControl d={d} port={cur.slice(3)} name={hostPortName(board,d,cur.slice(3))} apply={apply} note={note}/>}
   {cur.startsWith('lo:')&&<LoopbackForm d={d} lo={cur.slice(3)} apply={apply} note={note}/>}
   {cur.startsWith('svi:')&&<SviForm d={d} vlan={cur.slice(4)} apply={apply} note={note}/>}
  </div>
  <details className="cfg-log" open={log.length>0}><summary>Equivalent CLI commands ({vendorLabel(d)})</summary><pre ref={logRef} aria-label={`Equivalent ${vendorLabel(d)} commands`}>{log.length?(()=>{const t=fromIosLines(d,log);return t.lines.join('\n')+(t.untranslated.length?`\n\n# set in the form (no catalogued CLI equivalent for this platform): ${t.untranslated.length} line(s)`:'');})():'Changes you make here appear as the CLI commands that do the same thing.'}</pre></details>
 </section>;
}

function Field({label,value,onCommit,placeholder,validate,hint}:{label:string;value?:string;onCommit:(v:string)=>void;placeholder?:string;validate?:(v:string)=>string;hint?:string}){
 const [v,setV]=useState(value??''),[err,setErr]=useState('');
 useEffect(()=>{setV(value??'');setErr('');},[value]);
 const commit=()=>{if(v===(value??''))return;const e=v&&validate?validate(v):'';setErr(e);if(!e)onCommit(v.trim());};
 return <label className={`cfg-field${err?' bad':''}`}><span>{label}</span><input value={v} placeholder={placeholder} onChange={e=>setV(e.target.value)} onBlur={commit} onKeyDown={e=>{if(e.key==='Enter')commit();}} aria-invalid={Boolean(err)}/>{err?<small className="cfg-err">{err}</small>:hint?<small>{hint}</small>:null}</label>;
}
const vIp=(v:string)=>okIp(v)?'':'Use a dotted IPv4 address, e.g. 10.0.10.1';
const vMask=(v:string)=>okMask(v)?'':'Use a contiguous subnet mask, e.g. 255.255.255.0';

function GlobalForm({board,d,net,apply,onPatch,note,logCmds}:{board:Board;d:Device;net:NetConfig;apply:(n:NetConfig,c:string[])=>void;onPatch:(delta:Partial<Device>,msg:string)=>void;note:(m:string)=>void;logCmds:(c:string[])=>void}){
 return <div className="cfg-form">
  <h4>Global settings</h4>
  <Field label="Display name / hostname" value={d.name} onCommit={v=>{if(!v)return note('Hostname cannot be empty.');if(!/^[A-Za-z][A-Za-z0-9-]{0,39}$/.test(v)||v.endsWith('-'))return note('Hostnames start with a letter, end with a letter or digit, and use letters, digits, and hyphens (e.g. CORE-SW-01).');const nextNet=(net as {hostname?:string}).hostname?{...net,hostname:v} as NetConfig:undefined;onPatch({name:v,...(nextNet?{net:nextNet}:{})},`hostname ${v}`);logCmds([`hostname ${v}`]);}} hint="Same as the CLI hostname command (RFC 1123: letters, digits, hyphens)."/>
  {d.kind!=='patch'&&!isHost(d)&&<>
   <Field label="Domain name" value={net.domain} onCommit={v=>apply({...net,domain:v||undefined},[v?`ip domain-name ${v}`:'no ip domain-name'])}/>
   <Field label="Banner (MOTD)" value={net.banner} onCommit={v=>apply({...net,banner:v||undefined},[v?`banner motd #${v}#`:'no banner motd'])}/>
   {d.kind==='switch'&&<label className="cfg-check"><input type="checkbox" checked={Boolean(net.ipRouting)} onChange={e=>apply({...net,ipRouting:e.target.checked},[e.target.checked?'ip routing':'no ip routing'])}/> IP routing (Layer 3 switch)</label>}
   {/* B3: the value the switch elects with (a hidden one from an old save included), stored as its own typed line stores it (net/stpSet.ts);
       the log line is the IOS form, which the log translates to this switch's syntax */}
   {hasStpPriority(d)&&(()=>{const sh=stpShown(d,board),vstp=junosVstp(board)||undefined; /* a VSTP design (the Juniper dual-ISP) takes VSTP lines, as the drill does */return <Field label="Spanning-tree priority" value={sh.configured?String(sh.prio):''} placeholder="32768" hint={sh.scope} validate={v=>/^\d+$/.test(v)&&Number(v)%4096===0&&Number(v)<=61440?'':'Use a multiple of 4096 (0–61440)'} onCommit={v=>{const r=stpPrioritySet(d,v?Number(v):undefined,{vstp});if(r)apply(r.net,[v?`spanning-tree vlan 1-4094 priority ${v}`:'no spanning-tree vlan 1-4094 priority']);}}/>;})()}
   <div className="cfg-row"><button onClick={()=>apply({...net,saved:true,startup:currentConfig(d)},['copy running-config startup-config','Destination filename [startup-config]?','Building configuration...','[OK]'])}>Save (copy run start)</button><span className="fine">{net.saved?'Startup config saved.':'Running config not saved.'}</span></div>
  </>}
 </div>;
}

function StaticForm({net,apply,note}:{net:NetConfig;apply:(n:NetConfig,c:string[])=>void;note:(m:string)=>void}){
 const [r,setR]=useState({prefix:'',mask:'',nextHop:''});
 const routes=net.routes??[];
 const add=()=>{if(!okIp(r.prefix)||!okMask(r.mask)||!okIp(r.nextHop))return note('Enter network, mask and next hop as IPv4 addresses.');apply({...net,routes:[...routes.filter(x=>!(x.prefix===r.prefix&&x.mask===r.mask)),{...r}]},[`ip route ${r.prefix} ${r.mask} ${r.nextHop}`]);setR({prefix:'',mask:'',nextHop:''});};
 return <div className="cfg-form"><h4>Static routes</h4>
  <div className="cfg-grid3"><label><span>Network</span><input value={r.prefix} placeholder="0.0.0.0" onChange={e=>setR({...r,prefix:e.target.value})}/></label><label><span>Mask</span><input value={r.mask} placeholder="0.0.0.0" onChange={e=>setR({...r,mask:e.target.value})}/></label><label><span>Next hop</span><input value={r.nextHop} placeholder="10.0.0.1" onChange={e=>setR({...r,nextHop:e.target.value})}/></label></div>
  <button className="primary" onClick={add}>Add</button>
  <table className="cfg-table"><thead><tr><th>Network</th><th>Next hop</th><th/></tr></thead><tbody>{routes.map((x:StaticRoute)=><tr key={x.prefix+x.mask}><td>{x.prefix}/{cidr(x.mask)}</td><td>{x.nextHop}</td><td><button onClick={()=>apply({...net,routes:routes.filter(y=>y!==x)},[`no ip route ${x.prefix} ${x.mask} ${x.nextHop}`])}>Remove</button></td></tr>)}{!routes.length&&<tr><td colSpan={3} className="fine">No static routes.</td></tr>}</tbody></table>
 </div>;
}

function OspfForm({d,net,apply,note}:{d:Device;net:NetConfig;apply:(n:NetConfig,c:string[])=>void;note:(m:string)=>void}){
 const jRid=(net as {junosRouterId?:string}).junosRouterId;
 const o=net.ospf?{...net.ospf,...(net.ospf.routerId?{}:jRid?{routerId:jRid}:{})}:{pid:1,networks:[],...(jRid?{routerId:jRid}:{})};
 const [n,setN]=useState({net:'',wildcard:'0.0.0.255',area:'0'});
 const set=(next:typeof o,cmds:string[])=>apply({...net,ospf:next},[`router ospf ${next.pid}`,...cmds]);
 const oaOf=(raw:unknown,fallbackPid:number):{pid:number;area:number}|undefined=>typeof raw==='number'?{pid:fallbackPid,area:raw}:raw&&typeof raw==='object'&&'area' in raw?raw as {pid:number;area:number}:undefined;
 const emptyB={devices:[d],cables:[],racks:[]} as unknown as Board;
 const cliIfOf=(p:string)=>{const nm=hostPortName(emptyB,d,p);try{return cliPortName(emptyB,d,p)||nm.split(/\s*·\s*/)[0];}catch{return nm.split(/\s*·\s*/)[0];}};
 const ifModeRows=[
  ...ports(d).flatMap(p=>{const ic=net.ifaces?.[p] as IfaceCfg&{ospfPid?:number}|undefined;const oa=oaOf(ic?.ospfArea,ic?.ospfPid??o.pid);return oa?[{key:`p:${p}`,cliIf:cliIfOf(p),iface:realPortName(d,p),ip:ic?.ip??'—',area:oa.area,pid:oa.pid}]:[];}),
  ...Object.entries(net.loopbacks??{}).flatMap(([k,lb])=>{const oa=oaOf((lb as {ospfArea?:unknown}).ospfArea,o.pid);return oa?[{key:`l:${k}`,cliIf:`Loopback${k}`,iface:`Loopback${k}`,ip:lb.ip||'—',area:oa.area,pid:oa.pid}]:[];}),
  ...Object.entries(net.svis??{}).flatMap(([v,sv])=>{const oa=oaOf((sv as {ospfArea?:unknown}).ospfArea,o.pid);return oa?[{key:`s:${v}`,cliIf:`Vlan${v}`,iface:`Vlan${v}`,ip:sv.ip??'—',area:oa.area,pid:oa.pid}]:[];}),
  ...(net.vpn?.ipsec??[]).flatMap(t=>t.ospfArea!==undefined?[{key:`t:${t.name}`,cliIf:t.name,iface:t.name,ip:t.tunnelIp?.ip??'—',area:t.ospfArea,pid:o.pid}]:[]),
 ];
 const ifModeIps=new Set(ifModeRows.map(r=>r.ip).filter(ip=>ip!=='—'));
 const shownNets=o.networks.filter(x=>!(x.wildcard==='0.0.0.0'&&ifModeIps.has(x.net)));
 const removeIfOspf=(r:typeof ifModeRows[number])=>{
  const nextO:NonNullable<NetConfig['ospf']>&{ifAreas?:Record<string,number>}={...o,networks:r.ip!=='—'?o.networks.filter(x=>!(x.net===r.ip&&x.wildcard==='0.0.0.0')):o.networks};
  if(nextO.ifAreas){const ia={...nextO.ifAreas};delete ia[r.key.startsWith('p:')?r.key.slice(2):r.iface];nextO.ifAreas=ia;}
  if(r.key.startsWith('p:')){const pk=r.key.slice(2),ic={...(net.ifaces?.[pk]??{})} as IfaceCfg&{ospfPid?:number};delete ic.ospfArea;delete ic.ospfPid;apply({...net,ospf:nextO,ifaces:{...net.ifaces,[pk]:ic}},[`interface ${r.cliIf}`,` no ip ospf ${r.pid} area ${r.area}`]);}
  else if(r.key.startsWith('l:')){const lk=r.key.slice(2),lb={...(net.loopbacks?.[lk]??{ip:'',mask:''})} as {ip:string;mask:string;ospfArea?:unknown};delete lb.ospfArea;apply({...net,ospf:nextO,loopbacks:{...net.loopbacks,[lk]:lb}},[`interface Loopback${lk}`,` no ip ospf ${r.pid} area ${r.area}`]);}
  else if(r.key.startsWith('s:')){const vk=r.key.slice(2),sv={...(net.svis?.[vk]??{})} as Record<string,unknown>;delete sv.ospfArea;apply({...net,ospf:nextO,svis:{...net.svis,[vk]:sv as never}},[`interface Vlan${vk}`,` no ip ospf ${r.pid} area ${r.area}`]);}
  else if(r.key.startsWith('t:')&&net.vpn?.ipsec){const tn=r.key.slice(2),tk=tn.replace(/\D+/g,''),rawCr=(net as {iosCrypto?:{tunnels?:Record<string,Record<string,unknown>>}}).iosCrypto;const nextCr=rawCr?.tunnels?.[tk]?{...rawCr,tunnels:{...rawCr.tunnels,[tk]:(()=>{const c2={...rawCr.tunnels![tk]};delete c2.ospfArea;delete c2.ospfPid;return c2;})()}}:rawCr;apply({...net,ospf:nextO,vpn:{...net.vpn,ipsec:net.vpn.ipsec.map(t=>t.name===tn?{...t,ospfArea:undefined}:t)},...(nextCr?{iosCrypto:nextCr}:{})},[`interface ${tn}`,` no ip ospf ${r.pid} area ${r.area}`]);}
 };
 return <div className="cfg-form"><h4>OSPF</h4>
  <div className="cfg-grid3"><Field label="Process ID" value={String(o.pid)} validate={v=>/^\d+$/.test(v)&&+v>0&&+v<65536?'':'1–65535'} onCommit={v=>{
   const newPid=Number(v);if(newPid===o.pid)return;
   const nextIfs=net.ifaces?Object.fromEntries(Object.entries(net.ifaces).map(([p,c])=>{const oa=oaOf(c.ospfArea,o.pid);return oa?[p,{...c,ospfArea:{pid:newPid,area:oa.area},ospfPid:undefined} as IfaceCfg]:[p,c];})):undefined;
   const nextLos=net.loopbacks?Object.fromEntries(Object.entries(net.loopbacks).map(([k,l])=>{const oa=oaOf((l as {ospfArea?:unknown}).ospfArea,o.pid);return oa?[k,{...l,ospfArea:{pid:newPid,area:oa.area}}]:[k,l];})):undefined;
   const nextSvis=net.svis?Object.fromEntries(Object.entries(net.svis).map(([vk,s])=>{const oa=oaOf((s as {ospfArea?:unknown}).ospfArea,o.pid);return oa?[vk,{...s,ospfArea:{pid:newPid,area:oa.area}}]:[vk,s];})):undefined;
   const rawCr=(net as {iosCrypto?:{tunnels?:Record<string,Record<string,unknown>>}}).iosCrypto;
   const nextCr=rawCr?.tunnels?{...rawCr,tunnels:Object.fromEntries(Object.entries(rawCr.tunnels).map(([k,t])=>t.ospfArea!==undefined?[k,{...t,ospfPid:newPid}]:[k,t]))}:rawCr;
   const rebuildCmds=[`no router ospf ${o.pid}`,`router ospf ${v}`,...(o.routerId?[` router-id ${o.routerId}`]:[]),...shownNets.map(x=>` network ${x.net} ${x.wildcard} area ${x.area}`),...ifModeRows.flatMap(r=>[`interface ${r.cliIf}`,` ip ospf ${v} area ${r.area}`])];
   apply({...net,ospf:{...o,pid:newPid},...(nextIfs?{ifaces:nextIfs}:{}),...(nextLos?{loopbacks:nextLos}:{}),...(nextSvis?{svis:nextSvis}:{}),...(nextCr?{iosCrypto:nextCr}:{})} as NetConfig,rebuildCmds);
  }}/><Field label="Router ID" value={o.routerId} validate={vIp} onCommit={v=>{
   const isJ=familyOf(d).startsWith('junos'),nextRid=v||undefined;
   const prevGRid=net.ospf?.routerId??jRid;
   const expBgp=isJ?((net as {junosBgpRid?:string}).junosBgpRid??(net.bgp?.routerId&&net.bgp.routerId!==prevGRid?net.bgp.routerId:undefined)):undefined;
   const nextBgp=isJ&&net.bgp&&!expBgp?{...net.bgp,routerId:nextRid}:net.bgp;
   const rawLdp=(net as {ldp?:{routerId?:string}}).ldp,nextLdp=isJ&&rawLdp&&(!rawLdp.routerId||rawLdp.routerId===prevGRid)?{...rawLdp,routerId:nextRid}:rawLdp;
   const rawO3=(net as {ospfv3?:{routerId?:string}}).ospfv3,nextO3=isJ&&rawO3&&(!rawO3.routerId||rawO3.routerId===prevGRid)?{...rawO3,routerId:nextRid}:rawO3;
   const nextOspf=!net.ospf&&!nextRid?undefined:{...o,routerId:nextRid};
   apply({...net,...(isJ?{junosRouterId:nextRid,...(expBgp?{junosBgpRid:expBgp}:{})}:{}),...(nextBgp?{bgp:nextBgp}:{}),...(nextLdp?{ldp:nextLdp}:{}),...(nextO3?{ospfv3:nextO3}:{}),ospf:nextOspf} as NetConfig,[`router ospf ${o.pid}`,nextRid?` router-id ${nextRid}`:' no router-id']);
  }}/></div>
  <div className="cfg-grid3"><label><span>Network</span><input value={n.net} placeholder="10.0.0.0" onChange={e=>setN({...n,net:e.target.value})}/></label><label><span>Wildcard</span><input value={n.wildcard} onChange={e=>setN({...n,wildcard:e.target.value})}/></label><label><span>Area</span><input value={n.area} onChange={e=>setN({...n,area:e.target.value})}/></label></div>
  <button className="primary" onClick={()=>{if(!okIp(n.net)||!okIp(n.wildcard)||!/^\d+$/.test(n.area))return note('Enter network, wildcard (e.g. 0.0.0.255) and a numeric area.');set({...o,networks:[...o.networks,{net:n.net,wildcard:n.wildcard,area:Number(n.area)}]},[` network ${n.net} ${n.wildcard} area ${n.area}`]);setN({...n,net:''});}}>Add network</button>
  <table className="cfg-table"><thead><tr><th>Network</th><th>Wildcard</th><th>Area</th><th/></tr></thead><tbody>{shownNets.map((x,i)=><tr key={i}><td>{x.net}</td><td>{x.wildcard}</td><td>{x.area}</td><td><button onClick={()=>set({...o,networks:o.networks.filter(y=>y!==x)},[` no network ${x.net} ${x.wildcard} area ${x.area}`])}>Remove</button></td></tr>)}{!shownNets.length&&!ifModeRows.length&&<tr><td colSpan={4} className="fine">OSPF is not running on any interface.</td></tr>}</tbody></table>
  {ifModeRows.length>0&&<><h5>Interface-mode OSPF ({ifModeRows.length})</h5>
   <table className="cfg-table"><thead><tr><th>Interface</th><th>IP</th><th>Process</th><th>Area</th><th/></tr></thead><tbody>{ifModeRows.map(r=><tr key={r.key}><td>{r.iface}</td><td>{r.ip}</td><td>{r.pid}</td><td>Area {r.area}</td><td><button onClick={()=>removeIfOspf(r)}>Remove</button></td></tr>)}</tbody></table></>}
  {(net.ospf||ifModeRows.length>0)&&<button className="danger-btn" onClick={()=>{
   const nextIfs=Object.fromEntries(Object.entries(net.ifaces??{}).map(([p,c])=>{const copy={...c} as IfaceCfg&{ospfPid?:number};delete copy.ospfArea;delete copy.ospfPid;return [p,copy];}));
   const nextLos=net.loopbacks?Object.fromEntries(Object.entries(net.loopbacks).map(([k,l])=>{const copy={...l} as typeof l&{ospfArea?:unknown};delete copy.ospfArea;return [k,copy];})):undefined;
   const nextSvis=net.svis?Object.fromEntries(Object.entries(net.svis).map(([v,s])=>{const copy={...s} as typeof s&{ospfArea?:unknown};delete copy.ospfArea;return [v,copy];})):undefined;
   const nextVpn=net.vpn?.ipsec?{...net.vpn,ipsec:net.vpn.ipsec.map(t=>{const copy={...t};delete copy.ospfArea;return copy;})}:net.vpn;
   const rawCr=(net as {iosCrypto?:{tunnels?:Record<string,Record<string,unknown>>}}).iosCrypto;
   const nextCr=rawCr?.tunnels?{...rawCr,tunnels:Object.fromEntries(Object.entries(rawCr.tunnels).map(([k,t])=>{const copy={...t};delete copy.ospfArea;delete copy.ospfPid;return [k,copy];}))}:rawCr;
   const keepJRid=familyOf(d).startsWith('junos')?(jRid??o.routerId):undefined;
   apply({...net,...(keepJRid?{junosRouterId:keepJRid}:{}),ospf:undefined,ifaces:nextIfs,...(nextLos?{loopbacks:nextLos}:{}),...(nextSvis?{svis:nextSvis}:{}),...(nextVpn?{vpn:nextVpn}:{}),...(nextCr?{iosCrypto:nextCr}:{})} as NetConfig,[`no router ospf ${o.pid}`]);
  }}>Remove OSPF process</button>}
 </div>;
}

function ProtocolsForm({board,d,net,rt}:{board:Board;d:Device;net:NetConfig;rt?:NetRuntime}){
 const nx=net as NetConfig&{isis?:{tag?:string;net?:string;isType?:string};eos?:{nveId?:string;evpn?:{peers?:string[]};vxlan?:{src?:string;vlanVni?:Record<string,number>}}};
 const bgpPeers=(rt as {bgpNeighbors?:(b:Board,id:string)=>{peer:string;remoteAs:number;state:string}[]}|undefined)?.bgpNeighbors?.(board,d.id)??[];
 const ospfAdj=rt?.ospfNeighbors?.(board,d.id)??[];
 const isisAdj=(rt as {isisNeighbors?:(b:Board,id:string)=>{systemId:string;iface:string;level:string;state:string}[]}|undefined)?.isisNeighbors?.(board,d.id)??[];
 const fhrpRows=[
  ...ports(d).flatMap(p=>{const ic=net.ifaces?.[p];return [
   ...Object.entries(ic?.standby??{}).map(([g,s])=>({iface:realPortName(d,p),proto:fhrpProtoOf(d,s).toUpperCase(),group:g,vip:s.ip??'—',prio:s.priority??100,preempt:Boolean(s.preempt)})),
   ...Object.entries(ic?.glbp??{}).map(([g,s])=>({iface:realPortName(d,p),proto:'GLBP',group:g,vip:s.ip??'—',prio:s.priority??100,preempt:Boolean(s.preempt)})),
  ];}),
  ...Object.entries(net.svis??{}).flatMap(([v,sv])=>{
   const svGlbp=(sv as {glbp?:Record<string,StandbyGroup>}).glbp??{};
   return [
    ...Object.entries(sv.standby??{}).map(([g,s])=>({iface:`Vlan${v}`,proto:fhrpProtoOf(d,s).toUpperCase(),group:g,vip:s.ip??'—',prio:s.priority??100,preempt:Boolean(s.preempt)})),
    ...Object.entries(svGlbp).map(([g,s])=>({iface:`Vlan${v}`,proto:'GLBP',group:g,vip:s.ip??'—',prio:s.priority??100,preempt:Boolean(s.preempt)})),
   ];
  }),
 ];
 const vrfs=Object.entries(net.vrfs??{});
 const eigrpList=net.eigrp??[];
 const vx=nx.eos?.vxlan;
 const hasVx=Boolean(vx&&(vx.src||Object.keys(vx.vlanVni??{}).length>0));
 const anyActive=Boolean(net.bgp||eigrpList.length||nx.isis||net.rip||vrfs.length||fhrpRows.length||net.ospfv3||hasVx||ospfAdj.length);
 return <div className="cfg-form"><h4>Dynamic Routing, VRFs &amp; First-Hop Redundancy</h4>
  <p className="fine">Live summary of control-plane protocols configured in the CLI on {d.name}.</p>
  {!anyActive&&<p className="fine">No BGP, EIGRP, IS-IS, RIP, VRF, FHRP, or VXLAN EVPN processes configured yet on {d.name}. Configure them in the CLI to see live neighbor and VRF state here.</p>}
  {ospfAdj.length>0&&<><h5>OSPF Adjacencies ({ospfAdj.length})</h5>
   <table className="cfg-table"><thead><tr><th>Neighbor RID</th><th>Address</th><th>Interface</th><th>State</th></tr></thead><tbody>{ospfAdj.map((a,i)=><tr key={i}><td>{a.routerId}</td><td>{a.neighbor}</td><td>{a.iface}</td><td>{a.state}</td></tr>)}</tbody></table></>}
  {net.bgp&&<><h5>BGP AS {net.bgp.asn}{net.bgp.routerId?` · Router-ID ${net.bgp.routerId}`:''}</h5>
   <table className="cfg-table"><thead><tr><th>Peer IP</th><th>Remote AS</th><th>State</th></tr></thead><tbody>{(net.bgp.neighbors??[]).map(nb=>{const lv=bgpPeers.find(p=>p.peer===nb.ip);return <tr key={nb.ip}><td>{nb.ip}</td><td>{nb.remoteAs}</td><td>{lv?.state??'Configured'}</td></tr>;})}</tbody></table>
   {(net.bgp.networks??[]).length>0&&<p className="fine">Originated networks: {net.bgp.networks.map(x=>`${x.prefix}/${cidr(x.mask)}`).join(', ')}</p>}
   {(nx.eos?.evpn?.peers??[]).length>0&&<p className="fine">L2VPN EVPN peers: {nx.eos!.evpn!.peers!.join(', ')}</p>}</>}
  {eigrpList.map(eg=><div key={`${eg.family}-${eg.asn}`}><h5>EIGRP AS {eg.asn} ({eg.family.toUpperCase()}{eg.variance&&eg.variance>1?` · variance ${eg.variance}`:''})</h5>
   <p className="fine">Networks: {(eg.networks??[]).map(x=>x.wildcard?`${x.net} ${x.wildcard}`:x.net).join(', ')||'interface-enabled'}</p></div>)}
  {nx.isis&&<><h5>IS-IS {nx.isis.tag??'1'}{nx.isis.isType?` (${nx.isis.isType})`:''}</h5>
   <p className="fine">ISO NET: <code>{nx.isis.net??'not set'}</code>{isisAdj.length?` · ${isisAdj.length} active adjacency`:''}</p></>}
  {net.rip&&<><h5>RIP v{net.rip.version??2}</h5><p className="fine">Networks: {net.rip.networks.join(', ')||'none'}</p></>}
  {vrfs.length>0&&<><h5>VRFs ({vrfs.length})</h5>
   <table className="cfg-table"><thead><tr><th>VRF</th><th>RD</th><th>Import / Export RT</th><th>Interfaces</th></tr></thead><tbody>{vrfs.map(([vn,vc])=>{
    const members=[
     ...ports(d).filter(p=>net.ifaces?.[p]?.vrf===vn).map(p=>realPortName(d,p)),
     ...Object.entries(net.svis??{}).filter(([,sv])=>(sv as {vrf?:string}).vrf===vn).map(([v])=>`Vlan${v}`),
     ...Object.entries(net.loopbacks??{}).filter(([,lb])=>(lb as {vrf?:string}).vrf===vn).map(([k])=>`Loopback${k}`),
    ];
    return <tr key={vn}><td><strong>{vn}</strong></td><td>{vc.rd??'—'}</td><td>{[...(vc.rtImport??[]),...(vc.rtExport??[])].filter((x,i,a)=>a.indexOf(x)===i).join(', ')||'—'}</td><td>{members.join(', ')||'—'}</td></tr>;
   })}</tbody></table></>}
  {fhrpRows.length>0&&<><h5>First-Hop Redundancy — HSRP / VRRP / GLBP ({fhrpRows.length})</h5>
   <table className="cfg-table"><thead><tr><th>Interface</th><th>Protocol</th><th>Group</th><th>Virtual IP</th><th>Priority</th></tr></thead><tbody>{fhrpRows.map((r,i)=><tr key={i}><td>{r.iface}</td><td>{r.proto}</td><td>{r.group}</td><td>{r.vip}</td><td>{r.prio}{r.preempt?' · preempt':''}</td></tr>)}</tbody></table></>}
  {hasVx&&<><h5>VXLAN VTEP ({flavorOf(d)==='eos'?'Vxlan1':`nve${nx.eos?.nveId??'1'}`})</h5><p className="fine">Source: {vx!.src??'Loopback0'}{Object.keys(vx!.vlanVni??{}).length?` · VNIs: ${Object.entries(vx!.vlanVni!).map(([vl,vni])=>`VLAN ${vl}→${vni}`).join(', ')}`:''}</p></>}
  {net.ospfv3&&<><h5>OSPFv3 Process {net.ospfv3.pid}</h5><p className="fine">Router-ID: {net.ospfv3.routerId??'auto'} · IPv6 unicast-routing: {net.ipv6Routing?'enabled':'off'}</p></>}
 </div>;
}

function LoopbackForm({d,lo,apply,note}:{d:Device;lo:string;apply:(n:NetConfig,c:string[])=>void;note:(m:string)=>void}){
 const net=d.net??{},lb=net.loopbacks?.[lo]??{ip:'',mask:'255.255.255.255'};
 const set=(next:typeof lb,cmds:string[])=>apply({...net,loopbacks:{...net.loopbacks,[lo]:next}},[`interface Loopback${lo}`,...cmds.map(x=>' '+x)]);
 return <div className="cfg-form"><h4>Interface Loopback{lo}</h4>
  <label className="cfg-check"><input type="checkbox" checked={!lb.shutdown} onChange={e=>set({...lb,shutdown:!e.target.checked},[e.target.checked?'no shutdown':'shutdown'])}/> Status: {lb.shutdown?'Off (shutdown)':'Up'}</label>
  <Field label="Description" value={lb.description} onCommit={v=>set({...lb,description:v||undefined},[v?`description ${v}`:'no description'])}/>
  <div className="cfg-grid3">
   <Field label="IPv4 address" value={lb.ip} validate={vIp} onCommit={v=>{const nextLb={...lb,ip:v,mask:lb.mask||'255.255.255.255'};const nextO=net.ospf&&lb.ip&&lb.ip!==v?{...net.ospf,networks:net.ospf.networks.filter(x=>!(x.net===lb.ip&&x.wildcard==='0.0.0.0'))}:net.ospf;apply({...net,loopbacks:{...net.loopbacks,[lo]:nextLb},...(nextO?{ospf:nextO}:{})},[`interface Loopback${lo}`,v?` ip address ${v} ${lb.mask||'255.255.255.255'}`:' no ip address']);}}/>
   <Field label="Subnet mask" value={lb.mask} validate={vMask} onCommit={v=>{if(!lb.ip)return note('Set the IP address first.');set({...lb,mask:v},[`ip address ${lb.ip} ${v}`]);}}/>
  </div>
  <button className="danger-btn" onClick={()=>{const next={...net.loopbacks};delete next[lo];const nextOspf=net.ospf?(()=>{const ox={...net.ospf,networks:lb.ip?net.ospf.networks.filter(x=>!(x.net===lb.ip&&x.wildcard==='0.0.0.0')):net.ospf.networks} as NonNullable<NetConfig['ospf']>&{ifAreas?:Record<string,number>};if(ox.ifAreas){const ia={...ox.ifAreas};delete ia[`Loopback${lo}`];ox.ifAreas=ia;}return ox;})():undefined;apply({...net,loopbacks:next,...(nextOspf?{ospf:nextOspf}:{})},[`no interface Loopback${lo}`]);}}>Remove Loopback{lo}</button>
 </div>;
}

function DhcpForm({net,apply,note}:{net:NetConfig;apply:(n:NetConfig,c:string[])=>void;note:(m:string)=>void}){
 const pools=net.dhcpPools??[];const [p,setP]=useState<DhcpPool>({name:'',network:'',mask:'255.255.255.0',gateway:'',dns:''});
 const add=()=>{if(!/^[\w-]{1,32}$/.test(p.name)||!okIp(p.network)||!okMask(p.mask)||(p.gateway&&!okIp(p.gateway))||(p.dns&&!okIp(p.dns)))return note('Give the pool a name, a network and mask, and optional gateway/DNS IPs.');
  apply({...net,dhcpPools:[...pools.filter(x=>x.name!==p.name),{...p,gateway:p.gateway||undefined,dns:p.dns||undefined}]},[`ip dhcp pool ${p.name}`,` network ${p.network} ${p.mask}`,...(p.gateway?[` default-router ${p.gateway}`]:[]),...(p.dns?[` dns-server ${p.dns}`]:[])]);setP({name:'',network:'',mask:'255.255.255.0',gateway:'',dns:''});};
 return <div className="cfg-form"><h4>DHCP server pools</h4>
  <div className="cfg-grid3"><label><span>Pool name</span><input value={p.name} onChange={e=>setP({...p,name:e.target.value})}/></label><label><span>Network</span><input value={p.network} placeholder="10.0.10.0" onChange={e=>setP({...p,network:e.target.value})}/></label><label><span>Mask</span><input value={p.mask} onChange={e=>setP({...p,mask:e.target.value})}/></label><label><span>Default gateway</span><input value={p.gateway} onChange={e=>setP({...p,gateway:e.target.value})}/></label><label><span>DNS server</span><input value={p.dns} onChange={e=>setP({...p,dns:e.target.value})}/></label></div>
  <button className="primary" onClick={add}>Add pool</button>
  <table className="cfg-table"><thead><tr><th>Pool</th><th>Network</th><th>Gateway</th><th/></tr></thead><tbody>{pools.map(x=><tr key={x.name}><td>{x.name}</td><td>{x.network}/{cidr(x.mask)}</td><td>{x.gateway??'—'}</td><td><button onClick={()=>apply({...net,dhcpPools:pools.filter(y=>y!==x)},[`no ip dhcp pool ${x.name}`])}>Remove</button></td></tr>)}{!pools.length&&<tr><td colSpan={4} className="fine">No pools.</td></tr>}</tbody></table>
 </div>;
}

function VlanForm({net,apply,note,onAddSvi}:{net:NetConfig;apply:(n:NetConfig,c:string[])=>void;note:(m:string)=>void;onAddSvi:(v:string)=>void}){
 const vlans=net.vlans??{};const [id,setId]=useState(''),[name,setName]=useState('');
 return <div className="cfg-form"><h4>VLAN database</h4>
  <div className="cfg-grid3"><label><span>VLAN number</span><input value={id} placeholder="20" onChange={e=>setId(e.target.value)}/></label><label><span>VLAN name</span><input value={name} placeholder="USERS" onChange={e=>setName(e.target.value)}/></label></div>
  <button className="primary" onClick={()=>{const n=Number(id);if(!Number.isInteger(n)||n<2||n>4094||(n>=1002&&n<=1005))return note('VLAN must be 2–1001 or 1006–4094.');const nm=name.trim()||`VLAN${String(n).padStart(4,'0')}`;apply({...net,vlans:{...vlans,[n]:nm}},[`vlan ${n}`,` name ${nm}`]);setId('');setName('');}}>Add</button>
  <table className="cfg-table"><thead><tr><th>VLAN</th><th>Name</th><th/></tr></thead><tbody><tr><td>1</td><td>default</td><td/></tr>{Object.entries(vlans).map(([k,v])=><tr key={k}><td>{k}</td><td>{v}</td><td><button onClick={()=>onAddSvi(k)}>SVI</button> <button onClick={()=>{const n={...vlans};delete n[k];apply({...net,vlans:n},[`no vlan ${k}`]);}}>Remove</button></td></tr>)}</tbody></table>
 </div>;
}

function IfaceForm({d,port,apply,onPatch,note,logCmds}:{d:Device;port:string;apply:(n:NetConfig,c:string[])=>void;onPatch:(delta:Partial<Device>,msg:string)=>void;note:(m:string)=>void;logCmds:(c:string[])=>void}){
 const net=d.net??{},usesMgmtStore=port==='Mgmt0'&&['ios-sw','ios-rt','nxos','eos','iosxr','aoscx','junos-sw','junos-rt','junos-fw','panos'].includes(familyOf(d));
 const mgCfg=port==='Mgmt0'?(net as {mgmt?:{ip?:string;mask?:string;description?:string;shutdown?:boolean;vrf?:string;gateway?:string}}).mgmt:undefined,iseH=d.modelKey==='cisco-sns-3615'&&port==='Cu2'?net.host:undefined;
 const rawIc:IfaceCfg=net.ifaces?.[port]??{},ic:IfaceCfg={...rawIc,...(!rawIc.ip&&mgCfg?.ip?{ip:mgCfg.ip,mask:mgCfg.mask}:!rawIc.ip&&iseH?.ip?{ip:iseH.ip,mask:iseH.mask??'255.255.255.0'}:{}),...(!rawIc.description&&mgCfg?.description?{description:mgCfg.description}:{})};
 const emptyB={devices:[d],cables:[],racks:[]} as unknown as Board,name=hostPortName(emptyB,d,port),cliIf=(()=>{try{return cliPortName(emptyB,d,port)||name.split(/\s*·\s*/)[0];}catch{return name.split(/\s*·\s*/)[0];}})(),sw=d.kind==='switch',routed=!sw||Boolean(ic.routed)||port==='Mgmt0',prof=sw&&port!=='Mgmt0'?portProfile(d,port):undefined;
 const buildMgmt=(nic:IfaceCfg,shut?:boolean)=>{
  const m2:Record<string,unknown>={...(mgCfg??{})};
  if(nic.ip){m2.ip=nic.ip;m2.mask=nic.mask??'255.255.255.0';if(familyOf(d)==='eos'&&m2.vrf===undefined)m2.vrf='default';}else{delete m2.ip;delete m2.mask;}
  if(nic.description)m2.description=nic.description;else delete m2.description;
  if(shut!==undefined){if(shut)m2.shutdown=true;else delete m2.shutdown;}
  return Object.keys(m2).length?m2:undefined;
 };
 const syncExtra=(nic:IfaceCfg):Partial<NetConfig>&{mgmt?:Record<string,unknown>;panosMgmt?:Record<string,string>}=>{
  const extra:Partial<NetConfig>&{mgmt?:Record<string,unknown>;panosMgmt?:Record<string,string>}={};
  if(usesMgmtStore||(port==='Mgmt0'&&familyOf(d)==='sonic'))extra.mgmt=buildMgmt(nic);
  if(port==='Mgmt0'&&familyOf(d)==='panos'){const pm={...((net as {panosMgmt?:Record<string,string>}).panosMgmt??{})};if(nic.ip){pm['ip-address']=nic.ip;pm['netmask']=nic.mask??'255.255.255.0';}else{delete pm['ip-address'];delete pm['netmask'];}extra.panosMgmt=Object.keys(pm).length?pm:undefined;}
  if(d.modelKey==='cisco-sns-3615'&&port==='Cu2'){extra.host=nic.ip?{...(net.host??{mode:'static'}),mode:'static',ip:nic.ip,mask:nic.mask??'255.255.255.0'}:(()=>{const h2={...(net.host??{mode:'static'})};delete h2.ip;delete h2.mask;return h2;})();}
  return extra;
 };
 const writeIfaces=(nic:IfaceCfg)=>{if(usesMgmtStore){if(!net.ifaces?.Mgmt0)return net.ifaces;const copy={...net.ifaces};delete copy.Mgmt0;return copy;}return {...net.ifaces,[port]:nic};};
 const setIf=(nic:IfaceCfg,cmds:string[])=>apply({...net,...syncExtra(nic),ifaces:writeIfaces(nic)} as NetConfig,[`interface ${cliIf}`,...cmds.map(c=>' '+c)]);
 const setProf=(p:PortProfile,cmds:string[])=>{onPatch({portProfiles:{...d.portProfiles,[port]:p}},`${name}: ${fromIosLines(d,[`interface ${cliIf}`,...cmds.map(c=>' '+c)]).lines.map(l=>l.trim()).filter(l=>l&&!/^(interface |exit$|end$|next$|config |edit |configure( terminal)?$|enable$|commit( and-quit)?$|nv config apply$)/.test(l)).join('; ')||(familyOf(d).startsWith('ios')?cmds.join('; '):'port profile updated')}`);logCmds([`interface ${cliIf}`,...cmds.map(c=>' '+c)]);};
 const down=d.disabled.includes(port)||Boolean(mgCfg?.shutdown),isMg=port==='Mgmt0',panMg=isMg&&familyOf(d)==='panos';
 return <div className="cfg-form"><h4>{name}</h4>
  {!panMg&&<label className="cfg-check"><input type="checkbox" checked={!down} onChange={()=>{
   const nextDis=down?d.disabled.filter(x=>x!==port):[...d.disabled,port];
   const nextMgPatch=usesMgmtStore?{net:{...net,mgmt:buildMgmt(ic,!down)} as NetConfig}:{};
   onPatch({disabled:usesMgmtStore?d.disabled.filter(x=>x!=='Mgmt0'):nextDis,...nextMgPatch},`${name}: ${down?'no shutdown':'shutdown'}`);
   logCmds([`interface ${cliIf}`,down?' no shutdown':' shutdown']);
  }}/> Port status: {down?'Off (shutdown)':'On'}</label>}
  {!isMg&&<div className="cfg-grid3">
   <label><span>Bandwidth</span><select value={ic.speed??'auto'} onChange={e=>setIf({...ic,speed:e.target.value as IfaceCfg['speed']},[e.target.value==='auto'?'speed auto':`speed ${e.target.value}`])}>{speedsFor(name).map(s=><option key={s} value={s}>{s==='auto'?'Auto':Number(s)>=1000?`${Number(s)/1000} Gb/s`:`${s} Mb/s`}</option>)}</select></label>
   <label><span>Duplex</span><select value={ic.duplex??'auto'} onChange={e=>setIf({...ic,duplex:e.target.value as IfaceCfg['duplex']},[`duplex ${e.target.value}`])}><option value="auto">Auto</option><option value="full">Full</option><option value="half">Half</option></select></label>
  </div>}
  {!panMg&&<Field label="Description" value={ic.description} onCommit={v=>setIf({...ic,description:v||undefined},[v?`description ${v}`:'no description'])}/>}
  {sw&&!isMg&&<label className="cfg-check"><input type="checkbox" checked={Boolean(ic.routed)} onChange={e=>{
   if(e.target.checked){setIf({...ic,routed:true},['no switchport']);return;}
   const nextIc={...ic,routed:false,ip:undefined,mask:undefined} as IfaceCfg&{ospfPid?:number};delete nextIc.ospfArea;delete nextIc.ospfPid;
   const nextO=net.ospf?(()=>{const ox={...net.ospf,networks:ic.ip?net.ospf.networks.filter(x=>!(x.net===ic.ip&&x.wildcard==='0.0.0.0')):net.ospf.networks} as NonNullable<NetConfig['ospf']>&{ifAreas?:Record<string,number>};if(ox.ifAreas){const ia={...ox.ifAreas};delete ia[port];ox.ifAreas=ia;}return ox;})():undefined;
   apply({...net,...(nextO?{ospf:nextO}:{}),ifaces:writeIfaces(nextIc)},[`interface ${cliIf}`,' switchport']);
  }}/> Routed port (no switchport)</label>}
  {sw&&!isMg&&!ic.routed&&prof&&<>
   <div className="cfg-grid3">
    <label><span>Mode</span><select value={prof.mode} onChange={e=>setProf(e.target.value==='access'?{mode:'access',vlan:prof.mode==='access'?prof.vlan:1}:{mode:'trunk',allowed:prof.mode==='trunk'?prof.allowed:[d.vlan]},[`switchport mode ${e.target.value}`])}><option value="access">Access</option><option value="trunk">Trunk</option></select></label>
    {prof.mode==='access'&&prof.vlan!==1&&!(net.vlans??{})[prof.vlan]&&<p className="svc-hint svc-warn cfg-span">VLAN {prof.vlan} isn't in the VLAN database yet — IOS creates it automatically, but give it a name. <button onClick={()=>apply({...net,vlans:{...net.vlans,[prof.vlan]:`VLAN${String(prof.vlan).padStart(4,'0')}`}},[`vlan ${prof.vlan}`])}>Create VLAN {prof.vlan}</button></p>}
    {prof.mode==='access'?<Field label="Access VLAN" value={String(prof.vlan)} validate={v=>/^\d+$/.test(v)&&+v>=1&&+v<=4094?'':'1–4094'} onCommit={v=>setProf({mode:'access',vlan:Number(v)},[`switchport access vlan ${v}`])}/>
    :<Field label="Allowed VLANs" value={prof.allowed.join(',')} validate={v=>/^\d+(,\d+)*$/.test(v.replace(/\s/g,''))?'':'Comma-separated VLAN IDs'} onCommit={v=>setProf({mode:'trunk',allowed:[...new Set(v.replace(/\s/g,'').split(',').map(Number))].sort((a,b)=>a-b)},[`switchport trunk allowed vlan ${v.replace(/\s/g,'')}`])}/>}
    {prof.mode==='trunk'&&<Field label="Native VLAN" value={String(ic.nativeVlan??1)} validate={v=>/^\d+$/.test(v)&&+v>=1&&+v<=4094?'':'1–4094'} onCommit={v=>setIf({...ic,nativeVlan:Number(v)},[`switchport trunk native vlan ${v}`])}/>}
   </div>
   <label className="cfg-check"><input type="checkbox" checked={Boolean(ic.portfast)} onChange={e=>setIf({...ic,portfast:e.target.checked},[e.target.checked?'spanning-tree portfast':'no spanning-tree portfast'])}/> PortFast (edge port)</label>
  </>}
  {routed&&!isHost(d)&&d.kind!=='patch'&&<div className="cfg-grid3">
   <Field label="IPv4 address" value={ic.ip} validate={vIp} onCommit={v=>{const nextIc={...ic,ip:v||undefined,mask:v?(ic.mask??'255.255.255.0'):undefined};const nextO=net.ospf&&ic.ip&&ic.ip!==(v||undefined)?{...net.ospf,networks:net.ospf.networks.filter(x=>!(x.net===ic.ip&&x.wildcard==='0.0.0.0'))}:net.ospf;apply({...net,...syncExtra(nextIc),ifaces:writeIfaces(nextIc),...(nextO?{ospf:nextO}:{})} as NetConfig,[`interface ${cliIf}`,v?` ip address ${v} ${ic.mask??'255.255.255.0'}`:' no ip address']);}}/>
   <Field label="Subnet mask" value={ic.mask} validate={vMask} onCommit={v=>{if(!ic.ip)return note('Set the IP address first.');setIf({...ic,mask:v},[`ip address ${ic.ip} ${v}`]);}}/>
   {!isMg&&(isRouterLike(d)||d.kind==='switch')&&<Field label="OSPF cost" value={ic.ospfCost!==undefined?String(ic.ospfCost):''} validate={v=>/^\d+$/.test(v)&&+v>0&&+v<65536?'':'1–65535'} onCommit={v=>setIf({...ic,ospfCost:v?Number(v):undefined},[v?`ip ospf cost ${v}`:'no ip ospf cost'])}/>}
   {!isMg&&(isRouterLike(d)||d.kind==='switch')&&(()=>{const rawOa=ic.ospfArea as number|{pid:number;area:number}|undefined;const curArea=typeof rawOa==='number'?rawOa:rawOa?.area;const curPid=typeof rawOa==='object'&&rawOa?rawOa.pid:net.ospf?.pid??1;const jRid2=(net as {junosRouterId?:string}).junosRouterId;return <Field label="OSPF area (if-mode)" value={curArea!==undefined?String(curArea):''} placeholder="e.g. 0" validate={v=>/^\d+$/.test(v)?'':'Numeric area ID (e.g. 0)'} onCommit={v=>{const baseO=net.ospf??(v?{pid:curPid,networks:[],...(jRid2?{routerId:jRid2}:{})}:undefined);const nextO=baseO?(()=>{const pruned=ic.ip?baseO.networks.filter(x=>!(x.net===ic.ip&&x.wildcard==='0.0.0.0')):baseO.networks;const ox={...baseO,networks:pruned} as NonNullable<NetConfig['ospf']>&{ifAreas?:Record<string,number>};if(ox.ifAreas){const ia={...ox.ifAreas};if(v)ia[port]=Number(v);else delete ia[port];ox.ifAreas=ia;}return ox;})():undefined;const nextIc={...ic} as IfaceCfg&{ospfPid?:number};if(v){nextIc.ospfArea={pid:curPid,area:Number(v)};delete nextIc.ospfPid;}else{delete nextIc.ospfArea;delete nextIc.ospfPid;}apply({...net,...(nextO?{ospf:nextO}:{}),ifaces:writeIfaces(nextIc)},[`interface ${cliIf}`,v?` ip ospf ${curPid} area ${v}`:` no ip ospf ${curPid} area ${curArea??0}`]);}}/>;})()}
  </div>}
  {(ic.vrf||(ic.ipv6?.addresses??[]).length>0)&&<p className="fine">{ic.vrf?`VRF: ${ic.vrf}`:''}{ic.vrf&&(ic.ipv6?.addresses??[]).length?' · ':''}{(ic.ipv6?.addresses??[]).length?`IPv6: ${ic.ipv6!.addresses!.map(a=>`${a.addr}/${a.len}`).join(', ')}`:''}</p>}
  {sw&&!isMg&&!ic.routed&&<div className="cfg-grid3">
   <label><span>EtherChannel</span><select value={ic.channelGroup?String(ic.channelGroup.id):''} onChange={e=>{const v=e.target.value;setIf({...ic,channelGroup:v?{id:Number(v),mode:ic.channelGroup?.mode??'active'}:undefined},[v?`channel-group ${v} mode ${ic.channelGroup?.mode??'active'}`:'no channel-group']);}}><option value="">None</option>{[1,2,3,4,5,6,7,8].map(n=><option key={n} value={n}>Port-channel {n}</option>)}</select></label>
   {ic.channelGroup&&<label><span>Mode</span><select value={ic.channelGroup.mode} onChange={e=>setIf({...ic,channelGroup:{...ic.channelGroup!,mode:e.target.value as NonNullable<IfaceCfg['channelGroup']>['mode']}},[`channel-group ${ic.channelGroup!.id} mode ${e.target.value}`])}>{['active','passive','on','desirable','auto'].map(m=><option key={m} value={m}>{m==='active'||m==='passive'?`LACP ${m}`:m==='on'?'Static (on)':`PAgP ${m}`}</option>)}</select></label>}
  </div>}
  {sw&&!isMg&&!ic.routed&&prof?.mode==='access'&&<div className="cfg-grid3">
   <label className="cfg-check"><input type="checkbox" checked={Boolean(ic.portSecurity)} onChange={e=>setIf({...ic,portSecurity:e.target.checked?{max:1,violation:'shutdown',sticky:true}:undefined},e.target.checked?['switchport port-security','switchport port-security maximum 1','switchport port-security mac-address sticky']:['no switchport port-security'])}/> Port security</label>
   {ic.portSecurity&&<><Field label="Max MACs" value={String(ic.portSecurity.max)} validate={v=>/^\d+$/.test(v)&&+v>=1&&+v<=132?'':'1–132'} onCommit={v=>setIf({...ic,portSecurity:{...ic.portSecurity!,max:Number(v)}},[`switchport port-security maximum ${v}`])}/>
   <label><span>Violation</span><select value={ic.portSecurity.violation} onChange={e=>setIf({...ic,portSecurity:{...ic.portSecurity!,violation:e.target.value as 'shutdown'|'restrict'|'protect'}},[`switchport port-security violation ${e.target.value}`])}><option value="shutdown">Shutdown (err-disable)</option><option value="restrict">Restrict (drop + log)</option><option value="protect">Protect (drop)</option></select></label></>}
  </div>}
  {!isMg&&routed&&!isHost(d)&&d.kind!=='patch'&&<div className="cfg-grid3">
   <label><span>ACL in</span><select value={ic.aclIn??''} onChange={e=>setIf({...ic,aclIn:e.target.value||undefined},[e.target.value?`ip access-group ${e.target.value} in`:`no ip access-group ${ic.aclIn} in`])}><option value="">None</option>{Object.keys(net.acls??{}).map(a=><option key={a} value={a}>{a}</option>)}</select></label>
   <label><span>ACL out</span><select value={ic.aclOut??''} onChange={e=>setIf({...ic,aclOut:e.target.value||undefined},[e.target.value?`ip access-group ${e.target.value} out`:`no ip access-group ${ic.aclOut} out`])}><option value="">None</option>{Object.keys(net.acls??{}).map(a=><option key={a} value={a}>{a}</option>)}</select></label>
   {(d.kind==='router'||d.kind==='firewall')&&<label><span>NAT side</span><select value={ic.nat??''} onChange={e=>setIf({...ic,nat:(e.target.value||undefined) as IfaceCfg['nat']},[e.target.value?`ip nat ${e.target.value}`:`no ip nat ${ic.nat}`])}><option value="">—</option><option value="inside">inside</option><option value="outside">outside</option></select></label>}
  </div>}
  {d.kind==='router'&&!isMg&&<SubIfs d={d} port={port} ic={ic} setIf={setIf} note={note}/>}
 </div>;
}

function SubIfs({d,port,ic,setIf,note}:{d:Device;port:string;ic:IfaceCfg;setIf:(n:IfaceCfg,c:string[])=>void;note:(m:string)=>void}){
 const [s,setS]=useState({vlan:'',ip:'',mask:'255.255.255.0'});const subs=ic.sub??{},emptyB={devices:[d],cables:[],racks:[]} as unknown as Board,name=hostPortName(emptyB,d,port),cliIf=(()=>{try{return cliPortName(emptyB,d,port)||name.split(/\s*·\s*/)[0];}catch{return name.split(/\s*·\s*/)[0];}})();
 return <details className="cfg-sub" open><summary>Subinterfaces (router-on-a-stick) · {Object.keys(subs).length}</summary>
  <p className="svc-hint">One logical interface per VLAN on a trunk link: each gets the VLAN tag (dot1Q) and the default-gateway IP for that VLAN.</p>
  <div className="cfg-grid3"><label><span>VLAN ID</span><input aria-label="Subinterface VLAN ID" placeholder="10" value={s.vlan} onChange={e=>setS({...s,vlan:e.target.value})}/></label><label><span>Gateway IP</span><input aria-label="Subinterface IP" placeholder="10.0.10.1" value={s.ip} onChange={e=>setS({...s,ip:e.target.value})}/></label><label><span>Mask</span><input aria-label="Subinterface mask" value={s.mask} onChange={e=>setS({...s,mask:e.target.value})}/></label></div>
  <button onClick={()=>{const v=Number(s.vlan);if(!Number.isInteger(v)||v<1||v>4094||!okIp(s.ip)||!okMask(s.mask))return note('Enter a VLAN, IP and mask.');setIf({...ic,sub:{...subs,[v]:{vlan:v,ip:s.ip,mask:s.mask}}},[`exit`,`interface ${cliIf}.${v}`,` encapsulation dot1Q ${v}`,` ip address ${s.ip} ${s.mask}`]);note(`Added ${cliIf}.${v} (VLAN ${v}, ${s.ip}). Make sure the switch port facing this router is a trunk that allows VLAN ${v}.`);setS({vlan:'',ip:'',mask:'255.255.255.0'});}}>Add subinterface</button>
  <table className="cfg-table"><tbody>{Object.entries(subs).map(([k,x])=><tr key={k}><td>{cliIf}.{k}</td><td>dot1Q {x.vlan}</td><td>{x.ip}/{cidr(x.mask)}</td><td><button onClick={()=>{const n={...subs};delete n[k];setIf({...ic,sub:n},[`exit`,`no interface ${cliIf}.${k}`]);}}>Remove</button></td></tr>)}</tbody></table>
 </details>;
}

function SviForm({d,vlan,apply,note}:{d:Device;vlan:string;apply:(n:NetConfig,c:string[])=>void;note:(m:string)=>void}){
 const net=d.net??{},s=net.svis?.[vlan]??{};const set=(v:typeof s,c:string[])=>apply({...net,svis:{...net.svis,[vlan]:v}},[`interface vlan ${vlan}`,...c.map(x=>' '+x)]);
 return <div className="cfg-form"><h4>Interface Vlan{vlan}</h4>
  <label className="cfg-check"><input type="checkbox" checked={!s.shutdown} onChange={e=>set({...s,shutdown:!e.target.checked},[e.target.checked?'no shutdown':'shutdown'])}/> Port status: {s.shutdown?'Off':'On'}</label>
  <div className="cfg-grid3"><Field label="IPv4 address" value={s.ip} validate={vIp} onCommit={v=>{const nextSv={...s,ip:v||undefined,mask:v?(s.mask??'255.255.255.0'):undefined};const nextO=net.ospf&&s.ip&&s.ip!==(v||undefined)?{...net.ospf,networks:net.ospf.networks.filter(x=>!(x.net===s.ip&&x.wildcard==='0.0.0.0'))}:net.ospf;apply({...net,svis:{...net.svis,[vlan]:nextSv},...(nextO?{ospf:nextO}:{})},[`interface vlan ${vlan}`,v?` ip address ${v} ${s.mask??'255.255.255.0'}`:' no ip address']);}}/><Field label="Subnet mask" value={s.mask} validate={vMask} onCommit={v=>{if(!s.ip)return note('Set the IP address first.');set({...s,mask:v},[`ip address ${s.ip} ${v}`]);}}/></div>
  {!net.ipRouting&&<p className="fine">Without <b>ip routing</b> this SVI is for management only; enable IP routing in Settings to route between VLANs.</p>}
  <button className="danger-btn" onClick={()=>{const n={...net.svis};delete n[vlan];const nextO=net.ospf&&s.ip?{...net.ospf,networks:net.ospf.networks.filter(x=>!(x.net===s.ip&&x.wildcard==='0.0.0.0'))}:net.ospf;apply({...net,svis:n,...(nextO?{ospf:nextO}:{})},[`no interface vlan ${vlan}`]);}}>Remove SVI</button>
 </div>;
}
function AclForm({net,apply,note}:{net:NetConfig;apply:(n:NetConfig,c:string[])=>void;note:(m:string)=>void}){
 const acls=net.acls??{};const [name,setName]=useState('101'),[r,setR]=useState({action:'permit',proto:'ip',src:'any',dst:'any',dport:''});
 const ext=!/^([1-9]|[1-9]\d)$/.test(name);
 const add=()=>{if(!/^[\w-]{1,30}$/.test(name))return note('ACL name or number (1–99 standard, 100–199 extended).');const cur:Acl=acls[name]??{type:ext?'extended':'standard',rules:[]};const seq=(cur.rules.at(-1)?.seq??0)+10;
  const rule:AclRule={seq,action:r.action as AclRule['action'],src:r.src.trim()||'any',...(ext?{proto:r.proto as AclRule['proto'],dst:r.dst.trim()||'any',...(r.dport&&(r.proto==='tcp'||r.proto==='udp')?{dport:Number(r.dport)}:{})}:{})};
  const line=ext?`${rule.action} ${rule.proto} ${rule.src} ${rule.dst}${rule.dport?` eq ${rule.dport}`:''}`:`${rule.action} ${rule.src}`;
  apply({...net,acls:{...acls,[name]:{...cur,rules:[...cur.rules,rule]}}},/^\d+$/.test(name)?[`access-list ${name} ${line}`]:[`ip access-list ${cur.type} ${name}`,` ${seq} ${line}`]);};
 return <div className="cfg-form"><h4>Access control lists</h4>
  <p className="fine">Rules are checked top-down; an implicit <b>deny any</b> ends every list. Apply a list on an interface (ACL in/out). Addresses: <code>any</code>, <code>host 10.0.0.5</code> or <code>10.0.10.0 0.0.0.255</code>.</p>
  <div className="cfg-grid3"><label><span>List</span><input value={name} onChange={e=>setName(e.target.value)}/></label><label><span>Action</span><select value={r.action} onChange={e=>setR({...r,action:e.target.value})}><option>permit</option><option>deny</option></select></label>{ext&&<label><span>Protocol</span><select value={r.proto} onChange={e=>setR({...r,proto:e.target.value})}>{['ip','icmp','tcp','udp'].map(x=><option key={x}>{x}</option>)}</select></label>}</div>
  <div className="cfg-grid3"><label><span>Source</span><input value={r.src} onChange={e=>setR({...r,src:e.target.value})}/></label>{ext&&<label><span>Destination</span><input value={r.dst} onChange={e=>setR({...r,dst:e.target.value})}/></label>}{ext&&(r.proto==='tcp'||r.proto==='udp')&&<label><span>Port (eq)</span><input value={r.dport} onChange={e=>setR({...r,dport:e.target.value})} placeholder="443"/></label>}</div>
  <button className="primary" onClick={add}>Add rule</button>
  {Object.entries(acls).map(([n,a])=><table key={n} className="cfg-table"><thead><tr><th colSpan={2}>{a.type} {n}</th><th><button onClick={()=>{const x={...acls};delete x[n];apply({...net,acls:x},[/^\d+$/.test(n)?`no access-list ${n}`:`no ip access-list ${a.type} ${n}`]);}}>Remove list</button></th></tr></thead><tbody>{a.rules.map(x=><tr key={x.seq}><td>{x.seq}</td><td>{x.action} {x.proto??''} {x.src}{x.dst?` ${x.dst}`:''}{x.dport?` eq ${x.dport}`:''}</td><td/></tr>)}<tr><td/><td className="fine">deny any (implicit)</td><td/></tr></tbody></table>)}
 </div>;
}

function NatForm({d,net,apply,note}:{d:Device;net:NetConfig;apply:(n:NetConfig,c:string[])=>void;note:(m:string)=>void}){
 const ov=net.nat?.overload;const [acl,setAcl]=useState(ov?.acl??'1'),[iface,setIface]=useState(ov?.iface??ports(d)[ports(d).length-1]??''),[st,setSt]=useState({inside:'',outside:''});
 return <div className="cfg-form"><h4>NAT</h4>
  <p className="fine">Mark interfaces <b>inside</b>/<b>outside</b> on each interface page, then translate inside addresses permitted by an ACL to the outside interface (PAT/overload).</p>
  <div className="cfg-grid3"><label><span>Inside ACL</span><input value={acl} onChange={e=>setAcl(e.target.value)}/></label><label><span>Outside interface</span><select value={iface} onChange={e=>setIface(e.target.value)}>{ports(d).map(p=><option key={p} value={p}>{realPortName(d,p)}</option>)}</select></label></div>
  <div className="cfg-row"><button className="primary" onClick={()=>{if(!net.acls?.[acl])note(`ACL ${acl} does not exist yet — create it under Access lists (e.g. permit 10.0.0.0 0.255.255.255).`);apply({...net,nat:{...net.nat,overload:{acl,iface}}},[`ip nat inside source list ${acl} interface ${realPortName(d,iface)} overload`]);}}>Enable PAT</button>{ov&&<button onClick={()=>apply({...net,nat:{...net.nat,overload:undefined}},[`no ip nat inside source list ${ov.acl} interface ${realPortName(d,ov.iface)} overload`])}>Disable</button>}</div>
  <h4>Static NAT</h4>
  <div className="cfg-grid3"><label><span>Inside local</span><input value={st.inside} onChange={e=>setSt({...st,inside:e.target.value})}/></label><label><span>Inside global</span><input value={st.outside} onChange={e=>setSt({...st,outside:e.target.value})}/></label></div>
  <button onClick={()=>{if(!okIp(st.inside)||!okIp(st.outside))return note('Enter both addresses.');apply({...net,nat:{...net.nat,static:[...(net.nat?.static??[]),{...st}]}},[`ip nat inside source static ${st.inside} ${st.outside}`]);setSt({inside:'',outside:''});}}>Add static mapping</button>
  <table className="cfg-table"><tbody>{(net.nat?.static??[]).map((x,i)=><tr key={i}><td>{x.inside} → {x.outside}</td><td><button onClick={()=>apply({...net,nat:{...net.nat,static:net.nat!.static!.filter((_,k)=>k!==i)}},[`no ip nat inside source static ${x.inside} ${x.outside}`])}>Remove</button></td></tr>)}</tbody></table>
 </div>;
}
function WifiConfigForm({d,net,apply,note}:{d:Device;net:NetConfig;apply:(n:NetConfig,c:string[])=>void;note:(m:string)=>void}){
 const list=net.ssids??[];
 const [name,setName]=useState(''),[sec,setSec]=useState<'open'|'wpa2'|'wpa3'|'wpa2-enterprise'|'wpa3-enterprise'>('wpa3'),[psk,setPsk]=useState(''),[radIp,setRadIp]=useState(''),[radKey,setRadKey]=useState(''),[vlan,setVlan]=useState('1');
 const isHomeRouter=d.modelKey==='archer-ax55'||d.kind==='router'||d.kind==='firewall';
 const wpsOn=net.radio?.wps??(d.modelKey==='archer-ax55');
 const ent=sec==='wpa2-enterprise'||sec==='wpa3-enterprise';
 const add=()=>{
  const clean=name.trim();
  if(!clean)return note('Enter an SSID name (e.g. HOME or GUEST).');
  if(!ent&&sec!=='open'&&psk.trim().length<8)return note('WPA2/WPA3 passphrase must be at least 8 characters.');
  if(ent&&(!okIp(radIp)||!radKey.trim()))return note('Enter a valid RADIUS/ISE server IPv4 address and shared secret.');
  const vid=Math.max(1,Math.min(4094,Math.round(Number(vlan)||1)));
  const entry={name:clean,vlan:vid,security:sec,...(!ent&&sec!=='open'?{psk:psk.trim()}:{}),...(ent?{radiusServer:radIp.trim(),radiusSecret:radKey.trim()}:{})};
  const next=[...list.filter(x=>x.name!==clean),entry];
  apply({...net,ssids:next},[`# Wireless SSID "${clean}" (${sec.toUpperCase()}, VLAN ${vid})`]);
  setName('');setPsk('');
 };
 const toggleWps=(on:boolean)=>{
  apply({...net,radio:{...(net.radio??{}),wps:on}},[on?'# WPS enabled':'# WPS disabled (recommended)']);
  note(on?`${d.name}: WPS enabled.`:`${d.name}: WPS disabled (recommended security best practice).`);
 };
 return <div className="cfg-form">
  <h4>Wi-Fi &amp; Wireless SSIDs</h4>
  <p className="fine">Broadcast wireless networks from {d.name}. Laptops and phones can join these SSIDs from Desktop → Wi-Fi.</p>
  <div className="cfg-grid3">
   <label><span>SSID name</span><input value={name} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();add();}}} placeholder="HOME"/></label>
   <label><span>Security</span><select value={sec} onChange={e=>setSec(e.target.value as typeof sec)}><option value="wpa3">WPA3-Personal</option><option value="wpa2">WPA2-Personal</option><option value="wpa3-enterprise">WPA3-Enterprise (802.1X)</option><option value="wpa2-enterprise">WPA2-Enterprise (802.1X)</option><option value="open">Open (no password)</option></select></label>
   <label><span>VLAN</span><input type="number" min={1} max={4094} value={vlan} onChange={e=>setVlan(e.target.value)}/></label>
  </div>
  {!ent&&sec!=='open'&&<label className="cfg-field"><span>Passphrase (8+ chars)</span><input type="text" value={psk} onChange={e=>setPsk(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();add();}}} placeholder="Home-WiFi-2026!"/></label>}
  {ent&&<div className="cfg-grid2"><label><span>RADIUS / ISE server IP</span><input type="text" value={radIp} onChange={e=>setRadIp(e.target.value)} placeholder="10.10.10.5"/></label><label><span>RADIUS shared secret</span><input type="text" value={radKey} onChange={e=>setRadKey(e.target.value)} placeholder="WifiRadius!99"/></label></div>}
  <div className="cfg-row"><button type="button" className="primary" onClick={add}>Add / Update SSID</button></div>
  {list.length>0?<table className="cfg-table"><thead><tr><th>SSID</th><th>Security</th><th>VLAN</th><th/></tr></thead><tbody>
   {list.map(s=><tr key={s.name}><td><strong>{s.name}</strong>{s.psk?<small> · {s.psk}</small>:null}</td><td>{s.security==='open'?'Open':s.security.toUpperCase()}</td><td>{s.vlan}</td><td><button type="button" onClick={()=>apply({...net,ssids:list.filter(x=>x.name!==s.name)},[`# Removed SSID "${s.name}"`])}>Remove</button></td></tr>)}
  </tbody></table>:<p className="fine">No wireless networks broadcasting yet — add one above.</p>}
  {isHomeRouter&&<>
   <h4>Wireless Security (WPS)</h4>
   <label className="cfg-check"><input type="checkbox" checked={wpsOn} onChange={e=>toggleWps(e.target.checked)}/>Enable WPS (Wi-Fi Protected Setup)</label>
   <p className="fine">{wpsOn?'WPS is currently ON — uncheck to disable WPS (recommended: WPS PINs are vulnerable to brute-force attacks).':'WPS is disabled (recommended).'}</p>
  </>}
 </div>;
}

export {okIp,okMask,cidr};

/** Speeds a port can actually run at, from its interface class. */
function speedsFor(name:string):string[]{const n=name.toLowerCase();const max=/^hundred|^hu/.test(n)?100000:/^fortygig|^fo/.test(n)?40000:/^twentyfive|^twe/.test(n)?25000:/^tengig|^te/.test(n)?10000:/^gigabit|^gi/.test(n)?1000:/^fastethernet|^fa/.test(n)?100:/^ethernet|^eth|^et-/.test(n)?100000:1000;
 return ['auto',...['10','100','1000','10000','25000','40000','100000','200000','400000'].filter(v=>+v<=max&&(max<=1000?true:+v>=1000))];}
