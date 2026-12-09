/* v46 guided terminal UI: ghost-text overlay for the command input (Tab / → accepts), mode breadcrumbs with a one-key
   "exit to exec" (Ctrl+Z, as on IOS), and the "most useful next" banner for `?` help. Logic lives in src/cli/guidance.ts. */
import type {Board,Device} from '../board';
import type {CliSession} from '../manage';
import {ghost,breadcrumb,exitToExec,helpTop} from '../cli/guidance';

/** The dimmed completion shown after the typed text (empty when there is nothing confident to offer). */
export function ghostFor(d:Device,s:CliSession,cmd:string,board?:Board):string{if(!cmd||/\?$/.test(cmd))return '';try{return ghost(d,s,cmd,board).ghost;}catch{return '';}}

/** Input overlay: the typed text (invisible) followed by the ghost suffix, positioned over the real <input>. */
export function GhostText({cmd,ghostText}:{cmd:string;ghostText:string}){if(!ghostText)return null;
 return <span className="cli-ghost" aria-hidden="true"><span className="cli-ghost-typed">{cmd}</span><span className="cli-ghost-rest">{ghostText}</span><span className="cli-ghost-key">Tab</span></span>;}

/** `R1 › config › interface Gi0/0/1` with an "exit to exec" chip when inside configuration. */
export function ModeCrumbs({d,s,onExit}:{d:Device;s:CliSession;onExit:(lines:string[])=>void}){let segs:string[]=[];let ex:string[]=[];try{segs=breadcrumb(d,s);ex=exitToExec(d,s);}catch{return null;}
 return <div className="cli-crumbs" aria-label="Where you are in the CLI">{segs.map((x,i)=><span key={i} className={`cli-crumb${i===segs.length-1?' is-here':''}`}>{i>0&&<span className="cli-crumb-sep" aria-hidden="true">›</span>}{x}</span>)}
  {ex.length>0&&<button type="button" className="cli-crumb-exit" title={`${ex.join(' · ')} (Ctrl+Z)`} onClick={()=>onExit(ex)}>⤒ exit to {['junos','panos'].includes(String(segs[1]))?'operational':'exec'} <kbd>Ctrl Z</kbd></button>}</div>;}

/** Lines shown BEFORE the device's own `?` output: the five most useful next words with one-line meanings. */
export function helpBanner(d:Device,s:CliSession,line:string,board?:Board):string{if(!/\?$/.test(line))return '';const partial=line.replace(/\?$/,'');
 try{const h=helpTop(d,s,partial,board);if(!h.top.length)return '';return `★ Most useful next:\n${h.top.map(x=>`   ${x.word.padEnd(18)}${x.meaning}`).join('\n')}\n── all options ──\n`;}catch{return '';}}
