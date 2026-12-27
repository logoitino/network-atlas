/* v35 / v68: terminal behaviour shared by the inspector CLI (LiveManage), Bottom Dock Console,
   Host Desktop Terminal/Command Prompt, and Classic Lab Console —
   direct click-in-CLI inline prompt + input synced 1:1 with the bottom prompt bar,
   blank-line Enter, multi-line paste, Tab completion that replaces only the last token (cycle / list),
   real-life `--More--` paging (`Space`/`PageDown` page, `Enter`/`ArrowDown` 1 line, `q`/`Esc`/`Ctrl+C` quit),
   a 5000-line log with windowed rendering, and per-flavor quick commands. */
import {flushSync} from 'react-dom';
import {useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react';
import type {Board,Device} from '../board.ts';
import {completions,autocompleteCli,completeLine,completeFlavorOf,type CliSession,type Completion} from '../manage.ts';
import {GhostText} from './cliGuide.tsx';
import {
 pageSize,
 paginate,
 pagerKey,
 pagerAction,
 effectivePagerSession,
 supportsInlineQuestionHelp,
 editLineShortcut,
 type Pager,
 type PagerAction,
 type LineShortcutResult,
} from '../cli/terminalKeys.ts';

export {
 pageSize,
 paginate,
 pagerKey,
 pagerAction,
 effectivePagerSession,
 supportsInlineQuestionHelp,
 editLineShortcut,
 type Pager,
 type PagerAction,
 type LineShortcutResult,
};

export const LOG_LINES=5000;
/** Append text to a console log, keeping the newest LOG_LINES lines. */
export function appendLog(prev:string,add:string):string{
 const s=prev+add;let n=0,i=s.length;while(i>0&&n<LOG_LINES){i=s.lastIndexOf('\n',i-1);if(i<0)break;n++;}
 return n>=LOG_LINES&&i>0?s.slice(i+1):s;
}

/** A paste: every complete line runs in order; a trailing fragment (no newline after it) stays in the input — like a terminal. */
export function splitPaste(current:string,text:string):{lines:string[];rest:string}|null{
 const t=text.replace(/\r\n?/g,'\n');if(!t.includes('\n'))return null;
 const parts=(current+t).split('\n');const rest=parts.pop()??'';
 return {lines:parts.map(l=>l.replace(/\s+$/,'')),rest};
}

/** Tab completion state: the base line the cycle started from, the candidates and where the cycle is. */
export type TabState={base:string;cands:Completion[];idx:number;t:number;listed:boolean}|null;
const lastTok=(s:string)=>/\s$/.test(s)||!s?'':s.match(/\S+$/)![0];
const lcp=(xs:string[])=>{if(!xs.length)return '';let p=xs[0];for(const x of xs)while(!x.toLowerCase().startsWith(p.toLowerCase()))p=p.slice(0,-1);return p;};
/** One Tab press. Replaces only the token under the cursor; a repeated Tab cycles; a quick second Tab also lists candidates. */
export function tabStep(d:Device,s:CliSession,cmd:string,board:Board|undefined,st:TabState):{cmd:string;list?:string[];state:TabState}{
 const now=Date.now();
 // continuing a cycle: the line is still the one the last Tab produced
 if(st&&st.cands.length>1&&(cmd===st.cands[st.idx]?.insert||cmd===st.base)){
  const idx=(cmd===st.base?st.idx:st.idx+1)%st.cands.length;const list=!st.listed&&now-st.t<600?st.cands.map(c=>c.word):undefined;
  return {cmd:st.cands[idx].insert,list,state:{...st,idx,t:now,listed:st.listed||Boolean(list)}};}
 let cands:Completion[]=[];try{cands=completions(d,s,cmd,board).filter(c=>c.word&&c.word!=='<cr>'&&!c.word.startsWith('<'));}catch{cands=[];}
 if(!cands.length){ // flavors without structured completions: the engine's own one-shot completion, applied to the last token only
  let out=cmd;try{out=completeLine(completeFlavorOf(d),s.mode,cmd,d);}catch{try{out=autocompleteCli(d,s,cmd);}catch{out=cmd;}}
  const lead=cmd.replace(/\S+$/,'');if(out!==cmd&&!out.startsWith(lead))out=lead+lastTok(out); // only the last token changes
  return {cmd:out.replace(/ {2,}$/,' '),state:null};}
 if(cands.length===1)return {cmd:cands[0].insert.replace(/ {2,}$/,' '),state:null};
 const w=lastTok(cmd),pre=lcp(cands.map(c=>c.word));
 if(pre.length>w.length){const lead=cmd.slice(0,cmd.length-w.length);return {cmd:lead+pre,state:{base:lead+pre,cands,idx:0,t:now,listed:false}};}
 return {cmd:cands[0].insert,state:{base:cmd,cands,idx:0,t:now,listed:false}};
}

/** An editing shortcut (Ctrl+U, Ctrl+W, Ctrl+A …) changes the line and puts the cursor where it belongs before the next key arrives. Doing the
    second part a frame later moved the cursor under a fast typist, and letters came out in the wrong order. */
export function setLineAndCaret(el:HTMLInputElement,cursor:number,change:()=>void){flushSync(change);try{el.setSelectionRange(cursor,cursor);}catch{/* a password input has no selection */}}

/** Direct in-terminal prompt + input configuration synced with the bottom prompt bar. */
export type CliDirectProps={
 prompt:string;
 cmd:string;
 ghostText?:string;
 pager?:Pager|null;
 booting?:boolean;
 secret?:boolean;
 disabled?:boolean;
 ariaLabel:string;
 inputRef?:React.RefObject<HTMLInputElement|null>;
 onFocus?:()=>void;
 onBlur?:()=>void;
 onChange:(value:string)=>void;
 onKeyDown:(e:React.KeyboardEvent<HTMLInputElement>)=>void;
 onPaste?:(e:React.ClipboardEvent<HTMLInputElement>)=>void;
 onMoreClick?:()=>void;
};

/** Log output with windowed rendering + optional direct click-to-type interactive prompt line at the bottom. */
export function CliLog({
 text,
 className,
 label,
 renderLine,
 preRef,
 direct,
}:{
 text:string;
 className?:string;
 label:string;
 renderLine?:(ln:string)=>ReactNode;
 preRef?:React.RefObject<HTMLPreElement|null>;
 direct?:CliDirectProps;
}){
 const own=useRef<HTMLPreElement>(null),ref=preRef??own;
 const ownDirect=useRef<HTMLInputElement>(null),dRef=direct?.inputRef??ownDirect;
 const lines=text?text.split('\n'):[];
 const [win,setWin]=useState(400);
 const shown=lines.slice(-win),hidden=lines.length-shown.length;
 const keep=useRef<number|null>(null);
 const stick=useRef(true);

 useLayoutEffect(()=>{
  const el=ref.current;if(!el)return;
  if(keep.current!==null){el.scrollTop=el.scrollHeight-keep.current;keep.current=null;}
  else if(stick.current)el.scrollTop=el.scrollHeight;
 },[text,win,ref,direct?.cmd,direct?.pager,direct?.prompt]);

 // the panel was resized or a tool strip opened: the newest line (the prompt, --More--) stays in view
 useEffect(()=>{const el=ref.current;if(!el||typeof ResizeObserver==='undefined')return;const ro=new ResizeObserver(()=>{if(stick.current)el.scrollTop=el.scrollHeight;});ro.observe(el);return()=>ro.disconnect();},[ref]);

 // Submitting or typing in this console's inputs re-pins the log to the newest line, even after scrolling up
 useEffect(()=>{
  const host=ref.current?.closest('.live-drawer,.dock-console,.dock-inspector,.term,.terminal')??ref.current?.parentElement?.parentElement;
  if(!host)return;
  const k=(e:Event)=>{const ke=e as KeyboardEvent;if((ke.target as HTMLElement)?.tagName==='INPUT')stick.current=true;};
  host.addEventListener('keydown',k,true);
  return()=>host.removeEventListener('keydown',k,true);
 },[ref]);

 // wide output (80-column IOS tables in a narrow panel): scroll sideways, with a hint while anything is cut off
 const [wide,setWide]=useState(false);
 useLayoutEffect(()=>{const el=ref.current;if(!el)return;const w=el.scrollWidth>el.clientWidth+4;if(w!==wide)setWide(w);});

 return <div className={`cli-log-wrap${wide?' is-wide':''}${direct?' is-interactive':''}`}>
  {wide&&<span className="cli-wide-hint" aria-hidden="true">wide output · scroll sideways or ⇔ widen the panel</span>}
  <pre
   ref={ref}
   className={`${className??''}${direct?' cli-log-clickable':''}`.trim()}
   role="log"
   aria-label={label}
   tabIndex={direct?-1:0}
   onClick={e=>{
    if(!direct||direct.disabled)return;
    if((e.target as Element|null)?.closest('button,a,.explain-hot,.cli-more-pill'))return;
    const sel=window.getSelection();
    if(sel&&!sel.isCollapsed&&sel.toString().length>0)return; // preserve text selection for Ctrl/Cmd+C copy
    stick.current=true;
    if(ref.current)ref.current.scrollTop=ref.current.scrollHeight;
    dRef.current?.focus({preventScroll:true});
   }}
   onScroll={e=>{
    const el=e.currentTarget;
    stick.current=el.scrollHeight-el.scrollTop-el.clientHeight<24;
    if(el.scrollTop<30&&hidden>0){keep.current=el.scrollHeight-el.scrollTop;setWin(w=>w+400);}
   }}
  >
   {hidden>0&&<span className="cli-more-above">… {hidden.toLocaleString()} earlier line{hidden===1?'':'s'} — scroll up to show{'\n'}</span>}
   {shown.map((ln,i)=><span key={hidden+i} className="hl-line">{renderLine?renderLine(ln):ln}{'\n'}</span>)}
   {direct&&!direct.booting&&<span className="cli-direct-line" data-no-explain="1">
    {direct.pager
     ?<span
       className="cli-more-pill"
       title="Space: next page · Enter: next line · q: quit (or click for next page)"
       onClick={ev=>{ev.stopPropagation();stick.current=true;direct.onMoreClick?.();dRef.current?.focus({preventScroll:true});}}
      >{' --More-- '}</span>
     :<span className="cli-direct-prompt">{direct.prompt?(direct.prompt.endsWith(' ')?direct.prompt:direct.prompt+' '):''}</span>}
    <span className="cli-direct-edit">
     {!direct.pager&&!direct.secret&&<GhostText cmd={direct.cmd} ghostText={direct.ghostText??''}/>}
     <input
      ref={dRef}
      type={!direct.pager&&direct.secret?'password':'text'}
      className={`cli-direct-input${direct.pager?' is-pager':''}`}
      aria-label={direct.ariaLabel}
      value={direct.pager?'':direct.cmd}
      disabled={direct.disabled}
      autoComplete="off"
      spellCheck={false}
      onFocus={direct.onFocus}
      onBlur={direct.onBlur}
      onChange={ev=>direct.onChange(ev.target.value)}
      onKeyDown={direct.onKeyDown}
      onPaste={direct.onPaste}
     />
    </span>
   </span>}
  </pre>
 </div>;
}

export {quickCommands} from './quickCommands.ts';
/** Hook: focus an input when it mounts or the key changes (device switch, tab opens). */
export function useFocusOn(ref:React.RefObject<HTMLInputElement|HTMLTextAreaElement|null>,key:unknown){useEffect(()=>{const h=window.setTimeout(()=>ref.current?.focus({preventScroll:true}),0);return()=>window.clearTimeout(h);},[key,ref]);}
