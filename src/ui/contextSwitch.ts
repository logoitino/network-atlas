/* Task 0 (Ian, 2026-12-10): "all toolbox exits/minimize/cancels after opening up a different exercise, start a new build, project etc".
   One rule for every context switch, so the new screen is never hidden behind a tool from the old one. Builder.tsx maps each key to
   its setter (`closeTool`) and applies `dismissFor` from `dismissToolboxes(kind)`. Pure: node tests import it (no JSX). */

/** What just happened. Full switches: a new board or a learning flow starts. `activity`: the Activity panel (in the dock's Check tab)
    reset its board. `view`: World / Data Center / Network Builder navigation (the same work, seen another way). `exercise-resume`:
    the exercise panel reopened (⌥G) while an exercise runs: not a switch, so only what would cover the panel goes. */
export type SwitchKind='exercise'|'lab'|'new'|'open'|'project'|'guide'|'view'|'activity'|'exercise-panel'|'exercise-resume';
/** the bottom dock's tabs (mirrors DockTab in BottomDock.tsx, kept local so this module stays JSX-free) */
type DockTab='events'|'sim'|'pdus'|'console'|'check'|'tools';

/** Everything a context switch puts away: open tools, tool panels and armed tools. (The dock itself is `closeDock`.) */
export const TOOL_OVERLAYS=['instrument','traffic','osi','path','explain','inspect','planner','failureLab','aiJob','unifi','configDiff','history','highlightSettings','complexPdu','contextMenu','cable','pendingCable','autoCable','toolMode','heldOptic','portSel','swapJob'] as const;
export type ToolOverlay=typeof TOOL_OVERLAYS[number];
/** What stays: the learning surfaces the switch itself opens or keeps (exercise panel, how-to, build guide, mission, walk-through,
    learn host, career), the user's own layout and preferences (settings, workspace layout, dock window mode, level, tray, optics
    tray) and the Build / Configure workflow panel. Documented so nobody adds one of these to TOOL_OVERLAYS by accident. Two have
    their own rule in dismissFor: the exercise panel (guideOpen) closes on a board switch that leaves the exercise behind
    (closeExercisePanel), and the learning panels close for every exercise kind (learnPanels). */
export const KEPT=['guideOpen','exState','howto','guide','mission','walk','learnHost','careerOpen','howtoOpen','settings','wsLayout','dockMode','level','tray','opticsTray','workflow'] as const;

/** The How-to library, the learning panel (Academy / Learning path / Handbook) and the Career path: kept by most switches (the
    Academy loads its tickets through a board switch), but they share the right-side .path-host (z 12) that covers the exercise
    panel (z 8), so every exercise kind closes them. */
export const LEARN_PANELS=['howtoOpen','learnHost','careerOpen'] as const;
/** the context menu and the right-side panels (.path-host) that cover whatever opens next */
const COVERING:readonly ToolOverlay[]=['contextMenu','path','failureLab','aiJob'];
/** A view switch keeps the dock and the instrument (the same board): only armed tools and the covering panels go. */
const VIEW_LIGHT:readonly ToolOverlay[]=['pendingCable','autoCable','toolMode','heldOptic','portSel',...COVERING];

/* Simulation playback lives in the dock: in Simulation mode its Simulation tab and its PDUs / Scenarios tab (the captured frames and the
   scenario list) stay; before 2026-12-13 a lab load closed the dock on PDUs / Scenarios (HANDOFF task 0 'Still open') */
export const simKeeps=(s:{dockTab:DockTab;simMode:'realtime'|'simulation'})=>s.simMode==='simulation'&&(s.dockTab==='sim'||s.dockTab==='pdus');
export function dismissFor(kind:SwitchKind,s:{dockOpen:boolean;dockTab:DockTab;simMode:'realtime'|'simulation'}):{overlays:ToolOverlay[];closeDock:boolean;learnPanels:boolean;closeExercisePanel:boolean;forgetTicket:boolean}{
 /* a kept Academy ticket belongs to the board it broke: every switch that brings a new board forgets it (Builder skips the Academy's own) */
 const forgetTicket=kind!=='view'&&kind!=='exercise-panel'&&kind!=='exercise-resume';
 const learnPanels=kind==='exercise'||kind==='exercise-panel'||kind==='exercise-resume';
 /* a board switch that leaves the exercise behind closes its panel (as its × does): the old exercise's tasks never sit over a new board */
 const closeExercisePanel=!learnPanels&&kind!=='view';
 if(kind==='view')return {overlays:[...VIEW_LIGHT],closeDock:false,learnPanels,closeExercisePanel,forgetTicket};
 if(kind==='exercise-resume')return {overlays:[...COVERING],closeDock:false,learnPanels,closeExercisePanel,forgetTicket};
 // Simulation playback lives in the dock: while Simulation mode is on, its tab stays (Realtime closes it the usual way)
 const keepSim=simKeeps(s);
 return {overlays:[...TOOL_OVERLAYS],closeDock:kind!=='activity'&&s.dockOpen&&!keepSim,learnPanels,closeExercisePanel,forgetTicket};
}

