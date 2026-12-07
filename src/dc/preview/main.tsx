/* Private DC preview harness (not part of the app build): ?mode=floor | 3d | floor400 | 3d400, &pr=<pixel ratio> */
import '../../cabling.ts';
import '../dc.css';
import {useState} from 'react';
import {createRoot} from 'react-dom/client';
import {blank,make,type Board} from '../../board.ts';
import {addDcSite} from '../model.ts';
import {DcFloor} from '../DcFloor.tsx';
import {DcHall3D} from '../DcHall3D.tsx';
const q=new URLSearchParams(location.search),mode=q.get('mode')??'floor',big=mode.endsWith('400'),pr=q.get('pr');
const r=addDcSite(blank(),'DC',big?{halls:2,rowsPerHall:10,racksPerRow:20,kWPerRack:8}:{rowsPerHall:4,racksPerRow:10,kWPerRack:8});
for(let i=0;i<Math.min(40,r.board.racks.length);i++)for(let k=0;k<8;k++)r.board.devices.push({...make('server',k),id:`d${i}-${k}`,name:`d${i}-${k}`,rack:r.board.racks[i].id,unit:1+k*2});
function App(){const [b,setB]=useState<Board>(r.board);
 return <div style={{position:'absolute',inset:0}}>{mode.startsWith('3d')?<DcHall3D board={b} siteId={r.siteId} fixedPixelRatio={pr?Number(pr):undefined}/>:<DcFloor board={b} siteId={r.siteId} onChange={nb=>setB(nb)} onOpenRack={()=>{}} onOpenDevice={()=>{}}/>}</div>;}
createRoot(document.getElementById('root')!).render(<App/>);
