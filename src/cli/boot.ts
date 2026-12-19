/* Boot console and the IOS "System Configuration Dialog" (initial setup wizard). */
import {isUnifi,unifiRole} from './unifi.ts';
import {ports,type Board,type Device} from '../board.ts';
import {cliName,longIf,flavorOf,hostLabel,pidOf,serialOf,extOf,cloneNet,patchDevice,isIp,isMask} from './common.ts';
import {fmtMac,macFor} from '../portTelemetry.ts';
import type {CliSession} from './ios.ts';
import {runningImage,shortVer,fwState} from './firmware.ts';

/** Realistic power-on console output for this device (vendor specific). */
export function bootLog(d:Device):string[]{
 const f=flavorOf(d),pid=pidOf(d),h=hostLabel(d),mac=fmtMac(macFor(d.id,''),'colon');const fw=runningImage(d),st=fwState(d);
 if(isUnifi(d)&&(f==='unifi'||f==='ap')){const r=unifiRole(d);const v=r==='gateway'?'4.1.13':r==='switch'?'7.1.26':'6.6.77';const nx=d.net as {inform?:string;unifiSite?:string}|undefined;
  return ['U-Boot 2020.10-ubnt (Mar 14 2024)','DRAM:  '+(r==='gateway'?'8 GiB':'512 MiB'),'Starting kernel ...','[    0.000000] Linux version 5.4.213-ui-'+(r==='gateway'?'alpine':'ipq50xx')+' (builder@unifi) #5.4.213 SMP','[    4.10] ubnt: board id '+String(d.modelKey).toUpperCase(),
   ...(r==='gateway'?['[  OK  ] Started UniFi OS.','[  OK  ] Started UniFi Network application.',`UniFi OS ${v} — ${h} ready. Open the Network application (Config tab).`]:[`[   12.8] mcad: inform URL ${nx?.inform??'http://unifi:8080/inform'}`,`${String(d.modelKey).toUpperCase()} v${v} ready — ${nx?.unifiSite?'adopted (managed by UniFi Network)':'not adopted: set-inform http://<controller>:8080/inform'}`]),'',`${h} login: ubnt (SSH key auth)`];}
 if(f==='junos')return [fw?.rom?.startsWith('U-Boot')?'U-Boot 2016.01 (Jan 31 2023 - 04:20:13)':`BIOS ${fw?.rom?.replace(/^BIOS /,'')??'v18.6'} — POST complete`,'',`Board: ${pid} (CPU: ${/^ex2300/i.test(String(d.modelKey))?'ARM Cortex-A9 1.25 GHz':/^ex4400/i.test(String(d.modelKey))?'ARM Cortex-A72 2.2 GHz':/^mx/i.test(String(d.modelKey))?'Intel Xeon D-1500 (VM host)':/^qfx/i.test(String(d.modelKey))?'Intel Xeon D-1527':'Intel Atom C3558'})`,'DRAM:  16 GiB','Hit [Enter] to boot immediately, or space bar for command prompt.','Booting [/kernel]...','Copyright (c) 1992-2023 The FreeBSD Project.','Copyright (c) 1996-2023, Juniper Networks, Inc.',`JUNOS ${fw?.version??'23.4R2.13'} #0: ${fw?.compiled??'2024-04-12'} 18:22:31 UTC`,'Mounting junos-platform ...','Starting cron.','Local package initialization:.','Starting Junos daemons: mgd chassisd rpd dcd ...','',`${pid} (ttyu0)`,'',extOf(d).setupDone||d.net?'login: ':'Amnesiac (ttyu0)','',extOf(d).setupDone||d.net?'':'login: root','','--- JUNOS 23.4R1.9 Kernel 64-bit  JNPR-12.1-20231207.0b3e8fa_builder_stable_12_234','root@:RE:0% cli','root>'];
 if(f==='nxos')return ['Loader Version 8.06','',`Booting bootflash:/${fw?.file??'nxos64-cs.10.3.4a.M.bin'}`,'Trying diskboot','Filesystem type is ext2fs, partition type 0x83','Image valid','','INIT: version 2.88 booting',`Starting Nexus9k (${pid}) ...`,'Checking all filesystems....... done.','Loading system software',`Uncompressing system image: bootflash:/${fw?.file??'nxos64-cs.10.3.4a.M.bin'}`,'System is coming up ... Please wait ...','%$ VDC-1 %$ %USER-2-SYSTEM_MSG: <<%USBHSD-2-MOUNT>> logflash: online','',...(extOf(d).setupDone||d.net?[]:['Abort Power On Auto Provisioning [yes - continue with normal setup, skip - bypass password and basic configuration, no - continue with Power On Auto Provisioning] (yes/skip/no)[no]: yes','         ---- System Admin Account Setup ----']),'',`User Access Verification`,`${h} login: admin`];
 if(f==='sonic')return ['ONIE: Booting SONiC OS '+(fw?.version??'SONiC.202405.10'),'[    0.000000] Linux version 6.1.0-22-2-amd64 (debian-kernel@lists.debian.org) #1 SMP PREEMPT_DYNAMIC','[    0.000000] Command line: BOOT_IMAGE=/image-SONiC/boot/vmlinuz-6.1.0-22-2-amd64 console=ttyS0,115200n8','[    3.412104] systemd[1]: Detected architecture x86-64.','[  OK  ] Started database.service - SONiC Redis database container.','[  OK  ] Started pmon.service - Platform monitor container.','[  OK  ] Started syncd.service - SAI switch state sync container.','[  OK  ] Started swss.service - Switch State Service (orchagent).','[  OK  ] Started bgp.service - FRRouting BGP/OSPF container.','[  OK  ] Started lldp.service - LLDP container.','',`Debian GNU/Linux 12 (bookworm) ${h.toLowerCase()} ttyS0`,'',`${h.toLowerCase()} login: admin`,`SONiC Software Version: ${fw?.version??'SONiC.202405.10'}`];
 if(f==='iosxr')return [`ROMMON Version ${fw?.rom?.replace(/^ROMMON /,'')??'1.14'}`,`Booting Cisco IOS XR image ${fw?.file??'asr9k-mini-x64-7.9.2.iso'} ...`,`Cisco IOS XR Software, Version ${fw?.version??'7.9.2'}`,'Copyright (c) 2013-2026 by Cisco Systems, Inc.','System Bootstrap complete — bringing up RP and line cards ...',`RP/0/${/^asr-?9001/i.test(String(d.modelKey??''))?'RSP0':'RP0'}/CPU0:IOS XR RUN`,'',`User Access Verification`,`Username: admin`];
 if(f==='f5')return ['F5OS-A Bootloader 1.8.0 — BIG-IP r2800',`Loading TMOS ${fw?.version??'17.1.1.4'} tenant image ...`,'[  OK  ] Started tmm (Traffic Management Microkernel).','[  OK  ] Started mcpd & tmsh management shell.',`${h} login: root`];
 if(f==='ise')return ['Cisco IMC BIOS — Secure Network Server SNS-3615',`Booting Cisco Application Deployment Engine OS (ISE ${fw?.version??'3.3.0.430'}) ...`,'[  OK  ] Application Server: running','[  OK  ] ISE RADIUS / TACACS+ Policy Service: running',`${h.toLowerCase()} login: admin`];
 if(f==='netcloud')return ['U-Boot 2022.07-cradlepoint (E3000-C18B)',`Booting NetCloud OS ${fw?.version??'7.24.90'} ...`,'[  OK  ] Embedded 5G Sub-6 / LTE Cat18 modem ready (SIM1 Attached)',`[admin@${h}: /]$`];
 if(f==='routeros')return ['RouterBOOT booter 7.16.1','CCR2004-16G-2S+ (Annapurna Labs Alpine v2 ARM64)',`Loading MikroTik RouterOS ${fw?.version??'7.16.1'} ...`,'Starting services...','',`MikroTik ${fw?.version??'7.16.1'} (stable)`,`${h} Login: admin`];
 if(f==='host'){if(d.kind==='server')return ['iDRAC/BMC: system power on','Initializing firmware interfaces... Lifecycle Controller ready','Booting from NVMe (Rocky Linux 9)','[  OK  ] Reached target Multi-User System.','',`${h.toLowerCase()} login: admin`];
  if(/^(g\d-|camera)/i.test(String(d.modelKey??'')))return ['U-Boot 2022.04-ubnt (ARM64)','Booting embedded Linux kernel 5.10.176-protect ...','Starting UniFi Protect camera daemon ...',`Camera ${h} ready (${d.net?.host?.mode==='static'?'static IPv4':'DHCP'})`];
  if(d.kind==='workstation')return ['Dell BIOS 1.18.0 — POST complete','Starting Windows...','Preparing network connections','Windows 11 Enterprise — Ethernet: '+(d.net?.host?.mode==='static'?'static address':'DHCP')];
  return ['Booting...','Image loaded','Requesting IP address via DHCP...','Ready'];}
 if(f==='eos')return ['Aboot 9.0.3-4core','Press Control-C now to enter Aboot shell',`Booting flash:/${fw?.file??'EOS-4.31.2F.swi'}`,'Starting EOS initialization stage 1','Starting EOS initialization stage 2','Completing EOS initialization','',`${h} login: admin`];
 const sw=d.kind==='switch';const first=ports(d).slice(0,4);
 return [
  `${sw?'Switch':'Router'} Ready`,'',`Initializing Hardware ...`,'',`System Bootstrap, Version ${(fw?.rom??'17.12.1r').replace(/\[.*$/,'')}, RELEASE SOFTWARE (P)`,'Compiled Wed 01/18/2023 12:00:00.00 by rel','',
  'Current image running: Boot ROM1','Last reset cause: PowerOn',`${pid} platform with 8388608 Kbytes of main memory`,'',`Preparing to autoboot. [Press Ctrl-C to interrupt]  0`,
  `boot: attempting to boot from [flash:${st.mode==='bundle'?fw?.file:'packages.conf'}]`,`boot: reading file ${st.mode==='bundle'?fw?.file:'packages.conf'}`,'#'.repeat(60),'',
  'Waiting for 120 seconds for other switches to boot','#'.repeat(20),'','              Restricted Rights Legend','',
  'Use, duplication, or disclosure by the Government is','subject to restrictions as set forth in subparagraph','(c) of the Commercial Computer Software - Restricted','Rights clause at FAR sec. 52.227-19 and subparagraph','(c) (1) (ii) of the Rights in Technical Data and Computer','Software clause at DFARS sec. 252.227-7013.','',
  `Cisco IOS Software [${fw?.codename??'Dublin'}], ${fw?.platform??(sw?'Catalyst L3 Switch Software (CAT9K_IOSXE)':'c8000be Software (X86_64_LINUX_IOSD-UNIVERSALK9-M)')}, Version ${shortVer(fw?.version??'17.12.04')}, RELEASE SOFTWARE (fc5)`,
  'Booting Cisco IOS-XE ...',`cisco ${pid} (X86) processor with 1338934K/6147K bytes of memory.`,`Processor board ID ${serialOf(d)}`,`${ports(d).length} Ethernet interfaces`,`Base Ethernet MAC Address          : ${mac}`,'',
  'Press RETURN to get started!','',
  ...first.map(p=>`*${new Date().toISOString().slice(11,23)}: %LINK-3-UPDOWN: Interface ${longIf(d,p)}, changed state to down`),
  `*${new Date().toISOString().slice(11,23)}: %SYS-5-RESTART: System restarted --`,
  /* factory default: the console waits at "Press RETURN to get started!"; the System Configuration Dialog follows the RETURN (runSetup, wait) */
 ];
}

