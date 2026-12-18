/* What each stamp, pathway and tool means on a telecom drawing, in plain words, with the standard it comes from.
   One source for the toolbar, the legend, the takeoff and the Learn panel. Standards are named, not quoted. */
import type {MarkupKind,PathwayKind,SymbolKind} from './types.ts';

export type SymbolInfo={label:string;short:string;color:string;
 /** Horizontal cables home-run from this outlet to the telecom room. 0 for the rooms themselves. */cables:number;
 /** Outlet height above finished floor (m) for the vertical part of the run; ceiling devices sit above the ceiling. */mountM:number|'ceiling';
 what:string;why:string;standard?:string};

export const SYMBOL_INFO:Record<SymbolKind,SymbolInfo>={
 'data-drop':{label:'Data outlet (2 jacks)',short:'D',color:'#1d4fa8',cables:2,mountM:0.45,
  what:'A wall faceplate with two jacks. Each jack is its own cable that runs, without splices, back to the telecom room.',
  why:'Every desk or work area needs at least two outlets so a computer and a phone (or two devices) can connect.',standard:'TIA-568.1: at least two outlet/connectors per work area'},
 wap:{label:'Wireless access point',short:'W',color:'#0e7a5b',cables:2,mountM:'ceiling',
  what:'A ceiling outlet for a Wi-Fi access point, powered over the cable (PoE).',
  why:'Two Category 6A cables let a multi-gigabit Wi-Fi 6E / 7 AP use both uplinks and leave a spare for the future.',standard:'TIA TSB-162-A: two Category 6A cables per AP outlet'},
 camera:{label:'IP camera',short:'C',color:'#8a4b0f',cables:1,mountM:'ceiling',
  what:'A security camera outlet, powered over the cable (PoE).',why:'Cameras sit where they can see the door or area, so their runs are often the longest on the floor — check the 90 m limit.'},
 'card-reader':{label:'Card reader',short:'R',color:'#6b3fa0',cables:1,mountM:1.1,
  what:'A badge reader beside a door.',why:'Access-control cabling sometimes goes to the security panel instead of the telecom room — confirm on the security drawings.'},
 phone:{label:'Phone outlet',short:'P',color:'#33454d',cables:1,mountM:0.45,what:'A single jack for a desk or wall phone.',why:'VoIP phones are network devices: they need a jack and a switch port with PoE.'},
 printer:{label:'Printer outlet',short:'Pr',color:'#33454d',cables:1,mountM:0.45,what:'A single jack for a printer or copier.',why:'Shared printers usually sit in a copy room or alcove; plan their jack where the machine goes.'},
 tr:{label:'Telecom room (IDF)',short:'TR',color:'#b42318',cables:0,mountM:0.45,
  what:'The closet where every horizontal cable on the floor ends on a patch panel next to the access switches.',
  why:'Keeping every outlet within 90 m of cable of a telecom room is what keeps Ethernet in spec.',standard:'TIA-569: at least one telecom room per floor; TIA-568: 90 m permanent link'},
 mdf:{label:'Main room (MDF / equipment room)',short:'MDF',color:'#7a1212',cables:0,mountM:0.45,
  what:'The main telecom room where the carrier enters and the backbone to every floor’s telecom room starts.',
  why:'Backbone cabling (usually fiber) links the MDF to each IDF; the MDF also serves outlets near it like any telecom room.',standard:'TIA-569 equipment room and entrance facility'},
};
/** Symbols that are outlets (cable starts here) rather than rooms where cable ends. */
export const OUTLET_SYMBOLS=(Object.keys(SYMBOL_INFO) as SymbolKind[]).filter(k=>SYMBOL_INFO[k].cables>0);
export const isRoomSymbol=(k:SymbolKind)=>k==='tr'||k==='mdf';

export const PATHWAY_INFO:Record<PathwayKind,{label:string;color:string;what:string;why:string;standard?:string}>={
 tray:{label:'Cable tray',color:'#5b6b73',what:'An open ladder or basket tray above the ceiling that carries many cables down the main corridors.',why:'Trays give bundles a clean, supported, reachable path and keep them off the ceiling grid.'},
 conduit:{label:'Conduit',color:'#7a5c00',what:'A pipe for cables through walls, floors or hard ceilings.',
  why:'Long or bent conduit is hard to pull through, so sections stay short and bends few, with a pull box in between.',standard:'TIA-569: no more than two 90° bends and 30 m (100 ft) between pull points'},
 jhook:{label:'J-hook path',color:'#0f6c7a',what:'Hooks fastened to the structure that support cable where there is no tray.',why:'Supports close together stop cables sagging onto the ceiling tiles.',standard:'Supports at no more than 1.5 m (5 ft) apart'},
};
/** TIA-569 allows two 90° bends between pull points: 180° of bending in total. */
export const JHOOK_SPACING_M=1.5,CONDUIT_MAX_BEND_DEG=180,CONDUIT_MAX_RUN_M=30;

export const TOOL_INFO:Record<'select'|'pan'|'calibrate'|MarkupKind,{label:string;key?:string;how:string;why:string}>={
 select:{label:'Select',key:'V',how:'Click a markup to select it; drag to move it; Delete removes it.',why:'Review and correct what is on the sheet.'},
 pan:{label:'Pan',key:'H',how:'Drag to move the sheet. The mouse wheel or pinch zooms around the pointer.',why:'Move around a large drawing without changing anything.'},
 calibrate:{label:'Calibrate',key:'K',how:'Click both ends of a dimension you know (a door, a column line, a printed dimension) and type its real length.',why:'Every length, area and cable estimate depends on the scale, so calibrate first. A written scale note (like 1/8" = 1\'-0") is wrong once a drawing is resized; a dimension or a scale bar resizes with it and stays true.'},
 length:{label:'Length',key:'L',how:'Click two points.',why:'Check a single distance, like a corridor or a room width.'},
 polylength:{label:'Polylength',key:'P',how:'Click each corner of a path, then double-click or press Enter to finish.',why:'Measure a route that turns corners, the way cable really goes.'},
 area:{label:'Area',key:'A',how:'Click each corner, then double-click or press Enter to close.',why:'Floor area decides how many telecom rooms and access points a floor needs.'},
 room:{label:'Room',key:'R',how:'Trace the room’s corners, then name it and choose its type.',why:'Rooms become real rooms in the World building, and they tell the checks which areas are work areas.'},
 wall:{label:'Wall',key:'W',how:'Click both ends of a wall and pick its material.',why:'Walls go into the World building; their material changes how far Wi-Fi reaches.'},
 symbol:{label:'Stamp',key:'S',how:'Choose a stamp, then click where it goes. Each click places one.',why:'Stamps are the counts on a telecom drawing: outlets, APs, cameras and the rooms they home-run to.'},
 pathway:{label:'Pathway',key:'T',how:'Choose tray, conduit or J-hooks, then click along the route and double-click to finish.',why:'Pathways are how the cable physically gets there; their length is part of the bill of materials.'},
 run:{label:'Cable run',key:'C',how:'Start on an outlet, click the route corners, finish on a telecom room.',why:'A drawn run replaces the straight-line estimate with the real route for that outlet.'},
 cloud:{label:'Revision cloud',key:'Q',how:'Drag a box around the area to flag, then add a note.',why:'Clouds mark what changed or needs an answer, like in a real drawing review.'},
 text:{label:'Text note',key:'X',how:'Click, then type the note.',why:'Leave instructions for the installer right on the sheet.'},
};
