import type {ReactNode} from 'react';
import type {Board,Device} from '../board.ts';
import {deviceModelLabel} from '../references.ts';
import {deviceOnline} from '../hardware.ts';
import {hostOs} from '../hostShell.ts';
import {cliKindOf,type CliTab} from './cliDock.ts';
import {Prompt,openDesktopApp,type DesktopApp} from './DesktopTab.tsx';
import './cli-dock.css';

/** The devices open in the CLI, as tabs: click one to go back to it, × to put it away (its session is kept), + for any other device. */
export function CliTabs({board,tabs,active,onShow,onClose}:{board:Board;tabs:readonly CliTab[];active?:string;onShow:(id:string)=>void;onClose:(id:string)=>void}){
 const list=tabs.map(t=>({t,d:board.devices.find(x=>x.id===t.id)})).filter((x):x is {t:CliTab;d:Device}=>Boolean(x.d));
 const all=board.devices.filter(d=>cliKindOf(d)!=='none');
 return <div className="cd-tabs"><div className="cd-tablist" role="tablist" aria-label="Devices open in the CLI">{list.map(({t,d})=><span key={t.id} className={`cd-tab${t.id===active?' on':''}${t.keep?'':' preview'}`}>
   <button type="button" role="tab" aria-selected={t.id===active} title={`${d.name} · ${deviceModelLabel(d)}${t.keep?'':' — type a command to keep this tab'}`} onClick={()=>onShow(t.id)}><i className={deviceOnline(d)?'up':'off'} aria-hidden="true"/>{d.name}</button>
   <button type="button" className="cd-x" aria-label={`Close the ${d.name} tab`} title="Close this tab (the session is kept)" onClick={()=>onClose(t.id)}>×</button></span>)}</div>
  <span className="cd-add" title="Open the CLI of another device"><span aria-hidden="true">+</span><select aria-label="Managed device" value={active??''} onChange={e=>{if(e.target.value)onShow(e.target.value);}}>{!active&&<option value="">Choose a device</option>}{all.map(d=><option key={d.id} value={d.id}>{d.name} · {deviceModelLabel(d)}</option>)}</select></span></div>;
}

/** A computer's Command Prompt / Terminal in the bottom panel, with its Desktop apps one click away. */
export function HostCli({device,bar,onDesktop,onSide,...prompt}:Omit<Parameters<typeof Prompt>[0],'linux'>&{bar:ReactNode;onDesktop:()=>void;onSide:()=>void}){
 const os=hostOs(device),appl=os==='appliance',apps:[DesktopApp,string][]=[['ip','IP Configuration'],...(appl?[]:[['web','Web Browser'] as [DesktopApp,string]]),...(os==='windows'?[['mail','Email'] as [DesktopApp,string]]:[])];
 return <section className="host-cli" aria-label={`Device CLI — ${device.name}`}>
  <div className="cd-bar">{bar}<div className="cd-tools" role="group" aria-label={`${device.name} apps`}>{apps.map(([a,l])=><button key={a} type="button" title={`Open ${l} on the ${device.name} Desktop`} onClick={()=>{openDesktopApp(device.id,a);onDesktop();}}>{l}</button>)}
   <button type="button" onClick={()=>{openDesktopApp(device.id,'cmd');onSide();}} title="Put the command line in the panel on the right">Move to the side panel</button></div></div>
  <Prompt key={device.id} device={device} linux={os!=='windows'} {...prompt}/></section>;
}
