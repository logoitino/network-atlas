/* v39 Diagram view: the logical diagram itself — pure SVG (presentation attributes only, white background), drawn from the
   render model and the placed positions. Used live (DiagramView, with its camera) and for SVG / PNG / design-package export. */
import {readableInk} from '../ui/readableInk.ts';
import {Fragment,type ReactNode} from 'react';
import {DiagramSymbolDefs,SYMBOL_BOX,SYMBOL_NAMES} from './symbols.tsx';
import {hostPart,vlanColor,type RModel,type RLink,type REnd,type RDevice} from './model.ts';
import type {Pt} from './layout.ts';

export type DiagramLayers={ports:boolean;ips:'host'|'full'|'off';subnets:boolean;vlans:boolean;svis:boolean;roles:boolean;loopbacks:boolean;hosts:boolean;legend:boolean};
export const DEFAULT_LAYERS:DiagramLayers={ports:true,ips:'host',subnets:true,vlans:true,svis:true,roles:true,loopbacks:true,hosts:true,legend:true};

const FONT='Helvetica, Arial, system-ui, sans-serif',RED='#c62828',INK='#1b2327',LINE='#3a7d91';
const tw=(s:string,px:number)=>s.length*px*.56;
const PHYS:Record<string,{label:string;color:string;dash:string}>={patch:{label:'Patch segment',color:'#58677c',dash:'3 5'},cable:{label:'Installed cable',color:'#58677c',dash:'3 5'},console:{label:'Console cable',color:'#66519d',dash:'8 4 2 4'},power:{label:'Power cord',color:'#9d5726',dash:'8 5'}};
const physicalStyle=(l:RLink)=>l.cableId?PHYS[l.type]:undefined;
const carriesVlan=(l:RLink,vlan:number)=>l.vlan===vlan||(l.vlans??[]).includes(vlan)||l.a.accessVlan===vlan||l.b.accessVlan===vlan;
const pairOf=(l:RLink)=>l.a.device<l.b.device?`${l.a.device}|${l.b.device}`:`${l.b.device}|${l.a.device}`;

type Pill={id:string;link:string;end:REnd;x:number;y:number;w:number;h:number;text:string;color?:string;dim:boolean};

/** Text inside an end's pill: port name, then (switch side) its VLAN role, then the interface address. */
export function pillText(e:REnd,l:RLink,layers:DiagramLayers):{text:string;color?:string}{
 const parts:string[]=[];if(layers.ports&&e.portName)parts.push(e.portName);
 if(layers.vlans){const mode=e.mode??(l.type==='trunk'?'trunk':l.type==='access'?'access':undefined);
  if(mode==='access'&&(e.accessVlan??l.vlan)!==undefined)parts.push(`VLAN ${e.accessVlan??l.vlan}${e.voiceVlan?` +voice ${e.voiceVlan}`:''}`);
  else if(mode==='trunk')parts.push('trunk');}
 if(layers.ips!=='off'&&e.ip)parts.push(layers.ips==='full'?`${e.ip}${e.prefix!==undefined?'/'+e.prefix:''}`:hostPart(e.ip,e.prefix));
 const v=e.mode==='access'||l.type==='access'?(e.accessVlan??l.vlan):undefined;
 return {text:parts.join(' · '),...(v!==undefined&&layers.vlans?{color:readableInk(vlanColor(v))}:{})};
}
function compact(v:number[]):string{const s=[...new Set(v)].sort((a,b)=>a-b),out:string[]=[];for(let i=0;i<s.length;i++){let j=i;while(j+1<s.length&&s[j+1]===s[j]+1)j++;out.push(j>i+1?`${s[i]}-${s[j]}`:j===i+1?`${s[i]},${s[j]}`:`${s[i]}`);i=j;}return out.join(',');}
/** Distance from a symbol's centre to its outline along a direction. */
function edge(icon:RDevice['icon'],dx:number,dy:number){const b=SYMBOL_BOX[icon]??{w:22,h:22},ax=Math.abs(dx)||1e-6,ay=Math.abs(dy)||1e-6;return Math.min(b.w/ax,b.h/ay);}
const overlap=(a:{x:number;y:number;w:number;h:number},b:{x:number;y:number;w:number;h:number},pad=2)=>Math.abs(a.x-b.x)*2<a.w+b.w+pad*2&&Math.abs(a.y-b.y)*2<a.h+b.h+pad*2;

