import {at,carrier,key,medium,ports,type Board,type Cable,type Device,type PortProfile} from './board.ts';
import {deviceOnline,hasDualPsu,linkDetail,portOptic,psuPair,transceivers,type OpticKind} from './hardware.ts';
import {detachFromStack,stackChain} from './stacking.ts';
import {diagnosePath,portProfile,vlanList,type Hop} from './switching.ts';

export type CliMode='exec'|'config'|'if';
export type CliSession={mode:CliMode;port:string};
export const initialCli:CliSession={mode:'exec',port:''};

export function deleteDevice(b:Board,deviceId:string):{board:Board;removed?:Device;message:string}{
 const target=at(b,deviceId);
 if(!target)return {board:b,message:'Device not found.'};
 const removedCables=b.cables.filter(c=>c.a.device===deviceId||c.b.device===deviceId).length;
 const devices=detachFromStack(b.devices,deviceId).filter(d=>d.id!==deviceId);
 const cables=b.cables.filter(c=>c.a.device!==deviceId&&c.b.device!==deviceId);
 return {
  board:{...b,devices,cables},
  removed:target,
  message:`Deleted ${target.name}${removedCables?` and disconnected ${removedCables} cable${removedCables===1?'':'s'}`:''}.`,
 };
}

export function quickLinkDevices(b:Board,fromId:string,toId:string):{board:Board;ok:boolean;message:string}{
 const a=at(b,fromId),z=at(b,toId);
 if(!a||!z||a.id===z.id)return {board:b,ok:false,message:'Choose two different devices to link.'};
 const used=(devId:string,p:string)=>b.cables.some(c=>(c.a.device===devId&&c.a.port===p)||(c.b.device===devId&&c.b.port===p));
 const freeA=ports(a).filter(p=>!used(a.id,p)),freeZ=ports(z).filter(p=>!used(z.id,p));
 for(const pref of ['fiber','copper'] as const){
  const pa=freeA.find(p=>medium(p)===pref),pz=freeZ.find(p=>medium(p)===pref);
  if(pa&&pz){
   const cable:Cable={id:key(),a:{device:a.id,port:pa},b:{device:z.id,port:pz},media:pref};
   return {board:{...b,cables:[...b.cables,cable]},ok:true,message:`Linked ${a.name} ${pa} ↔ ${z.name} ${pz} (${pref}).`};
  }
 }
 return {board:b,ok:false,message:`No matching free copper or fiber ports between ${a.name} and ${z.name}.`};
}

export function cliPrompt(d:Device,s:CliSession):string{
 const host=d.name.replace(/\s+/g,'-').slice(0,18)||'Device';
 if(d.reference==='qfx5120-48y')return s.mode==='exec'?`admin@${host}>`:s.mode==='config'?`admin@${host}#`:`admin@${host}[${s.port}]#`;
 return s.mode==='exec'?`${host}#`:s.mode==='config'?`${host}(config)#`:`${host}(config-if-${s.port})#`;
}

const EXEC_CMDS=[
 'show interfaces status',
 'show interfaces transceiver',
 'show lldp neighbors',
 'show vlan brief',
 'show interfaces trunk',
 'show environment',
 'show stack',
 'show running-config',
 'ping ',
 'configure terminal',
];
const CONF_CMDS=['hostname ','interface ','stack backplane on','stack backplane off','end','exit'];
const IF_CMDS=['shutdown','no shutdown','switchport mode access','switchport access vlan ','switchport mode trunk','switchport trunk allowed vlan ','transceiver sr','transceiver lr','transceiver dac','transceiver empty','cable-test','exit','end'];

export function autocompleteCli(d:Device,s:CliSession,raw:string):string{
 const low=raw.trimStart().toLowerCase();
 if(!low)return raw;
 if(s.mode==='config'&&low.startsWith('int')){
  const rest=raw.trim().split(/\s+/)[1]?.toLowerCase()||'';
  const hit=ports(d).find(p=>p.toLowerCase().startsWith(rest));
  if(hit)return `interface ${hit}`;
 }
 const pool=s.mode==='exec'?EXEC_CMDS:s.mode==='config'?CONF_CMDS:IF_CMDS;
 const match=pool.find(c=>c.startsWith(low));
 return match??raw;
}

