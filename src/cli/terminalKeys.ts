/* v68: Pure real-life CLI terminal rules shared across every CLI surface (Inspector CLI, Bottom Dock Console,
   Host Desktop Terminal/SSH, and Classic Lab Console):
   - `--More--` paging (`Space`/`PageDown` = next page, `Enter`/`ArrowDown` = 1 line, `q`/`Esc`/`Ctrl+C` = quit, modifier/Alt/copy keys ignored)
   - Immediate `?` context help detection across network OS families (respecting password prompts, quotes, and bash/cmd)
   - Readline / Cisco IOS line-editing shortcuts (`Ctrl+A`, `Ctrl+E`, `Ctrl+U`, `Ctrl+W`, `Ctrl+L`) */
import type {Device} from '../board.ts';
import {flavorOf} from './common.ts';
import type {CliSession} from './ios.ts';

export type Pager={rest:string[]};

/** Unwrap nested SSH/Telnet (`remote`) or Opengear/Nodegrid serial (`og`) sessions to find the active target's `CliSession`. */
export function effectivePagerSession(s?:Partial<CliSession>|null):Partial<CliSession>|undefined{
 if(!s)return undefined;
 const hop=s.remote?.at(-1);
 if(hop){
  if(hop.dev.kind==='server'||hop.dev.kind==='workstation')return effectivePagerSession(hop.session);
  return effectivePagerSession(hop.session)??hop.session;
 }
 const og=(s as {og?:{target:string;session:CliSession;menu?:boolean}}).og;
 if(og&&!og.menu&&og.target)return effectivePagerSession(og.session)??og.session;
 return s;
}

/** Page size for `--More--`. `terminal length 0` (or `termLen <= 0`) disables pagination; default 24-line VT100 terminal = 23 output lines per screen. */
export function pageSize(s?:Partial<CliSession>|null):number{
 const eff=effectivePagerSession(s);
 const n=eff?.termLen??s?.termLen??24;
 return n<=0?0:Math.max(2,n-1);
}

/** Split output into first page + remaining `--More--` lines unless `noMore` (`| no-more`) or `termLen === 0`. */
export function paginate(output:string,s?:Partial<CliSession>|null,noMore=false):{shown:string;pager:Pager|null}{
 if(noMore)return {shown:output,pager:null};
 const n=pageSize(s);if(!n)return {shown:output,pager:null};
 const lines=output.split('\n');
 if(lines.length<=n+1)return {shown:output,pager:null};
 return {shown:lines.slice(0,n).join('\n'),pager:{rest:lines.slice(n)}};
}

const MODIFIER_KEYS=new Set(['Shift','Control','Alt','Meta','CapsLock','NumLock','ScrollLock','Fn','OS']);

export type PagerAction=
 |{kind:'ignore';add:'';pager:Pager}
 |{kind:'page'|'line';add:string;pager:Pager|null}
 |{kind:'quit';add:'';pager:null};

/** Real-life Cisco / VT100 `--More--` key handler:
    - Space / PageDown -> next screenful
    - Enter / ArrowDown -> next 1 line
    - q / Q / Escape / Ctrl+C / Ctrl+U / any other non-modifier key -> quit `--More--` cleanly
    - Shift / Ctrl / Alt / Meta / Alt+<shortcut> / Cmd+C / Ctrl+C-with-selection -> ignored so shortcuts or copying text never abort `--More--`. */
