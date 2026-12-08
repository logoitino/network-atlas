/* v38: WAN emulation for SLA drills — `net.ifaces[port].impair = {latencyMs, jitterMs, lossPct}` on a router / firewall /
   ISP interface, with presets (Good / Congested / Lossy / Down) and custom values. The engine applies it to every packet
   crossing the interface (net/sdwan.ts health checks, ping RTTs); the map shows an "emulated impairment" badge on the cable. */
import {useEffect,useState} from 'react';
import type {Device} from '../board';
import type {LinkImpair,NetConfig} from '../net/types';

export const IMPAIR_PRESETS:{id:string;label:string;v:LinkImpair|null;hint:string}[]=[
 {id:'good',label:'Good',v:null,hint:'No emulation — the link behaves normally'},
 {id:'congested',label:'Congested',v:{latencyMs:120,jitterMs:35,lossPct:1},hint:'Busy uplink: 120 ms, 35 ms jitter, 1 % loss'},
 {id:'lossy',label:'Lossy',v:{latencyMs:40,jitterMs:10,lossPct:8},hint:'Bad last mile: 8 % loss'},
 {id:'down',label:'Down',v:{lossPct:100},hint:'Every packet dropped (carrier stays up — like a dead ISP behind a live modem)'}];
export const impairActive=(i?:LinkImpair)=>Boolean(i&&((i.latencyMs??0)>0||(i.jitterMs??0)>0||(i.lossPct??0)>0));
/** Short badge text: "≈120 ms · 35 ms jitter · 1 % loss" / "100 % loss". */
export function impairLabel(i:LinkImpair):string{
 if((i.lossPct??0)>=100)return 'Down · 100 % loss';
 return [i.latencyMs?`${i.latencyMs} ms`:'',i.jitterMs?`±${i.jitterMs} ms`:'',i.lossPct?`${i.lossPct} % loss`:''].filter(Boolean).join(' · ');
}

export function ImpairControl({d,port,name,apply,note}:{d:Device;port:string;name:string;apply:(n:NetConfig,cmds:string[])=>void;note:(m:string)=>void}){
 const net=d.net??{},ic=net.ifaces?.[port]??{},cur=(ic as {impair?:LinkImpair}).impair;
 const [f,setF]=useState({lat:String(cur?.latencyMs??''),jit:String(cur?.jitterMs??''),loss:String(cur?.lossPct??'')});
 useEffect(()=>{setF({lat:String(cur?.latencyMs??''),jit:String(cur?.jitterMs??''),loss:String(cur?.lossPct??'')});},[port,cur?.latencyMs,cur?.jitterMs,cur?.lossPct]);
 const write=(v:LinkImpair|null,why:string)=>{const nic={...ic} as typeof ic&{impair?:LinkImpair};if(v&&impairActive(v))nic.impair=v;else delete nic.impair;
  apply({...net,ifaces:{...net.ifaces,[port]:nic}},[]);note(`${d.name} ${name}: ${v&&impairActive(v)?`emulated impairment — ${impairLabel(v)}`:'link emulation off'}${why?` (${why})`:''}.`);};
 const preset=IMPAIR_PRESETS.find(p=>p.v?cur&&p.v.latencyMs===cur.latencyMs&&p.v.jitterMs===cur.jitterMs&&p.v.lossPct===cur.lossPct:!impairActive(cur));
 const num=(s:string,max:number)=>{if(s.trim()==='')return undefined;const n=Number(s);return Number.isFinite(n)&&n>=0&&n<=max?Math.round(n*10)/10:NaN;};
 return <details className="cfg-impair" open={impairActive(cur)}>
  <summary>WAN emulation (link quality){impairActive(cur)&&<span className="impair-badge">emulated · {impairLabel(cur!)}</span>}</summary>
  <p className="fine">Make this uplink slow, jittery or lossy to watch SD-WAN health checks, SLA failover and IP SLA tracks react. Lab only — nothing like this exists on the real port.</p>
  <div className="impair-presets" role="radiogroup" aria-label="Link quality preset">{IMPAIR_PRESETS.map(p=><button key={p.id} type="button" role="radio" aria-checked={preset?.id===p.id} title={p.hint} onClick={()=>write(p.v,p.label)}>{p.label}</button>)}</div>
  <div className="cfg-grid3">
   <label><span>Latency (ms)</span><input inputMode="numeric" value={f.lat} placeholder="0" onChange={e=>setF({...f,lat:e.target.value})}/></label>
   <label><span>Jitter (ms)</span><input inputMode="numeric" value={f.jit} placeholder="0" onChange={e=>setF({...f,jit:e.target.value})}/></label>
   <label><span>Loss (%)</span><input inputMode="numeric" value={f.loss} placeholder="0" onChange={e=>setF({...f,loss:e.target.value})}/></label>
  </div>
  <button type="button" onClick={()=>{const v={latencyMs:num(f.lat,5000),jitterMs:num(f.jit,2000),lossPct:num(f.loss,100)};if([v.latencyMs,v.jitterMs,v.lossPct].some(x=>Number.isNaN(x)))return note('Latency 0–5000 ms, jitter 0–2000 ms, loss 0–100 %.');
   const clean:LinkImpair={};if(v.latencyMs)clean.latencyMs=v.latencyMs;if(v.jitterMs)clean.jitterMs=v.jitterMs;if(v.lossPct)clean.lossPct=v.lossPct;write(clean,'custom');}}>Apply custom values</button>
 </details>;
}
