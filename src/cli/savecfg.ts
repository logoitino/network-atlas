/* v45 MOP support: configuration restore points on IOS-XE / NX-OS / EOS — `copy running-config flash:|bootflash:<file>`,
   `configure replace flash:<file> [force]` (IOS-XE / EOS), NX-OS `checkpoint NAME` / `rollback running-config checkpoint NAME` /
   `show checkpoint summary`, `delete flash:<file>`. The saved file appears in `dir` / `show flash:` (firmware file list) and holds a
   snapshot of the device configuration, so a rollback really restores the pre-change state. */
import type {L2Api} from './v34b.ts';
import {addFlashFile,deleteFlashFile} from './firmware.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const KEEP=['cfgFiles','checkpoints','firmware','startup','saved','setupDone','enableSecret','enablePassword'];
/** device configuration snapshot: net (minus files / startup bookkeeping) + switchport profiles + admin-down ports */
export const snapDevice=(d:Any)=>{const o:Any={};for(const [k,v] of Object.entries(d.net??{}))if(!KEEP.includes(k))o[k]=v;return JSON.stringify({net:o,portProfiles:d.portProfiles??{},disabled:d.disabled??[]});};
export function restoreDevice(b:Any,id:string,snap:string):Any{const o=JSON.parse(snap);return {...b,devices:b.devices.map((x:Any)=>{if(x.id!==id)return x;const keep:Any={};for(const k of KEEP)if(x.net?.[k]!==undefined)keep[k]=x.net[k];return {...x,net:{...o.net,...keep,saved:false},portProfiles:o.portProfiles,disabled:o.disabled};})};}
const fsOk=(c:Any,fs:string)=>c.f==='nxos'?fs==='bootflash':fs==='flash';

