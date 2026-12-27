import assert from 'node:assert/strict';
import test from 'node:test';
import {cliKindOf,clickOpensCli,closeTab,dockStartHeight,MAX_CLI_TABS,pruneTabs,savedDock,showTab,takeFocus,type CliTab} from '../src/ui/cliDock.ts';
import {workLinks,linkSentence} from '../src/ui/workLinks.ts';
import type {Device} from '../src/board.ts';
import {SPECS} from '../src/specs/index.ts';
import {cliAccess} from '../src/cli/appliance.ts';
import {hasFacilityPanel} from '../src/dc/devicePower.ts';
import {isHost} from '../src/ui/hostKind.ts';

const dev=(kind:string,modelKey?:string)=>({id:'x',name:'X',kind,modelKey,disabled:[],power:true,vlan:1,x:0,y:0} as unknown as Device);

test('what a click can open: a console, a computer\'s prompt, or nothing',()=>{
 assert.equal(cliKindOf(dev('switch','c9300-48p')),'cli');assert.equal(cliKindOf(dev('router','isr4331')),'cli');assert.equal(cliKindOf(dev('firewall','fortigate-100f')),'cli');
 assert.equal(cliKindOf(dev('workstation','optiplex-7010t')),'host');assert.equal(cliKindOf(dev('server','r760')),'host');
 assert.equal(cliKindOf(dev('patch')),'none');assert.equal(cliKindOf(dev('power')),'none');assert.equal(cliKindOf(undefined),'none');
});

test('every device in the library has exactly the command line the side panel gives it',()=>{
 let n=0;for(const model of Object.keys(SPECS))for(const kind of ['switch','router','firewall','server','workstation','phone','ap','patch','power']){const d=dev(kind,model),k=cliKindOf(d),a=cliAccess(d);n++;
  const tab=kind!=='patch'&&kind!=='power'&&a!=='none'&&!hasFacilityPanel(d)&&(!isHost(d)||a==='cli'); // the CLI tab's own condition in Builder.tsx
  assert.equal(k==='cli',tab,`${kind} ${model}`);if(k==='host')assert.ok(isHost(d)&&kind!=='ap',`${kind} ${model}`);}
 assert.ok(n>500);
});

test('tabs: a clicked device is a preview the next click replaces; a used one stays',()=>{
 let t:CliTab[]=[];t=showTab(t,'a');t=showTab(t,'b');assert.deepEqual(t,[{id:'b'}]);
 t=showTab(t,'b',true);t=showTab(t,'c');t=showTab(t,'d');assert.deepEqual(t,[{id:'b',keep:true},{id:'d'}]);
 assert.equal(showTab(t,'b'),t,'going back to a tab changes nothing');
 for(let i=0;i<30;i++)t=showTab(t,`k${i}`,true);assert.equal(t.length,MAX_CLI_TABS);assert.equal(t[t.length-1].id,'k29');
});

test('closing a tab shows its neighbour; closing another one changes nothing on screen',()=>{
 const t:CliTab[]=[{id:'a',keep:true},{id:'b',keep:true},{id:'c',keep:true}];
 assert.equal(closeTab(t,'b','b').next,'c');assert.equal(closeTab(t,'c','c').next,'b');assert.equal(closeTab(t,'a','c').next,'c');
 assert.equal(closeTab([{id:'a'}],'a','a').next,undefined);
 assert.deepEqual(pruneTabs(t,id=>id==='b'?'none':'cli').map(x=>x.id),['a','c']);assert.equal(pruneTabs(t,()=>'cli'),t);
});

test('a click opens the CLI only when it means "select this device"',()=>{
 const ok={place:'bottom' as const,onClick:true,dockable:true,kind:'cli' as const,dockOpen:true,dockShown:false,dockTab:'console',tool:'select',busy:false,simulating:false,multi:0};
 assert.equal(clickOpensCli(ok),true);assert.equal(clickOpensCli({...ok,kind:'host'}),true);
 for(const no of [{place:'side' as const},{onClick:false},{dockable:false},{kind:'none' as const},{busy:true},{simulating:true},{tool:'pan'},{tool:'delete'},{multi:2},{dockOpen:false},{dockShown:true,dockTab:'events'}])assert.equal(clickOpensCli({...ok,...no}),false,JSON.stringify(no));
 assert.equal(clickOpensCli({...ok,dockTab:'events'}),true,'a minimized bar opens on the CLI whatever its last tab was');
});

test('saved docks: pinned for everyone at first, then as the learner leaves it',()=>{
 assert.deepEqual(savedDock(null),{open:true,tab:'console',min:true});
 assert.deepEqual(savedDock({open:false,tab:'events'}),{open:true,tab:'console',min:true},'before v77 closed was the default, not a choice');
 assert.deepEqual(savedDock({open:true,tab:'events'}),{open:true,tab:'events',min:false});
 assert.deepEqual(savedDock({open:false,tab:'console',v:2}),{open:false,tab:'console',min:false},'closed on purpose stays closed');
 assert.equal(dockStartHeight(900),270);assert.equal(dockStartHeight(720),230);assert.equal(dockStartHeight(1400),300);
});

test('the device the bottom CLI acts on is marked, beside the panel on the right',()=>{
 const l=workLinks({focus:{device:'a'},tab:'config',bottomCli:'b'});assert.deepEqual(l.map(x=>[x.panel,x.device,x.label]),[['configure','a','Configure'],['bottomcli','b','CLI']]);
 assert.equal(linkSentence('SW1',[l[1]]),'SW1 is open in the CLI at the bottom.');
});

test('the keyboard is taken once per deliberate opening, not by every terminal that mounts',()=>{
 assert.equal(takeFocus(0),false);assert.equal(takeFocus(1),true);assert.equal(takeFocus(1),false,'another device mounts');assert.equal(takeFocus(2),true);assert.equal(takeFocus(0),false,'a new session');assert.equal(takeFocus(1),true);
});
