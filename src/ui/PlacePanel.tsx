import {useEffect,useMemo,useRef,useState} from 'react';
import type {Board} from '../board';
import {place} from '../places/specs';
import {STAGE_IDS,advance,deviceId,stagesOf} from '../places/build';
import {ask,type Answer} from '../places/ask';
import {roomVlans,vlanReach} from '../places/rooms';
import {tour} from '../world/tour';
import {reducedMotion} from '../motion/index';
import './place.css';

type Tab='build'|'rooms'|'test';
type Props={board:Board;in3D:boolean;folded:boolean;onFold:(f:boolean)=>void;onBoard:(b:Board,msg:string)=>void;onView:(v:'world'|'network')=>void;onClose:()=>void};
const plural=(n:number,one:string,many=one+'s')=>`${n} ${n===1?one:many}`;
/** The number climbs to its new value instead of jumping. */
function Counter({n}:{n:number}){const [v,setV]=useState(n),from=useRef(n);
 useEffect(()=>{const a=from.current;from.current=n;if(a===n||reducedMotion()){setV(n);return;}let raf=0;const t0=performance.now(),run=(t:number)=>{const p=Math.min(1,(t-t0)/900);setV(Math.round(a+(n-a)*(1-(1-p)**3)));if(p<1)raf=requestAnimationFrame(run);};raf=requestAnimationFrame(run);return()=>cancelAnimationFrame(raf);},[n]);
 return <span className="plc-count" aria-label={plural(n,'device')}><b aria-hidden>{v}</b><small aria-hidden>{n===1?'device':'devices'}</small></span>;}

