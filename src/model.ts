export type NodeId='host'|'access'|'core';
export type Optic='SR'|'LR'|'empty';
export type Exercise='uplink'|'vlan';
export type Evidence=Readonly<{rev:number;kind:'interface'|'optics'|'vlan'|'trunk'}>;
export type Lab=Readonly<{exercise:Exercise;power:boolean;optic:Optic;admin:boolean;accessVlan:10|20;allowed:readonly (10|20)[];rev:number;evidence:Evidence|null;trace:'idle'|'blocked'|'reachable'|'verified'}>;
export const initial:Lab={exercise:'uplink',power:true,optic:'LR',admin:true,accessVlan:10,allowed:[10],rev:0,evidence:null,trace:'idle'};
export const scenario=(exercise:Exercise):Lab=>exercise==='vlan'?{...initial,exercise,optic:'SR',accessVlan:20}:initial;
export const link=(s:Lab)=>!s.power?{up:false,why:'Access switch is in simulated maintenance.'}:!s.admin?{up:false,why:'The access uplink is administratively down.'}:s.optic==='empty'?{up:false,why:'The access uplink cage is empty.'}:s.optic!=='SR'?{up:false,why:'LR optic on a modeled SR multimode link. The peer uses SR.'}:{up:true,why:'Both ends use SR on the modeled multimode link.'};
export const forwarding=(s:Lab)=>{const l=link(s);return !l.up?l:s.accessVlan!==10?{up:false,why:`The untagged laptop frame enters VLAN ${s.accessVlan} on Gi1/0/1. It cannot reach the VLAN 10 SVI.`}:!s.allowed.includes(10)?{up:false,why:'Te1/1/1 has physical carrier but does not allow VLAN 10 on the trunk.'}:{up:true,why:'Gi1/0/1 assigns VLAN 10 and the trunk allows VLAN 10 toward the core.'};};
export const focusPort=(s:Lab)=>s.exercise==='vlan'&&s.accessVlan!==10?'Gi1/0/1':'Te1/1/1';
export type Change={type:'power'}|{type:'optic';optic:Optic}|{type:'admin';enabled:boolean}|{type:'vlan';vlan:10|20}|{type:'trunk';allowed:readonly (10|20)[]};
export function change(s:Lab,a:Change):{lab:Lab;text:string}{
 if(a.type==='optic'&&s.power)return {lab:s,text:'Swap blocked. Put the simulated chassis in maintenance first.'};
 const next=a.type==='power'?{...s,power:!s.power}:a.type==='optic'?{...s,optic:a.optic}:a.type==='admin'?{...s,admin:a.enabled}:a.type==='vlan'?{...s,accessVlan:a.vlan}:{...s,allowed:a.allowed};
 if(next.power===s.power&&next.optic===s.optic&&next.admin===s.admin&&next.accessVlan===s.accessVlan&&next.allowed.join()===s.allowed.join())return {lab:s,text:'No change.'};
 const text=a.type==='vlan'?`Gi1/0/1 is now in VLAN ${next.accessVlan}. `+forwarding(next).why:a.type==='trunk'?`Trunk allows VLAN ${next.allowed.join(', ')}. `+forwarding(next).why:link(next).why;
 return {lab:{...next,rev:s.rev+1,evidence:null,trace:'idle'},text};
}
export function verifiedEvidence(s:Lab){return s.evidence?.rev===s.rev&&(s.exercise==='vlan'?(s.evidence.kind==='vlan'):(s.evidence.kind==='interface'||s.evidence.kind==='optics'));}
export function trace(s:Lab){const f=forwarding(s);return {lab:{...s,trace:f.up?(verifiedEvidence(s)?'verified':'reachable'):'blocked'} as Lab,nodes:(f.up?['host','access','core','access','host']:s.power?['host','access']:['host']) as NodeId[],text:f.up?'The modeled ARP request reached the core SVI and the reply returned. This verifies local reachability, not Internet service.':(!s.power?'The request cannot reach the powered-off access switch. ':link(s).up?'ARP stops at the access switch despite green carrier. ':'The request stops at the access uplink. ')+f.why};}
export const commands=['show interfaces status','show interfaces transceiver detail','show interfaces counters errors','show running-config interface Te1/1/1','show running-config interface Gi1/0/1','show vlan brief','show interfaces trunk','configure terminal'] as const;
export type Mode='exec'|'config'|'port'|'access-port';
export function cli(s:Lab,mode:Mode,raw:string):{lab:Lab;mode:Mode;text:string}{
 const c=raw.trim().toLowerCase().replace(/\s+/g,' ').replace(/^sh /,'show ').replace(/^show int /,'show interfaces ').replace(/^conf t$/,'configure terminal').replace(/^int /,'interface ').replace(/^(no )?shut$/,'$1shutdown');
 const state=link(s),out=(text:string,lab=s,m=mode)=>({lab,mode:m,text});const evidence=(kind:Evidence['kind']):Lab=>({...s,evidence:{rev:s.rev,kind}});
 if(c==='?'||c==='help')return out((mode==='exec'?commands:mode==='config'?['interface Gi1/0/1','interface Te1/1/1','end']:mode==='access-port'?['switchport access vlan 10','switchport access vlan 20','exit','end']:['shutdown','no shutdown','switchport trunk allowed vlan 10,20','exit','end']).join('\n'));
 if(!s.power)return out('No response: the simulated chassis is in maintenance.',s,'exec');
 if(c==='end')return out('Returned to privileged EXEC.',s,'exec');
 if(c==='exit'&&mode!=='exec')return out('Exited current configuration context.',s,mode==='config'?'exec':'config');
 if(c==='configure terminal'&&mode==='exec')return out('Enter configuration commands one per line.',s,'config');
 if(/^interface (te|tengigabitethernet)1\/1\/1$/.test(c)&&mode==='config')return out('Selected uplink Te1/1/1.',s,'port');
 if(/^interface (gi|gigabitethernet)1\/0\/1$/.test(c)&&mode==='config')return out('Selected laptop port Gi1/0/1.',s,'access-port');
 if((c==='shutdown'||c==='no shutdown')&&mode==='port'){const r=change(s,{type:'admin',enabled:c==='no shutdown'});return out(r.text,r.lab);}
 const v=c.match(/^switchport access vlan (10|20)$/);if(v&&mode==='access-port'){const r=change(s,{type:'vlan',vlan:Number(v[1]) as 10|20});return out(r.text,r.lab);}
 const t=c.match(/^switchport trunk allowed vlan ((?:10|20)(?:,\s*(?:10|20))?)$/);if(t&&mode==='port'){const allowed=[...new Set(t[1].split(',').map(x=>Number(x) as 10|20))].sort();const r=change(s,{type:'trunk',allowed});return out(r.text,r.lab);}
 if(mode!=='exec')return out('Command not modeled in this context. Use ? for practice commands or end for show commands.');
 if(c==='show interfaces status')return out(`Port       Status        VLAN\nGi1/0/1    connected     ${s.accessVlan}\nTe1/1/1    ${!s.admin?'disabled':state.up?'connected':'notconnect'}     trunk`,evidence('interface'));
 if(c==='show vlan brief')return out(`VLAN  Name      Status   Access ports\n10    USERS     active   ${s.accessVlan===10?'Gi1/0/1':'—'}\n20    STAGING   active   ${s.accessVlan===20?'Gi1/0/1':'—'}`,evidence('vlan'));
 if(c==='show interfaces trunk')return out(`Port       Operational     VLANs allowed\nTe1/1/1    ${state.up?'trunking':'not-trunking'}      ${s.allowed.join(',')}`,evidence('trunk'));
 if(c==='show interfaces transceiver detail')return out(`Te1/1/1 — simulated optical telemetry\nLocal: ${s.optic==='empty'?'no transceiver':s.optic==='SR'?'10GBASE-SR · 850 nm':'10GBASE-LR · 1310 nm'}\nPeer: SR · 850 nm · multimode\nReceive: ${state.up?'within teaching range':'no usable receive signal'}\n${state.why}`,evidence('optics'));
 if(c==='show interfaces counters errors')return out('Error counters are not modeled. Link status is '+(state.up?'up.':'down.'));
 if(c==='show running-config interface te1/1/1')return out(`interface TenGigabitEthernet1/1/1\n switchport mode trunk\n switchport trunk allowed vlan ${s.allowed.join(',')}\n ${s.admin?'no shutdown':'shutdown'}`);
 if(c==='show running-config interface gi1/0/1')return out(`interface GigabitEthernet1/0/1\n switchport mode access\n switchport access vlan ${s.accessVlan}`);
 return out('Command not modeled. Type ? for supported practice commands.');
}
export function tutor(s:Lab){const l=link(s),f=forwarding(s);if(s.trace==='idle'&&s.rev===0&&!s.evidence)return {heading:'Prove where it stops',why:s.exercise==='vlan'?'The uplink LED is green. Trace ARP to see whether the laptop actually reaches its gateway.':'Trace the laptop’s ARP request. A good local cable does not guarantee the uplink is up.',action:'Trace request'};if(!s.power)return {heading:'Inspect in maintenance',why:'The switch cannot forward while off. Install the correct optic if required, then power it back on.',action:'Hardware'};if(!s.admin)return {heading:'Restore the port’s admin state',why:'The interface is disabled in configuration. Select Te1/1/1 and use no shutdown.',action:'Console'};if(!l.up)return {heading:'Compare the two optics',why:l.why+' Open Hardware to inspect the highlighted cage and replace the mismatched part.',action:'Hardware'};if(!f.up)return {heading:s.accessVlan!==10?'Check the laptop’s access VLAN':'Check the uplink’s allowed VLANs',why:f.why+' Verify with '+(s.accessVlan!==10?'show vlan brief.':'show interfaces trunk.'),action:'Console'};if(!verifiedEvidence(s))return {heading:'Verify the repaired state',why:s.exercise==='vlan'?'Run show vlan brief to verify the client port’s membership. Use show interfaces trunk to inspect the uplink separately; a green link alone proves neither.':'Run an interface-status or transceiver command on the repaired state. Old output does not count after a change.',action:'Console'};if(s.trace!=='verified')return {heading:'Retrace the request',why:'The configuration looks right. Confirm the ARP reply returns from the gateway.',action:'Trace request'};return {heading:'Exercise complete',why:'Current console evidence and a successful ARP request and reply verify local reachability.',action:'Reset lab'};}