/** Role tags, shortened for print: per-VLAN FHRP tags fold into one ("HSRP 10,20,30,40 active") — the SVI list already
    names each VIP — and the cloud's own "ISP" tag is dropped (the cloud says it). NAT outside addresses follow "NAT". */
function mergeRoles(d:RDevice):string[]{
 const out:string[]=[],fh=new Map<string,string[]>();
 for(const r of d.roles){if(d.icon==='cloud'&&r.kind==='isp')continue;const m=/^(HSRP|VRRP)\s+(\d+)\s+(active|standby|master|backup)/i.exec(r.label);if(m){const k=`${m[1].toUpperCase()} ${m[3].toLowerCase()}`;(fh.get(k)??fh.set(k,[]).get(k)!).push(m[2]);continue;}
  const st=/^STP root VLAN (.*)$/i.exec(r.label);out.push(st?`STP root VLAN ${st[1]}`:r.label);}
 for(const [k,gs] of fh){const [p,role]=k.split(' ');out.unshift(`${p} ${gs.join(',')} ${role}`);}
 if(d.natPublic.length){const i=out.findIndex(t=>t==='NAT');const t=`NAT ${d.natPublic.join(', ')}`;if(i>=0)out[i]=t;else out.push(t);}
 return out;
}
type CLine={t:string;b:boolean;fill:string;tip?:string};
/** The red callout beside a device (bold role tags, then the SVI list and loopbacks); a down SVI is grey and says so. */
export function callout(d:RDevice,layers:DiagramLayers):CLine[]{
 const out:CLine[]=[];if(layers.roles)for(const t of mergeRoles(d))out.push({t,b:true,fill:RED});
 if(layers.svis&&d.svis.length){out.push({t:'======= SVI =======',b:false,fill:RED});for(const s of d.svis)out.push({t:`VLAN ${s.vlan}: ${s.ip}${s.down?' (down)':s.vip?` (VIP ${hostPart(s.vip,s.prefix)}${s.active===undefined?'':s.active?' active':' standby'})`:''}`,b:false,fill:s.down?'#8a979d':RED,...(s.why?{tip:s.why}:{})});}
 if(layers.loopbacks&&d.icon!=='cloud')for(const l of d.loopbacks)out.push({t:`${l.name}: ${l.ip}${l.prefix!==undefined?'/'+l.prefix:''}`,b:false,fill:RED});
 return out;
}
/** Lines under a device's name: a grouped node's member range; a host's address, gateway and VLAN / switch port. */
export function subLines(d:RDevice,layers:DiagramLayers,name:(id:string)=>string,detail=true):{t:string;fill:string;w:number}[]{
 if(d.range)return [{t:d.range,fill:'#5b6b73',w:400}];
 if(!layers.hosts||!d.host||!detail)return [];const h=d.host,a=h.ip?`${h.ip}${h.prefix!==undefined?'/'+h.prefix:''}`:'no address',out=[{t:`${h.mode==='dhcp'?'DHCP ':''}${a}`,fill:h.ip?'#1d4f63':RED,w:600}];
 if(h.gateway)out.push({t:`gw ${h.gateway}`,fill:'#1d4f63',w:400});
 if(h.vlan!==undefined&&layers.vlans)out.push({t:`VLAN ${h.vlan}${h.via?` · ${name(h.via.device)} ${h.via.portName}`:''}`,fill:readableInk(vlanColor(h.vlan)),w:700});
 return out;
}
type Rect={x:number;y:number;w:number;h:number};
/** A label on a link: subnet, trunk VLANs (+ native) or a grouped link's count; placed along the link clear of others. */
type Mid={id:string;link:string;x:number;y:number;text:string;size:number;fill:string;kind:'subnet'|'trunk'|'count';leader?:{x:number;y:number}};
/** Half-width the callout keeps clear of: the icon, or its (wider) name label. */
const calloutGap=(d:RDevice)=>Math.max((SYMBOL_BOX[d.icon]??{w:22}).w,(tw(d.name,13.5)+18)/2);
/** How wide a device draws (icon, name, sub-lines and its one-sided callout, counted on both sides for symmetry). */
export function footprint(d:RDevice,layers:DiagramLayers,name:(id:string)=>string):number{
 const bx=SYMBOL_BOX[d.icon]??{w:22,h:22},nm=tw(d.name,13.5)+18,sub=Math.max(0,...subLines(d,layers,name).map(l=>tw(l.t,10.5)+6)),c=Math.max(0,...callout(d,layers).map(l=>tw(l.t,13)));
 return Math.max(bx.w*2,nm,sub)+(c?2*(c+14):0);
}
export type DiagramGeometry={pos:Map<string,Pt>;lines:Map<string,{x1:number;y1:number;x2:number;y2:number}>;pills:Pill[];mids:Mid[];bounds:{x:number;y:number;w:number;h:number};detail:boolean};

