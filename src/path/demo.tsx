/* Stand-alone harness for the path inspector (visual checks): /src/path/demo.html?tier=commercial&from=AP-1&long=1 */
import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import type {Board} from '../board.ts';
import {planNetwork,defaultRequest,type NetworkTier} from '../planner/index.ts';
import {setCableLength} from './lengths.ts';
import PathInspector from './PathInspector.tsx';
import LinkTable from './LinkTable.tsx';

const q=new URLSearchParams(location.search);
function demo():{b:Board;from?:string}{
 let b=planNetwork(defaultRequest((q.get('tier')??'commercial') as NetworkTier)).board;
 const from=b.devices.find(d=>d.name===(q.get('from')??''))??b.devices.find(d=>d.kind==='workstation')??b.devices.find(d=>d.kind==='server');
 if(q.get('long')&&from){const c=b.cables.find(x=>x.a.device===from.id||x.b.device===from.id);if(c)b=setCableLength(b,c.id,Number(q.get('long')));}
 if(q.get('uplink')&&from){const sw=b.cables.find(x=>x.a.device===from.id||x.b.device===from.id);const swId=sw?(sw.a.device===from.id?sw.b.device:sw.a.device):'';const up=b.cables.find(x=>(x.a.device===swId||x.b.device===swId)&&x.media==='fiber');if(up)b=setCableLength(b,up.id,Number(q.get('uplink')));}
 return {b,from:from?.id};
}
function App(){
 const [{b,from}]=useState(demo);const [board,setB]=useState(b);const [log,setLog]=useState('');
 return <div style={{height:'100vh',display:'flex'}}>
  <div style={{flex:1}}/>
  <div style={{width:Number(q.get('w')??1040),height:'100%'}}>{q.get('view')==='table'?<LinkTable board={board} onFocus={id=>setLog('focus '+id)}/>:<PathInspector board={board} fromId={from} onChange={(nb,m)=>{setB(nb);setLog(m);}} onFocus={id=>setLog('focus '+id)} onClose={()=>setLog('close')}/>}</div>
  <div id="demo-log" style={{position:'fixed',left:8,bottom:8,font:'11px monospace'}}>{log}</div>
 </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
(window as unknown as {__demoReady?:boolean}).__demoReady=true;
