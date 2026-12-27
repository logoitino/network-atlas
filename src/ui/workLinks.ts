/* "Working on" links (Ian, 2026-12-17): every open panel that acts on a device says so, and the device on the map wears the
   same accent with a small tag naming the panels. One colour per kind of panel, taken from the highlight theme, so the
   learner can see at a glance which window is changing which box. Pure: Builder passes what is open, the overlay draws. */
import type {HlRole} from './highlightTokens.ts';

export type LinkPanel='configure'|'cli'|'desktop'|'console'|'bottomcli';
export type WorkLink={panel:LinkPanel;device:string;port?:string;label:string;role:HlRole;why:string};
export const LINK_INFO:Record<LinkPanel,{label:string;role:HlRole;where:string;why:string}>={
 configure:{label:'Configure',role:'select',where:'the Configure window on the right',why:'Physical, Config and Datasheet changes in the Configure window apply to this device.'},
 cli:{label:'CLI',role:'select',where:'the CLI in the Configure window',why:'Commands typed in the CLI run on this device.'},
 desktop:{label:'Desktop',role:'select',where:'the Desktop tab',why:'The desktop apps (Command Prompt, browser, Wi-Fi) run on this computer.'},
 console:{label:'Console',role:'tour',where:'the console in the bottom dock',why:'Commands in the bottom dock console run on this device — a second terminal beside the map.'},
 bottomcli:{label:'CLI',role:'tour',where:'the CLI at the bottom',why:'Commands typed in the CLI at the bottom run on this device.'},
};

export type OpenPanels={
 /** device the Configure window shows (and its port when a port card is open) */focus?:{device:string;port?:string};
 /** CLI tab open in the Configure window */cli?:boolean;
 /** the inspector tab when the CLI is closed */tab?:string;
 /** device the bottom-dock console is attached to, when the dock is open on Console */console?:string;
 /** device the CLI at the bottom shows (v77: the default place for the CLI) */bottomCli?:string;
};

export function workLinks(o:OpenPanels):WorkLink[]{
 const out:WorkLink[]=[];
 const add=(panel:LinkPanel,device:string,port?:string)=>{const i=LINK_INFO[panel];out.push({panel,device,...(port?{port}:{}),label:i.label,role:i.role,why:i.why});};
 if(o.focus){const p=o.cli?'cli':o.tab==='desktop'?'desktop':'configure';add(p,o.focus.device,p==='configure'?o.focus.port:undefined);}
 if(o.console)add('console',o.console);
 if(o.bottomCli)add('bottomcli',o.bottomCli);
 return out;
}
/** Links grouped by device, in panel order, so one ring carries every panel that acts on it. */
export function linksByDevice(ls:readonly WorkLink[]):Map<string,WorkLink[]>{
 const m=new Map<string,WorkLink[]>();for(const l of ls)(m.get(l.device)??m.set(l.device,[]).get(l.device)!).push(l);return m;
}
/** Plain sentence for a device's tag (tooltip / screen reader). */
export function linkSentence(name:string,ls:readonly WorkLink[]):string{
 if(!ls.length)return '';
 const where=ls.map(l=>LINK_INFO[l.panel].where);
 return `${name} is open in ${where.length>1?`${where.slice(0,-1).join(', ')} and ${where[where.length-1]}`:where[0]}.`;
}
