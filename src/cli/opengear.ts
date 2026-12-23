/* Opengear CM8148 console server (Operations Manager-style Linux shell): `ogcli get/update`, `pmshell` (connect to a
   serial port), the legacy `config -g/-s`, ifconfig/ping basics. A serial port connected with a console cable
   (board.serviceCables: Ser<N> ↔ a device's Con1/Con2) bridges to that device's console: lines typed after `pmshell`
   go to the device's CLI exactly as on its own console tab (AAA login, setup dialog …), until `~.` or Ctrl+] q.
   Port settings (baud, label) live in net.ogPorts; a baud rate different from the target console's garbles output. */
import type {Board,Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import type {CliSession,CliResult} from './ios.ts';
import {hostLabel,extOf,patchDevice,isIp,flavorOf} from './common.ts';
import {serviceCables,servicePorts} from '../service.ts';
import {runningImage} from './firmware.ts';
import {ports} from '../board.ts';
const linkOn=(b:Board,d:Device,p:string)=>b.cables.some(c=>(c.a.device===d.id&&c.a.port===p)||(c.b.device===d.id&&c.b.port===p));
const macOfOg=(d:Device,nm:string)=>{let h=0;for(const ch of d.id+nm)h=(h*31+ch.charCodeAt(0))>>>0;return ['00:13:c6',((h>>>16)&255).toString(16).padStart(2,'0'),((h>>>8)&255).toString(16).padStart(2,'0'),(h&255).toString(16).padStart(2,'0')].join(':');};

type OgPort={label?:string;baud?:number;mode?:string};
type OgSess=CliSession&{og?:{port:number;target:string;session:CliSession;menu?:boolean}};
type Run=(b:Board,id:string,s:CliSession,raw:string,rt?:NetRuntime)=>CliResult;
type Prompt=(d:Device,s:CliSession)=>string;
type Start=(d:Device)=>CliSession;
const ogPorts=(d:Device)=>((d.net as {ogPorts?:Record<string,OgPort>}|undefined)?.ogPorts)??{};
export const isOpengear=(d:Device)=>/^opengear/i.test(String(d.modelKey??d.reference??''));
export const isNodegrid=(d:Device)=>/^zpe-nodegrid/i.test(String(d.modelKey??d.reference??''));
/** console speed a device expects on its console port */
export function consoleBaud(d:Device):number{const f=flavorOf(d),m=String(d.modelKey??'');return f==='aruba'||f==='nvue'||f==='nvos'||f==='sonic'?115200:/^(udm|ucg|usw)/i.test(m)?115200:9600;}
/** what is cabled to serial port N: the device and its console port */
export function serialTarget(b:Board,d:Device,n:number):{dev:Device;port:string}|undefined{const p=`Ser${n}`;for(const c of serviceCables(b)){const [me,other]=c.a.device===d.id&&c.a.port===p?[c.a,c.b]:c.b.device===d.id&&c.b.port===p?[c.b,c.a]:[undefined,undefined];if(me&&other){const t=b.devices.find(x=>x.id===other.device);if(t)return {dev:t,port:other.port};}}return undefined;}
const serialCount=(d:Device)=>servicePorts(d).filter(p=>p.kind==='serial').length||48;
const garble=(t:string)=>t.replace(/[^\n]/g,ch=>ch===' '?' ':String.fromCharCode(0x2591+(ch.charCodeAt(0)%3)));

export function opengearPrompt(d:Device,s:OgSess,cliPrompt:Prompt):string{if(s.og&&!s.og.menu)return cliPrompt((s as {__target?:Device}).__target??d,s.og.session);if(s.og?.menu)return 'Connect to port >';return `root@${hostLabel(d).toLowerCase()}:~#`;}

export function runOpengear(b:Board,d:Device,session:CliSession,raw:string,rt:NetRuntime|undefined,run:Run,start:Start):CliResult{
 const s=session as OgSess;const line=raw.trim();const out=(o:string,board=b,next:Partial<OgSess>={}):CliResult=>({board,session:{...s,...next} as CliSession,output:o});let m:RegExpMatchArray|null;
 // ---- attached to a serial port
 if(s.og?.menu){if(!line||/^(q|quit|exit)$/i.test(line))return out('',b,{og:undefined});const mm=line.match(/^(?:port)?0*(\d+)$/i);if(!mm)return out(`pmshell: invalid port '${line}' — type a port number (1-${serialCount(d)}), or q to quit`,b,{og:{...s.og,menu:true}});return attach(Number(mm[1]));}
 if(s.og){if(/^(~\.|\^\]q|ctrl-\]|\x1dq?)$/i.test(line))return out(`\nDisconnected from port ${s.og.port}.`,b,{og:undefined});
  const t=b.devices.find(x=>x.id===s.og!.target);if(!t)return out('Connection closed (device removed).',b,{og:undefined});
  const r=run(b,t.id,s.og.session,raw,rt);const bad=(ogPorts(d)[s.og.port]?.baud??9600)!==consoleBaud(t);return {...r,output:bad?garble(r.output):r.output,session:{...s,og:{...s.og,session:r.session}} as CliSession};}
 function attach(n:number):CliResult{if(!Number.isInteger(n)||!(n>=1&&n<=serialCount(d)))return out(`pmshell: invalid port '${n}' — ports are 1-${serialCount(d)}`,b,{og:undefined});const t=serialTarget(b,d,n);const cfg=ogPorts(d)[n]??{};
  const head=`Connected to port ${n}${cfg.label?` (${cfg.label})`:''}: ${cfg.baud??9600} 8N1. Type ~. or Ctrl+] q to disconnect.`;
  if(!t)return out(`${head}\n(no device answers: nothing is cabled to Serial ${n} — connect a rolled console cable from the device's console port)`,b,{og:{port:n,target:'',session:{mode:'user',port:''},menu:false}} as never);
  const sess=start(t.dev);const bad=(cfg.baud??9600)!==consoleBaud(t.dev);const banner=t.port==='Con2'?'':'';void banner;
  return out(`${head}\n${bad?garble(`${hostLabel(t.dev)} console`)+`\n(characters are garbled: the port runs at ${cfg.baud??9600} baud but ${hostLabel(t.dev)}'s console expects ${consoleBaud(t.dev)} — ogcli update port "ports-${n}" baudrate=\\"${consoleBaud(t.dev)}\\")`:''}`,b,{og:{port:n,target:t.dev.id,session:sess}});}
 if(!line)return out('');
 if(line==='exit'||line==='logout')return out('logout');
 if(line==='pmshell'){const n=serialCount(d);const rows=Array.from({length:n},(_,i)=>{const t=serialTarget(b,d,i+1);const l=ogPorts(d)[i+1]?.label;return t||l?`  ${String(i+1).padStart(2)}: ${l??`Port-${i+1}`}${t?` → ${hostLabel(t.dev)}`:''}`:'';}).filter(Boolean);return out(['Ports:',...(rows.length?rows:['  (no serial port is cabled yet — connect a rolled console cable (console-rollover) from a device\'s console port to one of this server\'s Serial ports in the Builder, then open it here)']),''].join('\n'),b,{og:{port:0,target:'',session:{mode:'user',port:''},menu:true}});}
 if(line==='pmshell -l'||line==='pmshell --list'){const n=serialCount(d);const rows=Array.from({length:n},(_,i)=>{const p=i+1,t=serialTarget(b,d,p),l=ogPorts(d)[p]?.label;if(i>=8&&!t&&!l)return '';return `Port ${String(p).padStart(2)}  ${(l??`Port-${p}`).padEnd(16)}  ${String(ogPorts(d)[p]?.baud??9600).padEnd(7)}bps  ${t?hostLabel(t.dev):'unconnected'}`;}).filter(Boolean);return out(rows.join('\n'));}
 if((m=line.match(/^pmshell\s+(?:-l\s+)?(?:port)?0*(\d+)$/i)))return attach(Number(m[1]));
 if(line==='ogcli get users'){const us=extOf(d).users??[];return out(['users[0].username="root"','users[0].groups=["admin"]',...(us.flatMap((u,i)=>[`users[${i+1}].username="${u.name}"`,`users[${i+1}].groups=["${(u.privilege??15)>=15?'admin':'users_pmshell'}"]`]))].join('\n'));}
 if(line==='ogcli get services/ntp'){const svs=extOf(d).services?.ntp?.servers??['pool.ntp.org'];return out(['enabled=true',...svs.map((x,i)=>`servers[${i}].address="${x}"`)].join('\n'));}
 if(line==='ogcli get services/snmp'){const cs=extOf(d).services?.snmp?.communities??[{name:'public',mode:'ro'}];return out(['enabled=true','protocol="udp"',`ro_community="${cs[0]?.name??'public'}"`].join('\n'));}
 if(line==='ogcli get system/time')return out(`current_time="${new Date().toISOString()}"\ntimezone="UTC"`);
 if(line==='ogcli get system/CellModem'||line==='ogcli get system/cellmodem')return out('enabled=true\nstate="standby"\nsim_status="READY"\nnetwork="5G/LTE OOB Failover"\nrsrp="-81 dBm"');
 if(line==='ogcli get lldp'){const cbs=b.cables.filter(c=>c.a.device===d.id||c.b.device===d.id);return out(cbs.length?cbs.map((c,i)=>{const pe=c.a.device===d.id?c.b:c.a,pd=b.devices.find(x=>x.id===pe.device);return `neighbors[${i}].sysname="${pd?hostLabel(pd):pe.device}"\nneighbors[${i}].port="${pe.port}"`;}).join('\n'):'neighbors=[]');}
 if(line==='uptime')return out(` ${new Date().toTimeString().slice(0,8)} up 21 days, 4:18, 1 user, load average: 0.08, 0.06, 0.05`);
 if(line==='uname'||line==='uname -a')return out(line==='uname'?'Linux':`Linux ${hostLabel(d).toLowerCase()} 6.1.55-og #1 SMP aarch64 Opengear Operations Manager GNU/Linux`);
 if(line==='ip route'||line==='ip r'){const h=extOf(d).host;return out([h?.gateway?`default via ${h.gateway} dev net1`:'',h?.ip&&h?.mask?`${h.ip.split('.').slice(0,3).join('.')}.0/24 dev net1 proto kernel scope link src ${h.ip}`:'192.168.0.0/24 dev net1 proto kernel scope link'].filter(Boolean).join('\n'));}
 if(line==='arp -a'){const a=rt?.arp(b,d.id)??[];return out(a.map(x=>`? (${x.ip}) at ${x.mac} [ether] on net1`).join('\n')||'(ARP cache empty)');}
 if(line==='df -h')return out('Filesystem      Size  Used Avail Use% Mounted on\n/dev/mmcblk0p2   14G  1.8G   12G  14% /');
 if(line==='free -m'||line==='free -h')return out('              total        used        free\nMem:           4096         612        3484');
 if(line==='ogcli get ports'||line==='ogcli get ports --format table'){const n=serialCount(d);return out(Array.from({length:n},(_,i)=>{const c=ogPorts(d)[i+1]??{};const t=serialTarget(b,d,i+1);return [`ports[${i}].id="ports-${i+1}"`,`ports[${i}].label="${c.label??`Port-${i+1}`}"`,`ports[${i}].mode="${c.mode??'consoleServer'}"`,`ports[${i}].hardware_settings.uart.baudrate="${c.baud??9600}"`,`ports[${i}].hardware_settings.uart.pinout="X2"`,...(t?[`ports[${i}].connected_device="${hostLabel(t.dev)} (${t.port==='Con2'?'USB console':'RJ-45 console'})"`]:[])].join('\n');}).filter((_,i)=>i<8||serialTarget(b,d,i+1)||ogPorts(d)[i+1]).join('\n'));}
 if((m=line.match(/^ogcli get port\s+"?ports-(\d+)"?$/))){const n=+m[1];const c=ogPorts(d)[n]??{};const t=serialTarget(b,d,n);return out([`id="ports-${n}"`,`label="${c.label??`Port-${n}`}"`,`mode="${c.mode??'consoleServer'}"`,`hardware_settings.uart.baudrate="${c.baud??9600}"`,'hardware_settings.uart.databits="8"','hardware_settings.uart.parity="none"','hardware_settings.uart.stopbits="1"',...(t?[`connected_device="${hostLabel(t.dev)}"`]:[])].join('\n'));}
 if((m=line.match(/^ogcli update port\s+"?ports-(\d+)"?\s+(.+)$/))){const n=+m[1];if(!(n>=1&&n<=serialCount(d)))return out(`Error: ports-${n} not found`);const kv=[...m[2].matchAll(/(\w[\w.]*)=\\?"?([^"\\\s]+)\\?"?/g)];if(!kv.length)return out('Error: expected field=value pairs');
  const c:OgPort={...(ogPorts(d)[n]??{})};for(const [,k,v] of kv){if(/baudrate$/.test(k)){const bd=+v;if(![1200,2400,4800,9600,19200,38400,57600,115200,230400].includes(bd))return out(`Error: invalid baudrate ${v}`);c.baud=bd;}else if(k==='label')c.label=v;else if(k==='mode'){if(!['consoleServer','localConsole','disabled'].includes(v))return out(`Error: invalid mode ${v}`);c.mode=v;}else return out(`Error: unknown field ${k}`);}
  const net={...extOf(d),ogPorts:{...ogPorts(d),[n]:c}};return out(m[2].split(/\s+/).map(x=>x.replace(/\\"/g,'"')).join('\n'),patchDevice(b,d.id,{net:net as never}));}
 if(line==='ogcli get system/version')return out([`firmware_version="${runningImage(d)?.version??'24.11.0'}"`,`rest_api_version="v2"`,`model="CM8148-10G"`].join('\n'));
 if(line==='ogcli get system/hostname')return out(`hostname="${hostLabel(d)}"`);
 if((m=line.match(/^ogcli update system\/hostname hostname=\\?"?([A-Za-z0-9-]{1,63})\\?"?$/)))return out(`hostname="${m[1]}"`,patchDevice(b,d.id,{name:m[1]}));
 if((m=line.match(/^config -g config\.system\.name$/)))return out(`config.system.name ${hostLabel(d)}`);
 if((m=line.match(/^config -s config\.system\.name=(\S+)$/)))return out('',patchDevice(b,d.id,{name:m[1]}));
 if(line==='ogcli get physifs'||line==='ifconfig'||line==='ip addr'||line==='ip -br addr'){const h=extOf(d).host;const nets=ports(d).filter(p=>p!=='Mgmt0').map((p,i)=>({p,name:`net${i+1}`,sfp:p.startsWith('Fo')}));const ipOn=(i:number)=>i===0&&h?.ip?{ip:h.ip,mask:h.mask}:undefined;
  if(line.startsWith('ogcli'))return out(nets.flatMap((x,i)=>[`physifs[${i}].id="system_net_physifs-${i+1}"`,`physifs[${i}].device="${x.name}"`,`physifs[${i}].description="${x.sfp?'SFP+ 10G uplink':'GbE'}"`,`physifs[${i}].enabled=true`,`physifs[${i}].media="${x.sfp?'sfp':'auto'}"`,...(ipOn(i)?[`physifs[${i}].ipv4_mode="static"`,`physifs[${i}].ipv4_static_settings.address="${ipOn(i)!.ip}"`,`physifs[${i}].ipv4_static_settings.netmask="${ipOn(i)!.mask}"`]:[`physifs[${i}].ipv4_mode="${i===0?'dhcp':'disabled'}"`])]).join('\n'));
  if(line==='ip -br addr')return out(['lo               UNKNOWN        127.0.0.1/8',...nets.map((x,i)=>`${x.name.padEnd(16)} ${(linkOn(b,d,x.p)?'UP':'DOWN').padEnd(14)} ${ipOn(i)?`${ipOn(i)!.ip}/${String(ipOn(i)!.mask).split('.').reduce((a,v)=>a+Number(v).toString(2).replace(/0/g,'').length,0)}`:''}`)].join('\n'));
  return out(nets.map((x,i)=>[`${x.name}: flags=${linkOn(b,d,x.p)?'4163<UP,BROADCAST,RUNNING,MULTICAST>':'4099<UP,BROADCAST,MULTICAST>'}  mtu 1500`,...(ipOn(i)?[`        inet ${ipOn(i)!.ip}  netmask ${ipOn(i)!.mask}`]:[]),`        ether ${macOfOg(d,x.name)}  txqueuelen 1000  (Ethernet${x.sfp?', SFP':''})`,''].join('\n')).join('\n'));}
 if((m=line.match(/^ping (?:-c \d+ )?(\S+)$/))){if(!rt)return out('ping: network engine not loaded');if(!isIp(m[1]))return out(`ping: ${m[1]}: Name or service not known`);const r=rt.ping(b,d.id,m[1],{count:4});return out(r.output.join('\n'),b,{});}
 if(line==='ogcli help'||line==='help'||line==='?')return out(['Opengear shell — commands:','  ogcli get ports | get port "ports-N" | update port "ports-N" baudrate=\\"115200\\" label=\\"core-sw1\\"','  pmshell [-l portNN]        connect to a serial port (~. or Ctrl+] q to leave)','  ogcli get system/version | system/hostname | physifs','  ogcli update system/hostname hostname=\\"NAME\\"','  config -g / -s (legacy)    ifconfig    ping HOST    exit'].join('\n'));
 return out(`-sh: ${line.split(/\s+/)[0]}: not found`);}

/* ---------------- ZPE Systems Nodegrid Manager OS (NSC-T48R-STND-DAC-SFP) ---------------- */
type NgSess=OgSess&{ngCwd?:string;ngStage?:Record<number,OgPort>};

export function nodegridPrompt(d:Device,s:NgSess,cliPrompt:Prompt):string{
 if(s.og&&!s.og.menu)return s.og.target?cliPrompt((s as {__target?:Device}).__target??d,s.og.session):'';
 const cwd=(s.ngCwd??'/').replace(/\/+$/,'')||'/';
 const leaf=cwd==='/'?'/':cwd.split('/').pop()!;
 return `[admin@${hostLabel(d).toLowerCase()} ${leaf}]#`;
}

export function runNodegrid(b:Board,d:Device,session:CliSession,raw:string,rt:NetRuntime|undefined,run:Run,start:Start):CliResult{
 const s=session as NgSess;const line=raw.trim().replace(/\s+/g,' ');
 const out=(o:string,board=b,next:Partial<NgSess>={}):CliResult=>({board,session:{...s,...next} as CliSession,output:o});
 let m:RegExpMatchArray|null;
 if(s.og){
  if(/^(~\.|\^\]q|ctrl-\]|\x1dq?)$/i.test(line))return out(`\nConnection to ttyS${s.og.port} closed.`,b,{og:undefined});
  if(!s.og.target)return out(`(no carrier on ttyS${s.og.port} — press ~. to disconnect)`);
  const t=b.devices.find(x=>x.id===s.og!.target);if(!t)return out('Connection closed (device removed).',b,{og:undefined});
  const r=run(b,t.id,s.og.session,raw,rt);const bad=(ogPorts(d)[s.og.port]?.baud??9600)!==consoleBaud(t);
  return {...r,output:bad?garble(r.output):r.output,session:{...s,og:{...s.og,session:r.session}} as CliSession};
 }
 if(!line)return out('');
 const attachTty=(n:number):CliResult=>{
  if(!Number.isInteger(n)||!(n>=1&&n<=serialCount(d)))return out(`Error: Invalid device 'ttyS${n}' (serial ports are ttyS1..ttyS${serialCount(d)}).`);
  const t=serialTarget(b,d,n),cfg=ogPorts(d)[n]??{};
  const head=`Connecting to ttyS${n}${cfg.label?` (${cfg.label})`:''} at ${cfg.baud??9600} bps ... Escape sequence is ~.`;
  if(!t)return out(`${head}\n(no carrier on ttyS${n} — connect a console cable to Ser${n} in Builder)`,b,{og:{port:n,target:'',session:{mode:'user',port:''}}});
  const sess=start(t.dev),bad=(cfg.baud??9600)!==consoleBaud(t.dev);
  return out(`${head}${bad?'\n'+garble(`${hostLabel(t.dev)} console`)+`\n(garbled output: ttyS${n} is ${cfg.baud??9600} bps, ${hostLabel(t.dev)} expects ${consoleBaud(t.dev)} — run \`set /settings/devices/ttyS${n}/ baud_rate=${consoleBaud(t.dev)}\` then \`commit\`)`:''}`,b,{og:{port:n,target:t.dev.id,session:sess}});
 };
 if((m=line.match(/^connect (?:\/access\/)?(?:ttyS)?(\d+)$/i)))return attachTty(+m[1]);
 if((m=line.match(/^connect (\S+)$/i))){
  const lbl=m[1].toLowerCase();
  const idx=Array.from({length:serialCount(d)},(_,i)=>i+1).find(n=>(ogPorts(d)[n]?.label??'').toLowerCase()===lbl||(serialTarget(b,d,n)&&hostLabel(serialTarget(b,d,n)!.dev).toLowerCase()===lbl));
  if(idx)return attachTty(idx);
  return out(`Error: Managed device '${m[1]}' not found (use 'show /settings/devices/' or 'connect ttyS1').`);
 }
 if(/^show \/system\/about\/?$/i.test(line)||(line==='show'&&s.ngCwd==='/system/about')){
  return out([
   `system: ${hostLabel(d)}`,
   `model: NSC-T48R-STND-DAC-SFP`,
   `vendor: ZPE Systems, Inc.`,
   `software: Nodegrid Manager OS v${runningImage(d)?.version??'5.10.6'}`,
   `cpu: Intel Atom C3000 (x86_64)`,
   `serial_number: ZPE${serialOfStub(d)}`,
  ].join('\n'));
 }
 if(/^show \/system\/date_and_time\/?$/i.test(line))return out(`date_and_time: ${new Date().toISOString()}\ntimezone: UTC\nntp_sync: synchronized`);
 if(/^show \/system\/resources\/?$/i.test(line))return out('cpu_usage: 3.2%\nmemory_total: 8192 MB\nmemory_used: 1140 MB (13.9%)\ndisk_usage: 18% (/dev/nvme0n1p2)\nuptime: 21 days, 04:18:12');
 if(/^show \/system\/network\/?$/i.test(line))return out(`hostname: ${hostLabel(d)}\nprimary_interface: ETH0 (${extOf(d).host?.ip??'dhcp'})\ndefault_gateway: ${extOf(d).host?.gateway??'0.0.0.0'}`);
 if(/^show \/settings\/users\/?$/i.test(line)){const us=extOf(d).users??[];return out(['username        profile         status','--------------  --------------  -------','admin           admin           enabled',...us.map(u=>`${u.name.padEnd(14)}  ${((u.privilege??15)>=15?'admin':'user').padEnd(14)}  enabled`)].join('\n'));}
 if(/^show \/settings\/ntp\/?$/i.test(line)){const svs=extOf(d).services?.ntp?.servers??['pool.ntp.org'];return out(['server                  protocol  state','----------------------  --------  -------',...svs.map(x=>`${x.padEnd(22)}  ipv4      active`)].join('\n'));}
 if(/^show \/settings\/snmp\/?$/i.test(line)){const cs=extOf(d).services?.snmp?.communities??[{name:'public',mode:'ro'}];return out(`snmp_agent: enabled\nv2c_community: ${cs[0]?.name??'public'}\nsyslocation: OOB-Rack`);}
 if(/^show \/settings\/auditing\/?$/i.test(line))return out(`${new Date().toISOString()}  admin  CLI  session_active  tty=console`);
 if(/^show \/settings\/devices\/?$/i.test(line)||/^show \/access\/?$/i.test(line)||(line==='show'&&s.ngCwd==='/settings/devices')){
  const n=serialCount(d);
  const rows=Array.from({length:n},(_,i)=>{
   const p=i+1,c={...(ogPorts(d)[p]??{}),...(s.ngStage?.[p]??{})},t=serialTarget(b,d,p);
   if(i>=8&&!t&&!ogPorts(d)[p]&&!s.ngStage?.[p])return '';
   return `${`ttyS${p}`.padEnd(10)}${(c.label??`ttyS${p}`).padEnd(16)}${String(c.baud??9600).padEnd(10)}enabled   ${t?`${hostLabel(t.dev)} (${t.port})`:'disconnected'}`;
  }).filter(Boolean);
  return out(['name      label           baud      status    connected_console','--------  --------------  --------  --------  -------------------------',...rows].join('\n'));
 }
 if((m=line.match(/^show \/settings\/devices\/ttyS(\d+)\/?$/i))){
  const p=+m[1],c={...(ogPorts(d)[p]??{}),...(s.ngStage?.[p]??{})},t=serialTarget(b,d,p);
  return out([`name = ttyS${p}`,`label = ${c.label??`ttyS${p}`}`,`baud_rate = ${c.baud??9600}`,'data_bits = 8','parity = none','stop_bits = 1',`mode = ${c.mode??'console_server'}`,...(t?[`connected_to = ${hostLabel(t.dev)}`]:[])].join('\n'));
 }
 if(/^show \/settings\/network_connections\/?$/i.test(line)||(line==='show'&&s.ngCwd==='/settings/network_connections')){
  const h=extOf(d).host,up=(slot:string)=>b.cables.some(c=>(c.a.device===d.id&&c.a.port===slot)||(c.b.device===d.id&&c.b.port===slot))?'up':'down';
  return out(['name   type      ipv4_mode  ipv4_address     state','-----  --------  ---------  ---------------  -----',`ETH0   ethernet  ${(h?.ip?'static':'dhcp').padEnd(9)}  ${(h?.ip??'0.0.0.0').padEnd(15)}  ${up('Cu1')}`,`ETH1   ethernet  disabled   0.0.0.0          ${up('Cu2')}`,`SFP0   sfp       disabled   0.0.0.0          ${up('Fo1')}`,`SFP1   sfp       disabled   0.0.0.0          ${up('Fo2')}`].join('\n'));
 }
 if((m=line.match(/^set \/settings\/devices\/ttyS(\d+)\/? (.+)$/i))){
  const p=+m[1];if(!(p>=1&&n_check(d,p)))return out(`Error: ttyS${p} out of range`);
  const autoCommit=/(?:\s*(?:&&|;)\s*commit)\s*$/i.test(m[2]),argStr=m[2].replace(/(?:\s*(?:&&|;)\s*commit)\s*$/i,'').trim();
  const cur:OgPort={...(ogPorts(d)[p]??{}),...(s.ngStage?.[p]??{})};
  for(const [,k,v] of argStr.matchAll(/(\w+)=("[^"]*"|\S+)/g)){
   const val=v.replace(/^"|"$/g,'');
   if(k==='baud_rate'||k==='baudrate'){const bd=+val;if(![1200,2400,4800,9600,19200,38400,57600,115200,230400].includes(bd))return out(`Error: invalid baud_rate ${val}`);cur.baud=bd;}
   else if(k==='label'||k==='name')cur.label=val;
   else if(k==='mode')cur.mode=val;
   else return out(`Error: unknown parameter '${k}'`);
  }
  const staged={...(s.ngStage??{}),[p]:cur};
  if(autoCommit){const net={...extOf(d),ogPorts:{...ogPorts(d),...staged}};return out('',patchDevice(b,d.id,{net:net as never}),{ngStage:undefined});}
  return out('',b,{ngStage:staged});
 }
 if((m=line.match(/^set \/settings\/system_preferences\/? hostname=(\S+)(?:\s*(?:&&|;)\s*commit)?$/i)))return out('',patchDevice(b,d.id,{name:m[1].replace(/^"|"$/g,'')}));
 if(line==='commit'){
  if(!s.ngStage||!Object.keys(s.ngStage).length)return out('');
  const net={...extOf(d),ogPorts:{...ogPorts(d),...s.ngStage}};
  return out('',patchDevice(b,d.id,{net:net as never}),{ngStage:undefined});
 }
 if(line==='revert')return out('',b,{ngStage:undefined});
 if((m=line.match(/^cd (\S+)$/))){
  const rawDst=m[1]==='..'?((s.ngCwd??'/').replace(/\/[^/]+\/?$/,'')||'/'):m[1].startsWith('/')?m[1]:`${(s.ngCwd??'/').replace(/\/$/,'')}/${m[1]}`;
  return out('',b,{ngCwd:rawDst.replace(/\/+$/,'')||'/'});
 }
 if(line==='pwd')return out(s.ngCwd??'/');
 if(line==='ls')return out((s.ngCwd??'/')==='/'?'access/  settings/  system/':'about/  devices/  network_connections/  system_preferences/');
 if((m=line.match(/^ping (?:-c \d+ )?(\S+)$/))){if(!rt)return out('ping: network engine not loaded');if(!isIp(m[1]))return out(`ping: ${m[1]}: Name or service not known`);return out(rt.ping(b,d.id,m[1],{count:4}).output.join('\n'));}
 if(line==='help'||line==='?')return out(['ZPE Nodegrid OS CLI — commands:','  show /system/about/                  model, Nodegrid OS version, serial','  show /settings/devices/              serial ports ttyS1..ttyS48 and connected consoles','  show /settings/network_connections/  OOB Ethernet and SFP uplinks','  set /settings/devices/ttyS1/ baud_rate=115200 label=sw1  (then `commit`)','  connect ttyS1                        open live serial session (~. to disconnect)'].join('\n'));
 if(line==='exit'||line==='logout')return out('logout');
 return out(`Error: Invalid command '${line}'. Type 'help' for Nodegrid CLI commands.`);
}
const n_check=(d:Device,p:number)=>p<=serialCount(d);
const serialOfStub=(d:Device)=>{let h=0;for(const ch of d.id)h=(h*33+ch.charCodeAt(0))>>>0;return String(10000000+(h%89999999));};
