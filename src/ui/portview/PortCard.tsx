/* v40 pro-grade port card: one component for the 2D/rack/3D/diagram hover tip (mode 'tip'), a pinned floating card ('pinned')
   and the inspector deep dive ('deep'). Layout follows the vendor port views (Catalyst Center / CloudVision / Meraki):
   header with the real port name, description and status chip (+ reason), a close-up of the jack on its faceplate with live
   LEDs and the plugged connector, then Link · Switching · PoE · Optics · Neighbor · Counters, and quick actions. */
import {tdrReading} from '../../net/portDetail';
import {useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react';
import type {Board,Device} from '../../board';
import {at} from '../../board';
import type {NetRuntime} from '../../net/types';
import {JackZoom} from '../../Faceplate';
import {portView,statusChip,type PortView,type Reading} from '../../portView';
import {fmtCount,fmtRate,fmtMac} from '../../portTelemetry';
const fmtMacC=(m:string)=>fmtMac(m,'cisco');
/** Human speed from any engine form ('10G', '25000', '100M', '10 Gb/s', 'auto'). */
export function humanSpeed(s:string):string{const t=String(s).trim();let m:RegExpMatchArray|null;if((m=/^(\d+(?:\.\d+)?)\s*G(?:b\/s|bps)?$/i.exec(t)))return `${m[1]} Gb/s`;if((m=/^(\d+(?:\.\d+)?)\s*M(?:b\/s|bps)?$/i.exec(t)))return `${m[1]} Mb/s`;if(/^\d+$/.test(t)){const n=+t;return n>=1000?`${n/1000} Gb/s`:`${n} Mb/s`;}return t;}
import {runWiremap,certifyCopper} from '../../tools/instruments/copper';
import {WhyChips} from '../LearnPath';
import {whyForPort} from '../../learn/why';
/** the learner's level (Learn ▸ level / start screen) sets how deep the Why? explanations go */
const learnerLevel=():'beginner'|'intermediate'|'expert'=>{try{const v=localStorage.getItem('network-atlas-level');return v==='intermediate'||v==='expert'?v:'beginner';}catch{return 'beginner';}};
import './portcard.css';
import type {ReactNode} from 'react';
import {ProTip} from '../studio/ProTip';
/** Handbook topic words for a port: media, connector, mode, PoE, optic. */
const portTopic=(v:PortView)=>[v.phy?.media,v.phy?.connector,(v as {switching?:{mode?:string}}).switching?.mode,(v as {poe?:unknown}).poe?'poe':'',v.transceiver?'optic':''].filter(Boolean).join(' ');

export type PortAction={kind:'shut'|'noshut'|'vlan'|'cabletest'|'locate'|'cli';device:string;port:string;vlan?:number};
export type PortCardMode='tip'|'pinned'|'deep';

// ───────────────────────────── pinned cards (module store; Builder mounts <PinnedPortCards/> once)
type Pin={device:string;port:string};
let pins:Pin[]=[];const subs=new Set<()=>void>();
const emit=()=>{for(const f of subs)f();};
export const pinPort=(device:string,port:string)=>{if(!pins.some(p=>p.device===device&&p.port===port)){pins=[...pins,{device,port}].slice(-3);emit();}};
export const unpinPort=(device:string,port:string)=>{pins=pins.filter(p=>!(p.device===device&&p.port===port));emit();};
export const pinnedPorts=()=>pins;
const subscribe=(f:()=>void)=>{subs.add(f);return()=>{subs.delete(f);};};
/** v46: listen to pin / unpin (the 3D views ease the camera back when the card they flew to closes). */
export const onPinsChange=subscribe;

/** Dispatches a quick action: the host's handler when given, else a window event `atlas:port-action` (detail = PortAction). */
function fire(a:PortAction,on?:(a:PortAction)=>void){if(on)on(a);else if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('atlas:port-action',{detail:a}));}

/** Smart placement: the card never covers its port — it prefers above, then below, right, left of the anchor rect, and is
    clamped into the container. Returns the top-left corner in container coordinates. */
export function placeCard(anchor:{x:number;y:number;w:number;h:number},size:{w:number;h:number},box:{w:number;h:number},gap=10):{left:number;top:number;side:'above'|'below'|'right'|'left';fit:boolean}{
 const clampX=(x:number)=>Math.max(4,Math.min(box.w-size.w-4,x)),clampY=(y:number)=>Math.max(4,Math.min(box.h-size.h-4,y));
 const cx=anchor.x+anchor.w/2,cy=anchor.y+anchor.h/2;
 if(anchor.y-gap-size.h>=4)return {left:clampX(cx-size.w/2),top:anchor.y-gap-size.h,side:'above',fit:true};
 if(anchor.y+anchor.h+gap+size.h<=box.h-4)return {left:clampX(cx-size.w/2),top:anchor.y+anchor.h+gap,side:'below',fit:true};
 if(anchor.x+anchor.w+gap+size.w<=box.w-4)return {left:anchor.x+anchor.w+gap,top:clampY(cy-size.h/2),side:'right',fit:true};
 if(anchor.x-gap-size.w>=4)return {left:anchor.x-gap-size.w,top:clampY(cy-size.h/2),side:'left',fit:true};
 return {left:clampX(cx-size.w/2),top:clampY(anchor.y+anchor.h+gap),side:'below',fit:false};
}

