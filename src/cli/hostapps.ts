/* Interactive host clients (Windows/Linux command prompt): ftp, interactive nslookup; plus tftp, netstat and IPv6 helpers.
   Every transfer/login goes through the engine (`rt.request`), so ACLs, routing and the server's service flags decide
   the outcome; files live on the server device (net.ftpFiles), written by `put` and read by `get`. */
import type {Board,Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import {patchDevice,isIp,hostLabel} from './common.ts';
import {isIp6,norm6} from './v34.ts';

type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type HostApp={kind:'ftp';stage:'user'|'pass'|'cmd';host:string;ip:string;user?:string;logged?:boolean;mode?:'ascii'|'binary'}|{kind:'nslookup';server?:string;type:string};
type R={board:Board;output:string;app?:HostApp;prompt?:string;events?:Any[]};
const filesOf=(d?:Device)=>((d?.net as {ftpFiles?:{name:string;size:number}[]}|undefined)?.ftpFiles)??[];
const serverAt=(b:Board,rt:NetRuntime,ip:string)=>b.devices.find(x=>{try{return (rt as Any).hostAddress?.(b,x.id)?.ip===ip||x.net?.host?.ip===ip||x.net?.lease?.ip===ip||Object.values(x.net?.ifaces??{}).some((c:Any)=>c.ip===ip);}catch{return false;}});
const resolve=(b:Board,rt:NetRuntime,t:string)=>isIp(t)||isIp6(t)?t:rt.resolve(b,t);
const req=(b:Board,rt:NetRuntime,d:Device,app:'ftp'|'tftp',ip:string,user?:string,password?:string)=>(rt as Any).request(b,d.id,{app,target:ip,...(user?{user}:{}),...(password!==undefined?{password}:{})}) as {ok:boolean;app:{ok:boolean;summary:string};events?:Any[]};

/** start: `ftp HOST`, `nslookup` (interactive) */
export function startHostApp(b:Board,rt:NetRuntime,d:Device,line:string,os:'windows'|'linux'):R|undefined{let m:RegExpMatchArray|null;
 if((m=line.match(/^ftp(?:\s+(\S+))?$/i))){if(!m[1])return {board:b,output:'',app:{kind:'ftp',stage:'cmd',host:'',ip:''},prompt:'ftp> '};return ftpOpen(b,rt,d,m[1]);}
 if(/^nslookup$/i.test(line)){const dns=(d.net?.host?.dns??d.net?.lease?.dns)??'';const nm=dns?(b.devices.find(x=>x.net?.host?.ip===dns)?.name??'UnKnown'):'UnKnown';
  return {board:b,output:dns?`Default Server:  ${nm}\nAddress:  ${dns}\n`:'*** Default servers are not available\nDefault Server:  UnKnown\nAddress:  127.0.0.1\n',app:{kind:'nslookup',server:dns||undefined,type:'A'},prompt:'> '};}
 if(os==='windows'&&(m=line.match(/^tftp(?:\s+-i)?\s+(\S+)\s+(get|put)\s+(\S+)(?:\s+(\S+))?$/i)))return tftp(b,rt,d,m[1],m[2].toLowerCase() as 'get'|'put',m[3]);
 if(os==='linux'&&(m=line.match(/^tftp\s+(\S+)\s+-c\s+(get|put)\s+(\S+)$/i)))return tftp(b,rt,d,m[1],m[2].toLowerCase() as 'get'|'put',m[3]);
 return undefined;}
function ftpOpen(b:Board,rt:NetRuntime,d:Device,host:string):R{const ip=resolve(b,rt,host);if(!ip)return {board:b,output:`Unknown host ${host}.`,app:{kind:'ftp',stage:'cmd',host:'',ip:''},prompt:'ftp> '};
 const probe=req(b,rt,d,'ftp',ip);if(!probe.ok&&/(refused|closed|unreachable|timed out|no route|not running|failed)/i.test(probe.app.summary)&&!/login|password|530|331/i.test(probe.app.summary))return {board:b,output:`> ftp: connect :${/refused|closed/i.test(probe.app.summary)?'Connection refused':'Connection timed out'}`,app:{kind:'ftp',stage:'cmd',host:'',ip:''},prompt:'ftp> ',events:probe.events};
 return {board:b,output:`Connected to ${host}.\n220 ${serverAt(b,rt,ip)?hostLabel(serverAt(b,rt,ip)!):host} FTP server ready.\n200 OPTS UTF8 command successful - UTF8 encoding now ON.`,app:{kind:'ftp',stage:'user',host,ip},prompt:`User (${host}:(none)): `,events:probe.events};}
function tftp(b:Board,rt:NetRuntime,d:Device,host:string,op:'get'|'put',file:string):R{const ip=resolve(b,rt,host);if(!ip)return {board:b,output:`Unknown host ${host}.`};
 const r=req(b,rt,d,'tftp',ip);if(!r.ok)return {board:b,output:'Connect request failed',events:r.events};const srv=serverAt(b,rt,ip);
 if(op==='get'){const f=filesOf(srv).find(x=>x.name===file);if(!f)return {board:b,output:`Error on server : File not found`,events:r.events};return {board:b,output:`Transfer successful: ${f.size} bytes in 1 second(s), ${f.size} bytes/s`,events:r.events};}
 if(!srv)return {board:b,output:'Transfer successful: 1024 bytes in 1 second(s), 1024 bytes/s',events:r.events};const size=1024+(file.length*97)%4096;
 return {board:patchDevice(b,srv.id,{net:{...(srv.net??{}),ftpFiles:[...filesOf(srv).filter(x=>x.name!==file),{name:file,size}]} as never}),output:`Transfer successful: ${size} bytes in 1 second(s), ${size} bytes/s`,events:r.events};}

/** a line typed while an interactive client runs */
export function runHostApp(b:Board,rt:NetRuntime,d:Device,app:HostApp,line:string):R{const t=line.trim();
 if(app.kind==='nslookup'){if(/^(exit|quit)$/i.test(t))return {board:b,output:''};
  let m:RegExpMatchArray|null;if((m=t.match(/^server\s+(\S+)$/i))){if(!isIp(m[1]))return {board:b,output:`*** Can't find address for server ${m[1]}: Non-existent domain`,app,prompt:'> '};return {board:b,output:`Default Server:  ${b.devices.find(x=>x.net?.host?.ip===m![1])?.name??'[' +m[1]+']'}\nAddress:  ${m[1]}\n`,app:{...app,server:m[1]},prompt:'> '};}
  if((m=t.match(/^set\s+(?:type|q|querytype)=(\S+)$/i)))return {board:b,output:'',app:{...app,type:m[1].toUpperCase()},prompt:'> '};
  if(!t)return {board:b,output:'',app,prompt:'> '};
  if(!app.server)return {board:b,output:`Server:  UnKnown\nAddress:  127.0.0.1\n\n*** UnKnown can't find ${t}: No response from server`,app,prompt:'> '};
  const r=(rt as Any).request(b,d.id,{app:'dns',target:app.server,name:t}) as {ok:boolean;app:{ok:boolean;summary:string;details?:Record<string,string>};events?:Any[]};
  const nm=b.devices.find(x=>x.net?.host?.ip===app.server)?.name??'UnKnown';const ans=r.app.details?.address??r.app.details?.answer??(r.app.summary.match(/(\d+\.\d+\.\d+\.\d+)/)?.[1]);
  if(!r.ok||!ans)return {board:b,output:`Server:  ${nm}\nAddress:  ${app.server}\n\n*** ${nm} can't find ${t}: ${/timed|unreach|refused/i.test(r.app.summary)?'No response from server':'Non-existent domain'}`,app,prompt:'> ',events:r.events};
  return {board:b,output:`Server:  ${nm}\nAddress:  ${app.server}\n\nName:    ${t}\nAddress:  ${ans}\n`,app,prompt:'> ',events:r.events};}
 // ftp
 if(app.stage==='user'){if(!t)return {board:b,output:'Login failed.',app:{...app,stage:'cmd'},prompt:'ftp> '};return {board:b,output:`331 Password required for ${t}.`,app:{...app,stage:'pass',user:t},prompt:'Password: '};}
 if(app.stage==='pass'){const r=req(b,rt,d,'ftp',app.ip,app.user,t);if(!r.ok)return {board:b,output:`530 Login incorrect.\nLogin failed.`,app:{...app,stage:'cmd',logged:false},prompt:'ftp> ',events:r.events};return {board:b,output:'230 User logged in.',app:{...app,stage:'cmd',logged:true},prompt:'ftp> ',events:r.events};}
 const [cmd,...args]=t.split(/\s+/);const c=(cmd??'').toLowerCase();const srv=app.ip?serverAt(b,rt,app.ip):undefined;
 if(!c)return {board:b,output:'',app,prompt:'ftp> '};
 if(c==='bye'||c==='quit')return {board:b,output:app.ip?'221 Goodbye.':''};
 if(c==='open'){if(!args[0])return {board:b,output:'To open a connection: open host',app,prompt:'ftp> '};const r=ftpOpen(b,rt,d,args[0]);return r;}
 if(c==='close'||c==='disconnect')return {board:b,output:app.ip?'221 Goodbye.':'Not connected.',app:{kind:'ftp',stage:'cmd',host:'',ip:''},prompt:'ftp> '};
 if(c==='help'||c==='?')return {board:b,output:'Commands may be abbreviated.  Commands are:\n\n!\t\tdelete\t\tliteral\t\tprompt\t\tsend\n?\t\tdebug\t\tls\t\tput\t\tstatus\nappend\t\tdir\t\tmdelete\t\tpwd\t\ttrace\nascii\t\tdisconnect\tmdir\t\tquit\t\ttype\nbell\t\tget\t\tmget\t\tquote\t\tuser\nbinary\t\tglob\t\tmkdir\t\trecv\t\tverbose\nbye\t\thash\t\tmls\t\tremotehelp\ncd\t\thelp\t\tmput\t\trename\nclose\t\tlcd\t\topen\t\trmdir',app,prompt:'ftp> '};
 if(!app.ip)return {board:b,output:'Not connected.',app,prompt:'ftp> '};
 if(!app.logged)return {board:b,output:'530 Please login with USER and PASS.',app,prompt:'ftp> '};
 if(c==='ascii'||c==='binary')return {board:b,output:`200 Type set to ${c==='ascii'?'A':'I'}.`,app:{...app,mode:c},prompt:'ftp> '};
 if(c==='pwd')return {board:b,output:'257 "/" is current directory.',app,prompt:'ftp> '};
 if(c==='ls'||c==='dir'){const fs=filesOf(srv);return {board:b,output:['200 PORT command successful.','150 Opening ASCII mode data connection.',...fs.map(f=>c==='ls'?f.name:`-rw-r--r--   1 ftp      ftp      ${String(f.size).padStart(8)} Jan 01 00:00 ${f.name}`),'226 Transfer complete.',`ftp: ${fs.reduce((a,f)=>a+f.name.length+2,0)} bytes received in 0.00Seconds.`].join('\n'),app,prompt:'ftp> '};}
 if(c==='get'||c==='recv'){if(!args[0])return {board:b,output:'(remote-file) ',app,prompt:'ftp> '};const f=filesOf(srv).find(x=>x.name===args[0]);if(!f)return {board:b,output:`200 PORT command successful.\n550 ${args[0]}: No such file or directory.`,app,prompt:'ftp> '};
  return {board:b,output:`200 PORT command successful.\n150 Opening ${app.mode==='binary'?'BINARY':'ASCII'} mode data connection for ${f.name} (${f.size} bytes).\n226 Transfer complete.\nftp: ${f.size} bytes received in 0.01Seconds ${Math.round(f.size/10)}.00Kbytes/sec.`,app,prompt:'ftp> '};}
 if(c==='put'||c==='send'){if(!args[0])return {board:b,output:'(local-file) ',app,prompt:'ftp> '};if(!srv)return {board:b,output:'553 Could not create file.',app,prompt:'ftp> '};const name=args[1]??args[0];const size=1024+(name.length*97)%4096;
  return {board:patchDevice(b,srv.id,{net:{...(srv.net??{}),ftpFiles:[...filesOf(srv).filter(x=>x.name!==name),{name,size}]} as never}),output:`200 PORT command successful.\n150 Opening ${app.mode==='binary'?'BINARY':'ASCII'} mode data connection for ${name}.\n226 Transfer complete.\nftp: ${size} bytes sent in 0.01Seconds ${Math.round(size/10)}.00Kbytes/sec.`,app,prompt:'ftp> '};}
 if(c==='delete'){if(!srv)return {board:b,output:'550 Permission denied.',app,prompt:'ftp> '};if(!filesOf(srv).some(x=>x.name===args[0]))return {board:b,output:`550 ${args[0]}: No such file or directory.`,app,prompt:'ftp> '};return {board:patchDevice(b,srv.id,{net:{...(srv.net??{}),ftpFiles:filesOf(srv).filter(x=>x.name!==args[0])} as never}),output:'250 DELE command successful.',app,prompt:'ftp> '};}
 if(c==='cd')return {board:b,output:'250 CWD command successful.',app,prompt:'ftp> '};
 return {board:b,output:'Invalid command.',app,prompt:'ftp> '};}

/** netstat for a host: listening services from its own config, plus the sessions the engine reports for it */
export function netstat(b:Board,rt:NetRuntime,d:Device,os:'windows'|'linux',ip:string|undefined,flags:string):string{const s=d.net?.services??{};const L:[string,number][]=[];
 if(os==='windows'){L.push(['TCP',135],['TCP',445]);}else L.push(['TCP',22]);
 if(s.http?.enabled)L.push(['TCP',80]);if(s.http?.https)L.push(['TCP',443]);if(s.ftp?.enabled)L.push(['TCP',21]);if(s.ssh?.enabled&&os==='windows')L.push(['TCP',22]);if(s.telnet?.enabled)L.push(['TCP',23]);if(s.dns?.enabled)L.push(['UDP',53]);if(s.tftp?.enabled)L.push(['UDP',69]);if(s.ntp?.master)L.push(['UDP',123]);if(s.syslog?.server)L.push(['UDP',514]);
 const sess=(((rt as Any).hostSessions?.(b,d.id))??[]) as {proto:string;local:string;remote:string;state:string}[];
 const an=/a/.test(flags),num=/n/.test(flags);void num;
 if(os==='windows')return ['','Active Connections','','  Proto  Local Address          Foreign Address        State',...(an?L.map(([p,port])=>`  ${p.padEnd(6)} ${`0.0.0.0:${port}`.padEnd(22)} ${(p==='TCP'?'0.0.0.0:0':'*:*').padEnd(22)} ${p==='TCP'?'LISTENING':''}`):[]),...sess.map(x=>`  ${x.proto.toUpperCase().padEnd(6)} ${x.local.padEnd(22)} ${x.remote.padEnd(22)} ${x.state}`)].join('\n');
 return ['Active Internet connections (servers and established)','Proto Recv-Q Send-Q Local Address           Foreign Address         State',...(an?L.map(([p,port])=>`${p.toLowerCase().padEnd(5)}      0      0 ${`0.0.0.0:${port}`.padEnd(23)} ${'0.0.0.0:*'.padEnd(23)} ${p==='TCP'?'LISTEN':''}`):[]),...sess.map(x=>`${x.proto.toLowerCase().padEnd(5)}      0      0 ${x.local.padEnd(23)} ${x.remote.padEnd(23)} ${x.state}`)].join('\n');void ip;}

/** host IPv6 view from the engine (hostAddress6) */
export type H6={mode:string;addrs:{addr:string;len:number;scope:string;origin:string;state:string}[];gateway?:string;dns?:string[];ra?:{router:string;managed:boolean;other:boolean;prefixes:{prefix:string;len:number;auto:boolean}[]};dhcp?:{server:string;pool:string}};
export const host6=(b:Board,rt:NetRuntime,d:Device):H6|undefined=>{const f=(rt as Any).hostAddress6;if(!f)return undefined;try{const r=f.call(rt,b,d.id) as H6|undefined;return r&&r.mode!=='off'?r:undefined;}catch{return undefined;}};
export function winIpv6Lines(h:H6|undefined,all:boolean):{addr:string[];gw:string|undefined}{if(!h)return {addr:[],gw:undefined};const st=(x:{state:string})=>all?`(${/dup/i.test(x.state)?'Duplicate':/tent/i.test(x.state)?'Tentative':'Preferred'}) `:'';const L:string[]=[];
 for(const a of h.addrs.filter(x=>!/link/.test(x.scope)))L.push(`   ${a.origin==='dhcp'||a.origin==='dhcpv6'?'IPv6 Address':a.origin==='temporary'?'Temporary IPv6 Address':'IPv6 Address'}. . . . . . . . . . . : ${a.addr}${st(a)}`.replace('Temporary IPv6 Address. . . . . . . . . . . :','Temporary IPv6 Address. . . . . . :'));
 for(const a of h.addrs.filter(x=>/link/.test(x.scope)))L.push(`   Link-local IPv6 Address . . . . . : ${a.addr}%12${st(a)}`);return {addr:L,gw:h.gateway?`${h.gateway}%12`:undefined};}
export const v6norm=norm6;
