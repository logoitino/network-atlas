/* v40 start screen: the first thing someone new sees — what Network Atlas is in one line, and three doors. */
import {useEffect,useRef} from 'react';
import {chooseExperience,type Experience} from './onboarding';
import './onboarding.css';

const DOORS:{id:Experience;title:string;sub:string;what:string}[]=[
 {id:'new',title:"I'm new to networking",sub:'Start from zero',what:'A 3-minute guided first run teaches the app by doing — add two devices, connect a cable, send a ping. Fewer tools at first; more unlock as you go.'},
 {id:'some',title:'I know some',sub:'Home or small-office basics',what:'Skip the very basics. The guided first run is short, and simulation, labs and the Data Center are ready when you are.'},
 {id:'engineer',title:"I'm an engineer",sub:'Give me everything',what:'Every tool, CLI and workspace from the start. Load a lab or start building — the guides are there if you want them.'},
];

function Art(){ // a tiny network that draws itself: cloud → router → switch → two PCs, with a packet travelling
 return <svg className="ss-art" viewBox="0 0 320 150" aria-hidden="true">
  <g className="ss-links" fill="none" stroke="#7fb4c6" strokeWidth="2.4" strokeLinecap="round"><path d="M160 30 V62"/><path d="M160 84 V100"/><path d="M160 112 L92 132"/><path d="M160 112 L228 132"/></g>
  <ellipse cx="160" cy="22" rx="30" ry="13" fill="#e8f3f7" stroke="#3a7d91" strokeWidth="2"/>
  <ellipse cx="160" cy="73" rx="18" ry="11" fill="#3a7d91"/><path d="M152 73h16M160 66v14" stroke="#fff" strokeWidth="2"/>
  <rect x="134" y="100" width="52" height="14" rx="3" fill="#2b5f73"/><path d="M144 107h32" stroke="#bfe3ee" strokeWidth="2" strokeDasharray="3 3"/>
  <rect x="74" y="126" width="36" height="20" rx="3" fill="#fff" stroke="#3a7d91" strokeWidth="2"/><rect x="210" y="126" width="36" height="20" rx="3" fill="#fff" stroke="#3a7d91" strokeWidth="2"/>
  <circle className="ss-packet" r="5" fill="#f59e0b"><animateMotion dur="3.2s" repeatCount="indefinite" path="M92 132 L160 112 L160 84 L160 62 L160 30" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines=".4 0 .2 1"/></circle>
 </svg>;
}

export function StartScreen({onDone}:{onDone:(e:Experience)=>void}){
 const first=useRef<HTMLButtonElement>(null);
 useEffect(()=>{first.current?.focus();},[]);
 return <div className="start-screen" role="dialog" aria-modal="true" aria-labelledby="ss-title">
  <div className="ss-card">
   <Art/>
   <h1 id="ss-title">Welcome to Network Atlas</h1>
   <p className="ss-lead">Build real networks in your browser — from a home Wi-Fi to a data center — and see every cable, setting and packet.</p>
   <p className="ss-ask">How much networking do you know?</p>
   <div className="ss-doors">{DOORS.map((d,i)=><button key={d.id} ref={i===0?first:undefined} type="button" className={`ss-door ss-${d.id}`} onClick={()=>{chooseExperience(d.id);onDone(d.id);}}>
    <strong>{d.title}</strong><small>{d.sub}</small><span>{d.what}</span></button>)}</div>
   <p className="ss-fine">You can change this any time: Learn ▸ Start screen. Nothing is sent anywhere — your work stays in this browser.</p>
  </div>
 </div>;
}
