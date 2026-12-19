/* Project Studio Estimating, Product Links, Exact Costing & Multi-Format Export (PDF / CSV / TSV).
   All currency math runs in integer cents (Math.round(v * 100)) so subtotals, tax, contingency,
   and markup never suffer IEEE-754 floating-point drift. */
import {PdfDocBuilder} from '../../export/pdf.ts';
import {
 LOGISTICS_LIMITS,
 WORK_KIND,
 WORK_STATUS,
 materialKey,
 quantityMath,
 receivingRows,
 safeSpreadsheetCell,
 type CustomLogisticsItem,
 type EstimateSettings,
 type LogisticsCategory,
 type LogisticsMaterial,
 type LogisticsPlan,
 type MaterialIdentity,
 type MaterialSpec,
 type ReceivingStatus,
} from './logistics.ts';

export const CATEGORY_LABELS:Record<LogisticsCategory,string>={
 active:'Active hardware',
 cabling:'Structured cabling',
 optics:'Optics & transceivers',
 rack:'Racks & patching',
 power:'Power & UPS',
 tools:'Tools & consumables',
 licence:'Licensing & support',
 labor:'Field labor & services',
 shipping:'Freight & logistics',
 other:'Custom / specialty',
};

const MAX_MONEY=1_000_000_000;
const MAX_LEAD_DAYS=3650;
const MAX_LABOR_HOURS=1_000_000;
const round2=(n:number)=>Math.round((n+Number.EPSILON)*100)/100;
const toCents=(n:number)=>Math.round(n*100);
const fromCents=(c:number)=>Math.round(c)/100;

/** Validate an external product link: allows empty string or http(s):// URLs with a valid host; undefined = invalid. */
export function normalizeProductUrl(raw:string):string|undefined{
 const s=raw.trim();
 if(!s)return '';
 if(s.length>LOGISTICS_LIMITS.url||/[\s<>\\\u0000-\u001F]/.test(s))return undefined;
 try{
  const u=new URL(s);
  if(u.protocol!=='http:'&&u.protocol!=='https:')return undefined;
  if(!u.hostname||(!u.hostname.includes('.')&&u.hostname!=='localhost'))return undefined;
  if(u.toString()==='https:///')return undefined;
  // Preserve exact ASCII URL spelling; percent-encode non-ASCII characters (RFC 3986) for valid HTTP/PDF URIs
  const normalized=/^[\x20-\x7E]+$/.test(s)?s:u.href;
  return normalized.length<=LOGISTICS_LIMITS.url?normalized:undefined;
 }catch{
  return undefined;
 }
}

/** Parse user money input ('$1,249.50', '0', '' -> null; invalid -> undefined). Up to 2 decimal places. */
export function parseMoneyInput(raw:string):number|null|undefined{
 const s=raw.trim();
 if(!s)return null;
 const stripped=s.replace(/^\$\s*/,'').replace(/,/g,'');
 if(!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(stripped))return undefined;
 const n=Number(stripped);
 return Number.isFinite(n)&&n>=0&&n<=MAX_MONEY?round2(n):undefined;
}

export function formatMoney(amount:number|null|undefined):string{
 if(amount===null||amount===undefined||!Number.isFinite(amount))return '—';
 return '$'+amount.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
}

/** Realistic street/list reference unit estimate (USD) when the user has not entered an exact vendor quote yet. */
export function referenceUnitCost(m:Pick<LogisticsMaterial,'item'|'category'|'unit'>):number{
 const s=m.item.toLowerCase();
 if(/gb300|nvswitch|ai pod/.test(s))return 45000;
 if(/7808|7804|9508|9407|ptx10008|cisco-8808|rls/.test(s))return 28500;
 if(/7060|7050|qfx|9500|mx304|mx204|asr99|waveserver|sn5600|wedge400|minipack/.test(s))return 12800;
 if(/f5|big-ip|pa-3220|srx1500|sns-3615|\bise\b/.test(s))return 9400;
 if(/9300x|722xpm|ex4400/.test(s))return 5400;
 if(/9300|720xp|6300m|9200|ex4300|8300/.test(s))return 3850;
 if(/fpr-1140|srx345|fortigate|mx68|cradlepoint|e3000|ccr2004|udm/.test(s))return 1450;
 if(/nodegrid|opengear|cm8148/.test(s))return 3600;
 if(/cw9166|ap-635|u7-pro|u6-pro|wireless ap|\bap\b/.test(s))return 795;
 if(/phone|cp-8841/.test(s))return 245;
 if(/camera|g5-/.test(s))return 299;
 if(/r760|r660|dl380|server/.test(s))return 8900;
 if(m.category==='active')return 1200;

 if(/800g|400g|qsfp-dd|osfp|dr4|fr4/.test(s))return 690;
 if(/100g|qsfp28|sr4|lr4|25g|sfp28/.test(s))return 145;
 if(/10g|sfp\+|sr optic|lr optic/.test(s))return 38;
 if(m.category==='optics')return 65;

 if(/305\s*m|1000\s*ft|box|spool/.test(s))return 265;
 if(/mpo|trunk/.test(s))return 135;
 if(/dac|aoc/.test(s))return 55;
 if(/om4|os2|lc-lc|fibre|fiber/.test(s))return m.unit==='m'||m.unit==='ft'?3.5:18;
 if(/patch lead|patch cord|cat6a/.test(s))return m.unit==='m'||m.unit==='ft'?1.85:7.5;
 if(m.category==='cabling')return m.unit==='box'?240:12;

 if(/42u|45u|48u|open rack|orv3|cabinet/.test(s))return 1650;
 if(/2-post|wall rack|12u/.test(s))return 480;
 if(/cassette|fhd|cch/.test(s))return 285;
 if(/patch panel/.test(s))return 145;
 if(/manager|blank|shelf/.test(s))return 55;
 if(m.category==='rack')return 195;

 if(/power shelf|bbu/.test(s))return 4200;
 if(/ups/.test(s))return 1850;
 if(/switched.*pdu|metered.*pdu|0u.*pdu|ap8868/.test(s))return 890;
 if(/pdu/.test(s))return 320;
 if(m.category==='power')return 450;

 if(m.category==='licence')return 490;
 if(/fluke|otdr|certif|splicer/.test(s))return 1250;
 if(/label|cartridge|velcro|tie/.test(s))return 28;
 if(m.category==='tools')return 65;
 return 100;
}

