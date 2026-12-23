/* Ciena SAOS 10 / Waveserver OS / 6500 RLS & Polatis 7000n Optical Circuit Switch CLIs:
   - `ciena-8112` (SAOS 10): `diag@<host>>` / `diag@<host>#` (TDS `config` mode), `software show`, `chassis show`,
     `port show`, `xcvr show`, `pon olt show`, `fds show`, `ip interface show`, `rib show`, `bgp peer show`, `lldp show`.
   - `ciena-waveserver-5` (Waveserver OS): `diag@<host>#`, `software show`, `chassis show`, `port show`, `xcvr show`,
     `ptp show` (WaveLogic coherent optical line telemetry: frequency THz, OSNR, chromatic dispersion, Tx/Rx dBm), `service show`.
   - `ciena-rls` (Ciena 6500 RLS ROADM/OLS): `admin@<host>>` / `admin@<host>#`, `show system`, `show slots`,
     `show inventory`, `show interface`, `show optical-power`, `show roadm connections`, `show alarms`.
   - `polatis-7000n` (Polatis Series 7000n DirectLight piezoelectric OCS): `admin@<host>>`, `show system`,
     `show cross-connects`, `show port-power`, `connect <in> <out>`, `disconnect <port>`. */
import {portStat,fmtMac,macFor} from '../portTelemetry.ts';
import {portOptic,deviceOnline} from '../hardware.ts';
import {portMedium,type Board,type Device,type PortProfile} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import {cliName,resolveIf,extOf,cloneNet,patchDevice,hostLabel,mask2len,parseCidr,netOf,isIp,ip2n,serialOf,pidOf,uptimeOf,hopsFrom,pingTally,orderedPorts as ports,type NetExt,type IfExt} from './common.ts';
import {runningImage,imagesFor,patchFw} from './firmware.ts';
import * as S from './show.ts';
import type {CliSession,CliResult} from './ios.ts';

type CienaKind='saos10'|'waveserver'|'rls'|'polatis';
type CienaExt=NetExt&{ocsMap?:Record<string,string>};

function cienaKind(d:Device):CienaKind{
 const m=String(d.modelKey??'').toLowerCase();
 if(m==='polatis-7000n')return 'polatis';
 if(m==='ciena-waveserver-5')return 'waveserver';
 if(m==='ciena-rls')return 'rls';
 return 'saos10';
}

export function cienaPrompt(d:Device,s:CliSession):string{
 const k=cienaKind(d),h=hostLabel(d);
 if(k==='polatis')return `admin@${h}>`;
 if(k==='waveserver')return `diag@${h}#`;
 if(k==='rls')return `admin@${h}${s.mode==='config'?'#':'>'}`;
 return `diag@${h}${s.mode==='config'?'#':'>'}`;
}

export function cienaRunning(d:Device):string{
 const k=cienaKind(d),n=extOf(d) as CienaExt,h=hostLabel(d);
 if(k==='polatis'){
  const xc=Object.entries(n.ocsMap??{'OPT-1':'OPT-17','OPT-2':'OPT-18'}).map(([a,z])=>`oxc cross-connect ${a} <-> ${z} state=enabled loss=0.8dB`);
  return [`# Polatis Series 7000n Optical Circuit Switch`,`system hostname ${h}`,...xc].join('\n');
 }
 if(k==='rls'){
  return [`# Ciena 6500 RLS Release 2.6 Configuration`,`system name ${h}`,...ports(d).map(p=>`interface ${cliName(d,p)} admin-state ${d.disabled.includes(p)?'disabled':'enabled'}`)].join('\n');
 }
 if(k==='waveserver'){
  return [`! Ciena Waveserver OS 2.4`,`system set host-name ${h}`,...ports(d).map(p=>`port set port ${cliName(d,p)} state ${d.disabled.includes(p)?'disabled':'enabled'}${n.ifaces?.[p]?.description?` label "${n.ifaces[p]!.description}"`:''}`)].join('\n');
 }
 const L:string[]=[`! Ciena SAOS 10.9.1 TDS Configuration`,`system config hostname ${h}`];
 for(const [v,nm] of Object.entries(n.vlans??{}))L.push(`fds fd fd-vlan-${v} mode vlan vlan-id ${v} description "${nm}"`);
 for(const p of ports(d)){
  const nm=cliName(d,p),c=n.ifaces?.[p];
  L.push(`oc-if:interfaces interface ${nm} config name ${nm} admin-status ${d.disabled.includes(p)?'false':'true'}${c?.mtu?` mtu ${c.mtu}`:''}${c?.description?` description "${c.description}"`:''}`);
  if(c?.ip&&c.mask)L.push(`oc-if:interfaces interface ${nm} ipv4 addresses address ${c.ip} config ip ${c.ip} prefix-length ${mask2len(c.mask)}`);
 }
 for(const r of n.routes??[])L.push(`rib vrf default ipv4 ${r.prefix}/${mask2len(r.mask)} next-hop ${r.nextHop}`);
 if(n.bgp){L.push(`bgp instance '${n.bgp.asn}' config router-id ${n.bgp.routerId??'0.0.0.0'}`);for(const nb of n.bgp.neighbors)L.push(`bgp instance '${n.bgp.asn}' peer '${nb.ip}' config peer-as ${nb.remoteAs}`);}
 return L.join('\n');
}