function Spark({h}:{h:PortView['history']}){
 if(h.length<2)return <svg className="pc-spark" viewBox="0 0 100 24" aria-hidden="true"><line x1="0" y1="23" x2="100" y2="23"/></svg>;
 const max=Math.max(1,...h.map(x=>Math.max(x.inBps,x.outBps))),pt=(k:'inBps'|'outBps')=>h.map((x,i)=>`${(i/(h.length-1)*100).toFixed(1)},${(23-x[k]/max*21).toFixed(1)}`).join(' ');
 return <svg className="pc-spark" viewBox="0 0 100 24" aria-label="Traffic history"><polyline className="in" points={pt('inBps')}/><polyline className="out" points={pt('outBps')}/></svg>;
}
/** DOM bar: low alarm | low warn | normal | high warn | high alarm zones with the reading's needle (SFF-8472 flags). */
export function DomBar({r,label}:{r:Reading;label:string}){
 const lo=Math.min(r.lowAlarm-(r.highAlarm-r.lowAlarm)*.15,r.value),hi=Math.max(r.highAlarm+(r.highAlarm-r.lowAlarm)*.15,r.value),pc=(v:number)=>`${((v-lo)/(hi-lo)*100).toFixed(1)}%`;
 const los=r.unit==='dBm'&&r.value<=-30,tone=los||r.flag==='--'||r.flag==='++'?'alarm':r.flag?'warn':'ok';
 return <div className={`pc-dom ${tone}`} title={`${label}: ${r.value} ${r.unit} · warn ${r.lowWarn}…${r.highWarn} · alarm ${r.lowAlarm}…${r.highAlarm}`}>
  <span className="pc-dom-l">{label}</span>
  <span className="pc-dom-track"><i className="za" style={{left:0,width:pc(r.lowAlarm)}}/><i className="zw" style={{left:pc(r.lowAlarm),width:`calc(${pc(r.lowWarn)} - ${pc(r.lowAlarm)})`}}/><i className="zw" style={{left:pc(r.highWarn),width:`calc(${pc(r.highAlarm)} - ${pc(r.highWarn)})`}}/><i className="za" style={{left:pc(r.highAlarm),right:0}}/><b style={{left:pc(los?lo:r.value)}}/></span>
  <span className="pc-dom-v">{los?'LOS':`${r.value} ${r.unit}`}{r.flag&&!los?<em>{r.flag}</em>:null}</span>
 </div>;
}
function Led({l}:{l:PortView['leds'][number]}){return <span className="pc-led" title={l.pattern.meaning}><i style={{background:l.hex,...(l.pattern.hz>0?{animationDuration:`${(1/l.pattern.hz).toFixed(3)}s`}:{})}} className={l.pattern.hz>0?'blink':''}/>{l.name}<small>{l.pattern.meaning}</small></span>;}
const Row=({k,v,warn}:{k:string;v:React.ReactNode;warn?:boolean})=>v===undefined||v===''||v===null?null:<><dt>{k}</dt><dd className={warn?'warn':undefined}>{v}</dd></>;

/** v46 headline: the port's state as one plain sentence (Apple-style hierarchy — state first, details on demand). */
export function headline(v:PortView):string{const o=v.status.oper,sp=Number(v.phy?.negotiated?.speed)||Number(v.stat?.speed)||0,dx=v.phy?.negotiated?.duplex;
 const rate=sp?(sp>=1000?`${sp/1000} Gb/s`:`${sp} Mb/s`):'';
 if(o==='up')return `Connected${rate?` · ${rate}`:''}${dx&&dx!=='—'?` ${dx} duplex`:''}`;
 if(o==='err-disabled')return `Shut down by the switch${v.status.errDisabled?` — ${String(v.status.errDisabled.cause).replace(/-/g,' ')}`:''}`;
 if(o==='disabled')return v.status.admin==='down'?'Shut down (administratively)':'Disabled';
 if(o==='notconnect')return v.phy?.cable?'Cable in, no link':'Nothing connected';
 if(o==='off')return 'No power';return 'No link';}
