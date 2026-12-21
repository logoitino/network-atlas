import {useMemo,useState} from 'react';
import type {Board,Device} from '../board.ts';
import {ports} from '../board.ts';
import {flavorOf} from '../cli/common.ts';
import {fhrpProtoOf} from '../net/topology.ts';
import type {StandbyGroup} from '../net/types.ts';
import {portStat} from '../portTelemetry.ts';
import {BulkPortPanel} from './BulkPortPanel.tsx';

const STATE:Record<string,{label:string;cls:string}>={up:{label:'up',cls:'ok'},down:{label:'down',cls:'bad'},disabled:{label:'admin down',cls:'off'},notconnect:{label:'not connected',cls:'idle'},off:{label:'powered off',cls:'off'}};

type LogicalRow={key:string;name:string;kind:string;state:'up'|'disabled';detail:string;ip:string;openSvi?:string;openLo?:string};

function logicalInterfacesOf(device:Device):LogicalRow[]{
 const n=(device.net??{}) as NonNullable<Device['net']>&{isis?:{tag?:string};eos?:{nveId?:string;vxlan?:{src?:string;shutdown?:boolean;vlanVni?:Record<string,number>}}};
 const out:LogicalRow[]=[];
 for(const [k,lb] of Object.entries(n.loopbacks??{})){
  const v6=(lb.ipv6?.addresses??[]).map(a=>`${a.addr}/${a.len}`).join(', ');
  const ip=[lb.ip,v6].filter(Boolean).join(' · ');
  out.push({key:`lo:${k}`,name:`Loopback${k}`,kind:'Loopback',state:lb.shutdown?'disabled':'up',detail:lb.description??'Logical router-id / VTEP / BGP source',ip,openLo:k});
 }
 for(const [v,sv] of Object.entries(n.svis??{})){
  const v6=(sv.ipv6?.addresses??[]).map(a=>`${a.addr}/${a.len}`).join(', ');
  const svGlbp=(sv as {glbp?:Record<string,StandbyGroup>}).glbp??{};
  const fhrp=[
   ...Object.values(sv.standby??{}).map(g=>g.ip?`${fhrpProtoOf(device,g).toUpperCase()} ${g.ip}`:''),
   ...Object.values(svGlbp).map(g=>g.ip?`GLBP ${g.ip}`:''),
  ].filter(Boolean).join(', ');
  out.push({key:`svi:${v}`,name:`Vlan${v}`,kind:'SVI',state:sv.shutdown?'disabled':'up',detail:[sv.description,fhrp].filter(Boolean).join(' · ')||`VLAN ${v} switched virtual interface`,ip:[sv.ip,v6].filter(Boolean).join(' · '),openSvi:v});
 }
 const poMembers=new Map<number,{ports:string[];mode:string}>();
 for(const p of ports(device)){
  const cg=n.ifaces?.[p]?.channelGroup;
  if(cg){const cur=poMembers.get(cg.id)??{ports:[],mode:cg.mode};cur.ports.push(portStat({devices:[device],cables:[],racks:[]} as unknown as Board,device,p).name);poMembers.set(cg.id,cur);}
 }
 for(const [id,m] of poMembers){
  const poCfg=(n.portChannels as Record<string,{description?:string;shutdown?:boolean}>|undefined)?.[String(id)];
  out.push({key:`po:${id}`,name:`Port-channel${id}`,kind:`LAG (${m.mode})`,state:poCfg?.shutdown?'disabled':'up',detail:poCfg?.description?`${poCfg.description} · ${m.ports.join(', ')}`:`Members: ${m.ports.join(', ')}`,ip:''});
 }
 for(const t of n.vpn?.ipsec??[]){
  const enc=t.encap==='gre'?'GRE':t.encap==='gre-ipsec'?'GRE over IPsec':t.kind==='vti'?'IPsec VTI':'IPsec policy';
  out.push({key:`tun:${t.name}`,name:t.name,kind:enc,state:t.shutdown?'disabled':'up',detail:`${t.local} → ${t.peer}${t.ospfArea!==undefined?` · OSPF Area ${t.ospfArea}`:''}`,ip:t.tunnelIp?.ip??''});
 }
 const vx=n.eos?.vxlan;
 if(vx&&(vx.src||Object.keys(vx.vlanVni??{}).length>0)){
  const vnis=Object.entries(vx.vlanVni??{}).map(([vl,vni])=>`VLAN ${vl}→VNI ${vni}`).join(', ');
  const vtepName=flavorOf(device)==='eos'?'Vxlan1':`nve${n.eos?.nveId??'1'}`;
  out.push({key:'nve',name:vtepName,kind:'VXLAN VTEP',state:vx.shutdown?'disabled':'up',detail:`Source ${vx.src??'Loopback0'}${vnis?` · ${vnis}`:''}`,ip:''});
 }
 return out;
}