/** True for an IOS device nobody has configured yet (fresh from the box). */
export function needsSetup(d:Device):boolean{
 const f=flavorOf(d);if(f!=='ios')return false;const n=extOf(d);
 if(n.setupDone)return false;
 const stockName=/^(Ethernet switch|Router|Firewall|Switch)\s*\d*$/i.test(d.name);
 const hasNet=Boolean(d.net&&Object.keys(d.net).filter(k=>!['saved','bootedAt','startup','startupSnap','pendingReload','svlPendingReload','firmware'].includes(k)).length);const hasProfiles=Boolean(d.portProfiles&&Object.keys(d.portProfiles).length);
 return stockName&&!hasNet&&!hasProfiles&&!d.disabled.length;
}

export type SetupState={step:number;vals:Record<string,string>;bad?:number;/** waiting for RETURN after the boot banner, before the dialog */wait?:boolean};
const LOOKS_CMD=/^(en(a(b(le?)?)?)?|conf(igure)?( t(erminal)?)?|sh(ow?)?\s|int(erface)?\s|host(name)?\s|vlan\s|ip\s|no\s|router\s|line\s|username\s|end|exit|do\s|copy\s|wr(ite)?|banner\s|service\s|spanning-tree\s|access-list\s|crypto\s|ntp\s|logging\s|snmp-server\s|!)/i;
const STEPS=['dialog','basic','hostname','secret','password','vty','mgmtYes','mgmtIf','mgmtIp','mgmtMask','choice'] as const;
const Q=(d:Device):Record<(typeof STEPS)[number],string>=>({
 dialog:'Would you like to enter the initial configuration dialog? [yes/no]: ',
 basic:'At any point you may enter a question mark \'?\' for help.\nUse ctrl-c to abort configuration dialog at any prompt.\nDefault settings are in square brackets \'[]\'.\n\nBasic management setup configures only enough connectivity\nfor management of the system, extended setup will ask you\nto configure each interface on the system\n\nWould you like to enter basic management setup? [yes/no]: ',
 hostname:`Configuring global parameters:\n\n  Enter host name [${d.kind==='router'?'Router':'Switch'}]: `,
 secret:'\n  The enable secret is a password used to protect access to\n  privileged EXEC and configuration modes. This password, after\n  entered, becomes encrypted in the configuration.\n  Enter enable secret: ',
 password:'\n  The enable password is used when you do not specify an\n  enable secret password, with some older software versions, and\n  some boot images.\n  Enter enable password: ',
 vty:'\n  The virtual terminal password is used to protect\n  access to the router over a network interface.\n  Enter virtual terminal password: ',
 mgmtYes:`  Configure SNMP Network Management? [no]: no\n\nCurrent interface summary\n\nInterface              IP-Address      OK? Method Status                Protocol\n${ports(d).slice(0,6).map(p=>`${longIf(d,p).padEnd(22)} unassigned      YES unset  down                  down`).join('\n')}\n\nConfigure a management interface? [yes/no]: `,
 mgmtIf:`Enter interface name used to connect to the\nmanagement network from the above interface summary: `,
 mgmtIp:'  Configure IP on this interface? [yes]: yes\n    IP address for this interface: ',
 mgmtMask:'    Subnet mask for this interface [255.255.255.0] : ',
 choice:'',
});
/** Prompt text for the current setup step. */
export function setupPrompt(d:Device,st:SetupState):string{return Q(d)[STEPS[st.step]];}

