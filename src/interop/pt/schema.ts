/* The subset of the Packet Tracer XML document that Network Atlas reads and writes, as a typed model.
   Shape (from the public prose description; exact tag names vary between PT versions, so reading is tolerant):
     PACKETTRACER5 | PACKETTRACER5_ACTIVITY
       VERSION
       NETWORK
         DEVICES / DEVICE
           ENGINE: TYPE (@model), NAME, SLOT/MODULE/PORT trees (PORT: TYPE, NAME?, IP, SUBNET, …),
                   RUNNINGCONFIG / STARTUPCONFIG (LINE…), host settings (IP, SUBNET, GATEWAY, DNS, DHCP)
           WORKSPACE: LOGICAL (X, Y), PHYSICAL (comma-separated GUID path)
         LINKS / LINK / CABLE: FROM, PORT, TO, PORT, TYPE
         NOTES / NOTE: X, Y, TEXT   (logical drawings: RECTANGLE / ELLIPSE / LINE are kept as opaque counts)
   Activities (.pka XML) may hold instruction pages, initial/answer networks and an assessment tree: only the first
   NETWORK is read; the rest is reported and never interpreted (no lock/password handling). */
import {all,attr,docElement,kid,kids,mk,parseXml,serializeXml,txt,type XNode} from './xml.ts';
import {readPtServices,writePtServices} from './services.ts';
import type {NetConfig,DhcpPool} from '../../net/types.ts';

export type PtPort={name:string;type?:string;ip?:string;mask?:string};
export type PtDevice={type:string;model:string;/** `<SAVE_REF_ID>`: what a LINK's FROM/TO names in a real file. */ref?:string;/** Network Atlas catalogue key (TYPE@atlasModel): lets our own exports re-import exactly. */atlasModel?:string;name:string;x:number;y:number;physical?:string;ports:PtPort[];running:string[];startup:string[];
 host?:{ip?:string;mask?:string;gateway?:string;dns?:string;dhcp?:boolean};
 /** Server services Packet Tracer runs on this device (DHCP pools, DNS, HTTP, FTP/TFTP, syslog, NTP, AAA, e-mail). */
 services?:NonNullable<NetConfig['services']>;dhcpPools?:DhcpPool[];serviceNotes?:string[]};
export type PtLink={from:string;fromPort:string;to:string;toPort:string;cable:string;/** Network Atlas cable type (TYPE@atlasCable) for exact re-import. */atlasCable?:string};
export type PtNote={x:number;y:number;text:string};
export type PtFile={activity:boolean;version:string;devices:PtDevice[];links:PtLink[];notes:PtNote[];
 /** Things present in the file that the model does not carry (reported, not imported). */ignored:string[]};

const num=(s:string|undefined)=>{const n=Number(s);return Number.isFinite(n)?n:0;};
const lines=(n:XNode|undefined)=>kids(n,'LINE').map(l=>l.text.replace(/\r/g,'').replace(/\s+$/,''));

