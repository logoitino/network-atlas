/* Dev-only harness for screenshots: /src/dc/preview/index.html?mode=floor|3d|setup|planner */
import '../../cabling.ts'; // load before service.ts: cabling.ts <-> service.ts import cycle (not DC code)
import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import {blank,make,type Board} from '../../board.ts';
import {addDcSite,adoptBoardRacks,allSlots,readDc,dcSite,withDc,ensureDc} from '../model.ts';
import {DcFloor} from '../DcFloor.tsx';
import {addAiRow} from '../liquid.ts';
import {DcHall3D} from '../DcHall3D.tsx';
import {FacilityPanel} from '../DcFacility.tsx';
import {LAB_PRESETS} from '../../labs.ts';
import '../dc.css';
import {planNetwork} from '../../planner/index.ts';
import {defaultRequest} from '../../planner/types.ts';
const q=new URLSearchParams(location.search),mode=q.get('mode')??'floor';
function seed():{board:Board;siteId:string}{
 if(mode==='planner'){const b=planNetwork(defaultRequest('data-center')).board;const r=addDcSite(b,'Prineville F16 pod',{rowsPerHall:1,racksPerRow:1,maxBoardRacks:0,rackModel:'ocp-orv3',kWPerRack:12,coolingType:'crah-slab'});return {board:adoptBoardRacks(r.board,r.siteId),siteId:r.siteId};}
 if(mode==='pod'){const b=planNetwork(defaultRequest('data-center')).board;return {board:ensureDc({...b,sites:[{id:'dc1',name:'Pod',kind:'datacenter',x:0,y:0,w:120,h:80}]},'dc1',{halls:2,rowsPerHall:4,racksPerRow:10,kWPerRack:17,redundancy:'N+1'}),siteId:'dc1'};}
 if(mode==='ai'){let {board,siteId}=addDcSite(blank(),'AI campus DC1',{rowsPerHall:2,racksPerRow:8,kWPerRack:10,containment:'hot',redundancy:'2N',coolingType:'crah-slab'});
  for(let i=0;i<8;i++){const rk=board.racks[i].id;for(let u=1;u<=20;u+=2)board.devices.push({...make('server',u),id:`s${i}-${u}`,name:`srv-${i}-${u}`,rack:rk,unit:u});}
  board=addAiRow(board,siteId,'hall-1',{count:6});return {board,siteId};}
 if(mode==='setup')return {board:blank(),siteId:'new-dc'};
 if(mode==='floor400'||mode==='3d400'){let {board,siteId}=addDcSite(blank(),'Hyperscale DC',{halls:2,rowsPerHall:10,racksPerRow:20,kWPerRack:8,containment:'hot',redundancy:'2N'});for(let i=0;i<48;i++){const rk=board.racks[i].id;for(let u=1;u<=24;u+=2)board.devices.push({...make('server',u),id:`s${i}-${u}`,name:`srv-${i}-${u}`,rack:rk,unit:u});}return {board,siteId};}
 if(mode==='3draised'){let {board,siteId}=addDcSite(blank(),'Raised-floor DC',{rowsPerHall:4,racksPerRow:8,kWPerRack:8,containment:'cold',coolingType:'crah-raised-floor',redundancy:'N+1'});for(let i=0;i<16;i++){const rk=board.racks[i].id;for(let u=1;u<=12;u+=2)board.devices.push({...make('server',u),id:`s${i}-${u}`,name:`srv-${i}-${u}`,rack:rk,unit:u});}board={...board,racks:board.racks.map((r,i)=>i===2?{...r,blanking:false}:r)};return {board,siteId};}
 if(mode==='planned'){const r=addDcSite(blank(),'Data center',{rowsPerHall:4,racksPerRow:8,maxBoardRacks:0});return {board:r.board,siteId:r.siteId};}
 if(mode==='setup-pod'){const b=planNetwork(defaultRequest('data-center')).board;return {board:{...b,sites:[],racks:b.racks.map(({site:_s,zone:_z,...r})=>r)},siteId:'new-dc'};}
 let {board,siteId}=addDcSite(blank(),'Ashburn DC1',{rowsPerHall:4,racksPerRow:10,kWPerRack:8,containment:'hot',redundancy:'2N'});
 for(let i=0;i<6;i++){const rk=board.racks[i].id;for(let u=1;u<=30;u+=2)board.devices.push({...make('server',u),id:`s${i}-${u}`,name:`srv-${i}-${u}`,rack:rk,unit:u});}
 const sw=(id:string,rack:string,unit:number,optics:Record<string,string>)=>({...make('switch',0),id,name:id,modelKey:'wedge100s-32x' as const,rack,unit,optics:optics as never});
 board.devices.push(sw('leaf-a01',board.racks[0].id,40,{Fo1:'SR4',Fo2:'CWDM4'}),sw('spine-d10',board.racks[39].id,40,{Fo1:'SR4',Fo2:'CWDM4'}),sw('leaf-b05',board.racks[14].id,40,{Fo1:'CWDM4'}),sw('leaf-c07',board.racks[26].id,40,{Fo1:'CWDM4'}));
 board.cables.push({id:'k1',a:{device:'leaf-a01',port:'Fo1'},b:{device:'spine-d10',port:'Fo1'},media:'fiber',type:'mpo12-om4'},{id:'k2',a:{device:'leaf-a01',port:'Fo2'},b:{device:'spine-d10',port:'Fo2'},media:'fiber',type:'os2-lc-lc'},{id:'k3',a:{device:'leaf-b05',port:'Fo1'},b:{device:'leaf-c07',port:'Fo1'},media:'fiber',type:'os2-lc-lc'});
 board=withDc(board,siteId,m=>{const s=allSlots(m);s[13].slot.kWDesign=25;for(const k of [14,15,16,17,18])s[k].slot.kWDesign=22;s[22].slot.orientation='front-hot';m.halls[0].cages=[{id:'cg1',name:'Cage 1',tenant:'Acme Cloud',rect:{x:s[25].rect.x-.3,y:s[25].rect.y-1.5,w:4.5,d:5.4}}];});
 return {board,siteId};
}
function App(){
 const [st,setSt]=useState(seed),[msg,setMsg]=useState('');
 const on=(b:Board,m:string)=>{setSt(s=>({...s,board:b}));setMsg(m);};
 (window as unknown as {__dc:unknown}).__dc={readDc,dcSite,st};
 if(mode==='devpanel')return <DevPanels/>;
 if(mode==='3d'||mode==='3draised'||mode==='3d400')return <div style={{height:'100vh'}}><DcHall3D board={st.board} siteId={st.siteId} heatMap={q.has('heat')} fixedPixelRatio={q.get('pr')?+q.get('pr')!:undefined} onOpenRack={id=>setMsg(`open rack ${id}`)}/><div id="msg" style={{position:'fixed',bottom:0,right:0}}>{msg}</div></div>;
 return <div style={{height:'100vh',display:'flex',flexDirection:'column',width:q.get('w')?+q.get('w')!:undefined}}><div style={{flex:1,minHeight:0}}><DcFloor insetLeft={q.get('inset')?+q.get('inset')!:0} board={st.board} siteId={st.siteId} onChange={on} onOpenRack={id=>setMsg('open rack '+id)} onOpenDevice={id=>setMsg('open device '+id)} render3D={h=><DcHall3D board={st.board} siteId={st.siteId} hallId={h}/>}/></div><div id="msg" style={{font:'12px system-ui',padding:'4px 10px',background:'#fff',borderTop:'1px solid #e3e8ee'}}>{msg||'ready'}</div></div>;
}
createRoot(document.getElementById('root')!).render(<App/>);

function DevPanels(){const [b,setB]=useState(()=>LAB_PRESETS.find(p=>p.id==='gb300-pod')!.make()),[msg,setMsg]=useState('');
 const pick=['pdu-1u-c13c19','gb300-power-shelf','orv3-bbu-shelf'].map(k=>b.devices.find(d=>d.modelKey===k)!);
 return <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:16,padding:16,font:'13px system-ui',background:'#f6f8fa',minHeight:'100vh'}}>{pick.map(d=><div key={d.id} className="dcf-card" style={{background:'#fff',border:'1px solid #e3e8ee',borderRadius:12,padding:12}}><FacilityPanel board={b} device={b.devices.find(x=>x.id===d.id)!} onChange={(nb,m)=>{setB(nb);setMsg(m);}}/></div>)}<div id="msg" style={{gridColumn:'1/-1'}}>{msg}</div></div>;}
