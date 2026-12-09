/* v49 "Build a complete network": host-side build commands (Linux + Windows) on top of src/hostShell.ts.
   Linux: config files written with echo/printf | tee, NetworkManager `nmcli`, `netplan apply`, `resolvectl`, `dig @server`,
   `journalctl -u`, `ls`, `ip -d link show`, package installs and the DHCP / DNS server roles (isc-dhcp-server, kea-dhcp4-server,
   dnsmasq, bind9/named → Device.net.dhcpPools / services.dns), host firewalls (ufw, firewalld, iptables, nftables → net.hostFirewall).
   Windows: PowerShell core cmdlets, `netsh interface show interface`, `netsh advfirewall` and netsh's own errors.
   Interface changes are applied by running the equivalent iproute2 / netsh lines through the host shell itself (exec). */
import type {Board,Device} from './board.ts';
import type {NetRuntime,SimEvent} from './net/types.ts';
import {ports} from './board.ts';
import {parseCidr,isIp,mask2len} from './cli/common.ts';
import {hostFw,firewallCommand} from './hostFirewall.ts';
import {windowsBuild} from './hostWindows.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
export type Out={board:Board;output:string;events?:SimEvent[]};
export type Exec=(b:Board,line:string)=>Out;

export const devOf=(b:Board,d:Device)=>b.devices.find(x=>x.id===d.id)??d;
export function mut(b:Board,d:Device,fn:(n:Any)=>void):Board{return {...b,devices:b.devices.map(x=>{if(x.id!==d.id)return x;const n=structuredClone(x.net??{}) as Any;fn(n);return {...x,net:n};})};}
export const hx=(d:Device):Any=>((d.net as Any)?.hostExtra??{});
const lenOf=(m:string)=>mask2len(m);
const maskOf=(len:number)=>[0,1,2,3].map(i=>{const bits=Math.max(0,Math.min(8,len-8*i));return (0xff<<(8-bits))&0xff;}).join('.');

const DEFAULT_FILES=['/etc/hosts','/etc/resolv.conf','/etc/hostname'];
const PKG:Record<string,{svc:string;role:'dhcp'|'dns'}>={'isc-dhcp-server':{svc:'isc-dhcp-server',role:'dhcp'},'dhcp-server':{svc:'dhcpd',role:'dhcp'},'kea':{svc:'kea-dhcp4-server',role:'dhcp'},'kea-dhcp4-server':{svc:'kea-dhcp4-server',role:'dhcp'},'kea-dhcp4':{svc:'kea-dhcp4',role:'dhcp'},
 dnsmasq:{svc:'dnsmasq',role:'dhcp'},bind9:{svc:'bind9',role:'dns'},bind:{svc:'named',role:'dns'},'bind-utils':{svc:'',role:'dns'},dnsutils:{svc:'',role:'dns'},ufw:{svc:'ufw',role:'dns'},firewalld:{svc:'firewalld',role:'dns'},nftables:{svc:'nftables',role:'dns'}};
const SVC_PKG:Record<string,string[]>={'isc-dhcp-server':['isc-dhcp-server'],dhcpd:['dhcp-server'],'kea-dhcp4-server':['kea','kea-dhcp4-server'],'kea-dhcp4':['kea','kea-dhcp4'],dnsmasq:['dnsmasq'],bind9:['bind9'],named:['bind','bind9']};
const CONF:Record<string,string[]>={'isc-dhcp-server':['/etc/dhcp/dhcpd.conf'],dhcpd:['/etc/dhcp/dhcpd.conf'],'kea-dhcp4-server':['/etc/kea/kea-dhcp4.conf'],'kea-dhcp4':['/etc/kea/kea-dhcp4.conf'],dnsmasq:['/etc/dnsmasq.conf','/etc/dnsmasq.d/'],bind9:['/etc/bind/'],named:['/var/named/','/etc/named.conf']};