/** Advance the setup wizard with one answer. Returns the updated board/session and the console text. */
export function runSetup(b:Board,d:Device,s:CliSession&{setup?:SetupState},raw:string):{board:Board;session:CliSession&{setup?:SetupState};output:string;replay?:boolean}{
 const st0=s.setup??{step:0,vals:{}};const a=raw.trim();
 /* RETURN after "Press RETURN to get started!" opens the dialog; scripted flows that answer straight away (yes/no, a pasted config) still work */
 if(st0.wait&&!a)return {board:b,session:{...s,setup:{step:0,vals:{}}},output:'\n         --- System Configuration Dialog ---\n\n'+Q(d).dialog};
 const st={...st0,wait:undefined};const step=STEPS[st.step];const v={...st.vals};
 const next=(n:number,extra='')=>({board:b,session:{...s,setup:{step:n,vals:v}},output:extra+Q(d)[STEPS[n]]});
 const toPrompt=(board:Board,msg:string)=>({board,session:{mode:'user' as const,port:'',history:s.history},output:msg+'\nPress RETURN to get started!\n'});
 const markDone=(board:Board)=>{const dd=board.devices.find(x=>x.id===d.id)!;const n=cloneNet(dd);n.setupDone=true;return patchDevice(board,d.id,{net:n});};
 const badAnswer=(q:'dialog'|'basic')=>{const bad=(st.bad??0)+1;if(LOOKS_CMD.test(a)||bad>=2)return {board:markDone(b),session:{mode:'user' as const,port:'',history:s.history},output:'% Setup dialog skipped — continuing to the CLI\nPress RETURN to get started!\n',replay:true};return {board:b,session:{...s,setup:{...st,bad}},output:'% Please answer \'yes\' or \'no\'.\n'+Q(d)[q]};};
 const yn=(x:string)=>/^y(es)?$/i.test(x)?true:/^no?$/i.test(x)?false:undefined;
 switch(step){
  case 'dialog':{const y=yn(a);if(y===undefined)return badAnswer('dialog');if(!y)return toPrompt(markDone(b),'');return next(1);}
  case 'basic':{const y=yn(a);if(y===undefined)return badAnswer('basic');if(!y)return toPrompt(markDone(b),'\n');return next(2);}
  case 'hostname':v.hostname=a||(d.kind==='router'?'Router':'Switch');if(/\s/.test(v.hostname))return {board:b,session:s,output:'% Hostname may not contain spaces.\n'+Q(d).hostname};return next(3);
  case 'secret':if(!a)return {board:b,session:s,output:'% No defaulting allowed\n'+Q(d).secret};v.secret=a;return next(4);
  case 'password':if(!a)return {board:b,session:s,output:'% No defaulting allowed\n'+Q(d).password};if(a===v.secret)return {board:b,session:s,output:'\n  Please choose a password that is different from the enable secret\n'+Q(d).password};v.password=a;return next(5);
  case 'vty':if(!a)return {board:b,session:s,output:'% No defaulting allowed\n'+Q(d).vty};v.vty=a;return next(6);
  case 'mgmtYes':{const y=yn(a||'no');if(!y)return {...next(10),output:summary(d,v)};return next(7);}
  case 'mgmtIf':{const p=ports(d).find(x=>longIf(d,x).toLowerCase()===a.toLowerCase()||cliName(d,x).toLowerCase()===a.toLowerCase());if(!p)return {board:b,session:s,output:`% Invalid interface name\n`+Q(d).mgmtIf};v.mgmtIf=p;return next(8);}
  case 'mgmtIp':if(!isIp(a))return {board:b,session:s,output:'% Bad IP address\n'+Q(d).mgmtIp};v.ip=a;return next(9);
  case 'mgmtMask':{const m=a||'255.255.255.0';if(!isMask(m))return {board:b,session:s,output:'% Bad mask\n'+Q(d).mgmtMask};v.mask=m;return {...next(10),output:summary(d,v)};}
  case 'choice':{
   const pick=a||'2';
   if(pick==='0')return toPrompt(markDone(b),'\n');
   if(pick==='1')return {board:b,session:{...s,setup:{step:2,vals:{}}},output:Q(d).hostname};
   if(pick!=='2')return {board:b,session:s,output:'% Please enter 0, 1 or 2.\nEnter your selection [2]: '};
   const n=cloneNet(d);n.enableSecret=v.secret;n.enablePassword=v.password;n.lines={...n.lines,vty:{...n.lines?.vty,password:v.vty,login:true}};n.setupDone=true;n.saved=true;
   const delta:Partial<Device>={name:v.hostname,net:n};
   if(v.mgmtIf&&v.ip){if(d.kind==='switch'){n.svis={...n.svis,'1':{ip:v.ip,mask:v.mask,shutdown:false}};}else{n.ifaces={...n.ifaces,[v.mgmtIf]:{...n.ifaces?.[v.mgmtIf],ip:v.ip,mask:v.mask}};}delta.disabled=d.disabled.filter(x=>x!==v.mgmtIf);}
   const nb=patchDevice(b,d.id,delta);
   return toPrompt(nb,`\nBuilding configuration...\n[OK]\nUse the enabled mode 'configure' command to modify this configuration.\n`);}
 }
 return toPrompt(markDone(b),'');
}
function summary(d:Device,v:Record<string,string>):string{
 const L=['','The following configuration command script was created:','',`hostname ${v.hostname}`,`enable secret 9 $9$${(v.secret??'').length}xQ1k`,`enable password ${v.password}`,'line vty 0 15',`password ${v.vty}`,'no snmp-server','!'];
 if(v.mgmtIf&&v.ip){if(d.kind==='switch')L.push('interface Vlan1',`ip address ${v.ip} ${v.mask}`,'no shutdown','!',`interface ${longIf(d,v.mgmtIf)}`,'no shutdown');else L.push(`interface ${longIf(d,v.mgmtIf)}`,'no shutdown',`ip address ${v.ip} ${v.mask}`);L.push('!');}
 L.push('end','','[0] Go to the IOS command prompt without saving this config.','[1] Return back to the setup without saving this config.','[2] Save this configuration to nvram and exit.','','Enter your selection [2]: ');
 return L.join('\n');
}

