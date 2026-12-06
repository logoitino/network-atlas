import {dev,board,show,link,newRt} from './enterprise-kit.ts';
const rt=newRt();let b=board([dev('switch','c','C','c9300-48p'),dev('switch','d','D','c9500-48y4c')]);b=link(b,'c','Te1/1/1','d','Twe1/0/1');
console.log(JSON.stringify(show(b,'c','show interfaces Te1/1/1 transceiver detail',rt).split('\n').slice(4,12)));
