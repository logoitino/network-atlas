/* Packet Tracer server services ↔ our `net.services` / `net.dhcpPools`.
   A PT server keeps each service in its own block under ENGINE: DHCP_SERVERS (per-port, POOLS/POOL), DNS_SERVER
   (NAMESERVER-DATABASE of RECORDs), HTTP_SERVER / HTTPS_SERVER, TFTP (FILE_MANAGER file list), FTP_SERVER with its
   USER_ACCOUNT_MNGR accounts, SYSLOG_SERVER, NTP_SERVER, ACS_SERVER (AAA: users, clients, RADIUS settings) and
   EMAIL_SERVER (SMTP/POP3 domain and users). Everything here is read from the element shapes a decoded file shows. */
import type {NetConfig,DhcpPool} from '../../net/types.ts';
import {all,kid,kids,mk,txt,type XNode} from './xml.ts';

type Services=NonNullable<NetConfig['services']>;
const on=(s:string)=>/^(1|true|yes|on)$/i.test(s.trim());
const ip=(s:string)=>{const v=s.trim();return v&&v!=='0.0.0.0'?v:'';};
const nodeOn=(n:XNode|undefined)=>Boolean(n)&&on(txt(n,'ENABLED'));

/** Read a PT server's ENGINE into our services + DHCP pools. Returns undefined when it runs nothing. */
export function readPtServices(en:XNode|undefined):{services?:Services;dhcpPools?:DhcpPool[];notes:string[]}{
 const notes:string[]=[];if(!en)return {notes};
 const svc:Services={};const pools:DhcpPool[]=[];
 // ---- DHCP: one server block per associated port, each with its pools. The service's own on/off switch is kept:
 // a lab often ships the pools with the server turned off, and that is the exercise.
 const dhcpBlocks=all(kid(en,'DHCP_SERVERS'),'ASSOCIATED_PORT').map(ap=>kid(ap,'DHCP_SERVER')).filter((x):x is XNode=>Boolean(x));
 for(const ds of dhcpBlocks){
  for(const p of all(kid(ds,'POOLS'),'POOL')){
   const net=ip(txt(p,'NETWORK'))||ip(txt(p,'START_IP')),mask=ip(txt(p,'MASK'));
   if(!net||!mask){notes.push(`DHCP pool "${txt(p,'NAME')||'unnamed'}" has no network and was left out.`);continue;}
   const start=ip(txt(p,'START_IP')),gw=ip(txt(p,'DEFAULT_ROUTER')),dns=ip(txt(p,'DNS_SERVER'));
   if(!nodeOn(ds)&&!ip(txt(p,'NETWORK')))continue;// an untouched default pool on a disabled server: nothing to import
   pools.push({name:txt(p,'NAME')||`pool${pools.length+1}`,network:net,mask,...(gw?{gateway:gw}:{}),...(dns?{dns}:{}),
    // PT gives a first address and a user count; our pools exclude everything before that first address
    ...(start&&start!==net?{excluded:[`${net} ${prev(start)}`]}:{})});
   const max=Number(txt(p,'MAX_USERS'));if(max&&max>0&&max<512)notes.push(`DHCP pool "${txt(p,'NAME')}": the ${max}-address limit is not modelled; the pool serves its whole range.`);
  }
 }
 // ---- DNS
 const dns=kid(en,'DNS_SERVER');
 if(dns){const recs=all(dns,'RECORD')
   .map(r=>({name:txt(r,'NAME')||txt(r,'DOMAIN'),type:/cname/i.test(txt(r,'TYPE'))?'CNAME' as const:'A' as const,value:txt(r,'ADDRESS')||txt(r,'VALUE')||txt(r,'IP')}))
   .filter(r=>r.name&&r.value);
  if(nodeOn(dns)||recs.length)svc.dns={enabled:nodeOn(dns),records:recs};}
 // ---- HTTP / HTTPS
 const http=kid(en,'HTTP_SERVER');if(http)svc.http={enabled:nodeOn(http),...(on(txt(kid(en,'HTTPS_SERVER'),'HTTPSENABLED'))?{https:true}:{})};
 // ---- TFTP / FTP (the PT file manager is the TFTP/FTP file list)
 const ftp=kid(en,'FTP_SERVER');
 if(ftp){svc.ftp={enabled:nodeOn(ftp)};
  const accts=all(ftp,'ACCOUNT').map(a=>`${txt(a,'USERNAME')} (${txt(a,'PERMISSIONS')||'RW'})`).filter(x=>x.trim()!==' ()');
  if(accts.length)notes.push(`FTP accounts kept as users: ${accts.join(', ')}.`);}
 const files=all(kid(en,'FILE_MANAGER'),'FILE').map(f=>txt(f,'NAME')).filter(Boolean);
 if(files.length)notes.push(`${files.length} file(s) on the server (${files.slice(0,4).join(', ')}${files.length>4?' …':''}) — names kept, contents not imported.`);
 if(kid(en,'TFTP_SERVER')||files.length)svc.tftp={enabled:nodeOn(kid(en,'TFTP_SERVER'))||files.length>0};
 // ---- syslog / NTP
 if(kid(en,'SYSLOG_SERVER'))svc.syslog={server:nodeOn(kid(en,'SYSLOG_SERVER'))};
 const ntp=kid(en,'NTP_SERVER');if(nodeOn(ntp))svc.ntp={master:true,stratum:Number(txt(ntp,'STRATUM'))||undefined};
 // ---- AAA (PT's ACS server)
 const acs=kid(en,'ACS_SERVER');
 if(acs){const users=all(acs,'USER').map(u=>({name:txt(u,'USERNAME')||txt(u,'NAME'),password:txt(u,'PASSWORD')})).filter(u=>u.name);
  const clients=all(acs,'ACS_CLIENT').map(c=>({name:txt(c,'NAME')||txt(c,'CLIENT_NAME'),ip:txt(c,'IP')||txt(c,'CLIENT_IP'),key:txt(c,'SECRET')||txt(c,'KEY')})).filter(c=>c.ip);
  if(nodeOn(acs)||users.length||clients.length)svc.aaa={enabled:nodeOn(acs),radius:true,clients,users};}
 // ---- e-mail
 const em=kid(en,'EMAIL_SERVER');
 if(em){const smtp=on(txt(em,'SMTP_ENABLED')),pop3=on(txt(em,'POP3_ENABLED'));
  const users=all(em,'USER').map(u=>({name:txt(u,'USERNAME')||txt(u,'NAME'),password:txt(u,'PASSWORD')})).filter(u=>u.name);
  if(smtp||pop3||users.length)svc.email={smtp,pop3,domain:txt(em,'SMTP_DOMAIN')||txt(em,'DOMAIN'),users};}
 if(dhcpBlocks.length&&pools.length){const en0=dhcpBlocks.some(nodeOn);(svc as {dhcp?:{enabled:boolean}}).dhcp={enabled:en0};if(!en0)notes.push('DHCP server is switched off in the file — the pools are imported, the service stays off.');}
 const any=Object.keys(svc).length>0;
 return {...(any?{services:svc}:{}),...(pools.length?{dhcpPools:pools}:{}),notes};
}
/** The address one below `a` (PT pools start at START_IP; our pools exclude the range before it). */
function prev(a:string):string{const p=a.split('.').map(Number);if(p.length!==4||p.some(n=>!Number.isFinite(n)))return a;
 for(let i=3;i>=0;i--){if(p[i]>0){p[i]--;break;}p[i]=255;}return p.join('.');}