// Keep internal/trailing spaces while typing so multi-word names ("Graybar Electric") never eat spaces; drop only whitespace-only strings.
const keepText=(v:string|undefined,max:number)=>v!==undefined&&v.trim().length>0?v.slice(0,max):undefined;

const cleanSpec=(sp:MaterialSpec):MaterialSpec|undefined=>{
 const out:MaterialSpec={};
 if(sp.unitCost!==undefined&&sp.unitCost!==null&&Number.isFinite(sp.unitCost)&&sp.unitCost>=0&&sp.unitCost<=MAX_MONEY)out.unitCost=round2(sp.unitCost);
 const vendor=keepText(sp.vendor,LOGISTICS_LIMITS.vendor);if(vendor)out.vendor=vendor;
 const sku=keepText(sp.sku,LOGISTICS_LIMITS.sku);if(sku)out.sku=sku;
 if(sp.productUrl?.trim()){const u=normalizeProductUrl(sp.productUrl);if(u)out.productUrl=u;}
 if(sp.leadTimeDays!==undefined&&sp.leadTimeDays!==null&&Number.isFinite(sp.leadTimeDays)&&sp.leadTimeDays>=0)out.leadTimeDays=Math.min(MAX_LEAD_DAYS,Math.round(sp.leadTimeDays));
 const po=keepText(sp.poNumber,LOGISTICS_LIMITS.po);if(po)out.poNumber=po;
 const trk=keepText(sp.trackingNumber,LOGISTICS_LIMITS.po);if(trk)out.trackingNumber=trk;
 const stg=keepText(sp.stagingLocation,LOGISTICS_LIMITS.location);if(stg)out.stagingLocation=stg;
 const nts=keepText(sp.notes,LOGISTICS_LIMITS.notes);if(nts)out.notes=nts;
 return Object.keys(out).length?out:undefined;
};

const emptyPlan=():LogisticsPlan=>({receiving:[],work:[]});
const prunePlan=(p:LogisticsPlan):LogisticsPlan=>{
 const out:LogisticsPlan={receiving:p.receiving,work:p.work};
 if(p.specs&&Object.keys(p.specs).length)out.specs=p.specs;
 if(p.customItems&&p.customItems.length)out.customItems=p.customItems;
 if(p.estimate&&Object.keys(p.estimate).length)out.estimate=p.estimate;
 return out;
};

/** Set or update vendor, SKU, product link, exact unit cost, PO/tracking, or lead time on a planned material line. */
export function setMaterialSpec(plan:LogisticsPlan|undefined,material:MaterialIdentity,patch:Partial<MaterialSpec>):LogisticsPlan{
 const p=plan??emptyPlan();
 const key=materialKey(material),prev=p.specs?.[key]??{};
 const merged:MaterialSpec={...prev,...patch};
 if(patch.unitCost===null)delete merged.unitCost;
 if(patch.leadTimeDays===null)delete merged.leadTimeDays;
 const cleaned=cleanSpec(merged);
 const nextSpecs={...(p.specs??{})};
 if(cleaned)nextSpecs[key]=cleaned;else delete nextSpecs[key];
 return prunePlan({...p,specs:nextSpecs});
}

export type NewCustomItemInput={
 item:string;
 category:LogisticsCategory;
 qty:number;
 unit:string;
 unitCost:number|null;
 vendor?:string;
 sku?:string;
 productUrl?:string;
 leadTimeDays?:number|null;
 poNumber?:string;
 trackingNumber?:string;
 stagingLocation?:string;
 notes?:string;
};

export function addCustomItem(plan:LogisticsPlan|undefined,input:NewCustomItemInput):LogisticsPlan{
 const p=plan??emptyPlan(),list=p.customItems??[];
 if(list.length>=LOGISTICS_LIMITS.customItems)return p;
 const item=input.item.trim().slice(0,500);
 if(!item)return p;
 const qty=Number.isFinite(input.qty)&&input.qty>=0?round2(input.qty):1;
 const unit=(input.unit.trim()||'ea').slice(0,40);
 const unitCost=input.unitCost!==null&&Number.isFinite(input.unitCost)&&input.unitCost>=0&&input.unitCost<=MAX_MONEY?round2(input.unitCost):null;
 const url=input.productUrl?normalizeProductUrl(input.productUrl):undefined;
 const id=list.reduce((m,x)=>Math.max(m,x.id),0)+1;
 const vendor=keepText(input.vendor,LOGISTICS_LIMITS.vendor);
 const sku=keepText(input.sku,LOGISTICS_LIMITS.sku);
 const po=keepText(input.poNumber,LOGISTICS_LIMITS.po);
 const trk=keepText(input.trackingNumber,LOGISTICS_LIMITS.po);
 const stg=keepText(input.stagingLocation,LOGISTICS_LIMITS.location);
 const nts=keepText(input.notes,LOGISTICS_LIMITS.notes);
 const entry:CustomLogisticsItem={
  id,item,category:input.category,qty,unit,unitCost,
  ...(vendor?{vendor}:{}),
  ...(sku?{sku}:{}),
  ...(url?{productUrl:url}:{}),
  ...(input.leadTimeDays!==undefined&&input.leadTimeDays!==null&&Number.isFinite(input.leadTimeDays)&&input.leadTimeDays>=0?{leadTimeDays:Math.min(MAX_LEAD_DAYS,Math.round(input.leadTimeDays))}:{}),
  ...(po?{poNumber:po}:{}),
  ...(trk?{trackingNumber:trk}:{}),
  ...(stg?{stagingLocation:stg}:{}),
  ...(nts?{notes:nts}:{}),
 };
 return prunePlan({...p,customItems:[...list,entry]});
}

