import type {NetRuntime} from '../net/types';
/** Placeholder until the engine lands; every query returns empty results. */
export function createStubRuntime():NetRuntime{
 const none={events:[],ok:false,output:['(network engine not loaded)']};
 return {ping:()=>none,traceroute:()=>none,dhcpRenew:b=>({board:b,result:none}),arp:()=>[],clearArp:()=>{},macTable:()=>[],routes:()=>[],ipBrief:()=>[],stp:()=>({rootBridge:{},ports:[]}),ospfNeighbors:()=>[],resolve:()=>undefined,hostAddress:()=>({mode:'unset'})};
}