/** DHCP pools from the server's config file (dhcpd.conf / kea-dhcp4.conf / dnsmasq.conf) */
export function parseDhcp(svc:string,files:Record<string,string>):{pools:Any[];error?:string}{const txt=Object.entries(files).filter(([p])=>(CONF[svc]??[]).some(c=>c.endsWith('/')?p.startsWith(c):p===c)).map(([,t])=>t).join('\n');
 const pools:Any[]=[];let m:RegExpExecArray|null;
 if(svc==='isc-dhcp-server'||svc==='dhcpd'){const re=/subnet\s+(\d+\.\d+\.\d+\.\d+)\s+netmask\s+(\d+\.\d+\.\d+\.\d+)\s*\{([^}]*)\}/g;let i=0;while((m=re.exec(txt))){const body=m[3];const r=body.match(/range\s+(\S+)\s+(\S+?)\s*;/);const gw=body.match(/option\s+routers\s+([\d.]+)/);const dns=body.match(/option\s+domain-name-servers\s+([\d.]+)/);
   pools.push({name:`DHCPD${++i}`,network:m[1],mask:m[2],...(gw?{gateway:gw[1]}:{}),...(dns?{dns:dns[1]}:{}),...(r?{range:[r[1],r[2]]}:{})});}
  return pools.length?{pools}:{pools,error:'No subnet declaration for the server\'s interface. ** Ignoring requests ** (add a `subnet A netmask M { range …; option routers …; }` block to /etc/dhcp/dhcpd.conf)'};}
 if(svc.startsWith('kea')){const re=/"subnet"\s*:\s*"(\d+\.\d+\.\d+\.\d+)\/(\d+)"([\s\S]*?)(?="subnet"|$)/g;let i=0;while((m=re.exec(txt))){const body=m[3];const r=body.match(/"pool"\s*:\s*"\s*([\d.]+)\s*-\s*([\d.]+)\s*"/);const gw=body.match(/"name"\s*:\s*"routers"\s*,\s*"data"\s*:\s*"([\d.]+)"/)??body.match(/"data"\s*:\s*"([\d.]+)"\s*,\s*"name"\s*:\s*"routers"/);const dns=body.match(/"name"\s*:\s*"domain-name-servers"\s*,\s*"data"\s*:\s*"([\d.]+)/);
   pools.push({name:`KEA${++i}`,network:m[1],mask:maskOf(+m[2]),...(gw?{gateway:gw[1]}:{}),...(dns?{dns:dns[1]}:{}),...(r?{range:[r[1],r[2]]}:{})});}
  return pools.length?{pools}:{pools,error:'DHCP4_CONFIG_LOAD_FAIL: no "subnet4" entries in /etc/kea/kea-dhcp4.conf'};}
 if(svc==='dnsmasq'){const gw=txt.match(/^dhcp-option=(?:3|option:router),([\d.]+)/m);const dns=txt.match(/^dhcp-option=(?:6|option:dns-server),([\d.]+)/m);let i=0;const re=/^dhcp-range=(?:(?!\d+\.)[^,\n]+,)?(\d+\.\d+\.\d+\.\d+),(\d+\.\d+\.\d+\.\d+)(?:,(\d+\.\d+\.\d+\.\d+))?/gm;
  while((m=re.exec(txt))){const mask=m[3]??'255.255.255.0';const net=m[1].split('.').map((o,k)=>+o&+mask.split('.')[k]).join('.');pools.push({name:`DNSMASQ${++i}`,network:net,mask,...(gw?{gateway:gw[1]}:{}),...(dns?{dns:dns[1]}:{}),range:[m[1],m[2]]});}return {pools};}
 return {pools};}
/** DNS A/CNAME records from a bind zone file or dnsmasq address= / host-record= lines */
export function parseDns(files:Record<string,string>):{name:string;type:'A'|'CNAME';value:string}[]{const recs:{name:string;type:'A'|'CNAME';value:string}[]=[];
 for(const [p,t] of Object.entries(files)){const origin=(t.match(/^\$ORIGIN\s+(\S+?)\.?$/m)?.[1])??(p.match(/\/db\.([a-z0-9.-]+?)$/i)?.[1]??p.match(/\/([a-z0-9-]+\.[a-z0-9.-]+?)\.(?:zone|db)$/i)?.[1]);
  for(const l of t.split('\n')){let m:RegExpMatchArray|null;const fq=(n:string)=>n.endsWith('.')?n.slice(0,-1):origin&&n!=='@'?`${n}.${origin}`:n==='@'&&origin?origin:n;
   if((m=l.match(/^\s*(\S+)\s+(?:\d+\s+)?IN\s+A\s+(\d+\.\d+\.\d+\.\d+)/i)))recs.push({name:fq(m[1]),type:'A',value:m[2]});
   else if((m=l.match(/^\s*(\S+)\s+(?:\d+\s+)?IN\s+CNAME\s+(\S+)/i)))recs.push({name:fq(m[1]),type:'CNAME',value:fq(m[2])});
   else if((m=l.match(/^address=\/([^/]+)\/(\d+\.\d+\.\d+\.\d+)/)))recs.push({name:m[1],type:'A',value:m[2]});
   else if((m=l.match(/^host-record=([^,]+),(\d+\.\d+\.\d+\.\d+)/)))recs.push({name:m[1],type:'A',value:m[2]});}}
 return recs;}