/** Read a PT XML document (string or parsed tree) into the typed model. Missing pieces default; never throws. */
export function readPt(src:string|XNode):PtFile{
 const root=docElement(typeof src==='string'?parseXml(src):src);
 const name=root?.name.toUpperCase()??'',activity=/ACTIVITY/.test(name);const ignored:string[]=[];
 if(!root||!/^PACKETTRACER/.test(name))ignored.push(`Root element <${root?.name??'none'}> is not PACKETTRACER5 — read as best effort.`);
 const net=kid(root,'NETWORK')??all(root,'NETWORK')[0];
 if(activity){const extra=['INSTRUCTIONS','PAGES','ASSESSMENT','COMPARISONS','VARIABLES','ANSWER','ANSWERNETWORK','ACTIVITY'].filter(t=>all(root,t).length);
  ignored.push(`Activity file: only the network was imported${extra.length?` (not imported: ${extra.join(', ').toLowerCase()})`:''}; activity settings and locks are never read.`);}
 const devices:PtDevice[]=[];
 for(const dv of kids(kid(net,'DEVICES'),'DEVICE')){
  const en=kid(dv,'ENGINE')??dv,ty=kid(en,'TYPE');const ws=kid(dv,'WORKSPACE'),lg=kid(ws,'LOGICAL');
  const pel=all(en,'PORT');
  const ports:PtPort[]=pel.map((p,i)=>({name:txt(p,'NAME')||attr(p,'name')||`${txt(p,'TYPE')||'Port'}${i}`,...(txt(p,'TYPE')?{type:txt(p,'TYPE')}:{}),...(txt(p,'IP')?{ip:txt(p,'IP')}:{}),...(txt(p,'SUBNET')?{mask:txt(p,'SUBNET')}:{})}));
  // A real file keeps host addressing on the port (IP / SUBNET / PORT_GATEWAY / PORT_DNS / PORT_DHCP_ENABLE);
  // our own exports keep the simple ENGINE-level IP/SUBNET/GATEWAY/DNS/DHCP. Read whichever is there.
  const pa=pel.find(p=>txt(p,'IP')||/^(1|true)$/i.test(txt(p,'PORT_DHCP_ENABLE')));
  const ip=txt(en,'IP')||txt(pa,'IP')||'',mask=txt(en,'SUBNET')||txt(pa,'SUBNET')||'',gw=txt(en,'GATEWAY')||txt(pa,'PORT_GATEWAY')||'',dns=txt(en,'DNS')||txt(pa,'PORT_DNS')||'';
  const dhcp=/^(1|true|yes|on)$/i.test(txt(en,'DHCP'))||/^(1|true)$/i.test(txt(pa,'PORT_DHCP_ENABLE'));
  const host=ip||gw||dhcp?{...(ip?{ip}:{}),...(mask?{mask}:{}),...(gw?{gateway:gw}:{}),...(dns?{dns}:{}),...(dhcp?{dhcp:true}:{})}:undefined;
  devices.push({type:txt(ty)||attr(dv,'type')||'Unknown',model:attr(ty,'model')||txt(en,'MODEL')||'',...(attr(ty,'atlasModel')?{atlasModel:attr(ty,'atlasModel')}:{}),name:txt(en,'NAME')||attr(dv,'name')||`Device${devices.length}`,
   ...(()=>{const sv=/server/i.test(txt(ty)||attr(ty,'model')||'')?readPtServices(en):{notes:[]} as ReturnType<typeof readPtServices>;return {...(sv.services?{services:sv.services}:{}),...(sv.dhcpPools?{dhcpPools:sv.dhcpPools}:{}),...(sv.notes.length?{serviceNotes:sv.notes}:{})};})(),
   x:num(txt(lg,'X')),y:num(txt(lg,'Y')),...(txt(en,'SAVE_REF_ID')?{ref:txt(en,'SAVE_REF_ID')}:{}),...(txt(ws,'PHYSICAL')?{physical:txt(ws,'PHYSICAL')}:{}),ports,running:lines(kid(en,'RUNNINGCONFIG')),startup:lines(kid(en,'STARTUPCONFIG')),...(host?{host}:{})});
 }
 const links:PtLink[]=[];
 for(const ln of kids(kid(net,'LINKS'),'LINK')){const c=kid(ln,'CABLE')??ln,pp=kids(c,'PORT').map(p=>txt(p));
  links.push({from:txt(c,'FROM'),fromPort:pp[0]??'',to:txt(c,'TO'),toPort:pp[1]??'',cable:txt(c,'TYPE')||attr(ln,'type')||'',...(attr(kid(c,'TYPE'),'atlasCable')?{atlasCable:attr(kid(c,'TYPE'),'atlasCable')}:{})});}
 const notes:PtNote[]=kids(kid(net,'NOTES'),'NOTE').map(n=>({x:num(txt(n,'X')),y:num(txt(n,'Y')),text:txt(n,'TEXT')}));
 const shapes=['RECTANGLE','ELLIPSE','LINE','POLYGON'].map(t=>[t,all(kid(net,'DRAWINGS')??net,t).filter(x=>!all(kid(net,'DEVICES'),t).includes(x)).length] as const).filter(([,n])=>n);
 if(shapes.length)ignored.push(`Canvas drawings not imported: ${shapes.map(([t,n])=>`${n} ${t.toLowerCase()}${n===1?'':'s'}`).join(', ')}.`);
 return {activity,version:txt(root,'VERSION')||'',devices,links,notes,ignored};
}

/** Write the typed model as a deterministic PT XML document. */
export function writePt(f:PtFile):string{
 const dev=(d:PtDevice)=>mk('DEVICE',{children:[
  mk('ENGINE',{children:[mk('TYPE',{attrs:{model:d.model,...(d.atlasModel?{atlasModel:d.atlasModel}:{})},text:d.type}),mk('NAME',{text:d.name}),d.ref!==undefined&&mk('SAVE_REF_ID',{text:d.ref}),
   d.host&&mk('IP',{text:d.host.ip??''}),d.host&&mk('SUBNET',{text:d.host.mask??''}),d.host&&mk('GATEWAY',{text:d.host.gateway??''}),d.host?.dns!==undefined&&mk('DNS',{text:d.host.dns}),d.host&&mk('DHCP',{text:d.host.dhcp?'1':'0'}),
   d.ports.length>0&&mk('SLOT',{children:[mk('MODULE',{children:d.ports.map(p=>mk('PORT',{children:[mk('TYPE',{text:p.type??''}),mk('NAME',{text:p.name}),p.ip!==undefined&&mk('IP',{text:p.ip}),p.mask!==undefined&&mk('SUBNET',{text:p.mask})]}))})]}),
   ...writePtServices({...(d.services?{services:d.services}:{}),...(d.dhcpPools?{dhcpPools:d.dhcpPools}:{})}).nodes,
   mk('RUNNINGCONFIG',{children:d.running.map(l=>mk('LINE',{text:l}))}),mk('STARTUPCONFIG',{children:d.startup.map(l=>mk('LINE',{text:l}))})]}),
  mk('WORKSPACE',{children:[mk('LOGICAL',{children:[mk('X',{text:d.x}),mk('Y',{text:d.y})]}),d.physical!==undefined&&mk('PHYSICAL',{text:d.physical})]})]});
 const doc=mk(f.activity?'PACKETTRACER5_ACTIVITY':'PACKETTRACER5',{children:[mk('VERSION',{text:f.version}),mk('NETWORK',{children:[
  mk('DEVICES',{children:f.devices.map(dev)}),
  mk('LINKS',{children:f.links.map(l=>mk('LINK',{children:[mk('CABLE',{children:[mk('FROM',{text:l.from}),mk('PORT',{text:l.fromPort}),mk('TO',{text:l.to}),mk('PORT',{text:l.toPort}),mk('TYPE',{attrs:l.atlasCable?{atlasCable:l.atlasCable}:{},text:l.cable})]})]}))}),
  f.notes.length>0&&mk('NOTES',{children:f.notes.map(n=>mk('NOTE',{children:[mk('X',{text:n.x}),mk('Y',{text:n.y}),mk('TEXT',{text:n.text})]}))})]})]});
 return serializeXml(doc);
}