/** v46: the one action that matters for this state (the rest stay one tap away, visually quiet). */
export function primaryAction(v:PortView):PortAction['kind']|undefined{const a=v.actions,o=v.status.oper;
 if((o==='err-disabled'||o==='disabled')&&a.noShut)return 'noshut';
 if((o==='notconnect'||o==='down')&&v.phy?.cable&&a.cableTest)return 'cabletest';
 if(o==='up'&&a.locate)return 'locate';
 return a.cli?'cli':undefined;}
function Header({v,device,mode,onPin,onClose,board}:{v:PortView;device:Device;mode:PortCardMode;onPin?:()=>void;onClose?:()=>void;board?:Board}){
 const chip=statusChip(v);
 return <header className="pc-head">
  {/* full interface name first (as `show interfaces` prints it), the short form beside it */}
  <div className="pc-title"><strong className="mono">{v.longName.split(' · ')[0]}</strong>{v.longName.split(' · ')[0]!==v.shortName&&<span className="pc-long mono">{v.shortName}</span>}<span className={`pc-chip ${chip.tone}`}>{chip.text}</span></div>
  <div className="pc-sub">{device.name} · {v.modelLabel}{v.description?<> · <i>“{v.description}”</i></>:null}</div>
  {mode!=='tip'&&<div className={`pc-headline ${chip.tone}`} role="status">{headline(v)}</div> /* v46: the state, in words, first */}
  {v.status.oper!=='up'&&v.status.oper!=='notconnect'&&<div className={`pc-reason ${chip.tone}`}>{v.status.errDisabled?`err-disabled (${v.status.errDisabled.cause}) — `:''}{v.status.reason}</div>}
  {mode!=='tip'&&board&&<div className="pc-why"><WhyChips items={whyForPort(board,device.id,v.port,learnerLevel())} level={learnerLevel()}/></div> /* v40: learn's Why layer explains this port */}
  {mode==='pinned'&&<button type="button" className="pc-x" onClick={onClose??onPin} aria-label="Close port card" title="Close (Esc)">✕</button>}
 </header>;
}

