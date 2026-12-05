/* Remote management sessions: ssh / telnet from a device or host console into another device.
   Authentication follows the target's configuration (vty transport/login, local users, RSA keys).
   The session keeps a stack of hops so `exit` returns to the previous device. */
import {at,type Board,type Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import {flavorOf,extOf,hostLabel,isIp} from './common.ts';
import type {CliSession,RemoteHop,PendingLogin} from './ios.ts';

/** The device that owns `ip` (interface, SVI, loopback, sub-interface, host NIC or DHCP lease). */
export function deviceByIp(b:Board,ip:string):Device|undefined{
 return b.devices.find(d=>{const n=d.net;if(!n)return false;
  if(n.host?.ip===ip||n.lease?.ip===ip)return true;
  if(Object.values(n.svis??{}).some(s=>s.ip===ip)||Object.values(n.loopbacks??{}).some(s=>s.ip===ip))return true;
  return Object.values(n.ifaces??{}).some(i=>i.ip===ip||Object.values(i.sub??{}).some(s=>s.ip===ip));});
}
const vtyOf=(d:Device)=>{const n=extOf(d);return n.vty??{transport:['ssh','telnet'] as ('ssh'|'telnet')[],login:(n.lines?.vty?.login===false?'none':'line') as 'local'|'line'|'none'};};
const userOk=(d:Device,user:string|undefined,pw:string)=>{const u=(extOf(d).users??[]).find(x=>x.name===user);return u&&u.secret===pw?u:undefined;};
const isNetOs=(d:Device)=>['ios','nxos','eos','junos','fboss','aruba'].includes(flavorOf(d));
type Res={session:CliSession;output:string};

/** Begin ssh/telnet from `from` to `target` (IP or hostname). */
export function startRemote(b:Board,from:Device,s:CliSession,proto:'ssh'|'telnet',target:string,user:string|undefined,rt?:NetRuntime):Res{
 const host=flavorOf(from)==='host';
 const ip=isIp(target)?target:rt?.resolve(b,target)??(extOf(from).services?.dns?.records??[]).find(r=>r.name===target)?.value;
 if(!ip)return {session:s,output:host?`${proto}: Could not resolve hostname ${target}: Name or service not known`:`Translating "${target}"...domain server (255.255.255.255)\n% Unknown command or computer name, or unable to find computer address`};
 const t=deviceByIp(b,ip);
 const refused=host?`${proto}: connect to host ${ip} port ${proto==='ssh'?22:23}: Connection refused`:`Trying ${ip} ...\n% Connection refused by remote host`;
 const timeout=host?`${proto}: connect to host ${ip} port ${proto==='ssh'?22:23}: Connection timed out`:`Trying ${ip} ...\n% Connection timed out; remote host not responding`;
 const req=(rt as unknown as {request?:(b:Board,from:string,q:{proto:string;target:string;port:number;user?:string})=>{ok:boolean;reason?:string}}|undefined)?.request;
 if(req){try{const r=req(b,from.id,{proto,target:ip,port:proto==='ssh'?22:23,user});if(r&&r.ok===false)return {session:s,output:/refused|closed|not listening|disabled/i.test(r.reason??'')?refused:timeout};}catch{/* optional engine API */}}
 else if(rt){try{if(!rt.ping(b,from.id,ip,{count:1}).ok)return {session:s,output:timeout};}catch{/* ignore */}}
 if(!t)return {session:s,output:timeout};
 if(t.id===from.id)return {session:s,output:host?`${proto}: connect to host ${ip}: you are already on this host`:'% Connection to the local device refused'};
 if(!isNetOs(t)&&!(t.kind==='server'&&proto==='ssh'))return {session:s,output:refused};
 const f=flavorOf(t);
 if(f==='ios'||f==='eos'||f==='nxos'){
  const v=vtyOf(t);if(!v.transport.includes(proto))return {session:s,output:refused};
  if(proto==='ssh'&&!(extOf(t).rsaKeyBits&&extOf(t).domain))return {session:s,output:host?'kex_exchange_identification: read: Connection reset by peer':'% Connection refused by remote host'};
  if(v.login==='none')return login(b,s,t,proto,ip,user,undefined,from);
  if(v.login==='line'&&!extOf(t).lines?.vty?.password)return {session:s,output:proto==='telnet'?`Trying ${ip} ... Open\n\nPassword required, but none set\n\n[Connection to ${ip} closed by foreign host]`:'% Connection refused by remote host'};
 }else if(proto==='telnet')return {session:s,output:refused};
 const pend:PendingLogin={proto,target:ip,targetId:t.id,user,stage:proto==='telnet'&&vtyOf(t).login==='local'&&!user?'user':'pass',tries:0};
 const banner=extOf(t).banner?`\n${extOf(t).banner}\n`:'';
 const head=proto==='telnet'?`Trying ${ip} ... Open\n${banner}\nUser Access Verification\n\n`:host?'':banner;
 return {session:{...s,pending:pend},output:head+(pend.stage==='user'?'Username: ':host&&proto==='ssh'?`${user??'admin'}@${ip}'s password: `:'Password: ')};
}

/** Feed one line (username or password) to a pending login. */
export function continueLogin(b:Board,from:Device,s:CliSession,line:string):Res{
 const p=s.pending!;const t=at(b,p.targetId);
 if(!t)return {session:{...s,pending:undefined},output:`[Connection to ${p.target} closed by foreign host]`};
 if(p.stage==='user')return {session:{...s,pending:{...p,user:line.trim(),stage:'pass'}},output:'Password: '};
 return login(b,s,t,p.proto,p.target,p.user,line,from);
}
function login(b:Board,s:CliSession,t:Device,proto:'ssh'|'telnet',ip:string,user:string|undefined,pw:string|undefined,from:Device):Res{
 const p=s.pending;const host=flavorOf(from)==='host';const f=flavorOf(t);const n=extOf(t);
 let priv=1,ok=true;
 if(pw!==undefined){
  if(f==='ios'||f==='eos'||f==='nxos'){const v=vtyOf(t);if(v.login==='local'||proto==='ssh'&&(n.users?.length??0)>0){const u=userOk(t,user,pw);ok=Boolean(u);priv=u?.privilege??1;}else ok=pw===n.lines?.vty?.password;}
  else{const users=n.users??[];ok=users.length?Boolean(userOk(t,user,pw)):pw.length>0;priv=15;}
 }
 if(!ok){const tries=(p?.tries??0)+1;
  if(tries>=3)return {session:{...s,pending:undefined},output:host?`${user??'admin'}@${ip}: Permission denied (publickey,password).`:proto==='telnet'?`% Bad passwords\n\n[Connection to ${ip} closed by foreign host]`:`% Authentication failed.\n\n[Connection to ${ip} closed by foreign host]`};
  return {session:{...s,pending:{...p!,tries}},output:host&&proto==='ssh'?`Permission denied, please try again.\n${user??'admin'}@${ip}'s password: `:proto==='telnet'?'% Login invalid\n\nPassword: ':'% Authentication failed.\nPassword: '};}
 const inner:CliSession=f==='ios'||f==='eos'?{mode:priv>=15?'exec':'user',port:''}:{mode:'exec',port:''};
 const hop:RemoteHop={deviceId:t.id,name:hostLabel(t),proto,session:inner,dev:t};
 const welcome=f==='junos'?'--- JUNOS 23.4R1.9 Kernel 64-bit\n':f==='fboss'||t.kind==='server'?`Last login: ${new Date().toUTCString()} from ${ip}\n`:n.bannerExec?`\n${n.bannerExec}\n`:'';
 return {session:{...s,pending:undefined,remote:[...(s.remote??[]),hop]},output:welcome};
}
/** True when `line` closes the innermost remote hop (exit/logout at its top level). */
export function closesHop(hop:RemoteHop,line:string):boolean{
 const l=line.trim().toLowerCase();if(!/^(exit|logout|quit)$/.test(l))return false;
 const f=flavorOf(hop.dev);if(f==='ios'||f==='eos'||f==='nxos')return hop.session.mode==='user'||hop.session.mode==='exec';
 if(f==='junos')return hop.session.mode!=='config';return true;
}
