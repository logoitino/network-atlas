/* Firmware model: one source of truth per device for the software image it runs (file name, version, train/codename,
   feature set) and for the files on its flash. Boot logs, `show version`, `show inventory`/`show platform` firmware
   rows, `dir flash:`, `show boot`, `show install summary` and every upgrade workflow read and write this.
   Device state lives in `net.firmware` (CLI-owned): {running, boot, files, install}. `running` is hardware state and
   survives reloads; `boot` (boot system / boot nxos / boot-config) is configuration and follows startup-config. */
import type {Board,Device} from '../board.ts';

export type FwFamily='opengear'|'nodegrid'|'iosxe'|'iosxr'|'nxos'|'eos'|'junos'|'aoscx'|'fortios'|'fortiswitch'|'fortiap'|'panos'|'ftd'|'cumulus'|'nvos'|'sonic'|'ciena'|'f5'|'ise'|'netcloud'|'routeros'|'ciscoap'|'arubaap'|'unifi'|'meraki'|'none';
export type FwImage={family:FwFamily;/** canonical version text the vendor prints (17.12.04, 10.3(4a), 4.31.2F, 23.4R2.13, FL.10.13.1040 …) */version:string;
 /** image file name as it sits on flash / the TFTP server */file:string;sizeB:number;md5:string;train?:string;codename?:string;featureSet?:string;
 /** platform software description (IOS-XE second line) */platform?:string;compiled:string;
 /** boot ROM / loader / BIOS version that ships with this image */rom?:string};
export type FwFile={name:string;size:number;md5?:string;date?:string};
export type FwState={running?:string;boot?:string[];files?:FwFile[];install?:{file:string;state:'added'|'activated';prev?:string};mode?:'install'|'bundle';secondary?:string;lastReset?:string};

const mk=(m:Device|{modelKey?:unknown;kind?:string})=>String((m as {reference?:unknown}).reference||(m as {modelKey?:unknown}).modelKey||'').toLowerCase();
const h32=(x:string)=>{let h=2166136261;for(const ch of x){h^=ch.charCodeAt(0);h=Math.imul(h,16777619)>>>0;}return h>>>0;};
const md5Of=(f:string)=>[0,1,2,3].map(i=>h32(f+i).toString(16).padStart(8,'0')).join('');
const size=(f:string,base:number)=>base+(h32(f)%(base/50|0));

/** which software family a device runs */
export function fwFamily(d:Device|{modelKey?:unknown;kind?:string;reference?:unknown}):FwFamily{const m=mk(d as Device),r=String((d as {reference?:unknown}).reference??'').toLowerCase(),k=(d as {kind?:string}).kind;
 if(k==='patch'||k==='power'||/^(cch-\d|cat6[a-]?-\d|fhd-\d|mpo-\d|hcm-\d|vcm-\d|blank-\d|shelf-\d|fap-ose-|pon-splitter|.*-blank$)/.test(m))return 'none';
 if(/^zpe-nodegrid/.test(m))return 'nodegrid';if(/^opengear/.test(m))return 'opengear';if(/^(wedge|minipack|backpack)/.test(m))return 'sonic';
 if(/^(asr-?9\d+|cisco-88\d+)/.test(m))return 'iosxr';if(/^ciena-(8112|waveserver|rls)/.test(m))return 'ciena';
 if(/^f5-r\d+/.test(m))return 'f5';if(/^cisco-sns-\d+/.test(m))return 'ise';if(/^cradlepoint-/.test(m))return 'netcloud';if(/^mikrotik-/.test(m))return 'routeros';
 if(/^(sn\d|nvidia-sn|spectrum)/.test(m))return 'cumulus';if(/^(q\d{4}|qm\d|quantum|gb\d+-nvswitch)/.test(m))return 'nvos';
 if(/^(ms\d|mr\d|mg\d|mv\d|mx(6[4-8]|75|8[45]|95|105|250|450)\b)/.test(m))return 'meraki';if(r.startsWith('nexus')||/^(n9k|nexus)/.test(m))return 'nxos';
 if(r.startsWith('qfx')||/^(ex|qfx|mx|srx|ptx)\d/.test(m))return 'junos';if(/7368|arista|^dcs-/.test(m))return 'eos';if(/^cx-?\d/.test(m)||r.startsWith('cx-'))return 'aoscx';
 if(/^(fortigate|fg-)/.test(m))return 'fortios';if(/^fs-\d/.test(m))return 'fortiswitch';if(/^(fap|fortiap)/.test(m))return 'fortiap';if(/^pa-\d/.test(m))return 'panos';if(/^fpr-?\d/.test(m))return 'ftd';
 if(/^(udm|ucg|udr|uxg|usg|usw|ux\d|ux7|unvr|uck|express|u6|u7|uap)/.test(m))return 'unifi';if(k==='ap')return /^(ap-?\d|aruba)/.test(m)?'arubaap':/^(cw|c9\d|aironet)/.test(m)?'ciscoap':'none';
 if(k==='switch'||k==='router'||k==='firewall')return /^(archer|deco|nokia|ciena-3803|polatis)/.test(m)?'none':'iosxe';return 'none';}