export function geometry(m:RModel,pos:Map<string,Pt>,layers:DiagramLayers,vlan?:number,detail=true,dragging=false):DiagramGeometry{
 const groups=new Map<string,RLink[]>();
 for(const l of m.links){if(!pos.has(l.a.device)||!pos.has(l.b.device))continue;const k=pairOf(l);(groups.get(k)??groups.set(k,[]).get(k)!).push(l);}
 const lines=new Map<string,{x1:number;y1:number;x2:number;y2:number}>();
 for(const ls of groups.values())ls.forEach((l,k)=>{const a=pos.get(l.a.device)!,b=pos.get(l.b.device)!,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1,dir=l.a.device<=l.b.device?1:-1,nx=-dy/len,ny=dx/len,off=dir*(k-(ls.length-1)/2)*11;
  lines.set(l.id,{x1:a.x+nx*off,y1:a.y+ny*off,x2:b.x+nx*off,y2:b.y+ny*off});});
 const xs=[...pos.values()].map(p=>p.x),ys=[...pos.values()].map(p=>p.y);
 const callW=Math.max(0,...m.devices.map(d=>Math.max(0,...callout(d,layers).map(l=>tw(l.t,13)))));
 const physicalLegend=layers.legend?new Set(m.links.filter(l=>l.cableId).map(l=>l.type==='cable'?'patch':l.type)).size*17:0;
 const x0=Math.min(0,...xs)-Math.max(200,callW+70),x1=Math.max(0,...xs)+Math.max(200,callW+70),y0=Math.min(0,...ys)-110,y1=Math.max(0,...ys)+170+physicalLegend+(layers.legend?Math.ceil(m.vlans.length/3)*18+40:0);
 const bounds={x:x0,y:y0,w:x1-x0,h:y1-y0};
 // Collision search is the expensive part; actual wire geometry and device placement update on every drag frame.
 if(dragging)return {pos,lines,pills:[],mids:[],bounds,detail};
 const dev=new Map(m.devices.map(d=>[d.id,d]));
 const pills:Pill[]=[],placedR:Rect[]=[],nameOf=(id:string)=>dev.get(id)?.name??id;
 // device bodies, their name / host lines and their callouts are obstacles too
 const cx0=(()=>{const xs=[...pos.values()].map(p=>p.x);return xs.length?(Math.min(...xs)+Math.max(...xs))/2:0;})();
 for(const d of m.devices){const p=pos.get(d.id);if(!p)continue;const bx=SYMBOL_BOX[d.icon]??{w:22,h:22};placedR.push({x:p.x,y:p.y,w:bx.w*2,h:bx.h*2});placedR.push({x:p.x,y:p.y+bx.h+13,w:tw(d.name,13.5)+18,h:16});
  subLines(d,layers,nameOf,detail).forEach((l,i)=>placedR.push({x:p.x,y:p.y+bx.h+29+i*13.5-3,w:tw(l.t,10.5)+6,h:13}));
  const c=callout(d,layers);if(c.length){const w=Math.max(...c.map(l=>tw(l.t,13))),side=p.x>=cx0?1:-1,ox=p.x+side*(calloutGap(d)+14);placedR.push({x:ox+side*w/2,y:p.y,w,h:c.length*17});}}
 // port-channel rings
 const chans=new Map<string,RLink[]>();for(const l of m.links)if(l.channel)(chans.get(l.channel.key)??chans.set(l.channel.key,[]).get(l.channel.key)!).push(l);
 const ends:{l:RLink;e:REnd;from:Pt;to:Pt;len:number}[]=[];
 // a port-channel draws one pill per end on the bundle's centre line: "Gi1/0/3, Gi1/0/4 · trunk"
 const chSeen=new Set<string>(),logicalPorts=new Set<string>();
 for(const l of m.links)if(!l.cableId&&lines.has(l.id))for(const e of [l.a,l.b])if(e.port&&e.portName)logicalPorts.add(`${e.device}:${e.port}`);
 for(const l of m.links){let g=lines.get(l.id);if(!g)continue;let la:RLink=l;
  if(l.channel){if(chSeen.has(l.channel.key))continue;chSeen.add(l.channel.key);const ms=chans.get(l.channel.key)!,ps=ms.map(x=>lines.get(x.id)).filter((x):x is NonNullable<typeof x>=>Boolean(x));
   g={x1:ps.reduce((a,p)=>a+p.x1,0)/ps.length,y1:ps.reduce((a,p)=>a+p.y1,0)/ps.length,x2:ps.reduce((a,p)=>a+p.x2,0)/ps.length,y2:ps.reduce((a,p)=>a+p.y2,0)/ps.length};
   const join=(side:'a'|'b')=>ms.map(x=>(x.a.device===l.a.device)===(side==='a')?x.a.portName:x.b.portName).join(', ');
   la={...l,a:{...l.a,portName:join('a')},b:{...l.b,portName:join('b')}};}
  const len=Math.hypot(g.x2-g.x1,g.y2-g.y1);ends.push({l:la,e:la.a,from:{x:g.x1,y:g.y1},to:{x:g.x2,y:g.y2},len},{l:la,e:la.b,from:{x:g.x2,y:g.y2},to:{x:g.x1,y:g.y1},len});}
 for(const ls of chans.values()){const ps=ls.map(l=>lines.get(l.id)).filter((x):x is NonNullable<typeof x>=>Boolean(x));if(ps.length<2)continue;const mx=ps.reduce((a,p)=>a+(p.x1+p.x2)/2,0)/ps.length,my=ps.reduce((a,p)=>a+(p.y1+p.y2)/2,0)/ps.length,sp=(ps.length-1)*11/2+12;placedR.push({x:mx,y:my,w:2*sp,h:2*sp});}
 for(const {l,e,from,to,len} of ends){if(!detail||(l.count&&!e.portName)||(l.cableId&&logicalPorts.has(`${e.device}:${e.port}`)))continue;const t=pillText(e,l,layers);if(!t.text)continue;const d=dev.get(e.device);if(!d)continue;
  const ux=(to.x-from.x)/(len||1),uy=(to.y-from.y)/(len||1),w=tw(t.text,11.5)+12,h=16,r0=edge(d.icon,ux,uy);
  let dist=r0+Math.max(w,h)*.5*Math.abs(ux)+h*.5*Math.abs(uy)+6;const maxD=Math.max(dist,len*.46);let p={x:from.x+ux*dist,y:from.y+uy*dist,w,h};
  for(let i=0;i<14&&placedR.some(o=>overlap(p,o));i++){dist=Math.min(maxD,dist+9);p={x:from.x+ux*dist,y:from.y+uy*dist,w,h};if(dist>=maxD)break;}
  placedR.push(p);const carries=vlan===undefined||carriesVlan(l,vlan);
  pills.push({id:`${e.device}:${e.port}:${l.id}`,link:l.id,end:e,...p,text:t.text,...(t.color?{color:t.color}:{}),dim:!carries});}
 // link labels: try points along the link (middle first), then beside it with a leader line, never on another label
 const mids:Mid[]=[];const T=[.5,.4,.6,.32,.68,.25,.75];
 const want:{l:RLink;text:string;size:number;fill:string;kind:Mid['kind']}[]=[];
 const seenCh=new Set<string>();
 for(const l of m.links){if(!lines.get(l.id))continue;
  if(l.count&&l.count>1){want.push({l,text:`×${l.count}`,size:12,fill:'#14232b',kind:'count'});continue;}
  const sn=l.subnet??(l.subnets?.length?l.subnets.join(', '):undefined);
  if(sn&&layers.subnets){want.push({l,text:sn,size:14,fill:INK,kind:'subnet'});continue;}
  if(l.type==='trunk'&&layers.vlans&&detail){if(l.channel){if(seenCh.has(l.channel.key))continue;seenCh.add(l.channel.key);}
   const al=l.vlans??l.a.allowed??l.b.allowed,nat=l.native??l.a.native??l.b.native;want.push({l,text:`${al&&al.length?compact(al):'all VLANs'}${nat!==undefined?` · native ${nat}`:''}`,size:10.5,fill:'#5b6b73',kind:'trunk'});}}
 // channel members label once at the bundle's centre line
 const lineOf=(l:RLink)=>{if(l.channel){const ps=chans.get(l.channel.key)!.map(x=>lines.get(x.id)!).filter(Boolean);return {x1:ps.reduce((a,p)=>a+p.x1,0)/ps.length,y1:ps.reduce((a,p)=>a+p.y1,0)/ps.length,x2:ps.reduce((a,p)=>a+p.x2,0)/ps.length,y2:ps.reduce((a,p)=>a+p.y2,0)/ps.length};}return lines.get(l.id)!;};
 for(const w of want){const ln=lineOf(w.l),rw=tw(w.text,w.size)+8,rh=w.size+4,dx=ln.x2-ln.x1,dy=ln.y2-ln.y1,len=Math.hypot(dx,dy)||1,nx=-dy/len,ny=dx/len;
  const at=(t:number,off=0):Rect=>({x:ln.x1+dx*t+nx*off,y:ln.y1+dy*t+ny*off,w:rw,h:rh});
  let pick:Rect|undefined,leader:{x:number;y:number}|undefined;
  for(const t of T){const r=at(t);if(!placedR.some(o=>overlap(r,o,1))){pick=r;break;}}
  if(!pick)for(const off of [rh+6,-(rh+6),2*(rh+6),-2*(rh+6)]){const r=at(.5,off);if(!placedR.some(o=>overlap(r,o,1))){pick=r;leader={x:ln.x1+dx*.5,y:ln.y1+dy*.5};break;}}
  pick??=at(.5);placedR.push(pick);
  mids.push({id:`${w.kind}:${w.l.id}`,link:w.l.id,x:pick.x,y:pick.y,text:w.text,size:w.size,fill:w.fill,kind:w.kind,...(leader?{leader}:{})});}
 return {pos,lines,pills,mids,bounds,detail};
}

