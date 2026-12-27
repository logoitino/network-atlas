/* First-run onboarding tour. Targets are CSS selectors that exist in the built app (verified by tests/tour.py
   against network-atlas-uplink-pilot.html). `action` says what the learner (or the tour) must do first so the
   target is on screen; `requires` names the earlier step whose action makes it visible. */
export type TourStep={id:string;target:string;title:string;body:string;placement:'top'|'bottom'|'left'|'right'|'auto';action?:string;requires?:string};

export const TOUR_STEPS:TourStep[]=[
 {id:'menu',target:'nav.menu-bar[role="menubar"]',title:'Menu bar',placement:'bottom',
  body:'Everything lives here: File (open, import, export), Edit (undo, history, pointer modes), View, Insert, Simulate, Analyse, Labs and Learn. Press Esc (or Skip tour) to leave the tour at any time.'},
 {id:'tray',target:'section.device-tray',title:'Device library',placement:'auto',
  body:'Real hardware by category — switches, routers, firewalls, OCP open DC gear, servers, wireless and end devices. On a wide screen it stays docked on the left, beside the map; drag its grip to move it to any edge.'},
 {id:'add-device',target:'section.device-tray .tray-strip .palette-tile',title:'Add a device',placement:'auto',action:'Click a tile (or drag it onto the canvas) to add that device.',
  body:'Click or drag any tile onto the canvas. Start with a switch and a couple of PCs.'},
 {id:'connections',target:'.tray-cats [role="tab"][aria-label="Connections"]',title:'Connections',placement:'auto',action:'Open the Connections tab.',
  body:'Cables live here: copper, multimode and single-mode fiber, DACs. Pick one, then click two ports.'},
 {id:'auto-cable',target:'.tray-strip [aria-label="Automatic connection"]',title:'Automatic cable',placement:'auto',requires:'connections',action:'Pick Automatic connection, then click two devices.',
  body:'Not sure which cable? Automatic picks a compatible cable and free ports for you — then explains its choice.'},
 {id:'select',target:'svg g.schematic-device',title:'Select a device',placement:'right',requires:'add-device',action:'Click a device on the canvas.',
  body:'Click any device to select it. Its command line opens at the bottom of the screen, and the inspector on the right holds its settings.'},
 {id:'inspector',target:'.inspector-bar[role="tablist"]',title:'Inspector: Physical · Config · CLI',placement:'left',requires:'select',
  body:'Physical shows the real faceplate and ports, Config lets you set things with forms, and CLI is a full console (IOS, IOS XR, NX-OS, EOS, Junos, SONiC) across the bottom of the screen. View ▸ CLI puts it in this panel instead.'},
 {id:'work-link',target:'.work-link',title:'What each panel is working on',placement:'auto',requires:'select',
  body:'The device an open panel acts on wears that panel’s colour and a tag naming it — Configure or Desktop in the selection colour, the CLI at the bottom in its own colour (both follow your Highlights settings). When two panels act on different devices, you can always tell which window changes which box.'},
 {id:'link-chip',target:'.ws-inspector .link-chip',title:'The panel’s own tag',placement:'auto',requires:'select',
  body:'Each panel names its device in its header. Point at the name to light the device up on the map; click it to bring the device into view.'},
 {id:'assistant',target:'.tool-rail button[aria-label="Assistant"]',title:'Assistant (L)',placement:'right',
  body:'Ask what to do next, get suggestions for your design and plain-English explanations.'},
 {id:'health',target:'.tool-rail button[aria-label="Health check"]',title:'Health check (K)',placement:'right',
  body:'Finds problems — dark links, VLAN mismatches, missing gateways — and offers a fix for each.'},
 {id:'exercises',target:'.tool-rail button[aria-label="Guided exercises"]',title:'Guided exercises (G)',placement:'right',
  body:'Step-by-step labs from "Meet your switch" to data-center fabrics, with hints and live checks.'},
 {id:'undo',target:'.menu-bar .menu-top:nth-child(2) > [role="menuitem"]',title:'Undo and history',placement:'bottom',action:'Open Edit to see Undo, Redo and Change history.',
  body:'Every change can be undone (Ctrl+Z). Edit → Change history shows each step and lets you jump back.'},
 {id:'osi',target:'.tool-rail button[aria-label="OSI layers"]',title:'OSI layers (O)',placement:'right',
  body:'Follow a packet through all 7 layers and see exactly where — and why — it stops.'},
 {id:'export',target:'.menu-bar .menu-top:nth-child(1) > [role="menuitem"]',title:'Export (Ctrl+E)',placement:'bottom',action:'Open File → Project details & export…',
  body:'Export your design: diagrams, bill of materials, cabling schedule and device configs.'},
];
export const tourStep=(id:string)=>TOUR_STEPS.find(s=>s.id===id);
/** Footer line for every tour card (v33 A22): how to leave. */
export const TOUR_FOOTER='Esc to exit';