export function updateCustomItem(plan:LogisticsPlan|undefined,id:number,patch:Partial<Omit<CustomLogisticsItem,'id'>>):LogisticsPlan{
 const p=plan??emptyPlan();
 if(!p.customItems?.length)return p;
 const next=p.customItems.map(c=>{
  if(c.id!==id)return c;
  let nextCost=c.unitCost;
  if(patch.unitCost===null)nextCost=null;
  else if(patch.unitCost!==undefined&&Number.isFinite(patch.unitCost)&&patch.unitCost>=0&&patch.unitCost<=MAX_MONEY)nextCost=round2(patch.unitCost);

  const u:CustomLogisticsItem={
   ...c,
   ...(patch.item!==undefined&&patch.item.trim()?{item:patch.item.slice(0,500)}:{}),
   ...(patch.category!==undefined?{category:patch.category}:{}),
   ...(patch.qty!==undefined&&Number.isFinite(patch.qty)&&patch.qty>=0?{qty:round2(patch.qty)}:{}),
   ...(patch.unit!==undefined&&patch.unit.trim()?{unit:patch.unit.slice(0,40)}:{}),
   unitCost:nextCost,
  };
  const strField=(k:'vendor'|'sku'|'poNumber'|'trackingNumber'|'stagingLocation'|'notes',max:number)=>{
   if(patch[k]!==undefined){const v=keepText(patch[k],max);if(v)u[k]=v;else delete u[k];}
  };
  strField('vendor',LOGISTICS_LIMITS.vendor);
  strField('sku',LOGISTICS_LIMITS.sku);
  strField('poNumber',LOGISTICS_LIMITS.po);
  strField('trackingNumber',LOGISTICS_LIMITS.po);
  strField('stagingLocation',LOGISTICS_LIMITS.location);
  strField('notes',LOGISTICS_LIMITS.notes);
  if(patch.productUrl!==undefined){
   const url=normalizeProductUrl(patch.productUrl);
   if(url==='')delete u.productUrl;
   else if(url!==undefined)u.productUrl=url;
  }
  if(patch.leadTimeDays!==undefined){
   if(patch.leadTimeDays===null)delete u.leadTimeDays;
   else if(Number.isFinite(patch.leadTimeDays)&&patch.leadTimeDays>=0)u.leadTimeDays=Math.min(MAX_LEAD_DAYS,Math.round(patch.leadTimeDays));
  }
  return u;
 });
 return prunePlan({...p,customItems:next});
}

export function removeCustomItem(plan:LogisticsPlan|undefined,id:number):LogisticsPlan{
 const p=plan??emptyPlan();
 if(!p.customItems?.length)return p;
 return prunePlan({...p,customItems:p.customItems.filter(c=>c.id!==id)});
}

const clampPct=(v:number|undefined,max=200)=>v!==undefined&&Number.isFinite(v)&&v>=0?Math.min(max,round2(v)):undefined;
export function updateEstimateSettings(plan:LogisticsPlan|undefined,patch:Partial<EstimateSettings>):LogisticsPlan{
 const p=plan??emptyPlan(),cur={...(p.estimate??{})};
 if(patch.qtyBasis==='planned'||patch.qtyBasis==='ordered')cur.qtyBasis=patch.qtyBasis;
 if(patch.useReferenceCosts!==undefined)cur.useReferenceCosts=Boolean(patch.useReferenceCosts);
 for(const k of ['wastePct','opticsSparePct','shippingPct','taxPct','contingencyPct','markupPct'] as const){
  if(patch[k]!==undefined){const v=clampPct(patch[k],k==='taxPct'?50:200);if(v!==undefined)cur[k]=v;}
 }
 if(patch.laborHours===null)delete cur.laborHours;
 else if(patch.laborHours!==undefined&&Number.isFinite(patch.laborHours)&&patch.laborHours>=0)cur.laborHours=Math.min(MAX_LABOR_HOURS,round2(patch.laborHours));
 if(patch.laborRate!==undefined&&Number.isFinite(patch.laborRate)&&patch.laborRate>=0&&patch.laborRate<=10000)cur.laborRate=round2(patch.laborRate);
 if(patch.shippingFlat!==undefined&&Number.isFinite(patch.shippingFlat)&&patch.shippingFlat>=0&&patch.shippingFlat<=MAX_MONEY)cur.shippingFlat=round2(patch.shippingFlat);
 return prunePlan({...p,estimate:cur});
}

export const DEFAULT_ESTIMATE:Required<Omit<EstimateSettings,'laborHours'>>&{laborHours:number|null}={
 qtyBasis:'planned',
 wastePct:10,
 opticsSparePct:0,
 laborHours:null,
 laborRate:125,
 shippingFlat:0,
 shippingPct:0,
 taxPct:0,
 contingencyPct:10,
 markupPct:0,
 useReferenceCosts:true,
};

export function resolvedEstimateSettings(plan:LogisticsPlan|undefined):typeof DEFAULT_ESTIMATE{
 return {...DEFAULT_ESTIMATE,...(plan?.estimate??{})};
}

export type EstimateRow={
 key:string;
 source:'planned'|'custom';
 customId?:number;
 item:string;
 category:LogisticsCategory;
 unit:string;
 plannedQty:number;
 billableQty:number;
 orderedQty:number|null;
 receivedQty:number|null;
 shortQty:number|null;
 status:ReceivingStatus;
 unitCost:number|null;
 referenceCost:number;
 costSource:'exact'|'reference'|'unpriced';
 extendedCost:number;
 vendor:string;
 sku:string;
 productUrl:string;
 leadTimeDays:number|null;
 poNumber:string;
 trackingNumber:string;
 stagingLocation:string;
 notes:string;
};

function applyWaste(qty:number,unit:string,pct:number):number{
 if(!pct||qty<=0)return qty;
 const raw=qty*(1+pct/100);
 return /^(m|ft|hr|h)$/i.test(unit)?round2(raw):Math.ceil(raw-1e-9);
}

