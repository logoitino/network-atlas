/* Firmware commands for the Cisco/Arista CLIs: storage (dir, show flash, show boot / boot-config, verify /md5, delete),
   transfers (copy tftp:/ftp:/usbflash0: → flash, flash → tftp), IOS-XE install mode (install add/activate/commit/rollback,
   show install summary) and bundle mode (boot system + reload), NX-OS (`install all nxos`, `boot nxos`), EOS (`boot system`).
   Every transfer goes through the engine (rt.request tftp/ftp) so reachability, ACLs and the server's TFTP service decide it;
   a server's offered files are its net.ftpFiles. The image a device runs is firmware.ts' runningImage(). */
import type {Board,Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import {runningImage,imagesFor,imageByFile,flashFiles,fwState,compatible,serverFiles,addFlashFile,deleteFlashFile,shortVer,fwFamily,type FwState,type FwFile} from './firmware.ts';
import {deviceByIp} from './remote.ts';
import {isIp} from './common.ts';

type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type FwApi={confG:Any;execG:Any;edit:Any;ok:Any;caretFor:Any;reloadResult:(c:Any,pre:string[])=>Any};

const fsOf=(c:Any)=>c.f==='nxos'?'bootflash:':'flash:';
const stripFs=(x:string)=>x.replace(/^(flash|bootflash|usbflash0|usb1|disk0):\/*/i,'');
const bytes=(n:number)=>n.toLocaleString('en-US').replace(/,/g,'');
const dateOf=(d:Device,name:string)=>{const days=(name.length*7)%28+1;return `Dec ${String(days).padStart(2,' ')} 2026 0${days%9}:1${days%6}:${String(days*2%60).padStart(2,'0')} +00:00`;};

/** TFTP/FTP download from a lab server through the engine */
export function fetchFile(b:Board,rt:NetRuntime|undefined,d:Device,proto:'tftp'|'ftp',ip:string,file:string,vrf?:string):{ok:true;size:number;srv:Device}|{ok:false;err:string}{
 if(!rt)return {ok:false,err:'Timed out'};if(!isIp(ip))return {ok:false,err:'Unknown host'};
 const r=(rt as Any).request?.(b,d.id,{app:proto,target:ip,...(vrf?{vrf}:{})}) as {ok:boolean;app:{ok:boolean;summary:string}}|undefined;
 if(!r?.ok){const sum=r?.app?.summary??'';return {ok:false,err:/has no usable interface/.test(sum)?sum.replace(/^%\s*/,''):/refused|not running|disabled|closed/i.test(sum)?'Connection refused':/reachable only in the management VRF/.test(sum)?`Timed out — ${sum.replace(/^.*?—\s*/,'')}`:'Timed out'};}
 const srv=deviceByIp(b,ip);const f=serverFiles(srv).find(x=>x.name===file);if(!f)return {ok:false,err:'No such file or directory'};return {ok:true,size:f.size,srv:srv!};}
const bang=(n:number)=>'!'.repeat(Math.max(8,Math.min(70,Math.round(n/20_000_000))));

/** VRF for a device-originated transfer: `… vrf X` as typed, else on IOS-XE the `ip tftp|ftp source-interface` (the mgmt port → Mgmt-vrf) */
export function xferVrf(d:Device,proto:string,vrf?:string):string|undefined{if(vrf)return vrf;const n=(d.net??{}) as {tftpSource?:string;ftpSource?:string;mgmt?:{vrf?:string}};const src=proto==='ftp'?n.ftpSource:n.tftpSource;if(src==='Mgmt0')return n.mgmt?.vrf&&n.mgmt.vrf!=='default'?n.mgmt.vrf:(d.kind==='router'?'Mgmt-intf':'Mgmt-vrf');return undefined;}
/** the shared copy implementation: returns the new board and console text */
export function doCopy(c:Any,src:string,dst:string,vrf?:string):{board?:Board;output:string}{const d:Device=c.d;
 const url=(x:string)=>x.match(/^(tftp|ftp):\/\/([^/]+)\/(.+)$/i);const su=url(src),du=url(dst);
 if(/^usbflash0:|^usb1:/i.test(src))return {output:`%Error opening ${src} (No such device)\n% Tip: no USB drive is inserted in this switch — use copy tftp: ${fsOf(c)} from a TFTP server.`};
 if(su){const [,proto,ip,file]=su;const r=fetchFile(c.b,c.rt,d,proto.toLowerCase() as 'tftp'|'ftp',ip,file,xferVrf(d,proto.toLowerCase(),vrf));const dname=stripFs(dst)||file;
  if(!r.ok)return {output:`Accessing ${src}...\n%Error opening ${src} (${r.err})`};
  const free=8_000_000_000-flashFiles(d).reduce((a,x)=>a+x.size,0);if(r.size>free)return {output:`Accessing ${src}...\n%Error copying ${src} (Not enough space on device)`};
  const img=imagesFor(d).find(x=>x.file===file)??undefined;const net=structuredClone(d.net??{}) as Record<string,unknown>;addFlashFile(net,{name:dname,size:r.size,md5:img?.md5,date:dateOf(d,dname)});
  const board={...c.b,devices:c.b.devices.map((x:Device)=>x.id===d.id?{...x,net}:x)};const secs=Math.max(1,Math.round(r.size/8_400_000));
  return {board,output:c.f==='eos'?`Copy completed successfully.`:c.f==='nxos'?`Trying to connect to tftp server......\nConnection to Server Established.\n[####################] 100%\nTFTP get operation was successful\nCopy complete, now saving to disk (please wait)...\nCopy complete.`:`Accessing ${src}...\nLoading ${file} from ${ip}: ${bang(r.size)}\n[OK - ${bytes(r.size)} bytes]\n\n${bytes(r.size)} bytes copied in ${secs}.${(r.size%997)%10}${(r.size%991)%10} secs (${bytes(Math.round(r.size/secs))} bytes/sec)`};}
 if(du){const [,proto,ip,file]=du;const sname=stripFs(src);const f=flashFiles(d).find(x=>x.name===sname);if(!f)return {output:`%Error opening ${src} (No such file or directory)`};
  if(!c.rt)return {output:`%Error opening ${dst} (Timed out)`};const vv=xferVrf(d,proto.toLowerCase(),vrf);const r=(c.rt as Any).request?.(c.b,d.id,{app:proto.toLowerCase(),target:ip,...(vv?{vrf:vv}:{})}) as {ok:boolean}|undefined;if(!r?.ok)return {output:`%Error opening ${dst} (Timed out)`};
  const srv=deviceByIp(c.b,ip);if(!srv)return {output:`%Error opening ${dst} (Timed out)`};const files=[...serverFiles(srv).filter(x=>x.name!==file),{name:file,size:f.size}];
  return {board:{...c.b,devices:c.b.devices.map((x:Device)=>x.id===srv.id?{...x,net:{...(x.net??{}),ftpFiles:files}}:x)},output:`Address or name of remote host [${ip}]? \nDestination filename [${file}]? \n${bang(f.size)}\n${bytes(f.size)} bytes copied in ${Math.max(1,Math.round(f.size/8_400_000))}.120 secs`};}
 return {output:''};}

/** `dir flash:` in the vendor's format */
export function dirText(c:Any,fs?:string):string{const d:Device=c.d;const files=flashFiles(d);const used=files.reduce((a,x)=>a+x.size,0);const total=c.f==='nxos'?53_745_623_040:c.f==='eos'?3_957_190_656:11_250_098_176;
 if(c.f==='nxos')return [...files.map(f=>`  ${String(f.size).padStart(12)}    ${dateOf(d,f.name).replace(/ \+00:00$/,'')}  ${f.name}`),'',`Usage for ${fs??'bootflash://sup-local'}`,` ${String(used).padStart(12)} bytes used`,` ${String(total-used).padStart(12)} bytes free`,` ${String(total).padStart(12)} bytes total`].join('\n');
 if(c.f==='eos')return [`Directory of ${fs??'flash:'}/`,'',...files.map(f=>`       -rwx  ${String(f.size).padStart(12)}           ${dateOf(d,f.name).slice(0,12)}  ${f.name}`),'',`${total} bytes total (${total-used} bytes free)`].join('\n');
 return [`Directory of ${fs??'flash:'}/`,'',...files.map((f,i)=>`${String(i*8+11).padStart(7)}  -rw-  ${String(f.size).padStart(12)}  ${dateOf(d,f.name)}  ${f.name}`),'',`${total} bytes total (${total-used} bytes free)`].join('\n');}

export function registerFw(A:FwApi){const {confG,execG,ok,caretFor}=A;const cfgEdit=A.edit;
 /* flash contents and install state are not configuration: change them without marking the running-config unsaved */
 const edit=(c:Any,fn:(net:Any)=>string|void)=>{const d:Device=c.d;const net=structuredClone(d.net??{}) as Any;const r=fn(net);if(typeof r==='string'&&r)return ok(r);return {board:{...c.b,devices:c.b.devices.map((x:Device)=>x.id===d.id?{...x,net}:x)},output:''};};
 const ios=(c:Any)=>c.f==='ios'&&fwFamily(c.d)==='iosxe';
 const st=(n:Any):FwState=>(n.firmware??={});
 // ---- storage
 for(const fs of ['flash:','bootflash:','']){execG.add(fs?`dir ${fs}`:'dir',(c:Any)=>(fs==='bootflash:'&&c.f==='eos')||(fs==='flash:'&&c.f==='nxos')?ok(caretFor(c,4)):ok(dirText(c,fs||undefined)));}
 execG.add('show flash:',(c:Any)=>c.f!=='ios'?ok(caretFor(c,5)):ok(dirText(c))).add('show flash',(c:Any)=>c.f!=='ios'?ok(caretFor(c,5)):ok(dirText(c)))
  .add('show boot',(c:Any)=>{const s=fwState(c.d),run=runningImage(c.d);if(c.f==='eos')return ok(caretFor(c,5));
   if(c.f==='nxos')return ok(['Current Boot Variables:','','sup-1',`NXOS variable = bootflash:/${run?.file}`,'Boot POAP Disabled','','Boot Variables on next reload:','','sup-1',`NXOS variable = ${s.boot?.[0]??`bootflash:/${run?.file}`}`,'Boot POAP Disabled'].join('\n'));
   const bv=(s.boot??[]).length?s.boot!.map(x=>x.replace(/^(?!\w+:)/,'flash:')).join(';'):s.mode==='bundle'?`flash:${run?.file}`:'flash:packages.conf';
   return ok([`---------------------------`,`Switch 1`,`---------------------------`,`Current Boot Variables:`,`BOOT variable = ${bv};`,'','Boot Variables on next reload:',`BOOT variable = ${bv};`,'Manual Boot = no','Enable Break = yes','Boot Mode = DEVICE','iPXE Timeout = 0'].join('\n'));})
  .add('show bootvar',(c:Any)=>execG.parse('show boot').run(c,[]))
  .add('show boot-config',(c:Any)=>{if(c.f!=='eos')return ok(caretFor(c,5));const s=fwState(c.d),run=runningImage(c.d);return ok([`Software image: ${s.boot?.[0]??`flash:/${run?.file}`}`,'Console speed: (not set)','Aboot password (encrypted): (not set)','Memory test iterations: (not set)'].join('\n'));})
  .add('verify /md5 <WORD>',(c:Any,a:string[])=>{const n=stripFs(a[0]);const f=flashFiles(c.d).find(x=>x.name===n);if(!f)return ok(`%Error opening ${a[0]} (No such file or directory)`);const m=f.md5??imageByFile(c.d,n)?.md5??(n.length*977).toString(16).padStart(32,'0');return ok(`${'.'.repeat(60)}Done!\nverify /md5 (${fsOf(c)}${n}) = ${m}`);})
  .add('verify /md5 <WORD> <WORD>',(c:Any,a:string[])=>{const n=stripFs(a[0]);const f=flashFiles(c.d).find(x=>x.name===n);if(!f)return ok(`%Error opening ${a[0]} (No such file or directory)`);const m=f.md5??imageByFile(c.d,n)?.md5??'';return ok(`${'.'.repeat(60)}Done!\n${m===a[1].toLowerCase()?'Verified':'%Error verifying'} (${fsOf(c)}${n}) = ${m}`);})
  .add('delete <WORD>',(c:Any,a:string[])=>{const n=stripFs(a[0]);if(n===runningImage(c.d)?.file||n==='packages.conf'||/\.pkg$/.test(n))return ok(`%Error deleting ${fsOf(c)}${n} (file is in use by the running image)`);return edit(c,(net:Any)=>{if(!deleteFlashFile(net,n))return `%Error deleting ${fsOf(c)}${n} (No such file or directory)`;});})
  .add('delete /force <WORD>',(c:Any,a:string[])=>execG.parse(`delete ${a[0]}`).run(c,[a[0]]));
 // ---- transfers
 execG.add('copy tftp: flash:',(c:Any)=>({session:{...c.s,confirm:'copytftp',fwPlan:{step:0,dst:'flash:'}},output:'Address or name of remote host []? '}))
  .add('copy tftp: bootflash:',(c:Any)=>({session:{...c.s,confirm:'copytftp',fwPlan:{step:0,dst:'bootflash:'}},output:'Address or name of remote host []? '}))
  .add('copy <WORD> <WORD>',(c:Any,a:string[])=>{if(!/^(tftp|ftp):\/\/|^usbflash0:|^usb1:/i.test(a[0])&&!/^(tftp|ftp):\/\//i.test(a[1]))return ok(caretFor(c,c.raw.indexOf(a[0])));const r=doCopy(c,a[0],a[1]);return {...(r.board?{board:r.board}:{}),output:r.output};})
  .add('copy <WORD> <WORD> vrf <WORD>',(c:Any,a:string[])=>{const r=doCopy(c,a[0],a[1],a[2]);return {...(r.board?{board:r.board}:{}),output:r.output};});
 // ---- IOS-XE bundle mode: boot system
 confG.add('boot system <WORD>',(c:Any,a:string[])=>{if(c.f==='nxos')return ok(caretFor(c,5));const n=stripFs(a[0]);if(n!=='packages.conf'&&!flashFiles(c.d).some(f=>f.name===n))return {...cfgEdit(c,(net:Any)=>{st(net).boot=[...(st(net).boot??[]).filter(x=>x!==a[0]),a[0]];}),output:`% Warning: ${a[0]} does not exist on ${fsOf(c)} — the switch will not boot it`};
   const cp=compatible(c.d,n);if(n!=='packages.conf'&&!cp.ok)return ok(`% Warning: ${cp.why}`);return cfgEdit(c,(net:Any)=>{st(net).boot=c.f==='eos'?[a[0]]:[...(st(net).boot??[]).filter(x=>x!==a[0]),a[0]];});})
  .add('boot system switch all <WORD>',(c:Any,a:string[])=>confG.parse(`boot system ${a[0]}`).run(c,[a[0]]))
  .add('no boot system',(c:Any)=>cfgEdit(c,(net:Any)=>{delete st(net).boot;}))
  .add('no boot system <WORD>',(c:Any,a:string[])=>cfgEdit(c,(net:Any)=>{st(net).boot=(st(net).boot??[]).filter(x=>x!==a[0]);}))
  .add('boot nxos <WORD>',(c:Any,a:string[])=>{if(c.f!=='nxos')return ok(caretFor(c,0));const n=stripFs(a[0]);if(!flashFiles(c.d).some(f=>f.name===n))return ok(`Image doesn't exist: ${a[0]}`);const cp=compatible(c.d,n);if(!cp.ok)return ok(`Image verification failed: ${cp.why}`);return {...cfgEdit(c,(net:Any)=>{st(net).boot=[`bootflash:/${n}`];}),output:'Performing image verification and compatibility check, please wait....'};});
 // ---- IOS-XE install mode
 execG.add('install add file <WORD>',(c:Any,a:string[])=>install(c,a[0],false,false))
  .add('install add file <WORD> activate',(c:Any,a:string[])=>install(c,a[0],true,false))
  .add('install add file <WORD> activate commit',(c:Any,a:string[])=>install(c,a[0],true,true))
  .add('install add file <WORD> activate commit prompt-level none',(c:Any,a:string[])=>install(c,a[0],true,true,true))
  .add('install activate',(c:Any)=>{const s=fwState(c.d);if(!ios(c))return ok(caretFor(c,0));if(s.install?.state!=='added')return ok('install_activate: START\nFAILED: install_activate : No package added. Use install add first.');return {session:{...c.s,confirm:'fwgo',fwPlan:{kind:'activate',file:s.install.file,commit:false}},output:'install_activate: START\nThis operation may require a reload of the system. Do you want to proceed? [y/n]'};})
  .add('install commit',(c:Any)=>{if(!ios(c))return ok(caretFor(c,0));const s=fwState(c.d);if(s.install?.state!=='activated'&&!s.install)return ok('install_commit: START\nFAILED: Nothing to commit');return {...edit(c,(net:Any)=>{delete st(net).install;st(net).mode='install';}),output:'install_commit: START\n--- Starting Commit ---\nPerforming Commit on all members\n  [1] Commit package(s) on Switch 1\n  [1] Finished Commit on Switch 1\nChecking status of Commit on [1]\nCommit: Passed on [1]\nFinished Commit\n\nSUCCESS: install_commit'};})
  .add('install rollback to committed',(c:Any)=>{if(!ios(c))return ok(caretFor(c,0));const s=fwState(c.d);if(!s.install?.prev)return ok('install_rollback: START\nFAILED: No uncommitted install to roll back');return {session:{...c.s,confirm:'fwgo',fwPlan:{kind:'rollback',file:s.install.prev}},output:'install_rollback: START\nThis operation may require a reload of the system. Do you want to proceed? [y/n]'};})
  .add('install abort',(c:Any)=>{if(!ios(c))return ok(caretFor(c,0));const s=fwState(c.d);if(!s.install)return ok('install_abort: START\nFAILED: No install operation in progress');return {...edit(c,(net:Any)=>{delete st(net).install;}),output:'install_abort: START\nSUCCESS: install_abort'};})
  .add('install remove inactive',(c:Any)=>{if(!ios(c))return ok(caretFor(c,0));const run=runningImage(c.d)?.file;return {...edit(c,(net:Any)=>{const s=st(net);s.files=(s.files??[]).filter(f=>!/\.(bin|pkg)$/.test(f.name)||f.name===run);}),output:'install_remove: START\nCleaning up unnecessary package files\n  Scanning boot directory for packages ... done.\n  Preparing packages list to delete ...\n  [1] Finished Remove on Switch 1\nSUCCESS: install_remove'};})
  .add('show install summary',(c:Any)=>{if(!ios(c))return ok(caretFor(c,5));const s=fwState(c.d),run=runningImage(c.d);const rows=[`IMG   ${s.install?.state==='activated'?'U':'C'}    ${run?.version}.0.${(run?.md5??'').slice(0,4)}`,...(s.install?.state==='added'?[`IMG   I    ${imageByFile(c.d,s.install.file)?.version}.0.${(imageByFile(c.d,s.install.file)?.md5??'').slice(0,4)}`]:[])];
   return ok(['[ Switch 1 ] Installed Package(s) Information:','State (St): I - Inactive, U - Activated & Uncommitted,','            C - Activated & Committed, D - Deactivated & Uncommitted','--------------------------------------------------------------------------------','Type  St   Filename/Version','--------------------------------------------------------------------------------',...rows,'','--------------------------------------------------------------------------------',`Auto abort timer: ${s.install?.state==='activated'?'active , time before rollback - 01:59:12':'inactive'}`,'--------------------------------------------------------------------------------'].join('\n'));})
  .add('show install log',(c:Any)=>ios(c)?ok(`[0|install_op_boot]: START ${new Date().toUTCString()}\n[0|install_op_boot]: END SUCCESS`):ok(caretFor(c,5)));
 // ---- NX-OS pre-upgrade impact check (no change, no reload)
 execG.add('show install all impact nxos <WORD>',(c:Any,a:string[])=>{if(c.f!=='nxos')return ok(caretFor(c,5));const n=stripFs(a[0]);if(!flashFiles(c.d).some(f=>f.name===n))return ok(`Installer will perform impact only check. Please wait.\n\nVerifying image ${a[0]} for boot variable "nxos".\n[####################] 100% -- FAIL.\nReturn code 0x40930011 (Image file does not exist).`);
   const cp=compatible(c.d,n);const cur=runningImage(c.d),nw=imageByFile(c.d,n);
   if(!cp.ok||!nw)return ok(`Installer will perform impact only check. Please wait.\n\nVerifying image bootflash:/${n} for boot variable "nxos".\n[####################] 100% -- FAIL.\nReturn code 0x4045001D (image is not supported on this platform: ${cp.why}).`);
   const same=cur?.file===nw.file;return ok([`Installer will perform impact only check. Please wait.`,'',`Verifying image bootflash:/${n} for boot variable "nxos".`,'[####################] 100% -- SUCCESS','','Verifying image type.','[####################] 100% -- SUCCESS','',`Preparing "nxos" version info using image bootflash:/${n}.`,'[####################] 100% -- SUCCESS','','Performing module support checks.','[####################] 100% -- SUCCESS','','Notifying services about system upgrade.','[####################] 100% -- SUCCESS','','','Compatibility check is done:','Module  bootable          Impact  Install-type  Reason','------  --------  --------------  ------------  ------',`     1       yes  ${same?'non-disruptive':'    disruptive'}  ${same?'      none':'     reset'}  ${same?'':'Default upgrade is not hitless'}`,'','','Images will be upgraded according to following table:','Module       Image                  Running-Version(pri:alt)           New-Version  Upg-Required','------  ----------  ----------------------------------------  -------------------  ------------',`     1        nxos  ${(cur?.version??'').padEnd(40)}  ${nw.version.padEnd(19)}  ${same?'no':'yes'}`,`     1        bios  v${cur?.rom??''}(05/17/2023):v${cur?.rom??''}(05/17/2023)  v${nw.rom??''}(05/17/2023)  no`].join('\n'));});
 // ---- NX-OS install all
 execG.add('install all nxos <WORD>',(c:Any,a:string[])=>{if(c.f!=='nxos')return ok(caretFor(c,0));const n=stripFs(a[0]);if(!flashFiles(c.d).some(f=>f.name===n))return ok(`Installer will perform compatibility check first. Please wait.\nInstaller is forced disruptive\n\nVerifying image ${a[0]} for boot variable "nxos".\n[####################] 100% -- FAIL.\nReturn code 0x40930011 (Image file does not exist).`);
   const cp=compatible(c.d,n);if(!cp.ok)return ok(`Verifying image bootflash:/${n} for boot variable "nxos".\n[####################] 100% -- FAIL.\nReturn code 0x4045001D (image is not supported on this platform: ${cp.why}).`);const cur=runningImage(c.d),nw=imageByFile(c.d,n)!;
   return {session:{...c.s,confirm:'fwgo',fwPlan:{kind:'nxos',file:n}},output:[`Installer will perform compatibility check first. Please wait.`,`Installer is forced disruptive`,'',`Verifying image bootflash:/${n} for boot variable "nxos".`,'[####################] 100% -- SUCCESS','',`Verifying image type.`,'[####################] 100% -- SUCCESS','','Preparing "nxos" version info using image bootflash:/'+n+'.','[####################] 100% -- SUCCESS','','Performing module support checks.','[####################] 100% -- SUCCESS','','Notifying services about system upgrade.','[####################] 100% -- SUCCESS','','','Compatibility check is done:','Module  bootable          Impact  Install-type  Reason','------  --------  --------------  ------------  ------','     1       yes      disruptive         reset  Default upgrade is not hitless','','','Images will be upgraded according to following table:','Module       Image                  Running-Version(pri:alt)           New-Version  Upg-Required','------  ----------  ----------------------------------------  -------------------  ------------',`     1        nxos  ${(cur?.version??'').padEnd(40)}  ${nw.version.padEnd(19)}  yes`,`     1        bios  v${cur?.rom??''}(05/17/2023):v${cur?.rom??''}(05/17/2023)  v${nw.rom??''}(05/17/2023)  no`,'','','Switch will be reloaded for disruptive upgrade.','Do you want to continue with the installation (y/n)?  [n] '].join('\n')};});
 // ---- EOS: install source (alias to copy + boot system)
 execG.add('show version detail',(c:Any)=>c.f==='eos'?ok(`Software image version: ${runningImage(c.d)?.version}\nImage file: flash:/${runningImage(c.d)?.file}`):ok(caretFor(c,13)));
 function install(c:Any,file:string,activate:boolean,commit:boolean,noPrompt=false){if(!ios(c))return ok(caretFor(c,0));const n=stripFs(file);const f=flashFiles(c.d).find(x=>x.name===n);
  if(!f)return ok(`install_add: START\nFAILED: install_add : File ${file} does not exist`);const cp=compatible(c.d,n);if(!cp.ok)return ok(`install_add: START\ninstall_add: Adding IMG\n--- Starting initial file syncing ---\nFAILED: install_add : ${cp.why}\n% The image is not compatible with this platform.`);
  const img=imageByFile(c.d,n)!;const head=[`install_add_activate_commit: START ${new Date().toUTCString()}`,'install_add_activate_commit: Adding PACKAGE','install_add_activate_commit: Checking whether new add is allowed ....','','--- Starting initial file syncing ---',`Info: Finished copying ${file} to the selected switch(es)`,'Finished initial file syncing','','--- Starting Add ---','Performing Add on all members',`  [1] Add package(s) on switch 1`,`  [1] Finished Add on switch 1`,'Checking status of Add on [1]','Add: Passed on [1]','Finished Add','',`Image added. Version: ${img.version}.0.${img.md5.slice(0,4)}`];
  const b2=edit(c,(net:Any)=>{const s=st(net);s.install={file:n,state:'added',prev:runningImage(c.d)?.file};});
  if(!activate)return {...b2,output:head.join('\n').replace(/install_add_activate_commit/g,'install_add')+'\nSUCCESS: install_add'};
  const lines=[...head,'install_add_activate_commit: Activating PACKAGE','Following packages shall be activated:',...['rpbase','rpboot','guestshell','srdriver','webui'].map(p=>`${fsOf(c)}${n.replace(/\.\d.*$/,'')}-${p}.${img.version}.SPA.pkg`),''];
  if(noPrompt)return {...b2,session:{...c.s,confirm:'fwgo',fwPlan:{kind:'activate',file:n,commit,auto:true}},output:lines.join('\n')};
  return {...b2,session:{...c.s,confirm:'fwgo',fwPlan:{kind:'activate',file:n,commit}},output:[...lines,'This operation may require a reload of the system. Do you want to proceed? [y/n]'].join('\n')};}
}

/** answer to a firmware confirm prompt (`fwgo`) or the interactive copy (`copytftp`) */
export function fwConfirm(A:FwApi,c:Any,line:string):Any{const s=c.s,p=s.fwPlan as Any;const t=line.trim();
 if(s.confirm==='copytftp'){if(p.step===0){if(!t)return {session:{...s,confirm:undefined,fwPlan:undefined},output:'%Error parsing tftp:// (Missing host)'};return {session:{...s,fwPlan:{...p,step:1,host:t}},output:'Source filename []? '};}
  if(p.step===1){if(!t)return {session:{...s,confirm:undefined,fwPlan:undefined},output:'%Error: missing source file name'};return {session:{...s,fwPlan:{...p,step:2,file:t}},output:`Destination filename [${t}]? `};}
  const r=doCopy({...c,s},`tftp://${p.host}/${p.file}`,`${p.dst}${t||p.file}`);return {...(r.board?{board:r.board}:{}),session:{...s,confirm:undefined,fwPlan:undefined},output:r.output};}
 const yes=/^(y|ye|yes)$/i.test(t)||p.auto;if(!yes)return {session:{...s,confirm:undefined,fwPlan:undefined},output:p.kind==='nxos'?'Install has been aborted by user.':'install_activate: Aborted by user'};
 /* apply: the boot selection at reload picks the activated image */
 const d:Device=c.d;const net=structuredClone(d.net??{}) as Any;const fw=(net.firmware??={}) as FwState;
 if(p.kind==='nxos'){fw.boot=[`bootflash:/${p.file}`];}
 else{fw.install={file:p.file,state:'activated',prev:fw.install?.prev??runningImage(d)?.file};fw.mode='install';fw.boot=['flash:packages.conf'];if(p.commit){/* committed right after the reload */}}
 const b2={...c.b,devices:c.b.devices.map((x:Device)=>x.id===d.id?{...x,net}:x)};
 const pre=p.kind==='nxos'?['Install is in progress, please wait.','','Performing runtime checks.','[####################] 100% -- SUCCESS','','Setting boot variables.','[####################] 100% -- SUCCESS','','Performing configuration copy.','[####################] 100% -- SUCCESS','','Finishing the upgrade, switch will reboot in 10 seconds.']
  :['--- Starting Activate ---','Performing Activate on all members','  [1] Activate package(s) on switch 1','  [1] Finished Activate on switch 1','Checking status of Activate on [1]','Activate: Passed on [1]','Finished Activate','',...(p.commit?['--- Starting Commit ---','Performing Commit on all members','  [1] Commit package(s) on switch 1','  [1] Finished Commit on switch 1','Checking status of Commit on [1]','Commit: Passed on [1]','Finished Commit','']:[]),'Send model notification for install_add_activate_commit before reload','[1]: Performing Upgrade_Service','Install will reload the system now!',`SUCCESS: install_add_activate_commit ${new Date().toUTCString()}`];
 const res=A.reloadResult({...c,b:b2,d:b2.devices.find((x:Device)=>x.id===d.id),s:{...s,confirm:undefined,fwPlan:undefined}},pre);
 if((p.commit||p.kind==='rollback')&&p.kind!=='nxos'){/* commit after boot: clear the install marker so it does not roll back */const nd=res.board.devices.find((x:Device)=>x.id===d.id);const f2=(nd.net.firmware??{}) as FwState;delete f2.install;}
 return res;}
export {shortVer};
export type {FwFile};