export function DiagramSvg({multi,fail,m,g,layers,vlan,selected,selectedCables,cableIdOf,lit,packet,interactive=false,viewBox,width,height,title}:{multi?:string[];fail?:string[];m:RModel;g:DiagramGeometry;layers:DiagramLayers;vlan?:number;selected?:string;
 /** selected board cable ids (drawn with a translucent halo) */selectedCables?:string[];/** optional fallback for older render models */cableIdOf?:(linkId:string)=>string|null;
 /** cables on the traced path (drawn bold) */lit?:string[];/** simulation: the cable a packet is crossing now, and which end it left from */packet?:{cable:string;from:string;n:number};
 /** Let the live view delegate pointer and keyboard activation to the same data attributes. */interactive?:boolean;viewBox?:string;width?:number|string;height?:number|string;title?:string}){
 const {pos,lines,pills,bounds}=g,dev=new Map(m.devices.map(d=>[d.id,d])),byLink=new Map(m.links.map(l=>[l.id,l])),cx=(()=>{const xs=[...pos.values()].map(p=>p.x);return xs.length?(Math.min(...xs)+Math.max(...xs))/2:0;})();
 const vlanDevices=new Set<string>(),chans=new Map<string,RLink[]>(),cords=new Map<string,RLink>(),physicalKinds=new Set<string>(),pairCount=new Map<string,number>();
 const cableId=(l:RLink)=>l.cableId??(l.cableIds?.length===1?l.cableIds[0]:l.cableIds?.length?undefined:cableIdOf?.(l.id)??undefined);
 const chosen=new Set(selectedCables),related=new Set(chosen),litSet=new Set(lit),failSet=new Set(fail),multiSet=new Set(multi);
 const setHasLink=(s:Set<string>,l:RLink)=>s.has(l.id)||(l.cableIds??[]).some(x=>s.has(x))||Boolean(l.cableId&&s.has(l.cableId));
 for(const l of m.links){
  if(vlan!==undefined&&carriesVlan(l,vlan)){vlanDevices.add(l.a.device);vlanDevices.add(l.b.device);}
  if(interactive){const pair=pairOf(l);pairCount.set(pair,(pairCount.get(pair)??0)+1);}
  if(l.channel)(chans.get(l.channel.key)??chans.set(l.channel.key,[]).get(l.channel.key)!).push(l);
  const cid=cableId(l);if(cid)cords.set(cid,l);
  if(l.cableId)physicalKinds.add(l.type==='cable'?'patch':l.type);
  if((l.cableIds?.length??0)>1&&l.cableIds!.some(id=>chosen.has(id)))for(const id of l.cableIds!)related.add(id);
 }
 const inVlan=(d:RDevice)=>vlan===undefined||d.host?.vlan===vlan||d.svis.some(s=>s.vlan===vlan)||vlanDevices.has(d.id);
 const linkOn=(l:RLink)=>vlan===undefined||carriesVlan(l,vlan);
 const target=(label:string,pressed?:boolean)=>({tabIndex:0,role:'button','aria-label':label,...(pressed===undefined?{}:{'aria-pressed':pressed})});
 const vb=viewBox??`${bounds.x} ${bounds.y} ${bounds.w} ${bounds.h}`;
 const label=(x:number,y:number,t:string,o:{size?:number;fill?:string;weight?:number|string;anchor?:'start'|'middle'|'end';halo?:boolean}={})=><text x={x} y={y} fontFamily={FONT} fontSize={o.size??11} fill={o.fill??INK} fontWeight={o.weight??400} textAnchor={o.anchor??'middle'} {...(o.halo!==false?{stroke:'#ffffff',strokeWidth:3.2,paintOrder:'stroke',strokeLinejoin:'round'}:{})}>{t}</text>;
 return <svg xmlns="http://www.w3.org/2000/svg" className="diagram-svg" viewBox={vb} width={width} height={height} role={interactive?'group':'img'} aria-label={title??'Logical network diagram'} preserveAspectRatio="xMidYMid meet" style={{background:'#ffffff'}}>
  <DiagramSymbolDefs/>
  {interactive&&<style>{'.diagram-svg [tabindex="0"]:focus-visible {outline: 2px solid #1465d4; outline-offset: 3px;}'}</style>}
  <rect x={bounds.x-2000} y={bounds.y-2000} width={bounds.w+4000} height={bounds.h+4000} fill="#ffffff"/>
  {title&&label(bounds.x+16,bounds.y+24,title,{size:16,weight:700,anchor:'start'})}
  {/* links */}
  <g>{m.links.map(l=>{const ln=lines.get(l.id);if(!ln)return null;const on=linkOn(l),cid=cableId(l),isSel=setHasLink(related,l)||Boolean(cid&&related.has(cid)),isLit=setHasLink(litSet,l)||Boolean(cid&&litSet.has(cid)),isFail=setHasLink(failSet,l)||Boolean(cid&&failSet.has(cid));
   const physical=physicalStyle(l),via=(l.cableIds?.length??0)>1,tip=`${physical?`${physical.label}: `:''}${dev.get(l.a.device)?.name} ${l.a.portName} ↔ ${dev.get(l.b.device)?.name} ${l.b.portName}${via?' · logical path through passive patching':''}${l.subnet?` · ${l.subnet}`:''}${l.up||physical?'':' · down'}`;
   const stroke=isSel?'#1465d4':isFail?'#dc2626':isLit?'#16803c':physical?.color??(l.up?LINE:'#c0392b');
   const dash=isFail?'7 5':physical?.dash??(l.up?(l.type==='tunnel'||l.type==='wireless'?'6 5':undefined):'5 4');
   const parallel=(pairCount.get(pairOf(l))??0)>1;
   return <g key={l.id} data-link={l.id} data-link-kind={l.type} data-cable-id={cid} opacity={on||isSel||isLit||isFail?1:.2} {...(cid&&interactive?target(tip,chosen.has(cid)):{})}>
    <title>{tip}</title>
    {isSel&&<line {...ln} stroke="#1677ff" strokeOpacity={.26} strokeWidth={10} strokeLinecap="round" pointerEvents="none"/>}
    <line {...ln} stroke={stroke} strokeWidth={isSel?3.4:isFail||isLit?3.2:1.8} strokeDasharray={dash} data-check={isFail?'fail':isLit?'ok':undefined} strokeLinecap="round"/>
    {/* Keep a screen-sized hit zone except inside parallel bundles, where it cannot steal the adjacent lane. */}
    {cid&&interactive&&<line {...ln} stroke="transparent" strokeWidth={parallel?10:12} vectorEffect={parallel?undefined:'non-scaling-stroke'} strokeLinecap="round" pointerEvents="stroke" style={{cursor:'pointer'}}/>}
   </g>;})}</g>
  {/* port-channel rings */}
  <g>{[...chans.values()].filter(ls=>ls.length>=2).map(ls=>{const ps=ls.map(l=>lines.get(l.id)).filter((x):x is NonNullable<typeof x>=>Boolean(x));if(ps.length<2)return null;
   const mx=ps.reduce((a,p)=>a+(p.x1+p.x2)/2,0)/ps.length,my=ps.reduce((a,p)=>a+(p.y1+p.y2)/2,0)/ps.length,ang=Math.atan2(ps[0].y2-ps[0].y1,ps[0].x2-ps[0].x1)*180/Math.PI,spread=(ps.length-1)*11/2+9;
   return <g key={ls[0].channel!.key} transform={`translate(${mx} ${my}) rotate(${ang})`}><ellipse cx={-4} cy={0} rx={6} ry={spread} fill="none" stroke="#d62828" strokeWidth="2.2"/><ellipse cx={4} cy={0} rx={6} ry={spread} fill="none" stroke="#d62828" strokeWidth="2.2"/>
    <g transform={`rotate(${-ang})`}>{label(0,-spread-8,ls[0].channel!.label,{size:10,fill:'#d62828',weight:700})}</g></g>;})}</g>
  {/* link labels (subnets, trunk VLANs + native, grouped-link counts), collision-placed in geometry() */}
  <g pointerEvents="none">{g.mids.map(md=>{const l=byLink.get(md.link);return <g key={md.id} data-mid={md.kind} opacity={l&&linkOn(l)?1:.18}>
   {md.leader&&<line x1={md.leader.x} y1={md.leader.y} x2={md.x} y2={md.y} stroke="#8a979d" strokeWidth="1" strokeDasharray="2 2"/>}
   {label(md.x,md.y+md.size*.35,md.text,{size:md.size,fill:md.fill,weight:md.kind==='count'?700:400})}</g>;})}</g>
  {/* simulation packet */}
  {packet&&(()=>{const l=m.links.find(x=>!x.cableId&&x.cableIds?.includes(packet.cable)&&(x.a.device===packet.from||x.b.device===packet.from))??cords.get(packet.cable)??byLink.get(packet.cable),ln=l&&lines.get(l.id);if(!l||!ln)return null;const rev=packet.from===l.b.device;const d=rev?`M${ln.x2} ${ln.y2} L${ln.x1} ${ln.y1}`:`M${ln.x1} ${ln.y1} L${ln.x2} ${ln.y2}`;
   return <g key={'pk'+packet.n}><rect x={-7} y={-5} width={14} height={10} rx={2} fill="#f59e0b" stroke="#92400e" strokeWidth="1"><animateMotion dur="0.9s" fill="freeze" path={d}/></rect></g>;})()}
  {/* port pills */}
  {(layers.ports||layers.ips!=='off'||layers.vlans)&&<g>{pills.map(p=><g key={p.id} data-pill={`${p.end.device}:${p.end.port}`} opacity={p.dim?.2:1} style={interactive?{cursor:'pointer'}:undefined} {...(interactive&&p.end.port?target(`${dev.get(p.end.device)?.name??''} ${p.text}`):{})}>
   <rect x={p.x-p.w/2} y={p.y-p.h/2} width={p.w} height={p.h} rx={p.h/2} fill="#e9f6fa" stroke={p.color??'#2b6f8a'} strokeWidth={p.color?1.6:1.1}/>
   <text x={p.x} y={p.y+3.6} fontFamily={FONT} fontSize={11.5} fill={INK} textAnchor="middle">{p.text}</text></g>)}</g>}
  {/* devices */}
  <g>{m.devices.map(d=>{const p=pos.get(d.id);if(!p)return null;const bx=SYMBOL_BOX[d.icon]??{w:22,h:22},right=p.x>=cx,side=right?1:-1,sel=selected===d.id||multiSet.has(d.id),on=inVlan(d);
   const lines2:ReactNode[]=[];let ly=p.y+bx.h+14;
   lines2.push(<Fragment key="n"><path d={`M${p.x-tw(d.name,12)/2-12} ${ly-8} l6 4 l-6 4z`} fill={INK}/>{label(p.x+3,ly,d.name,{size:13.5,weight:700})}</Fragment>);
   subLines(d,layers,id=>dev.get(id)?.name??id,g.detail).forEach((sl,i)=>{ly+=i===0?15:13.5;lines2.push(<Fragment key={'h'+i}>{label(p.x,ly,sl.t,{size:10.5,fill:sl.fill,weight:sl.w})}</Fragment>);});
   const call=callout(d,layers),ox=p.x+side*(calloutGap(d)+14);
   const accessibleName=`${d.name} · ${SYMBOL_NAMES[d.icon]}${d.count?` · ${d.count} devices`:''}`;
   return <g key={d.id} data-dev={d.id} data-icon={d.icon} opacity={on||sel?1:.25} style={interactive?{cursor:'pointer'}:undefined} {...(interactive?target(accessibleName,sel):{})}>
    <title>{accessibleName}</title>
    {sel&&<rect x={p.x-bx.w-6} y={p.y-bx.h-6} width={bx.w*2+12} height={bx.h*2+12} rx={8} fill="none" stroke="#1465d4" strokeWidth="2.2" strokeDasharray="5 3"/>}
    {interactive&&<rect x={p.x-bx.w} y={p.y-bx.h} width={bx.w*2} height={bx.h*2} fill="transparent"/>}
    <use href={`#dg-${d.icon}`} x={p.x-bx.w} y={p.y-bx.h} width={bx.w*2} height={bx.h*2} aria-hidden="true"/>
    {d.icon==='cloud'&&(d.cloud.length>0||d.loopbacks.length>0)&&label(p.x,p.y-bx.h-8,(d.cloud.length?d.cloud:d.loopbacks.map(l=>l.ip)).slice(0,2).join(' · '),{size:16,weight:700})}
    {lines2}
    {/* callout on the outer side (away from the diagram's centre, like the reference): bold role tags, then the SVI list */}
    {call.length>0&&<g>{call.map((x,i,all)=><g key={i}>{x.tip&&<title>{x.tip}</title>}{label(ox,p.y-((all.length-1)*17)/2+i*17+4,x.t,{size:13,fill:x.fill,weight:x.b?700:400,anchor:right?'start':'end'})}</g>)}</g>}
    {d.count&&<g><circle cx={p.x+bx.w+2} cy={p.y-bx.h-2} r={11} fill="#14232b"/>{label(p.x+bx.w+2,p.y-bx.h+2,String(d.count),{size:11,fill:'#ffffff',weight:700,halo:false})}</g>}
   </g>;})}</g>
  {/* Physical overlays are inventory, not logical/IP adjacency. Keep the key even on boards without VLANs. */}
  {layers.legend&&physicalKinds.size>0&&<g transform={`translate(${bounds.x+20} ${bounds.y+bounds.h-Math.ceil(m.vlans.length/3)*18-26-(m.vlans.length?physicalKinds.size+1:physicalKinds.size-1)*17})`} pointerEvents="none">
   {[...physicalKinds].map((kind,i)=>{const {label:name,color,dash}=PHYS[kind],y=i*17;return <g key={kind}><line x1={0} y1={y-3} x2={25} y2={y-3} stroke={color} strokeWidth={2} strokeDasharray={dash}/>{label(34,y,kind==='patch'?'Installed data cabling':name,{size:11,anchor:'start'})}</g>;})}
  </g>}
  {/* VLAN legend */}
  {layers.legend&&m.vlans.length>0&&<g transform={`translate(${bounds.x+20} ${bounds.y+bounds.h-Math.ceil(m.vlans.length/3)*18-26})`}>
   {label(0,0,'VLANs',{size:12,weight:700,anchor:'start'})}
   {m.vlans.map((v,i)=>{const col=i%3,row=Math.floor(i/3),x=col*300,y=18+row*18,gw=v.gateways.filter(gw0=>!gw0.down).map(gw0=>gw0.vip??gw0.ip)[0];return <g key={v.vlan}><rect x={x} y={y-9} width={12} height={12} rx={2} fill={vlanColor(v.vlan)}/>
    {label(x+18,y+1,`VLAN ${v.vlan}${v.name?` ${v.name}`:''}${v.subnet?` · ${v.subnet}`:''}${gw?` · gw ${gw}`:''}`,{size:11,anchor:'start',halo:false})}</g>;})}
  </g>}
 </svg>;
}
