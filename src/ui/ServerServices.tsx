import {useState,type ReactNode} from 'react';
import type {Board,Device} from '../board.ts';
import type {NetConfig,NetRuntime,DhcpPool} from '../net/types.ts';
import {deviceOnline} from '../hardware.ts';
import {hostAddressOf} from '../net/engine.ts';
import {okIp,okMask} from './ConfigTab.tsx';
import {useReceived,clearReceived} from './syslogStore.ts';
import {vendorDepot} from '../cli/firmware.ts';

/** v34: Packet Tracer-style server Services tab — one list of services (with what is listening) and a simple form for
    each: HTTP/HTTPS, DHCP pools, DNS records, TFTP, FTP (users + files), SYSLOG (received messages), NTP, AAA, EMAIL.
    Only what the engine really serves is offered. */
type Svc=NonNullable<NetConfig['services']>;
type Key='http'|'dhcp'|'dhcp6'|'dns'|'tftp'|'ftp'|'syslog'|'ntp'|'aaa'|'email';
const LIST:[Key,string][]=[['http','HTTP / HTTPS'],['dhcp','DHCP'],['dhcp6','DHCPv6'],['dns','DNS'],['tftp','TFTP'],['ftp','FTP'],['syslog','SYSLOG'],['ntp','NTP'],['aaa','AAA'],['email','EMAIL']];
const okName=(s:string)=>/^[A-Za-z0-9][\w.-]{0,62}$/.test(s);
type SetSvc=(s:Svc,what:string)=>void;
type Tg=(k:Key,checked:boolean,set:(v:boolean)=>void,label?:string)=>ReactNode;

/** Which services listen (and on which ports) — mirrors the engine's own `listening()` rules. */
export function serverListening(d:Device):{key:Key;ports:string}[]{
 const s=d.net?.services??{},out:{key:Key;ports:string}[]=[];
 if(s.http?s.http.enabled:true)out.push({key:'http',ports:`TCP 80${(s.http?s.http.enabled&&s.http.https:true)?' · 443':''}`});
 if((d.net?.dhcpPools??[]).length&&(s as {dhcp?:{enabled?:boolean}}).dhcp?.enabled!==false)out.push({key:'dhcp',ports:'UDP 67'}); // engine: pools serve unless services.dhcp.enabled === false
 if((d.net?.ipv6DhcpPools??[]).length&&(s as {dhcpv6?:{enabled?:boolean}}).dhcpv6?.enabled!==false)out.push({key:'dhcp6',ports:'UDP 547'}); // engine: pools serve unless services.dhcpv6.enabled === false
 if(s.dns?.enabled)out.push({key:'dns',ports:'UDP 53'});
 if(s.tftp?.enabled)out.push({key:'tftp',ports:'UDP 69'});
 if(s.ftp?.enabled)out.push({key:'ftp',ports:'TCP 21'});
 if(s.syslog?.server)out.push({key:'syslog',ports:'UDP 514'});
 if(s.ntp?.master)out.push({key:'ntp',ports:'UDP 123'});
 if(s.aaa?.enabled)out.push({key:'aaa',ports:[s.aaa.radius?'UDP 1812/1813':'',s.aaa.tacacs?'TCP 49':''].filter(Boolean).join(' · ')||'—'});
 if(s.email&&(s.email.smtp||s.email.pop3))out.push({key:'email',ports:[s.email.smtp?'TCP 25':'',s.email.pop3?'TCP 110':''].filter(Boolean).join(' · ')});
 return out;
}

