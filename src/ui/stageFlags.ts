/* v45 QA P2-13: stage-wide `:has()` selectors made every DOM change under the stage re-match ~15k elements (100–300 ms on
   large boards, and on every forced layout read). The few "is X open anywhere in the stage" questions are answered here
   instead — a MutationObserver (batched to one frame) toggles plain classes, and the CSS keys off those classes. */
const FLAGS:[string,string,'stage'|'main'|'body'][]=[
 ['has-stepper','.dock-stepper:not(.hud-stepper)','stage'],
 ['has-career','.career-host','stage'],
 ['has-level-complete','.level-complete-host','stage'],
 ['has-teach-float','.teach-toast:not(.docked)','stage'],
 ['has-lg-tr','.live-guide.at-tr','stage'],
 ['has-check','.check-panel:not(.compact)','stage'],
 ['has-g2','aside.guide2:not([hidden])','stage'],
 ['has-g2dock','.guide2.g2-dock:not(.g2-collapsed):not([hidden]),aside.mission-host:not([hidden])','stage'],
 ['has-g2rail','.guide2.g2-dock.g2-collapsed:not([hidden])','stage'],
 ['has-diagram','.map-stage.diagram-on','stage'],
 /* the Build steps move clear of the view cube (builder-workflow.css `.lab-stage.has-viewcube .dock-stepper`). The cube mounts
    on its own state once it finds the 3D rig, so these are watched here, not set in a Builder render (that left the steps
    jumping at some later, unrelated render — after the device card had already been placed) */
 ['has-viewcube','.viewcube','stage'],
 ['has-subbar','.scene-subbar','stage'],
 ['has-check-sheet','.check-panel.sheet','main'],
 ['has-check-sheet','.check-panel.sheet','body'],
 ['has-crumb-world','main.builder .breadcrumb .crumb-world','body'],
];
export function watchStageFlags(main:HTMLElement):()=>void{
 let raf=0;
 const apply=()=>{raf=0;const stage=main.querySelector('.lab-stage') as HTMLElement|null;
  for(const [cls,sel,where] of FLAGS){const el=where==='stage'?stage:where==='main'?main:document.body;if(!el)continue;const scope:ParentNode=where==='body'?document:main;
   const on=Boolean(scope.querySelector(sel));if(el.classList.contains(cls)!==on)el.classList.toggle(cls,on);}};
 const mo=new MutationObserver(()=>{if(!raf)raf=requestAnimationFrame(apply);});
 mo.observe(main,{subtree:true,childList:true,attributes:true,attributeFilter:['class']});apply();
 return()=>{mo.disconnect();if(raf)cancelAnimationFrame(raf);};
}