const IOSXE=[{v:'17.09.05',cn:'Cupertino',c:'Thu 30-Nov-23 03:43'},{v:'17.12.03',cn:'Dublin',c:'Mon 08-Apr-24 22:11'},{v:'17.12.04',cn:'Dublin',c:'Tue 18-Nov-26 09:31'}];
const iosxeVariant=(m:string)=>/^c9200/.test(m)?{pre:'cat9k_lite_iosxe',fs:'CAT9K_LITE_IOSXE',plat:'Catalyst L3 Switch Software (CAT9K_LITE_IOSXE)',base:480_000_000,rom:'17.12.1r'}
 :/^c8/.test(m)?{pre:'c8000be-universalk9',fs:'c8000be',plat:'c8000be Software (X86_64_LINUX_IOSD-UNIVERSALK9-M)',base:800_000_000,rom:'17.3(8a)'}
 :{pre:'cat9k_iosxe',fs:'CAT9K_IOSXE',plat:'Catalyst L3 Switch Software (CAT9K_IOSXE)',base:1_200_000_000,rom:/^c95|^c94/.test(m)?'17.12.1r[FC2]':'17.12.1r'};
const AOSCX_TRAIN=(m:string)=>{const n=Number(m.match(/^cx-?(\d{4})/)?.[1]??6300);return n===6100?'PL':n===6200?'ML':n===6300||n===6400?'FL':n===8320?'TL':n===8325?'GL':n===8100||n===8360?'LL':n===10000?'DL':'FL';};
const junosFile=(m:string,v:string)=>/^ex2300/.test(m)?`junos-arm-32-${v}.tgz`:/^ex4300/.test(m)?`jinstall-ex-4300-${v}-signed.tgz`:/^ex4/.test(m)?`junos-install-ex-arm-64-${v}.tgz`:/^qfx/.test(m)?`jinstall-host-qfx-5e-x86-64-${v}-secure-signed.tgz`:/^ptx/.test(m)?`junos-evo-install-ptx-fixed-x86-64-${v}-EVO.iso`:/^srx/.test(m)?`junos-srxsme-${v}.tgz`:/^mx/.test(m)?`junos-vmhost-install-mx-x86-64-${v}.tgz`:`junos-install-x86-64-${v}.tgz`;
const shortModel=(m:string)=>m.replace(/^(fortigate|fg)-/,'').replace(/^fs-/,'').toUpperCase();

