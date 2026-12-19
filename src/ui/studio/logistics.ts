/* Construction logistics is project-owned data. Planner quantities are references, never order or receipt records. */
import type {Material} from './studioData.ts';

export type LogisticsMaterial=Pick<Material,'item'|'qty'|'unit'|'category'>;
type MaterialIdentity=Omit<LogisticsMaterial,'qty'>;
type QuantityField='ordered'|'received';
type Receipt=MaterialIdentity&Record<QuantityField,number|null>;
export const WORK_KIND={work:'Work',risk:'Risk'} as const;
export const WORK_STATUS={open:'Open','in-progress':'In progress',blocked:'Blocked',done:'Done'} as const;
export const LOGISTICS_LIMITS={workEntries:400,receipts:1000,title:160,owner:100,location:160,blockers:640} as const;
export type WorkEntry={id:number;kind:keyof typeof WORK_KIND;title:string;owner:string;location:string;neededBy:string;status:keyof typeof WORK_STATUS;blockers:string};
export type LogisticsPlan={receiving:Receipt[];work:WorkEntry[]};
export type ReceivingStatus='Not tracked'|'Ordered'|'Received'|'Short'|'Outside plan';
type ReceivingRow=Receipt&{key:string;planned:number|null;short:number|null;status:ReceivingStatus};
const emptyPlan:LogisticsPlan={receiving:[],work:[]};
// A quantity or sort-order change must not move an actual receipt to another line or unit.
const materialKey=({item,category,unit}:MaterialIdentity)=>JSON.stringify([category,item,unit]);
const validQty=(v:number)=>Number.isFinite(v)&&v>=0&&v<=Number.MAX_SAFE_INTEGER;

/** Use plain decimals in the editable fields, including quantities below 0.000001. */
export function formatReceivingQuantity(value:number):string{
 const [mantissa,exponent]=String(value).split('e-');
 return exponent===undefined?mantissa:`0.${'0'.repeat(Number(exponent)-1)}${mantissa.replace('.','')}`;
}

// Add/subtract the recorded decimal values, not their binary approximations (0.1 + 0.2, for example).
function quantityMath(a:number,b:number,subtract=false):number{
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

export function receivingRows(plan:LogisticsPlan|undefined,materials:readonly LogisticsMaterial[]):ReceivingRow[]{
 const rows=new Map<string,MaterialIdentity&{planned:number}>();
 for(const {item,category,unit,qty} of materials){
  const key=materialKey({item,category,unit}),prior=rows.get(key);
  if(prior)prior.planned=quantityMath(prior.planned,qty);else rows.set(key,{item,category,unit,planned:qty});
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
export function updateWorkEntry(plan:LogisticsPlan|undefined,id:number,patch:Partial<Omit<WorkEntry,'id'>>):LogisticsPlan{
 const p=plan??emptyPlan;
 return {...p,work:p.work.map(e=>e.id!==id?e:{...e,...patch,id,
  title:patch.title?.slice(0,LOGISTICS_LIMITS.title)??e.title,owner:patch.owner?.slice(0,LOGISTICS_LIMITS.owner)??e.owner,
  location:patch.location?.slice(0,LOGISTICS_LIMITS.location)??e.location,blockers:patch.blockers?.slice(0,LOGISTICS_LIMITS.blockers)??e.blockers,
  neededBy:patch.neededBy!==undefined&&validDate(patch.neededBy)?patch.neededBy:e.neededBy})};
}
export function removeWorkEntry(plan:LogisticsPlan|undefined,id:number):LogisticsPlan{
 const p=plan??emptyPlan;return {...p,work:p.work.filter(e=>e.id!==id)};
}

export function logisticsSummary(plan:LogisticsPlan|undefined,materials:readonly LogisticsMaterial[]){
 const rows=receivingRows(plan,materials),work=plan?.work??[],open=work.filter(e=>e.status!=='done');
 const count=(status:ReceivingStatus)=>rows.filter(r=>r.status===status).length;
 return {materialLines:rows.length-count('Outside plan'),notTrackedLines:count('Not tracked'),orderedLines:count('Ordered'),receivedLines:count('Received'),shortLines:count('Short'),outsidePlanLines:count('Outside plan'),
  workEntries:work.length,openEntries:open.length,blockedEntries:open.filter(e=>e.status==='blocked').length,openRisks:open.filter(e=>e.kind==='risk').length};
}

// Always quote text (including separators and newlines) and force formula-like text to remain literal on import.
// Spreadsheet importers may ignore leading whitespace, controls and invisible Unicode characters.
const formulaStart=/^[\s\p{Cc}\p{Default_Ignorable_Code_Point}]*[=+\-@＝＋－＠−﹦﹢﹣﹫\t\r\n]/u;
function csvCell(v:string|number|null):string{
 if(v===null||v==='')return '';
 if(typeof v==='number')return validQty(v)?String(v):'';
 const text=formulaStart.test(v)?`'${v}`:v;
 return `"${text.replace(/"/g,'""')}"`;
}
const csv=(rows:readonly (readonly (string|number|null)[])[])=>`\uFEFF${rows.map(row=>row.map(csvCell).join(',')).join('\r\n')}\r\n`;

/** Text files for the Handover ZIP. Dates stay date-only; blank quantities are not zero. */
export function logisticsFiles(plan:LogisticsPlan|undefined,materials:readonly LogisticsMaterial[]):Record<string,string>{
 return {
  'project/logistics/receiving.csv':csv([['Item','Category','Unit','Planned','Ordered','Received','Short vs plan','Status'],
   ...receivingRows(plan,materials).map(r=>[r.item,r.category,r.unit,r.planned,r.ordered,r.received,r.short,r.status])]),
  'project/logistics/work-register.csv':csv([['Type','Title','Owner / crew','Delivery / staging location','Needed by','Status','Blockers'],
   ...(plan?.work??[]).map(e=>[WORK_KIND[e.kind],e.title,e.owner,e.location,e.neededBy,WORK_STATUS[e.status],e.blockers])]),
 };
}
