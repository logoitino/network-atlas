/* In-memory session snapshots for surfaces that unmount when switching views or workspaces.
   Board-scoped: resetBoardSurfaceState() clears every entry when a new lab/project replaces the board.
   No storage dependency — works identically inside sandboxed iframes (Meta Artifacts). */
import type {CliSession} from '../manage.ts';
import type {Device} from '../board.ts';
import type {Pager} from './cliKit.tsx';
import type {Cam} from '../motion/mapCamera.ts';

export type LiveCliSnapshot={session:CliSession;log:string;history:string[];draft:string;activePort:string};
export type DockCliSnapshot={session:CliSession;log:string;history:string[];draft:string};
export type DesktopAppId='ip'|'wifi'|'cmd'|'web'|'mail';
export type HostPromptSnapshot={log:string;/** the half-typed line of the Desktop tab's prompt */cmd:string;/** …and of the one in the bottom panel */dockCmd?:string;hist:string[];remotePs:string|null;
 /** where the session is: a page waiting at --More--, and the device it is logged in to (both prompts of one computer show the same) */pager?:Pager|null;pgSes?:CliSession;remoteDev?:Device};
export type DiagramSnapshot={base:{w:number;h:number};cam:Cam;vlan?:number;plan:boolean;grp:boolean;panel:boolean};
export type DcFloorSnapshot={
 hallId?:string;view:{s:number;x:number;y:number};layers:string[];show3D:boolean;
 mode:'design'|'monitor'|'bringup';tab:string;sel?:string;panelBy:Record<string,boolean>;legendOpen:boolean;
};
export type WorldSnapshot={
 view:{cx:number;cy:number;k:number};touched:boolean;selSite?:string;focus?:string;floor:number;
 query:string;ov:{wifi:boolean;cabling:boolean;power:boolean;whatif:boolean};band:'2.4'|'5'|'6';
};

const cliMap=new Map<string,LiveCliSnapshot>();
const dockCliMap=new Map<string,DockCliSnapshot>();
const desktopApps=new Map<string,DesktopAppId>();
const hostPrompts=new Map<string,HostPromptSnapshot>();
let diagramSnap:DiagramSnapshot|undefined;
const dcFloorMap=new Map<string,DcFloorSnapshot>();
let worldSnap:WorldSnapshot|undefined;
let generation=0;

export const boardGeneration=():number=>generation;
const currentGen=(gen?:number)=>gen===undefined||gen===generation;

export const readCliState=(deviceId:string):LiveCliSnapshot|undefined=>cliMap.get(deviceId);
export const writeCliState=(deviceId:string,s:LiveCliSnapshot,gen?:number)=>{if(currentGen(gen))cliMap.set(deviceId,s);};
export const readDockCliState=(deviceId:string):DockCliSnapshot|undefined=>dockCliMap.get(deviceId);
export const writeDockCliState=(deviceId:string,s:DockCliSnapshot,gen?:number)=>{if(currentGen(gen))dockCliMap.set(deviceId,s);};
export const readDesktopApp=(deviceId:string):DesktopAppId|undefined=>desktopApps.get(deviceId);
export const writeDesktopApp=(deviceId:string,app:DesktopAppId,gen?:number)=>{if(currentGen(gen))desktopApps.set(deviceId,app);};
export const readHostPrompt=(deviceId:string):HostPromptSnapshot|undefined=>hostPrompts.get(deviceId);
export const writeHostPrompt=(deviceId:string,s:HostPromptSnapshot,gen?:number)=>{if(currentGen(gen))hostPrompts.set(deviceId,s);};
export const readDiagramState=():DiagramSnapshot|undefined=>diagramSnap;
export const writeDiagramState=(s:DiagramSnapshot,gen?:number)=>{if(currentGen(gen))diagramSnap=s;};
export const readDcFloorState=(siteId:string):DcFloorSnapshot|undefined=>dcFloorMap.get(siteId);
export const writeDcFloorState=(siteId:string,s:DcFloorSnapshot,gen?:number)=>{if(currentGen(gen))dcFloorMap.set(siteId,s);};
export const readWorldState=():WorldSnapshot|undefined=>worldSnap;
export const writeWorldState=(s:WorldSnapshot,gen?:number)=>{if(currentGen(gen))worldSnap=s;};

export function resetBoardSurfaceState(){
 generation++;
 cliMap.clear();
 dockCliMap.clear();
 desktopApps.clear();
 hostPrompts.clear();
 diagramSnap=undefined;
 dcFloorMap.clear();
 worldSnap=undefined;
}