/** All interfaces at a glance (like `show interfaces status` + descriptions + IPs + logical Loopback/SVI/LAG/Tunnel/VXLAN): filter, select several, edit together, or open one. */
export function InterfacesTable({board,device,onOpen,onOpenSvi,onOpenLoopback,onRunCli}:{board:Board;device:Device;onOpen:(port:string)=>void;onOpenSvi?:(vlan:string)=>void;onOpenLoopback?:(lo:string)=>void;onRunCli:(lines:string[])=>void}){
 const [q,setQ]=useState(''),[sel,setSel]=useState<string[]>([]),[only,setOnly]=useState<'all'|'up'|'free'|'down'>('all');
 const rows=useMemo(()=>ports(device).map(p=>{
  const s=portStat(board,device,p),cfg=device.net?.ifaces?.[p],mg=p==='Mgmt0'?(device.net as {mgmt?:{ip?:string;description?:string}}|undefined)?.mgmt:undefined,iseIp=device.modelKey==='cisco-sns-3615'&&p==='Cu2'?device.net?.host?.ip:undefined;
  const v6=(cfg?.ipv6?.addresses??[]).map(a=>`${a.addr}/${a.len}`).join(', ');
  const rawOa=cfg?.ospfArea as number|{pid:number;area:number}|undefined;
  const ospf=typeof rawOa==='number'?rawOa:rawOa?.area;
  const effIp=cfg?.ip??mg?.ip??iseIp;
  return {p,s,desc:cfg?.description??mg?.description??'',ip:[effIp,v6].filter(Boolean).join(' · '),vrf:cfg?.vrf,ospf,sub:Object.keys(cfg?.sub??{}).length};
 }),[board,device]);
 const logicalRows=useMemo(()=>logicalInterfacesOf(device),[device]);
 const shown=rows.filter(r=>(only==='all'||(only==='up'?r.s.state==='up':only==='free'?!r.s.cable:r.s.state==='down'||r.s.state==='disabled'))&&(!q||`${r.s.name} ${r.desc} ${r.ip} ${r.s.mode} ${r.vrf??''}`.toLowerCase().includes(q.toLowerCase())));
 const shownLogical=logicalRows.filter(l=>(only==='all'||(only==='up'?l.state==='up':only==='down'?l.state==='disabled':false))&&(!q||`${l.name} ${l.kind} ${l.detail} ${l.ip}`.toLowerCase().includes(q.toLowerCase())));
 const allOn=shown.length>0&&shown.every(r=>sel.includes(r.p));
 const toggle=(p:string)=>setSel(s=>s.includes(p)?s.filter(x=>x!==p):[...s,p]);
 return <div className="if-table">
  <div className="if-tools"><input aria-label="Filter interfaces" placeholder="Filter by name, description, IP, VLAN, VRF, Loopback, Tunnel…" value={q} onChange={e=>setQ(e.target.value)}/>
   <div className="lg-filters" role="group" aria-label="Interface state filter">{(['all','up','free','down'] as const).map(k=><button key={k} aria-pressed={only===k} onClick={()=>setOnly(k)}>{k==='all'?`All ${rows.length}`:k==='up'?`Up ${rows.filter(r=>r.s.state==='up').length}`:k==='free'?`Free ${rows.filter(r=>!r.s.cable).length}`:`Down ${rows.filter(r=>r.s.state==='down'||r.s.state==='disabled').length}`}</button>)}</div></div>
  {shownLogical.length>0&&<div style={{marginBottom:10}}>
   <h5 style={{margin:'4px 0 6px',fontSize:12}}>Logical &amp; virtual interfaces ({shownLogical.length})</h5>
   <table className="cfg-table if-grid" aria-label="Logical interfaces"><thead><tr><th>Interface</th><th>Status</th><th>Type</th><th>Details</th><th>IP</th></tr></thead>
    <tbody>{shownLogical.map(l=>{const st=STATE[l.state];return <tr key={l.key}>
     <td>{l.openSvi&&onOpenSvi?<button type="button" className="if-link" onClick={()=>onOpenSvi(l.openSvi!)}>{l.name}</button>:l.openLo&&onOpenLoopback?<button type="button" className="if-link" onClick={()=>onOpenLoopback(l.openLo!)}>{l.name}</button>:<strong>{l.name}</strong>}</td>
     <td><span className={`if-st ${st.cls}`}>{st.label}</span></td>
     <td>{l.kind}</td>
     <td className="if-desc">{l.detail}</td>
     <td className="mono">{l.ip||'—'}</td>
    </tr>;})}</tbody></table>
  </div>}
  {sel.length>1&&<BulkPortPanel board={board} device={device} ports={sel} onClear={()=>setSel([])} onRun={lines=>{onRunCli(lines);setSel([]);}}/>}
  <table className="cfg-table if-grid"><thead><tr><th><input type="checkbox" aria-label="Select all shown" checked={allOn} onChange={()=>setSel(allOn?sel.filter(p=>!shown.some(r=>r.p===p)):[...new Set([...sel,...shown.map(r=>r.p)])])}/></th><th>Interface</th><th>Status</th><th>Mode / VLAN</th><th>Speed</th><th>Description</th><th>IP</th></tr></thead>
   <tbody>{shown.map(r=>{const st=STATE[r.s.state]??{label:r.s.state,cls:''};return <tr key={r.p} className={sel.includes(r.p)?'sel':''}>
    <td><input type="checkbox" aria-label={`Select ${r.s.name}`} checked={sel.includes(r.p)} onChange={()=>toggle(r.p)}/></td>
    <td><button className="if-link" onClick={()=>onOpen(r.p)} title={r.s.reason}>{r.s.name.replace(/^TenGigabitEthernet/,'Te').replace(/^GigabitEthernet/,'Gi').replace(/^HundredGigE/,'Hu').replace(/^TwentyFiveGigE/,'Twe').replace(/^FortyGigabitEthernet/,'Fo')}</button></td>
    <td><span className={`if-st ${st.cls}`}>{st.label}</span></td><td>{r.s.mode}{r.sub?` · ${r.sub} sub-if`:''}{r.vrf?` · VRF ${r.vrf}`:''}{r.ospf!==undefined?` · OSPF A${r.ospf}`:''}</td><td>{r.s.state==='up'?r.s.speedLabel:'—'}</td><td className="if-desc">{r.desc||<span className="fine">—</span>}</td><td className="mono">{r.ip||''}</td></tr>;})}
    {!shown.length&&<tr><td colSpan={7} className="fine">No interfaces match.</td></tr>}</tbody></table>
 </div>;
}