/** The answer to a question: yes or no, the way it went, and the rule that stopped it. */
export function AnswerCard({board,a,expect,why,onShow}:{board:Board;a:Answer;expect?:'reach'|'block';why?:string;onShow?:()=>void}){
 const name=(id:string)=>board.devices.find(d=>d.id===id)?.name??id,bad=expect!==undefined&&(expect==='reach')!==a.yes;
 return <div className={`plc-answer${a.yes?' yes':' no'}${bad?' bad':''}`} role="status"><p><strong>{a.say}</strong></p>
  {bad&&<p>{a.yes?'It should not. An access list has to stop it.':'It should. Something on the way is missing or switched off.'}</p>}
  {a.blocker&&<><p className="plc-rule-by">The line that stopped it, in list {a.blocker.list} on {name(a.blocker.device)}{a.blocker.where?` (${a.blocker.where})`:''}:</p><code className="plc-rule">{a.blocker.line}</code></>}
  {!a.yes&&a.fault&&<p>{a.fault.why.beginner}</p>}
  {expect==='block'&&!a.yes&&!a.blocker&&<p>No rule did this: something else is in the way right now.</p>}{!bad&&why&&(a.yes||a.blocker)&&<p className="plc-why">{why}</p>}
  {a.path.length>1&&<p className="plc-path">{a.path.map(name).join(' → ')}</p>}
  {onShow&&a.path.length>1&&<button type="button" className="plc-link" onClick={onShow}>Show the way</button>}</div>;
}
/** Ask about any two devices on any map. */
export function AskBox({board,onAsk,onShow}:{board:Board;/** called with every answer */onAsk?:(a:Answer)=>void;/** "Show the way" */onShow:(a:Answer)=>void}){
 const ends=useMemo(()=>board.devices.filter(d=>['workstation','server','phone','ap'].includes(d.kind)).sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})),[board.devices]);
 const [f,setF]=useState(''),[t,setT]=useState(''),[port,setPort]=useState(''),[a,setA]=useState<Answer>();
 const from=ends.some(d=>d.id===f)?f:ends[0]?.id??'',to=t==='8.8.8.8'||ends.some(d=>d.id===t)?t:ends.find(d=>d.id!==from)?.id??'8.8.8.8',inet=board.devices.some(d=>Object.values(d.net?.loopbacks??{}).some(l=>l.ip==='8.8.8.8'));
 useEffect(()=>setA(undefined),[board,from,to,port]);
 if(!ends.length)return <p className="plc-muted">Add two devices with addresses, then ask whether one can reach the other.</p>;
 return <div className="plc-ask">
  <label><span>Can</span><select value={from} onChange={e=>setF(e.target.value)}>{ends.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
  <label><span>reach</span><select value={to} onChange={e=>setT(e.target.value)}>{inet&&<option value="8.8.8.8">the internet</option>}{ends.filter(d=>d.id!==from).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
  <label><span>with</span><select value={port} onChange={e=>setPort(e.target.value)}><option value="">a ping</option><option value="443">a web page (HTTPS)</option><option value="80">a web page (HTTP)</option><option value="22">a login (SSH)</option></select></label>
  <button type="button" className="plc-btn primary" onClick={()=>{const r=ask(board,from,to,port?Number(port):undefined);setA(r);onAsk?.(r);}}>Ask</button>
  {a&&<AnswerCard board={board} a={a} onShow={()=>onShow(a)}/>}</div>;
}

export function PlacePanel({board,in3D,folded,onFold,onBoard,onView,onClose}:Props){
 const p=place(board.place?.id),n=board.place?STAGE_IDS.indexOf(board.place.stage):0;
 const [notes,setNotes]=useState<string[]>([]),[of,setOf]=useState<string>(); /* the step `added` and `notes` are about: an undo leaves it */
 const [tab,setTab]=useState<Tab>('build'),[room,setRoom]=useState<string>(),[answers,setAnswers]=useState<Record<string,Answer>>({}),[walking,setWalking]=useState<string>(),[added,setAdded]=useState(0),[own,setOwn]=useState(false);
 const walk=useRef(0),body=useRef<HTMLDivElement>(null);
 const stop=()=>{walk.current++;setWalking(undefined);};
 useEffect(()=>()=>{walk.current++;},[]);
 // an answer is about the network as it was: any change to it withdraws the answers
 const sig=useMemo(()=>board.devices.map(d=>`${d.id}${d.power?1:0}`).join()+board.cables.length+JSON.stringify(board.devices.filter(d=>d.net?.acls||d.net?.ospf||d.net?.svis).map(d=>[d.net?.acls,d.net?.ospf,d.net?.svis,d.net?.vpn,d.disabled])),[board.devices,board.cables]);
 const keep=useRef<string|undefined>(undefined);useEffect(()=>{if(keep.current===sig)return;keep.current=undefined;setAnswers({});},[sig]);
 const site=board.sites?.find(s=>s.id===p?.id),vlans=useMemo(()=>site?roomVlans(board,site):new Map(),[board,site]);
 if(!p||!board.place)return null;
 const stages=stagesOf(p),st=stages[n],next=stages[n+1],qs=p.tests.filter(t=>STAGE_IDS.indexOf(t.since)<=n);
 const look=(ids:string[])=>{const me=++walk.current;void (async()=>{for(const id of ids){if(walk.current!==me)return;const r=p.rooms.find(x=>x.id===id);setWalking(r?.name??p.dc.name);const res=id==='dc'?await tour.focusBuilding('dc'):await tour.focusRoom(p.id,id);if(walk.current!==me)return;if(!res.ok)break;await new Promise(f=>window.setTimeout(f,ids.length>1?1900:300));}if(walk.current===me)setWalking(undefined);})();};
 const show=(a:Answer)=>{stop();if(a.path.length>1)void tour.focusPath(a.path,{blocked:!a.yes});};
 const go=()=>{stop();const r=advance(board);if(!r||!next)return;if('error' in r){setNotes([r.error]);setAdded(0);setOf(st.id);return;}setNotes(r.notes);const more=r.devices.length;setAdded(more);setOf(next.id);setAnswers({});onBoard(r.board,r.devices.length?`${next.title}: ${plural(more,'device')} added.`:`${next.title}: ${plural(r.changed.length,'device')} configured.`);body.current?.scrollTo({top:0});if(next.look?.length)window.setTimeout(()=>look(next.look!.slice(0,3)),500);};
 const putQ=(id:string)=>{const t=p.tests.find(x=>x.id===id)!;keep.current=sig;const who=(x:string)=>deviceId(p.id,x)??x,has=(x:string)=>board.devices.some(d=>d.id===who(x)),a=ask(board,has(t.from)?who(t.from):t.from,has(t.to)?who(t.to):t.to,t.port);setAnswers(x=>({...x,[id]:a}));return a;};
 const dev=(name:string)=>{const x=deviceId(p.id,name);return board.devices.find(d=>d.id===x);},label=(name:string)=>dev(name)?.name??name,power=(name:string)=>dev(name)?.power!==false;
 const flip=(name:string)=>{const on=!power(name);onBoard({...board,devices:board.devices.map(d=>d.id===dev(name)?.id?{...d,power:on}:d)},`${label(name)}: power ${on?'on':'off'}.`);};
 const down=['EDGE-1','CORE-1'].filter(x=>!power(x)),key=p.tests[0],keyOn=STAGE_IDS.indexOf(key.since)<=n;
 if(folded)return <aside className="place-host is-folded" aria-label={p.title}><button type="button" className="plc-unfold" aria-expanded={false} onClick={()=>onFold(false)}><strong>{p.site.name}</strong><span>Step {n+1} of {stages.length}</span></button></aside>;
 const cur=room?p.rooms.find(r=>r.id===room):undefined,v=cur?vlans.get(cur.id):undefined,reach=v?vlanReach(board,v.id):undefined;
 return <aside className={`place-host${in3D?' in-3d':''}`} aria-label={p.title}>
  <header className="plc-head"><div><h3>{p.site.name}</h3><Counter n={board.devices.length}/></div>
   <span className="plc-head-btns"><button type="button" aria-label="Fold the place guide" title="Fold" onClick={()=>onFold(true)}>–</button><button type="button" aria-label="Close the place guide" title="Close (Labs ▸ Build a real place opens it again)" onClick={()=>{stop();onClose();}}>×</button></span></header>
  <div className="plc-tabs" role="tablist" aria-label="Place guide">{([['build','Build'],['rooms','Rooms'],['test','Test']] as [Tab,string][]).map(([id,l])=><button key={id} type="button" role="tab" aria-selected={tab===id} tabIndex={tab===id?0:-1} onClick={()=>{setTab(id);stop();}} onKeyDown={e=>{const l:Tab[]=['build','rooms','test'],i=l.indexOf(id)+(e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:9);if(i>5)return;e.preventDefault();const t=l[(i+3)%3];setTab(t);stop();(e.currentTarget.parentElement?.children[l.indexOf(t)] as HTMLElement|undefined)?.focus();}}>{l}</button>)}</div>
  <div className="plc-body" ref={body}>
   {tab==='build'&&<><ol className="plc-steps" aria-label={`Step ${n+1} of ${stages.length}`}>{stages.map((s,i)=><li key={s.id} className={i<n?'done':i===n?'now':''} title={s.title}/>)}</ol>
    <h4>{st.title}</h4><p>{st.say}</p>{of===st.id&&added>0&&n>0&&<p className="plc-muted">{plural(added,'device')} added in this step.</p>}{of===st.id&&notes.map(x=><p key={x} className="plc-note" role="status">{x}</p>)}
    <div className="plc-acts">{next?<button type="button" className="plc-btn primary" onClick={go}>Next: {next.title}</button>:<button type="button" className="plc-btn primary" onClick={()=>setTab('test')}>Test it</button>}
     {walking?<button type="button" className="plc-btn" onClick={stop}>Stop the tour</button>:st.look?.length?<button type="button" className="plc-btn" onClick={()=>look(st.look!)}>{st.look.length>1?'Tour the rooms':'Look inside'}</button>:null}</div>
    {walking&&<p className="plc-walk" aria-live="polite">Now looking at {walking}</p>}
    {next&&qs.length>0&&<p className="plc-muted">{qs.some(t=>t.since===board.place!.stage)?'There is something new to try under Test.':''}</p>}
    <button type="button" className="plc-link" onClick={()=>onView(in3D?'network':'world')}>{in3D?'See it on the network map':'See it in the 3D building'}</button>
    <details className="plc-notes"><summary>What this lab simplifies</summary><ul>{p.notes.map(x=><li key={x}>{x}</li>)}</ul></details></>}
   {tab==='rooms'&&<>{cur?<div className="plc-room"><button type="button" className="plc-link" onClick={()=>setRoom(undefined)}>All rooms</button><h4>{cur.name}</h4>
     {v?<><p className="plc-vlan"><i style={{background:v.color}}/><strong>VLAN {v.id} {v.name}</strong>{reach?.subnet&&<span>{reach.subnet}</span>}</p>
      {reach?.changed?<><p>This list was changed, so read it from the top: the first line that matches decides, and anything no line matches is denied.</p><pre className="plc-rule">{reach.lines.join('\n')}</pre></>:reach?.list?<>{reach.may.length>0&&<p><b>May reach</b> {reach.may.join(', ')}.</p>}{reach.never.length>0&&<p><b>May not reach</b> {reach.never.join(', ')}.</p>}<details><summary>List {reach.list}</summary><pre className="plc-rule">{reach.lines.join('\n')}</pre></details></>
      :<p>{reach?.gateway?`No list guards this VLAN, so the core routes it to every other network inside.${p.vlans.find(x=>x.id===v.id)?.only&&n<STAGE_IDS.length-1?' The last step changes that.':''}`:'This VLAN has no gateway yet.'}</p>}</>
     :<p>{cur.gear.length?'Nothing is plugged in here yet.':'Switches, routers and servers live here. No VLAN of its own.'}</p>}
     <RoomGear board={board} site={p.id} zone={cur.id}/><button type="button" className="plc-btn" onClick={()=>look([cur.id])}>Look inside</button></div>
    :Array.from({length:p.site.floors},(_,i)=>i+1).map(f=><section key={f}><h5>{f===1?'Ground floor':`Floor ${f}`}</h5><ul className="plc-rooms">{p.rooms.filter(r=>r.floor===f).map(r=>{const w=vlans.get(r.id),c=board.devices.filter(d=>d.site===p.id&&d.zone===r.id&&d.kind!=='power').length;return <li key={r.id}><button type="button" onClick={()=>{setRoom(r.id);look([r.id]);}}><i style={w?{background:w.color}:undefined}/><span><b>{r.name}</b>{w&&<small>VLAN {w.id} {w.name}</small>}</span><em>{c||''}</em></button></li>;})}</ul></section>)}</>}
   {tab==='test'&&<>{qs.length?<><ul className="plc-qs">{qs.map(t=>{const a=answers[t.id];return <li key={t.id}><button type="button" className="plc-q" aria-expanded={Boolean(a)} onClick={()=>show(putQ(t.id))}><span>{t.question}</span><b className={a?(a.yes?'yes':'no'):''}>{a?(a.yes?'Yes':'No'):'Ask'}</b></button>{a&&<AnswerCard board={board} a={a} expect={t.expect} why={t.why} onShow={()=>show(a)}/>}</li>;})}</ul></>:<p>The first questions appear once people and devices move in.</p>}
    {keyOn&&<section className="plc-break"><h5>Break something</h5><p>{down.length?`${down.map(label).join(' and ')} ${down.length>1?'are':'is'} off. ${key.question.replace(/\?$/,'')} now? Ask again above.`:'Switch off a main device, then ask again. Its twin should take over by itself.'}</p>
     <div className="plc-acts">{['EDGE-1','CORE-1'].filter(x=>dev(x)).map(x=><button key={x} type="button" className="plc-btn" aria-pressed={!power(x)} onClick={()=>flip(x)}>{power(x)?`Switch off ${label(x)}`:`Switch ${label(x)} back on`}</button>)}</div></section>}
    {board.devices.some(d=>d.kind==='workstation')&&<section><button type="button" className="plc-link" aria-expanded={own} onClick={()=>setOwn(o=>!o)}>Ask your own question</button>{own&&<AskBox board={board} onAsk={show} onShow={show}/>}</section>}</>}
  </div></aside>;
}
function RoomGear({board,site,zone}:{board:Board;site:string;zone:string}){
 const m=new Map<string,number>();for(const d of board.devices)if(d.site===site&&d.zone===zone&&d.kind!=='power'){const k=d.name.replace(/-\d+$/,'');m.set(k,(m.get(k)??0)+1);}
 return m.size?<ul className="plc-gear">{[...m].map(([k,c])=><li key={k}><span>{k}</span><em>{c}</em></li>)}</ul>:null;
}