export function estimateRows(plan:LogisticsPlan|undefined,materials:readonly LogisticsMaterial[]):EstimateRow[]{
 const cfg=resolvedEstimateSettings(plan);
 const recvMap=new Map(receivingRows(plan,materials,{includeCustom:true}).map(r=>[r.key,r]));
 const out:EstimateRow[]=[];

 const grouped=new Map<string,LogisticsMaterial>();
 for(const m of materials){
  const k=materialKey(m),prev=grouped.get(k);
  if(prev)prev.qty=quantityMath(prev.qty,m.qty);else grouped.set(k,{...m});
 }

 // Track all physical rows sharing a materialKey so `qtyBasis: 'ordered'` allocates merged ordered quantities proportionally without double-billing
 type RawCandidate={matKey:string;source:'planned'|'custom';custom?:CustomLogisticsItem;planned?:LogisticsMaterial};
 const candidates:RawCandidate[]=[
  ...Array.from(grouped.entries()).map(([matKey,planned])=>({matKey,source:'planned' as const,planned})),
  ...(plan?.customItems??[]).map(custom=>({matKey:materialKey({item:custom.item,category:custom.category,unit:custom.unit}),source:'custom' as const,custom})),
 ];
 const keyTotals=new Map<string,{totalPlanned:number;count:number;seen:number;allocated:number}>();
 for(const cand of candidates){
  if(cand.custom&&(cand.custom.category==='labor'||cand.custom.category==='shipping'))continue;
  const qty=cand.planned?cand.planned.qty:cand.custom!.qty;
  const prev=keyTotals.get(cand.matKey)??{totalPlanned:0,count:0,seen:0,allocated:0};
  prev.totalPlanned=quantityMath(prev.totalPlanned,qty);
  prev.count+=1;
  keyTotals.set(cand.matKey,prev);
 }

 const resolveOrderedShare=(matKey:string,rowPlanned:number,unit:string,isService:boolean):number=>{
  if(cfg.qtyBasis!=='ordered'||isService)return rowPlanned;
  const r=recvMap.get(matKey);
  if(!r||r.ordered===null)return rowPlanned;
  const kt=keyTotals.get(matKey);
  if(!kt||kt.count<=1)return r.ordered;
  kt.seen+=1;
  if(kt.seen===kt.count)return Math.max(0,quantityMath(r.ordered,kt.allocated,true));
  const rawShare=kt.totalPlanned>0?r.ordered*(rowPlanned/kt.totalPlanned):r.ordered/kt.count;
  const discrete=!/^(m|ft|hr|h)$/i.test(unit)&&Number.isInteger(r.ordered);
  const share=discrete?Math.floor(rawShare+1e-9):round2(rawShare);
  kt.allocated=quantityMath(kt.allocated,share);
  return share;
 };

 for(const cand of candidates){
  if(cand.source==='planned'&&cand.planned){
   const m=cand.planned,key=cand.matKey,spec=plan?.specs?.[key]??{},r=recvMap.get(key);
   const baseQty=resolveOrderedShare(key,m.qty,m.unit,false);
   const pct=m.category==='cabling'&&cfg.qtyBasis==='planned'?cfg.wastePct:m.category==='optics'&&cfg.qtyBasis==='planned'?cfg.opticsSparePct:0;
   const billableQty=applyWaste(baseQty,m.unit,pct);
   const refCost=referenceUnitCost(m);
   const exact=spec.unitCost!==undefined&&spec.unitCost!==null?spec.unitCost:null;
   const unitCost=exact!==null?exact:cfg.useReferenceCosts?refCost:null;
   const costSource:EstimateRow['costSource']=exact!==null?'exact':cfg.useReferenceCosts?'reference':'unpriced';
   const extendedCost=unitCost===null?0:fromCents(Math.round(billableQty*toCents(unitCost)));
   out.push({
    key,source:'planned',item:m.item,category:m.category,unit:m.unit,
    plannedQty:m.qty,billableQty,
    orderedQty:r?.ordered??null,receivedQty:r?.received??null,shortQty:r?.short??null,status:r?.status??'Not tracked',
    unitCost,referenceCost:refCost,costSource,extendedCost,
    vendor:spec.vendor??'',sku:spec.sku??'',productUrl:spec.productUrl??'',
    leadTimeDays:spec.leadTimeDays??null,poNumber:spec.poNumber??'',trackingNumber:spec.trackingNumber??'',
    stagingLocation:spec.stagingLocation??'',notes:spec.notes??'',
   });
  }else if(cand.custom){
   const c=cand.custom,isService=c.category==='labor'||c.category==='shipping',r=isService?undefined:recvMap.get(cand.matKey);
   const baseQty=resolveOrderedShare(cand.matKey,c.qty,c.unit,isService);
   const pct=c.category==='cabling'&&cfg.qtyBasis==='planned'?cfg.wastePct:c.category==='optics'&&cfg.qtyBasis==='planned'?cfg.opticsSparePct:0;
   const billableQty=applyWaste(baseQty,c.unit,pct);
   const refCost=referenceUnitCost(c);
   const unitCost=c.unitCost!==null?c.unitCost:cfg.useReferenceCosts?refCost:null;
   const costSource:EstimateRow['costSource']=c.unitCost!==null?'exact':cfg.useReferenceCosts?'reference':'unpriced';
   const extendedCost=unitCost===null?0:fromCents(Math.round(billableQty*toCents(unitCost)));
   out.push({
    key:`custom:${c.id}`,source:'custom',customId:c.id,item:c.item,category:c.category,unit:c.unit,
    plannedQty:c.qty,billableQty,
    orderedQty:r?.ordered??null,receivedQty:r?.received??null,shortQty:r?.short??null,
    status:isService?'Not tracked':(r?.status??'Not tracked'),
    unitCost,referenceCost:refCost,costSource,extendedCost,
    vendor:c.vendor??'',sku:c.sku??'',productUrl:c.productUrl??'',
    leadTimeDays:c.leadTimeDays??null,poNumber:c.poNumber??'',trackingNumber:c.trackingNumber??'',
    stagingLocation:c.stagingLocation??'',notes:c.notes??'',
   });
  }
 }
 return out;
}

export type CategoryBreakdown={category:LogisticsCategory;label:string;lines:number;subtotal:number;sharePct:number};

export type EstimateSummary={
 totalLines:number;
 exactLines:number;
 referenceLines:number;
 unpricedLines:number;
 linkedLines:number;
 materialsSubtotal:number;
 customLaborSubtotal:number;
 customShippingSubtotal:number;
 workRegisterCost:number;
 laborHours:number;
 laborRate:number;
 laborSubtotal:number;
 shippingTotal:number;
 taxTotal:number;
 preContingencyTotal:number;
 contingencyTotal:number;
 costSubtotal:number;
 markupTotal:number;
 grandTotal:number;
 costPerUser:number|null;
 costPerDrop:number|null;
 maxLeadTimeDays:number|null;
 projectedReadyDate:string|null;
 leadTimeRisk:boolean;
 categories:CategoryBreakdown[];
};

export type EstimateContext={
 buildPhaseHours?:number;
 users?:number;
 wiredDrops?:number;
 deadline?:string;
 today?:string;
};

function localDateIso():string{
 const d=new Date();
 return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
}

export function laborDetailLabel(sum:Pick<EstimateSummary,'laborHours'|'laborRate'|'workRegisterCost'|'customLaborSubtotal'>):string{
 const parts=[`${sum.laborHours} h @ ${formatMoney(sum.laborRate)}/h`];
 if(sum.workRegisterCost>0)parts.push(`${formatMoney(sum.workRegisterCost)} work items`);
 if(sum.customLaborSubtotal>0)parts.push(`${formatMoney(sum.customLaborSubtotal)} labor lines`);
 return `Field Labor (${parts.join(' + ')})`;
}

