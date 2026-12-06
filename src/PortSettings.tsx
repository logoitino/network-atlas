import {useState} from 'react';
import {portProfile,vlanList} from './switching';
import {ports,type Device,type PortProfile} from './board';
import {realPortName} from './references';
import {SIMULATION} from './export/simulation';

export function PortSettings({device,onApply,note}:{device:Device;onApply:(port:string,profile:PortProfile)=>void;note:(message:string)=>void}){
 const [port,setPort]=useState<string>(ports(device)[0]);const profile=portProfile(device,port);
 return <details className="port-settings"><summary>Switch port VLANs</summary><label>Switch port<select aria-label="Switch port" value={port} onChange={e=>setPort(e.target.value)}>{ports(device).map(p=><option key={p} value={p}>{realPortName(device,p)} ({p})</option>)}</select></label><SwitchProfileEditor key={`${port}:${JSON.stringify(profile)}`} profile={profile} apply={p=>onApply(port,p)} note={note}/></details>;
}
export function SwitchProfileEditor({profile,apply,note}:{profile:PortProfile;apply:(profile:PortProfile)=>void;note:(message:string)=>void}){
 const [mode,setMode]=useState(profile.mode),[text,setText]=useState(profile.mode==='access'?String(profile.vlan):profile.allowed.join(','));
 return <><label>Port mode<select aria-label="Port mode" value={mode} onChange={e=>setMode(e.target.value as PortProfile['mode'])}><option value="access">Access · untagged</option><option value="trunk">Trunk · tagged</option></select></label><label>{mode==='access'?'Access VLAN':'Allowed VLANs'}<input aria-label={mode==='access'?'Access VLAN':'Allowed VLANs'} value={text} onChange={e=>setText(e.target.value)} maxLength={161} placeholder={mode==='trunk'?'10,20':'10'}/></label><button onClick={()=>{const list=vlanList(text);if(!list||mode==='access'&&text.includes(',')){note('Use VLAN IDs 1–4094. Access uses one; trunk accepts a comma-separated list of up to 32.');return;}apply(mode==='access'?{mode,vlan:list[0]}:{mode,allowed:list});}}>Apply port VLAN</button><p className="fine">{(()=>{const l2=SIMULATION.find(f=>f.id==='l2');return l2?`${l2.feature}: ${l2.status==='simulated'?'simulated':l2.status==='partial'?'partly simulated':'not simulated'} in this lab.`:'';})()} Vendor control planes are teaching models of IOS-XE, NX-OS, EOS and others, not real OS images.</p></>;
}
