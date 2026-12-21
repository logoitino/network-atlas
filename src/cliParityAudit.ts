/* Deterministic All-Device CLI ↔ Logical Engine ↔ UI Parity Audit Harness.
   Used by unit tests (`tests/cli-ui-parity.test.ts`) and daily device-rotation runs (`docs/DAILY-EXCELLENCE-PLAN.md`)
   to verify that every CLI-capable model in `applianceModels`:
   1) answers its native version/status command without parser errors,
   2) translates GUI `ConfigTab` actions (`hostname`, `interface description`, `shutdown` / `no shutdown`, `vlan`, `static route`)
      into real vendor CLI lines via `fromIosLines` with zero unexpected untranslated lines, and
   3) replays those exact vendor CLI lines through `runLiveCli` so `device.name`, `device.disabled`, `device.net.ifaces`,
      `device.net.vlans`, and `device.net.routes` update identically for both the logical engine and the UI Inspector. */
import {at,ports,type Board,type Device} from './board.ts';
import {dev,board} from './exercises/kit.ts';
import {applianceModels,type ApplianceModel} from './references.ts';
import {cliPortName,flavorOf,type Flavor} from './cli/common.ts';
import {cliAccess} from './cli/appliance.ts';
import {familyOf,fromIosLines} from './cli/intents.ts';
import {initialCli,runLiveCli} from './manage.ts';

export type ParityGap={
 modelKey:string;
 flavor:Flavor;
 stage:'status-cmd'|'intent-translate'|'cli-replay'|'ui-hostname'|'ui-description'|'ui-shutdown'|'ui-route'|'ui-vlan';
 detail:string;
};

/** Flavors whose configuration lives in a controller/GUI or hardware optical/OOB domain rather than IP/Ethernet port CLI. */
const CONTROLLER_OR_SPECIALIZED=new Set<Flavor>(['none','host','webui','meraki','unifi','ap','nvos','opengear','nodegrid','ise']);
const OPTICAL_L0_L1=new Set(['ciena-rls','ciena-waveserver-5','polatis-7000n']);

export function statusCommandFor(d:Device):string{
 const f=flavorOf(d),mk=String(d.modelKey??'');
 if(f==='routeros')return '/system resource print';
 if(f==='f5')return 'show /sys version';
 if(f==='netcloud')return 'status system';
 if(f==='fortios')return 'get system status';
 if(f==='panos')return 'show system info';
 if(f==='nvue'||f==='nvos')return 'nv show system';
 if(f==='ciena')return mk.startsWith('polatis')?'show cross-connects':mk==='ciena-rls'?'show shelf':'software show';
 if(f==='opengear')return 'ogcli get system/hostname';
 if(f==='nodegrid')return 'show /system/about/';
 if(f==='unifi')return 'info';
 if(f==='ap')return /^fap/.test(mk)?'get system status':/^u[67]/.test(mk)?'info':'show version';
 return 'show version';
}

