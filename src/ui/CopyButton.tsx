import {useEffect,useRef,useState} from 'react';
import {copyText} from './clipboard.ts';
import './clipboard.css';

export function CopySelection({text,label}:{text:string;label:string}){
 const input=useRef<HTMLTextAreaElement>(null);
 useEffect(()=>{input.current?.focus();input.current?.select();},[text]);
 return <div className="copy-selection">
  <p role="status">Clipboard unavailable. Copy the selected text with Ctrl+C or ⌘C, or touch and hold to copy.</p>
  <textarea ref={input} aria-label={label} rows={3} readOnly value={text} onFocus={e=>e.currentTarget.select()}/>
 </div>;
}

export function CopyButton({text,label='Text to copy'}:{text:string;label?:string}){
 const [result,setResult]=useState<{text:string;copied:boolean;id:number}|null>(null);
 const attempt=useRef(0);
 const status=result?.text===text?result:null;
 async function copy(){const id=++attempt.current;const copied=await copyText(text);if(attempt.current===id)setResult({text,copied,id});}
 return <><button type="button" disabled={!text.trim()} onClick={()=>void copy()}>{status?.copied?'Copied':'Copy'}</button>
  {status?.copied&&<span className="copy-confirmation" role="status">Copied to clipboard.</span>}
  {status&&!status.copied&&<CopySelection key={status.id} text={text} label={label}/>}</>;
}
