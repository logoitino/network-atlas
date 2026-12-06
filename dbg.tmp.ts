import * as T from 'three';import {sceneAppliance,worldSocket} from './src/sceneCableAnchors.ts';import {make,blank} from './src/board.ts';
const d={...make('switch',0),modelKey:'c9300-48p'} as any;const a=sceneAppliance(d,{...blank(),devices:[d]});a.mesh.updateMatrixWorld(true);
const bb=new T.Box3().setFromObject(a.mesh);console.log('bbox',bb.min.toArray().map(v=>v.toFixed(3)),bb.max.toArray().map(v=>v.toFixed(3)));
for(const p of ['Cu1','Cu5','Fo1','Mgmt0']){const s=a.sockets.get(p);if(!s){console.log(p,'none');continue;}const w=worldSocket(s);console.log(p,s.side,w.point.toArray().map(v=>v.toFixed(3)),w.normal.toArray().map(v=>v.toFixed(2)),s.mesh.name,s.mesh.geometry.type);}
