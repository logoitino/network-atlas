/* Remote management sessions: ssh / telnet from a device or host console into another device.
   With the engine's rt.request the TCP connection, vty transport/ACL, SSH keys and authentication are
   simulated end to end; without it the target's configuration is checked locally.
   The session keeps a stack of hops so `exit` returns to the previous device. */
import {runningImage} from './firmware.ts';
import {at,type Board,type Device} from '../board.ts';
import type {NetRuntime} from '../net/types.ts';
import {flavorOf,extOf,hostLabel,isIp,patchDevice,secretOk} from './common.ts';
import type {CliSession,RemoteHop,PendingLogin} from './ios.ts';

/** The device that owns `ip` (interface, SVI, loopback, sub-interface, host NIC or DHCP lease). */
export function deviceByIp(b:Board,ip:string):Device|undefined{
 return b.devices.find(d=>{const n=d.net;if(!n)return false;
  if(n.host?.ip===ip||n.lease?.ip===ip)return true;
  if(Object.values(n.svis??{}).some(s=>s.ip===ip)||Object.values(n.loopbacks??{}).some(s=>s.ip===ip))return true;
  return Object.values(n.ifaces??{}).some(i=>i.ip===ip||Object.values(i.sub??{}).some(s=>s.ip===ip));});
}
/** A device's first configured IPv4 address ('0.0.0.0' when it has none) — the target for a quick ping. */
export const deviceIp=(d:Device)=>ipOf(d);
const ipOf=(d:Device)=>{const n=d.net;if(!n)return '0.0.0.0';return n.host?.ip??n.lease?.ip??Object.values(n.svis??{}).find(s=>s.ip)?.ip??Object.values(n.ifaces??{}).find(i=>i.ip)?.ip??Object.values(n.loopbacks??{}).find(l=>l.ip)?.ip??'0.0.0.0';};
const vtyOf=(d:Device)=>{const n=extOf(d);return n.vty??{transport:['ssh','telnet'] as ('ssh'|'telnet')[],login:(n.lines?.vty?.login===false?'none':'line') as 'local'|'line'|'none'};};
const userOk=(d:Device,user:string|undefined,pw:string)=>{const u=(extOf(d).users??[]).find(x=>x.name===user);return u&&secretOk(u as never,pw)?u:undefined;};
const isNetOs=(d:Device)=>['ios','iosxr','nxos','eos','junos','sonic','ciena','aruba'].includes(flavorOf(d));
type Res={session:CliSession;output:string;board?:Board};
type AppRes={ok:boolean;output:string[];app:{ok:boolean;summary:string;session?:{device:string;user:string}}};
type Req=(b:Board,from:string,q:{app:'ssh'|'telnet';target:string;user?:string;password?:string})=>AppRes;
const reqOf=(rt?:NetRuntime):Req|undefined=>{const r=(rt as unknown as {request?:Req}|undefined)?.request;return typeof r==='function'?r.bind(rt):undefined;};
const AUTH=/Authentication failed|Bad passwords|Permission denied|Login invalid/i;

