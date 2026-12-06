/* Stand-alone harness for the world view (visual checks): /src/world/demo.html?n=3&view=3d */
import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {blank,type Board} from '../board.ts';
import {planNetwork,defaultRequest} from '../planner/index.ts';
import {importAsSite,layoutWorld,updateSite} from './sites.ts';
import WorldView from './WorldView.tsx';
import './world.css';

const q=new URLSearchParams(location.search);
function demoWorld():Board{
 let b=blank();if(q.get('empty'))return b;const homes=Number(q.get('homes')??3);
 const home=planNetwork(defaultRequest('home')).board;
 for(let i=0;i<homes;i++)b=importAsSite(b,home,'home');
 b=importAsSite(b,planNetwork(defaultRequest('small-business')).board,'small-business');
 b=importAsSite(b,planNetwork(defaultRequest('commercial')).board,'commercial');
 if(q.get('ent')!=='0')b=importAsSite(b,planNetwork(defaultRequest('enterprise')).board,'enterprise');
 if(q.get('dc')!=='0')b=importAsSite(b,planNetwork(defaultRequest('data-center')).board,'datacenter');
 b=layoutWorld(b);
 const c=b.sites!.find(s=>s.kind==='commercial');if(c)b=updateSite(b,c.id,{floors:c.floors??6});
 return b;
}
function App(){
 const [b,setB]=useState<Board>(demoWorld);const [log,setLog]=useState('');
 return <div style={{height:'100vh',display:'flex',flexDirection:'column'}}>
  <div style={{flex:1,minHeight:0}}><WorldView board={b} initial3D={q.get('view')==='3d'} onChange={(nb,m)=>{setB(nb);setLog(m);}} onOpenDevice={id=>setLog('open device '+id)} onOpenSite={id=>setLog('open site '+id)} health={id=>id.startsWith('bldg')?'warn':id.startsWith('dc')?'bad':'ok'} healthDetail={id=>id.startsWith('dc')?['rsw001: 2 server links down','No route to 8.8.8.8 from the fabric','PSU 2 failed on fsw003','extra']:id.startsWith('bldg')?['AP-3 has no DHCP lease']:[]}/></div>
  <div id="demo-log" style={{font:'11px monospace',padding:'2px 8px',background:'#fff'}}>{log}</div>
 </div>;
}
(window as unknown as {__demoReady?:boolean}).__demoReady=true;
createRoot(document.getElementById('root')!).render(<App/>);
