import {LOGISTICS_LIMITS,WORK_KIND,WORK_PRIORITY,WORK_STATUS,type CustomLogisticsItem,type EstimateSettings,type LogisticsCategory,type LogisticsPlan,type MaterialSpec,type WorkEntry} from './logistics.ts';
import {CATEGORY_LABELS,normalizeProductUrl} from './estimating.ts';

const FORMAT='network-atlas-logistics-v1';
// Worst case: JSON escapes a control character to six code units. Include work, receiving, specs, and custom items.
const SPEC_STR_MAX=LOGISTICS_LIMITS.vendor+LOGISTICS_LIMITS.sku+LOGISTICS_LIMITS.url+LOGISTICS_LIMITS.po*2+LOGISTICS_LIMITS.location+LOGISTICS_LIMITS.notes;
export const MAX_LOGISTICS_BACKUP=
 ((LOGISTICS_LIMITS.title+LOGISTICS_LIMITS.owner+LOGISTICS_LIMITS.location+LOGISTICS_LIMITS.blockers)*6+320)*LOGISTICS_LIMITS.workEntries+
 ((500+40+40)*6+160)*LOGISTICS_LIMITS.receipts+
 (620+SPEC_STR_MAX*6+240)*LOGISTICS_LIMITS.receipts+
 ((500+SPEC_STR_MAX)*6+320)*LOGISTICS_LIMITS.customItems+
 65_536;