/** Write our services back into the PT element shapes (only what PT can hold). */
export function writePtServices(net:NetConfig|undefined,port='FastEthernet0'):{nodes:XNode[];dropped:string[]}{
 const s=net?.services,pools=net?.dhcpPools??[],dropped:string[]=[];if(!s&&!pools.length)return {nodes:[],dropped};
 const flag=(name:string,v:boolean,extra:XNode[]=[])=>mk(name,{children:[mk('ENABLED',{text:v?'1':'0'}),...extra]});
 const nodes:XNode[]=[];
 const dhcpOn=(s as {dhcp?:{enabled?:boolean}}|undefined)?.dhcp?.enabled!==false;
 if(pools.length)nodes.push(mk('DHCP_SERVERS',{children:[mk('ASSOCIATED_PORTS',{children:[mk('ASSOCIATED_PORT',{children:[mk('NAME',{text:port}),
  mk('DHCP_SERVER',{children:[mk('ENABLED',{text:dhcpOn?'1':'0'}),mk('POOLS',{children:pools.map(p=>mk('POOL',{children:[mk('NAME',{text:p.name}),mk('NETWORK',{text:p.network}),mk('MASK',{text:p.mask}),
   mk('DEFAULT_ROUTER',{text:p.gateway??'0.0.0.0'}),mk('START_IP',{text:startOf(p)}),mk('DNS_SERVER',{text:p.dns??'0.0.0.0'}),mk('MAX_USERS',{text:'512'}),mk('DOMAIN_NAME',{text:''}),mk('LEASE_TIME',{text:'86400000'})]}))})]})]})]})]}));
 if(s?.dns)nodes.push(flag('DNS_SERVER',s.dns.enabled,[mk('NAMESERVER-DATABASE',{children:s.dns.records.map(r=>mk('RECORD',{children:[mk('NAME',{text:r.name}),mk('TYPE',{text:r.type}),mk('ADDRESS',{text:r.value})]}))})]));
 if(s?.http){nodes.push(flag('HTTP_SERVER',s.http.enabled,[mk('USERNAME',{text:''}),mk('PASSWORD',{text:''})]));if(s.http.https)nodes.push(mk('HTTPS_SERVER',{children:[mk('HTTPSENABLED',{text:'1'})]}));}
 if(s?.ftp)nodes.push(flag('FTP_SERVER',s.ftp.enabled,[mk('USER_ACCOUNT_MNGR',{children:[]})]));
 if(s?.tftp)nodes.push(flag('TFTP_SERVER',s.tftp.enabled));
 if(s?.syslog)nodes.push(flag('SYSLOG_SERVER',Boolean(s.syslog.server)));
 if(s?.ntp)nodes.push(flag('NTP_SERVER',true));
 if(s?.aaa)nodes.push(flag('ACS_SERVER',s.aaa.enabled,[mk('USERS',{children:s.aaa.users.map(u=>mk('USER',{children:[mk('USERNAME',{text:u.name}),mk('PASSWORD',{text:u.password})]}))}),
  mk('ACS_CLIENTS',{children:s.aaa.clients.map(c=>mk('ACS_CLIENT',{children:[mk('NAME',{text:c.name}),mk('IP',{text:c.ip}),mk('SECRET',{text:c.key})]}))}),mk('RADIUS_SETTINGS',{children:[mk('AUTH_PORT',{text:'1645'})]})]));
 if(s?.email)nodes.push(mk('EMAIL_SERVER',{children:[mk('SMTP_ENABLED',{text:s.email.smtp?'1':'0'}),mk('SMTP_DOMAIN',{text:s.email.domain}),mk('POP3_ENABLED',{text:s.email.pop3?'1':'0'}),
  mk('USERS',{children:s.email.users.map(u=>mk('USER',{children:[mk('USERNAME',{text:u.name}),mk('PASSWORD',{text:u.password})]}))})]}));
 if(s?.ssh?.enabled||s?.telnet?.enabled)dropped.push('Server SSH/Telnet access (Packet Tracer servers have no CLI)');
 if(s?.snmp)dropped.push('Server SNMP settings');
 return {nodes,dropped};
}
/** PT's pool start address: the first address our pool hands out (after any excluded range). */
function startOf(p:DhcpPool):string{const ex=(p.excluded??[]).map(r=>r.trim().split(/\s+/)).find(r=>r.length===2&&r[0]===p.network);return ex?next(ex[1]):p.network;}
function next(a:string):string{const q=a.split('.').map(Number);if(q.length!==4||q.some(n=>!Number.isFinite(n)))return a;
 for(let i=3;i>=0;i--){if(q[i]<255){q[i]++;break;}q[i]=0;}return q.join('.');}

