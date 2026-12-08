import {portDisplayName} from '../portNames';
import type {Board,Device} from '../board';
import type {Runtime} from './runtime';
import {etherChannels} from '../net/features';

/** Packet Tracer "Inspect" tool: the live tables a device holds. */
export function InspectPanel({board,device,rt,onClose}:{board:Board;device:Device;rt:Runtime;onClose:()=>void}){
 const arp=rt.arp(board,device.id),mac=device.kind==='switch'?rt.macTable(board,device.id):[],routes=device.kind==='router'||device.kind==='firewall'||device.kind==='switch'?rt.routes(board,device.id):[],ips=rt.ipBrief(board,device.id).filter(r=>r.ip&&r.ip!=='unassigned');
 return <section className="inspect-panel" role="dialog" aria-label={`Inspect ${device.name}`}>
  <header><strong>Inspect · {device.name}</strong><button onClick={onClose} aria-label="Close inspect">×</button></header>
  <div className="inspect-body">
   <h5>IP addresses</h5>
   {ips.length?<table><tbody>{ips.map(r=><tr key={r.iface}><td>{r.iface}</td><td>{r.ip}</td><td className={r.status==='up'?'ok':'bad'}>{r.status}/{r.protocol}</td></tr>)}</tbody></table>:<p className="fine">No IP addresses configured.</p>}
   <h5>ARP table</h5>
   {arp.length?<table><thead><tr><th>IP</th><th>MAC</th><th>Interface</th></tr></thead><tbody>{arp.map(a=><tr key={a.ip+a.iface}><td>{a.ip}</td><td className="mono">{a.mac}</td><td>{a.iface}</td></tr>)}</tbody></table>:<p className="fine">Empty — send traffic (ping) to populate it.</p>}
   {device.kind==='switch'&&<><h5>MAC table</h5>{mac.length?<table><thead><tr><th>VLAN</th><th>MAC</th><th>Port</th></tr></thead><tbody>{mac.map(m=><tr key={m.vlan+m.mac}><td>{m.vlan}</td><td className="mono">{m.mac}</td><td>{portDisplayName(device,m.port)}</td></tr>)}</tbody></table>:<p className="fine">No addresses learned yet.</p>}</>}
   {(()=>{const ec=etherChannels(board,device.id);return ec.length>0&&<><h5>EtherChannel</h5><table><tbody>{ec.map(e=><tr key={e.id}><td>Po{e.id}</td><td>{e.protocol}</td><td className={e.up?'ok':'bad'}>{e.up?'up':'down'}</td><td>{e.members.map(m=>`${m.name}(${m.state})`).join(' ')}</td></tr>)}</tbody></table></>;})()}
   {(()=>{const n=rt.natTranslations(board,device.id);return n.length>0&&<><h5>NAT translations</h5><table><thead><tr><th>Inside local</th><th>Inside global</th><th>Outside</th></tr></thead><tbody>{n.slice(0,12).map((x,i)=><tr key={i}><td>{x.insideLocal}</td><td>{x.insideGlobal}</td><td>{x.outsideGlobal}</td></tr>)}</tbody></table></>;})()}
   {(()=>{const h=rt.aclHits(board,device.id);return h.length>0&&<><h5>ACL matches</h5><table><tbody>{h.map((x,i)=><tr key={i}><td>{x.acl}</td><td>{x.seq}</td><td>{x.hits} matches</td></tr>)}</tbody></table></>;})()}
   {(()=>{const ps=rt.portSecurity(board,device.id);return ps.length>0&&<><h5>Port security</h5><table><tbody>{ps.map(x=><tr key={x.port}><td>{portDisplayName(device,x.port)}</td><td>{x.current}/{x.max} MACs</td><td className={x.errDisabled?'bad':''}>{x.errDisabled?'err-disabled':x.action}</td><td>{x.violations} violations</td></tr>)}</tbody></table></>;})()}
   {routes.length>0&&<><h5>Routing table</h5><table><thead><tr><th/><th>Network</th><th>Via</th><th>AD/Metric</th></tr></thead><tbody>{routes.map((r,i)=><tr key={i}><td>{r.code}</td><td>{r.prefix}/{r.mask.split('.').reduce((a,o)=>a+Number(o).toString(2).split('1').length-1,0)}</td><td>{r.nextHop??r.iface??''}</td><td>{r.ad}/{r.metric}</td></tr>)}</tbody></table></>}
   {(()=>{const l=rt.logs?.(board,device.id)??[];return l.length>0&&<><h5>Log</h5><pre className="inspect-log">{l.slice(-8).join('\n')}</pre></>;})()}
  </div>
 </section>;
}
