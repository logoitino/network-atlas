/* UniFi Network application (as hosted on a UniFi OS gateway): Devices · Networks · WiFi · Port Manager · Security ·
   Internet. Edits a draft of the site; "Apply Changes" validates and compiles it onto the gateway and the adopted
   switches/APs (src/cli/unifi.ts) so the simulator behaves like the configured network. */
import {useEffect,useMemo,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {ports,type Board,type Device} from '../board';
import {compileUnifi,defaultSite,gatewayOf,siteOf,unifiRole,validateSite,builtinProfiles,newNetwork,newWifi,newProfile,newRule,apBands,wanPorts,unifiPortName,type USite,type UNetwork,type UWifi,type UPoe} from '../cli/unifi';
import {portStat} from '../portTelemetry';
import {SIGNATURES} from '../net/ips';

type Tab='devices'|'networks'|'wifi'|'ports'|'security'|'internet';
const BLUE='#006fff',INK='#1a1d21',MUTED='#6b7280',LINE='#e5e7eb',BG='#f6f7f9';
const S:Record<string,CSSProperties>={
 root:{display:'flex',minHeight:420,background:BG,color:INK,font:'13px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif',borderRadius:10,overflow:'hidden',border:`1px solid ${LINE}`},
 nav:{width:168,background:'#fff',borderRight:`1px solid ${LINE}`,padding:'12px 8px',display:'flex',flexDirection:'column',gap:2},
 navBtn:{textAlign:'left',padding:'8px 10px',border:0,borderRadius:8,background:'transparent',color:INK,cursor:'pointer',font:'inherit'},
 navOn:{background:'#eef4ff',color:BLUE,fontWeight:600},
 main:{flex:1,padding:16,overflow:'auto',minWidth:0},
 card:{background:'#fff',border:`1px solid ${LINE}`,borderRadius:10,padding:14,marginBottom:12},
 h:{margin:'0 0 10px',fontSize:15,fontWeight:600},
 table:{width:'100%',borderCollapse:'collapse',font:'inherit'},
 th:{textAlign:'left',color:MUTED,fontWeight:500,fontSize:12,padding:'6px 8px',borderBottom:`1px solid ${LINE}`},
 td:{padding:'6px 8px',borderBottom:`1px solid ${LINE}`,verticalAlign:'middle',whiteSpace:'nowrap'},
 input:{border:`1px solid ${LINE}`,borderRadius:6,padding:'5px 8px',font:'inherit',fontSize:13,background:'#fff',color:INK,minWidth:72,maxWidth:'100%',boxSizing:'border-box'},
 btn:{border:`1px solid ${LINE}`,borderRadius:6,padding:'5px 10px',background:'#fff',color:INK,cursor:'pointer',font:'inherit'},
 primary:{border:0,borderRadius:6,padding:'7px 14px',background:BLUE,color:'#fff',cursor:'pointer',font:'inherit',fontWeight:600},
 pill:{display:'inline-block',padding:'1px 8px',borderRadius:10,fontSize:11,background:'#eef4ff',color:BLUE},
 bar:{display:'flex',alignItems:'center',gap:8,justifyContent:'space-between',marginBottom:12,flexWrap:'wrap'},
 err:{background:'#fff1f0',border:'1px solid #ffccc7',color:'#a8071a',borderRadius:8,padding:'8px 10px',marginBottom:12},
 note:{background:'#f0f7ff',border:'1px solid #cfe3ff',color:'#1d4ed8',borderRadius:8,padding:'8px 10px',marginBottom:12},
};
/** Tables scroll sideways inside their card instead of squeezing columns (narrow inspector / phone). */
const T=({children}:{children:ReactNode})=><div style={{overflowX:'auto',maxWidth:'100%'}}><table style={{...S.table,minWidth:640}}>{children}</table></div>;
const Card=({title,right,children}:{title:string;right?:ReactNode;children:ReactNode})=><div style={S.card}><div style={S.bar}><h4 style={S.h}>{title}</h4>{right}</div>{children}</div>;

export function UnifiController({board,device,onChange}:{board:Board;device:Device;onChange:(b:Board)=>void}){
 const gw=gatewayOf(board,device);
 const rootRef=useRef<HTMLDivElement>(null);const [width,setWidth]=useState(1000);
 useEffect(()=>{const el=rootRef.current;if(!el||typeof ResizeObserver==='undefined')return;const ro=new ResizeObserver(e=>setWidth(e[0].contentRect.width));ro.observe(el);return ()=>ro.disconnect();},[]);
 const narrow=width<720;
 const [tab,setTab]=useState<Tab>('devices');
 const [draft,setDraft]=useState<USite|undefined>(()=>gw?structuredClone(siteOf(gw)??undefined):undefined);
 const [msg,setMsg]=useState<{problems:string[];notes:string[]}>({problems:[],notes:[]});
 const problems=useMemo(()=>gw&&draft?validateSite(board,gw,draft):[],[board,gw,draft]);
 if(!gw)return <div style={{...S.root,display:'block',padding:24}}><h3 style={S.h}>UniFi Network</h3><p style={{color:MUTED}}>{device.name} is managed by the UniFi Network application. Add a UniFi OS gateway (Dream Machine, Cloud Gateway or Dream Router) to this lab to adopt and configure it.</p></div>;
 if(!draft)return <div style={{...S.root,display:'block',padding:24}}><h3 style={S.h}>Set up UniFi Network on {gw.name}</h3><p style={{color:MUTED}}>Creates the Default network (192.168.1.0/24) and adopts the UniFi switches and access points in this lab.</p><button style={S.primary} onClick={()=>setDraft(defaultSite(board,gw))}>Set up site</button></div>;
 const set=(fn:(s:USite)=>void)=>{const s=structuredClone(draft);fn(s);setDraft(s);};
 const apply=()=>{const r=compileUnifi(board,gw.id,draft);setMsg({problems:r.problems,notes:r.notes});if(!r.problems.length)onChange(r.board);};
 const dirty=JSON.stringify(draft)!==JSON.stringify(siteOf(gw)??null);
 const NAV:[Tab,string][]=[['devices','Devices'],['networks','Networks'],['wifi','WiFi'],['ports','Port Manager'],['security','Security'],['internet','Internet']];
 const netName=(id:string)=>draft.networks.find(n=>n.id===id)?.name??id;
 const adopted=board.devices.filter(d=>d.id!==gw.id&&(unifiRole(d)==='switch'||unifiRole(d)==='ap'));
 return <div ref={rootRef} style={{...S.root,...(narrow?{flexDirection:'column'}:{})}}>
  <nav style={{...S.nav,...(narrow?{width:'auto',flexDirection:'row',flexWrap:'wrap',alignItems:'center',borderRight:0,borderBottom:`1px solid ${LINE}`,gap:4}:{})}}><div style={{fontWeight:700,padding:'4px 10px 10px'}}>UniFi Network <span style={S.pill}>{draft.name}</span></div>
   {NAV.map(([k,l])=><button key={k} style={{...S.navBtn,...(tab===k?S.navOn:{})}} onClick={()=>setTab(k)}>{l}</button>)}
   <div style={{flex:1,minWidth:narrow?8:undefined}}/><button style={{...S.primary,opacity:dirty?1:.5}} disabled={!dirty&&!msg.problems.length} onClick={apply}>Apply Changes</button></nav>
  <main style={S.main}>
   {(msg.problems.length>0)&&<div style={S.err}>{msg.problems.map((p,i)=><div key={i}>{p}</div>)}</div>}
   {problems.length>0&&!msg.problems.length&&<div style={S.err}>{problems.length} issue{problems.length>1?'s':''} to fix before applying: {problems[0]}</div>}
   {msg.notes.length>0&&<div style={S.note}>{msg.notes.map((p,i)=><div key={i}>{p}</div>)}</div>}

   {tab==='devices'&&<Card title="Devices"><T><thead><tr><th style={S.th}>Name</th><th style={S.th}>Model</th><th style={S.th}>Type</th><th style={S.th}>Status</th><th style={S.th}>Radio</th><th style={S.th}>Adopted</th></tr></thead><tbody>
    <tr><td style={S.td}><strong>{gw.name}</strong></td><td style={S.td}>{String(gw.modelKey).toUpperCase()}</td><td style={S.td}>Gateway · Network application</td><td style={S.td}><span style={{color:'#16a34a'}}>●</span> Online</td><td style={S.td}>—</td><td style={S.td}>—</td></tr>
    {adopted.map(d=>{const on=(draft.adopted??[]).includes(d.id);return <tr key={d.id}><td style={S.td}>{d.name}</td><td style={S.td}>{String(d.modelKey).toUpperCase()}</td><td style={S.td}>{unifiRole(d)==='ap'?`Access point · ${apBands(d).join(' / ')} GHz`:`Switch · ${ports(d).length} ports`}</td><td style={S.td}>{on?<><span style={{color:'#16a34a'}}>●</span> Online</>:<span style={{color:MUTED}}>Pending adoption</span>}</td>
     <td style={S.td}>{unifiRole(d)==='ap'?<><select style={S.input} title="2.4 GHz channel" value={draft.radios?.[d.id]?.ch24??''} onChange={e=>set(s=>{const r=((s.radios??={})[d.id]??={});const v=Number(e.target.value);if(v)r.ch24=v;else delete r.ch24;})}><option value="">2.4 Auto</option>{[1,6,11].map(c=><option key={c} value={c}>{c}</option>)}</select> <select style={S.input} title="5 GHz channel" value={draft.radios?.[d.id]?.ch5??''} onChange={e=>set(s=>{const r=((s.radios??={})[d.id]??={});const v=Number(e.target.value);if(v)r.ch5=v;else delete r.ch5;})}><option value="">5 Auto</option>{[36,40,44,48,52,56,60,64,100,104,108,112,116,120,124,128,132,136,140,144,149,153,157,161,165].map(c=><option key={c} value={c}>{c}{c>=52&&c<=144?' (DFS)':''}</option>)}</select></>:'—'}</td>
     <td style={S.td}><button style={S.btn} onClick={()=>set(s=>{s.adopted=on?(s.adopted??[]).filter(x=>x!==d.id):[...(s.adopted??[]),d.id];})}>{on?'Forget':'Adopt'}</button></td></tr>;})}</tbody></T></Card>}

   {tab==='networks'&&<Card title="Networks" right={<button style={S.btn} onClick={()=>set(s=>{const v=Math.max(1,...s.networks.map(n=>n.vlan))+10;s.networks.push(newNetwork(s,`VLAN ${v}`,v,`10.0.${v%250}.1/24`));})}>+ Create New</button>}>
    <T><thead><tr><th style={S.th}>Name</th><th style={S.th}>VLAN</th><th style={S.th}>Gateway / subnet</th><th style={S.th}>Purpose</th><th style={S.th}>DHCP range</th><th style={S.th}>Isolation</th><th style={S.th}/></tr></thead><tbody>
     {draft.networks.map((n,i)=><NetRow key={n.id} n={n} def={i===0} onChange={x=>set(s=>{s.networks[i]=x;})} onDelete={()=>set(s=>{s.networks.splice(i,1);s.wifi=s.wifi.filter(w=>w.network!==n.id);})}/>)}</tbody></T></Card>}

   {tab==='wifi'&&<Card title="WiFi" right={<button style={S.btn} onClick={()=>set(s=>{s.wifi.push(newWifi(`WiFi ${s.wifi.length+1}`,s.networks[0].id,'ChangeMe-123'));})}>+ Create New</button>}>
    <T><thead><tr><th style={S.th}>Name (SSID)</th><th style={S.th}>Network</th><th style={S.th}>Security</th><th style={S.th}>Password</th><th style={S.th}>Bands</th><th style={S.th}>Roaming</th><th style={S.th}>On</th><th style={S.th}/></tr></thead><tbody>
     {draft.wifi.map((w,i)=><WifiRow key={w.id} w={w} nets={draft.networks} onChange={x=>set(s=>{s.wifi[i]=x;})} onDelete={()=>set(s=>{s.wifi.splice(i,1);})}/>)}</tbody></T>
    <p style={{color:MUTED,marginTop:8}}>6 GHz requires WPA3 and is only broadcast by tri-band APs (U7 Pro / Pro Max / U6 Enterprise).</p></Card>}

   {tab==='ports'&&<>
    <Card title="Port profiles" right={<button style={S.btn} onClick={()=>set(s=>{s.profiles.push(newProfile(`Profile ${s.profiles.length+1}`,s.networks[0].id,'none','auto'));})}>+ Create New</button>}>
     <T><thead><tr><th style={S.th}>Name</th><th style={S.th}>Native network</th><th style={S.th}>Tagged</th><th style={S.th}>PoE</th><th style={S.th}/></tr></thead><tbody>
      {builtinProfiles(draft).map(p=><tr key={p.id}><td style={S.td}>{p.name} <span style={S.pill}>built-in</span></td><td style={S.td}>{p.native==='none'?'None':netName(p.native)}</td><td style={S.td}>{p.tagged==='all'?'Allow all':p.tagged==='none'?'Block all':p.tagged.map(netName).join(', ')}</td><td style={S.td}>—</td><td style={S.td}/></tr>)}
      {draft.profiles.map((p,i)=><tr key={p.id}><td style={S.td}><input style={S.input} value={p.name} onChange={e=>set(s=>{s.profiles[i].name=e.target.value;})}/></td>
       <td style={S.td}><select style={S.input} value={p.native} onChange={e=>set(s=>{s.profiles[i].native=e.target.value;})}><option value="none">None</option>{draft.networks.map(n=><option key={n.id} value={n.id}>{n.name}</option>)}</select></td>
       <td style={S.td}><select style={S.input} value={Array.isArray(p.tagged)?'custom':p.tagged} onChange={e=>set(s=>{s.profiles[i].tagged=e.target.value==='custom'?[]:e.target.value as 'all'|'none';})}><option value="all">Allow all</option><option value="none">Block all</option><option value="custom">Custom</option></select>
        {Array.isArray(p.tagged)&&draft.networks.filter(n=>n.id!==p.native).map(n=><label key={n.id} style={{marginLeft:6}}><input type="checkbox" checked={(p.tagged as string[]).includes(n.id)} onChange={e=>set(s=>{const t=s.profiles[i].tagged as string[];s.profiles[i].tagged=e.target.checked?[...t,n.id]:t.filter(x=>x!==n.id);})}/> {n.name}</label>)}</td>
       <td style={S.td}><PoeSel v={p.poe??'auto'} onChange={v=>set(s=>{s.profiles[i].poe=v;})}/></td><td style={S.td}><button style={S.btn} onClick={()=>set(s=>{s.profiles.splice(i,1);})}>Delete</button></td></tr>)}</tbody></T></Card>
    {adopted.filter(d=>unifiRole(d)==='switch'&&(draft.adopted??[]).includes(d.id)).map(sw=><Card key={sw.id} title={`Port Manager · ${sw.name}`}>
     <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(130px,1fr))',gap:8}}>{ports(sw).map(p=>{const u=draft.ports[sw.id]?.[p]??{};const st=portStat(board,sw,p);
      return <div key={p} style={{border:`1px solid ${LINE}`,borderRadius:8,padding:8,background:st.state==='up'?'#f0fdf4':'#fff'}}><div style={{display:'flex',justifyContent:'space-between'}}><strong>{unifiPortName(sw,p)}</strong><span style={{color:st.state==='up'?'#16a34a':MUTED,fontSize:11}}>{st.state==='up'?`${st.speed>=1000?st.speed/1000+' GbE':st.speed+' MbE'}`:'—'}</span></div>
       <select style={{...S.input,width:'100%',marginTop:4}} value={u.profile??'all'} onChange={e=>set(s=>{(s.ports[sw.id]??={})[p]={...u,profile:e.target.value};})}>{[...builtinProfiles(draft),...draft.profiles].map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>
       {p.startsWith('Cu')&&<div style={{marginTop:4}}><PoeSel v={u.poe??'auto'} onChange={v=>set(s=>{(s.ports[sw.id]??={})[p]={...u,poe:v};})}/></div>}</div>;})}</div></Card>)}</>}

   {tab==='security'&&<>
    <Card title="Firewall rules (zone-based)" right={<button style={S.btn} onClick={()=>set(s=>{s.rules.push(newRule('New rule','block',s.networks.at(-1)!.id,s.networks[0].id));})}>+ Create Policy</button>}>
     <p style={{color:MUTED,marginTop:0}}>Defaults: Internal ↔ Internal allowed · Hotspot (guest) → Internal blocked · Internal → Internet allowed · return traffic always allowed.</p>
     <T><thead><tr><th style={S.th}>Name</th><th style={S.th}>Action</th><th style={S.th}>Source</th><th style={S.th}>Destination</th><th style={S.th}>Protocol / port</th><th style={S.th}>On</th><th style={S.th}/></tr></thead><tbody>
      {draft.rules.map((r,i)=>{const opts=[...draft.networks.map(n=>[n.id,n.name]),['zone:internal','Zone: Internal'],['zone:hotspot','Zone: Hotspot'],['zone:external','Zone: External'],['any','Any']];return <tr key={r.id}>
       <td style={S.td}><input style={S.input} value={r.name} onChange={e=>set(s=>{s.rules[i].name=e.target.value;})}/></td>
       <td style={S.td}><select style={S.input} value={r.action} onChange={e=>set(s=>{s.rules[i].action=e.target.value as 'allow'|'block';})}><option value="allow">Allow</option><option value="block">Block</option></select></td>
       <td style={S.td}><select style={S.input} value={r.from} onChange={e=>set(s=>{s.rules[i].from=e.target.value;})}>{opts.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></td>
       <td style={S.td}><select style={S.input} value={r.to} onChange={e=>set(s=>{s.rules[i].to=e.target.value;})}>{opts.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></td>
       <td style={S.td}><select style={S.input} value={r.proto??'any'} onChange={e=>set(s=>{s.rules[i].proto=e.target.value as 'any';})}><option value="any">Any</option><option value="tcp">TCP</option><option value="udp">UDP</option><option value="icmp">ICMP</option></select> <input style={{...S.input,width:64}} placeholder="port" value={r.port??''} onChange={e=>set(s=>{const v=Number(e.target.value);s.rules[i].port=v||undefined;})}/></td>
       <td style={S.td}><input type="checkbox" checked={r.enabled} onChange={e=>set(s=>{s.rules[i].enabled=e.target.checked;})}/></td><td style={S.td}><button style={S.btn} onClick={()=>set(s=>{s.rules.splice(i,1);})}>Delete</button></td></tr>;})}</tbody></T></Card>
    <Card title="Port forwarding" right={<button style={S.btn} onClick={()=>set(s=>{s.forwards.push({id:`f${Date.now().toString(36)}`,name:'Web server',wan:'wan1',proto:'tcp',port:443,dst:'192.168.1.10',enabled:true});})}>+ Create New</button>}>
     <T><thead><tr><th style={S.th}>Name</th><th style={S.th}>WAN</th><th style={S.th}>Protocol</th><th style={S.th}>Port</th><th style={S.th}>Forward to (IP : port)</th><th style={S.th}/></tr></thead><tbody>
      {draft.forwards.map((f,i)=><tr key={f.id}><td style={S.td}><input style={S.input} value={f.name} onChange={e=>set(s=>{s.forwards[i].name=e.target.value;})}/></td><td style={S.td}><select style={S.input} value={f.wan} onChange={e=>set(s=>{s.forwards[i].wan=e.target.value as 'wan1';})}><option value="wan1">Internet 1</option><option value="wan2">Internet 2</option></select></td>
       <td style={S.td}><select style={S.input} value={f.proto} onChange={e=>set(s=>{s.forwards[i].proto=e.target.value as 'tcp';})}><option value="tcp">TCP</option><option value="udp">UDP</option><option value="both">Both</option></select></td><td style={S.td}><input style={{...S.input,width:70}} value={f.port} onChange={e=>set(s=>{s.forwards[i].port=Number(e.target.value)||0;})}/></td>
       <td style={S.td}><input style={{...S.input,width:120}} value={f.dst} onChange={e=>set(s=>{s.forwards[i].dst=e.target.value;})}/> : <input style={{...S.input,width:70}} placeholder={String(f.port)} value={f.dstPort??''} onChange={e=>set(s=>{s.forwards[i].dstPort=Number(e.target.value)||undefined;})}/></td><td style={S.td}><button style={S.btn} onClick={()=>set(s=>{s.forwards.splice(i,1);})}>Delete</button></td></tr>)}</tbody></T></Card>
    <Card title="Intrusion prevention, VPN and Teleport">
     <label>IDS/IPS <select style={S.input} value={draft.ids} onChange={e=>set(s=>{s.ids=e.target.value as 'off';})}><option value="off">Off</option><option value="notify">Notify (IDS)</option><option value="block">Notify and block (IPS)</option></select></label>
     {draft.ids!=='off'&&<div style={{marginTop:8}}><div style={{color:MUTED,marginBottom:4}}>Signature suppression (signatures checked here never alert or block)</div>{SIGNATURES.map(sg=><label key={sg.id} style={{display:'block'}}><input type="checkbox" checked={(draft.idsSuppress??[]).includes(sg.id)} onChange={e=>set(s=>{const cur=new Set(s.idsSuppress??[]);if(e.target.checked)cur.add(sg.id);else cur.delete(sg.id);s.idsSuppress=[...cur];})}/> {sg.sid} · {sg.name} <span style={S.pill}>{sg.severity}</span></label>)}</div>}
     <div style={{marginTop:10}}><label><input type="checkbox" checked={Boolean(draft.vpn.wireguard?.enabled)} onChange={e=>set(s=>{s.vpn.wireguard={enabled:e.target.checked,port:s.vpn.wireguard?.port??51820,subnet:s.vpn.wireguard?.subnet??'192.168.2.1/24',peers:s.vpn.wireguard?.peers??[]};})}/> WireGuard VPN server</label>
      {draft.vpn.wireguard?.enabled&&<span style={{marginLeft:8}}>UDP <input style={{...S.input,width:70}} value={draft.vpn.wireguard.port} onChange={e=>set(s=>{s.vpn.wireguard!.port=Number(e.target.value)||51820;})}/> clients <input style={{...S.input,width:130}} value={draft.vpn.wireguard.subnet} onChange={e=>set(s=>{s.vpn.wireguard!.subnet=e.target.value;})}/> <button style={S.btn} onClick={()=>set(s=>{const c=s.vpn.wireguard!;const base=c.subnet.split('/')[0].split('.').map(Number);base[3]+=c.peers.length+1;c.peers.push({name:`Client ${c.peers.length+1}`,ip:base.join('.')});})}>+ Client ({draft.vpn.wireguard.peers.length})</button>{draft.vpn.wireguard.peers.map((p,i)=><span key={i} style={{marginLeft:6}}><input style={{...S.input,width:90}} value={p.name} onChange={e=>set(s=>{s.vpn.wireguard!.peers[i].name=e.target.value;})}/> <input style={{...S.input,width:110}} value={p.ip} onChange={e=>set(s=>{s.vpn.wireguard!.peers[i].ip=e.target.value;})}/></span>)}</span>}</div>
     <div style={{marginTop:10}}><label><input type="checkbox" checked={draft.vpn.teleport} onChange={e=>set(s=>{s.vpn.teleport=e.target.checked;})}/> Teleport (one-click remote access)</label></div>
     <div style={{marginTop:10}}><button style={S.btn} onClick={()=>set(s=>{s.vpn.siteToSite.push({name:`Site ${s.vpn.siteToSite.length+1}`,peer:'',remoteSubnets:[],enabled:true});})}>+ Site-to-site VPN</button> {draft.vpn.siteToSite.map((v,i)=><div key={i} style={{marginTop:6,display:'flex',gap:6,flexWrap:'wrap',alignItems:'center'}}><input style={{...S.input,width:110}} value={v.name} onChange={e=>set(s=>{s.vpn.siteToSite[i].name=e.target.value;})}/> peer <input style={{...S.input,width:120}} placeholder="public IP" value={v.peer} onChange={e=>set(s=>{s.vpn.siteToSite[i].peer=e.target.value;})}/> key <input style={{...S.input,width:120}} type="password" placeholder="pre-shared key" value={v.psk??''} onChange={e=>set(s=>{s.vpn.siteToSite[i].psk=e.target.value;})}/> remote <input style={{...S.input,width:170}} placeholder="10.2.0.0/16, …" value={v.remoteSubnets.join(', ')} onChange={e=>set(s=>{s.vpn.siteToSite[i].remoteSubnets=e.target.value.split(/[ ,]+/).filter(Boolean);})}/><label><input type="checkbox" checked={v.enabled} onChange={e=>set(s=>{s.vpn.siteToSite[i].enabled=e.target.checked;})}/> on</label></div>)}</div></Card></>}

   {tab==='internet'&&<Card title="Internet">
    {(['wan1','wan2'] as const).map(k=>{const w=draft.wan[k];const cand=[...wanPorts(gw),...ports(gw).filter(p=>!wanPorts(gw).includes(p))];
     return <div key={k} style={{borderBottom:`1px solid ${LINE}`,padding:'8px 0'}}><div style={S.bar}><strong>{k==='wan1'?'Primary (WAN1)':'Secondary (WAN2)'}</strong>
      {k==='wan2'&&<label><input type="checkbox" checked={Boolean(w)} onChange={e=>set(s=>{if(e.target.checked)s.wan.wan2={port:cand.find(p=>p!==s.wan.wan1.port)!,mode:'dhcp',name:'Internet 2'};else delete s.wan.wan2;})}/> Enabled</label>}</div>
      {w&&<div style={{display:'flex',gap:8,flexWrap:'wrap',alignItems:'center'}}>
       <select style={S.input} value={w.port} onChange={e=>set(s=>{s.wan[k]!.port=e.target.value;})}>{cand.map(p=><option key={p} value={p}>{unifiPortName(gw,p)}</option>)}</select>
       <select style={S.input} value={w.mode} onChange={e=>set(s=>{s.wan[k]!.mode=e.target.value as 'dhcp';})}><option value="dhcp">DHCP</option><option value="static">Static IP</option><option value="pppoe">PPPoE</option></select>
       {w.mode==='static'&&<>{(['ip','mask','gw'] as const).map(f=><input key={f} style={{...S.input,width:120}} placeholder={f==='gw'?'gateway':f} value={w[f]??''} onChange={e=>set(s=>{s.wan[k]![f]=e.target.value;})}/>)}</>}
       {w.mode==='pppoe'&&<><input style={{...S.input,width:140}} placeholder="PPPoE username" value={w.pppoe?.user??''} onChange={e=>set(s=>{s.wan[k]!.pppoe={...(s.wan[k]!.pppoe??{user:'',password:''}),user:e.target.value};})}/><input style={{...S.input,width:120}} type="password" placeholder="password" value={w.pppoe?.password??''} onChange={e=>set(s=>{s.wan[k]!.pppoe={...(s.wan[k]!.pppoe??{user:'',password:''}),password:e.target.value};})}/><input style={{...S.input,width:80}} placeholder="VLAN" value={w.pppoe?.vlan??''} onChange={e=>set(s=>{s.wan[k]!.pppoe={...(s.wan[k]!.pppoe??{user:'',password:''}),vlan:Number(e.target.value)||undefined};})}/></>}</div>}</div>;})}
    {draft.wan.wan2&&<div style={{marginTop:10}}>WAN mode <select style={S.input} value={draft.wan.mode} onChange={e=>set(s=>{s.wan.mode=e.target.value as 'failover';})}><option value="failover">Failover only</option><option value="load-balance">Load balance</option></select></div>}
    <div style={{marginTop:10}}><strong>Shadow Mode (gateway HA)</strong>{(()=>{const twins=board.devices.filter(x=>x.id!==gw.id&&x.modelKey===gw.modelKey);return twins.length?<span style={{marginLeft:8}}><select style={S.input} value={draft.ha?.peer??''} onChange={e=>set(s=>{if(!e.target.value)delete s.ha;else s.ha={peer:e.target.value,port:s.ha?.port??ports(gw).at(-1)!};})}><option value="">Off</option>{twins.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>{draft.ha&&<> via <select style={S.input} value={draft.ha.port} onChange={e=>set(s=>{s.ha!.port=e.target.value;})}>{ports(gw).map(p=><option key={p} value={p}>{unifiPortName(gw,p)}</option>)}</select></>}</span>:<span style={{color:MUTED,marginLeft:8}}>needs a second {String(gw.modelKey).toUpperCase()} in the lab</span>;})()}</div>
    <div style={{marginTop:10}}><label><input type="checkbox" checked={draft.natLoopback!==false} onChange={e=>set(s=>{s.natLoopback=e.target.checked;})}/> NAT loopback (reach port forwards via the public IP from inside)</label></div>
    <div style={{marginTop:10}}>DNS servers <input style={{...S.input,width:220}} placeholder="1.1.1.1, 8.8.8.8" value={(draft.dns??[]).join(', ')} onChange={e=>set(s=>{s.dns=e.target.value.split(/[ ,]+/).filter(Boolean);})}/></div></Card>}
  </main></div>;
}
function NetRow({n,def,onChange,onDelete}:{n:UNetwork;def:boolean;onChange:(n:UNetwork)=>void;onDelete:()=>void}){
 const up=(f:(x:UNetwork)=>void)=>{const x=structuredClone(n);f(x);onChange(x);};
 return <tr><td style={S.td}><input style={S.input} value={n.name} onChange={e=>up(x=>{x.name=e.target.value;})}/></td>
  <td style={S.td}><input style={{...S.input,width:60}} value={n.vlan} disabled={def} onChange={e=>up(x=>{x.vlan=Number(e.target.value)||1;})}/></td>
  <td style={S.td}><input style={{...S.input,width:140}} value={n.subnet} onChange={e=>up(x=>{x.subnet=e.target.value;})}/></td>
  <td style={S.td}><select style={S.input} value={n.purpose} onChange={e=>up(x=>{x.purpose=e.target.value as UNetwork['purpose'];x.zone=x.purpose==='guest'?'hotspot':'internal';})}><option value="corporate">Standard</option><option value="guest">Guest (Hotspot)</option><option value="iot">IoT</option></select></td>
  <td style={S.td}><label><input type="checkbox" checked={n.dhcp.enabled} onChange={e=>up(x=>{x.dhcp.enabled=e.target.checked;})}/></label> <input style={{...S.input,width:105}} value={n.dhcp.start??''} onChange={e=>up(x=>{x.dhcp.start=e.target.value;})}/> – <input style={{...S.input,width:105}} value={n.dhcp.end??''} onChange={e=>up(x=>{x.dhcp.end=e.target.value;})}/></td>
  <td style={S.td}><input type="checkbox" checked={Boolean(n.isolate)} onChange={e=>up(x=>{x.isolate=e.target.checked;})}/></td>
  <td style={S.td}>{!def&&<button style={S.btn} onClick={onDelete}>Delete</button>}</td></tr>;}
function WifiRow({w,nets,onChange,onDelete}:{w:UWifi;nets:UNetwork[];onChange:(w:UWifi)=>void;onDelete:()=>void}){
 const up=(f:(x:UWifi)=>void)=>{const x=structuredClone(w);f(x);onChange(x);};
 return <tr><td style={S.td}><input style={S.input} value={w.name} onChange={e=>up(x=>{x.name=e.target.value;})}/></td>
  <td style={S.td}><select style={S.input} value={w.network} onChange={e=>up(x=>{x.network=e.target.value;})}>{nets.map(n=><option key={n.id} value={n.id}>{n.name}</option>)}</select></td>
  <td style={S.td}><select style={S.input} value={w.security} onChange={e=>up(x=>{x.security=e.target.value as UWifi['security'];})}><option value="wpa2">WPA2</option><option value="wpa2-wpa3">WPA2/WPA3</option><option value="wpa3">WPA3</option><option value="open">Open</option></select></td>
  <td style={S.td}><input style={{...S.input,width:130}} type="password" value={w.psk??''} disabled={w.security==='open'} onChange={e=>up(x=>{x.psk=e.target.value;})}/></td>
  <td style={S.td}>{(['2.4','5','6'] as const).map(bd=><label key={bd} style={{marginRight:6}}><input type="checkbox" checked={w.bands.includes(bd)} onChange={e=>up(x=>{x.bands=e.target.checked?[...x.bands,bd]:x.bands.filter(y=>y!==bd);if(bd==='6'&&e.target.checked)x.security='wpa3';})}/> {bd}</label>)}</td>
  <td style={S.td}>{([['fastRoaming','Fast Roaming (11r)'],['rrm','11k'],['bssTransition','BSS Transition (11v)'],['bandSteering','Band Steering']] as const).map(([k,l])=><label key={k} style={{marginRight:6}}><input type="checkbox" checked={k==='bandSteering'?w.bandSteering!==false:Boolean(w[k])} onChange={e=>up(x=>{(x as Record<string,unknown>)[k]=e.target.checked;})}/> {l}</label>)}</td>
  <td style={S.td}><input type="checkbox" checked={w.enabled} onChange={e=>up(x=>{x.enabled=e.target.checked;})}/></td><td style={S.td}><button style={S.btn} onClick={onDelete}>Delete</button></td></tr>;}
const PoeSel=({v,onChange}:{v:UPoe;onChange:(v:UPoe)=>void})=><select style={S.input} value={v} onChange={e=>onChange(e.target.value as UPoe)}><option value="auto">PoE+ (auto)</option><option value="pasv24">24V passive</option><option value="passthrough">Passthrough</option><option value="off">Off</option></select>;
export default UnifiController;