function Body({v,board,device,compact}:{v:PortView;board:Board;device:Device;compact:boolean}){
 const up=v.status.oper==='up',x=v.transceiver,dom=x?.dom,sw=v.switching,stp=v.stp?.perVlan?.[0],poe=v.poe,nb=v.neighbor,c=v.counters,ph=v.phy;
 const negTxt=up?`${humanSpeed(v.phy.negotiated.speed)} · ${v.phy.negotiated.duplex}-duplex`:'—',cfgTxt=`${ph.configured.speed} / ${ph.configured.duplex}`;
 const errs=c.crc+c.runts+c.giants+c.inErrors+c.outErrors;
 return <div className="pc-body">
  <div className="pc-zoom"><JackZoom board={board} device={device} port={v.port} width={compact?150:200}/><div className="pc-leds">{v.leds.map(l=><Led key={l.name} l={l}/>)}</div></div>
  <section className="pc-sec" data-k="link"><h5>Link</h5><dl>
   <Row k="Speed / duplex" v={<>{negTxt}{ph.configured.speed!=='auto'||ph.configured.duplex!=='auto'?<small> (configured {cfgTxt})</small>:<small> (auto)</small>}</>}/>
   <Row k="Media" v={ph.media}/>{!compact&&<Row k="Connector" v={ph.connector}/>}
   {ph.mdix&&ph.mdix!=='n/a'&&<Row k="Auto-MDIX" v={`${ph.mdix}${ph.mdixOper?` (oper ${ph.mdixOper})`:''}`}/>}
   <Row k="MTU" v={`${v.hw.mtu} bytes`}/>{ph.fec&&v.maxRateMbps>=25000&&<Row k="FEC" v={`${ph.fec.mode}${ph.fec.configured!=='auto'?` (cfg ${ph.fec.configured})`:''}`}/>}
   {ph.breakout&&<Row k="Breakout" v={ph.breakout}/>}{ph.negotiated.detail&&<Row k="Negotiation" v={ph.negotiated.detail} warn/>}
   {ph.cable&&<Row k="Cable" v={`${ph.cable.type}${ph.cable.lengthM?` · ${ph.cable.lengthM} m`:''}`}/>}
  </dl></section>
  {(v as {ha?:{role:string}}).ha&&<section className="pc-sec" data-k="ha"><h5>High availability</h5><dl><Row k="Role" v={(v as {ha?:{role:string}}).ha!.role}/></dl></section>}
  {sw&&!(v.ipv4?.length||(!sw.mode.includes('trunk')&&sw.accessVlan===undefined))&&<section className="pc-sec" data-k="sw"><h5>Switching</h5><dl>
   <Row k="Mode" v={sw.mode}/>{sw.accessVlan!==undefined&&<Row k="Access VLAN" v={sw.accessVlan}/>}{sw.voiceVlan!==undefined&&<Row k="Voice VLAN" v={sw.voiceVlan}/>}
   {sw.native!==undefined&&<Row k="Native VLAN" v={sw.native}/>}{sw.allowed&&<Row k="Allowed" v={sw.allowed}/>}{sw.channel&&<Row k="Channel" v={`Po${sw.channel.id} · ${sw.channel.protocol} · ${sw.channel.state}`}/>}
   {stp&&<Row k="STP" v={`${stp.role} · ${stp.state} · cost ${stp.cost}${v.stp?.portfast?' · portfast':''}${v.stp?.bpduguard?' · BPDU guard':''}`} warn={stp.state==='blocking'}/>}
   {!stp&&v.stp&&(v.stp.portfast||v.stp.bpduguard)&&<Row k="STP" v={`${v.stp.portfast?'portfast':''}${v.stp.bpduguard?' · BPDU guard':''}`}/>}
   {v.portSecurity&&<Row k="Port security" v={`${v.portSecurity.status} · ${v.portSecurity.current}/${v.portSecurity.max} MAC · ${v.portSecurity.mode}${v.portSecurity.violations?` · ${v.portSecurity.violations} violations`:''}`} warn={v.portSecurity.violations>0}/>}
  </dl></section>}
  {v.ipv4?.length?<section className="pc-sec" data-k="l3"><h5>Layer 3</h5><dl>{v.ipv4.map(a=><Row key={a.ip} k="IPv4" v={`${a.ip}/${a.prefix}`}/>)}{v.ipv6?.map(a=><Row key={a.addr} k="IPv6" v={`${a.addr}/${a.len}`}/>)}</dl></section>:null}
  {poe&&<section className="pc-sec" data-k="poe"><h5>PoE</h5><dl>
   <Row k="Status" v={`${poe.oper}${poe.device?` → ${poe.device}`:''}${poe.cls!==undefined?` · class ${poe.cls}`:''}`} warn={poe.oper==='faulty'}/>
   <Row k="Power" v={`${poe.consumedW} W used · ${poe.allocatedW} W allocated · max ${poe.maxW} W (${poe.standard})`}/>
   <Row k="Switch budget" v={<span className="pc-bud"><span className="util"><span style={{width:`${Math.min(100,poe.switchBudget.usedW/Math.max(1,poe.switchBudget.totalW)*100)}%`}}/></span>{poe.switchBudget.usedW} / {poe.switchBudget.totalW} W</span>}/>
  </dl></section>}
  {x&&<section className="pc-sec" data-k="optics"><h5>Transceiver</h5>{x.present?<><dl>
   <Row k="Type" v={x.type}/><Row k="Vendor · PN" v={<span className="mono">{x.vendor} · {x.pn}</span>}/>
   {x.formFactor&&<Row k="Module" v={`${x.formFactor} · ${x.connector}${x.powerW!==undefined?` · ${x.powerW} W`:''}${x.fec&&x.fec!=='none'?` · FEC ${x.fec}`:''}`}/>}
   {x.breakout&&!compact&&<Row k="Breakout" v={x.breakout}/>}
   {x.coding&&x.coding.level!=='ok'&&<Row k="Vendor coding" v={<span>{x.coding.reason}{x.coding.override&&!compact?<><br/><span className="mono">{x.coding.override.split('\n')[0]}</span></>:null}</span>} warn/>}{!compact&&<Row k="Serial · rev" v={<span className="mono">{x.sn} · {x.rev}</span>}/>}
   <Row k="Wavelength · reach" v={`${x.wavelengthNm?`${x.wavelengthNm} nm`:'copper'}${x.reachM?` · ${x.reachM>=1000?`${x.reachM/1000} km`:`${x.reachM} m`}`:''}`}/>
  </dl>{dom?.supported&&<div className="pc-doms">
   {dom.rxPower&&<DomBar r={dom.rxPower} label="Rx"/>}{dom.txPower&&<DomBar r={dom.txPower} label="Tx"/>}
   {!compact&&<><DomBar r={dom.temperature} label="Temp"/><DomBar r={dom.voltage} label="Vcc"/>{dom.bias&&<DomBar r={dom.bias} label="Bias"/>}</>}
   {!compact&&dom.lanes.length>1&&<table className="pc-lanes"><thead><tr><th>Lane</th><th>Tx dBm</th><th>Rx dBm</th><th>Bias mA</th></tr></thead><tbody>{dom.lanes.map(l=><tr key={l.lane}><td>{l.lane}</td><td>{l.txPowerDbm}</td><td className={l.rxPowerDbm<=-30?'warn':''}>{l.rxPowerDbm<=-30?'LOS':l.rxPowerDbm}</td><td>{l.txBiasMa}</td></tr>)}</tbody></table>}
  </div>}{dom?.rxPower&&(()=>{const r=dom.rxPower!,los=r.value<=-30;const t=los?'Loss of signal — check the far-end optic, the cable and its polarity':r.flag==='-'||r.flag==='--'?'Low receive light — clean the connectors, check bends and the link budget':r.flag==='+'||r.flag==='++'?'Receive overload — add an attenuator (short single-mode run)':'All readings within thresholds';return <p className={`pc-domnote${los||r.flag?' warn':''}`}>{t}</p>;})()}</>:<p className="pc-empty">Empty cage — no transceiver seated</p>}</section>}
  <section className="pc-sec" data-k="nb"><h5>Neighbor</h5>{nb?<dl>
   <Row k={nb.protocol} v={<b>{nb.systemName}</b>}/><Row k="Port ID" v={<span className="mono">{nb.portId}{nb.portDescription?` (“${nb.portDescription}”)`:''}</span>}/>
   <Row k="Platform" v={nb.platform}/>{nb.mgmtIp&&<Row k="Mgmt IP" v={<span className="mono">{nb.mgmtIp}</span>}/>}<Row k="Capabilities" v={nb.capabilities.join(', ')}/>
   {!compact&&nb.nativeVlan!==undefined&&<Row k="Native VLAN" v={nb.nativeVlan}/>}{!compact&&<Row k="Hold time" v={`${nb.ttlS} s`}/>}
  </dl>:<p className="pc-empty">{up?'No LLDP/CDP neighbor (the far end does not run LLDP)':'No neighbor — link is not up'}</p>}
   {!compact&&device.kind==='switch'&&<><h5 className="pc-h2">MAC addresses on this port</h5>{v.macs.length?<table className="pc-lanes pc-macs"><thead><tr><th>VLAN</th><th>MAC</th><th>Type</th></tr></thead><tbody>{v.macs.map(m=><tr key={m.mac+m.vlan}><td>{m.vlan}</td><td className="mono">{fmtMacC(m.mac)}</td><td>{m.type}</td></tr>)}</tbody></table>:<p className="pc-empty">None learned</p>}</>}</section>
  <section className="pc-sec" data-k="counters"><h5>Counters</h5>
   <div className="pc-rates"><span className="in">▼ {fmtRate(c.inputRateBps)}</span><span className="out">▲ {fmtRate(c.outputRateBps)}</span><span className="ld">load {Math.round(Math.max(c.load.rx,c.load.tx)/255*100)}%</span><Spark h={v.history}/></div>
   <dl>
    <Row k="Errors" v={errs?`CRC ${fmtCount(c.crc)} · runts ${c.runts} · giants ${c.giants} · in ${fmtCount(c.inErrors)} · out ${c.outErrors}`:'none'} warn={errs>0}/>
    <Row k="Drops" v={`in ${fmtCount(c.inDrops)} · out ${fmtCount(c.outDrops)}`} warn={c.inDrops+c.outDrops>0}/>
    {!compact&&<><Row k="Packets" v={`in ${fmtCount(c.inPackets)} · out ${fmtCount(c.outPackets)}`}/><Row k="Bcast · mcast" v={`${fmtCount(c.broadcasts)} · ${fmtCount(c.multicasts)}`}/></>}
    <Row k="Last input · output" v={`${c.lastInput} · ${c.lastOutput}`}/><Row k="Last change" v={`${v.flaps.lastChange}${v.flaps.count?` · ${v.flaps.count} flap${v.flaps.count===1?'':'s'}`:''}`}/>
   </dl></section>
 </div>;
}

