import {useState} from 'react';
import type {Board,Device} from '../board';
import type {NetConfig} from '../net/types';
import {okIp} from './ConfigTab';

type Svc=NonNullable<NetConfig['services']>;
/** Management & application services (L4–L7): users, remote access, DNS, HTTP, NTP, SNMP, syslog — with the IOS commands echoed. */
export function ServicesForm({device,apply,note}:{device:Device;apply:(n:NetConfig,cmds:string[])=>void;note:(m:string)=>void}){
 const net=device.net??{},svc:Svc=net.services??{},router=device.kind!=='workstation'&&device.kind!=='server';
 const setSvc=(s:Svc,cmds:string[])=>apply({...net,services:s},cmds);
 const [u,setU]=useState({name:'',secret:'',priv:'15'}),[rec,setRec]=useState({name:'',value:''}),[ntp,setNtp]=useState(''),[logh,setLogh]=useState(''),[comm,setComm]=useState('');
 const users=net.users??[];
 const [dom,setDom]=useState(net.domain??'');
 return <div className="cfg-form svc-form">
  {router&&<><h4>Device access (SSH)</h4>
   <p className="svc-hint">SSH lets you manage the device remotely over an encrypted session. IOS needs a domain name and an RSA key, then the VTY (virtual terminal) lines must allow SSH and check a local user.</p>
   <div className="cfg-grid3">
    <label><span>Domain name</span><input value={dom} placeholder="lab.local" onChange={e=>setDom(e.target.value)} onBlur={()=>{const v=dom.trim();if(v!==(net.domain??''))apply({...net,domain:v||undefined},[v?`ip domain-name ${v}`:'no ip domain-name']);}}/></label>
    <label><span>RSA key</span><select value={String(net.rsaKeyBits??0)} onChange={e=>{const v=Number(e.target.value),d0=dom.trim();if(v&&!d0)return note('Set a domain name first — IOS names the RSA key hostname.domain.');apply({...net,domain:d0||undefined,rsaKeyBits:v||undefined},[...(d0!==(net.domain??'')?[`ip domain-name ${d0}`]:[]),...(v?['crypto key generate rsa modulus '+v]:['crypto key zeroize rsa'])]);}}><option value="0">None</option><option value="1024">1024 bits</option><option value="2048">2048 bits</option><option value="4096">4096 bits</option></select></label>
    <label className="cfg-check"><input type="checkbox" checked={Boolean(svc.ssh?.enabled)} onChange={e=>setSvc({...svc,ssh:{enabled:e.target.checked,version:2}},e.target.checked?['ip ssh version 2']:['no ip ssh version 2'])}/> SSH v2</label>
   </div>
   <div className="cfg-grid3">
    <label><span>VTY transport</span><select value={(net.vty?.transport??[]).join('+')||'none'} onChange={e=>{const t=e.target.value==='none'?[]:e.target.value.split('+') as ('ssh'|'telnet')[];apply({...net,vty:{login:net.vty?.login??'local',...net.vty,transport:t}},['line vty 0 15',` transport input ${t.length?t.join(' '):'none'}`]);}}><option value="none">none</option><option value="ssh">ssh</option><option value="telnet">telnet</option><option value="ssh+telnet">ssh + telnet</option></select></label>
    <label><span>VTY login</span><select value={net.vty?.login??'none'} onChange={e=>apply({...net,vty:{transport:net.vty?.transport??[],...net.vty,login:e.target.value as 'local'|'line'|'none'}},['line vty 0 15',e.target.value==='local'?' login local':e.target.value==='line'?' login':' no login'])}><option value="local">local users</option><option value="line">line password</option><option value="none">none (insecure)</option></select></label>
   </div>
   {(net.vty?.transport??[]).includes('telnet')&&<p className="svc-hint svc-warn">⚠ Telnet sends passwords in clear text — prefer SSH.</p>}
   {net.vty?.login==='none'&&<p className="svc-hint svc-warn">⚠ No login on VTY lines: anyone who can reach the device gets a prompt.</p>}
   <h5>Local users</h5><p className="svc-hint">Privilege 15 = full admin (enable mode); privilege 1 = read-only user EXEC.</p>
   <div className="cfg-grid3"><label><span>Username</span><input value={u.name} onChange={e=>setU({...u,name:e.target.value})}/></label><label><span>Secret</span><input type="password" value={u.secret} onChange={e=>setU({...u,secret:e.target.value})}/></label><label><span>Privilege</span><select value={u.priv} onChange={e=>setU({...u,priv:e.target.value})}><option>1</option><option>15</option></select></label></div>
   <button onClick={()=>{if(!/^[\w.-]{1,32}$/.test(u.name)||!u.secret)return note('Enter a username and a secret.');apply({...net,users:[...users.filter(x=>x.name!==u.name),{name:u.name,privilege:Number(u.priv),secret:u.secret}]},[`username ${u.name} privilege ${u.priv} secret ${'*'.repeat(8)}`]);setU({name:'',secret:'',priv:'15'});}}>Add user</button>
   {users.length>0&&<table className="cfg-table"><tbody>{users.map(x=><tr key={x.name}><td>{x.name}</td><td>privilege {x.privilege}</td><td><button onClick={()=>apply({...net,users:users.filter(y=>y!==x)},[`no username ${x.name}`])}>Remove</button></td></tr>)}</tbody></table>}
  </>}
  <h4>Name resolution (DNS)</h4><p className="svc-hint">DNS turns names like www.lab.local into IP addresses. Point devices at a DNS server, or make this device answer DNS with its own host records.</p>
  <div className="cfg-grid3"><label><span>DNS servers (comma)</span><input defaultValue={(net.nameServers??[]).join(', ')} onBlur={e=>{const v=e.target.value.split(/[ ,]+/).filter(Boolean);if(v.some(x=>!okIp(x)))return note('Enter IPv4 addresses.');apply({...net,nameServers:v},v.length?[`ip name-server ${v.join(' ')}`]:['no ip name-server']);}}/></label>
   <label className="cfg-check"><input type="checkbox" checked={Boolean(svc.dns?.enabled)} onChange={e=>setSvc({...svc,dns:{records:svc.dns?.records??[],enabled:e.target.checked}},[e.target.checked?'ip dns server':'no ip dns server'])}/> Act as DNS server</label></div>
  {svc.dns?.enabled&&<><div className="cfg-grid3"><label><span>Host name</span><input value={rec.name} onChange={e=>setRec({...rec,name:e.target.value})} placeholder="www.lab.local"/></label><label><span>IPv4</span><input value={rec.value} onChange={e=>setRec({...rec,value:e.target.value})}/></label></div>
   <button onClick={()=>{if(!rec.name||!okIp(rec.value))return note('Enter a name and an IPv4 address.');const r=[...(svc.dns?.records??[]).filter(x=>x.name!==rec.name),{name:rec.name,type:'A' as const,value:rec.value}];setSvc({...svc,dns:{enabled:true,records:r}},[`ip host ${rec.name} ${rec.value}`]);setRec({name:'',value:''});}}>Add A record</button>
   <table className="cfg-table"><tbody>{(svc.dns?.records??[]).map(r=><tr key={r.name}><td>{r.name}</td><td>{r.type}</td><td>{r.value}</td><td><button onClick={()=>setSvc({...svc,dns:{enabled:true,records:(svc.dns?.records??[]).filter(x=>x!==r)}},[`no ip host ${r.name}`])}>Remove</button></td></tr>)}</tbody></table></>}
  <h4>Web, time, monitoring</h4><p className="svc-hint">NTP keeps clocks in sync (needed for logs and certificates); syslog sends event messages to a collector; SNMP lets monitoring tools read counters — use a non-default community.</p>
  <div className="cfg-grid3">
   <label className="cfg-check"><input type="checkbox" checked={svc.http?.enabled??(device.kind==='server')} onChange={e=>setSvc({...svc,http:{...svc.http,enabled:e.target.checked}},[e.target.checked?'ip http server':'no ip http server'])}/> HTTP server (80)</label>
   <label className="cfg-check"><input type="checkbox" checked={Boolean(svc.http?.https)} onChange={e=>setSvc({...svc,http:{enabled:svc.http?.enabled??false,...svc.http,https:e.target.checked}},[e.target.checked?'ip http secure-server':'no ip http secure-server'])}/> HTTPS (443)</label>
   <label className="cfg-check"><input type="checkbox" checked={Boolean(svc.ntp?.master)} onChange={e=>setSvc({...svc,ntp:{...svc.ntp,master:e.target.checked,stratum:3}},[e.target.checked?'ntp master 3':'no ntp master'])}/> NTP master</label>
  </div>
  {svc.http?.enabled&&!router&&<label className="cfg-field"><span>Web page title</span><input defaultValue={svc.http?.title??''} onBlur={e=>setSvc({...svc,http:{...svc.http!,title:e.target.value||undefined}},[])}/></label>}
  <div className="cfg-grid3">
   <label><span>NTP server</span><input value={ntp} onChange={e=>setNtp(e.target.value)} placeholder="e.g. 10.0.0.1"/></label>
   <label><span>Syslog host</span><input value={logh} onChange={e=>setLogh(e.target.value)} placeholder="e.g. 10.0.0.50"/></label>
   <label><span>SNMP community (RO)</span><input value={comm} onChange={e=>setComm(e.target.value)} placeholder="e.g. monitor-ro"/></label>
  </div>
  <div className="cfg-row"><button onClick={()=>{const cmds:string[]=[];let s={...svc};if(ntp){if(!okIp(ntp))return note('NTP server must be an IPv4 address.');s={...s,ntp:{...s.ntp,servers:[...new Set([...(s.ntp?.servers??[]),ntp])]}};cmds.push(`ntp server ${ntp}`);}
   if(logh){if(!okIp(logh))return note('Syslog host must be an IPv4 address.');s={...s,syslog:{...s.syslog,hosts:[...new Set([...(s.syslog?.hosts??[]),logh])]}};cmds.push(`logging host ${logh}`);}
   if(comm){s={...s,snmp:{...s.snmp,communities:[...(s.snmp?.communities??[]).filter(c=>c.name!==comm),{name:comm,mode:'ro' as const}]}};cmds.push(`snmp-server community ${comm} RO`);}
   if(!cmds.length)return note('Type an NTP server, syslog host or SNMP community above, then add it.');setSvc(s,cmds);setNtp('');setLogh('');setComm('');}}>Add NTP / syslog / SNMP</button>
   <span className="fine">{[svc.ntp?.servers?.length?`NTP: ${svc.ntp.servers.join(', ')}`:'',svc.syslog?.hosts?.length?`Syslog: ${svc.syslog.hosts.join(', ')}`:'',svc.snmp?.communities?.length?`SNMP: ${svc.snmp.communities.map(c=>c.name).join(', ')}`:''].filter(Boolean).join(' · ')}</span></div>
  {!router&&<label className="cfg-check"><input type="checkbox" checked={Boolean(svc.syslog?.server)} onChange={e=>setSvc({...svc,syslog:{...svc.syslog,server:e.target.checked}},[])}/> Receive syslog (syslog server)</label>}
 </div>;
}
