import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blank,opticsStarter} from '../src/board.ts';
import {rememberBuilder,resumeBuilder,loadExerciseState,saveExerciseState,readGuideSession,writeGuideSession,clearGuideSession,consumeStudioOpen} from '../src/ui/builderSession.ts';
import {requestOpen,takeOpen} from '../src/ui/studio/bridge.ts';

// Storage can throw even when reading window.localStorage in the artifact sandbox.
function sandbox(run:()=>void){
 const keys=['localStorage','sessionStorage'],old=keys.map(k=>Object.getOwnPropertyDescriptor(globalThis,k));
 try{for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,get(){throw new Error('blocked');}});run();}
 finally{keys.forEach((k,i)=>{const d=old[i];if(d)Object.defineProperty(globalThis,k,d);else Reflect.deleteProperty(globalThis,k);});}
}

test('leaving Builder retains the exact board, export baseline, history, selection and guide reset token without storage',()=>sandbox(()=>{
 assert.equal(resumeBuilder('network'),undefined);
 const board=opticsStarter(),baseline=blank(),id=board.devices[0].id;
 const history={past:[{b:baseline,label:'Edit',t:1}],future:[{b:blank(),label:'Later',t:2}],last:board,skip:false};
 const buildGuide={title:'Build',steps:[]},progress={exercises:{a:{best:1}}};
 const state={board,history,exportedBoard:baseline,projectId:'p',projectName:'Campus',projectNotes:'Notes',undoBoard:baseline,undoAfter:board,buildGuide,progress,
  viewProp:'network',net3d:true,three:true,worldIn3D:true,dcFloor:false,diagramOn:false,cam2d:{x:2,y:3,zoom:2},viewCams:new Map([['dc',{x:8,y:9,zoom:1}]]),
  pick:id,focus:{kind:'device',id},inspTab:'desktop',liveOpen:true,multi:[id],portSel:['p'],guideOpen:true,exLive:true} as const;
 rememberBuilder(state);
 const s=resumeBuilder('network')!;
 assert.equal(s.board,board);assert.equal(s.history.last,s.board);assert.equal(s.history.past[0].b,s.exportedBoard);assert.notEqual(s.board,s.exportedBoard);
 assert.equal(s.history.future[0].b,history.future[0].b);assert.equal(s.undoAfter,s.board);assert.equal(s.undoBoard,baseline);
 assert.deepEqual([s.projectId,s.projectName,s.projectNotes],['p','Campus','Notes']);assert.equal(s.buildGuide,buildGuide);assert.equal(s.progress,progress);
 assert.equal(s.pick,id);assert.equal(s.focus,state.focus);assert.equal(s.inspTab,'desktop');assert.ok(s.liveOpen&&s.net3d&&s.guideOpen&&s.exLive);
 assert.deepEqual(s.cam2d,state.cam2d);
 const dc=resumeBuilder('dc')!;assert.equal(dc.board,board);assert.equal(dc.focus,null);assert.equal(dc.liveOpen,false);assert.ok(dc.three);assert.deepEqual(dc.cam2d,{x:8,y:9,zoom:1});
 const world=resumeBuilder('world')!;assert.equal(world.pick,'');assert.equal(world.focus,null);assert.deepEqual(world.multi,[]);assert.ok(world.worldIn3D);
 assert.equal(resumeBuilder('network')!.focus,state.focus,'a speculative render does not consume the snapshot');
 rememberBuilder({...state,board:baseline,exportedBoard:baseline,history:{...history,last:baseline},projectName:'New'});
 const saved=resumeBuilder('network')!;assert.equal(saved.board,saved.exportedBoard);assert.equal(saved.projectName,'New');
}));

test('a fresh exercise overrides a previous attempt exactly once; hints, reveal and close survive a round trip',()=>sandbox(()=>{
 saveExerciseState({id:'a',startedAt:1,hints:['x']});saveExerciseState({id:'b',startedAt:2,fresh:true,open:true});
 assert.equal(loadExerciseState()?.id,'b');assert.equal(loadExerciseState()?.fresh,true);
 const started={id:'b',startedAt:3,open:false,hints:['h'],revealed:['r'],selected:'task'};
 saveExerciseState(started);assert.deepEqual(loadExerciseState(),started);assert.ok(!loadExerciseState()?.fresh);
 saveExerciseState(null);assert.equal(loadExerciseState(),null);
}));

test('guide mode and progress survive a blocked session store; reset clears only the requested guide',()=>sandbox(()=>{
 writeGuideSession('a','first','simple');writeGuideSession('b','second','expert');
 assert.deepEqual(readGuideSession('b'),{progress:'second',mode:'expert'});
 clearGuideSession('b');assert.equal(readGuideSession('b').progress,null);assert.equal(readGuideSession('a').progress,'first');
}));

test('a live Studio open consumes the queued copy, never reloading it over edits on the next mount',()=>{
 const req={lab:opticsStarter(),name:'Studio'};requestOpen(req);assert.equal(consumeStudioOpen(req),req);assert.equal(takeOpen(),null);
 requestOpen(req);assert.equal(consumeStudioOpen(),req);assert.equal(consumeStudioOpen(),null);
});