export function ServerServices({board,device,rt,apply,note}:{board:Board;device:Device;rt?:NetRuntime;apply:(n:NetConfig,cmds:string[])=>void;note:(m:string)=>void}){
 const net=device.net??{},svc:Svc=net.services??{},[cur,setCur]=useState<Key>('http');
 const setSvc:SetSvc=(s,what)=>apply({...net,services:s},[what]);
 const listen=serverListening(device),on=(k:Key)=>listen.find(x=>x.key===k);
 const addr=hostAddressOf(device),isePortIp=device.modelKey==='cisco-sns-3615'?Object.values(net.ifaces??{}).find(c=>c?.ip)?.ip:undefined,effIp=addr.ip??isePortIp,up=deviceOnline(device)&&Boolean(effIp);
 const tg:Tg=(k,checked,set,label)=><span className="srv-toggle-row"><label className="srv-toggle"><input type="checkbox" role="switch" aria-label={`${label??LIST.find(x=>x[0]===k)![1]} service`} aria-checked={checked} checked={checked} onChange={e=>set(e.target.checked)}/>{label??(checked?'On':'Off')}</label><span className={`srv-listen${on(k)&&up?' on':''}`} aria-live="polite">{on(k)?(up?`listening · ${on(k)!.ports}`:'on, but the server has no address / is powered off'):'not listening'}</span></span>;
 return <section className="srv-services" aria-label="Server services">
  <nav className="srv-list" aria-label="Services">{LIST.map(([k,l])=><button key={k} type="button" aria-pressed={cur===k} onClick={()=>setCur(k)}><span>{l}</span><i className={on(k)?(up?'dot on':'dot warn'):'dot'} aria-label={on(k)?'on':'off'}/></button>)}</nav>
  <div className="srv-pane">
   {!up&&<p className="svc-hint svc-warn">{deviceOnline(device)?`${device.name} has no IP address yet — set one ${device.modelKey==='cisco-sns-3615'?'under Interface › GigabitEthernet0 (or in the ADE-OS CLI)':'on the Desktop › IP Configuration'} first; services only answer on an address.`:`${device.name} is powered off.`}</p>}
   {cur==='http'&&<HttpPane svc={svc} setSvc={setSvc} tg={tg}/>}
   {cur==='dhcp'&&<DhcpPane net={net} apply={apply} note={note} up={Boolean(on('dhcp'))} tg={tg} svc={svc}/>}
   {cur==='dhcp6'&&<Dhcp6Pane net={net} apply={apply} note={note} tg={tg} svc={svc}/>}
   {cur==='dns'&&<DnsPane svc={svc} setSvc={setSvc} note={note} tg={tg}/>}
   {cur==='tftp'&&<><h4>TFTP</h4><p className="svc-hint">Trivial FTP (UDP 69): no login — used to copy IOS images and configs (<code>copy running-config tftp:</code>). Files are shared with FTP.</p>
    {tg('tftp',Boolean(svc.tftp?.enabled),v=>setSvc({...svc,tftp:{enabled:v}},v?'TFTP on':'TFTP off'))}<FileList net={net} apply={apply}/></>}
   {cur==='ftp'&&<FtpPane net={net} svc={svc} apply={apply} setSvc={setSvc} note={note} tg={tg}/>}
   {cur==='syslog'&&<SyslogPane board={board} device={device} rt={rt} svc={svc} setSvc={setSvc} tg={tg} ip={effIp}/>}
   {cur==='ntp'&&<><h4>NTP</h4><p className="svc-hint">Serve time to the network (stratum 3). Clients set <code>ntp server {effIp??'<this server>'}</code>; logs and certificates need synced clocks.</p>
    {tg('ntp',Boolean(svc.ntp?.master),v=>setSvc({...svc,ntp:{...svc.ntp,master:v,stratum:3}},v?'NTP server on':'NTP server off'))}</>}
   {cur==='aaa'&&<AaaPane svc={svc} setSvc={setSvc} note={note} tg={tg}/>}
   {cur==='email'&&<EmailPane svc={svc} setSvc={setSvc} note={note} tg={tg}/>}
  </div>
 </section>;
}