/** every image published for this model, oldest first; the last-but-one or flagged entry is the factory default */
export function imagesFor(d:Device|{modelKey?:unknown;kind?:string}):FwImage[]{const m=mk(d as Device),f=fwFamily(d);const I=(o:Omit<FwImage,'family'|'sizeB'|'md5'>&{base:number}):FwImage=>({family:f,sizeB:size(o.file,o.base),md5:md5Of(o.file),...o});
 switch(f){
  case 'iosxe':{const v=iosxeVariant(m);return IOSXE.map(x=>I({version:x.v,file:`${v.pre}.${x.v}.SPA.bin`,base:v.base,codename:x.cn,featureSet:v.fs,platform:v.plat,compiled:x.c,rom:v.rom}));}
  case 'nxos':return [['10.2(6)','10.2.6.M','Fri 19-Jan-24'],['10.3(4a)','10.3.4a.M','Tue 21-Nov-23'],['10.4(3)','10.4.3.F','Thu 25-Apr-24']].map(([v,fn,c])=>I({version:v,file:`nxos64-cs.${fn}.bin`,base:2_100_000_000,compiled:c,rom:'05.47',train:fn.endsWith('.M')?'Maintenance Release':'Feature Release'}));
  case 'eos':{const all=[['4.30.6M','2024-03-14'],['4.31.2F','2023-12-21'],['4.32.2F','2024-08-01']];const min=/7060x6|7800r4|7804r4|7050dx4|7050cx4/.test(m)?2:0;return all.slice(min).map(([v,c])=>I({version:v,file:`EOS-${v}.swi`,base:1_100_000_000,compiled:c,rom:'Aboot-norcal9-9.0.3-4core'}));}
  case 'junos':{const vs=/^ex4300/.test(m)?['21.4R3-S7.6','21.4R3-S8.4']:['22.4R3-S2.11','23.4R2.13'];return vs.map(v=>I({version:/^ptx/.test(m)?`${v}-EVO`:v,file:junosFile(m,v),base:/^(mx|ptx)/.test(m)?3_200_000_000:/^ex23/.test(m)?400_000_000:1_000_000_000,compiled:v.startsWith('21')?'2024-05-14':v.startsWith('22')?'2024-01-10':'2024-04-12',rom:/^ex2300/.test(m)?'U-Boot 2016.01':'BIOS v18.6'}));}
  case 'aoscx':{const t=AOSCX_TRAIN(m);return [['10.12.1060','2024-05-02'],['10.13.1040','2024-11-18']].map(([v,c])=>I({version:`${t}.${v}`,file:`${t}_${v.replace(/\./g,'_')}.swi`,base:540_000_000,train:t,compiled:c,rom:`${t}.01.13.0003`}));}
  case 'fortios':return [['7.2.10','1706','240917'],['7.4.4','2662','240514']].map(([v,b,c])=>I({version:`v${v},build${b},${c} (GA.M)`,file:`FGT_${shortModel(m)}-v${v}.M-build${b}-FORTINET.out`,base:110_000_000,compiled:c,rom:'05000014'}));
  case 'fortiswitch':return [['7.2.8','0459','240402'],['7.4.3','0841','240617']].map(([v,b,c])=>I({version:`v${v},build${b},${c} (GA)`,file:`FSW_${shortModel(m).replace(/-/g,'_')}-v${v}-build${b}-FORTINET.out`,base:52_000_000,compiled:c,rom:'04000012'}));
  case 'fortiap':return [I({version:'v7.4.2,build0638,240201 (GA)',file:`FAP_${shortModel(m).replace(/^FAP-?/,'')}-v7.4.2-build0638-FORTINET.out`,base:40_000_000,compiled:'240201'})];
  case 'panos':return [['10.2.10-h3','2024-08-02'],['11.1.4-h1','2024-06-27']].map(([v,c])=>I({version:v,file:`PanOS_${m.replace(/^pa-(\d)\d*/,'$1')}000-${v}`,base:1_300_000_000,compiled:c}));
  case 'ftd':return [['7.2.8','25'],['7.4.2','172']].map(([v,b])=>I({version:`${v} (Build ${b})`,file:`Cisco_FTD_SSP-FP1K_Upgrade-${v}-${b}.sh.REL.tar`,base:1_400_000_000,compiled:v}));
  case 'cumulus':return [['5.11.1','2024-12-12'],['5.12.0','2025-03-04']].map(([v,c])=>I({version:v,file:`cumulus-linux-${v}-mlx-amd64.bin`,base:1_000_000_000,compiled:c}));
  case 'nvos':return [I({version:'25.02.2002',file:'nvos-amd64-25.02.2002.bin',base:1_500_000_000,compiled:'2025-02-20'})];
  case 'sonic':{const asic=m==='wedge400c'?'cisco-8000':'broadcom';return [['202311.12','2024-03-18'],['202405.10','2024-11-15']].map(([v,c])=>I({version:`SONiC.${v}`,file:`sonic-${asic}-${v}.bin`,base:920_000_000,compiled:c,rom:'ONIE 2023.08'}));}
  case 'iosxr':{const pkg=/^cisco-88/.test(m)?'8800-xr':/^asr9001/.test(m)?'asr9k-px':'asr9k-mini-x64';return [['7.7.2','2023-10-12'],['7.9.2','2024-09-20']].map(([v,c])=>I({version:v,file:`${pkg}-${v}.iso`,base:2_400_000_000,compiled:c,rom:'ROMMON 1.14'}));}
  case 'ciena':return [I({version:m==='ciena-waveserver-5'?'waveserver-2.4.02':m==='ciena-rls'?'RLS-02.06.01':'saos-10-09-01-0188',file:`${m}-ga.pkg`,base:780_000_000,compiled:'2024-10-08'})];
  case 'nodegrid':return [I({version:'5.10.6',file:'nodegrid-5.10.6.iso',base:640_000_000,compiled:'2024-10-19'})];
  case 'f5':return [I({version:'17.1.1.4',file:'BIGIP-17.1.1.4-0.0.9.iso',base:2_600_000_000,compiled:'2024-09-28'})];
  case 'ise':return [I({version:'3.3.0.430',file:'SNS-3615-ISE-3.3.0.430a.SPA.iso',base:11_800_000_000,compiled:'2024-08-14'})];
  case 'netcloud':return [I({version:'7.24.90',file:'ncos-e3000-7.24.90.bin',base:96_000_000,compiled:'2024-11-02'})];
  case 'routeros':return [I({version:'7.16.1',file:'routeros-7.16.1-arm64.npk',base:24_000_000,compiled:'2024-10-10'})];
  case 'ciscoap':return [I({version:'17.12.4.0',file:'ap1g7-k9w8-tar.17.12.4.0.tar',base:90_000_000,compiled:'2024-10-01',rom:'U-Boot 108'})];
  case 'arubaap':return [I({version:'10.6.0.3_91512',file:'ArubaInstant_Norma_10.6.0.3_91512',base:70_000_000,compiled:'2024-09-12'})];
  case 'unifi':{const ap=/^(u6|u7|uap)/.test(m),sw=/^(usw|express)/.test(m);const v=ap?'6.6.77':sw?'7.1.26':'4.1.13';return [I({version:v,file:`${ap?'BZ':sw?'US':'UOS'}.v${v}.bin`,base:ap?20_000_000:sw?30_000_000:1_000_000_000,compiled:'2024-11-04'})];}
  case 'opengear':return [I({version:'24.07.1',file:'operations_manager-24.07.1.raucb',base:180_000_000,compiled:'2024-08-20'}),I({version:'24.11.0',file:'operations_manager-24.11.0.raucb',base:185_000_000,compiled:'2024-12-03'})];
  case 'meraki':return [I({version:/^mx/.test(m)?'MX 18.211':'MS 16.9',file:'cloud-managed',base:1,compiled:'2024-10-01'})];
  default:return [];}
}
/** the image a factory-new box ships with */
export function defaultImage(d:Device):FwImage|undefined{const L=imagesFor(d);const f=fwFamily(d);
 const want=f==='iosxe'?'17.12.04':f==='nxos'?'10.3(4a)':f==='eos'?(L.some(x=>x.version==='4.32.2F')&&L.length===1?'4.32.2F':'4.31.2F'):undefined;return (want&&L.find(x=>x.version===want))||L[L.length-1];}