export function estimateSummary(plan:LogisticsPlan|undefined,materials:readonly LogisticsMaterial[],ctx:EstimateContext={}):EstimateSummary{
 const cfg=resolvedEstimateSettings(plan);
 const rows=estimateRows(plan,materials);

 // Physical/licensing material lines vs custom service/freight lines
 const matRows=rows.filter(r=>r.category!=='labor'&&r.category!=='shipping');
 const customLaborCents=rows.filter(r=>r.category==='labor').reduce((s,r)=>s+toCents(r.extendedCost),0);
 const customShipCents=rows.filter(r=>r.category==='shipping').reduce((s,r)=>s+toCents(r.extendedCost),0);

 const matCents=matRows.reduce((sum,r)=>sum+toCents(r.extendedCost),0);
 const materialsSubtotal=fromCents(matCents);
 const customLaborSubtotal=fromCents(customLaborCents);
 const customShippingSubtotal=fromCents(customShipCents);

 const workHours=(plan?.work??[]).reduce((s,w)=>s+(w.hours??0),0);
 const workCostCents=(plan?.work??[]).reduce((s,w)=>s+toCents(w.cost??0),0);
 const workRegisterCost=fromCents(workCostCents);

 const defaultHours=round2((ctx.buildPhaseHours??0)+workHours);
 const laborHours=cfg.laborHours!==null?cfg.laborHours:defaultHours;
 const laborCents=Math.round(laborHours*toCents(cfg.laborRate))+workCostCents+customLaborCents;
 const laborSubtotal=fromCents(laborCents);

 const shipCents=toCents(cfg.shippingFlat)+Math.round(matCents*(cfg.shippingPct/100))+customShipCents;
 const shippingTotal=fromCents(shipCents);

 const taxCents=Math.round(matCents*(cfg.taxPct/100));
 const taxTotal=fromCents(taxCents);

 const preContCents=matCents+laborCents+shipCents+taxCents;
 const preContingencyTotal=fromCents(preContCents);

 const contCents=Math.round(preContCents*(cfg.contingencyPct/100));
 const contingencyTotal=fromCents(contCents);

 const costSubCents=preContCents+contCents;
 const costSubtotal=fromCents(costSubCents);

 const markupCents=Math.round(costSubCents*(cfg.markupPct/100));
 const markupTotal=fromCents(markupCents);

 const grandCents=costSubCents+markupCents;
 const grandTotal=fromCents(grandCents);

 const costPerUser=ctx.users&&ctx.users>0?fromCents(Math.round(grandCents/ctx.users)):null;
 const costPerDrop=ctx.wiredDrops&&ctx.wiredDrops>0?fromCents(Math.round(grandCents/ctx.wiredDrops)):null;

 // Only unreceived lines carry active delivery lead-time schedule risk
 const pendingLeads=rows.filter(r=>r.status!=='Received').map(r=>r.leadTimeDays).filter((d):d is number=>d!==null&&d>0);
 const maxLeadTimeDays=pendingLeads.length?Math.max(...pendingLeads):null;
 let projectedReadyDate:string|null=null,leadTimeRisk=false;
 if(maxLeadTimeDays!==null){
  const todayStr=ctx.today&&/^\d{4}-\d\d-\d\d$/.test(ctx.today)?ctx.today:localDateIso();
  const baseDate=new Date(`${todayStr}T00:00:00Z`);
  const ready=new Date(baseDate.getTime()+maxLeadTimeDays*86_400_000);
  projectedReadyDate=ready.toISOString().slice(0,10);
  if(ctx.deadline&&/^\d{4}-\d\d-\d\d$/.test(ctx.deadline)&&projectedReadyDate>ctx.deadline)leadTimeRisk=true;
 }

 const totalRowCents=rows.reduce((s,r)=>s+toCents(r.extendedCost),0);
 const catMap=new Map<LogisticsCategory,{lines:number;cents:number}>();
 for(const r of rows){
  const prev=catMap.get(r.category)??{lines:0,cents:0};
  prev.lines+=1;prev.cents+=toCents(r.extendedCost);
  catMap.set(r.category,prev);
 }
 const categories:CategoryBreakdown[]=Array.from(catMap.entries()).map(([category,v])=>({
  category,
  label:CATEGORY_LABELS[category]??category,
  lines:v.lines,
  subtotal:fromCents(v.cents),
  sharePct:totalRowCents>0?round2((v.cents/totalRowCents)*100):0,
 })).sort((a,b)=>b.subtotal-a.subtotal);

 return {
  totalLines:rows.length,
  exactLines:rows.filter(r=>r.costSource==='exact').length,
  referenceLines:rows.filter(r=>r.costSource==='reference').length,
  unpricedLines:rows.filter(r=>r.costSource==='unpriced').length,
  linkedLines:rows.filter(r=>Boolean(r.productUrl)).length,
  materialsSubtotal,
  customLaborSubtotal,
  customShippingSubtotal,
  workRegisterCost,
  laborHours,
  laborRate:cfg.laborRate,
  laborSubtotal,
  shippingTotal,
  taxTotal,
  preContingencyTotal,
  contingencyTotal,
  costSubtotal,
  markupTotal,
  grandTotal,
  costPerUser,
  costPerDrop,
  maxLeadTimeDays,
  projectedReadyDate,
  leadTimeRisk,
  categories,
 };
}