const obj=(v:unknown):v is Record<string,unknown>=>Boolean(v&&typeof v==='object'&&!Array.isArray(v));
const text=(v:unknown,max:number):v is string=>typeof v==='string'&&v.length<=max;
const optText=(v:unknown,max:number):v is string|undefined=>v===undefined||text(v,max);
const qty=(v:unknown):v is number|null=>v===null||(typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER);
const money=(v:unknown):v is number|null|undefined=>v===undefined||v===null||(typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=1_000_000_000);
function date(v:unknown):v is string{return typeof v==='string'&&(v===''||(/^\d{4}-\d\d-\d\d$/.test(v)&&!sStartsWith0000(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v));}
const sStartsWith0000=(s:string)=>s.startsWith('0000-');

function parseSpec(raw:unknown):MaterialSpec{
 if(!obj(raw))throw Error('Invalid material specification.');
 if(!money(raw.unitCost)||!optText(raw.vendor,LOGISTICS_LIMITS.vendor)||!optText(raw.sku,LOGISTICS_LIMITS.sku)||!optText(raw.poNumber,LOGISTICS_LIMITS.po)||!optText(raw.trackingNumber,LOGISTICS_LIMITS.po)||!optText(raw.stagingLocation,LOGISTICS_LIMITS.location)||!optText(raw.notes,LOGISTICS_LIMITS.notes))throw Error('Invalid material specification.');
 if(raw.leadTimeDays!==undefined&&raw.leadTimeDays!==null&&(typeof raw.leadTimeDays!=='number'||!Number.isFinite(raw.leadTimeDays)||raw.leadTimeDays<0||raw.leadTimeDays>3650))throw Error('Invalid lead time.');
 let productUrl:string|undefined;
 if(raw.productUrl!==undefined){
  if(typeof raw.productUrl!=='string')throw Error('Invalid product URL.');
  const u=normalizeProductUrl(raw.productUrl);
  if(u===undefined)throw Error('Invalid product URL.');
  if(u)productUrl=u;
 }
 const out:MaterialSpec={};
 if(typeof raw.unitCost==='number')out.unitCost=raw.unitCost;
 if(raw.vendor)out.vendor=raw.vendor;
 if(raw.sku)out.sku=raw.sku;
 if(productUrl)out.productUrl=productUrl;
 if(typeof raw.leadTimeDays==='number')out.leadTimeDays=Math.round(raw.leadTimeDays);
 if(raw.poNumber)out.poNumber=raw.poNumber;
 if(raw.trackingNumber)out.trackingNumber=raw.trackingNumber;
 if(raw.stagingLocation)out.stagingLocation=raw.stagingLocation;
 if(raw.notes)out.notes=raw.notes;
 return out;
}

export const logisticsBackup=(p:LogisticsPlan)=>JSON.stringify({format:FORMAT,logistics:p});

export function restoreLogisticsBackup(s:string):LogisticsPlan{
 if(s.length>MAX_LOGISTICS_BACKUP)throw Error('Logistics backup is too large.');
 const json:unknown=JSON.parse(s);
 if(!obj(json)||json.format!==FORMAT||!obj(json.logistics))throw Error('Paste a Network Atlas logistics backup.');
 const {work,receiving,specs,customItems,estimate}=json.logistics;
 if(!Array.isArray(work)||!Array.isArray(receiving)||work.length>LOGISTICS_LIMITS.workEntries||receiving.length>LOGISTICS_LIMITS.receipts)throw Error('Invalid number of work or receiving entries.');
 const ids=new Set<number>(),keys=new Set<string>();
 const out:LogisticsPlan={
  receiving:receiving.map(r=>{
   if(!obj(r)||!text(r.item,500)||!text(r.category,40)||!text(r.unit,40)||!qty(r.ordered)||!qty(r.received))throw Error('Invalid receiving entry.');
   const key=JSON.stringify([r.category,r.item,r.unit]);if(keys.has(key))throw Error('The backup contains duplicate materials.');keys.add(key);
   return {item:r.item,category:r.category as LogisticsCategory,unit:r.unit,ordered:r.ordered,received:r.received};
  }),
  work:work.map(w=>{
   if(!obj(w)||typeof w.id!=='number'||!Number.isSafeInteger(w.id)||w.id<=0||w.id>=Number.MAX_SAFE_INTEGER-400||ids.has(w.id)||!text(w.title,160)||!text(w.owner,100)||!text(w.location,160)||!date(w.neededBy)||!text(w.blockers,640)||typeof w.kind!=='string'||!Object.hasOwn(WORK_KIND,w.kind)||typeof w.status!=='string'||!Object.hasOwn(WORK_STATUS,w.status))throw Error('Invalid work or risk entry.');
   if(!money(w.hours)||!money(w.cost)||(w.priority!==undefined&&(typeof w.priority!=='string'||!Object.hasOwn(WORK_PRIORITY,w.priority))))throw Error('Invalid work or risk entry.');
   ids.add(w.id);
   const entry:WorkEntry={id:w.id,title:w.title,owner:w.owner,location:w.location,neededBy:w.neededBy,blockers:w.blockers,kind:w.kind as keyof typeof WORK_KIND,status:w.status as keyof typeof WORK_STATUS};
   if(typeof w.hours==='number')entry.hours=w.hours;
   if(typeof w.cost==='number')entry.cost=w.cost;
   if(w.priority&&w.priority!=='normal')entry.priority=w.priority as keyof typeof WORK_PRIORITY;
   return entry;
  }),
 };

 if(specs!==undefined){
  if(!obj(specs)||Object.keys(specs).length>LOGISTICS_LIMITS.receipts)throw Error('Invalid material specifications.');
  const parsedSpecs:Record<string,MaterialSpec>={};
  for(const [k,v] of Object.entries(specs)){
   if(k.length>620||k==='__proto__'||k==='constructor'||k==='prototype')throw Error('Invalid material specification key.');
   const sp=parseSpec(v);
   if(Object.keys(sp).length)parsedSpecs[k]=sp;
  }
  if(Object.keys(parsedSpecs).length)out.specs=parsedSpecs;
 }

 if(customItems!==undefined){
  if(!Array.isArray(customItems)||customItems.length>LOGISTICS_LIMITS.customItems)throw Error('Invalid custom items.');
  const cIds=new Set<number>();
  const parsedCustom:CustomLogisticsItem[]=customItems.map(c=>{
   if(!obj(c)||typeof c.id!=='number'||!Number.isSafeInteger(c.id)||c.id<=0||cIds.has(c.id)||!text(c.item,500)||!c.item.trim()||typeof c.category!=='string'||!Object.hasOwn(CATEGORY_LABELS,c.category)||typeof c.qty!=='number'||!Number.isFinite(c.qty)||c.qty<0||!text(c.unit,40)||!money(c.unitCost))throw Error('Invalid custom item.');
   cIds.add(c.id);
   const sp=parseSpec(c);
   const item:CustomLogisticsItem={id:c.id,item:c.item,category:c.category as LogisticsCategory,qty:c.qty,unit:c.unit,unitCost:typeof c.unitCost==='number'?c.unitCost:null};
   if(sp.vendor)item.vendor=sp.vendor;
   if(sp.sku)item.sku=sp.sku;
   if(sp.productUrl)item.productUrl=sp.productUrl;
   if(sp.leadTimeDays!==undefined)item.leadTimeDays=sp.leadTimeDays;
   if(sp.poNumber)item.poNumber=sp.poNumber;
   if(sp.trackingNumber)item.trackingNumber=sp.trackingNumber;
   if(sp.stagingLocation)item.stagingLocation=sp.stagingLocation;
   if(sp.notes)item.notes=sp.notes;
   return item;
  });
  if(parsedCustom.length)out.customItems=parsedCustom;
 }

 if(estimate!==undefined){
  if(!obj(estimate))throw Error('Invalid estimate settings.');
  const est:EstimateSettings={};
  if(estimate.qtyBasis!==undefined){if(estimate.qtyBasis!=='planned'&&estimate.qtyBasis!=='ordered')throw Error('Invalid estimate settings.');est.qtyBasis=estimate.qtyBasis;}
  if(estimate.useReferenceCosts!==undefined){if(typeof estimate.useReferenceCosts!=='boolean')throw Error('Invalid estimate settings.');est.useReferenceCosts=estimate.useReferenceCosts;}
  for(const k of ['wastePct','opticsSparePct','shippingPct','taxPct','contingencyPct','markupPct'] as const){
   if(estimate[k]!==undefined){const v=estimate[k],cap=k==='taxPct'?50:200;if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>cap)throw Error('Invalid estimate settings.');est[k]=v;}
  }
  if(estimate.laborHours!==undefined&&estimate.laborHours!==null){if(typeof estimate.laborHours!=='number'||!Number.isFinite(estimate.laborHours)||estimate.laborHours<0||estimate.laborHours>1_000_000)throw Error('Invalid estimate settings.');est.laborHours=estimate.laborHours;}
  if(estimate.laborRate!==undefined){if(typeof estimate.laborRate!=='number'||!Number.isFinite(estimate.laborRate)||estimate.laborRate<0||estimate.laborRate>10000)throw Error('Invalid estimate settings.');est.laborRate=estimate.laborRate;}
  if(estimate.shippingFlat!==undefined){if(typeof estimate.shippingFlat!=='number'||!Number.isFinite(estimate.shippingFlat)||estimate.shippingFlat<0||estimate.shippingFlat>1_000_000_000)throw Error('Invalid estimate settings.');est.shippingFlat=estimate.shippingFlat;}
  if(Object.keys(est).length)out.estimate=est;
 }

 return out;
}
