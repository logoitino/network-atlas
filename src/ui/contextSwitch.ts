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

export function dismissFor(kind:SwitchKind,s:{dockOpen:boolean;dockTab:DockTab;simMode:'realtime'|'simulation'}):{overlays:ToolOverlay[];closeDock:boolean;learnPanels:boolean;closeExercisePanel:boolean}{
 const learnPanels=kind==='exercise'||kind==='exercise-panel'||kind==='exercise-resume';
 /* a board switch that leaves the exercise behind closes its panel (as its × does): the old exercise's tasks never sit over a new board */
 const closeExercisePanel=!learnPanels&&kind!=='view';
 if(kind==='view')return {overlays:[...VIEW_LIGHT],closeDock:false,learnPanels,closeExercisePanel};
 if(kind==='exercise-resume')return {overlays:[...COVERING],closeDock:false,learnPanels,closeExercisePanel};
 // Simulation playback lives in the dock: while Simulation mode is on, its tab stays (Realtime closes it the usual way)
 const keepSim=s.dockTab==='sim'&&s.simMode==='simulation';
 return {overlays:[...TOOL_OVERLAYS],closeDock:kind!=='activity'&&s.dockOpen&&!keepSim,learnPanels,closeExercisePanel};
}

/** Is an exercise running on this board? Its start turns it on; a view switch or opening its panel leaves it; any other switch
    (a lab, file, project, guide, Activity reset) leaves the exercise behind. Closing the panel with × doesn't end it: the learner
    is still working the exercise. Not saved, so a reload starts "not live" (the full dismiss is the safe side). exState alone
    can't say this: it outlives the exercise (×, finishing, another lab) and is even saved. */
export function nextExerciseLive(live:boolean,kind:SwitchKind):boolean{
 return kind==='exercise'?true:kind==='view'||kind==='exercise-panel'||kind==='exercise-resume'?live:false;
}

/** The dock as restored from localStorage: the instrument isn't saved, so a dock saved open on Test & tools would come back as an
    empty "Pick an instrument" picker over whatever opens next (an exercise from the catalog, a project). It comes back closed. */
export function restoredDock<T extends {open?:boolean;tab?:DockTab}>(saved:T|null):T|{open:false;tab:DockTab}|null{
 return saved&&saved.open&&saved.tab==='tools'?{open:false,tab:'events'}:saved;
}