function buildSheetMatrix(plan:LogisticsPlan|undefined,materials:readonly LogisticsMaterial[],ctx:EstimateContext&{projectName?:string}):(string|number|null)[][]{
 const cfg=resolvedEstimateSettings(plan);
 const rows=estimateRows(plan,materials);
 const sum=estimateSummary(plan,materials,ctx);
 const header=[
  'Source','Item','Category','Vendor','SKU / Part #','Product URL','Unit',
  'Planned Qty','Billable Qty','Ordered Qty','Received Qty','Short Qty','Receiving Status',
  'Unit Cost (USD)','Cost Type','Extended Cost (USD)','Lead Time (days)','PO #','Tracking #','Staging / Notes',
 ];
 const body:(string|number|null)[][]=rows.map(r=>[
  r.source==='custom'?'Custom':'Planned',
  r.item.trim(),
  CATEGORY_LABELS[r.category]??r.category,
  r.vendor.trim(),
  r.sku.trim(),
  r.productUrl,
  r.unit.trim(),
  r.plannedQty,
  r.billableQty,
  r.orderedQty,
  r.receivedQty,
  r.shortQty,
  r.status,
  r.unitCost,
  r.costSource==='exact'?'Exact':r.costSource==='reference'?'Reference est.':'Unpriced',
  r.extendedCost,
  r.leadTimeDays,
  r.poNumber.trim(),
  r.trackingNumber.trim(),
  [r.stagingLocation.trim(),r.notes.trim()].filter(Boolean).join(' — '),
 ]);
 const summaryRows:(string|number|null)[][]=[
  [],
  ['SUMMARY',ctx.projectName??'Project Estimate','','','','','','','','','','','','','Materials Subtotal',sum.materialsSubtotal,'','','',''],
  ['SUMMARY',laborDetailLabel(sum),'','','','','','','','','','','','','Labor Subtotal',sum.laborSubtotal,'','','',''],
  ['SUMMARY','Shipping / Freight','','','','','','','','','','','','','Shipping',sum.shippingTotal,'','','',''],
  ['SUMMARY',`Sales Tax (${cfg.taxPct}%)`,'','','','','','','','','','','','','Tax',sum.taxTotal,'','','',''],
  ['SUMMARY',`Contingency (${cfg.contingencyPct}%)`,'','','','','','','','','','','','','Contingency',sum.contingencyTotal,'','','',''],
  ...(cfg.markupPct?[['SUMMARY',`Client Markup (${cfg.markupPct}%)`,'','','','','','','','','','','','','Markup',sum.markupTotal,'','','','']]:[]),
  ['SUMMARY','GRAND TOTAL','','','','','','','','','','','','','GRAND TOTAL',sum.grandTotal,sum.maxLeadTimeDays,'','',sum.leadTimeRisk?`Lead time exceeds go-live (${ctx.deadline})`:''],
 ];
 return [header,...body,...summaryRows];
}

export function estimateCsv(plan:LogisticsPlan|undefined,materials:readonly LogisticsMaterial[],ctx:EstimateContext&{projectName?:string}={}):string{
 const matrix=buildSheetMatrix(plan,materials,ctx);
 return `\uFEFF${matrix.map(row=>row.map(c=>safeSpreadsheetCell(c,',')).join(',')).join('\r\n')}\r\n`;
}

export function estimateTsv(plan:LogisticsPlan|undefined,materials:readonly LogisticsMaterial[],ctx:EstimateContext&{projectName?:string}={}):string{
 const matrix=buildSheetMatrix(plan,materials,ctx);
 return matrix.map(row=>row.map(c=>safeSpreadsheetCell(c,'\t')).join('\t')).join('\n')+'\n';
}

export type PdfExportInput=EstimateContext&{
 projectName:string;
 scaleLabel?:string;
 vendorLabel?:string;
 redundancyLabel?:string;
 plan?:LogisticsPlan;
 materials:readonly LogisticsMaterial[];
 generatedDate?:string;
};

