import {LOGISTICS_LIMITS,WORK_KIND,WORK_STATUS,type LogisticsPlan} from './logistics.ts';
const FORMAT='network-atlas-logistics-v1';
// Worst case: JSON escapes a control character to six code units. Include every allowed row plus property names.
export const MAX_LOGISTICS_BACKUP=((LOGISTICS_LIMITS.title+LOGISTICS_LIMITS.owner+LOGISTICS_LIMITS.location+LOGISTICS_LIMITS.blockers)*6+240)*LOGISTICS_LIMITS.workEntries+((500+40+40)*6+160)*LOGISTICS_LIMITS.receipts+512;
const obj=(v:unknown): v is Record<string,unknown>=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max;
const qty=(v:unknown):v is number|null=>v===null||(typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER);
function date(v:unknown):v is string{return typeof v==='string'&&(v===''||(/^\d{4}-\d\d-\d\d$/.test(v)&&!v.startsWith('0000-')&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v));}
export const logisticsBackup=(p:LogisticsPlan)=>JSON.stringify({format:FORMAT,logistics:p});
export function restoreLogisticsBackup(s:string):LogisticsPlan{
 if(s.length>MAX_LOGISTICS_BACKUP)throw Error('Logistics backup is too large.');
 const json:unknown=JSON.parse(s);
 if(!obj(json)||json.format!==FORMAT||!obj(json.logistics))throw Error('Paste a Network Atlas logistics backup.');
 const {work,receiving}=json.logistics;
 if(!Array.isArray(work)||!Array.isArray(receiving)||work.length>LOGISTICS_LIMITS.workEntries||receiving.length>LOGISTICS_LIMITS.receipts)throw Error('Invalid number of work or receiving entries.');
 const ids=new Set<number>(),keys=new Set<string>();
 return {receiving:receiving.map(r=>{if(!obj(r)||!text(r.item,500)||!text(r.category,40)||!text(r.unit,40)||!qty(r.ordered)||!qty(r.received))throw Error('Invalid receiving entry.');
  const key=JSON.stringify([r.category,r.item,r.unit]);if(keys.has(key))throw Error('The backup contains duplicate materials.');keys.add(key);
  return {item:r.item,category:r.category as LogisticsPlan['receiving'][number]['category'],unit:r.unit,ordered:r.ordered,received:r.received};}),
  work:work.map(w=>{if(!obj(w)||typeof w.id!=='number'||!Number.isSafeInteger(w.id)||w.id<=0||w.id>=Number.MAX_SAFE_INTEGER-400||ids.has(w.id)||!text(w.title,160)||!text(w.owner,100)||!text(w.location,160)||!date(w.neededBy)||!text(w.blockers,640)||typeof w.kind!=='string'||!Object.hasOwn(WORK_KIND,w.kind)||typeof w.status!=='string'||!Object.hasOwn(WORK_STATUS,w.status))throw Error('Invalid work or risk entry.');
   ids.add(w.id);return {id:w.id,title:w.title,owner:w.owner,location:w.location,neededBy:w.neededBy,blockers:w.blockers,kind:w.kind as keyof typeof WORK_KIND,status:w.status as keyof typeof WORK_STATUS};})};
}
