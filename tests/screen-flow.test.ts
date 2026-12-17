/* Unit tests for Apple-grade screen transition metadata, chrome anchoring, and unbroken cross-screen surface state. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {classifyRouteTransition,chromeForKind} from '../src/motion/transitionMeta.ts';
import {
 boardGeneration,
 readCliState,writeCliState,
 readDockCliState,writeDockCliState,
 readDesktopApp,writeDesktopApp,
 readHostPrompt,writeHostPrompt,
 readDiagramState,writeDiagramState,
 readDcFloorState,writeDcFloorState,
 readWorldState,writeWorldState,
 resetBoardSurfaceState,
} from '../src/ui/surfaceState.ts';

test('classifyRouteTransition assigns calm chrome anchoring and directional motion by navigation intent',()=>{
 assert.deepEqual(classifyRouteTransition('network','studio/plan',0),{kind:'page',dir:'none',chrome:'nav'});
 assert.deepEqual(classifyRouteTransition('studio/plan','network',-1),{kind:'page',dir:'back',chrome:'nav'});
 assert.deepEqual(classifyRouteTransition('network','studio/plan',1),{kind:'page',dir:'forward',chrome:'nav'});
 assert.deepEqual(classifyRouteTransition('studio/plan','studio/design',0),{kind:'studio-step',dir:'forward',chrome:'nav'});
 assert.deepEqual(classifyRouteTransition('studio/design','studio/plan',0),{kind:'studio-step',dir:'back',chrome:'nav'});
 assert.deepEqual(classifyRouteTransition('studio/materials','studio/build',-1),{kind:'studio-step',dir:'back',chrome:'nav'});
 // Start screen covers the top nav (z-index 200): never lift nav above it during a transition.
 assert.deepEqual(classifyRouteTransition('network','start',0),{kind:'start',dir:'back',chrome:'none'});
 assert.deepEqual(classifyRouteTransition('start','network',0),{kind:'start',dir:'forward',chrome:'none'});
 assert.equal(chromeForKind('view'),'hud');
 assert.equal(chromeForKind('chassis'),'hud');
 assert.equal(chromeForKind('page'),'nav');
 assert.equal(chromeForKind('studio-step'),'nav');
 assert.equal(chromeForKind('start'),'none');
 assert.equal(chromeForKind('screen'),'none');
});

test('surfaceState preserves CLI, Desktop prompt, Diagram, DC Floor and World state across unmounts and resets on board replace',()=>{
 resetBoardSurfaceState();
 const cli={session:{mode:'config'} as never,log:'SW1(config)#\n',history:['conf t','enable'],draft:'vlan 20',activePort:'Gi1/0/1'};
 writeCliState('sw1',cli);
 assert.deepEqual(readCliState('sw1'),cli);

 const dock={session:{mode:'priv'} as never,log:'SW1# show vlan\n',history:['show vlan'],draft:'show ip'};
 writeDockCliState('sw1',dock);
 assert.deepEqual(readDockCliState('sw1'),dock);

 writeDesktopApp('pc1','cmd');
 assert.equal(readDesktopApp('pc1'),'cmd');
 writeHostPrompt('pc1',{log:'C:\\>ipconfig\n10.0.10.11\n',cmd:'ping 10.0.10.1',hist:['ipconfig'],remotePs:null});
 assert.equal(readHostPrompt('pc1')?.cmd,'ping 10.0.10.1');

 writeDiagramState({base:{w:900,h:600},cam:{x:40,y:-20,zoom:1.6},vlan:10,plan:true,grp:false,panel:true});
 assert.deepEqual(readDiagramState(),{base:{w:900,h:600},cam:{x:40,y:-20,zoom:1.6},vlan:10,plan:true,grp:false,panel:true});

 writeDcFloorState('dc-site',{hallId:'hall-2',view:{s:36,x:10,y:-15},layers:['power','cooling'],show3D:true,mode:'monitor',tab:'power',sel:'slot-1',panelBy:{design:false,monitor:true,bringup:true},legendOpen:true});
 assert.equal(readDcFloorState('dc-site')?.hallId,'hall-2');
 assert.equal(readDcFloorState('dc-site')?.show3D,true);

 writeWorldState({view:{cx:120,cy:-40,k:0.42},touched:true,selSite:'hq',focus:'hq',floor:2,query:'core',ov:{wifi:true,cabling:false,power:true,whatif:false},band:'6'});
 assert.equal(readWorldState()?.floor,2);
 assert.equal(readWorldState()?.ov.wifi,true);

 // Loading a new lab/project clears every board-scoped surface snapshot cleanly and rejects stale-generation writes.
 const staleGen=boardGeneration();
 resetBoardSurfaceState();
 assert.equal(boardGeneration(),staleGen+1);
 writeDiagramState({base:{w:900,h:600},cam:{x:40,y:-20,zoom:1.6},vlan:10,plan:true,grp:true,panel:true},staleGen);
 writeCliState('sw1',cli,staleGen);
 writeDcFloorState('dc-site',{hallId:'hall-2',view:{s:36,x:10,y:-15},layers:['power'],show3D:true,mode:'monitor',tab:'power',sel:'slot-1',panelBy:{},legendOpen:true},staleGen);
 writeWorldState({view:{cx:120,cy:-40,k:0.42},touched:true,selSite:'hq',focus:'hq',floor:2,query:'core',ov:{wifi:true,cabling:false,power:true,whatif:false},band:'6'},staleGen);
 assert.equal(readCliState('sw1'),undefined);
 assert.equal(readDockCliState('sw1'),undefined);
 assert.equal(readDesktopApp('pc1'),undefined);
 assert.equal(readHostPrompt('pc1'),undefined);
 assert.equal(readDiagramState(),undefined);
 assert.equal(readDcFloorState('dc-site'),undefined);
 assert.equal(readWorldState(),undefined);
});

test('workspace-navigation.css anchors chrome safely, supports directional transitions and honours reduced motion',()=>{
 const css=readFileSync(new URL('../src/ui/workspace-navigation.css',import.meta.url),'utf8');
 assert.match(css,/data-vt-chrome="nav".*nav\.workspaces/s,'nav chrome anchors on page/studio transitions');
 assert.match(css,/data-vt-chrome="hud".*header\.lab-hud-top/s,'Builder HUD anchors on sub-view transitions');
 assert.match(css,/view-transition-name:\s*atlas-nav/,'shared top bar transition name');
 assert.match(css,/view-transition-name:\s*atlas-hud/,'shared Builder HUD transition name');
 assert.match(css,/data-vt-dir="forward"/,'forward directional transition');
 assert.match(css,/data-vt-dir="back"/,'back directional transition');
 assert.match(css,/prefers-reduced-motion:\s*reduce/,'reduced motion disables view-transition animations');
});