/** Compact hover body: the `show interfaces status` line, the jack close-up with LEDs, then one line per area. */
function TipBody({v,board,device}:{v:PortView;board:Board;device:Device}){
 const up=v.status.oper==='up',x=v.transceiver,dom=x?.dom,sw=v.switching,stp=v.stp?.perVlan?.[0],poe=v.poe,nb=v.neighbor,c=v.counters,ph=v.phy;
 const routed=Boolean(v.ipv4?.length)||/routed/i.test(sw?.mode??'')||(sw!==undefined&&!sw.mode.includes('trunk')&&sw.accessVlan===undefined);
 const vlan=routed?'routed':sw?(sw.mode.includes('trunk')?'trunk':String(sw.accessVlan??'')):'—';
 const short=(sp:string)=>humanSpeed(sp).replace(/ Gb\/s/,'G').replace(/ Mb\/s/,'M');
 const auto=ph.configured.speed==='auto',status=`${statusChip(v).text} · ${vlan} · ${up?`${auto?'a-':''}${ph.negotiated.duplex}`:'auto'} · ${up?`${auto?'a-':''}${short(ph.negotiated.speed)}`:'auto'} · ${ph.media}`;
 const errs=c.crc+c.runts+c.giants+c.inErrors+c.outErrors;
 return <div className="pc-body">
  <div className="pc-status mono" title="show interfaces status: Status · Vlan · Duplex · Speed · Type">{status}</div>
  <div className="pc-zoom"><JackZoom board={board} device={device} port={v.port} width={150}/><div className="pc-leds">{v.leds.map(l=><Led key={l.name} l={l}/>)}</div></div>
  <dl className="pc-tipgrid">
   <Row k="Link" v={up?`${humanSpeed(ph.negotiated.speed)} ${ph.negotiated.duplex}-duplex (${auto?'auto':'forced'})`:`${statusChip(v).text} · ${ph.configured.speed}/${ph.configured.duplex}`}/>
   {v.combo&&<Row k="Combo" v={`shared media: RJ-45 or SFP (active: ${v.phy.cable?(/fiber|om|os2|lc/i.test(v.phy.cable.type)?'SFP':'RJ-45'):'auto'})`}/>}
   {(v as {ha?:{role:string}}).ha&&<Row k="HA" v={(v as {ha?:{role:string}}).ha!.role}/>}
   {sw&&!routed&&<Row k={sw.mode.includes('trunk')?'Trunk':'Access'} v={sw.mode.includes('trunk')?`native ${sw.native??1} · allowed ${sw.allowed??'all'}`:`VLAN ${sw.accessVlan}${sw.voiceVlan?` · voice ${sw.voiceVlan}`:''}`}/>}
   {stp&&!routed&&<Row k="STP" v={`${stp.role} · ${stp.state}${v.stp?.portfast?' · portfast':''}`} warn={stp.state==='blocking'}/>}
   {v.ipv4?.length?<Row k="IPv4" v={v.ipv4.map(a=>`${a.ip}/${a.prefix}`).join(', ')}/>:null}
   <Row k={v.maxRateMbps>=25000?'MTU · FEC':'MTU'} v={`${v.hw.mtu}${ph.fec&&v.maxRateMbps>=25000?` · ${ph.fec.mode}`:''}${ph.mdix&&ph.mdix!=='n/a'&&ph.mdix!=='off'?` · MDIX ${ph.mdixOper??ph.mdix}`:''}`}/>
   {ph.cable&&<Row k="Cable" v={`${ph.cable.type||'patch cord'}${ph.cable.lengthM?` · ${ph.cable.lengthM} m`:''}`}/>}
   {poe&&<Row k="PoE" v={`${poe.oper}${poe.cls!==undefined?` · class ${poe.cls}`:''} · ${poe.consumedW}/${poe.allocatedW} W · ${poe.standard}`} warn={poe.oper==='faulty'}/>}
   {x&&<Row k="Optic" v={x.present?<span className="mono" title={x.line}>{x.line??`${x.pn}${x.wavelengthNm?` · ${x.wavelengthNm} nm`:''}`}</span>:'empty cage'}/>}
   {x?.coding&&x.coding.level!=='ok'&&<Row k="Coding" v={x.coding.level==='errdisable'?'not supported — err-disabled':'third-party (warning)'} warn/>}
   {nb&&<Row k={nb.protocol} v={<><b>{nb.systemName}</b> <span className="mono">{nb.portId}</span></>}/>}
   {!nb&&<Row k="Neighbor" v={up?'none heard':'—'}/>}
  </dl>
  {dom?.supported&&<div className="pc-doms">{dom.rxPower&&<DomBar r={dom.rxPower} label="Rx"/>}{dom.txPower&&<DomBar r={dom.txPower} label="Tx"/>}</div>}
  <div className="pc-rates"><span className="in">▼ {fmtRate(c.inputRateBps)}</span><span className="out">▲ {fmtRate(c.outputRateBps)}</span><span className={`ld${errs?' warn':''}`}>{errs?`${fmtCount(errs)} errors`:'no errors'}</span><Spark h={v.history}/></div>
 </div>;
}