/** `reload`: the same platform boot as power-on, with SoftwareReload as reset cause, the StackWise Virtual / switch-number
    lines the chassis prints while it applies saved rommon settings, and LINK up logs for every cabled, enabled port. */
export function reloadLog(d:Device,o:{svl?:{domain:number;switchNumber:number;links:string[]}|null;applied:string[];linksUp:string[]}):string[]{
 const L=bootLog(d).filter(l=>needsSetup(d)||!/Configuration Dialog|initial configuration dialog/.test(l)).map(l=>l.replace('Last reset cause: PowerOn','Last reset cause: SoftwareReload').replace(/^Switch Ready$|^Router Ready$/,''));
 const ts=()=>`*${new Date().toISOString().slice(11,23)}`;const fl=flavorOf(d);const head=fl==='nxos'||fl==='eos'?[`Broadcast message from root@${hostLabel(d)}`,`        (/dev/ttyS0) at ${new Date().toUTCString().slice(17,22)} ...`,'','The system is going down for reboot NOW!','']:['%SYS-5-RELOAD: Reload requested by console. Reload Reason: Reload Command.','',`Chassis ${o.svl?.switchNumber??1} reloading, reason - Reload command`,''];
 const at=L.findIndex(l=>/^Waiting for 120 seconds/.test(l));
 const svl=o.svl?[`Stackwise Virtual: domain ${o.svl.domain}, switch number ${o.svl.switchNumber}`,`Switch number is ${o.svl.switchNumber}`,o.svl.links.length?'Waiting for remote chassis to join':'No SVL links configured — booting as a standalone chassis','']:[];
 if(at>=0)L.splice(at,2,...(svl.length?svl:['Waiting for 120 seconds for other switches to boot','#'.repeat(20)]));
 const pr=L.findIndex(l=>/^Press RETURN to get started!/.test(l));const tail=[...o.applied.map(x=>`${ts()}: %SYS-6-PENDING_APPLIED: ${x}`),...o.linksUp.flatMap(n=>[`${ts()}: %LINK-3-UPDOWN: Interface ${n}, changed state to up`,`${ts()}: %LINEPROTO-5-UPDOWN: Line protocol on Interface ${n}, changed state to up`])];
 if(pr>=0)L.splice(pr+2,0,...tail);else L.push(...tail);
 return [...head,...L.filter((l,i,a)=>!(l===''&&a[i-1]===''))];}
