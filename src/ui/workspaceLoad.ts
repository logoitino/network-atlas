/** Why this exists: Meta Artifacts renders inside `<iframe sandbox="allow-scripts">` where `localStorage.getItem` throws `SecurityError: The operation is insecure` on every fresh load. Builder.tsx used to surface that as "Your saved workspace could not be opened" even though there was nothing to recover — pure noise on first run. */
/** User-facing load error for a saved workspace read: silent (`''`) when nothing was stored (fresh load or blocked storage with no data to lose), loud only when stored bytes existed but failed to parse. */
export function workspaceLoadError(stored:string|null,err:unknown):string{if(!stored)return '';const msg=err instanceof Error?err.message:String(err);return `Your saved workspace could not be opened (${msg}). A copy was kept as a recovery file; export it from Sample, save and import.`;}
/** True when a storage read failure deserves a user notice: only when we actually held bytes (`stored` non-null) that we failed to open. */
export const shouldWarnWorkspaceLoad=(stored:string|null):boolean=>stored!==null&&stored!=='';
/** The recovery copy, when it is worth another try: only while the open workspace is missing or holds nothing at all (no devices, floor plans, notes, project details, goals …), so restoring it can overwrite nothing. An app update can make a layout that one release refused open again. */
export function recoveryToTry(stored:string|null,recovery:string|null):string{
 if(!recovery)return '';if(!stored)return recovery;
 try{const j=JSON.parse(stored) as Record<string,unknown>;
  const nothing=(v:unknown):boolean=>v===undefined||v===null||v===''||(Array.isArray(v)?v.length===0:typeof v==='object'&&Object.values(v as object).every(nothing));
  return Object.entries(j).every(([k,v])=>k==='version'||k==='layoutRev'||nothing(v))?recovery:'';}catch{return '';}
}
