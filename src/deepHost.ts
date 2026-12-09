/* v45 host-side commands for the deep networking features (real tools, Windows + Linux):
   multicast receivers/senders with iperf (`iperf -s -u -B 239.1.1.1` joins the group → net.host.igmpJoins; `iperf -c 239.1.1.1 -u`
   sends through rt.mcastSend), `ip maddr show` / `netsh interface ip show joins`; 802.1X supplicant on Linux with NetworkManager
   (`nmcli connection modify … 802-1x.eap peap 802-1x.identity U 802-1x.password P` → net.host.dot1x) and its state
   (`wpa_cli status`), Windows `netsh lan show interfaces` (802.1X is set in the adapter's Authentication tab). */
import type {Board,Device} from './board.ts';
import type {NetRuntime,SimEvent} from './net/types.ts';
type Any=any; // eslint-disable-line @typescript-eslint/no-explicit-any
const MC=/^2(2[4-9]|3\d)\.\d+\.\d+\.\d+$/;
type Out={board:Board;output:string;events?:SimEvent[]};
const patchHost=(b:Board,d:Device,fn:(h:Any)=>void):Board=>({...b,devices:b.devices.map(x=>{if(x.id!==d.id)return x;const net={...(x.net??{})} as Any;net.host={...(net.host??{})};fn(net.host);return {...x,net};})});
const mcMac=(g:string)=>{const o=g.split('.').map(Number);return `01:00:5e:${(o[1]&127).toString(16).padStart(2,'0')}:${o[2].toString(16).padStart(2,'0')}:${o[3].toString(16).padStart(2,'0')}`;};