export function registerSaveCfg(A:L2Api&{runningConfig:(d:Any)=>string}){const {execG,edit,ok,caretFor}=A;
 const copyTo=(c:Any,fs:string,file:string)=>{if(!fsOk(c,fs))return ok(caretFor(c,c.raw.indexOf(fs)));if(!/^[\w.\-]+$/.test(file))return ok(`%Error opening ${fs}:${file} (Invalid argument)`);
  const text=A.runningConfig(c.d);const size=text.length;const r=edit(c,(n:Any)=>{n.cfgFiles={...(n.cfgFiles??{}),[file]:{snap:snapDevice(c.d),size,at:new Date().toISOString()}};addFlashFile(n,{name:file,size,date:new Date().toISOString()});});
  return {...r,output:c.f==='nxos'?`Copy progress 100% ${Math.ceil(size/1024)}KB\nCopy complete, now saving to disk (please wait)...\nCopy complete.`:c.f==='eos'?'Copy completed successfully.':`Destination filename [${file}]? \n${size} bytes copied in 0.${100+size%800} secs (${Math.round(size/0.2)} bytes/sec)`};};
 const FS=/^(flash|bootflash):\/*(.*)$/;const prevCopy=(execG.parse('copy running-config tftp://1.1.1.1/x') as Any)?.run as ((c:Any,a:string[])=>Any)|undefined;
 execG.add('copy running-config <WORD>',(c:Any,a:string[])=>{const m=FS.exec(a[0]);if(!m)return prevCopy?prevCopy(c,a):ok(caretFor(c,c.raw.lastIndexOf(a[0])));if(!m[2])return ok(fsOk(c,m[1])?'Destination filename [running-config]? \n%Error opening '+m[1]+':running-config (Invalid argument)':caretFor(c,c.raw.indexOf(m[1])));return copyTo(c,m[1],m[2]);});
 const replace=(c:Any,fs:string,file:string,force:boolean)=>{if(c.f==='nxos')return ok(caretFor(c,c.raw.indexOf('replace')));if(!fsOk(c,fs))return ok(caretFor(c,c.raw.indexOf(fs)));const f=A.extOf(c.d).cfgFiles?.[file];
  if(!f)return ok(`%Error opening ${fs}:${file} (No such file or directory)\nRollback aborted — nothing was changed.\n% Tip: there is no restore point yet. Run the pre-check first: copy running-config ${fs}:${file}  (then make the change; this command restores it).`);if(!force&&c.f==='ios')return {board:restoreDevice(c.b,c.d.id,f.snap),output:`This will apply all necessary additions and deletions\nto replace the current running configuration with the\ncontents of the specified configuration file, which is\nassumed to be a complete configuration, not a partial\nconfiguration. Enter Y if you are sure you want to proceed. ? [no]: yes\nTotal number of passes: 1\nRollback Done`};
  return {board:restoreDevice(c.b,c.d.id,f.snap),output:c.f==='eos'?'':'Total number of passes: 1\nRollback Done'};};
 const rp=(c:Any,w:string,force:boolean)=>{const m=FS.exec(w);if(!m)return ok(caretFor(c,c.raw.lastIndexOf(w)));return replace(c,m[1],m[2],force);};
 execG.add('configure replace <WORD>',(c:Any,a:string[])=>rp(c,a[0],false)).add('configure replace <WORD> force',(c:Any,a:string[])=>rp(c,a[0],true));
 for(const fs of ['flash','bootflash']){
  void fs;}
 {const prevDel=(execG.parse('delete flash:x.bin') as Any)?.run as ((c:Any,a:string[])=>Any)|undefined;
  execG.add('delete <WORD>',(c:Any,a:string[])=>{const m=FS.exec(a[0]);const n0=A.extOf(c.d);if(!m||!n0.cfgFiles?.[m[2]])return prevDel?prevDel(c,a):ok(`%Error deleting ${a[0]} (No such file or directory)`);const fs=m[1];a=[m[2]];if(!fsOk(c,fs))return ok(caretFor(c,c.raw.indexOf(fs)));return {...edit(c,(n:Any)=>{const x={...n.cfgFiles};delete x[a[0]];n.cfgFiles=x;deleteFlashFile(n,a[0]);}),output:`Delete filename [${a[0]}]? \nDelete ${fs}:/${a[0]}? [confirm]`};});}
 // NX-OS checkpoints
 execG.add('checkpoint <WORD>',(c:Any,a:string[])=>{if(c.f!=='nxos')return ok(caretFor(c,0));return {...edit(c,(n:Any)=>{n.checkpoints={...(n.checkpoints??{}),[a[0]]:{snap:snapDevice(c.d),at:new Date().toISOString()}};}),output:'.....Done'};})
  .add('rollback running-config checkpoint <WORD>',(c:Any,a:string[])=>{if(c.f!=='nxos')return ok(caretFor(c,0));const cp=A.extOf(c.d).checkpoints?.[a[0]];if(!cp)return ok(`Checkpoint name ${a[0]} doesn't exist\n% Tip: no restore point was taken. Run the pre-check first: checkpoint ${a[0]}  (then make the change; this command restores it).`);
   return {board:restoreDevice(c.b,c.d.id,cp.snap),output:'Note: Applying config parallelly may fail Rollback verification\nCollecting Running-Config\n#Generating Rollback Patch\nExecuting Rollback Patch\nGenerating Running-config for verification\nGenerating Patch for verification\nVerification is Successful.\n\nRollback completed successfully.'};})
  .add('no checkpoint <WORD>',(c:Any,a:string[])=>c.f!=='nxos'?ok(caretFor(c,0)):edit(c,(n:Any)=>{if(n.checkpoints){const x={...n.checkpoints};delete x[a[0]];n.checkpoints=x;}}))
  .add('show checkpoint summary',(c:Any)=>c.f!=='nxos'?ok(caretFor(c,5)):ok(Object.entries(A.extOf(c.d).checkpoints??{}).map(([k,v]:[string,Any],i)=>[`${i+1}) ${k}:`,`Created by admin`,`Created at ${new Date(v.at).toUTCString()}`,`Size is ${String(v.snap).length} bytes`,'Description: None',''].join('\n')).join('\n')||'No checkpoints'));
}
