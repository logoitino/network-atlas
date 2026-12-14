/* Human description of a physical cable for tables and the path view: what a technician would order or pick off the shelf.
   Duplex LC jumpers are never described with MPO trunk terms (and vice versa). */
import {at,type Board,type Cable} from '../board.ts';
import {CABLE_TYPES,portOptic} from '../cabling.ts';
import {isWanNode,type CableLength} from './lengths.ts';

const FIBRE:Record<string,string>={'om3-lc-lc':'OM3 multimode','om4-lc-lc':'OM4 multimode','om5-lc-lc':'OM5 wideband multimode','os2-lc-lc':'OS2 single-mode'};
const PARALLEL8=new Set(['SR4','PSM4','DR4-400','2xSR4-800','2xVR4-800','2xDR4-800','BIDI40']);

export function cableDescription(b:Board,c:Cable,len?:CableLength):string{
 const t=c.type,m=len?.premisesM;
 const x=at(b,c.a.device),y=at(b,c.b.device),wan=Boolean((x&&isWanNode(b,x))||(y&&isWanNode(b,y)));
 const tail=wan?' · hand-off to the provider demarc':'';
 if(!t)return (c.media==='fiber'?'Fibre cable (untyped legacy record)':'Copper Ethernet cable')+tail;
 if(t.startsWith('cat'))return `${CABLE_TYPES[t].label.replace(' Ethernet','')} ${m!==undefined&&m>10?'horizontal cable':'patch cord'} · RJ-45${tail}`;
 if(FIBRE[t])return `${FIBRE[t]} duplex LC ${m!==undefined&&m>10?'cable':'jumper'} · 2 fibres${tail}`;
 if(t==='mpo12-om4'||t==='mpo12-om4-apc'||t==='mpo12-os2'){
  const optic=[x&&portOptic(x,c.a.port),y&&portOptic(y,c.b.port)].find(o=>o&&o!=='empty');
  const used=optic&&PARALLEL8.has(optic)?8:optic==='DR8-800'||optic==='DR8-1600'?12:undefined;
  return `MPO-12 ${t.endsWith('os2')?'OS2 single-mode':t==='mpo12-om4-apc'?'APC OM4 multimode':'OM4 multimode'} trunk (Type B)${used?` · ${used} of 12 fibres lit`:' · 12 fibres'}${tail}`;
 }
 if(t==='mpo16-om4'as string)return `MPO-16 OM4 multimode trunk · 16 fibres (SR8)${tail}`;
 return CABLE_TYPES[t].label+tail;
}
