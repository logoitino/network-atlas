/* Permanent full-catalog CLI execution health test across ALL 174+ device models and ALL 17 OS/host flavors:
   1. Every quick-command offered by vendorQuickCommands() and quickCommands() executes cleanly with zero parser errors
      on every single model in PANEL_MODELS + SPECS.
   2. Everyday network-engineering commands (show version, interfaces, routes, logs, admins, optics, diagnostics, host tools)
      execute cleanly on every vendor OS flavor (IOS, NX-OS, EOS, Junos, AOS-CX, FortiOS, PAN-OS, FTD, NVUE, NVOS, FBOSS,
      Opengear, UniFi, Meraki, Cisco/Aruba APs, Windows & Linux hosts). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {blank,make,type Device} from '../src/board.ts';
import {PANEL_MODELS} from '../src/panels.ts';
import {SPECS} from '../src/specs/index.ts';
import {flavorOf} from '../src/cli/common.ts';
import {consoleStartCli,cliPrompt,runLiveCli,vendorQuickCommands} from '../src/manage.ts';
import {quickCommands} from '../src/ui/quickCommands.ts';
import {createNetRuntime} from '../src/net/engine.ts';

const ERR=/% ?(Invalid|Incomplete|Ambiguous|Unknown|Parse error)|Unknown command|unknown command|Syntax error|command parse error|not recognized|not supported|Invalid syntax|^\s*error:|command not found|: not found\b/im;

const guessKind=(k:string):Device['kind']=>{
 const s=(SPECS as Record<string,{kind?:Device['kind']}>)[k];
 if(s?.kind)return s.kind;
 if(/^(cat6|fhd-|mpo-|hcm-|pon-splitter|polatis|fap-ose)/.test(k))return 'patch';
 if(/^(pdu|orv3-|gb300-power)/.test(k))return 'power';
 if(/^(pa-|fortigate|fpr-|srx|mx68|udm|ucg|udr|ux7|archer)/.test(k))return 'firewall';
 if(/^(c8|isr|asr|mx|ptx|cisco-8808|nokia|ciena)/.test(k))return 'router';
 if(/^(r660|r760|dl380|yosemite|tioga|grand-teton|bryce|gb300-compute|unvr)/.test(k))return 'server';
 if(/^(optiplex|precision|macbook|laptop|pc|g5-)/.test(k))return 'workstation';
 if(/^(cw|ap-|u6-|u7-|fap-)/.test(k))return 'ap';
 if(/^(cp-)/.test(k))return 'phone';
 return 'switch';
};

test('every model in PANEL_MODELS + SPECS executes all offered quick-commands cleanly with zero CLI errors',()=>{
 const rt=createNetRuntime();
 const keys=[...new Set([...PANEL_MODELS,...Object.keys(SPECS)])].sort();
 assert.ok(keys.length>=150,`expected full catalog (>=150 models), got ${keys.length}`);
 const bad:string[]=[];
 for(const k of keys){
  const kind=guessKind(k);
  const d={...make(kind,0),id:'d1',name:'DEV1',modelKey:k};
  const fl=flavorOf(d);
  const b={...blank(),devices:[d]};
  let s=consoleStartCli(d);
  if(s.setup)s=runLiveCli(b,'d1',s,'no',rt).session;
  if(fl!=='none'&&fl!=='webui')assert.ok(cliPrompt(d,s).length>0,`empty prompt for ${k} (${fl})`);
  const qs=[...(vendorQuickCommands(fl,d)??[]),...(quickCommands(d)??[])];
  const seen=new Set<string>();
  for(const q of qs){
   if(!q.cmd||seen.has(q.cmd))continue;
   seen.add(q.cmd);
   let ss=s,bb=b;
   if(ss.mode==='user'&&(fl==='ios'||fl==='eos')){const en=runLiveCli(bb,'d1',ss,'enable',rt);bb=en.board;ss=en.session;}
   const r=runLiveCli(bb,'d1',ss,q.cmd,rt);
   if(ERR.test(r.output))bad.push(`${k} (${fl}) "${q.cmd}" -> ${r.output.split('\n')[0]}`);
  }
 }
 assert.deepEqual(bad,[],`Quick-command failures:\n${bad.join('\n')}`);
});

test('everyday network-engineering commands succeed across all 17 vendor OS & host flavors',()=>{
 const rt=createNetRuntime();
 const cases:[string,Device['kind'],string,string[]][]=[
  ['ios','switch','c9300-48p',['show version','show ip interface brief','show interfaces status','show vlan brief','show ip route','show mac address-table','show lldp neighbors','show logging','show logging last 10','show running-config']],
  ['nxos','switch','nexus-9336c-fx2',['show version','show interface brief','show vlan brief','show ip route','show logging last 20','show feature','show environment']],
  ['eos','switch','arista-7050cx3-32s',['show version','show interfaces status','show vlan','show ip route','show logging last 20','show environment all','show management ssh']],
  ['junos','switch','ex4300-48p',['show version','show interfaces terse','show vlans','show route','show ethernet-switching table','show chassis alarms']],
  ['aruba','switch','cx6300m-48p',['show version','show interface brief','show vlan','show ip route','show mac-address-table','show lldp neighbor-info','show environment']],
  ['fortios','firewall','fortigate-100f',['get system status','get system interface physical','get router info routing-table all','get system admin','diagnose hardware sysinfo memory','diagnose sys session stat','show full-configuration']],
  ['panos','firewall','pa-3220',['show system info','show interface all','show routing route','show admins all','show running security-policy','show running nat-policy','show config running','show system environmentals']],
  ['ftd','firewall','fpr-1140',['show version','show interface ip brief','show route','show nat','show conn','show ssh-access-list','show https-access-list','help']],
  ['nvue','switch','sn5600',['nv show system','nv show system version','nv show platform','nv show interface','nv show mlag','nv show bridge domain br_default mac-table','nv config diff']],
  ['nvos','switch','q3400',['nv show system','nv show system version','nv show platform','nv show interface','nv show ib sm','help']],
  ['sonic','switch','wedge400',['show version','show platform summary','show interfaces status','show ip interfaces','show ip route','show lldp table','show interfaces transceiver eeprom']],
  ['iosxr','router','asr9902',['show version','show platform','show ipv4 interface brief','show interfaces brief','show route','show lldp neighbors','show running-config']],
  ['ciena','switch','ciena-8112',['software show','chassis show','port show','xcvr show','rib show','fds show']],
  ['nodegrid','server','zpe-nodegrid-t48r',['show /system/about/','show /settings/devices/','show /settings/network_connections/','help']],
  ['opengear','switch','opengear-cm8148',['ogcli get ports','ogcli get physifs','help']],
  ['unifi','switch','usw-pro-24-poe',['info','swctrl port show','swctrl poe show','help']],
  ['meraki','switch','ms120-48lp',['show status','help']],
  ['ap-cisco','ap','cw9166i',['show version','show capwap client rcb','show summary','show clients','show radio','show ssid','help']],
  ['ap-aruba','ap','ap-635',['show version','show aps','show network','show summary','show clients','show radio','help']],
  ['host-win','workstation','optiplex-7010t',['ipconfig /all','arp -a','route print','netstat -an','hostname','whoami','systeminfo','help']],
  ['host-lin','server','r660',['ip -br addr','ss -tuln','hostname','uname -a','help']],
 ];
 const bad:string[]=[];
 for(const [tag,kind,modelKey,cmds] of cases){
  const d={...make(kind,0),id:'d1',name:'DEV1',modelKey};
  const b={...blank(),devices:[d]};
  let s=consoleStartCli(d);
  if(s.setup)s=runLiveCli(b,'d1',s,'no',rt).session;
  if(s.mode==='user'&&(tag==='ios'||tag==='eos'||tag==='ap-cisco'))s=runLiveCli(b,'d1',s,'enable',rt).session;
  for(const cmd of cmds){
   const r=runLiveCli(b,'d1',s,cmd,rt);
   if(ERR.test(r.output)||!r.output.trim())bad.push(`${tag} (${modelKey}) "${cmd}" -> ${(r.output||'<EMPTY>').split('\n')[0]}`);
  }
 }
 assert.deepEqual(bad,[],`Flavor command gaps:\n${bad.join('\n')}`);
});