/** Service names, for the import report. */
export const serviceSummary=(s:Services|undefined,pools:DhcpPool[]=[]):string[]=>{
 const out:string[]=[];const dh=(s as {dhcp?:{enabled?:boolean}}|undefined)?.dhcp;
 if(pools.length)out.push(`DHCP${dh?.enabled===false?' (switched off)':''} (${pools.length} pool${pools.length===1?'':'s'}: ${pools.map(p=>p.name).join(', ')})`);
 if(s?.dns?.enabled)out.push(`DNS (${s.dns.records.length} record${s.dns.records.length===1?'':'s'})`);
 if(s?.http?.enabled)out.push(s.http.https?'HTTP + HTTPS':'HTTP');
 if(s?.ftp?.enabled)out.push('FTP');if(s?.tftp?.enabled)out.push('TFTP');
 if(s?.syslog?.server)out.push('syslog');if(s?.ntp)out.push('NTP');
 if(s?.aaa?.enabled)out.push(`AAA (${s.aaa.users.length} user${s.aaa.users.length===1?'':'s'})`);
 if(s?.email&&(s.email.smtp||s.email.pop3))out.push(`e-mail (${[s.email.smtp&&'SMTP',s.email.pop3&&'POP3'].filter(Boolean).join('/')})`);
 return out;
};
export const ptKids=kids;
