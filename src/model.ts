export type NodeId='host'|'access'|'core';
export type Optic='SR'|'LR'|'empty';
export type Evidence=Readonly<{rev:number;kind:'interface'|'optics'}>;
export type Lab=Readonly<{power:boolean;optic:Optic;admin:boolean;rev:number;evidence:Evidence|null;trace:'idle'|'blocked'|'reachable'|'verified'}>;
export const initial:Lab={power:true,optic:'LR',admin:true,rev:0,evidence:null,trace:'idle'};
export const link=(s:Lab)=>!s.power?{up:false,why:'Access switch is in simulated maintenance.'}:!s.admin?{up:false,why:'The access uplink is administratively down.'}:s.optic==='empty'?{up:false,why:'The access uplink cage is empty.'}:s.optic!=='SR'?{up:false,why:'LR optic on a modeled SR multimode link. The peer uses SR.'}:{up:true,why:'Both ends use SR on the modeled multimode link.'};
export type Change={type:'power'}|{type:'optic';optic:Optic}|{type:'admin';enabled:boolean};
export function change(s:Lab,a:Change):{lab:Lab;text:string}{
 if(a.type==='optic'&&s.power)return {lab:s,text:'Swap blocked. Put the simulated chassis in maintenance first.'};
 const next=a.type==='power'?{...s,power:!s.power}:a.type==='optic'?{...s,optic:a.optic}:{...s,admin:a.enabled};
 if(next.power===s.power&&next.optic===s.optic&&next.admin===s.admin)return {lab:s,text:'No change.'};
 return {lab:{...next,rev:s.rev+1,evidence:null,trace:'idle'},text:link(next).why};
}
export function trace(s:Lab){const state=link(s);return {lab:{...s,trace:state.up?(s.evidence?.rev===s.rev?'verified':'reachable'):'blocked'} as Lab,nodes:(state.up?['host','access','core','access','host']:s.power?['host','access']:['host']) as NodeId[],text:state.up?'The modeled ARP request reached the core SVI and the reply returned. This verifies local reachability, not Internet service.':(s.power?'The request stops at the access uplink. ':'The request cannot reach the powered-off access switch. ')+state.why};}
export const commands=['show interfaces status','show interfaces transceiver detail','show interfaces counters errors','show running-config interface Te1/1/1','configure terminal','interface Te1/1/1','shutdown','no shutdown','end'] as const;
export type Mode='exec'|'config'|'port';
export function cli(s:Lab,mode:Mode,raw:string):{lab:Lab;mode:Mode;text:string}{
 const c=raw.trim().toLowerCase().replace(/\s+/g,' ').replace(/^sh /,'show ').replace(/^conf t$/,'configure terminal').replace(/^int /,'interface ').replace(/^(no )?shut$/,'$1shutdown');
 const state=link(s),out=(text:string,lab=s,m=mode)=>({lab,mode:m,text});
 if(c==='?'||c==='help')return out((mode==='exec'?commands.slice(0,5):mode==='config'?['interface Te1/1/1','end']:['shutdown','no shutdown','end']).join('\n'));
 if(!s.power)return out('No response: the simulated chassis is in maintenance.',s,'exec');
 if(c==='end')return out('Returned to privileged EXEC.',s,'exec');
 if(c==='configure terminal'&&mode==='exec')return out('Enter configuration commands one per line.',s,'config');
 if(/^interface (te|tengigabitethernet)1\/1\/1$/.test(c)&&mode==='config')return out('Selected uplink Te1/1/1.',s,'port');
 if((c==='shutdown'||c==='no shutdown')&&mode==='port'){const r=change(s,{type:'admin',enabled:c==='no shutdown'});return out(r.text,r.lab);}
 if(mode!=='exec')return out('Use end before show commands in this exercise.');
 if(c==='show interfaces status')return out(`Port       Status        VLAN\nTe1/1/1    ${!s.admin?'disabled':state.up?'connected':'notconnect'}     trunk`,{...s,evidence:{rev:s.rev,kind:'interface'}});
 if(c==='show interfaces transceiver detail')return out(`Te1/1/1 — simulated optical telemetry\nLocal: ${s.optic==='empty'?'no transceiver':s.optic==='SR'?'10GBASE-SR · 850 nm':'10GBASE-LR · 1310 nm'}\nPeer: SR · 850 nm · multimode\nReceive: ${state.up?'within teaching range':'no usable receive signal'}\n${state.why}`,{...s,evidence:{rev:s.rev,kind:'optics'}});
 if(c==='show interfaces counters errors')return out('Error counters are not modeled. Link status is '+(state.up?'up.':'down.'));
 if(c==='show running-config interface te1/1/1')return out(`interface TenGigabitEthernet1/1/1\n switchport mode trunk\n switchport trunk allowed vlan 10\n ${s.admin?'no shutdown':'shutdown'}`);
 return out('Command not modeled. Type ? for supported practice commands.');
}
export function tutor(s:Lab){const l=link(s);if(s.trace==='idle'&&s.rev===0&&!s.evidence)return {heading:'Prove where it stops',why:'Trace the laptop’s ARP request. A good local cable does not guarantee the uplink is up.',action:'Trace request'};if(!s.power)return {heading:'Inspect and swap the optic',why:'Compare the installed module with the peer and cable. This simulated maintenance gate is not a real hot-swap rule.',action:'Hardware'};if(!s.admin)return {heading:'Restore the port’s admin state',why:'The interface is disabled in configuration. Enter config and interface mode, then use no shutdown.',action:'Console'};if(!l.up)return {heading:'Compare the two optics',why:l.why+' Open Hardware to inspect the highlighted cage and replace the mismatched part.',action:'Hardware'};if(!s.evidence)return {heading:'Verify the restored link',why:'Run an interface-status or transceiver command on the repaired state. Old output does not count after a change.',action:'Console'};if(s.trace!=='verified')return {heading:'Retrace the request',why:'Link evidence is not proof of reachability. Confirm the ARP reply returns from the gateway.',action:'Trace request'};return {heading:'Exercise complete',why:'The uplink is up, current console evidence is recorded, and local reachability was verified.',action:'Reset lab'};}