export const fwState=(d:Device):FwState=>((d.net as {firmware?:FwState}|undefined)?.firmware)??{};
/** find a catalogue image by file name (any model of the same family) */
export function imageByFile(d:Device,file:string):FwImage|undefined{const base=file.replace(/^.*[/:]/,'');return imagesFor(d).find(x=>x.file===base);}
/** the image the device is running now */
export function runningImage(d:Device):FwImage|undefined{const r=fwState(d).running;return (r&&imageByFile(d,r))||defaultImage(d);}
/** short IOS-XE style version: 17.12.04 → 17.12.4 */
export const shortVer=(v:string)=>v.replace(/\.0(\d)/g,'.$1');
/** default storage location name */
export const fsName=(d:Device)=>({nxos:'bootflash:',junos:'/var/tmp',eos:'flash:',aoscx:'primary'} as Record<string,string>)[fwFamily(d)]??'flash:';

/** files on flash (factory set + files the user copied in) */
export function flashFiles(d:Device):FwFile[]{const st=fwState(d);const run=runningImage(d);const f=fwFamily(d);const out:FwFile[]=[];
 if(run&&f!=='meraki'&&f!=='sonic'){if(f==='iosxe'&&(st.mode??'install')==='install'){const v=run.version;const pre=run.file.replace(/\.\d.*$/,'');out.push({name:'packages.conf',size:7_812},...['rpbase','rpboot','guestshell','srdriver','webui'].map((p,i)=>({name:`${pre}-${p}.${v}.SPA.pkg`,size:[452_412_416,59_412_888,8_401_920,409_604,28_211_200][i]})));}
  else out.push({name:run.file,size:run.sizeB,md5:run.md5});}
 for(const x of st.files??[])if(!out.some(o=>o.name===x.name))out.push(x);
 if(f==='iosxe')out.push({name:'nvram_config',size:2_097_152},{name:'vlan.dat',size:3_516});return out;}

