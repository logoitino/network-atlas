/* Shared helpers for the scenario and config-matrix tests: build a board, cable real port names,
   drive every device through its own CLI and collect any line the device rejects. */
import {withBreakoutMode} from '../src/net/optlink.ts';
import {blank,make,cableTypesForPair,CABLE_TYPES,type Board,type Device,type Kind,type CableType} from '../src/board.ts';
import {seatCabledOptics} from '../src/opticsSeat.ts';
import {plugCable,cablesForPort} from '../src/liveGuide.ts';
import {runLiveCli,initialCli,cliPrompt,type CliSession} from '../src/manage.ts';
import {runHostCommand} from '../src/hostShell.ts';
import {resolveIf} from '../src/cli/common.ts';
import {createNetRuntime} from '../src/net/engine.ts';

export type Rt=ReturnType<typeof createNetRuntime>;
export const newRt=()=>createNetRuntime();
export function dev(kind:Kind,id:string,name:string,model?:string,extra:Partial<Device>={}):Device{
 const d=make(kind,0);return {...d,id,name,...(model?(['nexus-93180yc-fx3','qfx5120-48y','cx-8325-jl625a'].includes(model)?{reference:model as never}:{modelKey:model as never}):{}),...extra};
}
export const board=(devices:Device[]):Board=>({...blank(),devices});
/** Cable two named ports (real CLI names), seating compatible optics when needed. */
export function link(b:Board,a:string,ap:string,z:string,zp:string):Board{
 const da=b.devices.find(x=>x.id===a)!,dz=b.devices.find(x=>x.id===z)!;
 const pa=resolveIf(da,ap),pz=resolveIf(dz,zp);if(!pa||!pz)throw new Error(`link: unknown port ${a}:${ap} or ${z}:${zp}`);
 const src={device:a,port:pa},dst={device:z,port:pz};
 const fits=cableTypesForPair(b,src,dst);
 if(fits.length){const type=(fits.find(t=>!/\dx\d+g|-\dx|breakout/i.test(String(t)))??fits[0]) as CableType;const cable={id:`${a}:${pa}-${z}:${pz}`,a:src,b:dst,media:CABLE_TYPES[type].media,type},done=seatCabledOptics({...b,devices:b.devices.map(d=>({...d})),cables:[...b.cables,cable]});return withBreakoutMode(done,cable)?.board??done;} /* seat the matching transceivers, as plug mode does */
 const za=new Set(cablesForPort(b,dst));
 for(const t of cablesForPort(b,src))if(za.has(t)){const r=plugCable(b,src,dst,t);if(r.board)return r.board;}
 throw new Error(`link: no compatible cable ${a}:${ap} ↔ ${z}:${zp}`);
}
export const ERR=/(^|\n)\s*(% (?!Tip)(Invalid|Incomplete|Ambiguous|Unknown|Bad|Please|Command rejected|Interface .* not found|BGP not|OSPF process not|Inconsistent|Lab supports)|syntax error|error: |Please create RSA keys|command not found|Failed to |dnsmasq: |Unknown command|Invalid syntax|Validation Error|command parse error|Command fail|% Parse error|not a valid)/;
/** Run CLI lines on one device from privileged EXEC (or the given session); returns the new board and every rejected line. */
export function cli(b:Board,id:string,lines:string[],rt?:Rt,s:CliSession=initialCli):{b:Board;s:CliSession;out:string;errors:string[]}{
 let out='';const errors:string[]=[];
 for(const l of lines){const d=b.devices.find(x=>x.id===id)!;const pr=cliPrompt(d,s);const r=runLiveCli(b,id,s,l,rt);b=r.board;s=r.session;out+=`${pr} ${l}\n${r.output}\n`;if(ERR.test(r.output))errors.push(`${id}: ${l} → ${r.output.split('\n').filter(x=>/%|error|not found|Failed/i.test(x))[0]?.trim()}`);}
 return {b,s,out,errors};
}
export function host(b:Board,id:string,lines:string[],rt:Rt):{b:Board;out:string;errors:string[]}{
 let out='';const errors:string[]=[];
 for(const l of lines){const r=runHostCommand(b,rt,id,l);b=r.board;out+=r.output+'\n';if(/is not recognized|command not found|Failed to|dnsmasq:|% Invalid/.test(r.output))errors.push(`${id}: ${l} → ${r.output.split('\n')[0]}`);}
 return {b,out,errors};
}
export const show=(b:Board,id:string,line:string,rt?:Rt)=>runLiveCli(b,id,initialCli,line,rt).output;
