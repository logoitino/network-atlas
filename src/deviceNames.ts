import {catalog,type Board,type Kind} from './board.ts';
import {applianceModels,references} from './references.ts';

/** The name a newly added device gets: a short code from its model (C9300-48P, PP, PDU…) plus the first free number. */
export function newDeviceName(b:Board,k:Kind,model:string):string{
 const ref=model.startsWith('reference:')?model.slice(10):'',label=ref?(references as Record<string,{model:string}>)[ref]?.model??'':applianceModels[k]?.find(m=>m.key===model)?.model??'';
 const ABBR:Record<string,string>={switch:'SW',router:'RTR',firewall:'FW',server:'SRV',workstation:'PC',patch:'PP',ap:'AP',phone:'PHONE',power:'PDU'};
 let code='';
 if(/^(ucg|usw|udm|udr|ux|u6|u7|unvr|uck|g5)/.test(model))code=model.split('-').map((w,i)=>i===0?w.toUpperCase():w==='poe'?'PoE':w.charAt(0).toUpperCase()+w.slice(1)).join('-');
 else if(/^hcm-/.test(model))code='HCM';else if(/^vcm-/.test(model))code='VCM';else if(/^shelf-/.test(model))code='SHELF';else if(/^blank-/.test(model))code='BLANK';else if(/^pdu-/.test(model))code='PDU';
 // Busbar racks have no PDUs: a rectifier shelf is a power shelf (PS, as in the GB300 pod's ps01…), a battery shelf a BBU.
 else if(/-power-shelf$/.test(model))code='PS';else if(/-bbu-shelf$/.test(model))code='BBU';
 else{const head=label.split(' · ')[0].replace(/\(.*?\)/g,'').trim(),tok=head.split(/\s+/).find(t=>/\d/.test(t)&&/[A-Za-z]/.test(t)&&!/^\d+(U|RU|-port|-LC)$/i.test(t)&&t.length<=18);code=(tok??'').replace(/[^A-Za-z0-9-]/g,'').replace(/^N9K-C/,'N');}
 if(!code)code=k==='patch'?'PP':ABBR[k]??catalog[k].name.replace(/\s+/g,'-');
 const used=new Set(b.devices.map(d=>d.name));let n=1;while(used.has(`${code}-${n}`))n++;return `${code}-${n}`;
}
