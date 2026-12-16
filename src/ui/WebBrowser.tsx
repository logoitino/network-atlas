import {useState} from 'react';
import type {Board,Device} from '../board';
import type {NetRuntime,SimEvent} from '../net/types';

type Req=(board:Board,from:string,o:{app:string;target:string;name?:string})=>{events:SimEvent[];ok:boolean;output:string[];app?:{ok:boolean;summary:string;details?:Record<string,string>}};

/** Packet Tracer-style Web Browser app on a host: resolves the name, opens TCP, sends HTTP(S) and renders the page. */
export function WebBrowser({board,device,rt,onEvents}:{board:Board;device:Device;rt:NetRuntime;onEvents?:(e:SimEvent[],label:string,meta?:import('./SimPanel').AppMeta)=>void}){
 const [url,setUrl]=useState('http://'),[page,setPage]=useState<{ok:boolean;title:string;body:string;steps:string[]}|null>(null);
 const go=()=>{
  const m=url.trim().match(/^(https?):\/\/([^/\s:]+)/i);if(!m){setPage({ok:false,title:'Invalid address',body:'Type an address like http://10.0.0.10 or http://www.lab.local',steps:[]});return;}
  const req=(rt as unknown as {request?:Req}).request;if(!req){setPage({ok:false,title:'Browser unavailable',body:'The application layer engine is not loaded.',steps:[]});return;}
  const r=req(board,device.id,{app:m[1].toLowerCase(),target:m[2]});onEvents?.(r.events,`${device.name}: ${m[1].toUpperCase()} ${m[2]}`,{src:device.id,dst:m[2],app:m[1].toUpperCase(),ok:Boolean(r.app?.ok),summary:r.app?.summary});
  const steps=r.events.filter(e=>e.device===device.id&&(e.action==='send'||e.action==='receive')).map(e=>e.summary).slice(0,12);
  setPage(r.app?.ok?{ok:true,title:r.app.details?.title??r.app.summary,body:r.app.details?.body??`Connected to ${m[2]} over ${m[1].toUpperCase()}.`,steps}:{ok:false,title:'Request failed',body:r.app?.summary??r.output.join('\n')??'No response.',steps});
 };
 return <div className="webbrowser">
  <div className="wb-bar" role="group" aria-label="Web address bar"><span className="wb-dot"/><span className="wb-dot"/><span className="wb-dot"/><input aria-label="Web address" value={url} onChange={e=>setUrl(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();go();}}} spellCheck={false}/><button type="button" onClick={go}>Go</button></div>
  <div className="wb-page">{!page?<p className="fine">Browse to a server that has the HTTP service turned on (Config → Services). Switch to Simulation to watch DNS, the TCP handshake and the HTTP request travel.</p>:
   <div className={page.ok?'wb-ok':'wb-err'}><h3>{page.title}</h3><p>{page.body}</p>{page.steps.length>0&&<details><summary>What happened on the wire</summary><ol>{page.steps.map((s,i)=><li key={i}>{s}</li>)}</ol></details>}</div>}</div>
 </div>;
}