function Actions({v,board,onAction}:{v:PortView;board:Board;onAction?:(a:PortAction)=>void}){
 const [vlan,setVlan]=useState(String(v.switching?.accessVlan??''));const a=v.actions,base={device:v.device,port:v.port};
 const [tdr,setTdr]=useState<string|null>(null);
 // TDR cable test (show cable-diagnostics tdr): per-pair status and length from the simulated field tester on this run
 const runTdr=()=>{const id=v.phy.cable?.id;if(!id){setTdr('No cable on this port');return;}const wm=runWiremap(board,id),cert=certifyCopper(board,id);
  const faults=wm?.faults??[],len=tdrReading(board,v.device,v.port).lengthM; /* same length as the Cable row and the CLI TDR (engine single truth) */
  setTdr(faults.length?`TDR: ${faults.map(f=>`${f.kind}${(f as {pair?:number}).pair?` pair ${(f as {pair?:number}).pair}`:''}`).join(', ')} · ~${len} m`:`TDR: pairs A–D normal · ~${len} m${cert?` · ${cert.verdict} (${cert.standard})`:''}`);};
 const pri=primaryAction(v),cls=(k:PortAction['kind'])=>k===pri?'primary':'pc-quiet',ord=(k:PortAction['kind'])=>({order:k===pri?-1:0});
 return <div className="pc-actions" role="group" aria-label="Port actions" data-primary={pri??''}>
  {a.shut&&<button type="button" className={cls('shut')} style={ord('shut')} onClick={()=>fire({kind:'shut',...base},onAction)}>Shut</button>}
  {a.noShut&&<button type="button" className={cls('noshut')} style={ord('noshut')} onClick={()=>fire({kind:'noshut',...base},onAction)}>No shut</button>}
  {a.setVlan&&<span className="pc-vlan"><input aria-label="Access VLAN" inputMode="numeric" value={vlan} onChange={e=>setVlan(e.target.value.replace(/\D/g,'').slice(0,4))}/><button type="button" disabled={!(+vlan>=1&&+vlan<=4094)} onClick={()=>fire({kind:'vlan',vlan:+vlan,...base},onAction)}>Set VLAN</button></span>}
  {a.cableTest&&<button type="button" className={cls('cabletest')} style={ord('cabletest')} onClick={()=>{runTdr();fire({kind:'cabletest',...base},onAction);}}>Cable test</button>}
  {a.locate&&<button type="button" className={cls('locate')} style={ord('locate')} onClick={()=>fire({kind:'locate',...base},onAction)}>Locate LED</button>}
  {a.cli&&<button type="button" className={cls('cli')} style={ord('cli')} onClick={()=>fire({kind:'cli',...base},onAction)}>CLI</button>}
  {tdr&&<div className="pc-tdr" role="status">{tdr} <small>(simulated)</small></div>}
 </div>;
}