/** Generate a multi-page, dependency-free PDF 1.4 Estimate, BOM (with clickable product links), Receiving & Work Register report. */
export function buildEstimatePdf(inp:PdfExportInput):Uint8Array{
 const cfg=resolvedEstimateSettings(inp.plan);
 const rows=estimateRows(inp.plan,inp.materials);
 const sum=estimateSummary(inp.plan,inp.materials,inp);
 const dateStr=inp.generatedDate??localDateIso();

 const doc=new PdfDocBuilder((d,pageNum)=>{
  if(pageNum>1){
   d.text(`${inp.projectName||'Project'} — Estimate & Logistics Schedule`,d.marginX,d.y,{size:8.5,font:'F2',rgb:[0.28,0.35,0.4]});
   d.text(dateStr,d.pageW-d.marginX,d.y,{size:8.5,align:'right',rgb:[0.4,0.46,0.5]});
   d.line(d.marginX,d.y-5,d.pageW-d.marginX,d.y-5,[0.82,0.86,0.89],0.6);
   d.y-=20;
  }
 });

 const W=doc.pageW-2*doc.marginX;

 // 1. Title Banner
 doc.rect(doc.marginX,doc.y-46,W,52,[0.07,0.16,0.22]);
 doc.text('NETWORK ATLAS  |  PROJECT ESTIMATE & LOGISTICS REPORT',doc.marginX+14,doc.y-12,{size:8,font:'F2',rgb:[0.56,0.82,0.74]});
 doc.text(inp.projectName||'Untitled Network Project',doc.marginX+14,doc.y-28,{size:15,font:'F2',rgb:[1,1,1],maxW:370});
 const metaRight=[inp.scaleLabel,inp.vendorLabel&&`Vendor: ${inp.vendorLabel}`,inp.deadline&&`Go-live: ${inp.deadline}`,`Date: ${dateStr}`].filter(Boolean).join('  |  ');
 doc.text(metaRight,doc.marginX+14,doc.y-40,{size:7.8,rgb:[0.8,0.86,0.9],maxW:512});
 doc.y-=62;

 // 2. Four Executive KPI Callout Cards
 const cardW=(W-18)/4,cardH=44;
 const basisNote=cfg.qtyBasis==='planned'?`Basis: planned (${cfg.wastePct}% cable waste)`:'Basis: ordered quantities';
 const laborCardSub=sum.workRegisterCost||sum.customLaborSubtotal
  ?`${sum.laborHours}h @ ${formatMoney(sum.laborRate)}/h + items`
  :`${sum.laborHours} hrs @ ${formatMoney(sum.laborRate)}/hr`;
 const kpis:[string,string,string][]=[
  ['GRAND TOTAL',formatMoney(sum.grandTotal),`${sum.exactLines} exact, ${sum.referenceLines} est. lines`],
  ['MATERIALS & WASTE',formatMoney(sum.materialsSubtotal),basisNote],
  ['LABOR & SERVICES',formatMoney(sum.laborSubtotal),laborCardSub],
  ['UNIT ECONOMICS',sum.costPerUser!==null?`${formatMoney(sum.costPerUser)} / user`:'—',sum.costPerDrop!==null?`${formatMoney(sum.costPerDrop)} / drop`:`Max lead: ${sum.maxLeadTimeDays??0}d`],
 ];
 kpis.forEach(([label,val,sub],i)=>{
  const cx=doc.marginX+i*(cardW+6);
  doc.rect(cx,doc.y-cardH,cardW,cardH,[0.96,0.98,0.99],[0.83,0.88,0.9],0.6);
  doc.text(label,cx+8,doc.y-12,{size:6.8,font:'F2',rgb:[0.35,0.43,0.48],maxW:cardW-16});
  doc.text(val,cx+8,doc.y-26,{size:11.5,font:'F2',rgb:i===0?[0.04,0.45,0.33]:[0.1,0.16,0.2],maxW:cardW-16});
  doc.text(sub,cx+8,doc.y-38,{size:6.8,rgb:[0.42,0.49,0.54],maxW:cardW-16});
 });
 doc.y-=cardH+14;

 if(sum.leadTimeRisk&&inp.deadline){
  doc.rect(doc.marginX,doc.y-20,W,20,[1,0.95,0.88],[0.88,0.62,0.2],0.7);
  doc.text(`SCHEDULE RISK: Longest unreceived lead time (${sum.maxLeadTimeDays} days, est. ${sum.projectedReadyDate}) exceeds Go-Live (${inp.deadline}). Expedite or substitute.`,doc.marginX+8,doc.y-13,{size:7.8,font:'F2',rgb:[0.58,0.25,0.05],maxW:W-16});
  doc.y-=28;
 }

 // 3. Financial Summary + Category Breakdown (2 columns)
 doc.ensureSpace(95);
 doc.text('COST SUMMARY & OVERHEAD',doc.marginX,doc.y,{size:9,font:'F2',rgb:[0.12,0.2,0.25]});
 doc.text('CATEGORY BREAKDOWN',doc.marginX+280,doc.y,{size:9,font:'F2',rgb:[0.12,0.2,0.25]});
 doc.y-=6;
 doc.line(doc.marginX,doc.y,doc.marginX+260,doc.y);
 doc.line(doc.marginX+280,doc.y,doc.marginX+W,doc.y);
 doc.y-=12;

 const laborSubLine=[
  sum.workRegisterCost>0?`${formatMoney(sum.workRegisterCost)} work items`:'',
  sum.customLaborSubtotal>0?`${formatMoney(sum.customLaborSubtotal)} labor lines`:'',
 ].filter(Boolean).join(' + ');
 const finRows:{lbl:string;sub?:string;val:string;bold?:boolean}[]=[
  {lbl:'Materials & Equipment Subtotal',val:formatMoney(sum.materialsSubtotal)},
  {lbl:`Field Labor (${sum.laborHours} h @ ${formatMoney(sum.laborRate)}/h)`,sub:laborSubLine?`+ ${laborSubLine}`:undefined,val:formatMoney(sum.laborSubtotal)},
  {lbl:'Shipping & Freight',val:formatMoney(sum.shippingTotal)},
  {lbl:`Sales Tax (${cfg.taxPct}%)`,val:formatMoney(sum.taxTotal)},
  {lbl:`Contingency (${cfg.contingencyPct}%)`,val:formatMoney(sum.contingencyTotal)},
  ...(cfg.markupPct?[{lbl:`Client Markup (${cfg.markupPct}%)`,val:formatMoney(sum.markupTotal)}]:[]),
  {lbl:'GRAND TOTAL',val:formatMoney(sum.grandTotal),bold:true},
 ];
 const startFinY=doc.y;
 let fy=startFinY;
 for(const {lbl,sub,val,bold} of finRows){
  if(bold)doc.line(doc.marginX,fy+9,doc.marginX+260,fy+9,[0.2,0.28,0.32],0.8);
  doc.text(lbl,doc.marginX,fy,{size:bold?8.8:8,font:bold?'F2':'F1',maxW:195});
  doc.text(val,doc.marginX+260,fy,{size:bold?9:8,font:bold?'F2':'F3',align:'right',rgb:bold?[0.04,0.45,0.33]:[0.12,0.16,0.2]});
  if(sub){
   fy-=9.5;
   doc.text(sub,doc.marginX+8,fy,{size:7,rgb:[0.38,0.45,0.5],maxW:205});
  }
  fy-=12.5;
 }
 let cy=startFinY;
 for(const cat of sum.categories.slice(0,7)){
  doc.text(`${cat.label} (${cat.lines})`,doc.marginX+280,cy,{size:8,maxW:165});
  doc.text(`${formatMoney(cat.subtotal)} (${cat.sharePct.toFixed(0)}%)`,doc.marginX+W,cy,{size:8,font:'F3',align:'right'});
  cy-=12.5;
 }
 doc.y=Math.min(fy,cy)-10;

 // 4. Itemized Bill of Materials, Pricing, Product Links & Receiving Table
 const drawBomHeader=()=>{
  doc.rect(doc.marginX,doc.y-15,W,16,[0.91,0.94,0.96]);
  doc.text('ITEM / VENDOR / SKU',doc.marginX+4,doc.y-10,{size:7,font:'F2',rgb:[0.2,0.28,0.33]});
  doc.text('LINK',doc.marginX+216,doc.y-10,{size:7,font:'F2',rgb:[0.2,0.28,0.33]});
  doc.text('EST QTY',doc.marginX+292,doc.y-10,{size:7,font:'F2',align:'right',rgb:[0.2,0.28,0.33]});
  doc.text('ORD/RCV',doc.marginX+350,doc.y-10,{size:7,font:'F2',align:'right',rgb:[0.2,0.28,0.33]});
  doc.text('STATUS',doc.marginX+360,doc.y-10,{size:7,font:'F2',rgb:[0.2,0.28,0.33]});
  doc.text('UNIT COST',doc.marginX+472,doc.y-10,{size:7,font:'F2',align:'right',rgb:[0.2,0.28,0.33]});
  doc.text('EXTENDED',doc.marginX+W-4,doc.y-10,{size:7,font:'F2',align:'right',rgb:[0.2,0.28,0.33]});
  doc.y-=20;
 };

 doc.ensureSpace(45);
 doc.text(`ITEMIZED ESTIMATE, PRODUCT LINKS & RECEIVING (${rows.length} LINES)`,doc.marginX,doc.y,{size:9,font:'F2',rgb:[0.12,0.2,0.25]});
 doc.y-=6;
 drawBomHeader();

 rows.forEach((r,idx)=>{
  const vTrim=r.vendor.trim(),sTrim=r.sku.trim(),pTrim=r.poNumber.trim();
  const hasSub=Boolean(vTrim||sTrim||pTrim||r.leadTimeDays!==null);
  const rowH=hasSub?22:14;
  if(doc.y-rowH<50){doc.addPage();drawBomHeader();}
  if(idx%2===1)doc.rect(doc.marginX,doc.y-rowH+3,W,rowH,[0.98,0.99,0.995]);
  const tag=r.source==='custom'?'[Custom] ':'';
  doc.text(tag+r.item.trim(),doc.marginX+4,doc.y-6,{size:7.8,font:'F2',maxW:206});
  if(hasSub){
   const meta=[vTrim,sTrim&&`SKU: ${sTrim}`,pTrim&&`PO: ${pTrim}`,r.leadTimeDays!==null?`Lead: ${r.leadTimeDays}d`:''].filter(Boolean).join(' | ');
   doc.text(meta,doc.marginX+4,doc.y-15,{size:6.6,rgb:[0.42,0.48,0.53],maxW:206});
  }
  if(r.productUrl){
   let host='Open link';
   try{host=new URL(r.productUrl).hostname.replace(/^www\./,'');}catch{/* keep fallback */}
   doc.linkText(host,r.productUrl,doc.marginX+216,doc.y-6,{size:7.2,maxW:42});
  }else{
   doc.text('—',doc.marginX+216,doc.y-6,{size:7.2,rgb:[0.55,0.6,0.64]});
  }
  doc.text(`${r.billableQty} ${r.unit.trim()}`,doc.marginX+292,doc.y-6,{size:7.5,font:'F3',align:'right',maxW:36});
  const ordRcv=`${r.orderedQty??'-'}/${r.receivedQty??'-'}`;
  doc.text(ordRcv,doc.marginX+350,doc.y-6,{size:7.2,font:'F3',align:'right',maxW:52});
  doc.text(r.status,doc.marginX+360,doc.y-6,{size:7.2,rgb:r.status==='Short'?[0.65,0.28,0.05]:r.status==='Received'?[0.04,0.45,0.33]:[0.35,0.42,0.46],maxW:52});
  const uStr=r.unitCost!==null?`${formatMoney(r.unitCost)}${r.costSource==='reference'?'*':''}`:'—';
  doc.text(uStr,doc.marginX+472,doc.y-6,{size:7.5,font:'F3',align:'right',maxW:56});
  doc.text(formatMoney(r.extendedCost),doc.marginX+W-4,doc.y-6,{size:7.8,font:'F3',align:'right',maxW:62});
  doc.line(doc.marginX,doc.y-rowH+3,doc.marginX+W,doc.y-rowH+3,[0.91,0.94,0.96],0.4);
  doc.y-=rowH;
 });

 if(sum.referenceLines>0){
  doc.ensureSpace(16);
  doc.text('* Asterisk indicates catalog reference unit estimate; enter an exact vendor unit price in Project Studio to lock quote pricing.',doc.marginX,doc.y-8,{size:6.8,rgb:[0.42,0.48,0.53]});
  doc.y-=16;
 }

 // 5. Construction Work & Risk Register (if entries exist)
 const work=inp.plan?.work??[];
 if(work.length>0){
  doc.ensureSpace(48);
  doc.y-=8;
  doc.text(`CONSTRUCTION WORK & RISK REGISTER (${work.length} ENTRIES)`,doc.marginX,doc.y,{size:9,font:'F2',rgb:[0.12,0.2,0.25]});
  doc.y-=6;
  doc.rect(doc.marginX,doc.y-15,W,16,[0.91,0.94,0.96]);
  doc.text('TYPE / TITLE',doc.marginX+4,doc.y-10,{size:7,font:'F2'});
  doc.text('OWNER / LOCATION',doc.marginX+220,doc.y-10,{size:7,font:'F2'});
  doc.text('NEEDED BY',doc.marginX+370,doc.y-10,{size:7,font:'F2'});
  doc.text('STATUS',doc.marginX+435,doc.y-10,{size:7,font:'F2'});
  doc.text('HRS / COST',doc.marginX+W-4,doc.y-10,{size:7,font:'F2',align:'right'});
  doc.y-=20;
  for(const w of work){
   const hasBlk=Boolean(w.blockers.trim());
   const rh=hasBlk?22:14;
   doc.ensureSpace(rh+6);
   doc.text(`[${WORK_KIND[w.kind]}] ${w.title||'Untitled'}`,doc.marginX+4,doc.y-6,{size:7.6,font:'F2',maxW:210});
   doc.text([w.owner,w.location].filter(Boolean).join(' @ ')||'—',doc.marginX+220,doc.y-6,{size:7.2,maxW:144});
   doc.text(w.neededBy||'—',doc.marginX+370,doc.y-6,{size:7.2,font:'F3'});
   doc.text(WORK_STATUS[w.status],doc.marginX+435,doc.y-6,{size:7.2,rgb:w.status==='blocked'?[0.68,0.2,0.12]:w.status==='done'?[0.04,0.45,0.33]:[0.3,0.36,0.4]});
   const hc=[w.hours?`${w.hours}h`:'',w.cost?formatMoney(w.cost):''].filter(Boolean).join(' / ')||'—';
   doc.text(hc,doc.marginX+W-4,doc.y-6,{size:7.2,font:'F3',align:'right'});
   if(hasBlk)doc.text(`Blocker: ${w.blockers.replace(/\s+/g,' ')}`,doc.marginX+8,doc.y-15,{size:6.8,rgb:[0.6,0.22,0.12],maxW:W-16});
   doc.line(doc.marginX,doc.y-rh+3,doc.marginX+W,doc.y-rh+3,[0.91,0.94,0.96],0.4);
   doc.y-=rh;
  }
 }

 return doc.build(`Generated by Network Atlas Project Studio  |  ${inp.projectName||'Project'}  |  ${dateStr}`);
}

/** Additional estimate artifacts bundled into the Handover Project Pack (.zip) without altering receiving.csv or work-register.csv. */
export function estimatePackFiles(inp:PdfExportInput):{name:string;data:string|Uint8Array}[]{
 return [
  {name:'project/logistics/estimate.csv',data:estimateCsv(inp.plan,inp.materials,inp)},
  {name:'project/logistics/estimate-report.pdf',data:buildEstimatePdf(inp)},
 ];
}