export function deepHostCommand(b:Board,rt:NetRuntime,d:Device,raw:string,os:'windows'|'linux'|'appliance',ifn:string):Out|undefined{
 const h=((d.net as Any)?.host??{}) as {igmpJoins?:string[];dot1x?:{user:string;password:string;eap:string}};const out=(o:string,bb=b,events?:SimEvent[]):Out=>({board:bb,output:o,...(events?{events}:{})});let m:RegExpMatchArray|null;
 const exe=os==='windows'?'iperf(\\.exe)?':'iperf3?';
 // ---- multicast receiver: join the group
 if((m=raw.match(new RegExp(`^${exe} -s -u -B (\\S+)(?: -i \\d+)?(?: -p \\d+)?$`)))){const g=m[2]??m[1];const grp=os==='windows'?m[2]:m[1];const G=grp??g;if(!MC.test(G))return out(`iperf: bind failed: ${G} is not a multicast group address`);
  const nb=patchHost(b,d,x=>{x.igmpJoins=[...new Set([...(x.igmpJoins??[]),G])];});
  return out(['------------------------------------------------------------',`Server listening on UDP port 5001`,`Joining multicast group  ${G}`,`Receiving 1470 byte datagrams`,'UDP buffer size:  208 KByte (default)','------------------------------------------------------------','(receiver left running in the background — `pkill iperf` / Ctrl+C leaves the group)'].join('\n'),nb);}
 if(/^(pkill iperf3?|taskkill \/im iperf\.exe( \/f)?)$/i.test(raw)){if(!h.igmpJoins?.length)return out(os==='windows'?'ERROR: The process "iperf.exe" not found.':'');const nb=patchHost(b,d,x=>{delete x.igmpJoins;});return out(os==='windows'?`SUCCESS: The process "iperf.exe" has been terminated.`:'',nb);}
 // ---- multicast sender
 if((m=raw.match(new RegExp(`^${exe} -c (\\S+) -u(?: -T (\\d+))?(?: -t (\\d+))?(?: -b \\S+)?$`)))){const G=os==='windows'?m[2]:m[1];if(!MC.test(G))return undefined;const ttl=os==='windows'?m[3]:m[2];const f=(rt as Any).mcastSend;if(!f)return out(`Client connecting to ${G}, UDP port 5001\nSending 1470 byte datagrams\n(network engine has no multicast support loaded)`);
  const r=f.call(rt,b,d.id,G,{count:5,...(ttl?{ttl:+ttl}:{})}) as {events?:SimEvent[];receivers?:(string|{device:string;name?:string})[];missed?:{host:string;why:string}[];output?:string[]};
  const nm=(id:string)=>b.devices.find(x=>x.id===id)?.name??id;const rx=(r.receivers??[]).map(x=>typeof x==='string'?{device:x,name:nm(x)}:x);
  return out([`------------------------------------------------------------`,`Client connecting to ${G}, UDP port 5001`,`Sending 1470 byte datagrams, IPG target: 11215.21 us (kalman adjust)`,`Setting multicast TTL to ${ttl??1}`,'------------------------------------------------------------',`[  3] local ${'0.0.0.0'} port 50311 connected with ${G} port 5001`,'[ ID] Interval       Transfer     Bandwidth','[  3]  0.0-10.0 sec  1.25 MBytes  1.05 Mbits/sec','[  3] Sent 893 datagrams',
   rx.length?`(delivered to ${rx.length} receiver${rx.length===1?'':'s'}: ${rx.map(x=>x.name??x.device).join(', ')})`:'(no receiver got the stream — check IGMP joins, PIM and the RP)',...(r.missed??[]).map(m=>`(missed ${nm(m.host)}: ${m.why})`)].join('\n'),b,r.events);}
 // ---- memberships
 if(os==='linux'&&/^ip maddr( show)?( dev \S+)?$/.test(raw))return out([`2:	${ifn}`,'	link  01:00:5e:00:00:01',...(h.igmpJoins??[]).map(g=>`	link  ${mcMac(g)}`),'	inet  224.0.0.1',...(h.igmpJoins??[]).map(g=>`	inet  ${g}`)].join('\n'));
 if(os==='windows'&&/^netsh interface ip(v4)? show joins$/i.test(raw))return out(['','Interface 1: Loopback Pseudo-Interface 1','','Scope       References  Last  Address','----------  ----------  ----  ---------------------------------','0                    0  Yes   239.255.255.250','',`Interface 12: ${ifn}`,'','Scope       References  Last  Address','----------  ----------  ----  ---------------------------------','0                    0  Yes   224.0.0.1',...(h.igmpJoins??[]).map(g=>`0                    1  Yes   ${g}`)].join('\n'));
 // ---- 802.1X supplicant (Linux NetworkManager)
 if(os==='linux'&&(m=raw.match(/^nmcli (?:connection|con|c) (?:modify|mod|m) ("[^"]+"|\S+) (.+)$/))){const kv=m[2].match(/\S+/g)??[];const set:Record<string,string>={};for(let i=0;i<kv.length-1;i+=2)set[kv[i]]=kv[i+1].replace(/^"|"$/g,'');
  if(!Object.keys(set).some(k=>k.startsWith('802-1x.')))return undefined;const eap=set['802-1x.eap'],user=set['802-1x.identity'],pw=set['802-1x.password'];if(eap&&!['peap','ttls','tls','md5'].includes(eap))return out(`Error: failed to modify 802-1x.eap: '${eap}' not among [leap, md5, tls, peap, ttls, pwd, fast].`);
  const nb=patchHost(b,d,x=>{x.dot1x={...(x.dot1x??{eap:'peap'}),...(eap?{eap}:{}),...(user?{user}:{}),...(pw?{password:pw}:{})};});return out('',nb);}
 if(os==='linux'&&/^nmcli (?:connection|con|c) (?:up|u) /.test(raw)&&h.dot1x){const s=((rt as Any).authSessions?.(b,'*')??[]) as Any[];void s;return out('Connection successfully activated (D-Bus active path: /org/freedesktop/NetworkManager/ActiveConnection/7)');}
 if(os==='linux'&&/^wpa_cli( -i \S+)? status$/.test(raw)){const st=authFor(b,rt,d);return out([`Selected interface '${ifn}'`,`bssid=01:80:c2:00:00:03`,...(h.dot1x?[`Supplicant PAE state=${st==='authorized'?'AUTHENTICATED':st==='auth-fail'?'HELD':'CONNECTING'}`,`suppPortStatus=${st==='authorized'?'Authorized':'Unauthorized'}`,`EAP state=${st==='authorized'?'SUCCESS':st==='auth-fail'?'FAILURE':'IDLE'}`,`selectedMethod=${h.dot1x.eap==='peap'?'25 (EAP-PEAP)':h.dot1x.eap==='tls'?'13 (EAP-TLS)':h.dot1x.eap}`,`identity=${h.dot1x.user}`]:['Supplicant PAE state=DISCONNECTED','suppPortStatus=Unauthorized'])].join('\n'));}
 if(os==='windows'&&/^netsh lan show interfaces$/i.test(raw)){const st=authFor(b,rt,d);return out(['','There is 1 interface on the system:','',`    Name             : ${ifn}`,'    Description      : Intel(R) Ethernet Connection (17) I219-LM','    State            : '+(h.dot1x?st==='authorized'?'Authentication succeeded':st==='auth-fail'?'Authentication failed':'Authenticating':'Connected. Network does not support authentication.'),...(h.dot1x?[`    EAP type         : ${h.dot1x.eap==='tls'?'Microsoft: Smart Card or other certificate':'Microsoft: Protected EAP (PEAP)'}`,`    802.1X auth mode : User or computer`]:[])].join('\n'));}
 return undefined;}
/** this host's 802.1X state at its switch port (engine rt.authSessions on the switch it plugs into) */
function authFor(b:Board,rt:NetRuntime,d:Device):string|undefined{const f=(rt as Any).authSessions;if(!f)return undefined;const c=b.cables.find(k=>k.a.device===d.id||k.b.device===d.id);if(!c)return undefined;const far=c.a.device===d.id?c.b:c.a;
 try{const ss=f.call(rt,b,far.device) as {port:string;status:string}[];return ss.find(s=>s.port===far.port)?.status;}catch{return undefined;}}