/** The card itself. */
export function PortCard({board,device,port,rt,mode='tip',onAction,onPin,onClose,footer}:{board:Board;device:Device;port:string;rt?:NetRuntime;mode?:PortCardMode;onAction?:(a:PortAction)=>void;onPin?:()=>void;onClose?:()=>void;
 /** v45: footer slot (pinned / deep cards). Default: one Field Handbook "Pro tip" chip for this port; pass null for none. */footer?:ReactNode|null}){
 const v=useMemo(()=>portView(board,rt,device,port),[board,rt,device,port]);
 const foot=footer===undefined?<ProTip compact ctx={{where:'port',kind:device.kind,model:device.modelKey??device.reference??'',topic:portTopic(v)}}/>:footer;
 const [tab,setTab]=useState<'all'|'link'|'optics'|'counters'>('all');
 if(mode==='deep')return <section className="port-card pc-deep" aria-label="Port details">
  <Header v={v} device={device} mode={mode} board={board}/><Actions v={v} board={board} onAction={onAction}/>
  <div className="pc-tabs" role="tablist">{(['all','link','optics','counters'] as const).filter(t=>t!=='optics'||v.transceiver).map(t=><button key={t} role="tab" aria-selected={tab===t} onClick={()=>setTab(t)}>{t==='all'?'Overview':t[0].toUpperCase()+t.slice(1)}</button>)}</div>
  <div className={`pc-tabbody tab-${tab}`}><Body v={v} board={board} device={device} compact={false}/></div>
  {foot&&<div className="pc-protip">{foot}</div>}
 </section>;
 return <div className={`port-card pc-${mode}`} role={mode==='pinned'?'dialog':'tooltip'} aria-label={`Port ${v.shortName}`} tabIndex={mode==='pinned'?0:-1}>
  <Header v={v} device={device} mode={mode} onPin={onPin} onClose={onClose} board={board}/>
  {mode==='tip'?<TipBody v={v} board={board} device={device}/>:<PinnedBody v={v} board={board} device={device}/>}
  {mode==='tip'&&<div className="pc-foot"><span><kbd>P</kbd> pin · actions</span><span>click for full details</span></div>}
  {mode==='pinned'&&<Actions v={v} board={board} onAction={onAction}/>}
  {mode==='pinned'&&foot&&<div className="pc-protip">{foot}</div>}
 </div>;
}

/** v46 pinned body: the few facts that matter (same as the hover tip), the full detail one tap away. */
function PinnedBody({v,board,device}:{v:PortView;board:Board;device:Device}){
 const [more,setMore]=useState(false);
 return <>{more?<Body v={v} board={board} device={device} compact={false}/>:<TipBody v={v} board={board} device={device}/>}
  <button type="button" className="pc-more-toggle" aria-expanded={more} onClick={()=>setMore(m=>!m)}>{more?'Fewer details':'All details'}</button></>;
}
/** Hover tip with smart placement: pass the port's rect (container coordinates) and the container size. Press P to pin. */
/** Hover tip with smart placement: `anchor` is the area the card must not cover (the device's faceplate, or the port), `target`
    the port itself (a thin leader line joins card and port), `bounds` the container size. Press P to pin. */