/** Is an exercise running on this board? Its start turns it on; a view switch or opening its panel leaves it; any other switch
    (a lab, file, project, guide, Activity reset) leaves the exercise behind. Closing the panel with × doesn't end it: the learner
    is still working the exercise. Not saved, so a reload starts "not live" (the full dismiss is the safe side). exState alone
    can't say this: it outlives the exercise (×, finishing, another lab) and is even saved. */
export function nextExerciseLive(live:boolean,kind:SwitchKind):boolean{
 return kind==='exercise'?true:kind==='view'||kind==='exercise-panel'||kind==='exercise-resume'?live:false;
}

/** The dock as restored (from localStorage, or after another workspace): the instrument isn't saved, so a dock left open on Test & tools
    would come back as an empty "Pick an instrument" picker over whatever opens next (an exercise from the catalog, a project). It comes
    back as the slim bar on the CLI (v77; before that it came back closed). */
export function restoredDock<T extends {open?:boolean;tab?:DockTab}>(saved:T):T|{open:true;tab:DockTab;min:true}{
 return saved.open&&saved.tab==='tools'?{open:true,tab:'console',min:true}:saved;
}

/* Task 0 follow-up (Ian: "toolboxes automatically minimize or exit and shows … whatever the next toolbox i open"). Tool to tool:
   the panel just opened is in front and nothing covers it. Ian's calls (2026-12-10): the strict v33 rule (any panel closes every
   other one, even where they don't overlap), panels end above a docked dock (it is a row of its own below the stage), a floating dock (z 40, over
   everything) is minimized, and the Academy closes like any panel but keeps its running ticket (Academy.tsx `kept`). */
/** tool panels: the right-side .path-host ones (path, fail, ai, unifi), the top-left box (explain, inspect, osi, history), the
    Assistant (planner), Traffic and the procedure library. Keys match panelFlags in Builder.tsx. */
export const TOOL_PANELS=['path','fail','ai','unifi','planner','traffic','osi','history','explain','inspect','proc'] as const;
/** learning panels: How-to library, learning host (Learning path / Academy / Handbook / Protocol Lab), Career path */
export const LEARN_FRONT=['howto','learn','career'] as const;
export const FRONT_PANELS=[...TOOL_PANELS,...LEARN_FRONT] as const;
export type FrontPanel=typeof FRONT_PANELS[number];
export type DockMode='docked'|'minimized'|'floating';
/** What opening `opened` puts away. A panel: every other panel, and a floating dock is minimized unless the panel was opened from
    inside it (Explain from an Events line) or it is the Simulation tab in Simulation mode (playback lives there). An instrument or a
    dock tab opened from outside the dock: every tool panel (from inside the dock, e.g. its own instrument picker: nothing); the learning panels stay (they sit above a docked dock). The exercise
    panel, Configure and a docked dock are never put away: a panel is drawn in front of the exercise panel and above the dock. */
export function frontFor(opened:FrontPanel|'instrument'|'dock',s:{dockOpen:boolean;dockMode:DockMode|null;dockTab:DockTab;simMode:'realtime'|'simulation';fromDock:boolean}):{close:FrontPanel[];minimizeDock:boolean}{
 if(opened==='instrument'||opened==='dock')return {close:s.fromDock?[]:[...TOOL_PANELS],minimizeDock:false};
 const keepSim=simKeeps(s);
 return {close:FRONT_PANELS.filter(k=>k!==opened),minimizeDock:s.dockOpen&&s.dockMode==='floating'&&!s.fromDock&&!keepSim};
}

/** the dock window (BottomDock.tsx DockWin). Minimizing remembers where the dock was, so restoring a dock that was floating puts it
    back where the learner left it instead of docking it below the map. */
export type DockWinLike={mode:DockMode;back?:'docked'|'floating'};
export const minimizeWin=<T extends DockWinLike>(w:T):T=>w.mode==='minimized'?w:{...w,mode:'minimized',back:w.mode};
export const restoreWin=<T extends DockWinLike>(w:T):T=>w.mode==='minimized'?{...w,mode:w.back??'docked'}:w;