/** add a file to flash (copy tftp: flash:) */
export function addFlashFile(net:Record<string,unknown>,f:FwFile):void{const st=((net.firmware??={}) as FwState);st.files=[...(st.files??[]).filter(x=>x.name!==f.name),f];}
export function deleteFlashFile(net:Record<string,unknown>,name:string):boolean{const st=((net.firmware??={}) as FwState);const n=(st.files??[]).length;st.files=(st.files??[]).filter(x=>x.name!==name);return (st.files.length)!==n;}

/** image files a lab server offers over TFTP/FTP (net.ftpFiles), any vendor */
export function serverFiles(srv:Device|undefined):FwFile[]{return ((srv?.net as {ftpFiles?:{name:string;size:number}[]}|undefined)?.ftpFiles??[]).map(x=>({name:x.name,size:x.size}));}
/** every published image of every family (for the server software depot and tests) */
export function vendorDepot():FwImage[]{const seen=new Map<string,FwImage>();
 const samples:[string,Device['kind']][]=[
  ['c9300-48p','switch'],['c9200l-24p-4x','switch'],['c8300-2n2s-4t2x','router'],['asr9001','router'],['asr9902','router'],['cisco-8808','router'],
  ['n9k-c93180yc-fx3','switch'],['dcs-7050cx3-32s','switch'],['dcs-7060x6-64pe','switch'],
  ['ex2300-48p','switch'],['ex4300-48p','switch'],['ex4400-48p','switch'],['qfx5120-48y','switch'],['mx204','router'],['ptx10008','router'],['srx1500','firewall'],
  ['cx-6100-24g','switch'],['cx-6300m','switch'],['cx-8325-jl625a','switch'],
  ['fortigate-100f','firewall'],['fs-148f-poe','switch'],['pa-3220','firewall'],['fpr-1140','firewall'],
  ['sn5600','switch'],['wedge400','switch'],['wedge400c','switch'],
  ['ciena-8112','switch'],['ciena-waveserver-5','router'],['ciena-rls','router'],
  ['opengear-cm8148','switch'],['zpe-nodegrid-t48r','server'],
  ['f5-r2800','firewall'],['cisco-sns-3615','server'],['cradlepoint-e3000','router'],['mikrotik-ccr2004-16g-2s','router'],
 ];
 for(const [m,k] of samples)for(const i of imagesFor({modelKey:m,kind:k}))seen.set(i.file,i);return [...seen.values()];}