const boxTable=(title:string,head:string[],rows:string[][])=>{
 const w=head.map((h,i)=>Math.max(h.length,...rows.map(r=>(r[i]??'').length)));
 const sep='+'+w.map(x=>'-'.repeat(x+2)).join('+')+'+';
 const fmt=(r:string[])=>'|'+r.map((c,i)=>` ${(c??'').padEnd(w[i])} `).join('|')+'|';
 const fullW=sep.length-2;
 const topTitle=title?['+'+'-'.repeat(fullW)+'+',`| ${title.padEnd(fullW-1)}|`]:[];
 return [...topTitle,sep,fmt(head),sep,...rows.map(fmt),sep].join('\n');
};

export function runCiena(b:Board,d:Device,session:CliSession,raw:string,rt?:NetRuntime):CliResult{
 const line=raw.trim().replace(/\s+/g,' ');
 const s:CliSession={...session,history:line?[...(session.history??[]),line].slice(-50):session.history};
 const out=(output:string,board=b,next:Partial<CliSession>={},extra:Partial<CliResult>={}):CliResult=>({board,session:{...s,...next},output,...extra});
 if(!line)return out('');
 const k=cienaKind(d),n=extOf(d) as CienaExt;
 let m:RegExpMatchArray|null;

 // --------------------- Polatis Series 7000n Optical Circuit Switch ---------------------
 if(k==='polatis'){
  const xc={...(n.ocsMap??{'OPT-1':'OPT-17','OPT-2':'OPT-18'})};
  const validOcs=new Set(ports(d).map(p=>cliName(d,p).toUpperCase()));
  if(line==='show system'||line==='status'){
   return out([
    `Product        : Polatis Series 7000n DirectLight Optical Circuit Switch`,
    `Matrix Size    : 384x384 Single-Mode All-Optical (1260-1625 nm)`,
    `Software       : Polatis-OSC v6.8.4 (TL1 / NETCONF / gNMI)`,
    `Hostname       : ${hostLabel(d)}`,
    `Serial Number  : ${serialOf(d,'PLT')}`,
    `Insertion Loss : 0.8 dB typical (dark-fiber transparent)`,
    `Uptime         : ${uptimeOf(d).text}`,
   ].join('\n'));
  }
  if(line==='show cross-connects'||line==='show oxc'||line==='show connections'){
   const rows=Object.entries(xc).map(([a,z])=>[a,z,'Bi-Dir','Enabled','0.78 dB','1310/1550 nm']);
   return out(boxTable('OPTICAL CROSS-CONNECT MATRIX',['Ingress Port','Egress Port','Mode','State','Loss','Band'],rows));
  }
  if(line==='show port-power'||line==='show optical-power'){
   const sorted=[...ports(d)].sort((a,b2)=>{const na=cliName(d,a),nb=cliName(d,b2),ta=na.startsWith('TRK-'),tb=nb.startsWith('TRK-');if(ta!==tb)return ta?1:-1;return (parseInt(na.replace(/\D+/g,''),10)||0)-(parseInt(nb.replace(/\D+/g,''),10)||0);});
   const rows=sorted.map(p=>{const nm=cliName(d,p),st=portStat(b,d,p),up=st.state==='up';const peer=xc[nm]??Object.entries(xc).find(([,v])=>v.toUpperCase()===nm.toUpperCase())?.[0]??'unmapped';return [nm,up?'In-Service':'LOS',up?'-1.45 dBm':'-40.00 dBm',peer];});
   return out(boxTable('OPTICAL PORT POWER MONITORS (OPM)',['Port','Signal','Input Power','Cross-Connect'],rows));
  }
  if((m=line.match(/^connect (\S+) (\S+)$/i))){
   const A=m[1].toUpperCase(),Z=m[2].toUpperCase();
   if(!validOcs.has(A)||!validOcs.has(Z)||A===Z)return out(`% Invalid OCS port pair '${A} <-> ${Z}' (valid ports: OPT-1..OPT-32, TRK-1..TRK-4).`);
   const nx=cloneNet(d) as CienaExt;const mp:Record<string,string>={};
   for(const [k0,v0] of Object.entries(xc))if(k0!==A&&k0!==Z&&v0!==A&&v0!==Z)mp[k0]=v0;
   mp[A]=Z;nx.ocsMap=mp;
   return out(`Cross-connect established: ${A} <-> ${Z} (piezo actuation 14 ms)`,patchDevice(b,d.id,{net:nx}));
  }
  if((m=line.match(/^disconnect (\S+)$/i))){
   const P=m[1].toUpperCase();
   const nx=cloneNet(d) as CienaExt;const mp:Record<string,string>={};
   for(const [k0,v0] of Object.entries(xc))if(k0!==P&&v0!==P)mp[k0]=v0;
   nx.ocsMap=mp;
   return out(`Cross-connect released on ${P}.`,patchDevice(b,d.id,{net:nx}));
  }
  if(line==='show running-config')return out(cienaRunning(d));
  if(line==='show version')return out(`Polatis Series 7000n Optical Circuit Switch — Polatis-OSC v6.8.4 (Serial ${serialOf(d,'PLT')}, Uptime ${uptimeOf(d).text})`);
  if(line==='show inventory')return out(boxTable('POLATIS 7000n FRU INVENTORY',['Component','Description','Serial','State'],[['Chassis','Polatis 7000n 384x384 DirectLight OCS',serialOf(d,'PLT'),'IS'],['OPM-Matrix','Piezoelectric Collimator Switch Core',serialOf({...d,id:d.id+'m'},'OPM'),'IS'],['PSU-A','Redundant Hot-Swap AC/DC',serialOf({...d,id:d.id+'a'},'PSU'),'IS'],['PSU-B','Redundant Hot-Swap AC/DC',serialOf({...d,id:d.id+'b'},'PSU'),'IS']]));
  if(line==='show ports'){const rows=ports(d).map(p=>{const nm=cliName(d,p),up=portStat(b,d,p).state==='up';return [nm,nm.startsWith('TRK-')?'MPO Trunk':'LC Duplex','SMF 1260-1625nm',up?'In-Service':'Idle'];});return out(boxTable('OPTICAL PORTS',['Port','Connector','Fiber','State'],rows));}
  if(line==='show alarms')return out('No active optical switch or actuator alarms.');
  if(line==='help'||line==='?')return out('Polatis 7000n OCS commands: show system | show version | show inventory | show ports | show cross-connects | show port-power | show alarms | connect <OPT-A> <OPT-B> | disconnect <OPT-A>');
  return out(`% Invalid OCS command '${line}'. Type 'help'.`);
 }

 // Shared Ciena software upgrade helper (`software install package <pkg>` / `software activate package <pkg>`)
 const cienaSw=(line0:string):CliResult|undefined=>{
  const sm=line0.match(/^software (install|activate)(?: package)? (\S+)$/i);if(!sm)return undefined;
  const img=imagesFor(d).find(x=>x.version===sm[2]||x.file===sm[2]||x.file.startsWith(sm[2]));
  if(!img)return out(`ERROR: Software package '${sm[2]}' not found on chassis.`);
  if(sm[1].toLowerCase()==='install')return out(`Installing software package ${img.version} (${img.file}) ... validated.`,patchFw(b,d.id,st=>{st.install={file:img.file,state:'added'};}));
  return out(`Activating software package ${img.version} ... active.`,patchFw(b,d.id,st=>{st.running=img.file;st.install={file:img.file,state:'activated'};}));
 };
 const swRes=cienaSw(line);if(swRes)return swRes;

 // --------------------- Ciena 6500 RLS (Reconfigurable Line System) ---------------------
 if(k==='rls'){
  if(line==='config'||line==='configure')return out('',b,{mode:'config'});
  if(line==='exit'||line==='end'||line==='return')return out('',b,{mode:'exec'});
  if(line==='show system'||line==='show shelf'||line==='show version'){
   return out(boxTable('CIENA 6500 RLS SYSTEM SUMMARY',['Attribute','Value'],[
    ['Host Name',hostLabel(d)],['Chassis Type','6500-R4 300mm Modular OLS'],['Software Release',runningImage(d)?.version??'RLS-02.06.01'],
    ['Band Plan','C+L Band Flexible Grid (CDC-F ROADM)'],['Serial Number',serialOf(d,'RLS')],['Uptime',uptimeOf(d).text],
   ]));
  }
  if(line==='show amp'||line==='show amplifiers'){
   return out(boxTable('6500 RLS EDFA / RAMAN AMPLIFIERS',['Slot/Amp','Stage','Mode','Target Gain','Tilt','Total Out (dBm)','Pump State'],[
    ['2/BA-1','Booster C-Band','Gain-Clamp','18.5 dB','-0.8 dB','+16.50','Laser-On (Normal)'],
    ['2/PA-1','Pre-Amp C-Band','Gain-Clamp','21.0 dB','0.0 dB','+4.20','Laser-On (Normal)'],
    ['3/BA-1','Booster C-Band','Gain-Clamp','18.5 dB','-0.8 dB','+16.45','Laser-On (Normal)'],
   ]));
  }
  if(line==='show osc'){
   return out(boxTable('OPTICAL SUPERVISORY CHANNEL (1511 nm)',['Slot/Port','Admin','Link State','Tx Power','Rx Power','OSPF Adj'],[
    ['41/OSC-1','Enabled','Up','-2.10 dBm','-14.80 dBm','Full'],['41/OSC-2','Enabled','Up','-2.05 dBm','-15.10 dBm','Full'],
   ]));
  }
  if(line==='show ntp'){const svs=n.services?.ntp?.servers??['time.ciena.local'];return out(boxTable('NTP SERVERS',['Server','Stratum','State'],svs.map(x=>[x,'2','Synchronized'])));}
  if(line==='show users'){const us=n.users??[];return out(boxTable('RLS USER ACCOUNTS',['Username','Access Level','Session'],[['admin','super-user','active (CLI)'],...us.map(u=>[u.name,(u.privilege??15)>=15?'super-user':'operator','idle'])]));}
  if(line==='show slots'||line==='show inventory'){
   return out(boxTable('6500 RLS SHELF SLOTS',['Slot','Card Type','Admin','Oper','Serial'],[
    ['1','CTM (Control & Timing Module)','Enabled','IS (Normal)',serialOf({...d,id:d.id+'s1'},'CTM')],
    ['2','RLD-C1 (C-Band Degree-1 WSS + EDFA)','Enabled','IS (Normal)',serialOf({...d,id:d.id+'s2'},'RLD')],
    ['3','RLD-C2 (C-Band Degree-2 WSS + EDFA)','Enabled','IS (Normal)',serialOf({...d,id:d.id+'s3'},'RLD')],
    ['4','SMD-16 (16-ch Colorless Mux/Demux)','Enabled','IS (Normal)',serialOf({...d,id:d.id+'s4'},'SMD')],
    ['41','AP (Access Panel — OSC / Telemetry)','Enabled','IS (Normal)',serialOf({...d,id:d.id+'s41'},'AP')],
   ]));
  }
  if(line==='show optical-power'||line==='show interface'){
   const rows=ports(d).map(p=>{
    const nm=cliName(d,p),st=portStat(b,d,p),up=st.state==='up'&&!d.disabled.includes(p);
    const isLine=/^Express-/i.test(nm),tx=up?(isLine?'+16.50 dBm':'+1.20 dBm'):'-40.00 dBm',rx=up?(isLine?'-8.40 dBm':'-2.10 dBm'):'-40.00 dBm';
    return [nm,isLine?'ROADM Optical Trunk':'C/L-Band Add/Drop',d.disabled.includes(p)?'Disabled':'Enabled',up?'IS':'OOS-LOS',tx,rx];
   });
   return out(boxTable('6500 RLS OPTICAL INTERFACES',['Interface','Role','Admin','State','Total Tx','Total Rx'],rows));
  }
  if(line==='show roadm connections'||line==='show connections'){
   return out(boxTable('WSS ROADM NMC CROSS-CONNECTS',['ID','Center Freq','Width','Ingress','Egress','Target Power','State'],[
    ['NMC-193100','193.100 THz','75.0 GHz','DWDM-3 (Add)','DWDM-1 (Deg-1)','-1.0 dBm','In-Service'],
    ['NMC-193200','193.200 THz','75.0 GHz','DWDM-4 (Add)','DWDM-2 (Deg-2)','-1.0 dBm','In-Service'],
   ]));
  }
  if(line==='show alarms'){
   const down=ports(d).filter(p=>!d.disabled.includes(p)&&portStat(b,d,p).state!=='up'&&b.cables.some(c=>c.a.device===d.id&&c.a.port===p||c.b.device===d.id&&c.b.port===p));
   if(!down.length)return out('No active alarms.');
   return out(boxTable('ACTIVE ALARMS',['Severity','Source','Condition','Time'],down.map(p=>['CRITICAL',cliName(d,p),'OPTICAL-LOS',new Date().toISOString().slice(11,19)])));
  }
  if(line==='show running-config')return out(cienaRunning(d));
  if((m=line.match(/^set interface (\S+) admin-state (enabled|disabled)$/i))){const p=resolveIf(d,m[1]);if(!p)return out(`% Unknown interface ${m[1]}`);const dis=new Set(d.disabled);if(m[2].toLowerCase()==='disabled')dis.add(p);else dis.delete(p);return out('',patchDevice(b,d.id,{disabled:[...dis]}));}
  if(line==='help'||line==='?')return out('Ciena 6500 RLS commands: show system | show slots | show optical-power | show roadm connections | show alarms | show running-config');
  return out(`% Unknown command '${line}'. Type 'help'.`);
 }

 // --------------------- Ciena Waveserver 5 (Coherent Optical Transport) ---------------------
 if(k==='waveserver'){
  if(line==='software show'||line==='show version'){
   return out(boxTable('WAVESERVER SOFTWARE STATUS',['Attribute','Value'],[
    ['Running Package',runningImage(d)?.version??'waveserver-2.4.02'],['Release Status','GA'],['Host Name',hostLabel(d)],['Chassis','Waveserver 5 (4 × WaveLogic 5e/6e Sleds)'],['Uptime',uptimeOf(d).text],
   ]));
  }
  if(line==='chassis show'){
   return out(boxTable('WAVESERVER 5 CHASSIS',['Module','Type','State','Temp (C)','Serial'],[
    ['Chassis','Waveserver 5 (2RU)','OK','27.4',serialOf(d,'WS5')],
    ['Sled-1','WL5e 4×400G QSFP-DD + 2×400G-ZR+','OK','41.2',serialOf({...d,id:d.id+'1'},'WL5')],
    ['Sled-2','WL5e 4×400G QSFP-DD + 2×400G-ZR+','OK','40.8',serialOf({...d,id:d.id+'2'},'WL5')],
    ['Sled-3','WL5e 4×400G QSFP-DD + 2×400G-ZR+','OK','41.0',serialOf({...d,id:d.id+'3'},'WL5')],
    ['Sled-4','WL5e 4×400G QSFP-DD + 2×400G-ZR+','OK','40.5',serialOf({...d,id:d.id+'4'},'WL5')],
    ['PSU-1','1600W AC/HVDC','OK','31.0',serialOf({...d,id:d.id+'p1'},'PSU')],
    ['PSU-2','1600W AC/HVDC','OK','30.5',serialOf({...d,id:d.id+'p2'},'PSU')],
   ]));
  }
  if(line==='port show'){
   const rows=ports(d).map(p=>{const nm=cliName(d,p),st=portStat(b,d,p),dis=d.disabled.includes(p),ln=/^(Line-|[12]-L)/i.test(nm);return [nm,ln?'OTUk/Line':'400GE Client',dis?'Disabled':'Enabled',st.state==='up'&&!dis?'Up':'Down','400G'];});
   return out(boxTable('PORT SUMMARY',['Port','Type','Admin','Oper','Rate'],rows));
  }
  if(line==='ptp show'||line==='xcvr show'){
   const lines=ports(d).filter(p=>/^(Line-|[12]-L)/i.test(cliName(d,p)));
   const ps=lines.length?lines:ports(d).slice(0,4);
   const rows=ps.map((p,i)=>{const nm=cliName(d,p),st=portStat(b,d,p),up=st.state==='up'&&!d.disabled.includes(p);
    return [nm,`193.${10+i*10} THz`,'400G-ZR+ 16QAM',up?'-1.00 dBm':'-40.00 dBm',up?'-4.20 dBm':'-40.00 dBm',up?'28.4 dB':'0.0 dB',up?'142 ps/nm':'0 ps/nm',up?'In-Service':'LOS'];});
   return out(boxTable('COHERENT PHOTONIC TERMINATION POINTS (WaveLogic)',['PTP','Frequency','Modulation','Tx Power','Rx Power','OSNR','CD','State'],rows));
  }
  if(line==='service show'){
   return out(boxTable('MOTR / TRIBUTARY SERVICES',['Service','Client Port','Line PTP','Rate','State'],[
    ['svc-400ge-1','Client-1/1','Line-1/1','400GE','Up'],['svc-400ge-2','Client-1/2','Line-1/2','400GE','Up'],
   ]));
  }
  if(line==='lldp show'||line==='lldp show neighbors')return out(S.showLldp(b,d,false));
  if(line==='pm show'||line==='pm show ptp'){const ps=ports(d).slice(0,4);return out(boxTable('15-MIN OPTICAL PERFORMANCE MONITORING (PM)',['PTP','Pre-FEC BER','Post-FEC Uncorr','Q-Factor (dB)','ES','SES'],ps.map(p=>[cliName(d,p),'1.2e-04','0','11.8','0','0'])));}
  if(line==='ntp show'){const svs=n.services?.ntp?.servers??['pool.ntp.org'];return out(boxTable('WAVESERVER NTP',['Server','State','Stratum'],svs.map(x=>[x,'Synced','2'])));}
  if(line==='system show')return out(boxTable('WAVESERVER 5 SYSTEM',['Field','Value'],[['Host Name',hostLabel(d)],['Chassis','Waveserver 5'],['Software',runningImage(d)?.version??'waveserver-2.4.02'],['Serial',serialOf(d,'WS5')],['Uptime',uptimeOf(d).text]]));
  if(line==='ip interface show'){const mg=(n as {mgmt?:{ip?:string;mask?:string}}).mgmt;return out(boxTable('MANAGEMENT IP INTERFACES',['Interface','IPv4','Admin','Oper'],[['DCN-Mgmt',mg?.ip&&mg?.mask?`${mg.ip}/${mask2len(mg.mask)}`:'192.168.1.10/24','Enabled','Up']]));}
  if(line==='alarms show'||line==='show alarms')return out('No active chassis or optical line alarms.');
  if(line==='configuration show'||line==='show running-config')return out(cienaRunning(d));
  if(line==='configuration save'){const nx=cloneNet(d);nx.saved=true;return out('Configuration saved to non-volatile flash.',patchDevice(b,d.id,{net:nx}));}
  if((m=line.match(/^port set port (\S+) state (enabled|disabled)(?: label "([^"]*)")?$/i))){
   const p=resolveIf(d,m[1]);if(!p)return out(`ERROR: Port ${m[1]} not found`);
   const dis=new Set(d.disabled);if(m[2].toLowerCase()==='disabled')dis.add(p);else dis.delete(p);
   const nx=cloneNet(d);if(m[3])(nx.ifaces??={})[p]={...(nx.ifaces?.[p]??{}),description:m[3]};
   return out('',patchDevice(b,d.id,{disabled:[...dis],net:nx}));
  }
  if((m=line.match(/^system set host-name (\S+)$/i)))return out('',patchDevice(b,d.id,{name:m[1]}));
  if(line==='help'||line==='?')return out('Waveserver 5 commands: software show | chassis show | port show | ptp show | xcvr show | service show | lldp show | alarms show | port set port <P> state enabled|disabled | configuration save');
  return out(`SHELL PARSER FAILURE: '${line}' — unknown Waveserver command (type 'help').`);
 }

 // --------------------- Ciena SAOS 10 (`ciena-8112` Packet / XGS-PON OLT Router) ---------------------
 if(line==='config'||line==='configure')return out('',b,{mode:'config'});
 if(line==='exit'||line==='return'||line==='end'){if(s.mode==='config')return out('',b,{mode:'exec'});return out('');}
 if(line==='software show'||line==='show version'){
  const ver=runningImage(d)?.version??'saos-10-09-01-0188';
  return out(boxTable('SOFTWARE PACKAGE SUMMARY',['Attribute','Value'],[
   ['Running package version',ver],['Active bank','A'],['Bootloader version','2024.03'],['Host Name',hostLabel(d)],['Platform','Ciena 8112 Coherent Aggregation / PON OLT'],['Uptime',uptimeOf(d).text],
  ]));
 }
 if(line==='chassis show'){
  return out(boxTable('CHASSIS CAPABILITIES & HEALTH',['Unit','Model','Serial','Temp (C)','Admin','Oper'],[
   ['Chassis','8112 (1RU 100G/XGS-PON)',serialOf(d,'CNA'),'33.8','Enabled','Enabled'],
   ['PSU-A','AC/DC Redundant Feed',serialOf({...d,id:d.id+'pa'},'PSU'),'29.0','Enabled','Enabled'],
   ['PSU-B','AC/DC Redundant Feed',serialOf({...d,id:d.id+'pb'},'PSU'),'29.4','Enabled','Enabled'],
  ]));
 }
 if(line==='port show'||line==='port show status'){
  const rows=ports(d).map(p=>{
   const nm=cliName(d,p),st=portStat(b,d,p),dis=d.disabled.includes(p),op=portOptic(d,p);
   const mode=op==='XGSPON-OLT'?'XGS-PON OLT':`${st.speed>=1000?`${st.speed/1000}G`:`${st.speed}M`}FD`;
   return [nm,mode,dis?'Disabled':'Enabled',st.state==='up'&&!dis?'Up':'Down',String(n.ifaces?.[p]?.mtu??9100),n.ifaces?.[p]?.description??''];
  });
  return out(boxTable('PORT TABLE',['Port','Mode/Speed','Admin','Oper','MTU','Description'],rows));
 }
 if((m=line.match(/^xcvr show(?: port (\S+))?$/))){
  const ps=m[1]?[resolveIf(d,m[1])].filter((x):x is string=>Boolean(x)):ports(d);
  if(m[1]&&!ps.length)return out(`ERROR: Port ${m[1]} does not exist`);
  const rows=ps.map(p=>{
   const nm=cliName(d,p),op=portMedium(d,p)==='fiber'?portOptic(d,p):'RJ45',st=portStat(b,d,p),dm=st.dom;
   if(op==='empty')return [nm,'Empty','-','-','-','-'];
   const wl=op==='XGSPON-OLT'?'1577nm Tx / 1270nm Rx':/LR|DR|ER|ZR/.test(op)?'1310 nm':'850 nm';
   return [nm,op,op==='XGSPON-OLT'?'CIENA-TIBIT':'CIENA',wl,dm?`${dm.tx.toFixed(2)} dBm`:'N/A',dm?`${dm.rx.toFixed(2)} dBm`:'N/A'];
  });
  return out(boxTable('TRANSCEIVER INVENTORY & DIAGNOSTICS',['Port','Type','Vendor','Wavelength','Tx Power','Rx Power'],rows));
 }
 if(line==='pon olt show'||line==='pon onu show'){
  const oltPorts=ports(d).filter(p=>portOptic(d,p)==='XGSPON-OLT');
  if(!oltPorts.length)return out('No XGS-PON Micro-OLT transceivers plugged (insert an `XGSPON-OLT` pluggable into an SFP28 port).');
  const rows=oltPorts.map(p=>{
   const st=portStat(b,d,p);
   return [cliName(d,p),'ITU-T G.9807.1 XGS-PON','10G / 10G','1577 / 1270 nm',st.state==='up'?'Active (1 ONU ranged)':'Down (0 ONUs)','+4.20 dBm'];
  });
  return out(boxTable('XGS-PON MICRO-OLT STATUS',['Port','Standard','Down/Up','Tx/Rx WL','PON State','OLT Launch'],rows));
 }
 if(line==='fds show'){
  const rows=Object.entries(S.vlanDb(d)).map(([v,nm])=>[`fd-vlan-${v}`,'vlan',v,nm||'']);
  return out(boxTable('FORWARDING DOMAINS (FDS)',['FD Name','Mode','VLAN ID','Description'],rows));
 }
 if(line==='fdb show'){
  const macs=rt?rt.macTable(b,d.id):[];
  return out(boxTable('MAC FORWARDING DATABASE',['FD','VLAN','MAC Address','Logical Port','Type'],macs.map(x=>[`fd-vlan-${x.vlan}`,String(x.vlan),fmtMac(x.mac),cliName(d,resolveIf(d,x.port)??x.port),x.type])));
 }
 if(line==='ip interface show'){
  const rows:string[][]=[];
  for(const [lp,lb] of Object.entries(n.loopbacks??{}))if(lb.ip&&lb.mask)rows.push([`lb${lp}`,`${lb.ip}/${mask2len(lb.mask)}`,'Enabled','Up']);
  for(const [v,sv] of Object.entries(n.svis??{}))if(sv.ip&&sv.mask)rows.push([`vlan${v}`,`${sv.ip}/${mask2len(sv.mask)}`,sv.shutdown?'Disabled':'Enabled',sv.shutdown?'Down':'Up']);
  for(const p of ports(d)){const c=n.ifaces?.[p];if(c?.ip&&c.mask)rows.push([cliName(d,p),`${c.ip}/${mask2len(c.mask)}`,d.disabled.includes(p)?'Disabled':'Enabled',portStat(b,d,p).state==='up'?'Up':'Down']);}
  return out(boxTable('IP INTERFACES (OC-IF)',['Interface','IPv4 Prefix','Admin','Oper'],rows));
 }
 if(line==='rib show'||line==='ip route show'){
  const rs=(rt?rt.routes(b,d.id):S.computeRoutes(b,d)).filter(r=>r.code!=='L');
  return out(boxTable('IPV4 RIB (VRF default)',['Proto','Prefix','Next Hop','Interface','AD/Metric'],rs.map(r=>[r.code,`${r.prefix}/${mask2len(r.mask)}`,r.nextHop??'connected',r.iface?cliName(d,resolveIf(d,r.iface)??r.iface):'-',`${r.ad}/${r.metric}`])));
 }
 if(line==='bgp peer show'){
  const bg=n.bgp;if(!bg)return out('No BGP instance configured.');
  const rs=rt?.routes(b,d.id)??[],arp=rt?.arp(b,d.id)??[];
  const rows=bg.neighbors.map(nb=>{
   const pd=b.devices.find(x=>Object.values(x.net?.ifaces??{}).some(i=>i.ip===nb.ip));
   const est=(!pd||deviceOnline(pd))&&(arp.some(a=>a.ip===nb.ip)||rs.some(r=>r.nextHop===nb.ip)||rs.some(r=>r.code==='C'&&ip2n(nb.ip)>=ip2n(r.prefix)&&ip2n(nb.ip)<ip2n(r.prefix)+2**(32-mask2len(r.mask))));
   return [nb.ip,String(nb.remoteAs),est?'Established':'Active',String(rs.filter(r=>r.code==='B'&&r.nextHop===nb.ip).length)];
  });
  return out(boxTable(`BGP PEERS (AS ${bg.asn}, Router-ID ${bg.routerId??'0.0.0.0'})`,['Peer','Remote AS','State','PfxRcd'],rows));
 }
 if(line==='ospf neighbor show'){
  const nb=rt?rt.ospfNeighbors(b,d.id):[];
  return out(boxTable('OSPF NEIGHBORS',['Router ID','Neighbor IP','Interface','State'],nb.map(x=>[x.routerId,x.neighbor,cliName(d,resolveIf(d,x.iface)??x.iface),`${x.state}/${x.role}`])));
 }
 if(line==='isis neighbor show'){
  const nb=rt?.isisNeighbors?.(b,d.id)??[];
  return out(boxTable('IS-IS ADJACENCIES',['System ID','Interface','Level','State','Hold (s)'],nb.map(x=>[x.systemId,cliName(d,resolveIf(d,x.iface)??x.iface),x.level,x.state,String(x.holdTime)])));
 }
 if(line==='bfd session show'){
  const bs=rt?.bfdNeighbors?.(b,d.id)??[];
  return out(boxTable('BFD SESSIONS',['Peer IP','Interface','State','Tx/Rx (ms)','Mult'],bs.map(x=>[x.neighborIp,cliName(d,resolveIf(d,x.iface)??x.iface),x.state.toUpperCase(),`${x.txMs}/${x.rxMs}`,String(x.mult)])));
 }
 if(line==='lacp show'||line==='agg show'){
  const lags=ports(d).filter(p=>n.ifaces?.[p]?.channelGroup);
  return out(boxTable('LACP AGGREGATION',['Member Port','LAG','Mode','Oper'],lags.map(p=>[cliName(d,p),`agg${n.ifaces![p]!.channelGroup!.id}`,n.ifaces![p]!.channelGroup!.mode,portStat(b,d,p).state])));
 }
 if(line==='stp show'||line==='rstp show'){
  const x=S.stpInstance(b,d,rt);
  return out(boxTable(`RSTP / MSTP (Root ${x.rootPrio}.${x.mac(x.root)})`,['Port','Role','State','Cost'],x.rows.map(r=>[cliName(d,r.port),r.role,r.state,String(r.cost)])));
 }
 if(line==='ntp show'){const svs=n.services?.ntp?.servers??[];return out(boxTable('NTP CLIENT',['Server','State','Stratum'],(svs.length?svs:['unconfigured']).map(x=>[x,svs.length?'Reachable (Synced)':'Idle',svs.length?'3':'-'])));}
 if(line==='system show')return out(boxTable('SAOS 10 SYSTEM',['Property','Value'],[['Host Name',hostLabel(d)],['Model',pidOf(d)],['Serial',serialOf(d,'CNA')],['Software',runningImage(d)?.version??'saos-10-09-01-0188'],['Uptime',uptimeOf(d).text],['Time (UTC)',new Date().toUTCString()]]));
 if(line==='user show'){const us=n.users??[];return out(boxTable('LOCAL USERS',['User','Role','Status'],[['diag','super','enabled'],...us.map(u=>[u.name,(u.privilege??15)>=15?'super':'operator','enabled'])]));}
 if(line==='arp show'){const a=rt?.arp(b,d.id)??[];return out(boxTable('ARP CACHE',['IPv4 Address','MAC Address','Interface'],a.map(x=>[x.ip,fmtMac(x.mac),cliName(d,resolveIf(d,x.iface)??x.iface)])));}
 if(line==='log show'||line==='logging show')return out(`${new Date().toISOString()} ${hostLabel(d)} cn-system[412]: INFO SAOS-10 chassis operational (${ports(d).filter(p=>portStat(b,d,p).state==='up').length} ports link-up)`);
 if(line==='lldp show'||line==='lldp show neighbors')return out(S.showLldp(b,d,false));
 if(line==='alarms show')return out('No active chassis or port alarms.');
 if(line==='configuration show'||line==='show running-config')return out(cienaRunning(d));
 if(line==='configuration save'){const nx=cloneNet(d);nx.saved=true;return out('Saving running configuration to startup datastore ... done.',patchDevice(b,d.id,{net:nx}));}
 if((m=line.match(/^ping(?: ip destination)? (\S+)$/))){if(!rt)return out('% engine not loaded');const ip=isIp(m[1])?m[1]:rt.resolve(b,m[1]);if(!ip)return out(`Unknown host ${m[1]}`);const r=rt.ping(b,d.id,ip,{count:4}),t=pingTally(r.events,d.id,4,r.ok);
  return out([`PING ${ip} (${ip}): 56 data bytes`,`4 packets transmitted, ${t.replies} packets received, ${(4-t.replies)*25}% packet loss`].join('\n'),b,{},{events:r.events});}
 if((m=line.match(/^traceroute(?: ip destination)? (\S+)$/))){if(!rt)return out('% engine not loaded');const ip=isIp(m[1])?m[1]:rt.resolve(b,m[1]);if(!ip)return out(`Unknown host ${m[1]}`);const r=rt.traceroute(b,d.id,ip);
  return out(hopsFrom(r.output,r.events,r).map((h,i)=>` ${i+1}  ${h??'* * *'}`).join('\n'),b,{},{events:r.events});}

 // SAOS 10 `config` mode statements
 if(s.mode==='config'){
  const edit=(fn:(x:NetExt,pp:Record<string,PortProfile>,dis:Set<string>)=>string|void,name?:string):CliResult=>{
   const x=cloneNet(d),pp={...(d.portProfiles??{})},dis=new Set(d.disabled);x.ipRouting=true;x.saved=false;
   const err=fn(x,pp,dis);if(typeof err==='string'&&err)return out(err);
   return out('',patchDevice(b,d.id,{net:x,portProfiles:pp,disabled:[...dis],...(name?{name}:{})}));
  };
  if((m=line.match(/^system config hostname (\S+)$/)))return edit(()=>{},m[1]);
  if((m=line.match(/^fds fd (\S+) mode vlan vlan-id (\d+)(?: description "([^"]*)")?$/)))return edit(x=>{(x.vlans??={})[m![2]]=m![3]??m![1];});
  if((m=line.match(/^oc-if:interfaces interface (\S+) config(?: name \S+)?(?: admin-status (true|false))?(?: mtu (\d+))?(?: description "([^"]*)")?$/))){
   const p=resolveIf(d,m[1]);if(!p)return out(`ERROR: Unknown interface ${m[1]}`);
   return edit((x,_pp,dis)=>{const ic=((x.ifaces??={})[p]??={}) as IfExt&{description?:string};if(m![2]==='false')dis.add(p);if(m![2]==='true')dis.delete(p);if(m![3])ic.mtu=+m![3];if(m![4]!==undefined)ic.description=m![4];});
  }
  if((m=line.match(/^oc-if:interfaces interface (\S+) ipv4 addresses address (\S+) config ip \S+ prefix-length (\d+)$/))){
   const p=resolveIf(d,m[1]),c=parseCidr(`${m[2]}/${m[3]}`);if(!p||!c)return out('ERROR: Invalid interface or IPv4 prefix');
   return edit((x,pp)=>{{(x.ifaces??={})[p]={...(x.ifaces[p]??{}),ip:c.ip,mask:c.mask,routed:true};delete pp[p];}});
  }
  if((m=line.match(/^rib vrf default ipv4 (\S+) next-hop (\S+)$/))){const c=parseCidr(m[1]);if(!c||!isIp(m[2]))return out('ERROR: Invalid static route');return edit(x=>{const pfx=netOf(c.ip,c.mask);x.routes=[...(x.routes??[]).filter(r=>!(r.prefix===pfx&&r.mask===c.mask)),{prefix:pfx,mask:c.mask,nextHop:m![2]}];});}
  if((m=line.match(/^bgp instance '?(\d+)'? config router-id (\S+)$/)))return edit(x=>{x.bgp??={asn:+m![1],neighbors:[],networks:[]};x.bgp.routerId=m![2];});
  if((m=line.match(/^bgp instance '?(\d+)'? peer '?(\S+?)'? config peer-as (\d+)$/)))return edit(x=>{x.bgp??={asn:+m![1],neighbors:[],networks:[]};x.bgp.neighbors=[...x.bgp.neighbors.filter(y=>y.ip!==m![2]),{ip:m![2],remoteAs:+m![3]}];});
  return out(`ERROR: Unknown SAOS 10 config statement: '${line}'`);
 }

 if(line==='help'||line==='?')return out(['SAOS 10 operational commands:','  software show | chassis show | port show | xcvr show | pon olt show','  fds show | fdb show | ip interface show | rib show | bgp peer show | lldp show','  configuration show | configuration save | config (enter TDS config mode)'].join('\n'));
 if(/^(enable|conf t|configure terminal|show ip interface brief)$/.test(line))return out(`SHELL PARSER FAILURE: '${line}' — Ciena SAOS 10 uses noun-verb commands (e.g. \`port show\`, \`ip interface show\`, \`rib show\`, \`config\`).`);
 return out(`SHELL PARSER FAILURE: '${line}' — unknown command (type 'help').`);
}