export function PortCardTip({board,device,port,rt,anchor,bounds,target}:{board:Board;device:Device;port:string;rt?:NetRuntime;anchor:{x:number;y:number;w:number;h:number};bounds:{w:number;h:number};target?:{x:number;y:number}}){
 const ref=useRef<HTMLDivElement>(null);const [pos,setPos]=useState<{left:number;top:number;side:string}|null>(null);
 useLayoutEffect(()=>{const el=ref.current;if(!el)return;const r=el.getBoundingClientRect(),sz={w:r.width,h:r.height};let p=placeCard(anchor,sz,bounds);
  // the device fills the view: stay clear of the port itself instead
  if(!p.fit&&target)p=placeCard({x:target.x-14,y:target.y-14,w:28,h:28},sz,bounds,14);setPos(p);},[anchor.x,anchor.y,anchor.w,anchor.h,bounds.w,bounds.h,port,device.id,target?.x,target?.y]);
 useEffect(()=>{const k=(e:KeyboardEvent)=>{if((e.key==='p'||e.key==='P')&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!(e.target as HTMLElement)?.closest?.('input,textarea,select,[contenteditable]')){e.preventDefault();e.stopPropagation();pinPort(device.id,port);}};window.addEventListener('keydown',k,true);return()=>window.removeEventListener('keydown',k,true);},[device.id,port]); // capture: P over a port pins its card (it must not also arm the workspace's P tool)
 const size=ref.current?{w:ref.current.offsetWidth,h:ref.current.offsetHeight}:{w:0,h:0};
 return <>{pos&&target&&size.w>0&&<Leader pos={pos} size={size} target={target}/>}<div ref={ref} className={`port-card-wrap${pos?` side-${pos.side}`:' measuring'}`} style={pos?{left:pos.left,top:pos.top}:{left:-9999,top:0}}>
  <PortCard board={board} device={device} port={port} rt={rt} mode="tip"/>
 </div></>;
}
/** Leader from the card's nearest edge to the port (drawn under the card, above the map). */
function Leader({pos,size,target}:{pos:{left:number;top:number};size:{w:number;h:number};target:{x:number;y:number}}){
 const x=Math.max(pos.left,Math.min(pos.left+size.w,target.x)),y=Math.max(pos.top,Math.min(pos.top+size.h,target.y));
 if(Math.hypot(x-target.x,y-target.y)<6)return null;
 const l=Math.min(x,target.x)-4,t=Math.min(y,target.y)-4,w=Math.abs(x-target.x)+8,h=Math.abs(y-target.y)+8;
 return <svg className="pc-leader" style={{left:l,top:t,width:w,height:h}} aria-hidden="true"><line x1={x-l} y1={y-t} x2={target.x-l} y2={target.y-t}/><circle cx={target.x-l} cy={target.y-t} r="3"/></svg>;
}

/** Pinned port cards (P on a hovered port): interactive, with quick actions; stays until closed. */
export function PinnedPortCards({board,rt,onAction}:{board:Board;rt?:NetRuntime;onAction?:(a:PortAction)=>void}){
 const list=useSyncExternalStore(subscribe,pinnedPorts,pinnedPorts);
 // v41 (QA P1-2): Esc closes the topmost pinned card wherever focus is (not while typing in a field or a modal is open);
 // each further Esc closes the next one. Capture phase, so the workspace's own Escape handling does not run as well.
 useEffect(()=>{const k=(e:KeyboardEvent)=>{if(e.key!=='Escape'||!pins.length)return;const t=e.target as HTMLElement|null;if(t?.closest?.('input,textarea,select,[contenteditable="true"]')&&!t.closest('.pc-pinned'))return;if(document.querySelector('[aria-modal="true"]'))return;
  e.preventDefault();e.stopPropagation();const top=pins[pins.length-1];unpinPort(top.device,top.port);};window.addEventListener('keydown',k,true);return()=>window.removeEventListener('keydown',k,true);},[]);
 if(!list.length)return null;
 return <div className="pc-pins" aria-label="Pinned ports">{list.map(p=>{const d=at(board,p.device);if(!d)return null;
  return <PortCard key={`${p.device}|${p.port}`} board={board} device={d} port={p.port} rt={rt} mode="pinned" onAction={onAction} onPin={()=>unpinPort(p.device,p.port)} onClose={()=>unpinPort(p.device,p.port)}/>;})}</div>;
}