function HttpPane({svc,setSvc,tg}:{svc:Svc;setSvc:SetSvc;tg:Tg}){
 const h=svc.http??{enabled:true,https:true};
 return <><h4>HTTP / HTTPS</h4><p className="svc-hint">The web server answers browsers on TCP 80 (HTTP) and 443 (HTTPS, TLS). A server runs it by default, like Packet Tracer.</p>
  {tg('http',h.enabled,v=>setSvc({...svc,http:{...h,enabled:v}},v?'HTTP on':'HTTP off'),'HTTP')}
  <label className="srv-toggle"><input type="checkbox" role="switch" aria-checked={Boolean(h.https)} checked={Boolean(h.https)} disabled={!h.enabled} onChange={e=>setSvc({...svc,http:{...h,https:e.target.checked}},e.target.checked?'HTTPS on':'HTTPS off')}/>HTTPS</label>
  <label className="cfg-field"><span>Page title</span><input defaultValue={h.title??''} placeholder="Welcome" onBlur={e=>setSvc({...svc,http:{...h,title:e.target.value.trim()||undefined}},'web page title')}/></label></>;
}
function DhcpPane({net,apply,note,up,tg,svc}:{net:NetConfig;apply:(n:NetConfig,c:string[])=>void;note:(m:string)=>void;up:boolean;tg:Tg;svc:Svc}){
 const en=(svc as {dhcp?:{enabled?:boolean}}).dhcp?.enabled!==false;
 const pools=net.dhcpPools??[];const [p,setP]=useState<DhcpPool>({name:'',network:'',mask:'255.255.255.0',gateway:'',dns:''});
 const bad=p.name&&!/^[\w-]{1,32}$/.test(p.name)?'name: letters, digits, - or _':p.network&&!okIp(p.network)?'network is not an IPv4 address':!okMask(p.mask)?'mask is not valid':p.gateway&&!okIp(p.gateway)?'gateway is not an IPv4 address':p.dns&&!okIp(p.dns)?'DNS is not an IPv4 address':'';
 return <><h4>DHCP</h4><p className="svc-hint">Pools hand out addresses. A server answers clients on its own subnet, or relayed ones (<code>ip helper-address</code> on the router) whose gateway address falls in a pool. {up||!en?'':'Add a pool to start the service.'}</p>
  {tg('dhcp',en,v=>apply({...net,services:{...svc,dhcp:{enabled:v}} as NetConfig['services']},[v?'DHCP service on':'DHCP service off']))}
  <div className="cfg-grid3"><label><span>Pool name</span><input value={p.name} onChange={e=>setP({...p,name:e.target.value})} placeholder="LAN20"/></label><label><span>Network</span><input value={p.network} onChange={e=>setP({...p,network:e.target.value})} placeholder="10.0.20.0"/></label><label><span>Mask</span><input value={p.mask} onChange={e=>setP({...p,mask:e.target.value})}/></label>
   <label><span>Default gateway</span><input value={p.gateway??''} onChange={e=>setP({...p,gateway:e.target.value})} placeholder="10.0.20.1"/></label><label><span>DNS server</span><input value={p.dns??''} onChange={e=>setP({...p,dns:e.target.value})}/></label></div>
  {bad&&<p className="svc-hint svc-warn" role="alert">{bad}</p>}
  <button type="button" disabled={!p.name||!p.network||Boolean(bad)} onClick={()=>{apply({...net,dhcpPools:[...pools.filter(x=>x.name!==p.name),{...p,gateway:p.gateway||undefined,dns:p.dns||undefined}]},[`DHCP pool ${p.name} ${p.network} ${p.mask}`]);setP({name:'',network:'',mask:'255.255.255.0',gateway:'',dns:''});note(`DHCP pool ${p.name} added.`);}}>Add pool</button>
  {pools.length>0&&<table className="cfg-table"><thead><tr><th>Pool</th><th>Network</th><th>Gateway</th><th>DNS</th><th/></tr></thead><tbody>{pools.map(x=><tr key={x.name}><td>{x.name}</td><td>{x.network} {x.mask}</td><td>{x.gateway??'—'}</td><td>{x.dns??'—'}</td><td><button type="button" onClick={()=>apply({...net,dhcpPools:pools.filter(y=>y!==x)},[`removed DHCP pool ${x.name}`])}>Remove</button></td></tr>)}</tbody></table>}</>;
}
/** DHCPv6 pools on a server: the engine serves them to requests relayed to the server's IPv6 address
    (`ipv6 dhcp relay destination <server>` on the router interface); same-link clients need a router acting as server. */
