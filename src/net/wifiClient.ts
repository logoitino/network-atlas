/* Wi-Fi client helpers shared by the host shell, the Desktop Wi-Fi app and the live guide (no CLI imports: avoids cycles). */
import type {Board,Device} from '../board.ts';
import {deviceOnline} from '../hardware.ts';
import {specFor} from '../specs/index.ts';
import {wifiAssociations,hasRadio} from './topology.ts';

/** Wireless NIC on this host: a laptop/phone with Wi-Fi in its spec, or one already configured for an SSID. */
export function hasWifiNic(d:Device):boolean{if(d.net?.wifi)return true;if(!['workstation','phone'].includes(d.kind))return false;try{return Boolean((specFor(d) as {endpoint?:{wifi?:string}}|undefined)?.endpoint?.wifi);}catch{return false;}}
export type WifiNetwork={ssid:string;security:'open'|'wpa2'|'wpa3'|'wpa2-enterprise'|'wpa3-enterprise';signal:number;channel:number;ap:string;inUse:boolean};
/** Networks the host's Wi-Fi card can see: every SSID broadcast by a powered radio (best AP per SSID). */
export function wifiScan(b:Board,d:Device):WifiNetwork[]{
 const cur=wifiAssociations(b).find(w=>w.client.id===d.id),seen=new Map<string,WifiNetwork>();
 for(const ap of b.devices.filter(x=>hasRadio(x)&&deviceOnline(x)))(ap.net?.ssids??[]).forEach((s,i)=>{
  const sameSite=!d.site||!ap.site||d.site===ap.site;if(!sameSite)return;
  const signal=cur?.ap?.id===ap.id&&cur.rssi!==undefined?Math.max(5,Math.min(99,Math.round(2*(cur.rssi+100)))):88-((i*7)%20);
  const sec=(s.security==='open'?'open':s.security==='wpa3-enterprise'?'wpa3-enterprise':s.security==='wpa2-enterprise'?'wpa2-enterprise':s.security==='wpa3'?'wpa3':'wpa2') as WifiNetwork['security'];
  const prev=seen.get(s.name);if(!prev||prev.signal<signal)seen.set(s.name,{ssid:s.name,security:sec,signal,channel:[36,44,149,6,1,11][i%6],ap:ap.name,inUse:Boolean(cur?.ap&&cur.ssid===s.name)});});
 return [...seen.values()].sort((x,y)=>Number(y.inUse)-Number(x.inUse)||y.signal-x.signal);
}
/** Learner-driven build (career level, guided lab): Wi-Fi clients remember which network they are meant for but have no passphrase,
    so they do not auto-join — the learner connects each one (Desktop → Wi-Fi) or uses "Do it for me". Automated builds keep auto-join. */
export function learnerWifi(b:Board):Board{
 let changed=false;const devices=b.devices.map(d=>{const w=d.net?.wifi;if(!w?.psk||['ap','switch','router','firewall'].includes(d.kind))return d;changed=true;return {...d,net:{...d.net,wifi:{ssid:w.ssid}}};});
 return changed?{...b,devices}:b;
}
