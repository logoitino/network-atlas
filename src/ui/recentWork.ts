/* Same-page return addresses, not a second copy of the board. No drafts, commands or credentials are stored here. */
export type WorkView='network'|'datacenter';
export type InspectorView='cli'|'config'|'desktop'|'physical'|'facility';
export type WorkTarget={id:string;generation:number;view:WorkView;device:string;name:string;pane:InspectorView|'dock-console'|'bottom-cli';port?:string};
export const WORK_PANE:Record<WorkTarget['pane'],string>={cli:'CLI',config:'Config',desktop:'Desktop',physical:'Physical',facility:'Facility','dock-console':'Console dock','bottom-cli':'CLI'};
export const workLabel=(t:WorkTarget)=>`${WORK_PANE[t.pane]} · ${t.name}${t.port?` · ${t.port}`:''}`;
const MAX=5;
let recent:readonly WorkTarget[]=[];
const subs=new Set<()=>void>();
const publish=(next:readonly WorkTarget[])=>{recent=next;for(const f of subs)f();};
export const recentWork=()=>recent;
export const subscribeWork=(f:()=>void)=>{subs.add(f);return()=>{subs.delete(f);};};
export function rememberWork(t:Omit<WorkTarget,'id'>){
 const id=JSON.stringify([t.generation,t.view,t.device,t.pane==='bottom-cli'?'cli':t.pane,t.port]); /* one entry for a device's CLI, wherever it was open */
 if(recent[0]?.id===id&&recent[0].name===t.name)return;
 publish([{...t,id},...recent.filter(x=>x.id!==id)].slice(0,MAX));
}
export function pruneWork(keep:(t:WorkTarget)=>boolean){const next=recent.filter(keep);if(next.length!==recent.length)publish(next);}
export function clearRecentWork(){if(recent.length)publish([]);}