export function runLiveCli(b:Board,deviceId:string,session:CliSession,raw:string):{board:Board;session:CliSession;output:string;trace?:{links:string[];hops:Hop[];message:string}}{
 const d=at(b,deviceId);
 if(!d)return {board:b,session,output:'Device no longer exists.'};
 const trimmed=raw.trim();
 const norm=trimmed.toLowerCase().replace(/\s+/g,' ')
  .replace(/^sh /,'show ')
  .replace(/^show int /,'show interfaces ')
  .replace(/^show interface brief$/,'show interfaces status')
  .replace(/^show interfaces diagnostics optics$/,'show interfaces transceiver')
  .replace(/^show cdp neighbors$/,'show lldp neighbors')
  .replace(/^show (switch|virtual-chassis)$/,'show stack')
  .replace(/^show system power$/,'show environment')
  .replace(/^show run$/,'show running-config')
  .replace(/^conf t$/,'configure terminal')
  .replace(/^int /,'interface ')
  .replace(/^(no )?shut$/,'$1shutdown');

 const patchDev=(delta:Partial<Device>):Board=>({...b,devices:b.devices.map(x=>x.id===d.id?{...x,...delta}:x)});

 if(norm==='?'||norm==='help'){
  const list=session.mode==='exec'?EXEC_CMDS:session.mode==='config'?CONF_CMDS:IF_CMDS;
  return {board:b,session,output:'Supported live commands:\n  '+list.join('\n  ')};
 }
 if(d.kind==='patch')return {board:b,session:initialCli,output:'Passive patch panel has no management CPU or CLI.'};
 if(!deviceOnline(d))return {board:b,session:initialCli,output:`No console response: ${d.name} has no power (check power button and seated PSUs).`};

 if(norm==='end')return {board:b,session:initialCli,output:'Returned to EXEC mode.'};
 if(norm==='exit'){
  const next:CliSession=session.mode==='if'?{mode:'config',port:''}:initialCli;
  return {board:b,session:next,output:session.mode==='exec'?'Session active.':`Exited to ${next.mode} mode.`};
 }

 if(session.mode==='exec'){
  if(norm==='configure terminal')return {board:b,session:{mode:'config',port:''},output:'Enter live configuration commands. Changes apply immediately to the lab.'};
  if(norm==='show interfaces status'){
   const rows=ports(d).map(p=>{
    const c=b.cables.find(x=>(x.a.device===d.id&&x.a.port===p)||(x.b.device===d.id&&x.b.port===p));
    const st=d.disabled.includes(p)?'disabled':c?(carrier(b,c)?'connected':'notconnect'):'notconnect';
    const prof=d.kind==='switch'?portProfile(d,p):null;
    const vlanCol=prof?(prof.mode==='trunk'?'trunk':String(prof.vlan)):String(d.vlan);
    const typeCol=medium(p)==='fiber'?transceivers[portOptic(d,p)].short:'1000BASE-T';
    return `${p.padEnd(7)} ${st.padEnd(12)} ${vlanCol.padEnd(7)} ${typeCol}`;
   });
   return {board:b,session,output:`Port    Status       VLAN    Media / Transceiver\n${rows.join('\n')}`};
  }
  if(norm==='show interfaces transceiver'){
   const fPorts=ports(d).filter(p=>medium(p)==='fiber');
   if(!fPorts.length)return {board:b,session,output:'No optical transceiver cages on this workstation.'};
   const rows=fPorts.map(p=>{
    const op=portOptic(d,p);
    if(op==='empty')return `${p.padEnd(6)} empty cage (no module installed)`;
    const c=b.cables.find(x=>(x.a.device===d.id&&x.a.port===p)||(x.b.device===d.id&&x.b.port===p));
    const up=c?carrier(b,c):false;
    const tx=d.disabled.includes(p)?'-40.0 dBm (off)':op==='DAC'?'N/A (passive twinax)':'-2.1 dBm';
    const rx=!c?'-40.0 dBm (unplugged)':up?(op==='DAC'?'twinax link ok':'-2.9 dBm (ok)'):'-40.0 dBm (LOS / mismatch)';
    return `${p.padEnd(6)} ${transceivers[op].short.padEnd(14)} TX: ${tx} · RX: ${rx}`;
   });
   return {board:b,session,output:`Simulated Optical DOM Telemetry:\n${rows.join('\n')}`};
  }
  if(norm==='show lldp neighbors'){
   const lines:string[]=[];
   for(const c of b.cables){
    const mine=c.a.device===d.id?c.a:c.b.device===d.id?c.b:null;
    const peerEnd=c.a.device===d.id?c.b:c.b.device===d.id?c.a:null;
    if(!mine||!peerEnd)continue;
    const peer=at(b,peerEnd.device);
    if(peer&&carrier(b,c))lines.push(`${mine.port.padEnd(7)} → ${peer.name.padEnd(20)} (${peerEnd.port})`);
   }
   if(!lines.length)return {board:b,session,output:'No active LLDP neighbors on connected up links.'};
   return {board:b,session,output:`Local   Neighbor             Remote Port\n${lines.join('\n')}`};
  }
  if(norm==='show vlan brief'){
   if(d.kind!=='switch')return {board:b,session,output:`Host/appliance default teaching VLAN: ${d.vlan}`};
   const map=new Map<number,string[]>();
   for(const p of ports(d)){
    const prof=portProfile(d,p);
    if(prof.mode==='access')map.set(prof.vlan,[...(map.get(prof.vlan)||[]),p]);
   }
   if(!map.size)map.set(d.vlan,[]);
   const rows=[...map.entries()].sort((a,b)=>a[0]-b[0]).map(([v,ps])=>`${String(v).padEnd(6)} VLAN_${String(v).padEnd(8)} active   ${ps.join(', ')||'—'}`);
   return {board:b,session,output:`VLAN   Name          Status   Access Ports\n${rows.join('\n')}`};
  }
  if(norm==='show interfaces trunk'){
   if(d.kind!=='switch')return {board:b,session,output:'Trunking is only modeled on switches.'};
   const trunks=ports(d).filter(p=>portProfile(d,p).mode==='trunk');
   if(!trunks.length)return {board:b,session,output:'No ports configured in 802.1Q trunk mode.'};
   const rows=trunks.map(p=>{
    const prof=portProfile(d,p);
    const c=b.cables.find(x=>(x.a.device===d.id&&x.a.port===p)||(x.b.device===d.id&&x.b.port===p));
    const st=c&&carrier(b,c)?'trunking':'not-trunking';
    return `${p.padEnd(7)} 802.1q   ${st.padEnd(14)} ${prof.mode==='trunk'?prof.allowed.join(','):''}`;
   });
   return {board:b,session,output:`Port    Encap    Status         Allowed VLANs\n${rows.join('\n')}`};
  }
  if(norm==='show environment'){
   const [p1,p2]=psuPair(d);
   const psuLine=hasDualPsu(d.kind)?`PSU 1: ${p1?'OK (seated)':'UNSEATED'} · PSU 2: ${p2?'OK (seated)':'UNSEATED'}`:'Single integrated supply: OK';
   const fanLine=hasDualPsu(d.kind)?(d.pulledFan?`WARNING — Fan tray ${d.pulledFan} unseated (degraded airflow · 39 °C)`:'All fan trays seated · Inlet 24 °C / ASIC 33 °C'):'Passive / internal cooling nominal';
   return {board:b,session,output:`Simulated Environment (${d.name}):\n  ${psuLine}\n  ${fanLine}`};
  }
  if(norm==='show stack'){
   const chain=stackChain(b,d.id);
   if(chain.length<=1)return {board:b,session,output:`${d.name}: standalone chassis (not stacked).`};
   const rows=chain.map((m,i)=>`Tier ${i+1}  ${m.name.padEnd(20)} ${i===0?'Master':'Member'}  Backplane: ${i===0?'base':m.stackBackplane?'Up':'Off'}`);
   return {board:b,session,output:`Stack Topology (${chain.length} units):\n${rows.join('\n')}`};
  }
  if(norm==='show running-config'){
   const lines=[`hostname ${d.name}`,`! Default VLAN ${d.vlan}`];
   for(const p of ports(d)){
    lines.push(`interface ${p}`);
    if(d.kind==='switch'){
     const prof=portProfile(d,p);
     lines.push(prof.mode==='access'?` switchport mode access\n switchport access vlan ${prof.vlan}`:` switchport mode trunk\n switchport trunk allowed vlan ${prof.allowed.join(',')}`);
    }
    if(medium(p)==='fiber')lines.push(` transceiver ${portOptic(d,p)}`);
    lines.push(d.disabled.includes(p)?' shutdown':' no shutdown');
   }
   return {board:b,session,output:lines.join('\n')};
  }
  if(norm.startsWith('ping ')){
   const q=trimmed.slice(5).trim().toLowerCase();
   const target=b.devices.find(x=>x.id!==d.id&&(x.name.toLowerCase()===q||x.name.toLowerCase().includes(q)||x.id.toLowerCase()===q));
   if(!target)return {board:b,session,output:`Unknown target "${trimmed.slice(5).trim()}". Specify another device name in the lab.`};
   const res=diagnosePath(b,d.id,target.id);
   const ok=res.hops.length>0&&res.hops.every(h=>h.ok);
   const banner=ok?`!!!!! Success rate is 100 percent (5/5) to ${target.name}\n${res.message}`:`..... Success rate is 0 percent (0/5) to ${target.name}\n${res.message}`;
   return {board:b,session,output:banner,trace:res};
  }
  return {board:b,session,output:'Unrecognized EXEC command. Type ? for live commands or configure terminal to edit.'};
 }

 if(session.mode==='config'){
  if(norm.startsWith('hostname ')){
   const nextName=trimmed.slice(9).trim().slice(0,40);
   if(!nextName)return {board:b,session,output:'Provide a non-empty hostname.'};
   return {board:patchDev({name:nextName}),session,output:`Hostname updated to ${nextName}.`};
  }
  if(norm.startsWith('interface ')){
   const arg=norm.slice(10).trim();
   const match=ports(d).find(p=>p.toLowerCase()===arg);
   if(!match)return {board:b,session,output:`Invalid port "${arg}". Available on ${d.name}: ${ports(d).join(', ')}`};
   return {board:b,session:{mode:'if',port:match},output:`Selected interface ${match}.`};
  }
  if(norm==='stack backplane on'||norm==='stack backplane off'){
   if(d.kind!=='switch'||!d.stackOn)return {board:b,session,output:'Stack this switch onto another switch first.'};
   const en=norm.endsWith('on');
   return {board:patchDev({stackBackplane:en}),session,output:`Switch stack backplane ${en?'enabled':'disabled'}.`};
  }
  return {board:b,session,output:'Unknown config command. Use hostname <name>, interface <port>, or end.'};
 }

 // Interface mode
 const p=session.port;
 if(norm==='shutdown'||norm==='no shutdown'){
  const enable=norm==='no shutdown';
  const disabled=enable?d.disabled.filter(x=>x!==p):[...new Set([...d.disabled,p])];
  return {board:patchDev({disabled}),session,output:`${p} administrative state: ${enable?'up (no shutdown)':'down (shutdown)'}.`};
 }
 if(norm==='switchport mode access'){
  if(d.kind!=='switch')return {board:b,session,output:'Switchport commands apply only to switches.'};
  const cur=portProfile(d,p);
  const prof:PortProfile={mode:'access',vlan:cur.mode==='access'?cur.vlan:d.vlan};
  return {board:patchDev({portProfiles:{...d.portProfiles,[p]:prof}}),session,output:`${p} set to access mode (VLAN ${prof.vlan}).`};
 }
 const av=norm.match(/^switchport access vlan (\d{1,4})$/);
 if(av){
  if(d.kind!=='switch')return {board:b,session,output:'Switchport commands apply only to switches.'};
  const vNum=Number(av[1]);
  if(vNum<1||vNum>4094)return {board:b,session,output:'VLAN must be 1–4094.'};
  return {board:patchDev({portProfiles:{...d.portProfiles,[p]:{mode:'access',vlan:vNum}}}),session,output:`${p} assigned to access VLAN ${vNum}.`};
 }
 if(norm==='switchport mode trunk'){
  if(d.kind!=='switch')return {board:b,session,output:'Switchport commands apply only to switches.'};
  const cur=portProfile(d,p);
  const prof:PortProfile={mode:'trunk',allowed:cur.mode==='trunk'?cur.allowed:[d.vlan]};
  return {board:patchDev({portProfiles:{...d.portProfiles,[p]:prof}}),session,output:`${p} set to 802.1Q trunk (allowed VLANs: ${prof.allowed.join(',')}).`};
 }
 if(norm.startsWith('switchport trunk allowed vlan ')){
  if(d.kind!=='switch')return {board:b,session,output:'Switchport commands apply only to switches.'};
  const parsed=vlanList(norm.slice(30));
  if(!parsed)return {board:b,session,output:'Specify 1–32 comma-separated VLAN IDs (1–4094).'};
  return {board:patchDev({portProfiles:{...d.portProfiles,[p]:{mode:'trunk',allowed:parsed}}}),session,output:`${p} trunk allowed VLANs: ${parsed.join(', ')}.`};
 }
 const tr=norm.match(/^(?:transceiver|optic) (sr|lr|dac|empty)$/);
 if(tr){
  if(medium(p)!=='fiber')return {board:b,session,output:`${p} is a fixed copper port, not an SFP cage.`};
  const nextOp=(tr[1]==='empty'?'empty':tr[1].toUpperCase()) as OpticKind;
  return {board:patchDev({optics:{...d.optics,[p]:nextOp}}),session,output:`${p} transceiver set to ${transceivers[nextOp].label}.`};
 }
 if(norm==='cable-test'||norm==='diag cable-diagnostic'){
  const c=b.cables.find(x=>(x.a.device===d.id&&x.a.port===p)||(x.b.device===d.id&&x.b.port===p));
  if(!c)return {board:b,session,output:`Simulated TDR (${p}): Open circuit at 0 m — no cable attached.`};
  const det=linkDetail(b,c);
  return {board:b,session,output:`Simulated Cable Diagnostic (${p} · ${c.media}): ${det.up?'Pair/fiber continuity OK · Termination nominal':det.reason}`};
 }
 return {board:b,session,output:'Unknown interface command. Type ? for port commands, exit, or end.'};
}
