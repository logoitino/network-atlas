import type {Exercise} from './types.ts';
import {board,dev,host,wire,pass,fail,problems,runCfg,reach,type ExerciseModule} from './kit.ts';
import {createNetRuntime} from '../net/engine.ts';
import type {Board} from '../board.ts';
const P30='255.255.255.252',LAN='255.255.255.0',NIM={modules:[{slot:'NIM1',model:'NIM-2T',installed:true}]};
const ser=(b:Board,id:string)=>createNetRuntime().serialInfo?.(b,id,'Se1');
/** requires: the IOS CLI to resolve Serial0/<bay>/<port> on a NIM-2T (cliName gives "Ethernet6" for Se1; `interface Serial0/1/0` is refused) and `show controllers serial`. */
export const exercise:Exercise={
 id:'ppp-chap',title:'Serial WAN with PPP and CHAP',level:'Core',track:'Routing',minutes:15,
 summary:'Branch R1 and HQ R2 are joined by a back-to-back serial cable on their NIM-2T modules. R2 holds the DCE end. Bring the link up with PPP and authenticate both sides with CHAP.',
 concept:'On a serial link the DCE end supplies the clock. PPP adds authentication: with CHAP each router proves it knows the shared secret for the other\'s hostname without sending it.',
 objectives:['Set the clock rate on the DCE end','Change the encapsulation from HDLC to PPP on both ends','Authenticate with CHAP (username = peer hostname, same secret)'],
 setup:()=>board([dev('r1','router','R1',320,200,{modelKey:'c8300-2n2s-4t2x' as never,hw:NIM,net:{ifaces:{Se1:{ip:'10.0.12.1',mask:P30},Cu1:{ip:'192.168.1.1',mask:LAN}},routes:[{prefix:'0.0.0.0',mask:'0.0.0.0',nextHop:'10.0.12.2'}]}} as never),
  dev('r2','router','R2',820,200,{modelKey:'c8300-2n2s-4t2x' as never,hw:NIM,net:{ifaces:{Se1:{ip:'10.0.12.2',mask:P30},Cu1:{ip:'192.168.2.1',mask:LAN}},routes:[{prefix:'192.168.1.0',mask:LAN,nextHop:'10.0.12.1'}]}} as never),
  host('pc1','PC1',260,440,'192.168.1.11',LAN,'192.168.1.1'),host('pc2','PC2',880,440,'192.168.2.11',LAN,'192.168.2.1')],
  [wire('s','r1','Se1','r2','Se1','serial-v35'),wire('l1','pc1','Cu1','r1','Cu1','cat6-ethernet'),wire('l2','pc2','Cu1','r2','Cu1','cat6-ethernet')]),
 tasks:[
  {id:'clock',title:'On R2 (DCE), set clock rate 64000 on Serial0/1/0',why:'Without a clock from the DCE the line protocol never comes up.',
   check:({board:b})=>/^ clock rate 64000/m.test(runCfg(b,'r2'))?pass():fail(`R2 Serial0/1/0 has no clock rate — ${ser(b,'r2')?.reason??'line protocol down'}.`),
   hint:'interface Serial0/1/0 → clock rate 64000 (show controllers serial 0/1/0 tells you which end is the DCE).',solution:[{device:'r2',mode:'cli',lines:['configure terminal','interface Serial0/1/0','clock rate 64000','end','show controllers serial 0/1/0']}],focus:{device:'r2',port:'Se1'}},
  {id:'ppp',title:'Change both serial interfaces to encapsulation ppp',why:'Both ends must speak the same encapsulation: HDLC on one side and PPP on the other keeps the line protocol down.',
   check:({board:b})=>problems(['r1','r2'].map(r=>!/^ encapsulation ppp/m.test(runCfg(b,r))&&`${r.toUpperCase()} Serial0/1/0 is still HDLC.`)),
   hint:'interface Serial0/1/0 → encapsulation ppp, on R1 and R2.',solution:[{device:'r1',mode:'cli',lines:['configure terminal','interface Serial0/1/0','encapsulation ppp','end']},{device:'r2',mode:'cli',lines:['configure terminal','interface Serial0/1/0','encapsulation ppp','end']}],focus:{device:'r1',port:'Se1'}},
  {id:'chap',title:'Authenticate with CHAP: username = the other router\'s hostname, secret Str0ng!Lab',why:'CHAP hashes a challenge with the shared secret, so the secret never crosses the wire.',
   check:({board:b})=>{const r=ser(b,'r1');return problems([...['r1','r2'].map(x=>!/^ ppp authentication chap/m.test(runCfg(b,x))&&`${x.toUpperCase()} does not require CHAP.`),!reach(b,'pc1','192.168.2.11')&&`PC1 cannot reach PC2 — ${r?.reason??'link down'}.`]);},
   hint:'R1: username R2 secret Str0ng!Lab; R2: username R1 secret Str0ng!Lab; both: interface Serial0/1/0 → ppp authentication chap.',
   solution:[{device:'r1',mode:'cli',lines:['configure terminal','username R2 secret Str0ng!Lab','interface Serial0/1/0','ppp authentication chap','end']},{device:'r2',mode:'cli',lines:['configure terminal','username R1 secret Str0ng!Lab','interface Serial0/1/0','ppp authentication chap','end','show interfaces Serial0/1/0']}],focus:{device:'r2',port:'Se1'}},
 ],
 debrief:'The serial link is clocked by R2, runs PPP and both ends authenticate with CHAP: PC1 reaches PC2 across the WAN.',
};
export default {exercise} satisfies ExerciseModule;