/** Boot-time image selection: the boot variable's first existing file wins; else the running image stays. Returns the new state. */
export function bootSelect(d:Device):{state:FwState;image:FwImage|undefined;note?:string}{const st={...fwState(d)};const files=flashFiles(d);let note:string|undefined;
 if(st.install?.state==='activated'){st.running=st.install.file;st.mode='install';st.install={...st.install};}
 else for(const b of st.boot??[]){const name=b.replace(/^[a-z0-9]+:\/*/i,'');if(name==='packages.conf'){st.mode='install';break;}const img=imageByFile(d,name);if(img&&files.some(f=>f.name===img.file)){st.running=img.file;if(fwFamily(d)==='iosxe')st.mode='bundle';break;}note=`boot: cannot load "${b}" — trying next`;}
 st.lastReset='Reload Command';return {state:st,image:(st.running&&imageByFile(d,st.running))||defaultImage(d),note};}
/** compatibility of an image with the platform (wrong platform family / lite vs full / train) */
export function compatible(d:Device,file:string):{ok:boolean;why?:string}{const base=file.replace(/^.*[/:]/,'');if(imageByFile(d,base))return {ok:true};
 const other=vendorDepot().find(x=>x.file===base);if(other)return {ok:false,why:`image ${base} is built for ${other.family==='iosxe'&&/lite/.test(base)?'Catalyst 9200 (CAT9K_LITE_IOSXE)':other.family==='iosxe'&&/^c8000/.test(base)?'Catalyst 8000 Edge':other.family==='aoscx'?`the ${other.train} train`:'a different platform'}`};
 return {ok:false,why:`${base} is not a recognised software image for this platform`};}
/** hostname-free boot ROM/loader text for the running image */
export const romOf=(d:Device)=>runningImage(d)?.rom??'';
export function patchFw(b:Board,id:string,fn:(st:FwState)=>void):Board{return {...b,devices:b.devices.map(x=>{if(x.id!==id)return x;const net=structuredClone(x.net??{}) as Record<string,unknown>;const st=((net.firmware??={}) as FwState);fn(st);return {...x,net} as Device;})};}
/** uptime since the last boot (net.bootedAt), else a stable per-device figure */
export function uptimeText(d:Device):string{const bt=(d.net as {bootedAt?:number}|undefined)?.bootedAt;let days:number,h:number,m:number;
 if(bt){const mins=Math.max(0,Math.floor((Date.now()-bt)/60000));days=Math.floor(mins/1440);h=Math.floor(mins%1440/60);m=mins%60;if(!days&&!h)return `${m} minute${m===1?'':'s'}`;if(!days)return `${h} hour${h===1?'':'s'}, ${m} minute${m===1?'':'s'}`;}
 else{const hh=(s:string)=>h32(d.id+s);days=hh('up')%40+1;h=hh('uph')%24;m=hh('upm')%60;}
 return `${days} day${days===1?'':'s'}, ${h} hour${h===1?'':'s'}, ${m} minute${m===1?'':'s'}`;}

/* the engine's port detail (CDP/LLDP software version of a neighbor) reads the running image through this hook */
import {registerFirmware} from '../net/hooks.ts';
registerFirmware({runningImage});
