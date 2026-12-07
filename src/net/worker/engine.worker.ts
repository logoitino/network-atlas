/* The engine Web Worker entry: one engine core per worker, messages in and out (see protocol.ts). */
import {createEngineCore} from './core.ts';
import type {ToEngine} from './protocol.ts';
const scope=self as unknown as {postMessage(m:unknown):void;onmessage:((e:MessageEvent<ToEngine>)=>void)|null};
const core=createEngineCore(m=>scope.postMessage(m));
scope.onmessage=e=>core.handle(e.data);
scope.postMessage({t:'ready'});