export function auditSelectableModel(kind:Device['kind'],key:ApplianceModel):ParityGap[]{
 const gaps:ParityGap[]=[];
 if((kind as string)==='power'||kind==='patch')return gaps;
 const d:Device={...dev('aud1',kind,'lab-node-1',100,100),modelKey:key};
 const fl=flavorOf(d),acc=cliAccess(d),fam=familyOf(d);
 if(acc==='none'||fl==='none'||fl==='host'||fl==='webui'||fl==='meraki')return gaps;

 const b0:Board=board([d],[]);
 // 1. Native status/version command
 const stCmd=statusCommandFor(d);
 const rStatus=runLiveCli(b0,d.id,{...initialCli},stCmd);
 if(!rStatus.output.trim()||/(^|\n)\s*(% Invalid|Unknown command|Syntax Error:|Error: Invalid|command parse error|bad command name)/i.test(rStatus.output)){
  gaps.push({modelKey:key,flavor:fl,stage:'status-cmd',detail:`"${stCmd}" -> ${rStatus.output.trim().slice(0,120)}`});
 }

 if(CONTROLLER_OR_SPECIALIZED.has(fl)||OPTICAL_L0_L1.has(key)||fl==='ftd')return gaps;

 // 2. GUI ConfigTab -> Vendor CLI translation (`fromIosLines`) + replay -> Logical/UI state verification
 const dataPort=ports(d).find(p=>!/^(Pwr|Out|Con|Usb|Sk|Ser|Mgmt)/.test(p));
 const pname=dataPort?cliPortName(b0,d,dataPort):undefined;
 const iosOps:string[]=[
  'hostname atlas-verify-01',
  ...(pname?[`interface ${pname}`,' description CORE-UPLINK',' shutdown']:[]),
  ...(kind==='switch'&&fam!=='nvue'?['vlan 20',' name ENGINEERING']:[]),
  ...(kind==='router'?['ip route 198.51.100.0 255.255.255.0 10.0.0.254']:[]),
 ];
 const tr=fromIosLines(d,iosOps);
 if(tr.untranslated.length>0){
  gaps.push({modelKey:key,flavor:fl,stage:'intent-translate',detail:tr.untranslated.join('; ')});
  return gaps;
 }

 // Replay lines (wrapping bare IOS/EOS/NX-OS/AOS-CX config lines in `enable` + `configure terminal` just as a user or runCommands does)
 const needsConfT=['ios','eos','nxos','aruba'].includes(fl)&&!tr.lines.some(l=>/^(conf|enable)/i.test(l.trim()));
 const script=needsConfT?['enable','configure terminal',...tr.lines,'end']:tr.lines;
 let b=b0,s={...initialCli};
 for(const rawLine of script){
  const line=rawLine.trim();
  if(!line||line.startsWith('#')||line.startsWith('!'))continue;
  const step=runLiveCli(b,d.id,s,line);
  b=step.board;s=step.session;
  if(/(^|\n)\s*(% Invalid|Unknown command|Syntax Error:|Validation Error|command parse error|bad command name|failure:)/i.test(step.output)){
   gaps.push({modelKey:key,flavor:fl,stage:'cli-replay',detail:`"${line}" -> ${step.output.trim().slice(0,140)}`});
   return gaps;
  }
 }

 const after=at(b,d.id)!;
 if(after.name!=='atlas-verify-01'){
  gaps.push({modelKey:key,flavor:fl,stage:'ui-hostname',detail:`expected name "atlas-verify-01", got "${after.name}"`});
 }
 if(dataPort){
  const gotDesc=after.net?.ifaces?.[dataPort]?.description;
  if(gotDesc!=='CORE-UPLINK'){
   gaps.push({modelKey:key,flavor:fl,stage:'ui-description',detail:`expected ${pname} (${dataPort}) description "CORE-UPLINK", got ${JSON.stringify(gotDesc)}`});
  }
  if(!after.disabled.includes(dataPort)){
   gaps.push({modelKey:key,flavor:fl,stage:'ui-shutdown',detail:`expected ${pname} (${dataPort}) in device.disabled after shutdown`});
  }
 }
 if(kind==='switch'&&fam!=='nvue'&&!after.net?.vlans?.['20']){
  gaps.push({modelKey:key,flavor:fl,stage:'ui-vlan',detail:`expected VLAN 20 in device.net.vlans`});
 }
 if(kind==='router'&&!(after.net?.routes??[]).some(r=>r.prefix==='198.51.100.0'&&r.nextHop==='10.0.0.254')){
  gaps.push({modelKey:key,flavor:fl,stage:'ui-route',detail:`expected 198.51.100.0/24 -> 10.0.0.254 in device.net.routes`});
 }
 return gaps;
}

export function auditAllSelectableModels():{checked:number;gaps:ParityGap[]}{
 const all=Object.entries(applianceModels).flatMap(([kind,list])=>list.map(m=>({kind:kind as Device['kind'],...m})));
 const gaps:ParityGap[]=[];
 for(const m of all){
  gaps.push(...auditSelectableModel(m.kind,m.key));
 }
 return {checked:all.length,gaps};
}
