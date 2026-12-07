/* Firmware lifecycle for the non-Cisco CLIs: Junos (file copy / request system software add / reboot / rollback),
   AOS-CX (show images, copy tftp:// → primary|secondary, boot system <bank>), FortiOS / FortiSwitchOS
   (execute restore image tftp), PAN-OS (request system software check / download / install, request restart system),
   Cumulus NVUE (nv action fetch / install system image, nv show system image) and FBOSS (fleet-managed: honest refusal).
   All state is firmware.ts' net.firmware; transfers go through fwcli.fetchFile (the engine's tftp/ftp request). */
import type {Board,Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import type {CliSession,CliResult} from './ios.ts';
import {imagesFor,imageByFile,runningImage,fwState,flashFiles,compatible,fwFamily,type FwState,type FwImage} from './firmware.ts';
import {fetchFile} from './fwcli.ts';
import {bootLog} from './boot.ts';
import {hostLabel} from './common.ts';

type S=CliSession&{confirm?:string;fwPlan?:Record<string,unknown>};
const patchFw=(b:Board,d:Device,fn:(st:FwState)=>void):Board=>({...b,devices:b.devices.map(x=>{if(x.id!==d.id)return x;const net=structuredClone(x.net??{}) as Record<string,unknown>;fn((net.firmware??={}) as FwState);return {...x,net} as Device;})});
const devAt=(b:Board,id:string)=>b.devices.find(x=>x.id===id)!;
const reboot=(b:Board,d:Device,s:S,pre:string[],extraLines:(nd:Device)=>string[]=nd=>bootLog(nd)):CliResult=>{const b2={...b,devices:b.devices.map(x=>x.id===d.id?{...x,net:{...(x.net??{}),bootedAt:Date.now()}}:x)};const nd=devAt(b2,d.id);const lines=[...pre,'',...extraLines(nd)];return {board:b2,session:{...s,confirm:undefined,fwPlan:undefined} as never,output:lines.join('\n'),stream:{lines,ms:Math.round(4000/Math.max(1,lines.length))}} as CliResult;};
const urlOf=(u:string)=>u.match(/^(tftp|ftp|http|https|scp):\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/i);

/* ───────── AOS-CX banks ───────── */
export function cxBanks(d:Device):{primary:string;secondary:string;active:'primary'|'secondary'}{const st=fwState(d) as FwState&{banks?:{primary?:string;secondary?:string};activeBank?:'primary'|'secondary'};const L=imagesFor(d);const run=runningImage(d);
 return {primary:st.banks?.primary??run?.file??'',secondary:st.banks?.secondary??(L.find(x=>x.file!==(st.banks?.primary??run?.file))?.file??''),active:st.activeBank??'primary'};}
export function arubaFw(b:Board,d:Device,s:S,line:string,rt?:NetRuntime):CliResult|undefined{const out=(o:string,board=b):CliResult=>({board,session:s,output:o} as CliResult);let m:RegExpMatchArray|null;
 if(line==='show images'){const bk=cxBanks(d);const row=(name:string,file:string)=>{const i=imageByFile(d,file);return [`${name} Image : ${file?'':'(empty)'}`,...(i?[`  Version : ${i.version}`,`  Size    : ${Math.round(i.sizeB/1048576)} MB`,`  Date    : ${i.compiled} 10:42:17 UTC`,`  SHA-256 : ${i.md5}${i.md5}`]:[])];};
  return out(['---------------------------------------------------------------------------','ArubaOS-CX Primary Image','---------------------------------------------------------------------------',...row('Primary',bk.primary),'','---------------------------------------------------------------------------','ArubaOS-CX Secondary Image','---------------------------------------------------------------------------',...row('Secondary',bk.secondary),'',`Default Image : ${bk.active}`,'','------------------------------------------------------','Management Module 1/1 (Active)','------------------------------------------------------',`Active Image       : ${bk.active}`,`Service OS Version : ${runningImage(d)?.rom??''}`,`BIOS Version       : ${(runningImage(d)?.train??'FL')}.01.0003`].join('\n'));}
 if((m=line.match(/^copy (tftp|sftp|scp|https?):\/\/(\S+?)\/(\S+) (primary|secondary)(?: vrf (\S+))?$/))){const [,proto,ip,file,bank,vrf]=m;if(proto!=='tftp')return out(`% ${proto.toUpperCase()} transfers need a server with ${proto.toUpperCase()} — use tftp:// with the lab TFTP server`);
  const r=fetchFile(b,rt,d,'tftp',ip,file,vrf);if(!r.ok)return out(`The secondary image will be deleted.\n\nContinue (y/n)? y\n% Error: TFTP transfer failed (${r.err})`.replace(/^The secondary.*\n\nContinue \(y\/n\)\? y\n/,''));
  const cp=compatible(d,file);if(!cp.ok)return out(`######################################################################### 100.0%\nVerifying and writing system firmware...\n% Error: ${cp.why}. The image was not written to the ${bank} bank.`);
  return out(`The ${bank} image will be deleted.\n\nContinue (y/n)? y\n######################################################################### 100.0%\nVerifying and writing system firmware...`,patchFw(b,d,st=>{const x=st as FwState&{banks?:Record<string,string>};x.banks={...cxBanks(d),...x.banks,[bank]:file};}));}
 return undefined;}
/** AOS-CX: which image `boot system [primary|secondary]` boots, applied during the reboot */
export function cxBoot(d:Device,bank:'primary'|'secondary'):{file:string;image:FwImage|undefined}{const bk=cxBanks(d);const file=bk[bank]||bk.primary;return {file,image:imageByFile(d,file)};}

/* ───────── Junos ───────── */
export function junosFw(b:Board,d:Device,s:S,line:string,rt?:NetRuntime):CliResult|undefined{const out=(o:string,board=b,next:Partial<S>={}):CliResult=>({board,session:{...s,...next},output:o} as CliResult);let m:RegExpMatchArray|null;
 if(s.confirm==='jreboot'){if(!/^y(es)?$/i.test(line))return out('',b,{confirm:undefined});return jReboot(b,d,s);}
 if(s.confirm)return undefined;
 if((m=line.match(/^file list(?: detail)?(?: (\S+))?$/))){const dir=(m[1]??'/var/tmp/').replace(/\/?$/,'/');if(!/^\/var\/tmp\/$/.test(dir))return out(`${dir}:\n`);const fs=flashFiles(d).filter(f=>f.name!==runningImage(d)?.file);
  return out([`${dir}:`,...fs.map(f=>/detail/.test(line)?`-rw-r--r--  1 root  wheel  ${String(f.size).padStart(12)} Dec  7 09:00 ${f.name}`:f.name),...(/detail/.test(line)?[`total files: ${fs.length}`]:[])].join('\n'));}
 if((m=line.match(/^file copy (\S+) (\S+)(?: routing-instance (\S+))?$/))){const u=urlOf(m[1]);if(!u)return out(`error: file-fetch failed\nerror: could not resolve ${m[1]}`);const [,proto,ip,file]=u;if(!/^(tftp|ftp)$/i.test(proto))return out(`error: ${proto} transfer needs a ${proto.toUpperCase()} server; use ftp:// or tftp:// with the lab server`);
  const ri=m[3]??((d.net as {mgmt?:{vrf?:string}}|undefined)?.mgmt?.vrf==='mgmt_junos'?undefined:undefined);const r=fetchFile(b,rt,d,proto.toLowerCase() as 'tftp'|'ftp',ip,file,ri);if(!r.ok)return out(`error: file-fetch failed\nerror: could not fetch local copy of file (${r.err})`);
  const name=/\/$/.test(m[2])||m[2]==='/var/tmp'?file:m[2].replace(/^.*\//,'');return out(`${file}                         100% ${Math.round(r.size/1048576)}MB  12.4MB/s   00:${String(Math.min(59,Math.round(r.size/13e6))).padStart(2,'0')}`,patchFw(b,d,st=>{st.files=[...(st.files??[]).filter(x=>x.name!==name),{name,size:r.size}];}));}
 if((m=line.match(/^request system software add (\S+)( no-validate)?( reboot)?( no-copy)?$/))){const name=m[1].replace(/^.*\//,'');if(!flashFiles(d).some(f=>f.name===name))return out(`error: File does not exist: ${m[1]}`);const cp=compatible(d,name);if(!cp.ok)return out(`Verify the signature of the new package\nERROR: ${cp.why}\nERROR: Failed to add ${m[1]}`);const img=imageByFile(d,name)!;
  const pre=[`NOTICE: Validating configuration against ${name}.`,...(m[2]?[]:['NOTICE: Use the \'no-validate\' option to skip this if desired.','Checking compatibility with configuration','Initializing...','Verified manifest signed by PackageProductionECP256_2024','Using '+m[1],'Checking junos requirements on /','Available space: 1874152 require: 1018276','Validating against /config/juniper.conf.gz','mgd: commit complete','Validation succeeded']),`Installing package '${m[1]}' ...`,`Verified ${img.file.replace(/\.tgz$/,'')} signed by PackageProductionECP256_2024`,'Adding junos-platform ...','Adding junos-runtime ...','Saving state for rollback ...'];
  const b2=patchFw(b,d,st=>{st.install={file:name,state:'activated',prev:runningImage(d)?.file};});
  if(m[3])return jReboot(b2,devAt(b2,d.id),s,[...pre,'Rebooting ...']);return out([...pre,'NOTICE: \'pending\' set will be activated at next reboot...','WARNING: A reboot is required to install the software','WARNING:     Use the \'request system reboot\' command immediately'].join('\n'),b2);}
 if(line==='request system software rollback'){const st=fwState(d);const prev=st.install?.prev??imagesFor(d).find(x=>x.file!==runningImage(d)?.file)?.file;if(!prev)return out('error: There is no previous software to roll back to');
  return out(`Restoring boot file package\nJUNOS version ${imageByFile(d,prev)?.version} will become active at next reboot\nWARNING: A reboot is required to load this software correctly\nWARNING:     Use the 'request system reboot' command\nWARNING:         when software installation is complete`,patchFw(b,d,x=>{x.install={file:prev,state:'activated',prev:runningImage(d)?.file};}));}
 if(/^request system reboot( in \d+)?$/.test(line))return out('Reboot the system ? [yes,no] (no) ',b,{confirm:'jreboot'});
 if(/^show system software$/.test(line)){const i=runningImage(d);return out([`Information for junos:`,'',`Comment:`,`JUNOS Software Release [${i?.version}]`,...(fwState(d).install?[``,`Pending: ${imageByFile(d,fwState(d).install!.file)?.version} (active after reboot)`]:[])].join('\n'));}
 if(/^show system snapshot( media \S+)?$/.test(line))return out(`Information for snapshot on      internal (/dev/gpt/junos) (primary)\nCreation date: ${runningImage(d)?.compiled} 10:00:00 UTC\nJUNOS version on snapshot:\n  junos  : ${runningImage(d)?.version}`);
 return undefined;}
function jReboot(b:Board,d:Device,s:S,pre:string[]=[]):CliResult{const st=fwState(d);const b2=st.install?.state==='activated'?patchFw(b,d,x=>{x.running=st.install!.file;delete x.install;x.lastReset='Reboot command';}):b;
 return reboot(b2,devAt(b2,d.id),s,[...pre,`*** FINAL System shutdown message from admin@${hostLabel(d)} ***`,'System going down IMMEDIATELY','','Shutdown NOW!','[pid 2133]']);}

/* ───────── FortiOS / FortiSwitchOS ───────── */
export function fortiFw(b:Board,d:Device,s:S,line:string,rt?:NetRuntime):CliResult|undefined{const out=(o:string,board=b,next:Partial<S>={}):CliResult=>({board,session:{...s,...next},output:o} as CliResult);let m:RegExpMatchArray|null;
 if(s.confirm==='fosimage'){const p=s.fwPlan as {file:string};if(!/^y$/i.test(line))return out('',b,{confirm:undefined,fwPlan:undefined});const img=imageByFile(d,p.file)!;
  const b2=patchFw(b,d,st=>{st.running=p.file;st.lastReset='firmware upgrade';});return reboot(b2,devAt(b2,d.id),s,['Get image from tftp server OK.','Verifying the signature of the firmware image.','','Please wait for system to restart.','','',`Firmware upgrade in progress ...`,'Done.','','The system is going down NOW !!'],nd=>[`FortiGate-${hostLabel(nd)} (${img.compiled})`,`Ver:${img.rom??'05000014'}`,'Serial number: …','Booting OS...','Reading boot image 2829161 bytes.','Initializing firewall...','System is starting...','',`${hostLabel(nd)} login: admin`]);}
 if(s.confirm)return undefined;
 if((m=line.match(/^execute restore image (tftp|ftp) (\S+) (\S+)(?: \S+ \S+)?$/))){const [,proto,file,ip]=m;const r=fetchFile(b,rt,d,proto as 'tftp'|'ftp',ip,file);
  if(!r.ok)return out(`This operation will replace the current firmware version!\nDo you want to continue? (y/n)y\n\nPlease wait...\n\nConnect to tftp server ${ip} ...\n#\nTftp failed: ${r.err}\nCommand fail. Return code -1`);const cp=compatible(d,file);if(!cp.ok)return out(`Get image from tftp server OK.\nVerifying the signature of the firmware image.\n\nThis firmware image is not compatible with this platform (${cp.why}).\nCommand fail. Return code -4`);
  return out('This operation will replace the current firmware version!\nDo you want to continue? (y/n)',b,{confirm:'fosimage',fwPlan:{file}});}
 if(line==='diagnose sys flash list')return out(['Partition  Image                                     TotalSize(KB)  Used(KB)  Use%  Active',`1          ${(runningImage(d)?.version??'').replace(/,.*/,'').padEnd(41)} 253871         ${Math.round((runningImage(d)?.sizeB??0)/1024)}     44%   Yes`].join('\n'));
 return undefined;}

/* ───────── PAN-OS ───────── */
export function panosFw(b:Board,d:Device,s:S,line:string,rt?:NetRuntime):CliResult|undefined{const out=(o:string,board=b,next:Partial<S>={}):CliResult=>({board,session:{...s,...next},output:o} as CliResult);let m:RegExpMatchArray|null;
 const st=fwState(d) as FwState&{checked?:boolean;downloaded?:string[]};const run=runningImage(d);
 const online=()=>{try{return !!rt&&rt.ping(b,d.id,'8.8.8.8',{count:1}).ok;}catch{return false;}};
 if(s.confirm==='panrestart'){if(!/^y$/i.test(line))return out('',b,{confirm:undefined});const b2=st.install?.state==='activated'?patchFw(b,d,x=>{x.running=st.install!.file;delete x.install;}):b;return reboot(b2,devAt(b2,d.id),s,['','Broadcast message from root (Mon Dec  7 2026):','','The system is shutting down.'],nd=>['Booting PAN-OS…',`PAN-OS ${runningImage(nd)?.version}`,'Starting management server…','Auto-commit in progress…','',`${hostLabel(nd)} login: admin`]);}
 if(s.confirm)return undefined;
 if(line==='request system software check'){if(!online())return out('Server error : Failed to check upgrade info due to generic communication error. Please check network connectivity and try again.\n(the firewall needs a route to updates.paloaltonetworks.com — give the management interface a gateway and DNS)');
  return out(['Version         Size          Released on                Downloaded  Currently Installed','-------         ----          ----------------           ----------  -------------------',...imagesFor(d).slice().reverse().map(i=>`${i.version.padEnd(15)} ${String(Math.round(i.sizeB/1048576))+'MB'}         ${i.compiled} 09:12:44        ${(st.downloaded??[]).includes(i.file)||i.file===run?.file?'yes':'no '}          ${i.file===run?.file?'yes':'no'}`)].join('\n'),patchFw(b,d,x=>{(x as {checked?:boolean}).checked=true;}));}
 if((m=line.match(/^request system software download version (\S+)$/))){const i=imagesFor(d).find(x=>x.version===m![1]);if(!st.checked)return out('Error: Please run "request system software check" first');if(!i)return out(`Error: Image ${m[1]} not found in the available software list`);if(!online())return out('Server error : Failed to download due to generic communication error.');
  return out(`Download job enqueued with jobid ${(Date.now()%900)+100}\nDownload successful: ${i.file}`,patchFw(b,d,x=>{const y=x as {downloaded?:string[]};y.downloaded=[...new Set([...(y.downloaded??[]),i.file])];x.files=[...(x.files??[]).filter(f=>f.name!==i.file),{name:i.file,size:i.sizeB}];}));}
 if((m=line.match(/^request system software install version (\S+)$/))){const i=imagesFor(d).find(x=>x.version===m![1]);if(!i)return out(`Error: Image ${m[1]} not found`);if(!(st.downloaded??[]).includes(i.file))return out(`Error: Image ${m[1]} has not been downloaded. Please download it first.`);
  return out(`Software install job enqueued with jobid ${(Date.now()%900)+200}. Run 'show jobs id ${(Date.now()%900)+200}' to monitor its status. Please reboot the device after the installation is done.`,patchFw(b,d,x=>{x.install={file:i.file,state:'activated',prev:run?.file};}));}
 if(line==='request restart system')return out('Executing this command will disconnect the current session. Do you want to continue (y or n)?',b,{confirm:'panrestart'});
 return undefined;}

/* ───────── Cumulus NVUE ───────── */
export function nvueFw(b:Board,d:Device,s:S,line:string,rt?:NetRuntime):CliResult|undefined{const out=(o:string,board=b,next:Partial<S>={}):CliResult=>({board,session:{...s,...next},output:o} as CliResult);let m:RegExpMatchArray|null;
 const st=fwState(d) as FwState&{fetched?:string[]};const run=runningImage(d);
 if((m=line.match(/^nv action fetch system image (\S+)$/))){const u=urlOf(m[1]);if(!u)return out(`Error: invalid image location ${m[1]}`);const [,proto,ip,file]=u;const r=fetchFile(b,rt,d,/ftp/i.test(proto)&&!/tftp/i.test(proto)?'ftp':'tftp',ip,file);if(!r.ok)return out(`Action executing ...\nFetching image ${m[1]}\nAction failed with the following issue:\n  Unable to fetch image (${r.err})`);
  return out(`Action executing ...\nFetching image ${m[1]}\nAction succeeded`,patchFw(b,d,x=>{const y=x as {fetched?:string[]};y.fetched=[...new Set([...(y.fetched??[]),file])];x.files=[...(x.files??[]).filter(f=>f.name!==file),{name:file,size:r.size}];}));}
 if((m=line.match(/^nv action install system image files (\S+)(?: force)?$/))){if(!(st.fetched??[]).includes(m[1]))return out(`Error: Image file ${m[1]} not found. Use 'nv action fetch system image' first.`);const cp=compatible(d,m[1]);if(!cp.ok)return out(`Action failed: ${cp.why}`);
  return out(`Action executing ...\nInstalling image ${m[1]} to the alternate partition\nAction succeeded\nReboot the system (nv action reboot system) to boot ${imageByFile(d,m[1])?.version}`,patchFw(b,d,x=>{x.install={file:m![1],state:'activated',prev:run?.file};}));}
 if(line==='nv show system image')return out(['                  operational','----------------  ----------------------------',`current           ${run?.version}`,`next              ${imageByFile(d,st.install?.file??'')?.version??run?.version}`,`partition1  build-id  ${run?.version}`,`partition2  build-id  ${imageByFile(d,st.install?.file??'')?.version??imagesFor(d)[0]?.version}`,...(st.fetched?.length?['','files',...st.fetched.map(f=>`  ${f}`)]:[])].join('\n'));
 if(line==='nv action reboot system'||line==='sudo reboot'||line==='reboot'){const b2=st.install?patchFw(b,d,x=>{x.running=st.install!.file;delete x.install;}):b;return reboot(b2,devAt(b2,d.id),s,['Action executing ...','Rebooting the system ...'],nd=>['ONIE: Booting Cumulus Linux',`Cumulus Linux ${runningImage(nd)?.version} ${hostLabel(nd)} ttyS0`,'',`${hostLabel(nd)} login: cumulus`]);}
 return undefined;}

/* ───────── FBOSS ───────── */
export function fbossFw(_b:Board,d:Device,s:S,line:string):CliResult|undefined{const out=(o:string):CliResult=>({board:_b,session:s,output:o} as CliResult);
 if(/^(dnf|yum|rpm -U|fboss2 (upgrade|install)|fw_util|onie-install|sudo (dnf|yum))\b/.test(line))return out(`Software on FBOSS switches is managed by fleet tooling (image rollout service), not from the switch shell.\nThis switch runs ${runningImage(d)?.version}. To change it, schedule the upgrade in the fleet manager; the agent restarts with the new package.`);
 if(line==='fboss2 show version'||line==='fboss2 show version agent')return out([`Package: fboss_agent`,`Version: ${runningImage(d)?.version}`,`Build time: ${runningImage(d)?.compiled} 04:00:00`].join('\n'));
 if(line==='uname -r')return out('6.4.3-0_fbk3_1859_g8c7f1a2b8f4e');
 return undefined;}
export {fwFamily};