export function pagerAction(
 p:Pager,
 key:string,
 ctrlKey:boolean,
 metaKey:boolean,
 s?:Partial<CliSession>|null,
 altKey=false,
 hasSelection=false,
):PagerAction{
 if(MODIFIER_KEYS.has(key))return {kind:'ignore',add:'',pager:p};
 if(metaKey||altKey)return {kind:'ignore',add:'',pager:p}; // Cmd+C / Alt+G / Alt+C shortcuts pass through
 if(ctrlKey&&key.toLowerCase()==='c'&&hasSelection)return {kind:'ignore',add:'',pager:p}; // Ctrl+C with selected text copies on Windows/Linux
 if(ctrlKey&&key.toLowerCase()!=='c'&&key.toLowerCase()!=='u')return {kind:'ignore',add:'',pager:p};
 if(!ctrlKey&&(key===' '||key==='PageDown')){
  const n=pageSize(s)||23;
  const chunk=p.rest.slice(0,n),rest=p.rest.slice(n);
  return {kind:'page',add:'\n'+chunk.join('\n'),pager:rest.length?{rest}:null};
 }
 if(!ctrlKey&&(key==='Enter'||key==='ArrowDown')){
  const [first,...rest]=p.rest;
  return {kind:'line',add:'\n'+(first??''),pager:rest.length?{rest}:null};
 }
 return {kind:'quit',add:'',pager:null};
}

/** Backwards-compatible wrapper used by existing callers (`pagerKey(p, key, s)`). */
export function pagerKey(p:Pager,key:string,s?:Partial<CliSession>|null):{add:string;pager:Pager|null}{
 const r=pagerAction(p,key,false,false,s);
 return {add:r.add,pager:r.pager};
}

const INLINE_Q_FLAVORS=new Set(['ios','nxos','eos','iosxr','junos','aruba','panos','fortios','ciena','ftd','ise']);

/** Whether pressing `?` should immediately display live context help while preserving `cmd` on the prompt line (Cisco IOS / Junos / EOS / NX-OS / PAN-OS / FortiOS style). */
export function supportsInlineQuestionHelp(d:Device,s:CliSession,cmd:string):boolean{
 if(s.confirm||s.setup||s.pending)return false;
 if(((cmd.match(/"/g)?.length??0)%2)===1)return false;
 const hop=s.remote?.at(-1);
 if(hop){
  if(hop.dev.kind==='server'||hop.dev.kind==='workstation')return false;
  return supportsInlineQuestionHelp(hop.dev,hop.session,cmd);
 }
 const f=flavorOf(d);
 if(f==='opengear'||f==='nodegrid'){
  const og=(s as {og?:{target:string;session:CliSession;menu?:boolean}}).og;
  if(og&&!og.menu&&og.target&&!og.session.confirm&&!og.session.setup&&!og.session.pending)return true;
  return false;
 }
 if(f==='sonic')return Boolean((s as {vty?:unknown}).vty);
 if((s as {ftdExpert?:boolean;f5Bash?:boolean}).ftdExpert||(s as {f5Bash?:boolean}).f5Bash)return false;
 return INLINE_Q_FLAVORS.has(f);
}

export type LineShortcutResult=
 |{kind:'edit';cmd:string;cursor:number}
 |{kind:'clear'}
 |null;

/** Cisco IOS / Readline terminal line-editing shortcuts (`Ctrl+A`, `Ctrl+E`, `Ctrl+U`, `Ctrl+W`, `Ctrl+L`).
    Leaves `Ctrl+K` untouched for Universal Search (`CommandPalette`) and leaves `Meta`/`Alt` shortcuts untouched. */
export function editLineShortcut(
 cmd:string,
 selStart:number,
 selEnd:number,
 key:string,
 ctrlKey:boolean,
 metaKey:boolean,
 altKey:boolean,
):LineShortcutResult{
 if(!ctrlKey||metaKey||altKey)return null;
 const k=key.toLowerCase();
 const a=Math.max(0,Math.min(cmd.length,selStart));
 const b=Math.max(a,Math.min(cmd.length,selEnd));
 if(k==='a')return {kind:'edit',cmd,cursor:0};
 if(k==='e')return {kind:'edit',cmd,cursor:cmd.length};
 if(k==='u')return {kind:'edit',cmd:cmd.slice(b),cursor:0};
 if(k==='w'){
  const left=cmd.slice(0,a).replace(/\S+\s*$/,'');
  return {kind:'edit',cmd:left+cmd.slice(b),cursor:left.length};
 }
 if(k==='l')return {kind:'clear'};
 return null;
}