/** upstream DNS forwarders: bind `forwarders { A; B; };`, dnsmasq `server=A` */
const forwardersOf=(fs:Record<string,string>)=>{const t=Object.values(fs).join('\n');const b=t.match(/forwarders\s*\{([^}]*)\}/);const L=b?b[1].split(/[;\s]+/).filter(isIp):[];for(const m of t.matchAll(/^server=(\d+\.\d+\.\d+\.\d+)/gm))L.push(m[1]);return [...new Set(L)];};
const domainOf=(svc:string,fs:Record<string,string>)=>{const t=Object.values(fs).join('\n');return (svc==='dnsmasq'?t.match(/^domain=(\S+)/m)?.[1]:t.match(/option\s+domain-name\s+"([^"]+)"/)?.[1]??t.match(/"name"\s*:\s*"domain-name"\s*,\s*"data"\s*:\s*"([^"]+)"/)?.[1]);};
/** minimal YAML (maps, block lists, flow lists, scalars) — enough for netplan */
export function yaml(src:string):Any{const lines=src.split('\n').map(l=>l.replace(/\s+#.*$/,'')).filter(l=>l.trim()&&!/^\s*#/.test(l)&&l.trim()!=='---');let i=0;
 const scalar=(v:string):Any=>{v=v.trim().replace(/^["']|["']$/g,'');if(/^\[.*\]$/.test(v))return v.slice(1,-1).split(',').map(x=>scalar(x)).filter(x=>x!=='');if(/^(true|yes)$/i.test(v))return true;if(/^(false|no)$/i.test(v))return false;if(/^\d+$/.test(v))return +v;return v;};
 const ind=(l:string)=>l.match(/^ */)![0].length;
 const block=(base:number):Any=>{if(i>=lines.length)return null;const isList=lines[i].trim().startsWith('- ');if(isList){const arr:Any[]=[];while(i<lines.length&&ind(lines[i])===base&&lines[i].trim().startsWith('- ')){const rest=lines[i].trim().slice(2);const kv=rest.match(/^([\w.-]+):\s*(.*)$/);
    if(kv){lines[i]=' '.repeat(base+2)+rest;arr.push(block(base+2));}else{arr.push(scalar(rest));i++;}}return arr;}
  const o:Any={};while(i<lines.length&&ind(lines[i])===base){const m=lines[i].trim().match(/^([\w./-]+|"[^"]+"):\s*(.*)$/);i++;if(!m)continue;const k=m[1].replace(/"/g,'');if(m[2]!=='')o[k]=scalar(m[2]);else o[k]=i<lines.length&&ind(lines[i])>base?block(ind(lines[i])):null;}return o;};
 return lines.length?block(ind(lines[0])):{};}

export function hostBuildCommand(b:Board,rt:NetRuntime,d:Device,raw:string,os:'windows'|'linux'|'appliance',exec:Exec,ifName:(p:string)=>string):Out|undefined{
 if(os==='windows')return windowsBuild(b,rt,d,raw,exec);
 if(os!=='linux')return undefined;
 const out=(o:string,bb=b,ev?:SimEvent[]):Out=>({board:bb,output:o,...(ev?{events:ev}:{})});
 const line=raw.replace(/^sudo\s+/,'');const low=line.toLowerCase();let m:RegExpMatchArray|null;
 const nics=ports(d).filter(p=>!/^(Mg|idrac|Con)/i.test(p)).map(p=>ifName(p)).filter(n=>!/^idrac/.test(n));
 const files=():Record<string,string>=>({...(hx(devOf(b,d)).files??{})});
 // ---- firewalls (ufw / firewall-cmd / iptables / nft)
 {const f=firewallCommand(b,d,line,'linux');if(f)return f;}
 // ---- config files: echo/printf … | tee [-a] PATH   ·   cat PATH   ·   ls [PATH]
 if((m=line.match(/^(echo(?: -e)?|printf)\s+(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|(.+?))\s*\|\s*(?:sudo\s+)?tee(\s+-a)?\s+(\S+)(?:\s*>\s*\/dev\/null)?$/))){
  let text=(m[2]??m[3]??m[4]??'').replace(/\\\$/g,'$');if(m[1]!=='echo'||/-e/.test(m[1]))text=text.replace(/\\n/g,'\n').replace(/\\t/g,'\t');text=text.replace(/\\"/g,'"');const path=m[6];const app=!!m[5];
  if(path==='/etc/resolv.conf'){const ns=text.match(/nameserver\s+(\d+\.\d+\.\d+\.\d+)/);const dom=text.match(/(?:search|domain)\s+(\S+)/);return out(text,mut(b,d,n=>{n.host={...(n.host??{mode:'static'}),...(ns?{dns:ns[1]}:{})};if(dom)n.domain=dom[1];}));}
  return out(m[1]==='printf'?'':text,mut(b,d,n=>{const x=(n.hostExtra??={});const f=(x.files??={});f[path]=app&&f[path]?`${f[path].replace(/\n$/,'')}\n${text}`:text;}));}
 /* echo/printf … > FILE / >> FILE (with or without sudo): /etc/hosts and dnsmasq dhcp-range/dhcp-option lines keep the classic handlers */
 if((m=raw.match(/^(?:sudo\s+)?(echo(?: -e)?|printf)\s+(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|([^>]+?))\s*(>>?)\s*(\S+)$/))){const path=m[6],app=m[5]==='>>';let text=(m[2]??m[3]??m[4]??'').replace(/\\\$/g,'$');if(m[1]!=='echo'||/-e/.test(m[1]))text=text.replace(/\\n/g,'\n').replace(/\\t/g,'\t');
  if(path==='/etc/hosts'||(path==='/etc/dnsmasq.conf'&&/^dhcp-(range|option)=/.test(text)))return undefined;
  if(path==='/etc/resolv.conf'){const ns=text.match(/nameserver\s+(\d+\.\d+\.\d+\.\d+)/);const dom=text.match(/(?:search|domain)\s+(\S+)/);return out('',mut(b,d,n=>{n.host={...(n.host??{mode:'static'}),...(ns?{dns:ns[1]}:{})};if(dom)n.domain=dom[1];}));}
  return out('',mut(b,d,n=>{const x=(n.hostExtra??={});const f=(x.files??={});f[path]=app&&f[path]?`${f[path].replace(/\n$/,'')}\n${text}`:text;
   /* dnsmasq address= / host-record= lines are DNS records right away (like /etc/hosts) */
   if(path.startsWith('/etc/dnsmasq')){const add=parseDns({[path]:text});if(add.length){const sv=(n.services??={});const cur=(sv.dns?.records??[]).filter((r:Any)=>!add.some(a=>a.name===r.name&&a.type===r.type));sv.dns={...(sv.dns??{}),enabled:sv.dns?.enabled??false,records:[...cur,...add]};}}}));}
 if((m=line.match(/^cat\s+(\S+)$/))&&m[1]!=='/etc/dnsmasq.conf'&&files()[m[1]]!==undefined)return out(files()[m[1]]);
 if((m=line.match(/^(?:rm|rm -f)\s+(\S+)$/))&&files()[m[1]]!==undefined)return out('',mut(b,d,n=>{delete n.hostExtra.files[m![1]];}));
 if((m=line.match(/^ls(?:\s+-[a-z]+)?(?:\s+(\S+))?$/))){const dir=(m[1]??'').replace(/\/?$/,'/');const all=[...DEFAULT_FILES,...Object.keys(files())];
  const mine=['/etc/','/etc/netplan/','/etc/dhcp/','/etc/kea/','/etc/bind/','/var/named/','/etc/dnsmasq.d/'];if(!m[1]||(!mine.includes(dir)&&!Object.keys(files()).some(p=>p.startsWith(dir))))return undefined; /* other paths: the shell's own ls */const names=[...new Set(all.filter(p=>p.startsWith(dir)).map(p=>p.slice(dir.length).split('/')[0]))].sort();
  return out(names.length?names.join('  '):(['/etc/','/etc/netplan/','/etc/dhcp/','/etc/kea/','/etc/bind/','/var/named/','/etc/dnsmasq.d/','/tmp/','/home/admin/'].includes(dir)?'':`ls: cannot access '${m[1]}': No such file or directory`));}
 // ---- packages
 if((m=line.match(/^(apt(?:-get)?|dnf|yum)\s+(?:-y\s+)?install\s+(?:-y\s+)?([\w.+ -]+?)(?:\s+-y)?$/))){const pk=m[2].split(/\s+/).filter(Boolean);const bad=pk.find(p=>!PKG[p]&&!/^(net-tools|tcpdump|curl|vim|nano|iperf3?|traceroute|mtr|ethtool|lldpd|chrony|nginx|httpd|apache2)$/.test(p));
  if(bad)return out(m[1].startsWith('apt')?`Reading package lists... Done\nE: Unable to locate package ${bad}`:`No match for argument: ${bad}\nError: Unable to find a match: ${bad}`);
  return out(m[1].startsWith('apt')?`Reading package lists... Done\nBuilding dependency tree... Done\nThe following NEW packages will be installed:\n  ${pk.join(' ')}\nSetting up ${pk.join(', ')} ...`:`Installed:\n  ${pk.join(' ')}\n\nComplete!`,mut(b,d,n=>{const x=(n.hostExtra??={});x.pkgs=[...new Set([...(x.pkgs??[]),...pk])];}));}
 // ---- DHCP / DNS server roles
 if((m=low.match(/^systemctl\s+(start|restart|enable --now|stop|disable --now|status|is-active|reload)\s+(isc-dhcp-server|dhcpd|kea-dhcp4-server|kea-dhcp4|dnsmasq|bind9|named)(?:\.service)?$/))){const svc=m[2],act=m[1];const x=hx(devOf(b,d));
  /* dnsmasq / bind9 / named ship with the lab's server image: with no config file of their own they keep the classic behaviour (DNS on with the server's records — the existing systemctl handler) */
  const own=Object.keys(files()).some(p=>(CONF[svc]??[]).some(c=>c.endsWith('/')?p.startsWith(c):p===c)||((svc==='bind9'||svc==='named')&&/\.zone$|\/db\./.test(p)));
  if(['dnsmasq','bind9','named'].includes(svc)&&!own)return undefined;
  if(svc==='dnsmasq'&&!/^dhcp-range=/m.test(Object.entries(files()).filter(([p])=>p.startsWith('/etc/dnsmasq')).map(([,t])=>t).join('\n')))return undefined; /* dhcp-range lines went through the classic handler (dhcpPools): keep it */
  if(!['dnsmasq','bind9','named'].includes(svc)&&!(SVC_PKG[svc]??[]).some(p=>(x.pkgs??[]).includes(p)))return out(`Failed to ${act.split(' ')[0]} ${svc}.service: Unit ${svc}.service not found.${'\n'}(install it first: ${svc==='named'||svc.startsWith('kea-dhcp4')&&false?'dnf install bind':`apt install ${SVC_PKG[svc]?.[0]}`})`);
  const roles=(x.roles??{}) as Record<string,{active:boolean;error?:string}>;
  if(act==='status'||act==='is-active'){const r=roles[svc];if(act==='is-active')return out(r?.active?'active':r?.error?'failed':'inactive');return out(`● ${svc}.service\n     Loaded: loaded (/lib/systemd/system/${svc}.service; ${r?.active?'enabled':'disabled'})\n     Active: ${r?.active?'active (running)':r?.error?'failed (Result: exit-code)':'inactive (dead)'}${r?.error?`\n${r.error}`:''}`);}
  if(act==='stop'||act.startsWith('disable'))return out('',mut(b,d,n=>{const X=(n.hostExtra??={});X.roles={...X.roles,[svc]:{active:false}};if(svc==='bind9'||svc==='named')n.services={...n.services,dns:{enabled:false,records:n.services?.dns?.records??[]}};else n.services={...n.services,dhcp:{...(n.services?.dhcp??{}),enabled:false}};}));
  const fs=files();const dns=svc==='bind9'||svc==='named';
  if(dns){const recs=parseDns(Object.fromEntries(Object.entries(fs).filter(([p])=>/\/(bind|named)\b|\.zone$|db\./.test(p))));
   return out(act.startsWith('enable')?`Created symlink /etc/systemd/system/multi-user.target.wants/${svc}.service → /lib/systemd/system/${svc}.service.`:'',mut(b,d,n=>{const X=(n.hostExtra??={});X.roles={...X.roles,[svc]:{active:true}};X.journal=[...(X.journal??[]),`${svc}: zone loaded (${recs.length} records)`,`${svc}: running`];const fw=forwardersOf(fs);n.services={...n.services,dns:{enabled:true,records:recs,...(fw.length?{forwarders:fw}:{})}};}));}
  const r=parseDhcp(svc,fs);const dnsR=svc==='dnsmasq'?parseDns(Object.fromEntries(Object.entries(fs).filter(([p])=>p.startsWith('/etc/dnsmasq')))):[];
  if(r.error)return out(`Job for ${svc}.service failed because the control process exited with error code.\nSee "systemctl status ${svc}.service" and "journalctl -xeu ${svc}.service" for details.`,mut(b,d,n=>{const X=(n.hostExtra??={});X.roles={...X.roles,[svc]:{active:false,error:r.error}};X.journal=[...(X.journal??[]),`${svc}: ${r.error}`];}));
  return out(act.startsWith('enable')?`Created symlink /etc/systemd/system/multi-user.target.wants/${svc}.service → /lib/systemd/system/${svc}.service.`:'',mut(b,d,n=>{const X=(n.hostExtra??={});X.roles={...X.roles,[svc]:{active:true}};X.journal=[...(X.journal??[]),...r.pools.map(p=>`${svc}: serving ${p.network}/${lenOf(p.mask)}${p.range?` range ${p.range[0]}-${p.range[1]}`:''}`)];
   const dom=domainOf(svc,fs);if(r.pools.length||svc!=='dnsmasq')n.services={...n.services,dhcp:{enabled:true,scopes:r.pools.map((p:Any)=>({name:p.name,network:p.network,mask:p.mask,...(p.range?{range:{start:p.range[0],end:p.range[1]}}:{}),...(p.gateway?{router:p.gateway}:{}),...(p.dns?{dns:[p.dns]}:{}),...(dom?{domain:dom}:{})}))}};
   const fw=forwardersOf(fs);if(dnsR.length||fw.length)n.services={...n.services,dns:{enabled:true,records:dnsR,...(fw.length?{forwarders:fw}:{})}};}));}
 if((m=low.match(/^journalctl(?:\s+-[a-z]+)*(?:\s+-u\s+(\S+?)(?:\.service)?)?(?:\s+-[a-z]+)*$/))){const j=(hx(devOf(b,d)).journal??[]) as string[];const sel=m[1]?j.filter(l=>l.startsWith(m![1]+':')):j;
  return out(sel.length?sel.map((l,k)=>`Dec 09 10:${String(k).padStart(2,'0')}:00 ${d.name.toLowerCase()} ${l.replace(/^(\S+): /,'$1[812]: ')}`).join('\n'):'-- No entries --');}
 // ---- DNS client
 if((m=line.match(/^resolvectl\s+dns\s+(\S+)\s+(\d+\.\d+\.\d+\.\d+)(?:\s+\S+)*$/))){if(!nics.includes(m[1])&&!/^(bond|team)\d|\.\d+$/.test(m[1]))return out(`Failed to resolve interface "${m[1]}": No such device`);const ip=m[2];return out('',mut(b,d,n=>{n.host={...(n.host??{mode:'static'}),dns:ip};}));}
 if((m=line.match(/^resolvectl\s+domain\s+(\S+)\s+(\S+)$/)))return out('',mut(b,d,n=>{n.domain=m![2].replace(/^~/,'');}));
 if(/^resolvectl(\s+status)?$/.test(line)){const h=(devOf(b,d).net as Any)?.host??{};return out(`Global\n       Protocols: +LLMNR +mDNS -DNSOverTLS DNSSEC=no/unsupported\nresolv.conf mode: stub\n\nLink 2 (${nics[0]??'eno1'})\n    Current Scopes: DNS\n         Protocols: +DefaultRoute\nCurrent DNS Server: ${h.dns??'-'}\n       DNS Servers: ${h.dns??'-'}${(devOf(b,d).net as Any)?.domain?`\n        DNS Domain: ${(devOf(b,d).net as Any).domain}`:''}`);}
 if((m=line.match(/^resolvectl\s+query\s+(\S+)$/))){const r=exec(b,`dig +short ${m[1]}`);const ip=r.output.trim().split('\n')[0];return out(ip&&isIp(ip)?`${m[1]}: ${ip}\n\n-- Information acquired via protocol DNS in 3.1ms.`:`${m[1]}: resolve call failed: '${m[1]}' not found`);}
 if((m=line.match(/^dig\s+@(\S+)\s+(\S+)(?:\s+(A|ANY))?(\s+\+short)?$/i))||(m=line.match(/^dig\s+(\S+)\s+@(\S+)(?:\s+(A))?(\s+\+short)?$/i))&&(m=[m[0],m[2],m[1],m[3],m[4]] as Any)){const [srv,nm,,short]=[m[1],m[2],m[3],m[4]];const r=exec(b,`nslookup ${nm} ${srv}`);const ip=r.output.split('\n').reverse().map(l=>l.match(/Address(?:es)?:\s*(\d+\.\d+\.\d+\.\d+)/)?.[1]).find(Boolean);
  if(short)return out(ip??'');if(/timed out|no servers/i.test(r.output))return out(`;; communications error to ${srv}#53: timed out\n;; no servers could be reached`);
  return out([`; <<>> DiG 9.18 <<>> @${srv} ${nm}`,`;; ->>HEADER<<- opcode: QUERY, status: ${ip?'NOERROR':'NXDOMAIN'}`,'',';; QUESTION SECTION:',`;${nm}.\t\t\tIN\tA`,...(ip?['',';; ANSWER SECTION:',`${nm}.\t\t300\tIN\tA\t${ip}`]:[]),'',`;; SERVER: ${srv}#53(${srv}) (UDP)`].join('\n'));}
 // ---- ip -d link show (bond / vlan details)
 if((m=line.match(/^ip\s+-d(?:etails)?\s+link\s+show(?:\s+(?:dev\s+)?(\S+))?$/))){const X=hx(devOf(b,d));const nm=m[1];const base=exec(b,`ip link show${nm?` ${nm}`:''}`).output.replace(/^ip: command not found.*$/m,'');
  const bond=X.bond;const v=nm?.match(/\.(\d+)$/);if(bond&&nm===bond.name)return out(`${base||`3: ${nm}: <BROADCAST,MULTICAST,MASTER,UP,LOWER_UP> mtu 1500 qdisc noqueue state UP`}\n    bond mode ${bond.mode} miimon 100 updelay 0 downdelay 0 lacp_rate slow xmit_hash_policy layer2`);
  if(v&&nm)return out(`${base||`4: ${nm}@${nm.split('.')[0]}: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500`}\n    vlan protocol 802.1Q id ${v[1]} <REORDER_HDR>`);
  return out(base||exec(b,'ip link').output);}
 // ---- NetworkManager
 if(/^nmcli\b/.test(line)&&!/\b(wifi|radio)\b|802-1x/.test(line))return nmcli(b,d,line,exec,nics,out); /* Wi-Fi and 802.1X stay with the existing handlers */
 // ---- netplan
 if(/^netplan\s+(apply|try|generate)$/.test(line))return netplanApply(b,d,exec,nics,out);
 if(/^netplan\s+get$/.test(line)){const y=Object.entries(files()).filter(([p])=>p.startsWith('/etc/netplan/')).map(([,t])=>t).join('\n');return out(y||'network:\n  version: 2');}
 return undefined;}

function applyIp(b:Board,d:Device,exec:Exec,dev:string,o:{addr?:string;gw?:string;dns?:string;method?:string}):{board:Board;errs:string[]}{let bb=b;const errs:string[]=[];const run=(l:string)=>{const r=exec(bb,l);bb=r.board;if(/Error|Cannot find|invalid|not found/i.test(r.output))errs.push(`${l}: ${r.output.split('\n')[0]}`);};
 if(o.method==='auto'||o.method==='dhcp'){run(`dhclient ${dev}`);}
 for(const a of (o.addr??'').split(/[,\s]+/).filter(Boolean))if(parseCidr(a))run(`ip addr add ${a} dev ${dev}`);
 if(o.gw)run(`ip route add default via ${o.gw}`);
 if(o.dns){const ns=o.dns.split(/[,\s;]+/).filter(isIp)[0];if(ns)bb=mut(bb,d,n=>{n.host={...(n.host??{mode:'static'}),dns:ns};});}
 return {board:bb,errs};}

function nmcli(b:Board,d:Device,line:string,exec:Exec,nics:string[],out:(o:string,bb?:Board)=>Out):Out{
 const tok=(line.match(/"[^"]*"|'[^']*'|\S+/g)??[]).map(t=>t.replace(/^["']|["']$/g,''));const X=hx(devOf(b,d));const cons:Record<string,Any>={...(X.nm??{})};
 const verb=(i:number,...w:string[])=>w.some(x=>x.startsWith(tok[i]??'\u0000')&&(tok[i]??'').length>=1);
 const save=(bb:Board,c:Record<string,Any>)=>mut(bb,d,n=>{const x=(n.hostExtra??={});x.nm=c;});
 const props=(arr:string[])=>{const p:Record<string,string>={};for(let i=0;i<arr.length;i+=2){let k=arr[i];const v=arr[i+1]??'';if(k==='ip4')k='ipv4.addresses';if(k==='gw4')k='ipv4.gateway';if(k==='dev')k='vlan.parent';if(k==='id')k='vlan.id';if(k==='mode')k='bond.mode';if(k==='master')k='connection.master';if(k==='slave-type')k='connection.slave-type';
   if(k.startsWith('+')){const kk=k.slice(1);p[kk]=p[kk]?`${p[kk]},${v}`:v;}else p[k]=v;}return p;};
 const devOfCon=(c:Any)=>c.props['connection.interface-name']??c.ifname;
 const activate=(bb:Board,name:string,c:Any):{board:Board;msg:string}=>{const t=c.type,ifn=devOfCon(c);let b2=bb;const errs:string[]=[];const run=(l:string)=>{const r=exec(b2,l);b2=r.board;if(/Error|Cannot find|invalid/i.test(r.output))errs.push(r.output.split('\n')[0]);};
  if(t==='vlan'){const par=c.props['vlan.parent'];const id=c.props['vlan.id'];if(!par||!id)return {board:bb,msg:'Error: Connection activation failed: vlan.parent and vlan.id are required.'};run(`ip link add link ${par} name ${par}.${id} type vlan id ${id}`);c.ifname=`${par}.${id}`;c.props['connection.interface-name']=`${par}.${id}`;}
  else if(t==='bond'||t==='team'){const opt=c.props['bond.options']??'';const md=(opt.match(/mode=([\w.-]+)/)?.[1])??c.props['bond.mode']??(t==='team'?(/lacp/.test(c.props['team.runner']??c.props['team.config']??'')?'802.3ad':'active-backup'):'balance-rr');run(`ip link add ${ifn} type bond mode ${md==='4'?'802.3ad':md==='1'?'active-backup':md}`);}
  else if(c.props['connection.master']){run(`ip link set ${ifn} master ${c.props['connection.master']}`);}
  if(!['bond-slave','team-slave'].includes(t)&&!c.props['connection.master']){const r=applyIp(b2,d,exec,ifn,{addr:c.props['ipv4.addresses'],gw:c.props['ipv4.gateway'],dns:c.props['ipv4.dns'],method:c.props['ipv4.method']});b2=r.board;errs.push(...r.errs);}
  run(`ip link set ${ifn} up`);
  return {board:b2,msg:errs.length?`Error: Connection activation failed: ${errs[0]}`:`Connection successfully activated (D-Bus active path: /org/freedesktop/NetworkManager/ActiveConnection/${Object.keys(cons).indexOf(name)+2})`};};
 // nmcli connection add type T con-name N ifname I [props…]
 if(tok[1]&&verb(1,'connection')&&verb(2,'add')){const ti=tok.indexOf('type');const t=tok[ti+1];if(!t)return out('Error: \'type\' argument is required.');
  const rest=tok.slice(3).filter((_,k,a)=>!(a[k]==='type'||a[k-1]==='type'));const p=props(rest);let name=p['con-name']??'';const ifn=p['ifname']??p['connection.interface-name'];delete p['con-name'];delete p['ifname'];
  const type=t==='ethernet'&&p['connection.master']?'ethernet':t==='802-3-ethernet'?'ethernet':t;if(!['ethernet','vlan','bond','team','bond-slave','team-slave'].includes(type))return out(`Error: invalid connection type '${t}'.`);
  if(type==='vlan'&&!p['vlan.parent'])return out('Error: \'dev\' (vlan.parent) is required for type vlan.');
  const iface=ifn??(type==='vlan'?`${p['vlan.parent']}.${p['vlan.id']}`:'');if(!iface)return out('Error: \'ifname\' argument is required.');
  if(['ethernet','bond-slave','team-slave'].includes(type)&&!nics.includes(iface))return out(`Error: Failed to add '${name||iface}' connection: device '${iface}' not found (this server's NICs: ${nics.join(', ')}).`);
  if(!name)name=type==='bond-slave'||type==='team-slave'?`${type}-${iface}`:`${type}-${iface}`;
  const c={type,ifname:iface,props:{...p,'connection.interface-name':iface}};cons[name]=c;let bb=save(b,cons);const act=activate(bb,name,c);bb=save(act.board,{...cons,[name]:{...c,active:!/^Error/.test(act.msg)}});
  return out(`Connection '${name}' (${hashUuid(name)}) successfully added.${/^Error/.test(act.msg)?`\n${act.msg}`:''}`,bb);}
 if(tok[1]&&verb(1,'connection')&&verb(2,'modify')){const name=tok[3];const c=cons[name]??Object.entries(cons).find(([,v])=>devOfCon(v)===name)?.[1];
  if(!c){if(nics.includes(name)){const nc={type:'ethernet',ifname:name,props:{'connection.interface-name':name,...props(tok.slice(4))}};return out('',save(b,{...cons,[name]:nc}));}return out(`Error: unknown connection '${name}'.`);}
  c.props={...c.props,...props(tok.slice(4))};return out('',save(b,cons));}
 if(tok[1]&&verb(1,'connection')&&verb(2,'up')){const name=tok[3]==='id'?tok[4]:tok[3];const c=cons[name]??Object.entries(cons).find(([,v])=>devOfCon(v)===name)?.[1];if(!c)return out(`Error: unknown connection '${name}'.`);const r=activate(b,name,c);c.active=!/^Error/.test(r.msg);return out(r.msg,save(r.board,cons));}
 if(tok[1]&&verb(1,'connection')&&(verb(2,'down')||verb(2,'delete'))){const name=tok[3];const c=cons[name];if(!c)return out(`Error: '${name}' is not an active connection.`);let bb=b;const ifn=devOfCon(c);
  for(const a of (c.props['ipv4.addresses']??'').split(',').filter(Boolean))bb=exec(bb,`ip addr del ${a} dev ${ifn}`).board;if(c.type==='vlan'||c.type==='bond'||c.type==='team')bb=exec(bb,`ip link del ${ifn}`).board;
  if(verb(2,'delete'))delete cons[name];else c.active=false;return out(verb(2,'delete')?`Connection '${name}' (${hashUuid(name)}) successfully deleted.`:`Connection '${name}' successfully deactivated.`,save(bb,cons));}
 if(tok[1]&&verb(1,'connection')&&(!tok[2]||verb(2,'show'))){if(tok[3]&&cons[tok[3]]){const c=cons[tok[3]];return out(Object.entries({'connection.id':tok[3],'connection.type':c.type==='ethernet'?'802-3-ethernet':c.type,...c.props}).map(([k,v])=>`${(k+':').padEnd(40)}${v||'--'}`).join('\n'));}
  return out(['NAME                UUID                                  TYPE      DEVICE',...Object.entries(cons).map(([n,c])=>`${n.padEnd(19)} ${hashUuid(n)}  ${(c.type==='ethernet'?'ethernet':c.type).padEnd(9)} ${c.active?devOfCon(c):'--'}`)].join('\n'));}
 if(tok[1]&&verb(1,'device')&&(!tok[2]||verb(2,'status'))){const act=new Map(Object.entries(cons).filter(([,c])=>c.active).map(([n,c])=>[devOfCon(c),n]));const devs=[...nics,...Object.values(cons).filter(c=>c.active&&['vlan','bond','team'].includes(c.type)).map(devOfCon)];
  return out(['DEVICE  TYPE      STATE                   CONNECTION',...devs.map(x=>`${String(x).padEnd(7)} ${(/\.\d+$/.test(x)?'vlan':/^(bond|team)/.test(x)?'bond':'ethernet').padEnd(9)} ${(act.has(x)?'connected':'disconnected').padEnd(23)} ${act.get(x)??'--'}`),'lo      loopback  connected (externally)  lo'].join('\n'));}
 if(tok[1]&&verb(1,'device')&&verb(2,'show')){return out(exec(b,`ip addr show${tok[3]?` ${tok[3]}`:''}`).output);}
 if(tok[1]&&verb(1,'general'))return out('STATE      CONNECTIVITY  WIFI-HW  WIFI     WWAN-HW  WWAN\nconnected  full          missing  enabled  missing  enabled');
 return out(`Error: argument '${tok[1]??''}' not understood. Try 'nmcli help' (connection add|modify|up|down|delete|show, device status|show).`);}
const hashUuid=(s:string)=>{let h=2166136261;for(const c of s)h=Math.imul(h^c.charCodeAt(0),16777619)>>>0;const x=(h.toString(16)+'0'.repeat(8)).slice(0,8);return `${x}-${x.slice(0,4)}-4${x.slice(1,4)}-8${x.slice(2,5)}-${x}${x.slice(0,4)}`;};

function netplanApply(b:Board,d:Device,exec:Exec,nics:string[],out:(o:string,bb?:Board)=>Out):Out{const fs=Object.entries(hx(devOf(b,d)).files??{}).filter(([p])=>/^\/etc\/netplan\/.*\.ya?ml$/.test(p)).sort();if(!fs.length)return out('');
 let cfg:Any;try{cfg=fs.map(([,t])=>yaml(String(t))).reduce((a,y)=>({network:{...(a.network??{}),...(y?.network??{})}}),{});}catch{return out('Error in network definition: invalid YAML');}
 const net=cfg.network??{};let bb=b;const errs:string[]=[];const run=(l:string)=>{const r=exec(bb,l);bb=r.board;if(/Error|Cannot find|invalid/i.test(r.output))errs.push(`${l}: ${r.output.split('\n')[0]}`);};
 const ipOf=(c:Any,dev:string)=>{const gw=c?.gateway4??(Array.isArray(c?.routes)?c.routes.find((r:Any)=>r?.to==='default'||r?.to==='0.0.0.0/0')?.via:undefined);const dns=Array.isArray(c?.nameservers?.addresses)?c.nameservers.addresses[0]:undefined;const r=applyIp(bb,d,exec,dev,{addr:Array.isArray(c?.addresses)?c.addresses.join(','):c?.addresses,gw,dns,method:c?.dhcp4?'dhcp':undefined});bb=r.board;errs.push(...r.errs);};
 for(const [dev,c] of Object.entries(net.ethernets??{}) as [string,Any][]){if(!nics.includes(dev)){errs.push(`${dev}: interface not found (this server's NICs: ${nics.join(', ')})`);continue;}ipOf(c,dev);}
 for(const [dev,c] of Object.entries(net.bonds??{}) as [string,Any][]){const md=c?.parameters?.mode??'balance-rr';run(`ip link add ${dev} type bond mode ${md}`);for(const m of (c?.interfaces??[]) as string[])run(`ip link set ${m} master ${dev}`);ipOf(c,dev);}
 for(const [dev,c] of Object.entries(net.vlans??{}) as [string,Any][]){if(!c?.link||!c?.id){errs.push(`${dev}: missing 'link' or 'id'`);continue;}const vd=`${c.link}.${c.id}`; /* the lab names 802.1Q sub-interfaces <parent>.<id> */run(`ip link add link ${c.link} name ${vd} type vlan id ${c.id}`);ipOf(c,vd);}
 return out(errs.length?errs.map(e=>`Error in network definition: ${e}`).join('\n'):'',bb);}
export {hostFw};
