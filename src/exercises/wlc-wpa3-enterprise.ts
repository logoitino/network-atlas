import type {Exercise} from './types.ts';
import {board,dev,wire,pass,fail,problems,reach,type ExerciseModule} from './kit.ts';

const M24='255.255.255.0';
export const exercise:Exercise={
 id:'wlc-wpa3-enterprise',title:'Layer-0 optical OCS cross-connect & WPA3-Enterprise wireless',level:'Advanced',track:'Services',minutes:20,
 summary:'Cross-connect dark fiber through a Polatis 7000n all-optical circuit switch (OCS-1) to bring up the campus fiber trunk, then authenticate EXEC-LAPTOP onto WPA3-Enterprise SSID CORP-WIFI via Cisco ISE.',
 concept:'A Layer-0 Optical Circuit Switch steers light beams directly across single-mode fibers (~1 dB loss). Above it, WPA3-Enterprise pairs 802.1X EAP credentials with RADIUS/ISE per-user authentication.',
 objectives:['Cross-connect OPT-1 ↔ OPT-2 on Polatis 7000n OCS-1 so the distribution-to-access fiber comes up','Provision EAP user jordan on ISE-AAA (cisco-sns-3615)','Associate EXEC-LAPTOP to WPA3-Enterprise SSID CORP-WIFI and ping the Catalyst 9800 WLC'],
 setup:()=>board([
  dev('wlc','switch','WLC-9800',129,180,{modelKey:'c9800-40',portProfiles:{Fo1:{mode:'trunk',allowed:[1,10]}},net:{vlans:{'10':'CORP'},svis:{'10':{ip:'10.30.10.1',mask:M24}},ipRouting:true}}),
  dev('ise','server','ISE-AAA',129,380,{modelKey:'cisco-sns-3615',net:{host:{mode:'static',ip:'10.30.10.5',mask:M24,gateway:'10.30.10.1'},services:{aaa:{enabled:true,radius:true,tacacs:true,clients:[{name:'AP-CORP1',ip:'10.30.10.20',key:'WifiRadius!99'}],users:[]}}}}),
  dev('dsw','switch','DIST-SW1',330,280,{modelKey:'c9300-48p',optics:{Fo2:'LR'},portProfiles:{Fo1:{mode:'trunk',allowed:[1,10]},Cu1:{mode:'access',vlan:10},Fo2:{mode:'trunk',allowed:[1,10]}},net:{vlans:{'10':'CORP'}}}),
  dev('ocs','router','OCS-1',518,280,{modelKey:'polatis-7000n',net:{ocsMap:{}} as never}),
  dev('asw','switch','IDF-SW1',705,280,{modelKey:'c9300-48p',optics:{Fo1:'LR'},portProfiles:{Fo1:{mode:'trunk',allowed:[1,10]},Cu1:{mode:'trunk',allowed:[1,10]}},net:{vlans:{'10':'CORP'},ifaces:{Cu1:{nativeVlan:10}}}}),
  dev('ap1','ap','AP-CORP1',863,280,{modelKey:'cw9166i',net:{host:{mode:'static',ip:'10.30.10.20',mask:M24,gateway:'10.30.10.1'},ssids:[{name:'CORP-WIFI',vlan:10,security:'wpa3-enterprise',radiusServer:'10.30.10.5',radiusSecret:'WifiRadius!99'}]}}),
  dev('lap','workstation','EXEC-LAPTOP',1007,280,{modelKey:'precision-5680',net:{host:{mode:'static',ip:'10.30.10.55',mask:M24,gateway:'10.30.10.1'}}}),
 ],[
  wire('w1','wlc','Fo1','dsw','Fo1','om4-lc-lc'),
  wire('w2','ise','Cu2','dsw','Cu1','cat6-ethernet'),
  wire('w3','dsw','Fo2','ocs','Fo1','os2-lc-lc'),
  wire('w4','ocs','Fo2','asw','Fo1','os2-lc-lc'),
  wire('w5','asw','Cu1','ap1','Cu1','cat6-ethernet'),
 ]),
 tasks:[
  {id:'ocs-xc',title:'Cross-connect optical ports OPT-1 and OPT-2 on Polatis 7000n OCS-1',
   why:'Until OPT-1 and OPT-2 are optically cross-connected in the beam-steering matrix, IDF-SW1 receives -40 dBm (LOS) from DIST-SW1.',
   check:({board:b})=>reach(b,'ap1','10.30.10.5')?pass():fail('Run connect OPT-1 OPT-2 on OCS-1 so light passes between DIST-SW1 and IDF-SW1.'),
   hint:'On OCS-1: connect OPT-1 OPT-2.',
   solution:[{device:'ocs',mode:'cli',lines:['connect OPT-1 OPT-2']}],
   focus:{device:'ocs'}},
  {id:'wpa3-ent',title:'Create EAP user jordan (password WifiExec!2026) on ISE-AAA and connect EXEC-LAPTOP to CORP-WIFI',
   why:'WPA3-Enterprise validates jordan’s 802.1X credentials against ISE-AAA over the newly lit optical trunk before admitting EXEC-LAPTOP onto VLAN 10.',
   check:({board:b})=>problems([
    !reach(b,'lap','10.30.10.1')&&'EXEC-LAPTOP is not yet associated to CORP-WIFI or cannot ping WLC-9800 (10.30.10.1).',
   ]),
   hint:'On ISE-AAA: configure terminal → ise user jordan password WifiExec!2026 vlan 10 priv 15 → end. On EXEC-LAPTOP: netsh wlan connect name=CORP-WIFI user=jordan password=WifiExec!2026.',
   solution:[
    {device:'ise',mode:'cli',lines:['configure terminal','ise user jordan password WifiExec!2026 vlan 10 priv 15','end']},
    {device:'lap',mode:'host',lines:['netsh wlan connect name=CORP-WIFI user=jordan password=WifiExec!2026']},
   ],
   focus:{device:'ise'}},
 ],
 debrief:'Light traversed Polatis OCS-1 at Layer 0, enabling AP-CORP1 to authenticate EXEC-LAPTOP against ISE-AAA with WPA3-Enterprise 802.1X and reach WLC-9800.',
};
export default {exercise} satisfies ExerciseModule;
