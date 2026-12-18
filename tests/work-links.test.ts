import assert from 'node:assert/strict';
import test from 'node:test';
import {defaultLayout,dockPanel,floatPanel,resizeDocked,parseLayout,trayHome,LEFT_TRAY_MIN_W,LEFT_TRAY_SIZE,leftTraySize} from '../src/ui/layout/workspaceLayout.ts';
import {LINK_INFO,linkSentence,linksByDevice,workLinks} from '../src/ui/workLinks.ts';

test('wide desktops dock the device library on the left; narrower windows keep the bottom strip',()=>{
 assert.equal(trayHome(1440),'left');assert.equal(trayHome(LEFT_TRAY_MIN_W),'left');assert.equal(trayHome(LEFT_TRAY_MIN_W-1),'bottom');
 const wide=defaultLayout(1440);assert.equal(wide.tray.edge,'left');assert.equal(wide.tray.size,LEFT_TRAY_SIZE);assert.equal(wide.inspector.edge,'right');assert.equal(wide.rail.edge,'left');
 assert.equal(defaultLayout(1200).tray.size,leftTraySize(1200));assert.ok(leftTraySize(1200)<LEFT_TRAY_SIZE);
 assert.equal(defaultLayout(1024).tray.edge,'bottom');assert.equal(defaultLayout(1024).tray.size,78);
});

test('saved layouts: an untouched v1 tray moves to the new home, a tray the learner placed stays put',()=>{
 const v1=(tray:object)=>JSON.stringify({v:1,tray,rail:{mode:'dock',edge:'left',size:44,float:{x:0,y:0,w:44,h:260}},inspector:{mode:'dock',edge:'right',size:420,float:{x:0,y:0,w:420,h:560}}});
 const untouched=parseLayout(v1({mode:'dock',edge:'bottom',size:78,float:{x:80,y:120,w:560,h:300}}),1440);
 assert.equal(untouched.tray.edge,'left');assert.equal(untouched.v,2);assert.equal(untouched.inspector.size,420,'other panels keep their saved state');
 assert.equal(parseLayout(v1({mode:'dock',edge:'bottom',size:160,float:{x:80,y:120,w:560,h:300}}),1440).tray.edge,'bottom','a resized bottom tray was chosen');
 assert.equal(parseLayout(v1({mode:'dock',edge:'right',size:300,float:{x:80,y:120,w:560,h:300}}),1440).tray.edge,'right');
 assert.equal(parseLayout(v1({mode:'float',edge:'bottom',size:78,float:{x:80,y:120,w:560,h:300}}),1440).tray.mode,'float');
 // v2: a placed tray is kept on any width; an unplaced one follows the window it is opened in
 assert.equal(parseLayout(JSON.stringify({...defaultLayout(1440),trayPlaced:true,tray:{...defaultLayout(1024).tray}}),1440).tray.edge,'bottom');
 assert.equal(parseLayout(JSON.stringify(defaultLayout(1024)),1440).tray.edge,'left','a layout saved narrow without placing the tray still gets the left library wide');
 assert.equal(parseLayout(JSON.stringify(defaultLayout(1440)),1000).tray.edge,'bottom','and the reverse');
 assert.equal(parseLayout(v1({mode:'dock',edge:'right',size:300,float:{x:80,y:120,w:560,h:300}}),1000).trayPlaced,true);
 assert.equal(untouched.trayPlaced,undefined);
 assert.equal(parseLayout(null,1100).tray.edge,'bottom');assert.equal(parseLayout('{bad',1440).tray.edge,'left');
});

test('docking, floating or resizing the tray marks it placed; other panels do not',()=>{
 const d=defaultLayout(1440);
 assert.equal(dockPanel(d,'tray','bottom').trayPlaced,true);assert.equal(floatPanel(d,'tray').trayPlaced,true);assert.equal(resizeDocked(d,'tray',320).trayPlaced,true);
 assert.equal(dockPanel(d,'inspector','left').trayPlaced,undefined);assert.equal(resizeDocked(d,'inspector',420).trayPlaced,undefined);
});

test('working-on links: one per open panel, the CLI and Desktop take the Configure slot, the console adds its own',()=>{
 assert.deepEqual(workLinks({}),[]);
 const cfg=workLinks({focus:{device:'sw1',port:'Cu1'},tab:'config'});
 assert.deepEqual(cfg.map(l=>[l.panel,l.device,l.port,l.role]),[['configure','sw1','Cu1','select']]);
 assert.equal(workLinks({focus:{device:'sw1',port:'Cu1'},cli:true})[0].panel,'cli');
 assert.equal(workLinks({focus:{device:'sw1',port:'Cu1'},cli:true})[0].port,undefined,'the CLI acts on the whole device');
 assert.equal(workLinks({focus:{device:'pc1'},tab:'desktop'})[0].panel,'desktop');
 const both=workLinks({focus:{device:'sw1'},cli:true,console:'r1'});
 assert.deepEqual(both.map(l=>[l.panel,l.device,l.role]),[['cli','sw1','select'],['console','r1','tour']]);
 const same=linksByDevice(workLinks({focus:{device:'sw1'},console:'sw1'}));
 assert.deepEqual([...same.keys()],['sw1']);assert.deepEqual(same.get('sw1')!.map(l=>l.label),['Configure','Console']);
 assert.equal(linkSentence('SW1',same.get('sw1')!),'SW1 is open in the Configure window on the right and the console in the bottom dock.');
 for(const [k,v] of Object.entries(LINK_INFO))assert.ok(v.why.length>30&&v.where.length>5,k);
});