function Dhcp6Pane({net,apply,note,tg,svc}:{net:NetConfig;apply:(n:NetConfig,c:string[])=>void;note:(m:string)=>void;tg:Tg;svc:Svc}){
 const en=(svc as {dhcpv6?:{enabled?:boolean}}).dhcpv6?.enabled!==false;
 type P6=NonNullable<NetConfig['ipv6DhcpPools']>[number];const pools:P6[]=net.ipv6DhcpPools??[];
 const [f,setF]=useState({name:'',prefix:'',len:'64',dns:'',domain:''});
 const v6=(x:string)=>/^[0-9a-f:]+$/i.test(x)&&x.includes(':')&&x.split('::').length<=2;
 const bad=f.name&&!/^[\w-]{1,32}$/.test(f.name)?'name: letters, digits, - or _':f.prefix&&!v6(f.prefix)?'prefix is not an IPv6 address (e.g. 2001:db8:20::)':f.len&&!(Number(f.len)>=1&&Number(f.len)<=128)?'prefix length is 1–128':f.dns&&!f.dns.split(/[ ,]+/).filter(Boolean).every(v6)?'DNS: IPv6 addresses':f.domain&&!okName(f.domain)?'domain: letters, digits, dots and dashes':'';
 return <><h4>DHCPv6</h4><p className="svc-hint">Stateful pools (with an address prefix) hand out addresses; stateless pools (no prefix) only give DNS and domain. Clients ask when the router's RA sets the M flag (address + DNS) or the O flag (DNS only); the server answers on its own link and requests relayed to its IPv6 address.</p>
  {tg('dhcp6',en,v=>apply({...net,services:{...svc,dhcpv6:{enabled:v}} as NetConfig['services']},[v?'DHCPv6 service on':'DHCPv6 service off']))}
  <div className="cfg-grid3"><label><span>Pool name</span><input value={f.name} onChange={e=>setF({...f,name:e.target.value})} placeholder="V6-LAN20"/></label><label><span>Address prefix (stateful; empty = stateless)</span><input value={f.prefix} onChange={e=>setF({...f,prefix:e.target.value})} placeholder="2001:db8:20::"/></label><label><span>Prefix length</span><input value={f.len} onChange={e=>setF({...f,len:e.target.value})}/></label>
   <label><span>DNS (IPv6, comma)</span><input value={f.dns} onChange={e=>setF({...f,dns:e.target.value})} placeholder="2001:db8::53"/></label><label><span>Domain</span><input value={f.domain} onChange={e=>setF({...f,domain:e.target.value})} placeholder="lab.local"/></label></div>
  {bad&&<p className="svc-hint svc-warn" role="alert">{bad}</p>}
  <button type="button" disabled={!f.name||Boolean(bad)} onClick={()=>{const p:P6={name:f.name,...(f.prefix?{addressPrefix:{prefix:f.prefix,len:Number(f.len)||64}}:{}),...(f.dns?{dns:f.dns.split(/[ ,]+/).filter(Boolean)}:{}),...(f.domain?{domain:f.domain}:{})};
   apply({...net,ipv6DhcpPools:[...pools.filter(x=>x.name!==p.name),p]},[`DHCPv6 pool ${p.name}${p.addressPrefix?` ${p.addressPrefix.prefix}/${p.addressPrefix.len}`:' (stateless)'}`]);setF({name:'',prefix:'',len:'64',dns:'',domain:''});note(`DHCPv6 pool ${p.name} added.`);}}>Add pool</button>
  {pools.length>0&&<table className="cfg-table"><thead><tr><th>Pool</th><th>Mode</th><th>DNS</th><th>Domain</th><th/></tr></thead><tbody>{pools.map(x=><tr key={x.name}><td>{x.name}</td><td>{x.addressPrefix?`stateful ${x.addressPrefix.prefix}/${x.addressPrefix.len}`:'stateless'}</td><td>{x.dns?.join(', ')||'—'}</td><td>{x.domain??'—'}</td><td><button type="button" onClick={()=>apply({...net,ipv6DhcpPools:pools.filter(y=>y!==x)},[`removed DHCPv6 pool ${x.name}`])}>Remove</button></td></tr>)}</tbody></table>}</>;
}
function DnsPane({svc,setSvc,note,tg}:{svc:Svc;setSvc:SetSvc;note:(m:string)=>void;tg:Tg}){
 const d=svc.dns??{enabled:false,records:[]};const [r,setR]=useState<{name:string;type:'A'|'CNAME';value:string}>({name:'',type:'A',value:''});
 const bad=r.name&&!okName(r.name)?'name: letters, digits, dots and dashes':r.value&&(r.type==='A'?!okIp(r.value):!okName(r.value))?(r.type==='A'?'an A record needs an IPv4 address':'a CNAME points at another name'):'';
 return <><h4>DNS</h4><p className="svc-hint">Answer name lookups (UDP 53) from these records. Clients use this server when their DNS setting points at it.</p>
  {tg('dns',d.enabled,v=>setSvc({...svc,dns:{...d,enabled:v}},v?'DNS on':'DNS off'))}
  <div className="cfg-grid3"><label><span>Name</span><input value={r.name} onChange={e=>setR({...r,name:e.target.value})} placeholder="www.lab.local"/></label><label><span>Type</span><select aria-label="Record type" value={r.type} onChange={e=>setR({...r,type:e.target.value as 'A'|'CNAME'})}><option>A</option><option>CNAME</option></select></label><label><span>{r.type==='A'?'Address':'Points to'}</span><input value={r.value} onChange={e=>setR({...r,value:e.target.value})}/></label></div>
  {bad&&<p className="svc-hint svc-warn" role="alert">{bad}</p>}
  <button type="button" disabled={!r.name||!r.value||Boolean(bad)} onClick={()=>{setSvc({...svc,dns:{...d,records:[...d.records.filter(x=>x.name.toLowerCase()!==r.name.toLowerCase()),{...r}]}},`DNS ${r.type} ${r.name}`);setR({name:'',type:'A',value:''});note(`DNS record ${r.name} → ${r.value}.`);}}>Add record</button>
  {d.records.length>0&&<table className="cfg-table"><thead><tr><th>Name</th><th>Type</th><th>Value</th><th/></tr></thead><tbody>{d.records.map(x=><tr key={x.name}><td>{x.name}</td><td>{x.type}</td><td>{x.value}</td><td><button type="button" onClick={()=>setSvc({...svc,dns:{...d,records:d.records.filter(y=>y!==x)}},`removed DNS ${x.name}`)}>Remove</button></td></tr>)}</tbody></table>}</>;
}
const FAMILY_LABEL:Record<string,string>={iosxe:'Cisco IOS XE',iosxr:'Cisco IOS XR',ios:'Cisco IOS',nxos:'Cisco NX-OS',eos:'Arista EOS',junos:'Juniper Junos',aoscx:'HPE Aruba AOS-CX',fortios:'Fortinet FortiOS',panos:'Palo Alto PAN-OS',ftd:'Cisco Secure Firewall (FTD)',cumulus:'NVIDIA Cumulus Linux',nvue:'NVIDIA Cumulus Linux',sonic:'SONiC (Open Networking)',ciena:'Ciena SAOS / Waveserver',nodegrid:'ZPE Nodegrid OS',nvos:'NVIDIA NVOS (Quantum)',fortiswitch:'Fortinet FortiSwitchOS',fortiap:'Fortinet FortiAP',ciscoap:'Cisco AP (AireOS/IOS XE)',arubaap:'HPE Aruba AP (AOS)',unifi:'Ubiquiti UniFi',meraki:'Cisco Meraki'};
const famLabel=(f:string)=>FAMILY_LABEL[f]??f.toUpperCase();
const mb=(n:number)=>n>=1e9?`${(n/1e9).toFixed(2)} GB`:n>=1e6?`${(n/1e6).toFixed(1)} MB`:`${n.toLocaleString()} bytes`;
type Fw={name:string;size:number;md5?:string};
/** Published images (the CLI engine's vendor depot): search by vendor, model family, version or file; Add drops it on this server. */
function FirmwareDepot({have,onAdd,onClose}:{have:Set<string>;onAdd:(f:Fw)=>void;onClose:()=>void}){
 const [q,setQ]=useState('');const all=vendorDepot();const t=q.trim().toLowerCase().split(/\s+/).filter(Boolean);
 const rows=all.filter(i=>{const hay=`${famLabel(i.family)} ${i.family} ${i.version} ${i.file} ${i.platform??''} ${i.train??''} ${i.codename??''} ${i.featureSet??''}`.toLowerCase();return t.every(w=>hay.includes(w));}).slice(0,80);
 return <div className="fw-depot" role="dialog" aria-label="Add firmware image"><div className="fw-depot-head"><input autoFocus aria-label="Search firmware images" placeholder="Search vendor, platform, version or file (e.g. 17.12, EOS, ex4300)" value={q} onChange={e=>setQ(e.target.value)} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();onClose();}}}/><button type="button" onClick={onClose}>Done</button></div>
  <p className="fine">{rows.length} of {all.length} published images · offline copies with the vendor's file name, size and MD5 — devices fetch them with <code>copy tftp: flash:</code> (or their vendor's command).</p>
  <ul className="fw-depot-list">{rows.map(i=><li key={i.file}><div><b>{famLabel(i.family)} {i.version}</b>{i.train?<span className="fine"> · {i.train}</span>:null}<br/><code>{i.file}</code><span className="fine"> · {mb(i.sizeB)}{i.platform?` · ${i.platform}`:''}</span></div>
   <button type="button" disabled={have.has(i.file)} onClick={()=>onAdd({name:i.file,size:i.sizeB,md5:i.md5})}>{have.has(i.file)?'On server':'Add'}</button></li>)}</ul>
 </div>;
}
function FileList({net,apply}:{net:NetConfig;apply:(n:NetConfig,c:string[])=>void}){
 const files=((net as {ftpFiles?:Fw[]}).ftpFiles)??[];const [depot,setDepot]=useState(false);
 const used=files.reduce((a,f)=>a+f.size,0);
 return <><h5>Files on this server <span className="fine">({files.length} · {mb(used)})</span></h5>
  <div className="cfg-row"><button type="button" aria-expanded={depot} onClick={()=>setDepot(v=>!v)}>Add firmware image…</button></div>
  {depot&&<FirmwareDepot have={new Set(files.map(f=>f.name))} onClose={()=>setDepot(false)} onAdd={f=>apply({...net,ftpFiles:[...files.filter(x=>x.name!==f.name),f]} as NetConfig,[`added ${f.name} (${mb(f.size)})`])}/>}
  {!files.length?<p className="fine">No files yet — add a firmware image above, or clients upload with <code>put</code> (FTP) or <code>tftp … put</code>, or <code>copy running-config tftp:</code> on a router.</p>:
  <table className="cfg-table"><thead><tr><th>File</th><th>Size</th><th>MD5</th><th/></tr></thead><tbody>{files.map(f=><tr key={f.name}><td><code>{f.name}</code></td><td>{mb(f.size)}</td><td>{f.md5?<code title={f.md5}>{f.md5.slice(0,8)}…</code>:'—'}</td><td><button type="button" onClick={()=>apply({...net,ftpFiles:files.filter(x=>x!==f)} as NetConfig,[`deleted ${f.name}`])}>Delete</button></td></tr>)}</tbody></table>}</>;
}
function FtpPane({net,svc,apply,setSvc,note,tg}:{net:NetConfig;svc:Svc;apply:(n:NetConfig,c:string[])=>void;setSvc:SetSvc;note:(m:string)=>void;tg:Tg}){
 const users=net.users??[];const [u,setU]=useState({name:'',secret:''});
 return <><h4>FTP</h4><p className="svc-hint">File transfer with a login (TCP 21). Anonymous login is always accepted; named users need their password.</p>
  {tg('ftp',Boolean(svc.ftp?.enabled),v=>setSvc({...svc,ftp:{enabled:v}},v?'FTP on':'FTP off'))}
  <h5>Users</h5><div className="cfg-grid3"><label><span>Username</span><input value={u.name} onChange={e=>setU({...u,name:e.target.value})}/></label><label><span>Password</span><input type="password" value={u.secret} onChange={e=>setU({...u,secret:e.target.value})}/></label></div>
  <button type="button" onClick={()=>{if(!/^[\w.-]{1,32}$/.test(u.name)||!u.secret)return note('Enter a username (letters, digits, . - _) and a password.');apply({...net,users:[...users.filter(x=>x.name!==u.name),{name:u.name,privilege:1,secret:u.secret}]},[`FTP user ${u.name}`]);setU({name:'',secret:''});}}>Add user</button>
  {users.length>0&&<table className="cfg-table"><tbody>{users.map(x=><tr key={x.name}><td>{x.name}</td><td>{'•'.repeat(8)}</td><td><button type="button" onClick={()=>apply({...net,users:users.filter(y=>y!==x)},[`removed FTP user ${x.name}`])}>Remove</button></td></tr>)}</tbody></table>}
  <FileList net={net} apply={apply}/></>;
}
function SyslogPane({board,device,rt,svc,setSvc,tg,ip}:{board:Board;device:Device;rt?:NetRuntime;svc:Svc;setSvc:SetSvc;tg:Tg;ip?:string}){
 // messages "received": the logs of every device that sends to this server's address (logging host <ip>)
 const senders=ip?board.devices.filter(d=>d.id!==device.id&&(d.net?.services?.syslog?.hosts??[]).includes(ip)):[];
 void rt;const rx=useReceived(device.id),rows=svc.syslog?.server?rx.map(r=>({from:r.fromName,l:r.line,t:r.t})):[];
 return <><h4>SYSLOG</h4><p className="svc-hint">Collect log messages (UDP 514) from devices configured with <code>logging host {ip??'<this server>'}</code>.</p>
  {tg('syslog',Boolean(svc.syslog?.server),v=>setSvc({...svc,syslog:{...svc.syslog,server:v}},v?'Syslog server on':'Syslog server off'))}
  <p className="fine">{senders.length?`Sending here: ${senders.map(d=>d.name).join(', ')}`:'No device logs to this server yet.'}</p>
  {svc.syslog?.server&&<div className="srv-syslog" role="log" aria-label="Received syslog messages">{rows.length?<table className="cfg-table"><thead><tr><th>Received</th><th>From</th><th>Message</th></tr></thead><tbody>{rows.slice(-200).map((r,i)=><tr key={i}><td>{new Date(r.t).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit',second:'2-digit'})}</td><td>{r.from}</td><td>{r.l}</td></tr>)}</tbody></table>:<p className="fine">Nothing received yet — messages arrive as the senders log events (link changes, config saves…) and only when they can reach this server.</p>}{rows.length>0&&<button type="button" onClick={()=>clearReceived(device.id)}>Clear received</button>}</div>}</>;
}
function AaaPane({svc,setSvc,note,tg}:{svc:Svc;setSvc:SetSvc;note:(m:string)=>void;tg:Tg}){
 const a=svc.aaa??{enabled:false,radius:true,tacacs:false,clients:[],users:[]};const [c,setC]=useState({name:'',ip:'',key:''}),[u,setU]=useState({name:'',password:'',privilege:'15'});
 const set=(x:Partial<typeof a>,w:string)=>setSvc({...svc,aaa:{...a,...x}},w);
 return <><h4>AAA (RADIUS / TACACS+)</h4><p className="svc-hint">Central login for network devices: each client (router, switch, WLC) shares a key with this server, and users log in with the accounts below.</p>
  {tg('aaa',a.enabled,v=>set({enabled:v},v?'AAA on':'AAA off'))}
  <div className="cfg-row"><label className="cfg-check"><input type="checkbox" checked={Boolean(a.radius)} onChange={e=>set({radius:e.target.checked},'RADIUS')}/> RADIUS (UDP 1812/1813)</label><label className="cfg-check"><input type="checkbox" checked={Boolean(a.tacacs)} onChange={e=>set({tacacs:e.target.checked},'TACACS+')}/> TACACS+ (TCP 49)</label></div>
  {a.enabled&&!a.radius&&!a.tacacs&&<p className="svc-hint svc-warn">Pick RADIUS, TACACS+ or both — otherwise nothing listens.</p>}
  <h5>Network clients</h5><div className="cfg-grid3"><label><span>Client name</span><input value={c.name} onChange={e=>setC({...c,name:e.target.value})} placeholder="R1"/></label><label><span>Client IP</span><input value={c.ip} onChange={e=>setC({...c,ip:e.target.value})}/></label><label><span>Shared key</span><input type="password" value={c.key} onChange={e=>setC({...c,key:e.target.value})}/></label></div>
  <button type="button" onClick={()=>{if(!c.name||!okIp(c.ip)||!c.key)return note('A client needs a name, an IPv4 address and a shared key.');set({clients:[...a.clients.filter(x=>x.ip!==c.ip),c]},`AAA client ${c.name}`);setC({name:'',ip:'',key:''});}}>Add client</button>
  {a.clients.length>0&&<table className="cfg-table"><tbody>{a.clients.map(x=><tr key={x.ip}><td>{x.name}</td><td>{x.ip}</td><td>key {'•'.repeat(6)}</td><td><button type="button" onClick={()=>set({clients:a.clients.filter(y=>y!==x)},`removed AAA client ${x.name}`)}>Remove</button></td></tr>)}</tbody></table>}
  <h5>Users</h5><div className="cfg-grid3"><label><span>Username</span><input value={u.name} onChange={e=>setU({...u,name:e.target.value})}/></label><label><span>Password</span><input type="password" value={u.password} onChange={e=>setU({...u,password:e.target.value})}/></label><label><span>Privilege</span><select aria-label="Privilege" value={u.privilege} onChange={e=>setU({...u,privilege:e.target.value})}><option>1</option><option>15</option></select></label></div>
  <button type="button" onClick={()=>{if(!/^[\w.@-]{1,32}$/.test(u.name)||!u.password)return note('Enter a username and a password.');set({users:[...a.users.filter(x=>x.name!==u.name),{name:u.name,password:u.password,privilege:Number(u.privilege)}]},`AAA user ${u.name}`);setU({name:'',password:'',privilege:'15'});}}>Add user</button>
  {a.users.length>0&&<table className="cfg-table"><tbody>{a.users.map(x=><tr key={x.name}><td>{x.name}</td><td>privilege {x.privilege??1}</td><td><button type="button" onClick={()=>set({users:a.users.filter(y=>y!==x)},`removed AAA user ${x.name}`)}>Remove</button></td></tr>)}</tbody></table>}</>;
}
function EmailPane({svc,setSvc,note,tg}:{svc:Svc;setSvc:SetSvc;note:(m:string)=>void;tg:Tg}){
 const m=svc.email??{smtp:false,pop3:false,domain:'',users:[]};const [u,setU]=useState({name:'',password:''}),[dom,setDom]=useState(m.domain||'lab.local');
 const set=(x:Partial<typeof m>,w:string)=>setSvc({...svc,email:{...m,...x}},w);
 return <><h4>EMAIL</h4><p className="svc-hint">SMTP (TCP 25) accepts mail for the domain; POP3 (TCP 110) lets users fetch it. Clients set their e-mail as user@{m.domain||'domain'}.</p>
  {/* turning a mail service on with no domain fills in the default shown in the field, so mail can be addressed at once */}
  <div className="cfg-row">{tg('email',m.smtp,v=>set({smtp:v,...(v&&!m.domain?{domain:dom.trim()||'lab.local'}:{})},v?'SMTP on':'SMTP off'),'SMTP')}<label className="srv-toggle"><input type="checkbox" role="switch" aria-checked={m.pop3} checked={m.pop3} onChange={e=>set({pop3:e.target.checked,...(e.target.checked&&!m.domain?{domain:dom.trim()||'lab.local'}:{})},e.target.checked?'POP3 on':'POP3 off')}/>POP3</label></div>
  {(m.smtp||m.pop3)&&!m.domain&&<p className="svc-hint svc-warn" role="alert">Set the server's mail domain — clients address mail as user@domain.</p>}
  <label className="cfg-field"><span>Domain</span><input value={dom} onChange={e=>setDom(e.target.value)} onBlur={()=>{const v=dom.trim();if(!v)return note("The mail domain can't be empty — clients address mail as user@domain.");if(!okName(v)||!v.includes('.'))return note('Use a domain like lab.local (letters, digits, dots and dashes).');if(v!==m.domain)set({domain:v},`mail domain ${v}`);}}/></label>
  <h5>Mailboxes</h5><div className="cfg-grid3"><label><span>User</span><input value={u.name} onChange={e=>setU({...u,name:e.target.value})}/></label><label><span>Password</span><input type="password" value={u.password} onChange={e=>setU({...u,password:e.target.value})}/></label></div>
  <button type="button" onClick={()=>{if(!/^[\w.-]{1,32}$/.test(u.name)||!u.password)return note('Enter a mailbox name and a password.');set({users:[...m.users.filter(x=>x.name!==u.name),u]},`mailbox ${u.name}`);setU({name:'',password:''});}}>Add mailbox</button>
  {m.users.length>0&&<table className="cfg-table"><tbody>{m.users.map(x=><tr key={x.name}><td>{x.name}@{m.domain||'…'}</td><td><button type="button" onClick={()=>set({users:m.users.filter(y=>y!==x)},`removed mailbox ${x.name}`)}>Remove</button></td></tr>)}</tbody></table>}</>;
}

/** ISP / provider router without a CLI: PPPoE server (BRAS) settings. */
type Pppoe=NonNullable<NetConfig['pppoeServer']>;
export function PppoeServerForm({net,apply,note}:{net:NetConfig;apply:(n:NetConfig,c:string[])=>void;note:(m:string)=>void}){
 const p:Pppoe=net.pppoeServer??{pool:{start:'',end:''},gateway:'',auth:'chap',users:[]};
 const [f,setF]=useState({start:p.pool.start,end:p.pool.end,gateway:p.gateway,auth:p.auth??'chap'}),[u,setU]=useState({name:'',password:''});
 const bad=f.start&&!okIp(f.start)?'pool start is not an IPv4 address':f.end&&!okIp(f.end)?'pool end is not an IPv4 address':f.gateway&&!okIp(f.gateway)?'gateway is not an IPv4 address':'';
 const save=(x:Partial<Pppoe>,w:string)=>apply({...net,pppoeServer:{...p,...x}},[`PPPoE server: ${w}`]);
 return <div className="cfg-form"><h4>PPPoE server (provider)</h4><p className="svc-hint">The ISP's access concentrator: subscriber routers dial in with PPPoE, authenticate (PAP or CHAP) and get an address from this pool.</p>
  <label className="srv-toggle"><input type="checkbox" role="switch" aria-checked={Boolean(net.pppoeServer)} checked={Boolean(net.pppoeServer)} onChange={e=>{if(e.target.checked)save({},'enabled');else apply({...net,pppoeServer:undefined},['PPPoE server off']);}}/>{net.pppoeServer?'On':'Off'}</label>
  <div className="cfg-grid3"><label><span>Pool start</span><input value={f.start} onChange={e=>setF({...f,start:e.target.value})} placeholder="100.64.0.10"/></label><label><span>Pool end</span><input value={f.end} onChange={e=>setF({...f,end:e.target.value})} placeholder="100.64.0.250"/></label><label><span>Gateway</span><input value={f.gateway} onChange={e=>setF({...f,gateway:e.target.value})} placeholder="100.64.0.1"/></label>
   <label><span>Authentication</span><select aria-label="Authentication" value={f.auth} onChange={e=>setF({...f,auth:e.target.value as 'pap'|'chap'})}><option value="chap">CHAP</option><option value="pap">PAP (clear text)</option></select></label></div>
  {bad&&<p className="svc-hint svc-warn" role="alert">{bad}</p>}
  <button type="button" disabled={Boolean(bad)||!f.start||!f.end||!f.gateway} onClick={()=>{save({pool:{start:f.start,end:f.end},gateway:f.gateway,auth:f.auth},`pool ${f.start}–${f.end}, gateway ${f.gateway}, ${f.auth.toUpperCase()}`);note('PPPoE server settings saved.');}}>Save</button>
  <h5>Subscribers</h5><div className="cfg-grid3"><label><span>Username</span><input value={u.name} onChange={e=>setU({...u,name:e.target.value})} placeholder="home@isp"/></label><label><span>Password</span><input type="password" value={u.password} onChange={e=>setU({...u,password:e.target.value})}/></label></div>
  <button type="button" onClick={()=>{if(!/^[\w.@-]{1,64}$/.test(u.name)||!u.password)return note('Enter a subscriber username and password.');save({users:[...(p.users??[]).filter(x=>x.name!==u.name),u]},`subscriber ${u.name}`);setU({name:'',password:''});}}>Add subscriber</button>
  {(p.users??[]).length>0&&<table className="cfg-table"><tbody>{p.users!.map(x=><tr key={x.name}><td>{x.name}</td><td>{'•'.repeat(8)}</td><td><button type="button" onClick={()=>save({users:p.users!.filter(y=>y!==x)},`removed ${x.name}`)}>Remove</button></td></tr>)}</tbody></table>}
 </div>;
}
