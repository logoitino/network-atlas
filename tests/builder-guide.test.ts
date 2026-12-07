import assert from 'node:assert/strict';
import {test} from 'node:test';
import {at,CABLE_TYPES,cableTypesForPair,path,type Cable} from '../src/board.ts';
import {seatCabledOptics} from '../src/opticsSeat.ts';
import {nextPracticeConfig,nextPracticeLink,practiceEndpoints,wantedProfile,wiringPractice} from '../src/builderGuide.ts';

function installPracticeLinks(){
 const board=wiringPractice(),types:NonNullable<Cable['type']>[]=[];
 for(let i=0;i<3;i++){
  const pair=nextPracticeLink(board);assert.ok(pair);
  const type=cableTypesForPair(board,pair.a,pair.b)[0];assert.ok(type);
  types.push(type);
  board.cables.push({id:`practice-cable-${i}`,a:pair.a,b:pair.b,media:CABLE_TYPES[type].media,type});seatCabledOptics(board); /* plug mode seats the matching optic */
 }
 return {board,types};
}

test('practice recommends specific physically valid cables through the server data NIC',()=>{
 const {board,types}=installPracticeLinks();
 assert.deepEqual(types,['cat6-ethernet','om4-lc-lc','cat6-ethernet']);
 assert.equal(board.cables.at(-1)?.b.port,'Cu2');
 assert.equal(nextPracticeLink(board),undefined);
});

test('practice teaches both access ports and both trunks before the VLAN 20 path passes',()=>{
 const {board}=installPracticeLinks(),ends=practiceEndpoints(board);assert.ok(ends);
 assert.match(path(board,...ends).message,/Path blocked.*VLAN 20/);
 const actions:string[]=[];
 for(let i=0;i<4;i++){
  const step=nextPracticeConfig(board);assert.ok(step);
  const d=at(board,step.device)!;
  const config=wantedProfile(board,d,step.port);assert.ok(config);
  actions.push(config.profile.mode);
  d.portProfiles={...d.portProfiles,[step.port]:config.profile};
 }
 assert.deepEqual(actions,['access','trunk','access','trunk']);
 assert.equal(nextPracticeConfig(board),undefined);
 const result=path(board,...ends);
 assert.equal(result.links.length,3);
 assert.equal(result.hops[1].frame,'802.1Q VLAN 20');
});
