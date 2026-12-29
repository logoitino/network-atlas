/* Shared full-device explained Commands view (v78): used by both Real Places (PlacePanel) and all
   How-To guides (GuidePanel2). Shows every device's complete vendor-accurate config grouped by job,
   what each block and command accomplishes, and 1-click jumps to Open in CLI / Load & tweak / Run. */
import {useEffect,useMemo,useState} from 'react';
import type {Device} from '../board.ts';
import {deviceCommandBook} from '../learn/deviceCommands.ts';
import {CopyButton} from './CopyButton.tsx';
import './device-commands.css';

export type CommandDeviceEntry={
 id:string;name:string;role:string;
 /** target device configuration to teach (from stageBoard / planScenario) */
 device:Device;
 /** whether this device is already present on the live board */
 placed?:boolean;
 /** live completion status when in hands-on mode */
 done?:boolean;
 /** recommended source device to clone & tweak from */
 cloneFrom?:{id:string;name:string};
};

type Props={
 devices:CommandDeviceEntry[];
 /** optionally focus a specific device when jumping here from a task card */
 focusDeviceId?:string;
 onOpenCli?:(deviceId:string)=>void;
 onLoadIntoPaste?:(deviceId:string,sourceId?:string,script?:string,targetRef?:Device)=>void;
 onRunLines?:(deviceId:string,lines:string[])=>void;
};

export function DeviceCommandsView({devices,focusDeviceId,onOpenCli,onLoadIntoPaste,onRunLines}:Props){
 const [pick,setPick]=useState<string>(focusDeviceId??devices[0]?.id??'');
 const [showWhy,setShowWhy]=useState(true);
 useEffect(()=>{if(focusDeviceId&&devices.some(d=>d.id===focusDeviceId))setPick(focusDeviceId);},[focusDeviceId,devices]);
 const cur=devices.find(d=>d.id===pick)??devices[0];
 const book=useMemo(()=>cur?deviceCommandBook(cur.device):undefined,[cur]);

 if(!cur||!book)return <p className="dcv-empty">Advance to the first network step to see each device’s full command set.</p>;
 const fullText=book.script.join('\n');
 return <div className="dcv" aria-label="Device commands">
  <div className="dcv-pick">
   <label><span>Device</span>
    <select aria-label="Choose a device to inspect commands" value={cur.id} onChange={e=>setPick(e.target.value)}>
     {devices.map(d=><option key={d.id} value={d.id}>{d.done?'✓ ':''}{d.name} ({d.role})</option>)}
    </select>
   </label>
   <label className="dcv-toggle" title="Show a plain-English explanation under each command">
    <input type="checkbox" checked={showWhy} onChange={e=>setShowWhy(e.target.checked)}/> Explain each line
   </label>
  </div>

  {devices.length<=12&&<div className="dcv-pills" role="group" aria-label="Devices in this build">
   {devices.map(d=><button key={d.id} type="button" className={`dcv-pill${d.id===cur.id?' on':''}${d.done?' done':''}`} onClick={()=>setPick(d.id)}>{d.done?'✓ ':''}{d.name}</button>)}
  </div>}

  <div className="dcv-acts">
   {onOpenCli&&cur.placed!==false&&<button type="button" className="primary" onClick={()=>onOpenCli(cur.id)}>{book.guiManaged?`Open ${cur.name} CLISH`:`Open ${cur.name} CLI`}</button>}
   {!book.guiManaged&&onLoadIntoPaste&&cur.placed!==false&&cur.cloneFrom&&<button type="button" title={`Load ${cur.cloneFrom.name}'s running config into ${cur.name}'s Paste config box so you can tweak what changes`} onClick={()=>onLoadIntoPaste(cur.id,cur.cloneFrom!.id,undefined,cur.device)}>Load &amp; tweak from {cur.cloneFrom.name}</button>}
   {!book.guiManaged&&onLoadIntoPaste&&cur.placed!==false&&<button type="button" title={`Load ${cur.name}'s full target script into Paste config to inspect or run`} onClick={()=>onLoadIntoPaste(cur.id,undefined,fullText,cur.device)}>Load in Paste config</button>}
   <CopyButton text={fullText} label={book.guiManaged?`${cur.name} CLISH verify commands`:`${cur.name} full commands`}/>
  </div>

  {book.note&&<p className="dcv-note">{book.note}</p>}
  {!book.sections.length?<p className="dcv-empty">No CLI configuration lines on {cur.name} at this stage.</p>
   :<div className="dcv-secs">{book.sections.map(sec=><details key={sec.id} className="dcv-sec" open>
    <summary><strong>{sec.title}</strong><span className="dcv-sec-meta">{sec.lines.length} line{sec.lines.length===1?'':'s'}</span></summary>
    <p className="dcv-why">{sec.accomplishes}</p>
    <ul className="dcv-lines">{sec.lines.map((ln,i)=><li key={i} className={ln.indent?'ind':''}>
     <code>{ln.indent?`  ${ln.cmd}`:ln.cmd}</code>
     {showWhy&&<span className="dcv-exp">{ln.explain}</span>}
    </li>)}</ul>
    {onRunLines&&cur.placed!==false&&sec.script.length>0&&<div className="dcv-sec-acts">
     <button type="button" onClick={()=>onRunLines(cur.id,sec.script)}>{book.guiManaged?`Run verify on ${cur.name}`:`Run section on ${cur.name}`}</button>
     <CopyButton text={sec.script.join('\n')} label={`${cur.name} ${sec.title}`}/>
    </div>}
   </details>)}</div>}
 </div>;
}
