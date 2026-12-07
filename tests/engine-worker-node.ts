/* Node worker_threads entry for the engine core (tests / measurements): the same core the browser Web Worker runs. */
import {parentPort} from 'node:worker_threads';
import {createEngineCore} from '../src/net/worker/core.ts';
const core=createEngineCore(m=>parentPort!.postMessage(m));
parentPort!.on('message',m=>core.handle(m));
parentPort!.postMessage({t:'ready'});
