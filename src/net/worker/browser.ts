/// <reference types="vite/client" />
/* Browser entry for the engine client: the worker is bundled inline (Vite `?worker&inline` → a Blob URL built from a string
   in the main bundle), so the single-file offline build runs it from file:// too (module workers from file:// are blocked).
   Falls back to the synchronous core when Workers are unavailable or fail to start. */
import EngineWorker from './engine.worker.ts?worker&inline';
import {createEngineClient as create,syncTransport,workerTransport,type EngineClient} from './client.ts';
export type {EngineClient,EngineResult,PathReportResult} from './client.ts';
export type {PortStatesResult,DevicePortStates,PortStateLite} from './protocol.ts';

export function createEngineClient(opts:{forceSync?:boolean}={}):EngineClient{
 if(!opts.forceSync&&typeof Worker!=='undefined'){try{return create({transport:workerTransport(new EngineWorker() as unknown as Parameters<typeof workerTransport>[0])});}catch{/* CSP / sandbox: fall through */}}
 return create({transport:syncTransport()});}
