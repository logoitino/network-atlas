/* v77 (Ian, Dec 27): "the cli is by default pinned down at the bottom and opened to cli when the user clicks on different network
   devices", without removing anything. The rules behind that, with no JSX so node tests can import them:
   what a device's command line is, which devices have a tab in the CLI bar, when a click on the map opens it, and where it sits. */
import type {Device} from '../board.ts';
import {cliAccess} from '../cli/appliance.ts';
import {hasFacilityPanel} from '../dc/devicePower.ts';
import {isHost} from './hostKind.ts';

/** cli: a network OS console. host: a computer's Command Prompt / Terminal. none: nothing to type into (patch panels, PDUs, cooling). */
export type CliKind='cli'|'host'|'none';
export function cliKindOf(d:Device|undefined):CliKind{
 if(!d||d.kind==='patch'||d.kind==='power'||hasFacilityPanel(d))return 'none';
 let a:string;try{a=cliAccess(d);}catch{a='cli';}
 /* the same rule as the side panel's tabs: a computer has a Desktop, every other box has a CLI */
 if(isHost(d))return a==='cli'?'cli':d.kind==='ap'?'none':'host';
 return a==='none'?'none':'cli';
}

/** Where the full CLI opens. `side` is the arrangement before v77: the CLI in the Configure panel, a second terminal in the dock. */
export type CliPlace='bottom'|'side';
const PLACE_KEY='atlas.cli.place',CLICK_KEY='atlas.cli.click';
const get=(k:string)=>{try{return localStorage.getItem(k);}catch{return null;}},put=(k:string,v:string)=>{try{localStorage.setItem(k,v);}catch{/* private mode */}};
export const readCliPlace=():CliPlace=>get(PLACE_KEY)==='side'?'side':'bottom';
export const writeCliPlace=(p:CliPlace)=>put(PLACE_KEY,p);
/** "Open the CLI when I click a device": on unless the learner turned it off */
export const readCliClick=():boolean=>get(CLICK_KEY)!=='off';
export const writeCliClick=(on:boolean)=>put(CLICK_KEY,on?'on':'off');

/** One device tab in the CLI bar. `keep`: something was typed there (or it was opened on purpose), so it stays. A tab that was only
    clicked is a preview: the next click replaces it, so walking over twenty switches does not leave twenty tabs. */
export type CliTab={id:string;keep?:boolean};
export const MAX_CLI_TABS=12;
export function showTab(tabs:readonly CliTab[],id:string,keep=false):CliTab[]{
 const i=tabs.findIndex(t=>t.id===id);
 if(i>=0)return keep&&!tabs[i].keep?tabs.map(t=>t.id===id?{id,keep:true}:t):tabs as CliTab[];
 const next:CliTab=keep?{id,keep:true}:{id},p=tabs.findIndex(t=>!t.keep);
 const out=p>=0?tabs.map((t,k)=>k===p?next:t):[...tabs,next];
 return out.length>MAX_CLI_TABS?out.slice(out.length-MAX_CLI_TABS):out;
}
/** Close a tab. `next` is the device the CLI shows afterwards: its right neighbour, else the left one, else nothing. */
export function closeTab(tabs:readonly CliTab[],id:string,active:string|undefined):{tabs:CliTab[];next:string|undefined}{
 const i=tabs.findIndex(t=>t.id===id),out=tabs.filter(t=>t.id!==id);
 return {tabs:out,next:active!==id?active:out[Math.min(Math.max(i,0),out.length-1)]?.id};
}
/** Tabs of devices that are gone from the board, or that lost their command line, go too. */
export function pruneTabs(tabs:readonly CliTab[],kind:(id:string)=>CliKind):CliTab[]{
 return tabs.some(t=>kind(t.id)==='none')?tabs.filter(t=>kind(t.id)!=='none'):tabs as CliTab[];
}

/** Does a plain click on this device open the CLI at the bottom? Only while the click means "select": never mid-cable, with a tool
    armed, in Simulation mode (the dock is the playback), with several devices selected, or over another dock tab that is open. */
export function clickOpensCli(s:{place:CliPlace;onClick:boolean;dockable:boolean;kind:CliKind;/** false: the learner closed the bar with × */dockOpen:boolean;dockShown:boolean;dockTab:string;tool:string;busy:boolean;simulating:boolean;multi:number}):boolean{
 if(s.place!=='bottom'||!s.onClick||!s.dockable||!s.dockOpen||s.kind==='none')return false;
 if(s.busy||s.simulating||s.multi>1||s.tool!=='select')return false;
 return !s.dockShown||s.dockTab==='console';
}

/** The dock as it was saved. Before v77 a closed dock was the default and nothing was pinned: those saves come back pinned (a slim bar
    on the CLI). From v77 on, a dock the learner closed stays closed. */
export function savedDock<T extends {open?:boolean;tab?:string;v?:number}>(saved:T|null):{open:boolean;tab:string;min:boolean}{
 if(!saved||typeof saved!=='object')return {open:true,tab:'console',min:true};
 if(saved.v===2)return {open:Boolean(saved.open),tab:saved.tab??'console',min:false};
 return saved.open?{open:true,tab:saved.tab??'console',min:false}:{open:true,tab:'console',min:true};
}
/** first height of the dock: about 30 % of the window, so the CLI shows about ten lines and the map keeps the rest */
export const dockStartHeight=(vh:number)=>Math.max(230,Math.min(300,Math.round(vh*.3)));

/** The CLI takes the keyboard once per deliberate opening. Kept outside the components: another device's terminal mounts fresh, and must
    not take the opening that was already used for the first one. */
let focusTaken=0;
export function takeFocus(key:number):boolean{const fresh=key!==focusTaken&&key>0;focusTaken=key;return fresh;}
