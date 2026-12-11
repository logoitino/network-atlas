/* Unit tests for unified screen transitions (no double transition on hash sync, synchronous Learn handoff across unmounted Builder). */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
 consumeLearnScreen,
 requestLearnScreen,
 shouldRunHashTransition,
 subscribeLearnScreen,
 type LearnScreenTarget,
} from '../src/motion/navTarget.ts';

test('hashchange skips redundant view transition when page already matches the target hash',()=>{
 assert.equal(shouldRunHashTransition('network','network'),false);
 assert.equal(shouldRunHashTransition('world','world'),false);
 assert.equal(shouldRunHashTransition('network','datacenter'),true);
 assert.equal(shouldRunHashTransition('studio','network'),true);
});

test('requestLearnScreen delivers synchronously when subscribed and queues cleanly when Builder is unmounted',()=>{
 // Clear any prior state
 consumeLearnScreen();
 // Case 1: Builder unmounted (e.g., user clicked Learn ▸ Skill drills while in Project Studio)
 requestLearnScreen({kind:'drills',deck:'subnetting'});
 const queued=consumeLearnScreen();
 assert.deepEqual(queued,{kind:'drills',deck:'subnetting'});
 assert.equal(consumeLearnScreen(),null,'consumed once');

 // Case 2: Builder already mounted and subscribed -> delivered immediately without leaving stale queue
 const seen:LearnScreenTarget[]=[];
 const off=subscribeLearnScreen(t=>seen.push(t));
 requestLearnScreen({kind:'protolab',scenario:'two-offices'});
 assert.deepEqual(seen,[{kind:'protolab',scenario:'two-offices'}]);
 assert.equal(consumeLearnScreen(),null,'not left queued when handled immediately');
 off();
});