/** Begin ssh/telnet from `from` to `target` (IP or hostname). */
export function startRemote(b:Board,from:Device,s:CliSession,proto:'ssh'|'telnet',target:string,user:string|undefined,rt?:NetRuntime):Res{
 const host=flavorOf(from)==='host';const port=proto==='ssh'?22:23;
 const ip=isIp(target)?target:rt?.resolve(b,target)??(extOf(from).services?.dns?.records??[]).find(r=>r.name===target)?.value;
 const refused=(why='')=>host?`${proto}: connect to host ${ip??target} port ${port}: Connection refused`:`Trying ${ip??target} ...\n% Connection refused by remote host${why?`\n(${why})`:''}`;
 const timeout=host?`${proto}: connect to host ${ip??target} port ${port}: Connection timed out`:`Trying ${ip??target} ...\n% Connection timed out; remote host not responding`;
 const unresolved=host?`${proto}: Could not resolve hostname ${target}: Name or service not known`:`Translating "${target}"...domain server (255.255.255.255)\n% Unknown command or computer name, or unable to find computer address`;
 const req=reqOf(rt);
 if(req){
  const r=req(b,from.id,{app:proto,target,user});const sum=r.app.summary;
  if(r.app.ok&&r.app.session)return open(b,s,r.app.session.device,proto,ip??target,user,from);
  if(/Could not resolve|Unknown host/i.test(sum))return {session:s,output:unresolved};
  {const tA=ip?deviceByIp(b,ip):undefined;if(tA&&(extOf(tA) as {aaa?:{newModel?:boolean}}).aaa?.newModel&&!/refused|RST|closed|timed out|unreachable|no route/i.test(sum)&&(rt as unknown as {aaaLogin?:unknown})?.aaaLogin){const f=flavorOf(tA);if((f==='ios'||f==='eos'||f==='nxos')&&!vtyOf(tA).transport.includes(proto))return {session:s,output:refused(`transport input does not include ${proto}`)};return prompt(b,s,from,proto,ip??target,tA.id,user);}}
  if(/Password required, but none set/i.test(sum))return {session:s,output:`Trying ${ip??target} ... Open\n\nPassword required, but none set\n\n[Connection to ${ip??target} closed by foreign host]`};
  if(AUTH.test(sum)){const tid=(ip&&deviceByIp(b,ip)?.id)??'';return prompt(b,s,from,proto,ip??target,tid,user);}
  /* a VTY access-class refusal carries a teaching line (which networks may log in, how to admit this host): show it on every client */
  if(/refused|RST|closed/i.test(sum)&&/access-class/.test(sum)){const [first,...rest]=sum.split('\n');const why=first.replace(/^% Connection refused(?: by remote host)?:?\s*\(?|\)$/g,'').trim();
   return {session:s,output:`${host?`${refused()} (${why})`:refused(why)}${rest.length?`\n${rest.join('\n')}`:''}`};}
  /* EOS / AOS-CX / Junos / FortiOS drop a login their list denies: the client times out, then the same teaching lines (src/net/mgmtAccess.ts) */
  if(/^% Connection timed out; remote host not responding \(/.test(sum)){const [first,...rest]=sum.split('\n');const why=first.replace(/^[^(]*\(|\)$/g,'');
   return {session:s,output:`${timeout} (${why})${rest.length?`\n${rest.join('\n')}`:''}`};}
  if(/refused|RST|closed/i.test(sum))return {session:s,output:refused(sum.replace(/^% Connection refused(?: by remote host)?:?\s*\(?|\)$/g,'').trim())};
  /* the management VLAN's filter refused it on the way in: the gateway answers administratively prohibited, then why and how to admit this host */
  if(/\nPROTECT-MGMT on /.test(sum)){const rest=sum.split('\n').slice(1).join('\n');const head=/prohibited|unreachable/i.test(sum.split('\n')[0])?(host?`${proto}: connect to host ${ip??target} port ${port}: No route to host`:`Trying ${ip??target} ...\n% Destination unreachable; gateway or host down`):timeout;return {session:s,output:`${head}\n${rest}`};}
  return {session:s,output:timeout};
 }
 if(!ip)return {session:s,output:unresolved};
 const t=deviceByIp(b,ip);
 if(rt){try{if(!rt.ping(b,from.id,ip,{count:1}).ok)return {session:s,output:timeout};}catch{/* ignore */}}
 if(!t)return {session:s,output:timeout};
 if(t.id===from.id)return {session:s,output:host?`${proto}: connect to host ${ip}: you are already on this host`:'% Connection to the local device refused'};
 if(!isNetOs(t)&&!(t.kind==='server'&&proto==='ssh'))return {session:s,output:refused()};
 const f=flavorOf(t);
 if(f==='ios'||f==='eos'||f==='nxos'){
  const v=vtyOf(t);if(!v.transport.includes(proto))return {session:s,output:refused(`transport input does not include ${proto}`)};
  if(proto==='ssh'&&!(extOf(t).rsaKeyBits&&extOf(t).domain))return {session:s,output:host?'kex_exchange_identification: read: Connection reset by peer':refused('SSH needs ip domain-name and an RSA key')};
  const aaaOn=Boolean((extOf(t) as {aaa?:{newModel?:boolean}}).aaa?.newModel);
  if(aaaOn)return prompt(b,s,from,proto,ip,t.id,user); /* aaa new-model: the vty login goes through the method list */
  if(v.login==='none')return open(b,s,t.id,proto,ip,user,from);
  if(v.login==='line'&&!extOf(t).lines?.vty?.password)return {session:s,output:proto==='telnet'?`Trying ${ip} ... Open\n\nPassword required, but none set\n\n[Connection to ${ip} closed by foreign host]`:refused()};
 }else if(proto==='telnet')return {session:s,output:refused()};
 return prompt(b,s,from,proto,ip,t.id,user);
}
function prompt(b:Board,s:CliSession,from:Device,proto:'ssh'|'telnet',ip:string,targetId:string,user:string|undefined):Res{
 const host=flavorOf(from)==='host';const t=at(b,targetId);
 const pend:PendingLogin={proto,target:ip,targetId,user,stage:proto==='telnet'&&t&&(vtyOf(t).login==='local'||(extOf(t) as {aaa?:{newModel?:boolean}}).aaa?.newModel)&&!user?'user':'pass',tries:0};
 const banner=t&&extOf(t).banner?`\n${extOf(t).banner}\n`:'';
 const head=proto==='telnet'?`Trying ${ip} ... Open\n${banner}\nUser Access Verification\n\n`:host?'':banner;
 return {session:{...s,pending:pend},output:head+(pend.stage==='user'?'Username: ':host&&proto==='ssh'?`${user??'admin'}@${ip}'s password: `:'Password: ')};
}

/** Feed one line (username or password) to a pending login. */
export function continueLogin(b:Board,from:Device,s:CliSession,line:string,rt?:NetRuntime):Res{
 const p=s.pending!;const host=flavorOf(from)==='host';
 if(p.stage==='user')return {session:{...s,pending:{...p,user:line.trim(),stage:'pass'}},output:'Password: '};
 const tA=at(b,p.targetId);const aaaFn=(rt as unknown as {aaaLogin?:(b:Board,dev:string,u:string,pw:string,line?:'vty'|'console')=>{ok:boolean;method:string;steps:string[]}})?.aaaLogin;
 if(tA&&(extOf(tA) as {aaa?:{newModel?:boolean}}).aaa?.newModel&&aaaFn){const r=aaaFn.call(rt,b,tA.id,p.user??'',line,'vty');if(r.ok)return open(b,{...s,pending:undefined},tA.id,p.proto,p.target,p.user,from);
  const tries=p.tries+1;if(tries>=3)return {session:{...s,pending:undefined},output:host&&p.proto==='ssh'?`${p.user??'admin'}@${p.target}: Permission denied (publickey,password).`:`% Authentication failed\n\n[Connection to ${p.target} closed by foreign host]`};
  return {session:{...s,pending:{...p,tries,stage:p.proto==='telnet'?'user':'pass'}},output:host&&p.proto==='ssh'?`Permission denied, please try again.\n${p.user??'admin'}@${p.target}'s password: `:p.proto==='telnet'?'% Authentication failed\n\nUsername: ':'% Authentication failed\nPassword: '};}
 const req=reqOf(rt);let okId:string|undefined;let failMsg='';
 if(req){const r=req(b,from.id,{app:p.proto,target:p.target,user:p.user,password:line});if(r.app.ok&&r.app.session)okId=r.app.session.device;else if(!AUTH.test(r.app.summary))failMsg=r.app.summary;}
 else{const t=at(b,p.targetId);if(!t)return {session:{...s,pending:undefined},output:`[Connection to ${p.target} closed by foreign host]`};if(authLocal(t,p.proto,p.user,line))okId=t.id;}
 if(okId)return open(b,{...s,pending:undefined},okId,p.proto,p.target,p.user,from);
 if(failMsg)return {session:{...s,pending:undefined},output:`${failMsg}\n\n[Connection to ${p.target} closed by foreign host]`};
 const tries=p.tries+1;const tgt=at(b,p.targetId);const maxTries=p.proto==='ssh'?Math.max(1,((tgt?.net?.services?.ssh as {retries?:number}|undefined)?.retries??3)):3; // ip ssh authentication-retries
 if(tries>=maxTries)return {session:{...s,pending:undefined},output:host?`${p.user??'admin'}@${p.target}: Permission denied (publickey,password).`:p.proto==='telnet'?`% Bad passwords\n\n[Connection to ${p.target} closed by foreign host]`:`% Authentication failed.\n\n[Connection to ${p.target} closed by foreign host]`};
 return {session:{...s,pending:{...p,tries}},output:host&&p.proto==='ssh'?`Permission denied, please try again.\n${p.user??'admin'}@${p.target}'s password: `:p.proto==='telnet'?'% Login invalid\n\nPassword: ':'% Authentication failed.\nPassword: '};
}
function authLocal(t:Device,proto:'ssh'|'telnet',user:string|undefined,pw:string):boolean{
 const f=flavorOf(t),n=extOf(t);
 if(f==='ios'||f==='eos'||f==='nxos'){const v=vtyOf(t);if(v.login==='local'||proto==='ssh'&&(n.users?.length??0)>0)return Boolean(userOk(t,user,pw));return pw===n.lines?.vty?.password;}
 return (n.users??[]).length?Boolean(userOk(t,user,pw)):pw.length>0;
}
type VtyS={line:number;user:string;from:string;proto:string};
const vtyList=(d:Device)=>((d.net??{}) as {vtySessions?:VtyS[]}).vtySessions??[];
function open(b:Board,s:CliSession,targetId:string,proto:'ssh'|'telnet',ip:string,user:string|undefined,from:Device):Res{
 const t=at(b,targetId);if(!t)return {session:{...s,pending:undefined},output:`[Connection to ${ip} closed by foreign host]`};
 const f=flavorOf(t),n=extOf(t);const u=(n.users??[]).find(x=>x.name===user);const priv=u?.privilege??(isNetOs(t)&&f!=='ios'&&f!=='eos'?15:1);
 const inner:CliSession=f==='ios'||f==='eos'?{mode:priv>=15?'exec':'user',port:''}:{mode:'exec',port:''};
 const used=vtyList(t).map(v=>v.line);let line=0;while(used.includes(line))line++;
 const nb=patchDevice(b,t.id,{net:{...(t.net??{}),vtySessions:[...vtyList(t),{line,user:user??'',from:ipOf(from),proto}]} as Device['net']});
 const hop:RemoteHop={deviceId:t.id,name:hostLabel(t),proto,session:inner,dev:at(nb,t.id)!};
 const welcome=f==='junos'?`--- JUNOS ${runningImage(t)?.version??'23.4R2.13'} Kernel 64-bit\n`:f==='sonic'||t.kind==='server'?`Last login: ${new Date().toUTCString()} from ${ipOf(from)}\n`:n.bannerExec?`\n${n.bannerExec}\n`:'';
 return {board:nb,session:{...s,pending:undefined,remote:[...(s.remote??[]),hop]},output:welcome};
}
/** Remove the vty session record when a hop closes. */
export function closeVty(b:Board,hop:RemoteHop,fromIp?:string):Board{
 const t=at(b,hop.deviceId);if(!t)return b;const list=vtyList(t);const i=list.findIndex(v=>v.proto===hop.proto&&(!fromIp||v.from===fromIp));if(i<0)return b;
 return patchDevice(b,t.id,{net:{...(t.net??{}),vtySessions:list.filter((_,k)=>k!==i)} as Device['net']});
}
export const sourceIp=ipOf;
/** True when `line` closes the innermost remote hop (exit/logout at its top level). */
export function closesHop(hop:RemoteHop,line:string):boolean{
 const l=line.trim().toLowerCase();if(!/^(exit|logout|quit)$/.test(l))return false;
 const f=flavorOf(hop.dev);if(f==='ios'||f==='eos'||f==='nxos')return hop.session.mode==='user'||hop.session.mode==='exec';
 if(f==='junos')return hop.session.mode!=='config';return true;
}
