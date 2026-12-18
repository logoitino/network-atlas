/* A ready-to-use sample floor so the tools can be learned before uploading a real drawing: a 60 × 40 m office floor
   drawn at 20 px per metre, already calibrated, with rooms, walls, a telecom room and a few outlets placed. */
import type {Markup,PlanPt,PlanSheet,RoomKind} from './types.ts';

const R=(x:number,y:number,w:number,h:number):PlanPt[]=>[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
export const SAMPLE_PX_PER_M=20;

export function sampleSheet(id='sample',floor=1):PlanSheet{
 const k=20,m:Markup[]=[];let n=0;const nid=()=>`s${++n}`;
 const room=(name:string,roomKind:RoomKind,x:number,y:number,w:number,h:number)=>m.push({id:nid(),kind:'room',layer:'architecture',name,roomKind,pts:R(x*k,y*k,w*k,h*k)});
 // exterior shell + corridor spine (metres)
 room('Open office','office',2,2,34,20);room('Conference','room',38,2,20,12);room('Office 1','office',38,16,10,6);room('Office 2','office',48,16,10,6);
 room('Corridor','hall',2,24,56,4);room('Lobby','lobby',2,30,18,8);room('Break room','room',22,30,14,8);room('Restrooms','restroom',38,30,10,8);room('IDF 1','closet',50,30,8,8);
 const wall=(x1:number,y1:number,x2:number,y2:number,material:'concrete'|'drywall'|'glass'='drywall')=>m.push({id:nid(),kind:'wall',layer:'architecture',material,pts:[{x:x1*k,y:y1*k},{x:x2*k,y:y2*k}]});
 wall(1,1,59,1,'concrete');wall(59,1,59,39,'concrete');wall(59,39,1,39,'concrete');wall(1,39,1,1,'concrete');
 wall(37,1,37,23);wall(37,15,59,15,'glass');wall(1,23,59,23);wall(1,29,59,29);wall(21,29,21,39);wall(37,29,37,39);wall(49,29,49,39,'concrete');wall(48,15,48,23);
 const stamp=(symbol:Extract<Markup,{kind:'symbol'}>['symbol'],x:number,y:number,label?:string)=>m.push({id:nid(),kind:'symbol',layer:'telecom',symbol,at:{x:x*k,y:y*k},...(label?{label}:{})});
 stamp('tr',54,34,'TR1');
 for(const [x,y] of [[6,6],[14,6],[22,6],[30,6],[6,16],[14,16],[22,16],[30,16]])stamp('data-drop',x,y);
 stamp('data-drop',43,19);stamp('data-drop',53,19);stamp('data-drop',48,4);stamp('phone',40,12);
 stamp('wap',12,11);stamp('wap',28,11);stamp('wap',48,8);stamp('wap',30,26);
 stamp('camera',4,36);stamp('camera',56,26);stamp('card-reader',19,31);
 m.push({id:nid(),kind:'pathway',layer:'telecom',pathway:'tray',pts:[{x:4*k,y:26*k},{x:54*k,y:26*k},{x:54*k,y:30*k}]});
 m.push({id:nid(),kind:'text',layer:'review',at:{x:3*k,y:41*k},text:'Sample floor — upload your own drawing with Add sheet.'});
 return {id,name:'Sample office floor',floor,widthPx:60*k,heightPx:42*k,ceilingM:2.7,
  scale:{a:{x:1*k,y:1*k},b:{x:59*k,y:1*k},lengthM:58,pxPerM:k},markups:m};
}
