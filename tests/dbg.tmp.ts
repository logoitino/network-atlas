import {dev,board,cli,host,show,newRt} from './enterprise-kit.ts';import {plugCable} from '../src/liveGuide.ts';const plug=(b:any,a:string,pa:string,z:string,pz:string,t:any)=>plugCable(b,{device:a,port:pa},{device:z,port:pz},t).board!;
const rt=newRt();let b=board([dev('switch','leaf','LEAF','c9500-48y4c'),...[1,2,3,4].map(k=>dev('server',`s${k}`,`S${k}`,'r760'))]);
for(const k of [1,2,3,4])b=plug(b,`s${k}`,'Fo1','leaf','Fo45','qsfp28-4x25g-dac');
const r=cli(b,'leaf',['configure terminal','ip routing',...[1,2,3,4].flatMap(k=>[`interface HundredGigE1/0/49/${k}`,'no switchport',`ip address 10.1.${k}.1 255.255.255.252`,'no shutdown','exit']),'end'],rt);b=r.b;
for(const k of [1,2,3,4]){const h=host(b,`s${k}`,[`ip addr add 10.1.${k}.2/30 dev ens3f0`,`ip route add default via 10.1.${k}.1`],rt);b=h.b;}
const x=rt.ping(b,'s1','10.1.4.2');console.log(x.output.join('\n'));console.log(x.events.filter((e:any)=>e.action==='drop').map((e:any)=>e.device+' '+e.reason).slice(0,4).join('\n'));console.log(show(b,'leaf','show ip route',rt).split('\n').filter(l=>/^[CL]/.test(l)).join('\n'));console.log(JSON.stringify(b.devices[0].portProfiles));
