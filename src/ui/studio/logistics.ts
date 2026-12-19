/* Construction logistics is project-owned data. Planner quantities are references, never order or receipt records. */
import type {Material} from './studioData.ts';

export type LogisticsCategory=Material['category']|'labor'|'shipping'|'other';
export type LogisticsMaterial={item:string;qty:number;unit:string;category:LogisticsCategory};
export type MaterialIdentity=Omit<LogisticsMaterial,'qty'>;
export type QuantityField='ordered'|'received';
export type Receipt=MaterialIdentity&Record<QuantityField,number|null>;

export type MaterialSpec={
 unitCost?:number|null;
 vendor?:string;
 sku?:string;
 productUrl?:string;
 leadTimeDays?:number|null;
 poNumber?:string;
 trackingNumber?:string;
 stagingLocation?:string;
 notes?:string;
};

export type CustomLogisticsItem={
 id:number;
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

export type EstimateSettings={
 qtyBasis?:'planned'|'ordered';
 wastePct?:number;
 opticsSparePct?:number;
 laborHours?:number|null;
 laborRate?:number;
 shippingFlat?:number;
 shippingPct?:number;
 taxPct?:number;
 contingencyPct?:number;
 markupPct?:number;
 useReferenceCosts?:boolean;
};

export const WORK_KIND={work:'Work',risk:'Risk'} as const;
export const WORK_STATUS={open:'Open','in-progress':'In progress',blocked:'Blocked',done:'Done'} as const;
export const WORK_PRIORITY={normal:'Normal',high:'High',critical:'Critical'} as const;
export const LOGISTICS_LIMITS={
 workEntries:400,
 receipts:1000,
 customItems:400,
 title:160,
 owner:100,
 location:160,
 blockers:640,
 vendor:120,
 sku:120,
 url:1000,
 po:120,
 notes:400,
} as const;

export type WorkEntry={
 id:number;
 kind:keyof typeof WORK_KIND;
 title:string;
 owner:string;
 location:string;
 neededBy:string;
 status:keyof typeof WORK_STATUS;
 blockers:string;
 hours?:number;
 cost?:number;
 priority?:keyof typeof WORK_PRIORITY;
};

export type LogisticsPlan={
 receiving:Receipt[];
 work:WorkEntry[];
 specs?:Record<string,MaterialSpec>;
 customItems?:CustomLogisticsItem[];
 estimate?:EstimateSettings;
};

export type ReceivingStatus='Not tracked'|'Ordered'|'Received'|'Short'|'Outside plan';
export type ReceivingRow=Receipt&{key:string;planned:number|null;short:number|null;status:ReceivingStatus;customId?:number};
const emptyPlan:LogisticsPlan={receiving:[],work:[]};

// A quantity or sort-order change must not move an actual receipt to another line or unit.
export const materialKey=({item,category,unit}:MaterialIdentity)=>JSON.stringify([category,item,unit]);
const validQty=(v:number)=>Number.isFinite(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER;

/** Use plain decimals in the editable fields, including quantities below 0.000001. */
export function formatReceivingQuantity(value:number):string{
 const [mantissa,exponent]=String(value).split('e-');
 return exponent===undefined?mantissa:`0.${'0'.repeat(Number(exponent)-1)}${mantissa.replace('.','')}`;
}

// Add/subtract the recorded decimal values, not their binary approximations (0.1 + 0.2, for example).
export function quantityMath(a:number,b:number,subtract=false):number{
 if((Number.isInteger(a)&&Number.isInteger(b))||!Number.isFinite(a)||!Number.isFinite(b))return subtract?a-b:a+b;
 const decimal=(n:number)=>{const [mantissa,e='0']=String(n).split('e'),[whole,fraction='']=mantissa.split('.');return {digits:BigInt(whole+fraction),power:Number(e)-fraction.length};};
 const x=decimal(a),y=decimal(b),p=Math.min(x.power,y.power);
 const align=(part:ReturnType<typeof decimal>)=>part.digits*10n**BigInt(part.power-p);
 return Number(`${align(x)+(subtract?-align(y):align(y))}e${p}`);
}

/** Null means no count recorded; undefined means invalid input and must not overwrite a count. */
export function parseReceivingQuantity(input:string):number|null|undefined{
 const s=input.trim();if(!s)return null;
 const n=Number(s);return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)&&validQty(n)?n:undefined;
}

export function setReceivingQuantity(plan:LogisticsPlan|undefined,material:MaterialIdentity,field:QuantityField,value:number|null):LogisticsPlan{
 const p=plan??emptyPlan;if(value!==null&&!validQty(value))return p;
 const key=materialKey(material),prior=p.receiving.find(r=>materialKey(r)===key);
 if((prior?.[field]??null)===value||(!prior&&p.receiving.length>=LOGISTICS_LIMITS.receipts))return p;
 const {item,category,unit}=material,next:Receipt={item,category,unit,ordered:null,received:null,...prior,[field]:value};
 return {...p,receiving:next.ordered===null&&next.received===null?p.receiving.filter(r=>r!==prior):prior?p.receiving.map(r=>r===prior?next:r):[...p.receiving,next]};
}

/** Bulk-fill Ordered = Planned on untracked lines so large BOMs can be ordered in one click. */
export function markAllOrderedAsPlanned(plan:LogisticsPlan|undefined,materials:readonly LogisticsMaterial[]):LogisticsPlan{
 let cur=plan??emptyPlan;
 for(const row of receivingRows(cur,materials,{includeCustom:true})){
  if(row.planned!==null&&row.ordered===null)cur=setReceivingQuantity(cur,row,'ordered',row.planned);
 }
 return cur;
}

/** Bulk-fill Received = Ordered (or Planned) on ordered lines when a full shipment lands on the dock. */
export function markOrderedAsReceived(plan:LogisticsPlan|undefined,materials:readonly LogisticsMaterial[]):LogisticsPlan{
 let cur=plan??emptyPlan;
 for(const row of receivingRows(cur,materials,{includeCustom:true})){
  const target=row.ordered??row.planned;
  if(target!==null&&row.received===null)cur=setReceivingQuantity(cur,row,'received',target);
 }
 return cur;
}

export function receivingRows(plan:LogisticsPlan|undefined,materials:readonly LogisticsMaterial[],opts:{includeCustom?:boolean}={}):ReceivingRow[]{
 const rows=new Map<string,MaterialIdentity&{planned:number;customId?:number}>();
 for(const {item,category,unit,qty} of materials){
  const key=materialKey({item,category,unit}),prior=rows.get(key);
  if(prior)prior.planned=quantityMath(prior.planned,qty);else rows.set(key,{item,category,unit,planned:qty});
 }
 if(opts.includeCustom){
  for(const c of plan?.customItems??[]){
   if(c.category==='labor'||c.category==='shipping')continue;
   const key=materialKey({item:c.item,category:c.category,unit:c.unit}),prior=rows.get(key);
   if(prior)prior.planned=quantityMath(prior.planned,c.qty);else rows.set(key,{item:c.item,category:c.category,unit:c.unit,planned:c.qty,customId:c.id});
  }
 }
 const receipts=new Map((plan?.receiving??[]).map(r=>[materialKey(r),r]));
 const out:ReceivingRow[]=Array.from(rows,([key,m])=>{
  const r=receipts.get(key),ordered=r?.ordered??null,received=r?.received??null;
  receipts.delete(key);
  const short=received===null?null:Math.max(0,quantityMath(m.planned,received,true));
  const status:ReceivingStatus=short===null?(ordered!==null&&ordered>0?'Ordered':'Not tracked'):short===0?'Received':'Short';
  return {...m,key,ordered,received,short,status};
 });
 // Keep receipts for now-absent materials visible in Studio and Handover without counting them as current demand.
 for(const [key,r] of receipts)out.push({...r,key,planned:null,short:null,status:'Outside plan'});
 return out;
}

export function addWorkEntry(plan:LogisticsPlan|undefined,kind:WorkEntry['kind']):LogisticsPlan{
 const p=plan??emptyPlan;if(p.work.length>=LOGISTICS_LIMITS.workEntries)return p;
 const id=p.work.reduce((max,e)=>Math.max(max,e.id),0)+1;
 return {...p,work:[...p.work,{id,kind,title:'',owner:'',location:'',neededBy:'',status:'open',blockers:''}]};
}

const validDate=(s:string)=>s===''||(/^\d{4}-\d\d-\d\d$/.test(s)&&!s.startsWith('0000-')&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s);
const validMoneyOrHours=(v:number)=>Number.isFinite(v)&&v>=0&&v<=1_000_000_000;
export type WorkEntryPatch=Omit<Partial<WorkEntry>,'id'|'hours'|'cost'>&{hours?:number|null;cost?:number|null};
export function updateWorkEntry(plan:LogisticsPlan|undefined,id:number,patch:WorkEntryPatch):LogisticsPlan{
 const p=plan??emptyPlan;
 return {...p,work:p.work.map(e=>{
  if(e.id!==id)return e;
  const next:WorkEntry={
   ...e,
   ...(patch.kind&&Object.hasOwn(WORK_KIND,patch.kind)?{kind:patch.kind}:{}),
   ...(patch.status&&Object.hasOwn(WORK_STATUS,patch.status)?{status:patch.status}:{}),
   ...(patch.priority&&Object.hasOwn(WORK_PRIORITY,patch.priority)?{priority:patch.priority}:{}),
   title:patch.title?.slice(0,LOGISTICS_LIMITS.title)??e.title,
   owner:patch.owner?.slice(0,LOGISTICS_LIMITS.owner)??e.owner,
   location:patch.location?.slice(0,LOGISTICS_LIMITS.location)??e.location,
   blockers:patch.blockers?.slice(0,LOGISTICS_LIMITS.blockers)??e.blockers,
   neededBy:patch.neededBy!==undefined&&validDate(patch.neededBy)?patch.neededBy:e.neededBy,
  };
  if(patch.hours===null)delete next.hours;
  else if(patch.hours!==undefined&&validMoneyOrHours(patch.hours))next.hours=Math.round(patch.hours*100)/100;
  if(patch.cost===null)delete next.cost;
  else if(patch.cost!==undefined&&validMoneyOrHours(patch.cost))next.cost=Math.round(patch.cost*100)/100;
  if(next.priority==='normal')delete next.priority;
  return next;
 })};
}
export function removeWorkEntry(plan:LogisticsPlan|undefined,id:number):LogisticsPlan{
 const p=plan??emptyPlan;return {...p,work:p.work.filter(e=>e.id!==id)};
}

export function logisticsSummary(plan:LogisticsPlan|undefined,materials:readonly LogisticsMaterial[]){
 const rows=receivingRows(plan,materials,{includeCustom:true}),work=plan?.work??[],open=work.filter(e=>e.status!=='done');
 const count=(status:ReceivingStatus)=>rows.filter(r=>r.status===status).length;
 return {materialLines:rows.length-count('Outside plan'),notTrackedLines:count('Not tracked'),orderedLines:count('Ordered'),receivedLines:count('Received'),shortLines:count('Short'),outsidePlanLines:count('Outside plan'),
  workEntries:work.length,openEntries:open.length,blockedEntries:open.filter(e=>e.status==='blocked').length,openRisks:open.filter(e=>e.kind==='risk').length};
}

// Always quote text (including separators and newlines) and force formula-like text to remain literal on import.
// Spreadsheet importers may ignore leading whitespace, controls and invisible Unicode characters.
const formulaStart=/^[\s\p{Cc}\p{Default_Ignorable_Code_Point}]*[=+\-@＝＋－＠−﹦﹢﹣﹫\t\r\n]/u;
export function safeSpreadsheetCell(v:string|number|null|undefined,sep=','):string{
 if(v===null||v===undefined||v==='')return '';
 if(typeof v==='number')return Number.isFinite(v)?String(v):'';
 const text=formulaStart.test(v)?`'${v}`:v;
 if(sep==='\t')return text.replace(/[\t\r\n]+/g,' ');
 return `"${text.replace(/"/g,'""')}"`;
}
const csv=(rows:readonly (readonly (string|number|null)[])[])=>`\uFEFF${rows.map(row=>row.map(c=>safeSpreadsheetCell(c,',')).join(',')).join('\r\n')}\r\n`;

/** Text files for the Handover ZIP. Dates stay date-only; blank quantities are not zero. */
export function logisticsFiles(plan:LogisticsPlan|undefined,materials:readonly LogisticsMaterial[]):Record<string,string>{
 return {
  'project/logistics/receiving.csv':csv([['Item','Category','Unit','Planned','Ordered','Received','Short vs plan','Status'],
   ...receivingRows(plan,materials,{includeCustom:true}).map(r=>[r.item,r.category,r.unit,r.planned,r.ordered,r.received,r.short,r.status])]),
  'project/logistics/work-register.csv':csv([['Type','Title','Owner / crew','Delivery / staging location','Needed by','Status','Blockers'],
   ...(plan?.work??[]).map(e=>[WORK_KIND[e.kind],e.title,e.owner,e.location,e.neededBy,WORK_STATUS[e.status],e.blockers])]),
 };
}
